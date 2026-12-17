<script lang="ts">
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deserialize, enhance } from '$app/forms';
	import Emblem from '$lib/Emblem.svelte';
	import BootMarkPreview from '$lib/BootMarkPreview.svelte';
	import ColorField from '$lib/ColorField.svelte';
	import ConfirmDialog from '$lib/ConfirmDialog.svelte';
	import type { ProjectFootprint } from '$lib/projectFootprint';
	import LayoutProfileEditor from '$lib/LayoutProfileEditor.svelte';
	import { MIN_PASSWORD_LENGTH } from '$lib/passwordPolicy';
	import { BUG_CAPABILITIES, BUG_KINDS, BUG_TOOL, type BugKind } from '$lib/bugReports';
	import { USER_CAPABILITIES, roleLabel } from '$lib/roles';
	import { podStatusReasonLabel, podStatusReasonTitle } from '$lib/comfyui/podStatusReason';
	import {
		BOOT_SPLASH_DEFAULT_BACKGROUND,
		BOOT_SPLASH_DEFAULT_SIZE,
		BOOT_SPLASH_MAX_SIZE,
		BOOT_SPLASH_MIN_SIZE,
	} from 'constants-shared/bootSplash';
	import type { LayoutProfile } from 'engine-layout';
	import type { PageData, ActionData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Editable working copy of the pipeline-wide layout-profile default (deep-cloned so
	// edits don't mutate the loaded data until saved).
	let layoutProfile = $state<LayoutProfile>(
		structuredClone(data.layoutProfile.profile) as LayoutProfile,
	);

	// --- Project delete / purge -------------------------------------------------
	// Both destructive project actions go through a modal. `showModal()` makes the rest
	// of the page inert, which is the actual fix for the accident this replaced: the old
	// Delete was a bare submit sitting one button away from Rescaffold, with no confirm
	// and no busy state, so a misclick deleted a project instantly and nothing stopped a
	// second click landing somewhere else while the request was in flight.
	let deleteTarget = $state<{ key: string; name: string } | null>(null);
	let purgeTarget = $state<{ key: string; name: string } | null>(null);
	let footprint = $state<ProjectFootprint | null>(null);
	let footprintError = $state('');
	let projectBusy = $state(false);
	let purgeConfirmKey = $state('');
	/** A rejected attempt, shown INSIDE the open dialog rather than behind it. */
	let projectActionError = $state('');

	type MigrationResult = {
		key: string;
		status: string;
		steps: string[];
		error?: string;
	};
	/** The manifest's desktop builds, those of a Book-of project (the census's rule) first. */
	const tableCapableRows = $derived(
		data.ownBundleBuilds.builds
			.map((b) => ({
				...b,
				bookOf: data.projects.find((p) => p.key === (b.projectKey ?? b.key))?.gameType === 'bookOf',
			}))
			.sort((a, b) => Number(b.bookOf) - Number(a.bookOf)),
	);
	/** The game whose removal from the test server is waiting for its second click. */
	let removingBuild = $state<string | null>(null);
	let migrationConfirm = $state(false);
	let migrationRunning = $state(false);
	let migrationResults = $state<MigrationResult[]>([]);

	/** Apply the Book-of migration one project per request, showing each result as it lands. */
	async function applyMigration(keys: string[]) {
		migrationRunning = true;
		migrationResults = [];
		for (const key of keys) {
			const body = new FormData();
			body.set('key', key);
			body.set('confirm', 'yes');
			let result: MigrationResult;
			try {
				const res = await fetch('?/bookOfApplyOne', { method: 'POST', body });
				const out = deserialize(await res.text());
				const data = out.type === 'success' || out.type === 'failure' ? out.data : undefined;
				result =
					data && 'result' in data
						? (data.result as MigrationResult)
						: {
								key,
								status: 'error',
								steps: [],
								error:
									data && 'error' in data
										? String(data.error)
										: 'The server returned an error — reload and sign in again.',
							};
			} catch (e) {
				result = {
					key,
					status: 'error',
					steps: [],
					error: e instanceof Error ? e.message : String(e),
				};
			}
			migrationResults = [...migrationResults, result];
		}
		migrationRunning = false;
	}
	let deleteFormEl = $state<HTMLFormElement | null>(null);
	let purgeFormEl = $state<HTMLFormElement | null>(null);

	/** Guards against a slow footprint response landing in a dialog opened since. */
	let footprintRequest = 0;

	async function loadFootprint(key: string) {
		footprint = null;
		footprintError = '';
		const ticket = ++footprintRequest;
		try {
			const res = await fetch(`/api/admin/project-footprint?project=${encodeURIComponent(key)}`);
			if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
			const body: ProjectFootprint = await res.json();
			if (ticket === footprintRequest) footprint = body;
		} catch (e) {
			if (ticket === footprintRequest) {
				footprintError = e instanceof Error ? e.message : String(e);
			}
		}
	}

	function openDelete(project: { key: string; name: string }) {
		projectActionError = '';
		deleteTarget = { key: project.key, name: project.name };
		void loadFootprint(project.key);
	}

	function openPurge(project: { key: string; name: string }) {
		projectActionError = '';
		purgeConfirmKey = '';
		purgeTarget = { key: project.key, name: project.name };
		void loadFootprint(project.key);
	}

	// A purge is thousands of R2 deletes and is not resumable — closing the tab halfway
	// leaves a partly-erased project. The modal blocks in-page clicks; only this covers
	// the tab itself.
	$effect(() => {
		if (!projectBusy) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener('beforeunload', warn);
		return () => window.removeEventListener('beforeunload', warn);
	});

	/** Bytes as a human size. Deliberately blunt — this number justifies a destruction. */
	function sizeLabel(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		const units = ['KB', 'MB', 'GB', 'TB'];
		let value = bytes / 1024;
		let unit = 0;
		while (value >= 1024 && unit < units.length - 1) {
			value /= 1024;
			unit++;
		}
		return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
	}

	// --- Tabs ---
	type TabId =
		| 'users'
		| 'roles'
		| 'tools'
		| 'projects'
		| 'clients'
		| 'games'
		| 'sessions'
		| 'costs'
		| 'settings';
	const TABS: { id: TabId; label: string }[] = [
		{ id: 'users', label: 'Users' },
		{ id: 'roles', label: 'Roles' },
		{ id: 'tools', label: 'Tools' },
		{ id: 'projects', label: 'Projects' },
		{ id: 'clients', label: 'Clients' },
		{ id: 'games', label: 'Games' },
		{ id: 'sessions', label: 'Sessions' },
		{ id: 'costs', label: 'Costs' },
		{ id: 'settings', label: 'Settings' },
	];

	// --- Costs formatting -------------------------------------------------------
	// A gap renders as an em dash, never as $0.00 — "we don't know" and "it's zero"
	// are different answers on a billing page and must not look alike.
	function usd(amount: number | null | undefined): string {
		if (amount == null || !Number.isFinite(amount)) return '—';
		return amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
	}

	/**
	 * The same amount in euros, for the secondary line. Returns '' when there's no
	 * amount or no rate — the euro figure then simply doesn't render, rather than
	 * showing a converted-at-nothing zero.
	 */
	function eur(amount: number | null | undefined, rate: number | null | undefined): string {
		if (amount == null || !Number.isFinite(amount) || !rate) return '';
		return (amount * rate).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
	}

	const PROVIDER_LABELS: Record<string, string> = {
		runpod: 'RunPod',
		railway: 'Railway',
		r2: 'Cloudflare R2',
		openai: 'OpenAI',
		anthropic: 'Anthropic',
		anthropicAgents: 'Anthropic (agents)',
	};

	/** A plain EUR amount (no conversion) — used for the real charged figures. */
	function eurAmount(amount: number | null | undefined): string {
		if (amount == null || !Number.isFinite(amount)) return '—';
		return amount.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
	}

	const MONTH_NAMES = [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December',
	];
	const monthName = (m: number) => MONTH_NAMES[m - 1] ?? String(m);

	/** True for the month still being written to — the one whose figure keeps moving. */
	function isOpenMonth(
		open: { year: number; month: number },
		m: { year: number; month: number },
	): boolean {
		return open.year === m.year && open.month === m.month;
	}

	/**
	 * Track widths are built in JS rather than CSS because the column count is dynamic
	 * — `repeat(var(--n), …)` is fragile, and a hardcoded track list silently
	 * misaligns the header from the body the moment a provider appears or drops out.
	 */
	const gridStyle = (providerCount: number) =>
		`grid-template-columns: 1.1fr ${'0.9fr '.repeat(providerCount)}0.9fr 0.9fr 1.1fr`;

	/**
	 * Whether this provider can report a period total on its own. RunPod publishes a
	 * balance and a burn rate but no spend history, and Railway's API exposes only
	 * usage units — so their cells are typed in instead of measured.
	 */
	function reportsAutomatically(
		providers: { id: string; spendUsd: number | null }[],
		id: string,
	): boolean {
		return providers.some((p) => p.id === id && p.spendUsd != null);
	}
	let tab = $state<TabId>('users');

	// Keyboard nav for the tablist (left/right/home/end), per WAI-ARIA tabs pattern.
	function onTabKeydown(e: KeyboardEvent) {
		const i = TABS.findIndex((t) => t.id === tab);
		let next = i;
		if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
		else if (e.key === 'ArrowLeft') next = (i - 1 + TABS.length) % TABS.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = TABS.length - 1;
		else return;
		e.preventDefault();
		tab = TABS[next].id;
		document.getElementById(`tab-${TABS[next].id}`)?.focus();
	}

	let selectedId = $state<string | null>(null);
	const selected = $derived(data.users.find((u) => u.id === selectedId) ?? null);
	/** Projects with a registered game: only these can be marked as a Director template. */
	const publishedProjectKeys = $derived(
		new Set(data.games.flatMap((g) => (g.projectKey ? [g.projectKey] : []))),
	);

	const loadedSessions = $derived(
		form?.action === 'loadSessions' && form.userId === selectedId ? form.sessions : null,
	);

	function fmtDate(d: string | Date | null): string {
		if (!d) return '—';
		const date = typeof d === 'string' ? new Date(d) : d;
		return date.toLocaleString();
	}

	function fmtDatetimeLocal(d: string | Date | null): string {
		if (!d) return '';
		const date = typeof d === 'string' ? new Date(d) : d;
		const off = date.getTimezoneOffset() * 60_000;
		return new Date(date.getTime() - off).toISOString().slice(0, 16);
	}

	function isExpired(d: string | Date | null): boolean {
		if (!d) return false;
		const date = typeof d === 'string' ? new Date(d) : d;
		return date.getTime() < Date.now();
	}

	// Visual state of a session, scannable by colour + icon + label (never
	// colour-only, for accessibility). Revoked sessions are deleted server-side
	// so they don't appear in this list, but the state is mapped for parity with
	// any future revoked-but-retained display.
	type SessionState = 'active' | 'expiring' | 'expired' | 'revoked';
	const SESSION_STATE_META: Record<
		SessionState,
		{ label: string; icon: string; className: string }
	> = {
		active: { label: 'Active', icon: '●', className: 'active' },
		expiring: { label: 'Expiring soon', icon: '◐', className: 'expiring' },
		expired: { label: 'Expired', icon: '◷', className: 'expired' },
		revoked: { label: 'Revoked', icon: '⊘', className: 'revoked' },
	};
	const EXPIRING_SOON_MS = 24 * 60 * 60 * 1000;
	function sessionState(expiresAt: string | Date | null): SessionState {
		if (!expiresAt) return 'active';
		const ms = (typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt).getTime();
		const remaining = ms - Date.now();
		if (remaining <= 0) return 'expired';
		if (remaining <= EXPIRING_SOON_MS) return 'expiring';
		return 'active';
	}

	function overrideMode(userId: string, toolId: string): 'grant' | 'revoke' | 'default' {
		const ov = data.overrides[userId];
		if (!ov || !(toolId in ov)) return 'default';
		return ov[toolId] ? 'grant' : 'revoke';
	}

	function roleHasByDefault(role: string, toolId: string): boolean {
		return (data.roleTools[role as keyof typeof data.roleTools] ?? []).includes(toolId);
	}

	// --- Roles matrix (role × tool/capability overrides) ---

	function capDefault(role: string, key: string): boolean {
		return data.capabilityDefaults[role]?.[key] ?? false;
	}

	/** Baseline (no overrides) for a role + tool/capability column. */
	function cellDefault(role: string, key: string): boolean {
		const tool = data.tools.find((t) => t.id === key);
		return tool ? roleHasByDefault(role, key) : capDefault(role, key);
	}

	/** Current override mode for a role × column cell. */
	function roleOverrideMode(role: string, key: string): 'grant' | 'revoke' | 'default' {
		const ov = data.roleOverrides[role as keyof typeof data.roleOverrides];
		if (!ov || !(key in ov)) return 'default';
		return ov[key] ? 'grant' : 'revoke';
	}

	/** The admin role's admin-panel cell is locked on (can never be revoked). */
	function isLocked(role: string, key: string): boolean {
		return role === 'admin' && key === data.adminPanelCapability;
	}

	// --- Roles editor: grouped, searchable, collapsible capability matrix ---
	// Capabilities (rows) come from two sources in the existing load: managed
	// capabilities (`data.capabilities`, e.g. adminPanel) and tools (`data.tools`,
	// grouped by kind). We turn them into a single categorised list of rows; the
	// roles are the columns. Each cell reuses the existing `setRoleToolAccess`
	// action — this is purely a UI layer over the same DB-backed overrides.
	type CapRow = { key: string; name: string; isNew?: true };
	type CapGroup = { id: string; label: string; rows: CapRow[] };

	// The two bug tools are granted apart, each card beside its own capabilities (triage, and for
	// pipeline bugs starting fix runs), in a group of its own here and in a block of its own in a
	// user's panel.
	const BUG_GROUP_LABELS: Record<BugKind, string> = {
		pipeline: 'Pipeline bug reports',
		game: 'Game bug reports',
	};
	const bugKeys = new Set(BUG_KINDS.flatMap((k) => [BUG_TOOL[k], ...BUG_CAPABILITIES[k]]));
	function bugRows(kind: BugKind): CapRow[] {
		const tool = data.tools.find((t) => t.id === BUG_TOOL[kind]);
		const caps = BUG_CAPABILITIES[kind].map((key) => data.capabilities.find((c) => c.key === key));
		return [tool && { key: tool.id, name: tool.name, isNew: tool.isNew }, ...caps].filter(
			(r): r is CapRow => !!r,
		);
	}

	const capGroups = $derived.by<CapGroup[]>(() => {
		const groups: CapGroup[] = [
			{
				id: 'admin',
				label: 'Admin capabilities',
				rows: data.capabilities.filter((c) => !bugKeys.has(c.key)),
			},
			{
				id: 'online',
				label: 'Online tools',
				rows: data.tools
					.filter((t) => t.kind === 'online' && !bugKeys.has(t.id))
					.map((t) => ({ key: t.id, name: t.name, isNew: t.isNew })),
			},
			...BUG_KINDS.map((k) => ({ id: `bugs-${k}`, label: BUG_GROUP_LABELS[k], rows: bugRows(k) })),
			{
				id: 'local',
				label: 'Local tools',
				rows: data.tools
					.filter((t) => t.kind === 'local')
					.map((t) => ({ key: t.id, name: t.name, isNew: t.isNew })),
			},
		];
		return groups.filter((g) => g.rows.length > 0);
	});

	let roleSearch = $state('');
	// Collapsed group ids. Default: everything expanded.
	let collapsed = $state<Record<string, boolean>>({});
	function toggleGroup(id: string) {
		collapsed = { ...collapsed, [id]: !collapsed[id] };
	}

	// Rows that survive the search filter (matches name or key, case-insensitive).
	function filterRows(rows: CapRow[]): CapRow[] {
		const q = roleSearch.trim().toLowerCase();
		if (!q) return rows;
		return rows.filter((r) => r.name.toLowerCase().includes(q) || r.key.toLowerCase().includes(q));
	}

	// A user's project access for the UI: admins implicitly get every project;
	// everyone always has the default; access comes from user_project_access OR
	// an owning-client grant (user_client_access).
	function projectState(
		userId: string,
		role: string,
		projectKey: string,
	): 'implicit' | 'granted' | 'via-client' | 'none' {
		if (role === 'admin') return 'implicit';
		if (projectKey === data.defaultProjectKey) return 'implicit';
		if ((data.projectAccess[userId] ?? []).includes(projectKey)) return 'granted';
		const project = data.projects.find((p) => p.key === projectKey);
		if (project?.clientKey && (data.clientAccess[userId] ?? []).includes(project.clientKey)) {
			return 'via-client';
		}
		return 'none';
	}

	function clientGranted(userId: string, clientKey: string): boolean {
		return (data.clientAccess[userId] ?? []).includes(clientKey);
	}

	function clientNameFor(clientKey: string | null): string {
		if (!clientKey) return '—';
		return data.clients.find((c) => c.key === clientKey)?.name ?? clientKey;
	}

	// --- Settings: deploy token ---
	// The revealed secret only ever arrives via a reveal/set/rotate action result;
	// it lives in `form`, not `data`, so a plain page navigation re-masks it.
	const revealedDeployToken = $derived(
		form?.action === 'revealDeployToken' ||
			form?.action === 'setDeployToken' ||
			form?.action === 'rotateDeployToken'
			? (form.deployToken ?? null)
			: null,
	);

	// --- Settings: engine boot mark ---
	// Working copy of the GLOBAL first-splash rig. A blank bundle is the CLEAR case, so
	// the form posts it as-is rather than having a separate reset control.
	let bootBundle = $state(data.bootSplash.engine?.bundle ?? '');
	let bootAnimation = $state(data.bootSplash.engine?.animation ?? '');
	let bootBackground = $state(
		data.bootSplash.engine?.background ?? BOOT_SPLASH_DEFAULT_BACKGROUND.engine,
	);
	let bootSize = $state(data.bootSplash.engine?.size ?? BOOT_SPLASH_DEFAULT_SIZE);

	/** Animation names read off the previewed skeleton — replaces a free-text box whose value you
	 * could not verify against the rig. */
	let bootAnimations = $state<string[]>([]);

	/** The index entry behind the CURRENT selection, or null. `$derived` so picking a bundle
	 * reloads the preview without any manual wiring. */
	const bootEntry = $derived(data.bootSplash.bundles.find((b) => b.folder === bootBundle) ?? null);

	/**
	 * Re-seed the editable copies from the server's canonical values after a save.
	 *
	 * SvelteKit's default `enhance` calls `update()`, which RESETS the form on success — the
	 * native reset blanks the inputs while the Svelte state behind `bind:value` keeps its value,
	 * so the panel showed an empty Animation box and a bundle you could no longer identify. The
	 * forms below pass `reset: false`; this re-seed then makes the panel show what was actually
	 * stored (trimmed, clamped, defaults applied) rather than what was typed.
	 */
	function reseedBootMark(): void {
		bootBundle = data.bootSplash.engine?.bundle ?? '';
		bootAnimation = data.bootSplash.engine?.animation ?? '';
		bootBackground = data.bootSplash.engine?.background ?? BOOT_SPLASH_DEFAULT_BACKGROUND.engine;
		bootSize = data.bootSplash.engine?.size ?? BOOT_SPLASH_DEFAULT_SIZE;
	}

	// --- Settings: promote a project rig into the shared library ---
	// `_shared/spines/` has no other writer: every producer (the Rigger especially) writes
	// project-scoped bundles, so without this the engine mark has nothing to choose from.
	let promoteProject = $state('');
	let promoteBundle = $state('');
	let promoteBundles = $state<{ folder: string; name: string }[]>([]);
	let promoteBusy = $state(false);
	let promoteNote = $state('');

	async function loadPromotableBundles(key: string): Promise<void> {
		promoteBundle = '';
		promoteBundles = [];
		promoteNote = '';
		if (!key) return;
		promoteBusy = true;
		try {
			const res = await fetch(`/api/admin/rigs?project=${encodeURIComponent(key)}`);
			if (!res.ok) {
				promoteNote = `Could not list bundles (${res.status}).`;
				return;
			}
			const out = (await res.json()) as { bundles?: { folder: string; name: string }[] };
			promoteBundles = out.bundles ?? [];
			if (promoteBundles.length === 0) {
				promoteNote =
					'No rig bundles listed in this project’s spines/skeletons.json. Open the rig in ' +
					'the Rigger and save (or re-sync its atlas) first.';
			}
		} catch {
			promoteNote = 'Could not reach the server.';
		} finally {
			promoteBusy = false;
		}
	}

	// --- Settings: ComfyUI R&D pod fleet ---
	// Editable working copy of the admin-managed pod list. The URL is derived from the
	// id (`https://<id>-8188.proxy.runpod.net`) server-side, so only id + label are here.
	let runpodPods = $state(data.runpod.storedPods.map((p) => ({ id: p.id, label: p.label })));
	function addRunpodPod(): void {
		runpodPods = [...runpodPods, { id: '', label: '' }];
	}
	function removeRunpodPod(i: number): void {
		runpodPods = runpodPods.filter((_, idx) => idx !== i);
	}
	/** Live status for a pod id, if the effective fleet was probed on load. */
	function runpodStatusOf(id: string) {
		return data.runpod.pods.find((p) => p.id === id) ?? null;
	}

	// Migrate / Re-link (`$lib/server/podMigrate.ts`). Both act on the SAVED fleet, so they are
	// offered only on a saved row, and the editor is re-read from the server afterwards — else a
	// later "Save fleet" would write the old id back.
	type FleetEntry = { id: string; label: string };
	type RelinkChoice = { id: string; name?: string; status?: string; match: string };
	const savedPod = (id: string): FleetEntry | undefined =>
		data.runpod.storedPods.find((p) => p.id === id);
	let migrateTarget = $state<FleetEntry | null>(null);
	let relinkTarget = $state<FleetEntry | null>(null);
	let relinkChoices = $state<RelinkChoice[] | null>(null);
	let relinkOldExists = $state(false);
	let relinkPick = $state('');
	let runpodBusy = $state(false);
	let runpodActionError = $state('');
	let runpodNote = $state<{ ok: boolean; text: string } | null>(null);

	async function postRunpod(
		action: string,
		fields: Record<string, string>,
	): Promise<{ ok: boolean; data: Record<string, unknown> }> {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		try {
			const res = await fetch(`?/${action}`, { method: 'POST', body });
			const out = deserialize(await res.text());
			if (out.type === 'success') return { ok: true, data: out.data ?? {} };
			if (out.type === 'failure') return { ok: false, data: out.data ?? {} };
			return {
				ok: false,
				data: { error: 'The server returned an error — reload and sign in again.' },
			};
		} catch (e) {
			return { ok: false, data: { error: e instanceof Error ? e.message : String(e) } };
		}
	}

	async function refreshFleet(): Promise<void> {
		await invalidateAll();
		runpodPods = data.runpod.storedPods.map((p) => ({ id: p.id, label: p.label }));
	}

	async function runMigrate(): Promise<void> {
		if (!migrateTarget) return;
		runpodBusy = true;
		runpodActionError = '';
		const { ok, data: out } = await postRunpod('migrateRunpodPod', { podId: migrateTarget.id });
		if (!ok) {
			runpodActionError = String(out.error ?? 'Migrate failed.');
			runpodBusy = false;
			return;
		}
		runpodNote = { ok: out.ok === true, text: String(out.message ?? '') };
		migrateTarget = null;
		await refreshFleet();
		runpodBusy = false;
	}

	async function openRelink(pod: FleetEntry): Promise<void> {
		relinkTarget = pod;
		relinkChoices = null;
		relinkPick = '';
		runpodActionError = '';
		const { ok, data: out } = await postRunpod('relinkCandidates', { podId: pod.id });
		if (relinkTarget?.id !== pod.id) return;
		if (!ok) {
			runpodActionError = String(out.error ?? 'Could not list the account pods.');
			relinkChoices = [];
			return;
		}
		relinkChoices = (out.candidates as RelinkChoice[] | undefined) ?? [];
		relinkOldExists = out.oldPodExists === true;
		relinkPick = relinkChoices.find((c) => c.match === 'name')?.id ?? '';
	}

	async function runRelink(): Promise<void> {
		if (!relinkTarget || !relinkPick) return;
		runpodBusy = true;
		runpodActionError = '';
		const { ok, data: out } = await postRunpod('relinkRunpodPod', {
			podId: relinkTarget.id,
			newPodId: relinkPick,
		});
		if (!ok) {
			runpodActionError = String(out.error ?? 'Re-link failed.');
			runpodBusy = false;
			return;
		}
		runpodNote = { ok: true, text: String(out.message ?? '') };
		relinkTarget = null;
		await refreshFleet();
		runpodBusy = false;
	}
</script>

<svelte:head><title>Admin — Invisible Wall</title></svelte:head>

<div class="shell">
	<header>
		<div class="brand"><Emblem height={18} /> INVISIBLE WALL · ADMIN</div>
		<a class="ghost" href={resolve('/')}>← Launcher</a>
	</header>

	{#if form?.error}
		<p class="banner error">{form.error}</p>
	{:else if form?.ok}
		<p class="banner ok">{form.ok}</p>
	{/if}

	<div class="tabs" role="tablist" aria-label="Admin sections" onkeydown={onTabKeydown}>
		{#each TABS as t (t.id)}
			<button
				id={`tab-${t.id}`}
				class="tab"
				class:active={tab === t.id}
				role="tab"
				type="button"
				aria-selected={tab === t.id}
				aria-controls={`panel-${t.id}`}
				tabindex={tab === t.id ? 0 : -1}
				onclick={() => (tab = t.id)}
			>
				{t.label}
			</button>
		{/each}
	</div>

	<!-- USERS -->
	<div
		id="panel-users"
		role="tabpanel"
		aria-labelledby="tab-users"
		hidden={tab !== 'users'}
		tabindex="0"
	>
		<section>
			<h2>Users</h2>
			<div class="table">
				<div class="row head">
					<span>Email</span>
					<span>Role</span>
					<span>Status</span>
					<span>Login expiry</span>
					<span>Created</span>
					<span>Last activity</span>
					<span>Sessions</span>
				</div>
				{#each data.users as u (u.id)}
					<button
						class="row"
						class:selected={u.id === selectedId}
						onclick={() => (selectedId = u.id === selectedId ? null : u.id)}
					>
						<span class="email">
							{u.email}
							{#if u.id === data.currentUserId}<em class="you">you</em>{/if}
						</span>
						<span class="role">{roleLabel(u.role)}</span>
						<span class={u.active ? 'pill on' : 'pill off'}>
							{u.active ? 'enabled' : 'disabled'}
						</span>
						<span class={isExpired(u.expiresAt) ? 'warn' : ''}>{fmtDate(u.expiresAt)}</span>
						<span>{fmtDate(u.createdAt)}</span>
						<span>{fmtDate(u.lastSeenAt)}</span>
						<span>{u.sessionCount}</span>
					</button>
				{/each}
			</div>
		</section>

		<section class="cols">
			<div class="card">
				<h3>Create user</h3>
				<form method="POST" action="?/createUser" use:enhance class="stack">
					<label>Email<input name="email" type="email" autocomplete="off" required /></label>
					<label>Name (optional)<input name="name" type="text" autocomplete="off" /></label>
					<label>
						Role
						<select name="role">
							{#each data.roles as r (r)}<option value={r}>{roleLabel(r)}</option>{/each}
						</select>
					</label>
					<label>
						Initial password (at least {MIN_PASSWORD_LENGTH} characters)
						<input
							name="password"
							type="password"
							autocomplete="new-password"
							minlength={MIN_PASSWORD_LENGTH}
							required
						/>
					</label>
					<button type="submit">Create</button>
				</form>
			</div>

			{#if selected}
				<div class="card">
					<h3>Manage <span class="mono">{selected.email}</span></h3>

					<form method="POST" action="?/setRole" use:enhance class="inline">
						<input type="hidden" name="userId" value={selected.id} />
						<label class="grow">
							Role
							<select name="role" value={selected.role}>
								{#each data.roles as r (r)}<option value={r}>{roleLabel(r)}</option>{/each}
							</select>
						</label>
						<button type="submit">Save role</button>
					</form>

					<form method="POST" action="?/setActive" use:enhance class="inline">
						<input type="hidden" name="userId" value={selected.id} />
						<input type="hidden" name="active" value={(!selected.active).toString()} />
						<button type="submit" class={selected.active ? 'danger' : ''}>
							{selected.active ? 'Disable user' : 'Enable user'}
						</button>
					</form>

					<form method="POST" action="?/setExpiry" use:enhance class="inline">
						<input type="hidden" name="userId" value={selected.id} />
						<label class="grow">
							Login expires at
							<input
								name="expiresAt"
								type="datetime-local"
								value={fmtDatetimeLocal(selected.expiresAt)}
							/>
						</label>
						<button type="submit">Set / clear</button>
					</form>

					{#if data.isOwner || selected.id === data.currentUserId}
						<form method="POST" action="?/resetPassword" use:enhance class="inline">
							<input type="hidden" name="userId" value={selected.id} />
							<label class="grow">
								New password (at least {MIN_PASSWORD_LENGTH} characters)
								<input
									name="password"
									type="password"
									autocomplete="new-password"
									minlength={MIN_PASSWORD_LENGTH}
									required
								/>
							</label>
							<button type="submit">Reset</button>
						</form>
					{:else}
						<p class="muted hint">Only an admin can reset another user's password.</p>
					{/if}

					<h4>Tool access</h4>
					<div class="tools">
						{#each data.tools.filter((t) => !bugKeys.has(t.id)) as tool (tool.id)}
							{@const mode = overrideMode(selected.id, tool.id)}
							{@const def = roleHasByDefault(selected.role, tool.id)}
							<form method="POST" action="?/setToolAccess" use:enhance class="tool-row">
								<input type="hidden" name="userId" value={selected.id} />
								<input type="hidden" name="toolKey" value={tool.id} />
								<span class="tool-name">
									{tool.name}
									<em class="muted">{def ? 'role: granted' : 'role: none'}</em>
								</span>
								<select name="mode" value={mode}>
									<option value="default">Role default ({def ? 'on' : 'off'})</option>
									<option value="grant">Force grant</option>
									<option value="revoke">Force revoke</option>
								</select>
								<button type="submit">Apply</button>
							</form>
						{/each}
					</div>

					{#each BUG_KINDS as kind (kind)}
						<h4>{BUG_GROUP_LABELS[kind]}</h4>
						<div class="tools">
							{#each bugRows(kind) as row (row.key)}
								{@const mode = overrideMode(selected.id, row.key)}
								{@const def = cellDefault(selected.role, row.key)}
								{@const ownerOnly = !data.isOwner && USER_CAPABILITIES.includes(row.key)}
								<form method="POST" action="?/setToolAccess" use:enhance class="tool-row">
									<input type="hidden" name="userId" value={selected.id} />
									<input type="hidden" name="toolKey" value={row.key} />
									<span class="tool-name">
										{row.name}
										<em class="muted">{def ? 'role: granted' : 'role: none'}</em>
									</span>
									<select
										name="mode"
										value={mode}
										disabled={ownerOnly}
										title={ownerOnly ? 'Only an admin can grant a capability.' : undefined}
									>
										<option value="default">Role default ({def ? 'on' : 'off'})</option>
										<option value="grant">Force grant</option>
										<option value="revoke">Force revoke</option>
									</select>
									<button type="submit" disabled={ownerOnly}>Apply</button>
								</form>
							{/each}
						</div>
					{/each}

					<h4>Sessions</h4>
					<form method="POST" action="?/loadSessions" use:enhance class="inline">
						<input type="hidden" name="userId" value={selected.id} />
						<button type="submit">Load active sessions</button>
					</form>
					{#if loadedSessions}
						{#if loadedSessions.length === 0}
							<p class="muted">No active sessions.</p>
						{:else}
							<div class="sessions">
								{#each loadedSessions as s (s.id)}
									{@const state = sessionState(s.expiresAt)}
									{@const meta = SESSION_STATE_META[state]}
									<div class="session">
										<span class={`status ${meta.className}`}>
											<span class="dot" aria-hidden="true">{meta.icon}</span>
											{meta.label}
										</span>
										<span class="mono">{s.id.slice(0, 12)}…</span>
										<span class="muted">created {fmtDate(s.createdAt)}</span>
										<span class="muted">expires {fmtDate(s.expiresAt)}</span>
										<form method="POST" action="?/revokeSession" use:enhance>
											<input type="hidden" name="sessionId" value={s.id} />
											<button type="submit" class="danger small">Revoke</button>
										</form>
									</div>
								{/each}
							</div>
						{/if}
						<form method="POST" action="?/revokeAllSessions" use:enhance class="inline">
							<input type="hidden" name="userId" value={selected.id} />
							<button type="submit" class="danger">Revoke all sessions</button>
						</form>
					{/if}

					<h4>Client access</h4>
					{#if selected.role === 'admin'}
						<p class="muted">Admins can access every client and project.</p>
					{:else if data.clients.length === 0}
						<p class="muted">No clients yet.</p>
					{:else}
						<div class="tools">
							{#each data.clients as c (c.key)}
								{@const granted = clientGranted(selected.id, c.key)}
								<div class="tool-row">
									<span class="tool-name">
										{c.name}
										<em class="muted">{c.key}</em>
									</span>
									<span class={granted ? 'pill on' : 'muted'}>
										{granted ? 'granted' : 'no access'}
									</span>
									<form method="POST" action="?/setClientAccess" use:enhance>
										<input type="hidden" name="userId" value={selected.id} />
										<input type="hidden" name="clientKey" value={c.key} />
										<input type="hidden" name="grant" value={(!granted).toString()} />
										<button type="submit" class={granted ? 'danger' : ''}>
											{granted ? 'Revoke' : 'Grant'}
										</button>
									</form>
								</div>
							{/each}
						</div>
					{/if}

					<h4>Project access</h4>
					{#if selected.role === 'admin'}
						<p class="muted">Admins can access every project.</p>
					{:else}
						<div class="tools">
							{#each data.projects as p (p.key)}
								{@const state = projectState(selected.id, selected.role, p.key)}
								<div class="tool-row">
									<span class="tool-name">
										{p.name}
										<em class="muted">{p.key} · {clientNameFor(p.clientKey)}</em>
									</span>
									{#if state === 'implicit'}
										<span class="muted">always available</span>
										<span></span>
									{:else if state === 'via-client'}
										<span class="pill on">via client</span>
										<span></span>
									{:else}
										<span class={state === 'granted' ? 'pill on' : 'muted'}>
											{state === 'granted' ? 'granted' : 'no access'}
										</span>
										<form method="POST" action="?/setProjectAccess" use:enhance>
											<input type="hidden" name="userId" value={selected.id} />
											<input type="hidden" name="projectKey" value={p.key} />
											<input type="hidden" name="grant" value={(state !== 'granted').toString()} />
											<button type="submit" class={state === 'granted' ? 'danger' : ''}>
												{state === 'granted' ? 'Revoke' : 'Grant'}
											</button>
										</form>
									{/if}
								</div>
							{/each}
						</div>
					{/if}

					{#if selected.id !== data.currentUserId}
						<h4>Danger zone</h4>
						<form method="POST" action="?/deleteUser" use:enhance class="inline">
							<input type="hidden" name="userId" value={selected.id} />
							<button type="submit" class="danger">
								Delete user (cascades sessions + access)
							</button>
						</form>
					{/if}
				</div>
			{:else}
				<div class="card muted center">Select a user above to manage them.</div>
			{/if}
		</section>
	</div>

	<!-- ROLES -->
	<div
		id="panel-roles"
		role="tabpanel"
		aria-labelledby="tab-roles"
		hidden={tab !== 'roles'}
		tabindex="0"
	>
		<section>
			<h2>Roles</h2>
			<InfoTip label="About roles">
				Per-role defaults from the tool registry, overridable here. <strong>Grant</strong> forces a
				capability on, <strong>Revoke</strong> forces it off, <strong>Default</strong> reverts to the
				baseline. User-level overrides (per user) still win on top of these. Capabilities are grouped
				and searchable so the matrix stays readable as more are added.
			</InfoTip>
			{#if !data.isOwner}
				<p class="muted hint">
					Read-only: only an admin can change what a role is granted, as a role's grants include
					your own.
				</p>
			{/if}

			<div class="roles-toolbar">
				<input
					class="search"
					type="search"
					placeholder="Filter capabilities…"
					bind:value={roleSearch}
					autocomplete="off"
					aria-label="Filter capabilities"
				/>
			</div>

			<div class="role-matrix" style={`--role-cols: ${data.roles.length}`}>
				<div class="rm-row rm-head">
					<span class="rm-cap">Capability</span>
					{#each data.roles as role (role)}
						<span class="rm-role">{roleLabel(role)}</span>
					{/each}
				</div>

				{#each capGroups as group (group.id)}
					{@const rows = filterRows(group.rows)}
					{#if rows.length > 0}
						<div class="rm-group">
							<button
								type="button"
								class="rm-group-head"
								aria-expanded={!collapsed[group.id]}
								onclick={() => toggleGroup(group.id)}
							>
								<span class="caret" aria-hidden="true">{collapsed[group.id] ? '▸' : '▾'}</span>
								{group.label}
								<span class="rm-count">{rows.length}</span>
							</button>
							{#if !collapsed[group.id]}
								{#each rows as cap (cap.key)}
									<div class="rm-row" class:is-new={cap.isNew}>
										<span class="rm-cap" title={cap.key}>
											<span>
												{cap.name}
												{#if cap.isNew}<span class="rm-new">new</span>{/if}
											</span>
											<em class="rm-key">{cap.key}</em>
										</span>
										{#each data.roles as role (role)}
											{@const def = cellDefault(role, cap.key)}
											{@const mode = roleOverrideMode(role, cap.key)}
											{@const locked = isLocked(role, cap.key)}
											<span class="rm-cell">
												{#if locked}
													<span class="pill on locked">always on</span>
												{:else}
													<form method="POST" action="?/setRoleToolAccess" use:enhance>
														<input type="hidden" name="role" value={role} />
														<input type="hidden" name="toolKey" value={cap.key} />
														<select
															name="mode"
															class={`tri ${mode}`}
															value={mode}
															disabled={!data.isOwner}
															aria-label={`${roleLabel(role)} — ${cap.name}`}
															onchange={(e) => e.currentTarget.form?.requestSubmit()}
														>
															<option value="default">Default ({def ? 'on' : 'off'})</option>
															<option value="grant">Grant</option>
															<option value="revoke">Revoke</option>
														</select>
													</form>
												{/if}
											</span>
										{/each}
									</div>
								{/each}
							{/if}
						</div>
					{/if}
				{/each}
			</div>
		</section>
	</div>

	<!-- TOOLS -->
	<div
		id="panel-tools"
		role="tabpanel"
		aria-labelledby="tab-tools"
		hidden={tab !== 'tools'}
		tabindex="0"
	>
		<section>
			<h2>Tools</h2>
			<InfoTip label="About tools">
				The platform tool registry (read-only here). Each tool's per-role and per-user availability
				is managed in the <button type="button" class="link" onclick={() => (tab = 'roles')}>
					Roles
				</button>
				tab and the per-user panel in
				<button type="button" class="link" onclick={() => (tab = 'users')}> Users </button>.
			</InfoTip>
			<div class="table tools-table">
				<div class="row head tools-head">
					<span>Tool</span>
					<span>Key</span>
					<span>Kind</span>
				</div>
				{#each data.tools as tool (tool.id)}
					<div class="row tools-row">
						<span>{tool.name}</span>
						<span class="mono">{tool.id}</span>
						<span class={tool.kind === 'online' ? 'pill on' : 'pill cap'}>{tool.kind}</span>
					</div>
				{/each}
			</div>
		</section>
	</div>

	<!-- PROJECTS -->
	<div
		id="panel-projects"
		role="tabpanel"
		aria-labelledby="tab-projects"
		hidden={tab !== 'projects'}
		tabindex="0"
	>
		<section>
			<h2>Projects</h2>
			<div class="projects">
				{#each data.projects as p (p.key)}
					<div class="project-row">
						<span class="mono key">{p.key}</span>
						<form method="POST" action="?/renameProject" use:enhance class="rename">
							<input type="hidden" name="key" value={p.key} />
							<input name="name" type="text" value={p.name} autocomplete="off" />
							<button type="submit">Rename</button>
						</form>
						<form method="POST" action="?/assignProjectClient" use:enhance class="assign">
							<input type="hidden" name="projectKey" value={p.key} />
							<select
								name="clientKey"
								value={p.clientKey ?? ''}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							>
								<option value="">— no client —</option>
								{#each data.clients as c (c.key)}
									<option value={c.key}>{c.name}</option>
								{/each}
							</select>
						</form>
						<form
							method="POST"
							action="?/setProjectGameType"
							use:enhance
							class="gametype"
							title="Game kind — picks the editor template + scaffold"
						>
							<input type="hidden" name="key" value={p.key} />
							<select
								name="gameType"
								value={p.gameType ?? ''}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							>
								<option value="" disabled>— kind —</option>
								<!-- A retired kind is listed only as a project's current value, never offered. -->
								{#each [...data.offeredKinds, ...data.gameKinds.filter((gk) => gk.retired && gk.id === p.gameType)] as gk (gk.id)}
									<option value={gk.id}>{gk.name}</option>
								{/each}
							</select>
						</form>
						<form
							method="POST"
							action="?/setDirectorTemplate"
							use:enhance
							title={p.directorTemplate || publishedProjectKeys.has(p.key)
								? 'Invisible Director can start new games from a Director template'
								: 'Publish this project first: only a published game can be a Director template'}
						>
							<input type="hidden" name="key" value={p.key} />
							<input type="hidden" name="on" value={p.directorTemplate ? 'false' : 'true'} />
							<button
								type="submit"
								class="small toggle"
								class:on={p.directorTemplate}
								aria-pressed={p.directorTemplate}
								disabled={!p.directorTemplate && !publishedProjectKeys.has(p.key)}
							>
								{p.directorTemplate ? '✓ ' : ''}Director template
							</button>
						</form>
						<form method="POST" action="?/rescaffoldProject" use:enhance>
							<input type="hidden" name="key" value={p.key} />
							<button type="submit" class="small">Rescaffold</button>
						</form>
						{#if p.key === data.defaultProjectKey}
							<span class="pill on">default</span>
						{:else}
							<button
								type="button"
								class="danger small"
								onclick={() => openDelete(p)}
								disabled={projectBusy}
							>
								Delete
							</button>
						{/if}
					</div>
				{/each}
				<form method="POST" action="?/createProject" use:enhance class="project-row create">
					<input
						name="key"
						type="text"
						placeholder="key (e.g. borut)"
						autocomplete="off"
						required
					/>
					<input name="name" type="text" placeholder="Display name" autocomplete="off" required />
					<select name="clientKey">
						<option value="">— unassigned —</option>
						{#each data.clients as c (c.key)}
							<option value={c.key}>{c.name}</option>
						{/each}
					</select>
					<select name="gameType" title="Game kind">
						{#each data.offeredKinds as gk (gk.id)}
							<option value={gk.id}>{gk.name}</option>
						{/each}
					</select>
					<button type="submit">Create project</button>
				</form>
			</div>
		</section>

		{#if data.deletedProjects.length > 0}
			<section>
				<h2>Deleted projects</h2>
				<InfoTip label="About deleted projects">
					Deleting a project only hides it — every file it owns is still in R2 and a restore brings
					it back with its read token intact, so published game URLs keep working.
					<strong>Purge files</strong> is the only destructive action here: it permanently deletes the
					project's R2 objects and drops the row for good.
				</InfoTip>
				<div class="projects">
					{#each data.deletedProjects as p (p.key)}
						<div class="project-row deleted">
							<span class="mono key">{p.key}</span>
							<span class="dname">{p.name}</span>
							<span class="pill off">
								deleted {p.deletedAt ? new Date(p.deletedAt).toLocaleDateString() : ''}
							</span>
							<form
								method="POST"
								action="?/restoreProject"
								use:enhance={() => {
									projectBusy = true;
									return async ({ update }) => {
										await update();
										projectBusy = false;
									};
								}}
							>
								<input type="hidden" name="key" value={p.key} />
								<button type="submit" class="small" disabled={projectBusy}>Restore</button>
							</form>
							{#if data.isOwner}
								<button
									type="button"
									class="danger small"
									onclick={() => openPurge(p)}
									disabled={projectBusy}
								>
									Purge files
								</button>
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}

		<!-- Book-of → Lines (docs/design/book-feature.md §6). Dry run first; Apply re-derives the plan. -->
		<section>
			<h2>Migrate Book-of projects to Lines</h2>
			<InfoTip label="How the migration works">
				Every project of the retired <code>bookOf</code> kind becomes a Lines project with the expanding
				symbol: its config (through History), its layout's kind, its kind, and a republish of its online
				game. Rebuild its desktop builds from the desktop launcher first. Run the dry run, then Apply:
				it runs one project at a time. A migrated project is not listed again; one whose republish did
				not land is, until it does.
			</InfoTip>
			<div class="migration-actions">
				<form method="POST" action="?/bookOfDryRun" use:enhance>
					<button type="submit" class="small">Census and dry run</button>
				</form>
				{#if form?.action === 'bookOfDryRun' && 'plans' in form && form.plans?.length}
					{@const keys = form.plans.map((p) => p.key)}
					<label class="check"
						><input type="checkbox" bind:checked={migrationConfirm} /> I read this dry run</label
					>
					<button
						type="button"
						class="danger small"
						disabled={!migrationConfirm || migrationRunning}
						onclick={() => applyMigration(keys)}
					>
						{migrationRunning
							? `Applying ${migrationResults.length + 1} of ${keys.length}…`
							: `Apply to ${keys.length} project${keys.length === 1 ? '' : 's'}`}
					</button>
				{/if}
			</div>
			{#if form?.action === 'bookOfDryRun' && 'plans' in form && form.census}
				{@const census = form.census}
				<p class="hint">
					{census.projects.length} Book-of project{census.projects.length === 1 ? '' : 's'};
					{census.bookManifestEntries.length} manifest entr{census.bookManifestEntries.length === 1
						? 'y'
						: 'ies'} on the book mock ({census.bookManifestEntries.map((e) => e.key).join(', ') ||
						'none'}); <code>_shared/editor-templates/bookOf.json</code>
					{census.editorTemplate ? 'exists' : 'absent'}.
				</p>
				{#each form.plans as plan (plan.key)}
					{@const facts = census.projects.find((p) => p.key === plan.key)}
					<div class="migration">
						<strong>{plan.name}</strong> <code>{plan.key}</code>
						{#if plan.blockers.length}<span class="pill off">blocked</span>{/if}
						{#if facts}
							<p class="muted">
								kind {facts.kind}{facts.pendingRepublish
									? ` (republish pending: ${facts.pendingRepublish.join(', ')})`
									: ''} · config {facts.config ?? 'un-authored'} · book {facts.book
									? `${facts.book.symbol} [${facts.book.specialProperties.join(', ')}]`
									: 'none'}{facts.alreadyWild ? ' (already wild)' : ''} · bet modes {facts.betModes
									.map((m) => `${m.mode} ${m.kind} ${m.cost}×`)
									.join(', ') || '—'} · free spins {facts.freeSpins
									? JSON.stringify(facts.freeSpins)
									: 'defaults'} · {facts.potsOverlay ? 'pots overlay · ' : ''}layout {facts.layoutGameType ??
									'none stored'} · manifest {facts.manifest
									.map(
										(m) =>
											`${m.key} ${m.protocol}${m.runtime ? ` (${m.runtime})` : ' (desktop)'}${m.tableCapable ? ' table-capable' : ''}`,
									)
									.join(', ') || 'none'} · cards {facts.cards
									.map(
										(c) =>
											`${c.key}${c.desktop ? ' (desktop)' : c.testServer ? '' : ' (not test-server)'}`,
									)
									.join(', ') || 'none'}
							</p>
						{/if}
						<ul>
							{#each plan.blockers as b (b)}<li class="err">{b}</li>{/each}
							{#each plan.config.changes as c (c)}<li>config: {c}</li>{/each}
							{#if !plan.config.changes.length && !plan.blockers.length}<li>
									config: no change
								</li>{/if}
							{#if plan.layout}<li>{plan.layout}</li>{/if}
							<li>{plan.kind}</li>
							{#each plan.republish.games as g (g)}<li>republish {g}</li>{/each}
							{#each plan.republish.skipped as sk (sk.key)}<li class="muted">
									republish {sk.key}: skipped — {sk.why}
								</li>{/each}
						</ul>
					</div>
				{:else}
					<p class="hint">Nothing to migrate.</p>
				{/each}
			{/if}
			{#each migrationResults as r (r.key)}
				<div class="migration">
					<strong><code>{r.key}</code></strong>
					<span class="pill {r.status === 'migrated' ? 'on' : 'off'}">{r.status}</span>
					{#if r.error}<p class="err">{r.error}</p>{/if}
					<ul>
						{#each r.steps as step, i (i)}<li>{step}</li>{/each}
					</ul>
				</div>
			{/each}
		</section>

		<!-- The table-capable stamp on a desktop build's test-server manifest entry (book-feature §6
		     step 5): what `publish-game-via-portal.mjs --table-capable` sets, without a command line. -->
		{#snippet removeFromTestServer(key: string, updatedAt: string, warning: string)}
			{#if removingBuild === key}
				<span class="warn">{warning}</span>
				<form
					method="POST"
					action="?/removeTestServerGame"
					use:enhance={() =>
						async ({ update }) => {
							removingBuild = null;
							await update();
						}}
				>
					<input type="hidden" name="key" value={key} />
					<input type="hidden" name="updatedAt" value={updatedAt} />
					<button type="submit" class="small danger">Remove</button>
				</form>
				<button type="button" class="small" onclick={() => (removingBuild = null)}>Cancel</button>
			{:else}
				<button type="button" class="small danger" onclick={() => (removingBuild = key)}
					>Remove from test server</button
				>
			{/if}
		{/snippet}

		<section id="table-capable">
			<h2>Desktop builds: table-capable stamp</h2>
			<InfoTip label="About the stamp">
				A desktop build (its own bundle, not the shared runtime) is sold its bet table by the test
				server only when its manifest entry is stamped table-capable. The Book-of migration blocks a
				project whose desktop build is not stamped. Games whose project is deleted are listed after
				the builds, so their leftover entry can be removed.
			</InfoTip>
			<p class="warn">
				Only stamp a build rebuilt on an engine from {data.tableCapableEngine.date} (commit
				<code>{data.tableCapableEngine.commit}</code>, {data.tableCapableEngine.pr}) or later, or
				its buy will fail. The desktop launcher (v1.0.69 on) stamps such a build itself on ☁
				Publish, and an older launcher's publish clears the stamp.
			</p>
			{#if data.ownBundleBuilds.error}
				<p class="warn">Could not read the test-server manifest: {data.ownBundleBuilds.error}</p>
			{/if}
			{#if form?.action === 'setTableCapable' || form?.action === 'removeTestServerGame'}
				{#if 'error' in form && form.error}<p class="warn">{form.error}</p>{/if}
				{#if 'ok' in form && form.ok}<p class="hint">{form.ok}</p>{/if}
			{/if}
			<div class="projects">
				{#each tableCapableRows as b (b.key)}
					<div class="project-row">
						<span class="mono key">{b.key}</span>
						<span>{b.name}</span>
						<span class="muted"
							>{b.protocol} · project {b.projectKey ?? `${b.key} (no pointer)`} · published {b.updatedAt ||
								'—'}</span
						>
						{#if b.bookOf}<span class="pill cap">Book-of project</span>{/if}
						<span class="pill {b.tableCapable ? 'on' : 'off'}"
							>{b.tableCapable ? 'table-capable' : 'not stamped'}</span
						>
						<form method="POST" action="?/setTableCapable" use:enhance>
							<input type="hidden" name="key" value={b.key} />
							<input type="hidden" name="updatedAt" value={b.updatedAt} />
							<input type="hidden" name="value" value={b.tableCapable ? 'clear' : 'set'} />
							<button type="submit" class="small {b.tableCapable ? 'danger' : ''}"
								>{b.tableCapable ? 'Clear stamp' : 'Stamp table-capable'}</button
							>
						</form>
						{@render removeFromTestServer(
							b.key,
							b.updatedAt,
							'Players lose this game. A desktop ☁ Publish brings it back.',
						)}
					</div>
				{:else}
					<p class="muted">No desktop builds in the test-server manifest.</p>
				{/each}
				{#each data.ownBundleBuilds.orphans as g (g.key)}
					<div class="project-row">
						<span class="mono key">{g.key}</span>
						<span>{g.name}</span>
						<span class="muted"
							>{g.protocol} · project {g.projectKey} · published {g.updatedAt || '—'}</span
						>
						<span class="pill off">project deleted</span>
						{@render removeFromTestServer(
							g.key,
							g.updatedAt,
							'Players lose this game. Its project is deleted, so nothing republishes it.',
						)}
					</div>
				{/each}
			</div>
		</section>
	</div>

	<!-- CLIENTS -->
	<div
		id="panel-clients"
		role="tabpanel"
		aria-labelledby="tab-clients"
		hidden={tab !== 'clients'}
		tabindex="0"
	>
		<section>
			<h2>Clients</h2>
			<InfoTip label="About clients">
				Clients group projects. Granting a user a client (in the per-user panel under Users) grants
				access to every project owned by that client.
			</InfoTip>
			<div class="projects">
				{#each data.clients as c (c.key)}
					<div class="project-row">
						<span class="mono key">{c.key}</span>
						<form method="POST" action="?/renameClient" use:enhance class="rename">
							<input type="hidden" name="key" value={c.key} />
							<input name="name" type="text" value={c.name} autocomplete="off" />
							<button type="submit">Rename</button>
						</form>
						<form method="POST" action="?/deleteClient" use:enhance>
							<input type="hidden" name="key" value={c.key} />
							<button type="submit" class="danger small">Delete</button>
						</form>
					</div>
				{:else}
					<p class="muted">No clients yet.</p>
				{/each}
				<form method="POST" action="?/createClient" use:enhance class="project-row create">
					<input
						name="key"
						type="text"
						placeholder="key (e.g. borut)"
						autocomplete="off"
						required
					/>
					<input name="name" type="text" placeholder="Display name" autocomplete="off" required />
					<button type="submit">Create client</button>
				</form>
			</div>
		</section>
	</div>

	<!-- GAMES -->
	<div
		id="panel-games"
		role="tabpanel"
		aria-labelledby="tab-games"
		hidden={tab !== 'games'}
		tabindex="0"
	>
		<section>
			<h2>Games</h2>
			<InfoTip label="About games">
				Each game has its own name + launch URL, and is scoped to a project: it appears on the home
				Games grid only when that project (or its client) is selected. Leave the project as
				<em>Global</em> to show it on every selection. The launch URL gets the active project
				appended (<code>?project=…</code>). Games will live on a future dedicated game server.
				<strong>Leave the URL blank when creating</strong> and it auto-fills the standard
				test-server URL for the key (<code
					>{data.gamesBaseUrl}/&lt;key&gt;/?sessionID=demo&amp;rgs_url=…/api/&lt;key&gt;&amp;lang=en</code
				>); enter a URL only for games hosted elsewhere. The game still has to be published to that
				path to actually load. The last dropdown shows the <strong>project</strong> the game is
				scoped to — that is the project's own name, not the game's, so renaming a game here never
				changes it (rename the project on the <em>Projects</em> tab).
			</InfoTip>
			<div class="projects">
				<div class="project-row col-heads">
					<span class="key">key</span>
					<span class="rename">Game name</span>
					<span class="rename">Launch URL</span>
					<span class="rename">Project scope</span>
					<span class="del-head"></span>
				</div>
				{#each data.games as g (g.key)}
					<div class="project-row">
						<span class="mono key">{g.key}</span>
						<form method="POST" action="?/renameGame" use:enhance class="rename">
							<input type="hidden" name="key" value={g.key} />
							<input name="name" type="text" value={g.name} autocomplete="off" />
							<button type="submit">Rename</button>
						</form>
						<form method="POST" action="?/setGameUrl" use:enhance class="rename">
							<input type="hidden" name="key" value={g.key} />
							<input
								name="url"
								type="text"
								value={g.url}
								placeholder="https://…"
								autocomplete="off"
							/>
							<button type="submit">Save URL</button>
						</form>
						<form method="POST" action="?/setGameProject" use:enhance class="rename">
							<input type="hidden" name="key" value={g.key} />
							<select
								name="project"
								value={g.projectKey ?? ''}
								title="Project this game is scoped to (a project name, not the game's)"
							>
								<option value="">Global (all projects)</option>
								{#each data.projects as p (p.key)}
									<option value={p.key}>{p.name}</option>
								{/each}
							</select>
							<button type="submit">Save scope</button>
						</form>
						<form method="POST" action="?/deleteGame" use:enhance>
							<input type="hidden" name="key" value={g.key} />
							<button type="submit" class="danger small">Delete</button>
						</form>
					</div>
				{:else}
					<p class="muted">No games yet.</p>
				{/each}
				<form method="POST" action="?/createGame" use:enhance class="project-row create">
					<input
						name="key"
						type="text"
						placeholder="key (e.g. lines)"
						autocomplete="off"
						required
					/>
					<input name="name" type="text" placeholder="Display name" autocomplete="off" required />
					<input
						name="url"
						type="text"
						placeholder="https://… (blank = auto test-server URL)"
						autocomplete="off"
					/>
					<select name="project" value={data.activeProjectKey ?? ''}>
						<option value="">Global (all projects)</option>
						{#each data.projects as p (p.key)}
							<option value={p.key}>{p.name}</option>
						{/each}
					</select>
					<button type="submit">Create game</button>
				</form>
			</div>
		</section>
	</div>

	<!-- SESSIONS -->
	<div
		id="panel-sessions"
		role="tabpanel"
		aria-labelledby="tab-sessions"
		hidden={tab !== 'sessions'}
		tabindex="0"
	>
		<section>
			<h2>Sessions</h2>
			<InfoTip label="About sessions">
				Select a user in the <button type="button" class="link" onclick={() => (tab = 'users')}>
					Users
				</button> tab, then load their active sessions there to revoke individual or all sessions. The
				session list shows a colour + icon badge per state (active, expiring, expired).
			</InfoTip>
			{#if selected}
				<div class="card">
					<h3>Sessions for <span class="mono">{selected.email}</span></h3>
					<form method="POST" action="?/loadSessions" use:enhance class="inline">
						<input type="hidden" name="userId" value={selected.id} />
						<button type="submit">Load active sessions</button>
					</form>
					{#if loadedSessions}
						{#if loadedSessions.length === 0}
							<p class="muted">No active sessions.</p>
						{:else}
							<div class="sessions">
								{#each loadedSessions as s (s.id)}
									{@const state = sessionState(s.expiresAt)}
									{@const meta = SESSION_STATE_META[state]}
									<div class="session">
										<span class={`status ${meta.className}`}>
											<span class="dot" aria-hidden="true">{meta.icon}</span>
											{meta.label}
										</span>
										<span class="mono">{s.id.slice(0, 12)}…</span>
										<span class="muted">created {fmtDate(s.createdAt)}</span>
										<span class="muted">expires {fmtDate(s.expiresAt)}</span>
										<form method="POST" action="?/revokeSession" use:enhance>
											<input type="hidden" name="sessionId" value={s.id} />
											<button type="submit" class="danger small">Revoke</button>
										</form>
									</div>
								{/each}
							</div>
						{/if}
						<form method="POST" action="?/revokeAllSessions" use:enhance class="inline">
							<input type="hidden" name="userId" value={selected.id} />
							<button type="submit" class="danger">Revoke all sessions</button>
						</form>
					{/if}
				</div>
			{:else}
				<div class="card muted center">Select a user in the Users tab first.</div>
			{/if}
		</section>
	</div>

	<!-- COSTS -->
	<div
		id="panel-costs"
		role="tabpanel"
		aria-labelledby="tab-costs"
		hidden={tab !== 'costs'}
		tabindex="0"
	>
		<section>
			<h2>Costs</h2>
			<InfoTip label="About costs">
				What the pipeline is spending, per provider. Figures come straight from each provider's own
				API and are cached for ten minutes — hit <strong>Refresh</strong> to re-read them now.
				Anything marked <span class="pill est">estimate</span> is our arithmetic over usage counters rather
				than a billed figure, so reconcile against the provider's invoice, not against this page.
			</InfoTip>

			{#await data.costs}
				<p class="muted">Reading provider costs…</p>
			{:then costs}
				{@const known = costs.providers.filter((p) => p.ok && p.spendUsd != null)}
				<!-- A subset (agent spend inside the Anthropic bill) is left out while its parent
					 reports, so it isn't counted twice. -->
				{@const counted = known.filter(
					(p) => !p.includedIn || !known.some((parent) => parent.id === p.includedIn),
				)}
				{@const total = counted.reduce((sum, p) => sum + (p.spendUsd ?? 0), 0)}
				<!-- Columns follow the providers actually on the page, so a dormant one
					 (the unused LLM provider) doesn't leave a column of em dashes. -->
				{@const columns = costs.providers.map((p) => p.id)}

				<div class="cost-top">
					<div class="cost-total">
						<span class="muted">Measured spend</span>
						<strong>{usd(known.length ? total : null)}</strong>
						{#if known.length && costs.fx}
							<span class="muted eur-total">{eur(total, costs.fx.rate)}</span>
						{/if}
						<span class="muted hint">
							{#if known.length}
								across {known.length} of {costs.providers.length} providers · windows differ per provider
							{:else}
								no provider is reporting spend yet
							{/if}
						</span>
					</div>
					<form method="POST" action="?/refreshCosts" use:enhance>
						<button type="submit" class="ghost-btn">Refresh</button>
					</form>
				</div>

				<div class="cost-grid">
					{#each costs.providers as provider (provider.id)}
						<div class="card cost-card" class:unset={!provider.configured}>
							<div class="cost-head">
								<h3>{provider.label}</h3>
								{#if !provider.configured}
									<span class="pill off">not configured</span>
								{:else if !provider.ok}
									<span class="pill err">unavailable</span>
								{:else if provider.estimated}
									<span class="pill est">estimate</span>
								{:else}
									<span class="pill on">live</span>
								{/if}
							</div>

							{#if provider.configured && provider.ok}
								<div class="cost-figures">
									{#if provider.balanceUsd != null}
										<div class="figure">
											<span class="muted">Balance</span>
											<strong>{usd(provider.balanceUsd)}</strong>
											{#if costs.fx}
												<span class="muted eur">{eur(provider.balanceUsd, costs.fx.rate)}</span>
											{/if}
										</div>
									{/if}
									{#if provider.spendUsd != null}
										<div class="figure">
											<span class="muted">Spend ({provider.spendWindow ?? 'window'})</span>
											<strong>{usd(provider.spendUsd)}</strong>
											{#if costs.fx}
												<span class="muted eur">{eur(provider.spendUsd, costs.fx.rate)}</span>
											{/if}
										</div>
									{/if}
									{#if provider.ratePerHourUsd != null}
										<div class="figure">
											<span class="muted">Burn rate</span>
											<strong>{usd(provider.ratePerHourUsd)}<span class="muted">/hr</span></strong>
										</div>
									{/if}
									{#if provider.spendUsd == null && provider.ratePerHourUsd == null}
										<div class="figure">
											<span class="muted">This month</span>
											<strong class="muted">not reported</strong>
										</div>
									{/if}
								</div>
							{/if}

							{#if provider.reason}
								<p class="muted hint cost-reason">{provider.reason}</p>
							{/if}

							{#if provider.note}
								<p class="muted hint cost-reason">{provider.note}</p>
							{/if}

							{#if provider.requires && provider.requires.length > 0}
								{@const required = provider.requires}
								<p class="muted hint">
									Set
									{#each required as name, i (name)}
										<span class="mono">{name}</span>{i < required.length - 1 ? ', ' : ''}
									{/each}
									on the launcher service, then Apply changes / Deploy in Railway.
								</p>
							{/if}

							{#if provider.lines.length}
								<div class="cost-lines">
									{#each provider.lines as line (line.label)}
										<div class="cost-line">
											<span class="cost-line-label">{line.label}</span>
											{#if line.detail}
												<span class="muted cost-line-detail">{line.detail}</span>
											{/if}
											<span class="cost-line-amount mono">{usd(line.amountUsd)}</span>
										</div>
									{/each}
								</div>
							{/if}

							{#each provider.sections ?? [] as section (section.title)}
								<div class="cost-lines">
									<span class="muted cost-section-title">{section.title}</span>
									{#each section.lines as line (line.label)}
										<div class="cost-line">
											<span class="cost-line-label mono">{line.label}</span>
											{#if line.detail}
												<span class="muted cost-line-detail">{line.detail}</span>
											{/if}
											<span class="cost-line-amount mono">{usd(line.amountUsd)}</span>
										</div>
									{/each}
								</div>
							{/each}
						</div>
					{/each}
				</div>

				{#each costs.years as yearRow (yearRow.year)}
					<div class="card year-card">
						<div class="year-head">
							<h3>{yearRow.year}</h3>
							<div class="year-totals">
								<span class="muted">Year total</span>
								<strong>{usd(yearRow.totalUsd)}</strong>
								{#if yearRow.totalEur != null}
									<span class="charged">{eurAmount(yearRow.totalEur)} charged</span>
								{/if}
							</div>
						</div>

						<div class="table month-table">
							<div class="row head" style={gridStyle(columns.length)}>
								<span>Month</span>
								{#each columns as id (id)}
									<span class="num">{PROVIDER_LABELS[id] ?? id}</span>
								{/each}
								<span class="num">Total</span>
								<span class="num">Change</span>
								<span class="num">EUR charged</span>
							</div>

							{#each yearRow.months as m (m.month)}
								{@const open = isOpenMonth(costs.openMonth, m)}
								<div class="row" class:open style={gridStyle(columns.length)}>
									<span class="month-name">
										{monthName(m.month)}
										{#if open}<span class="pill est">open</span>{/if}
									</span>

									{#each columns as id (id)}
										{@const value = m.byProvider[id]}
										{@const manual = m.manualProviders.includes(id)}
										<span class="num cell">
											{#if reportsAutomatically(costs.providers, id) && !manual}
												<span class="mono">{value != null ? usd(value) : '—'}</span>
											{:else}
												<!-- RunPod and Railway can't report a period total, so their
													 cell is typed in. Without it the month silently under-counts
													 the two providers that usually cost the most. -->
												<form method="POST" action="?/setCostMonthUsd" use:enhance>
													<input type="hidden" name="provider" value={id} />
													<input type="hidden" name="year" value={m.year} />
													<input type="hidden" name="month" value={m.month} />
													<input
														name="usd"
														class="mono cell-input"
														class:manual
														type="text"
														inputmode="decimal"
														placeholder="—"
														title="Typed in — this provider can't report a monthly total"
														value={value != null && value > 0 ? value.toFixed(2) : ''}
													/>
												</form>
											{/if}
										</span>
									{/each}

									<span class="num total-cell mono"><strong>{usd(m.totalUsd)}</strong></span>
									<span class="num">
										{#if m.deltaUsd == null}
											<span class="muted">—</span>
										{:else if m.deltaUsd > 0}
											<span class="up mono">▲ {usd(m.deltaUsd)}</span>
										{:else if m.deltaUsd < 0}
											<span class="down mono">▼ {usd(Math.abs(m.deltaUsd))}</span>
										{:else}
											<span class="muted">—</span>
										{/if}
									</span>
									<span class="num eur-cell">
										<form method="POST" action="?/setCostMonthEur" use:enhance>
											<input type="hidden" name="provider" value="total" />
											<input type="hidden" name="year" value={m.year} />
											<input type="hidden" name="month" value={m.month} />
											<input
												name="eur"
												class="mono cell-input eur-input"
												type="text"
												inputmode="decimal"
												placeholder="—"
												value={m.totalEur != null ? m.totalEur.toFixed(2) : ''}
											/>
										</form>
									</span>
								</div>
							{/each}
						</div>
						<InfoTip label="About this table">
							Press Enter in any cell to save. Boxed cells are typed in — RunPod and Railway can't
							report a monthly total, so their figures come from you. Anthropic (agents) is part of
							the Anthropic bill, so it is left out of Total in any month Anthropic has a figure
							(and out of Measured spend while the Anthropic card reports). Anthropic's report lags
							a little, so agent spend can briefly run ahead of it.
						</InfoTip>
					</div>
				{:else}
					<div class="card">
						<h3>Monthly history</h3>
						<p class="muted hint">
							Nothing recorded yet. The current month starts filling in as soon as a provider
							reports a figure, and freezes when the month ends.
						</p>
					</div>
				{/each}

				<div class="card">
					<h3>Import history</h3>
					<InfoTip label="Import format">
						No provider can be asked for a past month, so history is typed in. One line per
						provider-month — <span class="mono">month, provider, amount</span> — separated by
						commas, tabs or spaces. Month can be <span class="mono">2026-05</span>,
						<span class="mono">05/2026</span>, <span class="mono">May 2026</span> or
						<span class="mono">mayo 2026</span>; amounts take either
						<span class="mono">1,234.56</span> or <span class="mono">1.234,56</span>. Lines starting
						<span class="mono">#</span> are ignored. Imported months are marked as typed in and locked,
						so the estimator never overwrites them.
					</InfoTip>

					{#if form?.action === 'importCostMonths' && form.preview}
						<div class="import-preview">
							<p class="muted hint">
								<strong>{form.preview.length}</strong> row{form.preview.length === 1 ? '' : 's'} ready
								to import. Check them, then confirm.
							</p>
							<div class="table topup-table">
								<div class="row head">
									<span>Month</span>
									<span>Provider</span>
									<span class="num">Amount</span>
								</div>
								{#each form.preview as row, i (i)}
									<div class="row">
										<span>{monthName(row.month)} {row.year}</span>
										<span>{PROVIDER_LABELS[row.provider] ?? row.provider}</span>
										<span class="mono num">{usd(row.usd)}</span>
									</div>
								{/each}
							</div>
						</div>
					{/if}

					{#if form?.action === 'importCostMonths' && form.parseErrors?.length}
						<div class="banner error import-errors">
							{#each form.parseErrors as err, i (i)}
								<div>{err}</div>
							{/each}
						</div>
					{/if}

					<form method="POST" action="?/importCostMonths" use:enhance>
						<textarea
							name="text"
							class="mono import-text"
							rows="6"
							placeholder={'2026-05, railway, 3.39\n2026-06, railway, 5.51\nJuly 2026  RunPod  58.20'}
							>{form?.action === 'importCostMonths' && form.text ? form.text : ''}</textarea
						>
						<div class="token-actions">
							<button type="submit" class="ghost-btn">Preview</button>
							{#if form?.action === 'importCostMonths' && form.preview?.length}
								<button type="submit" name="confirm" value="1">
									Import {form.preview.length} row{form.preview.length === 1 ? '' : 's'}
								</button>
							{/if}
						</div>
					</form>
				</div>

				<InfoTip label="Months and currencies">
					Months are <strong>Europe/Madrid calendar months</strong> grouped into calendar years,
					matching the Spanish tax year. The open month updates on every refresh and moves up and
					down as the providers revise their estimates; once it ends it is frozen and never
					recomputed — the providers can't rebuild a past month, so a filed figure has to stop
					moving. <strong>USD is our estimate; the EUR you enter is the real charge</strong> and is the
					number to file. They will not match exactly: card FX spread sits between them.
				</InfoTip>

				<p class="muted hint">
					Snapshot taken {fmtDate(costs.fetchedAt)}{costs.cached ? ' (cached)' : ''}.
					{#if costs.fx}
						Every provider bills in USD; euro figures convert at
						<strong>{costs.fx.rate.toFixed(4)}</strong> USD→EUR ({costs.fx.source}, published
						{costs.fx.date}). ECB publishes once per working day, so that date is often yesterday
						and holds over a weekend.
					{:else}
						Euro conversion unavailable — showing USD only rather than converting at a stale rate.
					{/if}
				</p>
			{/await}
		</section>
	</div>

	<!-- SETTINGS -->
	<div
		id="panel-settings"
		role="tabpanel"
		aria-labelledby="tab-settings"
		hidden={tab !== 'settings'}
		tabindex="0"
	>
		<section>
			<h2>Settings</h2>
			<InfoTip label="About settings">
				Build &amp; deploy secrets managed in the database (overriding any Railway env-var
				bootstrap). Only admins can view, set, or rotate these. Values are masked by default.
			</InfoTip>

			<div class="card">
				<h3>Deploy token</h3>
				<InfoTip label="About the deploy token">
					The shared token the desktop launcher fetches (<span class="mono"
						>GET /api/launcher/deploy-token</span
					>) and injects into game builds so <span class="mono">bake:doc</span>,
					<span class="mono">pull:assets</span>, and the editor exports run authenticated. The
					launcher endpoint requires the <strong>Build &amp; publish games</strong> capability
					(grant it per role or per user under
					<button type="button" class="link" onclick={() => (tab = 'roles')}>Roles</button>).
					Rotating requires game rebuilds to pick up the new token; already-deployed (baked) games
					are unaffected since they don't use it at runtime.
				</InfoTip>

				<div class="token-status">
					<span class="muted">Current</span>
					{#if data.deployToken.configured}
						{#if data.deployToken.masked}
							<span class="mono token-masked">{data.deployToken.masked}</span>
						{/if}
						<span class="pill on">configured</span>
					{:else}
						<span class="mono muted">— not configured —</span>
						<span class="pill off">unset</span>
					{/if}
				</div>

				{#if revealedDeployToken}
					<div class="token-reveal">
						<label for="revealed-token">Revealed token (copy now — it re-masks on reload)</label>
						<input
							id="revealed-token"
							class="mono"
							type="text"
							readonly
							value={revealedDeployToken}
							onfocus={(e) => e.currentTarget.select()}
						/>
					</div>
				{/if}

				{#if data.isOwner}
					<div class="token-actions">
						<form method="POST" action="?/revealDeployToken" use:enhance>
							<button type="submit" class="ghost-btn">Reveal current</button>
						</form>
						<form method="POST" action="?/rotateDeployToken" use:enhance>
							<button type="submit">Rotate (generate new)</button>
						</form>
					</div>

					<form method="POST" action="?/setDeployToken" use:enhance class="inline token-set">
						<label class="grow">
							Set token (typed value)
							<input
								name="token"
								type="text"
								autocomplete="off"
								placeholder="paste or type a token"
							/>
						</label>
						<button type="submit">Save</button>
					</form>
				{:else}
					<p class="muted hint">Only an admin can see, set or rotate the deploy token.</p>
				{/if}
			</div>

			<div class="card">
				<h3>Layout profile (pipeline default)</h3>
				<InfoTip label="About the layout profile">
					The default set of layout buckets — each with a design resolution/aspect and the window
					rule that selects it — seeded into <strong>every</strong> project that hasn't authored its own
					(Scene Editor → Game Settings → Layout). Changing this reshapes the editor preview frame + HUD
					box and the runtime bucket selection for all such games.
				</InfoTip>
				{#if data.layoutProfile.custom}
					<span class="pill on">custom default set</span>
				{:else}
					<span class="pill off">using built-in default</span>
				{/if}

				<LayoutProfileEditor bind:profile={layoutProfile} />

				<div class="token-actions">
					<form
						method="POST"
						action="?/saveLayoutProfile"
						use:enhance
						onsubmit={(e) => {
							const el = e.currentTarget.querySelector('input[name=profile]');
							if (el instanceof HTMLInputElement) el.value = JSON.stringify(layoutProfile);
						}}
					>
						<input type="hidden" name="profile" value="" />
						<button type="submit">Save pipeline default</button>
					</form>
					{#if data.layoutProfile.custom}
						<form
							method="POST"
							action="?/resetLayoutProfile"
							use:enhance={() => {
								return async ({ update }) => {
									await update();
									layoutProfile = structuredClone(data.layoutProfile.profile) as LayoutProfile;
								};
							}}
						>
							<button type="submit" class="ghost-btn">Revert to built-in</button>
						</form>
					{/if}
				</div>
			</div>

			<div class="card">
				<h3>Engine boot mark</h3>
				<InfoTip label="About the boot mark">
					The rig that opens <strong>every</strong> game — the engine's own mark, shown before the
					game's splash. This replaced the old vendor logo, so it is admin-owned: a client cannot
					change it from their project. Pick from the shared rig library (<span class="mono"
						>_shared/spines/</span
					>). Rigs are authored per project, so get one in there with
					<strong>Bring a rig into the shared library</strong> below. A game picks up a change on
					its <strong>next publish</strong>; already-open games keep the mark they booted with.
				</InfoTip>
				{#if data.bootSplash.engine}
					<span class="pill on">{data.bootSplash.engine.bundle}</span>
				{:else}
					<span class="pill off">no engine mark</span>
				{/if}

				{#if data.bootSplash.bundles.length === 0}
					<p class="muted hint">
						The shared library is empty — use <strong>Bring a rig into the shared library</strong>
						below to copy one in from a project, then pick it here.
					</p>
				{/if}

				<form
					method="POST"
					action="?/saveBootSplash"
					use:enhance={() => {
						return async ({ update }) => {
							// `reset: false` — a native form reset blanks the inputs while the bound state
							// keeps its value, which is what wiped the Animation box on every save.
							await update({ reset: false });
							reseedBootMark();
						};
					}}
					class="boot-mark"
				>
					<label>
						Rig bundle
						<select name="bundle" bind:value={bootBundle}>
							<option value="">— none (skip the engine splash) —</option>
							{#each data.bootSplash.bundles as b (b.folder)}
								<option value={b.folder}>{b.name}</option>
							{/each}
							{#if bootBundle && !data.bootSplash.bundles.some((b) => b.folder === bootBundle)}
								<!-- The saved bundle is no longer in the library (renamed or removed). Keep it
								     selectable so saving something else is a deliberate act, not an accident of
								     the dropdown silently falling back to the first entry. -->
								<option value={bootBundle}>{bootBundle} (missing)</option>
							{/if}
						</select>
					</label>
					<label>
						Animation
						{#if bootAnimations.length > 0}
							<select name="animation" bind:value={bootAnimation}>
								<option value="">— first clip ({bootAnimations[0]}) —</option>
								{#each bootAnimations as a (a)}
									<option value={a}>{a}</option>
								{/each}
								{#if bootAnimation && !bootAnimations.includes(bootAnimation)}
									<!-- Saved clip is not on this skeleton (renamed, or the bundle changed under
									     it). Keep it visible and labelled instead of silently snapping to another
									     clip — the runtime falls back to the first, and you should know that. -->
									<option value={bootAnimation}>{bootAnimation} (not on this rig)</option>
								{/if}
							</select>
						{:else}
							<input
								name="animation"
								type="text"
								autocomplete="off"
								placeholder="blank uses the first clip"
								bind:value={bootAnimation}
							/>
						{/if}
					</label>
					<label class="boot-mark-colour">
						Background
						<ColorField bind:value={bootBackground} title="Colour painted behind the mark" />
						<input type="hidden" name="background" value={bootBackground} />
					</label>
					<label class="boot-mark-size">
						Size <span class="mono">{bootSize.toFixed(2)}×</span>
						<input
							type="range"
							min={BOOT_SPLASH_MIN_SIZE}
							max={BOOT_SPLASH_MAX_SIZE}
							step="0.05"
							bind:value={bootSize}
						/>
						<input type="hidden" name="size" value={bootSize} />
					</label>
					<button type="submit">Save engine mark</button>
				</form>

				<div class="boot-preview-row">
					<BootMarkPreview
						entry={bootEntry}
						animation={bootAnimation}
						size={bootSize}
						background={bootBackground}
						bind:animations={bootAnimations}
					/>
					<div class="boot-saved">
						<span class="muted">Currently saved</span>
						{#if data.bootSplash.engine}
							<dl>
								<dt>Rig</dt>
								<dd class="mono">{data.bootSplash.engine.bundle}</dd>
								<dt>Animation</dt>
								<dd class="mono">{data.bootSplash.engine.animation ?? '(first clip)'}</dd>
								<dt>Size</dt>
								<dd class="mono">{(data.bootSplash.engine.size ?? 1).toFixed(2)}×</dd>
							</dl>
						{:else}
							<p class="muted">Nothing set — games open on their own splash.</p>
						{/if}
					</div>
				</div>
				<InfoTip label="Size and animation">
					<strong>Size</strong> is a multiplier on the automatic fit, not an absolute size — 1.00×
					is the mark scaled to sit inside a safe box, so it holds on every screen. Above ~1.6× it
					can run past the viewport edges. You'll see the change on a game's next publish.
					<br />
					Leave <strong>Animation</strong> blank only if the skeleton's first clip is the right one —
					a rig left on its setup pose renders empty, which looks like a broken splash rather than an
					unset one.
				</InfoTip>

				<hr class="boot-rule" />

				<h4>Bring a rig into the shared library</h4>
				<InfoTip label="About promoting">
					Rigs are authored inside a project, so a new mark starts life at
					<span class="mono">&lt;client&gt;/&lt;project&gt;/spines/</span>. This copies one into
					<span class="mono">_shared/spines/</span> so it can be picked above. It is a
					<strong>copy</strong>, not a link — the engine mark must not break if that project is
					renamed or deleted. Re-promoting the same name overwrites it.
					<br />
					Not to be confused with <span class="mono">_shared/rigs/</span>, which holds skeleton
					documents (no atlas, no textures) that you <em>apply</em> onto art in the Rigger — a game cannot
					load those.
				</InfoTip>

				<form
					method="POST"
					action="?/promoteRig"
					use:enhance={() => {
						return async ({ update }) => await update({ reset: false });
					}}
					class="boot-mark"
				>
					<label>
						Project
						<select
							name="project"
							bind:value={promoteProject}
							onchange={() => loadPromotableBundles(promoteProject)}
						>
							<option value="">— pick a project —</option>
							{#each data.projects as p (p.key)}
								<option value={p.key}>{p.name}</option>
							{/each}
						</select>
					</label>
					<label>
						Rig bundle
						<select name="bundle" bind:value={promoteBundle} disabled={promoteBundles.length === 0}>
							<option value="">{promoteBusy ? 'loading…' : '— pick a bundle —'}</option>
							{#each promoteBundles as b (b.folder)}
								<option value={b.folder}>{b.name}</option>
							{/each}
						</select>
					</label>
					<button type="submit" disabled={!promoteProject || !promoteBundle}>
						Copy to shared library
					</button>
				</form>
				{#if promoteNote}
					<p class="muted hint">{promoteNote}</p>
				{/if}
			</div>

			<div class="card">
				<h3>Edge cache &amp; build</h3>
				<InfoTip label="About the purge">
					Asks Cloudflare to drop its cached copies for the
					<span class="mono">invisiblewall.org</span> zone. Both
					<span class="mono">app.</span> and <span class="mono">games.invisiblewall.org</span> are
					DNS-only, so neither has a Cloudflare copy and this purge drops nothing for them. The
					button only matters if a host is switched to proxied. For a game serving a stale file,
					reload it with <span class="mono">?cb=&lt;anything&gt;</span>, then check
					<span class="mono">lastHydrate</span> on the games host's
					<span class="mono">/healthz</span> (see <span class="mono">docs/INFRA.md</span>, "Game
					freshness").
				</InfoTip>

				<div class="token-status">
					<span class="muted">Running build</span>
					<span class="mono token-masked">{data.buildId}</span>
					{#if data.cfConfigured}
						<span class="pill on">CF purge ready</span>
					{:else}
						<span class="pill off">CF not configured</span>
					{/if}
				</div>

				<div class="token-actions">
					<form method="POST" action="?/purgeCache" use:enhance>
						<button type="submit" disabled={!data.cfConfigured}
							>Purge edge cache (whole zone)</button
						>
					</form>
				</div>
			</div>

			<div class="card">
				<h3>ComfyUI R&amp;D pod fleet</h3>
				<InfoTip label="About the pod fleet">
					The on-demand RunPod GPUs behind the <a class="link" href={resolve('/comfyui')}>ComfyUI</a
					>
					tool. Artists pick a card and start it (if it's out of free GPUs they try the next); pods auto-stop
					after an idle window so the GPU only bills while work is happening. A non-empty ComfyUI render
					queue counts as activity, so a running render is never interrupted. Each pod's ComfyUI URL is
					derived from its id (<span class="mono">https://&lt;id&gt;-8188.proxy.runpod.net</span>).
				</InfoTip>
				{#if !data.runpod.configured}
					<p class="muted hint">
						<strong>Not configured</strong> — set
						<span class="mono">RUNPOD_API_KEY</span> in the launcher environment and add at least
						one pod below (a legacy <span class="mono">RUNPOD_POD_ID</span> env still works as a single
						"Default" pod).
					</p>
				{/if}

				<form method="POST" action="?/setRunpodPods" use:enhance class="runpod-fleet">
					{#each runpodPods as pod, i (i)}
						{@const live = runpodStatusOf(pod.id)}
						<div class="pod-edit">
							<label class="grow">
								Pod id
								<input
									name="podId"
									type="text"
									autocomplete="off"
									bind:value={pod.id}
									placeholder="runpod pod id"
								/>
							</label>
							<label class="grow">
								Label
								<input
									name="podLabel"
									type="text"
									autocomplete="off"
									bind:value={pod.label}
									placeholder="e.g. RTX 4090"
								/>
							</label>
							<div class="pod-live">
								{#if live}
									{#if live.status === 'running'}
										<span class="pill on">{live.ready ? 'running' : 'warming'}</span>
									{:else if live.status === 'starting'}
										<span class="pill off">starting</span>
									{:else if live.status === 'stopped'}
										<span class="pill off">stopped</span>
									{:else}
										<span class="pill off" title={podStatusReasonTitle(live.statusReason)}>
											{podStatusReasonLabel(live.statusReason)}
										</span>
									{/if}
								{:else}
									<span class="pill off">—</span>
								{/if}
							</div>
							{#if savedPod(pod.id)}
								{@const saved = savedPod(pod.id)}
								<div class="pod-icons">
									<IconButton
										icon="migrate"
										label={live?.status === 'stopped'
											? 'Migrate: move this pod to a machine with a free GPU'
											: 'Migrate (stop the pod first)'}
										disabled={live?.status !== 'stopped'}
										onclick={() => {
											runpodActionError = '';
											migrateTarget = saved ?? null;
										}}
									/>
									<IconButton
										icon="link"
										label="Re-link: point this entry at a pod made in the RunPod console"
										onclick={() => saved && openRelink(saved)}
									/>
								</div>
							{/if}
							<button type="button" class="ghost-btn" onclick={() => removeRunpodPod(i)}
								>Remove</button
							>
						</div>
					{/each}
					<div class="token-actions">
						<button type="button" class="ghost-btn" onclick={addRunpodPod}>+ Add pod</button>
						<button type="submit">Save fleet</button>
					</div>
				</form>

				{#if runpodNote}
					<p class={runpodNote.ok ? 'muted hint' : 'warn'}>{runpodNote.text}</p>
				{/if}

				<form method="POST" action="?/setRunpodIdle" use:enhance class="runpod-idle">
					<label class="check">
						<input type="checkbox" name="enabled" value="true" checked={data.runpod.idleEnabled} />
						Enable idle auto-stop
					</label>
					<label class="minutes">
						Idle minutes
						<input
							name="minutes"
							type="number"
							min="1"
							step="1"
							value={data.runpod.idleMinutes}
							placeholder={String(data.runpod.idleDefaultMinutes)}
						/>
					</label>
					<button type="submit">Save idle settings</button>
				</form>

				{#if data.runpod.configured && data.runpod.pods.length}
					<div class="pod-stops">
						<span class="muted hint">Manual stop:</span>
						{#each data.runpod.pods as p (p.id)}
							<form method="POST" action="?/stopRunpodPod" use:enhance>
								<input type="hidden" name="podId" value={p.id} />
								<button type="submit" class="ghost-btn">Stop {p.label}</button>
							</form>
						{/each}
					</div>
				{/if}
			</div>

			<div class="card">
				<h3>Invisible Director</h3>
				<InfoTip label="About the run budget">
					Each Director run stops and asks before it spends past its budget. A run copies the cap
					when it starts, so a change here applies to new runs only. Default
					<strong>${data.director.budgetDefaultUsd}</strong>.
				</InfoTip>
				<form method="POST" action="?/setDirectorBudget" use:enhance class="runpod-idle">
					<label class="minutes">
						Run budget (USD)
						<input
							name="budgetUsd"
							type="number"
							min={data.director.budgetMinUsd}
							max={data.director.budgetMaxUsd}
							step="0.01"
							value={data.director.budgetUsd}
						/>
					</label>
					<button type="submit">Save budget</button>
				</form>
				<InfoTip label="Repair budget">
					A game repair run renders nothing, so it has its own, smaller cap. Default
					<strong>${data.director.repairBudgetDefaultUsd}</strong>.
				</InfoTip>
				<form method="POST" action="?/setDirectorRepairBudget" use:enhance class="runpod-idle">
					<label class="minutes">
						Repair run budget (USD)
						<input
							name="budgetUsd"
							type="number"
							min={data.director.budgetMinUsd}
							max={data.director.budgetMaxUsd}
							step="0.01"
							value={data.director.repairBudgetUsd}
						/>
					</label>
					<button type="submit">Save repair budget</button>
				</form>

				<h4 class="director-sub">Pipeline bug fix runs</h4>
				<InfoTip label="Fix run budget">
					A fix run on a pipeline bug runs Claude Code in GitHub Actions and stops at its own cap.
					Default <strong>${data.pipelineFix.budgetDefaultUsd}</strong>.
				</InfoTip>
				<form method="POST" action="?/setPipelineFixBudget" use:enhance class="runpod-idle">
					<label class="minutes">
						Fix run budget (USD)
						<input
							name="budgetUsd"
							type="number"
							min={data.director.budgetMinUsd}
							max={data.director.budgetMaxUsd}
							step="0.01"
							value={data.pipelineFix.budgetUsd}
						/>
					</label>
					<button type="submit">Save fix run budget</button>
				</form>
				<InfoTip label="Diagnose run budget">
					A diagnose run reproduces a pipeline bug and offers options without changing a file, and
					stops at its own cap. Default <strong>${data.pipelineFix.diagnoseBudgetDefaultUsd}</strong
					>.
				</InfoTip>
				<form method="POST" action="?/setPipelineDiagnoseBudget" use:enhance class="runpod-idle">
					<label class="minutes">
						Diagnose run budget (USD)
						<input
							name="budgetUsd"
							type="number"
							min={data.director.budgetMinUsd}
							max={data.director.budgetMaxUsd}
							step="0.01"
							value={data.pipelineFix.diagnoseBudgetUsd}
						/>
					</label>
					<button type="submit">Save diagnose run budget</button>
				</form>
				<InfoTip label="Resolve conflict budget">
					A Resolve conflict run merges main into a change and proposes how to settle what
					conflicts; nothing is pushed until a person accepts. It stops at its own cap, and its
					spend counts toward the monthly ceiling. Default
					<strong>${data.pipelineFix.mergeMainBudgetDefaultUsd}</strong>.
				</InfoTip>
				<form method="POST" action="?/setPipelineMergeMainBudget" use:enhance class="runpod-idle">
					<label class="minutes">
						Resolve conflict budget (USD)
						<input
							name="budgetUsd"
							type="number"
							min={data.director.budgetMinUsd}
							max={data.director.budgetMaxUsd}
							step="0.01"
							value={data.pipelineFix.mergeMainBudgetUsd}
						/>
					</label>
					<button type="submit">Save resolve conflict budget</button>
				</form>
				<InfoTip label="Monthly ceiling">
					Once this calendar month's fix runs have spent the ceiling, new ones are refused; a run
					already going is never stopped. Default
					<strong>${data.pipelineFix.monthlyDefaultUsd}</strong>.
				</InfoTip>
				<form method="POST" action="?/setPipelineFixMonthly" use:enhance class="runpod-idle">
					<label class="minutes">
						Monthly ceiling (USD)
						<input
							name="monthlyUsd"
							type="number"
							min={data.pipelineFix.monthlyMinUsd}
							max={data.pipelineFix.monthlyMaxUsd}
							step="0.01"
							value={data.pipelineFix.monthlyUsd}
						/>
					</label>
					<button type="submit">Save ceiling</button>
				</form>
				<InfoTip label="Live fix runs">
					How many fix runs may be going at once, over every bug. Default
					<strong>{data.pipelineFix.maxLiveDefault}</strong>.
				</InfoTip>
				<form method="POST" action="?/setPipelineFixMaxLive" use:enhance class="runpod-idle">
					<label class="minutes">
						At most at once
						<input
							name="maxLive"
							type="number"
							min={data.pipelineFix.maxLiveMin}
							max={data.pipelineFix.maxLiveMax}
							step="1"
							value={data.pipelineFix.maxLive}
						/>
					</label>
					<button type="submit">Save</button>
				</form>

				<h4 class="director-sub">Abandoned mockups and QA drafts</h4>
				<InfoTip label="About the cleanup">
					Mockups uploaded under a key that never became a game. Clears every such key with no
					project, no run and nothing uploaded for the days below (default
					<strong>{data.director.pendingMockupDaysDefault}</strong>). An existing project's files
					are never touched. The same click clears QA's draft copies of a project whose runs all
					ended 14 days ago, and any unfinished draft over an hour old.
				</InfoTip>
				<form method="POST" action="?/sweepDirectorMockups" use:enhance class="runpod-idle">
					<label class="minutes">
						Older than (days)
						<input
							name="days"
							type="number"
							min={data.director.pendingMockupDaysMin}
							max={data.director.pendingMockupDaysMax}
							step="1"
							value={data.director.pendingMockupDays}
						/>
					</label>
					<button type="submit">Clear abandoned mockups</button>
				</form>

				<h4 class="director-sub">
					Prices
					{#if data.director.pricingSource === 'override'}
						<span class="pill est">override</span>
					{:else}
						<span class="pill on">pricing.json</span>
					{/if}
				</h4>
				<InfoTip label="About pricing">
					From <span class="mono">services/director-worker/pricing.json</span> (a reviewed file — changing
					it is a pipeline change). Each call is priced when it is recorded.
				</InfoTip>
				{#if data.director.pricingOverrideError}
					<p class="banner error">
						The stored override is ignored: {data.director.pricingOverrideError}
					</p>
				{/if}
				<div class="cost-lines">
					{#each Object.entries(data.director.pricing.perMTok) as [model, rate] (model)}
						<div class="cost-line">
							<span class="cost-line-label mono">{model}</span>
							<span class="muted cost-line-detail">per MTok in / out</span>
							<span class="cost-line-amount mono">{usd(rate.input)} / {usd(rate.output)}</span>
						</div>
					{/each}
					<div class="cost-line">
						<span class="cost-line-label">Cache read / write</span>
						<span class="muted cost-line-detail">× input price</span>
						<span class="cost-line-amount mono"
							>{data.director.pricing.cacheReadMultiplier}× / {data.director.pricing
								.cacheWriteMultiplier}×</span
						>
					</div>
					{#each Object.entries(data.director.pricing.runpod.perSecondByGpu) as [gpu, rate] (gpu)}
						<div class="cost-line">
							<span class="cost-line-label">RunPod {gpu}</span>
							<span class="muted cost-line-detail">
								per second
								{#if data.director.pricing.runpod.placeholder}
									<span class="pill err">placeholder</span>
								{/if}
							</span>
							<span class="cost-line-amount mono">${rate}</span>
						</div>
					{/each}
				</div>

				<form
					method="POST"
					action="?/setDirectorPricingOverride"
					use:enhance
					class="director-override"
				>
					<p class="muted hint" id="director-override-hint">
						<strong>Override (optional):</strong> JSON in the same shape as pricing.json, every
						field optional, e.g.
						<span class="mono">{'{"perMTok":{"claude-opus-5-5":{"output":18}}}'}</span>. Leave empty
						to use the file.
					</p>
					<textarea
						name="override"
						class="mono import-text"
						rows="4"
						placeholder={'{}'}
						aria-label="Price override JSON"
						aria-describedby="director-override-hint"
						>{form?.action === 'setDirectorPricingOverride' && form.override
							? form.override
							: data.director.pricingOverride}</textarea
					>
					<div class="token-actions">
						<button type="submit">Save override</button>
					</div>
				</form>
			</div>
		</section>
	</div>
</div>

<!--
	The two destructive project actions. The forms carry no visible controls — the modal
	is the only way to submit them, so neither action can be triggered by a stray click
	or an Enter key in the row grid.
-->
<form
	method="POST"
	action="?/deleteProject"
	bind:this={deleteFormEl}
	use:enhance={() => {
		projectBusy = true;
		projectActionError = '';
		// The dialog stays up, un-dismissable, until the server has answered.
		return async ({ result, update }) => {
			if (result.type === 'failure' || result.type === 'error') {
				projectActionError =
					result.type === 'failure'
						? String(result.data?.error ?? 'Delete failed.')
						: `Delete failed: ${result.error?.message ?? 'unknown error'}`;
				projectBusy = false;
				return;
			}
			deleteTarget = null;
			await update();
			projectBusy = false;
		};
	}}
>
	<input type="hidden" name="key" value={deleteTarget?.key ?? ''} />
</form>

<form
	method="POST"
	action="?/purgeProject"
	bind:this={purgeFormEl}
	use:enhance={({ formData }) => {
		// Set on the FormData, NOT via a hidden input: Svelte flushes template effects in a
		// microtask, but `requestSubmit()` dispatches `submit` synchronously and enhance
		// builds `new FormData(form)` before its first await — so a bound hidden input still
		// carries the PREVIOUS value on the first click, and every purge would be rejected
		// as a mistyped key until you clicked twice.
		formData.set('confirmKey', purgeConfirmKey);
		projectBusy = true;
		projectActionError = '';
		return async ({ result, update }) => {
			if (result.type === 'failure' || result.type === 'error') {
				// A refused OR crashed purge must never look like a completed one — after a
				// partial failure the operator needs to be told, not returned to a clean page.
				projectActionError =
					result.type === 'failure'
						? String(result.data?.error ?? 'Purge failed.')
						: `Purge failed: ${result.error?.message ?? 'unknown error'}`;
				projectBusy = false;
				return;
			}
			purgeTarget = null;
			purgeConfirmKey = '';
			await update();
			// Released only after the reload lands, so the row buttons can't be clicked
			// against a stale grid.
			projectBusy = false;
		};
	}}
>
	<input type="hidden" name="key" value={purgeTarget?.key ?? ''} />
</form>

<ConfirmDialog
	open={deleteTarget !== null}
	title={`Delete “${deleteTarget?.name ?? ''}”?`}
	confirmLabel="Delete project"
	danger
	busy={projectBusy}
	busyLabel="Deleting…"
	error={projectActionError}
	onconfirm={() => deleteFormEl?.requestSubmit()}
	oncancel={() => (deleteTarget = null)}
>
	{#snippet body()}
		<p>
			<code>{deleteTarget?.key}</code> disappears from every picker and tool. Its files are
			<strong>not</strong> deleted — you can restore it from the Deleted projects list below.
		</p>
		{#if footprintError}
			<p class="warn">Could not read its files: {footprintError}</p>
		{:else if footprint === null}
			<p class="muted">Checking what it owns…</p>
		{:else}
			<p>
				Keeping <strong>{footprint.objects.toLocaleString()}</strong> files ({sizeLabel(
					footprint.bytes,
				)}) in R2.
			</p>
			{#if footprint.games.length > 0}
				<p class="warn">
					Unregisters {footprint.games.length} published game{footprint.games.length === 1
						? ''
						: 's'}: {footprint.games.map((g) => g.name).join(', ')}. Restoring the project does not
					bring them back.
				</p>
			{/if}
		{/if}
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={purgeTarget !== null}
	title={`Permanently delete “${purgeTarget?.name ?? ''}” files?`}
	confirmLabel="Purge permanently"
	danger
	requireText={purgeTarget?.key ?? ''}
	requireHint={`Type ${purgeTarget?.key ?? ''} to confirm`}
	busy={projectBusy}
	busyLabel="Purging…"
	blocked={footprint === null ||
		footprintError !== '' ||
		footprint.collidesWith.length > 0 ||
		footprint.strayPrefixes.length > 0}
	error={projectActionError}
	onconfirm={(typed) => {
		purgeConfirmKey = typed;
		purgeFormEl?.requestSubmit();
	}}
	oncancel={() => (purgeTarget = null)}
>
	{#snippet body()}
		{#if footprintError}
			<p class="warn">Could not read its files: {footprintError}</p>
		{:else if footprint === null}
			<p class="muted">Counting files…</p>
		{:else if footprint.collidesWith.length > 0}
			<p class="warn">
				Blocked: {footprint.collidesWith.join(', ')} shares this project's R2 folder, so purging would
				destroy that project's work too. Rename one of them first.
			</p>
		{:else if footprint.strayPrefixes.length > 0}
			<p class="warn">
				Blocked: this project also has files at {footprint.strayPrefixes.join(', ')}, outside the
				folders this purge covers — it was most likely moved to another client after those were
				written. Purging now would strand them with no project left to delete them from. Move or
				delete them in the FTP Browser first.
			</p>
		{:else}
			<p>
				This deletes <strong>{footprint.objects.toLocaleString()}</strong> files ({sizeLabel(
					footprint.bytes,
				)}) from
				{#each footprint.roots as root (root)}
					<code>{root}</code>
				{/each}
				and removes the project row.
			</p>
			<p class="warn">There is no undo. Nothing recovers this.</p>
		{/if}
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={migrateTarget !== null}
	title={`Migrate “${migrateTarget?.label ?? ''}”?`}
	message="Creates a new pod on a machine with a free GPU, moves this fleet entry to it and deletes the old pod. Data on the Network Volume is kept."
	confirmLabel="Migrate"
	busy={runpodBusy}
	busyLabel="Migrating…"
	error={runpodActionError}
	onconfirm={runMigrate}
	oncancel={() => (migrateTarget = null)}
>
	{#snippet body()}
		<p class="muted">
			Same image, GPU type, ports, env and volume, in the same data centre. The new pod starts
			running. Anything installed outside <code>/workspace</code> on the old pod is lost.
		</p>
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={relinkTarget !== null}
	title={`Re-link “${relinkTarget?.label ?? ''}”`}
	confirmLabel="Re-link"
	busy={runpodBusy}
	busyLabel="Saving…"
	blocked={!relinkPick}
	error={runpodActionError}
	onconfirm={runRelink}
	oncancel={() => (relinkTarget = null)}
>
	{#snippet body()}
		{#if relinkChoices === null}
			<p class="muted">Listing the pods on the RunPod account…</p>
		{:else if relinkChoices.length === 0}
			<p class="muted">No pod on the account is free to take this entry.</p>
		{:else}
			{#if relinkOldExists}
				<p class="warn">
					RunPod still has <code>{relinkTarget?.id}</code>. Re-linking leaves it on the account.
				</p>
			{/if}
			<div class="relink-list">
				{#each relinkChoices as c (c.id)}
					<label class="check">
						<input type="radio" name="relinkPick" value={c.id} bind:group={relinkPick} />
						<span class="mono">{c.id}</span>
						{c.name ?? ''}
						{#if c.status}<span class="muted">· {c.status.toLowerCase()}</span>{/if}
						{#if c.match === 'name'}<span class="pill on">same name</span>
						{:else if c.match === 'gpu'}<span class="pill off">same GPU</span>{/if}
					</label>
				{/each}
			</div>
		{/if}
	{/snippet}
</ConfirmDialog>

<style>
	.shell {
		width: 100%;
		box-sizing: border-box;
		padding: 32px clamp(24px, 4vw, 64px) 64px;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 24px;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 9px;
		font-weight: 700;
		letter-spacing: 0.14em;
		color: #7ee0c0;
		font-size: 15px;
	}
	.ghost {
		background: transparent;
		border: 1px solid #333;
		color: #aaa;
		padding: 7px 13px;
		border-radius: 8px;
		text-decoration: none;
		font-size: 13px;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 24px;
		padding: 4px;
		background: #121218;
		border: 1px solid #222;
		border-radius: 12px;
		width: fit-content;
		max-width: 100%;
	}
	.tab {
		background: transparent;
		border: none;
		color: #999;
		padding: 8px 16px;
		border-radius: 8px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		letter-spacing: 0.03em;
	}
	.tab:hover {
		color: #ddd;
		background: #181820;
	}
	.tab.active {
		background: #6b5bff;
		color: #fff;
	}
	.tab:focus-visible {
		outline: 2px solid #6b5bff;
		outline-offset: 2px;
	}
	h2 {
		font-size: 13px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #888;
	}
	h3 {
		font-size: 15px;
		margin: 0 0 14px;
	}
	h4 {
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #888;
		margin: 20px 0 8px;
	}
	.banner {
		padding: 10px 14px;
		border-radius: 8px;
		font-size: 13px;
	}
	.banner.error {
		background: #2c1618;
		color: #ff9d9d;
	}
	.banner.ok {
		background: #16291f;
		color: #7ee0c0;
	}
	.muted {
		color: #888;
	}
	.center {
		text-align: center;
		padding: 40px;
	}
	.mono {
		font-family: ui-monospace, monospace;
	}
	.link {
		background: none;
		border: none;
		padding: 0;
		color: #8ab4ff;
		font: inherit;
		cursor: pointer;
		text-decoration: underline;
	}
	.table {
		display: flex;
		flex-direction: column;
		border: 1px solid #222;
		border-radius: 10px;
		overflow: hidden;
		font-size: 13px;
	}
	.row {
		display: grid;
		grid-template-columns: 2fr 1fr 1fr 1.6fr 1.6fr 1.6fr 0.7fr;
		gap: 8px;
		align-items: center;
		padding: 10px 14px;
		text-align: left;
		background: #121218;
		border: none;
		border-top: 1px solid #1d1d24;
		color: #ddd;
		cursor: pointer;
		font: inherit;
	}
	.row.head {
		background: #0e0e13;
		color: #777;
		text-transform: uppercase;
		font-size: 11px;
		letter-spacing: 0.04em;
		cursor: default;
	}
	.row:not(.head):hover {
		background: #181820;
	}
	.row.selected {
		background: #1c1830;
	}
	.tools-table .tools-head,
	.tools-table .tools-row {
		grid-template-columns: 2fr 1.5fr 1fr;
		cursor: default;
	}
	.email {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.you {
		font-style: normal;
		font-size: 10px;
		background: #2a2440;
		color: #c8a3ff;
		padding: 1px 6px;
		border-radius: 999px;
	}
	.role {
		text-transform: capitalize;
		color: #c8a3ff;
	}
	.pill {
		justify-self: start;
		padding: 1px 8px;
		border-radius: 999px;
		font-size: 11px;
	}
	.migration-actions {
		display: flex;
		gap: 16px;
		align-items: center;
		flex-wrap: wrap;
		margin: 8px 0;
	}
	.migration {
		margin: 12px 0;
		padding: 8px 12px;
		border: 1px solid #2a2a33;
		border-radius: 6px;
	}
	.migration ul {
		margin: 6px 0 0;
		padding-left: 18px;
	}
	.migration .err {
		color: #ff9d9d;
	}
	.pill.on {
		background: #16291f;
		color: #7ee787;
	}
	.pill.off {
		background: #2c1618;
		color: #ff9d9d;
	}
	.pill.cap {
		background: #2a2430;
		color: #c8a3ff;
	}
	.warn {
		color: #ffb86b;
	}
	.cols {
		display: grid;
		grid-template-columns: 320px 1fr;
		gap: 16px;
		margin-top: 24px;
		align-items: start;
	}
	.card {
		background: #16161c;
		border: 1px solid #222;
		border-radius: 12px;
		padding: 18px;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #888;
	}
	input,
	select {
		background: #0f0f14;
		border: 1px solid #2a2a33;
		border-radius: 8px;
		padding: 8px 10px;
		color: #e8e8ee;
		font-size: 13px;
		text-transform: none;
		letter-spacing: normal;
	}
	input:focus,
	select:focus {
		outline: none;
		border-color: #6b5bff;
	}
	button {
		background: #6b5bff;
		border: none;
		border-radius: 8px;
		padding: 9px 14px;
		color: #fff;
		font-size: 13px;
		cursor: pointer;
		white-space: nowrap;
	}
	button.danger {
		background: #7a2230;
	}
	button.small {
		padding: 5px 10px;
		font-size: 12px;
	}
	button.toggle {
		background: transparent;
		border: 1px solid #3a3a48;
		color: #b9b9c6;
	}
	button.toggle.on {
		background: #6b5bff;
		border-color: #6b5bff;
		color: #fff;
	}
	button.toggle:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.inline {
		display: flex;
		gap: 10px;
		align-items: flex-end;
		margin-bottom: 12px;
	}
	.grow {
		flex: 1;
	}
	.tools,
	.sessions {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.tool-row {
		display: grid;
		grid-template-columns: 1fr 180px auto;
		gap: 10px;
		align-items: center;
	}
	.tool-name {
		display: flex;
		flex-direction: column;
		font-size: 13px;
	}
	.tool-name em {
		font-style: normal;
		font-size: 11px;
	}
	.session {
		display: grid;
		grid-template-columns: 130px 1fr 1.4fr 1.4fr auto;
		gap: 10px;
		align-items: center;
		font-size: 12px;
		padding: 8px 10px;
		background: #0f0f14;
		border-radius: 8px;
	}
	.status {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 11px;
		font-weight: 600;
		padding: 3px 9px;
		border-radius: 999px;
		white-space: nowrap;
	}
	.status .dot {
		font-size: 10px;
		line-height: 1;
	}
	.status.active {
		background: #16271c;
		color: #7ee787;
	}
	.status.expiring {
		background: #2c2614;
		color: #ffd479;
	}
	.status.expired {
		background: #2a2117;
		color: #f0a868;
	}
	.status.revoked {
		background: #2c1719;
		color: #ff8b8b;
	}
	.hint {
		font-size: 12px;
		margin: 0 0 12px;
	}

	/* --- Roles editor --- */
	.roles-toolbar {
		display: flex;
		gap: 10px;
		margin-bottom: 12px;
	}
	.search {
		flex: 1;
		max-width: 360px;
	}
	.role-matrix {
		display: flex;
		flex-direction: column;
		border: 1px solid #222;
		border-radius: 10px;
		/* The grid keeps a min width per role column, so with many roles the rows
		   are wider than the panel — scroll instead of clipping them. */
		overflow-x: auto;
		overflow-y: hidden;
		background: #121218;
	}
	.rm-row {
		display: grid;
		grid-template-columns: minmax(220px, 2fr) repeat(var(--role-cols, 4), minmax(140px, 1fr));
		min-width: max-content;
		gap: 10px;
		align-items: center;
		padding: 9px 14px;
		border-top: 1px solid #1d1d24;
	}
	.rm-head {
		background: #0e0e13;
		color: #777;
		text-transform: uppercase;
		font-size: 11px;
		letter-spacing: 0.04em;
		border-top: none;
		position: sticky;
		top: 0;
		z-index: 1;
	}
	.rm-role {
		text-transform: capitalize;
		color: #c8a3ff;
		font-weight: 600;
	}
	.rm-cap {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 13px;
		color: #ddd;
	}
	.rm-new {
		margin-left: 4px;
		padding: 0 7px;
		border-radius: 999px;
		background: #2a2450;
		color: #c2b8ff;
		font-size: 10px;
	}
	.rm-row.is-new {
		background: #15142a;
	}
	.rm-key {
		font-style: normal;
		font-size: 11px;
		color: #777;
		font-family: ui-monospace, monospace;
	}
	.rm-group-head {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		background: #15151c;
		border: none;
		border-top: 1px solid #1d1d24;
		color: #aaa;
		text-align: left;
		padding: 9px 14px;
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		cursor: pointer;
		border-radius: 0;
	}
	.rm-group-head:hover {
		background: #1a1a22;
	}
	.rm-group-head .caret {
		font-size: 10px;
		color: #777;
	}
	.rm-count {
		margin-left: auto;
		background: #23232c;
		color: #999;
		border-radius: 999px;
		padding: 1px 8px;
		font-size: 10px;
	}
	.rm-cell form {
		margin: 0;
	}
	.rm-cell select.tri {
		width: 100%;
	}
	.rm-cell select.tri.grant {
		border-color: #2f6b46;
		color: #7ee787;
	}
	.rm-cell select.tri.revoke {
		border-color: #6b2f33;
		color: #ff9d9d;
	}
	.project-row.deleted {
		opacity: 0.75;
	}
	.project-row.deleted .dname {
		color: #b9b9c6;
	}
	.pill.locked {
		justify-self: stretch;
		text-align: center;
		padding: 6px 8px;
	}
	.projects {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border: 1px solid #222;
		border-radius: 10px;
		padding: 12px;
		background: #121218;
	}
	.project-row {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.project-row .key {
		min-width: 120px;
		color: #c8a3ff;
	}
	.rename {
		display: flex;
		gap: 8px;
		flex: 1;
	}
	.rename input {
		flex: 1;
	}
	.col-heads {
		font-size: 11px;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: #6f6f80;
	}
	.col-heads .del-head {
		width: 62px;
	}
	.assign select {
		min-width: 160px;
	}
	.gametype select {
		min-width: 110px;
	}
	.project-row.create {
		border-top: 1px solid #1d1d24;
		padding-top: 12px;
		margin-top: 4px;
	}
	.project-row.create input {
		flex: 1;
	}

	/* --- Settings: engine boot mark --- */
	.boot-mark {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 12px;
	}

	.boot-mark label {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.boot-mark-colour {
		align-items: flex-start;
	}

	.boot-mark-size input[type='range'] {
		width: 180px;
	}

	.boot-preview-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 16px;
		margin-top: 12px;
	}

	.boot-saved dl {
		display: grid;
		grid-template-columns: auto auto;
		gap: 2px 10px;
		margin: 6px 0 0;
		font-size: 12px;
	}

	.boot-saved dt {
		color: #8a887f;
	}

	.boot-saved dd {
		margin: 0;
	}

	.boot-rule {
		margin: 18px 0 0;
		border: 0;
		border-top: 1px solid #2a2a2a;
	}

	/* --- Settings: deploy token --- */
	.token-status {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 4px 0 16px;
		font-size: 13px;
	}
	.token-masked {
		color: #c8a3ff;
	}
	.token-reveal {
		display: flex;
		flex-direction: column;
		gap: 5px;
		margin-bottom: 16px;
	}
	.token-reveal input {
		width: 100%;
		box-sizing: border-box;
	}
	.token-actions {
		display: flex;
		gap: 10px;
		margin-bottom: 16px;
	}
	.token-actions form {
		margin: 0;
	}
	button.ghost-btn {
		background: transparent;
		border: 1px solid #2a2a33;
		color: #ccc;
	}
	.token-set {
		margin-bottom: 0;
	}
	.runpod-idle {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		align-items: flex-end;
		margin: 12px 0 16px;
	}
	.runpod-idle .check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	.runpod-idle .check input {
		width: auto;
	}
	.runpod-idle .minutes {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12px;
	}
	.runpod-idle .minutes input {
		width: 90px;
	}
	.runpod-fleet {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 12px 0 16px;
	}
	.pod-edit {
		display: flex;
		gap: 10px;
		align-items: flex-end;
	}
	.pod-edit .grow {
		font-size: 12px;
	}
	.pod-live {
		display: flex;
		align-items: center;
		padding-bottom: 6px;
	}
	.pod-icons {
		display: flex;
		gap: 2px;
		padding-bottom: 6px;
	}
	.relink-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.pod-stops {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 8px;
	}
	.pod-stops form {
		margin: 0;
	}

	/* --- Costs ------------------------------------------------------------- */
	.pill.err {
		background: #2c1618;
		color: #ff9d9d;
	}
	/* Amber, deliberately NOT the green "live" pill — an estimate should not read as
	   a measured figure at a glance. */
	.pill.est {
		background: #2e2415;
		color: #ffb86b;
	}
	.cost-top {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
		margin: 16px 0;
	}
	.cost-top form {
		margin: 0;
	}
	.cost-total {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.cost-total strong {
		font-size: 26px;
		color: #7ee0c0;
	}
	/* Euros are a derived view of a USD figure, so they read as secondary — same
	   line, smaller, muted. Never the same weight as the billed number. */
	.eur-total {
		font-size: 14px;
	}
	.eur {
		font-size: 12px;
		text-transform: none;
		letter-spacing: 0;
	}
	.cost-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 16px;
		margin-bottom: 24px;
	}
	.cost-card.unset {
		opacity: 0.72;
	}
	.cost-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.cost-head h3 {
		margin: 0;
	}
	.cost-figures {
		display: flex;
		flex-wrap: wrap;
		gap: 18px;
		margin: 14px 0 10px;
	}
	.figure {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.figure strong {
		font-size: 18px;
		text-transform: none;
		letter-spacing: 0;
		color: #ddd;
	}
	.figure strong .muted {
		font-size: 12px;
	}
	.cost-reason {
		margin: 8px 0 0;
	}
	.cost-lines {
		display: flex;
		flex-direction: column;
		margin-top: 12px;
		border-top: 1px solid #222;
		font-size: 12px;
	}
	.cost-line {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 10px;
		align-items: baseline;
		padding: 7px 0;
		border-bottom: 1px solid #1d1d24;
	}
	.cost-line:last-child {
		border-bottom: none;
	}
	.cost-line-label {
		color: #ccc;
	}
	.cost-line-detail {
		font-size: 11px;
	}
	.cost-section-title {
		padding: 8px 0 2px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.director-sub {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 16px 0 4px;
		font-size: 13px;
	}
	.director-override {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 12px;
	}
	.cost-line-amount {
		min-width: 72px;
		text-align: right;
	}
	.year-card {
		margin-bottom: 16px;
	}
	.year-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 12px;
	}
	.year-head h3 {
		margin: 0;
		font-size: 20px;
	}
	.year-totals {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: 12px;
	}
	.year-totals strong {
		font-size: 18px;
		color: #7ee0c0;
	}
	.charged {
		color: #ffb86b;
	}
	/* The track list comes from `gridStyle()` inline, since the column count is
	   dynamic; this only carries what doesn't vary. */
	.month-table .row {
		cursor: default;
		align-items: center;
	}
	.month-table .num {
		text-align: right;
	}
	/* Headers sit over right-aligned figures, so they right-align too — the earlier
	   left-aligned headers made every column look off by a word. */
	.month-table .head .num {
		text-align: right;
	}
	.month-table .cell {
		display: block;
	}
	.total-cell {
		border-left: 1px solid #222;
		padding-left: 10px;
	}
	.cell-input {
		width: 100%;
		max-width: 96px;
		padding: 3px 6px;
		font-size: 12px;
		text-align: right;
		background: #0f0f14;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		color: #ddd;
	}
	.cell-input:focus {
		outline: 1px solid #6b5bff;
		border-color: #6b5bff;
	}
	/* A typed figure is not a measured one — mark it so the two are never confused. */
	.cell-input.manual {
		border-color: #4a3f2a;
		color: #ffb86b;
	}
	.eur-input {
		border-color: #3a2f1f;
		color: #ffb86b;
	}
	.month-table form {
		margin: 0;
		display: flex;
		justify-content: flex-end;
	}
	.import-text {
		width: 100%;
		box-sizing: border-box;
		background: #0f0f14;
		border: 1px solid #2a2a33;
		border-radius: 8px;
		color: #ddd;
		padding: 10px 12px;
		font-size: 12px;
		line-height: 1.6;
		resize: vertical;
	}
	.import-text:focus {
		outline: 1px solid #6b5bff;
		border-color: #6b5bff;
	}
	.import-preview {
		margin-bottom: 14px;
	}
	/* Preview rows are month / provider / amount — a different shape from the users
	   table the shared `.row` grid is sized for. */
	.import-preview .row {
		grid-template-columns: 1fr 1fr 1fr;
		cursor: default;
	}
	.import-errors {
		margin-bottom: 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.month-name {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	/* The open month is still moving, so it reads as provisional rather than filed. */
	.month-table .row.open {
		background: #16161f;
	}
	.up {
		color: #ff9d9d;
	}
	.down {
		color: #7ee787;
	}
</style>
