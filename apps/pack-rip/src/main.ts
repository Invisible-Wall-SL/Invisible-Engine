import { mount } from 'svelte';

import App from './App.svelte';
import { MockPackRipBackend } from './mockBackend';
import { resolveTheme, type ThemeOverride } from './theme';
import ornithopter from './placeholders/ornithopter.jpg?url';
import duncan from './placeholders/duncan-idaho.jpg?url';
import barracuda from './placeholders/tidal-barracuda.jpg?url';

/**
 * The theme comes from `?theme=<url>` or `theme/theme.json` next to the page (both optional): that
 * file and the images it names are what an artist edits. Card faces come from the backend; until it
 * exists, the mock deals the three placeholder cards.
 */
const loadTheme = async (): Promise<ThemeOverride> => {
	const url = new URLSearchParams(location.search).get('theme') ?? 'theme/theme.json';
	try {
		const res = await fetch(url);
		if (!res.ok) return {};
		const json = (await res.json()) as ThemeOverride;
		const base = new URL(url, location.href);
		const abs = (src?: string) => (src ? new URL(src, base).href : src);
		json.cardBack = abs(json.cardBack);
		json.wildcardBack = abs(json.wildcardBack);
		for (const tier of Object.values(json.tiers ?? {})) tier.packArt = abs(tier.packArt);
		return json;
	} catch {
		return {};
	}
};

const params = new URLSearchParams(location.search);
const mock = new MockPackRipBackend({
	faces: [
		{ id: 'ornithopter', name: 'Ornithopter', image: ornithopter },
		{ id: 'duncan', name: 'Duncan Idaho, Desert Envoy', image: duncan },
		{ id: 'barracuda', name: 'Tidal Barracuda', image: barracuda },
	],
});

void loadTheme().then((override) => {
	mount(App, {
		target: document.getElementById('app')!,
		props: {
			backend: mock,
			mock,
			theme: resolveTheme(override),
			initialRenderer: params.get('renderer') === '2d' ? '2d' : '3d',
		},
	});
});
