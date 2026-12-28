/**
 * The pack starter (`docs/design/pack-template.md` S3), offline:
 *   pnpm --filter launcher-api check:pack-starter
 *
 *  1. PUBLISH ACCEPTS IT: the starter flow over the starter's own screens and components has no issue,
 *     warnings included, on the check Game Maker's Publish runs.
 *  2. ITS COMPONENTS ARE WHOLE: every state plays a timeline of its own component, every timeline is
 *     played, keys only nodes that exist and channels those nodes take, and ends where the state
 *     after it begins, so nothing jumps.
 *  3. ITS CUES LAND: every sound a timeline plays is in the starter's library, every effect it fires is
 *     placed in its component, and no sound or effect is left over.
 *  4. NO RARITY IS NAMED in the screens, the components, the timelines or the flow.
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
	PACK_PARTICLES,
	PACK_STARTER_COMPONENTS,
	PACK_STARTER_TIMELINES,
	packReferenceLayout,
	packStarterEffects,
} from 'engine-layout/pack-starter';
import { PACK_SCREENS, PACK_SEED_DOC } from 'engine-flow-v2/src/reference/packSeed';
import { validateEffectParams } from 'engine-fx';
import { resolvePack } from 'game-config';

import { validateFlowV2Against } from '$lib/server/flowV2Validation';
import files from '$lib/server/packStarterFiles.json';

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
/** What each screen shows of the game, whatever the window's shape. */
const LISTS: Record<string, string[]> = {
	[PACK_SCREENS.shop]: ['packShelf', 'packTiers', 'wonPacks'],
	[PACK_SCREENS.inside]: ['packContents'],
	[PACK_SCREENS.result]: ['packCards', 'packResult', 'packWonNow'],
	[PACK_SCREENS.collection]: ['packCollection', 'wonPacks'],
	[PACK_SCREENS.closeUp]: ['packFocus'],
};
check(
	'every screen shape shows the same lists',
	Object.keys(layout.mainSizesMap ?? {}).flatMap((layoutType) =>
		Object.entries(LISTS).flatMap(([id, lists]) => {
			const scene = layout.scenes.find((s) => s.id === id);
			const shown = listsShown(scene?.nodes ?? [], layoutType);
			return lists
				.filter((list) => !shown.includes(list))
				.map((list) => `${id} shows no ${list} on ${layoutType}`);
		}),
	),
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
			if (track.kind === 'cue') continue;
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

const inSheet = (sheet: string, region: string | undefined) =>
	files.sheets.some((s) => s.name === sheet && s.regions.some((r) => r.name === region));
/** Every picture a screen or a component names, as its sheet and region. */
const pictures = (value: unknown): [sheet: string, region: string | undefined][] => {
	if (typeof value === 'string')
		return value.includes('::') ? [value.split('::') as [string, string]] : [];
	if (typeof value !== 'object' || value === null) return [];
	const own = 'assetKey' in value ? [[value.assetKey, 'region' in value && value.region]] : [];
	return [...(own as [string, string][]), ...Object.values(value).flatMap(pictures)];
};
check(
	'every picture the starter names is in its sheets',
	pictures([layout.scenes, PACK_STARTER_COMPONENTS])
		.filter(([sheet, region]) => !inSheet(sheet, region))
		.map(([sheet, region]) => `${sheet} has no ${region}`),
);

const effects = packStarterEffects('acme/vault/manifests/sheet.json');
const placedEffects = (node: LayoutNode): string[] => [
	...(node.kind === 'effect' ? [node.effectId] : []),
	...('children' in node ? (node.children ?? []).flatMap(placedEffects) : []),
];
const cueProblems: string[] = [];
const fired = new Set<string>();
for (const doc of PACK_STARTER_TIMELINES) {
	const def = PACK_STARTER_COMPONENTS.find((d) => d.id === doc.host?.componentId);
	const placed = def ? placedEffects(def.root as LayoutNode) : [];
	for (const { time, cue = '' } of doc.tracks.flatMap((track) => track.keys ?? [])) {
		fired.add(cue);
		if (time > doc.duration) cueProblems.push(`${doc.id} ends before ${cue}`);
		if (cue.startsWith('sfx:')) {
			if (!files.sounds.some((sound) => `sfx:${sound.name}` === cue))
				cueProblems.push(`${doc.id} plays ${cue}, which is not in the library`);
		} else if (!placed.includes(cue) || !effects.some((effect) => effect.id === cue))
			cueProblems.push(`${doc.id} fires ${cue}, which its component does not place`);
	}
}
const placedAnywhere = PACK_STARTER_COMPONENTS.flatMap((def) =>
	placedEffects(def.root as LayoutNode),
);
for (const effect of effects) {
	const steady = effect.layers.every((layer) => layer.trigger?.on === 'always');
	if (steady ? !placedAnywhere.includes(effect.id) : !fired.has(effect.id))
		cueProblems.push(`nothing ${steady ? 'places' : 'fires'} ${effect.id}`);
	for (const error of validateEffectParams(effect))
		cueProblems.push(`${effect.id}: ${error.message}`);
}
for (const { name } of files.sounds)
	if (!fired.has(`sfx:${name}`)) cueProblems.push(`nothing plays ${name}`);
for (const picture of PACK_PARTICLES)
	if (!inSheet('pack_particles', picture)) cueProblems.push(`the sheet has no ${picture}`);
check('every sound and effect the timelines set off exists, and none is left over', cueProblems);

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
