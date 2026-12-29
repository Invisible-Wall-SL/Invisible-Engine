import { ensureWebFont, type CatalogFont } from '$lib/fontLoad.client';
import { freeFont } from '$lib/repaintFonts';

/** Loading a font to show words in it before it is picked. */

const loads = new Map<string, Promise<string | null>>();

/** The family to name in CSS for the font `id`, once it can be drawn; null when it can't. */
export function previewFamily(id: string, catalog: readonly CatalogFont[]): Promise<string | null> {
	const own = catalog.find((f) => f.id === id);
	if (own) return own.kind === 'web' ? ensureWebFont(own) : Promise.resolve(null);
	const font = freeFont(id);
	if (!font) return Promise.resolve(null);
	const held = loads.get(id);
	if (held) return held;
	const load = Promise.all(
		font.files.map(async ({ weight }, file) => {
			const url = `/api/director/repaint/font?id=${encodeURIComponent(id)}&file=${file}`;
			document.fonts.add(await new FontFace(id, `url(${url})`, { weight }).load());
		}),
	).then(
		() => id,
		() => {
			loads.delete(id);
			return null;
		},
	);
	loads.set(id, load);
	return load;
}
