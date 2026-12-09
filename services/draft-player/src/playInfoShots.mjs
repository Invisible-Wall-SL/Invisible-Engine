// The info-shot play (`mode: 'infoShots'`, docs/design/game-info-pages.md §8.2): the same draft, the
// same runtime and the same authoring mock as a Director play, but the script is
// `scripts/info-shots/<kind>.json` and the output is one WebP of the board per requested slot
// instead of whole-page PNGs. The launcher names the slots (`infoShotSlots`); this plays only the
// scenarios they need and says, per slot, whether the picture was taken and if not why.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { contractHash, safe } from '../../../scripts/current-games/lib/plan.mjs';
import { redactText } from '../../../scripts/current-games/lib/redact.mjs';
import { renderInfoScenario } from '../../../scripts/info-shots/render.mjs';
import { INFO_SHOT_KINDS, contractAt } from '../../../scripts/info-shots/slots.mjs';
import { takeBoardShot } from '../../../scripts/info-shots/shoot.mjs';

const SCRIPTS_DIR = resolve(import.meta.dirname, '../../../scripts/info-shots');
const DEFAULT_SEED = 'current-games';
const REASON_CHARS = 240;
// `lib/play.mjs`'s `fail()`: `step 3 (waitFor never): not reached — {probe state}`.
const NOT_REACHED = /^step (\d+) \((\w+)[^)]*\): not reached/;
const FORCE_REFUSED = /^force ([^:]+): HTTP (\d+)/;

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const clip = (text) => redactText(String(text)).slice(0, REASON_CHARS);

/** The script of `kind`, or `null` for a kind with no info shots. */
export const loadInfoScript = (kind) =>
	INFO_SHOT_KINDS.includes(kind) ? readJson(join(SCRIPTS_DIR, `${kind}.json`)) : null;

/** Why a slot of a scenario that ended in `error` was not taken, in the report's words. */
export function reasonFor(result) {
	const error = result.error ?? '';
	if (result.bootStopped)
		return clip(`the runtime refused to boot this draft: ${result.bootStopped}`);
	const forced = FORCE_REFUSED.exec(error);
	if (forced) return clip(`the force was refused (${forced[2]}): ${error.slice(forced[0].length)}`);
	const stuck = NOT_REACHED.exec(error);
	if (stuck) return `a wait timed out at step ${stuck[1]} (${stuck[2]})`;
	return error ? clip(error) : 'the script did not reach this capture';
}

/**
 * Play the scenarios `shots` need on the draft in `draftDir`. `shots` are the launcher's slots:
 * `[{ scenario, screen, block, key }]`. Writes each taken picture to `<out>/shots/` and returns the
 * report: `slots[]` of `{ scenario, screen, block, key, ok, w, h, bytes, board?, file?, reason? }`
 * (`file` is where the picture is, relative to `out`; the service uploads it and drops the field).
 */
export async function playInfoShots({
	draftDir,
	runtimeDir,
	contract,
	kind,
	shots,
	chrome,
	out,
	seed = DEFAULT_SEED,
	intercept,
	signal,
	scripts,
}) {
	const started = Date.now();
	const draft = readJson(join(draftDir, 'draft.json'));
	if (!existsSync(join(draftDir, 'runtime.json')))
		throw new Error(`${draftDir} has no runtime.json: a draft without one is never played`);
	const theContract = typeof contract === 'string' ? readJson(contract) : contract;
	out = resolve(out);
	rmSync(out, { recursive: true, force: true });
	mkdirSync(join(out, 'shots'), { recursive: true });
	const script = scripts ?? loadInfoScript(kind);

	const slots = shots.map(({ scenario, screen, block, key }) => ({
		scenario,
		screen,
		block,
		...(key ? { key } : {}),
		ok: false,
	}));
	const refuse = (slot, reason) => Object.assign(slot, { reason });
	const scenarios = [];
	const gameKey = safe(draft.gameKey ?? draft.projectKey ?? 'draft');
	const planned = {
		game: {
			key: gameKey,
			name: draft.name ?? gameKey,
			gameType: kind,
			projectKey: draft.projectKey ?? gameKey,
			...(draft.standIn ? { standIn: true } : {}),
			...(draft.assetBase ? { local: { assetBase: draft.assetBase } } : {}),
		},
		snapshot: { id: draft.draftId },
	};
	const work = join(out, '.work');
	let bootRefused = null;

	for (const id of [...new Set(slots.map((s) => s.scenario))]) {
		const mine = slots.filter((s) => s.scenario === id);
		const scenario = script?.scenarios.find((sc) => sc.id === id);
		if (!script) {
			for (const s of mine) refuse(s, `the ${kind} kind has no info-shot script`);
			continue;
		}
		if (!scenario) {
			for (const s of mine) refuse(s, `the ${kind} script has no scenario "${id}"`);
			continue;
		}
		const lacks = (scenario.requires ?? []).find((path) => !contractAt(theContract, path));
		if (lacks) {
			for (const s of mine) refuse(s, `the game has no ${lacks}`);
			continue;
		}
		if (signal?.aborted || bootRefused) {
			for (const s of mine)
				refuse(
					s,
					signal?.aborted ? 'cancelled' : 'not played: the runtime refused to boot this draft',
				);
			continue;
		}
		const wanted = new Map(mine.map((s) => [s.screen, s]));
		const taken = {};
		const result = await renderInfoScenario({
			scenario,
			planned,
			contract: theContract,
			runtimeDir,
			snapshotDir: draftDir,
			chrome,
			seed,
			cache: work,
			intercept,
			shoot: async ({ page, screen, state, op }) => {
				const slot = wanted.get(screen);
				if (!slot) return {};
				const shot = await takeBoardShot(page, state, op);
				if (shot.error) {
					taken[screen] = { error: shot.error };
					return {};
				}
				const file = join('shots', `${safe(id)}--${safe(screen)}.webp`);
				writeFileSync(join(out, file), shot.data);
				taken[screen] = { file, clip: shot.clip, board: shot.board, bytes: shot.data.length };
				return {};
			},
		});
		if (result.bootStopped) bootRefused = result.bootStopped;
		scenarios.push({
			id,
			seconds: Math.round(result.seconds * 10) / 10,
			error: result.error ? clip(result.error) : null,
			consoleErrors: result.console,
			pageErrors: result.errors,
			pageStalls: result.stalls,
		});
		for (const slot of mine) {
			const got = taken[slot.screen];
			if (got?.file) {
				Object.assign(slot, {
					ok: true,
					w: got.clip.width,
					h: got.clip.height,
					bytes: got.bytes,
					board: {
						x: Math.round(got.board.x),
						y: Math.round(got.board.y),
						w: Math.round(got.board.w),
						h: Math.round(got.board.h),
					},
					file: got.file,
				});
			} else refuse(slot, got?.error ?? reasonFor(result));
		}
	}
	rmSync(work, { recursive: true, force: true });

	const versionFile = join(runtimeDir, 'version.json');
	const report = {
		mode: 'infoShots',
		draftId: draft.draftId,
		runtime: draft.runtime ?? (existsSync(versionFile) ? readJson(versionFile) : null),
		kind,
		contractHash: contractHash(theContract),
		seconds: Math.round((Date.now() - started) / 100) / 10,
		bootRefused,
		scenarios,
		slots,
	};
	writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, '\t'));
	return report;
}
