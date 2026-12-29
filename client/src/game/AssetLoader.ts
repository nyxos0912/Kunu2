import type { FacingDirection, PlayerRole } from '@shared/index.ts';

export const FACING_TO_ROW: Record<FacingDirection, number> = {
  down: 0,
  up: 1,
  left: 2,
  right: 3,
};

export interface SpriteSheetAsset {
  source: HTMLCanvasElement | HTMLImageElement;
  frameWidth: number;
  frameHeight: number;
  cols: number;
  rows: number;
}

export interface SpriteManifestEntry {
  url: string;
  frameWidth: number;
  frameHeight: number;
  cols: number;
  rows: number;
}

/**
 * Asset manager organized so procedural placeholder pixel-art sprite sheets
 * can be swapped with real PNG sprite sheets later via registerManifest().
 */
export class AssetLoader {
  private readonly characterSheets = new Map<string, SpriteSheetAsset>();
  private readonly externalImages = new Map<string, HTMLImageElement>();
  private readonly sheetFactory: (color: string, role: PlayerRole) => SpriteSheetAsset;

  constructor(sheetFactory: (color: string, role: PlayerRole) => SpriteSheetAsset) {
    this.sheetFactory = sheetFactory;
  }

  getCharacterSheet(color: string, role: PlayerRole): SpriteSheetAsset {
    const key = `${role}:${color.toLowerCase()}`;
    const existing = this.characterSheets.get(key);
    if (existing) {
      return existing;
    }
    const created = this.sheetFactory(color, role);
    this.characterSheets.set(key, created);
    return created;
  }

  async loadExternalSheet(key: string, entry: SpriteManifestEntry): Promise<SpriteSheetAsset> {
    const img = await this.loadImage(entry.url);
    const asset: SpriteSheetAsset = {
      source: img,
      frameWidth: entry.frameWidth,
      frameHeight: entry.frameHeight,
      cols: entry.cols,
      rows: entry.rows,
    };
    this.characterSheets.set(key, asset);
    return asset;
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    const cached = this.externalImages.get(url);
    if (cached && cached.complete) {
      return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.externalImages.set(url, img);
        resolve(img);
      };
      img.onerror = () => reject(new Error(`Failed to load sprite sheet: ${url}`));
      img.src = url;
    });
  }

  clear(): void {
    this.characterSheets.clear();
    this.externalImages.clear();
  }
}
