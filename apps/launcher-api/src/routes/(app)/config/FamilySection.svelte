<script lang="ts">
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import { resolve } from '$app/paths';

	import {
		ARCADE_BODY_EDGES,
		PACK_FOILS,
		PACK_LIMITS,
		packDraft,
		resolveCard,
		ARCADE_FIXED_HZ_RANGE,
		DEFAULT_ARCADE_FIXED_HZ,
		DEFAULT_MATCH3_MIN_RUN,
		resolveFamily,
		resolveOutcome,
		type ArcadeZone,
		type ConfigFamily,
		type GameConfigDoc,
		type GameConfigIssue,
	} from 'game-config';
	import {
		addBody,
		addGoal,
		addZone,
		pairsText,
		removeBody,
		removeGoal,
		removeZone,
		scoreTableText,
		setBodyEdges,
		setBodyGround,
		setBodyOneWay,
		setBodyShape,
		setBodySize,
		setBodySolid,
		setBodyTags,
		setCardFirst,
		setCardResource,
		setCardRule,
		setCardTurnOrder,
		setFamily,
		setField,
		setFixedHz,
		setGoalField,
		setMinRun,
		setMoves,
		setOutcome,
		setPairs,
		setScoreTable,
		setStrip,
		setZoneField,
		setZoneRect,
		stripText,
	} from './familyDoc';
	import {
		addPackRarity,
		addPackTier,
		removePackRarity,
		removePackTier,
		setPackRarity,
		setPackText,
		setPackTier,
	} from './packDoc';
	import { askConfirm } from '$lib/dialogs.svelte';
	import { withProject } from '$lib/toolLinks';
	import { typed } from './bonusLabels';
	import { setPlayedOnline } from './onlineDoc';
	import { sheetLinksRemovedNote, sheetsRemovedNote } from './pageDoc';
	import OnlineSection from './OnlineSection.svelte';
	import PagedRows from './PagedRows.svelte';
	import SnapshotRows from './SnapshotRows.svelte';
	import ZoneArtSection from './ZoneArtSection.svelte';
	import { NO_RIGS, type ZoneArtProp, type ZoneArtRigs } from './zoneArtDoc';
	import ZoneMap from './ZoneMap.svelte';
	import { MAX_SEED } from '$lib/editor/generatedLevelCore';
	import {
		generatedZones,
		previewSeedOf,
		randomSeed,
		seedOf,
		zoneGenerator,
		zoneGroups,
		zoneMapArea,
		zoneRulesOf,
		type Rect,
	} from './zones';

	/**
	 * THE GAME FAMILY of `/config` (`docs/design/game-families.md` §2.1, §6.2): the family and
	 * outcome pickers, then the family's own block — the match-3 rules or the arcade play field. The
	 * page renders this only for a project that is not a slot, so a slot project's page is unchanged.
	 * Every input goes through `./familyDoc`, which writes what the normalizer stores and nothing
	 * else; the page's validator is the only judge of what is wrong.
	 */
	let {
		doc = $bindable(),
		gems,
		issuesFor,
		readOnly,
		projectKey,
		pickSheets = [],
		clips = [],
		rigs = NO_RIGS,
		props = [],
	}: {
		doc: GameConfigDoc;
		/** The symbols the strips deal — what a collect goal can name. */
		gems: string[];
		issuesFor: (prefix: string) => GameConfigIssue[];
		readOnly: boolean;
		/** The project the page edits: a link to another tool opens it there. */
		projectKey: string;
		/** The sheets a zone family's frame is picked from (the region picker's list). */
		pickSheets?: { key: string; name: string }[];
		/** The project's Flipbook clips a zone family may be drawn with. */
		clips?: { id: string; name: string; assetKey: string; firstFrame: string }[];
		/** The project's rigs a zone family may be drawn with, and their animations. */
		rigs?: ZoneArtRigs;
		/** The project's prop components a zone family may be drawn with. */
		props?: readonly ZoneArtProp[];
	} = $props();

	const FAMILY_LABELS: Record<ConfigFamily, string> = {
		slot: 'Slot — reels that spin',
		match3: 'Match-3 — swap gems to match runs',
		arcade: 'Arcade — a play field with moving objects',
		card: 'Card — a duel against the device',
		pack: 'Pack — sealed packs opened for a card',
	};

	const family = $derived(resolveFamily(doc));
	const outcome = $derived(resolveOutcome(doc));
	const minRun = $derived(doc.match3?.minRun ?? DEFAULT_MATCH3_MIN_RUN);
	const stripSets = $derived(Object.keys(doc.paddingReels));
	const bodies = $derived(Object.entries(doc.arcade?.bodies ?? {}));
	const characterCount = $derived(doc.arcade?.characters?.length ?? 0);
	const cardGame = $derived(resolveCard(doc));
	const pack = $derived(packDraft(doc.pack));
	const CARD_RULE_FIELDS = [
		['startHealth', 'Hero health', 1],
		['openingHand', 'Opening hand', 0],
		['handLimit', 'Hand limit', 1],
		['boardLimit', 'Board limit', 1],
		['deckSize', 'Deck size', 1],
		['maxCopies', 'Copies per deck', 1],
		['turnLimit', 'Turn limit', 1],
	] as const;
	const CARD_RESOURCE_FIELDS = [
		['start', 'Resource at start', 0],
		['perTurn', 'Resource per turn', 0],
		['max', 'Resource cap', 1],
	] as const;
	/** Leaving the arcade family removes its block, the characters in it and the sheets Invisible
	 *  Characters put on them: it asks first when the config holds any. */
	async function pickFamily(select: HTMLSelectElement) {
		const next = select.value as ConfigFamily;
		const sheets = family === 'arcade' && next !== 'arcade' ? sheetsRemovedNote(doc) : '';
		const ok =
			!sheets ||
			(await askConfirm({
				title: 'Leave the arcade family?',
				message: `The arcade block is removed from the config.${sheets}`,
				confirmLabel: 'Change family',
				danger: true,
			}));
		if (ok) setFamily(doc, next);
		else select.value = family;
	}
	/** Played online on adds an empty block; off asks first, as it removes the room, its rules, its
	 *  bots and each class's link to its character sheet. */
	async function togglePlayedOnline(box: HTMLInputElement) {
		if (box.checked) return setPlayedOnline(doc, true);
		const ok = await askConfirm({
			title: 'Stop playing online?',
			message: `The game's online room, its rules and its bots are removed from the config.${sheetLinksRemovedNote(doc)}`,
			confirmLabel: 'Stop playing online',
			danger: true,
		});
		if (ok) setPlayedOnline(doc, false);
		else box.checked = true;
	}
	let newBody = $state('');
	let newGoal = $state<'score' | 'collect'>('score');
	const zones = $derived(doc.arcade?.zones ?? []);
	/** A field generator makes each room's zones (`./zones`): the map previews the level a seed
	 *  makes, and what the config stores is a snapshot no room plays. */
	const generator = $derived(zoneGenerator(doc));
	let pickedSeed = $state<number>();
	const level = $derived(
		generator ? generatedZones(doc, generator, pickedSeed ?? previewSeedOf(doc)) : undefined,
	);
	function pickSeed(input: HTMLInputElement) {
		const seed = seedOf(input.value);
		if (seed === undefined) input.value = String(level?.seed ?? '');
		else pickedSeed = seed;
	}
	const editorHref = $derived(withProject(resolve('/editor'), projectKey));
	const zoneEdit = {
		rect: (index: number, rect: Rect) => setZoneRect(doc, index, rect),
		add: (rect: Rect) => addZone(doc, rect),
		remove: (index: number) => removeZone(doc, index),
		field: (index: number, field: keyof ArcadeZone, value: string) =>
			setZoneField(doc, index, field, value),
	};
	/** The play field is stored both sides or neither, so a side's change reads both boxes. */
	let fieldW = $state<HTMLInputElement>();
	let fieldH = $state<HTMLInputElement>();
	const typeField = () => setField(doc, typed(fieldW), typed(fieldH));
</script>

{#snippet issueList(prefix: string)}
	{#each issuesFor(prefix) as issue (issue.path + issue.message)}
		<p class="inline-issue {issue.severity}"><code>{issue.path}</code> — {issue.message}</p>
	{/each}
{/snippet}

<SectionCard scope="config" id="family" title="Game family">
	{#snippet info()}
		<p>
			What kind of game this is. A <strong>slot</strong> spins reels. A <strong>match-3</strong>
			board does not spin: the player swaps two gems, runs explode, the rest fall and refill. An
			<strong>arcade</strong> game is a play field of moving objects. A <strong>card</strong> game
			is a duel against the device. A <strong>pack</strong> game sells sealed packs that open to a card.
			The page shows only the sections the family uses.
		</p>
	{/snippet}
	<fieldset class="panel" disabled={readOnly}>
		<div class="row">
			<label
				>Family<select value={family} onchange={(e) => void pickFamily(e.currentTarget)}>
					{#each Object.entries(FAMILY_LABELS) as [id, label] (id)}
						<option value={id}>{label}</option>
					{/each}
				</select></label
			>
			{#if family === 'match3'}
				<label
					>Who decides the result<select
						value={outcome}
						onchange={(e) => setOutcome(doc, e.currentTarget.value === 'rules' ? 'rules' : 'rgs')}
					>
						<option value="rgs">The server (RGS) — real money</option>
						<option value="rules">The game's rules — free play, no money</option>
					</select></label
				>
			{:else if family === 'arcade' || family === 'card'}
				<label
					>Who decides the result<select value="rules" disabled>
						<option value="rules">The game's rules — free play, no money</option>
					</select></label
				>
			{:else if family === 'pack'}
				<label
					>Who decides the result<select value="rgs" disabled>
						<option value="rgs">The server (RGS) — real money</option>
					</select></label
				>
			{/if}
		</div>
		{#if family === 'pack'}
			<p class="note">
				The game server decides every opening and owns the card faces. This page holds only what the
				game shows: its shelf, its rarity ladder and its words.
			</p>
		{:else if family !== 'slot'}
			<p class="note">
				{#if outcome === 'rgs'}
					The server decides every gem that falls and every win; the player's moves only reveal
					them. The game has a stake, bet modes and a paytable.
				{:else}
					The game's own rules decide, and it has no wallet: no stake, no balance and no wins in
					money. Score, moves and goals are the game's own.
				{/if}
				{#if family === 'arcade'}
					An arcade game decided by the server is not built yet.
				{:else if family === 'card'}
					A card game is always decided by its own rules.
				{/if}
				It publishes to our test server; it is never built for a real-money delivery.
			</p>
		{/if}
	</fieldset>
	{@render issueList('family')}
	{@render issueList('outcome')}
</SectionCard>

{#if family === 'match3'}
	<SectionCard scope="config" id="match3" title="Match-3">
		{#snippet info()}
			<p>
				The board is the <strong>Grid</strong> above — its reels are the columns. A swap that lines
				up at least the <strong>minimum run</strong> of one gem in a row or a column matches. Each
				column's
				<strong>refill strip</strong> is the order new gems fall in from the top.
			</p>
		{/snippet}
		<fieldset class="panel" disabled={readOnly}>
			<div class="row">
				<label
					>Minimum run<input
						type="number"
						min="2"
						value={minRun}
						oninput={(e) => setMinRun(doc, e.currentTarget.value)}
					/></label
				>
				{#if outcome === 'rules'}
					<label
						>Moves per round<input
							type="number"
							min="1"
							value={doc.match3?.moves ?? ''}
							placeholder="no limit"
							oninput={(e) => setMoves(doc, e.currentTarget.value)}
						/></label
					>
					<label
						>Points per run<input
							class="wide"
							value={scoreTableText(doc)}
							placeholder="3:50, 4:120, 5:300"
							onchange={(e) => setScoreTable(doc, e.currentTarget.value)}
						/></label
					>
				{/if}
			</div>
			{#if outcome === 'rules'}
				<span class="legend">Goals <em>the round is won when every goal is met</em></span>
				{#if doc.match3?.goals?.length}
					<table class="tbl">
						<tbody>
							{#each doc.match3.goals as goal, index (index)}
								<tr>
									{#if goal.type === 'score'}
										<td>Score</td>
										<td
											><input
												type="number"
												min="1"
												value={goal.target}
												oninput={(e) => setGoalField(doc, index, 'target', e.currentTarget.value)}
											/> points</td
										>
									{:else}
										<td>Collect</td>
										<td
											><input
												type="number"
												min="1"
												value={goal.count}
												oninput={(e) => setGoalField(doc, index, 'count', e.currentTarget.value)}
											/>
											<select
												value={goal.symbol}
												onchange={(e) => setGoalField(doc, index, 'symbol', e.currentTarget.value)}
											>
												{#each gems.includes(goal.symbol) ? gems : [goal.symbol, ...gems] as gem (gem)}
													<option value={gem}>{gem}</option>
												{/each}
											</select></td
										>
									{/if}
									<td
										><button class="del" title="Remove" onclick={() => removeGoal(doc, index)}
											>×</button
										></td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
				<div class="row tight">
					<select bind:value={newGoal}>
						<option value="score">a score</option>
						<option value="collect">gems to collect</option>
					</select>
					<button
						class="small"
						disabled={newGoal === 'collect' && !gems.length}
						onclick={() => addGoal(doc, newGoal, gems[0] ?? '')}>Add goal</button
					>
				</div>
			{:else}
				<p class="note">
					The server sends the moves, and the paytable in <strong>Symbols</strong> prices a run, on the
					whole bet.
				</p>
			{/if}
			{#each stripSets as gameType (gameType)}
				<span class="legend">Refill strips <em>{gameType}</em></span>
				<div class="strips">
					{#each doc.paddingReels[gameType] as _strip, column (column)}
						<label class="inline"
							>Column {column + 1}<input
								class="strip"
								value={stripText(doc, gameType, column)}
								placeholder="A, B, C"
								onchange={(e) => setStrip(doc, gameType, column, e.currentTarget.value)}
							/></label
						>
					{/each}
				</div>
			{/each}
		</fieldset>
		{@render issueList('match3')}
		{@render issueList('numRows')}
	</SectionCard>
{/if}

{#if family === 'arcade'}
	<SectionCard scope="config" id="arcade" title="Arcade">
		{#snippet info()}
			<p>
				The <strong>play field</strong> is where objects move, in design pixels; left empty it is
				the screen. The game steps its motion a fixed number of times a second, so a replay is exact
				at any frame rate. A <strong>body</strong> gives a component a shape to collide with, and
				<strong>tags</strong> say what it is (<code>player</code>, <code>enemy</code>,
				<code>pickup</code>). <strong>Edges</strong> says what a body does at the field's edge: stop
				(<code>clamp</code>), come back on the far side (<code>wrap</code>) or leave (<code
					>pass</code
				>, which raises
				<em>Leave bounds</em>). Two tags in <strong>Collisions</strong>
				raise <em>Collide</em> when bodies carrying them touch; a <strong>zone</strong> raises
				<em>Enter zone</em> and <em>Leave zone</em>.
			</p>
		{/snippet}
		<div class="panel">
			<fieldset class="group" disabled={readOnly}>
				<div class="row">
					<label
						>Field width<input
							type="number"
							min="1"
							bind:this={fieldW}
							value={doc.arcade?.field?.w ?? ''}
							placeholder="screen"
							onchange={typeField}
						/></label
					>
					<label
						>Field height<input
							type="number"
							min="1"
							bind:this={fieldH}
							value={doc.arcade?.field?.h ?? ''}
							placeholder="screen"
							onchange={typeField}
						/></label
					>
					<label
						>Steps per second<input
							type="number"
							min={ARCADE_FIXED_HZ_RANGE.min}
							max={ARCADE_FIXED_HZ_RANGE.max}
							value={doc.arcade?.fixedHz ?? DEFAULT_ARCADE_FIXED_HZ}
							oninput={(e) => setFixedHz(doc, e.currentTarget.value)}
						/></label
					>
				</div>
				<span class="legend">Bodies <em>by component id</em></span>
				{#if bodies.length}
					<table class="tbl">
						<thead>
							<tr>
								<th>Component</th>
								<th>Shape</th>
								<th>Size</th>
								<th>Tags</th>
								<th>Edges</th>
								<th>Solid</th>
								<th title="A hopping character in the air passes over it">Ground</th>
								<th title="Stops a falling character from above only">One-way</th>
								<th></th>
							</tr>
						</thead>
						<tbody>
							{#each bodies as [id, body] (id)}
								<tr>
									<td><span class="chip">{id}</span></td>
									<td
										><select
											value={body.shape}
											onchange={(e) =>
												setBodyShape(
													doc,
													id,
													e.currentTarget.value === 'circle' ? 'circle' : 'box',
												)}
										>
											<option value="box">box</option>
											<option value="circle">circle</option>
										</select></td
									>
									<td>
										{#if body.shape === 'box'}
											<input
												type="number"
												min="1"
												value={body.w}
												title="width"
												oninput={(e) => setBodySize(doc, id, 'w', e.currentTarget.value)}
											/>
											×
											<input
												type="number"
												min="1"
												value={body.h}
												title="height"
												oninput={(e) => setBodySize(doc, id, 'h', e.currentTarget.value)}
											/>
										{:else}
											r
											<input
												type="number"
												min="1"
												value={body.r}
												title="radius"
												oninput={(e) => setBodySize(doc, id, 'r', e.currentTarget.value)}
											/>
										{/if}
									</td>
									<td
										><input
											class="wide"
											value={(body.tags ?? []).join(', ')}
											placeholder="enemy, pickup"
											onchange={(e) => setBodyTags(doc, id, e.currentTarget.value)}
										/></td
									>
									<td
										><select
											value={body.edges ?? 'clamp'}
											onchange={(e) => {
												const edges = ARCADE_BODY_EDGES.find((v) => v === e.currentTarget.value);
												if (edges) setBodyEdges(doc, id, edges);
											}}
										>
											{#each ARCADE_BODY_EDGES as edges (edges)}
												<option value={edges}>{edges}</option>
											{/each}
										</select></td
									>
									<td
										><input
											type="checkbox"
											checked={body.solid === true}
											onchange={(e) => setBodySolid(doc, id, e.currentTarget.checked)}
										/></td
									>
									<td
										><input
											type="checkbox"
											checked={body.ground === true}
											onchange={(e) => setBodyGround(doc, id, e.currentTarget.checked)}
										/></td
									>
									<td
										><input
											type="checkbox"
											checked={body.oneWay === true}
											disabled={body.solid === true}
											title={body.solid ? 'A solid body blocks from every side' : undefined}
											onchange={(e) => setBodyOneWay(doc, id, e.currentTarget.checked)}
										/></td
									>
									<td
										><button class="del" title="Remove" onclick={() => removeBody(doc, id)}
											>×</button
										></td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
				<div class="row tight">
					<input class="wide" placeholder="component id" bind:value={newBody} />
					<button
						class="small"
						disabled={!newBody.trim()}
						onclick={() => {
							addBody(doc, newBody);
							newBody = '';
						}}>Add body</button
					>
				</div>
				<label class="pairs"
					>Collisions <em>tag + tag, comma separated</em><input
						class="wide"
						value={pairsText(doc)}
						placeholder="player + hazard, player + pickup"
						onchange={(e) => setPairs(doc, e.currentTarget.value)}
					/></label
				>
			</fieldset>
			{#if level}
				<span class="legend"
					>Zones<InfoTip label="Made per room"
						>A field generator makes each room's field, zones and zone rules from the room's seed,
						so no room plays zones stored in the config. The map shows the level a seed makes, with
						the project's level overlays, exactly as a room makes it. Pin seeds and add or remove
						pieces in the Scene Editor's Generated level card.</InfoTip
					></span
				>
				<p class="status">
					Each room's <code>{generator}</code> makes its zones from its seed: seed {level.seed} makes
					{level.zones.length.toLocaleString('en')}.
					<!-- `editorHref` resolves the route; the rule cannot see through the project scope. -->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href={editorHref}>Levels in the Scene Editor</a>
				</p>
				<div class="chips">
					{#each zoneGroups(level.zones) as group (group.label)}
						<span class="chip" title="Zone ids that differ only in their numbers"
							>{group.label} × {group.count}</span
						>
					{/each}
				</div>
				<ZoneMap
					area={zoneMapArea(level.field, level.zones)}
					field={level.field}
					zones={level.zones}
					rules={level.rules}
				>
					{#snippet toolbar()}
						<label class="inline"
							>Seed<input
								type="number"
								min="0"
								max={MAX_SEED}
								value={level.seed}
								onchange={(e) => pickSeed(e.currentTarget)}
							/></label
						>
						<IconButton
							icon="reroll"
							label="A new random level"
							onclick={() => (pickedSeed = randomSeed())}
						/>
					{/snippet}
				</ZoneMap>
				{#if zones.length}
					<SnapshotRows
						items={zones}
						noun="zones"
						columns={['Zone', 'x', 'y', 'Width', 'Height']}
						cells={(z) => [z.id, String(z.x), String(z.y), String(z.w), String(z.h)]}
					/>
				{/if}
			{:else}
				<span class="legend">Zones <em>top-left corner and size, design px</em></span>
				<ZoneMap
					area={zoneMapArea(doc.arcade?.field, zones)}
					field={doc.arcade?.field}
					{zones}
					rules={zoneRulesOf(doc)}
					edit={readOnly ? undefined : zoneEdit}
				/>
				<PagedRows items={zones} noun="zones" text={(z) => z.id}>
					{#snippet rows(page)}
						<fieldset class="group" disabled={readOnly}>
							<table class="tbl">
								<thead>
									<tr>
										<th>Zone</th>
										<th>x</th>
										<th>y</th>
										<th>Width</th>
										<th>Height</th>
										<th></th>
									</tr>
								</thead>
								<tbody>
									{#each page as { item: zone, index: i } (i)}
										<tr>
											<td
												><input
													value={zone.id}
													onchange={(e) => setZoneField(doc, i, 'id', e.currentTarget.value)}
												/></td
											>
											{#each ['x', 'y', 'w', 'h'] as const as field (field)}
												<td
													><input
														type="number"
														value={zone[field]}
														onchange={(e) => setZoneField(doc, i, field, e.currentTarget.value)}
													/></td
												>
											{/each}
											<td
												><button class="del" title="Remove" onclick={() => removeZone(doc, i)}
													>×</button
												></td
											>
										</tr>
									{/each}
								</tbody>
							</table>
						</fieldset>
					{/snippet}
				</PagedRows>
				<fieldset class="group" disabled={readOnly}>
					<div class="row tight">
						<button class="small" onclick={() => addZone(doc)}>Add zone</button>
					</div>
				</fieldset>
			{/if}
			<fieldset class="group" disabled={readOnly}>
				<span class="legend"
					>Characters <em>what moves by itself, played or run by a brain</em></span
				>
				<p class="characters">
					{characterCount === 0
						? 'No characters yet.'
						: `${characterCount} character${characterCount === 1 ? '' : 's'}.`}
					<!-- The route is resolved; the rule cannot see through the project scope. -->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href={withProject(resolve('/characters'), projectKey)}>Edit in Invisible Characters</a>
				</p>
				<span class="legend">Online <em>rooms on the Invisible Game Server</em></span>
				<label class="inline"
					><input
						type="checkbox"
						checked={doc.arcade?.online !== undefined}
						onchange={(e) => void togglePlayedOnline(e.currentTarget)}
					/>Played online</label
				>
			</fieldset>
		</div>
		{#each issuesFor('arcade').filter((i) => !i.path.startsWith('arcade.online') && !i.path.startsWith('arcade.zoneArt')) as issue (issue.path + issue.message)}
			<p class="inline-issue {issue.severity}"><code>{issue.path}</code> — {issue.message}</p>
		{/each}
	</SectionCard>
	{#if level || zones.length || doc.arcade?.zoneArt}
		<ZoneArtSection
			bind:doc
			zones={level?.zones ?? zones}
			{generator}
			{readOnly}
			{pickSheets}
			{clips}
			{rigs}
			{props}
			{projectKey}
			{issuesFor}
		/>
	{/if}
	{#if doc.arcade?.online}
		<OnlineSection
			bind:doc
			online={doc.arcade.online}
			{issuesFor}
			{readOnly}
			{projectKey}
			{level}
			{editorHref}
		/>
	{/if}
{/if}

{#if family === 'card'}
	<SectionCard scope="config" id="cardGame" title="Card game">
		{#snippet info()}
			<p>
				One player duels an AI on the device. Each side has a fixed <strong>deck</strong>, a hand, a
				board of units, a hero with <strong>health</strong> and a <strong>resource</strong> that
				grows each turn and pays for cards. The second player draws one card more than the opening
				hand. A turn plays cards first and attacks after, unless <strong>Turn order</strong> lets them
				mix.
			</p>
		{/snippet}
		<fieldset class="panel" disabled={readOnly}>
			<div class="row">
				{#each CARD_RULE_FIELDS as [key, label, min] (key)}
					<label
						>{label}<input
							type="number"
							{min}
							value={cardGame.rules[key]}
							oninput={(e) => setCardRule(doc, key, e.currentTarget.value)}
						/></label
					>
				{/each}
			</div>
			<div class="row">
				{#each CARD_RESOURCE_FIELDS as [key, label, min] (key)}
					<label
						>{label}<input
							type="number"
							{min}
							value={cardGame.rules.resource[key]}
							oninput={(e) => setCardResource(doc, key, e.currentTarget.value)}
						/></label
					>
				{/each}
				<label
					>Who goes first<select
						value={cardGame.rules.first}
						onchange={(e) => setCardFirst(doc, e.currentTarget.value as 'player' | 'ai' | 'random')}
					>
						<option value="random">Random</option>
						<option value="player">The player</option>
						<option value="ai">The AI</option>
					</select></label
				>
				<label
					>Turn order<select
						value={cardGame.rules.turnOrder}
						onchange={(e) =>
							setCardTurnOrder(doc, e.currentTarget.value === 'mixed' ? 'mixed' : 'strict')}
					>
						<option value="strict">Play, then attack</option>
						<option value="mixed">Play and attack in any order</option>
					</select></label
				>
			</div>
			<span class="legend">Cards and decks</span>
			<p class="characters">
				{cardGame.library.length} card{cardGame.library.length === 1 ? '' : 's'}, {cardGame.decks
					.length} deck{cardGame.decks.length === 1 ? '' : 's'}.
				<a href={resolve('/cards')}>Edit in Invisible Card Library</a>
			</p>
		</fieldset>
		{@render issueList('card')}
	</SectionCard>
{/if}

{#if family === 'pack'}
	<SectionCard scope="config" id="packGame" title="Pack game">
		{#snippet info()}
			<p>
				The <strong>shelf</strong> is the price tiers of pack on offer, cheapest first. A won pack
				is always of a dearer tier, so every tier needs its own price. The
				<strong>rarity ladder</strong>
				runs from the lowest rarity to the highest: an opening climbs it one step at a time up to the
				card's own rarity, and the foil is what the card's face shines with.
			</p>
		{/snippet}
		<fieldset class="panel" disabled={readOnly}>
			<div class="row">
				<label
					>Title<input
						value={pack.title}
						maxlength={PACK_LIMITS.text}
						onchange={(e) => setPackText(doc, 'title', e.currentTarget.value)}
					/></label
				>
				<label
					>Line under the title<input
						value={pack.eyebrow}
						onchange={(e) => setPackText(doc, 'eyebrow', e.currentTarget.value)}
					/></label
				>
				<label
					>Currency<input
						value={pack.currency}
						maxlength="3"
						size="4"
						onchange={(e) => setPackText(doc, 'currency', e.currentTarget.value)}
					/></label
				>
				<label
					>Locale<input
						value={pack.locale}
						size="8"
						onchange={(e) => setPackText(doc, 'locale', e.currentTarget.value)}
					/></label
				>
			</div>
			<span class="legend">Shelf</span>
			<table class="tbl">
				<thead>
					<tr><th>Id</th><th>Name</th><th>Price</th><th>Colour</th><th>Tagline</th><th></th></tr>
				</thead>
				<tbody>
					{#each pack.tiers as tier, index (tier.id)}
						<tr>
							<td><code>{tier.id}</code></td>
							<td
								><input
									value={tier.name}
									aria-label="Name of {tier.id}"
									onchange={(e) => setPackTier(doc, index, 'name', e.currentTarget.value)}
								/></td
							>
							<td
								><input
									type="number"
									min="0"
									step="any"
									value={tier.price}
									aria-label="Price of {tier.id}"
									onchange={(e) => setPackTier(doc, index, 'price', e.currentTarget.value)}
								/></td
							>
							<td
								><input
									type="color"
									value={tier.color}
									aria-label="Colour of {tier.id}"
									onchange={(e) => setPackTier(doc, index, 'color', e.currentTarget.value)}
								/></td
							>
							<td
								><input
									value={tier.tagline ?? ''}
									aria-label="Tagline of {tier.id}"
									onchange={(e) => setPackTier(doc, index, 'tagline', e.currentTarget.value)}
								/></td
							>
							<td
								><button
									class="del"
									title="Remove"
									disabled={pack.tiers.length <= 1}
									onclick={() => removePackTier(doc, index)}>×</button
								></td
							>
						</tr>
					{/each}
				</tbody>
			</table>
			<button
				class="small"
				disabled={pack.tiers.length >= PACK_LIMITS.tiers}
				onclick={() => addPackTier(doc)}>Add a tier</button
			>
			<span class="legend">Rarity ladder</span>
			<table class="tbl">
				<thead>
					<tr><th>Id</th><th>Label</th><th>Colour</th><th>Foil</th><th>Glow</th><th></th></tr>
				</thead>
				<tbody>
					{#each pack.rarities as rarity, index (rarity.id)}
						<tr>
							<td><code>{rarity.id}</code></td>
							<td
								><input
									value={rarity.label}
									aria-label="Label of {rarity.id}"
									onchange={(e) => setPackRarity(doc, index, 'label', e.currentTarget.value)}
								/></td
							>
							<td
								><input
									type="color"
									value={rarity.color}
									aria-label="Colour of {rarity.id}"
									onchange={(e) => setPackRarity(doc, index, 'color', e.currentTarget.value)}
								/></td
							>
							<td
								><select
									value={rarity.foil}
									aria-label="Foil of {rarity.id}"
									onchange={(e) => setPackRarity(doc, index, 'foil', e.currentTarget.value)}
								>
									{#each PACK_FOILS as foil (foil)}
										<option value={foil}>{foil}</option>
									{/each}
								</select></td
							>
							<td
								><input
									type="number"
									min="0"
									max="1"
									step="0.05"
									value={rarity.glow}
									aria-label="Glow of {rarity.id}"
									onchange={(e) => setPackRarity(doc, index, 'glow', e.currentTarget.value)}
								/></td
							>
							<td
								><button
									class="del"
									title="Remove"
									disabled={pack.rarities.length <= 1}
									onclick={() => removePackRarity(doc, index)}>×</button
								></td
							>
						</tr>
					{/each}
				</tbody>
			</table>
			<button
				class="small"
				disabled={pack.rarities.length >= PACK_LIMITS.rarities}
				onclick={() => addPackRarity(doc)}>Add a rarity</button
			>
		</fieldset>
		{@render issueList('pack')}
	</SectionCard>
{/if}

<style>
	.note {
		margin: 8px 0 0;
		font-size: 11px;
		color: #6f6f7d;
		line-height: 1.5;
		max-width: 900px;
	}
	.panel {
		min-width: 0;
		margin: 0 0 12px;
		border: 1px solid #1c1c24;
		border-left: 3px solid #7ee0c0;
		border-radius: 10px;
		padding: 12px;
		background: #0e0e14;
	}
	fieldset.group {
		min-width: 0;
		margin: 0;
		border: 0;
		padding: 0;
	}
	.status {
		margin: 0 0 6px;
		font-size: 12px;
		color: #b9b9c4;
	}
	.status a {
		margin-left: 8px;
		color: #7ee0c0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 6px;
		margin: 0 0 8px;
	}
	.legend {
		display: block;
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #8b8b98;
		margin: 12px 0 6px;
	}
	.legend em {
		font-style: normal;
		text-transform: none;
		letter-spacing: 0;
		color: #6f6f7d;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		align-items: flex-end;
		margin-bottom: 6px;
	}
	.row.tight {
		gap: 8px 12px;
		align-items: center;
	}
	.strips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 14px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #8b8b98;
	}
	label.pairs {
		margin-top: 12px;
	}
	.characters {
		margin: 0;
		font-size: 12px;
		color: #c8c8d4;
	}
	.characters a {
		margin-left: 8px;
		color: #7ee0c0;
	}
	label.pairs em {
		font-style: normal;
		text-transform: none;
		letter-spacing: 0;
		color: #6f6f7d;
	}
	label.inline {
		flex-direction: row;
		align-items: center;
		gap: 6px;
	}
	input,
	select {
		background: #101017;
		border: 1px solid #26262f;
		border-radius: 6px;
		color: #e8e8ee;
		padding: 6px 8px;
		font-size: 13px;
		font-family: inherit;
		box-sizing: border-box;
	}
	input:focus,
	select:focus {
		outline: none;
		border-color: #7ee0c0;
	}
	input[type='number'] {
		width: 90px;
	}
	input.wide {
		width: 160px;
	}
	input.strip {
		width: 200px;
	}
	input[type='checkbox'] {
		width: auto;
		margin: 0;
	}
	.tbl {
		border-collapse: collapse;
		margin-bottom: 6px;
	}
	.tbl th {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #8b8b98;
		padding: 4px 8px;
		text-align: left;
		border-bottom: 1px solid #1c1c24;
	}
	.tbl td {
		padding: 4px 8px;
		border-bottom: 1px solid #16161d;
		vertical-align: middle;
		font-size: 12px;
		color: #b9b9c4;
	}
	button.small {
		background: #1b2a24;
		border: 1px solid #2f4a3f;
		color: #7ee0c0;
		border-radius: 6px;
		padding: 4px 10px;
		font-size: 11px;
		cursor: pointer;
	}
	.del {
		background: none;
		border: none;
		color: #8b8b98;
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
		padding: 0 4px;
	}
	.del:hover:not(:disabled) {
		color: #7ee0c0;
	}
	.chip {
		font-family: ui-monospace, monospace;
		font-size: 11px;
		padding: 2px 8px;
		border-radius: 999px;
		border: 1px solid #26262f;
		background: #14141b;
		color: #7ee0c0;
		white-space: nowrap;
	}
	.inline-issue {
		margin: 8px 0 0;
		font-size: 12px;
	}
	.inline-issue.error {
		color: #e09090;
	}
	.inline-issue.warning {
		color: #d3b483;
	}
</style>
