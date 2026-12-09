/**
 * Contract check for the R&D fleet's status reads (`$lib/server/runpod.ts`):
 *   pnpm --filter launcher-api check:runpod-status
 *
 * Every pod on /comfyui and in the admin fleet editor once read a bare "unknown" at the same time,
 * with nothing anywhere saying why. Pinned over the REAL module (RunPod's API, settings and env
 * replaced, a controllable clock):
 *  1. a healthy fleet is read with ONE status call per poll, whatever its size, and maps
 *     RUNNING+runtime → running, RUNNING without one → starting, anything else → stopped;
 *  2. a fleet entry RunPod no longer has reads "not-found" — confirmed with one direct read, then
 *     not asked again for a minute (status and specs alike);
 *  3. a 429 holds EVERY call for Retry-After: the next poll sends nothing at all, and each pod says
 *     "rate-limited" — the fan-out that kept a rate limit from clearing;
 *  4. a refused key (HTTP 401, or no account behind it) reads "auth" on every pod and is held;
 *  5. a GraphQL "Unauthorized" on ONE pod's read is that pod gone, never the key: the rest of the
 *     fleet still reads and nothing is held;
 *  6. no key reads "no-key" and sends nothing; HTTP 5xx reads "api-error", a network failure
 *     "unreachable", and neither holds calls;
 *  6b. a temporary failure clears itself: the first poll after RunPod answers again reads every pod
 *     as it is (a refused key once its minute is over), a card keeps its hardware line through the
 *     outage, and a pod RunPod lists again is read at once;
 *  7. a refused SHAPE (renamed field) falls back to the minimal selection; refused everywhere it
 *     reads "schema";
 *  8. a Start drops the cached read, so the next poll asks RunPod again;
 *  9. `fleetPayload` carries the reason, and every reason has a chip label;
 * 10. while the stock table fails, the per-card fallback is cached rather than asked per pod.
 */
import assert from 'node:assert/strict';
import { mock } from 'node:test';

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;

const ENV = {
	RUNPOD_API_KEY: 'rp-key',
	RUNPOD_POD_ID: '',
	COMFY_RND_URL: '',
	RUNPOD_DATA_CENTER_ID: 'EU-RO-1',
};
let fleet: { id: string; label: string }[] = [];
mock.module(server('env.ts'), { namedExports: { ENV } });
mock.module(server('appSettings.ts'), {
	namedExports: {
		getRunpodPods: async () => fleet,
		getRunpodIdleConfig: async () => ({ enabled: false, minutes: 20 }),
	},
});
mock.module(server('runpodActivity.ts'), { namedExports: { leaseMinutesLeft: () => 0 } });

let clock = Date.parse('2026-12-04T09:00:00Z');
Date.now = () => clock;
const advance = (ms: number): void => {
	clock += ms;
};

type Reply = { status?: number; headers?: Record<string, string>; body?: unknown } | 'network';
type Handler = (query: string) => Reply;
let handler: Handler = () => ({ status: 500 });
let calls: string[] = [];

const kindOf = (query: string): string =>
	query.includes('myself { pods')
		? 'list'
		: query.includes('podResume')
			? 'resume'
			: query.includes('pod(input') && query.includes('desiredStatus')
				? 'pod'
				: query.includes('pod(input')
					? 'specs'
					: query.includes('lowestPrice')
						? 'coarse'
						: query.includes('gpuTypes')
							? 'gpuTypes'
							: query.includes('ataCenters') || query.includes('datacenters')
								? 'stock'
								: 'other';

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (!url.startsWith('https://api.runpod.io/graphql')) return new Response('', { status: 404 });
	const query = (JSON.parse(String(init?.body)) as { query: string }).query;
	calls.push(kindOf(query));
	const reply = handler(query);
	if (reply === 'network') throw new TypeError('fetch failed');
	return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), {
		status: reply.status ?? 200,
		headers: { 'content-type': 'application/json', ...(reply.headers ?? {}) },
	});
}) as typeof fetch;

const { probeFleet, podProbe, podResume, fleetPayload } = await import(server('runpod.ts'));
const { RUNPOD_FAILURE_LABELS } = await import(
	new URL('../src/lib/comfyui/podStatusReason.ts', import.meta.url).href
);

type Probed = { id: string; status: string; directUrl?: string; statusReason?: { code: string } };
const statusOf = (pods: Probed[]): Record<string, string> =>
	Object.fromEntries(
		pods.map((p) => [p.id, p.statusReason ? `unknown:${p.statusReason.code}` : p.status]),
	);
const count = (kind: string): number => calls.filter((c) => c === kind).length;

const POD_SPECS = {
	costPerHr: 0.72,
	gpuCount: 1,
	vcpuCount: 12,
	memoryInGb: 62,
	imageName: 'ghcr.io/invisible-wall-sl/atlas-comfy-pod:abc',
	machine: {
		gpuDisplayName: 'RTX PRO 4500',
		gpuTypeId: 'NVIDIA RTX PRO 4500 Blackwell',
		cpuTypeId: 'AMD EPYC',
		dataCenterId: 'EU-RO-1',
	},
};
const ACCOUNT = [
	{
		id: 'run1',
		desiredStatus: 'RUNNING',
		runtime: {
			uptimeInSeconds: 30,
			ports: [
				{ ip: '1.2.3.4', isIpPublic: true, privatePort: 8188, publicPort: 40100, type: 'tcp' },
			],
		},
	},
	{ id: 'boot1', desiredStatus: 'RUNNING', runtime: null },
	...Array.from({ length: 10 }, (_, i) => ({
		id: `stop${i}`,
		desiredStatus: 'EXITED',
		runtime: null,
	})),
];
const FLEET = [
	...ACCOUNT.map((p) => ({ id: p.id, label: p.id })),
	{ id: 'gone1', label: 'MI300X' },
];

/** A healthy RunPod: the account's pods, specs for every pod it has, `gone1` unknown to it. */
const healthy: Handler = (query) => {
	const kind = kindOf(query);
	if (kind === 'list') {
		// RunPod answers what was selected: the minimal tier carries no ports.
		const pods = query.includes('ports')
			? ACCOUNT
			: ACCOUNT.map((p) => ({
					...p,
					runtime: p.runtime && { uptimeInSeconds: p.runtime.uptimeInSeconds },
				}));
		return { body: { data: { myself: { pods } } } };
	}
	if (kind === 'pod' || kind === 'specs') {
		const id = /podId:"([^"]+)"/.exec(query)?.[1] ?? '';
		const pod = ACCOUNT.find((p) => p.id === id);
		if (!pod) return { body: { errors: [{ message: 'pod not found' }], data: { pod: null } } };
		return { body: { data: { pod: kind === 'pod' ? pod : POD_SPECS } } };
	}
	if (kind === 'gpuTypes') {
		return {
			body: {
				data: {
					gpuTypes: [
						{ id: 'NVIDIA RTX PRO 4500 Blackwell', displayName: 'RTX PRO 4500', memoryInGb: 32 },
					],
				},
			},
		};
	}
	if (kind === 'stock') {
		return {
			body: {
				data: {
					dataCenters: [
						{
							id: 'EU-RO-1',
							gpuAvailability: [
								{ gpuTypeId: 'NVIDIA RTX PRO 4500 Blackwell', available: true, stockStatus: 'Low' },
							],
						},
					],
				},
			},
		};
	}
	if (kind === 'resume')
		return { body: { data: { podResume: { id: 'stop0', desiredStatus: 'RUNNING' } } } };
	return { status: 500 };
};

const poll = async (): Promise<Probed[]> => (await probeFleet()) as Probed[];
const fresh = (): void => {
	advance(60 * 60_000);
	calls = [];
};

// 1. Healthy: one status call for the whole fleet; the states map as RunPod reports them.
fleet = FLEET;
handler = healthy;
let pods = await poll();
assert.equal(count('list'), 1, 'a whole fleet is read with ONE list call');
const states = statusOf(pods);
assert.equal(states.run1, 'running');
assert.equal(states.boot1, 'starting');
assert.equal(states.stop3, 'stopped');
assert.equal(pods.find((p) => p.id === 'run1')?.directUrl, 'http://1.2.3.4:40100');
// 2. The entry RunPod lost: one direct read confirms it, then it is remembered.
assert.equal(states.gone1, 'unknown:not-found');
assert.equal(count('pod'), 1, 'only the entry missing from the list is read directly');
const firstSpecsForGone = calls.filter((c) => c === 'specs').length;
assert.ok(
	firstSpecsForGone <= FLEET.length,
	'one spec read per pod at most, no tier walk on a missing pod',
);

advance(5000);
calls = [];
pods = await poll();
assert.deepEqual(
	calls.filter((c) => c !== 'stock'),
	['list'],
	`a steady poll costs one call, not ${calls.length}: ${calls.join(',')}`,
);
assert.equal(statusOf(pods).gone1, 'unknown:not-found', 'still not found, from memory');

// 3. 429: every pod says so, and the next poll sends nothing at all.
advance(5000);
calls = [];
handler = (query) =>
	kindOf(query) === 'list' ? { status: 429, headers: { 'retry-after': '20' } } : healthy(query);
pods = await poll();
assert.ok(
	pods.every((p) => p.statusReason?.code === 'rate-limited'),
	'every pod reads rate-limited',
);
assert.equal(count('list'), 1);
advance(5000);
calls = [];
pods = await poll();
assert.deepEqual(calls, [], `a held poll sends nothing to RunPod, sent: ${calls.join(',')}`);
assert.ok(pods.every((p) => p.statusReason?.code === 'rate-limited'));
handler = healthy;
advance(16_000);
calls = [];
pods = await poll();
assert.equal(count('list'), 1, 'asked again once Retry-After has passed');
assert.equal(statusOf(pods).stop3, 'stopped');

// 4. A refused key — HTTP 401 — and no account behind the key.
fresh();
handler = () => ({ status: 401, body: { error: {} } });
pods = await poll();
assert.ok(
	pods.every((p) => p.statusReason?.code === 'auth'),
	'every pod reads auth on 401',
);
advance(5000);
calls = [];
await poll();
assert.deepEqual(calls, [], 'a refused key is held, not retried every poll');
fresh();
handler = (query) =>
	kindOf(query) === 'list' ? { body: { data: { myself: null } } } : healthy(query);
pods = await poll();
assert.ok(
	pods.every((p) => p.statusReason?.code === 'auth'),
	'no account behind the key reads auth',
);

// 5. "Unauthorized" on ONE pod's read is that pod, not the key.
fresh();
handler = (query) =>
	kindOf(query) === 'pod'
		? {
				body: {
					errors: [{ message: 'Unauthorized', extensions: { code: 'UNAUTHORIZED' } }],
					data: { pod: null },
				},
			}
		: healthy(query);
pods = await poll();
assert.equal(statusOf(pods).gone1, 'unknown:not-found');
assert.equal(statusOf(pods).stop3, 'stopped', 'the rest of the fleet still reads');
advance(5000);
calls = [];
await poll();
assert.equal(count('list'), 1, 'nothing is held after a per-pod Unauthorized');

// 6. No key, a 5xx, a network failure.
fresh();
ENV.RUNPOD_API_KEY = '';
pods = (await Promise.all(FLEET.map(async (p) => ({ id: p.id, ...(await podProbe(p.id)) })))).map(
	(p) => ({ id: p.id, status: p.status, statusReason: p.reason }),
);
assert.ok(pods.every((p) => p.statusReason?.code === 'no-key'));
assert.deepEqual(calls, [], 'no key, no calls');
ENV.RUNPOD_API_KEY = 'rp-key';
fresh();
handler = (query) => (kindOf(query) === 'list' ? { status: 502 } : healthy(query));
pods = await poll();
assert.ok(pods.every((p) => p.statusReason?.code === 'api-error'));
advance(5000);
calls = [];
await poll();
assert.equal(count('list'), 1, 'a 5xx is not held');
fresh();
handler = (query) => (kindOf(query) === 'list' ? 'network' : healthy(query));
pods = await poll();
assert.ok(pods.every((p) => p.statusReason?.code === 'unreachable'));

// 6b. A temporary failure clears itself: the first poll after RunPod answers again reads every pod
// as it is, with no reason left on any — a 5xx or a dropped connection at once, a refused key once
// its hold is over — and the hardware line a card had is kept through the outage.
const recovered = (got: Probed[]): boolean =>
	statusOf(got).run1 === 'running' &&
	statusOf(got).stop3 === 'stopped' &&
	got.filter((p) => p.statusReason).every((p) => p.id === 'gone1');
for (const [what, failing] of [
	['a 5xx', { status: 502 }],
	['a dropped connection', 'network'],
] as const) {
	fresh();
	handler = healthy;
	await poll();
	// Past the specs' own refresh, so the outage takes every read RunPod is asked, specs too.
	advance(11 * 60_000);
	handler = () => failing;
	const during = (await probeFleet()) as (Probed & { specs?: { gpu?: string } })[];
	assert.ok(
		during.every((p) => p.statusReason) && during.find((p) => p.id === 'stop3')?.specs?.gpu,
		`${what}: every pod says why, and keeps its hardware line`,
	);
	handler = healthy;
	advance(5000);
	assert.ok(recovered(await poll()), `${what}: the next poll after RunPod answers reads every pod`);
}
fresh();
handler = () => ({ status: 401, body: { error: {} } });
await poll();
handler = healthy;
advance(30_000);
assert.ok(
	(await poll()).every((p) => p.statusReason?.code === 'auth'),
	'a refused key is held for its minute',
);
advance(31_000);
assert.ok(recovered(await poll()), 'a key that works again reads every pod once the hold is over');
fresh();
handler = (query) =>
	kindOf(query) === 'list'
		? {
				body: {
					data: { myself: { pods: [...ACCOUNT, { id: 'gone1', desiredStatus: 'EXITED' }] } },
				},
			}
		: healthy(query);
await poll();
assert.equal(
	statusOf(await poll()).gone1,
	'stopped',
	'a pod RunPod lists again is read at once, not after its "not found" minute',
);

// 7. A refused shape: ports dropped → the minimal selection still reads; refused everywhere → schema.
const refused = {
	body: {
		errors: [
			{
				message: 'Cannot query field "ports" on type "PodRuntime".',
				extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
			},
		],
	},
};
fresh();
handler = (query) =>
	kindOf(query) === 'list' && query.includes('ports') ? refused : healthy(query);
pods = await poll();
assert.equal(statusOf(pods).run1, 'running', 'falls back to the minimal selection');
assert.equal(pods.find((p) => p.id === 'run1')?.directUrl, undefined);
fresh();
handler = (query) =>
	kindOf(query) === 'list' || kindOf(query) === 'pod' ? refused : healthy(query);
pods = await poll();
assert.equal(statusOf(pods).stop3, 'unknown:schema', 'a shape refused everywhere reads schema');

// 8. Start drops the cached read.
fresh();
handler = healthy;
await poll();
calls = [];
assert.deepEqual(await podResume('stop0'), { ok: true });
await podProbe('stop0');
assert.equal(count('list'), 1, 'the read after a Start is fresh, not the cached one');

// 9. The payload carries the reason, and every reason has a label.
fresh();
const payload = (await fleetPayload()) as { pods: Probed[] };
const gone = payload.pods.find((p) => p.id === 'gone1');
assert.equal(gone?.statusReason?.code, 'not-found', 'fleetPayload carries statusReason');
for (const code of [
	'no-key',
	'auth',
	'rate-limited',
	'api-error',
	'unreachable',
	'schema',
	'not-found',
]) {
	assert.ok(code in RUNPOD_FAILURE_LABELS, `"${code}" has a chip label`);
}

// 10. With the stock table failing, the per-card fallback is cached, not asked per pod per poll.
fresh();
handler = (query) =>
	kindOf(query) === 'stock'
		? { body: { data: { dataCenters: [] } } }
		: kindOf(query) === 'coarse'
			? {
					body: {
						data: {
							gpuTypes: [
								{ id: 'NVIDIA RTX PRO 4500 Blackwell', lowestPrice: { stockStatus: 'None' } },
							],
						},
					},
				}
			: healthy(query);
await poll();
assert.ok(count('coarse') >= 1, 'the fallback is used while the table fails');
advance(5000);
calls = [];
await poll();
assert.equal(
	count('coarse'),
	0,
	`the fallback is cached, asked ${count('coarse')} times on the next poll`,
);

console.log('check:runpod-status — 11 scenarios passed');
