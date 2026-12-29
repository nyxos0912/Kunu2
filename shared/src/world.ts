import {
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_CAKE,
  INTERACTION_RANGE_DJ,
  INTERACTION_RANGE_GIFT,
  INTERACTION_RANGE_TV,
  PLAYABLE_BOUNDS,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.ts';
import type { Rect, Vec2 } from './types.ts';

export type FurnitureKind =
  | 'banquet_table'
  | 'cake_table'
  | 'dj_booth'
  | 'speaker'
  | 'gift_table'
  | 'present_pile'
  | 'chair_north'
  | 'chair_south'
  | 'chair_west'
  | 'chair_east'
  | 'sideboard_table'
  | 'display_console'
  | 'bookshelf'
  | 'fireplace'
  | 'grandfather_clock'
  | 'mini_bar'
  | 'sofa_lounge'
  | 'tv_sofa_north'
  | 'tv_sofa_south'
  | 'tv_sofa_west'
  | 'tv_sofa_east'
  | 'loveseat_east'
  | 'coffee_table'
  | 'round_table'
  | 'bistro_chair'
  | 'armchair'
  | 'entry_bench'
  | 'coat_rack'
  | 'potted_plant'
  | 'tall_tree'
  | 'floor_lamp'
  | 'record_stand'
  | 'tv_stand'
  | 'cake_fridge'
  | 'waitress_counter'
  | 'toilet';

export interface FurnitureProp {
  id: string;
  kind: FurnitureKind;
  /** Visual bounding box in world coordinates (top-left origin). */
  rect: Rect;
  /** Compact foot-level solid collision box. Null means walkable decoration. */
  collider: Rect | null;
  /** Baseline Y used for depth sorting against characters. */
  sortY: number;
  variant?: number;
}

export interface RugDecal {
  id: string;
  rect: Rect;
  primaryColor: string;
  borderColor: string;
  accentColor: string;
}

export interface WindowPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BuntingPlacement {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  droop: number;
}

export interface FramedArtPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  variant: number;
}

export type PartyZoneId =
  | 'dj_corner'
  | 'balloon_area'
  | 'cake_area'
  | 'social_area'
  | 'gift_corner'
  | 'tv_area';

export interface PartyZoneDefinition {
  id: PartyZoneId;
  label: string;
  center: Vec2;
  bounds: Rect;
  interactionRadius: number;
}

export interface WorldDefinition {
  width: number;
  height: number;
  tileSize: number;
  playableBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  zones: Record<PartyZoneId, PartyZoneDefinition>;
  balloonAnchors: Vec2[];
  rugs: RugDecal[];
  windows: WindowPlacement[];
  buntings: BuntingPlacement[];
  framedArt: FramedArtPlacement[];
  furniture: FurnitureProp[];
  spawnPoints: Vec2[];
}

export const BALLOON_ANCHORS: Vec2[] = [
  // 4 x 3 spacious floating balloon cluster inside the upper-right Balloon Area
  { x: 1188, y: 184 },
  { x: 1284, y: 176 },
  { x: 1380, y: 186 },
  { x: 1476, y: 178 },
  { x: 1182, y: 266 },
  { x: 1278, y: 258 },
  { x: 1378, y: 268 },
  { x: 1478, y: 260 },
  { x: 1192, y: 344 },
  { x: 1288, y: 338 },
  { x: 1386, y: 346 },
  { x: 1474, y: 340 },
];

export const PARTY_ZONES: Record<PartyZoneId, PartyZoneDefinition> = {
  dj_corner: {
    id: 'dj_corner',
    label: 'DJ Corner',
    center: { x: 204, y: 176 },
    bounds: { x: 48, y: 100, width: 348, height: 224 },
    interactionRadius: INTERACTION_RANGE_DJ,
  },
  balloon_area: {
    id: 'balloon_area',
    label: 'Balloon Area',
    center: { x: 1330, y: 260 },
    bounds: { x: 1136, y: 108, width: 416, height: 288 },
    interactionRadius: INTERACTION_RANGE_BALLOON,
  },
  cake_area: {
    id: 'cake_area',
    label: 'Cake Area',
    center: { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 }, // exact center: 800, 480
    bounds: { x: 644, y: 376, width: 312, height: 212 },
    interactionRadius: INTERACTION_RANGE_CAKE,
  },
  social_area: {
    id: 'social_area',
    label: 'Social Area',
    center: { x: 280, y: 616 },
    bounds: { x: 56, y: 452, width: 520, height: 396 },
    interactionRadius: 0,
  },
  gift_corner: {
    id: 'gift_corner',
    label: 'Gift Corner',
    center: { x: 1368, y: 742 },
    bounds: { x: 1180, y: 584, width: 364, height: 312 },
    interactionRadius: INTERACTION_RANGE_GIFT,
  },
  tv_area: {
    id: 'tv_area',
    label: 'Shared TV',
    center: { x: 202, y: 406 },
    bounds: { x: 108, y: 342, width: 188, height: 120 },
    interactionRadius: INTERACTION_RANGE_TV,
  },
};

export const PARTY_ROOM_WORLD: WorldDefinition = {
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT,
  tileSize: TILE_SIZE,
  playableBounds: PLAYABLE_BOUNDS,
  zones: PARTY_ZONES,
  balloonAnchors: BALLOON_ANCHORS,
  rugs: [
    // Zone 1: DJ Corner dance floor rug (upper-left)
    {
      id: 'rug_dj',
      rect: { x: 80, y: 116, width: 292, height: 204 },
      primaryColor: '#37284f',
      borderColor: '#d9a45b',
      accentColor: '#e8d8ff',
    },
    // Zone 2: Balloon Area pastel-rose rug (upper-right)
    {
      id: 'rug_balloons',
      rect: { x: 1140, y: 128, width: 392, height: 256 },
      primaryColor: '#4e2f3d',
      borderColor: '#e0a96b',
      accentColor: '#f7e6cf',
    },
    // Zone 3: Grand central Cake Area carpet (exact room center 800, 480)
    {
      id: 'rug_center',
      rect: { x: 604, y: 374, width: 392, height: 212 },
      primaryColor: '#8a3735',
      borderColor: '#d9a45b',
      accentColor: '#f2e0c2',
    },
    // Zone 4: West fireside Social Area 4-seat bottle lounge rug (centered below TV)
    {
      id: 'rug_lounge_west',
      rect: { x: 68, y: 464, width: 304, height: 264 },
      primaryColor: '#375852',
      borderColor: '#c9a66b',
      accentColor: '#e8d7b9',
    },
    // Zone 5: Gift Corner emerald-plum rug (lower-right)
    {
      id: 'rug_gifts',
      rect: { x: 1200, y: 616, width: 320, height: 256 },
      primaryColor: '#3c4b5c',
      borderColor: '#e6b355',
      accentColor: '#f4e8d2',
    },
    // Hearth runner in front of north fireplace
    {
      id: 'rug_hearth',
      rect: { x: 704, y: 126, width: 192, height: 60 },
      primaryColor: '#6d312e',
      borderColor: '#d6a04e',
      accentColor: '#f0dfbe',
    },
    // Grand southern entryway runner & mat
    {
      id: 'rug_entry_runner',
      rect: { x: 720, y: 716, width: 160, height: 204 },
      primaryColor: '#5c3c2f',
      borderColor: '#cfa05a',
      accentColor: '#ebd4af',
    },
    // Waitress Corner & Mini Bar service runner (connects food/snacks counter with the bar)
    {
      id: 'rug_waitress_corner',
      rect: { x: 472, y: 144, width: 236, height: 48 },
      primaryColor: '#5e312c',
      borderColor: '#e0a96b',
      accentColor: '#f7e6cf',
    },
  ],
  windows: [
    { x: 196, y: 18, width: 108, height: 58 },
    { x: 472, y: 18, width: 108, height: 58 },
    { x: 1020, y: 18, width: 108, height: 58 },
    { x: 1296, y: 18, width: 108, height: 58 },
  ],
  buntings: [
    { startX: 48, startY: 22, endX: 432, endY: 26, droop: 32 },
    { startX: 432, startY: 26, endX: 720, endY: 22, droop: 26 },
    { startX: 880, startY: 22, endX: 1168, endY: 26, droop: 26 },
    { startX: 1168, startY: 26, endX: 1552, endY: 22, droop: 32 },
  ],
  framedArt: [
    { x: 110, y: 26, width: 48, height: 36, variant: 0 },
    { x: 356, y: 26, width: 52, height: 36, variant: 1 },
    { x: 616, y: 26, width: 48, height: 36, variant: 2 },
    { x: 936, y: 26, width: 48, height: 36, variant: 2 },
    { x: 1192, y: 26, width: 52, height: 36, variant: 1 },
    { x: 1442, y: 26, width: 48, height: 36, variant: 0 },
  ],
  furniture: [
    // === NORTH FEATURE WALL ===
    {
      id: 'fireplace_north',
      kind: 'fireplace',
      rect: { x: 720, y: 22, width: 160, height: 116 },
      collider: { x: 726, y: 92, width: 148, height: 42 },
      sortY: 132,
    },
    {
      id: 'waitress_counter_north',
      kind: 'waitress_counter',
      rect: { x: 484, y: 78, width: 98, height: 68 },
      collider: { x: 488, y: 100, width: 90, height: 42 },
      sortY: 144,
    },
    {
      id: 'mini_bar_north',
      kind: 'mini_bar',
      rect: { x: 590, y: 38, width: 118, height: 106 },
      collider: { x: 594, y: 96, width: 110, height: 42 },
      sortY: 138,
    },
    {
      id: 'bookshelf_north_right',
      kind: 'bookshelf',
      rect: { x: 904, y: 40, width: 104, height: 104 },
      collider: { x: 908, y: 96, width: 96, height: 42 },
      sortY: 138,
    },
    {
      id: 'bookshelf_nw_far',
      kind: 'bookshelf',
      rect: { x: 384, y: 40, width: 92, height: 104 },
      collider: { x: 388, y: 96, width: 84, height: 42 },
      sortY: 138,
    },
    {
      id: 'bookshelf_ne_far',
      kind: 'bookshelf',
      rect: { x: 1124, y: 40, width: 92, height: 104 },
      collider: { x: 1128, y: 96, width: 84, height: 42 },
      sortY: 138,
    },
    {
      id: 'fridge_cake_wall',
      kind: 'cake_fridge',
      rect: { x: 1028, y: 74, width: 80, height: 78 },
      collider: { x: 1032, y: 108, width: 72, height: 38 },
      sortY: 146,
    },

    // === ZONE 1: DJ CORNER (Upper-Left) ===
    {
      id: 'dj_speaker_left',
      kind: 'speaker',
      rect: { x: 86, y: 120, width: 38, height: 68 },
      collider: { x: 88, y: 136, width: 34, height: 48 },
      sortY: 184,
      variant: 0,
    },
    {
      id: 'dj_booth_main',
      kind: 'dj_booth',
      rect: { x: 134, y: 132, width: 140, height: 64 },
      collider: { x: 138, y: 142, width: 132, height: 46 },
      sortY: 192,
    },
    {
      id: 'dj_speaker_right',
      kind: 'speaker',
      rect: { x: 284, y: 120, width: 38, height: 68 },
      collider: { x: 286, y: 136, width: 34, height: 48 },
      sortY: 184,
      variant: 1,
    },
    {
      id: 'record_stand_dj',
      kind: 'record_stand',
      rect: { x: 332, y: 244, width: 64, height: 52 },
      collider: { x: 336, y: 254, width: 56, height: 36 },
      sortY: 290,
    },

    // === BANQUET DINING TABLE (Social Area North, clear open aisle south before Cake Table) ===
    {
      id: 'banquet_table_main',
      kind: 'banquet_table',
      rect: { x: 580, y: 214, width: 440, height: 100 },
      collider: { x: 586, y: 230, width: 428, height: 68 },
      sortY: 304,
    },
    {
      id: 'chair_n_1',
      kind: 'chair_north',
      rect: { x: 618, y: 186, width: 34, height: 36 },
      collider: { x: 622, y: 196, width: 26, height: 44 },
      sortY: 214,
    },
    {
      id: 'chair_n_2',
      kind: 'chair_north',
      rect: { x: 726, y: 186, width: 34, height: 36 },
      collider: { x: 730, y: 196, width: 26, height: 44 },
      sortY: 214,
    },
    {
      id: 'chair_n_3',
      kind: 'chair_north',
      rect: { x: 838, y: 186, width: 34, height: 36 },
      collider: { x: 842, y: 196, width: 26, height: 44 },
      sortY: 214,
    },
    {
      id: 'chair_n_4',
      kind: 'chair_north',
      rect: { x: 948, y: 186, width: 34, height: 36 },
      collider: { x: 952, y: 196, width: 26, height: 44 },
      sortY: 214,
    },
    {
      id: 'chair_s_1',
      kind: 'chair_south',
      rect: { x: 618, y: 306, width: 34, height: 38 },
      collider: { x: 622, y: 292, width: 26, height: 44 },
      sortY: 338,
    },
    {
      id: 'chair_s_2',
      kind: 'chair_south',
      rect: { x: 726, y: 306, width: 34, height: 38 },
      collider: { x: 730, y: 292, width: 26, height: 44 },
      sortY: 338,
    },
    {
      id: 'chair_s_3',
      kind: 'chair_south',
      rect: { x: 838, y: 306, width: 34, height: 38 },
      collider: { x: 842, y: 292, width: 26, height: 44 },
      sortY: 338,
    },
    {
      id: 'chair_s_4',
      kind: 'chair_south',
      rect: { x: 948, y: 306, width: 34, height: 38 },
      collider: { x: 952, y: 292, width: 26, height: 44 },
      sortY: 338,
    },
    {
      id: 'chair_w_1',
      kind: 'chair_west',
      rect: { x: 540, y: 244, width: 38, height: 42 },
      collider: { x: 546, y: 254, width: 46, height: 24 },
      sortY: 280,
    },
    {
      id: 'chair_e_1',
      kind: 'chair_east',
      rect: { x: 1022, y: 244, width: 38, height: 42 },
      collider: { x: 1008, y: 254, width: 46, height: 24 },
      sortY: 280,
    },

    // === ZONE 3: CENTRAL CAKE AREA (Exact Center: 800, 480) ===
    {
      id: 'cake_table_center',
      kind: 'cake_table',
      rect: { x: 736, y: 440, width: 128, height: 80 },
      collider: { x: 742, y: 454, width: 116, height: 54 },
      sortY: 512,
    },

    // === ZONE 4: WEST SOCIAL LOUNGE & SHARED TV ===
    {
      id: 'tv_console_main',
      kind: 'tv_stand',
      rect: { x: 140, y: 356, width: 124, height: 74 },
      collider: { x: 144, y: 386, width: 116, height: 40 },
      sortY: 424,
    },
    {
      id: 'tv_sofa_north',
      kind: 'tv_sofa_north',
      rect: { x: 186, y: 478, width: 68, height: 60 },
      collider: { x: 192, y: 488, width: 56, height: 42 },
      sortY: 534,
    },
    {
      id: 'tv_sofa_west',
      kind: 'tv_sofa_west',
      rect: { x: 86, y: 556, width: 58, height: 64 },
      collider: { x: 90, y: 566, width: 50, height: 46 },
      sortY: 616,
    },
    {
      id: 'coffee_table_west',
      kind: 'coffee_table',
      rect: { x: 164, y: 565, width: 112, height: 58 },
      collider: { x: 168, y: 573, width: 104, height: 42 },
      sortY: 618,
    },
    {
      id: 'tv_sofa_east',
      kind: 'tv_sofa_east',
      rect: { x: 296, y: 556, width: 58, height: 64 },
      collider: { x: 300, y: 566, width: 50, height: 46 },
      sortY: 616,
    },
    {
      id: 'tv_sofa_south',
      kind: 'tv_sofa_south',
      rect: { x: 186, y: 652, width: 68, height: 58 },
      collider: { x: 192, y: 660, width: 56, height: 42 },
      sortY: 706,
    },
    {
      id: 'toilet_west',
      kind: 'toilet',
      rect: { x: 34, y: 736, width: 92, height: 88 },
      collider: { x: 34, y: 746, width: 66, height: 50 },
      sortY: 800,
    },
    {
      id: 'loveseat_east_mid',
      kind: 'loveseat_east',
      rect: { x: 1364, y: 456, width: 144, height: 60 },
      collider: { x: 1368, y: 466, width: 136, height: 42 },
      sortY: 510,
    },

    // === ZONE 5: GIFT CORNER (Lower-Right) ===
    {
      id: 'gift_table_main',
      kind: 'gift_table',
      rect: { x: 1280, y: 696, width: 176, height: 74 },
      collider: { x: 1284, y: 708, width: 168, height: 52 },
      sortY: 762,
    },
    {
      id: 'present_pile_left',
      kind: 'present_pile',
      rect: { x: 1218, y: 794, width: 62, height: 48 },
      collider: { x: 1222, y: 806, width: 54, height: 32 },
      sortY: 836,
      variant: 0,
    },
    {
      id: 'present_pile_right',
      kind: 'present_pile',
      rect: { x: 1424, y: 798, width: 64, height: 48 },
      collider: { x: 1428, y: 810, width: 56, height: 32 },
      sortY: 840,
      variant: 1,
    },

    // === SOUTH BISTRO CORNERS & ENTRY FOYER ===
    {
      id: 'round_table_sw',
      kind: 'round_table',
      rect: { x: 404, y: 786, width: 58, height: 56 },
      collider: { x: 410, y: 798, width: 46, height: 36 },
      sortY: 834,
    },
    {
      id: 'bistro_chair_sw_l',
      kind: 'bistro_chair',
      rect: { x: 332, y: 798, width: 32, height: 40 },
      collider: { x: 336, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'bistro_chair_sw_r',
      kind: 'bistro_chair',
      rect: { x: 502, y: 798, width: 32, height: 40 },
      collider: { x: 506, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'entry_bench_s',
      kind: 'entry_bench',
      rect: { x: 582, y: 848, width: 104, height: 46 },
      collider: { x: 586, y: 856, width: 96, height: 32 },
      sortY: 888,
    },
    {
      id: 'coat_rack_s',
      kind: 'coat_rack',
      rect: { x: 924, y: 818, width: 36, height: 76 },
      collider: { x: 930, y: 866, width: 24, height: 22 },
      sortY: 888,
    },

    // === INDOOR TREES, POTTED PLANTS & WARM FLOOR LAMPS ===
    {
      id: 'tree_nw',
      kind: 'tall_tree',
      rect: { x: 42, y: 84, width: 52, height: 82 },
      collider: { x: 52, y: 132, width: 32, height: 26 },
      sortY: 160,
    },
    {
      id: 'tree_ne',
      kind: 'tall_tree',
      rect: { x: 1506, y: 84, width: 52, height: 82 },
      collider: { x: 1516, y: 132, width: 32, height: 26 },
      sortY: 160,
    },
    {
      id: 'plant_sw',
      kind: 'potted_plant',
      rect: { x: 54, y: 848, width: 42, height: 54 },
      collider: { x: 61, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 0,
    },
    {
      id: 'plant_se',
      kind: 'potted_plant',
      rect: { x: 1504, y: 848, width: 42, height: 54 },
      collider: { x: 1511, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 1,
    },
    {
      id: 'plant_mid_w',
      kind: 'potted_plant',
      rect: { x: 48, y: 340, width: 42, height: 54 },
      collider: { x: 55, y: 366, width: 28, height: 24 },
      sortY: 390,
      variant: 1,
    },
    {
      id: 'lamp_nw',
      kind: 'floor_lamp',
      rect: { x: 336, y: 98, width: 32, height: 64 },
      collider: { x: 342, y: 138, width: 20, height: 18 },
      sortY: 156,
    },
    {
      id: 'lamp_ne',
      kind: 'floor_lamp',
      rect: { x: 1236, y: 98, width: 32, height: 64 },
      collider: { x: 1242, y: 138, width: 20, height: 18 },
      sortY: 156,
    },
    {
      id: 'lamp_sw_lounge',
      kind: 'floor_lamp',
      rect: { x: 52, y: 446, width: 32, height: 64 },
      collider: { x: 58, y: 486, width: 20, height: 18 },
      sortY: 504,
    },
    {
      id: 'lamp_se_gifts',
      kind: 'floor_lamp',
      rect: { x: 1500, y: 636, width: 32, height: 64 },
      collider: { x: 1506, y: 676, width: 20, height: 18 },
      sortY: 694,
    },
  ],
  // Spacious spawn positions around the southern central foyer facing the Cake Table at (800, 480)
  spawnPoints: [
    { x: 800, y: 626 },
    { x: 704, y: 664 },
    { x: 896, y: 664 },
    { x: 800, y: 724 },
    { x: 640, y: 626 },
    { x: 960, y: 626 },
    { x: 620, y: 716 },
    { x: 980, y: 716 },
    { x: 720, y: 760 },
    { x: 880, y: 760 },
    { x: 800, y: 792 },
  ],
};

export const WORLD_FURNITURE_COLLIDERS: readonly Rect[] = PARTY_ROOM_WORLD.furniture
  .map((item) => item.collider)
  .filter((rect): rect is Rect => rect !== null);

export const BOTTLE_LOUNGE_SEAT_IDS = [
  'tv_sofa_north_seat',
  'tv_sofa_east_seat',
  'tv_sofa_south_seat',
  'tv_sofa_west_seat',
] as const;

export function getBottleTableCenter(): Vec2 {
  const table = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'coffee_table_west');
  if (table) {
    return {
      x: table.rect.x + table.rect.width * 0.5,
      y: table.rect.y + 23,
    };
  }
  return { x: 220, y: 588 };
}

export function getMiniBarAnchor(): Vec2 {
  const bar = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'mini_bar');
  if (bar) {
    return { x: bar.rect.x + bar.rect.width * 0.5, y: bar.rect.y + bar.rect.height };
  }
  return { x: 649, y: 144 };
}

export function getWaitressCornerAnchor(): Vec2 {
  const counter = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'waitress_counter');
  if (counter) {
    return { x: counter.rect.x + counter.rect.width * 0.5, y: counter.rect.y + counter.rect.height + 6 };
  }
  return { x: 533, y: 152 };
}

export function getToiletAnchor(): Vec2 {
  const toilet = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'toilet');
  if (toilet) {
    return { x: toilet.rect.x + toilet.rect.width - 14, y: toilet.rect.y + toilet.rect.height * 0.62 };
  }
  return { x: 112, y: 790 };
}
