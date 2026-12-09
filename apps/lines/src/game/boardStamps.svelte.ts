import type { BoardStampKind } from 'engine-layout';
import { getContext, setContext, untrack } from 'svelte';

/**
 * The components the stamp components hand over (Line Multiples, Inactive Cells, Flight Labels —
 * `BoardStamp`), one list for every kind. Each mounted part holds its own entry, by id; the most
 * recently published one of a kind is drawn, and unmounting one hands its kind back to the one
 * before it. None of a kind ⇒ the coded piece. The Locked Row's claim model.
 */
let stamps = $state.raw<{ id: number; kind: BoardStampKind; component: string | undefined }[]>([]);
let nextStampId = 1;

/** The component every spot of `kind` draws as, or `undefined` for the coded piece (reactive). */
export const boardStamp = (kind: BoardStampKind): string | undefined =>
	stamps.findLast((entry) => entry.kind === kind)?.component;

/** Start publishing a component for `kind`; returns its setter and its release. */
export const claimBoardStamp = (kind: BoardStampKind) => {
	const id = nextStampId++;
	return {
		// `untrack`: the part calls these from its effects, which must not come to depend on the list
		// they write.
		set: (component: string | undefined) => {
			const others = untrack(() => stamps.filter((entry) => entry.id !== id));
			stamps = [...others, { id, kind, component }];
		},
		release: () => {
			stamps = untrack(() => stamps.filter((entry) => entry.id !== id));
		},
	};
};

const INSIDE_STAMP = Symbol('insideBoardStamp');

/** Marks a drawn stamp for everything mounted in it: a stamp component nested there must publish
 *  nothing, or it would replace the one that drew it. */
export const markInsideBoardStamp = () => setContext(INSIDE_STAMP, true);
export const insideBoardStamp = (): boolean => getContext(INSIDE_STAMP) === true;
