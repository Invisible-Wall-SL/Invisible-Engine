import {
	PACK_FOILS,
	PACK_LIMITS,
	PACK_COLOR_KEYS,
	PACK_WORD_KEYS,
	normalizePack,
	packDraft,
	type GameConfigDoc,
	type PackBeat,
	type PackBlock,
	type PackCardBeat,
	type PackFoil,
	type PackPresetId,
	type PackRarity,
	type PackReveal,
	type PackTierDef,
} from 'game-config';

/**
 * How `/config` edits a pack game's `pack` block (`docs/design/pack-template.md` §2). Every setter
 * changes a full draft and stores what `normalizePack` keeps of it, so a default is never written
 * and the page never looks dirty for a value a save would drop. A value the reader would drop (an
 * empty name, a price of 0) is not applied: the field keeps what it had.
 */

type Draft = Required<PackBlock>;

function edit(doc: GameConfigDoc, change: (draft: Draft) => void): void {
	const draft = packDraft(doc.pack);
	change(draft);
	const stored = normalizePack(draft);
	if (stored) doc.pack = stored;
	else delete doc.pack;
}

const above0 = (value: string): number | undefined => {
	const n = Number(value);
	return value.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined;
};

export type PackTextField = 'title' | 'eyebrow' | 'currency' | 'locale';

export function setPackText(doc: GameConfigDoc, field: PackTextField, value: string): void {
	if (!value.trim()) return;
	edit(doc, (draft) => {
		draft[field] = value;
	});
}

export type PackTierField = 'name' | 'price' | 'color' | 'tagline' | 'cards';

export function setPackTier(
	doc: GameConfigDoc,
	index: number,
	field: PackTierField,
	value: string,
): void {
	edit(doc, (draft) => {
		const tier = draft.tiers[index];
		if (!tier) return;
		if (field === 'price') {
			const price = above0(value);
			if (price !== undefined) tier.price = price;
		} else if (field === 'cards') {
			const cards = Math.round(Number(value));
			if (cards >= 1) tier.cards = Math.min(PACK_LIMITS.cards, cards);
		} else if (field === 'tagline') {
			if (value.trim()) tier.tagline = value;
			else delete tier.tagline;
		} else if (value.trim()) tier[field] = value;
	});
}

const freeId = (taken: readonly { id: string }[], stem: string): string => {
	for (let n = taken.length + 1; ; n++) {
		const id = `${stem}${n}`;
		if (!taken.some((entry) => entry.id === id)) return id;
	}
};

/** A new tier at the top of the shelf, at twice the dearest price so no two tiers cost the same. */
export function addPackTier(doc: GameConfigDoc): void {
	edit(doc, (draft) => {
		if (draft.tiers.length >= PACK_LIMITS.tiers) return;
		const top = Math.max(0, ...draft.tiers.map((t) => t.price));
		const tier: PackTierDef = {
			id: freeId(draft.tiers, 'tier'),
			name: 'New tier',
			price: top ? top * 2 : 5,
			color: '#9aa4c0',
		};
		draft.tiers.push(tier);
	});
}

/** Remove a tier. The last one stays: a pack game with an empty shelf has nothing to open. */
export function removePackTier(doc: GameConfigDoc, index: number): void {
	edit(doc, (draft) => {
		if (draft.tiers.length > 1) draft.tiers.splice(index, 1);
	});
}

export type PackRarityField = 'label' | 'color' | 'foil' | 'glow';

export function setPackRarity(
	doc: GameConfigDoc,
	index: number,
	field: PackRarityField,
	value: string,
): void {
	edit(doc, (draft) => {
		const rarity = draft.rarities[index];
		if (!rarity) return;
		if (field === 'glow') {
			const glow = Number(value);
			if (value.trim() !== '' && Number.isFinite(glow))
				rarity.glow = Math.min(1, Math.max(0, glow));
		} else if (field === 'foil') {
			const foil = PACK_FOILS.find((f) => f === value);
			if (foil) rarity.foil = foil satisfies PackFoil;
		} else if (value.trim()) rarity[field] = value;
	});
}

/** A new step at the top of the ladder, looking like the step below it. */
export function addPackRarity(doc: GameConfigDoc): void {
	edit(doc, (draft) => {
		if (draft.rarities.length >= PACK_LIMITS.rarities) return;
		const below = draft.rarities[draft.rarities.length - 1];
		const rarity: PackRarity = {
			...below,
			id: freeId(draft.rarities, 'rarity'),
			label: 'New rarity',
		};
		draft.rarities.push(rarity);
	});
}

export function removePackRarity(doc: GameConfigDoc, index: number): void {
	edit(doc, (draft) => {
		if (draft.rarities.length > 1) draft.rarities.splice(index, 1);
	});
}

export function setPackColor(
	doc: GameConfigDoc,
	key: (typeof PACK_COLOR_KEYS)[number],
	value: string,
): void {
	edit(doc, (draft) => {
		draft.colors = { ...draft.colors, [key]: value };
	});
}

export function setPackWord(
	doc: GameConfigDoc,
	key: (typeof PACK_WORD_KEYS)[number],
	value: string,
): void {
	if (!value.trim()) return;
	edit(doc, (draft) => {
		draft.words = { ...draft.words, [key]: value };
	});
}

/** Start the opening from a preset. What was changed on the one before it goes. */
export function setRevealPreset(doc: GameConfigDoc, preset: PackPresetId): void {
	edit(doc, (draft) => {
		draft.reveal = { preset };
	});
}

export function setRevealOrder(doc: GameConfigDoc, order: PackReveal['order']): void {
	edit(doc, (draft) => {
		draft.reveal = { ...draft.reveal, order };
	});
}

/** One value of a beat: for every card, or with `rarity` only for the cards of that rarity. */
export function setRevealValue(
	doc: GameConfigDoc,
	beat: PackBeat,
	field: string,
	value: string | number | boolean,
	rarity?: string,
): void {
	edit(doc, (draft) => {
		const reveal = draft.reveal;
		if (!rarity) {
			draft.reveal = { ...reveal, [beat]: { ...reveal[beat], [field]: value } };
			return;
		}
		const own = reveal.rarities?.[rarity] ?? {};
		draft.reveal = {
			...reveal,
			rarities: {
				...reveal.rarities,
				[rarity]: { ...own, [beat]: { ...own[beat as PackCardBeat], [field]: value } },
			},
		};
	});
}

/** A beat back to what the preset plays (or, for a rarity, to what every card plays). */
export function resetRevealBeat(doc: GameConfigDoc, beat: PackBeat, rarity?: string): void {
	edit(doc, (draft) => {
		const reveal = { ...draft.reveal };
		if (!rarity) delete reveal[beat];
		else if (reveal.rarities?.[rarity]) {
			const own = { ...reveal.rarities[rarity] };
			delete own[beat as PackCardBeat];
			reveal.rarities = { ...reveal.rarities, [rarity]: own };
		}
		draft.reveal = reveal;
	});
}
