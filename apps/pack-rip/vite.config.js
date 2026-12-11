import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

/**
 * Invisible Pack Rip — a standalone page, not a slot runtime: its own build, so neither its UI nor
 * the three.js plugin it may load reaches `apps/lines` (`pnpm check:runtime-bytes` is unaffected).
 * Art lives in `public/theme/` (or any URL a `?theme=` JSON names) and is loaded at runtime.
 */
export default defineConfig({
	base: './',
	plugins: [svelte()],
	server: { port: 3010 },
});
