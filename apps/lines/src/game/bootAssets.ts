import { getComponent, getComponentDefaults, type ComponentDef, type Scene } from 'engine-layout';

import { stockKeysNamedBy } from './stockAssets';
import { PART_NEEDS } from './stockAssetRules';

type AssetEntry = { family?: unknown; namespace?: unknown };
type DefLookup = (componentId: string) => ComponentDef | undefined;
type DefaultsLookup = (componentId: string) => Record<string, unknown> | undefined;

/**
 * The asset keys the screens shown at boot draw with: the loader fetches these first, so the
 * game's own loading screen (and its bar) is up while the rest of the game loads under it.
 *
 * A generous read, not an exact one: every string in the screens, in the component defs they
 * place (their param defaults and the project's own included) and in the stock names their coded parts fall back to is
 * matched against the registered keys, as a key, an editor-art `<key>::<region>` frame, a font's
 * family or a stock name. An exported sheet registers under its deployed file, so it is found by its
 * `namespace` (`<manifest>::`), the manifest being what the screens name. A key read too many loads early; one missed draws empty until the rest
 * of the game has loaded.
 */
export function bootAssetKeys(
	scenes: readonly Scene[],
	assets: Readonly<Record<string, AssetEntry | undefined>>,
	lookupDef: DefLookup = getComponent,
	lookupDefaults: DefaultsLookup = getComponentDefaults,
): string[] {
	const strings = new Set<string>();
	const seen = new Set<unknown>();
	const walk = (value: unknown): void => {
		if (typeof value === 'string') {
			strings.add(value);
			return;
		}
		if (value === null || typeof value !== 'object' || seen.has(value)) return;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const item of value) walk(item);
			return;
		}
		const record = value as Record<string, unknown>;
		if (typeof record.componentId === 'string') {
			walk(lookupDef(record.componentId));
			walk(lookupDefaults(record.componentId));
		}
		const bind = record.bind as { component?: unknown } | undefined;
		if (bind && typeof bind.component === 'string') {
			for (const name of PART_NEEDS[bind.component]?.({}, {}) ?? []) strings.add(name);
		}
		for (const child of Object.values(record)) walk(child);
	};
	for (const scene of scenes) walk(scene);

	const namespaces = new Set<string>();
	for (const value of strings) {
		const scope = value.lastIndexOf('::');
		namespaces.add(scope > 0 ? value.slice(0, scope + 2) : `${value}::`);
	}

	const keys = new Set<string>();
	const registered = Object.keys(assets);
	for (const key of registered) {
		const { family, namespace } = assets[key] ?? {};
		if (
			strings.has(key) ||
			(typeof family === 'string' && strings.has(family)) ||
			(typeof namespace === 'string' && namespaces.has(namespace))
		) {
			keys.add(key);
		}
	}
	for (const value of strings) {
		const scope = value.lastIndexOf('::');
		if (scope > 0 && Object.hasOwn(assets, value.slice(0, scope))) keys.add(value.slice(0, scope));
		for (const key of stockKeysNamedBy(value)) if (Object.hasOwn(assets, key)) keys.add(key);
	}
	return [...keys];
}
