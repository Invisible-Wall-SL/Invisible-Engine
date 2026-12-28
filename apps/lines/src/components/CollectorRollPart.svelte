<script lang="ts">
	import { COLLECTOR_ROLL_DEFAULTS } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';

	import { claimCollectorRollLook, type CollectorRollLook } from '../game/collectorRoll.svelte';

	/**
	 * The `collectorRoll` component's coded part. It draws nothing where it is placed: it hands its
	 * look — font, colours, where the reel sits over a collector, how fast it spins — to the respin
	 * board (`collectorRollLook`), which draws one reel per rolling collector at that collector's seat
	 * (`CollectorRollStrip`). Unmounted ⇒ no reel is drawn; the roll's beats keep their timing.
	 */
	const props: Record<string, unknown> = $props();
	const instanceParams = getComponentParams();
	const param = (key: keyof CollectorRollLook): unknown => instanceParams[key] ?? props[key];

	const HEX = /^#[0-9a-f]{6}$/i;
	const color = (key: keyof CollectorRollLook): number => {
		const value = param(key);
		return typeof value === 'string' && HEX.test(value)
			? parseInt(value.slice(1), 16)
			: parseInt(String(COLLECTOR_ROLL_DEFAULTS[key]).slice(1), 16);
	};
	const number = (key: keyof CollectorRollLook, min: number, max: number): number => {
		const value = param(key);
		const n =
			typeof value === 'number' && Number.isFinite(value)
				? value
				: Number(COLLECTOR_ROLL_DEFAULTS[key]);
		return Math.min(max, Math.max(min, n));
	};

	const claim = claimCollectorRollLook();

	$effect(() => {
		const fontFamily = param('fontFamily');
		claim.set({
			fontFamily:
				typeof fontFamily === 'string' && fontFamily
					? fontFamily
					: COLLECTOR_ROLL_DEFAULTS.fontFamily,
			fontSize: number('fontSize', 6, 120),
			fill: color('fill'),
			addFill: color('addFill'),
			multiplyFill: color('multiplyFill'),
			stroke: color('stroke'),
			strokeWidth: number('strokeWidth', 0, 16),
			offsetX: number('offsetX', -2, 2),
			offsetY: number('offsetY', -2, 2),
			speed: number('speed', 2, 40),
			plate: color('plate'),
			plateAlpha: number('plateAlpha', 0, 1),
		});
	});
	$effect(() => claim.release);
</script>
