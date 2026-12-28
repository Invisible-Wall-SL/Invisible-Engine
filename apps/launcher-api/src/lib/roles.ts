import type { GameFamily } from 'constants-shared/gameKinds';

export type Role =
	| 'admin'
	| 'developer'
	| 'artist'
	| 'animator'
	| 'pipelineTester'
	| 'localizationReviewer'
	| 'audio';

export const ROLES: Role[] = [
	'admin',
	'developer',
	'artist',
	'animator',
	'pipelineTester',
	'localizationReviewer',
	'audio',
];

/**
 * Human labels for the role ids. Role ids are camelCase like tool ids, so the
 * UI must never print them raw (a `text-transform: capitalize` renders
 * `pipelineTester` as "PipelineTester"). Every surface that shows a role goes
 * through `roleLabel`.
 */
export const ROLE_LABELS: Record<Role, string> = {
	admin: 'Admin',
	developer: 'Developer',
	artist: 'Artist',
	animator: 'Animator',
	pipelineTester: 'Pipeline Tester',
	localizationReviewer: 'Localization Reviewer',
	audio: 'Music / SFX',
};

export function roleLabel(role: string): string {
	return ROLE_LABELS[role as Role] ?? role;
}

export type ToolKind = 'online' | 'local';

export interface ToolDef {
	id: string;
	name: string;
	/** Short label for the cross-tool switcher bar. Defaults to `name` minus the
	 *  "Invisible " prefix; set explicitly when the full name is too long for the bar. */
	barName?: string;
	description: string;
	kind: ToolKind;
	/** Online tools: the private-area URL the launcher opens with the session token. */
	url?: string;
	/**
	 * The `url` REDIRECTS to another document that boots its own CRT splash (the static
	 * `view.html` twin, or a Python tool's `splash_html`). SvelteKit finishes such a
	 * redirect with a full page load, so the launcher must NOT play `<BootSplash>` for
	 * the hop — the screen would run twice, ours and then theirs from the top.
	 * See docs/ui-inventory.md §12.
	 */
	handsOff?: true;
	/** Inline, stroke-based SVG (currentColor) shown on the tool card + onboarding. */
	icon?: string;
	/** Recently added: the Admin › Roles row carries a "new" tag, so an admin knows to grant it. */
	isNew?: true;
	/** Local tools: metadata the launcher uses to download + install on the machine. */
	install?: {
		/** Identifier the launcher knows how to fetch/install (resolved against the shared repo). */
		package: string;
		version?: string;
		/** Public download/installer URL. */
		download: string;
		/** Short, human-readable install steps shown in onboarding. */
		steps: string[];
	};
}

/**
 * Per-tool icons: minimal, stroke-based SVG using `currentColor` so they inherit
 * the card's accent. ~22px, single colour, no fills. Keyed by tool id so the home
 * grid and `/onboarding` render the same mark.
 */
const I = (body: string): string =>
	`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ` +
	`stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const TOOL_ICONS: Record<string, string> = {
	// square grid
	atlasTool: I(
		'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>' +
			'<rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
	),
	// jointed armature segment
	spineViewer: I(
		'<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/>' +
			'<line x1="7.6" y1="16.4" x2="16.4" y2="7.6"/><circle cx="12" cy="12" r="1.3"/>',
	),
	// armature with an edit-handle (rigging)
	rigger: I(
		'<circle cx="5" cy="19" r="1.8"/><line x1="6.3" y1="17.7" x2="11.5" y2="12.5"/>' +
			'<circle cx="13" cy="11" r="1.8"/><line x1="14.3" y1="9.7" x2="17" y2="7"/>' +
			'<rect x="16" y="4" width="3.5" height="3.5" rx="0.6"/>',
	),
	// a cube in perspective (a 3D model)
	models: I(
		'<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5"/>' +
			'<path d="M12 12v9"/>',
	),
	// a posing dummy: head, raised arm, striding legs
	poser: I(
		'<circle cx="12" cy="4.5" r="2"/><path d="M12 6.5v7"/><path d="M5 6l3.5 3.5H15l4 3"/>' +
			'<path d="M12 13.5l-4 3v4.5"/><path d="M12 13.5l4 3.5 3 2"/>',
	),
	// a board with pinned pictures and notes
	board: I(
		'<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="7" width="5" height="6" rx="0.6"/>' +
			'<rect x="13" y="7" width="5" height="3.5" rx="0.6"/><line x1="13" y1="14" x2="18" y2="14"/>' +
			'<line x1="6" y1="16.5" x2="11" y2="16.5"/>',
	),
	// rocket / launch glyph
	invisibleLauncher: I('<path d="M12 3l4 6h-3v7h-2v-7H8z"/><line x1="7" y1="20" x2="17" y2="20"/>'),
	// packed rectangles
	sheetMaker: I(
		'<rect x="3" y="3" width="9" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/>' +
			'<rect x="14" y="10" width="7" height="4" rx="1"/><rect x="3" y="14" width="13" height="7" rx="1"/>',
	),
	// globe
	localization: I(
		'<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/>' +
			'<path d="M12 3c2.6 2.6 2.6 15.4 0 18"/><path d="M12 3c-2.6 2.6-2.6 15.4 0 18"/>',
	),
	// overlapping shapes (place/arrange)
	editor: I(
		'<rect x="4" y="4" width="11" height="11" rx="1"/><rect x="9" y="9" width="11" height="11" rx="1"/>',
	),
	// nested squares (a component containing its elements)
	componentEditor: I(
		'<rect x="3" y="3" width="18" height="18" rx="2"/>' +
			'<rect x="7" y="7" width="6" height="6" rx="1"/><rect x="13" y="11" width="4" height="6" rx="1"/>',
	),
	// open book (storybook)
	storybook: I(
		'<path d="M12 6c-1.5-1.6-3.8-2.5-6.5-2.5H4v14h1.5c2.7 0 5 .9 6.5 2.5 1.5-1.6 3.8-2.5 6.5-2.5H20v-14h-1.5c-2.7 0-5 .9-6.5 2.5z"/>' +
			'<line x1="12" y1="6" x2="12" y2="20"/>',
	),
	// browse list (bulleted rows)
	ftpBrowser: I(
		'<circle cx="5" cy="6" r="1"/><line x1="9" y1="6" x2="20" y2="6"/>' +
			'<circle cx="5" cy="12" r="1"/><line x1="9" y1="12" x2="20" y2="12"/>' +
			'<circle cx="5" cy="18" r="1"/><line x1="9" y1="18" x2="20" y2="18"/>',
	),
	// glyph "A" on a baseline (type/font)
	fontMaker: I(
		'<path d="M5 17 9.5 6h1L15 17"/><line x1="6.7" y1="13" x2="13.3" y2="13"/>' +
			'<line x1="4" y1="20" x2="20" y2="20"/>',
	),
	// grid of cells with one highlighted (a symbol×state matrix)
	symbols: I(
		'<rect x="3" y="3" width="18" height="18" rx="2"/>' +
			'<line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/>' +
			'<line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>' +
			'<rect x="9.6" y="9.6" width="4.8" height="4.8" rx="0.6" fill="currentColor" stroke="none"/>',
	),
	// connected nodes (a presentation flow graph)
	flow: I(
		'<rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="9" width="6" height="5" rx="1"/>' +
			'<rect x="3" y="15" width="6" height="5" rx="1"/><path d="M9 6.5h3a2 2 0 0 1 2 2v1"/>' +
			'<path d="M9 17.5h3a2 2 0 0 0 2-2v-1"/>',
	),
	// radiating spark burst (particle effect)
	fx: I(
		'<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/>' +
			'<path d="M5.6 5.6l2.8 2.8"/><path d="M15.6 15.6l2.8 2.8"/>' +
			'<path d="M18.4 5.6l-2.8 2.8"/><path d="M8.4 15.6l-2.8 2.8"/><circle cx="12" cy="12" r="1.6"/>',
	),
	// three nodes wired into one (a node graph)
	shaders: I(
		'<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="12" r="2.2"/>' +
			'<path d="M8.2 6.4c4 .2 4.2 5.6 7.6 5.6"/><path d="M8.2 17.6c4-.2 4.2-5.6 7.6-5.6"/>',
	),
	// film strip with sprocket holes (frame-by-frame animation)
	flipbook: I(
		'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>' +
			'<path d="M7 5v4"/><path d="M11 5v4"/><path d="M15 5v4"/><path d="M7 15v4"/>' +
			'<path d="M11 15v4"/><path d="M15 15v4"/>',
	),
	// speech bubble over a coin (what the game SAYS about a win)
	winText: I(
		'<path d="M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2z"/>' +
			'<line x1="7" y1="8" x2="17" y2="8"/><line x1="7" y1="11.5" x2="13" y2="11.5"/>',
	),
	sound: I(
		'<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z"/>' +
			'<path d="M15.5 9.5a4 4 0 0 1 0 5"/><path d="M18 7a7.5 7.5 0 0 1 0 10"/>',
	),
	// game controller / play (create + publish a playable game)
	gameMaker: I(
		'<rect x="2" y="7" width="20" height="10" rx="4"/><line x1="7" y1="12" x2="9" y2="12"/>' +
			'<line x1="8" y1="11" x2="8" y2="13"/><circle cx="15.5" cy="11" r="0.9" fill="currentColor" stroke="none"/>' +
			'<circle cx="17.5" cy="13" r="0.9" fill="currentColor" stroke="none"/>',
	),
	// three round nodes wired together (a ComfyUI generation graph)
	comfyui: I(
		'<circle cx="5" cy="7" r="2"/><circle cx="5" cy="17" r="2"/><circle cx="17" cy="12" r="2"/>' +
			'<path d="M7 7.6l8 3.2"/><path d="M7 16.4l8-3.2"/><path d="M19 12h2"/>',
	),
	// reel grid with a sliders overlay (the game's math contract: symbols, paylines, strips)
	gameConfig: I(
		'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M15 4v16"/>' +
			'<path d="M3 9.5h18"/><path d="M3 14.5h18"/>',
	),
	// a figure with a motion trail (something that moves by itself: an arcade character)
	characters: I(
		'<circle cx="14" cy="5" r="2"/><path d="M14 7.5v6l3 6.5"/><path d="M14 13.5l-3 6.5"/>' +
			'<path d="M10.5 10.5l3.5-2 3.5 2"/><path d="M3 9h4"/><path d="M2 13h5"/><path d="M4 17h4"/>',
	),
	// two cards fanned (a card game's cards and decks)
	cards: I(
		'<rect x="3.5" y="6" width="10" height="14" rx="1.5"/>' +
			'<path d="M9 4.6 10.2 4a1.5 1.5 0 0 1 2 .7l6.6 12.6a1.5 1.5 0 0 1-.6 2l-4.7 2.5"/>' +
			'<path d="M6.5 10h4"/><path d="M6.5 13h4"/>',
	),
	// clapperboard (direct a game's production)
	director: I(
		'<path d="M3 9.75h18v10.5H3z"/><path d="M3 9.75 4.8 4.5h15.9L21 9.75"/>' +
			'<path d="M9 4.5 7.5 9.75"/><path d="M15 4.5l-1.5 5.25"/>',
	),
	// git branch (a change on its own branch, merging back)
	pipelineChanges: I(
		'<circle cx="6.75" cy="5.25" r="2"/><circle cx="6.75" cy="18.75" r="2"/>' +
			'<circle cx="17.25" cy="9" r="2"/><path d="M6.75 7.25v9.5"/>' +
			'<path d="M17.25 11c0 3.75-5.25 3.75-10.5 5.25"/>',
	),
	// a bug (legs, antennae, a split shell)
	pipelineBugs: I(
		'<path d="M9 7.5a3 3 0 0 1 6 0"/><rect x="7" y="7.5" width="10" height="12.5" rx="5"/>' +
			'<path d="M12 11v9"/><path d="M7 12H3.5"/><path d="M17 12h3.5"/><path d="M7.5 16.5 4 18.5"/>' +
			'<path d="M16.5 16.5l3.5 2"/><path d="M9.5 5 8 3"/><path d="M14.5 5 16 3"/>',
	),
	// a bug on a game screen
	gameBugs: I(
		'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>' +
			'<rect x="10" y="8" width="4" height="6" rx="2"/><path d="M8 10h2"/><path d="M14 10h2"/>' +
			'<path d="M8 12.5h2"/><path d="M14 12.5h2"/>',
	),
	// a gauge needle over a dial (frame rate)
	profiler: I(
		'<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/><circle cx="12" cy="17" r="1.4"/>' +
			'<path d="M6.5 11.5l1 .8"/><path d="M12 7.5v1.2"/><path d="M17.5 11.5l-1 .8"/>',
	),
};

/** Registry of every tool the platform knows about. */
export const TOOLS: Record<string, ToolDef> = {
	atlasTool: {
		id: 'atlasTool',
		name: 'Invisible Atlas Maker',
		description:
			"AI-generate a game's atlas art region by region — prompts, seeds and variants — then pack and deploy the sheet.",
		kind: 'online',
		url: '/atlas',
		handsOff: true,
		icon: TOOL_ICONS.atlasTool,
	},
	spineViewer: {
		id: 'spineViewer',
		name: 'Invisible Rig Viewer',
		description: 'Online viewer for rig skeletons and animations.',
		kind: 'online',
		url: '/rig-viewer',
		handsOff: true,
		icon: TOOL_ICONS.spineViewer,
	},
	rigger: {
		id: 'rigger',
		name: 'Invisible Rigger',
		description:
			'Online rig editor — build bones, meshes and weights over your art, animate them on a dopesheet, and save a rig the game plays.',
		kind: 'online',
		url: '/rigger',
		handsOff: true,
		icon: TOOL_ICONS.rigger,
	},
	models: {
		id: 'models',
		name: 'Invisible Model Viewer',
		description:
			"A 3D game's models: upload a master GLB, read its validator report, see what each quality tier ships, and tune its LODs and maps.",
		kind: 'online',
		url: '/models',
		icon: TOOL_ICONS.models,
		isNew: true,
	},
	poser: {
		id: 'poser',
		name: 'Invisible Poser',
		barName: 'Poser',
		description:
			'Pose a 3D dummy, frame it, and save the picture as the pose guide an image model redraws your character in.',
		kind: 'online',
		url: '/poser',
		icon: TOOL_ICONS.poser,
		isNew: true,
	},
	board: {
		id: 'board',
		name: 'Invisible Concept Board',
		barName: 'Concept Board',
		description:
			"The project's pictures, concepts and designs on one shared board: drop them in, group and annotate them, and send any of them to the Atlas Maker as a reference.",
		kind: 'online',
		url: '/board',
		icon: TOOL_ICONS.board,
		isNew: true,
	},
	invisibleLauncher: {
		id: 'invisibleLauncher',
		name: 'Invisible Launcher',
		description:
			'Desktop app that syncs your projects, builds them on the latest engine and publishes or delivers them — and can run ComfyUI on your own GPU.',
		kind: 'local',
		icon: TOOL_ICONS.invisibleLauncher,
		install: {
			package: 'invisible-launcher',
			download: '/api/launcher/download',
			steps: [
				'Download and run the Invisible Launcher (Windows .exe — no install needed).',
				'Sign in with your portal account and click “↻ Sync” to pull your projects.',
				'On a project card, “☁ Publish” builds it on the latest engine and publishes it; “📦 Deliver” packages it for a partner to host.',
				'Optional — only to generate on your own GPU: “Install / Update ComfyUI”, then “Start tunnel”.',
			],
		},
	},
	comfyui: {
		id: 'comfyui',
		name: 'ComfyUI',
		description:
			'Cloud ComfyUI on a RunPod GPU — build and test generation networks, then export them as Atlas Maker blueprints.',
		kind: 'online',
		url: '/comfyui',
		icon: TOOL_ICONS.comfyui,
	},
	sheetMaker: {
		id: 'sheetMaker',
		name: 'Invisible Sheet Maker',
		description: 'Online sprite-sheet packer for game-ready atlases.',
		kind: 'online',
		url: '/sheet',
		handsOff: true,
		icon: TOOL_ICONS.sheetMaker,
	},
	localization: {
		id: 'localization',
		name: 'Invisible Localization',
		description:
			'Write game text, auto-translate it into many languages with Claude, and review each line before it ships.',
		kind: 'online',
		url: '/localization',
		icon: TOOL_ICONS.localization,
	},
	winText: {
		id: 'winText',
		name: 'Invisible Win Text',
		description: 'Author what the game says about a win — per symbol and match count.',
		kind: 'online',
		url: '/win-text',
		icon: TOOL_ICONS.winText,
	},
	sound: {
		id: 'sound',
		name: 'Invisible Sound',
		description:
			'Every sound the game owns: upload music and SFX, listen, record where each came from, and approve the ones cleared to ship.',
		kind: 'online',
		url: '/sound',
		icon: TOOL_ICONS.sound,
	},
	gameConfig: {
		id: 'gameConfig',
		name: 'Invisible Game Config',
		description:
			"The game's math contract: symbols and paytable, win model (lines/ways/cluster/scatter), grid, paylines, bet modes, big-win tiers.",
		kind: 'online',
		url: '/config',
		icon: TOOL_ICONS.gameConfig,
	},
	characters: {
		id: 'characters',
		name: 'Invisible Characters',
		description:
			"An arcade game's characters: each one's look, body, movement, controller, brain and character sheet, tried in a sandbox.",
		kind: 'online',
		url: '/characters',
		icon: TOOL_ICONS.characters,
		isNew: true,
	},
	cards: {
		id: 'cards',
		name: 'Invisible Card Library',
		description:
			"A card game's cards and decks: each card in its frame, its effects from a form, and test matches between the decks.",
		kind: 'online',
		url: '/cards',
		icon: TOOL_ICONS.cards,
		isNew: true,
	},
	editor: {
		id: 'editor',
		name: 'Invisible Scene Editor',
		description:
			'Place art, rig, text and components on game screens and export the layout the engine renders.',
		kind: 'online',
		url: '/editor',
		icon: TOOL_ICONS.editor,
	},
	ftpBrowser: {
		id: 'ftpBrowser',
		name: 'Invisible FTP Browser',
		description:
			"Browse and manage the project's cloud asset storage (upload, download, move, delete).",
		kind: 'online',
		url: '/files',
		icon: TOOL_ICONS.ftpBrowser,
	},
	storybook: {
		id: 'storybook',
		name: 'Invisible Storybook',
		description: 'Browse published Storybook builds — engine reference and per-project.',
		kind: 'online',
		url: '/storybook',
		icon: TOOL_ICONS.storybook,
	},
	componentEditor: {
		id: 'componentEditor',
		name: 'Invisible Component Editor',
		description:
			'Author reusable game components on the Scene Editor stage — edit them in place and bind the engine variables.',
		kind: 'online',
		url: '/editor?view=components',
		icon: TOOL_ICONS.componentEditor,
	},
	fontMaker: {
		id: 'fontMaker',
		name: 'Invisible Font Maker',
		description:
			'Import a BMFont or bake one from a TTF/OTF, preview it live, and save the fonts your games use.',
		kind: 'online',
		url: '/fonts',
		icon: TOOL_ICONS.fontMaker,
	},
	symbols: {
		id: 'symbols',
		name: 'Invisible Symbols State Machine',
		barName: 'Symbols SM',
		description:
			'Rebind each symbol×state to a sprite frame, a rig animation or a flipbook clip from R2.',
		kind: 'online',
		url: '/symbols',
		icon: TOOL_ICONS.symbols,
	},
	gameMaker: {
		id: 'gameMaker',
		name: 'Invisible Game Maker',
		barName: 'Game Maker',
		description: 'Create a project from a game-type template and publish it as a playable game.',
		kind: 'online',
		url: '/game-maker',
		icon: TOOL_ICONS.gameMaker,
	},
	flow: {
		id: 'flow',
		name: 'Invisible Flow',
		barName: 'Flow',
		description:
			"Author a game's presentation flow as a node graph — events, actions, cues, delays and screens wired with exec + data pins — that drives the game at runtime.",
		kind: 'online',
		url: '/flow-v2',
		icon: TOOL_ICONS.flow,
	},
	fx: {
		id: 'fx',
		name: 'Invisible FX',
		barName: 'FX',
		description:
			'Author particle effects — tune emitter layers live in a WebGL preview, draw particle art from project atlases, pin a layer to a rig bone, and save an effect the game can fire.',
		kind: 'online',
		url: '/fx',
		icon: TOOL_ICONS.fx,
	},
	shaders: {
		id: 'shaders',
		name: 'Invisible Shader Graph',
		barName: 'Shaders',
		description:
			'Build shader effects from nodes — wire noise, masks, warps and colour into one effect, preview it live on a card or your own art, and save it to play wherever an Element FX plays.',
		kind: 'online',
		url: '/shaders',
		icon: TOOL_ICONS.shaders,
	},
	flipbook: {
		id: 'flipbook',
		name: 'Invisible Flipbook',
		barName: 'Flipbook',
		description:
			'Author frame animations from an atlas sheet — order the frames, set the rate, preview it playing, and save a clip that FX and the Symbols State Machine can reference.',
		kind: 'online',
		url: '/flipbook',
		icon: TOOL_ICONS.flipbook,
	},
	director: {
		id: 'director',
		name: 'Invisible Director',
		barName: 'Director',
		description:
			'Pick client, game type and template, describe the style, and agents build the game across these tools while you review.',
		kind: 'online',
		url: '/director',
		icon: TOOL_ICONS.director,
		isNew: true,
	},
	pipelineChanges: {
		id: 'pipelineChanges',
		name: 'Invisible Pipeline Changes',
		barName: 'Pipeline',
		description:
			'Changes to tools and engine, each on its own branch. Merges only when every test passes and every game still matches.',
		kind: 'online',
		url: '/pipeline',
		icon: TOOL_ICONS.pipelineChanges,
		isNew: true,
	},
	pipelineBugs: {
		id: 'pipelineBugs',
		name: 'Invisible Pipeline Bug Reports',
		barName: 'Pipeline bugs',
		description:
			'Report a bug in a tool, the engine or the launcher with screenshots, triage it, and send it to Pipeline Changes to be fixed.',
		kind: 'online',
		url: '/bugs',
		icon: TOOL_ICONS.pipelineBugs,
		isNew: true,
	},
	gameBugs: {
		id: 'gameBugs',
		name: 'Invisible Game Bug Reports',
		barName: 'Game bugs',
		description:
			"The project's own bug list: report what is wrong in this game with screenshots, set its priority and status, and copy a fix prompt about the game alone.",
		kind: 'online',
		url: '/game-bugs',
		icon: TOOL_ICONS.gameBugs,
		isNew: true,
	},
	profiler: {
		id: 'profiler',
		name: 'Invisible Profiler',
		barName: 'Profiler',
		description:
			'See how a published game performs on real devices — open it on a phone from a QR code, and every reading it sends is kept per project to compare.',
		kind: 'online',
		url: '/profiler',
		icon: TOOL_ICONS.profiler,
		isNew: true,
	},
};

/**
 * The tools each game family does NOT use (`docs/design/game-families.md` §6.5). An exclusion list,
 * so a new tool is offered to every family until someone says otherwise. Slot and match-3 hide only
 * the family tools, Invisible Characters and Invisible Model Viewer (arcade-only: a 3D game is an
 * arcade game, `docs/design/3d-games.md`) and Invisible Card Library (card-only): a slot project's
 * manifest is the role's without them, exactly the list from before those tools existed.
 * The role still decides what a user may open; the family only narrows it. A tool that depends on
 * the outcome (Win Text for match-3) stays listed and checks the outcome itself.
 */
export const FAMILY_TOOLS: Record<GameFamily, readonly string[]> = {
	slot: ['characters', 'models', 'cards'],
	match3: ['characters', 'models', 'cards'],
	arcade: ['symbols', 'winText', 'cards'],
	card: ['symbols', 'winText', 'characters', 'models'],
	pack: ['symbols', 'winText', 'characters', 'models', 'cards'],
};

/** How a family is named in the hidden-tool notice ("not used by arcade games"). */
export const FAMILY_LABELS: Record<GameFamily, string> = {
	slot: 'slot',
	match3: 'match-3',
	arcade: 'arcade',
	card: 'card',
	pack: 'pack',
};

export function familyUsesTool(family: GameFamily, id: string): boolean {
	return !FAMILY_TOOLS[family].includes(id);
}

/**
 * The tool whose page `pathname` is (its `url` or a path under it) when `family` does not use it:
 * the `(app)` layout shows the hidden-tool notice instead of that page.
 */
export function familyHiddenToolAt(pathname: string, family: GameFamily): ToolDef | undefined {
	const tool = Object.values(TOOLS).find(
		(t) => t.url && (pathname === t.url || pathname.startsWith(`${t.url}/`)),
	);
	return tool && !familyUsesTool(family, tool.id) ? tool : undefined;
}

export type ToolStage = {
	id: string;
	/** Section heading in the home grid. */
	label: string;
	/** Accent colour: the home section's border/header, and the tool's icon tint in the top bar. */
	accent: string;
	/** Online tool ids in this stage, in display order. */
	tools: string[];
};

/**
 * Online tools grouped by game-making stage. This is the SINGLE source of truth for
 * both grouping and ordering: the home grid renders one labelled, colour-accented
 * section per stage, and the top-bar switcher colour-codes each tool's icon by its
 * stage accent (no section chrome in the bar itself — just the tint; stages sit
 * adjacent so the colours read as bands). `TOOL_BAR_ORDER` is DERIVED from this, so
 * a tool is placed, ordered, and coloured by editing ONE list. Any online tool
 * missing from every stage falls into a synthetic "Other" bucket at the end (see the
 * home grid) so it can never silently vanish. See `docs/design/unified-tool-bar.md`.
 */
export const TOOL_STAGES: ToolStage[] = [
	{
		id: 'create',
		label: 'Create',
		accent: '#7ee787',
		tools: ['gameMaker', 'gameConfig', 'board', 'director', 'gameBugs', 'profiler'],
	},
	{
		id: 'assets',
		label: 'Assets',
		accent: '#f5b95c',
		tools: [
			'atlasTool',
			'comfyui',
			'sheetMaker',
			'fontMaker',
			'sound',
			'rigger',
			'poser',
			'models',
			'flipbook',
			'fx',
			'shaders',
		],
	},
	{
		id: 'build',
		label: 'Build',
		accent: '#6ea8ff',
		tools: [
			'editor',
			'flow',
			'characters',
			'cards',
			'symbols',
			'componentEditor',
			'winText',
			'localization',
		],
	},
	{
		id: 'reference',
		label: 'Files & Reference',
		accent: '#9aa4b8',
		tools: ['spineViewer', 'storybook', 'ftpBrowser'],
	},
	{
		id: 'pipeline',
		label: 'Pipeline',
		accent: '#f778ba',
		tools: ['pipelineChanges', 'pipelineBugs'],
	},
];

/** The stage a tool belongs to, or `undefined` if it isn't placed in one. */
export function stageOfTool(id: string): ToolStage | undefined {
	return TOOL_STAGES.find((s) => s.tools.includes(id));
}

/** Stage accent colour for a tool — used to tint the top-bar switcher icon. */
export function toolAccent(id: string): string {
	return stageOfTool(id)?.accent ?? '#8a8a93';
}

/**
 * Order of the cross-tool switcher in the shared top bar (`ToolTopBar`). Derived
 * from `TOOL_STAGES` (stage order, then within-stage order) so it stays a single
 * source with the home grid; lists ONLY online tools (local installs have no
 * in-browser URL). The Python tools mirror this order via the launcher-baked
 * `tools=` redirect param.
 */
export const TOOL_BAR_ORDER: string[] = TOOL_STAGES.flatMap((s) => s.tools);

/**
 * The switcher items for the top bar: the user's online tools in
 * `TOOL_BAR_ORDER`, with the current tool removed. `tools` is the effective
 * manifest (`data.tools` from the authed layout). `currentId` is the tool the
 * bar is rendered inside (omit on the launcher home).
 */
export function toolBarItems(tools: ToolDef[], currentId?: string): ToolDef[] {
	const have = new Map(tools.filter((t) => t.kind === 'online').map((t) => [t.id, t]));
	return TOOL_BAR_ORDER.map((id) => have.get(id)).filter(
		(t): t is ToolDef => !!t && t.id !== currentId,
	);
}

/** Which tool ids each role is entitled to. */
export const ROLE_TOOLS: Record<Role, string[]> = {
	admin: Object.keys(TOOLS),
	developer: [
		'gameMaker',
		'board',
		'atlasTool',
		'comfyui',
		'poser',
		'spineViewer',
		'rigger',
		'invisibleLauncher',
		'localization',
		'winText',
		'gameConfig',
		'characters',
		'models',
		'cards',
		'editor',
		'flow',
		'fx',
		'shaders',
		'flipbook',
		'symbols',
		'componentEditor',
		'fontMaker',
		'sound',
		'ftpBrowser',
		'storybook',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
	artist: [
		'board',
		'atlasTool',
		'comfyui',
		'poser',
		'invisibleLauncher',
		'sheetMaker',
		'localization',
		'winText',
		'gameConfig',
		'characters',
		'models',
		'cards',
		'editor',
		'flow',
		'fx',
		'shaders',
		'flipbook',
		'symbols',
		'componentEditor',
		'fontMaker',
		'sound',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
	animator: [
		'board',
		'spineViewer',
		'rigger',
		'poser',
		'models',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
	pipelineTester: [
		'gameMaker',
		'board',
		'gameConfig',
		'characters',
		'models',
		'cards',
		'editor',
		'flow',
		'fx',
		'shaders',
		'flipbook',
		'symbols',
		'componentEditor',
		'atlasTool',
		'poser',
		'sheetMaker',
		'fontMaker',
		'sound',
		'spineViewer',
		'localization',
		'winText',
		'ftpBrowser',
		'storybook',
		'invisibleLauncher',
		'pipelineChanges',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
	localizationReviewer: [
		'board',
		'localization',
		'winText',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
	audio: [
		'board',
		'sound',
		'ftpBrowser',
		'storybook',
		'invisibleLauncher',
		'pipelineBugs',
		'gameBugs',
		'profiler',
	],
};

/**
 * Managed capability key for access to the `/admin` panel. It is NOT a tool in
 * `TOOLS` — it never appears in a tool manifest — but it lives in the same
 * override matrix so admins can grant `/admin` access per role. The built-in
 * `admin` role always has it (see `roleHasCapability`) and it can never be revoked.
 */
export const ADMIN_PANEL_CAPABILITY = 'adminPanel';

/**
 * Managed capability key for publishing to the shared Invisible Blueprints
 * library (`_shared/blueprints/` in R2). Like `adminPanel` it is NOT a tool in
 * `TOOLS`; it lives in the same override matrix so admins can grant publish
 * rights per role. Default-ON for `admin` only — every authed user can still
 * READ the shared library (that gate lives in `toolScope.ts`), but only holders
 * of this capability may WRITE/overwrite/delete a blueprint.
 */
export const BLUEPRINT_PUBLISH_CAPABILITY = 'blueprintPublish';

/**
 * Managed capability key for publishing to the shared Invisible Font library
 * (`_shared/fonts/` in R2). Like `blueprintPublish` it is NOT a tool in `TOOLS`;
 * it lives in the same override matrix so admins can grant publish rights per
 * role. Default-ON for `admin` only — every Font Maker user can still READ the
 * shared library (that gate lives in `toolScope.ts` via `includeSharedFonts`),
 * but only holders of this capability may WRITE/overwrite/delete a shared font.
 * `includeSharedFonts` alone is NOT a write gate (it only widens the read/PUT
 * allow-list), so the font endpoints check this capability explicitly.
 */
export const FONT_PUBLISH_CAPABILITY = 'fontPublish';

/**
 * Managed capability key for fetching the shared build/deploy token from
 * `GET /api/launcher/deploy-token` (used by the desktop launcher to authenticate
 * game builds: `bake:doc` / `pull:assets` / editor exports). Like `fontPublish`
 * it is NOT a tool in `TOOLS`; it lives in the same override matrix. Default-ON
 * for `admin` only. NOTE: this capability GATES an endpoint that previously every
 * signed-in user could read — granting build/publish power is now explicit.
 */
export const GAME_PUBLISH_CAPABILITY = 'gamePublish';

/**
 * Managed capability key for publishing to the shared Invisible Component library
 * (`_shared/editor-components/` in R2). Like `fontPublish`/`blueprintPublish` it is
 * NOT a tool in `TOOLS`; it lives in the same override matrix so admins can grant
 * publish rights per role. Default-ON for `admin` only — every Component Editor user
 * still READS the shared library (`toolScope.gate('editor')`), and PROJECT-scoped
 * saves stay open to that gate, but only holders of this capability may WRITE/
 * overwrite/delete a SHARED component (promote it repo-wide). The `editor` tool gate
 * alone is NOT a shared-write gate; the component endpoint checks this explicitly.
 *
 * The same capability guards writes and deletes in the other studio-shared libraries: editor
 * templates and custom kinds, the Rigger's rig, animation and rig-template libraries, the Flow
 * function library and shared timelines (`$lib/server/sharedLibraryAccess`).
 */
export const COMPONENT_PUBLISH_CAPABILITY = 'componentPublish';

/** What a control that changes a studio-shared library says to a role without the capability. */
export const SHARED_LIBRARY_DENIED = 'Your role cannot change the shared library — ask an admin';

/**
 * Managed capability key for merging a pipeline change into `main` from Invisible Pipeline
 * Changes. Like the publish capabilities it is NOT a tool in `TOOLS`; it lives in the same
 * override matrix. Default-ON for `admin` only — seeing the `pipelineChanges` tool (Pipeline
 * Testers get it by default) never implies the right to merge.
 */
export const PIPELINE_MERGE_CAPABILITY = 'pipelineMerge';

/**
 * Managed capability key for publishing to the studio-shared shader library (`_shared/shaders/` in
 * R2). Like `componentPublish` it is NOT a tool in `TOOLS`; it lives in the same override matrix.
 * Default-ON for `admin` only — every `/shaders` user still READS the library and saves their
 * project's own graphs, but only holders of this capability may publish a graph to it or remove one
 * (every project's set takes in the library, so a write reaches every project's pickers).
 */
export const SHADER_PUBLISH_CAPABILITY = 'shaderPublish';

/**
 * Managed capability key for writing Custom GLSL in Invisible Shader Graph: adding a Custom GLSL
 * node, or changing one's code or ports. Its body runs on every player's GPU, so it is default-ON
 * for `admin` only; every `/shaders` user still sees it, wires around it and may delete it.
 */
export const SHADER_CUSTOM_GLSL_CAPABILITY = 'shaderCustomGlsl';

/**
 * Managed capability keys for triaging bug reports, one per bug tool so each card is granted on its
 * own: changing a bug's priority or status, and for a pipeline bug sending it to Invisible Pipeline
 * Changes. Like `pipelineMerge` they are NOT tools in `TOOLS`; they live in the same override
 * matrix. Every role reports bugs (the `pipelineBugs` and `gameBugs` tools); both capabilities are
 * default-ON for the roles that fix and test them: `admin`, `developer` and `pipelineTester`.
 */
export const PIPELINE_BUG_TRIAGE_CAPABILITY = 'pipelineBugTriage';
export const GAME_BUG_TRIAGE_CAPABILITY = 'gameBugTriage';

/**
 * Managed capability key for starting a fix run on a pipeline bug (ADR-0013): a GitHub Actions job
 * in which Claude Code proposes a fix that the launcher opens as a draft pull request. A run spends
 * money and opens a public pull request, so it is default-ON for `admin` only; a run also needs
 * `pipelineBugTriage`, as its pull request moves the bug's status. Like the triage capabilities it
 * is set per role or per user.
 */
export const PIPELINE_BUG_FIX_CAPABILITY = 'pipelineBugFix';

/**
 * The capabilities Admin › Users may also set per user, beside the tools. Only these — the bug
 * triage capabilities and starting fix runs: the others are admin-grade (the admin panel, merging,
 * publishing to shared libraries) and stay per role.
 */
export const USER_CAPABILITIES: readonly string[] = [
	PIPELINE_BUG_TRIAGE_CAPABILITY,
	GAME_BUG_TRIAGE_CAPABILITY,
	PIPELINE_BUG_FIX_CAPABILITY,
];

/** Capabilities managed by the role matrix that are not entries in `TOOLS`. */
export const CAPABILITIES: { key: string; name: string; isNew?: true }[] = [
	{ key: ADMIN_PANEL_CAPABILITY, name: 'Admin panel' },
	{ key: BLUEPRINT_PUBLISH_CAPABILITY, name: 'Publish blueprints' },
	{ key: FONT_PUBLISH_CAPABILITY, name: 'Publish shared fonts' },
	{ key: GAME_PUBLISH_CAPABILITY, name: 'Build & publish games' },
	{ key: COMPONENT_PUBLISH_CAPABILITY, name: 'Publish shared components & libraries' },
	{ key: PIPELINE_MERGE_CAPABILITY, name: 'Merge pipeline changes', isNew: true },
	{ key: SHADER_PUBLISH_CAPABILITY, name: 'Publish shared shader effects', isNew: true },
	{ key: SHADER_CUSTOM_GLSL_CAPABILITY, name: 'Write custom GLSL in shader effects', isNew: true },
	{ key: PIPELINE_BUG_TRIAGE_CAPABILITY, name: 'Triage pipeline bugs', isNew: true },
	{ key: GAME_BUG_TRIAGE_CAPABILITY, name: 'Triage game bugs', isNew: true },
	{ key: PIPELINE_BUG_FIX_CAPABILITY, name: 'Start fix runs on pipeline bugs', isNew: true },
];

/**
 * `ROLE_TOOLS` baseline for a capability key. Admin-only capabilities
 * (`adminPanel`, `blueprintPublish`, `fontPublish`, `gamePublish`,
 * `componentPublish`, `pipelineMerge`, `shaderPublish`, `shaderCustomGlsl`, `pipelineBugFix`)
 * default ON for `admin` and OFF elsewhere; the two bug-triage capabilities also default ON for
 * `developer` and `pipelineTester`.
 */
function capabilityDefault(role: Role, key: string): boolean {
	if (key === ADMIN_PANEL_CAPABILITY) return role === 'admin';
	if (key === BLUEPRINT_PUBLISH_CAPABILITY) return role === 'admin';
	if (key === FONT_PUBLISH_CAPABILITY) return role === 'admin';
	if (key === GAME_PUBLISH_CAPABILITY) return role === 'admin';
	if (key === COMPONENT_PUBLISH_CAPABILITY) return role === 'admin';
	if (key === PIPELINE_MERGE_CAPABILITY) return role === 'admin';
	if (key === SHADER_PUBLISH_CAPABILITY) return role === 'admin';
	if (key === SHADER_CUSTOM_GLSL_CAPABILITY) return role === 'admin';
	if (key === PIPELINE_BUG_FIX_CAPABILITY) return role === 'admin';
	if (key === PIPELINE_BUG_TRIAGE_CAPABILITY || key === GAME_BUG_TRIAGE_CAPABILITY) {
		return role === 'admin' || role === 'developer' || role === 'pipelineTester';
	}
	return false;
}

/**
 * Tool/capability overrides: `key -> granted`. A `true` grants something the
 * baseline lacks; a `false` revokes a default. Missing keys defer to the next
 * layer down (role overrides defer to `ROLE_TOOLS`; user overrides defer to role).
 */
export type ToolOverrides = Record<string, boolean>;

/** Apply an override map onto a working id set, ignoring unknown keys. */
function applyOverrides(ids: Set<string>, overrides: ToolOverrides): void {
	for (const [id, granted] of Object.entries(overrides)) {
		if (!TOOLS[id]) continue;
		if (granted) ids.add(id);
		else ids.delete(id);
	}
}

/**
 * The effective set of tool ids for a role, resolved in three layers:
 * `ROLE_TOOLS[role]` defaults → role-level overrides → user-level overrides.
 */
export function effectiveToolIds(
	role: Role,
	roleOverrides: ToolOverrides = {},
	userOverrides: ToolOverrides = {},
): string[] {
	const ids = new Set(ROLE_TOOLS[role] ?? []);
	applyOverrides(ids, roleOverrides);
	applyOverrides(ids, userOverrides);
	return Object.keys(TOOLS).filter((id) => ids.has(id));
}

export function manifestForRole(
	role: Role,
	roleOverrides: ToolOverrides = {},
	userOverrides: ToolOverrides = {},
): ToolDef[] {
	return effectiveToolIds(role, roleOverrides, userOverrides)
		.map((id) => TOOLS[id])
		.filter(Boolean);
}

export function roleHasTool(
	role: Role,
	id: string,
	roleOverrides: ToolOverrides = {},
	userOverrides: ToolOverrides = {},
): boolean {
	return effectiveToolIds(role, roleOverrides, userOverrides).includes(id);
}

/**
 * Effective state of a managed capability (e.g. `adminPanel`) for a role + its
 * role/user overrides. The `admin` role always keeps `adminPanel` — a revoke row
 * is ignored — so admins can never be locked out of `/admin`. `adminPanel` is also
 * per role only: a per-user row never grants or revokes it, so every caller, with or
 * without the user's overrides, gets the answer the `/admin` gate gives.
 */
export function roleHasCapability(
	role: Role,
	key: string,
	roleOverrides: ToolOverrides = {},
	userOverrides: ToolOverrides = {},
): boolean {
	if (key === ADMIN_PANEL_CAPABILITY && role === 'admin') return true;
	let granted = capabilityDefault(role, key);
	if (key in roleOverrides) granted = roleOverrides[key];
	if (key in userOverrides && key !== ADMIN_PANEL_CAPABILITY) granted = userOverrides[key];
	return granted;
}

/** Local tools the given role is entitled to (those with an install path). */
export function localToolsForRole(
	role: Role,
	roleOverrides: ToolOverrides = {},
	userOverrides: ToolOverrides = {},
): ToolDef[] {
	return manifestForRole(role, roleOverrides, userOverrides).filter((t) => t.kind === 'local');
}

/** Doc slug per tool. Docs live in-repo under `docs/tools/<slug>.md`. */
const TOOL_DOC_SLUG: Record<string, string> = {
	atlasTool: 'atlas-maker',
	comfyui: 'comfyui',
	spineViewer: 'rig-viewer',
	rigger: 'rigger',
	poser: 'poser',
	board: 'concept-board',
	models: 'models',
	invisibleLauncher: 'invisible-launcher',
	sheetMaker: 'sheet-maker',
	localization: 'localization',
	winText: 'win-text',
	gameConfig: 'game-config',
	characters: 'invisible-characters',
	cards: 'invisible-card-library',
	editor: 'invisible-editor',
	ftpBrowser: 'ftp-browser',
	componentEditor: 'component-editor',
	fontMaker: 'font-maker',
	storybook: 'storybook',
	symbols: 'symbols-state-machine',
	gameMaker: 'game-maker',
	flow: 'flow',
	fx: 'fx',
	shaders: 'shader-graph',
	flipbook: 'flipbook',
	sound: 'sound',
	director: 'director',
	pipelineChanges: 'pipeline-changes',
	pipelineBugs: 'pipeline-bugs',
	gameBugs: 'game-bugs',
	profiler: 'profiler',
};

/**
 * Launcher route that renders a tool's documentation. The guide markdown is
 * authored in-repo under `docs/tools/<slug>.md`; `/docs/<slug>` serves it as a
 * full page behind the auth gate (see `src/routes/(app)/docs/[slug]`).
 */
export function toolDocPath(id: string): string {
	return `docs/${toolDocSlug(id)}`;
}

/** The `docs/tools/<slug>.md` a tool's guide lives at. */
export function toolDocSlug(id: string): string {
	return TOOL_DOC_SLUG[id] ?? id;
}
