import { DEMO_FACES, MockPackRipBackend, PackGame, themeOf } from 'engine-pack';
import { resolvePack, type PackBlock } from 'game-config/src/packGame';
import { mount } from 'svelte';

import { resolveConnection } from './connection';
import { RgsPackRipBackend } from './rgsBackend';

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

const boot = async () => {
	const [block, connection] = await Promise.all([loadPack(), resolveConnection()]);
	const pack = resolvePack(block);
	const placeholders = new MockPackRipBackend({ pack, faces: DEMO_FACES });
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
	mount(PackGame, {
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
