import type { SoundEntry } from 'engine-layout';
import { packStarterEffects } from 'engine-layout/pack-starter';
import type { GameConfigDoc, PackCardDef } from 'game-config';
import { saveEffect } from './fxStorage';
import files from './packStarterFiles.json';
import { SUB, soundFileKey } from './projectPaths';
import { precondition, putObjectBytes, putObjectText } from './r2';
import { saveSoundsDoc } from './soundsStorage';

/**
 * The files a new pack project starts with beside its documents: its sounds, its sheets (the pictures
 * its particles are drawn from, the icons and lights of its screens, the demo's card faces) and the
 * effects (`docs/design/pack-template.md`). They are the project's own, so an author replaces a sound
 * in Invisible Sound, a burst in Invisible FX and a picture in the sheet tools.
 * `scripts/pack-starter/make-files.mjs` makes the bytes.
 */
const PARTICLES = 'pack_particles';

const bytes = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, 'base64'));

export const packSheetKey = (client: string, project: string, sheet: string): string =>
	`${SUB.manifests(client, project)}/${sheet}.json`;
export const packParticlesKey = (client: string, project: string): string =>
	packSheetKey(client, project, PARTICLES);

/** `doc` with the starter's sheets, which its documents know by name, found in this project: a
 *  picture's `assetKey` and a `<sheet>::<region>` reference both take the sheet's manifest key. */
export function withPackSheets<T>(client: string, project: string, doc: T): T {
	const names = new Set(files.sheets.map(({ name }) => name));
	const stamped = (field: string, value: unknown): unknown => {
		if (typeof value !== 'string') return value;
		const [sheet, region, more] = value.split('::');
		if (!names.has(sheet) || more !== undefined) return value;
		if (region !== undefined) return `${packSheetKey(client, project, sheet)}::${region}`;
		return field === 'assetKey' ? packSheetKey(client, project, sheet) : value;
	};
	return JSON.parse(JSON.stringify(doc), stamped) as T;
}

/** What the pictures themselves say of them. */
const PRINTED = { game: 'Magic: The Gathering', set: 'Secret Lair Drop', year: '2026' };
/** The demo's cards, each dealt at any rarity: what the packs of a new project hold until its author
 *  lists their own in Game Config. */
const CARDS: PackCardDef[] = [
	{ id: 'duncan-idaho', name: 'Duncan Idaho, Desert Envoy', language: 'English', grade: 'PSA 9' },
	{
		id: 'ornithopter',
		name: 'Ornithopter',
		number: '7212',
		language: 'English',
		grade: 'PSA 10',
		artist: 'Owen Freeman',
	},
	{
		id: 'tidal-barracuda',
		name: 'Tidal Barracuda',
		language: 'English',
		grade: 'PSA 8',
		artist: 'Lazygawd',
	},
].map((card) => ({ ...PRINTED, ...card, image: `pack_cards::${card.id}` }));

/** What a new pack project's Game Config starts from: the kind's default, with cards to deal. */
export const packStarterConfig = (
	client: string,
	project: string,
	config: GameConfigDoc,
): GameConfigDoc =>
	withPackSheets(client, project, { ...config, pack: { cards: CARDS, ...config.pack } });

/** The library's rows, each under its own name as its id and file. */
const soundEntries = (): SoundEntry[] =>
	files.sounds.map(({ name, section, durationMs }) => ({
		id: name,
		name,
		kind: 'sfx',
		section,
		file: `${name}.mp3`,
		durationMs,
		status: 'approved',
		origin: 'builtin',
	}));

/** Every write the seed makes, create-only, the files a document names before the document. */
export function packStarterWrites(
	client: string,
	project: string,
): readonly (() => Promise<unknown>)[] {
	const create = precondition(null);
	return [
		...files.sounds.map(
			({ name, data }) =>
				() =>
					putObjectBytes(
						soundFileKey(client, project, `${name}.mp3`),
						bytes(data),
						'audio/mpeg',
						create,
					),
		),
		() => saveSoundsDoc(client, project, { version: 1, entries: soundEntries() }, null),
		...files.sheets.flatMap(({ name, type, width, height, regions, data }) => {
			const file = `${name}.${type}`;
			const page = `${SUB.atlas(client, project)}/${file}`;
			const manifest = {
				atlas: { source_image: file, source_image_path: page, width, height },
				regions,
			};
			const mime = type === 'jpg' ? 'image/jpeg' : 'image/png';
			return [
				() => putObjectBytes(page, bytes(data), mime, create),
				() =>
					putObjectText(
						packSheetKey(client, project, name),
						JSON.stringify(manifest, null, 2),
						'application/json',
						create,
					),
			];
		}),
		...packStarterEffects(packParticlesKey(client, project)).map(
			(effect) => () => saveEffect(client, project, effect, null, null),
		),
	];
}
