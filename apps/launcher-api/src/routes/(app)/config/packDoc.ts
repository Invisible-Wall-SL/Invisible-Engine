import {
	PACK_FOILS,
	PACK_LIMITS,
	normalizePack,
	packDraft,
	type GameConfigDoc,
	type PackBlock,
	type PackFoil,
	type PackRarity,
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

export type PackTierField = 'name' | 'price' | 'color' | 'tagline';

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
