// The compare: pairs every scenario's two render units (base = main, head = the branch), compares
// each screen under `tolerance.json`, and builds one row per planned game — build / tests / looks
// the same — then writes the report (`report.mjs`). Runs where the units meet: in-process for a
// local run, in CI's report job over every shard's units. A game planned for a republished render
// too (`planned.republished.affected`, see `plan.mjs`) gets a second row, `variant: 'republished'`,
// paired from its republished units and kept apart from the as-published row in every id and file.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { compareScreens, cropAround, identical, toleranceFor } from './compare.mjs';
import { gatesFor, runGate } from './gates.mjs';
import { safe, unitId } from './plan.mjs';
import { redactSecrets } from './redact.mjs';
import { rowKey, writeReport } from './report.mjs';

/** The id half for a screen only one side captured: the side plus that capture's bytes. */
const oneSidedHash = (png, side) =>
	createHash('sha256').update(side).update(png).digest('hex').slice(0, 16);

/** A unit's result and its screen PNGs, from whichever unit dir has it. */
function loadUnit(unitDirs, id) {
	for (const root of unitDirs) {
		const dir = join(root, 'units', id);
		if (!existsSync(join(dir, 'result.json'))) continue;
		const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
		const shots = Object.fromEntries(
			Object.entries(result.screens).map(([screen, s]) => [
				screen,
				readFileSync(join(dir, s.file)),
			]),
		);
		return { ...result, shots };
	}
	return undefined;
}

const failureOf = (r, side, scenario) =>
	r.error || r.errors || r.stalls
		? {
				side,
				scenario,
				error: r.error,
				errors: r.errors,
				stalls: r.stalls,
				console: r.console,
			}
		: undefined;

const list = (ids) => (ids.length ? ids.join(', ') : 'none');

/**
 * What the two rows of a game planned for a republished render say about it: the as-published row
 * names the defs a republish would change, the as-republished row what was replaced and what kept.
 */
function republishNotes(planned, variant) {
	const r = planned.republished;
	if (!r || r.status !== 'planned') return [];
	const toldBy = r.note ? ` A copy is a baked def equal to ${r.note}.` : '';
	if (variant === 'republished') {
		const merged = r.merged ?? [];
		return [
			`as republished: the snapshot's ${r.copies.length} baked cop${r.copies.length === 1 ? 'y' : 'ies'} of ` +
				`built-in component defs (${list(r.copies)}) are replaced by each side's built-ins, and the ` +
				`sides differ on ${list(r.changed)}; ${r.authored.length} authored def(s) kept ` +
				`(${list(r.authored)})` +
				(merged.length
					? `, ${merged.length} of them under a built-in's id or a copy of one, with the coded ` +
						`params, bindings and standsFor the side's built-in adds merged in, as the bake does ` +
						`(${list(merged)})`
					: '') +
				`.${toldBy}`,
		];
	}
	if (r.affected)
		return [
			`as published: the baked component defs as the snapshot has them. A republish would change ` +
				`${list(r.changed)} — see this game's "as republished" row.`,
		];
	return [
		'the built-in component defs differ between the sides, but on none this snapshot ships as a ' +
			`copy (copies: ${list(r.copies)}; authored: ${list(r.authored)}), so a republish would not ` +
			`change it: no republished render.${toldBy}`,
	];
}

function gameRow(
	planned,
	{ unitDirs, out, tolerance, headSha, buildStatus, gates, keepScreens, crops },
	variant = 'published',
) {
	const { game, script } = planned;
	const row = {
		key: game.key,
		variant,
		name: game.name,
		gameType: game.gameType,
		projectKey: game.projectKey,
		hasOwnBuiltBundle: game.hasOwnBuiltBundle,
		script,
		build: buildStatus,
		tests: { status: 'skip', gates: [] },
		looks: { status: 'skip' },
		screens: [],
		notes: [...planned.notes, ...republishNotes(planned, variant)],
	};
	if (gates) {
		row.tests.gates = gatesFor(script).map(runGate);
		row.tests.status = row.tests.gates.every((g) => g.pass) ? 'pass' : 'fail';
	}
	if (variant === 'republished' && planned.republished?.status !== 'planned') {
		row.looks = { status: 'error', detail: planned.republished?.detail ?? 'not planned' };
		return row;
	}
	if (planned.status !== 'render') {
		row.looks =
			planned.status === 'error'
				? { status: 'error', detail: planned.detail }
				: { status: planned.status };
		return row;
	}
	if (buildStatus.status !== 'pass') {
		row.looks = { status: 'error', detail: 'the branch runtime did not build' };
		return row;
	}
	row.snapshot = planned.snapshot.id;
	const smoke = { status: 'pass', errors: 0, stalls: 0, failures: [] };
	const baseFailures = [];
	const missing = [];
	// Scenarios both sides refused for the same reason, the branch with no more errors or stalls
	// than main.
	const refusedAlike = new Map();
	// A free-play game's scenarios both sides stalled in at the same step, in the same state, the
	// branch with no more errors or stalls: main's runtime cannot play the published game that far
	// either (a flow that never opens the board's input, a screen it never reaches), so the stall is
	// the game's, not the branch's. Slots are never free play: a shared stall still fails them.
	const stalledAlike = new Map();
	row.timings = {};
	for (const { id: scenario } of planned.scenarios) {
		const sides = {};
		for (const side of ['base', 'head']) {
			sides[side] = loadUnit(unitDirs, unitId(game.key, scenario, side, variant));
			if (!sides[side]) missing.push(`${scenario}/${side}`);
		}
		if (!sides.base || !sides.head) continue;
		row.timings[scenario] = { base: sides.base.seconds, head: sides.head.seconds };
		const { base, head } = sides;
		// How each side anchored a cue screen (the cue's frame, or the fallback's).
		const [baseNotes, headNotes] = [base, head].map((r) => (r.notes ?? []).join('; '));
		if (baseNotes || headNotes)
			row.notes.push(
				baseNotes === headNotes
					? `${scenario}: ${baseNotes}`
					: `${scenario}: main ${baseNotes || '-'} · branch ${headNotes || '-'}`,
			);
		if (
			base.bootStopped &&
			head.bootStopped === base.bootStopped &&
			head.errors <= base.errors &&
			head.stalls <= base.stalls
		)
			refusedAlike.set(scenario, base.bootStopped);
		else if (
			planned.freePlay &&
			base.error &&
			head.error === base.error &&
			head.errors <= base.errors &&
			head.stalls <= base.stalls
		)
			stalledAlike.set(scenario, base.error);
		for (const side of ['base', 'head']) {
			if (stalledAlike.has(scenario)) break;
			const r = sides[side];
			const failure = failureOf(r, side, scenario);
			if (!failure) continue;
			if (side === 'base') baseFailures.push(failure);
			else {
				smoke.errors += r.errors;
				smoke.stalls += r.stalls;
				smoke.failures.push(failure);
			}
		}
		const draw = sides.base.draw;
		const screens = [
			...new Set([...Object.keys(sides.base.shots), ...Object.keys(sides.head.shots)]),
		];
		for (const screen of screens) {
			const tol = toleranceFor(tolerance, script, screen);
			const before = sides.base.shots[screen];
			const after = sides.head.shots[screen];
			const pick = (s) => s && { frame: s.frame, screens: s.screens, winLevel: s.winLevel };
			const shot = {
				screen,
				scenario,
				draw,
				tolerance: tol,
				state: { base: pick(sides.base.screens[screen]), head: pick(sides.head.screens[screen]) },
			};
			const stem = `${safe(rowKey(row))}--${safe(screen)}`;
			if (!before || !after) {
				shot.pass = false;
				shot.reason = `captured on ${before ? 'main' : 'the branch'} only — no diff`;
				shot.diffHash = oneSidedHash(before ?? after, before ? 'base' : 'head');
			} else if (identical(before, after)) {
				shot.pass = true;
				shot.identical = true;
				shot.measured = { diffPixels: 0, diffRatio: 0, maxBlockRatio: 0 };
			} else {
				const c = compareScreens(before, after, tol);
				shot.pass = c.pass;
				shot.reason = c.reason;
				shot.measured = {
					diffPixels: c.diffPixels,
					diffRatio: c.diffRatio,
					maxBlockRatio: c.maxBlockRatio,
					box: c.box,
				};
				shot.diffHash = c.diffHash;
				shot.heatmap = c.heatmap;
				if (c.diffPng && process.env.CURRENT_GAMES_LOG_IMAGES) {
					const crop = cropAround(before, after, c.diffPng);
					// A multiset difference: a line twice on one side and once on the other shows.
					const only = (xs = [], ys = []) => {
						const left = [...ys];
						return xs
							.filter((x) => {
								const i = left.indexOf(x);
								if (i < 0) return true;
								left.splice(i, 1);
								return false;
							})
							.join(' | ');
					};
					const fonts = [sides.base, sides.head].map((r) => r.screens[screen]?.fonts);
					const ext = [sides.base, sides.head].map((r) => r.external ?? []);
					crops.push(
						...[
							`== ${game.key} ${screen} crop x${crop.x} y${crop.y} ${crop.w}x${crop.h}`,
							`fonts only on main: ${only(fonts[0], fonts[1])}`,
							`fonts only on the branch: ${only(fonts[1], fonts[0])}`,
							`capture equal 300 ms later: main ${sides.base.screens[screen]?.stableLater} · branch ${sides.head.screens[screen]?.stableLater}`,
							`external on main: ${ext[0].join(' | ')}`,
							`external on the branch: ${ext[1].join(' | ')}`,
						].map((line) => redactSecrets(line)),
						...['before', 'after', 'diff'].map((k, i) => `${k} ${crop.images[i]}`),
					);
				}
				if (c.diffPng) {
					writeFileSync(join(out, 'screens', `${stem}.diff.png`), c.diffPng);
					shot.images = { diff: `screens/${stem}.diff.png` };
				}
			}
			// The republished row's ids carry `@republished` on the game key, so an approval (Phase 5)
			// of the one row never covers the other.
			if (shot.diffHash) shot.id = `${headSha}:${rowKey(row)}:${screen}:${shot.diffHash}`;
			if (!shot.pass || keepScreens)
				for (const [side, png] of [
					['before', before],
					['after', after],
				])
					if (png) {
						writeFileSync(join(out, 'screens', `${stem}.${side}.png`), png);
						shot.images = { ...shot.images, [side]: `screens/${stem}.${side}.png` };
					}
			row.screens.push(shot);
		}
	}
	if (smoke.failures.length) smoke.status = 'fail';
	row.tests.smoke = smoke;
	if (smoke.status === 'fail') row.tests.status = 'fail';
	else if (row.tests.status === 'skip') row.tests.status = 'pass';
	const changed = row.screens.filter((s) => !s.pass);
	// Main's runtime refuses this published snapshot in every scenario, and so does the branch's,
	// for the same reason and with no more errors or stalls: players get the runtime's error screen
	// today. Nothing is rendered, so nothing is compared — a visible row that never passes, and the
	// branch is not blamed for it. Anything else the branch did (a crash, a scenario it did boot, a
	// refusal of its own) fails the row as usual.
	const refused = [...new Set(refusedAlike.values())];
	if (refusedAlike.size && !missing.length && refusedAlike.size === planned.scenarios.length) {
		row.tests.smoke = { ...smoke, status: 'pass', errors: 0, stalls: 0, failures: [] };
		row.tests.status = !gates ? 'skip' : row.tests.gates.every((g) => g.pass) ? 'pass' : 'fail';
		row.looks = { status: 'refused', detail: refused.join('; ') };
		row.notes.push(
			`not rendered: main's runtime refuses this published snapshot (${refused.join('; ')}), so ` +
				'players see the error screen today. Republish the game to fix it.',
		);
		return row;
	}
	const stalled = [...stalledAlike].map(([scenario, error]) => `${scenario}: ${error}`);
	if (stalled.length)
		row.notes.push(
			`not played to the end: main's runtime stalls at the same step, so players cannot get ` +
				`that far today either (${stalled.join('; ')}). One cause: a flow that is not the ` +
				"game's kind (a kind switch's re-scaffold keeps the old flow); republish it from a fresh one.",
		);
	if (
		stalledAlike.size &&
		!missing.length &&
		stalledAlike.size === planned.scenarios.length &&
		!changed.length
	) {
		row.looks = { status: 'unplayable', detail: stalled.join('; ') };
		return row;
	}
	row.looks = missing.length
		? {
				status: 'error',
				detail: `no render came back for ${missing.join(', ')} (its shard died)`,
			}
		: baseFailures.length
			? {
					status: 'error',
					detail: `main's runtime failed this game too, so the comparison proves nothing: ${baseFailures
						.map((f) => `${f.scenario}: ${f.error ?? `errors ${f.errors}, stalls ${f.stalls}`}`)
						.join('; ')}`,
					baseFailures,
					changed: changed.length,
					of: row.screens.length,
				}
			: changed.length
				? { status: 'changed', changed: changed.length, of: row.screens.length }
				: { status: 'same', of: row.screens.length };
	return row;
}

/**
 * Build and write the report for `plan` from the units under `unitDirs` (each a dir holding
 * `units/<id>/`). `gates`: run (or read, after `loadGateResults`) each type's gates.
 */
export function assembleReport({
	plan,
	unitDirs,
	out,
	tolerance,
	gates = true,
	keepScreens = false,
	extra = {},
}) {
	mkdirSync(join(out, 'screens'), { recursive: true });
	const crops = [];
	const buildStatus = plan.buildStatus ?? { status: 'pass' };
	const context = {
		unitDirs,
		out,
		tolerance,
		headSha: plan.head?.sha,
		buildStatus,
		gates,
		keepScreens,
		crops,
	};
	// A game rendered as republished too gets its second row right after its first; a game whose
	// republished variant could not be made gets an error row, never a silent gap.
	const republishedToo = (planned) =>
		planned.republished?.affected || planned.republished?.status === 'error';
	const games = plan.aborted
		? []
		: plan.games.flatMap((planned) => [
				gameRow(planned, context),
				...(republishedToo(planned) ? [gameRow(planned, context, 'republished')] : []),
			]);
	// Opt-in (`CURRENT_GAMES_LOG_IMAGES`): never inside the report, whose redaction would mask the
	// base64 as token-shaped.
	if (crops.length) writeFileSync(join(out, 'crops.txt'), `${crops.join('\n')}\n`);
	const seconds = Object.fromEntries(
		games.map((g) => [
			rowKey(g),
			Math.round(Object.values(g.timings ?? {}).reduce((sum, t) => sum + t.base + t.head, 0)),
		]),
	);
	return writeReport(out, {
		version: 3,
		head: plan.head,
		base: plan.base,
		seed: plan.seed,
		viewport: '1280x720@1 UTC en-US',
		aborted: plan.aborted,
		republish: plan.republish,
		...extra,
		renderSeconds: seconds,
		games,
	});
}
