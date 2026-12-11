import {
	BackSide,
	BoxGeometry,
	CanvasTexture,
	Color,
	DoubleSide,
	LinearSRGBColorSpace,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	MeshStandardMaterial,
	PlaneGeometry,
	PMREMGenerator,
	RepeatWrapping,
	Scene,
	SRGBColorSpace,
	Texture,
	Vector2,
	type WebGLRenderer,
} from 'three';

import { CRIMP } from './geometry';

export type Picture3d = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

export type Foil3d = 'none' | 'holo' | 'glitter' | 'metal';

export const pictureTexture = (pic: Picture3d): Texture => {
	const t = pic instanceof HTMLCanvasElement ? new CanvasTexture(pic) : new Texture(pic);
	t.colorSpace = SRGBColorSpace;
	t.anisotropy = 8;
	t.needsUpdate = true;
	return t;
};

/**
 * The studio the foil reflects: a dark room with a few soft boxes. Foil has no look of its own — it
 * is what it mirrors — so long, bright strips are what make a pack read as foil when it turns.
 */
export const studioEnvironment = (renderer: WebGLRenderer): Texture => {
	const scene = new Scene();
	const room = new Mesh(
		new BoxGeometry(40, 40, 40),
		new MeshBasicMaterial({ color: '#07080c', side: BackSide }),
	);
	scene.add(room);
	const box = (
		color: string,
		power: number,
		w: number,
		h: number,
		at: [number, number, number],
	) => {
		const m = new Mesh(
			new PlaneGeometry(w, h),
			new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: DoubleSide }),
		);
		m.position.set(...at);
		m.lookAt(0, 0, 0);
		scene.add(m);
	};
	box('#ffffff', 6, 12, 4, [0, 16, 6]);
	box('#fff1dc', 5, 2.5, 16, [-15, 2, 8]);
	box('#cfe0ff', 4, 2.5, 16, [15, 0, 6]);
	box('#ffffff', 2, 8, 3, [4, -12, 12]);
	box('#bcd0ff', 3, 10, 6, [0, 4, -17]);
	const pmrem = new PMREMGenerator(renderer);
	const env = pmrem.fromScene(scene, 0.035).texture;
	pmrem.dispose();
	scene.traverse((o) => {
		if (o instanceof Mesh) {
			o.geometry.dispose();
			(o.material as MeshBasicMaterial).dispose();
		}
	});
	return env;
};

const hash = (x: number, y: number): number => {
	const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
	return s - Math.floor(s);
};

const valueNoise = (x: number, y: number): number => {
	const xi = Math.floor(x);
	const yi = Math.floor(y);
	const xf = x - xi;
	const yf = y - yi;
	const u = xf * xf * (3 - 2 * xf);
	const v = yf * yf * (3 - 2 * yf);
	const a = hash(xi, yi);
	const b = hash(xi + 1, yi);
	const c = hash(xi, yi + 1);
	const d = hash(xi + 1, yi + 1);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

/**
 * The foil's relief as a normal map: fine vertical ridges on the two crimped seals, and on the body
 * creases that fan out of the seals and fade toward the middle, where the pack is pulled taut.
 */
export const foilNormalMap = (): Texture => {
	const w = 256;
	const h = 384;
	const height = new Float32Array(w * h);
	for (let y = 0; y < h; y++) {
		const v = 1 - y / (h - 1);
		const fromSeal = Math.min(v - CRIMP, 1 - CRIMP - v);
		for (let x = 0; x < w; x++) {
			const u = x / (w - 1);
			let z: number;
			if (fromSeal < 0) z = Math.sin(u * Math.PI * 2 * 26) * 0.16;
			else {
				const fan = Math.max(0, 1 - fromSeal / 0.3);
				const crease = Math.abs(valueNoise(u * 16, v * 3.2) - 0.5) * 2;
				const wrinkle = valueNoise(u * 5 + 9, v * 7 + 3) - 0.5;
				z = (1 - crease) ** 3 * fan * 1.3 + wrinkle * 0.45;
			}
			height[y * w + x] = z;
		}
	}
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const g = canvas.getContext('2d')!;
	const image = g.createImageData(w, h);
	const at = (x: number, y: number) =>
		height[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6;
			const dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
			const len = Math.hypot(dx, dy, 1);
			const i = (y * w + x) * 4;
			image.data[i] = (-dx / len) * 127.5 + 127.5;
			image.data[i + 1] = (dy / len) * 127.5 + 127.5;
			image.data[i + 2] = (1 / len) * 127.5 + 127.5;
			image.data[i + 3] = 255;
		}
	g.putImageData(image, 0, 0);
	const t = new CanvasTexture(canvas);
	t.colorSpace = LinearSRGBColorSpace;
	t.wrapS = t.wrapT = RepeatWrapping;
	t.anisotropy = 4;
	return t;
};

/** The printed face of a pack: metallised film under a gloss coat, carrying the wrapper art. */
export const packFrontMaterial = (art: Texture, normal: Texture): MeshPhysicalMaterial =>
	new MeshPhysicalMaterial({
		map: art,
		emissiveMap: art,
		emissive: new Color('#ffffff'),
		emissiveIntensity: 0.14,
		metalness: 0.42,
		roughness: 0.32,
		normalMap: normal,
		normalScale: new Vector2(0.6, 0.6),
		clearcoat: 0.6,
		clearcoatRoughness: 0.25,
		envMapIntensity: 0.8,
	});

/** The back and the inside of a pack: plain film in the tier's colour. */
export const packBackMaterial = (color: Color, normal: Texture): MeshPhysicalMaterial =>
	new MeshPhysicalMaterial({
		color: color.clone().multiplyScalar(0.55),
		metalness: 0.85,
		roughness: 0.3,
		normalMap: normal,
		normalScale: new Vector2(0.6, 0.6),
		envMapIntensity: 0.8,
		side: DoubleSide,
	});

export type FaceUniforms = {
	uHolo: { value: number };
	uGlitter: { value: number };
	uGlare: { value: number };
};

/**
 * A card face with its foil. The print is lit like card stock; on top of it the foil is added in the
 * shader from the face's tilt against the eye, so it plays as the card turns under the pointer:
 * `holo` a rainbow in diagonal bands, `glitter` flecks that catch one by one, `metal` a hard sweep.
 */
export const cardFaceMaterial = (
	face: Texture,
	foil: Foil3d,
): { material: MeshPhysicalMaterial; uniforms: FaceUniforms } => {
	const uniforms: FaceUniforms = {
		uHolo: { value: foil === 'holo' ? 0.75 : foil === 'glitter' ? 0.12 : 0 },
		uGlitter: { value: foil === 'glitter' ? 0.7 : foil === 'holo' ? 0.3 : 0 },
		uGlare: { value: foil === 'none' ? 0.08 : foil === 'metal' ? 0.38 : 0.22 },
	};
	const material = new MeshPhysicalMaterial({
		map: face,
		emissiveMap: face,
		emissive: new Color('#ffffff'),
		emissiveIntensity: 0.34,
		roughness: foil === 'metal' ? 0.45 : 0.7,
		metalness: foil === 'metal' ? 0.3 : 0,
		envMapIntensity: foil === 'none' ? 0.2 : 0.35,
	});
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				'#include <common>',
				`#include <common>
				uniform float uHolo;
				uniform float uGlitter;
				uniform float uGlare;`,
			)
			.replace(
				'#include <emissivemap_fragment>',
				`#include <emissivemap_fragment>
				{
					vec3 fN = normalize( vNormal );
					float fLum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
					float fTilt = fN.x * 2.4 + fN.y * 1.7;
					float fBand = vMapUv.x * 0.9 + vMapUv.y * 0.6 + fTilt * 2.2;
					vec3 fRainbow = 0.5 + 0.5 * cos( 6.28318 * ( fBand + vec3( 0.0, 0.33, 0.67 ) ) );
					float fStreak = pow( 0.5 + 0.5 * sin( ( vMapUv.x - vMapUv.y * 0.4 + fTilt * 1.6 ) * 20.0 ), 3.0 );
					totalEmissiveRadiance += fRainbow * ( 0.3 + 0.7 * fStreak ) * ( 0.2 + 0.8 * fLum ) * uHolo;
					vec2 fCell = floor( vMapUv * vec2( 150.0, 212.0 ) );
					float fRand = fract( sin( dot( fCell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
					float fSpark = pow( max( 0.0, sin( fRand * 60.0 + fTilt * 26.0 ) ), 24.0 ) * step( 0.9, fRand ) * ( 0.3 + 0.7 * fLum );
					totalEmissiveRadiance += fRainbow * 0.6 * fSpark * uGlitter + vec3( fSpark ) * 0.5 * uGlitter;
					float fSweep = vMapUv.x * 0.8 + vMapUv.y * 0.45 - 0.62 + fTilt * 1.9;
					totalEmissiveRadiance += vec3( 1.0, 0.98, 0.94 ) * exp( -fSweep * fSweep * 40.0 ) * uGlare;
				}`,
			);
	};
	material.customProgramCacheKey = () => 'pack-reveal-card-face';
	return { material, uniforms };
};

export const cardBackMaterial = (back: Texture): MeshPhysicalMaterial =>
	new MeshPhysicalMaterial({
		map: back,
		emissiveMap: back,
		emissive: new Color('#ffffff'),
		emissiveIntensity: 0.3,
		roughness: 0.4,
		metalness: 0.25,
		clearcoat: 0.8,
		clearcoatRoughness: 0.2,
		envMapIntensity: 0.6,
	});

/**
 * The card's edge: matt, because a mirror-bright edge catches a soft box when the card turns and the
 * bloom makes a ball of light of it.
 */
export const cardRimMaterials = (): [MeshBasicMaterial, MeshStandardMaterial] => [
	new MeshBasicMaterial({ visible: false }),
	new MeshStandardMaterial({
		color: '#8f96a6',
		metalness: 0,
		roughness: 1,
		envMapIntensity: 0,
		side: DoubleSide,
	}),
];
