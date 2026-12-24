import { resolvePack, type PackBlock } from 'game-config/src/packGame';
import { mount } from 'svelte';

import App from './App.svelte';
import { resolveConnection } from './connection';
import { MockPackRipBackend } from 'game-config/src/packDemo';
import { RgsPackRipBackend } from './rgsBackend';
import { themeOf } from './theme';
import ornithopter from './placeholders/ornithopter.jpg?url';
import duncan from './placeholders/duncan-idaho.jpg?url';
import barracuda from './placeholders/tidal-barracuda.jpg?url';

/**
 * The backend is the RGS the delivery profile names, as for a slot (`connection.ts`), else the mock.
 * The game's `pack` block comes from `?theme=<url>` or `theme/theme.json` next to the page (both
 * optional): that file and the images it names are what an artist edits. Card faces come from the
 * backend; until it exists, the mock deals the three placeholder cards.
 */
const loadPack = async (): Promise<PackBlock> => {
	const url = new URLSearchParams(location.search).get('theme') ?? 'theme/theme.json';
	try {
		const res = await fetch(url);
		if (!res.ok) return {};
		const json = (await res.json()) as PackBlock;
		const base = new URL(url, location.href);
		const abs = (src?: string) => (src ? new URL(src, base).href : src);
		json.cardBack = abs(json.cardBack);
		json.mysteryPackArt = abs(json.mysteryPackArt);
		if (Array.isArray(json.tiers)) for (const tier of json.tiers) tier.art = abs(tier.art);
		return json;
	} catch {
		return {};
	}
};

const params = new URLSearchParams(location.search);
const faces = [
	{ id: 'ornithopter', name: 'Ornithopter', image: ornithopter },
	{ id: 'duncan', name: 'Duncan Idaho, Desert Envoy', image: duncan },
	{ id: 'barracuda', name: 'Tidal Barracuda', image: barracuda },
];

const boot = async () => {
	const [block, connection] = await Promise.all([loadPack(), resolveConnection()]);
	const pack = resolvePack(block);
	const placeholders = new MockPackRipBackend({ pack, faces });
	const target = document.getElementById('app')!;
	if (connection.kind === 'error') {
		target.textContent = connection.message;
		return;
	}
	let balanceListener: ((balance: number) => void) | undefined;
	const backend =
		connection.kind === 'rgs'
			? new RgsPackRipBackend({ ...connection, onBalance: (balance) => balanceListener?.(balance) })
			: placeholders;
	const quality = params.get('quality');
	mount(App, {
		target,
		props: {
			backend,
			mock: connection.kind === 'mock' ? placeholders : undefined,
			theme: themeOf(pack),
			onBalance: (listener) => (balanceListener = listener),
			quality: quality === 'high' || quality === 'low' ? quality : 'auto',
		},
	});
};

void boot();
