import {
  IC_MEME_COOLDOWN_MS,
  MEME_BB_HITS_SURVIVOR_ITEMS,
  MEME_SURVIVOR_HITS_BB_ITEMS,
  type MemeAudioCategory,
  type MemeAudioEvent,
  type MemeMediaItem,
} from '@shared/index.ts';

export class MemeAudioSelector {
  private lastByCategory = new Map<MemeAudioCategory, string>();
  private lastPlayedAt = new Map<MemeAudioCategory, number>();
  private readonly itemsByCategory: Record<MemeAudioCategory, readonly MemeMediaItem[]>;

  constructor(overrides?: {
    bbHitsSurvivor?: readonly MemeMediaItem[];
    survivorHitsBb?: readonly MemeMediaItem[];
  }) {
    this.itemsByCategory = {
      bb_hits_survivor: overrides?.bbHitsSurvivor ?? MEME_BB_HITS_SURVIVOR_ITEMS,
      survivor_hits_bb: overrides?.survivorHitsBb ?? MEME_SURVIVOR_HITS_BB_ITEMS,
    };
  }

  select(
    category: MemeAudioCategory,
    actorId: string,
    targetId: string,
    now: number,
    rng: () => number = Math.random,
  ): MemeAudioEvent | null {
    const items = this.itemsByCategory[category];
    if (!items || items.length === 0) {
      return null;
    }

    const prevTime = this.lastPlayedAt.get(category) ?? 0;
    if (now - prevTime < IC_MEME_COOLDOWN_MS) {
      return null;
    }

    const lastId = this.lastByCategory.get(category);
    let pool = items;
    if (items.length > 1 && lastId) {
      const filtered = items.filter((item) => item.id !== lastId);
      if (filtered.length > 0) {
        pool = filtered;
      }
    }

    const index = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
    const chosen = pool[index];
    this.lastByCategory.set(category, chosen.id);
    this.lastPlayedAt.set(category, now);

    return {
      category,
      soundId: chosen.id,
      triggeredAt: now,
      actorId,
      targetId,
    };
  }

  reset(): void {
    this.lastByCategory.clear();
    this.lastPlayedAt.clear();
  }
}
