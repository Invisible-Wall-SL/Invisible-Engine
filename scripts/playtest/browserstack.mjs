// Invisible Profiler P7 (docs/design/invisible-profiler.md, "Cloud phones"): a real phone on
// BrowserStack Automate as the page the lab sequence drives (`lab-sequence.mjs` — `goto`,
// `evaluate(string)`, `keyboard`, `mouse.click`, `screenshot`, `consoleLines`, `close`). The one file
// that knows the service: swapping provider replaces this file, nothing else.
//
// A device is `<device name>@<OS version>` as BrowserStack lists it for Playwright
// (https://www.browserstack.com/list-of-browsers-and-platforms/playwright), e.g.
// `Samsung Galaxy S24@14.0` or `iPhone 15@17`. An iPhone or iPad runs Safari, anything else Chrome.
//
// Android connects as BrowserStack's own Playwright-Android sample does (`_android.connect`, then
// Chrome launched on the device); iOS through `chromium.connect` on the same endpoint, as their
// non-Chromium samples do (the service picks the browser from the capabilities). Both send the
// client's Playwright version (`playwright-core`, pinned in the root package.json to the version
// BrowserStack's sample repo pins), and turn the session video off: recording costs a phone frames.
//
// Env: BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY (GitHub Actions secrets, never in the repo).
// The credentials travel inside the endpoint URL, so every error and console line leaving this file
// is scrubbed of them first (the run's files are uploaded as a CI artifact).

import { createRequire } from 'node:module';
import { stripVTControlCharacters } from 'node:util';

const ENDPOINT = 'wss://cdp.browserstack.com/playwright';
const CONNECT_MS = 5 * 60_000;

/** `Samsung Galaxy S24@14.0` → `{ name, osVersion, os }`; null when it is not one. */
export function parseCloudDevice(spec) {
	const at = spec.lastIndexOf('@');
	const name = spec.slice(0, at).trim();
	const osVersion = spec.slice(at + 1).trim();
	if (at < 1 || !name || !/^\d+(\.\d+)*$/.test(osVersion)) return null;
	return { name, osVersion, os: /^(iPhone|iPad)\b/.test(name) ? 'ios' : 'android' };
}

/** The reading's label: what the Profiler groups a cloud phone's lab readings by. */
export const cloudLabel = (device) =>
	`BrowserStack · ${device.name} · ${device.os === 'ios' ? 'iOS' : 'Android'} ${device.osVersion}`;

export function cloudCredentials(env = process.env) {
	const username = env.BROWSERSTACK_USERNAME?.trim();
	const accessKey = env.BROWSERSTACK_ACCESS_KEY?.trim();
	if (!username || !accessKey) {
		throw new Error('BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY must be set for --cloud');
	}
	return { username, accessKey };
}

export function cloudCapabilities(device, credentials, { build, name, playwrightVersion }) {
	return {
		deviceName: device.name,
		osVersion: device.osVersion,
		browserName: device.os === 'ios' ? 'safari' : 'chrome',
		realMobile: 'true',
		build,
		name,
		'browserstack.username': credentials.username,
		'browserstack.accessKey': credentials.accessKey,
		'browserstack.video': 'false',
		'client.playwrightVersion': playwrightVersion,
	};
}

/** Drops the endpoint's capabilities and the access key from a line that leaves this file. */
export const cloudScrub = (line, credentials) => {
	let out = stripVTControlCharacters(String(line)).replace(/([?&]caps=)[^\s"'`]+/g, '$1…');
	if (credentials?.accessKey) out = out.split(credentials.accessKey).join('…');
	return out;
};

/**
 * Opens a session on `device` and returns the lab page, plus `finish(passed, reason)` (marks the
 * session on the Automate dashboard and closes it) and `details()` (the session's device, OS,
 * browser and id — never its public link, which shows the logs to anyone holding it).
 */
export async function openCloudPage(device, { build, name, socketHook, LabRunError }) {
	const credentials = cloudCredentials();
	const require = createRequire(import.meta.url);
	const playwright = require('playwright-core');
	const playwrightVersion = require('playwright-core/package.json').version;
	const caps = cloudCapabilities(device, credentials, { build, name, playwrightVersion });
	const ws = `${ENDPOINT}?caps=${encodeURIComponent(JSON.stringify(caps))}`;
	const fail = (e) => {
		throw new LabRunError(cloudScrub(e instanceof Error ? e.message : String(e), credentials));
	};

	let androidDevice;
	let browser;
	let context;
	try {
		if (device.os === 'android') {
			androidDevice = await playwright._android.connect(ws, { timeout: CONNECT_MS });
			await androidDevice.shell('am force-stop com.android.chrome');
			context = await androidDevice.launchBrowser();
		} else {
			browser = await playwright.chromium.connect(ws, { timeout: CONNECT_MS });
			context = await browser.newContext();
		}
	} catch (e) {
		await androidDevice?.close().catch(() => undefined);
		await browser?.close().catch(() => undefined);
		fail(e);
	}
	const page = await context.newPage().catch(fail);
	if (socketHook) await page.addInitScript({ content: socketHook }).catch(fail);

	const consoleLines = [];
	page.on('console', (m) => {
		consoleLines.push(cloudScrub(`${m.type()}: ${m.text()}`, credentials));
		if (consoleLines.length > 50) consoleLines.shift();
	});
	page.on('pageerror', (e) => {
		consoleLines.push(cloudScrub(`pageerror: ${e.message}`, credentials));
		if (consoleLines.length > 50) consoleLines.shift();
	});

	const executor = (action, args) =>
		page.evaluate(
			() => {},
			`browserstack_executor: ${JSON.stringify({ action, arguments: args })}`,
		);
	let viewport = null;
	let closed = false;
	const close = async () => {
		if (closed) return;
		closed = true;
		await page.close().catch(() => undefined);
		await context.close().catch(() => undefined);
		await androidDevice?.close().catch(() => undefined);
		await browser?.close().catch(() => undefined);
	};

	return {
		goto: async (url) => {
			await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 }).catch(fail);
			viewport = await page.evaluate('[window.innerWidth, window.innerHeight]').catch(() => null);
		},
		evaluate: (expression) => page.evaluate(expression).catch(fail),
		keyboard: {
			down: (key) => page.keyboard.down(key).catch(fail),
			up: (key) => page.keyboard.up(key).catch(fail),
			press: (key) => page.keyboard.press(key).catch(fail),
		},
		mouse: { click: (x, y) => page.mouse.click(x, y).catch(fail) },
		/** The middle of the phone's viewport, in CSS pixels (the local shell's is 640, 360). */
		centre: () => (viewport ? [Math.round(viewport[0] / 2), Math.round(viewport[1] / 2)] : null),
		screenshot: () => page.screenshot().catch(fail),
		consoleLines,
		details: async () => {
			const raw = await executor('getSessionDetails', {}).catch(() => null);
			const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
			if (!d || typeof d !== 'object') return null;
			return {
				id: d.hashed_id ?? null,
				device: d.device ?? device.name,
				os: d.os ?? device.os,
				osVersion: d.os_version ?? device.osVersion,
				browser: d.browser ?? null,
				browserVersion: d.browser_version ?? null,
			};
		},
		finish: async (passed, reason) => {
			if (closed) return;
			await executor('setSessionStatus', {
				status: passed ? 'passed' : 'failed',
				reason: cloudScrub(reason ?? '', credentials).slice(0, 250),
			}).catch(() => undefined);
			await close();
		},
		close,
	};
}
