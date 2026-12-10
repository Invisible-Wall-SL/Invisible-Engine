/** Placeholder art for the pack-reveal stories, painted on canvases (no asset files). */

export const CARD_W = 360;
export const CARD_H = 504;
export const PACK_W = 380;
export const PACK_H = 560;

export type SampleCard = {
	id: string;
	name: string;
	hp: number;
	rarity: 'common' | 'uncommon' | 'rare' | 'epic';
	from: string;
	to: string;
	glow: string;
};

export const SAMPLE_CARDS: SampleCard[] = [
	{
		id: 'pebble',
		name: 'Pebble Imp',
		hp: 40,
		rarity: 'common',
		from: '#3a4a3f',
		to: '#1f2a2c',
		glow: '#b8d8a0',
	},
	{
		id: 'tide',
		name: 'Tide Sprite',
		hp: 70,
		rarity: 'uncommon',
		from: '#12355b',
		to: '#0b7a8f',
		glow: '#7fe3ff',
	},
	{
		id: 'sun',
		name: 'Sun Warden',
		hp: 100,
		rarity: 'rare',
		from: '#6b3d0a',
		to: '#c98a1b',
		glow: '#fff0a8',
	},
	{
		id: 'ember',
		name: 'Ember Drake',
		hp: 120,
		rarity: 'epic',
		from: '#1d2b53',
		to: '#7e2553',
		glow: '#ffcf5a',
	},
];

const paint = (
	width: number,
	height: number,
	draw: (g: CanvasRenderingContext2D) => void,
): HTMLCanvasElement => {
	const canvas = document.createElement('canvas');
	canvas.width = width * 2;
	canvas.height = height * 2;
	const g = canvas.getContext('2d')!;
	g.scale(2, 2);
	draw(g);
	return canvas;
};

export const paintFront = (card: SampleCard): HTMLCanvasElement =>
	paint(CARD_W, CARD_H, (g) => {
		const W = CARD_W;
		const H = CARD_H;
		const bg = g.createLinearGradient(0, 0, W, H);
		bg.addColorStop(0, card.from);
		bg.addColorStop(1, card.to);
		g.fillStyle = bg;
		g.fillRect(0, 0, W, H);
		g.fillStyle = '#f4efe2';
		g.fillRect(14, 14, W - 28, H - 28);
		const art = g.createRadialGradient(W / 2, 170, 10, W / 2, 170, 200);
		art.addColorStop(0, card.glow);
		art.addColorStop(0.5, card.to);
		art.addColorStop(1, card.from);
		g.fillStyle = art;
		g.fillRect(28, 62, W - 56, 230);
		g.fillStyle = 'rgba(255,255,255,0.85)';
		g.beginPath();
		g.moveTo(W / 2, 92);
		g.lineTo(W / 2 + 70, 230);
		g.lineTo(W / 2, 200);
		g.lineTo(W / 2 - 70, 230);
		g.closePath();
		g.fill();
		g.fillStyle = '#1d2b53';
		g.font = 'bold 26px sans-serif';
		g.fillText(card.name, 30, 48);
		g.font = 'bold 22px sans-serif';
		g.textAlign = 'right';
		g.fillText(`${card.hp} HP`, W - 30, 48);
		g.textAlign = 'left';
		g.font = '16px sans-serif';
		g.fillText('Flare Burst ........................ 60', 30, 340);
		g.fillText('Ash Shield .......................... 30', 30, 376);
		g.font = 'bold 13px sans-serif';
		g.fillText(card.rarity.toUpperCase(), 30, H - 52);
		g.font = 'italic 12px sans-serif';
		g.fillText('Placeholder art — Invisible Wall', 30, H - 30);
	});

export const paintBack = (): HTMLCanvasElement =>
	paint(CARD_W, CARD_H, (g) => {
		const W = CARD_W;
		const H = CARD_H;
		g.fillStyle = '#0e1424';
		g.fillRect(0, 0, W, H);
		g.fillStyle = '#cfd6e6';
		for (let y = 24; y < H; y += 18) {
			for (let x = 24; x < W; x += 18) {
				const d = Math.hypot(x - W / 2, y - H / 2) / (H / 2);
				g.globalAlpha = Math.max(0.1, 1 - d);
				g.beginPath();
				g.arc(x, y, 3.2, 0, Math.PI * 2);
				g.fill();
			}
		}
		g.globalAlpha = 1;
		g.strokeStyle = '#cfd6e6';
		g.lineWidth = 10;
		g.strokeRect(10, 10, W - 20, H - 20);
		g.fillStyle = '#0e1424';
		g.beginPath();
		g.arc(W / 2, H / 2, 74, 0, Math.PI * 2);
		g.fill();
		g.strokeStyle = '#cfd6e6';
		g.lineWidth = 8;
		g.stroke();
		g.fillStyle = '#cfd6e6';
		g.font = 'bold 60px sans-serif';
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.fillText('IW', W / 2, H / 2 + 2);
	});

export const paintFoilMask = (): HTMLCanvasElement =>
	paint(CARD_W, CARD_H, (g) => {
		g.fillStyle = '#000';
		g.fillRect(0, 0, CARD_W, CARD_H);
		g.fillStyle = '#fff';
		g.fillRect(28, 62, CARD_W - 56, 230);
		g.fillStyle = '#444';
		g.fillRect(14, 14, CARD_W - 28, 36);
	});

/** A foil booster wrapper: crimped ends with serrated edges, a banded body and an emblem. */
export const paintPack = (): HTMLCanvasElement =>
	paint(PACK_W, PACK_H, (g) => {
		const W = PACK_W;
		const H = PACK_H;
		const crimp = 44;
		const tooth = 10;
		g.beginPath();
		g.moveTo(0, tooth);
		for (let x = 0; x < W; x += tooth) {
			g.lineTo(x + tooth / 2, 0);
			g.lineTo(Math.min(W, x + tooth), tooth);
		}
		g.lineTo(W, H - tooth);
		for (let x = W; x > 0; x -= tooth) {
			g.lineTo(x - tooth / 2, H);
			g.lineTo(Math.max(0, x - tooth), H - tooth);
		}
		g.closePath();
		g.clip();

		const body = g.createLinearGradient(0, 0, W, H);
		body.addColorStop(0, '#5b2a9d');
		body.addColorStop(0.5, '#2b1a6b');
		body.addColorStop(1, '#0f2f6e');
		g.fillStyle = body;
		g.fillRect(0, 0, W, H);

		g.globalAlpha = 0.16;
		g.fillStyle = '#ffffff';
		for (let i = -H; i < W; i += 46) {
			g.beginPath();
			g.moveTo(i, H);
			g.lineTo(i + 18, H);
			g.lineTo(i + 18 + H * 0.6, 0);
			g.lineTo(i + H * 0.6, 0);
			g.closePath();
			g.fill();
		}
		g.globalAlpha = 1;

		for (const y of [0, H - crimp]) {
			const silver = g.createLinearGradient(0, y, 0, y + crimp);
			silver.addColorStop(0, '#d9dde8');
			silver.addColorStop(0.5, '#8d93a6');
			silver.addColorStop(1, '#c9cedb');
			g.fillStyle = silver;
			g.fillRect(0, y, W, crimp);
			g.strokeStyle = 'rgba(40,44,60,0.45)';
			g.lineWidth = 1.5;
			for (let x = 6; x < W; x += 7) {
				g.beginPath();
				g.moveTo(x, y + 4);
				g.lineTo(x, y + crimp - 4);
				g.stroke();
			}
		}

		const halo = g.createRadialGradient(W / 2, H * 0.47, 10, W / 2, H * 0.47, 200);
		halo.addColorStop(0, 'rgba(255,214,120,0.95)');
		halo.addColorStop(0.45, 'rgba(255,120,60,0.55)');
		halo.addColorStop(1, 'rgba(255,120,60,0)');
		g.fillStyle = halo;
		g.fillRect(0, 60, W, H - 120);
		g.fillStyle = '#fff6dc';
		g.beginPath();
		g.moveTo(W / 2, H * 0.3);
		g.lineTo(W / 2 + 84, H * 0.56);
		g.lineTo(W / 2, H * 0.5);
		g.lineTo(W / 2 - 84, H * 0.56);
		g.closePath();
		g.fill();

		g.textAlign = 'center';
		g.fillStyle = '#ffffff';
		g.font = '900 44px sans-serif';
		g.fillText('EMBER', W / 2, H * 0.7);
		g.font = '700 20px sans-serif';
		g.fillStyle = '#ffd98a';
		g.fillText('BOOSTER PACK', W / 2, H * 0.7 + 30);
		g.font = 'italic 12px sans-serif';
		g.fillStyle = 'rgba(255,255,255,0.7)';
		g.fillText('Placeholder art — Invisible Wall', W / 2, H - crimp - 14);
	});
