import { CODED_HUD_SCENE_IDS, RESPIN_COUNTER_ANCHOR, type Scene } from 'engine-layout';
import { resolveAnchor } from 'pixi-svelte';

import { FLIGHT_BOARD_ANCHOR } from './flights.svelte';
import { boardDimensions } from './gameConfig';
import {
	configuredMeters,
	meterAnchor,
	meterLevelShown,
	meterMax,
} from './holdAndWinMeters.svelte';
import { stateGame, getSymbolSeat, stateGameDerived } from './stateGame.svelte';
import { stateApp } from './stateApp';
import { HELD_REST, stateRespinBoard } from './stateRespinBoard.svelte';

type Container = NonNullable<ReturnType<typeof resolveAnchor>>;

/** The board on the page, CSS px: the box the determinism probe reports as `boardRect`. */
export type BoardPageRect = { x: number; y: number; w: number; h: number };

/**
 * The visible cells of the board as one rectangle on the page, or `undefined` while no board is on
 * stage. Read-only and only called by the determinism probe (`registerDeterminismProbe`), which
 * the info-shot capture (`scripts/info-shots`) crops to; no player build reaches it. A board it
 * cannot measure reads as none: the probe is what the regression harness reads, and must answer.
 */
export function boardRectOnPage(): BoardPageRect | undefined {
	try {
		const board = resolveAnchor(FLIGHT_BOARD_ANCHOR);
		const app = stateApp.pixiApplication;
		if (!board || !app) return undefined;
		const { x: reels, y: rows } = boardDimensions();
		const geometry = stateGameDerived.boardGeometry();
		let left = Infinity;
		let top = Infinity;
		let right = -Infinity;
		let bottom = -Infinity;
		for (let reelIndex = 0; reelIndex < reels; reelIndex++) {
			for (let row = 0; row < rows; row++) {
				const seat = getSymbolSeat(reelIndex, row);
				const halfW = (geometry.cellWidthLocal * seat.scale) / 2;
				const halfH = (geometry.cellHeightLocal * seat.scale) / 2;
				for (const [dx, dy] of [
					[-halfW, -halfH],
					[halfW, halfH],
				]) {
					const point = board.toGlobal({ x: seat.x + dx, y: seat.y + dy });
					left = Math.min(left, point.x);
					right = Math.max(right, point.x);
					top = Math.min(top, point.y);
					bottom = Math.max(bottom, point.y);
				}
			}
		}
		if (!Number.isFinite(left) || !Number.isFinite(top)) return undefined;
		const rect = app.canvas.getBoundingClientRect();
		const kx = rect.width / app.renderer.screen.width;
		const ky = rect.height / app.renderer.screen.height;
		return {
			x: rect.left + left * kx,
			y: rect.top + top * ky,
			w: (right - left) * kx,
			h: (bottom - top) * ky,
		};
	} catch {
		return undefined;
	}
}

const pageScale = () => {
	const app = stateApp.pixiApplication;
	if (!app) return undefined;
	const rect = app.canvas.getBoundingClientRect();
	return {
		left: rect.left,
		top: rect.top,
		kx: rect.width / app.renderer.screen.width,
		ky: rect.height / app.renderer.screen.height,
	};
};

/** The union of the containers' bounds as one page rectangle (CSS px), or `undefined` for none with an extent. */
const pageRectOf = (containers: readonly (Container | undefined)[]): BoardPageRect | undefined => {
	const scale = pageScale();
	if (!scale) return undefined;
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const container of containers) {
		if (!container) continue;
		const b = container.getBounds();
		if (b.width <= 0 || b.height <= 0) continue;
		left = Math.min(left, b.x);
		top = Math.min(top, b.y);
		right = Math.max(right, b.x + b.width);
		bottom = Math.max(bottom, b.y + b.height);
	}
	if (!Number.isFinite(left)) return undefined;
	return {
		x: scale.left + left * scale.kx,
		y: scale.top + top * scale.ky,
		w: (right - left) * scale.kx,
		h: (bottom - top) * scale.ky,
	};
};

/** What an info-shot capture reads besides the board (`scripts/info-shots`). */
export type InfoShotProbe = {
	/** HUD containers found: the capture hides them for its one frame. */
	hud: number;
	/** The pots' meters and the respin counter on the page, for a rule whose subject sits by the board. */
	pots?: BoardPageRect;
	respins?: BoardPageRect;
	/** The visible symbols' names, reel by reel, top row first; blank where the board has none. */
	cells?: string[][];
	/** The respin board: up, locked coins, respins left, and whether a coin's beat is still playing. */
	respin?: { shown: boolean; held: number; left: number; busy: boolean };
	/** Some reel is still moving (spinning, or in its opening slide). */
	rolling?: boolean;
	/** Each pot's level and maximum. */
	meters?: { id: string; level: number; max: number }[];
};

const hasAncestor = (node: Container, ancestor: Container): boolean => {
	for (let up: Container | null = node; up; up = up.parent) if (up === ancestor) return true;
	return false;
};

/** The lowest container above every one of `nodes` (the HUD layer the coded readouts and the
 *  authored HUD scenes share); `undefined` for fewer than two. */
const commonAncestor = (nodes: readonly Container[]): Container | undefined => {
	if (nodes.length < 2) return undefined;
	const chain = (node: Container): Container[] => {
		const up: Container[] = [];
		for (let at: Container | null = node.parent; at; at = at.parent) up.push(at);
		return up;
	};
	return chain(nodes[0]).find((candidate) => nodes.every((node) => hasAncestor(node, candidate)));
};

const isHudSceneId = (id: string): boolean =>
	(CODED_HUD_SCENE_IDS as readonly string[]).includes(id) || id.startsWith('hud_');

/**
 * The extra readings of the determinism probe an info shot needs, and, as a side effect the
 * capture reads, the HUD containers kept on `globalThis.__IE_INFO_SHOT__` so the page can hide
 * them for one frame. Only called by the probe; no player build reaches it.
 */
export function infoShotProbe(scenes: readonly Scene[]): InfoShotProbe {
	try {
		const hud: Container[] = [];
		for (const scene of scenes) {
			if (!isHudSceneId(scene.id)) continue;
			for (const node of scene.nodes) {
				const container = resolveAnchor(node.id);
				if (container) hud.push(container);
			}
		}
		const readout = resolveAnchor('hud-win');
		if (readout) hud.push(readout);
		const root = commonAncestor(hud);
		const board = resolveAnchor(FLIGHT_BOARD_ANCHOR);
		if (root && board && !hasAncestor(board, root)) hud.push(root);
		(globalThis as { __IE_INFO_SHOT__?: { hud: Container[] } }).__IE_INFO_SHOT__ = { hud };
		const meters = configuredMeters().map((meter) => ({
			id: meter.id,
			level: meterLevelShown(meter.id),
			max: meterMax(meter.id),
		}));
		const { x: reels, y: rows } = boardDimensions();
		const cells: string[][] = [];
		for (let reel = 0; reel < reels; reel++) {
			const column: string[] = [];
			for (let row = 0; row < rows; row++)
				column.push(stateGame.board[reel]?.reelState.symbols[row + 1]?.rawSymbol.name ?? '');
			cells.push(column);
		}
		return {
			hud: hud.length,
			pots: pageRectOf(meters.map((meter) => resolveAnchor(meterAnchor(meter.id)))),
			respins: pageRectOf([resolveAnchor(RESPIN_COUNTER_ANCHOR)]),
			cells,
			rolling: stateGame.board.some(
				(reel) => reel.reelState.rolling || reel.reelState.motion !== 'stopped',
			),
			respin: {
				shown: stateRespinBoard.shown,
				held: stateRespinBoard.held.length,
				left: stateRespinBoard.counter.left,
				busy: Object.values(stateRespinBoard.heldState).some((state) => state !== HELD_REST),
			},
			meters,
		};
	} catch {
		return { hud: 0 };
	}
}
