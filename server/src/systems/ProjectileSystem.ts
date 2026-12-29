import crypto from 'node:crypto';
import {
  BALLOON_PROJECTILE_HIT_RADIUS,
  CAKE_BALL_LIFETIME_MS,
  CAKE_BALL_MAX_ACTIVE,
  CAKE_BALL_RADIUS,
  CAKE_BALL_SPEED,
  CAKE_HIT_DURATION_MS,
  CAKE_KNOCKBACK_MAX_VELOCITY,
  CAKE_KNOCKBACK_STRENGTH,
  CAKE_SMEAR_DURATION_MS,
  CAKE_SPLAT_DURATION_MS,
  CAKE_SPLAT_MAX_ACTIVE,
  CAKE_STUN_DURATION_MS,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  EFFECT_CAKE_STUNNED,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  WORLD_FURNITURE_COLLIDERS,
  clamp,
  type BalloonPublic,
  type CakeBallHitEvent,
  type CakeBallSnapshot,
  type CakeFloorSplat,
  type CakeProjectileKind,
  type FacingDirection,
  type Player,
  type Vec2,
} from '@shared/index.ts';

interface ActiveCakeBall {
  id: string;
  ownerId: string;
  ownerName: string;
  position: Vec2;
  velocity: Vec2;
  radius: number;
  kind: CakeProjectileKind;
  createdAt: number;
  expiresAt: number;
}

export interface ProjectileBalloonHit {
  projectileId: string;
  ownerId: string;
  balloonId: string;
  position: Vec2;
}

export interface ProjectileStepResult {
  changed: boolean;
  hits: CakeBallHitEvent[];
  balloonHits: ProjectileBalloonHit[];
  newSplats: CakeFloorSplat[];
  splatsChanged: boolean;
}

function facingToDir(facing: FacingDirection): Vec2 {
  switch (facing) {
    case 'up':
      return { x: 0, y: -1 };
    case 'down':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

function circleHitsRect(pos: Vec2, radius: number, x: number, y: number, w: number, h: number): boolean {
  const cx = clamp(pos.x, x, x + w);
  const cy = clamp(pos.y, y, y + h);
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * Authoritative cake-ball projectile simulation running inside the server's 30 Hz tick.
 * Handles player knockback + exact 200ms stun, balloon popping, wall/furniture splashes,
 * bounded lifetime, and bounded active count.
 */
export class ProjectileSystem {
  private readonly active: ActiveCakeBall[] = [];
  private readonly splats: CakeFloorSplat[] = [];

  spawn(
    owner: Player,
    now: number,
    aimX?: number,
    aimY?: number,
    kind: CakeProjectileKind = 'cake_ball',
  ): CakeBallSnapshot {
    if (this.active.length >= CAKE_BALL_MAX_ACTIVE) {
      this.active.shift();
    }

    let dir = facingToDir(owner.facing);
    if (
      typeof aimX === 'number' &&
      typeof aimY === 'number' &&
      Number.isFinite(aimX) &&
      Number.isFinite(aimY)
    ) {
      const mag = Math.hypot(aimX, aimY);
      if (mag > 0.1) {
        dir = { x: aimX / mag, y: aimY / mag };
      }
    }

    const radius =
      kind === 'whole_cake' ? 13 : kind === 'cake_slice' ? 10 : CAKE_BALL_RADIUS;
    const speed =
      kind === 'whole_cake' ? CAKE_BALL_SPEED * 0.85 : CAKE_BALL_SPEED;

    const ball: ActiveCakeBall = {
      id: crypto.randomUUID(),
      ownerId: owner.id,
      ownerName: owner.name,
      position: {
        x: owner.position.x + dir.x * (PLAYER_COLLIDER_RADIUS + radius + 4),
        y: owner.position.y - 6 + dir.y * (PLAYER_COLLIDER_RADIUS + radius + 2),
      },
      velocity: {
        x: dir.x * speed,
        y: dir.y * speed,
      },
      radius,
      kind,
      createdAt: now,
      expiresAt: now + CAKE_BALL_LIFETIME_MS,
    };

    this.active.push(ball);
    return this.toSnapshot(ball, now);
  }

  private addFloorSplat(position: Vec2, kind: CakeProjectileKind, now: number): CakeFloorSplat {
    const splat: CakeFloorSplat = {
      id: crypto.randomUUID(),
      position: {
        x: Math.round(clamp(position.x, PLAYABLE_BOUNDS.minX + 12, PLAYABLE_BOUNDS.maxX - 12)),
        y: Math.round(clamp(position.y, PLAYABLE_BOUNDS.minY + 12, PLAYABLE_BOUNDS.maxY - 12)),
      },
      kind,
      createdAt: now,
      expiresAt: now + CAKE_SPLAT_DURATION_MS,
      rotation: Math.round(((now % 360) * Math.PI) / 180 * 100) / 100,
    };
    if (this.splats.length >= CAKE_SPLAT_MAX_ACTIVE) {
      this.splats.shift();
    }
    this.splats.push(splat);
    return splat;
  }

  getFloorSplats(now: number = Date.now()): CakeFloorSplat[] {
    return this.splats
      .filter((s) => s.expiresAt > now)
      .map((s) => ({ ...s, position: { ...s.position } }));
  }

  pruneExpiredSplats(now: number): boolean {
    const before = this.splats.length;
    for (let i = this.splats.length - 1; i >= 0; i--) {
      if (this.splats[i].expiresAt <= now) {
        this.splats.splice(i, 1);
      }
    }
    return this.splats.length !== before;
  }

  hasSplats(): boolean {
    return this.splats.length > 0;
  }

  private toSnapshot(ball: ActiveCakeBall, now: number = ball.createdAt): CakeBallSnapshot {
    return {
      id: ball.id,
      ownerId: ball.ownerId,
      position: {
        x: Math.round(ball.position.x * 100) / 100,
        y: Math.round(ball.position.y * 100) / 100,
      },
      velocity: {
        x: Math.round(ball.velocity.x * 100) / 100,
        y: Math.round(ball.velocity.y * 100) / 100,
      },
      radius: ball.radius,
      kind: ball.kind,
      ageMs: Math.max(0, Math.round(now - ball.createdAt)),
      lifetimeMs: CAKE_BALL_LIFETIME_MS,
    };
  }

  getSnapshots(now: number = Date.now()): CakeBallSnapshot[] {
    return this.active.map((ball) => this.toSnapshot(ball, now));
  }

  hasActive(): boolean {
    return this.active.length > 0;
  }

  step(
    roomCode: string,
    players: readonly Player[],
    dtSeconds: number,
    now: number,
    balloons: readonly BalloonPublic[] = [],
  ): ProjectileStepResult {
    const splatsChangedFromPrune = this.pruneExpiredSplats(now);
    if (this.active.length === 0) {
      return {
        changed: splatsChangedFromPrune,
        hits: [],
        balloonHits: [],
        newSplats: [],
        splatsChanged: splatsChangedFromPrune,
      };
    }

    const hits: CakeBallHitEvent[] = [];
    const balloonHits: ProjectileBalloonHit[] = [];
    const newSplats: CakeFloorSplat[] = [];
    const hitBalloonIds = new Set<string>();
    const safeDt = clamp(dtSeconds, 0, 0.1);
    const balloonHitDistSq =
      (BALLOON_PROJECTILE_HIT_RADIUS + CAKE_BALL_RADIUS) *
      (BALLOON_PROJECTILE_HIT_RADIUS + CAKE_BALL_RADIUS);

    for (let i = this.active.length - 1; i >= 0; i--) {
      const ball = this.active[i];
      if (now >= ball.expiresAt) {
        if (ball.kind === 'whole_cake' || ball.kind === 'cake_slice') {
          newSplats.push(this.addFloorSplat(ball.position, ball.kind, now));
        }
        this.active.splice(i, 1);
        continue;
      }

      ball.position.x += ball.velocity.x * safeDt;
      ball.position.y += ball.velocity.y * safeDt;

      // Room walls check
      if (
        ball.position.x - ball.radius <= PLAYABLE_BOUNDS.minX ||
        ball.position.x + ball.radius >= PLAYABLE_BOUNDS.maxX ||
        ball.position.y - ball.radius <= PLAYABLE_BOUNDS.minY ||
        ball.position.y + ball.radius >= PLAYABLE_BOUNDS.maxY
      ) {
        if (ball.kind === 'whole_cake' || ball.kind === 'cake_slice') {
          newSplats.push(this.addFloorSplat(ball.position, ball.kind, now));
        }
        this.active.splice(i, 1);
        continue;
      }

      // Tall solid furniture check (cake balls sail low and splash on walls/tables/booths)
      let hitFurniture = false;
      for (let f = 0; f < WORLD_FURNITURE_COLLIDERS.length; f++) {
        const col = WORLD_FURNITURE_COLLIDERS[f];
        if (circleHitsRect(ball.position, ball.radius * 0.6, col.x, col.y, col.width, col.height)) {
          hitFurniture = true;
          break;
        }
      }
      if (hitFurniture) {
        if (ball.kind === 'whole_cake' || ball.kind === 'cake_slice') {
          newSplats.push(this.addFloorSplat(ball.position, ball.kind, now));
        }
        this.active.splice(i, 1);
        continue;
      }

      // Unpopped balloon check (pop once per balloon across simultaneous balls)
      let hitBalloon: BalloonPublic | null = null;
      for (let b = 0; b < balloons.length; b++) {
        const balloon = balloons[b];
        if (balloon.popped || hitBalloonIds.has(balloon.id)) {
          continue;
        }
        const dx = ball.position.x - balloon.position.x;
        const dy = ball.position.y - (balloon.position.y - 12);
        if (dx * dx + dy * dy <= balloonHitDistSq) {
          hitBalloon = balloon;
          break;
        }
      }
      if (hitBalloon) {
        hitBalloonIds.add(hitBalloon.id);
        balloonHits.push({
          projectileId: ball.id,
          ownerId: ball.ownerId,
          balloonId: hitBalloon.id,
          position: { x: Math.round(ball.position.x), y: Math.round(ball.position.y) },
        });
        this.active.splice(i, 1);
        continue;
      }

      // Player collision check (never self-hit / self-stun)
      let hitPlayer: Player | null = null;
      const hitDist = PLAYER_COLLIDER_RADIUS + ball.radius + 6;
      const hitDistSq = hitDist * hitDist;

      for (let p = 0; p < players.length; p++) {
        const player = players[p];
        if (player.id === ball.ownerId || player.connectionStatus !== 'connected') {
          continue;
        }
        const dx = ball.position.x - player.position.x;
        const dy = ball.position.y - (player.position.y - 8);
        if (dx * dx + dy * dy <= hitDistSq) {
          hitPlayer = player;
          break;
        }
      }

      if (hitPlayer) {
        // Controlled knockback impulse in projectile direction, capped to max velocity.
        const velMag = Math.hypot(ball.velocity.x, ball.velocity.y);
        const dirX = velMag > 0.001 ? ball.velocity.x / velMag : 0;
        const dirY = velMag > 0.001 ? ball.velocity.y / velMag : 1;

        const prevKb = hitPlayer.knockbackVelocity ?? { x: 0, y: 0 };
        let kbX = prevKb.x + dirX * CAKE_KNOCKBACK_STRENGTH;
        let kbY = prevKb.y + dirY * CAKE_KNOCKBACK_STRENGTH;
        const kbMag = Math.hypot(kbX, kbY);
        if (kbMag > CAKE_KNOCKBACK_MAX_VELOCITY) {
          const scale = CAKE_KNOCKBACK_MAX_VELOCITY / kbMag;
          kbX *= scale;
          kbY *= scale;
        }
        hitPlayer.knockbackVelocity = { x: kbX, y: kbY };

        // Exact 200ms movement stun (never stacks longer than now + CAKE_STUN_DURATION_MS)
        hitPlayer.stunnedUntil = Math.max(hitPlayer.stunnedUntil ?? 0, now + CAKE_STUN_DURATION_MS);

        // Apply frosting visual effect, short stun marker, and extra frosting smear for real cake/slice throws.
        const isBigCake = ball.kind === 'whole_cake' || ball.kind === 'cake_slice';
        const remaining = hitPlayer.statusEffects.filter(
          (e) =>
            e.effectType !== EFFECT_CAKE_HIT &&
            e.effectType !== EFFECT_CAKE_STUNNED &&
            (!isBigCake || e.effectType !== EFFECT_CAKE_SMEARED),
        );
        remaining.push(
          {
            id: crypto.randomUUID(),
            effectType: EFFECT_CAKE_HIT,
            startedAt: now,
            durationMs: CAKE_HIT_DURATION_MS,
            metadata: { fromPlayerId: ball.ownerId, kind: ball.kind },
          },
          {
            id: crypto.randomUUID(),
            effectType: EFFECT_CAKE_STUNNED,
            startedAt: now,
            durationMs: CAKE_STUN_DURATION_MS,
            metadata: { fromPlayerId: ball.ownerId, kind: ball.kind },
          },
        );
        if (isBigCake) {
          remaining.push({
            id: crypto.randomUUID(),
            effectType: EFFECT_CAKE_SMEARED,
            startedAt: now,
            durationMs: ball.kind === 'whole_cake' ? CAKE_SMEAR_DURATION_MS : CAKE_HIT_DURATION_MS,
            metadata: { fromPlayerId: ball.ownerId, kind: ball.kind },
          });
          newSplats.push(this.addFloorSplat(ball.position, ball.kind, now));
        }
        hitPlayer.statusEffects = remaining;

        hits.push({
          roomCode,
          projectileId: ball.id,
          attackerId: ball.ownerId,
          attackerName: ball.ownerName,
          targetId: hitPlayer.id,
          targetName: hitPlayer.name,
          position: { x: Math.round(ball.position.x), y: Math.round(ball.position.y) },
          kind: ball.kind,
          durationMs: CAKE_HIT_DURATION_MS,
          stunDurationMs: CAKE_STUN_DURATION_MS,
          knockbackVelocity: {
            x: Math.round(kbX * 100) / 100,
            y: Math.round(kbY * 100) / 100,
          },
          timestamp: now,
        });
        this.active.splice(i, 1);
      }
    }

    return {
      changed: true,
      hits,
      balloonHits,
      newSplats,
      splatsChanged: splatsChangedFromPrune || newSplats.length > 0,
    };
  }

  clear(): void {
    this.active.length = 0;
    this.splats.length = 0;
  }
}
