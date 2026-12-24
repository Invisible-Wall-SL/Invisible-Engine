<script lang="ts">
	import { stockShelf } from '../game/packs.svelte';

	/**
	 * A pack game's place in the tree (`docs/design/pack-template.md` §4): mounted where the reel stack
	 * would be, it draws nothing. The shelf and the opening are the project's own screens; this only
	 * stocks the shelf once they and the flow are up. `Game.svelte` started the driver.
	 */
	$effect(() => stockShelf());
</script>
