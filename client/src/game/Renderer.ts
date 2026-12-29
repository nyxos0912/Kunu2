import {
  BOTTLE_TAG_LABEL,
  CAKE_BALL_RADIUS,
  COZY_CHAT_LINES,
  DJ_TRACKS,
  EFFECT_BOTTLE_TAGGED,
  EFFECT_TOILET_TAGGED,
  EMOTE_META,
  FIREPLACE_WARMTH_OUTER_RADIUS,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  TOILET_TAG_LABEL,
  WORLD_FURNITURE_COLLIDERS,
  clamp,
  findSeatById,
  getEffectiveChillIntensity,
  getFireplaceAnchor,
  getFireplaceWarmthAt,
  getSeatChatGroupKey,
  getTableDinnerSpotForSeat,
  getTableDrinkSpotForSeat,
  getTvMediaById,
  isRoomInCompleteDarkness,
  type AmbianceState,
  type BalloonPublic,
  type BottleState,
  type CakeBallSnapshot,
  type CakeFloorSplat,
  type CakeStateSnapshot,
  type DinnerOrderState,
  type DjState,
  type DrinkSpill,
  type FurnitureProp,
  type GiftSummary,
  type PartyEmote,
  type PlayerRole,
  type RoomSeat,
  type StaffNpcState,
  type StaffStateSnapshot,
  type TvState,
  type Vec2,
} from '@shared/index.ts';
import { AssetLoader, FACING_TO_ROW } from './AssetLoader.ts';
import { Camera } from './Camera.ts';
import type { RenderableEntity } from './EntityManager.ts';
import {
  buildCharacterSpriteSheet,
  buildStaticWorldCanvas,
  drawFurnitureProp,
} from './SpriteSheetFactory.ts';
import { World } from './World.ts';

const BUNTING_COLORS = ['#d94e4e', '#f2b84b', '#3f8f63', '#3b7ea1', '#f7efe2'];
const MAX_PARTICLES = 280;
const RABBIT_BAND_DURATION_MS = 9000;
const RABBIT_POP_OUT_MS = 420;
const RABBIT_WAVE_START_MS = 8100;
const RABBIT_HIDE_START_MS = 8450;

// 8x4 pixel-art glowing LED dance floor centered directly in front of dj_booth_main (x: 134..274, y: 132..196)
const DJ_FLOOR = {
  x: 88,
  y: 202,
  width: 232,
  height: 120,
  cols: 8,
  rows: 4,
  pad: 5,
  gap: 2,
  tileSize: 26,
} as const;
const DJ_FLOOR_PALETTE = [
  '180, 93, 240', // neon violet
  '74, 227, 212', // electric cyan
  '255, 92, 207', // hot magenta
  '242, 193, 78', // warm gold
  '98, 174, 255', // ice blue
] as const;

export interface ActiveEmoteBubble {
  playerId: string;
  emote: PartyEmote;
  startedAt: number;
  expiresAt: number;
  groupId?: string;
  participantIds?: string[];
  groupIndex?: number;
  groupSize?: number;
}

export interface WorldPromptOverlay {
  position: Vec2;
  keyLabel: string;
  actionLabel: string;
}

export interface CakeAimPreview {
  playerId: string;
  dirX: number;
  dirY: number;
}

export interface DynamicWorldRenderState {
  dj: DjState | null;
  tv: TvState | null;
  ambiance: AmbianceState | null;
  balloons: readonly BalloonPublic[];
  cake: CakeStateSnapshot | null;
  gifts: readonly GiftSummary[];
  projectiles: readonly CakeBallSnapshot[];
  floorSplats?: readonly CakeFloorSplat[];
  drinkSpills?: readonly DrinkSpill[];
  staff?: StaffStateSnapshot | null;
  bottle?: BottleState | null;
  highlightedBalloonId: string | null;
  emotes: readonly ActiveEmoteBubble[];
  prompt: WorldPromptOverlay | null;
  localRole: PlayerRole | null;
  cakeUnlockAnimUntil: number;
  cakeCutAnimUntil: number;
  rabbitBandStartAt?: number;
  toiletFlushUntil?: number;
  finaleUntil: number;
  aimPreview: CakeAimPreview | null;
  throwAnimByPlayer?: ReadonlyMap<string, number>;
  hitFlashByPlayer?: ReadonlyMap<string, number>;
  slapRecoilByPlayer?: ReadonlyMap<string, { until: number; dirX: number; dirY: number }>;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'square' | 'shard';
}

interface FloatingImpactText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingEmojiPop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  symbol: string;
  size: number;
  life: number;
  maxLife: number;
  wobblePhase: number;
  wobbleAmp: number;
  rotAmp: number;
}

interface CachedTvImage {
  url: string;
  img: HTMLImageElement;
  status: 'loading' | 'loaded' | 'error';
}

interface DrawableItem {
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Pure Canvas 2D pixel-art renderer with cached static world layers,
 * Y-sorted props/players, animated DJ booth, 12 floating balloons,
 * central locked/sliced birthday cake, gift boxes, cake-ball projectiles,
 * frosting status effects, pooled particles, emotes, and contextual prompts.
 */
export class Renderer {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly assets: AssetLoader;
  private readonly staticWorldCanvas: HTMLCanvasElement;
  private readonly particlePool: Particle[] = [];
  private poolCursor = 0;
  private readonly floatingTexts: FloatingImpactText[] = [];
  private readonly emojiPops: FloatingEmojiPop[] = [];
  private readonly emojiPopTimers = new Map<string, number>();
  private readonly tvImageCache = new Map<string, CachedTvImage>();
  private lastTvImageKey: string | null = null;
  private tvFadeStartMs = 0;
  private shakeUntil = 0;
  private shakeDurationMs = 1;
  private shakeStrength = 0;
  private readonly lightmapCanvas: HTMLCanvasElement | null = null;
  private readonly lightmapCtx: CanvasRenderingContext2D | null = null;
  private readonly playerChillById = new Map<string, number>();
  private readonly furnitureById: Map<string, FurnitureProp>;
  private lastRabbitBandStartAt = 0;
  private firedRabbitPopperCues = new Set<number>();
  private lastRabbitNoteAt = 0;
  private darknessAlpha = 0;
  private partyLightsAlpha = 0;
  private completeDarkBlend = 0;

  constructor(world: World, camera: Camera) {
    this.world = world;
    this.camera = camera;
    this.furnitureById = new Map(world.definition.furniture.map((prop) => [prop.id, prop]));
    this.assets = new AssetLoader((color: string, role: PlayerRole) =>
      buildCharacterSpriteSheet(color, role),
    );
    this.staticWorldCanvas = buildStaticWorldCanvas();
    if (typeof document !== 'undefined') {
      const lm = document.createElement('canvas');
      lm.width = Math.max(1, Math.floor(this.world.width * 0.5));
      lm.height = Math.max(1, Math.floor(this.world.height * 0.5));
      this.lightmapCanvas = lm;
      this.lightmapCtx = lm.getContext('2d');
    }

    // Pre-allocate object pool to minimize GC pauses on Android browsers.
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particlePool.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        color: '#ffffff',
        life: 0,
        maxLife: 1,
        gravity: 220,
        shape: 'square',
      });
    }
  }

  private acquireParticle(): Particle {
    for (let i = 0; i < this.particlePool.length; i++) {
      const idx = (this.poolCursor + i) % this.particlePool.length;
      if (!this.particlePool[idx].active) {
        this.poolCursor = (idx + 1) % this.particlePool.length;
        return this.particlePool[idx];
      }
    }
    const recycled = this.particlePool[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % this.particlePool.length;
    return recycled;
  }

  triggerScreenShake(strength = 6, durationMs = 180): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeDurationMs = Math.max(80, durationMs);
    this.shakeUntil = Date.now() + this.shakeDurationMs;
  }

  spawnImpactText(x: number, y: number, text: string, color = '#ffe588'): void {
    if (this.floatingTexts.length >= 16) {
      this.floatingTexts.shift();
    }
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 760,
    });
  }

  spawnEmojiPop(x: number, y: number, symbol: string, count = 1): void {
    for (let i = 0; i < count; i++) {
      if (this.emojiPops.length >= 90) {
        this.emojiPops.shift();
      }
      const spread = (Math.random() - 0.5) * 18;
      this.emojiPops.push({
        x: x + spread,
        y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 48,
        vy: -(52 + Math.random() * 38),
        symbol,
        size: 11 + Math.random() * 5,
        life: 0,
        maxLife: 920 + Math.random() * 380,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: 5 + Math.random() * 8,
        rotAmp: (Math.random() - 0.5) * 0.42,
      });
    }
  }

  spawnBurst(
    x: number,
    y: number,
    colors: readonly string[],
    count = 18,
    speed = 135,
    shape: 'square' | 'shard' = 'square',
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const mag = speed * (0.45 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * mag;
      p.vy = Math.sin(angle) * mag - 45;
      p.size = Math.random() > 0.45 ? 4 : 3;
      p.color = colors[i % colors.length];
      p.life = 0;
      p.maxLife = 440 + Math.random() * 400;
      p.gravity = shape === 'shard' ? 280 : 220;
      p.shape = shape;
    }
  }

  spawnFrostingTrail(x: number, y: number): void {
    const p = this.acquireParticle();
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 4;
    p.y = y + (Math.random() - 0.5) * 4;
    p.vx = (Math.random() - 0.5) * 20;
    p.vy = -12 + Math.random() * 24;
    p.size = Math.random() > 0.5 ? 3 : 2;
    p.color = Math.random() > 0.35 ? '#fff5e6' : '#f28aa3';
    p.life = 0;
    p.maxLife = 220 + Math.random() * 140;
    p.gravity = 45;
    p.shape = 'square';
  }

  spawnSmokePuff(x: number, y: number, count = 10): void {
    const palette = ['#dce1e8', '#b8bec7', '#8c929c', '#eff2f5'];
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 18;
      p.y = y + (Math.random() - 0.5) * 8;
      p.vx = (Math.random() - 0.5) * 28;
      p.vy = -26 - Math.random() * 34;
      p.size = Math.random() > 0.4 ? 5 : 4;
      p.color = palette[i % palette.length];
      p.life = 0;
      p.maxLife = 720 + Math.random() * 520;
      p.gravity = -18;
      p.shape = 'square';
    }
  }

  spawnConfettiShower(width: number, count = 30): void {
    const palette = ['#f2c14e', '#e05a5a', '#4ea89b', '#b45df0', '#fff3cf', '#6db368'];
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      p.active = true;
      p.x = Math.random() * width;
      p.y = 20 + Math.random() * 140;
      p.vx = (Math.random() - 0.5) * 55;
      p.vy = 30 + Math.random() * 65;
      p.size = Math.random() > 0.4 ? 5 : 4;
      p.color = palette[i % palette.length];
      p.life = 0;
      p.maxLife = 1600 + Math.random() * 1200;
      p.gravity = 38;
      p.shape = 'square';
    }
  }

  spawnPopperConfetti(x: number, y: number, dirX: number, dirY: number, count = 26): void {
    const palette = [
      '#ff5c8a',
      '#ffd166',
      '#4de0d2',
      '#b45df0',
      '#fff5c2',
      '#6ee777',
      '#ff884d',
      '#6eb5ff',
    ];
    const baseAngle = Math.atan2(dirY, dirX);
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      p.active = true;
      const spread = (Math.random() - 0.5) * 1.15;
      const angle = baseAngle + spread;
      const speed = 95 + Math.random() * 165;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 35;
      p.size = Math.random() > 0.35 ? 5 : 4;
      p.color = palette[i % palette.length];
      p.life = 0;
      p.maxLife = 1350 + Math.random() * 1150;
      p.gravity = 115;
      p.shape = i % 3 === 0 ? 'shard' : 'square';
    }
  }

  private updateParticles(dtMs: number): void {
    const dtSec = Math.min(dtMs, 50) / 1000;
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life += dtMs;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dtMs;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
      } else {
        ft.y -= dtSec * 36;
      }
    }

    for (let i = this.emojiPops.length - 1; i >= 0; i--) {
      const ep = this.emojiPops[i];
      ep.life += dtMs;
      if (ep.life >= ep.maxLife) {
        this.emojiPops.splice(i, 1);
      } else {
        ep.vx *= Math.pow(0.28, dtSec);
        ep.vy += 12 * dtSec;
        ep.x += ep.vx * dtSec;
        ep.y += ep.vy * dtSec;
      }
    }
  }

  render(
    ctx: CanvasRenderingContext2D,
    containerWidth: number,
    containerHeight: number,
    entities: readonly RenderableEntity[],
    elapsedMs: number,
    dtMs: number,
    options?: {
      paused?: boolean;
      pausedReason?: string | null;
      previewMode?: boolean;
      dynamic?: DynamicWorldRenderState;
    },
  ): void {
    this.updateParticles(dtMs);

    const dynamic = options?.dynamic;
    if (dynamic && dynamic.finaleUntil > Date.now() && Math.random() < 0.25) {
      this.spawnConfettiShower(this.world.width, 4);
    }

    const transform = this.camera.computeTransform(containerWidth, containerHeight);

    if (
      ctx.canvas.width !== transform.canvasWidth ||
      ctx.canvas.height !== transform.canvasHeight
    ) {
      ctx.canvas.width = transform.canvasWidth;
      ctx.canvas.height = transform.canvasHeight;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b120e';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    let shakeX = 0;
    let shakeY = 0;
    const shakeNow = Date.now();
    if (shakeNow < this.shakeUntil) {
      const remaining = (this.shakeUntil - shakeNow) / this.shakeDurationMs;
      const amp = this.shakeStrength * remaining;
      shakeX = (Math.random() * 2 - 1) * amp;
      shakeY = (Math.random() * 2 - 1) * amp;
    }

    ctx.scale(transform.dpr, transform.dpr);
    ctx.translate(transform.offsetX + shakeX, transform.offsetY + shakeY);
    ctx.scale(transform.scale, transform.scale);
    ctx.imageSmoothingEnabled = false;

    // Smoothly transition lighting levels (normal <-> party <-> natural <-> complete darkness)
    const lightingMode = options?.previewMode ? 'normal' : (dynamic?.dj?.lightingMode ?? 'normal');
    const ambiance: AmbianceState | null = options?.previewMode ? null : (dynamic?.ambiance ?? null);
    const windowsClosed = ambiance?.windowsClosed ?? this.world.definition.windows.map(() => false);
    const fireplaceLit = ambiance ? ambiance.fireplaceLit : true;
    const mantleCandlesLit = ambiance ? ambiance.mantleCandlesLit : true;
    const banquetCandlesLit = ambiance ? ambiance.banquetCandlesLit : true;
    const cakeCandlesLit = ambiance ? ambiance.cakeCandlesLit : true;
    const fridgeIsOpen = Boolean(ambiance?.fridgeIsOpen);
    const chillIntensity = options?.previewMode ? 0 : (ambiance?.chillIntensity ?? 0);

    const targetDark = lightingMode === 'normal' ? 0 : 1;
    const targetParty = lightingMode === 'party' ? 1 : 0;
    const targetCompleteDark = isRoomInCompleteDarkness(
      lightingMode,
      ambiance,
      Boolean(dynamic?.cake?.isCut),
      Boolean(dynamic?.tv?.isOn),
    )
      ? 1
      : 0;
    const lerpRate = Math.min(1, Math.max(0.04, dtMs / 240));
    this.darknessAlpha += (targetDark - this.darknessAlpha) * lerpRate;
    this.partyLightsAlpha += (targetParty - this.partyLightsAlpha) * lerpRate;
    this.completeDarkBlend += (targetCompleteDark - this.completeDarkBlend) * lerpRate;
    if (Math.abs(this.darknessAlpha - targetDark) < 0.005) this.darknessAlpha = targetDark;
    if (Math.abs(this.partyLightsAlpha - targetParty) < 0.005) this.partyLightsAlpha = targetParty;
    if (Math.abs(this.completeDarkBlend - targetCompleteDark) < 0.005) {
      this.completeDarkBlend = targetCompleteDark;
    }

    // Layer 1: Pre-rendered static room
    ctx.drawImage(this.staticWorldCanvas, 0, 0);

    // Layer 1b: Night-sky moonlit windows (for open windows in dark modes) & closed wooden shutters
    if (this.darknessAlpha > 0.01) {
      this.drawNightWindows(ctx, elapsedMs, this.darknessAlpha, windowsClosed);
    }
    this.drawClosedWindowShutters(ctx, windowsClosed, this.darknessAlpha);

    // Layer 1c: Wall-mounted light switch panel beside the DJ booth
    this.drawDjLightSwitch(ctx, elapsedMs, lightingMode, Boolean(dynamic?.prompt && !options?.previewMode));

    // Layer 2: Sunbeams/moonbeams, lamp glows (off in dark modes), fireplace warmth, reactive DJ dance pulse
    this.drawAmbientLighting(
      ctx,
      elapsedMs,
      dynamic?.dj ?? null,
      this.darknessAlpha,
      this.partyLightsAlpha,
      windowsClosed,
      fireplaceLit,
    );

    // Layer 2a: Illuminated 8x4 LED DJ dance floor directly in front of the DJ booth
    this.drawDjDanceFloor(
      ctx,
      elapsedMs,
      dynamic?.dj ?? null,
      entities,
      this.darknessAlpha,
      this.partyLightsAlpha,
    );

    // Layer 2b: Floor frosting / smashed cake / slice splats beneath players & furniture fronts
    if (dynamic?.floorSplats && dynamic.floorSplats.length > 0) {
      const splatNow = Date.now();
      for (const splat of dynamic.floorSplats) {
        if (splat.expiresAt > splatNow) {
          this.drawCakeFloorSplat(ctx, splat, splatNow);
        }
      }
    }

    // Layer 2c: Wet drink spill puddles (glossy, shimmering, slippery)
    if (dynamic?.drinkSpills && dynamic.drinkSpills.length > 0) {
      const spillNow = Date.now();
      for (const spill of dynamic.drinkSpills) {
        if (spill.expiresAt > spillNow) {
          this.drawDrinkSpill(ctx, spill, spillNow, elapsedMs);
        }
      }
    }

    // Layer 3: Y-sorted furniture props, floating balloons, cake, gifts & players
    const drawQueue: DrawableItem[] = [];
    const postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void> = [];

    for (const prop of this.world.sortedFurniture) {
      drawQueue.push({
        sortY: prop.sortY,
        draw: (targetCtx) => {
          drawFurnitureProp(targetCtx, prop);
          if (prop.kind === 'floor_lamp' && this.darknessAlpha > 0.05) {
            // Subtle dimmed lampshade tint so floor lamps visually appear turned off
            targetCtx.save();
            targetCtx.fillStyle = `rgba(26, 22, 38, ${0.58 * this.darknessAlpha})`;
            targetCtx.fillRect(prop.rect.x + 4, prop.rect.y + 4, 24, 20);
            targetCtx.restore();
          } else if (prop.kind === 'fireplace') {
            this.drawFireplaceFlames(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              elapsedMs,
              fireplaceLit,
              mantleCandlesLit,
            );
          } else if (prop.kind === 'grandfather_clock') {
            this.drawClockPendulum(targetCtx, prop.rect.x, prop.rect.y, elapsedMs);
          } else if (prop.kind === 'mini_bar') {
            this.drawMiniBarGlow(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs);
          } else if (prop.kind === 'toilet') {
            this.drawToiletFlushAnim(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              elapsedMs,
              dynamic?.toiletFlushUntil ?? 0,
            );
          } else if (prop.kind === 'banquet_table') {
            this.drawTableCandleFlames(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              banquetCandlesLit,
            );
          } else if (prop.kind === 'dj_booth') {
            this.drawDjAnimations(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs, dynamic?.dj ?? null);
          } else if (prop.kind === 'speaker') {
            this.drawSpeakerPulse(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs, dynamic?.dj ?? null);
          } else if (prop.kind === 'cake_table') {
            this.drawCakeAssembly(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              dynamic?.cake ?? null,
              dynamic?.cakeUnlockAnimUntil ?? 0,
              dynamic?.cakeCutAnimUntil ?? 0,
              cakeCandlesLit,
            );
          } else if (prop.kind === 'gift_table') {
            this.drawGiftBoxesOnTable(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              dynamic?.gifts ?? [],
              dynamic?.localRole ?? null,
            );
          } else if (prop.kind === 'tv_stand') {
            this.drawSharedTvScreen(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              prop.rect.height,
              elapsedMs,
              dynamic?.tv ?? null,
            );
          } else if (prop.kind === 'cake_fridge') {
            this.drawFridgeOverlay(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              prop.rect.height,
              elapsedMs,
              fridgeIsOpen,
            );
          } else if (prop.kind === 'coffee_table' && prop.id === 'coffee_table_west') {
            this.drawSpinningBottle(
              targetCtx,
              prop.rect.x + prop.rect.width * 0.5,
              prop.rect.y + 23,
              elapsedMs,
              dynamic?.bottle ?? null,
            );
          }
        },
      });
    }

    // Floating balloons inside Balloon Area
    if (dynamic?.balloons) {
      for (const balloon of dynamic.balloons) {
        if (balloon.popped) continue;
        drawQueue.push({
          sortY: balloon.position.y + 8,
          draw: (targetCtx) =>
            this.drawBalloon(
              targetCtx,
              balloon,
              elapsedMs,
              dynamic.highlightedBalloonId === balloon.id,
            ),
        });
      }
    }

    // Players
    const now = Date.now();
    const activePlayerIds = new Set<string>();
    const playerChillLerp = Math.min(1, Math.max(0.04, dtMs / 380));
    for (const entity of entities) {
      activePlayerIds.add(entity.id);
      const targetPlayerChill = getEffectiveChillIntensity(
        chillIntensity,
        entity.position,
        fireplaceLit,
      );
      const prevPlayerChill = this.playerChillById.get(entity.id) ?? targetPlayerChill;
      let playerChill = prevPlayerChill + (targetPlayerChill - prevPlayerChill) * playerChillLerp;
      if (Math.abs(playerChill - targetPlayerChill) < 0.005) {
        playerChill = targetPlayerChill;
      }
      this.playerChillById.set(entity.id, playerChill);

      const warmth = getFireplaceWarmthAt(entity.position, fireplaceLit);
      const warmingByFire = chillIntensity > 0.08 && warmth > 0.12;

      const seat = entity.isSitting && entity.seatId ? findSeatById(entity.seatId) : null;
      const seatProp = seat ? (this.furnitureById.get(seat.propId) ?? null) : null;
      const playerSortY = seatProp ? seatProp.sortY + 2 : entity.position.y;

      const bubble = dynamic?.emotes.find((e) => e.playerId === entity.id && e.expiresAt > now) ?? null;
      const throwUntil = dynamic?.throwAnimByPlayer?.get(entity.id) ?? 0;
      const flashUntil = dynamic?.hitFlashByPlayer?.get(entity.id) ?? 0;
      const slapRecoil = dynamic?.slapRecoilByPlayer?.get(entity.id) ?? null;
      const activeSlapRecoil = slapRecoil && slapRecoil.until > now ? slapRecoil : null;
      const partnerDancer =
        dynamic?.staff?.npcs.find(
          (n) =>
            (n.role === 'dancer' || n.role === 'girlfriend') &&
            n.coupleDancing &&
            n.kissingPlayerId === entity.id &&
            (!n.kissingUntil || n.kissingUntil > now),
        ) ?? null;
      drawQueue.push({
        sortY: playerSortY,
        draw: (targetCtx) => {
          if (partnerDancer) {
            const pSeed = partnerDancer.id.charCodeAt(partnerDancer.id.length - 1) * 1.7;
            const slowWave = Math.sin(elapsedMs * 0.0042 + pSeed);
            const dip = Math.max(0, Math.sin(elapsedMs * 0.0021 + pSeed));
            const leanDir = partnerDancer.position.x >= entity.position.x ? 1 : -1;
            const ppx = Math.round(entity.position.x);
            const ppy = Math.round(entity.position.y);
            targetCtx.save();
            targetCtx.translate(ppx + slowWave * 3.2, ppy - dip * 1.8);
            targetCtx.rotate(leanDir * 0.055 + slowWave * 0.035);
            targetCtx.translate(-ppx, -ppy);
          }
          this.drawPlayer(
            targetCtx,
            entity,
            elapsedMs,
            bubble,
            throwUntil > now,
            flashUntil > now,
            postLightmapOverlays,
            playerChill,
            warmingByFire ? warmth : 0,
            seat,
            seatProp,
            activeSlapRecoil,
          );
          if (partnerDancer) {
            targetCtx.restore();
          }
        },
      });

      // Automatically set held drink bottle onto empty table spot while seated at a table
      // (skip if this player has a served banquet dinner order that renders the drink beside the plate)
      const hasDinnerDrinkSpot = Boolean(
        entity.seatId &&
          dynamic?.staff?.dinnerOrders.some(
            (o) =>
              o.playerId === entity.id &&
              o.seatId === entity.seatId &&
              o.hasDrink &&
              (o.status === 'served' || o.status === 'eating' || o.status === 'finished'),
          ),
      );
      if (
        entity.isSitting &&
        entity.hasDrinkBottle &&
        !entity.isSpilling &&
        entity.seatId &&
        !hasDinnerDrinkSpot
      ) {
        const tableSpot = getTableDrinkSpotForSeat(entity.seatId);
        if (tableSpot) {
          const bottleColor = entity.drinkBottleColor || '#f2a65a';
          drawQueue.push({
            sortY: tableSpot.sortY + 4,
            draw: (targetCtx) =>
              this.drawTableDrinkBottle(
                targetCtx,
                tableSpot.position.x,
                tableSpot.position.y,
                bottleColor,
              ),
          });
        }
      }
    }
    for (const playerId of this.playerChillById.keys()) {
      if (!activePlayerIds.has(playerId)) {
        this.playerChillById.delete(playerId);
      }
    }

    // Staff NPCs (DJ man with headphones + Drinks, Snacks & Dining waitresses)
    if (dynamic?.staff) {
      const djPlaying = Boolean(dynamic.dj?.isPlaying);
      for (const npc of dynamic.staff.npcs) {
        // DJ stands behind dj_booth_main (sortY 192) so upper torso & headphones peek cleanly over decks
        const npcSortY = npc.role === 'dj' ? 132 : npc.position.y;
        const bbEntity =
          npc.role === 'girlfriend'
            ? (entities.find((e) => e.role === 'birthday_boy' && e.connectionStatus === 'connected') ?? null)
            : null;
        const kissEntity =
          npc.kissingPlayerId && (!npc.kissingUntil || npc.kissingUntil > now)
            ? (entities.find((e) => e.id === npc.kissingPlayerId) ?? bbEntity)
            : bbEntity;
        drawQueue.push({
          sortY: npcSortY,
          draw: (targetCtx) =>
            this.drawStaffNpc(
              targetCtx,
              npc,
              elapsedMs,
              now,
              djPlaying,
              postLightmapOverlays,
              kissEntity?.position ?? null,
              kissEntity?.color ?? null,
            ),
        });
      }

      // Served dinner plates (+ side bar drink) on banquet table
      for (const order of dynamic.staff.dinnerOrders) {
        if (order.status !== 'served' && order.status !== 'eating' && order.status !== 'finished') {
          continue;
        }
        const spot = getTableDinnerSpotForSeat(order.seatId);
        if (!spot) continue;
        drawQueue.push({
          sortY: spot.sortY + 5,
          draw: (targetCtx) => this.drawTableDinnerOrder(targetCtx, order, spot, elapsedMs),
        });
      }
    }

    // Cozy ambient chat bubbles when 2+ friends sit together (loveseat, coffee table, bistro, banquet, bench)
    this.queueCozySeatedChatBubbles(
      entities,
      dynamic?.emotes ?? [],
      now,
      elapsedMs,
      postLightmapOverlays,
    );

    // Synchronized couple & group dance floor rings/ribbons underneath characters
    if (dynamic?.emotes && dynamic.emotes.length > 0) {
      this.drawDanceFloorLinks(ctx, entities, dynamic.emotes, now, elapsedMs, postLightmapOverlays);
    }

    // Magical surprise rabbit band popping out from under the cake table after cake cutting!
    const rabbitStartAt = dynamic?.rabbitBandStartAt ?? 0;
    const rabbitElapsed = rabbitStartAt > 0 ? now - rabbitStartAt : -1;
    const rabbitBandActive = rabbitElapsed >= 0 && rabbitElapsed < RABBIT_BAND_DURATION_MS;
    if (rabbitBandActive) {
      this.queueRabbitBand(drawQueue, rabbitStartAt, rabbitElapsed, elapsedMs, postLightmapOverlays);
    }

    drawQueue.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawQueue.length; i++) {
      drawQueue[i].draw(ctx);
    }

    // Layer 4a: Cake aim dotted trajectory line & flying cake-ball projectiles
    if (dynamic?.aimPreview && !options?.previewMode && !options?.paused) {
      this.drawCakeAimLine(ctx, entities, dynamic.aimPreview, elapsedMs);
    }
    if (dynamic?.projectiles) {
      for (const ball of dynamic.projectiles) {
        this.drawCakeBall(ctx, ball, elapsedMs);
      }
    }

    // Layer 4b: Dynamic night darkness lightmap + natural candlelight/moonlight + party spotlights
    if (this.darknessAlpha > 0.01) {
      this.drawDarknessLightmap(
        ctx,
        elapsedMs,
        entities,
        dynamic?.dj ?? null,
        dynamic?.tv ?? null,
        dynamic?.cake ?? null,
        this.darknessAlpha,
        this.partyLightsAlpha,
        this.completeDarkBlend,
        windowsClosed,
        fireplaceLit,
        mantleCandlesLit,
        banquetCandlesLit,
        cakeCandlesLit,
        fridgeIsOpen,
      );
      this.drawNaturalEmissiveGlows(
        ctx,
        elapsedMs,
        dynamic?.cake ?? null,
        this.darknessAlpha,
        windowsClosed,
        fireplaceLit,
        mantleCandlesLit,
        banquetCandlesLit,
        cakeCandlesLit,
        fridgeIsOpen,
      );
    }
    if (this.partyLightsAlpha > 0.01) {
      this.drawPartySpotlights(ctx, elapsedMs, dynamic?.dj ?? null, this.partyLightsAlpha);
    }
    this.drawDjDanceFloorGlow(
      ctx,
      elapsedMs,
      dynamic?.dj ?? null,
      entities,
      this.darknessAlpha,
      this.partyLightsAlpha,
    );
    if (chillIntensity > 0.01 || fridgeIsOpen) {
      this.drawFridgeChillAtmosphere(ctx, elapsedMs, fridgeIsOpen, chillIntensity, fireplaceLit);
    }
    if (rabbitBandActive) {
      this.drawRabbitBandGlow(ctx, rabbitElapsed, elapsedMs);
    }

    // Layer 5: Drifting dust motes, bunting & fairy/party lights
    this.drawSunbeamDustMotes(ctx, elapsedMs, this.darknessAlpha, windowsClosed);
    this.drawBuntingAndLights(ctx, elapsedMs, dynamic?.dj ?? null, this.darknessAlpha, this.partyLightsAlpha);

    // Layer 5b: Crisp post-lightmap particles, player name tags, popping emojis & floating impact text
    this.drawParticles(ctx);
    for (let i = 0; i < postLightmapOverlays.length; i++) {
      postLightmapOverlays[i](ctx);
    }
    this.drawEmojiPops(ctx);
    this.drawFloatingTexts(ctx);

    // Layer 7: Subtle warm vignette (deeper midnight tint when room lights are off)
    this.drawWarmVignette(ctx, this.darknessAlpha, this.completeDarkBlend);

    if (options?.paused && !options?.previewMode) {
      ctx.fillStyle = 'rgba(22, 14, 10, 0.42)';
      ctx.fillRect(0, 0, this.world.width, this.world.height);
    }

    ctx.restore();
  }

  private drawNightWindows(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    alpha: number,
    windowsClosed: readonly boolean[],
  ): void {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      // Deep midnight sky gradient
      const sky = ctx.createLinearGradient(0, win.y, 0, win.y + win.height);
      sky.addColorStop(0, '#091126');
      sky.addColorStop(0.6, '#14264d');
      sky.addColorStop(1, '#223e73');
      ctx.fillStyle = sky;
      ctx.fillRect(win.x, win.y, win.width, win.height);

      // Nighttime tree/hill silhouettes
      ctx.fillStyle = '#0c1528';
      ctx.fillRect(win.x, win.y + win.height - 15, win.width, 15);
      ctx.fillRect(win.x + 14, win.y + win.height - 21, 32, 7);
      ctx.fillRect(win.x + 62, win.y + win.height - 19, 28, 5);

      // Twinkling pixel stars
      const twinkleA = 0.55 + 0.45 * Math.sin(elapsedMs * 0.0024 + i * 1.9);
      const twinkleB = 0.55 + 0.45 * Math.sin(elapsedMs * 0.0031 + i * 2.7 + 1);
      ctx.fillStyle = `rgba(225, 240, 255, ${twinkleA})`;
      ctx.fillRect(win.x + 18, win.y + 8, 2, 2);
      ctx.fillRect(win.x + 76, win.y + 18, 2, 2);
      ctx.fillStyle = `rgba(210, 230, 255, ${twinkleB})`;
      ctx.fillRect(win.x + 42, win.y + 16, 2, 2);
      ctx.fillRect(win.x + 88, win.y + 9, 2, 2);

      // Luminous pixel full moon visible in the upper-right & inner-left windows
      if (i === 1 || i === 2) {
        const mx = win.x + (i === 1 ? 74 : 28);
        const my = win.y + 15;
        const mGlow = ctx.createRadialGradient(mx + 4, my + 4, 2, mx + 4, my + 4, 22);
        mGlow.addColorStop(0, 'rgba(205, 228, 255, 0.55)');
        mGlow.addColorStop(1, 'rgba(130, 175, 255, 0)');
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(mx + 4, my + 4, 22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e7f2ff';
        ctx.fillRect(mx, my + 2, 10, 8);
        ctx.fillRect(mx + 2, my, 6, 12);
        ctx.fillStyle = '#c4daf7';
        ctx.fillRect(mx + 2, my + 4, 3, 2);
        ctx.fillRect(mx + 6, my + 7, 2, 2);
      }

      // Redraw mullions over night pane
      ctx.fillStyle = '#402619';
      ctx.fillRect(win.x + Math.floor(win.width / 2) - 2, win.y, 4, win.height);
      ctx.fillRect(win.x, win.y + Math.floor(win.height / 2) - 2, win.width, 4);

      // Moon-tinted sheer curtains
      ctx.fillStyle = 'rgba(176, 198, 232, 0.52)';
      ctx.fillRect(win.x, win.y, 13, win.height);
      ctx.fillRect(win.x + win.width - 13, win.y, 13, win.height);
      ctx.fillStyle = 'rgba(128, 152, 194, 0.44)';
      ctx.fillRect(win.x + 4, win.y, 2, win.height);
      ctx.fillRect(win.x + win.width - 7, win.y, 2, win.height);
    }
    ctx.restore();
  }

  private drawClosedWindowShutters(
    ctx: CanvasRenderingContext2D,
    windowsClosed: readonly boolean[],
    darknessAlpha: number,
  ): void {
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (!windowsClosed[i]) continue;
      const win = windows[i];
      ctx.save();
      // Closed wooden shutters blocking outside light completely
      ctx.fillStyle = darknessAlpha > 0.35 ? '#261812' : '#4a2d1d';
      ctx.fillRect(win.x, win.y, win.width, win.height);

      // Left and right shutter panels
      const half = Math.floor(win.width / 2);
      const panelColor = darknessAlpha > 0.35 ? '#35221a' : '#633c26';
      const slatColor = darknessAlpha > 0.35 ? '#1e120e' : '#3a2215';
      const drawPanel = (px: number, pw: number) => {
        ctx.fillStyle = panelColor;
        ctx.fillRect(px + 2, win.y + 2, pw - 4, win.height - 4);
        ctx.fillStyle = slatColor;
        for (let sy = win.y + 8; sy < win.y + win.height - 8; sy += 7) {
          ctx.fillRect(px + 6, sy, pw - 12, 3);
        }
      };
      drawPanel(win.x, half);
      drawPanel(win.x + half, win.width - half);

      // Center seam & brass latch
      ctx.fillStyle = '#1b110d';
      ctx.fillRect(win.x + half - 1, win.y, 2, win.height);
      ctx.fillStyle = '#c89b3c';
      ctx.fillRect(win.x + half - 4, win.y + Math.floor(win.height / 2) - 2, 3, 5);
      ctx.fillRect(win.x + half + 1, win.y + Math.floor(win.height / 2) - 2, 3, 5);
      ctx.restore();
    }
  }

  private drawDjLightSwitch(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    mode: 'normal' | 'party' | 'natural',
    _hasPrompt: boolean,
  ): void {
    // Wall-mounted party lights control panel right next to the DJ booth / right speaker
    const x = 318;
    const y = 44;
    ctx.save();
    ctx.fillStyle = '#241814';
    ctx.fillRect(x, y, 26, 30);
    ctx.fillStyle = '#4b362d';
    ctx.fillRect(x + 2, y + 2, 22, 26);

    // Switch rocker plate
    ctx.fillStyle = '#d8cbb8';
    ctx.fillRect(x + 7, y + 11, 12, 12);
    ctx.fillStyle = mode === 'normal' ? '#f5ead6' : '#8e869c';
    ctx.fillRect(x + 9, mode === 'normal' ? y + 12 : y + 17, 8, 5);

    // Mode status LED
    const pulse = Math.sin(elapsedMs * 0.008) > 0;
    const ledColor =
      mode === 'normal'
        ? '#ffd97d'
        : mode === 'party'
          ? pulse
            ? '#ff5ccf'
            : '#4ae3d4'
          : '#8fbaff';
    ctx.fillStyle = ledColor;
    ctx.fillRect(x + 10, y + 5, 6, 4);

    if (mode !== 'normal') {
      ctx.fillStyle =
        mode === 'party'
          ? pulse
            ? 'rgba(255, 92, 207, 0.35)'
            : 'rgba(74, 227, 212, 0.35)'
          : 'rgba(143, 186, 255, 0.3)';
      ctx.beginPath();
      ctx.arc(x + 13, y + 7, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawAmbientLighting(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    darknessAlpha: number,
    partyAlpha: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
  ): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;
    const dayFactor = clamp(1 - darknessAlpha, 0, 1);

    // Warm sunset window beams (skip closed windows & fade out as room lights turn off into night)
    if (dayFactor > 0.01) {
      const windows = this.world.definition.windows;
      for (let i = 0; i < windows.length; i++) {
        if (windowsClosed[i]) continue;
        const win = windows[i];
        const grad = ctx.createLinearGradient(win.x, wallBottom, win.x + 34, wallBottom + 168);
        grad.addColorStop(0, `rgba(255, 214, 138, ${0.22 * dayFactor})`);
        grad.addColorStop(1, 'rgba(255, 214, 138, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(win.x + 4, wallBottom);
        ctx.lineTo(win.x + win.width - 4, wallBottom);
        ctx.lineTo(win.x + win.width + 32, wallBottom + 168);
        ctx.lineTo(win.x - 10, wallBottom + 168);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Reactive DJ booth light pools when music is playing (or when party lights are on)
    const showDjPools = Boolean(dj?.isPlaying) || partyAlpha > 0.05;
    if (showDjPools && (dayFactor > 0.2 || partyAlpha > 0.05)) {
      const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
      const beat = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));
      const poolStrength = dj?.isPlaying ? 1 : partyAlpha * 0.85;
      const poolA = ctx.createRadialGradient(170, 224, 12, 170, 224, 125 + beat * 36);
      poolA.addColorStop(0, `rgba(180, 93, 240, ${(0.24 + beat * 0.16) * poolStrength})`);
      poolA.addColorStop(1, 'rgba(180, 93, 240, 0)');
      ctx.fillStyle = poolA;
      ctx.beginPath();
      ctx.arc(170, 224, 125 + beat * 36, 0, Math.PI * 2);
      ctx.fill();

      const poolB = ctx.createRadialGradient(258, 228, 10, 258, 228, 100 + beat * 28);
      poolB.addColorStop(0, `rgba(74, 227, 212, ${(0.2 + beat * 0.14) * poolStrength})`);
      poolB.addColorStop(1, 'rgba(74, 227, 212, 0)');
      ctx.fillStyle = poolB;
      ctx.beginPath();
      ctx.arc(258, 228, 100 + beat * 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crackling fireplace floor warmth (only when fire is lit)
    if (fireplaceLit) {
      const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
      if (fireplace) {
        const flicker = 0.9 + Math.sin(elapsedMs * 0.011) * 0.06 + Math.cos(elapsedMs * 0.019) * 0.04;
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 106;
        const fireGlow = ctx.createRadialGradient(fx, fy, 10, fx, fy, 155 * flicker);
        fireGlow.addColorStop(0, `rgba(255, 168, 76, ${0.34 + darknessAlpha * 0.14})`);
        fireGlow.addColorStop(0.5, 'rgba(235, 118, 48, 0.16)');
        fireGlow.addColorStop(1, 'rgba(235, 118, 48, 0)');
        ctx.fillStyle = fireGlow;
        ctx.beginPath();
        ctx.arc(fx, fy, 155 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Gentle floor lamp glow pools (shut off when room lights are down!)
    if (dayFactor > 0.01) {
      const pulse = 0.94 + Math.sin(elapsedMs * 0.0022) * 0.06;
      const lamps = this.world.definition.furniture.filter((item) => item.kind === 'floor_lamp');
      for (const lamp of lamps) {
        const cx = lamp.rect.x + lamp.rect.width * 0.5;
        const cy = lamp.rect.y + 18;
        const radius = 98 * pulse;
        const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
        glow.addColorStop(0, `rgba(255, 224, 140, ${0.32 * dayFactor})`);
        glow.addColorStop(0.55, `rgba(255, 198, 108, ${0.12 * dayFactor})`);
        glow.addColorStop(1, 'rgba(255, 198, 108, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawDarknessLightmap(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    entities: readonly RenderableEntity[],
    dj: DjState | null,
    tv: TvState | null,
    cake: CakeStateSnapshot | null,
    darknessAlpha: number,
    partyAlpha: number,
    completeDarkBlend: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
    mantleCandlesLit: boolean,
    banquetCandlesLit: boolean,
    cakeCandlesLit: boolean,
    fridgeIsOpen: boolean,
  ): void {
    const lm = this.lightmapCanvas;
    const lctx = this.lightmapCtx;
    if (!lm || !lctx) return;

    const sx = lm.width / this.world.width;
    const sy = lm.height / this.world.height;

    const punchRadial = (x: number, y: number, r: number, strength = 1) => {
      const gx = x * sx;
      const gy = y * sy;
      const gr = r * sx;
      const grad = lctx.createRadialGradient(gx, gy, gr * 0.08, gx, gy, gr);
      grad.addColorStop(0, `rgba(0, 0, 0, ${clamp(strength, 0, 1)})`);
      grad.addColorStop(0.55, `rgba(0, 0, 0, ${clamp(strength * 0.52, 0, 1)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(gx, gy, gr, 0, Math.PI * 2);
      lctx.fill();
    };

    lctx.save();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lm.width, lm.height);

    // Rich midnight darkness tint that reaches near-total blackness (0.985) when every natural light is off
    const baseOpacity =
      partyAlpha > 0.2 ? 0.72 : 0.8 + completeDarkBlend * 0.185;
    const fillColor =
      partyAlpha > 0.2
        ? `rgba(11, 8, 28, ${baseOpacity * darknessAlpha})`
        : completeDarkBlend > 0.5
          ? `rgba(3, 4, 9, ${baseOpacity * darknessAlpha})`
          : `rgba(8, 13, 32, ${baseOpacity * darknessAlpha})`;
    lctx.fillStyle = fillColor;
    lctx.fillRect(0, 0, lm.width, lm.height);

    // Punch out light openings so open windows, lit fire, lit candles & party beams shine through
    lctx.globalCompositeOperation = 'destination-out';

    // 1. Moonlight window panes & diagonal floor shafts (open windows only)
    const wallBottom = PLAYABLE_BOUNDS.minY;
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      const winGrad = lctx.createLinearGradient(
        (win.x + win.width * 0.5) * sx,
        win.y * sy,
        (win.x + win.width * 0.5 + 24) * sx,
        (wallBottom + 235) * sy,
      );
      winGrad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
      winGrad.addColorStop(0.32, 'rgba(0, 0, 0, 0.68)');
      winGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = winGrad;
      lctx.beginPath();
      lctx.moveTo(win.x * sx, win.y * sy);
      lctx.lineTo((win.x + win.width) * sx, win.y * sy);
      lctx.lineTo((win.x + win.width + 64) * sx, (wallBottom + 235) * sy);
      lctx.lineTo((win.x - 18) * sx, (wallBottom + 235) * sy);
      lctx.closePath();
      lctx.fill();
    }

    // 2. Crackling fireplace hearth + mantle candles (each controlled independently)
    const flicker = 0.92 + Math.sin(elapsedMs * 0.011) * 0.05 + Math.cos(elapsedMs * 0.017) * 0.03;
    const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
    if (fireplace) {
      if (fireplaceLit) {
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 84;
        punchRadial(fx, fy, 245 * flicker, 0.96);
        punchRadial(fx, fy + 64, 170 * flicker, 0.65);
      }
      if (mantleCandlesLit) {
        punchRadial(fireplace.rect.x + 21, fireplace.rect.y + 20, 62 * flicker, 0.72);
        punchRadial(fireplace.rect.x + 139, fireplace.rect.y + 20, 62 * flicker, 0.72);
      }
    }

    // 3. Banquet table twin brass candles
    if (banquetCandlesLit) {
      const banquet = this.world.definition.furniture.find((item) => item.kind === 'banquet_table');
      if (banquet) {
        const cFlicker = 0.93 + Math.sin(elapsedMs * 0.012) * 0.07;
        punchRadial(banquet.rect.x + 113, banquet.rect.y + 18, 138 * cFlicker, 0.88);
        punchRadial(banquet.rect.x + banquet.rect.width - 111, banquet.rect.y + 18, 138 * cFlicker, 0.88);
      }
    }

    // 4. Birthday cake candles (warm centerpiece glow while uncut and lit)
    if (!cake?.isCut && cakeCandlesLit) {
      const cakeTable = this.world.definition.furniture.find((item) => item.kind === 'cake_table');
      if (cakeTable) {
        const cx = cakeTable.rect.x + cakeTable.rect.width * 0.5;
        const cy = cakeTable.rect.y + 12;
        const kFlicker = 0.92 + Math.sin(elapsedMs * 0.015) * 0.08;
        punchRadial(cx, cy, 138 * kFlicker, 0.9);
      }
    }

    // 5. Shared TV gentle screen glow if turned on
    if (tv?.isOn) {
      const tvStand = this.world.definition.furniture.find((item) => item.kind === 'tv_stand');
      if (tvStand) {
        punchRadial(tvStand.rect.x + tvStand.rect.width * 0.5, tvStand.rect.y + 40, 148, 0.65);
      }
    }

    // 5b. Open cake fridge cool interior light spill
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height - 6;
        punchRadial(fx, fy - 12, 165, 0.92);
        punchRadial(fx, fy + 38, 128, 0.68);
      }
    }

    // 6. DJ booth console LEDs & illuminated dance floor glow cutout
    const djPlaying = Boolean(dj?.isPlaying);
    const djAuraStrength =
      partyAlpha > 0.1
        ? 0.85
        : djPlaying
          ? 0.72
          : (1 - completeDarkBlend) * 0.48 + completeDarkBlend * 0.28;
    punchRadial(204, 166, partyAlpha > 0.1 ? 94 : 62, djAuraStrength);
    const floorCx = DJ_FLOOR.x + DJ_FLOOR.width * 0.5;
    const floorCy = DJ_FLOOR.y + DJ_FLOOR.height * 0.5;
    punchRadial(
      floorCx,
      floorCy,
      djPlaying || partyAlpha > 0.1 ? 185 : 148,
      djPlaying ? 0.82 : 0.48,
    );

    // 7. Gentle readability aura around each connected player (minimal in complete darkness)
    const playerAuraRadius = 76 - completeDarkBlend * 32;
    const playerAuraStrength = 0.28 * (1 - completeDarkBlend) + 0.06 * completeDarkBlend;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      punchRadial(e.position.x, e.position.y - 16, playerAuraRadius, playerAuraStrength);
    }

    // 8. Party mode sweeping spotlight cutouts
    if (partyAlpha > 0.02) {
      const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
      const speed = (dj?.isPlaying ? bpm / 60 : 0.7) * 0.9;
      const t = (elapsedMs / 1000) * speed;
      const targets = [
        { x: 460 + Math.sin(t * 1.1) * 280, y: 360 + Math.cos(t * 0.8) * 180, r: 195 },
        { x: 1120 + Math.cos(t * 0.95) * 270, y: 370 + Math.sin(t * 1.2) * 170, r: 195 },
        { x: 800 + Math.sin(t * 1.45 + 1.2) * 320, y: 560 + Math.cos(t * 0.9 + 0.6) * 160, r: 185 },
      ];
      for (const spot of targets) {
        punchRadial(spot.x, spot.y, spot.r, 0.72 * partyAlpha);
      }
    }

    lctx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lm, 0, 0, this.world.width, this.world.height);
    ctx.restore();
  }

  private drawNaturalEmissiveGlows(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    cake: CakeStateSnapshot | null,
    alpha: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
    mantleCandlesLit: boolean,
    banquetCandlesLit: boolean,
    cakeCandlesLit: boolean,
    fridgeIsOpen: boolean,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wallBottom = PLAYABLE_BOUNDS.minY;

    // 1. Crisp silver-blue moonlight beams streaming from OPEN windows
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      const grad = ctx.createLinearGradient(win.x, wallBottom - 6, win.x + 50, wallBottom + 230);
      grad.addColorStop(0, `rgba(155, 198, 255, ${0.26 * alpha})`);
      grad.addColorStop(0.5, `rgba(120, 168, 240, ${0.12 * alpha})`);
      grad.addColorStop(1, 'rgba(95, 140, 225, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(win.x + 6, wallBottom - 4);
      ctx.lineTo(win.x + win.width - 6, wallBottom - 4);
      ctx.lineTo(win.x + win.width + 64, wallBottom + 230);
      ctx.lineTo(win.x - 16, wallBottom + 230);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Warm crackling fireplace light, floating embers & mantle candle halos
    const flicker = 0.92 + Math.sin(elapsedMs * 0.013) * 0.05 + Math.cos(elapsedMs * 0.021) * 0.03;
    const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
    if (fireplace) {
      if (fireplaceLit) {
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 84;
        const fGrad = ctx.createRadialGradient(fx, fy, 8, fx, fy, 200 * flicker);
        fGrad.addColorStop(0, `rgba(255, 148, 52, ${0.38 * alpha})`);
        fGrad.addColorStop(0.45, `rgba(235, 98, 32, ${0.16 * alpha})`);
        fGrad.addColorStop(1, 'rgba(235, 80, 20, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, 200 * flicker, 0, Math.PI * 2);
        ctx.fill();

        // Tiny rising glowing embers
        for (let i = 0; i < 6; i++) {
          const cycle = (elapsedMs * 0.0011 + i * 0.17) % 1;
          const ex = fx - 22 + ((i * 19) % 44) + Math.sin(elapsedMs * 0.004 + i) * 5;
          const ey = fy - cycle * 44;
          ctx.fillStyle = `rgba(255, 200, 95, ${(1 - cycle) * 0.85 * alpha})`;
          ctx.fillRect(Math.round(ex), Math.round(ey), 2, 2);
        }
      }

      if (mantleCandlesLit) {
        for (const mx of [fireplace.rect.x + 21, fireplace.rect.x + 139]) {
          const mc = ctx.createRadialGradient(mx, fireplace.rect.y + 20, 2, mx, fireplace.rect.y + 20, 48 * flicker);
          mc.addColorStop(0, `rgba(255, 206, 98, ${0.42 * alpha})`);
          mc.addColorStop(1, 'rgba(255, 160, 60, 0)');
          ctx.fillStyle = mc;
          ctx.beginPath();
          ctx.arc(mx, fireplace.rect.y + 20, 48 * flicker, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Banquet table twin brass candlesticks
    if (banquetCandlesLit) {
      const banquet = this.world.definition.furniture.find((item) => item.kind === 'banquet_table');
      if (banquet) {
        const cFlicker = 0.92 + Math.sin(elapsedMs * 0.012 + 0.7) * 0.08;
        for (const cx of [banquet.rect.x + 113, banquet.rect.x + banquet.rect.width - 111]) {
          const cy = banquet.rect.y + 18;
          const cg = ctx.createRadialGradient(cx, cy, 3, cx, cy, 108 * cFlicker);
          cg.addColorStop(0, `rgba(255, 206, 102, ${0.42 * alpha})`);
          cg.addColorStop(0.45, `rgba(240, 142, 48, ${0.15 * alpha})`);
          cg.addColorStop(1, 'rgba(240, 110, 30, 0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(cx, cy, 108 * cFlicker, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 4. Birthday cake candles halo
    if (!cake?.isCut && cakeCandlesLit) {
      const cakeTable = this.world.definition.furniture.find((item) => item.kind === 'cake_table');
      if (cakeTable) {
        const kx = cakeTable.rect.x + cakeTable.rect.width * 0.5;
        const ky = cakeTable.rect.y + 4;
        const kFlicker = 0.93 + Math.sin(elapsedMs * 0.015) * 0.07;
        const kg = ctx.createRadialGradient(kx, ky, 4, kx, ky, 108 * kFlicker);
        kg.addColorStop(0, `rgba(255, 214, 110, ${0.44 * alpha})`);
        kg.addColorStop(0.5, `rgba(240, 138, 56, ${0.14 * alpha})`);
        kg.addColorStop(1, 'rgba(240, 110, 30, 0)');
        ctx.fillStyle = kg;
        ctx.beginPath();
        ctx.arc(kx, ky, 108 * kFlicker, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Open cake fridge cool blue-white interior light beam
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height - 10;
        const fGrad = ctx.createRadialGradient(fx, fy, 6, fx, fy + 18, 145);
        fGrad.addColorStop(0, `rgba(210, 240, 255, ${0.42 * alpha})`);
        fGrad.addColorStop(0.5, `rgba(145, 205, 255, ${0.18 * alpha})`);
        fGrad.addColorStop(1, 'rgba(110, 170, 240, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fx, fy + 18, 145, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawFridgeOverlay(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    elapsedMs: number,
    isOpen: boolean,
  ): void {
    ctx.save();
    if (!isOpen) {
      // Closed state: miniature "CAKES" badge + gentle blinking mint-blue indicator LED
      ctx.fillStyle = '#2d4440';
      ctx.fillRect(x + 14, y + 18, 40, 11);
      ctx.fillStyle = '#e7f7f3';
      ctx.font = '700 8px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CAKES', x + 34, y + 24);

      const ledPulse = 0.6 + 0.4 * Math.sin(elapsedMs * 0.004);
      ctx.fillStyle = `rgba(130, 232, 255, ${ledPulse.toFixed(2)})`;
      ctx.fillRect(x + 12, y + 42, 4, 4);
      ctx.restore();
      return;
    }

    // Open state: cool white/blue glowing interior packed with infinite frosted birthday cakes
    const innerX = x + 6;
    const innerY = y + 12;
    const innerW = width - 16;
    const innerH = height - 22;

    // Floor light spill right in front of the open door
    const spill = ctx.createRadialGradient(
      x + width * 0.5,
      y + height,
      4,
      x + width * 0.5,
      y + height + 24,
      82,
    );
    spill.addColorStop(0, 'rgba(215, 244, 255, 0.34)');
    spill.addColorStop(1, 'rgba(145, 210, 255, 0)');
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.arc(x + width * 0.5, y + height + 24, 82, 0, Math.PI * 2);
    ctx.fill();

    // Glowing icy interior cavity
    const bg = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
    bg.addColorStop(0, '#eefaff');
    bg.addColorStop(0.55, '#c7ecfb');
    bg.addColorStop(1, '#9ad1ea');
    ctx.fillStyle = bg;
    ctx.fillRect(innerX, innerY, innerW, innerH);

    // Three glass shelves with stacked infinite mini birthday cakes
    const shelfOffsets = [18, 35, 51];
    const frostingColors = ['#ff9ebb', '#ffe082', '#a8e6cf', '#ff85a2', '#f7b267', '#b8e1ff'];
    shelfOffsets.forEach((offY, shelfIdx) => {
      const sy = innerY + offY;
      // Glass shelf rail
      ctx.fillStyle = '#5da2c2';
      ctx.fillRect(innerX + 2, sy, innerW - 4, 2);
      // Row of cute mini cakes on each shelf
      for (let i = 0; i < 3; i++) {
        const cx = innerX + 6 + i * 18;
        const cy = sy - 11;
        const frost = frostingColors[(shelfIdx * 3 + i) % frostingColors.length];
        // Cake plate
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - 1, cy + 9, 14, 2);
        // Sponge base
        ctx.fillStyle = '#f3d2a8';
        ctx.fillRect(cx, cy + 4, 12, 5);
        // Frosting top + cherry/candle dot
        ctx.fillStyle = frost;
        ctx.fillRect(cx, cy + 1, 12, 4);
        ctx.fillStyle = '#ff4d6d';
        ctx.fillRect(cx + 5, cy - 1, 2, 2);
      }
    });

    // Subtle frosty mist shimmer at the top light strip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(innerX + 8, innerY + 1, innerW - 16, 3);

    // Swung-open retro cream-mint door angled to the right
    const doorX = x + width - 10;
    const doorY = y + 10;
    ctx.fillStyle = '#3e5c57';
    ctx.fillRect(doorX, doorY, 16, height - 16);
    ctx.fillStyle = '#b9ddd4';
    ctx.fillRect(doorX + 2, doorY + 2, 12, height - 20);
    // Inside door shelf trays
    ctx.fillStyle = '#e7f7fb';
    ctx.fillRect(doorX + 3, doorY + 14, 8, 6);
    ctx.fillRect(doorX + 3, doorY + 34, 8, 6);
    // Chrome handle lip peeking out
    ctx.fillStyle = '#eaf5f8';
    ctx.fillRect(doorX + 13, doorY + 22, 3, 14);
    ctx.restore();
  }

  private drawPartySpotlights(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    partyAlpha: number,
  ): void {
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const speed = (dj?.isPlaying ? bpm / 60 : 0.7) * 0.9;
    const t = (elapsedMs / 1000) * speed;
    const beatPulse = 0.78 + 0.22 * Math.abs(Math.sin(t * Math.PI));

    const beams: Array<{
      originX: number;
      originY: number;
      targetX: number;
      targetY: number;
      spread: number;
      rgb: string;
    }> = [
      {
        originX: 165,
        originY: 24,
        targetX: 460 + Math.sin(t * 1.1) * 280,
        targetY: 360 + Math.cos(t * 0.8) * 180,
        spread: 115,
        rgb: '214, 78, 255',
      },
      {
        originX: 280,
        originY: 24,
        targetX: 800 + Math.sin(t * 1.45 + 1.2) * 320,
        targetY: 560 + Math.cos(t * 0.9 + 0.6) * 160,
        spread: 125,
        rgb: '64, 232, 218',
      },
      {
        originX: 1320,
        originY: 24,
        targetX: 1120 + Math.cos(t * 0.95) * 270,
        targetY: 370 + Math.sin(t * 1.2) * 170,
        spread: 120,
        rgb: '255, 198, 72',
      },
      {
        originX: 800,
        originY: 16,
        targetX: 800 + Math.cos(t * 1.3) * 380,
        targetY: 640 + Math.sin(t * 1.05) * 150,
        spread: 110,
        rgb: '255, 92, 168',
      },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const beam of beams) {
      const grad = ctx.createLinearGradient(beam.originX, beam.originY, beam.targetX, beam.targetY);
      grad.addColorStop(0, `rgba(${beam.rgb}, ${0.26 * partyAlpha * beatPulse})`);
      grad.addColorStop(0.65, `rgba(${beam.rgb}, ${0.1 * partyAlpha * beatPulse})`);
      grad.addColorStop(1, `rgba(${beam.rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(beam.originX - 8, beam.originY);
      ctx.lineTo(beam.originX + 8, beam.originY);
      ctx.lineTo(beam.targetX + beam.spread, beam.targetY + 60);
      ctx.lineTo(beam.targetX - beam.spread, beam.targetY + 60);
      ctx.closePath();
      ctx.fill();

      // Floor spot pool
      const spot = ctx.createRadialGradient(beam.targetX, beam.targetY, 10, beam.targetX, beam.targetY, beam.spread);
      spot.addColorStop(0, `rgba(${beam.rgb}, ${0.24 * partyAlpha * beatPulse})`);
      spot.addColorStop(1, `rgba(${beam.rgb}, 0)`);
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(beam.targetX, beam.targetY, beam.spread, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting disco bokeh sparks across the dark party room
    const bokehColors = ['255, 92, 207', '74, 227, 212', '255, 214, 92', '180, 110, 255'];
    for (let i = 0; i < 16; i++) {
      const seed = i * 97 + 13;
      const bx = 64 + ((seed * 17 + elapsedMs * (0.012 + (i % 3) * 0.004)) % (this.world.width - 128));
      const by = 112 + ((seed * 23 + Math.sin(elapsedMs * 0.001 + i) * 32) % (this.world.height - 200));
      const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(elapsedMs * 0.003 + i * 1.4));
      ctx.fillStyle = `rgba(${bokehColors[i % bokehColors.length]}, ${0.28 * twinkle * partyAlpha})`;
      ctx.fillRect(Math.round(bx), Math.round(by), 4, 4);
    }

    ctx.restore();
  }

  private getDjFloorTileState(
    col: number,
    row: number,
    elapsedMs: number,
    dj: DjState | null,
    entities: readonly RenderableEntity[],
  ): { rgb: string; intensity: number; stepped: boolean } {
    const playing = Boolean(dj?.isPlaying);
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const beats = (elapsedMs / 1000) * (bpm / 60);
    const tileX = DJ_FLOOR.x + DJ_FLOOR.pad + col * (DJ_FLOOR.tileSize + DJ_FLOOR.gap);
    const tileY = DJ_FLOOR.y + DJ_FLOOR.pad + row * (DJ_FLOOR.tileSize + DJ_FLOOR.gap);

    let stepped = false;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e.connectionStatus !== 'connected') continue;
      if (
        e.position.x >= tileX - 4 &&
        e.position.x <= tileX + DJ_FLOOR.tileSize + 4 &&
        e.position.y >= tileY - 4 &&
        e.position.y <= tileY + DJ_FLOOR.tileSize + 4
      ) {
        stepped = true;
        break;
      }
    }

    if (!playing) {
      // Soft ambient breathing glow across tiles even when music is paused
      const idleWave = 0.5 + 0.5 * Math.sin(elapsedMs * 0.002 + col * 0.65 + row * 0.9);
      const colorIdx = (col + row) % DJ_FLOOR_PALETTE.length;
      const intensity = stepped ? 0.92 : 0.3 + idleWave * 0.28;
      return { rgb: DJ_FLOOR_PALETTE[colorIdx], intensity, stepped };
    }

    const pattern = Math.floor(beats / 8) % 3;
    const beatPulse = Math.pow(Math.abs(Math.sin(beats * Math.PI)), 1.3);
    let colorIdx = 0;
    let intensity = 0.4;

    if (pattern === 0) {
      // Diagonal sweeping neon wave synced to track BPM
      const wavePos = (col + row + beats * 1.4) % DJ_FLOOR_PALETTE.length;
      colorIdx = Math.floor(wavePos) % DJ_FLOOR_PALETTE.length;
      const crest = 0.5 + 0.5 * Math.sin((col - row) * 0.7 - beats * 2.1);
      intensity = 0.48 + crest * 0.34 + beatPulse * 0.18;
    } else if (pattern === 1) {
      // Concentric diamond pulse radiating from the center of the floor
      const dx = Math.abs(col - (DJ_FLOOR.cols - 1) * 0.5);
      const dy = Math.abs(row - (DJ_FLOOR.rows - 1) * 0.5);
      const ring = Math.floor(dx + dy);
      colorIdx = (ring + Math.floor(beats)) % DJ_FLOOR_PALETTE.length;
      const ripple = 0.5 + 0.5 * Math.sin(beats * Math.PI * 1.5 - (dx + dy) * 1.2);
      intensity = 0.44 + ripple * 0.42 + beatPulse * 0.14;
    } else {
      // Classic alternating disco checkerboard flash on every beat
      const isEven = (col + row) % 2 === 0;
      const step = Math.floor(beats * 2);
      const lit = (step % 2 === 0) === isEven;
      colorIdx = (col * 2 + row + step) % DJ_FLOOR_PALETTE.length;
      intensity = lit ? 0.78 + beatPulse * 0.22 : 0.26 + beatPulse * 0.16;
    }

    if (stepped) {
      intensity = Math.min(1, intensity + 0.32);
    }

    return { rgb: DJ_FLOOR_PALETTE[colorIdx], intensity: clamp(intensity, 0, 1), stepped };
  }

  private drawDjDanceFloor(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    entities: readonly RenderableEntity[],
    darknessAlpha: number,
    partyAlpha: number,
  ): void {
    const { x, y, width, height, cols, rows, pad, gap, tileSize } = DJ_FLOOR;
    ctx.save();

    // Soft outer contact shadow & dark recessed floor plate
    ctx.fillStyle = 'rgba(12, 8, 22, 0.45)';
    ctx.fillRect(x - 2, y - 1, width + 4, height + 5);

    // Metallic brushed trim frame
    ctx.fillStyle = '#251c36';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = darknessAlpha > 0.2 || partyAlpha > 0.1 ? '#5c4680' : '#4a3868';
    ctx.fillRect(x + 1, y + 1, width - 2, 2);
    ctx.fillRect(x + 1, y + height - 3, width - 2, 2);
    ctx.fillRect(x + 1, y + 1, 2, height - 2);
    ctx.fillRect(x + width - 3, y + 1, 2, height - 2);

    // Corner mounting bolts
    ctx.fillStyle = '#a99fc4';
    ctx.fillRect(x + 2, y + 2, 2, 2);
    ctx.fillRect(x + width - 4, y + 2, 2, 2);
    ctx.fillRect(x + 2, y + height - 4, 2, 2);
    ctx.fillRect(x + width - 4, y + height - 4, 2, 2);

    // Recessed dark grid bed
    ctx.fillStyle = '#120e1b';
    ctx.fillRect(x + pad - 1, y + pad - 1, width - pad * 2 + 2, height - pad * 2 + 2);

    // 8x4 glowing glass LED tiles
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const tx = x + pad + col * (tileSize + gap);
        const ty = y + pad + row * (tileSize + gap);
        const tile = this.getDjFloorTileState(col, row, elapsedMs, dj, entities);

        // Dark tinted glass tile base
        ctx.fillStyle = '#1b1429';
        ctx.fillRect(tx, ty, tileSize, tileSize);

        // Illuminated outer tile glow
        ctx.fillStyle = `rgba(${tile.rgb}, ${(tile.intensity * 0.68).toFixed(3)})`;
        ctx.fillRect(tx + 1, ty + 1, tileSize - 2, tileSize - 2);

        // Brighter inner LED diffuser pane
        ctx.fillStyle = `rgba(${tile.rgb}, ${(tile.intensity * 0.85).toFixed(3)})`;
        ctx.fillRect(tx + 4, ty + 4, tileSize - 8, tileSize - 8);

        // Subtle crisp white-tinted hot center & specular glass edge
        const centerBoost = tile.stepped ? 0.55 : tile.intensity * 0.28;
        ctx.fillStyle = `rgba(255, 250, 255, ${centerBoost.toFixed(3)})`;
        ctx.fillRect(tx + 7, ty + 7, tileSize - 14, tileSize - 14);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.12 + tile.intensity * 0.22).toFixed(3)})`;
        ctx.fillRect(tx + 2, ty + 2, tileSize - 4, 2);
      }
    }

    ctx.restore();
  }

  private drawDjDanceFloorGlow(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    entities: readonly RenderableEntity[],
    darknessAlpha: number,
    partyAlpha: number,
  ): void {
    const playing = Boolean(dj?.isPlaying);
    const { x, y, width, height, cols, rows, pad, gap, tileSize } = DJ_FLOOR;
    const cx = x + width * 0.5;
    const cy = y + height * 0.5;
    const modeBoost = 0.55 + darknessAlpha * 0.45 + partyAlpha * 0.35;
    const playBoost = playing ? 1 : 0.45;
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const beat = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Ambient neon spill cast outward onto surrounding floorboards
    const spillColor =
      Math.floor((elapsedMs / 1000) * (playing ? bpm / 120 : 0.35)) % 2 === 0
        ? '180, 93, 240'
        : '74, 227, 212';
    const spillRadius = 158 + (playing ? beat * 24 : 0);
    const spillGrad = ctx.createRadialGradient(cx, cy, 32, cx, cy, spillRadius);
    spillGrad.addColorStop(0, `rgba(${spillColor}, ${(0.16 * modeBoost * playBoost).toFixed(3)})`);
    spillGrad.addColorStop(0.55, `rgba(${spillColor}, ${(0.07 * modeBoost * playBoost).toFixed(3)})`);
    spillGrad.addColorStop(1, `rgba(${spillColor}, 0)`);
    ctx.fillStyle = spillGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, spillRadius, 0, Math.PI * 2);
    ctx.fill();

    // Subtle crisp glow halo over each brightly lit tile so the floor truly glows
    const tileAlphaScale = (0.1 + darknessAlpha * 0.14 + partyAlpha * 0.12) * playBoost;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const tile = this.getDjFloorTileState(col, row, elapsedMs, dj, entities);
        if (tile.intensity < 0.42 && !tile.stepped) continue;
        const tx = x + pad + col * (tileSize + gap);
        const ty = y + pad + row * (tileSize + gap);
        const boost = tile.stepped ? 1.45 : 1;
        ctx.fillStyle = `rgba(${tile.rgb}, ${(tile.intensity * tileAlphaScale * boost).toFixed(3)})`;
        ctx.fillRect(tx - 1, ty - 1, tileSize + 2, tileSize + 2);
      }
    }

    ctx.restore();
  }

  private drawDjAnimations(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    dj: DjState | null,
  ): void {
    const playing = Boolean(dj?.isPlaying);
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const t = (elapsedMs / 1000) * (bpm / 60);

    // Spinning vinyl highlight ticks
    if (playing) {
      const ang = t * Math.PI * 2;
      for (const cx of [x + 30, x + width - 30]) {
        const dx = Math.round(Math.cos(ang) * 4);
        const dy = Math.round(Math.sin(ang) * 2);
        ctx.fillStyle = '#e5d8ff';
        ctx.fillRect(cx + dx - 1, y + 13 + dy, 3, 2);
      }
    }

    // Animated equalizer bars on front panel of DJ booth
    const barCount = 10;
    for (let i = 0; i < barCount; i++) {
      const h = playing
        ? Math.max(3, Math.round(4 + Math.abs(Math.sin(t * 2.4 + i * 0.9)) * 14))
        : 3;
      const bx = x + 16 + i * 11;
      const by = y + 44 - h;
      ctx.fillStyle = i % 3 === 0 ? '#4ae3d4' : i % 3 === 1 ? '#b45df0' : '#f2c14e';
      ctx.fillRect(bx, by, 7, h);
    }

    // Tiny status LED
    ctx.fillStyle = playing ? '#4ae3a4' : '#d96b6b';
    ctx.fillRect(x + width - 16, y + 26, 4, 4);
  }

  private drawSpeakerPulse(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    dj: DjState | null,
  ): void {
    if (!dj?.isPlaying) return;
    const bpm = DJ_TRACKS[dj.trackIndex]?.bpm ?? 120;
    const thump = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));
    if (thump > 0.55) {
      ctx.fillStyle = 'rgba(74, 227, 212, 0.55)';
      ctx.fillRect(x + 12, y + 38, width - 24, 12);
    }
  }

  private drawBalloon(
    ctx: CanvasRenderingContext2D,
    balloon: BalloonPublic,
    elapsedMs: number,
    highlighted: boolean,
  ): void {
    const bob = Math.sin(elapsedMs * 0.0028 + balloon.index * 1.1) * 5;
    const sway = Math.cos(elapsedMs * 0.0019 + balloon.index * 0.7) * 2;
    const bx = Math.round(balloon.position.x + sway);
    const by = Math.round(balloon.position.y - 26 + bob);

    // Grounded contact shadow below balloon anchor
    ctx.fillStyle = 'rgba(24, 12, 8, 0.25)';
    ctx.beginPath();
    ctx.ellipse(balloon.position.x, balloon.position.y + 4, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Target proximity ring
    if (highlighted) {
      ctx.strokeStyle = 'rgba(255, 232, 138, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(balloon.position.x, balloon.position.y + 4, 16, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // String
    ctx.strokeStyle = 'rgba(245, 235, 220, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by + 16);
    ctx.quadraticCurveTo(bx - 3, by + 28, balloon.position.x, balloon.position.y + 2);
    ctx.stroke();

    // Pixel balloon body (outline + color + highlight sheen + knot)
    ctx.fillStyle = '#241813';
    ctx.fillRect(bx - 10, by - 12, 20, 24);
    ctx.fillRect(bx - 12, by - 8, 24, 16);
    ctx.fillRect(bx - 7, by - 14, 14, 28);

    ctx.fillStyle = balloon.color;
    ctx.fillRect(bx - 9, by - 11, 18, 22);
    ctx.fillRect(bx - 10, by - 7, 20, 14);
    ctx.fillRect(bx - 6, by - 13, 12, 26);

    // Gloss specular pixel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.fillRect(bx - 6, by - 9, 4, 6);
    ctx.fillRect(bx - 5, by - 11, 2, 2);

    // Knot
    ctx.fillStyle = '#f2e0c2';
    ctx.fillRect(bx - 2, by + 13, 4, 3);
  }

  private drawCakeAssembly(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    cake: CakeStateSnapshot | null,
    unlockAnimUntil: number,
    cutAnimUntil: number,
    cakeCandlesLit = true,
  ): void {
    const cx = Math.round(x + width * 0.5);
    const baseY = y + 32;
    const isLocked = !cake || cake.lockState === 'locked';
    const isCut = Boolean(cake?.isCut);

    if (!isCut) {
      // Whole celebratory 2-tier birthday cake
      // Bottom tier
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(cx - 26, baseY - 14, 52, 18);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(cx - 24, baseY - 12, 48, 14);
      ctx.fillStyle = '#e48d9e';
      ctx.fillRect(cx - 24, baseY - 12, 48, 5);
      // Frosting drips
      for (let dx = -20; dx <= 18; dx += 8) {
        ctx.fillRect(cx + dx, baseY - 7, 4, dx % 16 === 0 ? 5 : 3);
      }

      // Top tier
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(cx - 18, baseY - 28, 36, 16);
      ctx.fillStyle = '#fff5e4';
      ctx.fillRect(cx - 16, baseY - 26, 32, 12);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(cx - 16, baseY - 26, 32, 3);

      // Candles & flames (or tiny dark unlit wicks when blown out)
      const flicker = Math.sin(elapsedMs * 0.015) > 0 ? 1 : 0;
      for (const cdx of [-10, 0, 10]) {
        ctx.fillStyle = cdx === 0 ? '#4ea89b' : '#e05a5a';
        ctx.fillRect(cx + cdx - 2, baseY - 36, 4, 10);
        if (cakeCandlesLit) {
          ctx.fillStyle = '#f5a833';
          ctx.fillRect(cx + cdx - 2, baseY - 42 - flicker, 4, 6);
          ctx.fillStyle = '#fff7c2';
          ctx.fillRect(cx + cdx - 1, baseY - 40, 2, 3);
        } else {
          ctx.fillStyle = '#2a2626';
          ctx.fillRect(cx + cdx - 1, baseY - 39, 2, 3);
        }
      }
    } else {
      // Cut cake: small centerpiece crumb ring + 4 individually plated slices
      const slicePositions: Array<{ dx: number; dy: number }> = [
        { dx: -28, dy: -8 },
        { dx: 28, dy: -8 },
        { dx: -24, dy: 12 },
        { dx: 24, dy: 12 },
      ];
      ctx.fillStyle = 'rgba(255, 240, 214, 0.45)';
      ctx.fillRect(cx - 10, baseY - 4, 20, 8);

      for (const slice of cake!.slices) {
        if (slice.status !== 'available') continue;
        const pos = slicePositions[slice.index % slicePositions.length];
        const sx = cx + pos.dx;
        const sy = baseY + pos.dy;
        // Little porcelain plate
        ctx.fillStyle = '#e8edf2';
        ctx.fillRect(sx - 10, sy - 6, 20, 12);
        // Cake wedge
        ctx.fillStyle = '#f7e4cf';
        ctx.fillRect(sx - 7, sy - 5, 14, 8);
        ctx.fillStyle = '#e48d9e';
        ctx.fillRect(sx - 7, sy - 5, 14, 3);
        ctx.fillStyle = '#d9483b';
        ctx.fillRect(sx - 2, sy - 7, 4, 3);
      }
    }

    // Padlock badge when locked
    if (isLocked) {
      const ly = baseY - 12;
      ctx.fillStyle = '#241813';
      ctx.fillRect(cx - 9, ly - 5, 18, 16);
      ctx.fillStyle = '#c89b3c';
      ctx.fillRect(cx - 7, ly - 3, 14, 12);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(cx - 5, ly - 1, 10, 8);
      // Shackle
      ctx.strokeStyle = '#dce2ea';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, ly - 4, 5, Math.PI, 0);
      ctx.stroke();
      // Keyhole
      ctx.fillStyle = '#2b1b12';
      ctx.fillRect(cx - 1, ly + 1, 2, 4);
    } else if (!isCut) {
      // Soft golden shimmer inviting Birthday Boy to cut
      const glow = 0.25 + 0.15 * Math.sin(elapsedMs * 0.006);
      ctx.strokeStyle = `rgba(255, 224, 128, ${glow})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, baseY - 10, 34, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const now = Date.now();
    if (unlockAnimUntil > now) {
      const p = 1 - (unlockAnimUntil - now) / 900;
      ctx.strokeStyle = `rgba(255, 224, 115, ${1 - p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, baseY - 12, 20 + p * 54, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (cutAnimUntil > now) {
      const p = 1 - (cutAnimUntil - now) / 700;
      ctx.strokeStyle = `rgba(255, 255, 255, ${1 - p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 32 + p * 12, baseY - 34 + p * 34);
      ctx.lineTo(cx + 32 - p * 12, baseY + 6 - p * 28);
      ctx.stroke();
    }
  }

  private drawGiftBoxesOnTable(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    _width: number,
    elapsedMs: number,
    gifts: readonly GiftSummary[],
    localRole: PlayerRole | null,
  ): void {
    const unopened = gifts.filter((g) => !g.opened);
    const displayCount = Math.min(unopened.length, 4);
    for (let i = 0; i < displayCount; i++) {
      const gx = x + 46 + i * 24;
      const gy = y + 8 + (i % 2) * 8;
      const boxColors = ['#e05a5a', '#4ea89b', '#b45df0', '#e6a83a'];
      ctx.fillStyle = boxColors[i % boxColors.length];
      ctx.fillRect(gx, gy, 18, 16);
      ctx.fillStyle = '#fff0c7';
      ctx.fillRect(gx + 7, gy, 4, 16);
      ctx.fillRect(gx, gy + 6, 18, 3);
      if (localRole === 'birthday_boy' && Math.sin(elapsedMs * 0.008 + i) > 0.25) {
        ctx.fillStyle = '#ffe588';
        ctx.fillRect(gx + 8, gy - 6, 3, 3);
      }
    }
  }

  private getOrLoadTvImage(url: string): CachedTvImage {
    const existing = this.tvImageCache.get(url);
    if (existing) {
      return existing;
    }
    const img = new Image();
    const record: CachedTvImage = { url, img, status: 'loading' };
    img.onload = () => {
      record.status = 'loaded';
    };
    img.onerror = () => {
      record.status = 'error';
    };
    img.src = url;
    this.tvImageCache.set(url, record);
    return record;
  }

  private drawSharedTvScreen(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    elapsedMs: number,
    tv: TvState | null,
  ): void {
    const sx = x + 12;
    const sy = y + 6;
    const sw = width - 24;
    const sh = height - 38;

    const isOn = Boolean(tv?.isOn);
    // Tiny power indicator LED on bezel
    ctx.fillStyle = isOn ? '#5ce082' : '#d9483b';
    ctx.fillRect(x + width - 16, y + height - 29, 4, 2);

    if (!isOn) {
      ctx.fillStyle = '#0c0e14';
      ctx.fillRect(sx, sy, sw, sh);
      // Subtle dark screen reflection diagonal
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(sx + 6, sy + 4, 18, 2);
      ctx.fillRect(sx + 10, sy + 8, 12, 2);
      return;
    }

    // Soft ambient screen glow onto wall/floor
    ctx.save();
    ctx.fillStyle = 'rgba(130, 195, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(x + width / 2, sy + sh + 16, width * 0.62, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const media = tv?.currentImageId ? getTvMediaById(tv.currentImageId) : undefined;
    const key = media ? media.id : '__empty__';
    if (this.lastTvImageKey !== key) {
      this.lastTvImageKey = key;
      this.tvFadeStartMs = elapsedMs;
    }
    const fadeAlpha = clamp((elapsedMs - this.tvFadeStartMs) / 260, 0, 1);

    ctx.fillStyle = '#182436';
    ctx.fillRect(sx, sy, sw, sh);

    if (!media) {
      // Friendly pixel fallback screen when TV library is empty
      ctx.fillStyle = '#243a56';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      ctx.fillStyle = '#ffe27a';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PARTY TV', sx + sw / 2, sy + sh / 2 - 2);
      ctx.fillStyle = '#b9d6f2';
      ctx.font = '7px monospace';
      ctx.fillText('NO PHOTOS', sx + sw / 2, sy + sh / 2 + 8);
      return;
    }

    const cached = this.getOrLoadTvImage(media.url);
    if (cached.status === 'loaded' && cached.img.naturalWidth > 0) {
      // Aspect-ratio preserving object-contain fit inside the pixel TV screen
      const imgAspect = cached.img.naturalWidth / cached.img.naturalHeight;
      const boxAspect = sw / sh;
      let dw = sw;
      let dh = sh;
      if (imgAspect > boxAspect) {
        dh = sw / imgAspect;
      } else {
        dw = sh * imgAspect;
      }
      const dx = sx + (sw - dw) / 2;
      const dy = sy + (sh - dh) / 2;
      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(cached.img, dx, dy, dw, dh);
      ctx.restore();
    } else if (cached.status === 'error') {
      ctx.fillStyle = '#3a222b';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      ctx.fillStyle = '#f28aa3';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('IMG ERROR', sx + sw / 2, sy + sh / 2 + 2);
    } else {
      ctx.fillStyle = '#2c4666';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      const barW = 14 + Math.sin(elapsedMs * 0.008) * 10;
      ctx.fillStyle = '#8cc5ff';
      ctx.fillRect(sx + sw / 2 - barW / 2, sy + sh / 2 - 2, barW, 4);
    }
  }

  private drawCakeBall(ctx: CanvasRenderingContext2D, ball: CakeBallSnapshot, elapsedMs: number): void {
    const x = ball.position.x;
    const y = ball.position.y;
    const lifetimeMs = ball.lifetimeMs && ball.lifetimeMs > 0 ? ball.lifetimeMs : 1500;
    const progress = clamp((ball.ageMs ?? 0) / lifetimeMs, 0, 1);
    // Subtle vertical arc height illusion while preserving top-down floor collision shadow.
    const arcZ = Math.sin(Math.min(1, progress * 1.45) * Math.PI) * 20;
    const drawY = y - arcZ;
    const spinAngle = (elapsedMs * 0.015) + progress * 12;

    if (Math.random() < 0.55) {
      this.spawnFrostingTrail(x, drawY);
    }

    // Ground shadow stays at true collision point
    ctx.fillStyle = 'rgba(24, 12, 8, 0.25)';
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y + 10), Math.max(4, 7 - arcZ * 0.1), 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rotating frosting cake ball, triangular cake slice, or whole frosted cake
    ctx.save();
    ctx.translate(Math.round(x), Math.round(drawY));
    ctx.rotate(spinAngle);

    if (ball.kind === 'whole_cake') {
      // Whole flying birthday cake with pink frosting drips & mini candle
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(-13, -10, 26, 18);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(-11, -3, 22, 9);
      ctx.fillStyle = '#ff99b8';
      ctx.fillRect(-11, -8, 22, 6);
      ctx.fillStyle = '#fff5fa';
      ctx.fillRect(-9, -3, 4, 3);
      ctx.fillRect(-1, -3, 4, 3);
      ctx.fillRect(6, -3, 4, 3);
      ctx.fillStyle = '#fff2c2';
      ctx.fillRect(-1, -13, 3, 5);
      ctx.fillStyle = '#ffb84d';
      ctx.fillRect(-1, -16, 3, 3);
    } else if (ball.kind === 'cake_slice') {
      // Tumbling triangular frosting cake slice
      ctx.fillStyle = '#5c3322';
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(10, 6);
      ctx.lineTo(6, -7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f7e4cf';
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(8, 4);
      ctx.lineTo(5, -5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f28aa3';
      ctx.beginPath();
      ctx.moveTo(-3, -2);
      ctx.lineTo(8, 4);
      ctx.lineTo(5, -5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(2, -7, 3, 3);
    } else {
      ctx.fillStyle = '#5c3322';
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff4e0';
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f28aa3';
      ctx.beginPath();
      ctx.arc(-1, -2, ball.radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(-1, -ball.radius + 1, 3, 3);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(2, 1, 2, 2);
    }
    ctx.restore();
  }

  private drawCakeFloorSplat(
    ctx: CanvasRenderingContext2D,
    splat: CakeFloorSplat,
    now: number,
  ): void {
    const remaining = Math.max(0, splat.expiresAt - now);
    const alpha = Math.min(1, remaining / 4000);
    const isWhole = splat.kind === 'whole_cake';

    ctx.save();
    ctx.globalAlpha = 0.92 * alpha;
    ctx.translate(Math.round(splat.position.x), Math.round(splat.position.y));
    ctx.rotate(splat.rotation);

    if (isWhole) {
      // Big messy smashed birthday cake puddle
      ctx.fillStyle = 'rgba(255, 244, 224, 0.95)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 138, 163, 0.9)';
      ctx.beginPath();
      ctx.ellipse(-4, -2, 14, 9, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f7d9b5';
      ctx.fillRect(-6, -4, 12, 7);
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(7, -6, 4, 4);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(-14, 4, 3, 3);
      ctx.fillRect(10, 5, 3, 3);
      ctx.fillStyle = '#4ea89b';
      ctx.fillRect(-2, -9, 3, 3);
    } else {
      // Cute cake slice frosting splat
      ctx.fillStyle = 'rgba(255, 244, 224, 0.92)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 138, 163, 0.88)';
      ctx.beginPath();
      ctx.ellipse(-2, -1, 9, 5.5, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(4, -3, 3, 3);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(-8, 2, 2, 2);
    }
    ctx.restore();
  }

  private drawFridgeChillAtmosphere(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    fridgeIsOpen: boolean,
    chillIntensity: number,
    fireplaceLit: boolean,
  ): void {
    ctx.save();
    // 1. Cold mist wafting gently outward from the open fridge door
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height;
        const mistAlpha = 0.14 + chillIntensity * 0.22;
        for (let i = 0; i < 4; i++) {
          const phase = ((elapsedMs * 0.00055 + i * 0.25) % 1);
          const spreadX = Math.sin(elapsedMs * 0.001 + i * 1.9) * (16 + phase * 38);
          const driftY = phase * 58;
          const radius = 14 + phase * 24;
          ctx.fillStyle = `rgba(210, 240, 255, ${(mistAlpha * (1 - phase)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(fx + spreadX, fy + driftY, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Subtle icy ambient tint + drifting pixel snowflakes once room is chilled.
    //    Around the lit fireplace, radiant heat melts the frost tint and snowflakes.
    if (chillIntensity > 0.01) {
      if (fireplaceLit) {
        const fp = getFireplaceAnchor();
        const tintAlpha = 0.1 * chillIntensity;
        const frostGrad = ctx.createRadialGradient(
          fp.x,
          fp.y,
          72,
          fp.x,
          fp.y,
          FIREPLACE_WARMTH_OUTER_RADIUS + 40,
        );
        frostGrad.addColorStop(0, 'rgba(140, 210, 255, 0)');
        frostGrad.addColorStop(0.55, `rgba(140, 210, 255, ${(tintAlpha * 0.45).toFixed(3)})`);
        frostGrad.addColorStop(1, `rgba(140, 210, 255, ${tintAlpha.toFixed(3)})`);
        ctx.fillStyle = frostGrad;
        ctx.fillRect(0, 0, this.world.width, this.world.height);

        // Cozy warm hearth aura contrasting against the chilly room
        const flicker = 0.92 + Math.sin(elapsedMs * 0.011) * 0.05 + Math.cos(elapsedMs * 0.019) * 0.03;
        const warmGrad = ctx.createRadialGradient(
          fp.x,
          fp.y - 6,
          12,
          fp.x,
          fp.y,
          (FIREPLACE_WARMTH_OUTER_RADIUS - 30) * flicker,
        );
        warmGrad.addColorStop(0, `rgba(255, 178, 86, ${(0.22 * chillIntensity).toFixed(3)})`);
        warmGrad.addColorStop(0.55, `rgba(255, 146, 60, ${(0.1 * chillIntensity).toFixed(3)})`);
        warmGrad.addColorStop(1, 'rgba(255, 130, 48, 0)');
        ctx.fillStyle = warmGrad;
        ctx.beginPath();
        ctx.arc(fp.x, fp.y, (FIREPLACE_WARMTH_OUTER_RADIUS - 30) * flicker, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(140, 210, 255, ${(0.1 * chillIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, this.world.width, this.world.height);
      }

      const flakeCount = Math.floor(14 + chillIntensity * 22);
      const baseFlakeAlpha = 0.35 + chillIntensity * 0.45;
      for (let i = 0; i < flakeCount; i++) {
        const seedX = (i * 197.3) % this.world.width;
        const speedY = 0.018 + (i % 5) * 0.006;
        const x = (seedX + Math.sin(elapsedMs * 0.0012 + i * 1.7) * 22 + this.world.width) % this.world.width;
        const y = (elapsedMs * speedY + i * 67) % this.world.height;
        const warmth = fireplaceLit ? getFireplaceWarmthAt({ x, y }, true) : 0;
        const flakeAlpha = baseFlakeAlpha * (1 - warmth);
        if (flakeAlpha <= 0.04) continue;
        ctx.fillStyle = `rgba(235, 250, 255, ${flakeAlpha.toFixed(3)})`;
        const sz = i % 3 === 0 ? 3 : 2;
        ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
      }
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.shape === 'shard') {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size + 2, Math.max(2, p.size - 1));
      } else {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    if (this.floatingTexts.length === 0) return;
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      const alpha = Math.max(0, 1 - ft.life / ft.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#24140e';
      ctx.fillText(ft.text, Math.round(ft.x + 1), Math.round(ft.y + 1));
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.restore();
  }

  private drawEmojiPops(ctx: CanvasRenderingContext2D): void {
    if (this.emojiPops.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.emojiPops.length; i++) {
      const ep = this.emojiPops[i];
      const p = Math.max(0, Math.min(1, ep.life / ep.maxLife));
      // Bouncy pop-in scale, steady float, smooth fade-out
      let scale = 1;
      if (p < 0.16) {
        const u = p / 0.16;
        scale = 0.25 + u * 0.95;
      } else if (p < 0.3) {
        const u = (p - 0.16) / 0.14;
        scale = 1.2 - u * 0.2;
      } else {
        scale = 1 - (p - 0.3) * 0.15;
      }
      const alpha = p > 0.65 ? Math.max(0, 1 - (p - 0.65) / 0.35) : 1;
      const swayX = Math.sin(ep.wobblePhase + p * Math.PI * 2.2) * ep.wobbleAmp * p;
      const rot = Math.sin(ep.wobblePhase + p * Math.PI * 2) * ep.rotAmp;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ep.x + swayX, ep.y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.font = `${Math.round(ep.size)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.fillText(ep.symbol, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawFireplaceFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
    fireplaceLit = true,
    mantleCandlesLit = true,
  ): void {
    const t = elapsedMs * 0.008;
    const baseY = y + 84;
    const cx = x + 80;

    if (fireplaceLit) {
      const h1 = Math.round(14 + Math.sin(t * 2.1) * 4);
      const h2 = Math.round(18 + Math.cos(t * 2.9 + 1) * 5);
      const h3 = Math.round(12 + Math.sin(t * 2.5 + 2) * 3);

      ctx.fillStyle = '#e65c28';
      ctx.fillRect(cx - 26, baseY - h1, 18, h1);
      ctx.fillRect(cx - 10, baseY - h2, 22, h2);
      ctx.fillRect(cx + 10, baseY - h3, 16, h3);

      ctx.fillStyle = '#f5a833';
      ctx.fillRect(cx - 22, baseY - Math.floor(h1 * 0.7), 10, Math.floor(h1 * 0.7));
      ctx.fillRect(cx - 6, baseY - Math.floor(h2 * 0.75), 14, Math.floor(h2 * 0.75));
      ctx.fillRect(cx + 12, baseY - Math.floor(h3 * 0.65), 8, Math.floor(h3 * 0.65));

      ctx.fillStyle = '#fff0a8';
      ctx.fillRect(cx - 3, baseY - Math.floor(h2 * 0.45), 8, Math.floor(h2 * 0.45));
    } else {
      // Charred cooled oak logs when the fire is put out
      ctx.fillStyle = '#211c1a';
      ctx.fillRect(x + 46, y + 88, 68, 10);
      ctx.fillStyle = '#2e2724';
      ctx.fillRect(x + 54, y + 82, 52, 8);
      ctx.fillStyle = '#3b3533';
      ctx.fillRect(x + 62, y + 84, 18, 3);
      ctx.fillRect(x + 86, y + 90, 16, 3);
    }

    if (mantleCandlesLit) {
      const cFlicker = Math.sin(t * 1.9) > 0 ? 1 : 0;
      ctx.fillStyle = '#ffe27a';
      ctx.fillRect(x + 19, y + 18 - cFlicker, 4, 6);
      ctx.fillRect(x + 137, y + 18 + cFlicker, 4, 6);
    } else {
      // Unlit dark wicks on the mantle candlesticks
      ctx.fillStyle = '#2a2626';
      ctx.fillRect(x + 20, y + 21, 2, 3);
      ctx.fillRect(x + 138, y + 21, 2, 3);
    }
  }

  private drawClockPendulum(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
  ): void {
    const swing = Math.sin(elapsedMs * 0.00314) * 6;
    const pivotX = x + 23;
    const pivotY = y + 50;
    const bobX = Math.round(pivotX + swing);
    const bobY = y + 78;

    ctx.strokeStyle = '#c89a45';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    ctx.fillStyle = '#f2c75c';
    ctx.fillRect(bobX - 4, bobY - 3, 8, 8);
  }

  private drawTableCandleFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    lit = true,
  ): void {
    const flicker = Math.sin(elapsedMs * 0.012);
    for (const cx of [x + 108, x + width - 116]) {
      if (lit) {
        ctx.fillStyle = 'rgba(255, 224, 128, 0.24)';
        ctx.beginPath();
        ctx.arc(cx + 5, y + 17, 15 + flicker * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f5a833';
        ctx.fillRect(cx + 3, y + 13 - (flicker > 0.2 ? 1 : 0), 4, 7);
        ctx.fillStyle = '#fff5c2';
        ctx.fillRect(cx + 4, y + 15, 2, 4);
      } else {
        // Blown-out unlit candle wick
        ctx.fillStyle = '#2a2626';
        ctx.fillRect(cx + 4, y + 17, 2, 3);
      }
    }
  }

  private drawSunbeamDustMotes(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    darknessAlpha: number,
    windowsClosed: readonly boolean[],
  ): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;
    ctx.fillStyle =
      darknessAlpha > 0.35 ? 'rgba(195, 220, 255, 0.58)' : 'rgba(255, 240, 198, 0.55)';
    for (let w = 0; w < this.world.definition.windows.length; w++) {
      if (windowsClosed[w]) continue;
      const win = this.world.definition.windows[w];
      for (let i = 0; i < 4; i++) {
        const seed = w * 13 + i * 7;
        const mx = win.x + 14 + ((seed * 19 + elapsedMs * 0.008) % (win.width - 10));
        const my =
          wallBottom +
          16 +
          ((seed * 23 + elapsedMs * 0.006 + Math.sin(elapsedMs * 0.001 + seed) * 14) % 130);
        ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
      }
    }
  }

  private drawDanceFloorLinks(
    ctx: CanvasRenderingContext2D,
    entities: readonly RenderableEntity[],
    emotes: readonly ActiveEmoteBubble[],
    now: number,
    elapsedMs: number,
    postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    const groups = new Map<string, { emote: PartyEmote; dancers: RenderableEntity[]; startedAt: number }>();
    for (const bubble of emotes) {
      if (!bubble.groupId || bubble.expiresAt <= now) continue;
      const entity = entities.find((e) => e.id === bubble.playerId);
      if (!entity) continue;
      let entry = groups.get(bubble.groupId);
      if (!entry) {
        entry = { emote: bubble.emote, dancers: [], startedAt: bubble.startedAt };
        groups.set(bubble.groupId, entry);
      }
      entry.dancers.push(entity);
    }

    for (const group of groups.values()) {
      const t = Math.max(0, now - group.startedAt);
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.01);
      const isCouple = group.emote === 'couple_waltz' || group.emote === 'couple_twirl';
      const isConga = group.emote === 'group_conga';
      const isCircle = group.emote === 'group_circle';
      const isWave = group.emote === 'group_wave';

      ctx.save();
      if (group.dancers.length === 1) {
        // Open invite pulsing ring while waiting for partner/friends
        const solo = group.dancers[0];
        const r = 24 + pulse * 10;
        ctx.strokeStyle = isCouple
          ? `rgba(255, 138, 184, ${0.4 + pulse * 0.35})`
          : `rgba(110, 224, 255, ${0.4 + pulse * 0.35})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.ellipse(solo.position.x, solo.position.y + 2, r, r * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        continue;
      }

      if (isCouple && group.dancers.length >= 2) {
        const a = group.dancers[0];
        const b = group.dancers[1];
        const mx = (a.position.x + b.position.x) * 0.5;
        const my = (a.position.y + b.position.y) * 0.5;
        const dist = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y);
        const grad = ctx.createRadialGradient(mx, my, 4, mx, my, Math.max(36, dist * 0.65));
        grad.addColorStop(0, group.emote === 'couple_waltz' ? 'rgba(255, 128, 178, 0.28)' : 'rgba(255, 200, 110, 0.28)');
        grad.addColorStop(1, 'rgba(255, 128, 178, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(mx, my + 2, Math.max(40, dist * 0.65), Math.max(24, dist * 0.38), 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle =
          group.emote === 'couple_waltz'
            ? `rgba(255, 148, 194, ${0.55 + pulse * 0.3})`
            : `rgba(255, 214, 112, ${0.55 + pulse * 0.3})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(a.position.x, a.position.y + 2);
        ctx.lineTo(b.position.x, b.position.y + 2);
        ctx.stroke();

        // Floating heart between couple kept crisp above lightmap
        const heartY = my - 46 - Math.sin(elapsedMs * 0.008) * 6;
        postLightmapOverlays.push((targetCtx) => {
          targetCtx.save();
          targetCtx.font = '16px system-ui, sans-serif';
          targetCtx.textAlign = 'center';
          targetCtx.textBaseline = 'middle';
          targetCtx.fillText(group.emote === 'couple_waltz' ? '💖' : '✨', mx, heartY);
          targetCtx.restore();
        });
      } else if (isConga) {
        ctx.strokeStyle = `rgba(255, 210, 96, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -(t * 0.06);
        ctx.beginPath();
        group.dancers.forEach((d, idx) => {
          if (idx === 0) ctx.moveTo(d.position.x, d.position.y + 2);
          else ctx.lineTo(d.position.x, d.position.y + 2);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (isCircle) {
        let cx = 0;
        let cy = 0;
        for (const d of group.dancers) {
          cx += d.position.x;
          cy += d.position.y;
        }
        cx /= group.dancers.length;
        cy /= group.dancers.length;
        let maxR = 46;
        for (const d of group.dancers) {
          maxR = Math.max(maxR, Math.hypot(d.position.x - cx, d.position.y - cy) + 12);
        }
        ctx.strokeStyle = `hsla(${(t * 0.15) % 360}, 90%, 72%, ${0.55 + pulse * 0.25})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = t * 0.05;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, maxR, maxR * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (isWave) {
        ctx.strokeStyle = `rgba(116, 218, 255, ${0.5 + pulse * 0.35})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        group.dancers.forEach((d, idx) => {
          const wy = d.position.y + 2 + Math.sin(t * 0.012 - idx * 0.9) * 8;
          if (idx === 0) ctx.moveTo(d.position.x, wy);
          else ctx.lineTo(d.position.x, wy);
        });
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private getSeatAnchor(
    entity: RenderableEntity,
    seatProp: FurnitureProp,
  ): { x: number; cushionY: number; showSouthBackrest: boolean } {
    const { x, y, width } = seatProp.rect;
    switch (seatProp.kind) {
      case 'chair_north':
        return { x: entity.position.x, cushionY: y + 22, showSouthBackrest: false };
      case 'chair_south':
        return { x: entity.position.x, cushionY: y + 20, showSouthBackrest: true };
      case 'chair_west':
        return { x: x + 22, cushionY: y + 22, showSouthBackrest: false };
      case 'chair_east':
        return { x: x + width - 22, cushionY: y + 22, showSouthBackrest: false };
      case 'sofa_lounge':
        return { x: entity.position.x, cushionY: y + 36, showSouthBackrest: false };
      case 'tv_sofa_north':
        return { x: x + width * 0.5, cushionY: y + 35, showSouthBackrest: false };
      case 'tv_sofa_south':
        return { x: x + width * 0.5, cushionY: y + 24, showSouthBackrest: true };
      case 'tv_sofa_west':
        return { x: x + 31, cushionY: y + 32, showSouthBackrest: false };
      case 'tv_sofa_east':
        return { x: x + width - 31, cushionY: y + 32, showSouthBackrest: false };
      case 'loveseat_east':
        return { x: entity.position.x, cushionY: y + 35, showSouthBackrest: false };
      case 'armchair':
        return { x: x + width * 0.5, cushionY: y + 35, showSouthBackrest: false };
      case 'bistro_chair': {
        const isLeft = seatProp.id.endsWith('_l');
        return {
          x: x + width * 0.5 + (isLeft ? 2 : -2),
          cushionY: y + 22,
          showSouthBackrest: false,
        };
      }
      case 'entry_bench':
        return { x: entity.position.x, cushionY: y + 21, showSouthBackrest: false };
      default:
        return { x: entity.position.x, cushionY: entity.position.y - 6, showSouthBackrest: false };
    }
  }

  private drawSeatedLegs(
    ctx: CanvasRenderingContext2D,
    px: number,
    hipY: number,
    facing: RenderableEntity['facing'],
    role: PlayerRole,
  ): void {
    const pants = role === 'birthday_boy' ? '#2c3d59' : '#393230';
    const pantsLight = role === 'birthday_boy' ? '#3d5478' : '#504643';
    const pantsDark = role === 'birthday_boy' ? '#1e2a3f' : '#25201f';
    const boot = '#4c2e1f';
    const bootDark = '#2d1a11';
    const outline = '#241813';

    if (facing === 'down') {
      // Two tucked bent thighs/knees resting forward across the cushion edge, shins dropping slightly down
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY - 1, 7, 7);
      ctx.fillRect(px + 1, hipY - 1, 7, 7);

      ctx.fillStyle = pants;
      ctx.fillRect(px - 7, hipY, 5, 5);
      ctx.fillRect(px + 2, hipY, 5, 5);
      ctx.fillStyle = pantsLight;
      ctx.fillRect(px - 6, hipY + 1, 3, 2);
      ctx.fillRect(px + 3, hipY + 1, 3, 2);

      // Boots dangling neatly over the front edge of the cushion
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY + 5, 7, 4);
      ctx.fillRect(px + 1, hipY + 5, 7, 4);
      ctx.fillStyle = boot;
      ctx.fillRect(px - 7, hipY + 6, 5, 2);
      ctx.fillStyle = bootDark;
      ctx.fillRect(px + 2, hipY + 6, 5, 2);
    } else if (facing === 'up') {
      // Seated rear/hips resting solidly on the cushion with dark heels tucked slightly underneath
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY - 1, 16, 4);
      ctx.fillStyle = pantsDark;
      ctx.fillRect(px - 7, hipY, 14, 2);
      ctx.fillStyle = bootDark;
      ctx.fillRect(px - 6, hipY + 2, 4, 2);
      ctx.fillRect(px + 2, hipY + 2, 4, 2);
    } else {
      const dir = facing === 'right' ? 1 : -1;
      const thighX = dir > 0 ? px - 2 : px - 8;
      const shinX = dir > 0 ? px + 4 : px - 10;
      const bootX = dir > 0 ? px + 4 : px - 12;

      // Horizontal bent thigh across the cushion
      ctx.fillStyle = outline;
      ctx.fillRect(thighX - 1, hipY - 1, 12, 6);
      ctx.fillStyle = pants;
      ctx.fillRect(thighX, hipY, 10, 4);
      ctx.fillStyle = pantsLight;
      ctx.fillRect(thighX + (dir > 0 ? 4 : 2), hipY, 4, 2);

      // Shin dropping straight down from knee
      ctx.fillStyle = outline;
      ctx.fillRect(shinX - 1, hipY + 3, 7, 5);
      ctx.fillStyle = pantsDark;
      ctx.fillRect(shinX, hipY + 3, 5, 4);

      // Boot jutting slightly forward off the seat
      ctx.fillStyle = outline;
      ctx.fillRect(bootX - 1, hipY + 6, 9, 4);
      ctx.fillStyle = boot;
      ctx.fillRect(bootX, hipY + 7, 7, 2);
    }
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    entity: RenderableEntity,
    elapsedMs: number,
    bubble: ActiveEmoteBubble | null,
    isThrowing = false,
    isHitFlashing = false,
    postLightmapOverlays?: Array<(targetCtx: CanvasRenderingContext2D) => void>,
    chillIntensity = 0,
    fireplaceWarmth = 0,
    seat: RoomSeat | null = null,
    seatProp: FurnitureProp | null = null,
    slapRecoil: { until: number; dirX: number; dirY: number } | null = null,
  ): void {
    const stunShakeX = entity.isStunned ? Math.sin(elapsedMs * 0.08) * 3 : 0;
    const chillShiverX =
      chillIntensity > 0.05 && entity.connectionStatus === 'connected'
        ? Math.sin(elapsedMs * 0.055 + entity.position.x * 0.13) * (1.4 * chillIntensity)
        : 0;
    const isProperlySeated = Boolean(entity.isSitting && seat && seatProp);
    const seatAnchor = isProperlySeated && seatProp ? this.getSeatAnchor(entity, seatProp) : null;
    const throwLungeX = isThrowing
      ? entity.facing === 'left'
        ? -4
        : entity.facing === 'right'
          ? 4
          : 0
      : 0;
    const throwLungeY = isThrowing
      ? entity.facing === 'up'
        ? -3
        : entity.facing === 'down'
          ? 3
          : -2
      : 0;

    // Procedural animation transforms for funny dances, clapping, jumping, couple & group dances
    const now = Date.now();
    let animOffsetX = 0;
    let animOffsetY = 0;
    let animRotate = 0;
    let animScaleX = 1;
    let animScaleY = 1;
    let overrideRow: number | null = null;
    let showWings = false;
    let showClapPulse = 0;
    let showDiscoGlow = false;
    let showWaveSpark = false;
    let wingAngle = 0;

    if (bubble && bubble.expiresAt > now) {
      const t = Math.max(0, now - bubble.startedAt);
      const groupIdx = bubble.groupIndex ?? 0;
      const groupSize = Math.max(1, bubble.groupSize ?? 1);

      switch (bubble.emote) {
        case 'dance_wiggle': {
          // 4s silly hip-wiggle & shimmy
          const sway = Math.sin(t * 0.017);
          const bounce = Math.sin(t * 0.034);
          animOffsetX = sway * 8;
          animOffsetY = -Math.abs(sway) * 4;
          animRotate = sway * 0.24;
          animScaleX = 1 + bounce * 0.14;
          animScaleY = 1 - bounce * 0.11;
          break;
        }
        case 'dance_chicken': {
          // 5s hilarious chicken dance: flap -> wiggle -> hop -> kick
          const phase = t % 1250;
          showWings = true;
          if (phase < 550) {
            wingAngle = Math.sin(t * 0.045) * 0.9;
            animOffsetY = -Math.abs(Math.sin(t * 0.02)) * 9;
            animRotate = Math.sin(t * 0.022) * 0.1;
          } else if (phase < 950) {
            wingAngle = 0.25;
            animOffsetX = Math.sin(t * 0.032) * 7;
            animRotate = Math.sin(t * 0.032) * 0.28;
            animScaleX = 1.1;
            animScaleY = 0.92;
          } else {
            wingAngle = -0.6;
            const hop = Math.sin(((phase - 950) / 300) * Math.PI);
            animOffsetY = -hop * 14;
            animScaleY = 1 + hop * 0.12;
            animScaleX = 1 - hop * 0.08;
            overrideRow = Math.floor(t / 110) % 4;
          }
          break;
        }
        case 'dance_disco': {
          // 10s epic disco fever groove
          showDiscoGlow = true;
          const move = Math.floor(t / 2500) % 4;
          if (move === 0) {
            // Point & lean
            const beat = Math.sin(t * 0.012);
            animRotate = beat * 0.26;
            animOffsetY = -Math.abs(beat) * 7;
            animScaleX = 1 + Math.cos(t * 0.024) * 0.08;
          } else if (move === 1) {
            // Moonwalk glide
            animOffsetX = Math.sin(t * 0.0065) * 14;
            animRotate = -Math.cos(t * 0.0065) * 0.18;
            animOffsetY = -Math.abs(Math.sin(t * 0.018)) * 5;
          } else if (move === 2) {
            // Disco spin-hop
            overrideRow = Math.floor(t / 140) % 4;
            animOffsetY = -Math.abs(Math.sin(t * 0.016)) * 12;
            animScaleX = 0.92 + Math.abs(Math.cos(t * 0.016)) * 0.18;
          } else {
            // Double-time groove
            const beat = Math.sin(t * 0.026);
            animOffsetX = Math.sin(t * 0.013) * 6;
            animOffsetY = -Math.abs(beat) * 8;
            animRotate = beat * 0.2;
            animScaleX = 1 + beat * 0.1;
            animScaleY = 1 - beat * 0.08;
          }
          break;
        }
        case 'clap': {
          // 6s energetic clapping with beat rings
          const beatPeriod = 380;
          const beatPhase = (t % beatPeriod) / beatPeriod;
          const impact = beatPhase < 0.28 ? 1 - beatPhase / 0.28 : 0;
          showClapPulse = impact;
          animOffsetY = -Math.abs(Math.sin((t / beatPeriod) * Math.PI)) * 5;
          animScaleX = 1 + impact * 0.1;
          animScaleY = 1 - impact * 0.08;
          break;
        }
        case 'jump': {
          // 5s high joyful jumps with gravity arc & squash-stretch
          const cycle = 625;
          const u = (t % cycle) / cycle;
          if (u < 0.14) {
            // Crouch anticipation
            const c = u / 0.14;
            animScaleX = 1 + c * 0.22;
            animScaleY = 1 - c * 0.2;
            animOffsetY = c * 2;
          } else if (u < 0.82) {
            // Airborne parabola
            const air = (u - 0.14) / 0.68;
            const height = 4 * air * (1 - air);
            animOffsetY = -height * 30;
            const stretch = Math.abs(air - 0.5) * 2;
            animScaleY = 1 + stretch * 0.14;
            animScaleX = 1 - stretch * 0.1;
          } else {
            // Landing squash
            const land = 1 - (u - 0.82) / 0.18;
            animScaleX = 1 + land * 0.24;
            animScaleY = 1 - land * 0.18;
            animOffsetY = land * 2;
          }
          break;
        }
        case 'couple_waltz': {
          const sign = groupIdx % 2 === 0 ? 1 : -1;
          const angle = t * 0.0055;
          animOffsetX = Math.sin(angle) * 10 * sign;
          animOffsetY = -Math.abs(Math.sin(angle * 2)) * 6 + Math.cos(angle) * 3 * sign;
          animRotate = Math.sin(angle) * 0.16 * sign;
          break;
        }
        case 'couple_twirl': {
          const sign = groupIdx % 2 === 0 ? 1 : -1;
          const spinCycle = t % 1500;
          if (spinCycle > 750) {
            overrideRow = Math.floor(t / 120) % 4;
            animScaleX = 0.88 + Math.abs(Math.sin(t * 0.024)) * 0.22;
          }
          animOffsetX = Math.cos(t * 0.007) * 9 * sign;
          animOffsetY = -Math.abs(Math.sin(t * 0.011)) * 11;
          animRotate = Math.sin(t * 0.0085) * 0.26 * sign;
          break;
        }
        case 'group_conga': {
          // Classic step-step-step-KICK staggered across the line!
          const shifted = t + groupIdx * 170;
          const step = Math.floor(shifted / 320) % 4;
          const sub = (shifted % 320) / 320;
          const hop = Math.sin(sub * Math.PI);
          if (step === 3) {
            const kickDir = groupIdx % 2 === 0 ? 1 : -1;
            animOffsetX = kickDir * hop * 11;
            animOffsetY = -hop * 12;
            animRotate = kickDir * hop * 0.28;
          } else {
            animOffsetX = (step % 2 === 0 ? -1 : 1) * hop * 4;
            animOffsetY = -hop * 5;
            animRotate = (step % 2 === 0 ? -1 : 1) * hop * 0.08;
          }
          break;
        }
        case 'group_circle': {
          const phaseOffset = (groupIdx / groupSize) * Math.PI * 2;
          const orbit = t * 0.006 + phaseOffset;
          animOffsetX = Math.cos(orbit) * 7;
          animOffsetY = Math.sin(orbit) * 3 - Math.abs(Math.sin(t * 0.014 + groupIdx * 0.8)) * 9;
          animRotate = Math.sin(t * 0.012 + groupIdx) * 0.16;
          if (Math.floor(t / 1200) % 2 === 1) {
            overrideRow = Math.floor(t / 160 + groupIdx) % 4;
          }
          break;
        }
        case 'group_wave': {
          const wavePeriod = 1400;
          const myCenter = (groupIdx / Math.max(1, groupSize)) * 0.65;
          const p = (t % wavePeriod) / wavePeriod;
          let delta = Math.abs(p - myCenter);
          if (delta > 0.5) delta = 1 - delta;
          if (delta < 0.2) {
            const peak = 1 - delta / 0.2;
            animOffsetY = -peak * 26;
            animScaleY = 1 + peak * 0.16;
            animScaleX = 1 - peak * 0.08;
            showWaveSpark = true;
          } else {
            animOffsetY = -Math.abs(Math.sin(t * 0.008)) * 3;
            animRotate = Math.sin(t * 0.008 + groupIdx) * 0.08;
          }
          break;
        }
        case 'slap': {
          // Crisp forward teasing lunge & swing toward the target
          const swingT = Math.min(1, t / 320);
          const lunge = Math.sin(swingT * Math.PI);
          const dirX =
            entity.facing === 'left' ? -1 : entity.facing === 'right' ? 1 : 0;
          const dirY =
            entity.facing === 'up' ? -1 : entity.facing === 'down' ? 1 : 0;
          animOffsetX = dirX * lunge * 11;
          animOffsetY = dirY * lunge * 6 - lunge * 4;
          animRotate = (dirX !== 0 ? dirX : 1) * lunge * 0.24;
          animScaleX = 1 + lunge * 0.1;
          animScaleY = 1 - lunge * 0.06;
          break;
        }
        default:
          break;
      }
    }

    // Playful slap recoil wobble for the slapped player
    let showSlapFlush = false;
    if (slapRecoil && slapRecoil.until > now) {
      const rem = (slapRecoil.until - now) / 900;
      const jolt = Math.pow(rem, 1.8) * Math.sin(elapsedMs * 0.055);
      animOffsetX += slapRecoil.dirX * rem * 7 + jolt * 3;
      animOffsetY += slapRecoil.dirY * rem * 3 - rem * 3;
      animRotate += slapRecoil.dirX * rem * 0.22 + jolt * 0.08;
      showSlapFlush = true;
    }

    // Wet-floor sliding lean & slip-and-fall tumble onto the floor
    if (entity.isSlipFall && !isProperlySeated) {
      const side = entity.facing === 'left' ? -1 : 1;
      animRotate = side * 1.38;
      animOffsetY += 6 + Math.abs(Math.sin(elapsedMs * 0.02)) * 1.8;
      animOffsetX += side * 6;
    } else if (entity.isSliding && !isProperlySeated) {
      const side = entity.facing === 'left' ? -1 : 1;
      animRotate += side * 0.16 + Math.sin(elapsedMs * 0.025) * 0.05;
      animOffsetY += -1.5;
    }

    const anchorX = seatAnchor ? seatAnchor.x : entity.position.x;
    const anchorY = seatAnchor ? seatAnchor.cushionY + 7 : entity.position.y;
    const baseX = Math.round(anchorX + stunShakeX + chillShiverX + throwLungeX);
    const baseY = Math.round(anchorY + throwLungeY);
    const px = Math.round(baseX + animOffsetX);
    const py = Math.round(baseY + animOffsetY);
    const isAway = entity.connectionStatus !== 'connected';

    ctx.save();
    if (isAway) {
      ctx.globalAlpha = 0.52;
    }

    if (seatAnchor) {
      // Compact contact shadow directly on the chair/sofa cushion beneath seated hips
      ctx.fillStyle = 'rgba(20, 10, 6, 0.34)';
      ctx.beginPath();
      ctx.ellipse(px, seatAnchor.cushionY + 2, 10.5, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Dynamic shadow shrinks and fades slightly while jumping or hopping high
      const liftRatio = Math.max(0, Math.min(1, -animOffsetY / 30));
      const shadowRx = Math.max(6.5, 13 * (1 - liftRatio * 0.45));
      const shadowRy = Math.max(3, 6 * (1 - liftRatio * 0.45));
      ctx.fillStyle = `rgba(24, 12, 6, ${(0.38 * (1 - liftRatio * 0.45)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, baseY + 2, shadowRx, shadowRy, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Disco floor spotlight ring under the disco dancer
    if (showDiscoGlow) {
      const hue = (elapsedMs * 0.25) % 360;
      ctx.save();
      ctx.strokeStyle = `hsla(${hue}, 95%, 68%, 0.85)`;
      ctx.fillStyle = `hsla(${(hue + 60) % 360}, 95%, 65%, 0.22)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(px, baseY + 2, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (entity.isLocal && !isAway) {
      ctx.strokeStyle = seatAnchor ? 'rgba(255, 224, 130, 0.48)' : 'rgba(255, 224, 130, 0.65)';
      ctx.lineWidth = seatAnchor ? 1.5 : 2;
      ctx.beginPath();
      if (seatAnchor) {
        ctx.ellipse(px, seatAnchor.cushionY + 2, 14, 6.5, 0, 0, Math.PI * 2);
      } else {
        ctx.ellipse(px, baseY + 2, 16, 8, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
    }

    const sheet = this.assets.getCharacterSheet(entity.color, entity.role);
    const row = overrideRow !== null ? overrideRow : FACING_TO_ROW[entity.facing];
    const col = seatAnchor ? 0 : Math.max(0, Math.min(sheet.cols - 1, entity.frameIndex));

    const drawX = Math.round(px - SPRITE_WIDTH * 0.5);
    const drawY = Math.round(py - SPRITE_HEIGHT + 6);

    // Apply pivot-at-feet rotation & squash/stretch for lively cartoon dance physics
    ctx.save();
    if (animRotate !== 0 || animScaleX !== 1 || animScaleY !== 1) {
      ctx.translate(px, py);
      if (animRotate !== 0) ctx.rotate(animRotate);
      if (animScaleX !== 1 || animScaleY !== 1) ctx.scale(animScaleX, animScaleY);
      ctx.translate(-px, -py);
    }

    // Silly flapping chicken wings
    if (showWings) {
      ctx.save();
      ctx.fillStyle = '#ffe082';
      ctx.strokeStyle = '#754e16';
      ctx.lineWidth = 1.5;
      // Left wing
      ctx.save();
      ctx.translate(px - 10, drawY + 24);
      ctx.rotate(-0.45 + wingAngle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-11, -3);
      ctx.lineTo(-8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // Right wing
      ctx.save();
      ctx.translate(px + 10, drawY + 24);
      ctx.rotate(0.45 - wingAngle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(11, -3);
      ctx.lineTo(8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    if (seatAnchor) {
      // Draw upper body through the belt (36px), then crisp bent seated legs & boots on the cushion
      const upperBodyHeight = 36;
      ctx.drawImage(
        sheet.source,
        col * sheet.frameWidth,
        row * sheet.frameHeight,
        sheet.frameWidth,
        upperBodyHeight,
        drawX,
        drawY,
        SPRITE_WIDTH,
        upperBodyHeight,
      );
      this.drawSeatedLegs(ctx, px, drawY + 35, entity.facing, entity.role);

      // For south-facing dining chairs, place the low wooden backrest rail lightly in front
      // of the lower back/hips so the player feels nestled inside the chair with head & torso clear above.
      if (seatAnchor.showSouthBackrest && seatProp) {
        const rx = seatProp.rect.x;
        const ry = seatProp.rect.y + seatProp.rect.height - 15;
        const rw = seatProp.rect.width;
        if (seatProp.kind === 'tv_sofa_south') {
          ctx.fillStyle = '#243c38';
          ctx.fillRect(rx + 2, ry - 2, rw - 4, 15);
          ctx.fillStyle = '#395e58';
          ctx.fillRect(rx + 4, ry, rw - 8, 10);
          ctx.fillStyle = '#528078';
          ctx.fillRect(rx + 8, ry + 1, rw - 16, 3);
        } else {
          ctx.fillStyle = '#3b2216';
          ctx.fillRect(rx + 2, ry + 1, rw - 4, 11);
          ctx.fillStyle = '#6c422a';
          ctx.fillRect(rx + 2, ry + 2, rw - 4, 9);
          ctx.fillStyle = '#8b5739';
          ctx.fillRect(rx + 5, ry + 3, rw - 10, 3);
        }
      }
    } else {
      ctx.drawImage(
        sheet.source,
        col * sheet.frameWidth,
        row * sheet.frameHeight,
        sheet.frameWidth,
        sheet.frameHeight,
        drawX,
        drawY,
        SPRITE_WIDTH,
        SPRITE_HEIGHT,
      );
    }

    if (isHitFlashing || entity.isStunned) {
      ctx.fillStyle = 'rgba(255, 250, 235, 0.55)';
      ctx.fillRect(drawX + 4, drawY + 6, SPRITE_WIDTH - 8, SPRITE_HEIGHT - 12);
    }

    // Subtle frosty blue chill tint & rising breath vapor puff when fridge chills the room
    if (chillIntensity > 0.05 && !isAway) {
      ctx.fillStyle = `rgba(170, 225, 255, ${(0.24 * chillIntensity).toFixed(3)})`;
      ctx.fillRect(drawX + 5, drawY + 8, SPRITE_WIDTH - 10, SPRITE_HEIGHT - 14);
      const puffPhase = ((elapsedMs * 0.0011 + entity.position.x * 0.01) % 1);
      if (puffPhase < 0.72) {
        const pAlpha = (1 - puffPhase / 0.72) * 0.65 * chillIntensity;
        const puffDir = entity.facing === 'left' ? -1 : entity.facing === 'right' ? 1 : 0.4;
        const bx = px + puffDir * (5 + puffPhase * 9);
        const by = drawY + 18 - puffPhase * 7;
        ctx.fillStyle = `rgba(235, 250, 255, ${pAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, 2.2 + puffPhase * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cozy warm amber sheen & soft rising warmth motes when warming up near the lit fireplace
    if (fireplaceWarmth > 0.12 && !isAway) {
      ctx.fillStyle = `rgba(255, 190, 95, ${(0.14 * fireplaceWarmth).toFixed(3)})`;
      ctx.fillRect(drawX + 5, drawY + 10, SPRITE_WIDTH - 10, SPRITE_HEIGHT - 18);
      for (let i = 0; i < 2; i++) {
        const wPhase = ((elapsedMs * 0.0014 + i * 0.5 + entity.position.x * 0.017) % 1);
        const wx = px + Math.sin(elapsedMs * 0.004 + i * 2.3) * 8 + (i === 0 ? -5 : 5);
        const wy = drawY + 26 - wPhase * 24;
        ctx.fillStyle = `rgba(255, 214, 128, ${((1 - wPhase) * 0.75 * fireplaceWarmth).toFixed(3)})`;
        ctx.fillRect(Math.round(wx), Math.round(wy), 2, 2);
      }
    }

    // Rosy cheek blush after a teasing slap
    if (showSlapFlush) {
      ctx.fillStyle = 'rgba(255, 92, 118, 0.72)';
      ctx.fillRect(px + 2, drawY + 20, 5, 3);
      ctx.fillStyle = 'rgba(255, 195, 205, 0.7)';
      ctx.fillRect(px + 3, drawY + 20, 2, 1);
    }

    // Frosting splatter overlay when hit by a cake ball or face-smeared
    if (entity.isCakeSmeared || entity.isCakeHit) {
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(px - 6, drawY + 18, 12, 5);
      ctx.fillStyle = '#f28aa3';
      ctx.fillRect(px - 4, drawY + 19, 8, 3);
      if (entity.isCakeSmeared) {
        ctx.fillStyle = '#fff5e6';
        ctx.fillRect(px + 2, drawY + 23, 5, 4);
        ctx.fillRect(px - 7, drawY + 22, 4, 5);
      }
    }

    // Held item mini-badge beside sprite (Golden Key, Cake Slice, or Fresh Cake)
    if (entity.hasKey) {
      ctx.fillStyle = '#241813';
      ctx.fillRect(px + 11, drawY + 24, 10, 8);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(px + 12, drawY + 25, 4, 4);
      ctx.fillRect(px + 16, drawY + 26, 4, 2);
      ctx.fillRect(px + 18, drawY + 28, 2, 2);
    } else if (entity.hasSlice) {
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(px + 10, drawY + 26, 12, 6);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(px + 11, drawY + 23, 10, 6);
      ctx.fillStyle = '#e48d9e';
      ctx.fillRect(px + 11, drawY + 23, 10, 2);
    }

    if (entity.hasFreshCake) {
      // Whole freshly-taken frosted birthday cake carried in front with a glowing mini candle
      const cakeX = px - 9;
      const cakeY = drawY + 22;
      ctx.fillStyle = '#d7e0ea';
      ctx.fillRect(cakeX - 2, cakeY + 9, 22, 4);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(cakeX, cakeY + 3, 18, 7);
      ctx.fillStyle = '#ff99b8';
      ctx.fillRect(cakeX, cakeY + 1, 18, 4);
      ctx.fillStyle = '#fff5fa';
      ctx.fillRect(cakeX + 2, cakeY + 4, 3, 2);
      ctx.fillRect(cakeX + 8, cakeY + 4, 3, 2);
      ctx.fillRect(cakeX + 14, cakeY + 4, 2, 2);
      // Mini candle & gentle flickering flame
      ctx.fillStyle = '#fff2c2';
      ctx.fillRect(cakeX + 8, cakeY - 4, 2, 5);
      const flameLift = Math.sin(elapsedMs * 0.018) > 0 ? 0 : 1;
      ctx.fillStyle = '#ffb84d';
      ctx.fillRect(cakeX + 8, cakeY - 7 + flameLift, 2, 3);
      ctx.fillStyle = '#fff8cf';
      ctx.fillRect(cakeX + 8, cakeY - 6 + flameLift, 2, 1);
    }

    // Held drink bottle (HIDDEN while spilling or while resting on an adjacent table!)
    const bottlePlacedOnTable =
      entity.isSitting && getTableDrinkSpotForSeat(entity.seatId) !== null;
    if (entity.hasDrinkBottle && !entity.isSpilling && !bottlePlacedOnTable) {
      const bx = entity.facing === 'left' ? px - 16 : px + 10;
      const by = drawY + 21;
      ctx.fillStyle = '#241813';
      ctx.fillRect(bx - 1, by + 3, 8, 12);
      ctx.fillStyle = entity.drinkBottleColor || '#f2a65a';
      ctx.fillRect(bx, by + 4, 6, 10);
      // Bottle neck & cork
      ctx.fillRect(bx + 2, by, 2, 4);
      ctx.fillStyle = '#f5dfb8';
      ctx.fillRect(bx + 1, by - 1, 4, 2);
      // White label + specular glint
      ctx.fillStyle = '#fff6e0';
      ctx.fillRect(bx + 1, by + 8, 4, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(bx + 1, by + 5, 1, 6);
    }

    // While spilling: NO bottle visible, only animated liquid pour & splash droplets!
    if (entity.isSpilling) {
      const dirX = entity.facing === 'left' ? -1 : entity.facing === 'right' ? 1 : 0;
      const dirY = entity.facing === 'up' ? -1 : 1;
      const spillColor = entity.statusEffects.find((e) => e.effectType === 'spilling_drink')?.metadata?.color;
      const col = typeof spillColor === 'string' ? spillColor : '#8ae2ff';
      for (let i = 0; i < 6; i++) {
        const phase = ((elapsedMs * 0.008 + i * 0.21) % 1);
        const lx = px + dirX * (8 + phase * 18) + Math.sin(i * 2.1 + elapsedMs * 0.015) * 6;
        const ly = drawY + 28 + dirY * (phase * 14) + phase * phase * 12;
        ctx.fillStyle = i % 2 === 0 ? col : '#d8f6ff';
        ctx.globalAlpha = Math.max(0.2, 1 - phase * 0.8);
        ctx.fillRect(Math.round(lx), Math.round(ly), 3, 3);
      }
      ctx.globalAlpha = isAway ? 0.52 : 1;
    }

    // Held snack sprite (samosa, burger, nachos, fries, cupcake)
    if (entity.hasSnack && !entity.isEatingSnack) {
      const sx = entity.facing === 'left' ? px - 16 : px + 8;
      const sy = drawY + 23;
      const sc = entity.snackColor || '#f2b84b';
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(sx - 1, sy + 5, 10, 3);
      ctx.fillStyle = '#241813';
      ctx.fillRect(sx, sy + 1, 8, 5);
      ctx.fillStyle = sc;
      if (entity.snackKind === 'samosa') {
        ctx.fillRect(sx + 1, sy + 3, 6, 3);
        ctx.fillRect(sx + 2, sy + 1, 4, 2);
        ctx.fillRect(sx + 3, sy, 2, 1);
      } else if (entity.snackKind === 'cupcake') {
        ctx.fillStyle = '#b57b4a';
        ctx.fillRect(sx + 1, sy + 3, 6, 3);
        ctx.fillStyle = sc;
        ctx.fillRect(sx + 1, sy + 1, 6, 3);
        ctx.fillStyle = '#ff4d6d';
        ctx.fillRect(sx + 3, sy - 1, 2, 2);
      } else if (entity.snackKind === 'burger') {
        ctx.fillStyle = '#d99141';
        ctx.fillRect(sx + 1, sy + 4, 6, 2);
        ctx.fillStyle = '#5c3317';
        ctx.fillRect(sx + 1, sy + 2, 6, 2);
        ctx.fillStyle = '#5cb85c';
        ctx.fillRect(sx + 1, sy + 2, 6, 1);
        ctx.fillStyle = '#e6aa5c';
        ctx.fillRect(sx + 1, sy, 6, 2);
      } else {
        ctx.fillRect(sx + 1, sy + 1, 6, 5);
        ctx.fillStyle = '#ffe694';
        ctx.fillRect(sx + 2, sy, 4, 2);
      }
    }

    // Chewing / eating crumbs & cozy delight animation
    if (entity.isEatingSnack || entity.isEatingDinner) {
      const chewBob = Math.sin(elapsedMs * 0.025) * 1.5;
      for (let i = 0; i < 4; i++) {
        const p = (elapsedMs * 0.004 + i * 0.25) % 1;
        const cx = px + (i % 2 === 0 ? -1 : 1) * (4 + p * 10);
        const cy = drawY + 18 + chewBob - p * 4 + p * p * 12;
        ctx.fillStyle = i % 2 === 0 ? (entity.snackColor || '#f2c14e') : '#fff0c2';
        ctx.globalAlpha = Math.max(0.2, 1 - p);
        ctx.fillRect(Math.round(cx), Math.round(cy), 2, 2);
      }
      ctx.globalAlpha = isAway ? 0.52 : 1;
      const heartLift = Math.round(Math.sin(elapsedMs * 0.01) * 2.5);
      ctx.fillStyle = '#ff8fab';
      ctx.fillRect(px - 2, drawY - 2 + heartLift, 2, 2);
      ctx.fillRect(px + 2, drawY - 2 + heartLift, 2, 2);
      ctx.fillRect(px - 1, drawY + heartLift, 4, 2);
      ctx.fillRect(px, drawY + 2 + heartLift, 2, 1);
    }

    // Smoking prop + wispy rising pixel smoke puffs
    if (entity.isSmoking) {
      const dirX = entity.facing === 'left' ? -1 : 1;
      const sx = px + dirX * 5;
      const sy = drawY + 20;
      ctx.fillStyle = '#f5f0e8';
      ctx.fillRect(sx, sy, dirX * 7, 2);
      const emberPulse = Math.sin(elapsedMs * 0.016) > 0 ? '#ff6b35' : '#ffcf5c';
      ctx.fillStyle = emberPulse;
      ctx.fillRect(sx + dirX * 7, sy, 2, 2);

      for (let i = 0; i < 4; i++) {
        const p = (elapsedMs * 0.001 + i * 0.25) % 1;
        const puffX = sx + dirX * 8 + Math.sin(p * 6 + i * 1.4) * (4 + p * 6);
        const puffY = sy - 3 - p * 26;
        const size = 2 + Math.floor(p * 4);
        ctx.fillStyle = `rgba(225, 228, 235, ${((1 - p) * 0.65).toFixed(3)})`;
        ctx.fillRect(Math.round(puffX), Math.round(puffY), size, size);
      }
    }

    // Subtle foot water spray while sliding across a wet puddle
    if (entity.isSliding && !entity.isSlipFall && !isProperlySeated) {
      for (let i = 0; i < 3; i++) {
        const wp = (elapsedMs * 0.006 + i * 0.33) % 1;
        ctx.fillStyle = `rgba(180, 238, 255, ${(1 - wp) * 0.78})`;
        ctx.fillRect(
          Math.round(px - 8 + i * 7 + Math.sin(elapsedMs * 0.02 + i) * 3),
          Math.round(baseY + 2 - wp * 7),
          2,
          2,
        );
      }
    }

    ctx.restore();

    if (entity.isCakeFed) {
      const floatY = Math.round(Math.sin(elapsedMs * 0.008) * 3);
      ctx.fillStyle = '#ff6b81';
      ctx.fillRect(px - 14, drawY + 6 + floatY, 4, 4);
    }

    if (entity.role === 'birthday_boy' && !isAway) {
      const shimmer = Math.sin(elapsedMs * 0.0055);
      if (shimmer > 0.35) {
        ctx.fillStyle = 'rgba(255, 244, 178, 0.9)';
        ctx.fillRect(px + 9, drawY + 2, 3, 3);
        ctx.fillRect(px - 12, drawY + 4, 2, 2);
      }
    }

    ctx.restore();

    const drawOverlay = (targetCtx: CanvasRenderingContext2D) => {
      // Rhythmic clap burst rays
      if (showClapPulse > 0.05) {
        targetCtx.save();
        targetCtx.strokeStyle = `rgba(255, 232, 138, ${showClapPulse})`;
        targetCtx.lineWidth = 2;
        const rInner = 11 + (1 - showClapPulse) * 4;
        const rOuter = 17 + (1 - showClapPulse) * 7;
        for (const a of [-0.45, 0, 0.45, Math.PI - 0.45, Math.PI, Math.PI + 0.45]) {
          targetCtx.beginPath();
          targetCtx.moveTo(px + Math.cos(a) * rInner, drawY + 24 + Math.sin(a) * rInner);
          targetCtx.lineTo(px + Math.cos(a) * rOuter, drawY + 24 + Math.sin(a) * rOuter);
          targetCtx.stroke();
        }
        targetCtx.restore();
      }

      // Party Wave peak starburst
      if (showWaveSpark) {
        targetCtx.save();
        targetCtx.font = '12px system-ui, sans-serif';
        targetCtx.textAlign = 'center';
        targetCtx.fillText('✨', px + 14, drawY + 4);
        targetCtx.fillText('✨', px - 14, drawY + 4);
        targetCtx.restore();
      }

      if (showSlapFlush) {
        targetCtx.save();
        targetCtx.font = '10px system-ui, sans-serif';
        targetCtx.textAlign = 'center';
        const orbit = elapsedMs * 0.008;
        targetCtx.fillText('💫', px + Math.cos(orbit) * 14, drawY + 2 + Math.sin(orbit) * 4);
        targetCtx.fillText('✨', px - Math.cos(orbit) * 13, drawY - 1 - Math.sin(orbit) * 4);
        targetCtx.restore();
      }

      this.drawNameTag(targetCtx, px, drawY - 4, entity, isAway);

      if (bubble && bubble.expiresAt > now) {
        const meta = EMOTE_META[bubble.emote];
        const isTimed = meta.category !== 'quick' && meta.category !== 'tease';
        const popKey = `${entity.id}:${bubble.startedAt}`;
        const lastPopAt = this.emojiPopTimers.get(popKey);
        const intervalMs = isTimed ? 520 : 230;
        if (lastPopAt === undefined) {
          // Instant initial burst of small emojis popping out from the character
          this.spawnEmojiPop(px, drawY + 12, meta.symbol, isTimed ? 2 : 3);
          this.emojiPopTimers.set(popKey, now);
          if (this.emojiPopTimers.size > 40) {
            const firstKey = this.emojiPopTimers.keys().next().value;
            if (firstKey !== undefined) this.emojiPopTimers.delete(firstKey);
          }
        } else if (now - lastPopAt >= intervalMs) {
          const burstCount = !isTimed && Math.random() > 0.55 ? 2 : 1;
          this.spawnEmojiPop(px, drawY + 12, meta.symbol, burstCount);
          this.emojiPopTimers.set(popKey, now);
        }

        // Quick emojis use purely the popping floating emojis (no static box above head).
        // Timed dances/actions keep a compact countdown badge so players can see remaining time.
        if (isTimed) {
          const remainingSec = Math.max(1, Math.ceil((bubble.expiresAt - now) / 1000));
          const floatY = drawY - 34 + Math.round(Math.sin(elapsedMs * 0.008) * 1.5);
          const boxW = 42;
          targetCtx.save();
          targetCtx.fillStyle =
            meta.category === 'couple'
              ? 'rgba(66, 22, 46, 0.88)'
              : meta.category === 'group'
                ? 'rgba(18, 42, 58, 0.88)'
                : 'rgba(38, 24, 18, 0.85)';
          targetCtx.fillRect(px - boxW * 0.5, floatY - 10, boxW, 18);
          targetCtx.strokeStyle =
            meta.category === 'couple'
              ? 'rgba(255, 148, 194, 0.85)'
              : meta.category === 'group'
                ? 'rgba(116, 218, 255, 0.85)'
                : 'rgba(242, 193, 78, 0.78)';
          targetCtx.lineWidth = 1;
          targetCtx.strokeRect(px - boxW * 0.5 + 0.5, floatY - 9.5, boxW - 1, 17);
          targetCtx.textAlign = 'center';
          targetCtx.textBaseline = 'middle';
          targetCtx.font = '11px system-ui, sans-serif';
          targetCtx.fillText(meta.symbol, px - 9, floatY - 1);
          targetCtx.font = '700 9.5px "DM Sans", system-ui, sans-serif';
          targetCtx.fillStyle = '#fff5db';
          targetCtx.fillText(`${remainingSec}s`, px + 9, floatY - 0.5);
          targetCtx.restore();
        }
      }
    };

    if (postLightmapOverlays) {
      postLightmapOverlays.push(drawOverlay);
    } else {
      drawOverlay(ctx);
    }
  }

  private drawNameTag(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    bottomY: number,
    entity: RenderableEntity,
    isAway: boolean,
  ): void {
    const label = isAway ? `${entity.name} (away)` : entity.name;
    ctx.save();
    ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textWidth = ctx.measureText(label).width;
    const isBirthdayBoy = entity.role === 'birthday_boy';
    const crownSpace = isBirthdayBoy ? 12 : 0;
    const tagW = Math.ceil(textWidth + 12 + crownSpace);
    const tagH = 18;
    const tagX = Math.round(centerX - tagW * 0.5);
    const tagY = Math.round(bottomY - tagH);

    ctx.fillStyle = isBirthdayBoy ? 'rgba(64, 34, 14, 0.90)' : 'rgba(27, 18, 14, 0.84)';
    ctx.fillRect(tagX, tagY, tagW, tagH);
    ctx.strokeStyle = isBirthdayBoy
      ? 'rgba(244, 197, 66, 0.88)'
      : entity.isLocal
        ? 'rgba(255, 236, 185, 0.72)'
        : 'rgba(255, 240, 220, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, tagH - 1);

    if (isBirthdayBoy) {
      const ix = tagX + 5;
      const iy = tagY + 5;
      ctx.fillStyle = '#f4c542';
      ctx.fillRect(ix, iy + 3, 8, 4);
      ctx.fillRect(ix, iy + 1, 2, 2);
      ctx.fillRect(ix + 3, iy, 2, 3);
      ctx.fillRect(ix + 6, iy + 1, 2, 2);
    }

    ctx.fillStyle = isAway ? '#cbbab0' : isBirthdayBoy ? '#ffe49e' : '#faf2e8';
    ctx.fillText(label, centerX + crownSpace * 0.5, tagY + tagH * 0.5 + 0.5);

    // Overhead Spin-the-Bottle & Toilet tag badges (stack cleanly if both active!)
    let nextBadgeBottomY = tagY - 4;
    const nowMs = Date.now();
    const bottleEffect = entity.statusEffects.find((e) => e.effectType === EFFECT_BOTTLE_TAGGED);
    if (bottleEffect) {
      const tagLabel =
        typeof bottleEffect.metadata?.label === 'string'
          ? bottleEffect.metadata.label
          : BOTTLE_TAG_LABEL;
      const bounce = Math.sin(nowMs * 0.008) * 2.2;
      ctx.font = '800 10px "Silkscreen", "DM Sans", monospace';
      const badgeText = `🎯 ${tagLabel}`;
      const bW = Math.ceil(ctx.measureText(badgeText).width + 12);
      const bH = 17;
      const bX = Math.round(centerX - bW * 0.5);
      const bY = Math.round(nextBadgeBottomY - bH + bounce);

      ctx.fillStyle = 'rgba(130, 24, 36, 0.96)';
      ctx.fillRect(bX, bY, bW, bH);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bX + 0.5, bY + 0.5, bW - 1, bH - 1);

      ctx.fillStyle = '#fff1b8';
      ctx.fillText(badgeText, centerX, bY + bH * 0.5 + 0.5);
      nextBadgeBottomY = bY - 4;
    }

    const toiletEffect = entity.statusEffects.find((e) => e.effectType === EFFECT_TOILET_TAGGED);
    if (toiletEffect) {
      const tagLabel =
        typeof toiletEffect.metadata?.label === 'string'
          ? toiletEffect.metadata.label
          : TOILET_TAG_LABEL;
      const durationMs = toiletEffect.durationMs ?? 50_000;
      const expiresAt = toiletEffect.startedAt + durationMs;
      const maxSecs = Math.ceil(durationMs / 1000);
      const secsLeft = Math.max(0, Math.min(maxSecs, Math.ceil((expiresAt - nowMs) / 1000)));
      const wobble = Math.sin(nowMs * 0.007 + 1.1) * 1.8;
      ctx.font = '800 10px "Silkscreen", "DM Sans", monospace';
      const badgeText = secsLeft > 0 ? `🚽 ${tagLabel} ${secsLeft}s` : `🚽 ${tagLabel}`;
      const bW = Math.ceil(ctx.measureText(badgeText).width + 12);
      const bH = 17;
      const bX = Math.round(centerX - bW * 0.5);
      const bY = Math.round(nextBadgeBottomY - bH + wobble);

      ctx.fillStyle = 'rgba(92, 54, 24, 0.96)';
      ctx.fillRect(bX, bY, bW, bH);
      ctx.strokeStyle = '#f5c06b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bX + 0.5, bY + 0.5, bW - 1, bH - 1);

      ctx.fillStyle = '#fff3cf';
      ctx.fillText(badgeText, centerX, bY + bH * 0.5 + 0.5);
    }

    ctx.restore();
  }

  private drawSpinningBottle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    elapsedMs: number,
    bottle: BottleState | null,
  ): void {
    const now = Date.now();
    let angle = bottle?.angleRad ?? -Math.PI / 2;
    let isSpinning = false;
    if (bottle?.isSpinning && bottle.spinStartedAt !== null) {
      const t = clamp((now - bottle.spinStartedAt) / Math.max(1, bottle.spinDurationMs), 0, 1);
      // Smooth ease-out cubic so the spin starts briskly and slows dramatically before stopping
      const eased = 1 - Math.pow(1 - t, 3);
      angle = bottle.startAngleRad + (bottle.targetAngleRad - bottle.startAngleRad) * eased;
      isSpinning = t < 1;
    }

    const hasReveal = Boolean(
      bottle && !isSpinning && bottle.taggedPlayerId && bottle.taggedUntil && bottle.taggedUntil > now,
    );

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle spinning shimmer ring while rotating
    if (isSpinning) {
      const pulse = 0.35 + 0.3 * Math.sin(elapsedMs * 0.025);
      ctx.strokeStyle = `rgba(255, 214, 102, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();
    } else if (hasReveal) {
      // Glowing gold pointer triangle toward the tagged player
      const bob = Math.sin(elapsedMs * 0.01) * 2;
      ctx.save();
      ctx.rotate(angle);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(28 + bob, 0);
      ctx.lineTo(20 + bob, -5);
      ctx.lineTo(20 + bob, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Contact shadow rotating gently beneath the bottle
    ctx.save();
    ctx.translate(1.5, 2.5);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(20, 10, 8, 0.35)';
    ctx.fillRect(-13, -4, 24, 9);
    ctx.restore();

    // Emerald glass bottle lying flat on the table (neck points along +X axis)
    ctx.save();
    ctx.rotate(angle);

    // Dark pixel outline
    ctx.fillStyle = '#102418';
    ctx.fillRect(-14, -6, 17, 12);
    ctx.fillRect(3, -4, 6, 8);
    ctx.fillRect(9, -3, 9, 6);

    // Bottle body glass
    ctx.fillStyle = '#1e6b43';
    ctx.fillRect(-13, -5, 16, 10);
    ctx.fillStyle = '#2d945c';
    ctx.fillRect(-12, -4, 14, 5);
    // Tapered shoulder & neck
    ctx.fillStyle = '#1e6b43';
    ctx.fillRect(3, -3, 6, 6);
    ctx.fillStyle = '#2d945c';
    ctx.fillRect(3, -2, 6, 3);
    ctx.fillStyle = '#26804f';
    ctx.fillRect(9, -2, 7, 4);
    // Golden lip & cork stopper at pointer tip
    ctx.fillStyle = '#d6a456';
    ctx.fillRect(15, -2.5, 2.5, 5);
    ctx.fillStyle = '#f5d273';
    ctx.fillRect(16, -2, 1.5, 4);

    // Cream & gold bottle label band
    ctx.fillStyle = '#f5ebd6';
    ctx.fillRect(-8, -4.5, 8, 9);
    ctx.fillStyle = '#c94b42';
    ctx.fillRect(-6, -2, 4, 4);
    // Glossy specular glass reflection
    ctx.fillStyle = 'rgba(220, 255, 232, 0.72)';
    ctx.fillRect(-12, -4, 3, 2);
    ctx.fillRect(4, -2, 4, 1.5);
    ctx.fillRect(10, -1.5, 4, 1);

    ctx.restore();
    ctx.restore();
  }

  private drawMiniBarGlow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
  ): void {
    const pulse = 0.75 + Math.sin(elapsedMs * 0.004) * 0.25;
    ctx.save();
    // Soft glowing pink/gold wash around the "BAR" neon sign
    ctx.fillStyle = `rgba(255, 118, 186, ${(0.16 * pulse).toFixed(3)})`;
    ctx.fillRect(x + 30, y + 1, 58, 18);
    // Warm amber shelf backlighting twinkle
    ctx.fillStyle = `rgba(255, 206, 116, ${(0.1 + Math.sin(elapsedMs * 0.003) * 0.04).toFixed(3)})`;
    ctx.fillRect(x + 8, y + 17, width - 16, 22);
    // Under-counter cool teal LED strip glow
    ctx.fillStyle = `rgba(94, 234, 212, ${(0.22 * pulse).toFixed(3)})`;
    ctx.fillRect(x + 2, y + 73, width - 4, 6);
    ctx.restore();
  }

  private drawToiletFlushAnim(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
    toiletFlushUntil: number,
  ): void {
    const remainingMs = toiletFlushUntil - Date.now();
    if (remainingMs <= 0) return;

    const progress = clamp(1 - remainingMs / 2600, 0, 1);
    const fade = remainingMs < 500 ? Math.max(0, remainingMs / 500) : 1;
    const cx = x + 43;
    const cy = y + 39;

    ctx.save();
    ctx.globalAlpha = fade;

    // Pressed flush handle flash
    ctx.fillStyle = '#d9f6ff';
    ctx.fillRect(x + 23, y + 26, 6, 3);

    // Swirling foam & water rings inside the bowl
    ctx.strokeStyle = 'rgba(232, 251, 255, 0.92)';
    ctx.lineWidth = 2;
    const spin = elapsedMs * 0.022;
    for (let i = 0; i < 3; i++) {
      const start = spin + i * ((Math.PI * 2) / 3);
      const radius = Math.max(2, 9.5 - ((progress * 5 + i * 2) % 6));
      ctx.beginPath();
      ctx.arc(cx, cy, radius, start, start + Math.PI * 0.72);
      ctx.stroke();
    }

    // Little rising splash bubbles
    for (let i = 0; i < 4; i++) {
      const phase = ((elapsedMs * 0.008 + i * 0.37) % 1);
      const bx = cx + Math.cos(spin + i * 1.9) * (6 + phase * 6);
      const by = cy - phase * 18;
      const br = Math.max(1.2, 3 - phase * 1.5);
      ctx.fillStyle = 'rgba(186, 240, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawTableDrinkBottle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
  ): void {
    const bx = Math.round(x - 3);
    const by = Math.round(y - 12);
    ctx.save();
    // Little coaster & contact shadow on table surface
    ctx.fillStyle = 'rgba(28, 16, 10, 0.34)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 5.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9c2a3';
    ctx.beginPath();
    ctx.ellipse(x, y, 4.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Upright bottle body with dark outline
    ctx.fillStyle = '#241813';
    ctx.fillRect(bx - 1, by + 3, 8, 11);
    ctx.fillStyle = color;
    ctx.fillRect(bx, by + 4, 6, 9);
    // Bottle neck & cork
    ctx.fillRect(bx + 2, by, 2, 4);
    ctx.fillStyle = '#f5dfb8';
    ctx.fillRect(bx + 1, by - 1, 4, 2);
    // White label & crisp glass glint
    ctx.fillStyle = '#fff6e0';
    ctx.fillRect(bx + 1, by + 7, 4, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillRect(bx + 1, by + 5, 1, 5);
    ctx.restore();
  }

  private drawTableDinnerOrder(
    ctx: CanvasRenderingContext2D,
    order: DinnerOrderState,
    spot: { plate: Vec2; drink: Vec2; sortY: number },
    elapsedMs: number,
  ): void {
    ctx.save();
    const px = Math.round(spot.plate.x);
    const py = Math.round(spot.plate.y);

    // Placemat & contact shadow
    ctx.fillStyle = 'rgba(20, 10, 6, 0.28)';
    ctx.fillRect(px - 10, py - 5, 20, 12);
    ctx.fillStyle = '#7a2c38';
    ctx.fillRect(px - 9, py - 5, 18, 10);
    ctx.fillStyle = '#d9ad52';
    ctx.fillRect(px - 9, py - 5, 18, 1);
    ctx.fillRect(px - 9, py + 4, 18, 1);

    // Ceramic dinner plate
    ctx.fillStyle = '#f8f3eb';
    ctx.beginPath();
    ctx.ellipse(px, py, 7.5, 4.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c8bfb0';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (order.status === 'finished') {
      // Clean/empty plate with tiny fork & knife
      ctx.fillStyle = '#e6ddd0';
      ctx.beginPath();
      ctx.ellipse(px, py, 4.8, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Hearty plated dinner: golden rice/pasta, grilled main, green herbs
      ctx.fillStyle = '#e8c474';
      ctx.beginPath();
      ctx.ellipse(px - 2, py, 3.6, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a8532a';
      ctx.beginPath();
      ctx.ellipse(px + 2.5, py - 0.5, 3, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5bb35f';
      ctx.fillRect(px - 1, py - 2, 3, 2);
      ctx.fillStyle = '#ffd670';
      ctx.fillRect(px + 1, py - 1, 2, 1);

      // Gentle rising hot steam wisps
      for (let i = 0; i < 2; i++) {
        const sp = (elapsedMs * 0.0014 + i * 0.5 + px * 0.01) % 1;
        const sx = px - 2 + i * 4 + Math.sin(sp * 6) * 1.5;
        const sy = py - 5 - sp * 9;
        ctx.fillStyle = `rgba(255, 250, 240, ${((1 - sp) * 0.65).toFixed(3)})`;
        ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
      }
    }

    // Mini silver fork & knife beside plate
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(px - 11, py - 3, 1, 6);
    ctx.fillRect(px + 10, py - 3, 1, 6);

    ctx.restore();

    // If the guest bought/held a bar drink, place it right next to their dinner plate!
    if (order.hasDrink) {
      this.drawTableDrinkBottle(
        ctx,
        spot.drink.x,
        spot.drink.y,
        order.drinkColor || '#f2a65a',
      );
    }
  }

  private drawStaffNpc(
    ctx: CanvasRenderingContext2D,
    npc: StaffNpcState,
    elapsedMs: number,
    now: number,
    djPlaying: boolean,
    postLightmapOverlays?: Array<(targetCtx: CanvasRenderingContext2D) => void>,
    kissTargetPos: Vec2 | null = null,
    partnerColor: string | null = null,
  ): void {
    const px = Math.round(npc.position.x);
    const py = Math.round(npc.position.y);
    const isWalking = npc.animationState === 'walk';
    const isDj = npc.role === 'dj';
    const isDancer = npc.role === 'dancer';
    const isGirlfriend = npc.role === 'girlfriend';
    const isGlam = isDancer || isGirlfriend;
    const isClapping = Boolean(isGirlfriend && npc.clappingUntil && npc.clappingUntil > now);
    const isNearBb = Boolean(
      isGirlfriend &&
        kissTargetPos &&
        Math.hypot(px - kissTargetPos.x, py - kissTargetPos.y) <= 135,
    );
    const isBlowingKiss = Boolean(
      isGlam && npc.kissingPlayerId && (!npc.kissingUntil || npc.kissingUntil > now),
    );
    const isCoupleDancing = Boolean(isBlowingKiss && npc.coupleDancing && kissTargetPos);
    const phaseSeed = npc.id.charCodeAt(npc.id.length - 1) * 1.7;
    const danceSpeed = isCoupleDancing
      ? 0.0042
      : isBlowingKiss
        ? 0.017
        : isGirlfriend
          ? 0.0085
          : djPlaying
            ? 0.0155
            : 0.011;
    const danceWave = isDancer
      ? Math.sin(elapsedMs * danceSpeed + phaseSeed)
      : isGirlfriend && (isCoupleDancing || isClapping)
        ? Math.sin(elapsedMs * danceSpeed + phaseSeed)
        : isGirlfriend
          ? Math.sin(elapsedMs * 0.005 + phaseSeed) * 0.45
          : 0;
    const slowDip = isCoupleDancing ? Math.max(0, Math.sin(elapsedMs * 0.0021 + phaseSeed)) : 0;
    const danceBounce = isDancer
      ? isCoupleDancing
        ? slowDip * 0.45
        : Math.abs(Math.sin(elapsedMs * danceSpeed + phaseSeed))
      : isGirlfriend
        ? isCoupleDancing
          ? slowDip * 0.45
          : isClapping
            ? Math.abs(Math.sin(elapsedMs * 0.016)) * 0.65
            : Math.abs(Math.sin(elapsedMs * 0.005 + phaseSeed)) * 0.25
        : 0;
    const step = isWalking ? Math.sin(elapsedMs * 0.016 + px * 0.04) : 0;
    const swayX = isDancer
      ? Math.round(danceWave * (isCoupleDancing ? 3.2 : isWalking ? 2.5 : 5.5))
      : isGirlfriend
        ? Math.round(danceWave * (isCoupleDancing ? 3.2 : isWalking ? 1.2 : 1.8))
        : 0;
    const bounce = isDj && djPlaying
      ? Math.abs(Math.sin(elapsedMs * 0.011)) * -3
      : isDancer
        ? isCoupleDancing
          ? -slowDip * 2.2
          : danceBounce * (isWalking ? -3.2 : -4.8)
        : isGirlfriend
          ? isCoupleDancing
            ? -slowDip * 2.2
            : isClapping
              ? -danceBounce * 4.2
              : isWalking
                ? Math.abs(step) * -2.2
                : Math.sin(elapsedMs * 0.0042 + phaseSeed) * 0.9
          : isWalking
            ? Math.abs(step) * -2.2
            : Math.sin(elapsedMs * 0.004 + (npc.id.length * 1.3)) * 0.7;
    const drawX = px + swayX;
    const bodyY = Math.round(py + bounce);
    const leanDir = isCoupleDancing && kissTargetPos ? (kissTargetPos.x >= px ? 1 : -1) : 0;

    ctx.save();

    // Soft ground shadow (plus warm rose-gold romantic spotlight beneath slow-dancing couple!)
    if (!isDj) {
      if (isCoupleDancing && kissTargetPos) {
        const midX = (drawX + kissTargetPos.x + swayX) * 0.5;
        const midY = (py + kissTargetPos.y) * 0.5 + 2;
        const glowGrad = ctx.createRadialGradient(midX, midY, 4, midX, midY, 36);
        glowGrad.addColorStop(0, 'rgba(255, 195, 145, 0.48)');
        glowGrad.addColorStop(0.55, 'rgba(255, 92, 158, 0.28)');
        glowGrad.addColorStop(1, 'rgba(255, 92, 158, 0)');
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.ellipse(midX, midY, 36, 17, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (isGlam) {
        const ringColor = isGirlfriend
          ? 'rgba(255, 72, 130, '
          : isBlowingKiss
            ? 'rgba(255, 70, 145, '
            : npc.id === 'npc_dancer_1'
              ? 'rgba(255, 77, 125, '
              : npc.id === 'npc_dancer_2'
                ? 'rgba(232, 93, 255, '
                : npc.id === 'npc_dancer_3'
                  ? 'rgba(69, 227, 216, '
                  : 'rgba(82, 230, 152, ';
        const ringAlpha = isGirlfriend
          ? 0.34 + danceBounce * 0.24
          : isBlowingKiss
            ? 0.38 + danceBounce * 0.28
            : 0.24 + danceBounce * 0.26;
        ctx.fillStyle = `${ringColor}${ringAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          drawX,
          py + 2,
          (isGirlfriend || isBlowingKiss ? 21 : 17) + danceBounce * 3.5,
          (isGirlfriend || isBlowingKiss ? 9 : 7) + danceBounce * 1.5,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(18, 10, 6, 0.34)';
      ctx.beginPath();
      ctx.ellipse(drawX, py + 2, 11, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distinct styling palette per NPC
    const dancerStyle = isGirlfriend
      ? { skin: '#f2c5a2', hair: '#1d1114', outfit: '#a81139', trim: '#ffd68a', sparkle: '#ff8fb8' } // Maya · GF: Glamorous Crimson & Rose-Gold
      : npc.id === 'npc_dancer_1'
        ? { skin: '#f0c4a0', hair: '#3b1e16', outfit: '#c92a54', trim: '#ffd166', sparkle: '#ffe082' } // Bella: Ruby & Gold
        : npc.id === 'npc_dancer_2'
          ? { skin: '#e2ae86', hair: '#181216', outfit: '#b8259f', trim: '#ff9de2', sparkle: '#ffb3f0' } // Kiara: Electric Magenta
          : npc.id === 'npc_dancer_3'
            ? { skin: '#f5cfb2', hair: '#c99446', outfit: '#157fa8', trim: '#7df9ff', sparkle: '#b8ffff' } // Elena: Sapphire & Cyan
            : { skin: '#d9a47d', hair: '#1c1518', outfit: '#1d8a5e', trim: '#ffe66d', sparkle: '#a8ffcb' }; // Rhea: Emerald & Gold

    const skin = isGlam
      ? dancerStyle.skin
      : isDj
        ? '#d6a47e'
        : npc.role === 'drinks_waitress'
          ? '#f0c7a4'
          : npc.role === 'snacks_waitress'
            ? '#dfb08a'
            : '#e6b891';
    const hair = isGlam
      ? dancerStyle.hair
      : isDj
        ? '#1f191a'
        : npc.role === 'drinks_waitress'
          ? '#4a261c'
          : npc.role === 'snacks_waitress'
            ? '#1c1518'
            : '#3a221c';
    const outfit = isGlam
      ? dancerStyle.outfit
      : isDj
        ? '#1f2433'
        : npc.role === 'drinks_waitress'
          ? '#8f2947'
          : npc.role === 'snacks_waitress'
            ? '#2f6d58'
            : '#5c2f6e';
    const trim = isGlam
      ? dancerStyle.trim
      : isDj
        ? '#45e3d8'
        : npc.role === 'drinks_waitress'
          ? '#ffd1dc'
          : npc.role === 'snacks_waitress'
            ? '#ffd166'
            : '#f5c878';

    // Subtle twirl tilt for dancers (gentle sway for Maya)
    if (isDancer || (isGirlfriend && isCoupleDancing)) {
      ctx.translate(drawX, bodyY - 14);
      ctx.rotate(danceWave * (isCoupleDancing ? 0.08 : 0.13));
      ctx.translate(-drawX, -(bodyY - 14));
    }

    // Legs / shoes (hidden for DJ behind decks)
    if (!isDj) {
      const legL = Math.round(isDancer ? danceWave * 3 : step * 2.5);
      const legR = Math.round(isDancer ? -danceWave * 3 : -step * 2.5);
      ctx.fillStyle = isGlam ? skin : '#241813';
      ctx.fillRect(drawX - 5, bodyY - 9 + legL, 3, 7);
      ctx.fillRect(drawX + 2, bodyY - 9 + legR, 3, 7);
      // Sparkling heeled party shoes for dancers & Maya
      ctx.fillStyle = isGlam ? trim : '#241813';
      ctx.fillRect(drawX - 5, bodyY - 2 + legL, 4, 3);
      ctx.fillRect(drawX + 1, bodyY - 2 + legR, 4, 3);
    }

    // Torso / dress / jacket with crisp dark outline
    if (isGlam) {
      // Glamorous fitted off-shoulder bodice + shimmering flared mini cocktail dress!
      const skirtFlare = Math.round(danceBounce * 2.5);
      ctx.fillStyle = '#1b110d';
      ctx.fillRect(drawX - 6, bodyY - 24, 12, 10);
      ctx.fillStyle = outfit;
      ctx.fillRect(drawX - 5, bodyY - 23, 10, 8);
      // Bare shoulders, delicate neckline & rose-gold glint
      ctx.fillStyle = skin;
      ctx.fillRect(drawX - 5, bodyY - 23, 3, 2);
      ctx.fillRect(drawX + 2, bodyY - 23, 3, 2);
      if (isGirlfriend) {
        // Glamorous sweetheart neckline & shimmering rose-gold necklace glint
        ctx.fillStyle = skin;
        ctx.fillRect(drawX - 2, bodyY - 22, 4, 2);
        ctx.fillStyle = trim;
        ctx.fillRect(drawX - 2, bodyY - 23, 4, 1);
      }
      ctx.fillStyle = trim;
      ctx.fillRect(drawX - 4, bodyY - 17, 8, 2); // sparkling belt
      // Flared twirling skirt
      ctx.fillStyle = '#1b110d';
      ctx.fillRect(drawX - 9 - skirtFlare, bodyY - 15, 18 + skirtFlare * 2, 8);
      ctx.fillStyle = outfit;
      ctx.fillRect(drawX - 8 - skirtFlare, bodyY - 14, 16 + skirtFlare * 2, 6);
      // Shimmering sequins / hem trim
      ctx.fillStyle = dancerStyle.sparkle;
      ctx.fillRect(drawX - 6 - skirtFlare, bodyY - 10, 3, 2);
      ctx.fillRect(drawX - 1, bodyY - 11, 2, 2);
      ctx.fillRect(drawX + 4 + skirtFlare, bodyY - 10, 3, 2);
      // Expressive arms: romantic waist/shoulder embrace during couple slow dance, waving otherwise
      if (isCoupleDancing) {
        // Her graceful arm reaching tenderly around partner's shoulders
        ctx.fillStyle = skin;
        if (leanDir > 0) {
          ctx.fillRect(drawX + 5, bodyY - 25, 11, 3);
          ctx.fillRect(drawX + 14, bodyY - 27, 3, 4);
          ctx.fillStyle = trim;
          ctx.fillRect(drawX + 9, bodyY - 25, 2, 3);
          // Partner's warm arm curving lovingly across her waist!
          ctx.fillStyle = partnerColor || '#3b4f78';
          ctx.fillRect(drawX - 4, bodyY - 16, 17, 3);
          ctx.fillStyle = '#e6b891';
          ctx.fillRect(drawX - 6, bodyY - 16, 3, 3);
        } else {
          ctx.fillRect(drawX - 16, bodyY - 25, 11, 3);
          ctx.fillRect(drawX - 17, bodyY - 27, 3, 4);
          ctx.fillStyle = trim;
          ctx.fillRect(drawX - 11, bodyY - 25, 2, 3);
          // Partner's warm arm curving lovingly across her waist!
          ctx.fillStyle = partnerColor || '#3b4f78';
          ctx.fillRect(drawX - 13, bodyY - 16, 17, 3);
          ctx.fillStyle = '#e6b891';
          ctx.fillRect(drawX + 3, bodyY - 16, 3, 3);
        }
      } else if (isClapping) {
        // Excited cake-cutting clapping animation!
        const clapGap = Math.round(Math.abs(Math.sin(elapsedMs * 0.022)) * 5);
        ctx.fillStyle = skin;
        ctx.fillRect(drawX - 6 - clapGap, bodyY - 25, 3, 6);
        ctx.fillRect(drawX + 3 + clapGap, bodyY - 25, 3, 6);
        ctx.fillStyle = trim;
        ctx.fillRect(drawX - 6 - clapGap, bodyY - 22, 3, 1);
        ctx.fillRect(drawX + 3 + clapGap, bodyY - 22, 3, 1);
        if (clapGap <= 1) {
          ctx.fillStyle = '#fff5d6';
          ctx.fillRect(drawX - 1, bodyY - 27, 2, 2);
        }
      } else {
        const armL = Math.round(Math.sin(elapsedMs * danceSpeed + phaseSeed) * (isDancer ? 6 : 2));
        const armR = Math.round(Math.sin(elapsedMs * danceSpeed + phaseSeed + Math.PI) * (isDancer ? 6 : 2));
        ctx.fillStyle = skin;
        ctx.fillRect(drawX - 10, bodyY - 24 + armL, 3, 8);
        ctx.fillRect(drawX + 7, bodyY - 24 + armR, 3, 8);
        // Little gold bangles
        ctx.fillStyle = trim;
        ctx.fillRect(drawX - 10, bodyY - 22 + armL, 3, 1);
        ctx.fillRect(drawX + 7, bodyY - 22 + armR, 3, 1);
      }
    } else {
      ctx.fillStyle = '#1b110d';
      ctx.fillRect(drawX - 8, bodyY - 24, 16, 17);
      ctx.fillStyle = outfit;
      ctx.fillRect(drawX - 7, bodyY - 23, 14, 15);
      // Accent collar/trim
      ctx.fillStyle = trim;
      ctx.fillRect(drawX - 4, bodyY - 23, 8, 2);
    }

    if (isDj) {
      // Cool DJ bomber jacket zipper & glowing equalizer bar on chest
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(drawX - 2, bodyY - 21, 4, 13);
      ctx.fillStyle = djPlaying ? '#45e3d8' : '#64748b';
      ctx.fillRect(drawX - 1, bodyY - 20, 2, 11);
      // Raised DJ arms grooving toward turntables
      const armWave = djPlaying ? Math.sin(elapsedMs * 0.014) * 3 : 0;
      ctx.fillStyle = outfit;
      ctx.fillRect(drawX - 11, Math.round(bodyY - 21 + armWave), 4, 9);
      ctx.fillRect(drawX + 7, Math.round(bodyY - 21 - armWave), 4, 9);
      ctx.fillStyle = skin;
      ctx.fillRect(drawX - 11, Math.round(bodyY - 12 + armWave), 4, 3);
      ctx.fillRect(drawX + 7, Math.round(bodyY - 12 - armWave), 4, 3);
    } else if (!isGlam) {
      // Crisp white waitress apron + bow tie
      ctx.fillStyle = '#fff9f2';
      ctx.fillRect(drawX - 5, bodyY - 18, 10, 10);
      ctx.fillStyle = '#e5dcd1';
      ctx.fillRect(drawX - 5, bodyY - 18, 10, 1);
      ctx.fillStyle = trim;
      ctx.fillRect(drawX - 2, bodyY - 22, 4, 2);
      // Little flared skirt bottom
      ctx.fillStyle = outfit;
      ctx.fillRect(drawX - 8, bodyY - 10, 16, 3);
      ctx.fillStyle = '#fff9f2';
      ctx.fillRect(drawX - 5, bodyY - 10, 10, 3);
    }

    // Head
    const headY = bodyY - 37;
    ctx.fillStyle = '#1b110d';
    ctx.fillRect(drawX - 7, headY - 1, 14, 14);
    ctx.fillStyle = skin;
    ctx.fillRect(drawX - 6, headY, 12, 12);

    // Hair styling per character
    ctx.fillStyle = hair;
    ctx.fillRect(drawX - 7, headY - 2, 14, 5);
    if (isDj) {
      // Styled textured fade top
      ctx.fillRect(drawX - 6, headY - 4, 12, 3);
      // Cool dark sunglasses with cyan glint
      ctx.fillStyle = '#0c0f16';
      ctx.fillRect(drawX - 5, headY + 4, 4, 3);
      ctx.fillRect(drawX + 1, headY + 4, 4, 3);
      ctx.fillRect(drawX - 1, headY + 4, 2, 1);
      ctx.fillStyle = djPlaying ? '#7df9ff' : '#94a3b8';
      ctx.fillRect(drawX - 4, headY + 5, 2, 1);
      ctx.fillRect(drawX + 2, headY + 5, 2, 1);
      // Subtle grin
      ctx.fillStyle = '#fff4e6';
      ctx.fillRect(drawX - 2, headY + 9, 4, 1);

      // Oversized studio DJ HEADPHONES!
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(drawX - 8, headY - 5, 16, 2); // headband arc top
      ctx.fillRect(drawX - 9, headY - 3, 2, 7); // left strap
      ctx.fillRect(drawX + 7, headY - 3, 2, 7); // right strap
      // Earcups with pulsing cyan LED rings
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(drawX - 11, headY + 2, 5, 7);
      ctx.fillRect(drawX + 6, headY + 2, 5, 7);
      ctx.fillStyle = djPlaying && Math.sin(elapsedMs * 0.015) > -0.2 ? '#45e3d8' : '#2d7a78';
      ctx.fillRect(drawX - 10, headY + 3, 3, 5);
      ctx.fillRect(drawX + 7, headY + 3, 3, 5);
      ctx.fillStyle = '#e0fffe';
      ctx.fillRect(drawX - 9, headY + 4, 1, 2);
      ctx.fillRect(drawX + 8, headY + 4, 1, 2);
    } else if (isGlam) {
      // Long flowing glamorous hair swaying gracefully!
      const hairSway = Math.round(-danceWave * 2);
      ctx.fillRect(drawX - 8, headY + 1, 3, 14);
      ctx.fillRect(drawX + 5, headY + 1, 3, 14);
      ctx.fillRect(drawX - 9 + hairSway, headY + 10, 3, 9);
      ctx.fillRect(drawX + 6 + hairSway, headY + 10, 3, 9);
      if (npc.facing === 'up') {
        ctx.fillRect(drawX - 6, headY + 2, 12, 14);
      } else if (isCoupleDancing) {
        // Warm closed-eyes romantic smile + rosy glow while holding partner close
        ctx.fillStyle = '#3b1f18';
        ctx.fillRect(drawX - 4, headY + 5, 3, 1);
        ctx.fillRect(drawX + 1, headY + 5, 3, 1);
        ctx.fillStyle = 'rgba(255, 90, 140, 0.8)';
        ctx.fillRect(drawX - 5, headY + 7, 3, 2);
        ctx.fillRect(drawX + 2, headY + 7, 3, 2);
        ctx.fillStyle = '#e6396b';
        ctx.fillRect(drawX - 1, headY + 9, 3, 1);
      } else if (isGirlfriend && isNearBb) {
        // Adoring loving gaze & rosy blush looking warmly toward the Birthday Boy
        ctx.fillStyle = '#e6396b';
        ctx.fillRect(drawX - 4, headY + 4, 2, 2);
        ctx.fillRect(drawX + 2, headY + 4, 2, 2);
        ctx.fillStyle = '#fff0f6';
        ctx.fillRect(drawX - 4, headY + 4, 1, 1);
        ctx.fillRect(drawX + 2, headY + 4, 1, 1);
        ctx.fillStyle = 'rgba(255, 95, 145, 0.78)';
        ctx.fillRect(drawX - 5, headY + 7, 3, 2);
        ctx.fillRect(drawX + 2, headY + 7, 3, 2);
        ctx.fillStyle = '#e6396b';
        ctx.fillRect(drawX - 2, headY + 8, 4, 2);
      } else {
        // Sparkling eyes, eyelashes, rosy blush & bright glossy smile
        ctx.fillStyle = '#241813';
        ctx.fillRect(drawX - 4, headY + 4, 2, 3);
        ctx.fillRect(drawX + 2, headY + 4, 2, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(drawX - 4, headY + 4, 1, 1);
        ctx.fillRect(drawX + 2, headY + 4, 1, 1);
        ctx.fillStyle = 'rgba(255, 110, 150, 0.65)';
        ctx.fillRect(drawX - 5, headY + 7, 2, 1);
        ctx.fillRect(drawX + 3, headY + 7, 2, 1);
        ctx.fillStyle = '#e6396b';
        ctx.fillRect(drawX - 2, headY + 8, 4, 2);
      }
      // Sparkling hair clip / rose accent (crimson rose for Maya!)
      ctx.fillStyle = isGirlfriend ? '#ff3b7f' : trim;
      ctx.fillRect(drawX + 3, headY - 2, 4, 2);
      ctx.fillStyle = isGirlfriend ? '#ffd68a' : '#ffffff';
      ctx.fillRect(drawX + 4, headY - 2, 1, 1);
    } else {
      // Waitress hair sides & neat bun / ponytail
      if (npc.facing !== 'up') {
        ctx.fillRect(drawX - 7, headY + 2, 2, 7);
        ctx.fillRect(drawX + 5, headY + 2, 2, 7);
        // Eyes + rosy cheeks + friendly smile
        ctx.fillStyle = '#241813';
        ctx.fillRect(drawX - 4, headY + 5, 2, 2);
        ctx.fillRect(drawX + 2, headY + 5, 2, 2);
        ctx.fillStyle = 'rgba(255, 130, 150, 0.55)';
        ctx.fillRect(drawX - 5, headY + 7, 2, 1);
        ctx.fillRect(drawX + 3, headY + 7, 2, 1);
        ctx.fillStyle = '#b8505a';
        ctx.fillRect(drawX - 1, headY + 8, 2, 1);
      } else {
        ctx.fillRect(drawX - 6, headY + 2, 12, 8);
      }
      // Cute hair bun + matching ribbon headband
      ctx.fillStyle = hair;
      ctx.fillRect(drawX - 3, headY - 6, 6, 4);
      ctx.fillStyle = trim;
      ctx.fillRect(drawX - 5, headY - 2, 10, 2);
    }

    // Carried service trays for the 3 waitresses
    if (!isDj && npc.carryingKind !== 'none') {
      const side = npc.facing === 'left' ? -12 : npc.facing === 'right' ? 6 : 7;
      const tx = px + side;
      const ty = bodyY - 19;
      ctx.fillStyle = '#cfd8e3';
      ctx.fillRect(tx - 2, ty + 3, 14, 3);
      ctx.fillStyle = '#eef4fa';
      ctx.fillRect(tx - 1, ty + 3, 12, 1);
      if (npc.carryingKind === 'drinks_tray') {
        // Trio of colorful cocktail bottles/glasses
        ctx.fillStyle = '#f2a65a';
        ctx.fillRect(tx, ty - 2, 3, 5);
        ctx.fillStyle = '#5ec7e8';
        ctx.fillRect(tx + 4, ty - 4, 3, 7);
        ctx.fillStyle = '#ff6f91';
        ctx.fillRect(tx + 8, ty - 1, 3, 4);
      } else if (npc.carryingKind === 'snacks_tray') {
        // Golden snack platter piled high
        ctx.fillStyle = '#e09132';
        ctx.fillRect(tx, ty - 1, 4, 4);
        ctx.fillRect(tx + 4, ty - 2, 4, 5);
        ctx.fillRect(tx + 8, ty - 1, 3, 4);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(tx + 1, ty - 1, 2, 1);
        ctx.fillRect(tx + 5, ty - 2, 2, 1);
      } else if (npc.carryingKind === 'dinner_tray') {
        // Covered silver dinner cloche (+ guest's bar drink if they bought one!)
        ctx.fillStyle = '#dce5ef';
        ctx.beginPath();
        ctx.arc(tx + 5, ty + 3, 5.5, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#f2c14e';
        ctx.fillRect(tx + 4, ty - 3, 2, 2);
        if (npc.carryingColor) {
          ctx.fillStyle = npc.carryingColor;
          ctx.fillRect(tx + 10, ty - 4, 4, 7);
          ctx.fillStyle = '#fff6e0';
          ctx.fillRect(tx + 11, ty - 1, 2, 2);
        }
      }
    }

    ctx.restore();

    // Post-lightmap crisp name tag, DJ music notes & waitress speech bubbles!
    const drawOverlay = (targetCtx: CanvasRenderingContext2D) => {
      targetCtx.save();

      // Floating music notes above DJ Max while playing
      if (isDj && djPlaying) {
        for (let i = 0; i < 2; i++) {
          const np = (elapsedMs * 0.0011 + i * 0.5) % 1;
          const nx = drawX - 10 + i * 20 + Math.sin(np * 6) * 4;
          const ny = headY - 8 - np * 18;
          targetCtx.globalAlpha = Math.max(0.2, 1 - np);
          targetCtx.font = 'bold 11px system-ui, sans-serif';
          targetCtx.fillStyle = i === 0 ? '#7df9ff' : '#ffd166';
          targetCtx.textAlign = 'center';
          targetCtx.fillText(i === 0 ? '♪' : '♫', nx, ny);
        }
        targetCtx.globalAlpha = 1;
      }

      // Floating sparkles, hearts, kisses & clapping cheer around dancers & Maya!
      if (isGlam) {
        if (isCoupleDancing && kissTargetPos) {
          // Soft dreamy drifting hearts & roses above the close-embracing couple!
          const loveGlyphs = ['💕', '🌹', '✨', '💋'];
          const midX = (drawX + kissTargetPos.x + swayX) * 0.5;
          for (let i = 0; i < 4; i++) {
            const lp = (elapsedMs * 0.00085 + i * 0.25 + phaseSeed) % 1;
            const lx = midX + Math.sin(lp * 5 + i * 1.8) * 16;
            const ly = headY - 6 - lp * 32;
            targetCtx.globalAlpha = Math.max(0.2, Math.sin(lp * Math.PI));
            targetCtx.font = i % 2 === 0 ? '12px system-ui, sans-serif' : '10px system-ui, sans-serif';
            targetCtx.textAlign = 'center';
            targetCtx.fillText(loveGlyphs[i % loveGlyphs.length], lx, ly);
          }
          targetCtx.globalAlpha = 1;
        } else if (isClapping) {
          // Celebratory cake-cutting clapping bursts!
          const clapGlyphs = ['👏', '🎉', '💕', '✨'];
          for (let i = 0; i < 4; i++) {
            const cp = (elapsedMs * 0.0014 + i * 0.25 + phaseSeed) % 1;
            const cx = drawX + Math.sin(cp * 5 + i * 2) * 18;
            const cy = headY - 4 - cp * 28;
            targetCtx.globalAlpha = Math.max(0.25, Math.sin(cp * Math.PI));
            targetCtx.font = '12px system-ui, sans-serif';
            targetCtx.textAlign = 'center';
            targetCtx.fillText(clapGlyphs[i % clapGlyphs.length], cx, cy);
          }
          targetCtx.globalAlpha = 1;
        } else if (isBlowingKiss) {
          // Animated kisses & hearts flying from her straight toward the player!
          const kissGlyphs = ['💋', '😘', '💕'];
          const startX = drawX;
          const startY = headY + 4;
          const endX = kissTargetPos ? kissTargetPos.x : drawX;
          const endY = kissTargetPos ? kissTargetPos.y - 26 : headY - 28;
          for (let i = 0; i < 3; i++) {
            const kp = (elapsedMs * 0.0014 + i * 0.34 + phaseSeed) % 1;
            const arc = Math.sin(kp * Math.PI) * 18;
            const kx = startX + (endX - startX) * kp;
            const ky = startY + (endY - startY) * kp - arc;
            targetCtx.globalAlpha = Math.max(0.25, Math.sin(kp * Math.PI));
            targetCtx.font = kp > 0.5 ? '13px system-ui, sans-serif' : '11px system-ui, sans-serif';
            targetCtx.textAlign = 'center';
            targetCtx.fillText(kissGlyphs[i % kissGlyphs.length], kx, ky);
          }
          targetCtx.globalAlpha = 1;
        } else if (isGirlfriend && isNearBb && kissTargetPos) {
          // Soft affectionate hearts drifting between Maya and her Birthday Boy!
          const gfGlyphs = ['💕', '✨', '❤️'];
          for (let i = 0; i < 2; i++) {
            const gp = (elapsedMs * 0.00095 + i * 0.5 + phaseSeed) % 1;
            const gx = drawX + (kissTargetPos.x - drawX) * (gp * 0.55) + Math.sin(gp * 5 + i) * 5;
            const gy = headY - 4 - gp * 22;
            targetCtx.globalAlpha = Math.max(0.2, Math.sin(gp * Math.PI));
            targetCtx.font = '10px system-ui, sans-serif';
            targetCtx.textAlign = 'center';
            targetCtx.fillText(gfGlyphs[i % gfGlyphs.length], gx, gy);
          }
          targetCtx.globalAlpha = 1;
        } else {
          const glyphs = ['✨', '♪', '💕'];
          for (let i = 0; i < 2; i++) {
            const dp = (elapsedMs * 0.0012 + i * 0.52 + phaseSeed) % 1;
            const nx = drawX + (i === 0 ? -12 : 12) + Math.sin(dp * 6 + phaseSeed) * 4;
            const ny = headY - 4 - dp * 22;
            targetCtx.globalAlpha = Math.max(0.2, 1 - dp * 0.85);
            targetCtx.font = '10px system-ui, sans-serif';
            targetCtx.textAlign = 'center';
            targetCtx.fillText(glyphs[(i + Math.floor(phaseSeed)) % glyphs.length], nx, ny);
          }
          targetCtx.globalAlpha = 1;
        }
      }

      // Subtle role nameplate
      const label = npc.name;
      targetCtx.font = 'bold 8.5px system-ui, sans-serif';
      const tw = targetCtx.measureText(label).width;
      const tagY = headY - 12;
      targetCtx.fillStyle = 'rgba(24, 14, 10, 0.78)';
      targetCtx.fillRect(Math.round(drawX - tw * 0.5 - 4), tagY - 7, Math.round(tw + 8), 11);
      targetCtx.strokeStyle = trim;
      targetCtx.lineWidth = 0.8;
      targetCtx.strokeRect(Math.round(drawX - tw * 0.5 - 4) + 0.5, tagY - 6.5, Math.round(tw + 7), 10);
      targetCtx.fillStyle = '#fff8ee';
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.fillText(label, drawX, tagY - 1.5);

      // Crisp floating speech bubble (e.g. "Sir, wanna eat?")
      if (npc.speechText && (!npc.speechExpiresAt || npc.speechExpiresAt > now)) {
        const text = npc.speechText;
        targetCtx.font = 'bold 9.5px system-ui, sans-serif';
        const bw = Math.max(52, targetCtx.measureText(text).width + 14);
        const bh = 18;
        const bx = Math.round(drawX - bw * 0.5);
        const by = tagY - 30;
        targetCtx.fillStyle = '#fff9f0';
        targetCtx.strokeStyle = '#3b2416';
        targetCtx.lineWidth = 1.4;
        targetCtx.beginPath();
        targetCtx.roundRect(bx, by, bw, bh, 6);
        targetCtx.fill();
        targetCtx.stroke();
        // Tail
        targetCtx.fillStyle = '#fff9f0';
        targetCtx.beginPath();
        targetCtx.moveTo(drawX - 4, by + bh - 1);
        targetCtx.lineTo(drawX + 4, by + bh - 1);
        targetCtx.lineTo(drawX, by + bh + 5);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.fillStyle = '#2d1910';
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(text, drawX, by + bh * 0.5 + 0.5);
      }

      targetCtx.restore();
    };

    if (postLightmapOverlays) {
      postLightmapOverlays.push(drawOverlay);
    } else {
      drawOverlay(ctx);
    }
  }

  private queueCozySeatedChatBubbles(
    entities: readonly RenderableEntity[],
    emotes: readonly ActiveEmoteBubble[],
    now: number,
    elapsedMs: number,
    postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    const groups = new Map<string, RenderableEntity[]>();
    for (const entity of entities) {
      if (!entity.isSitting || !entity.seatId || entity.connectionStatus !== 'connected') {
        continue;
      }
      const key = getSeatChatGroupKey(entity.seatId);
      if (!key) continue;
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(entity);
    }

    const turnPeriodMs = 3800;
    const turnIdx = Math.floor(now / turnPeriodMs);
    const phaseInTurn = (now % turnPeriodMs) / turnPeriodMs;
    // Brief cozy pause between turns so it feels like a real back-and-forth chat
    if (phaseInTurn > 0.78) return;

    for (const [groupKey, rawMembers] of groups) {
      if (rawMembers.length < 2) continue;
      // For the long banquet table, only chat with seated friends within close conversation distance
      const members =
        groupKey === 'banquet_table_main'
          ? rawMembers.filter((m) =>
              rawMembers.some(
                (other) =>
                  other.id !== m.id &&
                  Math.hypot(other.position.x - m.position.x, other.position.y - m.position.y) <= 190,
              ),
            )
          : rawMembers;
      if (members.length < 2) continue;

      const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
      let groupHash = 0;
      for (let i = 0; i < groupKey.length; i++) {
        groupHash = (groupHash * 31 + groupKey.charCodeAt(i)) | 0;
      }
      groupHash = Math.abs(groupHash);

      const speakerIdx = (turnIdx + groupHash) % sorted.length;
      const speaker = sorted[speakerIdx];
      // Skip overlapping if the speaker is currently playing an emote
      if (emotes.some((e) => e.playerId === speaker.id && e.expiresAt > now)) {
        continue;
      }

      const lineIdx = Math.abs(turnIdx * 3 + groupHash * 5 + speakerIdx * 7) % COZY_CHAT_LINES.length;
      const line = COZY_CHAT_LINES[lineIdx];

      // Position cleanly above the speaker's name tag (and any stacked CHODU/HAGGU badges)
      const hasBottleTag = speaker.statusEffects.some((e) => e.effectType === EFFECT_BOTTLE_TAGGED);
      const hasToiletTag = speaker.statusEffects.some((e) => e.effectType === EFFECT_TOILET_TAGGED);
      const extraBadgeLift = (hasBottleTag ? 22 : 0) + (hasToiletTag ? 22 : 0);

      const seat = speaker.seatId ? findSeatById(speaker.seatId) : null;
      const seatProp = seat ? (this.furnitureById.get(seat.propId) ?? null) : null;
      const seatAnchor = seatProp ? this.getSeatAnchor(speaker, seatProp) : null;
      const px = Math.round(seatAnchor ? seatAnchor.x : speaker.position.x);
      const baseTopY = Math.round(
        (seatAnchor ? seatAnchor.cushionY - SPRITE_HEIGHT + 6 : speaker.position.y - SPRITE_HEIGHT) -
          28 -
          extraBadgeLift,
      );
      const alpha =
        phaseInTurn < 0.09
          ? phaseInTurn / 0.09
          : phaseInTurn > 0.68
            ? Math.max(0, (0.78 - phaseInTurn) / 0.1)
            : 1;
      const bobY = Math.sin(elapsedMs * 0.006 + speakerIdx) * 1.4;

      postLightmapOverlays.push((overlayCtx) => {
        this.drawCozyChatBubble(overlayCtx, px, baseTopY + bobY, line, alpha);
      });
    }
  }

  private drawCozyChatBubble(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    bottomY: number,
    text: string,
    alpha: number,
  ): void {
    if (alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '700 10px "DM Sans", system-ui, sans-serif';
    const textW = ctx.measureText(text).width;
    const padX = 8;
    const bW = Math.ceil(textW + padX * 2);
    const bH = 20;
    const bX = Math.round(centerX - bW * 0.5);
    const bY = Math.round(bottomY - bH - 6);

    // Crisp drop shadow
    ctx.fillStyle = 'rgba(20, 12, 8, 0.3)';
    ctx.beginPath();
    ctx.roundRect(bX + 1, bY + 2, bW, bH, 6);
    ctx.fill();

    // Cream comic speech bubble
    ctx.fillStyle = '#fff9ee';
    ctx.strokeStyle = '#4a2e1d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bX, bY, bW, bH, 6);
    ctx.fill();
    ctx.stroke();

    // Downward pointer tail
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    ctx.moveTo(centerX - 4, bY + bH - 1);
    ctx.lineTo(centerX + 4, bY + bH - 1);
    ctx.lineTo(centerX, bY + bH + 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#4a2e1d';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(centerX - 4, bY + bH);
    ctx.lineTo(centerX, bY + bH + 5);
    ctx.lineTo(centerX + 4, bY + bH);
    ctx.stroke();

    // Text
    ctx.fillStyle = '#2e1b12';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, centerX, bY + bH * 0.5 + 0.5);
    ctx.restore();
  }

  private drawDrinkSpill(
    ctx: CanvasRenderingContext2D,
    spill: DrinkSpill,
    now: number,
    elapsedMs: number,
  ): void {
    const remainingMs = Math.max(0, spill.expiresAt - now);
    const fade = Math.min(1, remainingMs < 5000 ? remainingMs / 5000 : 1);
    const grow = Math.min(1, Math.max(0, (now - spill.createdAt) / 260));
    const r = Math.max(1, spill.radius * (0.55 + grow * 0.45));
    const cx = Math.round(spill.position.x);
    const cy = Math.round(spill.position.y);

    ctx.save();
    ctx.globalAlpha = fade;

    // Outer wet sheen halo
    ctx.fillStyle = 'rgba(130, 215, 245, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.12, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Main organic spilled drink pool
    ctx.fillStyle = spill.color;
    ctx.globalAlpha = fade * 0.62;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.62, ((spill.seed % 10) - 5) * 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Satellite splash droplets around puddle
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + (spill.seed % 7) * 0.4;
      const dist = r * (0.78 + ((Math.abs(spill.seed) + i * 3) % 4) * 0.14);
      const dx = cx + Math.cos(a) * dist;
      const dy = cy + Math.sin(a) * dist * 0.65;
      const dr = Math.max(1, 4 + ((Math.abs(spill.seed) + i) % 4));
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 1.2, dr * 0.8, a, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp glossy water highlight streaks so the floor visibly reads as wet/slippery
    const shimmer = 0.48 + Math.sin(elapsedMs * 0.005 + spill.seed) * 0.22;
    ctx.globalAlpha = fade * shimmer;
    ctx.fillStyle = '#e8fbff';
    ctx.fillRect(Math.round(cx - r * 0.45), Math.round(cy - r * 0.22), Math.round(r * 0.5), 2);
    ctx.fillRect(Math.round(cx + r * 0.1), Math.round(cy + r * 0.14), Math.round(r * 0.3), 2);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(Math.round(cx - r * 0.2), Math.round(cy - r * 0.08), 3, 2);

    ctx.restore();
  }

  private drawCakeAimLine(
    ctx: CanvasRenderingContext2D,
    entities: readonly RenderableEntity[],
    aim: CakeAimPreview,
    elapsedMs: number,
  ): void {
    const shooter = entities.find((e) => e.id === aim.playerId);
    if (!shooter) return;

    const mag = Math.hypot(aim.dirX, aim.dirY);
    if (mag < 0.05) return;
    const dx = aim.dirX / mag;
    const dy = aim.dirY / mag;

    const startX = shooter.position.x + dx * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 4);
    const startY = shooter.position.y - 6 + dy * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 2);
    const maxDist = 290;
    const step = 4;
    const hitDistSq = (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 6) ** 2;

    let endDist = maxDist;
    let lockedTarget = false;

    for (let d = 0; d <= maxDist; d += step) {
      const px = startX + dx * d;
      const py = startY + dy * d;

      // Stop at room boundaries
      if (
        px - CAKE_BALL_RADIUS <= PLAYABLE_BOUNDS.minX ||
        px + CAKE_BALL_RADIUS >= PLAYABLE_BOUNDS.maxX ||
        py - CAKE_BALL_RADIUS <= PLAYABLE_BOUNDS.minY ||
        py + CAKE_BALL_RADIUS >= PLAYABLE_BOUNDS.maxY
      ) {
        endDist = d;
        break;
      }

      // Stop at furniture colliders
      let hitWall = false;
      for (let f = 0; f < WORLD_FURNITURE_COLLIDERS.length; f++) {
        const col = WORLD_FURNITURE_COLLIDERS[f];
        const cx = clamp(px, col.x, col.x + col.width);
        const cy = clamp(py, col.y, col.y + col.height);
        const rx = px - cx;
        const ry = py - cy;
        if (rx * rx + ry * ry <= (CAKE_BALL_RADIUS * 0.6) ** 2) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        endDist = d;
        break;
      }

      // Highlight target if line intersects another connected player
      for (let p = 0; p < entities.length; p++) {
        const target = entities[p];
        if (target.id === shooter.id || target.connectionStatus !== 'connected') continue;
        const tx = px - target.position.x;
        const ty = py - (target.position.y - 8);
        if (tx * tx + ty * ty <= hitDistSq) {
          endDist = d;
          lockedTarget = true;
          break;
        }
      }
      if (lockedTarget) break;
    }

    const endX = startX + dx * endDist;
    const endY = startY + dy * endDist;

    ctx.save();
    // Subtle translucent guide beam behind the dots
    ctx.strokeStyle = lockedTarget
      ? 'rgba(255, 118, 150, 0.25)'
      : 'rgba(255, 244, 214, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Animated marching frosting dots
    const dotSpacing = 18;
    const phase = (elapsedMs * 0.065) % dotSpacing;
    for (let d = phase; d < endDist - 4; d += dotSpacing) {
      const px = startX + dx * d;
      const py = startY + dy * d;
      const alpha = Math.max(0.35, 1 - (d / maxDist) * 0.45);
      const radius = d < 90 ? 3.5 : d < 190 ? 3 : 2.5;

      // Dark outline for high contrast on every floor zone
      ctx.fillStyle = `rgba(38, 18, 14, ${alpha * 0.72})`;
      ctx.beginPath();
      ctx.arc(px, py, radius + 1.2, 0, Math.PI * 2);
      ctx.fill();

      // Frosting dot core
      ctx.fillStyle = lockedTarget
        ? `rgba(255, 130, 165, ${alpha})`
        : `rgba(255, 244, 214, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Target reticle at the end of the dotted line
    const pulse = 1 + Math.sin(elapsedMs * 0.012) * 0.12;
    const retR = (lockedTarget ? 10 : 8) * pulse;
    ctx.strokeStyle = lockedTarget ? 'rgba(255, 92, 138, 0.95)' : 'rgba(255, 224, 130, 0.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(endX, endY, retR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = lockedTarget ? 'rgba(255, 138, 174, 0.95)' : 'rgba(255, 244, 214, 0.95)';
    ctx.beginPath();
    ctx.arc(endX, endY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawBuntingAndLights(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    darknessAlpha: number,
    partyAlpha: number,
  ): void {
    const buntings = this.world.definition.buntings;
    const dayFactor = clamp(1 - darknessAlpha, 0, 1);
    const partyColors = ['255, 92, 207', '74, 227, 212', '255, 214, 92', '165, 110, 255', '110, 245, 150'];
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const partyPhase = Math.floor((elapsedMs / 1000) * (dj?.isPlaying ? bpm / 60 : 1.5) * 1.4);

    for (let b = 0; b < buntings.length; b++) {
      const garland = buntings[b];
      const segments = 12;
      const cordPoints: Array<{ x: number; y: number }> = [];

      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const x = garland.startX + (garland.endX - garland.startX) * t;
        const baseY = garland.startY + (garland.endY - garland.startY) * t;
        const sag = Math.sin(t * Math.PI) * garland.droop;
        cordPoints.push({ x, y: baseY + sag });
      }

      ctx.strokeStyle = darknessAlpha > 0.35 ? '#261b18' : '#5a3a26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      cordPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      for (let i = 0; i < segments; i++) {
        const p0 = cordPoints[i];
        const p1 = cordPoints[i + 1];
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        ctx.fillStyle = BUNTING_COLORS[(i + b * 2) % BUNTING_COLORS.length];
        ctx.save();
        if (darknessAlpha > 0.05) {
          ctx.globalAlpha = clamp(1 - darknessAlpha * 0.62, 0.32, 1);
        }
        ctx.beginPath();
        ctx.moveTo(p0.x + 2, p0.y);
        ctx.lineTo(p1.x - 2, p1.y);
        ctx.lineTo(midX, midY + 18);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Electric string bulbs: warm in normal, OFF in natural, colorful disco cycling in party mode
      for (let i = 1; i < segments; i += 2) {
        const pt = cordPoints[i];
        if (partyAlpha > 0.05) {
          const rgb = partyColors[(i + b + partyPhase) % partyColors.length];
          const twinkle = 0.6 + 0.4 * Math.sin(elapsedMs * 0.008 + i * 1.3 + b * 1.7);
          ctx.fillStyle = `rgba(${rgb}, ${twinkle * 0.55 * partyAlpha})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y + 3, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(${rgb}, ${0.85 * partyAlpha})`;
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 5, 5);
          ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * partyAlpha})`;
          ctx.fillRect(Math.round(pt.x) - 1, Math.round(pt.y) + 2, 2, 2);
        } else if (dayFactor > 0.05) {
          const twinkle = 0.65 + 0.35 * Math.sin(elapsedMs * 0.003 + i * 1.1 + b * 2.3);
          ctx.fillStyle = `rgba(255, 224, 138, ${twinkle * 0.4 * dayFactor})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y + 3, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 245, 200, ${(0.75 + twinkle * 0.25) * dayFactor})`;
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 4, 4);
        } else {
          // Unlit bulb housing in pure natural light mode
          ctx.fillStyle = 'rgba(40, 38, 52, 0.72)';
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 4, 4);
        }
      }
    }
  }

  private drawWarmVignette(
    ctx: CanvasRenderingContext2D,
    darknessAlpha: number,
    completeDarkBlend = 0,
  ): void {
    const cx = this.world.width * 0.5;
    const cy = this.world.height * 0.5;
    const grad = ctx.createRadialGradient(
      cx,
      cy,
      this.world.height * 0.44,
      cx,
      cy,
      this.world.width * 0.65,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(
      1,
      darknessAlpha > 0.3
        ? `rgba(4, 4, 12, ${0.28 + darknessAlpha * 0.22 + completeDarkBlend * 0.16})`
        : 'rgba(20, 10, 6, 0.28)',
    );
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.world.width, this.world.height);
  }

  private queueRabbitBand(
    drawQueue: DrawableItem[],
    startAt: number,
    showMs: number,
    elapsedMs: number,
    postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    if (startAt !== this.lastRabbitBandStartAt) {
      this.lastRabbitBandStartAt = startAt;
      this.firedRabbitPopperCues.clear();
      this.lastRabbitNoteAt = 0;
    }

    const tableCenterX = 800;
    const tableSkirtY = 514;
    const beatMs = 300;
    const beatPhase = Math.max(0, (showMs - RABBIT_POP_OUT_MS) / beatMs);

    interface RabbitDef {
      id: string;
      role: 'shehnai' | 'violin' | 'guitar' | 'popper';
      homeX: number;
      homeY: number;
      targetX: number;
      targetY: number;
      fur: string;
      furShadow: string;
      innerEar: string;
      accent: string;
      hatColor?: string;
      facing: 1 | -1;
      phaseOffset: number;
      popperDir?: { x: number; y: number };
    }

    const rabbits: readonly RabbitDef[] = [
      {
        id: 'popper_left',
        role: 'popper',
        homeX: 748,
        homeY: tableSkirtY,
        targetX: 702,
        targetY: 522,
        fur: '#fff2d6',
        furShadow: '#dec59a',
        innerEar: '#f7b2c4',
        accent: '#ff5c8a',
        hatColor: '#ff5c8a',
        facing: 1,
        phaseOffset: 0.4,
        popperDir: { x: 0.55, y: -0.95 },
      },
      {
        id: 'guitar_left',
        role: 'guitar',
        homeX: 766,
        homeY: tableSkirtY,
        targetX: 734,
        targetY: 540,
        fur: '#d89b6e',
        furShadow: '#a87049',
        innerEar: '#f4b3c0',
        accent: '#4ea89b',
        facing: 1,
        phaseOffset: 0.1,
      },
      {
        id: 'shehnai_center_left',
        role: 'shehnai',
        homeX: 786,
        homeY: tableSkirtY,
        targetX: 772,
        targetY: 552,
        fur: '#fff9ed',
        furShadow: '#d8cbb5',
        innerEar: '#f8b4c4',
        accent: '#e3425b',
        hatColor: '#f2c14e',
        facing: 1,
        phaseOffset: 0,
      },
      {
        id: 'popper_center',
        role: 'popper',
        homeX: tableCenterX,
        homeY: tableSkirtY + 2,
        targetX: tableCenterX,
        targetY: 564,
        fur: '#ffffff',
        furShadow: '#d7dbe4',
        innerEar: '#ffaec4',
        accent: '#f2c14e',
        hatColor: '#b45df0',
        facing: 1,
        phaseOffset: 0.25,
        popperDir: { x: 0, y: -1 },
      },
      {
        id: 'violin_center_right',
        role: 'violin',
        homeX: 814,
        homeY: tableSkirtY,
        targetX: 828,
        targetY: 552,
        fur: '#e4e0ef',
        furShadow: '#b7b0cc',
        innerEar: '#f7b5c8',
        accent: '#3b9a9c',
        facing: -1,
        phaseOffset: 0.3,
      },
      {
        id: 'guitar_right',
        role: 'guitar',
        homeX: 834,
        homeY: tableSkirtY,
        targetX: 866,
        targetY: 540,
        fur: '#fbf8f2',
        furShadow: '#d2cabd',
        innerEar: '#f7aec1',
        accent: '#f2a14e',
        facing: -1,
        phaseOffset: 0.55,
      },
      {
        id: 'popper_right',
        role: 'popper',
        homeX: 852,
        homeY: tableSkirtY,
        targetX: 898,
        targetY: 522,
        fur: '#b6896c',
        furShadow: '#855f47',
        innerEar: '#eeb0c0',
        accent: '#4de0d2',
        hatColor: '#4de0d2',
        facing: -1,
        phaseOffset: 0.7,
        popperDir: { x: -0.55, y: -0.95 },
      },
    ];

    // Synchronized party popper cues (exact millisecond match with AudioEngine.playRabbitBandShow)
    const popperCues: ReadonlyArray<{ ms: number; ids: string[]; count: number; shake: number }> = [
      { ms: 420, ids: ['popper_left', 'popper_right'], count: 22, shake: 4 },
      { ms: 2220, ids: ['popper_left'], count: 22, shake: 3 },
      { ms: 4020, ids: ['popper_right'], count: 22, shake: 3 },
      { ms: 5220, ids: ['popper_left', 'popper_right'], count: 28, shake: 5 },
      { ms: 7320, ids: ['popper_left', 'popper_center', 'popper_right'], count: 36, shake: 7 },
    ];

    // Track active popper flash/recoil state per rabbit
    const recoilById = new Map<string, number>();
    popperCues.forEach((cue, cueIdx) => {
      const dt = showMs - cue.ms;
      if (dt >= 0 && dt < 280) {
        const kick = 1 - dt / 280;
        for (const id of cue.ids) {
          recoilById.set(id, Math.max(recoilById.get(id) ?? 0, kick));
        }
      }
      if (showMs >= cue.ms && !this.firedRabbitPopperCues.has(cueIdx)) {
        this.firedRabbitPopperCues.add(cueIdx);
        this.triggerScreenShake(cue.shake, 160);
        for (const id of cue.ids) {
          const r = rabbits.find((item) => item.id === id);
          if (r && r.popperDir) {
            const tipX = r.targetX + r.facing * 12;
            const tipY = r.targetY - 18;
            this.spawnPopperConfetti(tipX, tipY, r.popperDir.x, r.popperDir.y, cue.count);
          }
        }
        if (cueIdx === 4) {
          // Grand finale overhead confetti shower across the whole room!
          this.spawnConfettiShower(this.world.width, 48);
        }
      }
    });

    // Periodic floating musical notes & magical sparkles during the instrumental tune
    if (showMs >= RABBIT_POP_OUT_MS && showMs < RABBIT_WAVE_START_MS && showMs - this.lastRabbitNoteAt >= 280) {
      this.lastRabbitNoteAt = showMs;
      const musicRabbits = rabbits.filter((r) => r.role !== 'popper');
      const pick = musicRabbits[Math.floor((showMs / 280) % musicRabbits.length)];
      if (pick) {
        const symbols =
          pick.role === 'shehnai' ? ['♫', '✨', '♪'] : pick.role === 'violin' ? ['♪', '🎵', '✨'] : ['♪', '♫'];
        const sym = symbols[Math.floor(Math.random() * symbols.length)];
        this.spawnEmojiPop(pick.targetX, pick.targetY - 30, sym, 1);
      }
    }

    // Compute smooth spring pop-out & tuck-back interpolation
    let emerge = 1;
    let arcLift = 0;
    if (showMs < RABBIT_POP_OUT_MS) {
      const u = showMs / RABBIT_POP_OUT_MS;
      // Playful overshoot ease-out
      const c1 = 1.70158;
      const c3 = c1 + 1;
      emerge = clamp(1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2), 0, 1.15);
      arcLift = Math.sin(u * Math.PI) * 26;
    } else if (showMs > RABBIT_HIDE_START_MS) {
      const u = clamp((showMs - RABBIT_HIDE_START_MS) / (RABBIT_BAND_DURATION_MS - RABBIT_HIDE_START_MS), 0, 1);
      emerge = 1 - u * u;
      arcLift = Math.sin(u * Math.PI) * 14;
    }

    const isWaving = showMs >= RABBIT_WAVE_START_MS && showMs < RABBIT_HIDE_START_MS;

    for (const r of rabbits) {
      const t = clamp(emerge, 0, 1.15);
      const x = r.homeX + (r.targetX - r.homeX) * t;
      const baseY = r.homeY + (r.targetY - r.homeY) * Math.min(1, t);
      const beatHop =
        showMs >= RABBIT_POP_OUT_MS && showMs < RABBIT_HIDE_START_MS
          ? Math.abs(Math.sin((beatPhase + r.phaseOffset) * Math.PI)) * (isWaving ? 8 : 5)
          : 0;
      const y = baseY - arcLift - beatHop;
      const recoil = recoilById.get(r.id) ?? 0;

      drawQueue.push({
        sortY: Math.max(tableSkirtY + 2, baseY + 4),
        draw: (targetCtx) => {
          this.drawRabbitBandMember(
            targetCtx,
            x,
            y,
            baseY,
            r.role,
            r.fur,
            r.furShadow,
            r.innerEar,
            r.accent,
            r.hatColor,
            r.facing,
            elapsedMs,
            beatPhase + r.phaseOffset,
            recoil,
            isWaving,
          );
        },
      });

      // Bright muzzle starburst overlay right above the lightmap on popper fire
      if (recoil > 0.25 && r.role === 'popper') {
        postLightmapOverlays.push((targetCtx) => {
          const sx = x + r.facing * 13;
          const sy = y - 19;
          targetCtx.save();
          targetCtx.globalAlpha = recoil;
          targetCtx.fillStyle = '#fff5b8';
          targetCtx.beginPath();
          targetCtx.arc(sx, sy, 5 + recoil * 5, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.strokeStyle = '#ff6b93';
          targetCtx.lineWidth = 2;
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + elapsedMs * 0.01;
            targetCtx.beginPath();
            targetCtx.moveTo(sx + Math.cos(a) * 4, sy + Math.sin(a) * 4);
            targetCtx.lineTo(sx + Math.cos(a) * (10 + recoil * 8), sy + Math.sin(a) * (10 + recoil * 8));
            targetCtx.stroke();
          }
          targetCtx.restore();
        });
      }
    }
  }

  private drawRabbitBandGlow(
    ctx: CanvasRenderingContext2D,
    showMs: number,
    elapsedMs: number,
  ): void {
    const fadeIn = clamp(showMs / 400, 0, 1);
    const fadeOut = showMs > RABBIT_HIDE_START_MS
      ? clamp((RABBIT_BAND_DURATION_MS - showMs) / (RABBIT_BAND_DURATION_MS - RABBIT_HIDE_START_MS), 0, 1)
      : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(800, 526, 20, 800, 526, 175);
    grad.addColorStop(0, `rgba(255, 224, 130, ${(0.28 * alpha).toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(255, 148, 194, ${(0.14 * alpha).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 148, 194, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(800, 526, 175, 92, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gentle magical sparkle stars floating around the cake table
    for (let i = 0; i < 8; i++) {
      const ang = elapsedMs * 0.0014 + (i * Math.PI) / 4;
      const sx = 800 + Math.cos(ang) * (95 + (i % 2) * 28);
      const sy = 508 + Math.sin(ang * 1.3) * 32 - Math.abs(Math.sin(elapsedMs * 0.003 + i)) * 12;
      const pulse = (0.45 + 0.55 * Math.sin(elapsedMs * 0.008 + i * 1.7)) * alpha;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255, 244, 175, ${pulse.toFixed(3)})` : `rgba(255, 175, 212, ${pulse.toFixed(3)})`;
      ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 3, 2, 6);
      ctx.fillRect(Math.round(sx) - 3, Math.round(sy) - 1, 6, 2);
    }
    ctx.restore();
  }

  private drawRabbitBandMember(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    shadowY: number,
    role: 'shehnai' | 'violin' | 'guitar' | 'popper',
    fur: string,
    furShadow: string,
    innerEar: string,
    accent: string,
    hatColor: string | undefined,
    facing: 1 | -1,
    elapsedMs: number,
    beatPhase: number,
    recoil: number,
    isWaving: boolean,
  ): void {
    const px = Math.round(x);
    const py = Math.round(y);
    const sway = Math.sin(beatPhase * Math.PI) * 0.1 * facing;
    const earBounce = Math.sin(beatPhase * Math.PI * 2) * 2;
    const blink = (elapsedMs * 0.001 + beatPhase * 0.2) % 3.4 > 3.28;

    ctx.save();
    // Soft grounded shadow beneath hopping bunny
    ctx.fillStyle = 'rgba(24, 12, 8, 0.34)';
    ctx.beginPath();
    ctx.ellipse(px, Math.round(shadowY) + 2, 10, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pivot gently at bunny feet for bouncy cartoon sway + recoil
    ctx.translate(px, py);
    ctx.rotate(sway - facing * recoil * 0.18);

    // Tiny fluffy cotton tail behind bunny
    ctx.fillStyle = furShadow;
    ctx.fillRect(-facing * 7 - 2, -9, 5, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-facing * 7 - 1, -8, 3, 3);

    // Cute bouncy rabbit feet
    ctx.fillStyle = '#3a221c';
    ctx.fillRect(-7, -3, 6, 4);
    ctx.fillRect(1, -3, 6, 4);
    ctx.fillStyle = fur;
    ctx.fillRect(-6, -2, 4, 2);
    ctx.fillRect(2, -2, 4, 2);

    // Plump oval body
    ctx.fillStyle = '#3a221c';
    ctx.fillRect(-8, -14, 16, 12);
    ctx.fillStyle = fur;
    ctx.fillRect(-7, -13, 14, 10);
    ctx.fillStyle = furShadow;
    ctx.fillRect(-7, -5, 14, 2);

    // Tiny festive vest / bowtie / scarf
    ctx.fillStyle = accent;
    if (role === 'shehnai') {
      ctx.fillRect(-6, -12, 12, 7);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-1, -12, 2, 7);
      ctx.fillRect(-6, -6, 12, 1);
    } else if (role === 'violin') {
      ctx.fillRect(-4, -13, 8, 3);
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(-1, -12, 2, 2);
    } else if (role === 'guitar') {
      ctx.fillRect(-7, -13, 14, 3);
      ctx.fillRect(facing * 3, -10, 3, 4);
    } else {
      ctx.fillRect(-3, -13, 6, 3);
    }

    // Long adorable ears bouncing on every beat
    const drawEar = (ox: number, lean: number) => {
      ctx.save();
      ctx.translate(ox, -23);
      ctx.rotate(lean + earBounce * 0.04);
      ctx.fillStyle = '#3a221c';
      ctx.fillRect(-3, -10, 6, 11);
      ctx.fillStyle = fur;
      ctx.fillRect(-2, -9, 4, 9);
      ctx.fillStyle = innerEar;
      ctx.fillRect(-1, -7, 2, 6);
      ctx.restore();
    };
    drawEar(-4, -0.14);
    drawEar(4, 0.14);

    // Round fluffy head
    ctx.fillStyle = '#3a221c';
    ctx.fillRect(-9, -26, 18, 14);
    ctx.fillStyle = fur;
    ctx.fillRect(-8, -25, 16, 12);
    // Cute highlight fluff on top
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(-5, -24, 10, 2);

    // Rosy cheeks
    ctx.fillStyle = 'rgba(255, 122, 152, 0.55)';
    ctx.fillRect(-7, -18, 3, 2);
    ctx.fillRect(4, -18, 3, 2);

    // Blinking expressive eyes + tiny pink nose
    ctx.fillStyle = '#241412';
    if (blink) {
      ctx.fillRect(-5, -20, 3, 1);
      ctx.fillRect(2, -20, 3, 1);
    } else {
      ctx.fillRect(-5, -21, 2, 3);
      ctx.fillRect(3, -21, 2, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-5, -21, 1, 1);
      ctx.fillRect(3, -21, 1, 1);
    }
    ctx.fillStyle = '#f284a0';
    ctx.fillRect(-1, -18, 2, 2);

    // Tiny festive party hat / golden crown
    if (hatColor) {
      if (role === 'shehnai') {
        // Golden royal mini-crown for the shehnai lead!
        ctx.fillStyle = '#6e470e';
        ctx.fillRect(-5, -30, 10, 5);
        ctx.fillStyle = hatColor;
        ctx.fillRect(-4, -29, 8, 3);
        ctx.fillRect(-4, -31, 2, 2);
        ctx.fillRect(-1, -32, 2, 3);
        ctx.fillRect(2, -31, 2, 2);
      } else {
        // Cute striped cone party hat with fluffy pom-pom
        ctx.fillStyle = hatColor;
        ctx.beginPath();
        ctx.moveTo(-5, -25);
        ctx.lineTo(0, -35);
        ctx.lineTo(5, -25);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff5c2';
        ctx.fillRect(-1, -36, 2, 2);
        ctx.fillRect(-3, -28, 6, 1);
      }
    }

    // Instruments & animated playing arms
    if (isWaving) {
      // Cute cheering paw wave at the end of the song!
      const waveY = -20 + Math.sin(elapsedMs * 0.028) * 3;
      ctx.fillStyle = fur;
      ctx.fillRect(-11, waveY, 4, 4);
      ctx.fillRect(7, waveY, 4, 4);
    } else if (role === 'shehnai') {
      // Festive wooden shehnai with flared shining brass bell!
      ctx.save();
      ctx.translate(facing * 2, -16);
      ctx.rotate(facing * (-0.18 + Math.sin(beatPhase * Math.PI * 2) * 0.08));
      // Tube
      ctx.fillStyle = '#5a2d18';
      ctx.fillRect(0, -2, facing * 13, 3);
      ctx.fillStyle = '#b56e35';
      ctx.fillRect(0, -1, facing * 11, 2);
      // Flared golden brass bell
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(facing * 11, -3, facing * 4, 6);
      ctx.fillStyle = '#fff2b2';
      ctx.fillRect(facing * 13, -2, facing * 2, 4);
      ctx.restore();
    } else if (role === 'violin') {
      // Tiny wooden violin tucked under chin with sawing bow!
      ctx.save();
      ctx.translate(facing * 1, -13);
      ctx.fillStyle = '#4a2414';
      ctx.fillRect(facing > 0 ? -4 : -10, -2, 14, 5);
      ctx.fillStyle = '#c46c2e';
      ctx.fillRect(facing > 0 ? -3 : -9, -1, 12, 3);
      // Animated bow moving smoothly across strings
      const bowSlide = Math.sin(beatPhase * Math.PI * 2) * 4;
      ctx.strokeStyle = '#f7e6c4';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(facing * 4 + bowSlide * 0.4, -8 + bowSlide * 0.5);
      ctx.lineTo(facing * 4 - bowSlide * 0.4, 7 + bowSlide * 0.5);
      ctx.stroke();
      ctx.restore();
    } else if (role === 'guitar') {
      // Tiny acoustic guitar tilted across belly with rhythmic strumming paw
      ctx.save();
      ctx.translate(0, -9);
      ctx.rotate(facing * -0.32);
      ctx.fillStyle = '#3d1f12';
      ctx.fillRect(-7, -3, 14, 7);
      ctx.fillStyle = '#d48b48';
      ctx.fillRect(-6, -2, 12, 5);
      // Sound hole
      ctx.fillStyle = '#2e160c';
      ctx.fillRect(-1, -1, 3, 3);
      // Neck
      ctx.fillStyle = '#5c311a';
      ctx.fillRect(facing > 0 ? 6 : -14, -1, 8, 2);
      // Strumming paw
      const strumY = Math.sin(beatPhase * Math.PI * 2) * 2.5;
      ctx.fillStyle = fur;
      ctx.fillRect(-2, strumY - 1, 3, 3);
      ctx.restore();
    } else {
      // Colorful striped party popper cone aimed outward/upward with recoil!
      ctx.save();
      ctx.translate(facing * (5 - recoil * 3), -13 + recoil * 2);
      const aimAngle = facing > 0 ? -0.95 : -2.19;
      ctx.rotate(aimAngle);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.lineTo(12, -5);
      ctx.lineTo(12, 5);
      ctx.lineTo(0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff5c2';
      ctx.fillRect(4, -3, 2, 6);
      ctx.fillRect(8, -4, 2, 8);
      ctx.restore();
    }

    ctx.restore();
  }

  dispose(): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].active = false;
    }
    this.floatingTexts.length = 0;
    this.emojiPops.length = 0;
    this.emojiPopTimers.clear();
    this.firedRabbitPopperCues.clear();
    this.tvImageCache.clear();
    this.assets.clear();
  }
}
