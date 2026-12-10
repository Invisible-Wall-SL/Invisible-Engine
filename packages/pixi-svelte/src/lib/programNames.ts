/**
 * WHICH PROGRAM a frame built, for the `?perf=1` readout (`glCounters.ts`): a spike marked `first
 * use` can then name the shader that was compiled on it, not only count the GL calls.
 *
 * Pixi writes every program's name into both of its shaders as a `#define SHADER_NAME` line
 * (`setProgramName`: the `GlProgram`'s `name`, then `-fragment` or `-vertex`, then `-2`, `-3`… for a
 * name seen before). The counter reads that line off the source handed to `shaderSource` and names
 * the program when the shader is compiled. Both shaders of one program give the same name, so a
 * program is named once.
 *
 * Plain functions over strings, so a fixture pins them without a GL context
 * (`fixtures/programNames.fixture.ts`).
 */

/** Names kept a frame: a burst of first uses still says what started it, in a bounded record. */
export const PROGRAM_NAMES_KEPT = 8;

/** The longest name kept, characters. */
export const PROGRAM_NAME_MAX = 64;

const SHADER_NAME = /#define\s+SHADER_NAME\s+(\S+)/;
const STAGE_SUFFIX = /-(?:fragment|vertex)(?:-\d+)?$/;

/**
 * The program a shader source belongs to: its `SHADER_NAME` without the stage and the repeat count
 * (`element-fx-glow-fragment-3` is `element-fx-glow`), or `undefined` for a source that names none.
 * Cut to {@link PROGRAM_NAME_MAX} characters.
 */
export function shaderProgramName(source: unknown): string | undefined {
	if (typeof source !== 'string') return undefined;
	const match = SHADER_NAME.exec(source);
	if (!match) return undefined;
	const name = match[1].replace(STAGE_SUFFIX, '');
	return name ? name.slice(0, PROGRAM_NAME_MAX) : undefined;
}

/** Add `name` to a frame's list: once, and at most {@link PROGRAM_NAMES_KEPT} names. */
export function noteProgramName(into: string[], name: string | undefined): void {
	if (!name || into.length >= PROGRAM_NAMES_KEPT || into.includes(name)) return;
	into.push(name);
}
