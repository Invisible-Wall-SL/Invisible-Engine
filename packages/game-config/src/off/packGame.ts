import { isObject } from '../normalizeParts';
import type { PackBlock } from '../packGame';
import type { GameConfigIssue } from '../validate';

/**
 * `../packGame` as a build of the shared runtime (`apps/lines`) without the pack family carries
 * it: `config-vite`'s `packConfigSeam()` resolves that module to this one, because such a build never
 * plays a pack game (`docs/design/pack-template.md` §4) and never reads the block. The block passes
 * through untouched and unchecked; every reader of it (`resolvePack`, `packDraft`) normalizes first.
 */
export const normalizePack = (raw: unknown): PackBlock | undefined =>
	isObject(raw) ? (raw as PackBlock) : undefined;

export const validatePack = (): GameConfigIssue[] => [];
