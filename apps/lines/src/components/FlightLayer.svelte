<script lang="ts">
	import { MainContainer } from 'components-layout';
	import { BoardContainer, FlightView } from 'engine-game';
	import { Anchor, Container, getContextApp, getContextParent } from 'pixi-svelte';
	import { onDestroy } from 'svelte';

	import { bakedEffects, type BookVfxLayer } from '../editor-scenes';
	import { boardStamp } from '../game/boardStamps.svelte';
	import { coinLabelFor, coinLabelLookFor, flightAmountLook } from '../game/coinLabel';
	import {
		arrivalPlayed,
		attachFlightLayer,
		FLIGHT_BOARD_ANCHOR,
		stateFlights,
		tickFlights,
		type ActiveFlight,
	} from '../game/flights.svelte';
	import BoardStampView from './BoardStampView.svelte';
	import CoinLabel from './CoinLabel.svelte';
	import Symbol from './Symbol.svelte';
	import SymbolLayer from './SymbolLayer.svelte';

	/**
	 * THE FLIGHT LAYER (design §4.4) — mounted once, unconditionally, inside `Game.svelte`'s
	 * `LAYER_BAND_FLIGHTS` container, so its seat is fixed at mount (pixi-svelte freezes child order
	 * then). Its container is the space every route is planned in (`flights.svelte.ts`).
	 *
	 * EMPTY UNTIL A FLIGHT RUNS. What it always holds is two transform-only containers — the board's
	 * own space, anchored so a cell resolves to a global point even while the reel board is hidden
	 * behind the respin board — which draw nothing. A game that never flies anything pays those and an
	 * idle ticker callback.
	 *
	 * AUTHORED LOOK (Invisible Symbols → Flights): a sprite / rig / flipbook head draws through
	 * `SymbolLayer` — the path a symbol layer takes — sized to a board cell × its `scale`, inside a
	 * container at the board's scale; a glow head is `FlightView`'s coded glow re-tinted; `none` draws
	 * no head. A flight that carries a symbol (a pots overlay's token) draws that symbol as its head
	 * instead, in its `flyToMeter` state, at the board's scale. The kind's `size` multiplies all of
	 * it — the glow, the art, the carried symbol and a "+N" label. The head's POSE (`engine-layout`
	 * `flightHeadPose`, kept on the flight each frame) turns the art or the carried symbol to the
	 * heading when the kind follows the curve (`headAlign`; an upright head is mirrored while it
	 * heads left), turns it by the kind's `headRotation`, and scales everything at the head by the
	 * perspective of the kind's `depth`. The glow and the labels take only that scale: a carried
	 * symbol is mounted `inFlight`, so it draws no win frame (its `flyToMeter` state frames a cell on
	 * the board, not a head in the air) and no value — the value is drawn here, upright over the
	 * turned symbol, so it never turns or mirrors. The trail is `FlightView`'s; its particles spawn
	 * turned to the flight's heading when the kind aligns them (`trailAlign`), plus the kind's
	 * `trailRotation`. The arrival effect plays ONCE at the target when the head lands, and the
	 * flight stays mounted until it has played out.
	 *
	 * AMOUNTS (the kind's `amount`): the money a flight collects rides on its head in the coin label's
	 * own style, upright, at the head's size. Every amount is drawn AFTER every flight, so no other
	 * flight's trail or head covers a number.
	 */

	const app = getContextApp();
	const detach = attachFlightLayer(getContextParent().parent);

	$effect(() => {
		const ticker = app.stateApp.pixiApplication?.ticker;
		if (!ticker) return;
		const tick = () => tickFlights(ticker.deltaMS);
		ticker.add(tick);
		return () => {
			ticker.remove(tick);
		};
	});

	onDestroy(detach);

	/**
	 * A head's label (an add-respins "+2"), in board units — scaled by the flight like its head. Drawn
	 * as the Flight Labels' component (`boardStamp`); with no Flight labels screen pointing at one,
	 * nothing draws.
	 */
	const labelStamp = $derived(boardStamp('flightLabel'));

	/** A turned head's scale: `size` × the pose's perspective, its lean along the travel axis and
	 *  the upright mirror. */
	const poseScale = (flight: ActiveFlight, size: number) => ({
		x: size * flight.pose.scale * flight.pose.stretch,
		y: size * flight.pose.scale * flight.pose.flip,
	});

	const hexTint = (hex: string | undefined): number | undefined =>
		hex ? parseInt(hex.slice(1), 16) : undefined;

	/** A sprite / rig / flipbook head as the symbol layer that draws it. */
	const artLayer = (flight: ActiveFlight): BookVfxLayer | undefined => {
		if (flight.symbol) return undefined;
		const head = flight.headStyle;
		if (head?.kind !== 'sprite' && head?.kind !== 'spine' && head?.kind !== 'flipbook')
			return undefined;
		return {
			kind: head.kind,
			assetKey: head.assetKey,
			animationName: head.animationName,
			clipId: head.clipId,
		};
	};

	/** The trail particles' spawn rotation: the heading when aligned, plus the authored offset. */
	const trailRotation = (flight: ActiveFlight): (() => number) | undefined =>
		flight.trailAlign || flight.trailRotation
			? () => (flight.trailAlign ? flight.heading : 0) + flight.trailRotation
			: undefined;

	const trailDoc = (flight: ActiveFlight) => {
		const trail = flight.trail;
		if (trail === 'coded') return undefined;
		return trail ? (bakedEffects().find((doc) => doc.id === trail.effectId) ?? null) : null;
	};
</script>

<MainContainer>
	<BoardContainer>
		<Anchor name={FLIGHT_BOARD_ANCHOR} />
	</BoardContainer>
</MainContainer>
{#each stateFlights.list as flight (flight.id)}
	{@const art = artLayer(flight)}
	<Container>
		{#if flight.phase !== 'waiting'}
			<FlightView
				position={() => flight.head}
				scale={flight.scale}
				emit={flight.phase === 'flying'}
				headShown={flight.phase === 'flying' &&
					!flight.symbol &&
					(!flight.headStyle || flight.headStyle.kind === 'glow')}
				headTint={hexTint(flight.headStyle?.tint)}
				headScale={(flight.headStyle?.scale ?? 1) * flight.size * flight.pose.scale}
				trailDoc={trailDoc(flight)}
				trailRotation={trailRotation(flight)}
			/>
		{/if}
		{#if flight.phase === 'flying' && art}
			<Container
				x={flight.head.x}
				y={flight.head.y}
				rotation={flight.pose.rotation}
				scale={poseScale(flight, flight.scale * (flight.headStyle?.scale ?? 1) * flight.size)}
			>
				<Container rotation={flight.pose.artRotation}>
					<SymbolLayer layer={art} x={0} y={0} tint={hexTint(flight.headStyle?.tint)} />
				</Container>
			</Container>
		{/if}
		{#if flight.phase === 'flying' && flight.symbol}
			{@const symbolSize = flight.scale * (flight.symbolScale ?? 1) * flight.size}
			{@const tokenLabel = coinLabelFor(flight.symbol)}
			<Container
				x={flight.head.x}
				y={flight.head.y}
				rotation={flight.pose.rotation}
				scale={poseScale(flight, symbolSize)}
			>
				<Container rotation={flight.pose.artRotation}>
					<Symbol state={flight.symbolState ?? 'flyToMeter'} rawSymbol={flight.symbol} inFlight />
				</Container>
			</Container>
			{#if tokenLabel}
				<Container x={flight.head.x} y={flight.head.y} scale={symbolSize * flight.pose.scale}>
					<CoinLabel text={tokenLabel} look={coinLabelLookFor(flight.symbol)} />
				</Container>
			{/if}
		{/if}
		{#if flight.phase === 'flying' && flight.label && labelStamp}
			<Container
				x={flight.head.x}
				y={flight.head.y}
				scale={flight.scale * flight.size * flight.pose.scale}
			>
				<BoardStampView
					component={labelStamp}
					id={`flightLabel-${flight.id}`}
					params={{ label: flight.label }}
				/>
			</Container>
		{/if}
		{#if flight.phase === 'trailing' && flight.arrivalEffectId && !flight.arrivalDone}
			<Container x={flight.curve.p3.x} y={flight.curve.p3.y} scale={flight.scale}>
				<SymbolLayer
					layer={{ kind: 'fx', effectId: flight.arrivalEffectId }}
					x={0}
					y={0}
					once
					oncomplete={() => arrivalPlayed(flight.id)}
				/>
			</Container>
		{/if}
	</Container>
{/each}
{#each stateFlights.list as flight (flight.id)}
	{#if flight.phase === 'flying' && flight.amount}
		<Container
			x={flight.head.x}
			y={flight.head.y}
			scale={flight.scale * flight.size * flight.pose.scale}
		>
			<CoinLabel text={flight.amount.text} look={flightAmountLook(flight.amount.symbol)} />
		</Container>
	{/if}
{/each}
