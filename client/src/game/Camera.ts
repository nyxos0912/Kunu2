import type { Vec2 } from '@shared/index.ts';

export interface CameraTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  dpr: number;
  canvasWidth: number;
  canvasHeight: number;
  centerX: number;
  centerY: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Zoomed top-down follow camera that tracks the local player smoothly,
 * clamps inside world boundaries, and bounds DPR backing buffer size.
 */
export class Camera {
  private readonly defaultWorldWidth: number;
  private readonly defaultWorldHeight: number;
  private worldWidth: number;
  private worldHeight: number;
  private fitArena = false;
  private readonly maxDpr: number;
  private centerX: number;
  private centerY: number;
  private initialized = false;

  constructor(worldWidth: number, worldHeight: number, maxDpr = 2) {
    this.defaultWorldWidth = worldWidth;
    this.defaultWorldHeight = worldHeight;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.maxDpr = maxDpr;
    this.centerX = worldWidth * 0.5;
    this.centerY = worldHeight * 0.5;
  }

  setArenaMode(active: boolean, width = 896, height = 576): void {
    if (active) {
      if (!this.fitArena || this.worldWidth !== width || this.worldHeight !== height) {
        this.fitArena = true;
        this.worldWidth = width;
        this.worldHeight = height;
        this.initialized = false;
      }
    } else if (this.fitArena) {
      this.fitArena = false;
      this.worldWidth = this.defaultWorldWidth;
      this.worldHeight = this.defaultWorldHeight;
      this.initialized = false;
    }
  }

  /**
   * Computes a comfortable zoomed RPG scale tuned for desktop, tablet, and Android phones
   * so characters and furniture read clearly instead of shrinking the whole room to fit.
   */
  private computeZoom(containerWidth: number, containerHeight: number): number {
    const shortest = Math.min(containerWidth, containerHeight);
    if (this.fitArena) {
      // Desktop: fit the compact 896x576 arena comfortably on screen.
      if (containerWidth >= 900 && containerHeight >= 520) {
        return Math.min(containerWidth / this.worldWidth, containerHeight / this.worldHeight) * 0.96;
      }
      // Mobile/small viewport: follow camera clamped to arena bounds.
      return clamp(shortest / 320, 1.0, 1.5);
    }
    if (containerWidth < 640 || shortest < 460) {
      // Mobile / Android portrait or landscape: cozy zoomed view around the player
      return clamp(shortest / 285, 1.32, 1.75);
    }
    if (containerWidth < 1024) {
      // Tablet
      return clamp(containerWidth / 520, 1.55, 1.95);
    }
    // Desktop: warm zoomed top-down RPG view (~600-700 world px wide visible)
    return clamp(Math.min(containerWidth / 640, containerHeight / 390), 1.75, 2.25);
  }

  follow(target: Vec2, dtMs: number, snap = false): void {
    if (snap || !this.initialized) {
      this.centerX = target.x;
      this.centerY = target.y;
      this.initialized = true;
      return;
    }
    const alpha = 1 - Math.exp(-Math.min(Math.max(dtMs, 0), 100) * 0.009);
    this.centerX += (target.x - this.centerX) * alpha;
    this.centerY += (target.y - this.centerY) * alpha;
  }

  reset(): void {
    this.initialized = false;
    this.centerX = this.worldWidth * 0.5;
    this.centerY = this.worldHeight * 0.5;
  }

  computeTransform(containerWidth: number, containerHeight: number): CameraTransform {
    const safeWidth = Math.max(1, Math.floor(containerWidth));
    const safeHeight = Math.max(1, Math.floor(containerHeight));
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = Math.min(Math.max(rawDpr, 1), this.maxDpr);

    const scale = this.computeZoom(safeWidth, safeHeight);
    const viewWorldW = safeWidth / scale;
    const viewWorldH = safeHeight / scale;

    let clampedX = this.centerX;
    let clampedY = this.centerY;

    if (viewWorldW >= this.worldWidth) {
      clampedX = this.worldWidth * 0.5;
    } else {
      const halfW = viewWorldW * 0.5;
      clampedX = clamp(clampedX, halfW, this.worldWidth - halfW);
    }

    if (viewWorldH >= this.worldHeight) {
      clampedY = this.worldHeight * 0.5;
    } else {
      const halfH = viewWorldH * 0.5;
      clampedY = clamp(clampedY, halfH, this.worldHeight - halfH);
    }

    const offsetX = safeWidth * 0.5 - clampedX * scale;
    const offsetY = safeHeight * 0.5 - clampedY * scale;

    return {
      scale,
      offsetX,
      offsetY,
      dpr,
      canvasWidth: Math.floor(safeWidth * dpr),
      canvasHeight: Math.floor(safeHeight * dpr),
      centerX: clampedX,
      centerY: clampedY,
    };
  }
}
