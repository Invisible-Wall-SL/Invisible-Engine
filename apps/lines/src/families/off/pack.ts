import type * as Pack from '../pack';
import Off from './Off.svelte';

/** The pack seam in a build without packs (`config-vite` `PUBLIC_IE_FAMILIES`): inert. The boot
 *  refuses a pack config first (`game/runtimeFamilies.ts`), so none of it is reached. */
export const PackShop: typeof Pack.PackShop = Off;
export const startPacks: typeof Pack.startPacks = () => () => {};
export const flowVocabularies: typeof Pack.flowVocabularies = {};
export const flowBoardActions: typeof Pack.flowBoardActions = [];
