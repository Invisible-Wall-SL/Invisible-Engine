/**
 * A tilt that follows a pointer (or a device's orientation) through a damped spring, with a slow
 * idle sway while nothing drives it. `aim(x, y)` takes the driver as −1..1 on each axis (the
 * pointer's place across the card, or the phone's tilt); `step(dt)` advances it and returns the
 * angles to add to a card's pose, in radians.
 */
export class TiltSpring {
	/** The largest tilt, in radians, at a driver of ±1. */
	maxTilt = 0.38;
	/** Spring stiffness and damping (per second). */
	stiffness = 90;
	damping = 13;
	/** The idle sway's size, in radians, and how long a full sway takes, in seconds. */
	sway = 0.07;
	swayPeriod = 5.5;
	/** Seconds without an `aim` before the card settles back into its idle sway. */
	idleAfter = 1.6;

	rotX = 0;
	rotY = 0;
	private velX = 0;
	private velY = 0;
	private targetX = 0;
	private targetY = 0;
	private sinceAim = Number.POSITIVE_INFINITY;
	private clock = 0;

	aim(x: number, y: number): void {
		const clamp = (v: number) => Math.max(-1, Math.min(1, v));
		this.targetY = clamp(x) * this.maxTilt;
		this.targetX = -clamp(y) * this.maxTilt;
		this.sinceAim = 0;
	}

	/** Let go of the driver: the card eases back to its idle sway. */
	release(): void {
		this.sinceAim = this.idleAfter;
	}

	step(dtSeconds: number): { rotX: number; rotY: number } {
		const dt = Math.min(dtSeconds, 1 / 20);
		this.clock += dt;
		this.sinceAim += dt;
		let tx = this.targetX;
		let ty = this.targetY;
		if (this.sinceAim >= this.idleAfter) {
			const phase = (this.clock / this.swayPeriod) * Math.PI * 2;
			tx = Math.sin(phase * 0.9) * this.sway * 0.6;
			ty = Math.sin(phase) * this.sway;
		}
		this.velX += ((tx - this.rotX) * this.stiffness - this.velX * this.damping) * dt;
		this.velY += ((ty - this.rotY) * this.stiffness - this.velY * this.damping) * dt;
		this.rotX += this.velX * dt;
		this.rotY += this.velY * dt;
		return { rotX: this.rotX, rotY: this.rotY };
	}
}
