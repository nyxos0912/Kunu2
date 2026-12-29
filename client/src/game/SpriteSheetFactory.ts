import {
  PARTY_ROOM_WORLD,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type FacingDirection,
  type FurnitureProp,
  type PlayerRole,
} from '@shared/index.ts';
import type { SpriteSheetAsset } from './AssetLoader.ts';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function shadeHex(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clampByte(r * factor)}, ${clampByte(g * factor)}, ${clampByte(b * factor)})`;
}

function drawPx(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  scale = 1,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x * scale, y * scale, w * scale, h * scale);
}

/**
 * Generates a cohesive 4x4 top-down pixel-art character sprite sheet
 * (16x24 base art scaled x2 to 32x48 frames, strictly integer nearest-neighbor).
 * Rows: 0=down, 1=up, 2=left, 3=right.
 * Cols: 0=idleA, 1=walkA, 2=idleB (breathe), 3=walkB.
 */
export function buildCharacterSpriteSheet(color: string, role: PlayerRole): SpriteSheetAsset {
  const scale = 2;
  const cols = 4;
  const rows = 4;
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_WIDTH * cols;
  canvas.height = SPRITE_HEIGHT * rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { source: canvas, frameWidth: SPRITE_WIDTH, frameHeight: SPRITE_HEIGHT, cols, rows };
  }
  ctx.imageSmoothingEnabled = false;

  const shirtMain = color;
  const shirtLight = shadeHex(color, 1.22);
  const shirtDark = shadeHex(color, 0.72);
  const shirtOutline = '#241813';

  const skin = '#f1c79d';
  const skinShade = '#d9a477';
  const blush = '#e48d7e';
  const hairMain = role === 'birthday_boy' ? '#4f2c1f' : '#3a2a24';
  const hairLight = role === 'birthday_boy' ? '#70412c' : '#574036';
  const pants = role === 'birthday_boy' ? '#2c3d59' : '#393230';
  const pantsDark = role === 'birthday_boy' ? '#1e2a3f' : '#25201f';
  const boot = '#4c2e1f';
  const bootDark = '#2d1a11';

  const directions: FacingDirection[] = ['down', 'up', 'left', 'right'];

  for (let row = 0; row < directions.length; row++) {
    const facing = directions[row];
    for (let col = 0; col < cols; col++) {
      const ox = col * 16;
      const oy = row * 24;

      const isWalkA = col === 1;
      const isIdleB = col === 2;
      const isWalkB = col === 3;
      const bobY = isIdleB ? 0 : isWalkA || isWalkB ? -1 : 0;
      const leftFootOffset = isWalkA ? -1 : isWalkB ? 1 : 0;
      const rightFootOffset = isWalkA ? 1 : isWalkB ? -1 : 0;
      const leftArmShift = isWalkA ? 1 : isWalkB ? -1 : 0;
      const rightArmShift = isWalkA ? -1 : isWalkB ? 1 : 0;

      // Legs / boots
      if (facing === 'left' || facing === 'right') {
        const stride = isWalkA ? -1 : isWalkB ? 1 : 0;
        drawPx(ctx, ox + 7 - stride, oy + 18, 2, 3, pantsDark, scale);
        drawPx(ctx, ox + 6 - stride, oy + 21, 3, 2, bootDark, scale);
        drawPx(ctx, ox + 7 + stride, oy + 18, 3, 3, pants, scale);
        drawPx(ctx, ox + (facing === 'right' ? 7 : 6) + stride, oy + 21, 4, 2, boot, scale);
      } else {
        drawPx(ctx, ox + 5, oy + 18 + (leftFootOffset < 0 ? -1 : 0), 3, 3, pants, scale);
        drawPx(ctx, ox + 5, oy + 21 + Math.min(0, leftFootOffset), 3, 2, boot, scale);
        drawPx(ctx, ox + 8, oy + 18 + (rightFootOffset < 0 ? -1 : 0), 3, 3, pantsDark, scale);
        drawPx(ctx, ox + 8, oy + 21 + Math.min(0, rightFootOffset), 3, 2, bootDark, scale);
      }

      // Torso
      drawPx(ctx, ox + 3, oy + 12 + bobY, 10, 7, shirtOutline, scale);
      drawPx(ctx, ox + 4, oy + 13 + bobY, 8, 5, shirtMain, scale);
      drawPx(ctx, ox + 4, oy + 13 + bobY, 8, 1, shirtLight, scale);
      drawPx(ctx, ox + 4, oy + 17 + bobY, 8, 1, '#5a3a26', scale);
      if (facing === 'down') {
        drawPx(ctx, ox + 7, oy + 17 + bobY, 2, 1, '#f0c35a', scale);
        drawPx(ctx, ox + 6, oy + 13 + bobY, 4, 1, '#f8efe2', scale);
        drawPx(ctx, ox + 7, oy + 14 + bobY, 2, 2, shirtDark, scale);
      } else if (facing === 'up') {
        drawPx(ctx, ox + 5, oy + 14 + bobY, 6, 2, shirtDark, scale);
      } else {
        drawPx(ctx, ox + (facing === 'right' ? 9 : 5), oy + 14 + bobY, 2, 3, shirtDark, scale);
      }

      // Arms
      if (facing === 'down' || facing === 'up') {
        drawPx(ctx, ox + 2, oy + 13 + bobY + leftArmShift, 2, 4, shirtOutline, scale);
        drawPx(ctx, ox + 3, oy + 13 + bobY + leftArmShift, 1, 3, shirtDark, scale);
        drawPx(ctx, ox + 2, oy + 17 + bobY + leftArmShift, 2, 1, skinShade, scale);

        drawPx(ctx, ox + 12, oy + 13 + bobY + rightArmShift, 2, 4, shirtOutline, scale);
        drawPx(ctx, ox + 12, oy + 13 + bobY + rightArmShift, 1, 3, shirtMain, scale);
        drawPx(ctx, ox + 12, oy + 17 + bobY + rightArmShift, 2, 1, skin, scale);
      } else {
        const armShift = isWalkA ? -1 : isWalkB ? 1 : 0;
        drawPx(ctx, ox + 7 + armShift, oy + 13 + bobY, 3, 4, shirtOutline, scale);
        drawPx(ctx, ox + 8 + armShift, oy + 13 + bobY, 1, 3, shirtLight, scale);
        drawPx(ctx, ox + 8 + armShift, oy + 17 + bobY, 2, 1, skin, scale);
      }

      // Head
      const hy = oy + 5 + bobY;
      drawPx(ctx, ox + 3, hy, 10, 8, shirtOutline, scale);
      drawPx(ctx, ox + 4, hy - 1, 8, 1, shirtOutline, scale);

      if (facing === 'down') {
        drawPx(ctx, ox + 4, hy + 1, 8, 6, skin, scale);
        drawPx(ctx, ox + 4, hy + 6, 8, 1, skinShade, scale);
        drawPx(ctx, ox + 4, hy, 8, 3, hairMain, scale);
        drawPx(ctx, ox + 5, hy, 4, 1, hairLight, scale);
        drawPx(ctx, ox + 4, hy + 3, 1, 2, hairMain, scale);
        drawPx(ctx, ox + 11, hy + 3, 1, 2, hairMain, scale);
        drawPx(ctx, ox + 5, hy + 4, 1, 2, '#1e1410', scale);
        drawPx(ctx, ox + 10, hy + 4, 1, 2, '#1e1410', scale);
        drawPx(ctx, ox + 5, hy + 4, 1, 1, '#ffffff', scale);
        drawPx(ctx, ox + 10, hy + 4, 1, 1, '#ffffff', scale);
        drawPx(ctx, ox + 4, hy + 5, 1, 1, blush, scale);
        drawPx(ctx, ox + 11, hy + 5, 1, 1, blush, scale);
        drawPx(ctx, ox + 7, hy + 6, 2, 1, '#9e6248', scale);
      } else if (facing === 'up') {
        drawPx(ctx, ox + 4, hy, 8, 7, hairMain, scale);
        drawPx(ctx, ox + 5, hy + 1, 5, 2, hairLight, scale);
        drawPx(ctx, ox + 4, hy + 6, 8, 1, '#2b1b14', scale);
      } else if (facing === 'left') {
        drawPx(ctx, ox + 4, hy + 1, 8, 6, skin, scale);
        drawPx(ctx, ox + 4, hy, 8, 2, hairMain, scale);
        drawPx(ctx, ox + 7, hy + 2, 5, 4, hairMain, scale);
        drawPx(ctx, ox + 8, hy + 1, 3, 1, hairLight, scale);
        drawPx(ctx, ox + 4, hy + 6, 4, 1, skinShade, scale);
        drawPx(ctx, ox + 5, hy + 4, 1, 2, '#1e1410', scale);
        drawPx(ctx, ox + 5, hy + 4, 1, 1, '#ffffff', scale);
        drawPx(ctx, ox + 4, hy + 5, 1, 1, blush, scale);
      } else {
        drawPx(ctx, ox + 4, hy + 1, 8, 6, skin, scale);
        drawPx(ctx, ox + 4, hy, 8, 2, hairMain, scale);
        drawPx(ctx, ox + 4, hy + 2, 5, 4, hairMain, scale);
        drawPx(ctx, ox + 5, hy + 1, 3, 1, hairLight, scale);
        drawPx(ctx, ox + 8, hy + 6, 4, 1, skinShade, scale);
        drawPx(ctx, ox + 10, hy + 4, 1, 2, '#1e1410', scale);
        drawPx(ctx, ox + 10, hy + 4, 1, 1, '#ffffff', scale);
        drawPx(ctx, ox + 11, hy + 5, 1, 1, blush, scale);
      }

      // Birthday Boy royal golden pixel crown vs Friend striped cone party hat
      if (role === 'birthday_boy') {
        const cy = hy - 3;
        drawPx(ctx, ox + 4, cy + 1, 8, 3, '#5c3c09', scale);
        drawPx(ctx, ox + 5, cy + 2, 6, 1, '#f4c542', scale);
        drawPx(ctx, ox + 5, cy + 1, 6, 1, '#ffe073', scale);
        drawPx(ctx, ox + 5, cy, 1, 1, '#ffe073', scale);
        drawPx(ctx, ox + 7, cy - 1, 2, 2, '#ffe073', scale);
        drawPx(ctx, ox + 10, cy, 1, 1, '#ffe073', scale);
        drawPx(ctx, ox + 5, cy + 3, 6, 1, '#c98e1b', scale);
        drawPx(ctx, ox + 6, cy + 2, 1, 1, '#d93d4a', scale);
        drawPx(ctx, ox + 8, cy + 2, 1, 1, '#39a37b', scale);
        drawPx(ctx, ox + 9, cy + 2, 1, 1, '#d93d4a', scale);
      } else {
        const cy = hy - 4;
        drawPx(ctx, ox + 7, cy, 2, 1, '#f2c14e', scale);
        drawPx(ctx, ox + 6, cy + 1, 4, 1, shirtMain, scale);
        drawPx(ctx, ox + 6, cy + 2, 4, 1, '#f7efe2', scale);
        drawPx(ctx, ox + 5, cy + 3, 6, 1, shirtMain, scale);
        drawPx(ctx, ox + 5, cy + 4, 6, 1, '#4b3428', scale);
      }
    }
  }

  return {
    source: canvas,
    frameWidth: SPRITE_WIDTH,
    frameHeight: SPRITE_HEIGHT,
    cols,
    rows,
  };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/**
 * Pre-renders the expanded 1600x960 birthday parlor floor, wainscoting walls,
 * arched windows, framed paintings, woven rugs, and centered doorway threshold.
 */
export function buildStaticWorldCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }
  ctx.imageSmoothingEnabled = false;

  const { playableBounds, rugs, windows, framedArt } = PARTY_ROOM_WORLD;
  const rand = seededRandom(20261228);

  ctx.fillStyle = '#241611';
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // 1. Warm honey-walnut hardwood parquet planks
  const plankColors = ['#a87449', '#9f6c42', '#b07d52', '#97643c', '#a37047', '#ab784e'];
  const plankH = 16;
  const plankW = 64;
  for (let y = playableBounds.minY; y < playableBounds.maxY; y += plankH) {
    const rowIdx = Math.floor((y - playableBounds.minY) / plankH);
    const stagger = (rowIdx % 2) * (plankW / 2);
    for (let x = playableBounds.minX - stagger; x < playableBounds.maxX; x += plankW) {
      const startX = Math.max(playableBounds.minX, x);
      const endX = Math.min(playableBounds.maxX, x + plankW);
      const width = endX - startX;
      if (width <= 0) continue;

      ctx.fillStyle = plankColors[Math.floor(rand() * plankColors.length)];
      ctx.fillRect(startX, y, width, plankH);

      if (rand() > 0.35) {
        ctx.fillStyle = 'rgba(72, 41, 22, 0.14)';
        const grainY = y + 4 + Math.floor(rand() * 8);
        ctx.fillRect(startX + 4, grainY, Math.max(0, width - 8), 2);
      }

      if (rand() > 0.88 && width > 20) {
        ctx.fillStyle = 'rgba(58, 32, 16, 0.25)';
        ctx.fillRect(startX + 12 + Math.floor(rand() * (width - 20)), y + 6, 4, 3);
      }

      ctx.fillStyle = 'rgba(54, 31, 16, 0.34)';
      ctx.fillRect(startX, y + plankH - 1, width, 1);
      if (x >= playableBounds.minX) {
        ctx.fillRect(x, y, 1, plankH);
        ctx.fillStyle = 'rgba(46, 26, 14, 0.44)';
        ctx.fillRect(x + 3, y + 3, 2, 2);
        ctx.fillRect(x + 3, y + plankH - 5, 2, 2);
      }
    }
  }

  // Soft perimeter contact shadows from walls
  const topGrad = ctx.createLinearGradient(0, playableBounds.minY, 0, playableBounds.minY + 22);
  topGrad.addColorStop(0, 'rgba(34, 18, 10, 0.40)');
  topGrad.addColorStop(1, 'rgba(34, 18, 10, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(playableBounds.minX, playableBounds.minY, playableBounds.maxX - playableBounds.minX, 22);

  ctx.fillStyle = 'rgba(34, 18, 10, 0.22)';
  ctx.fillRect(playableBounds.minX, playableBounds.minY, 10, playableBounds.maxY - playableBounds.minY);
  ctx.fillRect(playableBounds.maxX - 10, playableBounds.minY, 10, playableBounds.maxY - playableBounds.minY);

  // Subtle decorative border inlay running inside the floorboards
  ctx.strokeStyle = 'rgba(72, 42, 22, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(
    playableBounds.minX + 16,
    playableBounds.minY + 14,
    playableBounds.maxX - playableBounds.minX - 32,
    playableBounds.maxY - playableBounds.minY - 28,
  );

  // 2. Woven rugs with geometric borders & fringed tassels
  for (const rug of rugs) {
    const { x, y, width, height } = rug.rect;
    ctx.fillStyle = 'rgba(32, 16, 10, 0.24)';
    ctx.fillRect(x + 2, y + 3, width, height);

    ctx.fillStyle = rug.accentColor;
    for (let ty = y + 4; ty < y + height - 4; ty += 8) {
      ctx.fillRect(x - 6, ty, 6, 4);
      ctx.fillRect(x + width, ty, 6, 4);
    }

    ctx.fillStyle = rug.primaryColor;
    ctx.fillRect(x, y, width, height);

    ctx.fillStyle = rug.borderColor;
    ctx.fillRect(x, y, width, 6);
    ctx.fillRect(x, y + height - 6, width, 6);
    ctx.fillRect(x, y, 6, height);
    ctx.fillRect(x + width - 6, y, 6, height);

    ctx.fillStyle = rug.accentColor;
    ctx.fillRect(x + 12, y + 12, width - 24, 3);
    ctx.fillRect(x + 12, y + height - 15, width - 24, 3);
    ctx.fillRect(x + 12, y + 12, 3, height - 24);
    ctx.fillRect(x + width - 15, y + 12, 3, height - 24);

    // Inner medallion motif on large rugs
    if (width >= 280 && height >= 200) {
      const cx = x + Math.floor(width / 2);
      const cy = y + Math.floor(height / 2);
      ctx.fillStyle = 'rgba(255, 224, 164, 0.14)';
      ctx.fillRect(cx - 56, cy - 36, 112, 72);
      ctx.strokeStyle = 'rgba(242, 200, 118, 0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 48, cy - 28, 96, 56);
    }

    ctx.fillStyle = 'rgba(255, 240, 214, 0.08)';
    for (let ry = y + 24; ry < y + height - 24; ry += 16) {
      for (let rx = x + 24; rx < x + width - 24; rx += 16) {
        ctx.fillRect(rx + 4, ry, 4, 4);
        ctx.fillRect(rx, ry + 4, 4, 4);
        ctx.fillRect(rx + 8, ry + 4, 4, 4);
        ctx.fillRect(rx + 4, ry + 8, 4, 4);
      }
    }
  }

  // 3. Top wall (striped cream plaster + oak wainscoting + crown molding)
  ctx.fillStyle = '#e7d5be';
  ctx.fillRect(TILE_SIZE, 10, WORLD_WIDTH - TILE_SIZE * 2, 54);
  ctx.fillStyle = 'rgba(186, 152, 118, 0.26)';
  for (let wx = TILE_SIZE; wx < WORLD_WIDTH - TILE_SIZE; wx += 16) {
    ctx.fillRect(wx, 10, 4, 54);
  }
  ctx.fillStyle = '#472a1d';
  ctx.fillRect(0, 0, WORLD_WIDTH, 12);
  ctx.fillStyle = '#6c432d';
  ctx.fillRect(TILE_SIZE, 10, WORLD_WIDTH - TILE_SIZE * 2, 4);

  ctx.fillStyle = '#754930';
  ctx.fillRect(TILE_SIZE, 64, WORLD_WIDTH - TILE_SIZE * 2, 32);
  ctx.fillStyle = '#925e3f';
  ctx.fillRect(TILE_SIZE, 62, WORLD_WIDTH - TILE_SIZE * 2, 4);
  for (let px = TILE_SIZE + 8; px < WORLD_WIDTH - TILE_SIZE - 8; px += 48) {
    const pw = Math.min(36, WORLD_WIDTH - TILE_SIZE - 8 - px);
    if (pw > 10) {
      ctx.fillStyle = '#5e3924';
      ctx.fillRect(px, 70, pw, 18);
      ctx.fillStyle = '#855337';
      ctx.fillRect(px + 2, 72, pw - 4, 14);
    }
  }
  ctx.fillStyle = '#3d2216';
  ctx.fillRect(TILE_SIZE, 92, WORLD_WIDTH - TILE_SIZE * 2, 4);

  // 4. Side & bottom walls
  const drawWallBorder = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#3a2218';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#5a3625';
    ctx.fillRect(x + 4, y + 4, Math.max(0, w - 8), Math.max(0, h - 8));
  };
  drawWallBorder(0, 0, TILE_SIZE, WORLD_HEIGHT);
  drawWallBorder(WORLD_WIDTH - TILE_SIZE, 0, TILE_SIZE, WORLD_HEIGHT);
  drawWallBorder(0, WORLD_HEIGHT - TILE_SIZE, WORLD_WIDTH, TILE_SIZE);

  ctx.fillStyle = '#8a593b';
  ctx.fillRect(TILE_SIZE - 4, TILE_SIZE * 3 - 4, 4, WORLD_HEIGHT - TILE_SIZE * 4 + 4);
  ctx.fillRect(WORLD_WIDTH - TILE_SIZE, TILE_SIZE * 3 - 4, 4, WORLD_HEIGHT - TILE_SIZE * 4 + 4);
  ctx.fillRect(TILE_SIZE - 4, WORLD_HEIGHT - TILE_SIZE, WORLD_WIDTH - TILE_SIZE * 2 + 8, 4);

  // Centered southern doorway threshold mat (dynamically aligned to WORLD_WIDTH)
  const doorW = 148;
  const doorX = Math.floor((WORLD_WIDTH - doorW) * 0.5);
  ctx.fillStyle = '#251712';
  ctx.fillRect(doorX, WORLD_HEIGHT - TILE_SIZE, doorW, 14);
  ctx.fillStyle = '#b98249';
  ctx.fillRect(doorX - 4, WORLD_HEIGHT - TILE_SIZE - 2, doorW + 8, 4);
  // Subtle doormat weave inside threshold
  ctx.fillStyle = '#75442b';
  ctx.fillRect(doorX + 12, WORLD_HEIGHT - TILE_SIZE - 30, doorW - 24, 24);
  ctx.fillStyle = '#b07b49';
  ctx.fillRect(doorX + 16, WORLD_HEIGHT - TILE_SIZE - 26, doorW - 32, 16);

  // 5. Mullion sunset windows
  for (const win of windows) {
    ctx.fillStyle = '#4c2d1f';
    ctx.fillRect(win.x - 4, win.y - 4, win.width + 8, win.height + 10);
    const sky = ctx.createLinearGradient(0, win.y, 0, win.y + win.height);
    sky.addColorStop(0, '#44527a');
    sky.addColorStop(0.55, '#c98268');
    sky.addColorStop(1, '#f4c77b');
    ctx.fillStyle = sky;
    ctx.fillRect(win.x, win.y, win.width, win.height);
    ctx.fillStyle = '#4e3c57';
    ctx.fillRect(win.x, win.y + win.height - 16, win.width, 16);
    ctx.fillRect(win.x + 12, win.y + win.height - 22, 34, 8);
    ctx.fillRect(win.x + 62, win.y + win.height - 20, 28, 6);
    ctx.fillStyle = '#fff3c4';
    ctx.fillRect(win.x + 16, win.y + 8, 2, 2);
    ctx.fillRect(win.x + 48, win.y + 14, 2, 2);
    ctx.fillRect(win.x + 84, win.y + 9, 2, 2);
    // Mullions
    ctx.fillStyle = '#6c422c';
    ctx.fillRect(win.x + Math.floor(win.width / 2) - 2, win.y, 4, win.height);
    ctx.fillRect(win.x, win.y + Math.floor(win.height / 2) - 2, win.width, 4);
    // Sill
    ctx.fillStyle = '#9c6744';
    ctx.fillRect(win.x - 6, win.y + win.height, win.width + 12, 6);
    // Curtains
    ctx.fillStyle = 'rgba(248, 232, 208, 0.88)';
    ctx.fillRect(win.x, win.y, 13, win.height);
    ctx.fillRect(win.x + win.width - 13, win.y, 13, win.height);
    ctx.fillStyle = 'rgba(215, 185, 152, 0.72)';
    ctx.fillRect(win.x + 4, win.y, 2, win.height);
    ctx.fillRect(win.x + win.width - 7, win.y, 2, win.height);
  }

  // 6. Framed wall art
  for (const art of framedArt) {
    ctx.fillStyle = '#4f3020';
    ctx.fillRect(art.x - 3, art.y - 3, art.width + 6, art.height + 6);
    ctx.fillStyle = '#c89b54';
    ctx.fillRect(art.x - 1, art.y - 1, art.width + 2, art.height + 2);
    if (art.variant === 0) {
      ctx.fillStyle = '#8cb4c2';
      ctx.fillRect(art.x, art.y, art.width, art.height);
      ctx.fillStyle = '#f2c979';
      ctx.fillRect(art.x + art.width - 16, art.y + 6, 8, 8);
      ctx.fillStyle = '#5a825b';
      ctx.fillRect(art.x, art.y + 20, art.width, art.height - 20);
    } else if (art.variant === 1) {
      ctx.fillStyle = '#f5e6d2';
      ctx.fillRect(art.x, art.y, art.width, art.height);
      ctx.fillStyle = '#d15a4d';
      ctx.fillRect(art.x + 8, art.y + 10, 10, 16);
      ctx.fillStyle = '#477b93';
      ctx.fillRect(art.x + 22, art.y + 8, 12, 18);
      ctx.fillStyle = '#e5aa46';
      ctx.fillRect(art.x + 36, art.y + 14, 10, 12);
    } else {
      ctx.fillStyle = '#364559';
      ctx.fillRect(art.x, art.y, art.width, art.height);
      ctx.fillStyle = '#e8b95b';
      ctx.fillRect(art.x + 10, art.y + 10, art.width - 20, 14);
      ctx.fillStyle = '#9c403c';
      ctx.fillRect(art.x + 14, art.y + 14, art.width - 28, 6);
    }
  }

  // 7. Festive "HAPPY BIRTHDAY" pixel banner centered above the north hearth
  const bannerW = 248;
  const bannerH = 26;
  const bannerX = Math.floor((WORLD_WIDTH - bannerW) * 0.5);
  const bannerY = 12;
  ctx.fillStyle = '#3b2116';
  ctx.fillRect(bannerX - 4, bannerY - 2, bannerW + 8, bannerH + 4);
  ctx.fillStyle = '#b93f3b';
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);
  ctx.fillStyle = '#f2c14e';
  ctx.fillRect(bannerX, bannerY, bannerW, 2);
  ctx.fillRect(bannerX, bannerY + bannerH - 2, bannerW, 2);
  ctx.font = '700 13px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff3cf';
  ctx.fillText('HAPPY BIRTHDAY', WORLD_WIDTH * 0.5, bannerY + bannerH * 0.5 + 1);

  // Subtle floor corner plaques so all 5 party zones are readable at a glance
  ctx.font = '700 10px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels: Array<{ x: number; y: number; text: string; bg: string; fg: string }> = [
    { x: 204, y: 334, text: 'DJ CORNER', bg: 'rgba(30, 18, 44, 0.72)', fg: '#e5cffc' },
    { x: 1336, y: 142, text: 'BALLOON AREA', bg: 'rgba(58, 28, 40, 0.72)', fg: '#ffdfec' },
    { x: 800, y: 572, text: 'CAKE AREA', bg: 'rgba(72, 26, 24, 0.72)', fg: '#ffe5a3' },
    { x: 242, y: 722, text: 'SOCIAL AREA', bg: 'rgba(28, 52, 46, 0.72)', fg: '#d4f2ea' },
    { x: 1360, y: 856, text: 'GIFT CORNER', bg: 'rgba(32, 44, 56, 0.72)', fg: '#ffe7b3' },
  ];
  for (const label of labels) {
    const tw = Math.ceil(ctx.measureText(label.text).width + 14);
    ctx.fillStyle = label.bg;
    ctx.fillRect(Math.round(label.x - tw * 0.5), label.y - 8, tw, 16);
    ctx.fillStyle = label.fg;
    ctx.fillText(label.text, label.x, label.y + 0.5);
  }

  return canvas;
}

/**
 * Draws handcrafted pixel-art furniture props directly to the Canvas 2D context.
 */
export function drawFurnitureProp(ctx: CanvasRenderingContext2D, prop: FurnitureProp): void {
  const { x, y, width, height } = prop.rect;

  // Grounded contact shadow beneath furniture
  ctx.fillStyle = 'rgba(28, 14, 8, 0.28)';
  ctx.fillRect(x + 4, y + height - 8, width - 6, 10);

  switch (prop.kind) {
    case 'fireplace': {
      // Chimney masonry
      ctx.fillStyle = '#5e3c33';
      ctx.fillRect(x + 12, y - 22, width - 24, height + 6);
      // Warm brick pattern
      const bricks = ['#824b3c', '#925745', '#734235'];
      for (let by = y - 16; by < y + height - 18; by += 10) {
        const offset = (Math.floor(by / 10) % 2) * 10;
        for (let bx = x + 16 - offset; bx < x + width - 20; bx += 22) {
          const drawX = Math.max(x + 16, bx);
          const w = Math.min(20, x + width - 16 - drawX);
          if (w > 2) {
            ctx.fillStyle = bricks[(bx + by) % bricks.length];
            ctx.fillRect(drawX, by, w, 8);
          }
        }
      }
      // Side brick pilasters
      ctx.fillStyle = '#6c3e32';
      ctx.fillRect(x + 4, y + 48, 28, height - 52);
      ctx.fillRect(x + width - 32, y + 48, 28, height - 52);
      // Raised stone hearth
      ctx.fillStyle = '#6e6560';
      ctx.fillRect(x, y + height - 16, width, 16);
      ctx.fillStyle = '#928882';
      ctx.fillRect(x + 4, y + height - 14, width - 8, 10);
      // Firebox cavity
      ctx.fillStyle = '#231410';
      ctx.fillRect(x + 34, y + 58, width - 68, 44);
      // Stacked oak logs
      ctx.fillStyle = '#59331e';
      ctx.fillRect(x + 46, y + 88, 68, 10);
      ctx.fillStyle = '#75462b';
      ctx.fillRect(x + 54, y + 82, 52, 8);
      // Carved oak mantle shelf
      ctx.fillStyle = '#4c2a19';
      ctx.fillRect(x - 4, y + 42, width + 8, 14);
      ctx.fillStyle = '#7c4c30';
      ctx.fillRect(x, y + 44, width, 8);
      // Mantle garland & brass candlesticks
      ctx.fillStyle = '#3b7346';
      ctx.fillRect(x + 12, y + 52, width - 24, 6);
      ctx.fillStyle = '#d94e4e';
      ctx.fillRect(x + 28, y + 54, 4, 4);
      ctx.fillRect(x + 80, y + 55, 4, 4);
      ctx.fillRect(x + 128, y + 54, 4, 4);
      ctx.fillStyle = '#d9a44b';
      ctx.fillRect(x + 18, y + 32, 6, 12);
      ctx.fillRect(x + width - 24, y + 32, 6, 12);
      ctx.fillStyle = '#fff5dc';
      ctx.fillRect(x + 19, y + 24, 4, 9);
      ctx.fillRect(x + width - 23, y + 24, 4, 9);
      break;
    }

    case 'grandfather_clock': {
      ctx.fillStyle = '#3b2014';
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = '#6c3e26';
      ctx.fillRect(x + 4, y + 6, width - 8, height - 10);
      // Crown pediment
      ctx.fillStyle = '#875133';
      ctx.fillRect(x - 2, y + 4, width + 4, 8);
      // Clock face
      ctx.fillStyle = '#d9aa4e';
      ctx.fillRect(x + 8, y + 16, width - 16, 26);
      ctx.fillStyle = '#f8eed8';
      ctx.fillRect(x + 11, y + 19, width - 22, 20);
      // Hands
      ctx.fillStyle = '#241813';
      ctx.fillRect(x + Math.floor(width / 2) - 1, y + 22, 2, 8);
      ctx.fillRect(x + Math.floor(width / 2), y + 28, 7, 2);
      // Glass pendulum cabinet
      ctx.fillStyle = '#261813';
      ctx.fillRect(x + 11, y + 48, width - 22, 42);
      ctx.fillStyle = 'rgba(180, 210, 224, 0.16)';
      ctx.fillRect(x + 12, y + 50, 6, 36);
      break;
    }

    case 'mini_bar': {
      // Back dark mahogany cabinet framing
      ctx.fillStyle = '#2d160e';
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = '#532b1b';
      ctx.fillRect(x + 3, y + 3, width - 6, height - 6);

      // Warm amber/teal backlit recessed bottle wall
      ctx.fillStyle = '#1b1116';
      ctx.fillRect(x + 7, y + 16, width - 14, 48);
      ctx.fillStyle = 'rgba(255, 198, 108, 0.18)';
      ctx.fillRect(x + 8, y + 17, width - 16, 22);
      ctx.fillStyle = 'rgba(84, 218, 214, 0.15)';
      ctx.fillRect(x + 8, y + 40, width - 16, 23);

      // Mini neon "BAR" header plaque
      ctx.fillStyle = '#180d14';
      ctx.fillRect(x + 38, y + 5, 42, 10);
      ctx.strokeStyle = '#ff7ab8';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 38.5, y + 5.5, 41, 9);
      ctx.fillStyle = '#ffd1ea';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BAR', x + width * 0.5, y + 10.5);

      // Upper & lower backlit shelves packed with colorful pixel bottles
      const topBottles = ['#f2a65a', '#5ec7e8', '#d9536f', '#66c97a', '#c48ad1', '#f5d76e', '#e86f51', '#7fd1c8'];
      const drawBottleRow = (rowY: number, seedOffset: number) => {
        ctx.fillStyle = '#78442a';
        ctx.fillRect(x + 7, rowY + 18, width - 14, 4);
        ctx.fillStyle = '#c9935b';
        ctx.fillRect(x + 7, rowY + 18, width - 14, 1);
        for (let i = 0; i < 8; i++) {
          const bx = x + 11 + i * 12;
          const bh = 11 + ((i * 3 + seedOffset) % 5);
          const col = topBottles[(i + seedOffset) % topBottles.length];
          ctx.fillStyle = col;
          ctx.fillRect(bx, rowY + 18 - bh, 7, bh);
          ctx.fillRect(bx + 2, rowY + 18 - bh - 4, 3, 4);
          // Cap + white glass glint
          ctx.fillStyle = '#ffe9b8';
          ctx.fillRect(bx + 2, rowY + 18 - bh - 5, 3, 1);
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.fillRect(bx + 1, rowY + 18 - bh + 2, 1, Math.max(2, bh - 4));
          ctx.fillStyle = 'rgba(255,248,230,0.8)';
          ctx.fillRect(bx + 1, rowY + 18 - 6, 5, 3);
        }
      };
      drawBottleRow(y + 18, 0);
      drawBottleRow(y + 41, 3);

      // Front wooden bar counter top with bevel & glossy brass foot rail
      ctx.fillStyle = '#3b1e12';
      ctx.fillRect(x - 2, y + 63, width + 4, 43);
      ctx.fillStyle = '#8d5333';
      ctx.fillRect(x - 3, y + 62, width + 6, 12);
      ctx.fillStyle = '#c07e4e';
      ctx.fillRect(x - 2, y + 63, width + 4, 3);
      // Recessed front wainscot panels
      for (let i = 0; i < 3; i++) {
        const px = x + 6 + i * 36;
        ctx.fillStyle = '#4e2918';
        ctx.fillRect(px, y + 78, 30, 20);
        ctx.strokeStyle = '#734129';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, y + 78.5, 29, 19);
      }
      // Subtle glowing teal LED under-counter strip
      ctx.fillStyle = 'rgba(94, 234, 212, 0.55)';
      ctx.fillRect(x + 2, y + 74, width - 4, 2);
      // Brass foot rail
      ctx.fillStyle = '#d9ad52';
      ctx.fillRect(x + 6, y + 100, width - 12, 3);
      ctx.fillStyle = '#fff0b3';
      ctx.fillRect(x + 8, y + 100, width - 16, 1);

      // Props on bar top: silver cocktail shaker, ice bucket, and glasses
      ctx.fillStyle = '#cdd6e0';
      ctx.fillRect(x + 14, y + 54, 7, 13);
      ctx.fillStyle = '#eef4fa';
      ctx.fillRect(x + 15, y + 53, 5, 2);
      ctx.fillRect(x + 16, y + 56, 2, 8);
      // Ice bucket
      ctx.fillStyle = '#b9c6d4';
      ctx.fillRect(x + 30, y + 58, 12, 10);
      ctx.fillStyle = '#e6f7ff';
      ctx.fillRect(x + 31, y + 56, 10, 3);
      // Glasses & smoking tray
      ctx.fillStyle = 'rgba(180, 235, 255, 0.72)';
      ctx.fillRect(x + 76, y + 60, 5, 7);
      ctx.fillRect(x + 85, y + 59, 5, 8);
      ctx.fillStyle = '#ff99b8';
      ctx.fillRect(x + 86, y + 62, 3, 4);
      // Little ceramic ashtray + smoke stick
      ctx.fillStyle = '#d9d2cb';
      ctx.fillRect(x + 96, y + 63, 10, 4);
      ctx.fillStyle = '#f5f0ea';
      ctx.fillRect(x + 98, y + 62, 6, 1);
      ctx.fillStyle = '#ff6b35';
      ctx.fillRect(x + 103, y + 62, 2, 1);
      break;
    }

    case 'waitress_counter': {
      // Soft floor contact shadow
      ctx.fillStyle = 'rgba(20, 10, 6, 0.34)';
      ctx.fillRect(x + 2, y + height - 2, width - 4, 5);

      // Rear mahogany service rail & warm brass shelf brackets
      ctx.fillStyle = '#2d150c';
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = '#5a2f1c';
      ctx.fillRect(x + 2, y + 2, width - 4, height - 4);

      // Recessed cream-tiled pass-through backsplash
      ctx.fillStyle = '#f2e6d4';
      ctx.fillRect(x + 5, y + 14, width - 10, 22);
      ctx.fillStyle = '#e0cfb7';
      for (let tx = x + 5; tx < x + width - 5; tx += 9) {
        ctx.fillRect(tx, y + 14, 1, 22);
      }
      ctx.fillRect(x + 5, y + 24, width - 10, 1);

      // Chalkboard sign plaque: "SNACKS" / "SERVICE"
      ctx.fillStyle = '#1b2421';
      ctx.fillRect(x + 18, y + 3, width - 36, 11);
      ctx.strokeStyle = '#d9ad52';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 18.5, y + 3.5, width - 37, 10);
      ctx.fillStyle = '#fff0b8';
      ctx.font = 'bold 6.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FOOD & SNACKS', x + width * 0.5, y + 8.8);

      // Countertop ledge with bevel
      ctx.fillStyle = '#3b1c10';
      ctx.fillRect(x - 2, y + 34, width + 4, 34);
      ctx.fillStyle = '#995c38';
      ctx.fillRect(x - 3, y + 31, width + 6, 10);
      ctx.fillStyle = '#d49461';
      ctx.fillRect(x - 2, y + 32, width + 4, 2);

      // Under-counter warm amber LED strip
      ctx.fillStyle = 'rgba(255, 212, 128, 0.58)';
      ctx.fillRect(x + 2, y + 41, width - 4, 2);

      // Wainscot front cabinet panels & brass knobs
      for (let i = 0; i < 3; i++) {
        const px = x + 6 + i * 30;
        ctx.fillStyle = '#4e2817';
        ctx.fillRect(px, y + 46, 26, 17);
        ctx.strokeStyle = '#7c452b';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, y + 46.5, 25, 16);
        ctx.fillStyle = '#e6be6a';
        ctx.fillRect(px + 12, y + 53, 2, 2);
      }

      // Brass foot rail
      ctx.fillStyle = '#d9ad52';
      ctx.fillRect(x + 6, y + height - 4, width - 12, 2);

      // Counter props: silver dinner cloche, warm snack platter, napkin holder, tiny herb pot
      // 1) Platter of golden samosas/fries (left)
      ctx.fillStyle = '#e6c57a';
      ctx.fillRect(x + 8, y + 29, 20, 4);
      ctx.fillStyle = '#d98a38';
      ctx.fillRect(x + 10, y + 25, 5, 4);
      ctx.fillRect(x + 16, y + 24, 5, 5);
      ctx.fillRect(x + 22, y + 26, 4, 3);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(x + 11, y + 25, 2, 1);
      ctx.fillRect(x + 17, y + 24, 2, 1);

      // 2) Covered silver dinner cloche (center)
      ctx.fillStyle = '#b9c6d4';
      ctx.fillRect(x + 36, y + 29, 22, 4);
      ctx.fillStyle = '#dce5ef';
      ctx.beginPath();
      ctx.arc(x + 47, y + 29, 9, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 41, y + 23, 3, 4);
      // Little gold knob on cloche
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(x + 46, y + 18, 2, 2);

      // 3) Stack of cream napkins + menu card (right)
      ctx.fillStyle = '#fff6e8';
      ctx.fillRect(x + 64, y + 26, 10, 7);
      ctx.fillStyle = '#d94e67';
      ctx.fillRect(x + 64, y + 29, 10, 1);

      // 4) Mini basil/mint garnish pot (far right)
      ctx.fillStyle = '#a85a3a';
      ctx.fillRect(x + 79, y + 27, 9, 6);
      ctx.fillStyle = '#4f9c58';
      ctx.fillRect(x + 78, y + 23, 5, 4);
      ctx.fillRect(x + 83, y + 22, 5, 5);
      ctx.fillStyle = '#7ad17b';
      ctx.fillRect(x + 80, y + 22, 3, 2);

      // 5) Mini bell on front right edge
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(x + 86, y + 32, 6, 3);
      ctx.fillStyle = '#fff4c2';
      ctx.fillRect(x + 88, y + 31, 2, 1);
      break;
    }

    case 'toilet': {
      // Checkered ceramic tile bathroom floor pad
      const tileSize = 10;
      const floorX = x;
      const floorY = y + 8;
      const floorW = width - 4;
      const floorH = height - 8;
      for (let ty = 0; ty < floorH; ty += tileSize) {
        for (let tx = 0; tx < floorW; tx += tileSize) {
          const isEven = (Math.floor(tx / tileSize) + Math.floor(ty / tileSize)) % 2 === 0;
          ctx.fillStyle = isEven ? '#e3f1f5' : '#bdd8e2';
          ctx.fillRect(
            floorX + tx,
            floorY + ty,
            Math.min(tileSize, floorW - tx),
            Math.min(tileSize, floorH - ty),
          );
        }
      }
      ctx.strokeStyle = '#6c8b99';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(floorX + 0.5, floorY + 0.5, floorW - 1, floorH - 1);

      // Cute bath mat in front of the toilet bowl
      ctx.fillStyle = '#4e9aa6';
      ctx.fillRect(x + 62, y + 26, 20, 38);
      ctx.fillStyle = '#73bcc7';
      ctx.fillRect(x + 64, y + 29, 16, 32);
      ctx.fillStyle = '#d8f4f8';
      ctx.fillRect(x + 66, y + 31, 12, 2);
      ctx.fillRect(x + 66, y + 57, 12, 2);

      // Low north privacy partition wall + tiny WC plaque
      ctx.fillStyle = '#3b2419';
      ctx.fillRect(x, y, width - 16, 12);
      ctx.fillStyle = '#7a523b';
      ctx.fillRect(x + 2, y + 2, width - 20, 7);
      ctx.fillStyle = '#b48768';
      ctx.fillRect(x + 2, y + 2, width - 20, 2);
      // WC plaque
      ctx.fillStyle = '#1f5d6b';
      ctx.fillRect(x + 30, y + 1, 20, 9);
      ctx.fillStyle = '#e8fbff';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WC', x + 40, y + 6);

      // Short south divider wing for stall look
      ctx.fillStyle = '#3b2419';
      ctx.fillRect(x, y + height - 10, 42, 10);
      ctx.fillStyle = '#7a523b';
      ctx.fillRect(x + 2, y + height - 8, 38, 6);

      // Toilet paper roll mounted on north partition
      ctx.fillStyle = '#9aa8b2';
      ctx.fillRect(x + 42, y + 12, 2, 4);
      ctx.fillRect(x + 54, y + 12, 2, 4);
      ctx.fillStyle = '#fcfaf5';
      ctx.fillRect(x + 44, y + 12, 10, 7);
      ctx.fillStyle = '#d9d2c7';
      ctx.fillRect(x + 44, y + 17, 10, 2);
      ctx.fillStyle = '#ece6dc';
      ctx.fillRect(x + 45, y + 19, 6, 4);

      // Little red plunger in back corner
      ctx.fillStyle = '#8b5a2b';
      ctx.fillRect(x + 12, y + 58, 3, 14);
      ctx.fillStyle = '#b84239';
      ctx.fillRect(x + 9, y + 68, 9, 5);
      ctx.fillStyle = '#8c2d26';
      ctx.fillRect(x + 8, y + 72, 11, 2);

      // Porcelain cistern tank mounted flush against west wall
      ctx.fillStyle = '#6f8591';
      ctx.fillRect(x + 5, y + 19, 22, 42);
      ctx.fillStyle = '#f5fafc';
      ctx.fillRect(x + 6, y + 20, 20, 38);
      ctx.fillStyle = '#d8e8ef';
      ctx.fillRect(x + 6, y + 52, 20, 6);
      // Tank lid bevel
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 7, y + 21, 18, 3);
      // Chrome flush lever handle
      ctx.fillStyle = '#8fa4b0';
      ctx.fillRect(x + 22, y + 25, 5, 3);
      ctx.fillStyle = '#eef7fc';
      ctx.fillRect(x + 24, y + 24, 4, 2);

      // Porcelain bowl pedestal & oval seat rim
      ctx.fillStyle = 'rgba(20, 35, 45, 0.25)';
      ctx.beginPath();
      ctx.ellipse(x + 43, y + 43, 18, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#6f8591';
      ctx.beginPath();
      ctx.ellipse(x + 42, y + 40, 18, 15, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f7fbfd';
      ctx.beginPath();
      ctx.ellipse(x + 42, y + 39, 17, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Seat ring highlight
      ctx.fillStyle = '#e5f0f5';
      ctx.beginPath();
      ctx.ellipse(x + 43, y + 39, 13, 10.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Inner bowl water
      ctx.fillStyle = '#68bdd6';
      ctx.beginPath();
      ctx.ellipse(x + 43, y + 39, 10, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a8e4f5';
      ctx.beginPath();
      ctx.ellipse(x + 41, y + 37, 5, 3.2, -0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'bookshelf': {
      ctx.fillStyle = '#3a2014';
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = '#6a3e27';
      ctx.fillRect(x + 4, y + 4, width - 8, height - 8);
      // Four shelves packed with colorful pixel books
      const bookColors = ['#b8463e', '#3c6e8f', '#d9a44b', '#4d8258', '#7d5285', '#c97642', '#e8dcc6'];
      for (let shelf = 0; shelf < 4; shelf++) {
        const sy = y + 10 + shelf * 22;
        ctx.fillStyle = '#2e1910';
        ctx.fillRect(x + 8, sy, width - 16, 17);
        let bx = x + 10;
        let idx = shelf * 5;
        while (bx < x + width - 18) {
          const bw = 5 + ((idx * 3) % 4);
          const bh = 11 + ((idx * 7) % 6);
          ctx.fillStyle = bookColors[idx % bookColors.length];
          ctx.fillRect(bx, sy + 17 - bh, bw, bh);
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(bx + 1, sy + 17 - bh + 2, bw - 2, 1);
          bx += bw + 1;
          idx++;
        }
        ctx.fillStyle = '#8b5739';
        ctx.fillRect(x + 6, sy + 17, width - 12, 4);
      }
      break;
    }

    case 'banquet_table': {
      ctx.fillStyle = '#3d2216';
      ctx.fillRect(x + 12, y + height - 20, 14, 20);
      ctx.fillRect(x + width - 26, y + height - 20, 14, 20);
      ctx.fillRect(x + Math.floor(width / 2) - 7, y + height - 18, 14, 18);

      ctx.fillStyle = '#4d2b1c';
      ctx.fillRect(x, y, width, height - 14);
      ctx.fillStyle = '#f6ecdc';
      ctx.fillRect(x + 2, y + 2, width - 4, height - 24);
      ctx.fillStyle = '#e4d3ba';
      ctx.fillRect(x + 2, y + height - 26, width - 4, 16);
      ctx.fillStyle = '#cbb396';
      for (let hx = x + 6; hx < x + width - 8; hx += 12) {
        ctx.fillRect(hx, y + height - 12, 8, 4);
      }

      // Burgundy & gold center runner
      ctx.fillStyle = '#9e3b38';
      ctx.fillRect(x + 16, y + 24, width - 32, 34);
      ctx.fillStyle = '#d9a44b';
      ctx.fillRect(x + 16, y + 24, width - 32, 3);
      ctx.fillRect(x + 16, y + 55, width - 32, 3);

      // Porcelain plates & napkins for 4 pairs
      const plateXs = [x + 54, x + 162, x + 274, x + 384];
      for (const px of plateXs) {
        ctx.fillStyle = '#ded2c0';
        ctx.fillRect(px - 10, y + 7, 20, 13);
        ctx.fillStyle = '#fff9f0';
        ctx.fillRect(px - 8, y + 8, 16, 11);
        ctx.fillStyle = '#ded2c0';
        ctx.fillRect(px - 10, y + 63, 20, 13);
        ctx.fillStyle = '#fff9f0';
        ctx.fillRect(px - 8, y + 64, 16, 11);
        ctx.fillStyle = '#c85a4b';
        ctx.fillRect(px + 13, y + 9, 6, 9);
        ctx.fillRect(px + 13, y + 65, 6, 9);
      }

      // End plates
      ctx.fillStyle = '#fff9f0';
      ctx.fillRect(x + 12, y + 32, 12, 18);
      ctx.fillRect(x + width - 24, y + 32, 12, 18);

      // Twin brass candlesticks (flames drawn dynamically in Renderer)
      for (const cx of [x + 108, x + width - 116]) {
        ctx.fillStyle = '#b9862d';
        ctx.fillRect(cx, y + 38, 10, 8);
        ctx.fillStyle = '#e5bc61';
        ctx.fillRect(cx + 3, y + 28, 4, 12);
        ctx.fillStyle = '#fff7e0';
        ctx.fillRect(cx + 3, y + 20, 4, 9);
      }

      // Lush central wildflower centerpiece
      const vx = x + Math.floor(width / 2) - 12;
      const vy = y + 26;
      ctx.fillStyle = '#3b6d7c';
      ctx.fillRect(vx + 4, vy + 14, 16, 12);
      ctx.fillStyle = '#5c93a3';
      ctx.fillRect(vx + 6, vy + 16, 4, 6);
      ctx.fillStyle = '#477e4e';
      ctx.fillRect(vx, vy + 4, 24, 12);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(vx + 3, vy + 1, 6, 6);
      ctx.fillRect(vx + 16, vy + 5, 5, 5);
      ctx.fillStyle = '#e56b6f';
      ctx.fillRect(vx + 10, vy - 1, 6, 6);
      ctx.fillStyle = '#fff2d8';
      ctx.fillRect(vx + 4, vy + 9, 4, 4);
      break;
    }

    case 'chair_north':
    case 'chair_south':
    case 'chair_west':
    case 'chair_east': {
      ctx.fillStyle = '#3b2216';
      ctx.fillRect(x + 4, y + height - 10, 6, 10);
      ctx.fillRect(x + width - 10, y + height - 10, 6, 10);
      ctx.fillStyle = '#5a3622';
      ctx.fillRect(x + 2, y + 12, width - 4, 20);
      ctx.fillStyle = '#9e443c';
      ctx.fillRect(x + 5, y + 15, width - 10, 14);
      ctx.fillStyle = '#bc5950';
      ctx.fillRect(x + 7, y + 17, width - 14, 6);
      ctx.fillStyle = '#6c422a';
      if (prop.kind === 'chair_north') {
        ctx.fillRect(x + 2, y, width - 4, 14);
        ctx.fillStyle = '#8b5739';
        ctx.fillRect(x + 6, y + 3, 4, 10);
        ctx.fillRect(x + width - 10, y + 3, 4, 10);
      } else if (prop.kind === 'chair_south') {
        ctx.fillRect(x + 2, y + height - 18, width - 4, 12);
        ctx.fillStyle = '#8b5739';
        ctx.fillRect(x + 5, y + height - 16, width - 10, 4);
      } else if (prop.kind === 'chair_west') {
        ctx.fillRect(x, y + 6, 10, height - 16);
      } else {
        ctx.fillRect(x + width - 10, y + 6, 10, height - 16);
      }
      break;
    }

    case 'sideboard_table': {
      ctx.fillStyle = '#3b2115';
      ctx.fillRect(x, y + 8, width, height - 8);
      ctx.fillStyle = '#6c4129';
      ctx.fillRect(x + 3, y + 20, width - 6, height - 24);
      const doorW = Math.floor((width - 24) / 4);
      for (let i = 0; i < 4; i++) {
        const dx = x + 6 + i * (doorW + 4);
        ctx.fillStyle = '#53301f';
        ctx.fillRect(dx, y + 24, doorW, 30);
        ctx.fillStyle = '#e5b858';
        ctx.fillRect(dx + doorW - 8, y + 36, 4, 4);
      }
      ctx.fillStyle = '#8d5939';
      ctx.fillRect(x - 2, y + 4, width + 4, 18);
      ctx.fillStyle = '#efe3cf';
      ctx.fillRect(x + 18, y + 6, width - 36, 14);
      ctx.fillStyle = '#86c1c9';
      ctx.fillRect(x + 34, y, 14, 16);
      ctx.fillStyle = '#c8ecf0';
      ctx.fillRect(x + 36, y + 2, 4, 10);
      ctx.fillStyle = '#fff5e4';
      ctx.fillRect(x + 68, y + 4, 10, 10);
      ctx.fillRect(x + 82, y + 4, 10, 10);
      ctx.fillStyle = '#d4a353';
      ctx.fillRect(x + 122, y + 2, 32, 12);
      ctx.fillStyle = '#f7efe1';
      ctx.fillRect(x + 126, y + 4, 24, 8);
      ctx.fillStyle = '#b95c4b';
      ctx.fillRect(x + 168, y + 2, 14, 14);
      break;
    }

    case 'display_console': {
      ctx.fillStyle = '#3b2115';
      ctx.fillRect(x, y + 8, width, height - 8);
      ctx.fillStyle = '#623a25';
      ctx.fillRect(x + 4, y + 22, width - 8, height - 26);
      ctx.fillStyle = '#482818';
      ctx.fillRect(x + 10, y + 28, width - 20, 24);
      ctx.fillStyle = '#8b583a';
      ctx.fillRect(x - 2, y + 4, width + 4, 18);
      ctx.fillStyle = '#d4a24e';
      ctx.fillRect(x + 24, y, 26, 18);
      ctx.fillStyle = '#8db4bf';
      ctx.fillRect(x + 27, y + 3, 20, 12);
      ctx.fillStyle = '#c79238';
      ctx.fillRect(x + 92, y - 2, 18, 18);
      ctx.fillStyle = '#ffe599';
      ctx.fillRect(x + 96, y + 2, 10, 10);
      ctx.fillStyle = '#c97856';
      ctx.fillRect(x + 148, y + 6, 20, 12);
      ctx.fillStyle = '#4b8a55';
      ctx.fillRect(x + 144, y - 1, 28, 9);
      break;
    }

    case 'sofa_lounge': {
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x, y, width, height - 4);
      ctx.fillStyle = '#395e58';
      ctx.fillRect(x + 4, y + 4, width - 8, 22);
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x, y + 18, 14, height - 24);
      ctx.fillRect(x + width - 14, y + 18, 14, height - 24);
      ctx.fillStyle = '#49756d';
      ctx.fillRect(x + 16, y + 24, 62, 28);
      ctx.fillRect(x + 84, y + 24, 62, 28);
      ctx.fillStyle = '#5c8d84';
      ctx.fillRect(x + 18, y + 26, 58, 8);
      ctx.fillRect(x + 86, y + 26, 58, 8);
      ctx.fillStyle = '#e0a94f';
      ctx.fillRect(x + 20, y + 14, 24, 18);
      ctx.fillStyle = '#c9564b';
      ctx.fillRect(x + width - 44, y + 14, 24, 18);
      break;
    }

    case 'tv_sofa_north': {
      // Plush emerald-teal single sofa facing DOWN toward the bottle table
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x, y, width, height - 4);
      ctx.fillStyle = '#395e58';
      ctx.fillRect(x + 4, y + 4, width - 8, 22);
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x, y + 16, 12, height - 22);
      ctx.fillRect(x + width - 12, y + 16, 12, height - 22);
      ctx.fillStyle = '#49756d';
      ctx.fillRect(x + 12, y + 24, width - 24, 28);
      ctx.fillStyle = '#5f9188';
      ctx.fillRect(x + 14, y + 26, width - 28, 8);
      // Warm gold accent pillow
      ctx.fillStyle = '#e0a94f';
      ctx.fillRect(x + 14, y + 14, 18, 14);
      ctx.fillStyle = '#f2cf78';
      ctx.fillRect(x + 16, y + 16, 10, 6);
      break;
    }

    case 'tv_sofa_south': {
      // Plush emerald-teal single sofa facing UP toward the bottle table (front rail overlaid in Renderer when occupied)
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x, y + 2, width, height - 4);
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x, y + 6, 12, height - 16);
      ctx.fillRect(x + width - 12, y + 6, 12, height - 16);
      // Seat cushion visible from top
      ctx.fillStyle = '#49756d';
      ctx.fillRect(x + 12, y + 6, width - 24, height - 20);
      ctx.fillStyle = '#5f9188';
      ctx.fillRect(x + 14, y + 8, width - 28, 10);
      // Warm coral throw pillow tucked toward armrest
      ctx.fillStyle = '#c9564b';
      ctx.fillRect(x + width - 32, y + 18, 18, 12);
      // Tall bottom backrest facing south toward camera
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x + 2, y + height - 18, width - 4, 16);
      ctx.fillStyle = '#395e58';
      ctx.fillRect(x + 4, y + height - 16, width - 8, 10);
      ctx.fillStyle = '#528078';
      ctx.fillRect(x + 8, y + height - 15, width - 16, 3);
      break;
    }

    case 'tv_sofa_west': {
      // Plush emerald-teal single sofa facing RIGHT toward the bottle table
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x, y, width, height - 4);
      // Left tall backrest
      ctx.fillStyle = '#395e58';
      ctx.fillRect(x + 4, y + 4, 18, height - 12);
      ctx.fillStyle = '#528078';
      ctx.fillRect(x + 6, y + 6, 6, height - 16);
      // Top & bottom wood armrests
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x + 10, y, width - 12, 12);
      ctx.fillRect(x + 10, y + height - 16, width - 12, 12);
      // Seat cushion facing right
      ctx.fillStyle = '#49756d';
      ctx.fillRect(x + 22, y + 12, width - 26, height - 28);
      ctx.fillStyle = '#5f9188';
      ctx.fillRect(x + 24, y + 14, width - 32, 8);
      // Accent pillow
      ctx.fillStyle = '#e0a94f';
      ctx.fillRect(x + 16, y + 14, 14, 16);
      break;
    }

    case 'tv_sofa_east': {
      // Plush emerald-teal single sofa facing LEFT toward the bottle table
      ctx.fillStyle = '#243c38';
      ctx.fillRect(x, y, width, height - 4);
      // Right tall backrest
      ctx.fillStyle = '#395e58';
      ctx.fillRect(x + width - 22, y + 4, 18, height - 12);
      ctx.fillStyle = '#528078';
      ctx.fillRect(x + width - 12, y + 6, 6, height - 16);
      // Top & bottom wood armrests
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x + 2, y, width - 12, 12);
      ctx.fillRect(x + 2, y + height - 16, width - 12, 12);
      // Seat cushion facing left
      ctx.fillStyle = '#49756d';
      ctx.fillRect(x + 4, y + 12, width - 26, height - 28);
      ctx.fillStyle = '#5f9188';
      ctx.fillRect(x + 8, y + 14, width - 32, 8);
      // Accent pillow
      ctx.fillStyle = '#c9564b';
      ctx.fillRect(x + width - 30, y + 32, 14, 16);
      break;
    }

    case 'loveseat_east': {
      ctx.fillStyle = '#31233e';
      ctx.fillRect(x, y, width, height - 4);
      ctx.fillStyle = '#563e69';
      ctx.fillRect(x + 4, y + 4, width - 8, 22);
      ctx.fillStyle = '#6c4128';
      ctx.fillRect(x, y + 18, 14, height - 24);
      ctx.fillRect(x + width - 14, y + 18, 14, height - 24);
      ctx.fillStyle = '#6f5187';
      ctx.fillRect(x + 16, y + 24, 56, 26);
      ctx.fillRect(x + 78, y + 24, 56, 26);
      ctx.fillStyle = '#8b68a3';
      ctx.fillRect(x + 18, y + 26, 52, 8);
      ctx.fillRect(x + 80, y + 26, 52, 8);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(x + 20, y + 14, 22, 16);
      ctx.fillStyle = '#e8d8bf';
      ctx.fillRect(x + width - 42, y + 14, 22, 16);
      break;
    }

    case 'coffee_table': {
      // Contact shadow & walnut legs
      ctx.fillStyle = 'rgba(20, 10, 6, 0.34)';
      ctx.fillRect(x + 4, y + height - 8, width - 8, 8);
      ctx.fillStyle = '#3d2216';
      ctx.fillRect(x + 8, y + height - 14, 9, 14);
      ctx.fillRect(x + width - 17, y + height - 14, 9, 14);
      // Rich walnut tabletop frame
      ctx.fillStyle = '#5f3723';
      ctx.fillRect(x, y, width, height - 10);
      ctx.fillStyle = '#8b5739';
      ctx.fillRect(x + 3, y + 3, width - 6, height - 16);
      // Subtle woodgrain highlight
      ctx.fillStyle = 'rgba(255, 224, 178, 0.14)';
      ctx.fillRect(x + 6, y + 5, width - 12, 4);
      // Cream & gold centerpiece mat where the spinning bottle rests
      const cx = x + width * 0.5;
      const cy = y + 23;
      ctx.fillStyle = '#4a2a1a';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 28, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8d8be';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 26, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#c9973e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 22, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Tiny glass & bowl tucked politely at the far corners
      ctx.fillStyle = '#b9d8db';
      ctx.fillRect(x + 9, y + 7, 7, 7);
      ctx.fillStyle = '#e9f6f7';
      ctx.fillRect(x + 10, y + 8, 2, 4);
      ctx.fillStyle = '#c9564b';
      ctx.fillRect(x + width - 18, y + 7, 9, 7);
      ctx.fillStyle = '#f5d273';
      ctx.fillRect(x + width - 16, y + 8, 5, 3);
      break;
    }

    case 'round_table': {
      // Turned wood pedestal
      ctx.fillStyle = '#3d2216';
      ctx.fillRect(x + Math.floor(width / 2) - 5, y + height - 22, 10, 20);
      ctx.fillRect(x + Math.floor(width / 2) - 14, y + height - 8, 28, 6);
      // Round tabletop & cream doily
      ctx.fillStyle = '#5c3421';
      ctx.beginPath();
      ctx.ellipse(x + width * 0.5, y + 20, width * 0.48, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8c5838';
      ctx.beginPath();
      ctx.ellipse(x + width * 0.5, y + 18, width * 0.44, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4ead7';
      ctx.beginPath();
      ctx.ellipse(x + width * 0.5, y + 18, width * 0.24, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d47c54';
      ctx.fillRect(x + Math.floor(width / 2) - 4, y + 12, 8, 8);
      break;
    }

    case 'bistro_chair': {
      ctx.fillStyle = '#3b2216';
      ctx.fillRect(x + 4, y + height - 10, 5, 10);
      ctx.fillRect(x + width - 9, y + height - 10, 5, 10);
      ctx.fillStyle = '#6c422a';
      ctx.fillRect(x + 2, y + 4, width - 4, 14);
      ctx.fillStyle = '#c4864b';
      ctx.fillRect(x + 4, y + 16, width - 8, 14);
      ctx.fillStyle = '#a8473d';
      ctx.fillRect(x + 6, y + 18, width - 12, 10);
      break;
    }

    case 'armchair': {
      ctx.fillStyle = '#4e231c';
      ctx.fillRect(x, y, width, height - 4);
      ctx.fillStyle = '#99473a';
      ctx.fillRect(x + 6, y + 6, width - 12, 20);
      ctx.fillStyle = '#b45a4c';
      ctx.fillRect(x + 12, y + 24, width - 24, 24);
      ctx.fillStyle = '#6c422a';
      ctx.fillRect(x, y + 18, 10, 32);
      ctx.fillRect(x + width - 10, y + 18, 10, 32);
      ctx.fillStyle = '#e3b254';
      ctx.fillRect(x + 16, y + 18, 22, 14);
      break;
    }

    case 'entry_bench': {
      ctx.fillStyle = '#3b2216';
      ctx.fillRect(x + 8, y + height - 12, 8, 12);
      ctx.fillRect(x + width - 16, y + height - 12, 8, 12);
      ctx.fillStyle = '#6b4027';
      ctx.fillRect(x, y + 8, width, 26);
      ctx.fillStyle = '#99623f';
      ctx.fillRect(x + 4, y + 12, width - 8, 18);
      // Folded woven throw blanket
      ctx.fillStyle = '#3c6e68';
      ctx.fillRect(x + 18, y + 10, 28, 22);
      ctx.fillStyle = '#e5b858';
      ctx.fillRect(x + 18, y + 18, 28, 4);
      break;
    }

    case 'coat_rack': {
      ctx.fillStyle = '#3b2216';
      ctx.fillRect(x + 6, y + height - 10, width - 12, 8);
      ctx.fillStyle = '#6e4228';
      ctx.fillRect(x + 15, y + 12, 6, height - 20);
      // Hanging pegs
      ctx.fillRect(x + 6, y + 18, 24, 4);
      // Draped warm scarf & sun hat
      ctx.fillStyle = '#b94c42';
      ctx.fillRect(x + 8, y + 20, 8, 22);
      ctx.fillStyle = '#e8c27a';
      ctx.fillRect(x + 18, y + 6, 16, 10);
      ctx.fillStyle = '#3f6e62';
      ctx.fillRect(x + 20, y + 10, 12, 3);
      break;
    }

    case 'record_stand': {
      ctx.fillStyle = '#3b2115';
      ctx.fillRect(x, y + 12, width, height - 12);
      ctx.fillStyle = '#73452d';
      ctx.fillRect(x + 4, y + 16, width - 8, height - 20);
      const spines = ['#d95d4c', '#3c7a89', '#e2b150', '#5b8a63', '#f2e6d4', '#8f5f9e'];
      for (let i = 0; i < spines.length; i++) {
        ctx.fillStyle = spines[i];
        ctx.fillRect(x + 10 + i * 7, y + 26, 5, 22);
      }
      ctx.fillStyle = '#4a3222';
      ctx.fillRect(x + 12, y + 8, 44, 10);
      ctx.fillStyle = '#d9a44b';
      ctx.fillRect(x + 30, y, 22, 10);
      ctx.fillRect(x + 38, y - 4, 16, 6);
      break;
    }

    case 'potted_plant': {
      ctx.fillStyle = '#6b3322';
      ctx.fillRect(x + 8, y + 32, 26, 20);
      ctx.fillStyle = '#b95b3c';
      ctx.fillRect(x + 10, y + 34, 22, 16);
      ctx.fillStyle = '#d17251';
      ctx.fillRect(x + 6, y + 28, 30, 6);
      ctx.fillStyle = '#3b261a';
      ctx.fillRect(x + 10, y + 30, 22, 3);
      const darkLeaf = prop.variant === 1 ? '#295745' : '#2c5e34';
      const midLeaf = prop.variant === 1 ? '#3f7d64' : '#468a4d';
      const lightLeaf = prop.variant === 1 ? '#64ab8b' : '#70b86c';
      ctx.fillStyle = darkLeaf;
      ctx.fillRect(x + 6, y + 10, 30, 20);
      ctx.fillRect(x + 12, y + 2, 18, 12);
      ctx.fillStyle = midLeaf;
      ctx.fillRect(x + 2, y + 14, 14, 10);
      ctx.fillRect(x + 26, y + 12, 14, 10);
      ctx.fillRect(x + 10, y + 6, 22, 14);
      ctx.fillStyle = lightLeaf;
      ctx.fillRect(x + 12, y + 8, 8, 6);
      ctx.fillRect(x + 24, y + 14, 8, 4);
      break;
    }

    case 'tall_tree': {
      // Terracotta floor planter
      ctx.fillStyle = '#6b3322';
      ctx.fillRect(x + 10, y + 54, 32, 24);
      ctx.fillStyle = '#bd5e3e';
      ctx.fillRect(x + 12, y + 56, 28, 20);
      ctx.fillStyle = '#d67856';
      ctx.fillRect(x + 8, y + 50, 36, 6);
      // Trunk
      ctx.fillStyle = '#5c3b26';
      ctx.fillRect(x + 22, y + 26, 8, 26);
      // Layered canopy
      ctx.fillStyle = '#245232';
      ctx.fillRect(x + 4, y + 18, 44, 24);
      ctx.fillRect(x + 10, y + 6, 32, 18);
      ctx.fillStyle = '#3d7d4a';
      ctx.fillRect(x + 8, y + 14, 36, 22);
      ctx.fillRect(x + 14, y + 2, 24, 14);
      ctx.fillStyle = '#69b06a';
      ctx.fillRect(x + 12, y + 8, 12, 8);
      ctx.fillRect(x + 28, y + 18, 12, 6);
      break;
    }

    case 'floor_lamp': {
      ctx.fillStyle = '#5c4120';
      ctx.fillRect(x + 6, y + height - 10, 20, 8);
      ctx.fillStyle = '#c89a45';
      ctx.fillRect(x + 14, y + 24, 4, height - 32);
      ctx.fillStyle = '#e6c58b';
      ctx.fillRect(x + 4, y + 4, 24, 20);
      ctx.fillStyle = '#fff0c7';
      ctx.fillRect(x + 8, y + 6, 16, 14);
      ctx.fillStyle = '#c49650';
      ctx.fillRect(x + 2, y + 22, 28, 3);
      ctx.fillRect(x + 6, y + 2, 20, 3);
      break;
    }

    case 'dj_booth': {
      // Dark console cabinet base
      ctx.fillStyle = '#1f162b';
      ctx.fillRect(x, y + 10, width, height - 10);
      ctx.fillStyle = '#332447';
      ctx.fillRect(x + 4, y + 22, width - 8, height - 26);
      // Glowing front neon accent bar
      ctx.fillStyle = '#b45df0';
      ctx.fillRect(x + 8, y + height - 18, width - 16, 4);
      ctx.fillStyle = '#4ad1c8';
      ctx.fillRect(x + 8, y + height - 12, width - 16, 2);
      // Tabletop deck
      ctx.fillStyle = '#463360';
      ctx.fillRect(x - 2, y + 4, width + 4, 20);
      ctx.fillStyle = '#251c33';
      ctx.fillRect(x + 8, y + 6, width - 16, 16);
      // Left & right vinyl decks (spinning needles/highlights animated in Renderer)
      ctx.fillStyle = '#16111e';
      ctx.fillRect(x + 14, y + 8, 32, 12);
      ctx.fillRect(x + width - 46, y + 8, 32, 12);
      ctx.fillStyle = '#6c5a8a';
      ctx.fillRect(x + 24, y + 11, 12, 6);
      ctx.fillRect(x + width - 36, y + 11, 12, 6);
      // Center mixer sliders
      ctx.fillStyle = '#3b2e4e';
      ctx.fillRect(x + 54, y + 7, width - 108, 14);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#9aa0b8';
        ctx.fillRect(x + 60 + i * 6, y + 9, 2, 10);
        ctx.fillStyle = i % 2 === 0 ? '#4ae3d4' : '#f2c14e';
        ctx.fillRect(x + 59 + i * 6, y + 11 + (i % 2) * 3, 4, 2);
      }
      break;
    }

    case 'speaker': {
      ctx.fillStyle = '#1d1624';
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = '#32263e';
      ctx.fillRect(x + 3, y + 3, width - 6, height - 6);
      // Woofer & tweeter rings
      ctx.fillStyle = '#17121c';
      ctx.fillRect(x + 7, y + 10, width - 14, 16);
      ctx.fillRect(x + 6, y + 32, width - 12, 24);
      ctx.fillStyle = '#4e3f63';
      ctx.fillRect(x + 11, y + 14, width - 22, 8);
      ctx.fillRect(x + 10, y + 36, width - 20, 16);
      ctx.fillStyle = '#b45df0';
      ctx.fillRect(x + 14, y + 40, width - 28, 8);
      break;
    }

    case 'cake_table': {
      // Pedestal feet
      ctx.fillStyle = '#3d2216';
      ctx.fillRect(x + 14, y + height - 16, 14, 16);
      ctx.fillRect(x + width - 28, y + height - 16, 14, 16);
      // Draped royal cream & gold tablecloth
      ctx.fillStyle = '#4d2b1c';
      ctx.fillRect(x, y, width, height - 12);
      ctx.fillStyle = '#fff5e4';
      ctx.fillRect(x + 2, y + 2, width - 4, height - 18);
      ctx.fillStyle = '#e6d2b3';
      ctx.fillRect(x + 2, y + height - 22, width - 4, 12);
      ctx.fillStyle = '#d9483b';
      ctx.fillRect(x + 6, y + height - 24, width - 12, 4);
      ctx.fillStyle = '#e6b355';
      for (let gx = x + 6; gx < x + width - 10; gx += 12) {
        ctx.fillRect(gx, y + height - 13, 6, 3);
      }
      // Silver cake stand base (cake tiers, padlock & slices rendered dynamically in Renderer)
      ctx.fillStyle = '#b8bec7';
      ctx.fillRect(x + 32, y + 28, width - 64, 18);
      ctx.fillStyle = '#dce2ea';
      ctx.fillRect(x + 36, y + 26, width - 72, 14);
      break;
    }

    case 'gift_table': {
      ctx.fillStyle = '#3d2216';
      ctx.fillRect(x + 12, y + height - 16, 12, 16);
      ctx.fillRect(x + width - 24, y + height - 16, 12, 16);
      // Deep slate-blue festive tablecloth with gold hem
      ctx.fillStyle = '#24303d';
      ctx.fillRect(x, y + 4, width, height - 16);
      ctx.fillStyle = '#364d63';
      ctx.fillRect(x + 2, y + 6, width - 4, height - 22);
      ctx.fillStyle = '#e6b355';
      ctx.fillRect(x + 2, y + height - 20, width - 4, 4);
      // Table runner
      ctx.fillStyle = '#9c3e44';
      ctx.fillRect(x + 24, y + 12, width - 48, 22);
      ctx.fillStyle = '#e6b355';
      ctx.fillRect(x + 24, y + 12, width - 48, 2);
      ctx.fillRect(x + 24, y + 32, width - 48, 2);
      // Decorative corner gift box props
      ctx.fillStyle = '#e06b6b';
      ctx.fillRect(x + 10, y - 4, 24, 22);
      ctx.fillStyle = '#f5d273';
      ctx.fillRect(x + 20, y - 4, 4, 22);
      ctx.fillRect(x + 10, y + 5, 24, 4);
      ctx.fillStyle = '#4ea89b';
      ctx.fillRect(x + width - 36, y - 2, 24, 20);
      ctx.fillStyle = '#fff0c7';
      ctx.fillRect(x + width - 26, y - 2, 4, 20);
      ctx.fillRect(x + width - 36, y + 6, 24, 4);
      break;
    }

    case 'present_pile': {
      const c1 = prop.variant === 1 ? '#7d5ba6' : '#d9584f';
      const c2 = prop.variant === 1 ? '#e0a94f' : '#3f8f63';
      const r1 = prop.variant === 1 ? '#f5d273' : '#fff0d4';
      // Back box
      ctx.fillStyle = c1;
      ctx.fillRect(x + 4, y + 8, 28, 30);
      ctx.fillStyle = r1;
      ctx.fillRect(x + 16, y + 8, 4, 30);
      ctx.fillRect(x + 4, y + 20, 28, 4);
      // Front box
      ctx.fillStyle = c2;
      ctx.fillRect(x + 26, y + 16, 30, 26);
      ctx.fillStyle = r1;
      ctx.fillRect(x + 39, y + 16, 4, 26);
      ctx.fillRect(x + 26, y + 26, 30, 4);
      // Bow tops
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(x + 13, y + 4, 10, 4);
      ctx.fillRect(x + 36, y + 12, 10, 4);
      break;
    }

    case 'tv_stand': {
      // Wooden media console legs & shadow
      ctx.fillStyle = 'rgba(20, 10, 6, 0.34)';
      ctx.fillRect(x + 4, y + height - 8, width - 8, 8);
      ctx.fillStyle = '#3a2216';
      ctx.fillRect(x + 10, y + height - 14, 10, 14);
      ctx.fillRect(x + width - 20, y + height - 14, 10, 14);
      // Walnut low cabinet base
      ctx.fillStyle = '#4a2c1c';
      ctx.fillRect(x + 2, y + height - 24, width - 4, 16);
      ctx.fillStyle = '#6f432c';
      ctx.fillRect(x + 4, y + height - 22, width - 8, 12);
      ctx.fillStyle = '#2d1a11';
      ctx.fillRect(x + 12, y + height - 19, 36, 7);
      ctx.fillRect(x + width - 48, y + height - 19, 36, 7);
      ctx.fillStyle = '#e0a94f';
      ctx.fillRect(x + 28, y + height - 17, 4, 2);
      ctx.fillRect(x + width - 32, y + height - 17, 4, 2);
      // TV neck / pedestal
      ctx.fillStyle = '#2a2d34';
      ctx.fillRect(x + width / 2 - 14, y + height - 30, 28, 8);
      ctx.fillRect(x + width / 2 - 6, y + height - 36, 12, 8);
      // Outer retro-modern matte bezel frame (live screen drawn dynamically in Renderer)
      ctx.fillStyle = '#1b1d24';
      ctx.fillRect(x + 6, y, width - 12, height - 26);
      ctx.fillStyle = '#323642';
      ctx.fillRect(x + 8, y + 2, width - 16, height - 30);
      ctx.fillStyle = '#101218';
      ctx.fillRect(x + 12, y + 6, width - 24, height - 38);
      // Tiny front speaker dots & bezel highlight
      ctx.fillStyle = '#4b5060';
      ctx.fillRect(x + 10, y + 2, width - 20, 2);
      break;
    }

    case 'cake_fridge': {
      // Built-in wall plaster recess casing & subtle side bump-out framing
      ctx.fillStyle = '#3b2419';
      ctx.fillRect(x - 6, y - 4, width + 12, height - 10);
      ctx.fillStyle = '#8b5a3c';
      ctx.fillRect(x - 4, y - 2, width + 8, height - 14);
      // Warm cream/mint recessed arch lip that makes the fridge bump out cleanly
      ctx.fillStyle = '#5c3c29';
      ctx.fillRect(x - 2, y + 2, width + 4, height - 14);
      // Projected floor contact shadow for bump-out depth
      ctx.fillStyle = 'rgba(20, 11, 7, 0.42)';
      ctx.fillRect(x - 2, y + height - 6, width + 4, 9);

      // Retro rounded cream/mint fridge body
      ctx.fillStyle = '#3e5c57';
      ctx.fillRect(x + 2, y + 2, width - 4, height - 6);
      // Top bevel highlight (bump-out shelf)
      ctx.fillStyle = '#d8ece6';
      ctx.fillRect(x + 4, y + 4, width - 8, 8);
      ctx.fillStyle = '#b9ddd4';
      ctx.fillRect(x + 4, y + 10, width - 8, height - 16);
      // Front glossy cream-mint enamel panels
      ctx.fillStyle = '#9fc7bd';
      ctx.fillRect(x + 6, y + 12, width - 12, height - 22);
      ctx.fillStyle = '#cde8e1';
      ctx.fillRect(x + 8, y + 14, width - 18, 18);
      ctx.fillRect(x + 8, y + 36, width - 18, height - 48);

      // Top freezer / main cake compartment chrome seam
      ctx.fillStyle = '#3a5752';
      ctx.fillRect(x + 4, y + 33, width - 8, 2);

      // Subtle vertical specular shine on door front
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(x + 12, y + 14, 4, height - 30);

      // Brushed chrome door handles (dynamic open door & interior rendered in Renderer)
      ctx.fillStyle = '#4e5d63';
      ctx.fillRect(x + width - 16, y + 19, 5, 10);
      ctx.fillRect(x + width - 16, y + 42, 5, 16);
      ctx.fillStyle = '#eaf5f8';
      ctx.fillRect(x + width - 15, y + 20, 2, 8);
      ctx.fillRect(x + width - 15, y + 43, 2, 14);

      // Lower kickplate & cooling vents
      ctx.fillStyle = '#2d403d';
      ctx.fillRect(x + 4, y + height - 8, width - 8, 6);
      ctx.fillStyle = '#1b2826';
      for (let vx = x + 10; vx < x + width - 14; vx += 8) {
        ctx.fillRect(vx, y + height - 6, 5, 2);
      }
      // Little steel feet
      ctx.fillStyle = '#1c1816';
      ctx.fillRect(x + 6, y + height - 2, 10, 4);
      ctx.fillRect(x + width - 16, y + height - 2, 10, 4);
      break;
    }
  }
}
