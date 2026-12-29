import { z } from 'zod';
import {
  BALLOON_COUNT,
  CAKE_SLICE_COUNT,
  DJ_TRACKS,
  GIFT_MAX_PER_ROOM,
  GIFT_MESSAGE_MAX_LENGTH,
  MAX_PLAYERS_PER_ROOM,
  PARTY_EMOTES,
  PLAYER_MAX_DT_SECONDS,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NAME_MIN_LENGTH,
  PLAYER_NAME_REGEX,
  ROOM_CODE_LENGTH,
  ROOM_CODE_REGEX,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.ts';

export const playerRoleSchema = z.enum(['birthday_boy', 'friend']);
export const facingDirectionSchema = z.enum(['up', 'down', 'left', 'right']);
export const animationStateSchema = z.enum(['idle', 'walk']);
export const connectionStatusSchema = z.enum(['connected', 'reconnecting', 'disconnected']);
export const roomPhaseSchema = z.enum(['active', 'paused_birthday_boy_away']);

const idempotencyEventIdSchema = z
  .string()
  .trim()
  .min(4)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/)
  .optional();

export const playerNameSchema = z
  .string()
  .trim()
  .min(PLAYER_NAME_MIN_LENGTH, 'Please enter a player name.')
  .max(
    PLAYER_NAME_MAX_LENGTH,
    `Player name must be ${PLAYER_NAME_MAX_LENGTH} characters or fewer.`,
  )
  .regex(
    PLAYER_NAME_REGEX,
    'Use letters, numbers, spaces, hyphens, or underscores only.',
  );

export const roomCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine(
    (value) => value.length === ROOM_CODE_LENGTH && ROOM_CODE_REGEX.test(value),
    `Room code must be ${ROOM_CODE_LENGTH} valid letters or numbers.`,
  );

export const sessionTokenSchema = z
  .string()
  .trim()
  .min(24, 'Invalid session token.')
  .max(128, 'Invalid session token.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid session token.');

export const createRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema,
});

export const enterRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema,
});

export const lobbyStatusSchema = z.object({
  roomCode: roomCodeSchema,
  playerCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  hasBirthdayBoy: z.boolean(),
  friendCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxFriends: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  phase: roomPhaseSchema,
});

export const joinRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  playerName: playerNameSchema,
  role: playerRoleSchema.optional(),
});

export const reconnectRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  sessionToken: sessionTokenSchema,
});

export const playerInputSchema = z.object({
  seq: z.number().int().min(1).max(2_000_000_000),
  moveX: z.number().finite().min(-1).max(1),
  moveY: z.number().finite().min(-1).max(1),
  dt: z.number().finite().min(0).max(PLAYER_MAX_DT_SECONDS),
  timestamp: z.number().finite().min(0),
});

export const vec2Schema = z.object({
  x: z.number().finite().min(-WORLD_WIDTH).max(WORLD_WIDTH * 2),
  y: z.number().finite().min(-WORLD_HEIGHT).max(WORLD_HEIGHT * 2),
});

export const inventoryItemSchema = z.object({
  id: z.string().min(1).max(64),
  itemType: z.string().min(1).max(48),
  category: z.enum(['key', 'food', 'gift', 'prop', 'misc']),
  label: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const playerInventorySchema = z.object({
  maxSlots: z.number().int().min(1).max(64),
  items: z.array(inventoryItemSchema).max(64),
});

export const statusEffectSchema = z.object({
  id: z.string().min(1).max(64),
  effectType: z.string().min(1).max(48),
  startedAt: z.number().finite(),
  durationMs: z.number().finite().nullable(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const playerSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  name: playerNameSchema,
  role: playerRoleSchema,
  position: vec2Schema,
  velocity: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  facing: facingDirectionSchema,
  animationState: animationStateSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  inventory: playerInventorySchema,
  statusEffects: z.array(statusEffectSchema).max(32),
  connectionStatus: connectionStatusSchema,
  lastProcessedInputSeq: z.number().int().min(0),
  seatId: z.string().max(64).nullable().optional(),
  isSitting: z.boolean().optional(),
});

// === v0.2 / v0.3 / v1.0 ACTION SCHEMAS ===

const mediaIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(96)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid media ID.');

export const lightingModeSchema = z.enum(['normal', 'party', 'natural']);

export const djCustomTrackMetaSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(80),
  hostPlayerId: z.string().min(1).max(64),
  hostPlayerName: z.string().min(1).max(64),
  durationMs: z.number().finite().min(0).max(4 * 60 * 60 * 1000),
});

export const djControlPayloadSchema = z.object({
  action: z.enum([
    'play',
    'pause',
    'next',
    'prev',
    'select',
    'set_lighting',
    'set_custom_track',
    'clear_custom_track',
  ]),
  trackId: mediaIdSchema.optional(),
  lightingMode: lightingModeSchema.optional(),
  customTrackTitle: z.string().trim().min(1).max(80).optional(),
  customTrackDurationMs: z.number().finite().min(0).max(4 * 60 * 60 * 1000).optional(),
  eventId: idempotencyEventIdSchema,
});

export const djStateSchema = z.object({
  trackIndex: z.number().int().min(0).max(Math.max(0, DJ_TRACKS.length - 1)),
  trackId: z.string().max(96).nullable(),
  isPlaying: z.boolean(),
  lightingMode: lightingModeSchema.default('normal'),
  customTrack: djCustomTrackMetaSchema.nullable().optional(),
  startedAtServerTime: z.number().finite().nullable(),
  pausedPositionMs: z.number().finite().min(0),
  revision: z.number().int().min(0),
  updatedBy: z.string().max(64).nullable(),
});

export const djRtcSignalPayloadSchema = z.object({
  targetPlayerId: z.string().min(1).max(64),
  trackId: z.string().min(1).max(64),
  kind: z.enum(['request', 'offer', 'answer', 'ice']),
  sdp: z.string().max(32_000).optional(),
  candidate: z
    .object({
      candidate: z.string().max(4096),
      sdpMid: z.string().max(64).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(16).nullable().optional(),
    })
    .optional(),
});

export const tvControlPayloadSchema = z.object({
  action: z.enum(['power_on', 'power_off', 'toggle_power', 'next', 'prev', 'random', 'select']),
  imageId: mediaIdSchema.optional(),
  eventId: idempotencyEventIdSchema,
});

export const tvStateSchema = z.object({
  isOn: z.boolean(),
  currentImageId: z.string().max(96).nullable(),
  currentIndex: z.number().int().min(-1),
  revision: z.number().int().min(0),
  updatedBy: z.string().max(64).nullable(),
  updatedAt: z.number().finite(),
});

export const candleTargetIdSchema = z.enum(['mantle', 'banquet', 'cake']);

export const ambianceActionSchema = z.enum([
  'toggle_window',
  'set_all_windows',
  'toggle_fireplace',
  'toggle_candles',
  'toggle_fridge',
  'take_fridge_cake',
  'place_fresh_cake',
]);

export const ambianceControlPayloadSchema = z.object({
  action: ambianceActionSchema,
  windowIndex: z.number().int().min(0).max(15).optional(),
  closed: z.boolean().optional(),
  candleTarget: candleTargetIdSchema.optional(),
  lit: z.boolean().optional(),
  eventId: idempotencyEventIdSchema,
});

export const ambianceStateSchema = z.object({
  windowsClosed: z.array(z.boolean()).min(1).max(16),
  fireplaceLit: z.boolean(),
  mantleCandlesLit: z.boolean(),
  banquetCandlesLit: z.boolean(),
  cakeCandlesLit: z.boolean(),
  fridgeIsOpen: z.boolean().optional(),
  fridgeOpenedAt: z.number().finite().nullable().optional(),
  fridgeChillActive: z.boolean().optional(),
  chillIntensity: z.number().finite().min(0).max(1).optional(),
  revision: z.number().int().min(0),
  updatedBy: z.string().max(64).nullable(),
});

export const balloonPopPayloadSchema = z.object({
  balloonId: z.string().trim().min(1).max(64),
  eventId: idempotencyEventIdSchema,
});

export const balloonPublicSchema = z.object({
  id: z.string().min(1).max(64),
  index: z.number().int().min(0).max(BALLOON_COUNT - 1),
  position: vec2Schema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  popped: z.boolean(),
  poppedByPlayerId: z.string().max(64).nullable(),
  poppedAt: z.number().finite().nullable(),
});

export const balloonStateSnapshotSchema = z.object({
  items: z.array(balloonPublicSchema).length(BALLOON_COUNT),
  keyDiscovered: z.boolean(),
  keyPendingForBirthdayBoy: z.boolean(),
  keyHolderId: z.string().max(64).nullable(),
});

export const cakeActionPayloadSchema = z.object({
  eventId: idempotencyEventIdSchema,
});

export const cakePickupSlicePayloadSchema = z.object({
  sliceId: z.string().trim().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema,
});

export const cakeFeedPayloadSchema = z.object({
  targetPlayerId: z.string().trim().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema,
});

export const cakeSmearPayloadSchema = z.object({
  eventId: idempotencyEventIdSchema,
});

export const cakeThrowPayloadSchema = z.object({
  aimX: z.number().finite().min(-1).max(1).optional(),
  aimY: z.number().finite().min(-1).max(1).optional(),
  eventId: idempotencyEventIdSchema,
});

export const cakeSliceSchema = z.object({
  id: z.string().min(1).max(64),
  index: z.number().int().min(0).max(CAKE_SLICE_COUNT - 1),
  status: z.enum(['available', 'held', 'consumed']),
  holderId: z.string().max(64).nullable(),
  consumedById: z.string().max(64).nullable(),
  interactionKind: z.enum(['feed', 'smear']).nullable(),
});

export const cakeStateSnapshotSchema = z.object({
  lockState: z.enum(['locked', 'unlocked']),
  isCut: z.boolean(),
  unlockedAt: z.number().finite().nullable(),
  cutAt: z.number().finite().nullable(),
  slices: z.array(cakeSliceSchema).max(CAKE_SLICE_COUNT),
});

export const giftMessageSchema = z
  .string()
  .transform((value) =>
    // Strip ASCII control characters except newline/tab so plain text stays clean.
    value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim(),
  )
  .refine((value) => value.length >= 1, 'Please write a birthday message.')
  .refine(
    (value) => value.length <= GIFT_MESSAGE_MAX_LENGTH,
    `Message must be ${GIFT_MESSAGE_MAX_LENGTH} characters or fewer.`,
  );

export const giftSendPayloadSchema = z.object({
  message: giftMessageSchema,
  eventId: idempotencyEventIdSchema,
});

export const giftOpenPayloadSchema = z.object({
  giftId: z.string().trim().min(1).max(64),
  eventId: idempotencyEventIdSchema,
});

export const giftSummarySchema = z.object({
  id: z.string().min(1).max(64),
  senderId: z.string().min(1).max(64),
  senderName: playerNameSchema,
  createdAt: z.number().finite(),
  opened: z.boolean(),
  openedAt: z.number().finite().nullable(),
  message: z.string().max(GIFT_MESSAGE_MAX_LENGTH).optional(),
});

export const cakeProjectileKindSchema = z.enum(['cake_ball', 'cake_slice', 'whole_cake']);

export const cakeFloorSplatSchema = z.object({
  id: z.string().min(1).max(64),
  position: vec2Schema,
  kind: cakeProjectileKindSchema,
  createdAt: z.number().finite(),
  expiresAt: z.number().finite(),
  rotation: z.number().finite(),
});

export const cakeBallSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  ownerId: z.string().min(1).max(64),
  position: vec2Schema,
  velocity: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  radius: z.number().finite().positive(),
  kind: cakeProjectileKindSchema.optional(),
  ageMs: z.number().finite().min(0).optional(),
  lifetimeMs: z.number().finite().positive().optional(),
});

export const seatTogglePayloadSchema = z.object({
  seatId: z.string().trim().min(1).max(64).optional(),
});

export const emoteSendPayloadSchema = z.object({
  emote: z.enum(PARTY_EMOTES),
  groupId: z.string().min(1).max(40).optional(),
  targetPlayerId: z.string().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema,
});

export const bottleStateSchema = z.object({
  angleRad: z.number().finite(),
  startAngleRad: z.number().finite(),
  targetAngleRad: z.number().finite(),
  isSpinning: z.boolean(),
  spinStartedAt: z.number().finite().nullable(),
  spinDurationMs: z.number().finite().positive(),
  spunByPlayerId: z.string().max(64).nullable(),
  spunByName: z.string().max(64).nullable(),
  selectedSeatId: z.string().max(64).nullable(),
  taggedPlayerId: z.string().max(64).nullable(),
  taggedPlayerName: z.string().max(64).nullable(),
  tagLabel: z.string().max(32),
  taggedUntil: z.number().finite().nullable(),
  revision: z.number().int().min(0),
});

export const bottleSpinPayloadSchema = z.object({
  eventId: idempotencyEventIdSchema,
});

export const drinkSpillSchema = z.object({
  id: z.string().min(1).max(64),
  position: vec2Schema,
  radius: z.number().finite().positive().max(80),
  color: z.string().min(4).max(32),
  createdById: z.string().min(1).max(64),
  createdByName: z.string().min(1).max(64),
  createdAt: z.number().finite(),
  expiresAt: z.number().finite(),
  seed: z.number().finite(),
});

export const minibarActionSchema = z.enum(['take_drink', 'take_smoke', 'spill_drink']);

export const minibarControlPayloadSchema = z.object({
  action: minibarActionSchema,
  eventId: idempotencyEventIdSchema,
});

export const toiletUsePayloadSchema = z.object({
  eventId: idempotencyEventIdSchema,
});

export const staffRoleSchema = z.enum([
  'dj',
  'drinks_waitress',
  'snacks_waitress',
  'dining_waitress',
  'dancer',
  'girlfriend',
]);
export const staffCarryKindSchema = z.enum(['none', 'drinks_tray', 'snacks_tray', 'dinner_tray']);
export const dinnerOrderStatusSchema = z.enum(['asking', 'fetching', 'served', 'eating', 'finished']);
export const staffActionSchema = z.enum([
  'request_drink',
  'request_snack',
  'eat_snack',
  'dinner_accept',
  'dinner_decline',
  'eat_dinner',
  'give_dancer_snack',
  'give_dancer_drink',
  'dancer_dance',
  'dancer_join',
  'dancer_kiss',
  'dancer_dismiss',
  'gf_dance',
  'gf_close_dance',
  'gf_kiss',
  'gf_dismiss',
]);

export const staffControlPayloadSchema = z.object({
  action: staffActionSchema,
  npcId: z.string().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema,
});

export const staffNpcStateSchema = z.object({
  id: z.string().min(1).max(64),
  role: staffRoleSchema,
  name: z.string().min(1).max(40),
  position: vec2Schema,
  facing: facingDirectionSchema,
  animationState: animationStateSchema,
  carryingKind: staffCarryKindSchema,
  carryingColor: z.string().max(32).optional(),
  speechText: z.string().max(120).nullable().optional(),
  speechExpiresAt: z.number().finite().nullable().optional(),
  targetSeatId: z.string().max(64).nullable().optional(),
  targetPlayerId: z.string().max(64).nullable().optional(),
  kissingPlayerId: z.string().max(64).nullable().optional(),
  kissingUntil: z.number().finite().nullable().optional(),
  coupleDancing: z.boolean().optional(),
  clappingUntil: z.number().finite().nullable().optional(),
});

export const dinnerOrderStateSchema = z.object({
  playerId: z.string().min(1).max(64),
  seatId: z.string().min(1).max(64),
  status: dinnerOrderStatusSchema,
  hasDrink: z.boolean(),
  drinkColor: z.string().max(32).optional(),
  updatedAt: z.number().finite(),
});

export const staffStateSnapshotSchema = z.object({
  npcs: z.array(staffNpcStateSchema).max(16),
  dinnerOrders: z.array(dinnerOrderStateSchema).max(16),
});

export const roomSnapshotSchema = z.object({
  code: roomCodeSchema,
  phase: roomPhaseSchema,
  pausedReason: z.string().max(160).nullable(),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  tick: z.number().int().min(0),
  serverTime: z.number().finite(),
  players: z.array(playerSnapshotSchema).max(MAX_PLAYERS_PER_ROOM),
  dj: djStateSchema,
  tv: tvStateSchema,
  ambiance: ambianceStateSchema.optional(),
  balloons: balloonStateSnapshotSchema,
  cake: cakeStateSnapshotSchema,
  gifts: z.array(giftSummarySchema).max(GIFT_MAX_PER_ROOM),
  projectiles: z.array(cakeBallSnapshotSchema).max(32),
  floorSplats: z.array(cakeFloorSplatSchema).max(32).optional(),
  drinkSpills: z.array(drinkSpillSchema).max(32).optional(),
  bottle: bottleStateSchema.optional(),
  staff: staffStateSnapshotSchema.optional(),
  finaleTriggeredAt: z.number().finite().nullable(),
});

export const gameEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('player:joined'),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:left'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:disconnected'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    role: playerRoleSchema,
    gracePeriodMs: z.number().int().min(0),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:reconnected'),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('room:paused'),
    roomCode: roomCodeSchema,
    reason: z.string().min(1).max(160),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('room:resumed'),
    roomCode: roomCodeSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('dj:updated'),
    roomCode: roomCodeSchema,
    trackIndex: z.number().int().min(0).max(Math.max(0, DJ_TRACKS.length - 1)),
    isPlaying: z.boolean(),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('lighting:updated'),
    roomCode: roomCodeSchema,
    lightingMode: lightingModeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('tv:updated'),
    roomCode: roomCodeSchema,
    isOn: z.boolean(),
    currentImageId: z.string().max(96).nullable(),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('ambiance:updated'),
    roomCode: roomCodeSchema,
    action: ambianceActionSchema,
    windowIndex: z.number().int().min(0).max(15).optional(),
    candleTarget: candleTargetIdSchema.optional(),
    value: z.boolean(),
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('balloon:popped'),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    containedKey: z.boolean(),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:unlocked'),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:cut'),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:slice_picked'),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:fed'),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:smeared'),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('cake:hit'),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('gift:received'),
    roomCode: roomCodeSchema,
    senderName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('gift:opened'),
    roomCode: roomCodeSchema,
    senderName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('party:finale'),
    roomCode: roomCodeSchema,
    reason: z.string().min(1).max(160),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('fridge:chill'),
    roomCode: roomCodeSchema,
    active: z.boolean(),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('bottle:landed'),
    roomCode: roomCodeSchema,
    taggedPlayerId: z.string().max(64).nullable(),
    taggedPlayerName: z.string().max(64).nullable(),
    tagLabel: z.string().max(32),
    spunByName: z.string().max(64),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('minibar:updated'),
    roomCode: roomCodeSchema,
    action: minibarActionSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:slipped'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('toilet:flushed'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    tagLabel: z.string().min(1).max(32),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('staff:updated'),
    roomCode: roomCodeSchema,
    action: staffActionSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    detail: z.string().max(120).optional(),
    timestamp: z.number().finite(),
  }),
]);
