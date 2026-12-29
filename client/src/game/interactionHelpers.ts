import {
  EFFECT_SMOKING,
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_PLAYER,
  INTERACTION_RANGE_SLAP,
  INTERACTION_RANGE_WAITRESS,
  findNearestCandleTarget,
  findNearestOtherPlayer,
  findNearestSeat,
  findNearestUnpoppedBalloon,
  findNearestWindowIndex,
  getHeldSliceId,
  getHeldSnackInfo,
  hasDrinkBottle,
  hasFreshCake,
  hasGoldenKey,
  hasSnack,
  isCakeTableOccupied,
  isNearBottleTable,
  isNearFireplace,
  isNearFridge,
  isNearMiniBar,
  isNearToilet,
  isNearWaitressCorner,
  isNearZone,
  isWithinRange,
  type BalloonPublic,
  type CakeProjectileKind,
  type CandleTargetId,
  type DinnerOrderState,
  type PlayerSnapshot,
  type RoomSeat,
  type RoomSnapshot,
  type StaffNpcState,
} from '@shared/index.ts';
import type { WorldPromptOverlay } from './Renderer.ts';

export interface InteractionEligibility {
  nearDj: boolean;
  nearTv: boolean;
  nearWindowIndex: number | null;
  isNearestWindowClosed: boolean;
  allWindowsClosed: boolean;
  nearFireplace: boolean;
  fireplaceLit: boolean;
  nearCandleTarget: CandleTargetId | null;
  isNearestCandleLit: boolean;
  nearFridge: boolean;
  fridgeIsOpen: boolean;
  hasFreshCake: boolean;
  canTakeFridgeCake: boolean;
  canPlaceFreshCake: boolean;
  cakeTableOccupied: boolean;
  isSitting: boolean;
  nearSeat: RoomSeat | null;
  nearBottleTable: boolean;
  canSpinBottle: boolean;
  isBottleSpinning: boolean;
  nearMiniBar: boolean;
  nearToilet: boolean;
  hasDrinkBottle: boolean;
  hasSnack: boolean;
  heldSnackLabel: string | null;
  nearWaitressCorner: boolean;
  nearDrinksWaitress: boolean;
  nearSnacksWaitress: boolean;
  canGetDrinkFromStaff: boolean;
  canGetSnackFromStaff: boolean;
  dinnerOrder: DinnerOrderState | null;
  canEatDinner: boolean;
  nearDancer: StaffNpcState | null;
  canGiveSnackToDancer: boolean;
  canGiveDrinkToDancer: boolean;
  kissingDancer: StaffNpcState | null;
  nearGirlfriend: StaffNpcState | null;
  isSmoking: boolean;
  heldThrowKind: CakeProjectileKind;
  nearestBalloon: BalloonPublic | null;
  nearCake: boolean;
  canUnlockCake: boolean;
  canCutCake: boolean;
  canTakeSlice: boolean;
  nearGiftCorner: boolean;
  canSendGift: boolean;
  canOpenGifts: boolean;
  unopenedGiftCount: number;
  hasKey: boolean;
  hasSlice: boolean;
  canFeed: boolean;
  feedTarget: PlayerSnapshot | null;
  canSmear: boolean;
  smearTarget: PlayerSnapshot | null;
  canSlap: boolean;
  slapTarget: PlayerSnapshot | null;
  availableSlices: number;
  poppedBalloons: number;
  desktopPrompt: WorldPromptOverlay | null;
}

export function computeInteractionEligibility(
  snapshot: RoomSnapshot | null,
  localPlayerId: string | null,
): InteractionEligibility {
  const empty: InteractionEligibility = {
    nearDj: false,
    nearTv: false,
    nearWindowIndex: null,
    isNearestWindowClosed: false,
    allWindowsClosed: false,
    nearFireplace: false,
    fireplaceLit: true,
    nearCandleTarget: null,
    isNearestCandleLit: true,
    nearFridge: false,
    fridgeIsOpen: false,
    hasFreshCake: false,
    canTakeFridgeCake: false,
    canPlaceFreshCake: false,
    cakeTableOccupied: false,
    isSitting: false,
    nearSeat: null,
    nearBottleTable: false,
    canSpinBottle: false,
    isBottleSpinning: false,
    nearMiniBar: false,
    nearToilet: false,
    hasDrinkBottle: false,
    hasSnack: false,
    heldSnackLabel: null,
    nearWaitressCorner: false,
    nearDrinksWaitress: false,
    nearSnacksWaitress: false,
    canGetDrinkFromStaff: false,
    canGetSnackFromStaff: false,
    dinnerOrder: null,
    canEatDinner: false,
    nearDancer: null,
    canGiveSnackToDancer: false,
    canGiveDrinkToDancer: false,
    kissingDancer: null,
    nearGirlfriend: null,
    isSmoking: false,
    heldThrowKind: 'cake_ball',
    nearestBalloon: null,
    nearCake: false,
    canUnlockCake: false,
    canCutCake: false,
    canTakeSlice: false,
    nearGiftCorner: false,
    canSendGift: false,
    canOpenGifts: false,
    unopenedGiftCount: 0,
    hasKey: false,
    hasSlice: false,
    canFeed: false,
    feedTarget: null,
    canSmear: false,
    smearTarget: null,
    canSlap: false,
    slapTarget: null,
    availableSlices: 0,
    poppedBalloons: 0,
    desktopPrompt: null,
  };

  if (!snapshot || !localPlayerId) {
    return empty;
  }

  const local = snapshot.players.find((p) => p.id === localPlayerId);
  if (!local) {
    return empty;
  }

  const pos = local.position;
  const isBb = local.role === 'birthday_boy';
  const isFriend = local.role === 'friend';
  const hasKey = hasGoldenKey(local.inventory);
  const hasSlice = getHeldSliceId(local.inventory) !== null;
  const playerHasFreshCake = hasFreshCake(local.inventory);
  const nearDj = isNearZone(pos, 'dj_corner');
  const nearTv = isNearZone(pos, 'tv_area');
  const nearWindowIndex = findNearestWindowIndex(pos);
  const ambiance = snapshot.ambiance;
  const fridgeIsOpen = Boolean(ambiance?.fridgeIsOpen);
  const nearFridge = isNearFridge(pos);
  const isNearestWindowClosed =
    nearWindowIndex !== null ? Boolean(ambiance?.windowsClosed?.[nearWindowIndex]) : false;
  const allWindowsClosed = Boolean(
    ambiance?.windowsClosed && ambiance.windowsClosed.length > 0 && ambiance.windowsClosed.every(Boolean),
  );
  const nearFireplace = isNearFireplace(pos);
  const fireplaceLit = ambiance ? ambiance.fireplaceLit : true;
  const nearestCandle = findNearestCandleTarget(pos, snapshot.cake.isCut);
  const nearCandleTarget = nearestCandle?.target ?? null;
  const isNearestCandleLit = nearestCandle
    ? nearestCandle.target === 'mantle'
      ? ambiance
        ? ambiance.mantleCandlesLit
        : true
      : nearestCandle.target === 'banquet'
        ? ambiance
          ? ambiance.banquetCandlesLit
          : true
        : ambiance
          ? ambiance.cakeCandlesLit
          : true
    : false;
  const nearestBalloon = findNearestUnpoppedBalloon(pos, snapshot.balloons.items, INTERACTION_RANGE_BALLOON);
  const nearCake = isNearZone(pos, 'cake_area');
  const nearGiftCorner = isNearZone(pos, 'gift_corner');
  const unopenedGiftCount = snapshot.gifts.filter((g) => !g.opened).length;
  const availableSlices = snapshot.cake.slices.filter((s) => s.status === 'available').length;
  const poppedBalloons = snapshot.balloons.items.filter((b) => b.popped).length;

  const cakeTableOccupied = isCakeTableOccupied(snapshot.cake);
  const canUnlockCake = isBb && hasKey && nearCake && snapshot.cake.lockState === 'locked';
  const canCutCake = isBb && nearCake && snapshot.cake.lockState === 'unlocked' && !snapshot.cake.isCut;
  const canTakeSlice = nearCake && snapshot.cake.isCut && !hasSlice && availableSlices > 0;
  const canTakeFridgeCake = nearFridge && fridgeIsOpen && !playerHasFreshCake;
  const canPlaceFreshCake = playerHasFreshCake && nearCake && !cakeTableOccupied;
  const canSendGift = isFriend && nearGiftCorner;
  const canOpenGifts = isBb && unopenedGiftCount > 0;

  const isSitting = Boolean(local.isSitting ?? local.seatId);
  const occupiedSeatIds = new Set<string>();
  for (const p of snapshot.players) {
    if (p.seatId && p.connectionStatus === 'connected') {
      occupiedSeatIds.add(p.seatId);
    }
  }
  const nearSeat = isSitting ? null : findNearestSeat(pos, occupiedSeatIds);
  const nearBottleTable = isNearBottleTable(pos, local.seatId);
  const isBottleSpinning = Boolean(snapshot.bottle?.isSpinning);
  const canSpinBottle = nearBottleTable && !isBottleSpinning;
  const nearMiniBar = isNearMiniBar(pos);
  const nearToilet = isNearToilet(pos);
  const playerHasDrinkBottle = hasDrinkBottle(local.inventory);
  const snackInfo = getHeldSnackInfo(local.inventory);
  const playerHasSnack = hasSnack(local.inventory);
  const nearWaitressCorner = isNearWaitressCorner(pos);
  const drinksNpc = snapshot.staff?.npcs.find((n) => n.role === 'drinks_waitress');
  const snacksNpc = snapshot.staff?.npcs.find((n) => n.role === 'snacks_waitress');
  const nearDrinksWaitress = Boolean(
    drinksNpc && isWithinRange(pos, drinksNpc.position, INTERACTION_RANGE_WAITRESS),
  );
  const nearSnacksWaitress = Boolean(
    snacksNpc && isWithinRange(pos, snacksNpc.position, INTERACTION_RANGE_WAITRESS),
  );
  const canGetDrinkFromStaff = nearDrinksWaitress || nearWaitressCorner;
  const canGetSnackFromStaff = nearSnacksWaitress || nearWaitressCorner;
  const dinnerOrder =
    snapshot.staff?.dinnerOrders.find((o) => o.playerId === local.id) ?? null;
  const canEatDinner = Boolean(dinnerOrder && dinnerOrder.status === 'served' && isSitting);
  let nearDancer: StaffNpcState | null = null;
  let nearestDancerDist = 134;
  let kissingDancer: StaffNpcState | null = null;
  const nowTs = Date.now();
  for (const npc of snapshot.staff?.npcs ?? []) {
    if (npc.role !== 'dancer') continue;
    const dist = Math.hypot(pos.x - npc.position.x, pos.y - npc.position.y);
    if (dist <= nearestDancerDist) {
      nearestDancerDist = dist;
      nearDancer = npc;
    }
    if (
      npc.kissingPlayerId === local.id &&
      (!npc.kissingUntil || npc.kissingUntil > nowTs) &&
      dist <= 195
    ) {
      kissingDancer = npc;
    }
  }
  const canGiveSnackToDancer = Boolean(nearDancer && playerHasSnack);
  const canGiveDrinkToDancer = Boolean(nearDancer && playerHasDrinkBottle);
  let nearGirlfriend: StaffNpcState | null = null;
  if (isBb) {
    const gf = snapshot.staff?.npcs.find((n) => n.role === 'girlfriend') ?? null;
    if (gf && Math.hypot(pos.x - gf.position.x, pos.y - gf.position.y) <= 175) {
      nearGirlfriend = gf;
    }
  }
  const isSmoking = local.statusEffects.some((e) => e.effectType === EFFECT_SMOKING);
  const heldThrowKind: CakeProjectileKind = playerHasFreshCake
    ? 'whole_cake'
    : hasSlice
      ? 'cake_slice'
      : 'cake_ball';

  const feedTarget = hasSlice
    ? findNearestOtherPlayer(pos, local.id, snapshot.players, INTERACTION_RANGE_PLAYER)
    : null;
  const canFeed = feedTarget !== null;

  const smearTarget =
    isFriend && hasSlice
      ? findNearestOtherPlayer(
          pos,
          local.id,
          snapshot.players,
          INTERACTION_RANGE_PLAYER,
          (candidate) => candidate.role === 'birthday_boy',
        )
      : null;
  const canSmear = smearTarget !== null;

  const slapTarget = findNearestOtherPlayer(
    pos,
    local.id,
    snapshot.players,
    INTERACTION_RANGE_SLAP,
  );
  const canSlap = slapTarget !== null;

  const desktopPrompt: WorldPromptOverlay | null = null;

  return {
    nearDj,
    nearTv,
    nearWindowIndex,
    isNearestWindowClosed,
    allWindowsClosed,
    nearFireplace,
    fireplaceLit,
    nearCandleTarget,
    isNearestCandleLit,
    nearFridge,
    fridgeIsOpen,
    hasFreshCake: playerHasFreshCake,
    canTakeFridgeCake,
    canPlaceFreshCake,
    cakeTableOccupied,
    isSitting,
    nearSeat,
    nearBottleTable,
    canSpinBottle,
    isBottleSpinning,
    nearMiniBar,
    nearToilet,
    hasDrinkBottle: playerHasDrinkBottle,
    hasSnack: playerHasSnack,
    heldSnackLabel: snackInfo?.shortLabel ?? null,
    nearWaitressCorner,
    nearDrinksWaitress,
    nearSnacksWaitress,
    canGetDrinkFromStaff,
    canGetSnackFromStaff,
    dinnerOrder,
    canEatDinner,
    nearDancer,
    canGiveSnackToDancer,
    canGiveDrinkToDancer,
    kissingDancer,
    nearGirlfriend,
    isSmoking,
    heldThrowKind,
    nearestBalloon,
    nearCake,
    canUnlockCake,
    canCutCake,
    canTakeSlice,
    nearGiftCorner,
    canSendGift,
    canOpenGifts,
    unopenedGiftCount,
    hasKey,
    hasSlice,
    canFeed,
    feedTarget,
    canSmear,
    smearTarget,
    canSlap,
    slapTarget,
    availableSlices,
    poppedBalloons,
    desktopPrompt,
  };
}
