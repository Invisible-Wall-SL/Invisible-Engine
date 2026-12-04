/**
 * What the Invisible Test Server's image holds: `inTestServerImage(path)` says whether
 * `services/test-server/Dockerfile` COPYs a repo-relative path, reading each COPY source as a
 * directory (`dir/`), a file or a `*` pattern. Shared by the gates that check the image carries
 * what the server imports (`check-test-server-image.mjs` and the mock protocol checks).
 */

import { readFileSync } from 'node:fs';

const dockerfile = readFileSync(
	new URL('../services/test-server/Dockerfile', import.meta.url),
	'utf8',
);

const sources = dockerfile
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

/** @param {string} path repo-relative, `/`-separated */
export const inTestServerImage = (path) => sources.some((copies) => copies(path));
