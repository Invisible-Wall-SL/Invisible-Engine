/**
 * Offline fixture for how a HUD readout's Caption / Value text is styled and placed
 * (`readoutText.ts`), which the coded parts (`<ReadoutText>`) and the editor's text layer both
 * read:
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs \
 *     packages/engine-layout/readoutText.fixture.ts
 *
 * Pins: an instance that sets none of the text options draws the plain anchored text it always
 * has; a per-text key wins over the shared key; left / right push the text to the `alignWidth`
 * edges; auto-fit alone boxes the text to `alignWidth`; an own box width wins; an outline needs a
 * width; and the HUD Readout declares every key the reading uses, for both texts.
 */

import { HUD_READOUT_DEF } from './src/lib/builtinComponents.ts';
import { readoutPartOf, readoutTextLayout, readoutTextParamKeys } from './src/lib/readoutText.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) console.log(`  ok    ${label}`);
	else {
		failures += 1;
		console.error(`  FAIL  ${label}\n        got      ${a}\n        expected ${e}`);
	}
};

const defaults: Record<string, unknown> = Object.fromEntries(
	(HUD_READOUT_DEF.params ?? [])
		.filter((p) => p.default !== undefined)
		.map((p) => [p.key, p.default]),
);
const alignWidth = Number(defaults.alignWidth);
const nodeAnchor = { x: 0.5, y: 0 };
const base = { fontFamily: 'proxima-nova', fontSize: 45, fill: 0xffffff };

check('the def defaults draw the plain text', readoutTextLayout('value', defaults, nodeAnchor), {
	style: base,
	anchor: { x: 0.5, y: 0 },
	offsetX: 0,
});
check('no params at all ⇒ the coded base', readoutTextLayout('caption', {}, undefined), {
	style: base,
	anchor: { x: 0.5, y: 0 },
	offsetX: 0,
});
check(
	'a per-text key wins over the shared key, for that text only',
	[
		readoutTextLayout('value', { ...defaults, fontSize: 30, valueFontSize: 60 }, nodeAnchor).style
			.fontSize,
		readoutTextLayout('caption', { ...defaults, fontSize: 30, valueFontSize: 60 }, nodeAnchor).style
			.fontSize,
	],
	[60, 30],
);
check(
	'left / right reach the align-width edges',
	[
		readoutTextLayout('value', { ...defaults, valueAlign: 'left' }, nodeAnchor),
		readoutTextLayout('value', { ...defaults, valueAlign: 'right' }, nodeAnchor),
	].map((l) => [l.anchor.x, l.offsetX, l.box]),
	[
		[0, -alignWidth / 2, undefined],
		[1, alignWidth / 2, undefined],
	],
);
check(
	'an unset align keeps the node anchor',
	readoutTextLayout('value', defaults, { x: 0, y: 0.5 }).anchor,
	{ x: 0, y: 0.5 },
);

const fitted = readoutTextLayout('value', { ...defaults, valueAutoFit: true }, nodeAnchor);
check('auto-fit alone boxes the text to the align width', fitted.box, {
	width: alignWidth,
	autoFit: true,
});
check(
	'…centred, as the node anchor has it',
	[fitted.style.align, fitted.anchor],
	['center', { x: 0.5, y: 0 }],
);
check(
	'the other text stays plain',
	readoutTextLayout('caption', { ...defaults, valueAutoFit: true }, nodeAnchor).box,
	undefined,
);

const boxed = readoutTextLayout(
	'caption',
	{
		...defaults,
		captionBoxWidth: 200,
		captionBoxHeight: 60,
		captionPadding: 8,
		captionAlign: 'right',
		captionVerticalAlign: 'middle',
	},
	{ x: 0, y: 0 },
);
check('an own box width wins over the align width', boxed.box, {
	width: 200,
	height: 60,
	padding: 8,
	autoFit: false,
});
check(
	'an aligned box is centred on the readout and aligns inside itself',
	[boxed.anchor, boxed.offsetX, boxed.style.align, boxed.style.verticalAlign],
	[{ x: 0.5, y: 0 }, 0, 'right', 'middle'],
);
check(
	'an unaligned box follows the node anchor',
	(({ anchor, style }) => [anchor.x, style.align])(
		readoutTextLayout('value', { ...defaults, valueBoxWidth: 200 }, { x: 1, y: 0 }),
	),
	[1, 'right'],
);
check(
	'a box height alone is not a box without a width to fall back on',
	readoutTextLayout('value', { valueBoxHeight: 60 }, nodeAnchor).box,
	undefined,
);

check(
	'weight and outline reach the style; an outline needs a width',
	[
		readoutTextLayout(
			'value',
			{ valueFontWeight: 'bold', valueStrokeWidth: 3, valueStrokeColor: 0x112233 },
			nodeAnchor,
		).style,
		readoutTextLayout('value', { valueStrokeColor: 0x112233 }, nodeAnchor).style.stroke,
		readoutTextLayout('value', { valueStrokeWidth: 2 }, nodeAnchor).style.stroke,
	],
	[
		{ ...base, fontWeight: 'bold', stroke: { color: 0x112233, width: 3 } },
		undefined,
		{ color: 0, width: 2 },
	],
);

check(
	'the coded parts map to their text, and nothing else does',
	['HudCaption', 'HudValue', 'HudTicker', undefined].map(readoutPartOf),
	['caption', 'value', undefined, undefined],
);
check('a part has twelve text options', readoutTextParamKeys('value').length, 12);

const PARTS = ['caption', 'value'] as const;
const declared = new Set((HUD_READOUT_DEF.params ?? []).map((p) => p.key));
check(
	'the HUD Readout declares every text option, for both texts',
	PARTS.flatMap((part) => readoutTextParamKeys(part).filter((key) => !declared.has(key))),
	[],
);
check(
	'none of them has a default, so an untouched instance is unchanged',
	PARTS.flatMap((part) => readoutTextParamKeys(part).filter((key) => defaults[key] !== undefined)),
	[],
);

// A throw exits non-zero without Node's types, which this package does not carry.
if (failures) throw new Error(`${failures} readout text check(s) failed`);
console.log('\nreadoutText: all checks passed');
