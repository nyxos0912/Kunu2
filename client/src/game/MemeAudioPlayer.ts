import {
  IC_MEME_COOLDOWN_MS,
  MEME_BB_HITS_SURVIVOR_ITEMS,
  MEME_SURVIVOR_HITS_BB_ITEMS,
  type MemeAudioCategory,
  type MemeMediaItem,
} from '@shared/index.ts';

/**
 * Plays local meme audio files by manifest ID:
 * - Never streams audio over Socket.IO
 * - Non-interrupting & non-queueing (skips if a meme clip is already playing)
 * - Short cooldown guard
 * - Separate volume & mute controls
 * - Missing/broken files fail silently without interrupting gameplay
 */
export class MemeAudioPlayer {
  private readonly itemsById = new Map<string, MemeMediaItem>();
  private activeAudio: HTMLAudioElement | null = null;
  private isPlaying = false;
  private lastTriggerAt = 0;
  private volume = 0.7;
  private muted = false;

  constructor() {
    for (const item of MEME_BB_HITS_SURVIVOR_ITEMS) {
      this.itemsById.set(item.id, item);
    }
    for (const item of MEME_SURVIVOR_HITS_BB_ITEMS) {
      this.itemsById.set(item.id, item);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateSettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : this.volume));
    this.muted = Boolean(muted);
    if (this.activeAudio) {
      this.activeAudio.volume = this.muted ? 0 : this.volume;
      this.activeAudio.muted = this.muted;
    }
  }

  play(category: MemeAudioCategory, soundId: string): boolean {
    void category;
    if (this.muted || this.volume <= 0.01) return false;
    if (typeof Audio === 'undefined') return false;
    const now = Date.now();
    if (this.isPlaying) return false;
    if (now - this.lastTriggerAt < IC_MEME_COOLDOWN_MS) return false;

    const item = this.itemsById.get(soundId);
    if (!item) return false;

    try {
      const el = new Audio(item.url);
      el.volume = this.volume;
      el.muted = this.muted;
      el.preload = 'auto';
      this.activeAudio = el;
      this.isPlaying = true;
      this.lastTriggerAt = now;

      const release = () => {
        if (this.activeAudio === el) {
          this.activeAudio = null;
          this.isPlaying = false;
        }
      };
      el.addEventListener('ended', release, { once: true });
      el.addEventListener('error', release, { once: true });

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          release();
        });
      }
      return true;
    } catch {
      this.activeAudio = null;
      this.isPlaying = false;
      return false;
    }
  }

  dispose(): void {
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.src = '';
      } catch {
        // ignore
      }
      this.activeAudio = null;
    }
    this.isPlaying = false;
  }
}
