<script lang="ts">
	// "Ask the AI": a floating chat window over any tool, opened from the tool bar. It moves by its
	// title bar and goes away only through its own Minimize / Close buttons — no Escape, no click
	// outside — so it never vanishes mid-answer. The answer comes from `/api/ask-ai`, Claude
	// speaking as the tool's agent from the tool's guide. The conversation lives for the browser
	// tab (sessionStorage, per tool); the window's place for the browser (localStorage). The mic
	// dictates a question with the browser's speech recognition, and an answer is read aloud by the
	// browser's voice on its speaker button, or by itself when its question was dictated.
	import { Marked, type Tokens } from 'marked';
	import { tick } from 'svelte';
	import {
		ASK_AI_MAX_CHARS,
		settledChat,
		speechChunks,
		type AskAiEvent,
		type AskAiMessage,
	} from '$lib/askAi';

	let {
		tool,
		toolName,
		projectKey,
		onclose,
	}: {
		tool: string;
		toolName: string;
		projectKey?: string;
		onclose: () => void;
	} = $props();

	const WIDTH = 400;
	const HEIGHT = 540;
	const MARGIN = 12;
	const chatKey = $derived(`iw-ask-ai:chat:${tool}`);
	const PLACE_KEY = 'iw-ask-ai:place';

	function read<T>(storage: () => Storage, key: string): T | undefined {
		try {
			const raw = storage().getItem(key);
			return raw ? (JSON.parse(raw) as T) : undefined;
		} catch {
			return undefined;
		}
	}
	function write(storage: () => Storage, key: string, value: unknown): void {
		try {
			storage().setItem(key, JSON.stringify(value));
		} catch {
			// Storage blocked or full: the chat still works, it just isn't remembered.
		}
	}

	let messages = $state<AskAiMessage[]>(
		settledChat(read<unknown>(() => sessionStorage, `iw-ask-ai:chat:${tool}`)),
	);
	let draft = $state('');
	let pending = $state('');
	let busy = $state(false);
	let failure = $state('');
	let minimized = $state(false);
	let controller: AbortController | null = null;
	/** Bumped by "New chat", so an answer still arriving for the old chat is dropped. */
	let chatId = 0;

	interface Recognition {
		lang: string;
		continuous: boolean;
		interimResults: boolean;
		onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
		onerror: ((e: { error: string }) => void) | null;
		onend: (() => void) | null;
		start(): void;
		abort(): void;
	}
	const speechWindow = window as unknown as {
		SpeechRecognition?: new () => Recognition;
		webkitSpeechRecognition?: new () => Recognition;
	};
	const Recognizer = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
	const canSpeak = 'speechSynthesis' in window;

	let recognition: Recognition | null = null;
	let listening = $state(false);
	/** The draft holds dictated words, so its answer is read aloud when it arrives. */
	let dictated = false;
	/** The answer being read aloud (its index in `messages`), or -1. */
	let speaking = $state(-1);
	/** Bumped by every new reading, so a cancelled one's late `end` events are ignored. */
	let speechId = 0;

	function listen(): void {
		if (!Recognizer) return;
		if (recognition) {
			stopListening();
			return;
		}
		failure = '';
		const before = draft.trim() ? `${draft.trim()} ` : '';
		const rec = new Recognizer();
		rec.lang = navigator.language;
		rec.continuous = true;
		rec.interimResults = true;
		rec.onresult = (e) => {
			let heard = '';
			for (let i = 0; i < e.results.length; i++) heard += e.results[i][0].transcript;
			draft = (before + heard.trim()).slice(0, ASK_AI_MAX_CHARS);
			dictated = true;
		};
		rec.onerror = (e) => {
			if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
				failure = 'The microphone is blocked — allow it in the browser’s settings for this site.';
			} else if (e.error !== 'no-speech' && e.error !== 'aborted') {
				failure = `Dictation stopped (${e.error}).`;
			}
		};
		rec.onend = () => {
			if (recognition !== rec) return;
			recognition = null;
			listening = false;
		};
		recognition = rec;
		listening = true;
		rec.start();
	}

	function stopListening(): void {
		if (!recognition) return;
		recognition.onresult = null;
		recognition.abort();
		recognition = null;
		listening = false;
	}

	function speak(index: number): void {
		const id = ++speechId;
		speechSynthesis.cancel();
		const chunks = speaking === index ? [] : speechChunks(messages[index]?.content ?? '');
		speaking = chunks.length ? index : -1;
		if (!chunks.length) return;
		const done = () => {
			if (id === speechId) speaking = -1;
		};
		chunks.forEach((text, i) => {
			const u = new SpeechSynthesisUtterance(text);
			u.lang = navigator.language;
			u.onerror = done;
			if (i === chunks.length - 1) u.onend = done;
			speechSynthesis.speak(u);
		});
	}

	function hush(): void {
		speechId++;
		speaking = -1;
		if (canSpeak) speechSynthesis.cancel();
	}

	$effect(() => () => {
		stopListening();
		hush();
	});

	const saved = read<{ x: number; y: number }>(() => localStorage, PLACE_KEY);
	let x = $state(saved?.x ?? window.innerWidth - WIDTH - MARGIN * 2);
	let y = $state(saved?.y ?? 72);

	let panel = $state<HTMLElement | null>(null);
	let log = $state<HTMLElement | null>(null);
	let input = $state<HTMLTextAreaElement | null>(null);

	/** Keep the title bar on screen, so the window can always be dragged back. */
	function clamp(): void {
		const w = panel?.offsetWidth ?? WIDTH;
		const h = panel?.querySelector('header')?.offsetHeight ?? 40;
		x = Math.min(Math.max(MARGIN, x), Math.max(MARGIN, window.innerWidth - w - MARGIN));
		y = Math.min(Math.max(MARGIN, y), Math.max(MARGIN, window.innerHeight - h - MARGIN));
	}

	$effect(() => {
		clamp();
		const onResize = () => clamp();
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	});

	$effect(() => write(() => sessionStorage, chatKey, messages));

	$effect(() => () => controller?.abort());

	// Capture-phase window listeners while a drag is on, so neither a fast pointer leaving the title
	// bar nor a tool canvas that stops pointer events can strand the window.
	let stopDrag: (() => void) | null = null;
	function startDrag(e: PointerEvent): void {
		if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
		e.preventDefault();
		const id = e.pointerId;
		const dx = e.clientX - x;
		const dy = e.clientY - y;
		const move = (ev: PointerEvent) => {
			if (ev.pointerId !== id) return;
			x = ev.clientX - dx;
			y = ev.clientY - dy;
			clamp();
		};
		const end = (ev: PointerEvent) => {
			if (ev.pointerId !== id) return;
			stopDrag?.();
			write(() => localStorage, PLACE_KEY, { x, y });
		};
		stopDrag?.();
		window.addEventListener('pointermove', move, true);
		window.addEventListener('pointerup', end, true);
		window.addEventListener('pointercancel', end, true);
		stopDrag = () => {
			window.removeEventListener('pointermove', move, true);
			window.removeEventListener('pointerup', end, true);
			window.removeEventListener('pointercancel', end, true);
			stopDrag = null;
		};
	}

	$effect(() => () => stopDrag?.());

	const md = new Marked({
		gfm: true,
		breaks: true,
		renderer: {
			// The model's text is never trusted as markup: raw HTML is shown as text.
			html: ({ text }) => escapeHtml(text),
			image: ({ text }) => escapeHtml(text),
			link({ href, tokens }: Tokens.Link) {
				const label = this.parser.parseInline(tokens);
				if (!/^(https?:\/\/|\/)/.test(href)) return label;
				// A new tab, so following a guide link never navigates the open tool away.
				return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
			},
		},
	});
	function escapeHtml(s: string): string {
		return s.replace(
			/[&<>"']/g,
			(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
		);
	}
	const render = (text: string): string => md.parse(text, { async: false });

	async function scrollDown(): Promise<void> {
		await tick();
		log?.scrollTo({ top: log.scrollHeight });
	}

	async function send(): Promise<void> {
		const question = draft.trim();
		if (!question || busy) return;
		stopListening();
		hush();
		const spoken = dictated;
		dictated = false;
		draft = '';
		failure = '';
		messages = [...messages, { role: 'user', content: question }];
		busy = true;
		pending = '';
		const thisChat = chatId;
		let readAloud = false;
		void scrollDown();
		controller = new AbortController();
		try {
			const res = await fetch('/api/ask-ai', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ tool, messages, project: projectKey }),
				signal: controller.signal,
			});
			if (!res.ok || !res.body) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `The AI could not answer (${res.status}).`);
			}
			const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
			let buffer = '';
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				buffer += value;
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';
				for (const line of lines) {
					if (!line) continue;
					const event = JSON.parse(line) as AskAiEvent;
					if (event.t === 'text') pending += event.v;
					else if (event.t === 'error') throw new Error(event.v);
				}
				void scrollDown();
			}
		} catch (err) {
			if (!controller?.signal.aborted) {
				failure = err instanceof Error ? err.message : 'The AI could not answer.';
			}
		} finally {
			if (thisChat === chatId) {
				if (pending.trim()) {
					messages = [...messages, { role: 'assistant', content: pending }];
					readAloud = spoken && canSpeak && !controller?.signal.aborted;
				} else {
					// Nothing came back: take the question off the log and give it back to edit.
					messages = messages.slice(0, -1);
					if (!draft) {
						draft = question;
						dictated = spoken;
					}
				}
			}
			pending = '';
			busy = false;
			controller = null;
			void scrollDown();
			input?.focus();
		}
		if (readAloud) speak(messages.length - 1);
	}

	function stop(): void {
		controller?.abort();
	}

	function newChat(): void {
		chatId++;
		controller?.abort();
		hush();
		messages = [];
		failure = '';
		input?.focus();
	}

	function onKey(e: KeyboardEvent): void {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			void send();
		}
	}
</script>

{#snippet micIcon()}
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<rect x="9" y="3" width="6" height="11" rx="3" />
		<path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
	</svg>
{/snippet}
{#snippet speakerIcon()}
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
		<path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
	</svg>
{/snippet}
{#snippet stopIcon()}
	<svg viewBox="0 0 24 24" aria-hidden="true"
		><rect x="7" y="7" width="10" height="10" rx="1.5" /></svg
	>
{/snippet}

<section
	class="ask-ai"
	class:minimized
	bind:this={panel}
	style="left:{x}px; top:{y}px"
	role="dialog"
	aria-label={`Ask the AI about ${toolName}`}
>
	<header onpointerdown={startDrag}>
		<span class="title">Ask the AI <span class="about">· {toolName}</span></span>
		{#if !minimized && messages.length}
			<button type="button" title="Start a new chat" onclick={newChat}>New chat</button>
		{/if}
		<button
			type="button"
			class="icon"
			title={minimized ? 'Restore' : 'Minimize'}
			aria-label={minimized ? 'Restore' : 'Minimize'}
			onclick={() => {
				minimized = !minimized;
				void tick().then(clamp);
			}}>{minimized ? '▢' : '–'}</button
		>
		<button type="button" class="icon" title="Close" aria-label="Close" onclick={onclose}>×</button>
	</header>

	{#if !minimized}
		<div class="log" bind:this={log}>
			{#if !messages.length && !busy}
				<p class="hint">
					Ask how to do something in {toolName} — for example “How do I start?” or “What does this panel
					do?”. Answers come from the {toolName} guide.
				</p>
			{/if}
			{#each messages as m, i (i)}
				{#if m.role === 'user'}
					<div class="msg user">{m.content}</div>
				{:else}
					<div class="turn">
						<!-- Rendered by `md`, which escapes raw HTML and drops images and unsafe links. -->
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						<div class="msg ai">{@html render(m.content)}</div>
						{#if canSpeak}
							<button
								type="button"
								class="speak"
								class:on={speaking === i}
								title={speaking === i ? 'Stop reading' : 'Read this answer aloud'}
								aria-label={speaking === i ? 'Stop reading' : 'Read this answer aloud'}
								onclick={() => speak(i)}
							>
								{#if speaking === i}{@render stopIcon()}{:else}{@render speakerIcon()}{/if}
							</button>
						{/if}
					</div>
				{/if}
			{/each}
			{#if busy}
				<div class="msg ai">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{#if pending}{@html render(pending)}{:else}<span class="thinking">Thinking…</span>{/if}
				</div>
			{/if}
			{#if failure}<p class="failure">{failure}</p>{/if}
		</div>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				void send();
			}}
		>
			<textarea
				bind:this={input}
				bind:value={draft}
				oninput={() => {
					if (!draft.trim()) dictated = false;
				}}
				onkeydown={onKey}
				rows="2"
				placeholder={`Ask about ${toolName}…`}
				maxlength={ASK_AI_MAX_CHARS}
			></textarea>
			{#if Recognizer}
				<button
					type="button"
					class="mic"
					class:on={listening}
					title={listening
						? 'Stop dictating'
						: 'Dictate the question with the microphone — the answer is read aloud'}
					aria-label={listening ? 'Stop dictating' : 'Dictate the question'}
					aria-pressed={listening}
					disabled={busy}
					onclick={listen}>{@render micIcon()}</button
				>
			{/if}
			{#if busy}
				<button type="button" onclick={stop}>Stop</button>
			{:else}
				<button type="submit" class="send" disabled={!draft.trim()}>Send</button>
			{/if}
		</form>
		<p class="note">AI answers can be wrong — the guide is the reference.</p>
	{/if}
</section>

<style>
	.ask-ai {
		position: fixed;
		z-index: 9000;
		display: flex;
		flex-direction: column;
		width: min(400px, calc(100vw - 24px));
		height: min(540px, calc(100vh - 24px));
		border: 1px solid #2c2c38;
		border-radius: 10px;
		background: #121218;
		color: #e8e8ee;
		box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55);
		font-size: 13px;
		overflow: hidden;
	}
	.ask-ai.minimized {
		height: auto;
	}
	header {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: none;
		padding: 8px 8px 8px 12px;
		background: #0f0f14;
		border-bottom: 1px solid #1c1c24;
		cursor: move;
		user-select: none;
		touch-action: none;
	}
	.title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 700;
		color: #9ab8ff;
	}
	.about {
		font-weight: 600;
		color: #888;
	}
	header button {
		flex: none;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid #2c2c38;
		background: #1b1b22;
		color: #b9b9c4;
		font-size: 12px;
		cursor: pointer;
	}
	header button.icon {
		width: 26px;
		padding: 3px 0;
	}
	header button:hover {
		color: #e8e8ee;
		border-color: #3a3a48;
	}
	.log {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.hint,
	.note {
		margin: 0;
		color: #888;
		line-height: 1.45;
	}
	.note {
		flex: none;
		padding: 0 12px 8px;
		font-size: 11px;
		color: #666;
	}
	.msg {
		max-width: 92%;
		padding: 8px 11px;
		border-radius: 9px;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.msg.user {
		align-self: flex-end;
		background: #1f2a44;
		white-space: pre-wrap;
	}
	.msg.ai {
		align-self: flex-start;
		background: #1b1b22;
	}
	.msg.ai :global(p),
	.msg.ai :global(ul),
	.msg.ai :global(ol) {
		margin: 0 0 6px;
	}
	.msg.ai :global(:last-child) {
		margin-bottom: 0;
	}
	.msg.ai :global(ul),
	.msg.ai :global(ol) {
		padding-left: 20px;
	}
	.msg.ai :global(code) {
		font-family: ui-monospace, monospace;
		font-size: 12px;
		background: #26262f;
		padding: 1px 4px;
		border-radius: 4px;
	}
	.msg.ai :global(pre) {
		overflow-x: auto;
		background: #26262f;
		padding: 8px;
		border-radius: 6px;
	}
	.msg.ai :global(a) {
		color: #7ee0c0;
	}
	.turn {
		display: flex;
		align-items: flex-end;
		gap: 4px;
		max-width: 100%;
	}
	.turn .msg {
		min-width: 0;
	}
	svg {
		width: 16px;
		height: 16px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.7;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.speak {
		flex: none;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		padding: 0;
		border-radius: 6px;
		border: 1px solid transparent;
		background: none;
		color: #777;
		cursor: pointer;
	}
	.speak:hover,
	.speak.on {
		color: #9ab8ff;
		border-color: #2c2c38;
		background: #1b1b22;
	}
	form button.mic {
		display: grid;
		place-items: center;
		padding: 7px 9px;
	}
	form button.mic.on {
		color: #ff8a8a;
		border-color: #7a3a46;
		background: #2a1a20;
		animation: listening 1.2s ease-in-out infinite;
	}
	@keyframes listening {
		50% {
			box-shadow: 0 0 0 3px rgba(255, 138, 138, 0.18);
		}
	}
	.thinking {
		color: #888;
	}
	.failure {
		margin: 0;
		color: #ff8a8a;
	}
	form {
		display: flex;
		gap: 8px;
		flex: none;
		padding: 10px 12px 6px;
		border-top: 1px solid #1c1c24;
	}
	textarea {
		flex: 1;
		resize: none;
		padding: 7px 9px;
		border-radius: 8px;
		border: 1px solid #2c2c38;
		background: #0f0f14;
		color: #e8e8ee;
		font: inherit;
	}
	textarea:focus {
		outline: none;
		border-color: #4a5f9a;
	}
	form button {
		flex: none;
		align-self: flex-end;
		padding: 7px 12px;
		border-radius: 8px;
		border: 1px solid #2c2c38;
		background: #1b1b22;
		color: #e8e8ee;
		font-weight: 600;
		cursor: pointer;
	}
	form button.send {
		background: #2a3b66;
		border-color: #3b5290;
	}
	form button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
