import Anthropic from '@anthropic-ai/sdk';
import type { FontEntry } from 'engine-layout';
import {
	FONT_CLASSES,
	FREE_FONTS,
	freeFont,
	freeFontUrl,
	normalizeLook,
	onlyWeight,
	type FontClass,
	type FontLook,
	type FontLooks,
	type FreeFont,
} from '$lib/repaintFonts';
import { ENV } from '../env';
import { FontExistsError, commitFontEntry } from '../fontCatalog';
import { loadRenderableFonts } from '../fonts';
import { SUB, fontBundlePath, fontCatalogKey } from '../projectPaths';
import { putObjectBytes } from '../r2';
import { downscaleForModel } from './mockupPixels';
import { STYLE_MODEL } from './repaintPrompt';
import { RunError } from './runs';

/**
 * Fonts for a repaint (ADR-0016 "Fonts"): which free fonts fit a style picture, and putting the ones
 * that are used into a project's own font catalog, from where the editor, the deploy and the game
 * read them like any other font.
 */

interface Project {
	clientKey: string;
	projectKey: string;
}

// ── Matching ─────────────────────────────────────────────────────────────────

/** Looks offered for each kind of text. */
const OFFERED = 4;

const INSTRUCTION = `This is a style picture for a game's interface. Pick fonts for the game's words so that they look at home in it.

Look at the lettering in the picture first: how heavy and how wide it is, round or sharp, serif or not, upright or slanted, playful or serious, and how it is coloured, outlined and shadowed. If there is little or no lettering, go by the mood of the art.

Choose ${OFFERED} different looks for "big" (titles, buttons and win amounts) and ${OFFERED} for "small" (labels and descriptions of 12 to 20 pixels), the best match first. Use only fonts from the list, each at most once in a group. The others should be real alternatives, not copies of the first. Small text has to stay easy to read, so choose plain fonts for it, with no shadow and an outline only if it needs one.

For every look give the colour of the letters, the outline and the shadow as "#rrggbb", taken from the picture. The words sit on buttons and panels painted in the picture's style, some light and some dark, so the letters must stand out: use a light fill with a dark outline when in doubt. outline_width, shadow_distance and shadow_blur are shares of the text's height, from 0 to 0.2; 0 means none. A strong cartoon outline is about 0.12, a fine one 0.05.`;

const listOf = (cls: FontClass) =>
	FREE_FONTS.filter((f) => f.use.includes(cls))
		.map((f) => `${f.name}: ${f.feel}`)
		.join('\n');

const lookSchema = (cls: FontClass) => ({
	type: 'array',
	items: {
		type: 'object',
		properties: {
			font: {
				type: 'string',
				enum: FREE_FONTS.filter((f) => f.use.includes(cls)).map((f) => f.name),
			},
			fill: { type: 'string' },
			outline: { type: 'string' },
			outline_width: { type: 'number' },
			shadow: { type: 'string' },
			shadow_distance: { type: 'number' },
			shadow_blur: { type: 'number' },
		},
		required: [
			'font',
			'fill',
			'outline',
			'outline_width',
			'shadow',
			'shadow_distance',
			'shadow_blur',
		],
		additionalProperties: false,
	},
});

const hex = (v: unknown): number | undefined => {
	const found = typeof v === 'string' ? /^#?([0-9a-f]{6})$/i.exec(v.trim()) : null;
	return found ? parseInt(found[1], 16) : undefined;
};

/** The model's answer as looks: only fonts from the list, each once in a group. */
export function readLooks(raw: unknown): FontLooks {
	const answer = (raw ?? {}) as Partial<Record<FontClass, unknown>>;
	const looksFor = (cls: FontClass): FontLook[] => {
		const seen = new Set<string>();
		const list = Array.isArray(answer[cls]) ? (answer[cls] as Record<string, unknown>[]) : [];
		return list
			.flatMap((item): FontLook[] => {
				const font = FREE_FONTS.find((f) => f.name === item?.font && f.use.includes(cls));
				if (!font || seen.has(font.id)) return [];
				seen.add(font.id);
				const look = normalizeLook({
					font: font.id,
					weight: onlyWeight(font.files),
					// Small text says things with its colours: what is muted, what is a price.
					colours: cls === 'big',
					fill: hex(item.fill),
					stroke: { color: hex(item.outline), width: item.outline_width },
					shadow: {
						color: hex(item.shadow),
						distance: item.shadow_distance,
						blur: item.shadow_blur,
					},
				});
				return look ? [look] : [];
			})
			.slice(0, OFFERED);
	};
	return { big: looksFor('big'), small: looksFor('small') };
}

/** The fonts and colours that fit a style picture, best first. */
export async function matchLooks(
	bytes: Uint8Array,
	mediaType: 'image/png' | 'image/jpeg',
): Promise<FontLooks> {
	const failed = new RunError(
		502,
		'no_match',
		'The fonts could not be matched just now. Try again, or pick one from the list.',
	);
	if (!ENV.ANTHROPIC_API_KEY) throw failed;
	let looks: FontLooks;
	try {
		const image = await downscaleForModel(bytes, mediaType, 1568);
		const client = new Anthropic({ apiKey: ENV.ANTHROPIC_API_KEY, timeout: 90_000, maxRetries: 1 });
		const answer = await client.messages.create({
			model: STYLE_MODEL,
			max_tokens: 8000,
			output_config: {
				effort: 'medium',
				format: {
					type: 'json_schema',
					schema: {
						type: 'object',
						properties: Object.fromEntries(FONT_CLASSES.map((cls) => [cls, lookSchema(cls)])),
						required: [...FONT_CLASSES],
						additionalProperties: false,
					},
				},
			},
			messages: [
				{
					role: 'user',
					content: [
						{
							type: 'image',
							source: {
								type: 'base64',
								media_type: image.mediaType,
								data: Buffer.from(image.bytes).toString('base64'),
							},
						},
						{
							type: 'text',
							text: `${INSTRUCTION}\n\nFonts for "big":\n${listOf('big')}\n\nFonts for "small":\n${listOf('small')}`,
						},
					],
				},
			],
		});
		if (answer.stop_reason !== 'end_turn') throw new Error(`stopped: ${answer.stop_reason}`);
		const text = answer.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
		looks = readLooks(JSON.parse(text));
	} catch (e) {
		console.warn('[repaint] fonts were not matched:', e);
		throw failed;
	}
	if (!looks.big.length && !looks.small.length) throw failed;
	return looks;
}

// ── The files ────────────────────────────────────────────────────────────────

const MAX_FONT_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
/** TrueType outlines, which every file on the list has. */
const isTrueType = (b: Uint8Array) => b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0;

/** One file of a font on the list, from Google's own repository at a fixed version. */
export async function readFreeFont(font: FreeFont, index: number): Promise<Uint8Array> {
	const file = font.files[index];
	const res = await fetch(freeFontUrl(file.path), {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	}).catch(() => null);
	const bytes = res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
	if (!bytes || bytes.length > MAX_FONT_BYTES || !isTrueType(bytes)) {
		throw new RunError(502, 'font_not_read', `${font.name} could not be downloaded. Try again.`);
	}
	return bytes;
}

async function addFreeFont({ clientKey, projectKey }: Project, font: FreeFont): Promise<void> {
	const bundle = fontBundlePath(clientKey, projectKey, font.id);
	const files = await Promise.all(
		font.files.map(async ({ path, weight }, i) => {
			const file = path.split('/').pop()!;
			await putObjectBytes(`${bundle}/${file}`, await readFreeFont(font, i), 'font/ttf');
			return { file, format: 'truetype', weight };
		}),
	);
	const entry: FontEntry = { id: font.id, name: font.name, kind: 'web', folder: font.id, files };
	try {
		await commitFontEntry(
			{
				catalogKey: fontCatalogKey(clientKey, projectKey),
				prefix: SUB.fonts(clientKey, projectKey),
			},
			entry,
			false,
		);
	} catch (e) {
		// Somebody added the same font meanwhile.
		if (!(e instanceof FontExistsError)) throw e;
	}
}

/**
 * Give `project` the fonts that `looks` draw with. Answers the ids it has no way to get: a font of
 * another project, or one that was deleted since.
 */
export async function ensureFonts(
	project: Project,
	looks: Iterable<FontLook>,
): Promise<Set<string>> {
	const wanted = new Set([...looks].map((look) => look.font));
	const missing = new Set<string>();
	if (!wanted.size) return missing;
	const held = (await loadRenderableFonts(project.clientKey, project.projectKey)) ?? [];
	for (const { font } of held) wanted.delete(font.id);
	for (const id of wanted) {
		const font = freeFont(id);
		if (font) await addFreeFont(project, font);
		else missing.add(id);
	}
	return missing;
}
