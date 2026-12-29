import crypto from 'node:crypto';
import {
  BOTTLE_LOUNGE_SEAT_IDS,
  BOTTLE_SPIN_DURATION_MS,
  BOTTLE_TAG_DURATION_MS,
  BOTTLE_TAG_LABEL,
  distanceBetween,
  findSeatById,
  getBottleTableCenter,
  type BottleState,
  type Player,
} from '@shared/index.ts';

function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export interface BottleSpinOutcome {
  state: BottleState;
  landed: boolean;
  taggedPlayerId: string | null;
  taggedPlayerName: string | null;
  selectedSeatId: string | null;
  spunByName: string;
}

/**
 * Server-authoritative Spin-the-Bottle state machine for the 4-sofa TV lounge table.
 * Chooses uniformly at random among connected players sitting on the 4 sofas
 * (or nearby players standing around the table if fewer than 1 seated),
 * spins 5-8 full turns, and reveals the tag once the bottle stops rotating.
 */
export class BottleSystem {
  private angleRad = -Math.PI / 2;
  private startAngleRad = -Math.PI / 2;
  private targetAngleRad = -Math.PI / 2;
  private isSpinning = false;
  private spinStartedAt: number | null = null;
  private spinDurationMs = BOTTLE_SPIN_DURATION_MS;
  private spunByPlayerId: string | null = null;
  private spunByName: string | null = null;
  private selectedSeatId: string | null = null;
  private taggedPlayerId: string | null = null;
  private taggedPlayerName: string | null = null;
  private pendingSeatId: string | null = null;
  private pendingPlayerId: string | null = null;
  private pendingPlayerName: string | null = null;
  private taggedUntil: number | null = null;
  private revision = 0;

  getState(): BottleState {
    return {
      angleRad: this.angleRad,
      startAngleRad: this.startAngleRad,
      targetAngleRad: this.targetAngleRad,
      isSpinning: this.isSpinning,
      spinStartedAt: this.spinStartedAt,
      spinDurationMs: this.spinDurationMs,
      spunByPlayerId: this.spunByPlayerId,
      spunByName: this.spunByName,
      selectedSeatId: this.selectedSeatId,
      taggedPlayerId: this.taggedPlayerId,
      taggedPlayerName: this.taggedPlayerName,
      tagLabel: BOTTLE_TAG_LABEL,
      taggedUntil: this.taggedUntil,
      revision: this.revision,
    };
  }

  spin(actor: Player, players: Iterable<Player>, now: number): BottleState {
    const center = getBottleTableCenter();
    const loungeSeatSet = new Set<string>(BOTTLE_LOUNGE_SEAT_IDS);
    const connectedPlayers = Array.from(players).filter(
      (p) => p.connectionStatus === 'connected',
    );

    const seatedCandidates = connectedPlayers.filter(
      (p) => p.seatId && loungeSeatSet.has(p.seatId),
    );
    const nearbyCandidates = connectedPlayers.filter(
      (p) => distanceBetween(p.position, center) <= 175,
    );

    let targetAngle = 0;
    let chosenSeatId: string | null = null;
    let chosenPlayer: Player | null = null;

    if (seatedCandidates.length > 0) {
      const idx = crypto.randomInt(seatedCandidates.length);
      chosenPlayer = seatedCandidates[idx];
      chosenSeatId = chosenPlayer.seatId ?? null;
      const seat = chosenSeatId ? findSeatById(chosenSeatId) : null;
      const targetPos = seat ? seat.position : chosenPlayer.position;
      targetAngle = Math.atan2(targetPos.y - center.y, targetPos.x - center.x);
    } else if (nearbyCandidates.length > 0) {
      const idx = crypto.randomInt(nearbyCandidates.length);
      chosenPlayer = nearbyCandidates[idx];
      targetAngle = Math.atan2(
        chosenPlayer.position.y - center.y,
        chosenPlayer.position.x - center.x,
      );
    } else {
      const idx = crypto.randomInt(BOTTLE_LOUNGE_SEAT_IDS.length);
      chosenSeatId = BOTTLE_LOUNGE_SEAT_IDS[idx];
      const seat = findSeatById(chosenSeatId);
      if (seat) {
        targetAngle = Math.atan2(seat.position.y - center.y, seat.position.x - center.x);
      }
    }

    const baseStart = normalizeAngle(this.angleRad);
    const baseTarget = normalizeAngle(targetAngle);
    let delta = baseTarget - baseStart;
    if (delta < 0) delta += Math.PI * 2;
    const fullTurns = 5 + crypto.randomInt(4); // 5 to 8 full spins
    const totalTarget = baseStart + fullTurns * Math.PI * 2 + delta;

    this.startAngleRad = baseStart;
    this.angleRad = baseStart;
    this.targetAngleRad = totalTarget;
    this.isSpinning = true;
    this.spinStartedAt = now;
    this.spinDurationMs = BOTTLE_SPIN_DURATION_MS;
    this.spunByPlayerId = actor.id;
    this.spunByName = actor.name;
    this.pendingSeatId = chosenSeatId;
    this.pendingPlayerId = chosenPlayer ? chosenPlayer.id : null;
    this.pendingPlayerName = chosenPlayer ? chosenPlayer.name : null;

    // Clear previous reveal while spinning for suspense
    this.selectedSeatId = null;
    this.taggedPlayerId = null;
    this.taggedPlayerName = null;
    this.taggedUntil = null;
    this.revision += 1;

    return this.getState();
  }

  tick(now: number): { landed: BottleSpinOutcome | null; expired: boolean } {
    if (this.isSpinning && this.spinStartedAt !== null) {
      if (now >= this.spinStartedAt + this.spinDurationMs) {
        this.isSpinning = false;
        this.angleRad = normalizeAngle(this.targetAngleRad);
        this.startAngleRad = this.angleRad;
        this.targetAngleRad = this.angleRad;
        this.spinStartedAt = null;
        this.selectedSeatId = this.pendingSeatId;
        this.taggedPlayerId = this.pendingPlayerId;
        this.taggedPlayerName = this.pendingPlayerName;
        this.taggedUntil = this.taggedPlayerId ? now + BOTTLE_TAG_DURATION_MS : null;
        const spunByName = this.spunByName ?? 'Someone';
        this.pendingSeatId = null;
        this.pendingPlayerId = null;
        this.pendingPlayerName = null;
        this.revision += 1;
        return {
          landed: {
            state: this.getState(),
            landed: true,
            taggedPlayerId: this.taggedPlayerId,
            taggedPlayerName: this.taggedPlayerName,
            selectedSeatId: this.selectedSeatId,
            spunByName,
          },
          expired: false,
        };
      }
      return { landed: null, expired: false };
    }

    if (this.taggedUntil !== null && now >= this.taggedUntil) {
      this.taggedPlayerId = null;
      this.taggedPlayerName = null;
      this.selectedSeatId = null;
      this.taggedUntil = null;
      this.revision += 1;
      return { landed: null, expired: true };
    }

    return { landed: null, expired: false };
  }
}
