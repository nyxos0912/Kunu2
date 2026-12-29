import type { AnimationState, FacingDirection } from '@shared/index.ts';

export interface AnimationClip {
  frames: readonly number[];
  frameDurationMs: number;
  loop: boolean;
}

const DEFAULT_CLIPS: Record<AnimationState, AnimationClip> = {
  idle: {
    frames: [0, 2],
    frameDurationMs: 520,
    loop: true,
  },
  walk: {
    frames: [1, 0, 3, 2],
    frameDurationMs: 135,
    loop: true,
  },
};

/**
 * Per-entity animation manager supporting state transitions,
 * facing direction, and configurable frame durations.
 */
export class SpriteAnimator {
  private state: AnimationState = 'idle';
  private facing: FacingDirection = 'down';
  private frameCursor = 0;
  private elapsedMs = 0;
  private readonly clips: Record<AnimationState, AnimationClip>;

  constructor(clips: Record<AnimationState, AnimationClip> = DEFAULT_CLIPS) {
    this.clips = clips;
  }

  setState(nextState: AnimationState, nextFacing: FacingDirection): void {
    this.facing = nextFacing;
    if (this.state !== nextState) {
      this.state = nextState;
      this.frameCursor = 0;
      this.elapsedMs = 0;
    }
  }

  update(dtMs: number): void {
    const clip = this.clips[this.state];
    if (!clip || clip.frames.length <= 1) {
      return;
    }
    this.elapsedMs += dtMs;
    while (this.elapsedMs >= clip.frameDurationMs) {
      this.elapsedMs -= clip.frameDurationMs;
      if (this.frameCursor + 1 < clip.frames.length) {
        this.frameCursor++;
      } else if (clip.loop) {
        this.frameCursor = 0;
      }
    }
  }

  getFrameIndex(): number {
    const clip = this.clips[this.state];
    return clip.frames[this.frameCursor] ?? 0;
  }

  getState(): AnimationState {
    return this.state;
  }

  getFacing(): FacingDirection {
    return this.facing;
  }
}
