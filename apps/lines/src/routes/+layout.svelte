<script lang="ts">
	import { type Snippet } from 'svelte';
	import { GlobalStyle } from 'components-ui-html';
	import { stateModal } from 'state-shared';
	import { Authenticate, BootSplashSequence, LoadI18n } from 'components-shared';
	import Game from '../components/Game.svelte';
	import { setContext } from '../game/context';
	import { bootSplashAssetBase } from '../editor-scenes';
	import { gameMechanic } from '../game/mechanic';
	import { stateApp } from '../game/stateApp';

	import { getMessagesMap } from '../i18n/messagesMap';

	type Props = { children: Snippet };

	const props: Props = $props();

	setContext();

	// The loading bar's time on screen counts from when the engine mark leaves. Not under the
	// screenshot harness, where the marks play after the load.
	stateApp.bootCovered = !globalThis.__IE_DETERMINISM__;
</script>

<GlobalStyle>
	<Authenticate freePlay={!gameMechanic().rgsSession} mockOnly={gameMechanic().interactiveRound}>
		<LoadI18n messagesMap={getMessagesMap()}>
			<Game />
		</LoadI18n>
	</Authenticate>
</GlobalStyle>

<BootSplashSequence
	assetBase={bootSplashAssetBase()}
	engineReady={stateApp.loadingBarShown ||
		stateApp.loadingHeld ||
		stateApp.loaded ||
		stateModal.modal?.name === 'error'}
	onengineend={() => (stateApp.bootCovered = false)}
	gameReady={stateApp.loaded}
/>

{@render props.children()}
