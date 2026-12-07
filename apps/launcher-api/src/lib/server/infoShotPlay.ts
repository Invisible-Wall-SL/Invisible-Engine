import { createHash } from 'node:crypto';

import {
	HARVEST_INFO_CTX,
	INFO_IMAGE_MAX_COUNT,
	infoShotAutoKey,
	resolveGameInfo,
	type GameConfigDoc,
} from 'game-config';

import bookOf from '../../../../../scripts/info-shots/bookOf.json';
import cluster from '../../../../../scripts/info-shots/cluster.json';
import holdAndWin from '../../../../../scripts/info-shots/holdAndWin.json';
import lines from '../../../../../scripts/info-shots/lines.json';
import scatter from '../../../../../scripts/info-shots/scatter.json';
import ways from '../../../../../scripts/info-shots/ways.json';
import {
	INFO_SHOT_KINDS,
	infoShotSlots,
	type InfoShotScript,
	type InfoShotSkip,
	type InfoShotSlot,
} from '../../../../../scripts/info-shots/slots.mjs';
import { mintCallbackToken, DRAFT_TOKEN_SCOPE } from './director/atlasCallback';
import { SIGNATURE_HEADER, signDraftRequest } from './director/draftSigning';
import { DRAFT_JOB_REF, type DraftMeta } from './director/drafts';
import { freezeDraft } from './draftFreeze';
import { unplayableFamilyMessage } from './familyGate';
import { loadGameConfigDocWithEtag } from './gameConfigStorage';
import { checkInfoShot, InfoShotRefusal } from './infoShotImage';
import { loadInfoShots, updateInfoShots, type InfoShotEntry } from './infoShotsStorage';
import { mockContractOfBundle } from './mockContract';
import { protocolFor } from './mockProtocol';
import { SUB, infoShotCapturesPrefix, infoShotKey } from './projectPaths';
import { projectGameType } from './projects';
import { hasOwnBuiltBundle } from './publishGame';
import { isSnapshotId, newSnapshotId, readSnapshotBundle } from './publishedRuntime';
import {
	deleteObjects,
	getObjectBytes,
	headObject,
	listAllKeys,
	listAllObjects,
	presignGet,
	presignPut,
	putObjectBytes,
	putObjectText,
} from './r2';
import { chooseRuntime } from './runtimeChoice';
import { runtimePointer } from './testServerManifest';
import { ENV } from './env';

/**
 * AUTOMATIC FEATURE PICTURES, the launcher half (`docs/design/game-info-pages.md` §8.2). One
 * module both callers go through — the `/config` "Capture feature pictures" job and Publish's
 * capture (§8.3) — so neither copies Director's draft play:
 *
 *   freezeInfoShotSource   freeze the project's game as a draft, or take a published snapshot
 *   planInfoShotSlots      which pictures this game gets (script × features its config has)
 *   startInfoShotPlay      the two above + presigned PUTs + the signed `/play` to the draft player
 *   applyInfoShotReport    the player's report in: check, store as `info-shots/auto-<slug>.webp`,
 *                          index, clear the staging folder — idempotent
 *   infoShotBasis          the hash of what a picture depends on
 *
 * Everything takes ids and returns plain data, and nothing waits: `startInfoShotPlay` returns once
 * the player has taken the job; the callback (or the `/progress` watch) calls `applyInfoShotReport`
 * later. There is no table and no route here: a job row owns `jobRef`, the status and the plan.
 *
 * Staging: every file a play touches lives under `<client>/<project>/info-shots/captures/<jobRef>/`
 * — the frozen draft (`draft/`, or just `draft.json` when the source is a snapshot) and the
 * presigned shot and report uploads — and is deleted when the report is applied or the job fails.
 */

const SCRIPTS: Record<string, InfoShotScript> = {
	bookOf,
	cluster,
	holdAndWin,
	lines,
	scatter,
	ways,
} as unknown as Record<string, InfoShotScript>;

export interface InfoShotScope {
	clientKey: string;
	projectKey: string;
}

/** Where a play's game comes from: the project as it is now (frozen into staging), or one of its
 *  published snapshots (Publish captures against the snapshot it just staged). */
export type InfoShotSource = { kind: 'project' } | { kind: 'snapshot'; snapshotId: string };

/** A refusal with a status and a code, in the words of the owner who would read it. */
export class InfoShotPlayRefusal extends Error {
	constructor(
		readonly status: 404 | 409 | 503,
		readonly code: string,
		message: string,
	) {
		super(message);
		this.name = 'InfoShotPlayRefusal';
	}
}

/** What staged files and presigned URLs live for: a play is at most 30 min, plus slack. */
const PRESIGN_TTL_SECONDS = 3600;
/** The play token outlives the watch (`CALLBACK_TOKEN_TTL_SECONDS` of Director's plays). */
const CALLBACK_TOKEN_TTL_SECONDS = 2 * 3600;
const SCENARIO = /^[A-Za-z0-9_.-]{1,64}$/;
const BLOCK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const isDraftFile = (path: string) =>
	path === 'runtime.json' || path === 'draft.json' || path.startsWith('deploy/');

// ── staging ─────────────────────────────────────────────────────────────────────────────────────

const assertJobRef = (jobRef: string) => {
	if (!new RegExp(DRAFT_JOB_REF).test(jobRef))
		throw new Error(`Invalid info-shot job ref: ${jobRef}`);
};

/** `<client>/<project>/info-shots/captures/<jobRef>/`: everything one play stages. */
export function infoShotCapturePrefix(scope: InfoShotScope, jobRef: string): string {
	assertJobRef(jobRef);
	return `${infoShotCapturesPrefix(scope.clientKey, scope.projectKey)}${jobRef}/`;
}

/** Where the player PUTs one slot's picture. */
export const infoShotStagedKey = (
	scope: InfoShotScope,
	jobRef: string,
	scenario: string,
	screen: string,
): string => `${infoShotCapturePrefix(scope, jobRef)}${scenario}--${screen}.webp`;

/** Delete everything a play staged: its frozen draft, its pictures and its report. */
export async function discardInfoShotStaging(scope: InfoShotScope, jobRef: string): Promise<void> {
	await deleteObjects(await listAllKeys(infoShotCapturePrefix(scope, jobRef)));
}

// ── what a picture depends on ───────────────────────────────────────────────────────────────────

/** What {@link infoShotBasis} reads; each field is `''` or `null` when the project has none. */
export interface InfoShotBasisParts {
	/** The ETag of `symbols/symbols.json`: the symbol art bindings. */
	symbols: string;
	/** The ETag of `editor/scenes.json`: the main layout (board place, frame, backgrounds). */
	layout: string;
	/** The board's size from Game Config. */
	grid: { numReels: number | null; numRows: unknown };
	/** `<key>:<etag>` of every object under `manifests/`: the atlas / sheet manifests, i.e. the art. */
	art: string[];
}

/** The hash of {@link InfoShotBasisParts}, 16 hex digits. Pure, so a fixture holds it. */
export function infoShotBasisOf(parts: InfoShotBasisParts): string {
	return createHash('sha256')
		.update(
			JSON.stringify({
				symbols: parts.symbols,
				layout: parts.layout,
				grid: parts.grid,
				art: [...parts.art].sort(),
			}),
		)
		.digest('hex')
		.slice(0, 16);
}

/**
 * The basis of the project as it is NOW: a stable hash of what a captured picture depends on.
 * A picture is stale when the basis it was taken at differs. In it, and nothing else:
 *   - the symbols doc's ETag (which art each symbol draws),
 *   - the main layout's ETag (where the board sits, its frame and backdrop),
 *   - the grid's `numReels` and `numRows` (Game Config),
 *   - the ETag of every object under `manifests/` (the art itself: an atlas re-export changes it).
 * Text, math, bet modes, rule copy and the pictures' own settings are NOT in it: they cannot
 * change what the board looks like. Nor is the engine release the game runs on: every game
 * would read as stale after each release, and every next publish would capture again. Reads heads
 * and one listing; no bodies but the config's.
 */
export async function infoShotBasis(scope: InfoShotScope): Promise<string> {
	const { clientKey, projectKey } = scope;
	const prefix = SUB.symbols(clientKey, projectKey);
	const [symbols, layout, manifests, config] = await Promise.all([
		headObject(`${prefix}/symbols.json`),
		headObject(`${SUB.editor(clientKey, projectKey)}/scenes.json`),
		listAllObjects(`${SUB.manifests(clientKey, projectKey)}/`),
		loadGameConfigDocWithEtag(clientKey, projectKey),
	]);
	return infoShotBasisOf({
		symbols: symbols?.etag ?? '',
		layout: layout?.etag ?? '',
		grid: { numReels: config.doc?.numReels ?? null, numRows: config.doc?.numRows ?? null },
		art: manifests.filter((o) => !o.key.endsWith('/')).map((o) => `${o.key}:${o.etag ?? o.size}`),
	});
}

// ── slots ───────────────────────────────────────────────────────────────────────────────────────

/** The rule ids the game's info page has: what a script's `block` is checked against. A hidden
 *  rule has none (it shows no picture), so it is not captured. */
export const infoShotBlockIds = (config: GameConfigDoc | null | undefined): string[] | null =>
	config
		? resolveGameInfo(config, HARVEST_INFO_CTX).sections.flatMap((s) => s.blocks.map((b) => b.id))
		: null;

export interface InfoShotPlan {
	kind: string;
	/** The pictures to take: one per rule. */
	slots: InfoShotSlot[];
	/** The ones the game does not get, each with why. */
	skipped: InfoShotSkip[];
	/** Set when the kind has no script at all (arcade, match-3, card): no pictures, no play. */
	unsupported: string | null;
}

/**
 * The slots one game gets: `scripts/info-shots/<kind>.json`'s captures that its contract (`requires`)
 * and its generated info page (`block`) both allow. `config` null skips the info-page check.
 */
export function planInfoShotSlots(
	kind: string,
	input: { contract: unknown; config: GameConfigDoc | null | undefined; scenarios?: string[] },
): InfoShotPlan {
	const script = INFO_SHOT_KINDS.includes(kind) ? SCRIPTS[kind] : undefined;
	if (!script) {
		return {
			kind,
			slots: [],
			skipped: [],
			unsupported: `A ${kind} game has no automatic feature pictures; images by hand still work.`,
		};
	}
	return {
		kind,
		...infoShotSlots(script, {
			contract: input.contract,
			blocks: infoShotBlockIds(input.config),
			scenarios: input.scenarios,
		}),
		unsupported: null,
	};
}

// ── the source ──────────────────────────────────────────────────────────────────────────────────

export interface FrozenInfoShotSource {
	source: InfoShotSource;
	/** The id `draft.json` carries: the frozen draft's, or the snapshot's. */
	draftId: string;
	/** Where `runtime.json` and `deploy/**` are read from, ending in `/`. */
	filesPrefix: string;
	/** The runtime release the player plays it on. */
	runtime: DraftMeta['runtime'];
	gameType: string;
	contract: unknown;
	config: GameConfigDoc | null;
}

const snapshotFilesPrefix = (scope: InfoShotScope, id: string) =>
	`${SUB.published(scope.clientKey, scope.projectKey)}/${id}/`;

/**
 * Make the game a play can read. `project`: the same freeze Director's `request_draft` makes
 * (`freezeDraft`), under the capture's staging folder. `snapshot`: nothing is copied; the play reads
 * the snapshot's own files, with a `draft.json` written to staging. Refuses a project with its own
 * desktop build, a family the runtime cannot play, and a runtime with no release.
 */
export async function freezeInfoShotSource(
	scope: InfoShotScope,
	jobRef: string,
	source: InfoShotSource,
): Promise<FrozenInfoShotSource> {
	const { clientKey, projectKey } = scope;
	const staging = infoShotCapturePrefix(scope, jobRef);
	const gameType = await projectGameType(projectKey);
	if (await hasOwnBuiltBundle(projectKey)) {
		throw new InfoShotPlayRefusal(
			409,
			'own_bundle',
			'This project has its own desktop build, which the online runtime must not stand in for.',
		);
	}
	if (source.kind === 'snapshot') {
		if (!isSnapshotId(source.snapshotId)) {
			throw new InfoShotPlayRefusal(404, 'unknown_snapshot', 'No such published snapshot.');
		}
		const bundle = await readSnapshotBundle(clientKey, projectKey, source.snapshotId);
		if (!bundle) {
			throw new InfoShotPlayRefusal(404, 'unknown_snapshot', 'That snapshot has no runtime.json.');
		}
		const config = (bundle.config as GameConfigDoc | undefined) ?? null;
		const runtime = await releasedRuntime(config);
		const contract = mockContractOfBundle(protocolFor(gameType), bundle, projectKey, gameType);
		const meta = { draftId: source.snapshotId, runtime, contract };
		await putObjectText(`${staging}draft.json`, JSON.stringify(meta), 'application/json');
		return {
			source,
			draftId: source.snapshotId,
			filesPrefix: snapshotFilesPrefix(scope, source.snapshotId),
			runtime,
			gameType,
			contract,
			config,
		};
	}
	const stored = await loadGameConfigDocWithEtag(clientKey, projectKey);
	const unplayable = unplayableFamilyMessage(stored.doc);
	if (unplayable) throw new InfoShotPlayRefusal(409, 'unplayable_family', unplayable);
	const runtime = await releasedRuntime(stored.doc);
	const draftId = newSnapshotId();
	const prefix = `${staging}draft/`;
	const frozen = await freezeDraft({
		clientKey,
		projectKey,
		gameType,
		runtime,
		draftId,
		prefix,
		projectConfigEtag: stored.etag,
		extraMeta: { purpose: 'infoShots', jobRef },
	});
	return {
		source,
		draftId,
		filesPrefix: prefix,
		runtime,
		gameType,
		contract: frozen.meta.contract,
		config: stored.doc,
	};
}

async function releasedRuntime(config: GameConfigDoc | null): Promise<DraftMeta['runtime']> {
	const chosen = await chooseRuntime(config, runtimePointer);
	if (!chosen.pointer) {
		throw new InfoShotPlayRefusal(
			503,
			'no_runtime',
			`The ${chosen.id} runtime has no released version, so there is nothing to take pictures on.`,
		);
	}
	return { id: chosen.id, version: chosen.pointer.version, commit: chosen.pointer.commit };
}

// ── the play ────────────────────────────────────────────────────────────────────────────────────

export interface InfoShotPlayBodyInput {
	jobRef: string;
	frozen: FrozenInfoShotSource;
	slots: InfoShotSlot[];
	/** The route the player calls back, absolute; the token binds it. */
	callbackUrl: string;
	secret: string;
}

/**
 * The `/play` body (`services/draft-player/src/server.mjs`): `mode: 'infoShots'`, the draft's files
 * and the runtime's as presigned GETs, a presigned PUT for each slot's picture (`{ scenario,
 * screen, block, key, url }`) and the report, and the callback. The URLs are secrets: never log it.
 */
export async function buildInfoShotPlayBody(
	scope: InfoShotScope,
	input: InfoShotPlayBodyInput,
): Promise<string> {
	const { jobRef, frozen, slots } = input;
	const staging = infoShotCapturePrefix(scope, jobRef);
	const presignAll = async (prefix: string, keep: (path: string) => boolean) =>
		Promise.all(
			(await listAllKeys(prefix))
				.filter((key) => keep(key.slice(prefix.length)))
				.map(async (key) => ({
					path: key.slice(prefix.length),
					url: await presignGet(key, PRESIGN_TTL_SECONDS),
				})),
		);
	const draftFiles =
		frozen.source.kind === 'project'
			? await presignAll(frozen.filesPrefix, isDraftFile)
			: [
					...(await presignAll(
						frozen.filesPrefix,
						(p) => p === 'runtime.json' || p.startsWith('deploy/'),
					)),
					{
						path: 'draft.json',
						url: await presignGet(`${staging}draft.json`, PRESIGN_TTL_SECONDS),
					},
				];
	const runtimePrefix = `test_server/_runtime/${frozen.runtime.id}@${frozen.runtime.version}/`;
	return JSON.stringify({
		jobRef,
		mode: 'infoShots',
		kind: frozen.gameType,
		contract: frozen.contract,
		draft: { files: draftFiles },
		runtime: {
			version: frozen.runtime.version,
			commit: frozen.runtime.commit,
			files: await presignAll(runtimePrefix, () => true),
		},
		put: {
			report: await presignPut(`${staging}report.json`, 'application/json', PRESIGN_TTL_SECONDS),
			shots: await Promise.all(
				slots.map(async ({ scenario, screen, block }) => {
					const key = infoShotStagedKey(scope, jobRef, scenario, screen);
					return {
						scenario,
						screen,
						block,
						key,
						url: await presignPut(key, 'image/webp', PRESIGN_TTL_SECONDS),
					};
				}),
			),
		},
		callback: {
			url: input.callbackUrl,
			token: mintCallbackToken(
				input.secret,
				input.callbackUrl,
				CALLBACK_TOKEN_TTL_SECONDS,
				Date.now(),
				DRAFT_TOKEN_SCOPE,
			),
		},
	});
}

/** The player answers `/play` once it has queued the play: longer than this and it will not. */
const SUBMIT_TIMEOUT_MS = 30_000;

/** POST the body to the player's `/play`, signed as Director's plays are. Resolves on its 202;
 *  a player that has not answered in {@link SUBMIT_TIMEOUT_MS} rejects. */
export async function submitInfoShotPlay(
	body: string,
	player: { url: string; secret: string; fetch?: typeof fetch },
): Promise<void> {
	const res = await (player.fetch ?? fetch)(`${player.url}/play`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			[SIGNATURE_HEADER]: signDraftRequest(player.secret, 'POST', '/play', body),
		},
		body,
		signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
	});
	if (res.status !== 202) throw new Error(`the draft player answered ${res.status} to /play`);
}

export interface StartInfoShotPlayInput {
	jobRef: string;
	source: InfoShotSource;
	callbackUrl: string;
	/** Limit the play to these scenario ids (default: every scenario the game gets). */
	scenarios?: string[];
}

export interface StartedInfoShotPlay {
	jobRef: string;
	plan: InfoShotPlan;
	/** The basis the pictures will be recorded at: read BEFORE the freeze, so a later change of the
	 *  art reads as stale. */
	basis: string;
	draftId: string;
	runtime: DraftMeta['runtime'];
	/** False when the plan has no slot: nothing was submitted and the staging is already gone. */
	submitted: boolean;
}

/**
 * Freeze the source, plan the slots, hand the play to the draft player and return — never waiting
 * for it. With nothing to take (an unsupported kind, no feature) it submits nothing. A failure
 * after staging began deletes the staging folder and rethrows.
 */
export async function startInfoShotPlay(
	scope: InfoShotScope,
	input: StartInfoShotPlayInput,
	player: { url: string; secret: string; fetch?: typeof fetch } = {
		url: ENV.DRAFT_PLAYER_URL ?? '',
		secret: ENV.DRAFT_PLAYER_SECRET ?? '',
	},
): Promise<StartedInfoShotPlay> {
	if (!player.url || !player.secret) {
		throw new InfoShotPlayRefusal(503, 'no_player', 'No draft player is deployed.');
	}
	const { jobRef } = input;
	for (const id of input.scenarios ?? []) {
		if (!SCENARIO.test(id)) throw new InfoShotPlayRefusal(404, 'bad_scenario', 'Bad scenario id.');
	}
	const basis = await infoShotBasis(scope);
	try {
		const frozen = await freezeInfoShotSource(scope, jobRef, input.source);
		const plan = planInfoShotSlots(frozen.gameType, {
			contract: frozen.contract,
			config: frozen.config,
			scenarios: input.scenarios,
		});
		const started = {
			jobRef,
			plan,
			basis,
			draftId: frozen.draftId,
			runtime: frozen.runtime,
		};
		if (!plan.slots.length) {
			await discardInfoShotStaging(scope, jobRef);
			return { ...started, submitted: false };
		}
		const body = await buildInfoShotPlayBody(scope, {
			jobRef,
			frozen,
			slots: plan.slots,
			callbackUrl: input.callbackUrl,
			secret: player.secret,
		});
		await submitInfoShotPlay(body, player);
		return { ...started, submitted: true };
	} catch (e) {
		await discardInfoShotStaging(scope, jobRef).catch(() => undefined);
		throw e;
	}
}

// ── the report ──────────────────────────────────────────────────────────────────────────────────

/** The part of the player's report this module reads (`playInfoShots.mjs`). */
export interface InfoShotReport {
	slots?: {
		scenario?: unknown;
		screen?: unknown;
		block?: unknown;
		ok?: unknown;
		reason?: unknown;
	}[];
}

export interface InfoShotApplySummary {
	taken: {
		block: string;
		key: string;
		scenario: string;
		screen: string;
		w: number;
		h: number;
		bytes: number;
	}[];
	skipped: { block: string; scenario: string; screen: string; reason: string }[];
	/** Keys an earlier application of this report already stored: nothing was written for them. */
	unchanged: string[];
}

const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * Apply the player's report: for each slot it took, read the staged WebP, run the checks an upload
 * gets (`checkInfoShot`: type by bytes, size, edge, not animated; and it must BE a WebP, the type
 * its key claims), store it as `info-shots/auto-<slug>.webp`, record `{ source: 'capture', block,
 * scenario, screen, capturedAt, basis, w, h, bytes }` in the index through its compare-and-swap
 * write, and finally delete the staging folder. A recapture of the same rule replaces its file in
 * place. Idempotent: a second application finds the staging gone, and a slot whose index entry
 * already records this block, scenario, screen and basis is `unchanged`; nothing is written.
 * Never reads a key the report names — the staged key is derived from scenario and screen.
 */
export async function applyInfoShotReport(
	scope: InfoShotScope,
	jobRef: string,
	report: InfoShotReport,
	options: { basis: string; now?: () => Date },
): Promise<InfoShotApplySummary> {
	const { clientKey, projectKey } = scope;
	const summary: InfoShotApplySummary = { taken: [], skipped: [], unchanged: [] };
	const { doc: before } = await loadInfoShots(clientKey, projectKey);
	const capturedAt = (options.now?.() ?? new Date()).toISOString();
	const stored: {
		key: string;
		entry: InfoShotEntry;
		row: InfoShotApplySummary['taken'][number];
	}[] = [];
	const seen = new Set<string>();
	const written = new Map<string, Uint8Array>();

	for (const slot of report.slots ?? []) {
		const scenario = text(slot.scenario, 64);
		const screen = text(slot.screen, 64);
		const block = text(slot.block, 80);
		const row = { block, scenario, screen };
		if (!SCENARIO.test(scenario) || !SCENARIO.test(screen) || !BLOCK.test(block)) continue;
		if (slot.ok !== true) {
			summary.skipped.push({ ...row, reason: text(slot.reason) || 'the player did not take it' });
			continue;
		}
		const key = infoShotAutoKey(block);
		if (seen.has(key)) {
			summary.skipped.push({
				...row,
				reason: 'another slot of this report pictures the same rule',
			});
			continue;
		}
		seen.add(key);
		const staged = await getObjectBytes(infoShotStagedKey(scope, jobRef, scenario, screen));
		const known = before.shots[key];
		if (!staged) {
			if (
				known?.source === 'capture' &&
				known.block === block &&
				known.scenario === scenario &&
				known.screen === screen &&
				known.basis === options.basis
			) {
				summary.unchanged.push(key);
			} else {
				summary.skipped.push({ ...row, reason: 'the staged picture is gone' });
			}
			continue;
		}
		if (known && known.source !== 'capture') {
			summary.skipped.push({ ...row, reason: 'an uploaded image already holds that key' });
			continue;
		}
		try {
			const header = checkInfoShot(staged.body);
			if (header.type !== 'webp') {
				throw new InfoShotRefusal(415, 'not_webp', 'A captured picture is a WebP.');
			}
			await putObjectBytes(infoShotKey(clientKey, projectKey, key), staged.body, 'image/webp');
			written.set(key, staged.body);
			stored.push({
				key,
				entry: {
					w: header.w,
					h: header.h,
					bytes: staged.body.length,
					source: 'capture',
					block,
					scenario,
					screen,
					capturedAt,
					basis: options.basis,
				},
				row: { ...row, key, w: header.w, h: header.h, bytes: staged.body.length },
			});
		} catch (e) {
			if (!(e instanceof InfoShotRefusal)) throw e;
			summary.skipped.push({ ...row, reason: e.message });
		}
	}

	if (stored.length) {
		const refused = new Set<string>();
		await updateInfoShots(clientKey, projectKey, (shots) => {
			refused.clear();
			for (const { key, entry } of stored) {
				if (!(key in shots) && Object.keys(shots).length >= INFO_IMAGE_MAX_COUNT) refused.add(key);
				else shots[key] = entry;
			}
		});
		for (const { key, row } of stored) {
			if (!refused.has(key)) {
				// An author deleting this picture meanwhile removes its entry, then its file: when the
				// entry was written back after that, the file the index now names is put back too
				// (`removeInfoShot` covers the other order).
				const objectKey = infoShotKey(clientKey, projectKey, key);
				const bytes = written.get(key);
				if (bytes && !(await headObject(objectKey))) {
					await putObjectBytes(objectKey, bytes, 'image/webp');
				}
				summary.taken.push(row);
				continue;
			}
			await deleteObjects([infoShotKey(clientKey, projectKey, key)]);
			summary.skipped.push({
				block: row.block,
				scenario: row.scenario,
				screen: row.screen,
				reason: `a project holds at most ${INFO_IMAGE_MAX_COUNT} info images`,
			});
		}
	}
	await discardInfoShotStaging(scope, jobRef);
	return summary;
}
