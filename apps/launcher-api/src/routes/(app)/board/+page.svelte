<script lang="ts">
	/**
	 * Invisible Concept Board (`/board`, `docs/design/invisible-concept-board.md`): a project's
	 * pictures, concepts and designs on one endless canvas the whole team can open.
	 *
	 * The page owns the board doc and the view. Every edit autosaves by compare-and-swap on the
	 * ETag it holds; a save that loses the race reads the stored board, merges item by item
	 * (`mergeBoards`) and saves again, and an idle page polls for other people's edits. Pictures go
	 * straight to R2 through presigned URLs and join the board only once they are there.
	 */
	import { onMount } from 'svelte';
	import {
		BOARD_COLORS,
		BOARD_COLOR_HEX,
		BOARD_IMAGE_BYTES_MAX,
		BOARD_ITEMS_MAX,
		BOARD_LOOKS,
		BOARD_LOOK_WORDS,
		BOARD_NAME_MAX,
		BOARD_SIZE_MIN,
		BOARD_TEXT_MAX,
		boardBounds,
		boardImageExt,
		fitBoardView,
		mergeBoards,
		newBoardId,
		placedSize,
		sectionHolds,
		toWorld,
		zoomBoardAbout,
		type BoardColor,
		type BoardDoc,
		type BoardImage,
		type BoardImageExt,
		type BoardItem,
		type BoardLook,
		type BoardSection,
		type BoardView,
	} from '$lib/board/boardDoc';
	import { askConfirm } from '$lib/dialogs.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import SaveStatusBadge from '$lib/SaveStatusBadge.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import PanelResizers from '$lib/ui/PanelResizers.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import { UndoHistory } from '$lib/undoHistory';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import type { PageData } from './$types';

	type Tool = 'select' | 'pan' | 'note' | 'section';
	type Filter = 'all' | 'approved' | 'sent';

	/** How often an idle page asks whether someone else changed the board. */
	const POLL_MS = 15_000;
	/** The longer side of the preview the canvas draws, in pixels. */
	const THUMB_MAX = 1024;
	const NOTE_SIZE = { w: 220, h: 160 };
	const SECTION_SIZE = { w: 640, h: 420 };

	let { data }: { data: PageData } = $props();
	const api = (path = '') => `/api/board${path}?project=${encodeURIComponent(data.projectKey)}`;

	let doc = $state<BoardDoc>(structuredClone(data.doc));
	/** The board as stored when this page last read or wrote it: the merge's common ancestor. */
	let stored: BoardDoc = structuredClone(data.doc);
	const history = new UndoHistory(JSON.stringify(data.doc));
	let canUndo = $state(false);
	let canRedo = $state(false);

	let view = $state<BoardView>({ zoom: 1, x: 0, y: 0 });
	let picked = $state<string[]>([]);
	let tool = $state<Tool>('select');
	let filter = $state<Filter>('all');
	let editing = $state<string | null>(null);
	let notice = $state('');
	let uploading = $state(0);
	let sending = $state(false);
	let spaceHeld = $state(false);
	let band = $state<{ x: number; y: number; w: number; h: number; draw: boolean } | null>(null);
	/** Previews of pictures added in this visit, shown without a round trip. */
	let localPreviews = $state<Record<string, string>>({});

	let leftWidth = $state(240);
	let rightWidth = $state(280);
	let leftCollapsed = $state(false);
	let rightCollapsed = $state(false);
	let panelColumns = $state('240px minmax(0, 1fr) 280px');
	let resizing = $state<'left' | 'right' | null>(null);

	let stage = $state<HTMLDivElement>();
	let fileInput = $state<HTMLInputElement>();

	const sections = $derived(
		doc.items.filter((i): i is BoardSection => i.type === 'section').toSorted((a, b) => a.z - b.z),
	);
	const cards = $derived(
		doc.items.filter((i) => i.type !== 'section').toSorted((a, b) => a.z - b.z),
	);
	const pictures = $derived(doc.items.filter((i): i is BoardImage => i.type === 'image'));
	const pickedItems = $derived(doc.items.filter((i) => picked.includes(i.id)));
	const one = $derived(pickedItems.length === 1 ? pickedItems[0] : null);
	const panning = $derived(tool === 'pan' || spaceHeld);

	const itemById = (id: string) => doc.items.find((i) => i.id === id);
	const topZ = () => doc.items.reduce((z, i) => Math.max(z, i.z), 0) + 1;
	const heldBy = (section: BoardSection) =>
		doc.items.filter((i) => i.type !== 'section' && sectionHolds(section, i));

	function dimmed(item: BoardItem): boolean {
		if (filter === 'all' || item.type !== 'image') return false;
		return filter === 'approved' ? !item.approved : !item.ref;
	}

	const pictureUrl = (image: BoardImage, mode: '' | 'full' | 'download' = '') =>
		!mode && localPreviews[image.id]
			? localPreviews[image.id]
			: `${api(`/image/${image.file}`)}${mode ? `&${mode}=1` : ''}`;

	// ── Edits, undo and saving ────────────────────────────────────────────────

	/** Record the board as it is after an edit: one undo step (or part of a burst) and a save. */
	function commit(key?: string) {
		history.commit(JSON.stringify(doc), key);
		canUndo = history.canUndo;
		canRedo = history.canRedo;
		saveState.markDirty();
	}

	function applyHistory(text: string | null) {
		if (text === null) return;
		doc = JSON.parse(text) as BoardDoc;
		picked = picked.filter((id) => itemById(id));
		editing = null;
		canUndo = history.canUndo;
		canRedo = history.canRedo;
		saveState.markDirty();
	}
	const undo = () => applyHistory(history.undo());
	const redo = () => applyHistory(history.redo());

	/** Replace the board on screen with one that holds other people's edits. */
	function adopt(next: BoardDoc) {
		doc = structuredClone(next);
		// Undo would otherwise step back over their work and save that.
		history.reset(JSON.stringify(doc));
		canUndo = canRedo = false;
		picked = picked.filter((id) => itemById(id));
		if (editing && !itemById(editing)) editing = null;
	}

	async function readStored(etag?: string | null) {
		const res = await fetch(`${api()}${etag ? `&etag=${encodeURIComponent(etag)}` : ''}`);
		if (!res.ok) return null;
		return (await res.json()) as { unchanged?: boolean; doc: BoardDoc; etag: string | null };
	}

	const saveState = new SaveState({
		initialEtag: data.etag,
		autosaveMs: 900,
		save: async ({ baseEtag, force }) => {
			let etag = baseEtag;
			let sent = $state.snapshot(doc) as BoardDoc;
			for (let attempt = 0; attempt < 4; attempt++) {
				const res = await fetch(api(), {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ doc: sent, baseEtag: etag, force }),
				});
				if (res.status === 409) {
					const theirs = await readStored();
					if (!theirs) break;
					sent = mergeBoards(stored, $state.snapshot(doc) as BoardDoc, theirs.doc);
					stored = theirs.doc;
					etag = theirs.etag;
					adopt(sent);
					continue;
				}
				if (!res.ok) {
					return {
						ok: false,
						reason: 'error',
						message: (await res.text()) || `HTTP ${res.status}`,
					};
				}
				const saved = (await res.json()) as { doc: BoardDoc; etag: string | null };
				stored = saved.doc;
				return { ok: true, etag: saved.etag };
			}
			return { ok: false, reason: 'error', message: 'The board could not be saved. Try again.' };
		},
	});

	let dragging = false;

	/** Pick up other people's edits while this page has none of its own waiting. */
	async function poll() {
		if (document.hidden || dragging || editing || saveState.dirty || saveState.busy) return;
		const theirs = await readStored(saveState.etag).catch(() => null);
		if (!theirs || theirs.unchanged) return;
		if (dragging || editing || saveState.dirty || saveState.busy) return;
		stored = theirs.doc;
		saveState.adoptEtag(theirs.etag);
		adopt(theirs.doc);
	}

	guardUnsavedWork(() =>
		saveState.dirty || uploading > 0
			? {
					title: 'The board is still saving',
					message: 'Leaving now can lose the last change.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);

	// ── View ──────────────────────────────────────────────────────────────────

	const viewKey = `iw-board-view-${data.clientKey}/${data.projectKey}`;

	function stagePoint(event: { clientX: number; clientY: number }) {
		const box = stage!.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	}
	const worldPoint = (event: { clientX: number; clientY: number }) => {
		const p = stagePoint(event);
		return toWorld(view, p.x, p.y);
	};
	const viewCentre = () =>
		toWorld(view, (stage?.clientWidth ?? 0) / 2, (stage?.clientHeight ?? 0) / 2);

	function fit(items: readonly BoardItem[] = doc.items) {
		if (!stage) return;
		view = fitBoardView(boardBounds(items), stage.clientWidth, stage.clientHeight);
	}

	function zoomBy(factor: number) {
		if (!stage) return;
		view = zoomBoardAbout(view, view.zoom * factor, stage.clientWidth / 2, stage.clientHeight / 2);
	}

	function onWheel(event: WheelEvent) {
		event.preventDefault();
		const p = stagePoint(event);
		const speed = event.ctrlKey ? 0.01 : 0.0015;
		view = zoomBoardAbout(view, view.zoom * Math.exp(-event.deltaY * speed), p.x, p.y);
	}

	$effect(() => {
		const { zoom, x, y } = view;
		try {
			localStorage.setItem(viewKey, JSON.stringify({ zoom, x, y }));
		} catch {
			/* storage disabled: the view just does not survive a reload */
		}
	});

	onMount(() => {
		let restored = false;
		try {
			const v = JSON.parse(localStorage.getItem(viewKey) ?? 'null') as BoardView | null;
			if (v && [v.zoom, v.x, v.y].every(Number.isFinite) && v.zoom > 0) {
				view = zoomBoardAbout({ zoom: v.zoom, x: v.x, y: v.y }, v.zoom, 0, 0);
				restored = true;
			}
		} catch {
			/* an unreadable stored view falls back to Fit */
		}
		if (!restored) fit();
		stage!.addEventListener('wheel', onWheel, { passive: false });
		const timer = setInterval(() => void poll(), POLL_MS);
		return () => {
			clearInterval(timer);
			stage?.removeEventListener('wheel', onWheel);
			for (const url of Object.values(localPreviews)) URL.revokeObjectURL(url);
		};
	});

	// ── Pointer ───────────────────────────────────────────────────────────────

	type Drag =
		| { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
		| {
				kind: 'move';
				wx: number;
				wy: number;
				from: Record<string, { x: number; y: number }>;
				moved: boolean;
		  }
		| { kind: 'resize'; id: string; wx: number; wy: number; w: number; h: number; ratio: number }
		| { kind: 'band'; wx: number; wy: number; keep: string[] };
	let drag: Drag | null = null;

	function capture(event: PointerEvent) {
		stage!.setPointerCapture(event.pointerId);
		dragging = true;
	}

	function startPan(event: PointerEvent) {
		drag = { kind: 'pan', sx: event.clientX, sy: event.clientY, vx: view.x, vy: view.y };
		capture(event);
	}

	function onStageDown(event: PointerEvent) {
		if (event.button === 1 || event.button === 2 || (event.button === 0 && panning)) {
			startPan(event);
			return;
		}
		if (event.button !== 0) return;
		// The stage takes no focus of its own (`onmousedown` below), so a field left open in a
		// side panel would keep swallowing the board's keys.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		editing = null;
		const at = worldPoint(event);
		if (tool === 'note') {
			addNote('', { x: at.x - NOTE_SIZE.w / 2, y: at.y - NOTE_SIZE.h / 2 }, true);
			tool = 'select';
			return;
		}
		drag = { kind: 'band', wx: at.x, wy: at.y, keep: event.shiftKey ? [...picked] : [] };
		if (!event.shiftKey) picked = [];
		band = { x: at.x, y: at.y, w: 0, h: 0, draw: tool === 'section' };
		capture(event);
	}

	function onItemDown(event: PointerEvent, item: BoardItem) {
		if (event.button !== 0 || panning || tool !== 'select') return;
		event.stopPropagation();
		if (editing === item.id) return;
		editing = null;
		if (event.shiftKey) {
			picked = picked.includes(item.id)
				? picked.filter((id) => id !== item.id)
				: [...picked, item.id];
			return;
		}
		if (!picked.includes(item.id)) picked = [item.id];
		// A section carries what sits on it, the way a tray carries what is on the tray.
		const moving: Record<string, { x: number; y: number }> = {};
		for (const p of doc.items.filter((i) => picked.includes(i.id))) {
			moving[p.id] = { x: p.x, y: p.y };
			if (p.type === 'section') for (const h of heldBy(p)) moving[h.id] = { x: h.x, y: h.y };
		}
		const at = worldPoint(event);
		drag = { kind: 'move', wx: at.x, wy: at.y, from: moving, moved: false };
		capture(event);
	}

	function onHandleDown(event: PointerEvent, item: BoardItem) {
		if (event.button !== 0) return;
		event.stopPropagation();
		const at = worldPoint(event);
		drag = {
			kind: 'resize',
			id: item.id,
			wx: at.x,
			wy: at.y,
			w: item.w,
			h: item.h,
			ratio: item.type === 'image' ? item.w / item.h : 0,
		};
		capture(event);
	}

	function onStageMove(event: PointerEvent) {
		if (!drag) return;
		if (drag.kind === 'pan') {
			view = {
				...view,
				x: drag.vx + event.clientX - drag.sx,
				y: drag.vy + event.clientY - drag.sy,
			};
			return;
		}
		const at = worldPoint(event);
		const dx = at.x - drag.wx;
		const dy = at.y - drag.wy;
		if (drag.kind === 'move') {
			if (!drag.moved && Math.hypot(dx, dy) * view.zoom < 3) return;
			drag.moved = true;
			for (const [id, from] of Object.entries(drag.from)) {
				const item = itemById(id);
				if (item) {
					item.x = Math.round(from.x + dx);
					item.y = Math.round(from.y + dy);
				}
			}
		} else if (drag.kind === 'resize') {
			const item = itemById(drag.id);
			if (!item) return;
			let w = Math.max(BOARD_SIZE_MIN, drag.w + dx);
			let h = Math.max(BOARD_SIZE_MIN, drag.h + dy);
			if (drag.ratio) {
				// A picture keeps its shape: the larger pull decides the size.
				if (w / drag.w > h / drag.h) h = w / drag.ratio;
				else w = h * drag.ratio;
			}
			item.w = Math.round(w);
			item.h = Math.round(h);
		} else {
			const box = {
				x: Math.min(drag.wx, at.x),
				y: Math.min(drag.wy, at.y),
				w: Math.abs(dx),
				h: Math.abs(dy),
			};
			band = { ...box, draw: band?.draw ?? false };
			if (!band.draw) {
				const inside = doc.items
					.filter(
						(i) =>
							i.x < box.x + box.w && i.x + i.w > box.x && i.y < box.y + box.h && i.y + i.h > box.y,
					)
					// A band drawn inside a section is picking what is on it, not the section.
					.filter(
						(i) =>
							i.type !== 'section' ||
							!(
								i.x < box.x &&
								i.y < box.y &&
								i.x + i.w > box.x + box.w &&
								i.y + i.h > box.y + box.h
							),
					)
					.map((i) => i.id);
				picked = [...new Set([...drag.keep, ...inside])];
			}
		}
	}

	function onStageUp(event: PointerEvent) {
		const ended = drag;
		drag = null;
		dragging = false;
		if (stage?.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
		if (!ended) return;
		if (ended.kind === 'move' && ended.moved) commit();
		if (ended.kind === 'resize') commit();
		if (ended.kind === 'band') {
			const drawn = band;
			band = null;
			if (drawn?.draw) {
				const big = drawn.w * view.zoom > 24 && drawn.h * view.zoom > 24;
				addSection(
					big
						? drawn
						: {
								x: ended.wx - SECTION_SIZE.w / 2,
								y: ended.wy - SECTION_SIZE.h / 2,
								...SECTION_SIZE,
							},
				);
				tool = 'select';
			}
		}
	}

	// ── Making and changing items ─────────────────────────────────────────────

	function hasRoom(count = 1): boolean {
		if (doc.items.length + count <= BOARD_ITEMS_MAX) return true;
		notice = `A board holds at most ${BOARD_ITEMS_MAX} items.`;
		return false;
	}

	function addNote(text: string, at: { x: number; y: number }, edit: boolean) {
		if (!hasRoom()) return;
		const id = newBoardId();
		doc.items.push({
			id,
			type: 'note',
			x: Math.round(at.x),
			y: Math.round(at.y),
			...NOTE_SIZE,
			z: topZ(),
			text: text.slice(0, BOARD_TEXT_MAX),
			color: 'yellow',
		});
		picked = [id];
		if (edit) editing = id;
		commit();
	}

	function addSection(box: { x: number; y: number; w: number; h: number }) {
		if (!hasRoom()) return;
		const id = newBoardId();
		const color = BOARD_COLORS[(sections.length + 4) % BOARD_COLORS.length];
		doc.items.push({
			id,
			type: 'section',
			x: Math.round(box.x),
			y: Math.round(box.y),
			w: Math.round(Math.max(box.w, 120)),
			h: Math.round(Math.max(box.h, 120)),
			z: topZ(),
			title: 'New section',
			color,
		});
		picked = [id];
		editing = id;
		commit();
	}

	/** Change one item's field as the user types or clicks; typing coalesces into one undo step. */
	function patch<T extends BoardItem>(item: T, change: Partial<T>, burst = false) {
		Object.assign(item, change);
		commit(burst ? `${item.id}:${Object.keys(change).join()}` : undefined);
	}

	/** A look in the narrow Sections list; its full name is the chip's tooltip. */
	const LOOK_SHORT: Record<BoardLook, string> = { main: 'Overall', ui: 'UI', card: 'Cards' };

	function setLook(section: BoardSection, value: string) {
		if (BOARD_LOOKS.includes(value as BoardLook)) section.look = value as BoardLook;
		else delete section.look;
		commit();
	}

	function bringToFront() {
		let z = topZ();
		for (const item of pickedItems) item.z = z++;
		commit();
	}

	async function removePicked() {
		const gone = pickedItems;
		if (!gone.length) return;
		const count = gone.filter((i) => i.type === 'image').length;
		if (count > 1) {
			const yes = await askConfirm({
				title: `Remove ${count} pictures from the board?`,
				message: 'Undo brings them back.',
				confirmLabel: 'Remove',
				danger: true,
			});
			if (!yes) return;
		}
		const ids = new Set(gone.map((i) => i.id));
		doc.items = doc.items.filter((i) => !ids.has(i.id));
		picked = [];
		editing = null;
		commit();
	}

	// ── Pictures ──────────────────────────────────────────────────────────────

	async function preview(file: File): Promise<{ pw: number; ph: number; thumb: Blob | null }> {
		const bitmap = await createImageBitmap(file);
		const { width: pw, height: ph } = bitmap;
		const k = Math.min(1, THUMB_MAX / Math.max(pw, ph));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(pw * k));
		canvas.height = Math.max(1, Math.round(ph * k));
		canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		bitmap.close();
		const thumb = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85));
		return { pw, ph, thumb };
	}

	async function addPictures(files: File[], at = viewCentre()) {
		const wanted: { file: File; ext: BoardImageExt; id: string }[] = [];
		let refused = 0;
		for (const file of files) {
			const ext = boardImageExt(file.type, file.name);
			if (ext && file.size > 0 && file.size <= BOARD_IMAGE_BYTES_MAX) {
				wanted.push({ file, ext, id: newBoardId() });
			} else {
				refused += 1;
			}
		}
		notice = refused
			? `${refused} file${refused > 1 ? 's were' : ' was'} left out: the board takes PNG, JPG, WebP and GIF up to ${Math.round(BOARD_IMAGE_BYTES_MAX / 1024 / 1024)} MB.`
			: '';
		if (!wanted.length || !hasRoom(wanted.length)) return;
		uploading += wanted.length;
		try {
			const res = await fetch(api('/images'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					files: wanted.map(({ id, ext, file }) => ({ id, ext, size: file.size })),
				}),
			});
			if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
			const { uploads } = (await res.json()) as {
				uploads: { id: string; file: string; contentType: string; url: string; thumbUrl: string }[];
			};
			const put = (url: string, type: string, body: Blob) =>
				fetch(url, { method: 'PUT', headers: { 'content-type': type }, body });
			const added = await Promise.all(
				wanted.map(async ({ file, id }) => {
					const up = uploads.find((u) => u.id === id);
					if (!up) return null;
					try {
						const { pw, ph, thumb } = await preview(file);
						const sent = await put(up.url, up.contentType, file);
						if (!sent.ok) return null;
						// The preview is a convenience: without it the board draws the original.
						if (thumb) {
							await put(up.thumbUrl, 'image/webp', thumb).catch(() => null);
							localPreviews[id] = URL.createObjectURL(thumb);
						}
						return { id, file: up.file, name: file.name, pw, ph };
					} catch {
						return null;
					}
				}),
			);
			let x = at.x;
			let y = at.y;
			let rowH = 0;
			let inRow = 0;
			const ids: string[] = [];
			for (const pic of added) {
				if (!pic) continue;
				const size = placedSize(pic.pw, pic.ph);
				if (inRow === 5) {
					x = at.x;
					y += rowH + 24;
					rowH = 0;
					inRow = 0;
				}
				doc.items.push({
					id: pic.id,
					type: 'image',
					x: Math.round(x),
					y: Math.round(y),
					...size,
					z: topZ(),
					file: pic.file,
					name: pic.name.replace(/\.[a-z0-9]+$/i, '').slice(0, BOARD_NAME_MAX) || 'picture',
					pw: pic.pw,
					ph: pic.ph,
					addedBy: data.author,
					addedAt: new Date().toISOString(),
				});
				ids.push(pic.id);
				x += size.w + 24;
				rowH = Math.max(rowH, size.h);
				inRow += 1;
			}
			const failed = added.length - ids.length;
			if (failed) notice = `${failed} picture${failed > 1 ? 's' : ''} did not upload. Try again.`;
			if (ids.length) {
				picked = ids;
				commit();
			}
		} catch (e) {
			notice = `The pictures did not upload (${e instanceof Error ? e.message : 'unknown error'}).`;
		} finally {
			uploading -= wanted.length;
		}
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) void addPictures(files, worldPoint(event));
	}

	function onPaste(event: ClipboardEvent) {
		if (typing(event.target)) return;
		const files = [...(event.clipboardData?.files ?? [])];
		if (files.length) {
			event.preventDefault();
			void addPictures(files);
			return;
		}
		const text = event.clipboardData?.getData('text/plain').trim();
		if (text) {
			const c = viewCentre();
			addNote(text, { x: c.x - NOTE_SIZE.w / 2, y: c.y - NOTE_SIZE.h / 2 }, false);
		}
	}

	async function reference(image: BoardImage, body: Record<string, unknown>) {
		sending = true;
		try {
			const res = await fetch(api('/reference'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ file: image.file, ...body }),
			});
			if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
			return (await res.json()) as { ref?: string };
		} catch (e) {
			notice = `That did not work (${e instanceof Error ? e.message : 'unknown error'}).`;
			return null;
		} finally {
			sending = false;
		}
	}

	async function sendToAtlasMaker(image: BoardImage) {
		const sent = await reference(image, { name: image.name });
		if (!sent?.ref) return;
		patch(image, { ref: sent.ref });
		notice = `“${image.name}” is in the Atlas Maker: on a region's reference, use Pick from R2 and open input/${sent.ref.slice(0, sent.ref.lastIndexOf('/'))}.`;
	}

	async function takeBack(image: BoardImage) {
		if (!(await reference(image, { remove: image.ref }))) return;
		delete image.ref;
		commit();
		notice = `“${image.name}” is no longer offered in the Atlas Maker.`;
	}

	/** Save the original through a throwaway link: a download, so the page stays where it is. */
	function download(image: BoardImage) {
		const link = document.createElement('a');
		link.href = pictureUrl(image, 'download');
		link.download = '';
		link.click();
	}

	// ── Keyboard ──────────────────────────────────────────────────────────────

	const typing = (target: EventTarget | null) =>
		target instanceof HTMLElement &&
		(/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable);

	function onKey(event: KeyboardEvent) {
		if (typing(event.target)) {
			if (event.key === 'Escape') {
				editing = null;
				(event.target as HTMLElement).blur();
			}
			return;
		}
		const mod = event.ctrlKey || event.metaKey;
		const key = event.key.toLowerCase();
		if (mod && key === 'z') {
			event.preventDefault();
			if (event.shiftKey) redo();
			else undo();
		} else if (mod && key === 'y') {
			event.preventDefault();
			redo();
		} else if (mod && key === 'a') {
			event.preventDefault();
			picked = doc.items.map((i) => i.id);
		} else if (mod) {
			return;
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			void removePicked();
		} else if (event.key === 'Escape') {
			picked = [];
			tool = 'select';
		} else if (event.key === ' ') {
			event.preventDefault();
			spaceHeld = true;
		} else if (key === 'v') tool = 'select';
		else if (key === 'h') tool = 'pan';
		else if (key === 'n') tool = 'note';
		else if (key === 's') tool = 'section';
		else if (key === 'f') fit();
	}

	function onKeyUp(event: KeyboardEvent) {
		if (event.key === ' ') spaceHeld = false;
	}

	const focusNow = (el: HTMLElement) => {
		el.focus();
		if (el instanceof HTMLInputElement) el.select();
	};
	const when = (iso?: string) =>
		iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
</script>

<svelte:head><title>Invisible Concept Board</title></svelte:head>
<svelte:window onkeydown={onKey} onkeyup={onKeyUp} onpaste={onPaste} />

<div class="page">
	<ToolTopBar
		current="board"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			{#if uploading > 0}
				<span class="pill">Uploading {uploading}…</span>
			{/if}
			<span class="pill">{pictures.length} picture{pictures.length === 1 ? '' : 's'}</span>
			<SaveStatusBadge
				state={saveState}
				dirtyLabel="Saving soon…"
				onRetry={() => void saveState.save()}
			/>
		{/snippet}
	</ToolTopBar>

	<div
		class="body"
		class:resizing={resizing !== null}
		style="grid-template-columns: {panelColumns}"
	>
		<aside class="side" class:collapsed={leftCollapsed} inert={leftCollapsed}>
			<SectionCard scope="board" id="sections" title="Sections">
				{#snippet info()}
					A section is a named area of the board, such as Symbols or Backgrounds. Click one to go to
					it. Moving a section moves the pictures and notes on it.
				{/snippet}
				{#snippet actions()}
					<IconButton icon="plus" label="Draw a section" onclick={() => (tool = 'section')} />
				{/snippet}
				{#if sections.length}
					<ul class="list">
						{#each sections.toSorted( (a, b) => a.title.localeCompare(b.title) ) as section (section.id)}
							<li>
								<button
									class="name"
									class:on={picked.includes(section.id)}
									onclick={() => {
										picked = [section.id];
										fit([section]);
									}}
								>
									<i style:background={BOARD_COLOR_HEX[section.color]}></i>
									<span>{section.title || 'Untitled'}</span>
									{#if section.look}
										<b class="look" title="Repaint uses it as: {BOARD_LOOK_WORDS[section.look]}">
											{LOOK_SHORT[section.look]}
										</b>
									{/if}
									<small>{heldBy(section).length}</small>
								</button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="notice">No sections yet.</p>
				{/if}
			</SectionCard>

			<SectionCard scope="board" id="show" title="Show">
				{#snippet info()}
					Fades every picture that does not match, so the ones that do stand out. Nothing is
					removed.
				{/snippet}
				{#each [['all', 'Everything'], ['approved', 'Approved only'], ['sent', 'Sent to the Atlas Maker']] as [value, label] (value)}
					<label class="check">
						<input type="radio" name="show" {value} bind:group={filter} />
						{label}
					</label>
				{/each}
			</SectionCard>

			<SectionCard scope="board" id="add" title="Add">
				{#snippet info()}
					Besides Upload pictures in the toolbar: drop picture files anywhere on the board, or paste
					a picture you copied. Pasting text makes a note. PNG, JPG, WebP and GIF, up to 25 MB each.
				{/snippet}
				<button class="wide" onclick={() => fileInput?.click()} disabled={uploading > 0}>
					Upload pictures
				</button>
				<input
					bind:this={fileInput}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					multiple
					hidden
					onchange={(e) => {
						void addPictures([...(e.currentTarget.files ?? [])]);
						e.currentTarget.value = '';
					}}
				/>
			</SectionCard>
			{#if notice}
				<p class="notice" role="status">{notice}</p>
			{/if}
		</aside>

		<main class="main">
			<div class="tools">
				<button
					class="primary"
					onclick={() => fileInput?.click()}
					disabled={uploading > 0}
					title="Add pictures from your computer"
				>
					Upload pictures
				</button>
				<span class="gap"></span>
				<button class:on={tool === 'select'} onclick={() => (tool = 'select')} title="Select (V)">
					Select
				</button>
				<button class:on={tool === 'pan'} onclick={() => (tool = 'pan')} title="Pan (H)">
					Pan
				</button>
				<button class:on={tool === 'note'} onclick={() => (tool = 'note')} title="Note (N)">
					Note
				</button>
				<button
					class:on={tool === 'section'}
					onclick={() => (tool = 'section')}
					title="Section (S)"
				>
					Section
				</button>
				<span class="gap"></span>
				<button onclick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">Undo</button>
				<button onclick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">Redo</button>
				<span class="gap"></span>
				<button onclick={() => zoomBy(1 / 1.25)} title="Zoom out">−</button>
				<output>{Math.round(view.zoom * 100)}%</output>
				<button onclick={() => zoomBy(1.25)} title="Zoom in">+</button>
				<button onclick={() => fit()} title="Show the whole board (F)">Fit</button>
				<InfoTip alignEnd>
					Scroll to zoom. Drag the empty board to pick several things; hold Space, or use the middle
					or right button, to move around. Double-click a note or a section's title to type in it.
					Delete removes what is picked.
				</InfoTip>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="stage"
				class:pan={panning}
				class:draw={tool === 'note' || tool === 'section'}
				bind:this={stage}
				onpointerdown={onStageDown}
				onmousedown={(e) => typing(e.target) || e.preventDefault()}
				onpointermove={onStageMove}
				onpointerup={onStageUp}
				onpointercancel={onStageUp}
				oncontextmenu={(e) => e.preventDefault()}
				ondragover={(e) => e.preventDefault()}
				ondrop={onDrop}
				style:background-size="{22 * view.zoom}px {22 * view.zoom}px"
				style:background-position="{view.x}px {view.y}px"
			>
				<div
					class="world"
					style:transform="translate({view.x}px, {view.y}px) scale({view.zoom})"
					style:--z={view.zoom}
				>
					{#each sections as section (section.id)}
						{@const hex = BOARD_COLOR_HEX[section.color]}
						<div
							class="item section"
							class:picked={picked.includes(section.id)}
							data-item={section.id}
							style:left="{section.x}px"
							style:top="{section.y}px"
							style:width="{section.w}px"
							style:height="{section.h}px"
							style:--c={hex}
							onpointerdown={(e) => onItemDown(e, section)}
						>
							{#if editing === section.id}
								<input
									class="title"
									value={section.title}
									maxlength={BOARD_NAME_MAX}
									use:focusNow
									onpointerdown={(e) => e.stopPropagation()}
									oninput={(e) => patch(section, { title: e.currentTarget.value }, true)}
									onkeydown={(e) => e.key === 'Enter' && (editing = null)}
									onblur={() => (editing = null)}
								/>
							{:else}
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<span class="title" ondblclick={() => (editing = section.id)}>
									{section.title || 'Untitled'}
									{#if section.look}
										<b class="look">Repaint · {BOARD_LOOK_WORDS[section.look]}</b>
									{/if}
								</span>
							{/if}
							{#if one?.id === section.id}
								<span class="handle" onpointerdown={(e) => onHandleDown(e, section)}></span>
							{/if}
						</div>
					{/each}

					{#each cards as item (item.id)}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="item {item.type}"
							class:picked={picked.includes(item.id)}
							class:dim={dimmed(item)}
							data-item={item.id}
							style:left="{item.x}px"
							style:top="{item.y}px"
							style:width="{item.w}px"
							style:height="{item.h}px"
							style:--c={item.type === 'note' ? BOARD_COLOR_HEX[item.color] : null}
							onpointerdown={(e) => onItemDown(e, item)}
							ondblclick={() => item.type === 'note' && (editing = item.id)}
						>
							{#if item.type === 'image'}
								<img
									src={pictureUrl(item)}
									alt={item.name}
									loading="lazy"
									decoding="async"
									draggable="false"
								/>
								<span class="badges">
									{#if item.approved}<b class="ok">Approved</b>{/if}
									{#if item.ref}<b class="sent">In Atlas Maker</b>{/if}
								</span>
								{#if item.caption}<span class="caption">{item.caption}</span>{/if}
							{:else if editing === item.id}
								<textarea
									value={item.text}
									maxlength={BOARD_TEXT_MAX}
									use:focusNow
									onpointerdown={(e) => e.stopPropagation()}
									oninput={(e) => patch(item, { text: e.currentTarget.value }, true)}
									onblur={() => (editing = null)}
								></textarea>
							{:else}
								<p>{item.text}</p>
							{/if}
							{#if one?.id === item.id}
								<span class="handle" onpointerdown={(e) => onHandleDown(e, item)}></span>
							{/if}
						</div>
					{/each}

					{#if band}
						<div
							class="band"
							class:draw={band.draw}
							style:left="{band.x}px"
							style:top="{band.y}px"
							style:width="{band.w}px"
							style:height="{band.h}px"
						></div>
					{/if}
				</div>
				{#if !doc.items.length && !uploading}
					<p class="empty">Drop pictures here, paste one, or press Upload pictures.</p>
				{/if}
			</div>
		</main>

		<aside class="side right" class:collapsed={rightCollapsed} inert={rightCollapsed}>
			{#if one?.type === 'image'}
				{@const image = one}
				<SectionCard scope="board" id="picture" title="Picture">
					{#snippet info()}
						The picked picture. Its name is what the Atlas Maker lists it as once it is sent.
						Approved marks it as the agreed look.
					{/snippet}
					{#snippet actions()}
						<IconButton icon="trash" label="Remove from the board" danger onclick={removePicked} />
					{/snippet}
					<label class="field">
						<span>Name</span>
						<input
							value={image.name}
							maxlength={BOARD_NAME_MAX}
							oninput={(e) => patch(image, { name: e.currentTarget.value }, true)}
						/>
					</label>
					<label class="field">
						<span>Caption</span>
						<textarea
							rows="2"
							value={image.caption ?? ''}
							maxlength={BOARD_TEXT_MAX}
							oninput={(e) => patch(image, { caption: e.currentTarget.value }, true)}
						></textarea>
					</label>
					<dl>
						<dt>Size</dt>
						<dd>{image.pw} × {image.ph}</dd>
						{#if image.addedBy}
							<dt>Added by</dt>
							<dd>{image.addedBy}{image.addedAt ? `, ${when(image.addedAt)}` : ''}</dd>
						{/if}
					</dl>
					<label class="check">
						<input
							type="checkbox"
							checked={image.approved ?? false}
							onchange={(e) => patch(image, { approved: e.currentTarget.checked })}
						/>
						Approved
					</label>
				</SectionCard>

				<SectionCard scope="board" id="pipeline" title="Use in the pipeline">
					{#snippet info()}
						Sending copies the picture into this project's Atlas Maker references, under
						input/refs/board. Any region can then take it as its style or shape reference. Taking it
						back removes that copy; a region already using it should pick another reference first.
					{/snippet}
					{#if image.ref}
						<p class="notice">In the Atlas Maker as <code>{image.ref}</code></p>
						<button class="wide" disabled={sending} onclick={() => takeBack(image)}>
							Take back from the Atlas Maker
						</button>
					{:else}
						<button class="wide primary" disabled={sending} onclick={() => sendToAtlasMaker(image)}>
							Send to Atlas Maker as a reference
						</button>
					{/if}
					<button class="wide" onclick={() => window.open(pictureUrl(image, 'full'), '_blank')}>
						Open full size
					</button>
					<button class="wide" onclick={() => download(image)}>Download original</button>
				</SectionCard>
			{:else if one?.type === 'note' || one?.type === 'section'}
				{@const item = one}
				<SectionCard scope="board" id="item" title={item.type === 'note' ? 'Note' : 'Section'}>
					{#snippet info()}
						{item.type === 'note'
							? 'A sticky note. Double-click it on the board to type in it.'
							: 'A named area. Moving it moves what sits on it; removing it leaves them where they are.'}
					{/snippet}
					{#snippet actions()}
						<IconButton icon="trash" label="Remove from the board" danger onclick={removePicked} />
					{/snippet}
					{#if item.type === 'section'}
						<label class="field">
							<span>Title</span>
							<input
								value={item.title}
								maxlength={BOARD_NAME_MAX}
								oninput={(e) => patch(item, { title: e.currentTarget.value }, true)}
							/>
						</label>
						<label class="field">
							<span>
								Repaint uses it as
								<InfoTip alignEnd>
									Marks this section's pictures as a guide for Director's Repaint tab, which then
									offers to bring them in. Overall look is the game's main style, UI and buttons is
									what its buttons, panels and frames follow, and Card look is kept for its cards.
									Where some pictures are Approved, only those are used, and the one nearest the
									section's top-left corner leads.
								</InfoTip>
							</span>
							<select
								value={item.look ?? ''}
								onchange={(e) => setLook(item, e.currentTarget.value)}
							>
								<option value="">Not used</option>
								{#each BOARD_LOOKS as look (look)}
									<option value={look}>{BOARD_LOOK_WORDS[look]}</option>
								{/each}
							</select>
						</label>
					{:else}
						<label class="field">
							<span>Text</span>
							<textarea
								rows="5"
								value={item.text}
								maxlength={BOARD_TEXT_MAX}
								oninput={(e) => patch(item, { text: e.currentTarget.value }, true)}
							></textarea>
						</label>
					{/if}
					<div class="swatches">
						{#each BOARD_COLORS as color (color)}
							<button
								class="swatch"
								class:on={item.color === color}
								style:background={BOARD_COLOR_HEX[color]}
								title={color}
								aria-label={color}
								onclick={() => patch(item, { color } as { color: BoardColor })}
							></button>
						{/each}
					</div>
				</SectionCard>
			{:else if pickedItems.length > 1}
				<SectionCard scope="board" id="many" title="{pickedItems.length} picked">
					{#snippet info()}
						Drag any of them to move them together.
					{/snippet}
					{#snippet actions()}
						<IconButton icon="trash" label="Remove from the board" danger onclick={removePicked} />
					{/snippet}
					<button class="wide" onclick={() => fit(pickedItems)}>Zoom to them</button>
				</SectionCard>
			{:else}
				<p class="notice">Pick something on the board to see it here.</p>
			{/if}
			{#if pickedItems.length && pickedItems.every((i) => i.type !== 'section')}
				<button class="wide" onclick={bringToFront}>Bring to front</button>
			{/if}
		</aside>

		<PanelResizers
			storageKey="iw-board-panels"
			bind:leftWidth
			bind:rightWidth
			bind:leftCollapsed
			bind:rightCollapsed
			bind:columns={panelColumns}
			bind:resizing
			leftLabel="Board panel"
			rightLabel="Details panel"
		/>
	</div>
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0b0f;
		color: #e8e8ee;
	}
	.body {
		flex: 1;
		min-height: 0;
		position: relative;
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr) 280px;
	}
	.body.resizing {
		cursor: col-resize;
		user-select: none;
	}
	.body.resizing .stage {
		pointer-events: none;
	}
	.side {
		overflow: hidden auto;
		min-width: 0;
		min-height: 0;
		padding: 14px;
		border-right: 1px solid #1c1c24;
	}
	.side.right {
		border-right: none;
		border-left: 1px solid #1c1c24;
	}
	.side.collapsed {
		visibility: hidden;
		padding: 0;
		border: none;
	}
	.main {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 10px 14px;
		border-bottom: 1px solid #1c1c24;
	}
	.tools output {
		min-width: 44px;
		text-align: center;
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		color: #8b8b98;
	}
	.gap {
		width: 10px;
	}
	button {
		font: inherit;
		font-size: 12px;
		color: #e8e8ee;
		background: #1a1a23;
		border: 1px solid #2c2c3a;
		border-radius: 6px;
		padding: 6px 10px;
		cursor: pointer;
	}
	button:hover:not(:disabled) {
		border-color: #4a4a60;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button.on {
		border-color: #f5b95c;
		color: #f5b95c;
	}
	.primary {
		background: #f5b95c;
		border-color: #f5b95c;
		color: #17130a;
		font-weight: 600;
	}
	.wide {
		width: 100%;
		margin-bottom: 8px;
	}
	.pill {
		font-size: 11px;
		padding: 3px 9px;
		border-radius: 999px;
		border: 1px solid #1f2937;
		background: #16161c;
		color: #888;
	}
	.notice {
		margin: 0 0 8px;
		font-size: 12px;
		color: #8b8b98;
		overflow-wrap: anywhere;
	}
	.notice code {
		color: #c8c8d4;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list .name {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		text-align: left;
		background: none;
		border-color: transparent;
	}
	.list .name span {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.list .name i {
		width: 9px;
		height: 9px;
		border-radius: 3px;
		flex: none;
	}
	.list .name small {
		color: #6b6b78;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: #b4b4c2;
		margin-bottom: 6px;
	}
	.field {
		display: block;
		margin-bottom: 8px;
		font-size: 12px;
		color: #8b8b98;
	}
	.field input,
	.field select,
	.field textarea {
		display: block;
		box-sizing: border-box;
		width: 100%;
		margin-top: 3px;
		font: inherit;
		font-size: 12px;
		color: #e8e8ee;
		background: #14141b;
		border: 1px solid #2c2c3a;
		border-radius: 6px;
		padding: 6px 8px;
		resize: vertical;
	}
	dl {
		display: grid;
		grid-template-columns: 70px minmax(0, 1fr);
		gap: 4px 8px;
		margin: 0 0 10px;
		font-size: 12px;
	}
	dt {
		color: #8b8b98;
	}
	dd {
		margin: 0;
	}
	.swatches {
		display: flex;
		gap: 6px;
	}
	.swatch {
		width: 22px;
		height: 22px;
		padding: 0;
		border-radius: 50%;
		border: 2px solid transparent;
	}
	.swatch.on {
		border-color: #fff;
	}

	.stage {
		flex: 1;
		min-height: 0;
		position: relative;
		overflow: hidden;
		touch-action: none;
		user-select: none;
		background-color: #0d0d13;
		background-image: radial-gradient(#23232e 1px, transparent 1px);
	}
	.stage.pan {
		cursor: grab;
	}
	.stage.draw {
		cursor: crosshair;
	}
	.world {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	.item {
		position: absolute;
		box-sizing: border-box;
	}
	.stage:not(.pan):not(.draw) .item {
		cursor: move;
	}
	.item.picked {
		outline: calc(2px / var(--z)) solid #f5b95c;
		outline-offset: calc(2px / var(--z));
	}
	.handle {
		position: absolute;
		right: calc(-6px / var(--z));
		bottom: calc(-6px / var(--z));
		width: calc(12px / var(--z));
		height: calc(12px / var(--z));
		background: #f5b95c;
		border-radius: calc(2px / var(--z));
		cursor: nwse-resize;
	}
	.section {
		border: calc(1.5px / var(--z)) dashed color-mix(in srgb, var(--c) 60%, transparent);
		border-radius: 12px;
		background: color-mix(in srgb, var(--c) 5%, transparent);
	}
	.section .title {
		position: absolute;
		left: 0;
		bottom: 100%;
		margin-bottom: calc(4px / var(--z));
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: inherit;
		font-weight: 700;
		font-size: calc(15px / var(--z));
		line-height: 1.3;
		color: var(--c);
	}
	.section .title .look {
		margin-left: calc(6px / var(--z));
		padding: 0 calc(6px / var(--z));
		border-radius: calc(8px / var(--z));
		font-size: calc(11px / var(--z));
		font-weight: 600;
		color: #14141b;
		background: var(--c);
	}
	.name .look {
		flex: none;
		padding: 0 6px;
		border-radius: 8px;
		font-size: 10px;
		font-weight: 600;
		color: #f5b95c;
		border: 1px solid #f5b95c66;
	}
	.section input.title {
		width: 100%;
		background: #14141b;
		border: calc(1px / var(--z)) solid var(--c);
		border-radius: calc(4px / var(--z));
		padding: 0 calc(4px / var(--z));
		box-sizing: border-box;
	}
	.image {
		border-radius: 6px;
		background: #1a1a23;
		box-shadow: 0 6px 18px #0009;
		transition: opacity 0.15s;
	}
	.image.dim {
		opacity: 0.12;
	}
	.image img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 6px;
		pointer-events: none;
	}
	.badges {
		position: absolute;
		left: 6px;
		top: 6px;
		display: flex;
		gap: 4px;
	}
	.badges b {
		font-size: min(calc(10.5px / var(--z)), 26px);
		border-radius: 999px;
		padding: 2px 7px;
		color: #0b0b0f;
	}
	.badges .ok {
		background: #7ee787;
	}
	.badges .sent {
		background: #6ea8ff;
	}
	.caption {
		position: absolute;
		left: 0;
		top: 100%;
		margin-top: 4px;
		width: 100%;
		font-size: min(calc(11.5px / var(--z)), 26px);
		color: #9aa4b8;
		overflow-wrap: anywhere;
	}
	.note {
		background: var(--c);
		color: #1c1c1c;
		border-radius: 4px;
		box-shadow: 0 6px 14px #0008;
		overflow: hidden;
	}
	.note p,
	.note textarea {
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 10px 12px;
		font: inherit;
		font-size: 13px;
		line-height: 1.35;
		color: inherit;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.note textarea {
		background: none;
		border: none;
		outline: none;
		resize: none;
		cursor: text;
	}
	.band {
		position: absolute;
		border: calc(1px / var(--z)) solid #6ea8ff;
		background: #6ea8ff22;
		pointer-events: none;
	}
	.band.draw {
		border: calc(1.5px / var(--z)) dashed #f5b95c;
		background: #f5b95c14;
	}
	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
		font-size: 13px;
		color: #6b6b78;
		pointer-events: none;
	}
</style>
