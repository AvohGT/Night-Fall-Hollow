import type { AnimalKind, WeatherType, ZombieVariant } from '../../shared/types.ts';

export type MusicMood = 'lobby' | 'day' | 'night' | 'boss' | 'cave' | 'paused';

export interface MusicSituation {
  inLobby: boolean;
  paused: boolean;
  isBoss: boolean;
  isNight: boolean;
  inCave: boolean;
  weather: WeatherType;
  onWater: boolean;
}

interface TrackArrangement {
  id: string;
  tempoMs: number;
  totalSteps: number;
  barRepeats: number;
  scale: number[];
  chords: number[][];
  melodyA: number[];
  melodyB: number[];
  arpPattern: number[];
  bridgeShift: number;
  drums: boolean;
  intense: boolean;
  tags: Array<'lobby' | 'day' | 'night' | 'cave' | 'storm' | 'rain' | 'snow' | 'water' | 'boss'>;
}

const TEN_MINUTES_MS = 10 * 60 * 1000;

// Pool of 6 distinct ~2:30 compositions sharing the exact same acoustic/folk instruments
const TRACK_POOL: TrackArrangement[] = [
  {
    id: 'hearthlight',
    // 0: Warm Hearth & Campfire (Am - F - C - G, ~149.8s)
    tempoMs: 780,
    totalSteps: 192,
    barRepeats: 1,
    scale: [220, 246.94, 261.63, 293.66, 329.63, 392, 440, 523.25],
    chords: [
      [110, 164.81, 220, 261.63],
      [87.31, 130.81, 174.61, 220],
      [130.81, 196, 261.63, 329.63],
      [98, 146.83, 196, 246.94],
    ],
    melodyA: [0, 2, 4, 5, 6, 5, 4, 3, 2, 4, 5, 4, 3, 2, 1, 0],
    melodyB: [4, -1, 6, 5, 4, 2, 3, -1, 5, 6, 7, 6, 5, 4, 2, -1],
    arpPattern: [0, 2, 1, 3, 2, 1, 3, 2],
    bridgeShift: 1.12246,
    drums: false,
    intense: false,
    tags: ['lobby', 'day'],
  },
  {
    id: 'sunlit_meadow',
    // 1: Sunlit Timberland (C - G - Am - F, ~149.8s)
    tempoMs: 780,
    totalSteps: 192,
    barRepeats: 1,
    scale: [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25],
    chords: [
      [130.81, 196, 261.63, 329.63],
      [98, 146.83, 196, 246.94],
      [110, 164.81, 220, 261.63],
      [87.31, 130.81, 174.61, 220],
    ],
    melodyA: [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 2, 1, 2, 0, -1],
    melodyB: [2, 3, 5, -1, 4, 3, 2, 1, 3, 4, 6, 5, 4, 3, 2, -1],
    arpPattern: [0, 1, 2, 3, 2, 1, 2, 3],
    bridgeShift: 1.3348,
    drums: true,
    intense: false,
    tags: ['day', 'lobby'],
  },
  {
    id: 'misty_voyage',
    // 2: Rolling Tides & Rain Horizon (F - Dm - Bb - C, ~151.2s)
    tempoMs: 750,
    totalSteps: 202,
    barRepeats: 1,
    scale: [174.61, 196, 220, 233.08, 261.63, 293.66, 329.63, 349.23],
    chords: [
      [87.31, 130.81, 174.61, 220],
      [73.42, 110, 146.83, 174.61],
      [116.54, 146.83, 174.61, 233.08],
      [130.81, 164.81, 196, 233.08],
    ],
    melodyA: [0, 2, 4, 3, 2, 1, 0, 2, 4, 6, 5, 4, 2, 1, 0, -1],
    melodyB: [4, 5, 7, 5, 4, 2, 3, -1, 2, 4, 5, 6, 4, 2, 1, -1],
    arpPattern: [0, 2, 3, 2, 1, 2, 3, 1],
    bridgeShift: 1.12246,
    drums: true,
    intense: false,
    tags: ['water', 'rain', 'snow', 'day'],
  },
  {
    id: 'twilight_watch',
    // 3: Nocturnal Canopy (Gm - Eb - Cm - D, ~147.8s)
    tempoMs: 770,
    totalSteps: 192,
    barRepeats: 1,
    scale: [196, 220, 233.08, 261.63, 293.66, 311.13, 349.23, 392],
    chords: [
      [98, 146.83, 196, 233.08],
      [77.78, 116.54, 155.56, 196],
      [130.81, 155.56, 196, 261.63],
      [73.42, 110, 146.83, 185],
    ],
    melodyA: [0, 1, 2, 4, 3, 2, 0, -1, 2, 4, 5, 4, 2, 1, 0, -1],
    melodyB: [4, -1, 5, 4, 2, 3, 2, -1, 6, 5, 4, 2, 1, -1, 0, -1],
    arpPattern: [0, 2, 3, 1, 2, 0, 3, 1],
    bridgeShift: 0.8909,
    drums: true,
    intense: false,
    tags: ['night', 'rain', 'snow'],
  },
  {
    id: 'hollow_echoes',
    // 4: Subterranean Crystal & Winter Frost (Em - C - Am - Bm, ~151.7s)
    tempoMs: 790,
    totalSteps: 192,
    barRepeats: 1,
    scale: [164.81, 185, 196, 220, 246.94, 261.63, 293.66, 329.63],
    chords: [
      [82.41, 123.47, 164.81, 196],
      [130.81, 164.81, 196, 246.94],
      [110, 146.83, 164.81, 220],
      [123.47, 146.83, 185, 246.94],
    ],
    melodyA: [0, -1, 2, 4, 6, 4, 2, 1, 0, 2, 3, 4, 2, -1, 1, 0],
    melodyB: [7, -1, 6, 4, 5, 4, 2, -1, 4, 3, 2, 1, 2, -1, 0, -1],
    arpPattern: [0, 3, 1, 2, 0, 2, 3, 1],
    bridgeShift: 1.1892,
    drums: false,
    intense: false,
    tags: ['cave', 'snow', 'night'],
  },
  {
    id: 'storm_bastion',
    // 5: Storm & Boss Encounter Hymn (Dm - Bb - Gm - A, ~149.8s)
    tempoMs: 390,
    totalSteps: 384,
    barRepeats: 2,
    scale: [146.83, 164.81, 174.61, 196, 220, 233.08, 261.63, 293.66],
    chords: [
      [73.42, 110, 146.83, 174.61],
      [116.54, 146.83, 174.61, 220],
      [98, 116.54, 146.83, 196],
      [110, 138.59, 164.81, 220],
    ],
    melodyA: [0, 0, 4, 3, 0, 2, 4, 6, 5, 4, 3, 2, 4, 2, 1, 0],
    melodyB: [7, -1, 6, 5, 4, 5, 6, 7, 4, 5, 6, 4, 3, 2, 1, 0],
    arpPattern: [0, 2, 1, 2, 3, 2, 1, 2],
    bridgeShift: 1.12246,
    drums: true,
    intense: true,
    tags: ['boss', 'storm', 'night'],
  },
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private musicMaster: GainNode | null = null;
  private musicTimer: number | null = null;
  private cooldownTimer: number | null = null;
  private musicStep = 0;
  private currentTrackIndex = -1;
  private lastTrackIndex = -1;
  private cooldownUntil = 0;
  private situation: MusicSituation = {
    inLobby: true,
    paused: false,
    isBoss: false,
    isNight: false,
    inCave: false,
    weather: 'clear',
    onWater: false,
  };
  private noiseBuffer: AudioBuffer | null = null;

  public muted = false;
  public musicMuted = false;

  private getOrCreateContext(): AudioContext | null {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.musicMaster) {
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 3.5;
      this.musicMaster = this.ctx.createGain();
      this.musicMaster.gain.value = this.musicMuted ? 0 : 0.085;
      this.musicMaster.connect(comp);
      comp.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    return this.getOrCreateContext();
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public unlock(): void {
    const ctx = this.getOrCreateContext();
    if (ctx && !this.musicMuted && this.musicTimer === null && this.cooldownTimer === null) {
      this.tryStartNextTrack();
    }
  }

  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    if (this.musicMaster && this.ctx) {
      this.musicMaster.gain.setTargetAtTime(muted ? 0 : 0.085, this.ctx.currentTime, 0.12);
    }
    if (!muted && this.ctx && this.musicTimer === null && this.cooldownTimer === null) {
      this.tryStartNextTrack();
    }
  }

  public setMusicSituation(next: Partial<MusicSituation>): void {
    const wasInLobby = this.situation.inLobby;
    Object.assign(this.situation, next);
    // When first entering the world from lobby while a lobby track or idle cooldown isn't blocking, evaluate start
    if (wasInLobby && next.inLobby === false && this.ctx && !this.musicMuted) {
      if (this.musicTimer === null && Date.now() >= this.cooldownUntil) {
        this.tryStartNextTrack();
      }
    }
  }

  public setMusicMood(mood: MusicMood): void {
    if (mood === 'paused') {
      this.setMusicSituation({ paused: true });
    } else if (mood === 'lobby') {
      this.setMusicSituation({ inLobby: true, paused: false, isBoss: false });
    } else {
      this.setMusicSituation({
        inLobby: false,
        paused: false,
        isBoss: mood === 'boss',
        isNight: mood === 'night',
        inCave: mood === 'cave',
      });
    }
  }

  private pickTrackForSituation(): number {
    const s = this.situation;
    const desiredTag: TrackArrangement['tags'][number] = s.inLobby
      ? 'lobby'
      : s.isBoss
        ? 'boss'
        : s.weather === 'storm'
          ? 'storm'
          : s.inCave
            ? 'cave'
            : s.weather === 'snow'
              ? 'snow'
              : s.onWater
                ? 'water'
                : s.weather === 'rain'
                  ? 'rain'
                  : s.isNight
                    ? 'night'
                    : 'day';

    // Prefer tracks matching the current situation AND never repeat the last played track
    const matching = TRACK_POOL
      .map((t, idx) => ({ t, idx }))
      .filter(({ t, idx }) => idx !== this.lastTrackIndex && t.tags.includes(desiredTag));

    if (matching.length > 0) {
      return matching[Math.floor(Math.random() * matching.length)].idx;
    }

    const fallback = TRACK_POOL.map((_, idx) => idx).filter((idx) => idx !== this.lastTrackIndex);
    return fallback[Math.floor(Math.random() * fallback.length)] ?? 0;
  }

  private tryStartNextTrack(): void {
    if (this.musicTimer !== null) return;
    const nowMs = Date.now();
    if (nowMs < this.cooldownUntil) {
      if (this.cooldownTimer === null) {
        const waitMs = Math.max(500, this.cooldownUntil - nowMs);
        this.cooldownTimer = window.setTimeout(() => {
          this.cooldownTimer = null;
          this.tryStartNextTrack();
        }, waitMs);
      }
      return;
    }
    this.currentTrackIndex = this.pickTrackForSituation();
    this.musicStep = 0;
    this.startTrackPlayback();
  }

  private playMusicHarp(ctx: AudioContext, now: number, freq: number, vol: number, dur: number): void {
    if (!this.musicMaster) return;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, now);
    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.18, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    overtone.connect(overGain);
    overGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMaster);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.04);
    overtone.stop(now + dur + 0.04);
  }

  private playMusicStringsPad(ctx: AudioContext, now: number, chord: number[], vol: number, dur: number): void {
    if (!this.musicMaster) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(760, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + Math.min(0.65, dur * 0.25));
    gain.gain.setTargetAtTime(0.0001, now + dur * 0.72, dur * 0.2);
    filter.connect(gain);
    gain.connect(this.musicMaster);

    for (const f of chord.slice(0, 3)) {
      for (const detune of [-5, 5]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        osc.detune.setValueAtTime(detune, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + dur + 0.25);
      }
    }
  }

  private playMusicFlute(ctx: AudioContext, now: number, freq: number, vol: number, dur: number): void {
    if (!this.musicMaster) return;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.1, now);
    lfoGain.gain.setValueAtTime(3.2, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMaster);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.05);
    lfo.stop(now + dur + 0.05);
  }

  private playMusicMarimba(ctx: AudioContext, now: number, freq: number, vol: number): void {
    if (!this.musicMaster) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 2, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    osc.connect(gain);
    gain.connect(this.musicMaster);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  private playMusicBass(ctx: AudioContext, now: number, freq: number, vol: number, dur: number, saw = false): void {
    if (!this.musicMaster) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = saw ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(saw ? 420 : 280, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicMaster);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  private playMusicDrum(ctx: AudioContext, now: number, isKick: boolean, vol: number): void {
    if (!this.musicMaster) return;
    if (isKick) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(108, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.musicMaster);
      osc.start(now);
      osc.stop(now + 0.2);
    } else {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2400, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol * 0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicMaster);
      noise.start(now);
      noise.stop(now + 0.1);
    }
  }

  private startTrackPlayback(): void {
    if (this.musicTimer !== null || this.currentTrackIndex < 0) return;

    const scheduleNext = () => {
      if (this.musicMuted || !this.ctx || !this.musicMaster || this.situation.paused) {
        this.musicTimer = window.setTimeout(scheduleNext, 600);
        return;
      }
      if (this.ctx.state !== 'running') {
        this.musicTimer = window.setTimeout(scheduleNext, 600);
        return;
      }

      const arr = TRACK_POOL[this.currentTrackIndex] ?? TRACK_POOL[0];
      if (this.musicStep >= arr.totalSteps) {
        // Track finished! Stop playback, wait 10 minutes, then pick a different situational track.
        this.musicTimer = null;
        this.lastTrackIndex = this.currentTrackIndex;
        this.currentTrackIndex = -1;
        this.musicStep = 0;
        this.cooldownUntil = Date.now() + TEN_MINUTES_MS;
        this.cooldownTimer = window.setTimeout(() => {
          this.cooldownTimer = null;
          this.tryStartNextTrack();
        }, TEN_MINUTES_MS);
        return;
      }

      const now = this.ctx.currentTime;
      const stepIdx = this.musicStep;
      this.musicStep += 1;

      const sectionSize = Math.floor(arr.totalSteps / 6);
      const section = Math.min(5, Math.floor(stepIdx / sectionSize));
      const stepDur = arr.tempoMs / 1000;
      const phraseStep = Math.floor(stepIdx / arr.barRepeats);
      const chordIndex = Math.floor(phraseStep / 8) % arr.chords.length;
      const chord = arr.chords[chordIndex];
      const shift = section === 3 ? arr.bridgeShift : 1.0;

      // 1. Strings / Warm Pad every 8 steps (bar downbeat)
      if (stepIdx % (8 * arr.barRepeats) === 0) {
        const shiftedChord = chord.map((f) => f * shift);
        const padVol = section === 4 ? 0.12 : section === 0 || section === 5 ? 0.065 : 0.09;
        this.playMusicStringsPad(this.ctx, now, shiftedChord, padVol, stepDur * 7.5 * arr.barRepeats);
      }

      // 2. Deep Bass on bar downbeats & half-bar syncopation
      const bassStep = stepIdx % (8 * arr.barRepeats);
      if (bassStep === 0 || (arr.intense && bassStep % 4 === 0) || (section >= 2 && bassStep === 4 * arr.barRepeats)) {
        const root = chord[0] * shift;
        const bassNote = bassStep === 0 ? root : root * 1.498;
        this.playMusicBass(this.ctx, now, bassNote, arr.intense ? 0.32 : 0.26, stepDur * 3.2, arr.intense);
      }

      // 3. Acoustic Harp / Pluck primary melody (Sections 0, 1, 3, 4, 5)
      if (section !== 2 || stepIdx % 2 === 0) {
        const melIdx = arr.melodyA[phraseStep % arr.melodyA.length];
        if (melIdx >= 0 && stepIdx % arr.barRepeats === 0) {
          const noteFreq = arr.scale[melIdx % arr.scale.length] * shift;
          this.playMusicHarp(this.ctx, now, noteFreq, section === 0 ? 0.2 : 0.24, Math.min(1.4, stepDur * 1.7));
        }
      }

      // 4. Woodwind Flute Lead with Vibrato (Sections 2, 3, 4, 5)
      if (section >= 2 && stepIdx % arr.barRepeats === 0) {
        const fluteIdx = arr.melodyB[phraseStep % arr.melodyB.length];
        if (fluteIdx >= 0) {
          const octaveBoost = section === 4 ? 2 : 1;
          const fluteFreq = arr.scale[fluteIdx % arr.scale.length] * shift * octaveBoost;
          const fluteVol = section === 4 ? 0.18 : section === 5 ? 0.12 : 0.15;
          this.playMusicFlute(this.ctx, now, fluteFreq, fluteVol, Math.min(1.6, stepDur * 1.9));
        }
      }

      // 5. Wooden Marimba / Kalimba Shimmer Arpeggio (Sections 1, 3, 4)
      if ((section === 1 || section === 3 || section === 4) && stepIdx % 2 === 1) {
        const toneIdx = arr.arpPattern[stepIdx % arr.arpPattern.length];
        const marimbaFreq = chord[toneIdx % chord.length] * shift * 1.0;
        this.playMusicMarimba(this.ctx, now, marimbaFreq, section === 4 ? 0.11 : 0.08);
      }

      // 6. Frame Drum & Brush Shaker Percussion (Sections 2, 3, 4 when enabled)
      if (arr.drums && section >= 2 && section <= 4) {
        const beatPos = stepIdx % 8;
        if (beatPos === 0 || (arr.intense && (beatPos === 3 || beatPos === 4 || beatPos === 6))) {
          this.playMusicDrum(this.ctx, now, true, arr.intense ? 0.24 : 0.15);
        } else if (beatPos === 2 || beatPos === 6 || (section === 4 && beatPos % 2 === 1)) {
          this.playMusicDrum(this.ctx, now, false, arr.intense ? 0.16 : 0.1);
        }
      }

      this.musicTimer = window.setTimeout(scheduleNext, arr.tempoMs);
    };

    this.musicTimer = window.setTimeout(scheduleNext, 250);
  }

  public playFootstep(inCave: boolean, sprinting = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = inCave ? 135 : 85;
    osc.frequency.setValueAtTime(base + Math.random() * 22 + (sprinting ? 18 : 0), now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.08);

    gain.gain.setValueAtTime((inCave ? 0.065 : 0.045) * (sprinting ? 1.25 : 1), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playJump(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.12);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playLand(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playSwing(heavy = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 360 : 640, now);
    filter.frequency.exponentialRampToValueAtTime(150, now + 0.15);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.16);
  }

  public playHarvest(isMetalOrStone: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    if (isMetalOrStone) {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(920 + Math.random() * 220, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.18);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190 + Math.random() * 40, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.11);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    }
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playRangedShot(isRifle: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (isRifle) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.2);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.22);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    }
  }

  public playHitConfirm(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.1);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playHurt(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.18);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playShieldBlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Metallic/timber ring + thud
    [520, 780].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.22);
      gain.gain.setValueAtTime(i === 0 ? 0.22 : 0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }

  public playCook(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2200, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.36);

    // Chime when done
    const osc = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now + 0.14);
    g2.gain.setValueAtTime(0.1, now + 0.14);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(g2);
    g2.connect(ctx.destination);
    osc.start(now + 0.14);
    osc.stop(now + 0.42);
  }

  public playEat(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.11, 0.22].forEach((offset) => {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(950 + Math.random() * 300, now + offset);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now + offset);
      noise.stop(now + offset + 0.085);
    });
  }

  public playCraft(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.15, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.15);
    });
  }

  public playDoorToggle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.linearRampToValueAtTime(195, now + 0.18);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playAnimalSound(kind: AnimalKind, hurt = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'chicken') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hurt ? 980 : 680, now);
      osc.frequency.exponentialRampToValueAtTime(hurt ? 520 : 880, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === 'deer') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hurt ? 520 : 340, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.22);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hurt ? 185 : 130, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.2);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playBreedChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.12, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.24);
    });
  }

  public playZombieGroan(variant: ZombieVariant): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const startFreq =
      variant === 'howler'
        ? 440
        : variant === 'spitter'
          ? 320
          : variant === 'golem' || variant.startsWith('boss')
            ? 85
            : 140;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.65, now + 0.32);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);

    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  public playBossSummon(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [110, 164.81].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.85);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.92);
    });
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.15, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.52);
    });
  }

  public playUiClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playBuildPlace(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.12);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playSplash(heavy = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 680 : 960, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + (heavy ? 0.36 : 0.2));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.22 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.38 : 0.22));
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.4);
  }

  public playSwimStroke(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.25);
  }

  public playBubble(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 290 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.9, now + 0.11);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playFishingCast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.25);
  }

  public playFishingBite(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 880].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);
      gain.gain.setValueAtTime(0.14, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.15);
    });
  }

  public playFishingCatch(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playSplash(false);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.065);
      gain.gain.setValueAtTime(0.13, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.24);
    });
  }

  public playOarRow(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(640, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.26);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.3);
  }

  public playVillagerGreet(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(0.11, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.17);
    });
  }

  public playThunder(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + 1.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 1.5);
  }
}

export const soundEngine = new SoundEngine();
