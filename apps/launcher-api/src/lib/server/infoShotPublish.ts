import { gameInfoImageRefs, infoShotAutoKey, type GameConfigDoc } from 'game-config';
import {
	infoShotPublishNeed,
	isInfoShotJobActive,
	type InfoShotPublishCapture,
} from '$lib/infoShotCapture';
import {
	adoptInfoShotCapture,
	infoShotCaptureConfigured,
	infoShotUnsupported,
	latestInfoShotJob,
	requestInfoShotCapture,
	resumeInfoShotCapture,
	type InfoShotCaptureDeps,
} from './infoShotJobs';
import { getInfoShotJob } from './infoShotJobsStore';
import { infoShotBasis, planInfoShotSlots, type InfoShotScope } from './infoShotPlay';
import { restageInfoShots } from './infoShotsRestage';
import { listInfoShots } from './infoShotsStorage';
import { mockContractOfBundle } from './mockContract';
import { protocolFor } from './mockProtocol';
import type { RuntimeBundle } from './runtimeBundle';

/**
 * PUBLISH AND THE FEATURE PICTURES (`docs/design/game-info-pages.md` §8.3). A publish never waits
 * for a capture: it reads what the pictures depend on before it assembles
 * ({@link beginPublishCapture}), and once its snapshot is live it decides and, at most, writes
 * one job row ({@link queuePublishCapture}). The play, its callback and the re-stage of the
 * published game (`infoShotsRestage.ts`) all happen after the publish has answered. `publishGame`
 * calls none of this unless the deployment has it switched on (`ENV.INFO_SHOT_PUBLISH_CAPTURE`).
 *
 * BASIS. A picture's `basis` is the hash of the art it shows (`infoShotBasis`). A capture started
 * in `/config` plays the project as it is and records the project's basis at that moment. A
 * Publish capture plays the snapshot, so it records the basis read BEFORE that snapshot was
 * assembled: art changed while it assembled, or since, then reads as newer than the pictures.
 * Nothing a publish, a capture or a re-stage writes is in the basis, so pictures taken for a
 * snapshot are current against the project it was published from, and the next publish of
 * unchanged art starts nothing.
 */

export interface PublishCaptureStart {
	scope: InfoShotScope;
	kind: string;
	/** Why this kind gets no automatic pictures, or null. */
	unsupported: string | null;
	configured: boolean;
	/** The project's basis before the assemble; null when no capture could run, or it was unreadable. */
	basis: Promise<string | null>;
}

/**
 * Before the assemble: start reading the basis, when a capture could run at all. Returns at once;
 * a launcher with no capture service and a kind with no script read nothing.
 */
export function beginPublishCapture(
	scope: InfoShotScope,
	kind: string,
	deps: InfoShotCaptureDeps = {},
): PublishCaptureStart {
	const unsupported = infoShotUnsupported(kind);
	const configured = infoShotCaptureConfigured(deps);
	const basis =
		unsupported || !configured
			? Promise.resolve(null)
			: infoShotBasis(scope).catch((e) => {
					console.warn(
						`[publish] ${scope.projectKey}: the feature pictures' basis was not read:`,
						e,
					);
					return null;
				});
	return { scope, kind, unsupported, configured, basis };
}

/**
 * The rules of the published game that would show a captured picture: the capture script's slots
 * its contract and info pages allow, less the rules whose picture the author set or removed.
 * Empty with "Use captured pictures" off.
 */
export function publishCaptureBlocks(
	kind: string,
	bundle: RuntimeBundle,
	projectKey: string,
): string[] {
	const config: GameConfigDoc | undefined = bundle.config;
	if (!config) return [];
	const contract = mockContractOfBundle(protocolFor(kind), bundle, projectKey, kind);
	const blocks = planInfoShotSlots(kind, { contract, config }).slots.map((slot) => slot.block);
	const keyOf = new Map(blocks.map((block) => [block, infoShotAutoKey(block)]));
	const shown = new Set(gameInfoImageRefs(config, { featureShots: Object.fromEntries(keyOf) }));
	return blocks.filter((block) => shown.has(keyOf.get(block) ?? ''));
}

/**
 * After the snapshot is live: queue a capture of it when its feature pictures are missing or
 * older than its art. Never throws and never waits for the capture service: at most it reads the
 * project's image index and its latest job, and writes one row. A capture already running is
 * left to finish ({@link adoptInfoShotCapture}); none is added.
 */
export async function queuePublishCapture(
	start: PublishCaptureStart,
	published: { snapshotId: string; bundle: RuntimeBundle; userId: string | null },
	deps: InfoShotCaptureDeps = {},
): Promise<InfoShotPublishCapture> {
	try {
		return await decide(start, published, deps);
	} catch (e) {
		console.warn(`[publish] ${start.scope.projectKey}: no capture of its feature pictures:`, e);
		return {
			state: 'not-started',
			message: e instanceof Error ? e.message : 'The capture could not be queued.',
		};
	}
}

async function decide(
	start: PublishCaptureStart,
	published: { snapshotId: string; bundle: RuntimeBundle; userId: string | null },
	deps: InfoShotCaptureDeps,
): Promise<InfoShotPublishCapture> {
	const { scope, kind } = start;
	if (start.unsupported) return { state: 'unsupported' };
	if (published.bundle.config?.info?.autoShots === false) return { state: 'off' };
	const wanted = publishCaptureBlocks(kind, published.bundle, scope.projectKey);
	if (!wanted.length) return { state: 'nothing' };
	if (!start.configured) return { state: 'not-configured' };
	const basis = await start.basis;
	if (!basis) throw new Error('What the pictures depend on could not be read.');

	// Twice at most: a job that ends while this looks at it is decided on again, by what it left.
	for (let pass = 0; ; pass++) {
		const last = await latestInfoShotJob(scope, deps);
		if (last && isInfoShotJobActive(last.state)) {
			const adopted = await adoptInfoShotCapture(scope, last, published.snapshotId, basis);
			const still = adopted || pass > 0 ? last : await getInfoShotJob(last.jobRef);
			if (!still || !isInfoShotJobActive(still.state)) continue;
			// A play whose callback was lost is asked about now, after this has answered.
			void resumeInfoShotCapture(scope, deps).catch(() => undefined);
			return { state: 'attached', jobRef: last.jobRef, adopted };
		}
		const shots = await listInfoShots(scope.clientKey, scope.projectKey);
		const { need, untaken } = infoShotPublishNeed({ wanted, shots, basis, lastJob: last });
		if (need === 'fresh') {
			// The snapshot shipped the pictures its export read. A capture that landed while it
			// assembled is in the project and not in it: it is given them now, after this has
			// answered (nothing is written when it already ships them).
			void restageInfoShots(scope, published.snapshotId).catch((e) =>
				console.warn(`[publish] ${scope.projectKey}: its feature pictures were not checked:`, e),
			);
			const captured = new Set(wanted);
			return {
				state: 'fresh',
				captured: shots.filter((s) => s.source === 'capture' && captured.has(s.block ?? '')).length,
				untaken: untaken.length,
			};
		}
		const { started, job } = await requestInfoShotCapture(
			scope,
			{
				source: { kind: 'snapshot', snapshotId: published.snapshotId },
				reason: 'publish',
				userId: published.userId,
				basis,
			},
			deps,
		);
		if (started) return { state: 'started', jobRef: job.jobRef, why: need };
		// Another request's job took the project's one slot between the read above and the insert.
		const adopted = await adoptInfoShotCapture(scope, job, published.snapshotId, basis);
		return { state: 'attached', jobRef: job.jobRef, adopted };
	}
}
