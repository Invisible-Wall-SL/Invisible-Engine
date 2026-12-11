import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const PROFILES = fileURLToPath(
	new URL('../../packages/delivery-profile/profiles/', import.meta.url),
);

/**
 * Bake a delivery profile the way `config-vite` does for the slots: `PUBLIC_DELIVERY_PROFILE` is a
 * name in `packages/delivery-profile/profiles/` or a path to a JSON file. Unset ⇒ the default
 * profile (`?rgs_url=` / `?sessionID=`, else the mock). A named but unreadable profile throws.
 */
const deliveryProfile = () => {
	const name = process.env.PUBLIC_DELIVERY_PROFILE;
	if (!name) return {};
	const file =
		/[\\/]/.test(name) || name.endsWith('.json')
			? resolve(process.cwd(), name)
			: resolve(PROFILES, `${name}.json`);
	return { __IE_DELIVERY_PROFILE__: JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) };
};

/**
 * Invisible Pack Rip — a standalone page, not a slot runtime: its own build, so neither its UI nor
 * the three.js plugin it may load reaches `apps/lines` (`pnpm check:runtime-bytes` is unaffected).
 * It ships like a slot: `index.html` + assets, with `config.json` and `theme/theme.json` beside it.
 */
export default defineConfig({
	base: './',
	plugins: [svelte()],
	define: deliveryProfile(),
	server: { port: 3010 },
});
