import {
  isNearZone,
  type PartyZoneId,
  type Player,
  type RoomErrorData,
} from '@shared/index.ts';

const MAX_TRACKED_EVENT_IDS = 512;

/**
 * Reusable server-side interaction guard enforcing:
 * - Active/connected player identity
 * - Zone proximity checks
 * - Per-player action cooldowns
 * - Bounded idempotency eventId deduplication
 */
export class InteractionSystem {
  private readonly cooldowns = new Map<string, number>();
  private readonly seenEventIds = new Set<string>();
  private readonly eventIdOrder: string[] = [];

  getRemainingCooldownMs(playerId: string, actionKey: string, cooldownMs: number, now: number): number {
    const key = `${playerId}:${actionKey}`;
    const last = this.cooldowns.get(key);
    if (last === undefined) return 0;
    return Math.max(0, cooldownMs - (now - last));
  }

  checkCooldown(playerId: string, actionKey: string, cooldownMs: number, now: number): RoomErrorData | null {
    if (this.getRemainingCooldownMs(playerId, actionKey, cooldownMs, now) > 0) {
      return {
        code: 'COOLDOWN',
        message: 'Please wait a moment before trying that again.',
      };
    }
    return null;
  }

  markCooldown(playerId: string, actionKey: string, now: number): void {
    this.cooldowns.set(`${playerId}:${actionKey}`, now);
  }

  isDuplicateEvent(eventId: string | undefined): boolean {
    if (!eventId) {
      return false;
    }
    return this.seenEventIds.has(eventId);
  }

  recordEventId(eventId: string | undefined): void {
    if (!eventId || this.seenEventIds.has(eventId)) {
      return;
    }
    this.seenEventIds.add(eventId);
    this.eventIdOrder.push(eventId);
    if (this.eventIdOrder.length > MAX_TRACKED_EVENT_IDS) {
      const oldest = this.eventIdOrder.shift();
      if (oldest) {
        this.seenEventIds.delete(oldest);
      }
    }
  }

  validateZoneProximity(player: Player, zoneId: PartyZoneId): RoomErrorData | null {
    if (!isNearZone(player.position, zoneId)) {
      return {
        code: 'OUT_OF_RANGE',
        message: 'Move closer to interact with that.',
      };
    }
    return null;
  }

  clearPlayer(playerId: string): void {
    const prefix = `${playerId}:`;
    for (const key of this.cooldowns.keys()) {
      if (key.startsWith(prefix)) {
        this.cooldowns.delete(key);
      }
    }
  }

  clear(): void {
    this.cooldowns.clear();
    this.seenEventIds.clear();
    this.eventIdOrder.length = 0;
  }
}
