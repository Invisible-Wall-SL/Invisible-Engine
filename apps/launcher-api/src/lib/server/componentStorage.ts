import type {
	ComponentCategory,
	ComponentCopyLink,
	ComponentDef,
	ComponentInput,
	ComponentParam,
	ComponentSignal,
	ComponentStateMachine,
	ContainerNode,
	LayoutNode,
	SlotKind,
	SmBlend1D,
	SmBlendPoint,
	SmCondition,
	SmLayer,
	SmPoint,
	SmState,
	SmTransition,
	TemplateSlot,
} from 'engine-layout';
import {
	BUILTIN_LIBRARY_COMPONENTS,
	COMPONENT_INPUT_KINDS,
	COMPONENT_PARAM_KINDS,
	isLocalizationKey,
	mergeBuiltinCodedParams,
	normalizeCharacterClips,
	normalizeEditorGuides,
	normalizeRepeaterCountFields,
	pruneOrphanParamBindings,
	SM_CONDITION_OPS,
	withoutEditorGuides,
} from 'engine-layout';
import { isCubicEase } from 'engine-cinematic';
import { PROP_MAX_SOLIDS } from 'engine-mechanics/src/propShape.js';
import { deleteDocWithBackup } from './docBackups';
import {
	componentDocBackupTarget,
	docBackupId,
	editorComponentKey,
	editorComponentVersionKey,
	projectComponentKey,
	projectComponentVersionKey,
	projectComponentsPrefix,
	r2Slug,
	sharedComponentsPrefix,
	sharedRigBundlePrefix,
} from './projectPaths';
import { foreignRigRefs } from '$lib/rigBundleKey';
import {
	normalizeEnterActions,
	normalizeEvents,
	normalizeRootListeners,
} from '../componentEventRows';
import { normalizeProp, normalizePropDepths } from './componentProp';
import { sameUnknownComponentFields, withUnknownComponentFields } from './componentUnknownFields';
import { loadSharedSkeletonIndex } from './rig';
import { loadedStoredDoc } from './unknownBlocks';
import {
	ConflictError,
	copyObject,
	deleteObject,
	getObjectText,
	getObjectTextWithEtag,
	listAllKeys,
	precondition,
	putObjectText,
} from './r2';
import { clientKeyOf } from './projectLookup';

/**
 * A bad component PAYLOAD — distinct from a storage failure so the route can map the
 * two differently (400 vs 5xx). Without the distinction an R2 blip renders in the
 * editor as "Invalid component", pointing the author at the wrong problem.
 */
export class ComponentValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ComponentValidationError';
	}
}

const CATEGORIES = new Set<ComponentCategory>(['ui', 'overlay', 'scenery']);
const SLOT_KINDS = new Set<SlotKind>(['sprite', 'spine', 'text', 'mount']);
/**
 * The full `ComponentParam.kind` set, taken straight from `engine-layout` rather than
 * re-listed here. A kind missing from this set is silently STRIPPED (with its `spineParam`
 * link) on any save of a forked copy — latent data loss that has bitten twice: an early
 * 5-kind allowlist dropped the FS-intro/outro defs' `spine`/`spineAnimation`/`spineSlot`,
 * then `spineBone` was never added when the book-reveal def introduced it, so forking
 * `freeSpinIntroSymbolReveal` lost its `symbolBone`. Importing the source array is what
 * makes a third occurrence impossible.
 */
const PARAM_KINDS = new Set<ComponentParam['kind']>(COMPONENT_PARAM_KINDS);
const INPUT_KINDS = new Set<ComponentInput['kind']>(COMPONENT_INPUT_KINDS);
const CONDITION_OPS = new Set<SmCondition['op']>(SM_CONDITION_OPS);
const ORDERING_OPS = new Set<SmCondition['op']>(['<', '>', '<=', '>=']);

/**
 * A component as a GAME is handed it: {@link loadComponent} without its editor-only ruler guides.
 * Every resolver that ships defs to a game (the bake's doc endpoint, the runtime bundle) reads
 * through this.
 */
export async function loadComponentForGame(
	id: string,
	projectKey?: string,
	version?: number,
): Promise<ComponentDef | undefined> {
	const def = await loadComponent(id, projectKey, version);
	return def && withoutPropPreview(withoutEditorGuides(def));
}

/** A def without its prop's `preview` (the params the editor's canvas previews at): editor-only,
 *  as `guides` are, so a game never ships it. */
function withoutPropPreview(def: ComponentDef): ComponentDef {
	if (!def.prop?.preview) return def;
	const { preview: _, ...prop } = def.prop;
	return { ...def, prop };
}

/**
 * Resolve a component def (§8.3 / §14.2 B4.1). Precedence high → low: PROJECT R2
 * (`editor/<projectKey>/components/<id>.json`) ◁ SHARED R2
 * (`_shared/editor-components/<id>.json`) ◁ BUILT-IN code (`BUILTIN_LIBRARY_COMPONENTS`) —
 * exactly like `loadTemplate`'s R2-over-built-in fallback, with the built-in as
 * the lowest layer. A malformed/unreadable R2 object never throws; it just falls
 * through to the next source. Returns `undefined` only when no scope (and no
 * built-in) has a usable def for `id`.
 *
 * Versioning (§8.9 v2 multi-version store): when `version` is given, resolve the
 * EXACT historical snapshot (the Component Editor's history, a zone art prop's config
 * pin — never a placement, which draws the latest). At each scope
 * the versioned snapshot `<id>.v<N>.json` is preferred; if it is missing (the def
 * was authored before v2 history existed, or the requested version is the current
 * latest) the scope's `<id>.json` latest pointer is used — but ONLY when its
 * version actually matches the request, so a version never silently resolves a
 * different-version def. Without `version` the latest pointer is returned exactly
 * as before (back-compat, byte-identical).
 */
export async function loadComponent(
	id: string,
	projectKey?: string,
	version?: number,
): Promise<ComponentDef | undefined> {
	if (projectKey) {
		const project = await readComponentAtScope(
			projectComponentKey(projectKey, id),
			version !== undefined ? projectComponentVersionKey(projectKey, id, version) : undefined,
			version,
		);
		if (project) return mergeBuiltinCodedParams(project);
	}
	const shared = await readComponentAtScope(
		editorComponentKey(id),
		version !== undefined ? editorComponentVersionKey(id, version) : undefined,
		version,
	);
	if (shared) return mergeBuiltinCodedParams(shared);
	const builtin = BUILTIN_LIBRARY_COMPONENTS.find((def) => def.id === id);
	if (!builtin) return undefined;
	// A built-in has no historical store (it is engine code): any version asked for
	// resolves the single coded def, exactly like a latest load.
	return builtin;
}

/** A resolved component paired with the ETag of the R2 object it was READ from — the
 *  compare-and-swap token the Component Editor sends back on save. `etag === null` means
 *  the winning def is a BUILT-IN (no stored object yet) or the scope is absent, so the
 *  first save CREATES it (`ifNoneMatch: '*'`). Threaded through {@link listComponentsWithEtags}
 *  and {@link loadComponentWithEtag} so a shared-scope def (a GLOBAL key no lease covers)
 *  is finally guarded end-to-end — Phase 1 of `docs/design/multi-user-concurrency.md`. */
export interface ComponentWithEtag {
	def: ComponentDef;
	etag: string | null;
}

/**
 * The project's own stored def for `id` as written (no coded-twin merge) WITH its ETag, or
 * `undefined` when the project has none. A rename saves this back with only its name changed, so
 * the save compares equal to what is stored and keeps the version; the merged def
 * {@link loadComponentWithEtag} returns can differ from the stored bytes for a built-in's copy.
 */
export async function loadStoredProjectComponent(
	id: string,
	projectKey: string,
): Promise<ComponentWithEtag | undefined> {
	const { def, etag } = await readComponentForWrite(projectComponentKey(projectKey, id));
	return def ? { def, etag } : undefined;
}

/**
 * Resolve the LATEST editable def for `id` (project shadows shared shadows built-in) WITH
 * the ETag of the object it was read from — the save's precondition.
 *
 * Deliberately has NO `version` param, unlike {@link loadComponent}: a save always writes
 * the `<id>.json` latest pointer, so the etag must be that pointer's, never a
 * `<id>.v<N>.json` snapshot's (restoring an old version still CAS-writes the latest). Uses
 * {@link readComponentForWrite}, so a transient R2 error fails LOUD rather than masquerading
 * as "absent" and inviting an overwrite. Returns `undefined` only when no scope (and no
 * built-in) has a def for `id`.
 */
export async function loadComponentWithEtag(
	id: string,
	projectKey?: string,
): Promise<ComponentWithEtag | undefined> {
	if (projectKey) {
		const { def, etag } = await readComponentForWrite(projectComponentKey(projectKey, id));
		if (def) return { def: mergeBuiltinCodedParams(def), etag };
	}
	const { def: shared, etag: sharedEtag } = await readComponentForWrite(editorComponentKey(id));
	if (shared) return { def: mergeBuiltinCodedParams(shared), etag: sharedEtag };
	const builtin = BUILTIN_LIBRARY_COMPONENTS.find((def) => def.id === id);
	if (!builtin) return undefined;
	return { def: builtin, etag: null };
}

/**
 * Read one scope's def, honouring a requested `version` (§8.9 v2). With no version
 * (or `versionKey` undefined) this is the plain latest-pointer read. With a
 * version: try the immutable `<id>.v<N>.json` snapshot first; on a miss fall back
 * to the latest `<id>.json` pointer ONLY when its version equals the request (a
 * pre-v2 doc whose single stored version IS the requested one, or the latest itself).
 * Returns `undefined` when this scope has no def of that version, so the caller
 * falls through to the next (lower-precedence) scope.
 */
async function readComponentAtScope(
	latestKey: string,
	versionKey: string | undefined,
	version: number | undefined,
): Promise<ComponentDef | undefined> {
	if (version === undefined || !versionKey) return readComponent(latestKey);
	const snapshot = await readComponent(versionKey);
	if (snapshot) return snapshot;
	const latest = await readComponent(latestKey);
	if (latest && latest.version === version) return latest;
	return undefined;
}

/** Read + normalize one component key, swallowing any read/parse failure. */
async function readComponent(key: string): Promise<ComponentDef | undefined> {
	let raw: string | null;
	try {
		raw = await getObjectText(key);
	} catch {
		return undefined;
	}
	if (!raw) return undefined;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (isComponentShape(parsed)) return normalizeComponent(parsed);
	} catch {
		return undefined;
	}
	return undefined;
}

/**
 * Read + normalize one component key for the SAVE path, with its ETag.
 *
 * Deliberately does NOT swallow a read error, unlike {@link readComponent} (whose
 * swallow is right for a read path that should degrade rather than fail). On the save
 * path that swallow is a data-loss bug: a transient R2 blip makes the stored def look
 * ABSENT, so `reconcileVersion` treats the save as brand-new, keeps the posted
 * version, and overwrites both the stored def and its "immutable" `.v<N>.json`
 * snapshot at the same version. Fail loud instead — the caller can retry.
 *
 * `etag === null` means the object is absent (a create). A present-but-malformed
 * object yields `def: undefined` WITH an etag, so it is deliberately overwritten
 * rather than mistaken for a create that can never succeed.
 */
async function readComponentForWrite(
	key: string,
	keepStored = false,
): Promise<{ def: ComponentDef | undefined; etag: string | null; stored?: unknown }> {
	const obj = await getObjectTextWithEtag(key);
	if (!obj) return { def: undefined, etag: null };
	try {
		const parsed: unknown = JSON.parse(obj.text);
		if (isComponentShape(parsed)) {
			// The parsed bytes, before `normalizeComponent` rebuilds them (and mutates their nodes).
			const stored = keepStored ? structuredClone(parsed) : undefined;
			return { def: normalizeComponent(parsed), etag: obj.etag, stored };
		}
	} catch {
		return { def: undefined, etag: obj.etag };
	}
	return { def: undefined, etag: obj.etag };
}

/**
 * Rewrite — or, as a last resort, refuse — a def whose `spine` node points at a bundle under
 * ANOTHER project's R2 prefix.
 *
 * Nothing downstream can honour such a reference. The export resolves a bundle in this
 * project's `spines/` root then `_shared/spines/` only, so a foreign prefix copies NO files
 * into `deploy/`, while the doc keeps that prefix as its runtime lookup key — the game then
 * throws `rig: key "…" is not found in loadedAssets` and the art is absent. That is how a
 * free-spin cage pinned to `invisible_wall/bookofborutremake/spines/R_Cage_Freespin/` reached
 * every game that placed the SHARED counter, months after it was authored.
 *
 * It is caught on SAVE because the shared library is resolved by every project, so a shared def
 * that depends on one project is a cross-project break waiting to happen — the same reason
 * `sharedRigPromote` COPIES a bundle into `_shared/spines/` rather than pointing at the project
 * that authored it.
 *
 * WHY IT MOSTLY REWRITES RATHER THAN REFUSING. There is no "re-point this rig node" control:
 * the only writers of a rig node's `assetKey` are the canvas drop that created it and
 * `unexposeRigParam`. A bare refusal would therefore name a remedy the author cannot perform,
 * and deleting + re-dropping the node mints a new id — discarding its per-instance
 * `spineRestOverrides`, `stateAnimations` and `paramBindings`, all keyed by that id. So:
 *
 *  1. the bundle already exists in `_shared/spines/` ⇒ REPOINT at the shared copy. This is the
 *     supported way to borrow, and it makes "promote in /admin → rigs, then save again" a
 *     complete, self-healing path.
 *  2. the node's `assetKey` is PARAM-BOUND ⇒ CLEAR it. The static key is only the fallback for an
 *     empty param, and a foreign fallback can never resolve, so it is dead data either way —
 *     exactly the residue `exposeRigParam` leaves behind by not clearing the key it supersedes.
 *  3. otherwise ⇒ refuse, naming the bundle and the promote path, which IS a real control.
 *
 * Mutates `def` in place (it is the freshly normalized copy) and returns what it changed, so the
 * caller can persist the healed def rather than the posted one.
 */
async function healForeignRigRefs(def: ComponentDef, projectKey?: string): Promise<string[]> {
	// Pure pre-pass on EVERY save, so the common case costs no I/O: with no owner, every
	// project-rooted bundle ref is "foreign", so an empty result here means nothing in this def
	// could be foreign at any scope — and neither the client lookup nor the shared-index read
	// below needs to happen. (`_shared/` refs are excluded at both passes.)
	if (foreignRigRefs(def.root, undefined).length === 0) return [];

	const own =
		def.scope === 'project' && projectKey
			? {
					client: r2Slug(await clientKeyOf(projectKey)),
					project: r2Slug(projectKey),
				}
			: undefined;
	const refs = foreignRigRefs(def.root, own);
	if (refs.length === 0) return [];

	const byId = new Map<string, LayoutNode>();
	const index = (node: LayoutNode): void => {
		byId.set(node.id, node);
		if (node.kind === 'container') for (const child of node.children) index(child);
	};
	index(def.root);

	// One read of the shared index per save, not per node. The index entry is what makes a folder
	// a loadable bundle (it names the skeleton + atlas files), so it — not a bare prefix listing —
	// is the honest test of "can this be resolved from the shared library".
	const sharedBundles = new Set((await loadSharedSkeletonIndex()).map((e) => e.folder));
	const healed: string[] = [];
	const blocked: string[] = [];
	for (const ref of refs) {
		const node = byId.get(ref.nodeId);
		if (!node || node.kind !== 'spine') continue;
		const shared = `${sharedRigBundlePrefix(ref.bundle)}/`;
		if (sharedBundles.has(ref.bundle)) {
			node.assetKey = shared;
			healed.push(`${ref.assetKey} → ${shared}`);
		} else if (ref.bound) {
			node.assetKey = '';
			healed.push(`${ref.assetKey} → (cleared; the bound param supplies the bundle)`);
		} else {
			blocked.push(ref.assetKey);
		}
	}
	if (blocked.length > 0) {
		// Named for the scope being SAVED, because the two read very differently to an author: a
		// project save is "this game can't reach that art", while a shared save (including
		// promote-to-shared, which posts `scope:'shared'` with no project) is "no game can".
		const reach = own
			? 'is never exported into a game built from this project'
			: 'is never exported into ANY game that places this shared component';
		throw new ComponentValidationError(
			`This component places ${blocked.length} rig bundle(s) from another project: ` +
				`${blocked.join(', ')}. That art ${reach}, so it would ship missing and the game would ` +
				'throw at the lookup. Promote the rig to the shared rig library (/admin → rigs) ' +
				'and save again — this component will then point at the shared copy by itself.',
		);
	}
	return healed;
}

/**
 * Persist an authored component to its scope's R2 key (§8.3). Validates the
 * minimum contract first and throws a descriptive Error on a bad payload, so the
 * write only ever happens for a well-formed def. A `scope: 'shared'` def (or one
 * saved with no `projectKey`) goes to the shared key; a `scope: 'project'` def
 * with a `projectKey` goes to that project's key.
 *
 * Versioning (§8.9): a CHANGED def's `version` is bumped past the stored version, so
 * the Component Editor's history keeps each saved version apart (every placement draws
 * the latest). A no-op re-save keeps the stored version (no spurious bump), and a
 * brand-new component keeps the posted version (default 1). See {@link reconcileVersion}.
 *
 * v2 multi-version store (§8.9): the save writes the def to BOTH the `<id>.json`
 * latest pointer (read by `loadComponent` without a version, `listComponents` —
 * back-compat preserved) AND the immutable `<id>.v<N>.json` snapshot, the history the
 * Component Editor's Version menu inspects and restores. The latest
 * write is LAST: if the snapshot write fails, the latest pointer is unchanged.
 *
 * CONCURRENCY (Phase 1 of `docs/design/multi-user-concurrency.md`). `version` looks
 * like optimistic concurrency but is NOT: it is a *history* mechanism, and two concurrent
 * saves both read N, both compute N+1, and both write `<id>.v<N+1>.json` — one edit
 * lost, and the "immutable" snapshot silently rewritten. Two guards:
 *
 * - The SNAPSHOT is written with `ifNoneMatch: '*'` whenever the version is new, so
 *   "immutable history" is enforced by R2 rather than asserted in a comment.
 * - The LATEST pointer is a compare-and-swap on `baseEtag`.
 *
 * The ETag is now threaded end-to-end (2026-08-04): `listComponentsWithEtags` /
 * `loadComponentWithEtag` carry the object's etag, the Component Editor stamps it as
 * `draftEtag` on open and sends it as `baseEtag`, and the in-process compare below (`baseEtag
 * !== existingEtag`) 409s the A-opens/B-opens-later window BEFORE any write — so a lost edit
 * is now a refused save, not a recoverable-by-hand snapshot. `baseEtag: undefined` remains
 * only for `force` (an explicit overwrite, which then CASes the current object) and
 * server-side scaffolding; a real client save always carries a precondition (required at the
 * endpoint via `writeGuard`).
 *
 * `scope: 'shared'` defs live on a GLOBAL key no project lease could ever cover, so this CAS
 * is their ONLY protection — which is why threading it mattered most for that scope.
 */
export async function saveComponent(
	component: ComponentDef,
	projectKey?: string,
	baseEtag?: string | null,
	{ promotedFrom }: { promotedFrom?: PromoteSource } = {},
): Promise<{ version: number; etag: string | null }> {
	let normalized: ComponentDef;
	try {
		normalized = validateComponent(component);
	} catch (e) {
		// Typed, so the route can answer 400 for a bad PAYLOAD without also answering 400
		// for an R2 outage — which would tell the author to go fix a component that was
		// never broken, and leak the SDK's message into the UI.
		throw new ComponentValidationError(e instanceof Error ? e.message : 'Invalid component.');
	}
	// A `scope:'project'` def MUST be saved with a projectKey — never silently
	// downgrade it to the shared library (that would publish a project-local
	// component repo-wide).
	if (normalized.scope === 'project' && !projectKey) {
		throw new ComponentValidationError('A project-scoped component requires a projectKey.');
	}
	// May REWRITE `normalized.root` (see the function), so it runs before the content is
	// compared for the version bump and before anything is serialized. Logged rather than
	// silent: it edits the author's own data, and the version bump it can trigger is otherwise
	// unexplained.
	const healed = await healForeignRigRefs(normalized, projectKey);
	if (healed.length > 0) {
		console.info(`[component] ${normalized.id}: re-pointed cross-project rig refs —`, healed);
	}
	const isProject = normalized.scope === 'project';
	const key = isProject
		? projectComponentKey(projectKey as string, normalized.id)
		: editorComponentKey(normalized.id);
	// Read before the target, so this round trip is not inside the check-to-write window below.
	const promoted = promotedFrom
		? await loadedStoredDoc(
				projectComponentKey(promotedFrom.projectKey, normalized.id),
				promotedFrom.baseEtag,
			)
		: undefined;
	// A promote CARRIES the project def's fields. Without them it would silently drop what a newer
	// launcher wrote there, so a project def saved (or removed) since the draft loaded refuses the
	// promote: the author reloads it.
	if (promotedFrom && promoted === undefined) {
		throw new PromoteSourceConflictError(
			projectComponentKey(promotedFrom.projectKey, normalized.id),
		);
	}
	const { def: existing, etag: existingEtag, stored } = await readComponentForWrite(key, true);
	// CHECK BEFORE WRITING ANYTHING. The snapshot is written first and is immutable, so
	// discovering a lost CAS at the LATEST pointer (the second write) would already have
	// left an orphan `<id>.v<N+1>.json` behind — and every later save would then compute
	// that same N+1, collide with the orphan, and 409 FOREVER with no way out of the UI.
	// An in-process compare makes the ordinary conflict path write nothing at all.
	if (baseEtag !== undefined && baseEtag !== existingEtag) throw new ConflictError(key);

	// A forced save grafts too: it CASes on `existingEtag` from the same read as `stored`, so the
	// graft is as race-free as an `If-Match` one, and "Save on top" from a stale tab is exactly
	// the tab that lacks a newer launcher's fields.
	const merged = withUnknownComponentFields(normalized, promotedFrom ? promoted : stored);
	// The version is decided on what this build can see, so a no-op save from an older launcher
	// does not bump over the fields its draft lacks. A save that CHANGES those fields (a promote
	// carrying the project's over the shared copy's) bumps, as any content change does.
	let { version } = reconcileVersion(
		merged === normalized ? normalized : normalizeComponent(structuredClone(merged)),
		existing,
	);
	if (existing && version === existing.version && !sameUnknownComponentFields(merged, stored)) {
		version = Math.max(normalized.version, existing.version) + 1;
	}
	const toWrite = version === merged.version ? merged : { ...merged, version };
	const body = JSON.stringify(toWrite, null, 2);
	// Snapshot first (immutable history), latest pointer last — so a failed snapshot
	// write never advances the latest pointer past a version that has no snapshot.
	const versionKey = isProject
		? projectComponentVersionKey(projectKey as string, normalized.id, toWrite.version)
		: editorComponentVersionKey(normalized.id, toWrite.version);
	// A NEW version must not already exist. `etag === null` (absent) rather than
	// `!existing` (which is ALSO true for a present-but-malformed latest) — conflating
	// those is the trap `getObjectTextWithEtag` exists to avoid.
	const isNewVersion = existingEtag === null || !existing || toWrite.version !== existing.version;
	await writeSnapshot(versionKey, body, isNewVersion);
	const etag = await putObjectText(
		key,
		body,
		'application/json',
		precondition(baseEtag === undefined ? existingEtag : baseEtag),
	);
	return { version: toWrite.version, etag };
}

/** The project def a promote copies was saved, or removed, since the draft loaded it. */
export class PromoteSourceConflictError extends ConflictError {
	constructor(key: string) {
		super(key);
		this.name = 'PromoteSourceConflictError';
	}
}

/**
 * The project def a promote-to-shared copies, as the author loaded it: the stored bytes whose
 * unknown fields the shared copy keeps (`docs/conventions/doc-readers.md`, "Round-tripping").
 */
export interface PromoteSource {
	projectKey: string;
	baseEtag: string;
}

/**
 * Write the immutable `<id>.v<N>.json` snapshot.
 *
 * `guard` asks R2 to enforce the immutability the comments have always claimed. A 412
 * means the version already exists — which is NOT automatically a conflict: the same
 * save retried after a transient failure of the latest-pointer write would land here
 * with byte-identical content, and rejecting that would strand the component. So
 * compare: identical bytes = an idempotent retry, carry on; different bytes = someone
 * else genuinely authored this version, and overwriting it would rewrite history a
 * pinned instance may already resolve.
 */
async function writeSnapshot(versionKey: string, body: string, guard: boolean): Promise<void> {
	if (!guard) {
		// Same version: only heal a snapshot missing from a pre-v2 def. An existing one is never
		// rewritten, even when this save's bytes differ — an older launcher's no-op save drops the
		// rows its read dropped, and the snapshot must keep what that version really held.
		try {
			await putObjectText(versionKey, body, 'application/json', { ifNoneMatch: '*' });
		} catch (e) {
			if (!(e instanceof ConflictError)) throw e;
		}
		return;
	}
	try {
		await putObjectText(versionKey, body, 'application/json', { ifNoneMatch: '*' });
	} catch (e) {
		if (!(e instanceof ConflictError)) throw e;
		const existingSnapshot = await getObjectText(versionKey);
		if (existingSnapshot !== body) throw e;
	}
}

/**
 * Decide the `version` a save persists (§8.9, owner decision 2026-06-05: version
 * components, pin-by-default — a breaking edit bumps; instances keep their pin):
 * - **No stored def** (new component) → keep the posted version as-is.
 * - **Stored def, content UNCHANGED** (ignoring `version`) → keep the stored
 *   version. A no-op re-save (or a metadata-only round-trip) must NOT bump, or
 *   every open/save would orphan every pin.
 * - **Stored def, content CHANGED** → bump to `max(stored, posted) + 1` UNLESS the
 *   client already bumped past the stored version (posted > stored), in which case
 *   honour the client's explicit version. This guarantees a changed def's version
 *   STRICTLY increases and never silently overwrites the def an instance pinned.
 *
 * Comparison ignores `version` itself so a pure version field difference is not
 * mistaken for a content change, and `name`: a rename is not a new version. The name labels the
 * component in the editor's lists; no placement, bake or game reads it, so bumping on it would
 * flag every pinned placement "↑ vN" with nothing to update. The renamed latest pointer keeps the
 * version, and that version's immutable snapshot keeps the name it was saved under. `guides` for
 * the same reason: ruler guides are the editor's alone, never shipped.
 */
function reconcileVersion(next: ComponentDef, existing: ComponentDef | undefined): ComponentDef {
	if (!existing) return next;
	if (componentContentEqual({ ...next, name: existing.name, guides: existing.guides }, existing)) {
		return next.version === existing.version ? next : { ...next, version: existing.version };
	}
	if (next.version > existing.version) return next;
	return { ...next, version: existing.version + 1 };
}

/** Structural equality of two defs IGNORING `version` (the bump decision input). */
function componentContentEqual(a: ComponentDef, b: ComponentDef): boolean {
	const strip = ({ version: _version, ...rest }: ComponentDef): Omit<ComponentDef, 'version'> =>
		rest;
	return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/**
 * Delete a component from its scope's R2 key — the inverse of {@link saveComponent},
 * resolving the key identically (project → `projectComponentKey`, shared →
 * `editorComponentKey`). A `scope: 'project'` delete MUST carry a `projectKey`.
 *
 * `baseEtag` is the ETag of the `<id>.json` latest pointer as the caller last saw it: when the
 * def was saved since, this throws `ConflictError` and deletes nothing. `undefined` deletes
 * whatever is stored now (the author's explicit "delete anyway"). The pointer goes through
 * `deleteDocWithBackup`, so its last version is kept under the scope's `component-backups/`.
 *
 * v2 (§8.9): the retained `<id>.v<N>.json` snapshots are MOVED beside that backup
 * (`<backup id>/v<N>.json`), not left in place: a component re-created under the id would write
 * its first version over a kept snapshot of the same number, which `writeSnapshot` refuses on
 * every save. They are listed before anything is written and the listing is not swallowed, so a
 * storage failure deletes nothing rather than leaving them behind; they move only after the
 * pointer's delete won. A failure part-way leaves the rest in place, and repeating the delete
 * moves them (the pointer being gone is not an error).
 */
export async function deleteComponent(
	id: string,
	scope: 'shared' | 'project',
	projectKey?: string,
	baseEtag?: string,
): Promise<void> {
	if (scope === 'project' && !projectKey) {
		throw new ComponentValidationError('A project-scoped component requires a projectKey.');
	}
	const target = componentDocBackupTarget(id, scope === 'project' ? projectKey : undefined);
	const prefix =
		scope === 'project' ? projectComponentsPrefix(projectKey as string) : sharedComponentsPrefix;
	const snapshotPrefix = target.docKey.replace(/\.json$/, '.v');
	const snapshotKeys = (await listAllKeys(prefix)).filter(
		(k) => k.startsWith(snapshotPrefix) && VERSION_SNAPSHOT_KEY.test(k),
	);
	const now = new Date();
	const backupId =
		(await deleteDocWithBackup(target, baseEtag, deleteObject, now)) ??
		docBackupId(target.stem, now, null);
	for (const snapshotKey of snapshotKeys) {
		const file = snapshotKey.slice(snapshotPrefix.length - 1);
		await copyObject(snapshotKey, `${target.prefix}${backupId}/${file}`);
		await deleteObject(snapshotKey);
	}
}

/** The version history of one component at one scope (§8.9 v2 version browser). */
export interface ComponentVersionList {
	/** Every retained `<id>.v<N>.json` snapshot version, ascending. May be empty for a
	 * pre-v2 def that only has a `<id>.json` latest pointer (no snapshots written yet). */
	versions: number[];
	/** The `version` of the `<id>.json` latest pointer — the one the editor opens by
	 * default — or `undefined` when no def exists at this scope. */
	latest: number | undefined;
}

/**
 * Enumerate the retained versions of one component at one scope (§8.9 v2 version
 * browser). The library listings deliberately exclude `<id>.v<N>.json` snapshots, so
 * this is the only way the editor sees a def's history. R2-lists the scope prefix,
 * keeps just THIS id's `<id>.v<N>.json` siblings, and parses their version numbers; it
 * also reads the `<id>.json` latest pointer to report which version is current.
 *
 * Read-only — it never mutates R2. A pre-v2 def (no snapshots) returns `{ versions: [],
 * latest: <its single version> }`, so the UI can still show the current version and note
 * that no older history was retained. A `scope:'project'` query MUST carry a `projectKey`.
 */
export async function listComponentVersions(
	id: string,
	scope: 'shared' | 'project',
	projectKey?: string,
): Promise<ComponentVersionList> {
	if (scope === 'project' && !projectKey) {
		throw new Error('A project-scoped component requires a projectKey.');
	}
	const latestKey =
		scope === 'project' ? projectComponentKey(projectKey as string, id) : editorComponentKey(id);
	const prefix =
		scope === 'project' ? projectComponentsPrefix(projectKey as string) : sharedComponentsPrefix;
	// `<id>.v<N>.json` where `<id>` is THIS component's slugged key — escape the prefix
	// (r2Slug yields `[a-z0-9_]`, but stay safe) and capture the integer version.
	const base = latestKey.replace(/\.json$/, '');
	const versionRe = new RegExp(`^${escapeRegExp(base)}\\.v(\\d+)\\.json$`);
	let keys: string[];
	try {
		keys = await listAllKeys(prefix);
	} catch {
		keys = [];
	}
	const versions: number[] = [];
	for (const key of keys) {
		const match = versionRe.exec(key);
		if (match) versions.push(Number(match[1]));
	}
	versions.sort((a, b) => a - b);
	const latestDef = await readComponent(latestKey);
	return { versions, latest: latestDef?.version };
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface ListComponentsOptions {
	projectKey?: string;
	scope?: 'shared' | 'project';
	category?: ComponentCategory;
}

/**
 * List components, lowest → highest precedence so a later layer shadows an
 * earlier one of the same id: BUILT-IN code (`BUILTIN_LIBRARY_COMPONENTS`) ◁ SHARED R2 ◁
 * PROJECT R2. Built-ins are `scope:'shared'`, so they slot under the shared
 * layer and are correctly excluded by a `scope:'project'` filter and kept by a
 * `scope:'shared'` filter. Filters by `scope`/`category` when given. Malformed
 * entries are skipped, never thrown.
 */
export async function listComponents(opts: ListComponentsOptions): Promise<ComponentDef[]> {
	return (await listComponentsWithEtags(opts)).map((e) => e.def);
}

/**
 * {@link listComponents} but each def carries the ETag of the object it was READ from
 * (`null` for a built-in) — so the Component Editor can send `baseEtag` on save and a
 * concurrent author's def can no longer be lost on the latest pointer (Phase 1 of
 * `docs/design/multi-user-concurrency.md`). Precedence + filtering are identical; the etag
 * follows the winning def, so a project shadow carries the PROJECT key's etag and a shared
 * def the SHARED key's — exactly the key `saveComponent` will CAS against for that scope.
 */
export async function listComponentsWithEtags(
	opts: ListComponentsOptions,
): Promise<ComponentWithEtag[]> {
	const byId = new Map<string, ComponentWithEtag>();

	if (opts.scope !== 'project') {
		for (const def of BUILTIN_LIBRARY_COMPONENTS) {
			byId.set(def.id, { def, etag: null });
		}
		for (const entry of await listFromPrefixWithEtags(sharedComponentsPrefix)) {
			byId.set(entry.def.id, entry);
		}
	}
	if (opts.scope !== 'shared' && opts.projectKey) {
		for (const entry of await listFromPrefixWithEtags(projectComponentsPrefix(opts.projectKey))) {
			byId.set(entry.def.id, entry);
		}
	}

	let entries = [...byId.values()].map((e) => ({
		def: mergeBuiltinCodedParams(e.def),
		etag: e.etag,
	}));
	if (opts.category) entries = entries.filter((e) => e.def.category === opts.category);
	if (opts.scope) entries = entries.filter((e) => e.def.scope === opts.scope);
	return entries;
}

/** One authored component plus the project it lives under (`null` = shared library). */
export interface AuthoredComponentEntry {
	/** The R2 project key the component is scoped to, or `null` for the shared library. */
	projectKey: string | null;
	def: ComponentDef;
}

/**
 * `editor/<projectKey>/components/<id>.json` — the project-component LATEST-pointer
 * key shape. The `(?<!\.v\d+)` lookbehind excludes the v2 historical snapshots
 * (`<id>.v<N>.json`) so only latest pointers are enumerated as distinct components.
 */
const PROJECT_COMPONENT_KEY = /^editor\/([^/]+)\/components\/[^/]+(?<!\.v\d+)\.json$/;

/** A v2 historical-snapshot key (`<id>.v<N>.json`) — excluded from latest listings. */
const VERSION_SNAPSHOT_KEY = /\.v\d+\.json$/;

/**
 * List every AUTHORED component across ALL projects + the shared library, each
 * annotated with the project it belongs to. Built-ins are excluded (they are
 * engine code, not authored content). Used by the Storybook "Authored Components"
 * gallery so a single fetch surfaces everything saved in the Component Editor.
 *
 * Cross-project enumeration walks the `editor/` prefix and matches the
 * `editor/<projectKey>/components/<id>.json` shape — no project registry needed.
 * Malformed entries are skipped, never thrown.
 *
 * `projectSlugs` is the caller's reach, as the stored folder segment (`r2Slug(project.key)`): a
 * project outside it is never read.
 */
export async function listAllComponents(
	projectSlugs: ReadonlySet<string>,
): Promise<AuthoredComponentEntry[]> {
	const out: AuthoredComponentEntry[] = [];
	for (const def of await listFromPrefix(sharedComponentsPrefix)) {
		out.push({ projectKey: null, def });
	}
	let keys: string[];
	try {
		keys = await listAllKeys('editor/');
	} catch {
		keys = [];
	}
	for (const key of keys) {
		const match = PROJECT_COMPONENT_KEY.exec(key);
		if (!match) continue;
		if (!projectSlugs.has(match[1])) continue;
		const def = await readComponent(key);
		if (def) out.push({ projectKey: match[1], def });
	}
	return out;
}

/**
 * {@link listFromPrefix} but carrying each def's ETag (read via {@link getObjectTextWithEtag}
 * rather than the etag-discarding `readComponent`). A key that fails to READ throws out of
 * `listAllKeys`/the loop only for the whole-listing case (caught → `[]`); a key that reads
 * but fails to PARSE is skipped exactly like `readComponent`'s swallow, so a corrupt entry
 * simply doesn't list (and so never yields a bogus etag for a save to CAS against).
 */
async function listFromPrefixWithEtags(prefix: string): Promise<ComponentWithEtag[]> {
	let keys: string[];
	try {
		keys = await listAllKeys(prefix);
	} catch {
		return [];
	}
	const out: ComponentWithEtag[] = [];
	for (const key of keys) {
		if (!key.endsWith('.json')) continue;
		// Skip v2 historical snapshots (`<id>.v<N>.json`): one entry per component (its latest).
		if (VERSION_SNAPSHOT_KEY.test(key)) continue;
		const obj = await getObjectTextWithEtag(key);
		if (!obj) continue;
		try {
			const parsed: unknown = JSON.parse(obj.text);
			if (isComponentShape(parsed)) out.push({ def: normalizeComponent(parsed), etag: obj.etag });
		} catch {
			// A corrupt entry is skipped — it lists nowhere, mirroring readComponent's swallow.
		}
	}
	return out;
}

/** List + parse every `*.json` directly under a component prefix, skipping bad ones. */
async function listFromPrefix(prefix: string): Promise<ComponentDef[]> {
	let keys: string[];
	try {
		keys = await listAllKeys(prefix);
	} catch {
		return [];
	}
	const out: ComponentDef[] = [];
	for (const key of keys) {
		if (!key.endsWith('.json')) continue;
		// Skip v2 historical snapshots (`<id>.v<N>.json`): the library lists one entry
		// per component (its latest pointer), not every retained version.
		if (VERSION_SNAPSHOT_KEY.test(key)) continue;
		const def = await readComponent(key);
		if (def) out.push(def);
	}
	return out;
}

/**
 * Validate the minimum component contract and return the normalized def. Throws a
 * descriptive Error on a bad payload (surfaced as a 400 by the route). Mirrors
 * `saveTemplate`'s guard-then-normalize discipline.
 */
function validateComponent(component: ComponentDef): ComponentDef {
	if (typeof component !== 'object' || component === null) {
		throw new Error('Component must be an object.');
	}
	if (typeof component.id !== 'string' || !component.id.trim()) {
		throw new Error('Component requires a non-empty id.');
	}
	if (typeof component.name !== 'string' || !component.name.trim()) {
		throw new Error('Component requires a non-empty name.');
	}
	if (!Number.isInteger(component.version) || component.version < 1) {
		throw new Error('Component version must be a positive integer.');
	}
	if (component.scope !== 'shared' && component.scope !== 'project') {
		throw new Error("Component scope must be 'shared' or 'project'.");
	}
	if (!CATEGORIES.has(component.category)) {
		throw new Error("Component category must be one of 'ui', 'overlay', 'scenery'.");
	}
	if (!isContainerNode(component.root)) {
		throw new Error("Component root must be a node with kind 'container'.");
	}
	if (component.prop !== undefined && !normalizeProp(component.prop)) {
		throw new Error(
			`Component prop needs a zone kind, a fromZone.length param, and a collider with a deck, ramps, a snap, a known hole and at most ${PROP_MAX_SOLIDS} solids.`,
		);
	}
	return normalizeComponent(component);
}

/**
 * Coerce parsed/posted data into a clean `ComponentDef`, dropping malformed
 * params/signals/slots (mirrors `normalizeTemplate`). The `root` node tree is NOT
 * deep-normalized — node coercion is the editor doc normalizer's job (§8.3); here
 * we only verify `root` is a container and pass it through.
 */
export function normalizeComponent(raw: ComponentDef): ComponentDef {
	const def: ComponentDef = {
		id: raw.id.trim(),
		name: raw.name.trim(),
		version: raw.version,
		scope: raw.scope,
		category: raw.category,
		root: normalizePropDepths(
			normalizeRootRepeaters(normalizeRootListeners(identityComponentRoot(raw.root))),
		),
	};
	// Authoring/preview space (default 'game' = omitted). Only persist a non-default
	// value the editor understands; an unknown/absent value falls back to game space.
	if (raw.space === 'canvas' || raw.space === 'standard' || raw.space === 'background') {
		def.space = raw.space;
	}
	const params = normalizeParams(raw.params);
	if (params.length) def.params = params;
	const signals = normalizeSignals(raw.signals);
	if (signals.length) def.signals = signals;
	// The interface and the state machine (Rive plan Phase 5): kept as authored, malformed rows
	// dropped, like params. `signals` above stays as it is — it reads as trigger inputs
	// (`componentInputs`), nothing is migrated.
	const inputs = normalizeInputs(raw.inputs);
	if (inputs.length) def.inputs = inputs;
	const stateMachine = normalizeStateMachine(raw.stateMachine);
	if (stateMachine) def.stateMachine = stateMachine;
	// What the component tells Flow (Phase 6). Node listeners are normalized on the root above.
	const events = normalizeEvents(raw.events);
	if (events.length) def.events = events;
	// The param an instance's signal scope comes from, and the kind of part it names — kept only
	// while that param exists, so a deleted param can't leave the def scoped by nothing.
	if (typeof raw.signalScope === 'string' && params.some((p) => p.key === raw.signalScope)) {
		def.signalScope = raw.signalScope;
		if (typeof raw.signalScopeKind === 'string' && raw.signalScopeKind) {
			def.signalScopeKind = raw.signalScopeKind;
		}
	}
	// The coded part the def IS (Phase 12c) — a copy whose part was deleted still registers as it.
	if (typeof raw.standsFor === 'string' && raw.standsFor) def.standsFor = raw.standsFor;
	const copiedFrom = normalizeCopiedFrom(raw.copiedFrom, def);
	if (copiedFrom) def.copiedFrom = copiedFrom;
	const slots = normalizeSlots(raw.slots);
	if (slots.length) def.slots = slots;
	// The clips an arcade character plays in an online room (Salmons' S0 art).
	const characterClips = normalizeCharacterClips(raw.characterClips);
	if (characterClips) def.characterClips = characterClips;
	// A prop's collider and the zone params it reads (arcade-prop-components §2); the rules read it
	// compiled (`engine-mechanics` `compilePropShape`), which refuses what is unplayable.
	const prop = normalizeProp(raw.prop);
	if (prop) def.prop = prop;
	// Enforce "no binding without its param": drop node bindings that point at a param
	// dropped above (or deleted in the editor), so a corrupt def can't be saved and an
	// already-orphaned one self-heals on its next load/save.
	pruneOrphanParamBindings(def);
	// Editor-only ruler guides; the bake's closure resolvers strip them before a game sees the def.
	const guides = normalizeEditorGuides(raw.guides);
	if (guides) def.guides = guides;
	return def;
}

/**
 * The built-in a copy descends from (`ComponentDef.copiedFrom`): its id, and the node map with
 * only the entries naming a node the def still has. Dropped on a def that names itself.
 */
function normalizeCopiedFrom(input: unknown, def: ComponentDef): ComponentCopyLink | undefined {
	if (!isRecord(input) || typeof input.id !== 'string') return undefined;
	const id = input.id.trim();
	if (!id || id === def.id) return undefined;
	const nodes: Record<string, string> = {};
	if (isRecord(input.nodes)) {
		const own = new Set<string>();
		const walk = (node: LayoutNode): void => {
			own.add(node.id);
			if (node.kind === 'container') node.children.forEach(walk);
		};
		walk(def.root);
		for (const [copyId, twinId] of Object.entries(input.nodes)) {
			if (own.has(copyId) && typeof twinId === 'string' && twinId) nodes[copyId] = twinId;
		}
	}
	return Object.keys(nodes).length ? { id, nodes } : { id };
}

function normalizeParams(input: unknown): ComponentParam[] {
	if (!Array.isArray(input)) return [];
	const out: ComponentParam[] = [];
	for (const item of input) {
		if (!isRecord(item)) continue;
		if (typeof item.key !== 'string' || !item.key) continue;
		if (!PARAM_KINDS.has(item.kind as ComponentParam['kind'])) continue;
		const param: ComponentParam = { key: item.key, kind: item.kind as ComponentParam['kind'] };
		if ('default' in item) param.default = item.default;
		if (item.engineProvided === true) param.engineProvided = true;
		if (item.author === true) param.author = true;
		// `spineParam` links a `spineAnimation`/`spineSlot` dropdown to its sibling
		// `spine`-kind param — drop it on save and those dropdowns lose their source.
		if (typeof item.spineParam === 'string' && item.spineParam) param.spineParam = item.spineParam;
		if (typeof item.group === 'string' && item.group) param.group = item.group;
		if (typeof item.label === 'string' && item.label) param.label = item.label;
		if (typeof item.help === 'string' && item.help) param.help = item.help;
		if (Array.isArray(item.options)) {
			const options = item.options.filter((o): o is string => typeof o === 'string');
			if (options.length) param.options = options;
		}
		// A `component` param's filter: without it the picker offers every component.
		if (Array.isArray(item.fedParams)) {
			const fed = item.fedParams.filter((k): k is string => typeof k === 'string' && !!k);
			if (fed.length) param.fedParams = fed;
		}
		out.push(param);
	}
	return out;
}

function normalizeInputs(input: unknown): ComponentInput[] {
	if (!Array.isArray(input)) return [];
	const out: ComponentInput[] = [];
	const seen = new Set<string>();
	for (const item of input) {
		if (!isRecord(item)) continue;
		if (typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
		if (!INPUT_KINDS.has(item.kind as ComponentInput['kind'])) continue;
		seen.add(item.id);
		const row: ComponentInput = { id: item.id, kind: item.kind as ComponentInput['kind'] };
		if (row.kind === 'bool' && typeof item.default === 'boolean') row.default = item.default;
		if (
			row.kind === 'number' &&
			typeof item.default === 'number' &&
			Number.isFinite(item.default)
		) {
			row.default = item.default;
		}
		// A bool / number / text input may follow an engine value or a Flow variable (`var:<id>`).
		if (row.kind !== 'trigger' && typeof item.source === 'string' && item.source) {
			row.source = item.source;
		}
		// A text default is a localization key (plan §8) — anything else is not a default.
		if (row.kind === 'text' && isLocalizationKey(item.default)) row.default = item.default;
		if (typeof item.note === 'string' && item.note) row.note = item.note;
		out.push(row);
	}
	return out;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const point = (v: unknown): SmPoint | undefined =>
	isRecord(v) && finite(v.x) && finite(v.y) ? { x: v.x, y: v.y } : undefined;

/** A 1D blend state's block (P10.11): its points sorted by `at`, each a timeline and a finite
 *  value. Kept with one point (an edit in progress; validation flags it), dropped with none. */
function normalizeBlend(input: unknown): SmBlend1D | undefined {
	if (!isRecord(input) || typeof input.input !== 'string') return undefined;
	const points: SmBlendPoint[] = [];
	for (const item of Array.isArray(input.points) ? input.points : []) {
		if (!isRecord(item) || typeof item.timeline !== 'string' || !item.timeline) continue;
		if (!finite(item.at)) continue;
		points.push({ timeline: item.timeline, at: item.at });
	}
	if (!points.length) return undefined;
	points.sort((a, b) => a.at - b.at);
	return { input: input.input, points };
}

function normalizeStateMachine(input: unknown): ComponentStateMachine | undefined {
	if (!isRecord(input) || !Array.isArray(input.layers)) return undefined;
	const layers: SmLayer[] = [];
	const layerIds = new Set<string>();
	for (const raw of input.layers) {
		if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || layerIds.has(raw.id)) continue;
		layerIds.add(raw.id);
		const layer: SmLayer = {
			id: raw.id,
			entry: typeof raw.entry === 'string' ? raw.entry : '',
			states: [],
			transitions: [],
		};
		if (typeof raw.name === 'string' && raw.name) layer.name = raw.name;
		if (raw.disabled === true) layer.disabled = true;
		for (const item of Array.isArray(raw.states) ? raw.states : []) {
			if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue;
			const state: SmState = {
				id: item.id,
				timeline: typeof item.timeline === 'string' ? item.timeline : '',
			};
			if (typeof item.name === 'string' && item.name) state.name = item.name;
			if (finite(item.speed) && item.speed > 0) state.speed = item.speed;
			if (item.loop === true) state.loop = true;
			if (typeof item.offsetParam === 'string' && item.offsetParam) {
				state.offsetParam = item.offsetParam;
			}
			if (item.randomStart === true) state.randomStart = true;
			const pos = point(item.pos);
			if (pos) state.pos = pos;
			const onEnter = normalizeEnterActions(item.onEnter);
			if (onEnter.length) state.onEnter = onEnter;
			const onExit = normalizeEnterActions(item.onExit);
			if (onExit.length) state.onExit = onExit;
			const blend = normalizeBlend(item.blend);
			if (blend) {
				state.blend = blend;
				state.timeline = blend.points[0].timeline;
			}
			layer.states.push(state);
		}
		for (const item of Array.isArray(raw.transitions) ? raw.transitions : []) {
			if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue;
			if (typeof item.from !== 'string' || typeof item.to !== 'string') continue;
			const transition: SmTransition = { id: item.id, from: item.from, to: item.to };
			// A condition this build cannot read drops the WHOLE transition: keeping the others would
			// widen a guarded edge into one that fires on its exit time alone.
			const conditions = normalizeConditions(item.conditions);
			if (conditions === undefined) continue;
			if (conditions.length) transition.conditions = conditions;
			if (finite(item.exitTime)) transition.exitTime = item.exitTime;
			// Exit has no pose to mix into, so a blend on a transition to it means nothing.
			if (finite(item.blend) && item.blend > 0 && item.to !== 'exit') {
				transition.blend = item.blend;
				// The blend's options mean nothing without one.
				if (isCubicEase(item.ease)) {
					const [x1, y1, x2, y2] = item.ease;
					transition.ease = [x1, y1, x2, y2];
				}
				if (item.pauseSource === false) transition.pauseSource = false;
				if (item.allowExit === false) transition.allowExit = false;
			}
			if (item.disabled === true) transition.disabled = true;
			layer.transitions.push(transition);
		}
		if (isRecord(raw.pseudoPos)) {
			const pseudo: NonNullable<SmLayer['pseudoPos']> = {};
			for (const key of ['entry', 'any', 'exit'] as const) {
				const pos = point(raw.pseudoPos[key]);
				if (pos) pseudo[key] = pos;
			}
			if (Object.keys(pseudo).length) layer.pseudoPos = pseudo;
		}
		layers.push(layer);
	}
	return layers.length ? { layers } : undefined;
}

/** The conditions, or `undefined` when one is malformed (unknown op, a value of the wrong type). */
function normalizeConditions(input: unknown): SmCondition[] | undefined {
	if (input === undefined) return [];
	if (!Array.isArray(input)) return undefined;
	const out: SmCondition[] = [];
	for (const c of input) {
		if (!isRecord(c) || typeof c.input !== 'string' || !c.input) return undefined;
		if (!CONDITION_OPS.has(c.op as SmCondition['op'])) return undefined;
		const condition: SmCondition = { input: c.input, op: c.op as SmCondition['op'] };
		// A number condition may compare against the placed instance's param instead of a value.
		if (c.param !== undefined) {
			if (typeof c.param !== 'string' || !c.param) return undefined;
			if (condition.op !== 'fired') condition.param = c.param;
		}
		// `==` / `!=` may omit the value (the runtime reads a bool one as `true`; validation flags a
		// number one); an ordering op needs a value or a param, and a value of another type is
		// malformed.
		if (c.value !== undefined) {
			if (!(typeof c.value === 'boolean' || finite(c.value))) return undefined;
			if (condition.op !== 'fired') condition.value = c.value;
		} else if (ORDERING_OPS.has(condition.op) && !condition.param) return undefined;
		out.push(condition);
	}
	return out;
}

function normalizeSignals(input: unknown): ComponentSignal[] {
	if (!Array.isArray(input)) return [];
	const out: ComponentSignal[] = [];
	for (const item of input) {
		if (!isRecord(item)) continue;
		if (typeof item.key !== 'string' || !item.key) continue;
		const signal: ComponentSignal = { key: item.key };
		if (typeof item.note === 'string' && item.note) signal.note = item.note;
		out.push(signal);
	}
	return out;
}

function normalizeSlots(input: unknown): TemplateSlot[] {
	if (!Array.isArray(input)) return [];
	const out: TemplateSlot[] = [];
	for (const item of input) {
		if (!isRecord(item)) continue;
		if (typeof item.slotId !== 'string' || !item.slotId) continue;
		if (typeof item.kind !== 'string' || !SLOT_KINDS.has(item.kind as SlotKind)) continue;
		const slot: TemplateSlot = {
			slotId: item.slotId,
			name: typeof item.name === 'string' ? item.name : '',
			kind: item.kind as SlotKind,
		};
		if (item.required === true) slot.required = true;
		if (typeof item.mountComponent === 'string' && item.mountComponent) {
			slot.mountComponent = item.mountComponent;
		}
		if (Array.isArray(item.accepts)) {
			const accepts = item.accepts.filter(
				(a): a is 'sprite' | 'spine' | 'text' => a === 'sprite' || a === 'spine' || a === 'text',
			);
			if (accepts.length) slot.accepts = accepts;
		}
		out.push(slot);
	}
	return out;
}

/** Light shape check used to decide whether an R2 doc is usable as a component. */
function isComponentShape(input: unknown): input is ComponentDef {
	if (!isRecord(input)) return false;
	if (typeof input.id !== 'string' || !input.id) return false;
	if (typeof input.name !== 'string' || !input.name) return false;
	if (typeof input.version !== 'number') return false;
	if (input.scope !== 'shared' && input.scope !== 'project') return false;
	if (!CATEGORIES.has(input.category as ComponentCategory)) return false;
	return isContainerNode(input.root);
}

/**
 * A count-mode repeater's fields are the other node fields this normalizer reads
 * (`normalizeRepeaterCountFields`: a malformed `count` drops, so the node reads as a source-list
 * repeater; malformed variant / input entries drop). A tree without them is the same object.
 */
function normalizeRootRepeaters(root: ContainerNode): ContainerNode {
	const walk = (node: LayoutNode): LayoutNode => {
		if (!isRecord(node)) return node;
		if (node.kind === 'repeater') return normalizeRepeaterCountFields(node);
		if (node.kind !== 'container' || !Array.isArray(node.children)) return node;
		const children = node.children.map(walk);
		return children.some((c, i) => c !== node.children[i]) ? { ...node, children } : node;
	};
	return walk(root) as ContainerNode;
}

function isContainerNode(input: unknown): input is ContainerNode {
	return isRecord(input) && input.kind === 'container';
}

/**
 * A component `root` is authored in LOCAL space — the `componentInstance` node
 * positions it — so the root carries NO transform of its own. Stripping it here is
 * the authoritative invariant that keeps the engine path (which applies root's
 * transform via `LayoutNodeView`) and the editor canvas (which skips it) in
 * agreement, and stops a dropped instance from being offset by a baked-in scene
 * transform. Keeps only id/kind/children + optional box (width/height) + label, and a prop's
 * band for the whole tree (`propDepth` / `propZOffset`, not a transform).
 */
function identityComponentRoot(root: ContainerNode): ContainerNode {
	const next: ContainerNode = {
		id: root.id,
		kind: 'container',
		x: 0,
		y: 0,
		children: Array.isArray(root.children) ? root.children : [],
	};
	if (typeof root.width === 'number') next.width = root.width;
	if (typeof root.height === 'number') next.height = root.height;
	if (typeof root.label === 'string') next.label = root.label;
	if (root.propDepth !== undefined) next.propDepth = root.propDepth;
	if (root.propZOffset !== undefined) next.propZOffset = root.propZOffset;
	return next;
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}
