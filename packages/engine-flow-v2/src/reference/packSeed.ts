/**
 * Invisible Flow v2 — the pack starter flow (`docs/design/pack-template.md` S3): "reveal each card,
 * then all of them together", authored on `engine-layout`'s `packReferenceLayout`. It decides
 * nothing: a pack's content comes from the game server, or from the demo.
 *
 *   - `load` shows the splash; `complete:loading` / `tapToStart` swap it for the shop and the header.
 *   - The shop's own buttons buy, and a won pack is taken from any screen that shows it; all of them
 *     raise `packBought`, which clears the last opening, spawns the sealed pack with its light and
 *     waits until the player has torn it.
 *   - ONE pack: best card last, spawn a card, dress it as the lowest rarity, tease it once per rarity
 *     it climbs (`$item.steps`) with the light and the rarity's name, turn it over, say what it is
 *     worth and let it fly off (a tap hurries it). Then all of them fly in together, face up.
 *   - SEVERAL packs: every card is dealt face down at once, then they turn over one after another.
 *   - TURBO: no pack to slice and no card alone, only all of them together.
 *   - **Skip** clears the stage and goes straight to all of them together.
 *   - The result: tap a card to look at it closely and keep or sell it; rip another, all packs (keeps
 *     them) or sell all.
 *   - The collection, which sells one card looked at closely or all of them, "What's inside" and the
 *     demo's menu lie over whatever is there.
 *
 * Not on the package entry, so no game bundles it.
 */

import { REPEATER_SELECT_EVENT, REPEATER_SELECTED_KEY } from 'constants-shared/repeater';

import { containerEventDeclId } from '../containerEvents';
import type {
	CompareOp,
	ComputeOp,
	ContainerRef,
	DataSource,
	ExecEdge,
	FlowDoc,
	FlowVariable,
	Node,
	PinPath,
	TypeRef,
} from '../types';

import { PACK_TEMPLATE_ID, type PACK_DEMO_OPENING_NAMES } from './packs';

/** The screens of the pack scene set (`engine-layout` `packReferenceLayout`), back to front. */
export const PACK_SCREENS = {
	loading: 'loading',
	background: 'background',
	shop: 'basegame',
	opening: 'packOpening',
	words: 'packOpeningWords',
	result: 'packResult',
	header: 'packHeader',
	sold: 'packSold',
	inside: 'packInside',
	collection: 'packCollection',
	closeUp: 'packCloseUp',
	inspect: 'packInspect',
	menu: 'packMenu',
} as const;

/** `engine-layout` `PACK_COMPONENTS`, `PACK_LAYERS` and the machines' one layer. */
const PACK = 'packWrapper';
const CARD = 'packCard';
const LIGHT = 'packLight';
const TELL = 'packTell';
const LAYERS = {
	light: 'packLights',
	card: 'packStageCard',
	stage: 'packStage',
	among: 'packGatheredLight',
	gathered: 'packGathered',
	words: 'packWords',
} as const;
const LAYER = 'main';

/** Between two cards standing together at full size, in the design's pixels, and how many fit. */
const TOGETHER = { across: 249, down: 352, columns: 3, lines: 2, largest: 1.6 };
/** How long the cards take to fly in, and several packs' to turn over, first to last. */
const SPREAD_MS = { gather: 700, turn: 2400 };
/** Several packs' cards lie face down this long before the first one turns. */
const FACE_DOWN_MS = 900;
/** The quantity slider's line, first stop to last (`packQuantitySlider`). */
const SLIDER_WIDTH = 270;

/** The demo's menu: what each choice makes the next packs hold, and how many it buys. */
const DEMO_CHOICES: readonly (readonly [
	choice: string,
	opening: (typeof PACK_DEMO_OPENING_NAMES)[number],
	packs?: 'one' | 'several',
])[] = [
	['random', 'random'],
	['pack', 'noMystery', 'one'],
	['packs', 'noMystery', 'several'],
	['packMystery', 'mystery', 'one'],
	['packsMystery', 'mystery', 'several'],
];

/** What the flow keeps in mind: the header dims while `ripping`, `skipping` cuts an opening short,
 *  the cards can be tapped while `choosing`, and the hint shows while the pack is `waiting`. */
const VARIABLES: FlowVariable[] = ['ripping', 'skipping', 'choosing', 'waiting'].map((id) => ({
	id,
	type: 'bool',
	initial: false,
	scope: 'game',
}));

const CONTAINERS: ContainerRef[] = [
	PACK_SCREENS.background,
	PACK_SCREENS.shop,
	PACK_SCREENS.opening,
	PACK_SCREENS.words,
	PACK_SCREENS.result,
	PACK_SCREENS.header,
	PACK_SCREENS.inside,
	PACK_SCREENS.collection,
	PACK_SCREENS.closeUp,
	PACK_SCREENS.inspect,
	PACK_SCREENS.sold,
	PACK_SCREENS.menu,
	PACK_SCREENS.loading,
].map((sceneId, i) => ({ id: sceneId, sceneId, z: i * 10 }));

const literal = (
	t: 'int' | 'float' | 'ms' | 'string' | 'bool',
	value: number | string | boolean,
): DataSource => ({ kind: 'literal', type: { t } as TypeRef, value });
const engine = (key: string): DataSource => ({ kind: 'accessor', path: { on: 'engine', key } });
const variable = (id: string): DataSource => ({ kind: 'accessor', path: { on: 'var', id } });
const item = (member?: string): DataSource => ({
	kind: 'accessor',
	path: { on: 'item', ...(member ? { member } : {}) },
});
const pressed = (member: string): DataSource => ({
	kind: 'accessor',
	path: { on: 'trigger', member },
});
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
			// After a loop comes what follows all of it.
			const loops = nodes.some(({ id, kind }) => id === to.node && kind === 'forEach');
			tail = { node: to.node, pin: loops ? 'done' : 'exec' };
		}
		row++;
		column = 0;
	};
	const show = (id: string, ref: string) => add({ id, kind: 'showContainer', ref });
	const hide = (id: string, ref: string) => add({ id, kind: 'hideContainer', ref });
	const set = (id: string, name: string, value: boolean) =>
		add({ id, kind: 'setVariable', variable: name, inputs: { value: literal('bool', value) } });
	const when = (id: string, left: DataSource, op: CompareOp, right: DataSource) =>
		add({ id, kind: 'branch', guard: { all: [{ left, op, right }] } });
	/** A pure value, into a node's data-in. */
	const compute = (
		id: string,
		op: Exclude<ComputeOp['op'], 'member'>,
		a: DataSource,
		b: DataSource,
		to: PinPath,
	) =>
		data.push({
			from: { node: add({ id, kind: 'compute', compute: { op, a, b } }), pin: 'out' },
			to,
		});
	/** Every item of `list` one after another, or all at once: its body, then what follows it. */
	const every = (id: string, list: DataSource, mode: 'sequence' | 'parallel' = 'parallel') =>
		add({ id, kind: 'forEach', mode, inputs: { in: list } });
	/** Its `then[0]` chain to its end, then its `then[1]` chain. */
	const both = (id: string) => add({ id, kind: 'sequence', count: 2 });
	const live = (layer: string): DataSource => ({ kind: 'accessor', path: { on: 'live', layer } });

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

	/** Take everything off a spawn layer. */
	const clear = (id: string, layer: string): string => {
		every(id, live(layer), 'sequence');
		chain({ node: id, pin: 'body' }, [despawn(`${id}_off`, item())]);
		return id;
	};

	const signals = add({ id: 'pk_signals', kind: 'gameSignals' });
	const pin = (name: string): PinPath => ({ node: signals, pin: name });

	chain(pin('load'), [
		show('pk_background', PACK_SCREENS.background),
		show('pk_loading', PACK_SCREENS.loading),
	]);
	const loaded = add({ id: 'pk_loaded', kind: 'event', ref: `complete:${PACK_SCREENS.loading}` });
	chain({ node: loaded, pin: 'exec' }, [
		hide('pk_loaded_hide', PACK_SCREENS.loading),
		show('pk_loaded_shop', PACK_SCREENS.shop),
		show('pk_loaded_header', PACK_SCREENS.header),
	]);
	chain(pin('tapToStart'), [
		hide('pk_tapped_hide', PACK_SCREENS.loading),
		show('pk_tapped_shop', PACK_SCREENS.shop),
		show('pk_tapped_header', PACK_SCREENS.header),
	]);

	// The pack: the last opening cleared away, then in with its light, torn by the player.
	const pack = 'pk_pack';
	const light = 'pk_light';
	const tell = 'pk_tell';
	const each = 'pk_each';
	const rip = 'pk_rip';
	const turbo = 'pk_turbo';
	const played = 'pk_played';
	const several = 'pk_several';
	const spawn = (id: string, layer: string, componentId: string) =>
		add({ id, kind: 'spawn', layer, componentId, inputs: ORIGIN });
	const dress = (id: string, target: string, card: DataSource, step?: DataSource) =>
		targeted(
			{ id, kind: 'action', ref: 'showCard', inputs: { card, ...(step ? { step } : {}) } },
			target,
		);
	const notSkipped = (id: string) => when(id, variable('skipping'), 'eq', literal('bool', false));
	chain(pin('packBought'), [
		set('pk_new_skip', 'skipping', false),
		set('pk_new_choose', 'choosing', false),
		set('pk_new_rip', 'ripping', true),
		hide('pk_result_hide', PACK_SCREENS.result),
		hide('pk_closeup_hide', PACK_SCREENS.closeUp),
		hide('pk_collection_hide', PACK_SCREENS.collection),
		hide('pk_inside_hide', PACK_SCREENS.inside),
		hide('pk_menu_gone', PACK_SCREENS.menu),
		hide('pk_shop_hide', PACK_SCREENS.shop),
		clear('pk_clear_cards', LAYERS.gathered),
		clear('pk_clear_light', LAYERS.light),
		clear('pk_clear_among', LAYERS.among),
		show('pk_opening', PACK_SCREENS.opening),
		both(rip),
	]);
	chain({ node: rip, pin: 'then[0]' }, [when(turbo, engine('turbo'), 'eq', literal('bool', true))]);
	// `skipping`, so several packs' cards are not dealt face down either.
	chain({ node: turbo, pin: 'then' }, [
		set('pk_turbo_skip', 'skipping', true),
		act('pk_turbo_open', 'openPack'),
	]);
	chain({ node: turbo, pin: 'else' }, [both(played)]);
	chain({ node: played, pin: 'then[0]' }, [
		show('pk_words', PACK_SCREENS.words),
		spawn(light, LAYERS.light, LIGHT),
		targeted({ id: 'pk_light_show', kind: 'action', ref: 'showPack' }, light),
		fire('pk_light_hold', LIGHT, light, 'hold'),
		spawn(tell, LAYERS.words, TELL),
		spawn(pack, LAYERS.stage, PACK),
		targeted({ id: 'pk_pack_show', kind: 'action', ref: 'showPack' }, pack),
		wait('pk_pack_sealed', PACK, pack, 'sealed'),
		set('pk_wait', 'waiting', true),
		wait('pk_pack_tear', PACK, pack, 'tear'),
		set('pk_wait_over', 'waiting', false),
		fire('pk_light_burst', LIGHT, light, 'burst'),
		wait('pk_pack_torn', PACK, pack, 'torn'),
		act('pk_open', 'openPack'),
		when(several, engine('packCount'), 'gt', literal('int', 1)),
	]);
	// Several packs' cards all leave them at once, to be dealt.
	chain({ node: several, pin: 'then' }, [
		targeted(
			{
				id: 'pk_pack_emptied',
				kind: 'action',
				ref: 'takeCards',
				inputs: { count: engine('cardCount') },
			},
			pack,
		),
		add({ id: 'pk_pack_empty', kind: 'delay', inputs: { ms: literal('ms', 320) } }),
		fire('pk_pack_sink', PACK, pack, 'sink'),
		wait('pk_pack_aside', PACK, pack, 'aside'),
	]);
	chain({ node: several, pin: 'else' }, [every(each, engine('cardsBestLast'), 'sequence')]);

	// Each card alone: the open pack climbs to its rarity, one rung after another from the lowest, then
	// the card spins up out of it, turns over, is worth so much, and is off.
	const card = 'pk_card';
	const climb = 'pk_climb';
	const alone = 'pk_card_alone';
	const isBest = 'pk_card_is_best';
	const over = 'pk_card_over';
	const risen = 'pk_risen';
	chain({ node: each, pin: 'body' }, [notSkipped(alone)]);
	chain({ node: alone, pin: 'then' }, [every(climb, item('steps'), 'sequence'), notSkipped(risen)]);
	compute('pk_step_climbed', 'mul', item('rarity'), literal('float', 1), {
		node: 'pk_step_climb',
		pin: 'in:climbed',
	});
	chain({ node: climb, pin: 'body' }, [
		targeted(
			{
				id: 'pk_step_pack',
				kind: 'action',
				ref: 'lightPack',
				inputs: { card: item('card'), step: item('rarity') },
			},
			pack,
		),
		dress('pk_step_light', light, item('card'), item('rarity')),
		dress('pk_step_name', tell, item('card'), item('rarity')),
		fire('pk_step_climb', PACK, pack, 'climb'),
		fire('pk_step_flash', LIGHT, light, 'step'),
		fire('pk_step_said', TELL, tell, 'step'),
		wait('pk_step_on', PACK, pack, 'climb'),
		wait('pk_step_off', PACK, pack, 'torn'),
	]);
	chain({ node: risen, pin: 'then' }, [
		spawn(card, LAYERS.card, CARD),
		dress('pk_card_show', card, item('index')),
		fire('pk_card_emerge', CARD, card, 'emerge', { 'in:fromTop': item('fromTop') }),
		targeted({ id: 'pk_card_taken', kind: 'action', ref: 'takeCards' }, pack),
		fire('pk_pack_sink_again', PACK, pack, 'sink', { 'in:climbed': literal('float', 0) }),
		fire('pk_card_follow', LIGHT, light, 'follow'),
		wait('pk_card_back', CARD, card, 'back'),
		fire('pk_card_reveal', CARD, card, 'reveal'),
		fire('pk_card_shine', LIGHT, light, 'shine'),
		both(over),
	]);
	chain({ node: over, pin: 'then[0]' }, [when(isBest, item('fromTop'), 'eq', literal('float', 0))]);
	chain({ node: isBest, pin: 'then' }, [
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
	chain({ node: over, pin: 'then[1]' }, [
		add({ id: 'pk_worth', kind: 'delay', inputs: { ms: literal('ms', 400) } }),
		fire('pk_worth_said', TELL, tell, 'found'),
		act('pk_card_seen', 'seeCard', { card: item('index') }),
		wait('pk_card_gone', CARD, card, 'gone'),
		fire('pk_worth_hide', TELL, tell, 'hide'),
		fire('pk_light_down', LIGHT, light, 'down'),
		despawn('pk_card_despawn', card),
		// So the next card's words are not seen on the way out.
		wait('pk_worth_hidden', TELL, tell, 'hidden'),
	]);

	chain({ node: played, pin: 'then[1]' }, [
		hide('pk_words_hide', PACK_SCREENS.words),
		fire('pk_pack_leave', PACK, pack, 'leave'),
		wait('pk_pack_gone', PACK, pack, 'gone'),
		despawn('pk_pack_despawn', pack),
		despawn('pk_tell_despawn', tell),
		fire('pk_light_out', LIGHT, light, 'out'),
	]);

	// Then all of them from the highest value down, in centred lines beside what they came to.
	const all = 'pk_all';
	const among = 'pk_among';
	chain({ node: rip, pin: 'then[1]' }, [
		spawn(among, LAYERS.among, LIGHT),
		fire('pk_among_rest', LIGHT, among, 'rest'),
		set('pk_rip_over', 'ripping', false),
		act('pk_arrange', 'arrangeCards', {
			across: literal('int', TOGETHER.columns),
			down: literal('int', TOGETHER.lines),
			largest: literal('float', TOGETHER.largest),
		}),
		every(all, engine('cardsByValue')),
		show('pk_result', PACK_SCREENS.result),
		set('pk_choose', 'choosing', true),
	]);
	const one = 'pk_one';
	const dealt = 'pk_one_dealt';
	compute('pk_one_x', 'mul', item('column'), literal('float', TOGETHER.across), {
		node: one,
		pin: 'x',
	});
	compute('pk_one_y', 'mul', item('line'), literal('float', TOGETHER.down), {
		node: one,
		pin: 'y',
	});
	/** The highest value stands first and comes last. */
	const later = (id: string, spread: number) => {
		compute(`${id}_after`, 'mul', item('fromEnd'), literal('int', spread), { node: id, pin: 'ms' });
		return add({ id, kind: 'delay' });
	};
	chain({ node: all, pin: 'body' }, [
		later('pk_one_delay', SPREAD_MS.gather),
		add({ id: one, kind: 'spawn', layer: LAYERS.gathered, componentId: CARD }),
		targeted(
			{
				id: 'pk_one_show',
				kind: 'action',
				ref: 'showCard',
				inputs: { card: item('index'), size: item('size') },
			},
			one,
		),
		// Behind them all, in the colour of the best: the last one in.
		dress('pk_one_light', among, item('index')),
		add({
			id: dealt,
			kind: 'branch',
			guard: {
				all: [
					{ left: engine('packCount'), op: 'gt', right: literal('int', 1) },
					{ left: variable('skipping'), op: 'eq', right: literal('bool', false) },
				],
			},
		}),
	]);
	const itsPlace = { 'in:card': item('place') };
	chain({ node: dealt, pin: 'else' }, [
		fire('pk_gather', CARD, one, 'gather', itsPlace),
		wait('pk_gathered', CARD, one, 'gathered'),
	]);
	// Several packs' cards are dealt face down first, and turn over one after another.
	chain({ node: dealt, pin: 'then' }, [
		fire('pk_deal', CARD, one, 'deal', itsPlace),
		wait('pk_dealt', CARD, one, 'dealt'),
		add({ id: 'pk_turn_hold', kind: 'delay', inputs: { ms: literal('ms', FACE_DOWN_MS) } }),
		later('pk_turn_delay', SPREAD_MS.turn),
		fire('pk_turn', CARD, one, 'turn'),
		wait('pk_turned', CARD, one, 'gathered'),
	]);

	const press = (id: string, container: string, instance: string): PinPath => ({
		node: add({ id, kind: 'componentInstance', container, instance }),
		pin: 'event:press',
	});

	// Skip: the stage is cleared, so everything it was waiting for is over.
	chain(press('pk_skip', PACK_SCREENS.words, 'pack-skip'), [
		set('pk_skip_set', 'skipping', true),
		clear('pk_skip_pack', LAYERS.stage),
		clear('pk_skip_card', LAYERS.card),
		clear('pk_skip_words', LAYERS.words),
	]);

	// Keep or sell them all: the cards fly off, then the shop is back.
	const settle = (name: string, action: string, before: string[], after: string[]) => {
		const id = (tail: string) => `pk_${name}_${tail}`;
		const loop = id('each');
		const dark = every(id('dark'), live(LAYERS.among));
		chain({ node: dark, pin: 'body' }, [fire(id('light'), LIGHT, item(), 'out')]);
		chain(press(id('press'), PACK_SCREENS.result, `pack-${name}`), [
			set(id('chosen'), 'choosing', false),
			hide(id('hide'), PACK_SCREENS.result),
			act(id('cards'), action),
			dark,
			...before,
			every(loop, live(LAYERS.gathered)),
			...after,
			hide(id('opening'), PACK_SCREENS.opening),
			show(id('shop'), PACK_SCREENS.shop),
		]);
		chain({ node: loop, pin: 'body' }, [
			fire(id('leave'), CARD, item(), 'leave'),
			wait(id('gone'), CARD, item(), 'gone'),
			despawn(id('despawn'), item()),
		]);
	};
	settle('keep', 'keepCards', [], []);
	settle(
		'sell',
		'sellCards',
		[show('pk_sold', PACK_SCREENS.sold)],
		[
			add({ id: 'pk_sold_hold', kind: 'delay', inputs: { ms: literal('ms', 1100) } }),
			hide('pk_sold_hide', PACK_SCREENS.sold),
		],
	);

	// One card up close: turn through the others, keep it or sell it.
	const tapped = add({ id: 'pk_tapped_card', kind: 'instanceRef', componentId: CARD });
	const choosing = 'pk_may_look';
	chain({ node: tapped, pin: 'event:pick' }, [
		when(choosing, variable('choosing'), 'eq', literal('bool', true)),
	]);
	chain({ node: choosing, pin: 'then' }, [
		act('pk_look', 'focusCard', { card: pressed('card') }),
		show('pk_look_show', PACK_SCREENS.closeUp),
	]);
	const further = (name: string, by: number) =>
		chain(press(`pk_${name}`, PACK_SCREENS.closeUp, `pack-${name}`), [
			act(`pk_${name}_look`, 'focusCard', { by: literal('int', by) }),
		]);
	further('previous', -1);
	further('next', 1);
	/** Presses that put a screen away. */
	const closes = (container: string, instances: string[]) => {
		for (const instance of instances) {
			const id = `pk_${instance.replace(/^pack-/, '').replaceAll('-', '_')}`;
			chain(press(id, container, instance), [hide(`${id}_hide`, container)]);
		}
	};
	closes(PACK_SCREENS.closeUp, ['pack-closeup-close', 'pack-closeup-cover']);
	const decide = (name: string, action: string) => {
		const id = `pk_card_${name}`;
		chain(press(id, PACK_SCREENS.closeUp, `pack-card-${name}`), [
			act(`${id}_do`, action, { card: engine('focusedCard') }),
			when(`${id}_more`, engine('cardsLeft'), 'gt', literal('int', 0)),
		]);
		chain({ node: `${id}_more`, pin: 'then' }, [
			act(`${id}_next`, 'focusCard', { by: literal('int', 0) }),
		]);
		chain({ node: `${id}_more`, pin: 'else' }, [hide(`${id}_hide`, PACK_SCREENS.closeUp)]);
	};
	decide('sell', 'sellCards');
	decide('keep', 'keepCards');

	// The shop's own: how many, and what's inside.
	const slider = add({
		id: 'pk_slider',
		kind: 'componentInstance',
		container: PACK_SCREENS.shop,
		instance: 'pack-quantity-slider',
	});
	const amount = 'pk_quantity';
	compute('pk_quantity_along', 'div', pressed('at'), literal('float', SLIDER_WIDTH), {
		node: amount,
		pin: 'along',
	});
	chain({ node: slider, pin: 'event:pick' }, [act(amount, 'setPackQuantity')]);
	chain(press('pk_inside_press', PACK_SCREENS.shop, 'pack-show-inside'), [
		act('pk_inside', 'lookInside'),
		show('pk_inside_show', PACK_SCREENS.inside),
	]);
	closes(PACK_SCREENS.inside, ['pack-inside-back']);

	// The collection, over the shop or the result, and one card of it.
	const idle = 'pk_mine_idle';
	chain(press('pk_mine', PACK_SCREENS.header, 'pack-show-collection'), [
		when(idle, variable('ripping'), 'eq', literal('bool', false)),
	]);
	const drawer = show('pk_mine_show', PACK_SCREENS.collection);
	chain({ node: idle, pin: 'then' }, [drawer]);
	closes(PACK_SCREENS.collection, ['pack-collection-close', 'pack-collection-cover']);
	const picked = containerEventDeclId('pack-collection-cards', REPEATER_SELECT_EVENT);
	chain({ node: drawer, pin: picked }, [
		act('pk_inspect', 'inspectCard'),
		show('pk_inspect_show', PACK_SCREENS.inspect),
	]);
	data.push({
		from: { node: drawer, pin: `${picked}.${REPEATER_SELECTED_KEY}` },
		to: { node: 'pk_inspect', pin: 'card' },
	});
	closes(PACK_SCREENS.inspect, ['pack-inspect-close', 'pack-inspect-cover']);
	chain(press('pk_inspect_sell', PACK_SCREENS.inspect, 'pack-inspect-sell'), [
		act('pk_inspect_sell_do', 'sellCollected', { card: engine('inspectedCard') }),
		hide('pk_inspect_sell_hide', PACK_SCREENS.inspect),
	]);
	chain(press('pk_sell_mine', PACK_SCREENS.collection, 'pack-collection-sell'), [
		act('pk_sell_mine_do', 'sellCollected'),
		show('pk_sell_mine_sold', PACK_SCREENS.sold),
		add({ id: 'pk_sell_mine_hold', kind: 'delay', inputs: { ms: literal('ms', 1100) } }),
		hide('pk_sell_mine_hide', PACK_SCREENS.sold),
	]);

	// The demo's menu: what the next packs hold.
	const free = 'pk_menu_idle';
	chain(press('pk_menu', PACK_SCREENS.header, 'pack-show-menu'), [
		when(free, variable('ripping'), 'eq', literal('bool', false)),
	]);
	chain({ node: free, pin: 'then' }, [show('pk_menu_show', PACK_SCREENS.menu)]);
	closes(PACK_SCREENS.menu, ['pack-menu-cover']);
	for (const [choice, opening, packs] of DEMO_CHOICES) {
		const id = `pk_menu_${choice}`;
		const steps = [
			act(`${id}_set`, 'setDemoOpening', {
				opening: { kind: 'literal', type: { t: 'enum', name: 'PackDemoOpening' }, value: opening },
			}),
			hide(`${id}_hide`, PACK_SCREENS.menu),
		];
		if (packs === 'one')
			steps.push(act(`${id}_one`, 'setPackQuantity', { count: literal('int', 1) }));
		// Several already asked for stay as many.
		if (packs === 'several')
			steps.push(when(`${id}_few`, engine('packQuantity'), 'lt', literal('int', 2)));
		chain(press(id, PACK_SCREENS.menu, `pack-menu-${choice}`), steps);
		if (packs === 'several')
			chain({ node: `${id}_few`, pin: 'then' }, [
				act(`${id}_several`, 'setPackQuantity', { count: literal('int', 3) }),
			]);
	}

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
	variables: VARIABLES,
};
