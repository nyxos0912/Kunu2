import {
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_PLAYER,
  INTERACTION_RANGE_SLAP,
  PARTY_ZONES,
  findNearestCandleTarget,
  findNearestOtherPlayer,
  findNearestSeat,
  findNearestUnpoppedBalloon,
  findNearestWindowIndex,
  getFireplaceAnchor,
  getFridgeAnchor,
  getHeldSliceId,
  getWindowAnchor,
  hasFreshCake,
  hasGoldenKey,
  isCakeTableOccupied,
  isNearFireplace,
  isNearFridge,
  isNearZone,
  type BalloonPublic,
  type CakeProjectileKind,
  type CandleTargetId,
  type PlayerSnapshot,
  type RoomSeat,
  type RoomSnapshot,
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
  nearSofa: boolean;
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
    nearSofa: false,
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
  const nearSofa = Boolean(
    (local.seatId && local.seatId.startsWith('sofa_west_main')) ||
      (nearSeat && nearSeat.propId === 'sofa_west_main') ||
      Math.hypot(pos.x - 202, pos.y - 532) <= 135,
  );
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

  let desktopPrompt: WorldPromptOverlay | null = null;
  if (canPlaceFreshCake) {
    desktopPrompt = { position: PARTY_ZONES.cake_area.center, keyLabel: 'E', actionLabel: 'Put Cake on Table' };
  } else if (canUnlockCake) {
    desktopPrompt = { position: PARTY_ZONES.cake_area.center, keyLabel: 'E', actionLabel: 'Unlock Cake' };
  } else if (canCutCake) {
    desktopPrompt = { position: PARTY_ZONES.cake_area.center, keyLabel: 'E', actionLabel: 'Cut Cake' };
  } else if (canTakeSlice) {
    desktopPrompt = { position: PARTY_ZONES.cake_area.center, keyLabel: 'E', actionLabel: 'Take Slice' };
  } else if (canSmear && smearTarget) {
    desktopPrompt = { position: smearTarget.position, keyLabel: 'E', actionLabel: `Smear ${smearTarget.name}` };
  } else if (canFeed && feedTarget) {
    desktopPrompt = { position: feedTarget.position, keyLabel: 'E', actionLabel: `Feed ${feedTarget.name}` };
  } else if (nearestBalloon) {
    desktopPrompt = { position: nearestBalloon.position, keyLabel: 'E', actionLabel: 'Pop Balloon' };
  } else if (nearDj) {
    desktopPrompt = { position: PARTY_ZONES.dj_corner.center, keyLabel: 'E', actionLabel: 'DJ Booth' };
  } else if (nearTv) {
    desktopPrompt = { position: PARTY_ZONES.tv_area.center, keyLabel: 'E', actionLabel: 'TV Controls' };
  } else if (nearFridge) {
    desktopPrompt = {
      position: getFridgeAnchor(),
      keyLabel: 'E',
      actionLabel: fridgeIsOpen ? (playerHasFreshCake ? 'Close Fridge' : 'Take Cake / Close') : 'Open Fridge',
    };
  } else if (canSendGift) {
    desktopPrompt = { position: PARTY_ZONES.gift_corner.center, keyLabel: 'E', actionLabel: 'Send Gift' };
  } else if (isBb && nearGiftCorner && unopenedGiftCount > 0) {
    desktopPrompt = { position: PARTY_ZONES.gift_corner.center, keyLabel: 'E', actionLabel: 'Open Gifts' };
  } else if (nearFireplace) {
    desktopPrompt = {
      position: getFireplaceAnchor(),
      keyLabel: 'E',
      actionLabel: fireplaceLit ? 'Put Out Fire' : 'Light Fire',
    };
  } else if (nearWindowIndex !== null) {
    const winAnchor = getWindowAnchor(nearWindowIndex);
    if (winAnchor) {
      desktopPrompt = {
        position: { x: winAnchor.x, y: winAnchor.y + 18 },
        keyLabel: 'E',
        actionLabel: isNearestWindowClosed ? 'Open Window' : 'Close Window',
      };
    }
  } else if (nearestCandle && nearestCandle.target === 'banquet') {
    desktopPrompt = {
      position: nearestCandle.anchor,
      keyLabel: 'E',
      actionLabel: isNearestCandleLit ? 'Blow Candles' : 'Light Candles',
    };
  } else if (nearestCandle && nearestCandle.target === 'cake') {
    desktopPrompt = {
      position: nearestCandle.anchor,
      keyLabel: 'C',
      actionLabel: isNearestCandleLit ? 'Blow Candles' : 'Light Candles',
    };
  } else if (isSitting) {
    desktopPrompt = {
      position: { x: pos.x, y: pos.y - 6 },
      keyLabel: 'E',
      actionLabel: 'Stand Up',
    };
  } else if (nearSeat) {
    desktopPrompt = {
      position: nearSeat.position,
      keyLabel: 'E',
      actionLabel: `Sit on ${nearSeat.label}`,
    };
  }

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
    nearSofa,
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
