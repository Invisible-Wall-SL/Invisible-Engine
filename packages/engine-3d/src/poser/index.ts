/**
 * Invisible Poser (`docs/design/invisible-poser.md`): the launcher's posing dummy. Its own entry,
 * so the launcher loads it lazily and no game runtime reaches it.
 */
export * from '../pure/poser';
export { mountPoser, type Poser, type PoserMode, type PoserOptions } from './stage';
