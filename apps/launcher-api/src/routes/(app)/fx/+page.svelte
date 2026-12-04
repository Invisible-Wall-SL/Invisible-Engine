<script lang="ts">
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import ColorField from '$lib/ColorField.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import DeletedDocsModal, { type DeletedDoc } from '$lib/DeletedDocsModal.svelte';
	import { askConfirm, askText } from '$lib/dialogs.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import { customElementFxVersion, registerCustomElementFx } from '$lib/customElementFx.svelte';
	import { resolve } from '$app/paths';
	import {
		customElementFx,
		customElementFxList,
		type CustomElementFx,
	} from 'constants-shared/elementFx';
	import { PARTICLE_COST_BUDGET, PARTICLE_SAMPLE_BUDGET } from 'engine-shadergraph';
	import {
		FX_FORCE_KINDS,
		FX_FORCE_LIMITS,
		FX_MATERIAL_EFFECT_LOAD_BUDGET,
		FX_MATERIAL_INTENSITY_MAX,
		FX_PATH_MAX_POINTS,
		applyEffectParamDefaults,
		fxMaterialLoadLevel,
		listEffectLayerLeaves,
		validateEffectMaterials,
		type EffectDoc,
		type EffectParam,
		type EffectParamKind,
		type EffectParamLeaf,
		type EffectParamValue,
		type EmitterConfigV3,
		type EmitterLayer,
		type FxForceKind,
	} from 'engine-fx';
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import FxStage, { type FxStageMaterialStat, type ResolvedArt } from './FxStage.svelte';
	import FxCostPanel from './FxCostPanel.svelte';
	import FxBakePanel from './FxBakePanel.svelte';
	import type { FxStageCost } from './fxCost.client';
	import {
		largestFrame,
		materialChoices,
		materialGraphId,
		materialLayerLoad,
		materialLayerCount,
		materialNotes,
		materialParamValue,
		setLayerMaterial,
		setMaterialIntensity,
		setMaterialParam,
		setMaterialTime,
		shortCount,
		type FxMaterialCost,
		type FxMaterialLoad,
		type FxMaterialSkip,
		type FxStagePlain,
	} from './fxMaterial.client';
	import {
		addForce,
		applyPreset,
		blendMode,
		burst,
		colorOverlay,
		curveRange,
		duplicateLayer,
		emissionArc,
		emptyEffectDoc,
		flipbookPlay,
		forcesOf,
		frameMixPercents,
		frameWeightInputs,
		FX_PRESETS,
		gravity,
		insertLayerCopy,
		movementModel,
		layerKeyTaken,
		moveLayer,
		newLayer,
		nextLayerKey,
		removeForce,
		rotationLock,
		setFrameWeight,
		toggleArtFrame,
		particleColor,
		particleSpin,
		setBlendMode,
		setBurst,
		setBurstPattern,
		setBurstTiming,
		setColorEnabled,
		setColorOverlayEnabled,
		setColorOverlayField,
		setCoreParam,
		setCurveBound,
		setCurveEnabled,
		setCurveVaried,
		setEmissionArc,
		setEmissionEnabled,
		setFlipbookFps,
		setFlipbookLoop,
		setForceField,
		setGravity,
		setMovementModel,
		setPath,
		setPathPointField,
		setPathPoints,
		setPathTravel,
		insertPathPoint,
		removePathPoint,
		pathOf,
		setParticleColor,
		setParticleKind,
		setPlacementBone,
		setPlacementOffset,
		setPlacementSpace,
		setParticleSpin,
		setRotationLock,
		setSpawnKind,
		setSpawnRadius,
		setSpawnRect,
		setSpawnRing,
		setSpriteTransform,
		spriteTransform,
		setRigParticleAnimation,
		setRigParticleLoop,
		setRigParticleSkeleton,
		setTriggerDuration,
		setTriggerEvent,
		setTriggerStopEvent,
		setTriggerScope,
		setTriggerMode,
		spawnKind,
		spawnShape,
		UNTITLED_EFFECT_ID,
		type BlendKind,
		type CurveProp,
		type CurveRange,
		type MovementModel,
		type SpawnKind,
		triggerMode,
	} from './fxModel.client';
	import {
		canDrive,
		driveIssues,
		driveWithParam,
		exposeAsNewParam,
		layerDrives,
		layerLeavesWithMaterial,
		leafExposure,
		paramIdFromLabel,
		removeDrive,
		removeLayerDrives,
		removeParam,
		renameLayerInParams,
		renameParam,
		rowDriveState,
		rowExposure,
		setDriveEnd,
		setParamDefault,
		setParamKind,
		setParamNote,
		setParamRange,
		uniqueParamId,
		type RowDriveState,
		type RowExposure,
	} from './fxParams.client';
	import { loadFxRig, type FxSkeletonEntry, type LoadedFxRig } from './fxRig.client';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The in-memory EffectDoc is the SINGLE source of truth while editing. The live
	// preview rebuilds from it on change. It is seeded EITHER from a reopened effect
	// (loader's `?effect=<id>` → `data.openedDoc`) or a fresh empty effect (New). Save
	// writes it back via `/api/fx/save` (the EffectDoc + the editor-only sidecar split).
	const initialDoc = data.openedDoc ?? emptyEffectDoc();
	let doc = $state<EffectDoc>(initialDoc);
	/**
	 * The ONE way this page changes the doc. Every change re-writes the drives' defaults into the
	 * configs, as Save's normalize does, so what the page shows is always what Save stores — whatever
	 * the edit rewrote (a preset, a section switch, a layer added or removed).
	 */
	function setDoc(next: EffectDoc): void {
		doc = applyEffectParamDefaults(next);
	}
	let selectedKey = $state<string>(
		data.openedMeta?.selectedLayer ?? initialDoc.layers[0]?.key ?? '',
	);
	let playing = $state(true);

	/**
	 * The doc exactly as it was last loaded or saved — the baseline the dirty check compares
	 * against. A value compare rather than a `markDirty()` at every mutation site: every edit
	 * here reassigns the WHOLE doc (`doc = { ...doc, … }`) across dozens of call sites, and a
	 * flag that has to be set at each of them is a flag that will eventually be missed. Only the
	 * discard guards read it, so it costs one `stringify` per open / close, not per slider drag.
	 */
	const snapshot = (): string => JSON.stringify($state.snapshot(doc));
	let baseline = snapshot();
	const markSaved = (): void => void (baseline = snapshot());
	const isDirty = (): boolean => snapshot() !== baseline;

	// --- save / open state ------------------------------------------------------
	/** Delete-flow spinner; `busy` (below) unions it with the save machine so every shared
	 * `disabled={busy}` keeps its "either operation in flight" meaning. */
	let deleting = $state(false);
	/** Open-flow spinner — one R2 GET, but the picker must not fire a second open under it. */
	let opening = $state(false);
	let saveError = $state<string>('');
	let savedNote = $state<string>('');
	let pickerId = $state<string>(data.openedDoc?.id ?? '');
	// A LOCAL, reactive copy of the saved-effect index so the picker reflects a save WITHOUT a
	// full reload (the loader only lists effects once, server-side). Upserted on every save.
	let effects = $state<{ id: string; name: string }[]>(data.effects);

	/** Merge a just-saved effect into the picker list (add or relabel), kept name-sorted. */
	function upsertEffect(row: { id: string; name: string }): void {
		const rest = effects.filter((e) => e.id !== row.id);
		effects = [...rest, row].sort((a, b) => a.name.localeCompare(b.name));
	}

	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c-rest batch B) over the OPEN effect. FX
	 * edits one effect at a time and each effect is its OWN R2 object, so the lease `docKey` is
	 * the open effect's id and switching effects re-keys it (`lease.switchDoc`). A never-saved /
	 * untitled effect has no persisted key ⇒ `null` ⇒ inert ⇒ freely editable. `lease.readOnly`
	 * gates the doc `saveState` (its `blockWhen`); the `If-Match` CAS stays the correctness floor.
	 */
	const lease = new LeaseState({
		toolId: 'fx',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: '',
		enabled: data.projectKey.length > 0,
	});

	/** The lease key for an effect id: the persisted slug, or `null` for the untitled sentinel /
	 *  empty (a never-saved effect has nothing to lease). */
	function leaseIdFor(id: string): string | null {
		return id && id !== UNTITLED_EFFECT_ID ? id : null;
	}

	/** Mirror of the lease's current doc key, so a re-key only fires when the OPEN effect actually
	 *  changes (opening a different one, first-saving a new one, deleting the open one) — never on
	 *  every re-save of the same effect. */
	let leasedId: string | null = leaseIdFor(initialDoc.id);
	function leaseSwitch(id: string | null): void {
		if (id === leasedId) return;
		leasedId = id;
		void lease.switchDoc(id);
	}

	/**
	 * Save-state machine (multi-user-concurrency Phase 2a). Manual save; the transport owns the
	 * request. Create encoding stays caller-side and keeps the `isUnsaved ? null : baseEtag`
	 * guard (an unsaved effect keys its id off its NAME, and after a delete the doc resets to
	 * untitled while the held etag stays stale — the `isUnsaved` sentinel decides the create
	 * path, not the etag). A 409 `scope-mismatch` is non-forceable; a plain conflict replaces
	 * the other author's effect (theirs stays in History), surfaced by the wrapper's confirm.
	 * `saveEffectAs` repoints the id + `adoptEtag(null)`, restoring on a declined save.
	 */
	const saveState = new SaveState({
		initialEtag: data.openedEtag,
		blockWhen: () => lease.readOnly,
		save: async ({ baseEtag, force }) => {
			try {
				// A never-saved effect still holds the untitled sentinel, so key its id off the NAME
				// — distinct names ⇒ distinct files. Once saved/opened the id is the stable slug.
				const isUnsaved = doc.id === '' || doc.id === UNTITLED_EFFECT_ID;
				const outgoingId = isUnsaved ? doc.name.trim() || doc.id : doc.id;
				const res = await fetch('/api/fx/save', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						doc: { ...$state.snapshot(doc), id: outgoingId },
						// Editor-only sidecar — NEVER folded into the EffectDoc (out-of-band, §4).
						meta: { selectedLayer: selectedKey },
						projectKey: data.projectKey,
						...(force ? { force: true } : { baseEtag: isUnsaved ? null : baseEtag }),
					}),
				});
				if (res.status === 409) {
					const out = (await res.json().catch(() => ({}))) as {
						error?: string;
						message?: string;
					};
					const msg = out.message ?? 'This effect changed since you opened it.';
					return {
						ok: false,
						reason: out.error === 'scope-mismatch' ? 'scope-mismatch' : 'conflict',
						message: msg,
					};
				}
				if (!res.ok) {
					return { ok: false, reason: 'error', message: `Save failed (HTTP ${res.status}).` };
				}
				const out = (await res.json()) as {
					id: string;
					name: string;
					layers: number;
					etag: string | null;
				};
				// The server slugs the id; adopt it so a subsequent save/open round-trips cleanly.
				setDoc({ ...doc, id: out.id });
				pickerId = out.id;
				// The effect now has a persisted key — re-key the lease onto it (a no-op when
				// re-saving the same effect; the acquire that matters is a NEW / saved-as effect).
				leaseSwitch(leaseIdFor(out.id));
				upsertEffect({ id: out.id, name: out.name });
				// The stored effect is now what's on screen — re-baseline so the discard guards
				// stop warning about edits that have just been persisted.
				markSaved();
				savedNote = `Saved "${out.name}" (${out.layers} layer${out.layers === 1 ? '' : 's'}).`;
				return { ok: true, etag: out.etag };
			} catch {
				return { ok: false, reason: 'error', message: 'Save failed (network error).' };
			}
		},
	});
	/** Union of the in-flight flags — preserves every shared `disabled={busy}`. */
	const busy = $derived(deleting || opening || saveState.busy);

	onMount(() => {
		// A layer copied in a previous effect survives the navigation — surface it on the button.
		clipboardName = readClipboard()?.key ?? '';
		// Acquire the lease for the initially-open effect (if any); inert for a fresh /fx.
		void lease.switchDoc(leasedId);
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			lease.release();
		};
	});

	// Opening an effect is an in-page swap that `confirmDiscard` guards directly; this covers
	// leaving the page — a tool-bar switch or Back in-app, and a reload or tab close.
	guardUnsavedWork(() =>
		isDirty()
			? {
					title: 'This effect has unsaved changes',
					message: 'Leaving this page discards them.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);

	/**
	 * Persist the effect.
	 *
	 * `force` is the author confirming after a conflict: it replaces the other author's
	 * effect, whose version the server keeps in History (an unconditional write always backs
	 * up). The prompt still says so plainly rather than ask a breezy "overwrite?"; the point
	 * of Phase 1 is that this is a decision, not an accident.
	 *
	 * Resolves TRUE only when the effect actually reached R2 — `saveEffectAs` relies on
	 * that to restore the doc it repointed, so a declined overwrite doesn't strand the tab.
	 */
	async function saveEffect(force = false): Promise<boolean> {
		saveError = '';
		savedNote = '';
		const ok = await saveState.save({ force });
		if (ok) return true;
		saveError = saveState.message;
		// A wrong-project save is never forceable — reloading is the only fix.
		if (saveState.status === 'scope-mismatch') return false;
		if (!force && saveState.status === 'conflict') {
			const confirmed = await askConfirm({
				title: 'Overwrite their effect with yours?',
				message:
					`${saveState.message}\n\n` +
					'This replaces the stored effect with yours. Theirs stays in Version history, ' +
					'where it can be restored. Cancel to rename yours instead.',
				confirmLabel: 'Overwrite it',
				danger: true,
			});
			return confirmed ? await saveEffect(true) : false;
		}
		return false;
	}

	/**
	 * Save a COPY of the current effect under a new name. We reset the in-memory doc's id to the
	 * untitled sentinel so `saveEffect` keys the new file off the new name — the original effect's
	 * R2 objects are untouched (we only mutate the in-memory doc, then write a fresh file).
	 */
	async function saveEffectAs(): Promise<void> {
		const suggested = `${doc.name} copy`.trim();
		const name = await askText({
			title: 'Save a copy',
			label: 'Save as a new effect named:',
			value: suggested,
			confirmLabel: 'Save copy',
		});
		if (name === null) return; // cancelled
		const clean = name.trim();
		if (!clean) return;
		// Remember what we were editing: the save can now be REFUSED (the new name may
		// already be someone else's effect), and this function has already repointed the
		// doc at the untitled sentinel. Without a restore, declining the overwrite would
		// strand the tab holding a sentinel id + the copy's name — detached from the
		// original, with every retry hitting the same 409.
		const previous = { id: doc.id, name: doc.name };
		const previousEtag = saveState.etag;
		setDoc({ ...doc, id: UNTITLED_EFFECT_ID, name: clean });
		saveState.adoptEtag(null);
		if (!(await saveEffect())) {
			setDoc({ ...doc, id: previous.id, name: previous.name });
			saveState.adoptEtag(previousEtag);
		}
	}

	/**
	 * Delete the currently-open effect from R2 (both the `.fx.json` and its `.fx.meta.json`
	 * sidecar) and drop it from the picker. If the open doc IS the deleted one, reset the editor
	 * to a fresh untitled effect. Guarded to only fire on an actually-saved effect.
	 *
	 * Conditional on the version this tab opened (`baseEtag`), like a save: when someone saved the
	 * effect since, the server answers a 409 `conflict` and the author decides — deleting their
	 * newer version is never silent. `force` is that decision.
	 */
	async function deleteOpenEffect(): Promise<void> {
		const id = pickerId || (doc.id !== UNTITLED_EFFECT_ID ? doc.id : '');
		if (!id) return;
		const label = effects.find((e) => e.id === id)?.name ?? id;
		const ok = await askConfirm({
			title: `Delete "${label}"?`,
			message: 'You can bring it back from Deleted effects, beside Version history.',
			confirmLabel: 'Delete effect',
			danger: true,
			requireText: label,
		});
		if (!ok) return;
		deleting = true;
		saveError = '';
		savedNote = '';
		const post = (guard: { baseEtag: string } | { force: true }) =>
			fetch('/api/fx/delete', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id, projectKey: data.projectKey, ...guard }),
			});
		const failure = async (res: Response): Promise<{ error?: string; message?: string }> =>
			(await res.json().catch(() => ({}))) as { error?: string; message?: string };
		try {
			// The typed-name confirm above already guards a delete with no version to compare against.
			const etag = id === doc.id ? saveState.etag : null;
			let res = await post(etag ? { baseEtag: etag } : { force: true });
			if (res.status === 409) {
				const out = await failure(res);
				const msg = out.message ?? 'Someone saved this effect after you opened it.';
				// A wrong-project delete (`scope-mismatch`) is never forceable — reloading is the fix.
				if (out.error !== 'conflict') {
					saveError = msg;
					return;
				}
				const anyway = await askConfirm({
					title: `Delete "${label}" anyway?`,
					message:
						`${msg}\n\n` +
						'Deleting now removes their newer version too. It stays in Deleted effects, ' +
						'where it can be restored.',
					confirmLabel: 'Delete anyway',
					danger: true,
				});
				if (!anyway) return;
				res = await post({ force: true });
			}
			if (!res.ok) {
				saveError = (await failure(res)).message ?? `Delete failed (HTTP ${res.status}).`;
				return;
			}
			effects = effects.filter((e) => e.id !== id);
			savedNote = `Deleted "${label}".`;
			if (doc.id === id) {
				const fresh = emptyEffectDoc();
				setDoc(fresh);
				selectedKey = fresh.layers[0]?.key ?? '';
				// The open effect is gone → nothing to lease; go inert (freely editable).
				leaseSwitch(null);
				// …and nothing left to discard, so the guards must not warn about the blank effect
				// that replaced it.
				markSaved();
			}
			pickerId = '';
		} catch {
			saveError = 'Delete failed (network error).';
		} finally {
			deleting = false;
		}
	}

	// --- opening an effect ------------------------------------------------------
	/**
	 * Switching effects is an IN-MEMORY swap, not a navigation.
	 *
	 * It used to be `window.location.href = '/fx?effect=…'`, which re-ran the page loader to
	 * fetch one small JSON doc. The loader's real cost is everything ELSE it derives:
	 * `loadRegionSet` for EVERY manifest in the project (sequentially, several R2 round-trips
	 * each), plus the LayoutDoc and the Flow v2 graph for the trigger vocabulary — none of which
	 * depends on which effect is open. The full document load also tore down the stage's WebGL
	 * context and threw away the `artCache`, so every atlas the new effect used was re-fetched
	 * from cold. `/api/fx/effect` returns the doc, its sidecar and its ETag, which is all a swap
	 * actually needs.
	 *
	 * `?effect=` is still kept in the address bar so the deep link is unchanged and shareable —
	 * via `replaceState`, which updates the URL WITHOUT running a load. The loader therefore
	 * stays the seeder for a cold open of that link; it simply stops being the seeder for a
	 * switch made inside the tool.
	 *
	 * The rig backdrop is deliberately NOT reset: it is a workspace aid, not part of the
	 * effect, and pinning a series of effects onto the same rig is the normal way to author
	 * them. The reload only cleared it as a side effect of destroying the page.
	 */
	/** Per-effect editor state that must NOT survive a swap. */
	function resetPerEffectView(): void {
		saveError = '';
		savedNote = '';
		presetId = '';
		preview = {};
		exposeMenu = null;
		focusParam = '';
		stage?.resetView();
	}

	/** Ask before anything that would DISCARD unsaved edits. */
	async function confirmDiscard(action: string): Promise<boolean> {
		if (!isDirty()) return true;
		return await askConfirm({
			title: `"${doc.name || 'This effect'}" has unsaved changes`,
			message: `${action} will discard them.`,
			confirmLabel: 'Discard them',
			danger: true,
		});
	}

	async function newEffect(): Promise<void> {
		if (!(await confirmDiscard('Starting a new effect'))) return;
		const fresh = emptyEffectDoc();
		setDoc(fresh);
		selectedKey = fresh.layers[0]?.key ?? '';
		pickerId = '';
		playing = true;
		// No stored doc behind a fresh effect ⇒ the next save takes the create path, and there is
		// nothing to lease until it has a persisted key.
		saveState.adoptEtag(null);
		leaseSwitch(null);
		resetPerEffectView();
		markSaved();
		replaceState(resolve('/fx'), {});
	}

	/**
	 * Make a stored effect the open one — the tail of opening it and of bringing a deleted one
	 * back. `selectedLayer` is the sidecar's remembered layer (the loader's precedence), else the
	 * first, so reopening restores the inspector focus exactly as before.
	 */
	function showEffect(next: EffectDoc, etag: string | null, selectedLayer?: string): void {
		setDoc(next);
		selectedKey = selectedLayer ?? next.layers[0]?.key ?? '';
		pickerId = next.id;
		playing = true;
		saveState.adoptEtag(etag);
		leaseSwitch(leaseIdFor(next.id));
		resetPerEffectView();
		markSaved();
		replaceState(resolve(`/fx?effect=${encodeURIComponent(next.id)}`), {});
	}

	async function openEffect(id: string): Promise<void> {
		if (!id || opening) return;
		if (id === doc.id && !isDirty()) return; // already open and untouched
		const label = effects.find((e) => e.id === id)?.name ?? id;
		if (!(await confirmDiscard(`Opening "${label}"`))) return;
		opening = true;
		saveError = '';
		try {
			const qs = new URLSearchParams({ id, project: data.projectKey });
			const res = await fetch(`/api/fx/effect?${qs}`);
			if (!res.ok) {
				const out = (await res.json().catch(() => ({}))) as { message?: string };
				saveError = out.message ?? `Could not open "${label}" (HTTP ${res.status}).`;
				return;
			}
			const out = (await res.json()) as {
				doc: EffectDoc;
				meta: { selectedLayer?: string };
				etag: string | null;
			};
			showEffect(out.doc, out.etag, out.meta?.selectedLayer);
		} catch {
			saveError = `Could not open "${label}" (network error).`;
		} finally {
			opening = false;
		}
	}

	// ── History ──
	let historyOpen = $state(false);
	/** Read once on open — the page is inert behind the dialog, and a per-render compare would
	 *  stringify the doc on every slider drag. */
	let historyDirty = $state(false);
	const historyEffect = $derived(saveState.etag ? leaseIdFor(doc.id) : null);
	const historyUrl = $derived(
		historyEffect
			? `/api/fx/backups?${new URLSearchParams({ effect: historyEffect, projectKey: data.projectKey })}`
			: '',
	);
	function openHistory(): void {
		historyDirty = isDirty();
		historyOpen = true;
	}
	/**
	 * POST a restore of `backupId` onto `effectId`. `baseEtag` is the version the tab holds, or
	 * `null` to re-create a deleted effect (a 409 if it has since been recreated). Answers the
	 * restored doc under the effect's id, or the message to show in the history modal.
	 */
	async function postRestore(
		effectId: string,
		backupId: string,
		baseEtag: string | null,
	): Promise<{ doc: EffectDoc; etag: string | null } | string> {
		if (saveState.busy) return 'A save is in progress — try again in a moment.';
		saveState.cancelAutosave();
		const res = await fetch(`/api/fx/backups?${new URLSearchParams({ effect: effectId })}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id: backupId, baseEtag, projectKey: data.projectKey }),
		});
		const out = (await res.json().catch(() => ({}))) as {
			doc?: EffectDoc;
			etag?: string | null;
			message?: string;
			error?: string;
		};
		if (!res.ok || !out.doc) return out.message ?? out.error ?? `Restore failed (${res.status}).`;
		return { doc: { ...out.doc, id: effectId }, etag: out.etag ?? null };
	}
	async function restoreBackup(id: string): Promise<string | null> {
		const effectId = historyEffect;
		if (!effectId) return 'No saved effect is open.';
		if (lease.readOnly)
			return 'Another author is editing this effect — take over before restoring.';
		const out = await postRestore(effectId, id, saveState.etag);
		if (typeof out === 'string') return out;
		const restored = out.doc;
		setDoc(restored);
		if (!restored.layers.some((l) => l.key === selectedKey)) {
			selectedKey = restored.layers[0]?.key ?? '';
		}
		saveState.adoptEtag(out.etag);
		upsertEffect({ id: restored.id, name: restored.name });
		resetPerEffectView();
		markSaved();
		savedNote = `Restored an earlier version of "${restored.name}".`;
		historyOpen = false;
		return null;
	}

	// ── Deleted effects ── a deleted effect keeps its History, so it can be brought back.
	let deletedOpen = $state(false);
	/** The deleted effect whose versions are listed (its own `DocHistoryModal`). */
	let deletedTarget = $state<DeletedDoc | null>(null);
	const deletedListUrl = $derived(
		`/api/fx/backups?${new URLSearchParams({ deleted: '1', projectKey: data.projectKey })}`,
	);
	const deletedHistoryUrl = $derived(
		deletedTarget
			? `/api/fx/backups?${new URLSearchParams({ effect: deletedTarget.id, projectKey: data.projectKey })}`
			: '',
	);
	function pickDeleted(target: DeletedDoc): void {
		deletedOpen = false;
		historyDirty = isDirty();
		deletedTarget = target;
	}
	/** Re-create the deleted effect from a backup and open it, like opening a saved effect. */
	async function restoreDeleted(id: string): Promise<string | null> {
		const target = deletedTarget;
		if (!target) return 'No deleted effect is picked.';
		if (opening) return 'An effect is opening — try again in a moment.';
		if (!(await confirmDiscard(`Restoring "${target.name}"`)))
			return 'Nothing was restored — your unsaved changes are kept.';
		const out = await postRestore(target.id, id, null);
		if (typeof out === 'string') return out;
		showEffect(out.doc, out.etag);
		upsertEffect({ id: out.doc.id, name: out.doc.name });
		savedNote = `Restored "${out.doc.name}".`;
		deletedTarget = null;
		return null;
	}

	const selected = $derived(doc.layers.find((l) => l.key === selectedKey));
	const config = $derived(selected?.config);

	let stage = $state<FxStage | null>(null);

	// --- materials (Invisible Shader Graph step 8d.5) ------------------------------
	// The project's compiled Shader Graph effects, read from `GET /api/shaders/effects` (the
	// compiled set only, through `shaderEffectsReadScope`) and registered as the Scene Editor
	// registers them, so `FxStage` draws a layer's material through the game's renderer.
	let shaderSet = $state<{
		state: 'loading' | 'loaded' | 'failed';
		skipped: FxMaterialSkip[];
		costs: FxMaterialCost[];
	}>({ state: 'loading', skipped: [], costs: [] });

	onMount(async () => {
		try {
			const qs = new URLSearchParams({ projectKey: data.projectKey });
			const res = await fetch(`/api/shaders/effects?${qs}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const out = (await res.json()) as {
				effects?: unknown[];
				skipped?: FxMaterialSkip[];
				costs?: FxMaterialCost[];
			};
			registerCustomElementFx(out.effects ?? []);
			shaderSet = { state: 'loaded', skipped: out.skipped ?? [], costs: out.costs ?? [] };
		} catch {
			shaderSet = { state: 'failed', skipped: [], costs: [] };
		}
	});

	/** The registered effect a kind names (re-read when the set is registered). */
	function registeredEffect(kind: string | undefined): CustomElementFx | undefined {
		void customElementFxVersion();
		return kind ? customElementFx(kind) : undefined;
	}

	const materialOptions = $derived.by(() => {
		void customElementFxVersion();
		return materialChoices(customElementFxList());
	});
	/** The picker's groups: made for particles, then the rest (one group needs no heading). */
	const materialGroups = $derived(
		[
			{ label: 'Made for particles', options: materialOptions.filter((o) => o.particles) },
			{ label: 'Other effects', options: materialOptions.filter((o) => !o.particles) },
		].filter((g) => g.options.length),
	);

	/** How the stage draws each material layer, as it last said. */
	let materialStats = $state<Record<string, FxStageMaterialStat>>({});

	/** What the stage last measured the effect to cost (the Cost panel under the preview). */
	let stageCost = $state<FxStageCost | undefined>();

	/**
	 * Each atlas's regions once resolved: a layer's largest frame sizes its material load estimate
	 * and is the art size the Cost panel shows.
	 */
	let artRegions = $state<Record<string, ResolvedArt['regions']>>({});
	$effect(() => {
		for (const layer of doc.layers) {
			const key = layer.art.assetKey;
			if (!key || key in artRegions) continue;
			resolveArt(key)
				.then((art) => {
					if (art) artRegions = { ...artRegions, [key]: art.regions };
				})
				.catch(() => {
					// The estimate waits (frame 0); the next read asks again.
					artCache.delete(key);
				});
		}
	});

	const materialCost = (kind: string | undefined): FxMaterialCost | undefined =>
		kind ? shaderSet.costs.find((c) => c.id === materialGraphId(kind)) : undefined;

	/** Each material layer's load: measured once it has drawn, else the §10 estimate. */
	const layerLoads = $derived.by((): Record<string, FxMaterialLoad> => {
		const out: Record<string, FxMaterialLoad> = {};
		for (const layer of doc.layers) {
			const kind = layer.material?.kind;
			const stat = materialStats[layer.key];
			const load = materialLayerLoad({
				layer,
				effect: registeredEffect(kind),
				cost: materialCost(kind)?.cost,
				frame: largestFrame(layer, artRegions[layer.art.assetKey]),
				measuredArea: stat?.state === 'on' ? stat.peakArea : undefined,
			});
			if (load) out[layer.key] = load;
		}
		return out;
	});

	const effectLoad = $derived.by(() => {
		const loads = Object.values(layerLoads);
		if (!loads.length) return undefined;
		const load = loads.reduce((sum, l) => sum + l.load, 0);
		return {
			load,
			level: fxMaterialLoadLevel(load, FX_MATERIAL_EFFECT_LOAD_BUDGET),
			measured: loads.every((l) => l.measured),
		};
	});

	/** Layers whose material the project does not compile (`validateEffectMaterials`). */
	const materialIssues = $derived.by(() => {
		void customElementFxVersion();
		if (shaderSet.state !== 'loaded') return new Set<string>();
		const issues = validateEffectMaterials(doc, (kind) => !!customElementFx(kind));
		return new Set(issues.map((i) => i.layer));
	});

	const stagePlainOf = (stat: FxStageMaterialStat | undefined): FxStagePlain | undefined =>
		stat && stat.state !== 'on' ? stat.state : undefined;

	const selectedEffect = $derived(registeredEffect(selected?.material?.kind));
	const selectedCost = $derived(materialCost(selected?.material?.kind));
	const selectedLoad = $derived(selected ? layerLoads[selected.key] : undefined);
	const selectedNotes = $derived(
		selected
			? materialNotes({
					layer: selected,
					params: doc.params,
					materialLayers: materialLayerCount(doc.layers),
					effect: selectedEffect,
					notCompiled: materialIssues.has(selected.key),
					skipped: shaderSet.skipped,
					cost: selectedCost,
					load: selectedLoad,
					stagePlain: stagePlainOf(materialStats[selected.key]),
				})
			: [],
	);
	/** `/shaders` is a separate tool: the link shows only to an author who may open it. */
	const canOpenShaders = data.tools.some((t) => t.id === 'shaders');
	/** `/shaders` opens a graph by `?graph=`, a studio-library one with `&shared=1`. */
	const shaderGraphQuery = (kind: string): string =>
		`graph=${encodeURIComponent(materialGraphId(kind))}` +
		(materialCost(kind)?.shared ? '&shared=1' : '') +
		(data.projectKey ? `&project=${encodeURIComponent(data.projectKey)}` : '');
	const loadPercent = (l: { load: number; budget: number }): number =>
		Math.round((100 * l.load) / l.budget);

	// --- art resolution (reuse the editor's region + asset endpoints) -----------
	// The editor's region/asset endpoints accept the `fx` tool as well (their `altTools`),
	// so FX reads regions + the page image straight from them — no new shared art surface.
	const artCache = new Map<string, Promise<ResolvedArt | null>>();

	function resolveArt(assetKey: string): Promise<ResolvedArt | null> {
		const hit = artCache.get(assetKey);
		if (hit) return hit;
		const p = (async (): Promise<ResolvedArt | null> => {
			const res = await fetch(`/api/editor/regions?sheet=${encodeURIComponent(assetKey)}`);
			if (!res.ok) return null;
			const set = (await res.json()) as {
				pageKey: string;
				pageVersion?: string;
				pageWidth: number;
				pageHeight: number;
				regions: { name: string; x: number; y: number; w: number; h: number; rotated?: boolean }[];
			};
			if (!set.pageKey) return null;
			const v = set.pageVersion ? `&v=${encodeURIComponent(set.pageVersion)}` : '';
			return {
				pageUrl: `/api/editor/asset?key=${encodeURIComponent(set.pageKey)}${v}`,
				pageWidth: set.pageWidth,
				pageHeight: set.pageHeight,
				regions: set.regions,
			};
		})();
		artCache.set(assetKey, p);
		return p;
	}

	// --- rig-particle resolution (Tier C) -------------------------------------
	// A `particleKind:'spine'` layer's `spineParticle.skeletonKey` is the CANONICAL bundle key —
	// the skeleton entry's `folder`, which is EXACTLY the key the runtime registers the rig under
	// in `loadedAssets` (`editorArt.spines[].key` = `bundleFromAssetKey(...)` = the `folder`) and the
	// key the bake dangling-`skeletonKey` guard checks. Authoring this same key means a saved rig
	// effect resolves verbatim in the shipped game (no translation layer). The stage pools
	// `RigView` instances built from the loaded skeleton; we load + cache it here (reusing
	// `loadFxRig`, the SAME loader the backdrop uses — no second skeleton load path) and hand the
	// stage a `resolveSkeleton`. Only ONE skeleton ships per `folder` (the runtime/editor-art take
	// the first entry in a bundle), so resolving by `folder` matches what the game will register.
	const skeletonCache = new Map<string, Promise<LoadedFxRig | null>>();
	// Reactive bump so the inspector re-derives the animation list once a skeleton finishes loading.
	let skeletonMetaVersion = $state(0);
	const skeletonMeta = new Map<string, LoadedFxRig>();

	function resolveSkeleton(skeletonKey: string): Promise<LoadedFxRig | null> {
		const hit = skeletonCache.get(skeletonKey);
		if (hit) return hit;
		const entry = skeletons.find((s) => s.folder === skeletonKey);
		const p = (async (): Promise<LoadedFxRig | null> => {
			if (!entry) return null;
			try {
				const loaded = await loadFxRig(entry);
				skeletonMeta.set(skeletonKey, loaded);
				skeletonMetaVersion++;
				return loaded;
			} catch {
				return null;
			}
		})();
		skeletonCache.set(skeletonKey, p);
		return p;
	}

	// The shippable rig-particle skeletons: one per `folder` (the runtime/editor-art ship the
	// FIRST skeleton of a bundle, so a `folder` maps to exactly one shippable skeleton). Deduping by
	// `folder` keeps the picker option values unique AND in the canonical key namespace the layer
	// saves. A root-level bundle (`folder:''`) can't be a stable lookup key, so it's excluded.
	const rigParticleSkeletons = $derived.by((): FxSkeletonEntry[] => {
		const seen = new Set<string>();
		const out: FxSkeletonEntry[] = [];
		for (const s of skeletons) {
			if (!s.folder || seen.has(s.folder)) continue;
			seen.add(s.folder);
			out.push(s);
		}
		return out;
	});

	// The animation clips for the SELECTED layer's rig-particle skeleton (loaded on demand). An
	// empty list (not yet loaded / unknown) degrades the Animation control to a free-text input.
	const rigParticleAnimations = $derived.by((): string[] => {
		void skeletonMetaVersion; // re-derive once a load resolves
		const key = selected?.spineParticle?.skeletonKey;
		if (!key) return [];
		const loaded = skeletonMeta.get(key);
		if (loaded) return loaded.animations;
		// Kick off a load so the dropdown populates (no-op if already cached/in-flight).
		void resolveSkeleton(key);
		return [];
	});

	// The chosen atlas's region names (for the region picker checkboxes).
	let pickerAtlasKey = $state<string>('');
	let pickerRegions = $state<string[]>([]);

	$effect(() => {
		const key = selected?.art.assetKey;
		if (key) pickerAtlasKey = key;
	});

	const atlasOptions = $derived(data.atlases);

	async function selectAtlas(manifestKey: string): Promise<void> {
		pickerAtlasKey = manifestKey;
		// Re-selecting an atlas re-resolves it: drop the cached region set so a re-authored
		// atlas is picked up fresh (new page version) without a full page reload.
		artCache.delete(manifestKey);
		const a = atlasOptions.find((x) => x.manifestKey === manifestKey);
		pickerRegions = a ? a.regions : [];
		if (selected) {
			// Binding an atlas clears stale frames so the picker drives art.frames cleanly.
			updateSelected((l) => ({ ...l, art: { ...l.art, assetKey: manifestKey, frames: [] } }));
		}
	}

	// Seed the picker region list when a layer with art is selected.
	$effect(() => {
		const key = selected?.art.assetKey;
		const a = key ? atlasOptions.find((x) => x.manifestKey === key) : undefined;
		pickerRegions = a ? a.regions : [];
	});

	// Toggle a region in the layer's art. Selecting >1 frame no longer auto-forces a flipbook — the
	// default is a random MIX (one image per particle, weightable below); Flipbook is opt-in.
	function toggleFrame(name: string): void {
		if (!selected) return;
		updateSelected((l) => toggleArtFrame(l, name));
	}

	// The Mix control's per-frame slider values + their normalized % readout (static multi-frame).
	const mixWeights = $derived(selected ? frameWeightInputs(selected) : []);
	const mixPercents = $derived(selected ? frameMixPercents(selected) : []);

	// --- Tier B: Rig backdrop -------------------------------------------------
	// The backdrop is a project rig loaded purely as an authoring aid: play a clip and
	// pin `bone`-placed layers onto its bones. The skeleton list comes from the SAME
	// `/rig-viewer/skeletons` endpoint the Rig Viewer / Rigger use (its gate now also accepts the
	// `fx` tool). `onRigMeta` is the stage telling us the loaded rig's clip / skin / bone
	// lists, which drive the dropdowns below.
	let skeletons = $state<FxSkeletonEntry[]>([]);
	let rigKey = $state<string>('');
	let rigAnimation = $state<string>('');
	let rigSkin = $state<string>('');
	let rigMeta = $state<{ animations: string[]; skins: string[]; bones: string[] }>({
		animations: [],
		skins: [],
		bones: [],
	});

	const rigEntry = $derived(
		skeletons.find((s) => `${s.dir_b64}/${s.skeleton_file}` === rigKey) ?? null,
	);

	onMount(async () => {
		try {
			const res = await fetch('/rig-viewer/skeletons');
			if (!res.ok) return;
			const d = (await res.json()) as { skeletons?: FxSkeletonEntry[] };
			skeletons = d.skeletons ?? [];
		} catch {
			// Leave the list empty — the backdrop picker just offers "none".
		}
	});

	function selectSkeleton(key: string): void {
		rigKey = key;
		// Reset the clip/skin so the stage doesn't try to play a previous skeleton's clip while
		// the new rig loads; `onRigMeta` picks a valid default once it's loaded.
		rigAnimation = '';
		rigSkin = '';
	}

	function onRigMeta(meta: { animations: string[]; skins: string[]; bones: string[] }): void {
		rigMeta = meta;
		// Default to the first clip so a freshly-picked backdrop animates immediately.
		if (!meta.animations.includes(rigAnimation)) rigAnimation = meta.animations[0] ?? '';
		if (rigSkin && !meta.skins.includes(rigSkin)) rigSkin = '';
	}

	// --- immutable doc edits ----------------------------------------------------
	/**
	 * While set, a layer edit lands HERE instead of on the doc. ⚡ Expose uses it to run a row's own
	 * setter on a scratch copy and diff the leaves it writes, so no row needs a hand-written path list.
	 * A plain variable, not state: a dry run must never trigger a render.
	 */
	let probing: { layer: EmitterLayer } | null = null;

	function updateSelected(fn: (l: EmitterLayer) => EmitterLayer): void {
		if (probing) {
			probing.layer = fn(probing.layer);
			return;
		}
		setDoc({ ...doc, layers: doc.layers.map((l) => (l.key === selectedKey ? fn(l) : l)) });
	}

	function patchConfig(next: EmitterConfigV3): void {
		updateSelected((l) => ({ ...l, config: next }));
	}

	function addLayer(): void {
		const key = nextLayerKey(doc);
		setDoc({ ...doc, layers: [...doc.layers, newLayer(key)] });
		selectedKey = key;
	}

	function removeLayer(key: string): void {
		const layers = doc.layers.filter((l) => l.key !== key);
		// The drives that named it go too, so a later layer can never inherit them.
		setDoc(removeLayerDrives({ ...doc, layers }, key));
		if (selectedKey === key) selectedKey = layers[0]?.key ?? '';
	}

	function renameLayer(key: string, name: string): void {
		const clean = name.trim();
		if (!clean || layerKeyTaken(doc, clean)) return;
		setDoc(
			renameLayerInParams(
				{ ...doc, layers: doc.layers.map((l) => (l.key === key ? { ...l, key: clean } : l)) },
				key,
				clean,
			),
		);
		if (selectedKey === key) selectedKey = clean;
	}

	// --- layer stack: duplicate / copy-paste / reorder ---------------------------
	// The clipboard lives in `localStorage`, not just a rune, so a layer can be copied out of ONE
	// effect and pasted into ANOTHER — opening an effect is a full page navigation here, so an
	// in-memory clipboard would die on the way. `clipboardName` mirrors it for the button label.
	const LAYER_CLIPBOARD_KEY = 'invisible-fx.layer-clipboard';
	let clipboardName = $state<string>('');

	function readClipboard(): EmitterLayer | null {
		try {
			const raw = localStorage.getItem(LAYER_CLIPBOARD_KEY);
			if (!raw) return null;
			const layer = JSON.parse(raw) as EmitterLayer;
			return layer && typeof layer.key === 'string' && layer.config ? layer : null;
		} catch {
			return null;
		}
	}

	function copyLayer(key: string): void {
		const layer = doc.layers.find((l) => l.key === key);
		if (!layer) return;
		try {
			localStorage.setItem(LAYER_CLIPBOARD_KEY, JSON.stringify($state.snapshot(layer)));
			clipboardName = layer.key;
			savedNote = `Copied "${layer.key}".`;
		} catch {
			saveError = 'Could not copy this layer (browser storage is unavailable).';
		}
	}

	function pasteLayer(): void {
		const layer = readClipboard();
		if (!layer) return;
		const next = insertLayerCopy(doc, layer, selectedKey || undefined);
		setDoc(next.doc);
		selectedKey = next.key;
	}

	function duplicateSelected(key: string): void {
		const next = duplicateLayer(doc, key);
		setDoc(next.doc);
		selectedKey = next.key;
	}

	function reorderLayer(key: string, delta: number): void {
		setDoc(moveLayer(doc, key, delta));
	}

	// --- inspector readouts (derived from the config) ---------------------------
	// The three varying curves read through ONE seam (`curveRange`) so alpha/scale/speed all get the
	// same min/max treatment — `undefined` means the config carries no behavior for it yet, which
	// the section turns into an "add it" checkbox rather than silently vanishing.
	const alphaRange = $derived(config ? curveRange(config, 'alpha') : undefined);
	const scaleRange = $derived(config ? curveRange(config, 'scale') : undefined);
	const speedRange = $derived(config ? curveRange(config, 'speed') : undefined);
	const overlay = $derived(config ? colorOverlay(config) : undefined);
	const lockAngle = $derived(config ? rotationLock(config) : undefined);
	const spriteXf = $derived(config ? spriteTransform(config) : undefined);
	const PIVOT_POINTS = [
		{ label: 'Top left', x: 0, y: 0 },
		{ label: 'Top', x: 0.5, y: 0 },
		{ label: 'Top right', x: 1, y: 0 },
		{ label: 'Left', x: 0, y: 0.5 },
		{ label: 'Centre', x: 0.5, y: 0.5 },
		{ label: 'Right', x: 1, y: 0.5 },
		{ label: 'Bottom left', x: 0, y: 1 },
		{ label: 'Bottom', x: 0.5, y: 1 },
		{ label: 'Bottom right', x: 1, y: 1 },
	];
	const flipbook = $derived(selected ? flipbookPlay(selected) : undefined);
	const shape = $derived(config ? spawnShape(config) : undefined);
	const spawnSel = $derived<SpawnKind>(config ? (spawnKind(config) ?? 'circle') : 'circle');
	const brst = $derived(config ? burst(config) : undefined);
	const emission = $derived(config ? emissionArc(config) : undefined);
	const spin = $derived(config ? particleSpin(config) : undefined);
	const moveModel = $derived<MovementModel>(config ? movementModel(config) : 'speed');
	const path = $derived(config ? pathOf(config) : undefined);
	const pathTimed = $derived(
		!!path &&
			(path.emit === 'travel' || (path.emit === 'along' && path.along.distribution === 'sweep')),
	);
	const grav = $derived(config ? gravity(config) : undefined);
	const forces = $derived(config ? forcesOf(config) : []);
	const tint = $derived(config ? particleColor(config) : undefined);
	const blend = $derived<BlendKind>(config ? blendMode(config) : 'normal');

	let presetId = $state<string>('');
	let forceKind = $state<FxForceKind | ''>('');

	const FORCE_LABELS: Record<FxForceKind, string> = {
		gravity: 'Gravity',
		wind: 'Wind',
		vortex: 'Vortex',
		attractor: 'Attractor / repulsor',
		turbulence: 'Turbulence',
		drag: 'Drag',
	};

	function addSelectedForce(kind: FxForceKind | ''): void {
		if (!kind || !config) return;
		patchConfig(addForce(config, kind));
		forceKind = '';
	}

	function applySelectedPreset(key: string): void {
		if (!key) return;
		updateSelected((l) => applyPreset(l, key));
		presetId = '';
	}

	// --- exposed parameters -------------------------------------------------------
	/** The preview values the panel's sliders set — NOT saved. The stage reads them on its ticker, so
	 * moving one changes the effect live with no reset. */
	let preview = $state<Record<string, EffectParamValue>>({});
	const previewValues = (): Readonly<Record<string, EffectParamValue>> => preview;
	/** The parameter the panel highlights (just made, or followed from a driven row). */
	let focusParam = $state('');
	/** The open ⚡ menu: what it exposes, on which layer, and where it sits. */
	let exposeMenu = $state<{
		exposure: RowExposure;
		layerKey: string;
		x: number;
		y: number;
	} | null>(null);
	/** The "All parameters" tree renders only while it is open. */
	let leavesOpen = $state(false);

	const params = $derived(doc.params ?? []);
	const issues = $derived(driveIssues(doc));
	/** Each driven leaf of the selected layer, by canonical path. */
	const selectedDrives = $derived(
		selected ? layerDrives(doc, selected.key) : (new Map() as ReturnType<typeof layerDrives>),
	);
	/** The selected layer as plain data — what a dry run starts from. */
	const selectedPlain = $derived(
		selected ? ($state.snapshot(selected) as EmitterLayer) : undefined,
	);

	/** Run `apply` (a row's own setter) on a scratch copy of the selected layer. */
	function dryRun(
		apply: (v: EffectParamValue) => void,
		v: EffectParamValue,
	): EmitterLayer | undefined {
		if (!selectedPlain) return undefined;
		const scratch = { layer: JSON.parse(JSON.stringify(selectedPlain)) as EmitterLayer };
		probing = scratch;
		try {
			apply(v);
		} finally {
			probing = null;
		}
		return scratch.layer;
	}

	function exposureOf(
		label: string,
		kind: EffectParamKind,
		value: EffectParamValue,
		low: EffectParamValue,
		high: EffectParamValue,
		apply: (v: EffectParamValue) => void,
	): RowExposure | undefined {
		if (!selectedPlain) return undefined;
		return rowExposure({
			label,
			kind,
			current: selectedPlain,
			value,
			low,
			high,
			run: (v) => dryRun(apply, v),
		});
	}

	/**
	 * What each row writes, by row key — the cheap half of "is this row driven". Finding it runs the
	 * row's setter on scratch copies, so it is done once per row and again only when the layer's
	 * config SHAPE (its set of leaves) changes — not on every render, not on a value edit. The full
	 * exposure is built only when ⚡ is clicked. A plain record: a cache, not state.
	 */
	const rowWrites: Record<string, { shape: string; writes: string[]; ownLeaf?: string }> = {};
	/** The selected layer's config shape: its leaf paths. Only read while it has drives. */
	const layerShape = $derived(
		selectedPlain
			? listEffectLayerLeaves(selectedPlain)
					.map((l) => l.path)
					.join('|')
			: '',
	);

	/** How a row reads under a drive — only worked out when the selected layer has any. */
	function rowDrive(
		key: string,
		label: string,
		kind: EffectParamKind,
		value: EffectParamValue,
		low: EffectParamValue,
		high: EffectParamValue,
		apply: (v: EffectParamValue) => void,
	): RowDriveState | undefined {
		if (selectedDrives.size === 0) return undefined;
		let hit = rowWrites[key];
		if (hit?.shape !== layerShape) {
			const exposure = exposureOf(label, kind, value, low, high, apply);
			if (!exposure) return undefined;
			hit = { shape: layerShape, writes: exposure.writes, ownLeaf: exposure.ownLeaf };
			rowWrites[key] = hit;
		}
		return rowDriveState(selectedDrives, hit);
	}

	/** A row edit: under an as-is drive it edits the parameter's default; under a mapped drive the row
	 * is read-only; otherwise it is the row's own setter. */
	function editRow<V extends EffectParamValue>(
		driven: RowDriveState | undefined,
		v: V,
		apply: (v: V) => void,
	): void {
		if (driven?.editable) setDoc(setParamDefault(doc, driven.param.id, v));
		else if (!driven) apply(v);
	}

	function openExpose(e: MouseEvent, exposure: RowExposure | undefined): void {
		if (!exposure || !selected) return;
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const width = 260;
		exposeMenu = {
			exposure,
			layerKey: selected.key,
			x: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
			y: Math.min(rect.bottom + 4, window.innerHeight - 200),
		};
	}

	function showParam(id: string): void {
		focusParam = id;
		requestAnimationFrame(() =>
			document.getElementById(`fx-param-${id}`)?.scrollIntoView({ block: 'nearest' }),
		);
	}

	async function exposeAsNew(): Promise<void> {
		const menu = exposeMenu;
		if (!menu) return;
		exposeMenu = null;
		const suggested = uniqueParamId(doc, paramIdFromLabel(menu.exposure.label));
		const name = await askText({
			title: 'New parameter',
			label: 'Its name — the id a binding or Flow sets:',
			value: suggested,
			confirmLabel: 'Create',
		});
		if (name === null || !name.trim()) return;
		const made = exposeAsNewParam(doc, menu.layerKey, menu.exposure, name);
		setDoc(made.doc);
		savedNote = `Exposed "${menu.exposure.label}" as "${made.id}".`;
		showParam(made.id);
	}

	function exposeWith(paramId: string): void {
		const menu = exposeMenu;
		if (!menu) return;
		exposeMenu = null;
		setDoc(driveWithParam(doc, paramId, menu.layerKey, menu.exposure));
		savedNote = `"${menu.exposure.label}" is now driven by "${paramId}".`;
		showParam(paramId);
	}

	function renameParamTo(id: string, next: string): void {
		const renamed = renameParam(doc, id, next);
		if (renamed === doc) return;
		setDoc(renamed);
		const clean = next.trim();
		if (id in preview) {
			const moved = { ...preview, [clean]: preview[id] };
			delete moved[id];
			preview = moved;
		}
		if (focusParam === id) focusParam = clean;
	}

	function deleteParam(id: string): void {
		setDoc(removeParam(doc, id));
		const next = { ...preview };
		delete next[id];
		preview = next;
	}

	function previewOf(param: EffectParam): EffectParamValue {
		return preview[param.id] ?? param.default;
	}

	/** The "All parameters" tree: the selected layer's leaves, grouped by emitter / behaviour. */
	type LeafRow = EffectParamLeaf & { sub: string };
	const leafGroups = $derived.by((): { name: string; leaves: LeafRow[] }[] => {
		if (!leavesOpen || !selectedPlain) return [];
		const groups: { name: string; leaves: LeafRow[] }[] = [];
		for (const leaf of layerLeavesWithMaterial(selectedPlain, selectedEffect?.spec.params)) {
			const name = leaf.path.slice(0, leaf.path.indexOf('.'));
			let group = groups.find((g) => g.name === name);
			if (!group) groups.push((group = { name, leaves: [] }));
			group.leaves.push({ ...leaf, sub: leaf.path.slice(name.length + 1) });
		}
		return groups;
	});

	const DRIVE_ENDS = ['from', 'to'] as const;

	const fmtValue = (v: EffectParamValue): string =>
		typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);

	function num(e: Event): number {
		return Number((e.currentTarget as HTMLInputElement).value);
	}

	// A blank input must CLEAR an optional number (e.g. trigger duration → `emitterLifetime`
	// governs), not coerce to 0 the way `Number('')` would. NaN signals "cleared" to the mutator.
	function numOrBlank(e: Event): number {
		const raw = (e.currentTarget as HTMLInputElement).value.trim();
		return raw === '' ? Number.NaN : Number(raw);
	}

	/** A points-table cell: a blank entry writes nothing (not `Number('')` = 0) and is put back. */
	function editPathCell(
		e: Event,
		index: number,
		field: 'x' | 'y' | 'inX' | 'inY' | 'outX' | 'outY',
		shown: number,
	): void {
		const v = numOrBlank(e);
		if (!Number.isFinite(v)) (e.currentTarget as HTMLInputElement).value = String(shown);
		else if (config) patchConfig(setPathPointField(config, index, field, v));
	}
</script>

<!--
	⚡ on a row: opens the Expose menu (New parameter… / Drive with …). The exposure is worked out at
	click time by running the row's own setter on a scratch copy. On a driven row it shows the
	parameter instead.
-->
{#snippet exposeButton(
	label: string,
	kind: EffectParamKind,
	value: EffectParamValue,
	low: EffectParamValue,
	high: EffectParamValue,
	run: (v: EffectParamValue) => void,
	driven: RowDriveState | undefined,
	named: boolean,
)}
	<button
		class="expose"
		class:on={!!driven}
		title={driven
			? `Driven by "${driven.param.id}" — show it`
			: 'Expose — make this a parameter, or drive it with one'}
		onclick={(e) =>
			driven
				? showParam(driven.param.id)
				: openExpose(e, exposureOf(label, kind, value, low, high, run))}
		>⚡{#if named && driven}&nbsp;{driven.param.id}{/if}</button
	>
{/snippet}

<!-- The line under a driven row: the parameter (a link to it) and whether the row is editable. -->
{#snippet drivenBy(driven: RowDriveState | undefined)}
	{#if driven}
		<div class="drivenby">
			⚡ <button class="link" onclick={() => showParam(driven.param.id)}>{driven.param.id}</button>
			{driven.editable ? '— editing this row sets its default' : '— mapped, read-only here'}
		</div>
	{/if}
{/snippet}

<!--
	A reusable "slider + number box" row. The range slider drives `onLive` on EVERY drag tick
	(`oninput`) so the preview re-tunes in realtime (the rebuild path is generation-guarded /
	coalesced in FxStage, so dragging is safe). A paired numeric box shows the live value AND lets
	you type an exact one (`onchange`, on commit). Both call the SAME mutator, so they stay in sync.
	Under a parameter's as-is drive the row edits that parameter's default; under a mapped one it is
	read-only.
-->
{#snippet slider(
	label: string,
	value: number,
	min: number,
	max: number,
	step: number,
	apply: (v: number) => void,
	id: string = '',
)}
	{@const run = (v: EffectParamValue) => apply(Number(v))}
	{@const driven = rowDrive(
		id ? `${id}:${label}` : `n:${label}|${min}|${max}`,
		label,
		'number',
		value,
		min,
		max,
		run,
	)}
	<div class="row slider" class:driven={!!driven}>
		<span>{label}</span>
		<input
			type="range"
			{min}
			{max}
			{step}
			{value}
			disabled={!!driven && !driven.editable}
			oninput={(e) => editRow(driven, Number((e.currentTarget as HTMLInputElement).value), apply)}
		/>
		<input
			class="numbox"
			type="number"
			{min}
			{max}
			{step}
			{value}
			disabled={!!driven && !driven.editable}
			onchange={(e) => editRow(driven, Number((e.currentTarget as HTMLInputElement).value), apply)}
		/>
		{@render exposeButton(label, 'number', value, min, max, run, driven, false)}
	</div>
	{@render drivenBy(driven)}
{/snippet}

<!-- A colour row (the shared picker) with ⚡. -->
{#snippet colorRow(label: string, value: string, apply: (hex: string) => void, id: string = '')}
	{@const run = (v: EffectParamValue) => apply(String(v))}
	{@const driven = rowDrive(
		id ? `${id}:c:${label}` : `c:${label}`,
		label,
		'color',
		value,
		'#000000',
		'#ffffff',
		run,
	)}
	<div class="row" class:driven={!!driven}>
		<span>{label}</span>
		<span class="ctl">
			<ColorField
				{value}
				disabled={!!driven && !driven.editable}
				oninput={(hex) => editRow(driven, hex, apply)}
			/>
			{@render exposeButton(label, 'color', value, '#000000', '#ffffff', run, driven, false)}
		</span>
	</div>
	{@render drivenBy(driven)}
{/snippet}

<!-- A plain number box with ⚡; `low`..`high` is the range a parameter made from it spans. -->
{#snippet numberRow(
	label: string,
	value: number,
	low: number,
	high: number,
	apply: (v: number) => void,
)}
	{@const run = (v: EffectParamValue) => apply(Number(v))}
	{@const driven = rowDrive(`n:${label}|${low}|${high}`, label, 'number', value, low, high, run)}
	<div class="row" class:driven={!!driven}>
		<span>{label}</span>
		<span class="ctl">
			<input
				type="number"
				step="1"
				{value}
				disabled={!!driven && !driven.editable}
				onchange={(e) => editRow(driven, num(e), apply)}
			/>
			{@render exposeButton(label, 'number', value, low, high, run, driven, false)}
		</span>
	</div>
	{@render drivenBy(driven)}
{/snippet}

<!-- A points-table cell: one coordinate of a path anchor, or of a Bézier handle. -->
{#snippet pathNum(index: number, field: 'x' | 'y', value: number)}
	{@const shown = Math.round(value * 100) / 100}
	<td>
		<input
			type="number"
			step="1"
			value={shown}
			onchange={(e) => editPathCell(e, index, field, shown)}
		/>
	</td>
{/snippet}

{#snippet pathHandle(index: number, field: 'inX' | 'inY' | 'outX' | 'outY', value: number)}
	{@const shown = Math.round(value * 100) / 100}
	<input
		type="number"
		step="1"
		title={field}
		value={shown}
		onchange={(e) => editPathCell(e, index, field, shown)}
	/>
{/snippet}

<!-- An on/off switch that writes a value (not one that adds or removes a behaviour), with ⚡. -->
{#snippet toggle(
	label: string,
	text: string,
	checked: boolean,
	apply: (on: boolean) => void,
	wide: boolean,
	id: string = '',
)}
	{@const run = (v: EffectParamValue) => apply(v === true)}
	{@const driven = rowDrive(
		id ? `${id}:${label}` : `b:${label}`,
		label,
		'bool',
		checked,
		false,
		true,
		run,
	)}
	<span class="togglewrap" class:wide>
		<label class={wide ? 'row check' : 'toggle'}>
			<input
				type="checkbox"
				{checked}
				disabled={!!driven && !driven.editable}
				onchange={(e) => editRow(driven, (e.currentTarget as HTMLInputElement).checked, apply)}
			/>
			<span>{text}</span>
		</label>
		{@render exposeButton(label, 'bool', checked, false, true, run, driven, !wide)}
	</span>
	{#if wide}{@render drivenBy(driven)}{/if}
{/snippet}

<!--
	One varying CURVE (alpha / scale / speed) as a whole inspector section.

	Two toggles, always visible so nothing silently disappears: **On** adds or removes the
	behavior itself (a config that never carried an alpha curve can now grow one), and **Min /
	Max** turns each end into a per-particle RANGE.

	The four bounds are INDEPENDENT: each end of the curve carries its own floor, so moving one
	never drags another. `range.varied` is keyed off the behavior TYPE, never off the numbers —
	deriving it from "some floor < 1" made the toggle switch itself off (taking all four sliders
	with it) the moment a min was dragged up to its max.
-->
{#snippet curveSection(
	title: string,
	cfg: EmitterConfigV3,
	prop: CurveProp,
	range: CurveRange | undefined,
	lo: number,
	hi: number,
	step: number,
	offHint: string,
)}
	<section>
		<div class="grouphead">
			<h3>{title}</h3>
			<label class="toggle">
				<input
					type="checkbox"
					checked={!!range}
					onchange={(e) =>
						patchConfig(setCurveEnabled(cfg, prop, (e.currentTarget as HTMLInputElement).checked))}
				/>
				<span>On</span>
			</label>
		</div>
		{#if range}
			<label class="toggle wide">
				<input
					type="checkbox"
					checked={range.varied}
					onchange={(e) =>
						patchConfig(setCurveVaried(cfg, prop, (e.currentTarget as HTMLInputElement).checked))}
				/>
				<span>Min / Max (vary per particle)</span>
			</label>
			{#if range.varied}
				<!-- All four thumbs share ONE axis (`lo`..`hi`). Capping a `min` slider at its own `max`
				     instead made the min's TRACK rescale as the max was dragged, so the min thumb slid
				     across while its value never changed — it read as "the min moves when I move the max".
				     Overshoot is handled where it belongs, by clamping in `setCurveBound`. -->
				{@render slider('Start min', range.startMin, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'start', 'min', v)),
				)}
				{@render slider('Start max', range.startMax, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'start', 'max', v)),
				)}
				{@render slider('End min', range.endMin, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'end', 'min', v)),
				)}
				{@render slider('End max', range.endMax, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'end', 'max', v)),
				)}
				<InfoTip label="Min / Max ranges" alignEnd>
					Each particle spawns somewhere in the Start range and ends somewhere in the End range —
					the four bounds are independent.
				</InfoTip>
			{:else}
				{@render slider('Start', range.startMax, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'start', 'max', v)),
				)}
				{@render slider('End', range.endMax, lo, hi, step, (v) =>
					patchConfig(setCurveBound(cfg, prop, 'end', 'max', v)),
				)}
			{/if}
		{:else}
			<p class="hint">{offHint}</p>
		{/if}
	</section>
{/snippet}

<svelte:head><title>Invisible FX</title></svelte:head>

<div class="page">
	<ToolTopBar
		current="fx"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	/>

	<div class="subbar">
		<strong>Invisible FX</strong>
		<input
			class="name"
			title="Effect name"
			placeholder="Effect name"
			value={doc.name}
			onchange={(e) => setDoc({ ...doc, name: (e.currentTarget as HTMLInputElement).value })}
		/>
		{#if effectLoad}
			<span
				class="eload {effectLoad.level}"
				title="The effect's material load: its material layers' loads summed (graph cost × the pixels their particles cover), against the {shortCount(
					FX_MATERIAL_EFFECT_LOAD_BUDGET,
				)} a phone affords. {effectLoad.measured
					? 'Measured on the preview.'
					: 'Estimated until every material layer has drawn.'}"
				>◆ {effectLoad.measured ? '' : '≈ '}{shortCount(effectLoad.load)} / {shortCount(
					FX_MATERIAL_EFFECT_LOAD_BUDGET,
				)}</span
			>
		{/if}
		<button class="primary" onclick={() => saveEffect()} disabled={busy || lease.readOnly}>
			{saveState.busy ? 'Saving…' : '⤓ Save'}
		</button>
		<button
			title="Save a copy under a new name"
			onclick={saveEffectAs}
			disabled={busy || lease.readOnly}>⧉ Save As…</button
		>
		<button onclick={() => void newEffect()}>+ New</button>
		<select
			class="open"
			title="Open a saved effect"
			value={pickerId}
			onchange={(e) => {
				// The open can now be DECLINED (unsaved changes) or fail, and the page no longer
				// navigates away — so snap the select back to whatever is actually open rather
				// than leaving it displaying an effect that was never loaded. A successful open
				// sets `pickerId` to that same id, making the restore a no-op.
				const el = e.currentTarget as HTMLSelectElement;
				void openEffect(el.value).finally(() => {
					el.value = pickerId;
				});
			}}
		>
			<option value="">Open effect…</option>
			{#each effects as eff (eff.id)}
				<option value={eff.id}>{eff.name}</option>
			{/each}
		</select>
		<IconButton
			icon="history"
			label="Version history"
			disabled={busy || !historyUrl}
			onclick={openHistory}
		/>
		<IconButton
			icon="undelete"
			label="Deleted effects"
			disabled={busy || !data.projectKey}
			onclick={() => (deletedOpen = true)}
		/>
		<button
			class="danger"
			title="Delete the open effect"
			disabled={busy || !pickerId || lease.readOnly}
			onclick={deleteOpenEffect}>🗑 Delete</button
		>
		<button onclick={() => (playing = !playing)}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
		<button
			title="Play the whole effect again from its start, every layer together"
			onclick={() => stage?.replay()}>⟲ Replay</button
		>
		<button onclick={() => stage?.resetView()}>Reset view</button>
		<span class="spacer"></span>
		<!-- Another author (or your own other tab) holds this effect's lease → read-only here.
		     The doc saveState refuses to save (its blockWhen); Take over is always offered. -->
		<PresenceBanner {lease} />
		{#if saveError}
			<span class="err">{saveError}</span>
		{:else if savedNote}
			<span class="ok">{savedNote}</span>
		{/if}
		<span class="count">{doc.layers.length} layer{doc.layers.length === 1 ? '' : 's'}</span>
	</div>

	<div class="body">
		<aside class="layers">
			<div class="head">
				<h3>Layers</h3>
				<button class="add" onclick={addLayer}>+ Add</button>
			</div>
			<ul>
				{#each doc.layers as layer, i (layer.key)}
					<li class:active={layer.key === selectedKey}>
						<button class="pick" onclick={() => (selectedKey = layer.key)}>
							{layer.key}
							<span class="meta"
								>{layer.art.frames.length} frame{layer.art.frames.length === 1 ? '' : 's'}</span
							>
							{#if materialIssues.has(layer.key)}
								<span
									class="mbadge off"
									title="Its material is not a compiled effect: it draws plain">◆ plain</span
								>
							{:else if layerLoads[layer.key]}
								{@const l = layerLoads[layer.key]}
								<span
									class="mbadge {l.level}"
									title="Material load {l.measured ? '(measured)' : '(estimate)'}: {shortCount(
										l.load,
									)} of {shortCount(l.budget)}">◆ {l.measured ? '' : '≈'}{loadPercent(l)}%</span
								>
							{/if}
						</button>
						<!-- List order IS draw order: the last layer renders in front. -->
						<button
							class="ico"
							title="Move behind (earlier in the stack)"
							disabled={i === 0}
							onclick={() => reorderLayer(layer.key, -1)}>▲</button
						>
						<button
							class="ico"
							title="Move in front (later in the stack)"
							disabled={i === doc.layers.length - 1}
							onclick={() => reorderLayer(layer.key, 1)}>▼</button
						>
						<button class="ico" title="Duplicate layer" onclick={() => duplicateSelected(layer.key)}
							>⧉</button
						>
						<button
							class="ico del"
							title="Remove layer"
							disabled={doc.layers.length === 1}
							onclick={() => removeLayer(layer.key)}>✕</button
						>
					</li>
				{/each}
			</ul>
			<div class="clip">
				<button
					title="Copy the selected layer — paste it into this or any other effect"
					disabled={!selected}
					onclick={() => selected && copyLayer(selected.key)}>⧉ Copy</button
				>
				<button
					title={clipboardName ? `Paste "${clipboardName}"` : 'Nothing copied yet'}
					disabled={!clipboardName}
					onclick={pasteLayer}>📋 Paste</button
				>
			</div>

			<div class="params">
				<h3>Exposed parameters</h3>
				{#each params as param (param.id)}
					<div class="param" class:focus={focusParam === param.id} id={`fx-param-${param.id}`}>
						<div class="phead">
							<input
								class="pid"
								title="Its name — the id a binding or Flow sets"
								value={param.id}
								onchange={(e) =>
									renameParamTo(param.id, (e.currentTarget as HTMLInputElement).value)}
							/>
							<select
								title={param.drives.length
									? 'Remove its drives to change the kind'
									: 'What kind of value it holds'}
								value={param.kind}
								disabled={param.drives.length > 0}
								onchange={(e) =>
									setDoc(
										setParamKind(
											doc,
											param.id,
											(e.currentTarget as HTMLSelectElement).value as EffectParamKind,
										),
									)}
							>
								<option value="number">Number</option>
								<option value="color">Colour</option>
								<option value="bool">On / off</option>
							</select>
							<button class="ico del" title="Remove parameter" onclick={() => deleteParam(param.id)}
								>✕</button
							>
						</div>
						{#if param.kind === 'number'}
							<div class="pgrid">
								<label
									><span>Min</span><input
										type="number"
										step="any"
										value={param.min ?? 0}
										onchange={(e) => setDoc(setParamRange(doc, param.id, num(e), param.max ?? 1))}
									/></label
								>
								<label
									><span>Max</span><input
										type="number"
										step="any"
										value={param.max ?? 1}
										onchange={(e) => setDoc(setParamRange(doc, param.id, param.min ?? 0, num(e)))}
									/></label
								>
								<label
									><span>Default</span><input
										type="number"
										step="any"
										value={param.default}
										onchange={(e) => setDoc(setParamDefault(doc, param.id, num(e)))}
									/></label
								>
							</div>
						{:else if param.kind === 'color'}
							<div class="row">
								<span>Default</span>
								<ColorField
									value={String(param.default)}
									onchange={(hex) => setDoc(setParamDefault(doc, param.id, hex))}
								/>
							</div>
						{:else}
							<label class="row check">
								<input
									type="checkbox"
									checked={param.default === true}
									onchange={(e) =>
										setDoc(
											setParamDefault(doc, param.id, (e.currentTarget as HTMLInputElement).checked),
										)}
								/>
								<span>On by default</span>
							</label>
						{/if}
						<input
							class="pnote"
							placeholder="Note (optional)"
							value={param.note ?? ''}
							onchange={(e) =>
								setDoc(setParamNote(doc, param.id, (e.currentTarget as HTMLInputElement).value))}
						/>
						<div class="drives">
							{#each param.drives as drive (drive.id)}
								{@const issue = issues.get(`${param.id}/${drive.id}`)}
								<div
									class="drive"
									class:bad={issue?.code === 'unresolved'}
									class:shared={issue?.code === 'param-target-duplicate'}
								>
									<div class="dhead">
										<span class="dpath" title={drive.path}
											><b>{drive.layer ?? 'effect'}</b> · {drive.path}</span
										>
										<button
											class="ico del"
											title="Remove this drive"
											onclick={() => setDoc(removeDrive(doc, param.id, drive.id))}>✕</button
										>
									</div>
									{#if drive.from !== undefined && drive.to !== undefined}
										<div class="ends">
											{#each DRIVE_ENDS as end (end)}
												{#if typeof drive[end] === 'string'}
													<ColorField
														value={String(drive[end])}
														onchange={(hex) =>
															setDoc(setDriveEnd(doc, param.id, drive.id, end, hex))}
													/>
												{:else}
													<input
														type="number"
														step="any"
														title={end === 'from'
															? `The value at ${param.kind === 'bool' ? 'off' : 'the minimum'}`
															: `The value at ${param.kind === 'bool' ? 'on' : 'the maximum'}`}
														value={drive[end]}
														onchange={(e) =>
															setDoc(setDriveEnd(doc, param.id, drive.id, end, num(e)))}
													/>
												{/if}
												{#if end === 'from'}<span class="arrow">→</span>{/if}
											{/each}
										</div>
									{:else}
										<span class="asis">written as is</span>
									{/if}
									{#if issue}<p class="warn" class:soft={issue.code !== 'unresolved'}>
											⚠ {issue.message}{issue.code === 'unresolved'
												? ' It does nothing until fixed.'
												: ''}
										</p>{/if}
								</div>
							{:else}
								<p class="hint">Drives nothing yet — ⚡ a row and pick "Drive with".</p>
							{/each}
						</div>
						<div class="preview" title="Preview only — not saved. Moves the effect live.">
							<span>Preview</span>
							{#if param.kind === 'number'}
								{@const lo = param.min ?? 0}
								{@const hi = param.max ?? 1}
								<input
									type="range"
									min={lo}
									max={hi}
									step={(hi - lo) / 200 || 0.01}
									value={Number(previewOf(param))}
									oninput={(e) =>
										(preview[param.id] = Number((e.currentTarget as HTMLInputElement).value))}
								/>
								<span class="pv">{fmtValue(previewOf(param))}</span>
							{:else if param.kind === 'color'}
								<ColorField
									value={String(previewOf(param))}
									oninput={(hex) => (preview[param.id] = hex)}
								/>
							{:else}
								<input
									type="checkbox"
									checked={previewOf(param) === true}
									onchange={(e) =>
										(preview[param.id] = (e.currentTarget as HTMLInputElement).checked)}
								/>
							{/if}
							<button
								class="ico"
								title="Back to the default"
								disabled={!(param.id in preview)}
								onclick={() => {
									const next = { ...preview };
									delete next[param.id];
									preview = next;
								}}>↺</button
							>
						</div>
					</div>
				{:else}
					<p class="hint">
						None yet. ⚡ on any inspector row — or in All parameters — makes it a parameter the
						game, a binding or Flow can set.
					</p>
				{/each}
			</div>
		</aside>

		<div class="canvas">
			<div class="stagebar">
				<span class="lbl">Backdrop</span>
				<select
					title="Load a project rig as a backdrop (Tier B — pin layers to its bones)"
					value={rigKey}
					onchange={(e) => selectSkeleton((e.currentTarget as HTMLSelectElement).value)}
				>
					<option value="">— none —</option>
					{#each skeletons as s (s.dir_b64 + '/' + s.skeleton_file)}
						<option value={`${s.dir_b64}/${s.skeleton_file}`}>
							{s.folder ? `${s.folder}/` : ''}{s.name}
						</option>
					{/each}
				</select>
				{#if rigEntry}
					<select
						title="Animation clip"
						value={rigAnimation}
						onchange={(e) => (rigAnimation = (e.currentTarget as HTMLSelectElement).value)}
					>
						{#each rigMeta.animations as a (a)}
							<option value={a}>{a}</option>
						{/each}
					</select>
					{#if rigMeta.skins.length > 1}
						<select
							title="Skin"
							value={rigSkin}
							onchange={(e) => (rigSkin = (e.currentTarget as HTMLSelectElement).value)}
						>
							<option value="">— default skin —</option>
							{#each rigMeta.skins as s (s)}
								<option value={s}>{s}</option>
							{/each}
						</select>
					{/if}
				{/if}
			</div>
			<div class="stagewrap">
				<FxStage
					bind:this={stage}
					layers={doc.layers}
					{playing}
					loopBursts
					{resolveArt}
					{resolveSkeleton}
					{rigEntry}
					{rigAnimation}
					{rigSkin}
					{onRigMeta}
					params={doc.params}
					paramValues={previewValues}
					onMaterialStats={(stats) => (materialStats = stats)}
					onCost={(cost) => (stageCost = cost)}
					pathLayer={path ? selectedKey : null}
					onPathPoints={(points) => config && patchConfig(setPathPoints(config, points))}
				/>
			</div>
			<FxCostPanel
				layers={doc.layers}
				cost={stageCost}
				regions={artRegions}
				{selectedKey}
				onselect={(key) => (selectedKey = key)}
			/>
			<FxBakePanel
				{doc}
				onchange={(bake) => setDoc({ ...doc, bake })}
				savedId={doc.id && doc.id !== UNTITLED_EFFECT_ID ? doc.id : ''}
				projectKey={data.projectKey}
				{resolveArt}
				cost={stageCost}
			/>
		</div>

		<aside class="inspector">
			{#if selected && config}
				<section>
					<h3>Layer</h3>
					<label class="row">
						<span>Name</span>
						<input
							value={selected.key}
							onchange={(e) =>
								renameLayer(selected.key, (e.currentTarget as HTMLInputElement).value)}
						/>
					</label>
					<label class="row">
						<span>Preset</span>
						<select
							title="Drop in a ready-made effect, then tune it. Replaces this layer's emitter (art is kept)."
							value={presetId}
							onchange={(e) => applySelectedPreset((e.currentTarget as HTMLSelectElement).value)}
						>
							<option value="">Apply preset…</option>
							{#each FX_PRESETS as p (p.key)}
								<option value={p.key}>{p.label}</option>
							{/each}
						</select>
					</label>
				</section>

				<section>
					<h3>Particle</h3>
					<label class="row">
						<span>Kind</span>
						<select
							value={selected.particleKind}
							onchange={(e) =>
								updateSelected((l) =>
									setParticleKind(
										l,
										(e.currentTarget as HTMLSelectElement).value as 'sprite' | 'spine',
									),
								)}
						>
							<option value="sprite">Sprite (atlas art)</option>
							<option value="spine" disabled={skeletons.length === 0}>Rig clip</option>
						</select>
					</label>
					{#if selected.particleKind === 'spine'}
						{#if skeletons.length === 0}
							<p class="hint">
								This project has no rig bundles yet — make one in the Rig Viewer / Rigger to use
								rig-clip particles.
							</p>
						{:else}
							<label class="row">
								<span>Skeleton</span>
								<select
									value={selected.spineParticle?.skeletonKey ?? ''}
									onchange={(e) =>
										updateSelected((l) =>
											setRigParticleSkeleton(l, (e.currentTarget as HTMLSelectElement).value),
										)}
								>
									<option value="">— pick a skeleton —</option>
									{#each rigParticleSkeletons as s (s.folder)}
										<option value={s.folder}>{s.folder}/{s.name}</option>
									{/each}
								</select>
							</label>
							{#if selected.spineParticle?.skeletonKey}
								<label class="row">
									<span>Animation</span>
									{#if rigParticleAnimations.length > 0}
										<select
											value={selected.spineParticle?.animation ?? ''}
											onchange={(e) =>
												updateSelected((l) =>
													setRigParticleAnimation(l, (e.currentTarget as HTMLSelectElement).value),
												)}
										>
											<option value="">— pick a clip —</option>
											{#each rigParticleAnimations as a (a)}
												<option value={a}>{a}</option>
											{/each}
										</select>
									{:else}
										<input
											placeholder="clip name"
											title="Loading the skeleton's clips… or type the clip name"
											value={selected.spineParticle?.animation ?? ''}
											onchange={(e) =>
												updateSelected((l) =>
													setRigParticleAnimation(l, (e.currentTarget as HTMLInputElement).value),
												)}
										/>
									{/if}
								</label>
								<label class="row check">
									<input
										type="checkbox"
										checked={selected.spineParticle?.loop ?? false}
										onchange={(e) =>
											updateSelected((l) =>
												setRigParticleLoop(l, (e.currentTarget as HTMLInputElement).checked),
											)}
									/>
									<span>Loop each particle's clip</span>
								</label>
							{/if}
							<InfoTip label="Rig particles" alignEnd>
								Each particle is a pooled rig instance playing a clip. Keep <code
									>Max particles</code
								>
								low — a rig particle is far heavier than a sprite (tens, not hundreds).
							</InfoTip>
						{/if}
					{/if}
				</section>

				{#if selected.particleKind === 'sprite'}
					<section>
						<h3>Art</h3>
						<label class="row">
							<span>Atlas</span>
							<select
								value={selected.art.assetKey}
								onchange={(e) => selectAtlas((e.currentTarget as HTMLSelectElement).value)}
							>
								<option value="">— pick an atlas —</option>
								{#each atlasOptions as a (a.manifestKey)}
									<option value={a.manifestKey}>{a.label}</option>
								{/each}
							</select>
						</label>
						{#if atlasOptions.length === 0}
							<p class="hint">
								This project has no usable atlases yet (make one in Atlas/Sheet Maker).
							</p>
						{/if}
						{#if selected.art.frames.length === 0}
							<p class="hint">
								No art bound yet — the preview shows placeholder dots so you can tune the emitter.
								Pick an atlas, then tick a region for the real particle.
							</p>
						{/if}
						{#if selected.art.assetKey}
							<div class="frames">
								{#if pickerRegions.length === 0}
									<p class="hint">No regions in this atlas.</p>
								{:else}
									{#each pickerRegions as name (name)}
										<label class="frame">
											<input
												type="checkbox"
												checked={selected.art.frames.includes(name)}
												onchange={() => toggleFrame(name)}
											/>
											{name}
										</label>
									{/each}
								{/if}
							</div>
							{#if selected.art.frames.length > 1}
								<label class="row check">
									<input
										type="checkbox"
										checked={selected.art.animated ?? false}
										onchange={(e) =>
											updateSelected((l) => ({
												...l,
												art: { ...l.art, animated: (e.currentTarget as HTMLInputElement).checked },
											}))}
									/>
									<span>Flipbook (animate frames per particle)</span>
								</label>
								{#if (selected.art.animated ?? false) && flipbook}
									<label class="row check">
										<input
											type="checkbox"
											checked={flipbook.fps === null}
											onchange={(e) =>
												updateSelected((l) =>
													setFlipbookFps(
														l,
														(e.currentTarget as HTMLInputElement).checked ? null : 24,
													),
												)}
										/>
										<span>Match particle lifetime</span>
									</label>
									{#if flipbook.fps !== null}
										{@render slider('Speed (fps)', flipbook.fps, 1, 60, 1, (v) =>
											updateSelected((l) => setFlipbookFps(l, v)),
										)}
										<label class="row check">
											<input
												type="checkbox"
												checked={flipbook.loop}
												onchange={(e) =>
													updateSelected((l) =>
														setFlipbookLoop(l, (e.currentTarget as HTMLInputElement).checked),
													)}
											/>
											<span>Loop while the particle lives</span>
										</label>
									{/if}
									<InfoTip label="Flipbook timing" alignEnd>
										Match lifetime stretches the {selected.art.frames.length} frames across each particle's
										life (they play through exactly once). Give it a real fps instead to pin the animation
										speed — then Loop decides whether it repeats or holds on the last frame.
									</InfoTip>
								{/if}
								{#if !(selected.art.animated ?? false)}
									<div class="mix">
										<span class="mixhead">Mix — per-image share</span>
										{#each selected.art.frames as fname, i (fname)}
											<div class="row slider">
												<span class="mixname" title={fname}>{fname}</span>
												<input
													type="range"
													min="0"
													max="100"
													step="1"
													value={mixWeights[i] ?? 0}
													oninput={(e) =>
														updateSelected((l) =>
															setFrameWeight(
																l,
																fname,
																Number((e.currentTarget as HTMLInputElement).value),
															),
														)}
												/>
												<span class="pct">{Math.round(mixPercents[i] ?? 0)}%</span>
											</div>
										{/each}
										<InfoTip label="Image mix" alignEnd>
											Each particle gets ONE image, chosen by these shares (drag to weight). Turn on
											Flipbook instead to animate all frames on every particle.
										</InfoTip>
									</div>
								{/if}
							{/if}
						{/if}
					</section>

					<section>
						<h3>Material</h3>
						<label class="row">
							<span>Material</span>
							<select
								title="Draw this layer's particles through a Shader Graph effect"
								value={selected.material?.kind ?? ''}
								onchange={(e) =>
									updateSelected((l) =>
										setLayerMaterial(l, (e.currentTarget as HTMLSelectElement).value),
									)}
							>
								<option value="">None (plain sprites)</option>
								{#if materialGroups.length > 1}
									{#each materialGroups as group (group.label)}
										<optgroup label={group.label}>
											{#each group.options as option (option.kind)}
												<option value={option.kind}>{option.label}</option>
											{/each}
										</optgroup>
									{/each}
								{:else}
									{#each materialOptions as option (option.kind)}
										<option value={option.kind}>{option.label}</option>
									{/each}
								{/if}
								{#if selected.material && !materialOptions.some((o) => o.kind === selected.material?.kind)}
									<option value={selected.material.kind}
										>{selected.material.kind} (not compiled)</option
									>
								{/if}
							</select>
						</label>
						{#if shaderSet.state === 'loading'}
							<p class="hint">Reading the project's Shader Graph effects…</p>
						{:else if shaderSet.state === 'failed'}
							<p class="warn">Could not read the project's Shader Graph effects.</p>
						{:else if materialOptions.length === 0 && !selected.material}
							<p class="hint">
								This project has no compiled Shader Graph effects yet — make one in Shader Graph to
								use it as a material.
							</p>
						{/if}
						{#if selected.material}
							{@const material = selected.material}
							<label class="row">
								<span>Time</span>
								<select
									title="What the graph's Time input reads on each particle"
									value={material.time ?? 'life'}
									onchange={(e) =>
										updateSelected((l) =>
											setMaterialTime(
												l,
												(e.currentTarget as HTMLSelectElement).value as 'life' | 'loop',
											),
										)}
								>
									<option value="life">Over the particle's life</option>
									<option value="loop"
										>Loop at the effect's length{selectedEffect
											? ` (${selectedEffect.spec.durationMs / 1000} s)`
											: ''}</option
									>
								</select>
							</label>
							{@render slider(
								'Strength',
								material.intensity ?? 1,
								0,
								FX_MATERIAL_INTENSITY_MAX,
								0.05,
								(v) => updateSelected((l) => setMaterialIntensity(l, v)),
								'material',
							)}
							{#if selectedEffect}
								{#each selectedEffect.spec.params as spec (spec.id)}
									{@const value = materialParamValue(selected, spec)}
									{#if spec.kind === 'number'}
										{@render slider(
											spec.label,
											Number(value),
											spec.min,
											spec.max,
											spec.step ?? (spec.max - spec.min) / 100,
											(v) => updateSelected((l) => setMaterialParam(l, spec.id, v)),
											`mp:${spec.id}`,
										)}
									{:else if spec.kind === 'color'}
										{@render colorRow(
											spec.label,
											String(value),
											(hex) => updateSelected((l) => setMaterialParam(l, spec.id, hex)),
											`mp:${spec.id}`,
										)}
									{:else if spec.kind === 'bool'}
										{@render toggle(
											spec.label,
											spec.label,
											value === true,
											(on) => updateSelected((l) => setMaterialParam(l, spec.id, on)),
											true,
											`mp:${spec.id}`,
										)}
									{:else}
										<label class="row" title="A choice cannot be driven by a parameter">
											<span>{spec.label}</span>
											<select
												value={String(value)}
												onchange={(e) =>
													updateSelected((l) =>
														setMaterialParam(
															l,
															spec.id,
															(e.currentTarget as HTMLSelectElement).value,
														),
													)}
											>
												{#each spec.options as option (option)}
													<option value={option}>{option}</option>
												{/each}
											</select>
										</label>
									{/if}
								{/each}
							{/if}
							{#if selectedCost}
								<p
									class="hint"
									class:costover={selectedCost.cost > PARTICLE_COST_BUDGET ||
										selectedCost.samples > PARTICLE_SAMPLE_BUDGET}
								>
									Graph: cost {selectedCost.cost} / {PARTICLE_COST_BUDGET} · reads {selectedCost.samples}
									/ {PARTICLE_SAMPLE_BUDGET} a pixel (a particle material's phone budget).
								</p>
							{/if}
							{#if selectedLoad}
								<div
									class="row loadrow"
									title="Graph cost × the pixels the particles cover, overdraw and padding included, in the layer's own pixels (the stage zoom does not move it)."
								>
									<span>Load</span>
									<span class="loadbar {selectedLoad.level}"
										><span style:width="{Math.min(100, loadPercent(selectedLoad))}%"></span></span
									>
									<span class="loadval"
										>{selectedLoad.measured ? '' : '≈ '}{shortCount(selectedLoad.load)} / {shortCount(
											selectedLoad.budget,
										)}</span
									>
								</div>
								<InfoTip label="Load reading" alignEnd>
									{selectedLoad.measured
										? 'The peak the preview has measured since this layer last changed.'
										: "An estimate until the preview draws it: the most particles alive × the largest frame at the largest scale, padded, × the graph's cost."}
								</InfoTip>
							{/if}
							{#each selectedNotes as note, i (i)}
								<p class="mnote m-{note.level}">{note.level === 'info' ? 'ⓘ' : '⚠'} {note.text}</p>
							{/each}
							{#if canOpenShaders}
								<a class="link" href="{resolve('/shaders')}?{shaderGraphQuery(material.kind)}"
									>Open in Shader Graph ↗</a
								>
							{/if}
						{/if}
					</section>

					{#if spriteXf}
						<section>
							<h3>Sprite</h3>
							{@render slider('Rotation (°)', spriteXf.rotation, -180, 180, 1, (v) =>
								patchConfig(setSpriteTransform(config, { rotation: v })),
							)}
							<div class="row">
								<span>Pivot</span>
								<div class="pivotgrid" role="group" aria-label="Sprite pivot">
									{#each PIVOT_POINTS as pt (pt.label)}
										<button
											class="pivot"
											class:on={spriteXf.anchorX === pt.x && spriteXf.anchorY === pt.y}
											title={pt.label}
											aria-label={pt.label}
											onclick={() =>
												patchConfig(setSpriteTransform(config, { anchorX: pt.x, anchorY: pt.y }))}
										></button>
									{/each}
								</div>
							</div>
							{@render slider('Pivot X', spriteXf.anchorX, 0, 1, 0.01, (v) =>
								patchConfig(setSpriteTransform(config, { anchorX: v })),
							)}
							{@render slider('Pivot Y', spriteXf.anchorY, 0, 1, 0.01, (v) =>
								patchConfig(setSpriteTransform(config, { anchorY: v })),
							)}
							<InfoTip label="Rotation & pivot" alignEnd>
								Rotation turns the art on the particle without changing where it flies, and adds to
								any spin or locked angle. The pivot is the point of the art that sits on the spawn
								position and that it turns around — centre by default; Top hangs the art below it.
							</InfoTip>
						</section>
					{/if}
				{/if}

				<section>
					<h3>Placement</h3>
					<label class="row">
						<span>Mode</span>
						<select
							value={selected.placement.space}
							onchange={(e) =>
								updateSelected((l) =>
									setPlacementSpace(
										l,
										(e.currentTarget as HTMLSelectElement).value as 'free' | 'bone',
									),
								)}
						>
							<option value="free">Free (scene)</option>
							<option value="bone" disabled={rigMeta.bones.length === 0}>Bone (rig)</option>
						</select>
					</label>
					{#if selected.placement.space === 'bone'}
						{#if rigMeta.bones.length === 0}
							<p class="hint">Load a backdrop skeleton to pin this layer to a bone.</p>
						{:else}
							<label class="row">
								<span>Bone</span>
								<select
									value={selected.placement.bone ?? ''}
									onchange={(e) =>
										updateSelected((l) =>
											setPlacementBone(l, (e.currentTarget as HTMLSelectElement).value),
										)}
								>
									<option value="">— pick a bone —</option>
									{#each rigMeta.bones as b (b)}
										<option value={b}>{b}</option>
									{/each}
								</select>
							</label>
						{/if}
					{/if}
					{@render numberRow('Offset X', selected.placement.offset?.x ?? 0, -500, 500, (v) =>
						updateSelected((l) => setPlacementOffset(l, 'x', v)),
					)}
					{@render numberRow('Offset Y', selected.placement.offset?.y ?? 0, -500, 500, (v) =>
						updateSelected((l) => setPlacementOffset(l, 'y', v)),
					)}
				</section>

				<section>
					<h3>Trigger</h3>
					<label class="row">
						<span>Mode</span>
						<select
							value={triggerMode(selected)}
							onchange={(e) =>
								updateSelected((l) =>
									setTriggerMode(
										l,
										(e.currentTarget as HTMLSelectElement).value as 'always' | 'event',
									),
								)}
						>
							<option value="always">Always (ambient)</option>
							<option value="event">On event</option>
						</select>
					</label>
					{#if triggerMode(selected) === 'event'}
						<label class="row">
							<span>Event</span>
							<!--
								A COMBOBOX (input + datalist): pick a known event from the project's exported
								vocabulary (the same names Flow's Broadcast node offers), OR type any custom cue
								name — e.g. a Flow v2 `fireCue` cue whose vocabulary isn't project-loaded here yet.
								The layer fires when a broadcast of this EXACT name hits the event bus, so the name
								must match what Flow emits. `setTriggerEvent` accepts any string (empty clears).
							-->
							<input
								list="fx-event-types"
								placeholder="event / cue name"
								title="The event name a Flow Broadcast / fireCue emits — pick a known one or type a custom cue (must match the name used in Flow)"
								value={selected.trigger?.eventType ?? ''}
								onchange={(e) =>
									updateSelected((l) =>
										setTriggerEvent(l, (e.currentTarget as HTMLInputElement).value),
									)}
							/>
						</label>
						{#if data.eventTypes.length > 0}
							<datalist id="fx-event-types">
								{#each data.eventTypes as t (t)}
									<option value={t}></option>
								{/each}
							</datalist>
						{/if}
						<InfoTip label="Event" alignEnd>
							Fires when a Flow <strong>Broadcast</strong> / <strong>fireCue</strong> (or any game event)
							of this exact name is emitted. Pick a known event, or type a custom cue name — it must match
							the name used in Flow.
						</InfoTip>
						<label class="row">
							<span>Stop event</span>
							<input
								list="fx-event-types"
								placeholder="(optional) stop cue"
								title="Optional SECOND cue that STOPS this layer — fire on Event, stop on this. Blank ⇒ stop by Duration / emitterLifetime instead."
								value={selected.trigger?.stopEventType ?? ''}
								onchange={(e) =>
									updateSelected((l) =>
										setTriggerStopEvent(l, (e.currentTarget as HTMLInputElement).value),
									)}
							/>
						</label>
						<InfoTip label="Stop event" alignEnd>
							Optional — fire on <strong>Event</strong>, keep emitting, then <strong>stop</strong>
							when a Flow Broadcast / fireCue of this name is emitted (for a continuous effect). Blank
							⇒ it stops by Duration / <code>emitterLifetime</code> instead.
						</InfoTip>
						<label class="row">
							<span>Scope</span>
							<input
								placeholder="(optional) e.g. red, grand, *"
								title="Fire only on events about this one part — a meter id, a jackpot tier, a reel; * for every part. Blank ⇒ the scope of the component the effect is placed in, else every event."
								value={selected.trigger?.scope ?? ''}
								onchange={(e) =>
									updateSelected((l) =>
										setTriggerScope(l, (e.currentTarget as HTMLInputElement).value),
									)}
							/>
						</label>
						<InfoTip label="Scope" alignEnd>
							Optional — fire only on events about one part: a pot's meter id (<code>red</code>), a
							jackpot tier (<code>grand</code>), a reel; <code>*</code> for every part. Blank ⇒ placed
							inside a scoped component (a Pot Meter, a jackpot tile) it skips the other parts of that
							kind; anywhere else, every event.
						</InfoTip>
						<label class="row">
							<span>Duration (ms)</span>
							<input
								type="number"
								step="50"
								min="0"
								placeholder="emitterLifetime"
								value={selected.trigger?.duration ?? ''}
								onchange={(e) => updateSelected((l) => setTriggerDuration(l, numOrBlank(e)))}
							/>
						</label>
						<InfoTip label="Duration" alignEnd>
							Blank ⇒ the config's <code>emitterLifetime</code> governs how long the burst emits.
						</InfoTip>
					{/if}
				</section>

				<section>
					<h3>Emitter</h3>
					{#if spawnSel !== 'burst'}
						{@render slider('Frequency (s)', config.frequency, 0.001, 0.5, 0.001, (v) =>
							patchConfig(setCoreParam(config, 'frequency', v)),
						)}
						{@render slider(
							'Particles per wave',
							config.particlesPerWave ?? 1,
							1,
							Math.max(50, config.particlesPerWave ?? 1),
							1,
							(v) => patchConfig(setCoreParam(config, 'particlesPerWave', v)),
						)}
					{/if}
					{@render slider('Max particles', config.maxParticles ?? 0, 1, 1000, 1, (v) =>
						patchConfig(setCoreParam(config, 'maxParticles', v)),
					)}
					{@render slider('Lifetime min (s)', config.lifetime.min, 0.05, 5, 0.05, (v) =>
						patchConfig(setCoreParam(config, 'lifetimeMin', v)),
					)}
					{@render slider('Lifetime max (s)', config.lifetime.max, 0.05, 5, 0.05, (v) =>
						patchConfig(setCoreParam(config, 'lifetimeMax', v)),
					)}
				</section>

				<section>
					<h3>Spawn</h3>
					<label class="row">
						<span>Kind</span>
						<select
							value={spawnSel}
							onchange={(e) =>
								patchConfig(
									setSpawnKind(config, (e.currentTarget as HTMLSelectElement).value as SpawnKind),
								)}
						>
							<option value="point">Point</option>
							<option value="circle">Circle</option>
							<option value="ring">Ring</option>
							<option value="rectangle">Rectangle</option>
							<option value="burst">Burst (ring)</option>
							<option value="path">Path</option>
						</select>
					</label>
					{#if spawnSel === 'path' && path}
						<label class="row">
							<span>Distribution</span>
							<select
								value={path.along.distribution}
								onchange={(e) =>
									patchConfig(
										setPath(config, (p) => {
											p.along.distribution = (e.currentTarget as HTMLSelectElement)
												.value as typeof p.along.distribution;
										}),
									)}
							>
								<option value="even">Even</option>
								<option value="random">Random</option>
								<option value="sweep">Sweep start → end</option>
							</select>
						</label>
						{@render slider(
							'Jitter (px)',
							path.along.jitter,
							0,
							Math.max(200, path.along.jitter),
							1,
							(v) =>
								patchConfig(
									setPath(config, (p) => {
										p.along.jitter = v;
									}),
								),
							'pathJitter',
						)}
						<label class="row">
							<span>Direction</span>
							<select
								value={path.along.direction}
								onchange={(e) =>
									patchConfig(
										setPath(config, (p) => {
											p.along.direction = (e.currentTarget as HTMLSelectElement)
												.value as typeof p.along.direction;
										}),
									)}
							>
								<option value="free">As set below</option>
								<option value="tangent">Along the path</option>
								<option value="normal">Out of the path</option>
							</select>
						</label>
						<InfoTip label="Path spawn" alignEnd>
							Particles are born on the path (drawn in the Path section and on the stage). Even
							spaces a wave equally along it, Random picks anywhere, Sweep walks from start to end
							over the Travel time. Jitter scatters them off the line. Along / Out of the path make
							the Direction below relative to the path where each one is born.
						</InfoTip>
					{:else if spawnSel === 'burst' && brst}
						<label class="row">
							<span>Pattern</span>
							<select
								value={brst.pattern}
								onchange={(e) =>
									patchConfig(
										setBurstPattern(
											config,
											(e.currentTarget as HTMLSelectElement).value as typeof brst.pattern,
										),
									)}
							>
								<option value="ring">Ring (even, 360°)</option>
								<option value="arc">Arc (even, over Arc°)</option>
								<option value="spacing">Fixed spacing</option>
								<option value="random">Random (within Arc°)</option>
							</select>
						</label>
						{#if brst.stock}
							<p class="hint">
								Classic burst — editing a burst field converts it; it looks the same.
							</p>
						{/if}
						{@render slider(
							'Particles per burst',
							brst.perBurst,
							1,
							Math.max(100, brst.perBurst),
							1,
							(v) => patchConfig(setBurstTiming(config, 'perBurst', v)),
							'burst',
						)}
						{@render slider(
							'Bursts (0 = ∞)',
							brst.bursts,
							0,
							Math.max(20, brst.bursts),
							1,
							(v) => patchConfig(setBurstTiming(config, 'bursts', v)),
							'burst',
						)}
						{@render slider(
							'Interval (s)',
							brst.interval,
							0.01,
							Math.max(3, brst.interval),
							0.01,
							(v) => patchConfig(setBurstTiming(config, 'interval', v)),
							'burst',
						)}
						{@render slider(
							'Start angle (°)',
							brst.start,
							0,
							360,
							1,
							(v) => patchConfig(setBurst(config, 'start', v)),
							'burst',
						)}
						{#if brst.pattern === 'arc' || brst.pattern === 'random'}
							{@render slider(
								'Arc (°)',
								brst.arc,
								0,
								360,
								1,
								(v) => patchConfig(setBurst(config, 'arc', v)),
								'burst',
							)}
						{/if}
						{#if brst.pattern === 'spacing'}
							{@render slider(
								'Spacing (°)',
								brst.spacing,
								0,
								180,
								1,
								(v) => patchConfig(setBurst(config, 'spacing', v)),
								'burst',
							)}
						{/if}
						{@render slider(
							'Jitter (±°)',
							brst.jitter,
							0,
							180,
							1,
							(v) => patchConfig(setBurst(config, 'jitter', v)),
							'burst',
						)}
						{@render slider(
							'Spin per burst (°)',
							brst.spin,
							-180,
							180,
							1,
							(v) => patchConfig(setBurst(config, 'spin', v)),
							'burst',
						)}
						{@render slider(
							'Radius (px)',
							brst.radius,
							0,
							Math.max(400, brst.radius),
							1,
							(v) => patchConfig(setBurst(config, 'radius', v)),
							'burst',
						)}
						{@render slider(
							'Inner radius (px)',
							brst.innerRadius,
							0,
							Math.max(400, brst.radius),
							1,
							(v) => patchConfig(setBurst(config, 'innerRadius', v)),
							'burst',
						)}
						{@render slider(
							'Squash X',
							brst.scaleX,
							0,
							2,
							0.01,
							(v) => patchConfig(setBurst(config, 'scaleX', v)),
							'burst',
						)}
						{@render slider(
							'Squash Y',
							brst.scaleY,
							0,
							2,
							0.01,
							(v) => patchConfig(setBurst(config, 'scaleY', v)),
							'burst',
						)}
						<InfoTip label="Burst" alignEnd>
							Each burst fires Particles per burst at once, Interval seconds apart, Bursts times (0
							= until stopped; a trigger Duration overrides it). Ring spreads them evenly round the
							circle, Arc evenly over Arc° from the Start angle, Fixed spacing one every Spacing° (0
							= random), Random anywhere in the arc. Jitter scatters each angle; Spin per burst
							turns each next burst (spirals). Particles start between Inner radius and Radius
							(equal = a thin ring); Squash X / Y make it an ellipse. Burst owns the launch
							direction, so the Direction controls below step aside.
						</InfoTip>
					{:else if shape?.kind === 'circle'}
						{@render slider('Radius', shape.radius, 0, 400, 1, (v) =>
							patchConfig(setSpawnRadius(config, v)),
						)}
					{:else if shape?.kind === 'ring'}
						{@render slider('Outer radius', shape.radius, 0, 400, 1, (v) =>
							patchConfig(setSpawnRing(config, v, shape.innerRadius)),
						)}
						{@render slider('Inner radius', shape.innerRadius, 0, 400, 1, (v) =>
							patchConfig(setSpawnRing(config, shape.radius, v)),
						)}
					{:else if shape?.kind === 'rectangle'}
						{@render slider('Width', shape.width, 0, 800, 1, (v) =>
							patchConfig(setSpawnRect(config, v, shape.height)),
						)}
						{@render slider('Height', shape.height, 0, 800, 1, (v) =>
							patchConfig(setSpawnRect(config, shape.width, v)),
						)}
					{:else if shape?.kind === 'point'}
						<InfoTip label="Point" alignEnd
							>Particles spawn from a single point at the emitter origin.</InfoTip
						>
					{:else}
						<p class="hint">This config has no spawn shape — pick one to add it.</p>
					{/if}
					{#if spawnSel !== 'path'}
						{@render toggle(
							'Move along a path',
							'Move the emitter along a path',
							path?.emit === 'travel',
							(on) => patchConfig(setPathTravel(config, on)),
							true,
						)}
					{/if}
				</section>

				{#if path}
					<section>
						<div class="grouphead">
							<h3>Path</h3>
							<InfoTip label="Path">
								The curve this layer's particles spawn along, travel along or follow, in px from the
								emitter origin. Drag its points (and Bézier handles) on the stage; double-click the
								curve to add a point, Alt-click a point to remove it, hold Shift to snap to 15°.
							</InfoTip>
						</div>
						<label class="row">
							<span>Curve</span>
							<select
								value={path.curve.kind}
								onchange={(e) =>
									patchConfig(
										setPath(config, (p) => {
											p.curve.kind = (e.currentTarget as HTMLSelectElement)
												.value as typeof p.curve.kind;
										}),
									)}
							>
								<option value="polyline">Line</option>
								<option value="catmullRom">Spline</option>
								<option value="bezier">Bézier</option>
							</select>
						</label>
						{@render toggle(
							'Closed',
							'Closed (the end joins the start)',
							path.curve.closed,
							(on) =>
								patchConfig(
									setPath(config, (p) => {
										p.curve.closed = on;
									}),
								),
							true,
						)}
						{#if path.curve.kind === 'catmullRom'}
							{@render slider('Tension', path.curve.tension, 0, 1, 0.05, (v) =>
								patchConfig(
									setPath(config, (p) => {
										p.curve.tension = v;
									}),
								),
							)}
						{/if}
						{#if pathTimed}
							{@render slider(
								'Travel time (s)',
								path.travel.duration,
								Math.min(0.05, path.travel.duration),
								Math.max(20, path.travel.duration),
								0.05,
								(v) =>
									patchConfig(
										setPath(config, (p) => {
											p.travel.duration = v;
										}),
									),
								'pathTravel',
							)}
							<label class="row">
								<span>Repeat</span>
								<select
									value={path.travel.repeat}
									onchange={(e) =>
										patchConfig(
											setPath(config, (p) => {
												p.travel.repeat = (e.currentTarget as HTMLSelectElement)
													.value as typeof p.travel.repeat;
											}),
										)}
								>
									<option value="loop">Loop</option>
									<option value="pingpong">Ping-pong</option>
									<option value="once">Once</option>
								</select>
							</label>
							<label class="row">
								<span>Easing</span>
								<select
									value={path.travel.ease}
									onchange={(e) =>
										patchConfig(
											setPath(config, (p) => {
												p.travel.ease = (e.currentTarget as HTMLSelectElement)
													.value as typeof p.travel.ease;
											}),
										)}
								>
									<option value="linear">Linear</option>
									<option value="in">Ease in</option>
									<option value="out">Ease out</option>
									<option value="inOut">Ease in-out</option>
								</select>
							</label>
						{/if}
						<table class="pathpoints">
							<thead>
								<tr>
									<th>#</th>
									<th>X</th>
									<th>Y</th>
									{#if path.curve.kind === 'bezier'}
										<th title="Incoming handle, relative to the point">In</th>
										<th title="Outgoing handle, relative to the point">Out</th>
									{/if}
									<th></th>
								</tr>
							</thead>
							<tbody>
								{#each path.curve.points as point, pi (pi)}
									<tr>
										<td>{pi + 1}</td>
										{@render pathNum(pi, 'x', point.x)}
										{@render pathNum(pi, 'y', point.y)}
										{#if path.curve.kind === 'bezier'}
											<td class="pair">
												{@render pathHandle(pi, 'inX', point.in?.x ?? 0)}
												{@render pathHandle(pi, 'inY', point.in?.y ?? 0)}
											</td>
											<td class="pair">
												{@render pathHandle(pi, 'outX', point.out?.x ?? 0)}
												{@render pathHandle(pi, 'outY', point.out?.y ?? 0)}
											</td>
										{/if}
										<td class="acts">
											<button
												class="ico"
												title={path.curve.points.length >= FX_PATH_MAX_POINTS
													? `A path holds at most ${FX_PATH_MAX_POINTS} points`
													: 'Add a point after this one'}
												disabled={path.curve.points.length >= FX_PATH_MAX_POINTS}
												onclick={() => patchConfig(insertPathPoint(config, pi))}>+</button
											>
											<button
												class="ico del"
												title="Remove this point"
												disabled={path.curve.points.length <= 2}
												onclick={() => patchConfig(removePathPoint(config, pi))}>✕</button
											>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</section>
				{/if}

				<section>
					<div class="grouphead">
						<h3>Direction &amp; rotation</h3>
						{#if spawnSel !== 'burst'}
							<label class="toggle">
								<input
									type="checkbox"
									checked={!!emission}
									onchange={(e) =>
										patchConfig(
											setEmissionEnabled(config, (e.currentTarget as HTMLInputElement).checked),
										)}
								/>
								<span>On</span>
							</label>
						{/if}
					</div>
					{#if spawnSel === 'burst'}
						<p class="hint">
							Burst owns the launch direction — set it with the Burst pattern above.
						</p>
					{:else if emission}
						{@render slider('Direction (°)', emission.center, 0, 360, 1, (v) =>
							patchConfig(setEmissionArc(config, v, emission.spread)),
						)}
						{@render slider('Spread (±°)', emission.spread, 0, 180, 1, (v) =>
							patchConfig(setEmissionArc(config, emission.center, v)),
						)}
						<InfoTip label="Direction" alignEnd>
							Launch direction: 0° = right, 90° = down, 180° = left, 270° = up. Spread 180° = all
							directions (each particle picks an angle in Direction ± Spread). A narrow upward arc +
							gravity makes a fountain.
						</InfoTip>
						{#if spin}
							{@render slider('Spin min (°/s)', spin.minSpeed, -720, 720, 5, (v) =>
								patchConfig(setParticleSpin(config, { ...spin, minSpeed: v })),
							)}
							{@render slider('Spin max (°/s)', spin.maxSpeed, -720, 720, 5, (v) =>
								patchConfig(setParticleSpin(config, { ...spin, maxSpeed: v })),
							)}
							{@render slider('Spin accel', spin.accel, -720, 720, 5, (v) =>
								patchConfig(setParticleSpin(config, { ...spin, accel: v })),
							)}
							<InfoTip label="Spin" alignEnd>
								Spin is how fast the particle turns as it flies — each one picks a rate between min
								and max, then accelerates by Spin accel. All zero = no spin.
							</InfoTip>
						{/if}
					{:else}
						<p class="hint">
							This layer has no launch direction, so particles fly straight right (0°). Turn it on
							to author a direction + spread.
						</p>
					{/if}
					<label class="row check">
						<input
							type="checkbox"
							checked={lockAngle !== undefined}
							onchange={(e) =>
								patchConfig(
									setRotationLock(config, (e.currentTarget as HTMLInputElement).checked ? 0 : null),
								)}
						/>
						<span>Lock the particle's angle</span>
					</label>
					{#if lockAngle !== undefined}
						{@render slider('Locked angle', lockAngle, 0, 360, 1, (v) =>
							patchConfig(setRotationLock(config, v)),
						)}
						<InfoTip label="Locked angle" alignEnd>
							Particles still TRAVEL along the direction above — they just don't turn to face it.
							What flat art (confetti, snowflakes, a flipbook) usually wants.
						</InfoTip>
					{/if}
				</section>

				{@render curveSection(
					'Alpha',
					config,
					'alpha',
					alphaRange,
					0,
					1,
					0.01,
					'This layer has no alpha curve — particles stay fully opaque. Turn it on to fade them.',
				)}

				{@render curveSection(
					'Scale',
					config,
					'scale',
					scaleRange,
					0,
					4,
					0.05,
					'This layer has no scale curve — particles render at their art size. Turn it on to grow or shrink them.',
				)}

				<section>
					<h3>Movement</h3>
					<label class="row">
						<span>Model</span>
						<select
							value={moveModel}
							onchange={(e) =>
								patchConfig(
									setMovementModel(
										config,
										(e.currentTarget as HTMLSelectElement).value as MovementModel,
									),
								)}
						>
							<option value="speed">Eased speed</option>
							<option value="gravity">Acceleration (launch + constant pull)</option>
							<option value="follow">Follow path</option>
						</select>
					</label>
					{#if moveModel === 'speed' && speedRange}
						<label class="toggle wide">
							<input
								type="checkbox"
								checked={speedRange.varied}
								onchange={(e) =>
									patchConfig(
										setCurveVaried(config, 'speed', (e.currentTarget as HTMLInputElement).checked),
									)}
							/>
							<span>Min / Max (vary per particle)</span>
						</label>
						{#if speedRange.varied}
							<!-- Each `min` tops out at its own `max` — see the `curveSection` snippet. -->
							{@render slider(
								'Speed start min',
								speedRange.startMin,
								0,
								speedRange.startMax,
								1,
								(v) => patchConfig(setCurveBound(config, 'speed', 'start', 'min', v)),
							)}
							{@render slider('Speed start max', speedRange.startMax, 0, 2000, 1, (v) =>
								patchConfig(setCurveBound(config, 'speed', 'start', 'max', v)),
							)}
							{@render slider('Speed end min', speedRange.endMin, 0, 2000, 1, (v) =>
								patchConfig(setCurveBound(config, 'speed', 'end', 'min', v)),
							)}
							{@render slider('Speed end max', speedRange.endMax, 0, 2000, 1, (v) =>
								patchConfig(setCurveBound(config, 'speed', 'end', 'max', v)),
							)}
						{:else}
							{@render slider('Speed start', speedRange.startMax, 0, 2000, 1, (v) =>
								patchConfig(setCurveBound(config, 'speed', 'start', 'max', v)),
							)}
							{@render slider('Speed end', speedRange.endMax, 0, 2000, 1, (v) =>
								patchConfig(setCurveBound(config, 'speed', 'end', 'max', v)),
							)}
						{/if}
						<InfoTip label="Speed curve" alignEnd>
							Speed along the launch direction, eased over the particle's life. With Min / Max on,
							each particle launches somewhere in the Start range and eases to somewhere in the End
							range — the four bounds are independent.
						</InfoTip>
					{:else if moveModel === 'gravity' && grav}
						{@render slider('Start speed min', grav.minStart, 0, 2000, 10, (v) =>
							patchConfig(setGravity(config, 'minStart', v)),
						)}
						{@render slider('Start speed max', grav.maxStart, 0, 2000, 10, (v) =>
							patchConfig(setGravity(config, 'maxStart', v)),
						)}
						{@render slider('Acceleration X', grav.accelX, -3000, 3000, 10, (v) =>
							patchConfig(setGravity(config, 'accelX', v)),
						)}
						{@render slider('Acceleration Y', grav.accelY, -3000, 3000, 10, (v) =>
							patchConfig(setGravity(config, 'accelY', v)),
						)}
						{@render slider('Max speed', grav.maxSpeed, 0, 4000, 10, (v) =>
							patchConfig(setGravity(config, 'maxSpeed', v)),
						)}
						{@render toggle(
							'Rotate to travel',
							'Rotate particle to its travel direction',
							grav.rotate,
							(on) => patchConfig(setGravity(config, 'rotate', on)),
							true,
						)}
						<InfoTip label="Gravity" alignEnd>
							Particles launch along the Emission direction at the start speed, then accelerate by
							this constant pull (positive Y pulls down). Up-direction + downward pull = a fountain.
							For a gravity you can angle and use in either model, add one under Forces.
						</InfoTip>
					{:else if moveModel === 'follow' && path}
						<label class="row">
							<span>Pace</span>
							<select
								value={path.follow.by}
								onchange={(e) =>
									patchConfig(
										setPath(config, (p) => {
											p.follow.by = (e.currentTarget as HTMLSelectElement)
												.value as typeof p.follow.by;
										}),
									)}
							>
								<option value="life">Reach the end at death</option>
								<option value="speed">Speed</option>
							</select>
						</label>
						{#if path.follow.by === 'speed'}
							{@render slider(
								'Speed (px/s)',
								path.follow.speed,
								0,
								Math.max(3000, path.follow.speed),
								5,
								(v) =>
									patchConfig(
										setPath(config, (p) => {
											p.follow.speed = v;
										}),
									),
								'pathSpeed',
							)}
							{@render slider('Slowest (× speed)', path.follow.speedMin, 0, 1, 0.05, (v) =>
								patchConfig(
									setPath(config, (p) => {
										p.follow.speedMin = v;
									}),
								),
							)}
							<label class="row">
								<span>At the end</span>
								<select
									value={path.follow.end}
									onchange={(e) =>
										patchConfig(
											setPath(config, (p) => {
												p.follow.end = (e.currentTarget as HTMLSelectElement)
													.value as typeof p.follow.end;
											}),
										)}
								>
									<option value="stop">Stop there</option>
									<option value="loop">Start again</option>
									<option value="die">Die</option>
								</select>
							</label>
						{/if}
						{@render toggle(
							'Orient to path',
							'Turn each particle to the path',
							path.follow.orient,
							(on) =>
								patchConfig(
									setPath(config, (p) => {
										p.follow.orient = on;
									}),
								),
							true,
						)}
						<InfoTip label="Follow path" alignEnd>
							Each particle flies along the path (edit it in the Path section) instead of a launch
							direction: from where it was born when that is on the path, else from the path's first
							point. Forces still push it off the line. Orient turns it to the path every frame (a
							Spin then only nudges it).
						</InfoTip>
					{/if}
				</section>

				<section>
					<h3>Forces</h3>
					{#each forces as force, fi (fi)}
						<div class="force" class:off={!force.enabled}>
							<div class="grouphead">
								<strong>{FORCE_LABELS[force.kind]}</strong>
								{@render toggle(
									`${FORCE_LABELS[force.kind]} on`,
									'On',
									force.enabled,
									(on) => patchConfig(setForceField(config, fi, 'enabled', on)),
									false,
									`f${fi}`,
								)}
								<button
									class="ico del"
									title="Remove force"
									onclick={() => patchConfig(removeForce(config, fi))}>✕</button
								>
							</div>
							{#if force.kind === 'gravity'}
								{@render slider(
									'Strength',
									force.strength,
									0,
									5000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'strength', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Angle (°)',
									force.angle,
									0,
									359,
									1,
									(v) => patchConfig(setForceField(config, fi, 'angle', v)),
									`f${fi}`,
								)}
							{:else if force.kind === 'wind'}
								{@render slider(
									'Strength',
									force.strength,
									0,
									5000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'strength', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Angle (°)',
									force.angle,
									0,
									359,
									1,
									(v) => patchConfig(setForceField(config, fi, 'angle', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Gust',
									force.gust,
									0,
									1,
									0.01,
									(v) => patchConfig(setForceField(config, fi, 'gust', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Gusts / s',
									force.gustFrequency,
									0,
									FX_FORCE_LIMITS.gustFrequency.max,
									0.1,
									(v) => patchConfig(setForceField(config, fi, 'gustFrequency', v)),
									`f${fi}`,
								)}
							{:else if force.kind === 'vortex'}
								{@render slider(
									'Centre X',
									force.x,
									-1000,
									1000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'x', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Centre Y',
									force.y,
									-1000,
									1000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'y', v)),
									`f${fi}`,
								)}
								<label class="row">
									<span>Direction</span>
									<select
										value={force.direction}
										onchange={(e) =>
											patchConfig(
												setForceField(
													config,
													fi,
													'direction',
													(e.currentTarget as HTMLSelectElement).value,
												),
											)}
									>
										<option value="cw">Clockwise</option>
										<option value="ccw">Counter-clockwise</option>
									</select>
								</label>
								{@render slider(
									'Swirl',
									force.swirl,
									0,
									10000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'swirl', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Radial',
									force.radial,
									-10000,
									10000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'radial', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Radius',
									force.radius,
									0,
									2000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'radius', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Falloff',
									force.falloff,
									0,
									FX_FORCE_LIMITS.falloff.max,
									0.1,
									(v) => patchConfig(setForceField(config, fi, 'falloff', v)),
									`f${fi}`,
								)}
								<InfoTip label="Swirl" alignEnd>
									Swirl spins particles around the centre. Radial above 0 flings them OUT
									(centrifugal); below 0 pulls them IN (centripetal) — balance the two for an orbit.
								</InfoTip>
							{:else if force.kind === 'attractor'}
								{@render slider(
									'Centre X',
									force.x,
									-1000,
									1000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'x', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Centre Y',
									force.y,
									-1000,
									1000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'y', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Strength',
									force.strength,
									-10000,
									10000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'strength', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Radius',
									force.radius,
									0,
									2000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'radius', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Falloff',
									force.falloff,
									0,
									FX_FORCE_LIMITS.falloff.max,
									0.1,
									(v) => patchConfig(setForceField(config, fi, 'falloff', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Absorb radius',
									force.absorb,
									0,
									200,
									1,
									(v) => patchConfig(setForceField(config, fi, 'absorb', v)),
									`f${fi}`,
								)}
								<InfoTip label="Attractor" alignEnd>
									Positive strength pulls toward the point, negative pushes away. Particles that
									reach the Absorb radius disappear (0 = never).
								</InfoTip>
							{:else if force.kind === 'turbulence'}
								{@render slider(
									'Strength',
									force.strength,
									0,
									5000,
									10,
									(v) => patchConfig(setForceField(config, fi, 'strength', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Cell size',
									force.scale,
									1,
									1000,
									1,
									(v) => patchConfig(setForceField(config, fi, 'scale', v)),
									`f${fi}`,
								)}
								{@render slider(
									'Evolve / s',
									force.speed,
									0,
									FX_FORCE_LIMITS.turbulenceSpeed.max,
									0.05,
									(v) => patchConfig(setForceField(config, fi, 'speed', v)),
									`f${fi}`,
								)}
							{:else if force.kind === 'drag'}
								{@render slider(
									'Amount',
									force.amount,
									0,
									FX_FORCE_LIMITS.drag.max,
									0.05,
									(v) => patchConfig(setForceField(config, fi, 'amount', v)),
									`f${fi}`,
								)}
								<InfoTip label="Drag" alignEnd>
									Air resistance on the forced motion (and on the launch in Acceleration mode). The
									eased Speed curve keeps owning its own launch.
								</InfoTip>
							{/if}
						</div>
					{/each}
					<label class="row">
						<span>Add</span>
						<select
							value={forceKind}
							onchange={(e) =>
								addSelectedForce((e.currentTarget as HTMLSelectElement).value as FxForceKind | '')}
						>
							<option value="">Add a force…</option>
							{#each FX_FORCE_KINDS as kind (kind)}
								<option value={kind}>{FORCE_LABELS[kind]}</option>
							{/each}
						</select>
					</label>
					<InfoTip label="Forces" alignEnd>
						Forces stack on top of the Movement above and work in either model. Strengths are px/s².
						Angles: 0° = right, 90° = down, 180° = left, 270° = up. Centres are offsets from the
						emitter.
					</InfoTip>
				</section>

				<section>
					<h3>Colour</h3>
					<label class="row check">
						<input
							type="checkbox"
							checked={!!tint}
							onchange={(e) =>
								patchConfig(setColorEnabled(config, (e.currentTarget as HTMLInputElement).checked))}
						/>
						<span>Tint particles over life</span>
					</label>
					{#if tint}
						{@render colorRow('Start', tint.start, (hex) =>
							patchConfig(setParticleColor(config, 'start', hex)),
						)}
						{@render colorRow('End', tint.end, (hex) =>
							patchConfig(setParticleColor(config, 'end', hex)),
						)}
					{/if}
					<label class="row check">
						<input
							type="checkbox"
							checked={!!overlay}
							onchange={(e) =>
								patchConfig(
									setColorOverlayEnabled(config, (e.currentTarget as HTMLInputElement).checked),
								)}
						/>
						<span>Colour overlay (per-particle intensity)</span>
					</label>
					{#if overlay}
						{@render colorRow('Overlay', overlay.color, (hex) =>
							patchConfig(setColorOverlayField(config, 'color', hex)),
						)}
						{@render slider('Intensity min', overlay.min, 0, 1, 0.01, (v) =>
							patchConfig(setColorOverlayField(config, 'min', v)),
						)}
						{@render slider('Intensity max', overlay.max, 0, 1, 0.01, (v) =>
							patchConfig(setColorOverlayField(config, 'max', v)),
						)}
						<InfoTip label="Overlay intensity" alignEnd>
							Every particle draws its own intensity between min and max — 0 leaves the art
							untouched, 1 replaces it with the overlay colour. Lays ON TOP of the over-life tint,
							so a spread here breaks up a flat-coloured burst.
						</InfoTip>
					{/if}
				</section>

				<section>
					<h3>Blend mode</h3>
					<label class="row">
						<span>Blend</span>
						<select
							value={blend}
							onchange={(e) =>
								patchConfig(
									setBlendMode(config, (e.currentTarget as HTMLSelectElement).value as BlendKind),
								)}
						>
							<option value="normal">Normal</option>
							<option value="add">Add (glow)</option>
							<option value="screen">Screen</option>
							<option value="multiply">Multiply</option>
						</select>
					</label>
					<InfoTip label="Blend mode" alignEnd
						>Add / screen give the additive glow fire, sparks and magic want.</InfoTip
					>
				</section>

				<section>
					<details
						class="alltree"
						ontoggle={(e) => (leavesOpen = (e.currentTarget as HTMLDetailsElement).open)}
					>
						<summary>All parameters</summary>
						<InfoTip label="All parameters" alignEnd>
							Every value of this layer a parameter can drive, including the ones with no row above.
						</InfoTip>
						{#each leafGroups as group (group.name)}
							<div class="leafgroup">
								<span class="lghead">{group.name}</span>
								{#each group.leaves as leaf (leaf.path)}
									{@const hit = selectedDrives.get(leaf.path)}
									<div class="leaf" class:driven={!!hit}>
										<span class="lpath" title={leaf.path}>{leaf.sub}</span>
										<span class="lval">{fmtValue(leaf.value)}</span>
										<button
											class="expose"
											class:on={!!hit}
											title={hit ? `Driven by "${hit.param.id}" — show it` : 'Expose this value'}
											onclick={(e) =>
												hit ? showParam(hit.param.id) : openExpose(e, leafExposure(leaf))}
											>⚡{#if hit}&nbsp;{hit.param.id}{/if}</button
										>
									</div>
								{/each}
							</div>
						{/each}
					</details>
				</section>
			{:else}
				<p class="hint">No layer selected.</p>
			{/if}
		</aside>
	</div>

	{#if exposeMenu}
		{@const menu = exposeMenu}
		<button class="shade" aria-label="Close" onclick={() => (exposeMenu = null)}></button>
		<div
			class="exposemenu"
			role="dialog"
			aria-label="Expose"
			style:left="{menu.x}px"
			style:top="{menu.y}px"
		>
			<div class="mtitle">⚡ {menu.exposure.label}</div>
			{#if menu.exposure.leaves.length === 0}
				<p class="hint">This row writes nothing a parameter can drive.</p>
			{:else if menu.exposure.missing}
				<p class="hint">
					This value only exists once the row is off its default — move it first, then expose it.
				</p>
			{:else}
				<button class="mitem" onclick={() => void exposeAsNew()}>New parameter…</button>
				{#each params.filter((p) => canDrive(p, menu.exposure)) as p (p.id)}
					<button class="mitem" onclick={() => exposeWith(p.id)}>Drive with "{p.id}"</button>
				{/each}
				<p class="mpaths">
					{menu.exposure.leaves.length === 1 ? 'Drives' : 'Drives all of'}
					{#each menu.exposure.leaves as leaf (leaf.path)}<code>{leaf.path}</code>{/each}
				</p>
			{/if}
		</div>
	{/if}
</div>

<DocHistoryModal
	open={historyOpen}
	listUrl={historyUrl}
	docLabel="effect"
	readOnly={lease.readOnly}
	dirty={historyDirty}
	onRestore={restoreBackup}
	onclose={() => (historyOpen = false)}
/>

<DeletedDocsModal
	open={deletedOpen}
	listUrl={deletedListUrl}
	docsLabel="effects"
	onpick={pickDeleted}
	onclose={() => (deletedOpen = false)}
/>

<DocHistoryModal
	open={deletedTarget !== null}
	listUrl={deletedHistoryUrl}
	docLabel={deletedTarget ? `effect "${deletedTarget.name}"` : 'effect'}
	deleted
	dirty={historyDirty}
	onRestore={restoreDeleted}
	onclose={() => (deletedTarget = null)}
/>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (exposeMenu = null)} />

<style>
	.page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0e13;
	}
	.subbar {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px;
		border-bottom: 1px solid #1f2937;
		color: #cbd5e1;
		font-size: 13px;
	}
	.subbar strong {
		color: #e2e8f0;
	}
	.tag {
		font-size: 11px;
		padding: 2px 8px;
		border-radius: 999px;
		background: #1f2937;
		color: #93c5fd;
	}
	.subbar button {
		font-size: 12px;
		padding: 4px 10px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #161b22;
		color: #cbd5e1;
		cursor: pointer;
	}
	.subbar button.primary {
		border-color: #2563eb;
		color: #bfdbfe;
	}
	.subbar button.danger {
		border-color: #5b2a2a;
		color: #fca5a5;
	}
	.subbar button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.subbar .name {
		width: 160px;
		padding: 4px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #0e131a;
		color: #e2e8f0;
		font-size: 12px;
	}
	.subbar .open {
		padding: 4px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #0e131a;
		color: #cbd5e1;
		font-size: 12px;
	}
	.spacer {
		flex: 1;
	}
	.count {
		color: #94a3b8;
	}
	.err {
		color: #fca5a5;
		font-size: 11px;
	}
	.ok {
		color: #86efac;
		font-size: 11px;
	}
	.body {
		flex: 1;
		min-height: 0;
		display: flex;
	}
	.layers,
	.inspector {
		flex: none;
		border-color: #1f2937;
		padding: 12px;
		overflow-y: auto;
		color: #cbd5e1;
		font-size: 13px;
	}
	.layers {
		width: 244px;
		border-right: 1px solid #1f2937;
	}
	.inspector {
		width: 280px;
		border-left: 1px solid #1f2937;
	}
	.layers .head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 8px;
	}
	h3 {
		margin: 0 0 8px;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
	}
	.add {
		font-size: 12px;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid #2563eb;
		background: #161b22;
		color: #bfdbfe;
		cursor: pointer;
	}
	.layers ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.layers li {
		display: flex;
		align-items: stretch;
		gap: 4px;
	}
	.layers li.active .pick {
		border-color: #3b82f6;
		background: #182231;
	}
	.pick {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-align: left;
		padding: 6px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #e2e8f0;
		cursor: pointer;
		font-size: 12px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.pick .meta {
		color: #64748b;
		font-size: 10px;
	}
	.pivotgrid {
		display: grid;
		grid-template-columns: repeat(3, 18px);
		gap: 3px;
	}
	.pivot {
		width: 18px;
		height: 18px;
		padding: 0;
		border-radius: 4px;
		border: 1px solid #2a323d;
		background: #14181f;
		cursor: pointer;
	}
	.pivot:hover {
		border-color: #3b82f6;
	}
	.pivot.on {
		background: #3b82f6;
		border-color: #3b82f6;
	}
	.ico {
		flex: none;
		width: 22px;
		padding: 0;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #94a3b8;
		cursor: pointer;
		font-size: 11px;
		line-height: 1;
	}
	.ico:hover:not(:disabled) {
		border-color: #3b82f6;
		color: #bfdbfe;
	}
	.del {
		border-color: #5b2a2a;
		background: #1d1416;
		color: #fca5a5;
	}
	.ico:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.clip {
		display: flex;
		gap: 6px;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid #1f2937;
	}
	.clip button {
		flex: 1;
		padding: 5px 6px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #cbd5e1;
		cursor: pointer;
		font-size: 11px;
	}
	.clip button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.canvas {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.stagebar {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		border-bottom: 1px solid #1f2937;
		background: #0e131a;
	}
	.stagebar .lbl {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
	}
	.stagebar select {
		padding: 3px 6px;
		border-radius: 5px;
		border: 1px solid #2a323d;
		background: #0e131a;
		color: #e2e8f0;
		font-size: 12px;
	}
	.stagewrap {
		flex: 1;
		min-height: 0;
	}
	section {
		border-top: 1px solid #1f2937;
		padding-top: 10px;
		margin-bottom: 10px;
	}
	section:first-child {
		border-top: none;
		padding-top: 0;
	}
	/* A section heading with its on/off switch on the same line — the pattern that keeps a
	   section VISIBLE (and addable) instead of vanishing when its behavior is absent. */
	.grouphead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 11px;
		color: #94a3b8;
		cursor: pointer;
	}
	.toggle input {
		accent-color: #3b82f6;
	}
	.toggle.wide {
		margin-bottom: 8px;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 8px;
		font-size: 12px;
	}
	.row > span {
		color: #94a3b8;
	}
	.row input,
	.row select {
		width: 130px;
		padding: 3px 6px;
		border-radius: 5px;
		border: 1px solid #2a323d;
		background: #0e131a;
		color: #e2e8f0;
		font-size: 12px;
	}
	.row.check {
		justify-content: flex-start;
	}
	.row.check input {
		width: auto;
	}
	.row.slider {
		gap: 6px;
	}
	.row.slider > span {
		flex: none;
		width: 78px;
	}
	.row.slider input[type='range'] {
		flex: 1;
		width: auto;
		min-width: 0;
		padding: 0;
		accent-color: #3b82f6;
		background: transparent;
		border: none;
	}
	.row.slider .numbox {
		flex: none;
		width: 52px;
		padding: 3px 4px;
		text-align: right;
	}
	.mix {
		margin: 6px 0 4px;
		padding: 8px;
		border: 1px solid #1f2937;
		border-radius: 6px;
	}
	.mixhead {
		display: block;
		margin-bottom: 6px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
	}
	.mix .mixname {
		flex: none;
		width: 96px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: #cbd5e1;
	}
	.mix .pct {
		flex: none;
		width: 36px;
		text-align: right;
		color: #93c5fd;
		font-size: 11px;
	}
	.frames {
		display: flex;
		flex-direction: column;
		gap: 3px;
		max-height: 180px;
		overflow-y: auto;
		margin-bottom: 8px;
		padding: 4px;
		border: 1px solid #1f2937;
		border-radius: 6px;
	}
	.frame {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 11px;
		color: #cbd5e1;
	}
	.force {
		border: 1px solid #263041;
		border-radius: 6px;
		padding: 6px 8px;
		margin-bottom: 8px;
	}
	.force.off {
		opacity: 0.55;
	}
	.pathpoints {
		width: 100%;
		border-collapse: collapse;
		font-size: 11px;
		color: #cbd5e1;
		margin-top: 6px;
	}
	.pathpoints th {
		font-weight: 500;
		color: #64748b;
		text-align: left;
		padding: 2px;
	}
	.pathpoints td {
		padding: 2px;
	}
	.pathpoints input {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
	}
	.pathpoints .pair {
		display: flex;
		gap: 2px;
	}
	.pathpoints .acts {
		white-space: nowrap;
	}
	.force .grouphead strong {
		flex: 1;
		font-size: 12px;
	}
	.hint {
		color: #64748b;
		font-size: 11px;
	}
	/* ⚡ Expose — on every row; amber marks what a parameter drives. */
	.expose {
		flex: none;
		min-width: 20px;
		height: 20px;
		padding: 0 4px;
		border-radius: 5px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #64748b;
		font-size: 11px;
		line-height: 1;
		cursor: pointer;
		white-space: nowrap;
	}
	.expose:hover {
		border-color: #a16207;
		color: #fcd34d;
	}
	.expose.on {
		border-color: #a16207;
		background: #221b0c;
		color: #fcd34d;
	}
	.row.driven > span {
		color: #fcd34d;
	}
	.row input:disabled,
	.row select:disabled {
		opacity: 0.5;
	}
	.drivenby {
		margin: -4px 0 8px;
		font-size: 10px;
		color: #a3a3a3;
	}
	.link {
		padding: 0;
		border: none;
		background: none;
		color: #fcd34d;
		font-size: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	.ctl {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.row .ctl input {
		width: 104px;
	}
	.togglewrap {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.togglewrap.wide {
		display: flex;
		margin-bottom: 8px;
	}
	.togglewrap.wide .row.check {
		margin-bottom: 0;
	}
	.params {
		margin-top: 14px;
		padding-top: 10px;
		border-top: 1px solid #1f2937;
	}
	.param {
		border: 1px solid #263041;
		border-radius: 6px;
		padding: 6px 8px;
		margin-bottom: 8px;
	}
	.param.focus {
		border-color: #a16207;
	}
	.param input,
	.param select {
		padding: 3px 6px;
		border-radius: 5px;
		border: 1px solid #2a323d;
		background: #0e131a;
		color: #e2e8f0;
		font-size: 11px;
	}
	.phead {
		display: flex;
		gap: 4px;
		margin-bottom: 6px;
	}
	.phead .pid {
		flex: 1;
		min-width: 0;
		color: #fcd34d;
	}
	.pgrid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
		margin-bottom: 6px;
	}
	.pgrid label {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 10px;
		color: #64748b;
	}
	.pgrid input {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
	}
	.param .pnote {
		width: 100%;
		box-sizing: border-box;
		margin-bottom: 6px;
	}
	.drive {
		border-top: 1px dashed #1f2937;
		padding: 4px 0;
	}
	.dhead {
		display: flex;
		align-items: flex-start;
		gap: 4px;
	}
	.dpath {
		flex: 1;
		min-width: 0;
		font-size: 10px;
		color: #cbd5e1;
		word-break: break-all;
	}
	.dpath b {
		color: #93c5fd;
		font-weight: 600;
	}
	.drive.bad .dpath {
		color: #fca5a5;
	}
	.drive.shared .dpath,
	.warn.soft {
		color: #fcd34d;
	}
	.ends {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-top: 3px;
	}
	.ends input {
		width: 64px;
	}
	.arrow,
	.asis {
		font-size: 10px;
		color: #64748b;
	}
	.warn {
		margin: 3px 0 0;
		font-size: 10px;
		color: #fca5a5;
	}
	.mbadge,
	.eload {
		font-size: 10px;
		color: #86efac;
	}
	.mbadge.amber,
	.eload.amber {
		color: #fbbf24;
	}
	.mbadge.red,
	.eload.red,
	.mbadge.off {
		color: #f87171;
	}
	.loadrow .loadbar {
		flex: 1;
		height: 6px;
		border-radius: 3px;
		background: #1f2937;
		overflow: hidden;
	}
	.loadbar > span {
		display: block;
		height: 100%;
		background: #22c55e;
	}
	.loadbar.amber > span {
		background: #f59e0b;
	}
	.loadbar.red > span {
		background: #ef4444;
	}
	.loadval {
		flex: none;
		color: #94a3b8;
		font-size: 11px;
	}
	.costover {
		color: #fbbf24;
	}
	.mnote {
		margin: 4px 0 0;
		font-size: 11px;
		line-height: 1.35;
		color: #94a3b8;
	}
	.mnote.m-warn {
		color: #fbbf24;
	}
	.mnote.m-off {
		color: #fca5a5;
	}
	.preview {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 6px;
		font-size: 11px;
		color: #94a3b8;
	}
	.preview input[type='range'] {
		flex: 1;
		min-width: 0;
		padding: 0;
		border: none;
		background: transparent;
		accent-color: #f59e0b;
	}
	.preview .pv {
		flex: none;
		width: 40px;
		text-align: right;
		color: #fcd34d;
	}
	.alltree summary {
		cursor: pointer;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
	}
	.leafgroup {
		margin-top: 6px;
	}
	.lghead {
		display: block;
		font-size: 10px;
		color: #93c5fd;
		margin-bottom: 2px;
	}
	.leaf {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-bottom: 2px;
		font-size: 11px;
	}
	.lpath {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: #cbd5e1;
	}
	.leaf.driven .lpath {
		color: #fcd34d;
	}
	.lval {
		flex: none;
		max-width: 64px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10px;
		color: #64748b;
	}
	.shade {
		position: fixed;
		inset: 0;
		z-index: 40;
		padding: 0;
		border: none;
		background: transparent;
		cursor: default;
	}
	.exposemenu {
		position: fixed;
		z-index: 41;
		width: 260px;
		box-sizing: border-box;
		padding: 8px;
		border-radius: 8px;
		border: 1px solid #2a323d;
		background: #11161d;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
		color: #cbd5e1;
		font-size: 12px;
	}
	.mtitle {
		margin-bottom: 6px;
		color: #fcd34d;
	}
	.mitem {
		display: block;
		width: 100%;
		margin-bottom: 4px;
		padding: 5px 8px;
		text-align: left;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #e2e8f0;
		font-size: 12px;
		cursor: pointer;
	}
	.mitem:hover {
		border-color: #a16207;
	}
	.mpaths {
		margin: 6px 0 0;
		font-size: 10px;
		color: #64748b;
		word-break: break-all;
	}
	.mpaths code {
		display: block;
		color: #94a3b8;
	}
</style>
