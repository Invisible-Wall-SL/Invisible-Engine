import { randomBytes } from 'node:crypto';
import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	ADMIN_PANEL_CAPABILITY,
	CAPABILITIES,
	ROLES,
	TOOLS,
	ROLE_TOOLS,
	USER_CAPABILITIES,
	roleHasCapability,
	type Role,
} from '$lib/roles';
import { adminAccountDenial } from '$lib/accessRules';
import { isOwnerRole } from '$lib/launcherGates';
import { withAdminGuards } from '$lib/server/adminActions';
import { passwordLengthProblem } from '$lib/passwordPolicy';
import {
	hashPassword,
	revokeUserSessions,
	SESSION_COOKIE,
	sessionIdFromToken,
} from '$lib/server/auth';
import { getEngineBootSplash, setEngineBootSplash } from '$lib/server/bootSplash';
import { loadSharedSkeletonIndex } from '$lib/server/rig';
import { PromoteError, promoteRigToShared } from '$lib/server/sharedRigPromote';
import { BUILD_ID } from '$lib/server/buildId';
import { purgeEverything } from '$lib/server/cfPurge';
import { getDb } from '$lib/server/db';
import { sessions, users } from '$lib/server/db/schema';
import {
	isValidEmail,
	isValidRole,
	listUsers,
	normalizeEmail,
	requireAdminPanel,
	sessionOwner,
	sessionsForUser,
	userRole,
	wouldLeaveNoPermanentAdmin,
	wouldRemoveLastAdmin,
} from '$lib/server/admin';
import {
	clearRoleOverride,
	getAllRoleOverrides,
	setRoleOverride,
} from '$lib/server/roleToolAccess';
import {
	clearToolOverride,
	getToolOverridesFor,
	setToolOverride,
} from '$lib/server/userToolAccess';
import { deleteBugScreenshots } from '$lib/server/bugReports';
import {
	DEFAULT_PROJECT_KEY,
	createProject,
	deleteProject,
	grantProjectAccess,
	isValidProjectKey,
	listDeletedProjects,
	listProjects,
	projectAccessFor,
	projectExists,
	projectIsDeleted,
	projectKeyTaken,
	renameProject,
	restoreProject,
	revokeProjectAccess,
	setProjectDirectorTemplate,
	setProjectGameType,
	softDeleteProject,
} from '$lib/server/projects';
import { ProjectMoveError, moveProjectToClient, projectMoveMessage } from '$lib/server/projectMove';
import { PurgeUnsafeError, purgeProjectR2 } from '$lib/server/projectPurge';
import { ProjectFolderTakenError, UNASSIGNED_CLIENT } from '$lib/server/projectPaths';
import { selectableGameKinds } from '$lib/server/gameKinds';
import { rescaffoldMessage, scaffoldProject } from '$lib/server/projectScaffold';
import { bookOfCensus } from '$lib/server/bookOfCensus';
import {
	listOrphanedRuntimeGames,
	listOwnBundleGames,
	removeTestServerGame,
	setTestServerGameTableCapable,
	TABLE_CAPABLE_ENGINE,
	type OrphanedGame,
	type OwnBundleGame,
} from '$lib/server/testServerManifest';
import { postTestServerRefresh } from '$lib/server/testServerRefresh';
import {
	clientAccessFor,
	clientExists,
	clientProjectKeys,
	createClient,
	deleteClient,
	grantClientAccess,
	isValidClientKey,
	listClients,
	renameClient,
	revokeClientAccess,
} from '$lib/server/clients';
import {
	createGame,
	defaultGameUrl,
	deleteGame,
	gameExists,
	isValidGameKey,
	isValidGameUrl,
	listGames,
	listGamesOwnedByProject,
	renameGame,
	setGameProject,
	setGameUrl,
} from '$lib/server/games';
import { ENV } from '$lib/server/env';
import {
	DEPLOY_TOKEN_KEY,
	DIRECTOR_PENDING_MOCKUP_DAYS_DEFAULT,
	DIRECTOR_PENDING_MOCKUP_DAYS_KEY,
	DIRECTOR_PENDING_MOCKUP_DAYS_MAX,
	DIRECTOR_PENDING_MOCKUP_DAYS_MIN,
	DIRECTOR_PRICING_OVERRIDE_KEY,
	DIRECTOR_REPAIR_BUDGET_DEFAULT_USD,
	DIRECTOR_REPAIR_BUDGET_KEY,
	DIRECTOR_RUN_BUDGET_DEFAULT_USD,
	DIRECTOR_RUN_BUDGET_KEY,
	DIRECTOR_RUN_BUDGET_MAX_USD,
	DIRECTOR_RUN_BUDGET_MIN_USD,
	MIN_DEPLOY_TOKEN,
	PIPELINE_DIAGNOSE_BUDGET_DEFAULT_USD,
	PIPELINE_DIAGNOSE_BUDGET_KEY,
	PIPELINE_MERGE_MAIN_BUDGET_DEFAULT_USD,
	PIPELINE_MERGE_MAIN_BUDGET_KEY,
	PIPELINE_FIX_BUDGET_DEFAULT_USD,
	PIPELINE_FIX_BUDGET_KEY,
	PIPELINE_FIX_MAX_LIVE_DEFAULT,
	PIPELINE_FIX_MAX_LIVE_KEY,
	PIPELINE_FIX_MAX_LIVE_MAX,
	PIPELINE_FIX_MAX_LIVE_MIN,
	PIPELINE_FIX_MONTHLY_DEFAULT_USD,
	PIPELINE_FIX_MONTHLY_KEY,
	PIPELINE_FIX_MONTHLY_MAX_USD,
	PIPELINE_FIX_MONTHLY_MIN_USD,
	RUNPOD_IDLE_ENABLED_KEY,
	RUNPOD_IDLE_MINUTES_DEFAULT,
	RUNPOD_IDLE_MINUTES_KEY,
	RUNPOD_PODS_KEY,
	deleteAppSetting,
	getDeployToken,
	getDirectorPendingMockupDays,
	getDirectorRepairBudget,
	getDirectorRunBudget,
	getPipelineDiagnoseBudget,
	getPipelineMergeMainBudget,
	getPipelineFixBudget,
	getPipelineFixMaxLive,
	getPipelineFixMonthlyCap,
	getRunpodIdleConfig,
	getRunpodPods,
	isValidRunpodPodId,
	setAppSetting,
} from '$lib/server/appSettings';
import { getEffectiveFleet, podControlConfigured, podStop, probeFleet } from '$lib/server/runpod';
import { migrateFleetPod, relinkFleetPod, relinkOptions } from '$lib/server/podMigrate';
import {
	LAYOUT_PROFILE_DEFAULT_KEY,
	getGlobalLayoutProfile,
	setGlobalLayoutProfile,
} from '$lib/server/layoutProfile';
import { DEFAULT_LAYOUT_PROFILE } from 'engine-layout';
import { getCosts, invalidateCosts } from '$lib/server/costs';
import { parseCostImport } from '$lib/server/costs/importMonths';
import { importMonths, setMonthEur, setMonthUsd, TOTAL_KEY } from '$lib/server/costs/months';
import { isProviderId, type ProviderId } from '$lib/server/costs/types';
import { FILE_PRICING, getDirectorPricing } from '$lib/server/costs/pricingConfig';
import {
	KEPT_REASON_WORDS,
	sweepEndedRunDrafts,
	sweepPendingMockups,
} from '$lib/server/director/mockupCleanup';
import { mergePricing } from '$lib/server/costs/directorPricing';
import { clientKeyOf } from '$lib/server/projectLookup';
import type { Actions, PageServerLoad } from './$types';

/**
 * The refusal for an action on `targetId`'s account (and, for a role change, `newRole`), or
 * `null` to go ahead. See `adminAccountDenial`: only an actual admin may confer the admin role
 * or act on an admin's account.
 */
async function adminAccountRefusal(
	actor: NonNullable<App.Locals['user']>,
	action: string,
	targetId: string | null,
	newRole?: Role,
) {
	if (actor.role === 'admin') return null;
	const targetRole = targetId ? await userRole(targetId) : null;
	const denial = adminAccountDenial(actor.role, { targetRole, newRole });
	return denial ? fail(403, { action, error: denial }) : null;
}

function parseExpiry(raw: string): Date | null | undefined {
	const value = raw.trim();
	if (!value) return null; // cleared
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return undefined; // invalid
	return d;
}

/** Mask a secret to a non-reversible preview (`abcd…wxyz`). Never reveals the body. */
function maskToken(token: string): string {
	if (token.length <= 8) return '••••';
	return `${token.slice(0, 4)}…${token.slice(-4)}`;
}

/** Generate a strong URL-safe random deploy token (32 bytes ≈ 43 chars). */
function generateDeployToken(): string {
	return randomBytes(32).toString('base64url');
}

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdminPanel(locals, 'page');

	const userList = await listUsers();
	const overrides = await getToolOverridesFor(userList.map((u) => u.id));
	const roleOverrides = await getAllRoleOverrides();
	const projects = await listProjects();
	// Soft-deleted projects, shown in their own section so a delete is visibly
	// reversible and the permanent purge lives somewhere separate from the row grid.
	const deletedProjects = await listDeletedProjects();
	const projectAccess = await projectAccessFor(userList.map((u) => u.id));
	const clients = await listClients();
	const clientAccess = await clientAccessFor(userList.map((u) => u.id));
	const games = await listGames();
	const gameKinds = await selectableGameKinds();

	// Deploy-token status only — the raw secret is NEVER sent on load; it is masked
	// by default and revealed only on demand via the reveal/set/rotate actions.
	const deployToken = await getDeployToken();

	// The pipeline-wide layout-profile default (bucket set + selection rules) an admin
	// authors here. Non-secret — safe to send in full. `custom` distinguishes an
	// admin-set default from the coded fallback.
	const globalLayoutProfile = await getGlobalLayoutProfile();

	// The ENGINE boot mark (first pre-game splash, every game). Non-secret. The picker offers the
	// shared rig library — `_shared/spines/` only, because this mark is deliberately global and
	// must not be satisfiable by a per-project bundle. An empty list means nothing has been
	// published there yet, which the UI says explicitly rather than rendering an empty dropdown.
	const bootSplashEngine = await getEngineBootSplash();
	// The FULL index entry, not just a label: the live preview loads the skeleton client-side
	// through `/rig-viewer/file`, which addresses a bundle by `dir_b64` + the two filenames.
	const sharedRigBundles = (await loadSharedSkeletonIndex()).map((e) => ({
		folder: e.folder,
		name: e.name || e.folder,
		dir_b64: e.dir_b64,
		skeleton_file: e.skeleton_file,
		atlas_file: e.atlas_file,
		format: e.format,
	}));

	// ComfyUI R&D pod FLEET (RunPod): the admin-editable pod list + idle config + a live
	// per-pod status readout. The fleet is probed only when pod control is configured
	// (key present + non-empty fleet). Best-effort: the RunPod helpers are fail-safe, so
	// an unreadable status carries its reason (`statusReason`). `storedPods` is the raw `runpodPods` list the editor
	// binds to (empty when a legacy single-pod env is in use).
	const runpodConfigured = await podControlConfigured();
	const runpodIdle = await getRunpodIdleConfig();
	const runpodStored = await getRunpodPods();
	const runpodPods = runpodConfigured ? await probeFleet() : [];

	const [
		directorBudgetUsd,
		directorRepairBudgetUsd,
		directorPricing,
		directorPendingMockupDays,
		fixBudgetUsd,
		diagnoseBudgetUsd,
		mergeMainBudgetUsd,
		fixMonthlyUsd,
		fixMaxLive,
	] = await Promise.all([
		getDirectorRunBudget(),
		getDirectorRepairBudget(),
		getDirectorPricing(),
		getDirectorPendingMockupDays(),
		getPipelineFixBudget(),
		getPipelineDiagnoseBudget(),
		getPipelineMergeMainBudget(),
		getPipelineFixMonthlyCap(),
		getPipelineFixMaxLive(),
	]);

	// The own-bundle (desktop) entries of the test-server manifest, for the table-capable stamp
	// control, and the shared-runtime entries whose project is gone, for its remove control. A
	// failure is shown on that control, never fails the page.
	let ownBundleBuilds: { builds: OwnBundleGame[]; orphans: OrphanedGame[]; error: string | null };
	try {
		const [builds, orphans] = await Promise.all([
			listOwnBundleGames(),
			listOrphanedRuntimeGames(new Set(projects.map((p) => p.key))),
		]);
		ownBundleBuilds = { builds, orphans, error: null };
	} catch (e) {
		ownBundleBuilds = {
			builds: [],
			orphans: [],
			error: e instanceof Error ? e.message : String(e),
		};
	}

	return {
		currentUserId: locals.user!.id,
		// Whether the viewer holds the owner's role: the owner-only controls show only then.
		isOwner: isOwnerRole(locals.user!.role),
		users: userList,
		roles: ROLES,
		overrides,
		roleOverrides,
		tools: Object.values(TOOLS).map((t) => ({
			id: t.id,
			name: t.name,
			kind: t.kind,
			isNew: t.isNew,
		})),
		capabilities: CAPABILITIES,
		adminPanelCapability: ADMIN_PANEL_CAPABILITY,
		// Baseline (no-override) state for each managed capability per role, using
		// the canonical resolver so the matrix UI doesn't re-encode the defaults.
		capabilityDefaults: Object.fromEntries(
			ROLES.map((role) => [
				role,
				Object.fromEntries(CAPABILITIES.map((c) => [c.key, roleHasCapability(role, c.key)])),
			]),
		) as Record<string, Record<string, boolean>>,
		roleTools: ROLE_TOOLS,
		projects,
		deletedProjects,
		projectAccess,
		clients,
		clientAccess,
		games,
		gameKinds,
		defaultProjectKey: DEFAULT_PROJECT_KEY,
		gamesBaseUrl: ENV.GAMES_BASE_URL,
		ownBundleBuilds,
		tableCapableEngine: TABLE_CAPABLE_ENGINE,
		// The running deploy id (git SHA / timestamp) so an admin can confirm WHICH build is live —
		// the reference point for "am I on the latest?" when a change doesn't seem to show.
		buildId: BUILD_ID,
		// Whether the Cloudflare purge lever is usable (token + zone configured on this service).
		cfConfigured: !!(ENV.CF_API_TOKEN && ENV.CF_ZONE_ID),
		deployToken: {
			configured: !!deployToken,
			// A short masked preview so an admin can sanity-check WHICH token is live
			// without revealing it. Never the full value.
			masked: deployToken && isOwnerRole(locals.user!.role) ? maskToken(deployToken) : null,
		},
		bootSplash: {
			engine: bootSplashEngine ?? null,
			bundles: sharedRigBundles,
		},
		layoutProfile: {
			// The effective default sent to the editor: the admin-set one, else the coded default.
			profile: globalLayoutProfile ?? DEFAULT_LAYOUT_PROFILE,
			custom: !!globalLayoutProfile,
		},
		// Pipeline running costs. Deliberately NOT awaited — SvelteKit streams the
		// promise, so the admin page renders immediately and the Costs cards fill in
		// when the four provider APIs answer. Awaiting here would put up to a 20s
		// worst-case network wait in front of user management. `getCosts` never
		// rejects (every collector degrades to a card), so the stream can't error out.
		costs: getCosts(),
		runpod: {
			configured: runpodConfigured,
			idleEnabled: runpodIdle.enabled,
			idleMinutes: runpodIdle.minutes,
			idleDefaultMinutes: RUNPOD_IDLE_MINUTES_DEFAULT,
			// The raw admin-managed fleet the editor binds to (may be empty under legacy env).
			storedPods: runpodStored,
			// Live per-pod status readout across the effective fleet.
			pods: runpodPods.map((p) => ({
				id: p.id,
				label: p.label,
				status: p.status,
				ready: p.ready,
				statusReason: p.statusReason,
			})),
		},
		director: {
			budgetUsd: directorBudgetUsd,
			budgetDefaultUsd: DIRECTOR_RUN_BUDGET_DEFAULT_USD,
			budgetMinUsd: DIRECTOR_RUN_BUDGET_MIN_USD,
			budgetMaxUsd: DIRECTOR_RUN_BUDGET_MAX_USD,
			repairBudgetUsd: directorRepairBudgetUsd,
			repairBudgetDefaultUsd: DIRECTOR_REPAIR_BUDGET_DEFAULT_USD,
			pricing: directorPricing.pricing,
			pricingSource: directorPricing.source,
			pricingOverrideError: directorPricing.overrideError ?? null,
			pricingOverride: directorPricing.overrideRaw ?? '',
			pendingMockupDays: directorPendingMockupDays,
			pendingMockupDaysDefault: DIRECTOR_PENDING_MOCKUP_DAYS_DEFAULT,
			pendingMockupDaysMin: DIRECTOR_PENDING_MOCKUP_DAYS_MIN,
			pendingMockupDaysMax: DIRECTOR_PENDING_MOCKUP_DAYS_MAX,
		},
		pipelineFix: {
			budgetUsd: fixBudgetUsd,
			budgetDefaultUsd: PIPELINE_FIX_BUDGET_DEFAULT_USD,
			diagnoseBudgetUsd,
			diagnoseBudgetDefaultUsd: PIPELINE_DIAGNOSE_BUDGET_DEFAULT_USD,
			mergeMainBudgetUsd,
			mergeMainBudgetDefaultUsd: PIPELINE_MERGE_MAIN_BUDGET_DEFAULT_USD,
			monthlyUsd: fixMonthlyUsd,
			monthlyDefaultUsd: PIPELINE_FIX_MONTHLY_DEFAULT_USD,
			monthlyMinUsd: PIPELINE_FIX_MONTHLY_MIN_USD,
			monthlyMaxUsd: PIPELINE_FIX_MONTHLY_MAX_USD,
			maxLive: fixMaxLive,
			maxLiveDefault: PIPELINE_FIX_MAX_LIVE_DEFAULT,
			maxLiveMin: PIPELINE_FIX_MAX_LIVE_MIN,
			maxLiveMax: PIPELINE_FIX_MAX_LIVE_MAX,
		},
	};
};

// Owner-only actions and the audit log are applied around the whole table: see withAdminGuards.
export const actions = withAdminGuards({
	createUser: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const email = normalizeEmail(String(data.get('email') ?? ''));
		const name = String(data.get('name') ?? '').trim() || null;
		const role = String(data.get('role') ?? '');
		const password = String(data.get('password') ?? '');

		if (!isValidEmail(email)) return fail(400, { action: 'createUser', error: 'Invalid email.' });
		if (!isValidRole(role)) return fail(400, { action: 'createUser', error: 'Invalid role.' });
		const refused = await adminAccountRefusal(admin, 'createUser', null, role);
		if (refused) return refused;
		const tooShort = passwordLengthProblem(password);
		if (tooShort) return fail(400, { action: 'createUser', error: tooShort });

		const db = getDb();
		const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
		if (existing) return fail(400, { action: 'createUser', error: 'Email already in use.' });

		await db
			.insert(users)
			.values({ email, name, role, passwordHash: await hashPassword(password) });
		return { action: 'createUser', ok: `Created ${email}.` };
	},

	setRole: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const role = String(data.get('role') ?? '');

		if (!isValidRole(role)) return fail(400, { action: 'setRole', error: 'Invalid role.' });
		const refused = await adminAccountRefusal(admin, 'setRole', userId, role);
		if (refused) return refused;
		if (userId === admin.id && role !== 'admin') {
			return fail(400, { action: 'setRole', error: 'You cannot demote your own account.' });
		}
		if (role !== 'admin' && (await wouldRemoveLastAdmin(userId))) {
			return fail(400, { action: 'setRole', error: 'Cannot demote the last admin.' });
		}

		await getDb().update(users).set({ role }).where(eq(users.id, userId));
		return { action: 'setRole', ok: 'Role updated.' };
	},

	setActive: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const active = data.get('active') === 'true';
		const refused = await adminAccountRefusal(admin, 'setActive', userId);
		if (refused) return refused;

		if (userId === admin.id && !active) {
			return fail(400, { action: 'setActive', error: 'You cannot disable your own account.' });
		}
		if (!active && (await wouldRemoveLastAdmin(userId))) {
			return fail(400, { action: 'setActive', error: 'Cannot disable the last admin.' });
		}

		await getDb().update(users).set({ active }).where(eq(users.id, userId));
		// Disabling kills the user's sessions immediately.
		if (!active) await revokeUserSessions(userId);
		return { action: 'setActive', ok: active ? 'User enabled.' : 'User disabled.' };
	},

	setExpiry: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const expiresAt = parseExpiry(String(data.get('expiresAt') ?? ''));
		const refused = await adminAccountRefusal(admin, 'setExpiry', userId);
		if (refused) return refused;

		if (expiresAt === undefined) {
			return fail(400, { action: 'setExpiry', error: 'Invalid date.' });
		}
		const expiringInPast = expiresAt !== null && expiresAt.getTime() < Date.now();
		if (userId === admin.id && expiringInPast) {
			return fail(400, { action: 'setExpiry', error: 'You cannot expire your own account.' });
		}
		if (expiringInPast && (await wouldRemoveLastAdmin(userId))) {
			return fail(400, { action: 'setExpiry', error: 'Cannot expire the last admin.' });
		}
		// A date still to come is the same lockout, later: nobody is left to clear it once it passes.
		if (expiresAt !== null && (await wouldLeaveNoPermanentAdmin(userId))) {
			return fail(400, {
				action: 'setExpiry',
				error: "At least one admin must have no expiry date. Clear another admin's expiry first.",
			});
		}

		await getDb().update(users).set({ expiresAt }).where(eq(users.id, userId));
		return { action: 'setExpiry', ok: expiresAt ? 'Expiry set.' : 'Expiry cleared.' };
	},

	resetPassword: async ({ request, locals, cookies }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const password = String(data.get('password') ?? '');
		const refused = await adminAccountRefusal(admin, 'resetPassword', userId);
		if (refused) return refused;

		const tooShort = passwordLengthProblem(password);
		if (tooShort) return fail(400, { action: 'resetPassword', error: tooShort });

		await getDb()
			.update(users)
			.set({ passwordHash: await hashPassword(password) })
			.where(eq(users.id, userId));
		// A reset ends every session signed in with the old password — all but the admin's own
		// when they reset themselves.
		const keep = userId === admin.id ? await sessionIdFromToken(cookies.get(SESSION_COOKIE)) : null;
		await revokeUserSessions(userId, keep);
		return { action: 'resetPassword', ok: 'Password reset; existing sessions signed out.' };
	},

	setToolAccess: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const refused = await adminAccountRefusal(admin, 'setToolAccess', userId);
		if (refused) return refused;
		const toolKey = String(data.get('toolKey') ?? '');
		// 'grant' | 'revoke' | 'default'
		const mode = String(data.get('mode') ?? '');

		// A tool, or one of the few capabilities set per user (bug triage, starting fix runs).
		if (!Object.hasOwn(TOOLS, toolKey) && !USER_CAPABILITIES.includes(toolKey)) {
			return fail(400, { action: 'setToolAccess', error: 'Unknown tool.' });
		}

		if (mode === 'default') await clearToolOverride(userId, toolKey);
		else if (mode === 'grant') await setToolOverride(userId, toolKey, true);
		else if (mode === 'revoke') await setToolOverride(userId, toolKey, false);
		else return fail(400, { action: 'setToolAccess', error: 'Invalid mode.' });

		return { action: 'setToolAccess', ok: 'Tool access updated.' };
	},

	setRoleToolAccess: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const role = String(data.get('role') ?? '');
		const toolKey = String(data.get('toolKey') ?? '');
		// 'grant' | 'revoke' | 'default'
		const mode = String(data.get('mode') ?? '');

		if (!isValidRole(role))
			return fail(400, { action: 'setRoleToolAccess', error: 'Invalid role.' });
		const denial = adminAccountDenial(admin.role, { targetRole: role });
		if (denial) return fail(403, { action: 'setRoleToolAccess', error: denial });

		const isCapability = CAPABILITIES.some((c) => c.key === toolKey);
		if (!isCapability && !Object.hasOwn(TOOLS, toolKey)) {
			return fail(400, { action: 'setRoleToolAccess', error: 'Unknown tool.' });
		}

		// Lockout safety: the built-in admin role always keeps the admin panel.
		if (toolKey === ADMIN_PANEL_CAPABILITY && role === 'admin' && mode === 'revoke') {
			return fail(400, {
				action: 'setRoleToolAccess',
				error: 'The admin role always has admin-panel access.',
			});
		}

		if (mode === 'default') await clearRoleOverride(role, toolKey);
		else if (mode === 'grant') await setRoleOverride(role, toolKey, true);
		else if (mode === 'revoke') await setRoleOverride(role, toolKey, false);
		else return fail(400, { action: 'setRoleToolAccess', error: 'Invalid mode.' });

		return { action: 'setRoleToolAccess', ok: 'Role access updated.' };
	},

	createProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '')
			.toLowerCase()
			.trim();
		const name = String(data.get('name') ?? '').trim();
		const rawClient = String(data.get('clientKey') ?? '').trim();
		const clientKey = rawClient === '' ? null : rawClient;
		const rawGameType = String(data.get('gameType') ?? '').trim();

		if (!isValidProjectKey(key)) {
			return fail(400, {
				action: 'createProject',
				error: 'Key must match a-z, 0-9, _ or - (max 64).',
			});
		}
		if (!name) return fail(400, { action: 'createProject', error: 'Name is required.' });
		// §21.6: validate against the SAME union the picker offers — built-ins + the
		// current custom kind ids (resolved server-side, never a client-only const).
		const known = new Set((await selectableGameKinds()).map((k) => k.id));
		if (rawGameType !== '' && !known.has(rawGameType)) {
			return fail(400, { action: 'createProject', error: 'Unknown game kind.' });
		}
		if (await projectExists(key)) {
			return fail(400, { action: 'createProject', error: 'A project with that key exists.' });
		}
		// A tombstoned key is still a primary key, so inserting over it would 500. Name the
		// real reason and the two ways out instead.
		if (await projectKeyTaken(key)) {
			return fail(400, {
				action: 'createProject',
				error: `"${key}" is a deleted project. Restore it, or purge it to free the key.`,
			});
		}
		if (clientKey !== null && !(await clientExists(clientKey))) {
			return fail(400, { action: 'createProject', error: 'Unknown client.' });
		}

		try {
			await createProject(key, name, clientKey, rawGameType !== '' ? rawGameType : undefined);
		} catch (e) {
			if (e instanceof ProjectFolderTakenError) {
				return fail(400, { action: 'createProject', error: e.message });
			}
			throw e;
		}
		// A new Hold and Win game is the plain template, as Game Maker creates it (bonus-games §0).
		await scaffoldProject(clientKey ?? UNASSIGNED_CLIENT, key, { holdAndWinJackpots: 'on' });
		return { action: 'createProject', ok: `Created project ${key}.` };
	},

	/**
	 * The Book-of census (`docs/design/book-feature.md` §7 Phase 7): read-only proof that no
	 * project, manifest entry, editor template or pending republish of the retired kind is left.
	 */
	bookOfCensus: async ({ locals }) => {
		await requireAdminPanel(locals, 'page');
		return { action: 'bookOfCensus' as const, census: await bookOfCensus() };
	},

	/**
	 * Set or clear the `tableCapable` stamp on a desktop build's test-server manifest entry
	 * (book-feature Phase 6, §6 step 5) — what `publish-game-via-portal.mjs --table-capable` does,
	 * without a command line. Desktop launcher v1.0.69 claims it on register-game itself. Admin-only.
	 * The form sends the entry's `updatedAt` as listed: a build republished since is refused (409),
	 * never stamped blind. A desktop ☁ Publish without the claim clears the stamp again.
	 */
	setTableCapable: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const value = String(data.get('value') ?? '');
		if (!isValidGameKey(key) || (value !== 'set' && value !== 'clear')) {
			return fail(400, { action: 'setTableCapable', error: 'Unknown game or stamp value.' });
		}
		const outcome = await setTestServerGameTableCapable(key, {
			tableCapable: value === 'set',
			seenUpdatedAt: String(data.get('updatedAt') ?? ''),
		});
		const refusals: Partial<Record<typeof outcome, [number, string]>> = {
			'no-entry': [404, `"${key}" has no entry in the test-server manifest.`],
			runtime: [400, `"${key}" is served from the shared runtime: it is sold its bet table already.`], // prettier-ignore
			changed: [409, `"${key}" was republished since this page loaded (it may be another build). Reload, check it, and stamp again.`], // prettier-ignore
		};
		const refused = refusals[outcome];
		if (refused) return fail(refused[0], { action: 'setTableCapable', error: refused[1] });
		if (outcome === 'unchanged') {
			return { action: 'setTableCapable', ok: `"${key}" was already ${value === 'set' ? 'stamped' : 'unstamped'}.` }; // prettier-ignore
		}
		// The test server reads the stamp on its next hydrate; poke it, best-effort and time-boxed (as
		// register-game does) — the stamp is durable in R2 either way.
		const refreshed = await postTestServerRefresh({ signal: AbortSignal.timeout(5_000) }).then(
			(res) => res.ok,
			() => false,
		);
		return {
			action: 'setTableCapable',
			ok:
				`${outcome === 'stamped' ? 'Stamped' : 'Cleared'} "${key}" table-capable. ` +
				(refreshed
					? 'The test server is re-reading its manifest.'
					: 'The test server refresh did not answer: it picks the stamp up on its next refresh.'),
		};
	},

	/**
	 * Retire a desktop build, or the entry a deleted project left behind: take it out of the
	 * test-server manifest, so the test server stops serving it, and delete its portal card.
	 * Admin-only. A desktop build's bundle stays in R2 and a desktop ☁ Publish of the key brings it
	 * back. The form sends the entry's `updatedAt` as listed, so a game republished since is refused
	 * (409), never removed blind.
	 */
	removeTestServerGame: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		if (!isValidGameKey(key)) {
			return fail(400, { action: 'removeTestServerGame', error: 'Unknown game.' });
		}
		const live = new Set((await listProjects()).map((p) => p.key));
		const outcome = await removeTestServerGame(
			key,
			String(data.get('updatedAt') ?? ''),
			(project) => live.has(project),
		);
		const refusals: Partial<Record<typeof outcome, [number, string]>> = {
			'no-entry': [404, `"${key}" has no entry in the test-server manifest.`],
			runtime: [400, `"${key}" is served from the shared runtime: retire it from its project in Game Maker.`], // prettier-ignore
			changed: [409, `"${key}" was republished since this page loaded. Reload, check it, and remove again.`], // prettier-ignore
		};
		const refused = refusals[outcome];
		if (refused) return fail(refused[0], { action: 'removeTestServerGame', error: refused[1] });
		const card = await gameExists(key);
		if (card) await deleteGame(key);
		const refreshed = await postTestServerRefresh({ signal: AbortSignal.timeout(5_000) }).then(
			(res) => res.ok,
			() => false,
		);
		return {
			action: 'removeTestServerGame',
			ok:
				`Removed "${key}" from the test server${card ? ' and deleted its card' : ''}. ` +
				(refreshed
					? 'The test server is re-reading its manifest.'
					: 'The test server refresh did not answer: it stops serving the game on its next refresh.'),
		};
	},

	rescaffoldProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');

		if (!(await projectExists(key))) {
			return fail(400, { action: 'rescaffoldProject', error: 'Unknown project.' });
		}
		const clientKey = await clientKeyOf(key);
		const { gameType, replaced } = await scaffoldProject(clientKey, key);
		const done = rescaffoldMessage(key, gameType, replaced);
		if (gameType !== 'pack') return { action: 'rescaffoldProject', ok: done };
		// Loaded only for a pack project: its starter is large.
		const { starterUpdateMessage, updatePackStarter } =
			await import('$lib/server/packStarterUpdate');
		const update = starterUpdateMessage(await updatePackStarter(clientKey, key));
		return { action: 'rescaffoldProject', ok: [done, update].filter(Boolean).join(' ') };
	},

	renameProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const name = String(data.get('name') ?? '').trim();

		if (!name) return fail(400, { action: 'renameProject', error: 'Name is required.' });
		if (!(await projectExists(key))) {
			return fail(400, { action: 'renameProject', error: 'Unknown project.' });
		}

		await renameProject(key, name);
		return { action: 'renameProject', ok: 'Project renamed.' };
	},

	setDirectorTemplate: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '').trim();
		const on = data.get('on') === 'true';

		if (!(await projectExists(key))) {
			return fail(400, { action: 'setDirectorTemplate', error: 'Unknown project.' });
		}
		// Q1: a template is a game that already plays — Director re-themes it and never publishes.
		if (on && (await listGamesOwnedByProject(key)).length === 0) {
			return fail(400, {
				action: 'setDirectorTemplate',
				error: `${key} is not published. Publish it in Invisible Game Maker before marking it as a Director template.`,
			});
		}

		await setProjectDirectorTemplate(key, on);
		return {
			action: 'setDirectorTemplate',
			ok: on ? `${key} is a Director template.` : `${key} is no longer a Director template.`,
		};
	},

	setProjectGameType: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const gameType = String(data.get('gameType') ?? '').trim();

		if (!(await projectExists(key))) {
			return fail(400, { action: 'setProjectGameType', error: 'Unknown project.' });
		}
		// §21.6: accept any kind the picker offers — built-in or custom.
		const known = new Set((await selectableGameKinds()).map((k) => k.id));
		if (!known.has(gameType)) {
			return fail(400, { action: 'setProjectGameType', error: 'Unknown game kind.' });
		}

		await setProjectGameType(key, gameType);
		return { action: 'setProjectGameType', ok: `Set ${key} to ${gameType}.` };
	},

	deleteProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');

		if (key === DEFAULT_PROJECT_KEY) {
			return fail(400, {
				action: 'deleteProject',
				error: 'The default project cannot be deleted.',
			});
		}
		if (!(await projectExists(key))) {
			return fail(400, { action: 'deleteProject', error: 'Unknown project.' });
		}

		// SOFT delete. The row, its read token and every R2 object survive; the project
		// simply leaves every picker until it is restored or explicitly purged. Its games
		// are unregistered (they cannot work without it) and any session parked on it
		// drops back to the default.
		const unregistered = await softDeleteProject(key, new Date());
		const games = unregistered.length
			? ` Unregistered ${unregistered.length} game${unregistered.length === 1 ? '' : 's'}: ${unregistered.join(', ')}.`
			: '';
		return {
			action: 'deleteProject',
			ok: `Deleted ${key}. Its files are untouched — restore it below, or purge them permanently.${games}`,
		};
	},

	restoreProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');

		// Tombstoned specifically — "restoring" a live project would report success on
		// a no-op and read as though something had been recovered.
		if (!(await projectIsDeleted(key))) {
			return fail(400, { action: 'restoreProject', error: 'That project is not deleted.' });
		}
		await restoreProject(key);
		return {
			action: 'restoreProject',
			ok: `Restored ${key}. Its games were not re-registered — re-publish if you need them.`,
		};
	},

	/**
	 * The ONLY destructive path: erases every R2 object the project owns, then drops
	 * the row for good. Reachable only for an ALREADY soft-deleted project, so it can
	 * never be the button someone hits by accident on a live one.
	 */
	purgeProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		// The typed guard is enforced server-side too — a client-side-only guard is
		// decoration, and this action is unrecoverable.
		const typed = String(data.get('confirmKey') ?? '');

		if (key === DEFAULT_PROJECT_KEY) {
			return fail(400, { action: 'purgeProject', error: 'The default project cannot be purged.' });
		}
		if (typed !== key) {
			return fail(400, {
				action: 'purgeProject',
				error: `Type the project key exactly ("${key}") to purge it.`,
			});
		}
		if (!(await projectIsDeleted(key))) {
			return fail(400, {
				action: 'purgeProject',
				error: 'Only a deleted project can be purged. Delete it first.',
			});
		}

		let purged: { roots: string[]; deleted: number };
		try {
			// Resolves the owning client itself and re-runs BOTH refusal checks against
			// the roots it is about to delete — the dialog's preflight may be minutes old.
			purged = await purgeProjectR2(key);
		} catch (e) {
			if (e instanceof PurgeUnsafeError) {
				return fail(400, { action: 'purgeProject', error: e.message });
			}
			throw e;
		}
		const { gameBugs } = await deleteProject(key);
		await deleteBugScreenshots(gameBugs);
		return {
			action: 'purgeProject',
			ok: `Purged ${key}: ${purged.deleted} file${purged.deleted === 1 ? '' : 's'} deleted from ${purged.roots.join(' and ')}. This cannot be undone.`,
		};
	},

	setProjectAccess: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const projectKey = String(data.get('projectKey') ?? '');
		const grant = data.get('grant') === 'true';

		if (!userId) return fail(400, { action: 'setProjectAccess', error: 'Missing user.' });
		if (!(await projectExists(projectKey))) {
			return fail(400, { action: 'setProjectAccess', error: 'Unknown project.' });
		}

		if (grant) await grantProjectAccess(userId, projectKey);
		else await revokeProjectAccess(userId, projectKey);
		return { action: 'setProjectAccess', ok: 'Project access updated.' };
	},

	createClient: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '')
			.toLowerCase()
			.trim();
		const name = String(data.get('name') ?? '').trim();

		if (!isValidClientKey(key)) {
			return fail(400, {
				action: 'createClient',
				error: 'Key must match a-z, 0-9, _ or - (max 64).',
			});
		}
		if (!name) return fail(400, { action: 'createClient', error: 'Name is required.' });
		if (await clientExists(key)) {
			return fail(400, { action: 'createClient', error: 'A client with that key exists.' });
		}

		await createClient(key, name);
		return { action: 'createClient', ok: `Created client ${key}.` };
	},

	renameClient: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const name = String(data.get('name') ?? '').trim();

		if (!name) return fail(400, { action: 'renameClient', error: 'Name is required.' });
		if (!(await clientExists(key))) {
			return fail(400, { action: 'renameClient', error: 'Unknown client.' });
		}

		await renameClient(key, name);
		return { action: 'renameClient', ok: 'Client renamed.' };
	},

	deleteClient: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');

		if (!(await clientExists(key))) {
			return fail(400, { action: 'deleteClient', error: 'Unknown client.' });
		}

		// A project's files live under `<client>/<project>`, and the foreign key would set every
		// project of this client, deleted ones too, to no client: each would read an empty folder
		// under `unassigned`, or one another project already holds. Moving a project is the
		// Projects tab's own action, which checks the folder.
		const owned = await clientProjectKeys(key);
		if (owned.length > 0) {
			const shown = owned.slice(0, 8).map((p) => (p.deleted ? `${p.key} (deleted)` : p.key));
			const more = owned.length > shown.length ? ` and ${owned.length - shown.length} more` : '';
			return fail(400, {
				action: 'deleteClient',
				error: `${key} still has ${owned.length} project${owned.length === 1 ? '' : 's'}: ${shown.join(', ')}${more}. Move or purge them first.`,
			});
		}

		// Grants cascade.
		await deleteClient(key);
		return { action: 'deleteClient', ok: 'Client deleted.' };
	},

	assignProjectClient: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const projectKey = String(data.get('projectKey') ?? '');
		const raw = String(data.get('clientKey') ?? '');
		const clientKey = raw === '' ? null : raw;

		if (!(await projectExists(projectKey))) {
			return fail(400, { action: 'assignProjectClient', error: 'Unknown project.' });
		}
		if (clientKey !== null && !(await clientExists(clientKey))) {
			return fail(400, { action: 'assignProjectClient', error: 'Unknown client.' });
		}

		try {
			const result = await moveProjectToClient(projectKey, clientKey);
			return { action: 'assignProjectClient', ok: projectMoveMessage(projectKey, result) };
		} catch (e) {
			if (!(e instanceof ProjectFolderTakenError || e instanceof ProjectMoveError)) throw e;
			return fail(400, { action: 'assignProjectClient', error: e.message });
		}
	},

	setClientAccess: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		const clientKey = String(data.get('clientKey') ?? '');
		const grant = data.get('grant') === 'true';

		if (!userId) return fail(400, { action: 'setClientAccess', error: 'Missing user.' });
		if (!(await clientExists(clientKey))) {
			return fail(400, { action: 'setClientAccess', error: 'Unknown client.' });
		}

		if (grant) await grantClientAccess(userId, clientKey);
		else await revokeClientAccess(userId, clientKey);
		return { action: 'setClientAccess', ok: 'Client access updated.' };
	},

	createGame: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '')
			.toLowerCase()
			.trim();
		const name = String(data.get('name') ?? '').trim();
		const url = String(data.get('url') ?? '').trim();
		const project = String(data.get('project') ?? '').trim();

		if (!isValidGameKey(key)) {
			return fail(400, {
				action: 'createGame',
				error: 'Key must match a-z, 0-9, _ or - (max 64).',
			});
		}
		if (!name) return fail(400, { action: 'createGame', error: 'Name is required.' });
		if (await gameExists(key)) {
			return fail(400, { action: 'createGame', error: 'A game with that key exists.' });
		}
		if (project && !(await projectExists(project))) {
			return fail(400, { action: 'createGame', error: 'Unknown project.' });
		}
		if (url && !isValidGameUrl(url)) {
			return fail(400, { action: 'createGame', error: 'The URL must start with https://.' });
		}

		// Blank URL → auto-fill the conventional test-server launch URL for this key.
		const finalUrl = url || defaultGameUrl(key, ENV.GAMES_BASE_URL);
		await createGame(key, name, finalUrl, project || null);
		return {
			action: 'createGame',
			ok: url ? `Created game ${key}.` : `Created game ${key} with the default test-server URL.`,
		};
	},

	setGameProject: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const project = String(data.get('project') ?? '').trim();

		if (!(await gameExists(key))) {
			return fail(400, { action: 'setGameProject', error: 'Unknown game.' });
		}
		if (project && !(await projectExists(project))) {
			return fail(400, { action: 'setGameProject', error: 'Unknown project.' });
		}

		await setGameProject(key, project || null);
		return { action: 'setGameProject', ok: 'Game scope updated.' };
	},

	renameGame: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const name = String(data.get('name') ?? '').trim();

		if (!name) return fail(400, { action: 'renameGame', error: 'Name is required.' });
		if (!(await gameExists(key))) {
			return fail(400, { action: 'renameGame', error: 'Unknown game.' });
		}

		await renameGame(key, name);
		return { action: 'renameGame', ok: 'Game renamed.' };
	},

	setGameUrl: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');
		const url = String(data.get('url') ?? '').trim();

		if (!(await gameExists(key))) {
			return fail(400, { action: 'setGameUrl', error: 'Unknown game.' });
		}
		// The launcher renders it as a link every user of the project can click. Empty keeps the
		// card without a Launch link.
		if (url && !isValidGameUrl(url)) {
			return fail(400, { action: 'setGameUrl', error: 'The URL must start with https://.' });
		}

		await setGameUrl(key, url);
		return { action: 'setGameUrl', ok: 'Game URL updated.' };
	},

	deleteGame: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const key = String(data.get('key') ?? '');

		if (!(await gameExists(key))) {
			return fail(400, { action: 'deleteGame', error: 'Unknown game.' });
		}

		await deleteGame(key);
		return { action: 'deleteGame', ok: 'Game deleted.' };
	},

	revokeSession: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const sessionId = String(data.get('sessionId') ?? '');
		if (!sessionId) return fail(400, { action: 'revokeSession', error: 'Missing session.' });
		const refused = await adminAccountRefusal(
			admin,
			'revokeSession',
			await sessionOwner(sessionId),
		);
		if (refused) return refused;

		await getDb().delete(sessions).where(eq(sessions.id, sessionId));
		return { action: 'revokeSession', ok: 'Session revoked.' };
	},

	revokeAllSessions: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		if (!userId) return fail(400, { action: 'revokeAllSessions', error: 'Missing user.' });
		const refused = await adminAccountRefusal(admin, 'revokeAllSessions', userId);
		if (refused) return refused;

		await revokeUserSessions(userId);
		return { action: 'revokeAllSessions', ok: 'All sessions revoked.' };
	},

	deleteUser: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');

		if (userId === admin.id) {
			return fail(400, { action: 'deleteUser', error: 'You cannot delete your own account.' });
		}
		const refused = await adminAccountRefusal(admin, 'deleteUser', userId);
		if (refused) return refused;
		if (await wouldRemoveLastAdmin(userId)) {
			return fail(400, { action: 'deleteUser', error: 'Cannot delete the last admin.' });
		}

		// sessions + tool_installs + user_tool_access cascade via FK ON DELETE CASCADE.
		await getDb().delete(users).where(eq(users.id, userId));
		return { action: 'deleteUser', ok: 'User deleted.' };
	},

	loadSessions: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const userId = String(data.get('userId') ?? '');
		if (!userId) return fail(400, { action: 'loadSessions', error: 'Missing user.' });
		const refused = await adminAccountRefusal(admin, 'loadSessions', userId);
		if (refused) return refused;

		const rows = await sessionsForUser(userId);
		return { action: 'loadSessions', userId, sessions: rows };
	},

	// --- Deploy token (shared build/publish token) ---
	// All three are owner-only (`withAdminGuards`): the adminPanel capability alone does
	// not reach them, as `PUT /api/launcher/deploy-token` is owner-only too. The secret is
	// returned to the page ONLY by an explicit reveal/
	// set/rotate; it is never logged and the page serves it no differently than any
	// other form result (no-store handled by the admin route being uncacheable).

	/** Reveal the current effective deploy token once (admin-only). */
	revealDeployToken: async ({ locals }) => {
		await requireAdminPanel(locals, 'page');
		const token = await getDeployToken();
		if (!token) {
			return fail(404, { action: 'revealDeployToken', error: 'No deploy token is configured.' });
		}
		return { action: 'revealDeployToken', deployToken: token };
	},

	/** Set the deploy token to an admin-typed value (admin-only). */
	setDeployToken: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const token = String(data.get('token') ?? '').trim();

		if (token.length < MIN_DEPLOY_TOKEN) {
			return fail(400, {
				action: 'setDeployToken',
				error: `Token must be at least ${MIN_DEPLOY_TOKEN} characters.`,
			});
		}

		await setAppSetting(DEPLOY_TOKEN_KEY, token, admin.id);
		// Reveal the just-set value once so the admin can copy it; never logged.
		return { action: 'setDeployToken', ok: 'Deploy token saved.', deployToken: token };
	},

	/** Generate a strong random deploy token, save it, and reveal it once (admin-only). */
	rotateDeployToken: async ({ locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const token = generateDeployToken();
		await setAppSetting(DEPLOY_TOKEN_KEY, token, admin.id);
		return { action: 'rotateDeployToken', ok: 'Deploy token rotated.', deployToken: token };
	},

	/**
	 * Copy a PROJECT's rig bundle into the shared library so it can be used as the engine boot
	 * mark (admin-only). Body: `project`, `bundle`.
	 *
	 * This is the only writer of `_shared/spines/`. Without it the engine tier is unfillable:
	 * every producer (the Rigger above all) writes project-scoped bundles, and `_shared/rigs/`
	 * holds skeleton docs with no atlas or pages — not something a game can load.
	 */
	promoteRig: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const projectKey = String(data.get('project') ?? '').trim();
		const bundle = String(data.get('bundle') ?? '').trim();
		if (!projectKey || !bundle) {
			return fail(400, { action: 'promoteRig', error: 'Pick a project and a bundle.' });
		}
		const clientKey = await clientKeyOf(projectKey);
		try {
			const { entry, files, replaced } = await promoteRigToShared(clientKey, projectKey, bundle);
			return {
				action: 'promoteRig',
				ok:
					`${replaced ? 'Replaced' : 'Added'} "${entry.folder}" in the shared library ` +
					`(${files} files). Pick it above to make it the engine mark.`,
			};
		} catch (err) {
			if (err instanceof PromoteError) {
				return fail(400, { action: 'promoteRig', error: err.message });
			}
			throw err;
		}
	},

	/**
	 * Set (or CLEAR) the global engine boot mark — the rig that opens every game (admin-only).
	 * Submitting a blank `bundle` clears it, which is why there is no separate reset action: an
	 * unusable ref and an absent one are the same state by contract (`normalizeBootSplashRef`).
	 *
	 * The new mark reaches a game on its next deploy export — a publish, or the next live runtime
	 * assemble — because `deploy/_boot/` is written there. It is NOT retroactive to an already
	 * loaded page.
	 */
	saveBootSplash: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const ref = await setEngineBootSplash(
			{
				bundle: String(data.get('bundle') ?? ''),
				animation: String(data.get('animation') ?? ''),
				background: String(data.get('background') ?? ''),
				size: data.get('size'),
			},
			admin.id,
		);
		return {
			action: 'saveBootSplash',
			ok: ref
				? `Engine boot mark set to "${ref.bundle}". Games pick it up on their next publish.`
				: 'Engine boot mark cleared — games will open on their own splash.',
		};
	},

	/** Save the pipeline-wide default layout profile (admin-only). Body: JSON `profile`. */
	saveLayoutProfile: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		let input: unknown;
		try {
			input = JSON.parse(String(data.get('profile') ?? ''));
		} catch {
			return fail(400, { action: 'saveLayoutProfile', error: 'Malformed profile payload.' });
		}
		try {
			await setGlobalLayoutProfile(input, admin.id);
		} catch (err) {
			return fail(400, {
				action: 'saveLayoutProfile',
				error: err instanceof Error ? err.message : 'Invalid layout profile.',
			});
		}
		return { action: 'saveLayoutProfile', ok: 'Layout default saved for the whole pipeline.' };
	},

	/** Clear the pipeline-wide default, reverting to the coded DEFAULT_LAYOUT_PROFILE. */
	resetLayoutProfile: async ({ locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		await setAppSetting(LAYOUT_PROFILE_DEFAULT_KEY, '', admin.id);
		return { action: 'resetLayoutProfile', ok: 'Reverted to the built-in layout default.' };
	},

	/**
	 * Purge the ENTIRE Cloudflare edge cache for the zone (admin-only) — a manual lever for a
	 * CF-proxied host (`games.invisiblewall.org`) suspected of serving stale files. Safe: game assets
	 * are `no-store` or content-hashed, so a purge only forces a re-fetch. NOTE: `app.invisiblewall.org`
	 * is DNS-only (not CF-cached), so this does NOT affect the launcher/tool pages — those refresh via
	 * their own content-hashing / the `?v=` build bust.
	 */
	purgeCache: async ({ locals }) => {
		await requireAdminPanel(locals, 'page');
		const result = await purgeEverything();
		if (result.skipped) {
			return fail(400, {
				action: 'purgeCache',
				error: `Cloudflare purge not configured on this service (${result.skipped}).`,
			});
		}
		if (!result.ok) {
			return fail(502, { action: 'purgeCache', error: result.error ?? 'Purge failed.' });
		}
		return { action: 'purgeCache', ok: 'Cloudflare edge cache purged for the whole zone.' };
	},

	// --- ComfyUI R&D pod (RunPod) ---

	/** Save the idle auto-stop config (enabled toggle + idle minutes). */
	setRunpodIdle: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const enabled = data.get('enabled') === 'true' || data.get('enabled') === 'on';
		const minutes = Number(String(data.get('minutes') ?? ''));

		if (!Number.isFinite(minutes) || minutes < 1) {
			return fail(400, { action: 'setRunpodIdle', error: 'Idle minutes must be a number ≥ 1.' });
		}

		await setAppSetting(RUNPOD_IDLE_ENABLED_KEY, enabled ? '1' : '0', admin.id);
		await setAppSetting(RUNPOD_IDLE_MINUTES_KEY, String(Math.floor(minutes)), admin.id);
		return { action: 'setRunpodIdle', ok: 'Idle auto-stop settings saved.' };
	},

	/**
	 * Save the pod fleet. Body carries parallel `podId[]` + `podLabel[]` arrays (one per
	 * editor row); blank ids are dropped and a blank label defaults to the id. Persisted
	 * as `app_settings.runpodPods` JSON `[{id,label}, …]`.
	 */
	setRunpodPods: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const ids = data.getAll('podId').map((v) => String(v).trim());
		const labels = data.getAll('podLabel').map((v) => String(v).trim());

		const bad = ids.find((id) => id && !isValidRunpodPodId(id));
		if (bad !== undefined) {
			return fail(400, {
				action: 'setRunpodPods',
				error: `"${bad.slice(0, 40)}" is not a RunPod pod id (letters, digits, - and _ only).`,
			});
		}

		const seen = new Set<string>();
		const pods: { id: string; label: string }[] = [];
		for (let i = 0; i < ids.length; i++) {
			const id = ids[i];
			if (!id || seen.has(id)) continue;
			seen.add(id);
			pods.push({ id, label: labels[i] || id });
		}

		await setAppSetting(RUNPOD_PODS_KEY, JSON.stringify(pods), admin.id);
		return { action: 'setRunpodPods', ok: `Saved ${pods.length} pod(s).` };
	},

	/** Manually STOP a specific pod (admin lever, independent of the artist-facing card). */
	stopRunpodPod: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const podId = String(data.get('podId') ?? '').trim();
		if (!podId) return fail(400, { action: 'stopRunpodPod', error: 'Missing pod.' });

		const fleet = await getEffectiveFleet();
		if (!fleet.some((p) => p.id === podId)) {
			return fail(400, { action: 'stopRunpodPod', error: 'Unknown pod.' });
		}

		await podStop(podId);
		return { action: 'stopRunpodPod', ok: 'Pod stop requested.' };
	},

	/**
	 * Move a STOPPED fleet pod to a machine with a free GPU: a twin on the same Network Volume,
	 * the fleet entry re-pointed at it, then the old pod deleted (`$lib/server/podMigrate.ts`).
	 */
	migrateRunpodPod: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const podId = String(data.get('podId') ?? '').trim();
		if (!podId) return fail(400, { action: 'migrateRunpodPod', error: 'Missing pod.' });
		const result = await migrateFleetPod(podId, admin.id);
		if (!result.ok && !result.newId) {
			return fail(409, { action: 'migrateRunpodPod', error: result.message });
		}
		return { action: 'migrateRunpodPod', ...result };
	},

	/** The account pods a fleet entry could be re-linked to (after a migrate in the RunPod console). */
	relinkCandidates: async ({ request, locals }) => {
		await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const podId = String(data.get('podId') ?? '').trim();
		if (!podId) return fail(400, { action: 'relinkCandidates', error: 'Missing pod.' });
		const options = await relinkOptions(podId);
		if (!options.ok) {
			return fail(409, { action: 'relinkCandidates', error: options.error ?? 'Failed.' });
		}
		return {
			action: 'relinkCandidates',
			oldPodExists: options.oldPodExists ?? false,
			candidates: options.candidates ?? [],
		};
	},

	/** Point a fleet entry at an existing account pod. Creates and deletes no pod. */
	relinkRunpodPod: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const podId = String(data.get('podId') ?? '').trim();
		const newPodId = String(data.get('newPodId') ?? '').trim();
		if (!podId || !newPodId) {
			return fail(400, { action: 'relinkRunpodPod', error: 'Pick the pod to re-link to.' });
		}
		const result = await relinkFleetPod(podId, newPodId, admin.id);
		if (!result.ok) return fail(409, { action: 'relinkRunpodPod', error: result.message });
		return { action: 'relinkRunpodPod', ...result };
	},

	// --- Invisible Director ---

	/** Save the per-run budget cap. Runs copy it at start, so running runs keep theirs. */
	setDirectorBudget: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('budgetUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, { action: 'setDirectorBudget', error: 'Enter the budget as a number.' });
		}
		if (value < DIRECTOR_RUN_BUDGET_MIN_USD || value > DIRECTOR_RUN_BUDGET_MAX_USD) {
			return fail(400, {
				action: 'setDirectorBudget',
				error: `The budget must be between $${DIRECTOR_RUN_BUDGET_MIN_USD} and $${DIRECTOR_RUN_BUDGET_MAX_USD}.`,
			});
		}
		const budget = Math.round(value * 100) / 100;
		await setAppSetting(DIRECTOR_RUN_BUDGET_KEY, String(budget), admin.id);
		return { action: 'setDirectorBudget', ok: `Run budget set to $${budget.toFixed(2)}.` };
	},

	/** Save the cap of a game repair run (ADR-0012), bounded like the run cap. */
	setDirectorRepairBudget: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('budgetUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, {
				action: 'setDirectorRepairBudget',
				error: 'Enter the budget as a number.',
			});
		}
		if (value < DIRECTOR_RUN_BUDGET_MIN_USD || value > DIRECTOR_RUN_BUDGET_MAX_USD) {
			return fail(400, {
				action: 'setDirectorRepairBudget',
				error: `The budget must be between $${DIRECTOR_RUN_BUDGET_MIN_USD} and $${DIRECTOR_RUN_BUDGET_MAX_USD}.`,
			});
		}
		const budget = Math.round(value * 100) / 100;
		await setAppSetting(DIRECTOR_REPAIR_BUDGET_KEY, String(budget), admin.id);
		return {
			action: 'setDirectorRepairBudget',
			ok: `Repair budget set to $${budget.toFixed(2)}.`,
		};
	},

	/** Save the cap of one pipeline bug fix run (ADR-0013), bounded like the run cap. */
	setPipelineFixBudget: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('budgetUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, { action: 'setPipelineFixBudget', error: 'Enter the budget as a number.' });
		}
		if (value < DIRECTOR_RUN_BUDGET_MIN_USD || value > DIRECTOR_RUN_BUDGET_MAX_USD) {
			return fail(400, {
				action: 'setPipelineFixBudget',
				error: `The budget must be between $${DIRECTOR_RUN_BUDGET_MIN_USD} and $${DIRECTOR_RUN_BUDGET_MAX_USD}.`,
			});
		}
		const budget = Math.round(value * 100) / 100;
		await setAppSetting(PIPELINE_FIX_BUDGET_KEY, String(budget), admin.id);
		return { action: 'setPipelineFixBudget', ok: `Fix run budget set to $${budget.toFixed(2)}.` };
	},

	/** Save the cap of one pipeline bug diagnose run (ADR-0014), bounded like the run cap. */
	setPipelineDiagnoseBudget: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('budgetUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, {
				action: 'setPipelineDiagnoseBudget',
				error: 'Enter the budget as a number.',
			});
		}
		if (value < DIRECTOR_RUN_BUDGET_MIN_USD || value > DIRECTOR_RUN_BUDGET_MAX_USD) {
			return fail(400, {
				action: 'setPipelineDiagnoseBudget',
				error: `The budget must be between $${DIRECTOR_RUN_BUDGET_MIN_USD} and $${DIRECTOR_RUN_BUDGET_MAX_USD}.`,
			});
		}
		const budget = Math.round(value * 100) / 100;
		await setAppSetting(PIPELINE_DIAGNOSE_BUDGET_KEY, String(budget), admin.id);
		return {
			action: 'setPipelineDiagnoseBudget',
			ok: `Diagnose run budget set to $${budget.toFixed(2)}.`,
		};
	},

	/** Save the cap of one Resolve conflict run (ADR-0015 §4), bounded like the run cap. */
	setPipelineMergeMainBudget: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('budgetUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, {
				action: 'setPipelineMergeMainBudget',
				error: 'Enter the budget as a number.',
			});
		}
		if (value < DIRECTOR_RUN_BUDGET_MIN_USD || value > DIRECTOR_RUN_BUDGET_MAX_USD) {
			return fail(400, {
				action: 'setPipelineMergeMainBudget',
				error: `The budget must be between $${DIRECTOR_RUN_BUDGET_MIN_USD} and $${DIRECTOR_RUN_BUDGET_MAX_USD}.`,
			});
		}
		const budget = Math.round(value * 100) / 100;
		await setAppSetting(PIPELINE_MERGE_MAIN_BUDGET_KEY, String(budget), admin.id);
		return {
			action: 'setPipelineMergeMainBudget',
			ok: `Resolve conflict budget set to $${budget.toFixed(2)}.`,
		};
	},

	/** Save the month's ceiling on fix-run spend; past it, new fix runs are refused. */
	setPipelineFixMonthly: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('monthlyUsd') ?? '').trim();
		const value = Number(raw);
		if (!raw || !Number.isFinite(value)) {
			return fail(400, {
				action: 'setPipelineFixMonthly',
				error: 'Enter the ceiling as a number.',
			});
		}
		if (value < PIPELINE_FIX_MONTHLY_MIN_USD || value > PIPELINE_FIX_MONTHLY_MAX_USD) {
			return fail(400, {
				action: 'setPipelineFixMonthly',
				error: `The ceiling must be between $${PIPELINE_FIX_MONTHLY_MIN_USD} and $${PIPELINE_FIX_MONTHLY_MAX_USD}.`,
			});
		}
		const monthly = Math.round(value * 100) / 100;
		await setAppSetting(PIPELINE_FIX_MONTHLY_KEY, String(monthly), admin.id);
		return {
			action: 'setPipelineFixMonthly',
			ok: `Monthly fix run ceiling set to $${monthly.toFixed(2)}.`,
		};
	},

	/** Save how many fix runs may be live at once, over every bug. */
	setPipelineFixMaxLive: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('maxLive') ?? '').trim();
		const value = Number(raw);
		if (
			!raw ||
			!Number.isInteger(value) ||
			value < PIPELINE_FIX_MAX_LIVE_MIN ||
			value > PIPELINE_FIX_MAX_LIVE_MAX
		) {
			return fail(400, {
				action: 'setPipelineFixMaxLive',
				error: `Enter a whole number from ${PIPELINE_FIX_MAX_LIVE_MIN} to ${PIPELINE_FIX_MAX_LIVE_MAX}.`,
			});
		}
		await setAppSetting(PIPELINE_FIX_MAX_LIVE_KEY, String(value), admin.id);
		return {
			action: 'setPipelineFixMaxLive',
			ok: `At most ${value} fix run${value === 1 ? '' : 's'} at once.`,
		};
	},

	/**
	 * Save (or clear, when empty) the JSON price override laid over pricing.json. Validated
	 * against the file before it is stored, so a bad override is refused here rather than
	 * silently ignored at billing time.
	 */
	setDirectorPricingOverride: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const raw = String(data.get('override') ?? '').trim();
		if (!raw) {
			await deleteAppSetting(DIRECTOR_PRICING_OVERRIDE_KEY);
			invalidateCosts();
			return {
				action: 'setDirectorPricingOverride',
				ok: 'Override cleared — pricing.json applies.',
			};
		}
		try {
			mergePricing(FILE_PRICING, JSON.parse(raw));
		} catch (err) {
			return fail(400, {
				action: 'setDirectorPricingOverride',
				error: err instanceof Error ? err.message : 'The override is not valid JSON.',
				override: raw,
			});
		}
		await setAppSetting(DIRECTOR_PRICING_OVERRIDE_KEY, raw, admin.id);
		invalidateCosts();
		return { action: 'setDirectorPricingOverride', ok: 'Price override saved.' };
	},

	/**
	 * Clear abandoned Director mockups: every PENDING key (no project, no run) with nothing written
	 * for `days` days. The days are kept as the retention, so the form opens on the last value.
	 */
	sweepDirectorMockups: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const days = Number(String(data.get('days') ?? '').trim());
		if (
			!Number.isInteger(days) ||
			days < DIRECTOR_PENDING_MOCKUP_DAYS_MIN ||
			days > DIRECTOR_PENDING_MOCKUP_DAYS_MAX
		) {
			return fail(400, {
				action: 'sweepDirectorMockups',
				error: `Enter whole days between ${DIRECTOR_PENDING_MOCKUP_DAYS_MIN} and ${DIRECTOR_PENDING_MOCKUP_DAYS_MAX}.`,
			});
		}
		await setAppSetting(DIRECTOR_PENDING_MOCKUP_DAYS_KEY, String(days), admin.id);
		const report = await sweepPendingMockups(days);
		const files = report.cleared.reduce((n, c) => n + c.deleted, 0);
		const kept = report.kept.length
			? ` Kept ${report.kept
					.map((k) => `${k.client}/${k.project} (${KEPT_REASON_WORDS[k.reason]})`)
					.join(', ')}.`
			: '';
		const drafts = await sweepEndedRunDrafts();
		const draftFiles =
			drafts.ended.reduce((n, d) => n + d.deleted, 0) +
			drafts.orphans.reduce((n, d) => n + d.deleted, 0);
		return {
			action: 'sweepDirectorMockups',
			ok: `Cleared ${report.cleared.length} abandoned key(s), ${files} file(s).${kept} Drafts: cleared ${drafts.ended.length} ended project(s) and ${drafts.orphans.length} unfinished draft(s), ${draftFiles} file(s); kept ${drafts.keptLive.length} still in use.`,
		};
	},

	/** Re-poll every provider now, bypassing the 10-minute snapshot cache. */
	refreshCosts: async ({ locals }) => {
		await requireAdminPanel(locals, 'page');
		invalidateCosts();
		return { action: 'refreshCosts', ok: 'Re-reading provider costs…' };
	},

	/**
	 * Record what the bank ACTUALLY charged for one provider-month, in euros.
	 *
	 * This is the authoritative figure: the USD column is an estimate assembled from
	 * provider APIs, while this is the real debit — card FX spread means it will never
	 * exactly match a converted total, and for Spanish taxation the real debit is the
	 * number that counts. An empty value clears it.
	 */
	setCostMonthEur: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const provider = String(data.get('provider') ?? '').trim();
		const year = Number(String(data.get('year') ?? ''));
		const month = Number(String(data.get('month') ?? ''));
		const raw = String(data.get('eur') ?? '').trim();

		// `total` is the reserved month-level key — the euro figure is what the bank
		// charged for the month as a whole, not per provider.
		if (provider !== TOTAL_KEY && !isProviderId(provider)) {
			return fail(400, { action: 'setCostMonthEur', error: 'Unknown provider.' });
		}
		if (!Number.isInteger(year) || !Number.isInteger(month)) {
			return fail(400, { action: 'setCostMonthEur', error: 'Bad month.' });
		}
		// Accept both `1.234,56` (Spanish) and `1,234.56` (English) — an admin typing
		// a figure off a Spanish bank statement should not have to reformat it.
		let eur: number | null = null;
		if (raw) {
			const normalized =
				raw.lastIndexOf(',') > raw.lastIndexOf('.')
					? raw.replace(/\./g, '').replace(',', '.')
					: raw.replace(/,/g, '');
			eur = Number(normalized.replace(/[€\s]/g, ''));
			if (!Number.isFinite(eur)) {
				return fail(400, { action: 'setCostMonthEur', error: 'Enter a number, e.g. 128,40' });
			}
		}

		const result = await setMonthEur({
			provider: provider as ProviderId | typeof TOTAL_KEY,
			year,
			month,
			eur,
			userId: admin.id,
		});
		if (!result.ok) return fail(400, { action: 'setCostMonthEur', error: result.error });

		invalidateCosts();
		return { action: 'setCostMonthEur', ok: 'Saved.' };
	},

	/**
	 * Hand-enter a provider's USD for one month — the escape hatch for RunPod and
	 * Railway, which cannot report a period total, and would otherwise leave the
	 * month total silently under-counting the two costs that matter most.
	 */
	setCostMonthUsd: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const provider = String(data.get('provider') ?? '').trim();
		const year = Number(String(data.get('year') ?? ''));
		const month = Number(String(data.get('month') ?? ''));
		const raw = String(data.get('usd') ?? '').trim();

		if (!isProviderId(provider)) {
			return fail(400, { action: 'setCostMonthUsd', error: 'Unknown provider.' });
		}
		if (!Number.isInteger(year) || !Number.isInteger(month)) {
			return fail(400, { action: 'setCostMonthUsd', error: 'Bad month.' });
		}
		// Empty clears the override and hands the cell back to the estimator.
		let usd: number | null = null;
		if (raw) {
			usd = Number(raw.replace(/[$,\s]/g, ''));
			if (!Number.isFinite(usd)) {
				return fail(400, { action: 'setCostMonthUsd', error: 'Enter a number, e.g. 58.20' });
			}
		}

		const result = await setMonthUsd({ provider, year, month, usd, userId: admin.id });
		if (!result.ok) return fail(400, { action: 'setCostMonthUsd', error: result.error });

		invalidateCosts();
		return { action: 'setCostMonthUsd', ok: 'Saved.' };
	},

	/**
	 * Import historical spend from a pasted block.
	 *
	 * Two-phase on purpose: the first submit PARSES and returns a preview, and only a
	 * second submit with `confirm` writes. A paste is easy to get subtly wrong (a
	 * column in the wrong order, a comma read as a decimal point), and this is the one
	 * path that writes many months at once — so the numbers get looked at before they
	 * land, rather than being discovered wrong later in a year total.
	 */
	importCostMonths: async ({ request, locals }) => {
		const admin = await requireAdminPanel(locals, 'page');
		const data = await request.formData();
		const text = String(data.get('text') ?? '');
		const confirmed = String(data.get('confirm') ?? '') === '1';

		if (!text.trim()) {
			return fail(400, { action: 'importCostMonths', error: 'Paste some rows first.' });
		}

		const { rows, errors } = parseCostImport(text);

		if (!confirmed) {
			return {
				action: 'importCostMonths',
				preview: rows.map((r) => ({
					provider: r.provider,
					year: r.year,
					month: r.month,
					usd: r.usd,
				})),
				parseErrors: errors,
				text,
			};
		}

		if (rows.length === 0) {
			return fail(400, {
				action: 'importCostMonths',
				error: 'Nothing to import — no line could be read.',
				parseErrors: errors,
			});
		}

		const written = await importMonths(rows, admin.id);
		invalidateCosts();
		return {
			action: 'importCostMonths',
			ok: `Imported ${written} month${written === 1 ? '' : 's'}.`,
			parseErrors: errors,
		};
	},
} satisfies Actions);
