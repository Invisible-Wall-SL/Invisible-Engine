import { getContext, setContext } from 'svelte';

/**
 * The live inputs of the owning component instance's state machine, read by a value binding's
 * `input`. The getter is reactive; an instance without a state machine answers `undefined`, so an
 * outer instance's input never reaches a nested one's nodes.
 */
const NS = '@@engine_layout_component_inputs';

export type ComponentInputs = (id: string) => number | boolean | undefined;

export function setComponentInputs(read: ComponentInputs): void {
	setContext(NS, read);
}

export function getComponentInputs(): ComponentInputs | undefined {
	return getContext(NS);
}
