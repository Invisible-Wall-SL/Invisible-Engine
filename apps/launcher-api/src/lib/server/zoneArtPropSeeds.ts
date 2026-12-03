import { resolveComponentClosure, type ComponentDef } from 'engine-layout';
import { zoneArtComponentRoots, type GameConfigDoc } from 'game-config';

import type { LoadComponent } from './zoneArtProps';

/**
 * THE SHIP STEP (§6 step 4): what the bundle's component closure is seeded with for the zone art's
 * prop components, which no scene places, and the exact versions the game config pins them at,
 * shipped beside the latest so the room draws the version its collider was compiled from. Each
 * pinned root's closure is resolved as a placed instance's is (`resolveComponentClosure` over its
 * nodes): every id it names (its piece defs) seeds the bundle's walk, and draws its latest def.
 */
export async function zoneArtPropSeeds(
	gameConfig: GameConfigDoc | null | undefined,
	load: LoadComponent,
): Promise<{ ids: string[]; pinned: ComponentDef[] }> {
	if (!gameConfig) return { ids: [], pinned: [] };
	const ids = new Set<string>();
	const pinned: ComponentDef[] = [];
	for (const root of zoneArtComponentRoots(gameConfig)) {
		ids.add(root.component);
		const def = await load(root.component, root.version);
		if (!def) continue;
		pinned.push(def);
		const closure = await resolveComponentClosure(def.root.children, (id) => load(id));
		for (const id of Object.keys(closure)) ids.add(id);
	}
	return { ids: [...ids], pinned };
}
