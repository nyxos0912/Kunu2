# Birthday Party Room

A private, 4-player top-down 2D pixel-art multiplayer birthday party game built with HTML5 Canvas 2D, React, TypeScript, Express, Socket.IO 4.8.4, and Zod.

## Features

- **Single shared party room (`PARTY1`)** with up to 4 players: **1 Birthday Boy** and up to **3 Friends**. Server generates player IDs and session tokens, keeps gameplay running even if the Birthday Boy disconnects or hasn't joined yet, and restores state within the 30-second reconnect window.
- **Decorated pixel-art zones** (1600×960 world with zoomed top-down follow camera):
  1. **DJ Corner** (upper-left) — Animated DJ booth & speakers with synchronized playback controls and distance-based volume attenuation.
  2. **Balloon Area** (upper-right) — 12 floating balloons hiding one server-chosen golden key (can be popped directly or hit by cake balls).
  3. **Central Cake Area** — Locked two-tier birthday cake unlocked by the golden key, cut once into 4 slices.
  4. **Social Area & Shared TV** (west lounge) — Banquet table, chairs, and an interactive pixel-art Shared TV synced across all players.
  5. **Gift Corner** (lower-right) — Friends wrap private plain-text birthday messages (up to 300 characters); unopened messages stay hidden until the Birthday Boy opens them.
- **Snowball-Style Cake Physics** — Server-authoritative cake-ball throwing (`30 Hz` tick) with aiming reticle + dotted trajectory line, vertical arc height illusion, spin rotation, pooled frosting trail particles, throw/hit animations, impact flashes, floating hit texts (`SPLAT!`, `BONK!`, `POW!`, `BOOM!`), and distinct throw/hit/pop sound effects.
  - Exact **200 ms** stun on hit (blocks normal movement input during stun, local-only screen shake).
  - Controlled **knockback impulse** with velocity cap, exponential damping, and wall/furniture collision clamping.
  - **800 ms** throw cooldown, **1500 ms** projectile lifetime, and no self-hits/self-stun.
  - Cake balls atomically pop balloons on impact and trigger golden-key discovery/delivery (including for late-joining Birthday Boys).
- **Interactive Shared TV** — Stand near the TV console in the Social Lounge and press `E` (or tap the mobile `TV` button) to control Power On/Off, Previous, Random, and Next. Displays images with aspect-ratio-preserving `object-contain` framing, dynamic screen glow, dark off screen, and empty/error fallbacks. State is strictly server-validated (external URLs and unknown IDs are rejected) and synced to late joiners.
- **Upgraded Synchronized DJ Audio** (`AudioEngine.ts`) — First-interaction audio unlock, distance-based volume with live percentage indicator, independent Music/SFX volume sliders, mute toggle, `Prev` / `Play-Pause` / `Next` / clickable track list (`select` by `trackId`), track counter (`X/N`), lightweight CSS equalizer visualizer, playback progress bar, audio error banner with Skip, rapid-switch race guard, 3 built-in synthesized loops (immune to index shifts), built-in MP3 (*Birthday Party Anthem*), plus any tracks added to the file-based media library. Audio buffers are never transmitted over Socket.IO.
- **Android & Mobile Optimization** — `100dvh` fullscreen-ready layout with safe-area insets, portrait & landscape support (with landscape orientation request & prompt), background-tab delta clamping, optional `navigator.vibrate()` haptics, and `MobileControls.tsx` using **independent Pointer Events (`pointerId`)** with an analog movement joystick, `CAKE` aim joystick, and dedicated action buttons (`POP`, `DJ`, `TV`, `GIFT`, `UNLOCK`, `CUT`, `TAKE`, `FEED`, `SMEAR`, `EMOTE`).

## File-Based Media Library (GitHub)

Media files are discovered automatically at **build time** (no runtime filesystem scanning and no admin upload panel) by `scripts/generate-media-manifest.mjs`, which generates the gitignored `shared/src/generated/mediaManifest.ts`.

### Exact Folder Paths

- **TV Images**: `client/public/assets/media/tv/`
  - Supported extensions: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`
- **DJ Audio Tracks**: `client/public/assets/media/dj/`
  - Supported extensions: `.mp3`, `.ogg`, `.wav`, `.m4a`

### Adding, Renaming, or Removing Files

1. **Add**: Drop image or audio files into the matching folder above and commit/push to GitHub. Display titles are automatically derived from filenames (e.g., `01_birthday_dance.mp3` → `Birthday Dance`).
2. **Rename**: Rename the file in GitHub (or locally) and push. Track/image ordering is deterministic by filename.
3. **Remove**: Delete the file from the folder and push.
4. **Rebuild / Redeploy**: Run `npm run build` (or let Render auto-deploy on push). The build runs `node scripts/generate-media-manifest.mjs` first and copies `client/public/assets/media/` into `dist/assets/media/`.
   - During local development, `npm run dev` regenerates the manifest on start and serves `/assets/media` directly.

## Special Birthday Boy Invite Link

Open **`/kunu`** on your deployed URL (e.g. `https://your-app.onrender.com/kunu`) to automatically join as the **Birthday Boy** named **Kunnu**, complete with a confetti celebration and welcome banner.

## Controls

### Desktop
- **Move**: `WASD` or `Arrow Keys`
- **Aim & Throw Cake Ball**: Drag on the game canvas to aim with the dotted trajectory line and release to fire (or press `Space` / `F` to throw forward)
- **Context Interact**: `E` (unlock/cut/take cake, feed, smear, pop balloon, open DJ, TV, or Gift modal)
- **Quick Emotes**: `1`–`6`
- **Fullscreen**: Top header button (hides header/sidebar in fullscreen for a clean view)

### Mobile (Android Chrome, Firefox, Brave)
- **Bottom-left Joystick**: Analog 8-direction movement with dead zone.
- **Bottom-right `CAKE` Aim Joystick**: Drag to aim with the animated dotted trajectory line and release to fire (quick tap throws forward).
- **Dedicated Buttons**: Contextual `POP`, `DJ`, `TV`, `GIFT`, `UNLOCK`, `CUT`, `TAKE`, `FEED`, `SMEAR`, and `EMOTE`. Each control tracks its own `pointerId` so moving and aiming work simultaneously.

## Project Structure

```
/client/public/assets/media/tv/   GitHub TV image library (.png/.jpg/.jpeg/.webp/.gif)
/client/public/assets/media/dj/   GitHub DJ audio library (.mp3/.ogg/.wav/.m4a)
/scripts/                         Build-time media manifest generator
/shared/src/                      In-code APP_CONFIG, types, constants, world layout, Zod schemas
/server/src/                      Express + Socket.IO server, RoomManager, and 7 gameplay systems:
                                  InteractionSystem, DjSystem, TvSystem, BalloonSystem,
                                  CakeSystem, ProjectileSystem, GiftSystem
/client/src/                      React UI, Canvas 2D engine, AudioEngine, MobileControls, PartyModals
/public/assets/                   Built-in audio asset (/assets/aistudio/muc_c97cecc3.mp3)
/tests/                           Vitest unit, media-library, and multi-client Socket.IO integration tests
```

## Scripts

- `npm run media:manifest` — Regenerate `shared/src/generated/mediaManifest.ts` from media folders
- `npm run dev` — Generate manifest and start dev server (Express + Vite middleware on port `3000`)
- `npm run build` — Generate manifest, build client bundle (`/dist`), copy media assets, and build server bundle (`/dist-server`)
- `npm run start` — Start production Node.js server (`node dist-server/server.js --prod`)
- `npm run test` — Run Vitest unit and integration tests
- `npm run typecheck` — Generate manifest and run strict TypeScript check across workspaces
- `npm run lint` — Run lint/type validation

## Deployment on Render (Zero Environment Variables)

All settings live in `shared/src/config.ts` — no environment variables or `.env` files are required:

1. Create a new **Web Service** on Render connected to your repository.
2. **Build Command**: `npm install && npm run build`
3. **Start Command**: `npm start`
4. The server binds to `0.0.0.0:3000` (Render auto-detects the listening port).
5. Health check endpoint: `GET /api/health`.
6. Share the root URL with friends and send **`/kunu`** to the Birthday Boy!

## Testing & Verification Notes

- Unit, media-library discovery, and real multi-client Socket.IO integration tests run via `npm test` (Vitest).
- Interactive Playwright/Chromium browser automation and physical Android device testing are not available in this container environment and should be verified on target devices (Chrome, Firefox, Brave Android) before release.
