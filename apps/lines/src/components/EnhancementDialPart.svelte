<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { Anchor, Container } from 'pixi-svelte';
	import { enhancementDialAnchor, ENHANCEMENT_DIAL_COMPONENT, isDialRollKind } from 'engine-layout';
	import { getComponentParams, trackComponentMount } from 'engine-layout/svelte';

	import DialRollFace from './DialRollFace.svelte';
	import EnhancementDialArt from './EnhancementDialArt.svelte';
	import { setEnclosingDialKind } from '../game/dialRoll.svelte';
	import {
		createDialPulse,
		isEnhancementDial,
		type EnhancementDial,
	} from '../game/holdAndWinEnhancements.svelte';

	/**
	 * The `enhancementDial` component's coded part (Phase 14b). The instance's `kind` param names its
	 * enhancement (`extraRow`, `boost`, `multiply`, `extraRespins`). The author's own nodes inside it
	 * arrive as `skin` and draw at its origin, pulsed on each light, hit and miss (`pulseScale`; 1 keeps
	 * them still) — their art switches state by the `enhancement.<kind>.state` value and the scoped
	 * `enhancementOn` / `enhancementHit` / `enhancementMiss` signals. With nothing inside, it draws the
	 * coded dial. Placed straight on a screen (a node bound to this part, as the Hold and Win
	 * template's dials are), its own `kind` and `pulseScale` props stand in for the instance's params.
	 * Wherever it is placed, it registers the dial's anchor (a hit's beam leaves from it) and counts the
	 * instance in, so the coded dials row steps aside. A Boost or Multiply dial also carries its
	 * rolling face (`DialRollFace`), drawn over its art while a Dial Roll that draws on the dials rolls
	 * it; a Dial Roll placed `here` draws the strip itself, and one inside this dial's art that names no
	 * kind takes this dial's (`setEnclosingDialKind`).
	 */
	const {
		skin,
		kind: ownKind,
		pulseScale: ownPulseScale,
	}: { skin?: Snippet; kind?: string; pulseScale?: number } = $props();
	const params = getComponentParams();
	const kind = $derived.by((): EnhancementDial => {
		const value = params.kind ?? ownKind;
		return typeof value === 'string' && isEnhancementDial(value) ? value : 'boost';
	});
	const pulseScale = $derived.by(() => {
		const value = params.pulseScale ?? ownPulseScale;
		return typeof value === 'number' && value > 0 ? value : 1;
	});

	setEnclosingDialKind(() => kind);

	// Untracked: counting in reads the count it writes, which would re-run this effect forever.
	$effect(() => untrack(() => trackComponentMount(ENHANCEMENT_DIAL_COMPONENT)));

	const pulse = createDialPulse(
		() => kind,
		() => pulseScale,
	);
</script>

<Container scale={pulse.current}>
	{#if skin}
		<Anchor name={enhancementDialAnchor(kind)} />
		{@render skin()}
	{:else}
		<EnhancementDialArt {kind} />
	{/if}
	{#if isDialRollKind(kind)}
		<DialRollFace {kind} />
	{/if}
</Container>
