<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'PACK_REVEAL/card',
	});
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	import { App } from 'pixi-svelte';
	import { PackCard, TiltSpring, type FoilStyle } from 'pixi-svelte/packReveal';

	import { setContext } from '../game/context';

	setContext();

	/**
	 * Pack reveal R1 (docs/design/pack-reveal.md): one card as a thin box in perspective, with
	 * placeholder art painted here. It sways, tilts toward the pointer, flips on a click or the Flip
	 * button, and each rarity sets the back's tint and glow and the front's foil.
	 * `window.__packCard` is the card, for probes.
	 */
	type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
	const RARITY: Record<
		Rarity,
		{ tint: number; tintAmount: number; glow: number; foil: FoilStyle }
	> = {
		common: { tint: 0xc9ced8, tintAmount: 0.25, glow: 0, foil: 'none' },
		uncommon: { tint: 0x3b7bff, tintAmount: 0.7, glow: 0.35, foil: 'glitter' },
		rare: { tint: 0xffc23a, tintAmount: 0.75, glow: 0.55, foil: 'metal' },
		epic: { tint: 0xb04dff, tintAmount: 0.8, glow: 0.8, foil: 'holo' },
	};

	const W = 360;
	const H = 504;
	const FLIP_SECONDS = 0.7;

	let rarity = $state<Rarity>('epic');
	let faceUp = $state(false);
	let pose = $state({ rotX: 0, rotY: Math.PI, rotZ: 0, lift: 0, time: 0 });
	let view = $state({ x: 0, y: 0, scale: 1 });

	const tilt = new TiltSpring();
	let flipFrom = Math.PI;
	let flipTo = Math.PI;
	let flipT = 1;

	const flip = () => {
		faceUp = !faceUp;
		flipFrom = pose.rotY - tilt.rotY;
		flipTo = faceUp ? 0 : Math.PI;
		flipT = 0;
	};

	const paint = (draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
		const canvas = document.createElement('canvas');
		canvas.width = W * 2;
		canvas.height = H * 2;
		const g = canvas.getContext('2d')!;
		g.scale(2, 2);
		draw(g);
		return canvas;
	};
	const front = () =>
		paint((g) => {
			const bg = g.createLinearGradient(0, 0, W, H);
			bg.addColorStop(0, '#1d2b53');
			bg.addColorStop(1, '#7e2553');
			g.fillStyle = bg;
			g.fillRect(0, 0, W, H);
			g.fillStyle = '#f4efe2';
			g.fillRect(14, 14, W - 28, H - 28);
			const art = g.createRadialGradient(W / 2, 170, 10, W / 2, 170, 200);
			art.addColorStop(0, '#ffcf5a');
			art.addColorStop(0.45, '#ff6b35');
			art.addColorStop(1, '#2a1b3d');
			g.fillStyle = art;
			g.fillRect(28, 62, W - 56, 230);
			g.fillStyle = 'rgba(255,255,255,0.85)';
			g.beginPath();
			g.moveTo(W / 2, 92);
			g.lineTo(W / 2 + 70, 230);
			g.lineTo(W / 2, 200);
			g.lineTo(W / 2 - 70, 230);
			g.closePath();
			g.fill();
			g.fillStyle = '#1d2b53';
			g.font = 'bold 26px sans-serif';
			g.fillText('Ember Drake', 30, 48);
			g.font = 'bold 22px sans-serif';
			g.fillText('120 HP', W - 112, 48);
			g.font = '16px sans-serif';
			g.fillText('Flare Burst ........................ 60', 30, 340);
			g.fillText('Ash Shield .......................... 30', 30, 376);
			g.font = 'italic 12px sans-serif';
			g.fillText('Placeholder art — Invisible Wall', 30, H - 30);
		});

	const back = () =>
		paint((g) => {
			g.fillStyle = '#0e1424';
			g.fillRect(0, 0, W, H);
			g.fillStyle = '#cfd6e6';
			for (let y = 24; y < H; y += 18) {
				for (let x = 24; x < W; x += 18) {
					const d = Math.hypot(x - W / 2, y - H / 2) / (H / 2);
					g.globalAlpha = Math.max(0.1, 1 - d);
					g.beginPath();
					g.arc(x, y, 3.2, 0, Math.PI * 2);
					g.fill();
				}
			}
			g.globalAlpha = 1;
			g.strokeStyle = '#cfd6e6';
			g.lineWidth = 10;
			g.strokeRect(10, 10, W - 20, H - 20);
			g.fillStyle = '#0e1424';
			g.beginPath();
			g.arc(W / 2, H / 2, 74, 0, Math.PI * 2);
			g.fill();
			g.strokeStyle = '#cfd6e6';
			g.lineWidth = 8;
			g.stroke();
			g.fillStyle = '#cfd6e6';
			g.font = 'bold 60px sans-serif';
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			g.fillText('IW', W / 2, H / 2 + 2);
		});

	const foilMask = () =>
		paint((g) => {
			g.fillStyle = '#000';
			g.fillRect(0, 0, W, H);
			g.fillStyle = '#fff';
			g.fillRect(28, 62, W - 56, 230);
			g.fillStyle = '#444';
			g.fillRect(14, 14, W - 28, 36);
		});

	onMount(() => {
		let last = performance.now();
		let frame = 0;
		const onMove = (e: PointerEvent) =>
			tilt.aim(
				(e.clientX - view.x) / (W * 0.6 * view.scale),
				(e.clientY - view.y) / (H * 0.6 * view.scale),
			);
		const onLeave = () => tilt.release();
		window.addEventListener('pointermove', onMove);
		document.addEventListener('pointerleave', onLeave);
		const loop = (now: number) => {
			const dt = (now - last) / 1000;
			last = now;
			view = {
				x: window.innerWidth / 2,
				y: window.innerHeight / 2 - 24,
				scale: Math.min(1, (window.innerHeight * 0.78) / H),
			};
			const { rotX, rotY } = tilt.step(dt);
			let base = flipTo;
			let lift = 0;
			if (flipT < 1) {
				flipT = Math.min(1, flipT + dt / FLIP_SECONDS);
				const ease = 1 - Math.pow(1 - flipT, 3) + Math.sin(flipT * Math.PI) * 0.06;
				base = flipFrom + (flipTo - flipFrom) * ease;
				lift = Math.sin(flipT * Math.PI) * W * 0.35;
			}
			pose = {
				rotX,
				rotY: base + rotY,
				rotZ: Math.sin(now / 1430) * 0.015,
				lift,
				time: now / 1000,
			};
			frame = requestAnimationFrame(loop);
		};
		frame = requestAnimationFrame(loop);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('pointermove', onMove);
			document.removeEventListener('pointerleave', onLeave);
		};
	});

	const art = { front: front(), back: back(), foilMask: foilMask() };
	const look = $derived(RARITY[rarity]);
</script>

<Story name="flip, tilt and foil">
	<div class="wrap">
		<App>
			<PackCard
				{...art}
				width={W}
				height={H}
				radius={18}
				x={view.x}
				y={view.y}
				scale={view.scale}
				rotX={pose.rotX}
				rotY={pose.rotY}
				rotZ={pose.rotZ}
				lift={pose.lift}
				time={pose.time}
				tint={look.tint}
				tintAmount={look.tintAmount}
				glow={look.tint}
				glowStrength={look.glow}
				foil={look.foil}
				oncreate={(card) => ((globalThis as { __packCard?: unknown }).__packCard = card)}
			/>
		</App>
		<div class="bar">
			{#each Object.keys(RARITY) as r (r)}
				<button class:on={rarity === r} onclick={() => (rarity = r as Rarity)}>{r}</button>
			{/each}
			<button onclick={() => flip()}>{faceUp ? 'Flip to back' : 'Flip'}</button>
		</div>
	</div>
</Story>

<style>
	.wrap {
		position: relative;
		width: 100%;
		height: 100vh;
		background: radial-gradient(circle at 50% 45%, #2a1030 0%, #05060a 65%);
	}
	.bar {
		position: absolute;
		left: 50%;
		bottom: 16px;
		transform: translateX(-50%);
		display: flex;
		gap: 8px;
		z-index: 10;
	}
	.bar button {
		padding: 6px 14px;
		border-radius: 999px;
		border: 1px solid #556;
		background: #111522;
		color: #dde;
		text-transform: capitalize;
		cursor: pointer;
	}
	.bar button.on {
		background: #3a3f63;
	}
</style>
