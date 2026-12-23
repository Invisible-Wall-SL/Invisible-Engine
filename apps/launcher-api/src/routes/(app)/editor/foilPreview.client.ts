import {
	CODED_PART_PARAMS,
	foilCardKeys,
	foilPackKeys,
	parseScopedFrameRef,
	readFoilCardLook,
	readFoilPackLook,
	type LayoutNode,
} from 'engine-layout';
import { Texture, type Container } from 'pixi.js';

import type { EditorRegion, RegionSet } from './editorRegions.client';
import { regionCanvas } from './regionCrop';

/**
 * The Foil Card and Foil Pack on the editor's stage (`docs/design/pack-template.md` S1): the game's own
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
	if (node.bind?.component === 'FoilCardPart') {
		const { frontImage, backImage, foilMaskImage, width, height, radius } = readFoilCardLook(param);
		return JSON.stringify(['card', frontImage, backImage, foilMaskImage, width, height, radius]);
	}
	const { packImage, width, height } = readFoilPackLook(param);
	return JSON.stringify(['pack', packImage, width, height]);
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
		if (!mesh.destroyed) mesh.destroy();
		for (const texture of made) texture.destroy(true);
	};

	if (node.bind?.component === 'FoilCardPart') {
		const { frontImage, backImage, foilMaskImage, width, height, radius } = readFoilCardLook(param);
		const [front, back, foilMask] = await Promise.all([
			picture(frontImage),
			picture(backImage),
			picture(foilMaskImage),
		]);
		const mesh = new art.CardMesh({
			front: front ?? standIn(art.placeholderFront(width, height, '')),
			back: back ?? standIn(art.placeholderBack(width, height)),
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
	const { packImage, width, height } = readFoilPackLook(param);
	const wrapper = (await picture(packImage)) ?? standIn(art.placeholderPack(width, height));
	const mesh = new art.PackMesh({ art: wrapper, width, height });
	return {
		mesh,
		pose: (driven, now, time) =>
			art.poseFoilPack(
				mesh,
				foilPackKeys(driven),
				readFoilPackLook((key) => now[key]),
				time,
			),
		destroy: destroy(mesh),
	};
}
