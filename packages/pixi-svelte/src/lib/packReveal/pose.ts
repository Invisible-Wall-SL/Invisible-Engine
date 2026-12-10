/**
 * A rotation turned about X, then Y, then Z (R = Rz · Ry · Rx), as a row-major 3×3, and the
 * perspective scale of a point `z` px from the card plane (the eye sits `focal` px in front of it,
 * toward −z). Shared by the card and the pack.
 */
export const rotation = (rotX: number, rotY: number, rotZ: number): number[] => {
	const cx = Math.cos(rotX);
	const sx = Math.sin(rotX);
	const cy = Math.cos(rotY);
	const sy = Math.sin(rotY);
	const cz = Math.cos(rotZ);
	const sz = Math.sin(rotZ);
	return [
		cz * cy,
		cz * sy * sx - sz * cx,
		cz * sy * cx + sz * sx,
		sz * cy,
		sz * sy * sx + cz * cx,
		sz * sy * cx - cz * sx,
		-sy,
		cy * sx,
		cy * cx,
	];
};

export const perspectiveScale = (focal: number, z: number): number =>
	focal / Math.max(focal * 0.05, focal + z);
