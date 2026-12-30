import { BUILTIN_REGION } from './builtinRegions';
import { BUTTON_STATE_IMAGE_PARAMS } from './buttonStateImage';
import {
	HOLD_AND_WIN_VALUE_SOURCE_KEYS,
	HOLD_AND_WIN_VISIBILITY_SOURCE_KEYS,
	PLATFORM_JACKPOT_VALUE_SOURCE_KEYS,
	PLATFORM_JACKPOT_VISIBILITY_SOURCE_KEYS,
	TEXT_SOURCE_KEYS,
	VALUE_SOURCE_KEYS,
	VISIBILITY_SOURCE_KEYS,
	VISIBLE_SOURCE_NONE,
	type SignalScopeKind,
} from './componentCatalog';
import {
	INFO_RULE_BLOCK_HEIGHT,
	INFO_RULE_BLOCK_WIDTH,
	INFO_RULE_BODY_SIZE,
	INFO_RULE_HEADING_SIZE,
	INFO_RULE_ICON_SIZE,
	INFO_RULE_TEXT_WIDTH,
	INFO_RULE_TEXT_X,
} from './infoRuleCard';
import { kindCapabilities, type KindCapabilityConfig } from './kindCapabilities';
import { POT_SKIN_PARAMS } from './potSkin';
import { WHEEL_SKIN_PARAMS } from './wheelSkin';
import { FOIL_CARD_PARAMS, FOIL_LIGHT_PARAMS, FOIL_PACK_PARAMS } from './foilLook';
import { PACK_REVEAL_DEFAULTS, PACK_REVEAL_PARAMS } from './packRevealLook';
import {
	SM_ANY_STATE,
	type ComponentDef,
	type ComponentParam,
	type ContainerNode,
	type LayoutNode,
	type RectNode,
	type ValueBinding,
} from './types';

/**
 * Built-in component defs — the code path that makes a {@link ComponentDef}
 * available with no R2 doc (§14.1 / §14.2 B4.1). Symmetric with the built-in
 * GAME TEMPLATES (`templates/index.ts`): the launcher lists these as the
 * lowest-precedence layer (built-in ◁ shared R2 ◁ project R2), so every
 * project's Component Editor lists them and the scene editor can resolve an
 * instance even before anyone authors an R2 override. The game registers them
 * at boot via `registerComponents`.
 *
 * Svelte-free PLAIN DATA — re-exported from the bare `engine-layout` (type-only)
 * entry, so the launcher (which has no pixi-svelte) can import them.
 */

/**
 * `proxima-nova` — the font the coded HUD labels render (`UiLabel.svelte`
 * `baseStyle.fontFamily`). Used as the `fontFamily` param default so a
 * `HudReadout` placed in the editor previews — and later renders in-game —
 * with the same family the live HUD uses.
 */
const HUD_FONT_FAMILY = 'proxima-nova';

/** Mirrors `components-ui-pixi` `UI_BASE_FONT_SIZE` (`UI_BASE_SIZE 150 * 0.3`). */
const HUD_VALUE_FONT_SIZE = 45;
/** White (`constants-shared` `WHITE`), the coded label fill. */
const HUD_FILL = 0xffffff;
/**
 * The coded ticker tile's BOX — the size `HudTicker` draws its `UiSprite` at
 * (`UI_BASE_FONT_SIZE * 3 * 326/73` × `UI_BASE_FONT_SIZE * 3`). Exported because three
 * surfaces have to agree on it: the coded part, the editor's bound-component catalog (which
 * previews the Background at the size the GAME draws it — the chip stood in at a made-up
 * 240px) and an instance's `backgroundWidth`/`backgroundHeight` overrides, which fall back
 * to exactly these numbers.
 */
export const HUD_TILE_WIDTH = HUD_VALUE_FONT_SIZE * 3 * (326 / 73);
export const HUD_TILE_HEIGHT = HUD_VALUE_FONT_SIZE * 3;
/**
 * The readout's background TICKER width, rounded. Used as the default `alignWidth` — the box
 * the caption/value text aligns WITHIN — so `align: left`/`right` push the text to the
 * background's edges out of the box. A readout with a wider/narrower custom background
 * just overrides `alignWidth` to its own width.
 */
const HUD_ALIGN_WIDTH = Math.round(HUD_TILE_WIDTH);

/**
 * One readout text's own controls (`caption*` / `value*`), read by `readoutTextLayout`. They are
 * the Text Box's options under a prefix, because the two texts are coded parts rather than text
 * nodes and so cannot take `paramBindings`. None has a default: an instance that sets none draws
 * the plain text it always has. The box width falls back to `alignWidth` (the background's
 * width), so auto-fit alone keeps a long amount inside the background.
 */
function readoutTextParams(prefix: 'caption' | 'value', group: string): ComponentParam[] {
	return [
		{ key: `${prefix}Fill`, kind: 'color', group, label: 'fill' },
		{ key: `${prefix}FontSize`, kind: 'number', group, label: 'size' },
		{ key: `${prefix}FontFamily`, kind: 'string', group, label: 'font' },
		{
			key: `${prefix}FontWeight`,
			kind: 'string',
			group,
			label: 'font weight',
			options: ['normal', 'bold'],
		},
		{ key: `${prefix}StrokeColor`, kind: 'color', group, label: 'outline colour' },
		{
			key: `${prefix}StrokeWidth`,
			kind: 'number',
			group,
			label: 'outline width (blank = none)',
		},
		{
			key: `${prefix}Align`,
			kind: 'string',
			group,
			label: 'align',
			options: ['left', 'center', 'right'],
		},
		{
			key: `${prefix}VerticalAlign`,
			kind: 'string',
			group,
			label: 'vertical align (needs a box height)',
			options: ['top', 'middle', 'bottom'],
		},
		{
			key: `${prefix}BoxWidth`,
			kind: 'number',
			group,
			label: 'box width (blank = align width)',
		},
		{ key: `${prefix}BoxHeight`, kind: 'number', group, label: 'box height (blank = fit text)' },
		{ key: `${prefix}Padding`, kind: 'number', group, label: 'box padding (px)' },
		{ key: `${prefix}AutoFit`, kind: 'boolean', group, label: 'auto-fit font to box' },
	];
}

/**
 * The single parametric HUD readout (§14.1) — one def instanced three ways
 * (balance / win / bet) by its `source` param.
 *
 * SEPARATE CODED PARTS path (§14.3, owner-chosen 2026-06-09): `root` is a
 * local-space container whose THREE children each `bind` a small coded part —
 * `HudTicker` (Background tile), `HudCaption` (localized caption Text), `HudValue`
 * (currency value Text + count-up + bet tap) — all registered via
 * `registerBoundComponents`. The split keeps the PROVEN coded rendering (no new
 * format contract: the value part keeps the coded currency formatter), but makes
 * each part its OWN editable node the author can move / restyle / hide / delete,
 * with room to add new nodes around them. All three read the SAME params
 * (`source`/`label`/`fill`/`fontSize`/`fontFamily`/`countUp`/`value`) off the param
 * context that `<ComponentInstance>` provides — they flow through the context, not
 * via text `paramBindings`.
 *
 * The three children's positions RECREATE `UiLabel`'s stacked+tiled layout so the
 * live render is unchanged: tile at `y:-20`, caption at `y:0`, value at
 * `y:HUD_VALUE_FONT_SIZE` (45 = `UI_BASE_FONT_SIZE`), all `anchor {0.5,0}`.
 */
export const HUD_READOUT_DEF: ComponentDef = {
	id: 'hudReadout',
	name: 'HUD Readout',
	version: 4,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'hudReadout-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'hudReadout-bg',
				label: 'Background',
				kind: 'container',
				x: 0,
				y: -20,
				anchor: { x: 0.5, y: 0 },
				bind: { component: 'HudTicker' },
				// Tile ONLY (no caption/value text) — the caption + value are their own
				// sibling parts below, so this draws just the ticker background.
				preview: { w: HUD_TILE_WIDTH, h: HUD_TILE_HEIGHT, style: 'tile' },
				children: [],
			},
			{
				id: 'hudReadout-caption',
				label: 'Caption',
				kind: 'container',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0 },
				bind: { component: 'HudCaption' },
				// Editor preview shows the resolved `label` param ("BALANCE"), not "Caption".
				preview: { style: 'text', textParam: 'label' },
				children: [],
			},
			{
				id: 'hudReadout-value',
				label: 'Value',
				kind: 'container',
				x: 0,
				y: HUD_VALUE_FONT_SIZE,
				anchor: { x: 0.5, y: 0 },
				bind: { component: 'HudValue' },
				// Editor preview shows the resolved `value` (engine-fed; 0 until placed).
				preview: { style: 'text', textParam: 'value' },
				children: [],
			},
		],
	},
	params: [
		// The engine value feed this readout binds to — picked from the registered
		// sources (editor renders `options` as a dropdown), not typed by hand.
		{ key: 'source', kind: 'string', options: VALUE_SOURCE_KEYS },
		{ key: 'label', kind: 'string', default: 'BALANCE' },
		// SHARED style — the base applied to BOTH the Caption and Value texts. Each text
		// can override any of these independently through its own collapsible group below.
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'fontSize', kind: 'number', default: HUD_VALUE_FONT_SIZE },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY },
		{ key: 'countUp', kind: 'boolean', default: false },
		// PER-INSTANCE BACKGROUND — the `Background` part (the coded `HudTicker` tile).
		// `backgroundImage` swaps the coded rounded-rect tile for a picked atlas frame, through
		// the same `image`-kind region picker the button's state frames use. It is a PARAM, not
		// another `bind.props` tile knob, precisely so it resolves per PLACED INSTANCE: balance
		// / win / bet can each carry their own art without forking the def (the tile knobs —
		// texture key / outline / corner radius — style the DEF, hence every instance of it).
		// Unset ⇒ the coded tile renders exactly as before (parity). `backgroundTint` multiplies
		// whichever of the two draws. A picked frame sizes by `aspectBox`: blank ⇒ its natural
		// size, ONE of the pair ⇒ the other follows the frame's ratio, both ⇒ that exact box. Only
		// the coded tile falls back to `HUD_TILE_WIDTH` × `HUD_TILE_HEIGHT` — forcing custom art
		// into that 326:73 ratio squashed whatever the author picked, which is also why `alignWidth`
		// exists.
		{ key: 'backgroundImage', kind: 'image', group: 'Background', label: 'image' },
		{ key: 'backgroundTint', kind: 'color', group: 'Background', label: 'tint' },
		{
			key: 'backgroundWidth',
			kind: 'number',
			group: 'Background',
			label: 'width (blank = image size)',
		},
		{
			key: 'backgroundHeight',
			kind: 'number',
			group: 'Background',
			label: 'height (blank = image size)',
		},
		// PER-TEXT overrides (v2) — the readout draws two texts (Caption + Value) as
		// separate coded parts (`HudCaption`/`HudValue`); these let each be styled on its
		// own. NO default so an unset field INHERITS the shared style above (the coded
		// parts read `caption*`/`value*` ?? the shared key ?? the coded base). `group`
		// renders each set as a collapsible section in the instance editor; `label:'font'`
		// makes the family field a font dropdown (see `fontParamKeysOf`). Each set also
		// carries the Text Box's options (v4) — weight, outline, and a box with auto-fit.
		...readoutTextParams('caption', 'Caption'),
		...readoutTextParams('value', 'Value'),
		// The box (px) the caption/value text aligns WITHIN — `align: left`/`right`
		// push the text to this box's edges (centred on the readout origin), so it hugs
		// the background with no manual positioning. Defaults to the coded ticker width;
		// override to a custom background's width. `align` unset ⇒ inherit the node's
		// manual transform anchor (back-compat), and `alignWidth` is ignored.
		{ key: 'alignWidth', kind: 'number', default: HUD_ALIGN_WIDTH, label: 'align width (px)' },
		{ key: 'value', kind: 'number', engineProvided: true },
	],
};

/** Mirrors `components-ui-pixi` `UI_BASE_SIZE` — the coded button frame's square px. */
const BUTTON_BASE_SIZE = 150;
/** `UiButton`'s label size (`UI_BASE_FONT_SIZE 45 * 0.9`). */
const BUTTON_FONT_SIZE = 40.5;

/**
 * The single parametric HUD button (§16.2) — one def instanced per HUD button
 * (spin/bet, menu, buy-bonus, auto-spin, turbo, bet +/−) by its `action` param.
 * The button analogue of {@link HUD_READOUT_DEF}: where the readout binds a
 * `value`, the button binds an `action`.
 *
 * SEPARATE CODED PARTS path (§16.2, owner-chosen 2026-06-09, mirroring B5's §14.3):
 * `root` is a local-space container whose TWO children each `bind` a small coded
 * part — `ButtonFrame` (the `UiSprite` tile AND the hit area: variant bg, active
 * border, disabled-grey, tint, `onpointerup` → the action) and `ButtonLabel` (the
 * localized icon/label `Text`) — both registered via `registerBoundComponents`. The
 * split keeps the PROVEN coded rendering but makes each part its OWN editable node
 * the author can move / restyle / hide / delete. Both read the SAME params off the
 * param context that `<ComponentInstance>` provides — they flow through the context,
 * not via text `paramBindings`.
 *
 * Both children RECREATE `UiButton`'s centred layout so the live render is unchanged:
 * frame and label both at `x:0,y:0`, anchor `{0.5,0.5}` — the label sits centred over
 * the frame, exactly as `UiButton` stacks its `UiSprite` and `Text` (both `{...center}
 * anchor={0.5}`).
 *
 * `disabled`/`active` are `engineProvided` (the action feed's `disabled`/`active`
 * stores arrive via `registerComponentActions` in B6.2); `action` is the behaviour
 * binding the engine resolves to an `onpress`. No HUD references this def yet (B6.1
 * is def + parts + registration only), so the game renders byte-identically.
 */
export const BUTTON_DEF: ComponentDef = {
	id: 'button',
	name: 'Button',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'button-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'button-frame',
				label: 'Frame',
				kind: 'container',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				bind: { component: 'ButtonFrame' },
				preview: { w: BUTTON_BASE_SIZE, h: BUTTON_BASE_SIZE, style: 'button' },
				children: [],
			},
			{
				id: 'button-label',
				label: 'Label',
				kind: 'container',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				bind: { component: 'ButtonLabel' },
				preview: { style: 'text' },
				children: [],
			},
		],
	},
	params: [
		{ key: 'action', kind: 'string' },
		{ key: 'icon', kind: 'string' },
		{ key: 'label', kind: 'string' },
		// The button's already-declared look (`UiButton`): dark/light bg + text.
		{ key: 'variant', kind: 'string', default: 'dark', options: ['dark', 'light'] },
		{ key: 'tint', kind: 'color', default: HUD_FILL },
		{ key: 'fontSize', kind: 'number', default: BUTTON_FONT_SIZE },
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY },
		// Per-state background IMAGES (atlas frame names — `kind: 'image'` renders the
		// editor's region picker). `ButtonFrame` swaps its bg by interaction state:
		// `image` is the resting look, `imageSelected` shows while the engine `active`
		// flag is on, `imageDisabled` is the downstate (engine `disabled` flag), a missing
		// `imagePressed` falls back to `imageHover` then `image`, and while the engine
		// `spinning` flag is on the button renders `imageSpinning` (rotated) — the live
		// SLAM-STOP frame — with its own `imageSpinningHover`/`imageSpinningPressed`
		// feedback (each falling back to `imageSpinning`). All absent ⇒ the coded variant
		// tile renders unchanged (parity). DERIVED from the shared source-of-truth so this
		// def, the picker (`BUTTON_STATE_PARAMS`) and the cascade key list can't drift.
		...BUTTON_STATE_IMAGE_PARAMS.map((p): ComponentParam => ({
			key: p.key,
			kind: 'image',
			group: 'State images',
			label: p.label,
		})),
		{ key: 'disabled', kind: 'boolean', engineProvided: true },
		{ key: 'active', kind: 'boolean', engineProvided: true },
		{ key: 'spinning', kind: 'boolean', engineProvided: true },
	],
};

/** The default `textBox` body size — readable at HUD scale without dwarfing it. */
const TEXT_BOX_FONT_SIZE = 32;

/**
 * §text-box model, as PER-INSTANCE component params — the bindings a text node needs so an
 * author can give it a fixed box (`boxWidth`/`boxHeight`/`padding`), align the glyphs inside it
 * and auto-shrink the font to stay in it. Declared ONCE ({@link TEXT_BOX_LAYOUT_PARAMS} is the
 * matching control list) because every text-bearing component wants the same thing, and the two
 * halves are useless apart: params without bindings render controls wired to nothing.
 *
 * `LayoutNodeView` / `EditorTextLayer` resolve these off the node, so a component only has to
 * declare them — the box math itself is shared (`textBoxLayout.ts`).
 */
const TEXT_BOX_LAYOUT_BINDINGS: Record<string, string> = {
	'style.align': 'align',
	'style.verticalAlign': 'verticalAlign',
	width: 'boxWidth',
	height: 'boxHeight',
	padding: 'padding',
	autoFit: 'autoFit',
};

/**
 * A text node's weight and outline as per-instance params. None has a default, so a Text Box that
 * sets none draws exactly as before; the Hold and Win banner screens set all three to match the
 * coded banner (Arial bold, black outline).
 */
const TEXT_OUTLINE_BINDINGS: Record<string, string> = {
	'style.fontWeight': 'fontWeight',
	'style.stroke.color': 'strokeColor',
	'style.stroke.width': 'strokeWidth',
};

const TEXT_OUTLINE_PARAMS: ComponentParam[] = [
	{ key: 'fontWeight', kind: 'string', options: ['normal', 'bold'], label: 'font weight' },
	{ key: 'strokeColor', kind: 'color', label: 'outline colour' },
	{ key: 'strokeWidth', kind: 'number', label: 'outline width (blank = none)' },
];

/**
 * The editor controls for {@link TEXT_BOX_LAYOUT_BINDINGS}. Unset `boxWidth` ⇒ no box ⇒ the text
 * auto-sizes exactly as it did before (parity), so these are additive on any component.
 *
 * `align`/`verticalAlign` take DEFAULTS because inside a box they decide where the block sits, and
 * unset means "left/top". A component whose text node is anchor-centred (the Info Bar's message,
 * centred on its plaque) must default to `center`/`middle`, or merely giving it a box width would
 * shove the text to the box's left edge — the author ticks one box and the text jumps.
 */
function textBoxLayoutParams(
	defaults: { align?: string; verticalAlign?: string } = {},
): ComponentParam[] {
	return [
		{
			key: 'align',
			kind: 'string',
			options: ['left', 'center', 'right'],
			label: 'align',
			...(defaults.align ? { default: defaults.align } : {}),
		},
		{
			key: 'verticalAlign',
			kind: 'string',
			options: ['top', 'middle', 'bottom'],
			label: 'vertical align',
			...(defaults.verticalAlign ? { default: defaults.verticalAlign } : {}),
		},
		{ key: 'boxWidth', kind: 'number', label: 'box width (blank = fit text)' },
		{ key: 'boxHeight', kind: 'number', label: 'box height (blank = fit text)' },
		{ key: 'padding', kind: 'number', label: 'box padding (px)' },
		{
			key: 'autoFit',
			kind: 'boolean',
			default: false,
			label: 'auto-fit font to box (needs a box width)',
		},
	];
}

/**
 * The single reusable TEXT BOX (§18) — ONE def for every text field in a game.
 * Its `text` param is a literal string OR a localization key (the engine's
 * registered text resolver translates known keys at render — see
 * `registerTextResolver`), and its optional `source` param binds the SAME
 * instance to a live engine value feed (clock/balance/player name/…): when a
 * source is registered, `<ComponentInstance>` overrides the `text` param with
 * the live value — numbers route through the formatted/count-up readout path,
 * strings render as text. So static captions, localized labels and dynamic
 * readouts are all instances of this one component, restyled per instance via
 * the font/size/fill params.
 */
export const TEXT_BOX_DEF: ComponentDef = {
	id: 'textBox',
	name: 'Text Box',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'textBox-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'textBox-text',
				label: 'Text',
				kind: 'text',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Text',
				style: { fontFamily: HUD_FONT_FAMILY, fontSize: TEXT_BOX_FONT_SIZE, fill: HUD_FILL },
				paramBindings: {
					text: 'text',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'fill',
					...TEXT_OUTLINE_BINDINGS,
					// Text-box layout (§text-box model): a boxWidth turns the node into a fixed box
					// the glyphs align inside (H via align across width, V via verticalAlign across
					// height), auto-shrinking the font when autoFit — per instance. Unset boxWidth ⇒
					// auto-size (byte-identical to a plain readout — parity).
					...TEXT_BOX_LAYOUT_BINDINGS,
				},
			},
		],
	},
	params: [
		{ key: 'text', kind: 'string', default: 'Text', label: 'text (or localization key)' },
		{ key: 'source', kind: 'string', options: TEXT_SOURCE_KEYS, label: 'live value source' },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY },
		{ key: 'fontSize', kind: 'number', default: TEXT_BOX_FONT_SIZE },
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'countUp', kind: 'boolean', default: false },
		...TEXT_OUTLINE_PARAMS,
		// No alignment defaults: a Text Box is placed by its own anchor, and its historical
		// unset-align behaviour is the parity baseline for every already-authored instance.
		...textBoxLayoutParams(),
		{ key: 'value', kind: 'number', engineProvided: true },
	],
};

/**
 * The free-spin counter panel (`apps/lines` `FreeSpinCounter.svelte`) as an
 * editor-visible/editable component (mirrors the §14.3 HUD-readout decomposition).
 * This is the LIVE in-game render: the `freeSpinCounter` scene carries a
 * `componentInstance` of this def (`referenceLayouts/lines.ts`, Borut's editor
 * doc), fed `value` from the game's `freeSpins` string source and gated on the
 * `freeSpinCounterShow` bool source. The coded `FreeSpinCounter` stays registered
 * as a fallback but is no longer referenced by the reference layouts.
 *
 * PLAIN-NODE path (NOT the HUD's separate-coded-parts path): `root` is a
 * local-space container with three EDITOR-NATIVE children —
 * - a real `kind:'sprite'` Frame (`Frame_FSCounter.png`), sized to the coded panel
 *   (`SYMBOL_SIZE*2` wide at the 824/622 ratio), which renders directly in the
 *   editor and stays draggable/resizable with no coded part;
 * - a `kind:'text'` Caption ("FREE SPIN", static);
 * - a `kind:'text'` Value bound (`paramBindings.text → 'value'`) to the
 *   engine-fed string source, so it shows "X OF Y" verbatim.
 *
 * Why plain text over reusing `HudCaption`/`HudValue`: `HudValue` is hardwired to a
 * NUMERIC currency formatter so it can't render the "X OF Y" string at all, whereas
 * plain text nodes are fully editor-native + directly editable (the owner-preferred
 * path) and correctly express the string value. The `gold` bitmap font renders at
 * parity because `LayoutNodeView`'s text path now emits `<BitmapText>` for any
 * `style.fontFamily` the boot-registered font catalog marks as a bitmap font (§9.4),
 * exactly as the coded `FreeSpinCounter` did.
 */
const FS_PANEL_RATIO = 824 / 622;
/** Coded panel width (`SYMBOL_SIZE*2`, SYMBOL_SIZE = 120). */
const FS_PANEL_WIDTH = 240;
/** Coded panel height (`width / ratio`). */
const FS_PANEL_HEIGHT = FS_PANEL_WIDTH / FS_PANEL_RATIO;
/** Coded label size (`SYMBOL_SIZE * 0.275`). */
const FS_FONT_SIZE = 33;
/** The bitmap font the coded counter renders (`<BitmapText fontFamily='gold'>`). */
const FS_FONT_FAMILY = 'gold';

export const FREE_SPIN_COUNTER_DEF: ComponentDef = {
	id: 'freeSpinCounter',
	name: 'Free-Spin Counter',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'freeSpinCounter-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'freeSpinCounter-frame',
				label: 'Frame',
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0, y: 0 },
				assetKey: BUILTIN_REGION.freeSpinCounterFrame,
				region: BUILTIN_REGION.freeSpinCounterFrame,
				width: FS_PANEL_WIDTH,
				height: FS_PANEL_HEIGHT,
				// Bind the frame texture to the `frameImage` param so the author can swap the
				// panel art per instance (region picker) WITHOUT forking a project copy — the
				// reason a custom frame previously needed one. Default `Frame_FSCounter.png`
				// (bare name) resolves to the game-bundled frame ⇒ parity; a picked editor-art
				// region (`<sheet>::<region>`) resolves scoped via `LayoutNodeView`'s spriteRef.
				paramBindings: { region: 'frameImage' },
			},
			{
				id: 'freeSpinCounter-caption',
				label: 'Caption',
				kind: 'text',
				x: FS_PANEL_WIDTH * 0.5,
				y: FS_PANEL_HEIGHT * 0.48 - FS_FONT_SIZE,
				anchor: { x: 0.5, y: 0 },
				text: 'FREE SPIN',
				style: { fontFamily: FS_FONT_FAMILY, fontSize: FS_FONT_SIZE, fill: HUD_FILL },
				paramBindings: {
					text: 'label',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'fill',
				},
				// Editor preview shows the resolved `label` param ("FREE SPIN").
				preview: { style: 'text', textParam: 'label' },
			},
			{
				id: 'freeSpinCounter-value',
				label: 'Value',
				kind: 'text',
				x: FS_PANEL_WIDTH * 0.5,
				y: FS_PANEL_HEIGHT * 0.48,
				anchor: { x: 0.5, y: 0 },
				text: '0 OF 0',
				style: { fontFamily: FS_FONT_FAMILY, fontSize: FS_FONT_SIZE, fill: HUD_FILL },
				paramBindings: {
					text: 'value',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'fill',
				},
				// Editor preview shows the engine-fed "X OF Y" value.
				preview: { style: 'text', textParam: 'value' },
			},
		],
	},
	params: [
		// The engine value feed this counter binds to — picked from the registered
		// sources (the `freeSpins` composed-string source the game registers).
		{ key: 'source', kind: 'string', options: VALUE_SOURCE_KEYS },
		// The engine visibility feed this counter binds to: when set to a registered
		// boolean source (`freeSpinCounterShow`, true only during free spins) the whole
		// instance hides while that source is false. DEFAULTS to `freeSpinCounterShow` —
		// a free-spin counter that's always visible is almost never what's wanted, so the
		// natural gate is the out-of-the-box behaviour (all games register that feed); an
		// instance can clear it to render the counter ungated. `options` makes the editor
		// render a dropdown (pick the feed) instead of an undiscoverable free-text box.
		// NOTE: this gates the panel children: frame/caption/value.
		{
			key: 'visibleSource',
			kind: 'string',
			options: VISIBILITY_SOURCE_KEYS,
			default: 'freeSpinCounterShow',
		},
		{ key: 'label', kind: 'string', default: 'FREE SPIN' },
		// The panel frame texture — pick a region from the project's atlases/sheets to
		// use a custom frame (e.g. a WANTED poster) on the BUILT-IN counter, so a custom
		// frame no longer requires forking a project copy. Default = the game-bundled
		// `Frame_FSCounter.png` (parity).
		{
			key: 'frameImage',
			kind: 'image',
			default: BUILTIN_REGION.freeSpinCounterFrame,
			label: 'frame image',
		},
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'fontSize', kind: 'number', default: FS_FONT_SIZE },
		{ key: 'fontFamily', kind: 'string', default: FS_FONT_FAMILY },
		// Engine-fed "X OF Y" string (the `freeSpins` source); a `string` value so it
		// renders verbatim through the text path, not the numeric readout.
		{ key: 'value', kind: 'string', engineProvided: true },
	],
};

/** The default info-bar body size — readable over the reels without dwarfing them. */
const INFO_BAR_FONT_SIZE = 36;
/**
 * Gold (`MessageToast` `.win` fill `#ffe9a8`) — the colour the toast used for win
 * lines, the common case the bar shows ("You win $1.00 with 2 Bananas").
 */
const INFO_BAR_FILL = 0xffe9a8;

/**
 * The transient info / win bar (§18) — the editor-native, placeable replacement for
 * the coded HTML `MessageToast` (`components-ui-html`, a CSS pill the scene editor
 * can't touch). Mirrors the §14.3 free-spin-counter decomposition: a coded overlay
 * re-homed as a `componentInstance` so the author owns its position, size, font,
 * font-size and colour from the scene editor, fed by an engine source + gated on a
 * visibility source.
 *
 * PLAIN-NODE path (NOT the HUD's separate-coded-parts path), like
 * {@link FREE_SPIN_COUNTER_DEF}: `root` is a local-space container with two
 * EDITOR-NATIVE children, both centred at the origin so they overlay —
 * - a real `kind:'sprite'` Background whose `region`/`tint` bind to the author-picked
 *   `background` image param (the pill/plaque atlas frame; §13.2 sprite param binding,
 *   `LayoutNodeView`). Absent ⇒ the sprite resolves no texture and the bar renders
 *   text-only — no crash, so the asset isn't a blocker to start;
 * - a `kind:'text'` Message bound (`paramBindings.text → 'value'`) to the engine-fed
 *   STRING source, so it renders the toast text verbatim (a `string` value routes
 *   through the `<Text>`/`<BitmapText>` path, never the numeric readout).
 *
 * The GAME feeds it via `registerComponentValues({ message: textSource(() =>
 * stateMessage.current?.text ?? '') })` and gates it via
 * `registerComponentVisibility({ messageShow: boolSource(() => !!stateMessage.current)
 * })` — the same `showMessage` state the HTML toast read, so the existing auto-clear
 * timer hides the bar exactly as before. Per-`kind` recolour (info/win/warn) is a
 * later follow-on; this uses one authored `fill` (gold, the win look).
 */
export const INFO_BAR_DEF: ComponentDef = {
	id: 'infoBar',
	name: 'Info Bar',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'infoBar-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'infoBar-bg',
				label: 'Background',
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				// No static texture: the author picks the pill/plaque frame via the `background`
				// image param (region picker), which drives `region` below. `tint` recolours
				// it. Empty static `assetKey` + no picked frame ⇒ no texture resolves ⇒ the bar
				// renders text-only (no crash), so the asset isn't a blocker to start.
				assetKey: '',
				paramBindings: { region: 'background', tint: 'tint' },
				// Editor preview hint: a tile so the slot reads as a background even before a
				// frame is picked.
				preview: { w: INFO_BAR_FONT_SIZE * 14, h: INFO_BAR_FONT_SIZE * 2.4, style: 'tile' },
			},
			{
				id: 'infoBar-text',
				label: 'Message',
				kind: 'text',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				// Sample text for the EDITOR only (the engine feeds the real string through
				// `paramBindings.text`). Kept in step with the Invisible Win Text defaults, so the
				// editor previews a sentence the game can actually say.
				text: 'You win $1.00 with 2 Bananas',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: INFO_BAR_FONT_SIZE,
					fill: INFO_BAR_FILL,
				},
				paramBindings: {
					text: 'value',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'fill',
					// Text-box layout (§text-box model), the SAME per-instance box the Text Box
					// exposes — the bar's line is engine-fed and LOCALIZED, so a translation is
					// routinely longer than the English the plaque was drawn for. Set `boxWidth`
					// to the plaque's inner width + `autoFit` and the message shrinks to stay
					// inside the frame instead of spilling past its ends. Unset ⇒ auto-size
					// (byte-identical to the old bar — parity).
					...TEXT_BOX_LAYOUT_BINDINGS,
				},
				// Editor preview shows the engine-fed message string.
				preview: { style: 'text', textParam: 'value' },
			},
		],
	},
	params: [
		// The engine value feed the bar binds to — defaults to the `message` string source
		// (the `showMessage` toast feed). Picked from the registered sources dropdown.
		{ key: 'source', kind: 'string', options: VALUE_SOURCE_KEYS, default: 'message' },
		// The engine visibility feed: DEFAULTS to `messageShow` (true only while a message
		// is active), so the bar appears only when there's something to say — an
		// always-visible info bar is almost never wanted. Clear it to render ungated.
		{
			key: 'visibleSource',
			kind: 'string',
			options: VISIBILITY_SOURCE_KEYS,
			default: 'messageShow',
		},
		// The pill/plaque background frame (atlas region) + its tint.
		{ key: 'background', kind: 'image', group: 'Background', label: 'background frame' },
		{ key: 'tint', kind: 'color', default: HUD_FILL, group: 'Background' },
		{ key: 'fill', kind: 'color', default: INFO_BAR_FILL },
		{ key: 'fontSize', kind: 'number', default: INFO_BAR_FONT_SIZE },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY },
		// The message line is engine-fed and LOCALIZED — a translation is routinely longer than
		// the English the plaque art was drawn for, so the bar needs the box + auto-fit knobs to
		// keep the text inside its frame. Centred by default: the message node is anchor-centred
		// on the plaque, so setting a box width alone must not shift the text off-centre.
		...textBoxLayoutParams({ align: 'center', verticalAlign: 'middle' }),
		// Engine-fed message string (the `message` source); a `string` value so it renders
		// verbatim through the text path, not the numeric readout.
		{ key: 'value', kind: 'string', engineProvided: true },
	],
};

/** The coded splash logo (`apps/lines` `LoadingScreen.svelte` `RigProvider key="loader"`
 * `width={300}`, animation `title_screen`). */
const LOADING_LOGO_BUNDLE = 'loader';
const LOADING_LOGO_ANIMATION = 'title_screen';
const LOADING_LOGO_WIDTH = 300;
/** Coded progress-bar offset below the logo centre (`LoadingProgress y={250}`). */
const LOADING_BAR_Y = 250;
/** Coded progress-bar size (`width={1967*0.2} height={346*0.2}`). */
const LOADING_BAR_WIDTH = 393.4;
const LOADING_BAR_HEIGHT = 69.2;
/** The percentage readout under the bar — readable at splash scale. */
const LOADING_PERCENT_FONT_SIZE = 40;

/**
 * The params the coded `LoadingBar` part reads off the param context, shared by the two defs that
 * mount it ({@link LOADING_INTRO_DEF}, {@link LOADING_BAR_DEF}). Three groups, in the order the
 * part is built: the box, the three pictures stacked back to front inside it, and the number.
 */
const LOADING_BAR_PARAMS: ComponentParam[] = [
	{
		key: 'barWidth',
		kind: 'number',
		default: LOADING_BAR_WIDTH,
		group: 'Bar size',
		label: 'width',
		help: 'How wide the whole bar is, in pixels. All three pictures are stretched to this width.',
	},
	{
		key: 'barHeight',
		kind: 'number',
		default: LOADING_BAR_HEIGHT,
		group: 'Bar size',
		label: 'height',
		help: 'How tall the whole bar is, in pixels. All three pictures are stretched to this height.',
	},
	{
		key: 'imageBackground',
		kind: 'image',
		default: BUILTIN_REGION.progressBarTrack,
		group: 'Bar art (back to front)',
		label: '1 · empty bar (back)',
		help: 'The empty bar. Always fully visible, behind the other two pictures.',
	},
	{
		key: 'imageProgress',
		kind: 'image',
		default: BUILTIN_REGION.progressBarFill,
		group: 'Bar art (back to front)',
		label: '2 · fill (grows while loading)',
		help: 'The full bar. It is revealed from left to right as the game loads, over the empty bar. Pick a picture that looks different from the empty bar, or the bar will not seem to move.',
	},
	{
		key: 'imageFrame',
		kind: 'image',
		default: BUILTIN_REGION.progressBarFrame,
		group: 'Bar art (back to front)',
		label: '3 · frame (front)',
		help: 'A border drawn over the empty bar and the fill. Always fully visible.',
	},
	{
		key: 'showPercent',
		kind: 'boolean',
		default: true,
		group: 'Percentage text',
		label: 'show the percentage',
		help: 'Draws the loaded percentage, such as 60%, in the middle of the bar.',
	},
	{
		key: 'percentFill',
		kind: 'color',
		default: HUD_FILL,
		group: 'Percentage text',
		label: 'colour',
	},
	{
		key: 'percentFontSize',
		kind: 'number',
		default: LOADING_PERCENT_FONT_SIZE,
		group: 'Percentage text',
		label: 'font size',
	},
	{
		key: 'percentFontFamily',
		kind: 'string',
		default: HUD_FONT_FAMILY,
		group: 'Percentage text',
		label: 'font',
	},
	{
		key: 'percentOffsetY',
		kind: 'number',
		default: 0,
		group: 'Percentage text',
		label: 'move down by',
		help: 'Moves the number down from the middle of the bar, in pixels. A negative number moves it up. Use it to put the number under or above the bar.',
	},
];

/**
 * The loading / intro SPLASH (the startup screen) as an editor-visible/editable
 * component — the loading-screen analogue of {@link FREE_SPIN_COUNTER_DEF} /
 * {@link INFO_BAR_DEF}: the coded `apps/lines` `LoadingScreen.svelte` splash content
 * (logo over the progress bar) re-homed as a `componentInstance` so the author owns
 * each piece's position / size / font / colour from the scene editor, with the boot
 * asset-load wired in.
 *
 * HYBRID path — the Logo is an EDITOR-NATIVE plain node (like the free-spin counter),
 * but the progress BAR can't be: its fill is a live mask whose width tracks the load,
 * which the static node model can't express. So the bar is the ONE coded part — a
 * `bind: { component: 'LoadingBar' }` child (the §14.3 HUD-readout decomposition),
 * reusing the proven masked render:
 * - a `kind:'spine'` Logo (`loader` bundle, `title_screen` animation, looped) — the
 *   centrepiece, drawn directly in the editor and fully draggable/resizable;
 * - the bound `LoadingBar` (the masked fill, reading `barWidth`/`barHeight` + the
 *   `image*` frame params off the param context, hiding itself once `stateApp.loaded`),
 *   which ALSO draws the optional PERCENTAGE readout (`showPercent` + `percent*` style
 *   params) from the same live `loadingProgress`, inside the same `{#if !loaded}` — so
 *   the number shares the bar's lifecycle and can't drift or linger at "100%". (The
 *   percentage used to be a separate `kind:'text'` node; folding it into the bar fixed
 *   it lingering after the bar vanished, and made it editable AS PART OF the bar.)
 *
 * The GAME registers the coded `LoadingBar` part via `registerBoundComponents`. It does
 * NOT replace the coded
 * `LoadingScreen` mount (which owns the interactive press-to-continue → transition
 * flow + the `onloaded` callback the component can't carry); this is a placeable
 * building block for composing the splash's static content in the editor. Defaults
 * mirror the coded splash so a freshly placed instance reads like the original.
 */
export const LOADING_INTRO_DEF: ComponentDef = {
	id: 'loadingIntro',
	name: 'Loading / Intro',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'loadingIntro-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'loadingIntro-logo',
				label: 'Logo',
				kind: 'spine',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: LOADING_LOGO_BUNDLE,
				width: LOADING_LOGO_WIDTH,
				defaultAnimation: LOADING_LOGO_ANIMATION,
				loop: true,
			},
			{
				id: 'loadingIntro-bar',
				label: 'Progress bar',
				kind: 'container',
				x: 0,
				y: LOADING_BAR_Y,
				anchor: { x: 0.5, y: 0 },
				bind: { component: 'LoadingBar' },
				// Editor-only stand-in for a bar with every picture cleared; with art picked the
				// editor draws it (the `LoadingBar` skin in `boundComponentCatalog`). The game
				// ignores `preview` and mounts the real `LoadingBar` (the live masked fill).
				preview: { w: LOADING_BAR_WIDTH, h: LOADING_BAR_HEIGHT, style: 'tile' },
				children: [],
			},
		],
	},
	params: LOADING_BAR_PARAMS,
};

/**
 * The full-screen TRANSITION wipe (§17.4 step 4 — the FIRST animated overlay migrated
 * off a direct coded `bind` to an editor-owned `componentInstance`; the proof of the
 * HYBRID pattern the FS intro/outro will follow). A thin wrapper: the root holds ONE
 * `bind` child mounting the coded `Transition`, which KEEPS its proven lifecycle (the
 * `transition` event → play `TransitionAnimation` → rig `complete` → resolve the
 * round-blocking `await broadcastAsync`). What the migration changes is OWNERSHIP OF
 * POSITION: inside a `transition` instance the coded part renders at its LOCAL
 * origin (see `Transition.svelte` / `TransitionAnimation.svelte`), so the editor node's
 * transform places the wipe — drag/scale the instance to move it — instead of the coded
 * part hardcoding canvas-centre. Placed `canvas`-space centred (`screenAnchor {0.5,0.5}`)
 * to reproduce the coded centre, and the coded part still reads `canvasSizes()` for its
 * height so sizing stays viewport-responsive (no baked size). Animation stays coded (no
 * per-rig cue); the editor owns placement. The intro/outro extend this by also
 * decomposing their count text into a sibling editor-native node.
 */
export const TRANSITION_DEF: ComponentDef = {
	id: 'transition',
	name: 'Transition',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'transition-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'transition-anim',
				label: 'Transition',
				kind: 'container',
				x: 0,
				y: 0,
				// `boundToInstance` tells the coded `Transition` it's the instance's child:
				// render the wipe at LOCAL origin so THIS node's transform places it (the
				// instance is centred via `screenAnchor`). A direct `bind:Transition` scene
				// anchor passes no such prop ⇒ the coded part self-centres (parity). Encoding
				// it on the def (not a per-game flag) means every game inherits it via the
				// shared component — Book of Borut included.
				bind: { component: 'Transition', props: { boundToInstance: true } },
				children: [],
			},
		],
	},
};

/**
 * The board-relative VISUAL of the free-spin INTRO (§17 Phase 3) — the editor-positioned
 * half of the intro/gate split. Wraps the coded `FreeSpinIntroVisual` (the `FreeSpinAnimation`
 * frame rig + the count rig, count in its slot) as a `bind` child with
 * `boundToInstance:true`, so the coded part renders at THIS instance's node position
 * instead of self-centring on the board — drag/scale the instance to move the intro art.
 * The dim, the tap and the round-blocking hold belong to the flow's intro screen (its
 * `tapToContinue` + a `showContainer{awaitComplete}`), not to this visual. Placed `game`-space,
 * defaulted to board-centre (the scene node sets `x/y = boardLayout`), so parity holds at
 * the default position. Params forward the rig bundle / animations / slot to the part.
 */
export const FREE_SPIN_INTRO_VISUAL_DEF: ComponentDef = {
	id: 'freeSpinIntroVisual',
	name: 'Free-spin intro',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'freeSpinIntroVisual-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'freeSpinIntroVisual-anim',
				label: 'Free-spin intro',
				kind: 'container',
				x: 0,
				y: 0,
				bind: { component: 'FreeSpinIntroVisual', props: { boundToInstance: true } },
				children: [],
			},
		],
	},
	params: [
		{ key: 'introSpine', kind: 'spine', default: 'fsIntroNumber', label: 'intro rig bundle' },
		{
			key: 'introAnimation',
			kind: 'spineAnimation',
			spineParam: 'introSpine',
			default: 'intro',
			label: 'intro animation',
		},
		{
			key: 'idleAnimation',
			kind: 'spineAnimation',
			spineParam: 'introSpine',
			default: 'idle',
			label: 'idle animation',
		},
		{
			key: 'slotName',
			kind: 'spineSlot',
			spineParam: 'introSpine',
			default: 'slot_number',
			label: 'number slot',
		},
	],
};

/**
 * The board-relative VISUAL of the free-spin OUTRO (§17 Phase 3) — the editor-positioned
 * half of the outro/gate split, mirroring {@link FREE_SPIN_INTRO_VISUAL_DEF}. Wraps the
 * coded `FreeSpinOutroVisual` (the `FreeSpinAnimation` frame rig + win sprites + the
 * count rig, count in its slot reading the count-up amount the engine's outro driver
 * publishes) as a `bind` child with `boundToInstance:true`. The dim, the tap and the
 * round-blocking hold belong to the flow's outro screen, not to this visual.
 */
export const FREE_SPIN_OUTRO_VISUAL_DEF: ComponentDef = {
	id: 'freeSpinOutroVisual',
	name: 'Free-spin outro',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'freeSpinOutroVisual-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'freeSpinOutroVisual-anim',
				label: 'Free-spin outro',
				kind: 'container',
				x: 0,
				y: 0,
				bind: { component: 'FreeSpinOutroVisual', props: { boundToInstance: true } },
				children: [],
			},
		],
	},
	params: [
		{ key: 'outroSpine', kind: 'spine', default: 'fsOutroNumber', label: 'outro rig bundle' },
		{
			key: 'outroAnimation',
			kind: 'spineAnimation',
			spineParam: 'outroSpine',
			default: 'intro',
			label: 'outro animation',
		},
		{
			key: 'idleAnimation',
			kind: 'spineAnimation',
			spineParam: 'outroSpine',
			default: 'idle',
			label: 'idle animation',
		},
		{
			key: 'slotName',
			kind: 'spineSlot',
			spineParam: 'outroSpine',
			default: 'slot_number',
			label: 'number slot',
		},
	],
};

/**
 * The board-relative VISUAL of the WIN overlay (big-win presentation) — the editor-positioned
 * half of the win gate/visual split, mirroring {@link FREE_SPIN_OUTRO_VISUAL_DEF}. Wraps the coded
 * `WinVisual` (the tier rig via `WinAnimation` + the count number in its slot, reading the gate's
 * published count-up amount + win level from `winState`) as a `bind` child with
 * `boundToInstance:true`, so the coded part renders at THIS instance's node position instead of
 * self-centring on the board — drag/scale the instance to move the big-win art. The full-screen GATE
 * (dim + count-up driver + WinCoins + press + round-await) stays the coded `canvas` bind `WinGate`.
 *
 * ANIMATION + RIG + DURATION + SOUND per BIG TIER — the presentation half of the config/component
 * split (`docs/tools/game-config.md`): the `/config` panel owns tier STRUCTURE (count / name /
 * threshold / type / escalation); this component owns per-tier PRESENTATION. The per-tier groups are
 * GENERATED from the active game config's big tiers (keyed by the tier's ALIAS) via
 * {@link winTierPresentationParams}, so the two stay in sync — a config that authors `big`/`mega`/`max`
 * gets exactly those three groups. The built-in {@link WIN_DEF} is generated from
 * {@link DEFAULT_WIN_TIERS} (the coded `winLevelMap`'s big tiers) so an un-authored project renders
 * byte-identically; the editor rebuilds the def from the ACTIVE config's tiers on load.
 *
 * Per tier `<alias>` the group carries: `<alias>rig` (rig picker), `<alias>Slot` (that rig's
 * count slot), `<alias>Intro`/`Idle`/`Outro`
 * (`spineAnimation` dropdowns of the tier's chosen rig — no blind typing), `<alias>Duration` (ms),
 * `<alias>Sfx`, `<alias>Bgm`. Resolution per field, at runtime: the PER-TIER value ?? the SHARED set
 * (`winSpine`/`introAnimation`/`idleAnimation`/`exitAnimation`, all tiers) ?? the config/coded tier's
 * own value (`spineKey`/`animation`/`durationMs`/`sound`). Every per-tier field is empty by default, so
 * an un-authored instance falls all the way through to the config/coded value ⇒ parity.
 * {@link mergeBuiltinCodedParams} unions these onto an already-placed pinned instance at resolve time,
 * so adding them needs no version bump.
 */

/** Display metadata for one win TIER the `win` component authors a presentation group for. */
export type WinTierMeta = { alias: string; name: string };

/**
 * The conventional big tiers (the coded `apps/lines` `winLevelMap` big rows). The DEFAULT presentation
 * groups when a project has NOT authored config `winLevels`, so the built-in `win` component is
 * byte-identical to before. The editor replaces these with the ACTIVE config's big tiers when one is
 * authored (see the launcher's `/editor` `winTierPresentationParams` overlay).
 */
export const DEFAULT_WIN_TIERS: WinTierMeta[] = [
	{ alias: 'big', name: 'Big win' },
	{ alias: 'superwin', name: 'Super win' },
	{ alias: 'mega', name: 'Mega win' },
	{ alias: 'epic', name: 'Epic win' },
	{ alias: 'max', name: 'Max win' },
];

/**
 * Per-tier presentation params for the `win` component — a rig picker + a count-slot dropdown +
 * intro/idle/outro dropdowns (of that rig's animations) + duration, ONE collapsible
 * group per tier, keyed by the
 * tier's ALIAS so the runtime resolves each field by `<alias><Field>`. Generated from a big-tier list
 * (the active config's tiers, or {@link DEFAULT_WIN_TIERS} un-authored) so the component's groups mirror
 * the config's tiers. The per-tier `<alias>rig` carries NO default, so an unset tier rig falls back
 * to the config `spineKey` then the shared `winSpine` at runtime (correct precedence); the editor's
 * animation dropdowns fall back to `winSpine`'s animations when the tier rig is unset.
 *
 * A tier's SOUNDS are not here. They are authored in Invisible Sound, with the rest of the game's
 * audio and next to the button that plays it. The `<alias>Sfx` / `<alias>Bgm` params a project
 * authored before that move are still READ at runtime (`withWinPresentation`, below the sound doc)
 * — dropping the pickers must not silence a game that already shipped with them, only stop new ones
 * from being written where nobody would think to look for them.
 */
export function winTierPresentationParams(tiers: WinTierMeta[]): ComponentParam[] {
	return tiers.flatMap(({ alias, name }): ComponentParam[] => {
		const rigParam = `${alias}Spine`;
		return [
			{ key: rigParam, kind: 'spine', group: name, label: 'rig bundle' },
			// The tier's own COUNT SLOT. A tier that points at its own rig almost never repeats the base
			// bundle's slot name, and without this there was no way to say so: every tier inherited the
			// shared `slotName`, so the count silently failed to mount on any tier whose rig lacked it
			// (`[RigSlot] no slot "slot_win_count"`). Empty ⇒ the shared `slotName` ⇒ parity. The
			// dropdown lists the TIER rig's slots, falling back to `winSpine`'s when the tier rig is
			// unset — the same resolution the intro/idle/outro dropdowns already use.
			{
				key: `${alias}Slot`,
				kind: 'spineSlot',
				spineParam: rigParam,
				group: name,
				label: 'count slot',
			},
			{
				key: `${alias}Intro`,
				kind: 'spineAnimation',
				spineParam: rigParam,
				group: name,
				label: 'intro',
			},
			{
				key: `${alias}Idle`,
				kind: 'spineAnimation',
				spineParam: rigParam,
				group: name,
				label: 'idle',
			},
			{
				key: `${alias}Outro`,
				kind: 'spineAnimation',
				spineParam: rigParam,
				group: name,
				label: 'outro',
			},
			{ key: `${alias}Duration`, kind: 'number', group: name, label: 'duration (ms)' },
		];
	});
}

/** The `win` component's base + shared params (everything that is NOT a per-tier group). */
const WIN_BASE_PARAMS: ComponentParam[] = [
	{ key: 'winSpine', kind: 'spine', default: 'bigwin', label: 'big-win rig bundle' },
	{
		key: 'slotName',
		kind: 'spineSlot',
		spineParam: 'winSpine',
		default: 'slot_win_count',
		label: 'count slot',
	},
	// The coin-fountain particles, now part of the placeable visual (position/scale follow the
	// `win` instance node). Default true ⇒ parity with the coded gate that used to own them.
	{ key: 'showCoins', kind: 'boolean', default: true, label: 'coin fountain' },
	// Shared set — applies to ALL tiers unless a per-tier group below overrides it. Empty ⇒ the
	// config/coded tier's own animation (parity).
	{
		key: 'introAnimation',
		kind: 'spineAnimation',
		spineParam: 'winSpine',
		group: 'Animations (all tiers)',
		label: 'intro',
	},
	{
		key: 'idleAnimation',
		kind: 'spineAnimation',
		spineParam: 'winSpine',
		group: 'Animations (all tiers)',
		label: 'idle',
	},
	{
		key: 'exitAnimation',
		kind: 'spineAnimation',
		spineParam: 'winSpine',
		group: 'Animations (all tiers)',
		label: 'exit',
	},
];

/**
 * Build the `win` component def for a big-tier list — the base/shared params + one presentation group
 * per tier ({@link winTierPresentationParams}). The built-in uses {@link DEFAULT_WIN_TIERS}; the editor
 * calls this with the ACTIVE game config's big tiers so the component's groups mirror the config.
 */
export function winComponentDef(tiers: WinTierMeta[] = DEFAULT_WIN_TIERS): ComponentDef {
	return {
		id: 'win',
		name: 'Win Overlay',
		version: 1,
		scope: 'shared',
		category: 'overlay',
		root: {
			id: 'win-root',
			kind: 'container',
			x: 0,
			y: 0,
			children: [
				{
					id: 'win-anim',
					label: 'Win Overlay',
					kind: 'container',
					x: 0,
					y: 0,
					bind: { component: 'WinVisual', props: { boundToInstance: true } },
					children: [],
				},
			],
		},
		params: [...WIN_BASE_PARAMS, ...winTierPresentationParams(tiers)],
	};
}

export const WIN_DEF: ComponentDef = winComponentDef();

/** The shared rig + count slot the coded `WinVisual` hardcoded — `WIN_BASE_PARAMS`' defaults, which
 *  the game's tier resolution falls back to. */
export const WIN_PRESENTATION_DEFAULTS = {
	winSpine: 'bigwin',
	slotName: 'slot_win_count',
} as const;

/**
 * A droppable full-screen TAP-TO-CONTINUE overlay (Invisible Flow §6.2). An author
 * drops this on ANY Flow screen from the Scene Editor palette to get a full-screen
 * tap-to-continue that advances the flow (`completeActiveScreen` + optional
 * `emitFlowSignal`), with an optional per-instance dim/prompt look.
 *
 * The def is deliberately a MINIMAL empty-root `overlay` container — it carries no art
 * of its own. Its behaviour comes from the SHARED `tapToContinue` capability (which the
 * editor surfaces for every `overlay` instance and `<ComponentInstance>` honours
 * universally): a freshly-placed instance is invisible until the author flips
 * `tapToContinue` on, and stays transparent until they raise `tapDimAlpha` above 0 —
 * the parity-safe default. The dim/prompt + tap surface mount via the coded
 * `TAP_TO_CONTINUE_COMPONENT` bind, not via this def's children.
 *
 * Additive: a doc that doesn't reference this def is unchanged.
 */
export const TAP_TO_CONTINUE_DEF: ComponentDef = {
	id: 'tapToContinue',
	name: 'Tap to Continue',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'tapToContinue-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [],
	},
};

/**
 * A droppable LOADING BAR overlay (flow-driven-game §1) — the loading-gate, AUTHORABLE
 * in the flow. An author drops this on the `loading` screen from the Scene Editor palette
 * to get the boot progress bar PLUS a built-in `tapToContinue: true`, so the player's tap
 * completes the loading screen (a `showContainer{awaitComplete}` hold, or a `complete:loading`
 * handoff) — the author then wires what happens next in `/flow` instead of it being
 * hard-coded in `LoadingScreen.svelte`. Auto-advance on loaded (`completeOnLoaded`) is an
 * explicit tick, never a seed: a screen the author holds with "await complete" waits for the
 * tap and nothing else (owner direction 2026-09-02).
 *
 * It reuses the PROVEN coded `LoadingBar` bound part (the masked progress fill the static
 * node model can't express, already registered by the game) that {@link LOADING_INTRO_DEF}
 * mounts — but is JUST the bar (no logo/title rig), so it composes freely with whatever
 * splash art the author places around it. Same progress-bar geometry/frame/percentage params
 * as the loading-intro splash, defaulted to the coded look. `tapToContinue` / `completeOnLoaded`
 * are the SHARED `overlay` instance params (read by `<ComponentInstance>`); the def only SEEDS
 * the tap via `defaultInstanceParams`. Additive: a doc that doesn't reference this def is
 * unchanged.
 */
export const LOADING_BAR_DEF: ComponentDef = {
	id: 'loadingBar',
	name: 'Loading Bar',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	// The loading gate's default capability, applied at RUNTIME (see `resolveComponentParams`),
	// so the bar IS a flow-driven loading gate out of the box on EVERY project — hand-authored
	// scaffold nodes included, not just editor-dropped ones. A shared `overlay` param (not declared
	// in `params`); the editor surfaces the toggle so an author can clear it.
	//  - `tapToContinue`: a real player tap advances the flow (the way Book of Borut's loading
	//    works). The boot splash covers the canvas until assets load, so the tap can only land
	//    post-load ⇒ it never advances prematurely.
	// `completeOnLoaded` (auto-advance the moment boot assets finish) is deliberately NOT seeded:
	// it used to be, and it silently completed a `showContainer{awaitComplete}` hold on load, so a
	// splash the author wired "show → wait for the tap → hide" vanished before anyone could tap
	// while the Scene Editor drew the toggle off. An author who wants auto-advance ticks it.
	defaultInstanceParams: { tapToContinue: true },
	root: {
		id: 'loadingBar-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'loadingBar-bar',
				label: 'Progress bar',
				kind: 'container',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0 },
				bind: { component: 'LoadingBar' },
				// Editor-only stand-in for a bar with every picture cleared; with art picked the
				// editor draws it (the `LoadingBar` skin in `boundComponentCatalog`). The game
				// ignores `preview` and mounts the real `LoadingBar` (the live masked fill).
				preview: { w: LOADING_BAR_WIDTH, h: LOADING_BAR_HEIGHT, style: 'tile' },
				children: [],
			},
		],
	},
	params: LOADING_BAR_PARAMS,
};

/**
 * The board's chosen book EXPANDING SYMBOL as a PLACEABLE component (book-reveal authoring) —
 * the "component authored to do this" half of the pure-hooks book reveal. It renders the chosen
 * `stateGame.specialSymbol` via the coded `ExpandingSymbol` bind (the same `<Symbol>` state-machine
 * render the coded `SpecialBook` uses), WITHOUT the shuffle: the author wraps their own reveal
 * animation + timing around it (their rig cued by the `specialBookReveal`/`specialBookHide`
 * signals + Flow choreography), while this simply shows the correct landed art at the instance's
 * position. Gated by a `visibleSource` (default `specialBookShow`, true while a symbol is chosen)
 * so it appears only during the reveal. Mirrors {@link FREE_SPIN_INTRO_VISUAL_DEF}: a `bind` child
 * renders the coded part at the instance node's (`game`-space) position.
 */
export const EXPANDING_SYMBOL_DEF: ComponentDef = {
	id: 'expandingSymbol',
	name: 'Expanding Symbol',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'expandingSymbol-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'expandingSymbol-art',
				label: 'Expanding symbol',
				kind: 'container',
				x: 0,
				y: 0,
				bind: { component: 'ExpandingSymbol' },
				children: [],
			},
		],
	},
	params: [
		// The engine visibility feed — DEFAULTS to `specialBookShow` (true while a book symbol is
		// chosen), so the landed art appears only during the reveal. Clear it to render ungated.
		{
			key: 'visibleSource',
			kind: 'string',
			options: VISIBILITY_SOURCE_KEYS,
			default: 'specialBookShow',
		},
		// The symbol STATE the `<Symbol>` state machine renders (e.g. `bookIdle` to loop the
		// idle rig, `bookIntro` for the intro animation, `static` for the resting frame).
		{ key: 'state', kind: 'string', default: 'bookIdle', label: 'symbol state' },
		{ key: 'scale', kind: 'number', default: 1, label: 'scale' },
	],
};

/**
 * The chosen book EXPANDING SYMBOL merged into an authored intro rig RIG (book-reveal
 * authoring) — the reusable "the animation flips through symbols and lands on YOUR symbol"
 * node every book-of game can drop in. Unlike {@link EXPANDING_SYMBOL_DEF} (which just shows the
 * landed art) this plays an author-picked intro rig animation and RIDES the chosen
 * `stateGame.specialSymbol` on a named BONE of that rig via `<RigBoneAttach>`, so the symbol
 * banks/scales with the animation. Driven by the SAME `specialBookReveal` cue as the coded
 * shuffle (fired at `setExpandingSymbol` time, when the symbol is known) and returns its
 * completion promise, so the round blocks until the rig's intro animation finishes. Placing an
 * instance in the `specialBook` scene flips book-reveal ownership (it is authored content, not the
 * `SpecialBook` bind anchor) ⇒ the coded shuffle is suppressed and this reveal replaces it. A
 * `bind` child renders the coded part at the instance node's (`game`-space) position.
 */
export const FREE_SPIN_INTRO_SYMBOL_REVEAL_DEF: ComponentDef = {
	id: 'freeSpinIntroSymbolReveal',
	name: 'Free-spin symbol reveal',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'freeSpinIntroSymbolReveal-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'freeSpinIntroSymbolReveal-anim',
				label: 'Symbol reveal',
				kind: 'container',
				x: 0,
				y: 0,
				bind: { component: 'FreeSpinIntroSymbolReveal' },
				children: [],
			},
		],
	},
	params: [
		{ key: 'introSpine', kind: 'spine', default: 'fsIntro', label: 'reveal rig bundle' },
		{
			key: 'introAnimation',
			kind: 'spineAnimation',
			spineParam: 'introSpine',
			default: 'intro',
			label: 'reveal animation',
		},
		{
			key: 'idleAnimation',
			kind: 'spineAnimation',
			spineParam: 'introSpine',
			default: 'idle',
			label: 'idle animation',
		},
		{
			key: 'symbolBone',
			kind: 'spineBone',
			spineParam: 'introSpine',
			default: '',
			label: 'symbol bone',
		},
		{ key: 'offsetX', kind: 'number', default: 0, label: 'symbol offset X' },
		{ key: 'offsetY', kind: 'number', default: 0, label: 'symbol offset Y' },
		{
			key: 'followRotation',
			kind: 'boolean',
			default: true,
			label: 'symbol follows bone rotation',
		},
		{ key: 'followScale', kind: 'boolean', default: true, label: 'symbol follows bone scale' },
		{ key: 'symbolScale', kind: 'number', default: 1, label: 'symbol scale' },
		// The symbol STATE the `<Symbol>` state machine renders on the bone (e.g. `bookIdle` to
		// loop the idle rig, `static` for the resting frame). The RIG animation provides the
		// motion; the symbol provides the identity.
		{ key: 'symbolState', kind: 'symbolState', default: 'bookIdle', label: 'symbol state' },
		// EDITOR-PREVIEW ONLY: point the Scene Editor's bone-ridden stand-in at a real symbol
		// atlas region so the author sees the actual art track the bone (instead of a labelled
		// box). The game ignores this — at runtime the ridden symbol is the chosen book symbol.
		{ key: 'previewImage', kind: 'image', default: '', label: 'preview symbol (editor only)' },
	],
};

/** The default feature-card size — one buy-feature tile in the buy-bonus menu. */
const FEATURE_CARD_WIDTH = 280;
const FEATURE_CARD_HEIGHT = 380;
const FEATURE_CARD_TITLE_SIZE = 34;
const FEATURE_CARD_BODY_SIZE = 22;
const FEATURE_CARD_PRICE_SIZE = 30;
const FEATURE_CARD_BUTTON_SIZE = 28;
/** Gold (`INFO_BAR_FILL`), reused for the price so it reads as the headline number. */
const FEATURE_CARD_PRICE_FILL = INFO_BAR_FILL;
/** The icon slot + the frame sprite that sits BEHIND it (a touch larger, so it reads as a bezel). */
const FEATURE_CARD_ICON_SIZE = 120;
const FEATURE_CARD_ICON_FRAME_SIZE = 150;
/** The animated rig accent that overlays the icon region — sized to sit over the icon slot. */
const FEATURE_CARD_RIG_SIZE = 160;
/** The button/ribbon plate that sits BEHIND the button label. */
const FEATURE_CARD_BUTTON_WIDTH = 200;
const FEATURE_CARD_BUTTON_HEIGHT = 56;

/**
 * One buy-feature / select-feature CARD (§ feature cards) — the per-item prefab a `repeater`
 * node instances once per buy-bonus mode. The engine-native, placeable twin of the coded HTML
 * `BonusCards`/`BonusCard`: a panel background + icon + the title / description / price /
 * button-label texts, with every VARIABLE part bound to an `engineProvided` param the repeater
 * feeds per item (`title`/`description`/`price`/`buttonLabel`/`iconKey`). The whole card is the
 * press surface — its `select` press routes to the item's `onSelect` (the `stateBonus`
 * selected-mode + `buyBonusConfirm` broadcast the HTML card fired), exposed as the `select`
 * signal.
 *
 * PLAIN-NODE path (like {@link FREE_SPIN_COUNTER_DEF} / {@link INFO_BAR_DEF}): every child is an
 * EDITOR-NATIVE node so the owner restyles the tile in the editor later. This is a NEUTRAL-but-
 * COMPLETE template the owner DUPLICATES and restyles, so the chrome is exposed as pickable
 * image/colour params and the content stays data-bound:
 *  - CHROME (pickable art): a `panelImage`+`panelTint` panel, an `iconFrameImage` bezel behind the
 *    icon, an animated `spineKey` accent over the icon, and a `buttonImage` ribbon behind the
 *    button label. EVERY art param is empty by default ⇒ the sprite resolves no texture / the
 *    rig no rig ⇒ the card still renders (text-only, no crash) — byte-safe defaults.
 *  - CONTENT (engine-fed, bound to `engineProvided` params the repeater feeds per item):
 *    `iconKey`/`title`/`description`/`price`/`buttonLabel`.
 *
 * RIG SLOT: a `kind:'spine'` node binds `assetKey → spineKey` (the rig picker stores the bundle
 * name) plus `defaultAnimation → spineAnimation` and `loop → spineLoop` (the playback param binds
 * `<LayoutNodeView>` resolves). An empty `spineKey` ⇒ no rig resolves ⇒ nothing renders, exactly
 * like an empty image param; picking a rig + animation plays it looped over the icon region.
 *
 * The whole card is the press surface — its `select` press routes to the item's `onSelect`.
 */
export const FEATURE_CARD_DEF: ComponentDef = {
	id: 'featureCard',
	name: 'Feature Card',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'featureCard-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'featureCard-bg',
				label: 'Panel',
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0, y: 0 },
				// No static texture: the owner picks the panel frame via the `panelImage` param
				// (region picker). Empty ⇒ no texture resolves ⇒ a blank slot (no crash), so the
				// asset isn't a blocker to start authoring.
				assetKey: '',
				width: FEATURE_CARD_WIDTH,
				height: FEATURE_CARD_HEIGHT,
				paramBindings: { region: 'panelImage', tint: 'panelTint' },
				preview: { w: FEATURE_CARD_WIDTH, h: FEATURE_CARD_HEIGHT, style: 'tile' },
			},
			{
				id: 'featureCard-icon-frame',
				label: 'Icon frame',
				kind: 'sprite',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.28,
				anchor: { x: 0.5, y: 0.5 },
				// Optional bezel BEHIND the icon (drawn before it). Empty ⇒ no texture ⇒ no bezel,
				// so the card reads with just the icon — parity-safe.
				assetKey: '',
				width: FEATURE_CARD_ICON_FRAME_SIZE,
				height: FEATURE_CARD_ICON_FRAME_SIZE,
				paramBindings: { region: 'iconFrameImage' },
			},
			{
				id: 'featureCard-icon',
				label: 'Icon',
				kind: 'sprite',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.28,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: '',
				width: FEATURE_CARD_ICON_SIZE,
				height: FEATURE_CARD_ICON_SIZE,
				// The engine-fed icon key (`assets.icon`, a resolved editor-art key/URL). Bound to
				// `assetKey` so the sprite resolves it through the normal loaded-asset path.
				paramBindings: { assetKey: 'iconKey' },
			},
			{
				id: 'featureCard-spine',
				label: 'Rig',
				kind: 'spine',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.28,
				anchor: { x: 0.5, y: 0.5 },
				// Optional animated accent over the icon region. `assetKey` is empty by default and
				// bound to the `spineKey` picker (stored as the bundle name); the animation + loop
				// bind to `spineAnimation`/`spineLoop`. Empty `spineKey` ⇒ no rig resolves ⇒ nothing
				// renders, exactly like an empty image param — byte-safe.
				assetKey: '',
				width: FEATURE_CARD_RIG_SIZE,
				height: FEATURE_CARD_RIG_SIZE,
				loop: true,
				paramBindings: {
					assetKey: 'spineKey',
					defaultAnimation: 'spineAnimation',
					loop: 'spineLoop',
				},
			},
			{
				id: 'featureCard-title',
				label: 'Title',
				kind: 'text',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Feature',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: FEATURE_CARD_TITLE_SIZE,
					fill: HUD_FILL,
					align: 'center',
					// Wrap long titles within the card instead of overflowing its edges (the card is
					// FEATURE_CARD_WIDTH wide; leave a small side margin). Centre-anchored, so wrapped
					// lines stay centred.
					wordWrap: true,
					wordWrapWidth: FEATURE_CARD_WIDTH - 40,
				},
				paramBindings: { text: 'title' },
				preview: { style: 'text', textParam: 'title' },
			},
			{
				id: 'featureCard-description',
				label: 'Description',
				kind: 'text',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.62,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Description',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: FEATURE_CARD_BODY_SIZE,
					fill: HUD_FILL,
					align: 'center',
					// Wrap the (often long) description within the card so copy like "Shoot your way
					// through 10 free spins" flows to multiple lines instead of bleeding past the edges.
					wordWrap: true,
					wordWrapWidth: FEATURE_CARD_WIDTH - 40,
				},
				paramBindings: { text: 'description' },
				preview: { style: 'text', textParam: 'description' },
			},
			{
				id: 'featureCard-price',
				label: 'Price',
				kind: 'text',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.74,
				anchor: { x: 0.5, y: 0.5 },
				text: '0.00 $',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: FEATURE_CARD_PRICE_SIZE,
					fill: FEATURE_CARD_PRICE_FILL,
					align: 'center',
				},
				paramBindings: { text: 'price' },
				preview: { style: 'text', textParam: 'price' },
			},
			{
				id: 'featureCard-button-ribbon',
				label: 'Button ribbon',
				kind: 'sprite',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.88,
				anchor: { x: 0.5, y: 0.5 },
				// Optional plate/ribbon BEHIND the button label (drawn before it). Empty ⇒ no texture
				// ⇒ the label reads on its own — parity-safe.
				assetKey: '',
				width: FEATURE_CARD_BUTTON_WIDTH,
				height: FEATURE_CARD_BUTTON_HEIGHT,
				paramBindings: { region: 'buttonImage', tint: 'buttonTint' },
			},
			{
				id: 'featureCard-button',
				label: 'Button label',
				kind: 'text',
				x: FEATURE_CARD_WIDTH * 0.5,
				y: FEATURE_CARD_HEIGHT * 0.88,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Buy',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: FEATURE_CARD_BUTTON_SIZE,
					fill: HUD_FILL,
					align: 'center',
				},
				paramBindings: { text: 'buttonLabel' },
				preview: { style: 'text', textParam: 'buttonLabel' },
			},
		],
	},
	params: [
		// The panel background frame (atlas region) + tint — the owner's tile art.
		{ key: 'panelImage', kind: 'image', group: 'Panel', label: 'panel frame' },
		{ key: 'panelTint', kind: 'color', default: HUD_FILL, group: 'Panel', label: 'tint' },
		// The card's main image behind/around the icon (atlas region). Empty ⇒ nothing (parity).
		// Key stays `iconFrameImage` so existing authored `cardParams` keep resolving; only the
		// author-facing LABEL is renamed to reflect how it's used (the card's primary picture).
		{ key: 'iconFrameImage', kind: 'image', group: 'Icon', label: 'card main image' },
		// The optional animated rig accent over the icon: the rig bundle (picker → bundle name),
		// its animation (dropdown of the picked rig's animations), and whether it loops. Empty
		// `spineKey` ⇒ no rig renders (parity).
		{ key: 'spineKey', kind: 'spine', group: 'Rig', label: 'rig bundle' },
		{
			key: 'spineAnimation',
			kind: 'spineAnimation',
			spineParam: 'spineKey',
			group: 'Rig',
			label: 'animation',
		},
		{ key: 'spineLoop', kind: 'boolean', default: true, group: 'Rig', label: 'loop' },
		// The optional plate/ribbon behind the button label (atlas region) + tint. Empty ⇒ no plate
		// (parity).
		{ key: 'buttonImage', kind: 'image', group: 'Button', label: 'button/ribbon frame' },
		{ key: 'buttonTint', kind: 'color', default: HUD_FILL, group: 'Button', label: 'tint' },
		// Shared style knobs so the owner can restyle the tile without editing each text node.
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		// Engine-fed per-item values (the `repeater` feeds one card per buy-bonus mode). All
		// `engineProvided`, so the editor renders no control — the source supplies them at runtime.
		{ key: 'title', kind: 'string', engineProvided: true },
		{ key: 'description', kind: 'string', engineProvided: true },
		{ key: 'price', kind: 'string', engineProvided: true },
		{ key: 'buttonLabel', kind: 'string', engineProvided: true },
		{ key: 'iconKey', kind: 'string', engineProvided: true },
	],
	// The card's press — the repeater wires it to the item's `onSelect` (select the mode +
	// broadcast `buyBonusConfirm`), so a downstream author can also target it by name.
	signals: [{ key: 'select', note: 'Fired when the card is pressed (buy the feature).' }],
};

/** The default confirm-dialog size — a centred "are you sure?" panel. */
const CONFIRM_DIALOG_WIDTH = 560;
const CONFIRM_DIALOG_HEIGHT = 420;
const CONFIRM_DIALOG_TITLE_SIZE = 40;
const CONFIRM_DIALOG_MESSAGE_SIZE = 26;
const CONFIRM_DIALOG_BUTTON_SIZE = 28;
const CONFIRM_DIALOG_BUTTON_WIDTH = 220;
const CONFIRM_DIALOG_BUTTON_HEIGHT = 68;
/** Dark panel + green/grey buttons — a neutral, visible-out-of-the-box look the owner restyles. */
const CONFIRM_DIALOG_PANEL_FILL = 0x1a1a2e;
const CONFIRM_DIALOG_CONFIRM_FILL = 0x27ae60;
const CONFIRM_DIALOG_CANCEL_FILL = 0x4a4a5a;

/**
 * A GENERIC, reusable CONFIRMATION DIALOG (§ confirm dialog) — the engine-native, placeable twin of
 * the retired HTML `ModalBuyBonusConfirm`: a centred panel + title + message + a CONFIRM and a CANCEL
 * button, every variable part bound to an `engineProvided` param a MOUNT feeds (`title`/`message`/
 * `confirmLabel`/`cancelLabel`/`imageKey`). NOTHING here is buy-specific — buy-bonus is merely the
 * first consumer; any "are you sure?" flow reuses it by threading its own copy + callbacks through
 * `<ConfirmDialog>`.
 *
 * PLAIN-NODE path (like {@link FEATURE_CARD_DEF}): every child is an EDITOR-NATIVE node so the owner
 * restyles the dialog in the editor. The panel + buttons are `rect`s so the dialog is visible with no
 * art; the optional image sprite binds `assetKey → imageKey` (blank ⇒ no texture ⇒ text-only, no
 * crash). The two buttons are `container`s carrying {@link BaseNode.pressAction} `confirm`/`cancel`,
 * so each routes to the matching action the mount supplies (the two-button generalisation of the
 * feature card's whole-instance `select`). Both actions are exposed as `signals` for downstream flow.
 */
export const CONFIRM_DIALOG_DEF: ComponentDef = {
	id: 'confirmDialog',
	name: 'Confirm Dialog',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'confirmDialog-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'confirmDialog-panel',
				label: 'Panel',
				kind: 'rect',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				width: CONFIRM_DIALOG_WIDTH,
				height: CONFIRM_DIALOG_HEIGHT,
				color: CONFIRM_DIALOG_PANEL_FILL,
				alpha: 0.96,
			},
			{
				id: 'confirmDialog-title',
				label: 'Title',
				kind: 'text',
				x: 0,
				y: -CONFIRM_DIALOG_HEIGHT * 0.5 + 52,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Title',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: CONFIRM_DIALOG_TITLE_SIZE,
					fill: HUD_FILL,
					align: 'center',
				},
				paramBindings: { text: 'title' },
				preview: { style: 'text', textParam: 'title' },
			},
			{
				id: 'confirmDialog-image',
				label: 'Image',
				kind: 'sprite',
				x: 0,
				y: -CONFIRM_DIALOG_HEIGHT * 0.08,
				anchor: { x: 0.5, y: 0.5 },
				// No static texture: the mount feeds an optional image key (`assets.dialogImage`).
				// Empty ⇒ no texture resolves ⇒ the dialog is text-only (no crash) — parity-safe.
				assetKey: '',
				width: 180,
				height: 130,
				paramBindings: { assetKey: 'imageKey' },
			},
			{
				id: 'confirmDialog-message',
				label: 'Message',
				kind: 'text',
				x: 0,
				y: CONFIRM_DIALOG_HEIGHT * 0.14,
				anchor: { x: 0.5, y: 0.5 },
				text: 'Message',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: CONFIRM_DIALOG_MESSAGE_SIZE,
					fill: HUD_FILL,
					align: 'center',
					wordWrap: true,
					wordWrapWidth: CONFIRM_DIALOG_WIDTH - 80,
				},
				paramBindings: { text: 'message' },
				preview: { style: 'text', textParam: 'message' },
			},
			{
				id: 'confirmDialog-cancel',
				label: 'Cancel button',
				kind: 'container',
				x: -CONFIRM_DIALOG_WIDTH * 0.24,
				y: CONFIRM_DIALOG_HEIGHT * 0.5 - 60,
				// The whole button routes its press to the `cancel` action the mount supplies.
				pressAction: 'cancel',
				children: [
					{
						id: 'confirmDialog-cancel-bg',
						label: 'Background',
						kind: 'rect',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						width: CONFIRM_DIALOG_BUTTON_WIDTH,
						height: CONFIRM_DIALOG_BUTTON_HEIGHT,
						color: CONFIRM_DIALOG_CANCEL_FILL,
					},
					{
						id: 'confirmDialog-cancel-label',
						label: 'Label',
						kind: 'text',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						text: 'Cancel',
						style: {
							fontFamily: HUD_FONT_FAMILY,
							fontSize: CONFIRM_DIALOG_BUTTON_SIZE,
							fill: HUD_FILL,
							align: 'center',
						},
						paramBindings: { text: 'cancelLabel' },
						preview: { style: 'text', textParam: 'cancelLabel' },
					},
				],
			},
			{
				id: 'confirmDialog-confirm',
				label: 'Confirm button',
				kind: 'container',
				x: CONFIRM_DIALOG_WIDTH * 0.24,
				y: CONFIRM_DIALOG_HEIGHT * 0.5 - 60,
				// The whole button routes its press to the `confirm` action the mount supplies.
				pressAction: 'confirm',
				children: [
					{
						id: 'confirmDialog-confirm-bg',
						label: 'Background',
						kind: 'rect',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						width: CONFIRM_DIALOG_BUTTON_WIDTH,
						height: CONFIRM_DIALOG_BUTTON_HEIGHT,
						color: CONFIRM_DIALOG_CONFIRM_FILL,
					},
					{
						id: 'confirmDialog-confirm-label',
						label: 'Label',
						kind: 'text',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						text: 'Confirm',
						style: {
							fontFamily: HUD_FONT_FAMILY,
							fontSize: CONFIRM_DIALOG_BUTTON_SIZE,
							fill: HUD_FILL,
							align: 'center',
						},
						paramBindings: { text: 'confirmLabel' },
						preview: { style: 'text', textParam: 'confirmLabel' },
					},
				],
			},
		],
	},
	params: [
		// Shared style knobs so the owner can restyle the dialog without editing each text node.
		{ key: 'fill', kind: 'color', default: HUD_FILL },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		// Engine-fed per-mount values (the `<ConfirmDialog>` mount feeds them). All `engineProvided`,
		// so the editor renders no control — the mount supplies them at runtime.
		{ key: 'title', kind: 'string', engineProvided: true },
		{ key: 'message', kind: 'string', engineProvided: true },
		{ key: 'confirmLabel', kind: 'string', engineProvided: true },
		{ key: 'cancelLabel', kind: 'string', engineProvided: true },
		{ key: 'imageKey', kind: 'string', engineProvided: true },
	],
	// The dialog's two presses — a mount wires them to its `confirm`/`cancel` callbacks (and a
	// downstream author can target them by name).
	signals: [
		{ key: 'confirm', note: 'Fired when the confirm button is pressed.' },
		{ key: 'cancel', note: 'Fired when the cancel button is pressed.' },
	],
};

/** The default option-tile size — three across fit a menu grid without crowding. */
const OPTION_CARD_WIDTH = 220;
const OPTION_CARD_HEIGHT = 96;
const OPTION_CARD_LABEL_SIZE = 34;
/** Neutral plate + white label, going gold when picked — visible out of the box, restyled by art. */
const OPTION_CARD_PLATE_FILL = 0x23233a;
export const OPTION_CARD_LABEL_FILL = HUD_FILL;
export const OPTION_CARD_LABEL_FILL_SELECTED = 0xffd35c;

/**
 * A GENERIC, repeated CHOICE TILE — the engine-native, authorable twin of the HTML option grids
 * (`BetMenuAmountGrid`, `AutoSpinsOptions`, the two limit grids): a plate, a label, and a press. It
 * carries NOTHING bet- or autoplay-specific; it is simply what a `repeater` stamps when the list is a
 * set of values to pick from rather than a set of feature cards, so one def serves the bet ladder,
 * the auto-spin counts and both limit ladders.
 *
 * PLAIN-NODE path (like {@link FEATURE_CARD_DEF}): every child is an editor-native node, so the owner
 * restyles or replaces it in the Component Editor. With no coded `bind` part, `<ComponentInstance>`
 * makes the WHOLE tile the hit surface once the repeater injects the item's `onSelect` — the tile is
 * pressable with no `action` binding, exactly like a feature card.
 *
 * SELECTED is fed, not computed: the repeater source marks the item that is currently staked/picked
 * (`values.selected`), which reaches the tile two ways — as the shared button-state cascade's `active`
 * flag (so an authored `imageSelected` region paints the choice, the same knob every other button
 * uses), and as `labelFill`, the label colour the source swaps so the pick is legible with NO art
 * authored at all. A hand-built replacement card that declares neither param simply ignores both.
 */
export const OPTION_CARD_DEF: ComponentDef = {
	id: 'optionCard',
	name: 'Option Tile',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'optionCard-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'optionCard-plate',
				label: 'Plate',
				kind: 'rect',
				x: OPTION_CARD_WIDTH * 0.5,
				y: OPTION_CARD_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				width: OPTION_CARD_WIDTH,
				height: OPTION_CARD_HEIGHT,
				color: OPTION_CARD_PLATE_FILL,
				alpha: 0.92,
			},
			{
				id: 'optionCard-bg',
				label: 'Frame',
				kind: 'sprite',
				x: OPTION_CARD_WIDTH * 0.5,
				y: OPTION_CARD_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				// No static texture: the owner picks the tile art via the `image` param, and the
				// state cascade swaps it for hover/pressed/selected. Empty ⇒ no texture resolves ⇒
				// the plate below shows through, so art is never a blocker to start authoring.
				assetKey: '',
				width: OPTION_CARD_WIDTH,
				height: OPTION_CARD_HEIGHT,
				paramBindings: { region: 'image', tint: 'tint' },
				preview: { w: OPTION_CARD_WIDTH, h: OPTION_CARD_HEIGHT, style: 'tile' },
			},
			{
				id: 'optionCard-label',
				label: 'Label',
				kind: 'text',
				x: OPTION_CARD_WIDTH * 0.5,
				y: OPTION_CARD_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				text: '0.00',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: OPTION_CARD_LABEL_SIZE,
					fill: OPTION_CARD_LABEL_FILL,
					align: 'center',
				},
				paramBindings: {
					text: 'label',
					'style.fill': 'labelFill',
					'style.fontSize': 'fontSize',
					'style.fontFamily': 'fontFamily',
				},
				preview: { style: 'text', textParam: 'label' },
			},
		],
	},
	params: [
		{ key: 'tint', kind: 'color', default: HUD_FILL, group: 'Plate', label: 'frame tint' },
		{ key: 'fontSize', kind: 'number', default: OPTION_CARD_LABEL_SIZE },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		// Per-state tile IMAGES — the SAME cascade every button resolves, so `imageSelected` paints
		// the picked tile and hover/pressed give the press its feedback. All absent ⇒ the plate +
		// label render unchanged. Derived from the shared source of truth so this def, the picker and
		// the cascade key list can't drift.
		...BUTTON_STATE_IMAGE_PARAMS.map((p): ComponentParam => ({
			key: p.key,
			kind: 'image',
			group: 'State images',
			label: p.label,
		})),
		// Engine-fed per-item values (the `repeater` feeds one tile per option). All `engineProvided`,
		// so the editor renders no control — the source supplies them at runtime.
		{ key: 'label', kind: 'string', engineProvided: true },
		{ key: 'labelFill', kind: 'color', engineProvided: true },
		{ key: 'selected', kind: 'boolean', engineProvided: true },
	],
	// The tile's press — the repeater wires it to the item's `onSelect`, and fuses the whole list into
	// one `<repeaterId>.onSelect` flow pin, so an author wires the choice wherever it belongs.
	signals: [{ key: 'select', note: 'Fired when the tile is pressed (pick this option).' }],
};

// ─── Info page cards (`docs/design/game-info-pages.md` §4) ────────────────────────────────────────
//
// The item cards the seeded info screens (`infoScreens.ts`) repeat: a paying symbol, a rules block,
// a payline. PLAIN nodes (the payline's mini board aside), each text bound to a font, size and
// colour param so an author restyles the cards on the Components side; every value is fed per item
// by the `infoPaytable` / `infoBlocks:<page>` / `infoPaylines` sources, already translated.

/** The info cards' gold: the coded info page's default accent (`InfoOverlay`'s `0xffd24a`). */
export const INFO_ACCENT_FILL = 0xffd24a;
export const INFO_SYMBOL_ROW_WIDTH = 330;
export const INFO_SYMBOL_ROW_HEIGHT = 130;
const INFO_SYMBOL_ICON_SIZE = 104;
/** A rig's bounds are tight to its art, so at an equal box it reads bigger than a padded sprite
 *  (the coded page's `RIG_ICON_FILL`). */
const INFO_RIG_ICON_FILL = 0.55;
export const PAYLINE_GRID_WIDTH = 220;
export const PAYLINE_GRID_HEIGHT = 110;

/** The rig twin of a card's icon sprite: a symbol whose static art is a rig plays it here. */
const infoIconRig = (
	id: string,
	x: number,
	y: number,
	size: number,
	valueBindings?: ValueBinding[],
): LayoutNode => ({
	id,
	label: 'Icon rig',
	kind: 'spine',
	x,
	y,
	anchor: { x: 0.5, y: 0.5 },
	assetKey: '',
	width: size * INFO_RIG_ICON_FILL,
	height: size * INFO_RIG_ICON_FILL,
	loop: true,
	paramBindings: { assetKey: 'iconRig', defaultAnimation: 'iconAnimation' },
	...(valueBindings ? { valueBindings } : {}),
});

/** A number param added as it is (identity, unclamped) to `target`, or multiplied in (`scale`). */
const byParam = (target: ValueBinding['target'], param: string): ValueBinding => ({
	target,
	param,
	inMin: 0,
	inMax: 1,
	outMin: 0,
	outMax: 1,
	clamp: false,
});
/** The `infoRuleBlock` picture's place and size, fed per block (`infoRuleBlockLayout`). */
const INFO_RULE_PICTURE_BINDINGS: ValueBinding[] = [
	byParam('x', 'pictureX'),
	byParam('y', 'pictureY'),
	byParam('scale', 'pictureScale'),
];
/** The `infoRuleBlock` texts' offset beside or under the picture. */
const INFO_RULE_TEXT_BINDINGS: ValueBinding[] = [byParam('x', 'textX'), byParam('y', 'textY')];

/** The icon params every info card takes from its item — a sprite region, or a rig and animation. */
const INFO_ICON_PARAMS: ComponentParam[] = [
	{ key: 'iconKey', kind: 'string', engineProvided: true },
	{ key: 'iconRig', kind: 'string', engineProvided: true },
	{ key: 'iconAnimation', kind: 'string', engineProvided: true },
];

/**
 * One PAYING SYMBOL of the paytable page: its static art and its pays at the current bet, one line
 * per count (`x5   $10.00`), as the coded page lists them. `pay5`…`pay2` carry each count's amount
 * alone, for an author who lays the counts out in their own text boxes.
 */
export const INFO_SYMBOL_ROW_DEF: ComponentDef = {
	id: 'infoSymbolRow',
	name: 'Info Symbol Row',
	version: 1,
	scope: 'shared',
	category: 'ui',
	// Kind-gated: a paytable row, offered with the info screens to a kind with a board of paying
	// symbols (every slot kind, match-3). Palette only: the info page seeds place it on any kind.
	capability: 'board',
	root: {
		id: 'infoSymbolRow-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'infoSymbolRow-plate',
				label: 'Plate',
				kind: 'rect',
				x: INFO_SYMBOL_ROW_WIDTH * 0.5,
				y: INFO_SYMBOL_ROW_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				width: INFO_SYMBOL_ROW_WIDTH,
				height: INFO_SYMBOL_ROW_HEIGHT,
				color: 0x000000,
				alpha: 0.25,
				borderRadius: 16,
				paramBindings: { color: 'plateColor' },
			},
			{
				id: 'infoSymbolRow-icon',
				label: 'Icon',
				kind: 'sprite',
				x: 20 + INFO_SYMBOL_ICON_SIZE * 0.5,
				y: INFO_SYMBOL_ROW_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: '',
				width: INFO_SYMBOL_ICON_SIZE,
				height: INFO_SYMBOL_ICON_SIZE,
				paramBindings: { assetKey: 'iconKey' },
			},
			infoIconRig(
				'infoSymbolRow-rig',
				20 + INFO_SYMBOL_ICON_SIZE * 0.5,
				INFO_SYMBOL_ROW_HEIGHT * 0.5,
				INFO_SYMBOL_ICON_SIZE,
			),
			{
				id: 'infoSymbolRow-payouts',
				label: 'Payouts',
				kind: 'text',
				x: 40 + INFO_SYMBOL_ICON_SIZE,
				y: INFO_SYMBOL_ROW_HEIGHT * 0.5,
				anchor: { x: 0, y: 0.5 },
				text: 'x5   0.00\nx4   0.00\nx3   0.00',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: 26,
					fontWeight: '600',
					fill: HUD_FILL,
					lineHeight: 34,
				},
				paramBindings: {
					text: 'payouts',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'textColor',
				},
				preview: { style: 'text', textParam: 'payouts' },
			},
		],
	},
	params: [
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		{ key: 'fontSize', kind: 'number', default: 26 },
		{ key: 'textColor', kind: 'color', default: HUD_FILL, label: 'text colour' },
		{ key: 'plateColor', kind: 'color', default: 0x000000, label: 'plate colour' },
		{ key: 'symbol', kind: 'string', engineProvided: true },
		...INFO_ICON_PARAMS,
		{ key: 'payouts', kind: 'string', engineProvided: true },
		{ key: 'pay5', kind: 'string', engineProvided: true },
		{ key: 'pay4', kind: 'string', engineProvided: true },
		{ key: 'pay3', kind: 'string', engineProvided: true },
		{ key: 'pay2', kind: 'string', engineProvided: true },
	],
};

/**
 * One BLOCK of a rules page: its heading (the figure appended, as the coded page prints it), its
 * wrapping body, and its picture — a symbol's art or an atlas region — left, right or above the
 * text at its authored size. The authored pose is a medium picture on the left; each block's
 * `pictureX` / `pictureY` / `pictureScale` / `textX` / `textY` / `textWidth` move it from there
 * (`infoPages.ts` `infoRuleBlockLayout`). Heights differ with the text, so the seeded rules screen
 * stacks these in a MEASURED, scrolling column — never shrunk.
 */
export const INFO_RULE_BLOCK_DEF: ComponentDef = {
	id: 'infoRuleBlock',
	name: 'Info Rule Block',
	version: 1,
	scope: 'shared',
	category: 'ui',
	// Kind-gated: a rules card, offered with the info screens to a kind with a board (every slot
	// kind, match-3). Palette only: the info page seeds place it on any kind.
	capability: 'board',
	root: {
		id: 'infoRuleBlock-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'infoRuleBlock-spacer',
				label: 'Width',
				kind: 'rect',
				x: INFO_RULE_BLOCK_WIDTH * 0.5,
				y: INFO_RULE_BLOCK_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				width: INFO_RULE_BLOCK_WIDTH,
				height: INFO_RULE_BLOCK_HEIGHT,
				color: 0x000000,
				alpha: 0,
			},
			{
				id: 'infoRuleBlock-icon',
				label: 'Picture',
				kind: 'sprite',
				x: INFO_RULE_ICON_SIZE * 0.5,
				y: INFO_RULE_ICON_SIZE * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: '',
				width: INFO_RULE_ICON_SIZE,
				height: INFO_RULE_ICON_SIZE,
				keepAspect: true,
				paramBindings: { assetKey: 'iconKey', region: 'pictureFrame' },
				valueBindings: INFO_RULE_PICTURE_BINDINGS,
			},
			infoIconRig(
				'infoRuleBlock-rig',
				INFO_RULE_ICON_SIZE * 0.5,
				INFO_RULE_ICON_SIZE * 0.5,
				INFO_RULE_ICON_SIZE,
				INFO_RULE_PICTURE_BINDINGS,
			),
			{
				id: 'infoRuleBlock-heading',
				label: 'Heading',
				kind: 'text',
				x: INFO_RULE_TEXT_X,
				y: 0,
				anchor: { x: 0, y: 0 },
				text: 'HEADING',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: INFO_RULE_HEADING_SIZE,
					fontWeight: '700',
					fill: INFO_ACCENT_FILL,
					wordWrap: true,
					wordWrapWidth: INFO_RULE_TEXT_WIDTH,
				},
				paramBindings: {
					text: 'heading',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'headingSize',
					'style.fill': 'headingColor',
					'style.wordWrapWidth': 'textWidth',
				},
				valueBindings: INFO_RULE_TEXT_BINDINGS,
				preview: { style: 'text', textParam: 'heading' },
			},
			{
				id: 'infoRuleBlock-body',
				label: 'Body',
				kind: 'text',
				x: INFO_RULE_TEXT_X,
				y: INFO_RULE_HEADING_SIZE * 1.6,
				anchor: { x: 0, y: 0 },
				text: 'The rule, in a sentence or two.',
				style: {
					fontFamily: HUD_FONT_FAMILY,
					fontSize: INFO_RULE_BODY_SIZE,
					fontWeight: '500',
					fill: HUD_FILL,
					wordWrap: true,
					wordWrapWidth: INFO_RULE_TEXT_WIDTH,
					lineHeight: INFO_RULE_BODY_SIZE * 1.3,
				},
				paramBindings: {
					text: 'body',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'bodySize',
					'style.fill': 'textColor',
					'style.wordWrapWidth': 'textWidth',
				},
				valueBindings: INFO_RULE_TEXT_BINDINGS,
				preview: { style: 'text', textParam: 'body' },
			},
		],
	},
	params: [
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		{ key: 'headingSize', kind: 'number', default: INFO_RULE_HEADING_SIZE, label: 'heading size' },
		{ key: 'bodySize', kind: 'number', default: INFO_RULE_BODY_SIZE, label: 'body size' },
		{ key: 'headingColor', kind: 'color', default: INFO_ACCENT_FILL, label: 'heading colour' },
		{ key: 'textColor', kind: 'color', default: HUD_FILL, label: 'body colour' },
		{ key: 'heading', kind: 'string', engineProvided: true },
		{ key: 'body', kind: 'string', engineProvided: true },
		...INFO_ICON_PARAMS,
		{ key: 'pictureFrame', kind: 'string', engineProvided: true },
		...(['pictureX', 'pictureY', 'pictureScale', 'textX', 'textY', 'textWidth'] as const).map(
			(key): ComponentParam => ({ key, kind: 'number', engineProvided: true }),
		),
	],
};

/**
 * One PAYLINE: the line's cell in each reel lit on a mini board, in the line's colour, its number
 * beside it. The board is the coded `PaylineGrid` part (a board of any reels × rows is not a fixed
 * node tree), fitted inside the card's `width` × `height`.
 */
export const PAYLINE_GRID_DEF: ComponentDef = {
	id: 'paylineGrid',
	name: 'Payline Grid',
	version: 1,
	scope: 'shared',
	category: 'ui',
	// Kind-gated (a payline diagram: offered with the info screens, to a kind with a board — every
	// slot kind, as the kind's win model can change in the config). Palette only.
	capability: 'board',
	root: {
		id: 'paylineGrid-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'paylineGrid-plate',
				label: 'Plate',
				kind: 'rect',
				x: PAYLINE_GRID_WIDTH * 0.5,
				y: PAYLINE_GRID_HEIGHT * 0.5,
				anchor: { x: 0.5, y: 0.5 },
				width: PAYLINE_GRID_WIDTH,
				height: PAYLINE_GRID_HEIGHT,
				color: 0x000000,
				alpha: 0,
				paramBindings: { color: 'plateColor' },
			},
			{
				id: 'paylineGrid-board',
				label: 'Board',
				kind: 'container',
				x: 0,
				y: 0,
				bind: { component: 'PaylineGrid' },
				preview: { w: PAYLINE_GRID_WIDTH, h: PAYLINE_GRID_HEIGHT, style: 'tile' },
				children: [],
			},
		],
	},
	params: [
		{ key: 'width', kind: 'number', default: PAYLINE_GRID_WIDTH, label: 'board box width' },
		{ key: 'height', kind: 'number', default: PAYLINE_GRID_HEIGHT, label: 'board box height' },
		{ key: 'offColor', kind: 'color', default: 0x3a3a3a, label: 'unlit cell colour' },
		{ key: 'plateColor', kind: 'color', default: 0x000000, label: 'plate colour' },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY, label: 'font' },
		{ key: 'index', kind: 'string', engineProvided: true },
		{ key: 'pattern', kind: 'string', engineProvided: true },
		{ key: 'rows', kind: 'number', engineProvided: true },
		{ key: 'color', kind: 'color', default: INFO_ACCENT_FILL, engineProvided: true },
	],
};

// ─── Segmented counter (a count-mode repeater, `RepeaterNode.count`) ─────────────────────────────
//
// One segment per spin of a count the engine feeds (respins, free spins), lit while the spins left
// reach its position — the Hold and Win respin bar's look, drawn from plain nodes and a state
// machine, so a copy re-skins and re-binds with no code. Offered to every kind; placed only by an
// author.

export const SEGMENTED_COUNTER_ID = 'segmentedCounter';
export const SEGMENTED_COUNTER_SEGMENT_ID = 'segmentedCounterSegment';
/** The node names the segment's timelines bind (labels, unique within the def). */
export const SEGMENTED_COUNTER_SEGMENT_NODES = { lit: 'lit', unlit: 'unlit' } as const;
/** The segment's number input the bar passes the live count to. */
export const SEGMENTED_COUNTER_VALUE_INPUT = 'value';
const segmentTimelineId = (suffix: string): string =>
	`c_${SEGMENTED_COUNTER_SEGMENT_ID.toLowerCase()}_${suffix}`;
export const SEGMENTED_COUNTER_LIT_TIMELINE_ID = segmentTimelineId('lit');
export const SEGMENTED_COUNTER_UNLIT_TIMELINE_ID = segmentTimelineId('unlit');
const SEGMENT_WIDTH = 80;
const SEGMENT_HEIGHT = 56;

/**
 * A segment's look in one state: a fill (`litColor` / `unlitColor`) under optional art. Its machine
 * keys the group's `alpha`, so the group carries an explicit `alpha: 1`: the fold hands a keyed 1
 * back as the node's own alpha, and with none the 0 of the other state would stay on screen.
 */
const segmentLook = (lit: boolean): LayoutNode => {
	const state = lit ? 'lit' : 'unlit';
	const name = lit ? 'Lit' : 'Unlit';
	return {
		id: `${SEGMENTED_COUNTER_SEGMENT_ID}-${state}`,
		label: SEGMENTED_COUNTER_SEGMENT_NODES[state],
		kind: 'container',
		x: 0,
		y: 0,
		alpha: 1,
		children: [
			{
				id: `${SEGMENTED_COUNTER_SEGMENT_ID}-${state}Fill`,
				label: `${name} fill`,
				kind: 'rect',
				x: 0,
				y: 0,
				anchor: { x: 0, y: 0 },
				width: SEGMENT_WIDTH,
				height: SEGMENT_HEIGHT,
				color: lit ? 0xf5a623 : 0x5a1414,
				borderRadius: 8,
				paramBindings: { color: `${state}Color` },
			},
			{
				id: `${SEGMENTED_COUNTER_SEGMENT_ID}-${state}Art`,
				label: `${name} art`,
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0, y: 0 },
				assetKey: '',
				width: SEGMENT_WIDTH,
				height: SEGMENT_HEIGHT,
				paramBindings: { region: `${state}Image` },
				preview: { w: SEGMENT_WIDTH, h: SEGMENT_HEIGHT, style: 'tile' },
			},
		],
	};
};

/**
 * One segment of a {@link SEGMENTED_COUNTER_DEF}: the repeater hands it its 1-based `index` and the
 * `count`, and passes the bar's live value to its `value` input. Its machine shows `lit` while
 * `value >= index` and `unlit` below — 3 left of 3 lights all three, 1 left lights the first only.
 * It enters `Unlit` and takes `Lit` on its first evaluation, ahead of the first frame drawn.
 * Re-skin it with `litImage` / `unlitImage` (over the fills, which `litColor` / `unlitColor`
 * recolour); its label shows `index`.
 */
export const SEGMENTED_COUNTER_SEGMENT_DEF: ComponentDef = {
	id: SEGMENTED_COUNTER_SEGMENT_ID,
	name: 'Counter Segment',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: `${SEGMENTED_COUNTER_SEGMENT_ID}-root`,
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			segmentLook(false),
			segmentLook(true),
			{
				id: `${SEGMENTED_COUNTER_SEGMENT_ID}-label`,
				label: 'Number',
				kind: 'text',
				x: SEGMENT_WIDTH / 2,
				y: SEGMENT_HEIGHT / 2,
				anchor: { x: 0.5, y: 0.5 },
				text: '1',
				style: {
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: 30,
					fill: 0xffffff,
					stroke: { color: 0x000000, width: 4 },
				},
				paramBindings: { text: 'index', 'style.fill': 'labelColor' },
				preview: { style: 'text', textParam: 'index' },
			},
		],
	},
	params: [
		{
			key: 'index',
			kind: 'number',
			default: 1,
			label: 'position, 1 = the first (the bar sets it)',
		},
		{ key: 'count', kind: 'number', default: 3, label: 'segments in the bar (the bar sets it)' },
		{ key: 'litColor', kind: 'color', default: 0xf5a623, label: 'fill while lit' },
		{ key: 'unlitColor', kind: 'color', default: 0x5a1414, label: 'fill while dark' },
		{ key: 'litImage', kind: 'image', label: 'art while lit' },
		{ key: 'unlitImage', kind: 'image', label: 'art while dark' },
		{ key: 'labelColor', kind: 'color', default: 0xffffff, label: 'number colour' },
	],
	inputs: [
		{
			id: SEGMENTED_COUNTER_VALUE_INPUT,
			kind: 'number',
			default: 3,
			note: 'How many are lit (the bar passes its live count).',
		},
	],
	stateMachine: {
		layers: [
			{
				id: 'light',
				name: 'Light',
				entry: 'Unlit',
				states: [
					{ id: 'Unlit', timeline: SEGMENTED_COUNTER_UNLIT_TIMELINE_ID },
					{ id: 'Lit', timeline: SEGMENTED_COUNTER_LIT_TIMELINE_ID },
				],
				transitions: [
					{
						id: 'light-on',
						from: 'Unlit',
						to: 'Lit',
						conditions: [{ input: SEGMENTED_COUNTER_VALUE_INPUT, op: '>=', param: 'index' }],
					},
					{
						id: 'light-off',
						from: 'Lit',
						to: 'Unlit',
						conditions: [{ input: SEGMENTED_COUNTER_VALUE_INPUT, op: '<', param: 'index' }],
					},
				],
			},
		],
	},
};

/**
 * A SEGMENTED COUNTER: one {@link SEGMENTED_COUNTER_SEGMENT_DEF} per spin of the engine number
 * `countSource` names, in a centred row, each lit while `valueSource` reaches it. Respins by
 * default (`respinsStart` / `respinsLeft`); `freeSpinsTotal` / `freeSpinsLeft` count free spins.
 * `backgroundImage` draws behind the row (none by default). The count and the lit value are the
 * repeater's `count.source` and `passInputs`, templated on these two params.
 */
export const SEGMENTED_COUNTER_DEF: ComponentDef = {
	id: SEGMENTED_COUNTER_ID,
	name: 'Segmented Counter',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: `${SEGMENTED_COUNTER_ID}-root`,
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: `${SEGMENTED_COUNTER_ID}-background`,
				label: 'Background',
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: '',
				width: 300,
				height: 76,
				paramBindings: { region: 'backgroundImage' },
				preview: { w: 300, h: 76, style: 'tile' },
			},
			{
				id: `${SEGMENTED_COUNTER_ID}-segments`,
				label: 'Segments',
				kind: 'repeater',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				source: '',
				componentId: SEGMENTED_COUNTER_SEGMENT_ID,
				layout: { direction: 'row', gap: 6 },
				count: { source: '{countSource}', preview: 3 },
				passInputs: { [SEGMENTED_COUNTER_VALUE_INPUT]: '{valueSource}' },
				previewInputs: { [SEGMENTED_COUNTER_VALUE_INPUT]: 2 },
			},
		],
	},
	params: [
		{
			key: 'countSource',
			kind: 'string',
			default: 'respinsStart',
			label: 'how many segments (an engine number)',
			options: ['respinsStart', 'freeSpinsTotal'],
		},
		{
			key: 'valueSource',
			kind: 'string',
			default: 'respinsLeft',
			label: 'how many are lit (an engine number)',
			options: ['respinsLeft', 'freeSpinsLeft', 'freeSpinsPlayed'],
		},
		{ key: 'backgroundImage', kind: 'image', label: 'art behind the segments' },
	],
};

// ─── Hold and Win (design `docs/design/hold-and-win.md` §5, Phase 6) ─────────────────────────────
//
// Kind-gated (`capability: 'holdAndWin'`): the Scene Editor offers them only to a project with the
// Hold and Win feature — the Pot Meter (`'pots'`) also to one with the pots overlay add-on. Each
// one's moving parts are engine-fed — the counter, jackpot tiles and total bar through the
// {@link HOLD_AND_WIN_VALUE_SOURCE_KEYS} feeds, the pot / letters / wheel through coded parts
// (`apps/lines`) that read the same state. Sizes are in the shared runtime's cell units
// (`SYMBOL_SIZE = 120`).

const HW_FONT_SIZE = 34;
const HW_CAPTION_SIZE = 22;
/** Gold — the jackpot / total figures. */
const HW_VALUE_FILL = 0xffd35c;

/**
 * How a Hold and Win panel (the Jackpot Tile, the Total Win Bar) draws its caption and value: the
 * Hold and Win template copies it to draw the same panels as plain nodes.
 */
export const HOLD_AND_WIN_PANEL_STYLE = {
	fontFamily: HUD_FONT_FAMILY,
	captionSize: HW_CAPTION_SIZE,
	captionFill: HUD_FILL,
	valueSize: HW_FONT_SIZE,
	valueFill: HW_VALUE_FILL,
	/** The caption's and the value's y, as fractions of the panel's height. */
	captionY: -0.2,
	valueY: 0.18,
} as const;

const HW_SOURCE_PARAM_OPTIONS = [
	...HOLD_AND_WIN_VALUE_SOURCE_KEYS,
	...PLATFORM_JACKPOT_VALUE_SOURCE_KEYS,
	...VALUE_SOURCE_KEYS,
];
const HW_VISIBILITY_OPTIONS = [
	VISIBLE_SOURCE_NONE,
	...HOLD_AND_WIN_VISIBILITY_SOURCE_KEYS,
	...PLATFORM_JACKPOT_VISIBILITY_SOURCE_KEYS,
	...VISIBILITY_SOURCE_KEYS,
];

type HoldAndWinPanel = {
	id: string;
	name: string;
	caption: string;
	sample: string;
	source: string;
	width: number;
	height: number;
	visibleSource?: string;
	note: string;
	/** The param the panel's signal scope comes from, and its kind (`ComponentDef.signalScope`). */
	signalScope?: { param: string; kind: SignalScopeKind };
};

/**
 * A caption over an engine-fed value on an author-picked frame — the respin counter, a jackpot tile
 * and the total win bar. PLAIN-NODE path, like {@link FREE_SPIN_COUNTER_DEF}: the frame is a sprite
 * whose `region` is the `frameImage` param (none picked ⇒ text only), the caption is the `label`
 * param, and the value text is the `value` the instance's `source` feeds, through that source's own
 * formatter (currency for a jackpot or the total).
 */
const holdAndWinPanel = (panel: HoldAndWinPanel): ComponentDef => ({
	id: panel.id,
	name: panel.name,
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	...(panel.signalScope
		? { signalScope: panel.signalScope.param, signalScopeKind: panel.signalScope.kind }
		: {}),
	root: {
		id: `${panel.id}-root`,
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: `${panel.id}-frame`,
				label: 'Frame',
				kind: 'sprite',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				assetKey: '',
				width: panel.width,
				height: panel.height,
				paramBindings: { region: 'frameImage', tint: 'frameTint' },
				preview: { w: panel.width, h: panel.height, style: 'tile' },
			},
			{
				id: `${panel.id}-caption`,
				label: 'Caption',
				kind: 'text',
				x: 0,
				y: panel.height * HOLD_AND_WIN_PANEL_STYLE.captionY,
				anchor: { x: 0.5, y: 0.5 },
				text: panel.caption,
				style: { fontFamily: HUD_FONT_FAMILY, fontSize: HW_CAPTION_SIZE, fill: HUD_FILL },
				paramBindings: {
					text: 'label',
					'style.fontFamily': 'fontFamily',
					'style.fill': 'captionFill',
				},
				preview: { style: 'text', textParam: 'label' },
			},
			{
				id: `${panel.id}-value`,
				label: 'Value',
				kind: 'text',
				x: 0,
				y: panel.height * HOLD_AND_WIN_PANEL_STYLE.valueY,
				anchor: { x: 0.5, y: 0.5 },
				text: panel.sample,
				style: { fontFamily: HUD_FONT_FAMILY, fontSize: HW_FONT_SIZE, fill: HW_VALUE_FILL },
				paramBindings: {
					text: 'value',
					'style.fontFamily': 'fontFamily',
					'style.fontSize': 'fontSize',
					'style.fill': 'fill',
				},
				preview: { style: 'text', textParam: 'value' },
			},
		],
	},
	params: [
		{ key: 'source', kind: 'string', options: HW_SOURCE_PARAM_OPTIONS, default: panel.source },
		{
			key: 'visibleSource',
			kind: 'string',
			options: HW_VISIBILITY_OPTIONS,
			...(panel.visibleSource ? { default: panel.visibleSource } : {}),
		},
		{ key: 'label', kind: 'string', default: panel.caption },
		{ key: 'frameImage', kind: 'image', label: 'frame image' },
		{ key: 'frameTint', kind: 'color' },
		{ key: 'fill', kind: 'color', default: HW_VALUE_FILL },
		{ key: 'captionFill', kind: 'color', default: HUD_FILL },
		{ key: 'fontSize', kind: 'number', default: HW_FONT_SIZE },
		{ key: 'fontFamily', kind: 'string', default: HUD_FONT_FAMILY },
		{ key: 'countUp', kind: 'boolean', default: false },
		{ key: 'value', kind: 'number', engineProvided: true, label: panel.note },
	],
});

/** A coded part's box in the editor (the game draws the real thing). */
const codedPart = (id: string, label: string, component: string, w: number, h: number) =>
	({
		id,
		label,
		kind: 'container',
		x: 0,
		y: 0,
		bind: { component, props: { boundToInstance: true } },
		preview: { w, h, style: 'tile' },
		children: [],
	}) satisfies LayoutNode;

/**
 * A plain-node panel moved INSIDE a coded part (Phase 12c — the Respin Counter, the Jackpot Tile,
 * the Total Win Bar):
 * the panel's nodes keep their ids (so a saved copy's bindings merge by id) and become the part's
 * `skin`; the part adds the behaviour the static node model can't express. The part sits at the
 * panel's origin with the panel's box, so placements and the editor's selection box are unchanged.
 */
const panelInPart = (
	panel: ComponentDef,
	part: { id: string; label: string; component: string; width: number; height: number },
	extraParams: ComponentParam[],
): ComponentDef => ({
	...panel,
	root: {
		...panel.root,
		children: [
			{
				...codedPart(part.id, part.label, part.component, part.width, part.height),
				children: panel.root.children,
			},
		],
	},
	params: [...(panel.params ?? []), ...extraParams],
});

const RESPIN_COUNTER_PANEL = holdAndWinPanel({
	id: 'respinCounter',
	name: 'Respin Counter',
	caption: 'RESPINS',
	sample: '3',
	source: 'respinsLeft',
	visibleSource: 'respinCounterShow',
	width: 240,
	height: 96,
	note: 'respins left (engine)',
});

/**
 * "RESPINS 3" — the respins left, shown for the whole feature (`respinCounterShow`). SKINNABLE
 * (Phase 12c): the panel's frame, caption and value sit INSIDE the coded `Counter` part, which
 * pulses them on every reset and "+N" (`pulseScale`, 1 = still, as the authored counter always was),
 * registers the `respinCounter` anchor the "+N" flies into and counts the instance in as the
 * counter. With nothing inside, the part draws the coded counter. It `standsFor` the part, so a
 * counter saved before the part existed (its nodes at the root) still registers through a stand-in.
 * Same node ids as the plain panel, so its bindings merge by id.
 */
export const RESPIN_COUNTER_DEF: ComponentDef = {
	...panelInPart(
		RESPIN_COUNTER_PANEL,
		{
			id: 'respinCounter-counter',
			label: 'Counter',
			component: 'RespinCounterPart',
			width: 240,
			height: 96,
		},
		[
			{
				key: 'pulseScale',
				kind: 'number',
				default: 1,
				label: 'pulse on a reset or "+N" (1 = none)',
			},
		],
	),
	standsFor: 'RespinCounterPart',
};

const JACKPOT_TILE_PANEL = holdAndWinPanel({
	id: 'jackpotTile',
	name: 'Jackpot Tile',
	caption: 'GRAND',
	sample: '2,000.00 $',
	source: 'jackpot.grand',
	width: 240,
	height: 96,
	note: 'jackpot × total bet (engine)',
	// `jackpot.grand` scopes the tile to the GRAND tier's signals (`jackpotWin`), so a celebration
	// authored inside the tile plays on the tile whose tier was won.
	signalScope: { param: 'source', kind: 'tier' },
});

/**
 * One jackpot's name and its value at the current bet. The bar places four. SKINNABLE (Phase 12c):
 * the panel's frame, caption and value sit INSIDE the coded `Tile` part, which pulses them when the
 * tile's own tier is won (`winPulseScale`, 1 = still, as the tile always was) — a `jackpot.<tier>`
 * source on a Hold and Win jackpot win, a `platformJackpot.<tier>` one on the platform's. The tile
 * registers nothing (nothing flies to it, and no coded tile steps aside for it), so it stands for
 * no part: a tile saved before the part keeps drawing and only lacks the pulse.
 */
export const JACKPOT_TILE_DEF: ComponentDef = panelInPart(
	JACKPOT_TILE_PANEL,
	{ id: 'jackpotTile-tile', label: 'Tile', component: 'JackpotTilePart', width: 240, height: 96 },
	[
		{
			key: 'winPulseScale',
			kind: 'number',
			default: 1,
			label: 'pulse when its tier is won (1 = none)',
		},
	],
);

const TOTAL_WIN_BAR_PANEL = holdAndWinPanel({
	id: 'totalWinBar',
	name: 'Total Win Bar',
	caption: 'TOTAL WIN',
	sample: '12.50 $',
	source: 'featureTotal',
	visibleSource: 'respinCounterShow',
	width: 360,
	height: 96,
	note: 'feature total (engine)',
});

/**
 * "TOTAL WIN" — what the feature has won (`featureTotal`, the same figure as the HUD's win meter).
 * SKINNABLE (Phase 12c): the panel's frame, caption and value sit INSIDE the coded `Bar` part. With
 * `catchesCoins` on, the part registers `TOTAL_WIN_BAR_ANCHOR`, so the feature end's coins (and a
 * swept Grand column's) fly into this bar instead of the HUD's win meter. It pulses on each coin that
 * lands (`landPulseScale`). Both are off by default: the bar never caught the coins, so every
 * existing game flies them where it always did. It `standsFor` the part, so a bar drawn without it
 * still catches the coins through a stand-in.
 */
export const TOTAL_WIN_BAR_DEF: ComponentDef = {
	...panelInPart(
		TOTAL_WIN_BAR_PANEL,
		{ id: 'totalWinBar-bar', label: 'Bar', component: 'TotalWinBarPart', width: 360, height: 96 },
		[
			{
				key: 'catchesCoins',
				kind: 'boolean',
				default: false,
				label: 'coins fly here at the feature end',
			},
			{
				key: 'landPulseScale',
				kind: 'number',
				default: 1,
				label: 'pulse on each coin that lands (1 = none)',
			},
		],
	),
	standsFor: 'TotalWinBarPart',
};

export const JACKPOT_TIERS = ['mini', 'minor', 'major', 'grand'] as const;
/** Tile pitch in the bar — a tile plus a 16px gap. */
export const JACKPOT_TILE_PITCH = 256;

/**
 * MINI · MINOR · MAJOR · GRAND, each a nested {@link JACKPOT_TILE_DEF} fed `jackpot.<tier>` — the
 * jackpot table every reference game (Grand, Super Hotfire Diamonds, 3 Pots of Egypt) shows. A tile
 * whose jackpot the project's config does not declare reads empty.
 */
export const JACKPOT_BAR_DEF: ComponentDef = {
	id: 'jackpotBar',
	name: 'Jackpot Bar',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'jackpotBar-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: JACKPOT_TIERS.map((tier, index): LayoutNode => ({
			id: `jackpotBar-${tier}`,
			label: tier.toUpperCase(),
			kind: 'componentInstance',
			componentId: JACKPOT_TILE_DEF.id,
			x: (index - (JACKPOT_TIERS.length - 1) / 2) * JACKPOT_TILE_PITCH,
			y: 0,
			params: { source: `jackpot.${tier}`, label: tier.toUpperCase() },
		})),
	},
};

/**
 * The OPERATOR PLATFORM JACKPOT's bar — any kind (design `hold-and-win.md` §7 11c): MINI · MINOR ·
 * MAJOR · GRAND {@link JACKPOT_TILE_DEF}s fed `platformJackpot.<tier>`, the platform's own live values,
 * each gated `platformJackpotShow` so the bar stays hidden in a game whose operator runs none.
 * Offered to every kind; the tiles inside it are the Hold and Win ones, restyled per instance.
 */
export const PLATFORM_JACKPOT_BAR_DEF: ComponentDef = {
	id: 'platformJackpotBar',
	name: 'Platform Jackpot Bar',
	version: 1,
	scope: 'shared',
	category: 'ui',
	root: {
		id: 'platformJackpotBar-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: JACKPOT_TIERS.map((tier, index): LayoutNode => ({
			id: `platformJackpotBar-${tier}`,
			label: tier.toUpperCase(),
			kind: 'componentInstance',
			componentId: JACKPOT_TILE_DEF.id,
			x: (index - (JACKPOT_TIERS.length - 1) / 2) * JACKPOT_TILE_PITCH,
			y: 0,
			params: {
				source: `platformJackpot.${tier}`,
				visibleSource: 'platformJackpotShow',
				label: tier.toUpperCase(),
			},
		})),
	},
};

/**
 * ONE persistent meter (a 3 Pots pot): its level bar, "<ID> level/max", what a full one activates,
 * a size step at each of the meter's `sizeStages` and a pulse when it fills. The coded `PotMeter`
 * reads `meter.<id>.level` / `meter.<id>.max` for its `meter` param and registers the
 * `meter:<id>` anchor the specials fly into. A meter the config does not declare draws nothing.
 *
 * SKINNABLE (Phase 12c): the {@link POT_SKIN_PARAMS} swap the coded bar for the author's art per
 * instance, and nodes the author puts INSIDE the `Pot` part replace its coded drawing while the
 * part keeps the level, stages, pulse, anchor and its count as that meter's pot. It `standsFor` the
 * part, so a copy whose `Pot` was deleted still registers as that meter's pot.
 */
export const POT_METER_DEF: ComponentDef = {
	id: 'potMeter',
	name: 'Pot Meter',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'pots',
	// Each placed pot hears its own meter's signals only (`potFill`, `potActivate`, …).
	signalScope: 'meter',
	signalScopeKind: 'meter',
	standsFor: 'PotMeter',
	root: {
		id: 'potMeter-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('potMeter-pot', 'Pot', 'PotMeter', 120, 60)],
	},
	params: [
		{ key: 'meter', kind: 'string', default: 'red', label: 'meter id (Game Config)' },
		{ key: 'scale', kind: 'number', default: 1 },
		...POT_SKIN_PARAMS,
	],
};

/** The coded column letter's font size: 0.36 of a 120 px cell (`HoldAndWinLetter`). */
const LETTER_FONT_SIZE = 43.2;

/** A column letter in one state, drawn the way the coded letter draws it in that state. */
const letterText = (lit: boolean): LayoutNode => ({
	id: lit ? 'letterTile-lit' : 'letterTile-dim',
	label: lit ? 'Letter (lit)' : 'Letter (dim)',
	kind: 'text',
	x: 0,
	y: 0,
	anchor: { x: 0.5, y: 0.5 },
	text: 'G',
	...(lit ? {} : { alpha: 0.45 }),
	style: {
		fontFamily: 'Arial',
		fontWeight: 'bold',
		fontSize: LETTER_FONT_SIZE,
		fill: lit ? 0xffd24a : 0x6b6b6b,
		stroke: { color: lit ? 0x7a3d00 : 0x000000, width: 6 },
	},
	paramBindings: { text: 'letter' },
	valueBindings: [
		{ target: 'visible', source: 'letter.{reel}.lit', ...(lit ? {} : { below: true }) },
	],
	preview: { style: 'text', textParam: 'letter' },
});

/** The art behind a column letter in one state (`tileImage` / `litTileImage`; none ⇒ nothing). */
const letterArt = (lit: boolean): LayoutNode => ({
	id: lit ? 'letterTile-litArt' : 'letterTile-art',
	label: lit ? 'Art (lit)' : 'Art (dim)',
	kind: 'sprite',
	x: 0,
	y: 0,
	anchor: { x: 0.5, y: 0.5 },
	assetKey: '',
	width: 100,
	height: 100,
	paramBindings: { region: lit ? 'litTileImage' : 'tileImage' },
	valueBindings: [
		{ target: 'visible', source: 'letter.{reel}.lit', ...(lit ? {} : { below: true }) },
	],
	preview: { w: 100, h: 100, style: 'tile' },
});

/**
 * One of Grand's column letters, for a Letters Strip to draw per reel (its `tile` param). SKINNABLE
 * (Phase 12c), the Jackpot Tile's pattern: the dim and lit art and letter sit INSIDE the coded
 * `Letter` part, which pulses them when the letter lights (`pulseScale`, the coded letter's 1.6 by
 * default). Each node shows in one state through a 12b `visible` binding on `letter.{reel}.lit`.
 * The strip feeds each tile its `reel` and `letter`; the tile is scoped by its reel (12a), so a cue
 * on **Letter lit** inside it plays on its own letter only. With nothing inside, the part draws the
 * coded letter. It registers nothing, so it stands for no part.
 */
export const LETTER_TILE_DEF: ComponentDef = {
	id: 'letterTile',
	name: 'Letter Tile',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	signalScope: 'reel',
	signalScopeKind: 'reel',
	root: {
		id: 'letterTile-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				...codedPart('letterTile-letter', 'Letter', 'LetterTilePart', 100, 100),
				children: [letterArt(false), letterArt(true), letterText(false), letterText(true)],
			},
		],
	},
	params: [
		{ key: 'reel', kind: 'number', default: 0, label: 'column (0 = the first; the strip sets it)' },
		{ key: 'letter', kind: 'string', default: 'G', label: 'the letter (the strip sets it)' },
		{ key: 'tileImage', kind: 'image', label: 'art behind the letter while dim' },
		{ key: 'litTileImage', kind: 'image', label: 'art behind the letter once lit' },
		{
			key: 'pulseScale',
			kind: 'number',
			default: 1.6,
			label: 'pulse when the letter lights (1 = none)',
		},
	],
};

/** What a mounted Letters Strip counts in under, whatever its id, so the coded row steps aside. */
export const LETTERS_STRIP_MOUNT = 'lettersStrip';

/**
 * Grand's column letters — one per reel, lit as its column completes. The coded `LettersStrip`
 * spells the config's `boardEnd.letters` at `spacing` px (the cell pitch, so the strip lines up with
 * the reels when centred on the board), and counts itself in as the letters row so the coded row
 * steps aside. SKINNABLE (Phase 12c): `tile` names a component each letter draws as (a project's
 * Letter Tile copy); blank, the default, draws the coded letters. It `standsFor` its part, so a
 * strip drawn without it still steps the coded row aside. A project whose board end is not column
 * letters draws nothing.
 */
export const LETTERS_STRIP_DEF: ComponentDef = {
	id: 'lettersStrip',
	name: 'Letters Strip',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'lettersStrip-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('lettersStrip-letters', 'Letters', 'LettersStrip', 600, 70)],
	},
	params: [
		{ key: 'spacing', kind: 'number', default: 120, label: 'letter pitch (px)' },
		{
			key: 'tile',
			kind: 'component',
			default: '',
			label: 'each letter drawn as (blank = the coded letters)',
			fedParams: ['reel', 'letter'],
		},
	],
	standsFor: 'LettersStrip',
};

/** What a mounted Line Overlay counts in under, whatever its id, so the coded coin-board line
 *  markers step aside (`docs/design/hold-and-win-coin-board.md` §1.4). */
export const LINE_OVERLAY_MOUNT = 'lineOverlay';

/**
 * A coin board's paying lines (`docs/design/hold-and-win-coin-board.md` §1.4): each active payline
 * as a path between its cells, and a numbered tab at each end of the board. Placed in the `respinBoard`
 * scene; like the cell tiles, WHERE it sits does not matter — the coded `LineOverlayPart` counts the
 * instance in as the Line Overlay and hands its look to the board, which draws the lines on its own
 * cells, so the coded overlay steps aside for a copy of any id. Not placed ⇒ the coded overlay, the
 * same look at the defaults below. Draws nothing on a game that is not a coin board.
 *
 * SKINNABLE (the Phase 12c pattern): the params restyle the lines (width, opacity, one colour for
 * all; blank keeps each line's `paylineColors` colour) and the tabs (shown, size, number colour).
 * It `standsFor` its part, so a copy whose author deleted the part to draw the lines with their own
 * nodes still steps the coded overlay aside. The locked cells' colour is the Game Config's
 * `inactiveOverlay`, drawn by the board, not this component.
 */
export const LINE_OVERLAY_DEF: ComponentDef = {
	id: 'lineOverlay',
	name: 'Line Overlay',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'lineOverlay-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('lineOverlay-lines', 'Lines', 'LineOverlayPart', 600, 360)],
	},
	params: [
		{ key: 'lineWidth', kind: 'number', default: 4.2, label: 'line width (px)' },
		{ key: 'lineAlpha', kind: 'number', default: 0.8, label: 'line opacity (0–1)' },
		{
			key: 'lineColor',
			kind: 'color',
			label: 'every line in one colour (blank = payline colours)',
		},
		{ key: 'showTabs', kind: 'boolean', default: true, label: 'numbered tab at each end' },
		{ key: 'tabScale', kind: 'number', default: 1, label: 'tab size (1 = the coded size)' },
		{ key: 'tabTextFill', kind: 'color', default: 0x111111, label: 'tab number colour' },
	],
	standsFor: 'LineOverlayPart',
};

/** What a mounted Wheel counts in under, whatever its id, so the coded wheel steps aside. */
export const WHEEL_MOUNT = 'wheel';

/**
 * The pre-feature wheel (Super Hotfire Diamonds) at the instance's position: the coded
 * `HoldAndWinWheelPart` draws the same art and spin as the coded board-centred wheel, and counts
 * itself in as the wheel, so that one steps aside for a copy of any id. Draws nothing until the
 * wheel beat puts a wheel up.
 *
 * SKINNABLE (Phase 12c), the Pot's pattern: art params (`WHEEL_SKIN_PARAMS`) swap the turning face,
 * the fixed rim and the pointer, and nodes the author puts inside the `Wheel` part turn with the
 * face, in place of the coded segments. The prize labels and the landed outline stay coded, each
 * behind a switch. Fixed decoration goes beside the part. It `standsFor` the part, so a wheel drawn
 * without it still steps the coded wheel aside.
 */
export const WHEEL_DEF: ComponentDef = {
	id: 'wheel',
	name: 'Wheel',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	capability: 'holdAndWin',
	root: {
		id: 'wheel-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('wheel-art', 'Wheel', 'HoldAndWinWheelPart', 440, 440)],
	},
	params: [{ key: 'radius', kind: 'number', default: 220 }, ...WHEEL_SKIN_PARAMS],
	standsFor: 'HoldAndWinWheelPart',
};

/**
 * The PACK REVEAL (`docs/design/pack-reveal.md`): a card pack the player slices open, the card
 * rising out back first, a rarity tease on its back, the flip and the foil. One coded part
 * (`PackRevealPart`), whose drawing is a lazy chunk only a game that places it fetches. It draws
 * nothing until a Flow `packRevealOpen` names it (`name`) and hands it cards; `packRevealSliced`,
 * `packRevealTeased`, `packRevealRevealed` and `packRevealDone` come back. Any slot kind can place it.
 */
export const PACK_REVEAL_DEF: ComponentDef = {
	id: 'packReveal',
	name: 'Pack Reveal',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'packReveal-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			codedPart(
				'packReveal-art',
				'Pack Reveal',
				'PackRevealPart',
				PACK_REVEAL_DEFAULTS.packWidth,
				PACK_REVEAL_DEFAULTS.packHeight,
			),
		],
	},
	params: PACK_REVEAL_PARAMS,
};

/**
 * THE FOIL CARD (`docs/design/pack-template.md` S1): one 3D card with a face, a back and a foil. It
 * plays nothing by itself: a project's copy animates it with timelines and a state machine, on the
 * card's keyable parameters (`FOIL_CARD_KEYS`), beside whatever nodes the author adds to it.
 */
export const FOIL_CARD_DEF: ComponentDef = {
	id: 'foilCard',
	name: 'Foil Card',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'foilCard-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			codedPart(
				'foilCard-card',
				'Card',
				'FoilCardPart',
				PACK_REVEAL_DEFAULTS.cardWidth,
				PACK_REVEAL_DEFAULTS.cardHeight,
			),
		],
	},
	params: FOIL_CARD_PARAMS,
};

/** THE FOIL PACK (`docs/design/pack-template.md` S1): the wrapper that is cut, torn and lit from
 *  inside, animated as the {@link FOIL_CARD_DEF} is, on `FOIL_PACK_KEYS`. */
export const FOIL_PACK_DEF: ComponentDef = {
	id: 'foilPack',
	name: 'Foil Pack',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'foilPack-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			codedPart(
				'foilPack-pack',
				'Pack',
				'FoilPackPart',
				PACK_REVEAL_DEFAULTS.packWidth,
				PACK_REVEAL_DEFAULTS.packHeight,
			),
		],
	},
	params: FOIL_PACK_PARAMS,
};

/** THE FOIL LIGHT (`docs/design/pack-template.md` S1): the rays and halo behind a pack or a card, lit
 *  by `FOIL_LIGHT_KEYS`. */
export const FOIL_LIGHT_DEF: ComponentDef = {
	id: 'foilLight',
	name: 'Foil Light',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	root: {
		id: 'foilLight-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('foilLight-light', 'Light', 'FoilLightPart', 600, 600)],
	},
	params: FOIL_LIGHT_PARAMS,
};

/** The coded wheel's radius (`HoldAndWinWheelPart`'s default), what the Prize Wheel is drawn at. */
const WHEEL_RADIUS = 220;
const WHEEL_SIZE = WHEEL_RADIUS * 2;
/** The coded segment and pointer outline. */
const WHEEL_EDGE = 0x1a1a1a;
const WHEEL_GOLD = 0xffd24a;

/** A Wheel Segment's nine looks, in `wheel.prize.<n>.look` order (`wheelPrizeLook`): the coded
 *  wheel's colours. */
const WHEEL_SEGMENT_LOOKS = [
	{ id: 'prize', label: 'Prize (1st, 3rd…)', color: 0x2f8fd0 },
	{ id: 'prizeAlt', label: 'Prize (2nd, 4th…)', color: 0x1f6fb0 },
	{ id: 'boost', label: 'Coin boost (1st, 3rd…)', color: 0x9a5fe8 },
	{ id: 'boostAlt', label: 'Coin boost (2nd, 4th…)', color: 0x7a3fd0 },
	{ id: 'mini', label: 'MINI', color: 0x3fbf5a },
	{ id: 'minor', label: 'MINOR', color: 0x2f7be0 },
	{ id: 'major', label: 'MAJOR', color: 0xe0452f },
	{ id: 'grand', label: 'GRAND', color: 0xe0b030 },
	{ id: 'jackpot', label: 'Other jackpot', color: 0xb06030 },
] as const;

/** What a Prize Wheel hands each segment, label and outline: its 1-based place and the count. */
const WHEEL_ITEM_PARAMS: ComponentParam[] = [
	{ key: 'index', kind: 'number', default: 1, label: 'segment (1 = under the pointer at rest)' },
	{ key: 'count', kind: 'number', default: 8, label: 'segments on the wheel' },
];

/** A slice of the wheel filling the item's box: its circle is the wheel, cut into `count`. */
const wheelWedge = (
	id: string,
	label: string,
	look: Pick<RectNode, 'color' | 'fillAlpha' | 'borderWidth' | 'borderColor'>,
	valueBindings: ValueBinding[],
): LayoutNode => ({
	id,
	label,
	kind: 'rect',
	x: WHEEL_RADIUS,
	y: WHEEL_RADIUS,
	anchor: { x: 0.5, y: 0.5 },
	width: WHEEL_SIZE,
	height: WHEEL_SIZE,
	shape: 'wedge',
	...look,
	paramBindings: { slices: 'count' },
	valueBindings,
});

/** A box the wheel's size, for a Prize Wheel's radial repeaters to turn about its centre. */
const wheelItemRoot = (id: string, children: LayoutNode[]): ContainerNode => ({
	id: `${id}-root`,
	kind: 'container',
	x: 0,
	y: 0,
	width: WHEEL_SIZE,
	height: WHEEL_SIZE,
	children,
});

/**
 * One segment of a Prize Wheel, drawn as the coded wheel draws it: a slice in its prize's colour,
 * outlined dark. Nine looks, one per kind of prize (`wheel.prize.{index}.look`), each shown by a
 * `visible` binding, so a look can be restyled or swapped for art on its own.
 */
export const WHEEL_SEGMENT_DEF: ComponentDef = {
	id: 'wheelSegment',
	name: 'Wheel Segment',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: wheelItemRoot(
		'wheelSegment',
		WHEEL_SEGMENT_LOOKS.map((look, at) =>
			wheelWedge(
				`wheelSegment-${look.id}`,
				look.label,
				{ color: look.color, borderWidth: 4, borderColor: WHEEL_EDGE },
				[
					...(at > 0
						? [{ target: 'visible', source: 'wheel.prize.{index}.look', threshold: at } as const]
						: []),
					{ target: 'visible', source: 'wheel.prize.{index}.look', threshold: at + 1, below: true },
				],
			),
		),
	),
	params: WHEEL_ITEM_PARAMS,
};

/** The coded prize label's size: 0.09 of the radius. */
const WHEEL_LABEL_SIZE = WHEEL_RADIUS * 0.09;

/**
 * One prize's label on a Prize Wheel, as the coded wheel writes it: white, outlined, 58% of the way
 * out along its segment and turned with it. Its text is the prize's (`wheel.prize.{index}.label`,
 * a long one broken at its last space: "COIN BOOST / ×2").
 */
export const WHEEL_LABEL_DEF: ComponentDef = {
	id: 'wheelLabel',
	name: 'Wheel Label',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: wheelItemRoot('wheelLabel', [
		{
			id: 'wheelLabel-text',
			label: 'Label',
			kind: 'text',
			x: WHEEL_RADIUS,
			y: WHEEL_RADIUS - WHEEL_RADIUS * 0.58,
			anchor: { x: 0.5, y: 0.5 },
			text: 'PRIZE',
			style: {
				align: 'center',
				fontFamily: 'Arial',
				fontWeight: 'bold',
				fontSize: WHEEL_LABEL_SIZE,
				fill: 0xffffff,
				stroke: { color: 0x000000, width: 4 },
			},
			paramBindings: { text: 'text' },
		},
	]),
	params: [
		{ key: 'text', kind: 'string', default: 'PRIZE', label: 'text (the prize’s in game)' },
		{
			key: 'source',
			kind: 'string',
			default: 'wheel.prize.{index}.label',
			label: 'live text source',
		},
		...WHEEL_ITEM_PARAMS,
		{ key: 'value', kind: 'number', engineProvided: true },
	],
};

/** The outline on the segment the wheel lands on (`wheel.prize.{index}.landed`), as coded. */
export const WHEEL_LANDED_DEF: ComponentDef = {
	id: 'wheelLanded',
	name: 'Wheel Landed',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: wheelItemRoot('wheelLanded', [
		wheelWedge(
			'wheelLanded-outline',
			'Landed',
			{ color: 0xffffff, fillAlpha: 0.18, borderWidth: 8, borderColor: 0xffffff },
			[{ target: 'visible', source: 'wheel.prize.{index}.landed' }],
		),
	]),
	params: WHEEL_ITEM_PARAMS,
};

/** One ring of a Prize Wheel: `componentId` per segment, turned about the wheel's centre. */
const wheelRing = (id: string, label: string, componentId: string): LayoutNode => ({
	id: `prizeWheel-${id}`,
	label,
	kind: 'repeater',
	x: 0,
	y: 0,
	anchor: { x: 0.5, y: 0.5 },
	source: '',
	componentId,
	layout: { direction: 'radial', gap: 0 },
	count: { source: 'wheelPrizes', preview: 8 },
});

/** A gold circle: the wheel's rim and hub, as coded. */
const wheelCircle = (
	id: string,
	label: string,
	radius: number,
	look: Pick<RectNode, 'color' | 'fillAlpha' | 'borderWidth' | 'borderColor'>,
): LayoutNode => ({
	id: `prizeWheel-${id}`,
	label,
	kind: 'rect',
	x: 0,
	y: 0,
	anchor: { x: 0.5, y: 0.5 },
	width: radius * 2,
	height: radius * 2,
	borderRadius: radius,
	...look,
});

/** The coded pointer's size (in radii) and where its centre sits, up from the wheel's centre. */
const WHEEL_POINTER = WHEEL_RADIUS * 0.14 * 1.4;
const WHEEL_POINTER_Y = -WHEEL_RADIUS - WHEEL_RADIUS * 0.14 * 0.2;

/**
 * THE PRE-FEATURE WHEEL AS PLAIN NODES (Super Hotfire Diamonds), drawn exactly as the coded wheel:
 * inside the coded `Wheel` part, which spins them and lands on the server's segment, a ring of
 * {@link WHEEL_SEGMENT_DEF}s (one per prize, `wheelPrizes`), the gold rim and hub, a ring of
 * {@link WHEEL_LABEL_DEF}s and a ring of {@link WHEEL_LANDED_DEF}s; beside the part, fixed, the
 * pointer, shown while a wheel is up. Every piece is the author's to restyle. It counts in as the
 * wheel, so the coded one steps aside, and it `standsFor` the part, so it still does with the
 * part taken out.
 */
export const PRIZE_WHEEL_DEF: ComponentDef = {
	id: 'prizeWheel',
	name: 'Prize Wheel',
	version: 1,
	scope: 'shared',
	category: 'overlay',
	capability: 'holdAndWin',
	root: {
		id: 'prizeWheel-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				...codedPart('prizeWheel-face', 'Wheel', 'HoldAndWinWheelPart', WHEEL_SIZE, WHEEL_SIZE),
				bind: {
					component: 'HoldAndWinWheelPart',
					props: {
						boundToInstance: true,
						radius: WHEEL_RADIUS,
						showLabels: false,
						showLanded: false,
						showPointer: false,
					},
				},
				children: [
					wheelRing('segments', 'Segments', WHEEL_SEGMENT_DEF.id),
					wheelCircle('rim', 'Rim', WHEEL_RADIUS, {
						fillAlpha: 0,
						borderWidth: 10,
						borderColor: WHEEL_GOLD,
					}),
					wheelCircle('hub', 'Hub', WHEEL_RADIUS * 0.16, {
						color: WHEEL_GOLD,
						borderWidth: 6,
						borderColor: 0x7a3d00,
					}),
					wheelRing('labels', 'Labels', WHEEL_LABEL_DEF.id),
					wheelRing('landed', 'Landed', WHEEL_LANDED_DEF.id),
				],
			},
			{
				id: 'prizeWheel-pointer',
				label: 'Pointer',
				kind: 'rect',
				x: 0,
				y: WHEEL_POINTER_Y,
				anchor: { x: 0.5, y: 0.5 },
				width: WHEEL_POINTER,
				height: WHEEL_POINTER,
				shape: 'triangle',
				color: 0xffffff,
				borderWidth: 4,
				borderColor: WHEEL_EDGE,
				valueBindings: [{ target: 'visible', source: 'wheelPrizes' }],
			},
		],
	},
	standsFor: 'HoldAndWinWheelPart',
};

/** A respin cell's design box: a Cell Tile is authored on one cell, and the board fits it to each. */
export const CELL_TILE_SIZE = 120;

/**
 * One respin cell's tile, for the Respin Cell Tiles to draw under every cell (their `tile` param).
 * SKINNABLE (Phase 12c), the Letter Tile's pattern: the tile art and a held overlay sit INSIDE the
 * coded `Cell` part, which pulses them when a coin lands on its cell (`landPulseScale`, 1 = still,
 * as the coded tiles are). The board feeds each tile its `reel` and `row`, and `held` (1 while a coin
 * holds the cell, else 0), which the overlay shows through a 12b `visible` binding. Authored on one
 * cell's box ({@link CELL_TILE_SIZE} square, centred); the board fits it to each cell's window. It
 * registers nothing, so it stands for no part.
 */
export const CELL_TILE_DEF: ComponentDef = {
	id: 'cellTile',
	name: 'Cell Tile',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'cellTile-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				...codedPart('cellTile-cell', 'Cell', 'CellTilePart', CELL_TILE_SIZE, CELL_TILE_SIZE),
				children: [
					{
						id: 'cellTile-tile',
						label: 'Tile',
						kind: 'sprite',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						assetKey: '',
						width: CELL_TILE_SIZE,
						height: CELL_TILE_SIZE,
						paramBindings: { region: 'tileImage', tint: 'tileTint' },
						preview: { w: CELL_TILE_SIZE, h: CELL_TILE_SIZE, style: 'tile' },
					},
					{
						id: 'cellTile-held',
						label: 'Held',
						kind: 'sprite',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						assetKey: '',
						width: CELL_TILE_SIZE,
						height: CELL_TILE_SIZE,
						paramBindings: { region: 'heldImage' },
						valueBindings: [{ target: 'visible', param: 'held' }],
						preview: { w: CELL_TILE_SIZE, h: CELL_TILE_SIZE, style: 'tile' },
					},
				],
			},
		],
	},
	params: [
		{ key: 'reel', kind: 'number', default: 0, label: 'column (the board sets it)' },
		{ key: 'row', kind: 'number', default: 0, label: 'row (the board sets it)' },
		{
			key: 'held',
			kind: 'number',
			engineProvided: true,
			label: '1 while a coin holds the cell (the board sets it)',
		},
		{ key: 'tileImage', kind: 'image', label: 'tile under the cell' },
		{ key: 'tileTint', kind: 'color' },
		{ key: 'heldImage', kind: 'image', label: 'over the tile while a coin holds the cell' },
		{
			key: 'landPulseScale',
			kind: 'number',
			default: 1,
			label: 'pulse when a coin lands on the cell (1 = none)',
		},
	],
};

/**
 * The respin board's per-cell TILE and the gap between cells (the references draw every respin cell
 * on a tile, an empty cell as a bare tile). Placed in the `respinBoard` scene; WHERE it sits does not
 * matter — the coded `RespinCellTiles` hands its params to the respin board, which stamps the tile
 * under each cell at that cell's seat and insets each cell's rolling window by `gap` (a share of a
 * cell; a gap with no tile parts the windows over the background). Not placed ⇒ no tiles and no gap,
 * the coded look. In the Scene Editor it shows as a handle only — the tiles draw in the game.
 *
 * SKINNABLE (Phase 12c): `tile` names a component each cell draws as instead of `tileImage` (a
 * project's Cell Tile copy), fed its `reel`, `row` and `held`; blank, the default, stamps
 * `tileImage` as before.
 */
export const RESPIN_CELLS_DEF: ComponentDef = {
	id: 'respinCells',
	name: 'Respin Cell Tiles',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'respinCells-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('respinCells-tiles', 'Cell tiles', 'RespinCellTiles', 120, 120)],
	},
	params: [
		{ key: 'tileImage', kind: 'image', label: 'tile under every respin cell' },
		{ key: 'tileTint', kind: 'color' },
		{
			key: 'gap',
			kind: 'number',
			default: 0,
			label: 'gap between cells (share of a cell, 0–0.45)',
		},
		{
			key: 'tile',
			kind: 'component',
			default: '',
			label: 'each cell drawn on (blank = tileImage)',
			fedParams: ['reel', 'row', 'held'],
		},
	],
};

/**
 * What every LOCKED cell of an expanding respin board shows (design §7 11b) — the rows below the
 * open ones, until a beat unlocks them. New games place it on the template's Locked rows screen,
 * drawing the {@link LOCKED_CELL_DEF} (the coded overlay as plain nodes); older ones in the
 * `respinBoard` scene. Like the cell tiles, WHERE it sits does not matter — the coded
 * `RespinLockedRows` hands its look to the respin board, which stamps it at each locked cell's seat.
 * Not placed, or no image ⇒ the coded overlay (a dark panel marked LOCKED), unless the author
 * deleted the Locked rows screen, which keeps it off. Draws nothing on a board that never grows.
 *
 * SKINNABLE: `lockedComponent` names a component each locked cell draws as instead of
 * `lockedImage` (sized to the cell, fed its `reel` and `row`), so a locked plate can carry its own
 * idle. Under `holdAndWin.openStyle: 'component'` a row opens by firing
 * {@link LOCKED_CELL_OPEN_SIGNAL} at each of its cells — scoped `row:<data row>`, so only that row's
 * cells hear it — and waiting for the timeline it starts (one that holds the cue, else the longest
 * `open` timeline or state of the component), capped so a missing one never hangs the round.
 */
export const LOCKED_ROW_DEF: ComponentDef = {
	id: 'lockedRow',
	name: 'Locked Row',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'lockedRow-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('lockedRow-cells', 'Locked cells', 'RespinLockedRows', 120, 120)],
	},
	params: [
		{ key: 'lockedImage', kind: 'image', label: 'art over every locked cell' },
		{ key: 'lockedTint', kind: 'color' },
		{
			key: 'lockedComponent',
			kind: 'component',
			default: '',
			label: 'each locked cell drawn as (blank = lockedImage)',
			fedParams: ['reel', 'row'],
		},
	],
};

/** The signal a locked cell's component hears when its row opens (`openStyle: 'component'`): a
 *  trigger input or a timeline's "Plays on" named `open`. */
export const LOCKED_CELL_OPEN_SIGNAL = 'open';

/** The locked plate's inset: it covers all but this share of its cell (the coded overlay and the
 *  Locked Cell alike). */
export const LOCKED_PLATE_INSET = 0.06;

/**
 * The coded locked overlay (`RespinLockedCell`) as plain nodes: a dark rounded plate, ringed in
 * white, marked LOCKED. New games' Locked Row draws every locked cell as it (`lockedComponent`).
 * Authored on one cell's box ({@link CELL_TILE_SIZE} square, centred), which the board fits to each
 * cell, so on a square cell it draws what the coded overlay draws.
 */
export const LOCKED_CELL_DEF: ComponentDef = {
	id: 'lockedCell',
	name: 'Locked Cell',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'lockedCell-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'lockedCell-plate',
				label: 'Plate',
				kind: 'rect',
				x: 0,
				y: 0,
				width: CELL_TILE_SIZE * (1 - LOCKED_PLATE_INSET),
				height: CELL_TILE_SIZE * (1 - LOCKED_PLATE_INSET),
				color: 0x000000,
				fillAlpha: 0.55,
				borderRadius: 12,
				borderWidth: 2,
				borderColor: 0xffffff,
				alpha: 0.9,
			},
			{
				id: 'lockedCell-text',
				label: 'Text',
				kind: 'text',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				text: 'LOCKED',
				style: {
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: Math.round(CELL_TILE_SIZE * 0.15),
					fill: 0xffffff,
				},
			},
		],
	},
	params: [
		{ key: 'reel', kind: 'number', default: 0, label: 'column (the board sets it)' },
		{ key: 'row', kind: 'number', default: 0, label: 'row (the board sets it)' },
	],
};

/** The signal-scope kind a locked cell listens under — `row:<data row>`. */
export const LOCKED_CELL_SCOPE_KIND = 'row';

/**
 * The places a stamp component draws its component, one per coded piece: `lineMultiple` on each
 * coin of a coin board's `perLine` tally (its ×N), `inactiveCell` on each coin-board cell no paying
 * line crosses, `flightLabel` on the head of each flight that carries a label (an add-respins "+N").
 */
export const BOARD_STAMP_KINDS = ['lineMultiple', 'inactiveCell', 'flightLabel'] as const;
export type BoardStampKind = (typeof BOARD_STAMP_KINDS)[number];

export const isBoardStampKind = (value: unknown): value is BoardStampKind =>
	(BOARD_STAMP_KINDS as readonly unknown[]).includes(value);

/**
 * A STAMP: the Locked Row's pattern for a piece the game draws at many spots. WHERE it sits does
 * not matter — its coded `BoardStamp` part hands `component` to the game, which draws it at every
 * spot of the part's `stamp` kind, fed that spot's params (`fedParams`). Not placed, or a blank
 * component ⇒ the coded piece, unless the author deleted the screen it sits on, which keeps it off.
 */
const stampDef = (
	id: string,
	name: string,
	stamp: BoardStampKind,
	fedParams: string[],
	label: string,
): ComponentDef => ({
	id,
	name,
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: `${id}-root`,
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				...codedPart(`${id}-part`, name, 'BoardStamp', CELL_TILE_SIZE, CELL_TILE_SIZE),
				bind: { component: 'BoardStamp', props: { boundToInstance: true, stamp } },
			},
		],
	},
	params: [{ key: 'component', kind: 'component', default: '', label, fedParams }],
});

/** A coin board's `perLine` tally: each coin that pays on several lines draws its ×N as `component`. */
export const LINE_MULTIPLES_DEF = stampDef(
	'lineMultiples',
	'Line Multiples',
	'lineMultiple',
	['mark'],
	'each coin’s ×N drawn as (blank = the coded mark)',
);

/**
 * The coded ×N mark of a coin board's `perLine` tally as plain nodes: Arial bold, gold, outlined
 * black, at the coin's top-right. Authored on one cell's box ({@link CELL_TILE_SIZE} square,
 * centred), in the coin's own scale. Its text is the cell's mark (`mark`, "×3"), fed by the board.
 */
export const LINE_MULTIPLE_DEF: ComponentDef = {
	id: 'lineMultiple',
	name: 'Line Multiple',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'lineMultiple-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'lineMultiple-text',
				label: 'Mark',
				kind: 'text',
				x: CELL_TILE_SIZE * 0.32,
				y: -CELL_TILE_SIZE * 0.32,
				anchor: { x: 0.5, y: 0.5 },
				text: '×2',
				style: {
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: Math.round(CELL_TILE_SIZE * 0.2),
					fill: 0xffe14d,
					stroke: { color: 0x000000, width: 4 },
				},
				paramBindings: { text: 'mark' },
				preview: { style: 'text', textParam: 'mark' },
			},
		],
	},
	params: [
		{ key: 'mark', kind: 'string', default: '×2', label: 'the coin’s ×N (the board sets it)' },
	],
};

/** A coin board's cells no paying line crosses: each draws as `component`. */
export const INACTIVE_CELLS_DEF = stampDef(
	'inactiveCells',
	'Inactive Cells',
	'inactiveCell',
	['color', 'alpha'],
	'each inactive cell drawn as (blank = the coded colour)',
);

/**
 * Game Config's default inactive overlay (`game-config` `DEFAULT_INACTIVE_OVERLAY`), restated: this
 * file imports only within the package, as the current-games check reads it from a bare checkout.
 * `test-hold-and-win-template.mjs` holds the two equal.
 */
const INACTIVE_COLOR = 0x000000;
const INACTIVE_ALPHA = 0.6;

/**
 * The coded colour over a coin board's inactive cell as plain nodes: one rect filling the cell, in
 * the Game Config's `inactiveOverlay` colour and opacity, which the board feeds as `color` and
 * `alpha`. Authored on one cell's box ({@link CELL_TILE_SIZE} square, centred), which the board fits
 * to each cell.
 */
export const INACTIVE_CELL_DEF: ComponentDef = {
	id: 'inactiveCell',
	name: 'Inactive Cell',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'inactiveCell-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'inactiveCell-fill',
				label: 'Fill',
				kind: 'rect',
				x: 0,
				y: 0,
				width: CELL_TILE_SIZE,
				height: CELL_TILE_SIZE,
				color: INACTIVE_COLOR,
				paramBindings: { color: 'color' },
				valueBindings: [{ target: 'alpha', param: 'alpha' }],
			},
		],
	},
	params: [
		{ key: 'color', kind: 'color', default: INACTIVE_COLOR, label: 'colour (the Game Config’s)' },
		{
			key: 'alpha',
			kind: 'number',
			default: INACTIVE_ALPHA,
			label: 'opacity 0–1 (the Game Config’s)',
		},
	],
};

/** A flight's label — the "+N" an add-respins special sends to the counter — drawn as `component`. */
export const FLIGHT_LABELS_DEF = stampDef(
	'flightLabels',
	'Flight Labels',
	'flightLabel',
	['label'],
	'each flight’s label drawn as (blank = the coded label)',
);

/**
 * The coded label riding a flight's head (an add-respins "+2") as plain nodes: Arial bold, white,
 * outlined black, centred on the head, in the flight's own scale. Its text is the flight's
 * (`label`), fed by the flight.
 */
export const FLIGHT_LABEL_DEF: ComponentDef = {
	id: 'flightLabel',
	name: 'Flight Label',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'flightLabel-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'flightLabel-text',
				label: 'Label',
				kind: 'text',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0.5 },
				text: '+2',
				style: {
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: CELL_TILE_SIZE * 0.3,
					fill: 0xffffff,
					stroke: { color: 0x000000, width: 6 },
				},
				paramBindings: { text: 'label' },
				preview: { style: 'text', textParam: 'label' },
			},
		],
	},
	params: [
		{ key: 'label', kind: 'string', default: '+2', label: 'the label (the flight sets it)' },
	],
};

/** The coin board's lines selector panel, in its own space: `width` × `height`, its top `top` above
 *  the origin (the caption's top centre). */
export const LINES_SELECTOR_PANEL = { width: 200, height: 135, top: -20 } as const;

/** The lines selector's caption, `UI_TEXT.lines` (restated: this file imports nothing that does). */
const LINES_CAPTION = 'Lines';

/** The size of the lines selector's − / +: a square, rounded at 30%. */
const LINES_STEP_SIZE = 50;

/** One of a {@link LINES_STEP_DEF}'s two looks: a fill, the white border at its own opacity and the
 *  sign. **Off** shows while the game greys the step out (`disabled`), **On** otherwise. */
const linesStepLook = (
	id: string,
	label: string,
	{ fill, border, sign, off }: { fill: number; border: number; sign: number; off: boolean },
): ContainerNode => ({
	id,
	label,
	kind: 'container',
	x: 0,
	y: 0,
	valueBindings: [{ target: 'visible', param: 'disabled', ...(off ? {} : { below: true }) }],
	children: [
		{
			id: `${id}-fill`,
			label: 'Fill',
			kind: 'rect',
			x: 0,
			y: 0,
			width: LINES_STEP_SIZE,
			height: LINES_STEP_SIZE,
			borderRadius: LINES_STEP_SIZE * 0.3,
			color: fill,
		},
		{
			id: `${id}-border`,
			label: 'Border',
			kind: 'rect',
			x: 0,
			y: 0,
			alpha: border,
			width: LINES_STEP_SIZE,
			height: LINES_STEP_SIZE,
			borderRadius: LINES_STEP_SIZE * 0.3,
			borderWidth: 3,
			borderColor: HUD_FILL,
			fillAlpha: 0,
		},
		{
			id: `${id}-sign`,
			label: 'Sign',
			kind: 'text',
			x: 0,
			y: 0,
			...(sign < 1 ? { alpha: sign } : {}),
			anchor: { x: 0.5, y: 0.5 },
			text: '+',
			style: {
				fontFamily: HUD_FONT_FAMILY,
				fontSize: HUD_VALUE_FONT_SIZE,
				fill: HUD_FILL,
				fontWeight: '600',
			},
			paramBindings: { text: 'label' },
			preview: { style: 'text', textParam: 'label' },
		},
	],
});

/**
 * The − or + of a {@link LINES_SELECTOR_DEF} as plain nodes, the coded step: a dark square, rounded
 * and ringed white, with its sign. Its **On** and **Off** looks follow the game's `disabled` (no
 * count further that way, or a round in play), and its `action` is what a press does
 * (`linesFewer`, `linesMore`), so the whole component is the button.
 */
export const LINES_STEP_DEF: ComponentDef = {
	id: 'linesStep',
	name: 'Lines Step',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'linesStep-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			linesStepLook('linesStep-on', 'On', { fill: 0x333333, border: 0.8, sign: 1, off: false }),
			linesStepLook('linesStep-off', 'Off', { fill: 0x555555, border: 0.3, sign: 0.4, off: true }),
		],
	},
	params: [
		{ key: 'action', kind: 'string', default: 'linesMore' },
		{ key: 'label', kind: 'string', default: '+', label: 'the sign' },
		{ key: 'disabled', kind: 'boolean', engineProvided: true },
	],
};

/** One step of the lines selector, on `side` (−1 left, 1 right) of its count. */
const linesSelectorStep = (
	id: string,
	label: string,
	action: string,
	sign: string,
	side: number,
): LayoutNode => ({
	id: `linesSelector-${id}`,
	label,
	kind: 'componentInstance',
	componentId: LINES_STEP_DEF.id,
	x: side * (LINES_SELECTOR_PANEL.width / 2 - LINES_STEP_SIZE / 2 - 12),
	y: HUD_VALUE_FONT_SIZE * 1.5,
	params: { action, label: sign },
});

/** What a mounted Lines Selector counts in under, so the coded selector steps aside. */
export const LINES_SELECTOR_COMPONENT = 'linesSelector';

/**
 * A coin board's LINES SELECTOR as plain nodes (`docs/design/hold-and-win-coin-board.md` §1.3): the
 * black panel, the caption, the − and + (each a
 * {@link LINES_STEP_DEF}) and between them the lines the next spin plays (a Text Box on
 * `coinBoardLines`). Its origin is the caption's top centre. Shown only where the player picks the
 * lines (its screen's `linesSelectorShow`).
 */
export const LINES_SELECTOR_DEF: ComponentDef = {
	id: LINES_SELECTOR_COMPONENT,
	name: 'Lines Selector',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'linesSelector-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'linesSelector-panel',
				label: 'Panel',
				kind: 'rect',
				x: 0,
				y: LINES_SELECTOR_PANEL.top + LINES_SELECTOR_PANEL.height / 2,
				width: LINES_SELECTOR_PANEL.width,
				height: LINES_SELECTOR_PANEL.height,
				borderRadius: 35,
				color: 0x000000,
			},
			{
				id: 'linesSelector-caption',
				label: 'Caption',
				kind: 'text',
				x: 0,
				y: 0,
				anchor: { x: 0.5, y: 0 },
				text: LINES_CAPTION,
				style: { fontFamily: HUD_FONT_FAMILY, fontSize: HUD_VALUE_FONT_SIZE, fill: HUD_FILL },
			},
			linesSelectorStep('fewer', 'Fewer', 'linesFewer', '−', -1),
			{
				id: 'linesSelector-count',
				label: 'Lines',
				kind: 'componentInstance',
				componentId: TEXT_BOX_DEF.id,
				x: 0,
				y: HUD_VALUE_FONT_SIZE * 1.5,
				params: { source: 'coinBoardLines', fontSize: HUD_VALUE_FONT_SIZE },
			},
			linesSelectorStep('more', 'More', 'linesMore', '+', 1),
		],
	},
	params: [],
};

/** What a mounted Enhancement Dial counts in under, whatever its id, so the coded dials row steps
 *  aside. */
export const ENHANCEMENT_DIAL_COMPONENT = 'enhancementDial';

/** The enhancements a dial can stand for — Expand, Boost, Multiply, Respin. */
export const ENHANCEMENT_DIAL_KINDS = ['extraRow', 'boost', 'multiply', 'extraRespins'] as const;

/** The dial's number input the game feeds from `enhancement.{kind}.state`. */
export const ENHANCEMENT_DIAL_STATE_INPUT = 'state';
/** The dial's states, each entered while its input equals the state's index (0 off … 3 miss). */
export const ENHANCEMENT_DIAL_STATES = ['Off', 'On', 'Hit', 'Miss'] as const;
export type EnhancementDialState = (typeof ENHANCEMENT_DIAL_STATES)[number];
export const enhancementDialTimelineId = (state: EnhancementDialState): string =>
	`c_${ENHANCEMENT_DIAL_COMPONENT.toLowerCase()}_${state.toLowerCase()}`;

/**
 * One of a collector bonus's four enhancement dials (Phase 14b, the partner's Fortune Vault Force 5):
 * `kind` names its enhancement. Shown for the whole of a feature that drew enhancements
 * (`enhancementsShow`), so a game whose features draw none never shows it. SKINNABLE: the author's
 * art sits INSIDE the coded `Dial` part, which pulses it on each light, hit and miss (`pulseScale`)
 * and registers the dial's beam anchor. Its state machine enters Off / On / Hit / Miss as its
 * `state` input (`enhancement.{kind}.state`: 0 off, 1 on, 2 hit, 3 miss) changes; the built-in
 * timelines key nothing, so a ⧉ copy keys its own art in them. A `visible` binding on the same value
 * works too. A Boost or Multiply dial a placed {@link DIAL_ROLL_DEF} rolls keeps its Hit or Miss
 * state until the next respin starts rolling, and draws the rolling strip over its art unless a
 * Dial Roll placed `here` draws that kind (inside this dial's art, one with `dials: both` takes this
 * dial's kind). The dial is scoped by its kind (12a), so a cue on **Enhancement — hit** inside it plays
 * on its own dial only. With nothing inside, the part draws the coded dial. A mounted dial counts
 * in, so the coded row above the board steps aside.
 */
export const ENHANCEMENT_DIAL_DEF: ComponentDef = {
	id: ENHANCEMENT_DIAL_COMPONENT,
	name: 'Enhancement Dial',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	signalScope: 'kind',
	signalScopeKind: 'enhancement',
	root: {
		id: 'enhancementDial-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('enhancementDial-dial', 'Dial', 'EnhancementDialPart', 80, 80)],
	},
	params: [
		{
			key: 'kind',
			kind: 'string',
			default: 'boost',
			options: [...ENHANCEMENT_DIAL_KINDS],
			label: 'the enhancement this dial stands for',
		},
		{
			key: 'pulseScale',
			kind: 'number',
			default: 1.25,
			label: 'pulse on a light, hit or miss (1 = none)',
		},
		{
			key: 'visibleSource',
			kind: 'string',
			options: HW_VISIBILITY_OPTIONS,
			default: 'enhancementsShow',
		},
	],
	inputs: [
		{
			id: ENHANCEMENT_DIAL_STATE_INPUT,
			kind: 'number',
			default: 0,
			source: 'enhancement.{kind}.state',
			note: '0 off, 1 on, 2 hit (its beam is flying), 3 miss — the game feeds it.',
		},
	],
	stateMachine: {
		layers: [
			{
				id: 'dial',
				name: 'Dial',
				entry: 'Off',
				states: ENHANCEMENT_DIAL_STATES.map((state, n) => ({
					id: state,
					timeline: enhancementDialTimelineId(state),
					pos: { x: 260, y: n * 120 },
				})),
				transitions: ENHANCEMENT_DIAL_STATES.map((state, n) => ({
					id: `dial-${state.toLowerCase()}`,
					from: SM_ANY_STATE,
					to: state,
					conditions: [{ input: ENHANCEMENT_DIAL_STATE_INPUT, op: '==' as const, value: n }],
				})),
			},
		],
	},
};

export const COLLECTOR_ROLL_COMPONENT = 'collectorRoll';

/** A Collector Roll's params as it ships: what its coded part falls back to, key by key. */
export const COLLECTOR_ROLL_DEFAULTS = {
	fontFamily: 'Arial',
	fontSize: 24,
	fill: '#ffffff',
	addFill: '#7dff8a',
	multiplyFill: '#ffe14d',
	stroke: '#000000',
	strokeWidth: 4,
	offsetX: 0,
	offsetY: -0.3,
	speed: 12,
	plate: '#14100a',
	plateAlpha: 0.82,
} as const;

/**
 * A collector bonus's COLLECTOR ROLL (`docs/design/hold-and-win-enhancements.md` §6): the text reel
 * that spins over each held collector with every respin and stops on what the server dealt it — a
 * blank, an add ("+$1.00") or a multiplier ("×3"). Like the Locked Row, WHERE it sits does not
 * matter: its coded `CollectorRollPart` hands these params to the respin board, which draws one
 * reel per rolling collector at that collector's seat, sized on one cell's box
 * ({@link CELL_TILE_SIZE} square). The reel cycles through the stops the Game Config's
 * `holdAndWin.collectorRoll` table lists (Win Text's Boost hit and Multiply hit lines write them).
 * Not placed ⇒ no reel draws and the roll's beats keep their timing.
 */
export const COLLECTOR_ROLL_DEF: ComponentDef = {
	id: COLLECTOR_ROLL_COMPONENT,
	name: 'Collector Roll',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'collectorRoll-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			codedPart('collectorRoll-reel', 'Roll', 'CollectorRollPart', CELL_TILE_SIZE, CELL_TILE_SIZE),
		],
	},
	params: [
		{ key: 'fontFamily', kind: 'string', default: COLLECTOR_ROLL_DEFAULTS.fontFamily },
		{
			key: 'fontSize',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.fontSize,
			label: 'label size (on a 120 px cell)',
		},
		{
			key: 'fill',
			kind: 'color',
			default: COLLECTOR_ROLL_DEFAULTS.fill,
			label: 'labels while the reel spins',
		},
		{
			key: 'addFill',
			kind: 'color',
			default: COLLECTOR_ROLL_DEFAULTS.addFill,
			label: 'a landed add',
		},
		{
			key: 'multiplyFill',
			kind: 'color',
			default: COLLECTOR_ROLL_DEFAULTS.multiplyFill,
			label: 'a landed multiplier',
		},
		{ key: 'stroke', kind: 'color', default: COLLECTOR_ROLL_DEFAULTS.stroke, label: 'outline' },
		{
			key: 'strokeWidth',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.strokeWidth,
			label: 'outline width',
		},
		{
			key: 'offsetX',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.offsetX,
			label: 'across from the collector’s centre (share of a cell)',
		},
		{
			key: 'offsetY',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.offsetY,
			label: 'up (−) or down from the collector’s centre (share of a cell)',
		},
		{
			key: 'speed',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.speed,
			label: 'labels a second while it spins (2–40)',
		},
		{ key: 'plate', kind: 'color', default: COLLECTOR_ROLL_DEFAULTS.plate, label: 'window plate' },
		{
			key: 'plateAlpha',
			kind: 'number',
			default: COLLECTOR_ROLL_DEFAULTS.plateAlpha,
			label: 'window plate opacity (0 = none)',
		},
	],
};

export const DIAL_ROLL_COMPONENT = 'dialRoll';

/** A Dial Roll's params as it ships: what its coded part falls back to, key by key. */
export const DIAL_ROLL_DEFAULTS = {
	place: 'onDial',
	dials: 'both',
	fontFamily: 'Arial',
	fontSize: 18,
	fill: '#ffe08a',
	missText: 'X',
	missFill: '#ff4a4a',
	stroke: '#000000',
	strokeWidth: 3,
	offsetX: 0,
	offsetY: 0,
	width: 66,
	height: 0,
	autoFit: true,
	speed: 12,
	stopReel: 0,
	stopDelay: 0,
	stopTime: 0,
	plate: '#14100a',
	plateAlpha: 0,
	skewX: 0,
	skewY: 0,
} as const;

/**
 * A collector bonus's DIAL ROLL (`docs/design/hold-and-win-enhancements.md` §7): while a respin
 * spins, the face of each lit Boost and Multiply Enhancement Dial rolls a strip of text through what
 * it can stop on and stops on that respin's outcome from the server — the hit's value ("+$3.00",
 * "×4") or the miss stop (`missText`, an "X"). The strip cycles through the Game Config's
 * `holdAndWin.enhancementValues` (Win Text's Boost hit and Multiply hit lines write them).
 *
 * WHERE IT DRAWS is `place`. `onDial` (how every Dial Roll saved before the param behaves): where
 * it sits does not matter, its coded `DialRollPart` hands these params to the dials of `dials`,
 * each of which draws the strip on its own face, in its own pixels. `here`: it draws the strip
 * itself, in its own box, for ONE kind — the one `dials` names, or with `both` the kind of the
 * Enhancement Dial it sits inside — so it is placed, scaled, turned and slanted (`skewX` /
 * `skewY`) like any node, and moves with whatever holds it: a dial's own art, a group a timeline
 * moves, a rig's slot (`rigSlot`). A dial draws no face of its own for a kind a placed roll draws.
 *
 * THE STOP IS THE DIAL'S OWN LOOK. Once the strip rests the dial's Hit or Miss state shows the
 * outcome and keeps it until the next respin starts rolling, so the stop's graphic is whatever the
 * dial draws for that state: replace the template dial's `X` text with art, or key a ⧉ copy of the
 * Enhancement Dial's Hit and Miss states. While it rolls, `enhancement.{kind}.roll` reads 1 (art of
 * the rolling state shows by it) and the dial's label reads empty. Not placed ⇒ no dial rolls, and
 * a hit or a miss plays as it did before.
 *
 * WHEN IT STOPS. As its hit or miss plays, once the respin's coins have landed; or, with `stopReel`,
 * as that reel of the respin board lands. `stopDelay` rolls it on for that long after either, and
 * `stopTime` sets how long the slow-down onto the stop takes.
 */
export const DIAL_ROLL_DEF: ComponentDef = {
	id: DIAL_ROLL_COMPONENT,
	name: 'Dial Roll',
	version: 1,
	scope: 'shared',
	category: 'ui',
	capability: 'holdAndWin',
	root: {
		id: 'dialRoll-root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [codedPart('dialRoll-strip', 'Roll', 'DialRollPart', 80, 80)],
	},
	params: [
		{
			key: 'place',
			kind: 'string',
			default: DIAL_ROLL_DEFAULTS.place,
			options: ['onDial', 'here'],
			label: 'where the strip draws: on each dial’s face, or here in this box (one kind)',
		},
		{
			key: 'dials',
			kind: 'string',
			default: DIAL_ROLL_DEFAULTS.dials,
			options: ['both', 'boost', 'multiply'],
			label: 'the dials it rolls on (placed here inside a dial, both = that dial)',
		},
		{ key: 'fontFamily', kind: 'string', default: DIAL_ROLL_DEFAULTS.fontFamily },
		{
			key: 'fontSize',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.fontSize,
			label: 'label size (px), the largest one with autoFit on',
		},
		{
			key: 'fill',
			kind: 'color',
			default: DIAL_ROLL_DEFAULTS.fill,
			label: 'values while the strip rolls',
		},
		{
			key: 'missText',
			kind: 'string',
			default: DIAL_ROLL_DEFAULTS.missText,
			label: 'the miss stop on the strip (empty = none)',
		},
		{
			key: 'missFill',
			kind: 'color',
			default: DIAL_ROLL_DEFAULTS.missFill,
			label: 'the miss stop as it lands',
		},
		{ key: 'stroke', kind: 'color', default: DIAL_ROLL_DEFAULTS.stroke, label: 'outline' },
		{
			key: 'strokeWidth',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.strokeWidth,
			label: 'outline width',
		},
		{
			key: 'offsetX',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.offsetX,
			label: 'across from the dial’s centre, or from where it is placed (px)',
		},
		{
			key: 'offsetY',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.offsetY,
			label: 'up (−) or down from the dial’s centre, or from where it is placed (px)',
		},
		{
			key: 'width',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.width,
			label: 'window width (px)',
		},
		{
			key: 'height',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.height,
			label: 'window height (px, 0 = 1.5 × the label size)',
		},
		{
			key: 'autoFit',
			kind: 'boolean',
			default: DIAL_ROLL_DEFAULTS.autoFit,
			label: 'shrink a label to fit the window (off = it is cut at the edges)',
		},
		{
			key: 'speed',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.speed,
			label: 'labels a second while it rolls (2–40)',
		},
		{
			key: 'stopReel',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.stopReel,
			label: 'the reel whose landing stops it (1 = leftmost, 0 = once every coin has landed)',
		},
		{
			key: 'stopDelay',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.stopDelay,
			label: 'how long it rolls on after that before it slows down (ms)',
		},
		{
			key: 'stopTime',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.stopTime,
			label: 'how long the slow-down takes (ms, 0 = set by the speed)',
		},
		{ key: 'plate', kind: 'color', default: DIAL_ROLL_DEFAULTS.plate, label: 'window plate' },
		{
			key: 'plateAlpha',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.plateAlpha,
			label: 'window plate opacity (0 = none)',
		},
		{
			key: 'skewX',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.skewX,
			label: 'slant across, degrees (placed here: fits a face in perspective)',
		},
		{
			key: 'skewY',
			kind: 'number',
			default: DIAL_ROLL_DEFAULTS.skewY,
			label: 'slant up and down, degrees (placed here)',
		},
	],
};

/** The Hold and Win components, in palette order. */
export const HOLD_AND_WIN_COMPONENTS: ComponentDef[] = [
	RESPIN_COUNTER_DEF,
	JACKPOT_TILE_DEF,
	JACKPOT_BAR_DEF,
	TOTAL_WIN_BAR_DEF,
	POT_METER_DEF,
	LETTERS_STRIP_DEF,
	LETTER_TILE_DEF,
	WHEEL_DEF,
	WHEEL_SEGMENT_DEF,
	WHEEL_LABEL_DEF,
	WHEEL_LANDED_DEF,
	PRIZE_WHEEL_DEF,
	RESPIN_CELLS_DEF,
	CELL_TILE_DEF,
	LOCKED_ROW_DEF,
	LOCKED_CELL_DEF,
	LINE_OVERLAY_DEF,
	LINE_MULTIPLES_DEF,
	LINE_MULTIPLE_DEF,
	INACTIVE_CELLS_DEF,
	INACTIVE_CELL_DEF,
	FLIGHT_LABELS_DEF,
	FLIGHT_LABEL_DEF,
	LINES_SELECTOR_DEF,
	LINES_STEP_DEF,
	ENHANCEMENT_DIAL_DEF,
	COLLECTOR_ROLL_DEF,
	DIAL_ROLL_DEF,
];

/**
 * The built-in defs every runtime carries: what a boot resolves a layout doc's component ids
 * against (`stockAssetBoot.ts`). The prop built-ins are not here (`propComponents.ts`): the
 * launcher's library adds them (`builtinLibrary.ts`), and a runtime gets them from the arcade art
 * that draws them, so no runtime reaches them statically.
 */
export const RUNTIME_BUILTIN_COMPONENTS: ComponentDef[] = [
	HUD_READOUT_DEF,
	BUTTON_DEF,
	TEXT_BOX_DEF,
	FREE_SPIN_COUNTER_DEF,
	INFO_BAR_DEF,
	LOADING_INTRO_DEF,
	TRANSITION_DEF,
	FREE_SPIN_INTRO_VISUAL_DEF,
	FREE_SPIN_OUTRO_VISUAL_DEF,
	WIN_DEF,
	TAP_TO_CONTINUE_DEF,
	LOADING_BAR_DEF,
	EXPANDING_SYMBOL_DEF,
	FREE_SPIN_INTRO_SYMBOL_REVEAL_DEF,
	FEATURE_CARD_DEF,
	CONFIRM_DIALOG_DEF,
	OPTION_CARD_DEF,
	INFO_SYMBOL_ROW_DEF,
	INFO_RULE_BLOCK_DEF,
	PAYLINE_GRID_DEF,
	PLATFORM_JACKPOT_BAR_DEF,
	SEGMENTED_COUNTER_DEF,
	SEGMENTED_COUNTER_SEGMENT_DEF,
	...HOLD_AND_WIN_COMPONENTS,
	PACK_REVEAL_DEF,
	FOIL_CARD_DEF,
	FOIL_PACK_DEF,
	FOIL_LIGHT_DEF,
];

/** Every built-in component def a layout doc can place (what a publish bakes copies of); the
 *  launcher's lowest-precedence layer adds the prop built-ins (`builtinLibrary.ts`). */
export const BUILTIN_COMPONENTS: ComponentDef[] = [...RUNTIME_BUILTIN_COMPONENTS];

/**
 * Whether the Scene Editor's palette offers `def` to a project of kind `gameType` (with the add-ons
 * its `config` carries): a def gated on a capability (`ComponentDef.capability`) only where
 * `kindCapabilities` grants it. A saved snapshot of a built-in keeps the built-in's gate, so
 * forking the respin counter does not offer it to a lines project. Palette only — never consulted
 * when rendering a doc.
 */
export function componentOfferedForKind(
	def: ComponentDef,
	gameType: string | undefined,
	config?: KindCapabilityConfig,
): boolean {
	if (def.internal || BUILTIN_COMPONENTS.find((b) => b.id === def.id)?.internal) return false;
	const capability = def.capability ?? BUILTIN_COMPONENTS.find((b) => b.id === def.id)?.capability;
	return capability === undefined || kindCapabilities(gameType, config)[capability];
}

/**
 * Union the code-defined ("built-in") params INTO a resolved def, ADDITIVELY — every
 * built-in param whose key the def doesn't already declare is appended (order + the
 * def's own params untouched). A saved component is a FROZEN snapshot of a coded
 * component; when the engine later adds a coded param (e.g. HudReadout's per-text
 * `caption*`/`value*` in v2), an old snapshot would otherwise hide it forever — the
 * coded part reads the param, but the editor renders NO control because the schema is
 * missing it, so the author can never set it. This keeps a coded component's param
 * SCHEMA honest (code is the source of truth) without removing or overriding an
 * author's own params, and without bumping the stored version (resolve-time only).
 *
 * The coded twin is the built-in of the def's own id, else the one its
 * {@link ComponentDef.copiedFrom} names (a ⧉ Duplicate lives under a new id). A def with
 * neither (a purely authored component), or naming an id this build has no built-in for,
 * passes through untouched. Pure + Svelte-free so the launcher's storage layer can reuse it.
 */
export function mergeBuiltinCodedParams(def: ComponentDef): ComponentDef {
	const builtin = codedTwinOf(def, (id) => BUILTIN_COMPONENTS.find((b) => b.id === id));
	return builtin ? mergeCodedParams(def, builtin) : def;
}

/**
 * The built-in `def` takes its coded params from, looked up in a caller's set of built-ins: the
 * one of its own id, else the one its {@link ComponentDef.copiedFrom} names.
 */
export function codedTwinOf(
	def: ComponentDef,
	builtinById: (id: string) => ComponentDef | undefined,
): ComponentDef | undefined {
	return builtinById(def.id) ?? (def.copiedFrom ? builtinById(def.copiedFrom.id) : undefined);
}

/**
 * {@link mergeBuiltinCodedParams} against a GIVEN coded twin instead of this build's
 * `BUILTIN_COMPONENTS` — the same merge for a caller that holds another engine's built-ins (the
 * current-games harness, which bakes a game as a republish on each side of a PR would).
 *
 * A def under the twin's own id is a snapshot of it: its nodes keep the twin's ids, and it stands
 * for the part the twin stands for. Any other def is a COPY: its nodes are matched through
 * `copiedFrom.nodes`, and it gains no `standsFor` (a ⧉ Duplicate already cloned the source's).
 */
export function mergeCodedParams(def: ComponentDef, builtin: ComponentDef): ComponentDef {
	const have = new Set((def.params ?? []).map((p) => p.key));
	const missing = (builtin.params ?? []).filter((p) => !have.has(p.key));
	// Also refresh each node's `paramBindings` from the coded twin (additive, author wins),
	// so a SAVED snapshot gains bindings the coded def added later — e.g. the Text Box's
	// box/align bindings. Merging the params list ALONE would surface the new controls but
	// wire them to nothing (the frozen root has no binding to the inner text node's box).
	const twinById = indexNodesById(builtin.root);
	const snapshot = def.id === builtin.id;
	const copyNodes = def.copiedFrom?.id === builtin.id ? def.copiedFrom.nodes : undefined;
	const twinOf = snapshot
		? (id: string) => twinById.get(id)
		: (id: string) =>
				copyNodes && Object.hasOwn(copyNodes, id) ? twinById.get(copyNodes[id]) : undefined;
	const nextRoot = mergeNodeBindings(def.root, twinOf);
	const rootChanged = nextRoot !== def.root;
	// The part a snapshot saved before `standsFor` existed still stands for (by id, like the params).
	const standsFor = snapshot ? (def.standsFor ?? builtin.standsFor) : def.standsFor;
	if (!missing.length && !rootChanged && standsFor === def.standsFor) return def;
	return {
		...def,
		...(standsFor ? { standsFor } : {}),
		params: missing.length ? [...(def.params ?? []), ...missing] : def.params,
		root: rootChanged ? (nextRoot as ComponentDef['root']) : def.root,
	};
}

/** Index every node in a tree by id (for binding-merge lookups). */
function indexNodesById(
	node: LayoutNode,
	out: Map<string, LayoutNode> = new Map(),
): Map<string, LayoutNode> {
	out.set(node.id, node);
	if (node.kind === 'container') for (const child of node.children) indexNodesById(child, out);
	return out;
}

/**
 * Return `node` with any `paramBindings` its coded twin (`twinOf` its id) declares but this node
 * lacks added (author's own bindings win). Recurses into containers. Returns the SAME
 * reference when nothing changed, so the caller can cheaply detect a no-op — additive and
 * parity-safe for every builtin whose coded bindings are unchanged.
 */
function mergeNodeBindings(
	node: LayoutNode,
	twinOf: (id: string) => LayoutNode | undefined,
): LayoutNode {
	let changed = false;
	let bindings = node.paramBindings;
	const twin = twinOf(node.id);
	if (twin?.paramBindings) {
		const merged = { ...twin.paramBindings, ...(node.paramBindings ?? {}) };
		if (Object.keys(merged).length > Object.keys(node.paramBindings ?? {}).length) {
			bindings = merged;
			changed = true;
		}
	}
	if (node.kind === 'container') {
		const nextChildren = node.children.map((c) => mergeNodeBindings(c, twinOf));
		if (nextChildren.some((c, i) => c !== node.children[i])) {
			return { ...node, paramBindings: bindings, children: nextChildren };
		}
	}
	return changed ? { ...node, paramBindings: bindings } : node;
}
