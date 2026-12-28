import { error, type RequestEvent } from '@sveltejs/kit';
import { requireProjectScope } from '../toolScope';
import { requireDirectorAccess } from './access';
import { currentRepaint } from './repaint';
import type { RepaintScope } from './repaintPaint';
import { RunError } from './runs';

/** The game a repaint request names with `?project=`, and its copy. The copy is looked up, never
 *  named, so a request can't write another project's. */
export async function repaintScope({
	locals,
	url,
	fetch,
}: Pick<RequestEvent, 'locals' | 'url' | 'fetch'>): Promise<RepaintScope> {
	const user = await requireDirectorAccess(locals);
	const project = url.searchParams.get('project')?.trim();
	if (!project) throw error(400, 'Name the project.');
	const source = await requireProjectScope(user, project);
	const repaint = await currentRepaint(source.projectKey);
	if (!repaint?.ready) throw new RunError(409, 'no_copy', 'This game has no repaint copy yet.');
	return {
		user,
		source,
		copy: await requireProjectScope(user, repaint.copyKey),
		readStatic: async (path) => {
			const res = await fetch(path);
			return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
		},
	};
}
