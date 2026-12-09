import { stateDebug } from 'state-shared';

/** The in-game "Force outcome" window (`ForceOutcomePanel`): its debug-tool id and its shortcut. */
export const FORCE_TOOL_ID = 'force';

/** The key left of 1 (`` ` `` on a US layout) by its physical position, so every layout has it. */
const FORCE_KEY = 'Backquote';

const typingInto = (target: EventTarget | null): boolean =>
	target instanceof HTMLElement &&
	(target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Toggle the window from the keyboard. Returns the listener's removal. */
export const installForceShortcut = (): (() => void) => {
	const onKey = (event: KeyboardEvent) => {
		if (event.code !== FORCE_KEY || event.repeat || typingInto(event.target)) return;
		event.preventDefault();
		stateDebug.toggle(FORCE_TOOL_ID);
	};
	window.addEventListener('keydown', onKey);
	return () => window.removeEventListener('keydown', onKey);
};
