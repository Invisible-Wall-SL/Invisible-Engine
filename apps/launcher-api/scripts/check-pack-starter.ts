/**
 * The pack starter (`docs/design/pack-template.md` S3), offline:
 *   pnpm --filter launcher-api check:pack-starter
 *
 *  1. PUBLISH ACCEPTS IT: the starter flow over the starter's own screens and components has no issue,
 *     warnings included, on the check Game Maker's Publish runs.
 *  2. ITS COMPONENTS ARE WHOLE: every state plays a timeline of its own component, every timeline is
 *     played, keys only nodes that exist and channels those nodes take, and ends where the state
 *     after it begins, so nothing jumps.
 *  3. NO RARITY IS NAMED in the screens, the components, the timelines or the flow.
 *
 * The game played in a browser is `scripts/playtest/pack-play.mjs`.
 */
import {
	BUILTIN_COMPONENTS,
	findNodeByName,
	fxParamOfChannel,
	nodeParams,
	nodeActorChannelsForKind,
	validateComponentEvents,
	validateStateMachine,
	type ComponentDef,
	type LayoutNode,
} from 'engine-layout';
import {
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	packReferenceLayout,
} from 'engine-layout/pack-starter';
import { PACK_SEED_DOC } from 'engine-flow-v2/src/reference/packSeed';
import { resolvePack } from 'game-config';

import { validateFlowV2Against } from '$lib/server/flowV2Validation';

let fails = 0;
let passes = 0;
const check = (name: string, problems: readonly string[]): void => {
	if (problems.length === 0) {
		passes++;
		console.log(`  PASS  ${name}`);
	} else {
		fails++;
		console.error(`  FAIL  ${name}\n        ${problems.join('\n        ')}`);
	}
};

const layout = packReferenceLayout();
const defs = [...BUILTIN_COMPONENTS, ...PACK_STARTER_COMPONENTS];

check(
	'Publish accepts the starter flow, without a warning',
	validateFlowV2Against(
		PACK_SEED_DOC,
		layout.scenes,
		null,
		{ version: 2, functions: [] },
		defs,
	).map((i) => `${i.severity} ${i.code}: ${i.message}`),
);

const listsShown = (nodes: readonly LayoutNode[], layoutType: string): string[] =>
	nodes
		.filter((node) => node.overrides?.[layoutType]?.visible !== false)
		.flatMap((node) => [
			...(node.kind === 'repeater' ? [node.source] : []),
			...('children' in node ? listsShown(node.children ?? [], layoutType) : []),
		]);
check(
	'every screen shape shows each list once',
	Object.keys(layout.mainSizesMap ?? {}).flatMap((layoutType) => {
		const shown = layout.scenes.flatMap((scene) => listsShown(scene.nodes, layoutType)).sort();
		return shown.join() === 'packCollection,packShelf,wonPacks'
			? []
			: [`${layoutType} shows ${shown.join(', ')}`];
	}),
);

const playedBy = (def: ComponentDef) =>
	(def.stateMachine?.layers ?? []).flatMap((layer) => layer.states.map((state) => state.timeline));
const timelinesOf = (def: ComponentDef) =>
	PACK_STARTER_TIMELINES.filter(
		(doc) => doc.host?.kind === 'component' && doc.host.componentId === def.id,
	);

for (const def of PACK_STARTER_COMPONENTS) {
	const docs = timelinesOf(def);
	const problems: string[] = [];
	const played = playedBy(def);
	for (const id of played) if (!docs.some((d) => d.id === id)) problems.push(`no timeline ${id}`);
	for (const doc of docs) {
		if (!played.includes(doc.id)) problems.push(`${doc.id} is played by no state`);
		for (const track of doc.tracks) {
			const node = findNodeByName([def.root as LayoutNode], String(track.actorId));
			if (!node) {
				problems.push(`${doc.id} keys ${track.actorId}, which ${def.id} has not`);
				continue;
			}
			const takes = nodeActorChannelsForKind(node.kind, nodeParams(node)) as string[];
			for (const channel of Object.keys(track.channels ?? {}))
				if (!takes.includes(channel)) problems.push(`${doc.id}: ${node.label} takes no ${channel}`);
		}
	}
	check(`${def.id}: every state has its timeline, and every key lands`, problems);

	// A state left at its end by a plain `exitTime` must hand over the pose the next one starts at.
	const rest = (channel: string, node: LayoutNode): number =>
		['alpha', 'scale', 'scaleX', 'scaleY'].includes(channel)
			? 1
			: Number(nodeParams(node)?.find((p) => p.id === fxParamOfChannel(channel))?.default ?? 0);
	const pose = (id: string, at: 'start' | 'end') => {
		const out = new Map<string, number>();
		for (const track of docs.find((d) => d.id === id)?.tracks ?? [])
			for (const [channel, keys] of Object.entries(track.channels ?? {})) {
				const key = at === 'start' ? keys[0] : keys[keys.length - 1];
				out.set(`${track.actorId}|${channel}`, key.value);
			}
		return out;
	};
	const jumps: string[] = [];
	for (const layer of def.stateMachine?.layers ?? [])
		for (const t of layer.transitions) {
			if (t.exitTime !== 1 || t.blend) continue;
			const line = (id: string) => layer.states.find((s) => s.id === id)?.timeline ?? '';
			const [end, start] = [pose(line(t.from), 'end'), pose(line(t.to), 'start')];
			// Off screen by then: nobody sees the pose it is hidden in.
			if (t.to === 'gone') continue;
			for (const key of new Set([...end.keys(), ...start.keys()])) {
				const [name, channel] = key.split('|');
				const node = findNodeByName([def.root as LayoutNode], name)!;
				const [a, b] = [end, start].map((p) => p.get(key) ?? rest(channel, node));
				// A whole turn is the same pose.
				const gap = channel === 'fx:flip' ? (a - b) % 360 : a - b;
				if (Math.abs(gap) > 0.001) jumps.push(`${t.from} → ${t.to}: ${key} ${a} to ${b}`);
			}
		}
	check(`${def.id}: no state starts away from where the last one ended`, jumps);

	check(`${def.id}: its state machine and events are sound`, [
		...validateStateMachine(
			def,
			docs.map((doc) => doc.id),
		).map((i) => i.message),
		...validateComponentEvents(def, docs).map((i) => i.message),
	]);
}

const everything = JSON.stringify([
	layout,
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	PACK_SEED_DOC,
]).toLowerCase();
check(
	'no rarity is named anywhere in the starter',
	resolvePack(undefined)
		.rarities.flatMap((r) => [r.id, r.label])
		.filter((name) => everything.includes(`"${name.toLowerCase()}"`)),
);

console.log(`\npack starter: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
