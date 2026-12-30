/**
 * The component lists' sort order, shared by every list in the editor and kept across
 * reloads. Editor view state only: never written to a doc. Default = A to Z.
 */
import type { ComponentSort } from './componentList.client';

const KEY = 'iw-editor-component-sort';

function load(): ComponentSort {
	if (typeof localStorage === 'undefined') return 'name';
	try {
		return localStorage.getItem(KEY) === 'library' ? 'library' : 'name';
	} catch {
		return 'name';
	}
}

let sort = $state<ComponentSort>(load());

export const componentSort = {
	get value(): ComponentSort {
		return sort;
	},
	set(next: ComponentSort): void {
		sort = next;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(KEY, next);
		} catch {
			/* quota / disabled — ignore */
		}
	},
};
