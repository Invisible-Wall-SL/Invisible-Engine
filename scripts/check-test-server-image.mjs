/**
 * The Invisible Test Server's image holds every file its server imports. The Dockerfile copies the
 * service and a few files outside it; a relative import that reaches a file it does not copy
 * builds an image whose server cannot start (`ERR_MODULE_NOT_FOUND`). This walks the static relative
 * imports from `services/test-server/server.mjs` and fails on any file the image lacks.
 *
 *   node scripts/check-test-server-image.mjs
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rel = (file) => relative(root, file).split('\\').join('/');

/** Each COPY source of the Dockerfile, as a test on a repo-relative path. */
const copied = readFileSync(resolve(root, 'services/test-server/Dockerfile'), 'utf8')
	.split('\n')
	.filter((line) => /^COPY\s/.test(line))
	.flatMap((line) => line.trim().split(/\s+/).slice(1, -1))
	.map((source) => {
		if (source.endsWith('/')) return (path) => path.startsWith(source);
		const pattern = new RegExp(
			`^${source.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`,
		);
		return (path) => pattern.test(path);
	});
const inImage = (path) => copied.some((test) => test(path));

/** Static imports only: they are what a server needs to start. A mock's dynamic imports live in
 *  its standalone CLI entry (`isMainModule`), which the test server never runs. */
const importRe = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g;

const missing = new Set();
const seen = new Set();
const walk = (file) => {
	if (seen.has(file)) return;
	seen.add(file);
	const source = readFileSync(file, 'utf8');
	for (const match of source.matchAll(importRe)) {
		const target = resolve(dirname(file), match[1]);
		if (!existsSync(target)) continue;
		if (!inImage(rel(target))) missing.add(`${rel(target)} (imported by ${rel(file)})`);
		if (/\.m?js$/.test(target)) walk(target);
	}
};
walk(resolve(root, 'services/test-server/server.mjs'));

if (missing.size) {
	console.error('check:test-server-image: the image lacks files its server imports:');
	for (const line of missing) console.error(`  ${line}`);
	console.error('Copy them in services/test-server/Dockerfile.');
	process.exit(1);
}
console.log(`check:test-server-image: ${seen.size} modules, all in the image`);
