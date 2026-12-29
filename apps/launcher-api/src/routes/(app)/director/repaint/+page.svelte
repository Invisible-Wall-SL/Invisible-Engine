<script lang="ts">
	import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import {
		resolveBucketBox,
		resolveComponentParams,
		type ComponentDef,
		type LayoutNode,
		type LayoutType,
		type Scene,
	} from 'engine-layout';
	import CanvasModeBar from '$lib/CanvasModeBar.svelte';
	import ConfirmDialog from '$lib/ConfirmDialog.svelte';
	import { registerCustomElementFx } from '$lib/customElementFx.svelte';
	import {
		MAX_REPAINT_NOTE,
		REASONS,
		MAX_REPAINT_STYLES,
		buildRepaintModel,
		elementIdOf,
		nodeKey,
		ownerKey,
		pictureStyleOf,
		repaintElements,
		splitElement,
		stateOf,
		type RepaintArt,
		type RepaintDoc,
		type RepaintElement,
		type RepaintElementChoice,
		type RepaintState,
		type RepaintStyle,
	} from '$lib/repaint';
	import {
		same,
		shownAll,
		shownFonts,
		shownPictures,
		type RepaintApplied,
	} from '$lib/repaintApply';
	import { BOARD_LOOK_WORDS } from '$lib/board/boardDoc';
	import { heldBoardPictures, newBoardPictures } from '$lib/repaintBoard';
	import { CARD_OWNER, CARD_PAGE } from '$lib/repaintCards';
	import type { FontClass, FontLook } from '$lib/repaintFonts';
	import {
		MAX_PAINT_BATCH,
		TOO_THIN,
		paintingNow,
		pickOf,
		recipeOf,
		triesOf,
		type RepaintPaint,
		type RepaintRecipe,
		type RepaintTry,
	} from '$lib/repaintPaint';
	import { SaveState } from '$lib/saveState.svelte';
	import SaveStatusBadge from '$lib/SaveStatusBadge.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import EditorCanvas from '../../editor/EditorCanvas.svelte';
	import {
		clearFontCatalogCache,
		fetchFontCatalog,
		type EditorFont,
	} from '../../editor/fonts.client';
	import { bindEditorProject } from '../../editor/editorProject.client';
	import { clearRegionCache } from '../../editor/editorRegions.client';
	import {
		SCREEN_NEST,
		componentEditorNest,
		type StagePicking,
	} from '../../editor/editorCanvas.helpers';
	import DirectorTabs from '../DirectorTabs.svelte';
	import CardsPage, { type CardTile } from './CardsPage.svelte';
	import FontPicker from './FontPicker.svelte';
	import PaintBar from './PaintBar.svelte';
	import PieceThumb from './PieceThumb.svelte';
	import StylePicker from './StylePicker.svelte';
	import TryStrip from './TryStrip.svelte';

	const { data } = $props();

	const AUTOSAVE_MS = 700;
	/** How often a running paint is asked for its pictures. */
	const COLLECT_MS = 4000;
	const COLOURS: Record<RepaintState, string> = {
		own: '#f5b95c',
		main: '#3ecf8e',
		unset: '#7f8ea3',
		leave: '#a06fd6',
		cannot: '#80808c',
	};
	const STATE_WORDS: Record<RepaintState, string> = {
		own: 'Own style',
		main: 'Main style',
		unset: 'No style yet',
		leave: 'Left as it is',
		cannot: 'Can’t be repainted',
	};
	const FONT_WORDS: Record<RepaintState, string> = {
		...STATE_WORDS,
		own: 'Own font',
		main: 'Main font',
		unset: 'No font yet',
	};
	const FONT_KINDS: [FontClass, string][] = [
		['big', 'Titles and numbers'],
		['small', 'Small text'],
	];
	/** The style pieces of a kind follow when they have none of their own, in words. */
	const sharedWords = (card: boolean): string =>
		card ? (doc.card ? 'Card style' : 'Main style') : doc.ui ? 'UI style' : 'Main style';
	/** A state in words; a piece that follows the shared style says which one that is. */
	const stateWords = (state: RepaintState, text = false, card = false): string =>
		text ? FONT_WORDS[state] : state === 'main' ? sharedWords(card) : STATE_WORDS[state];
	/** The legend and a page's bar, in this order. */
	const SHOWN: RepaintState[] = ['own', 'main', 'unset', 'leave'];

	bindEditorProject(untrack(() => data.stage.projectKey));
	registerCustomElementFx(untrack(() => data.stage.customElementFx));

	// ---------- what the game holds ----------

	const gameComponents = $derived(new Map(data.game.components.map((c) => [c.id, c])));
	/** What the canvas draws: the game's own, or the copy's. */
	const componentMap = $derived(new Map(data.stage.components.map((c) => [c.id, c])));
	const model = $derived(
		buildRepaintModel({
			scenes: data.game.doc.scenes,
			components: gameComponents,
			componentDefaults: data.game.componentDefaults,
			root: data.game.root,
			pack: data.game.pack,
			lights: new Set(data.lights),
		}),
	);

	interface Page {
		key: string;
		name: string;
		scene: Scene;
		/** A shared part's own page. */
		def?: ComponentDef;
		/** A pack game's wrappers and card back, which its config names and no screen holds. */
		cards?: true;
	}
	const canPaint = (ref: string) => !model.pieces.get(ref)?.reason;
	const hasPieces = (key: string) => (model.pages.get(key)?.length ?? 0) > 0;
	const screens = $derived<Page[]>(
		data.stage.doc.scenes
			.map((scene) => ({
				key: ownerKey({ kind: 'screen', id: scene.id }),
				name: scene.name || scene.id,
				scene,
			}))
			.filter((p) => hasPieces(p.key)),
	);
	const parts = $derived<Page[]>(
		data.stage.components
			.map((def) => ({
				key: ownerKey({ kind: 'component', id: def.id }),
				name: def.name,
				def,
				scene: {
					id: 's_component',
					name: def.name,
					nodes: def.root.children,
					space: def.space ?? 'game',
				},
			}))
			.filter((p) => model.pages.get(p.key)?.some(canPaint))
			.sort((a, b) => a.name.localeCompare(b.name)),
	);

	/** The screen with the most to paint: a game's first ones are often only its loading bar and
	 *  its background. */
	const firstPage = $derived.by(() => {
		const count = ({ scene }: Page) =>
			nodesOf(scene.nodes).filter(
				(n) =>
					n.kind !== 'container' &&
					model.reach.get(nodeKey({ kind: 'screen', id: scene.id }, n.id))?.some(canPaint),
			).length;
		const played = screens.filter(
			(p) =>
				p.scene.role !== 'loading' &&
				p.scene.space !== 'background' &&
				!p.scene.behindReels &&
				count(p) > 0,
		);
		return (played.length ? played : screens).reduce<Page | undefined>(
			(best, p) => (!best || count(p) > count(best) ? p : best),
			undefined,
		);
	});

	const cardsPage = $derived<Page | null>(
		hasPieces(CARD_PAGE)
			? {
					key: CARD_PAGE,
					name: CARD_OWNER.name,
					cards: true,
					scene: { id: 's_cards', name: CARD_OWNER.name, nodes: [] },
				}
			: null,
	);

	let pageKey = $state('');
	const page = $derived(
		[...screens, ...parts, ...(cardsPage ? [cardsPage] : [])].find((p) => p.key === pageKey) ??
			firstPage,
	);
	const pageOwner = $derived(
		page?.cards
			? CARD_OWNER
			: page?.def
				? ({ kind: 'component', id: page.def.id } as const)
				: ({ kind: 'screen', id: page?.scene.id ?? '' } as const),
	);

	// ---------- the choices ----------

	let doc = $state(untrack(() => structuredClone(data.repaint.doc)));
	let copyKey = $state(untrack(() => data.copyKey));
	const readOnly = $derived(!copyKey && !data.canCopy);
	const elements = $derived(repaintElements(model, doc.alone));

	const api = (path = '') =>
		`/api/director/repaint${path}?project=${encodeURIComponent(data.projectKey)}`;
	const urlOf = (style: RepaintStyle) => `${api('/style')}&id=${style.id}`;

	async function call<T>(url: string, init: RequestInit): Promise<{ conflict: boolean; body: T }> {
		const res = await fetch(url, init);
		const body = (await res.json().catch(() => ({}))) as T & {
			message?: string;
			error?: string;
		};
		const conflict = body.error === 'conflict';
		if (!res.ok && !conflict) {
			throw new Error(body.message ?? `The server answered ${res.status}.`);
		}
		return { conflict, body };
	}

	async function ensureCopy(): Promise<void> {
		if (copyKey) return;
		copyKey = (await call<{ copyKey: string }>(api(), { method: 'POST' })).body.copyKey;
	}

	/** The write in flight: an upload waits for it, since both move the doc's version. */
	let writing: Promise<unknown> = Promise.resolve();
	let uploading = $state(false);

	const save = new SaveState({
		autosaveMs: AUTOSAVE_MS,
		initialEtag: untrack(() => data.repaint.etag),
		canAutosave: () => !uploading,
		blockWhen: () => readOnly,
		conflictMessage: 'Someone else changed this repaint. Reload to see their choices.',
		save: ({ baseEtag }) => {
			const attempt = (async () => {
				await ensureCopy();
				const { conflict, body } = await call<{ etag: string | null }>(api(), {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ doc: $state.snapshot(doc), baseEtag }),
				});
				return conflict
					? ({ ok: false, reason: 'conflict' } as const)
					: ({ ok: true, etag: body.etag } as const);
			})();
			writing = attempt.catch(() => undefined);
			return attempt;
		},
	});

	function adopt(): void {
		save.cancelAutosave();
		doc = structuredClone(data.repaint.doc);
		copyKey = data.copyKey;
		save.setDirty(false);
		save.adoptEtag(data.repaint.etag);
	}

	async function reload(): Promise<void> {
		await invalidateAll();
		adopt();
	}

	/** Another game loads the whole page, as the canvas keeps the art of the one it opened with. */
	async function openGame(key: string): Promise<void> {
		if (save.dirty && !save.blocked) await save.save();
		location.assign(`${resolve('/(app)/director/repaint')}?project=${encodeURIComponent(key)}`);
	}

	let leaving = false;
	beforeNavigate((nav) => {
		if (leaving || !save.dirty || save.blocked) return;
		nav.cancel();
		if (nav.willUnload || !nav.to) return;
		const { url } = nav.to;
		void save.save().then((saved) => {
			if (!saved) return;
			leaving = true;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the link that was followed
			void goto(url).finally(() => (leaving = false));
		});
	});

	// ---------- picking ----------

	/** The pieces picked, by ref: which element each belongs to can change under them. */
	let picked = $state<string[]>([]);
	/** Pieces under the last click that lie behind the picked ones. */
	let behind = $state<string[]>([]);
	let choosingOwn = $state(false);

	function pick(refs: string[], under: string[] = []): void {
		picked = refs;
		behind = under;
		choosingOwn = false;
		choosingFont = false;
	}
	const clearPick = () => pick([]);

	const elementsOf = (refs: readonly string[]): RepaintElement[] => {
		const ids = refs.flatMap((ref) => {
			const piece = model.pieces.get(ref);
			return piece ? [elementIdOf(piece, doc.alone)] : [];
		});
		return [...new Set(ids)].flatMap((id) => elements.get(id) ?? []);
	};
	const pickedElements = $derived(elementsOf(picked));
	const paintable = $derived(pickedElements.filter((e) => !e.reason));
	const art = $derived(paintable.filter((e) => !e.text));
	const texts = $derived(paintable.filter((e) => e.text));
	/** The parts that can't be painted are listed only when nothing else was picked. */
	const listed = $derived(paintable.length ? paintable : pickedElements);
	const behindElements = $derived(
		elementsOf(behind).filter((e) => !e.reason && !listed.some((l) => l.id === e.id)),
	);

	const reachOf = (nodeId: string) => model.reach.get(nodeKey(pageOwner, nodeId)) ?? [];

	const onPick: StagePicking['onPick'] = (nodeIds, { additive, box, opened }) => {
		const top = nodeIds.find((id) => reachOf(id).some(canPaint)) ?? nodeIds[0];
		if (opened && top) {
			const def = componentMap.get(placedComponent(top) ?? '');
			const target = def && parts.find((p) => p.def?.id === def.id);
			if (target) {
				openPage(target.key);
				return;
			}
		}
		const refs = box ? nodeIds.flatMap(reachOf).filter(canPaint) : top ? reachOf(top) : [];
		if (!additive) {
			pick([...new Set(refs)], box ? [] : nodeIds.filter((id) => id !== top).flatMap(reachOf));
			return;
		}
		const remove = !box && refs.length > 0 && refs.every((ref) => picked.includes(ref));
		pick(
			remove
				? picked.filter((ref) => !refs.includes(ref))
				: [...new Set([...picked, ...refs.filter(canPaint)])],
		);
	};

	function nodesOf(nodes: readonly LayoutNode[]): LayoutNode[] {
		return nodes.flatMap((n) => (n.kind === 'container' ? [n, ...nodesOf(n.children)] : [n]));
	}
	const pageNodes = $derived(page ? nodesOf(page.scene.nodes) : []);
	const placedComponent = (id: string): string | undefined => {
		const node = pageNodes.find((n) => n.id === id);
		return node?.kind === 'componentInstance' || node?.kind === 'repeater'
			? node.componentId
			: undefined;
	};

	function openPage(key: string): void {
		pageKey = key;
		clearPick();
	}

	const marks = $derived.by(() => {
		const chosen = new Set(listed.map((e) => e.id));
		return new Map(
			pageNodes.flatMap((node) => {
				const inside = elementsOf(reachOf(node.id));
				const selected = inside.some((e) => chosen.has(e.id));
				const states = new Set(inside.map((e) => stateOf(e, doc)));
				const state = SHOWN.find((s) => states.has(s)) ?? (selected ? 'cannot' : undefined);
				return state ? [[node.id, { color: COLOURS[state], selected }] as const] : [];
			}),
		);
	});
	const picking = $derived<StagePicking>({ marks, onPick });

	// ---------- changing a choice ----------

	function choose(
		of: readonly RepaintElement[],
		change: (choice: RepaintElementChoice) => void,
	): void {
		for (const { id } of of) {
			const choice = { ...doc.elements[id] };
			change(choice);
			if (Object.keys(choice).length) doc.elements[id] = choice;
			else delete doc.elements[id];
		}
		save.markDirty();
	}

	/** What the picked elements agree on; undefined where they differ. */
	function shared<T>(
		of: readonly RepaintElement[],
		read: (element: RepaintElement) => T,
	): T | undefined {
		const values = new Set(of.map(read));
		return values.size === 1 ? [...values][0] : undefined;
	}
	const mode = $derived(
		choosingOwn
			? 'own'
			: shared(art, (e) => {
					const state = stateOf(e, doc);
					return state === 'unset' ? 'main' : state;
				}),
	);
	const ownStyle = $derived(shared(art, (e) => doc.elements[e.id]?.style ?? null) ?? null);
	const note = $derived(shared(art, (e) => doc.elements[e.id]?.note ?? '') ?? '');

	/** What the picked pieces follow without a style of their own. */
	const sharedLabel = $derived(shared(art, (e) => sharedWords(!!e.card)) ?? 'The shared style');

	function setMode(next: 'main' | 'own' | 'leave'): void {
		choosingOwn = next === 'own';
		if (next === 'own') return;
		const showsMore = art.some(
			(e) => pickOf(paint, model, e) && (stateOf(e, doc) === 'leave') !== (next === 'leave'),
		);
		choose(art, (choice) => {
			delete choice.style;
			if (next === 'leave') choice.leave = true;
			else delete choice.leave;
		});
		if (showsMore) void act({ action: 'apply' });
	}

	function setOwn(id: string): void {
		choose(art, (choice) => {
			choice.style = id;
			delete choice.leave;
		});
		choosingOwn = false;
	}

	function setNote(text: string): void {
		choose(art, (choice) => {
			if (text) choice.note = text;
			else delete choice.note;
		});
	}

	/** The one picked element's look-alikes: every piece drawn the same way, split off or not. */
	const alikeOf = (of: readonly RepaintElement[]) => {
		if (of.length !== 1) return null;
		const [element] = of;
		const look = model.pieces.get(element.refs[0])?.look;
		if (!look) return null;
		const refs = [...model.pieces.values()].filter((p) => p.look === look).map((p) => p.ref);
		return refs.length > 1
			? { element, count: refs.length, together: !element.id.startsWith('one:') }
			: null;
	};
	const alike = $derived(alikeOf(art));
	const textAlike = $derived(alikeOf(texts));

	function setTogether(element: RepaintElement, together: boolean): void {
		const refs = picked.filter((ref) => element.refs.includes(ref));
		const next = splitElement(model, $state.snapshot(doc), refs, together);
		doc.elements = next.elements;
		doc.alone = next.alone;
		save.markDirty();
	}

	const uses = (element: RepaintElement) =>
		element.refs.reduce((sum, ref) => sum + (model.pieces.get(ref)?.uses ?? 0), 0);
	const boxOf = (element: RepaintElement) => model.pieces.get(element.refs[0]);
	/** Its art as the canvas's project names it: the copy holds the same pictures. */
	const artOf = (element: RepaintElement): RepaintArt | undefined => {
		const art = model.pieces.get(element.refs[0])?.art;
		const { root } = data.game;
		return art?.kind === 'picture' && art.assetKey.startsWith(root)
			? { ...art, assetKey: data.stage.root + art.assetKey.slice(root.length) }
			: art;
	};

	const tally = (key: string) => {
		const states = elementsOf(model.pages.get(key) ?? []).map((e) => stateOf(e, doc));
		return SHOWN.map((state) => ({ state, count: states.filter((s) => s === state).length }));
	};

	// ---------- fonts ----------

	let choosingFont = $state(false);
	let mainKind = $state<FontClass>('big');
	let matching = $state(false);
	/** The fonts of the project the canvas draws. */
	let catalog = $state.raw<EditorFont[]>([]);

	const fontMode = $derived(
		choosingFont
			? 'own'
			: shared(texts, (e) => {
					const state = stateOf(e, doc);
					return state === 'unset' ? 'main' : state;
				}),
	);
	const textKind = $derived(shared(texts, (e) => e.text));
	const ownFont = $derived(shared(texts, (e) => JSON.stringify(doc.elements[e.id]?.font ?? null)));
	/** The picture the picked words' own font is matched to. */
	const fontStyle = $derived(
		shared(texts, (e) => doc.elements[e.id]?.style ?? doc.main) ?? doc.main,
	);
	const looksOf = (style: string | null, kind: FontClass) =>
		(style && paint.fonts[style]?.[kind]) || [];

	/** Words of the game to show a font with. */
	function sampleOf(element: RepaintElement | undefined, kind: FontClass): string {
		const words = element && model.pieces.get(element.refs[0])?.art;
		const text = words?.kind === 'text' ? words.text.replace(/<[^>]*>/g, '').trim() : '';
		if (text && !text.includes('{')) return text.length > 14 ? `${text.slice(0, 13)}…` : text;
		return kind === 'big' ? 'WIN 1,250' : 'Total 12.50';
	}

	/** The copy follows a font as soon as it is picked. */
	async function showFonts(): Promise<void> {
		save.markDirty();
		if ((await act({ action: 'apply' })) && !data.after) await show('after');
	}

	function setMainFont(look: FontLook | null): void {
		doc.fonts[mainKind] = look;
		void showFonts();
	}

	function setFontMode(next: 'main' | 'own' | 'leave'): void {
		choosingFont = next === 'own';
		if (next === 'own') return;
		choose(texts, (choice) => {
			delete choice.style;
			delete choice.font;
			if (next === 'leave') choice.leave = true;
			else delete choice.leave;
		});
		void showFonts();
	}

	function setOwnFont(look: FontLook | null): void {
		choose(texts, (choice) => {
			if (look) choice.font = look;
			else delete choice.font;
			if (look) delete choice.leave;
			else choice.leave = true;
		});
		choosingFont = false;
		void showFonts();
	}

	function setFontStyle(id: string): void {
		choose(texts, (choice) => {
			choice.style = id;
		});
		choosingFont = true;
	}

	async function matchFonts(style: string): Promise<void> {
		matching = true;
		await act({ action: 'fonts', style });
		matching = false;
	}

	$effect(() => {
		void data.stage.projectKey;
		void redraw;
		let stopped = false;
		void fetchFontCatalog().then(({ fonts }) => {
			if (!stopped) catalog = fonts;
		});
		return () => (stopped = true);
	});

	// ---------- painting ----------

	let paint = $state.raw(untrack(() => data.paint));
	let working = $state(false);
	let paintError = $state('');
	/** Redraws the canvas after the copy's art changed. */
	let redraw = $state(0);
	let askOpenAi = $state(false);
	let openAiTicked = $state(false);

	const running = $derived(paintingNow(paint));
	const styleFor = (e: RepaintElement) => pictureStyleOf(doc, e);
	const styled = (e: RepaintElement) => !e.text && ['own', 'main'].includes(stateOf(e, doc));
	const isOld = (e: RepaintElement, entry: RepaintTry) =>
		entry.style !== styleFor(e) || entry.note !== (doc.elements[e.id]?.note?.trim() ?? '');
	/** It shows a picture of its style now, or somebody chose the original over the ones it has. */
	const isPainted = (e: RepaintElement) => {
		if (paint.picks[e.id] === null) return true;
		const pick = pickOf(paint, model, e);
		const entry = pick && triesOf(paint, model, e).find((t) => t.id === pick);
		return Boolean(entry && !isOld(e, entry));
	};
	const pageElements = $derived(page ? elementsOf(model.pages.get(page.key) ?? []) : []);
	const toPaint = $derived(art.filter(styled));
	const needsPaint = (e: RepaintElement) =>
		styled(e) && !isPainted(e) && paint.failed[e.id] !== TOO_THIN;
	const pageToPaint = $derived(pageElements.filter(needsPaint));
	/** Every page's, the open one's first. */
	const allToPaint = $derived([
		...pageToPaint,
		...[...elements.values()].filter((e) => needsPaint(e) && !pageToPaint.includes(e)),
	]);
	/** What the page shows that stays as it is, by reason, without touch areas and dots. */
	const pageLeft = $derived.by(() => {
		const shut = (page ? (model.pages.get(page.key) ?? []) : []).flatMap((ref) => {
			const { reason, label, width, height } = model.pieces.get(ref)!;
			const dot = width > 0 && Math.max(width, height) < 12;
			return reason && reason !== REASONS.touch && !dot ? [{ reason, label }] : [];
		});
		return [...new Set(shut.map((p) => p.reason))].map((reason) => ({
			reason,
			labels: [...new Set(shut.filter((p) => p.reason === reason).map((p) => p.label))],
		}));
	});

	const recipe = $derived(recipeOf(paint));
	const arrived = $derived(
		running
			? Object.entries(running.regions).filter(([region, { element }]) =>
					paint.tries[element]?.some((t) => t.id.startsWith(`${region}_`)),
				).length
			: 0,
	);
	const tryUrl = (id: string) => `${api('/try')}&id=${id}`;
	/** Everything the copy draws differently now, so a change to it redraws the canvas. */
	const shownOf = (p: RepaintPaint) => JSON.stringify([p.picks, p.dressed.length]);

	function adoptPaint(newer: RepaintPaint): void {
		const changed = shownOf(newer) !== shownOf(paint);
		paint = newer;
		if (changed && data.after) void redrawCopy();
	}

	async function redrawCopy(): Promise<void> {
		await invalidateAll();
		clearRegionCache();
		clearFontCatalogCache();
		redraw += 1;
	}

	/** One request about the paint, after the choices it reads are saved. */
	async function act(body: Record<string, unknown>): Promise<boolean> {
		if (working) return false;
		working = true;
		paintError = '';
		try {
			if (save.dirty && !(await save.save())) throw new Error('Your last change is not saved yet.');
			await ensureCopy();
			const answer = await call<{ paint: RepaintPaint }>(api('/paint'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body),
			});
			if (answer.conflict) throw new Error('Someone else changed this repaint. Reload the page.');
			adoptPaint(answer.body.paint);
			if (body.action === 'apply' && data.after) await redrawCopy();
			return true;
		} catch (e) {
			paintError = e instanceof Error ? e.message : 'That did not work.';
			return false;
		} finally {
			working = false;
		}
	}

	async function startPaint(what: 'picked' | 'page' | 'all'): Promise<void> {
		const elements = { picked: toPaint, page: pageToPaint, all: allToPaint }[what].slice(
			0,
			MAX_PAINT_BATCH,
		);
		if (!(await act({ action: 'start', elements: elements.map((e) => e.id) }))) return;
		const refused = elements.filter((e) => paint.failed[e.id]);
		if (!refused.length) return;
		const why = [...new Set(refused.map((e) => paint.failed[e.id]))].join(' ');
		paintError = `${refused.length} of ${elements.length} can’t be painted. ${why}`;
	}

	async function choosePicture(element: RepaintElement, id: string | null): Promise<void> {
		const done = await act({ action: 'pick', element: element.id, try: id });
		if (done && !data.after) await show('after');
	}

	async function setRecipe(recipe: RepaintRecipe): Promise<void> {
		if (await act({ action: 'recipe', recipe })) askOpenAi = false;
	}

	$effect(() => {
		const batch = running?.id;
		if (!batch) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const collect = async () => {
			try {
				const { body } = await call<{ paint: RepaintPaint }>(api('/paint'), {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ action: 'collect' }),
				});
				if (stopped) return;
				adoptPaint(body.paint);
				if (!paintingNow(body.paint)) {
					const ended = body.paint.batches.find((b) => b.id === batch);
					if (ended?.error) paintError = ended.error;
					if (ended?.status === 'done' && !data.after) await show('after');
					return;
				}
			} catch (e) {
				if (!stopped) paintError = e instanceof Error ? e.message : 'The paint was not read.';
			}
			if (!stopped) timer = setTimeout(collect, COLLECT_MS);
		};
		timer = setTimeout(collect, COLLECT_MS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	// ---------- the original game ----------

	let applied = $state.raw(untrack(() => data.game.applied));
	let asking = $state<'apply' | 'undo' | null>(null);
	let applyError = $state('');
	let applyNote = $state<{ text: string; left: string[] } | null>(null);

	const shown = $derived(shownAll(shownPictures(paint, model, doc), shownFonts(model, doc)));
	const shownIds = $derived(new Set(shown.map(([id]) => id)));
	/** The copy shows something else than the game got. */
	const canApply = $derived(!same(shown, applied?.shown ?? []));
	const gameName = $derived(
		data.games.find((g) => g.key === data.projectKey)?.name ?? data.projectKey,
	);

	function ask(what: 'apply' | 'undo'): void {
		applyError = '';
		asking = what;
	}

	async function changeGame(): Promise<void> {
		const undo = asking === 'undo';
		working = true;
		applyError = '';
		try {
			if (save.dirty && !(await save.save())) throw new Error('Your last change is not saved yet.');
			const { conflict, body } = await call<{ applied: RepaintApplied | null; left: string[] }>(
				api('/apply'),
				{ method: undo ? 'DELETE' : 'POST' },
			);
			if (conflict) throw new Error('Someone is saving this game right now. Try again.');
			applied = body.applied;
			applyNote = {
				text: undo
					? `${gameName} has its own art back.`
					: `The new art is on ${gameName}. Players see it once you publish it in Game Maker.`,
				left: body.left,
			};
			asking = null;
		} catch (e) {
			applyError = e instanceof Error ? e.message : 'That did not work.';
		} finally {
			working = false;
		}
	}

	// ---------- before and after ----------

	let switching = $state(false);

	/** The canvas draws the game, or its copy. The project in the link is the one drawn, since the
	 *  editor's art endpoints answer for the project that is open. */
	async function show(view: 'before' | 'after'): Promise<void> {
		if (!copyKey || switching || (view === 'after') === data.after) return;
		switching = true;
		try {
			const at = page?.key ?? '';
			const key = view === 'after' ? `${copyKey}&view=after` : data.projectKey;
			if (save.dirty) await save.save();
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus its query
			await goto(`${resolve('/(app)/director/repaint')}?project=${key}`, {
				replaceState: true,
				keepFocus: true,
				noScroll: true,
				invalidateAll: true,
			});
			bindEditorProject(data.stage.projectKey);
			registerCustomElementFx(data.stage.customElementFx);
			clearRegionCache();
			clearFontCatalogCache();
			pageKey = at;
			redraw += 1;
		} finally {
			switching = false;
		}
	}

	// ---------- cards and packs ----------

	const cardTiles = $derived<CardTile[]>(
		elementsOf(model.pages.get(CARD_PAGE) ?? []).map((element) => {
			const state = stateOf(element, doc);
			const piece = boxOf(element)!;
			const shows = data.after && shownIds.has(element.id) ? pickOf(paint, model, element) : null;
			return {
				ref: piece.ref,
				label: element.label,
				art: artOf(element),
				box: piece,
				painted: shows ? tryUrl(shows) : null,
				colour: COLOURS[state],
				state: element.reason ?? stateWords(state, false, true),
				selected: picked.includes(piece.ref),
			};
		}),
	);

	function pickCard(ref: string, additive: boolean): void {
		if (!additive) return pick([ref]);
		pick(picked.includes(ref) ? picked.filter((r) => r !== ref) : [...picked, ref]);
	}

	// ---------- style pictures ----------

	/** What a new picture is for. */
	type StyleUse = 'main' | 'ui' | 'card' | 'own' | 'font';
	let incoming = $state<{ file: File; url: string; to: StyleUse } | null>(null);
	let owned = $state(false);
	let uploadError = $state('');

	function offer(file: File, to: StyleUse): void {
		owned = false;
		uploadError = '';
		incoming = { file, url: URL.createObjectURL(file), to };
	}
	function closeUpload(): void {
		if (incoming) URL.revokeObjectURL(incoming.url);
		incoming = null;
	}

	async function upload(): Promise<void> {
		if (!incoming) return;
		uploading = true;
		uploadError = '';
		try {
			await writing;
			await ensureCopy();
			const form = new FormData();
			form.set('file', incoming.file);
			form.set('owned', owned ? '1' : '0');
			const { body } = await call<{
				id: string;
				etag: string | null;
				previousEtag: string | null;
				doc: { styles: RepaintStyle[] };
			}>(api('/style'), { method: 'POST', body: form });
			doc.styles = body.doc.styles;
			// Someone else's save landed in between: keep the old version, so the next save says so.
			if (body.previousEtag === save.etag) save.adoptEtag(body.etag);
			const { to } = incoming;
			closeUpload();
			if (to === 'main' || to === 'ui' || to === 'card') {
				doc[to] = body.id;
				save.markDirty();
			} else if (to === 'own') setOwn(body.id);
			else setFontStyle(body.id);
		} catch (e) {
			uploadError = e instanceof Error ? e.message : 'The picture was not added.';
		} finally {
			uploading = false;
			if (save.dirty) save.rearmAutosave();
		}
	}

	// ---------- the concept board ----------

	const boardHeld = $derived(heldBoardPictures(doc.styles));
	const boardNew = $derived(newBoardPictures(data.board, doc.styles));
	const boardUrl = (file: string) =>
		`/api/board/image/${file}?project=${encodeURIComponent(data.projectKey)}`;
	let askBoard = $state(false);
	let boardNote = $state('');

	function offerBoard(): void {
		owned = false;
		uploadError = '';
		askBoard = true;
	}

	async function useBoard(): Promise<void> {
		uploading = true;
		uploadError = '';
		try {
			await writing;
			if (save.dirty && !(await save.save())) throw new Error('Your last change is not saved yet.');
			await ensureCopy();
			const { conflict, body } = await call<{
				doc: RepaintDoc;
				etag: string | null;
				added: number;
				left: number;
			}>(api('/board'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ owned }),
			});
			if (conflict) throw new Error('Someone is changing this repaint right now. Try again.');
			doc = body.doc;
			save.adoptEtag(body.etag);
			boardNote = body.left
				? `${body.left === 1 ? '1 picture was' : `${body.left} pictures were`} left out: its file is gone or can’t be read, it is over 20 MB, or the repaint already holds ${MAX_REPAINT_STYLES} pictures.`
				: '';
			askBoard = false;
		} catch (e) {
			uploadError = e instanceof Error ? e.message : 'The pictures were not brought in.';
			// Some pictures may be in already: show them, and work on the version they left.
			if (copyKey && !save.dirty) await reload().catch(() => undefined);
		} finally {
			uploading = false;
		}
	}

	let removing = $state<RepaintStyle | null>(null);
	/** What follows the picture that is about to go. */
	const removeMessage = $derived.by(() => {
		if (!removing) return '';
		const { id } = removing;
		const own = Object.values(doc.elements).filter((choice) => choice.style === id).length;
		const shared = doc.ui && doc.ui !== id ? 'UI' : 'main';
		const parts = [
			doc.main === id && !doc.ui
				? 'It is the main style, so pick or add another one before you paint more.'
				: '',
			doc.ui === id
				? doc.main
					? 'It is the UI style, so buttons and panels will follow the main one.'
					: 'It is the UI style, so pick or add another one before you paint more.'
				: '',
			doc.card === id
				? doc.main && doc.main !== id
					? 'It is the card style, so packs and the card back will follow the main one.'
					: 'It is the card style, so pick or add another one before you paint more cards.'
				: '',
			own
				? own === 1
					? `1 element has it as its own style and will follow the ${shared} one.`
					: `${own} elements have it as their own style and will follow the ${shared} one.`
				: '',
			'Art that is already painted stays.',
		];
		return parts.filter(Boolean).join(' ');
	});

	function askRemove(style: RepaintStyle): void {
		uploadError = '';
		removing = style;
	}

	async function removeStyle(): Promise<void> {
		if (!removing) return;
		uploading = true;
		uploadError = '';
		try {
			await writing;
			if (save.dirty && !(await save.save())) throw new Error('Your last change is not saved yet.');
			const { conflict, body } = await call<{ doc: RepaintDoc; etag: string | null }>(
				urlOf(removing),
				{ method: 'DELETE' },
			);
			if (conflict) throw new Error('Someone is changing this repaint right now. Try again.');
			doc = body.doc;
			save.adoptEtag(body.etag);
			choosingOwn = false;
			removing = null;
		} catch (e) {
			uploadError = e instanceof Error ? e.message : 'The picture was not removed.';
		} finally {
			uploading = false;
		}
	}

	// ---------- the stage ----------

	let layoutType = $state<LayoutType>(untrack(() => data.layoutProfile.fallbackBucketId));
	const buckets = $derived(data.layoutProfile.buckets);
	const shownLayout = $derived(
		buckets.some((b) => b.id === layoutType) ? layoutType : data.layoutProfile.fallbackBucketId,
	);
	const frame = $derived(resolveBucketBox(data.layoutProfile, shownLayout));
	const mainSizesMap = $derived({
		...Object.fromEntries(buckets.map((b) => [b.id, { ...b.box }])),
		...data.stage.doc.mainSizesMap,
	});
	const stageScenes = $derived(page?.def ? [page.scene] : data.stage.doc.scenes);
	/** One page at a time, over the background it plays on. */
	const hiddenSceneIds = $derived(
		new Set(stageScenes.filter((s) => s.id !== page?.scene.id && !s.behindReels).map((s) => s.id)),
	);
</script>

<svelte:head><title>Repaint — Invisible Director</title></svelte:head>

{#snippet beforeAfter()}
	<CanvasModeBar
		options={[
			{ value: 'before', label: 'Before', title: 'The game’s own art' },
			{
				value: 'after',
				label: switching ? 'Loading…' : 'After',
				title: copyKey ? 'The repaint copy' : 'Paint something first',
			},
		]}
		bind:value={
			() => (data.after ? 'after' : 'before'), (v) => void show(v === 'after' ? 'after' : 'before')
		}
		ariaLabel="Old or new art"
		inline
	/>
{/snippet}

{#snippet pageRow(p: Page)}
	{@const counts = tally(p.key).filter((c) => c.count)}
	{@const done = elementsOf(model.pages.get(p.key) ?? []).filter((e) => shownIds.has(e.id)).length}
	<button
		type="button"
		class="page-row"
		class:on={p.key === page?.key}
		aria-current={p.key === page?.key ? 'true' : undefined}
		title={counts.map((c) => `${stateWords(c.state, false, !!p.cards)}: ${c.count}`).join(' · ') ||
			'Nothing here can be repainted'}
		onclick={() => openPage(p.key)}
	>
		<span class="page-name">
			{p.name}
			{#if done}<span class="done" title="{done} with new art or a new font">✓ {done}</span>{/if}
		</span>
		<span class="bar">
			{#each counts as c (c.state)}
				<span style:flex={c.count} style:background={COLOURS[c.state]}></span>
			{/each}
		</span>
	</button>
{/snippet}

{#snippet fonts(
	style: string | null,
	kind: FontClass,
	value: FontLook | null,
	sample: string,
	onpick: (look: FontLook | null) => void,
	keep = false,
)}
	<FontPicker
		{kind}
		{value}
		looks={looksOf(style, kind)}
		{catalog}
		{sample}
		disabled={readOnly || working}
		{keep}
		{onpick}
	/>
	{#if style}
		<button
			type="button"
			class="match"
			disabled={readOnly || working}
			onclick={() => void matchFonts(style)}
		>
			{matching
				? 'Looking at the picture…'
				: paint.fonts[style]
					? 'Match again'
					: 'Match fonts to the style picture'}
		</button>
	{/if}
{/snippet}

<div class="tool">
	<ToolTopBar
		current="director"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			<SaveStatusBadge
				state={save}
				savingLabel={copyKey ? 'Saving…' : 'Making a copy of the game…'}
				okAccent
				onRetry={() => void save.save()}
				onReloadTheirs={() => void reload()}
			/>
		{/snippet}
	</ToolTopBar>

	<div class="head">
		<DirectorTabs current="repaint" />
		<label class="game">
			Game
			<select value={data.projectKey} onchange={(e) => void openGame(e.currentTarget.value)}>
				{#each data.games as g (g.key)}
					<option value={g.key}>{g.client ? `${g.client} · ` : ''}{g.name}</option>
				{/each}
			</select>
		</label>
		<InfoTip label="How it works">
			Give a game new UI art without touching how it plays. Pick a main style picture, then click
			any piece on the canvas to give it its own. The first choice makes a copy of the game, and
			everything is kept on that copy. The game changes when you press Apply.
		</InfoTip>
		{#if copyKey}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, plus its query -->
			<a
				class="copy"
				href={`${resolve('/(app)/editor')}?project=${encodeURIComponent(copyKey)}`}
				title="Open the repaint copy in the Scene Editor">Repaint copy ↗</a
			>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		{#if data.canApply && (copyKey || applied)}
			<div class="game-actions">
				{#if applied}
					<button
						type="button"
						disabled={working}
						title="Applied by {applied.by.name}, {new Date(applied.at).toLocaleString()}"
						onclick={() => ask('undo')}>Undo on the game…</button
					>
				{/if}
				{#if copyKey}
					<button
						type="button"
						class="apply"
						disabled={working || running !== undefined || !canApply}
						title={canApply
							? 'Put the new art on the original game'
							: applied
								? 'The game has all of the new art'
								: 'Paint something first'}
						onclick={() => ask('apply')}
						>{applied && !canApply ? '✓ Applied' : 'Apply to the game…'}</button
					>
				{/if}
			</div>
		{/if}
	</div>

	{#if readOnly}
		<p class="notice" role="status">
			The first choice makes a copy of the game, which needs access to Invisible Game Maker. You can
			look around, but not change anything.
		</p>
	{/if}

	{#if applyNote}
		<p class="notice" role="status">
			{applyNote.text}
			{#if applyNote.left.length}
				Left alone, because somebody changed their art since: {applyNote.left.join(', ')}.
			{/if}
			<button type="button" class="close" aria-label="Close" onclick={() => (applyNote = null)}
				>✕</button
			>
		</p>
	{/if}

	<div class="body">
		<aside class="pages" aria-label="Pages">
			<h2>Pages</h2>
			{#each screens as p (p.key)}{@render pageRow(p)}{/each}
			{#if cardsPage}
				<h2>
					Cards
					<InfoTip>
						The wrapper of every pack on the shelf, the mystery pack a player can win, and the back
						of the cards. They follow the card style. A card’s face is one of the game server’s
						cards, so it is not painted here.
					</InfoTip>
				</h2>
				{@render pageRow(cardsPage)}
			{/if}
			{#if parts.length}
				<h2>
					Shared parts
					<InfoTip>Used on several pages. A change here shows wherever the part is placed.</InfoTip>
				</h2>
				{#each parts as p (p.key)}{@render pageRow(p)}{/each}
			{/if}
			<ul class="legend" aria-label="Outline colours">
				{#each SHOWN as state (state)}
					<li><span class="dot" style:background={COLOURS[state]}></span>{stateWords(state)}</li>
				{/each}
			</ul>
		</aside>

		<main class="stage">
			{#if page?.cards}
				<CardsPage tiles={cardTiles} onpick={pickCard} onclear={clearPick}>
					{#snippet modeBar()}{@render beforeAfter()}{/snippet}
				</CardsPage>
			{:else if page}
				{#key `${page.key}|${data.stage.projectKey}|${redraw}`}
					<EditorCanvas
						scene={page.scene}
						scenes={stageScenes}
						{mainSizesMap}
						frameWidth={frame.width}
						frameHeight={frame.height}
						layoutType={shownLayout}
						baseLayoutType={data.layoutProfile.fallbackBucketId}
						standardBox={frame}
						assets={data.stage.assets}
						symbolDefaults={data.stage.symbolDefaults}
						symbolsDoc={data.stage.symbolsDoc}
						gridDimensions={data.stage.gridDimensions}
						{componentMap}
						componentDefaults={data.stage.componentDefaults}
						componentParams={page.def
							? resolveComponentParams(
									page.def,
									undefined,
									data.stage.componentDefaults[page.def.id],
								)
							: undefined}
						componentNest={page.def ? componentEditorNest([], page.def) : SCREEN_NEST}
						onSpawn={() => undefined}
						{hiddenSceneIds}
						animate
						{picking}
					>
						{#snippet modeBar()}
							<CanvasModeBar
								options={buckets.map((b) => ({ value: b.id, label: b.label }))}
								bind:value={() => shownLayout, (v) => (layoutType = v)}
								ariaLabel="Screen shape"
								inline
							/>
							{@render beforeAfter()}
						{/snippet}
					</EditorCanvas>
				{/key}
			{:else}
				<p class="empty">This game has no screens to repaint.</p>
			{/if}
		</main>

		<aside class="panel" aria-label="Style">
			<SectionCard scope="repaint" id="board" title="Concept board">
				{#snippet info()}
					Sections of this game’s concept board that are marked for Repaint. On the board, pick a
					section and set “Repaint uses it as”. Bringing the pictures in sets the main style from
					Overall look, the UI style from UI and buttons, and the card style from Card look. Where
					some pictures of a section are Approved, only those are used, and the one nearest its
					top-left corner leads.
				{/snippet}
				{#if data.canBoard && !data.board.length}
					<p class="muted">No section of the board is marked for Repaint yet.</p>
				{/if}
				<ul class="looks">
					{#each data.board as group, i (i)}
						<li>
							<span class="name">{BOARD_LOOK_WORDS[group.look]}</span>
							<span class="muted">
								{group.section || 'Untitled'}
								{#if !group.pictures.length}
									· no pictures on it{:else if group.look === 'card' && !cardsPage}
									· this game has no packs or cards to paint{/if}
							</span>
							<span class="strip">
								{#each group.pictures as picture (picture.id)}
									<img
										class:held={boardHeld.has(picture.id)}
										src={boardUrl(picture.file)}
										alt={picture.name}
										title={boardHeld.has(picture.id)
											? `${picture.name} · in this repaint`
											: `${picture.name} · not brought in yet`}
										loading="lazy"
									/>
								{/each}
							</span>
						</li>
					{/each}
				</ul>
				{#if boardNote}<p class="muted">{boardNote}</p>{/if}
				{#if data.canBoard}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, plus its query -->
					<a
						class="open"
						href={`${resolve('/(app)/board')}?project=${encodeURIComponent(data.projectKey)}`}
						target="_blank"
						rel="noopener">Open the concept board ↗</a
					>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{:else}
					<p class="muted">Your role can’t open Invisible Concept Board.</p>
				{/if}
				{#if data.board.some((g) => g.pictures.length)}
					<button
						type="button"
						class="match"
						disabled={readOnly || uploading || !boardNew.length}
						onclick={offerBoard}
					>
						{boardNew.length
							? `Bring in ${boardNew.length === 1 ? '1 new picture' : `${boardNew.length} new pictures`}`
							: 'Up to date with the board'}
					</button>
				{/if}
			</SectionCard>

			<SectionCard scope="repaint" id="main" title="Main style">
				{#snippet info()}
					The picture every piece follows unless you give it its own style or leave it as it is.
				{/snippet}
				<StylePicker
					styles={doc.styles}
					value={doc.main}
					{urlOf}
					disabled={readOnly}
					onpick={(id) => {
						doc.main = id;
						save.markDirty();
					}}
					onfile={(file) => offer(file, 'main')}
					onremove={askRemove}
				/>
			</SectionCard>

			<SectionCard scope="repaint" id="ui" title="UI style">
				{#snippet info()}
					The picture buttons, panels and frames follow instead of the main style. Click the chosen
					one again to have them follow the main style.
				{/snippet}
				<StylePicker
					styles={doc.styles}
					value={doc.ui}
					{urlOf}
					disabled={readOnly}
					onpick={(id) => {
						doc.ui = doc.ui === id ? null : id;
						save.markDirty();
					}}
					onfile={(file) => offer(file, 'ui')}
					onremove={askRemove}
				/>
			</SectionCard>

			{#if cardsPage}
				<SectionCard scope="repaint" id="card" title="Card style">
					{#snippet info()}
						The picture pack wrappers and the card back follow instead of the main style. Click the
						chosen one again to have them follow the main style. They are on the Cards page, on the
						left.
					{/snippet}
					<StylePicker
						styles={doc.styles}
						value={doc.card}
						{urlOf}
						disabled={readOnly}
						onpick={(id) => {
							doc.card = doc.card === id ? null : id;
							save.markDirty();
						}}
						onfile={(file) => offer(file, 'card')}
						onremove={askRemove}
					/>
				</SectionCard>
			{/if}

			<SectionCard scope="repaint" id="fonts" title="Main fonts">
				{#snippet info()}
					The game’s words stay live text, so they can still be edited and translated. Match real
					fonts to the main style picture, or pick one from the list. Titles and numbers follow one
					font, small text another, unless you give a text its own.
				{/snippet}
				<div class="seg first" role="group" aria-label="Which words">
					{#each FONT_KINDS as [kind, label] (kind)}
						<button type="button" aria-pressed={mainKind === kind} onclick={() => (mainKind = kind)}
							>{label}</button
						>
					{/each}
				</div>
				{@render fonts(
					doc.main,
					mainKind,
					doc.fonts[mainKind],
					sampleOf(undefined, mainKind),
					setMainFont,
					true,
				)}
			</SectionCard>

			<SectionCard
				scope="repaint"
				id="picked"
				title={listed.length > 1 ? `${listed.length} elements` : 'Element'}
			>
				{#snippet info()}
					Click a piece on the canvas, Shift-click to add more, or drag a box around several.
					Double-click a shared part to open it.
				{/snippet}
				{#if !listed.length}
					<p class="muted">Click a piece of the game to style it.</p>
				{/if}
				<ul class="rows">
					{#each listed as element (element.id)}
						{@const state = stateOf(element, doc)}
						<li>
							<button
								type="button"
								class="row"
								disabled={listed.length === 1}
								title={listed.length > 1 ? 'Pick only this one' : undefined}
								onclick={() => pick(picked.filter((ref) => element.refs.includes(ref)))}
							>
								<PieceThumb art={artOf(element)} box={boxOf(element)} />
								<span class="words">
									<span class="name">{element.label}</span>
									<span class="muted">
										{element.reason ??
											(element.card
												? stateWords(state, false, true)
												: `${stateWords(state, !!element.text)} · used ${uses(element) === 1 ? 'once' : `${uses(element)} times`}`)}
									</span>
								</span>
								<span class="dot" style:background={COLOURS[state]}></span>
							</button>
						</li>
					{/each}
				</ul>

				{#if art.length}
					<div class="seg" role="group" aria-label="Style of the picked elements">
						{#each [['main', sharedLabel], ['own', 'Own style'], ['leave', 'Leave as it is']] as const as [value, label] (value)}
							<button
								type="button"
								aria-pressed={mode === value}
								disabled={readOnly}
								onclick={() => setMode(value)}>{label}</button
							>
						{/each}
					</div>
					{#if mode === 'own'}
						<StylePicker
							styles={doc.styles}
							value={ownStyle}
							{urlOf}
							disabled={readOnly}
							onpick={setOwn}
							onfile={(file) => offer(file, 'own')}
							onremove={askRemove}
						/>
					{/if}
					{#if mode !== 'leave'}
						<label class="field">
							Note
							<textarea
								rows="2"
								maxlength={MAX_REPAINT_NOTE}
								placeholder="e.g. gold rim, no glow"
								value={note}
								disabled={readOnly}
								oninput={(e) => setNote(e.currentTarget.value)}
							></textarea>
						</label>
					{/if}
					{#if alike}
						<label class="tick">
							<input
								type="checkbox"
								checked={alike.together}
								disabled={readOnly}
								onchange={(e) => setTogether(alike.element, e.currentTarget.checked)}
							/>
							Change all {alike.count} look-alikes together
						</label>
					{/if}
				{/if}

				{#if art.length === 1}
					{@const [element] = art}
					{@const tries = triesOf(paint, model, element)}
					{#if tries.length}
						<TryStrip
							original={artOf(element)}
							box={boxOf(element)}
							{tries}
							value={pickOf(paint, model, element)}
							urlOf={tryUrl}
							isOld={(entry) => isOld(element, entry)}
							disabled={readOnly || working}
							onpick={(id) => void choosePicture(element, id)}
						/>
					{/if}
					{#if paint.failed[element.id]}
						<p class="failed" role="status">{paint.failed[element.id]}</p>
					{/if}
				{/if}

				{#if texts.length}
					{#if art.length}<h3>Its words</h3>{/if}
					<div class="seg" role="group" aria-label="Font of the picked words">
						{#each [['main', 'Main font'], ['own', 'Own font'], ['leave', 'Leave as it is']] as const as [value, label] (value)}
							<button
								type="button"
								aria-pressed={fontMode === value}
								disabled={readOnly || working}
								onclick={() => setFontMode(value)}>{label}</button
							>
						{/each}
					</div>
					{#if fontMode === 'own'}
						<h3>Match to</h3>
						<StylePicker
							styles={doc.styles}
							value={fontStyle}
							{urlOf}
							disabled={readOnly || working}
							onpick={setFontStyle}
							onfile={(file) => offer(file, 'font')}
							onremove={askRemove}
						/>
						<div class="fonts">
							{@render fonts(
								fontStyle,
								textKind ?? 'big',
								JSON.parse(ownFont ?? 'null'),
								sampleOf(texts[0], textKind ?? 'big'),
								setOwnFont,
							)}
						</div>
					{/if}
					{#if textAlike}
						<label class="tick">
							<input
								type="checkbox"
								checked={textAlike.together}
								disabled={readOnly || working}
								onchange={(e) => setTogether(textAlike.element, e.currentTarget.checked)}
							/>
							Change all {textAlike.count} texts like it together
						</label>
					{/if}
				{/if}

				{#if behindElements.length}
					<h3>Behind it</h3>
					<ul class="rows">
						{#each behindElements as element (element.id)}
							<li>
								<button
									type="button"
									class="row"
									onclick={() => pick(behind.filter((ref) => element.refs.includes(ref)))}
								>
									<PieceThumb art={artOf(element)} box={boxOf(element)} size={28} />
									<span class="words"><span class="name">{element.label}</span></span>
									<span class="dot" style:background={COLOURS[stateOf(element, doc)]}></span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</SectionCard>

			<PaintBar
				{recipe}
				paid={paint.paid}
				picked={toPaint.length}
				onPage={pageToPaint.length}
				onAll={allToPaint.length}
				left={pageLeft}
				pageDone={pageElements.some(isPainted)}
				{running}
				{arrived}
				busy={working || uploading}
				error={paintError}
				disabled={readOnly}
				onrecipe={(chosen) => {
					if (chosen === 'sdxl') return void setRecipe(chosen);
					openAiTicked = false;
					askOpenAi = true;
				}}
				onpaint={(what) => void startPaint(what)}
			/>
		</aside>
	</div>
</div>

<ConfirmDialog
	open={askOpenAi}
	title="Paint with GPT Image"
	message="The outline of each piece you paint and its style picture are sent to OpenAI, now and for pictures added later. For a client’s game, check that your agreement with them allows it."
	confirmLabel="Use GPT Image"
	busy={working}
	blocked={!openAiTicked}
	error={paintError}
	onconfirm={() => void setRecipe('gpt')}
	oncancel={() => (askOpenAi = false)}
>
	{#snippet body()}
		<label class="tick">
			<input type="checkbox" bind:checked={openAiTicked} disabled={working} />
			This game’s art may be sent to OpenAI
		</label>
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={asking !== null}
	title={asking === 'undo' ? `Undo the repaint on ${gameName}` : `Apply the repaint to ${gameName}`}
	message={asking === 'undo'
		? 'Every repainted piece gets the art and the font back that it had. Other work on the game stays. The new art stays on the copy, so you can apply it again.'
		: `${shown.length === 1 ? '1 element gets' : `${shown.length} elements get`} the art or the font you picked. Everything else on the game stays as it is, and you can undo it.`}
	confirmLabel={asking === 'undo' ? 'Undo' : 'Apply'}
	busy={working}
	busyLabel={asking === 'undo' ? 'Undoing…' : 'Applying…'}
	error={applyError}
	onconfirm={() => void changeGame()}
	oncancel={() => (asking = null)}
/>

<ConfirmDialog
	open={removing !== null}
	title="Remove this style picture"
	message={removeMessage}
	confirmLabel="Remove"
	danger
	busy={uploading}
	busyLabel="Removing…"
	error={uploadError}
	onconfirm={() => void removeStyle()}
	oncancel={() => (removing = null)}
>
	{#snippet body()}
		{#if removing}
			<img class="preview" src={urlOf(removing)} alt="The style you are removing" />
		{/if}
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={askBoard}
	title="Bring in the concept board’s pictures"
	message="{boardNew.length === 1
		? '1 picture becomes a style picture'
		: `${boardNew.length} pictures become style pictures`} of this repaint. The main and UI styles follow the board unless you chose another picture yourself."
	confirmLabel="Bring in"
	busy={uploading}
	busyLabel={copyKey ? 'Bringing in…' : 'Making a copy of the game…'}
	blocked={!owned}
	error={uploadError}
	onconfirm={() => void useBoard()}
	oncancel={() => (askBoard = false)}
>
	{#snippet body()}
		<span class="strip">
			{#each boardNew as picture (picture.id)}
				<img src={boardUrl(picture.file)} alt={picture.name} title={picture.name} />
			{/each}
		</span>
		<label class="tick">
			<input type="checkbox" bind:checked={owned} disabled={uploading} />
			These pictures are ours or the client’s
		</label>
	{/snippet}
</ConfirmDialog>

<ConfirmDialog
	open={incoming !== null}
	title="Add a style picture"
	confirmLabel="Add"
	busy={uploading}
	busyLabel={copyKey ? 'Adding…' : 'Making a copy of the game…'}
	blocked={!owned}
	error={uploadError}
	onconfirm={() => void upload()}
	oncancel={closeUpload}
>
	{#snippet body()}
		{#if incoming}
			<img class="preview" src={incoming.url} alt="The style you are adding" />
			<label class="tick">
				<input type="checkbox" bind:checked={owned} disabled={uploading} />
				This picture is ours or the client’s
			</label>
		{/if}
	{/snippet}
</ConfirmDialog>

<style>
	.tool {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0e0e12;
		color: #e8e8ee;
		font-family: system-ui, sans-serif;
		font-size: 13px;
		line-height: 1.45;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px;
		padding: 8px 16px;
		border-bottom: 1px solid #23232e;
	}
	.game-actions {
		display: flex;
		gap: 8px;
		margin-left: auto;
	}
	.copy + .game-actions {
		margin-left: 0;
	}
	.game-actions button {
		padding: 6px 12px;
		background: #23232e;
		border: 1px solid #34343f;
		border-radius: 8px;
		color: #e8e8ee;
		font: inherit;
		cursor: pointer;
	}
	.game-actions .apply {
		background: #3ecf8e;
		border-color: #3ecf8e;
		color: #06130d;
		font-weight: 600;
	}
	.game-actions button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.close {
		padding: 0 6px;
		background: none;
		border: 0;
		color: inherit;
		cursor: pointer;
	}
	.game {
		display: flex;
		align-items: center;
		gap: 8px;
		color: #b9b9c4;
	}
	select,
	textarea {
		padding: 6px 10px;
		background: #0d0d12;
		border: 1px solid #2c2c38;
		border-radius: 8px;
		color: #e8e8ee;
		font: inherit;
	}
	.copy {
		margin-left: auto;
		color: #9fd8c4;
	}
	.notice {
		margin: 0;
		padding: 8px 16px;
		background: #2a2414;
		color: #f5cf7a;
	}
	.body {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 210px minmax(0, 1fr) 320px;
	}
	.pages,
	.panel {
		overflow-y: auto;
		padding: 12px;
		background: #14141b;
	}
	.pages {
		display: flex;
		flex-direction: column;
		gap: 4px;
		border-right: 1px solid #23232e;
	}
	.panel {
		border-left: 1px solid #23232e;
	}
	h2,
	h3 {
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 0 0 4px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #9a9aa6;
	}
	.page-row + h2,
	h3 {
		margin-top: 14px;
	}
	.page-row {
		display: grid;
		gap: 6px;
		padding: 8px 10px;
		background: none;
		border: 1px solid transparent;
		border-radius: 8px;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.page-row:hover {
		background: #1c1c26;
	}
	.page-row.on {
		background: #1c1c26;
		border-color: #3a3a4a;
	}
	.page-name,
	.name {
		overflow-wrap: anywhere;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 4px;
		overflow: hidden;
		border-radius: 2px;
		background: #23232e;
	}
	.done {
		float: right;
		color: #3ecf8e;
		font-size: 11px;
	}
	.legend {
		display: grid;
		gap: 4px;
		margin: auto 0 0;
		padding: 14px 0 0;
		list-style: none;
		color: #9a9aa6;
		font-size: 12px;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}
	.stage {
		position: relative;
		min-width: 0;
		overflow: hidden;
	}
	.empty {
		display: grid;
		height: 100%;
		margin: 0;
		place-items: center;
		color: #9a9aa6;
	}
	.failed {
		margin: 10px 0 0;
		color: #ffb27a;
		font-size: 12px;
	}
	.muted {
		margin: 0;
		color: #9a9aa6;
		font-size: 12px;
	}
	.rows {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 6px;
		background: #1a1a23;
		border: 1px solid transparent;
		border-radius: 8px;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.row:disabled {
		cursor: default;
	}
	.row:not(:disabled):hover {
		border-color: #3a3a4a;
	}
	.words {
		flex: 1;
		display: grid;
		min-width: 0;
	}
	.seg {
		display: flex;
		margin: 12px 0;
		overflow: hidden;
		border: 1px solid #2c2c38;
		border-radius: 8px;
	}
	.seg.first {
		margin-top: 0;
	}
	.match {
		width: 100%;
		margin-top: 8px;
		padding: 8px 12px;
		background: #23232e;
		border: 1px solid #34343f;
		border-radius: 8px;
		color: #e8e8ee;
		font: inherit;
		cursor: pointer;
	}
	.match:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.fonts {
		margin-top: 10px;
	}
	.looks {
		display: grid;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.looks li {
		display: grid;
		gap: 2px;
	}
	.looks .name {
		font-weight: 600;
	}
	.strip {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 4px;
	}
	.strip img {
		width: 44px;
		height: 44px;
		object-fit: cover;
		background: #0b0b10;
		border: 2px solid #2c2c38;
		border-radius: 6px;
		opacity: 0.6;
	}
	.strip img.held,
	:global(dialog) .strip img {
		opacity: 1;
	}
	.strip img.held {
		border-color: #3ecf8e;
	}
	.open {
		display: block;
		margin-top: 8px;
		color: #b9b9c4;
		font-size: 12px;
	}
	.seg button {
		flex: 1;
		padding: 7px 4px;
		background: #0d0d12;
		border: 0;
		color: #b9b9c4;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.seg button + button {
		border-left: 1px solid #2c2c38;
	}
	.seg button[aria-pressed='true'] {
		background: #2c2c3a;
		color: #fff;
		font-weight: 600;
	}
	.field {
		display: grid;
		gap: 5px;
		margin-top: 12px;
		color: #b9b9c4;
		font-size: 12px;
	}
	textarea {
		resize: vertical;
	}
	.tick {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
	}
	.preview {
		display: block;
		max-width: 100%;
		max-height: 320px;
		margin: 8px auto 0;
		border-radius: 8px;
	}
	button:focus-visible {
		outline: 2px solid #e8e8ee;
		outline-offset: 1px;
	}
</style>
