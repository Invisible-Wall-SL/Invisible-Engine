<script lang="ts">
	import { CanvasSizeRectangle } from 'components-layout';
	import { getFlowComplete } from 'engine-layout';
	import { getContextApp } from 'pixi-svelte';

	import { fireTapToStartOnce } from '../game/flowV2InterpreterHolder';
	import { releaseWinDismissHold } from '../game/winState.svelte';
	import { PressToContinue } from 'engine-game';

	// The coded press surface behind the engine-layout `tapToContinue` toggle (the
	// `implement` half of the SHARED overlay capability — engine-layout declares the
	// toggle + this `bind` slot, the game owns the wiring; registered via
	// `registerBoundComponents({ TapToContinue })`). `<ComponentInstance>` mounts this
	// over an overlay instance whose `tapToContinue` param is on, passing the authored
	// `tapSignal` AND the per-instance dim/prompt style (`dimColor`/`dimAlpha`/
	// `hidePrompt`). A tap anywhere (full-screen) or the Space key completes the current screen
	// (`registerFlowComplete` in `Game.svelte`); its `emitSignal` for an authored `tapSignal` is a
	// no-op there, as no flow listens for one.
	//
	// The dim + prompt are a full-screen `CanvasSizeRectangle` behind the hit area +
	// `PressToContinue` (which owns the `OnPressFullScreen` + Space hotkey + the prompt
	// graphic). PARITY: `dimAlpha` defaults to 0 ⇒ a fully transparent backdrop ⇒ an
	// instance with no dim params renders byte-identically to today's transparent tap.
	type Props = {
		signal?: string;
		// The screen this tap is placed on: it is the one the tap completes, whatever is up above it.
		sceneId?: string;
		dimColor?: number;
		dimAlpha?: number;
		hidePrompt?: boolean;
	};
	const props: Props = $props();
	const { stateApp } = getContextApp();

	const onTap = (): void => {
		// The boot cover lifts while the game still loads, to show its loading bar: a tap on the
		// loading screen then must not skip it, and the prompt waits for the load too.
		if (!stateApp.loaded) return;
		// The FIRST tap-to-continue tap after `load` IS the player's "tap to start" — fire the Game
		// Signals `onTapToStart` pin once (a no-op with no v2 flow / later gates; see the holder). Fired
		// here, at the genuine TAP, so it runs even when the loading screen is a plain (non-held) container.
		fireTapToStartOnce();
		// A tap here is ALSO a dismiss for a win gate holding the total on screen for one
		// (`winState.awaitingDismiss`). Both surfaces register a continue press and `<ContinuePressMask>`
		// runs only the top one, so without this the loser's intent is simply dropped — and it is the
		// gate's hold that BLOCKS THE ROUND. A no-op when no hold is armed. See `releaseWinDismissHold`.
		releaseWinDismissHold();
		// Route through the GAME-REGISTERED flow-complete hook (`getFlowComplete`): under a v2 flow it
		// dispatches `complete:<screen>`, otherwise the boot screens swap loading for the base game.
		const flow = getFlowComplete();
		void flow?.completeActiveScreen(props.sceneId);
		const signal = props.signal?.trim();
		if (signal) flow?.emitSignal(signal);
	};
</script>

<CanvasSizeRectangle
	backgroundColor={props.dimColor ?? 0x000000}
	backgroundAlpha={props.dimAlpha ?? 0}
/>
<PressToContinue onpress={onTap} hidePrompt={props.hidePrompt || !stateApp.loaded} />
