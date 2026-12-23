/**
 * The pack-opening game (`docs/design/pack-rip.md`): its page, its stage, its demo backend and its
 * contract. `apps/pack-rip` is the game built from it, and Invisible Pack Lab (`/packs`) draws the
 * same page and stage beside the values an author changes, so what they see is what ships.
 */
export { default as PackGame } from './src/PackGame.svelte';
export { default as OpeningPreview } from './src/OpeningPreview.svelte';
export { DEMO_FACES } from './src/demoFaces';
export { MockPackRipBackend, type CardFace, type Scenario } from './src/mockBackend';
export type * from './src/stage';
export { themeOf, formatMoney, type PackRipTheme } from './src/theme';
export { openingTimeline, type OpeningSpan } from './src/timeline';
export type * from './src/types';
