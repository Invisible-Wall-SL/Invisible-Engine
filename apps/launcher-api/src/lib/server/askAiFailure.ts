import Anthropic from '@anthropic-ai/sdk';

/** The `{ type, message }` Anthropic puts inside an error body (`{ type: 'error', error }`). */
function detail(err: InstanceType<typeof Anthropic.APIError>): { type: string; message: string } {
	const body = err.error as { error?: { type?: unknown; message?: unknown } } | undefined;
	const type = typeof body?.error?.type === 'string' ? body.error.type : '';
	const message = typeof body?.error?.message === 'string' ? body.error.message : err.message;
	return { type, message };
}

/**
 * Why Claude could not answer, in a sentence for the person asking: the cause and who can fix it,
 * so an expired key or an empty account reads as that rather than "try again". An error that
 * arrives mid-answer has no HTTP status, only its body's `type`, so both are read.
 */
export function askAiFailure(err: unknown, model: string): string {
	if (err instanceof Anthropic.APIConnectionTimeoutError) {
		return 'Claude took too long to answer. Try again in a moment.';
	}
	if (err instanceof Anthropic.APIConnectionError) {
		return 'The launcher could not reach Claude (a network problem). Try again in a moment.';
	}
	if (!(err instanceof Anthropic.APIError)) {
		return 'The AI could not answer just now. Try again in a moment.';
	}
	const { status } = err;
	const { type, message } = detail(err);
	const admin = 'An admin needs to fix the launcher’s ANTHROPIC_API_KEY.';
	if (status === 401 || type === 'authentication_error') {
		return `The launcher’s Anthropic API key is invalid or has expired. ${admin}`;
	}
	if (/credit balance/i.test(message)) {
		return 'The Anthropic account has run out of credit. An admin needs to add credit in the Anthropic Console.';
	}
	if (/usage limit|spend limit/i.test(message)) {
		return 'The Anthropic account has reached its spend limit. An admin can raise it in the Anthropic Console.';
	}
	if (status === 403 || type === 'permission_error') {
		return `The launcher’s Anthropic API key is not allowed to use Claude. ${admin}`;
	}
	if (status === 404 || type === 'not_found_error') {
		return `The AI model (${model}) is not available to the launcher’s Anthropic API key. ${admin}`;
	}
	if (status === 413 || type === 'request_too_large') {
		return 'This conversation is too long for the AI. Start a new chat.';
	}
	if (status === 429 || type === 'rate_limit_error') {
		return 'Too many questions at once (Anthropic’s rate limit). Try again in a minute.';
	}
	if (status === 529 || type === 'overloaded_error') {
		return 'Claude is overloaded right now. Try again in a moment.';
	}
	if ((status !== undefined && status >= 500) || type === 'api_error') {
		return 'Anthropic had a problem answering. Try again in a moment.';
	}
	return `The AI refused the question (${status ?? type}): ${message.slice(0, 200)}`;
}
