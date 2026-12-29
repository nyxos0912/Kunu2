import crypto from 'node:crypto';
import {
  CAKE_FED_DURATION_MS,
  CAKE_SLICE_COUNT,
  CAKE_SMEAR_DURATION_MS,
  EFFECT_CAKE_FED,
  EFFECT_CAKE_SMEARED,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_GOLDEN_KEY,
  type CakeLockState,
  type CakeSlice,
  type CakeStateSnapshot,
  type InventoryItem,
  type Player,
  type RoomErrorData,
} from '@shared/index.ts';

function cloneSlice(slice: CakeSlice): CakeSlice {
  return { ...slice };
}

function removeInventoryItemByType(player: Player, itemType: string): InventoryItem | null {
  const idx = player.inventory.items.findIndex((item) => item.itemType === itemType);
  if (idx === -1) return null;
  const [removed] = player.inventory.items.splice(idx, 1);
  return removed;
}

function upsertEffect(player: Player, effectType: string, startedAt: number, durationMs: number): void {
  const filtered = player.statusEffects.filter((effect) => effect.effectType !== effectType);
  filtered.push({
    id: crypto.randomUUID(),
    effectType,
    startedAt,
    durationMs,
  });
  player.statusEffects = filtered;
}

/**
 * Authoritative cake & slice lifecycle:
 * locked -> unlocked (BB + key, consumes key) -> cut (BB once, 4 unique slices)
 * -> pickup (atomic, 1 player per slice) -> feed (any held slice -> other player)
 * -> smear (Friend held slice -> Birthday Boy).
 */
export class CakeSystem {
  private lockState: CakeLockState = 'locked';
  private isCut = false;
  private unlockedAt: number | null = null;
  private cutAt: number | null = null;
  private slices: CakeSlice[] = [];

  getSnapshot(): CakeStateSnapshot {
    return {
      lockState: this.lockState,
      isCut: this.isCut,
      unlockedAt: this.unlockedAt,
      cutAt: this.cutAt,
      slices: this.slices.map(cloneSlice),
    };
  }

  unlock(actor: Player, now: number): { ok: true; data: CakeStateSnapshot } | { ok: false; error: RoomErrorData } {
    if (actor.role !== 'birthday_boy') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only the Birthday Boy can unlock the cake.' },
      };
    }
    if (this.lockState !== 'locked') {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'The cake is already unlocked.' },
      };
    }
    const keyIdx = actor.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
    if (keyIdx === -1) {
      return {
        ok: false,
        error: { code: 'MISSING_KEY', message: 'Find the Golden Key in the balloons first!' },
      };
    }

    actor.inventory.items.splice(keyIdx, 1);
    this.lockState = 'unlocked';
    this.unlockedAt = now;
    return { ok: true, data: this.getSnapshot() };
  }

  cut(actor: Player, now: number): { ok: true; data: CakeStateSnapshot } | { ok: false; error: RoomErrorData } {
    if (actor.role !== 'birthday_boy') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only the Birthday Boy can cut the cake.' },
      };
    }
    if (this.lockState !== 'unlocked') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'Unlock the cake before cutting it.' },
      };
    }
    if (this.isCut) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'The cake has already been cut.' },
      };
    }

    this.isCut = true;
    this.cutAt = now;
    this.slices = Array.from({ length: CAKE_SLICE_COUNT }, (_, index) => ({
      id: crypto.randomUUID(),
      index,
      status: 'available',
      holderId: null,
      consumedById: null,
      interactionKind: null,
    }));

    return { ok: true, data: this.getSnapshot() };
  }

  pickupSlice(
    actor: Player,
    requestedSliceId?: string,
  ): { ok: true; data: { slice: CakeSlice; snapshot: CakeStateSnapshot } } | { ok: false; error: RoomErrorData } {
    if (!this.isCut) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'The cake has not been cut yet.' },
      };
    }

    const alreadyHolding = actor.inventory.items.some((item) => item.itemType === ITEM_TYPE_CAKE_SLICE);
    if (alreadyHolding) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'You are already holding a cake slice!' },
      };
    }

    const slice = requestedSliceId
      ? this.slices.find((s) => s.id === requestedSliceId)
      : this.slices.find((s) => s.status === 'available');

    if (!slice) {
      return {
        ok: false,
        error: {
          code: requestedSliceId ? 'NOT_FOUND' : 'ALREADY_DONE',
          message: requestedSliceId ? 'That cake slice was not found.' : 'All cake slices have been taken.',
        },
      };
    }

    if (slice.status !== 'available' || slice.holderId !== null) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'Someone else already grabbed that slice!' },
      };
    }

    // Atomically assign slice ownership before adding inventory item.
    slice.status = 'held';
    slice.holderId = actor.id;

    actor.inventory.items.push({
      id: crypto.randomUUID(),
      itemType: ITEM_TYPE_CAKE_SLICE,
      category: 'food',
      label: `Cake Slice #${slice.index + 1}`,
      quantity: 1,
      metadata: { sliceId: slice.id, sliceIndex: slice.index },
    });

    return {
      ok: true,
      data: { slice: cloneSlice(slice), snapshot: this.getSnapshot() },
    };
  }

  feedSlice(
    actor: Player,
    target: Player,
    now: number,
  ): { ok: true; data: { slice: CakeSlice; snapshot: CakeStateSnapshot } } | { ok: false; error: RoomErrorData } {
    if (actor.id === target.id) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'Walk near another player to feed them cake!' },
      };
    }

    const slice = this.slices.find((s) => s.status === 'held' && s.holderId === actor.id);
    if (!slice) {
      return {
        ok: false,
        error: { code: 'MISSING_SLICE', message: 'Pick up a cake slice first!' },
      };
    }

    slice.status = 'consumed';
    slice.holderId = null;
    slice.consumedById = target.id;
    slice.interactionKind = 'feed';
    removeInventoryItemByType(actor, ITEM_TYPE_CAKE_SLICE);
    upsertEffect(target, EFFECT_CAKE_FED, now, CAKE_FED_DURATION_MS);

    return {
      ok: true,
      data: { slice: cloneSlice(slice), snapshot: this.getSnapshot() },
    };
  }

  smearSlice(
    actor: Player,
    birthdayBoy: Player,
    now: number,
  ): { ok: true; data: { slice: CakeSlice; durationMs: number; snapshot: CakeStateSnapshot } } | { ok: false; error: RoomErrorData } {
    if (actor.role !== 'friend') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only friends can smear frosting on the Birthday Boy!' },
      };
    }
    if (birthdayBoy.role !== 'birthday_boy') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'No Birthday Boy to smear right now.' },
      };
    }

    const slice = this.slices.find((s) => s.status === 'held' && s.holderId === actor.id);
    if (!slice) {
      return {
        ok: false,
        error: { code: 'MISSING_SLICE', message: 'Pick up a cake slice first!' },
      };
    }

    slice.status = 'consumed';
    slice.holderId = null;
    slice.consumedById = birthdayBoy.id;
    slice.interactionKind = 'smear';
    removeInventoryItemByType(actor, ITEM_TYPE_CAKE_SLICE);
    upsertEffect(birthdayBoy, EFFECT_CAKE_SMEARED, now, CAKE_SMEAR_DURATION_MS);

    return {
      ok: true,
      data: {
        slice: cloneSlice(slice),
        durationMs: CAKE_SMEAR_DURATION_MS,
        snapshot: this.getSnapshot(),
      },
    };
  }

  /**
   * Returns a slice held by a player who permanently leaves or expires.
   */
  releaseSliceHeldBy(playerId: string): boolean {
    const slice = this.slices.find((s) => s.status === 'held' && s.holderId === playerId);
    if (!slice) return false;
    slice.status = 'available';
    slice.holderId = null;
    return true;
  }

  allSlicesClaimedOrConsumed(): boolean {
    return this.isCut && this.slices.length === CAKE_SLICE_COUNT && this.slices.every((s) => s.status !== 'available');
  }

  /**
   * Consumes the actor's currently held cake slice when thrown as a projectile.
   * Marks it consumed so it cannot be duplicated or picked back up.
   */
  consumeHeldSliceForThrow(
    actor: Player,
  ): { slice: CakeSlice; snapshot: CakeStateSnapshot } | null {
    const slice = this.slices.find((s) => s.status === 'held' && s.holderId === actor.id);
    if (!slice) {
      return null;
    }
    slice.status = 'consumed';
    slice.holderId = null;
    slice.consumedById = null;
    slice.interactionKind = null;
    removeInventoryItemByType(actor, ITEM_TYPE_CAKE_SLICE);
    return {
      slice: cloneSlice(slice),
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Places a fresh cake from the fridge onto the table, resetting slices and
   * keeping it unlocked and uncut so everyone can blow candles and cut again.
   */
  renewCake(now: number): CakeStateSnapshot {
    this.lockState = 'unlocked';
    this.isCut = false;
    this.unlockedAt = now;
    this.cutAt = null;
    this.slices = [];
    return this.getSnapshot();
  }
}
