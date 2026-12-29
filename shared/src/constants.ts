export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 960;
export const VIEWPORT_WIDTH = 1200;
export const VIEWPORT_HEIGHT = 700;
export const TILE_SIZE = 32;
export const WORLD_COLS = WORLD_WIDTH / TILE_SIZE; // 50
export const WORLD_ROWS = WORLD_HEIGHT / TILE_SIZE; // 30

export const WALL_TOP_TILES = 3; // 96px tall top wall for windows, wainscoting, fireplace, banner, and bunting
export const WALL_SIDE_TILES = 1; // 32px left/right walls
export const WALL_BOTTOM_TILES = 1; // 32px bottom wall

export const PLAYABLE_BOUNDS = {
  minX: WALL_SIDE_TILES * TILE_SIZE, // 32
  maxX: WORLD_WIDTH - WALL_SIDE_TILES * TILE_SIZE, // 1568
  minY: WALL_TOP_TILES * TILE_SIZE, // 96
  maxY: WORLD_HEIGHT - WALL_BOTTOM_TILES * TILE_SIZE, // 928
} as const;

export const MAX_PLAYERS_PER_ROOM = 11;
export const MAX_FRIENDS_PER_ROOM = 10;
export const MAIN_ROOM_CODE = 'PARTY1';
export const PLAYER_NAME_MIN_LENGTH = 1;
export const PLAYER_NAME_MAX_LENGTH = 16;

export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const SIMULATION_TICK_RATE = 30; // Hz
export const SIMULATION_TICK_MS = 1000 / SIMULATION_TICK_RATE;
export const SNAPSHOT_BROADCAST_RATE = 20; // Hz (within 15-20 Hz spec)
export const SNAPSHOT_BROADCAST_MS = 1000 / SNAPSHOT_BROADCAST_RATE;

export const RECONNECT_GRACE_MS = 30_000;
export const INPUT_BUFFER_MAX_PER_TICK = 4;
export const INPUT_RATE_LIMIT_PER_SECOND = 75;
export const INPUT_RATE_WINDOW_MS = 1_000;
export const ACTION_RATE_LIMIT_PER_WINDOW = 60;
export const ACTION_RATE_WINDOW_MS = 10_000;

export const PLAYER_MOVE_SPEED = 192; // px/sec (6 tiles/sec)
export const PLAYER_COLLIDER_RADIUS = 12; // Small foot-level body vs 32x48 sprite
export const PLAYER_MAX_DT_SECONDS = 0.1;
export const PLAYER_INVENTORY_MAX_SLOTS = 6;

export const SPRITE_WIDTH = 32;
export const SPRITE_HEIGHT = 48;

export const BIRTHDAY_BOY_COLOR = '#d9483b';
export const FRIEND_COLORS = [
  '#2f80a0', // Harbor teal
  '#3f8f63', // Meadow sage
  '#7d5ba6', // Mulberry plum
  '#c9822b', // Spiced marigold
  '#c4516f', // Berry rose
  '#3b6fb6', // Cobalt blue
  '#5d8a2f', // Olive leaf
  '#9c563a', // Terracotta
  '#2d8c85', // Sea jade
  '#a67c2e', // Warm ochre
] as const;

export const PLAYER_NAME_REGEX = /^[\p{L}\p{N} _-]+$/u;
export const ROOM_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

// === v0.2 / v0.3 / v1.0 GAMEPLAY CONSTANTS ===

export const BALLOON_COUNT = 12;
export const CAKE_SLICE_COUNT = 4;
export const GIFT_MESSAGE_MAX_LENGTH = 300;
export const GIFT_MAX_PER_ROOM = 32;

import {
  DJ_MEDIA_ITEMS,
  TV_MEDIA_ITEMS,
  type DjMediaItem,
  type TvMediaItem,
} from './generated/mediaManifest.ts';

export { TV_MEDIA_ITEMS, DJ_MEDIA_ITEMS };
export type { TvMediaItem, DjMediaItem };

export const INTERACTION_RANGE_DJ = 126;
export const INTERACTION_RANGE_BALLOON = 88;
export const INTERACTION_RANGE_CAKE = 132;
export const INTERACTION_RANGE_GIFT = 136;
export const INTERACTION_RANGE_TV = 138;
export const INTERACTION_RANGE_PLAYER = 96;
export const INTERACTION_RANGE_WINDOW = 165;
export const INTERACTION_RANGE_FIREPLACE = 148;
export const INTERACTION_RANGE_CANDLES = 138;
export const INTERACTION_RANGE_FRIDGE = 145;
export const INTERACTION_RANGE_SLAP = 112;

export const COOLDOWN_DJ_MS = 220;
export const COOLDOWN_BALLOON_POP_MS = 180;
export const COOLDOWN_CAKE_ACTION_MS = 250;
export const COOLDOWN_GIFT_MS = 400;
export const COOLDOWN_TV_MS = 180;
export const COOLDOWN_AMBIANCE_MS = 180;
export const COOLDOWN_FRIDGE_MS = 180;
export const COOLDOWN_THROW_MS = 800;
export const COOLDOWN_EMOTE_MS = 1200;
export const COOLDOWN_SLAP_MS = 20_000;

export const CAKE_BALL_SPEED = 460; // px/sec
export const CAKE_BALL_RADIUS = 8;
export const CAKE_BALL_LIFETIME_MS = 1500;
export const CAKE_BALL_MAX_ACTIVE = 16;
export const CAKE_STUN_DURATION_MS = 200;
export const CAKE_KNOCKBACK_STRENGTH = 440; // px/sec impulse
export const CAKE_KNOCKBACK_MAX_VELOCITY = 520; // px/sec cap to prevent runaway stacking
export const CAKE_KNOCKBACK_DAMPING = 9.5; // exponential decay factor per second
export const CAKE_HIT_DURATION_MS = 4500;
export const CAKE_SMEAR_DURATION_MS = 9000;
export const CAKE_FED_DURATION_MS = 5000;
export const BALLOON_PROJECTILE_HIT_RADIUS = 26;
export const CAKE_SPLAT_DURATION_MS = 25_000;
export const CAKE_SPLAT_MAX_ACTIVE = 24;
export const FRIDGE_CHILL_DELAY_MS = 20_000;
export const FRIDGE_CHILL_RAMP_MS = 5_000;
export const FIREPLACE_WARMTH_INNER_RADIUS = 115;
export const FIREPLACE_WARMTH_OUTER_RADIUS = 245;
export const INTERACTION_RANGE_SEAT = 86;
export const INTERACTION_RANGE_BOTTLE = 156;
export const BOTTLE_SPIN_DURATION_MS = 3400;
export const COOLDOWN_BOTTLE_SPIN_MS = 3800;
export const BOTTLE_TAG_DURATION_MS = 25_000;
export const BOTTLE_TAG_LABEL = 'CHODU';

export const INTERACTION_RANGE_MINIBAR = 132;
export const COOLDOWN_MINIBAR_MS = 250;
export const COOLDOWN_SPILL_MS = 500;
export const DRINK_SPILL_DURATION_MS = 32_000;
export const DRINK_SPILL_MAX_ACTIVE = 18;
export const DRINK_SPILL_RADIUS = 32;
export const DRINK_SPILL_ANIM_MS = 750;
export const SLIP_FALL_DURATION_MS = 1_100;
export const SLIP_IMMUNITY_MS = 2_600;
export const SLIP_CHECK_CHANCE_PER_SEC = 0.72;
export const SLIP_SLIDE_SPEED = 245;
export const SLIP_SLIDE_WET_DAMPING = 2.0;
export const SLIP_SLIDE_DRY_DAMPING = 8.5;
export const SMOKE_EFFECT_DURATION_MS = 20_000;

export const INTERACTION_RANGE_TOILET = 112;
export const COOLDOWN_TOILET_MS = 2_400;
export const TOILET_TAG_DURATION_MS = 50_000;
export const TOILET_TAG_LABEL = 'HAGGU';
export const TOILET_FLUSH_ANIM_MS = 2_600;

export const DRINK_BOTTLE_COLORS = [
  '#f2a65a', // Golden whiskey
  '#5ec7e8', // Blue ice fizz
  '#d9536f', // Berry mocktail
  '#66c97a', // Green lime splash
  '#c48ad1', // Grape punch
] as const;

export const INTERACTION_RANGE_WAITRESS = 114;
export const INTERACTION_RANGE_WAITRESS_CORNER = 138;
export const COOLDOWN_STAFF_ACTION_MS = 280;
export const EATING_SNACK_DURATION_MS = 2_200;
export const EATING_DINNER_DURATION_MS = 2_800;
export const STAFF_WALK_SPEED = 118; // px/sec calm friendly server pace
export const STAFF_SPEECH_DURATION_MS = 3_800;

export const SNACK_CATALOG = [
  { id: 'samosa', label: 'Crispy Samosa', shortLabel: 'Samosa', color: '#d99838' },
  { id: 'burger', label: 'Mini Slider', shortLabel: 'Slider', color: '#c47438' },
  { id: 'nachos', label: 'Loaded Nachos', shortLabel: 'Nachos', color: '#e6b83d' },
  { id: 'fries', label: 'Golden Fries', shortLabel: 'Fries', color: '#f2c94c' },
  { id: 'cupcake', label: 'Berry Cupcake', shortLabel: 'Cupcake', color: '#e07a9c' },
] as const;
export type SnackKind = (typeof SNACK_CATALOG)[number]['id'];

export const CAKE_PHYSICS_CONFIG = {
  stunDurationMs: CAKE_STUN_DURATION_MS,
  throwCooldownMs: COOLDOWN_THROW_MS,
  projectileLifetimeMs: CAKE_BALL_LIFETIME_MS,
  projectileSpeed: CAKE_BALL_SPEED,
  projectileRadius: CAKE_BALL_RADIUS,
  maxActiveProjectiles: CAKE_BALL_MAX_ACTIVE,
  knockbackStrength: CAKE_KNOCKBACK_STRENGTH,
  maxKnockbackVelocity: CAKE_KNOCKBACK_MAX_VELOCITY,
  knockbackDamping: CAKE_KNOCKBACK_DAMPING,
  balloonHitRadius: BALLOON_PROJECTILE_HIT_RADIUS,
} as const;

export const ITEM_TYPE_GOLDEN_KEY = 'golden_key';
export const ITEM_TYPE_CAKE_SLICE = 'cake_slice';
export const ITEM_TYPE_FRESH_CAKE = 'fresh_cake';
export const ITEM_TYPE_DRINK_BOTTLE = 'drink_bottle';
export const ITEM_TYPE_SNACK = 'party_snack';

export const EFFECT_CAKE_HIT = 'cake_hit';
export const EFFECT_CAKE_STUNNED = 'cake_stunned';
export const EFFECT_CAKE_SMEARED = 'cake_smeared';
export const EFFECT_CAKE_FED = 'cake_fed';
export const EFFECT_BOTTLE_TAGGED = 'bottle_tagged';
export const EFFECT_TOILET_TAGGED = 'toilet_tagged';
export const EFFECT_SMOKING = 'smoking';
export const EFFECT_SPILLING = 'spilling_drink';
export const EFFECT_SLIP_FALL = 'slip_fall';
export const EFFECT_SLIDING = 'wet_sliding';
export const EFFECT_EATING_SNACK = 'eating_snack';
export const EFFECT_EATING_DINNER = 'eating_dinner';

export const UPLOADED_TRACK_URL = '/assets/aistudio/muc_c97cecc3.mp3';
export const SLAP_SOUND_URL = '/assets/aistudio/freesound_community-hard-slap-46388_4cb085b8.mp3';

export interface DjTrackInfo {
  index: number;
  id: string;
  title: string;
  artist: string;
  bpm: number;
  source: 'synth' | 'audio';
  synthPattern?: 0 | 1 | 2;
  url?: string;
  durationMs: number;
}

const BUILTIN_DJ_TRACKS: readonly Omit<DjTrackInfo, 'index'>[] = [
  {
    id: 'sunset_groove',
    title: 'Sunset Groove',
    artist: 'Party Synth',
    bpm: 116,
    source: 'synth',
    synthPattern: 0,
    durationMs: 16_552,
  },
  {
    id: 'pixel_confetti',
    title: 'Pixel Confetti',
    artist: 'Chiptune Crew',
    bpm: 128,
    source: 'synth',
    synthPattern: 1,
    durationMs: 15_000,
  },
  {
    id: 'candlelight_jam',
    title: 'Candlelight Jam',
    artist: 'Lo-Fi Keys',
    bpm: 94,
    source: 'synth',
    synthPattern: 2,
    durationMs: 20_426,
  },
  {
    id: 'birthday_anthem',
    title: 'Birthday Party Anthem',
    artist: 'Special Track',
    bpm: 124,
    source: 'audio',
    url: UPLOADED_TRACK_URL,
    durationMs: 10_000,
  },
];

const DISCOVERED_DJ_TRACKS: readonly Omit<DjTrackInfo, 'index'>[] = DJ_MEDIA_ITEMS.map((item) => ({
  id: item.id,
  title: item.title,
  artist: 'Party Library',
  bpm: 120,
  source: 'audio' as const,
  url: item.url,
  durationMs: 180_000,
}));

export const DJ_TRACKS: readonly DjTrackInfo[] = [...DISCOVERED_DJ_TRACKS, ...BUILTIN_DJ_TRACKS].map(
  (track, index) => ({
    ...track,
    index,
  }),
);

export function getDjTrackById(trackId: string): DjTrackInfo | undefined {
  return DJ_TRACKS.find((track) => track.id === trackId);
}

export function getTvMediaById(imageId: string): TvMediaItem | undefined {
  return TV_MEDIA_ITEMS.find((item) => item.id === imageId);
}

export const INTERACTION_RANGE_COUPLE_DANCE = 240;
export const INTERACTION_RANGE_GROUP_DANCE = 280;

export const PARTY_EMOTES = [
  'wave',
  'cheer',
  'heart',
  'laugh',
  'party',
  'cake',
  'dance_wiggle',
  'dance_chicken',
  'dance_disco',
  'clap',
  'jump',
  'couple_waltz',
  'couple_twirl',
  'group_conga',
  'group_circle',
  'group_wave',
  'slap',
] as const;
export type PartyEmote = (typeof PARTY_EMOTES)[number];

export type EmoteCategory = 'quick' | 'dance' | 'action' | 'tease' | 'couple' | 'group';

export interface EmoteMeta {
  label: string;
  shortLabel: string;
  symbol: string;
  category: EmoteCategory;
  durationMs: number;
  maxParticipants?: number;
}

export const EMOTE_META: Record<PartyEmote, EmoteMeta> = {
  wave: { label: 'Wave', shortLabel: 'Wave', symbol: '👋', category: 'quick', durationMs: 3000 },
  cheer: { label: 'Cheer', shortLabel: 'Cheer', symbol: '🙌', category: 'quick', durationMs: 3000 },
  heart: { label: 'Heart', shortLabel: 'Heart', symbol: '❤️', category: 'quick', durationMs: 3000 },
  laugh: { label: 'Laugh', shortLabel: 'Laugh', symbol: '😄', category: 'quick', durationMs: 3000 },
  party: { label: 'Party', shortLabel: 'Party', symbol: '🎉', category: 'quick', durationMs: 3000 },
  cake: { label: 'Cake', shortLabel: 'Cake', symbol: '🍰', category: 'quick', durationMs: 3000 },
  dance_wiggle: {
    label: 'Wiggle Dance',
    shortLabel: 'Wiggle',
    symbol: '🕺',
    category: 'dance',
    durationMs: 4000,
  },
  dance_chicken: {
    label: 'Chicken Dance',
    shortLabel: 'Chicken',
    symbol: '🐔',
    category: 'dance',
    durationMs: 5000,
  },
  dance_disco: {
    label: 'Disco Fever',
    shortLabel: 'Disco',
    symbol: '🪩',
    category: 'dance',
    durationMs: 10000,
  },
  clap: {
    label: 'Clapping',
    shortLabel: 'Clap',
    symbol: '👏',
    category: 'action',
    durationMs: 6000,
  },
  jump: {
    label: 'Jump Around',
    shortLabel: 'Jump',
    symbol: '🦘',
    category: 'action',
    durationMs: 5000,
  },
  couple_waltz: {
    label: 'Couple Waltz',
    shortLabel: 'Waltz',
    symbol: '💃',
    category: 'couple',
    durationMs: 8000,
    maxParticipants: 2,
  },
  couple_twirl: {
    label: 'Couple Twirl',
    shortLabel: 'Twirl',
    symbol: '💞',
    category: 'couple',
    durationMs: 8000,
    maxParticipants: 2,
  },
  group_conga: {
    label: 'Conga Line',
    shortLabel: 'Conga',
    symbol: '🚂',
    category: 'group',
    durationMs: 10000,
    maxParticipants: 4,
  },
  group_circle: {
    label: 'Circle Dance',
    shortLabel: 'Circle',
    symbol: '⭕',
    category: 'group',
    durationMs: 10000,
    maxParticipants: 4,
  },
  group_wave: {
    label: 'Party Wave',
    shortLabel: 'Wave',
    symbol: '🌊',
    category: 'group',
    durationMs: 8000,
    maxParticipants: 4,
  },
  slap: {
    label: 'Teasing Slap',
    shortLabel: 'Slap',
    symbol: '👋',
    category: 'tease',
    durationMs: 1400,
  },
};

export const BALLOON_PALETTE = [
  '#e05a5a',
  '#f2b84b',
  '#4ea89b',
  '#8c6bb1',
  '#e88354',
  '#5d8fc2',
  '#d96b98',
  '#6db368',
  '#e6c14d',
  '#4ab3c4',
  '#c95f6a',
  '#a678d1',
] as const;
