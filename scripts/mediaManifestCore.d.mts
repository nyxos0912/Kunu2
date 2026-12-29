export interface MediaLibraryEntry {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export interface DiscoveredMediaLibrary {
  tv: MediaLibraryEntry[];
  dj: MediaLibraryEntry[];
  memes: {
    bbHitsSurvivor: MediaLibraryEntry[];
    survivorHitsBb: MediaLibraryEntry[];
  };
}

export const TV_SUPPORTED_EXTENSIONS: readonly string[];
export const DJ_SUPPORTED_EXTENSIONS: readonly string[];
export const MEME_SUPPORTED_EXTENSIONS: readonly string[];

export function formatDisplayTitle(filename: string): string;
export function discoverMediaLibrary(mediaRootDir: string): DiscoveredMediaLibrary;
export function renderMediaManifestTs(library: DiscoveredMediaLibrary): string;
