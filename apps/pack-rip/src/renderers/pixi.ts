import { Application, Texture } from 'pixi.js';

import { CARD_H, CARD_W, PACK_H, PACK_W } from '../art';
import { hexNumber, type PackRipTheme } from '../theme';
import type { RipRenderer, RipRendererFactory } from '../types';

/**
 * The 2D rip: the same Pixi pack reveal slot games place (`pixi-svelte/packReveal`), in its own
 * transparent canvas. The drawing is fetched as a lazy chunk on the first rip.
 */
export const pixiRenderer =
	(theme: PackRipTheme): RipRendererFactory =>
	async (host) => {
		const { PackRevealStage } = await import('pixi-svelte/packReveal');
		const app = new Application();
		await app.init({
			backgroundAlpha: 0,
			antialias: true,
			resizeTo: host,
			resolution: Math.min(window.devicePixelRatio || 1, 2),
			autoDensity: true,
			preference: 'webgl',
		});
		app.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
		host.append(app.canvas);

		const rarities = Object.fromEntries(
			theme.rarities.map((r, i) => [
				r.id,
				{
					tint: hexNumber(r.color),
					tintAmount: i === 0 ? 0.25 : 0.75,
					glow: r.glow,
					foil: r.foil,
				},
			]),
		);
		const rarityOrder = theme.rarities.map((r) => r.id);

		let stage: InstanceType<typeof PackRevealStage> | undefined;
		let speed = 1;
		let size = { width: host.clientWidth, height: host.clientHeight };
		const place = () => {
			if (!stage) return;
			stage.position.set(size.width / 2, size.height / 2);
			stage.layout(size.width, size.height);
		};
		const tick = () => stage?.update(app.ticker.deltaMS / 1000);
		app.ticker.add(tick);

		const renderer: RipRenderer = {
			id: '2d',
			play(request, onEvent) {
				stage?.destroy({ children: true });
				stage = new PackRevealStage({
					packArt: Texture.from(request.packArt),
					cardBack: Texture.from(request.cardBack),
					packWidth: PACK_W,
					packHeight: PACK_H,
					cardWidth: CARD_W,
					cardHeight: CARD_H,
					cardRadius: 12,
					rarities,
					rarityOrder,
					lightColor: hexNumber(request.color),
				});
				stage.speed = speed;
				stage.holdOnReveal = true;
				app.stage.addChild(stage);
				place();
				const current = stage;
				return new Promise<void>((resolve) => {
					current.onEvent = (event) => {
						if (event.type === 'phase' && event.phase === 'armed')
							onEvent({ type: 'hint', text: theme.words.sliceHint });
						if (event.type === 'phase' && event.phase === 'ready')
							onEvent({ type: 'hint', text: theme.words.flipHint });
						if (event.type === 'sliced') onEvent({ type: 'sliced' });
						if (event.type === 'teased')
							onEvent({ type: 'teased', step: event.step, rarity: event.rarity });
						if (event.type === 'revealed') {
							onEvent({ type: 'revealed' });
							resolve();
						}
					};
					current.open([
						{ id: request.card.id, front: Texture.from(request.face), rarity: request.card.rarity },
					]);
				});
			},
			skip: () => stage?.skip(),
			setSpeed(value) {
				speed = value;
				if (stage) stage.speed = value;
			},
			resize(width, height) {
				size = { width, height };
				place();
			},
			destroy() {
				app.ticker.remove(tick);
				app.destroy(true, { children: true });
			},
		};
		return renderer;
	};
