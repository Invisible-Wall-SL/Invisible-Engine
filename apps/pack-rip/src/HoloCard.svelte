<script lang="ts">
	import type { FoilLook } from './theme';

	type Props = {
		image: string;
		name: string;
		foil: FoilLook;
		/** `#rrggbb`: the rarity's glow. */
		color: string;
		width?: number;
		/** Plays the land-in once, when it mounts. */
		landing?: boolean;
	};

	const { image, name, foil, color, width = 220, landing = false }: Props = $props();

	let rx = $state(0);
	let ry = $state(0);
	let mx = $state(50);
	let my = $state(50);

	const move = (event: PointerEvent) => {
		const el = event.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const x = (event.clientX - r.left) / r.width;
		const y = (event.clientY - r.top) / r.height;
		ry = (x - 0.5) * 28;
		rx = (0.5 - y) * 22;
		mx = x * 100;
		my = y * 100;
	};
	const leave = () => {
		rx = ry = 0;
		mx = my = 50;
	};
</script>

<!-- A card face as HTML, with a pointer tilt and a CSS foil; the rip itself is the canvas. -->
<div
	class="holo {foil}"
	class:landing
	style="--w:{width}px;--rx:{rx}deg;--ry:{ry}deg;--mx:{mx}%;--my:{my}%;--glow:{color}"
	onpointermove={move}
	onpointerleave={leave}
	role="img"
	aria-label={name}
>
	<div class="tilt">
		<img src={image} alt="" draggable="false" />
		<div class="foil"></div>
		<div class="glare"></div>
	</div>
</div>

<style>
	.holo {
		width: var(--w);
		aspect-ratio: 255 / 361;
		perspective: 900px;
		flex: none;
	}
	.tilt {
		position: relative;
		width: 100%;
		height: 100%;
		border-radius: 4.5% / 3.2%;
		overflow: hidden;
		transform: rotateX(var(--rx)) rotateY(var(--ry));
		transition: transform 0.12s ease-out;
		box-shadow:
			0 18px 40px #000a,
			0 0 34px color-mix(in srgb, var(--glow) 45%, transparent);
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		user-select: none;
	}
	.foil,
	.glare {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.glare {
		background: radial-gradient(
			circle at var(--mx) var(--my),
			#ffffff59 0%,
			#ffffff14 28%,
			transparent 55%
		);
		mix-blend-mode: overlay;
	}
	.holo .foil {
		background: repeating-linear-gradient(
			115deg,
			#ff007744 calc(var(--mx) * 0.6 + 0%),
			#ffd70044 calc(var(--mx) * 0.6 + 8%),
			#00ff9944 calc(var(--mx) * 0.6 + 16%),
			#00c3ff44 calc(var(--mx) * 0.6 + 24%),
			#b400ff44 calc(var(--mx) * 0.6 + 32%),
			#ff007744 calc(var(--mx) * 0.6 + 40%)
		);
		mix-blend-mode: color-dodge;
		opacity: 0.75;
	}
	.metal .foil {
		background: linear-gradient(
			calc(100deg + var(--ry) * 3),
			transparent 30%,
			#ffffff55 calc(var(--my) * 0.4 + 30%),
			transparent 70%
		);
		mix-blend-mode: soft-light;
	}
	.glitter .foil {
		background-image:
			radial-gradient(#fff 0.6px, transparent 1.2px), radial-gradient(#fff 0.6px, transparent 1.2px);
		background-size:
			7px 7px,
			11px 11px;
		background-position:
			calc(var(--mx) * 0.2) calc(var(--my) * 0.2),
			calc(var(--mx) * -0.3) 3px;
		mix-blend-mode: color-dodge;
		opacity: 0.45;
	}
	.landing .tilt {
		animation: land 0.6s cubic-bezier(0.2, 0.9, 0.25, 1.2) both;
	}
	@keyframes land {
		from {
			opacity: 0;
			transform: scale(0.85) rotateY(-25deg);
		}
	}
</style>
