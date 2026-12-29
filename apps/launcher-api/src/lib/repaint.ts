import {
	BUTTON_STATE_IMAGE_KEYS,
	boundComponentSkin,
	boundComponentTileImage,
	builtinSheetIdForRegion,
	builtinSheetKey,
	fillTextParams,
	readoutTextLayout,
	resolveComponentParams,
	type ComponentDef,
	type LayoutNode,
	type ReadoutTextPart,
	type Scene,
	type TextStyle,
} from 'engine-layout';
import {
	DEFAULT_TEXT_SIZE,
	fontClassOf,
	normalizeLook,
	type FontClass,
	type FontLook,
} from './repaintFonts';
import type { BoardLook } from './board/boardDoc';
import type { ResolvedPack } from 'game-config';
import { CARD_OWNER, cardPieces, type CardPrint, type CardSlot } from './repaintCards';

/**
 * What a repaint can give new art to (ADR-0016 §1, §4), read off a project's screens and components.
 * Pure: the Repaint tab builds it from the page's data, and the fixture from the starters.
 *
 * A PIECE is one node that draws a picture, a shape or words. Its `ref` names where that art is decided:
 * the screen or component that holds the node, or, when a component's param picks the picture, the
 * placement too, since that is where the param is set. Pieces that look the same form one ELEMENT,
 * which is what a person picks and styles, unless a piece was taken out on its own
 * (`RepaintDoc.alone`).
 */

export interface RepaintOwner {
	/** `config`: the pictures the game's config names, which no screen holds. */
	kind: 'screen' | 'component' | 'config';
	id: string;
	name: string;
}

/** What a piece draws today, for its thumbnail. */
export type RepaintArt =
	| { kind: 'picture'; assetKey: string; region: string }
	| {
			kind: 'shape';
			color: number;
			radius: number;
			borderColor?: number;
			/** The game sets its colour while it plays: painted without one, and coloured there. */
			tinted?: true;
	  }
	| { kind: 'print'; print: CardPrint }
	| { kind: 'text'; text: string; style: TextStyle };

/** The params that style a text on its placement; `family` is the piece's own param. */
export interface TextParamKeys {
	fill?: string;
	size?: string;
	weight?: string;
	strokeColor?: string;
	strokeWidth?: string;
}

export interface RepaintPiece {
	ref: string;
	/** Where the node itself sits: the page that shows it by itself. */
	owner: RepaintOwner;
	nodeId: string;
	label: string;
	width: number;
	height: number;
	/** What it draws now; pieces with the same look are one element. Null when it can't be painted. */
	look: string | null;
	/** Why it can't be painted, in words for the panel. Null when it can. */
	reason: string | null;
	/** How many times the screens place it. */
	uses: number;
	art?: RepaintArt;
	/** A component's param decides the art: the node that places the component, the param (a picture's,
	 *  or a font's with the `text` params beside it), and the coded part that draws it when it has no
	 *  picture yet. */
	param?: { placement: string; key: string; coded?: string; text?: TextParamKeys };
	/** A card or a pack: the picture of the game's config it is, and what is printed there when the
	 *  config names none. */
	card?: CardSlot;
	print?: CardPrint;
}

export interface RepaintModel {
	pieces: Map<string, RepaintPiece>;
	/** `nodeKey(owner, nodeId)` → the pieces a click on that node reaches, its component's included. */
	reach: Map<string, string[]>;
	/** `ownerKey` → every piece the page shows. */
	pages: Map<string, string[]>;
}

export interface RepaintStyle {
	id: string;
	file: string;
	mediaType: 'image/png' | 'image/jpeg';
	w: number;
	h: number;
	/** Who confirmed the picture is ours or the client's, on upload (ADR-0016 §7). */
	confirmedBy: { uid: string; name: string };
	at: string;
	/** Set on a picture brought in from the game's concept board: the board picture, what its
	 *  section was marked as, and the section's title then. */
	board?: { image: string; look: BoardLook; section: string };
}

export interface RepaintElementChoice {
	/** Its own style; absent ⇒ it follows the main one. On words, the picture fonts are matched to. */
	style?: string;
	note?: string;
	/** Its own font, on words; absent ⇒ they follow the main font of their size. */
	font?: FontLook;
	/** Left as it is: neither the main style nor its own applies. */
	leave?: true;
}

/** `director/repaint.json` on the repaint copy. */
export interface RepaintDoc {
	version: 1;
	main: string | null;
	/** What buttons, panels and frames follow instead of the main style; null ⇒ they follow it. */
	ui: string | null;
	/** What cards and packs follow instead of the main style; null ⇒ they follow it. */
	card: string | null;
	/** The main, UI and card styles the concept board last set. One that still holds what is named here
	 *  follows the board; any other was chosen by hand and stays. */
	led: { main?: string; ui?: string; card?: string };
	/** What words follow unless they have a font of their own. */
	fonts: Record<FontClass, FontLook | null>;
	styles: RepaintStyle[];
	/** By element id; an element with nothing chosen has no entry. */
	elements: Record<string, RepaintElementChoice>;
	/** Refs of pieces that no longer change with their look-alikes. */
	alone: string[];
}

export const emptyRepaintDoc = (): RepaintDoc => ({
	version: 1,
	main: null,
	ui: null,
	card: null,
	led: {},
	fonts: { big: null, small: null },
	styles: [],
	elements: {},
	alone: [],
});

export const MAX_REPAINT_STYLES = 24;
export const MAX_REPAINT_NOTE = 500;
const MAX_ENTRIES = 5000;
const MAX_ID = 600;

export const ownerKey = (owner: Pick<RepaintOwner, 'kind' | 'id'>): string =>
	`${owner.kind}:${owner.id}`;
export const nodeKey = (owner: Pick<RepaintOwner, 'kind' | 'id'>, nodeId: string): string =>
	`${ownerKey(owner)}/${nodeId}`;

export const REASONS = {
	text: 'The game picks this font while it plays.',
	touch: 'An invisible touch area: it draws nothing.',
	boundColour: 'The game sets its colour while it plays.',
	boundPicture: 'The game picks this picture while it plays.',
	shape: 'Wheel slices and arrows can’t be repainted yet.',
	empty: 'No picture is set here.',
	coded: 'The game’s code draws this part.',
	builtIn: 'Its picture is built into the game, so its shape can’t be read.',
	config: 'This picture is set in the game’s config, not on its screens.',
	face: 'A card’s face is one of the game server’s cards: only its back can be painted.',
	web: 'Its picture is a web address in the game’s config, which can’t be read here.',
	symbols: 'Symbols can’t be repainted yet.',
	spawned: 'What appears here comes from its own components.',
	animated: 'Animated art can’t be repainted yet.',
	other: 'This can’t be repainted yet.',
	shade: 'A see-through shade over the screen: it stays as it is.',
	light: 'A soft light or shadow: it stays as it is.',
	background: 'Backgrounds can’t be repainted yet.',
	boundSize: 'The game sizes it while it plays.',
	thin: 'Too thin to paint.',
} as const;

/** The coded HUD button, whose resting and state pictures are its component's image params. */
const BUTTON_PART = 'ButtonFrame';
/** What the button part draws with no picture: always this box, whatever its placement says. */
const BUTTON_BOX = { size: 150, radius: 50 };
const READOUT_RADIUS = 35;
/** A shape longer than this many times its height, or lower than this, is a line, not a piece. */
export const MAX_REPAINT_RATIO = 12;
const MIN_SIDE = 12;
export const tooThin = (width: number, height: number): boolean =>
	Math.min(width, height) < MIN_SIDE ||
	Math.max(width, height) / Math.min(width, height) > MAX_REPAINT_RATIO;
/** Parts whose art is a card or a pack, which the locked Game Config names (ADR-0016 §4). */
const CONFIG_ART = new Set(['PackRevealPart', 'FoilCardPart', 'FoilPackPart', 'FoilLightPart']);

/** The coded texts of a readout, which its component's params style. */
const READOUT_TEXTS: Record<string, ReadoutTextPart> = { HudCaption: 'caption', HudValue: 'value' };

type Drawn = Pick<RepaintPiece, 'look' | 'art'> & { box?: { width: number; height: number } };
type Bindable = LayoutNode & { paramBindings?: Record<string, string> };

/** The keys that are there. */
const pickKeys = (keys: TextParamKeys): TextParamKeys =>
	Object.fromEntries(Object.entries(keys).filter(([, key]) => key));

interface Walk {
	owner: RepaintOwner;
	/** Everything here fills the window behind the game, or (`flat`) its plain shapes do. */
	background?: 'all' | 'flat';
	/** The enclosing component's def and the placement that mounts it; absent on a screen. */
	def?: ComponentDef;
	params: Record<string, unknown>;
	/** The node that places the enclosing component, as a ref. */
	placement?: string;
	trail: readonly string[];
}

export interface RepaintSource {
	scenes: readonly Scene[];
	components: ReadonlyMap<string, ComponentDef>;
	componentDefaults?: Record<string, Record<string, unknown>>;
	/** The project's storage folder, with its trailing slash. */
	root?: string;
	/** A pack game's config, which names its wrappers and its card back. */
	pack?: ResolvedPack | null;
	/** The pictures that are a soft light or shadow, as `<asset key>::<region>`. Only their pixels
	 *  tell, so whoever builds the model reads them first. */
	lights?: ReadonlySet<string>;
}

/** Every piece the project's screens show, and how a click reaches it. */
export function buildRepaintModel(source: RepaintSource): RepaintModel {
	const pieces: RepaintModel['pieces'] = new Map();
	const reach: RepaintModel['reach'] = new Map();
	const pages: RepaintModel['pages'] = new Map();

	const add = (map: Map<string, string[]>, key: string, refs: readonly string[]) =>
		map.set(key, [...new Set([...(map.get(key) ?? []), ...refs])]);

	/** The game's wrappers and card back, by the coded part that draws them. */
	const cards = source.pack ? cardPieces(source.pack) : [];
	const cardRefs = (back: boolean) =>
		cards.filter((c) => (c.slot.kind === 'back') === back).map((c) => c.ref);

	const piece = (
		walk: Walk,
		node: LayoutNode,
		drawn: Drawn | string,
		param?: RepaintPiece['param'],
	) => {
		const own = nodeKey(walk.owner, node.id);
		// One font param can style several texts: they are one piece.
		const at = !param
			? own
			: param.text
				? `${param.placement}#${param.key}`
				: `${param.placement}>${own}#${param.key}`;
		const known = pieces.get(at);
		if (known) known.uses += 1;
		else {
			const box = typeof drawn === 'string' ? undefined : drawn.box;
			const size = box ?? (node as { width?: number; height?: number });
			const label = node.label || node.id;
			pieces.set(at, {
				ref: at,
				owner: walk.owner,
				nodeId: node.id,
				label: walk.owner.kind === 'component' ? `${walk.owner.name} · ${label}` : label,
				width: Math.round(size.width ?? node.preview?.w ?? 0),
				height: Math.round(size.height ?? node.preview?.h ?? 0),
				uses: 1,
				...(param ? { param } : {}),
				...(typeof drawn === 'string'
					? { look: null, reason: drawn }
					: { look: drawn.look, reason: null, ...(drawn.art ? { art: drawn.art } : {}) }),
			});
		}
		return [at];
	};

	/** A picture named `<asset key>::<region>`. The look leaves the project's own folder out, so the
	 *  repaint copy, whose keys name its own folder, holds the same elements. */
	const picture = (named: string): Drawn | string => {
		const { root } = source;
		let [assetKey, region = ''] = named.split('::');
		if (!region) {
			// The engine's own art is named by its frame alone.
			const sheet = builtinSheetIdForRegion(assetKey);
			if (!sheet) return REASONS.builtIn;
			region = assetKey;
			assetKey = builtinSheetKey(sheet);
		}
		if (source.lights?.has(`${assetKey}::${region}`)) return REASONS.light;
		const own = root && named.startsWith(root) ? `~/${named.slice(root.length)}` : named;
		return { look: `art|${own}`, art: { kind: 'picture', assetKey, region } };
	};

	/** The piece a component's image param decides. It belongs to the placement, which can set the
	 *  param by itself, so one button of many can be taken out of its look-alikes. */
	const paramPiece = (
		walk: Walk,
		node: LayoutNode,
		key: string,
		drawn: Parameters<typeof piece>[2],
		coded?: string,
	) =>
		piece(walk, node, drawn, {
			placement: walk.placement ?? '',
			key,
			...(coded ? { coded } : {}),
		});

	/** The drawing a coded part makes with no picture set. */
	const plainPart = (component: string, walk: Walk): Drawn => {
		const tile = boundComponentTileImage(component);
		const sized = (key: string | undefined, coded: number) => {
			const value = key ? walk.params[key] : undefined;
			return typeof value === 'number' && value > 0 ? value : coded;
		};
		const box = tile
			? {
					width: sized(tile.widthParam, tile.width),
					height: sized(tile.heightParam, tile.height),
				}
			: { width: BUTTON_BOX.size, height: BUTTON_BOX.size };
		const radius = tile ? READOUT_RADIUS : BUTTON_BOX.radius;
		return {
			look: `coded|${component}|${Math.round(box.width)}|${Math.round(box.height)}`,
			box,
			art: { kind: 'shape', color: 0x2a2a34, radius },
		};
	};

	const words = (text: string, style: TextStyle, boundFill?: string): Drawn => {
		const size = style.fontSize ?? DEFAULT_TEXT_SIZE;
		const look = [
			'text',
			fontClassOf(size),
			style.fontFamily ?? '',
			style.fontWeight ?? '',
			boundFill ? 'bound' : (style.fill ?? 0),
			style.stroke?.width ? style.stroke.color : '',
		].join('|');
		return { look, art: { kind: 'text', text, style: { ...style, fontSize: size } } };
	};

	const textPiece = (node: LayoutNode & { kind: 'text' }, walk: Walk): string[] => {
		const { paramBindings: bound = {} } = node as Bindable;
		const { params } = walk;
		const style: TextStyle = { ...node.style };
		const read = <T>(field: string, type: 'string' | 'number'): T | undefined => {
			const value = bound[field] === undefined ? undefined : params[bound[field]];
			return typeof value === type ? (value as T) : undefined;
		};
		style.fontFamily = read<string>('style.fontFamily', 'string') ?? style.fontFamily;
		style.fontSize = read<number>('style.fontSize', 'number') ?? style.fontSize;
		style.fill = read<number>('style.fill', 'number') ?? style.fill;
		const engineOwn = (key: string) => walk.def?.params?.find((p) => p.key === key)?.engineProvided;
		const text = read<string>('text', 'string') ?? node.text;
		const family = bound['style.fontFamily'];
		if (family && engineOwn(family)) return piece(walk, node, REASONS.text);
		const fill = bound['style.fill'];
		const drawn = words(
			fillTextParams(text, params),
			style,
			fill && engineOwn(fill) ? fill : undefined,
		);
		if (!family) return piece(walk, node, drawn);
		return piece(walk, node, drawn, {
			placement: walk.placement ?? '',
			key: family,
			text: {
				...(fill && !engineOwn(fill) ? { fill } : {}),
				...pickKeys({
					size: bound['style.fontSize'],
					weight: bound['style.fontWeight'],
					strokeColor: bound['style.stroke.color'],
					strokeWidth: bound['style.stroke.width'],
				}),
			},
		});
	};

	const readoutPiece = (node: LayoutNode, part: ReadoutTextPart, walk: Walk): string[] => {
		const declared = (suffix: string) =>
			walk.def?.params?.some((p) => p.key === part + suffix) ? part + suffix : undefined;
		const key = declared('FontFamily');
		if (!key) return piece(walk, node, REASONS.coded);
		const shown = part === 'caption' ? walk.params.label : undefined;
		const { style } = readoutTextLayout(part, walk.params, undefined);
		return piece(walk, node, words(typeof shown === 'string' ? shown : '', style as TextStyle), {
			placement: walk.placement ?? '',
			key,
			text: pickKeys({
				fill: declared('Fill'),
				size: declared('FontSize'),
				weight: declared('FontWeight'),
				strokeColor: declared('StrokeColor'),
				strokeWidth: declared('StrokeWidth'),
			}),
		});
	};

	/** A part the game's code draws, by the image params that replace its drawing. Its plain look can
	 *  be painted too: every placement that has no picture yet is one element. */
	const codedPart = (node: LayoutNode, component: string, walk: Walk): string[] => {
		if (CONFIG_ART.has(component)) {
			const drawn =
				component === 'FoilPackPart'
					? cardRefs(false)
					: component === 'FoilCardPart'
						? cardRefs(true)
						: [];
			if (drawn.length) return drawn;
			return piece(walk, node, component === 'FoilCardPart' ? REASONS.face : REASONS.config);
		}
		if (READOUT_TEXTS[component]) return readoutPiece(node, READOUT_TEXTS[component], walk);
		const button = component === BUTTON_PART;
		const plain = button ? 'image' : boundComponentTileImage(component)?.imageParam;
		const layers = boundComponentSkin(component)?.layers.map((l) => l.imageParam) ?? [];
		const keys = button ? BUTTON_STATE_IMAGE_KEYS : plain ? [plain] : layers;
		const refs = keys.flatMap((key) => {
			if (!walk.def?.params?.some((p) => p.key === key)) return [];
			const value = walk.params[key];
			if (typeof value === 'string' && value) return paramPiece(walk, node, key, picture(value));
			return key === plain
				? paramPiece(walk, node, key, plainPart(component, walk), component)
				: [];
		});
		return refs.length ? refs : piece(walk, node, REASONS.coded);
	};

	const enter = (componentId: string, from: Walk, placement: LayoutNode): string[] => {
		const def = source.components.get(componentId);
		if (!def) return piece(from, placement, REASONS.other);
		if (from.trail.includes(def.id)) return [];
		const own = (placement as { params?: Record<string, unknown> }).params ?? {};
		const owner: RepaintOwner = { kind: 'component', id: def.id, name: def.name };
		const refs = walkNodes(def.root.children, {
			owner,
			def,
			params: resolveComponentParams(def, own, source.componentDefaults?.[def.id]),
			placement: nodeKey(from.owner, placement.id),
			trail: [...from.trail, def.id],
			background: from.background,
		});
		add(pages, ownerKey(owner), refs);
		return refs;
	};

	const walkNode = (node: LayoutNode, walk: Walk): string[] => {
		const bindings = (node as Bindable).paramBindings ?? {};
		switch (node.kind) {
			case 'container': {
				const inside = walkNodes(node.children, walk);
				return node.bind ? [...codedPart(node, node.bind.component, walk), ...inside] : inside;
			}
			case 'componentInstance':
				return enter(node.componentId, walk, node);
			case 'repeater':
				return enter(node.componentId, walk, node);
			case 'spawnLayer': {
				const inside = node.spawnable.flatMap((id) => enter(id, walk, node));
				return inside.length ? inside : piece(walk, node, REASONS.spawned);
			}
			case 'rect': {
				const unseen =
					(node.alpha ?? 1) <= 0.01 || ((node.fillAlpha ?? 1) <= 0.01 && !node.borderWidth);
				if (unseen) return piece(walk, node, REASONS.touch);
				// One picture can't follow an edge whose colour changes by itself.
				if (bindings.borderColor) return piece(walk, node, REASONS.boundColour);
				// A plain colour laid over the screen, not a button or a pill.
				if (bindings.color && !node.borderRadius) return piece(walk, node, REASONS.boundColour);
				if (node.shape) return piece(walk, node, REASONS.shape);
				if (walk.background) return piece(walk, node, REASONS.background);
				if (
					(node.alpha ?? 1) * (node.fillAlpha ?? 1) < 0.9 &&
					!node.borderWidth &&
					!node.borderRadius
				)
					return piece(walk, node, REASONS.shade);
				// A picture has no drawn width to bind: only a shape can be sized by a value.
				if (node.valueBindings?.some((b) => b.target === 'width'))
					return piece(walk, node, REASONS.boundSize);
				if (tooThin(node.width, node.height)) return piece(walk, node, REASONS.thin);
				const bound = bindings.color === undefined ? undefined : walk.params[bindings.color];
				const color = typeof bound === 'number' ? bound : (node.color ?? 0xffffff);
				const look = [
					'shape',
					Math.round(node.width),
					Math.round(node.height),
					bindings.color ? 'tinted' : color,
					node.borderRadius ?? 0,
					node.borderWidth ?? 0,
					node.borderWidth ? (node.borderColor ?? 0) : 0,
				].join('|');
				return piece(walk, node, {
					look,
					art: {
						kind: 'shape',
						color,
						radius: node.borderRadius ?? 0,
						...(node.borderWidth ? { borderColor: node.borderColor ?? 0 } : {}),
						...(bindings.color ? { tinted: true } : {}),
					},
				});
			}
			case 'sprite': {
				if (walk.background === 'all') return piece(walk, node, REASONS.background);
				const key = bindings.region ?? bindings.assetKey;
				if (key) {
					const param = walk.def?.params?.find((p) => p.key === key);
					if (!param || param.engineProvided) return piece(walk, node, REASONS.boundPicture);
					const value = walk.params[key];
					return paramPiece(
						walk,
						node,
						key,
						typeof value === 'string' && value ? picture(value) : REASONS.empty,
					);
				}
				if (!node.assetKey && !node.region) return piece(walk, node, REASONS.empty);
				return piece(walk, node, picture(`${node.assetKey}::${node.region ?? ''}`));
			}
			case 'text':
				return textPiece(node, walk);
			case 'reelGrid':
				return piece(walk, node, REASONS.symbols);
			case 'spine':
			case 'flipbook':
			case 'effect':
				return piece(walk, node, REASONS.animated);
			default:
				return piece(walk, node, REASONS.other);
		}
	};

	function walkNodes(nodes: readonly LayoutNode[], walk: Walk): string[] {
		return nodes.flatMap((node) => {
			const refs = walkNode(node, walk);
			add(reach, nodeKey(walk.owner, node.id), refs);
			return refs;
		});
	}

	for (const scene of source.scenes) {
		const owner: RepaintOwner = { kind: 'screen', id: scene.id, name: scene.name || scene.id };
		add(
			pages,
			ownerKey(owner),
			walkNodes(scene.nodes, {
				owner,
				params: {},
				trail: [],
				background: scene.space === 'background' ? 'all' : scene.behindReels ? 'flat' : undefined,
			}),
		);
	}
	for (const card of cards) {
		const { ref, slot, label, width, height, image, print } = card;
		const drawn = image === undefined ? undefined : image.includes('::') ? picture(image) : null;
		pieces.set(ref, {
			ref,
			owner: CARD_OWNER,
			nodeId: ref,
			label,
			width,
			height,
			uses: 1,
			card: slot,
			print,
			...(drawn === null || typeof drawn === 'string'
				? { look: null, reason: drawn ?? REASONS.web }
				: {
						look: `card|${ref}`,
						reason: null,
						art: drawn?.art ?? { kind: 'print', print },
					}),
		});
	}
	if (cards.length) {
		add(
			pages,
			ownerKey(CARD_OWNER),
			cards.map((c) => c.ref),
		);
	}
	return { pieces, reach, pages };
}

export interface RepaintElement {
	id: string;
	label: string;
	refs: string[];
	reason: string | null;
	/** Words, which get a font instead of a picture, and which main font they follow. */
	text?: FontClass;
	/** A card or a pack, which follows the card style. */
	card?: true;
}

/** The element a piece belongs to. A piece that can't be painted is always by itself. */
export function elementIdOf(piece: RepaintPiece, alone: readonly string[]): string {
	return piece.look === null || alone.includes(piece.ref)
		? `one:${piece.ref}`
		: `look:${piece.look}`;
}

/** Every element of the project, by id, in the order the screens show them. */
export function repaintElements(
	model: RepaintModel,
	alone: readonly string[],
): Map<string, RepaintElement> {
	const out = new Map<string, RepaintElement>();
	for (const piece of model.pieces.values()) {
		const id = elementIdOf(piece, alone);
		const known = out.get(id);
		if (known) known.refs.push(piece.ref);
		else {
			const text = piece.art?.kind === 'text' ? fontClassOf(piece.art.style.fontSize!) : undefined;
			out.set(id, {
				id,
				label: piece.label,
				refs: [piece.ref],
				reason: piece.reason,
				...(text ? { text } : {}),
				...(piece.card ? { card: true as const } : {}),
			});
		}
	}
	return out;
}

/**
 * `doc` with `refs` taken out of their look-alikes, or put back among them. A piece taken out keeps
 * what the group had chosen; put back, it takes the group's.
 */
export function splitElement(
	model: RepaintModel,
	doc: RepaintDoc,
	refs: readonly string[],
	together: boolean,
): RepaintDoc {
	const elements = { ...doc.elements };
	const alone = new Set(doc.alone);
	for (const ref of refs) {
		const piece = model.pieces.get(ref);
		if (!piece?.look) continue;
		const own = `one:${ref}`;
		if (together) {
			alone.delete(ref);
			delete elements[own];
		} else if (!alone.has(ref)) {
			alone.add(ref);
			const group = elements[`look:${piece.look}`];
			if (group) elements[own] = { ...group };
		}
	}
	return { ...doc, elements, alone: [...alone] };
}

/** How an element will be painted: with its own style, the main one, neither yet, or not at all. */
export type RepaintState = 'own' | 'main' | 'unset' | 'leave' | 'cannot';

export function stateOf(element: RepaintElement, doc: RepaintDoc): RepaintState {
	if (element.reason) return 'cannot';
	const choice = doc.elements[element.id];
	if (choice?.leave) return 'leave';
	if (element.text) return choice?.font ? 'own' : doc.fonts[element.text] ? 'main' : 'unset';
	if (choice?.style) return 'own';
	return sharedStyleOf(doc, element) ? 'main' : 'unset';
}

/** The style picture a painted piece follows without one of its own: the card style for a card or
 *  a pack, the UI style for an interface piece, and the main one where that is not set. */
export const sharedStyleOf = (
	doc: Pick<RepaintDoc, 'main' | 'ui' | 'card'>,
	element: Pick<RepaintElement, 'card'>,
): string | null => (element.card ? doc.card : doc.ui) ?? doc.main;

/** The style picture an element is painted in: its own, else the shared one. */
export const pictureStyleOf = (doc: RepaintDoc, element: RepaintElement): string | null =>
	doc.elements[element.id]?.style ?? sharedStyleOf(doc, element);

/** The font words are drawn with after the repaint, or null for the one they have. */
export function fontOf(element: RepaintElement, doc: RepaintDoc): FontLook | null {
	const choice = doc.elements[element.id];
	if (!element.text || element.reason || choice?.leave) return null;
	return choice?.font ?? doc.fonts[element.text];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string =>
	typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;

function ledOf(raw: unknown, styleOf: (v: unknown) => string | undefined): RepaintDoc['led'] {
	const source = isRecord(raw) ? raw : {};
	const main = styleOf(source.main);
	const ui = styleOf(source.ui);
	const card = styleOf(source.card);
	return { ...(main ? { main } : {}), ...(ui ? { ui } : {}), ...(card ? { card } : {}) };
}

/**
 * The choices in `raw` as the doc may hold them, over `styles`, which only an upload adds to: a
 * style that is not in the list is dropped from what names it.
 */
export function normalizeRepaintDoc(raw: unknown, styles: RepaintStyle[]): RepaintDoc {
	const source = isRecord(raw) ? raw : {};
	const known = new Set(styles.map((s) => s.id));
	const styleOf = (v: unknown) => (typeof v === 'string' && known.has(v) ? v : undefined);
	const elements: RepaintDoc['elements'] = {};
	const entries = isRecord(source.elements) ? Object.entries(source.elements) : [];
	for (const [id, value] of entries.slice(0, MAX_ENTRIES)) {
		if (!isId(id) || id === '__proto__' || !isRecord(value)) continue;
		const style = styleOf(value.style);
		const note = typeof value.note === 'string' ? value.note.slice(0, MAX_REPAINT_NOTE) : '';
		const font = normalizeLook(value.font);
		const choice: RepaintElementChoice = {
			...(style ? { style } : {}),
			...(font ? { font } : {}),
			...(note.trim() ? { note } : {}),
			...(value.leave === true ? { leave: true as const } : {}),
		};
		if (Object.keys(choice).length) elements[id] = choice;
	}
	const fonts = isRecord(source.fonts) ? source.fonts : {};
	const alone = Array.isArray(source.alone) ? source.alone.filter(isId) : [];
	return {
		version: 1,
		main: styleOf(source.main) ?? null,
		ui: styleOf(source.ui) ?? null,
		card: styleOf(source.card) ?? null,
		led: ledOf(source.led, styleOf),
		fonts: { big: normalizeLook(fonts.big), small: normalizeLook(fonts.small) },
		styles,
		elements,
		alone: [...new Set(alone)].slice(0, MAX_ENTRIES),
	};
}
