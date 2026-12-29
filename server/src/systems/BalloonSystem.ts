import crypto from 'node:crypto';
import {
  BALLOON_ANCHORS,
  BALLOON_COUNT,
  BALLOON_PALETTE,
  ITEM_TYPE_GOLDEN_KEY,
  type BalloonPublic,
  type BalloonStateSnapshot,
  type InventoryItem,
  type Player,
  type RoomErrorData,
} from '@shared/index.ts';

interface InternalBalloon extends BalloonPublic {
  hasKey: boolean;
}

export interface BalloonPopResult {
  balloon: BalloonPublic;
  containedKey: boolean;
  keyHolderId: string | null;
  keyPendingForBirthdayBoy: boolean;
  snapshot: BalloonStateSnapshot;
}

/**
 * Authoritative balloon manager with exactly 12 unique floating balloons.
 * Secret key balloon ID stays strictly private on the server until popped.
 */
export class BalloonSystem {
  private readonly balloons: InternalBalloon[];
  private readonly keyBalloonId: string;
  private keyDiscovered = false;
  private keyPendingForBirthdayBoy = false;
  private keyHolderId: string | null = null;

  constructor(options?: { forcedKeyIndex?: number }) {
    const chosenKeyIndex =
      options?.forcedKeyIndex !== undefined &&
      options.forcedKeyIndex >= 0 &&
      options.forcedKeyIndex < BALLOON_COUNT
        ? options.forcedKeyIndex
        : crypto.randomInt(0, BALLOON_COUNT);

    this.balloons = BALLOON_ANCHORS.slice(0, BALLOON_COUNT).map((pos, index) => ({
      id: crypto.randomUUID(),
      index,
      position: { x: pos.x, y: pos.y },
      color: BALLOON_PALETTE[index % BALLOON_PALETTE.length],
      popped: false,
      poppedByPlayerId: null,
      poppedAt: null,
      hasKey: index === chosenKeyIndex,
    }));

    this.keyBalloonId = this.balloons[chosenKeyIndex].id;
  }

  private toPublic(balloon: InternalBalloon): BalloonPublic {
    return {
      id: balloon.id,
      index: balloon.index,
      position: { x: balloon.position.x, y: balloon.position.y },
      color: balloon.color,
      popped: balloon.popped,
      poppedByPlayerId: balloon.poppedByPlayerId,
      poppedAt: balloon.poppedAt,
    };
  }

  getSnapshot(): BalloonStateSnapshot {
    return {
      items: this.balloons.map((b) => this.toPublic(b)),
      keyDiscovered: this.keyDiscovered,
      keyPendingForBirthdayBoy: this.keyPendingForBirthdayBoy,
      keyHolderId: this.keyHolderId,
    };
  }

  findBalloon(balloonId: string): BalloonPublic | null {
    const found = this.balloons.find((b) => b.id === balloonId);
    return found ? this.toPublic(found) : null;
  }

  /**
   * Used exclusively by server tests/internal checks — never serialized to clients.
   */
  getSecretKeyBalloonIdForTest(): string {
    return this.keyBalloonId;
  }

  private grantKeyToPlayer(player: Player): void {
    const alreadyHas = player.inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
    if (!alreadyHas) {
      const keyItem: InventoryItem = {
        id: crypto.randomUUID(),
        itemType: ITEM_TYPE_GOLDEN_KEY,
        category: 'key',
        label: 'Golden Cake Key',
        quantity: 1,
        metadata: { source: 'balloon' },
      };
      player.inventory.items.push(keyItem);
    }
    this.keyHolderId = player.id;
    this.keyPendingForBirthdayBoy = false;
  }

  /**
   * Automatically delivers a pending key when the Birthday Boy joins or reconnects.
   */
  deliverPendingKeyIfEligible(player: Player): boolean {
    if (player.role !== 'birthday_boy') {
      return false;
    }
    if (this.keyDiscovered && this.keyPendingForBirthdayBoy) {
      this.grantKeyToPlayer(player);
      return true;
    }
    return false;
  }

  markKeyConsumed(): void {
    this.keyHolderId = null;
    this.keyPendingForBirthdayBoy = false;
  }

  pop(
    balloonId: string,
    actor: Player,
    birthdayBoy: Player | undefined,
    now: number,
  ): { ok: true; data: BalloonPopResult } | { ok: false; error: RoomErrorData } {
    const target = this.balloons.find((b) => b.id === balloonId);
    if (!target) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'That balloon could not be found.' },
      };
    }

    if (target.popped) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'That balloon was already popped!' },
      };
    }

    // Atomically mark popped before determining reward to prevent race duplicates.
    target.popped = true;
    target.poppedByPlayerId = actor.id;
    target.poppedAt = now;

    const containedKey = target.id === this.keyBalloonId;
    if (containedKey && !this.keyDiscovered) {
      this.keyDiscovered = true;
      if (birthdayBoy) {
        // Grant immediately even if BB is temporarily disconnected so it survives reconnect.
        this.grantKeyToPlayer(birthdayBoy);
      } else {
        this.keyPendingForBirthdayBoy = true;
        this.keyHolderId = null;
      }
    }

    return {
      ok: true,
      data: {
        balloon: this.toPublic(target),
        containedKey,
        keyHolderId: this.keyHolderId,
        keyPendingForBirthdayBoy: this.keyPendingForBirthdayBoy,
        snapshot: this.getSnapshot(),
      },
    };
  }
}
