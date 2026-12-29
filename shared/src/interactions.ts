import {
  FIREPLACE_WARMTH_INNER_RADIUS,
  FIREPLACE_WARMTH_OUTER_RADIUS,
  INTERACTION_RANGE_BOTTLE,
  INTERACTION_RANGE_CANDLES,
  INTERACTION_RANGE_FIREPLACE,
  INTERACTION_RANGE_FRIDGE,
  INTERACTION_RANGE_MINIBAR,
  INTERACTION_RANGE_SEAT,
  INTERACTION_RANGE_TOILET,
  INTERACTION_RANGE_WAITRESS_CORNER,
  INTERACTION_RANGE_WINDOW,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_DRINK_BOTTLE,
  ITEM_TYPE_FRESH_CAKE,
  ITEM_TYPE_GOLDEN_KEY,
  ITEM_TYPE_SNACK,
  PARTY_EMOTES,
  PLAYABLE_BOUNDS,
  SNACK_CATALOG,
  type PartyEmote,
  type SnackKind,
} from './constants.ts';
import type {
  AmbianceState,
  BalloonPublic,
  CakeStateSnapshot,
  CandleTargetId,
  DrinkSpill,
  FacingDirection,
  LightingMode,
  PlayerInventory,
  PlayerSnapshot,
  Vec2,
} from './types.ts';
import {
  BOTTLE_LOUNGE_SEAT_IDS,
  PARTY_ROOM_WORLD,
  PARTY_ZONES,
  getBottleTableCenter,
  getMiniBarAnchor,
  getToiletAnchor,
  getWaitressCornerAnchor,
  type PartyZoneId,
} from './world.ts';

export function distanceBetween(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isWithinRange(a: Vec2, b: Vec2, range: number): boolean {
  return distanceBetween(a, b) <= range;
}

export function detectZoneAt(pos: Vec2): PartyZoneId | null {
  for (const key of Object.keys(PARTY_ZONES) as PartyZoneId[]) {
    const zone = PARTY_ZONES[key];
    const b = zone.bounds;
    if (pos.x >= b.x && pos.x <= b.x + b.width && pos.y >= b.y && pos.y <= b.y + b.height) {
      return zone.id;
    }
  }
  return null;
}

export function isNearZone(pos: Vec2, zoneId: PartyZoneId): boolean {
  const zone = PARTY_ZONES[zoneId];
  return isWithinRange(pos, zone.center, zone.interactionRadius);
}

export function getWindowAnchor(index: number): Vec2 | null {
  const win = PARTY_ROOM_WORLD.windows[index];
  if (!win) return null;
  return { x: win.x + win.width * 0.5, y: PLAYABLE_BOUNDS.minY };
}

export function findNearestWindowIndex(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_WINDOW,
): number | null {
  let bestIdx: number | null = null;
  let bestDist = maxRange;
  const windows = PARTY_ROOM_WORLD.windows;
  for (let i = 0; i < windows.length; i++) {
    const anchor = getWindowAnchor(i);
    if (!anchor) continue;
    const dist = distanceBetween(pos, anchor);
    if (dist <= bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function getFireplaceAnchor(): Vec2 {
  const fp = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'fireplace');
  if (!fp) {
    return { x: PARTY_ROOM_WORLD.width * 0.5, y: PLAYABLE_BOUNDS.minY + 48 };
  }
  return { x: fp.rect.x + fp.rect.width * 0.5, y: fp.rect.y + fp.rect.height + 8 };
}

export function isNearFireplace(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_FIREPLACE,
): boolean {
  return isWithinRange(pos, getFireplaceAnchor(), maxRange);
}

/**
 * Returns a smooth 0..1 warmth factor around the lit fireplace.
 * Inside FIREPLACE_WARMTH_INNER_RADIUS warmth is 1 (full thaw);
 * beyond FIREPLACE_WARMTH_OUTER_RADIUS warmth is 0.
 */
export function getFireplaceWarmthAt(pos: Vec2, fireplaceLit: boolean): number {
  if (!fireplaceLit) {
    return 0;
  }
  const dist = distanceBetween(pos, getFireplaceAnchor());
  if (dist <= FIREPLACE_WARMTH_INNER_RADIUS) {
    return 1;
  }
  if (dist >= FIREPLACE_WARMTH_OUTER_RADIUS) {
    return 0;
  }
  const t =
    1 -
    (dist - FIREPLACE_WARMTH_INNER_RADIUS) /
      (FIREPLACE_WARMTH_OUTER_RADIUS - FIREPLACE_WARMTH_INNER_RADIUS);
  // Smoothstep for natural radiant heat falloff.
  return t * t * (3 - 2 * t);
}

/**
 * Returns the local chill intensity at a position after accounting for fireplace warmth.
 */
export function getEffectiveChillIntensity(
  baseChillIntensity: number,
  pos: Vec2,
  fireplaceLit: boolean,
): number {
  if (baseChillIntensity <= 0) {
    return 0;
  }
  const warmth = getFireplaceWarmthAt(pos, fireplaceLit);
  return Math.max(0, Math.min(1, baseChillIntensity * (1 - warmth)));
}

export function getBanquetCandleAnchors(): Vec2[] {
  const table = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'banquet_table');
  if (!table) return [];
  return [
    { x: table.rect.x + 113, y: table.rect.y + 40 },
    { x: table.rect.x + table.rect.width - 111, y: table.rect.y + 40 },
  ];
}

export function isNearBanquetCandles(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_CANDLES,
): boolean {
  const anchors = getBanquetCandleAnchors();
  for (let i = 0; i < anchors.length; i++) {
    if (isWithinRange(pos, anchors[i], maxRange)) {
      return true;
    }
  }
  return false;
}

export function isNearCandleTarget(
  pos: Vec2,
  target: CandleTargetId,
  cakeIsCut: boolean,
): boolean {
  if (target === 'mantle') {
    return isNearFireplace(pos);
  }
  if (target === 'banquet') {
    return isNearBanquetCandles(pos);
  }
  if (target === 'cake') {
    return !cakeIsCut && isNearZone(pos, 'cake_area');
  }
  return false;
}

export function findNearestCandleTarget(
  pos: Vec2,
  cakeIsCut: boolean,
): { target: CandleTargetId; anchor: Vec2 } | null {
  const candidates: Array<{ target: CandleTargetId; anchor: Vec2; maxRange: number }> = [
    { target: 'mantle', anchor: getFireplaceAnchor(), maxRange: INTERACTION_RANGE_FIREPLACE },
  ];
  for (const anchor of getBanquetCandleAnchors()) {
    candidates.push({ target: 'banquet', anchor, maxRange: INTERACTION_RANGE_CANDLES });
  }
  if (!cakeIsCut) {
    candidates.push({
      target: 'cake',
      anchor: PARTY_ZONES.cake_area.center,
      maxRange: PARTY_ZONES.cake_area.interactionRadius,
    });
  }
  let best: { target: CandleTargetId; anchor: Vec2 } | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const dist = distanceBetween(pos, c.anchor);
    if (dist <= c.maxRange && dist < bestDist) {
      bestDist = dist;
      best = { target: c.target, anchor: c.anchor };
    }
  }
  return best;
}

export function isRoomInCompleteDarkness(
  lightingMode: LightingMode,
  ambiance: AmbianceState | null | undefined,
  cakeIsCut: boolean,
  tvIsOn: boolean,
): boolean {
  if (lightingMode !== 'natural' || !ambiance) return false;
  const allWindowsClosed = ambiance.windowsClosed.every(Boolean);
  const cakeGlows = !cakeIsCut && ambiance.cakeCandlesLit;
  return (
    allWindowsClosed &&
    !ambiance.fireplaceLit &&
    !ambiance.mantleCandlesLit &&
    !ambiance.banquetCandlesLit &&
    !cakeGlows &&
    !tvIsOn
  );
}

export function findNearestUnpoppedBalloon(
  pos: Vec2,
  balloons: readonly BalloonPublic[],
  maxRange: number,
): BalloonPublic | null {
  let best: BalloonPublic | null = null;
  let bestDist = maxRange;
  for (let i = 0; i < balloons.length; i++) {
    const balloon = balloons[i];
    if (balloon.popped) continue;
    const dist = distanceBetween(pos, balloon.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = balloon;
    }
  }
  return best;
}

export function findNearestOtherPlayer(
  localPos: Vec2,
  localPlayerId: string,
  players: readonly PlayerSnapshot[],
  maxRange: number,
  predicate?: (player: PlayerSnapshot) => boolean,
): PlayerSnapshot | null {
  let best: PlayerSnapshot | null = null;
  let bestDist = maxRange;
  for (let i = 0; i < players.length; i++) {
    const candidate = players[i];
    if (candidate.id === localPlayerId) continue;
    if (candidate.connectionStatus !== 'connected') continue;
    if (predicate && !predicate(candidate)) continue;
    const dist = distanceBetween(localPos, candidate.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

export function hasGoldenKey(inventory: PlayerInventory): boolean {
  return inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
}

export function getHeldSliceId(inventory: PlayerInventory): string | null {
  const found = inventory.items.find((item) => item.itemType === ITEM_TYPE_CAKE_SLICE);
  if (!found) return null;
  const sliceId = found.metadata?.sliceId;
  return typeof sliceId === 'string' ? sliceId : found.id;
}

export function isEmoteValid(emote: string): emote is PartyEmote {
  return (PARTY_EMOTES as readonly string[]).includes(emote);
}

export function getFridgeAnchor(): Vec2 {
  const fridge = PARTY_ROOM_WORLD.furniture.find((p) => p.kind === 'cake_fridge');
  if (fridge) {
    return {
      x: fridge.rect.x + fridge.rect.width * 0.5,
      y: fridge.rect.y + fridge.rect.height,
    };
  }
  return { x: 1068, y: 152 };
}

export function isNearFridge(position: Vec2): boolean {
  return isWithinRange(position, getFridgeAnchor(), INTERACTION_RANGE_FRIDGE);
}

export function isNearBottleTable(position: Vec2, seatId?: string | null): boolean {
  if (seatId && (BOTTLE_LOUNGE_SEAT_IDS as readonly string[]).includes(seatId)) {
    return true;
  }
  return isWithinRange(position, getBottleTableCenter(), INTERACTION_RANGE_BOTTLE);
}

export function hasFreshCake(inventory: PlayerInventory): boolean {
  return inventory.items.some((item) => item.itemType === ITEM_TYPE_FRESH_CAKE);
}

export function isNearMiniBar(position: Vec2): boolean {
  return isWithinRange(position, getMiniBarAnchor(), INTERACTION_RANGE_MINIBAR);
}

export function isNearWaitressCorner(position: Vec2): boolean {
  return isWithinRange(position, getWaitressCornerAnchor(), INTERACTION_RANGE_WAITRESS_CORNER);
}

export function isBanquetSeatId(seatId: string | null | undefined): boolean {
  return Boolean(seatId && seatId.startsWith('chair_'));
}

export function isNearToilet(position: Vec2): boolean {
  return isWithinRange(position, getToiletAnchor(), INTERACTION_RANGE_TOILET);
}

export function hasDrinkBottle(inventory: PlayerInventory): boolean {
  return inventory.items.some((item) => item.itemType === ITEM_TYPE_DRINK_BOTTLE);
}

export function getDrinkBottleColor(inventory: PlayerInventory): string {
  const item = inventory.items.find((entry) => entry.itemType === ITEM_TYPE_DRINK_BOTTLE);
  return typeof item?.metadata?.color === 'string' ? item.metadata.color : '#f2a65a';
}

export function hasSnack(inventory: PlayerInventory): boolean {
  return inventory.items.some((item) => item.itemType === ITEM_TYPE_SNACK);
}

export function getHeldSnackInfo(
  inventory: PlayerInventory,
): { kind: SnackKind; label: string; shortLabel: string; color: string } | null {
  const item = inventory.items.find((entry) => entry.itemType === ITEM_TYPE_SNACK);
  if (!item) return null;
  const rawKind = item.metadata?.snackKind;
  const matched = SNACK_CATALOG.find((s) => s.id === rawKind) ?? SNACK_CATALOG[0];
  return {
    kind: matched.id,
    label: matched.label,
    shortLabel: matched.shortLabel,
    color: matched.color,
  };
}

export function isPointInDrinkSpill(
  position: Vec2,
  spills: readonly DrinkSpill[],
  margin: number = 2,
): DrinkSpill | null {
  for (let i = spills.length - 1; i >= 0; i--) {
    const spill = spills[i];
    if (distanceBetween(position, spill.position) <= spill.radius + margin) {
      return spill;
    }
  }
  return null;
}

/**
 * Returns true when a whole uncut cake OR at least one unpicked slice is still on the cake table.
 * Prevents stacking another fresh cake on top of an existing cake.
 */
export function isCakeTableOccupied(cake: CakeStateSnapshot): boolean {
  if (!cake.isCut) {
    return true;
  }
  return cake.slices.some((slice) => slice.status === 'available');
}

export interface RoomSeat {
  id: string;
  propId: string;
  label: string;
  position: Vec2;
  exitPosition: Vec2;
  facing: FacingDirection;
}

let cachedRoomSeats: RoomSeat[] | null = null;

/**
 * Derives every sittable chair, sofa, loveseat, armchair, bistro chair, and bench seat
 * directly from PARTY_ROOM_WORLD.furniture so coordinates stay in sync with rendering.
 */
export function getRoomSeats(): readonly RoomSeat[] {
  if (cachedRoomSeats) {
    return cachedRoomSeats;
  }
  const seats: RoomSeat[] = [];
  for (const prop of PARTY_ROOM_WORLD.furniture) {
    const { x, y, width, height } = prop.rect;
    const cx = x + width * 0.5;
    switch (prop.kind) {
      case 'chair_north':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Chair',
          position: { x: cx, y: y + 26 },
          exitPosition: { x: cx, y: y - 10 },
          facing: 'down',
        });
        break;
      case 'chair_south':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Chair',
          position: { x: cx, y: y + 28 },
          exitPosition: { x: cx, y: y + height + 16 },
          facing: 'up',
        });
        break;
      case 'chair_west':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Chair',
          position: { x: x + 22, y: y + 28 },
          exitPosition: { x: x - 14, y: y + 28 },
          facing: 'right',
        });
        break;
      case 'chair_east':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Chair',
          position: { x: x + 16, y: y + 28 },
          exitPosition: { x: x + width + 16, y: y + 28 },
          facing: 'left',
        });
        break;
      case 'sofa_lounge':
        seats.push(
          {
            id: `${prop.id}_seat_l`,
            propId: prop.id,
            label: 'Sofa',
            position: { x: x + 47, y: y + 44 },
            exitPosition: { x: x + 47, y: y + height + 18 },
            facing: 'down',
          },
          {
            id: `${prop.id}_seat_r`,
            propId: prop.id,
            label: 'Sofa',
            position: { x: x + 115, y: y + 44 },
            exitPosition: { x: x + 115, y: y + height + 18 },
            facing: 'down',
          },
        );
        break;
      case 'tv_sofa_north':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Sofa',
          position: { x: cx, y: y + 42 },
          exitPosition: { x: cx, y: y - 18 },
          facing: 'down',
        });
        break;
      case 'tv_sofa_south':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Sofa',
          position: { x: cx, y: y + 34 },
          exitPosition: { x: cx, y: y + height + 20 },
          facing: 'up',
        });
        break;
      case 'tv_sofa_west':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Sofa',
          position: { x: x + 32, y: y + 40 },
          exitPosition: { x: x - 22, y: y + 40 },
          facing: 'right',
        });
        break;
      case 'tv_sofa_east':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Sofa',
          position: { x: x + 26, y: y + 40 },
          exitPosition: { x: x + width + 20, y: y + 40 },
          facing: 'left',
        });
        break;
      case 'loveseat_east':
        seats.push(
          {
            id: `${prop.id}_seat_l`,
            propId: prop.id,
            label: 'Loveseat',
            position: { x: x + 44, y: y + 42 },
            exitPosition: { x: x + 44, y: y + height + 18 },
            facing: 'down',
          },
          {
            id: `${prop.id}_seat_r`,
            propId: prop.id,
            label: 'Loveseat',
            position: { x: x + 102, y: y + 42 },
            exitPosition: { x: x + 102, y: y + height + 18 },
            facing: 'down',
          },
        );
        break;
      case 'armchair':
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Armchair',
          position: { x: cx, y: y + 44 },
          exitPosition: { x: cx, y: y + height + 18 },
          facing: 'down',
        });
        break;
      case 'bistro_chair': {
        const isLeft = prop.id.endsWith('_l');
        seats.push({
          id: `${prop.id}_seat`,
          propId: prop.id,
          label: 'Chair',
          position: { x: cx, y: y + 30 },
          exitPosition: { x: isLeft ? x - 16 : x + width + 16, y: y + 30 },
          facing: isLeft ? 'right' : 'left',
        });
        break;
      }
      case 'entry_bench':
        seats.push(
          {
            id: `${prop.id}_seat_l`,
            propId: prop.id,
            label: 'Bench',
            position: { x: x + 32, y: y + 30 },
            exitPosition: { x: x + 32, y: y - 16 },
            facing: 'up',
          },
          {
            id: `${prop.id}_seat_r`,
            propId: prop.id,
            label: 'Bench',
            position: { x: x + 74, y: y + 30 },
            exitPosition: { x: x + 74, y: y - 16 },
            facing: 'up',
          },
        );
        break;
      default:
        break;
    }
  }
  cachedRoomSeats = seats;
  return seats;
}

export function findSeatById(seatId: string): RoomSeat | null {
  return getRoomSeats().find((seat) => seat.id === seatId) ?? null;
}

export function findNearestSeat(
  pos: Vec2,
  occupiedSeatIds?: ReadonlySet<string>,
  maxRange: number = INTERACTION_RANGE_SEAT,
): RoomSeat | null {
  let bestOpen: RoomSeat | null = null;
  let bestDist = maxRange;
  const seats = getRoomSeats();
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i];
    if (occupiedSeatIds?.has(seat.id)) continue;
    const dist = distanceBetween(pos, seat.position);
    if (dist <= bestDist) {
      bestDist = dist;
      bestOpen = seat;
    }
  }
  return bestOpen;
}

export interface TableDrinkSpot {
  tableId: string;
  position: Vec2;
  sortY: number;
}

/**
 * Returns the empty table surface coordinate directly in front of a seated player
 * so held drink bottles are automatically placed on the table when sitting down
 * and picked right back up into the player's hand when standing.
 * Returns null for standalone seats (e.g. loveseat or entry bench) with no table.
 */
export function getTableDrinkSpotForSeat(
  seatId: string | null | undefined,
): TableDrinkSpot | null {
  if (!seatId) return null;

  const banquet = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'banquet_table_main');
  if (banquet) {
    const sortY = banquet.sortY + 1;
    const chairMap: Record<string, Vec2> = {
      chair_n_1_seat: { x: 635, y: 233 },
      chair_n_2_seat: { x: 743, y: 233 },
      chair_n_3_seat: { x: 855, y: 233 },
      chair_n_4_seat: { x: 965, y: 233 },
      chair_s_1_seat: { x: 635, y: 277 },
      chair_s_2_seat: { x: 743, y: 277 },
      chair_s_3_seat: { x: 855, y: 277 },
      chair_s_4_seat: { x: 965, y: 277 },
      chair_w_1_seat: { x: 598, y: 263 },
      chair_e_1_seat: { x: 1002, y: 263 },
    };
    const pos = chairMap[seatId];
    if (pos) {
      return { tableId: banquet.id, position: pos, sortY };
    }
  }

  const coffee = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'coffee_table_west');
  if (coffee) {
    const sortY = coffee.sortY + 1;
    const sofaMap: Record<string, Vec2> = {
      tv_sofa_north_seat: { x: 186, y: 580 },
      tv_sofa_south_seat: { x: 254, y: 604 },
      tv_sofa_west_seat: { x: 182, y: 603 },
      tv_sofa_east_seat: { x: 258, y: 580 },
    };
    const pos = sofaMap[seatId];
    if (pos) {
      return { tableId: coffee.id, position: pos, sortY };
    }
  }

  const bistro = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'round_table_sw');
  if (bistro) {
    const sortY = bistro.sortY + 1;
    const bistroMap: Record<string, Vec2> = {
      bistro_chair_sw_l_seat: { x: 420, y: 806 },
      bistro_chair_sw_r_seat: { x: 446, y: 806 },
    };
    const pos = bistroMap[seatId];
    if (pos) {
      return { tableId: bistro.id, position: pos, sortY };
    }
  }

  return null;
}

/**
 * Returns the banquet table surface coordinates for serving a dinner plate
 * alongside the seated guest's bar drink (if they have one).
 */
export function getTableDinnerSpotForSeat(
  seatId: string | null | undefined,
): { plate: Vec2; drink: Vec2; sortY: number } | null {
  if (!seatId || !isBanquetSeatId(seatId)) return null;
  const banquet = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'banquet_table_main');
  if (!banquet) return null;
  const sortY = banquet.sortY + 2;
  const map: Record<string, { plate: Vec2; drink: Vec2 }> = {
    chair_n_1_seat: { plate: { x: 635, y: 234 }, drink: { x: 653, y: 233 } },
    chair_n_2_seat: { plate: { x: 743, y: 234 }, drink: { x: 761, y: 233 } },
    chair_n_3_seat: { plate: { x: 855, y: 234 }, drink: { x: 873, y: 233 } },
    chair_n_4_seat: { plate: { x: 965, y: 234 }, drink: { x: 983, y: 233 } },
    chair_s_1_seat: { plate: { x: 635, y: 277 }, drink: { x: 653, y: 276 } },
    chair_s_2_seat: { plate: { x: 743, y: 277 }, drink: { x: 761, y: 276 } },
    chair_s_3_seat: { plate: { x: 855, y: 277 }, drink: { x: 873, y: 276 } },
    chair_s_4_seat: { plate: { x: 965, y: 277 }, drink: { x: 983, y: 276 } },
    chair_w_1_seat: { plate: { x: 602, y: 263 }, drink: { x: 600, y: 247 } },
    chair_e_1_seat: { plate: { x: 998, y: 263 }, drink: { x: 1000, y: 247 } },
  };
  const entry = map[seatId];
  return entry ? { ...entry, sortY } : null;
}

export const COZY_CHAT_LINES: readonly string[] = [
  'Nice party!',
  'Good arrangements!',
  'Love the vibe!',
  'Great music!',
  'Amazing cake!',
  'So cozy here!',
  'Best birthday ever!',
  'Cool lights!',
  'Cheers!',
  'Awesome hangout!',
  'Good snacks!',
  'Nice decor!',
  'What a night!',
  'Good times!',
  'Totally fun!',
  'Love this room!',
  'Great playlist!',
  'Super comfy!',
] as const;

export function getSeatChatGroupKey(seatId: string | null | undefined): string | null {
  if (!seatId) return null;
  if (seatId.startsWith('loveseat_east_mid_')) return 'loveseat_east_mid';
  if ((BOTTLE_LOUNGE_SEAT_IDS as readonly string[]).includes(seatId)) return 'coffee_table_west';
  if (seatId.startsWith('bistro_chair_sw_')) return 'round_table_sw';
  if (seatId.startsWith('entry_bench_s_')) return 'entry_bench_s';
  if (seatId.startsWith('chair_')) return 'banquet_table_main';
  return null;
}

