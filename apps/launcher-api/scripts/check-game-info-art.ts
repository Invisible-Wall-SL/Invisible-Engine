/**
 * RULE 8 for the info pages' pictures (`docs/design/game-info-pages.md` §7.1): an atlas region an
 * info block pictures (`info.sections.*.blocks.*.picture` / `custom[].picture`,
 * `{ kind: 'art', key: '<manifest>::<region>' }`) is named only in the game config, so no scene walk
 * sees it. The REAL `exportEditorArt`, over an in-memory R2, must ship the sheet that packs it under
 * `deploy/editor-art/` and count the frame as used (not dangling); a sheet nothing names does not
 * ship, a symbol picture ships nothing of its own, and without `info` the export is what it was.
 *
 *   pnpm --filter launcher-api check:game-info-art   (run by the root `pnpm check:game-info`)
 *
 * The rest of the chain is the editor art's own: the bake embeds the index, the pull mirrors the
 * files, and the boot keeps the sheet because the game config names the key (`apps/lines`
 * `stockAssets.fixture.ts`).
 */
import { createHash } from 'node:crypto';
import { mock } from 'node:test';

import type { GameConfigDoc } from 'game-config';

interface Stored {
	text: string;
	modified: number;
}
const bucket = new Map<string, Stored>();
const under = (prefix: string) =>
	[...bucket.entries()]
		.filter(([key]) => key.startsWith(prefix))
		.map(([key, o]) => ({ key, size: o.text.length, lastModified: o.modified }));
const etagOf = (o: Stored) => `"${createHash('md5').update(o.text).digest('hex')}"`;
const r2Url = new URL('../src/lib/server/r2.ts', import.meta.url).href;
const realR2 = await import(r2Url);
mock.module(r2Url, {
	namedExports: {
		...realR2,
		getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
		getObjectTextWithEtag: async (key: string) => {
			const o = bucket.get(key);
			return o ? { text: o.text, etag: etagOf(o) } : null;
		},
		getObjectBytes: async (key: string) => {
			const o = bucket.get(key);
			return o
				? { body: new TextEncoder().encode(o.text), contentType: 'application/json', etag: null }
				: null;
		},
		putObjectText: async (key: string, text: string) => {
			const stored = { text, modified: Date.now() };
			bucket.set(key, stored);
			return etagOf(stored);
		},
		copyObject: async (from: string, to: string) => {
			const o = bucket.get(from);
			if (o) bucket.set(to, { ...o });
			return !!o;
		},
		deleteObjects: async (keys: string[]) => {
			for (const key of keys) bucket.delete(key);
		},
		listAllKeys: async (prefix: string) => under(prefix).map((o) => o.key),
		headObject: async (key: string) => {
			const o = bucket.get(key);
			return o ? { etag: etagOf(o), size: o.text.length, lastModified: o.modified } : null;
		},
		objectExists: async (key: string) => bucket.has(key),
		listAllObjects: async (prefix: string) => under(prefix),
		listObjects: async (prefix: string) => ({
			keys: under(prefix).map((o) => o.key),
			prefixes: [],
		}),
		listFolder: async (prefix: string) => {
			const direct = (key: string) => !key.slice(prefix.length).includes('/');
			return {
				files: under(prefix)
					.filter((o) => direct(o.key))
					.map((o) => ({ ...o, lastModified: new Date(o.lastModified).toISOString() })),
				folders: [
					...new Set(
						under(prefix)
							.filter((o) => !direct(o.key))
							.map((o) => `${prefix}${o.key.slice(prefix.length).split('/')[0]}/`),
					),
				],
			};
		},
	},
});

const { bookOfThermopylaePreset, normalizeGameConfigDoc } = await import('game-config');
const { exportEditorArt } = await import('../src/lib/server/editorArtExport.ts');
const { editorDocKey, gameConfigDocKey, SUB } = await import('../src/lib/server/projectPaths.ts');

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	if (!ok) failures += 1;
	console.log(
		`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`,
	);
};

const CLIENT = 'invisible_wall';
const PROJECT = 'info_art';
const put = (key: string, body: unknown) =>
	bucket.set(key, {
		text: typeof body === 'string' ? body : JSON.stringify(body),
		modified: 1_700_000_000_000,
	});
const sheet = (stem: string, frame: string): string => {
	const manifest = `${SUB.manifests(CLIENT, PROJECT)}/atlas_manifest_${stem}.json`;
	const page = `${SUB.sheets(CLIENT, PROJECT)}/${stem}/${stem}.webp`;
	put(page, 'x');
	put(manifest, {
		atlas: { source_image_path: page },
		regions: [{ name: frame, x: 0, y: 0, w: 8, h: 8 }],
	});
	return manifest;
};
const coins = sheet('S_Coins', 'coin_gold');
const books = sheet('S_Books', 'book_open');
const other = sheet('S_Other', 'tree');
put(editorDocKey(CLIENT, PROJECT), {
	scenes: [{ id: 'hud', name: 'HUD', nodes: [{ id: 't', kind: 'text', x: 0, y: 0, text: 'Hi' }] }],
});

const base = normalizeGameConfigDoc(bookOfThermopylaePreset()) as GameConfigDoc;
const withInfo = (info: unknown) => put(gameConfigDocKey(CLIENT, PROJECT), { ...base, info });
const shipped = async () => {
	const index = await exportEditorArt(CLIENT, PROJECT);
	return { index, keys: index.sheets.map((s) => s.key) };
};

put(gameConfigDocKey(CLIENT, PROJECT), base);
const without = await shipped();
check('no info ⇒ no info sheet ships', !without.keys.includes(coins) && !without.keys.includes(books)); // prettier-ignore

withInfo({
	sections: {
		rules: {
			blocks: {
				wild: { picture: { kind: 'art', key: `${coins}::coin_gold` }, pictureSize: 'large' },
				scatter: { picture: { kind: 'symbol', id: 'S' } },
			},
			custom: [
				{ id: 'custom-1', heading: 'BOOK', body: 'Open it.', picture: { kind: 'art', key: `${books}::book_open` } }, // prettier-ignore
			],
		},
	},
});
const pictured = await shipped();
check(
	"an override's and an author block's art pictures ship their sheets under deploy/editor-art/",
	pictured.keys.includes(coins) &&
		pictured.keys.includes(books) &&
		pictured.index.sheets
			.filter((s) => s.key === coins || s.key === books)
			.every((s) => bucket.has(`${SUB.deploy(CLIENT, PROJECT)}/${s.json}`)),
	pictured.keys,
);
check(
	'the pictured frames are covered, not dangling',
	!pictured.index.missing.includes('coin_gold') && !pictured.index.missing.includes('book_open'),
	pictured.index.missing,
);
check('a sheet nothing names does not ship', !pictured.keys.includes(other));
check(
	'a symbol picture adds no sheet of its own',
	pictured.keys.filter((k) => !without.keys.includes(k)).sort().join() === [coins, books].sort().join(), // prettier-ignore
	pictured.keys,
);

withInfo({ sections: { rules: { blocks: { wild: { picture: { kind: 'art', key: 'coin_gold' } } } } } }); // prettier-ignore
const unscoped = await shipped();
check('an unscoped key (the validator refuses it) ships nothing', !unscoped.keys.includes(coins));

console.log(failures ? `\n${failures} FAILED` : '\nall game-info art checks passed');
process.exit(failures ? 1 : 0);
