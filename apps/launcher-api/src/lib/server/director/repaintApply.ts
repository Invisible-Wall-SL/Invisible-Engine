import { nodeKey, ownerKey, repaintElements } from '$lib/repaint';
import {
	appliedNodes,
	bothForms,
	isApplied,
	same,
	shownAll,
	shownFonts,
	shownPictures,
	type AppliedNodes,
	type RepaintApplied,
} from '$lib/repaintApply';
import { dressComponent, dressScenes, type RepaintTiles } from '$lib/repaintDress';
import type { FontLook } from '$lib/repaintFonts';
import { paintingNow } from '$lib/repaintPaint';
import { deleteComponent, saveComponent } from '../componentStorage';
import { saveDoc } from '../editorStorage';
import { SUB } from '../projectPaths';
import { ConflictError, putObjectBytes, putObjectText } from '../r2';
import { loadRepaintDoc } from './repaint';
import { ensureFonts } from './repaintFonts';
import { saveApplied } from './repaintOriginal';
import {
	CAS_ATTEMPTS,
	artPage,
	artRegion,
	loadPaint,
	readGame,
	root,
	type RepaintScope,
} from './repaintPaint';
import { RunError } from './runs';

/**
 * Apply and Undo (ADR-0016 §5): the copy's new art and fonts on the original game, and off it again. Both
 * write only the art of the nodes concerned, over the screens as they are now, so work done on the
 * game meanwhile stays. A node whose art a person changed since the last Apply is left and named.
 *
 *   manifests/ui_repaint_<hash>.json + atlas/ui_repaint_<hash>.png   the applied art, never changed
 *   director/repaint-applied.json                                    what was changed, node by node
 *
 * The record is written BEFORE the screens, with the old values beside the new ones, so a request
 * that dies half way leaves a game that the next Apply or Undo still understands.
 */

type User = NonNullable<App.Locals['user']>;

export interface ApplyResult {
	applied: RepaintApplied | null;
	/** Names of the pieces left as they are, because somebody changed their art since. */
	left: string[];
}

type Game = Awaited<ReturnType<typeof readGame>>;
interface NewArt {
	shown: [string, string][];
	tiles: RepaintTiles;
	fonts: ReadonlyMap<string, FontLook>;
	/** Which element a piece got its art or font from. */
	elementOf: ReadonlyMap<string, string>;
}
const NO_ART: NewArt = { shown: [], tiles: new Map(), fonts: new Map(), elementOf: new Map() };

/** Put the copy's picked art on the original game. Running it again brings the game up to date. */
export async function applyRepaint(scope: RepaintScope): Promise<ApplyResult> {
	const { clientKey, projectKey } = scope.source;
	return settle(scope.user, scope.source, async (game) => {
		const [{ paint }, { doc }] = await Promise.all([
			loadPaint(scope.copy.clientKey, scope.copy.projectKey),
			loadRepaintDoc(scope.copy.clientKey, scope.copy.projectKey),
		]);
		if (paintingNow(paint)) {
			throw new RunError(409, 'painting', 'Wait for the paint to finish, then apply.');
		}
		const pictures = shownPictures(paint, game.model, doc);
		const words = shownFonts(game.model, doc);
		const shown = shownAll(pictures, words);
		if (!shown.length) {
			if (isApplied(game.applied)) return NO_ART;
			throw new RunError(409, 'nothing_painted', 'Nothing is painted yet, and no font is picked.');
		}
		const elements = repaintElements(game.model, doc.alone);
		const elementOf = new Map(
			shown.flatMap(([id]) => elements.get(id)!.refs.map((ref) => [ref, id] as const)),
		);
		const missing = await ensureFonts(
			scope.source,
			words.map(([, look]) => look),
		);
		if (missing.size) {
			throw new RunError(
				409,
				'no_font',
				`The game does not have the font ${[...missing].join(', ')}. Add it in the Font Maker, or pick another.`,
			);
		}
		const looks = new Map(words);
		const fonts = new Map(
			[...elementOf].flatMap(([ref, id]) => {
				const look = looks.get(id);
				return look ? [[ref, look] as const] : [];
			}),
		);
		if (!pictures.length) return { shown, tiles: new Map(), fonts, elementOf };

		const { png, pageKey, manifest, hash } = await artPage(scope, scope.source, pictures);
		const artKey = `${SUB.manifests(clientKey, projectKey)}/ui_repaint_${hash}.json`;
		await putObjectBytes(pageKey, png, 'image/png');
		await putObjectText(artKey, manifest, 'application/json');
		const tiles = new Map(
			[...elementOf].flatMap(([ref, id]) =>
				looks.has(id) ? [] : [[ref, `${artKey}::${artRegion(id)}`] as const],
			),
		);
		return { shown, tiles, fonts, elementOf };
	});
}

/** Give the original game its own art back. Needs no repaint copy. */
export const undoRepaint = (user: User, source: RepaintScope['source']): Promise<ApplyResult> =>
	settle(user, source, async (game) => {
		if (!isApplied(game.applied)) {
			throw new RunError(409, 'not_applied', 'No repaint is applied to this game.');
		}
		return NO_ART;
	});

async function settle(
	user: User,
	source: RepaintScope['source'],
	artFor: (game: Game) => Promise<NewArt>,
): Promise<ApplyResult> {
	/** Shared parts this request made the game's own, kept across its retries. */
	const made: Record<string, string> = {};
	for (let attempt = 1; ; attempt++) {
		try {
			return await once();
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}

	async function once(): Promise<ApplyResult> {
		const { clientKey, projectKey } = source;
		const game = await readGame({ source });
		const { shown, tiles, fonts, elementOf } = await artFor(game);
		const { applied, theirs } = game;
		const input = {
			model: game.model,
			tiles,
			fonts,
			dressed: [],
			from: root(source),
			to: root(source),
			skip: theirs,
		};
		const scenes = dressScenes(game.scenes, game.scenes, input);
		const parts = game.parts.map((c) => ({ ...c, next: dressComponent(c.def, c.def, input) }));

		const owners: Record<string, AppliedNodes> = {};
		const note = (owner: string, nodes: AppliedNodes) => {
			if (Object.keys(nodes).length) owners[owner] = nodes;
		};
		for (const [i, { id, nodes }] of game.scenes.entries()) {
			note(ownerKey({ kind: 'screen', id }), appliedNodes(nodes, scenes[i].nodes));
		}
		for (const { def, next } of parts) {
			note(
				ownerKey({ kind: 'component', id: def.id }),
				appliedNodes(def.root.children, next.root.children),
			);
		}

		// Art that a piece was left without is not on the game yet, so Apply stays on offer.
		const missing = new Set(
			[...elementOf].flatMap(([ref, id]) => {
				const piece = game.model.pieces.get(ref)!;
				const at = piece.param?.placement ?? nodeKey(piece.owner, piece.nodeId);
				return theirs.has(at) ? [id] : [];
			}),
		);
		const record: RepaintApplied = {
			version: 1,
			by: { uid: user.id, name: user.name ?? user.email },
			at: new Date().toISOString(),
			shown: shown.filter(([id]) => !missing.has(id)),
			refs: [...elementOf.keys()],
			owners,
			made: { ...applied?.made, ...made },
		};
		const etag = await saveApplied(
			clientKey,
			projectKey,
			{ ...record, owners: bothForms(applied?.owners ?? {}, owners) },
			game.appliedEtag,
		);

		for (const { def, stored, etag: storedEtag, next } of parts) {
			const own = stored.scope === 'project' && storedEtag !== null;
			// Still exactly what Apply wrote: with nothing left on it, the shared part takes over again.
			const ours = own && record.made[def.id] === storedEtag;
			if (ours && !owners[ownerKey({ kind: 'component', id: def.id })]) {
				await deleteComponent(def.id, 'project', projectKey, storedEtag);
				delete record.made[def.id];
				delete made[def.id];
				continue;
			}
			if (!own) delete record.made[def.id];
			if (same(next.root, stored.root)) continue;
			const saved = await saveComponent(
				{ ...next, scope: 'project' },
				projectKey,
				own ? storedEtag : null,
			);
			if ((ours || !own) && saved.etag) made[def.id] = record.made[def.id] = saved.etag;
			else delete record.made[def.id];
		}
		if (!same(scenes, game.stored.scenes)) {
			await saveDoc(clientKey, projectKey, { ...game.stored, scenes }, game.etag, 'always');
		}
		await saveApplied(clientKey, projectKey, record, etag);
		return {
			applied: isApplied(record) ? record : null,
			left: [...theirs].map((at) => nameOf(game, at)),
		};
	}
}

/** `<owner>/<node id>` in words. */
function nameOf(game: Game, at: string): string {
	const slash = at.lastIndexOf('/');
	const [owner, nodeId] = [at.slice(0, slash), at.slice(slash + 1)];
	const [kind, id] = [owner.slice(0, owner.indexOf(':')), owner.slice(owner.indexOf(':') + 1)];
	const place =
		kind === 'screen' ? game.scenes.find((s) => s.id === id)?.name : game.components.get(id)?.name;
	const piece = [...game.model.pieces.values()].find(
		(p) => (p.param?.placement ?? nodeKey(p.owner, p.nodeId)) === at,
	);
	return `${piece?.label ?? nodeId} (${place ?? id})`;
}
