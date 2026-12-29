import { SIMULATION_TICK_MS } from '@shared/index.ts';

export interface GameLoopCallbacks {
  onFixedTick: (dtSeconds: number) => void;
  onFrame: (dtMs: number, elapsedMs: number) => void;
}

/**
 * Decoupled requestAnimationFrame loop driving fixed-step input updates
 * (30 Hz) alongside full-refresh-rate rendering and interpolation.
 * Guards against background/foreground tab catch-up spikes on Android.
 */
export class GameLoop {
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulatorMs = 0;
  private elapsedMs = 0;
  private running = false;
  private readonly fixedStepMs: number;
  private readonly callbacks: GameLoopCallbacks;

  private readonly handleVisibilityChange = (): void => {
    if (!document.hidden && this.running) {
      this.lastTimestamp = performance.now();
      this.accumulatorMs = 0;
    }
  };

  constructor(callbacks: GameLoopCallbacks, fixedStepMs: number = SIMULATION_TICK_MS) {
    this.callbacks = callbacks;
    this.fixedStepMs = fixedStepMs;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTimestamp = performance.now();
    this.accumulatorMs = 0;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly frame = (timestamp: number): void => {
    if (!this.running) {
      return;
    }

    if (typeof document !== 'undefined' && document.hidden) {
      this.lastTimestamp = timestamp;
      this.accumulatorMs = 0;
      this.rafId = requestAnimationFrame(this.frame);
      return;
    }

    const rawDt = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;
    // Clamp large gaps (tab switches, OS throttling) to prevent runaway simulation catch-up.
    const dtMs = Math.min(Math.max(rawDt, 0), 80);
    this.elapsedMs += dtMs;
    this.accumulatorMs += dtMs;

    let steps = 0;
    while (this.accumulatorMs >= this.fixedStepMs && steps < 3) {
      this.callbacks.onFixedTick(this.fixedStepMs / 1000);
      this.accumulatorMs -= this.fixedStepMs;
      steps++;
    }
    if (steps >= 3) {
      this.accumulatorMs = 0;
    }

    this.callbacks.onFrame(dtMs, this.elapsedMs);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
