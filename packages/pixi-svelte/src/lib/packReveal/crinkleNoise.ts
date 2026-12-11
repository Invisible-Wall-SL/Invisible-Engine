import { BufferImageSource, type TextureSource } from 'pixi.js';

const CELLS = 16;
const TEXELS_PER_CELL = 8;
const SIZE = CELLS * TEXELS_PER_CELL;

let shared: TextureSource | undefined;

function lattice(seed: number): Float32Array {
	const values = new Float32Array(CELLS * CELLS);
	let state = seed;
	for (let index = 0; index < values.length; index += 1) {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		values[index] = state / 0xffffffff;
	}
	return values;
}

function sample(values: Float32Array, x: number, y: number): number {
	const cellX = Math.floor(x);
	const cellY = Math.floor(y);
	const fx = x - cellX;
	const fy = y - cellY;
	const sx = fx * fx * (3 - 2 * fx);
	const sy = fy * fy * (3 - 2 * fy);
	const at = (cx: number, cy: number) => values[(cy % CELLS) * CELLS + (cx % CELLS)];
	const top = at(cellX, cellY) + (at(cellX + 1, cellY) - at(cellX, cellY)) * sx;
	const bottom = at(cellX, cellY + 1) + (at(cellX + 1, cellY + 1) - at(cellX, cellY + 1)) * sx;
	return top + (bottom - top) * sy;
}

/**
 * The foil's crinkle as a small tileable texture: two independent smooth noises in R and G, one
 * lattice cell per 1/16 of the texture. The pack shader reads it instead of hashing in GLSL, because
 * a `fract`-based hash depends on exact float rounding and Android GPUs give neighbouring cells
 * different values for the corner they share, which shows as a grid of squares.
 */
export function crinkleNoise(): TextureSource {
	if (shared) return shared;
	const first = lattice(0x2f6e2b1);
	const second = lattice(0x9e3779b9);
	const pixels = new Uint8Array(SIZE * SIZE * 4);
	for (let y = 0; y < SIZE; y += 1) {
		for (let x = 0; x < SIZE; x += 1) {
			const cx = (x + 0.5) / TEXELS_PER_CELL;
			const cy = (y + 0.5) / TEXELS_PER_CELL;
			const offset = (y * SIZE + x) * 4;
			pixels[offset] = Math.round(sample(first, cx, cy) * 255);
			pixels[offset + 1] = Math.round(sample(second, cx, cy) * 255);
			pixels[offset + 3] = 255;
		}
	}
	shared = new BufferImageSource({
		resource: pixels,
		width: SIZE,
		height: SIZE,
		format: 'rgba8unorm',
		alphaMode: 'no-premultiply-alpha',
		scaleMode: 'linear',
		addressMode: 'repeat',
	});
	return shared;
}
