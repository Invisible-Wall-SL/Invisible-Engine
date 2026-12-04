/**
 * Contract check for the fleet's **Migrate** and **Re-link** (admin → "ComfyUI R&D pod fleet"):
 *   pnpm --filter launcher-api check:pod-migrate
 *
 * A stopped RunPod pod does not reserve its GPU, and a migrate always makes a NEW pod id, which
 * the fleet (keyed by id) then lost. Pinned, without RunPod:
 *  1. `podConfigFrom` keeps image, GPU type, volume, mount, ports, env, disk and data centre;
 *     refuses with no image / GPU type; drops RunPod's own `RUNPOD_*` env; reads every env shape;
 *  2. `createPodMutation` asks for Secure Cloud, a public IP, the volume and the data centre;
 *  3. `swapFleetId` keeps label and position, refuses a missing old id or a duplicate new one;
 *  4. `relinkCandidates` never offers a fleet pod or one on another volume; same name first;
 *  5. over the REAL `podMigrate.ts` (RunPod, settings and env replaced): a running pod or one
 *     outside the fleet is refused before any write; the old pod is terminated only AFTER the
 *     fleet was saved with the new id, never when that save fails; a no-capacity create changes
 *     nothing; env values never reach the message; Re-link creates and deletes no pod.
 */
import { mock } from 'node:test';

const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;

let stored: string | undefined;
let casFails = 0;
const events: string[] = [];
mock.module(server('appSettings.ts'), {
	namedExports: {
		RUNPOD_PODS_KEY: 'runpodPods',
		getAppSetting: async () => stored,
		compareAndSetAppSetting: async (_k: string, expected: string | undefined, value: string) => {
			if (casFails > 0) {
				casFails--;
				return false;
			}
			if (expected !== stored) return false;
			stored = value;
			events.push(`save ${value}`);
			return true;
		},
		getRunpodPods: async () =>
			(JSON.parse(stored ?? '[]') as { id: string; label: string }[]).map((p) => ({
				id: p.id,
				label: p.label,
			})),
	},
});
mock.module(server('env.ts'), {
	namedExports: {
		ENV: {
			RUNPOD_API_KEY: 'rp-key',
			RUNPOD_POD_ID: '',
			RUNPOD_VOLUME_ID: 'wvi855bwh8',
			RUNPOD_VOLUME_DATA_CENTER: 'EU-RO-1',
			RUNPOD_REGISTRY_AUTH_ID: '',
		},
	},
});
mock.module(server('podImage.ts'), {
	namedExports: {
		podImageState: async () => ({
			state: { networkVolumeId: 'wvi855bwh8', volumeMountPath: '/workspace' },
		}),
	},
});
let status = 'stopped';
let gqlReplies: Record<string, unknown> = {};
mock.module(server('runpod.ts'), {
	namedExports: {
		podProbe: async () => ({ status }),
		podSpecs: async () => ({ gpuTypeId: 'NVIDIA GeForce RTX 4090' }),
		gql: async (query: string) => {
			const kind = query.includes('podFindAndDeployOnDemand')
				? 'create'
				: query.includes('podTerminate')
					? 'terminate'
					: query.includes('myself')
						? 'list'
						: 'read';
			events.push(kind);
			if (kind === 'create') lastCreate = query;
			const reply = gqlReplies[kind];
			return reply === undefined ? null : reply;
		},
	},
});
mock.module(server('runpodActivity.ts'), {
	namedExports: { markActivity: () => events.push('activity') },
});
let lastCreate = '';

const plan = await import('../src/lib/server/podMigratePlan.ts');
const { migrateFleetPod, relinkFleetPod, relinkOptions } =
	await import('../src/lib/server/podMigrate.ts');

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

const FALLBACKS = { label: 'RTX 4090', volumeId: 'wvi855bwh8', volumeDataCenterId: 'EU-RO-1' };
const GQL_POD = {
	name: 'Invisible 4090',
	imageName: 'ghcr.io/invisible-wall-sl/atlas-comfy-pod:abc',
	gpuCount: 1,
	containerDiskInGb: 50,
	volumeMountPath: '/workspace',
	ports: '8189/http,8188/tcp',
	env: ['HF_TOKEN=s3cr3t-value', 'RUNPOD_POD_ID=old1', 'A=b=c'],
	containerRegistryAuthId: 'cred-ghcr',
	machine: { gpuTypeId: 'NVIDIA GeForce RTX 4090', dataCenterId: 'EU-RO-1' },
};

// 1. Config.
const planned = plan.podConfigFrom(GQL_POD, { networkVolumeId: 'wvi855bwh8' }, FALLBACKS);
check('the twin keeps the old pod’s config', planned, {
	config: {
		name: 'Invisible 4090',
		imageName: GQL_POD.imageName,
		gpuTypeId: 'NVIDIA GeForce RTX 4090',
		gpuCount: 1,
		networkVolumeId: 'wvi855bwh8',
		volumeMountPath: '/workspace',
		env: [
			{ key: 'HF_TOKEN', value: 's3cr3t-value' },
			{ key: 'A', value: 'b=c' },
		],
		ports: '8189/http,8188/tcp',
		containerDiskInGb: 50,
		dataCenterId: 'EU-RO-1',
		containerRegistryAuthId: 'cred-ghcr',
	},
});
check(
	'no image and no GPU type → refused, naming both',
	plan.podConfigFrom({ name: 'x' }, undefined, FALLBACKS),
	{ error: 'RunPod did not report its image, its GPU type, so no twin was made.' },
);
check(
	'env from {key,value} and from a map',
	[plan.envEntries([{ key: 'K', value: 1 }]), plan.envEntries({ K: 'v', RUNPOD_API_KEY: 'x' })],
	[[{ key: 'K', value: '1' }], [{ key: 'K', value: 'v' }]],
);
check(
	'ports from a v2 list, junk dropped',
	plan.portsString(['8188/TCP', 'nonsense', 8189]),
	'8188/tcp',
);
check(
	'an unknown data centre falls back to the shared volume’s',
	plan.podConfigFrom({ ...GQL_POD, machine: { gpuTypeId: 'g' } }, undefined, FALLBACKS),
	{
		config: {
			name: 'Invisible 4090',
			imageName: GQL_POD.imageName,
			gpuTypeId: 'g',
			gpuCount: 1,
			networkVolumeId: 'wvi855bwh8',
			volumeMountPath: '/workspace',
			env: [
				{ key: 'HF_TOKEN', value: 's3cr3t-value' },
				{ key: 'A', value: 'b=c' },
			],
			ports: '8189/http,8188/tcp',
			containerDiskInGb: 50,
			dataCenterId: 'EU-RO-1',
			containerRegistryAuthId: 'cred-ghcr',
		},
	},
);

// 2. The create.
if ('config' in planned) {
	const m = plan.createPodMutation(planned.config);
	check(
		'the create asks for Secure Cloud, a public IP, the volume, the data centre and the ports',
		[
			'cloudType:SECURE',
			'supportPublicIp:true',
			'networkVolumeId:"wvi855bwh8"',
			'dataCenterId:"EU-RO-1"',
			'ports:"8189/http,8188/tcp"',
			'gpuTypeId:"NVIDIA GeForce RTX 4090"',
			'env:[{key:"HF_TOKEN",value:"s3cr3t-value"},{key:"A",value:"b=c"}]',
			'containerRegistryAuthId:"cred-ghcr"',
		].map((f) => m.includes(f)),
		[true, true, true, true, true, true, true, true],
	);
	check(
		'a quote in a value cannot break out of its string',
		plan
			.createPodMutation({ ...planned.config, name: 'a"}) { id } }' })
			.includes('name:"a\\"}) { id } }"'),
		true,
	);
}
const { containerRegistryAuthId: _login, ...NO_LOGIN } = GQL_POD;
check(
	'a private GHCR image with no registry login is refused before anything is created',
	'error' in plan.podConfigFrom(NO_LOGIN, undefined, FALLBACKS),
	true,
);
check(
	'the fallback registry login is used when RunPod does not report the old pod’s',
	(() => {
		const r = plan.podConfigFrom(NO_LOGIN, undefined, { ...FALLBACKS, registryAuthId: 'cred-env' });
		return 'config' in r ? r.config.containerRegistryAuthId : r.error;
	})(),
	'cred-env',
);
check(
	'a public image needs no login',
	'config' in
		plan.podConfigFrom({ ...NO_LOGIN, imageName: 'runpod/pytorch:2.4' }, undefined, FALLBACKS),
	true,
);
check(
	'RunPod’s sold-out wording is recognised',
	[
		plan.isNoCapacity(
			'There are no longer any instances available with the requested specifications.',
		),
		plan.isNoCapacity('Invalid image'),
	],
	[true, false],
);

// 3. The fleet swap.
const FLEET = JSON.stringify([
	{ id: 'a', label: 'A' },
	{ id: 'old1', label: 'RTX 4090' },
	{ id: 'c', label: 'C' },
]);
check('the swap keeps label and position', plan.swapFleetId(FLEET, 'old1', 'new1'), {
	value: JSON.stringify([
		{ id: 'a', label: 'A' },
		{ id: 'new1', label: 'RTX 4090' },
		{ id: 'c', label: 'C' },
	]),
});
check('a missing old id is refused', plan.swapFleetId(FLEET, 'zz', 'new1'), {
	error: 'Pod zz is no longer in the fleet.',
});
check('a new id already in the fleet is refused', plan.swapFleetId(FLEET, 'old1', 'c'), {
	error: 'Pod c is already in the fleet.',
});

// 4. Re-link candidates.
check(
	'candidates: no fleet pod, no other volume; same name, then same GPU',
	plan
		.relinkCandidates(
			{ label: 'RTX 4090', name: 'Invisible 4090', gpuTypeId: 'G1', networkVolumeId: 'v1' },
			[
				{ id: 'a', name: 'Invisible 4090' },
				{ id: 'z', name: 'other', gpuTypeId: 'G1' },
				{ id: 'y', name: 'unrelated' },
				{ id: 'm', name: 'Invisible 4090', networkVolumeId: 'v2' },
				{ id: 'n', name: 'invisible 4090', networkVolumeId: 'v1' },
			],
			['a'],
		)
		.map((c) => `${c.id}:${c.match}`),
	['n:name', 'z:gpu', 'y:none'],
);

// 5. The real orchestration.
const CREATED = { data: { podFindAndDeployOnDemand: { id: 'new1', desiredStatus: 'RUNNING' } } };
function reset(s: string, replies: Record<string, unknown>): void {
	stored = FLEET;
	status = s;
	gqlReplies = replies;
	events.length = 0;
	casFails = 0;
	lastCreate = '';
}

reset('running', { read: { data: { pod: GQL_POD } }, create: CREATED });
const running = await migrateFleetPod('old1', 'u1');
check(
	'a running pod is refused before anything is read or written',
	[running.ok, events],
	[false, []],
);

reset('stopped', { read: { data: { pod: GQL_POD } }, create: CREATED });
check(
	'a pod outside the fleet is refused untouched',
	[(await migrateFleetPod('stranger', 'u1')).message, events],
	['That pod is not in the fleet.', []],
);

reset('stopped', { read: { data: { pod: GQL_POD } }, create: CREATED, terminate: { data: {} } });
const moved = await migrateFleetPod('old1', 'u1');
check(
	'read → create → save the new id → terminate the old, in that order',
	events.map((e) => e.split(' ')[0]),
	['read', 'create', 'save', 'activity', 'terminate'],
);
check('the fleet now names the twin in the same slot', JSON.parse(stored ?? '[]')[1], {
	id: 'new1',
	label: 'RTX 4090',
});
check(
	'the result names both pods and no env value',
	[moved.ok, moved.newId, moved.oldTerminated, moved.message.includes('s3cr3t')],
	[true, 'new1', true, false],
);
check(
	'the twin is created from the old pod’s config',
	lastCreate.includes('name:"Invisible 4090"'),
	true,
);

reset('stopped', { read: { data: { pod: GQL_POD } }, create: CREATED, terminate: { data: {} } });
casFails = 99;
const unsaved = await migrateFleetPod('old1', 'u1');
check(
	'a fleet that cannot be saved leaves the old pod alone',
	[unsaved.ok, unsaved.newId, events.includes('terminate'), stored === FLEET],
	[false, 'new1', false, true],
);

reset('stopped', {
	read: { data: { pod: GQL_POD } },
	create: {
		errors: [
			{ message: 'There are no longer any instances available with the requested specifications.' },
		],
	},
});
const soldOut = await migrateFleetPod('old1', 'u1');
check(
	'no capacity: nothing saved, nothing terminated, said plainly',
	[soldOut.ok, events, soldOut.message.startsWith('No NVIDIA GeForce RTX 4090 is free in EU-RO-1')],
	[false, ['read', 'create'], true],
);
check('no capacity leaves the fleet as it was', stored, FLEET);

reset('stopped', {
	read: { data: { pod: GQL_POD } },
	create: CREATED,
	terminate: { errors: [{ message: 'boom' }] },
});
const kept = await migrateFleetPod('old1', 'u1');
check(
	'a failed terminate says the old pod still exists',
	[kept.ok, kept.oldTerminated, kept.message.includes('old1 still exists')],
	[true, false, true],
);

reset('unknown', {});
check(
	'a pod RunPod does not report points at Re-link',
	(await migrateFleetPod('old1', 'u1')).message.includes('Re-link'),
	true,
);

// Re-link.
const LIST = {
	data: {
		myself: {
			pods: [
				{ id: 'a', name: 'A', desiredStatus: 'EXITED' },
				{
					id: 'fresh',
					name: 'Invisible 4090',
					desiredStatus: 'RUNNING',
					machine: { gpuTypeId: 'NVIDIA GeForce RTX 4090' },
				},
			],
		},
	},
};
reset('unknown', { list: LIST });
const options = await relinkOptions('old1');
check(
	're-link offers the console’s new pod, matched on GPU, and knows the old pod is gone',
	[options.oldPodExists, options.candidates?.map((c) => `${c.id}:${c.match}`)],
	[false, ['fresh:gpu']],
);
reset('unknown', { list: LIST });
check(
	're-link refuses a pod that is not an offered candidate',
	(await relinkFleetPod('old1', 'a', 'u1')).ok,
	false,
);
reset('unknown', { list: LIST });
const relinked = await relinkFleetPod('old1', 'fresh', 'u1');
check(
	're-link swaps the id and creates or deletes no pod',
	[
		relinked.ok,
		JSON.parse(stored ?? '[]')[1].id,
		events.some((e) => e === 'create' || e === 'terminate'),
	],
	[true, 'fresh', false],
);

if (failures) {
	console.error(`\ncheck:pod-migrate — ${failures} of ${checks} checks FAILED`);
	process.exit(1);
}
console.log(`check:pod-migrate — all ${checks} checks pass`);
