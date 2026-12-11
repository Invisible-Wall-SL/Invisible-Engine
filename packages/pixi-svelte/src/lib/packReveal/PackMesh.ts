import { Buffer, BufferUsage, Geometry, Mesh, Shader, type Texture, UniformGroup } from 'pixi.js';

import { crinkleNoise } from './crinkleNoise';
import { PACK_FRAGMENT, PACK_VERTEX } from './packShader';
import { perspectiveScale, rotation } from './pose';
import type { CardPose } from './CardMesh';

export type PackMeshOptions = {
	art: Texture;
	/** Pack size in px, at rest and face on. */
	width: number;
	height: number;
	/** Where the tear line runs, as a share of the height from the top; default 0.13. */
	cutAt?: number;
	/** How far the wrapper bulges toward the eye at its middle, in px; default 7% of the width. */
	bulge?: number;
	/** The tear's zigzag, in px; default 5. */
	jag?: number;
};

const COLS = 18;
const STRIP_ROWS = 3;
const BODY_ROWS = 22;
const STRIP_VERTS = (COLS + 1) * (STRIP_ROWS + 1);
const BODY_VERTS = (COLS + 1) * (BODY_ROWS + 1);
const VERTICES = STRIP_VERTS + BODY_VERTS;

const rgb = (color: number): [number, number, number] => [
	((color >> 16) & 255) / 255,
	((color >> 8) & 255) / 255,
	(color & 255) / 255,
];

const smoothstep = (a: number, b: number, x: number) => {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/**
 * A foil card pack seen in perspective, drawn by ONE mesh: a grid bent into a pillow (flat at the
 * crimped ends), breathing a little over time, split along a zigzag tear line into the BODY and
 * the STRIP above it. Both pieces share the pack's pose; the strip also follows `tear` (0..1), which
 * peels it off from its right end, turns it toward the eye and flies it away.
 *
 * The program draws the dotted slice guide, the glowing cut as `setSlice` progresses, and the
 * light pouring out of the opening (`setOpen`). The mesh's origin is the pack's centre.
 */
export class PackMesh extends Mesh<Geometry, Shader> {
	readonly pose: CardPose = { rotX: 0, rotY: 0, rotZ: 0, lift: 0 };
	/** Focal length as a multiple of the pack's longer side. */
	focal = 2.6;
	/** How far the strip has flown off, 0 (attached) … 1 (gone). */
	tear = 0;
	/** Seconds: the wrapper's breathing and the guide's march and pulse. */
	time = 0;

	private readonly packWidth: number;
	private readonly packHeight: number;
	private readonly bulge: number;
	private readonly cutV: Float32Array;
	private readonly base: Float32Array;
	private readonly positions: Float32Array;
	private readonly uvq: Float32Array;
	private readonly normals: Float32Array;
	private readonly eyes: Float32Array;
	private readonly uniforms: UniformGroup;
	private readonly buffers: Buffer[];

	constructor(options: PackMeshOptions) {
		const { width, height } = options;
		const cutAt = options.cutAt ?? 0.13;
		const jag = (options.jag ?? 5) / height;
		const cutV = new Float32Array(COLS + 1);
		for (let i = 0; i <= COLS; i++) cutV[i] = cutAt + (i % 2 === 0 ? -jag : jag);

		// base: u, v per vertex; cut: signed px from the tear line; part: 0 body, 1 strip
		const base = new Float32Array(VERTICES * 2);
		const cut = new Float32Array(VERTICES);
		const across = new Float32Array(VERTICES);
		const part = new Float32Array(VERTICES);
		const fill = (offset: number, rows: number, strip: boolean) => {
			for (let r = 0; r <= rows; r++) {
				for (let i = 0; i <= COLS; i++) {
					const k = offset + r * (COLS + 1) + i;
					const u = i / COLS;
					const v = strip ? (r / rows) * cutV[i] : cutV[i] + (r / rows) * (1 - cutV[i]);
					base[k * 2] = u;
					base[k * 2 + 1] = v;
					cut[k] = (v - cutV[i]) * height;
					across[k] = u;
					part[k] = strip ? 1 : 0;
				}
			}
		};
		fill(0, STRIP_ROWS, true);
		fill(STRIP_VERTS, BODY_ROWS, false);

		const indices: number[] = [];
		const grid = (offset: number, rows: number) => {
			for (let r = 0; r < rows; r++) {
				for (let i = 0; i < COLS; i++) {
					const a = offset + r * (COLS + 1) + i;
					const b = a + 1;
					const c = a + COLS + 1;
					const d = c + 1;
					indices.push(a, b, d, a, d, c);
				}
			}
		};
		grid(STRIP_VERTS, BODY_ROWS);
		grid(0, STRIP_ROWS);

		const positions = new Float32Array(VERTICES * 2);
		const uvq = new Float32Array(VERTICES * 3);
		const normals = new Float32Array(VERTICES * 3);
		const eyes = new Float32Array(VERTICES * 3);
		const buffer = (data: Float32Array) =>
			new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
		const buffers = [buffer(positions), buffer(uvq), buffer(normals), buffer(eyes)];
		const geometry = new Geometry({
			attributes: {
				aPosition: { buffer: buffers[0], format: 'float32x2' },
				aUvq: { buffer: buffers[1], format: 'float32x3' },
				aNormal: { buffer: buffers[2], format: 'float32x3' },
				aEye: { buffer: buffers[3], format: 'float32x3' },
				aCut: { buffer: cut, format: 'float32' },
				aU: { buffer: across, format: 'float32' },
				aPart: { buffer: part, format: 'float32' },
			},
			indexBuffer: new Uint16Array(indices),
		});

		const { uvs } = options.art;
		const uniforms = new UniformGroup({
			uArtUv: { value: new Float32Array([uvs.x0, uvs.y0, uvs.x2, uvs.y2]), type: 'vec4<f32>' },
			uLight: { value: new Float32Array([-0.35, -0.55, -0.76]), type: 'vec3<f32>' },
			uSlice: { value: new Float32Array([1, 0, width, 0]), type: 'vec4<f32>' },
			uCut: { value: new Float32Array([0, 0, 1, 0]), type: 'vec4<f32>' },
			uGlowColor: { value: new Float32Array([1, 0.92, 0.75, 0]), type: 'vec4<f32>' },
			uPack: { value: new Float32Array([1, 0.5, 1, height]), type: 'vec4<f32>' },
		});
		const shader = Shader.from({
			gl: { vertex: PACK_VERTEX, fragment: PACK_FRAGMENT, name: 'pack-reveal-pack' },
			resources: { packUniforms: uniforms, uArt: options.art.source, uNoise: crinkleNoise() },
		});

		super({ geometry, shader });

		this.packWidth = width;
		this.packHeight = height;
		this.bulge = options.bulge ?? width * 0.07;
		this.cutV = cutV;
		this.base = base;
		this.positions = positions;
		this.uvq = uvq;
		this.normals = normals;
		this.eyes = eyes;
		this.uniforms = uniforms;
		this.buffers = buffers;
		this.update();
	}

	/** The dotted guide's strength (0..1) and the span the slice has cut so far (0..1 across). */
	setSlice(guide: number, from: number, to: number): void {
		const clamp = (v: number) => Math.max(0, Math.min(1, v));
		(this.uniforms.uniforms.uSlice as Float32Array)[0] = clamp(guide);
		const cut = this.uniforms.uniforms.uCut as Float32Array;
		cut[0] = clamp(from);
		cut[1] = clamp(to);
	}

	/** The whole pack's opacity, 0..1 (the mesh draws with its own program, so not `alpha`). */
	setFade(opacity: number): void {
		(this.uniforms.uniforms.uCut as Float32Array)[2] = Math.max(0, Math.min(1, opacity));
	}

	/** The light pouring out of the opening, `strength` 0..1, and the cut's glow colour. */
	setOpen(strength: number, color?: number): void {
		const value = this.uniforms.uniforms.uGlowColor as Float32Array;
		if (color !== undefined) value.set(rgb(color));
		value[3] = Math.max(0, strength);
	}

	/** The wrapper's crinkle (0..1) and shine (0..1). */
	setFoil(crinkle: number, shine: number): void {
		const value = this.uniforms.uniforms.uPack as Float32Array;
		value[1] = crinkle;
		value[2] = shine;
	}

	/** The tear line's height in the pack's own space (px from its centre), at rest. */
	get cutY(): number {
		return (this.cutV[0] - 0.5) * this.packHeight;
	}

	private depthAt(u: number, v: number): number {
		const across = Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
		const along = smoothstep(0, 0.12, v) * smoothstep(0, 0.12, 1 - v);
		const breath = 1 + 0.08 * Math.sin(this.time * 1.7 + u * 3 + v * 2);
		return -this.bulge * across * along * breath;
	}

	/** Re-bend and re-project the pack for the current pose, `tear` and `time`. Once per frame. */
	update(): void {
		const W = this.packWidth;
		const H = this.packHeight;
		const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = rotation(
			this.pose.rotX,
			this.pose.rotY,
			this.pose.rotZ,
		);
		const t = Math.max(0, Math.min(1, this.tear));
		const fly = t * t;
		const [s00, s01, s02, s10, s11, s12, s20, s21, s22] = rotation(t * 1.3, -t * 0.4, t * 0.9);
		const pivotX = W / 2;
		const pivotY = this.cutY;
		const offX = fly * W * 0.8;
		const offY = -fly * H * 0.45;
		const offZ = -t * W * 0.4;
		(this.uniforms.uniforms.uPack as Float32Array)[0] = 1 - smoothstep(0.55, 1, t);
		(this.uniforms.uniforms.uSlice as Float32Array)[3] = this.time;

		const focal = this.focal * Math.max(W, H);
		const { base, positions, uvq, normals, eyes } = this;
		const d = 0.01;
		for (let k = 0; k < VERTICES; k++) {
			const u = base[k * 2];
			const v = base[k * 2 + 1];
			let x = (u - 0.5) * W;
			let y = (v - 0.5) * H;
			let z = this.depthAt(u, v);
			const dzdx = (this.depthAt(u + d, v) - this.depthAt(u - d, v)) / (2 * d * W);
			const dzdy = (this.depthAt(u, v + d) - this.depthAt(u, v - d)) / (2 * d * H);
			let nx = dzdx;
			let ny = dzdy;
			let nz = -1;
			if (k < STRIP_VERTS && t > 0) {
				const px = x - pivotX;
				const py = y - pivotY;
				x = s00 * px + s01 * py + s02 * z + pivotX + offX;
				y = s10 * px + s11 * py + s12 * z + pivotY + offY;
				z = s20 * px + s21 * py + s22 * z + offZ;
				const tx = s00 * nx + s01 * ny + s02 * nz;
				const ty = s10 * nx + s11 * ny + s12 * nz;
				nz = s20 * nx + s21 * ny + s22 * nz;
				nx = tx;
				ny = ty;
			}
			const wx = m00 * x + m01 * y + m02 * z;
			const wy = m10 * x + m11 * y + m12 * z;
			const wz = m20 * x + m21 * y + m22 * z - this.pose.lift;
			const q = perspectiveScale(focal, wz);
			positions[k * 2] = wx * q;
			positions[k * 2 + 1] = wy * q;
			uvq[k * 3] = u * q;
			uvq[k * 3 + 1] = v * q;
			uvq[k * 3 + 2] = q;
			normals[k * 3] = m00 * nx + m01 * ny + m02 * nz;
			normals[k * 3 + 1] = m10 * nx + m11 * ny + m12 * nz;
			normals[k * 3 + 2] = m20 * nx + m21 * ny + m22 * nz;
			eyes[k * 3] = -wx;
			eyes[k * 3 + 1] = -wy;
			eyes[k * 3 + 2] = -focal - wz;
		}
		for (const buffer of this.buffers) buffer.update();
	}
}
