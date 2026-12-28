import { TiltSpring } from './TiltSpring';

/** Where the player points, −1 … 1 across the window and down it, or how the phone is held. */
const aimed = { x: 0, y: 0, serial: 0 };
let watchers = 0;

const aim = (x: number, y: number): void => {
	aimed.x = x;
	aimed.y = y;
	aimed.serial += 1;
};
const onPointer = (e: PointerEvent): void =>
	aim((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
/** A phone is held about 50 degrees up from flat. */
const onOrientation = (e: DeviceOrientationEvent): void => {
	if (e.beta !== null && e.gamma !== null) aim(e.gamma / 24, (e.beta - 50) / 21);
};

/** How a card or a pack leans toward the pointer: its own spring over the one pointer there is. */
export class PointerLean {
	private readonly spring = new TiltSpring();
	private heard = aimed.serial;

	constructor() {
		this.spring.stiffness = 70;
		this.spring.damping = 12;
		if (watchers++ > 0) return;
		window.addEventListener('pointermove', onPointer, { passive: true });
		window.addEventListener('pointerdown', onPointer, { passive: true });
		window.addEventListener('deviceorientation', onOrientation);
	}

	step(seconds: number): { rotX: number; rotY: number } {
		if (this.heard !== aimed.serial) {
			this.heard = aimed.serial;
			this.spring.aim(aimed.x, aimed.y);
		}
		return this.spring.step(seconds);
	}

	destroy(): void {
		if (--watchers > 0) return;
		window.removeEventListener('pointermove', onPointer);
		window.removeEventListener('pointerdown', onPointer);
		window.removeEventListener('deviceorientation', onOrientation);
	}
}
