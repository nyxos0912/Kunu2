import type { PartyEmote } from './constants.ts';

export type PlayerRole = 'birthday_boy' | 'friend';

export type FacingDirection = 'up' | 'down' | 'left' | 'right';

export type AnimationState = 'idle' | 'walk';

export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export type RoomPhase = 'active' | 'paused_birthday_boy_away';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Extensible inventory item type so keys, cake slices, gifts, and party props
 * live cleanly inside Player without changing core player structure.
 */
export type InventoryItemCategory = 'key' | 'food' | 'gift' | 'prop' | 'misc';

export interface InventoryItem {
  id: string;
  itemType: string;
  category: InventoryItemCategory;
  label: string;
  quantity: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface PlayerInventory {
  maxSlots: number;
  items: InventoryItem[];
}

export interface StatusEffect {
  id: string;
  effectType: string;
  startedAt: number;
  durationMs: number | null;
  metadata?: Record<string, string | number | boolean>;
}

export interface Player {
  id: string;
  name: string;
  role: PlayerRole;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  color: string;
  inventory: PlayerInventory;
  statusEffects: StatusEffect[];
  connectionStatus: ConnectionStatus;
  lastProcessedInputSeq: number;
  joinedAt: number;
  disconnectedAt: number | null;
  /** Server-authoritative knockback velocity (px/sec) decayed by damping. */
  knockbackVelocity?: Vec2;
  /** Server epoch ms timestamp until which normal movement input is stunned. */
  stunnedUntil?: number;
  /** Currently occupied chair/sofa seat ID, if sitting. */
  seatId?: string | null;
  /** Convenience flag mirrored from seatId !== null. */
  isSitting?: boolean;
  /** Server-authoritative slippery wet-floor momentum velocity (px/sec). */
  slideVelocity?: Vec2;
  /** Server epoch ms until which the player cannot slip and fall again. */
  slipImmunityUntil?: number;
}

export interface Room {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  pausedReason: string | null;
  maxPlayers: number;
  players: Map<string, Player>;
  tick: number;
}

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveY: number;
  dt: number;
  timestamp: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  role: PlayerRole;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  color: string;
  inventory: PlayerInventory;
  statusEffects: StatusEffect[];
  connectionStatus: ConnectionStatus;
  lastProcessedInputSeq: number;
  seatId?: string | null;
  isSitting?: boolean;
}

// === DJ SYSTEM ===

export type LightingMode = 'normal' | 'party' | 'natural';

export type DjAction =
  | 'play'
  | 'pause'
  | 'next'
  | 'prev'
  | 'select'
  | 'set_lighting'
  | 'set_custom_track'
  | 'clear_custom_track';

/**
 * Ephemeral metadata for a song played directly from a player's device via WebRTC P2P.
 * The server never stores or buffers any audio file bytes.
 */
export interface DjCustomTrackMeta {
  id: string;
  title: string;
  hostPlayerId: string;
  hostPlayerName: string;
  durationMs: number;
}

export interface DjState {
  trackIndex: number;
  trackId: string | null;
  isPlaying: boolean;
  /** Current room lighting mode: warm room lights, party mode (disco + natural), or natural only. */
  lightingMode: LightingMode;
  /** Ephemeral active track streamed directly from a player's device (null for built-in tracks). */
  customTrack?: DjCustomTrackMeta | null;
  /** Server ms timestamp when the current playback segment started/resumed. */
  startedAtServerTime: number | null;
  /** Track elapsed position (ms) when paused or at the moment startedAtServerTime began. */
  pausedPositionMs: number;
  /** Monotonic state revision for ordered client sync. */
  revision: number;
  updatedBy: string | null;
}

export interface DjControlPayload {
  action: DjAction;
  trackId?: string;
  lightingMode?: LightingMode;
  customTrackTitle?: string;
  customTrackDurationMs?: number;
  eventId?: string;
}

export interface DjRtcSignalPayload {
  targetPlayerId: string;
  trackId: string;
  kind: 'request' | 'offer' | 'answer' | 'ice';
  sdp?: string;
  candidate?: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
  };
}

// === SHARED TV SYSTEM ===

export type TvAction = 'power_on' | 'power_off' | 'toggle_power' | 'next' | 'prev' | 'random' | 'select';

export interface TvState {
  isOn: boolean;
  currentImageId: string | null;
  currentIndex: number;
  revision: number;
  updatedBy: string | null;
  updatedAt: number;
}

export interface TvControlPayload {
  action: TvAction;
  imageId?: string;
  eventId?: string;
}

// === ROOM AMBIANCE SYSTEM (WINDOWS, FIREPLACE & CANDLES) ===

export type CandleTargetId = 'mantle' | 'banquet' | 'cake';

export type AmbianceAction =
  | 'toggle_window'
  | 'set_all_windows'
  | 'toggle_fireplace'
  | 'toggle_candles'
  | 'toggle_fridge'
  | 'take_fridge_cake'
  | 'place_fresh_cake';

export interface AmbianceState {
  /** Per-window closed state indexed by PARTY_ROOM_WORLD.windows. */
  windowsClosed: boolean[];
  /** Whether the north fireplace fire is currently lit. */
  fireplaceLit: boolean;
  /** Whether the twin mantle candlesticks on the fireplace are lit. */
  mantleCandlesLit: boolean;
  /** Whether the twin brass candlesticks on the banquet table are lit. */
  banquetCandlesLit: boolean;
  /** Whether the birthday cake candles are lit (shown while cake is uncut). */
  cakeCandlesLit: boolean;
  /** Whether the wall-mounted cake fridge door is currently open. */
  fridgeIsOpen?: boolean;
  /** Server timestamp when the fridge door was opened (null when closed). */
  fridgeOpenedAt?: number | null;
  /** Whether the fridge has been left open long enough (>= 20s) to chill the room. */
  fridgeChillActive?: boolean;
  /** Smooth 0..1 chill strength for Frosty screen/character effects. */
  chillIntensity?: number;
  /** Monotonic state revision for ordered client sync. */
  revision: number;
  updatedBy: string | null;
}

export interface AmbianceControlPayload {
  action: AmbianceAction;
  windowIndex?: number;
  closed?: boolean;
  candleTarget?: CandleTargetId;
  lit?: boolean;
  eventId?: string;
}

// === BALLOON SYSTEM ===

export interface BalloonPublic {
  id: string;
  index: number;
  position: Vec2;
  color: string;
  popped: boolean;
  poppedByPlayerId: string | null;
  poppedAt: number | null;
}

export interface BalloonStateSnapshot {
  items: BalloonPublic[];
  keyDiscovered: boolean;
  keyPendingForBirthdayBoy: boolean;
  keyHolderId: string | null;
}

export interface BalloonPopPayload {
  balloonId: string;
  eventId?: string;
}

export interface BalloonPoppedEvent {
  roomCode: string;
  balloonId: string;
  index: number;
  position: Vec2;
  color: string;
  poppedByPlayerId: string;
  poppedByName: string;
  containedKey: boolean;
  keyHolderId: string | null;
  keyPendingForBirthdayBoy: boolean;
  balloons: BalloonStateSnapshot;
  timestamp: number;
}

// === CAKE SYSTEM ===

export type CakeLockState = 'locked' | 'unlocked';
export type CakeSliceStatus = 'available' | 'held' | 'consumed';

export interface CakeSlice {
  id: string;
  index: number;
  status: CakeSliceStatus;
  holderId: string | null;
  consumedById: string | null;
  interactionKind: 'feed' | 'smear' | null;
}

export interface CakeStateSnapshot {
  lockState: CakeLockState;
  isCut: boolean;
  unlockedAt: number | null;
  cutAt: number | null;
  slices: CakeSlice[];
}

export interface CakeActionPayload {
  eventId?: string;
}

export interface CakePickupSlicePayload {
  sliceId?: string;
  eventId?: string;
}

export interface CakeFeedPayload {
  targetPlayerId?: string;
  eventId?: string;
}

export interface CakeSmearPayload {
  eventId?: string;
}

export interface CakeUnlockedEvent {
  roomCode: string;
  unlockedById: string;
  unlockedByName: string;
  cake: CakeStateSnapshot;
  timestamp: number;
}

export interface CakeCutEvent {
  roomCode: string;
  cutById: string;
  cutByName: string;
  cake: CakeStateSnapshot;
  timestamp: number;
}

export interface CakeSlicePickedEvent {
  roomCode: string;
  sliceId: string;
  playerId: string;
  playerName: string;
  cake: CakeStateSnapshot;
  timestamp: number;
}

export interface CakeFedEvent {
  roomCode: string;
  sliceId: string;
  fromPlayerId: string;
  fromPlayerName: string;
  toPlayerId: string;
  toPlayerName: string;
  cake: CakeStateSnapshot;
  timestamp: number;
}

export interface CakeSmearedEvent {
  roomCode: string;
  sliceId: string;
  fromPlayerId: string;
  fromPlayerName: string;
  targetPlayerId: string;
  targetPlayerName: string;
  durationMs: number;
  cake: CakeStateSnapshot;
  timestamp: number;
}

// === CAKE-BALL PROJECTILES ===

export type CakeProjectileKind = 'cake_ball' | 'cake_slice' | 'whole_cake';

export interface CakeFloorSplat {
  id: string;
  position: Vec2;
  kind: CakeProjectileKind;
  createdAt: number;
  expiresAt: number;
  rotation: number;
}

export interface CakeBallSnapshot {
  id: string;
  ownerId: string;
  position: Vec2;
  velocity: Vec2;
  radius: number;
  kind?: CakeProjectileKind;
  ageMs?: number;
  lifetimeMs?: number;
}

export interface CakeThrowPayload {
  aimX?: number;
  aimY?: number;
  eventId?: string;
}

export interface CakeBallHitEvent {
  roomCode: string;
  projectileId: string;
  attackerId: string;
  attackerName: string;
  targetId: string;
  targetName: string;
  position: Vec2;
  kind?: CakeProjectileKind;
  durationMs: number;
  stunDurationMs: number;
  knockbackVelocity: Vec2;
  timestamp: number;
}

// === GIFT SYSTEM ===

/** Public gift summary. Message is omitted until the gift is opened by Birthday Boy. */
export interface GiftSummary {
  id: string;
  senderId: string;
  senderName: string;
  createdAt: number;
  opened: boolean;
  openedAt: number | null;
  /** Only populated once opened === true. Never leaked before opening. */
  message?: string;
}

export interface GiftSendPayload {
  message: string;
  eventId?: string;
}

export interface GiftOpenPayload {
  giftId: string;
  eventId?: string;
}

export interface GiftOpenedEvent {
  roomCode: string;
  gift: Required<Pick<GiftSummary, 'id' | 'senderId' | 'senderName' | 'createdAt' | 'opened' | 'openedAt' | 'message'>>;
  openedById: string;
  timestamp: number;
}

// === EMOTES & FINALE ===

export interface EmoteSendPayload {
  emote: PartyEmote;
  groupId?: string;
  targetPlayerId?: string;
  eventId?: string;
}

export interface EmoteBroadcastEvent {
  roomCode: string;
  playerId: string;
  playerName: string;
  emote: PartyEmote;
  durationMs?: number;
  groupId?: string;
  participantIds?: string[];
  targetPlayerId?: string;
  targetName?: string;
  timestamp: number;
}

export interface PartyFinaleEvent {
  roomCode: string;
  triggeredAt: number;
  reason: string;
}

// === SPIN THE BOTTLE ===

export interface BottleState {
  angleRad: number;
  startAngleRad: number;
  targetAngleRad: number;
  isSpinning: boolean;
  spinStartedAt: number | null;
  spinDurationMs: number;
  spunByPlayerId: string | null;
  spunByName: string | null;
  selectedSeatId: string | null;
  taggedPlayerId: string | null;
  taggedPlayerName: string | null;
  tagLabel: string;
  taggedUntil: number | null;
  revision: number;
}

export interface BottleSpinPayload {
  eventId?: string;
}

export interface BottleLandedEvent {
  roomCode: string;
  bottle: BottleState;
  taggedPlayerId: string | null;
  taggedPlayerName: string | null;
  selectedSeatId: string | null;
  tagLabel: string;
  spunByName: string;
  timestamp: number;
}

// === MINI BAR, DRINK SPILLS & WET FLOOR ===

export interface DrinkSpill {
  id: string;
  position: Vec2;
  radius: number;
  color: string;
  createdById: string;
  createdByName: string;
  createdAt: number;
  expiresAt: number;
  seed: number;
}

export type MinibarAction = 'take_drink' | 'take_smoke' | 'spill_drink';

export interface MinibarControlPayload {
  action: MinibarAction;
  eventId?: string;
}

export interface MinibarActionResult {
  action: MinibarAction;
  bottleColor?: string;
  spill?: DrinkSpill;
}

export interface DrinkSpilledEvent {
  roomCode: string;
  spill: DrinkSpill;
  playerId: string;
  playerName: string;
  timestamp: number;
}

export interface PlayerSlippedEvent {
  roomCode: string;
  playerId: string;
  playerName: string;
  position: Vec2;
  timestamp: number;
}

// === TOILET & HAGGU TAG ===

export interface ToiletUsePayload {
  eventId?: string;
}

export interface ToiletFlushedEvent {
  roomCode: string;
  playerId: string;
  playerName: string;
  tagLabel: string;
  taggedUntil: number;
  timestamp: number;
}

// === STAFF NPCs (DJ, WAITRESSES, SNACKS & DINING SERVICE) ===

export type StaffRole = 'dj' | 'drinks_waitress' | 'snacks_waitress' | 'dining_waitress' | 'dancer' | 'girlfriend';

export type StaffCarryKind = 'none' | 'drinks_tray' | 'snacks_tray' | 'dinner_tray';

export interface StaffNpcState {
  id: string;
  role: StaffRole;
  name: string;
  position: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  carryingKind: StaffCarryKind;
  carryingColor?: string;
  speechText?: string | null;
  speechExpiresAt?: number | null;
  targetSeatId?: string | null;
  targetPlayerId?: string | null;
  kissingPlayerId?: string | null;
  kissingUntil?: number | null;
  coupleDancing?: boolean;
  clappingUntil?: number | null;
}

export type DinnerOrderStatus = 'asking' | 'fetching' | 'served' | 'eating' | 'finished';

export interface DinnerOrderState {
  playerId: string;
  seatId: string;
  status: DinnerOrderStatus;
  hasDrink: boolean;
  drinkColor?: string;
  updatedAt: number;
}

export interface StaffStateSnapshot {
  npcs: StaffNpcState[];
  dinnerOrders: DinnerOrderState[];
}

export type StaffAction =
  | 'request_drink'
  | 'request_snack'
  | 'eat_snack'
  | 'dinner_accept'
  | 'dinner_decline'
  | 'eat_dinner'
  | 'give_dancer_snack'
  | 'give_dancer_drink'
  | 'dancer_dance'
  | 'dancer_join'
  | 'dancer_kiss'
  | 'dancer_dismiss'
  | 'gf_dance'
  | 'gf_close_dance'
  | 'gf_kiss'
  | 'gf_dismiss';

export interface StaffControlPayload {
  action: StaffAction;
  npcId?: string;
  eventId?: string;
}

export interface StaffActionResult {
  action: StaffAction;
  snackKind?: string;
  snackLabel?: string;
  bottleColor?: string;
  dancerId?: string;
  dancerName?: string;
  message?: string;
}

// === ROOM SNAPSHOT ===

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  pausedReason: string | null;
  maxPlayers: number;
  tick: number;
  serverTime: number;
  players: PlayerSnapshot[];
  dj: DjState;
  tv: TvState;
  ambiance: AmbianceState;
  balloons: BalloonStateSnapshot;
  cake: CakeStateSnapshot;
  gifts: GiftSummary[];
  projectiles: CakeBallSnapshot[];
  floorSplats?: CakeFloorSplat[];
  drinkSpills?: DrinkSpill[];
  bottle?: BottleState;
  staff?: StaffStateSnapshot;
  finaleTriggeredAt: number | null;
}

export type GameEvent =
  | {
      type: 'player:joined';
      roomCode: string;
      player: PlayerSnapshot;
      timestamp: number;
    }
  | {
      type: 'player:left';
      roomCode: string;
      playerId: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'player:disconnected';
      roomCode: string;
      playerId: string;
      playerName: string;
      role: PlayerRole;
      gracePeriodMs: number;
      timestamp: number;
    }
  | {
      type: 'player:reconnected';
      roomCode: string;
      player: PlayerSnapshot;
      timestamp: number;
    }
  | {
      type: 'room:paused';
      roomCode: string;
      reason: string;
      timestamp: number;
    }
  | {
      type: 'room:resumed';
      roomCode: string;
      timestamp: number;
    }
  | {
      type: 'dj:updated';
      roomCode: string;
      trackIndex: number;
      isPlaying: boolean;
      timestamp: number;
    }
  | {
      type: 'lighting:updated';
      roomCode: string;
      lightingMode: LightingMode;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'tv:updated';
      roomCode: string;
      isOn: boolean;
      currentImageId: string | null;
      timestamp: number;
    }
  | {
      type: 'ambiance:updated';
      roomCode: string;
      action: AmbianceAction;
      windowIndex?: number;
      candleTarget?: CandleTargetId;
      value: boolean;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'balloon:popped';
      roomCode: string;
      playerName: string;
      containedKey: boolean;
      timestamp: number;
    }
  | {
      type: 'cake:unlocked';
      roomCode: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'cake:cut';
      roomCode: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'cake:slice_picked';
      roomCode: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'cake:fed';
      roomCode: string;
      fromName: string;
      toName: string;
      timestamp: number;
    }
  | {
      type: 'cake:smeared';
      roomCode: string;
      fromName: string;
      toName: string;
      timestamp: number;
    }
  | {
      type: 'cake:hit';
      roomCode: string;
      fromName: string;
      toName: string;
      timestamp: number;
    }
  | {
      type: 'gift:received';
      roomCode: string;
      senderName: string;
      timestamp: number;
    }
  | {
      type: 'gift:opened';
      roomCode: string;
      senderName: string;
      timestamp: number;
    }
  | {
      type: 'party:finale';
      roomCode: string;
      reason: string;
      timestamp: number;
    }
  | {
      type: 'fridge:chill';
      roomCode: string;
      active: boolean;
      timestamp: number;
    }
  | {
      type: 'bottle:landed';
      roomCode: string;
      taggedPlayerId: string | null;
      taggedPlayerName: string | null;
      tagLabel: string;
      spunByName: string;
      timestamp: number;
    }
  | {
      type: 'minibar:updated';
      roomCode: string;
      action: MinibarAction;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'player:slipped';
      roomCode: string;
      playerId: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'toilet:flushed';
      roomCode: string;
      playerId: string;
      playerName: string;
      tagLabel: string;
      timestamp: number;
    }
  | {
      type: 'staff:updated';
      roomCode: string;
      action: StaffAction;
      playerId: string;
      playerName: string;
      detail?: string;
      timestamp: number;
    };

export type RoomErrorCode =
  | 'INVALID_NAME'
  | 'INVALID_ROOM_CODE'
  | 'INVALID_PAYLOAD'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ROLE_TAKEN'
  | 'SESSION_EXPIRED'
  | 'ALREADY_IN_ROOM'
  | 'RATE_LIMITED'
  | 'COOLDOWN'
  | 'OUT_OF_RANGE'
  | 'UNAUTHORIZED_ROLE'
  | 'MISSING_KEY'
  | 'MISSING_SLICE'
  | 'INVALID_STATE'
  | 'NOT_FOUND'
  | 'ALREADY_DONE'
  | 'ROOM_PAUSED'
  | 'INTERNAL_ERROR';

export interface CreateRoomPayload {
  playerName: string;
  role: PlayerRole;
}

export interface EnterRoomPayload {
  playerName: string;
  role: PlayerRole;
}

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
  role?: PlayerRole;
}

export interface ReconnectRoomPayload {
  roomCode: string;
  sessionToken: string;
}

export interface LobbyStatus {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  hasBirthdayBoy: boolean;
  friendCount: number;
  maxFriends: number;
  phase: RoomPhase;
}

export interface SessionJoinedData {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  role: PlayerRole;
  snapshot: RoomSnapshot;
}

export interface RoomErrorData {
  code: RoomErrorCode;
  message: string;
}

export type RoomActionResult<T = SessionJoinedData> =
  | { ok: true; data: T }
  | { ok: false; error: RoomErrorData };

export interface LeaveRoomResult {
  ok: true;
}

export interface ServerToClientEvents {
  'room:snapshot': (snapshot: RoomSnapshot) => void;
  'lobby:status': (status: LobbyStatus) => void;
  'game:event': (event: GameEvent) => void;
  'room:error': (error: RoomErrorData) => void;
  'server:pong': (payload: { clientSentAt: number; serverTime: number }) => void;
  'dj:state': (state: DjState) => void;
  'dj:rtc_signal': (payload: DjRtcSignalPayload & { fromPlayerId: string }) => void;
  'tv:state': (state: TvState) => void;
  'ambiance:state': (state: AmbianceState) => void;
  'balloon:popped': (event: BalloonPoppedEvent) => void;
  'cake:state': (state: CakeStateSnapshot) => void;
  'cake:unlocked': (event: CakeUnlockedEvent) => void;
  'cake:cut_result': (event: CakeCutEvent) => void;
  'cake:slice_picked': (event: CakeSlicePickedEvent) => void;
  'cake:fed': (event: CakeFedEvent) => void;
  'cake:smeared': (event: CakeSmearedEvent) => void;
  'cake:ball_hit': (event: CakeBallHitEvent) => void;
  'gift:received': (gift: GiftSummary) => void;
  'gift:opened': (event: GiftOpenedEvent) => void;
  'emote:broadcast': (event: EmoteBroadcastEvent) => void;
  'emote:cancelled': (event: { roomCode: string; playerId: string; timestamp: number }) => void;
  'cake:splat': (splat: CakeFloorSplat) => void;
  'seat:updated': (event: {
    roomCode: string;
    playerId: string;
    seatId: string | null;
    position: Vec2;
    facing: FacingDirection;
  }) => void;
  'bottle:state': (state: BottleState) => void;
  'bottle:landed': (event: BottleLandedEvent) => void;
  'drink:spilled': (event: DrinkSpilledEvent) => void;
  'player:slipped': (event: PlayerSlippedEvent) => void;
  'toilet:flushed': (event: ToiletFlushedEvent) => void;
  'staff:state': (state: StaffStateSnapshot) => void;
  'party:finale': (event: PartyFinaleEvent) => void;
}

export interface ClientToServerEvents {
  'room:enter': (
    payload: EnterRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:create': (
    payload: CreateRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:join': (
    payload: JoinRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:reconnect': (
    payload: ReconnectRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:leave': (callback?: (result: LeaveRoomResult) => void) => void;
  'player:input': (payload: PlayerInput) => void;
  'client:ping': (payload: { clientSentAt: number }) => void;
  'dj:control': (
    payload: DjControlPayload,
    callback?: (result: RoomActionResult<DjState>) => void,
  ) => void;
  'dj:rtc_signal': (payload: DjRtcSignalPayload) => void;
  'tv:control': (
    payload: TvControlPayload,
    callback?: (result: RoomActionResult<TvState>) => void,
  ) => void;
  'ambiance:control': (
    payload: AmbianceControlPayload,
    callback?: (result: RoomActionResult<AmbianceState>) => void,
  ) => void;
  'balloon:pop': (
    payload: BalloonPopPayload,
    callback?: (result: RoomActionResult<BalloonPoppedEvent>) => void,
  ) => void;
  'cake:unlock': (
    payload: CakeActionPayload,
    callback?: (result: RoomActionResult<CakeUnlockedEvent>) => void,
  ) => void;
  'cake:cut': (
    payload: CakeActionPayload,
    callback?: (result: RoomActionResult<CakeCutEvent>) => void,
  ) => void;
  'cake:pickup_slice': (
    payload: CakePickupSlicePayload,
    callback?: (result: RoomActionResult<CakeSlicePickedEvent>) => void,
  ) => void;
  'cake:feed': (
    payload: CakeFeedPayload,
    callback?: (result: RoomActionResult<CakeFedEvent>) => void,
  ) => void;
  'cake:smear': (
    payload: CakeSmearPayload,
    callback?: (result: RoomActionResult<CakeSmearedEvent>) => void,
  ) => void;
  'cake:throw': (
    payload: CakeThrowPayload,
    callback?: (result: RoomActionResult<CakeBallSnapshot>) => void,
  ) => void;
  'gift:send': (
    payload: GiftSendPayload,
    callback?: (result: RoomActionResult<GiftSummary>) => void,
  ) => void;
  'gift:open': (
    payload: GiftOpenPayload,
    callback?: (result: RoomActionResult<GiftOpenedEvent>) => void,
  ) => void;
  'emote:send': (
    payload: EmoteSendPayload,
    callback?: (result: RoomActionResult<EmoteBroadcastEvent>) => void,
  ) => void;
  'emote:cancel': (callback?: (result: RoomActionResult<{ cancelled: boolean }>) => void) => void;
  'seat:toggle': (
    payload: { seatId?: string },
    callback?: (
      result: RoomActionResult<{ seatId: string | null; position: Vec2; facing: FacingDirection }>,
    ) => void,
  ) => void;
  'bottle:spin': (
    payload: BottleSpinPayload,
    callback?: (result: RoomActionResult<BottleState>) => void,
  ) => void;
  'minibar:control': (
    payload: MinibarControlPayload,
    callback?: (result: RoomActionResult<MinibarActionResult>) => void,
  ) => void;
  'toilet:use': (
    payload: ToiletUsePayload,
    callback?: (result: RoomActionResult<ToiletFlushedEvent>) => void,
  ) => void;
  'staff:control': (
    payload: StaffControlPayload,
    callback?: (result: RoomActionResult<StaffActionResult>) => void,
  ) => void;
}
