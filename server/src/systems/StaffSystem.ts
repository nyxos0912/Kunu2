import {
  STAFF_SPEECH_DURATION_MS,
  STAFF_WALK_SPEED,
  distanceBetween,
  findSeatById,
  getDrinkBottleColor,
  getWaitressCornerAnchor,
  hasDrinkBottle,
  isBanquetSeatId,
  type DinnerOrderState,
  type FacingDirection,
  type Player,
  type StaffCarryKind,
  type StaffNpcState,
  type StaffRole,
  type StaffStateSnapshot,
  type Vec2,
} from '@shared/index.ts';

interface InternalNpc extends StaffNpcState {
  waypoints: Vec2[];
  patrolPoints: Vec2[];
  patrolIndex: number;
  pauseUntil: number;
  nextGreetingAt: number;
  kissingPlayerId?: string | null;
  kissingUntil?: number | null;
  coupleDancing?: boolean;
  clappingUntil?: number | null;
}

type DiningTaskPhase =
  | { kind: 'idle' }
  | { kind: 'walking_to_ask'; playerId: string; seatId: string }
  | { kind: 'waiting_response'; playerId: string; seatId: string }
  | { kind: 'going_to_counter'; playerId: string; seatId: string }
  | { kind: 'delivering'; playerId: string; seatId: string }
  | { kind: 'returning_home' };

const DJ_POS: Vec2 = { x: 204, y: 128 };
const DRINKS_HOME: Vec2 = { x: 572, y: 162 };
const SNACKS_HOME: Vec2 = { x: 510, y: 166 };
const DINING_HOME: Vec2 = { x: 538, y: 174 };

const NORTH_LANE_Y = 166;
const SOUTH_LANE_Y = 362;
const WEST_LANE_X = 506;
const EAST_LANE_X = 1084;

function faceToward(from: Vec2, to: Vec2, fallback: FacingDirection): FacingDirection {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? 'right' : 'left';
  }
  return dy > 0 ? 'down' : 'up';
}

function getServiceStandForSeat(seatId: string): { pos: Vec2; facing: FacingDirection; side: 'n' | 's' | 'w' | 'e' } | null {
  const seat = findSeatById(seatId);
  if (!seat || !isBanquetSeatId(seatId)) return null;
  if (seatId.startsWith('chair_n_')) {
    return { pos: { x: seat.position.x, y: NORTH_LANE_Y }, facing: 'down', side: 'n' };
  }
  if (seatId.startsWith('chair_s_')) {
    return { pos: { x: seat.position.x, y: SOUTH_LANE_Y }, facing: 'up', side: 's' };
  }
  if (seatId.startsWith('chair_w_')) {
    return { pos: { x: WEST_LANE_X, y: seat.position.y }, facing: 'right', side: 'w' };
  }
  if (seatId.startsWith('chair_e_')) {
    return { pos: { x: EAST_LANE_X, y: seat.position.y }, facing: 'left', side: 'e' };
  }
  return null;
}

/**
 * Computes a collision-free waypoint path around the banquet dining table
 * using the four clear perimeter service lanes (north/west/south/east).
 */
function buildBanquetLanePath(from: Vec2, to: Vec2, targetSide?: 'n' | 's' | 'w' | 'e'): Vec2[] {
  const startIsSouth = from.y > 320;
  const endIsSouth = targetSide === 's' || to.y > 320;
  const endIsEast = targetSide === 'e' || to.x > 1050;
  const startIsEast = from.x > 1050;

  const path: Vec2[] = [];
  const pushUnique = (pt: Vec2) => {
    const prev = path[path.length - 1] ?? from;
    if (distanceBetween(prev, pt) > 6) {
      path.push(pt);
    }
  };

  if (startIsSouth && !endIsSouth) {
    if (startIsEast || endIsEast) {
      pushUnique({ x: EAST_LANE_X, y: SOUTH_LANE_Y });
      pushUnique({ x: EAST_LANE_X, y: NORTH_LANE_Y });
    } else {
      pushUnique({ x: WEST_LANE_X, y: SOUTH_LANE_Y });
      pushUnique({ x: WEST_LANE_X, y: NORTH_LANE_Y });
    }
  } else if (!startIsSouth && endIsSouth) {
    if (startIsEast || endIsEast) {
      pushUnique({ x: EAST_LANE_X, y: NORTH_LANE_Y });
      pushUnique({ x: EAST_LANE_X, y: SOUTH_LANE_Y });
    } else {
      pushUnique({ x: WEST_LANE_X, y: NORTH_LANE_Y });
      pushUnique({ x: WEST_LANE_X, y: SOUTH_LANE_Y });
    }
  } else if (startIsEast && !endIsEast && from.y > 190 && from.y < 330) {
    pushUnique({ x: EAST_LANE_X, y: NORTH_LANE_Y });
  } else if (!startIsEast && endIsEast && to.y > 190 && to.y < 330) {
    pushUnique({ x: EAST_LANE_X, y: NORTH_LANE_Y });
  }

  pushUnique({ ...to });
  return path;
}

export class StaffSystem {
  private readonly npcs: InternalNpc[];
  private readonly dinnerOrders = new Map<string, DinnerOrderState>();
  private readonly declinedSeats = new Set<string>(); // `${playerId}:${seatId}`
  private readonly askQueue: Array<{ playerId: string; seatId: string }> = [];
  private diningTask: DiningTaskPhase = { kind: 'idle' };

  constructor() {
    const now = Date.now();
    this.npcs = [
      {
        id: 'npc_dj',
        role: 'dj',
        name: 'DJ Max',
        position: { ...DJ_POS },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [],
        patrolIndex: 0,
        pauseUntil: 0,
        nextGreetingAt: now + 8_000,
      },
      {
        id: 'npc_waitress_drinks',
        role: 'drinks_waitress',
        name: 'Mia · Drinks',
        position: { ...DRINKS_HOME },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'drinks_tray',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 572, y: 162 },
          { x: 646, y: 162 },
          { x: 688, y: 162 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 2_500,
        nextGreetingAt: now + 6_500,
      },
      {
        id: 'npc_waitress_snacks',
        role: 'snacks_waitress',
        name: 'Zoya · Snacks',
        position: { ...SNACKS_HOME },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'snacks_tray',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 510, y: 166 },
          { x: 506, y: 242 },
          { x: 506, y: 344 },
          { x: 556, y: 362 },
          { x: 506, y: 344 },
          { x: 506, y: 242 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 3_000,
        nextGreetingAt: now + 9_500,
      },
      {
        id: 'npc_waitress_dining',
        role: 'dining_waitress',
        name: 'Aisha · Dining',
        position: { ...DINING_HOME },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [],
        patrolIndex: 0,
        pauseUntil: 0,
        nextGreetingAt: 0,
      },
      {
        id: 'npc_dancer_1',
        role: 'dancer',
        name: 'Bella',
        position: { x: 185, y: 262 },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 185, y: 262 },
          { x: 264, y: 274 },
          { x: 432, y: 318 },
          { x: 438, y: 408 },
          { x: 648, y: 392 },
          { x: 446, y: 416 },
          { x: 432, y: 540 },
          { x: 416, y: 372 },
          { x: 256, y: 288 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 3_200,
        nextGreetingAt: now + 10_000,
      },
      {
        id: 'npc_dancer_2',
        role: 'dancer',
        name: 'Kiara',
        position: { x: 800, y: 572 },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 800, y: 572 },
          { x: 980, y: 588 },
          { x: 1180, y: 590 },
          { x: 1190, y: 420 },
          { x: 1160, y: 300 },
          { x: 1140, y: 545 },
          { x: 1080, y: 745 },
          { x: 860, y: 748 },
          { x: 660, y: 690 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 4_500,
        nextGreetingAt: now + 15_000,
      },
      {
        id: 'npc_dancer_3',
        role: 'dancer',
        name: 'Elena',
        position: { x: 1218, y: 392 },
        facing: 'left',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 1218, y: 392 },
          { x: 1264, y: 520 },
          { x: 1200, y: 642 },
          { x: 1020, y: 632 },
          { x: 960, y: 410 },
          { x: 1140, y: 382 },
          { x: 1290, y: 270 },
          { x: 1160, y: 230 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 2_400,
        nextGreetingAt: now + 21_000,
      },
      {
        id: 'npc_dancer_4',
        role: 'dancer',
        name: 'Rhea',
        position: { x: 740, y: 388 },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [
          { x: 740, y: 388 },
          { x: 560, y: 400 },
          { x: 446, y: 528 },
          { x: 452, y: 682 },
          { x: 642, y: 742 },
          { x: 786, y: 640 },
          { x: 940, y: 590 },
          { x: 1040, y: 402 },
        ],
        patrolIndex: 0,
        pauseUntil: now + 5_000,
        nextGreetingAt: now + 27_000,
      },
      {
        id: 'npc_girlfriend',
        role: 'girlfriend',
        name: 'Maya · GF',
        position: { x: 642, y: 266 },
        facing: 'down',
        animationState: 'idle',
        carryingKind: 'none',
        speechText: null,
        speechExpiresAt: null,
        waypoints: [],
        patrolPoints: [],
        patrolIndex: 0,
        pauseUntil: 0,
        nextGreetingAt: now + 6_000,
      },
    ];
  }

  getNpcByRole(role: StaffRole): StaffNpcState | undefined {
    const npc = this.npcs.find((n) => n.role === role);
    if (!npc) return undefined;
    return this.toPublicNpc(npc);
  }

  findNearestDancer(pos: Vec2, maxRange: number): StaffNpcState | null {
    let best: InternalNpc | null = null;
    let bestDist = maxRange;
    for (const npc of this.npcs) {
      if (npc.role !== 'dancer') continue;
      const dist = distanceBetween(pos, npc.position);
      if (dist <= bestDist) {
        bestDist = dist;
        best = npc;
      }
    }
    return best ? this.toPublicNpc(best) : null;
  }

  getDancerById(npcId: string): StaffNpcState | null {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === npcId);
    return npc ? this.toPublicNpc(npc) : null;
  }

  charmDancer(
    dancerId: string,
    player: Player,
    giftKind: 'snack' | 'drink',
    now: number,
  ): { ok: boolean; dancerName?: string } {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === dancerId);
    if (!npc) return { ok: false };
    npc.waypoints = [];
    npc.animationState = 'idle';
    npc.facing = faceToward(npc.position, player.position, npc.facing);
    npc.kissingPlayerId = player.id;
    npc.kissingUntil = now + 15_000;
    npc.coupleDancing = false;
    npc.pauseUntil = now + 15_500;
    npc.speechText =
      giftKind === 'snack'
        ? `Yum, thank you ${player.name}! 😘`
        : `Cheers cutie! Mwah! 💋`;
    npc.speechExpiresAt = now + 4_200;
    return { ok: true, dancerName: npc.name };
  }

  normalDanceWithDancer(
    dancerId: string,
    player: Player,
    now: number,
  ): { ok: boolean; dancerName?: string } {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === dancerId);
    if (!npc) return { ok: false };
    npc.waypoints = [];
    npc.animationState = 'idle';
    npc.facing = faceToward(npc.position, player.position, npc.facing);
    npc.pauseUntil = Math.max(npc.pauseUntil, now + 9_000);
    npc.speechText = "Let's dance! ♪";
    npc.speechExpiresAt = now + 3_000;
    return { ok: true, dancerName: npc.name };
  }

  kissBackDancer(
    dancerId: string,
    player: Player,
    now: number,
  ): { ok: boolean; dancerName?: string } {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === dancerId);
    if (!npc) return { ok: false };
    npc.waypoints = [];
    npc.animationState = 'idle';
    npc.facing = faceToward(npc.position, player.position, npc.facing);
    npc.kissingPlayerId = player.id;
    npc.kissingUntil = now + 10_000;
    npc.coupleDancing = npc.coupleDancing && npc.kissingPlayerId === player.id;
    npc.pauseUntil = now + 10_500;
    npc.speechText = 'Mwah! 💕😘';
    npc.speechExpiresAt = now + 3_400;
    return { ok: true, dancerName: npc.name };
  }

  joinDancer(
    dancerId: string,
    player: Player,
    now: number,
  ): { ok: boolean; dancerName?: string } {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === dancerId);
    if (!npc) return { ok: false };
    npc.waypoints = [];
    npc.animationState = 'idle';
    // Step right up close into a warm romantic slow-dance embrace beside the player
    const sideOffset = npc.position.x >= player.position.x ? 15 : -15;
    npc.position.x = player.position.x + sideOffset;
    npc.position.y = player.position.y + 1;
    npc.facing = sideOffset > 0 ? 'left' : 'right';
    npc.kissingPlayerId = player.id;
    npc.kissingUntil = now + 18_000;
    npc.coupleDancing = true;
    npc.pauseUntil = now + 18_500;
    npc.speechText = 'Hold me close... 💕';
    npc.speechExpiresAt = now + 4_200;
    return { ok: true, dancerName: npc.name };
  }

  dismissDancer(dancerId: string, playerId: string, now: number): boolean {
    const npc = this.npcs.find((n) => n.role === 'dancer' && n.id === dancerId);
    if (!npc || npc.kissingPlayerId !== playerId) return false;
    npc.kissingPlayerId = null;
    npc.kissingUntil = null;
    npc.coupleDancing = false;
    npc.pauseUntil = now + 800;
    npc.speechText = 'That was lovely! ✨';
    npc.speechExpiresAt = now + 2_200;
    return true;
  }

  getGirlfriend(): StaffNpcState | null {
    const npc = this.getInternalNpc('girlfriend');
    return npc ? this.toPublicNpc(npc) : null;
  }

  celebrateCakeCut(kind: 'unlock' | 'cut', now: number): void {
    const gf = this.getInternalNpc('girlfriend');
    if (!gf) return;
    gf.clappingUntil = now + 9_500;
    gf.speechText =
      kind === 'cut'
        ? 'Yay! Happy Birthday baby! 👏🎉'
        : 'So excited for your cake, love! 👏💕';
    gf.speechExpiresAt = now + 5_500;
    gf.nextGreetingAt = now + 14_000;
  }

  gfDance(player: Player, now: number): { ok: boolean; name: string } | null {
    const gf = this.getInternalNpc('girlfriend');
    if (!gf) return null;
    gf.animationState = 'idle';
    gf.facing = faceToward(gf.position, player.position, gf.facing);
    gf.coupleDancing = false;
    gf.kissingPlayerId = null;
    gf.kissingUntil = null;
    gf.pauseUntil = now + 9_500;
    gf.speechText = "Let's dance, baby! ♪💕";
    gf.speechExpiresAt = now + 3_500;
    gf.nextGreetingAt = now + 14_000;
    return { ok: true, name: gf.name };
  }

  gfCloseDance(player: Player, now: number): { ok: boolean; name: string } | null {
    const gf = this.getInternalNpc('girlfriend');
    if (!gf) return null;
    const sideOffset = gf.position.x >= player.position.x ? 14 : -14;
    gf.position.x = player.position.x + sideOffset;
    gf.position.y = player.position.y + 1;
    gf.facing = sideOffset > 0 ? 'left' : 'right';
    gf.animationState = 'idle';
    gf.kissingPlayerId = player.id;
    gf.kissingUntil = now + 24_000;
    gf.coupleDancing = true;
    gf.pauseUntil = now + 24_500;
    gf.speechText = 'Hold me close, love... 💕';
    gf.speechExpiresAt = now + 4_500;
    gf.nextGreetingAt = now + 22_000;
    return { ok: true, name: gf.name };
  }

  gfKiss(player: Player, now: number): { ok: boolean; name: string } | null {
    const gf = this.getInternalNpc('girlfriend');
    if (!gf) return null;
    gf.animationState = 'idle';
    gf.facing = faceToward(gf.position, player.position, gf.facing);
    const keepCouple = Boolean(gf.coupleDancing && gf.kissingPlayerId === player.id);
    gf.kissingPlayerId = player.id;
    gf.kissingUntil = now + 12_000;
    gf.coupleDancing = keepCouple;
    gf.pauseUntil = now + 12_500;
    gf.speechText = 'Mwah! Happy Birthday baby! 💋💕';
    gf.speechExpiresAt = now + 4_000;
    gf.nextGreetingAt = now + 16_000;
    return { ok: true, name: gf.name };
  }

  gfDismiss(playerId: string, now: number): boolean {
    const gf = this.getInternalNpc('girlfriend');
    if (!gf || gf.kissingPlayerId !== playerId) return false;
    gf.kissingPlayerId = null;
    gf.kissingUntil = null;
    gf.coupleDancing = false;
    gf.speechText = "Always right beside you, love! 💕";
    gf.speechExpiresAt = now + 2_600;
    return true;
  }

  getSnapshot(now: number): StaffStateSnapshot {
    return {
      npcs: this.npcs.map((n) => this.toPublicNpc(n, now)),
      dinnerOrders: Array.from(this.dinnerOrders.values()).map((o) => ({ ...o })),
    };
  }

  getDinnerOrder(playerId: string): DinnerOrderState | null {
    const order = this.dinnerOrders.get(playerId);
    return order ? { ...order } : null;
  }

  say(role: StaffRole, text: string, now: number, durationMs: number = STAFF_SPEECH_DURATION_MS): void {
    const npc = this.npcs.find((n) => n.role === role);
    if (!npc) return;
    npc.speechText = text;
    npc.speechExpiresAt = now + durationMs;
  }

  setCarry(role: StaffRole, kind: StaffCarryKind, color?: string): void {
    const npc = this.npcs.find((n) => n.role === role);
    if (!npc) return;
    npc.carryingKind = kind;
    npc.carryingColor = color;
  }

  onPlayerSeated(player: Player, seatId: string, now: number): boolean {
    if (!isBanquetSeatId(seatId)) return false;
    const declineKey = `${player.id}:${seatId}`;
    this.declinedSeats.delete(declineKey);

    const existing = this.dinnerOrders.get(player.id);
    if (existing && existing.seatId === seatId && existing.status !== 'finished') {
      return false;
    }

    // Queue polite dining check from Aisha (walks right over and asks "Sir, wanna eat?")
    this.dinnerOrders.delete(player.id);
    this.removeFromAskQueue(player.id);
    this.askQueue.push({ playerId: player.id, seatId });
    if (this.diningTask.kind === 'idle' || this.diningTask.kind === 'returning_home') {
      this.startNextDiningTask(now);
      return true;
    }
    return false;
  }

  onPlayerStoodUp(playerId: string, now: number): boolean {
    let changed = false;
    this.removeFromAskQueue(playerId);
    if (this.dinnerOrders.delete(playerId)) {
      changed = true;
    }
    // Clear decline markers for this player so sitting again invites fresh service
    for (const key of Array.from(this.declinedSeats)) {
      if (key.startsWith(`${playerId}:`)) {
        this.declinedSeats.delete(key);
      }
    }
    // Also release any dancer currently blowing kisses at this player
    for (const npc of this.npcs) {
      if (npc.kissingPlayerId === playerId) {
        npc.kissingPlayerId = null;
        npc.kissingUntil = null;
        npc.coupleDancing = false;
        changed = true;
      }
    }

    if (
      (this.diningTask.kind === 'walking_to_ask' ||
        this.diningTask.kind === 'waiting_response' ||
        this.diningTask.kind === 'going_to_counter' ||
        this.diningTask.kind === 'delivering') &&
      this.diningTask.playerId === playerId
    ) {
      const diningNpc = this.getInternalNpc('dining_waitress');
      if (diningNpc) {
        diningNpc.carryingKind = 'none';
        diningNpc.targetPlayerId = null;
        diningNpc.targetSeatId = null;
      }
      this.diningTask = { kind: 'idle' };
      this.startNextDiningTask(now);
      changed = true;
    }
    return changed;
  }

  onPlayerRemoved(playerId: string, now: number): boolean {
    return this.onPlayerStoodUp(playerId, now);
  }

  /**
   * Keeps a served/active dinner order's drink display in sync if the player
   * picks up or loses a drink from the bar.
   */
  syncPlayerDrink(player: Player): boolean {
    const order = this.dinnerOrders.get(player.id);
    if (!order) return false;
    const playerHasDrink = hasDrinkBottle(player.inventory);
    const color = playerHasDrink ? getDrinkBottleColor(player.inventory) : undefined;
    if (order.hasDrink !== playerHasDrink || order.drinkColor !== color) {
      order.hasDrink = playerHasDrink;
      order.drinkColor = color;
      return true;
    }
    return false;
  }

  acceptDinner(player: Player, now: number): { ok: boolean; message: string } {
    const seatId = player.seatId;
    if (!seatId || !isBanquetSeatId(seatId)) {
      return { ok: false, message: 'Sit at the dining table to order dinner.' };
    }
    const order = this.dinnerOrders.get(player.id);
    if (!order || order.status !== 'asking') {
      return { ok: false, message: 'The waitress is not taking an order right now.' };
    }

    order.status = 'fetching';
    order.hasDrink = hasDrinkBottle(player.inventory);
    order.drinkColor = order.hasDrink ? getDrinkBottleColor(player.inventory) : undefined;
    order.updatedAt = now;

    const diningNpc = this.getInternalNpc('dining_waitress');
    const counter = getWaitressCornerAnchor();
    if (diningNpc) {
      diningNpc.speechText = 'Coming right up!';
      diningNpc.speechExpiresAt = now + 2_600;
      diningNpc.carryingKind = 'none';
      diningNpc.targetPlayerId = player.id;
      diningNpc.targetSeatId = seatId;
      diningNpc.waypoints = buildBanquetLanePath(diningNpc.position, { x: counter.x, y: 168 }, 'n');
    }
    this.diningTask = { kind: 'going_to_counter', playerId: player.id, seatId };
    return { ok: true, message: 'Dinner ordered! Aisha is bringing it from the Waitress Corner.' };
  }

  declineDinner(player: Player, now: number): { ok: boolean; message: string } {
    const order = this.dinnerOrders.get(player.id);
    if (!order || order.status !== 'asking') {
      return { ok: false, message: 'No active dinner prompt.' };
    }
    this.declinedSeats.add(`${player.id}:${order.seatId}`);
    this.dinnerOrders.delete(player.id);
    const diningNpc = this.getInternalNpc('dining_waitress');
    if (diningNpc) {
      diningNpc.speechText = 'Sure! Call me anytime.';
      diningNpc.speechExpiresAt = now + 2_400;
      diningNpc.targetPlayerId = null;
      diningNpc.targetSeatId = null;
    }
    this.diningTask = { kind: 'idle' };
    this.startNextDiningTask(now);
    return { ok: true, message: 'Declined dinner.' };
  }

  markDinnerFinished(playerId: string, now: number): boolean {
    const order = this.dinnerOrders.get(playerId);
    if (!order || (order.status !== 'served' && order.status !== 'eating')) {
      return false;
    }
    order.status = 'finished';
    order.updatedAt = now;
    return true;
  }

  tick(dt: number, now: number, players: ReadonlyMap<string, Player>, djPlaying: boolean): boolean {
    let changed = false;

    // Expire old speech bubbles
    for (const npc of this.npcs) {
      if (npc.speechText && npc.speechExpiresAt !== null && npc.speechExpiresAt !== undefined && now >= npc.speechExpiresAt) {
        npc.speechText = null;
        npc.speechExpiresAt = null;
        changed = true;
      }
    }

    // Subtle DJ flavor lines when music is playing
    const djNpc = this.getInternalNpc('dj');
    if (djNpc && djPlaying && now >= djNpc.nextGreetingAt && !djNpc.speechText) {
      const lines = ['♪ Drop the beat!', 'Happy Birthday! ♪', 'Vibe check! 🎧', 'Turn it up!'];
      djNpc.speechText = lines[Math.floor(now / 1000) % lines.length];
      djNpc.speechExpiresAt = now + 2_800;
      djNpc.nextGreetingAt = now + 18_000;
      changed = true;
    }

    // Calm ambient patrol for Drinks & Snacks waitresses from the Waitress Corner
    for (const role of ['drinks_waitress', 'snacks_waitress'] as const) {
      const npc = this.getInternalNpc(role);
      if (!npc || npc.patrolPoints.length === 0) continue;

      if (npc.waypoints.length === 0) {
        if (now >= npc.pauseUntil) {
          npc.patrolIndex = (npc.patrolIndex + 1) % npc.patrolPoints.length;
          const nextPt = npc.patrolPoints[npc.patrolIndex];
          npc.waypoints = [{ ...nextPt }];
        } else if (npc.animationState !== 'idle') {
          npc.animationState = 'idle';
          npc.facing = 'down';
          changed = true;
        }
      }

      if (npc.waypoints.length > 0) {
        const moved = this.stepNpcAlongWaypoints(npc, dt, STAFF_WALK_SPEED * 0.62);
        if (moved.moved) changed = true;
        if (moved.arrived) {
          npc.animationState = 'idle';
          npc.facing = 'down';
          npc.pauseUntil = now + 4_500;
          changed = true;
        }
      }

      // Friendly occasional invite when guests are around
      if (players.size > 0 && now >= npc.nextGreetingAt && !npc.speechText) {
        npc.speechText =
          role === 'drinks_waitress'
            ? 'Cold drinks here!'
            : 'Hot snacks ready!';
        npc.speechExpiresAt = now + 3_000;
        npc.nextGreetingAt = now + 24_000;
        changed = true;
      }
    }

    // 4 roaming party dancer girls dancing across every zone to entertain guests
    const dancerLines = [
      'Dance with me! ♪',
      'Party time! ✨',
      'Feel the groove! 💕',
      'Best birthday ever!',
      'Let’s vibe! 🎶',
      'Show your moves! ✨',
    ];
    for (const npc of this.npcs) {
      if (npc.role !== 'dancer' || npc.patrolPoints.length === 0) continue;

      // Stay paused blowing kisses or gently holding the player in a close slow dance
      if (npc.kissingPlayerId) {
        const target = players.get(npc.kissingPlayerId);
        const expired = !npc.kissingUntil || now >= npc.kissingUntil;
        const maxHoldDist = npc.coupleDancing ? 88 : 195;
        const tooFar =
          !target ||
          target.connectionStatus !== 'connected' ||
          distanceBetween(npc.position, target.position) > maxHoldDist;
        if (expired || tooFar) {
          npc.kissingPlayerId = null;
          npc.kissingUntil = null;
          npc.coupleDancing = false;
          npc.pauseUntil = now + 900;
          changed = true;
        } else if (npc.coupleDancing) {
          npc.animationState = 'idle';
          const sideOffset = npc.position.x >= target.position.x ? 15 : -15;
          const desiredX = target.position.x + sideOffset;
          const desiredY = target.position.y + 1;
          if (Math.hypot(npc.position.x - desiredX, npc.position.y - desiredY) > 1.5) {
            npc.position.x += (desiredX - npc.position.x) * Math.min(1, dt * 8);
            npc.position.y += (desiredY - npc.position.y) * Math.min(1, dt * 8);
            changed = true;
          }
          const nextFacing: FacingDirection = sideOffset > 0 ? 'left' : 'right';
          if (npc.facing !== nextFacing) {
            npc.facing = nextFacing;
            changed = true;
          }
          continue;
        } else {
          npc.animationState = 'idle';
          const nextFacing = faceToward(npc.position, target.position, npc.facing);
          if (npc.facing !== nextFacing) {
            npc.facing = nextFacing;
            changed = true;
          }
          continue;
        }
      }

      if (npc.waypoints.length === 0) {
        if (now >= npc.pauseUntil) {
          npc.patrolIndex = (npc.patrolIndex + 1) % npc.patrolPoints.length;
          const nextPt = npc.patrolPoints[npc.patrolIndex];
          npc.waypoints = [{ ...nextPt }];
        } else if (npc.animationState !== 'idle') {
          npc.animationState = 'idle';
          npc.facing = 'down';
          changed = true;
        }
      }

      if (npc.waypoints.length > 0) {
        const moved = this.stepNpcAlongWaypoints(npc, dt, STAFF_WALK_SPEED * 0.72);
        if (moved.moved) changed = true;
        if (moved.arrived) {
          npc.animationState = 'idle';
          npc.facing = 'down';
          npc.pauseUntil = now + (djPlaying ? 4_600 : 3_600) + ((npc.id.charCodeAt(npc.id.length - 1) % 4) * 650);
          changed = true;
        }
      }

      if (now >= npc.nextGreetingAt && !npc.speechText) {
        npc.speechText = dancerLines[Math.floor((now / 1000) + npc.patrolIndex) % dancerLines.length];
        npc.speechExpiresAt = now + 2_800;
        npc.nextGreetingAt = now + 22_000 + ((npc.id.charCodeAt(npc.id.length - 1) % 4) * 3_500);
        changed = true;
      }
    }

    // Birthday Boy's devoted Girlfriend (Maya) — always stays right with him, cares for him & claps during cake cutting
    const gfNpc = this.getInternalNpc('girlfriend');
    if (gfNpc) {
      if (gfNpc.clappingUntil && now >= gfNpc.clappingUntil) {
        gfNpc.clappingUntil = null;
        changed = true;
      }

      let bb: Player | null = null;
      for (const p of players.values()) {
        if (p.role === 'birthday_boy' && p.connectionStatus === 'connected') {
          bb = p;
          break;
        }
      }

      if (!bb) {
        if (gfNpc.kissingPlayerId || gfNpc.coupleDancing) {
          gfNpc.kissingPlayerId = null;
          gfNpc.kissingUntil = null;
          gfNpc.coupleDancing = false;
          changed = true;
        }
        if (gfNpc.animationState !== 'idle') {
          gfNpc.animationState = 'idle';
          changed = true;
        }
      } else {
        const isClapping = Boolean(gfNpc.clappingUntil && gfNpc.clappingUntil > now);
        if (gfNpc.kissingPlayerId === bb.id && gfNpc.kissingUntil && now >= gfNpc.kissingUntil) {
          gfNpc.kissingPlayerId = null;
          gfNpc.kissingUntil = null;
          gfNpc.coupleDancing = false;
          changed = true;
        }

        if (gfNpc.coupleDancing && gfNpc.kissingPlayerId === bb.id) {
          // Stay locked warmly beside the Birthday Boy in close slow-dance embrace
          const sideOffset = gfNpc.position.x >= bb.position.x ? 14 : -14;
          const desiredX = bb.position.x + sideOffset;
          const desiredY = bb.position.y + 1;
          if (Math.hypot(gfNpc.position.x - desiredX, gfNpc.position.y - desiredY) > 1.2) {
            gfNpc.position.x += (desiredX - gfNpc.position.x) * Math.min(1, dt * 10);
            gfNpc.position.y += (desiredY - gfNpc.position.y) * Math.min(1, dt * 10);
            changed = true;
          }
          gfNpc.animationState = 'idle';
          const nextFacing: FacingDirection = sideOffset > 0 ? 'left' : 'right';
          if (gfNpc.facing !== nextFacing) {
            gfNpc.facing = nextFacing;
            changed = true;
          }
        } else {
          // Always follow him lovingly across the entire room
          const sidePref = gfNpc.position.x < bb.position.x - 10 ? -28 : 28;
          const targetX = bb.position.x + sidePref;
          const targetY = bb.position.y + 2;
          const distToBb = distanceBetween(gfNpc.position, bb.position);
          const dx = targetX - gfNpc.position.x;
          const dy = targetY - gfNpc.position.y;
          const distToSlot = Math.hypot(dx, dy);

          if (distToBb > 42 && distToSlot > 8) {
            const followSpeed =
              distToBb > 160 ? STAFF_WALK_SPEED * 1.48 : STAFF_WALK_SPEED * 1.18;
            const step = Math.min(distToSlot, followSpeed * dt);
            gfNpc.position.x += (dx / distToSlot) * step;
            gfNpc.position.y += (dy / distToSlot) * step;
            gfNpc.facing = faceToward(gfNpc.position, bb.position, gfNpc.facing);
            gfNpc.animationState = 'walk';
            changed = true;
          } else {
            if (gfNpc.animationState !== 'idle') {
              gfNpc.animationState = 'idle';
              changed = true;
            }
            const lookFacing = faceToward(gfNpc.position, bb.position, gfNpc.facing);
            if (gfNpc.facing !== lookFacing) {
              gfNpc.facing = lookFacing;
              changed = true;
            }
          }
        }

        // Sweet caring lines when standing close and not clapping/busy
        if (!isClapping && !gfNpc.speechText && now >= gfNpc.nextGreetingAt) {
          const careLines = [
            'Happy Birthday baby! 💕',
            'Are you having fun, love?',
            'Need a drink, sweetheart?',
            'You look so handsome! 😘',
            'Always right here with you! 💕',
            'My favorite person ever! ✨',
          ];
          gfNpc.speechText = careLines[Math.floor(now / 1000) % careLines.length];
          gfNpc.speechExpiresAt = now + 3_400;
          gfNpc.nextGreetingAt = now + 20_000;
          changed = true;
        }
      }
    }

    // Dining Table Waitress state machine
    const diningNpc = this.getInternalNpc('dining_waitress');
    if (diningNpc) {
      if (this.diningTask.kind === 'idle') {
        if (this.askQueue.length > 0) {
          this.startNextDiningTask(now);
          changed = true;
        }
      } else if (this.diningTask.kind === 'walking_to_ask') {
        const target = players.get(this.diningTask.playerId);
        if (!target || target.connectionStatus !== 'connected' || target.seatId !== this.diningTask.seatId) {
          this.onPlayerStoodUp(this.diningTask.playerId, now);
          changed = true;
        } else {
          const moved = this.stepNpcAlongWaypoints(diningNpc, dt, STAFF_WALK_SPEED);
          if (moved.moved) changed = true;
          if (moved.arrived) {
            const stand = getServiceStandForSeat(this.diningTask.seatId);
            diningNpc.animationState = 'idle';
            diningNpc.facing = stand?.facing ?? faceToward(diningNpc.position, target.position, 'down');
            diningNpc.speechText = 'Sir, wanna eat?';
            diningNpc.speechExpiresAt = now + 12_000;
            this.dinnerOrders.set(target.id, {
              playerId: target.id,
              seatId: this.diningTask.seatId,
              status: 'asking',
              hasDrink: hasDrinkBottle(target.inventory),
              drinkColor: hasDrinkBottle(target.inventory) ? getDrinkBottleColor(target.inventory) : undefined,
              updatedAt: now,
            });
            this.diningTask = {
              kind: 'waiting_response',
              playerId: target.id,
              seatId: this.diningTask.seatId,
            };
            changed = true;
          }
        }
      } else if (this.diningTask.kind === 'waiting_response') {
        const target = players.get(this.diningTask.playerId);
        if (!target || target.connectionStatus !== 'connected' || target.seatId !== this.diningTask.seatId) {
          this.onPlayerStoodUp(this.diningTask.playerId, now);
          changed = true;
        } else if (!diningNpc.speechText) {
          // Gently keep the question visible while waiting
          diningNpc.speechText = 'Sir, wanna eat?';
          diningNpc.speechExpiresAt = now + 8_000;
          changed = true;
        }
      } else if (this.diningTask.kind === 'going_to_counter') {
        const target = players.get(this.diningTask.playerId);
        if (!target || target.connectionStatus !== 'connected' || target.seatId !== this.diningTask.seatId) {
          this.onPlayerStoodUp(this.diningTask.playerId, now);
          changed = true;
        } else {
          const moved = this.stepNpcAlongWaypoints(diningNpc, dt, STAFF_WALK_SPEED * 1.15);
          if (moved.moved) changed = true;
          if (moved.arrived) {
            const stand = getServiceStandForSeat(this.diningTask.seatId);
            if (!stand) {
              this.diningTask = { kind: 'idle' };
              changed = true;
            } else {
              diningNpc.carryingKind = 'dinner_tray';
              diningNpc.carryingColor = hasDrinkBottle(target.inventory)
                ? getDrinkBottleColor(target.inventory)
                : undefined;
              diningNpc.speechText = 'Got your dinner!';
              diningNpc.speechExpiresAt = now + 2_400;
              diningNpc.waypoints = buildBanquetLanePath(diningNpc.position, stand.pos, stand.side);
              this.diningTask = {
                kind: 'delivering',
                playerId: target.id,
                seatId: this.diningTask.seatId,
              };
              changed = true;
            }
          }
        }
      } else if (this.diningTask.kind === 'delivering') {
        const target = players.get(this.diningTask.playerId);
        if (!target || target.connectionStatus !== 'connected' || target.seatId !== this.diningTask.seatId) {
          this.onPlayerStoodUp(this.diningTask.playerId, now);
          changed = true;
        } else {
          const moved = this.stepNpcAlongWaypoints(diningNpc, dt, STAFF_WALK_SPEED * 1.12);
          if (moved.moved) changed = true;
          if (moved.arrived) {
            const stand = getServiceStandForSeat(this.diningTask.seatId);
            const playerHasDrink = hasDrinkBottle(target.inventory);
            const drinkColor = playerHasDrink ? getDrinkBottleColor(target.inventory) : undefined;
            diningNpc.animationState = 'idle';
            diningNpc.facing = stand?.facing ?? faceToward(diningNpc.position, target.position, 'down');
            diningNpc.carryingKind = 'none';
            diningNpc.carryingColor = undefined;
            diningNpc.speechText = playerHasDrink
              ? 'Dinner & drink served!'
              : 'Enjoy your meal!';
            diningNpc.speechExpiresAt = now + 3_500;
            this.dinnerOrders.set(target.id, {
              playerId: target.id,
              seatId: this.diningTask.seatId,
              status: 'served',
              hasDrink: playerHasDrink,
              drinkColor,
              updatedAt: now,
            });
            diningNpc.targetPlayerId = null;
            diningNpc.targetSeatId = null;
            this.diningTask = { kind: 'idle' };
            this.startNextDiningTask(now);
            changed = true;
          }
        }
      } else if (this.diningTask.kind === 'returning_home') {
        const moved = this.stepNpcAlongWaypoints(diningNpc, dt, STAFF_WALK_SPEED * 0.9);
        if (moved.moved) changed = true;
        if (moved.arrived) {
          diningNpc.animationState = 'idle';
          diningNpc.facing = 'down';
          this.diningTask = { kind: 'idle' };
          changed = true;
        }
      }
    }

    // Keep active dinner order drink indicators synced in case a guest grabbed a drink
    for (const order of this.dinnerOrders.values()) {
      const p = players.get(order.playerId);
      if (p && this.syncPlayerDrink(p)) {
        changed = true;
      }
    }

    return changed;
  }

  private startNextDiningTask(now: number): void {
    const diningNpc = this.getInternalNpc('dining_waitress');
    if (!diningNpc) return;

    while (this.askQueue.length > 0) {
      const next = this.askQueue.shift()!;
      const declineKey = `${next.playerId}:${next.seatId}`;
      if (this.declinedSeats.has(declineKey)) continue;
      const stand = getServiceStandForSeat(next.seatId);
      if (!stand) continue;
      diningNpc.carryingKind = 'none';
      diningNpc.targetPlayerId = next.playerId;
      diningNpc.targetSeatId = next.seatId;
      diningNpc.waypoints = buildBanquetLanePath(diningNpc.position, stand.pos, stand.side);
      this.diningTask = { kind: 'walking_to_ask', playerId: next.playerId, seatId: next.seatId };
      return;
    }

    if (distanceBetween(diningNpc.position, DINING_HOME) > 6) {
      diningNpc.waypoints = buildBanquetLanePath(diningNpc.position, DINING_HOME, 'n');
      diningNpc.targetPlayerId = null;
      diningNpc.targetSeatId = null;
      this.diningTask = { kind: 'returning_home' };
    } else {
      diningNpc.animationState = 'idle';
      diningNpc.facing = 'down';
      diningNpc.speechText = diningNpc.speechText && (diningNpc.speechExpiresAt ?? 0) > now ? diningNpc.speechText : null;
      this.diningTask = { kind: 'idle' };
    }
  }

  private removeFromAskQueue(playerId: string): void {
    for (let i = this.askQueue.length - 1; i >= 0; i--) {
      if (this.askQueue[i].playerId === playerId) {
        this.askQueue.splice(i, 1);
      }
    }
  }

  private getInternalNpc(role: StaffRole): InternalNpc | undefined {
    return this.npcs.find((n) => n.role === role);
  }

  private stepNpcAlongWaypoints(
    npc: InternalNpc,
    dt: number,
    speed: number,
  ): { moved: boolean; arrived: boolean } {
    const target = npc.waypoints[0];
    if (!target) return { moved: false, arrived: true };

    const dx = target.x - npc.position.x;
    const dy = target.y - npc.position.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;

    if (dist <= step || dist < 1.5) {
      npc.position.x = target.x;
      npc.position.y = target.y;
      npc.waypoints.shift();
      if (npc.waypoints.length === 0) {
        return { moved: true, arrived: true };
      }
      const next = npc.waypoints[0];
      npc.facing = faceToward(npc.position, next, npc.facing);
      npc.animationState = 'walk';
      return { moved: true, arrived: false };
    }

    npc.position.x += (dx / dist) * step;
    npc.position.y += (dy / dist) * step;
    npc.facing = faceToward({ x: 0, y: 0 }, { x: dx, y: dy }, npc.facing);
    npc.animationState = 'walk';
    return { moved: true, arrived: false };
  }

  private toPublicNpc(npc: InternalNpc, now: number = Date.now()): StaffNpcState {
    const showSpeech = Boolean(npc.speechText && (npc.speechExpiresAt ?? 0) > now);
    return {
      id: npc.id,
      role: npc.role,
      name: npc.name,
      position: {
        x: Math.round(npc.position.x * 100) / 100,
        y: Math.round(npc.position.y * 100) / 100,
      },
      facing: npc.facing,
      animationState: npc.animationState,
      carryingKind: npc.carryingKind,
      carryingColor: npc.carryingColor,
      speechText: showSpeech ? npc.speechText : null,
      speechExpiresAt: showSpeech ? npc.speechExpiresAt : null,
      targetSeatId: npc.targetSeatId ?? null,
      targetPlayerId: npc.targetPlayerId ?? null,
      kissingPlayerId: npc.kissingUntil && npc.kissingUntil > now ? (npc.kissingPlayerId ?? null) : null,
      kissingUntil: npc.kissingUntil && npc.kissingUntil > now ? npc.kissingUntil : null,
      coupleDancing: Boolean(npc.coupleDancing && npc.kissingUntil && npc.kissingUntil > now),
      clappingUntil: npc.clappingUntil && npc.clappingUntil > now ? npc.clappingUntil : null,
    };
  }
}
