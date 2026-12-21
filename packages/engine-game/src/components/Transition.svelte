<script lang="ts" module>
	export type EmitterEventTransition = { type: 'transition' };
</script>

<script lang="ts">
	import { getContextApp } from 'pixi-svelte';
	import { waitForResolve } from 'utils-shared/wait';
	import { guardPresentationWait, presentationGuardMs } from 'utils-shared/frameWait';

	import TransitionAnimation from './TransitionAnimation.svelte';
	import { isCodedOverlayRetired } from '../game/codedOverlays';
	import { getGameContext } from '../game/context';

	// `boundToInstance` = mounted as the bound child of the `transition` componentInstance
	// (§17): render the wipe at LOCAL origin so the instance node's transform places it.
	// Absent (a direct `bind:Transition` scene anchor) ⇒ self-centre on the canvas,
	// byte-identical to before the migration. Encoded on the def, so no per-game flag.
	const { boundToInstance = false }: { boundToInstance?: boolean } = $props();

	const context = getGameContext();
	const { stateApp } = getContextApp();

	// Retired for this boot (the `transition` cue plays a screen transition instead): no
	// subscription, so the awaited `transition` is held by the screen transition alone and this part
	// draws nothing. Read once at mount: the game retires the part before the doc's instances mount.
	const retired = isCodedOverlayRetired('transition');

	let transitioning = $state(false);
	let oncomplete = $state(() => {});

	/**
	 * RUNAWAY GUARD on the wipe. The awaited `transition` is released by the rig's `complete`, which
	 * never comes when the `transition` skeleton is not loaded or has no `animation` clip, and
	 * inside an unskippable presentation no slam ends the wait either.
	 *
	 * Sized off the clip itself, read from the loaded skeleton, and measured in presented time
	 * (`utils-shared/frameWait`): a rig advances on frames, so the guard stands still in a hidden
	 * tab as the clip does. While the clip cannot be measured nothing can be playing, so the wait
	 * gets {@link UNLOADED_GUARD_MS} of drawn frames; if the skeleton arrives in that time, the
	 * clip's own guard starts from there.
	 */
	const UNLOADED_GUARD_MS = 2_000;
	const clipMs = (): number | undefined => {
		const data: unknown = stateApp.loadedAssets?.transition;
		if (typeof data !== 'object' || data === null) return undefined;
		const { findAnimation } = data as {
			findAnimation?: (name: string) => { duration: number } | null;
		};
		if (typeof findAnimation !== 'function') return undefined;
		const clip = findAnimation.call(data, 'animation');
		return clip ? clip.duration * 1000 : undefined;
	};

	if (!retired) {
		context.eventEmitter.subscribeOnMount({
			transition: async () => {
				transitioning = true;
				let release = () => {};
				const played = waitForResolve((resolve) => {
					release = resolve;
					oncomplete = resolve;
				});
				let measuredAt: number | undefined;
				const guard = guardPresentationWait(
					(elapsedMs) => {
						const ms = clipMs();
						if (ms === undefined) return measuredAt === undefined ? UNLOADED_GUARD_MS : 0;
						measuredAt ??= elapsedMs;
						return measuredAt + presentationGuardMs(ms);
					},
					() => {
						console.warn(
							'[Transition] the transition did not report complete within its guard — ' +
								'continuing anyway. Check that the `transition` rig is loaded and has an ' +
								'`animation` clip.',
						);
						transitioning = false;
						release();
					},
				);
				await played;
				guard.settled();
			},
		});
	}
</script>

{#if transitioning}
	<TransitionAnimation
		x={boundToInstance ? 0 : undefined}
		y={boundToInstance ? 0 : undefined}
		oncomplete={() => {
			oncomplete();
			transitioning = false;
		}}
	/>
{/if}
