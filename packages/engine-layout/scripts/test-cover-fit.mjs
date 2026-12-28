// Verify the per-node COVER-FIT opt-in (`node.coverFit`) resolves to the SAME cover transform in a
// flow-gated `canvas`-space scene as the identical art does in a `background`-space scene — and that
// an UN-flagged node keeps its normal (non-cover) transform.
//
//   node scripts/test-cover-fit.mjs
//
// Same esbuild-bundle trick as test-signal-gates.mjs: bundle the REAL cover module (`coverTransform`
// + the canonical `backgroundCoverScale`/`backgroundCoverStretch`/`backgroundFit` readers, no
// `.svelte`) into one ESM file Node can run. The `isCover` GATE + the sprite/rig cover-input
// construction below MIRROR the runtime `LayoutNodeView.svelte` (`isCanvasCoverFit` / `isCover` / the
// `bg` derived) exactly, so this is the offline proof that:
//  (a) a `coverFit` sprite/rig/flipbook in a `canvas` scene cover-fits identically to a
//      `background` node (same `coverTransform` output for identical art / target / cover params);
//  (b) `coverFit` unset ⇒ the node uses its authored transform, no cover (byte-identical parity);
//  (c) `background` space still covers regardless of the flag (unchanged);
//  (d) the flag is scoped to the cover-capable kinds (`rect`/`container`/`componentInstance` never
//      cover through it);
//  (f) a `rect` placed straight on a `background` screen covers the window by its own width ×
//      height (the runtime `rectCover` derived), reaching every edge of a window larger than the
//      bucket it was sized in, with the per-layout fit and alignment; a nested rect does not;
//  (g) a `componentInstance` with `coverFit: false` on a `background` screen is PLACED, at the same
//      share of the design box on every window; without the field it covers as before.
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));

const bundled = await esbuild.build({
	stdin: {
		contents: `export {
			coverTransform,
			backgroundCoverAnchor,
			backgroundCoverScale,
			backgroundCoverStretch,
			backgroundFit,
			coversBackgroundWindow,
			isBackgroundCoverKind,
			isCoverArtKind,
			isCoverFitKind,
			isPlacedInstance,
		} from '../src/lib/coverTransform.ts';
		export { frameInDesignBox, resolveTransform } from '../src/lib/resolveTransform.ts';
		export { DEFAULT_LAYOUT_PROFILE, resolveBucketBox, selectBucket } from 'constants-shared/layoutProfile';`,
		resolveDir: HERE,
		loader: 'ts',
		sourcefile: 'test-cover-fit.entry.ts',
	},
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	logLevel: 'silent',
});

const tmp = join(tmpdir(), `cover-fit-test-${process.pid}.mjs`);
await writeFile(tmp, bundled.outputFiles[0].text, 'utf8');
let mod;
try {
	mod = await import(pathToFileURL(tmp).href);
} finally {
	await rm(tmp, { force: true });
}

const {
	coverTransform,
	backgroundCoverAnchor,
	backgroundCoverScale,
	backgroundCoverStretch,
	backgroundFit,
	coversBackgroundWindow,
	isBackgroundCoverKind,
	isCoverArtKind,
	isCoverFitKind,
	isPlacedInstance,
	frameInDesignBox,
	resolveTransform: resolveNodeTransform,
	DEFAULT_LAYOUT_PROFILE,
	resolveBucketBox,
	selectBucket,
} = mod;

let failures = 0;
const assert = (cond, msg) => {
	if (cond) {
		console.info(`  ✓ ${msg}`);
	} else {
		console.error(`  ✗ ${msg}`);
		failures += 1;
	}
};

// ---- runtime mirror: the `isCover` gate from LayoutNodeView.svelte (`isCanvasCoverFit || isBackground`) ----
const isCover = (space, node) =>
	space === 'background' || (space === 'canvas' && node.coverFit === true && isCoverFitKind(node));

// ---- runtime mirror: resolve the on-screen transform of a sprite/rig node in a scene ----
// When `isCover`, the runtime replaces the authored transform with a centred true-cover (the `bg`
// derived for a sprite; the rig takes the same cover via `fit`/`bgRigBox`, whose scale equals
// `coverTransform` — proven here at the shared-math level). Otherwise it uses x/y + scale verbatim.
const resolveTransform = (space, node, art, target) => {
	if (isCover(space, node)) {
		const stretch = backgroundCoverStretch(node);
		const cover = coverTransform({
			artWidth: art.width,
			artHeight: art.height,
			targetWidth: target.width,
			targetHeight: target.height,
			coverScale: backgroundCoverScale(node),
			stretchX: stretch.x,
			stretchY: stretch.y,
			fit: backgroundFit(node),
		});
		return { cover: true, x: cover.x, y: cover.y, scaleX: cover.scaleX, scaleY: cover.scaleY };
	}
	return {
		cover: false,
		x: node.x,
		y: node.y,
		scaleX: node.scale?.x ?? 1,
		scaleY: node.scale?.y ?? 1,
	};
};

const eq = (a, b) =>
	a.cover === b.cover &&
	a.x === b.x &&
	a.y === b.y &&
	a.scaleX === b.scaleX &&
	a.scaleY === b.scaleY;

// A non-square art on a differently-shaped target so cover math actually crops/zooms (not identity).
const ART = { width: 1920, height: 1080 };
const TARGET = { width: 1280, height: 900 };

// ---- (a) EQUIVALENCE: coverFit sprite in a canvas scene == the same node in a background scene ----
for (const kind of ['sprite', 'spine', 'flipbook']) {
	// Authored transform values that MUST be ignored once cover kicks in — a raw offset + a free
	// per-axis stretch (`scale`) + a cover zoom + a fit. If cover honoured x/y the two would differ.
	const node = { kind, x: 137, y: -42, scale: { x: 1, y: 1.2 }, coverScale: 1.1, fit: 'cover' };
	const canvasT = resolveTransform('canvas', { ...node, coverFit: true }, ART, TARGET);
	const bgT = resolveTransform('background', { ...node }, ART, TARGET);
	assert(canvasT.cover === true, `${kind}: a coverFit ${kind} in a canvas scene cover-fits`);
	assert(bgT.cover === true, `${kind}: a background ${kind} cover-fits`);
	assert(
		eq(canvasT, bgT),
		`${kind}: canvas coverFit resolves the IDENTICAL cover transform to background`,
	);
	// And the cover really is centred on the target (independent of the node's authored x/y).
	assert(
		canvasT.x === TARGET.width / 2 && canvasT.y === TARGET.height / 2,
		`${kind}: cover is centred on the canvas, ignoring the authored offset`,
	);
	// The free stretch + zoom rode through: scaleY carries the 1.2 stretch, scaleX does not.
	assert(
		canvasT.scaleY !== canvasT.scaleX,
		`${kind}: per-axis stretch (scale.y) survives the cover`,
	);
}

// ---- (b) PARITY: coverFit unset in a canvas scene ⇒ the authored transform, NO cover ----
const plain = { kind: 'sprite', x: 137, y: -42, scale: { x: 1, y: 1.2 }, coverScale: 1.1 };
const plainT = resolveTransform('canvas', plain, ART, TARGET);
assert(plainT.cover === false, 'coverFit UNSET ⇒ no cover in a canvas scene (parity)');
assert(
	plainT.x === 137 && plainT.y === -42 && plainT.scaleX === 1 && plainT.scaleY === 1.2,
	'unset ⇒ x/y + scale used verbatim (byte-identical to today)',
);

// ---- (c) background space is unchanged by the flag (still covers, flag or not) ----
const bgOn = resolveTransform('background', { ...plain, coverFit: true }, ART, TARGET);
const bgOff = resolveTransform('background', { ...plain }, ART, TARGET);
assert(
	bgOn.cover === true && bgOff.cover === true,
	'background covers whether or not coverFit is set',
);
assert(eq(bgOn, bgOff), 'the flag does not perturb a background node (parity)');

// ---- (d) SCOPE: the flag only covers sprite/rig — never rect / container / componentInstance ----
for (const kind of ['rect', 'container', 'componentInstance']) {
	const node = { kind, x: 5, y: 6, coverFit: true };
	const t = resolveTransform('canvas', node, ART, TARGET);
	assert(
		t.cover === false,
		`coverFit on a ${kind} in a canvas scene does NOT cover (out of scope)`,
	);
}

// ---- (d2) the SHARED kind predicates — the single list every cover gate reads ----
// These exist because the kind list used to be spelled out at each gate (runtime `isCanvasCoverFit`,
// `EditorCanvas.nodeTransform` + `isBackgroundCover`, `+page.svelte` `isBackgroundCoverSelected`,
// `EditorProperties.canCoverFit`): adding the `flipbook` kind updated none of them, so a placed clip
// on a background screen kept its authored size instead of filling the window. Assert the membership
// directly so a future kind can't be half-added again.
for (const kind of ['sprite', 'spine', 'flipbook']) {
	assert(isCoverFitKind({ kind }), `${kind} is a cover-fit kind (every gate reads this list)`);
}
for (const kind of ['rect', 'container', 'componentInstance', 'text', 'effect']) {
	assert(!isCoverFitKind({ kind }), `${kind} is NOT a cover-fit kind`);
}
// The texture-measured subset — a rig covers through its own `fit`, not `bgTexture`.
assert(isCoverArtKind({ kind: 'sprite' }), 'sprite covers from its texture (bg path)');
assert(isCoverArtKind({ kind: 'flipbook' }), 'flipbook covers from its first frame (bg path)');
assert(!isCoverArtKind({ kind: 'spine' }), 'rig does NOT take the texture cover path');

// The background-space list: the cover-fit art, a composed instance and a flat rect.
for (const kind of ['sprite', 'spine', 'flipbook', 'componentInstance', 'rect']) {
	assert(isBackgroundCoverKind({ kind }), `${kind} covers the window on a background screen`);
}
for (const kind of ['text', 'container', 'effect', 'reelGrid']) {
	assert(!isBackgroundCoverKind({ kind }), `${kind} does NOT cover on a background screen`);
}
// Nesting: a rect covers only straight on the screen; inside a group it keeps its placed box (the
// editor draws a nested node by its local transform). The other kinds keep their kind-only rule.
assert(coversBackgroundWindow({ kind: 'rect' }, true), 'a top-level rect covers');
assert(!coversBackgroundWindow({ kind: 'rect' }, false), 'a rect inside a group does NOT cover');
assert(coversBackgroundWindow({ kind: 'sprite' }, false), 'a nested sprite keeps its rule');
assert(!coversBackgroundWindow({ kind: 'text' }, true), 'a top-level text does NOT cover');

// ---- (f) a background RECT covers the window from its own width × height ----
// Mirrors `LayoutNodeView.svelte`'s `rectCover`: its centre goes to `cover.x/y` and its drawn size
// is `width × scaleX` by `height × scaleY`. The owner's case: a 1920×1080 rect sized to fill the
// editor's Desktop frame stopped at 1920×1080 window pixels in a bigger game window.
/**
 * @param {{ width: number, height: number, scale?: { x: number, y: number }, anchor?: { x: number, y: number }, fit?: string, overrides?: object }} node
 * @param {{ width: number, height: number }} window
 * @param {string} [layoutType]
 */
const rectCover = (node, window, layoutType) => {
	const stretch = backgroundCoverStretch(node, layoutType);
	const anchor = backgroundCoverAnchor(node, layoutType);
	const cover = coverTransform({
		artWidth: node.width,
		artHeight: node.height,
		targetWidth: window.width,
		targetHeight: window.height,
		coverScale: backgroundCoverScale(node, layoutType),
		stretchX: stretch.x,
		stretchY: stretch.y,
		fit: backgroundFit(node, layoutType),
		anchorX: anchor.x,
		anchorY: anchor.y,
	});
	return {
		left: cover.x - (node.width * cover.scaleX) / 2,
		top: cover.y - (node.height * cover.scaleY) / 2,
		right: cover.x + (node.width * cover.scaleX) / 2,
		bottom: cover.y + (node.height * cover.scaleY) / 2,
	};
};
const EPS = 1e-6;
/**
 * @param {{ left: number, top: number, right: number, bottom: number }} box
 * @param {{ width: number, height: number }} window
 */
const fills = (box, window) =>
	box.left <= EPS &&
	box.top <= EPS &&
	box.right >= window.width - EPS &&
	box.bottom >= window.height - EPS;
const fullScreenRect = {
	kind: 'rect',
	x: 960,
	y: 540,
	anchor: { x: 0.5, y: 0.5 },
	scale: { x: 1, y: 1 },
	width: 1920,
	height: 1080,
};
for (const window of [
	{ width: 1920, height: 1080 },
	{ width: 2817, height: 1585 },
	{ width: 1080, height: 1920 },
	{ width: 1366, height: 1024 },
]) {
	assert(
		fills(rectCover(fullScreenRect, window), window),
		`a 1920×1080 background rect fills a ${window.width}×${window.height} window`,
	);
}
{
	const exact = rectCover(fullScreenRect, { width: 1920, height: 1080 });
	assert(
		exact.left === 0 && exact.top === 0 && exact.right === 1920 && exact.bottom === 1080,
		'in the bucket it was sized for, the rect lands exactly where it was authored',
	);
	const contained = rectCover({ ...fullScreenRect, fit: 'contain' }, { width: 1080, height: 1920 });
	assert(
		contained.left === 0 && contained.right === 1080 && contained.bottom - contained.top < 1920,
		"fit:'contain' letterboxes the rect by its own aspect, like a background image",
	);
	const hugsTop = rectCover(
		{ ...fullScreenRect, fit: 'contain', anchor: { x: 0, y: 0 } },
		{ width: 1080, height: 1920 },
	);
	assert(
		hugsTop.left === 0 && hugsTop.top === 0,
		'align (the anchor) slides a contained rect to the top-left edge',
	);
	const perLayout = { ...fullScreenRect, overrides: { portrait: { fit: 'contain' } } };
	const PORTRAIT = { width: 1080, height: 1920 };
	assert(
		fills(rectCover(perLayout, PORTRAIT, 'desktop'), PORTRAIT),
		'the base fit (cover) still fills on a layout without an override',
	);
	assert(
		!fills(rectCover(perLayout, PORTRAIT, 'portrait'), PORTRAIT),
		"a portrait override to fit:'contain' letterboxes only that layout",
	);
}

// ---- (g) a componentInstance taken off the window fill is PLACED ----
for (const coverFit of [undefined, true]) {
	const node = { kind: 'componentInstance', coverFit };
	assert(
		isBackgroundCoverKind(node) && coversBackgroundWindow(node, true) && !isPlacedInstance(node),
		`an instance with coverFit ${coverFit} covers a background screen (parity)`,
	);
}
for (const topLevel of [true, false]) {
	assert(
		!coversBackgroundWindow({ kind: 'componentInstance', coverFit: false }, topLevel),
		`coverFit:false takes an instance off the fill (${topLevel ? 'top level' : 'nested'})`,
	);
}
for (const kind of ['sprite', 'spine', 'flipbook', 'rect']) {
	assert(
		coversBackgroundWindow({ kind, coverFit: false }, true) &&
			!isPlacedInstance({ kind, coverFit: false }),
		`coverFit:false does not opt a ${kind} out: only an instance`,
	);
}
{
	// The owner's Text Box: authored on desktop, moved and resized on the portrait tab.
	const textBox = {
		id: 't',
		kind: 'componentInstance',
		componentId: 'textBox',
		coverFit: false,
		x: 1500,
		y: 200,
		scale: { x: 1, y: 1 },
		overrides: { portrait: { x: 540, y: 1700, scale: { x: 0.5, y: 0.75 } } },
	};
	/** @param {number} a @param {number} b */
	const near = (a, b) => Math.abs(a - b) < EPS;
	/** `mainLayoutStandard()` (utils-layout) for a window.
	 * @param {{ width: number, height: number }} window */
	const standardBox = (window) => {
		const layoutType = selectBucket(DEFAULT_LAYOUT_PROFILE, window).id;
		const box = resolveBucketBox(DEFAULT_LAYOUT_PROFILE, layoutType);
		const scale = Math.min(window.width / box.width, window.height / box.height);
		return { layoutType, ...box, x: window.width / 2, y: window.height / 2, scale };
	};
	for (const window of [
		{ width: 1080, height: 1920 },
		{ width: 390, height: 844 },
		{ width: 1920, height: 1080 },
		{ width: 2560, height: 1440 },
	]) {
		const at = `${window.width}×${window.height}`;
		const box = standardBox(window);
		// The editor's frame IS the bucket's box, so its position is the authored one.
		const editor = resolveNodeTransform(textBox, box.layoutType);
		const game = frameInDesignBox(editor, box);
		assert(
			near((game.x - window.width / 2) / box.scale, editor.x - box.width / 2) &&
				near((game.y - window.height / 2) / box.scale, editor.y - box.height / 2) &&
				near(game.scale.x, editor.scale.x * box.scale) &&
				near(game.scale.y, editor.scale.y * box.scale),
			`${at} (${box.layoutType}): the game places it where the editor frame shows it`,
		);
		assert(
			game.x > 0 && game.x < window.width && game.y > 0 && game.y < window.height,
			`${at}: it is inside the window`,
		);
	}
	const exact = frameInDesignBox(
		resolveNodeTransform(textBox, 'portrait'),
		standardBox({ width: 1080, height: 1920 }),
	);
	assert(
		exact.x === 540 && exact.y === 1700 && exact.scale.x === 0.5 && exact.scale.y === 0.75,
		'on a window of the frame size the authored portrait numbers are the window pixels',
	);
	const phone = frameInDesignBox(
		resolveNodeTransform(textBox, 'portrait'),
		standardBox({ width: 390, height: 844 }),
	);
	assert(
		near(phone.x, 195) && near(phone.y, 422 + (390 / 1080) * 740),
		'on a 390×844 phone it scales by 390/1080 about the window centre',
	);
}

// ---- extra: fit:'contain' flows through identically too (not just 'cover') ----
{
	const node = { kind: 'sprite', x: 0, y: 0, coverScale: 1, fit: 'contain' };
	const canvasT = resolveTransform('canvas', { ...node, coverFit: true }, ART, TARGET);
	const bgT = resolveTransform('background', { ...node }, ART, TARGET);
	assert(eq(canvasT, bgT), "fit:'contain' also matches background exactly");
}

// ---- runtime mirror: the RESOLVED RIG POSITION from LayoutNodeView.svelte's <RigProvider> ----
// `<RigProvider>` places the rig's art CENTRE at (x, y). The template resolves:
//   x = bg ? bg.x : rigCoverCenter ? rigCoverCenter.x : posX
// `bg` is SPRITE-only (undefined for a rig); `rigCoverCenter` is the canvas centre when the
// node is a `canvas` `coverFit` rig, else undefined; `posX` is `anchoredPosition` (= authored x/y
// with no screenAnchor). This is the exact logic that was buggy — a coverFit rig fell to the
// authored x/y and rendered off-centre. `canvas` = the window, so its centre IS the cover centre.
const CANVAS = { width: 1920, height: 1080 };
const resolveRigPosition = (space, node, canvas) => {
	const rigCoverCenter =
		space === 'canvas' && node.coverFit === true && node.kind === 'spine'
			? { x: canvas.width / 2, y: canvas.height / 2 }
			: undefined; // background rigs have none ⇒ fall to posX/posY (parity)
	// bg is sprite-only ⇒ always undefined for a rig.
	return rigCoverCenter ?? { x: node.x, y: node.y };
};

// (e) a coverFit rig authored OFF-CENTRE resolves to the CANVAS CENTRE (the bug's fix).
const offCenterRig = { kind: 'spine', x: 711, y: 400, coverFit: true };
const rigPos = resolveRigPosition('canvas', offCenterRig, CANVAS);
assert(
	rigPos.x === 960 && rigPos.y === 540,
	'coverFit rig authored at (711,400) resolves to the canvas centre (960,540), NOT its authored x/y',
);
// It matches the CENTRE a sprite cover produces over the same canvas (coverTransform.x/y = centre).
const spriteCenter = coverTransform({
	artWidth: 800,
	artHeight: 600,
	targetWidth: CANVAS.width,
	targetHeight: CANVAS.height,
});
assert(
	rigPos.x === spriteCenter.x && rigPos.y === spriteCenter.y,
	'coverFit rig centre == the sprite cover centre (runtime == sprite path)',
);
// It matches what a background rig authored AT centre resolves to (editor↔runtime agreement).
const bgCenteredRig = resolveRigPosition('background', { kind: 'spine', x: 960, y: 540 }, CANVAS);
assert(
	rigPos.x === bgCenteredRig.x && rigPos.y === bgCenteredRig.y,
	'coverFit rig centre == a background rig authored at centre',
);
// Parity: coverFit UNSET ⇒ the rig keeps its authored x/y verbatim (byte-identical to today).
const plainRigPos = resolveRigPosition('canvas', { kind: 'spine', x: 711, y: 400 }, CANVAS);
assert(
	plainRigPos.x === 711 && plainRigPos.y === 400,
	'coverFit UNSET ⇒ rig keeps its authored x/y (parity)',
);
// A background rig is UNCHANGED — still uses its authored position (not force-centred).
const bgOffRig = resolveRigPosition('background', { kind: 'spine', x: 711, y: 400 }, CANVAS);
assert(
	bgOffRig.x === 711 && bgOffRig.y === 400,
	'background rig still uses authored x/y (background path untouched)',
);

if (failures > 0) {
	console.error(`\n✗ ${failures} assertion(s) failed.`);
	process.exit(1);
}
console.info('\n✓ cover-fit opt-in verified (canvas coverFit == background; unset == parity).');
