import {
	CODED_PART_PARAMS,
	foilCardKeys,
	foilCardShape,
	foilLightKeys,
	foilPackKeys,
	foilPackShape,
	parseScopedFrameRef,
	readFoilCardLook,
	readFoilLightLook,
	readFoilPackLook,
	readFoilPackSpread,
	type LayoutNode,
} from 'engine-layout';
import { Texture, type Container } from 'pixi.js';

import type { EditorRegion, RegionSet } from './editorRegions.client';
import { regionCanvas } from './regionCrop';

/**
 * The Foil Card, Foil Pack and Foil Light on the editor's stage (`docs/design/pack-template.md` S1): the game's own
 * meshes, posed by the same functions the game's coded parts use, so what a timeline keys is what the
 * game shows. `EditorEffectLayer` places and ticks them beside the particle effects.
 */
export type FoilParams = Readonly<Record<string, unknown>>;
export type RegionOf = (
	assetKey: string,
	region: string,
) => { set: RegionSet; region: EditorRegion } | null;

export interface FoilPreview {
	mesh: Container;
	/** Draw it as `driven` says, at `time` seconds, with the look `params` holds now. */
	pose(driven: FoilParams | undefined, params: FoilParams, time: number): void;
	destroy(): void;
}

export const isFoilNode = (node: LayoutNode): boolean =>
	!!node.bind && node.bind.component in CODED_PART_PARAMS;

/** What the mesh is made from and keeps for life: another key means another mesh. */
export function foilKey(node: LayoutNode, params: FoilParams): string {
	const param = (key: string) => params[key];
	switch (node.bind?.component) {
		case 'FoilCardPart':
			return `card ${foilCardShape(readFoilCardLook(param))}`;
		case 'FoilLightPart':
			return `light ${readFoilLightLook(param).size}`;
		default:
			return `pack ${foilPackShape(readFoilPackLook(param), readFoilPackSpread(param).count)}`;
	}
}

export async function buildFoil(
	node: LayoutNode,
	params: FoilParams,
	regionOf: RegionOf,
): Promise<FoilPreview> {
	const art = await import('pixi-svelte/packReveal');
	const made: Texture[] = [];
	const picture = async (ref: string | undefined): Promise<Texture | undefined> => {
		const { assetKey, region } = parseScopedFrameRef(ref ?? '');
		const found = region ? regionOf(assetKey ?? '', region) : null;
		if (!found) return undefined;
		try {
			const { canvas } = await regionCanvas(found.set, found.region);
			const texture = Texture.from(canvas, true);
			made.push(texture);
			return texture;
		} catch {
			return undefined; // the stand-in is drawn, as in the game
		}
	};
	const standIn = (texture: Texture) => {
		made.push(texture);
		return texture;
	};
	const param = (key: string) => params[key];
	const destroy = (mesh: Container) => () => {
		if (!mesh.destroyed) mesh.destroy({ children: true });
		for (const texture of made) texture.destroy(true);
	};

	if (node.bind?.component === 'FoilCardPart') {
		const { frontImage, name, backImage, foilMaskImage, width, height, radius } =
			readFoilCardLook(param);
		const [front, back, foilMask] = await Promise.all([
			picture(frontImage),
			picture(backImage),
			picture(foilMaskImage),
		]);
		const mesh = new art.CardMesh({
			front: front ?? standIn(art.printedFront(name)),
			back: back ?? standIn(art.printedBack()),
			foilMask,
			width,
			height,
			radius,
		});
		return {
			mesh,
			pose: (driven, now, time) =>
				art.poseFoilCard(
					mesh,
					foilCardKeys(driven),
					readFoilCardLook((key) => now[key]),
					time,
				),
			destroy: destroy(mesh),
		};
	}
	if (node.bind?.component === 'FoilLightPart') {
		const mesh = new art.PackLight(readFoilLightLook(param).size);
		return {
			mesh,
			pose: (driven, now, time) =>
				mesh.pose(foilLightKeys(driven), readFoilLightLook((key) => now[key]).light, time),
			destroy: destroy(mesh),
		};
	}
	const printed = readFoilPackLook(param);
	const { packImage, cardBackImage, width, height } = printed;
	const wrapper = (await picture(packImage)) ?? standIn(art.printedPack(printed));
	const cardBack = (await picture(cardBackImage)) ?? standIn(art.printedBack());
	const { count } = readFoilPackSpread(param);
	const mesh = new art.PackSpread({ art: wrapper, width, height }, count, cardBack);
	return {
		mesh,
		pose: (driven, now, time) => {
			const spread = readFoilPackSpread((key) => now[key]);
			mesh.pose(
				foilPackKeys(driven),
				readFoilPackLook((key) => now[key]),
				time,
				spread.room,
				undefined,
				spread.cardsInside,
			);
		},
		destroy: destroy(mesh),
	};
}
