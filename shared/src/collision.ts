import {
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  PLAYER_MAX_DT_SECONDS,
  PLAYER_MOVE_SPEED,
} from './constants.ts';
import type { FacingDirection, Rect, Vec2 } from './types.ts';
import { WORLD_FURNITURE_COLLIDERS } from './world.ts';

export interface PlayableBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MovableBody {
  id: string;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
}

export interface MovementStepResult {
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  isMoving: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Normalizes a 2D movement input vector so diagonal movement
 * never exceeds cardinal movement speed.
 */
export function normalizeInputVector(moveX: number, moveY: number): Vec2 {
  const cx = clamp(Number.isFinite(moveX) ? moveX : 0, -1, 1);
  const cy = clamp(Number.isFinite(moveY) ? moveY : 0, -1, 1);
  const length = Math.hypot(cx, cy);
  if (length <= 0.0001) {
    return { x: 0, y: 0 };
  }
  if (length > 1) {
    return { x: cx / length, y: cy / length };
  }
  return { x: cx, y: cy };
}

export function computeFacing(
  dx: number,
  dy: number,
  fallback: FacingDirection,
): FacingDirection {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < 0.01 && absY < 0.01) {
    return fallback;
  }
  if (absX > absY) {
    return dx < 0 ? 'left' : 'right';
  }
  return dy < 0 ? 'up' : 'down';
}

export function resolveWorldBounds(
  position: Vec2,
  radius: number = PLAYER_COLLIDER_RADIUS,
  bounds: PlayableBounds = PLAYABLE_BOUNDS,
): Vec2 {
  return {
    x: clamp(position.x, bounds.minX + radius, bounds.maxX - radius),
    y: clamp(position.y, bounds.minY + radius, bounds.maxY - radius),
  };
}

export function resolveCircleAABB(position: Vec2, radius: number, rect: Rect): Vec2 {
  const closestX = clamp(position.x, rect.x, rect.x + rect.width);
  const closestY = clamp(position.y, rect.y, rect.y + rect.height);
  const dx = position.x - closestX;
  const dy = position.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) {
    return position;
  }

  if (distSq > 0.000001) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: position.x + (dx / dist) * push,
      y: position.y + (dy / dist) * push,
    };
  }

  // Center is inside the rectangle: push out along the shallowest axis.
  const leftOverlap = position.x - rect.x;
  const rightOverlap = rect.x + rect.width - position.x;
  const topOverlap = position.y - rect.y;
  const bottomOverlap = rect.y + rect.height - position.y;
  const minOverlap = Math.min(leftOverlap, rightOverlap, topOverlap, bottomOverlap);

  if (minOverlap === leftOverlap) {
    return { x: rect.x - radius, y: position.y };
  }
  if (minOverlap === rightOverlap) {
    return { x: rect.x + rect.width + radius, y: position.y };
  }
  if (minOverlap === topOverlap) {
    return { x: position.x, y: rect.y - radius };
  }
  return { x: position.x, y: rect.y + rect.height + radius };
}

export function resolveFurnitureCollisions(
  position: Vec2,
  radius: number = PLAYER_COLLIDER_RADIUS,
  colliders: readonly Rect[] = WORLD_FURNITURE_COLLIDERS,
): Vec2 {
  let resolved = { x: position.x, y: position.y };
  // Run two passes to settle tight corners cleanly.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      resolved = resolveCircleAABB(resolved, radius, colliders[i]);
    }
  }
  return resolved;
}

export function resolvePlayerCollisions(
  bodies: readonly MovableBody[],
  radius: number = PLAYER_COLLIDER_RADIUS,
  bounds: PlayableBounds = PLAYABLE_BOUNDS,
  colliders: readonly Rect[] = WORLD_FURNITURE_COLLIDERS,
): void {
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      const distSq = dx * dx + dy * dy;

      if (distSq >= minDistSq) continue;

      let nx = 1;
      let ny = 0;
      let overlap = minDist;

      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
        overlap = minDist - dist;
      } else {
        // Deterministic separation when players perfectly overlap.
        const angle = ((a.id.charCodeAt(0) + j) % 8) * (Math.PI / 4);
        nx = Math.cos(angle);
        ny = Math.sin(angle);
      }

      const push = overlap * 0.5;
      a.position.x -= nx * push;
      a.position.y -= ny * push;
      b.position.x += nx * push;
      b.position.y += ny * push;
    }
  }

  // Re-clamp against furniture and room bounds after player-player resolution.
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    let pos = resolveFurnitureCollisions(body.position, radius, colliders);
    pos = resolveWorldBounds(pos, radius, bounds);
    body.position.x = pos.x;
    body.position.y = pos.y;
  }
}

export function stepPlayerMovement(
  currentPosition: Vec2,
  currentFacing: FacingDirection,
  moveX: number,
  moveY: number,
  dtSeconds: number,
  options?: {
    speed?: number;
    radius?: number;
    bounds?: PlayableBounds;
    colliders?: readonly Rect[];
  },
): MovementStepResult {
  const speed = options?.speed ?? PLAYER_MOVE_SPEED;
  const radius = options?.radius ?? PLAYER_COLLIDER_RADIUS;
  const bounds = options?.bounds ?? PLAYABLE_BOUNDS;
  const colliders = options?.colliders ?? WORLD_FURNITURE_COLLIDERS;
  const safeDt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, PLAYER_MAX_DT_SECONDS);

  const dir = normalizeInputVector(moveX, moveY);
  const velocity: Vec2 = {
    x: dir.x * speed,
    y: dir.y * speed,
  };

  let nextPos: Vec2 = {
    x: currentPosition.x + velocity.x * safeDt,
    y: currentPosition.y + velocity.y * safeDt,
  };

  nextPos = resolveFurnitureCollisions(nextPos, radius, colliders);
  nextPos = resolveWorldBounds(nextPos, radius, bounds);

  const isMoving = Math.hypot(dir.x, dir.y) > 0.01;
  const facing = isMoving ? computeFacing(dir.x, dir.y, currentFacing) : currentFacing;

  return {
    position: nextPos,
    velocity,
    facing,
    isMoving,
  };
}
