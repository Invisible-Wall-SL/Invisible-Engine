/**
 * Invisible Flow v2 — the pack starter flow (`docs/design/pack-template.md` S3): "reveal each card,
 * then all of them together", authored on `engine-layout`'s `packReferenceLayout`. It decides
 * nothing: a pack's content comes from the game server, or from the demo.
 *
 *   - `load` shows the splash; `complete:loading` / `tapToStart` swap it for the shop.
 *   - A shop pack buys itself and a won pack is taken from the same screen; both raise `packBought`,
 *     which spawns the sealed pack, dresses it (`showPack`) and waits until the player has torn it.
 *   - Then, best card last: spawn a card, dress it as the lowest rarity, tease it once per rarity it
 *     climbs (`$item.steps`), turn it over and let it fly off (a tap hurries it).
 *   - Then all of them again, staggered, in one centred row.
 *   - **Keep all** or **Sell all** settles them; they fly off and the shop is back.
 *
 * Not on the package entry, so no game bundles it.
 */

import type { ContainerRef, DataSource, ExecEdge, FlowDoc, Node, PinPath, TypeRef } from '../types';

import { PACK_TEMPLATE_ID } from './packs';

/** The screens of the pack scene set (`engine-layout` `packReferenceLayout`). */
export const PACK_SCREENS = {
	loading: 'loading',
	background: 'background',
	shop: 'basegame',
	opening: 'packOpening',
	result: 'packResult',
	collection: 'packCollection',
} as const;

/** `engine-layout` `PACK_COMPONENTS`, `PACK_LAYERS` and the machines' one layer. */
const PACK = 'packWrapper';
const CARD = 'packCard';
const STAGE = 'packStage';
const GATHERED = 'packGathered';
const LAYER = 'main';

/** Between two cards of the gathered row, in the design's pixels and in milliseconds. */
const PITCH = 305;
const LINE_PITCH = 560;
const STAGGER_MS = 110;

const CONTAINERS: ContainerRef[] = [
	{ id: PACK_SCREENS.background, sceneId: PACK_SCREENS.background, z: -10 },
	{ id: PACK_SCREENS.shop, sceneId: PACK_SCREENS.shop, z: 0 },
	{ id: PACK_SCREENS.opening, sceneId: PACK_SCREENS.opening, z: 10 },
	{ id: PACK_SCREENS.result, sceneId: PACK_SCREENS.result, z: 20 },
	{ id: PACK_SCREENS.collection, sceneId: PACK_SCREENS.collection, z: 30 },
	{ id: PACK_SCREENS.loading, sceneId: PACK_SCREENS.loading, z: 100 },
];

const literal = (t: 'int' | 'float' | 'ms' | 'string', value: number | string): DataSource => ({
	kind: 'literal',
	type: { t } as TypeRef,
	value,
});
const engine = (key: string): DataSource => ({ kind: 'accessor', path: { on: 'engine', key } });
const item = (member?: string): DataSource => ({
	kind: 'accessor',
	path: { on: 'item', ...(member ? { member } : {}) },
});
const position: DataSource = { kind: 'accessor', path: { on: 'index' } };
const ORIGIN = { x: literal('float', 0), y: literal('float', 0) };

type Unplaced = Node extends infer N ? (N extends Node ? Omit<N, 'pos'> : never) : never;

const buildGraph = (): FlowDoc['graph'] => {
	const nodes: Node[] = [];
	const exec: ExecEdge[] = [];
	const data: FlowDoc['graph']['data'] = [];
	let row = 0;
	let column = 0;
	const add = (node: Unplaced): string => {
		nodes.push({ ...node, pos: { x: 260 * column++, y: 170 * row } } as Node);
		return node.id;
	};
	/** Run `ids` one after another from `from`; the next chain is drawn on its own row. */
	const chain = (from: PinPath, ids: (string | PinPath)[]) => {
		let tail = from;
		for (const step of ids) {
			const to = typeof step === 'string' ? { node: step, pin: 'exec' } : step;
			exec.push({ from: tail, to });
			tail = { node: to.node, pin: 'exec' };
		}
		row++;
		column = 0;
	};
	const show = (id: string, ref: string) => add({ id, kind: 'showContainer', ref });
	const hide = (id: string, ref: string) => add({ id, kind: 'hideContainer', ref });

	/** The instance a node acts on: a Spawn's, or an accessor (a loop's item). */
	type Target = string | DataSource;
	const targeted = <N extends Unplaced>(node: N, target: Target): string => {
		if (typeof target !== 'string')
			return add({ ...node, inputs: { ...node.inputs, instance: target } });
		data.push({
			from: { node: target, pin: 'instance' },
			to: { node: node.id, pin: 'instance' },
		});
		return add(node);
	};
	const fire = (
		id: string,
		componentId: string,
		target: Target,
		trigger: string,
		inputs: Record<string, DataSource> = {},
	): PinPath => ({
		node: targeted({ id, kind: 'instanceRef', componentId, inputs }, target),
		pin: `fire:${trigger}`,
	});
	const wait = (id: string, componentId: string, target: Target, state: string) =>
		targeted(
			{ id, kind: 'waitForState', container: '', instance: '', layer: LAYER, state, componentId },
			target,
		);
	const despawn = (id: string, target: Target) => targeted({ id, kind: 'despawn' }, target);
	const act = (id: string, ref: string, inputs: Record<string, DataSource> = {}) =>
		add({ id, kind: 'action', ref, inputs });

	const signals = add({ id: 'pk_signals', kind: 'gameSignals' });
	const pin = (name: string): PinPath => ({ node: signals, pin: name });

	chain(pin('load'), [
		show('pk_background', PACK_SCREENS.background),
		show('pk_loading', PACK_SCREENS.loading),
	]);
	const loaded = add({
		id: 'pk_loaded',
		kind: 'event',
		ref: `complete:${PACK_SCREENS.loading}`,
	});
	chain({ node: loaded, pin: 'exec' }, [
		hide('pk_loaded_hide', PACK_SCREENS.loading),
		show('pk_loaded_shop', PACK_SCREENS.shop),
	]);
	chain(pin('tapToStart'), [
		hide('pk_tapped_hide', PACK_SCREENS.loading),
		show('pk_tapped_shop', PACK_SCREENS.shop),
	]);

	// The pack: in, torn by the player, aside.
	const pack = 'pk_pack';
	const each = 'pk_each';
	const all = 'pk_all';
	chain(pin('packBought'), [
		hide('pk_shop_hide', PACK_SCREENS.shop),
		show('pk_opening', PACK_SCREENS.opening),
		add({ id: pack, kind: 'spawn', layer: STAGE, componentId: PACK, inputs: ORIGIN }),
		targeted({ id: 'pk_pack_show', kind: 'action', ref: 'showPack' }, pack),
		wait('pk_pack_torn', PACK, pack, 'torn'),
		act('pk_open', 'openPack'),
		add({
			id: each,
			kind: 'forEach',
			mode: 'sequence',
			inputs: { in: engine('cardsBestLast') },
		}),
	]);

	// Each card alone: out of the pack, one tease per rarity it climbs, over, off.
	const card = 'pk_card';
	const climb = 'pk_climb';
	chain({ node: each, pin: 'body' }, [
		add({ id: card, kind: 'spawn', layer: STAGE, componentId: CARD, inputs: ORIGIN }),
		targeted(
			{
				id: 'pk_card_show',
				kind: 'action',
				ref: 'showCard',
				inputs: { card: item('index'), step: literal('int', 0) },
			},
			card,
		),
		fire('pk_card_emerge', CARD, card, 'emerge', { 'in:fromTop': item('fromTop') }),
		wait('pk_card_back', CARD, card, 'back'),
		add({ id: climb, kind: 'forEach', mode: 'sequence', inputs: { in: item('steps') } }),
	]);
	chain({ node: climb, pin: 'body' }, [
		targeted(
			{
				id: 'pk_step_show',
				kind: 'action',
				ref: 'showCard',
				inputs: { card: item('card'), step: item('rarity') },
			},
			card,
		),
		fire('pk_step_tease', CARD, card, 'tease'),
		wait('pk_step_on', CARD, card, 'tease'),
		wait('pk_step_off', CARD, card, 'back'),
	]);
	chain({ node: climb, pin: 'done' }, [
		fire('pk_card_reveal', CARD, card, 'reveal'),
		wait('pk_card_gone', CARD, card, 'gone'),
		despawn('pk_card_despawn', card),
	]);
	const best = add({ id: 'pk_best', kind: 'instanceRef', componentId: CARD });
	chain({ node: best, pin: 'event:best' }, [
		add({ id: 'pk_best_hold', kind: 'delay', inputs: { ms: literal('ms', 700) } }),
		add({
			id: 'pk_best_flash',
			kind: 'action',
			ref: 'cameraEffect',
			inputs: {
				kind: { kind: 'literal', type: { t: 'enum', name: 'CameraEffectKind' }, value: 'flash' },
			},
		}),
	]);

	// Then all of them, in centred lines.
	chain({ node: each, pin: 'done' }, [
		fire('pk_pack_leave', PACK, pack, 'leave'),
		wait('pk_pack_gone', PACK, pack, 'gone'),
		despawn('pk_pack_despawn', pack),
		act('pk_arrange', 'arrangeCards', {
			across: literal('int', 6),
			acrossPortrait: literal('int', 3),
		}),
		add({ id: all, kind: 'forEach', mode: 'parallel', inputs: { in: engine('cardsBestLast') } }),
	]);
	const times = (id: string, a: DataSource, b: DataSource, to: PinPath) =>
		data.push({
			from: { node: add({ id, kind: 'compute', compute: { op: 'mul', a, b } }), pin: 'out' },
			to,
		});
	const back = 'pk_back';
	times('pk_back_x', item('column'), literal('float', PITCH), { node: back, pin: 'x' });
	times('pk_back_y', item('line'), literal('float', LINE_PITCH), { node: back, pin: 'y' });
	times('pk_back_stagger', position, literal('int', STAGGER_MS), {
		node: 'pk_back_delay',
		pin: 'ms',
	});
	chain({ node: all, pin: 'body' }, [
		add({ id: 'pk_back_delay', kind: 'delay' }),
		add({
			id: back,
			kind: 'spawn',
			layer: GATHERED,
			componentId: CARD,
		}),
		targeted(
			{ id: 'pk_back_show', kind: 'action', ref: 'showCard', inputs: { card: item('index') } },
			back,
		),
		fire('pk_back_gather', CARD, back, 'gather'),
		wait('pk_back_in', CARD, back, 'gathered'),
	]);
	chain({ node: all, pin: 'done' }, [show('pk_result', PACK_SCREENS.result)]);

	// Keep or sell: the cards fly off, then the shop is back.
	const press = (id: string, container: string, instance: string): PinPath => ({
		node: add({ id, kind: 'componentInstance', container, instance }),
		pin: 'event:press',
	});
	const settle = (name: string, action: string) => {
		const id = (tail: string) => `pk_${name}_${tail}`;
		const loop = id('each');
		chain(press(id('press'), PACK_SCREENS.result, `pack-${name}`), [
			hide(id('hide'), PACK_SCREENS.result),
			act(id('cards'), action),
			add({
				id: loop,
				kind: 'forEach',
				mode: 'parallel',
				inputs: { in: { kind: 'accessor', path: { on: 'live', layer: GATHERED } } },
			}),
		]);
		chain({ node: loop, pin: 'body' }, [
			fire(id('leave'), CARD, item(), 'leave'),
			wait(id('gone'), CARD, item(), 'gone'),
			despawn(id('despawn'), item()),
		]);
		chain({ node: loop, pin: 'done' }, [
			hide(id('opening'), PACK_SCREENS.opening),
			show(id('shop'), PACK_SCREENS.shop),
		]);
	};
	settle('keep', 'keepCards');
	settle('sell', 'sellCards');

	chain(press('pk_mine_press', PACK_SCREENS.shop, 'pack-show-collection'), [
		hide('pk_mine_shop', PACK_SCREENS.shop),
		show('pk_mine_show', PACK_SCREENS.collection),
	]);
	chain(press('pk_close_press', PACK_SCREENS.collection, 'pack-collection-close'), [
		hide('pk_close_hide', PACK_SCREENS.collection),
		show('pk_close_shop', PACK_SCREENS.shop),
	]);

	chain(pin('packRefused'), [
		{
			node: add({
				id: 'pk_refused',
				kind: 'textMessage',
				text: 'This pack cannot be opened now',
				placement: 'anchor',
				place: { x: 0.5, y: 0.9 },
				autoHideMs: 1800,
				style: { size: 36, color: '#ffffff' },
			}),
			pin: 'show',
		},
	]);

	return { nodes, exec, data };
};

export const PACK_SEED_DOC: FlowDoc = {
	version: 2,
	templateId: PACK_TEMPLATE_ID,
	// `@__PURE__`: a runtime built without this family drops the seed.
	graph: /* @__PURE__ */ buildGraph(),
	containers: CONTAINERS,
};
