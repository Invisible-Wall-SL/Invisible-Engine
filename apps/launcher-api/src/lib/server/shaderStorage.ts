import { customElementFxKind, type CustomElementFx } from 'constants-shared/elementFx';
import {
	analyzeShaderGraph,
	compileShaderEffect,
	customGlslSignature,
	hasCustomGlsl,
	normalizeShaderGraphDoc,
	type GraphIssue,
	type ShaderGraphDoc,
} from 'engine-shadergraph';
import { mapWithConcurrency } from './concurrency';
import { deleteDocWithBackup, putDocWithBackup, type BackupMode } from './docBackups';
import {
	SHARED_SHADERS_PREFIX,
	SUB,
	shaderDocBackupTarget,
	shaderDocKey,
	shaderSlug,
	sharedShaderDocBackupTarget,
	sharedShaderDocKey,
} from './projectPaths';
import { deleteObject, getObjectTextWithEtag, listAllKeys } from './r2';

/**
 * R2 load/save for Invisible Shader Graph docs (`docs/design/invisible-shader-graph.md` §8 step 4).
 * A project holds many graphs, one file each (`shaderDocKey`), beside the studio-shared library
 * (`sharedShaderDocKey`). A project's graph shadows a shared one of the same id, so the project's
 * SET is its own graphs plus the shared ones it does not override: that set is what its editors
 * register and what its game ships.
 *
 * `normalizeShaderGraphDoc` is the gatekeeper: a graph is saved while it is being built, so it
 * keeps broken wiring and bad values (the compiler reports those) and drops anything that is not
 * part of the doc.
 */

/** R2 reads in flight at once while a set loads (every editor page load, boot and Publish). */
const SHADER_IO_CONCURRENCY = 8;

/**
 * The largest graph a save takes, as stored. A graph compiles on every editor page load, authoring
 * boot and Publish; a real one is tens of KB, and this bounds what one save can cost them.
 */
export const SHADER_DOC_MAX_BYTES = 512 * 1024;

/** A save over {@link SHADER_DOC_MAX_BYTES}. */
export class ShaderTooLargeError extends Error {
	constructor(readonly bytes: number) {
		super(`A shader graph is at most ${SHADER_DOC_MAX_BYTES} bytes; this one is ${bytes}.`);
		this.name = 'ShaderTooLargeError';
	}
}

/** A save or publish that adds or changes Custom GLSL, by someone without `shaderCustomGlsl`. */
export class CustomGlslNotAllowedError extends Error {
	constructor() {
		super('Only an admin can add custom GLSL or change its code or ports.');
		this.name = 'CustomGlslNotAllowedError';
	}
}

export interface ShaderRow {
	id: string;
	name: string;
	description: string;
	/** From the studio-shared library rather than the project. */
	shared: boolean;
	/** The project's own graph, and the library has one of its id (it was published, or shadows one). */
	inLibrary?: boolean;
	/** The stored version of the project's own graph: what a delete from the list names. */
	etag?: string;
}

/** A graph that did not compile, so it is not part of what plays. */
export interface ShaderSkip {
	id: string;
	name: string;
	errors: string[];
}

export interface CompiledShaderSet {
	effects: CustomElementFx[];
	skipped: ShaderSkip[];
}

/**
 * The id of a graph's key (`<prefix>/<id>.json`), or '' for any other: a key in a sub-folder, or
 * whose name is not a slug, is not one (`/` is never part of a slug).
 */
function idOfKey(prefix: string, key: string): string {
	const rest = key.slice(prefix.length + 1);
	if (!rest.endsWith('.json')) return '';
	const id = rest.slice(0, -'.json'.length);
	return shaderSlug(id) === id ? id : '';
}

type StoredGraph = { doc: ShaderGraphDoc; etag: string | null };

async function readDocs(prefix: string): Promise<StoredGraph[]> {
	const found = (await listAllKeys(`${prefix}/`))
		.map((key) => ({ key, id: idOfKey(prefix, key) }))
		.filter((f) => f.id);
	const docs = await mapWithConcurrency(found, SHADER_IO_CONCURRENCY, async ({ key, id }) => {
		const raw = await getObjectTextWithEtag(key);
		if (!raw?.text) return undefined;
		try {
			return { doc: normalizeShaderGraphDoc(JSON.parse(raw.text), id), etag: raw.etag };
		} catch {
			return undefined;
		}
	});
	return docs.filter((d): d is StoredGraph => !!d);
}

/** The project's set: its own graphs, then the shared graphs it does not override, by name. */
export async function loadShaderSet(
	clientKey: string,
	projectKey: string,
): Promise<{ doc: ShaderGraphDoc; shared: boolean; inLibrary: boolean; etag: string | null }[]> {
	const [own, library] = await Promise.all([
		readDocs(SUB.shaders(clientKey, projectKey)),
		readDocs(SHARED_SHADERS_PREFIX),
	]);
	const ids = new Set(own.map((s) => s.doc.id));
	const libraryIds = new Set(library.map((s) => s.doc.id));
	const shared = library.filter((s) => !ids.has(s.doc.id));
	return [
		...own.map((s) => ({ ...s, shared: false, inLibrary: libraryIds.has(s.doc.id) })),
		...shared.map((s) => ({ ...s, shared: true, inLibrary: true })),
	].sort((a, b) => a.doc.name.localeCompare(b.doc.name) || a.doc.id.localeCompare(b.doc.id));
}

export async function listShaders(clientKey: string, projectKey: string): Promise<ShaderRow[]> {
	return (await loadShaderSet(clientKey, projectKey)).map(({ doc, shared, inLibrary, etag }) => ({
		id: doc.id,
		name: doc.name || doc.id,
		description: doc.description ?? '',
		shared,
		...(!shared && inLibrary ? { inLibrary } : {}),
		...(!shared && etag ? { etag } : {}),
	}));
}

const errorText = (issue: GraphIssue): string =>
	issue.node ? `${issue.node}: ${issue.message}` : issue.message;

/**
 * `compileShaderEffect`, its errors as text. A compile that throws is a compiler bug a stored doc
 * found: it answers as this doc's error, so one doc never fails a project's whole set.
 */
function compileStored(
	doc: ShaderGraphDoc,
): { ok: true; effect: CustomElementFx } | { ok: false; errors: string[] } {
	try {
		const result = compileShaderEffect(doc);
		return result.ok
			? result
			: { ok: false, errors: result.issues.filter((i) => i.level === 'error').map(errorText) };
	} catch (e) {
		console.error(`[shaders] compiling "${doc.id}" threw`, e);
		return { ok: false, errors: ['The compiler failed on this graph.'] };
	}
}

/** Compile every doc: what plays as `custom:<id>`, and what did not compile and why. */
export function compileShaderSet(docs: readonly ShaderGraphDoc[]): CompiledShaderSet {
	const effects: CustomElementFx[] = [];
	const skipped: ShaderSkip[] = [];
	for (const doc of docs) {
		const result = compileStored(doc);
		if (result.ok) effects.push(result.effect);
		else skipped.push({ id: doc.id, name: doc.name || doc.id, errors: result.errors });
	}
	return { effects, skipped };
}

/** The project's set, compiled: what its editors register with `setCustomElementFx`. */
export async function compileProjectShaders(
	clientKey: string,
	projectKey: string,
): Promise<CompiledShaderSet> {
	return compileShaderSet((await loadShaderSet(clientKey, projectKey)).map((s) => s.doc));
}

/** What a tool drawing a compiled effect reads beside it, which the effect itself does not carry. */
export interface ShaderGraphCost {
	id: string;
	/** From the studio-shared library: `/shaders` opens it with `&shared=1`. */
	shared: boolean;
	/** Work and reads of the element per pixel (`analyzeShaderGraph`). */
	cost: number;
	samples: number;
}

/**
 * The project's set compiled (`compileProjectShaders`), plus each compiled graph's cost and where
 * it lives: what `GET /api/shaders/effects` answers. `/fx` weighs a material's load with the cost.
 */
export async function compileProjectShadersWithCosts(
	clientKey: string,
	projectKey: string,
): Promise<CompiledShaderSet & { costs: ShaderGraphCost[] }> {
	const set = await loadShaderSet(clientKey, projectKey);
	const compiled = compileShaderSet(set.map((s) => s.doc));
	const kinds = new Set<string>(compiled.effects.map((e) => e.spec.kind));
	const costs = set
		.filter(({ doc }) => kinds.has(customElementFxKind(doc.id)))
		.flatMap(({ doc, shared }) => {
			// As `compileStored`: an analysis that throws costs that graph its entry, never the set.
			try {
				const { cost, samples } = analyzeShaderGraph(doc);
				return [{ id: doc.id, shared, cost, samples }];
			} catch (e) {
				console.error(`[shaders] analysing "${doc.id}" threw`, e);
				return [];
			}
		});
	return { ...compiled, costs };
}

/**
 * The compiled effects a page registers with `setCustomElementFx`. A failed read lists none rather
 * than failing the page: an entry naming one then shows as unreadable and is kept as saved.
 */
export async function loadCustomElementFx(
	clientKey: string,
	projectKey: string,
): Promise<CustomElementFx[]> {
	try {
		return (await compileProjectShaders(clientKey, projectKey)).effects;
	} catch (e) {
		console.error(`[shaders] could not compile ${clientKey}/${projectKey}'s shader graphs`, e);
		return [];
	}
}

/**
 * One graph and the ETag of its stored doc, for the save's compare-and-swap (`null` when it does
 * not exist yet). The project's own graph wins; `shared` reads the library's instead.
 */
export async function loadShader(
	clientKey: string,
	projectKey: string,
	rawId: string,
	shared = false,
): Promise<{ doc: ShaderGraphDoc; etag: string | null; exists: boolean }> {
	const id = shaderSlug(rawId);
	const key = shared ? sharedShaderDocKey(id) : shaderDocKey(clientKey, projectKey, id);
	const obj = await getObjectTextWithEtag(key);
	let raw: unknown;
	try {
		raw = obj ? JSON.parse(obj.text) : undefined;
	} catch {
		raw = undefined;
	}
	return { doc: normalizeShaderGraphDoc(raw, id), etag: obj?.etag ?? null, exists: !!obj };
}

/**
 * Whether `doc` holds Custom GLSL the project does not already store for `id` (its own graph, else
 * the shared one it would shadow): a node added (a copy of one included), or one's code or ports
 * changed. Removing a node, or editing around one, adds none. Also the ETag of the project's own
 * graph as read (null when it has none), which the write is then pinned to.
 */
async function customGlslAdded(
	clientKey: string,
	projectKey: string,
	id: string,
	doc: ShaderGraphDoc,
): Promise<{ adds: boolean; storedEtag: string | null }> {
	const own = await loadShader(clientKey, projectKey, id);
	const stored = own.exists ? own.doc : (await loadShader(clientKey, projectKey, id, true)).doc;
	const known = new Map<string, number>();
	for (const definition of customGlslSignature(stored)) {
		known.set(definition, (known.get(definition) ?? 0) + 1);
	}
	let adds = false;
	for (const definition of customGlslSignature(doc)) {
		const left = known.get(definition) ?? 0;
		if (left === 0) adds = true;
		known.set(definition, left - 1);
	}
	return { adds, storedEtag: own.exists ? own.etag : null };
}

/**
 * Save a project's graph under its slugged id. `baseEtag: null` asserts the id is free, which stops
 * a new graph replacing a colleague's of the same name; a stale ETag is refused the same way
 * (`ConflictError`). A graph over {@link SHADER_DOC_MAX_BYTES} is refused (`ShaderTooLargeError`).
 * The bytes it replaces are kept as a backup (`docBackups.ts`), `mode` as for every doc: `'auto'`
 * coalesces a run of saves, `'always'` (a restore, a wholesale swap) keeps one each time.
 *
 * Unless `mayWriteCustomGlsl` (the saver holds `shaderCustomGlsl`), a graph that adds Custom GLSL
 * (a copy included) or changes its code or ports is refused (`CustomGlslNotAllowedError`). The
 * stored version it is judged against is read before the write, which is pinned to it: by
 * `baseEtag`, or, for a forced save, by the ETag read.
 */
export async function saveShader(
	clientKey: string,
	projectKey: string,
	rawDoc: unknown,
	baseEtag?: string | null,
	mode: BackupMode = 'auto',
	mayWriteCustomGlsl = false,
): Promise<{ id: string; doc: ShaderGraphDoc; etag: string | null }> {
	const requested =
		typeof rawDoc === 'object' && rawDoc !== null && 'id' in rawDoc && typeof rawDoc.id === 'string'
			? rawDoc.id
			: 'shader';
	const id = shaderSlug(requested);
	const doc = normalizeShaderGraphDoc(rawDoc, id);
	const text = JSON.stringify(doc, null, '\t');
	const bytes = Buffer.byteLength(text);
	if (bytes > SHADER_DOC_MAX_BYTES) throw new ShaderTooLargeError(bytes);
	let precondition = baseEtag;
	if (!mayWriteCustomGlsl && hasCustomGlsl(doc)) {
		const { adds, storedEtag } = await customGlslAdded(clientKey, projectKey, id, doc);
		if (adds) throw new CustomGlslNotAllowedError();
		// Judged against the version just read: a forced write is pinned to it too, so one that
		// landed meanwhile (an admin's new code) answers a conflict instead of being overwritten.
		if (precondition === undefined) precondition = storedEtag;
	}
	const etag = await putDocWithBackup(
		shaderDocBackupTarget(clientKey, projectKey, id),
		text,
		precondition,
		mode,
	);
	return { id, doc, etag };
}

/**
 * Delete a project's graph, its last version kept in History; the shared library is never touched.
 * `baseEtag` is the version the author saw: when someone saved since, this throws `ConflictError`
 * and deletes nothing. `undefined` deletes whatever is stored now, the author's "delete anyway".
 */
export async function deleteShader(
	clientKey: string,
	projectKey: string,
	rawId: string,
	baseEtag?: string,
): Promise<{ id: string }> {
	const id = shaderSlug(rawId);
	await deleteDocWithBackup(
		shaderDocBackupTarget(clientKey, projectKey, id),
		baseEtag,
		deleteObject,
	);
	return { id };
}

/** A publish of a graph the project does not have. */
export class ShaderNotFoundError extends Error {
	constructor(readonly id: string) {
		super(`This project has no shader effect "${id}".`);
		this.name = 'ShaderNotFoundError';
	}
}

/** A publish of a graph that does not compile: it would reach every project and play nothing. */
export class ShaderDoesNotCompileError extends Error {
	constructor(
		readonly id: string,
		readonly errors: string[],
	) {
		super(`"${id}" does not compile, so it cannot go to the studio library.`);
		this.name = 'ShaderDoesNotCompileError';
	}
}

/**
 * Publish a project's graph to the studio-shared library: its stored doc, as saved, copied to
 * `_shared/shaders/<id>.json`, which every project's set then takes in (a project with its own graph
 * of that id keeps its own). `replace: false` asserts the library has no graph of that id
 * (`ConflictError` when it has); `replace: true` is the publisher's explicit overwrite. Either way the
 * bytes a publish replaces are kept (`'always'`), so a publish can be undone. A graph that does not
 * compile is refused.
 */
export async function publishShader(
	clientKey: string,
	projectKey: string,
	rawId: string,
	replace: boolean,
	mayWriteCustomGlsl = false,
): Promise<{ id: string; etag: string | null }> {
	const id = shaderSlug(rawId);
	const { doc, exists } = await loadShader(clientKey, projectKey, id);
	if (!exists) throw new ShaderNotFoundError(id);
	// The library reaches every project: putting Custom GLSL there takes the capability too.
	if (!mayWriteCustomGlsl && hasCustomGlsl(doc)) throw new CustomGlslNotAllowedError();
	const compiled = compileStored(doc);
	if (!compiled.ok) throw new ShaderDoesNotCompileError(id, compiled.errors);
	const text = JSON.stringify(doc, null, '\t');
	const bytes = Buffer.byteLength(text);
	if (bytes > SHADER_DOC_MAX_BYTES) throw new ShaderTooLargeError(bytes);
	const etag = await putDocWithBackup(
		sharedShaderDocBackupTarget(id),
		text,
		replace ? undefined : null,
		'always',
	);
	return { id, etag };
}

/**
 * Remove a graph from the studio-shared library, its last version kept in the library's history.
 * Projects that place it and have no graph of their own of that id then ship nothing for it (Publish
 * names those entries). Idempotent.
 */
export async function unpublishShader(rawId: string): Promise<{ id: string }> {
	const id = shaderSlug(rawId);
	await deleteDocWithBackup(sharedShaderDocBackupTarget(id), undefined, deleteObject);
	return { id };
}
