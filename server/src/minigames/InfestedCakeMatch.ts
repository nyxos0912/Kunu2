import crypto from 'node:crypto';
import {
  IC_AIM_ASSIST_HALF_ANGLE_RAD,
  IC_AIM_ASSIST_RANGE,
  IC_ARENA_COLLIDERS,
  IC_BB_MOVE_SPEED,
  IC_BB_RECONNECT_GRACE_MS,
  IC_BB_SPAWN,
  IC_BB_STUN_IMMUNITY_MS,
  IC_BB_STUN_MS,
  IC_CAKE_BALL_COOLDOWN_MS,
  IC_CAKE_BALL_HIT_RADIUS,
  IC_CAKE_BALL_LIFETIME_MS,
  IC_CAKE_BALL_RADIUS,
  IC_CAKE_BALL_SPEED,
  IC_CONFETTI_INTERRUPT_MS,
  IC_CONFETTI_RANGE,
  IC_COUNTDOWN_MS,
  IC_DECOY_DURATION_MS,
  IC_DOWNED_TIMEOUT_MS,
  IC_FRIEND_MOVE_SPEED,
  IC_FRIEND_SPAWNS,
  IC_FROSTING_PUDDLE_MS,
  IC_FROSTING_RADIUS,
  IC_FROSTING_SLOW_FACTOR,
  IC_FROSTING_SLOW_MS,
  IC_HEAD_START_MS,
  IC_HIDING_SPOTS,
  IC_HIDE_COOLDOWN_MS,
  IC_HIDE_INTERACT_RANGE,
  IC_HIDE_MAX_MS,
  IC_INVESTIGATE_RANGE,
  IC_JOIN_WINDOW_MS,
  IC_MATCH_DURATION_MS,
  IC_MAX_PLAYERS,
  IC_MAX_REVIVES,
  IC_MIN_PLAYERS,
  IC_PICKUP_RANGE,
  IC_PICKUP_RESPAWN_MS,
  IC_PICKUP_SPAWNS,
  IC_PLAYABLE_BOUNDS,
  IC_PLAYER_RADIUS,
  IC_POST_REVIVE_PROTECT_MS,
  IC_REVIVE_HOLD_MS,
  IC_REVIVE_RANGE,
  IC_TEASE_COOLDOWN_MS,
  IC_TEASE_DISPLAY_MS,
  IC_THROWABLE_HIT_RADIUS,
  IC_THROWABLE_LIFETIME_MS,
  IC_THROWABLE_RADIUS,
  IC_THROWABLE_SPEED,
  resolvePlayerCollisions,
  stepPlayerMovement,
  type FacingDirection,
  type HidingSpotKind,
  type InfestedCakeConfettiBurst,
  type InfestedCakeDecoy,
  type InfestedCakeFrostingPuddle,
  type InfestedCakeFxEvent,
  type InfestedCakeLobbyPlayer,
  type InfestedCakeLobbySnapshot,
  type InfestedCakeMatchSnapshot,
  type InfestedCakePhase,
  type InfestedCakeStats,
  type InfestedCakeWinner,
  type MemeAudioEvent,
  type Player,
  type PlayerInput,
  type PlayerRole,
  type RoomActionResult,
  type SurvivorAbility,
  type SurvivorLifeState,
  type TeasingEmote,
  type ThrowableKind,
  type Vec2,
} from '@shared/index.ts';
import { MemeAudioSelector } from './MemeAudioSelector.ts';

export interface SavedPartyState {
  position: Vec2;
  facing: FacingDirection;
  seatId: string | null;
}

interface IcParticipant {
  playerId: string;
  name: string;
  role: PlayerRole;
  color: string;
  ability: SurvivorAbility;
  abilityUsed: boolean;
  connected: boolean;
  savedPartyState: SavedPartyState | null;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: 'idle' | 'walk';
  inputQueue: PlayerInput[];
  lastAcceptedSeq: number;
  lifeState: SurvivorLifeState;
  revivesUsed: number;
  downedAt: number | null;
  downedExpiresAt: number | null;
  reviveProgressMs: number;
  rescuerId: string | null;
  revivingTargetId: string | null;
  protectedUntil: number;
  hidingSpotId: string | null;
  hideEndsAt: number | null;
  hideCooldownUntil: number;
  carriedThrowable: ThrowableKind | null;
  throwCooldownUntil: number;
  stunnedUntil: number;
  stunImmunityUntil: number;
  slowedUntil: number;
  throwInterruptUntil: number;
  activeEmote: TeasingEmote | null;
  emoteExpiresAt: number | null;
  emoteCooldownUntil: number;
  hitFlashUntil: number;
}

interface IcProjectile {
  id: string;
  ownerId: string;
  kind: 'cake_ball' | ThrowableKind;
  position: Vec2;
  velocity: Vec2;
  radius: number;
  createdAt: number;
  expiresAt: number;
}

interface IcPickup {
  id: string;
  kind: ThrowableKind;
  position: Vec2;
  available: boolean;
  respawnAt: number | null;
}

interface IcHidingSpot {
  id: string;
  label: string;
  kind: HidingSpotKind;
  position: Vec2;
  occupiedById: string | null;
  investigatedUntil: number;
}

export interface InfestedCakeCallbacks {
  onLobbyChange?: (lobby: InfestedCakeLobbySnapshot | null) => void;
  onSnapshot?: (snapshot: InfestedCakeMatchSnapshot | null, participantIds: string[]) => void;
  onMemeAudio?: (event: MemeAudioEvent, participantIds: string[]) => void;
  onFx?: (event: InfestedCakeFxEvent, participantIds: string[]) => void;
  onRestorePlayers?: (restorations: Array<{ playerId: string; saved: SavedPartyState }>) => void;
  memeSelector?: MemeAudioSelector;
  now?: () => number;
}

function facingToVector(facing: FacingDirection): Vec2 {
  switch (facing) {
    case 'up':
      return { x: 0, y: -1 };
    case 'down':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

function normalizeVec(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len <= 0.0001) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

function segmentHitsRect(p1: Vec2, p2: Vec2, rect: { x: number; y: number; width: number; height: number }): boolean {
  // Fast sampled test along projectile step prevents wall tunneling.
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = p1.x + (p2.x - p1.x) * t;
    const y = p1.y + (p2.y - p1.y) * t;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return true;
    }
  }
  return false;
}

export class InfestedCakeMatch {
  private matchId = '';
  private phase: InfestedCakePhase | null = null;
  private hostId: string | null = null;
  private joinDeadlineAt: number | null = null;
  private countdownEndsAt: number | null = null;
  private activeStartedAt: number | null = null;
  private bbReleaseAt: number | null = null;
  private matchEndsAt: number | null = null;
  private bbDisconnectDeadlineAt: number | null = null;
  private cancelReason: string | null = null;

  private participants = new Map<string, IcParticipant>();
  private projectiles: IcProjectile[] = [];
  private pickups: IcPickup[] = [];
  private hidingSpots: IcHidingSpot[] = [];
  private frostingPuddles: InfestedCakeFrostingPuddle[] = [];
  private decoys: InfestedCakeDecoy[] = [];
  private confettiBursts: InfestedCakeConfettiBurst[] = [];

  private cakeHits = 0;
  private throwsAgainstBb = 0;
  private revivalsCompleted = 0;
  private playersEliminated = 0;
  private stats: InfestedCakeStats | null = null;

  private dirty = false;
  private lastSnapshotEmitAt = 0;
  private readonly memeSelector: MemeAudioSelector;
  private readonly callbacks: InfestedCakeCallbacks;
  private readonly now: () => number;

  constructor(callbacks: InfestedCakeCallbacks = {}) {
    this.callbacks = callbacks;
    this.memeSelector = callbacks.memeSelector ?? new MemeAudioSelector();
    this.now = callbacks.now ?? (() => Date.now());
    this.initArenaObjects();
  }

  private initArenaObjects(): void {
    this.pickups = IC_PICKUP_SPAWNS.map((s) => ({
      id: s.id,
      kind: s.kind,
      position: { ...s.position },
      available: true,
      respawnAt: null,
    }));
    this.hidingSpots = IC_HIDING_SPOTS.map((h) => ({
      id: h.id,
      label: h.label,
      kind: h.kind,
      position: { ...h.position },
      occupiedById: null,
      investigatedUntil: 0,
    }));
    this.projectiles = [];
    this.frostingPuddles = [];
    this.decoys = [];
    this.confettiBursts = [];
  }

  private resetParticipantForMatch(p: IcParticipant, friendSpawnIdx: number): void {
    const spawn =
      p.role === 'birthday_boy'
        ? { ...IC_BB_SPAWN }
        : { ...IC_FRIEND_SPAWNS[friendSpawnIdx % IC_FRIEND_SPAWNS.length] };
    p.position = spawn;
    p.velocity = { x: 0, y: 0 };
    p.facing = p.role === 'birthday_boy' ? 'down' : 'right';
    p.animationState = 'idle';
    p.inputQueue = [];
    p.lastAcceptedSeq = 0;
    p.lifeState = 'alive';
    p.revivesUsed = 0;
    p.downedAt = null;
    p.downedExpiresAt = null;
    p.reviveProgressMs = 0;
    p.rescuerId = null;
    p.revivingTargetId = null;
    p.protectedUntil = 0;
    p.hidingSpotId = null;
    p.hideEndsAt = null;
    p.hideCooldownUntil = 0;
    p.carriedThrowable = null;
    p.throwCooldownUntil = 0;
    p.stunnedUntil = 0;
    p.stunImmunityUntil = 0;
    p.slowedUntil = 0;
    p.throwInterruptUntil = 0;
    p.activeEmote = null;
    p.emoteExpiresAt = null;
    p.emoteCooldownUntil = 0;
    p.hitFlashUntil = 0;
    p.abilityUsed = false;
  }

  private createParticipant(player: Player): IcParticipant {
    return {
      playerId: player.id,
      name: player.name,
      role: player.role,
      color: player.color,
      ability: 'frosting_trap',
      abilityUsed: false,
      connected: player.connectionStatus === 'connected',
      savedPartyState: null,
      position: { ...IC_BB_SPAWN },
      velocity: { x: 0, y: 0 },
      facing: 'down',
      animationState: 'idle',
      inputQueue: [],
      lastAcceptedSeq: 0,
      lifeState: 'alive',
      revivesUsed: 0,
      downedAt: null,
      downedExpiresAt: null,
      reviveProgressMs: 0,
      rescuerId: null,
      revivingTargetId: null,
      protectedUntil: 0,
      hidingSpotId: null,
      hideEndsAt: null,
      hideCooldownUntil: 0,
      carriedThrowable: null,
      throwCooldownUntil: 0,
      stunnedUntil: 0,
      stunImmunityUntil: 0,
      slowedUntil: 0,
      throwInterruptUntil: 0,
      activeEmote: null,
      emoteExpiresAt: null,
      emoteCooldownUntil: 0,
      hitFlashUntil: 0,
    };
  }

  getPhase(): InfestedCakePhase | null {
    return this.phase;
  }

  hasParticipant(playerId: string): boolean {
    return this.participants.has(playerId);
  }

  isPlayerInArena(playerId: string): boolean {
    if (!this.participants.has(playerId)) return false;
    return this.phase === 'COUNTDOWN' || this.phase === 'ACTIVE' || this.phase === 'FINISHED';
  }

  getParticipantIds(): string[] {
    return Array.from(this.participants.keys());
  }

  private hasBirthdayBoy(): boolean {
    for (const p of this.participants.values()) {
      if (p.role === 'birthday_boy') return true;
    }
    return false;
  }

  private findBirthdayBoy(): IcParticipant | undefined {
    for (const p of this.participants.values()) {
      if (p.role === 'birthday_boy') return p;
    }
    return undefined;
  }

  private canStartMatch(): boolean {
    return this.participants.size >= IC_MIN_PLAYERS && this.participants.size <= IC_MAX_PLAYERS && this.hasBirthdayBoy();
  }

  getLobbySnapshot(): InfestedCakeLobbySnapshot | null {
    if (this.phase === null || (this.phase !== 'WAITING' && this.phase !== 'COUNTDOWN')) {
      return null;
    }
    const players: InfestedCakeLobbyPlayer[] = Array.from(this.participants.values()).map((p) => ({
      playerId: p.playerId,
      name: p.name,
      role: p.role,
      color: p.color,
      isHost: p.playerId === this.hostId,
      ability: p.ability,
      connected: p.connected,
    }));
    return {
      miniGameId: 'infested_cake',
      phase: this.phase,
      hostId: this.hostId,
      joinDeadlineAt: this.joinDeadlineAt,
      countdownEndsAt: this.countdownEndsAt,
      players,
      minPlayers: IC_MIN_PLAYERS,
      maxPlayers: IC_MAX_PLAYERS,
      hasBirthdayBoy: this.hasBirthdayBoy(),
      canStart: this.canStartMatch(),
      cancelReason: this.cancelReason,
    };
  }

  getMatchSnapshot(serverTime: number = this.now()): InfestedCakeMatchSnapshot | null {
    if (!this.phase || this.phase === 'WAITING') {
      return null;
    }
    const bbReleased = this.bbReleaseAt !== null && serverTime >= this.bbReleaseAt;
    return {
      matchId: this.matchId,
      phase: this.phase,
      serverTime,
      hostId: this.hostId,
      joinDeadlineAt: this.joinDeadlineAt,
      countdownEndsAt: this.countdownEndsAt,
      activeStartedAt: this.activeStartedAt,
      bbReleaseAt: this.bbReleaseAt,
      matchEndsAt: this.matchEndsAt,
      bbReleased,
      bbDisconnectDeadlineAt: this.bbDisconnectDeadlineAt,
      players: Array.from(this.participants.values()).map((p) => ({
        playerId: p.playerId,
        name: p.name,
        role: p.role,
        color: p.color,
        position: { x: Math.round(p.position.x * 100) / 100, y: Math.round(p.position.y * 100) / 100 },
        velocity: { x: Math.round(p.velocity.x * 100) / 100, y: Math.round(p.velocity.y * 100) / 100 },
        facing: p.facing,
        animationState: p.animationState,
        connected: p.connected,
        lifeState: p.lifeState,
        revivesUsed: p.revivesUsed,
        maxRevives: IC_MAX_REVIVES,
        downedAt: p.downedAt,
        downedExpiresAt: p.downedExpiresAt,
        reviveProgress: Math.min(1, Math.max(0, p.reviveProgressMs / IC_REVIVE_HOLD_MS)),
        rescuerId: p.rescuerId,
        protectedUntil: p.protectedUntil,
        hidingSpotId: p.hidingSpotId,
        hideEndsAt: p.hideEndsAt,
        hideCooldownUntil: p.hideCooldownUntil,
        carriedThrowable: p.carriedThrowable,
        ability: p.ability,
        abilityUsed: p.abilityUsed,
        throwCooldownUntil: p.throwCooldownUntil,
        stunnedUntil: p.stunnedUntil,
        stunImmunityUntil: p.stunImmunityUntil,
        slowedUntil: p.slowedUntil,
        throwInterruptUntil: p.throwInterruptUntil,
        activeEmote: p.activeEmote,
        emoteExpiresAt: p.emoteExpiresAt,
        emoteCooldownUntil: p.emoteCooldownUntil,
        hitFlashUntil: p.hitFlashUntil,
      })),
      projectiles: this.projectiles.map((proj) => ({
        id: proj.id,
        ownerId: proj.ownerId,
        kind: proj.kind,
        position: { x: Math.round(proj.position.x * 100) / 100, y: Math.round(proj.position.y * 100) / 100 },
        velocity: { x: Math.round(proj.velocity.x * 100) / 100, y: Math.round(proj.velocity.y * 100) / 100 },
        radius: proj.radius,
      })),
      pickups: this.pickups.map((pk) => ({
        id: pk.id,
        kind: pk.kind,
        position: { ...pk.position },
        available: pk.available,
        respawnAt: pk.respawnAt,
      })),
      hidingSpots: this.hidingSpots.map((h) => ({
        id: h.id,
        label: h.label,
        kind: h.kind,
        position: { ...h.position },
        occupiedById: h.occupiedById,
        investigatedUntil: h.investigatedUntil,
      })),
      frostingPuddles: this.frostingPuddles.map((f) => ({ ...f, position: { ...f.position } })),
      decoys: this.decoys.map((d) => ({ ...d, position: { ...d.position } })),
      confettiBursts: this.confettiBursts.map((c) => ({ ...c, position: { ...c.position } })),
      stats: this.stats ? { ...this.stats } : null,
      cancelReason: this.cancelReason,
    };
  }

  private emitLobby(): void {
    this.callbacks.onLobbyChange?.(this.getLobbySnapshot());
  }

  private emitMatchSnapshot(now: number, force = false): void {
    if (!this.phase || this.phase === 'WAITING') return;
    if (!force && now - this.lastSnapshotEmitAt < 48) return;
    this.lastSnapshotEmitAt = now;
    this.dirty = false;
    this.callbacks.onSnapshot?.(this.getMatchSnapshot(now), this.getParticipantIds());
  }

  private emitFx(fx: InfestedCakeFxEvent): void {
    this.callbacks.onFx?.(fx, this.getParticipantIds());
  }

  // === LOBBY ACTIONS ===

  openLobby(player: Player): RoomActionResult<InfestedCakeLobbySnapshot> {
    if (this.phase === 'COUNTDOWN' || this.phase === 'ACTIVE') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'An Infested Cake match is already in progress!' },
      };
    }
    if (this.phase === 'WAITING') {
      return this.joinLobby(player);
    }

    const now = this.now();
    this.matchId = `ic_${crypto.randomUUID().slice(0, 8)}`;
    this.phase = 'WAITING';
    this.hostId = player.id;
    this.joinDeadlineAt = now + IC_JOIN_WINDOW_MS;
    this.countdownEndsAt = null;
    this.activeStartedAt = null;
    this.bbReleaseAt = null;
    this.matchEndsAt = null;
    this.bbDisconnectDeadlineAt = null;
    this.cancelReason = null;
    this.stats = null;
    this.cakeHits = 0;
    this.throwsAgainstBb = 0;
    this.revivalsCompleted = 0;
    this.playersEliminated = 0;
    this.participants.clear();
    this.participants.set(player.id, this.createParticipant(player));
    this.initArenaObjects();

    const lobby = this.getLobbySnapshot()!;
    this.emitLobby();
    return { ok: true, data: lobby };
  }

  joinLobby(player: Player): RoomActionResult<InfestedCakeLobbySnapshot> {
    if (this.phase !== 'WAITING') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'No Infested Cake lobby is currently open.' },
      };
    }
    if (this.participants.has(player.id)) {
      return { ok: true, data: this.getLobbySnapshot()! };
    }
    if (this.participants.size >= IC_MAX_PLAYERS) {
      return {
        ok: false,
        error: { code: 'ROOM_FULL', message: `Infested Cake is full (${IC_MAX_PLAYERS}/${IC_MAX_PLAYERS} players).` },
      };
    }
    if (player.role === 'birthday_boy' && this.hasBirthdayBoy()) {
      return {
        ok: false,
        error: { code: 'ROLE_TAKEN', message: 'The Birthday Boy is already in the lobby.' },
      };
    }

    this.participants.set(player.id, this.createParticipant(player));
    const lobby = this.getLobbySnapshot()!;
    this.emitLobby();
    return { ok: true, data: lobby };
  }

  leaveLobby(playerId: string): RoomActionResult<InfestedCakeLobbySnapshot | null> {
    if (this.phase !== 'WAITING') {
      return { ok: true, data: null };
    }
    if (!this.participants.has(playerId)) {
      return { ok: true, data: this.getLobbySnapshot() };
    }
    this.participants.delete(playerId);
    if (this.participants.size === 0) {
      this.clearToIdle();
      this.emitLobby();
      return { ok: true, data: null };
    }
    if (this.hostId === playerId) {
      this.hostId = this.participants.keys().next().value ?? null;
    }
    const lobby = this.getLobbySnapshot();
    this.emitLobby();
    return { ok: true, data: lobby };
  }

  selectAbility(playerId: string, ability: SurvivorAbility): RoomActionResult<InfestedCakeLobbySnapshot> {
    if (this.phase !== 'WAITING') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'Abilities can only be picked in the lobby.' },
      };
    }
    const p = this.participants.get(playerId);
    if (!p) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'Join the lobby first.' } };
    }
    if (p.role !== 'friend') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only Friends pick survivor abilities.' },
      };
    }
    p.ability = ability;
    const lobby = this.getLobbySnapshot()!;
    this.emitLobby();
    return { ok: true, data: lobby };
  }

  cancelLobby(playerId: string): RoomActionResult<{ cancelled: boolean }> {
    if (this.phase !== 'WAITING') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'No lobby to cancel.' } };
    }
    if (this.hostId !== playerId) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only the lobby host can cancel.' },
      };
    }
    this.clearToIdle();
    this.emitLobby();
    return { ok: true, data: { cancelled: true } };
  }

  startMatch(playerId: string | null, livePlayers: Map<string, Player>): RoomActionResult<InfestedCakeMatchSnapshot> {
    if (this.phase !== 'WAITING') {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'No lobby is waiting to start.' },
      };
    }
    if (playerId !== null && this.hostId !== playerId) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only the lobby host can start the match.' },
      };
    }
    if (!this.hasBirthdayBoy()) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'The Birthday Boy must join before starting!' },
      };
    }
    if (this.participants.size < IC_MIN_PLAYERS) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: `Need at least ${IC_MIN_PLAYERS} players to start.` },
      };
    }

    const now = this.now();
    this.phase = 'COUNTDOWN';
    this.joinDeadlineAt = null;
    this.countdownEndsAt = now + IC_COUNTDOWN_MS;
    this.activeStartedAt = null;
    this.bbReleaseAt = null;
    this.matchEndsAt = null;
    this.bbDisconnectDeadlineAt = null;
    this.cancelReason = null;
    this.stats = null;
    this.cakeHits = 0;
    this.throwsAgainstBb = 0;
    this.revivalsCompleted = 0;
    this.playersEliminated = 0;
    this.initArenaObjects();
    this.memeSelector.reset();

    let friendIdx = 0;
    for (const p of this.participants.values()) {
      const live = livePlayers.get(p.playerId);
      if (live) {
        p.savedPartyState = {
          position: { ...live.position },
          facing: live.facing,
          seatId: live.seatId ?? null,
        };
        p.connected = live.connectionStatus === 'connected';
        p.name = live.name;
      }
      this.resetParticipantForMatch(p, p.role === 'friend' ? friendIdx++ : 0);
    }

    this.emitLobby();
    const snap = this.getMatchSnapshot(now)!;
    this.emitMatchSnapshot(now, true);
    return { ok: true, data: snap };
  }

  // === INPUT & ACTIONS ===

  enqueueInput(playerId: string, input: PlayerInput): boolean {
    if (this.phase !== 'ACTIVE' && this.phase !== 'COUNTDOWN') return false;
    const p = this.participants.get(playerId);
    if (!p || !p.connected) return false;
    if (input.seq <= p.lastAcceptedSeq) return false;
    p.lastAcceptedSeq = input.seq;
    if (p.inputQueue.length >= 8) {
      p.inputQueue.shift();
    }
    p.inputQueue.push(input);
    return true;
  }

  private cancelReviveForRescuer(rescuer: IcParticipant): void {
    if (!rescuer.revivingTargetId) return;
    const target = this.participants.get(rescuer.revivingTargetId);
    if (target && target.rescuerId === rescuer.playerId) {
      target.rescuerId = null;
      target.reviveProgressMs = 0;
    }
    rescuer.revivingTargetId = null;
  }

  private exitHiding(p: IcParticipant, now: number): void {
    if (!p.hidingSpotId) return;
    const spot = this.hidingSpots.find((h) => h.id === p.hidingSpotId);
    if (spot && spot.occupiedById === p.playerId) {
      spot.occupiedById = null;
    }
    p.hidingSpotId = null;
    p.hideEndsAt = null;
    p.hideCooldownUntil = now + IC_HIDE_COOLDOWN_MS;
  }

  performThrow(playerId: string, aimX?: number, aimY?: number): RoomActionResult<{ thrown: boolean }> {
    if (this.phase !== 'ACTIVE') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not active.' } };
    }
    const p = this.participants.get(playerId);
    if (!p || !p.connected) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'You are not in the match.' } };
    }
    const now = this.now();

    if (p.role === 'birthday_boy') {
      if (this.bbReleaseAt !== null && now < this.bbReleaseAt) {
        return { ok: false, error: { code: 'COOLDOWN', message: 'Wait for the Friends head start!' } };
      }
      if (now < p.stunnedUntil) {
        return { ok: false, error: { code: 'INVALID_STATE', message: 'Stunned!' } };
      }
      if (now < p.throwInterruptUntil) {
        return { ok: false, error: { code: 'COOLDOWN', message: 'Confetti interrupted your throw!' } };
      }
      if (now < p.throwCooldownUntil) {
        return { ok: false, error: { code: 'COOLDOWN', message: 'Reloading cake ball...' } };
      }

      const dir =
        typeof aimX === 'number' && typeof aimY === 'number' && Math.hypot(aimX, aimY) > 0.1
          ? normalizeVec(aimX, aimY)
          : facingToVector(p.facing);
      if (dir.x === 0 && dir.y === 0) return { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Invalid aim.' } };

      this.projectiles.push({
        id: `icp_${crypto.randomBytes(5).toString('hex')}`,
        ownerId: p.playerId,
        kind: 'cake_ball',
        position: { x: p.position.x + dir.x * 16, y: p.position.y + dir.y * 16 },
        velocity: { x: dir.x * IC_CAKE_BALL_SPEED, y: dir.y * IC_CAKE_BALL_SPEED },
        radius: IC_CAKE_BALL_RADIUS,
        createdAt: now,
        expiresAt: now + IC_CAKE_BALL_LIFETIME_MS,
      });
      p.throwCooldownUntil = now + IC_CAKE_BALL_COOLDOWN_MS;
      this.dirty = true;
      return { ok: true, data: { thrown: true } };
    }

    // Survivor throwable
    if (p.lifeState !== 'alive') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'You cannot throw while downed or out.' } };
    }
    if (p.hidingSpotId) {
      this.exitHiding(p, now);
    }
    if (!p.carriedThrowable) {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Pick up a throwable first!' } };
    }
    const kind = p.carriedThrowable;
    p.carriedThrowable = null;
    this.cancelReviveForRescuer(p);

    let dir =
      typeof aimX === 'number' && typeof aimY === 'number' && Math.hypot(aimX, aimY) > 0.1
        ? normalizeVec(aimX, aimY)
        : facingToVector(p.facing);

    // Gentle server-assisted aiming toward BB inside ~300u & ~70° cone (35° half-angle).
    const bb = this.findBirthdayBoy();
    if (bb && bb.connected) {
      const toBbX = bb.position.x - p.position.x;
      const toBbY = bb.position.y - p.position.y;
      const dist = Math.hypot(toBbX, toBbY);
      if (dist > 1 && dist <= IC_AIM_ASSIST_RANGE) {
        const bbDir = { x: toBbX / dist, y: toBbY / dist };
        const dot = Math.max(-1, Math.min(1, dir.x * bbDir.x + dir.y * bbDir.y));
        const angle = Math.acos(dot);
        if (angle <= IC_AIM_ASSIST_HALF_ANGLE_RAD) {
          // Gentle steering toward BB rather than hard lock-on.
          dir = normalizeVec(dir.x * 0.25 + bbDir.x * 0.75, dir.y * 0.25 + bbDir.y * 0.75);
        }
      }
    }

    this.projectiles.push({
      id: `ict_${crypto.randomBytes(5).toString('hex')}`,
      ownerId: p.playerId,
      kind,
      position: { x: p.position.x + dir.x * 16, y: p.position.y + dir.y * 16 },
      velocity: { x: dir.x * IC_THROWABLE_SPEED, y: dir.y * IC_THROWABLE_SPEED },
      radius: IC_THROWABLE_RADIUS,
      createdAt: now,
      expiresAt: now + IC_THROWABLE_LIFETIME_MS,
    });
    this.dirty = true;
    return { ok: true, data: { thrown: true } };
  }

  performInteract(playerId: string): RoomActionResult<{ action: string }> {
    if (this.phase !== 'ACTIVE') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not active.' } };
    }
    const p = this.participants.get(playerId);
    if (!p || !p.connected) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'You are not in the match.' } };
    }
    const now = this.now();

    if (p.role === 'birthday_boy') {
      // Investigate nearest hiding spot
      let nearestSpot: IcHidingSpot | null = null;
      let bestDist = IC_INVESTIGATE_RANGE;
      for (const spot of this.hidingSpots) {
        const d = Math.hypot(spot.position.x - p.position.x, spot.position.y - p.position.y);
        if (d <= bestDist) {
          bestDist = d;
          nearestSpot = spot;
        }
      }
      if (!nearestSpot) {
        return { ok: false, error: { code: 'OUT_OF_RANGE', message: 'Move closer to a hiding spot.' } };
      }
      nearestSpot.investigatedUntil = now + 900;
      this.emitFx({ kind: 'investigate', position: { ...nearestSpot.position }, timestamp: now });
      if (nearestSpot.occupiedById) {
        const hider = this.participants.get(nearestSpot.occupiedById);
        if (hider) {
          this.exitHiding(hider, now);
          this.dirty = true;
          return { ok: true, data: { action: 'found_hider' } };
        }
      }
      this.dirty = true;
      return { ok: true, data: { action: 'investigated' } };
    }

    // Survivor interact: exit hide, pick up throwable, or enter hiding spot
    if (p.lifeState !== 'alive') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Cannot interact while downed or out.' } };
    }
    if (p.hidingSpotId) {
      this.exitHiding(p, now);
      this.dirty = true;
      return { ok: true, data: { action: 'unhid' } };
    }

    // Check nearby throwable pickup first if hands empty
    if (!p.carriedThrowable) {
      let nearestPickup: IcPickup | null = null;
      let bestDist = IC_PICKUP_RANGE;
      for (const pk of this.pickups) {
        if (!pk.available) continue;
        const d = Math.hypot(pk.position.x - p.position.x, pk.position.y - p.position.y);
        if (d <= bestDist) {
          bestDist = d;
          nearestPickup = pk;
        }
      }
      if (nearestPickup) {
        nearestPickup.available = false;
        nearestPickup.respawnAt = now + IC_PICKUP_RESPAWN_MS;
        p.carriedThrowable = nearestPickup.kind;
        this.dirty = true;
        return { ok: true, data: { action: 'picked_up' } };
      }
    }

    // Otherwise try hiding spot
    if (now < p.hideCooldownUntil) {
      return { ok: false, error: { code: 'COOLDOWN', message: 'Hiding is on cooldown!' } };
    }
    let nearestSpot: IcHidingSpot | null = null;
    let bestDist = IC_HIDE_INTERACT_RANGE;
    for (const spot of this.hidingSpots) {
      if (spot.occupiedById) continue;
      const d = Math.hypot(spot.position.x - p.position.x, spot.position.y - p.position.y);
      if (d <= bestDist) {
        bestDist = d;
        nearestSpot = spot;
      }
    }
    if (!nearestSpot) {
      return { ok: false, error: { code: 'OUT_OF_RANGE', message: 'Move closer to a pickup or hiding spot.' } };
    }
    this.cancelReviveForRescuer(p);
    nearestSpot.occupiedById = p.playerId;
    p.hidingSpotId = nearestSpot.id;
    p.hideEndsAt = now + IC_HIDE_MAX_MS;
    p.position = { ...nearestSpot.position };
    p.velocity = { x: 0, y: 0 };
    p.animationState = 'idle';
    this.dirty = true;
    return { ok: true, data: { action: 'hid' } };
  }

  setReviveHold(playerId: string, active: boolean, targetId?: string): RoomActionResult<{ reviving: boolean }> {
    if (this.phase !== 'ACTIVE') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not active.' } };
    }
    const p = this.participants.get(playerId);
    if (!p || !p.connected || p.role !== 'friend') {
      return { ok: false, error: { code: 'UNAUTHORIZED_ROLE', message: 'Only Friends can revive teammates.' } };
    }
    if (!active) {
      this.cancelReviveForRescuer(p);
      this.dirty = true;
      return { ok: true, data: { reviving: false } };
    }
    if (p.lifeState !== 'alive' || p.hidingSpotId) {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Cannot revive right now.' } };
    }

    let target: IcParticipant | undefined;
    if (targetId) {
      target = this.participants.get(targetId);
    } else {
      let bestDist = IC_REVIVE_RANGE;
      for (const candidate of this.participants.values()) {
        if (candidate.playerId === p.playerId || candidate.lifeState !== 'downed') continue;
        const d = Math.hypot(candidate.position.x - p.position.x, candidate.position.y - p.position.y);
        if (d <= bestDist) {
          bestDist = d;
          target = candidate;
        }
      }
    }

    if (!target || target.lifeState !== 'downed' || !target.connected) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'No downed teammate nearby.' } };
    }
    const dist = Math.hypot(target.position.x - p.position.x, target.position.y - p.position.y);
    if (dist > IC_REVIVE_RANGE) {
      return { ok: false, error: { code: 'OUT_OF_RANGE', message: 'Get closer to revive!' } };
    }
    // Single rescuer per target (no stacking).
    if (target.rescuerId && target.rescuerId !== p.playerId) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Someone else is already reviving them.' } };
    }

    this.cancelReviveForRescuer(p);
    target.rescuerId = p.playerId;
    p.revivingTargetId = target.playerId;
    this.dirty = true;
    return { ok: true, data: { reviving: true } };
  }

  useAbility(playerId: string): RoomActionResult<{ used: boolean }> {
    if (this.phase !== 'ACTIVE') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not active.' } };
    }
    const p = this.participants.get(playerId);
    if (!p || !p.connected || p.role !== 'friend') {
      return { ok: false, error: { code: 'UNAUTHORIZED_ROLE', message: 'Only Friends have special abilities.' } };
    }
    if (p.lifeState !== 'alive') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Cannot use ability while downed or out.' } };
    }
    if (p.abilityUsed) {
      return { ok: false, error: { code: 'ALREADY_DONE', message: 'Ability already used this match!' } };
    }
    const now = this.now();
    p.abilityUsed = true;
    if (p.hidingSpotId) {
      this.exitHiding(p, now);
    }

    if (p.ability === 'frosting_trap') {
      this.frostingPuddles.push({
        id: `icf_${crypto.randomBytes(4).toString('hex')}`,
        ownerId: p.playerId,
        position: { ...p.position },
        radius: IC_FROSTING_RADIUS,
        createdAt: now,
        expiresAt: now + IC_FROSTING_PUDDLE_MS,
      });
    } else if (p.ability === 'decoy_balloon') {
      this.decoys.push({
        id: `icd_${crypto.randomBytes(4).toString('hex')}`,
        ownerId: p.playerId,
        position: { ...p.position },
        createdAt: now,
        expiresAt: now + IC_DECOY_DURATION_MS,
      });
    } else if (p.ability === 'confetti_blast') {
      const bb = this.findBirthdayBoy();
      let hitBb = false;
      if (bb && bb.connected) {
        const dist = Math.hypot(bb.position.x - p.position.x, bb.position.y - p.position.y);
        if (dist <= IC_CONFETTI_RANGE) {
          bb.throwInterruptUntil = Math.max(bb.throwInterruptUntil, now + IC_CONFETTI_INTERRUPT_MS);
          hitBb = true;
        }
      }
      this.confettiBursts.push({
        id: `icc_${crypto.randomBytes(4).toString('hex')}`,
        ownerId: p.playerId,
        position: { ...p.position },
        radius: IC_CONFETTI_RANGE,
        createdAt: now,
        expiresAt: now + 700,
        hitBb,
      });
      this.emitFx({ kind: 'confetti', position: { ...p.position }, timestamp: now, label: hitBb ? 'INTERRUPTED!' : undefined });
    }

    this.dirty = true;
    this.emitMatchSnapshot(now, true);
    return { ok: true, data: { used: true } };
  }

  sendEmote(playerId: string, emote: TeasingEmote): RoomActionResult<{ emote: TeasingEmote }> {
    if (this.phase !== 'ACTIVE') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not active.' } };
    }
    const p = this.participants.get(playerId);
    if (!p || !p.connected || p.lifeState !== 'alive') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Cannot emote right now.' } };
    }
    const now = this.now();
    if (now < p.emoteCooldownUntil) {
      return { ok: false, error: { code: 'COOLDOWN', message: 'Emote cooldown.' } };
    }
    p.activeEmote = emote;
    p.emoteExpiresAt = now + IC_TEASE_DISPLAY_MS;
    p.emoteCooldownUntil = now + IC_TEASE_COOLDOWN_MS;
    this.dirty = true;
    return { ok: true, data: { emote } };
  }

  // === DISCONNECT / RECONNECT ===

  handleDisconnect(playerId: string): void {
    const p = this.participants.get(playerId);
    if (!p) return;
    const now = this.now();
    p.connected = false;
    p.velocity = { x: 0, y: 0 };
    p.animationState = 'idle';
    p.inputQueue.length = 0;

    if (this.phase === 'WAITING') {
      this.leaveLobby(playerId);
      return;
    }

    if (this.phase === 'COUNTDOWN' || this.phase === 'ACTIVE') {
      this.cancelReviveForRescuer(p);
      if (p.role === 'birthday_boy') {
        this.bbDisconnectDeadlineAt = now + IC_BB_RECONNECT_GRACE_MS;
      }
      this.dirty = true;
      this.emitMatchSnapshot(now, true);
    }
  }

  handleReconnect(playerId: string): void {
    const p = this.participants.get(playerId);
    if (!p) return;
    const now = this.now();
    p.connected = true;
    if (p.role === 'birthday_boy') {
      this.bbDisconnectDeadlineAt = null;
    }
    this.dirty = true;
    if (this.phase === 'WAITING') {
      this.emitLobby();
    } else if (this.phase === 'COUNTDOWN' || this.phase === 'ACTIVE' || this.phase === 'FINISHED') {
      this.emitMatchSnapshot(now, true);
    }
  }

  handlePermanentLeave(playerId: string): void {
    const p = this.participants.get(playerId);
    if (!p) return;
    const now = this.now();
    if (this.phase === 'WAITING') {
      this.leaveLobby(playerId);
      return;
    }
    this.cancelReviveForRescuer(p);
    this.exitHiding(p, now);
    if (p.role === 'birthday_boy' && (this.phase === 'COUNTDOWN' || this.phase === 'ACTIVE')) {
      this.cancelMatch('The Birthday Boy left the match.', now);
      return;
    }
    this.participants.delete(playerId);
    if (this.hostId === playerId) {
      this.hostId = this.participants.keys().next().value ?? null;
    }
    if (this.participants.size === 0) {
      this.clearToIdle();
      return;
    }
    if (this.phase === 'ACTIVE') {
      this.checkWinCondition(now);
    }
    this.dirty = true;
  }

  // === PLAY AGAIN / RETURN ===

  playAgain(playerId: string, livePlayers: Map<string, Player>): RoomActionResult<InfestedCakeLobbySnapshot> {
    if (this.phase !== 'FINISHED' && this.phase !== 'CANCELLED') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Match is not finished yet.' } };
    }
    if (!this.participants.has(playerId)) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'You were not in this match.' } };
    }

    const now = this.now();
    // Restore saved positions while returning to waiting room, keeping abilities & participants
    const restorations: Array<{ playerId: string; saved: SavedPartyState }> = [];
    for (const p of this.participants.values()) {
      if (p.savedPartyState) {
        restorations.push({ playerId: p.playerId, saved: p.savedPartyState });
        p.savedPartyState = null;
      }
      const live = livePlayers.get(p.playerId);
      p.connected = Boolean(live && live.connectionStatus === 'connected');
      if (!p.connected) {
        this.participants.delete(p.playerId);
      }
    }
    if (restorations.length > 0) {
      this.callbacks.onRestorePlayers?.(restorations);
    }

    if (this.participants.size === 0) {
      this.clearToIdle();
      this.emitLobby();
      return { ok: false, error: { code: 'INVALID_STATE', message: 'No players remaining.' } };
    }

    this.phase = 'WAITING';
    this.hostId = this.participants.has(playerId) ? playerId : this.participants.keys().next().value ?? null;
    this.joinDeadlineAt = now + IC_JOIN_WINDOW_MS;
    this.countdownEndsAt = null;
    this.activeStartedAt = null;
    this.bbReleaseAt = null;
    this.matchEndsAt = null;
    this.bbDisconnectDeadlineAt = null;
    this.cancelReason = null;
    this.stats = null;
    this.initArenaObjects();

    const lobby = this.getLobbySnapshot()!;
    this.callbacks.onSnapshot?.(null, this.getParticipantIds());
    this.emitLobby();
    return { ok: true, data: lobby };
  }

  returnToParty(playerId: string): RoomActionResult<{ returned: boolean }> {
    const p = this.participants.get(playerId);
    if (!p) {
      return { ok: true, data: { returned: true } };
    }
    if (this.phase === 'WAITING') {
      this.leaveLobby(playerId);
      return { ok: true, data: { returned: true } };
    }
    if (this.phase !== 'FINISHED' && this.phase !== 'CANCELLED') {
      return { ok: false, error: { code: 'INVALID_STATE', message: 'Finish the match before returning.' } };
    }

    // Restore ALL finished participants cleanly so nobody gets stuck in the arena view.
    const ids = this.getParticipantIds();
    const restorations: Array<{ playerId: string; saved: SavedPartyState }> = [];
    for (const participant of this.participants.values()) {
      if (participant.savedPartyState) {
        restorations.push({ playerId: participant.playerId, saved: participant.savedPartyState });
      }
    }
    this.clearToIdle();
    if (restorations.length > 0) {
      this.callbacks.onRestorePlayers?.(restorations);
    }
    this.callbacks.onSnapshot?.(null, ids);
    this.emitLobby();
    return { ok: true, data: { returned: true } };
  }

  private cancelMatch(reason: string, now: number): void {
    const restorations: Array<{ playerId: string; saved: SavedPartyState }> = [];
    for (const p of this.participants.values()) {
      if (p.savedPartyState) {
        restorations.push({ playerId: p.playerId, saved: p.savedPartyState });
        p.savedPartyState = null;
      }
    }
    this.phase = 'CANCELLED';
    this.cancelReason = reason;
    this.stats = {
      durationMs: this.activeStartedAt ? Math.max(0, now - this.activeStartedAt) : 0,
      cakeHits: this.cakeHits,
      throwsAgainstBb: this.throwsAgainstBb,
      revivalsCompleted: this.revivalsCompleted,
      playersEliminated: this.playersEliminated,
      winner: 'none',
      reason,
    };
    if (restorations.length > 0) {
      this.callbacks.onRestorePlayers?.(restorations);
    }
    this.emitLobby();
    this.emitMatchSnapshot(now, true);
  }

  private finishMatch(winner: InfestedCakeWinner, reason: string, now: number): void {
    if (this.phase !== 'ACTIVE') return; // Processed strictly once.
    this.phase = 'FINISHED';
    this.projectiles = [];
    this.stats = {
      durationMs: this.activeStartedAt ? Math.min(IC_MATCH_DURATION_MS, Math.max(0, now - this.activeStartedAt)) : 0,
      cakeHits: this.cakeHits,
      throwsAgainstBb: this.throwsAgainstBb,
      revivalsCompleted: this.revivalsCompleted,
      playersEliminated: this.playersEliminated,
      winner,
      reason,
    };
    this.emitMatchSnapshot(now, true);
  }

  private checkWinCondition(now: number): void {
    if (this.phase !== 'ACTIVE') return;
    let remainingFriends = 0;
    let totalFriends = 0;
    for (const p of this.participants.values()) {
      if (p.role !== 'friend') continue;
      totalFriends++;
      if (p.lifeState !== 'eliminated') {
        remainingFriends++;
      }
    }
    if (totalFriends === 0 || remainingFriends === 0) {
      this.finishMatch('birthday_boy', 'Every Friend got caked!', now);
      return;
    }
    if (this.matchEndsAt !== null && now >= this.matchEndsAt) {
      this.finishMatch('friends', 'Friends survived the full 2 minutes!', now);
    }
  }

  // === SIMULATION TICK ===

  tick(dtSeconds: number, livePlayers: Map<string, Player>): void {
    const now = this.now();
    const dt = Math.min(Math.max(dtSeconds, 0), 0.1);

    if (this.phase === 'WAITING') {
      if (this.joinDeadlineAt !== null && now >= this.joinDeadlineAt) {
        if (this.canStartMatch()) {
          this.startMatch(null, livePlayers);
        } else {
          this.cancelReason = !this.hasBirthdayBoy()
            ? 'Join window ended without the Birthday Boy.'
            : 'Not enough players joined in time.';
          this.clearToIdle();
          this.emitLobby();
        }
      }
      return;
    }

    if (this.phase === 'COUNTDOWN') {
      if (this.bbDisconnectDeadlineAt !== null && now >= this.bbDisconnectDeadlineAt) {
        this.cancelMatch('Birthday Boy disconnected.', now);
        return;
      }
      if (this.countdownEndsAt !== null && now >= this.countdownEndsAt) {
        this.phase = 'ACTIVE';
        this.activeStartedAt = now;
        this.bbReleaseAt = now + IC_HEAD_START_MS;
        this.matchEndsAt = now + IC_MATCH_DURATION_MS;
        this.emitMatchSnapshot(now, true);
      }
      return;
    }

    if (this.phase !== 'ACTIVE') {
      return;
    }

    if (this.bbDisconnectDeadlineAt !== null && now >= this.bbDisconnectDeadlineAt) {
      this.cancelMatch('Birthday Boy did not reconnect in time.', now);
      return;
    }

    const bbReleased = this.bbReleaseAt !== null && now >= this.bbReleaseAt;
    const movableBodies: Array<{
      id: string;
      position: Vec2;
      velocity: Vec2;
      facing: FacingDirection;
      participant: IcParticipant;
    }> = [];

    // 1. Update participants (movement, timers, hiding, emotes, revives)
    for (const p of this.participants.values()) {
      // Expire emotes
      if (p.activeEmote && p.emoteExpiresAt !== null && now >= p.emoteExpiresAt) {
        p.activeEmote = null;
        p.emoteExpiresAt = null;
        this.dirty = true;
      }

      // Expire hiding after 5s
      if (p.hidingSpotId && p.hideEndsAt !== null && now >= p.hideEndsAt) {
        this.exitHiding(p, now);
        this.dirty = true;
      }

      // Downed timeout -> eliminated
      if (p.lifeState === 'downed' && p.downedExpiresAt !== null && now >= p.downedExpiresAt) {
        if (p.rescuerId) {
          const rescuer = this.participants.get(p.rescuerId);
          if (rescuer) rescuer.revivingTargetId = null;
          p.rescuerId = null;
        }
        p.lifeState = 'eliminated';
        p.downedAt = null;
        p.downedExpiresAt = null;
        p.reviveProgressMs = 0;
        this.playersEliminated++;
        this.emitFx({ kind: 'eliminated', position: { ...p.position }, timestamp: now, label: `${p.name} OUT!` });
        this.dirty = true;
      }

      const canMove =
        p.connected &&
        p.lifeState === 'alive' &&
        !p.hidingSpotId &&
        !(p.role === 'birthday_boy' && (!bbReleased || now < p.stunnedUntil));

      let processed = 0;
      while (p.inputQueue.length > 0 && processed < 4) {
        const input = p.inputQueue.shift()!;
        processed++;
        if (!canMove) {
          continue;
        }
        const moveMag = Math.hypot(input.moveX, input.moveY);
        if (moveMag > 0.1 && p.revivingTargetId) {
          this.cancelReviveForRescuer(p);
          this.dirty = true;
        }
        const speed =
          p.role === 'birthday_boy'
            ? now < p.slowedUntil
              ? IC_BB_MOVE_SPEED * IC_FROSTING_SLOW_FACTOR
              : IC_BB_MOVE_SPEED
            : IC_FRIEND_MOVE_SPEED;
        const step = stepPlayerMovement(
          p.position,
          p.facing,
          input.moveX,
          input.moveY,
          input.dt > 0 ? Math.min(input.dt, 0.055) : dt,
          {
            speed,
            radius: IC_PLAYER_RADIUS,
            bounds: IC_PLAYABLE_BOUNDS,
            colliders: IC_ARENA_COLLIDERS,
          },
        );
        if (
          Math.abs(step.position.x - p.position.x) > 0.01 ||
          Math.abs(step.position.y - p.position.y) > 0.01 ||
          step.facing !== p.facing
        ) {
          this.dirty = true;
        }
        p.position = step.position;
        p.velocity = step.velocity;
        p.facing = step.facing;
        p.animationState = step.isMoving ? 'walk' : 'idle';
      }

      if (!canMove || processed === 0) {
        if (p.velocity.x !== 0 || p.velocity.y !== 0 || p.animationState !== 'idle') {
          p.velocity = { x: 0, y: 0 };
          p.animationState = 'idle';
          this.dirty = true;
        }
      }

      if (p.connected && p.lifeState === 'alive' && !p.hidingSpotId) {
        movableBodies.push({
          id: p.playerId,
          position: p.position,
          velocity: p.velocity,
          facing: p.facing,
          participant: p,
        });
      }

      // Advance revive if this player is being rescued
      if (p.lifeState === 'downed' && p.rescuerId) {
        const rescuer = this.participants.get(p.rescuerId);
        const dist = rescuer ? Math.hypot(rescuer.position.x - p.position.x, rescuer.position.y - p.position.y) : Infinity;
        if (!rescuer || !rescuer.connected || rescuer.lifeState !== 'alive' || rescuer.hidingSpotId || dist > IC_REVIVE_RANGE) {
          if (rescuer) rescuer.revivingTargetId = null;
          p.rescuerId = null;
          p.reviveProgressMs = 0;
          this.dirty = true;
        } else {
          p.reviveProgressMs += dt * 1000;
          this.dirty = true;
          if (p.reviveProgressMs >= IC_REVIVE_HOLD_MS) {
            rescuer.revivingTargetId = null;
            p.rescuerId = null;
            p.reviveProgressMs = 0;
            p.lifeState = 'alive';
            p.revivesUsed += 1;
            p.downedAt = null;
            p.downedExpiresAt = null;
            p.protectedUntil = now + IC_POST_REVIVE_PROTECT_MS;
            this.revivalsCompleted++;
            this.emitFx({ kind: 'revived', position: { ...p.position }, timestamp: now, label: 'REVIVED!' });
          }
        }
      }
    }

    if (movableBodies.length > 1) {
      resolvePlayerCollisions(movableBodies, IC_PLAYER_RADIUS, IC_PLAYABLE_BOUNDS, IC_ARENA_COLLIDERS);
      for (const body of movableBodies) {
        body.participant.position = body.position;
      }
    }

    // 2. Respawn pickups
    for (const pk of this.pickups) {
      if (!pk.available && pk.respawnAt !== null && now >= pk.respawnAt) {
        pk.available = true;
        pk.respawnAt = null;
        this.dirty = true;
      }
    }

    // 3. Frosting puddles (non-stacking slow on BB)
    const bb = this.findBirthdayBoy();
    this.frostingPuddles = this.frostingPuddles.filter((f) => f.expiresAt > now);
    if (bb && bb.connected && now >= bb.slowedUntil) {
      for (const puddle of this.frostingPuddles) {
        const d = Math.hypot(bb.position.x - puddle.position.x, bb.position.y - puddle.position.y);
        if (d <= puddle.radius) {
          bb.slowedUntil = now + IC_FROSTING_SLOW_MS;
          this.dirty = true;
          break;
        }
      }
    }

    // 4. Expire decoys & confetti bursts
    const prevDecoys = this.decoys.length;
    this.decoys = this.decoys.filter((d) => d.expiresAt > now);
    if (this.decoys.length !== prevDecoys) this.dirty = true;

    const prevConfetti = this.confettiBursts.length;
    this.confettiBursts = this.confettiBursts.filter((c) => c.expiresAt > now);
    if (this.confettiBursts.length !== prevConfetti) this.dirty = true;

    // 5. Step projectiles & collisions
    const nextProjectiles: IcProjectile[] = [];
    for (const proj of this.projectiles) {
      if (now >= proj.expiresAt) {
        this.dirty = true;
        continue;
      }
      const prevPos = proj.position;
      const nextPos = {
        x: proj.position.x + proj.velocity.x * dt,
        y: proj.position.y + proj.velocity.y * dt,
      };
      this.dirty = true;

      // Bounds check
      if (
        nextPos.x < IC_PLAYABLE_BOUNDS.minX ||
        nextPos.x > IC_PLAYABLE_BOUNDS.maxX ||
        nextPos.y < IC_PLAYABLE_BOUNDS.minY ||
        nextPos.y > IC_PLAYABLE_BOUNDS.maxY
      ) {
        continue;
      }

      // Interior wall check (cake balls & throwables pass low tables? Stop at solid walls for clean play!)
      let hitWall = false;
      for (const col of IC_ARENA_COLLIDERS) {
        if (segmentHitsRect(prevPos, nextPos, col)) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) continue;

      let consumed = false;
      if (proj.kind === 'cake_ball') {
        for (const target of this.participants.values()) {
          if (target.role !== 'friend' || !target.connected || target.lifeState !== 'alive') continue;
          if (now < target.protectedUntil) continue;
          const dist = Math.hypot(target.position.x - nextPos.x, target.position.y - nextPos.y);
          if (dist <= proj.radius + IC_CAKE_BALL_HIT_RADIUS) {
            consumed = true;
            this.handleCakeBallHitFriend(proj.ownerId, target, now);
            break;
          }
        }
      } else {
        // Survivor throwable hits BB
        if (bb && bb.connected) {
          const dist = Math.hypot(bb.position.x - nextPos.x, bb.position.y - nextPos.y);
          if (dist <= proj.radius + IC_THROWABLE_HIT_RADIUS) {
            consumed = true;
            this.handleSurvivorHitBb(proj.ownerId, bb, proj.kind, now);
          }
        }
      }

      if (!consumed) {
        proj.position = nextPos;
        nextProjectiles.push(proj);
      }
    }
    this.projectiles = nextProjectiles;

    // 6. Check win conditions & timer
    this.checkWinCondition(now);

    if (this.dirty || now - this.lastSnapshotEmitAt >= 200) {
      this.emitMatchSnapshot(now, false);
    }
  }

  private handleCakeBallHitFriend(bbId: string, target: IcParticipant, now: number): void {
    this.cakeHits++;
    target.hitFlashUntil = now + 450;
    this.cancelReviveForRescuer(target);
    if (target.hidingSpotId) {
      this.exitHiding(target, now);
    }

    if (target.revivesUsed >= IC_MAX_REVIVES) {
      target.lifeState = 'eliminated';
      target.downedAt = null;
      target.downedExpiresAt = null;
      target.reviveProgressMs = 0;
      this.playersEliminated++;
      this.emitFx({ kind: 'eliminated', position: { ...target.position }, timestamp: now, label: `${target.name} CAKED!` });
    } else {
      target.lifeState = 'downed';
      target.downedAt = now;
      target.downedExpiresAt = now + IC_DOWNED_TIMEOUT_MS;
      target.reviveProgressMs = 0;
      target.rescuerId = null;
      this.emitFx({ kind: 'cake_hit', position: { ...target.position }, timestamp: now, label: 'DOWNED!' });
    }

    const meme = this.memeSelector.select('bb_hits_survivor', bbId, target.playerId, now);
    if (meme) {
      this.callbacks.onMemeAudio?.(meme, this.getParticipantIds());
    }
    this.dirty = true;
    this.checkWinCondition(now);
    this.emitMatchSnapshot(now, true);
  }

  private handleSurvivorHitBb(attackerId: string, bb: IcParticipant, kind: ThrowableKind, now: number): void {
    this.throwsAgainstBb++;
    bb.hitFlashUntil = now + 400;

    if (now < bb.stunImmunityUntil) {
      // During immunity window: FX only, no stun or extension!
      this.emitFx({ kind: 'bb_immune_hit', position: { ...bb.position }, timestamp: now, label: 'BOING!' });
    } else {
      bb.stunnedUntil = now + IC_BB_STUN_MS;
      bb.stunImmunityUntil = now + IC_BB_STUN_IMMUNITY_MS;
      this.emitFx({
        kind: 'survivor_hit_bb',
        position: { ...bb.position },
        timestamp: now,
        label: kind === 'tomato' ? 'SPLAT!' : kind === 'cream_pie' ? 'PIED!' : 'SPLASH!',
      });
    }

    const meme = this.memeSelector.select('survivor_hits_bb', attackerId, bb.playerId, now);
    if (meme) {
      this.callbacks.onMemeAudio?.(meme, this.getParticipantIds());
    }
    this.dirty = true;
    this.emitMatchSnapshot(now, true);
  }

  clearToIdle(): void {
    this.phase = null;
    this.matchId = '';
    this.hostId = null;
    this.joinDeadlineAt = null;
    this.countdownEndsAt = null;
    this.activeStartedAt = null;
    this.bbReleaseAt = null;
    this.matchEndsAt = null;
    this.bbDisconnectDeadlineAt = null;
    this.cancelReason = null;
    this.stats = null;
    this.participants.clear();
    this.initArenaObjects();
    this.memeSelector.reset();
    this.dirty = false;
  }
}
