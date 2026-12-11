/**
 * The handle a mounted `<ComponentInstance>` registers for Flow (`flowInstances.ts`), built here
 * so it is Svelte-free: the coercion a Flow set goes through is gated in Node, and the instance's
 * text inputs and change listeners are plain collections (nothing renders them). The instance
 * supplies the live pieces — its runner, its `fireTrigger`, its visibility — as closures read at
 * call time.
 */
import type { FlowInstanceHandle, InstanceSetOutcome } from './flowInstances';
import type { ComponentStateMachineRunner } from './stateMachine';
import type { ComponentInput, ComponentInputKind } from './types';

export interface FlowInstanceHost {
	instanceId: string;
	componentId: string;
	sceneId?: string;
	/** The def's inputs (`componentInputs`), kinds and text defaults. */
	inputs: readonly ComponentInput[];
	shown(): boolean;
	/** Fire a trigger input exactly as a heard signal is (the instance's own `fireTrigger`). */
	fireTrigger(id: string): void;
	/** The state-machine runner, when the def has a machine. */
	runner():
		Pick<ComponentStateMachineRunner, 'setInput' | 'input' | 'values' | 'stateOf'> | undefined;
	/** The text inputs the instance this one replaces had set (`componentKeep.ts`). */
	keptTexts?: ReadonlyMap<string, string>;
}

const DECIMAL = /^-?(\d+\.?\d*|\.\d+)$/;

/**
 * A Flow value read as an input's kind, the way the runner's own `setInput` reads one: a bool from
 * a boolean or `0` / `1`, a number from a finite number or a decimal string (a `float` pin fed by a
 * string compute; `'1e3'` and `'0x10'` are not), a text key from a string. `undefined` ⇒ not of that
 * kind (the set is dropped).
 */
export const coerceInstanceInput = (
	kind: ComponentInputKind | undefined,
	value: unknown,
): boolean | number | string | undefined => {
	switch (kind) {
		case 'bool':
			if (typeof value === 'boolean') return value;
			return value === 0 || value === 1 ? value === 1 : undefined;
		case 'number': {
			const n = typeof value === 'string' && DECIMAL.test(value.trim()) ? Number(value) : value;
			return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
		}
		case 'text':
			return typeof value === 'string' ? value : undefined;
		default:
			return undefined;
	}
};

/** The handle plus the `notify` the instance calls when its machine starts or changes state, or
 *  it is shown or hidden, the `restart` that puts its text inputs back at their defaults when it
 *  restarts in place, and the `texts` it hands over when a remount replaces it. */
export function createFlowInstanceHandle(host: FlowInstanceHost): {
	handle: FlowInstanceHandle;
	notify(): void;
	restart(): void;
	texts(): ReadonlyMap<string, string>;
} {
	const kinds = new Map(host.inputs.map((input) => [input.id, input.kind]));
	const textInputs = new Map<string, string>();
	const listeners = new Set<() => void>();
	const seedTextInputs = (): void => {
		textInputs.clear();
		for (const input of host.inputs) {
			if (input.kind === 'text' && typeof input.default === 'string')
				textInputs.set(input.id, input.default);
		}
	};
	seedTextInputs();
	for (const [id, text] of host.keptTexts ?? []) textInputs.set(id, text);
	const handle: FlowInstanceHandle = {
		instanceId: host.instanceId,
		componentId: host.componentId,
		sceneId: host.sceneId,
		shown: () => host.shown(),
		fire: (trigger) => {
			if (kinds.get(trigger) === 'trigger') host.fireTrigger(trigger);
		},
		setInput: (input, value): InstanceSetOutcome => {
			const kind = kinds.get(input);
			if (kind === undefined || kind === 'trigger') return 'no-input';
			const coerced = coerceInstanceInput(kind, value);
			if (coerced === undefined) return 'wrong-kind';
			if (kind === 'text') {
				textInputs.set(input, coerced as string);
				return 'set';
			}
			// A bool / number lives on the state machine: without one there is nothing to set.
			const runner = host.runner();
			if (!runner) return 'no-machine';
			runner.setInput(input, coerced as boolean | number);
			return 'set';
		},
		input: (input) =>
			kinds.get(input) === 'text' ? textInputs.get(input) : host.runner()?.input(input),
		values: () => host.runner()?.values() ?? {},
		stateOf: (layer) => host.runner()?.stateOf(layer),
		onChange: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	return {
		handle,
		notify: () => {
			for (const listener of [...listeners]) listener();
		},
		restart: seedTextInputs,
		texts: () => new Map(textInputs),
	};
}
