import {
  DJ_TRACKS,
  SLAP_SOUND_URL,
  type DjRtcSignalPayload,
  type DjState,
  type DjTrackInfo,
} from '@shared/index.ts';
import { LocalDjStreamer, type LocalFileLoaded } from './LocalDjStreamer.ts';

export type SfxKind =
  | 'pop'
  | 'key'
  | 'unlock'
  | 'cut'
  | 'slice'
  | 'feed'
  | 'smear'
  | 'throw'
  | 'hit'
  | 'slap'
  | 'gift_send'
  | 'gift_open'
  | 'bottle_spin'
  | 'bottle_land'
  | 'drink'
  | 'smoke'
  | 'spill'
  | 'slip'
  | 'toilet_flush'
  | 'eat'
  | 'finale';

export interface AudioSettings {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  muted: boolean;
}

/**
 * Synchronized local party audio engine:
 * - Plays build-time discovered tracks from client/public/assets/media/dj/
 * - Falls back cleanly to built-in synthesized Web Audio loops + uploaded anthem
 * - Guards against rapid track switches, autoplay restrictions, and missing/broken audio files
 * - Independent musicVolume (with spatial DJ distance attenuation), sfxVolume, and mute settings
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private slapAudioEl: HTMLAudioElement | null = null;
  private currentAudioUrl: string | null = null;
  private playbackGeneration = 0;
  private synthTimer: ReturnType<typeof setInterval> | null = null;
  private rabbitBandTimers: ReturnType<typeof setTimeout>[] = [];
  private rabbitBandDucking = false;
  private synthStep = 0;
  private activeDjState: DjState | null = null;
  private serverOffsetMs = 0;
  private autoplayBlocked = false;
  private audioError: string | null = null;
  private settings: AudioSettings = {
    musicVolume: 0.65,
    sfxVolume: 0.75,
    muted: false,
  };
  private spatialGain = 1;
  private onAutoplayBlockedChange?: (blocked: boolean) => void;
  private onAudioErrorChange?: (error: string | null) => void;
  private readonly localStreamer = new LocalDjStreamer();

  setLocalPlayerId(playerId: string | null): void {
    this.localStreamer.setLocalPlayerId(playerId);
  }

  setRtcSignalSender(sendSignal: (payload: DjRtcSignalPayload) => void): void {
    this.localStreamer.setCallbacks({
      sendSignal,
      onAutoplayBlocked: (blocked) => this.setAutoplayBlocked(blocked),
      onError: (msg) => this.setAudioError(msg),
    });
  }

  handleDjRtcSignal(payload: DjRtcSignalPayload & { fromPlayerId: string }): void {
    this.localStreamer.handleRtcSignal(payload);
  }

  async loadLocalDjFile(file: File): Promise<LocalFileLoaded> {
    this.stopAllMusic();
    return this.localStreamer.loadLocalFile(file);
  }

  clearLocalDjFile(): void {
    this.localStreamer.clearAll();
  }

  setAutoplayListener(listener: (blocked: boolean) => void): void {
    this.onAutoplayBlockedChange = listener;
  }

  setAudioErrorListener(listener: (error: string | null) => void): void {
    this.onAudioErrorChange = listener;
  }

  getAudioError(): string | null {
    return this.audioError;
  }

  private setAudioError(message: string | null): void {
    if (this.audioError !== message) {
      this.audioError = message;
      this.onAudioErrorChange?.(message);
    }
  }

  setServerClockOffset(offsetMs: number): void {
    if (Number.isFinite(offsetMs)) {
      this.serverOffsetMs = offsetMs;
    }
  }

  private setAutoplayBlocked(blocked: boolean): void {
    if (this.autoplayBlocked !== blocked) {
      this.autoplayBlocked = blocked;
      this.onAutoplayBlockedChange?.(blocked);
    }
  }

  isAutoplayBlocked(): boolean {
    return this.autoplayBlocked;
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<AudioSettings>): void {
    this.settings = {
      musicVolume: Math.max(0, Math.min(1, partial.musicVolume ?? this.settings.musicVolume)),
      sfxVolume: Math.max(0, Math.min(1, partial.sfxVolume ?? this.settings.sfxVolume)),
      muted: partial.muted ?? this.settings.muted,
    };
    this.applyVolumeGains();
  }

  setSpatialDistanceGain(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 1));
    if (Math.abs(clamped - this.spatialGain) < 0.01) {
      return;
    }
    this.spatialGain = clamped;
    this.applyVolumeGains();
  }

  getSpatialGain(): number {
    return this.spatialGain;
  }

  private applyVolumeGains(): void {
    const duckFactor = this.rabbitBandDucking ? 0.18 : 1;
    const effectiveMusic = this.settings.muted
      ? 0
      : this.settings.musicVolume * this.spatialGain * duckFactor;
    const effectiveSfx = this.settings.muted ? 0 : this.settings.sfxVolume;

    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(effectiveMusic * 0.42, this.ctx.currentTime, 0.08);
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(effectiveSfx * 0.55, this.ctx.currentTime, 0.02);
    }
    if (this.audioEl) {
      this.audioEl.volume = Math.max(0, Math.min(1, effectiveMusic * 0.85));
      this.audioEl.muted = this.settings.muted;
    }
    if (this.slapAudioEl) {
      this.slapAudioEl.volume = Math.max(0, Math.min(1, effectiveSfx));
      this.slapAudioEl.muted = this.settings.muted;
    }
    this.localStreamer.setVolume(effectiveMusic, this.settings.muted);
  }

  private ensureSlapAudioElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.slapAudioEl) {
      try {
        const el = new Audio(SLAP_SOUND_URL);
        el.preload = 'auto';
        el.volume = this.settings.muted ? 0 : Math.max(0, Math.min(1, this.settings.sfxVolume));
        el.muted = this.settings.muted;
        this.slapAudioEl = el;
      } catch {
        return null;
      }
    }
    return this.slapAudioEl;
  }

  private playSlapAudio(): boolean {
    const el = this.ensureSlapAudioElement();
    if (!el) return false;
    try {
      el.volume = this.settings.muted ? 0 : Math.max(0, Math.min(1, this.settings.sfxVolume));
      el.muted = this.settings.muted;
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay or transient decode error: safely ignore
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.musicGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.musicGain.connect(this.ctx.destination);
        this.sfxGain.connect(this.ctx.destination);
        this.applyVolumeGains();
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  private ensureAudioElement(url: string): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      try {
        const el = new Audio();
        el.loop = true;
        el.preload = 'metadata';
        el.crossOrigin = 'anonymous';
        this.audioEl = el;
      } catch {
        return null;
      }
    }

    if (this.currentAudioUrl !== url) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
      this.currentAudioUrl = url;
      this.audioEl.src = url;
      this.audioEl.load();
    }
    this.applyVolumeGains();
    return this.audioEl;
  }

  /**
   * Called on the first user pointer/keyboard gesture to unlock Web Audio & HTML5 audio.
   */
  unlock(): void {
    this.ensureSlapAudioElement();
    this.localStreamer.tryResumeOnUnlock();
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          this.setAutoplayBlocked(false);
          if (this.activeDjState?.isPlaying) {
            this.applyDjPlayback();
          }
        })
        .catch(() => {
          this.setAutoplayBlocked(true);
        });
    } else if (ctx && ctx.state === 'running') {
      this.setAutoplayBlocked(false);
      if (this.activeDjState?.isPlaying) {
        this.applyDjPlayback();
      }
    }
  }

  syncDjState(state: DjState): void {
    const prev = this.activeDjState;
    if (prev && state.revision < prev.revision) {
      return;
    }
    this.activeDjState = state;
    this.applyDjPlayback();
  }

  getActiveTrack(): DjTrackInfo | null {
    const state = this.activeDjState;
    if (!state) return DJ_TRACKS[0] ?? null;
    if (state.trackId) {
      const byId = DJ_TRACKS.find((t) => t.id === state.trackId);
      if (byId) return byId;
    }
    return DJ_TRACKS[state.trackIndex] ?? DJ_TRACKS[0] ?? null;
  }

  getPlaybackProgress(): { elapsedMs: number; durationMs: number; ratio: number } {
    const state = this.activeDjState;
    if (!state) {
      return { elapsedMs: 0, durationMs: 1, ratio: 0 };
    }
    const elapsedRaw = this.deriveElapsedMs(state);
    if (state.customTrack) {
      return this.localStreamer.getProgress(elapsedRaw);
    }
    const track = this.getActiveTrack();
    if (!track) {
      return { elapsedMs: 0, durationMs: 1, ratio: 0 };
    }
    if (track.source === 'audio' && this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
      const durationMs = this.audioEl.duration * 1000;
      const elapsedMs = (this.audioEl.currentTime || 0) * 1000;
      return { elapsedMs, durationMs, ratio: Math.max(0, Math.min(1, elapsedMs / durationMs)) };
    }
    const durationMs = Math.max(1000, track.durationMs);
    const elapsedMs = elapsedRaw % durationMs;
    return { elapsedMs, durationMs, ratio: Math.max(0, Math.min(1, elapsedMs / durationMs)) };
  }

  private deriveElapsedMs(state: DjState): number {
    if (!state.isPlaying || state.startedAtServerTime === null) {
      return Math.max(0, state.pausedPositionMs);
    }
    const approxServerNow = Date.now() + this.serverOffsetMs;
    return Math.max(0, state.pausedPositionMs + Math.max(0, approxServerNow - state.startedAtServerTime));
  }

  private stopAllMusic(): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  private applyDjPlayback(): void {
    const gen = ++this.playbackGeneration;
    const state = this.activeDjState;
    this.stopAllMusic();
    this.setAudioError(null);

    if (!state) {
      this.localStreamer.syncCustomTrack(null, false, 0);
      this.setAutoplayBlocked(false);
      return;
    }

    const elapsedMs = this.deriveElapsedMs(state);
    if (state.customTrack) {
      this.localStreamer.syncCustomTrack(state.customTrack, state.isPlaying, elapsedMs);
      return;
    }
    this.localStreamer.syncCustomTrack(null, false, 0);

    if (!state.isPlaying) {
      this.setAutoplayBlocked(false);
      return;
    }

    const track = this.getActiveTrack();
    if (!track) return;

    if (track.source === 'audio' && track.url) {
      const el = this.ensureAudioElement(track.url);
      if (!el) {
        this.setAudioError(`Audio unavailable for "${track.title}".`);
        return;
      }

      const handleLoadError = () => {
        if (gen !== this.playbackGeneration) return;
        this.setAudioError(`Could not load "${track.title}". Try Next track.`);
        this.setAutoplayBlocked(false);
      };

      const seekAndPlay = () => {
        if (gen !== this.playbackGeneration) return;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          const targetSec = (elapsedMs / 1000) % el.duration;
          if (Math.abs(el.currentTime - targetSec) > 0.6) {
            try {
              el.currentTime = targetSec;
            } catch {
              // ignore seek before ready
            }
          }
        }
        el.play()
          .then(() => {
            if (gen !== this.playbackGeneration) {
              try {
                el.pause();
              } catch {
                // ignore
              }
              return;
            }
            this.setAudioError(null);
            this.setAutoplayBlocked(false);
          })
          .catch((err: unknown) => {
            if (gen !== this.playbackGeneration) return;
            const errName =
              typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : '';
            if (errName === 'NotAllowedError') {
              this.setAutoplayBlocked(true);
            } else {
              this.setAudioError(`Could not play "${track.title}". Try Next track.`);
            }
          });
      };

      el.onerror = handleLoadError;
      if (el.readyState >= 1) {
        seekAndPlay();
      } else {
        el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
      }
      return;
    }

    const pattern = track.synthPattern ?? 0;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      this.setAutoplayBlocked(true);
      void ctx
        .resume()
        .then(() => {
          if (gen !== this.playbackGeneration) return;
          this.setAutoplayBlocked(false);
          if (this.activeDjState?.isPlaying) {
            this.startSynthLoop(pattern, track.bpm, elapsedMs);
          }
        })
        .catch(() => {
          if (gen !== this.playbackGeneration) return;
          this.setAutoplayBlocked(true);
        });
      return;
    }

    this.setAutoplayBlocked(false);
    this.startSynthLoop(pattern, track.bpm, elapsedMs);
  }

  private startSynthLoop(pattern: 0 | 1 | 2, bpm: number, elapsedMs: number): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    const stepMs = (60 / bpm / 2) * 1000; // eighth-note step
    this.synthStep = Math.floor(elapsedMs / stepMs) % 16;

    const tickStep = () => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      this.triggerSynthStep(pattern, this.synthStep);
      this.synthStep = (this.synthStep + 1) % 16;
    };

    tickStep();
    this.synthTimer = setInterval(tickStep, stepMs);
  }

  private playNote(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    targetGain: GainNode,
    slideToFreq?: number,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideToFreq), now + durationSec);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(env);
    env.connect(targetGain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private playNoiseBurst(durationSec: number, filterHz: number, volume: number, targetGain: GainNode): void {
    if (!this.ctx) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterHz;

    const env = this.ctx.createGain();
    const now = this.ctx.currentTime;
    env.gain.setValueAtTime(volume, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(targetGain);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private triggerSynthStep(pattern: 0 | 1 | 2, step: number): void {
    const out = this.musicGain;
    if (!out) return;

    if (pattern === 0) {
      // Sunset Groove — warm funky bass & bright synth stabs
      const bass = [130.81, 0, 130.81, 146.83, 164.81, 0, 146.83, 0, 174.61, 0, 174.61, 164.81, 146.83, 0, 110, 0];
      const lead = [523.25, 0, 659.25, 0, 587.33, 659.25, 0, 523.25, 698.46, 0, 659.25, 0, 587.33, 0, 493.88, 0];
      if (bass[step] > 0) this.playNote(bass[step], 0.22, 'triangle', 0.34, out);
      if (lead[step] > 0) this.playNote(lead[step], 0.16, 'square', 0.09, out);
      if (step % 4 === 0) this.playNote(125, 0.14, 'sine', 0.48, out, 46);
      if (step % 4 === 2) this.playNoiseBurst(0.08, 1900, 0.18, out);
    } else if (pattern === 1) {
      // Pixel Confetti — bouncy chiptune birthday melody
      const arp = [261.63, 329.63, 392.0, 523.25, 293.66, 369.99, 440.0, 587.33, 329.63, 392.0, 493.88, 659.25, 261.63, 329.63, 392.0, 523.25];
      const melody = [523.25, 523.25, 587.33, 0, 523.25, 0, 698.46, 0, 659.25, 659.25, 587.33, 0, 523.25, 0, 392.0, 0];
      this.playNote(arp[step], 0.14, 'triangle', 0.16, out);
      if (melody[step] > 0) this.playNote(melody[step], 0.18, 'square', 0.11, out);
      if (step % 4 === 0) this.playNote(140, 0.11, 'sine', 0.42, out, 50);
      if (step % 2 === 1) this.playNoiseBurst(0.04, 5200, 0.08, out);
    } else {
      // Candlelight Jam — mellow lo-fi keys
      const chords: number[][] = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ];
      if (step % 4 === 0) {
        const chord = chords[Math.floor(step / 4) % chords.length];
        for (const freq of chord) {
          this.playNote(freq, 0.95, 'sine', 0.09, out);
        }
        this.playNote(chord[0] * 0.5, 0.85, 'triangle', 0.24, out);
      }
      if (step % 4 === 2) {
        this.playNoiseBurst(0.05, 3400, 0.07, out);
      }
    }
  }

  playSfx(kind: SfxKind): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;
    if (kind === 'slap') {
      if (this.playSlapAudio()) {
        return;
      }
    }
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    switch (kind) {
      case 'slap':
        this.playNoiseBurst(0.08, 2200, 0.72, out);
        this.playNote(180, 0.09, 'triangle', 0.45, out, 65);
        break;
      case 'bottle_spin':
        this.playNote(740, 0.06, 'sine', 0.24, out, 980);
        setTimeout(() => this.playNote(860, 0.06, 'sine', 0.2, out, 1080), 90);
        setTimeout(() => this.playNote(680, 0.06, 'sine', 0.16, out, 880), 210);
        break;
      case 'bottle_land':
        this.playNote(523.25, 0.1, 'triangle', 0.36, out);
        setTimeout(() => this.playNote(659.25, 0.1, 'triangle', 0.34, out), 85);
        setTimeout(() => this.playNote(392, 0.24, 'sawtooth', 0.22, out, 293.66), 180);
        break;
      case 'drink':
        this.playNote(480, 0.06, 'sine', 0.24, out, 760);
        setTimeout(() => this.playNote(660, 0.07, 'sine', 0.22, out, 940), 70);
        break;
      case 'smoke':
        this.playNoiseBurst(0.22, 620, 0.28, out);
        break;
      case 'spill':
        this.playNoiseBurst(0.22, 1100, 0.5, out);
        this.playNote(320, 0.16, 'sine', 0.22, out, 140);
        setTimeout(() => this.playNoiseBurst(0.16, 1600, 0.35, out), 90);
        break;
      case 'slip':
        this.playNote(820, 0.18, 'sine', 0.34, out, 220);
        setTimeout(() => {
          this.playNoiseBurst(0.14, 900, 0.45, out);
          this.playNote(150, 0.16, 'triangle', 0.32, out, 70);
        }, 140);
        break;
      case 'toilet_flush': {
        // Metallic flush lever click
        this.playNote(920, 0.055, 'square', 0.13, out, 520);
        // Main rushing swirling water
        const ctx = this.ctx;
        if (ctx) {
          const sampleCount = Math.floor(ctx.sampleRate * 1.9);
          const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < sampleCount; i++) {
            data[i] = Math.random() * 2 - 1;
          }
          const src = ctx.createBufferSource();
          src.buffer = buffer;

          const filter = ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.Q.value = 1.6;
          const now = ctx.currentTime + 0.05;
          filter.frequency.setValueAtTime(420, now);
          filter.frequency.exponentialRampToValueAtTime(1380, now + 0.42);
          filter.frequency.exponentialRampToValueAtTime(520, now + 1.15);
          filter.frequency.exponentialRampToValueAtTime(240, now + 1.85);

          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.55, now + 0.16);
          gain.gain.setValueAtTime(0.52, now + 0.9);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 1.88);

          src.connect(filter);
          filter.connect(gain);
          gain.connect(out);
          src.start(now);
          src.stop(now + 1.9);
        } else {
          this.playNoiseBurst(1.2, 750, 0.45, out);
        }
        // Iconic end-of-flush glug-gurgles
        const gurgles: Array<[number, number, number]> = [
          [760, 260, 140],
          [980, 220, 110],
          [1190, 185, 95],
          [1390, 150, 80],
        ];
        for (const [delayMs, startHz, endHz] of gurgles) {
          setTimeout(() => this.playNote(startHz, 0.16, 'sine', 0.24, out, endHz), delayMs);
        }
        // Soft tank refill hiss
        setTimeout(() => this.playNoiseBurst(0.9, 2100, 0.13, out), 1650);
        break;
      }
      case 'pop':
        this.playNoiseBurst(0.09, 1450, 0.58, out);
        this.playNote(310, 0.08, 'sine', 0.36, out, 85);
        break;
      case 'key':
        this.playNote(587.33, 0.16, 'triangle', 0.42, out);
        setTimeout(() => this.playNote(880, 0.28, 'sine', 0.45, out), 90);
        break;
      case 'unlock':
        this.playNote(392, 0.14, 'square', 0.2, out);
        setTimeout(() => this.playNote(523.25, 0.18, 'triangle', 0.35, out), 80);
        setTimeout(() => this.playNote(659.25, 0.3, 'triangle', 0.38, out), 160);
        break;
      case 'cut':
        this.playNoiseBurst(0.12, 3000, 0.28, out);
        this.playNote(660, 0.16, 'triangle', 0.32, out, 880);
        break;
      case 'slice':
        this.playNote(523.25, 0.12, 'sine', 0.32, out, 659.25);
        break;
      case 'feed':
        this.playNote(523.25, 0.14, 'sine', 0.34, out);
        setTimeout(() => this.playNote(783.99, 0.22, 'triangle', 0.36, out), 110);
        break;
      case 'smear':
        this.playNoiseBurst(0.16, 950, 0.45, out);
        this.playNote(220, 0.16, 'sawtooth', 0.2, out, 120);
        break;
      case 'throw':
        // Snappy snowball-style whoosh + soft release pop
        this.playNoiseBurst(0.08, 2200, 0.18, out);
        this.playNote(290, 0.1, 'sine', 0.28, out, 590);
        break;
      case 'hit':
        // Crisp frosting splat + punchy low thump
        this.playNoiseBurst(0.16, 1150, 0.48, out);
        this.playNote(220, 0.15, 'triangle', 0.42, out, 68);
        setTimeout(() => this.playNoiseBurst(0.09, 2600, 0.2, out), 35);
        break;
      case 'gift_send':
        this.playNote(440, 0.12, 'sine', 0.28, out);
        setTimeout(() => this.playNote(659.25, 0.18, 'sine', 0.3, out), 90);
        break;
      case 'gift_open':
        this.playNote(523.25, 0.14, 'triangle', 0.32, out);
        setTimeout(() => this.playNote(659.25, 0.14, 'triangle', 0.32, out), 90);
        setTimeout(() => this.playNote(1046.5, 0.34, 'sine', 0.38, out), 180);
        break;
      case 'eat':
        // Playful cozy munch/crunch double-pop + satisfied warm chime
        this.playNoiseBurst(0.06, 1750, 0.22, out);
        this.playNote(360, 0.08, 'triangle', 0.2, out, 460);
        setTimeout(() => {
          this.playNoiseBurst(0.06, 1550, 0.2, out);
          this.playNote(420, 0.09, 'triangle', 0.22, out, 560);
        }, 145);
        setTimeout(() => {
          this.playNote(659.25, 0.18, 'sine', 0.24, out);
        }, 290);
        break;
      case 'finale':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          setTimeout(() => this.playNote(freq, 0.32, 'triangle', 0.35, out), idx * 95);
        });
        break;
    }
  }

  private clearRabbitBandTimers(): void {
    for (const timer of this.rabbitBandTimers) {
      clearTimeout(timer);
    }
    this.rabbitBandTimers = [];
    if (this.rabbitBandDucking) {
      this.rabbitBandDucking = false;
      this.applyVolumeGains();
    }
  }

  private scheduleShehnaiNote(
    ctx: AudioContext,
    out: GainNode,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
  ): void {
    // Festive warm double-reed shehnai using slightly detuned sawtooth pair through resonant nasal formant
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';

    // Gentle joyful pitch slide (grace scoop) at note onset
    osc1.frequency.setValueAtTime(freq * 0.96, startTime);
    osc1.frequency.exponentialRampToValueAtTime(freq, startTime + Math.min(0.05, durationSec * 0.2));
    osc2.frequency.setValueAtTime(freq * 1.003, startTime);

    // Subtle expressive vibrato on longer notes
    if (durationSec >= 0.28) {
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.frequency.setValueAtTime(6.2, startTime);
      vibGain.gain.setValueAtTime(0, startTime);
      vibGain.gain.linearRampToValueAtTime(freq * 0.011, startTime + 0.14);
      vib.connect(vibGain);
      vibGain.connect(osc1.frequency);
      vibGain.connect(osc2.frequency);
      vib.start(startTime);
      vib.stop(startTime + durationSec + 0.05);
    }

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(Math.min(2600, Math.max(950, freq * 1.9)), startTime);
    formant.Q.setValueAtTime(1.6, startTime);

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.setValueAtTime(3400, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.032);
    env.gain.setValueAtTime(volume * 0.88, startTime + Math.max(0.04, durationSec - 0.06));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec + 0.03);

    osc1.connect(formant);
    osc2.connect(formant);
    formant.connect(warmth);
    warmth.connect(env);
    env.connect(out);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + durationSec + 0.06);
    osc2.stop(startTime + durationSec + 0.06);
  }

  private scheduleViolinNote(
    ctx: AudioContext,
    out: GainNode,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
  ): void {
    // Silky bowed violin with gentle attack and warm vibrato
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, startTime);

    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.setValueAtTime(5.4, startTime);
    vibGain.gain.setValueAtTime(freq * 0.006, startTime);
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    vib.start(startTime);
    vib.stop(startTime + durationSec + 0.08);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1750, startTime);
    filter.Q.setValueAtTime(0.9, startTime);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.18, startTime);

    const env = ctx.createGain();
    const attack = Math.min(0.11, durationSec * 0.28);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + attack);
    env.gain.setValueAtTime(volume * 0.85, startTime + Math.max(attack + 0.01, durationSec - 0.08));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec + 0.06);

    osc.connect(filter);
    overtone.connect(overGain);
    overGain.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + durationSec + 0.09);
    overtone.stop(startTime + durationSec + 0.09);
  }

  private scheduleGuitarPluck(
    ctx: AudioContext,
    out: GainNode,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
  ): void {
    // Crisp plucked acoustic guitar string with bright attack fading into warm body
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    const body = ctx.createOscillator();
    body.type = 'sawtooth';
    body.frequency.setValueAtTime(freq, startTime);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(3200, freq * 5.2), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(380, freq * 1.4), startTime + Math.min(0.32, durationSec));

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.32, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(filter);
    body.connect(bodyGain);
    bodyGain.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc.start(startTime);
    body.start(startTime);
    osc.stop(startTime + durationSec + 0.03);
    body.stop(startTime + durationSec + 0.03);
  }

  private schedulePartyPopper(
    ctx: AudioContext,
    out: GainNode,
    startTime: number,
    intensity = 1,
  ): void {
    // Snappy pneumatic party popper POP + confetti crackle + sparkling fairy chime!
    const osc = ctx.createOscillator();
    const oscEnv = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(290 * (0.95 + intensity * 0.08), startTime);
    osc.frequency.exponentialRampToValueAtTime(68, startTime + 0.085);
    oscEnv.gain.setValueAtTime(0.42 * intensity, startTime);
    oscEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.095);
    osc.connect(oscEnv);
    oscEnv.connect(out);
    osc.start(startTime);
    osc.stop(startTime + 0.11);

    const bufferSize = Math.floor(ctx.sampleRate * 0.18);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const decay = Math.pow(1 - i / bufferSize, 1.8);
      data[i] = (Math.random() * 2 - 1) * decay;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100, startTime);
    bp.Q.setValueAtTime(0.75, startTime);
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.55 * intensity, startTime);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);
    noise.connect(bp);
    bp.connect(nEnv);
    nEnv.connect(out);
    noise.start(startTime);
    noise.stop(startTime + 0.19);

    // Magical twinkle shimmer accompanying confetti burst
    const sparkles = [1046.5, 1318.5, 1567.98];
    sparkles.forEach((f, idx) => {
      const sOsc = ctx.createOscillator();
      const sEnv = ctx.createGain();
      const st = startTime + 0.03 + idx * 0.038;
      sOsc.type = 'sine';
      sOsc.frequency.setValueAtTime(f, st);
      sEnv.gain.setValueAtTime(0.0001, st);
      sEnv.gain.linearRampToValueAtTime(0.08 * intensity, st + 0.01);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, st + 0.24);
      sOsc.connect(sEnv);
      sEnv.connect(out);
      sOsc.start(st);
      sOsc.stop(st + 0.26);
    });
  }

  /**
   * Plays the joyful 9-second instrumental Happy Birthday rabbit band show
   * (shehnai lead + bowed violin harmony + strummed acoustic guitars + synced party poppers).
   * Purely instrumental — zero vocals — synchronized precisely with Renderer.drawRabbitBand().
   */
  playRabbitBandShow(): void {
    this.clearRabbitBandTimers();
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;

    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    // Duck background DJ music smoothly while the bunny ensemble performs
    this.rabbitBandDucking = true;
    this.applyVolumeGains();

    const base = ctx.currentTime + 0.03;
    const popOutOffset = 0.42; // matches Renderer pop-out end (420ms)
    const beat = 0.30; // 25 beats * 0.30s = 7.50s cheerful waltz melody

    // 1. Magical spring/boing & welcome twinkle as rabbits pop from under the table
    const boingPositions = [0.04, 0.11, 0.18, 0.25];
    boingPositions.forEach((off, i) => {
      const f = 320 + i * 75;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f * 0.75, base + off);
      o.frequency.exponentialRampToValueAtTime(f * 1.35, base + off + 0.12);
      g.gain.setValueAtTime(0.0001, base + off);
      g.gain.linearRampToValueAtTime(0.14, base + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, base + off + 0.14);
      o.connect(g);
      g.connect(out);
      o.start(base + off);
      o.stop(base + off + 0.16);
    });

    // 2. Shehnai Lead: Classic "Happy Birthday" melody in joyful F major
    const melody: ReadonlyArray<[number, number, number]> = [
      // "Happy birthday to you" (line 1)
      [523.25, 0, 0.5],
      [523.25, 0.5, 0.5],
      [587.33, 1, 1],
      [523.25, 2, 1],
      [698.46, 3, 1],
      [659.25, 4, 2],
      // "Happy birthday to you" (line 2)
      [523.25, 6, 0.5],
      [523.25, 6.5, 0.5],
      [587.33, 7, 1],
      [523.25, 8, 1],
      [783.99, 9, 1],
      [698.46, 10, 2],
      // "Happy birthday dear friend" (line 3)
      [523.25, 12, 0.5],
      [523.25, 12.5, 0.5],
      [1046.5, 13, 1],
      [880.0, 14, 1],
      [698.46, 15, 1],
      [659.25, 16, 1],
      [587.33, 17, 1.5],
      // "Happy birthday to you!" (line 4)
      [932.33, 18.5, 0.5],
      [932.33, 19, 0.5],
      [880.0, 19.5, 1],
      [698.46, 20.5, 1],
      [783.99, 21.5, 1],
      [698.46, 22.5, 2.5],
    ];
    for (const [freq, startBeat, lenBeat] of melody) {
      this.scheduleShehnaiNote(
        ctx,
        out,
        freq,
        base + popOutOffset + startBeat * beat,
        lenBeat * beat * 0.94,
        0.22,
      );
    }

    // 3. Bowed Violin Harmony & Countermelody
    const violin: ReadonlyArray<[number, number, number]> = [
      [440.0, 1, 2],
      [349.23, 3, 1],
      [523.25, 4, 2],
      [392.0, 7, 2],
      [523.25, 9, 1],
      [440.0, 10, 2],
      [698.46, 13, 2],
      [523.25, 15, 1],
      [466.16, 16, 2.5],
      [587.33, 19.5, 1],
      [523.25, 20.5, 1],
      [523.25, 21.5, 1],
      [880.0, 22.5, 2.5],
    ];
    for (const [freq, startBeat, lenBeat] of violin) {
      this.scheduleViolinNote(
        ctx,
        out,
        freq,
        base + popOutOffset + startBeat * beat,
        lenBeat * beat * 0.96,
        0.16,
      );
    }

    // 4. Dual Acoustic Guitars: lively waltz bass-strum-strum accompaniment
    const chords: ReadonlyArray<{ start: number; bass: number; tones: number[]; strums: number[] }> = [
      { start: 1, bass: 174.61, tones: [261.63, 349.23, 440.0], strums: [0, 1, 2] }, // F
      { start: 4, bass: 130.81, tones: [261.63, 329.63, 466.16], strums: [0, 1, 2] }, // C7
      { start: 7, bass: 130.81, tones: [261.63, 329.63, 466.16], strums: [0, 1, 2] }, // C7
      { start: 10, bass: 174.61, tones: [261.63, 349.23, 440.0], strums: [0, 1, 2] }, // F
      { start: 13, bass: 174.61, tones: [261.63, 349.23, 440.0, 622.25], strums: [0, 1, 2] }, // F7
      { start: 16, bass: 116.54, tones: [293.66, 349.23, 466.16], strums: [0, 1, 2] }, // Bb
      { start: 19.5, bass: 174.61, tones: [261.63, 349.23, 440.0], strums: [0, 1] }, // F
      { start: 21.5, bass: 130.81, tones: [261.63, 329.63, 466.16], strums: [0] }, // C7
    ];
    for (const c of chords) {
      this.scheduleGuitarPluck(ctx, out, c.bass, base + popOutOffset + c.start * beat, 0.52, 0.22);
      for (const sBeat of c.strums) {
        const st = base + popOutOffset + (c.start + sBeat) * beat;
        c.tones.forEach((tone, idx) => {
          this.scheduleGuitarPluck(ctx, out, tone, st + idx * 0.012, 0.34, sBeat === 0 ? 0.09 : 0.13);
        });
      }
    }
    // Bright finale rolled F-major guitar chord
    [174.61, 261.63, 349.23, 440.0, 523.25, 698.46].forEach((tone, idx) => {
      this.scheduleGuitarPluck(ctx, out, tone, base + popOutOffset + 22.5 * beat + idx * 0.022, 1.05, 0.14);
    });

    // 5. Synchronized Party Popper bursts (exact millisecond match with Renderer confetti cues!)
    const popperCues: ReadonlyArray<[number, number]> = [
      [0.42, 0.9], // Entrance welcome pop!
      [2.22, 0.85], // End of line 1
      [4.02, 0.9], // End of line 2
      [5.22, 1.0], // High C6 climax!
      [7.32, 1.15], // Grand finale triple pop!
    ];
    for (const [sec, intensity] of popperCues) {
      this.schedulePartyPopper(ctx, out, base + sec, intensity);
    }

    // Soft cute hop-away chimes as rabbits wave and duck back under the table
    [8.22, 8.38, 8.54].forEach((sec, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(698.46 + idx * 130, base + sec);
      o.frequency.exponentialRampToValueAtTime(440 + idx * 80, base + sec + 0.11);
      g.gain.setValueAtTime(0.0001, base + sec);
      g.gain.linearRampToValueAtTime(0.11, base + sec + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, base + sec + 0.12);
      o.connect(g);
      g.connect(out);
      o.start(base + sec);
      o.stop(base + sec + 0.14);
    });

    // Restore full DJ music smoothly after the show finishes
    const restoreTimer = setTimeout(() => {
      this.rabbitBandDucking = false;
      this.applyVolumeGains();
    }, 9050);
    this.rabbitBandTimers.push(restoreTimer);
  }

  dispose(): void {
    this.playbackGeneration += 1;
    this.clearRabbitBandTimers();
    this.stopAllMusic();
    if (this.audioEl) {
      this.audioEl.onerror = null;
      this.audioEl.src = '';
      this.audioEl = null;
      this.currentAudioUrl = null;
    }
    if (this.slapAudioEl) {
      this.slapAudioEl.pause();
      this.slapAudioEl.src = '';
      this.slapAudioEl = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.musicGain = null;
      this.sfxGain = null;
    }
  }
}
