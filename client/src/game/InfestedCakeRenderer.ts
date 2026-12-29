import {
  IC_ARENA_COLLIDER_DEFS,
  IC_ARENA_HEIGHT,
  IC_ARENA_ROOMS,
  IC_ARENA_WIDTH,
  IC_TILE_SIZE,
  TEASING_EMOTE_META,
  THROWABLE_META,
  type InfestedCakeFxEvent,
  type InfestedCakeMatchSnapshot,
  type InfestedCakePlayerSnapshot,
} from '@shared/index.ts';
import type { CameraTransform } from './Camera.ts';

interface FloatingLabel {
  text: string;
  x: number;
  y: number;
  color: string;
  createdAt: number;
  expiresAt: number;
}

const HIDING_ICONS: Record<string, string> = {
  curtain: '🪟',
  gift_box: '🎁',
  table_cloth: '🪑',
  plant: '🪴',
  cabinet: '🗄️',
  crate: '📦',
};

/**
 * Standalone Canvas 2D pixel-art renderer for the 896x576 Infested Cake arena.
 * Keeps the main party-room Renderer compact and modular.
 */
export class InfestedCakeRenderer {
  private floatingLabels: FloatingLabel[] = [];
  private shakeUntil = 0;
  private shakeIntensity = 0;

  pushFx(fx: InfestedCakeFxEvent): void {
    const now = performance.now();
    if (fx.kind === 'survivor_hit_bb' || fx.kind === 'cake_hit') {
      this.shakeUntil = now + (fx.kind === 'survivor_hit_bb' ? 240 : 180);
      this.shakeIntensity = fx.kind === 'survivor_hit_bb' ? 6 : 4;
    }
    if (fx.label) {
      const color =
        fx.kind === 'survivor_hit_bb'
          ? '#fde047'
          : fx.kind === 'bb_immune_hit'
            ? '#cbd5e1'
            : fx.kind === 'revived'
              ? '#4ade80'
              : fx.kind === 'eliminated'
                ? '#f87171'
                : fx.kind === 'confetti'
                  ? '#f472b6'
                  : '#fb923c';
      this.floatingLabels.push({
        text: fx.label,
        x: fx.position.x,
        y: fx.position.y - 26,
        color,
        createdAt: now,
        expiresAt: now + 950,
      });
    }
  }

  clearFx(): void {
    this.floatingLabels = [];
    this.shakeUntil = 0;
  }

  render(
    ctx: CanvasRenderingContext2D,
    snapshot: InfestedCakeMatchSnapshot,
    transform: CameraTransform,
    localPlayerId: string | null,
    cssWidth: number,
    cssHeight: number,
  ): void {
    const nowPerf = performance.now();
    const serverNow = snapshot.serverTime;

    ctx.save();
    ctx.setTransform(transform.dpr, 0, 0, transform.dpr, 0, 0);

    // Outer cozy dark backdrop
    ctx.fillStyle = '#1b1412';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    let shakeX = 0;
    let shakeY = 0;
    if (nowPerf < this.shakeUntil) {
      const k = (this.shakeUntil - nowPerf) / 240;
      shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity * k;
      shakeY = (Math.random() - 0.5) * 2 * this.shakeIntensity * k;
    }

    ctx.translate(transform.offsetX + shakeX, transform.offsetY + shakeY);
    ctx.scale(transform.scale, transform.scale);

    // Arena outer house border / walls
    ctx.fillStyle = '#4a3529';
    ctx.fillRect(0, 0, IC_ARENA_WIDTH, IC_ARENA_HEIGHT);

    // Top wainscoting wall
    ctx.fillStyle = '#6e4e3a';
    ctx.fillRect(0, 0, IC_ARENA_WIDTH, 64);
    ctx.fillStyle = '#3a271c';
    ctx.fillRect(0, 58, IC_ARENA_WIDTH, 6);

    // Party bunting along top wall
    const buntingColors = ['#ef4444', '#facc15', '#38bdf8', '#4ade80', '#f472b6'];
    for (let x = 44; x < IC_ARENA_WIDTH - 44; x += 28) {
      ctx.fillStyle = buntingColors[(x / 28) % buntingColors.length | 0];
      ctx.beginPath();
      ctx.moveTo(x - 10, 12);
      ctx.lineTo(x + 10, 12);
      ctx.lineTo(x, 28);
      ctx.closePath();
      ctx.fill();
    }

    // 5 Room floor zones with subtle pixel tile grid
    for (const room of IC_ARENA_ROOMS) {
      ctx.fillStyle = room.floorTint;
      ctx.fillRect(room.rect.x, room.rect.y, room.rect.width, room.rect.height);

      ctx.strokeStyle = 'rgba(72, 48, 32, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = room.rect.x; gx <= room.rect.x + room.rect.width; gx += IC_TILE_SIZE) {
        ctx.beginPath();
        ctx.moveTo(gx, room.rect.y);
        ctx.lineTo(gx, room.rect.y + room.rect.height);
        ctx.stroke();
      }
      for (let gy = room.rect.y; gy <= room.rect.y + room.rect.height; gy += IC_TILE_SIZE) {
        ctx.beginPath();
        ctx.moveTo(room.rect.x, gy);
        ctx.lineTo(room.rect.x + room.rect.width, gy);
        ctx.stroke();
      }

      // Room floor label
      ctx.fillStyle = 'rgba(65, 42, 26, 0.42)';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(room.name.toUpperCase(), room.rect.x + room.rect.width * 0.5, room.rect.y + 18);
    }

    // Fill doorway seams nicely
    ctx.fillStyle = '#e5cba4';
    ctx.fillRect(278, 112, 20, 112);
    ctx.fillRect(278, 352, 20, 112);
    ctx.fillRect(598, 112, 20, 112);
    ctx.fillRect(598, 368, 20, 112);
    ctx.fillRect(96, 278, 120, 20);
    ctx.fillRect(682, 310, 118, 20);

    // Frosting trap puddles
    for (const puddle of snapshot.frostingPuddles) {
      const lifeRatio = Math.max(0, Math.min(1, (puddle.expiresAt - serverNow) / 4000));
      ctx.save();
      ctx.globalAlpha = 0.5 + lifeRatio * 0.35;
      ctx.fillStyle = '#f9a8d4';
      ctx.beginPath();
      ctx.ellipse(puddle.position.x, puddle.position.y, puddle.radius, puddle.radius * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fdf2f8';
      ctx.beginPath();
      ctx.arc(puddle.position.x - 10, puddle.position.y - 6, 6, 0, Math.PI * 2);
      ctx.arc(puddle.position.x + 12, puddle.position.y + 4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Interior walls & centerpiece furniture
    for (const col of IC_ARENA_COLLIDER_DEFS) {
      const { x, y, width, height } = col.rect;
      if (col.kind === 'wall') {
        ctx.fillStyle = '#5a3f2f';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = '#7c5a44';
        ctx.fillRect(x + 2, y + 2, width - 4, height - 6);
        ctx.strokeStyle = '#332016';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, width, height);
      } else if (col.kind === 'table') {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + 4, y + 6, width, height);
        ctx.fillStyle = '#8b5a3c';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = col.id === 'furn_hall_table' ? '#fdf2f8' : '#b8825b';
        ctx.fillRect(x + 4, y + 4, width - 8, height - 10);
        if (col.id === 'furn_hall_table') {
          // Decorative infested cake centerpiece on hall table
          ctx.fillStyle = '#f472b6';
          ctx.beginPath();
          ctx.arc(x + width / 2, y + height / 2 - 2, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#84cc16';
          ctx.beginPath();
          ctx.arc(x + width / 2 - 4, y + height / 2 - 4, 5, 0, Math.PI * 2);
          ctx.arc(x + width / 2 + 5, y + height / 2, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#4a2e1d';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, width, height);
      } else if (col.kind === 'island') {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(x + 4, y + 6, width, height);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(x + 4, y + 4, width - 8, height - 10);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, width, height);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(x + 4, y + 6, width, height);
        ctx.fillStyle = '#785032';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = '#a47148';
        ctx.fillRect(x + 4, y + 4, width - 8, height - 10);
        ctx.strokeStyle = '#452b18';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, width, height);
      }
    }

    // 6 Hiding spots
    for (const spot of snapshot.hidingSpots) {
      const pulse = serverNow < spot.investigatedUntil;
      ctx.save();
      ctx.fillStyle = pulse ? 'rgba(251, 146, 60, 0.45)' : 'rgba(56, 38, 28, 0.25)';
      ctx.beginPath();
      ctx.arc(spot.position.x, spot.position.y, pulse ? 28 : 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = spot.occupiedById ? '#fbbf24' : 'rgba(255,255,255,0.45)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(HIDING_ICONS[spot.kind] ?? '📦', spot.position.x, spot.position.y);
      ctx.restore();
    }

    // 6 Throwable pickups
    for (const pk of snapshot.pickups) {
      ctx.save();
      if (pk.available) {
        const bob = Math.sin(nowPerf * 0.005 + pk.position.x) * 3;
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(pk.position.x, pk.position.y + bob, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = THROWABLE_META[pk.kind].color;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(THROWABLE_META[pk.kind].icon, pk.position.x, pk.position.y + bob);
      } else if (pk.respawnAt !== null) {
        const remaining = Math.max(0, pk.respawnAt - serverNow);
        const pct = 1 - remaining / 15000;
        ctx.strokeStyle = 'rgba(0,0,0,0.28)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pk.position.x, pk.position.y, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(pk.position.x, pk.position.y, 12, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Decoy balloons with pulsing noise rings
    for (const decoy of snapshot.decoys) {
      const wave = ((nowPerf * 0.003) % 1) * 52;
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${Math.max(0, 1 - wave / 52)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(decoy.position.x, decoy.position.y, 14 + wave, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🎈', decoy.position.x, decoy.position.y - 6);
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.fillText('NOISE!', decoy.position.x, decoy.position.y + 16);
      ctx.restore();
    }

    // Players sorted by Y
    const sortedPlayers = [...snapshot.players].sort((a, b) => a.position.y - b.position.y);
    for (const p of sortedPlayers) {
      if (p.lifeState === 'eliminated') continue;
      if (p.hidingSpotId && p.playerId !== localPlayerId) continue; // Hidden from others
      this.drawPlayer(ctx, p, p.playerId === localPlayerId, serverNow, nowPerf, snapshot.bbReleased);
    }

    // Projectiles
    for (const proj of snapshot.projectiles) {
      ctx.save();
      if (proj.kind === 'cake_ball') {
        ctx.fillStyle = '#84cc16';
        ctx.beginPath();
        ctx.arc(proj.position.x, proj.position.y, proj.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#365314';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#f9a8d4';
        ctx.beginPath();
        ctx.arc(proj.position.x - 3, proj.position.y - 3, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.font = '18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(THROWABLE_META[proj.kind].icon, proj.position.x, proj.position.y);
      }
      ctx.restore();
    }

    // Confetti bursts
    for (const burst of snapshot.confettiBursts) {
      const progress = Math.max(0, Math.min(1, (serverNow - burst.createdAt) / 700));
      ctx.save();
      ctx.strokeStyle = `rgba(244, 114, 182, ${1 - progress})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(burst.position.x, burst.position.y, burst.radius * progress, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2 + progress * 1.4;
        const r = burst.radius * progress * 0.9;
        ctx.fillStyle = buntingColors[i % buntingColors.length];
        ctx.fillRect(
          burst.position.x + Math.cos(angle) * r - 3,
          burst.position.y + Math.sin(angle) * r - 3,
          6,
          6,
        );
      }
      ctx.restore();
    }

    // Floating FX labels
    this.floatingLabels = this.floatingLabels.filter((l) => l.expiresAt > nowPerf);
    for (const label of this.floatingLabels) {
      const age = (nowPerf - label.createdAt) / (label.expiresAt - label.createdAt);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - age);
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1b1412';
      ctx.lineWidth = 3;
      ctx.strokeText(label.text, label.x, label.y - age * 22);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, label.x, label.y - age * 22);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: InfestedCakePlayerSnapshot,
    isLocal: boolean,
    serverNow: number,
    nowPerf: number,
    bbReleased: boolean,
  ): void {
    const isBb = p.role === 'birthday_boy';
    const isDowned = p.lifeState === 'downed';
    const isProtected = serverNow < p.protectedUntil;
    const isFlashing = serverNow < p.hitFlashUntil;
    const isStunned = isBb && serverNow < p.stunnedUntil;
    const isSlowed = isBb && serverNow < p.slowedUntil;
    const isHiddenLocal = Boolean(p.hidingSpotId && isLocal);

    ctx.save();
    if (isHiddenLocal) ctx.globalAlpha = 0.55;
    if (isProtected && Math.floor(nowPerf / 90) % 2 === 0) ctx.globalAlpha = 0.55;

    // BB head-start hold ring
    if (isBb && !bbReleased) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(p.position.x, p.position.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(p.position.x, p.position.y + 11, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Body circle/sprite
    const bob = p.animationState === 'walk' && !isDowned ? Math.sin(nowPerf * 0.018) * 2.5 : 0;
    const bodyY = p.position.y + bob + (isDowned ? 5 : 0);

    ctx.fillStyle = isFlashing ? '#fef08a' : p.color;
    ctx.beginPath();
    if (isDowned) {
      ctx.ellipse(p.position.x, bodyY, 15, 9, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(p.position.x, bodyY - 4, isBb ? 14 : 12, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = isLocal ? '#fef08a' : '#261710';
    ctx.lineWidth = isLocal ? 2.5 : 1.8;
    ctx.stroke();

    // Slowed frosting tint
    if (isSlowed) {
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.position.x, bodyY - 2, 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Head
    if (!isDowned) {
      ctx.fillStyle = '#fde2c4';
      ctx.beginPath();
      ctx.arc(p.position.x, bodyY - 15, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#261710';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Crown for Birthday Boy
      if (isBb) {
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('👑', p.position.x, bodyY - 25);
      }
    }

    // Stunned stars
    if (isStunned) {
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💫', p.position.x + Math.sin(nowPerf * 0.02) * 8, bodyY - 34);
    }

    // Downed warning + revive arc
    if (isDowned) {
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.position.x, p.position.y, 21, 0, Math.PI * 2);
      ctx.stroke();

      if (p.reviveProgress > 0) {
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          p.position.x,
          p.position.y,
          25,
          -Math.PI / 2,
          -Math.PI / 2 + p.reviveProgress * Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fef2f2';
      ctx.fillText('DOWN!', p.position.x, p.position.y - 18);
    }

    // Active teasing emote bubble
    if (p.activeEmote) {
      const meta = TEASING_EMOTE_META[p.activeEmote];
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(p.position.x, bodyY - 40, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#332016';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = '16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.icon, p.position.x, bodyY - 39);
    }

    // Player name tag
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 2.5;
    const labelY = isDowned ? p.position.y + 24 : bodyY + 18;
    ctx.strokeText(p.name, p.position.x, labelY);
    ctx.fillStyle = isBb ? '#fde047' : '#ffffff';
    ctx.fillText(p.name, p.position.x, labelY);

    ctx.restore();
  }
}
