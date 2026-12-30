<script lang="ts">
	import {
		defaultHudText,
		findFont,
		getHudTextOverride,
		forwardInstanceParams,
		boundTextOutline,
		drawnTextStyle,
		fillTextParams,
		type DrawnTextStyle,
		resolveBoundValue,
		resolveComponentParams,
		resolveLayoutInstanceParams,
		resolveOverrideTextStyle,
		resolveTransform,
		readoutPartOf,
		readoutTextLayout,
		textBoxContentWidth,
		textBoxContentHeight,
		textBoxPlacement,
		autoFitFontSize,
		dialRollSampleStop,
		isCountRepeater,
		MAX_COMPONENT_DEPTH,
		type ComponentDef,
		type FontCatalog,
		type LayoutNode,
		type ReadoutTextPart,
		type ResolvedTransform,
		type Scene,
		type TextStyle as LayoutTextStyle,
	} from 'engine-layout';
	import { onMount } from 'svelte';
	import { BitmapText, Container, Matrix, Text, TextStyle, type ColorSource } from 'pixi.js';
	import {
		bitmapFigureSpan,
		labelFit,
		normalizeBitmapFontMetrics,
		resolveBitmapFont,
		withTimesSign,
	} from 'pixi-svelte';
	import { dialRollFrame, placedDialRollStyle } from '$lib/editor/dialRollCanvas';
	import {
		ensureBitmapFont,
		ensureWebFont,
		fetchFontCatalog,
		type EditorFont,
	} from './fonts.client';
	import { createPixiSurface, type PixiSurface } from './sharedGl.client';
	import {
		childLocalTransform,
		composeWorldMatrix,
		matMul,
		repeaterPlaceholderGrid,
		repeaterBoxes,
		repeaterBoxInView,
		repeaterCountBoxes,
		inDepthSlice,
		instanceDef,
		type Affine,
		type DepthSlice,
		type RepeaterSourceMap,
		SCREEN_NEST,
		type ComponentNest,
	} from './editorCanvas.helpers';
	import {
		previewResolveTransform,
		previewText,
		previewVersion,
	} from './valuePreview.client.svelte';
	import { segmentPoseNodes } from '$lib/timeline/segmentPreview';
	import { segmentTimelines, segmentTimelinesVersion } from './segmentTimelines.client.svelte';

	interface Props {
		/** All doc scenes — the composite the 2D canvas + rig layer also draw. */
		scenes: Scene[];
		layoutType: import('engine-layout').LayoutType;
		/** Editor view transform — kept byte-identical with the 2D canvas + rig layer. */
		panX: number;
		panY: number;
		zoom: number;
		/**
		 * Resolve a node's WORLD transform exactly as the 2D canvas does (the canvas's
		 * `nodeTransform`, which folds in space-specific framing). The overlay maps that
		 * world transform to screen via `world*zoom + pan`, so a text node lands on the
		 * same spot the 2D canvas would draw it.
		 */
		worldTransformOf: (node: LayoutNode, scene: Scene) => ResolvedTransform;
		/** Editor-only: scene ids hidden from the composite. */
		hiddenSceneIds?: Set<string>;
		/** Editor-only: when set, render ONLY these scene ids (per-scene composite, so a
		 * scene's text z-orders with its own scene group instead of always on top). */
		sceneFilter?: Set<string> | null;
		/** Restrict this layer to a SUBSET of each filtered scene's top-level nodes — the ones a
		 * depth segment touches (see `depthSegments`). `null` ⇒ every node, the path a scene with no
		 * split always takes. */
		nodeFilter?: Set<string> | null;
		/** The depth segment this layer draws: a text inside a group or component that the split
		 * crosses is drawn only by the segment it falls in. `null` ⇒ the whole scene. */
		depthSlice?: DepthSlice | null;
		/** Bumped by "Reload art" — re-fetches the catalog + reloads fonts. */
		reloadToken?: number;
		/** Bumped on ANY property-panel edit (the page's `canvasRedrawNonce`). The
		 * overlay does NOT deep-track per-node `params`/`style`/`bind.props`, so a font
		 * (or text) edit on a component instance would otherwise not repaint until a full
		 * page reload — the 2D canvas already tracks this nonce, so mirror it here. */
		redrawNonce?: number;
		/** Monotonic font-load tally, folded into the 2D canvas's progress overlay. */
		onLoadingChange?: (counts: { started: number; settled: number }) => void;
		/** Reports which text NODE ids the overlay now renders with a real font, so the
		 * 2D canvas skips their `fillText` placeholder (no double-draw). */
		onReadyIdsChange?: (ids: Set<string>) => void;
		/** Reports each text node's MEASURED rendered size (local / pre-scale px), keyed by
		 * node id — so the 2D canvas's selection box + hit-test hug an auto-size text node's
		 * real glyphs (a boxed text reports its explicit box dims). */
		onMeasuredChange?: (sizes: Map<string, { w: number; h: number }>) => void;
		/** Project display name — the HUD game-name default shown when unset (matches
		 * what the game injects; not written to the doc). */
		projectGameName?: string | null;
		/** Open component's resolved params (Component Editor) — a HUD text anchor with
		 * a `preview.textParam` shows that param's value (caption/number) instead of its
		 * label. Empty/undefined in scene mode ⇒ the label fallback (parity). */
		componentParams?: Record<string, unknown>;
		/** Where the top-level nodes sit in the game's component nesting (see `ComponentNest`). */
		componentNest?: ComponentNest;
		/** Per-project component DEFAULTS by component id (§13.3) — the `projectDefaults`
		 * layer applied UNDER a placed instance's own params, so bound text resolves to what
		 * the game renders. Empty (the default) ⇒ every resolve passes `undefined` — parity. */
		componentDefaults?: Record<string, Record<string, unknown>>;
		/** Loaded project component defs, so the overlay can EXPAND a `componentInstance`'s
		 * tree (resolve its params + recurse into `def.root.children`) and own the text it
		 * draws — the same `componentMap` the 2D canvas uses. */
		componentMap?: Map<string, ComponentDef>;
		/** Per-source SAMPLE data for `repeater` placeholders (config-resolved), so the overlay expands
		 * the SAME per-box cards the 2D canvas draws — feeding each card its item count + values. Null /
		 * an absent source ⇒ the fixed fallback sample + def-default text (parity). */
		repeaterSources?: RepeaterSourceMap | null;
		/** The fixed window dims (§10.2) — a nested `canvas`-space node folds its
		 * `screenAnchor` against these, mirroring `<LayoutNodeView>` (`canvasSizes`). */
		frameWidth: number;
		frameHeight: number;
	}

	let {
		scenes,
		layoutType,
		panX,
		panY,
		zoom,
		worldTransformOf,
		hiddenSceneIds = new Set<string>(),
		sceneFilter = null,
		nodeFilter = null,
		depthSlice = null,
		reloadToken = 0,
		redrawNonce = 0,
		onLoadingChange,
		onReadyIdsChange,
		onMeasuredChange,
		projectGameName = null,
		componentParams,
		componentNest = SCREEN_NEST,
		componentDefaults = {},
		componentMap = new Map<string, ComponentDef>(),
		repeaterSources = null,
		frameWidth,
		frameHeight,
	}: Props = $props();

	/** Thousands-grouped integer — matches the 2D canvas / `ParamReadoutText`. */
	const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

	let host: HTMLDivElement | null = $state(null);
	/** Drawn through the editor's shared Pixi renderer, on demand (see `sharedGl.client.ts`). */
	let surface: PixiSurface | null = null;
	/** The world container — every text node is parented here at its screen position. */
	let world: Container | null = null;
	let ready = false;

	// Monotonic font-load tally (one font = one started + eventually one settled).
	let loadStarted = 0;
	let loadSettled = 0;
	function reportLoading(): void {
		onLoadingChange?.({ started: loadStarted, settled: loadSettled });
	}

	/** Catalog of the project's fonts, by unique id. Empty until fetched. Keyed by
	 * `id` (NOT `name`) so same-face variants all survive — a by-name map collapses
	 * them to one, leaving the others unresolvable → a system-font fallback. */
	let fontsById = new Map<string, EditorFont>();
	/** Font IDS whose load resolved (bitmap registered / web face added). Keyed by the
	 *  unique `id` so same-face variants track independently. */
	let loadedFonts = new Set<string>();
	/** Font ids whose load is in flight (so we kick each off exactly once). */
	const fontLoads = new Set<string>();

	/** Kick off a font load once; on success mark it loaded + trigger a rebuild. */
	function ensureFont(font: EditorFont): void {
		if (fontLoads.has(font.id)) return;
		fontLoads.add(font.id);
		loadStarted++;
		reportLoading();
		const done = (loaded: string | null): void => {
			loadSettled++;
			reportLoading();
			if (loaded) {
				loadedFonts.add(font.id);
				rebuild();
			}
		};
		if (font.kind === 'bitmap') void ensureBitmapFont(font).then(done);
		else void ensureWebFont(font).then(done);
	}

	/** Text node id → its pixi display object (BitmapText | Text), reused per id. */
	const objects = new Map<string, BitmapText | Text>();
	let readyIds = new Set<string>();
	function publishReady(ids: Set<string>): void {
		if (ids.size === readyIds.size && [...ids].every((id) => readyIds.has(id))) return;
		readyIds = ids;
		onReadyIdsChange?.(new Set(ids));
	}
	/** Last-published measured sizes — republish only on a real change (rebuild also runs on
	 * pan/zoom, where the local glyph sizes are identical), so the 2D canvas isn't churned. */
	let measuredSizes = new Map<string, { w: number; h: number }>();
	function publishMeasured(sizes: Map<string, { w: number; h: number }>): void {
		let same = sizes.size === measuredSizes.size;
		if (same) {
			for (const [k, v] of sizes) {
				const prev = measuredSizes.get(k);
				if (!prev || Math.abs(prev.w - v.w) > 0.5 || Math.abs(prev.h - v.h) > 0.5) {
					same = false;
					break;
				}
			}
		}
		if (same) return;
		measuredSizes = sizes;
		onMeasuredChange?.(new Map(sizes));
	}

	/** The engine's coded HUD text font (UiGameName / the logo `<Text>`), used as the
	 * editor's default so a HUD anchor without an explicit override still renders in a
	 * game-like font (the browser falls back to sans-serif if it isn't loaded). */
	const HUD_DEFAULT_FONT = 'proxima-nova';

	/** A normalized text target: a real `kind:'text'` node, OR a coded HUD text bind
	 * anchor (logo / game-name) — both render through the same PIXI path so the editor
	 * shows the real text. The `chain` is the node's full ancestor path within its scene
	 * (root-first, leaf-last) — the overlay composes its WORLD transform from it,
	 * identically to the 2D canvas. `key` (the chain's ids joined) is UNIQUE per rendered
	 * position, so two instances of one component (which share def-child node ids) get
	 * distinct pixi objects; `id` is the bare node id reported to `readyTextIds` (the 2D
	 * canvas's HUD-chip suppression keys on the bare id during instance expansion). */
	interface TextTarget {
		key: string;
		id: string;
		node: LayoutNode;
		scene: Scene;
		chain: LayoutNode[];
		text: string;
		style: Partial<DrawnTextStyle> | undefined;
		/** Effective text-box dims (§text-box model): the node's own `width`/`height` OR a
		 * `boxWidth`/`boxHeight` param bound on it (the parametric Text Box). Undefined ⇒
		 * auto-size. `autoFit` shrinks the font to the box height. `padding` insets the text
		 * from the box edges (drives the wrap width + alignment + auto-fit target). */
		boxWidth: number | undefined;
		boxHeight: number | undefined;
		padding: number | undefined;
		autoFit: boolean;
		/** Set on a HUD readout's Caption / Value part: which text it is and the instance params
		 * that style it, so the render reads them through `readoutTextLayout` like the game. */
		readout?: { part: ReadoutTextPart; params: Record<string, unknown> };
		/** Set on a placed Dial Roll's sample stop: its window's own frame inside the node. */
		rollFrame?: Affine;
	}

	/** Resolve a text node's effective box (bound `boxWidth`/`boxHeight`/`padding`/`autoFit`
	 * param, else the node's own transform width/height + `padding`/`autoFit`). Mirrors
	 * `LayoutNodeView`. */
	function textBoxOf(
		node: Extract<LayoutNode, { kind: 'text' }>,
		params: Record<string, unknown>,
	): {
		boxWidth: number | undefined;
		boxHeight: number | undefined;
		padding: number | undefined;
		autoFit: boolean;
	} {
		const bw = resolveBoundValue(node.paramBindings, 'width', params);
		const bh = resolveBoundValue(node.paramBindings, 'height', params);
		const bp = resolveBoundValue(node.paramBindings, 'padding', params);
		const baf = resolveBoundValue(node.paramBindings, 'autoFit', params);
		const t = resolveTransform(node, layoutType);
		return {
			boxWidth: typeof bw === 'number' ? bw : t.width,
			boxHeight: typeof bh === 'number' ? bh : t.height,
			padding: typeof bp === 'number' ? bp : node.padding,
			autoFit: typeof baf === 'boolean' ? baf : node.autoFit === true,
		};
	}

	/** Unique render-position key for a chain (its node ids joined) — see {@link TextTarget}. */
	function chainKey(chain: LayoutNode[]): string {
		return chain.map((n) => n.id).join('/');
	}

	/** Bound `text` for a text node (§13.4), mirroring the 2D canvas's `boundTextValue`:
	 * a numeric param formats thousands-grouped, a string passes through, no/other binding
	 * keeps the node's static `text`. `params` is the enclosing instance's resolved params
	 * (`instanceParams ?? componentParams`). */
	function boundTextValue(
		node: Extract<LayoutNode, { kind: 'text' }>,
		params: Record<string, unknown>,
	): string {
		const timeline = previewText(node);
		if (timeline !== undefined) return timeline;
		const value = resolveBoundValue(node.paramBindings, 'text', params);
		if (typeof value === 'number') return numberFormat.format(value);
		if (typeof value === 'string') return value;
		return fillTextParams(node.text, params);
	}

	/** Bound text STYLE overrides (fill/fontSize/fontFamily) for a text node, merged onto
	 * its static `style` — same fields + precedence as `LayoutNodeView`'s `resolvedStyle`
	 * and the 2D canvas's text block. Wrong-primitive binds are ignored (keep static). */
	function boundTextStyle(
		node: Extract<LayoutNode, { kind: 'text' }>,
		params: Record<string, unknown>,
	): DrawnTextStyle {
		const fill = resolveBoundValue(node.paramBindings, 'style.fill', params);
		const fontSize = resolveBoundValue(node.paramBindings, 'style.fontSize', params);
		const fontFamily = resolveBoundValue(node.paramBindings, 'style.fontFamily', params);
		const align = resolveBoundValue(node.paramBindings, 'style.align', params);
		const verticalAlign = resolveBoundValue(node.paramBindings, 'style.verticalAlign', params);
		const wordWrapWidth = resolveBoundValue(node.paramBindings, 'style.wordWrapWidth', params);
		const overrides: Partial<LayoutTextStyle> = boundTextOutline(node.paramBindings, params);
		if (typeof wordWrapWidth === 'number' && wordWrapWidth > 0)
			overrides.wordWrapWidth = wordWrapWidth;
		if (typeof fill === 'number') overrides.fill = fill;
		if (typeof fontSize === 'number') overrides.fontSize = fontSize;
		if (typeof fontFamily === 'string') overrides.fontFamily = fontFamily;
		if (typeof align === 'string') overrides.align = align as LayoutTextStyle['align'];
		if (typeof verticalAlign === 'string')
			overrides.verticalAlign = verticalAlign as LayoutTextStyle['verticalAlign'];
		// Base = the node's style with the active layoutType's per-ratio `style` override
		// merged on (`resolveOverrideTextStyle`), so an editor preview in portrait/tablet shows
		// the overridden font size/colour exactly as the game resolves it. `resolveOverrideTextStyle`
		// ALWAYS returns a FRESH object (never `node.style` by reference): the properties panel
		// mutates style fields in place (`node.style.fontFamily = …` + `markDirty()`, which does
		// NOT reassign `scenes`). `rebuild()` deep-reads `node.text` (so content edits reflect) but
		// only read `node.style` by reference before — so a font/size/colour edit was never a tracked
		// dependency and the overlay never rebuilt. The spread reads every field, making each an
		// $effect dependency so the edit re-runs `rebuild()`. Mirrors `LayoutNodeView`'s `resolvedStyle`.
		return drawnTextStyle(
			{ ...resolveOverrideTextStyle(node, layoutType), ...overrides },
			node.paramBindings,
			params,
		);
	}

	/** Caption a HUD text bind anchor shows: the resolved `preview.textParam` (decomposed
	 * readout part), else the author override, else the shared component default, else the
	 * node label. `params` is the enclosing instance's resolved params, so a placed
	 * `HudReadout`'s Caption reads its `label` ("BALANCE"), not the component name. */
	function hudAnchorTarget(
		n: Extract<LayoutNode, { kind: 'container' }> & { bind: NonNullable<LayoutNode['bind']> },
		sc: Scene,
		chain: LayoutNode[],
		params: Record<string, unknown>,
	): TextTarget {
		const ov = getHudTextOverride(n);
		// Instance font params (fontFamily/fontSize/fill) — the SAME source the game's coded
		// `HudCaption`/`HudValue` read (`stringParam('fontFamily')`, …). Without this the editor
		// previewed every placed HUD readout in the default font even when the author assigned a
		// (bitmap) family, so a bitmap-font readout looked right in-game but not in the editor.
		// Precedence mirrors the game: default ◁ instance param ◁ node-level `bind.props` override
		// (`ov`, the escape hatch the coded logo/game-name corners use — readout parts have none).
		const paramStyle: Partial<LayoutTextStyle> = {};
		if (typeof params.fontFamily === 'string') paramStyle.fontFamily = params.fontFamily;
		if (typeof params.fontSize === 'number') paramStyle.fontSize = params.fontSize;
		if (typeof params.fill === 'number') paramStyle.fill = params.fill;
		// A readout's Caption / Value read their own `caption*` / `value*` keys over the shared
		// ones, and may sit in a text box — the game's reading, not a second copy of it.
		const part = readoutPartOf(n.bind.component);
		const readout = part ? readoutTextLayout(part, params, undefined) : undefined;
		const style = readout
			? { ...readout.style, ...ov?.style }
			: { fontFamily: HUD_DEFAULT_FONT, ...paramStyle, ...ov?.style };
		const key = n.preview?.textParam;
		const paramText = key ? hudParamValue(params[key]) : null;
		const fallback =
			n.bind.component === 'HudGameName'
				? (projectGameName ?? defaultHudText(n.bind.component))
				: defaultHudText(n.bind.component);
		return {
			key: chainKey(chain),
			id: n.id,
			node: n,
			scene: sc,
			chain,
			text: paramText ?? ov?.text ?? fallback ?? n.label ?? '',
			style,
			// Only a readout text can be boxed; every other HUD bind anchor is a plain text.
			boxWidth: readout?.box?.width,
			boxHeight: readout?.box?.height,
			padding: readout?.box?.padding,
			autoFit: readout?.box?.autoFit ?? false,
			...(part ? { readout: { part, params } } : {}),
		};
	}

	/** A placed Dial Roll's sample stop: centred in its window and fitted to it, as the game's strip
	 *  prints a stop. `undefined` for a roll that draws on the dials. */
	function dialRollTarget(
		n: Extract<LayoutNode, { kind: 'container' }>,
		sc: Scene,
		chain: LayoutNode[],
		params: Record<string, unknown>,
	): TextTarget | undefined {
		const look = placedDialRollStyle(params, n.bind?.props as Record<string, unknown> | undefined);
		if (!look) return undefined;
		return {
			key: chainKey(chain),
			id: n.id,
			node: n,
			scene: sc,
			chain,
			text: dialRollSampleStop(look),
			style: {
				fontFamily: look.fontFamily,
				fontWeight: 'bold',
				fontSize: look.fontSize,
				fill: look.fill,
				stroke: { color: look.stroke, width: look.strokeWidth },
				align: 'center',
				verticalAlign: 'middle',
			},
			boxWidth: look.width,
			boxHeight: look.height,
			padding: undefined,
			autoFit: look.autoFit,
			rollFrame: dialRollFrame(look),
		};
	}

	/** A resolved param value as a HUD chip caption: number → formatted, non-empty string
	 * → as-is, engine-fed/unset → "0" (parity with the 2D canvas's `chipCaption`). */
	function hudParamValue(v: unknown): string | null {
		if (typeof v === 'number') return numberFormat.format(v);
		if (typeof v === 'string' && v !== '') return v;
		return '0';
	}

	/**
	 * Recursively collect every text target of a scene's tree — top-level text, text
	 * nested in containers, and text inside `componentInstance` expansions (params
	 * threaded the SAME way the 2D canvas's `drawComponentInstance` threads them). The
	 * overlay owns ALL of it (the 2D `fillText` path is gone). `chain` is the ancestor
	 * path so far (root-first); `params` is the enclosing instance's resolved params
	 * (`instanceParams ?? componentParams`), so bound text/style/HUD captions resolve.
	 */
	function collectTextTargets(
		nodes: LayoutNode[],
		sc: Scene,
		out: TextTarget[],
		chain: LayoutNode[],
		params: Record<string, unknown>,
		depth: number,
		stack: string[],
	): void {
		for (const n of nodes) {
			if (!previewResolveTransform(n, layoutType).visible) continue;
			const nextChain = [...chain, n];
			const here = inDepthSlice(
				depthSlice,
				nextChain.map((c) => c.id),
			);
			if (n.kind === 'text') {
				if (!here) continue;
				out.push({
					key: chainKey(nextChain),
					id: n.id,
					node: n,
					scene: sc,
					chain: nextChain,
					text: boundTextValue(n, params),
					style: boundTextStyle(n, params),
					...textBoxOf(n, params),
				});
			} else if (n.kind === 'container' && n.bind && n.preview?.style === 'text') {
				if (!here) continue;
				out.push(
					hudAnchorTarget(
						n as Extract<LayoutNode, { kind: 'container' }> & {
							bind: NonNullable<LayoutNode['bind']>;
						},
						sc,
						nextChain,
						params,
					),
				);
				// A HUD bind anchor renders as its own leaf text — its (empty) children carry
				// no separate text, so don't recurse.
			} else if (n.kind === 'container' && n.bind?.component === 'DialRollPart') {
				const target = here ? dialRollTarget(n, sc, nextChain, params) : undefined;
				if (target) out.push(target);
			} else if (n.kind === 'container') {
				collectTextTargets(n.children, sc, out, nextChain, params, depth, stack);
			} else if (n.kind === 'componentInstance') {
				const def = instanceDef(componentMap, n);
				if (!def || depth >= MAX_COMPONENT_DEPTH || stack.includes(def.id)) continue;
				// Resolve THIS instance's params (def defaults ◁ per-project defaults ◁ instance
				// overrides, with the active layoutType's per-ratio param override merged onto the
				// base, and the params it forwards from the enclosing instance on top) — the same
				// layers `drawComponentInstance` + the runtime resolve.
				const instanceParams = resolveComponentParams(
					def,
					forwardInstanceParams(n, resolveLayoutInstanceParams(n, layoutType), params),
					componentDefaults[def.id],
				);
				collectTextTargets(def.root.children, sc, out, nextChain, instanceParams, depth + 1, [
					...stack,
					def.id,
				]);
			} else if (n.kind === 'repeater' && isCountRepeater(n)) {
				// A count-mode repeater's segments: the SAME boxes (and settled poses) the canvas draws.
				const rt = resolveTransform(n, layoutType);
				const { boxes } = repeaterCountBoxes(
					n,
					componentMap,
					layoutType,
					rt.anchor?.x ?? 0,
					rt.anchor?.y ?? 0,
					componentDefaults,
					(def, inputs, p) => segmentPoseNodes(def, segmentTimelines(def.id), inputs, p),
				);
				for (const box of boxes) {
					if (depth >= MAX_COMPONENT_DEPTH || stack.includes(box.def.id)) continue;
					collectTextTargets(
						box.container.children,
						sc,
						out,
						[...nextChain, box.container],
						box.params,
						depth + 1,
						[...stack, box.def.id],
					);
				}
			} else if (n.kind === 'repeater') {
				// A repeater's per-box cards carry text (title/price/…). Expand the SAME synthetic boxes
				// the 2D canvas draws (`repeaterBoxes`) so the overlay renders each card's text at the
				// matching world position: the box container joins the chain (unique per box), then its
				// children recurse with the box's resolved params.
				const def = componentMap.get(n.componentId);
				if (!def || depth >= MAX_COMPONENT_DEPTH || stack.includes(def.id)) continue;
				const src = repeaterSources?.[n.source];
				const grid = repeaterPlaceholderGrid(n, { count: src?.count, def, layoutType });
				const rt = resolveTransform(n, layoutType);
				const boxes = repeaterBoxes(
					n,
					def,
					grid,
					src?.items ?? [],
					rt.anchor?.x ?? 0,
					rt.anchor?.y ?? 0,
					componentDefaults[def.id],
				);
				const top = -grid.h * (rt.anchor?.y ?? 0);
				for (const box of boxes) {
					if (!repeaterBoxInView(n, grid, top, box.container.y)) continue;
					collectTextTargets(
						box.container.children,
						sc,
						out,
						[...nextChain, box.container],
						box.params,
						depth + 1,
						[...stack, def.id],
					);
				}
			}
		}
	}

	/** Every text target of every non-hidden, in-filter scene — top-level AND nested. */
	function textTargets(): TextTarget[] {
		const out: TextTarget[] = [];
		for (const sc of scenes) {
			if (hiddenSceneIds.has(sc.id)) continue;
			if (sceneFilter && !sceneFilter.has(sc.id)) continue;
			const nodes = nodeFilter ? sc.nodes.filter((n) => nodeFilter.has(n.id)) : sc.nodes;
			// Top-level params source: the Component Editor's open-component params (so a
			// HUD `preview.textParam` resolves there); empty in the scene editor — parity.
			collectTextTargets(
				nodes,
				sc,
				out,
				[],
				componentParams ?? {},
				componentNest.depth,
				componentNest.stack,
			);
		}
		return out;
	}

	function toColor(fill: number | undefined): ColorSource {
		return fill ?? 0xffffff;
	}

	/** Build (or reuse) a BitmapText for a target whose font is a loaded bitmap font.
	 * `key` is the unique render-position key (the object-map key), not the bare node id. */
	function buildBitmap(
		key: string,
		text: string,
		style: Partial<LayoutTextStyle> | undefined,
		font: EditorFont,
	): BitmapText {
		const existing = objects.get(key);
		// Same descriptor correction the game applies in `pixi-svelte`'s <BitmapText> — a font
		// that under-reports its glyph box otherwise draws bigger here (and overlaps its own
		// lines) than in the game, so `fontSize` would mean two different things. Keyed by the
		// unique `id` (the `${id}-bitmap` cache key `loadCatalogBitmapFont` registered).
		normalizeBitmapFontMetrics(resolveBitmapFont(font.id));
		const obj = existing instanceof BitmapText ? existing : new BitmapText({ text });
		obj.text = text;
		obj.style = {
			fontFamily: font.id,
			fontSize: style?.fontSize ?? 24,
			align: style?.align ?? 'left',
			letterSpacing: style?.letterSpacing ?? 0,
			// Wrap to the box (the caller sets `wordWrapWidth` to the content width) so a boxed
			// bitmap font breaks at the box edge exactly like a web font (parity).
			...(style?.wordWrap
				? {
						wordWrap: true,
						wordWrapWidth: style.wordWrapWidth ?? 100,
						breakWords: style.breakWords ?? false,
					}
				: {}),
			// Colour the glyphs through `style.fill`, EXACTLY like the game's
			// `<BitmapText style={…} />`. A style object that omits `fill` makes PIXI
			// default it to BLACK, which multiplies the baked glyphs to black no matter
			// what `tint` is — that was the "all fonts render black" bug. `toColor` keeps
			// an unset fill white so the baked colour shows. No stroke/dropShadow on bitmap.
			fill: toColor(style?.fill),
		} as ConstructorParameters<typeof BitmapText>[0]['style'];
		// Leave the object tint neutral — the colour lives in `style.fill` (game parity),
		// not a separate multiply that would double-apply on a reused object.
		obj.tint = 0xffffff;
		return obj;
	}

	/** Build (or reuse) a regular Text for a web/system-font target. `key` is the unique
	 * render-position key (the object-map key), not the bare node id. */
	function buildText(key: string, text: string, style: Partial<DrawnTextStyle> | undefined): Text {
		const existing = objects.get(key);
		const obj =
			existing instanceof Text && !(existing instanceof BitmapText) ? existing : new Text({ text });
		obj.text = text;
		const s = style ?? {};
		const textStyle = new TextStyle({
			fontFamily: s.fontFamily ?? 'sans-serif',
			fontSize: s.fontSize ?? 24,
			fontWeight: (s.fontWeight ?? 'normal') as TextStyle['fontWeight'],
			fontStyle: s.fontStyle ?? 'normal',
			fill: toColor(s.fill),
			align: s.align ?? 'left',
			letterSpacing: s.letterSpacing ?? 0,
			lineHeight: s.lineHeight ?? 0,
			wordWrap: s.wordWrap ?? false,
			wordWrapWidth: s.wordWrapWidth ?? 100,
			breakWords: s.breakWords ?? false,
		});
		if (s.stroke) textStyle.stroke = { color: s.stroke.color, width: s.stroke.width };
		if (s.dropShadow) {
			textStyle.dropShadow = {
				color: s.dropShadow.color ?? 0x000000,
				alpha: s.dropShadow.alpha ?? 1,
				angle: s.dropShadow.angle ?? Math.PI / 4,
				blur: s.dropShadow.blur ?? 0,
				distance: s.dropShadow.distance ?? 4,
			};
		}
		if (s.tagStyles) textStyle.tagStyles = s.tagStyles as TextStyle['tagStyles'];
		obj.style = textStyle;
		return obj;
	}

	/** Destroy + drop the cached object for `key` (used on a Text↔BitmapText swap). */
	function dropObject(key: string): void {
		const existing = objects.get(key);
		if (!existing) return;
		existing.destroy();
		objects.delete(key);
	}

	/**
	 * Rebuild the overlay from the current targets — the SINGLE renderer for every
	 * `kind:'text'` node + HUD text anchor (top-level, nested, or inside a component
	 * instance). Each node's WORLD transform is composed from its ancestor chain the
	 * SAME way the 2D canvas's `ctx` stack does ({@link composeWorldMatrix}), then mapped
	 * to screen by the view matrix and applied via `setFromMatrix` + leaf `anchor` — so
	 * the text lands exactly where the canvas draws its sibling sprites, and matches the
	 * game runtime's container composition. A catalog bitmap/web font loads async; while
	 * loading the node renders IMMEDIATELY as a default `<Text>` (system fallback) and
	 * swaps to the real font on load — text never disappears. EVERY owned id is reported
	 * so the canvas's HUD chip / any 2D stand-in steps aside (no double-draw).
	 */
	function rebuild(): void {
		if (!ready || !surface || !world) return;
		const targets = textTargets();
		const seen = new Set<string>();
		const owned = new Set<string>();
		const measured = new Map<string, { w: number; h: number }>();
		// Editor view transform (world → screen): `[zoom, 0, 0, zoom, panX, panY]`, the
		// SAME mapping the 2D canvas applies (`translate(pan) · scale(zoom)`).
		const view: Affine = [zoom, 0, 0, zoom, panX, panY];

		for (const {
			key,
			id,
			node,
			scene,
			chain,
			text: targetText,
			style: targetStyle,
			readout,
			rollFrame,
			boxWidth: tBoxWidth,
			boxHeight: tBoxHeight,
			padding: tPadding,
			autoFit: tAutoFit,
		} of targets) {
			// Leaf transform (framed when it IS the top-level node, else pure-local). Computed
			// first because the TEXT BOX (`width`/`height`) rides on it and drives the style +
			// placement below.
			const topT = (top: LayoutNode) => worldTransformOf(top, scene);
			const childT = (child: LayoutNode) =>
				childLocalTransform(
					child,
					layoutType,
					scene.space,
					frameWidth,
					frameHeight,
					previewResolveTransform,
				);
			const leafT = chain.length === 1 ? topT(node) : childT(node);

			// A boxed text node wraps its glyphs to the box width + aligns them within it
			// (mirroring the runtime `<TextBox>` via the SAME shared helpers), so alignment is
			// visible and nothing stretches. A box-less node keeps its raw style (parity).
			// The target's box already resolves bound `boxWidth`/`boxHeight` params for a Text Box
			// component instance and a readout text's own box; other HUD anchors report undefined.
			// A readout text takes its anchor, align and edge offset from the game's own reading.
			const readoutLayout = readout
				? readoutTextLayout(readout.part, readout.params, leafT.anchor)
				: undefined;
			const rawStyle = readoutLayout
				? {
						...targetStyle,
						align: readoutLayout.style.align,
						verticalAlign: readoutLayout.style.verticalAlign,
					}
				: targetStyle;
			const anchorX = rollFrame ? 0.5 : (readoutLayout?.anchor.x ?? leafT.anchor?.x ?? 0);
			const anchorY = rollFrame ? 0.5 : (readoutLayout?.anchor.y ?? leafT.anchor?.y ?? 0);
			const boxW =
				(node.kind === 'text' || readout || rollFrame) && typeof tBoxWidth === 'number'
					? tBoxWidth
					: 0;
			const boxed = boxW > 0;
			const boxH = tBoxHeight;
			const pad = boxed ? Math.max(0, tPadding ?? 0) : 0;
			const contentW = textBoxContentWidth(boxW, pad);
			const autoFit = tAutoFit;
			// A boxed node with `wordWrap` on wraps its lines to the CONTENT width (box minus
			// padding) — the SAME rule the runtime `<TextBox>` applies — so lines break at the box
			// edge, not pixi's 100px default. Without wrap the object measures its real single-line
			// width and the placement offset below right/centre-aligns it inside the box.
			const style =
				boxed && rawStyle?.wordWrap ? { ...rawStyle, wordWrapWidth: contentW } : rawStyle;

			const font = findFont(
				{ prefix: '', fonts: [...fontsById.values()] } as FontCatalog,
				style?.fontFamily,
			);
			// A catalog font (bitmap OR web) needs an async load — kick it off, but DON'T
			// skip: render a default `<Text>` now (system fallback) so the node is never
			// blank, then this rebuild re-runs on load and swaps in the real font.
			const fontLoading = !!font && !loadedFonts.has(font.id);
			if (fontLoading && font) ensureFont(font);
			const useBitmap = !!font && !fontLoading && font.kind === 'bitmap';
			const rollFont = rollFrame && useBitmap && font ? resolveBitmapFont(font.id) : undefined;
			const text = withTimesSign(targetText, rollFont);

			// Object kind must match (Text vs BitmapText) — drop a stale one on a swap.
			const existing = objects.get(key);
			if (useBitmap && !(existing instanceof BitmapText)) dropObject(key);
			else if (!useBitmap && existing instanceof BitmapText) dropObject(key);

			seen.add(key);
			// The node stores a font REFERENCE (a catalog `id`). A bitmap font renders via
			// `buildBitmap` (keyed on `font.id`); a WEB font's `FontFace` is registered under
			// its family `name` (see `ensureWebFont`), so rewrite the ref → name for the
			// `<Text>` path — otherwise the browser can't resolve the id and falls back to a
			// system face. A system/unlisted family passes through unchanged.
			const buildAt = (fontSize: number): BitmapText | Text => {
				const s = { ...(style ?? {}), fontSize, ...(rollFont ? { stroke: undefined } : {}) };
				const webS = font && font.kind === 'web' ? { ...s, fontFamily: font.name } : s;
				return useBitmap && font ? buildBitmap(key, text, s, font) : buildText(key, text, webS);
			};
			const baseFontSize = style?.fontSize ?? 24;
			let obj = buildAt(baseFontSize);
			// Auto-fit: shrink the font until the block fits the box (width always; height too
			// when the box has one — a width-only box fits a too-long single line). The measure
			// resets the (possibly reused) object to scale 1 so `width/height` read the UNSCALED
			// glyph box, not last frame's baked view scale.
			// A Dial Roll fits and centres what its font draws, as the game's strip does.
			const figures = bitmapFigureSpan(rollFont);
			let figureDrop = 0;
			if (rollFrame) {
				obj.scale.set(1);
				obj.rotation = 0;
				const height = figures ? figures.height * baseFontSize : obj.height;
				const fit = autoFit
					? labelFit({ width: obj.width, height }, { width: boxW, height: boxH ?? height })
					: 1;
				if (fit < 1) obj = buildAt(baseFontSize * fit);
				figureDrop = (figures?.offset ?? 0) * baseFontSize * fit;
			} else if (boxed && autoFit) {
				const fitted = autoFitFontSize({
					measure: (fs) => {
						const o = buildAt(fs);
						o.scale.set(1);
						o.rotation = 0;
						return { width: o.width, height: o.height };
					},
					baseFontSize,
					boxWidth: boxW,
					boxHeight: boxH,
					padding: pad,
				});
				obj = buildAt(fitted);
			}
			if (obj.parent !== world) world.addChild(obj);

			// Measure the UNSCALED glyph box (reset scale first — a reused object still carries
			// last frame's view-baked matrix). A boxed node reports its explicit box dims so the
			// selection frame matches the box; an auto-size node reports the real glyph extent.
			obj.scale.set(1);
			obj.rotation = 0;
			const natW = obj.width;
			const natH = obj.height;
			// A Dial Roll's frame is its window (`dialRollWindow`), and two rolls share a part id.
			if (!rollFrame) measured.set(id, boxed ? { w: boxW, h: boxH ?? natH } : { w: natW, h: natH });

			// WORLD matrix from the ancestor chain (top-level framed via the canvas's
			// `nodeTransform`; nested nodes pure-local) → screen via the view matrix.
			const worldMat = composeWorldMatrix(chain, topT, childT);
			let m = matMul(view, worldMat);
			if (rollFrame) m = matMul(m, rollFrame);
			// Alpha multiplies down the whole chain like the canvas's globalAlpha.
			let alpha = 1;
			for (let i = 0; i < chain.length; i++) {
				const t = i === 0 ? topT(chain[i]) : childT(chain[i]);
				alpha *= t.alpha ?? 1;
			}
			if (rollFrame) {
				m = matMul(m, [1, 0, 0, 1, 0, -figureDrop]);
				obj.anchor.set(anchorX, anchorY);
			} else if (boxed) {
				// Box path: the box is placed by the NODE anchor (so the selection frame + render
				// agree); the glyphs align WITHIN it — horizontally via `style.align` across the
				// wrap width, vertically via the placement padding. Anchor-{0,0} object at the box
				// top-left + vpad, in the node's LOCAL frame so it scales / rotates with the node.
				const place = textBoxPlacement({
					boxWidth: boxW,
					boxHeight: boxH,
					padding: pad,
					anchorX,
					anchorY,
					align: rawStyle?.align,
					verticalAlign: rawStyle?.verticalAlign,
					measuredWidth: natW,
					measuredHeight: natH,
				});
				m = matMul(m, [1, 0, 0, 1, place.offsetX, place.offsetY]);
				obj.anchor.set(0, 0);
			} else {
				if (readoutLayout?.offsetX) m = matMul(m, [1, 0, 0, 1, readoutLayout.offsetX, 0]);
				obj.anchor.set(anchorX, anchorY);
			}
			obj.setFromMatrix(new Matrix(m[0], m[1], m[2], m[3], m[4], m[5]));
			obj.alpha = alpha;
			obj.visible = true;
			objects.set(key, obj);
			// Report the BARE node id (not the unique key): the 2D canvas's HUD-chip
			// suppression checks `readyTextIds.has(node.id)` during instance expansion.
			owned.add(id);
		}
		publishMeasured(measured);

		// Drop pixi objects whose render position was removed / hidden / unowned this pass.
		for (const [key, obj] of objects) {
			if (seen.has(key)) continue;
			obj.destroy();
			objects.delete(key);
		}
		publishReady(owned);
		surface.requestRender();
	}

	// Rebuild whenever the inputs that affect layout/content change. Svelte tracks
	// the reads inside `textTargets()` (scenes/nodes) plus the view transform here.
	$effect(() => {
		void scenes;
		void hiddenSceneIds;
		void sceneFilter;
		void nodeFilter;
		void depthSlice;
		void layoutType;
		void panX;
		void panY;
		void zoom;
		void componentParams;
		void componentDefaults;
		void componentMap;
		void frameWidth;
		void frameHeight;
		// Force a rebuild on any property-panel edit — the font/text/colour of a component
		// instance lives in per-node `params`/`bind.props`, which this effect does NOT
		// deep-track, so without the nonce a font change wouldn't repaint until reload.
		void redrawNonce;
		// A scrubbed value-binding test value moves / fades / hides text like any other node.
		void previewVersion();
		void segmentTimelinesVersion();
		rebuild();
	});

	// "Reload art": drop the catalog + loaded-font state so fonts re-resolve.
	let lastReloadToken = 0;
	$effect(() => {
		const tok = reloadToken;
		if (tok === lastReloadToken) return;
		lastReloadToken = tok;
		loadedFonts = new Set();
		fontLoads.clear();
		void fetchFontCatalog().then((cat) => {
			fontsById = cat.byId;
			rebuild();
		});
	});

	onMount(() => {
		if (!host) return;
		let disposed = false;
		// The surface re-sizes itself on every host resize (a side-panel drag resizes the host
		// without a window resize), so text never drifts off the 2D canvas.
		const s = createPixiSurface(host, window.devicePixelRatio || 1);
		void s.ready.then((ok) => {
			if (!ok || disposed) return;
			surface = s;
			world = new Container();
			s.stage.addChild(world);
			ready = true;
			void fetchFontCatalog().then((cat) => {
				fontsById = cat.byId;
				rebuild();
			});
		});
		return () => {
			disposed = true;
			ready = false;
			for (const obj of objects.values()) obj.destroy();
			objects.clear();
			s.destroy();
			surface = null;
			world = null;
		};
	});
</script>

<div bind:this={host} class="text-layer"></div>

<style>
	.text-layer {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		/* Input always reaches the 2D canvas underneath (selection/handles/drag). */
		pointer-events: none;
	}
</style>
