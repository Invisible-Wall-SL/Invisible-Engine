import { Assets, Texture } from 'pixi.js';

import { missingFace, paintCardBack, paintMysteryPack, paintPack } from './print';

/** A card face (or any art) fetched at runtime; the host must serve it with CORS headers. */
export const loadTexture = (src: string): Promise<Texture> => Assets.load<Texture>({ src });

/** Whether a value from the game's loaded assets is a texture a mesh can draw. */
export const isTexture = (value: unknown): value is Texture => value instanceof Texture;

const paint = (
	width: number,
	height: number,
	draw: (g: CanvasRenderingContext2D) => void,
): Texture => {
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(width);
	canvas.height = Math.round(height);
	draw(canvas.getContext('2d')!);
	return Texture.from(canvas);
};

/**
 * Plain stand-ins for art a project has not set (or a card face that did not load), so the moment
 * always plays: a banded wrapper, a dotted card back and a blank card face carrying `label`.
 */
export const placeholderPack = (width: number, height: number): Texture =>
	paint(width, height, (g) => {
		const body = g.createLinearGradient(0, 0, width, height);
		body.addColorStop(0, '#5b2a9d');
		body.addColorStop(1, '#0f2f6e');
		g.fillStyle = body;
		g.fillRect(0, 0, width, height);
		const crimp = height * 0.08;
		for (const y of [0, height - crimp]) {
			const silver = g.createLinearGradient(0, y, 0, y + crimp);
			silver.addColorStop(0, '#d9dde8');
			silver.addColorStop(0.5, '#8d93a6');
			silver.addColorStop(1, '#c9cedb');
			g.fillStyle = silver;
			g.fillRect(0, y, width, crimp);
		}
		g.globalAlpha = 0.14;
		g.fillStyle = '#ffffff';
		for (let x = -height; x < width; x += width * 0.12) {
			g.beginPath();
			g.moveTo(x, height);
			g.lineTo(x + width * 0.05, height);
			g.lineTo(x + width * 0.05 + height * 0.6, 0);
			g.lineTo(x + height * 0.6, 0);
			g.closePath();
			g.fill();
		}
	});

export const placeholderBack = (width: number, height: number): Texture =>
	paint(width, height, (g) => {
		g.fillStyle = '#0e1424';
		g.fillRect(0, 0, width, height);
		g.fillStyle = '#cfd6e6';
		const step = width / 20;
		for (let y = step * 1.4; y < height - step; y += step) {
			for (let x = step * 1.4; x < width - step; x += step) {
				g.globalAlpha = Math.max(0.1, 1 - Math.hypot(x - width / 2, y - height / 2) / (height / 2));
				g.beginPath();
				g.arc(x, y, step * 0.18, 0, Math.PI * 2);
				g.fill();
			}
		}
		g.globalAlpha = 1;
		g.strokeStyle = '#cfd6e6';
		g.lineWidth = width * 0.028;
		g.strokeRect(width * 0.028, width * 0.028, width - width * 0.056, height - width * 0.056);
	});

export const placeholderFront = (width: number, height: number, label: string): Texture =>
	paint(width, height, (g) => {
		g.fillStyle = '#2a2f45';
		g.fillRect(0, 0, width, height);
		g.fillStyle = '#f4efe2';
		g.fillRect(width * 0.04, width * 0.04, width * 0.92, height - width * 0.08);
		g.fillStyle = '#c9c3b2';
		g.fillRect(width * 0.08, height * 0.12, width * 0.84, height * 0.46);
		g.fillStyle = '#1d2b53';
		g.font = `bold ${Math.round(width * 0.07)}px sans-serif`;
		g.fillText(label, width * 0.08, height * 0.09, width * 0.84);
	});

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** What is printed on a wrapper with no picture of its own. */
export type PackPrint = {
	title: string;
	price: string;
	tagline: string;
	light: number;
	mystery: boolean;
};

/** A wrapper printed in the pack's own colour, with its name and price; a mystery one hides them. */
export const printedPack = ({ title, price, tagline, light, mystery }: PackPrint): Texture =>
	Texture.from(
		mystery
			? paintMysteryPack(hex(light), title)
			: paintPack({ name: title, color: hex(light), price, tagline }),
	);

export const printedBack = (): Texture => Texture.from(paintCardBack('#d9deea'));

export const printedFront = (name: string): Texture => Texture.from(missingFace(name));
