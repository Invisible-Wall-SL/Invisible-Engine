import { createHash } from 'node:crypto';
import { freshDrivenSeedDoc } from 'engine-flow-v2';
import type { Scene } from 'engine-layout';
import {
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	packReferenceLayout,
} from 'engine-layout/pack-starter';
import { loadCinematic, saveCinematic, type CinematicDoc } from './cinematicStorage';
import { listComponents, loadStoredProjectComponent, saveComponent } from './componentStorage';
import { loadDocWithEtag, saveDoc } from './editorStorage';
import { loadFlowV2DocWithEtag, saveFlowV2Doc } from './flowV2Storage';
import { validateFlowV2Against } from './flowV2Validation';
import known from './packStarterPrints.json';
import { withPackSheets } from './packStarterFiles';
import { SUB } from './projectPaths';
import { ConflictError } from './r2';

/**
 * Bring a pack project made from an older starter up to the newest one, without touching what its
 * author changed. A project owns its copy of the starter, so a newer one reaches it no other way.
 *
 * `packStarterPrints.json` holds the fingerprint of every version of each starter part, newest last.
 * A stored part with an OLDER one is as the starter made it, so it is replaced; one with none of them
 * is the author's and stays. `check:pack-project --update` adds the newest.
 */

/** Per part, its fingerprints, newest last. */
export type StarterPrints = Record<string, string[]>;

const FLOW = 'flow';
const ORDER = 'screen order';
const screenPart = (id: string) => `screen ${id}`;
const componentPart = (id: string) => `component ${id}`;
const timelinePart = (id: string) => `timeline ${id}`;

/** What a save stamps on a doc, which says nothing about its content. */
const STAMPS = new Set(['version', 'updatedAt', 'saved_by']);

/** A stored part's fingerprint, the same in every project: its keys sorted, its save stamps and the
 *  project's own folder left out. */
function printOf(client: string, project: string, part: unknown): string {
	const sorted = (_key: string, value: unknown): unknown =>
		value && typeof value === 'object' && !Array.isArray(value)
			? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
			: value;
	const content = Array.isArray(part)
		? part
		: Object.fromEntries(Object.entries(part as object).filter(([key]) => !STAMPS.has(key)));
	const text = JSON.stringify(content, sorted).replaceAll(`${SUB.manifests(client, project)}/`, '');
	return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

const starterScreens = (client: string, project: string): Scene[] =>
	withPackSheets(client, project, packReferenceLayout().scenes);

const orderOf = (scenes: readonly Scene[], starter: readonly Scene[]): string[] =>
	scenes.map(({ id }) => id).filter((id) => starter.some((scene) => scene.id === id));

/** The fingerprint of every starter part a project has stored. */
export async function storedStarterPrints(
	client: string,
	project: string,
): Promise<Record<string, string>> {
	const print = (part: unknown) => printOf(client, project, part);
	const starter = starterScreens(client, project);
	const [layout, flow, components, timelines] = await Promise.all([
		loadDocWithEtag(client, project),
		loadFlowV2DocWithEtag(client, project),
		Promise.all(PACK_STARTER_COMPONENTS.map(({ id }) => loadStoredProjectComponent(id, project))),
		Promise.all(PACK_STARTER_TIMELINES.map(({ id }) => loadCinematic(client, project, id))),
	]);
	return Object.fromEntries([
		...(flow.doc ? [[FLOW, print(flow.doc)]] : []),
		[ORDER, print(orderOf(layout.doc.scenes, starter))],
		...layout.doc.scenes
			.filter(({ id }) => starter.some((scene) => scene.id === id))
			.map((scene) => [screenPart(scene.id), print(scene)]),
		...components.flatMap((stored) =>
			stored ? [[componentPart(stored.def.id), print(stored.def)]] : [],
		),
		...timelines.flatMap(({ doc }) => (doc ? [[timelinePart(doc.id), print(doc)]] : [])),
	]);
}

/** `scenes` with the starter's in the starter's order; one of the author's stays behind the one it
 *  followed. */
function inStarterOrder(scenes: readonly Scene[], starter: readonly Scene[]): Scene[] {
	const ids = new Set(starter.map(({ id }) => id));
	const own: Scene[] = [];
	const followers = new Map<string, Scene[]>();
	let last: string | undefined;
	for (const scene of scenes) {
		if (ids.has(scene.id)) last = scene.id;
		else if (last === undefined) own.push(scene);
		else followers.set(last, [...(followers.get(last) ?? []), scene]);
	}
	return [
		...own,
		...starter.flatMap(({ id }) => {
			const scene = scenes.find((s) => s.id === id);
			return scene ? [scene, ...(followers.get(id) ?? [])] : [];
		}),
	];
}

export type StarterUpdate = {
	/** The parts now as the newest starter has them. */
	updated: string[];
	/** The parts a newer starter changed that stay as the author left them. */
	kept: string[];
	/** The flow is the starter's own, but the newest does not run on the screens that were kept. */
	flowHeld: boolean;
};

export async function updatePackStarter(
	client: string,
	project: string,
	prints: StarterPrints = known,
): Promise<StarterUpdate> {
	const stored = await storedStarterPrints(client, project);
	const updated: string[] = [];
	const kept: string[] = [];
	const isOld = (part: string): boolean => {
		const print = stored[part];
		const versions = prints[part] ?? [];
		if (!print || print === versions.at(-1)) return false;
		if (versions.includes(print)) return true;
		if (versions.length > 1) kept.push(part);
		return false;
	};
	/** A save that lands in between is the author's, and wins. */
	const replace = async (parts: string[], save: () => Promise<unknown>): Promise<boolean> => {
		try {
			await save();
			updated.push(...parts);
			return true;
		} catch (e) {
			if (!(e instanceof ConflictError)) throw e;
			kept.push(...parts);
			return false;
		}
	};

	for (const def of PACK_STARTER_COMPONENTS) {
		if (!isOld(componentPart(def.id))) continue;
		const now = await loadStoredProjectComponent(def.id, project);
		if (!now) continue;
		await replace([componentPart(def.id)], () =>
			saveComponent(
				withPackSheets(client, project, { ...def, version: now.def.version }),
				project,
				now.etag,
			),
		);
	}
	for (const doc of PACK_STARTER_TIMELINES) {
		if (!isOld(timelinePart(doc.id))) continue;
		const now = await loadCinematic(client, project, doc.id);
		await replace([timelinePart(doc.id)], () =>
			saveCinematic(client, project, JSON.parse(JSON.stringify(doc)) as CinematicDoc, now.etag),
		);
	}

	const starter = starterScreens(client, project);
	const layout = await loadDocWithEtag(client, project);
	const old = starter.filter(({ id }) => isOld(screenPart(id)));
	const reorder = isOld(ORDER);
	if (old.length || reorder) {
		const scenes = layout.doc.scenes.map((scene) => old.find(({ id }) => id === scene.id) ?? scene);
		const next = { ...layout.doc, scenes: reorder ? inStarterOrder(scenes, starter) : scenes };
		const parts = [...old.map(({ id }) => screenPart(id)), ...(reorder ? [ORDER] : [])];
		if (await replace(parts, () => saveDoc(client, project, next, layout.etag, 'always')))
			layout.doc = next;
	}

	let flowHeld = false;
	if (isOld(FLOW)) {
		const flow = freshDrivenSeedDoc('pack');
		const now = await loadFlowV2DocWithEtag(client, project);
		// It names parts of the screens, so on a screen that stayed as it was it could refuse to publish.
		flowHeld = validateFlowV2Against(
			flow,
			layout.doc.scenes,
			null,
			{ version: 2, functions: [] },
			await listComponents({ projectKey: project }),
		).some(({ severity }) => severity === 'error');
		if (!flowHeld)
			await replace([FLOW], () => saveFlowV2Doc(client, project, flow, now.etag, 'always'));
	}
	return { updated, kept, flowHeld };
}

/** What the `/admin` Re-scaffold says of it; empty when there was nothing newer. */
export function starterUpdateMessage({ updated, kept, flowHeld }: StarterUpdate): string {
	const said: string[] = [];
	if (updated.length)
		said.push(
			`Updated ${updated.length} ${updated.length === 1 ? 'part' : 'parts'} of the pack starter to the newest.`,
		);
	if (kept.length) said.push(`Kept as you changed them: ${kept.join(', ')}.`);
	if (flowHeld)
		said.push(
			'Kept the flow: the newest one needs parts that the screens you changed do not have.',
		);
	return said.join(' ');
}
