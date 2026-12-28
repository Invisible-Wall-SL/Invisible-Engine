import type {
	ComponentDef,
	ComponentInstanceNode,
	LayoutNode,
	LayoutType,
	TextStyle,
} from './types';

/**
 * Resolve a `componentInstance`'s effective params (§13.2 "param threading").
 * Merge precedence, low → high:
 *
 *   `def.params[i].default` (keyed by `.key`, when defined)
 *     ◁ `def.defaultInstanceParams` (the def's per-instance seed defaults, e.g. the
 *        Loading Bar's `tapToContinue: true` — SHARED overlay params NOT declared in
 *        `def.params`; see below)
 *     ◁ `projectDefaults` (the per-project component-defaults store, B3 — passed
 *        `undefined` by B1 callers)
 *     ◁ `instanceParams` (the {@link ComponentInstanceNode.params} overrides)
 *
 * `defaultInstanceParams` used to be applied ONLY when the editor DROPPED an instance
 * (written into `node.params`), NOT here — so a HAND-AUTHORED instance (a reference-layout
 * scaffold node, or any project seeded from one) never received it. That silently disabled
 * `LOADING_BAR_DEF`'s loading gate on every scaffolded/existing project, so a driven flow
 * stranded on the loading screen. Applying it here makes it a true RUNTIME default (its
 * documented intent — "the bar IS a flow-driven loading gate out of the box"), overridable by
 * a project default or an explicit instance param (clearing a toggle writes an explicit
 * `false`, which wins over the seed). Because a seed is invisible in a hand-authored doc, the
 * Scene Editor's instance panel shows the EFFECTIVE value (seed included), never the raw param.
 *
 * `undefined` values are SKIPPED at every layer, so a higher layer never erases a
 * lower default by carrying an explicit `undefined`. Pure + Svelte-free so both
 * the engine renderer and the editor canvas can reuse it.
 */
export function resolveComponentParams(
	def: ComponentDef,
	instanceParams?: Record<string, unknown>,
	projectDefaults?: Record<string, unknown>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const param of def.params ?? []) {
		if (param.default !== undefined) {
			out[param.key] = param.default;
		}
	}
	mergeDefined(out, def.defaultInstanceParams);
	mergeDefined(out, projectDefaults);
	mergeDefined(out, instanceParams);
	return out;
}

/**
 * A componentInstance's effective BASE params for a layoutType — the instance's own
 * {@link ComponentInstanceNode.params} with the per-layoutType {@link NodeOverride.params}
 * patch merged on top. The per-ratio-override analogue of `resolveTransform`, kept as its
 * own step so it composes with {@link resolveComponentParams} (def defaults ◁ project
 * defaults ◁ THIS) rather than duplicating that precedence.
 *
 * Returns `node.params` UNCHANGED (same reference) when there's no override for this
 * layoutType, so a doc that authored no per-ratio param is byte-identical to today (parity).
 * Used by the editor canvas (which resolves params synchronously per active layoutType); the
 * runtime `<ComponentInstance>` overlays the same override reactively (per-key getters) so it
 * re-resolves when the device rotates without re-running the init-stable structural reads.
 * Pure + Svelte-free so both surfaces share one merge.
 */
export function resolveLayoutInstanceParams(
	node: ComponentInstanceNode,
	layoutType: LayoutType,
): Record<string, unknown> | undefined {
	const override = node.overrides?.[layoutType]?.params;
	if (!override) return node.params;
	const out: Record<string, unknown> = { ...node.params };
	mergeDefined(out, override);
	return out;
}

/**
 * Every param map a componentInstance carries: its base {@link ComponentInstanceNode.params} and
 * each per-layoutType {@link NodeOverride.params} patch. A value set only in one ratio's patch is
 * still one the game reads ({@link resolveLayoutInstanceParams}), so whatever walks an instance's
 * params to ship or repair what they reference walks all of these. The maps are the node's own,
 * so a caller may rewrite values in place.
 */
export function instanceParamMaps(node: ComponentInstanceNode): Record<string, unknown>[] {
	const maps = [node.params, ...Object.values(node.overrides ?? {}).map((o) => o?.params)];
	return maps.filter((params): params is Record<string, unknown> => !!params);
}

/**
 * The field-path prefix through which a nested `componentInstance` takes a param from the instance
 * it sits in: `paramBindings['params.lightAt'] = 'lightAt_3'` gives this instance's `lightAt` the
 * ENCLOSING instance's `lightAt_3`. That key is a param the enclosing def declares, so each
 * placement of the enclosing component sets it like any other of its params.
 */
export const FORWARDED_PARAM_PREFIX = 'params.';

/** `[childKey, parentKey]` for every param `node` takes from its enclosing instance; empty when none. */
export function forwardedParams(node: LayoutNode): [string, string][] {
	const out: [string, string][] = [];
	for (const [field, parentKey] of Object.entries(node.paramBindings ?? {})) {
		if (!field.startsWith(FORWARDED_PARAM_PREFIX) || !parentKey) continue;
		const childKey = field.slice(FORWARDED_PARAM_PREFIX.length);
		if (childKey) out.push([childKey, parentKey]);
	}
	return out;
}

/**
 * A nested instance's own params with every forwarded one ({@link forwardedParams}) overlaid from
 * `outerParams`, the enclosing instance's resolved params. The forwarded value wins over the
 * instance's own (base or per-ratio) value, as any other param binding does; an `undefined` outer
 * value is skipped, so the instance's own value or its def default stands. Chains compose: each
 * level reads its own enclosing params. Returns `instanceParams` itself (same reference) when
 * nothing is forwarded, so an instance with no `params.*` binding resolves exactly as before.
 */
export function forwardInstanceParams(
	node: LayoutNode,
	instanceParams: Record<string, unknown> | undefined,
	outerParams: Record<string, unknown>,
): Record<string, unknown> | undefined {
	let out: Record<string, unknown> | undefined;
	for (const [childKey, parentKey] of forwardedParams(node)) {
		const value = outerParams[parentKey];
		if (value === undefined) continue;
		out ??= { ...instanceParams };
		out[childKey] = value;
	}
	return out ?? instanceParams;
}

/**
 * The runtime twin of {@link forwardInstanceParams}: on the params an instance provides to its
 * nodes, make each forwarded key a getter that reads the enclosing instance's param at READ time,
 * so a parent value that changes after mount (a per-ratio override, a live feed) reaches the
 * nested nodes. `own` is the instance's own value for a key, used while the parent's is
 * `undefined`. Configurable, so a live engine feed defined after it still takes its key.
 */
export function defineForwardedParams(
	provided: Record<string, unknown>,
	node: LayoutNode,
	outerParams: Record<string, unknown>,
	own: (key: string) => unknown,
): void {
	for (const [childKey, parentKey] of forwardedParams(node)) {
		Object.defineProperty(provided, childKey, {
			enumerable: true,
			configurable: true,
			get: () => {
				const value = outerParams[parentKey];
				return value !== undefined ? value : own(childKey);
			},
		});
	}
}

function mergeDefined(target: Record<string, unknown>, source?: Record<string, unknown>): void {
	if (!source) return;
	for (const [key, value] of Object.entries(source)) {
		if (value !== undefined) {
			target[key] = value;
		}
	}
}

/**
 * Look up the value a node FIELD PATH is bound to (§13.2). If
 * `paramBindings[fieldPath]` names a param key present in `params`, return that
 * value; otherwise `undefined` (the caller keeps its own static value). Pure — it
 * only walks the binding then the param map, never the node.
 */
export function resolveBoundValue(
	paramBindings: Record<string, string> | undefined,
	fieldPath: string,
	params: Record<string, unknown>,
): unknown {
	const paramKey = paramBindings?.[fieldPath];
	if (paramKey === undefined) return undefined;
	return params[paramKey];
}

/**
 * The weight and outline a text node takes from its bound params (`style.fontWeight`,
 * `style.stroke.color`, `style.stroke.width`): only what is set, so a node binding none, or an
 * instance setting none, keeps its own style. An outline needs a width above 0; its colour defaults
 * to black.
 */
export function boundTextOutline(
	paramBindings: Record<string, string> | undefined,
	params: Record<string, unknown>,
): Pick<TextStyle, 'fontWeight' | 'stroke'> {
	const out: Pick<TextStyle, 'fontWeight' | 'stroke'> = {};
	const weight = resolveBoundValue(paramBindings, 'style.fontWeight', params);
	if (typeof weight === 'string' && weight) out.fontWeight = weight;
	const width = resolveBoundValue(paramBindings, 'style.stroke.width', params);
	if (typeof width === 'number' && width > 0) {
		const color = resolveBoundValue(paramBindings, 'style.stroke.color', params);
		out.stroke = { color: typeof color === 'number' ? color : 0x000000, width };
	}
	return out;
}

/**
 * A text with the owning instance's values in it: `{title} pack` reads the param `title`. A name that
 * is no param, or has no value, stays as it is written.
 */
export function fillTextParams(text: string, params: Record<string, unknown>): string {
	if (!text.includes('{')) return text;
	return text.replace(/\{([\w.]+)\}/g, (mark, key: string) => {
		const value = params[key];
		return typeof value === 'string' || typeof value === 'number' ? String(value) : mark;
	});
}

/** A text style as Pixi takes it: {@link TextStyle.accent} is a tagged style there. */
export type DrawnTextStyle = Omit<TextStyle, 'accent'> & {
	tagStyles?: { a: { fill?: number; fontWeight?: TextStyle['fontWeight'] } };
};

/** The colours a text node takes from its bound params (`style.accent.fill`,
 *  `style.dropShadow.color`), in the shape Pixi draws. */
export function drawnTextStyle(
	{ accent, ...style }: TextStyle,
	paramBindings: Record<string, string> | undefined,
	params: Record<string, unknown>,
): DrawnTextStyle {
	const out: DrawnTextStyle = style;
	const glow = resolveBoundValue(paramBindings, 'style.dropShadow.color', params);
	if (out.dropShadow && typeof glow === 'number')
		out.dropShadow = { ...out.dropShadow, color: glow };
	if (accent) {
		const fill = resolveBoundValue(paramBindings, 'style.accent.fill', params);
		out.tagStyles = { a: { ...accent, ...(typeof fill === 'number' ? { fill } : {}) } };
	}
	return out;
}

/**
 * The keys of a component's params that drive a FONT — so the editor renders them
 * as a font dropdown (matching a text node's font field) instead of a free-text box.
 * A param is a font when ANY of:
 *  1. a text node binds its `style.fontFamily` to that param key (the "Expose text
 *     as params" flow + manual Font binds), OR
 *  2. its key is the engine's canonical font key `fontFamily` (a coded component —
 *     e.g. the HUD Readout — declares its font as `{ key: 'fontFamily', kind: 'font' }`
 *     in the bound-component catalog; `ComponentParam` has no `'font'` kind, so it is
 *     stored as a plain `string` and would otherwise miss the binding-only check), OR
 *  3. its `label` is `font` (the grouped label the expose flow stamps on the font param).
 * Pure + Svelte-free so both editors share one definition.
 */
export function fontParamKeysOf(def: ComponentDef | null | undefined): Set<string> {
	const set = new Set<string>();
	if (!def) return set;
	const walk = (n: LayoutNode): void => {
		if (n.kind === 'text') {
			const key = n.paramBindings?.['style.fontFamily'];
			if (key) set.add(key);
		} else if (n.kind === 'container') {
			for (const child of n.children) walk(child);
		}
	};
	walk(def.root);
	for (const p of def.params ?? []) {
		if (p.kind === 'string' && (p.key === 'fontFamily' || p.label === 'font')) set.add(p.key);
	}
	return set;
}

/**
 * Drop node `paramBindings` entries that reference a param key NOT declared in
 * `def.params` — an "orphan" binding, left behind when a param is deleted while a
 * node still binds a field to it (the bound field then silently can't be edited per
 * instance, because the param no longer exists to render a control). Mutates the
 * def's node tree in place; returns `true` if anything was removed. A binding to a
 * missing param is inert at runtime (`resolveBoundValue` finds nothing and the field
 * keeps its static value), so pruning it is loss-free and restores a clean,
 * self-consistent def. Pure + Svelte-free — shared by the editors + the save/load
 * normalizer so the invariant "no binding without its param" holds everywhere. A nested instance's
 * forwarding binding (`params.<key>`) names a param of this def too, so deleting that param drops
 * the forward and the instance falls back to its own value.
 */
export function pruneOrphanParamBindings(def: ComponentDef): boolean {
	const valid = new Set((def.params ?? []).map((p) => p.key));
	let changed = false;
	const walk = (n: LayoutNode): void => {
		if (n.paramBindings) {
			const next: Record<string, string> = {};
			for (const [field, key] of Object.entries(n.paramBindings)) {
				if (valid.has(key)) next[field] = key;
				else changed = true;
			}
			n.paramBindings = Object.keys(next).length ? next : undefined;
		}
		if (n.kind === 'container') for (const child of n.children) walk(child);
	};
	walk(def.root);
	return changed;
}
