import {
	resolveComponentClosure,
	type ComponentDef,
	type LayoutDoc,
	type LayoutNode,
	type Scene,
} from 'engine-layout';
import {
	ComponentValidationError,
	loadComponent,
	loadComponentWithEtag,
	saveComponent,
} from '../../componentStorage';
import { loadDocWithEtag } from '../../editorStorage';
import { projectComponentKey, projectComponentsPrefix } from '../../projectPaths';
import { projectGameType } from '../../projects';
import { AdapterError, defineOp } from '../adapter';
import { NEW_DOC, baseEtagProp, baseOf, preconditionOf, projectOf } from './docs';
import {
	SKINNABLE,
	componentClosure,
	defLoader,
	lockOf,
	mathBinding,
	sceneHolders,
	type ComponentHolder,
	type DefLoader,
} from './mathLock';

/**
 * Invisible Component Editor art adapters (ADR-0011 §3), through `componentStorage.ts` (the
 * editor's own `loadComponentWithEtag` and `saveComponent`). A placed instance always draws the
 * latest def (editor §8.9), so a write to the def reaches every instance and no layout is written.
 * The builder re-points the art a component's nodes already show: a sprite's `assetKey` and
 * `region`, a rig's `assetKey` and `skin`, a flipbook's `clipId`, the fields `scene.update_nodes`
 * re-skins. Nothing else in the def changes, and a def a locked instance holds is never touched.
 */

const COMPONENT_ID = '^[A-Za-z0-9_.-]{1,120}$';
const ART_FIELDS = ['assetKey', 'region', 'skin', 'clipId'] as const;
type ArtField = (typeof ART_FIELDS)[number];

type Scope = 'project' | 'shared' | 'built-in';

interface Loaded {
	def: ComponentDef;
	scope: Scope;
	/** The token to hand back: the project def's ETag, `new` when a save makes the project's copy. */
	baseEtag: string;
}

async function loadDef(projectKey: string, id: string): Promise<Loaded> {
	const found = await loadComponentWithEtag(id, projectKey);
	if (!found) throw new AdapterError(404, 'unknown_component', `No component "${id}".`);
	const { def, etag } = found;
	if (etag !== null && def.scope === 'project') return { def, scope: 'project', baseEtag: etag };
	return { def, scope: etag === null ? 'built-in' : 'shared', baseEtag: NEW_DOC };
}

async function loadLayout(clientKey: string, projectKey: string) {
	const loaded = await loadDocWithEtag(clientKey, projectKey, await projectGameType(projectKey));
	if (loaded.corrupt) {
		throw new AdapterError(
			409,
			'unreadable_doc',
			"The project's layout is unreadable. A person must repair it in the Scene Editor.",
		);
	}
	// A project with no layout yet places nothing, whatever a fresh doc would seed.
	return loaded.etag === null ? { ...loaded.doc, scenes: [] } : loaded.doc;
}

/** The nodes of a def's tree, root first. */
function* defNodes(node: LayoutNode): Generator<LayoutNode> {
	yield node;
	if (node.kind === 'container') for (const child of node.children) yield* defNodes(child);
}

const artFieldsOf = (node: LayoutNode): readonly ArtField[] =>
	(SKINNABLE[node.kind] ?? []) as readonly ArtField[];

const artValue = (node: LayoutNode, field: ArtField): string | null =>
	(node as unknown as Record<string, unknown>)[field] === undefined
		? null
		: String((node as unknown as Record<string, unknown>)[field]);

interface HolderLock {
	holder: ComponentHolder;
	ids: Set<string>;
	deep: boolean;
	/** Why `lockOf` locks the holder, or `null`. */
	lock: string | null;
}

/** Each holder in the layout with what it places and whether it is locked. */
async function holderLocks(doc: LayoutDoc, defs: DefLoader): Promise<HolderLock[]> {
	const out: HolderLock[] = [];
	for (const holder of sceneHolders(doc.scenes as Scene[])) {
		const { ids, deep } = await componentClosure(holder.node, defs);
		const lock = await lockOf(holder.scene, holder.ancestors, holder.node, defs);
		out.push({ holder, ids, deep, lock });
	}
	return out;
}

/**
 * Why `def` is locked, or `null`: a locked instance holds it, or the def being written is itself
 * bound to the math (an unplaced def, or one that gained a math node).
 */
async function lockedFor(
	holders: HolderLock[],
	def: ComponentDef,
	defs: DefLoader,
): Promise<string | null> {
	const hit = holders.find((h) => h.lock && (h.ids.has(def.id) || h.deep));
	if (hit) {
		return `"${hit.holder.node.id}" on "${hit.holder.scene.id}" holds it and is ${hit.lock}`;
	}
	const own = await mathBinding(def.root, defs);
	return own ? `the def itself is bound to the math: ${own}` : null;
}

/** The top-level instances of `id`: placed in a scene, not inside another def. */
function instancesOf(doc: LayoutDoc, id: string): { screen: string; node: string }[] {
	const out: { screen: string; node: string }[] = [];
	for (const { scene, node } of sceneHolders(doc.scenes as Scene[])) {
		if (node.kind === 'componentInstance' && node.componentId === id) {
			out.push({ screen: scene.id, node: node.id });
		}
	}
	return out;
}

interface NodeRow {
	id: string;
	kind: LayoutNode['kind'];
	assetKey: string | null;
	region: string | null;
	skin: string | null;
	clipId: string | null;
	/** The art fields a param supplies per instance; this op leaves them alone. */
	paramBound: string[];
}

function nodeRows(def: ComponentDef): NodeRow[] {
	const rows: NodeRow[] = [];
	for (const node of defNodes(def.root)) {
		const fields = artFieldsOf(node);
		if (fields.length === 0) continue;
		rows.push({
			id: node.id,
			kind: node.kind,
			assetKey: artValue(node, 'assetKey'),
			region: artValue(node, 'region'),
			skin: artValue(node, 'skin'),
			clipId: artValue(node, 'clipId'),
			paramBound: fields.filter((f) => node.paramBindings?.[f] !== undefined),
		});
	}
	return rows;
}

interface DefListing {
	id: string;
	name: string;
	scope: Scope;
	version: number;
	instances: { screen: string; node: string }[];
	locked: string | null;
}

export const getDef = defineOp<
	{ id?: string },
	| { defs: DefListing[] }
	| {
			id: string;
			name: string;
			scope: Scope;
			version: number;
			nodes: NodeRow[];
			instances: { screen: string; node: string }[];
			locked: string | null;
			baseEtag: string;
	  }
>({
	tool: 'components',
	name: 'get_def',
	description:
		"The components the project's screens use. With no `id`: each def reachable from the screens (scope, latest version, the instances with screen and node, and `locked`: why components.update_art refuses it, or null). With an `id`: the re-skinnable nodes of the def (sprite assetKey/region, rig assetKey/skin, flipbook clipId, and which of those a param supplies), the `instances` (each top-level placement; a write to the def reaches every one, as a placement always draws the latest def), `locked`, and the baseEtag to hand back to components.update_art.",
	inputSchema: {
		type: 'object',
		properties: { id: { type: 'string', pattern: COMPONENT_ID } },
		additionalProperties: false,
	},
	agents: ['builder'],
	scope: 'project',
	write: false,
	handler: async (ctx, { id }) => {
		const { clientKey, projectKey } = projectOf(ctx);
		const defs = defLoader(projectKey, ctx.run);
		const doc = await loadLayout(clientKey, projectKey);
		const holders = await holderLocks(doc, defs);
		if (id) {
			const { def, scope, baseEtag } = await loadDef(projectKey, id);
			return {
				id: def.id,
				name: def.name,
				scope,
				version: def.version,
				nodes: nodeRows(def),
				instances: instancesOf(doc, id),
				locked: await lockedFor(holders, def, defs),
				baseEtag,
			};
		}
		const closure = await resolveComponentClosure(
			doc.scenes.flatMap((scene) => scene.nodes),
			(componentId) => loadComponent(componentId, projectKey),
		);
		const listing: DefListing[] = [];
		for (const def of Object.values(closure)) {
			const { scope } = await loadDef(projectKey, def.id);
			listing.push({
				id: def.id,
				name: def.name,
				scope,
				version: def.version,
				instances: instancesOf(doc, def.id),
				locked: await lockedFor(holders, def, defs),
			});
		}
		listing.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
		return { defs: listing };
	},
});

export interface ArtChange {
	node: string;
	assetKey?: string;
	region?: string;
	skin?: string;
	clipId?: string;
}

interface Refused {
	node: string;
	reason: string;
}

type Before = { node: string } & Partial<Record<ArtField, string | null>>;

/** Apply `change` to `node` in place, or say why not. Nothing is touched when it is refused. */
function applyArt(
	node: LayoutNode,
	change: ArtChange,
): { reason: string } | { before: Before; changed: boolean } {
	const asked = ART_FIELDS.filter((f) => change[f] !== undefined);
	if (asked.length === 0) return { reason: 'the change re-skins nothing' };
	const takes = artFieldsOf(node);
	const unfit = asked.filter((f) => !takes.includes(f));
	if (unfit.length) return { reason: `a ${node.kind} node has no ${unfit.join(', ')} to re-skin` };
	const bound = asked.filter((f) => node.paramBindings?.[f] !== undefined);
	if (bound.length) {
		return {
			reason: `${bound.join(', ')} ${bound.length === 1 ? 'is' : 'are'} bound to the param "${node.paramBindings![bound[0]]}", which decides that art per instance`,
		};
	}
	const before: Before = { node: node.id };
	let changed = false;
	for (const field of asked) {
		before[field] = artValue(node, field);
		if (before[field] !== change[field]) changed = true;
		Object.assign(node, { [field]: change[field] });
	}
	return { before, changed };
}

export const updateArt = defineOp<
	{ id: string; changes: ArtChange[]; baseEtag: string },
	{
		applied: { node: string }[];
		unchanged: string[];
		refused: Refused[];
		before: Before[];
		version: number;
		scope: Scope;
		baseEtag: string;
	}
>({
	tool: 'components',
	name: 'update_art',
	description:
		'Re-point the art of nodes inside a component def: a sprite takes `assetKey` and `region`, a rig `assetKey` and `skin`, a flipbook `clipId`. Nothing else changes: no tint, text, params, inputs, signals, state machine, timelines, transforms or slots, and nodes cannot be added, removed or reordered. A node whose art field a param supplies, an unknown node and a field the kind lacks are refused and listed in `refused`. A def held by an instance bound to the math is refused outright. A shared or built-in def is saved as the project\'s own copy (same id and version, baseEtag "new"). Every placed instance draws the saved def, so the write reaches them all and no layout is written. Hand back the baseEtag components.get_def returned; if the answer is a conflict, re-read and send the same changes again.',
	inputSchema: {
		type: 'object',
		properties: {
			id: { type: 'string', pattern: COMPONENT_ID },
			changes: {
				type: 'array',
				maxItems: 64,
				items: {
					type: 'object',
					properties: {
						node: { type: 'string', minLength: 1, maxLength: 120 },
						assetKey: { type: 'string', minLength: 1, maxLength: 400 },
						region: { type: 'string', minLength: 1, maxLength: 400 },
						skin: { type: 'string', minLength: 1, maxLength: 120 },
						clipId: { type: 'string', minLength: 1, maxLength: 120 },
					},
					required: ['node'],
					additionalProperties: false,
				},
			},
			baseEtag: baseEtagProp,
		},
		required: ['id', 'changes', 'baseEtag'],
		additionalProperties: false,
	},
	agents: ['builder'],
	scope: 'project',
	write: true,
	writes: (input, scope) => [
		projectComponentKey(scope.projectKey, input.id),
		projectComponentsPrefix(scope.projectKey),
	],
	handler: async (ctx, { id, changes, baseEtag }) => {
		const { clientKey, projectKey } = projectOf(ctx);
		const defs = defLoader(projectKey, ctx.run);
		const { def, scope, baseEtag: defEtag } = await loadDef(projectKey, id);
		const layout = await loadLayout(clientKey, projectKey);
		const locked = await lockedFor(await holderLocks(layout, defs), def, defs);
		if (locked)
			throw new AdapterError(403, 'locked', `The component "${id}" is locked: ${locked}.`);

		const next = structuredClone(def);
		const nodes = new Map([...defNodes(next.root)].map((n) => [n.id, n]));
		const applied: { node: string }[] = [];
		const unchanged: string[] = [];
		const refused: Refused[] = [];
		const before: Before[] = [];
		const seen = new Set<string>();
		for (const change of changes) {
			const node = nodes.get(change.node);
			if (!node) {
				refused.push({
					node: change.node,
					reason: 'the def has no such node; nodes cannot be added',
				});
			} else if (seen.has(change.node)) {
				refused.push({ node: change.node, reason: 'it is listed twice' });
			} else {
				seen.add(change.node);
				const result = applyArt(node, change);
				if ('reason' in result) refused.push({ node: change.node, reason: result.reason });
				else if (!result.changed) unchanged.push(change.node);
				else {
					applied.push({ node: change.node });
					before.push(result.before);
				}
			}
		}

		let version = def.version;
		let newDefEtag = defEtag;
		if (applied.length > 0) {
			// The editor's own request for a shared or built-in def: the project's copy, same id and version.
			const toSave: ComponentDef = scope === 'project' ? next : { ...next, scope: 'project' };
			try {
				const saved = await saveComponent(toSave, projectKey, preconditionOf(baseEtag));
				version = saved.version;
				newDefEtag = baseOf(saved.etag);
			} catch (e) {
				if (e instanceof ComponentValidationError) {
					throw new AdapterError(400, 'invalid_input', e.message);
				}
				throw e;
			}
		}

		return {
			applied,
			unchanged,
			refused,
			before,
			version,
			scope: applied.length > 0 ? 'project' : scope,
			baseEtag: newDefEtag,
		};
	},
});

export const COMPONENT_OPS = [getDef, updateArt];
