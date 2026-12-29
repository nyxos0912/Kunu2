import {
  EFFECT_CAKE_FED,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  EFFECT_CAKE_STUNNED,
  EFFECT_EATING_DINNER,
  EFFECT_EATING_SNACK,
  EFFECT_SLIDING,
  EFFECT_SLIP_FALL,
  EFFECT_SMOKING,
  EFFECT_SPILLING,
  PLAYER_COLLIDER_RADIUS,
  getDrinkBottleColor,
  getHeldSliceId,
  getHeldSnackInfo,
  hasDrinkBottle,
  hasFreshCake,
  hasGoldenKey,
  hasSnack,
  resolvePlayerCollisions,
  type AnimationState,
  type ConnectionStatus,
  type FacingDirection,
  type PlayerInput,
  type PlayerInventory,
  type PlayerRole,
  type PlayerSnapshot,
  type RoomSnapshot,
  type StatusEffect,
  type Vec2,
} from '@shared/index.ts';
import type { CollisionSystem } from './CollisionSystem.ts';
import { SpriteAnimator } from './SpriteAnimator.ts';

export interface RenderableEntity {
  id: string;
  name: string;
  role: PlayerRole;
  color: string;
  position: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  connectionStatus: ConnectionStatus;
  frameIndex: number;
  isLocal: boolean;
  hasKey: boolean;
  hasSlice: boolean;
  hasFreshCake: boolean;
  isCakeHit: boolean;
  isCakeSmeared: boolean;
  isCakeFed: boolean;
  isStunned: boolean;
  isSitting: boolean;
  seatId: string | null;
  hasDrinkBottle: boolean;
  drinkBottleColor: string;
  hasSnack: boolean;
  snackKind?: string;
  snackColor?: string;
  isEatingSnack: boolean;
  isEatingDinner: boolean;
  isSmoking: boolean;
  isSpilling: boolean;
  isSlipFall: boolean;
  isSliding: boolean;
  statusEffects: StatusEffect[];
}

interface SnapshotSample {
  serverTime: number;
  receivedAt: number;
  position: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
}

interface ManagedEntity {
  id: string;
  name: string;
  role: PlayerRole;
  color: string;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  connectionStatus: ConnectionStatus;
  inventory: PlayerInventory;
  statusEffects: StatusEffect[];
  animator: SpriteAnimator;
  isLocal: boolean;
  renderOffset: Vec2;
  history: SnapshotSample[];
  seatId: string | null;
  isSitting: boolean;
}

const INTERPOLATION_DELAY_MS = 95;
const MAX_HISTORY_SAMPLES = 24;
const MAX_PENDING_INPUTS = 120;

export class EntityManager {
  private readonly entities = new Map<string, ManagedEntity>();
  private readonly pendingInputs: PlayerInput[] = [];
  private localPlayerId: string | null = null;
  private nextInputSeq = 1;
  private roomPaused = false;
  private readonly collisionSystem: CollisionSystem;

  constructor(collisionSystem: CollisionSystem) {
    this.collisionSystem = collisionSystem;
  }

  setLocalPlayerId(playerId: string | null): void {
    this.localPlayerId = playerId;
    this.pendingInputs.length = 0;
  }

  getLocalPlayerId(): string | null {
    return this.localPlayerId;
  }

  clear(): void {
    this.entities.clear();
    this.pendingInputs.length = 0;
    this.localPlayerId = null;
    this.roomPaused = false;
  }

  getRoomPaused(): boolean {
    return this.roomPaused;
  }

  applySnapshot(snapshot: RoomSnapshot, nowMs: number = performance.now()): void {
    this.roomPaused = snapshot.phase !== 'active';
    const seenIds = new Set<string>();

    for (const snap of snapshot.players) {
      seenIds.add(snap.id);
      const isLocal = snap.id === this.localPlayerId;
      let entity = this.entities.get(snap.id);

      if (!entity) {
        entity = {
          id: snap.id,
          name: snap.name,
          role: snap.role,
          color: snap.color,
          position: { x: snap.position.x, y: snap.position.y },
          velocity: { x: snap.velocity.x, y: snap.velocity.y },
          facing: snap.facing,
          animationState: snap.animationState,
          connectionStatus: snap.connectionStatus,
          inventory: snap.inventory,
          statusEffects: snap.statusEffects,
          animator: new SpriteAnimator(),
          isLocal,
          renderOffset: { x: 0, y: 0 },
          history: [],
          seatId: snap.seatId ?? null,
          isSitting: Boolean(snap.isSitting ?? snap.seatId),
        };
        this.entities.set(snap.id, entity);
      }

      entity.name = snap.name;
      entity.role = snap.role;
      entity.color = snap.color;
      entity.connectionStatus = snap.connectionStatus;
      entity.inventory = snap.inventory;
      entity.statusEffects = snap.statusEffects;
      entity.seatId = snap.seatId ?? null;
      entity.isSitting = Boolean(snap.isSitting ?? snap.seatId);
      entity.isLocal = isLocal;

      if (isLocal) {
        this.reconcileLocalEntity(entity, snap);
      } else {
        this.pushRemoteSample(entity, snap, snapshot.serverTime, nowMs);
      }
    }

    for (const id of this.entities.keys()) {
      if (!seenIds.has(id)) {
        this.entities.delete(id);
      }
    }
  }

  private reconcileLocalEntity(entity: ManagedEntity, snap: PlayerSnapshot): void {
    const prevRenderX = entity.position.x + entity.renderOffset.x;
    const prevRenderY = entity.position.y + entity.renderOffset.y;

    while (
      this.pendingInputs.length > 0 &&
      this.pendingInputs[0].seq <= snap.lastProcessedInputSeq
    ) {
      this.pendingInputs.shift();
    }

    let reconciledPos: Vec2 = { x: snap.position.x, y: snap.position.y };
    let reconciledFacing = snap.facing;

    const serverStunned = snap.statusEffects.some(
      (e) => e.effectType === EFFECT_CAKE_STUNNED || e.effectType === EFFECT_SLIP_FALL,
    );
    const serverSitting = Boolean(snap.isSitting ?? snap.seatId);

    if (!this.roomPaused && snap.connectionStatus === 'connected' && !serverStunned && !serverSitting) {
      for (let i = 0; i < this.pendingInputs.length; i++) {
        const input = this.pendingInputs[i];
        const step = this.collisionSystem.step(
          reconciledPos,
          reconciledFacing,
          input.moveX,
          input.moveY,
          input.dt,
        );
        reconciledPos = step.position;
        reconciledFacing = step.facing;
      }
    } else if (serverStunned || this.roomPaused || snap.connectionStatus !== 'connected') {
      this.pendingInputs.length = 0;
    }

    const errX = prevRenderX - reconciledPos.x;
    const errY = prevRenderY - reconciledPos.y;
    const errDist = Math.hypot(errX, errY);

    entity.position = reconciledPos;
    if (this.roomPaused) {
      entity.velocity = { x: 0, y: 0 };
      entity.animationState = 'idle';
      entity.facing = snap.facing;
    } else if (this.pendingInputs.length === 0) {
      entity.velocity = { x: snap.velocity.x, y: snap.velocity.y };
      entity.animationState = snap.animationState;
      entity.facing = snap.facing;
    }

    if (errDist > 0.25 && errDist < 96) {
      entity.renderOffset = { x: errX, y: errY };
    } else {
      entity.renderOffset = { x: 0, y: 0 };
    }
  }

  private pushRemoteSample(
    entity: ManagedEntity,
    snap: PlayerSnapshot,
    serverTime: number,
    receivedAt: number,
  ): void {
    const last = entity.history[entity.history.length - 1];
    if (
      last &&
      last.serverTime >= serverTime &&
      Math.hypot(last.position.x - snap.position.x, last.position.y - snap.position.y) < 0.05
    ) {
      last.facing = snap.facing;
      last.animationState = snap.animationState;
      return;
    }

    entity.history.push({
      serverTime,
      receivedAt,
      position: { x: snap.position.x, y: snap.position.y },
      facing: snap.facing,
      animationState: snap.animationState,
    });

    if (entity.history.length > MAX_HISTORY_SAMPLES) {
      entity.history.shift();
    }

    entity.velocity = { x: snap.velocity.x, y: snap.velocity.y };
  }

  predictLocalInput(moveVec: Vec2, dtSeconds: number): PlayerInput | null {
    if (!this.localPlayerId || this.roomPaused) {
      return null;
    }

    const entity = this.entities.get(this.localPlayerId);
    if (!entity || entity.connectionStatus !== 'connected') {
      return null;
    }

    const isStunned = entity.statusEffects.some(
      (e) => e.effectType === EFFECT_CAKE_STUNNED || e.effectType === EFFECT_SLIP_FALL,
    );
    if (isStunned) {
      return null;
    }

    const isMoving = Math.hypot(moveVec.x, moveVec.y) > 0.01;
    const wasMoving = Math.hypot(entity.velocity.x, entity.velocity.y) > 0.01;

    if (!isMoving && !wasMoving) {
      return null;
    }

    const input: PlayerInput = {
      seq: this.nextInputSeq++,
      moveX: moveVec.x,
      moveY: moveVec.y,
      dt: dtSeconds,
      timestamp: Date.now(),
    };

    if (entity.isSitting && isMoving) {
      // Let the server cleanly stand us up at exitPosition on movement input
      // instead of sliding through the chair/table collider locally.
      this.pendingInputs.push(input);
      if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
        this.pendingInputs.shift();
      }
      return input;
    }

    const result = this.collisionSystem.step(
      entity.position,
      entity.facing,
      input.moveX,
      input.moveY,
      input.dt,
    );

    entity.position = result.position;
    entity.velocity = result.velocity;
    entity.facing = result.facing;
    entity.animationState = result.isMoving ? 'walk' : 'idle';

    const bodies = Array.from(this.entities.values()).filter(
      (item) => item.connectionStatus === 'connected' && !item.isSitting,
    );
    if (bodies.length > 1) {
      resolvePlayerCollisions(bodies, PLAYER_COLLIDER_RADIUS);
    }

    this.pendingInputs.push(input);
    if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
      this.pendingInputs.shift();
    }

    return input;
  }

  update(dtMs: number, nowMs: number = performance.now()): void {
    const renderTime = nowMs - INTERPOLATION_DELAY_MS;
    const offsetDecay = Math.exp(-dtMs * 0.018);

    for (const entity of this.entities.values()) {
      if (entity.isLocal) {
        entity.renderOffset.x *= offsetDecay;
        entity.renderOffset.y *= offsetDecay;
        if (Math.abs(entity.renderOffset.x) < 0.05) entity.renderOffset.x = 0;
        if (Math.abs(entity.renderOffset.y) < 0.05) entity.renderOffset.y = 0;
      } else if (entity.history.length > 0) {
        this.interpolateRemote(entity, renderTime);
      }

      entity.animator.setState(entity.animationState, entity.facing);
      entity.animator.update(dtMs);
    }
  }

  private interpolateRemote(entity: ManagedEntity, renderTime: number): void {
    const samples = entity.history;
    if (samples.length === 1) {
      const only = samples[0];
      entity.position.x = only.position.x;
      entity.position.y = only.position.y;
      entity.facing = only.facing;
      entity.animationState = only.animationState;
      return;
    }

    let older = samples[0];
    let newer = samples[samples.length - 1];

    if (renderTime <= samples[0].receivedAt) {
      entity.position.x = samples[0].position.x;
      entity.position.y = samples[0].position.y;
      entity.facing = samples[0].facing;
      entity.animationState = samples[0].animationState;
      return;
    }

    if (renderTime >= newer.receivedAt) {
      entity.position.x = newer.position.x;
      entity.position.y = newer.position.y;
      entity.facing = newer.facing;
      entity.animationState = newer.animationState;
      return;
    }

    for (let i = 0; i < samples.length - 1; i++) {
      if (samples[i].receivedAt <= renderTime && samples[i + 1].receivedAt >= renderTime) {
        older = samples[i];
        newer = samples[i + 1];
        break;
      }
    }

    const span = newer.receivedAt - older.receivedAt;
    const t = span > 0 ? Math.max(0, Math.min(1, (renderTime - older.receivedAt) / span)) : 1;

    entity.position.x = older.position.x + (newer.position.x - older.position.x) * t;
    entity.position.y = older.position.y + (newer.position.y - older.position.y) * t;
    entity.facing = newer.facing;
    entity.animationState = newer.animationState;
  }

  getRenderableEntities(): RenderableEntity[] {
    const list: RenderableEntity[] = [];
    for (const entity of this.entities.values()) {
      list.push({
        id: entity.id,
        name: entity.name,
        role: entity.role,
        color: entity.color,
        position: {
          x: entity.position.x + (entity.isLocal ? entity.renderOffset.x : 0),
          y: entity.position.y + (entity.isLocal ? entity.renderOffset.y : 0),
        },
        facing: entity.facing,
        animationState: entity.animationState,
        connectionStatus: entity.connectionStatus,
        frameIndex: entity.animator.getFrameIndex(),
        isLocal: entity.isLocal,
        hasKey: hasGoldenKey(entity.inventory),
        hasSlice: getHeldSliceId(entity.inventory) !== null,
        hasFreshCake: hasFreshCake(entity.inventory),
        isCakeHit: entity.statusEffects.some((e) => e.effectType === EFFECT_CAKE_HIT),
        isCakeSmeared: entity.statusEffects.some((e) => e.effectType === EFFECT_CAKE_SMEARED),
        isCakeFed: entity.statusEffects.some((e) => e.effectType === EFFECT_CAKE_FED),
        isStunned: entity.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED),
        isSitting: entity.isSitting,
        seatId: entity.seatId,
        hasDrinkBottle: hasDrinkBottle(entity.inventory),
        drinkBottleColor: getDrinkBottleColor(entity.inventory),
        hasSnack: hasSnack(entity.inventory),
        snackKind: getHeldSnackInfo(entity.inventory)?.kind,
        snackColor: getHeldSnackInfo(entity.inventory)?.color,
        isEatingSnack: entity.statusEffects.some((e) => e.effectType === EFFECT_EATING_SNACK),
        isEatingDinner: entity.statusEffects.some((e) => e.effectType === EFFECT_EATING_DINNER),
        isSmoking: entity.statusEffects.some((e) => e.effectType === EFFECT_SMOKING),
        isSpilling: entity.statusEffects.some((e) => e.effectType === EFFECT_SPILLING),
        isSlipFall: entity.statusEffects.some((e) => e.effectType === EFFECT_SLIP_FALL),
        isSliding: entity.statusEffects.some((e) => e.effectType === EFFECT_SLIDING),
        statusEffects: entity.statusEffects,
      });
    }
    return list;
  }

  getLocalPosition(): Vec2 | null {
    if (!this.localPlayerId) return null;
    const entity = this.entities.get(this.localPlayerId);
    if (!entity) return null;
    return {
      x: entity.position.x + entity.renderOffset.x,
      y: entity.position.y + entity.renderOffset.y,
    };
  }
}
