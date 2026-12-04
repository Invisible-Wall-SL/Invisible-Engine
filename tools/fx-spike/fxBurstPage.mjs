#!/usr/bin/env node
/**
 * FX BURST PAGE — the Burst controls of the real `/fx` page played headless (`fxPage/entry.ts`; see
 * `fxPage.mjs`; the behavior's own gate is `burst.ts`).
 *
 * The owner's report (2026-12-04): with Spawn = Burst, moving Spacing broke the ring and the effect
 * looked like a plain emitter — the fan only closed when particles per wave × spacing was 360, and
 * the per-wave count lived nowhere in the Burst section. Now, on a saved stock `spawnBurst` layer
 * (`?bursts=1`, `burst-b`):
 *  1. opening it reads as a classic burst and leaves the saved `spawnBurst` alone;
 *  2. Pattern → Ring, Bursts 1, Interval 0.5, Particles per burst 12: the live emitter runs `fxBurst`
 *     and one wave of 12 sits exactly 30° apart;
 *  3. Particles per burst 7: still one closed ring, 360/7° apart;
 *  4. Spin per burst and Spacing rows show only where they mean something.
 *
 *   pnpm --filter fx-spike fx-burst-page [--keep <dir>]
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchChrome } from '../rigger-spike/chrome.mjs';
import { buildLauncherPage } from './launcherPage.mjs';

const keepAt = process.argv.includes('--keep')
	? resolve(process.argv[process.argv.indexOf('--keep') + 1])
	: undefined;
const dir = keepAt ?? mkdtempSync(join(tmpdir(), 'fx-burst-page-'));
mkdirSync(dir, { recursive: true });
const began = Date.now();
const results = [];
const check = (name, ok, detail = '') => {
	results.push({ name, ok });
	console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

/** In-page: the inspector rows, the burst emitter and its particles' launch angles. */
const DRIVER = `(() => {
	const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
	const row = (label) => [...document.querySelectorAll('.inspector .row')].find(
		(r) => r.querySelector(':scope > span')?.textContent.trim() === label);
	const typesOf = (e) => (e.initBehaviors ?? []).map((b) => b?.constructor?.type).filter(Boolean);
	window.burstDrive = {
		pick(name) {
			const b = [...document.querySelectorAll('button.pick')].find((x) => x.textContent.includes(name));
			if (!b) throw new Error('no layer ' + name);
			b.click();
		},
		row,
		has: (label) => !!row(label),
		slide(label, value) {
			const el = row(label)?.querySelector('input[type=number]');
			if (!el) throw new Error('no slider ' + label);
			el.value = String(value); fire(el, 'change');
		},
		choose(label, value) {
			const el = row(label)?.querySelector('select');
			if (!el) throw new Error('no select ' + label);
			el.value = value; fire(el, 'change');
		},
		selectValue: (label) => row(label)?.querySelector('select')?.value ?? null,
		hint: () => [...document.querySelectorAll('.inspector .hint')].map((h) => h.textContent.trim()),
		types: () => fxPage.emitters.filter((e) => e.parent).map(typesOf),
		fxEmitter: () => fxPage.emitters.find((e) => e.parent && typesOf(e).includes('fxBurst')),
		/** Launch angles (degrees, 0..360, 3 decimals) of the fxBurst emitter's live particles. */
		angles() {
			const em = burstDrive.fxEmitter();
			if (!em) return null;
			const out = [];
			for (let p = em._activeParticlesFirst; p; p = p.next) {
				const d = ((p.rotation * 180) / Math.PI) % 360;
				out.push(Math.round(((d + 360) % 360) * 1000) / 1000);
			}
			return out.sort((a, b) => a - b);
		},
		/**
		 * The angles at the first frame that holds n particles (a wave just fired: its particles die
		 * within a fraction of a second, and the stage re-fires a spent one-shot), else the fullest
		 * reading within the timeout.
		 */
		fullWave(n, timeout = 15000) {
			return new Promise((resolve) => {
				const began = performance.now();
				let best = null;
				const poll = () => {
					const a = burstDrive.angles();
					if (a && (!best || a.length > best.length)) best = a;
					if (a && a.length >= n) return resolve(a);
					if (performance.now() - began > timeout) return resolve(best);
					requestAnimationFrame(poll);
				};
				poll();
			});
		},
	};
})()`;

/** Whether `angles` is exactly one wave of `n`, evenly spread round the circle from 0°. */
const evenRing = (angles, n) =>
	!!angles &&
	angles.length === n &&
	angles.every((a, i) => {
		const want = (i * 360) / n;
		return Math.abs(a - want) < 0.01 || Math.abs(a - want - 360) < 0.01;
	});

let browser;
let failed = false;
try {
	const html = await buildLauncherPage({
		entry: 'fxPage/entry.ts',
		name: 'fx-burst-page',
		outDir: join(dir, 'out'),
		title: 'fx burst page',
	});
	console.log(`fx page built (${((Date.now() - began) / 1000).toFixed(1)} s)`);
	browser = await launchChrome({ name: 'fx-burst-page', args: ['--window-size=1600,1000'] });
	await browser.send('Page.navigate', { url: `${pathToFileURL(html).href}?bursts=1` });
	const ev = (expr) => browser.evaluate(expr);
	await browser.waitFor(`!!document.querySelector('.stage canvas') && !!window.fxPage`, 30_000);
	await ev(DRIVER);

	console.log('1. a saved stock burst');
	await ev(`burstDrive.pick('burst-b')`);
	await browser.waitFor(`burstDrive.has('Particles per burst')`, 10_000);
	await browser.waitFor(`burstDrive.types().length === 4`, 10_000);
	const pattern = await ev(`burstDrive.selectValue('Pattern')`);
	const hints = await ev(`burstDrive.hint()`);
	const types = await ev(`burstDrive.types()`);
	check(
		'opens as an older burst: shown as the Ring it becomes, with the older-burst note',
		pattern === 'ring' && hints.some((h) => h.startsWith('Older fixed-spacing burst')),
		`pattern ${pattern}`,
	);
	check(
		'opening never rewrites it: every live emitter still runs the stock spawnBurst',
		types.length === 4 && types.every((t) => t.includes('spawnBurst') && !t.includes('fxBurst')),
		JSON.stringify(types),
	);
	const rows = await ev(
		`['Particles per burst', 'Bursts (0 = ∞)', 'Interval (s)', 'Ring rotation (°)', 'Jitter (±°)', 'Spin per burst (°)', 'Radius (px)', 'Inner radius (px)', 'Squash X', 'Squash Y'].filter((l) => !burstDrive.has(l))`,
	);
	check('every burst control is there', rows.length === 0, rows.join(', '));
	check(
		'the Emitter section hands its Frequency to the burst Interval',
		!(await ev(`burstDrive.has('Frequency (s)')`)),
	);

	console.log('2. ring of 12, one burst');
	await ev(`burstDrive.choose('Pattern', 'ring')`);
	await browser.waitFor(`!!burstDrive.fxEmitter()`, 10_000);
	check(
		'Pattern → Ring converts that one layer to fxBurst (the others stay stock)',
		(await ev(`burstDrive.types()`)).filter((t) => t.includes('fxBurst')).length === 1,
	);
	check(
		'Spacing and Start angle are gone, and Classic is not a pattern',
		!(await ev(`burstDrive.has('Spacing (°)')`)) &&
			!(await ev(`burstDrive.has('Start angle (°)')`)) &&
			!(await ev(
				`[...burstDrive.row('Pattern').querySelectorAll('option')].some((o) => o.value === 'spacing')`,
			)),
	);
	await ev(`burstDrive.slide('Bursts (0 = ∞)', 1)`);
	await ev(`burstDrive.slide('Interval (s)', 0.5)`);
	await ev(`burstDrive.slide('Particles per burst', 12)`);
	await browser.waitFor(`burstDrive.fxEmitter()?.particlesPerWave === 12`, 10_000);
	const em = await ev(
		`(() => { const e = burstDrive.fxEmitter(); return { f: e.frequency, life: e.emitterLifetime }; })()`,
	);
	check(
		'Bursts 1 at Interval 0.5 s ⇒ frequency 0.5, emitterLifetime 0.75',
		em.f === 0.5 && Math.abs(em.life - 0.75) < 1e-9,
		JSON.stringify(em),
	);
	let a = await ev(`burstDrive.fullWave(12)`);
	check('one wave of 12, exactly 30° apart', evenRing(a, 12), JSON.stringify(a));

	console.log('3. the count changes, the ring stays closed');
	await ev(`burstDrive.slide('Particles per burst', 7)`);
	await browser.waitFor(`burstDrive.fxEmitter()?.particlesPerWave === 7`, 10_000);
	a = await ev(`(async () => {
		for (let i = 0; i < 100 && burstDrive.angles()?.length; i++) {
			await new Promise((r) => requestAnimationFrame(r));
		}
		return burstDrive.fullWave(7);
	})()`);
	check('7 per burst: one closed ring, 360/7° apart', evenRing(a, 7), JSON.stringify(a));

	console.log('4. rows follow the pattern');
	await ev(`burstDrive.choose('Pattern', 'arc')`);
	await browser.waitFor(`burstDrive.has('Spread (±°)')`, 10_000);
	check(
		'Arc is aimed like Emission: Direction + Spread, no Start angle',
		(await ev(`burstDrive.has('Direction (°)')`)) &&
			!(await ev(`burstDrive.has('Start angle (°)')`)) &&
			!(await ev(`burstDrive.has('Ring rotation (°)')`)),
	);
	await ev(`burstDrive.slide('Direction (°)', 270)`);
	await ev(`burstDrive.slide('Spread (±°)', 30)`);
	a = await ev(`(async () => {
		for (let i = 0; i < 100 && burstDrive.angles()?.length; i++) {
			await new Promise((r) => requestAnimationFrame(r));
		}
		return burstDrive.fullWave(7);
	})()`);
	check(
		'Direction 270° ± 30°: 7 particles evenly from 240° to 300°',
		!!a && a.length === 7 && a.every((d, i) => Math.abs(d - (240 + i * 10)) < 0.01),
		JSON.stringify(a),
	);
	await ev(`burstDrive.choose('Pattern', 'ring')`);
	await browser.waitFor(`burstDrive.has('Ring rotation (°)')`, 10_000);
	check(
		'Ring is turned by Ring rotation, not aimed',
		!(await ev(`burstDrive.has('Spread (±°)')`)) && !(await ev(`burstDrive.has('Direction (°)')`)),
	);

	const errors = browser.pageLog.filter((l) => /^\[(error|uncaught)\]/.test(l));
	check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
	failed = true;
	console.error(err);
} finally {
	await browser?.close();
	if (!keepAt) rmSync(dir, { recursive: true, force: true });
}
const bad = results.filter((r) => !r.ok);
console.log(
	`\nfx-burst-page: ${results.length - bad.length}/${results.length} passed (${((Date.now() - began) / 1000).toFixed(1)} s)`,
);
process.exit(failed || bad.length ? 1 : 0);
