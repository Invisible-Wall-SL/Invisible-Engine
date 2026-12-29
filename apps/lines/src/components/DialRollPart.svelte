<script lang="ts">
	import { DIAL_ROLL_DEFAULTS } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';

	import {
		DIAL_ROLL_KINDS,
		claimDialRollLook,
		isDialRollKind,
		type DialRollLook,
	} from '../game/dialRoll.svelte';

	/**
	 * The `dialRoll` component's coded part. It draws nothing where it is placed: it hands its look —
	 * font, colours, the miss stop's text, where the strip sits on a dial, how fast it rolls — to the
	 * Enhancement Dials of its `dials` (`dialRollLook`), each of which draws its own rolling face
	 * (`DialRollFace`). Unmounted ⇒ no dial rolls, and a hit or a miss plays as it did before.
	 */
	const props: Record<string, unknown> = $props();
	const instanceParams = getComponentParams();
	type Key = keyof typeof DIAL_ROLL_DEFAULTS;
	const param = (key: Key): unknown => instanceParams[key] ?? props[key];

	const HEX = /^#[0-9a-f]{6}$/i;
	const color = (key: Key): number => {
		const value = param(key);
		return parseInt(
			(typeof value === 'string' && HEX.test(value)
				? value
				: String(DIAL_ROLL_DEFAULTS[key])
			).slice(1),
			16,
		);
	};
	const number = (key: Key, min: number, max: number): number => {
		const value = param(key);
		const n =
			typeof value === 'number' && Number.isFinite(value) ? value : Number(DIAL_ROLL_DEFAULTS[key]);
		return Math.min(max, Math.max(min, n));
	};
	const text = (key: Key): string => {
		const value = param(key);
		return typeof value === 'string' ? value : String(DIAL_ROLL_DEFAULTS[key]);
	};

	const claim = claimDialRollLook();

	$effect(() => {
		const dials = text('dials');
		const look: DialRollLook = {
			kinds: isDialRollKind(dials) ? [dials] : DIAL_ROLL_KINDS,
			fontFamily: text('fontFamily') || DIAL_ROLL_DEFAULTS.fontFamily,
			fontSize: number('fontSize', 6, 120),
			fill: color('fill'),
			missFill: color('missFill'),
			missText: text('missText'),
			stroke: color('stroke'),
			strokeWidth: number('strokeWidth', 0, 16),
			offsetX: number('offsetX', -400, 400),
			offsetY: number('offsetY', -400, 400),
			width: number('width', 8, 800),
			speed: number('speed', 2, 40),
			plate: color('plate'),
			plateAlpha: number('plateAlpha', 0, 1),
		};
		claim.set(look);
	});
	$effect(() => claim.release);
</script>
