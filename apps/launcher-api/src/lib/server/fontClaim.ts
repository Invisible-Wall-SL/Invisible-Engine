import type { FontCatalog } from 'engine-layout';
import { conflictJson } from './conflict';
import type { ResolvedFontTarget } from './fonts';
import {
	ConflictError,
	deleteObject,
	getObjectText,
	getObjectTextWithEtag,
	precondition,
	putObjectText,
} from './r2';

/** How long the browser has to PUT each file of a font save straight to R2. */
export const FONT_PUT_TTL_SECONDS = 600;

/**
 * How long a claim holds a font folder with no save. Longer than {@link FONT_PUT_TTL_SECONDS} on
 * purpose: a claim may be taken over only once every upload URL it handed out has expired, so the
 * previous holder cannot write into the folder after the next one starts.
 */
export const FONT_CLAIM_TTL_MS = 15 * 60_000;

const CLAIM_ATTEMPTS = 4;

/** Who holds a font folder for writing. */
export interface FontClaimHolder {
	id: string;
	name: string | null;
	email: string;
}

interface FontClaim {
	by: string;
	name: string;
	at: number;
}

export type FontClaimResult =
	| { held: true; fresh: boolean }
	| { held: false; reason: 'claimed'; holder: string; freeInMs: number }
	| { held: false; reason: 'lost' };

/**
 * The claim on one font folder: `<fonts>/_claims/<folder>.json`, beside the catalog and outside
 * every font folder (a folder name cannot start with `_`), so no catalog reader, the export chain
 * included, can take it for a font. `folder` must already have passed `dest.bundleFor`.
 */
export function fontClaimKey(dest: ResolvedFontTarget, folder: string): string {
	return `${dest.prefix}/_claims/${folder}.json`;
}

function parseClaim(text: string): FontClaim | null {
	try {
		const c = JSON.parse(text) as Partial<FontClaim>;
		return typeof c.by === 'string' && typeof c.at === 'number'
			? { by: c.by, name: typeof c.name === 'string' ? c.name : '', at: c.at }
			: null;
	} catch {
		return null;
	}
}

/**
 * Take, keep or (`create: false`) only renew the claim on a font folder. R2 adjudicates: a new
 * claim is `If-None-Match: *`, and a renewal or a takeover of a stale one is `If-Match` on the
 * version just read, so of two authors only one write lands. The same author always resumes their
 * own claim; another author's is taken over only after {@link FONT_CLAIM_TTL_MS}.
 */
export async function holdFontClaim(
	key: string,
	user: FontClaimHolder,
	opts: { create: boolean; now?: number },
): Promise<FontClaimResult> {
	const now = opts.now ?? Date.now();
	const text = JSON.stringify({
		by: user.id,
		name: user.name || user.email,
		at: now,
	} satisfies FontClaim);

	for (let attempt = 1; attempt <= CLAIM_ATTEMPTS; attempt++) {
		const current = await getObjectTextWithEtag(key);
		const claim = current && parseClaim(current.text);
		const mine = claim?.by === user.id;
		if (claim && !mine && now - claim.at < FONT_CLAIM_TTL_MS) {
			return {
				held: false,
				reason: 'claimed',
				holder: claim.name || 'Someone else',
				freeInMs: FONT_CLAIM_TTL_MS - (now - claim.at),
			};
		}
		if (!mine && !opts.create) return { held: false, reason: 'lost' };
		try {
			await putObjectText(
				key,
				text,
				'application/json',
				current ? precondition(current.etag ?? undefined) : precondition(null),
			);
			return { held: true, fresh: !mine };
		} catch (e) {
			if (!(e instanceof ConflictError)) throw e;
		}
	}
	return { held: false, reason: 'claimed', holder: 'Someone else', freeInMs: FONT_CLAIM_TTL_MS };
}

/** Give a font folder back. Only for a claim this request holds and has just taken or renewed. */
export async function releaseFontClaim(key: string): Promise<void> {
	await deleteObject(key);
}

async function catalogHasFolder(catalogKey: string, folder: string): Promise<boolean> {
	const text = await getObjectText(catalogKey);
	if (!text) return false;
	try {
		const fonts = (JSON.parse(text) as Partial<FontCatalog>).fonts;
		return Array.isArray(fonts) && fonts.some((f) => f.id === folder || f.folder === folder);
	} catch {
		return false;
	}
}

/**
 * Claim `folder` for the upload that follows, or answer the 409 that refuses it. Nothing may be
 * presigned for a font folder before this returns `null`.
 *
 * The claim is taken BEFORE the catalog is read: a save commits its catalog entry and only then
 * releases, so whoever gets the claim next reads a catalog that already lists the font. Read the
 * other way round, a second author could pass the catalog check before the first one's save and
 * take the claim after it.
 */
export async function claimFontFolder(
	dest: ResolvedFontTarget,
	folder: string,
	user: FontClaimHolder,
	overwrite: boolean,
	now?: number,
): Promise<Response | null> {
	const key = fontClaimKey(dest, folder);
	const claim = await holdFontClaim(key, user, { create: true, now });
	if (!claim.held) return fontClaimRefusal(claim, folder);
	if (overwrite) return null;

	let taken: boolean;
	try {
		taken = await catalogHasFolder(dest.catalogKey, folder);
	} catch (e) {
		if (claim.fresh) await releaseFontClaim(key);
		throw e;
	}
	if (!taken) return null;
	if (claim.fresh) await releaseFontClaim(key);
	return conflictJson(
		`A font with id "${folder}" already exists. Pick a different folder/id, or confirm overwrite.`,
		{ code: 'exists' },
	);
}

/** The 409 for a font folder this author does not hold. */
export function fontClaimRefusal(
	claim: Exclude<FontClaimResult, { held: true }>,
	folder: string,
): Response {
	if (claim.reason === 'lost') {
		return conflictJson(
			`Your hold on font id "${folder}" ran out before the save finished. Save again.`,
			{ code: 'claim-lost' },
		);
	}
	const minutes = Math.max(1, Math.ceil(claim.freeInMs / 60_000));
	return conflictJson(
		`${claim.holder} is saving a font with id "${folder}" right now. ` +
			`Pick a different folder/id, or try again in ${minutes} min.`,
		{ code: 'claimed' },
	);
}
