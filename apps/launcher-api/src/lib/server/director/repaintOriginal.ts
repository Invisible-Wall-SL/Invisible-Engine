import type { ComponentDef, LayoutDoc, LayoutNode } from 'engine-layout';
import { ownerKey } from '$lib/repaint';
import { takeOff, type RepaintApplied } from '$lib/repaintApply';
import { listComponentsWithEtags } from '../componentStorage';
import { loadDocWithEtag } from '../editorStorage';
import { getObjectTextWithEtag, precondition, putObjectText } from '../r2';
import { directorPrefix } from './mockups';

/**
 * The original game with an applied repaint read past (ADR-0016 §5). What Apply changed is kept on
 * the game itself, in `director/repaint-applied.json`, so Undo outlives the repaint copy.
 */

const appliedKey = (client: string, project: string) =>
	`${directorPrefix(client, project)}/repaint-applied.json`;

export async function loadApplied(
	client: string,
	project: string,
): Promise<{ applied: RepaintApplied | null; etag: string | null }> {
	const found = await getObjectTextWithEtag(appliedKey(client, project));
	return found
		? { applied: JSON.parse(found.text) as RepaintApplied, etag: found.etag }
		: { applied: null, etag: null };
}

export const saveApplied = (
	client: string,
	project: string,
	applied: RepaintApplied,
	etag: string | null,
): Promise<string | null> =>
	putObjectText(
		appliedKey(client, project),
		JSON.stringify(applied),
		'application/json',
		precondition(etag),
	);

export interface OriginalComponent {
	/** With the repaint taken off. */
	def: ComponentDef;
	stored: ComponentDef;
	etag: string | null;
}

export interface Original {
	/** With the repaint taken off its screens. */
	doc: LayoutDoc;
	stored: LayoutDoc;
	etag: string | null;
	components: OriginalComponent[];
	applied: RepaintApplied | null;
	appliedEtag: string | null;
	/** `<owner>/<node id>` of what a person changed after Apply. */
	theirs: Set<string>;
}

export async function readOriginal(
	client: string,
	project: string,
	kind: string,
): Promise<Original> {
	const { applied, etag: appliedEtag } = await loadApplied(client, project);
	const [{ doc: stored, etag }, entries] = await Promise.all([
		loadDocWithEtag(client, project, kind),
		listComponentsWithEtags({ projectKey: project }),
	]);
	const theirs = new Set<string>();
	const original = (owner: string, nodes: LayoutNode[]) => {
		const off = takeOff(nodes, applied?.owners[owner]);
		for (const id of off.theirs) theirs.add(`${owner}/${id}`);
		return off.nodes;
	};
	const scenes = stored.scenes.map((scene) => {
		const nodes = original(ownerKey({ kind: 'screen', id: scene.id }), scene.nodes);
		return nodes === scene.nodes ? scene : { ...scene, nodes };
	});
	const components = entries.map(({ def, etag: defEtag }): OriginalComponent => {
		const children = original(ownerKey({ kind: 'component', id: def.id }), def.root.children);
		return {
			def: children === def.root.children ? def : { ...def, root: { ...def.root, children } },
			stored: def,
			etag: defEtag,
		};
	});
	return { doc: { ...stored, scenes }, stored, etag, components, applied, appliedEtag, theirs };
}
