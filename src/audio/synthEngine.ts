import type { AudioSpectrumData } from '../types';

export type TrackId = 'carol' | 'sugarplum' | 'silentnight';

export interface TrackMetadata {
  id: TrackId;
  title: string;
  subtitle: string;
  bpm: number;
}

interface ScoreNote {
  midi: number;
  beat: number;
  dur: number;
  vel: number;
  voice: 'celesta' | 'bass';
}

export const CHRISTMAS_TRACKS: TrackMetadata[] = [
  {
    id: 'carol',
    title: '钟声颂歌',
    subtitle: 'Carol of the Bells · Celesta',
    bpm: 138,
  },
  {
    id: 'sugarplum',
    title: '糖果仙子舞曲',
    subtitle: 'Sugar Plum Fairy · Tchaikovsky',
    bpm: 112,
  },
  {
    id: 'silentnight',
    title: '平安夜八音盒',
    subtitle: 'Silent Night · Music Box',
    bpm: 96,
  },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Polyphonic scores for the 3 built-in Christmas classics (melody in Celesta register + warm harp bass).
 */
function buildScores(): Record<TrackId, { totalBeats: number; notes: ScoreNote[] }> {
  // 1. Carol of the Bells (G minor, 3/4, 24 beats loop)
  const carolNotes: ScoreNote[] = [];
  const ostinato = [
    { d: 0.0, m: 70, dur: 1.0, v: 0.85 }, // Bb4
    { d: 1.0, m: 69, dur: 0.5, v: 0.68 }, // A4
    { d: 1.5, m: 70, dur: 0.5, v: 0.76 }, // Bb4
    { d: 2.0, m: 67, dur: 1.0, v: 0.72 }, // G4
  ];
  for (let bar = 0; bar < 8; bar++) {
    const baseBeat = bar * 3;
    const octaveShift = bar >= 4 ? 12 : 0;
    for (const o of ostinato) {
      carolNotes.push({
        midi: o.m + octaveShift,
        beat: baseBeat + o.d,
        dur: o.dur,
        vel: o.v,
        voice: 'celesta',
      });
      if (bar >= 4) {
        // Counter-harmony third lower in second half
        carolNotes.push({
          midi: o.m - 3,
          beat: baseBeat + o.d,
          dur: o.dur,
          vel: o.v * 0.52,
          voice: 'celesta',
        });
      }
    }
    // Descending chromatic bass line G3 -> F3 -> Eb3 -> D3
    const bassCycle = [55, 53, 51, 50, 55, 53, 51, 50];
    carolNotes.push({
      midi: bassCycle[bar],
      beat: baseBeat,
      dur: 2.8,
      vel: 0.78,
      voice: 'bass',
    });
    carolNotes.push({
      midi: bassCycle[bar] + 7,
      beat: baseBeat + 1.5,
      dur: 1.4,
      vel: 0.52,
      voice: 'bass',
    });
  }

  // 2. Dance of the Sugar Plum Fairy (E minor, 4/4, 16 beats loop)
  const sugarNotes: ScoreNote[] = [
    // Pizzicato intro / bass pulse + iconic descending chromatic Celesta melody
    { midi: 52, beat: 0, dur: 0.8, vel: 0.75, voice: 'bass' },
    { midi: 59, beat: 1, dur: 0.8, vel: 0.62, voice: 'bass' },
    { midi: 79, beat: 2.0, dur: 0.5, vel: 0.88, voice: 'celesta' }, // G5
    { midi: 76, beat: 2.5, dur: 0.5, vel: 0.78, voice: 'celesta' }, // E5
    { midi: 79, beat: 3.0, dur: 1.0, vel: 0.92, voice: 'celesta' }, // G5
    { midi: 52, beat: 2.0, dur: 1.8, vel: 0.72, voice: 'bass' },

    { midi: 78, beat: 4.0, dur: 0.5, vel: 0.84, voice: 'celesta' }, // F#5
    { midi: 75, beat: 4.5, dur: 0.5, vel: 0.76, voice: 'celesta' }, // D#5
    { midi: 78, beat: 5.0, dur: 1.0, vel: 0.88, voice: 'celesta' }, // F#5
    { midi: 59, beat: 4.0, dur: 1.8, vel: 0.70, voice: 'bass' },

    { midi: 76, beat: 6.0, dur: 0.5, vel: 0.84, voice: 'celesta' }, // E5
    { midi: 75, beat: 6.5, dur: 0.5, vel: 0.80, voice: 'celesta' }, // D#5
    { midi: 76, beat: 7.0, dur: 0.5, vel: 0.85, voice: 'celesta' }, // E5
    { midi: 74, beat: 7.5, dur: 0.5, vel: 0.82, voice: 'celesta' }, // D5
    { midi: 52, beat: 6.0, dur: 1.8, vel: 0.74, voice: 'bass' },

    { midi: 73, beat: 8.0, dur: 0.5, vel: 0.84, voice: 'celesta' }, // C#5
    { midi: 72, beat: 8.5, dur: 0.5, vel: 0.84, voice: 'celesta' }, // C5
    { midi: 71, beat: 9.0, dur: 1.0, vel: 0.92, voice: 'celesta' }, // B4
    { midi: 57, beat: 8.0, dur: 1.8, vel: 0.72, voice: 'bass' },

    // Sparkling high octave answer
    { midi: 83, beat: 10.0, dur: 0.5, vel: 0.90, voice: 'celesta' }, // B5
    { midi: 79, beat: 10.5, dur: 0.5, vel: 0.80, voice: 'celesta' }, // G5
    { midi: 88, beat: 11.0, dur: 1.0, vel: 0.95, voice: 'celesta' }, // E6
    { midi: 52, beat: 10.0, dur: 1.8, vel: 0.75, voice: 'bass' },

    { midi: 86, beat: 12.0, dur: 0.5, vel: 0.86, voice: 'celesta' }, // D6
    { midi: 83, beat: 12.5, dur: 0.5, vel: 0.82, voice: 'celesta' }, // B5
    { midi: 81, beat: 13.0, dur: 0.5, vel: 0.80, voice: 'celesta' }, // A5
    { midi: 79, beat: 13.5, dur: 0.5, vel: 0.78, voice: 'celesta' }, // G5
    { midi: 55, beat: 12.0, dur: 1.8, vel: 0.72, voice: 'bass' },

    { midi: 78, beat: 14.0, dur: 0.75, vel: 0.85, voice: 'celesta' }, // F#5
    { midi: 75, beat: 14.75, dur: 0.25, vel: 0.74, voice: 'celesta' }, // D#5
    { midi: 76, beat: 15.0, dur: 1.0, vel: 0.92, voice: 'celesta' }, // E5
    { midi: 59, beat: 14.0, dur: 0.9, vel: 0.70, voice: 'bass' },
    { midi: 52, beat: 15.0, dur: 1.0, vel: 0.78, voice: 'bass' },
  ];

  // 3. Silent Night (C major, 3/4 gentle music-box waltz, 24 beats loop)
  const silentMelody: [number, number, number][] = [
    // [midi, beat, dur]
    [79, 0.0, 1.5], [81, 1.5, 0.5], [79, 2.0, 1.0], [76, 3.0, 3.0], // G5 A5 G5 | E5
    [79, 6.0, 1.5], [81, 7.5, 0.5], [79, 8.0, 1.0], [76, 9.0, 3.0], // G5 A5 G5 | E5
    [86, 12.0, 2.0], [86, 14.0, 1.0], [83, 15.0, 3.0],             // D6 D6 | B5
    [84, 18.0, 2.0], [84, 20.0, 1.0], [79, 21.0, 3.0],             // C6 C6 | G5
  ];
  const silentChords: [number, number, number][] = [
    [48, 55, 64], // C
    [48, 55, 64],
    [48, 55, 64],
    [48, 55, 64],
    [55, 62, 67], // G
    [55, 62, 67],
    [48, 55, 64], // C
    [48, 55, 64],
  ];
  const silentNotes: ScoreNote[] = [];
  for (const [m, b, d] of silentMelody) {
    silentNotes.push({ midi: m, beat: b, dur: d, vel: 0.88, voice: 'celesta' });
  }
  silentChords.forEach((triad, bar) => {
    const b = bar * 3;
    silentNotes.push({ midi: triad[0], beat: b, dur: 2.8, vel: 0.72, voice: 'bass' });
    silentNotes.push({ midi: triad[1], beat: b + 1.0, dur: 1.8, vel: 0.52, voice: 'celesta' });
    silentNotes.push({ midi: triad[2], beat: b + 2.0, dur: 1.2, vel: 0.50, voice: 'celesta' });
  });

  return {
    carol: { totalBeats: 24, notes: carolNotes },
    sugarplum: { totalBeats: 16, notes: sugarNotes },
    silentnight: { totalBeats: 24, notes: silentNotes },
  };
}

export interface ProceduralAudioEngine {
  isPlaying: () => boolean;
  isMutedSfx: () => boolean;
  getCurrentTrack: () => TrackId;
  togglePlay: () => Promise<boolean>;
  setTrack: (trackId: TrackId) => void;
  setMutedSfx: (muted: boolean) => void;
  playGlassClink: (isBell?: boolean, velocity?: number) => void;
  playWindChime: () => void;
  playLightSwitchSound: (isCosmic?: boolean) => void;
  getSpectrum: (elapsed: number) => AudioSpectrumData;
}

/**
 * Pure Web Audio API Multi-Track Celesta / Music-Box Synthesizer +
 * Procedural Stereo Convolution Reverb + Interactive Physical SFX + Real-Time FFT Analyzer.
 * Zero external audio files required!
 */
export function createProceduralAudioEngine(): ProceduralAudioEngine {
  const scores = buildScores();
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let dryBus: GainNode | null = null;
  let reverbConvolver: ConvolverNode | null = null;
  let wetGain: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let analyser: AnalyserNode | null = null;

  let playing = false;
  let mutedSfx = false;
  let currentTrack: TrackId = 'carol';

  // Lookahead scheduler state
  let schedulerTimer: number | null = null;
  let nextCycleAudioTime = 0;
  let scheduledUpToBeat = 0;
  let cycleStartTime = 0;

  const fftBins = new Uint8Array(128);
  const smoothedSpectrum: AudioSpectrumData = {
    bass: 0.22,
    lowMid: 0.20,
    highMid: 0.18,
    treble: 0.16,
    energy: 0.20,
    bins: fftBins,
  };

  /**
   * Generates a lush 2.2-second stereo algorithmic Hall/Salon Impulse Response AudioBuffer
   * with early timber reflections and exponentially decaying warm velvet tail.
   */
  const createReverbImpulseBuffer = (audioCtx: AudioContext): AudioBuffer => {
    const duration = 2.2;
    const sampleRate = audioCtx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = audioCtx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lpState = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const white = Math.random() * 2 - 1;
        // Progressive low-pass damping over decay tail (high frequencies absorb faster in wood rooms)
        const hfDamp = Math.max(0.08, 0.52 * Math.exp(-t * 1.4));
        lpState = lpState + hfDamp * (white - lpState);

        // Early room taps + smooth exponential hall tail
        const earlyTap =
          i === Math.floor(sampleRate * (0.019 + ch * 0.004)) ||
          i === Math.floor(sampleRate * (0.043 - ch * 0.005))
            ? 0.45
            : 0.0;
        const envelope = Math.pow(1 - t / duration, 2.65) * Math.exp(-t * 1.35);
        data[i] = lpState * envelope * 0.65 + earlyTap * white;
      }
    }
    return buffer;
  };

  const ensureContext = async (): Promise<AudioContext | null> => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctx) {
      ctx = new AudioCtx();

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.78;

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;

      analyser = ctx.createAnalyser();
      analyser.fftSize = 256; // 128 frequency bins
      analyser.smoothingTimeConstant = 0.76;

      dryBus = ctx.createGain();
      dryBus.gain.value = 0.76;

      reverbConvolver = ctx.createConvolver();
      reverbConvolver.buffer = createReverbImpulseBuffer(ctx);

      wetGain = ctx.createGain();
      wetGain.gain.value = 0.42;

      // Routing: Voices -> dryBus & reverbConvolver -> compressor -> analyser -> masterGain -> destination
      dryBus.connect(compressor);
      reverbConvolver.connect(wetGain);
      wetGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(masterGain);
      masterGain.connect(ctx.destination);
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore if autoplay blocked until explicit user click
      }
    }
    return ctx;
  };

  /**
   * Synthesizes a single realistic Celesta / Music-Box bell note or warm harp bass note
   * scheduled at exact hardware audio clock time `when`.
   */
  const scheduleSynthVoice = (
    audioCtx: AudioContext,
    note: ScoreNote,
    when: number,
    beatSec: number
  ) => {
    if (!dryBus || !reverbConvolver) return;

    const freq = midiToFreq(note.midi);
    const durSec = Math.max(0.18, note.dur * beatSec);

    if (note.voice === 'celesta') {
      const voiceGain = audioCtx.createGain();
      const panner = audioCtx.createStereoPanner();
      panner.pan.value = Math.max(-0.55, Math.min(0.55, ((note.midi - 74) / 18) * 0.45));

      // Warm wooden soundboard resonance filter
      const bodyFilter = audioCtx.createBiquadFilter();
      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(5200, when);
      bodyFilter.frequency.exponentialRampToValueAtTime(2100, when + durSec + 0.6);

      // 1. Fundamental bell tone
      const osc1 = audioCtx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, when);

      // 2. Octave crystalline harmonic
      const osc2 = audioCtx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2.0, when);
      const osc2Gain = audioCtx.createGain();
      osc2Gain.gain.setValueAtTime(0.24 * note.vel, when);
      osc2Gain.gain.exponentialRampToValueAtTime(0.001, when + Math.min(0.55, durSec * 0.8));

      // 3. Inharmonic steel-plate / music-box tine strike transient (~5.41x fundamental)
      const oscStrike = audioCtx.createOscillator();
      oscStrike.type = 'sine';
      oscStrike.frequency.setValueAtTime(freq * 5.41, when);
      const strikeGain = audioCtx.createGain();
      strikeGain.gain.setValueAtTime(0.16 * note.vel, when);
      strikeGain.gain.exponentialRampToValueAtTime(0.0005, when + 0.075);

      const peakAmp = 0.20 * note.vel;
      voiceGain.gain.setValueAtTime(0.0001, when);
      voiceGain.gain.linearRampToValueAtTime(peakAmp, when + 0.005);
      voiceGain.gain.exponentialRampToValueAtTime(0.0008, when + durSec + 0.85);

      osc1.connect(voiceGain);
      osc2.connect(osc2Gain);
      osc2Gain.connect(voiceGain);
      oscStrike.connect(strikeGain);
      strikeGain.connect(voiceGain);

      voiceGain.connect(bodyFilter);
      bodyFilter.connect(panner);
      panner.connect(dryBus);
      panner.connect(reverbConvolver);

      const stopAt = when + durSec + 0.92;
      osc1.start(when);
      osc2.start(when);
      oscStrike.start(when);
      osc1.stop(stopAt);
      osc2.stop(stopAt);
      oscStrike.stop(when + 0.09);
    } else {
      // Warm Harp / Music-Box Bass Resonance driving lower-band FFT visualization
      const bassOsc = audioCtx.createOscillator();
      bassOsc.type = 'triangle';
      bassOsc.frequency.setValueAtTime(freq, when);

      const subOsc = audioCtx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(freq * 0.5, when);

      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(680, when);
      lp.frequency.exponentialRampToValueAtTime(240, when + durSec + 0.3);

      const bGain = audioCtx.createGain();
      const peak = 0.24 * note.vel;
      bGain.gain.setValueAtTime(0.0001, when);
      bGain.gain.linearRampToValueAtTime(peak, when + 0.016);
      bGain.gain.exponentialRampToValueAtTime(0.001, when + durSec + 0.35);

      bassOsc.connect(lp);
      subOsc.connect(lp);
      lp.connect(bGain);
      bGain.connect(dryBus);
      bGain.connect(reverbConvolver);

      const stopAt = when + durSec + 0.42;
      bassOsc.start(when);
      subOsc.start(when);
      bassOsc.stop(stopAt);
      subOsc.stop(stopAt);
    }
  };

  const runSchedulerTick = () => {
    if (!playing || !ctx) return;
    const trackMeta = CHRISTMAS_TRACKS.find((t) => t.id === currentTrack)!;
    const score = scores[currentTrack];
    const beatSec = 60 / trackMeta.bpm;
    const lookaheadSec = 0.22;
    const horizonTime = ctx.currentTime + lookaheadSec;

    while (true) {
      const currentBeatHorizon = (horizonTime - cycleStartTime) / beatSec;
      for (const n of score.notes) {
        if (n.beat >= scheduledUpToBeat && n.beat < Math.min(score.totalBeats, currentBeatHorizon)) {
          const noteTime = Math.max(ctx.currentTime + 0.005, cycleStartTime + n.beat * beatSec);
          scheduleSynthVoice(ctx, n, noteTime, beatSec);
        }
      }

      if (currentBeatHorizon >= score.totalBeats) {
        // Advance seamlessly into next loop bar
        cycleStartTime += score.totalBeats * beatSec;
        nextCycleAudioTime = cycleStartTime;
        void nextCycleAudioTime;
        scheduledUpToBeat = 0;
      } else {
        scheduledUpToBeat = currentBeatHorizon;
        break;
      }
    }
  };

  const startPlayback = async (): Promise<boolean> => {
    const audioCtx = await ensureContext();
    if (!audioCtx) return false;

    playing = true;
    cycleStartTime = audioCtx.currentTime + 0.04;
    scheduledUpToBeat = 0;
    if (schedulerTimer !== null) clearInterval(schedulerTimer);
    runSchedulerTick();
    schedulerTimer = window.setInterval(runSchedulerTick, 75);
    return true;
  };

  const stopPlayback = () => {
    playing = false;
    if (schedulerTimer !== null) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  };

  const togglePlay = async (): Promise<boolean> => {
    if (playing) {
      stopPlayback();
      return false;
    }
    return startPlayback();
  };

  const setTrack = (trackId: TrackId) => {
    if (currentTrack === trackId) return;
    currentTrack = trackId;
    if (playing && ctx) {
      cycleStartTime = ctx.currentTime + 0.05;
      scheduledUpToBeat = 0;
    }
  };

  /**
   * Procedural Blown-Glass Bauble Clink / Heritage Brass Bell Overtones
   */
  const playGlassClink = (isBell = false, velocity = 1.0) => {
    if (mutedSfx) return;
    void ensureContext().then((audioCtx) => {
      if (!audioCtx || audioCtx.state !== 'running' || !dryBus || !reverbConvolver) return;
      const now = audioCtx.currentTime;
      const jitter = 0.94 + Math.random() * 0.14;
      const partials = isBell
        ? [1180 * jitter, 2385 * jitter, 3690 * jitter]
        : [2540 * jitter, 4120 * jitter, 6380 * jitter];
      const decay = isBell ? 0.85 : 0.36;

      partials.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        const g = audioCtx.createGain();
        const amp = (0.12 / (idx + 1)) * Math.min(1.2, velocity);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0005, now + decay / (1 + idx * 0.35));

        osc.connect(g);
        g.connect(dryBus!);
        g.connect(reverbConvolver!);
        osc.start(now);
        osc.stop(now + decay + 0.05);
      });
    });
  };

  /**
   * Procedural Pentatonic Crystalline Wind-Chime Arpeggio (Gift Unboxing / Hanging Wish Ornament)
   */
  const playWindChime = () => {
    if (mutedSfx) return;
    void ensureContext().then((audioCtx) => {
      if (!audioCtx || audioCtx.state !== 'running' || !dryBus || !reverbConvolver) return;
      const base = audioCtx.currentTime;
      const chimeMidis = [84, 86, 88, 91, 93, 96]; // C6 D6 E6 G6 A6 C7

      chimeMidis.forEach((midi, i) => {
        const t = base + i * 0.048;
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToFreq(midi), t);

        const pan = audioCtx.createStereoPanner();
        pan.pan.value = (i % 2 === 0 ? -1 : 1) * 0.42;

        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.085, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0006, t + 0.72);

        osc.connect(g);
        g.connect(pan);
        pan.connect(dryBus!);
        pan.connect(reverbConvolver!);
        osc.start(t);
        osc.stop(t + 0.78);
      });
    });
  };

  /**
   * Subtle Tactile Electrical Relay Click & Warm Harmonic Hum (Switching Lights / Galaxy Morph)
   */
  const playLightSwitchSound = (isCosmic = false) => {
    if (mutedSfx) return;
    void ensureContext().then((audioCtx) => {
      if (!audioCtx || audioCtx.state !== 'running' || !dryBus || !reverbConvolver) return;
      const now = audioCtx.currentTime;

      // Crisp warm electrical switch transient + harmonic shimmer
      const osc = audioCtx.createOscillator();
      osc.type = isCosmic ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(isCosmic ? 260 : 180, now);
      osc.frequency.exponentialRampToValueAtTime(isCosmic ? 660 : 360, now + (isCosmic ? 0.48 : 0.11));

      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isCosmic ? 0.09 : 0.07, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, now + (isCosmic ? 0.52 : 0.14));

      osc.connect(g);
      g.connect(dryBus!);
      if (isCosmic) g.connect(reverbConvolver!);
      osc.start(now);
      osc.stop(now + (isCosmic ? 0.56 : 0.16));
    });
  };

  /**
   * Real-time zero-GC FFT spectrum analyzer driving tree light tiers & UI visualizer bars.
   */
  const getSpectrum = (elapsed: number): AudioSpectrumData => {
    if (playing && analyser && ctx && ctx.state === 'running') {
      analyser.getByteFrequencyData(fftBins);

      const avgRange = (start: number, end: number): number => {
        let sum = 0;
        for (let i = start; i <= end; i++) {
          sum += fftBins[i];
        }
        return sum / ((end - start + 1) * 255);
      };

      const rawBass = Math.min(1.0, avgRange(1, 5) * 1.45);
      const rawLowMid = Math.min(1.0, avgRange(6, 15) * 1.65);
      const rawHighMid = Math.min(1.0, avgRange(16, 36) * 1.95);
      const rawTreble = Math.min(1.0, avgRange(37, 76) * 2.35);

      smoothedSpectrum.bass = smoothedSpectrum.bass * 0.65 + rawBass * 0.35;
      smoothedSpectrum.lowMid = smoothedSpectrum.lowMid * 0.65 + rawLowMid * 0.35;
      smoothedSpectrum.highMid = smoothedSpectrum.highMid * 0.65 + rawHighMid * 0.35;
      smoothedSpectrum.treble = smoothedSpectrum.treble * 0.65 + rawTreble * 0.35;
      smoothedSpectrum.energy =
        (smoothedSpectrum.bass +
          smoothedSpectrum.lowMid +
          smoothedSpectrum.highMid +
          smoothedSpectrum.treble) *
        0.25;
      return smoothedSpectrum;
    }

    // Gentle organic idle breathing curve when music is paused
    smoothedSpectrum.bass = 0.22 + 0.10 * Math.sin(elapsed * 1.5);
    smoothedSpectrum.lowMid = 0.20 + 0.09 * Math.sin(elapsed * 2.0 + 0.9);
    smoothedSpectrum.highMid = 0.18 + 0.09 * Math.sin(elapsed * 2.6 + 1.8);
    smoothedSpectrum.treble = 0.16 + 0.10 * Math.sin(elapsed * 3.3 + 2.7);
    smoothedSpectrum.energy =
      (smoothedSpectrum.bass +
        smoothedSpectrum.lowMid +
        smoothedSpectrum.highMid +
        smoothedSpectrum.treble) *
      0.25;

    for (let i = 0; i < 16; i++) {
      fftBins[i] = Math.round(
        (0.16 + 0.12 * Math.sin(elapsed * 2.2 + i * 0.45)) * 255
      );
    }

    return smoothedSpectrum;
  };

  return {
    isPlaying: () => playing,
    isMutedSfx: () => mutedSfx,
    getCurrentTrack: () => currentTrack,
    togglePlay,
    setTrack,
    setMutedSfx: (m) => {
      mutedSfx = m;
    },
    playGlassClink,
    playWindChime,
    playLightSwitchSound,
    getSpectrum,
  };
}
