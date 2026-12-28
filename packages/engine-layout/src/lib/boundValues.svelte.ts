import { untrack } from 'svelte';
import type { EffectParam } from 'engine-fx';

import { getComponentInputs } from './componentInputsContext';
import { drivableFxParam } from './fxNodeParams';
import { getComponentValueSource } from './registerComponentValues';
import type { ValueBinding } from './types';
import {
	bindingInput,
	evaluateBinding,
	isSwitchBinding,
	resolveBindingInputs,
	smoothedValue,
	type BindingInputRef,
} from './valueBindings';

/** A node's live value-binding outputs, one per binding (`undefined` = no value yet). */
export type BoundValues = { readonly outputs: readonly (number | undefined)[] };

const NONE: BoundValues = { outputs: [] };

/**
 * The live outputs of a node's value bindings (Phase 12b) — the reactive half of `valueBindings.ts`,
 * for `<LayoutNodeView>`. Call during component init. Each binding's inputs resolve against the
 * owning instance's params (`params`, read reactively): an `input` one reads the instance's state
 * machine input, a `param` input reads the param, a `source`
 * input subscribes the engine value source, and the two engine subscriptions per name are shared.
 * A source the game never registered leaves its binding without a value — the node renders as
 * authored. A binding with `smooth` glides to each new output over that many seconds on a frame
 * clock; everything else snaps. No bindings ⇒ one shared empty result, no effect, no subscription.
 * `fxParams` is a placed effect's declared parameters, which an `fxParam` binding maps onto (its
 * range, and a bool one switching like `visible`); absent on every other node.
 */
export function createBoundValues(
	bindings: readonly ValueBinding[] | undefined,
	params: () => Record<string, unknown>,
	frameCount: () => number | undefined,
	fxParams?: readonly EffectParam[],
	restart?: () => unknown,
): BoundValues {
	if (!bindings?.length) return NONE;
	const fxShapes = fxParams
		? bindings.map((binding) =>
				binding.target === 'fxParam' ? drivableFxParam(fxParams, binding.fxParam) : undefined,
			)
		: undefined;

	const inputs = $derived(bindings.map((binding) => resolveBindingInputs(binding, params())));
	// The engine sources to subscribe, as one string so a re-resolve that names the same sources
	// (a param getter re-running) does not tear the subscriptions down.
	const sourceKey = $derived(
		inputs
			.flatMap((input) =>
				input
					? [input.value, input.of].flatMap((ref) => (ref && 'source' in ref ? [ref.source] : []))
					: [],
			)
			.filter((name, i, names) => names.indexOf(name) === i)
			.join('\n'),
	);
	const sourceValues = $state<Record<string, unknown>>({});
	$effect(() => {
		const names = sourceKey ? sourceKey.split('\n') : [];
		// Untracked: a source emits synchronously on subscribe, and that write must not become a
		// dependency of this effect (the `ComponentInstance` signal-subscribe discipline).
		return untrack(() => {
			const unsubs = names.flatMap((name) => {
				const source = getComponentValueSource(name);
				return source ? [source.subscribe((value) => (sourceValues[name] = value))] : [];
			});
			return () => {
				for (const unsub of unsubs) unsub();
			};
		});
	});

	const machineInputs = bindings.some((binding) => binding.input)
		? getComponentInputs()
		: undefined;
	const read = (ref: BindingInputRef, current: Record<string, unknown>): unknown => {
		if ('input' in ref) return machineInputs?.(ref.input);
		return 'param' in ref ? current[ref.param] : sourceValues[ref.source];
	};
	const targets = $derived(
		inputs.map((input, i) => {
			if (!input) return undefined;
			const current = params();
			const value = bindingInput(
				read(input.value, current),
				input.of ? read(input.of, current) : undefined,
				!!input.of,
			);
			return value === undefined
				? undefined
				: evaluateBinding(bindings[i], value, frameCount(), fxShapes?.[i]);
		}),
	);

	const smooths = bindings.map((binding, i) =>
		!isSwitchBinding(binding, fxShapes?.[i]) && binding.smooth && binding.smooth > 0
			? binding.smooth
			: 0,
	);
	if (!smooths.some((s) => s > 0)) {
		return {
			get outputs() {
				return targets;
			},
		};
	}

	// Smoothed outputs: the first value snaps (a pot that mounts half full shows half full), each
	// later change glides from where the output IS to the new target.
	const shown = $state<(number | undefined)[]>([]);
	const glides: ({ from: number; to: number; start: number } | undefined)[] = [];
	let raf = 0;
	const tick = (now: number): void => {
		raf = 0;
		let moving = false;
		glides.forEach((glide, i) => {
			if (!glide) return;
			const elapsed = (now - glide.start) / 1000;
			shown[i] = smoothedValue(glide.from, glide.to, elapsed, smooths[i]);
			if (elapsed >= smooths[i]) glides[i] = undefined;
			else moving = true;
		});
		if (moving) raf = requestAnimationFrame(tick);
	};
	$effect(() => {
		const next = targets;
		untrack(() => {
			next.forEach((target, i) => {
				const current = shown[i];
				if (!smooths[i] || target === undefined || current === undefined) {
					glides[i] = undefined;
					shown[i] = target;
					return;
				}
				if (target === (glides[i]?.to ?? current)) return;
				glides[i] = { from: current, to: target, start: performance.now() };
			});
			if (!raf && glides.some(Boolean)) raf = requestAnimationFrame(tick);
		});
	});
	$effect(() => () => {
		if (raf) cancelAnimationFrame(raf);
		raf = 0;
	});
	// A restart of the screen in place (`setContextRestart`): every output snaps to its value, as a
	// fresh mount's first does.
	if (restart) {
		let restartKey = untrack(restart);
		$effect.pre(() => {
			const key = restart();
			if (key === restartKey) return;
			restartKey = key;
			untrack(() => {
				targets.forEach((target, i) => {
					glides[i] = undefined;
					shown[i] = target;
				});
			});
		});
	}

	return {
		get outputs() {
			return shown;
		},
	};
}
