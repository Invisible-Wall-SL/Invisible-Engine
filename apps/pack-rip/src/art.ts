import { tierTheme, type PackRipTheme } from './theme';
import type { PackTier } from 'game-config/src/packContract';

/** The size the stand-in art is painted at: a wrapper is 300:528, a card 255:361. */
const PACK_W = 600;
const PACK_H = 1056;
const CARD_W = 510;
const CARD_H = 722;

export type Picture = HTMLCanvasElement | HTMLImageElement;

const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	draw(c.getContext('2d')!);
	return c;
};

const rgb = (hex: string): [number, number, number] => {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** The colour pushed toward a print ink: `light` 0..1 is how bright, at full saturation. */
const ink = (hex: string, light: number, alpha = 1): string => {
	const [r, g, b] = rgb(hex).map((c) => c / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	let h = 0;
	if (max !== min) {
		const d = max - min;
		if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
		else if (max === g) h = ((b - r) / d + 2) * 60;
		else h = ((r - g) / d + 4) * 60;
	}
	const saturation = max === min ? 0 : 88;
	return `hsla(${h.toFixed(0)},${saturation}%,${(light * 100).toFixed(0)}%,${alpha})`;
};

const spaced = (g: CanvasRenderingContext2D, spacing: string) => {
	(g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing;
};

/** The Invisible Wall emblem (two tapered strokes meeting in a corner), centred on (x, y). */
const emblem = (g: CanvasRenderingContext2D, x: number, y: number, size: number) => {
	const k = size / 366;
	g.save();
	g.translate(x - 176 * k, y - 142 * k);
	g.scale(k, k);
	for (const points of [
		[20, 50, 40, 73, 336, 9, 336, 5],
		[13, 55, 28, 80, 21, 278, 17, 278],
	]) {
		g.beginPath();
		g.moveTo(points[0], points[1]);
		for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
		g.closePath();
		g.fill();
	}
	g.restore();
};

/** The two crimped seals of a wrapper: ribbed bare foil with a hint of the ink, pinked at the edge. */
const seals = (g: CanvasRenderingContext2D, color: string) => {
	const crimp = PACK_H * 0.058;
	for (const y of [0, PACK_H - crimp]) {
		const band = g.createLinearGradient(0, y, 0, y + crimp);
		band.addColorStop(0, '#f3f5fa');
		band.addColorStop(0.5, '#aab0c2');
		band.addColorStop(1, '#e4e7f0');
		g.fillStyle = band;
		g.fillRect(0, y, PACK_W, crimp);
		g.fillStyle = ink(color, 0.6, 0.22);
		g.fillRect(0, y, PACK_W, crimp);
		for (let x = 0; x < PACK_W; x += 10) {
			g.fillStyle = 'rgba(20,24,40,0.2)';
			g.fillRect(x, y, 3, crimp);
			g.fillStyle = 'rgba(255,255,255,0.5)';
			g.fillRect(x + 5, y, 2, crimp);
		}
	}
	g.fillStyle = 'rgba(0,0,0,0.3)';
	g.fillRect(0, crimp - 3, PACK_W, 4);
	g.fillRect(0, PACK_H - crimp - 1, PACK_W, 4);
	const tooth = PACK_W / 30;
	g.save();
	g.globalCompositeOperation = 'destination-out';
	g.beginPath();
	for (let x = 0; x < PACK_W; x += tooth) {
		g.moveTo(x, 0);
		g.lineTo(x + tooth / 2, tooth * 0.55);
		g.lineTo(x + tooth, 0);
		g.moveTo(x, PACK_H);
		g.lineTo(x + tooth / 2, PACK_H - tooth * 0.55);
		g.lineTo(x + tooth, PACK_H);
	}
	g.fill();
	g.restore();
};

/** Chevrons that run down the wrapper and meet in the middle, in a darker ink. */
const chevrons = (g: CanvasRenderingContext2D, fill: string, step: number, thickness: number) => {
	g.fillStyle = fill;
	const cx = PACK_W / 2;
	const drop = PACK_W * 0.42;
	for (let y = -drop; y < PACK_H + drop; y += step) {
		g.beginPath();
		g.moveTo(0, y);
		g.lineTo(cx, y + drop);
		g.lineTo(PACK_W, y);
		g.lineTo(PACK_W, y + thickness);
		g.lineTo(cx, y + drop + thickness);
		g.lineTo(0, y + thickness);
		g.closePath();
		g.fill();
	}
};

const medallion = (
	g: CanvasRenderingContext2D,
	color: string,
	y: number,
	draw: (g: CanvasRenderingContext2D) => void,
) => {
	const cx = PACK_W / 2;
	const r = PACK_W * 0.235;
	const halo = g.createRadialGradient(cx, y, r * 0.6, cx, y, r * 1.9);
	halo.addColorStop(0, ink(color, 0.72, 0.85));
	halo.addColorStop(1, ink(color, 0.6, 0));
	g.fillStyle = halo;
	g.fillRect(0, y - r * 2, PACK_W, r * 4);
	g.beginPath();
	g.arc(cx, y, r, 0, Math.PI * 2);
	const disc = g.createLinearGradient(0, y - r, 0, y + r);
	disc.addColorStop(0, '#1b1e2a');
	disc.addColorStop(1, '#07080c');
	g.fillStyle = disc;
	g.fill();
	g.lineWidth = 10;
	g.strokeStyle = '#f4f6fb';
	g.stroke();
	g.beginPath();
	g.arc(cx, y, r - 16, 0, Math.PI * 2);
	g.lineWidth = 2;
	g.strokeStyle = ink(color, 0.7, 0.9);
	g.stroke();
	g.fillStyle = '#f4f6fb';
	draw(g);
};

/** The tier's wrapper when the theme sets no art: its colour as ink over film, its name and price. */
export const paintPack = (
	tier: PackTier,
	color: string,
	price: string,
	tagline = '',
): HTMLCanvasElement =>
	canvas(PACK_W, PACK_H, (g) => {
		const body = g.createLinearGradient(0, 0, PACK_W * 0.4, PACK_H);
		body.addColorStop(0, ink(color, 0.5));
		body.addColorStop(0.5, ink(color, 0.38));
		body.addColorStop(1, ink(color, 0.2));
		g.fillStyle = body;
		g.fillRect(0, 0, PACK_W, PACK_H);
		chevrons(g, ink(color, 0.08, 0.55), 150, 54);
		chevrons(g, ink(color, 0.75, 0.3), 150, 8);
		const shade = g.createLinearGradient(0, 0, 0, PACK_H);
		shade.addColorStop(0, 'rgba(0,0,0,0)');
		shade.addColorStop(1, 'rgba(0,0,0,0.38)');
		g.fillStyle = shade;
		g.fillRect(0, 0, PACK_W, PACK_H);
		seals(g, color);

		const cx = PACK_W / 2;
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.fillStyle = '#ffffff';
		g.shadowColor = 'rgba(0,0,0,0.5)';
		g.shadowBlur = 6;
		g.shadowOffsetY = 4;
		spaced(g, '10px');
		g.font = '900 82px system-ui, -apple-system, "Segoe UI", sans-serif';
		g.fillText(tier.name.toUpperCase(), cx + 5, PACK_H * 0.215, PACK_W * 0.82);
		g.shadowColor = 'transparent';
		medallion(g, color, PACK_H * 0.49, (m) => emblem(m, cx, PACK_H * 0.49, PACK_W * 0.3));

		g.shadowColor = 'rgba(0,0,0,0.5)';
		g.shadowBlur = 6;
		g.shadowOffsetY = 4;
		spaced(g, '0px');
		g.font = '900 104px system-ui, -apple-system, "Segoe UI", sans-serif';
		g.fillText(price, cx, PACK_H * 0.77, PACK_W * 0.8);
		g.shadowColor = 'transparent';
		if (tagline) {
			spaced(g, '6px');
			g.font = '800 24px system-ui, -apple-system, "Segoe UI", sans-serif';
			g.fillStyle = 'rgba(255,255,255,0.86)';
			g.fillText(tagline.toUpperCase(), cx + 3, PACK_H * 0.855, PACK_W * 0.8);
		}
	});

/** A won pack before it shows its tier: dark film, one colour, a question mark. */
export const paintMysteryPack = (color: string, label: string): HTMLCanvasElement =>
	canvas(PACK_W, PACK_H, (g) => {
		const body = g.createLinearGradient(0, 0, PACK_W * 0.5, PACK_H);
		body.addColorStop(0, '#2a2740');
		body.addColorStop(0.5, '#13121f');
		body.addColorStop(1, '#08080e');
		g.fillStyle = body;
		g.fillRect(0, 0, PACK_W, PACK_H);
		chevrons(g, ink(color, 0.55, 0.16), 150, 54);
		chevrons(g, ink(color, 0.78, 0.5), 150, 5);
		for (let i = 0; i < 46; i++) {
			const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * PACK_W;
			const y = (Math.sin(i * 47.3 + 2) * 0.5 + 0.5) * PACK_H;
			const r = 1.5 + (Math.sin(i * 13.1) * 0.5 + 0.5) * 3.5;
			g.fillStyle = i % 3 ? 'rgba(255,255,255,0.75)' : ink(color, 0.8, 0.9);
			g.beginPath();
			g.arc(x, y, r, 0, Math.PI * 2);
			g.fill();
		}
		seals(g, '#8d8aa8');
		const cx = PACK_W / 2;
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		medallion(g, color, PACK_H * 0.47, (m) => {
			m.font = '900 190px system-ui, -apple-system, "Segoe UI", sans-serif';
			m.fillText('?', cx, PACK_H * 0.478);
		});
		spaced(g, '9px');
		g.fillStyle = '#ffffff';
		g.font = '900 44px system-ui, -apple-system, "Segoe UI", sans-serif';
		g.fillText(label.toUpperCase(), cx + 4, PACK_H * 0.78, PACK_W * 0.84);
	});

export const paintCardBack = (accent: string): HTMLCanvasElement =>
	canvas(CARD_W, CARD_H, (g) => {
		const w = CARD_W;
		const h = CARD_H;
		const bg = g.createLinearGradient(0, 0, w, h);
		bg.addColorStop(0, '#20232f');
		bg.addColorStop(1, '#090a10');
		g.fillStyle = bg;
		g.fillRect(0, 0, w, h);
		const cx = w / 2;
		const cy = h / 2;
		for (let y = 44; y < h - 30; y += 22)
			for (let x = 44; x < w - 30; x += 22) {
				const d = Math.hypot((x - cx) / w, (y - cy) / h);
				g.fillStyle = `rgba(214,220,235,${(0.18 + d * 0.75).toFixed(2)})`;
				g.beginPath();
				g.arc(x, y, 2 + d * 9, 0, Math.PI * 2);
				g.fill();
			}
		g.strokeStyle = accent;
		g.lineWidth = 14;
		g.strokeRect(15, 15, w - 30, h - 30);
		g.strokeStyle = 'rgba(0,0,0,0.6)';
		g.lineWidth = 3;
		g.strokeRect(27, 27, w - 54, h - 54);
		const r = w * 0.25;
		g.beginPath();
		g.arc(cx, cy, r + 18, 0, Math.PI * 2);
		g.fillStyle = '#0a0b11';
		g.fill();
		g.beginPath();
		g.arc(cx, cy, r, 0, Math.PI * 2);
		const disc = g.createLinearGradient(0, cy - r, 0, cy + r);
		disc.addColorStop(0, '#2b2f3e');
		disc.addColorStop(1, '#10121a');
		g.fillStyle = disc;
		g.fill();
		g.lineWidth = 9;
		g.strokeStyle = accent;
		g.stroke();
		g.fillStyle = accent;
		emblem(g, cx, cy, w * 0.27);
	});

export const loadImage = (src: string): Promise<HTMLImageElement> =>
	new Promise((resolve, reject) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`Could not load ${src}`));
		img.src = src;
	});

/** A card face that did not load: a blank card carrying its name, so the rip still ends on something. */
export const missingFace = (name: string): HTMLCanvasElement =>
	canvas(CARD_W, CARD_H, (g) => {
		g.fillStyle = '#2a2f45';
		g.fillRect(0, 0, CARD_W, CARD_H);
		g.fillStyle = '#f4efe2';
		g.fillRect(20, 20, CARD_W - 40, CARD_H - 40);
		g.fillStyle = '#1d2b53';
		g.font = 'bold 36px sans-serif';
		g.fillText(name, 40, 80, CARD_W - 80);
	});

const urlOf = (picture: Picture, source?: string): string =>
	picture instanceof HTMLCanvasElement ? picture.toDataURL('image/png') : (source ?? picture.src);

/** The theme's pictures, loaded or painted once each. */
export class ArtCache {
	private readonly packs = new Map<string, Promise<Picture>>();
	private readonly faces = new Map<string, Promise<Picture>>();
	private back: Promise<Picture> | undefined;
	private mysteryArt: Promise<Picture> | undefined;

	constructor(
		private readonly theme: PackRipTheme,
		private readonly money: (n: number) => string,
	) {}

	pack(tier: PackTier): Promise<Picture> {
		let art = this.packs.get(tier.id);
		if (!art) {
			const look = tierTheme(this.theme, tier.id);
			const painted = () => paintPack(tier, look.color, this.money(tier.price), look.tagline);
			art = look.packArt ? loadImage(look.packArt).catch(painted) : Promise.resolve(painted());
			this.packs.set(tier.id, art);
		}
		return art;
	}

	/** The wrapper of a won pack that has not shown its tier yet. */
	mystery(): Promise<Picture> {
		const painted = () => paintMysteryPack(this.theme.colors.wildcard, this.theme.words.wildcard);
		this.mysteryArt ??= this.theme.mysteryPackArt
			? loadImage(this.theme.mysteryPackArt).catch(painted)
			: Promise.resolve(painted());
		return this.mysteryArt;
	}

	/** URLs of the same wrappers, for `<img>` in the page. */
	async packUrl(tier: PackTier): Promise<string> {
		return urlOf(await this.pack(tier), tierTheme(this.theme, tier.id).packArt);
	}

	async mysteryUrl(): Promise<string> {
		return urlOf(await this.mystery(), this.theme.mysteryPackArt);
	}

	cardBack(): Promise<Picture> {
		const painted = () => paintCardBack('#d9deea');
		this.back ??= this.theme.cardBack
			? loadImage(this.theme.cardBack).catch(painted)
			: Promise.resolve(painted());
		return this.back;
	}

	face(src: string, name: string): Promise<Picture> {
		let face = this.faces.get(src);
		if (!face) {
			face = loadImage(src).catch(() => missingFace(name));
			this.faces.set(src, face);
		}
		return face;
	}
}
