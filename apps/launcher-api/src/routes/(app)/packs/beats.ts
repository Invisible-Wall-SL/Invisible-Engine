import type { PackBeat } from 'game-config';

/** How the tool names the beats and their values. The values themselves are `PACK_REVEAL_FIELDS`. */
export const BEAT_LABELS: Record<PackBeat | 'enter', string> = {
	enter: 'Pack arrives',
	open: 'Open the pack',
	ladder: 'Rarity build-up',
	cardIn: 'Card flies in',
	flip: 'Flip',
	hold: 'Hold',
	cardOut: 'Card flies out',
	summary: 'All together',
};

export const BEAT_COLORS: Record<PackBeat | 'enter', string> = {
	enter: '#4a4a58',
	open: '#f5b95c',
	ladder: '#b49aff',
	cardIn: '#6ea8ff',
	flip: '#7ee0c0',
	hold: '#5a6478',
	cardOut: '#ff9db7',
	summary: '#7ee787',
};

export const BEAT_HELP: Record<PackBeat, string> = {
	open: 'How the player opens the wrapper, and how hard it bursts.',
	ladder:
		'The open pack flashes through the rarities, lowest first, up to the one of the card about to come. The time is per step.',
	cardIn:
		'Rise lifts the card out of the pack. Fly in throws it from a place to the middle: arc bows its path in card heights, spin is whole turns.',
	flip: 'The card turns face up on a tap, by itself after the delay, or it arrives face up.',
	hold: 'How long a card that is face up stays. A tap always moves on sooner.',
	cardOut: 'Where the card goes. The stack keeps it in view, small, at the bottom left.',
	summary: 'Every card comes back at once. The stagger is the time between one card and the next.',
};

export const FIELD_LABELS: Record<string, string> = {
	by: 'How',
	seconds: 'Seconds',
	shake: 'Shake',
	flash: 'Flash',
	sparks: 'Sparks',
	on: 'Play it',
	from: 'From',
	to: 'To',
	easing: 'Easing',
	arc: 'Arc',
	spin: 'Spin',
	delay: 'Delay',
	layout: 'Layout',
	stagger: 'Stagger',
};

export const OPTION_LABELS: Record<string, string> = {
	slice: 'Slice',
	tap: 'On a tap',
	auto: 'By itself',
	rise: 'Rise',
	flyIn: 'Fly in',
	arrives: 'Arrives face up',
	pack: 'The pack',
	stack: 'The stack',
	offLeft: 'Off the left',
	offRight: 'Off the right',
	offTop: 'Off the top',
	offBottom: 'Off the bottom',
	linear: 'Even',
	in: 'Speeds up',
	out: 'Slows down',
	inOut: 'Speeds up, slows down',
	backOut: 'Overshoots',
	grid: 'Grid',
	row: 'Row',
	fan: 'Fan',
	asDealt: 'As dealt',
	bestLast: 'Best card last',
};

export const WORD_LABELS: Record<string, string> = {
	rip: 'Buy button',
	sliceHint: 'Hint: slice',
	tapHint: 'Hint: tap to open',
	flipHint: 'Hint: flip',
	wildcard: 'Mystery pack',
	wildcardFound: 'Won pack',
	bonusPack: 'After a tier’s name',
	openNext: 'Open next pack',
	budget: 'After the total',
	ripAnother: 'Buy another',
	backToPacks: 'Back to the shelf',
	yourPacks: 'Unopened packs',
	collection: 'Collection',
};

export const COLOR_LABELS: Record<string, string> = {
	background: 'Background',
	panel: 'Panel',
	line: 'Line',
	text: 'Text',
	muted: 'Quiet text',
	wildcard: 'Mystery pack',
	positive: 'Total',
};
