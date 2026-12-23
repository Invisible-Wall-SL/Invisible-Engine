import { isObject } from '../normalizeParts';
import type { PackBlock } from '../packGame';
import type { GameConfigIssue } from '../validate';

/**
 * `../packGame` as a build of the shared runtime (`apps/lines`) carries it: `config-vite`'s
 * `ownRuntimeSeams()` resolves that module to this one, because a pack game plays in its own runtime
 * (`docs/design/pack-template.md` §4) and the shared one never reads the block. The block passes
 * through untouched and unchecked; every reader of it (`resolvePack`, `packDraft`) normalizes first.
 */
export const normalizePack = (raw: unknown): PackBlock | undefined =>
	isObject(raw) ? (raw as PackBlock) : undefined;

export const validatePack = (): GameConfigIssue[] => [];
