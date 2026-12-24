<script lang="ts">
	/**
	 * Invisible Poser (`/poser`, `docs/design/invisible-poser.md`): pose a 3D dummy, frame it, and
	 * save the picture an image model redraws a character in.
	 *
	 * The page owns the data (the working pose and view, and the project's library doc); the stage
	 * (`engine-3d/poser`, loaded lazily so three.js is its own chunk) draws it and reports what the
	 * pointer changed. The library saves by compare-and-swap on the ETag this page loaded.
	 */
	import { onMount } from 'svelte';
	import {
		POSE_BACKGROUNDS,
		POSE_BODY_KEYS,
		POSE_BODY_PRESETS,
		POSE_BODY_RANGE,
		POSE_JOINTS,
		POSE_LIBRARY_MAX,
		POSE_NAME_MAX,
		POSE_PICTURE_SIZES,
		POSE_PRESETS,
		POSE_SKELETON,
		POSE_STYLES,
		POSE_VIEW_PRESETS,
		frontView,
		mirrorPose,
		normalizeBody,
		normalizePicture,
		normalizePose,
		normalizeView,
		poseIdFor,
		restPose,
		standOnFloor,
		type Pose,
		type PoseJoint,
		type PoseLibraryDoc,
		type PoseVec3,
		type PoseView,
	} from 'engine-3d/poser-pure';
	import type { Poser, PoserMode } from 'engine-3d/poser';
	import { askConfirm, askText } from '$lib/dialogs.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import PanelResizers from '$lib/ui/PanelResizers.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let library = $state<PoseLibraryDoc>(structuredClone(data.doc));
	let baseline = $state(JSON.stringify(data.doc));
	const dirty = $derived(JSON.stringify(library) !== baseline);

	let pose = $state<Pose>(standOnFloor(POSE_PRESETS[1]?.pose ?? restPose(), data.doc.body));
	let view = $state<PoseView>(frontView());
	let picked = $state<PoseJoint | null>(null);
	let mode = $state<PoserMode>('rotate');
	/** The library pose the working pose was opened from, so Save pose can update it. */
	let openId = $state<string | null>(null);
	let notice = $state('');
	let stageError = $state('');

	let leftWidth = $state(280);
	let rightWidth = $state(300);
	let leftCollapsed = $state(false);
	let rightCollapsed = $state(false);
	let panelColumns = $state('280px minmax(0, 1fr) 300px');
	let resizing = $state<'left' | 'right' | null>(null);

	let canvas = $state<HTMLCanvasElement>();
	let frame = $state<HTMLDivElement>();
	let poser: Poser | null = null;

	const HISTORY_MAX = 100;
	let undoStack = $state<Pose[]>([]);
	let redoStack = $state<Pose[]>([]);
	/** The pose before the drag or slider move in progress: one undo step per gesture. */
	let gestureStart: Pose | null = null;

	const samePose = (a: Pose, b: Pose) => JSON.stringify(a) === JSON.stringify(b);

	function remember(before: Pose) {
		if (samePose(before, pose)) return;
		undoStack = [...undoStack.slice(-(HISTORY_MAX - 1)), before];
		redoStack = [];
	}

	/** Replace the working pose as one undo step, and draw it. */
	function setPose(next: Pose) {
		const before = pose;
		pose = normalizePose(next);
		remember(before);
		poser?.setPose(pose);
	}

	function undo() {
		const previous = undoStack.at(-1);
		if (!previous) return;
		undoStack = undoStack.slice(0, -1);
		redoStack = [...redoStack, pose];
		pose = previous;
		poser?.setPose(pose);
	}

	function redo() {
		const next = redoStack.at(-1);
		if (!next) return;
		redoStack = redoStack.slice(0, -1);
		undoStack = [...undoStack, pose];
		pose = next;
		poser?.setPose(pose);
	}

	function setView(next: PoseView) {
		view = normalizeView(next);
		poser?.setView(view);
	}

	function pick(joint: PoseJoint | null) {
		picked = joint;
		if (joint !== 'hips') mode = 'rotate';
		poser?.select(joint);
		poser?.setMode(mode);
	}

	function setMode(next: PoserMode) {
		mode = next;
		if (next === 'translate') {
			picked = 'hips';
			poser?.select('hips');
		}
		poser?.setMode(next);
	}

	const AXES = ['x', 'y', 'z'] as const;
	const angles = $derived<PoseVec3>(picked ? (pose.joints[picked] ?? [0, 0, 0]) : [0, 0, 0]);

	function beginGesture() {
		gestureStart ??= pose;
	}
	function endGesture() {
		if (gestureStart) remember(gestureStart);
		gestureStart = null;
	}

	function turn(axis: number, degrees: number) {
		if (!picked) return;
		beginGesture();
		const next = [...angles] as PoseVec3;
		next[axis] = degrees;
		pose = normalizePose({ ...pose, joints: { ...pose.joints, [picked]: next } });
		poser?.setPose(pose);
	}

	function move(axis: number, metres: number) {
		beginGesture();
		const root = [...pose.root] as PoseVec3;
		root[axis] = metres;
		pose = normalizePose({ ...pose, root });
		poser?.setPose(pose);
	}

	function resetJoint() {
		if (!picked) return;
		const joints = { ...pose.joints };
		delete joints[picked];
		setPose({ ...pose, joints });
	}

	function loadPreset(id: string) {
		const preset = POSE_PRESETS.find((p) => p.id === id);
		if (!preset) return;
		openId = null;
		setPose(preset.air ? preset.pose : standOnFloor(preset.pose, library.body));
	}

	function openSaved(id: string) {
		const saved = library.poses.find((p) => p.id === id);
		if (!saved) return;
		openId = id;
		setPose(saved.pose);
		setView(saved.view);
	}

	/** Name the pose on the stage and add it to the project's poses. False when nothing was added. */
	async function savePoseAs(): Promise<boolean> {
		if (library.poses.length >= POSE_LIBRARY_MAX) {
			notice = `A project keeps at most ${POSE_LIBRARY_MAX} poses.`;
			return false;
		}
		const typed = await askText({
			title: 'Save this pose',
			label: 'Name',
			placeholder: 'run, sword swing, idle…',
			confirmLabel: 'Save pose',
		});
		const name = typed?.trim().slice(0, POSE_NAME_MAX);
		if (!name) return false;
		const id = poseIdFor(name, new Set(library.poses.map((p) => p.id)));
		library.poses = [...library.poses, { id, name, pose, view }];
		openId = id;
		return true;
	}

	function updateSaved() {
		library.poses = library.poses.map((p) => (p.id === openId ? { ...p, pose, view } : p));
	}

	async function removeSaved(id: string) {
		const saved = library.poses.find((p) => p.id === id);
		if (!saved) return;
		const yes = await askConfirm({
			title: `Delete the pose "${saved.name}"?`,
			message: 'It leaves the project when you save.',
			confirmLabel: 'Delete',
			danger: true,
		});
		if (!yes) return;
		library.poses = library.poses.filter((p) => p.id !== id);
		if (openId === id) openId = null;
	}

	const openPose = $derived(library.poses.find((p) => p.id === openId) ?? null);
	const openChanged = $derived(
		openPose !== null &&
			(!samePose(openPose.pose, pose) || JSON.stringify(openPose.view) !== JSON.stringify(view)),
	);

	function setBody(next: unknown) {
		library.body = normalizeBody(next);
		poser?.setBody(library.body);
	}

	function setPicture(next: unknown) {
		library.picture = normalizePicture(next);
		poser?.setLook(library.picture);
		queueMicrotask(() => poser?.resize());
	}

	const sizeKey = $derived(`${library.picture.width}x${library.picture.height}`);
	const fileStem = $derived(
		`${data.projectKey || 'pose'}_${openPose?.id ?? 'pose'}_${library.picture.width}x${library.picture.height}`,
	);

	async function downloadPicture() {
		if (!poser) return;
		const blob = await poser.snapshot(library.picture);
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = `${fileStem}.png`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		notice = `Saved ${link.download}.`;
	}

	async function copyPicture() {
		if (!poser) return;
		try {
			const blob = await poser.snapshot(library.picture);
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
			notice = 'Picture copied. Paste it where the image model takes a reference.';
		} catch {
			notice = 'This browser would not copy the picture. Download it instead.';
		}
	}

	/** What a pose's picture is drawn from: a change to any of it makes the picture stale. */
	const pictureSource = (doc: PoseLibraryDoc, id: string): string =>
		JSON.stringify([doc.poses.find((p) => p.id === id), doc.body, doc.picture]);

	/**
	 * The pictures in the project (where the Atlas Maker's pose picker reads them), each with what
	 * it was drawn from. A picture found at load is taken to match the saved pose.
	 */
	const published: Record<string, string> = Object.fromEntries(
		data.pictures.map((id) => [id, pictureSource(data.doc, id)]),
	);
	let publishing = false;
	/** The publish the last save started, for the caller that must know its pictures landed. */
	let picturesSent: Promise<void> = Promise.resolve();
	let publishAgain = false;

	/**
	 * Bring the project's pose pictures in line with the saved poses: draw and upload each pose
	 * whose picture is missing or stale, and delete the pictures of poses that left. Runs after a
	 * save and once at load, so a pose is pickable in the Atlas Maker without a second step.
	 */
	async function publishPictures() {
		if (!poser) return;
		if (publishing) {
			publishAgain = true;
			return;
		}
		const saved = JSON.parse(baseline) as PoseLibraryDoc;
		const kept = new Set(saved.poses.map((p) => p.id));
		const put = saved.poses.filter((p) => published[p.id] !== pictureSource(saved, p.id));
		const remove = Object.keys(published).filter((id) => !kept.has(id));
		if (!put.length && !remove.length) return;
		publishing = true;
		try {
			const res = await fetch(
				`/api/poser/pictures?project=${encodeURIComponent(data.projectKey)}`,
				{
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ put: put.map((p) => p.id), remove }),
				},
			);
			if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
			const { uploads } = (await res.json()) as { uploads: { id: string; url: string }[] };
			for (const id of remove) delete published[id];

			const pictures: { id: string; blob: Blob }[] = [];
			try {
				poser.setBody(saved.body);
				for (const entry of put) {
					poser.setPose(entry.pose);
					poser.setView(entry.view);
					pictures.push({ id: entry.id, blob: await poser.snapshot(saved.picture) });
				}
			} finally {
				poser.setBody(library.body);
				poser.setPose(pose);
				poser.setView(view);
			}
			for (const { id, blob } of pictures) {
				const url = uploads.find((u) => u.id === id)?.url;
				if (!url) throw new Error('No upload address came back for a pose.');
				const sent = await fetch(url, {
					method: 'PUT',
					headers: { 'content-type': 'image/png' },
					body: blob,
				});
				if (!sent.ok) throw new Error(`HTTP ${sent.status} storing a picture`);
				published[id] = pictureSource(saved, id);
			}
			if (put.length) {
				notice =
					put.length === 1
						? `The picture of “${put[0]?.name}” is ready to pick in the Atlas Maker.`
						: `${put.length} pose pictures are ready to pick in the Atlas Maker.`;
			}
		} catch (e) {
			notice = `The poses are saved, but their pictures did not reach the Atlas Maker (${
				e instanceof Error ? e.message : 'unknown error'
			}). Reload the page to retry.`;
		} finally {
			publishing = false;
			if (publishAgain) {
				publishAgain = false;
				void publishPictures();
			}
		}
	}

	const saveState = new SaveState({
		initialEtag: data.etag,
		conflictMessage: 'Someone else saved poses in this project while you were posing.',
		save: async ({ baseEtag, force }) => {
			const res = await fetch(`/api/poser?project=${encodeURIComponent(data.projectKey)}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ doc: $state.snapshot(library), baseEtag, force }),
			});
			if (res.status === 409) {
				const c = (await res.json()) as { message?: string };
				return { ok: false, reason: 'conflict', message: c.message };
			}
			if (!res.ok) {
				return { ok: false, reason: 'error', message: (await res.text()) || `HTTP ${res.status}` };
			}
			const saved = (await res.json()) as { doc: PoseLibraryDoc; etag: string | null };
			library = structuredClone(saved.doc);
			baseline = JSON.stringify(saved.doc);
			picturesSent = publishPictures();
			return { ok: true, etag: saved.etag };
		},
	});
	const save = (force = false) => void saveState.save({ force });

	/**
	 * The one visible way from the stage to the Atlas Maker: make the pose on the stage a project
	 * pose (named now if it is new, updated if it is an open one that changed), save, and so
	 * publish its picture. Without it the path is "+" in a side bar that may be hidden, then Save.
	 */
	async function sendToAtlasMaker() {
		if (openPose) {
			if (openChanged) updateSaved();
		} else if (!(await savePoseAs())) {
			return;
		}
		const sent = library.poses.find((p) => p.id === openId);
		if (dirty) {
			if (!(await saveState.save())) return;
			await picturesSent;
		} else {
			await publishPictures();
		}
		const saved = JSON.parse(baseline) as PoseLibraryDoc;
		if (sent && published[sent.id] === pictureSource(saved, sent.id)) {
			notice = `“${sent.name}” is in the Atlas Maker: on a region, open Advanced and use Pick a pose.`;
		}
	}

	guardUnsavedWork(() =>
		dirty
			? {
					title: 'This project has unsaved poses',
					message: 'Leaving this page discards them.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);

	function onKey(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
		const key = event.key.toLowerCase();
		if ((event.ctrlKey || event.metaKey) && key === 'z') {
			event.preventDefault();
			if (event.shiftKey) redo();
			else undo();
		} else if ((event.ctrlKey || event.metaKey) && key === 'y') {
			event.preventDefault();
			redo();
		} else if (event.ctrlKey || event.metaKey || event.altKey) {
			return;
		} else if (key === 'r') setMode('rotate');
		else if (key === 'g') setMode('translate');
		else if (key === 'escape') pick(null);
	}

	onMount(() => {
		let gone = false;
		let observer: ResizeObserver | undefined;
		void (async () => {
			try {
				const { mountPoser } = await import('engine-3d/poser');
				if (gone || !canvas) return;
				poser = mountPoser({
					canvas,
					onPose: (next, done) => {
						beginGesture();
						pose = next;
						if (done) endGesture();
					},
					onSelect: (joint) => {
						picked = joint;
						if (joint !== 'hips' && mode === 'translate') {
							mode = 'rotate';
							poser?.setMode(mode);
						}
					},
					onView: (next) => (view = next),
				});
				poser.setBody(library.body);
				poser.setLook(library.picture);
				poser.setPose(pose);
				poser.setView(view);
				void publishPictures();
				if (frame) {
					observer = new ResizeObserver(() => poser?.resize());
					observer.observe(frame);
				}
			} catch (e) {
				stageError =
					e instanceof Error && /webgl/i.test(e.message)
						? 'This browser has no WebGL, which the 3D dummy needs.'
						: 'The 3D dummy could not start. Reload the page to try again.';
			}
		})();
		window.addEventListener('keydown', onKey);
		return () => {
			gone = true;
			window.removeEventListener('keydown', onKey);
			observer?.disconnect();
			poser?.destroy();
			poser = null;
		};
	});
</script>

<svelte:head><title>Invisible Poser — {data.projectKey}</title></svelte:head>

<div class="page">
	<ToolTopBar
		current="poser"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			{#if saveState.status === 'error'}<span class="err">{saveState.message}</span>{/if}
			{#if dirty}<span class="pill dirty">Unsaved</span>{/if}
			<button class="save" onclick={() => save()} disabled={saveState.busy || !dirty}>
				{saveState.busy ? 'Saving…' : 'Save'}
			</button>
		{/snippet}
	</ToolTopBar>

	{#if saveState.status === 'conflict'}
		<div class="conflict">
			<p>{saveState.message}</p>
			<div class="conflict-actions">
				<button onclick={() => location.reload()}>Reload theirs</button>
				<button class="danger" onclick={() => save(true)}>Overwrite with mine</button>
			</div>
		</div>
	{/if}

	<div
		class="body"
		class:resizing={resizing !== null}
		style="grid-template-columns: {panelColumns}"
	>
		<aside class="side" class:collapsed={leftCollapsed} inert={leftCollapsed}>
			<SectionCard scope="poser" id="starters" title="Starter poses">
				{#snippet info()}
					Built-in poses to start from. Loading one stands it on the floor for the current body.
				{/snippet}
				<div class="chips">
					{#each POSE_PRESETS as preset (preset.id)}
						<button class="chip" onclick={() => loadPreset(preset.id)}>{preset.label}</button>
					{/each}
				</div>
			</SectionCard>

			<SectionCard scope="poser" id="library" title="Project poses">
				{#snippet info()}
					The poses saved in this project, each with the view it was framed in. They are kept when
					you press Save at the top, which also sends each pose's picture to the Atlas Maker: a
					region there picks it under Advanced, Pick a pose.
				{/snippet}
				{#snippet actions()}
					<IconButton icon="plus" label="Save the current pose as a new one" onclick={savePoseAs} />
				{/snippet}
				{#if library.poses.length === 0}
					<p class="empty">No saved poses yet.</p>
				{:else}
					<ul class="saved">
						{#each library.poses as saved (saved.id)}
							<li class:open={saved.id === openId}>
								<button class="name" onclick={() => openSaved(saved.id)}>{saved.name}</button>
								<IconButton
									icon="trash"
									label={`Delete ${saved.name}`}
									danger
									onclick={() => removeSaved(saved.id)}
								/>
							</li>
						{/each}
					</ul>
				{/if}
				{#if openPose && openChanged}
					<button class="wide" onclick={updateSaved}>Update “{openPose.name}”</button>
				{/if}
			</SectionCard>

			<SectionCard scope="poser" id="body" title="Body">
				{#snippet info()}
					The dummy's proportions, shared by every pose in the project. Match them to the character
					so the model keeps its build: a cartoon character usually has a bigger head and shorter
					legs.
				{/snippet}
				<div class="chips">
					{#each POSE_BODY_PRESETS as shape (shape.id)}
						<button class="chip" onclick={() => setBody(shape.body)}>{shape.label}</button>
					{/each}
				</div>
				{#each POSE_BODY_KEYS as key (key)}
					{@const range = POSE_BODY_RANGE[key]}
					<label class="row">
						<span>{range.label}</span>
						<input
							type="range"
							min={range.min}
							max={range.max}
							step="0.05"
							value={library.body[key]}
							oninput={(e) => setBody({ ...library.body, [key]: e.currentTarget.valueAsNumber })}
						/>
						<output>{library.body[key].toFixed(2)}</output>
					</label>
				{/each}
			</SectionCard>
		</aside>

		<main class="stage">
			<div class="tools">
				<button class:on={mode === 'rotate'} onclick={() => setMode('rotate')} title="Rotate (R)">
					Rotate
				</button>
				<button
					class:on={mode === 'translate'}
					onclick={() => setMode('translate')}
					title="Move the whole body (G)"
				>
					Move
				</button>
				<span class="gap"></span>
				<button onclick={undo} disabled={undoStack.length === 0} title="Undo (Ctrl+Z)">Undo</button>
				<button onclick={redo} disabled={redoStack.length === 0} title="Redo (Ctrl+Shift+Z)">
					Redo
				</button>
				<span class="gap"></span>
				<button onclick={() => setPose(mirrorPose(pose))} title="Swap left and right">
					Mirror
				</button>
				<button
					onclick={() => setPose(standOnFloor(pose, library.body))}
					title="Move the pose so its lowest foot is on the floor"
				>
					Stand on floor
				</button>
				<button
					onclick={() => {
						openId = null;
						setPose(restPose());
					}}
					title="Back to the T-pose"
				>
					Reset
				</button>
				<InfoTip alignEnd>
					Click a joint, then drag a ring to turn it. Drag the empty stage to orbit, scroll to zoom,
					Shift-drag to pan. R rotates, G moves the whole body, Esc lets go.
				</InfoTip>
			</div>
			<div class="frame-wrap">
				<div
					class="frame"
					class:checker={library.picture.background === 'transparent'}
					bind:this={frame}
					style:aspect-ratio={`${library.picture.width} / ${library.picture.height}`}
					style:width={`min(100cqw, 100cqh * ${library.picture.width} / ${library.picture.height})`}
				>
					<canvas bind:this={canvas}></canvas>
					{#if stageError}<p class="stage-error">{stageError}</p>{/if}
				</div>
			</div>
			<div class="views">
				{#each POSE_VIEW_PRESETS as preset (preset.id)}
					<button class="chip" onclick={() => setView({ ...preset.view, zoom: view.zoom })}>
						{preset.label}
					</button>
				{/each}
				<label class="check">
					<input
						type="checkbox"
						checked={view.ortho}
						onchange={(e) => setView({ ...view, ortho: e.currentTarget.checked })}
					/>
					No perspective
				</label>
				<button class="chip" onclick={() => setView({ ...view, zoom: 1, pan: [0, 0] })}>
					Fit
				</button>
			</div>
			{#if notice}<p class="notice" role="status">{notice}</p>{/if}
		</main>

		<aside class="side right" class:collapsed={rightCollapsed} inert={rightCollapsed}>
			<SectionCard scope="poser" id="joint" title={picked ? POSE_SKELETON[picked].label : 'Joint'}>
				{#snippet info()}
					The picked joint's rotation, in degrees from the T-pose. Pick a joint on the dummy or in
					the list.
				{/snippet}
				{#snippet actions()}
					<IconButton
						icon="reset"
						label="Put this joint back to rest"
						disabled={!picked}
						onclick={resetJoint}
					/>
				{/snippet}
				<select
					class="wide"
					value={picked ?? ''}
					onchange={(e) => pick((e.currentTarget.value || null) as PoseJoint | null)}
				>
					<option value="">Pick a joint…</option>
					{#each POSE_JOINTS as joint (joint)}
						<option value={joint}>{POSE_SKELETON[joint].label}</option>
					{/each}
				</select>
				{#if picked}
					{#each AXES as axis, i (axis)}
						<label class="row">
							<span>{axis.toUpperCase()}</span>
							<input
								type="range"
								min="-180"
								max="180"
								step="1"
								value={angles[i]}
								oninput={(e) => turn(i, e.currentTarget.valueAsNumber)}
								onchange={endGesture}
							/>
							<output>{Math.round(angles[i] ?? 0)}°</output>
						</label>
					{/each}
				{/if}
				{#if picked === 'hips'}
					{#each AXES as axis, i (axis)}
						<label class="row">
							<span>Move {axis.toUpperCase()}</span>
							<input
								type="range"
								min="-1"
								max="1"
								step="0.01"
								value={pose.root[i]}
								oninput={(e) => move(i, e.currentTarget.valueAsNumber)}
								onchange={endGesture}
							/>
							<output>{(pose.root[i] ?? 0).toFixed(2)}</output>
						</label>
					{/each}
				{/if}
				<div class="hands">
					{#each [['r', 'Right hand'], ['l', 'Left hand']] as const as [side, label] (side)}
						<label class="check">
							<input
								type="checkbox"
								checked={pose.hands[side] === 'fist'}
								onchange={(e) =>
									setPose({
										...pose,
										hands: { ...pose.hands, [side]: e.currentTarget.checked ? 'fist' : 'open' },
									})}
							/>
							{label} fist
						</label>
					{/each}
				</div>
			</SectionCard>

			<SectionCard scope="poser" id="picture" title="Picture">
				{#snippet info()}
					What the saved picture looks like. Left limbs warm and right limbs cool lets an image
					model tell which arm is which when they cross. The stage shows the picture's exact frame.
					Send to Atlas Maker saves the pose on the stage as a project pose and sends its picture: a
					region there picks it under Advanced, Pick a pose.
				{/snippet}
				<label class="row">
					<span>Size</span>
					<select
						value={sizeKey}
						onchange={(e) => {
							const [width, height] = e.currentTarget.value.split('x').map(Number);
							setPicture({ ...library.picture, width, height });
						}}
					>
						{#each POSE_PICTURE_SIZES as size (size.label)}
							<option value={`${size.width}x${size.height}`}>{size.label}</option>
						{/each}
						{#if !POSE_PICTURE_SIZES.some((s) => `${s.width}x${s.height}` === sizeKey)}
							<option value={sizeKey}>{library.picture.width} × {library.picture.height}</option>
						{/if}
					</select>
				</label>
				<label class="row">
					<span>Background</span>
					<select
						value={library.picture.background}
						onchange={(e) => setPicture({ ...library.picture, background: e.currentTarget.value })}
					>
						{#each POSE_BACKGROUNDS as background (background)}
							<option value={background}>{background}</option>
						{/each}
					</select>
				</label>
				<label class="row">
					<span>Dummy</span>
					<select
						value={library.picture.style}
						onchange={(e) => setPicture({ ...library.picture, style: e.currentTarget.value })}
					>
						{#each POSE_STYLES as style (style)}
							<option value={style}>
								{style === 'sides'
									? 'left warm, right cool'
									: style === 'flat'
										? 'flat colours'
										: 'grey'}
							</option>
						{/each}
					</select>
				</label>
				<button
					class="primary send"
					onclick={sendToAtlasMaker}
					disabled={!!stageError || saveState.busy}
				>
					Send to Atlas Maker
				</button>
				<div class="export">
					<button onclick={downloadPicture} disabled={!!stageError}>Download PNG</button>
					<button onclick={copyPicture} disabled={!!stageError}>Copy picture</button>
				</div>
			</SectionCard>
		</aside>

		<PanelResizers
			storageKey="iw-poser-panels"
			bind:leftWidth
			bind:rightWidth
			bind:leftCollapsed
			bind:rightCollapsed
			bind:columns={panelColumns}
			bind:resizing
			leftLabel="Poses panel"
			rightLabel="Joint panel"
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
		grid-template-columns: 280px minmax(0, 1fr) 300px;
	}
	.body.resizing {
		cursor: col-resize;
		user-select: none;
	}
	.body.resizing canvas {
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
	.stage {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		min-height: 0;
		padding: 14px;
	}
	.tools,
	.views {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.gap {
		width: 10px;
	}
	.frame-wrap {
		flex: 1;
		min-height: 0;
		display: grid;
		place-items: center;
		container-type: size;
	}
	.frame {
		position: relative;
		border: 1px solid #2a2a36;
		border-radius: 8px;
		overflow: hidden;
	}
	.frame.checker {
		background: repeating-conic-gradient(#2b2b35 0% 25%, #1c1c24 0% 50%) 50% / 24px 24px;
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: grab;
	}
	.stage-error {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
		padding: 24px;
		text-align: center;
		color: #d3b483;
		background: #14141a;
	}
	button,
	select {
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
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 10px;
	}
	.chip {
		padding: 4px 9px;
		border-radius: 999px;
	}
	.wide {
		width: 100%;
		margin-bottom: 8px;
	}
	.row {
		display: grid;
		grid-template-columns: 76px minmax(0, 1fr) 42px;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: #b4b4c2;
		margin-bottom: 6px;
	}
	.row select {
		grid-column: 2 / 4;
	}
	.row output {
		text-align: right;
		font-variant-numeric: tabular-nums;
		color: #8b8b98;
	}
	.row input[type='range'] {
		width: 100%;
	}
	.check {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: #b4b4c2;
	}
	.hands {
		display: flex;
		gap: 14px;
		margin-top: 8px;
	}
	.saved {
		list-style: none;
		margin: 0 0 8px;
		padding: 0;
	}
	.saved li {
		display: flex;
		align-items: center;
		gap: 4px;
		border-radius: 6px;
	}
	.saved li.open {
		background: #1e1a12;
	}
	.saved .name {
		flex: 1;
		text-align: left;
		background: none;
		border-color: transparent;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.saved li.open .name {
		color: #f5b95c;
	}
	.empty,
	.notice {
		margin: 0;
		font-size: 12px;
		color: #8b8b98;
	}
	.send {
		width: 100%;
		margin-top: 10px;
	}
	.export {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}
	.export button {
		flex: 1;
	}
	.primary,
	.save {
		background: #f5b95c;
		border-color: #f5b95c;
		color: #17130a;
		font-weight: 600;
	}
	.pill {
		font-size: 11px;
		padding: 3px 8px;
		border-radius: 999px;
		border: 1px solid #2c2c3a;
		color: #8b8b98;
	}
	.pill.dirty {
		border-color: #5a4520;
		color: #d3b483;
	}
	.err {
		font-size: 12px;
		color: #ff7b72;
	}
	.conflict {
		margin: 14px 14px 0;
		padding: 10px 12px;
		border: 1px solid #5a4520;
		border-radius: 8px;
		background: #1e1810;
		color: #d3b483;
		font-size: 13px;
	}
	.conflict p {
		margin: 0 0 8px;
	}
	.conflict-actions {
		display: flex;
		gap: 8px;
	}
	.danger {
		border-color: #6b2a26;
		color: #ff7b72;
	}
</style>
