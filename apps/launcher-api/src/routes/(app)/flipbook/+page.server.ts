import { error, redirect } from '@sveltejs/kit';
import { BLUEPRINT_PUBLISH_CAPABILITY, roleHasCapability } from '$lib/roles';
import { SESSION_COOKIE } from '$lib/server/auth';
import { mapWithConcurrency } from '$lib/server/concurrency';
import { loadRegionSet } from '$lib/server/editorRegions';
import { CLIP_IO_CONCURRENCY, listClips, loadClip } from '$lib/server/flipbookStorage';
import { SUB } from '$lib/server/projectPaths';
import { listObjects } from '$lib/server/r2';
import { getRoleOverrides } from '$lib/server/roleToolAccess';
import { getToolOverrides } from '$lib/server/userToolAccess';
import { resolveToolScope } from '$lib/server/toolScope';
import type { FlipbookClip } from 'engine-flipbook';
import type { PageServerLoad } from './$types';

/**
 * Invisible Flipbook — `/flipbook` (design doc `invisible-flipbook.md` step 4).
 *
 * The page mounts a live 2D-canvas playback preview and drag-reorders the frame list, so SSR is
 * pointless — the same call `/fx`, `/editor` and `/flow` make. `load` still runs server-side: it
 * streams the project's atlas list (for the region picker), the saved-clip list (for the picker),
 * and — when `?clip=<id>` is present — the opened clip plus its ETag for the save's CAS.
 */
export const ssr = false;

interface FlipbookAtlas {
	/** Manifest R2 key — the value a clip keeps as `assetKey`. */
	manifestKey: string;
	label: string;
	regions: string[];
}

/**
 * Loader: auth + `flipbook`-scope gate, then REUSE the launcher's atlas listing (`loadRegionSet`
 * over the project's `manifests/*.json` — the exact block `/fx` uses) so the region picker can
 * drive a clip's `assetKey` + ordered `frames`. The page reads the per-region rects + the page
 * image through the existing `/api/editor/regions` + `/api/editor/asset` (now `flipbook`-gated
 * as an alt tool, alongside `fx`/`rigger`).
 */
export const load: PageServerLoad = async ({ locals, cookies, parent, url }) => {
	const user = locals.user;
	if (!user) throw redirect(303, '/login');
	const { tools } = await parent();
	if (!tools.some((t) => t.id === 'flipbook')) {
		throw error(403, 'Your role does not have access to Invisible Flipbook.');
	}
	const { clientKey, projectKey } = await resolveToolScope({
		url,
		sessionToken: cookies.get(SESSION_COOKIE),
		user,
	});

	const basename = (k: string): string => {
		const i = k.lastIndexOf('/');
		return i === -1 ? k : k.slice(i + 1);
	};

	const loadAtlases = async (): Promise<FlipbookAtlas[]> => {
		const listed = await listObjects(`${SUB.manifests(clientKey, projectKey)}/`, 500);
		const manifestKeys = listed.keys.filter((k) => k.toLowerCase().endsWith('.json'));
		const sets = await mapWithConcurrency(manifestKeys, CLIP_IO_CONCURRENCY, loadRegionSet);
		const atlases: FlipbookAtlas[] = [];
		sets.forEach((rs, i) => {
			if (!rs.regions.length || !rs.pageKey) return; // unusable (no regions or no page)
			atlases.push({
				manifestKey: manifestKeys[i],
				label: basename(manifestKeys[i])
					.replace(/^atlas_manifest_/, '')
					.replace(/\.json$/i, ''),
				regions: rs.regions.map((r) => r.name),
			});
		});
		return atlases.sort((a, b) => a.label.localeCompare(b.label));
	};

	// The opened clip's ETag is for the save's compare-and-swap. `null` = nothing opened (the
	// author is composing a new clip), which the save asserts with `ifNoneMatch`.
	const openId = url.searchParams.get('clip')?.trim() ?? '';
	const loadOpened = async (): Promise<{ clip: FlipbookClip | null; etag: string | null }> =>
		openId ? loadClip(clientKey, projectKey, openId) : { clip: null, etag: null };

	// Whether THIS user may publish to the shared blueprint library. The proxy
	// re-checks it server-side (it is the real gate); this only decides whether the
	// video mode offers the button at all, so nobody is handed a 403 to discover.
	const loadCanPublish = async (): Promise<boolean> => {
		const [roleOverrides, userOverrides] = await Promise.all([
			getRoleOverrides(user.role),
			getToolOverrides(user.id),
		]);
		return roleHasCapability(user.role, BLUEPRINT_PUBLISH_CAPABILITY, roleOverrides, userOverrides);
	};

	const [atlases, clips, opened, canPublishBlueprints] = await Promise.all([
		loadAtlases(),
		listClips(clientKey, projectKey),
		loadOpened(),
		loadCanPublish(),
	]);

	return {
		clientKey,
		projectKey,
		tools,
		atlases,
		clips,
		openedClip: opened.clip,
		openedEtag: opened.etag,
		canPublishBlueprints,
	};
};
