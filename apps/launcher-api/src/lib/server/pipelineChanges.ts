import { error } from '@sveltejs/kit';
import {
	fixDecisionState,
	parseFixRunBranch,
	type FixRunChoice,
	type FixRunExplanation,
} from '$lib/bugFixRuns';
import { PIPELINE_MERGE_CAPABILITY, roleHasCapability, roleHasTool } from '$lib/roles';
import { allFixRunsOfBug, fixDecisionsOfBug, getFixRun } from './bugFixRunsStore';
import { createKeyedMutex, createSingleFlight, mapWithConcurrency } from './concurrency';
import { ENV } from './env';
import { githubApp, GithubAppError, type GithubApp } from './githubApp';
import {
	getApprovers,
	listApprovals,
	recordApprovals,
	type PipelineApproval,
} from './pipelineApprovals';
import {
	harnessJobsBlocker,
	loadHarnessReport,
	openReportEntry,
	reportImagePaths,
	unapprovableReason,
	visibleDiffs,
	type HarnessDiff,
	type HarnessReportState,
	type ReportImages,
} from './pipelineReport';
import {
	AGENT_DEFINITION_LABEL,
	EVAL_STATUS_CONTEXT,
} from '../../../../../services/director-worker/src/eval/report';
import {
	EVAL_WORKFLOW_PATH,
	evalVerdict,
	githubErrorText,
	loadAgentEval,
	unreadableAgentEval,
	type AgentEvalCheck,
	type EvalVerdict,
} from './pipelineAgentEval';
import { readInstruction } from './pipelineAnnotations';
import { getRoleOverrides } from './roleToolAccess';
import { getToolOverrides } from './userToolAccess';

export type { AgentEvalCheck };

/**
 * Invisible Pipeline Changes over GitHub (ADR-0007, "GitHub is the record"): the changes are the
 * open pull requests into `main`, their status is read from the checks on each head, and the
 * launcher adds only what GitHub cannot hold — the approval of a changed screen, which it then
 * reports back as the `current-games` commit status. Everything GitHub answers is read through the
 * App (`githubApp.ts`); nothing here pushes, merges or bypasses branch protection.
 */

/** The one required status context: the verdict workflow posts it from the harness run's
 *  result (`current-games-verdict.yml`), and so does an approval. */
export const HARNESS_CONTEXT = 'current-games';
/** The harness workflow's `name:`, as the Actions API reports a run. */
export const HARNESS_WORKFLOW = 'Current games';
/** The harness workflow's file: a run counts only when THIS file made it — a name is a claim any
 *  workflow a PR adds can make. */
export const HARNESS_WORKFLOW_PATH = '.github/workflows/current-games.yml';
/**
 * What makes the report: a PR that edits any of it runs its own harness on itself, so its report
 * proves nothing and the launcher refuses to approve it (such a change is merged by hand after
 * review). The workflows as a whole, because `pull_request` runs the PR's copy of each (the verdict
 * workflow runs main's code, but is part of the same judgement).
 */
export const HARNESS_SOURCES = [/^\.github\/workflows\//, /^scripts\/current-games\//];
/** Reserved for Director games, which never make a PR; a PR wearing it is not a change. */
export const DIRECTOR_GAME_LABEL = 'director-game';
/** A change put on hold from Pipeline Changes (ADR-0015 §7): the label is the whole record. */
export const ON_HOLD_LABEL = 'on-hold';
/** An Agents-tab change (PLAN 5.4); listed like any other, flagged for the UI. The label and the
 *  eval's status context are the workflow's own constants (`eval/report.ts`). */
export { AGENT_DEFINITION_LABEL };
export const EVAL_CONTEXT = EVAL_STATUS_CONTEXT;
const BASE_BRANCH = 'main';
const PER_CHANGE_CONCURRENCY = 4;
const PAGE = 100;
const MAX_PAGES = 5;
/** GitHub lists at most this many files of a PR; past it the list is cut, not paged. */
const MAX_FILES = 3000;
/** The list is read on every page load; a cache this short saves nothing a user would notice
 *  missing and spares GitHub a burst when several tabs open at once. */
const LIST_TTL_MS = 15_000;

// ── GitHub's shapes, the fields read ────────────────────────────────────────────

interface GhUser {
	login: string;
	type?: string;
}

export interface GhPull {
	number: number;
	/** The pull request's GraphQL id. */
	node_id?: string;
	title: string;
	body: string | null;
	html_url: string;
	state: string;
	draft?: boolean;
	created_at: string;
	updated_at: string;
	/** `repo` is null when the head's fork was deleted; never this repository then. */
	head: { sha: string; ref: string; repo: { full_name: string } | null };
	base: { ref: string };
	user: GhUser | null;
	labels?: { name: string }[];
	/** Only on `GET /pulls/{n}`: `dirty` is a conflict, `unknown` is GitHub still computing. */
	mergeable_state?: string;
	/** Only on `GET /pulls/{n}`: `null` while GitHub is still computing it. */
	mergeable?: boolean | null;
	/** Only on `GET /pulls/{n}`. */
	merged?: boolean;
	/** Only on `GET /pulls/{n}`: the App's own bot when the launcher merged it. */
	merged_by?: GhUser | null;
	/** Once merged, the commit the merge made on `main`; while open, GitHub's test merge. */
	merge_commit_sha: string | null;
}

interface GhCheckRun {
	id: number;
	name: string;
	status: string;
	conclusion: string | null;
	html_url: string | null;
	check_suite: { id: number } | null;
	app: { slug?: string; name?: string } | null;
}

interface GhWorkflowRun {
	id: number;
	name: string;
	/** The workflow file, repository-relative. */
	path: string;
	event: string;
	status: string | null;
	conclusion: string | null;
	head_sha: string;
	check_suite_id: number;
	html_url: string;
	run_attempt?: number;
	created_at: string;
	repository: { full_name: string };
	head_repository: { full_name: string } | null;
}

interface GhStatus {
	context: string;
	state: string;
	description: string | null;
	target_url: string | null;
	updated_at: string;
}

interface GhFile {
	filename: string;
	/** On a rename: where the file was. */
	previous_filename?: string;
	status: string;
	additions: number;
	deletions: number;
	blob_url?: string;
}

// ── What the tool shows ────────────────────────────────────────────────────────

export type ChangeStatus =
	| { kind: 'testing'; done: number; total: number }
	| { kind: 'blocked'; reason: string }
	| { kind: 'ready' };

export interface ChangeSummary {
	number: number;
	title: string;
	branch: string;
	url: string;
	diffUrl: string;
	draft: boolean;
	author: string;
	openedAt: string;
	updatedAt: string;
	headSha: string;
	labels: string[];
	agentDefinition: boolean;
	/** Carries the `on-hold` label: the list shows it apart and offers nothing on it. */
	onHold: boolean;
	status: ChangeStatus;
}

export interface ChangeList {
	changes: ChangeSummary[];
	/** Dependabot's PRs, kept apart: they are updates, not pipeline changes anyone wrote. */
	dependabot: ChangeSummary[];
	/** PRs from forks, which are never listed: the harness does not run on them and the
	 *  launcher never approves them. */
	forksSkipped: number;
	fetchedAt: string;
}

export type CheckState = 'pending' | 'pass' | 'fail' | 'skipped';

export interface CheckJob {
	/** The check run's id, which names its annotations. */
	id: number;
	name: string;
	state: CheckState;
	conclusion: string | null;
	url: string | null;
	/** A failed job's own instruction (its closing annotation); null when it has none or the job did not fail. */
	instruction: string | null;
	/** A failed job whose annotations GitHub would not give: shown as a state, never an error. */
	instructionUnread: boolean;
}

/** Check 1: one workflow's jobs on the head, with the pass count read from their summaries. */
export interface CheckGroup {
	workflow: string;
	url: string | null;
	state: CheckState;
	jobs: CheckJob[];
	passed: number;
	total: number;
}

export interface HarnessStatus {
	state: string;
	description: string | null;
	url: string | null;
	updatedAt: string;
}

/** Check 2: the harness on this head. */
export interface HarnessCheck {
	status: HarnessStatus | null;
	run: {
		id: number;
		url: string;
		status: string | null;
		conclusion: string | null;
		attempt: number;
	} | null;
	report: HarnessReportState;
	/** Each diff with the approval that counts for it — by an approver who holds `pipelineMerge`
	 *  today — or none. */
	diffs: (HarnessDiff & { approval: PipelineApproval | null })[];
	/** Every approval recorded on this head; `standing` is whether its approver still counts. */
	approvals: (PipelineApproval & { standing: boolean })[];
	/** `null` when approving every diff can clear the run; else why it cannot. */
	unapprovable: string | null;
}

export interface ChangeFile {
	path: string;
	/** On a rename: where the file was. */
	previousPath: string | null;
	status: string;
	additions: number;
	deletions: number;
	url: string | null;
}

/**
 * What a fix run's change is, read from the launcher's records and never from the pull request's
 * body, which anyone can edit on GitHub (ADR-0014 §3). `choice` is null for a build from before fix
 * runs asked first. `decision` is whether the option it was built for is the one recorded on the
 * bug: Mark ready for review and merge refuse a change whose decision is not `ok`.
 */
export interface ChangeFixRun {
	bug: number;
	runId: string;
	choice: FixRunChoice | null;
	explanation: FixRunExplanation | null;
	diagnosis: {
		reported: string;
		cause: string;
		otherOptions: { id: string; name: string; change: string }[];
	} | null;
	decision: { ok: boolean; reason: string | null };
}

export interface ChangeDetail extends ChangeSummary {
	state: string;
	body: string | null;
	why: string | null;
	baseBranch: string;
	mergeableState: string | null;
	/** GitHub's own answer: `null` while it is still working out whether the head merges cleanly. */
	mergeable: boolean | null;
	merged: boolean;
	/** The GitHub login that merged it: the App's bot when the launcher did. */
	mergedBy: string | null;
	mergeCommitSha: string | null;
	/** Commits `main` has that this head lacks; `null` when not asked (closed, held, or a head that
	 *  neither merges cleanly nor conflicts) or when GitHub did not say. */
	behindBy: number | null;
	/** The change and what `main` gained since both reach a runtime's bytes, so each passing on its
	 *  own proves nothing about the two together. `null` when not behind or GitHub did not say. */
	runtimeOverlap: boolean | null;
	/** When the head commit was made; read only for a draft in conflict, which is what the
	 *  14-day hint needs. */
	headCommittedAt: string | null;
	/** When the `on-hold` label was last put on; `null` when not on hold or not found. */
	heldSince: string | null;
	files: ChangeFile[];
	filesTruncated: boolean;
	checks: CheckGroup[];
	harness: HarnessCheck;
	/** The agent evaluation; null unless the change carries the `agent-definition` label. */
	agentEval: AgentEvalCheck | null;
	/** Set when a fix run built this change: what it explains and the decision it answers to. */
	fixRun: ChangeFixRun | null;
	/**
	 * The runtime family packs it edits (ADR-0009 §4). A pack reaches every agent's prompt, but the
	 * `agent-eval` workflow evaluates one definition only, so the page says its eval is owed by hand.
	 */
	familyPacks: string[];
}

export interface ApproveResult {
	/** The approvals this call recorded, in the order asked. */
	approvals: PipelineApproval[];
	/** Diffs approved by someone who holds `pipelineMerge` today. */
	approved: number;
	of: number;
	/** Whether this call completed the set and `success` went to `current-games`. */
	statusPosted: boolean;
	/** Why the set is complete and yet nothing was posted: the run's jobs disagree with its report. */
	withheld: string | null;
}

// ── Pure parts ─────────────────────────────────────────────────────────────────

export function isDependabot(user: GhUser | null): boolean {
	if (!user) return false;
	return (
		user.login === 'dependabot[bot]' || (user.type === 'Bot' && /^dependabot/.test(user.login))
	);
}

const labelsOf = (pull: GhPull): string[] => (pull.labels ?? []).map((l) => l.name);

/** Whether a pull request carries the `on-hold` label. */
export const isOnHold = (pull: Pick<GhPull, 'labels'>): boolean =>
	(pull.labels ?? []).some((l) => l.name === ON_HOLD_LABEL);

/** A PR whose head is not a branch of this repository. */
const isFork = (pull: GhPull): boolean => pull.head.repo?.full_name !== repo();

/** The files of a change that make the harness's report — where they are, or were (a rename). */
export function harnessFilesOf(files: { path: string; previousPath: string | null }[]): string[] {
	return files
		.flatMap((f) => [f.path, ...(f.previousPath ? [f.previousPath] : [])])
		.filter((p) => HARNESS_SOURCES.some((re) => re.test(p)));
}

const FAMILY_PACK = /^services\/director-worker\/families\/[^/]+\.md$/;

/** The family packs a change edits — where they are, or were (a rename). */
export function familyPackFilesOf(
	files: { path: string; previousPath: string | null }[],
): string[] {
	return files
		.flatMap((f) => [f.path, ...(f.previousPath ? [f.previousPath] : [])])
		.filter((p) => FAMILY_PACK.test(p));
}

/** Every file of a PR, paged; `truncated` when GitHub's own limit cut the list. */
async function pullFiles(
	app: GithubApp,
	number: number,
): Promise<{ files: GhFile[]; truncated: boolean }> {
	const files: GhFile[] = [];
	for (let page = 1; page <= MAX_FILES / PAGE; page++) {
		const batch = await app.json<GhFile[]>(
			`/repos/${repo()}/pulls/${number}/files?per_page=${PAGE}&page=${page}`,
		);
		files.push(...batch);
		if (batch.length < PAGE) break;
	}
	return { files, truncated: files.length >= MAX_FILES };
}

export function checkState(status: string, conclusion: string | null): CheckState {
	if (status !== 'completed') return 'pending';
	if (conclusion === 'success') return 'pass';
	if (conclusion === 'skipped' || conclusion === 'neutral') return 'skipped';
	return 'fail';
}

function groupState(jobs: CheckJob[]): CheckState {
	if (jobs.some((j) => j.state === 'fail')) return 'fail';
	if (jobs.some((j) => j.state === 'pending')) return 'pending';
	if (jobs.every((j) => j.state === 'skipped')) return 'skipped';
	return 'pass';
}

/**
 * Check 1: the check runs grouped by the workflow that ran them (`check_suite.id` → workflow
 * run); a check another App posts groups under that App's name. Order: as GitHub lists them.
 * The harness's own jobs (by its workflow file, not its name) are left out — they are Check 2: its
 * `report` job exits non-zero on a failed verdict by design, and the verdict is the `current-games`
 * status, which an approval can turn green. Counting those jobs here would hold a change Blocked
 * after every diff was approved. The eval workflow's job is left out the same way: its verdict is
 * the `agent-eval` status, with the reason in its description, and its job exits non-zero on a
 * failed one. A workflow a PR adds under the same name stays in Check 1.
 */
export function groupCheckRuns(
	checkRuns: GhCheckRun[],
	workflowRuns: GhWorkflowRun[],
): CheckGroup[] {
	const bySuite = new Map(workflowRuns.map((r) => [r.check_suite_id, r]));
	const groups = new Map<string, CheckGroup>();
	for (const run of checkRuns) {
		const workflow = run.check_suite ? bySuite.get(run.check_suite.id) : undefined;
		if (workflow?.path === HARNESS_WORKFLOW_PATH || workflow?.path === EVAL_WORKFLOW_PATH) continue;
		const name = workflow?.name ?? run.app?.name ?? run.name;
		let group = groups.get(name);
		if (!group) {
			group = {
				workflow: name,
				url: workflow?.html_url ?? null,
				state: 'pass',
				jobs: [],
				passed: 0,
				total: 0,
			};
			groups.set(name, group);
		}
		group.jobs.push({
			id: run.id,
			name: run.name,
			state: checkState(run.status, run.conclusion),
			conclusion: run.conclusion,
			url: run.html_url,
			instruction: null,
			instructionUnread: false,
		});
	}
	for (const group of groups.values()) {
		group.state = groupState(group.jobs);
		group.total = group.jobs.filter((j) => j.state !== 'skipped').length;
		group.passed = group.jobs.filter((j) => j.state === 'pass').length;
	}
	return [...groups.values()];
}

/** Each failed job with what its check run says to do (`pipelineAnnotations.ts`). */
async function withInstructions(app: GithubApp, groups: CheckGroup[]): Promise<CheckGroup[]> {
	const failed = groups.flatMap((g) => g.jobs).filter((j) => j.state === 'fail');
	await mapWithConcurrency(failed, PER_CHANGE_CONCURRENCY, async (job) => {
		const text = await readInstruction(app, repo(), job.id);
		if (text === undefined) job.instructionUnread = true;
		else job.instruction = text;
	});
	return groups;
}

export interface StatusInput {
	mergeableState: string | null;
	checks: CheckGroup[];
	/** The `current-games` context on the head; `null` when it has not reported. */
	harness: { state: string; description: string | null } | null;
	/** An agent-definition change: what its evaluation says (`evalVerdict`), `null` until read. */
	agentEval?: { verdict: EvalVerdict; reason: string | null } | null;
	agentDefinition?: boolean;
}

const conclusionWord = (c: string | null): string =>
	c === 'failure' || !c ? 'failed' : c.replace(/_/g, ' ');

const failedStatus = (s: { state: string } | null | undefined): boolean =>
	s?.state === 'failure' || s?.state === 'error';

/**
 * Testing / Blocked / Ready to merge (ADR-0007). Blocked wins over Testing: a failed gate is
 * something to fix now, whatever else is still running. `current-games` is required on `main`,
 * so a head it has not reported on is still testing however green the rest is. An
 * agent-definition change has one more required word, `agent-eval`, judged by its verified
 * report rather than its status (`pipelineAgentEval.ts`): a failed or capped eval, or one whose
 * report cannot be read, blocks it, and one not in yet is still testing. The ruleset on `main`
 * does not require `agent-eval` today; the tool does.
 */
export function deriveStatus({
	mergeableState,
	checks,
	harness,
	agentEval = null,
	agentDefinition = false,
}: StatusInput): ChangeStatus {
	if (mergeableState === 'dirty') return { kind: 'blocked', reason: 'Merge conflict with main' };
	for (const group of checks) {
		const failed = group.jobs.find((j) => j.state === 'fail');
		if (failed) {
			return {
				kind: 'blocked',
				reason: `${group.workflow}: ${failed.name} ${conclusionWord(failed.conclusion)}`,
			};
		}
	}
	if (failedStatus(harness)) {
		return { kind: 'blocked', reason: `${HARNESS_CONTEXT}: ${harness?.description ?? 'failed'}` };
	}
	if (agentDefinition && agentEval?.verdict === 'fail') {
		return { kind: 'blocked', reason: `${EVAL_CONTEXT}: ${agentEval.reason ?? 'failed'}` };
	}
	const jobs = checks.flatMap((g) => g.jobs).filter((j) => j.state !== 'skipped');
	const done =
		jobs.filter((j) => j.state === 'pass').length +
		(harness?.state === 'success' ? 1 : 0) +
		(agentDefinition && agentEval?.verdict === 'pass' ? 1 : 0);
	const total = jobs.length + 1 + (agentDefinition ? 1 : 0);
	if (done < total) return { kind: 'testing', done, total };
	return { kind: 'ready' };
}

/**
 * The "why" of a change, from its PR body: a `Why` heading or a bold `Why:` lead-in when the
 * author wrote one, else the first paragraph. Markdown, as written.
 */
export function whyFromBody(body: string | null): string | null {
	if (!body) return null;
	// The word joiner an agent-definition change's body carries after `@` and `#` (so nobody is
	// paged) is not part of the reason.
	const text = body
		.replace(/\r\n/g, '\n')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/\u2060/g, '')
		.trim();
	// The section ends at the next heading at the start of any line, or at the end of the text. An
	// empty section (nothing, or only a stripped comment) is the same as no section.
	const heading = /^#{1,6}[ \t]*why\b[^\n]*\n*([\s\S]*?)(?=^#{1,6}[ \t]|(?![\s\S]))/im.exec(text);
	if (heading && heading[1].trim()) return clip(heading[1]);
	const lead =
		/(?:^|\n)[ \t]*(?:\*\*why:?\*\*:?|__why:?__:?|why:)[ \t]*([^\n]+(?:\n(?![ \t]*\n)[^\n]+)*)/i.exec(
			text,
		);
	if (lead) return clip(lead[1]);
	const paragraph = text
		.split(/\n[ \t]*\n/)
		.map((p) => p.trim())
		.find((p) => p && !/^#{1,6}[ \t]/.test(p));
	return paragraph ? clip(paragraph) : null;
}

const clip = (s: string): string => {
	const t = s.trim();
	return t.length > 600 ? `${t.slice(0, 597)}…` : t;
};

// ── GitHub reads ───────────────────────────────────────────────────────────────

/** The repository every change lives in, `owner/name`. */
export const repo = (): string => ENV.GITHUB_ENGINE_REPO;

async function openPulls(app: GithubApp): Promise<GhPull[]> {
	const pulls: GhPull[] = [];
	for (let page = 1; page <= MAX_PAGES; page++) {
		const batch = await app.json<GhPull[]>(
			`/repos/${repo()}/pulls?state=open&base=${BASE_BRANCH}&per_page=${PAGE}&page=${page}`,
		);
		pulls.push(...batch);
		if (batch.length < PAGE) break;
	}
	return pulls;
}

interface Head {
	checkRuns: GhCheckRun[];
	workflowRuns: GhWorkflowRun[];
	statuses: GhStatus[];
}

/** Everything that reports on a head: check runs, the workflow runs that own them, statuses. */
async function readHead(app: GithubApp, sha: string): Promise<Head> {
	const r = repo();
	const [checks, runs, combined] = await Promise.all([
		app.json<{ check_runs: GhCheckRun[] }>(
			`/repos/${r}/commits/${sha}/check-runs?per_page=${PAGE}`,
		),
		app.json<{ workflow_runs: GhWorkflowRun[] }>(
			`/repos/${r}/actions/runs?head_sha=${sha}&per_page=${PAGE}`,
		),
		app.json<{ statuses: GhStatus[] }>(`/repos/${r}/commits/${sha}/status`),
	]);
	return {
		checkRuns: checks.check_runs,
		workflowRuns: runs.workflow_runs,
		statuses: combined.statuses,
	};
}

const statusOf = (head: Head, context: string): HarnessStatus | null => {
	const s = head.statuses.find((x) => x.context === context);
	return s
		? { state: s.state, description: s.description, url: s.target_url, updatedAt: s.updated_at }
		: null;
};
const harnessStatusOf = (head: Head): HarnessStatus | null => statusOf(head, HARNESS_CONTEXT);

/**
 * The harness run that owns this head's status: the one the harness's own workflow file made for
 * the PR, from this repository, on this head. Not a push run (it stands down when the PR exists),
 * not a run that merely carries the name, and not a run that skipped every job: that is a
 * `ready_for_review` the harness ignores (current-games.yml's `prepare`), which rendered nothing.
 */
const harnessRunOf = (head: Head, sha: string): GhWorkflowRun | null =>
	head.workflowRuns.find(
		(r) =>
			r.path === HARNESS_WORKFLOW_PATH &&
			r.event === 'pull_request' &&
			r.conclusion !== 'skipped' &&
			r.head_sha === sha &&
			r.repository?.full_name === repo() &&
			r.head_repository?.full_name === repo(),
	) ?? null;

/** `agentEval` is the change's evaluation, read for an agent-definition change; null otherwise. */
function summaryOf(pull: GhPull, head: Head, agentEval: AgentEvalCheck | null): ChangeSummary {
	const checks = groupCheckRuns(head.checkRuns, head.workflowRuns);
	const labels = labelsOf(pull);
	return {
		number: pull.number,
		title: pull.title,
		branch: pull.head.ref,
		url: pull.html_url,
		diffUrl: `${pull.html_url}/files`,
		draft: pull.draft ?? false,
		author: pull.user?.login ?? '',
		openedAt: pull.created_at,
		updatedAt: pull.updated_at,
		headSha: pull.head.sha,
		labels,
		agentDefinition: labels.includes(AGENT_DEFINITION_LABEL),
		onHold: labels.includes(ON_HOLD_LABEL),
		status: deriveStatus({
			mergeableState: pull.mergeable_state ?? null,
			checks,
			harness: harnessStatusOf(head),
			agentEval: agentEval && { verdict: evalVerdict(agentEval), reason: agentEval.blocking },
			agentDefinition: labels.includes(AGENT_DEFINITION_LABEL),
		}),
	};
}

/**
 * The evaluation of an agent-definition change, or null for any other change. A GitHub failure
 * on the way (the files, the run) is that change's `unreadable` eval, so one bad answer never
 * fails the whole list; a 404 of the change itself is not caught here (`readPull` says why).
 */
async function agentEvalOf(
	app: GithubApp,
	pull: GhPull,
	head: Head,
	files: () => Promise<ChangeFile[]>,
): Promise<AgentEvalCheck | null> {
	if (!labelsOf(pull).includes(AGENT_DEFINITION_LABEL)) return null;
	try {
		return await loadAgentEval(app, repo(), pull.head.sha, head.statuses, await files());
	} catch (err) {
		return unreadableAgentEval(
			head.statuses,
			`GitHub did not answer for this change: ${githubErrorText(err)}`,
		);
	}
}

/** Every open agent-definition change (the label), with the files each edits. */
export async function listAgentDefinitionChanges(
	app: GithubApp = githubApp,
): Promise<{ change: ChangeSummary; files: ChangeFile[] }[]> {
	const { changes } = await listChanges(app);
	return mapWithConcurrency(
		changes.filter((c) => c.agentDefinition),
		PER_CHANGE_CONCURRENCY,
		async (change) => ({
			change,
			files: toChangeFiles((await pullFiles(app, change.number)).files),
		}),
	);
}

const toChangeFiles = (files: GhFile[]): ChangeFile[] =>
	files.map((f) => ({
		path: f.filename,
		previousPath: f.previous_filename ?? null,
		status: f.status,
		additions: f.additions,
		deletions: f.deletions,
		url: f.blob_url ?? null,
	}));

let listCache: { at: number; list: ChangeList } | null = null;
/** Bumped by every `forgetChanges`: a read that started before the bump may hold what was
 *  forgotten, so it neither caches its list nor is joined by a read that starts after. */
let listGeneration = 0;
const listFlight = createSingleFlight();

/** Drop the cached list: an approval, a merge or a new revert changed what it shows. */
export function forgetChanges(): void {
	listCache = null;
	listGeneration++;
}

/** Every open PR into `main`, bar Director games; Dependabot's apart. */
export function listChanges(app: GithubApp = githubApp): Promise<ChangeList> {
	if (listCache && Date.now() - listCache.at < LIST_TTL_MS) return Promise.resolve(listCache.list);
	// Tabs opening together share one read: each PR costs four GitHub calls.
	const generation = listGeneration;
	return listFlight(`list:${generation}`, () => readChanges(app, generation));
}

async function readChanges(app: GithubApp, generation: number): Promise<ChangeList> {
	const r = repo();
	const open = (await openPulls(app)).filter((p) => !labelsOf(p).includes(DIRECTOR_GAME_LABEL));
	const pulls = open.filter((p) => !isFork(p));
	const summaries = await mapWithConcurrency(pulls, PER_CHANGE_CONCURRENCY, async (listed) => {
		// The list omits mergeability; the PR itself carries it.
		const [pull, head] = await Promise.all([
			app.json<GhPull>(`/repos/${r}/pulls/${listed.number}`),
			readHead(app, listed.head.sha),
		]);
		// The list judges an agent-definition change by its verified report, like the detail.
		const agentEval = await agentEvalOf(app, pull, head, async () =>
			toChangeFiles((await pullFiles(app, pull.number)).files),
		);
		return summaryOf(pull, head, agentEval);
	});
	const list: ChangeList = {
		changes: [],
		dependabot: [],
		forksSkipped: open.length - pulls.length,
		fetchedAt: new Date().toISOString(),
	};
	summaries.forEach((s, i) =>
		(isDependabot(pulls[i].user) ? list.dependabot : list.changes).push(s),
	);
	if (generation === listGeneration) listCache = { at: Date.now(), list };
	return list;
}

/** GitHub's answer for one read the detail can do without: `null` for a GitHub failure. */
async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
	try {
		return await read();
	} catch (err) {
		if (err instanceof GithubAppError) return null;
		throw err;
	}
}

/** How many commits `main` has that `headSha` lacks (`compare/main...<head>`), or `null`. */
export async function behindMain(app: GithubApp, headSha: string): Promise<number | null> {
	const compared = await orNull(() =>
		app.json<{ behind_by?: unknown }>(
			`/repos/${repo()}/compare/${BASE_BRANCH}...${headSha}?per_page=1`,
		),
	);
	return typeof compared?.behind_by === 'number' ? compared.behind_by : null;
}

/** The paths that can reach a runtime's bytes: `RUNTIME_PATH` in `scripts/check-runtime-bytes.mjs`,
 *  word for word (`check:pipeline-changes` compares the two). Markdown under them cannot. */
export const RUNTIME_PATH =
	/^(apps\/lines\/|packages\/|pnpm-lock\.yaml$|scripts\/check-runtime-bytes\.mjs$|scripts\/runtime-bytes\/|scripts\/lib\/game-build-variants\.mjs$|\.github\/workflows\/runtime-bytes\.yml$)/;

/** GitHub's compare lists this many files at most, and does not say when it left some out. */
const MAX_COMPARE_FILES = 300;

const reachesRuntime = (files: Pick<ChangeFile, 'path' | 'previousPath'>[]): boolean =>
	files.some((f) =>
		[f.path, f.previousPath].some((p) => p && RUNTIME_PATH.test(p) && !p.endsWith('.md')),
	);

/** Whether `main` gained a runtime change since `headSha` left it, or `null`. */
async function mainReachesRuntime(app: GithubApp, headSha: string): Promise<boolean | null> {
	const compared = await orNull(() =>
		app.json<{ files?: GhFile[] }>(
			`/repos/${repo()}/compare/${headSha}...${BASE_BRANCH}?per_page=1`,
		),
	);
	if (!compared?.files) return null;
	if (reachesRuntime(toChangeFiles(compared.files))) return true;
	return compared.files.length >= MAX_COMPARE_FILES ? null : false;
}

/** When the head commit was made, or `null`. */
async function headCommittedAt(app: GithubApp, headSha: string): Promise<string | null> {
	const commit = await orNull(() =>
		app.json<{ commit?: { committer?: { date?: unknown } | null } }>(
			`/repos/${repo()}/commits/${headSha}`,
		),
	);
	const date = commit?.commit?.committer?.date;
	return typeof date === 'string' ? date : null;
}

/** When `on-hold` was last put on, from the issue's events (newest `labeled` event). */
async function heldSince(app: GithubApp, number: number): Promise<string | null> {
	let since: string | null = null;
	for (let page = 1; page <= MAX_PAGES; page++) {
		const batch = await orNull(() =>
			app.json<{ event: string; created_at: string; label?: { name?: string } }[]>(
				`/repos/${repo()}/issues/${number}/events?per_page=${PAGE}&page=${page}`,
			),
		);
		if (!batch) return since;
		for (const e of batch) {
			if (e.event === 'labeled' && e.label?.name === ON_HOLD_LABEL) since = e.created_at;
		}
		if (batch.length < PAGE) break;
	}
	return since;
}

/** The PR behind a change number, or the 404 that says why it is not a change. */
export async function readPull(number: number, app: GithubApp): Promise<GhPull> {
	const res = await app.fetch(`/repos/${repo()}/pulls/${number}`);
	if (res.status === 404) throw error(404, `There is no change #${number}.`);
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { message?: string } | null;
		throw error(502, `GitHub ${res.status}: ${body?.message ?? res.statusText}`);
	}
	const pull = (await res.json()) as GhPull;
	if (pull.base.ref !== BASE_BRANCH || labelsOf(pull).includes(DIRECTOR_GAME_LABEL)) {
		throw error(404, `#${number} is not a pipeline change.`);
	}
	if (isFork(pull)) {
		throw error(
			404,
			`#${number} is from a fork; pipeline changes come from this repository's branches.`,
		);
	}
	return pull;
}

/**
 * The fix run behind a change, when there is one: its branch is `bug-<n>-fix-<id>` AND the run
 * with that id opened this very pull request. Any other change is an ordinary one: null.
 */
export async function fixRunOfChange(branch: string, number: number): Promise<ChangeFixRun | null> {
	const named = parseFixRunBranch(branch);
	const run = named && (await getFixRun(named.id));
	if (!run || run.prNumber !== number) return null;
	const [runs, decisions] = await Promise.all([
		allFixRunsOfBug(run.bugNumber),
		fixDecisionsOfBug(run.bugNumber),
	]);
	const state = fixDecisionState(run, runs, decisions);
	const parent = runs.find((r) => r.id === run.parentRunId)?.diagnosis ?? null;
	return {
		bug: run.bugNumber,
		runId: run.id,
		choice: run.chosenOption,
		explanation: run.explanation,
		diagnosis: parent && {
			reported: parent.reported,
			cause: parent.cause,
			otherOptions: parent.options
				.filter((o) => o.id !== run.chosenOption?.optionId)
				.map((o) => ({ id: o.id, name: o.name, change: o.change })),
		},
		decision: state.ok ? { ok: true, reason: null } : { ok: false, reason: state.reason },
	};
}

/** One change in full: files, why, Check 1, Check 2 with its approvals. Always fresh. */
export async function getChange(number: number, app: GithubApp = githubApp): Promise<ChangeDetail> {
	const r = repo();
	const pull = await readPull(number, app);
	const sha = pull.head.sha;
	const [head, { files, truncated }, fixRun] = await Promise.all([
		readHead(app, sha),
		pullFiles(app, number),
		fixRunOfChange(pull.head.ref, number),
	]);
	const run = harnessRunOf(head, sha);
	const status = harnessStatusOf(head);
	const [report, approvals] = await Promise.all([
		loadHarnessReport(app, r, run, sha, status),
		listApprovals(sha),
	]);
	const diffs = visibleDiffs(report);
	const changeFiles = toChangeFiles(files);
	const agentEval = await agentEvalOf(app, pull, head, async () => changeFiles);
	const harnessFiles = harnessFilesOf(changeFiles);
	const unapprovable = truncated
		? `This change has more files than GitHub lists (${MAX_FILES}), so what it edits cannot be checked: it needs a manual merge after review.`
		: harnessFiles.length
			? `This change edits the harness (${harnessFiles.slice(0, 3).join(', ')}${harnessFiles.length > 3 ? ', …' : ''}), so its report proves nothing about it: harness changes need a manual merge after review.`
			: unapprovableReason(report, diffs);
	const standing = await standingOf(approvals);
	const counted = countApprovals(diffs, approvals, standing);
	const onHold = isOnHold(pull);
	const open = pull.state === 'open' && !(pull.merged ?? false);
	const conflicted = pull.mergeable_state === 'dirty';
	const [behindBy, committedAt, since] = await Promise.all([
		open && !onHold && (pull.mergeable === true || conflicted) ? behindMain(app, sha) : null,
		open && !onHold && conflicted && (pull.draft ?? false) ? headCommittedAt(app, sha) : null,
		onHold ? heldSince(app, number) : null,
	]);
	const runtimeOverlap =
		conflicted || !behindBy
			? null
			: truncated || reachesRuntime(changeFiles)
				? await mainReachesRuntime(app, sha)
				: false;
	return {
		...summaryOf(pull, head, agentEval),
		state: pull.state,
		body: pull.body,
		why: fixRun?.explanation?.changed ?? whyFromBody(pull.body),
		baseBranch: pull.base.ref,
		mergeableState: pull.mergeable_state ?? null,
		mergeable: pull.mergeable ?? null,
		merged: pull.merged ?? false,
		mergedBy: pull.merged_by?.login ?? null,
		mergeCommitSha: pull.merge_commit_sha,
		behindBy,
		runtimeOverlap,
		headCommittedAt: committedAt,
		heldSince: since,
		files: changeFiles,
		filesTruncated: truncated,
		familyPacks: familyPackFilesOf(changeFiles),
		checks: await withInstructions(app, groupCheckRuns(head.checkRuns, head.workflowRuns)),
		harness: {
			status,
			run: run && {
				id: run.id,
				url: run.html_url,
				status: run.status,
				conclusion: run.conclusion,
				attempt: run.run_attempt ?? 1,
			},
			report,
			diffs: diffs.map((d) => ({ ...d, approval: counted.get(d.id) ?? null })),
			approvals: approvals.map((a) => ({ ...a, standing: standing.has(a.approverId) })),
			unapprovable,
		},
		agentEval,
		fixRun,
	};
}

/**
 * The approval that counts for each diff: the newest by an approver in standing, or none. The
 * detail and the post count the same way.
 */
function countApprovals(
	diffs: HarnessDiff[],
	rows: PipelineApproval[],
	standing: Set<string>,
): Map<string, PipelineApproval> {
	const counted = new Map<string, PipelineApproval>();
	for (const d of diffs) {
		const row = rows.find((a) => a.diffId === d.id && standing.has(a.approverId));
		if (row) counted.set(d.id, row);
	}
	return counted;
}

/**
 * The approvers among `rows` who would pass the approval's own gate TODAY (the `pipelineChanges`
 * tool and `pipelineMerge`, as `requirePipelineMerge`): an approval from an account that
 * has since lost either, been disabled, expired or deleted no longer counts, so a set
 * is complete only by the people entitled to complete it at the moment it is posted.
 */
async function standingOf(rows: PipelineApproval[]): Promise<Set<string>> {
	const standing = new Set<string>();
	const accounts = await getApprovers([...new Set(rows.map((a) => a.approverId))]);
	for (const [id, account] of accounts) {
		if (!account.active) continue;
		if (account.expiresAt && account.expiresAt.getTime() <= Date.now()) continue;
		const [roleOverrides, overrides] = await Promise.all([
			getRoleOverrides(account.role),
			getToolOverrides(id),
		]);
		if (
			roleHasTool(account.role, 'pipelineChanges', roleOverrides, overrides) &&
			roleHasCapability(account.role, PIPELINE_MERGE_CAPABILITY, roleOverrides, overrides)
		) {
			standing.add(id);
		}
	}
	return standing;
}

export interface ReportEntry {
	body: ReadableStream<Uint8Array>;
	contentType: string;
}

const CONTENT_TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
};

interface ReportImagesEntry {
	at: number;
	images: ReportImages | null;
	/** The paths the report names: the whole set the launcher serves. */
	paths: Set<string>;
}

/** A detail opens every changed screen's three images at once; the walk from the change's number
 *  to its report (the PR, its head, the artifacts) is done once for all of them. */
const IMAGES_TTL_MS = 30_000;
/** A cached walk younger than this is trusted against an artifact id it does not know, unless
 *  that id is newer than the one it holds. */
const IMAGES_RECHECK_MS = 5_000;
const IMAGES_CACHE_SIZE = 64;
const imagesCache = new Map<number, ReportImagesEntry>();
const imagesFlight = createSingleFlight();

/** The images artifact and image list of a change's ready report, or the 404 that says why not. */
async function reportImagesOf(number: number, app: GithubApp): Promise<ReportImagesEntry> {
	const fresh = (e: ReportImagesEntry | undefined): e is ReportImagesEntry =>
		e !== undefined && Date.now() - e.at < IMAGES_TTL_MS;
	const hit = imagesCache.get(number);
	if (fresh(hit)) return hit;
	return imagesFlight(String(number), async () => {
		const landed = imagesCache.get(number);
		if (fresh(landed)) return landed;
		const pull = await readPull(number, app);
		const sha = pull.head.sha;
		const head = await readHead(app, sha);
		const run = harnessRunOf(head, sha);
		const report = await loadHarnessReport(app, repo(), run, sha, harnessStatusOf(head));
		if (report.state !== 'ready') throw error(404, report.detail);
		const entry = { at: Date.now(), images: report.images, paths: reportImagePaths(report.report) };
		if (imagesCache.size >= IMAGES_CACHE_SIZE) {
			imagesCache.delete(imagesCache.keys().next().value as number);
		}
		imagesCache.set(number, entry);
		return entry;
	});
}

/**
 * One image of a change's current-games report — a changed screen before, after or as a diff —
 * streamed out of the run's full artifact. Served only when the report the detail shows is ready
 * and names that exact path (`reportImagePaths`): the report's own list is the whitelist, so no
 * path reaches the archive that the harness did not write. `artifact`, when the caller names the
 * artifact it read the report from, must still be the current one: a re-run replaces it (409).
 */
export async function getReportEntry(
	input: { number: number; path: string; artifact: number | null },
	app: GithubApp = githubApp,
): Promise<ReportEntry> {
	let report = await reportImagesOf(input.number, app);
	// The detail hands out a new artifact id the moment a push or a re-run lands; the walk cached
	// here may still name the old one for a while, so a mismatch is looked up again, once, before
	// it is called a replaced artifact — but only when the cache could be behind: an id GREATER
	// than the one it holds (artifact ids only grow, so this is a newer upload), or a walk older
	// than a few seconds. A page still asking for an artifact a re-run replaced would otherwise
	// cost GitHub one whole walk per image it reloads.
	if (input.artifact !== null && input.artifact !== report.images?.artifactId) {
		const stale = Date.now() - report.at > IMAGES_RECHECK_MS;
		const newer = input.artifact > (report.images?.artifactId ?? 0);
		if (stale || newer) {
			imagesCache.delete(input.number);
			report = await reportImagesOf(input.number, app);
		}
	}
	if (!report.paths.has(input.path)) {
		throw error(404, 'The report has no such image.');
	}
	if (!report.images) {
		throw error(
			404,
			'The screen images are gone: GitHub keeps them for 3 days. The report still lists the differences; a new push makes new images.',
		);
	}
	if (input.artifact !== null && input.artifact !== report.images.artifactId) {
		throw error(409, 'The report was replaced by a re-run of current-games; reload the change.');
	}
	let body: ReadableStream<Uint8Array> | null;
	try {
		body = await openReportEntry(app, repo(), report.images, input.path, report.paths);
	} catch (err) {
		if (err instanceof GithubAppError) throw err;
		throw error(
			502,
			`The report artifact could not be read: ${err instanceof Error ? err.message : String(err)}`,
		);
	}
	if (!body) throw error(404, 'The report artifact holds no such image.');
	const ext = /\.([a-z0-9]+)$/i.exec(input.path)?.[1]?.toLowerCase() ?? '';
	return { body, contentType: CONTENT_TYPES[ext] ?? 'application/octet-stream' };
}

/** The number of the change in a URL, or a 400. */
export function parseChangeNumber(param: string): number {
	const n = Number(param);
	if (!Number.isInteger(n) || n <= 0) {
		throw error(400, 'The change number must be a positive integer.');
	}
	return n;
}

/** The head a diff id names: its first segment. */
export function headOfDiffId(diffId: string): string | null {
	const m = /^([0-9a-f]{40}):/.exec(diffId);
	return m ? m[1] : null;
}

/**
 * How an approver is named on GitHub and in the row: the account's name, else the local part of
 * its email. The repository is public, so never the address itself.
 */
export function approverName(user: { name: string | null; email: string }): string {
	return user.name?.trim() || user.email.split('@')[0];
}

/** Approvals on one head run one at a time, so the last two cannot both post the status. */
const approving = createKeyedMutex();

/**
 * Approve changed screens of one head (ADR-0007 "Diff approval"): one, or every one the approver
 * was shown ("Approve all"). The ids are the caller's, never "whatever is unapproved", so nothing is
 * approved that was not listed; one id that is void or unknown refuses the whole call. The caller
 * has passed the `pipelineMerge` gate. When the call completes the set on the head — and only a run
 * whose sole failures are changed screens can be completed — `success` goes to the `current-games`
 * context on that exact SHA, naming the approvers, once: a context already green is left alone.
 */
export async function approveDiffs(
	input: {
		number: number;
		diffIds: string[];
		note: string | null;
		user: NonNullable<App.Locals['user']>;
	},
	app: GithubApp = githubApp,
): Promise<ApproveResult> {
	const diffIds = [...new Set(input.diffIds)];
	const heads = new Set(diffIds.map(headOfDiffId));
	const [sha] = heads;
	if (!sha || heads.has(null)) {
		throw error(400, 'A diff id must be the screen id from the current-games report.');
	}
	if (heads.size > 1) throw error(400, 'The diff ids must all be of one head.');
	return approving(sha, async () => {
		const change = await getChange(input.number, app);
		if (sha !== change.headSha) {
			throw error(
				409,
				`This change has a new head (${change.headSha.slice(0, 7)}); approvals on ${sha.slice(0, 7)} are void.`,
			);
		}
		const { harness } = change;
		if (harness.report.state !== 'ready') throw error(409, harness.report.detail);
		if (change.filesTruncated || harnessFilesOf(change.files).length) {
			throw error(409, harness.unapprovable ?? 'This change edits the harness.');
		}
		const known = new Set(harness.diffs.map((d) => d.id));
		if (!diffIds.every((id) => known.has(id))) {
			throw error(404, 'No such changed screen on this head.');
		}
		const approvals = await recordApprovals(
			diffIds.map((diffId) => ({
				diffId,
				prNumber: input.number,
				headSha: sha,
				approverId: input.user.id,
				approver: approverName(input.user),
				note: input.note,
			})),
		);
		forgetChanges();
		const recorded = (await listApprovals(sha)).filter((a) => known.has(a.diffId));
		const standing = await standingOf(recorded);
		const counted = countApprovals(harness.diffs, recorded, standing);
		const done = counted.size;
		const of = harness.diffs.length;
		let statusPosted = false;
		let withheld: string | null = null;
		if (done < of) {
			// Diffs with an approval on record that no longer counts: say whose, rather than leave
			// a set that looks complete with nothing posted.
			const lapsed = recorded.filter((a) => !counted.has(a.diffId) && !standing.has(a.approverId));
			if (lapsed.length) {
				const who = [...new Set(lapsed.map((a) => a.approver))].join(', ');
				const screens = [...new Set(lapsed.map((a) => a.diffId.split(':')[2]))].join(', ');
				withheld = `The approval of ${screens} by ${who} no longer counts: ${who} no longer holds "Merge pipeline changes". Someone who does must approve it again.`;
			}
		}
		if (done === of && !harness.unapprovable && harness.status?.state !== 'success') {
			withheld = harness.run
				? await harnessJobsBlocker(app, repo(), harness.run.id, harness.run.attempt)
				: 'No harness run of this repository on this head.';
		}
		if (done === of && !harness.unapprovable && harness.status?.state !== 'success' && !withheld) {
			const approvers = [...new Set([...counted.values()].map((a) => a.approver))].join(', ');
			const description =
				`All ${of} changed screen${of === 1 ? '' : 's'} approved by ${approvers}`.slice(0, 140);
			await app.json(`/repos/${repo()}/statuses/${sha}`, {
				method: 'POST',
				body: JSON.stringify({
					state: 'success',
					context: HARNESS_CONTEXT,
					description,
					target_url: change.url,
				}),
			});
			statusPosted = true;
		}
		return { approvals, approved: done, of, statusPosted, withheld };
	});
}
