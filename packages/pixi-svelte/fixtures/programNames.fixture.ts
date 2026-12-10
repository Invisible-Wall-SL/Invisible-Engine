/**
 * Offline fixture for how `?perf=1` names the programs a frame built (`src/lib/programNames.ts`, read
 * by `glCounters.ts` off each shader's source) — run with:
 *   pnpm check:all --only programNames
 *
 * Pins: a source carrying Pixi's `#define SHADER_NAME` line names its program, without the stage
 * (`-fragment`, `-vertex`) and the repeat count Pixi adds for a name seen before; a source without
 * one, or no string, names none; a long name is cut; a frame keeps each name once and at most
 * `PROGRAM_NAMES_KEPT`, the first ones.
 */

import {
	PROGRAM_NAMES_KEPT,
	PROGRAM_NAME_MAX,
	noteProgramName,
	shaderProgramName,
} from '../src/lib/programNames.ts';

let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	if (ok) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
	}
};

// The header Pixi's preprocessors write: the name line, then the version and precision.
const source = (name: string) =>
	`#version 300 es\n#define SHADER_NAME ${name}\nprecision mediump float;\nvoid main(){}`;

console.log('names');
{
	const cases: [string, string][] = [
		['element-fx-glow-fragment', 'element-fx-glow'],
		['element-fx-glow-vertex', 'element-fx-glow'],
		['particle-material-custom-sparks-fragment-3', 'particle-material-custom-sparks'],
		['screen-custom-ripple-vertex-12', 'screen-custom-ripple'],
		['blend-mode-filter-fragment', 'blend-mode-filter'],
		['pixi-program-fragment-2', 'pixi-program'],
	];
	for (const [line, want] of cases) {
		const got = shaderProgramName(source(line));
		check(`${line} names ${want}`, got === want, String(got));
	}
	check('a source without the line names none', shaderProgramName('void main(){}') === undefined);
	check('no string names none', shaderProgramName(undefined) === undefined);
	check('nor a number', shaderProgramName(7) === undefined);
	const long = shaderProgramName(source(`${'x'.repeat(200)}-fragment`));
	check('a long name is cut', long?.length === PROGRAM_NAME_MAX, String(long?.length));
}

console.log('a frame');
{
	const frame: string[] = [];
	noteProgramName(frame, 'a');
	noteProgramName(frame, 'a');
	noteProgramName(frame, undefined);
	noteProgramName(frame, '');
	check('each name once, none empty', frame.join() === 'a', frame.join());
	for (let i = 0; i < 20; i++) noteProgramName(frame, `p${i}`);
	check(`at most ${PROGRAM_NAMES_KEPT}`, frame.length === PROGRAM_NAMES_KEPT, String(frame.length));
	check('the first kept', frame[0] === 'a' && frame[1] === 'p0', frame.join());
}

if (failures > 0) throw new Error(`programNames fixture: ${failures} check(s) failed`);
console.log('\nall program-name checks passed');
