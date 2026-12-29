/**
 * Move a project to another client WITH its files.
 *
 * A project's files live under `<client>/<project>/`, so changing the client column alone makes every
 * tool read an empty folder: the project opens blank, and its purge is refused because its real files
 * sit under the old client (the 2026-12-29 Pack Lab report; D6 of the 2026-12-21 admin audit).
 *
 * R2 has no rename, so the order is what keeps the files safe: copy, then change the client, then
 * delete the originals. Until the client changes the project still reads its untouched old folder,
 * so a failure there costs nothing; after it, only an object whose copy was made from exactly the
 * bytes still there is deleted.
 *
 * The JSON docs name their assets by absolute key, so each copy is re-based as a duplicate's is
 * (`rebaseJsonText`). Components live outside the client folder (`editor/<project>/`) but name the
 * same assets, so they are re-based in place. Unlike a duplicate, everything travels: the published
 * versions, the History backups and the readings are this project's own.
 */
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { TOOLS } from '$lib/roles';
import { assignProjectToClient } from './clients';
import { mapWithConcurrency } from './concurrency';
import { getDb } from './db';
import { directorRuns, infoShotJobs, perfBuilds, perfReports, projects } from './db/schema';
import { liveProjectLeases } from './lease';
import { componentRoot, rebaseJsonText } from './projectDuplicate';
import type { LockTx } from './projectKeyLock';
import { UNASSIGNED_CLIENT, projectPrefix } from './projectPaths';
import {
	ConflictError,
	copyObject,
	deleteObject,
	deleteObjects,
	getObjectText,
	getObjectTextWithEtag,
	listAllKeys,
	listAllObjects,
	putObjectText,
} from './r2';
import { invalidateRuntimeBundle, withDeployLock } from './runtimeBundleCache';

const COPY_CONCURRENCY = 16;
/** Passes over the source before giving up on a folder something keeps writing to. */
const MAX_PASSES = 5;
/** In the target while a move copies into it: files beside it are an interrupted move's leftovers. */
const MARKER = '.moving.json';

/** A move refused before the project changed client. Its message is for the person who asked. */
export class ProjectMoveError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ProjectMoveError';
	}
}

export interface ProjectMoveResult {
	moved: number;
	/** What stayed behind although the project moved, in words; `null` when nothing did. */
	warning: string | null;
}

interface Side {
	clientKey: string;
	projectKey: string;
}
/** The Python tools' edit and render leases, which name the client they were taken under. */
const LEASES = '_leases/';
const rootOf = (side: Side) => `${projectPrefix(side.clientKey, side.projectKey)}/`;
const unquoted = (etag: string | null | undefined) => (etag ?? '').replace(/"/g, '');
const isJson = (key: string) => key.toLowerCase().endsWith('.json');
const filesWord = (n: number) => `${n} file${n === 1 ? '' : 's'}`;

/** Copy one object; the ETag of the bytes that were copied, or null when the source changed or went. */
async function copyOne(
	from: string,
	to: string,
	etag: string,
	source: Side,
	target: Side,
): Promise<string | null> {
	if (isJson(from)) {
		const read = await getObjectTextWithEtag(from);
		if (!read) return null;
		const rebased = rebaseJsonText(read.text, source, target);
		if (rebased !== read.text) {
			await putObjectText(to, rebased, 'application/json');
			return unquoted(read.etag);
		}
	}
	return (await copyObject(from, to, undefined, `"${etag}"`)) ? etag : null;
}

/**
 * Bring the target folder level with the source, pass after pass until one finds nothing new, so a
 * save that lands during the copy travels too. Answers source key → the ETag its copy was made from.
 */
async function copyTree(source: Side, target: Side): Promise<Map<string, string>> {
	const from = rootOf(source);
	const to = rootOf(target);
	const copied = new Map<string, string>();
	const destination = (key: string) => to + key.slice(from.length);
	for (let pass = 0; pass < MAX_PASSES; pass++) {
		const listed = (await listAllObjects(from)).filter(
			(o) => o.key !== from + MARKER && !o.key.startsWith(from + LEASES),
		);
		const present = new Set(listed.map((o) => o.key));
		const gone = [...copied.keys()].filter((key) => !present.has(key));
		const pending = listed.filter((o) => copied.get(o.key) !== unquoted(o.etag));
		if (!gone.length && !pending.length) return copied;
		await deleteObjects(gone.map(destination));
		for (const key of gone) copied.delete(key);
		// `deploy/` last, as a duplicate copies it: a deployed page older than its manifest is dropped.
		const deployed = (key: string) => key.startsWith(`${from}deploy/`);
		for (const batch of [
			pending.filter((o) => !deployed(o.key)),
			pending.filter((o) => deployed(o.key)),
		]) {
			await mapWithConcurrency(batch, COPY_CONCURRENCY, async (o) => {
				const etag = await copyOne(o.key, destination(o.key), unquoted(o.etag), source, target);
				if (etag !== null) copied.set(o.key, etag);
			});
		}
	}
	throw new ProjectMoveError(
		'Its files keep changing while they are copied. Wait for the publish or render to finish, then try again. Nothing was moved.',
	);
}

/** Folders whose docs are rebuilt, frozen or history: a reference there draws nothing on its own. */
const NOT_AUTHORED = /\/(?:deploy|published|perf|director|[a-z0-9-]*backups)\//;

/** The shared libraries whose docs name assets by key, so one may draw a project's own sheet. */
const SHARED_DOCS = ['components', 'kinds', 'templates']
	.map((library) => `_shared/editor-${library}/`)
	.concat('_shared/cinematics/', '_shared/shaders/');

const parsed = async (key: string): Promise<Record<string, unknown>> => {
	try {
		return JSON.parse((await getObjectText(key)) ?? '{}') ?? {};
	} catch {
		return {};
	}
};

/**
 * Who is working in the project, in words. The launcher's tools hold a lease in Postgres; Atlas and
 * Sheet Maker keep theirs, and the renders still running, in the project's own folder.
 */
async function whoIsIn(source: Side): Promise<string[]> {
	const from = rootOf(source);
	const online = (await liveProjectLeases(source.projectKey)).map(
		(l) => `${l.holderName ?? 'someone'} in ${TOOLS[l.toolId]?.name ?? l.toolId}`,
	);
	const python = await mapWithConcurrency(
		await listAllKeys(from + LEASES),
		COPY_CONCURRENCY,
		async (key) => {
			const lease = await parsed(key);
			if (!(Number(lease.expiresAt) >= Date.now())) return null;
			const tool = String(lease.toolId ?? 'a tool');
			return `${lease.holderName ?? 'someone'} in ${TOOLS[tool === 'atlasMaker' ? 'atlasTool' : tool]?.name ?? tool}`;
		},
	);
	// A render's record says when it ended; a rig fill's is there only while it runs.
	const jobs = (await listAllKeys(`${from}_jobs/`)).filter((key) =>
		/\/render\.json$|\/rigfill\/[^/]+\.json$/.test(key),
	);
	const running = await mapWithConcurrency(jobs, COPY_CONCURRENCY, async (key) =>
		key.includes('/rigfill/') || (await parsed(key)).status === 'running'
			? `a render in ${TOOLS.atlasTool.name}`
			: null,
	);
	return [...new Set([...online, ...python, ...running].filter((who) => who !== null))];
}

/** What else draws files out of `folder`, which a move would break: the client's other projects by
 *  their own docs, and the shared libraries' docs. */
async function usersOf(folder: string, side: Side): Promise<string[]> {
	const others = await getDb()
		.select({ key: projects.key })
		.from(projects)
		.where(
			and(
				ne(projects.key, side.projectKey),
				isNull(projects.deletedAt),
				eq(sql`coalesce(${projects.clientKey}, ${UNASSIGNED_CLIENT})`, side.clientKey),
			),
		);
	const using: string[] = [];
	for (const { key } of others) {
		const roots = [rootOf({ ...side, projectKey: key }), componentRoot(key)];
		const docs = (await Promise.all(roots.map(listAllKeys)))
			.flat()
			.filter((doc) => isJson(doc) && !NOT_AUTHORED.test(doc));
		const hits = await mapWithConcurrency(docs, COPY_CONCURRENCY, async (doc) =>
			Boolean((await getObjectText(doc))?.includes(folder)),
		);
		if (hits.includes(true)) using.push(key);
	}
	const shared = (await Promise.all(SHARED_DOCS.map(listAllKeys))).flat().filter(isJson);
	const hits = await mapWithConcurrency(shared, COPY_CONCURRENCY, async (doc) =>
		(await getObjectText(doc))?.includes(folder) ? doc : null,
	);
	return [...using, ...hits.filter((doc) => doc !== null)];
}

/** Point the rows that carry the project's client, or one of its R2 keys, at the new folder. */
async function repointRows(
	tx: LockTx,
	projectKey: string,
	clientKey: string | null,
	source: Side,
	target: Side,
): Promise<void> {
	const client = target.clientKey;
	const tail = rootOf(source).length + 1;
	for (const table of [perfReports, perfBuilds]) {
		await tx
			.update(table)
			.set({
				clientKey: client,
				r2Key: sql`${rootOf(target)}::text || substr(${table.r2Key}, ${tail}::int)`,
			})
			.where(
				and(
					eq(table.projectKey, projectKey),
					sql`starts_with(${table.r2Key}, ${rootOf(source)}::text)`,
				),
			);
	}
	await tx
		.update(infoShotJobs)
		.set({ clientKey: client })
		.where(eq(infoShotJobs.projectKey, projectKey));
	await tx.update(directorRuns).set({ clientKey }).where(eq(directorRuns.projectKey, projectKey));
}

/** Re-base the project's components where they are, each pinned to the bytes it was read at. */
async function rebaseComponents(source: Side, target: Side): Promise<void> {
	const keys = (await listAllKeys(componentRoot(source.projectKey))).filter(isJson);
	await mapWithConcurrency(keys, COPY_CONCURRENCY, async (key) => {
		for (let attempt = 1; ; attempt++) {
			const read = await getObjectTextWithEtag(key);
			if (!read) return;
			const rebased = rebaseJsonText(read.text, source, target);
			if (rebased === read.text) return;
			try {
				await putObjectText(key, rebased, 'application/json', { ifMatch: read.etag ?? undefined });
				return;
			} catch (e) {
				if (!(e instanceof ConflictError) || attempt === 3) throw e;
			}
		}
	});
}

/** Delete the originals whose copy is of the bytes still there; how many files are left. */
async function deleteCopied(source: Side, copied: Map<string, string>): Promise<number> {
	const listed = await listAllObjects(rootOf(source));
	const done = listed.filter(
		(o) =>
			o.key === rootOf(source) + MARKER ||
			o.key.startsWith(rootOf(source) + LEASES) ||
			copied.get(o.key) === unquoted(o.etag),
	);
	await deleteObjects(done.map((o) => o.key));
	return listed.length - done.length;
}

/**
 * Give a project another client (`null` = none) and move its files there. Refused with
 * {@link ProjectMoveError}, nothing moved, while someone has it open in a tool, while another project
 * draws its files, or when the target folder already has files of its own; and with
 * `ProjectFolderTakenError` as `assignProjectToClient` refuses. Holds the project's deploy lock, so
 * no publish or assemble in this process writes the folder meanwhile.
 */
export async function moveProjectToClient(
	projectKey: string,
	clientKey: string | null,
): Promise<ProjectMoveResult> {
	const target: Side = { clientKey: clientKey ?? UNASSIGNED_CLIENT, projectKey };
	return withDeployLock(projectKey, async () => {
		const [row] = await getDb()
			.select({ clientKey: projects.clientKey })
			.from(projects)
			.where(eq(projects.key, projectKey));
		if (!row) throw new ProjectMoveError('Unknown project.');
		const source: Side = { clientKey: row.clientKey ?? UNASSIGNED_CLIENT, projectKey };
		const from = rootOf(source);
		const to = rootOf(target);
		if (from === to) {
			await assignProjectToClient(projectKey, clientKey);
			return { moved: 0, warning: null };
		}

		const open = await whoIsIn(source);
		if (open.length) {
			throw new ProjectMoveError(
				`${projectKey} is in use: ${open.join(', ')}. Close it there or let it finish, wait a minute, then change the client. Nothing was moved.`,
			);
		}
		const using = await usersOf(from, source);
		if (using.length) {
			throw new ProjectMoveError(
				`${using.join(', ')} ${using.length === 1 ? 'uses' : 'use'} files of ${projectKey}, which would stop drawing if they moved. Replace them there first. Nothing was moved.`,
			);
		}

		let copied = new Map<string, string>();
		let copying = false;
		try {
			await assignProjectToClient(projectKey, clientKey, async (tx) => {
				const [now] = await tx
					.select({ clientKey: projects.clientKey })
					.from(projects)
					.where(eq(projects.key, projectKey));
				if (!now || (now.clientKey ?? UNASSIGNED_CLIENT) !== source.clientKey) {
					throw new ProjectMoveError(`${projectKey} was just changed by someone else. Reload.`);
				}
				if ((await listAllKeys(from)).length) {
					// Nobody else's: the folder rule above says no other project holds this folder.
					const there = await listAllKeys(to);
					if (there.includes(to + MARKER)) await deleteObjects(there);
					else if (there.length) {
						throw new ProjectMoveError(
							`${projectKey} already has ${filesWord(there.length)} at ${to} as well as its own at ${from}, so moving would mix the two. Delete the set you do not need in the FTP Browser first. Nothing was moved.`,
						);
					}
					copying = true;
					await putObjectText(to + MARKER, JSON.stringify({ from }), 'application/json');
					copied = await copyTree(source, target);
				}
				await repointRows(tx, projectKey, clientKey, source, target);
			});
		} catch (e) {
			// The commit itself may be what failed to answer: clean up only while the row still says the
			// project never left. The marker stays last, so a cleanup cut short is finished next time.
			if (copying && (await stillAt(projectKey, source.clientKey))) {
				await listAllKeys(to)
					.then((keys) => deleteObjects(keys.filter((key) => key !== to + MARKER)))
					.then(() => deleteObject(to + MARKER))
					.catch((err) => console.error(`project move: ${to} was not cleaned up:`, err));
			}
			throw e;
		}

		invalidateRuntimeBundle(projectKey);
		let warning: string | null = null;
		try {
			await rebaseComponents(source, target);
			const left = await deleteCopied(source, copied);
			if (left) {
				warning = `${filesWord(left)} written while it moved stayed at ${from}.`;
			}
			if (copying) await deleteObject(to + MARKER);
		} catch (e) {
			console.error(`project move: ${projectKey} moved, but finishing failed:`, e);
			warning = `The project moved, but finishing it failed. Do not delete ${from}: its components may still use the files there. Report this as a bug.`;
		}
		return { moved: copied.size, warning };
	});
}

/** Whether the project's row still names `clientKey`; false when that cannot be read. */
async function stillAt(projectKey: string, clientKey: string): Promise<boolean> {
	try {
		const [row] = await getDb()
			.select({ clientKey: projects.clientKey })
			.from(projects)
			.where(eq(projects.key, projectKey));
		return Boolean(row) && (row.clientKey ?? UNASSIGNED_CLIENT) === clientKey;
	} catch {
		return false;
	}
}

/** What the person who changed the client is told. */
export function projectMoveMessage(projectKey: string, result: ProjectMoveResult): string {
	const done = result.moved
		? `Moved ${projectKey} and its ${filesWord(result.moved)}.`
		: `Changed ${projectKey}'s client.`;
	return result.warning ? `${done} ${result.warning}` : done;
}
