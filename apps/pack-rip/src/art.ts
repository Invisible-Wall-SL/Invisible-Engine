import {
	missingFace,
	paintCardBack,
	paintMysteryPack,
	paintPack,
} from 'pixi-svelte/packReveal/print';
import { tierTheme, type PackRipTheme } from './theme';
import type { PackTier } from 'game-config/src/packContract';

export type Picture = HTMLCanvasElement | HTMLImageElement;

export const loadImage = (src: string): Promise<HTMLImageElement> =>
	new Promise((resolve, reject) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`Could not load ${src}`));
		img.src = src;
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
			const painted = () =>
				paintPack({
					name: tier.name,
					color: look.color,
					price: this.money(tier.price),
					tagline: look.tagline,
				});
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
