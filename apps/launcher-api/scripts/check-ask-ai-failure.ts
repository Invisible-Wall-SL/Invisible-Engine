/**
 * Contract check for the reason "Ask the AI" gives when Claude cannot answer:
 *   pnpm --filter launcher-api check:ask-ai-failure
 *
 * `askAiFailure` (`$lib/server/askAiFailure.ts`) turns the Anthropic SDK's error into a sentence
 * naming the cause: an expired key, an empty account or a missing model must not read as "try
 * again". Built from the SDK's own error classes, as `APIError.generate` makes them for a status,
 * and as a mid-answer error arrives (no status, only the body's type).
 */
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { askAiFailure } from '../src/lib/server/askAiFailure.ts';

const MODEL = 'claude-test';
const http = (status: number, type: string, message = 'x') =>
	Anthropic.APIError.generate(
		status,
		{ type: 'error', error: { type, message } },
		message,
		new Headers(),
	);
const midAnswer = (type: string) =>
	new Anthropic.APIError(
		undefined,
		{ type: 'error', error: { type, message: 'x' } },
		'x',
		undefined,
	);

const cases: [string, unknown, RegExp][] = [
	[
		'401 expired key',
		http(401, 'authentication_error', 'invalid x-api-key'),
		/invalid or has expired/,
	],
	[
		'400 no credit',
		http(
			400,
			'invalid_request_error',
			'Your credit balance is too low to access the Anthropic API.',
		),
		/run out of credit/,
	],
	[
		'400 spend limit',
		http(400, 'invalid_request_error', 'You have reached your specified API usage limits.'),
		/spend limit/,
	],
	['403 permission', http(403, 'permission_error'), /not allowed to use Claude/],
	[
		'404 model',
		http(404, 'not_found_error', 'model: claude-test'),
		/claude-test\) is not available/,
	],
	['413 too large', http(413, 'request_too_large'), /Start a new chat/],
	['429 rate limit', http(429, 'rate_limit_error'), /rate limit/],
	['529 overloaded', http(529, 'overloaded_error'), /overloaded/],
	['500 api error', http(500, 'api_error'), /Anthropic had a problem/],
	['mid-answer overloaded', midAnswer('overloaded_error'), /overloaded/],
	['mid-answer api error', midAnswer('api_error'), /Anthropic had a problem/],
	[
		'other 400',
		http(400, 'invalid_request_error', 'messages: bad'),
		/refused the question \(400\): messages: bad/,
	],
	['timeout', new Anthropic.APIConnectionTimeoutError(), /too long to answer/],
	['network', new Anthropic.APIConnectionError({ message: 'down' }), /could not reach Claude/],
	['not an SDK error', new Error('boom'), /could not answer just now/],
];

for (const [name, err, want] of cases) {
	const got = askAiFailure(err, MODEL);
	assert.match(got, want, `${name}: ${got}`);
}
console.log(`✓ ask-ai failure reasons (${cases.length} cases)`);
