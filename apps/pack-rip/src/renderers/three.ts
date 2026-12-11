import { CARD_H, CARD_W, PACK_H, PACK_W } from '../art';
import type { PackRipTheme } from '../theme';
import type { RipRenderer, RipRendererFactory } from '../types';

/**
 * The 3D rip: the three.js plugin `engine-3d/packReveal`, fetched as its own chunk the first time
 * the 3D renderer is chosen. Same request, same events as the 2D one.
 */
export const threeRenderer =
	(theme: PackRipTheme): RipRendererFactory =>
	async (host) => {
		const { mountPackReveal3d } = await import('engine-3d/packReveal');
		const view = mountPackReveal3d(host, {
			rarities: theme.rarities,
			background: theme.colors.panel,
		});
		const renderer: RipRenderer = {
			id: '3d',
			play(request, onEvent) {
				return view.play(
					{
						packArt: request.packArt,
						cardBack: request.cardBack,
						face: request.face,
						rarity: request.card.rarity,
						color: request.color,
						packSize: [PACK_W, PACK_H],
						cardSize: [CARD_W, CARD_H],
					},
					(event) => {
						if (event.type === 'phase' && event.phase === 'armed')
							onEvent({ type: 'hint', text: theme.words.sliceHint });
						if (event.type === 'phase' && event.phase === 'ready')
							onEvent({ type: 'hint', text: theme.words.flipHint });
						if (event.type === 'sliced') onEvent({ type: 'sliced' });
						if (event.type === 'teased') onEvent(event);
						if (event.type === 'revealed') onEvent({ type: 'revealed' });
					},
				);
			},
			skip: () => view.skip(),
			setSpeed: (speed) => (view.speed = speed),
			resize: (w, h) => view.resize(w, h),
			destroy: () => view.destroy(),
		};
		return renderer;
	};
