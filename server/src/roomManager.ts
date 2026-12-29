import crypto from 'node:crypto';
import {
  BIRTHDAY_BOY_COLOR,
  CAKE_KNOCKBACK_DAMPING,
  COOLDOWN_BALLOON_POP_MS,
  COOLDOWN_CAKE_ACTION_MS,
  COOLDOWN_DJ_MS,
  COOLDOWN_EMOTE_MS,
  COOLDOWN_GIFT_MS,
  COOLDOWN_THROW_MS,
  COOLDOWN_AMBIANCE_MS,
  COOLDOWN_FRIDGE_MS,
  COOLDOWN_TV_MS,
  EMOTE_META,
  FRIEND_COLORS,
  INPUT_BUFFER_MAX_PER_TICK,
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_COUPLE_DANCE,
  INTERACTION_RANGE_GROUP_DANCE,
  INTERACTION_RANGE_PLAYER,
  ITEM_TYPE_FRESH_CAKE,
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
  findNearestSeat,
  findSeatById,
  getHeldSliceId,
  hasFreshCake,
  isCakeTableOccupied,
  isNearFridge,
  isNearZone,
  isWithinRange,
  resolveFurnitureCollisions,
  resolvePlayerCollisions,
  resolveWorldBounds,
  stepPlayerMovement,
  type AmbianceAction,
  type AmbianceState,
  type BalloonPoppedEvent,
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
  type EmoteBroadcastEvent,
  type FacingDirection,
  type GameEvent,
  type GiftOpenedEvent,
  type GiftSummary,
  type InfestedCakeFxEvent,
  type InfestedCakeLobbySnapshot,
  type InfestedCakeMatchSnapshot,
  type LightingMode,
  type LobbyStatus,
  type MemeAudioEvent,
  type PartyEmote,
  type PartyFinaleEvent,
  type Player,
  type PlayerInput,
  type PlayerRole,
  type PlayerSnapshot,
  type Room,
  type RoomActionResult,
  type RoomSnapshot,
  type SessionJoinedData,
  type SurvivorAbility,
  type TeasingEmote,
  type TvAction,
  type TvState,
  type Vec2,
} from '@shared/index.ts';
import { InfestedCakeMatch } from './minigames/index.ts';
import {
  AmbianceSystem,
  BalloonSystem,
  CakeSystem,
  DjSystem,
  GiftSystem,
  InteractionSystem,
  ProjectileSystem,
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
  infestedCake: InfestedCakeMatch;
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
  onFinale?: (roomCode: string, event: PartyFinaleEvent) => void;
  onMiniGameLobby?: (roomCode: string, lobby: InfestedCakeLobbySnapshot | null) => void;
  onMiniGameSnapshot?: (
    roomCode: string,
    snapshot: InfestedCakeMatchSnapshot | null,
    participantIds: string[],
  ) => void;
  onMiniGameMemeAudio?: (roomCode: string, event: MemeAudioEvent, participantIds: string[]) => void;
  onMiniGameFx?: (roomCode: string, event: InfestedCakeFxEvent, participantIds: string[]) => void;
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
      infestedCake: new InfestedCakeMatch({
        now: this.now,
        onLobbyChange: (lobby) => {
          this.options.onMiniGameLobby?.(code, lobby);
        },
        onSnapshot: (snapshot, participantIds) => {
          this.options.onMiniGameSnapshot?.(code, snapshot, participantIds);
        },
        onMemeAudio: (event, participantIds) => {
          this.options.onMiniGameMemeAudio?.(code, event, participantIds);
        },
        onFx: (event, participantIds) => {
          this.options.onMiniGameFx?.(code, event, participantIds);
        },
        onRestorePlayers: (restorations) => {
          const targetRoom = this.rooms.get(code);
          if (!targetRoom) return;
          for (const { playerId, saved } of restorations) {
            const p = targetRoom.players.get(playerId);
            if (!p) continue;
            p.position = { ...saved.position };
            p.facing = saved.facing;
            p.seatId = saved.seatId;
            p.isSitting = Boolean(saved.seatId);
            p.velocity = { x: 0, y: 0 };
            p.animationState = 'idle';
          }
          targetRoom.dirty = true;
          this.pushImmediateSnapshot(targetRoom, this.now());
        },
      }),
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

    const hasBirthdayBoy = this.countRole(room, 'birthday_boy') > 0;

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
    } else {
      // Total friend limit is removed: any number of friends can join the party room.
      assignedRole = 'friend';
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
    room.infestedCake.handleReconnect(player.id);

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
    room.infestedCake.handleDisconnect(player.id);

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
    room.cake.releaseSliceHeldBy(playerId);
    room.infestedCake.handlePermanentLeave(playerId);
    room.interaction.clearPlayer(playerId);
    room.players.delete(playerId);
    room.inputQueues.delete(playerId);
    this.playerToSocket.delete(playerId);
    this.revokePlayerSession(playerId);

    const now = this.now();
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
    room.cake.releaseSliceHeldBy(binding.playerId);
    room.infestedCake.handlePermanentLeave(binding.playerId);
    room.interaction.clearPlayer(binding.playerId);
    room.players.delete(binding.playerId);
    room.inputQueues.delete(binding.playerId);
    this.revokePlayerSession(binding.playerId);

    const now = this.now();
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
      room.infestedCake.clearToIdle();
      this.rooms.delete(roomCode);
      return true;
    }
    return false;
  }

  // === v0.2 / v0.3 / v1.0 GAMEPLAY ACTIONS ===

  controlDj(
    socketId: string,
    action: DjAction,
    eventId?: string,
    trackId?: string,
    lightingMode?: LightingMode,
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

    const result = room.dj.applyAction(action, player.name, now, trackId, lightingMode);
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
    room.interaction.markCooldown(player.id, 'cake_unlock', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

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

    room.interaction.markCooldown(player.id, 'cake_cut', now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;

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
      room.dirty = true;
      const event = {
        roomCode: room.code,
        playerId: player.id,
        seatId: null,
        position: { ...player.position },
        facing: player.facing,
      };
      this.options.onSeatUpdated?.(room.code, event);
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
    player.animationState = 'idle';
    room.dirty = true;
    const event = {
      roomCode: room.code,
      playerId: player.id,
      seatId: seat.id,
      position: { ...player.position },
      facing: player.facing,
    };
    this.options.onSeatUpdated?.(room.code, event);
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: { seatId: seat.id, position: event.position, facing: event.facing } };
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
  ): RoomActionResult<EmoteBroadcastEvent> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();

    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Duplicate emote ignored.' } };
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

    const meta = EMOTE_META[emote];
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

    if (room.infestedCake.isPlayerInArena(player.id)) {
      return room.infestedCake.enqueueInput(player.id, input);
    }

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
          player.animationState = 'idle';
          continue;
        }

        // Players inside the Infested Cake arena are simulated separately.
        if (room.infestedCake.isPlayerInArena(player.id)) {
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
            // During the 200ms hit stun, block normal movement control while still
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

        allConnected.push(player);
        if (!player.seatId) {
          bodies.push(player);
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

      if (anyChanged) {
        room.dirty = true;
      }

      room.infestedCake.tick(clampedDt, room.players);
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

  // === MINI-GAME: INFESTED CAKE ===

  getSocketIdsForPlayers(playerIds: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of playerIds) {
      const sid = this.playerToSocket.get(id);
      if (sid) out.push(sid);
    }
    return out;
  }

  getMiniGameLobby(roomCode: string): InfestedCakeLobbySnapshot | null {
    return this.rooms.get(roomCode.trim().toUpperCase())?.infestedCake.getLobbySnapshot() ?? null;
  }

  getMiniGameSnapshot(roomCode: string): InfestedCakeMatchSnapshot | null {
    return this.rooms.get(roomCode.trim().toUpperCase())?.infestedCake.getMatchSnapshot() ?? null;
  }

  openMiniGameLobby(socketId: string): RoomActionResult<InfestedCakeLobbySnapshot> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.openLobby(ctx.player);
  }

  joinMiniGameLobby(socketId: string): RoomActionResult<InfestedCakeLobbySnapshot> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.joinLobby(ctx.player);
  }

  leaveMiniGameLobby(socketId: string): RoomActionResult<InfestedCakeLobbySnapshot | null> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.leaveLobby(ctx.player.id);
  }

  selectMiniGameAbility(
    socketId: string,
    ability: SurvivorAbility,
  ): RoomActionResult<InfestedCakeLobbySnapshot> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.selectAbility(ctx.player.id, ability);
  }

  startMiniGame(socketId: string): RoomActionResult<InfestedCakeMatchSnapshot> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.startMatch(ctx.player.id, ctx.room.players);
  }

  cancelMiniGameLobby(socketId: string): RoomActionResult<{ cancelled: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.cancelLobby(ctx.player.id);
  }

  miniGameThrow(socketId: string, aimX?: number, aimY?: number): RoomActionResult<{ thrown: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.performThrow(ctx.player.id, aimX, aimY);
  }

  miniGameInteract(socketId: string): RoomActionResult<{ action: string }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.performInteract(ctx.player.id);
  }

  miniGameRevive(
    socketId: string,
    active: boolean,
    targetId?: string,
  ): RoomActionResult<{ reviving: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.setReviveHold(ctx.player.id, active, targetId);
  }

  miniGameAbility(socketId: string): RoomActionResult<{ used: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.useAbility(ctx.player.id);
  }

  miniGameEmote(socketId: string, emote: TeasingEmote): RoomActionResult<{ emote: TeasingEmote }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.sendEmote(ctx.player.id, emote);
  }

  miniGamePlayAgain(socketId: string): RoomActionResult<InfestedCakeLobbySnapshot> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.playAgain(ctx.player.id, ctx.room.players);
  }

  miniGameReturnToParty(socketId: string): RoomActionResult<{ returned: boolean }> {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    return ctx.room.infestedCake.returnToParty(ctx.player.id);
  }

  destroy(): void {
    for (const room of this.rooms.values()) {
      for (const timer of room.disconnectTimers.values()) {
        clearTimeout(timer);
      }
      room.disconnectTimers.clear();
      room.interaction.clear();
      room.projectiles.clear();
      room.infestedCake.clearToIdle();
    }
    this.rooms.clear();
    this.socketToPlayer.clear();
    this.playerToSocket.clear();
    this.sessionsByTokenHash.clear();
    this.playerTokenHashKey.clear();
  }
}
