import {
	BufferGeometry,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Shape,
	ShapeGeometry,
} from 'three';

/** How far the pack's foil bulges, as a share of its width. */
const PILLOW = 0.075;

/** The tear's zigzag: the body's top row and the strip's bottom row share it, so the parts meet. */
export const tearOffset = (x: number, width: number, height: number): number => {
	const teeth = 14;
	const phase = ((x / width + 0.5) * teeth) % 1;
	return (Math.abs(phase - 0.5) - 0.25) * height * 0.03;
};

const bulge = (x: number, y: number, w: number, h: number): number => {
	const u = Math.min(1, Math.abs((2 * x) / w));
	const v = Math.min(1, Math.abs((2 * y) / h));
	return w * PILLOW * (1 - u ** 6) * (1 - v ** 3.2);
};

/**
 * One side (`side` 1 front, −1 back) of the pillow-shaped pack between heights `y0` and `y1` (pack
 * centre is 0), cut on the tear line at `tearY` if the span touches it. Small crinkle noise on the
 * height gives the foil its creases once normals are computed.
 */
export const pillowPart = (
	w: number,
	h: number,
	y0: number,
	y1: number,
	tearY: number,
	side: 1 | -1,
	seed: number,
): BufferGeometry => {
	const cols = 36;
	const rows = Math.max(4, Math.round(((y1 - y0) / h) * 56));
	const pos: number[] = [];
	const uv: number[] = [];
	const idx: number[] = [];
	const crinkle = (x: number, y: number) =>
		(Math.sin(x * 13.1 + seed) * Math.sin(y * 9.7 - seed) +
			Math.sin(x * 31.7 - y * 23.3 + seed * 2) * 0.5) *
		w *
		0.0035;
	for (let r = 0; r <= rows; r++) {
		for (let c = 0; c <= cols; c++) {
			const x = -w / 2 + (c / cols) * w;
			let y = y0 + (r / rows) * (y1 - y0);
			if (Math.abs(y - tearY) < 1e-6) y += tearOffset(x, w, h);
			const z = side * (bulge(x, y, w, h) + crinkle(x, y) * (1 - Math.abs((2 * y) / h) ** 4));
			pos.push(side === 1 ? x : -x, y, z);
			uv.push(c / cols, y / h + 0.5);
		}
	}
	for (let r = 0; r < rows; r++)
		for (let c = 0; c < cols; c++) {
			const a = r * (cols + 1) + c;
			const b = a + cols + 1;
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
		const g = new ShapeGeometry(shape, 8);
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
		curveSegments: 8,
	});
	rim.translate(0, 0, -thickness / 2);
	return { front: face(1), back: face(-1), rim };
};
