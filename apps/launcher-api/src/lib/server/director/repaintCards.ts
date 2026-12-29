import type { GameConfigDoc, PackBlock } from 'game-config';
import { withCardArt } from '$lib/repaintCards';
import { resolveGameConfig } from '../gameConfigDefaults';
import { saveGameConfigDoc } from '../gameConfigStorage';

/**
 * A pack game's config as a repaint reads and writes it (`$lib/repaintCards.ts`): only the pictures
 * of its pack block ever change, over the version that was read.
 */

export interface CardConfig {
	/** A pack game's config, or its kind's template while it has none of its own; null for a game
	 *  of another family, whose config names no cards. */
	doc: GameConfigDoc | null;
	etag: string | null;
}

export async function readCardConfig(
	client: string,
	project: string,
	kind: string,
): Promise<CardConfig> {
	const { doc, etag } = await resolveGameConfig(client, project, kind);
	return doc?.family === 'pack' ? { doc, etag } : { doc: null, etag: null };
}

/** Give the config the pictures of `art` (by ref). Answers whether anything was written; a lost
 *  race throws `ConflictError`. */
export async function writeCardArt(
	client: string,
	project: string,
	{ doc, etag }: CardConfig,
	art: ReadonlyMap<string, string | undefined>,
	/** `always` on the game itself, whose config a person may want back. */
	backup: 'auto' | 'always' = 'auto',
): Promise<boolean> {
	if (!doc || !art.size) return false;
	const pack: PackBlock | undefined = withCardArt(doc.pack, art);
	if (pack === doc.pack) return false;
	const { pack: _old, ...rest } = doc;
	await saveGameConfigDoc(client, project, pack ? { ...rest, pack } : rest, etag, backup);
	return true;
}
