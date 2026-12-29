import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverMediaLibrary, renderMediaManifestTs } from './mediaManifestCore.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const mediaRootDir = path.join(repoRoot, 'client', 'public', 'assets', 'media');
const outputDir = path.join(repoRoot, 'shared', 'src', 'generated');
const outputFile = path.join(outputDir, 'mediaManifest.ts');

// Ensure upload folders exist so local builds and GitHub clones never fail.
fs.mkdirSync(path.join(mediaRootDir, 'tv'), { recursive: true });
fs.mkdirSync(path.join(mediaRootDir, 'dj'), { recursive: true });
fs.mkdirSync(path.join(mediaRootDir, 'memes', 'bb-hits-survivor'), { recursive: true });
fs.mkdirSync(path.join(mediaRootDir, 'memes', 'survivor-hits-bb'), { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });

const library = discoverMediaLibrary(mediaRootDir);
const nextContent = renderMediaManifestTs(library);

const prevContent = fs.existsSync(outputFile) ? fs.readFileSync(outputFile, 'utf8') : null;
if (prevContent !== nextContent) {
  fs.writeFileSync(outputFile, nextContent, 'utf8');
}

console.log(
  `[media-manifest] Generated manifest: ${library.tv.length} TV image(s), ${library.dj.length} DJ track(s), ${library.memes.bbHitsSurvivor.length} BB meme(s), ${library.memes.survivorHitsBb.length} survivor meme(s).`,
);
