/**
 * Contract check for the `/comfyui` panel's **Update to `<sha>`** (`$lib/server/podImage.ts`):
 *   pnpm --filter launcher-api check:pod-image
 *
 * RunPod retired REST v1 on 2026-11-15 and `rest.runpod.io` stopped resolving, so every Update
 * answered a bare "fetch failed" — Node's word for any failure below HTTP, with the reason kept
 * in `cause`. Over the REAL module, with `fetch` recorded:
 *  1. a move reads, patches, reads back — all three on `https://api.runpod.io/v2/pods/<id>`,
 *     the PATCH carrying ONLY `{ image }` (v2's name for v1's `imageName`), with the key as a
 *     bearer; the v2 pod's `image`, `ports` and network mount come back as before/after;
 *  2. a read that fails never becomes a write, and a network failure names its cause;
 *  3. a pod already on the image is not patched; a refused PATCH reports RunPod's problem detail.
 * Replaced: `env.ts` (a fixed key), `github.ts` (unused here) and `runpod.ts` (a recorder for
 * `notePodImage`).
 */
import { mock } from 'node:test';

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;

mock.module(server('env.ts'), {
	namedExports: { ENV: { RUNPOD_API_KEY: 'rp-key', GITHUB_ENGINE_REPO: 'o/r' } },
});
mock.module(server('github.ts'), {
	namedExports: {
		githubConfigured: () => false,
		githubError: async () => 'unused',
		githubFetch: async () => 'unused',
	},
});
const noted: [string, string][] = [];
mock.module(server('runpod.ts'), {
	namedExports: {
		notePodImage: (podId: string, image: string) => {
			noted.push([podId, image]);
		},
	},
});

const { podImageState, setPodImage, imageForSha } = await import('../src/lib/server/podImage.ts');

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

interface Call {
	method: string;
	url: string;
	auth: string | null;
	body: unknown;
}
type Reply = Response | Error;
let calls: Call[] = [];
let replies: Reply[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
	const headers = new Headers(init?.headers);
	calls.push({
		method: init?.method ?? 'GET',
		url: String(input),
		auth: headers.get('authorization'),
		body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
	});
	const next = replies.shift();
	if (!next) throw new Error('no reply scripted');
	if (next instanceof Error) throw next;
	return next;
}) as typeof fetch;

function script(...r: Reply[]): void {
	calls = [];
	replies = r;
	noted.length = 0;
}
const ok = (body: unknown): Response =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'content-type': 'application/json' },
	});
const v2Pod = (image: string) => ({
	id: 'pod1',
	image,
	ports: ['8189/http', '8188/tcp'],
	mounts: { network: [{ volumeId: 'wvi855bwh8', path: '/workspace' }] },
	status: 'EXITED',
});
/** What undici throws when the host does not resolve. */
const dnsFailure = (): Error =>
	new TypeError('fetch failed', {
		cause: Object.assign(new Error('getaddrinfo ENOTFOUND api.runpod.io'), { code: 'ENOTFOUND' }),
	});

const URL_V2 = 'https://api.runpod.io/v2/pods/pod1';
const OLD = imageForSha('964abf3e6a6dcb7394cf0c084ba1ff1428ea0312'); // pragma: allowlist secret
const NEW = imageForSha('acd119f034074f0d00ea62aef3e7b7899de3670a'); // pragma: allowlist secret
const STATE = (image: string) => ({
	imageName: image,
	ports: ['8189/http', '8188/tcp'],
	volumeMountPath: '/workspace',
	networkVolumeId: 'wvi855bwh8',
});

// 1. A move: read, patch only `image`, read back — on v2, with the key as a bearer.
script(ok(v2Pod(OLD)), ok(v2Pod(NEW)), ok(v2Pod(NEW)));
const moved = await setPodImage('pod1', NEW);
check(
	'read → patch → read, all on api.runpod.io/v2',
	calls.map((c) => `${c.method} ${c.url}`),
	[`GET ${URL_V2}`, `PATCH ${URL_V2}`, `GET ${URL_V2}`],
);
check('the PATCH carries only the v2 `image` field', calls[1]?.body, { image: NEW });
check(
	'every call sends the key as a bearer',
	[...new Set(calls.map((c) => c.auth))],
	['Bearer rp-key'],
);
check('before/after read off the v2 pod', moved, {
	ok: true,
	before: STATE(OLD),
	after: STATE(NEW),
});
check('the fleet cache learns the new image', noted, [['pod1', NEW]]);

// 2. A read that fails never becomes a write, and says why.
script(dnsFailure());
const unreachable = await setPodImage('pod1', NEW);
check('a failed read sends no PATCH', calls.length, 1);
check('a network failure names its cause', unreachable, {
	ok: false,
	error: 'fetch failed (ENOTFOUND getaddrinfo ENOTFOUND api.runpod.io)',
});
script(dnsFailure());
check('the inspect read names the cause too', await podImageState('pod1'), {
	error: 'fetch failed (ENOTFOUND getaddrinfo ENOTFOUND api.runpod.io)',
});

// 3. Nothing to do; and RunPod refusing the PATCH.
script(ok(v2Pod(NEW)));
const same = await setPodImage('pod1', NEW);
check('a pod already on the image is not patched', [calls.length, same.ok], [1, true]);

script(
	ok(v2Pod(OLD)),
	new Response(JSON.stringify({ title: 'Forbidden', status: 403, detail: 'missing pods:write' }), {
		status: 403,
		headers: { 'content-type': 'application/problem+json' },
	}),
);
const refused = await setPodImage('pod1', NEW);
check('a refused PATCH reports RunPod’s problem detail', refused, {
	ok: false,
	before: STATE(OLD),
	error: 'RunPod 403: missing pods:write',
});
check('a refused PATCH is not read back or cached', [calls.length, noted.length], [2, 0]);

if (failures) {
	console.error(`\ncheck:pod-image — ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`check:pod-image — all ${checks} checks pass`);
