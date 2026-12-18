import { CONFIRM_DIALOG_COMPONENT_ID, CONFIRM_DIALOG_NODE_ID } from './confirmScene';
import type { ComponentDef, ComponentInstanceNode, LayoutNode, Scene } from './types';

/** The two signals a component declares to stand in for the built-in confirm dialog. */
const CONFIRM_SIGNAL = 'confirm';
const CANCEL_SIGNAL = 'cancel';

function declaresConfirmAndCancel(def: ComponentDef | undefined): boolean {
	const keys = new Set((def?.signals ?? []).map((signal) => signal.key));
	return keys.has(CONFIRM_SIGNAL) && keys.has(CANCEL_SIGNAL);
}

/**
 * Which component in a confirm scene receives the `<ConfirmDialog>` mount's Yes/No actions and
 * text (the instance-binding context). Only the scene's TOP-LEVEL `componentInstance` nodes count:
 *
 *  1. one carrying the built-in's exact id (`confirmDialog`) ⇒ that id (the long-standing path);
 *  2. else the first whose def (looked up through `lookupDef`, the component registry at runtime)
 *     declares both a `confirm` and a `cancel` signal ⇒ its componentId — a Scene Editor copy of the
 *     built-in (a fresh id that keeps those signals) or a project-made dialog;
 *  3. else `undefined` ⇒ nothing extra is bound.
 *
 * Pure (no Svelte, no registry import) so an offline fixture can pin it.
 */
export function confirmBindingTarget(
	scene: Scene | undefined,
	lookupDef: (componentId: string) => ComponentDef | undefined,
): string | undefined {
	const instances = (scene?.nodes ?? []).filter(
		(node: LayoutNode): node is ComponentInstanceNode => node.kind === 'componentInstance',
	);
	if (instances.some((node) => node.componentId === CONFIRM_DIALOG_COMPONENT_ID)) {
		return CONFIRM_DIALOG_COMPONENT_ID;
	}
	for (const node of instances) {
		if (declaresConfirmAndCancel(lookupDef(node.componentId))) return node.componentId;
	}
	return undefined;
}

/**
 * The NODE that stands in for the seeded `confirm-dialog` node when a confirm scene no longer holds
 * one — the dialog was replaced by a Scene Editor copy or a project-made dialog, which gets a fresh
 * node id. Under Flow the buy confirm is wired by that node id (the `confirm-dialog.onConfirm` /
 * `.onCancel` pins, and the `registerInstanceValues` text feed), so the game and the Flow editor
 * address this node as `confirm-dialog`. The node is the one {@link confirmBindingTarget} picks.
 *
 * `undefined` when the scene still holds a `confirm-dialog` node (nothing stands in), or holds no
 * dialog that declares both signals.
 */
export function confirmStandInNodeId(
	scene: Scene | undefined,
	lookupDef: (componentId: string) => ComponentDef | undefined,
): string | undefined {
	const nodes = scene?.nodes ?? [];
	if (nodes.some((node) => node.id === CONFIRM_DIALOG_NODE_ID)) return undefined;
	const target = confirmBindingTarget(scene, lookupDef);
	if (target === undefined) return undefined;
	return nodes.find(
		(node): node is ComponentInstanceNode =>
			node.kind === 'componentInstance' && node.componentId === target,
	)?.id;
}
