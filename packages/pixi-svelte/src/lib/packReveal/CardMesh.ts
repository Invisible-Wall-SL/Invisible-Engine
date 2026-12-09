import { Buffer, BufferUsage, Geometry, Mesh, Shader, Texture, UniformGroup } from 'pixi.js';

import { CARD_FRAGMENT, CARD_VERTEX } from './cardShader';

/** How the front's foil is drawn. */
export type FoilStyle = 'none' | 'holo' | 'glitter' | 'metal';

const FOIL_STYLE_ID: Record<FoilStyle, number> = { none: 0, holo: 1, glitter: 2, metal: 3 };

export type CardMeshOptions = {
	front: Texture;
	back: Texture;
	/** Card size in px, at rest and face on. */
	width: number;
	height: number;
	/** Corner radius in px; default 5% of the width. */
	radius?: number;
	/** Thickness in px; default 1.6% of the width (exaggerated, so an edge-on card reads). */
	thickness?: number;
	/** Where on the front the foil shows (red channel); absent ⇒ the whole front. */
	foilMask?: Texture;
	/** The card stock's colour, seen on the edge. */
	edgeColor?: number;
};

/** The card's pose. Angles in radians, `lift` in px toward the eye. */
export type CardPose = {
	rotX: number;
	rotY: number;
	rotZ: number;
	lift: number;
};

const CORNER_SEGMENTS = 6;
const RIM_POINTS = 4 * (CORNER_SEGMENTS + 1);
const VERTICES = 8 + RIM_POINTS * 2;
const FACE_QUADS = 2 + RIM_POINTS;

const rgb = (color: number): [number, number, number] => [
	((color >> 16) & 255) / 255,
	((color >> 8) & 255) / 255,
	(color & 255) / 255,
];

const uvFrame = (texture: Texture): Float32Array => {
	const { uvs } = texture;
	return new Float32Array([uvs.x0, uvs.y0, uvs.x2, uvs.y2]);
};

/**
 * A playing card as a thin box seen in perspective, drawn by ONE mesh: the front and back quads and
 * a strip round the rounded outline for the edge. Its pose is applied on the CPU each `update()`
 * (64 vertices); the box is convex, so a face turned away from the eye is dropped rather than
 * depth-sorted. The fragment program lights it and draws the rarity tint, rim glow and foil.
 *
 * The mesh's origin is the card's centre. Pixi's own transform (position, scale) still applies on
 * top of the 3D pose.
 */
export class CardMesh extends Mesh<Geometry, Shader> {
	readonly pose: CardPose = { rotX: 0, rotY: 0, rotZ: 0, lift: 0 };
	/** Focal length as a multiple of the card's longer side: smaller is a stronger perspective. */
	focal = 2.6;

	private readonly cardWidth: number;
	private readonly cardHeight: number;
	private readonly local: Float32Array;
	private readonly localNormals: Float32Array;
	private readonly positions: Float32Array;
	private readonly uvq: Float32Array;
	private readonly normals: Float32Array;
	private readonly eyes: Float32Array;
	private readonly baseUv: Float32Array;
	private readonly fullIndices: Uint16Array;
	private readonly indices: Uint16Array;
	private readonly uniforms: UniformGroup;
	private readonly buffers: Record<'aPosition' | 'aUvq' | 'aNormal' | 'aEye', Buffer>;
	private readonly indexBuffer: Buffer;

	constructor(options: CardMeshOptions) {
		const width = options.width;
		const height = options.height;
		const radius = Math.min(options.radius ?? width * 0.05, width / 2, height / 2);
		const thickness = options.thickness ?? width * 0.016;

		const local = new Float32Array(VERTICES * 3);
		const localNormals = new Float32Array(VERTICES * 3);
		const baseUv = new Float32Array(VERTICES * 2);
		const faces = new Float32Array(VERTICES);
		const hw = width / 2;
		const hh = height / 2;
		const ht = thickness / 2;

		const quad = [
			[-hw, -hh],
			[hw, -hh],
			[hw, hh],
			[-hw, hh],
		];
		quad.forEach(([x, y], i) => {
			local.set([x, y, -ht], i * 3);
			localNormals.set([0, 0, -1], i * 3);
			baseUv.set([x / width + 0.5, y / height + 0.5], i * 2);
			faces[i] = 0;
			local.set([x, y, ht], (4 + i) * 3);
			localNormals.set([0, 0, 1], (4 + i) * 3);
			baseUv.set([0.5 - x / width, y / height + 0.5], (4 + i) * 2);
			faces[4 + i] = 1;
		});

		const corners = [
			[hw - radius, -hh + radius, -Math.PI / 2],
			[hw - radius, hh - radius, 0],
			[-hw + radius, hh - radius, Math.PI / 2],
			[-hw + radius, -hh + radius, Math.PI],
		];
		let point = 0;
		for (const [cx, cy, start] of corners) {
			for (let s = 0; s <= CORNER_SEGMENTS; s++) {
				const a = start + (s / CORNER_SEGMENTS) * (Math.PI / 2);
				const nx = Math.cos(a);
				const ny = Math.sin(a);
				const x = cx + nx * radius;
				const y = cy + ny * radius;
				for (const [side, z] of [
					[0, -ht],
					[1, ht],
				]) {
					const v = 8 + point * 2 + side;
					local.set([x, y, z], v * 3);
					localNormals.set([nx, ny, 0], v * 3);
					faces[v] = 2;
				}
				point++;
			}
		}

		const fullIndices = new Uint16Array(FACE_QUADS * 6);
		fullIndices.set([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
		for (let p = 0; p < RIM_POINTS; p++) {
			const a = 8 + p * 2;
			const b = 8 + ((p + 1) % RIM_POINTS) * 2;
			fullIndices.set([a, b, b + 1, a, b + 1, a + 1], 12 + p * 6);
		}

		const vertexBuffer = (data: Float32Array) =>
			new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
		const positions = new Float32Array(VERTICES * 2);
		const uvq = new Float32Array(VERTICES * 3);
		const normals = new Float32Array(VERTICES * 3);
		const eyes = new Float32Array(VERTICES * 3);
		const indices = new Uint16Array(fullIndices.length);
		const buffers = {
			aPosition: vertexBuffer(positions),
			aUvq: vertexBuffer(uvq),
			aNormal: vertexBuffer(normals),
			aEye: vertexBuffer(eyes),
		};
		const indexBuffer = new Buffer({
			data: indices,
			usage: BufferUsage.INDEX | BufferUsage.COPY_DST,
		});
		const geometry = new Geometry({
			attributes: {
				aPosition: { buffer: buffers.aPosition, format: 'float32x2' },
				aUvq: { buffer: buffers.aUvq, format: 'float32x3' },
				aNormal: { buffer: buffers.aNormal, format: 'float32x3' },
				aEye: { buffer: buffers.aEye, format: 'float32x3' },
				aFace: { buffer: faces, format: 'float32' },
			},
			indexBuffer,
		});

		const foilMask = options.foilMask ?? Texture.WHITE;
		const uniforms = new UniformGroup({
			uCard: {
				value: new Float32Array([width, height, radius, options.foilMask ? 1 : 0]),
				type: 'vec4<f32>',
			},
			uLight: { value: new Float32Array([-0.35, -0.55, -0.76]), type: 'vec3<f32>' },
			uTint: { value: new Float32Array([1, 1, 1, 0]), type: 'vec4<f32>' },
			uGlow: { value: new Float32Array([1, 1, 1, 0]), type: 'vec4<f32>' },
			uFoil: { value: new Float32Array([0, 0, 0, 1]), type: 'vec4<f32>' },
			uEdge: { value: new Float32Array(rgb(options.edgeColor ?? 0xe8e4da)), type: 'vec3<f32>' },
			uMetal: { value: new Float32Array([1, 0.78, 0.36, 0]), type: 'vec4<f32>' },
			uFrontUv: { value: uvFrame(options.front), type: 'vec4<f32>' },
			uBackUv: { value: uvFrame(options.back), type: 'vec4<f32>' },
			uMaskUv: { value: uvFrame(foilMask), type: 'vec4<f32>' },
		});
		const shader = Shader.from({
			gl: { vertex: CARD_VERTEX, fragment: CARD_FRAGMENT, name: 'pack-reveal-card' },
			resources: {
				cardUniforms: uniforms,
				uFront: options.front.source,
				uBack: options.back.source,
				uFoilMask: foilMask.source,
			},
		});

		super({ geometry, shader });

		this.cardWidth = width;
		this.cardHeight = height;
		this.local = local;
		this.localNormals = localNormals;
		this.positions = positions;
		this.uvq = uvq;
		this.normals = normals;
		this.eyes = eyes;
		this.baseUv = baseUv;
		this.fullIndices = fullIndices;
		this.indices = indices;
		this.uniforms = uniforms;
		this.buffers = buffers;
		this.indexBuffer = indexBuffer;
		this.update();
	}

	/** Tint the back toward `color` by `amount` (0..1): the rarity tease. */
	setTint(color: number, amount: number): void {
		const value = this.uniforms.uniforms.uTint as Float32Array;
		value.set([...rgb(color), Math.max(0, Math.min(1, amount))]);
	}

	/** A glow along the back's rim and the edge, `strength` 0..1. */
	setGlow(color: number, strength: number): void {
		const value = this.uniforms.uniforms.uGlow as Float32Array;
		value.set([...rgb(color), Math.max(0, strength)]);
	}

	/** The front's foil, `strength` 0..1; `glare` 0..1 is the soft highlight that follows the tilt. */
	setFoil(style: FoilStyle, strength = 1, glare = 1): void {
		const value = this.uniforms.uniforms.uFoil as Float32Array;
		value[0] = FOIL_STYLE_ID[style];
		value[1] = Math.max(0, Math.min(1, strength));
		value[3] = Math.max(0, glare);
	}

	/** The colour a `metal` foil turns the art (gold by default). */
	setMetal(color: number): void {
		const value = this.uniforms.uniforms.uMetal as Float32Array;
		value.set(rgb(color));
	}

	/** Seconds, for the glitter's twinkle. */
	set time(seconds: number) {
		(this.uniforms.uniforms.uFoil as Float32Array)[2] = seconds;
	}

	/** Which way the card faces the eye after its pose: 1 face on, −1 its back, 0 edge on. */
	get facing(): number {
		return this.facingValue;
	}

	private facingValue = 1;

	/** Re-project the box for the current `pose` and `focal`. Call once per frame while it moves. */
	update(): void {
		const { rotX, rotY, rotZ, lift } = this.pose;
		const cx = Math.cos(rotX);
		const sx = Math.sin(rotX);
		const cy = Math.cos(rotY);
		const sy = Math.sin(rotY);
		const cz = Math.cos(rotZ);
		const sz = Math.sin(rotZ);
		// R = Rz · Ry · Rx
		const m00 = cz * cy;
		const m01 = cz * sy * sx - sz * cx;
		const m02 = cz * sy * cx + sz * sx;
		const m10 = sz * cy;
		const m11 = sz * sy * sx + cz * cx;
		const m12 = sz * sy * cx - cz * sx;
		const m20 = -sy;
		const m21 = cy * sx;
		const m22 = cy * cx;

		const focal = this.focal * Math.max(this.cardWidth, this.cardHeight);
		const near = focal * 0.05;
		const { local, localNormals, positions, uvq, normals, eyes, baseUv } = this;

		for (let i = 0; i < VERTICES; i++) {
			const x = local[i * 3];
			const y = local[i * 3 + 1];
			const z = local[i * 3 + 2];
			const wx = m00 * x + m01 * y + m02 * z;
			const wy = m10 * x + m11 * y + m12 * z;
			const wz = m20 * x + m21 * y + m22 * z - lift;
			const q = focal / Math.max(near, focal + wz);
			positions[i * 2] = wx * q;
			positions[i * 2 + 1] = wy * q;
			uvq[i * 3] = baseUv[i * 2] * q;
			uvq[i * 3 + 1] = baseUv[i * 2 + 1] * q;
			uvq[i * 3 + 2] = q;
			const nx = localNormals[i * 3];
			const ny = localNormals[i * 3 + 1];
			const nz = localNormals[i * 3 + 2];
			normals[i * 3] = m00 * nx + m01 * ny + m02 * nz;
			normals[i * 3 + 1] = m10 * nx + m11 * ny + m12 * nz;
			normals[i * 3 + 2] = m20 * nx + m21 * ny + m22 * nz;
			eyes[i * 3] = -wx;
			eyes[i * 3 + 1] = -wy;
			eyes[i * 3 + 2] = -focal - wz;
		}
		this.facingValue = m22;

		const visible = (vertex: number) =>
			normals[vertex * 3] * eyes[vertex * 3] +
				normals[vertex * 3 + 1] * eyes[vertex * 3 + 1] +
				normals[vertex * 3 + 2] * eyes[vertex * 3 + 2] >
			0;
		const { fullIndices, indices } = this;
		for (let f = 0; f < FACE_QUADS; f++) {
			const at = f * 6;
			const a = fullIndices[at];
			const b = fullIndices[at + 1];
			const show = f < 2 ? visible(a) : visible(a) || visible(b);
			for (let k = 0; k < 6; k++) indices[at + k] = show ? fullIndices[at + k] : 0;
		}

		for (const buffer of Object.values(this.buffers)) buffer.update();
		this.indexBuffer.update();
	}
}
