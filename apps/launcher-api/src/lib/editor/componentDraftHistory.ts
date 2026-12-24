/**
 * Undo / redo for the Component Editor's open draft, and restoring a saved version onto it.
 *
 * A step is the draft as JSON text with the fields a SAVE or a RENAME owns (`name`, `version`,
 * `scope`) blanked in place, so a save in the middle of a session is not a step, and stepping back
 * across it never brings an older version number or name with it: {@link withManagedFields} puts
 * the live ones back. Blanking in place keeps the key order, so a draft undone back to what was
 * saved reads as unchanged.
 */
import type { ComponentDef } from 'engine-layout';
import { UndoHistory } from '../undoHistory';

const MANAGED = ['name', 'version', 'scope'] as const;

/** Edits closer together than this are one step: a drag, a burst of typing. */
export const DRAFT_COALESCE_MS = 350;
export const DRAFT_HISTORY_LIMIT = 100;

/** The draft's undoable content as text. `def` must be a plain object, not a reactive proxy. */
export function editJsonOf(def: ComponentDef): string {
	const blank: Record<string, unknown> = { ...def };
	for (const key of MANAGED) if (key in blank) blank[key] = null;
	return JSON.stringify(blank);
}

/** `content` (a step, or a saved version) carrying the name, version and scope of `live`. */
export function withManagedFields(content: ComponentDef, live: ComponentDef): ComponentDef {
	const out: Record<string, unknown> = { ...content };
	const from: Record<string, unknown> = { ...live };
	for (const key of MANAGED) {
		if (key in from) out[key] = from[key];
		else delete out[key];
	}
	return out as unknown as ComponentDef;
}

export class ComponentDraftHistory {
	readonly #history: UndoHistory;

	constructor(now?: () => number) {
		this.#history = new UndoHistory('', {
			limit: DRAFT_HISTORY_LIMIT,
			coalesceMs: DRAFT_COALESCE_MS,
			now,
		});
	}

	get canUndo(): boolean {
		return this.#history.canUndo;
	}

	get canRedo(): boolean {
		return this.#history.canRedo;
	}

	/** Another draft replaced the open one (open, reload, Back to latest): nothing to step back to. */
	reset(def: ComponentDef | null): void {
		this.#history.reset(def ? editJsonOf(def) : '');
	}

	/** Report the draft after any change. The same content again is ignored. */
	record(editJson: string): void {
		this.#history.commit(editJson, 'edit');
	}

	/** A change that is always its own step, whatever came just before (a restored version). */
	recordStep(editJson: string): void {
		this.#history.commit(editJson);
	}

	/** The draft one step back, to adopt as the open draft; `null` with nothing to undo. */
	undo(live: ComponentDef): ComponentDef | null {
		return this.#apply(this.#history.undo(), live);
	}

	redo(live: ComponentDef): ComponentDef | null {
		return this.#apply(this.#history.redo(), live);
	}

	#apply(step: string | null, live: ComponentDef): ComponentDef | null {
		return step === null ? null : withManagedFields(JSON.parse(step) as ComponentDef, live);
	}
}
