/**
 * The pack seam (`docs/design/pack-template.md` §4): everything shared code uses from the pack
 * family, and the only way it reaches that code. A build that leaves packs out (`PUBLIC_IE_FAMILIES`,
 * `config-vite`) resolves this module to `off/pack.ts` instead.
 */
import { PACK_ACTIONS, PACK_VOCAB, type TemplateVocabulary } from 'engine-flow-v2';

export { default as PackShop } from '../components/PackShop.svelte';
export { startPacks } from '../game/packs.svelte';

/** The family's Flow vocabulary, keyed by `templateId` (`flowV2Runtime`'s registry). */
export const flowVocabularies: Readonly<Record<string, TemplateVocabulary>> = {
	[PACK_VOCAB.templateId]: PACK_VOCAB,
};
/** The Flow actions the family's mechanic backs (`flowV2Runtime`'s coverage guard). */
export const flowBoardActions: readonly string[] = PACK_ACTIONS;
