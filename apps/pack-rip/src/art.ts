import { tierTheme, type PackRipTheme } from './theme';
import type { PackTier } from './types';

/** Pack and card sizes the art is painted at; the renderers scale them to fit. */
export const PACK_W = 300;
export const PACK_H = 440;
export const CARD_W = 255;
export const CARD_H = 361;

type Picture = HTMLCanvasElement | HTMLImageElement;

const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	draw(c.getContext('2d')!);
	return c;
};

const shade = (hex: string, k: number): string => {
	const n = parseInt(hex.slice(1), 16);
	const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
	return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

/** The tier's wrapper when the theme sets no art: foil body in its colour, crimps, name and price. */
export const paintPack = (
	tier: PackTier,
	color: string,
	price: string,
	tagline = '',
): HTMLCanvasElement =>
	canvas(PACK_W, PACK_H, (g) => {
		const w = PACK_W;
		const h = PACK_H;
		const body = g.createLinearGradient(0, 0, w, h);
		body.addColorStop(0, shade(color, 1.05));
		body.addColorStop(0.55, shade(color, 0.28));
		body.addColorStop(1, shade(color, 0.6));
		g.fillStyle = body;
		g.fillRect(0, 0, w, h);
		g.globalAlpha = 0.09;
		g.fillStyle = '#fff';
		for (let x = -h; x < w; x += 14) {
			g.beginPath();
			g.moveTo(x, h);
			g.lineTo(x + 3, h);
			g.lineTo(x + 3 + h * 0.5, 0);
			g.lineTo(x + h * 0.5, 0);
			g.fill();
		}
		g.globalAlpha = 1;
		const crimp = h * 0.07;
		for (const y of [0, h - crimp]) {
			const band = g.createLinearGradient(0, y, 0, y + crimp);
			band.addColorStop(0, '#e9ecf4');
			band.addColorStop(0.5, shade(color, 0.7));
			band.addColorStop(1, '#cfd4e0');
			g.fillStyle = band;
			g.fillRect(0, y, w, crimp);
			g.fillStyle = 'rgba(0,0,0,0.18)';
			for (let x = 0; x < w; x += 6) g.fillRect(x, y, 2, crimp);
		}
		g.strokeStyle = 'rgba(255,255,255,0.28)';
		g.lineWidth = 2;
		g.strokeRect(14, crimp + 10, w - 28, h - crimp * 2 - 20);
		const cx = w / 2;
		const cy = h * 0.47;
		const glow = g.createRadialGradient(cx, cy, 4, cx, cy, w * 0.42);
		glow.addColorStop(0, shade(color, 1.4));
		glow.addColorStop(1, 'rgba(0,0,0,0)');
		g.fillStyle = glow;
		g.fillRect(0, 0, w, h);
		g.save();
		g.translate(cx, cy);
		g.strokeStyle = '#fff';
		g.lineWidth = 3;
		g.beginPath();
		for (let i = 0; i < 6; i++) {
			const a = (Math.PI / 3) * i - Math.PI / 2;
			g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 62, Math.sin(a) * 62);
		}
		g.closePath();
		g.stroke();
		g.fillStyle = 'rgba(255,255,255,0.85)';
		g.beginPath();
		g.moveTo(0, -30);
		g.lineTo(22, 0);
		g.lineTo(0, 30);
		g.lineTo(-22, 0);
		g.closePath();
		g.fill();
		g.restore();
		g.textAlign = 'center';
		g.fillStyle = '#fff';
		g.font = '900 30px system-ui, sans-serif';
		g.fillText(tier.name.toUpperCase(), cx, h * 0.25);
		g.font = '850 46px system-ui, sans-serif';
		g.fillText(price, cx, h * 0.74);
		if (tagline) {
			g.font = '700 14px system-ui, sans-serif';
			g.fillStyle = 'rgba(255,255,255,0.8)';
			g.fillText(tagline.toUpperCase(), cx, h * 0.8);
		}
	});

export const paintCardBack = (accent: string): HTMLCanvasElement =>
	canvas(CARD_W, CARD_H, (g) => {
		const w = CARD_W;
		const h = CARD_H;
		const bg = g.createLinearGradient(0, 0, w, h);
		bg.addColorStop(0, '#1b2036');
		bg.addColorStop(1, '#0a0d18');
		g.fillStyle = bg;
		g.fillRect(0, 0, w, h);
		g.strokeStyle = accent;
		g.globalAlpha = 0.9;
		g.lineWidth = 6;
		g.strokeRect(10, 10, w - 20, h - 20);
		g.globalAlpha = 0.25;
		g.lineWidth = 1;
		for (let r = 18; r < w; r += 14) {
			g.beginPath();
			g.arc(w / 2, h / 2, r, 0, Math.PI * 2);
			g.stroke();
		}
		g.globalAlpha = 1;
		g.fillStyle = accent;
		g.translate(w / 2, h / 2);
		g.rotate(Math.PI / 4);
		g.fillRect(-34, -34, 68, 68);
		g.fillStyle = '#0a0d18';
		g.fillRect(-20, -20, 40, 40);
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
		g.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
		g.fillStyle = '#1d2b53';
		g.font = 'bold 18px sans-serif';
		g.fillText(name, 20, 40, CARD_W - 40);
	});

/** The theme's pictures, loaded or painted once each. */
export class ArtCache {
	private readonly packs = new Map<string, Promise<Picture>>();
	private readonly faces = new Map<string, Promise<Picture>>();
	private back: Promise<Picture> | undefined;
	private readonly packUrls = new Map<string, string>();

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

	/** A URL for the pack art, for `<img>` in the shell (the shelf, the wildcards). */
	async packUrl(tier: PackTier): Promise<string> {
		const known = this.packUrls.get(tier.id);
		if (known) return known;
		const look = tierTheme(this.theme, tier.id);
		const pic = await this.pack(tier);
		const url =
			pic instanceof HTMLCanvasElement ? pic.toDataURL('image/png') : (look.packArt ?? '');
		this.packUrls.set(tier.id, url);
		return url;
	}

	cardBack(): Promise<Picture> {
		this.back ??= this.theme.cardBack
			? loadImage(this.theme.cardBack).catch(() => paintCardBack('#cfd6e6'))
			: Promise.resolve(paintCardBack('#cfd6e6'));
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
