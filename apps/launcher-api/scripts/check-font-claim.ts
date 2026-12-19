/**
 * A font's folder is CLAIMED before a byte of it is written (`$lib/server/fontClaim.ts`).
 *
 * The Font Maker used to sign upload URLs for any folder and only refuse a taken id at the catalog
 * write: two authors baking the same family both uploaded, the second one's descriptor, pages,
 * source and recipe landed over the first one's, and only then was the second told "already
 * exists" — leaving the first author's catalog entry pointing at the other's files, with no backup.
 * In the shared library that crossed projects, where no lease applies.
 *
 *   1. two authors, one new name: one gets upload URLs, the other a 409 and no URL;
 *   2. a name the catalog lists is refused before anything is signed, and the files stay;
 *   3. a save needs the folder's claim;
 *   4. an author re-bakes their own font over itself;
 *   5. the shared library: across projects, and still publishers only;
 *   6. an abandoned claim: its author resumes, anyone else takes it after 15 min;
 *   7. a claim is not a font: not listed, not exported;
 *   8. a refused or invalid request leaves no claim behind.
 *
 * Runs the real route handlers over an in-memory R2 with real conditional writes.
 *   pnpm --filter launcher-api check:font-claim
 */
import { mock } from 'node:test';
import { error, isHttpError } from '@sveltejs/kit';

interface Stored {
	text: string;
	etag: string;
}
interface Cond {
	ifMatch?: string;
	ifNoneMatch?: string;
}

const bucket = new Map<string, Stored>();
const signed: string[] = [];
const copies: string[] = [];
let etagSeq = 0;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
const realR2 = await import(server('r2.ts'));
const { ConflictError } = realR2;

function put(key: string, text: string, cond?: Cond): string {
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new ConflictError(key);
	if (cond?.ifMatch !== undefined && current?.etag !== cond.ifMatch) throw new ConflictError(key);
	const etag = `"e${++etagSeq}"`;
	bucket.set(key, { text, etag });
	return etag;
}

mock.module(server('r2.ts'), {
	namedExports: {
		...realR2,
		getObjectText: async (key: string) => bucket.get(key)?.text ?? null,
		getObjectTextWithEtag: async (key: string) => {
			await tick();
			const o = bucket.get(key);
			return o ? { text: o.text, etag: o.etag } : null;
		},
		objectExists: async (key: string) => bucket.has(key),
		putObjectText: async (key: string, text: string, _type?: string, cond?: Cond) => {
			await tick();
			return put(key, text, cond);
		},
		deleteObject: async (key: string) => void bucket.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((k) => bucket.delete(k)),
		listAllKeys: async (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)),
		copyObject: async (from: string, to: string) => {
			const o = bucket.get(from);
			if (!o) return false;
			put(to, o.text);
			copies.push(`${from} -> ${to}`);
			return true;
		},
		presignPut: async (key: string) => {
			signed.push(key);
			return `https://r2.test/${key}`;
		},
	},
});

const CLIENT = 'acme';
interface Author {
	id: string;
	email: string;
	name: string;
	role: string;
	project: string;
}
mock.module(server('toolScope.ts'), {
	namedExports: {
		gate: async (locals: { user: Author }) => ({
			clientKey: CLIENT,
			projectKey: locals.user.project,
			prefixes: [`${CLIENT}/${locals.user.project}/`, '_shared/fonts/'],
		}),
		assertAllowed: (key: string, prefixes: string[]) => {
			if (!prefixes.some((p) => key.startsWith(p))) throw error(403, 'forbidden');
		},
	},
});
mock.module(server('roleToolAccess.ts'), { namedExports: { getRoleOverrides: async () => ({}) } });
mock.module(server('userToolAccess.ts'), { namedExports: { getToolOverrides: async () => ({}) } });

const routes = '../src/routes/api/fonts';
const uploadUrls = await import(`${routes}/upload-urls/+server.ts`);
const save = await import(`${routes}/save/+server.ts`);
const { resolveEditorFonts } = await import('../src/lib/server/fonts.ts');
const { exportEditorFonts } = await import('../src/lib/server/fontExport.ts');

let checks = 0;
let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
	checks++;
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) return;
	failures++;
	console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
}

interface Answer {
	status: number;
	error?: string;
	message?: string;
	uploads?: { name: string; key: string }[];
	font?: { id: string; name: string };
}
type Handler = (event: never) => Promise<Response>;
async function call(handler: Handler, user: Author, body: unknown): Promise<Answer> {
	const request = new Request('http://launcher.test/', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	});
	try {
		const res = await handler({ request, locals: { user }, cookies: {} } as never);
		return { status: res.status, ...((await res.json()) as object) };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status, message: e.body.message };
		throw e;
	}
}

const author = (id: string, project: string, role = 'artist'): Author => ({
	id,
	email: `${id}@studio.test`,
	name: id,
	role,
	project,
});
const ana = author('ana', 'p1');
const ben = author('ben', 'p1');
const OWN = `${CLIENT}/p1/fonts`;
const LIB = '_shared/fonts';
const claimKey = (root: string, folder: string): string => `${root}/_claims/${folder}.json`;

const filesOf = (folder: string) => [
	{ name: `${folder}.xml`, contentType: 'application/xml' },
	{ name: `${folder}.png`, contentType: 'image/png' },
];
const askUrls = (user: Author, folder: string, extra: object = {}): Promise<Answer> =>
	call(uploadUrls.POST, user, { folder, files: filesOf(folder), ...extra });
/** What the browser does with its URLs: PUT the descriptor and the page, marked with who wrote them. */
function upload(answer: Answer, by: string, face: string): void {
	for (const u of answer.uploads ?? []) {
		put(
			u.key,
			u.name.endsWith('.xml')
				? `<font by="${by}"><info face="${face}"/><page file="${u.name.replace(/\.xml$/, '.png')}"/></font>`
				: `png by ${by}`,
		);
	}
}
const saveFont = (user: Author, folder: string, extra: object = {}): Promise<Answer> =>
	call(save.POST, user, {
		folder,
		kind: 'bitmap',
		descriptorFile: `${folder}.xml`,
		descriptorFormat: 'xml',
		...extra,
	});
const catalogIds = (root: string): string[] =>
	(
		JSON.parse(bucket.get(`${root}/fonts.json`)?.text ?? '{"fonts":[]}') as {
			fonts: { id: string }[];
		}
	).fonts.map((f) => f.id);
const signedFor = (prefix: string): number => signed.filter((k) => k.startsWith(prefix)).length;

console.log('1. two authors, one new name');
const anaGold = await askUrls(ana, 'Gold');
check('the first author gets upload URLs', [anaGold.status, anaGold.uploads?.length], [200, 2]);
const benGold = await askUrls(ben, 'Gold');
check(
	'the second is refused with a named 409 and no URL',
	[benGold.status, benGold.error, benGold.uploads],
	[409, 'claimed', undefined],
);
check('… told who holds it', benGold.message?.startsWith('ana is saving a font'), true);
check('… and nothing more was signed', signedFor(`${OWN}/Gold/`), 2);

const race = await Promise.all([askUrls(ana, 'Race'), askUrls(ben, 'Race')]);
check('asked at the same instant, exactly one wins', race.map((r) => r.status).sort(), [200, 409]);
check('… and only the winner was signed for', signedFor(`${OWN}/Race/`), 2);

upload(anaGold, 'ana', 'Gold');
const anaSaved = await saveFont(ana, 'Gold');
check('the claim holder saves', [anaSaved.status, anaSaved.font?.id], [200, 'Gold']);
check('the save releases the claim', bucket.has(claimKey(OWN, 'Gold')), false);

console.log('2. a name the catalog lists');
const signedBefore = signed.length;
const benLate = await askUrls(ben, 'Gold');
check(
	'is refused before anything is signed',
	[benLate.status, benLate.error, signed.length - signedBefore],
	[409, 'exists', 0],
);
check(
	'… with the tool’s "already exists" sentence',
	benLate.message,
	'A font with id "Gold" already exists. Pick a different folder/id, or confirm overwrite.',
);
check(
	'the first author’s files are still theirs',
	[
		bucket.get(`${OWN}/Gold/Gold.xml`)?.text.includes('by="ana"'),
		bucket.get(`${OWN}/Gold/Gold.png`)?.text,
	],
	[true, 'png by ana'],
);
check('the refusal leaves no claim', bucket.has(claimKey(OWN, 'Gold')), false);

console.log('3. a save needs the claim');
put(`${OWN}/Sneak/Sneak.xml`, '<font><info face="Sneak"/><page file="Sneak.png"/></font>');
put(`${OWN}/Sneak/Sneak.png`, 'png');
const unclaimed = await saveFont(ben, 'Sneak');
check('a save with no claim is refused', [unclaimed.status, unclaimed.error], [409, 'claim-lost']);
check('… and the catalog does not list it', catalogIds(OWN).includes('Sneak'), false);
const anaHeld = await askUrls(ana, 'Held');
upload(anaHeld, 'ana', 'Held');
const benHeld = await saveFont(ben, 'Held');
check(
	'a save under another author’s claim is refused',
	[benHeld.status, benHeld.error],
	[409, 'claimed'],
);
check('… and the catalog does not list it', catalogIds(OWN).includes('Held'), false);

console.log('4. an author re-bakes their own font');
const rebake = await askUrls(ana, 'Gold', { overwrite: true });
check('overwrite gets upload URLs', [rebake.status, rebake.uploads?.length], [200, 2]);
const benMeanwhile = await askUrls(ben, 'Gold', { overwrite: true });
check(
	'a second overwrite of the same font waits its turn',
	[benMeanwhile.status, benMeanwhile.error],
	[409, 'claimed'],
);
upload(rebake, 'ana', 'Gold Two');
const rebaked = await saveFont(ana, 'Gold', { overwrite: true });
check('the re-bake saves', [rebaked.status, rebaked.font?.name], [200, 'Gold Two']);
check('one entry, not two', catalogIds(OWN).filter((id) => id === 'Gold').length, 1);
const noFlag = await askUrls(ana, 'Gold');
check(
	'without overwrite even its author is refused',
	[noFlag.status, noFlag.error],
	[409, 'exists'],
);

console.log('5. the shared library');
const admin1 = author('ada', 'p1', 'admin');
const admin2 = author('bob', 'p2', 'admin');
const shared = await Promise.all([
	askUrls(admin1, 'Lib', { target: 'shared' }),
	askUrls(admin2, 'Lib', { target: 'shared' }),
]);
check(
	'two projects, one library name: exactly one wins',
	shared.map((r) => r.status).sort(),
	[200, 409],
);
check('… and only the winner was signed for', signedFor(`${LIB}/Lib/`), 2);
const winner = shared[0].status === 200 ? admin1 : admin2;
const loser = winner === admin1 ? admin2 : admin1;
upload(
	shared.find((r) => r.status === 200)!,
	winner.id,
	'Lib',
);
const sharedSaved = await saveFont(winner, 'Lib', { target: 'shared' });
check('the winner saves into the library', sharedSaved.status, 200);
const sharedLate = await askUrls(loser, 'Lib', { target: 'shared' });
check(
	'the other project is then told it exists',
	[sharedLate.status, sharedLate.error],
	[409, 'exists'],
);
check(
	'the library files are the winner’s',
	bucket.get(`${LIB}/Lib/Lib.png`)?.text,
	`png by ${winner.id}`,
);
const notPublisher = await askUrls(ana, 'Mine', { target: 'shared' });
check('a non-publisher is still refused 403', notPublisher.status, 403);
check('… and holds no claim', bucket.has(claimKey(LIB, 'Mine')), false);

console.log('6. an abandoned claim');
const realNow = Date.now;
const t0 = realNow();
let clock = t0;
Date.now = () => clock;
const anaOld = await askUrls(ana, 'Old');
check('claimed', anaOld.status, 200);
clock = t0 + 14 * 60_000;
check('after 14 min another author still waits', (await askUrls(ben, 'Old')).status, 409);
check('… and its author resumes', (await askUrls(ana, 'Old')).status, 200);
clock = t0 + 14 * 60_000 + 15 * 60_000 - 1;
check('resuming renews the hold', (await askUrls(ben, 'Old')).status, 409);
clock = t0 + 14 * 60_000 + 15 * 60_000;
const benOld = await askUrls(ben, 'Old');
check('15 min idle: another author takes it over', benOld.status, 200);
upload(anaOld, 'ana', 'Old');
const anaTooLate = await saveFont(ana, 'Old');
check('the old holder’s save is refused', [anaTooLate.status, anaTooLate.error], [409, 'claimed']);
check('… and so is its next upload', (await askUrls(ana, 'Old')).status, 409);
upload(benOld, 'ben', 'Old');
check('the new holder saves', (await saveFont(ben, 'Old')).status, 200);
put(claimKey(OWN, 'Junk'), 'not json');
check('an unreadable claim does not hold the name', (await askUrls(ben, 'Junk')).status, 200);
Date.now = realNow;

console.log('7. a claim is not a font');
check(
	'claims are live for this part',
	bucket.has(claimKey(OWN, 'Held')) && bucket.has(claimKey(OWN, 'Race')),
	true,
);
put(claimKey(LIB, 'Pending'), JSON.stringify({ by: 'ada', name: 'ada', at: Date.now() }));
const listed = ((await resolveEditorFonts(CLIENT, 'p1')) ?? []).map((f) => f.id).sort();
check('the editor lists only saved fonts', listed, ['Gold', 'Lib', 'Old']);
const index = await exportEditorFonts(CLIENT, 'p1');
check('the export ships only saved fonts', index.catalog.fonts.map((f) => f.id).sort(), [
	'Gold',
	'Lib',
	'Old',
]);
check(
	'… and copies no claim',
	copies.filter((c) => c.includes('_claims')),
	[],
);
check(
	'… and nothing of a claimed, unsaved folder',
	copies.filter((c) => /\/(Held|Race|Junk|Pending)\//.test(c)),
	[],
);

console.log('8. an invalid request leaves no claim');
const badName = await call(uploadUrls.POST, ana, {
	folder: 'Fresh',
	files: [{ name: '../x.png', contentType: 'image/png' }],
});
check('a bad file name is a 400', badName.status, 400);
check('… with no claim taken', bucket.has(claimKey(OWN, 'Fresh')), false);
const badFolder = await askUrls(ana, '_claims');
check('`_claims` is not a font folder', badFolder.status, 400);

console.log(
	failures === 0
		? `\nfont claim: OK (${checks} checks)`
		: `\nfont claim: ${failures} of ${checks} FAILED`,
);
if (failures > 0) process.exit(1);
