import {
  COOLDOWN_SLAP_MS,
  EMOTE_META,
  PARTY_ROOM_WORLD,
  PARTY_ZONES,
  TOILET_FLUSH_ANIM_MS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getBanquetCandleAnchors,
  getEffectiveChillIntensity,
  getFireplaceWarmthAt,
  getToiletAnchor,
  isRoomInCompleteDarkness,
  type CandleTargetId,
  type DjAction,
  type GameEvent,
  type GiftOpenedEvent,
  type LightingMode,
  type LobbyStatus,
  type PartyEmote,
  type PlayerRole,
  type RoomActionResult,
  type RoomErrorData,
  type RoomSnapshot,
  type SessionJoinedData,
  type StaffAction,
  type TvAction,
} from '@shared/index.ts';
import {
  AudioEngine,
  Camera,
  CollisionSystem,
  EntityManager,
  GameLoop,
  InputManager,
  NetworkClient,
  Renderer,
  World,
  computeInteractionEligibility,
  triggerHaptic,
  type ActiveEmoteBubble,
  type AudioSettings,
  type NetworkConnectionState,
} from './index.ts';

export interface JoinableDanceInvite {
  groupId: string;
  emote: PartyEmote;
  hostName: string;
  currentCount: number;
  maxCount: number;
  expiresAt: number;
}

export interface GameControllerCallbacks {
  onConnectionChange: (state: NetworkConnectionState) => void;
  onLobbyStatus: (status: LobbyStatus) => void;
  onSnapshot: (snapshot: RoomSnapshot | null) => void;
  onSessionChange: (session: { roomCode: string; playerId: string; role: PlayerRole } | null) => void;
  onEventNotice: (notice: string) => void;
  onSessionExpired: (error: RoomErrorData) => void;
  onRttUpdate: (rttMs: number) => void;
  onOpenDjModal: () => void;
  onOpenTvModal: () => void;
  onOpenGiftComposeModal: () => void;
  onOpenGiftInboxModal: () => void;
  onGiftRevealed: (event: GiftOpenedEvent) => void;
  onBannerToast: (toast: { title: string; subtitle?: string; tone: 'gold' | 'cake' | 'gift' | 'fun' }) => void;
  onAutoplayBlockedChange: (blocked: boolean) => void;
  onAudioErrorChange: (error: string | null) => void;
  onAudioSettingsChange: (settings: AudioSettings) => void;
  onJoinableDanceChange?: (invite: JoinableDanceInvite | null) => void;
  onActiveDanceChange?: (emote: PartyEmote | null) => void;
  onLocalSlap?: (targetPlayerId: string, cooldownUntilMs: number) => void;
  onLocalChillChange?: (info: {
    effectiveChill: number;
    warmingByFire: boolean;
    fridgeChillActive: boolean;
  }) => void;
}

/**
 * Coordinates the Canvas 2D engine, Socket.IO NetworkClient, AudioEngine,
 * haptics, particle bursts, and interaction triggers outside React.
 */
export class GameController {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly collisionSystem: CollisionSystem;
  private readonly entityManager: EntityManager;
  private readonly inputManager: InputManager;
  private readonly renderer: Renderer;
  private readonly network: NetworkClient;
  private readonly audio: AudioEngine;
  private readonly loop: GameLoop;
  private readonly callbacks: GameControllerCallbacks;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private containerWidth = 1200;
  private containerHeight = 700;
  private inRoom = false;
  private roomPaused = false;
  private pausedReason: string | null = null;
  private shouldSnapCamera = true;
  private latestSnapshot: RoomSnapshot | null = null;
  private localPlayerId: string | null = null;
  private localRole: PlayerRole | null = null;
  private emotes: ActiveEmoteBubble[] = [];
  private danceInvites = new Map<string, JoinableDanceInvite & { participantIds: string[] }>();
  private lastJoinableKey = '';
  private lastActiveDance: PartyEmote | null = null;
  private cakeUnlockAnimUntil = 0;
  private cakeCutAnimUntil = 0;
  private rabbitBandStartAt = 0;
  private finaleUntil = 0;
  private cakeAim: { dirX: number; dirY: number } | null = null;
  private canvasAimPointerId: number | null = null;
  private canvasPointerCleanup: (() => void) | null = null;
  private readonly throwAnimByPlayer = new Map<string, number>();
  private readonly hitFlashByPlayer = new Map<string, number>();
  private readonly slapRecoilByPlayer = new Map<string, { until: number; dirX: number; dirY: number }>();
  private toiletFlushUntil = 0;
  private smoothedLocalChill = 0;
  private lastReportedLocalChill = -1;
  private lastReportedWarmingByFire = false;
  private lastReportedChillActive = false;

  constructor(callbacks: GameControllerCallbacks) {
    this.callbacks = callbacks;
    this.world = new World();
    this.camera = new Camera(WORLD_WIDTH, WORLD_HEIGHT, 2);
    this.collisionSystem = new CollisionSystem();
    this.entityManager = new EntityManager(this.collisionSystem);
    this.inputManager = new InputManager();
    this.renderer = new Renderer(this.world, this.camera);
    this.network = new NetworkClient();
    this.audio = new AudioEngine();

    this.audio.setAutoplayListener((blocked) => {
      this.callbacks.onAutoplayBlockedChange(blocked);
    });
    this.audio.setAudioErrorListener((error) => {
      this.callbacks.onAudioErrorChange(error);
    });
    this.audio.setRtcSignalSender((payload) => {
      this.network.sendDjRtcSignal(payload);
    });

    this.inputManager.setActionCallbacks({
      onFirstGesture: () => this.audio.unlock(),
      onInteract: () => void this.triggerContextInteract(),
      onToggleLights: () => void this.cycleLightingNearDj(),
      onToggleCandles: () => void this.toggleNearbyCandles(),
      onThrowCake: () => void this.throwCakeBall(),
      onEmote: (emote) => void this.sendEmote(emote),
    });

    this.network.setListeners({
      onConnectionChange: (state) => this.callbacks.onConnectionChange(state),
      onLobbyStatus: (status) => this.callbacks.onLobbyStatus(status),
      onSnapshot: (snapshot) => {
        this.latestSnapshot = snapshot;
        this.roomPaused = snapshot.phase !== 'active';
        this.pausedReason = snapshot.pausedReason;
        this.entityManager.applySnapshot(snapshot);
        this.audio.syncDjState(snapshot.dj);
        this.callbacks.onSnapshot(snapshot);
      },
      onGameEvent: (event) => this.handleGameEvent(event),
      onDjState: (state) => {
        this.audio.syncDjState(state);
        if (this.latestSnapshot) {
          this.latestSnapshot = { ...this.latestSnapshot, dj: state };
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onDjRtcSignal: (payload) => {
        this.audio.handleDjRtcSignal(payload);
      },
      onTvState: (state) => {
        if (this.latestSnapshot) {
          this.latestSnapshot = { ...this.latestSnapshot, tv: state };
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onStaffState: (state) => {
        if (this.latestSnapshot) {
          this.latestSnapshot = { ...this.latestSnapshot, staff: state };
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onAmbianceState: (state) => {
        if (this.latestSnapshot) {
          const prevComplete = isRoomInCompleteDarkness(
            this.latestSnapshot.dj.lightingMode,
            this.latestSnapshot.ambiance,
            this.latestSnapshot.cake.isCut,
            this.latestSnapshot.tv.isOn,
          );
          this.latestSnapshot = { ...this.latestSnapshot, ambiance: state };
          const nowComplete = isRoomInCompleteDarkness(
            this.latestSnapshot.dj.lightingMode,
            state,
            this.latestSnapshot.cake.isCut,
            this.latestSnapshot.tv.isOn,
          );
          if (!prevComplete && nowComplete) {
            this.callbacks.onBannerToast({
              title: 'Complete Darkness',
              subtitle: 'All windows, fire & candles are out',
              tone: 'gift',
            });
          }
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onBalloonPopped: (event) => {
        this.renderer.spawnBurst(
          event.position.x,
          event.position.y - 20,
          event.containedKey
            ? ['#ffe073', '#fff6c2', '#f2a65a', '#ffffff']
            : [event.color, '#fff3cf', '#f2c14e'],
          event.containedKey ? 28 : 16,
          event.containedKey ? 175 : 130,
          'shard',
        );
        this.renderer.spawnImpactText(
          event.position.x,
          event.position.y - 36,
          event.containedKey ? 'KEY!' : 'POP!',
          event.containedKey ? '#ffe073' : event.color,
        );
        if (event.containedKey) {
          this.audio.playSfx('key');
          triggerHaptic('celebrate');
          this.callbacks.onBannerToast({
            title: 'Golden Key Found!',
            subtitle: `${event.poppedByName} found the cake key`,
            tone: 'gold',
          });
        } else {
          this.audio.playSfx('pop');
          if (event.poppedByPlayerId === this.localPlayerId) {
            triggerHaptic('pop');
          }
        }
      },
      onCakeUnlocked: (event) => {
        this.cakeUnlockAnimUntil = Date.now() + 900;
        this.renderer.spawnBurst(
          PARTY_ZONES.cake_area.center.x,
          PARTY_ZONES.cake_area.center.y - 10,
          ['#ffe073', '#fff5dc', '#e48d9e'],
          26,
          155,
        );
        this.audio.playSfx('unlock');
        triggerHaptic('celebrate');
        this.callbacks.onBannerToast({
          title: 'Cake Unlocked!',
          subtitle: `${event.unlockedByName} opened the padlock`,
          tone: 'gold',
        });
      },
      onCakeCut: () => {
        const now = Date.now();
        this.cakeCutAnimUntil = now + 700;
        this.rabbitBandStartAt = now;
        this.renderer.spawnBurst(
          PARTY_ZONES.cake_area.center.x,
          PARTY_ZONES.cake_area.center.y - 12,
          ['#fff4e0', '#f28aa3', '#f2c14e', '#4ea89b'],
          28,
          155,
        );
        this.audio.playSfx('cut');
        this.audio.playRabbitBandShow();
        triggerHaptic('celebrate');
        this.callbacks.onBannerToast({
          title: 'Cake Is Cut!',
          subtitle: 'Surprise bunny band & confetti!',
          tone: 'cake',
        });
      },
      onCakeSlicePicked: () => {
        this.audio.playSfx('slice');
      },
      onCakeFed: (event) => {
        const target = this.latestSnapshot?.players.find((p) => p.id === event.toPlayerId);
        if (target) {
          this.renderer.spawnBurst(target.position.x, target.position.y - 24, ['#ff758f', '#ffe5ec', '#f2c14e'], 14, 95);
        }
        this.audio.playSfx('feed');
        this.callbacks.onBannerToast({
          title: 'Sweet Bite!',
          subtitle: `${event.fromPlayerName} fed ${event.toPlayerName} cake`,
          tone: 'cake',
        });
      },
      onCakeSmeared: (event) => {
        const target = this.latestSnapshot?.players.find((p) => p.id === event.targetPlayerId);
        if (target) {
          this.renderer.spawnBurst(target.position.x, target.position.y - 26, ['#fff5e6', '#f28aa3', '#ffe073'], 26, 155);
        }
        this.audio.playSfx('smear');
        if (event.targetPlayerId === this.localPlayerId || event.fromPlayerId === this.localPlayerId) {
          triggerHaptic('smear');
        }
        this.callbacks.onBannerToast({
          title: 'FROSTING SMEAR!',
          subtitle: `${event.fromPlayerName} got ${event.targetPlayerName}'s face!`,
          tone: 'fun',
        });
      },
      onCakeBallHit: (event) => {
        const hitWords =
          event.kind === 'whole_cake'
            ? ['CAKED!', 'MEGA SPLAT!', 'BOOM!']
            : ['SPLAT!', 'BONK!', 'POW!', 'BOOM!'];
        const word = hitWords[Math.floor(Math.random() * hitWords.length)];
        this.renderer.spawnBurst(
          event.position.x,
          event.position.y,
          ['#fff5e6', '#f28aa3', '#d9483b', '#ffe073'],
          event.kind === 'whole_cake' ? 34 : 22,
          event.kind === 'whole_cake' ? 180 : 155,
        );
        this.renderer.spawnImpactText(event.position.x, event.position.y - 26, word, '#fff5e6');
        this.hitFlashByPlayer.set(event.targetId, Date.now() + 220);
        this.audio.playSfx('hit');
        // Local-only camera shake when the local player is hit (never shakes remote cameras).
        if (event.targetId === this.localPlayerId) {
          this.renderer.triggerScreenShake(event.kind === 'whole_cake' ? 10 : 7, 220);
          triggerHaptic('hit');
        }
      },
      onCakeSplat: (splat) => {
        this.renderer.spawnBurst(
          splat.position.x,
          splat.position.y,
          ['#fff5e6', '#ff99b8', '#f7e4cf', '#ffe073'],
          splat.kind === 'whole_cake' ? 24 : 12,
          splat.kind === 'whole_cake' ? 140 : 90,
        );
        if (this.latestSnapshot) {
          const existing = this.latestSnapshot.floorSplats ?? [];
          if (!existing.some((s) => s.id === splat.id)) {
            this.latestSnapshot = {
              ...this.latestSnapshot,
              floorSplats: [...existing, splat],
            };
            this.callbacks.onSnapshot(this.latestSnapshot);
          }
        }
      },
      onSeatUpdated: (event) => {
        if (this.latestSnapshot) {
          this.latestSnapshot = {
            ...this.latestSnapshot,
            players: this.latestSnapshot.players.map((p) =>
              p.id === event.playerId
                ? {
                    ...p,
                    seatId: event.seatId,
                    isSitting: Boolean(event.seatId),
                    position: { ...event.position },
                    facing: event.facing,
                  }
                : p,
            ),
          };
          this.entityManager.applySnapshot(this.latestSnapshot);
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onBottleState: (state) => {
        if (this.latestSnapshot) {
          const prev = this.latestSnapshot.bottle;
          if (state.isSpinning && (!prev?.isSpinning || state.revision !== prev.revision)) {
            this.audio.playSfx('bottle_spin');
          }
          this.latestSnapshot = { ...this.latestSnapshot, bottle: state };
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
      },
      onBottleLanded: (event) => {
        this.audio.playSfx('bottle_land');
        if (this.latestSnapshot) {
          this.latestSnapshot = { ...this.latestSnapshot, bottle: event.bottle };
          this.callbacks.onSnapshot(this.latestSnapshot);
        }
        if (event.taggedPlayerId && event.taggedPlayerName) {
          const target = this.latestSnapshot?.players.find((p) => p.id === event.taggedPlayerId);
          if (target) {
            this.renderer.spawnBurst(
              target.position.x,
              target.position.y - 26,
              ['#ffe073', '#ff758f', '#66e0ff', '#fff5dc'],
              22,
              140,
            );
            this.renderer.spawnImpactText(
              target.position.x,
              target.position.y - 38,
              `${event.tagLabel}!`,
              '#ffe073',
            );
          }
          if (event.taggedPlayerId === this.localPlayerId) {
            triggerHaptic('celebrate');
          }
          this.callbacks.onBannerToast({
            title: `Bottle landed on ${event.taggedPlayerName}!`,
            subtitle: `Tagged: ${event.tagLabel}`,
            tone: 'fun',
          });
        } else {
          this.callbacks.onBannerToast({
            title: 'Bottle Stopped!',
            subtitle: 'Empty seat — sit around the TV table & spin again!',
            tone: 'gold',
          });
        }
      },
      onDrinkSpilled: (event) => {
        this.audio.playSfx('spill');
        this.renderer.spawnBurst(
          event.spill.position.x,
          event.spill.position.y,
          [event.spill.color, '#c8f2ff', '#ffffff'],
          20,
          125,
        );
        this.renderer.spawnImpactText(
          event.spill.position.x,
          event.spill.position.y - 22,
          'SPLASH!',
          '#bfefff',
        );
        if (this.latestSnapshot) {
          const existing = this.latestSnapshot.drinkSpills ?? [];
          if (!existing.some((s) => s.id === event.spill.id)) {
            this.latestSnapshot = {
              ...this.latestSnapshot,
              drinkSpills: [...existing, event.spill],
            };
            this.callbacks.onSnapshot(this.latestSnapshot);
          }
        }
      },
      onPlayerSlipped: (event) => {
        this.audio.playSfx('slip');
        this.renderer.spawnBurst(
          event.position.x,
          event.position.y - 6,
          ['#bceeff', '#ffffff', '#7fd4f5'],
          16,
          120,
        );
        this.renderer.spawnImpactText(
          event.position.x,
          event.position.y - 34,
          'SLIP!',
          '#c9f2ff',
        );
        if (event.playerId === this.localPlayerId) {
          this.renderer.triggerScreenShake(7, 210);
          triggerHaptic('hit');
        }
        this.callbacks.onBannerToast({
          title: `${event.playerName} slipped!`,
          subtitle: 'Watch out for the wet floor!',
          tone: 'fun',
        });
      },
      onToiletFlushed: (event) => {
        const anchor = getToiletAnchor();
        this.toiletFlushUntil = Date.now() + TOILET_FLUSH_ANIM_MS;
        this.audio.playSfx('toilet_flush');
        this.renderer.spawnBurst(
          anchor.x - 24,
          anchor.y - 12,
          ['#bceeff', '#ffffff', '#68bdd6'],
          18,
          110,
        );
        this.renderer.spawnImpactText(
          anchor.x - 16,
          anchor.y - 42,
          'FLUSH!',
          '#c9f2ff',
        );
        if (event.playerId === this.localPlayerId) {
          triggerHaptic('pop');
        }
        this.callbacks.onBannerToast({
          title: `${event.playerName} used the toilet!`,
          subtitle: `Tagged as ${event.tagLabel} for 50 seconds 🚽`,
          tone: 'fun',
        });
      },
      onGiftReceived: (gift) => {
        this.audio.playSfx('gift_send');
        if (this.localRole === 'birthday_boy') {
          this.callbacks.onBannerToast({
            title: 'New Gift Arrived!',
            subtitle: `From ${gift.senderName} — tap Gifts to open`,
            tone: 'gift',
          });
        }
      },
      onGiftOpened: (event) => {
        this.renderer.spawnBurst(
          PARTY_ZONES.gift_corner.center.x,
          PARTY_ZONES.gift_corner.center.y - 16,
          ['#f2c14e', '#e05a5a', '#4ea89b', '#fff5dc'],
          24,
          145,
        );
        this.audio.playSfx('gift_open');
        triggerHaptic('celebrate');
        this.callbacks.onGiftRevealed(event);
      },
      onEmote: (event) => {
        const now = Date.now();
        const meta = EMOTE_META[event.emote];
        const durationMs = event.durationMs ?? meta.durationMs;
        const expiresAt = now + durationMs;

        if (event.groupId && event.participantIds && event.participantIds.length > 0) {
          const participants = event.participantIds;
          const existingGroup = this.emotes.find((e) => e.groupId === event.groupId && e.expiresAt > now);
          const startedAt = existingGroup ? existingGroup.startedAt : now;
          const groupExpiresAt = existingGroup ? Math.max(existingGroup.expiresAt, expiresAt) : expiresAt;
          const participantSet = new Set(participants);
          this.emotes = this.emotes.filter((e) => !participantSet.has(e.playerId));
          participants.forEach((pid, index) => {
            this.emotes.push({
              playerId: pid,
              emote: event.emote,
              startedAt,
              expiresAt: groupExpiresAt,
              groupId: event.groupId,
              participantIds: [...participants],
              groupIndex: index,
              groupSize: participants.length,
            });
          });

          const maxCount = meta.maxParticipants ?? (meta.category === 'couple' ? 2 : 4);
          this.danceInvites.set(event.groupId, {
            groupId: event.groupId,
            emote: event.emote,
            hostName: this.danceInvites.get(event.groupId)?.hostName ?? event.playerName,
            currentCount: participants.length,
            maxCount,
            expiresAt: groupExpiresAt,
            participantIds: [...participants],
          });

          const actor = this.latestSnapshot?.players.find((p) => p.id === event.playerId);
          if (actor) {
            const colors =
              meta.category === 'couple'
                ? ['#ff85b3', '#ffc2d9', '#ffe082']
                : ['#74daff', '#ffe082', '#a8ff99', '#ff9bb3'];
            this.renderer.spawnBurst(actor.position.x, actor.position.y - 24, colors, 14, 95);
          }

          if (!existingGroup) {
            if (event.playerId !== this.localPlayerId && !participants.includes(this.localPlayerId ?? '')) {
              this.callbacks.onEventNotice(
                `${event.playerName} started ${meta.label}! Tap Join Dance to hop in.`,
              );
            } else if (participants.length >= 2) {
              this.callbacks.onBannerToast({
                title: `${meta.symbol} ${meta.label}!`,
                subtitle: `${participants.length} dancers synced together`,
                tone: meta.category === 'couple' ? 'fun' : 'gold',
              });
            }
          }
          this.emitJoinableDance(now);
        } else {
          this.emotes = this.emotes.filter((e) => e.playerId !== event.playerId);
          this.emotes.push({
            playerId: event.playerId,
            emote: event.emote,
            startedAt: now,
            expiresAt,
          });
          // Remove player from any cached dance invite list
          for (const [gid, inv] of this.danceInvites) {
            if (inv.participantIds.includes(event.playerId)) {
              inv.participantIds = inv.participantIds.filter((pid) => pid !== event.playerId);
              inv.currentCount = inv.participantIds.length;
              if (inv.currentCount === 0) {
                this.danceInvites.delete(gid);
              }
            }
          }
          if (event.emote === 'slap') {
            this.audio.playSfx('slap');
            triggerHaptic('hit');
            if (event.playerId === this.localPlayerId && event.targetPlayerId) {
              this.callbacks.onLocalSlap?.(event.targetPlayerId, now + COOLDOWN_SLAP_MS);
            }
            const actor = this.latestSnapshot?.players.find((p) => p.id === event.playerId);
            const target = event.targetPlayerId
              ? this.latestSnapshot?.players.find((p) => p.id === event.targetPlayerId)
              : undefined;
            if (target) {
              const dx = actor ? target.position.x - actor.position.x : 1;
              const dy = actor ? target.position.y - actor.position.y : 0;
              const len = Math.hypot(dx, dy) || 1;
              this.hitFlashByPlayer.set(target.id, now + 260);
              this.slapRecoilByPlayer.set(target.id, {
                until: now + 900,
                dirX: dx / len,
                dirY: dy / len,
              });
              this.renderer.spawnBurst(
                target.position.x,
                target.position.y - 24,
                ['#ff8fa3', '#ffe082', '#ffffff', '#ff5c8a'],
                14,
                115,
              );
              this.renderer.spawnImpactText(
                target.position.x,
                target.position.y - 36,
                'SLAP!',
                '#ffd6dc',
              );
              this.renderer.triggerScreenShake(6, 175);
            } else if (actor) {
              this.renderer.spawnBurst(
                actor.position.x,
                actor.position.y - 22,
                ['#ff8fa3', '#ffe082'],
                10,
                85,
              );
            }
            this.callbacks.onBannerToast({
              title: `👋 ${event.playerName} slapped ${event.targetName ?? 'someone'}!`,
              subtitle: 'Cheeky teasing slap!',
              tone: 'fun',
            });
          } else if (meta.category === 'dance' || meta.category === 'action') {
            const actor = this.latestSnapshot?.players.find((p) => p.id === event.playerId);
            if (actor) {
              const burstColors =
                event.emote === 'dance_disco'
                  ? ['#ff66cc', '#66e0ff', '#ffe066', '#b388ff']
                  : event.emote === 'clap'
                    ? ['#ffe082', '#fff5cc', '#f2b84b']
                    : ['#ffe082', '#ff9bb3', '#7de0cf'];
              this.renderer.spawnBurst(actor.position.x, actor.position.y - 20, burstColors, 10, 75);
            }
          }
          this.emitJoinableDance(now);
        }
        this.emitActiveLocalDance(now);
      },
      onEmoteCancelled: (event) => {
        const now = Date.now();
        this.emotes = this.emotes.filter((e) => e.playerId !== event.playerId);
        for (const [gid, inv] of this.danceInvites) {
          if (inv.participantIds.includes(event.playerId)) {
            inv.participantIds = inv.participantIds.filter((pid) => pid !== event.playerId);
            inv.currentCount = inv.participantIds.length;
            if (inv.currentCount === 0) {
              this.danceInvites.delete(gid);
            }
          }
        }
        // Re-index any remaining participants in active groups so links stay tidy
        for (const [gid, inv] of this.danceInvites) {
          const remaining = this.emotes.filter((e) => e.groupId === gid && e.expiresAt > now);
          remaining.forEach((entry, idx) => {
            entry.participantIds = [...inv.participantIds];
            entry.groupIndex = idx;
            entry.groupSize = remaining.length;
          });
        }
        this.emitJoinableDance(now);
        this.emitActiveLocalDance(now);
      },
      onFinale: (event) => {
        this.finaleUntil = Date.now() + 7500;
        this.renderer.spawnConfettiShower(this.world.width, 45);
        this.audio.playSfx('finale');
        triggerHaptic('celebrate');
        this.callbacks.onBannerToast({
          title: 'HAPPY BIRTHDAY FINALE!',
          subtitle: event.reason,
          tone: 'gold',
        });
      },
      onSessionRestored: (data) => {
        this.inRoom = true;
        this.localPlayerId = data.playerId;
        this.localRole = data.role;
        this.latestSnapshot = data.snapshot;
        this.roomPaused = data.snapshot.phase !== 'active';
        this.pausedReason = data.snapshot.pausedReason;
        this.entityManager.setLocalPlayerId(data.playerId);
        this.entityManager.applySnapshot(data.snapshot);
        this.audio.syncDjState(data.snapshot.dj);
        this.shouldSnapCamera = true;
        this.inputManager.setEnabled(true);
        this.callbacks.onSessionChange({
          roomCode: data.roomCode,
          playerId: data.playerId,
          role: data.role,
        });
        this.callbacks.onSnapshot(data.snapshot);
        this.callbacks.onEventNotice('Reconnected to the party.');
      },
      onSessionExpired: (error) => {
        this.exitToMenuState();
        this.callbacks.onSessionExpired(error);
      },
      onRttUpdate: (rtt, serverOffsetMs) => {
        this.audio.setServerClockOffset(serverOffsetMs);
        this.callbacks.onRttUpdate(rtt);
      },
    });

    this.loop = new GameLoop({
      onFixedTick: (dtSeconds) => this.handleFixedTick(dtSeconds),
      onFrame: (dtMs, elapsedMs) => this.handleFrame(dtMs, elapsedMs),
    });
  }

  attachCanvas(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (this.ctx) {
      this.ctx.imageSmoothingEnabled = false;
    }

    const parent = canvas.parentElement ?? canvas;
    const measure = () => {
      const rect = parent.getBoundingClientRect();
      this.containerWidth = Math.max(240, Math.floor(rect.width));
      this.containerHeight = Math.max(200, Math.floor(rect.height));
    };
    measure();

    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => measure());
      this.resizeObserver.observe(parent);
    }

    this.inputManager.attach();
    this.inputManager.setEnabled(this.inRoom);
    this.bindCanvasAimListeners(canvas);
    this.network.connect();
    this.loop.start();
  }

  private bindCanvasAimListeners(canvas: HTMLCanvasElement): void {
    this.canvasPointerCleanup?.();

    const updateAimFromPointer = (clientX: number, clientY: number) => {
      if (!this.inRoom || this.roomPaused || !this.localPlayerId) return;
      const localPos = this.entityManager.getLocalPosition();
      if (!localPos) return;
      const rect = canvas.getBoundingClientRect();
      const transform = this.camera.computeTransform(this.containerWidth, this.containerHeight);
      const worldX = (clientX - rect.left - transform.offsetX) / transform.scale;
      const worldY = (clientY - rect.top - transform.offsetY) / transform.scale;
      const dx = worldX - localPos.x;
      const dy = worldY - (localPos.y - 6);
      const mag = Math.hypot(dx, dy);
      if (mag > 10) {
        this.cakeAim = { dirX: dx / mag, dirY: dy / mag };
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      // Enable direct mouse/pen drag aiming on desktop canvas without interfering with touch joystick
      if (event.pointerType === 'touch' || event.button !== 0 || !this.inRoom || this.roomPaused) {
        return;
      }
      this.audio.unlock();
      this.canvasAimPointerId = event.pointerId;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      updateAimFromPointer(event.clientX, event.clientY);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (this.canvasAimPointerId !== event.pointerId) return;
      updateAimFromPointer(event.clientX, event.clientY);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (this.canvasAimPointerId !== event.pointerId) return;
      this.canvasAimPointerId = null;
      const aim = this.cakeAim;
      this.cakeAim = null;
      try {
        if (canvas.hasPointerCapture(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore
      }
      if (aim) {
        void this.throwCakeBall(aim.dirX, aim.dirY);
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (this.canvasAimPointerId !== event.pointerId) return;
      this.canvasAimPointerId = null;
      this.cakeAim = null;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('lostpointercapture', onPointerCancel);

    this.canvasPointerCleanup = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onPointerCancel);
    };
  }

  detachCanvas(): void {
    this.canvasPointerCleanup?.();
    this.canvasPointerCleanup = null;
    this.canvasAimPointerId = null;
    this.cakeAim = null;
    this.loop.stop();
    this.inputManager.detach();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas = null;
    this.ctx = null;
  }

  setTouchMovement(x: number, y: number): void {
    this.inputManager.setTouchVector(x, y);
  }

  setCakeAim(aim: { x: number; y: number } | null): void {
    if (!aim) {
      this.cakeAim = null;
      return;
    }
    const mag = Math.hypot(aim.x, aim.y);
    if (mag < 0.1) {
      this.cakeAim = null;
      return;
    }
    this.cakeAim = { dirX: aim.x / mag, dirY: aim.y / mag };
  }

  triggerCelebrationBurst(): void {
    this.finaleUntil = Math.max(this.finaleUntil, Date.now() + 4500);
    this.renderer.spawnConfettiShower(this.world.width, 40);
    this.audio.playSfx('finale');
    triggerHaptic('celebrate');
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  getAudioSettings(): AudioSettings {
    return this.audio.getSettings();
  }

  updateAudioSettings(partial: Partial<AudioSettings>): void {
    this.audio.unlock();
    this.audio.updateSettings(partial);
    this.callbacks.onAudioSettingsChange(this.audio.getSettings());
  }

  async enterMainRoom(playerName: string, role: PlayerRole): Promise<RoomActionResult<SessionJoinedData>> {
    this.audio.unlock();
    const result = await this.network.enterMainRoom(playerName, role);
    if (result.ok) {
      this.enterRoom(result.data);
    }
    return result;
  }

  async leaveRoom(): Promise<void> {
    await this.network.leaveRoom();
    this.exitToMenuState();
  }

  // === DEDICATED GAMEPLAY ACTIONS ===

  async controlDj(action: DjAction, trackId?: string, lightingMode?: LightingMode): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlDj(action, trackId, lightingMode);
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async playLocalDjFile(file: File): Promise<void> {
    if (!this.inRoom) return;
    this.audio.unlock();
    try {
      const loaded = await this.audio.loadLocalDjFile(file);
      const res = await this.network.controlDj(
        'set_custom_track',
        undefined,
        undefined,
        loaded.title,
        loaded.durationMs,
      );
      if (!res.ok) {
        this.audio.clearLocalDjFile();
        this.callbacks.onEventNotice(res.error.message);
        return;
      }
      this.callbacks.onBannerToast({
        title: `Now streaming: ${loaded.title}`,
        subtitle: 'Playing directly from your device (not stored on server)',
        tone: 'fun',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not load that audio file on your device.';
      this.callbacks.onEventNotice(message);
    }
  }

  async clearLocalDjFile(): Promise<void> {
    this.audio.clearLocalDjFile();
    await this.controlDj('clear_custom_track');
  }

  async setLightingMode(mode: LightingMode): Promise<void> {
    await this.controlDj('set_lighting', undefined, mode);
  }

  async cycleLightingNearDj(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    if (!elig.nearDj) return;
    const current = this.latestSnapshot?.dj.lightingMode ?? 'normal';
    const next: LightingMode =
      current === 'normal' ? 'party' : current === 'party' ? 'natural' : 'normal';
    await this.setLightingMode(next);
  }

  async controlTv(action: TvAction, imageId?: string): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlTv(action, imageId);
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async toggleWindow(windowIndex?: number): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('toggle_window', { windowIndex });
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async setAllWindows(closed: boolean): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('set_all_windows', { closed });
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async toggleFireplace(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('toggle_fireplace');
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async toggleCandles(candleTarget?: CandleTargetId): Promise<void> {
    this.audio.unlock();
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    const target = candleTarget ?? elig.nearCandleTarget;
    if (!target) return;
    const res = await this.network.controlAmbiance('toggle_candles', { candleTarget: target });
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async toggleNearbyCandles(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    if (!elig.nearCandleTarget) return;
    await this.toggleCandles(elig.nearCandleTarget);
  }

  async toggleFridge(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('toggle_fridge');
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async takeFridgeCake(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('take_fridge_cake');
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('pop');
      this.audio.playSfx('slice');
    }
  }

  async placeFreshCake(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.controlAmbiance('place_fresh_cake');
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('celebrate');
      this.audio.playSfx('unlock');
    }
  }

  async toggleSeat(seatId?: string): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.toggleSeat(seatId);
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('pop');
    }
  }

  async spinBottle(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.spinBottle();
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('pop');
    }
  }

  async takeDrink(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.controlMinibar('take_drink');
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      this.audio.playSfx('drink');
      triggerHaptic('pop');
    }
  }

  async takeSmoke(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.controlMinibar('take_smoke');
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      this.audio.playSfx('smoke');
      triggerHaptic('pop');
    }
  }

  async spillDrink(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.controlMinibar('spill_drink');
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('pop');
    }
  }

  async useToilet(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.useToilet();
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    } else {
      triggerHaptic('pop');
    }
  }

  async controlStaff(action: StaffAction, npcId?: string): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.controlStaff(action, npcId);
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
      return;
    }
    const pos = this.entityManager.getLocalPosition();
    switch (action) {
      case 'request_drink':
        this.audio.playSfx('drink');
        triggerHaptic('pop');
        break;
      case 'request_snack':
        this.audio.playSfx('slice');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnImpactText(
            pos.x,
            pos.y - 42,
            res.data.snackLabel ? `+${res.data.snackLabel}` : '+Snack!',
            '#ffe082',
          );
        }
        break;
      case 'eat_snack':
        this.audio.playSfx('eat');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 24,
            ['#f5c16c', '#ffe6a3', '#ff9bb3', '#ffffff'],
            14,
            100,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 46, 'Yum!', '#ffe6a3');
        }
        break;
      case 'dinner_accept':
        this.audio.playSfx('pop');
        triggerHaptic('pop');
        this.callbacks.onBannerToast({
          title: 'Dinner Ordered!',
          subtitle: 'Aisha is bringing it from the Waitress Corner.',
          tone: 'gold',
        });
        break;
      case 'dinner_decline':
        triggerHaptic('pop');
        break;
      case 'eat_dinner':
        this.audio.playSfx('eat');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 24,
            ['#ffe082', '#ff9bb3', '#a6e3a1', '#fff5d6'],
            18,
            115,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 46, 'Delicious!', '#ffe6a3');
        }
        break;
      case 'give_dancer_snack':
      case 'give_dancer_drink':
        this.audio.playSfx('gift_open');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 26,
            ['#ff6b9d', '#ffb3d1', '#ffe082', '#ffffff'],
            18,
            120,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 48, 'Mwah! 😘', '#ff9ec4');
        }
        this.callbacks.onBannerToast({
          title: `${res.data.dancerName ?? 'She'} is blowing you kisses! 😘`,
          subtitle: 'Close Dance & Kiss Back unlocked!',
          tone: 'fun',
        });
        break;
      case 'dancer_dance':
        await this.sendEmote('dance_disco');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 24,
            ['#7de0cf', '#ffe082', '#ff9bb3', '#ffffff'],
            14,
            95,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 46, '♪ Dance!', '#7de0cf');
        }
        this.callbacks.onBannerToast({
          title: `Dancing with ${res.data.dancerName ?? 'her'}! ♪`,
          subtitle: 'Give her a snack or drink to unlock Close Dance!',
          tone: 'fun',
        });
        break;
      case 'dancer_join':
        this.audio.playSfx('feed');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 26,
            ['#ff85b3', '#ffb3d1', '#ffd6a5', '#fff0f6'],
            20,
            95,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 50, '💕 Hold Close', '#ffb3d1');
        }
        this.callbacks.onBannerToast({
          title: `Close dancing with ${res.data.dancerName ?? 'her'}! 💕`,
          subtitle: 'Holding each other close to the music...',
          tone: 'fun',
        });
        break;
      case 'dancer_kiss':
        this.audio.playSfx('feed');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 28,
            ['#ff4d88', '#ff99c2', '#ffd6e7', '#ffe082'],
            22,
            125,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 50, '💋 💕', '#ff85b3');
        }
        this.callbacks.onBannerToast({
          title: `Sweet kiss with ${res.data.dancerName ?? 'her'}! 💋`,
          subtitle: 'Mwah!',
          tone: 'fun',
        });
        break;
      case 'dancer_dismiss':
        triggerHaptic('pop');
        break;
      case 'gf_dance':
        await this.sendEmote('dance_disco');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 24,
            ['#ff85b3', '#ffe082', '#ffb3d1', '#ffffff'],
            16,
            100,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 46, '♪ Baby!', '#ffb3d1');
        }
        this.callbacks.onBannerToast({
          title: 'Dancing with Maya! 💕',
          subtitle: 'You two look adorable together!',
          tone: 'fun',
        });
        break;
      case 'gf_close_dance':
        this.audio.playSfx('feed');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 26,
            ['#ff6b9d', '#ffb3d1', '#ffd6a5', '#fff0f6'],
            22,
            100,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 50, '💕 Hold Close', '#ff9ec4');
        }
        this.callbacks.onBannerToast({
          title: 'Close dancing with Maya! 💕',
          subtitle: 'Holding your love close...',
          tone: 'fun',
        });
        break;
      case 'gf_kiss':
        this.audio.playSfx('feed');
        triggerHaptic('pop');
        if (pos) {
          this.renderer.spawnBurst(
            pos.x,
            pos.y - 28,
            ['#ff3b7f', '#ff99c2', '#ffd6e7', '#ffe082'],
            24,
            125,
          );
          this.renderer.spawnImpactText(pos.x, pos.y - 50, '💋 💕', '#ff6b9d');
        }
        this.callbacks.onBannerToast({
          title: 'Sweet kiss with Maya! 💋',
          subtitle: 'Happy Birthday, love!',
          tone: 'fun',
        });
        break;
      case 'gf_dismiss':
        triggerHaptic('pop');
        break;
    }
  }

  getDjPlaybackProgress(): { elapsedMs: number; durationMs: number; ratio: number } {
    return this.audio.getPlaybackProgress();
  }

  async popNearestBalloon(): Promise<void> {
    this.audio.unlock();
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    if (!elig.nearestBalloon) return;
    const res = await this.network.popBalloon(elig.nearestBalloon.id);
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async unlockCake(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.unlockCake();
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async cutCake(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.cutCake();
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async pickupSlice(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.pickupSlice();
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async feedNearest(): Promise<void> {
    this.audio.unlock();
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    const res = await this.network.feedSlice(elig.feedTarget?.id);
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async smearBirthdayBoy(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.smearSlice();
    if (!res.ok) this.callbacks.onEventNotice(res.error.message);
  }

  async throwCakeBall(aimX?: number, aimY?: number): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    this.audio.unlock();
    const res = await this.network.throwCakeBall(aimX, aimY);
    if (res.ok) {
      if (this.localPlayerId) {
        this.throwAnimByPlayer.set(this.localPlayerId, Date.now() + 180);
      }
      this.audio.playSfx('throw');
      triggerHaptic('throw');
    }
  }

  async sendGift(message: string): Promise<{ ok: true } | { ok: false; message: string }> {
    this.audio.unlock();
    const res = await this.network.sendGift(message);
    if (res.ok) {
      this.callbacks.onEventNotice('Gift placed on the Gift Table!');
      return { ok: true };
    }
    return { ok: false, message: res.error.message };
  }

  async openGift(giftId: string): Promise<{ ok: true } | { ok: false; message: string }> {
    this.audio.unlock();
    const res = await this.network.openGift(giftId);
    if (res.ok) return { ok: true };
    return { ok: false, message: res.error.message };
  }

  async sendEmote(emote: PartyEmote, groupId?: string, targetPlayerId?: string): Promise<void> {
    this.audio.unlock();
    const res = await this.network.sendEmote(emote, groupId, targetPlayerId);
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    }
  }

  async cancelActiveDance(): Promise<void> {
    this.audio.unlock();
    const res = await this.network.cancelEmote();
    if (!res.ok) {
      this.callbacks.onEventNotice(res.error.message);
    }
  }

  private emitActiveLocalDance(now: number): void {
    let active: PartyEmote | null = null;
    if (this.localPlayerId) {
      const bubble = this.emotes.find((e) => e.playerId === this.localPlayerId && e.expiresAt > now);
      const cat = bubble ? EMOTE_META[bubble.emote].category : null;
      if (bubble && cat !== 'quick' && cat !== 'tease') {
        active = bubble.emote;
      }
    }
    if (active !== this.lastActiveDance) {
      this.lastActiveDance = active;
      this.callbacks.onActiveDanceChange?.(active);
    }
  }

  private emitJoinableDance(now: number): void {
    let best: JoinableDanceInvite | null = null;
    for (const [gid, inv] of this.danceInvites) {
      if (inv.expiresAt <= now || inv.currentCount === 0) {
        this.danceInvites.delete(gid);
        continue;
      }
      if (
        this.localPlayerId &&
        !inv.participantIds.includes(this.localPlayerId) &&
        inv.currentCount < inv.maxCount
      ) {
        best = {
          groupId: inv.groupId,
          emote: inv.emote,
          hostName: inv.hostName,
          currentCount: inv.currentCount,
          maxCount: inv.maxCount,
          expiresAt: inv.expiresAt,
        };
      }
    }
    const key = best ? `${best.groupId}:${best.currentCount}:${Math.ceil((best.expiresAt - now) / 1000)}` : '';
    if (key !== this.lastJoinableKey) {
      this.lastJoinableKey = key;
      this.callbacks.onJoinableDanceChange?.(best);
    }
  }

  /**
   * Desktop [E] contextual trigger — invokes the exact same dedicated server actions
   * as the separate Android buttons.
   */
  async triggerContextInteract(): Promise<void> {
    if (!this.inRoom || this.roomPaused) return;
    const elig = computeInteractionEligibility(this.latestSnapshot, this.localPlayerId);
    if (elig.canPlaceFreshCake) {
      await this.placeFreshCake();
    } else if (elig.canUnlockCake) {
      await this.unlockCake();
    } else if (elig.canCutCake) {
      await this.cutCake();
    } else if (elig.canTakeSlice) {
      await this.pickupSlice();
    } else if (elig.canSmear) {
      await this.smearBirthdayBoy();
    } else if (elig.canFeed) {
      await this.feedNearest();
    } else if (elig.nearestBalloon) {
      await this.popNearestBalloon();
    } else if (elig.nearDj) {
      this.callbacks.onOpenDjModal();
    } else if (elig.nearTv) {
      this.callbacks.onOpenTvModal();
    } else if (elig.nearFridge) {
      await this.toggleFridge();
    } else if (elig.canSendGift) {
      this.callbacks.onOpenGiftComposeModal();
    } else if (elig.canOpenGifts && elig.nearGiftCorner) {
      this.callbacks.onOpenGiftInboxModal();
    } else if (elig.nearFireplace) {
      await this.toggleFireplace();
    } else if (elig.nearWindowIndex !== null) {
      await this.toggleWindow(elig.nearWindowIndex);
    } else if (elig.nearCandleTarget === 'banquet') {
      await this.toggleCandles('banquet');
    } else if (elig.canEatDinner) {
      await this.controlStaff('eat_dinner');
    } else if (elig.hasSnack) {
      await this.controlStaff('eat_snack');
    } else if (elig.canGetSnackFromStaff && elig.nearSnacksWaitress) {
      await this.controlStaff('request_snack');
    } else if (elig.canGetDrinkFromStaff && elig.nearDrinksWaitress) {
      await this.controlStaff('request_drink');
    } else if (elig.isSitting || elig.nearSeat) {
      await this.toggleSeat(elig.nearSeat?.id);
    }
  }

  private enterRoom(data: SessionJoinedData): void {
    this.inRoom = true;
    this.localPlayerId = data.playerId;
    this.localRole = data.role;
    this.latestSnapshot = data.snapshot;
    this.roomPaused = data.snapshot.phase !== 'active';
    this.pausedReason = data.snapshot.pausedReason;
    this.entityManager.clear();
    this.entityManager.setLocalPlayerId(data.playerId);
    this.entityManager.applySnapshot(data.snapshot);
    this.audio.setLocalPlayerId(data.playerId);
    this.audio.syncDjState(data.snapshot.dj);
    this.shouldSnapCamera = true;
    this.inputManager.reset();
    this.inputManager.setEnabled(true);
    this.callbacks.onSessionChange({
      roomCode: data.roomCode,
      playerId: data.playerId,
      role: data.role,
    });
    this.callbacks.onSnapshot(data.snapshot);
  }

  private exitToMenuState(): void {
    this.inRoom = false;
    this.localPlayerId = null;
    this.localRole = null;
    this.audio.setLocalPlayerId(null);
    this.audio.clearLocalDjFile();
    this.latestSnapshot = null;
    this.roomPaused = false;
    this.pausedReason = null;
    this.shouldSnapCamera = true;
    this.emotes = [];
    this.danceInvites.clear();
    this.lastJoinableKey = '';
    this.callbacks.onJoinableDanceChange?.(null);
    this.lastActiveDance = null;
    this.callbacks.onActiveDanceChange?.(null);
    this.smoothedLocalChill = 0;
    this.lastReportedLocalChill = -1;
    this.lastReportedWarmingByFire = false;
    this.lastReportedChillActive = false;
    this.callbacks.onLocalChillChange?.({
      effectiveChill: 0,
      warmingByFire: false,
      fridgeChillActive: false,
    });
    this.finaleUntil = 0;
    this.rabbitBandStartAt = 0;
    this.cakeAim = null;
    this.canvasAimPointerId = null;
    this.entityManager.clear();
    this.camera.reset();
    this.inputManager.setEnabled(false);
    this.inputManager.reset();
    this.callbacks.onSessionChange(null);
    this.callbacks.onSnapshot(null);
  }

  private handleGameEvent(event: GameEvent): void {
    switch (event.type) {
      case 'player:joined':
        if (event.player.role === 'birthday_boy') {
          this.triggerCelebrationBurst();
          this.callbacks.onBannerToast({
            title: `Happy Birthday ${event.player.name}!`,
            subtitle: 'The Birthday Boy has entered the party!',
            tone: 'gold',
          });
          this.callbacks.onEventNotice(`Happy Birthday ${event.player.name}! The Birthday Boy joined.`);
        } else {
          this.callbacks.onEventNotice(`${event.player.name} joined the party.`);
        }
        break;
      case 'player:left':
        this.callbacks.onEventNotice(`${event.playerName} left the room.`);
        break;
      case 'player:disconnected':
        this.callbacks.onEventNotice(
          event.role === 'birthday_boy'
            ? `${event.playerName} disconnected. Slot held for 30s — party keeps going!`
            : `${event.playerName} disconnected. Slot held for 30s.`,
        );
        break;
      case 'player:reconnected':
        this.callbacks.onEventNotice(`${event.player.name} reconnected.`);
        break;
      case 'room:paused':
        this.roomPaused = true;
        this.pausedReason = event.reason;
        this.callbacks.onEventNotice(event.reason);
        break;
      case 'room:resumed':
        this.roomPaused = false;
        this.pausedReason = null;
        this.callbacks.onEventNotice('Birthday Boy is back. Room resumed.');
        break;
      case 'dj:updated':
        this.callbacks.onEventNotice(event.isPlaying ? 'DJ started the music!' : 'DJ paused the music.');
        break;
      case 'lighting:updated':
        if (event.lightingMode === 'party') {
          this.callbacks.onEventNotice(`${event.playerName} turned on Party Mode!`);
          this.callbacks.onBannerToast({
            title: 'Party Mode ON!',
            subtitle: 'Lights down — disco, fire & moonlight on',
            tone: 'gift',
          });
        } else if (event.lightingMode === 'natural') {
          this.callbacks.onEventNotice(`${event.playerName} turned off party lights (natural light only).`);
          this.callbacks.onBannerToast({
            title: 'Candlelight & Moon',
            subtitle: 'Only natural fire & moonlight remain',
            tone: 'gold',
          });
        } else {
          this.callbacks.onEventNotice(`${event.playerName} turned the room lights back on.`);
        }
        break;
      case 'tv:updated':
        this.callbacks.onEventNotice(event.isOn ? 'TV updated!' : 'TV turned off.');
        break;
      case 'ambiance:updated': {
        if (event.action === 'toggle_window') {
          this.callbacks.onEventNotice(
            event.value
              ? `${event.playerName} closed a window shutter.`
              : `${event.playerName} opened a window.`,
          );
        } else if (event.action === 'set_all_windows') {
          this.callbacks.onEventNotice(
            event.value
              ? `${event.playerName} closed all windows.`
              : `${event.playerName} opened all windows.`,
          );
        } else if (event.action === 'toggle_fireplace') {
          if (!event.value) {
            const fp = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'fireplace');
            if (fp) {
              this.renderer.spawnSmokePuff(fp.rect.x + fp.rect.width * 0.5, fp.rect.y + 76, 16);
            }
          }
          this.callbacks.onEventNotice(
            event.value
              ? `${event.playerName} lit the fireplace.`
              : `${event.playerName} put out the fireplace.`,
          );
        } else if (event.action === 'toggle_candles') {
          if (!event.value) {
            if (event.candleTarget === 'mantle') {
              const fp = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'fireplace');
              if (fp) {
                this.renderer.spawnSmokePuff(fp.rect.x + 21, fp.rect.y + 18, 6);
                this.renderer.spawnSmokePuff(fp.rect.x + fp.rect.width - 21, fp.rect.y + 18, 6);
              }
            } else if (event.candleTarget === 'banquet') {
              for (const anchor of getBanquetCandleAnchors()) {
                this.renderer.spawnSmokePuff(anchor.x, anchor.y - 22, 6);
              }
            } else if (event.candleTarget === 'cake') {
              this.renderer.spawnSmokePuff(
                PARTY_ZONES.cake_area.center.x,
                PARTY_ZONES.cake_area.center.y - 14,
                10,
              );
            }
          }
          const label =
            event.candleTarget === 'mantle'
              ? 'mantle candles'
              : event.candleTarget === 'banquet'
                ? 'table candles'
                : 'cake candles';
          this.callbacks.onEventNotice(
            event.value
              ? `${event.playerName} lit the ${label}.`
              : `${event.playerName} blew out the ${label}!`,
          );
        } else if (event.action === 'toggle_fridge') {
          this.callbacks.onEventNotice(
            event.value
              ? `${event.playerName} opened the cake fridge.`
              : `${event.playerName} closed the cake fridge.`,
          );
        } else if (event.action === 'take_fridge_cake') {
          this.callbacks.onEventNotice(`${event.playerName} took a fresh cake from the fridge!`);
        } else if (event.action === 'place_fresh_cake') {
          this.renderer.spawnBurst(
            PARTY_ZONES.cake_area.center.x,
            PARTY_ZONES.cake_area.center.y - 12,
            ['#ffe082', '#ff99b8', '#fff5e6', '#a8e6cf'],
            26,
            150,
          );
          this.callbacks.onBannerToast({
            title: 'Fresh Cake Placed!',
            subtitle: `${event.playerName} renewed the cake & relit the candles`,
            tone: 'cake',
          });
          this.callbacks.onEventNotice(
            `${event.playerName} placed a fresh cake on the table & lit the candles!`,
          );
        }
        break;
      }
      case 'balloon:popped':
        this.callbacks.onEventNotice(
          event.containedKey
            ? `${event.playerName} discovered the Golden Key!`
            : `${event.playerName} popped a balloon.`,
        );
        break;
      case 'cake:unlocked':
        this.callbacks.onEventNotice(`${event.playerName} unlocked the cake!`);
        break;
      case 'cake:cut':
        this.callbacks.onEventNotice(`${event.playerName} cut the birthday cake!`);
        break;
      case 'cake:slice_picked':
        this.callbacks.onEventNotice(`${event.playerName} grabbed a cake slice.`);
        break;
      case 'cake:fed':
        this.callbacks.onEventNotice(`${event.fromName} fed ${event.toName} cake!`);
        break;
      case 'cake:smeared':
        this.callbacks.onEventNotice(`${event.fromName} smeared frosting on ${event.toName}!`);
        break;
      case 'cake:hit':
        this.callbacks.onEventNotice(`${event.fromName} hit ${event.toName} with a cake ball!`);
        break;
      case 'gift:received':
        this.callbacks.onEventNotice(`${event.senderName} left a gift!`);
        break;
      case 'gift:opened':
        this.callbacks.onEventNotice(`Opened a gift from ${event.senderName}!`);
        break;
      case 'party:finale':
        this.callbacks.onEventNotice(event.reason);
        break;
      case 'fridge:chill':
        if (event.active) {
          this.callbacks.onBannerToast({
            title: "Brr! It's Getting Chilly!",
            subtitle: 'Someone left the cake fridge open!',
            tone: 'gift',
          });
          this.callbacks.onEventNotice('Someone left the fridge open — the room is getting chilly!');
        } else {
          this.callbacks.onEventNotice('Fridge closed — the room is warming back up.');
        }
        break;
      case 'bottle:landed':
        if (event.taggedPlayerName) {
          this.callbacks.onEventNotice(
            `${event.spunByName} spun the bottle — landed on ${event.taggedPlayerName} (${event.tagLabel})!`,
          );
        } else {
          this.callbacks.onEventNotice(
            `${event.spunByName} spun the bottle, but it pointed at an empty seat.`,
          );
        }
        break;
      case 'minibar:updated':
        if (event.action === 'take_drink') {
          this.callbacks.onEventNotice(`${event.playerName} grabbed a drink from the mini bar.`);
        } else if (event.action === 'take_smoke') {
          this.callbacks.onEventNotice(`${event.playerName} lit a smoke at the mini bar.`);
        } else if (event.action === 'spill_drink') {
          this.callbacks.onEventNotice(`${event.playerName} spilled their drink on the floor!`);
        }
        break;
      case 'player:slipped':
        this.callbacks.onEventNotice(`${event.playerName} slipped on the wet floor!`);
        break;
      case 'toilet:flushed':
        this.callbacks.onEventNotice(
          `${event.playerName} flushed the toilet and is tagged as ${event.tagLabel} for 50s!`,
        );
        break;
      case 'staff:updated':
        if (event.action === 'request_drink') {
          this.callbacks.onEventNotice(`Mia served a fresh drink to ${event.playerName}!`);
        } else if (event.action === 'request_snack') {
          this.callbacks.onEventNotice(
            `Zoya served ${event.detail ?? 'a snack'} to ${event.playerName}!`,
          );
        } else if (event.action === 'eat_snack') {
          this.callbacks.onEventNotice(`${event.playerName} enjoyed ${event.detail ?? 'a snack'}!`);
        } else if (event.action === 'dinner_accept') {
          this.callbacks.onEventNotice(
            `Aisha is preparing dinner for ${event.playerName} at the Waitress Corner.`,
          );
        } else if (event.action === 'eat_dinner') {
          this.callbacks.onEventNotice(`${event.playerName} finished a delicious dinner!`);
        } else if (event.action === 'give_dancer_snack') {
          this.callbacks.onEventNotice(
            `${event.playerName} gave a snack to ${event.detail ?? 'a dancer'} — she blew kisses!`,
          );
        } else if (event.action === 'give_dancer_drink') {
          this.callbacks.onEventNotice(
            `${event.playerName} shared a drink with ${event.detail ?? 'a dancer'} — she blew kisses!`,
          );
        } else if (event.action === 'dancer_dance') {
          this.callbacks.onEventNotice(
            `${event.playerName} danced with ${event.detail ?? 'a dancer'}! ♪`,
          );
        } else if (event.action === 'dancer_join') {
          this.callbacks.onEventNotice(
            `${event.playerName} started a close dance with ${event.detail ?? 'a dancer'}! 💕`,
          );
        } else if (event.action === 'dancer_kiss') {
          this.callbacks.onEventNotice(
            `${event.playerName} shared a playful kiss with ${event.detail ?? 'a dancer'}! 💋`,
          );
        } else if (event.action === 'gf_dance') {
          this.callbacks.onEventNotice(`${event.playerName} danced with his girlfriend Maya! 💕`);
        } else if (event.action === 'gf_close_dance') {
          this.callbacks.onEventNotice(`${event.playerName} is slow dancing closely with Maya! 💕`);
        } else if (event.action === 'gf_kiss') {
          this.callbacks.onEventNotice(`${event.playerName} kissed his girlfriend Maya! 💋`);
        }
        break;
    }
  }

  private handleFixedTick(dtSeconds: number): void {
    if (!this.inRoom || this.roomPaused) {
      return;
    }
    const moveVec = this.inputManager.getMovementVector();
    const input = this.entityManager.predictLocalInput(moveVec, dtSeconds);
    if (input) {
      this.network.sendInput(input);
    }
  }

  private handleFrame(dtMs: number, elapsedMs: number): void {
    if (!this.ctx || !this.canvas) {
      return;
    }
    this.entityManager.update(dtMs);

    if (this.inRoom) {
      const localPos = this.entityManager.getLocalPosition();
      if (localPos) {
        this.camera.follow(localPos, dtMs, this.shouldSnapCamera);
        this.shouldSnapCamera = false;

        // Attenuate DJ music volume smoothly based on distance from the DJ Corner
        const djPos = PARTY_ZONES.dj_corner.center;
        const distToDj = Math.hypot(localPos.x - djPos.x, localPos.y - djPos.y);
        const minFullDist = 190;
        const maxFadeDist = 1150;
        const minAmbientFloor = 0.12;
        const t = Math.max(0, Math.min(1, (distToDj - minFullDist) / (maxFadeDist - minFullDist)));
        const factor = 1 - t * (1 - minAmbientFloor);
        this.audio.setSpatialDistanceGain(factor);
      }
    } else {
      this.audio.setSpatialDistanceGain(1);
      const panX = this.world.width * 0.5 + Math.sin(elapsedMs * 0.00024) * 260;
      const panY = 390 + Math.sin(elapsedMs * 0.00018) * 120;
      this.camera.follow({ x: panX, y: panY }, dtMs, false);
    }

    const now = Date.now();
    if (this.emotes.length > 0) {
      this.emotes = this.emotes.filter((e) => e.expiresAt > now);
    }
    if (this.danceInvites.size > 0 || this.lastJoinableKey !== '') {
      this.emitJoinableDance(now);
    }
    this.emitActiveLocalDance(now);

    const entities = this.inRoom ? this.entityManager.getRenderableEntities() : [];
    const elig = this.inRoom
      ? computeInteractionEligibility(this.latestSnapshot, this.localPlayerId)
      : null;

    // Smoothly fade the local player's icy frost screen vignette near the lit fireplace.
    const ambiance = this.latestSnapshot?.ambiance ?? null;
    const baseChill = this.inRoom ? (ambiance?.chillIntensity ?? 0) : 0;
    const fridgeChillActive = this.inRoom && Boolean(ambiance?.fridgeChillActive);
    const fireplaceLit = ambiance ? ambiance.fireplaceLit : true;
    const localPos = this.inRoom ? this.entityManager.getLocalPosition() : null;
    const targetLocalChill =
      localPos && baseChill > 0
        ? getEffectiveChillIntensity(baseChill, localPos, fireplaceLit)
        : baseChill;
    const chillLerp = Math.min(1, Math.max(0.04, dtMs / 380));
    this.smoothedLocalChill += (targetLocalChill - this.smoothedLocalChill) * chillLerp;
    if (Math.abs(this.smoothedLocalChill - targetLocalChill) < 0.005) {
      this.smoothedLocalChill = targetLocalChill;
    }
    const localWarmth =
      localPos && baseChill > 0.05 ? getFireplaceWarmthAt(localPos, fireplaceLit) : 0;
    const warmingByFire = fridgeChillActive && localWarmth > 0.12;
    const roundedLocalChill = Math.round(this.smoothedLocalChill * 100) / 100;
    if (
      Math.abs(roundedLocalChill - this.lastReportedLocalChill) >= 0.02 ||
      (roundedLocalChill === 0 && this.lastReportedLocalChill !== 0) ||
      warmingByFire !== this.lastReportedWarmingByFire ||
      fridgeChillActive !== this.lastReportedChillActive
    ) {
      this.lastReportedLocalChill = roundedLocalChill;
      this.lastReportedWarmingByFire = warmingByFire;
      this.lastReportedChillActive = fridgeChillActive;
      this.callbacks.onLocalChillChange?.({
        effectiveChill: roundedLocalChill,
        warmingByFire,
        fridgeChillActive,
      });
    }

    this.renderer.render(
      this.ctx,
      this.containerWidth,
      this.containerHeight,
      entities,
      elapsedMs,
      dtMs,
      {
        paused: this.inRoom && this.roomPaused,
        pausedReason: this.pausedReason,
        previewMode: !this.inRoom,
        dynamic: {
          dj: this.latestSnapshot?.dj ?? null,
          tv: this.latestSnapshot?.tv ?? null,
          ambiance: this.latestSnapshot?.ambiance ?? null,
          balloons: this.latestSnapshot?.balloons.items ?? [],
          cake: this.latestSnapshot?.cake ?? null,
          bottle: this.latestSnapshot?.bottle ?? null,
          gifts: this.latestSnapshot?.gifts ?? [],
          projectiles: this.latestSnapshot?.projectiles ?? [],
          floorSplats: this.latestSnapshot?.floorSplats ?? [],
          drinkSpills: this.latestSnapshot?.drinkSpills ?? [],
          staff: this.latestSnapshot?.staff ?? null,
          highlightedBalloonId: elig?.nearestBalloon?.id ?? null,
          emotes: this.emotes,
          prompt: elig?.desktopPrompt ?? null,
          localRole: this.localRole,
          cakeUnlockAnimUntil: this.cakeUnlockAnimUntil,
          cakeCutAnimUntil: this.cakeCutAnimUntil,
          rabbitBandStartAt: this.rabbitBandStartAt,
          toiletFlushUntil: this.toiletFlushUntil,
          finaleUntil: this.finaleUntil,
          aimPreview:
            this.inRoom && this.cakeAim && this.localPlayerId
              ? {
                  playerId: this.localPlayerId,
                  dirX: this.cakeAim.dirX,
                  dirY: this.cakeAim.dirY,
                }
              : null,
          throwAnimByPlayer: this.throwAnimByPlayer,
          hitFlashByPlayer: this.hitFlashByPlayer,
          slapRecoilByPlayer: this.slapRecoilByPlayer,
        },
      },
    );
  }

  getDjProximityPercent(): number {
    return Math.round(this.audio.getSpatialGain() * 100);
  }

  dispose(): void {
    this.detachCanvas();
    this.audio.dispose();
    this.network.dispose();
    this.renderer.dispose();
  }
}
