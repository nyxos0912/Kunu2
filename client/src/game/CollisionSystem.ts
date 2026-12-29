import {
  PARTY_ROOM_WORLD,
  PLAYER_COLLIDER_RADIUS,
  PLAYER_MOVE_SPEED,
  resolveFurnitureCollisions,
  resolveWorldBounds,
  stepPlayerMovement,
  type FacingDirection,
  type MovementStepResult,
  type Rect,
  type Vec2,
} from '@shared/index.ts';

/**
 * Client-side collision system backed by the exact same shared
 * collision rules used on the authoritative server.
 */
export class CollisionSystem {
  private readonly bounds = PARTY_ROOM_WORLD.playableBounds;
  private readonly colliders: readonly Rect[];
  private readonly radius: number;
  private readonly speed: number;

  constructor(options?: {
    colliders?: readonly Rect[];
    radius?: number;
    speed?: number;
  }) {
    this.colliders =
      options?.colliders ??
      PARTY_ROOM_WORLD.furniture
        .map((prop) => prop.collider)
        .filter((rect): rect is Rect => rect !== null);
    this.radius = options?.radius ?? PLAYER_COLLIDER_RADIUS;
    this.speed = options?.speed ?? PLAYER_MOVE_SPEED;
  }

  step(
    position: Vec2,
    facing: FacingDirection,
    moveX: number,
    moveY: number,
    dtSeconds: number,
  ): MovementStepResult {
    return stepPlayerMovement(position, facing, moveX, moveY, dtSeconds, {
      speed: this.speed,
      radius: this.radius,
      bounds: this.bounds,
      colliders: this.colliders,
    });
  }

  clamp(position: Vec2): Vec2 {
    const resolved = resolveFurnitureCollisions(position, this.radius, this.colliders);
    return resolveWorldBounds(resolved, this.radius, this.bounds);
  }

  getColliders(): readonly Rect[] {
    return this.colliders;
  }
}
