/** One turn of an "Ask the AI" chat (`$lib/AskAiPanel.svelte` ↔ `/api/ask-ai`). */
export interface AskAiMessage {
	role: 'user' | 'assistant';
	content: string;
}

/** One line of the answer stream (NDJSON): text as it arrives, then `done` or `error`. */
export type AskAiEvent = { t: 'text'; v: string } | { t: 'done' } | { t: 'error'; v: string };

/** The longest question (and answer) the chat sends back to the server. */
export const ASK_AI_MAX_CHARS = 8000;

/**
 * The longest alternating question/answer run that ends on an answer. A chat closed mid-answer
 * stores its unanswered question, and the next question would then be refused (turns must
 * alternate), so a stored chat is read back through this.
 */
export function settledChat(list: unknown): AskAiMessage[] {
	const out: AskAiMessage[] = [];
	for (const [i, m] of (Array.isArray(list) ? list : []).entries()) {
		const role = i % 2 ? 'assistant' : 'user';
		if (!m || typeof m !== 'object' || m.role !== role || typeof m.content !== 'string') break;
		out.push({ role, content: m.content });
	}
	if (out.length % 2) out.pop();
	return out;
}

/** An answer's Markdown as plain text to read aloud: no code blocks, link targets or marks. */
export function speechText(md: string): string {
	return md
		.replace(/```[\s\S]*?(```|$)/g, '\n')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}#{1,6}\s+/gm, '')
		.replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
		.replace(/\*+/g, '');
}

/**
 * The answer cut into short utterances (a line, a sentence, or ~200 characters): Chrome stops a
 * long utterance partway through, and a queue of short ones also pauses at each list item.
 */
export function speechChunks(md: string, max = 200): string[] {
	const out: string[] = [];
	for (const line of speechText(md).split(/\n+/)) {
		let chunk = '';
		for (const word of line.trim().split(/\s+/).filter(Boolean)) {
			const next = chunk ? `${chunk} ${word}` : word;
			if (next.length > max && chunk) {
				out.push(chunk);
				chunk = word;
			} else chunk = next;
			if (/[.!?…]$/.test(chunk) && chunk.length > max / 2) {
				out.push(chunk);
				chunk = '';
			}
		}
		if (chunk) out.push(chunk);
	}
	return out;
}
