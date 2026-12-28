/**
 * Canonical R2 layout for per-project storage. One source of truth for every
 * tool/area key, so the launcher, the tools, and the migration agree.
 *
 * Layout: one unified project repo `<client>/<project>/…` organized by asset
 * type (NOT by tool) — see `docs/design/unified-project-repo.md`. The reserved
 * client key `unassigned` covers projects with `client_key IS NULL`.
 *
 * The R2 prefix is built from `r2Slug(client)`/`r2Slug(project)`, the exact same
 * normalization the Python tools apply (`[^a-z0-9] → _`, lowercased, 60 chars).
 * The DB project/client KEYS stay as-is; only the R2 prefix is normalized. This
 * keeps the launcher and the Python tools byte-identical and fixes the historic
 * hyphen/underscore mismatch (`my-game` → `my_game`).
 */

import { isValidSoundFile } from 'engine-layout';
import { isInfoImageKey } from 'game-config';
import { BUNDLE_SEGMENT_RE } from '$lib/rigBundleKey';

export const UNASSIGNED_CLIENT = 'unassigned';

/**
 * Normalize a client/project name into the R2 path segment both the launcher
 * and the Python tools use. MUST stay byte-identical to the Python side.
 */
export function r2Slug(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]/g, '_')
			.slice(0, 60) || 'default'
	);
}

/**
 * {@link ProjectFolderTakenError} for a caller that may hold no grant on the project using the
 * folder (Invisible Director's pending keys and run create): it does not name that project.
 */
export const FOLDER_TAKEN_WORDS =
	"That key's folder is already used by an existing project; choose another key.";

/**
 * A key whose R2 folder (`r2Slug`) is already an existing project's under the same client —
 * `my_game` next to `my-game` — or the same key again: refused rather than created or moved there
 * (`createProject`, `assignProjectToClient`), since the two would read and write one tree.
 * `existing` is the project that holds the folder, live or soft-deleted.
 */
export class ProjectFolderTakenError extends Error {
	constructor(
		readonly key: string,
		readonly existing: string,
	) {
		super(
			existing === key
				? `A project with the key "${key}" exists.`
				: `"${key}" would share its files with the project "${existing}" (both use the folder ` +
						`"${r2Slug(key)}"). Pick another key.`,
		);
		this.name = 'ProjectFolderTakenError';
	}
}

/** Root of one project's R2 repository: `<client>/<project>` (no trailing slash). */
export function projectPrefix(client: string, project: string): string {
	return `${r2Slug(client)}/${r2Slug(project)}`;
}

/**
 * Asset-type subfolders — the one place each path lives. Producers write and
 * consumers read these; `manifests/` is shared by Atlas + Sheet.
 */
export const SUB = {
	manifests: (c: string, p: string) => `${projectPrefix(c, p)}/manifests`,
	// Atlas Maker inputs: reference images + `input/refs/atlas/<name>` geometry.
	input: (c: string, p: string) => `${projectPrefix(c, p)}/input`,
	atlas: (c: string, p: string) => `${projectPrefix(c, p)}/atlas`,
	sheets: (c: string, p: string) => `${projectPrefix(c, p)}/sheets`,
	deploy: (c: string, p: string) => `${projectPrefix(c, p)}/deploy`,
	// Immutable published runtime snapshots (runtime.json + a frozen deploy/ copy) + their pointer.
	published: (c: string, p: string) => `${projectPrefix(c, p)}/published`,
	spines: (c: string, p: string) => `${projectPrefix(c, p)}/spines`,
	localization: (c: string, p: string) => `${projectPrefix(c, p)}/localization`,
	editor: (c: string, p: string) => `${projectPrefix(c, p)}/editor`,
	fonts: (c: string, p: string) => `${projectPrefix(c, p)}/fonts`,
	symbols: (c: string, p: string) => `${projectPrefix(c, p)}/symbols`,
	winText: (c: string, p: string) => `${projectPrefix(c, p)}/win-text`,
	sounds: (c: string, p: string) => `${projectPrefix(c, p)}/sounds`,
	config: (c: string, p: string) => `${projectPrefix(c, p)}/config`,
	cinematics: (c: string, p: string) => `${projectPrefix(c, p)}/cinematics`,
	storybook: (c: string, p: string) => `${projectPrefix(c, p)}/storybook`,
	// Invisible Director's mockups and crops (ADR-0005). Not an asset class a game ships: deploy,
	// bake, pull and the duplicate path all leave it alone.
	director: (c: string, p: string) => `${projectPrefix(c, p)}/director`,
	shaders: (c: string, p: string) => `${projectPrefix(c, p)}/shaders`,
	// Invisible Poser's saved poses (`docs/design/invisible-poser.md`). Authoring input only: a game
	// ships the art made from a pose picture, never the pose, so deploy, bake and pull leave it alone.
	poser: (c: string, p: string) => `${projectPrefix(c, p)}/poser`,
	// Invisible Concept Board (`docs/design/invisible-concept-board.md`): the board doc and the
	// pictures on it. Reference material only: deploy, bake and pull leave it alone.
	board: (c: string, p: string) => `${projectPrefix(c, p)}/board`,
	// 3D model masters (`docs/design/3d/assets-evaluation.md` §4): `<id>/model.json` + its source
	// GLB, and `_cache/` the derived-texture cache the export reads before encoding.
	models: (c: string, p: string) => `${projectPrefix(c, p)}/models`,
	// The Rigger's lip-sync voice lines (rig templates T4). Authoring input only: the keys they
	// make ship in the rig; deploy, bake and pull leave the audio alone.
	voices: (c: string, p: string) => `${projectPrefix(c, p)}/voices`,
	// Invisible Profiler readings and build records (`docs/design/invisible-profiler.md` §3). Kept 15
	// days unless pinned; not an asset a game ships, and a duplicated project starts without them.
	perf: (c: string, p: string) => `${projectPrefix(c, p)}/perf`,
	// The info pages' image pictures (`docs/design/game-info-pages.md` §8.1): the files and their
	// `index.json`. The ones a shown rule names ship into `deploy/info-shots/` (`infoShotsExport.ts`).
	infoShots: (c: string, p: string) => `${projectPrefix(c, p)}/info-shots`,
} as const;

/** `<client>/<project>/info-shots/index.json` — what the folder holds, each image with its size. */
export function infoShotsIndexKey(client: string, project: string): string {
	return `${SUB.infoShots(client, project)}/index.json`;
}

/** `<client>/<project>/info-shots/captures/` — what the capture plays stage, one folder per job
 *  (`infoShotPlay.ts`): a frozen draft and pictures not yet checked. Never part of the project. */
export function infoShotCapturesPrefix(client: string, project: string): string {
	return `${SUB.infoShots(client, project)}/captures/`;
}

/**
 * `<client>/<project>/info-shots/<key>` — one info image. The key is checked here as well as by
 * every caller (`isInfoImageKey`: a bare lower-case file name), so no request can address an
 * object outside the folder, nor the index beside the images.
 */
export function infoShotKey(client: string, project: string, key: string): string {
	if (!isInfoImageKey(key)) throw new Error(`Invalid info image key: ${key}`);
	return `${SUB.infoShots(client, project)}/${key}`;
}

/**
 * Where a presigned report upload lands before it is registered: `<client>/<project>/perf/uploads/`.
 * Registering copies it to {@link perfReportKey} and deletes it, so no presigned URL ever names a
 * key a reading points at; anything left here a day later was never registered and is swept.
 */
export function perfUploadsPrefix(client: string, project: string): string {
	return `${SUB.perf(client, project)}/uploads/`;
}

export function perfUploadKey(client: string, project: string, id: string): string {
	return `${perfUploadsPrefix(client, project)}${id}.json`;
}

/** Where a project's reading files and build files live — what the orphan sweep lists. */
export function perfReportsPrefix(client: string, project: string): string {
	return `${SUB.perf(client, project)}/reports/`;
}

export function perfBuildsPrefix(client: string, project: string): string {
	return `${SUB.perf(client, project)}/builds/`;
}

/** One Invisible Profiler reading's full JSON: `<client>/<project>/perf/reports/<id>.json`. */
export function perfReportKey(client: string, project: string, id: string): string {
	return `${SUB.perf(client, project)}/reports/${id}.json`;
}

/**
 * One desktop build's breakdown: `<client>/<project>/perf/builds/<game>/v<build>-<id>.json`. The id is
 * the registration's: build numbers are counted per game key on each launcher machine, so two
 * machines can each cut a v12 of one game.
 */
export function perfBuildKey(
	client: string,
	project: string,
	gameKey: string,
	build: string,
	id: string,
): string {
	return `${SUB.perf(client, project)}/builds/${gameKey}/v${build}-${id}.json`;
}

/** One model's record: class, overrides, its source GLB's name and validator report. */
export function modelDocKey(client: string, project: string, id: string): string {
	return `${SUB.models(client, project)}/${id}/model.json`;
}

/**
 * A model's master GLB, content-addressed (`source.<sha12>.glb`): `model.json` names the one in use,
 * so writing the bytes and committing them are separate steps and only the `model.json` CAS can
 * lose a race. A presigned upload never names this key (it lands in {@link modelUploadKey}).
 */
export function modelSourceKey(client: string, project: string, id: string, file: string): string {
	return `${SUB.models(client, project)}/${id}/${file}`;
}

/** Where a presigned model upload lands before it is registered. Register deletes it; an upload
 *  never registered stays until a sweep exists (`docs/status/3d.md` open items). */
export function modelUploadKey(
	client: string,
	project: string,
	id: string,
	upload: string,
): string {
	return `${SUB.models(client, project)}/${id}/uploads/${upload}.glb`;
}

/**
 * What the Invisible Model Viewer's last derive of one model came to, tier by tier
 * (`modelViewer.ts` `ModelDerivedIndex`): numbers only, no tier file. Not `<id>/derived/`: that
 * folder is the export's derived-tier cache.
 */
export function modelViewerTiersKey(client: string, project: string, id: string): string {
	return `${SUB.models(client, project)}/${id}/viewer-tiers.json`;
}

/** The derived-texture cache: one encoded texture per key (`modelOptimize.ts` `ModelTextureCache`). */
export function modelTextureCacheKey(client: string, project: string, key: string): string {
	return `${SUB.models(client, project)}/_cache/${key}`;
}

/** A project's published-snapshot pointer: `<client>/<project>/published/pointer.json`. */
export function publishedPointerKey(client: string, project: string): string {
	return `${SUB.published(client, project)}/pointer.json`;
}

/** The engine reference Storybook (apps/lines), outside any single project. */
export const SHARED_ENGINE_STORYBOOK_PREFIX = '_shared/storybook/engine';

/** Cross-project shared rigs, outside any single project: `_shared/spines/<bundle>`. */
export const sharedRigBundlePrefix = (bundle: string) => `_shared/spines/${bundle}`;

/**
 * Cross-project shared SHEETS, outside any single project: `_shared/sheets/<folder>`.
 *
 * The library any project can bind art from without owning it — seeded with the engine's own
 * symbol set, so a new project has something to draw before it has commissioned anything.
 *
 * It needs no resolver of its own, and that is worth stating because it looks like it should: a
 * sheet is addressed by the FULL R2 key of its manifest (`isManifestAssetKey` = contains `/`,
 * ends `.json`), and every consumer — `loadRegionSet`, `resolvePageKey`, the editor-art export —
 * reads that key verbatim and looks for the page image in the manifest's OWN directory first. So
 * a shared sheet travels the export → deploy → bake → pull chain exactly like a project one.
 */
export const sharedSheetsPrefix = (folder: string) => `_shared/sheets/${folder}`;

/** Cross-project shared fonts, outside any single project: `_shared/fonts/<folder>`. */
export const sharedFontsPrefix = (folder: string) => `_shared/fonts/${folder}`;

/** Per-project font catalog manifest: `<client>/<project>/fonts/fonts.json`. */
export function fontCatalogKey(client: string, project: string): string {
	return `${SUB.fonts(client, project)}/fonts.json`;
}

/** Per-project font bundle prefix, e.g. `borut/bookofborut/fonts/goldFont`. */
export function fontBundlePath(client: string, project: string, folder: string): string {
	assertBundle(folder);
	return `${SUB.fonts(client, project)}/${folder}`;
}

/** Cross-project fallback for shared font folders: `_shared/fonts/<folder>`. */
export function fontBundleSharedPath(folder: string): string {
	assertBundle(folder);
	return sharedFontsPrefix(folder);
}

/**
 * Editor game-type templates are GLOBAL (per game type, not per project), so they
 * live under the shared `_shared/editor-templates/<gameType>.json` prefix (§7.5).
 * This is the R2 override that takes precedence over the built-in code fallback.
 */
export function editorTemplateKey(gameType: string): string {
	return `_shared/editor-templates/${r2Slug(gameType)}.json`;
}

/**
 * A custom game KIND authored in the editor (§21) is GLOBAL/shared, like a game
 * template — its engine-skeleton `LayoutDoc` lives at
 * `_shared/editor-kinds/<id>.json`. This is the source the "New game from kind"
 * picker reads alongside the built-in kinds. The id runs through `r2Slug` to match
 * the launcher/Python normalization everywhere else.
 */
export function editorKindKey(id: string): string {
	return `_shared/editor-kinds/${r2Slug(id)}.json`;
}

/** Prefix for listing the shared custom-kind library (§21). */
export const sharedKindsPrefix = '_shared/editor-kinds/';

/**
 * Editor components (the prefab tier — §8.3) come in two scopes, symmetric with
 * scenes/templates:
 *
 * - SHARED: `_shared/editor-components/<id>.json` — reusable across all
 *   clients/projects/game types (like `editorTemplateKey`'s `_shared/` home).
 * - PROJECT: `editor/<projectKey>/components/<id>.json` — project-local; shadows
 *   a shared component of the same id.
 *
 * The id + projectKey are run through `r2Slug` so the key matches the
 * launcher/Python normalization everywhere else (fixes the historic
 * hyphen/underscore mismatch).
 */
export function editorComponentKey(id: string): string {
	return `_shared/editor-components/${r2Slug(id)}.json`;
}

export function projectComponentKey(projectKey: string, id: string): string {
	return `editor/${r2Slug(projectKey)}/components/${r2Slug(id)}.json`;
}

/**
 * Versioned-history key for a component (§8.9 v2 multi-version store). Each save
 * writes the def to BOTH `<id>.json` (the "latest" pointer that pre-v2 single-doc
 * readers — `loadComponent` without a version, `listComponents` — keep loading
 * byte-identically) AND `<id>.v<N>.json` (this immutable historical snapshot). A
 * pinned instance resolves the EXACT def it was authored against by reading its
 * `.v<N>.json`. The `v<N>` suffix sits BEFORE `.json` so the listing globs that
 * match `*.json` still see them; they are filtered out of the latest-pointer
 * listing by the `.v<N>.json` shape (see `componentStorage.ts`).
 */
export function editorComponentVersionKey(id: string, version: number): string {
	return `_shared/editor-components/${r2Slug(id)}.v${version}.json`;
}

export function projectComponentVersionKey(
	projectKey: string,
	id: string,
	version: number,
): string {
	return `editor/${r2Slug(projectKey)}/components/${r2Slug(id)}.v${version}.json`;
}

/** Prefix for listing a project's components (delimited or recursive). */
export function projectComponentsPrefix(projectKey: string): string {
	return `editor/${r2Slug(projectKey)}/components/`;
}

/**
 * Per-project component-DEFAULTS sidecar (§13.3): author-set param defaults for a
 * component within a project, stored as `{ params: Record<string, unknown> }`.
 * Lives at `editor/<projectKey>/component-defaults/<id>.json` — a thin sidecar so a
 * shared def can carry per-project defaults without forking the def. The id +
 * projectKey run through `r2Slug` to match the launcher/Python normalization.
 */
export function projectComponentDefaultsKey(projectKey: string, id: string): string {
	return `editor/${r2Slug(projectKey)}/component-defaults/${r2Slug(id)}.json`;
}

/** Prefix for listing a project's component-defaults sidecars. */
export function projectComponentDefaultsPrefix(projectKey: string): string {
	return `editor/${r2Slug(projectKey)}/component-defaults/`;
}

/** Prefix for listing the shared component library. */
export const sharedComponentsPrefix = '_shared/editor-components/';

/**
 * Cross-project animation library (Rigger §5.6). A saved animation is GLOBAL —
 * project-agnostic — so authors can reuse a clip on any rig in any client/project.
 * It lives under `_shared/animations/`, alongside the other `_shared/` libraries.
 * The per-animation file is `_shared/animations/<id>.json`; the lightweight catalog
 * is `_shared/animations/index.json`. The id runs through `r2Slug` to match the
 * launcher/Python normalization everywhere else.
 * See `docs/design/invisible-rigger.md`.
 */
export const sharedAnimationsPrefix = '_shared/animations';
export const sharedAnimationsIndexKey = '_shared/animations/index.json';
export function sharedAnimationKey(id: string): string {
	return `${sharedAnimationsPrefix}/${r2Slug(id)}.json`;
}

/**
 * Cross-project RIG library (Rigger §5.8). A saved rig is the WHOLE skeleton doc —
 * bones + slots + skins + constraints + animations — so an author can reuse a rig
 * (and its animations) on any other object: apply it at creation of a new rig, or
 * import it into an already-open rig (namespaced merge). Like the animation library
 * it is GLOBAL/project-agnostic and lives under `_shared/rigs/`. The per-rig file is
 * `_shared/rigs/<id>.json`; the lightweight catalog is `_shared/rigs/index.json`. The
 * id runs through `r2Slug` to match the launcher/Python normalization everywhere else.
 * See `docs/design/invisible-rigger.md`.
 */
export const sharedRigsPrefix = '_shared/rigs';
export const sharedRigsIndexKey = '_shared/rigs/index.json';
export function sharedRigKey(id: string): string {
	return `${sharedRigsPrefix}/${r2Slug(id)}.json`;
}

export function localizationDocKey(client: string, project: string): string {
	return `${SUB.localization(client, project)}/strings.json`;
}

export function editorDocKey(client: string, project: string): string {
	return `${SUB.editor(client, project)}/scenes.json`;
}

/**
 * Which whole-doc blob a set of rolling backups belongs to (`docBackups.ts`). Every one of these
 * docs is PUT whole — most of them by an autosave — so without the backups a bad edit, a bad
 * reference/scaffold load, an accepted "overwrite theirs" or a restore of the wrong thing is
 * UNRECOVERABLE (the Scene Editor's documented fallback was scavenging a `/api/editor/runtime`
 * dump and un-rewriting its rig keys).
 */
export type DocBackupStem =
	| 'scenes'
	| 'flow-v2'
	| 'symbols'
	| 'config'
	| 'component-defaults'
	| 'component'
	| 'clip'
	| 'cinematic'
	| 'shader'
	| 'fx'
	| 'strings'
	| 'win-text'
	| 'poses'
	| 'board';

/**
 * One doc's backup layout. Always built here from the caller's OWN `(client, project)` — never
 * from anything a request carries — so a restore can only ever read inside that project.
 */
export interface DocBackupTarget {
	/** The live doc, which each backup is a server-side copy of. */
	docKey: string;
	/** The doc's backup folder, with a trailing slash. */
	prefix: string;
	/** Leads every backup id, so an id minted for one doc never validates against another. */
	stem: DocBackupStem;
}

/**
 * Scene Editor `scenes.json` → `<client>/<project>/editor/backups/scenes-*.json`. This layout
 * predates the other targets and is kept byte-for-byte, so every backup taken before the helper
 * was generalised stays listable and restorable.
 *
 * Each target has its OWN sub-prefix rather than sitting beside its doc, so a folder like
 * `editor/` keeps holding exactly its authored docs (`scenes.json`, `flow.json`, `flow-v2.json`)
 * and a listing that expects them can never trip over backup objects — and each doc's retention
 * counts only its own copies.
 */
export function editorDocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: editorDocKey(client, project),
		prefix: `${SUB.editor(client, project)}/backups/`,
		stem: 'scenes',
	};
}

/** Flow v2 `flow-v2.json` → `<client>/<project>/editor/flow-v2-backups/flow-v2-*.json`. */
export function flowV2DocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: flowV2DocKey(client, project),
		prefix: `${SUB.editor(client, project)}/flow-v2-backups/`,
		stem: 'flow-v2',
	};
}

/** Symbols `symbols.json` → `<client>/<project>/symbols/backups/symbols-*.json`. */
export function symbolsDocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: symbolsDocKey(client, project),
		prefix: `${SUB.symbols(client, project)}/backups/`,
		stem: 'symbols',
	};
}

/** Game Config `config.json` → `<client>/<project>/config/backups/config-*.json`. */
export function gameConfigDocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: gameConfigDocKey(client, project),
		prefix: `${SUB.config(client, project)}/backups/`,
		stem: 'config',
	};
}

/**
 * Localization `strings.json` → `<client>/<project>/localization/backups/strings-*.json`. Nothing
 * lists `localization/`: the doc is read by its key, so the sub-folder is invisible to every reader.
 */
export function localizationDocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: localizationDocKey(client, project),
		prefix: `${SUB.localization(client, project)}/backups/`,
		stem: 'strings',
	};
}

/** `<client>/<project>/poser/poses.json` — the project's saved poses, its body and picture settings. */
export function poseLibraryKey(client: string, project: string): string {
	return `${SUB.poser(client, project)}/poses.json`;
}

/** Poser `poses.json` → `<client>/<project>/poser/backups/poses-*.json`. */
export function poseLibraryBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: poseLibraryKey(client, project),
		prefix: `${SUB.poser(client, project)}/backups/`,
		stem: 'poses',
	};
}

/** `<client>/<project>/board/board.json` — the project's concept board. */
export function boardDocKey(client: string, project: string): string {
	return `${SUB.board(client, project)}/board.json`;
}

/** Concept Board `board.json` → `<client>/<project>/board/backups/board-*.json`. */
export function boardBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: boardDocKey(client, project),
		prefix: `${SUB.board(client, project)}/backups/`,
		stem: 'board',
	};
}

/** Win Text `win-text.json` → `<client>/<project>/win-text/backups/win-text-*.json`. */
export function winTextDocBackupTarget(client: string, project: string): DocBackupTarget {
	return {
		docKey: winTextDocKey(client, project),
		prefix: `${SUB.winText(client, project)}/backups/`,
		stem: 'win-text',
	};
}

/**
 * A project's FX effect backups: `<client>/<project>/fx-backups/`, a SIBLING of the loose
 * `<id>.fx.json` files and of `fx-bakes/`. `listEffects` lists the project root with a delimiter,
 * so a sub-folder never surfaces as an effect.
 */
export function fxBackupsPrefix(client: string, project: string): string {
	return `${projectPrefix(client, project)}/fx-backups/`;
}

/**
 * One effect → `…/fx-backups/<id>/fx-*.json`: each effect keeps its own newest 20. Only the
 * EffectDoc is preserved — the `.fx.meta.json` sidecar is view state (camera, selection) — and the
 * id is slugged like the effect's own key, so the backups follow the doc they preserve.
 */
export function fxDocBackupTarget(client: string, project: string, id: string): DocBackupTarget {
	return {
		docKey: fxDocKey(client, project, id),
		prefix: `${fxBackupsPrefix(client, project)}${r2Slug(id)}/`,
		stem: 'fx',
	};
}

/**
 * A project's component-defaults backups — `editor/<project>/component-defaults-backups/`. A
 * SIBLING of `component-defaults/`, never inside it: `listComponentDefaults` reads every key under
 * that prefix as a sidecar, so a backup there would surface as a phantom component's defaults.
 */
export function componentDefaultsBackupsPrefix(projectKey: string): string {
	return `editor/${r2Slug(projectKey)}/component-defaults-backups/`;
}

/**
 * One component's defaults sidecar → `…/component-defaults-backups/<id>/component-defaults-*.json`.
 * One folder per component, so each keeps its own newest 20. The id is slugged exactly like the
 * sidecar's own key, so the backups follow the doc they preserve.
 */
export function componentDefaultsBackupTarget(projectKey: string, id: string): DocBackupTarget {
	return {
		docKey: projectComponentDefaultsKey(projectKey, id),
		prefix: `${componentDefaultsBackupsPrefix(projectKey)}${r2Slug(id)}/`,
		stem: 'component-defaults',
	};
}

/**
 * A project's deleted-component backups — `editor/<project>/component-backups/`. A SIBLING of
 * `components/`, never inside it: every listing of that prefix reads a `.json` key as a component.
 */
export function projectComponentBackupsPrefix(projectKey: string): string {
	return `editor/${r2Slug(projectKey)}/component-backups/`;
}

/**
 * One component's latest pointer → `…/component-backups/<id>/component-*.json`, for the project's
 * own def, or `_shared/editor-component-backups/<id>/` for the shared library's when `projectKey`
 * is absent. Written by a delete only (`deleteComponent`), which also moves the def's
 * `<id>.v<N>.json` snapshots into `<backup id>/v<N>.json` beside the backup.
 */
export function componentDocBackupTarget(id: string, projectKey?: string): DocBackupTarget {
	return {
		docKey: projectKey ? projectComponentKey(projectKey, id) : editorComponentKey(id),
		prefix: projectKey
			? `${projectComponentBackupsPrefix(projectKey)}${r2Slug(id)}/`
			: `_shared/editor-component-backups/${r2Slug(id)}/`,
		stem: 'component',
	};
}

/**
 * A project's deleted-clip backups: `<client>/<project>/clip-backups/`, a SIBLING of `clips/`,
 * which `listClips` reads every `.clip.json` of.
 */
export function clipBackupsPrefix(client: string, project: string): string {
	return `${projectPrefix(client, project)}/clip-backups/`;
}

/** One Flipbook clip → `…/clip-backups/<id>/clip-*.json`, written by a delete (`deleteClip`). */
export function clipDocBackupTarget(client: string, project: string, id: string): DocBackupTarget {
	return {
		docKey: clipDocKey(client, project, id),
		prefix: `${clipBackupsPrefix(client, project)}${r2Slug(id)}/`,
		stem: 'clip',
	};
}

/**
 * A project's deleted-cinematic backups: `<client>/<project>/cinematic-backups/`, a SIBLING of
 * `cinematics/`, which `listCinematics` reads every `.json` of.
 */
export function cinematicBackupsPrefix(client: string, project: string): string {
	return `${projectPrefix(client, project)}/cinematic-backups/`;
}

/**
 * The file stem of one backup: `<stem>-<stamp>-<tag>`, where `<stamp>` is a compact UTC ISO
 * instant (`YYYYMMDDTHHMMSSmmmZ`) and `<tag>` is the first 8 hex chars of the ETag of the bytes
 * being preserved (`noetag` when R2 returned none).
 *
 * **This shape is the whole point, and it is deliberately NOT a version counter.** The
 * component library's `<id>.v<N>.json` snapshots carry a landmine recorded in
 * `docs/design/multi-user-concurrency.md`: because `N` is RECOMPUTED from the stored state on
 * every save, an orphan snapshot at `N+1` (left behind by a lost CAS on the latest pointer) is
 * re-derived by every later save, which then collides with it and 409s FOREVER, unforceably.
 *
 * A stamp+ETag key has no such mode, for two independent reasons:
 *  1. Nothing ever RECOMPUTES this key. It is derived from the clock and from the ETag of the
 *     object being copied — never from a scan of what backups already exist — so a later save
 *     cannot land on an earlier save's key by re-deriving it.
 *  2. Where it CAN repeat (the same prior ETag copied twice inside the same millisecond) the
 *     two copies are byte-identical by construction, so the second write is an idempotent
 *     no-op rather than a collision. Backup writes carry NO precondition, so a repeat cannot
 *     fail either.
 *
 * The stamp leads the tag so a plain lexicographic sort of the listing IS chronological order —
 * retention and the history UI need no per-object HEAD for `LastModified`.
 */
export function docBackupId(stem: DocBackupStem, at: Date, etag: string | null): string {
	const stamp = at.toISOString().replace(/[-:.]/g, '');
	const hex = (etag ?? '').replace(/[^0-9a-fA-F]/g, '').toLowerCase();
	return `${stem}-${stamp}-${hex ? hex.slice(0, 8).padEnd(8, '0') : 'noetag'}`;
}

/**
 * The one shape a backup id of `stem` may have. Ids arrive from the browser on RESTORE, so this
 * is a path-injection gate as much as a parser: the id is validated here, anchored at both ends
 * and pinned to THIS doc's stem, and the R2 key is then REBUILT from the caller's own target — a
 * client-supplied key is never trusted. (The stems are fixed literals of `[a-z0-9-]`, so they
 * are safe to splice into the pattern.)
 */
function docBackupIdPattern(stem: DocBackupStem): RegExp {
	return new RegExp(`^${stem}-(\\d{8}T\\d{9}Z)-(?:[0-9a-f]{8}|noetag)$`);
}

/** Whether `id` is a well-formed backup id for `stem`'s doc. */
export function isDocBackupId(stem: DocBackupStem, id: string): boolean {
	return docBackupIdPattern(stem).test(id);
}

/** Full R2 key for a backup id under its target's backup folder. */
export function docBackupKey(target: DocBackupTarget, id: string): string {
	return `${target.prefix}${id}.json`;
}

/**
 * Recover the instant encoded in a backup id as an ISO string, or `null` when the id is not a
 * backup id of `stem`. Reads the KEY rather than the object's `LastModified` so a listing alone is
 * enough — and so a server-side copy (which stamps its own mtime) can never misreport when the
 * bytes it preserved were actually authored.
 */
export function docBackupSavedAt(stem: DocBackupStem, id: string): string | null {
	const m = docBackupIdPattern(stem).exec(id);
	if (!m) return null;
	const s = m[1];
	const time = `${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}.${s.slice(15, 18)}`;
	return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${time}Z`;
}

/**
 * `<client>/<project>/win-text/win-text.json` — the Invisible Win Text doc: the
 * TEMPLATES the game says about a win (win-line message, amount format, win-level
 * tiers, toast). Pure config, no assets, so it travels verbatim like
 * `symbols.winLine` and needs no `deploy/` export step. Same client/project
 * slug-underscore convention as `editorDocKey`.
 * See `docs/design/invisible-win-text.md`.
 */
export function winTextDocKey(client: string, project: string): string {
	return `${SUB.winText(client, project)}/win-text.json`;
}

/**
 * `<client>/<project>/editor/art-bounds.json` — the per-REGION declared boxes: the sprite twin of
 * a rig's `skeleton.{x,y,width,height}` and of a flipbook clip's `bounds`.
 *
 * Lives beside the layout doc rather than in the sheet MANIFEST on purpose. A manifest is written
 * by the packers (Sheet Maker / Atlas Maker), so a box stored there is one re-pack away from being
 * lost — and altering a region's trim in the manifest re-bases the coordinate space every frozen
 * `.irig` mesh was authored against (`editorRegions.ts`'s RawRegion landmine). Kept separate, a box
 * is authored data that survives re-packing and cannot move a rig.
 *
 * It never ships as its own asset class: `editorArtExport` folds each box into the `sourceSize` /
 * `spriteSourceSize` of the TexturePacker JSON it already writes, which is where PIXI reads a
 * declared box from anyway. So there is nothing to strand in R2 (rule 8) and no runtime change.
 * See `docs/design/invisible-flipbook.md` §"Bounds".
 */
export function artBoundsDocKey(client: string, project: string): string {
	return `${SUB.editor(client, project)}/art-bounds.json`;
}

/**
 * `<client>/<project>/editor/art-slices.json` — the per-REGION 9-slice insets. Beside the art
 * bounds for the same reason (a re-pack must not lose them), and shipped the same way: folded into
 * the TexturePacker JSON as each frame's `borders`. See `$lib/artSlices.ts`.
 */
export function artSlicesDocKey(client: string, project: string): string {
	return `${SUB.editor(client, project)}/art-slices.json`;
}

/**
 * `<client>/<project>/sounds/sounds.json` — the Invisible Sound library doc: which sounds the
 * project owns, their provenance, and whether they are approved to ship.
 * See `docs/design/invisible-sound.md` §4.
 */
export function soundsDocKey(client: string, project: string): string {
	return `${SUB.sounds(client, project)}/sounds.json`;
}

/**
 * `<client>/<project>/sounds/files/<file>` — one uploaded audio file.
 *
 * UNLIKE the docs above, this tool ships real assets, so these travel the full rule-8 chain into
 * `deploy/sounds/` at S4. The filename is validated by `isValidSoundFile` (bare, no directory part,
 * known audio extension) before it can reach the doc, so the caller cannot address an object
 * outside the project's own subtree; this asserts it again rather than trusting that, because a
 * path builder that only works when its input was already checked is a path builder that will
 * eventually be called with an unchecked one.
 */
export function soundFileKey(client: string, project: string, file: string): string {
	if (!isValidSoundFile(file)) throw new Error(`Invalid sound filename: ${file}`);
	return `${SUB.sounds(client, project)}/files/${file}`;
}

/**
 * `<client>/<project>/config/config.json` — the Invisible Game Config doc: the project's
 * GAME MATH CONTRACT (symbol dictionary + paytable, paylines, grid, bet modes, identity/RTP,
 * the cosmetic reel strips). It replaces the ONE `apps/lines/src/game/config.ts` compiled into
 * the shared `_runtime/lines` bundle, which every online project currently shares.
 *
 * Its OWN `config/` subfolder rather than sharing `editor/`: this is the math contract, not a
 * layout, and the Scene Editor's `scenes.json` neighbours would imply otherwise. Pure config, no
 * assets, so like `winTextDocKey` it travels verbatim and needs no `deploy/` export step. Same
 * client/project slug-underscore convention as `editorDocKey`.
 * See `docs/design/invisible-game-config.md`.
 */
export function gameConfigDocKey(client: string, project: string): string {
	return `${SUB.config(client, project)}/config.json`;
}

/**
 * Invisible FX effect storage (design doc `invisible-fx.md` §4 / §6 / §8). Unlike Flow's
 * single per-project `flow.json`, an FX project holds MANY named effects, so each is its
 * own file keyed by a slugged id:
 *
 *  - `<client>/<project>/<id>.fx.json`      — the PURE `EffectDoc` (nested `EmitterConfigV3`
 *    verbatim); the artifact the deploy→bake→pull→register chain ships.
 *  - `<client>/<project>/<id>.fx.meta.json` — the editor-only sidecar (camera/pan-zoom,
 *    last-selected layer); NEVER inside the EffectDoc (out-of-band discipline, §4).
 *
 * The id runs through `r2Slug` (same launcher/Python normalization everywhere), so the file
 * stem is path-safe and matches the runtime `loadedAssets`-key stability rule (§9). Listing
 * the project root for `*.fx.json` (not `*.fx.meta.json`) enumerates the openable effects.
 */
export function fxDocKey(client: string, project: string, id: string): string {
	return `${projectPrefix(client, project)}/${r2Slug(id)}.fx.json`;
}

export function fxMetaKey(client: string, project: string, id: string): string {
	return `${projectPrefix(client, project)}/${r2Slug(id)}.fx.meta.json`;
}

/**
 * A baked effect's sheets (`invisible-fx.md` §"Baked effects"): `<client>/<project>/fx-bakes/<id>/`.
 * One folder per effect, so Save can prune every bake but the current one and Delete drops them all.
 * The hash in the stem keeps a re-bake from matching the previous bake's deployed page.
 */
export function fxBakePrefix(client: string, project: string, id: string): string {
	return `${projectPrefix(client, project)}/fx-bakes/${r2Slug(id)}/`;
}

/** The two objects of one bake: its TexturePacker JSON (the `assetKey`) and its page. */
export function fxBakeKeys(
	client: string,
	project: string,
	id: string,
	hash: string,
): { json: string; png: string; image: string } {
	const stem = `fxbake_${r2Slug(id)}_${hash}`;
	const prefix = fxBakePrefix(client, project, id);
	return { json: `${prefix}${stem}.json`, png: `${prefix}${stem}.png`, image: `${stem}.png` };
}

/** The `<id>.fx.json` suffix that marks an EffectDoc (excludes the `.fx.meta.json` sidecar). */
export const FX_DOC_SUFFIX = '.fx.json';
/** The `<id>.fx.meta.json` suffix that marks the editor-only sidecar. */
export const FX_META_SUFFIX = '.fx.meta.json';

/**
 * Invisible Shader Graph docs (`docs/design/invisible-shader-graph.md` §8 step 4), one file per
 * graph: a project's at `<client>/<project>/shaders/<id>.json`, the studio-shared library's at
 * `_shared/shaders/<id>.json`. A graph plays as the Element FX kind `custom:<id>`, whose id must
 * start with a letter or digit, so {@link shaderSlug} is `r2Slug` without leading underscores.
 */
export const SHARED_SHADERS_PREFIX = '_shared/shaders';

export function shaderSlug(id: string): string {
	return r2Slug(id).replace(/^_+/, '') || 'shader';
}

export function shaderDocKey(client: string, project: string, id: string): string {
	return `${SUB.shaders(client, project)}/${shaderSlug(id)}.json`;
}

export function sharedShaderDocKey(id: string): string {
	return `${SHARED_SHADERS_PREFIX}/${shaderSlug(id)}.json`;
}

/**
 * A project's shader graph backups: `<client>/<project>/shader-backups/`, a SIBLING of `shaders/`
 * so a listing of the graphs never meets a backup and a setup duplicate (which copies `shaders/`)
 * never carries one.
 */
export function shaderBackupsPrefix(client: string, project: string): string {
	return `${projectPrefix(client, project)}/shader-backups/`;
}

/** One graph → `…/shader-backups/<id>/shader-*.json`: each graph keeps its own newest 20. */
export function shaderDocBackupTarget(
	client: string,
	project: string,
	id: string,
): DocBackupTarget {
	return {
		docKey: shaderDocKey(client, project, id),
		prefix: `${shaderBackupsPrefix(client, project)}${shaderSlug(id)}/`,
		stem: 'shader',
	};
}

/**
 * A studio-shared graph's backups: `_shared/shader-backups/<id>/`, a sibling of
 * `_shared/shaders/` for the same reason, so a publish over it or a removal can be undone.
 */
export function sharedShaderDocBackupTarget(id: string): DocBackupTarget {
	return {
		docKey: sharedShaderDocKey(id),
		prefix: `_shared/shader-backups/${shaderSlug(id)}/`,
		stem: 'shader',
	};
}

/**
 * Per-CLIP Invisible Flipbook document — `<client>/<project>/clips/<id>.clip.json` (design doc
 * `invisible-flipbook.md`). One file per clip, mirroring `fxDocKey`'s multi-doc layout rather
 * than the single-doc `flowV2DocKey` shape: clips are independently authored, so a per-clip file
 * gives each its own compare-and-swap guard and two authors editing DIFFERENT clips never
 * collide. (The design doc's "one doc per project" line predates this; `FlipbookDoc` is the
 * ASSEMBLED collection the bake emits and `registerFlipbooks` consumes, not the storage unit.)
 *
 * Their own `clips/` subfolder rather than the project root — unlike effects, which sit loose —
 * so listing is a cheap prefix scan and the FTP browser shows them grouped.
 */
export function clipDocKey(client: string, project: string, id: string): string {
	return `${projectPrefix(client, project)}/clips/${r2Slug(id)}.clip.json`;
}

/** Prefix holding a project's clip docs — the listing root for the clip picker. */
export function clipsPrefix(client: string, project: string): string {
	return `${projectPrefix(client, project)}/clips`;
}

/** The `<id>.clip.json` suffix that marks a FlipbookClip doc. */
export const CLIP_DOC_SUFFIX = '.clip.json';

/**
 * Per-project Invisible Flow **v2** document — `<client>/<project>/editor/flow-v2.json`.
 * A DISTINCT sibling of v1's `flow.json` (they never share a file): v2 is the node-graph
 * event flow (`engine-flow-v2`'s `FlowDoc`, `version: 2`), authored on the `/flow-v2` dev
 * canvas. Same client/project slug-underscore convention as `editorDocKey`.
 */
export function flowV2DocKey(client: string, project: string): string {
	return `${SUB.editor(client, project)}/flow-v2.json`;
}

/**
 * The Invisible Flow **v2** shared FUNCTION LIBRARY — GLOBAL, not project-scoped. Functions
 * authored via "Collapse to Function" on any project's `/flow-v2` canvas are reusable across
 * every client/project, so the library lives under the shared `_shared/` prefix (like the
 * Rigger's `_shared/rigs` / `_shared/animations` libraries), NOT inside a project tree. This
 * is a CONSTANT key: there is no user-supplied path component, so the save endpoint has no
 * path-injection surface — auth only gates that the caller may use Flow at all.
 */
export const FLOW_V2_LIBRARY_KEY = '_shared/flow-v2/functions.json';

/**
 * Per-project Invisible Symbols State Machine doc:
 * `<client>/<project>/symbols/symbols.json` — the authored symbol→state→asset
 * binding map (sparse overrides over the coded `SYMBOL_INFO_MAP`). Same
 * client/project slug-underscore convention as `editorDocKey`.
 * See `docs/design/invisible-symbols-state-machine.md`.
 */
export function symbolsDocKey(client: string, project: string): string {
	return `${SUB.symbols(client, project)}/symbols.json`;
}

/**
 * Per-project published symbol DEFAULTS:
 * `<client>/<project>/symbols/defaults.json` — the game's coded `SYMBOL_INFO_MAP`
 * published to R2 at build time so the tool grid is driven by each project's own
 * symbol set instead of the committed `lines.json` fallback. Sibling of the
 * authored `symbolsDocKey` overrides file; same client/project slug-underscore
 * convention. DENSE (every state present), unlike the sparse overrides doc.
 * See `docs/design/invisible-symbols-state-machine.md`.
 */
export function symbolDefaultsKey(client: string, project: string): string {
	return `${SUB.symbols(client, project)}/defaults.json`;
}

export function atlasConfigKey(client: string, project: string): string {
	return `${projectPrefix(client, project)}/atlas_config.json`;
}

export function atlasManifestsPrefix(client: string, project: string): string {
	return SUB.manifests(client, project);
}

export function sheetConfigKey(client: string, project: string): string {
	return `${projectPrefix(client, project)}/sheet_config.json`;
}

/** Bundles can be nested folders (e.g. `loader/sub`); reject parent escapes only.
 * Rig folder names are legitimately camelCase (`foregroundAnimation`, `fsIntro`),
 * so allow upper + lower case — the safety is the no-`..`/no-`/` checks, not case.
 * The segment rule itself lives with `parseRigBundleKey`, which reads these paths
 * back, so the writer and the reader cannot drift apart. */
function assertBundle(value: string): void {
	if (!value || value.includes('..') || value.startsWith('/') || value.endsWith('/')) {
		throw new Error(`Invalid rig bundle: ${JSON.stringify(value)}`);
	}
	for (const seg of value.split('/')) {
		if (!BUNDLE_SEGMENT_RE.test(seg)) {
			throw new Error(`Invalid rig bundle segment: ${JSON.stringify(seg)}`);
		}
	}
}

/** Per-project rig bundle prefix, e.g. `borut/bookofborut/spines/loader`. */
export function rigBundlePath(client: string, project: string, bundle: string): string {
	assertBundle(bundle);
	return `${SUB.spines(client, project)}/${bundle}`;
}

/** Cross-project fallback for shared bundles: `_shared/spines/<bundle>`. */
export function rigBundleSharedPath(bundle: string): string {
	assertBundle(bundle);
	return sharedRigBundlePrefix(bundle);
}
