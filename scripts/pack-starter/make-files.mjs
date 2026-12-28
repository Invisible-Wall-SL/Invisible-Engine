// Draws the pack starter's sheets and synthesises its sounds, and writes both into the file Game
// Maker seeds a new pack project from (`packStarterFiles.json`). The sounds, the particles and the
// icons are ours, made here from noise, tones and shapes; the card faces are the original pack page's
// placeholders. An author replaces them in Invisible Sound and the sheet tools.
//
//   node scripts/pack-starter/make-files.mjs          needs ffmpeg, for the mp3s

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const OUT = resolve(
	import.meta.dirname,
	'../../apps/launcher-api/src/lib/server/packStarterFiles.json',
);
const RATE = 44100;
/** ffmpeg's flags for the same file every run. */
const EXACT = ['-map_metadata', '-1', '-fflags', '+bitexact'];
const work = mkdtempSync(join(tmpdir(), 'pack-files-'));

/** The same noise every run. */
let seed = 1;
const random = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const note = (semitones, base) => base * 2 ** (semitones / 12);

// ── Sounds ─────────────────────────────────────────────────────────────────────────────────────

/** Up fast, then down to nothing, as `seconds` pass. */
const envelope = (t, seconds, attack) =>
	t < attack ? t / attack : 0.0001 ** ((t - attack) / Math.max(seconds - attack, 0.001));

/** Filtered noise, its band sliding `from` → `to` Hz: everything the foil does. */
const noise = (mix, { at = 0, seconds, from, to, q = 1, gain, high = false }) => {
	const start = Math.round(at * RATE);
	let [x1, x2, y1, y2] = [0, 0, 0, 0];
	for (let i = 0; i < seconds * RATE && start + i < mix.length; i++) {
		const t = i / RATE;
		const w = (2 * Math.PI * Math.min(from * (to / from) ** (t / seconds), RATE * 0.45)) / RATE;
		const alpha = Math.sin(w) / (2 * q);
		const cos = Math.cos(w);
		const [b0, b1, b2] = high ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [alpha, 0, -alpha];
		const x = random() * 2 - 1;
		const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha);
		[x2, x1, y2, y1] = [x1, x, y1, y];
		mix[start + i] += y * gain * envelope(t, seconds, Math.min(0.02, seconds * 0.2));
	}
};

/** One tone, with a little of its octave and fifth when it should ring like a bell. */
const tone = (mix, { at = 0, seconds, hz, to = hz, gain, bell = 0 }) => {
	const start = Math.round(at * RATE);
	let phase = 0;
	for (let i = 0; i < seconds * RATE && start + i < mix.length; i++) {
		const t = i / RATE;
		phase += (2 * Math.PI * hz * (to / hz) ** (t / seconds)) / RATE;
		const ring =
			bell * (Math.sin(phase * 2) * 0.5 + Math.sin(phase * 3.01) * 0.3) * 0.02 ** (t / seconds);
		mix[start + i] += (Math.sin(phase) + ring) * gain * envelope(t, seconds, 0.008);
	}
};
const chord = (mix, semitones, base, options) =>
	semitones.forEach((n, i) =>
		tone(mix, { ...options, hz: note(n, base), at: (options.at ?? 0) + i * (options.step ?? 0) }),
	);

const SOUNDS = [
	['pack_drop', 'Pack', 0.7, (m) => {
		noise(m, { seconds: 0.5, from: 300, to: 2400, q: 0.8, gain: 0.5 });
		tone(m, { at: 0.45, seconds: 0.24, hz: 120, to: 46, gain: 0.5 });
	}],
	['pack_tear', 'Pack', 1.2, (m) => {
		for (let i = 0; i < 11; i++)
			noise(m, { at: i * 0.032, seconds: 0.06, from: 3200 + i * 320, to: 6500, q: 2.5, gain: 0.35 });
		noise(m, { at: 0.36, seconds: 0.45, from: 7500, to: 500, q: 0.7, gain: 0.9 });
		noise(m, { at: 0.4, seconds: 0.75, from: 9000, to: 4000, gain: 0.12, high: true });
		tone(m, { at: 0.36, seconds: 0.45, hz: 140, to: 42, gain: 0.7 });
		chord(m, [12, 16, 19, 24], 523.25, { at: 0.44, step: 0.05, seconds: 0.5, gain: 0.05, bell: 1 });
	}],
	['card_out', 'Card', 0.5, (m) => {
		noise(m, { seconds: 0.45, from: 500, to: 3600, q: 1.1, gain: 0.45 });
		tone(m, { seconds: 0.18, hz: 420, to: 840, gain: 0.1 });
	}],
	['card_tease', 'Card', 0.5, (m) => {
		tone(m, { seconds: 0.48, hz: 329.63, gain: 0.3, bell: 1 });
		tone(m, { seconds: 0.3, hz: 70, to: 38, gain: 0.5 });
		noise(m, { seconds: 0.2, from: 2500, to: 7000, gain: 0.08, high: true });
	}],
	['card_reveal', 'Card', 1.3, (m) => {
		noise(m, { seconds: 0.35, from: 500, to: 3200, q: 1.2, gain: 0.35 });
		chord(m, [0, 4, 7, 12], 392, { at: 0.2, step: 0.05, seconds: 0.9, gain: 0.15, bell: 0.8 });
		tone(m, { at: 0.2, seconds: 0.4, hz: 90, to: 40, gain: 0.4 });
	}],
	['card_best', 'Card', 3, (m) => {
		// It holds its breath for half a second, then lands.
		noise(m, { seconds: 0.62, from: 300, to: 6000, q: 1.4, gain: 0.3 });
		tone(m, { seconds: 0.6, hz: 110, to: 330, gain: 0.18 });
		tone(m, { at: 0.7, seconds: 0.8, hz: 95, to: 34, gain: 0.8 });
		chord(m, [0, 4, 7, 12, 16, 19, 24], 392, { at: 0.72, step: 0.06, seconds: 1.8, gain: 0.13, bell: 1 });
		noise(m, { at: 0.7, seconds: 1.5, from: 6000, to: 11000, gain: 0.1, high: true });
	}],
	['card_fly', 'Card', 0.45, (m) => {
		noise(m, { seconds: 0.42, from: 2600, to: 420, q: 0.9, gain: 0.45 });
	}],
	['card_gather', 'Card', 0.6, (m) => {
		noise(m, { seconds: 0.5, from: 380, to: 2600, q: 1, gain: 0.32 });
		tone(m, { at: 0.42, seconds: 0.12, hz: 210, to: 120, gain: 0.25 });
	}],
	['button_press', 'Buttons', 0.12, (m) => {
		tone(m, { seconds: 0.07, hz: 1100, to: 760, gain: 0.25 });
		noise(m, { seconds: 0.04, from: 5000, to: 3000, gain: 0.08, high: true });
	}],
]; // prettier-ignore

const sounds = SOUNDS.map(([name, section, seconds, play]) => {
	seed = 1;
	const mix = new Float32Array(Math.round(seconds * RATE));
	play(mix);
	const peak = mix.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
	const gain = peak > 0.9 ? 0.9 / peak : 1;
	const fade = 0.02 * RATE;
	const pcm = Int16Array.from(mix, (v, i) =>
		Math.round(v * gain * Math.min(1, (mix.length - i) / fade) * 32767),
	);
	const raw = join(work, `${name}.raw`);
	const mp3 = join(work, `${name}.mp3`);
	writeFileSync(raw, new Uint8Array(pcm.buffer));
	const input = ['-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', raw];
	const encode = ['-c:a', 'libmp3lame', '-b:a', '64k', ...EXACT];
	execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, ...encode, mp3]);
	return {
		name,
		section,
		durationMs: Math.round(seconds * 1000),
		data: readFileSync(mp3).toString('base64'),
	};
});

// ── The sheets ─────────────────────────────────────────────────────────────────────────────────

const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (from, to, v) => {
	const t = clamp((v - from) / (to - from));
	return t * t * (3 - 2 * t);
};

/** A white sheet: each picture is how opaque it is at every pixel, so the game tints it. A clear
 *  pixel around each keeps it out of its neighbour. */
const whiteSheet = (name, width, pictures) => {
	let [x, y, line] = [0, 0, 0];
	const regions = pictures.map(({ name, w, h }) => {
		if (x + w + 2 > width) [x, y, line] = [0, y + line, 0];
		const region = { name, x: x + 1, y: y + 1, w, h };
		x += w + 2;
		line = Math.max(line, h + 2);
		return region;
	});
	const height = y + line;
	const pixels = new Uint8Array(width * height * 4).fill(255);
	for (let i = 3; i < pixels.length; i += 4) pixels[i] = 0;
	regions.forEach((region, i) => {
		for (let py = 0; py < region.h; py++)
			for (let px = 0; px < region.w; px++)
				pixels[((region.y + py) * width + region.x + px) * 4 + 3] = Math.round(
					clamp(pictures[i].alpha(px + 0.5, py + 0.5)) * 255,
				);
	});
	const raw = join(work, `${name}.rgba`);
	const png = join(work, `${name}.png`);
	writeFileSync(raw, pixels);
	const size = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', raw];
	execFileSync('ffmpeg', ['-v', 'error', '-y', ...size, '-frames:v', '1', ...EXACT, png]);
	return { name, type: 'png', width, height, regions, data: readFileSync(png).toString('base64') };
};
/** How opaque each particle is at (x, y), both −1…1 from its middle. */
const PARTICLES = {
	glow: (x, y) => clamp(1 - Math.hypot(x, y)) ** 2,
	spark: (x, y) => clamp(1 - Math.hypot(x, y * 5)) ** 1.5,
	star: (x, y) => {
		const [ax, ay] = [Math.abs(x), Math.abs(y)];
		const arms = Math.max(0, 1 - ax - ay * 9, 1 - ay - ax * 9);
		return clamp(arms * 1.6 + clamp(1 - Math.hypot(x, y) * 3) ** 2);
	},
	/** A scrap of foil: a crooked four-sided piece, one half brighter than the other. */
	shard: (x, y) => {
		const corners = [[-0.7, -0.35], [0.45, -0.75], [0.8, 0.2], [-0.35, 0.7]]; // prettier-ignore
		return clamp(insidePolygon(corners, x, y) * 40) * (x + y * 0.6 > 0 ? 1 : 0.7);
	},
};
/** How far inside a convex polygon (clockwise on screen) a point is; negative outside. */
const insidePolygon = (corners, x, y) =>
	corners.reduce((least, [cx, cy], i) => {
		const [nx, ny] = corners[(i + 1) % corners.length];
		const length = Math.hypot(nx - cx, ny - cy);
		return Math.min(least, ((nx - cx) * (y - cy) - (ny - cy) * (x - cx)) / length);
	}, Infinity);
const CELL = 126;
const particles = whiteSheet(
	'pack_particles',
	256,
	Object.entries(PARTICLES).map(([name, picture]) => ({
		name,
		w: CELL,
		h: CELL,
		alpha: (x, y) => picture((x / CELL) * 2.1 - 1.05, (y / CELL) * 2.1 - 1.05),
	})),
);

/** The original page's icons, drawn on 24 units with a round 2-unit pen. */
const arc = (cx, cy, r, from, to) =>
	Array.from({ length: 17 }, (_unused, i) => {
		const angle = ((from + ((to - from) * i) / 16) * Math.PI) / 180;
		return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
	});
const SPEAKER = [[4, 9], [4, 15], [8, 15], [13, 19], [13, 5], [8, 9], [4, 9]]; // prettier-ignore
const ICONS = {
	cards: [
		[...arc(6, 8, 2, 180, 270), ...arc(13, 8, 2, 270, 360), ...arc(13, 19, 2, 0, 90), ...arc(6, 19, 2, 90, 180), [4, 8]],
		[[8, 3], ...arc(17, 6, 3, 270, 360), [20, 18]],
	],
	bolt: [[[13, 2], [4, 14], [11, 14], [10, 22], [19, 10], [12, 10], [13, 2]]],
	sound: [SPEAKER, arc(13, 12, 5.5, -40, 40), arc(12.5, 12, 9, -42, 42)],
	sound_off: [SPEAKER, [[17, 9], [22, 15]], [[22, 9], [17, 15]]],
	skip: [[[5, 5], [14, 12], [5, 19], [5, 5]], [[18, 5], [18, 19]]],
	close: [[[6, 6], [18, 18]], [[18, 6], [6, 18]]],
	left: [[[15, 5], [8, 12], [15, 19]]],
	right: [[[9, 5], [16, 12], [9, 19]]],
	inside: [arc(11, 11, 7, 0, 360), [[16.2, 16.2], [21, 21]]],
}; // prettier-ignore
const ICON = 96;
const fromSegment = ([ax, ay], [bx, by], x, y) => {
	const [dx, dy] = [bx - ax, by - ay];
	const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
	return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};
const icon = (lines) => (px, py) => {
	const unit = 24 / ICON;
	const away = Math.min(
		...lines.flatMap((line) =>
			line.slice(1).map((to, i) => fromSegment(line[i], to, px * unit, py * unit)),
		),
	);
	return (1 - away) / unit + 0.5;
};
/** The brand mark: its two strokes, on their own 366 × 304 units. */
const EMBLEM = [
	[[20, 50], [336, 5], [336, 9], [40, 73]],
	[[13, 55], [28, 80], [21, 278], [17, 278]],
]; // prettier-ignore
/** How far outside a rounded box in the middle of `w` × `h` a point is. */
const fromBox = (w, h, inset, radius) => (px, py) => {
	const [x, y] = [
		Math.abs(px - w / 2) - (w / 2 - inset - radius),
		Math.abs(py - h / 2) - (h / 2 - inset - radius),
	];
	return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - radius;
};
const sheenEdge = fromBox(420, 76, 0, 21);
const glowEdge = fromBox(256, 128, 40, 12);
const interfaceSheet = whiteSheet('pack_ui', 512, [
	...Object.entries(ICONS).map(([name, lines]) => ({ name, w: ICON, h: ICON, alpha: icon(lines) })),
	{
		name: 'emblem',
		w: 183,
		h: 152,
		alpha: (x, y) =>
			Math.max(...EMBLEM.map((stroke) => insidePolygon(stroke, x * 2, y * 2))) / 2 + 0.5,
	},
	// The light on the top half of a button, and the glow around one.
	{
		name: 'sheen',
		w: 420,
		h: 76,
		alpha: (x, y) => clamp(0.5 - sheenEdge(x, y)) * 0.42 * clamp(1 - y / 42),
	},
	{ name: 'button_glow', w: 256, h: 128, alpha: (x, y) => 1 - smooth(-24, 40, glowEdge(x, y)) },
	// Darkens the screen's top and bottom, and its edges.
	{ name: 'fade', w: 16, h: 128, alpha: (_x, y) => 1 - y / 128 },
	{
		name: 'vignette',
		w: 256,
		h: 256,
		alpha: (x, y) => clamp((Math.hypot(x / 64 - 2, y / 64 - 2) - 0.45) / 0.55),
	},
]);

/** The card faces side by side. */
const FACES = ['duncan-idaho', 'ornithopter', 'tidal-barracuda'];
const cards = (() => {
	const [w, h] = [255, 361];
	// Even, as a JPEG pairs its pixels; the spare ones are clear of every face.
	const [cell, height] = [w + 3, h + 1];
	const inputs = FACES.flatMap((name) => [
		'-i',
		resolve(import.meta.dirname, `../../apps/pack-rip/src/placeholders/${name}.jpg`),
	]);
	const page = join(work, 'pack_cards.jpg');
	const width = FACES.length * cell;
	const padded = FACES.map((_name, i) => `[${i}]format=yuvj444p,pad=${cell}:${height}[p${i}]`).join(
		';',
	);
	const side = `${FACES.map((_name, i) => `[p${i}]`).join('')}hstack=${FACES.length}`;
	execFileSync('ffmpeg', [
		...['-v', 'error', '-y', ...inputs, '-filter_complex', `${padded};${side}`],
		...['-frames:v', '1', '-q:v', '3', ...EXACT, page],
	]);
	return {
		name: 'pack_cards',
		type: 'jpg',
		width,
		height,
		regions: FACES.map((name, i) => ({ name, x: i * cell, y: 0, w, h })),
		data: readFileSync(page).toString('base64'),
	};
})();

const sheets = [particles, interfaceSheet, cards];
writeFileSync(OUT, `${JSON.stringify({ sheets, sounds }, null, '\t')}\n`);
rmSync(work, { recursive: true, force: true });
console.log(`${sounds.length} sounds and ${sheets.length} sheets → ${OUT}`);
