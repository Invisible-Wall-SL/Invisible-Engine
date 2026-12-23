import type { SoundEntry } from 'engine-layout';
import { packStarterEffects } from 'engine-layout/pack-starter';
import { saveEffect } from './fxStorage';
import files from './packStarterFiles.json';
import { SUB, soundFileKey } from './projectPaths';
import { precondition, putObjectBytes, putObjectText } from './r2';
import { saveSoundsDoc } from './soundsStorage';

/**
 * The files a new pack project starts with beside its documents: its sounds, the sheet its particles
 * are drawn from and the effects over that sheet (`docs/design/pack-template.md`). They are the
 * project's own, so an author replaces a sound in Invisible Sound, a burst in Invisible FX and the
 * pictures in the sheet tools. `scripts/pack-starter/make-files.mjs` makes the bytes.
 */
const SHEET = 'pack_particles';

const bytes = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, 'base64'));

export const packParticlesKey = (client: string, project: string): string =>
	`${SUB.manifests(client, project)}/${SHEET}.json`;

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
	const { width, height, regions, data } = files.sheet;
	const page = `${SUB.atlas(client, project)}/${SHEET}.png`;
	const manifest = {
		atlas: { source_image: `${SHEET}.png`, source_image_path: page, width, height },
		regions,
	};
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
		() => putObjectBytes(page, bytes(data), 'image/png', create),
		() =>
			putObjectText(
				packParticlesKey(client, project),
				JSON.stringify(manifest, null, 2),
				'application/json',
				create,
			),
		...packStarterEffects(packParticlesKey(client, project)).map(
			(effect) => () => saveEffect(client, project, effect, null, null),
		),
	];
}
