import {
	compareAndSetAppSetting,
	getAppSetting,
	getRunpodPods,
	RUNPOD_PODS_KEY,
} from './appSettings';
import { ENV } from './env';
import { podImageState } from './podImage';
import {
	createPodMutation,
	isNoCapacity,
	podConfigFrom,
	relinkCandidates,
	swapFleetId,
	type AccountPod,
	type GqlPodConfig,
	type RelinkCandidate,
} from './podMigratePlan';
import { gql, podProbe, podSpecs, type GqlResult } from './runpod';
import { markActivity } from './runpodActivity';

/**
 * **Migrate** and **Re-link** for the ComfyUI R&D fleet (admin → "ComfyUI R&D pod fleet").
 *
 * A stopped pod does not reserve its GPU, so after a few idle hours Start answers "not enough
 * free GPUs" for good. RunPod has no migrate API, and its console's migrate makes a NEW pod id —
 * which the fleet, keyed by id, then lost. Migrate does it here instead: read the old pod, create
 * its twin on the same Network Volume (all ComfyUI state lives there), swap the id in
 * `runpodPods`, and only then terminate the old pod. Re-link swaps the id to a pod made in the
 * console, and touches no pod at all.
 *
 * Only pods in the stored fleet are ever read for this, created from, or terminated. The old
 * pod's env is copied server-side and is never returned, logged or put into an error.
 * Never throws; every failure is text for the admin to read.
 */

export interface MigrateResult {
	ok: boolean;
	/** What happened, for the admin. On failure, why — and what (if anything) was changed. */
	message: string;
	newId?: string;
	/** `false` when the fleet moved but the old pod could not be confirmed deleted. */
	oldTerminated?: boolean;
}

const CREATE_TIMEOUT_MS = 60_000;

/** One migrate per pod at a time, so a double click cannot make two twins. */
const inFlight = new Set<string>();

function firstError(result: GqlResult | null): string | undefined {
	return result?.errors?.find((e) => e.message)?.message?.trim() || undefined;
}

/**
 * The old pod's config over GraphQL, in tiers like `podSpecs`: one unknown field fails the whole
 * query, and `networkVolumeId` / `templateId` / `machine.dataCenterId` are the fields we are
 * least sure RunPod's `Pod` type carries.
 */
const CONFIG_TIERS = [
	`name imageName gpuCount containerDiskInGb volumeMountPath ports env dockerArgs templateId networkVolumeId containerRegistryAuthId machine { gpuTypeId dataCenterId }`,
	`name imageName gpuCount containerDiskInGb volumeMountPath ports env dockerArgs templateId networkVolumeId machine { gpuTypeId dataCenterId }`,
	`name imageName gpuCount containerDiskInGb volumeMountPath ports env dockerArgs machine { gpuTypeId dataCenterId }`,
	`name imageName gpuCount containerDiskInGb volumeMountPath ports env dockerArgs machine { gpuTypeId }`,
];

async function readGqlConfig(podId: string): Promise<GqlPodConfig | undefined> {
	for (const selection of CONFIG_TIERS) {
		const result = await gql(
			`query { pod(input:{podId:${JSON.stringify(podId)}}) { ${selection} } }`,
		);
		const pod = (result?.data as { pod?: GqlPodConfig | null } | undefined)?.pod;
		if (pod) return pod;
	}
	return undefined;
}

/**
 * The registry login a twin pulls its private image with when the old pod's own is not reported:
 * `RUNPOD_REGISTRY_AUTH_ID`, else the account's saved credential when there is exactly one.
 */
async function fallbackRegistryAuthId(): Promise<string | undefined> {
	const configured = ENV.RUNPOD_REGISTRY_AUTH_ID.trim();
	if (configured) return configured;
	const result = await gql('query { myself { containerRegistryCreds { id } } }');
	const creds = (
		result?.data as
			{ myself?: { containerRegistryCreds?: { id?: unknown }[] | null } | null } | undefined
	)?.myself?.containerRegistryCreds;
	const ids = (creds ?? [])
		.map((c) => c.id)
		.filter((id): id is string => typeof id === 'string' && !!id);
	return ids.length === 1 ? ids[0] : undefined;
}

/** Swap the id in the stored fleet by compare-and-set, re-reading on a concurrent edit. */
async function saveSwap(
	oldId: string,
	newId: string,
	userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
	try {
		for (let attempt = 0; attempt < 3; attempt++) {
			const raw = await getAppSetting(RUNPOD_PODS_KEY);
			const swapped = swapFleetId(raw, oldId, newId);
			if ('error' in swapped) return { ok: false, error: swapped.error };
			if (await compareAndSetAppSetting(RUNPOD_PODS_KEY, raw, swapped.value, userId)) {
				return { ok: true };
			}
		}
		return { ok: false, error: 'The fleet kept changing while it was being saved.' };
	} catch (err) {
		return { ok: false, error: err instanceof Error ? err.message : String(err) };
	}
}

/** Refuse anything not in the STORED fleet; the legacy `RUNPOD_POD_ID` pod has no entry to move. */
async function fleetRefusal(podId: string): Promise<string | undefined> {
	if (!ENV.RUNPOD_API_KEY) return 'RUNPOD_API_KEY is not set on the launcher.';
	const fleet = await getRunpodPods();
	if (fleet.some((p) => p.id === podId)) return undefined;
	if (!fleet.length && ENV.RUNPOD_POD_ID.trim() === podId) {
		return 'This pod comes from the legacy RUNPOD_POD_ID setting. Add it to the fleet and save, then migrate it.';
	}
	return 'That pod is not in the fleet.';
}

export async function migrateFleetPod(podId: string, userId: string): Promise<MigrateResult> {
	const refusal = await fleetRefusal(podId);
	if (refusal) return { ok: false, message: refusal };
	if (inFlight.has(podId)) return { ok: false, message: 'This pod is already being migrated.' };
	inFlight.add(podId);
	try {
		return await migrate(podId, userId);
	} finally {
		inFlight.delete(podId);
	}
}

async function migrate(oldId: string, userId: string): Promise<MigrateResult> {
	const { status } = await podProbe(oldId);
	if (status === 'running' || status === 'starting') {
		return { ok: false, message: 'The pod is running. Stop it first, then migrate.' };
	}
	if (status !== 'stopped') {
		return {
			ok: false,
			message:
				'RunPod did not report this pod (it may be gone, or RunPod did not answer). If it was migrated in the RunPod console, use Re-link instead.',
		};
	}

	const label = (await getRunpodPods()).find((p) => p.id === oldId)?.label ?? oldId;
	const [gqlConfig, rest] = await Promise.all([readGqlConfig(oldId), podImageState(oldId)]);
	const ownLogin = gqlConfig?.containerRegistryAuthId ?? rest.state?.containerRegistryAuthId;
	const registryAuthId = ownLogin ? undefined : await fallbackRegistryAuthId();
	if (!gqlConfig)
		return { ok: false, message: 'Could not read the pod from RunPod. Nothing was changed.' };
	const planned = podConfigFrom(gqlConfig, rest.state, {
		label,
		volumeId: ENV.RUNPOD_VOLUME_ID,
		volumeDataCenterId: ENV.RUNPOD_VOLUME_DATA_CENTER,
		registryAuthId,
	});
	if ('error' in planned) return { ok: false, message: planned.error };
	const config = planned.config;

	const created = await gql(createPodMutation(config), CREATE_TIMEOUT_MS);
	if (!created) {
		return {
			ok: false,
			message:
				`RunPod did not answer the create. Check the RunPod console: if a new pod named "${config.name}" ` +
				'appeared, use Re-link on this row; otherwise nothing was changed.',
		};
	}
	const createError = firstError(created);
	const newId = (created.data as { podFindAndDeployOnDemand?: { id?: unknown } | null } | undefined)
		?.podFindAndDeployOnDemand?.id;
	if (createError || typeof newId !== 'string' || !newId) {
		const why = createError ?? 'RunPod returned no pod.';
		return {
			ok: false,
			message: isNoCapacity(why)
				? `No ${config.gpuTypeId} is free in ${config.dataCenterId ?? "the volume's data centre"} right now (RunPod: ${why}). Nothing was changed; try again later.`
				: `RunPod refused the new pod: ${why} Nothing was changed.`,
		};
	}

	const saved = await saveSwap(oldId, newId, userId);
	if (!saved.ok) {
		return {
			ok: false,
			newId,
			message:
				`New pod ${newId} was created (and is running), but the fleet could not be updated: ${saved.error} ` +
				`The old pod ${oldId} was left alone. Put ${newId} in the fleet by hand or with Re-link.`,
		};
	}
	// The twin starts RUNNING; give it a fresh idle window rather than an instant auto-stop.
	markActivity();

	const terminated = await gql(`mutation { podTerminate(input:{podId:${JSON.stringify(oldId)}}) }`);
	const termError = terminated ? firstError(terminated) : 'RunPod did not answer';
	if (termError) {
		return {
			ok: true,
			newId,
			oldTerminated: false,
			message:
				`"${label}" now points at ${newId} (running). The old pod ${oldId} still exists ` +
				`(${termError}); delete it in the RunPod console.`,
		};
	}
	return {
		ok: true,
		newId,
		oldTerminated: true,
		message: `"${label}" now points at ${newId} (running) and the old pod ${oldId} was deleted.`,
	};
}

/** Account pods, tiered: `networkVolumeId` on a listed pod is unconfirmed, `machine` nearly so. */
const ACCOUNT_TIERS = [
	`id name desiredStatus networkVolumeId machine { gpuTypeId }`,
	`id name desiredStatus machine { gpuTypeId }`,
	`id name desiredStatus`,
];

type GqlAccountPod = {
	id?: unknown;
	name?: unknown;
	desiredStatus?: unknown;
	networkVolumeId?: unknown;
	machine?: { gpuTypeId?: unknown } | null;
};

const opt = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

async function accountPods(): Promise<AccountPod[] | undefined> {
	for (const selection of ACCOUNT_TIERS) {
		const result = await gql(`query { myself { pods { ${selection} } } }`);
		const pods = (result?.data as { myself?: { pods?: GqlAccountPod[] | null } | null } | undefined)
			?.myself?.pods;
		if (!Array.isArray(pods)) continue;
		return pods
			.filter((p) => typeof p?.id === 'string' && p.id)
			.map((p) => ({
				id: p.id as string,
				name: opt(p.name),
				status: opt(p.desiredStatus),
				gpuTypeId: opt(p.machine?.gpuTypeId),
				networkVolumeId: opt(p.networkVolumeId),
			}));
	}
	return undefined;
}

export interface RelinkOptions {
	ok: boolean;
	error?: string;
	/** Whether RunPod still knows the fleet entry's pod — a re-link then leaves it running/billing. */
	oldPodExists?: boolean;
	candidates?: RelinkCandidate[];
}

/** The account pods this fleet entry could be re-pointed at, best match first. Read-only. */
export async function relinkOptions(podId: string): Promise<RelinkOptions> {
	const refusal = await fleetRefusal(podId);
	if (refusal) return { ok: false, error: refusal };
	const fleet = await getRunpodPods();
	const label = fleet.find((p) => p.id === podId)?.label ?? podId;
	const pods = await accountPods();
	if (!pods) return { ok: false, error: 'Could not list the pods on the RunPod account.' };
	const old = pods.find((p) => p.id === podId);
	// Gone from RunPod: the specs cache may still remember its card from an earlier probe.
	const gpuTypeId = old?.gpuTypeId ?? (await podSpecs(podId))?.gpuTypeId;
	return {
		ok: true,
		oldPodExists: !!old,
		candidates: relinkCandidates(
			{
				label,
				name: old?.name,
				gpuTypeId,
				networkVolumeId: old?.networkVolumeId ?? ENV.RUNPOD_VOLUME_ID,
			},
			pods,
			fleet.map((p) => p.id),
		),
	};
}

/** Point a fleet entry at a pod that already exists on the account. Creates and deletes nothing. */
export async function relinkFleetPod(
	podId: string,
	newId: string,
	userId: string,
): Promise<MigrateResult> {
	const options = await relinkOptions(podId);
	if (!options.ok) return { ok: false, message: options.error ?? 'Re-link failed.' };
	if (!options.candidates?.some((c) => c.id === newId)) {
		return { ok: false, message: `Pod ${newId} is not an account pod that can take this entry.` };
	}
	const saved = await saveSwap(podId, newId, userId);
	if (!saved.ok) return { ok: false, message: `The fleet was not changed: ${saved.error}` };
	return {
		ok: true,
		newId,
		message: options.oldPodExists
			? `Re-linked to ${newId}. The old pod ${podId} still exists on RunPod; delete it in the console if it is not needed.`
			: `Re-linked to ${newId}.`,
	};
}
