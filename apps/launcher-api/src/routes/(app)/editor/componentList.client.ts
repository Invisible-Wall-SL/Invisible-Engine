/**
 * Shared category metadata + grouping for the component lists rendered by the
 * editor-family tools (the Scene Editor's component picker and the Component
 * Editor's home Library). One source of truth for the category order so the two
 * lists can't drift.
 */
import type { ComponentCategory, ComponentDef } from 'engine-layout';

export const CATEGORIES: { id: ComponentCategory; label: string }[] = [
	{ id: 'ui', label: 'UI' },
	{ id: 'overlay', label: 'Overlay' },
	{ id: 'scenery', label: 'Scenery' },
];

export interface ComponentGroup {
	id: ComponentCategory;
	label: string;
	items: ComponentDef[];
}

/** Components grouped by category, in `CATEGORIES` order, skipping empty groups. */
export function groupComponents(components: ComponentDef[]): ComponentGroup[] {
	return CATEGORIES.map((c) => ({
		...c,
		items: components.filter((d) => d.category === c.id),
	})).filter((g) => g.items.length > 0);
}

export type ComponentSort = 'name' | 'library';

export interface ComponentFind {
	/** Free text: every word must be in the component's name or id. */
	query: string;
	category: ComponentCategory | 'all';
	scope: ComponentDef['scope'] | 'all';
	/** `name` = A to Z; `library` = the order the library lists them in. */
	sort: ComponentSort;
}

export const FIND_ALL: Omit<ComponentFind, 'sort'> = { query: '', category: 'all', scope: 'all' };

/** Lower-cased with accents and separators dropped, so "free spin" finds "Free-Spin Counter". */
function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** The components a find leaves, in its sort order. Never mutates `components`. */
export function findComponents(components: ComponentDef[], find: ComponentFind): ComponentDef[] {
	const words = fold(find.query).split(' ').filter(Boolean);
	const kept = components.filter((def) => {
		if (find.category !== 'all' && def.category !== find.category) return false;
		if (find.scope !== 'all' && def.scope !== find.scope) return false;
		if (words.length === 0) return true;
		const hay = `${fold(def.name)} ${fold(def.id)} ${def.id.toLowerCase()}`;
		const joined = hay.replaceAll(' ', '');
		return words.every((w) => hay.includes(w) || joined.includes(w));
	});
	return find.sort === 'name'
		? kept.sort((a, b) => byName.compare(a.name, b.name) || byName.compare(a.id, b.id))
		: kept;
}

/** True when a find narrows the list (the sort alone does not). */
export function isFinding(find: ComponentFind): boolean {
	return find.query.trim() !== '' || find.category !== 'all' || find.scope !== 'all';
}
