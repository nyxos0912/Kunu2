import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverMediaLibrary,
  formatDisplayTitle,
  renderMediaManifestTs,
} from '../scripts/mediaManifestCore.mjs';

const tempDirs: string[] = [];

function createTempMediaRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpr-media-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('build-time media library discovery', () => {
  it('succeeds cleanly when tv/ and dj/ folders are missing or empty', () => {
    const root = createTempMediaRoot();
    const missing = discoverMediaLibrary(root);
    expect(missing.tv).toEqual([]);
    expect(missing.dj).toEqual([]);

    fs.mkdirSync(path.join(root, 'tv'), { recursive: true });
    fs.mkdirSync(path.join(root, 'dj'), { recursive: true });
    const empty = discoverMediaLibrary(root);
    expect(empty.tv).toEqual([]);
    expect(empty.dj).toEqual([]);

    const ts = renderMediaManifestTs(empty);
    expect(ts).toContain('export const TV_MEDIA_ITEMS');
    expect(ts).toContain('export const DJ_MEDIA_ITEMS');
  });

  it('discovers supported TV images and DJ tracks deterministically while excluding unsupported files', () => {
    const root = createTempMediaRoot();
    const tvDir = path.join(root, 'tv');
    const djDir = path.join(root, 'dj');
    fs.mkdirSync(tvDir, { recursive: true });
    fs.mkdirSync(djDir, { recursive: true });

    // Supported TV images
    fs.writeFileSync(path.join(tvDir, '02-cake_time.PNG'), 'fake');
    fs.writeFileSync(path.join(tvDir, '01-welcome.jpg'), 'fake');
    fs.writeFileSync(path.join(tvDir, 'party-anim.gif'), 'fake');
    fs.writeFileSync(path.join(tvDir, 'group.webp'), 'fake');
    fs.writeFileSync(path.join(tvDir, 'memory.jpeg'), 'fake');
    // Unsupported / hidden TV files
    fs.writeFileSync(path.join(tvDir, '.gitkeep'), '');
    fs.writeFileSync(path.join(tvDir, 'notes.txt'), 'nope');
    fs.writeFileSync(path.join(tvDir, 'vector.svg'), '<svg/>');

    // Supported DJ audio tracks
    fs.writeFileSync(path.join(djDir, 'summer-party.mp3'), 'fake');
    fs.writeFileSync(path.join(djDir, 'chill_beats.ogg'), 'fake');
    fs.writeFileSync(path.join(djDir, 'fanfare.wav'), 'fake');
    fs.writeFileSync(path.join(djDir, 'disco-night.m4a'), 'fake');
    // Unsupported DJ files
    fs.writeFileSync(path.join(djDir, 'readme.md'), 'ignore');
    fs.writeFileSync(path.join(djDir, '.DS_Store'), '');

    const lib = discoverMediaLibrary(root);
    expect(lib.tv.map((i: { filename: string }) => i.filename)).toEqual([
      '01-welcome.jpg',
      '02-cake_time.PNG',
      'group.webp',
      'memory.jpeg',
      'party-anim.gif',
    ]);
    expect(lib.dj.map((i: { filename: string }) => i.filename)).toEqual([
      'chill_beats.ogg',
      'disco-night.m4a',
      'fanfare.wav',
      'summer-party.mp3',
    ]);

    expect(lib.dj.find((t: { filename: string }) => t.filename === 'summer-party.mp3')?.title).toBe(
      'Summer Party',
    );
    expect(formatDisplayTitle('birthday_anthem-2026.mp3')).toBe('Birthday Anthem 2026');
  });

  it('reflects added and removed files immediately when re-run', () => {
    const root = createTempMediaRoot();
    const tvDir = path.join(root, 'tv');
    const djDir = path.join(root, 'dj');
    fs.mkdirSync(tvDir, { recursive: true });
    fs.mkdirSync(djDir, { recursive: true });

    fs.writeFileSync(path.join(tvDir, 'photo-a.png'), 'a');
    fs.writeFileSync(path.join(djDir, 'track-a.mp3'), 'a');
    expect(discoverMediaLibrary(root).tv).toHaveLength(1);
    expect(discoverMediaLibrary(root).dj).toHaveLength(1);

    fs.writeFileSync(path.join(tvDir, 'photo-b.png'), 'b');
    fs.writeFileSync(path.join(djDir, 'track-b.wav'), 'b');
    expect(discoverMediaLibrary(root).tv).toHaveLength(2);
    expect(discoverMediaLibrary(root).dj).toHaveLength(2);

    fs.unlinkSync(path.join(tvDir, 'photo-a.png'));
    fs.unlinkSync(path.join(djDir, 'track-a.mp3'));
    const afterRemove = discoverMediaLibrary(root);
    expect(afterRemove.tv.map((x: { filename: string }) => x.filename)).toEqual(['photo-b.png']);
    expect(afterRemove.dj.map((x: { filename: string }) => x.filename)).toEqual(['track-b.wav']);
  });

  it('discovers meme audio clips safely for both Infested Cake trigger categories', () => {
    const root = createTempMediaRoot();
    const bbDir = path.join(root, 'memes', 'bb-hits-survivor');
    const survDir = path.join(root, 'memes', 'survivor-hits-bb');
    fs.mkdirSync(bbDir, { recursive: true });
    fs.mkdirSync(survDir, { recursive: true });

    // Supported formats
    fs.writeFileSync(path.join(bbDir, 'bonk.wav'), 'fake');
    fs.writeFileSync(path.join(bbDir, 'angry.mp3'), 'fake');
    fs.writeFileSync(path.join(survDir, 'gotcha.ogg'), 'fake');
    // Ignored files
    fs.writeFileSync(path.join(bbDir, '.gitkeep'), '');
    fs.writeFileSync(path.join(bbDir, 'notes.txt'), 'nope');
    fs.writeFileSync(path.join(survDir, 'clip.m4a'), 'unsupported');

    const lib = discoverMediaLibrary(root);
    expect(lib.memes.bbHitsSurvivor.map((i: { filename: string }) => i.filename)).toEqual([
      'angry.mp3',
      'bonk.wav',
    ]);
    expect(lib.memes.survivorHitsBb.map((i: { filename: string }) => i.filename)).toEqual([
      'gotcha.ogg',
    ]);

    const ts = renderMediaManifestTs(lib);
    expect(ts).toContain('export const MEME_BB_HITS_SURVIVOR_ITEMS');
    expect(ts).toContain('export const MEME_SURVIVOR_HITS_BB_ITEMS');
  });
});
