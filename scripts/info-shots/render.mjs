// One info-shot scenario: the regression harness's `renderUnit` (scripts/current-games/lib/render.mjs)
// with ONE difference — its capture step. `renderUnit` screenshots the whole page to a PNG inside a
// closure nothing can hook, so the board crop and the WebP encode (docs/design/game-info-pages.md §8.2)
// cannot happen there without editing the harness, which a PR must not. Everything else is the
// harness's own libs, imported unchanged: the browser page, the screen-script interpreter, the test
// server and the snapshot server. Keep the play() body in step with `renderUnit`'s.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openPage } from '../current-games/lib/browser.mjs';
import { at, safe } from '../current-games/lib/plan.mjs';
import { playScenario } from '../current-games/lib/play.mjs';
import { remember, splitAtWaits, stateMatches } from './wait.mjs';
import { redactText } from '../current-games/lib/redact.mjs';
import { serveSnapshot, startTestServer, testServerTree } from '../current-games/lib/serve.mjs';

const BOOT_STOPPED = '[runtime] boot stopped — ';
const BOOT_PROBE_FRAMES = 10;

const fillBeat = (beat, contract) =>
	beat.replace(/\{([\w.-]+)\}/g, (_m, path) => {
		const v = at(contract, path);
		if (v === undefined) throw new Error(`force "${beat}": the contract has no ${path}`);
		return String(v);
	});

/**
 * Play `scenario` (an object of an info-shot script) on the draft in `snapshotDir`.
 * `shoot({ page, screen, state, op })` is called (`op`: the script's capture step) at each `capture` op and returns what the report
 * keeps of that capture (it writes its own file). Returns `{ screens, error, bootStopped, console,
 * errors, stalls, frame, seconds }`; `screens[screen]` is `shoot`'s return value.
 */
export async function renderInfoScenario({
	scenario,
	planned,
	contract,
	runtimeDir,
	snapshotDir,
	chrome,
	seed,
	cache,
	shoot,
	intercept,
	trace,
}) {
	const { game } = planned;
	const draw = scenario.canary ? 'every' : 'last';
	const tree = testServerTree(
		join(cache, 'trees', `${safe(game.key)}-${safe(scenario.id)}`),
		runtimeDir,
		game.key,
		contract,
	);
	const screens = {};
	const started = Date.now();
	let server;
	let snap;
	let profile;
	let page;
	let error;
	let bootStopped;
	let final;
	let consoleLines;
	const play = async () => {
		const sid = `is-${game.key}-${scenario.id}`;
		const rgs = `${server.origin}/api/${game.key}/authoring`;
		const params = new URLSearchParams({
			...(game.standIn ? scenario.query : {}),
			runtime: '1',
			project: game.projectKey ?? game.key,
			k: 'current-games',
			editorDocBase: snap.origin,
			rgs_url: rgs.replace(/^http:\/\//, ''),
			sessionID: sid,
			lang: 'en',
			currency: 'USD',
			device: 'desktop',
			ie_determinism: seed,
		});
		await page.navigate(`${server.origin}/${game.key}/?${params}`);
		let ready = false;
		for (let i = 0; i < 300 && !ready; i++) {
			ready = await page.evaluate('!!window.__IE_DETERMINISM__').catch(() => false);
			if (!ready) await new Promise((r) => setTimeout(r, 100));
		}
		if (!ready) throw new Error('the runtime never installed determinism mode');
		await page.evaluate(
			`window.__IE_DETERMINISM__.step(${BOOT_PROBE_FRAMES}, { draw: '${draw}' })`,
		);
		const stopped = page.consoleLines.find((l) => l.includes(BOOT_STOPPED));
		if (stopped) {
			bootStopped = stopped.slice(stopped.indexOf(BOOT_STOPPED) + BOOT_STOPPED.length);
			throw new Error(`the runtime refused to boot this snapshot: ${bootStopped}`);
		}
		const options = {
			page,
			draw,
			note: () => {},
			force: async (spec) => {
				const beat = fillBeat(spec, contract);
				const res = await fetch(
					`${rgs}/force?sid=${encodeURIComponent(sid)}&beat=${encodeURIComponent(beat)}`,
					{ method: 'POST' },
				);
				if (!res.ok) throw new Error(`force ${beat}: HTTP ${res.status} ${await res.text()}`);
			},
			trace: trace
				? (i, op, s) => trace(`  ${scenario.id} #${i + 1} ${op.op} → frame ${s.frame}`)
				: undefined,
			capture: async (screen, state) => {
				const op = scenario.steps.find((s) => s.op === 'capture' && s.screen === screen);
				screens[screen] = await shoot({ page, screen, state, draw, op });
			},
		};
		for (const part of splitAtWaits(scenario.steps)) {
			if (part.steps) {
				await playScenario({ ...scenario, steps: part.steps }, options);
				continue;
			}
			const { maxFrames = 1800, batch = 5, fallback } = part.wait;
			const until = part.wait.until.reelSymbol
				? { ...part.wait.until, reelSymbol: fillBeat(part.wait.until.reelSymbol, contract) }
				: part.wait.until;
			const memo = {};
			let reached = false;
			for (let ran = 0; ran <= maxFrames && !reached; ran += batch) {
				const state = await page.evaluate('window.__IE_DETERMINISM__.state()');
				reached = stateMatches(until, state, remember(memo, state));
				if (!reached && ran < maxFrames)
					await page.evaluate(`window.__IE_DETERMINISM__.step(${batch}, { draw: '${draw}' })`);
			}
			if (!reached && !fallback)
				throw new Error(`waitState not reached in ${maxFrames} frames: ${JSON.stringify(until)}`);
		}
	};
	try {
		server = await startTestServer(tree, { SEED: seed, ...(scenario.env ?? {}) });
		snap = await serveSnapshot({
			dir: snapshotDir,
			name: game.name,
			snapshotId: planned.snapshot.id,
			assetBase: game.local?.assetBase === 'runtime' ? `${server.origin}/${game.key}/` : undefined,
		});
		profile = mkdtempSync(join(tmpdir(), 'is-profile-'));
		page = await openPage(chrome, profile, { intercept });
		await play();
	} catch (e) {
		error = e.message;
	} finally {
		final = await page
			?.evaluate(
				'window.__IE_DETERMINISM__ && { ...window.__IE_DETERMINISM__.state(), renderer: window.__PIXI_APP__?.renderer?.name }',
			)
			.catch(() => undefined);
		consoleLines = [...(page?.consoleLines ?? [])];
		await page?.close();
		server?.stop();
		await snap?.close();
		if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
	}
	if (!error && final?.renderer && final.renderer !== 'webgl')
		error = `the page rendered with Pixi's ${final.renderer} renderer, not WebGL`;
	return {
		screens,
		error: error === undefined ? undefined : redactText(error),
		bootStopped: bootStopped === undefined ? undefined : redactText(bootStopped),
		errors: final?.errors ?? 0,
		stalls: final?.stalls ?? 0,
		frame: final?.frame,
		console: consoleLines.slice(-10).map((l) => redactText(l)),
		seconds: (Date.now() - started) / 1000,
	};
}
