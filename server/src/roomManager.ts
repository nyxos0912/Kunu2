import crypto from 'node:crypto';
import {
  BIRTHDAY_BOY_COLOR,
  BOTTLE_TAG_DURATION_MS,
  BOTTLE_TAG_LABEL,
  CAKE_KNOCKBACK_DAMPING,
  COOLDOWN_BALLOON_POP_MS,
  COOLDOWN_BOTTLE_SPIN_MS,
  COOLDOWN_CAKE_ACTION_MS,
  COOLDOWN_DJ_MS,
  COOLDOWN_EMOTE_MS,
  COOLDOWN_SLAP_MS,
  COOLDOWN_GIFT_MS,
  COOLDOWN_THROW_MS,
  COOLDOWN_AMBIANCE_MS,
  COOLDOWN_FRIDGE_MS,
  COOLDOWN_MINIBAR_MS,
  COOLDOWN_SPILL_MS,
  COOLDOWN_STAFF_ACTION_MS,
  COOLDOWN_TOILET_MS,
  COOLDOWN_TV_MS,
  DRINK_BOTTLE_COLORS,
  DRINK_SPILL_ANIM_MS,
  DRINK_SPILL_DURATION_MS,
  DRINK_SPILL_MAX_ACTIVE,
  DRINK_SPILL_RADIUS,
  EATING_DINNER_DURATION_MS,
  EATING_SNACK_DURATION_MS,
  EFFECT_BOTTLE_TAGGED,
  EFFECT_EATING_DINNER,
  EFFECT_EATING_SNACK,
  EFFECT_SLIDING,
  EFFECT_SLIP_FALL,
  EFFECT_SMOKING,
  EFFECT_SPILLING,
  EFFECT_TOILET_TAGGED,
  EMOTE_META,
  FRIEND_COLORS,
  INPUT_BUFFER_MAX_PER_TICK,
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_COUPLE_DANCE,
  INTERACTION_RANGE_GROUP_DANCE,
  INTERACTION_RANGE_PLAYER,
  INTERACTION_RANGE_SLAP,
  INTERACTION_RANGE_WAITRESS,
  ITEM_TYPE_DRINK_BOTTLE,
  ITEM_TYPE_FRESH_CAKE,
  ITEM_TYPE_SNACK,
  MAIN_ROOM_CODE,
  MAX_FRIENDS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  PARTY_ROOM_WORLD,
  PLAYER_COLLIDER_RADIUS,
  PLAYER_INVENTORY_MAX_SLOTS,
  PLAYER_MOVE_SPEED,
  RECONNECT_GRACE_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SIMULATION_TICK_RATE,
  SLIP_CHECK_CHANCE_PER_SEC,
  SLIP_FALL_DURATION_MS,
  SLIP_IMMUNITY_MS,
  SLIP_SLIDE_DRY_DAMPING,
  SLIP_SLIDE_SPEED,
  SLIP_SLIDE_WET_DAMPING,
  SMOKE_EFFECT_DURATION_MS,
  SNACK_CATALOG,
  TOILET_TAG_DURATION_MS,
  TOILET_TAG_LABEL,
  distanceBetween,
  findNearestSeat,
  findSeatById,
  getDrinkBottleColor,
  getHeldSliceId,
  hasDrinkBottle,
  hasFreshCake,
  hasSnack,
  isCakeTableOccupied,
  isNearBottleTable,
  isNearFridge,
  isNearMiniBar,
  isNearToilet,
  isNearWaitressCorner,
  isNearZone,
  isPointInDrinkSpill,
  isWithinRange,
  resolveFurnitureCollisions,
  resolvePlayerCollisions,
  resolveWorldBounds,
  stepPlayerMovement,
  type AmbianceAction,
  type AmbianceState,
  type BalloonPoppedEvent,
  type BottleLandedEvent,
  type BottleState,
  type CakeBallHitEvent,
  type CakeBallSnapshot,
  type CakeCutEvent,
  type CakeFedEvent,
  type CakeFloorSplat,
  type CakeProjectileKind,
  type CakeSlicePickedEvent,
  type CakeSmearedEvent,
  type CakeUnlockedEvent,
  type CandleTargetId,
  type DjAction,
  type DjState,
  type DrinkSpill,
  type DrinkSpilledEvent,
  type EmoteBroadcastEvent,
  type FacingDirection,
  type GameEvent,
  type GiftOpenedEvent,
  type GiftSummary,
  type LightingMode,
  type LobbyStatus,
  type MinibarAction,
  type MinibarActionResult,
  type PartyEmote,
  type PartyFinaleEvent,
  type Player,
  type PlayerInput,
  type PlayerRole,
  type PlayerSlippedEvent,
  type PlayerSnapshot,
  type Room,
  type RoomActionResult,
  type RoomSnapshot,
  type SessionJoinedData,
  type StaffAction,
  type StaffActionResult,
  type StaffStateSnapshot,
  type ToiletFlushedEvent,
  type TvAction,
  type TvState,
  type Vec2,
} from '@shared/index.ts';
import {
  AmbianceSystem,
  BalloonSystem,
  BottleSystem,
  CakeSystem,
  DjSystem,
  GiftSystem,
  InteractionSystem,
  ProjectileSystem,
  StaffSystem,
  TvSystem,
} from './systems/index.ts';

interface PendingInputState {
  queue: PlayerInput[];
  lastAcceptedSeq: number;
  lastTimestamp: number;
}

interface PlayerSessionRecord {
  roomCode: string;
  playerId: string;
  tokenHash: Buffer;
}

interface ActiveDanceGroup {
  id: string;
  emote: PartyEmote;
  initiatorId: string;
  participantIds: string[];
  startedAt: number;
  expiresAt: number;
  maxParticipants: number;
}

interface ManagedRoom extends Room {
  dirty: boolean;
  inputQueues: Map<string, PendingInputState>;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  activeDanceGroups: Map<string, ActiveDanceGroup>;
  interaction: InteractionSystem;
  dj: DjSystem;
  tv: TvSystem;
  ambiance: AmbianceSystem;
  balloons: BalloonSystem;
  cake: CakeSystem;
  projectiles: ProjectileSystem;
  gifts: GiftSystem;
  bottle: BottleSystem;
  staff: StaffSystem;
  drinkSpills: DrinkSpill[];
  finaleTriggeredAt: number | null;
}

export interface RoomManagerOptions {
  reconnectGraceMs?: number;
  onEvent?: (roomCode: string, event: GameEvent) => void;
  onSnapshotImmediate?: (roomCode: string, snapshot: RoomSnapshot) => void;
  onLobbyChange?: (status: LobbyStatus) => void;
  onDjState?: (roomCode: string, state: DjState) => void;
  onTvState?: (roomCode: string, state: TvState) => void;
  onAmbianceState?: (roomCode: string, state: AmbianceState) => void;
  onBalloonPopped?: (roomCode: string, event: BalloonPoppedEvent) => void;
  onCakeUnlocked?: (roomCode: string, event: CakeUnlockedEvent) => void;
  onCakeCut?: (roomCode: string, event: CakeCutEvent) => void;
  onCakeSlicePicked?: (roomCode: string, event: CakeSlicePickedEvent) => void;
  onCakeFed?: (roomCode: string, event: CakeFedEvent) => void;
  onCakeSmeared?: (roomCode: string, event: CakeSmearedEvent) => void;
  onCakeBallHit?: (roomCode: string, event: CakeBallHitEvent) => void;
  onCakeSplat?: (roomCode: string, splat: CakeFloorSplat) => void;
  onSeatUpdated?: (
    roomCode: string,
    event: {
      roomCode: string;
      playerId: string;
      seatId: string | null;
      position: Vec2;
      facing: FacingDirection;
    },
  ) => void;
  onGiftReceived?: (roomCode: string, gift: GiftSummary) => void;
  onGiftOpened?: (roomCode: string, event: GiftOpenedEvent) => void;
  onEmote?: (roomCode: string, event: EmoteBroadcastEvent) => void;
  onEmoteCancelled?: (roomCode: string, event: { roomCode: string; playerId: string; timestamp: number }) => void;
  onBottleState?: (roomCode: string, state: BottleState) => void;
  onBottleLanded?: (roomCode: string, event: BottleLandedEvent) => void;
  onDrinkSpilled?: (roomCode: string, event: DrinkSpilledEvent) => void;
  onPlayerSlipped?: (roomCode: string, event: PlayerSlippedEvent) => void;
  onToiletFlushed?: (roomCode: string, event: ToiletFlushedEvent) => void;
  onStaffState?: (roomCode: string, state: StaffStateSnapshot) => void;
  onFinale?: (roomCode: string, event: PartyFinaleEvent) => void;
  forcedKeyBalloonIndex?: number;
  now?: () => number;
}

function hashToken(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function toPlayerSnapshot(player: Player): PlayerSnapshot {
  return {
    id: player.id,
    name: player.name,
    role: player.role,
    position: { x: Math.round(player.position.x * 100) / 100, y: Math.round(player.position.y * 100) / 100 },
    velocity: { x: Math.round(player.velocity.x * 100) / 100, y: Math.round(player.velocity.y * 100) / 100 },
    facing: player.facing,
    animationState: player.animationState,
    color: player.color,
    inventory: {
      maxSlots: player.inventory.maxSlots,
      items: player.inventory.items.map((item) => ({
        ...item,
        metadata: item.metadata ? { ...item.metadata } : undefined,
      })),
    },
    statusEffects: player.statusEffects.map((effect) => ({
      ...effect,
      metadata: effect.metadata ? { ...effect.metadata } : undefined,
    })),
    connectionStatus: player.connectionStatus,
    lastProcessedInputSeq: player.lastProcessedInputSeq,
    seatId: player.seatId ?? null,
    isSitting: Boolean(player.seatId),
  };
}

export function toRoomSnapshot(room: ManagedRoom, serverTime: number): RoomSnapshot {
  return {
    code: room.code,
    phase: room.phase,
    pausedReason: room.pausedReason,
    maxPlayers: room.maxPlayers,
    tick: room.tick,
    serverTime,
    players: Array.from(room.players.values()).map(toPlayerSnapshot),
    dj: room.dj.getState(),
    tv: room.tv.getState(),
    ambiance: room.ambiance.getState(),
    balloons: room.balloons.getSnapshot(),
    cake: room.cake.getSnapshot(),
    gifts: room.gifts.getPublicSummaries(),
    projectiles: room.projectiles.getSnapshots(serverTime),
    floorSplats: room.projectiles.getFloorSplats(serverTime),
    drinkSpills: room.drinkSpills.filter((s) => s.expiresAt > serverTime),
    bottle: room.bottle.getState(),
    staff: room.staff.getSnapshot(serverTime),
    finaleTriggeredAt: room.finaleTriggeredAt,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly socketToPlayer = new Map<string, { roomCode: string; playerId: string }>();
  private readonly playerToSocket = new Map<string, string>();
  private readonly sessionsByTokenHash = new Map<string, PlayerSessionRecord>();
  private readonly playerTokenHashKey = new Map<string, string>();
  private readonly reconnectGraceMs: number;
  private readonly options: RoomManagerOptions;
  private readonly now: () => number;

  constructor(options: RoomManagerOptions = {}) {
    this.options = options;
    this.reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  private emitLobbyIfMain(roomCode: string): void {
    if (roomCode === MAIN_ROOM_CODE) {
      this.options.onLobbyChange?.(this.getLobbyStatus(MAIN_ROOM_CODE));
    }
  }

  private generateUniqueRoomCode(): string {
    const alphabetLen = ROOM_CODE_ALPHABET.length;
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % alphabetLen];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique room code.');
  }

  private pickSpawnPosition(room: ManagedRoom, role: PlayerRole): Vec2 {
    const spawns = PARTY_ROOM_WORLD.spawnPoints;
    const occupied = Array.from(room.players.values()).map((p) => p.position);
    if (role === 'birthday_boy' && occupied.length === 0) {
      return { ...spawns[0] };
    }

    let bestSpawn = spawns[0];
    let bestMinDist = -1;
    for (let i = 0; i < spawns.length; i++) {
      const candidate = spawns[i];
      if (occupied.length === 0) {
        return { ...candidate };
      }
      let minDist = Infinity;
      for (let j = 0; j < occupied.length; j++) {
        const d = Math.hypot(candidate.x - occupied[j].x, candidate.y - occupied[j].y);
        if (d < minDist) {
          minDist = d;
        }
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestSpawn = candidate;
      }
    }
    return { ...bestSpawn };
  }

  private pickPlayerColor(room: ManagedRoom, role: PlayerRole): string {
    if (role === 'birthday_boy') {
      return BIRTHDAY_BOY_COLOR;
    }
    const used = new Set(Array.from(room.players.values()).map((p) => p.color));
    for (const color of FRIEND_COLORS) {
      if (!used.has(color)) {
        return color;
      }
    }
    return FRIEND_COLORS[room.players.size % FRIEND_COLORS.length];
  }

  private countRole(room: ManagedRoom, role: PlayerRole): number {
    let count = 0;
    for (const player of room.players.values()) {
      if (player.role === role) {
        count++;
      }
    }
    return count;
  }

  private findBirthdayBoy(room: ManagedRoom): Player | undefined {
    for (const player of room.players.values()) {
      if (player.role === 'birthday_boy') {
        return player;
      }
    }
    return undefined;
  }

  private registerSession(roomCode: string, playerId: string): string {
    const token = generateSessionToken();
    const tokenHash = hashToken(token);
    const key = tokenHash.toString('hex');
    this.sessionsByTokenHash.set(key, { roomCode, playerId, tokenHash });
    this.playerTokenHashKey.set(playerId, key);
    return token;
  }

  private revokePlayerSession(playerId: string): void {
    const key = this.playerTokenHashKey.get(playerId);
    if (key) {
      this.sessionsByTokenHash.delete(key);
      this.playerTokenHashKey.delete(playerId);
    }
  }

  private createPlayerEntity(room: ManagedRoom, name: string, role: PlayerRole): Player {
    const now = this.now();
    return {
      id: crypto.randomUUID(),
      name,
      role,
      position: this.pickSpawnPosition(room, role),
      velocity: { x: 0, y: 0 },
      facing: 'up',
      animationState: 'idle',
      color: this.pickPlayerColor(room, role),
      inventory: {
        maxSlots: PLAYER_INVENTORY_MAX_SLOTS,
        items: [],
      },
      statusEffects: [],
      connectionStatus: 'connected',
      lastProcessedInputSeq: 0,
      joinedAt: now,
      disconnectedAt: null,
      knockbackVelocity: { x: 0, y: 0 },
      stunnedUntil: 0,
      seatId: null,
      isSitting: false,
    };
  }

  private resolveActiveActor(
    socketId: string,
    options?: { allowWhenPaused?: boolean },
  ):
    | { ok: true; room: ManagedRoom; player: Player }
    | { ok: false; error: { code: 'ROOM_NOT_FOUND' | 'ROOM_PAUSED' | 'SESSION_EXPIRED'; message: string } } {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'You are not in a room.' } };
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Room no longer exists.' } };
    }
    const player = room.players.get(binding.playerId);
    if (!player || player.connectionStatus !== 'connected') {
      return { ok: false, error: { code: 'SESSION_EXPIRED', message: 'Reconnect to perform actions.' } };
    }
    if (!options?.allowWhenPaused && room.phase !== 'active') {
      return {
        ok: false,
        error: { code: 'ROOM_PAUSED', message: 'Room is paused while Birthday Boy reconnects.' },
      };
    }
    return { ok: true, room, player };
  }

  private maybeTriggerFinale(room: ManagedRoom, now: number, reason: string): void {
    if (room.finaleTriggeredAt !== null) {
      return;
    }
    const cakeSnap = room.cake.getSnapshot();
    const shouldFire =
      cakeSnap.isCut && (room.gifts.hasOpenedGift() || room.cake.allSlicesClaimedOrConsumed());
    if (!shouldFire) {
      return;
    }
    room.finaleTriggeredAt = now;
    const finale: PartyFinaleEvent = {
      roomCode: room.code,
      triggeredAt: now,
      reason,
    };
    this.options.onFinale?.(room.code, finale);
    this.options.onEvent?.(room.code, {
      type: 'party:finale',
      roomCode: room.code,
      reason,
      timestamp: now,
    });
  }

  private pushImmediateSnapshot(room: ManagedRoom, now: number): void {
    room.dirty = false;
    this.options.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
  }

  private createRoomWithCode(
    socketId: string,
    code: string,
    playerName: string,
    role: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in the room.' },
      };
    }

    const room: ManagedRoom = {
      code,
      phase: 'active',
      createdAt: this.now(),
      pausedReason: null,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      players: new Map(),
      tick: 0,
      dirty: true,
      inputQueues: new Map(),
      disconnectTimers: new Map(),
      activeDanceGroups: new Map(),
      interaction: new InteractionSystem(),
      dj: new DjSystem(),
      tv: new TvSystem(this.now()),
      ambiance: new AmbianceSystem(),
      balloons: new BalloonSystem({ forcedKeyIndex: this.options.forcedKeyBalloonIndex }),
      cake: new CakeSystem(),
      projectiles: new ProjectileSystem(),
      gifts: new GiftSystem(),
      bottle: new BottleSystem(),
      staff: new StaffSystem(),
      drinkSpills: [],
      finaleTriggeredAt: null,
    };

    const player = this.createPlayerEntity(room, playerName, role);
    room.players.set(player.id, player);
    room.inputQueues.set(player.id, { queue: [], lastAcceptedSeq: 0, lastTimestamp: 0 });
    this.rooms.set(code, room);

    this.socketToPlayer.set(socketId, { roomCode: code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    const sessionToken = this.registerSession(code, player.id);

    const snapshot = toRoomSnapshot(room, this.now());
    this.emitLobbyIfMain(code);
    return {
      ok: true,
      data: {
        roomCode: code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot,
      },
    };
  }

  createRoom(socketId: string, playerName: string, role: PlayerRole): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in a room.' },
      };
    }
    const code = this.generateUniqueRoomCode();
    return this.createRoomWithCode(socketId, code, playerName, role);
  }

  enterMainRoom(
    socketId: string,
    playerName: string,
    role: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (!this.rooms.has(MAIN_ROOM_CODE)) {
      return this.createRoomWithCode(socketId, MAIN_ROOM_CODE, playerName, role);
    }
    const res = this.joinRoom(socketId, MAIN_ROOM_CODE, playerName, role);
    if (res.ok) {
      this.emitLobbyIfMain(MAIN_ROOM_CODE);
    }
    return res;
  }

  getLobbyStatus(roomCode: string = MAIN_ROOM_CODE): LobbyStatus {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room) {
      return {
        roomCode: MAIN_ROOM_CODE,
        playerCount: 0,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        hasBirthdayBoy: false,
        friendCount: 0,
        maxFriends: MAX_FRIENDS_PER_ROOM,
        phase: 'active',
      };
    }
    return {
      roomCode: room.code,
      playerCount: room.players.size,
      maxPlayers: room.maxPlayers,
      hasBirthdayBoy: this.countRole(room, 'birthday_boy') > 0,
      friendCount: this.countRole(room, 'friend'),
      maxFriends: MAX_FRIENDS_PER_ROOM,
      phase: room.phase,
    };
  }

  joinRoom(
    socketId: string,
    roomCode: string,
    playerName: string,
    requestedRole?: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in a room.' },
      };
    }

    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) {
      return {
        ok: false,
        error: { code: 'ROOM_NOT_FOUND', message: 'No room found with that code.' },
      };
    }

    if (room.players.size >= room.maxPlayers) {
      return {
        ok: false,
        error: {
          code: 'ROOM_FULL',
          message: `This room is full (${room.maxPlayers}/${room.maxPlayers} players).`,
        },
      };
    }

    const hasBirthdayBoy = this.countRole(room, 'birthday_boy') > 0;
    const friendCount = this.countRole(room, 'friend');

    let assignedRole: PlayerRole;
    if (requestedRole === 'birthday_boy') {
      if (hasBirthdayBoy) {
        return {
          ok: false,
          error: {
            code: 'ROLE_TAKEN',
            message: 'The Birthday Boy role is already taken in this room.',
          },
        };
      }
      assignedRole = 'birthday_boy';
    } else if (requestedRole === 'friend') {
      if (friendCount >= MAX_FRIENDS_PER_ROOM) {
        return {
          ok: false,
          error: {
            code: 'ROLE_TAKEN',
            message: 'All Friend slots are filled. Select Birthday Boy to join.',
          },
        };
      }
      assignedRole = 'friend';
    } else {
      if (friendCount < MAX_FRIENDS_PER_ROOM) {
        assignedRole = 'friend';
      } else if (!hasBirthdayBoy) {
        assignedRole = 'birthday_boy';
      } else {
        return {
          ok: false,
          error: {
            code: 'ROOM_FULL',
            message: `This room is full (${room.maxPlayers}/${room.maxPlayers} players).`,
          },
        };
      }
    }

    const player = this.createPlayerEntity(room, playerName, assignedRole);
    room.players.set(player.id, player);
    room.inputQueues.set(player.id, { queue: [], lastAcceptedSeq: 0, lastTimestamp: 0 });
    // Automatically deliver a golden key that was discovered before the Birthday Boy joined.
    room.balloons.deliverPendingKeyIfEligible(player);
    room.dirty = true;

    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    const sessionToken = this.registerSession(room.code, player.id);

    const now = this.now();
    const playerSnap = toPlayerSnapshot(player);
    this.options.onEvent?.(room.code, {
      type: 'player:joined',
      roomCode: room.code,
      player: playerSnap,
      timestamp: now,
    });

    const snapshot = toRoomSnapshot(room, now);
    this.pushImmediateSnapshot(room, now);

    return {
      ok: true,
      data: {
        roomCode: room.code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot,
      },
    };
  }

  reconnectPlayer(
    socketId: string,
    roomCode: string,
    sessionToken: string,
  ): RoomActionResult<SessionJoinedData> {
    const normalizedCode = roomCode.trim().toUpperCase();
    const providedHash = hashToken(sessionToken);
    const key = providedHash.toString('hex');
    const record = this.sessionsByTokenHash.get(key);

    if (!record || !crypto.timingSafeEqual(record.tokenHash, providedHash)) {
      return {
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'Your session expired. Please rejoin the room.' },
      };
    }

    if (record.roomCode !== normalizedCode) {
      return {
        ok: false,
        error: { code: 'INVALID_ROOM_CODE', message: 'Session does not match that room code.' },
      };
    }

    const room = this.rooms.get(record.roomCode);
    const player = room?.players.get(record.playerId);
    if (!room || !player) {
      this.revokePlayerSession(record.playerId);
      return {
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'That room slot is no longer reserved.' },
      };
    }

    const previousSocketId = this.playerToSocket.get(player.id);
    if (previousSocketId && previousSocketId !== socketId) {
      this.socketToPlayer.delete(previousSocketId);
    }
    const existingBinding = this.socketToPlayer.get(socketId);
    if (existingBinding && existingBinding.playerId !== player.id) {
      this.leaveRoom(socketId);
    }

    const timer = room.disconnectTimers.get(player.id);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(player.id);
    }

    player.connectionStatus = 'connected';
    player.disconnectedAt = null;
    player.velocity = { x: 0, y: 0 };
    player.animationState = 'idle';
    room.balloons.deliverPendingKeyIfEligible(player);

    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    room.dirty = true;

    const now = this.now();
    this.options.onEvent?.(room.code, {
      type: 'player:reconnected',
      roomCode: room.code,
      player: toPlayerSnapshot(player),
      timestamp: now,
    });

    if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
      room.phase = 'active';
      room.pausedReason = null;
      this.options.onEvent?.(room.code, {
        type: 'room:resumed',
        roomCode: room.code,
        timestamp: now,
      });
    }

    const snapshot = toRoomSnapshot(room, now);
    this.pushImmediateSnapshot(room, now);

    return {
      ok: true,
      data: {
        roomCode: room.code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot,
      },
    };
  }

  handleDisconnect(socketId: string): { roomCode: string; playerId: string } | null {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }

    this.socketToPlayer.delete(socketId);
    if (this.playerToSocket.get(binding.playerId) === socketId) {
      this.playerToSocket.delete(binding.playerId);
    }

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return null;
    }

    const player = room.players.get(binding.playerId);
    if (!player) {
      this.cleanupRoomIfEmpty(room.code);
      return null;
    }

    const now = this.now();
    player.connectionStatus = 'disconnected';
    player.disconnectedAt = now;
    player.velocity = { x: 0, y: 0 };
    player.animationState = 'idle';

    const inputState = room.inputQueues.get(player.id);
    if (inputState) {
      inputState.queue.length = 0;
    }

    if (room.dj.clearCustomTrackIfHost(player.id, now)) {
      this.options.onDjState?.(room.code, room.dj.getState());
    }

    room.dirty = true;

    this.options.onEvent?.(room.code, {
      type: 'player:disconnected',
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      role: player.role,
      gracePeriodMs: this.reconnectGraceMs,
      timestamp: now,
    });

    // Keep the room active so Friends can continue playing even when the
    // Birthday Boy disconnects; their role slot remains reserved during the grace window.

    const existingTimer = room.disconnectTimers.get(player.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.expireDisconnectedPlayer(room.code, player.id);
    }, this.reconnectGraceMs);
    timer.unref?.();
    room.disconnectTimers.set(player.id, timer);

    this.pushImmediateSnapshot(room, now);
    return binding;
  }

  expireDisconnectedPlayer(roomCode: string, playerId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return;
    }
    const timer = room.disconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(playerId);
    }

    const player = room.players.get(playerId);
    if (!player || player.connectionStatus === 'connected') {
      return;
    }

    player.seatId = null;
    player.isSitting = false;
    const now = this.now();
    room.cake.releaseSliceHeldBy(playerId);
    room.staff.onPlayerRemoved(playerId, now);
    room.interaction.clearPlayer(playerId);
    room.players.delete(playerId);
    room.inputQueues.delete(playerId);
    this.playerToSocket.delete(playerId);
    this.revokePlayerSession(playerId);

    room.dirty = true;

    this.options.onEvent?.(room.code, {
      type: 'player:left',
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      timestamp: now,
    });

    if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
      room.phase = 'active';
      room.pausedReason = null;
      this.options.onEvent?.(room.code, {
        type: 'room:resumed',
        roomCode: room.code,
        timestamp: now,
      });
    }

    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.pushImmediateSnapshot(room, now);
    }
  }

  leaveRoom(socketId: string): { roomCode: string; playerId: string } | null {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }

    this.socketToPlayer.delete(socketId);
    if (this.playerToSocket.get(binding.playerId) === socketId) {
      this.playerToSocket.delete(binding.playerId);
    }

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      this.revokePlayerSession(binding.playerId);
      return binding;
    }

    const timer = room.disconnectTimers.get(binding.playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(binding.playerId);
    }

    const player = room.players.get(binding.playerId);
    if (player) {
      player.seatId = null;
      player.isSitting = false;
    }
    if (room.dj.clearCustomTrackIfHost(binding.playerId, this.now())) {
      this.options.onDjState?.(room.code, room.dj.getState());
    }
    const now = this.now();
    room.cake.releaseSliceHeldBy(binding.playerId);
    room.staff.onPlayerRemoved(binding.playerId, now);
    room.interaction.clearPlayer(binding.playerId);
    room.players.delete(binding.playerId);
    room.inputQueues.delete(binding.playerId);
    this.revokePlayerSession(binding.playerId);

    if (player) {
      this.options.onEvent?.(room.code, {
        type: 'player:left',
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        timestamp: now,
      });

      if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
        room.phase = 'active';
        room.pausedReason = null;
        this.options.onEvent?.(room.code, {
          type: 'room:resumed',
          roomCode: room.code,
          timestamp: now,
        });
      }
    }

    room.dirty = true;
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.pushImmediateSnapshot(room, now);
    }

    return binding;
  }

  private cleanupRoomIfEmpty(roomCode: string): boolean {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return true;
    }
    if (room.players.size === 0) {
      for (const timer of room.disconnectTimers.values()) {
        clearTimeout(timer);
      }
      room.disconnectTimers.clear();
      room.interaction.clear();
      room.projectiles.clear();
      this.rooms.delete(roomCode);
      return true;
    }
    return false;
  }

  // === v0.2 / v0.3 / v1.0 GAMEPLAY ACTIONS ===

  resolveRtcTargetSocket(
    fromSocketId: string,
    targetPlayerId: string,
    trackId: string,
  ): { fromPlayerId: string; targetSocketId: string } | null {
    const binding = this.socketToPlayer.get(fromSocketId);
    if (!binding) return null;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;
    const activeTrack = room.dj.getState().customTrack;
    if (!activeTrack || activeTrack.id !== trackId) return null;
    if (!room.players.has(targetPlayerId)) return null;
    const targetSocketId = this.playerToSocket.get(targetPlayerId);
    if (!targetSocketId || targetSocketId === fromSocketId) return null;
    return { fromPlayerId: binding.playerId, targetSocketId };
  }

  controlDj(
    socketId: string,
    action: DjAction,
    eventId?: string,
    trackId?: string,
    lightingMode?: LightingMode,
    customTrackTitle?: string,
    customTrackDurationMs?: number,
  ): RoomActionResult<DjState> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: true, data: room.dj.getState() };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'dj_corner');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'dj', COOLDOWN_DJ_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const result = room.dj.applyAction(
      action,
      player.name,
      now,
      trackId,
      lightingMode,
      player.id,
      customTrackTitle,
      customTrackDurationMs,
    );
    if (!result.ok) {
      return result;
    }

    room.interaction.markCooldown(player.id, 'dj', now);
    room.interaction.recordEventId(eventId);
    const nextState = result.data;
    room.dirty = true;

    this.options.onDjState?.(room.code, nextState);
    if (action === 'set_lighting') {
      this.options.onEvent?.(room.code, {
        type: 'lighting:updated',
        roomCode: room.code,
        lightingMode: nextState.lightingMode,
        playerName: player.name,
        timestamp: now,
      });
    } else {
      this.options.onEvent?.(room.code, {
        type: 'dj:updated',
        roomCode: room.code,
        trackIndex: nextState.trackIndex,
        isPlaying: nextState.isPlaying,
        timestamp: now,
      });
    }
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: nextState };
  }

  controlTv(
    socketId: string,
    action: TvAction,
    eventId?: string,
    imageId?: string,
  ): RoomActionResult<TvState> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: true, data: room.tv.getState() };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'tv_area');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'tv', COOLDOWN_TV_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const result = room.tv.applyAction(action, player.name, now, imageId);
    if (!result.ok) {
      return result;
    }

    room.interaction.markCooldown(player.id, 'tv', now);
    room.interaction.recordEventId(eventId);
    const nextState = result.data;
    room.dirty = true;

    this.options.onTvState?.(room.code, nextState);
    this.options.onEvent?.(room.code, {
      type: 'tv:updated',
      roomCode: room.code,
      isOn: nextState.isOn,
      currentImageId: nextState.currentImageId,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: nextState };
  }

  controlAmbiance(
    socketId: string,
    action: AmbianceAction,
    options?: {
      windowIndex?: number;
      closed?: boolean;
      candleTarget?: CandleTargetId;
      lit?: boolean;
      eventId?: string;
    },
  ): RoomActionResult<AmbianceState> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(options?.eventId)) {
      return { ok: true, data: room.ambiance.getState() };
    }

    const cdErr = room.interaction.checkCooldown(
      player.id,
      'ambiance',
      action === 'toggle_fridge' || action === 'take_fridge_cake' || action === 'place_fresh_cake'
        ? COOLDOWN_FRIDGE_MS
        : COOLDOWN_AMBIANCE_MS,
      now,
    );
    if (cdErr) return { ok: false, error: cdErr };

    // Infinite cake fridge pickup
    if (action === 'take_fridge_cake') {
      if (!isNearFridge(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to the fridge to take a cake.' },
        };
      }
      if (!room.ambiance.isFridgeOpen()) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Open the fridge first!' },
        };
      }
      if (hasFreshCake(player.inventory)) {
        return {
          ok: false,
          error: { code: 'ALREADY_DONE', message: 'You are already carrying a fresh cake!' },
        };
      }
      player.inventory.items.push({
        id: crypto.randomUUID(),
        itemType: ITEM_TYPE_FRESH_CAKE,
        category: 'food',
        label: 'Fresh Cake',
        quantity: 1,
      });
      room.interaction.markCooldown(player.id, 'ambiance', now);
      room.interaction.recordEventId(options?.eventId);
      room.dirty = true;
      const nextState = room.ambiance.getState();
      this.options.onAmbianceState?.(room.code, nextState);
      this.options.onEvent?.(room.code, {
        type: 'ambiance:updated',
        roomCode: room.code,
        action,
        value: true,
        playerName: player.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: nextState };
    }

    // Place fresh cake onto the dining/cake table and relight cake + table candles
    if (action === 'place_fresh_cake') {
      if (!hasFreshCake(player.inventory)) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Take a fresh cake from the fridge first!' },
        };
      }
      if (!isNearZone(player.position, 'cake_area')) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk to the cake table to place the fresh cake.' },
        };
      }
      if (isCakeTableOccupied(room.cake.getSnapshot())) {
        return {
          ok: false,
          error: {
            code: 'INVALID_STATE',
            message: 'There is already a cake on the table! Cut and finish or throw the slices first.',
          },
        };
      }
      const cakeIdx = player.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_FRESH_CAKE);
      if (cakeIdx !== -1) {
        player.inventory.items.splice(cakeIdx, 1);
      }
      room.cake.renewCake(now);
      const nextState = room.ambiance.relightCakeAndTableCandles(player.name);
      room.interaction.markCooldown(player.id, 'ambiance', now);
      room.interaction.recordEventId(options?.eventId);
      room.dirty = true;
      this.options.onAmbianceState?.(room.code, nextState);
      this.options.onEvent?.(room.code, {
        type: 'ambiance:updated',
        roomCode: room.code,
        action,
        value: true,
        playerName: player.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: nextState };
    }

    const cakeIsCut = room.cake.getSnapshot().isCut;
    const result = room.ambiance.applyAction(player, action, cakeIsCut, {
      windowIndex: options?.windowIndex,
      closed: options?.closed,
      candleTarget: options?.candleTarget,
      lit: options?.lit,
      now,
    });
    if (!result.ok) {
      return result;
    }

    room.interaction.markCooldown(player.id, 'ambiance', now);
    room.interaction.recordEventId(options?.eventId);
    const nextState = result.data.state;
    room.dirty = true;

    this.options.onAmbianceState?.(room.code, nextState);
    this.options.onEvent?.(room.code, {
      type: 'ambiance:updated',
      roomCode: room.code,
      action,
      windowIndex: result.data.windowIndex,
      candleTarget: result.data.candleTarget,
      value: result.data.value,
      playerName: player.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: nextState };
  }

  popBalloon(
    socketId: string,
    balloonId: string,
    eventId?: string,
  ): RoomActionResult<BalloonPoppedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'Duplicate balloon request ignored.' },
      };
    }

    const balloon = room.balloons.findBalloon(balloonId);
    if (!balloon) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'That balloon could not be found.' },
      };
    }

    if (!isWithinRange(player.position, balloon.position, INTERACTION_RANGE_BALLOON)) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Walk closer to pop that balloon.' },
      };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'balloon', COOLDOWN_BALLOON_POP_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const birthdayBoy = this.findBirthdayBoy(room);
    const popResult = room.balloons.pop(balloonId, player, birthdayBoy, now);
    if (!popResult.ok) {
      return popResult;
    }

    room.interaction.markCooldown(player.id, 'balloon', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: BalloonPoppedEvent = {
      roomCode: room.code,
      balloonId: popResult.data.balloon.id,
      index: popResult.data.balloon.index,
      position: popResult.data.balloon.position,
      color: popResult.data.balloon.color,
      poppedByPlayerId: player.id,
      poppedByName: player.name,
      containedKey: popResult.data.containedKey,
      keyHolderId: popResult.data.keyHolderId,
      keyPendingForBirthdayBoy: popResult.data.keyPendingForBirthdayBoy,
      balloons: popResult.data.snapshot,
      timestamp: now,
    };

    this.options.onBalloonPopped?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'balloon:popped',
      roomCode: room.code,
      playerName: player.name,
      containedKey: event.containedKey,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  unlockCake(socketId: string, eventId?: string): RoomActionResult<CakeUnlockedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'Duplicate unlock request ignored.' },
      };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'cake_area');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_unlock', COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.cake.unlock(player, now);
    if (!res.ok) return res;

    room.balloons.markKeyConsumed();
    room.staff.celebrateCakeCut('unlock', now);
    room.interaction.markCooldown(player.id, 'cake_unlock', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));

    const event: CakeUnlockedEvent = {
      roomCode: room.code,
      unlockedById: player.id,
      unlockedByName: player.name,
      cake: res.data,
      timestamp: now,
    };
    this.options.onCakeUnlocked?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'cake:unlocked',
      roomCode: room.code,
      playerName: player.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  cutCake(socketId: string, eventId?: string): RoomActionResult<CakeCutEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'Duplicate cut request ignored.' },
      };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'cake_area');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_cut', COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.cake.cut(player, now);
    if (!res.ok) return res;

    room.staff.celebrateCakeCut('cut', now);
    room.interaction.markCooldown(player.id, 'cake_cut', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));

    const event: CakeCutEvent = {
      roomCode: room.code,
      cutById: player.id,
      cutByName: player.name,
      cake: res.data,
      timestamp: now,
    };
    this.options.onCakeCut?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'cake:cut',
      roomCode: room.code,
      playerName: player.name,
      timestamp: now,
    });
    this.maybeTriggerFinale(room, now, 'The birthday cake is cut and gifts are open!');
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  pickupCakeSlice(
    socketId: string,
    sliceId?: string,
    eventId?: string,
  ): RoomActionResult<CakeSlicePickedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_DONE', message: 'Duplicate slice request ignored.' },
      };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'cake_area');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_pickup', COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.cake.pickupSlice(player, sliceId);
    if (!res.ok) return res;

    room.interaction.markCooldown(player.id, 'cake_pickup', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: CakeSlicePickedEvent = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      playerId: player.id,
      playerName: player.name,
      cake: res.data.snapshot,
      timestamp: now,
    };
    this.options.onCakeSlicePicked?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'cake:slice_picked',
      roomCode: room.code,
      playerName: player.name,
      timestamp: now,
    });
    this.maybeTriggerFinale(room, now, 'Everyone has a slice of birthday cake!');
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  feedCakeSlice(
    socketId: string,
    targetPlayerId?: string,
    eventId?: string,
  ): RoomActionResult<CakeFedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate feed request ignored.' } };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_feed', COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    let target: Player | undefined;
    if (targetPlayerId) {
      target = room.players.get(targetPlayerId);
    } else {
      let bestDist = INTERACTION_RANGE_PLAYER;
      for (const candidate of room.players.values()) {
        if (candidate.id === player.id || candidate.connectionStatus !== 'connected') continue;
        const d = Math.hypot(candidate.position.x - player.position.x, candidate.position.y - player.position.y);
        if (d <= bestDist) {
          bestDist = d;
          target = candidate;
        }
      }
    }

    if (!target || target.id === player.id || target.connectionStatus !== 'connected') {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Move closer to another player to feed them cake!' },
      };
    }

    if (!isWithinRange(player.position, target.position, INTERACTION_RANGE_PLAYER)) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Move closer to feed them cake!' },
      };
    }

    const res = room.cake.feedSlice(player, target, now);
    if (!res.ok) return res;

    room.interaction.markCooldown(player.id, 'cake_feed', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: CakeFedEvent = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      fromPlayerId: player.id,
      fromPlayerName: player.name,
      toPlayerId: target.id,
      toPlayerName: target.name,
      cake: res.data.snapshot,
      timestamp: now,
    };
    this.options.onCakeFed?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'cake:fed',
      roomCode: room.code,
      fromName: player.name,
      toName: target.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  smearCakeSlice(socketId: string, eventId?: string): RoomActionResult<CakeSmearedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate smear request ignored.' } };
    }

    if (player.role !== 'friend') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only friends can smear frosting on the Birthday Boy!' },
      };
    }

    const birthdayBoy = this.findBirthdayBoy(room);
    if (!birthdayBoy || birthdayBoy.connectionStatus !== 'connected') {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'The Birthday Boy is not here right now.' },
      };
    }

    if (!isWithinRange(player.position, birthdayBoy.position, INTERACTION_RANGE_PLAYER)) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Sneak closer to the Birthday Boy to smear cake!' },
      };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_smear', COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.cake.smearSlice(player, birthdayBoy, now);
    if (!res.ok) return res;

    room.interaction.markCooldown(player.id, 'cake_smear', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: CakeSmearedEvent = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      fromPlayerId: player.id,
      fromPlayerName: player.name,
      targetPlayerId: birthdayBoy.id,
      targetPlayerName: birthdayBoy.name,
      durationMs: res.data.durationMs,
      cake: res.data.snapshot,
      timestamp: now,
    };
    this.options.onCakeSmeared?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'cake:smeared',
      roomCode: room.code,
      fromName: player.name,
      toName: birthdayBoy.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  throwCakeBall(
    socketId: string,
    aimX?: number,
    aimY?: number,
    eventId?: string,
  ): RoomActionResult<CakeBallSnapshot> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate throw ignored.' } };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'cake_throw', COOLDOWN_THROW_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    room.interaction.markCooldown(player.id, 'cake_throw', now);
    room.interaction.recordEventId(eventId);

    let kind: CakeProjectileKind = 'cake_ball';
    let consumedHeldItem = false;
    if (hasFreshCake(player.inventory)) {
      const cakeIdx = player.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_FRESH_CAKE);
      if (cakeIdx !== -1) {
        player.inventory.items.splice(cakeIdx, 1);
      }
      kind = 'whole_cake';
      consumedHeldItem = true;
    } else if (getHeldSliceId(player.inventory) !== null) {
      const consumed = room.cake.consumeHeldSliceForThrow(player);
      if (consumed) {
        kind = 'cake_slice';
        consumedHeldItem = true;
      }
    }

    const spawned = room.projectiles.spawn(player, now, aimX, aimY, kind);
    room.dirty = true;
    if (consumedHeldItem) {
      this.pushImmediateSnapshot(room, now);
    }
    return { ok: true, data: spawned };
  }

  toggleSeat(
    socketId: string,
    requestedSeatId?: string,
  ): RoomActionResult<{ seatId: string | null; position: Vec2; facing: FacingDirection }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    // If already sitting, stand up at the seat's clear exit position.
    if (player.seatId) {
      const currentSeat = findSeatById(player.seatId);
      player.seatId = null;
      player.isSitting = false;
      if (currentSeat) {
        player.position = resolveWorldBounds(
          resolveFurnitureCollisions({ ...currentSeat.exitPosition }, PLAYER_COLLIDER_RADIUS),
          PLAYER_COLLIDER_RADIUS,
        );
      }
      player.velocity = { x: 0, y: 0 };
      player.animationState = 'idle';
      room.staff.onPlayerStoodUp(player.id, now);
      room.dirty = true;
      const event = {
        roomCode: room.code,
        playerId: player.id,
        seatId: null,
        position: { ...player.position },
        facing: player.facing,
      };
      this.options.onSeatUpdated?.(room.code, event);
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { seatId: null, position: event.position, facing: event.facing } };
    }

    const occupied = new Set<string>();
    for (const p of room.players.values()) {
      if (p.seatId && p.connectionStatus === 'connected') {
        occupied.add(p.seatId);
      }
    }

    let seat = requestedSeatId ? findSeatById(requestedSeatId) : null;
    if (requestedSeatId && !seat) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'That seat could not be found.' } };
    }
    if (seat && occupied.has(seat.id)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Someone is already sitting there!' } };
    }
    if (seat && !isWithinRange(player.position, seat.position, 92)) {
      return { ok: false, error: { code: 'OUT_OF_RANGE', message: 'Walk closer to that seat to sit down.' } };
    }
    if (!seat) {
      seat = findNearestSeat(player.position, occupied);
    }
    if (!seat) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Walk closer to an open chair or sofa to sit down.' },
      };
    }

    player.seatId = seat.id;
    player.isSitting = true;
    player.position = { ...seat.position };
    player.facing = seat.facing;
    player.velocity = { x: 0, y: 0 };
    player.knockbackVelocity = { x: 0, y: 0 };
    player.slideVelocity = { x: 0, y: 0 };
    player.animationState = 'idle';
    room.staff.onPlayerSeated(player, seat.id, now);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      playerId: player.id,
      seatId: seat.id,
      position: { ...player.position },
      facing: player.facing,
    };
    this.options.onSeatUpdated?.(room.code, event);
    this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: { seatId: seat.id, position: event.position, facing: event.facing } };
  }

  spinBottle(socketId: string, eventId?: string): RoomActionResult<BottleState> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate spin ignored.' } };
    }
    if (!isNearBottleTable(player.position, player.seatId)) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Sit at or walk up to the TV lounge table to spin the bottle.' },
      };
    }
    if (room.bottle.getState().isSpinning) {
      return {
        ok: false,
        error: { code: 'COOLDOWN', message: 'The bottle is already spinning!' },
      };
    }
    const cdErr = room.interaction.checkCooldown(player.id, 'bottle_spin', COOLDOWN_BOTTLE_SPIN_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    room.interaction.markCooldown(player.id, 'bottle_spin', now);
    room.interaction.recordEventId(eventId);

    // Clear previous bottle tag right away when starting a fresh spin
    for (const p of room.players.values()) {
      const nextEffects = p.statusEffects.filter((e) => e.effectType !== EFFECT_BOTTLE_TAGGED);
      if (nextEffects.length !== p.statusEffects.length) {
        p.statusEffects = nextEffects;
      }
    }

    const state = room.bottle.spin(player, room.players.values(), now);
    room.dirty = true;
    this.options.onBottleState?.(room.code, state);
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: state };
  }

  controlMinibar(
    socketId: string,
    action: MinibarAction,
    eventId?: string,
  ): RoomActionResult<MinibarActionResult> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate mini bar action ignored.' } };
    }

    const cooldownMs = action === 'spill_drink' ? COOLDOWN_SPILL_MS : COOLDOWN_MINIBAR_MS;
    const cdErr = room.interaction.checkCooldown(player.id, `minibar_${action}`, cooldownMs, now);
    if (cdErr) return { ok: false, error: cdErr };

    if (action === 'take_drink' || action === 'take_smoke') {
      if (!isNearMiniBar(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk up to the mini bar first.' },
        };
      }
    }

    if (action === 'take_drink') {
      const existingIdx = player.inventory.items.findIndex(
        (item) => item.itemType === ITEM_TYPE_DRINK_BOTTLE,
      );
      if (existingIdx === -1 && player.inventory.items.length >= player.inventory.maxSlots) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Your inventory is full.' },
        };
      }
      const prevColor =
        existingIdx >= 0 ? player.inventory.items[existingIdx].metadata?.color : undefined;
      const prevIdx =
        typeof prevColor === 'string'
          ? (DRINK_BOTTLE_COLORS as readonly string[]).indexOf(prevColor)
          : -1;
      const nextColor =
        DRINK_BOTTLE_COLORS[
          prevIdx >= 0
            ? (prevIdx + 1) % DRINK_BOTTLE_COLORS.length
            : crypto.randomInt(0, DRINK_BOTTLE_COLORS.length)
        ];

      const bottleItem = {
        id: `drink_${crypto.randomBytes(4).toString('hex')}`,
        itemType: ITEM_TYPE_DRINK_BOTTLE,
        category: 'prop' as const,
        label: 'Drink Bottle',
        quantity: 1,
        metadata: { color: nextColor },
      };

      if (existingIdx >= 0) {
        player.inventory.items[existingIdx] = bottleItem;
      } else {
        player.inventory.items.push(bottleItem);
      }

      room.staff.syncPlayerDrink(player);
      room.interaction.markCooldown(player.id, `minibar_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onEvent?.(room.code, {
        type: 'minibar:updated',
        roomCode: room.code,
        action: 'take_drink',
        playerName: player.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action: 'take_drink', bottleColor: nextColor } };
    }

    if (action === 'take_smoke') {
      player.statusEffects = player.statusEffects.filter((e) => e.effectType !== EFFECT_SMOKING);
      player.statusEffects.push({
        id: `smk_${crypto.randomBytes(4).toString('hex')}`,
        effectType: EFFECT_SMOKING,
        startedAt: now,
        durationMs: SMOKE_EFFECT_DURATION_MS,
      });
      room.interaction.markCooldown(player.id, `minibar_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onEvent?.(room.code, {
        type: 'minibar:updated',
        roomCode: room.code,
        action: 'take_smoke',
        playerName: player.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action: 'take_smoke' } };
    }

    // action === 'spill_drink'
    if (!hasDrinkBottle(player.inventory)) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'Grab a drink bottle from the mini bar first.' },
      };
    }

    const bottleColor = getDrinkBottleColor(player.inventory);
    // Remove bottle immediately so it is never visible while spilling or afterwards.
    player.inventory.items = player.inventory.items.filter(
      (item) => item.itemType !== ITEM_TYPE_DRINK_BOTTLE,
    );
    player.statusEffects = player.statusEffects.filter((e) => e.effectType !== EFFECT_SPILLING);
    player.statusEffects.push({
      id: `spl_${crypto.randomBytes(4).toString('hex')}`,
      effectType: EFFECT_SPILLING,
      startedAt: now,
      durationMs: DRINK_SPILL_ANIM_MS,
      metadata: { color: bottleColor },
    });

    const dirX = player.facing === 'right' ? 1 : player.facing === 'left' ? -1 : 0;
    const dirY = player.facing === 'down' ? 1 : player.facing === 'up' ? -1 : 0;
    const rawTarget = {
      x: player.position.x + dirX * 26,
      y: player.position.y + dirY * 24 + 4,
    };
    const spillPos = resolveWorldBounds(
      resolveFurnitureCollisions(rawTarget, PLAYER_COLLIDER_RADIUS + 4),
      PLAYER_COLLIDER_RADIUS + 4,
    );

    const spill: DrinkSpill = {
      id: `spill_${crypto.randomBytes(5).toString('hex')}`,
      position: {
        x: Math.round(spillPos.x * 100) / 100,
        y: Math.round(spillPos.y * 100) / 100,
      },
      radius: DRINK_SPILL_RADIUS,
      color: bottleColor,
      createdById: player.id,
      createdByName: player.name,
      createdAt: now,
      expiresAt: now + DRINK_SPILL_DURATION_MS,
      seed: crypto.randomInt(1, 100_000),
    };

    room.drinkSpills.push(spill);
    if (room.drinkSpills.length > DRINK_SPILL_MAX_ACTIVE) {
      room.drinkSpills.shift();
    }

    room.interaction.markCooldown(player.id, `minibar_${action}`, now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: DrinkSpilledEvent = {
      roomCode: room.code,
      spill,
      playerId: player.id,
      playerName: player.name,
      timestamp: now,
    };
    this.options.onDrinkSpilled?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'minibar:updated',
      roomCode: room.code,
      action: 'spill_drink',
      playerName: player.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: { action: 'spill_drink', spill } };
  }

  controlStaff(
    socketId: string,
    action: StaffAction,
    eventId?: string,
    npcId?: string,
  ): RoomActionResult<StaffActionResult> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate staff action ignored.' } };
    }
    const cdErr = room.interaction.checkCooldown(player.id, `staff_${action}`, COOLDOWN_STAFF_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    if (action === 'request_drink') {
      const drinksNpc = room.staff.getNpcByRole('drinks_waitress');
      const nearNpc = Boolean(drinksNpc && isWithinRange(player.position, drinksNpc.position, INTERACTION_RANGE_WAITRESS));
      if (!nearNpc && !isNearWaitressCorner(player.position) && !isNearMiniBar(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk near Mia (Drinks Waitress) or the Waitress Corner.' },
        };
      }
      const existingIdx = player.inventory.items.findIndex(
        (item) => item.itemType === ITEM_TYPE_DRINK_BOTTLE,
      );
      if (existingIdx === -1 && player.inventory.items.length >= player.inventory.maxSlots) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Your inventory is full.' },
        };
      }
      const prevColor =
        existingIdx >= 0 ? player.inventory.items[existingIdx].metadata?.color : undefined;
      const prevIdx =
        typeof prevColor === 'string'
          ? (DRINK_BOTTLE_COLORS as readonly string[]).indexOf(prevColor)
          : -1;
      const nextColor =
        DRINK_BOTTLE_COLORS[
          prevIdx >= 0
            ? (prevIdx + 1) % DRINK_BOTTLE_COLORS.length
            : crypto.randomInt(0, DRINK_BOTTLE_COLORS.length)
        ];
      const bottleItem = {
        id: `drink_${crypto.randomBytes(4).toString('hex')}`,
        itemType: ITEM_TYPE_DRINK_BOTTLE,
        category: 'prop' as const,
        label: 'Drink Bottle',
        quantity: 1,
        metadata: { color: nextColor },
      };
      if (existingIdx >= 0) {
        player.inventory.items[existingIdx] = bottleItem;
      } else {
        player.inventory.items.push(bottleItem);
      }
      room.staff.syncPlayerDrink(player);
      room.staff.say('drinks_waitress', `Cheers, ${player.name}!`, now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: 'Drink served by Mia',
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, bottleColor: nextColor, message: 'Drink served by Mia!' } };
    }

    if (action === 'request_snack') {
      const snacksNpc = room.staff.getNpcByRole('snacks_waitress');
      const nearNpc = Boolean(snacksNpc && isWithinRange(player.position, snacksNpc.position, INTERACTION_RANGE_WAITRESS));
      if (!nearNpc && !isNearWaitressCorner(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk near Zoya (Snacks Waitress) or the Waitress Corner.' },
        };
      }
      const existingIdx = player.inventory.items.findIndex(
        (item) => item.itemType === ITEM_TYPE_SNACK,
      );
      if (existingIdx === -1 && player.inventory.items.length >= player.inventory.maxSlots) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Your inventory is full.' },
        };
      }
      const picked = SNACK_CATALOG[crypto.randomInt(0, SNACK_CATALOG.length)];
      const snackItem = {
        id: `snack_${crypto.randomBytes(4).toString('hex')}`,
        itemType: ITEM_TYPE_SNACK,
        category: 'food' as const,
        label: picked.label,
        quantity: 1,
        metadata: { snackKind: picked.id, color: picked.color },
      };
      if (existingIdx >= 0) {
        player.inventory.items[existingIdx] = snackItem;
      } else {
        player.inventory.items.push(snackItem);
      }
      room.staff.say('snacks_waitress', `Enjoy the ${picked.shortLabel}!`, now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: picked.label,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, snackKind: picked.id, snackLabel: picked.label } };
    }

    if (action === 'eat_snack') {
      if (!hasSnack(player.inventory)) {
        return { ok: false, error: { code: 'INVALID_STATE', message: 'You have no snack to eat.' } };
      }
      const idx = player.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_SNACK);
      const removed = idx >= 0 ? player.inventory.items.splice(idx, 1)[0] : null;
      const snackLabel = removed?.label ?? 'Snack';
      player.statusEffects = player.statusEffects.filter((e) => e.effectType !== EFFECT_EATING_SNACK);
      player.statusEffects.push({
        id: `eat_snk_${now}`,
        effectType: EFFECT_EATING_SNACK,
        startedAt: now,
        durationMs: EATING_SNACK_DURATION_MS,
        metadata: {
          snackKind: typeof removed?.metadata?.snackKind === 'string' ? removed.metadata.snackKind : 'samosa',
          label: snackLabel,
        },
      });
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: snackLabel,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, snackLabel, message: `Yum! Ate ${snackLabel}.` } };
    }

    if (action === 'dinner_accept') {
      const res = room.staff.acceptDinner(player, now);
      if (!res.ok) {
        return { ok: false, error: { code: 'INVALID_STATE', message: res.message } };
      }
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: 'Ordered dinner',
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, message: res.message } };
    }

    if (action === 'dinner_decline') {
      const res = room.staff.declineDinner(player, now);
      if (!res.ok) {
        return { ok: false, error: { code: 'INVALID_STATE', message: res.message } };
      }
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, message: res.message } };
    }

    if (action === 'eat_dinner') {
      const finished = room.staff.markDinnerFinished(player.id, now);
      if (!finished) {
        return { ok: false, error: { code: 'INVALID_STATE', message: 'No dinner served at your seat yet.' } };
      }
      player.statusEffects = player.statusEffects.filter((e) => e.effectType !== EFFECT_EATING_DINNER);
      player.statusEffects.push({
        id: `eat_din_${now}`,
        effectType: EFFECT_EATING_DINNER,
        startedAt: now,
        durationMs: EATING_DINNER_DURATION_MS,
        metadata: { label: 'Warm Dinner' },
      });
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: 'Enjoyed dinner',
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action, message: 'Delicious dinner!' } };
    }

    if (action === 'give_dancer_snack') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 134);
      if (!targetDancer || !isWithinRange(player.position, targetDancer.position, 134)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to one of the dancing girls first!' },
        };
      }
      if (!hasSnack(player.inventory)) {
        return { ok: false, error: { code: 'INVALID_STATE', message: 'Pick up a snack first!' } };
      }
      const idx = player.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_SNACK);
      const removed = idx >= 0 ? player.inventory.items.splice(idx, 1)[0] : null;
      const snackLabel = removed?.label ?? 'a snack';
      room.staff.charmDancer(targetDancer.id, player, 'snack', now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: `${targetDancer.name} (${snackLabel})`,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: targetDancer.id,
          dancerName: targetDancer.name,
          snackLabel,
          message: `${targetDancer.name} loved the ${snackLabel} and started blowing kisses!`,
        },
      };
    }

    if (action === 'give_dancer_drink') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 134);
      if (!targetDancer || !isWithinRange(player.position, targetDancer.position, 134)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to one of the dancing girls first!' },
        };
      }
      if (!hasDrinkBottle(player.inventory)) {
        return { ok: false, error: { code: 'INVALID_STATE', message: 'Grab a drink first!' } };
      }
      player.inventory.items = player.inventory.items.filter(
        (item) => item.itemType !== ITEM_TYPE_DRINK_BOTTLE,
      );
      room.staff.syncPlayerDrink(player);
      room.staff.charmDancer(targetDancer.id, player, 'drink', now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: targetDancer.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: targetDancer.id,
          dancerName: targetDancer.name,
          message: `${targetDancer.name} loved the drink and started blowing kisses!`,
        },
      };
    }

    if (action === 'dancer_dance') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 150);
      if (!targetDancer || !isWithinRange(player.position, targetDancer.position, 150)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Move closer to dance with her!' },
        };
      }
      room.staff.normalDanceWithDancer(targetDancer.id, player, now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: targetDancer.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: targetDancer.id,
          dancerName: targetDancer.name,
          message: `Dancing with ${targetDancer.name}!`,
        },
      };
    }

    if (action === 'dancer_join') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 150);
      if (!targetDancer || !isWithinRange(player.position, targetDancer.position, 150)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Move closer to join her dance!' },
        };
      }
      const isCharmed =
        targetDancer.kissingPlayerId === player.id &&
        Boolean(targetDancer.kissingUntil && targetDancer.kissingUntil > now);
      if (!isCharmed) {
        return {
          ok: false,
          error: {
            code: 'INVALID_STATE',
            message: 'Give her a snack or drink first to unlock Close Dance!',
          },
        };
      }
      room.staff.joinDancer(targetDancer.id, player, now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: targetDancer.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: targetDancer.id,
          dancerName: targetDancer.name,
          message: `Close dancing with ${targetDancer.name}!`,
        },
      };
    }

    if (action === 'dancer_kiss') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 150);
      if (!targetDancer || !isWithinRange(player.position, targetDancer.position, 150)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Move closer to kiss her!' },
        };
      }
      const isCharmed =
        targetDancer.kissingPlayerId === player.id &&
        Boolean(targetDancer.kissingUntil && targetDancer.kissingUntil > now);
      if (!isCharmed) {
        return {
          ok: false,
          error: {
            code: 'INVALID_STATE',
            message: 'Give her a snack or drink first!',
          },
        };
      }
      room.staff.kissBackDancer(targetDancer.id, player, now);
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: targetDancer.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: targetDancer.id,
          dancerName: targetDancer.name,
          message: `Mwah! ${targetDancer.name} kissed you right back!`,
        },
      };
    }

    if (action === 'dancer_dismiss') {
      const targetDancer =
        (npcId ? room.staff.getDancerById(npcId) : null) ??
        room.staff.findNearestDancer(player.position, 220);
      if (targetDancer) {
        room.staff.dismissDancer(targetDancer.id, player.id, now);
      }
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.pushImmediateSnapshot(room, now);
      return { ok: true, data: { action } };
    }

    if (action === 'gf_dance' || action === 'gf_close_dance' || action === 'gf_kiss' || action === 'gf_dismiss') {
      if (player.role !== 'birthday_boy') {
        return {
          ok: false,
          error: { code: 'UNAUTHORIZED_ROLE', message: "Maya is the Birthday Boy's girlfriend! 💕" },
        };
      }
      const gf = room.staff.getGirlfriend();
      if (!gf) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'Maya is not here right now.' } };
      }
      if (action === 'gf_dismiss') {
        room.staff.gfDismiss(player.id, now);
        room.interaction.recordEventId(eventId);
        room.dirty = true;
        this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
        this.pushImmediateSnapshot(room, now);
        return { ok: true, data: { action, dancerId: gf.id, dancerName: gf.name } };
      }
      if (!isWithinRange(player.position, gf.position, 175)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Come closer to Maya!' },
        };
      }
      const res =
        action === 'gf_dance'
          ? room.staff.gfDance(player, now)
          : action === 'gf_close_dance'
            ? room.staff.gfCloseDance(player, now)
            : room.staff.gfKiss(player, now);
      if (!res) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'Maya is not here right now.' } };
      }
      room.interaction.markCooldown(player.id, `staff_${action}`, now);
      room.interaction.recordEventId(eventId);
      room.dirty = true;
      this.options.onStaffState?.(room.code, room.staff.getSnapshot(now));
      this.options.onEvent?.(room.code, {
        type: 'staff:updated',
        roomCode: room.code,
        action,
        playerId: player.id,
        playerName: player.name,
        detail: res.name,
        timestamp: now,
      });
      this.pushImmediateSnapshot(room, now);
      return {
        ok: true,
        data: {
          action,
          dancerId: gf.id,
          dancerName: res.name,
          message:
            action === 'gf_dance'
              ? `Dancing with ${res.name}! ♪`
              : action === 'gf_close_dance'
                ? `Holding ${res.name} close! 💕`
                : `Sweet kiss with ${res.name}! 💋`,
        },
      };
    }

    return { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Unknown staff action.' } };
  }

  useToilet(socketId: string, eventId?: string): RoomActionResult<ToiletFlushedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate toilet action ignored.' } };
    }

    if (!isNearToilet(player.position)) {
      return {
        ok: false,
        error: { code: 'OUT_OF_RANGE', message: 'Walk closer to the toilet first.' },
      };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'toilet_use', COOLDOWN_TOILET_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const taggedUntil = now + TOILET_TAG_DURATION_MS;
    player.statusEffects = player.statusEffects.filter((e) => e.effectType !== EFFECT_TOILET_TAGGED);
    player.statusEffects.push({
      id: `toilet_tag_${player.id}_${now}`,
      effectType: EFFECT_TOILET_TAGGED,
      startedAt: now,
      durationMs: TOILET_TAG_DURATION_MS,
      metadata: { label: TOILET_TAG_LABEL },
    });

    room.interaction.markCooldown(player.id, 'toilet_use', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    const event: ToiletFlushedEvent = {
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      tagLabel: TOILET_TAG_LABEL,
      taggedUntil,
      timestamp: now,
    };
    this.options.onToiletFlushed?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: 'toilet:flushed',
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      tagLabel: TOILET_TAG_LABEL,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }

  sendGift(
    socketId: string,
    plainTextMessage: string,
    eventId?: string,
  ): RoomActionResult<GiftSummary> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate gift ignored.' } };
    }

    const rangeErr = room.interaction.validateZoneProximity(player, 'gift_corner');
    if (rangeErr) return { ok: false, error: rangeErr };

    const cdErr = room.interaction.checkCooldown(player.id, 'gift_send', COOLDOWN_GIFT_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.gifts.sendGift(player, plainTextMessage, now);
    if (!res.ok) return res;

    room.interaction.markCooldown(player.id, 'gift_send', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    this.options.onGiftReceived?.(room.code, res.data);
    this.options.onEvent?.(room.code, {
      type: 'gift:received',
      roomCode: room.code,
      senderName: player.name,
      timestamp: now,
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: res.data };
  }

  openGift(
    socketId: string,
    giftId: string,
    eventId?: string,
  ): RoomActionResult<GiftOpenedEvent> {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate open request ignored.' } };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'gift_open', COOLDOWN_GIFT_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    const res = room.gifts.openGift(room.code, player, giftId, now);
    if (!res.ok) return res;

    room.interaction.markCooldown(player.id, 'gift_open', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

    this.options.onGiftOpened?.(room.code, res.data);
    this.options.onEvent?.(room.code, {
      type: 'gift:opened',
      roomCode: room.code,
      senderName: res.data.gift.senderName,
      timestamp: now,
    });
    this.maybeTriggerFinale(room, now, 'Birthday wishes opened — let’s celebrate!');
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: res.data };
  }

  sendEmote(
    socketId: string,
    emote: PartyEmote,
    eventId?: string,
    joinGroupId?: string,
    targetPlayerId?: string,
  ): RoomActionResult<EmoteBroadcastEvent> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate emote ignored.' } };
    }

    const meta = EMOTE_META[emote];

    if (emote === 'slap') {
      const players = Array.from(room.players.values());
      let target = targetPlayerId
        ? players.find(
            (p) =>
              p.id === targetPlayerId &&
              p.id !== player.id &&
              p.connectionStatus === 'connected',
          ) ?? null
        : null;

      if (target) {
        if (!isWithinRange(player.position, target.position, INTERACTION_RANGE_SLAP)) {
          return {
            ok: false,
            error: {
              code: 'OUT_OF_RANGE',
              message: `Walk closer to ${target.name} to give them a teasing slap!`,
            },
          };
        }
      } else {
        let bestDist = INTERACTION_RANGE_SLAP;
        for (const candidate of players) {
          if (candidate.id === player.id) continue;
          if (candidate.connectionStatus !== 'connected') continue;
          const dist = distanceBetween(player.position, candidate.position);
          if (dist <= bestDist) {
            bestDist = dist;
            target = candidate;
          }
        }
      }

      if (!target) {
        return {
          ok: false,
          error: {
            code: 'OUT_OF_RANGE',
            message: 'Walk closer to someone to give them a teasing slap!',
          },
        };
      }

      const slapRemainingMs = room.interaction.getRemainingCooldownMs(
        player.id,
        `slap:${target.id}`,
        COOLDOWN_SLAP_MS,
        now,
      );
      if (slapRemainingMs > 0) {
        const remainingSec = Math.max(1, Math.ceil(slapRemainingMs / 1000));
        return {
          ok: false,
          error: {
            code: 'COOLDOWN',
            message: `Wait ${remainingSec}s before slapping ${target.name} again!`,
          },
        };
      }

      const cdErr = room.interaction.checkCooldown(player.id, 'emote', COOLDOWN_EMOTE_MS, now);
      if (cdErr) return { ok: false, error: cdErr };

      room.interaction.markCooldown(player.id, 'emote', now);
      room.interaction.markCooldown(player.id, `slap:${target.id}`, now);
      room.interaction.recordEventId(eventId);

      // Face attacker toward the slapped friend
      const dx = target.position.x - player.position.x;
      const dy = target.position.y - player.position.y;
      if (Math.abs(dx) >= Math.abs(dy)) {
        player.facing = dx >= 0 ? 'right' : 'left';
      } else {
        player.facing = dy >= 0 ? 'down' : 'up';
      }

      for (const [id, group] of room.activeDanceGroups) {
        if (group.participantIds.includes(player.id)) {
          group.participantIds = group.participantIds.filter((pid) => pid !== player.id);
          if (group.participantIds.length === 0) {
            room.activeDanceGroups.delete(id);
          }
        }
      }

      const event: EmoteBroadcastEvent = {
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        emote,
        durationMs: meta.durationMs,
        targetPlayerId: target.id,
        targetName: target.name,
        timestamp: now,
      };
      this.options.onEmote?.(room.code, event);
      return { ok: true, data: event };
    }

    const cdErr = room.interaction.checkCooldown(player.id, 'emote', COOLDOWN_EMOTE_MS, now);
    if (cdErr) return { ok: false, error: cdErr };

    room.interaction.markCooldown(player.id, 'emote', now);
    room.interaction.recordEventId(eventId);

    // Prune expired dance groups
    for (const [id, group] of room.activeDanceGroups) {
      if (group.expiresAt <= now) {
        room.activeDanceGroups.delete(id);
      }
    }

    const isMultiPlayerDance = meta.category === 'couple' || meta.category === 'group';

    if (!isMultiPlayerDance) {
      // Remove player from any active dance group they were previously part of
      for (const [id, group] of room.activeDanceGroups) {
        if (group.participantIds.includes(player.id)) {
          group.participantIds = group.participantIds.filter((pid) => pid !== player.id);
          if (group.participantIds.length === 0) {
            room.activeDanceGroups.delete(id);
          }
        }
      }

      const event: EmoteBroadcastEvent = {
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        emote,
        durationMs: meta.durationMs,
        timestamp: now,
      };
      this.options.onEmote?.(room.code, event);
      return { ok: true, data: event };
    }

    // Joining an existing couple/group dance
    if (joinGroupId) {
      const existing = room.activeDanceGroups.get(joinGroupId);
      if (!existing || existing.expiresAt <= now) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'That dance already ended.' } };
      }
      if (!existing.participantIds.includes(player.id)) {
        if (existing.participantIds.length >= existing.maxParticipants) {
          return { ok: false, error: { code: 'ALREADY_DONE', message: 'That dance is already full.' } };
        }
        // Detach player from any other active group first
        for (const [id, group] of room.activeDanceGroups) {
          if (id !== existing.id && group.participantIds.includes(player.id)) {
            group.participantIds = group.participantIds.filter((pid) => pid !== player.id);
            if (group.participantIds.length === 0) {
              room.activeDanceGroups.delete(id);
            }
          }
        }
        existing.participantIds.push(player.id);
      }
      const event: EmoteBroadcastEvent = {
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        emote: existing.emote,
        durationMs: Math.max(1500, existing.expiresAt - now),
        groupId: existing.id,
        participantIds: [...existing.participantIds],
        timestamp: now,
      };
      this.options.onEmote?.(room.code, event);
      return { ok: true, data: event };
    }

    // Starting a new couple or group dance — friends are NOT auto-pulled; they opt in via Join Dance!
    const maxParticipants = meta.maxParticipants ?? (meta.category === 'couple' ? 2 : 4);
    void INTERACTION_RANGE_COUPLE_DANCE;
    void INTERACTION_RANGE_GROUP_DANCE;

    const participantIds = [player.id];

    // Detach initiator from any prior dance group
    for (const [id, group] of room.activeDanceGroups) {
      group.participantIds = group.participantIds.filter((pid) => !participantIds.includes(pid));
      if (group.participantIds.length === 0) {
        room.activeDanceGroups.delete(id);
      }
    }

    const groupId = `dnc_${crypto.randomBytes(4).toString('hex')}`;
    room.activeDanceGroups.set(groupId, {
      id: groupId,
      emote,
      initiatorId: player.id,
      participantIds: [...participantIds],
      startedAt: now,
      expiresAt: now + meta.durationMs,
      maxParticipants,
    });

    const event: EmoteBroadcastEvent = {
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      emote,
      durationMs: meta.durationMs,
      groupId,
      participantIds,
      timestamp: now,
    };
    this.options.onEmote?.(room.code, event);
    return { ok: true, data: event };
  }

  cancelEmote(socketId: string): RoomActionResult<{ cancelled: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    for (const [id, group] of room.activeDanceGroups) {
      if (group.participantIds.includes(player.id)) {
        group.participantIds = group.participantIds.filter((pid) => pid !== player.id);
        if (group.participantIds.length === 0) {
          room.activeDanceGroups.delete(id);
        }
      }
    }

    this.options.onEmoteCancelled?.(room.code, {
      roomCode: room.code,
      playerId: player.id,
      timestamp: now,
    });
    return { ok: true, data: { cancelled: true } };
  }

  enqueueInput(socketId: string, input: PlayerInput): boolean {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return false;
    }

    const room = this.rooms.get(binding.roomCode);
    if (!room || room.phase !== 'active') {
      return false;
    }

    const player = room.players.get(binding.playerId);
    const inputState = room.inputQueues.get(binding.playerId);
    if (!player || !inputState || player.connectionStatus !== 'connected') {
      return false;
    }

    if (input.seq <= inputState.lastAcceptedSeq) {
      return false;
    }

    inputState.lastAcceptedSeq = input.seq;
    inputState.lastTimestamp = this.now();

    if (inputState.queue.length >= INPUT_BUFFER_MAX_PER_TICK * 2) {
      inputState.queue.shift();
    }
    inputState.queue.push(input);
    return true;
  }

  tick(dtSeconds: number = 1 / SIMULATION_TICK_RATE): void {
    const clampedDt = Math.min(Math.max(dtSeconds, 0), 0.1);
    const now = this.now();

    for (const room of this.rooms.values()) {
      if (room.phase !== 'active') {
        continue;
      }

      room.tick += 1;
      const bodies: Player[] = [];
      const allConnected: Player[] = [];
      let anyChanged = false;

      // Advance open-fridge chill timer (chills the room after 20s left open).
      const chillUpdate = room.ambiance.updateChill(now);
      if (chillUpdate.changed) {
        anyChanged = true;
        this.options.onAmbianceState?.(room.code, chillUpdate.state);
      }
      if (chillUpdate.activeTransition) {
        this.options.onEvent?.(room.code, {
          type: 'fridge:chill',
          roomCode: room.code,
          active: chillUpdate.active,
          timestamp: now,
        });
      }

      for (const player of room.players.values()) {
        // Expire temporary status effects cleanly.
        if (player.statusEffects.length > 0) {
          const beforeLen = player.statusEffects.length;
          player.statusEffects = player.statusEffects.filter(
            (effect) => effect.durationMs === null || now - effect.startedAt < effect.durationMs,
          );
          if (player.statusEffects.length !== beforeLen) {
            anyChanged = true;
          }
        }

        if (player.connectionStatus !== 'connected') {
          player.velocity = { x: 0, y: 0 };
          player.knockbackVelocity = { x: 0, y: 0 };
          player.slideVelocity = { x: 0, y: 0 };
          player.animationState = 'idle';
          continue;
        }

        const inputState = room.inputQueues.get(player.id);
        if (!inputState) {
          continue;
        }

        const isStunned = typeof player.stunnedUntil === 'number' && now < player.stunnedUntil;
        let processedCount = 0;
        let movedThisTick = false;

        while (inputState.queue.length > 0 && processedCount < INPUT_BUFFER_MAX_PER_TICK) {
          const input = inputState.queue.shift()!;
          if (isStunned) {
            // During the 200ms hit stun or slip-fall, block normal movement control while still
            // acknowledging input sequences so reconciliation never snaps/teleports.
            player.lastProcessedInputSeq = input.seq;
            processedCount++;
            continue;
          }

          if (player.seatId && (Math.abs(input.moveX) > 0.1 || Math.abs(input.moveY) > 0.1)) {
            const seat = findSeatById(player.seatId);
            player.seatId = null;
            player.isSitting = false;
            if (seat) {
              player.position = resolveWorldBounds(
                resolveFurnitureCollisions({ ...seat.exitPosition }, PLAYER_COLLIDER_RADIUS),
                PLAYER_COLLIDER_RADIUS,
              );
            }
            this.options.onSeatUpdated?.(room.code, {
              roomCode: room.code,
              playerId: player.id,
              seatId: null,
              position: { ...player.position },
              facing: player.facing,
            });
            movedThisTick = true;
          }

          if (player.seatId) {
            player.velocity = { x: 0, y: 0 };
            player.animationState = 'idle';
            player.lastProcessedInputSeq = input.seq;
            processedCount++;
            continue;
          }

          const stepDt = Math.min(input.dt, 1 / SIMULATION_TICK_RATE + 0.02);
          const result = stepPlayerMovement(
            player.position,
            player.facing,
            input.moveX,
            input.moveY,
            stepDt > 0 ? stepDt : clampedDt,
            {
              speed: PLAYER_MOVE_SPEED,
              radius: PLAYER_COLLIDER_RADIUS,
            },
          );

          if (
            Math.abs(result.position.x - player.position.x) > 0.01 ||
            Math.abs(result.position.y - player.position.y) > 0.01 ||
            result.facing !== player.facing
          ) {
            movedThisTick = true;
          }

          player.position = result.position;
          player.velocity = result.velocity;
          player.facing = result.facing;
          player.animationState = result.isMoving ? 'walk' : 'idle';
          player.lastProcessedInputSeq = input.seq;
          processedCount++;
        }

        if (isStunned) {
          player.velocity = { x: 0, y: 0 };
          player.animationState = 'idle';
        } else if (processedCount === 0) {
          if (player.velocity.x !== 0 || player.velocity.y !== 0 || player.animationState !== 'idle') {
            player.velocity = { x: 0, y: 0 };
            player.animationState = 'idle';
            anyChanged = true;
          }
        } else if (movedThisTick) {
          anyChanged = true;
        }

        // Apply server-authoritative knockback displacement with geometry collision & damping.
        const kb = player.knockbackVelocity;
        if (kb && (Math.abs(kb.x) > 0.1 || Math.abs(kb.y) > 0.1)) {
          const nextRaw = {
            x: player.position.x + kb.x * clampedDt,
            y: player.position.y + kb.y * clampedDt,
          };
          const afterFurniture = resolveFurnitureCollisions(nextRaw, PLAYER_COLLIDER_RADIUS);
          const afterBounds = resolveWorldBounds(afterFurniture, PLAYER_COLLIDER_RADIUS);
          if (
            Math.abs(afterBounds.x - player.position.x) > 0.01 ||
            Math.abs(afterBounds.y - player.position.y) > 0.01
          ) {
            anyChanged = true;
          }
          player.position = afterBounds;

          const decay = Math.exp(-CAKE_KNOCKBACK_DAMPING * clampedDt);
          const nextKbX = kb.x * decay;
          const nextKbY = kb.y * decay;
          if (Math.hypot(nextKbX, nextKbY) < 4) {
            player.knockbackVelocity = { x: 0, y: 0 };
          } else {
            player.knockbackVelocity = { x: nextKbX, y: nextKbY };
          }
        }

        // Wet-floor drink puddle sliding & slip/fall physics.
        const inSpill =
          !player.seatId && room.drinkSpills.length > 0
            ? isPointInDrinkSpill(player.position, room.drinkSpills, 4)
            : null;
        if (inSpill && !isStunned) {
          const speed = Math.hypot(player.velocity.x, player.velocity.y);
          if (speed > 20) {
            const dirX = player.velocity.x / speed;
            const dirY = player.velocity.y / speed;
            const targetSlideX = dirX * SLIP_SLIDE_SPEED;
            const targetSlideY = dirY * SLIP_SLIDE_SPEED;
            const prevSlide = player.slideVelocity ?? { x: 0, y: 0 };
            const blend = Math.min(1, clampedDt * 5.2);
            player.slideVelocity = {
              x: prevSlide.x + (targetSlideX - prevSlide.x) * blend,
              y: prevSlide.y + (targetSlideY - prevSlide.y) * blend,
            };

            const existingSlide = player.statusEffects.find((e) => e.effectType === EFFECT_SLIDING);
            if (existingSlide) {
              existingSlide.startedAt = now;
              existingSlide.durationMs = 360;
            } else {
              player.statusEffects.push({
                id: `sld_${player.id}`,
                effectType: EFFECT_SLIDING,
                startedAt: now,
                durationMs: 360,
              });
              anyChanged = true;
            }

            if (
              speed > 45 &&
              now >= (player.slipImmunityUntil ?? 0) &&
              Math.random() < SLIP_CHECK_CHANCE_PER_SEC * clampedDt
            ) {
              player.stunnedUntil = now + SLIP_FALL_DURATION_MS;
              player.slipImmunityUntil = now + SLIP_IMMUNITY_MS;
              player.slideVelocity = {
                x: dirX * SLIP_SLIDE_SPEED * 1.15,
                y: dirY * SLIP_SLIDE_SPEED * 1.15,
              };
              player.velocity = { x: 0, y: 0 };
              player.animationState = 'idle';
              player.statusEffects = player.statusEffects.filter(
                (e) => e.effectType !== EFFECT_SLIP_FALL && e.effectType !== EFFECT_SLIDING,
              );
              player.statusEffects.push({
                id: `fall_${crypto.randomBytes(3).toString('hex')}`,
                effectType: EFFECT_SLIP_FALL,
                startedAt: now,
                durationMs: SLIP_FALL_DURATION_MS,
              });
              anyChanged = true;
              this.options.onPlayerSlipped?.(room.code, {
                roomCode: room.code,
                playerId: player.id,
                playerName: player.name,
                position: { ...player.position },
                timestamp: now,
              });
              this.options.onEvent?.(room.code, {
                type: 'player:slipped',
                roomCode: room.code,
                playerId: player.id,
                playerName: player.name,
                timestamp: now,
              });
            }
          }
        }

        const slide = player.slideVelocity;
        if (slide && (Math.abs(slide.x) > 0.5 || Math.abs(slide.y) > 0.5)) {
          const nextRaw = {
            x: player.position.x + slide.x * clampedDt,
            y: player.position.y + slide.y * clampedDt,
          };
          const afterFurniture = resolveFurnitureCollisions(nextRaw, PLAYER_COLLIDER_RADIUS);
          const afterBounds = resolveWorldBounds(afterFurniture, PLAYER_COLLIDER_RADIUS);
          if (
            Math.abs(afterBounds.x - player.position.x) > 0.01 ||
            Math.abs(afterBounds.y - player.position.y) > 0.01
          ) {
            anyChanged = true;
          }
          player.position = afterBounds;

          const damping = inSpill ? SLIP_SLIDE_WET_DAMPING : SLIP_SLIDE_DRY_DAMPING;
          const decay = Math.exp(-damping * clampedDt);
          const nextSlideX = slide.x * decay;
          const nextSlideY = slide.y * decay;
          if (Math.hypot(nextSlideX, nextSlideY) < 6) {
            player.slideVelocity = { x: 0, y: 0 };
          } else {
            player.slideVelocity = { x: nextSlideX, y: nextSlideY };
          }
        }

        allConnected.push(player);
        if (!player.seatId) {
          bodies.push(player);
        }
      }

      // Prune expired wet-floor drink spills.
      if (room.drinkSpills.length > 0) {
        const beforeSpills = room.drinkSpills.length;
        room.drinkSpills = room.drinkSpills.filter((spill) => spill.expiresAt > now);
        if (room.drinkSpills.length !== beforeSpills) {
          anyChanged = true;
        }
      }

      if (bodies.length > 1) {
        const before = bodies.map((p) => ({ x: p.position.x, y: p.position.y }));
        resolvePlayerCollisions(bodies, PLAYER_COLLIDER_RADIUS);
        for (let i = 0; i < bodies.length; i++) {
          if (
            Math.abs(bodies[i].position.x - before[i].x) > 0.01 ||
            Math.abs(bodies[i].position.y - before[i].y) > 0.01
          ) {
            anyChanged = true;
          }
        }
      }

      // Advance authoritative cake-ball / cake / slice projectiles and floor splats.
      if (room.projectiles.hasActive() || room.projectiles.hasSplats()) {
        const balloonItems = room.balloons.getSnapshot().items;
        const projStep = room.projectiles.step(room.code, allConnected, clampedDt, now, balloonItems);
        if (projStep.changed || projStep.splatsChanged) {
          anyChanged = true;
        }
        for (let i = 0; i < projStep.newSplats.length; i++) {
          this.options.onCakeSplat?.(room.code, projStep.newSplats[i]);
        }
        if (projStep.balloonHits.length > 0) {
          const birthdayBoy = this.findBirthdayBoy(room);
          for (let i = 0; i < projStep.balloonHits.length; i++) {
            const bHit = projStep.balloonHits[i];
            const owner = room.players.get(bHit.ownerId);
            if (!owner) continue;
            const popResult = room.balloons.pop(bHit.balloonId, owner, birthdayBoy, now);
            if (!popResult.ok) continue;

            const poppedEvent: BalloonPoppedEvent = {
              roomCode: room.code,
              balloonId: popResult.data.balloon.id,
              index: popResult.data.balloon.index,
              position: popResult.data.balloon.position,
              color: popResult.data.balloon.color,
              poppedByPlayerId: owner.id,
              poppedByName: owner.name,
              containedKey: popResult.data.containedKey,
              keyHolderId: popResult.data.keyHolderId,
              keyPendingForBirthdayBoy: popResult.data.keyPendingForBirthdayBoy,
              balloons: popResult.data.snapshot,
              timestamp: now,
            };
            this.options.onBalloonPopped?.(room.code, poppedEvent);
            this.options.onEvent?.(room.code, {
              type: 'balloon:popped',
              roomCode: room.code,
              playerName: owner.name,
              containedKey: popResult.data.containedKey,
              timestamp: now,
            });
            anyChanged = true;
          }
        }
        for (let i = 0; i < projStep.hits.length; i++) {
          const hit = projStep.hits[i];
          this.options.onCakeBallHit?.(room.code, hit);
          this.options.onEvent?.(room.code, {
            type: 'cake:hit',
            roomCode: room.code,
            fromName: hit.attackerName,
            toName: hit.targetName,
            timestamp: now,
          });
        }
      }

      // Advance Spin-the-Bottle animation & reveal tag when it stops.
      const bottleTick = room.bottle.tick(now);
      if (bottleTick.landed) {
        const landed = bottleTick.landed;
        for (const p of room.players.values()) {
          p.statusEffects = p.statusEffects.filter((e) => e.effectType !== EFFECT_BOTTLE_TAGGED);
        }
        if (landed.taggedPlayerId) {
          const targetPlayer = room.players.get(landed.taggedPlayerId);
          if (targetPlayer) {
            targetPlayer.statusEffects.push({
              id: `bottle_tag_${now}`,
              effectType: EFFECT_BOTTLE_TAGGED,
              startedAt: now,
              durationMs: BOTTLE_TAG_DURATION_MS,
              metadata: { label: BOTTLE_TAG_LABEL },
            });
          }
        }
        const landedEvent: BottleLandedEvent = {
          roomCode: room.code,
          bottle: landed.state,
          taggedPlayerId: landed.taggedPlayerId,
          taggedPlayerName: landed.taggedPlayerName,
          selectedSeatId: landed.selectedSeatId,
          tagLabel: BOTTLE_TAG_LABEL,
          spunByName: landed.spunByName,
          timestamp: now,
        };
        this.options.onBottleState?.(room.code, landed.state);
        this.options.onBottleLanded?.(room.code, landedEvent);
        this.options.onEvent?.(room.code, {
          type: 'bottle:landed',
          roomCode: room.code,
          taggedPlayerId: landed.taggedPlayerId,
          taggedPlayerName: landed.taggedPlayerName,
          tagLabel: BOTTLE_TAG_LABEL,
          spunByName: landed.spunByName,
          timestamp: now,
        });
        anyChanged = true;
      } else if (bottleTick.expired) {
        this.options.onBottleState?.(room.code, room.bottle.getState());
        anyChanged = true;
      }

      // Advance DJ & Waitress staff NPCs (patrols, dining table service, speech bubbles).
      if (room.staff.tick(clampedDt, now, room.players, room.dj.getState().isPlaying)) {
        anyChanged = true;
      }

      if (anyChanged) {
        room.dirty = true;
      }
    }
  }

  collectDirtySnapshots(): RoomSnapshot[] {
    const snapshots: RoomSnapshot[] = [];
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (!room.dirty) {
        continue;
      }
      room.dirty = false;
      snapshots.push(toRoomSnapshot(room, now));
    }
    return snapshots;
  }

  getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(roomCode.trim().toUpperCase());
  }

  getRoomSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? toRoomSnapshot(room, this.now()) : null;
  }

  /** Test helper exposing secret key balloon ID solely to verify privacy protections. */
  getSecretKeyBalloonIdForTest(roomCode: string): string | null {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? room.balloons.getSecretKeyBalloonIdForTest() : null;
  }

  getSocketBinding(socketId: string): { roomCode: string; playerId: string } | undefined {
    return this.socketToPlayer.get(socketId);
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  destroy(): void {
    for (const room of this.rooms.values()) {
      for (const timer of room.disconnectTimers.values()) {
        clearTimeout(timer);
      }
      room.disconnectTimers.clear();
      room.interaction.clear();
      room.projectiles.clear();
    }
    this.rooms.clear();
    this.socketToPlayer.clear();
    this.playerToSocket.clear();
    this.sessionsByTokenHash.clear();
    this.playerTokenHashKey.clear();
  }
}
