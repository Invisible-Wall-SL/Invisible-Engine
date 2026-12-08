import { createHash } from 'node:crypto';
import { checkShippedFlowV2 } from './flowV2Validation';
import { mockContractOfBundle } from './mockContract';
import { protocolFor } from './mockProtocol';
import { copyDeployTree } from './publishedRuntime';
import { putObjectText } from './r2';
import { buildRuntimeBundle } from './runtimeBundle';
import { withDeployWrite } from './runtimeBundleCache';
import { SUB } from './projectPaths';
import type { DraftMeta } from './director/drafts';

/**
 * Freezing a project's game as a DRAFT: what Publish would ship today, copied under a folder of the
 * caller's choosing and played by the draft player. Shared by Director's QA (`request_draft`, which
 * freezes under the run's `director/drafts/`) and the info-shot capture (`infoShotPlay.ts`, which
 * freezes under the capture's staging folder), so neither copies the other's assembly.
 *
 * The folder gets the layout of a published snapshot — `deploy/**`, `draft.json`, and `runtime.json`
 * LAST, so a crash mid-copy leaves an orphan no play ever uses. Nothing here touches `published/**`,
 * the pointer, `test_server/**` or Game Config; `buildRuntimeBundle` rewrites the project's own
 * `deploy/` as Publish does, under `withDeployWrite`.
 */

/** `draft.json` without the fields only a Director run has. */
export type FrozenDraftMeta = Omit<DraftMeta, 'runId'>;

/** The contract's hash as `draft.json` records it, and as a template's snapshot is compared. */
export const contractHashOf = (contract: unknown) =>
	createHash('sha256').update(JSON.stringify(contract)).digest('hex');

export interface FreezeDraftInput<E extends Record<string, unknown>> {
	clientKey: string;
	projectKey: string;
	gameType: string;
	/** The runtime the play is served on: the one Publish would pick. */
	runtime: DraftMeta['runtime'];
	draftId: string;
	/** Where the draft goes, ending in `/`. */
	prefix: string;
	/** The Game Config ETag the caller proved, recorded in `draft.json`. */
	projectConfigEtag: string | null;
	/** Fields of `draft.json` only the caller has (Director: `runId`). */
	extraMeta: E;
	/** Called with the contract's hash before anything is copied; may refuse by throwing. */
	verifyContract?: (contractHash: string) => Promise<void>;
}

export async function freezeDraft<E extends Record<string, unknown>>(input: FreezeDraftInput<E>) {
	const { clientKey, projectKey, gameType, prefix } = input;
	return withDeployWrite(projectKey, async () => {
		const assembled = await buildRuntimeBundle(projectKey, false);
		const shipped = await checkShippedFlowV2(clientKey, projectKey, {
			flowV2: assembled.flowV2,
			flowV2Library: assembled.flowV2Library,
			scenes: assembled.doc.scenes,
			settings: assembled.doc.settings,
			components: [
				...Object.values(assembled.componentDefs),
				...(assembled.componentVersions ?? []),
			],
			config: assembled.config,
			shaderEffects: assembled.shaderEffects,
		});
		const contract = mockContractOfBundle(protocolFor(gameType), assembled, projectKey, gameType);
		const contractHash = contractHashOf(contract);
		await input.verifyContract?.(contractHash);
		const objects = await copyDeployTree(
			`${SUB.deploy(clientKey, projectKey)}/`,
			`${prefix}deploy/`,
			assembled,
		);
		const meta = {
			draftId: input.draftId,
			...input.extraMeta,
			runtime: input.runtime,
			contractHash,
			contract,
			projectConfigEtag: input.projectConfigEtag,
			flow: shipped.status,
			createdAt: new Date().toISOString(),
		};
		await putObjectText(`${prefix}draft.json`, JSON.stringify(meta), 'application/json');
		// Written LAST: a draft without its `runtime.json` is never played, so a crash mid-copy
		// leaves an orphan, never a half-populated draft.
		await putObjectText(`${prefix}runtime.json`, JSON.stringify(assembled), 'application/json');
		return { meta, shipped, objects, assembled };
	});
}
