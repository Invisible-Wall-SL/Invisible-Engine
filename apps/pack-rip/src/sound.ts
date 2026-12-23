/**
 * Pack Rip's sounds, synthesised with Web Audio so the page ships no audio files: filtered noise for
 * the foil (whoosh, the blade, the tear) and short tones for everything that rings (the rarity
 * tease, the reveal, a won pack). Nothing plays before the first tap — browsers do not allow it.
 */

type NoiseOptions = { from: number; to: number; q?: number; gain: number; type?: BiquadFilterType };
type ToneOptions = { gain: number; type?: OscillatorType; slideTo?: number; delay?: number };

const NOTE = (semitones: number, base = 261.63) => base * 2 ** (semitones / 12);

export class Sound {
	muted: boolean;
	private context: AudioContext | undefined;
	private master: GainNode | undefined;
	private buffer: AudioBuffer | undefined;
	private lastCut = 0;

	constructor(muted = false) {
		this.muted = muted;
	}

	/** Call from a tap: creates or resumes the audio context. */
	unlock(): void {
		if (this.muted) return;
		if (!this.context) {
			const Context =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!Context) return;
			this.context = new Context();
			this.master = this.context.createGain();
			this.master.gain.value = 0.5;
			this.master.connect(this.context.destination);
			const length = this.context.sampleRate;
			this.buffer = this.context.createBuffer(1, length, length);
			const data = this.buffer.getChannelData(0);
			for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
		}
		if (this.context.state === 'suspended') void this.context.resume();
	}

	private ready(): { context: AudioContext; master: GainNode } | undefined {
		if (this.muted || !this.context || !this.master || this.context.state !== 'running')
			return undefined;
		return { context: this.context, master: this.master };
	}

	private noise(seconds: number, options: NoiseOptions, delay = 0): void {
		const audio = this.ready();
		if (!audio || !this.buffer) return;
		const { context, master } = audio;
		const at = context.currentTime + delay;
		const source = context.createBufferSource();
		source.buffer = this.buffer;
		source.loop = true;
		const filter = context.createBiquadFilter();
		filter.type = options.type ?? 'bandpass';
		filter.Q.value = options.q ?? 1;
		filter.frequency.setValueAtTime(options.from, at);
		filter.frequency.exponentialRampToValueAtTime(options.to, at + seconds);
		const gain = context.createGain();
		gain.gain.setValueAtTime(0, at);
		gain.gain.linearRampToValueAtTime(options.gain, at + Math.min(0.02, seconds * 0.2));
		gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
		source.connect(filter).connect(gain).connect(master);
		source.start(at, Math.random() * 0.5);
		source.stop(at + seconds + 0.05);
	}

	private tone(frequency: number, seconds: number, options: ToneOptions): void {
		const audio = this.ready();
		if (!audio) return;
		const { context, master } = audio;
		const at = context.currentTime + (options.delay ?? 0);
		const oscillator = context.createOscillator();
		oscillator.type = options.type ?? 'sine';
		oscillator.frequency.setValueAtTime(frequency, at);
		if (options.slideTo)
			oscillator.frequency.exponentialRampToValueAtTime(options.slideTo, at + seconds);
		const gain = context.createGain();
		gain.gain.setValueAtTime(0, at);
		gain.gain.linearRampToValueAtTime(options.gain, at + 0.008);
		gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
		oscillator.connect(gain).connect(master);
		oscillator.start(at);
		oscillator.stop(at + seconds + 0.05);
	}

	/** The carousel moved one pack. */
	tick(): void {
		this.tone(1500, 0.05, { gain: 0.06, type: 'triangle' });
		this.noise(0.04, { from: 5000, to: 3000, gain: 0.05, type: 'highpass' });
	}

	/** A pack comes to the middle. */
	whoosh(): void {
		this.noise(0.5, { from: 260, to: 2200, q: 0.8, gain: 0.28 });
	}

	/** The blade moves along the foil; call as often as it moves. */
	cut(progress: number): void {
		const now = performance.now();
		if (now - this.lastCut < 42) return;
		this.lastCut = now;
		this.noise(0.07, { from: 3200 + progress * 3500, to: 6500, q: 3, gain: 0.16 });
	}

	rip(): void {
		this.noise(0.45, { from: 7500, to: 500, q: 0.7, gain: 0.7 });
		this.noise(0.9, { from: 9000, to: 4000, gain: 0.12, type: 'highpass' }, 0.05);
		this.tone(140, 0.4, { gain: 0.6, slideTo: 42 });
		for (let i = 0; i < 5; i++)
			this.tone(NOTE(12 + i * 4, 523.25), 0.5, { gain: 0.05, delay: 0.08 + i * 0.05 });
	}

	/** One step up the rarity ladder: each is a fourth higher than the last. */
	tease(step: number): void {
		this.tone(NOTE(step * 5, 329.63), 0.5, { gain: 0.2, type: 'triangle' });
		this.tone(NOTE(step * 5 + 12, 329.63), 0.35, { gain: 0.07 });
		this.tone(70, 0.3, { gain: 0.35, slideTo: 38 });
		this.noise(0.2, { from: 2500, to: 7000, gain: 0.06, type: 'highpass' });
	}

	flip(): void {
		this.noise(0.4, { from: 500, to: 3200, q: 1.2, gain: 0.22 });
	}

	/** The card is face up: a chord that grows with its rarity's rank. */
	reveal(rank: number): void {
		const chord = [0, 4, 7, 12, 16, 19, 24].slice(0, 3 + Math.min(4, rank));
		chord.forEach((semitones, i) => {
			this.tone(NOTE(semitones, 392), 1.1 + rank * 0.25, {
				gain: 0.13,
				type: 'triangle',
				delay: i * 0.055,
			});
			this.tone(NOTE(semitones + 12, 392), 0.8, { gain: 0.04, delay: i * 0.055 });
		});
		this.tone(90, 0.5, { gain: 0.4 + rank * 0.08, slideTo: 40 });
		this.noise(0.7 + rank * 0.2, {
			from: 6000,
			to: 11000,
			gain: 0.08 + rank * 0.02,
			type: 'highpass',
		});
	}

	/** A won pack comes out. */
	bonus(): void {
		this.tone(520, 0.16, { gain: 0.18, slideTo: 1040, type: 'triangle' });
		this.noise(0.18, { from: 1200, to: 4000, gain: 0.1 });
	}

	/** A mystery pack shows its tier. */
	unmask(): void {
		this.noise(0.5, { from: 400, to: 5000, q: 1.5, gain: 0.25 });
		[0, 7, 12, 19].forEach((semitones, i) =>
			this.tone(NOTE(semitones, 440), 0.7, {
				gain: 0.11,
				type: 'triangle',
				delay: 0.42 + i * 0.05,
			}),
		);
	}
}
