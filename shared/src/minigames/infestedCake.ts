import { z } from 'zod';
import type { FacingDirection, PlayerRole, Rect, Vec2 } from '../types.ts';

// === MINI-GAME CATALOG ===

export type MiniGameId = 'infested_cake' | 'coming_soon_1' | 'coming_soon_2';

export interface MiniGameCatalogEntry {
  id: MiniGameId;
  title: string;
  subtitle: string;
  available: boolean;
  minPlayers: number;
  maxPlayers: number;
}

export const MINI_GAME_CATALOG: readonly MiniGameCatalogEntry[] = [
  {
    id: 'infested_cake',
    title: 'Infested Cake',
    subtitle: '1 Birthday Boy vs Friends • 2:00 chaos chase',
    available: true,
    minPlayers: 2,
    maxPlayers: 4,
  },
  {
    id: 'coming_soon_1',
    title: 'Coming Soon',
    subtitle: 'A new party mini-game is baking...',
    available: false,
    minPlayers: 2,
    maxPlayers: 4,
  },
  {
    id: 'coming_soon_2',
    title: 'Coming Soon',
    subtitle: 'Another surprise mini-game is on the way!',
    available: false,
    minPlayers: 2,
    maxPlayers: 4,
  },
] as const;

// === INFESTED CAKE CONSTANTS ===

export const IC_ARENA_WIDTH = 896; // 28 tiles * 32
export const IC_ARENA_HEIGHT = 576; // 18 tiles * 32
export const IC_TILE_SIZE = 32;

export const IC_PLAYABLE_BOUNDS = {
  minX: 32,
  maxX: IC_ARENA_WIDTH - 32, // 864
  minY: 64,
  maxY: IC_ARENA_HEIGHT - 32, // 544
} as const;

export const IC_MIN_PLAYERS = 2;
export const IC_MAX_PLAYERS = 4;
export const IC_JOIN_WINDOW_MS = 20_000;
export const IC_COUNTDOWN_MS = 3_000;
export const IC_HEAD_START_MS = 3_000;
export const IC_MATCH_DURATION_MS = 120_000;
export const IC_BB_RECONNECT_GRACE_MS = 12_000;

export const IC_BB_MOVE_SPEED = 206; // Slightly faster hunter feel
export const IC_FRIEND_MOVE_SPEED = 192;
export const IC_PLAYER_RADIUS = 12;

export const IC_CAKE_BALL_SPEED = 460;
export const IC_CAKE_BALL_RADIUS = 11; // Generous hit feel
export const IC_CAKE_BALL_HIT_RADIUS = 18; // Extra generous player contact radius
export const IC_CAKE_BALL_COOLDOWN_MS = 650;
export const IC_CAKE_BALL_LIFETIME_MS = 1_450;

export const IC_MAX_REVIVES = 2; // 3rd hit eliminates
export const IC_REVIVE_HOLD_MS = 4_000;
export const IC_REVIVE_RANGE = 56;
export const IC_DOWNED_TIMEOUT_MS = 12_000;
export const IC_POST_REVIVE_PROTECT_MS = 1_500;

export const IC_HIDE_MAX_MS = 5_000;
export const IC_HIDE_COOLDOWN_MS = 10_000;
export const IC_HIDE_INTERACT_RANGE = 56;
export const IC_INVESTIGATE_RANGE = 66;

export const IC_PICKUP_RANGE = 48;
export const IC_PICKUP_RESPAWN_MS = 15_000;
export const IC_THROWABLE_SPEED = 470;
export const IC_THROWABLE_RADIUS = 9;
export const IC_THROWABLE_HIT_RADIUS = 16;
export const IC_THROWABLE_LIFETIME_MS = 1_200;
export const IC_AIM_ASSIST_RANGE = 300;
export const IC_AIM_ASSIST_HALF_ANGLE_RAD = (35 * Math.PI) / 180; // ~70 deg cone

export const IC_BB_STUN_MS = 200;
export const IC_BB_STUN_IMMUNITY_MS = 1_200;

export const IC_FROSTING_PUDDLE_MS = 4_000;
export const IC_FROSTING_RADIUS = 44;
export const IC_FROSTING_SLOW_FACTOR = 0.6; // 40% slower
export const IC_FROSTING_SLOW_MS = 2_500;

export const IC_DECOY_DURATION_MS = 4_000;
export const IC_CONFETTI_RANGE = 132;
export const IC_CONFETTI_INTERRUPT_MS = 800;

export const IC_TEASE_DISPLAY_MS = 2_000;
export const IC_TEASE_COOLDOWN_MS = 1_000;

export const IC_MEME_COOLDOWN_MS = 300;

// === ENUMS / UNIONS ===

export type InfestedCakePhase = 'WAITING' | 'COUNTDOWN' | 'ACTIVE' | 'FINISHED' | 'CANCELLED';

export type InfestedCakeWinner = 'birthday_boy' | 'friends' | 'none';

export type SurvivorAbility = 'frosting_trap' | 'decoy_balloon' | 'confetti_blast';

export const SURVIVOR_ABILITIES: readonly SurvivorAbility[] = [
  'frosting_trap',
  'decoy_balloon',
  'confetti_blast',
] as const;

export interface AbilityMeta {
  id: SurvivorAbility;
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
}

export const SURVIVOR_ABILITY_META: Record<SurvivorAbility, AbilityMeta> = {
  frosting_trap: {
    id: 'frosting_trap',
    label: 'Frosting Trap',
    shortLabel: 'Frosting',
    description: 'Drop a sticky puddle (4s) that slows the Birthday Boy by 40% for 2.5s.',
    icon: '🧁',
  },
  decoy_balloon: {
    id: 'decoy_balloon',
    label: 'Decoy Balloon',
    shortLabel: 'Decoy',
    description: 'Spawn a noisy decoy balloon for 4s to lure the Birthday Boy away.',
    icon: '🎈',
  },
  confetti_blast: {
    id: 'confetti_blast',
    label: 'Confetti Blast',
    shortLabel: 'Confetti',
    description: 'Close-range blast that interrupts cake throws for 0.8s.',
    icon: '🎊',
  },
};

export type ThrowableKind = 'tomato' | 'cream_pie' | 'water_balloon';

export const THROWABLE_KINDS: readonly ThrowableKind[] = [
  'tomato',
  'cream_pie',
  'water_balloon',
] as const;

export const THROWABLE_META: Record<ThrowableKind, { label: string; icon: string; color: string }> = {
  tomato: { label: 'Tomato', icon: '🍅', color: '#e04a3d' },
  cream_pie: { label: 'Cream Pie', icon: '🥧', color: '#f7efe1' },
  water_balloon: { label: 'Water Balloon', icon: '💧', color: '#45a8e5' },
};

export type TeasingEmote =
  | 'laugh'
  | 'point_tease'
  | 'wave'
  | 'mock_cry'
  | 'dance'
  | 'celebrate'
  | 'run_laugh';

export const TEASING_EMOTES: readonly TeasingEmote[] = [
  'laugh',
  'point_tease',
  'wave',
  'mock_cry',
  'dance',
  'celebrate',
  'run_laugh',
] as const;

export const TEASING_EMOTE_META: Record<TeasingEmote, { label: string; icon: string }> = {
  laugh: { label: 'Laugh', icon: '😂' },
  point_tease: { label: 'Point & Tease', icon: '👉' },
  wave: { label: 'Wave', icon: '👋' },
  mock_cry: { label: 'Mock Cry', icon: '😭' },
  dance: { label: 'Dance', icon: '🕺' },
  celebrate: { label: 'Celebrate', icon: '🎉' },
  run_laugh: { label: 'Run Laughing', icon: '🏃' },
};

export type MemeAudioCategory = 'bb_hits_survivor' | 'survivor_hits_bb';

export type SurvivorLifeState = 'alive' | 'downed' | 'eliminated';

// === ARENA MAP ===

export type ArenaRoomId = 'central_hall' | 'lounge' | 'kitchen' | 'pantry' | 'small_party_room';

export interface ArenaRoomZone {
  id: ArenaRoomId;
  name: string;
  rect: Rect;
  floorTint: string;
}

export const IC_ARENA_ROOMS: readonly ArenaRoomZone[] = [
  { id: 'lounge', name: 'Lounge', rect: { x: 32, y: 64, width: 246, height: 214 }, floorTint: '#d8be98' },
  {
    id: 'small_party_room',
    name: 'Small Party Room',
    rect: { x: 32, y: 298, width: 246, height: 246 },
    floorTint: '#e2c5a6',
  },
  {
    id: 'central_hall',
    name: 'Central Party Hall',
    rect: { x: 298, y: 64, width: 300, height: 480 },
    floorTint: '#eed5b0',
  },
  { id: 'kitchen', name: 'Kitchen', rect: { x: 618, y: 64, width: 246, height: 246 }, floorTint: '#d5dde2' },
  { id: 'pantry', name: 'Pantry', rect: { x: 618, y: 330, width: 246, height: 214 }, floorTint: '#cbb396' },
] as const;

export interface ArenaColliderDef {
  id: string;
  kind: 'wall' | 'table' | 'island' | 'crate';
  rect: Rect;
}

/**
 * Interior walls & loopable furniture leaving wide doorways (112–120px)
 * and ≥2 circular movement paths with zero dead ends.
 */
export const IC_ARENA_COLLIDER_DEFS: readonly ArenaColliderDef[] = [
  // Left divider (Lounge/Small Party Room ↔ Central Hall)
  { id: 'wall_l_top', kind: 'wall', rect: { x: 278, y: 64, width: 20, height: 48 } },
  { id: 'wall_l_mid', kind: 'wall', rect: { x: 278, y: 224, width: 20, height: 128 } },
  { id: 'wall_l_bot', kind: 'wall', rect: { x: 278, y: 464, width: 20, height: 80 } },
  // Horizontal divider (Lounge ↔ Small Party Room)
  { id: 'wall_l_hor_w', kind: 'wall', rect: { x: 32, y: 278, width: 64, height: 20 } },
  { id: 'wall_l_hor_e', kind: 'wall', rect: { x: 216, y: 278, width: 62, height: 20 } },
  // Right divider (Central Hall ↔ Kitchen/Pantry)
  { id: 'wall_r_top', kind: 'wall', rect: { x: 598, y: 64, width: 20, height: 48 } },
  { id: 'wall_r_mid', kind: 'wall', rect: { x: 598, y: 224, width: 20, height: 144 } },
  { id: 'wall_r_bot', kind: 'wall', rect: { x: 598, y: 480, width: 20, height: 64 } },
  // Horizontal divider (Kitchen ↔ Pantry)
  { id: 'wall_r_hor_w', kind: 'wall', rect: { x: 618, y: 310, width: 64, height: 20 } },
  { id: 'wall_r_hor_e', kind: 'wall', rect: { x: 800, y: 310, width: 64, height: 20 } },
  // Loopable centerpiece furniture
  { id: 'furn_hall_table', kind: 'table', rect: { x: 408, y: 256, width: 80, height: 64 } },
  { id: 'furn_lounge_table', kind: 'table', rect: { x: 132, y: 148, width: 64, height: 44 } },
  { id: 'furn_kitchen_island', kind: 'island', rect: { x: 696, y: 152, width: 80, height: 48 } },
  { id: 'furn_pantry_shelf', kind: 'crate', rect: { x: 704, y: 404, width: 72, height: 44 } },
  { id: 'furn_small_table', kind: 'table', rect: { x: 128, y: 392, width: 72, height: 48 } },
] as const;

export const IC_ARENA_COLLIDERS: readonly Rect[] = IC_ARENA_COLLIDER_DEFS.map((c) => c.rect);

export type HidingSpotKind = 'curtain' | 'gift_box' | 'table_cloth' | 'plant' | 'cabinet' | 'crate';

export interface ArenaHidingSpotDef {
  id: string;
  label: string;
  kind: HidingSpotKind;
  position: Vec2;
  roomId: ArenaRoomId;
}

export const IC_HIDING_SPOTS: readonly ArenaHidingSpotDef[] = [
  { id: 'hide_lounge_curtain', label: 'Curtain', kind: 'curtain', position: { x: 68, y: 100 }, roomId: 'lounge' },
  { id: 'hide_small_box', label: 'Gift Box', kind: 'gift_box', position: { x: 68, y: 492 }, roomId: 'small_party_room' },
  { id: 'hide_hall_drape', label: 'Banner Drape', kind: 'table_cloth', position: { x: 332, y: 98 }, roomId: 'central_hall' },
  { id: 'hide_hall_plant', label: 'Party Plant', kind: 'plant', position: { x: 556, y: 500 }, roomId: 'central_hall' },
  { id: 'hide_kitchen_cab', label: 'Cabinet', kind: 'cabinet', position: { x: 822, y: 104 }, roomId: 'kitchen' },
  { id: 'hide_pantry_crate', label: 'Flour Crate', kind: 'crate', position: { x: 822, y: 496 }, roomId: 'pantry' },
] as const;

export interface ArenaPickupSpawnDef {
  id: string;
  kind: ThrowableKind;
  position: Vec2;
  roomId: ArenaRoomId;
}

export const IC_PICKUP_SPAWNS: readonly ArenaPickupSpawnDef[] = [
  { id: 'pickup_tomato_lounge', kind: 'tomato', position: { x: 226, y: 228 }, roomId: 'lounge' },
  { id: 'pickup_pie_hall_n', kind: 'cream_pie', position: { x: 448, y: 126 }, roomId: 'central_hall' },
  { id: 'pickup_balloon_hall_s', kind: 'water_balloon', position: { x: 448, y: 468 }, roomId: 'central_hall' },
  { id: 'pickup_tomato_kitchen', kind: 'tomato', position: { x: 660, y: 256 }, roomId: 'kitchen' },
  { id: 'pickup_pie_pantry', kind: 'cream_pie', position: { x: 660, y: 482 }, roomId: 'pantry' },
  { id: 'pickup_balloon_small', kind: 'water_balloon', position: { x: 228, y: 344 }, roomId: 'small_party_room' },
] as const;

export const IC_BB_SPAWN: Vec2 = { x: 448, y: 192 };
export const IC_FRIEND_SPAWNS: readonly Vec2[] = [
  { x: 104, y: 224 },
  { x: 104, y: 454 },
  { x: 780, y: 256 },
] as const;

// === STATE SNAPSHOTS ===

export interface InfestedCakeLobbyPlayer {
  playerId: string;
  name: string;
  role: PlayerRole;
  color: string;
  isHost: boolean;
  ability: SurvivorAbility;
  connected: boolean;
}

export interface InfestedCakeLobbySnapshot {
  miniGameId: 'infested_cake';
  phase: InfestedCakePhase;
  hostId: string | null;
  joinDeadlineAt: number | null;
  countdownEndsAt: number | null;
  players: InfestedCakeLobbyPlayer[];
  minPlayers: number;
  maxPlayers: number;
  hasBirthdayBoy: boolean;
  canStart: boolean;
  cancelReason: string | null;
}

export interface InfestedCakePlayerSnapshot {
  playerId: string;
  name: string;
  role: PlayerRole;
  color: string;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: 'idle' | 'walk';
  connected: boolean;
  lifeState: SurvivorLifeState;
  revivesUsed: number;
  maxRevives: number;
  downedAt: number | null;
  downedExpiresAt: number | null;
  reviveProgress: number; // 0..1
  rescuerId: string | null;
  protectedUntil: number;
  hidingSpotId: string | null;
  hideEndsAt: number | null;
  hideCooldownUntil: number;
  carriedThrowable: ThrowableKind | null;
  ability: SurvivorAbility;
  abilityUsed: boolean;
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

export interface InfestedCakeProjectileSnapshot {
  id: string;
  ownerId: string;
  kind: 'cake_ball' | ThrowableKind;
  position: Vec2;
  velocity: Vec2;
  radius: number;
}

export interface InfestedCakePickupSnapshot {
  id: string;
  kind: ThrowableKind;
  position: Vec2;
  available: boolean;
  respawnAt: number | null;
}

export interface InfestedCakeHidingSpotSnapshot {
  id: string;
  label: string;
  kind: HidingSpotKind;
  position: Vec2;
  occupiedById: string | null;
  investigatedUntil: number;
}

export interface InfestedCakeFrostingPuddle {
  id: string;
  ownerId: string;
  position: Vec2;
  radius: number;
  createdAt: number;
  expiresAt: number;
}

export interface InfestedCakeDecoy {
  id: string;
  ownerId: string;
  position: Vec2;
  createdAt: number;
  expiresAt: number;
}

export interface InfestedCakeConfettiBurst {
  id: string;
  ownerId: string;
  position: Vec2;
  radius: number;
  createdAt: number;
  expiresAt: number;
  hitBb: boolean;
}

export interface InfestedCakeStats {
  durationMs: number;
  cakeHits: number;
  throwsAgainstBb: number;
  revivalsCompleted: number;
  playersEliminated: number;
  winner: InfestedCakeWinner;
  reason: string;
}

export interface InfestedCakeMatchSnapshot {
  matchId: string;
  phase: InfestedCakePhase;
  serverTime: number;
  hostId: string | null;
  joinDeadlineAt: number | null;
  countdownEndsAt: number | null;
  activeStartedAt: number | null;
  bbReleaseAt: number | null;
  matchEndsAt: number | null;
  bbReleased: boolean;
  bbDisconnectDeadlineAt: number | null;
  players: InfestedCakePlayerSnapshot[];
  projectiles: InfestedCakeProjectileSnapshot[];
  pickups: InfestedCakePickupSnapshot[];
  hidingSpots: InfestedCakeHidingSpotSnapshot[];
  frostingPuddles: InfestedCakeFrostingPuddle[];
  decoys: InfestedCakeDecoy[];
  confettiBursts: InfestedCakeConfettiBurst[];
  stats: InfestedCakeStats | null;
  cancelReason: string | null;
}

export interface MemeAudioEvent {
  category: MemeAudioCategory;
  soundId: string;
  triggeredAt: number;
  actorId: string;
  targetId: string;
}

export interface InfestedCakeFxEvent {
  kind: 'cake_hit' | 'survivor_hit_bb' | 'bb_immune_hit' | 'revived' | 'eliminated' | 'confetti' | 'investigate';
  position: Vec2;
  timestamp: number;
  label?: string;
}

// === ZOD PAYLOAD SCHEMAS ===

export const miniGameIdSchema = z.enum(['infested_cake', 'coming_soon_1', 'coming_soon_2']);
export const survivorAbilitySchema = z.enum(['frosting_trap', 'decoy_balloon', 'confetti_blast']);
export const teasingEmoteSchema = z.enum([
  'laugh',
  'point_tease',
  'wave',
  'mock_cry',
  'dance',
  'celebrate',
  'run_laugh',
]);

export const miniGameOpenLobbySchema = z.object({
  miniGameId: z.literal('infested_cake'),
});

export const miniGameSelectAbilitySchema = z.object({
  ability: survivorAbilitySchema,
});

export const miniGameThrowSchema = z.object({
  aimX: z.number().finite().min(-1).max(1).optional(),
  aimY: z.number().finite().min(-1).max(1).optional(),
});

export const miniGameReviveSchema = z.object({
  active: z.boolean(),
  targetId: z.string().trim().min(1).max(64).optional(),
});

export const miniGameEmoteSchema = z.object({
  emote: teasingEmoteSchema,
});

export const miniGameEmptySchema = z.object({}).optional();
