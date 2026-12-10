<script lang="ts" module>
	import * as PIXI from 'pixi.js';

	import { CardMesh, type FoilStyle } from './CardMesh';

	type Art = PIXI.Texture | HTMLCanvasElement;

	export type Props = {
		front: Art;
		back: Art;
		foilMask?: Art;
		width: number;
		height: number;
		radius?: number;
		thickness?: number;
		edgeColor?: number;
		x?: number;
		y?: number;
		scale?: number;
		rotX?: number;
		rotY?: number;
		rotZ?: number;
		lift?: number;
		focal?: number;
		tint?: number;
		tintAmount?: number;
		glow?: number;
		glowStrength?: number;
		foil?: FoilStyle;
		foilStrength?: number;
		glare?: number;
		metal?: number;
		/** Seconds, for the glitter's twinkle. */
		time?: number;
		oncreate?: (card: CardMesh) => void;
	};
</script>

<script lang="ts">
	import { getContextParent } from '../context.svelte';

	const props: Props = $props();
	const parentContext = getContextParent();

	const texture = (art: Art) => (art instanceof PIXI.Texture ? art : PIXI.Texture.from(art));

	// The mesh's geometry and textures are fixed at creation; the pose and the looks follow props.
	const card = new CardMesh({
		front: texture(props.front),
		back: texture(props.back),
		foilMask: props.foilMask ? texture(props.foilMask) : undefined,
		width: props.width,
		height: props.height,
		radius: props.radius,
		thickness: props.thickness,
		edgeColor: props.edgeColor,
	});
	parentContext.addToParent(card);
	props.oncreate?.(card);

	$effect(() => {
		card.position.set(props.x ?? 0, props.y ?? 0);
		card.scale.set(props.scale ?? 1);
		card.setTint(props.tint ?? 0xffffff, props.tintAmount ?? 0);
		card.setGlow(props.glow ?? 0xffffff, props.glowStrength ?? 0);
		card.setFoil(props.foil ?? 'none', props.foilStrength ?? 1, props.glare ?? 1);
		if (props.metal !== undefined) card.setMetal(props.metal);
	});

	$effect(() => {
		card.pose.rotX = props.rotX ?? 0;
		card.pose.rotY = props.rotY ?? 0;
		card.pose.rotZ = props.rotZ ?? 0;
		card.pose.lift = props.lift ?? 0;
		if (props.focal !== undefined) card.focal = props.focal;
		card.time = props.time ?? 0;
		card.update();
	});
</script>
