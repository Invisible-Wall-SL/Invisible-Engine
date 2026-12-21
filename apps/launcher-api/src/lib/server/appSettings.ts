import { and, eq } from 'drizzle-orm';
import {
	budgetFromSetting,
	DIRECTOR_REPAIR_BUDGET_DEFAULT_USD,
	DIRECTOR_REPAIR_BUDGET_KEY,
	DIRECTOR_RUN_BUDGET_DEFAULT_USD,
	DIRECTOR_RUN_BUDGET_KEY,
} from 'director-costs';
import { getDb } from './db';
import { appSettings } from './db/schema';
import { ENV } from './env';

/** Settings key for the shared build/deploy token (overrides `EDITOR_DOC_SECRET`). */
export const DEPLOY_TOKEN_KEY = 'deployToken';
/** The shortest deploy token an admin may set (by hand in /admin, or from the desktop Key Vault). */
export const MIN_DEPLOY_TOKEN = 16;

/** Settings key: whether the ComfyUI R&D pod idle auto-stop watchdog is enabled ('1'/'0'). */
export const RUNPOD_IDLE_ENABLED_KEY = 'runpodIdleEnabled';
/** Settings key: minutes of no activity before the idle watchdog stops the pod. */
export const RUNPOD_IDLE_MINUTES_KEY = 'runpodIdleMinutes';
/** Default idle window (minutes) when the admin hasn't set one. */
export const RUNPOD_IDLE_MINUTES_DEFAULT = 20;
/**
 * Settings key: the admin-managed ComfyUI R&D pod FLEET, JSON `[{id,label}, …]`.
 * Each entry is a RunPod pod (different GPU card) the artist can pick from; the pod's
 * ComfyUI URL is DERIVED from its id (`podUrl` in `runpod.ts`), not stored. Empty/unset
 * falls back to the legacy single-pod env path (`RUNPOD_POD_ID`).
 */
export const RUNPOD_PODS_KEY = 'runpodPods';

/**
 * Settings key: days a PENDING Director key's mockups may sit untouched, with no project and no
 * run, before the Admin sweep clears them (`director/mockupCleanup.ts`). Launcher-only: the worker
 * has no R2 access and never sweeps.
 */
export const DIRECTOR_PENDING_MOCKUP_DAYS_KEY = 'DIRECTOR_PENDING_MOCKUP_DAYS';
export const DIRECTOR_PENDING_MOCKUP_DAYS_DEFAULT = 14;
export const DIRECTOR_PENDING_MOCKUP_DAYS_MIN = 1;
export const DIRECTOR_PENDING_MOCKUP_DAYS_MAX = 365;

/**
 * Settings keys for fix runs on pipeline bugs (ADR-0013). Launcher-only: the launcher hands the
 * per-run cap to the job with its brief, and refuses a start past the other two.
 *  - `PIPELINE_FIX_BUDGET_USD`: one build run's cap, bounded like a Director run's;
 *  - `PIPELINE_DIAGNOSE_BUDGET_USD`: one diagnose run's cap (ADR-0014), bounded the same way;
 *  - `PIPELINE_MERGE_MAIN_BUDGET_USD`: one Resolve conflict run's cap (ADR-0015 §4); its spend counts
 *    toward the monthly ceiling below;
 *  - `PIPELINE_FIX_MONTHLY_USD`: the calendar month's (UTC) ceiling on fix-run spend — it refuses
 *    new starts, never stops a live run;
 *  - `PIPELINE_FIX_MAX_LIVE`: how many runs may be live at once, over every bug.
 */
export const PIPELINE_FIX_BUDGET_KEY = 'PIPELINE_FIX_BUDGET_USD';
export const PIPELINE_FIX_BUDGET_DEFAULT_USD = 15;
export const PIPELINE_DIAGNOSE_BUDGET_KEY = 'PIPELINE_DIAGNOSE_BUDGET_USD';
export const PIPELINE_DIAGNOSE_BUDGET_DEFAULT_USD = 5;
export const PIPELINE_MERGE_MAIN_BUDGET_KEY = 'PIPELINE_MERGE_MAIN_BUDGET_USD';
export const PIPELINE_MERGE_MAIN_BUDGET_DEFAULT_USD = 6;
export const PIPELINE_FIX_MONTHLY_KEY = 'PIPELINE_FIX_MONTHLY_USD';
export const PIPELINE_FIX_MONTHLY_DEFAULT_USD = 150;
export const PIPELINE_FIX_MONTHLY_MIN_USD = 1;
export const PIPELINE_FIX_MONTHLY_MAX_USD = 5000;
export const PIPELINE_FIX_MAX_LIVE_KEY = 'PIPELINE_FIX_MAX_LIVE';
export const PIPELINE_FIX_MAX_LIVE_DEFAULT = 2;
export const PIPELINE_FIX_MAX_LIVE_MIN = 1;
export const PIPELINE_FIX_MAX_LIVE_MAX = 10;

// The Director budget and pricing keys and the cap's clamp are shared with the worker, which reads
// the same settings (ADR-0006).
export {
	clampDirectorBudget,
	DIRECTOR_PRICING_OVERRIDE_KEY,
	DIRECTOR_REPAIR_BUDGET_DEFAULT_USD,
	DIRECTOR_REPAIR_BUDGET_KEY,
	DIRECTOR_RUN_BUDGET_DEFAULT_USD,
	DIRECTOR_RUN_BUDGET_KEY,
	DIRECTOR_RUN_BUDGET_MAX_USD,
	DIRECTOR_RUN_BUDGET_MIN_USD,
} from 'director-costs';

/**
 * Read a single app setting's value, or `undefined` when unset. The value may be
 * a SECRET — only call from server code behind an admin/capability gate; never
 * surface it through a non-admin route.
 */
export async function getAppSetting(key: string): Promise<string | undefined> {
	const [row] = await getDb()
		.select({ value: appSettings.value })
		.from(appSettings)
		.where(eq(appSettings.key, key));
	return row?.value;
}

/** Upsert an app setting, recording the admin who set it. */
export async function setAppSetting(key: string, value: string, userId: string): Promise<void> {
	await getDb()
		.insert(appSettings)
		.values({ key, value, updatedBy: userId })
		.onConflictDoUpdate({
			target: appSettings.key,
			set: { value, updatedAt: new Date(), updatedBy: userId },
		});
}

/**
 * Write `value` only if the setting still holds `expected` (`undefined` = still absent). Returns
 * false when someone else changed it first, so a read-modify-write caller re-reads and retries
 * instead of dropping that change.
 */
export async function compareAndSetAppSetting(
	key: string,
	expected: string | undefined,
	value: string,
	userId: string,
): Promise<boolean> {
	if (expected === undefined) {
		const inserted = await getDb()
			.insert(appSettings)
			.values({ key, value, updatedBy: userId })
			.onConflictDoNothing()
			.returning({ key: appSettings.key });
		return inserted.length > 0;
	}
	const updated = await getDb()
		.update(appSettings)
		.set({ value, updatedAt: new Date(), updatedBy: userId })
		.where(and(eq(appSettings.key, key), eq(appSettings.value, expected)))
		.returning({ key: appSettings.key });
	return updated.length > 0;
}

/** Remove an app setting, so its reader falls back to the default. */
export async function deleteAppSetting(key: string): Promise<void> {
	await getDb().delete(appSettings).where(eq(appSettings.key, key));
}

/**
 * The effective shared build/deploy token: the DB-managed value if an admin has
 * set one, else the `EDITOR_DOC_SECRET` env var (the bootstrap default/fallback,
 * so today's prod keeps working with no DB row). `undefined`/empty when neither
 * is configured. Never log the result. A per-request DB read is intentional —
 * keep it simple; rotations take effect immediately for new builds.
 *
 * Fails SAFE: a DB read error (most importantly the `app_settings` table not yet
 * existing — there is no auto-migrate on deploy, so the new code can ship before
 * migration 0009 is applied) falls back to the env var instead of throwing, so
 * the token gates keep working through the deploy→migrate window. Logs the error
 * (never the token).
 */
export async function getDeployToken(): Promise<string | undefined> {
	try {
		const fromDb = await getAppSetting(DEPLOY_TOKEN_KEY);
		if (fromDb) return fromDb;
	} catch (err) {
		console.warn(
			'[appSettings] deploy-token DB read failed — falling back to EDITOR_DOC_SECRET ' +
				'(is migration 0009 / app_settings applied?):',
			err instanceof Error ? err.message : err,
		);
	}
	return ENV.EDITOR_DOC_SECRET || undefined;
}

/**
 * The effective ComfyUI R&D pod idle auto-stop config: `{ enabled, minutes }`. Idle is
 * OFF unless an admin has enabled it; the window defaults to `RUNPOD_IDLE_MINUTES_DEFAULT`
 * (20) and is clamped to a sane floor. Fails SAFE — a DB read error (e.g. `app_settings`
 * not yet migrated) degrades to disabled so the watchdog never acts on garbage. Never throws.
 */
export async function getRunpodIdleConfig(): Promise<{ enabled: boolean; minutes: number }> {
	try {
		const [enabledRaw, minutesRaw] = await Promise.all([
			getAppSetting(RUNPOD_IDLE_ENABLED_KEY),
			getAppSetting(RUNPOD_IDLE_MINUTES_KEY),
		]);
		const enabled = enabledRaw === '1';
		const parsed = Number(minutesRaw);
		const minutes =
			Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : RUNPOD_IDLE_MINUTES_DEFAULT;
		return { enabled, minutes };
	} catch (err) {
		console.warn(
			'[appSettings] runpod idle-config DB read failed — treating idle auto-stop as disabled:',
			err instanceof Error ? err.message : err,
		);
		return { enabled: false, minutes: RUNPOD_IDLE_MINUTES_DEFAULT };
	}
}

/**
 * The Invisible Director per-run budget cap in USD (`DIRECTOR_RUN_BUDGET_USD`). Defaults to
 * `DIRECTOR_RUN_BUDGET_DEFAULT_USD` (25) when unset or unparseable, and is clamped to the
 * min/max above. A run copies this at start, so a change here never moves a running run.
 * Fails SAFE — a DB read error degrades to the default, never to "no cap". Never throws.
 */
export async function getDirectorRunBudget(): Promise<number> {
	try {
		return budgetFromSetting(await getAppSetting(DIRECTOR_RUN_BUDGET_KEY));
	} catch (err) {
		console.warn(
			'[appSettings] director budget DB read failed — using the default cap:',
			err instanceof Error ? err.message : err,
		);
		return DIRECTOR_RUN_BUDGET_DEFAULT_USD;
	}
}

/**
 * The cap of a game repair run in USD (`DIRECTOR_REPAIR_BUDGET_USD`, ADR-0012), bounded like the
 * run cap, default `DIRECTOR_REPAIR_BUDGET_DEFAULT_USD`. A repair run copies it at start. Fails
 * SAFE to the default and never throws, as {@link getDirectorRunBudget} does.
 */
export async function getDirectorRepairBudget(): Promise<number> {
	try {
		return budgetFromSetting(
			await getAppSetting(DIRECTOR_REPAIR_BUDGET_KEY),
			DIRECTOR_REPAIR_BUDGET_DEFAULT_USD,
		);
	} catch (err) {
		console.warn(
			'[appSettings] director repair budget DB read failed — using the default cap:',
			err instanceof Error ? err.message : err,
		);
		return DIRECTOR_REPAIR_BUDGET_DEFAULT_USD;
	}
}

/** A stored number within `[min, max]` (whole when `integer`); the fallback when unset or unparseable. */
function boundedSetting(
	raw: string | undefined,
	fallback: number,
	min: number,
	max: number,
	integer = false,
): number {
	if (raw == null || raw.trim() === '') return fallback;
	const n = Number(raw);
	if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) return fallback;
	return Math.min(max, Math.max(min, n));
}

/** Read one fix-run setting, failing SAFE to its default on a DB error. Never throws. */
async function fixRunSetting(
	key: string,
	read: (raw: string | undefined) => number,
	fallback: number,
): Promise<number> {
	try {
		return read(await getAppSetting(key));
	} catch (err) {
		console.warn(
			`[appSettings] ${key} DB read failed — using the default:`,
			err instanceof Error ? err.message : err,
		);
		return fallback;
	}
}

/** One fix run's cap in USD ({@link PIPELINE_FIX_BUDGET_KEY}), clamped like a Director run's. */
export function getPipelineFixBudget(): Promise<number> {
	return fixRunSetting(
		PIPELINE_FIX_BUDGET_KEY,
		(raw) => budgetFromSetting(raw, PIPELINE_FIX_BUDGET_DEFAULT_USD),
		PIPELINE_FIX_BUDGET_DEFAULT_USD,
	);
}

/** One diagnose run's cap in USD ({@link PIPELINE_DIAGNOSE_BUDGET_KEY}), clamped the same way. */
export function getPipelineDiagnoseBudget(): Promise<number> {
	return fixRunSetting(
		PIPELINE_DIAGNOSE_BUDGET_KEY,
		(raw) => budgetFromSetting(raw, PIPELINE_DIAGNOSE_BUDGET_DEFAULT_USD),
		PIPELINE_DIAGNOSE_BUDGET_DEFAULT_USD,
	);
}

/** One Resolve conflict run's cap in USD ({@link PIPELINE_MERGE_MAIN_BUDGET_KEY}), clamped the same way. */
export function getPipelineMergeMainBudget(): Promise<number> {
	return fixRunSetting(
		PIPELINE_MERGE_MAIN_BUDGET_KEY,
		(raw) => budgetFromSetting(raw, PIPELINE_MERGE_MAIN_BUDGET_DEFAULT_USD),
		PIPELINE_MERGE_MAIN_BUDGET_DEFAULT_USD,
	);
}

/** The month's fix-run ceiling in USD ({@link PIPELINE_FIX_MONTHLY_KEY}). */
export function getPipelineFixMonthlyCap(): Promise<number> {
	return fixRunSetting(
		PIPELINE_FIX_MONTHLY_KEY,
		(raw) =>
			boundedSetting(
				raw,
				PIPELINE_FIX_MONTHLY_DEFAULT_USD,
				PIPELINE_FIX_MONTHLY_MIN_USD,
				PIPELINE_FIX_MONTHLY_MAX_USD,
			),
		PIPELINE_FIX_MONTHLY_DEFAULT_USD,
	);
}

/** How many fix runs may be live at once ({@link PIPELINE_FIX_MAX_LIVE_KEY}), a whole number. */
export function getPipelineFixMaxLive(): Promise<number> {
	return fixRunSetting(
		PIPELINE_FIX_MAX_LIVE_KEY,
		(raw) =>
			boundedSetting(
				raw,
				PIPELINE_FIX_MAX_LIVE_DEFAULT,
				PIPELINE_FIX_MAX_LIVE_MIN,
				PIPELINE_FIX_MAX_LIVE_MAX,
				true,
			),
		PIPELINE_FIX_MAX_LIVE_DEFAULT,
	);
}

/**
 * The pending-mockup retention in days ({@link DIRECTOR_PENDING_MOCKUP_DAYS_KEY}): the stored whole
 * number within min/max, else the default. Fails SAFE to the default — never to a shorter window.
 * Never throws.
 */
export async function getDirectorPendingMockupDays(): Promise<number> {
	try {
		const days = Number(await getAppSetting(DIRECTOR_PENDING_MOCKUP_DAYS_KEY));
		return Number.isInteger(days) &&
			days >= DIRECTOR_PENDING_MOCKUP_DAYS_MIN &&
			days <= DIRECTOR_PENDING_MOCKUP_DAYS_MAX
			? days
			: DIRECTOR_PENDING_MOCKUP_DAYS_DEFAULT;
	} catch (err) {
		console.warn(
			'[appSettings] pending-mockup retention DB read failed — using the default:',
			err instanceof Error ? err.message : err,
		);
		return DIRECTOR_PENDING_MOCKUP_DAYS_DEFAULT;
	}
}

/**
 * The admin-managed ComfyUI R&D pod FLEET (`runpodPods` = JSON `[{id,label}, …]`).
 * Fails SAFE — missing/blank value, malformed JSON, a non-array, or a DB read error all
 * degrade to `[]` (the caller then falls back to the legacy single-pod env path). Bad
 * entries (missing id) are dropped; a blank label defaults to the id. Never throws.
 */
/**
 * A pod id as RunPod issues them. It goes into the pod's proxy host name and the RunPod API
 * calls, so anything else is refused when the fleet is saved and dropped when it is read.
 */
export function isValidRunpodPodId(id: string): boolean {
	return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

export async function getRunpodPods(): Promise<{ id: string; label: string }[]> {
	try {
		const raw = await getAppSetting(RUNPOD_PODS_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed
			.map((p) => (p && typeof p === 'object' ? (p as Record<string, unknown>) : {}))
			.filter((p) => typeof p.id === 'string' && isValidRunpodPodId(p.id.trim()))
			.map((p) => {
				const id = (p.id as string).trim();
				const label = typeof p.label === 'string' && p.label.trim() ? p.label.trim() : id;
				return { id, label };
			});
	} catch (err) {
		console.warn(
			'[appSettings] runpodPods read/parse failed — treating fleet as empty:',
			err instanceof Error ? err.message : err,
		);
		return [];
	}
}
