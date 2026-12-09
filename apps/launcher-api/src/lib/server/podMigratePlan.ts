/**
 * The pure half of the fleet's **Migrate** and **Re-link** (`podMigrate.ts`): what a pod's
 * config becomes as a create request, how the stored fleet swaps one id for another, and which
 * account pods could be the one a console migration made. No I/O, so `check:pod-migrate` runs
 * it without RunPod.
 *
 * Why it exists: a stopped pod does not reserve its GPU, and RunPod's own "migrate" always makes
 * a NEW pod id (an id is tied to a physical machine). The fleet is keyed by that id, so a pod
 * migrated in the console vanished from the pipeline.
 */

/** A pod's config as read from RunPod, everything a create needs to make its twin. */
export interface PodConfig {
	name: string;
	imageName: string;
	gpuTypeId: string;
	gpuCount: number;
	networkVolumeId: string;
	volumeMountPath: string;
	/** RunPod's `8189/http,8188/tcp` form. */
	ports?: string;
	containerDiskInGb?: number;
	dataCenterId?: string;
	templateId?: string;
	dockerArgs?: string;
	/** The saved registry login that pulls a private image (our GHCR images are private). */
	containerRegistryAuthId?: string;
	env: { key: string; value: string }[];
}

/** The GraphQL `pod` fields read for a migrate. Every one is optional: RunPod's schema drifts. */
export interface GqlPodConfig {
	name?: unknown;
	imageName?: unknown;
	gpuCount?: unknown;
	containerDiskInGb?: unknown;
	volumeMountPath?: unknown;
	ports?: unknown;
	env?: unknown;
	dockerArgs?: unknown;
	templateId?: unknown;
	networkVolumeId?: unknown;
	containerRegistryAuthId?: unknown;
	machine?: { gpuTypeId?: unknown; dataCenterId?: unknown } | null;
}

/** What the REST v2 read (`podImageState`) adds: the network mount, which GraphQL may not name. */
export interface RestPodConfig {
	imageName?: string;
	ports?: string[];
	volumeMountPath?: string;
	networkVolumeId?: string;
	containerRegistryAuthId?: string;
}

/** Defaults for what a fleet pod always has: the shared Network Volume and its data centre. */
export interface ConfigFallbacks {
	label: string;
	volumeId: string;
	volumeDataCenterId: string;
	/** `RUNPOD_REGISTRY_AUTH_ID`, else the account's only saved registry login. */
	registryAuthId?: string;
}

const str = (v: unknown): string | undefined =>
	typeof v === 'string' && v.trim() ? v.trim() : undefined;

const positiveInt = (v: unknown): number | undefined => {
	const n = typeof v === 'string' ? Number(v) : v;
	return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
};

/**
 * RunPod sets its own `RUNPOD_*` variables on every pod (`RUNPOD_POD_ID`, `RUNPOD_PUBLIC_IP`, …).
 * Copied onto the twin they would name the OLD pod, so they are left for RunPod to set again.
 */
const SYSTEM_ENV = /^RUNPOD_/;

/** A pod's env in any of the shapes RunPod has used: `["K=V"]`, `[{key,value}]` or `{K: V}`. */
export function envEntries(raw: unknown): { key: string; value: string }[] {
	const out: { key: string; value: string }[] = [];
	const push = (key: unknown, value: unknown): void => {
		const k = str(key);
		if (!k || SYSTEM_ENV.test(k) || out.some((e) => e.key === k)) return;
		out.push({ key: k, value: value == null ? '' : String(value) });
	};
	if (Array.isArray(raw)) {
		for (const item of raw) {
			if (typeof item === 'string') {
				const eq = item.indexOf('=');
				if (eq > 0) push(item.slice(0, eq), item.slice(eq + 1));
			} else if (item && typeof item === 'object') {
				const e = item as { key?: unknown; value?: unknown };
				push(e.key, e.value);
			}
		}
	} else if (raw && typeof raw === 'object') {
		for (const [k, v] of Object.entries(raw as Record<string, unknown>)) push(k, v);
	}
	return out;
}

const PORT = /^\d{1,5}\/(http|tcp|udp)$/i;

/** Ports as RunPod's create takes them (`8189/http,8188/tcp`), from a string or a list. */
export function portsString(raw: unknown): string | undefined {
	const parts =
		typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw.map((p) => String(p)) : [];
	const kept = parts.map((p) => p.trim().toLowerCase()).filter((p) => PORT.test(p));
	return kept.length ? [...new Set(kept)].join(',') : undefined;
}

/**
 * The twin's config from what RunPod said about the old pod. REFUSES rather than guesses on the
 * three things that make it the same pod: its image, its GPU type and its Network Volume. A twin
 * without the volume would come up as an empty ComfyUI.
 */
export function podConfigFrom(
	gql: GqlPodConfig | undefined,
	rest: RestPodConfig | undefined,
	fallbacks: ConfigFallbacks,
): { config: PodConfig } | { error: string } {
	const imageName = str(gql?.imageName) ?? str(rest?.imageName);
	const gpuTypeId = str(gql?.machine?.gpuTypeId);
	const networkVolumeId =
		str(rest?.networkVolumeId) ?? str(gql?.networkVolumeId) ?? str(fallbacks.volumeId);
	const missing = [
		!imageName && 'its image',
		!gpuTypeId && 'its GPU type',
		!networkVolumeId && 'its Network Volume',
	].filter((m): m is string => !!m);
	if (!imageName || !gpuTypeId || !networkVolumeId) {
		return { error: `RunPod did not report ${missing.join(', ')}, so no twin was made.` };
	}
	const containerRegistryAuthId =
		str(rest?.containerRegistryAuthId) ??
		str(gql?.containerRegistryAuthId) ??
		str(fallbacks.registryAuthId);
	if (!containerRegistryAuthId && isPrivateRegistry(imageName)) {
		return {
			error:
				`${imageName} is a private image and no registry login was found to pull it, so no twin was made. ` +
				'Set RUNPOD_REGISTRY_AUTH_ID on the launcher to the id of the RunPod registry credential (RunPod → Settings → Container Registry Credentials).',
		};
	}
	const dataCenterId =
		str(gql?.machine?.dataCenterId) ??
		(networkVolumeId === fallbacks.volumeId ? str(fallbacks.volumeDataCenterId) : undefined);
	const config: PodConfig = {
		name: str(gql?.name) ?? fallbacks.label,
		imageName,
		gpuTypeId,
		gpuCount: positiveInt(gql?.gpuCount) ?? 1,
		networkVolumeId,
		volumeMountPath: str(gql?.volumeMountPath) ?? str(rest?.volumeMountPath) ?? '/workspace',
		env: envEntries(gql?.env),
	};
	const ports = portsString(gql?.ports) ?? portsString(rest?.ports);
	if (ports) config.ports = ports;
	const disk = positiveInt(gql?.containerDiskInGb);
	if (disk) config.containerDiskInGb = disk;
	if (dataCenterId) config.dataCenterId = dataCenterId;
	const templateId = str(gql?.templateId);
	if (templateId) config.templateId = templateId;
	const dockerArgs = str(gql?.dockerArgs);
	if (dockerArgs) config.dockerArgs = dockerArgs;
	if (containerRegistryAuthId) config.containerRegistryAuthId = containerRegistryAuthId;
	return { config };
}

/**
 * Our pod images live on GHCR and both packages are PRIVATE (docs/INFRA.md): a twin created
 * without a registry login is stopped by RunPod with IMAGE_AUTH_ERROR, after the fleet already
 * points at it. So a ghcr.io image without a login is refused before anything is created.
 */
export function isPrivateRegistry(imageName: string): boolean {
	return /^ghcr\.io\//i.test(imageName);
}

/** A GraphQL string literal. JSON's escapes are a subset of GraphQL's, so this is exact. */
const lit = (s: string): string => JSON.stringify(s);

/**
 * The `podFindAndDeployOnDemand` mutation for the twin — the create the RunPod SDK sends. Secure
 * Cloud, because a Network Volume only attaches there; a public IP, because the direct ComfyUI
 * link is TCP 8188 on it. Carries env values, so it is never logged or echoed.
 */
export function createPodMutation(c: PodConfig): string {
	const fields = [
		`name:${lit(c.name)}`,
		`imageName:${lit(c.imageName)}`,
		`gpuTypeId:${lit(c.gpuTypeId)}`,
		`gpuCount:${c.gpuCount}`,
		`cloudType:SECURE`,
		`networkVolumeId:${lit(c.networkVolumeId)}`,
		`volumeMountPath:${lit(c.volumeMountPath)}`,
		`supportPublicIp:true`,
		`startSsh:true`,
	];
	if (c.dataCenterId) fields.push(`dataCenterId:${lit(c.dataCenterId)}`);
	if (c.ports) fields.push(`ports:${lit(c.ports)}`);
	if (c.containerDiskInGb) fields.push(`containerDiskInGb:${c.containerDiskInGb}`);
	if (c.templateId) fields.push(`templateId:${lit(c.templateId)}`);
	if (c.dockerArgs) fields.push(`dockerArgs:${lit(c.dockerArgs)}`);
	if (c.containerRegistryAuthId) {
		fields.push(`containerRegistryAuthId:${lit(c.containerRegistryAuthId)}`);
	}
	if (c.env.length) {
		fields.push(`env:[${c.env.map((e) => `{key:${lit(e.key)},value:${lit(e.value)}}`).join(',')}]`);
	}
	return `mutation { podFindAndDeployOnDemand(input:{${fields.join(',')}}) { id desiredStatus } }`;
}

/** RunPod's ways of saying the card is sold out where the volume is. */
const NO_CAPACITY =
	/no longer any instances|not enough free|no (gpu|instances?|machines?) (are )?available|does not have the resources|insufficient capacity/i;

/** The create failed because no GPU of this type is free in the data centre. */
export function isNoCapacity(message: string): boolean {
	return NO_CAPACITY.test(message);
}

/**
 * The stored fleet (`runpodPods` JSON) with ONE entry's id swapped, label and position kept. Works
 * on the raw value so the caller can compare-and-set against exactly what it read.
 */
export function swapFleetId(
	raw: string | undefined,
	oldId: string,
	newId: string,
): { value: string } | { error: string } {
	let list: unknown;
	try {
		list = raw ? JSON.parse(raw) : [];
	} catch {
		return { error: 'The stored fleet is not valid JSON.' };
	}
	if (!Array.isArray(list)) return { error: 'The stored fleet is not a list.' };
	const idOf = (p: unknown): string | undefined =>
		p && typeof p === 'object' ? str((p as { id?: unknown }).id) : undefined;
	const at = list.findIndex((p) => idOf(p) === oldId);
	if (at < 0) return { error: `Pod ${oldId} is no longer in the fleet.` };
	if (list.some((p) => idOf(p) === newId)) {
		return { error: `Pod ${newId} is already in the fleet.` };
	}
	const next = list.slice();
	next[at] = { ...(list[at] as Record<string, unknown>), id: newId };
	return { value: JSON.stringify(next) };
}

/** An account pod as listed for Re-link. */
export interface AccountPod {
	id: string;
	name?: string;
	status?: string;
	gpuTypeId?: string;
	networkVolumeId?: string;
}

/** What is known of the fleet entry being re-linked (the old pod may be gone from RunPod). */
export interface RelinkTarget {
	label: string;
	name?: string;
	gpuTypeId?: string;
	networkVolumeId?: string;
}

export interface RelinkCandidate extends AccountPod {
	/** Why it is offered first: same pod name, same GPU type, or neither. */
	match: 'name' | 'gpu' | 'none';
}

const norm = (s: string | undefined): string => (s ?? '').trim().toLowerCase();

/**
 * The account pods a fleet entry could be re-linked to: never one already in the fleet, never one
 * on a different Network Volume when both volumes are known. Same name (the old pod's, else the
 * fleet label) first, then same GPU type, then the rest.
 */
export function relinkCandidates(
	target: RelinkTarget,
	pods: AccountPod[],
	fleetIds: string[],
): RelinkCandidate[] {
	const names = new Set([norm(target.name), norm(target.label)].filter(Boolean));
	const rank = { name: 0, gpu: 1, none: 2 } as const;
	return pods
		.filter((p) => !fleetIds.includes(p.id))
		.filter(
			(p) =>
				!target.networkVolumeId ||
				!p.networkVolumeId ||
				p.networkVolumeId === target.networkVolumeId,
		)
		.map((p): RelinkCandidate => {
			const match =
				p.name && names.has(norm(p.name))
					? 'name'
					: target.gpuTypeId && norm(p.gpuTypeId) === norm(target.gpuTypeId)
						? 'gpu'
						: 'none';
			return { ...p, match };
		})
		.sort((a, b) => rank[a.match] - rank[b.match] || a.id.localeCompare(b.id));
}
