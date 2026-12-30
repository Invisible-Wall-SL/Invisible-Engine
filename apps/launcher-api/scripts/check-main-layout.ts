/**
 * A project's main layout can be any of its layouts, headless:
 *   pnpm --filter launcher-api check:main-layout
 *
 * The Scene Editor saves what every layout shares in a node's own fields, read as the MAIN layout's
 * (the layout profile's fallback), and each other layout's differences under `overrides[layout]`.
 * Reported on a portrait-only game (Getting Hot, 2026-12-30): with Desktop as the main layout every
 * portrait edit was an override, so each part was authored twice. Making Portrait the main layout
 * left `overrides.portrait` on every node: the game kept playing those, so an edit on Portrait,
 * now written to the node's own fields, showed nowhere.
 *
 *  1. `adoptMainLayout` moves `overrides[main]` into the node's own fields, at any depth;
 *  2. every other layout resolves to what it showed before: transform, visibility, text style and
 *     component params (`resolveTransform`, `resolveOverrideTextStyle`,
 *     `resolveLayoutInstanceParams`);
 *  3. the former main layout keeps its look when the author has removed it, as does a removed
 *     layout on each node that overrides it, so adding one back loses nothing;
 *  4. a value no other layout can keep is counted, and with `exact` it stays an override;
 *  5. a second run, and a doc with no `overrides[main]`, change nothing, and going back to the
 *     former main layout leaves every layout as it was.
 */
import {
	adoptMainLayout,
	resolveLayoutInstanceParams,
	resolveOverrideTextStyle,
	resolveTransform,
	type ComponentInstanceNode,
	type LayoutNode,
	type Scene,
	type TextNode,
} from 'engine-layout';

let failures = 0;
const eq = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.error(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
	}
};

const LAYOUTS = ['portrait', 'tablet', 'landscape', 'desktop'];
/** The readout's param defaults: what a layout that sets no value draws. */
const DEFAULTS: Record<string, unknown> = { prefix: '' };

const scenes = (): Scene[] =>
	[
		{
			id: 'game',
			name: 'Game',
			nodes: [
				{
					id: 'logo',
					kind: 'sprite',
					assetKey: 'logo',
					x: 960,
					y: 100,
					alpha: 0.5,
					overrides: {
						portrait: { x: 540, y: 300, scale: { x: 2, y: 2 }, alpha: 1, visible: false },
						tablet: { x: 700 },
					},
				},
				{
					id: 'group',
					kind: 'container',
					x: 0,
					y: 0,
					children: [
						{
							id: 'title',
							kind: 'text',
							text: 'Hot',
							x: 10,
							y: 20,
							style: { fontSize: 40, fill: '#fff' },
							visibleFor: ['desktop', 'landscape'],
							overrides: {
								portrait: { y: 80, visible: true, style: { fontSize: 64 } },
								landscape: { style: { fontSize: 30 } },
							},
						},
					],
				},
				{
					id: 'readout',
					kind: 'componentInstance',
					componentId: 'hudReadout',
					x: 100,
					y: 900,
					params: { label: 'WIN', width: 300 },
					overrides: { portrait: { y: 1700, params: { width: 420, prefix: '€' } } },
				},
				{ id: 'plain', kind: 'rect', x: 1, y: 2, width: 3, height: 4 },
			],
		},
	] as unknown as Scene[];

const flat = (list: Scene[]): LayoutNode[] => {
	const out: LayoutNode[] = [];
	const walk = (nodes: LayoutNode[]): void => {
		for (const node of nodes) {
			out.push(node);
			if ('children' in node) walk(node.children);
		}
	};
	for (const scene of list) walk(scene.nodes);
	return out;
};

/** What the game draws for every node on `layout`. */
const look = (list: Scene[], layout: string): unknown =>
	flat(list).map((node) => ({
		id: node.id,
		transform: resolveTransform(node, layout),
		style: node.kind === 'text' ? resolveOverrideTextStyle(node as TextNode, layout) : undefined,
		params:
			node.kind === 'componentInstance'
				? { ...DEFAULTS, ...resolveLayoutInstanceParams(node as ComponentInstanceNode, layout) }
				: undefined,
	}));

/** A look with every field written out, so an unset field equals its neutral value. */
const drawn = (list: Scene[], layout: string): unknown =>
	(look(list, layout) as { transform: Record<string, unknown> }[]).map((entry) => ({
		...entry,
		transform: {
			...entry.transform,
			scale: entry.transform.scale ?? { x: 1, y: 1 },
			alpha: entry.transform.alpha ?? 1,
		},
	}));

console.log('main layout: Desktop to Portrait');
{
	const before = scenes();
	const after = scenes();
	const paramDefault = (_node: LayoutNode, key: string): unknown => DEFAULTS[key];
	const done = adoptMainLayout(after, 'portrait', LAYOUTS, { paramDefault });
	eq('three nodes moved, nothing lost', done, { nodes: 3, unkept: 0 });
	for (const layout of LAYOUTS) {
		eq(`${layout} draws what it drew`, drawn(after, layout), drawn(before, layout));
	}
	const [logo, , title, readout] = flat(after);
	eq(
		'the node is Portrait now',
		[logo.x, logo.y, logo.scale, logo.alpha],
		[540, 300, { x: 2, y: 2 }, 1],
	);
	eq('no Portrait override is left', flat(after).filter((n) => n.overrides?.portrait).length, 0);
	eq('hidden on Portrait is a layout gate', logo.visibleFor, ['tablet', 'landscape', 'desktop']);
	eq('shown on Portrait joins the gate', title.visibleFor, ['desktop', 'landscape', 'portrait']);
	eq('a text style key moved', (title as TextNode).style?.fontSize, 64);
	eq('params moved', (readout as ComponentInstanceNode).params, {
		label: 'WIN',
		width: 420,
		prefix: '€',
	});
	eq('Desktop keeps its params', readout.overrides?.desktop?.params, { width: 300, prefix: '' });
	eq('Tablet keeps its own x', logo.overrides?.tablet?.x, 700);

	const again = structuredClone(after);
	eq('a second run moves nothing', adoptMainLayout(again, 'portrait', LAYOUTS), {
		nodes: 0,
		unkept: 0,
	});
	eq('and changes nothing', again, after);
}

console.log('main layout: Portrait and back to Desktop');
{
	const before = scenes();
	const after = scenes();
	const paramDefault = (_node: LayoutNode, key: string): unknown => DEFAULTS[key];
	adoptMainLayout(after, 'portrait', LAYOUTS, { paramDefault });
	const back = adoptMainLayout(after, 'desktop', LAYOUTS, { paramDefault });
	eq('nothing lost on the way back', back.unkept, 0);
	for (const layout of LAYOUTS) {
		eq(`${layout} draws what it drew`, drawn(after, layout), drawn(before, layout));
	}
	eq('a layout that follows Desktop again sets nothing', flat(after)[3].overrides, {
		portrait: { y: 1700, params: { width: 420, prefix: '€' } },
	});
}

console.log('main layout: a removed layout keeps its look');
{
	const before = scenes();
	const after = scenes();
	adoptMainLayout(after, 'portrait', ['portrait', 'desktop'], {
		paramDefault: (_node, key) => DEFAULTS[key],
	});
	eq('Desktop, the former main layout', drawn(after, 'desktop'), drawn(before, 'desktop'));
	const tabletLogo = (list: Scene[]) => {
		const { x, y, alpha } = resolveTransform(flat(list)[0], 'tablet');
		return { x, y, alpha };
	};
	eq('a node Tablet overrides keeps its Tablet look', tabletLogo(after), tabletLogo(before));
}

console.log('main layout: values no other layout can keep');
{
	const node = (): LayoutNode =>
		({
			id: 'art',
			kind: 'sprite',
			assetKey: 'a',
			x: 0,
			y: 0,
			overrides: { portrait: { x: 5, width: 200, anchor: { x: 0, y: 0 } } },
		}) as unknown as LayoutNode;
	const loose = [{ id: 's', name: 's', nodes: [node()] }] as Scene[];
	eq(
		'counted per layout that follows',
		adoptMainLayout(loose, 'portrait', ['portrait', 'desktop']),
		{
			nodes: 1,
			unkept: 2,
		},
	);
	eq(
		'the main layout wins',
		[loose[0].nodes[0].x, (loose[0].nodes[0] as { width?: number }).width],
		[5, 200],
	);
	eq(
		'nothing stays an override of the main layout',
		loose[0].nodes[0].overrides?.portrait,
		undefined,
	);

	const exact = [{ id: 's', name: 's', nodes: [node()] }] as Scene[];
	eq(
		'exact: nothing is lost',
		adoptMainLayout(exact, 'portrait', ['portrait', 'desktop'], { exact: true }),
		{
			nodes: 1,
			unkept: 0,
		},
	);
	eq('exact: they stay overrides', exact[0].nodes[0].overrides, {
		portrait: { width: 200, anchor: { x: 0, y: 0 } },
		desktop: { x: 0 },
	});
	eq(
		'exact: Desktop draws what it drew',
		resolveTransform(exact[0].nodes[0], 'desktop'),
		resolveTransform(node(), 'desktop'),
	);
}

console.log('main layout: nothing to move');
{
	const before = scenes();
	const after = scenes();
	eq('Desktop is the main layout already', adoptMainLayout(after, 'desktop', LAYOUTS), {
		nodes: 0,
		unkept: 0,
	});
	eq('the doc is untouched', after, before);
}

if (failures) {
	console.error(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log('\nmain layout: all checks passed');
