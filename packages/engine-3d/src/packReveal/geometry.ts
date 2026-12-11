import {
	BufferGeometry,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Shape,
	ShapeGeometry,
} from 'three';

/** A booster pack in world units. Its art's proportions are 300:440. */
export const PACK_H = 4.4;
export const PACK_W = 3;
/** The crimped seals, top and bottom, as a share of the height. */
export const CRIMP = 0.07;
/** Where the tear runs, from the bottom (0) to the top (1): just under the top seal. */
export const TEAR_V = 0.865;
export const TEAR_Y = (TEAR_V - 0.5) * PACK_H;

const THICKNESS = PACK_W * 0.085;
const TEETH = 26;
const COLS = TEETH * 3;

const smooth = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** The torn edge's wobble: the body's top row and the strip's bottom row share it, so they meet. */
export const tearOffset = (u: number): number =>
	(Math.sin(u * 61) * 0.5 + Math.sin(u * 137 + 1.3) * 0.3 + Math.sin(u * 23 + 4) * 0.2) *
	PACK_H *
	0.006;

/** How far the foil stands off the pack's middle plane at (u, v), both 0..1. */
export const bulge = (u: number, v: number): number => {
	const across = Math.sqrt(Math.max(0, 1 - Math.abs(2 * u - 1) ** 2.6));
	const along = smooth(CRIMP, CRIMP + 0.16, v) * smooth(1 - CRIMP, 1 - CRIMP - 0.16, v);
	return THICKNESS * across * along ** 0.8;
};

/**
 * One side (`side` 1 front, −1 back) of a foil booster between `v0` and `v1`: flat crimped seals with
 * a pinked edge top and bottom, a pillow body between them that pulls the sides in as it fills.
 */
export const packPart = (v0: number, v1: number, side: 1 | -1): BufferGeometry => {
	const rows = Math.max(3, Math.round((v1 - v0) * 60));
	const pos: number[] = [];
	const uv: number[] = [];
	const idx: number[] = [];
	for (let r = 0; r <= rows; r++) {
		const v = v0 + (r / rows) * (v1 - v0);
		for (let c = 0; c <= COLS; c++) {
			const u = c / COLS;
			const z = bulge(u, v);
			const pinch = 1 - 0.045 * (z / THICKNESS) ** 2;
			const x = (u - 0.5) * PACK_W * pinch;
			let y = (v - 0.5) * PACK_H;
			const tooth = (Math.abs(((u * TEETH) % 1) - 0.5) - 0.25) * PACK_H * 0.012;
			if (v <= 1e-6) y -= tooth;
			else if (v >= 1 - 1e-6) y += tooth;
			else if (Math.abs(v - TEAR_V) < 1e-6) y += tearOffset(u);
			pos.push(side * x, y, side * z);
			uv.push(u, v);
		}
	}
	for (let r = 0; r < rows; r++)
		for (let c = 0; c < COLS; c++) {
			const a = r * (COLS + 1) + c;
			const b = a + COLS + 1;
			idx.push(a, a + 1, b, a + 1, b + 1, b);
		}
	const g = new BufferGeometry();
	g.setAttribute('position', new Float32BufferAttribute(pos, 3));
	g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
	g.setIndex(idx);
	g.computeVertexNormals();
	return g;
};

const roundedRect = (w: number, h: number, r: number): Shape => {
	const s = new Shape();
	const x = -w / 2;
	const y = -h / 2;
	s.moveTo(x + r, y);
	s.lineTo(x + w - r, y);
	s.quadraticCurveTo(x + w, y, x + w, y + r);
	s.lineTo(x + w, y + h - r);
	s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
	s.lineTo(x + r, y + h);
	s.quadraticCurveTo(x, y + h, x, y + h - r);
	s.lineTo(x, y + r);
	s.quadraticCurveTo(x, y, x + r, y);
	return s;
};

/**
 * The card: a front face, a back face (seen from behind) and the rim, as three geometries. Mirroring
 * x turns a face's winding, so the back faces −z without re-indexing.
 */
export const cardGeometry = (w: number, h: number, r: number, thickness: number) => {
	const shape = roundedRect(w, h, r);
	const face = (side: 1 | -1) => {
		const g = new ShapeGeometry(shape, 10);
		const p = g.getAttribute('position');
		const uv = g.getAttribute('uv');
		for (let i = 0; i < p.count; i++) {
			const x = p.getX(i);
			uv.setXY(i, x / w + 0.5, p.getY(i) / h + 0.5);
			p.setXYZ(i, side === 1 ? x : -x, p.getY(i), (side * thickness) / 2);
		}
		g.computeVertexNormals();
		return g;
	};
	const rim = new ExtrudeGeometry(shape, {
		depth: thickness,
		bevelEnabled: false,
		curveSegments: 10,
	});
	rim.translate(0, 0, -thickness / 2);
	return { front: face(1), back: face(-1), rim };
};
