// Draws the pack starter's particle sheet and synthesises its sounds, and writes both into the file
// Game Maker seeds a new pack project from (`packStarterFiles.json`). They are ours, made here from
// noise and tones; an author replaces them in Invisible Sound and the sheet tools.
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
	const encode = [
		'-c:a',
		'libmp3lame',
		'-b:a',
		'64k',
		'-map_metadata',
		'-1',
		'-fflags',
		'+bitexact',
	];
	execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, ...encode, mp3]);
	return {
		name,
		section,
		durationMs: Math.round(seconds * 1000),
		data: readFileSync(mp3).toString('base64'),
	};
});

// ── The particle sheet ─────────────────────────────────────────────────────────────────────────

const CELL = 128;
const clamp = (v) => Math.min(1, Math.max(0, v));
/** How opaque each picture is at (x, y), both −1…1 from its middle. All are white: the effect tints. */
const PICTURES = {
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
		const inside = corners.reduce((least, [cx, cy], i) => {
			const [nx, ny] = corners[(i + 1) % corners.length];
			const length = Math.hypot(nx - cx, ny - cy);
			return Math.min(least, ((nx - cx) * (y - cy) - (ny - cy) * (x - cx)) / length);
		}, 1);
		return clamp(inside * 40) * (x + y * 0.6 > 0 ? 1 : 0.7);
	},
};
const names = Object.keys(PICTURES);
const width = CELL * 2;
const height = CELL * Math.ceil(names.length / 2);
const pixels = new Uint8Array(width * height * 4).fill(255);
const regions = names.map((name, i) => {
	const region = { name, x: (i % 2) * CELL, y: Math.floor(i / 2) * CELL, w: CELL, h: CELL };
	for (let py = 0; py < CELL; py++)
		for (let px = 0; px < CELL; px++) {
			// A clear border, so no picture bleeds into its neighbour.
			const at = (p) => ((p + 0.5) / CELL) * 2.1 - 1.05;
			const alpha = clamp(PICTURES[name](at(px), at(py)));
			pixels[((region.y + py) * width + region.x + px) * 4 + 3] = Math.round(alpha * 255);
		}
	return region;
});
const rgba = join(work, 'sheet.rgba');
const png = join(work, 'sheet.png');
writeFileSync(rgba, pixels);
const picture = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', rgba];
execFileSync('ffmpeg', [
	'-v',
	'error',
	'-y',
	...picture,
	'-frames:v',
	'1',
	'-fflags',
	'+bitexact',
	png,
]);

const sheet = { width, height, regions, data: readFileSync(png).toString('base64') };
writeFileSync(OUT, `${JSON.stringify({ sheet, sounds }, null, '\t')}\n`);
rmSync(work, { recursive: true, force: true });
console.log(`${sounds.length} sounds and ${regions.length} pictures → ${OUT}`);
