import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  CakeSlice,
  Crown,
  Droplets,
  Flame,
  Heart,
  Minimize2,
  Moon,
  Music,
  PanelTopClose,
  PanelTopOpen,
  Refrigerator,
  RotateCw,
  Snowflake,
  Sparkles,
  Square,
  Sun,
  Target,
  UtensilsCrossed,
  Wind,
  Wine,
  X,
} from 'lucide-react';
import {
  APP_CONFIG,
  EMOTE_META,
  MAIN_ROOM_CODE,
  MAX_FRIENDS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  type CandleTargetId,
  type DjAction,
  type GiftOpenedEvent,
  type LightingMode,
  type LobbyStatus,
  type PartyEmote,
  type PlayerRole,
  type RoomSnapshot,
  type TvAction,
} from '@shared/index.ts';
import {
  GameHeader,
  GameSidebar,
  MobilePlayersDrawer,
  RoomPausedOverlay,
} from './components/GameHud.tsx';
import { JoinScreen } from './components/JoinScreen.tsx';
import { MobileControls } from './components/MobileControls.tsx';
import {
  DjModal,
  GiftComposeModal,
  GiftInboxModal,
  GiftRevealModal,
  TvModal,
} from './components/PartyModals.tsx';
import type { AudioSettings } from './game/AudioEngine.ts';
import { GameController, type JoinableDanceInvite } from './game/GameController.ts';
import { computeInteractionEligibility } from './game/interactionHelpers.ts';
import type { NetworkConnectionState } from './game/NetworkClient.ts';
import { useFullscreen } from './hooks/useFullscreen.ts';

interface ActiveSessionView {
  roomCode: string;
  playerId: string;
  role: PlayerRole;
}

interface BannerToast {
  id: number;
  title: string;
  subtitle?: string;
  tone: 'gold' | 'cake' | 'gift' | 'fun';
}

const DEFAULT_LOBBY_STATUS: LobbyStatus = {
  roomCode: MAIN_ROOM_CODE,
  playerCount: 0,
  maxPlayers: MAX_PLAYERS_PER_ROOM,
  hasBirthdayBoy: false,
  friendCount: 0,
  maxFriends: MAX_FRIENDS_PER_ROOM,
  phase: 'active',
};

const TOAST_TONES: Record<BannerToast['tone'], string> = {
  gold: 'border-[#f2c14e] bg-[#362411]/95 text-[#fff2c7]',
  cake: 'border-[#f29bb0] bg-[#3b1d26]/95 text-[#ffe6ee]',
  gift: 'border-[#c48ad1] bg-[#2e1c38]/95 text-[#f7e6ff]',
  fun: 'border-[#ff9bb3] bg-[#401b29]/95 text-[#fff0f4]',
};

function isBirthdayBoyInviteRoute(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return /^\/kunu+\/?$/i.test(window.location.pathname);
}

function detectTouchOrMobile(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const hasTouch =
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window;
  return hasTouch || window.innerWidth < 1024;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { isFullscreen, isPortrait, toggleFullscreen, enterLandscapeFullscreen } = useFullscreen();
  const [landscapePromptDismissed, setLandscapePromptDismissed] = useState(false);

  const [connectionState, setConnectionState] = useState<NetworkConnectionState>('connecting');
  const [lobbyStatus, setLobbyStatus] = useState<LobbyStatus>(DEFAULT_LOBBY_STATUS);
  const [session, setSession] = useState<ActiveSessionView | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => detectTouchOrMobile());
  const [playersDrawerOpen, setPlayersDrawerOpen] = useState(false);

  const [activeModal, setActiveModal] = useState<'none' | 'dj' | 'tv' | 'gift_compose' | 'gift_inbox'>('none');
  const [revealedGift, setRevealedGift] = useState<GiftOpenedEvent | null>(null);
  const [bannerToast, setBannerToast] = useState<BannerToast | null>(null);
  const [joinableDance, setJoinableDance] = useState<JoinableDanceInvite | null>(null);
  const [activeDance, setActiveDance] = useState<PartyEmote | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    musicVolume: 0.65,
    sfxVolume: 0.75,
    muted: false,
  });
  const [localChill, setLocalChill] = useState({
    effectiveChill: 0,
    warmingByFire: false,
    fridgeChillActive: false,
  });
  const [slapCooldowns, setSlapCooldowns] = useState<Record<string, number>>({});
  const [cooldownNow, setCooldownNow] = useState(() => Date.now());

  const [isKunuRoute] = useState<boolean>(() => isBirthdayBoyInviteRoute());
  const kunuAutoJoinAttemptedRef = useRef(false);
  const [kunuJoining, setKunuJoining] = useState<boolean>(() => isBirthdayBoyInviteRoute());
  const [showBirthdayWelcome, setShowBirthdayWelcome] = useState(false);

  const showToast = useCallback(
    (toast: { title: string; subtitle?: string; tone: 'gold' | 'cake' | 'gift' | 'fun' }) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setBannerToast({ ...toast, id: Date.now() });
      toastTimerRef.current = setTimeout(() => {
        setBannerToast(null);
      }, 3400);
    },
    [],
  );

  useEffect(() => {
    const controller = new GameController({
      onConnectionChange: (state) => setConnectionState(state),
      onLobbyStatus: (status) => setLobbyStatus(status),
      onSnapshot: (nextSnapshot) => setSnapshot(nextSnapshot),
      onSessionChange: (nextSession) => {
        setSession(nextSession);
        if (!nextSession) {
          setPlayersDrawerOpen(false);
          setActiveModal('none');
          setRevealedGift(null);
          setSlapCooldowns({});
        }
      },
      onEventNotice: (message) => setNotice(message),
      onSessionExpired: (error) => {
        setNotice(null);
        setExternalError(error.message);
      },
      onRttUpdate: (rtt) => setRttMs(rtt),
      onOpenDjModal: () => setActiveModal('dj'),
      onOpenTvModal: () => setActiveModal('tv'),
      onOpenGiftComposeModal: () => setActiveModal('gift_compose'),
      onOpenGiftInboxModal: () => setActiveModal('gift_inbox'),
      onGiftRevealed: (event) => setRevealedGift(event),
      onBannerToast: (toast) => showToast(toast),
      onAutoplayBlockedChange: (blocked) => setAutoplayBlocked(blocked),
      onAudioErrorChange: (error) => setAudioError(error),
      onAudioSettingsChange: (settings) => setAudioSettings(settings),
      onJoinableDanceChange: (invite) => setJoinableDance(invite),
      onActiveDanceChange: (emote) => setActiveDance(emote),
      onLocalSlap: (targetPlayerId, cooldownUntilMs) => {
        setCooldownNow(Date.now());
        setSlapCooldowns((prev) => ({ ...prev, [targetPlayerId]: cooldownUntilMs }));
      },
      onLocalChillChange: (info) => setLocalChill(info),
    });

    controllerRef.current = controller;
    setAudioSettings(controller.getAudioSettings());
    if (canvasRef.current) {
      controller.attachCanvas(canvasRef.current);
    }

    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      controller.dispose();
      controllerRef.current = null;
    };
  }, [showToast]);

  // Tick live countdown for any active per-friend slap cooldowns.
  useEffect(() => {
    const now = Date.now();
    const activeEntries = Object.entries(slapCooldowns).filter(([, until]) => until > now);
    if (activeEntries.length === 0) {
      return;
    }
    const timer = setInterval(() => {
      const tickNow = Date.now();
      setCooldownNow(tickNow);
      setSlapCooldowns((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [pid, until] of Object.entries(prev)) {
          if (until > tickNow) {
            next[pid] = until;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 500);
    return () => clearInterval(timer);
  }, [slapCooldowns]);

  // Automatically enable touch controls when rotating/resizing into a mobile layout.
  useEffect(() => {
    const onResize = () => {
      if (detectTouchOrMobile()) {
        setShowTouchControls(true);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Close active modal on Escape for desktop convenience.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setRevealedGift(null);
        setActiveModal('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-join /kunu visitors directly as the Birthday Boy named Kunnu
  useEffect(() => {
    if (!isKunuRoute || session !== null || kunuAutoJoinAttemptedRef.current) {
      return;
    }
    if (connectionState !== 'connected') {
      return;
    }
    kunuAutoJoinAttemptedRef.current = true;
    const controller = controllerRef.current;
    if (!controller) {
      setKunuJoining(false);
      return;
    }

    void (async () => {
      setKunuJoining(true);
      const result = await controller.enterMainRoom(APP_CONFIG.birthdayBoyName, 'birthday_boy');
      setKunuJoining(false);
      if (result.ok) {
        setShowBirthdayWelcome(true);
        controller.triggerCelebrationBurst();
      } else {
        setExternalError(
          result.error.code === 'ROLE_TAKEN'
            ? `The Birthday Boy (${APP_CONFIG.birthdayBoyName}) is already in the room! You can join as a Friend below.`
            : result.error.message,
        );
      }
    })();
  }, [isKunuRoute, connectionState, session]);

  const handleEnterRoom = async (
    playerName: string,
    role: PlayerRole,
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    const controller = controllerRef.current;
    if (!controller) {
      return { ok: false, message: 'Game client is still initializing.' };
    }
    setNotice(null);
    const result = await controller.enterMainRoom(playerName, role);
    if (result.ok) {
      return { ok: true };
    }
    return { ok: false, message: result.error.message };
  };

  const handleLeaveRoom = async () => {
    setNotice(null);
    setExternalError(null);
    setPlayersDrawerOpen(false);
    setActiveModal('none');
    setRevealedGift(null);
    setShowBirthdayWelcome(false);
    await controllerRef.current?.leaveRoom();
  };

  const handleJoystickChange = useCallback((x: number, y: number) => {
    controllerRef.current?.setTouchMovement(x, y);
  }, []);

  const handleCakeAimChange = useCallback((aim: { x: number; y: number } | null) => {
    controllerRef.current?.setCakeAim(aim);
  }, []);

  const handleThrowCake = useCallback((aimX?: number, aimY?: number) => {
    void controllerRef.current?.throwCakeBall(aimX, aimY);
  }, []);

  const handleDjControl = useCallback((action: DjAction, trackId?: string, lightingMode?: LightingMode) => {
    void controllerRef.current?.controlDj(action, trackId, lightingMode);
  }, []);

  const handleSetLighting = useCallback((mode: LightingMode) => {
    void controllerRef.current?.setLightingMode(mode);
  }, []);

  const handleTvControl = useCallback((action: TvAction, imageId?: string) => {
    void controllerRef.current?.controlTv(action, imageId);
  }, []);

  const handleToggleWindow = useCallback((windowIndex?: number) => {
    void controllerRef.current?.toggleWindow(windowIndex);
  }, []);

  const handleSetAllWindows = useCallback((closed: boolean) => {
    void controllerRef.current?.setAllWindows(closed);
  }, []);

  const handleToggleFireplace = useCallback(() => {
    void controllerRef.current?.toggleFireplace();
  }, []);

  const handleToggleCandles = useCallback((candleTarget?: CandleTargetId) => {
    void controllerRef.current?.toggleCandles(candleTarget);
  }, []);

  const handleToggleFridge = useCallback(() => {
    void controllerRef.current?.toggleFridge();
  }, []);

  const handleTakeFridgeCake = useCallback(() => {
    void controllerRef.current?.takeFridgeCake();
  }, []);

  const handlePlaceFreshCake = useCallback(() => {
    void controllerRef.current?.placeFreshCake();
  }, []);

  const handleToggleSeat = useCallback((seatId?: string) => {
    void controllerRef.current?.toggleSeat(seatId);
  }, []);

  const handleSpinBottle = useCallback(() => {
    void controllerRef.current?.spinBottle();
  }, []);

  const handleTakeDrink = useCallback(() => {
    void controllerRef.current?.takeDrink();
  }, []);

  const handleTakeSmoke = useCallback(() => {
    void controllerRef.current?.takeSmoke();
  }, []);

  const handleSpillDrink = useCallback(() => {
    void controllerRef.current?.spillDrink();
  }, []);

  const handleUseToilet = useCallback(() => {
    void controllerRef.current?.useToilet();
  }, []);

  const handleRequestDrinkFromStaff = useCallback(() => {
    void controllerRef.current?.controlStaff('request_drink');
  }, []);

  const handleRequestSnackFromStaff = useCallback(() => {
    void controllerRef.current?.controlStaff('request_snack');
  }, []);

  const handleEatSnack = useCallback(() => {
    void controllerRef.current?.controlStaff('eat_snack');
  }, []);

  const handleAcceptDinner = useCallback(() => {
    void controllerRef.current?.controlStaff('dinner_accept');
  }, []);

  const handleDeclineDinner = useCallback(() => {
    void controllerRef.current?.controlStaff('dinner_decline');
  }, []);

  const handleEatDinner = useCallback(() => {
    void controllerRef.current?.controlStaff('eat_dinner');
  }, []);

  const handleGiveSnackToDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('give_dancer_snack', npcId);
  }, []);

  const handleGiveDrinkToDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('give_dancer_drink', npcId);
  }, []);

  const handleDanceDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('dancer_dance', npcId);
  }, []);

  const handleJoinDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('dancer_join', npcId);
  }, []);

  const handleKissDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('dancer_kiss', npcId);
  }, []);

  const handleDismissDancer = useCallback((npcId: string) => {
    void controllerRef.current?.controlStaff('dancer_dismiss', npcId);
  }, []);

  const handleGfDance = useCallback(() => {
    void controllerRef.current?.controlStaff('gf_dance');
  }, []);

  const handleGfCloseDance = useCallback(() => {
    void controllerRef.current?.controlStaff('gf_close_dance');
  }, []);

  const handleGfKiss = useCallback(() => {
    void controllerRef.current?.controlStaff('gf_kiss');
  }, []);

  const handleGfDismiss = useCallback(() => {
    void controllerRef.current?.controlStaff('gf_dismiss');
  }, []);

  const handleSendEmote = useCallback((emote: PartyEmote, groupId?: string) => {
    void controllerRef.current?.sendEmote(emote, groupId);
  }, []);

  const handleSlap = useCallback((targetPlayerId: string) => {
    void controllerRef.current?.sendEmote('slap', undefined, targetPlayerId);
  }, []);

  const handleCancelDance = useCallback(() => {
    void controllerRef.current?.cancelActiveDance();
  }, []);

  const handleUpdateAudioSettings = useCallback((partial: Partial<AudioSettings>) => {
    controllerRef.current?.updateAudioSettings(partial);
  }, []);

  const isInGame = session !== null && snapshot !== null;
  const isBirthdayBoy = session?.role === 'birthday_boy';

  const eligibility = useMemo(
    () => computeInteractionEligibility(snapshot, session?.playerId ?? null),
    [snapshot, session?.playerId],
  );
  const slapCooldownSec =
    eligibility.slapTarget && slapCooldowns[eligibility.slapTarget.id]
      ? Math.max(0, Math.ceil((slapCooldowns[eligibility.slapTarget.id] - cooldownNow) / 1000))
      : 0;

  return (
    <div
      className={`flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#1b120e] text-[#f7ede2] ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {isInGame && !isFullscreen && (
        <GameHeader
          snapshot={snapshot}
          localPlayerId={session.playerId}
          connectionState={connectionState}
          rttMs={rttMs}
          isFullscreen={isFullscreen}
          showTouchControls={showTouchControls}
          playersDrawerOpen={playersDrawerOpen}
          audioMuted={audioSettings.muted}
          onToggleFullscreen={() => void toggleFullscreen()}
          onToggleTouchControls={() => setShowTouchControls((prev) => !prev)}
          onTogglePlayersDrawer={() => setPlayersDrawerOpen((prev) => !prev)}
          onOpenDjModal={() => setActiveModal('dj')}
          onOpenGiftModal={() => setActiveModal(isBirthdayBoy ? 'gift_inbox' : 'gift_compose')}
          onSendEmote={handleSendEmote}
          onLeaveRoom={() => void handleLeaveRoom()}
        />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-[#1b120e]">
          <canvas
            ref={canvasRef}
            data-testid="game-canvas"
            className="pixel-canvas block h-full w-full"
            aria-label="Birthday Party Room game world"
          />

          {!isInGame && kunuJoining && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-[#1b120e]/85 p-6 backdrop-blur-sm"
              data-testid="kunu-loading-screen"
            >
              <div className="rpg-panel max-w-sm rounded-xl border-2 border-[#f2c14e] bg-[#2a1a12]/95 px-6 py-7 text-center">
                <Crown className="mx-auto mb-3 h-10 w-10 animate-bounce text-[#f2c14e]" aria-hidden="true" />
                <h1 className="font-display text-base font-bold text-[#ffe6a3]">
                  Welcome, {APP_CONFIG.birthdayBoyName}!
                </h1>
                <p className="mt-2 text-xs text-[#e6cfba]">
                  Rolling out the carpet for the Birthday Boy...
                </p>
              </div>
            </div>
          )}

          {!isInGame && !kunuJoining && (
            <div className="absolute inset-0">
              <JoinScreen
                connectionState={connectionState}
                lobbyStatus={lobbyStatus}
                externalError={externalError}
                isFullscreen={isFullscreen}
                onToggleFullscreen={() => void toggleFullscreen()}
                onClearExternalError={() => setExternalError(null)}
                onEnterRoom={handleEnterRoom}
              />
            </div>
          )}

          {/* Minimal exit fullscreen control (keeps fullscreen view completely clean) */}
          {isInGame && isFullscreen && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              data-testid="btn-exit-fullscreen"
              aria-label="Exit fullscreen"
              className="absolute top-3 right-3 z-30 inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#8f6142]/65 bg-[#1f130d]/65 text-[#f2e2ce] backdrop-blur-[2px] transition-colors hover:border-[#e6b355] hover:bg-[#261812]/90 focus-visible:outline-2 focus-visible:outline-[#f2c14e]"
              style={{ marginTop: 'env(safe-area-inset-top)', marginRight: 'env(safe-area-inset-right)' }}
            >
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {/* Subtle autoplay-blocked prompt when music is active */}
          {isInGame && autoplayBlocked && activeModal === 'none' && (
            <button
              type="button"
              onClick={() => controllerRef.current?.unlockAudio()}
              data-testid="btn-autoplay-unlock"
              className="absolute top-3 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[#f2c14e] bg-[#362210]/92 px-3.5 py-1.5 text-xs font-semibold text-[#ffe8a3] shadow-lg backdrop-blur-sm"
            >
              <Music className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tap for party music</span>
            </button>
          )}

          {/* Non-blocking portrait landscape request prompt */}
          {isInGame && isPortrait && !landscapePromptDismissed && !showBirthdayWelcome && (
            <div
              data-testid="landscape-prompt"
              className="rpg-panel absolute top-14 left-1/2 z-30 flex w-[min(92vw,340px)] -translate-x-1/2 items-center justify-between gap-2 rounded-lg border border-[#e6b355]/85 bg-[#2a1b12]/94 px-3 py-2 text-xs text-[#ffeec9] backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={() => void enterLandscapeFullscreen()}
                data-testid="btn-request-landscape"
                className="flex min-w-0 flex-1 items-center gap-2 text-left font-medium"
              >
                <RotateCw className="h-4 w-4 shrink-0 text-[#f2c14e]" aria-hidden="true" />
                <span className="truncate">Tap for Landscape Fullscreen</span>
              </button>
              <button
                type="button"
                onClick={() => setLandscapePromptDismissed(true)}
                aria-label="Dismiss rotate prompt"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#cbb5a2] hover:bg-[#3f281b] hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Non-blocking icy frost vignette & badge when the fridge is left open >= 20s; fades near the lit fireplace */}
          {isInGame && (localChill.effectiveChill > 0.01 || localChill.fridgeChillActive) && (
            <>
              {localChill.effectiveChill > 0.01 && (
                <div
                  aria-hidden="true"
                  data-testid="fridge-chill-overlay"
                  className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-300"
                  style={{
                    opacity: Math.min(1, localChill.effectiveChill),
                    boxShadow:
                      'inset 0 0 110px rgba(155, 222, 255, 0.55), inset 0 0 28px rgba(215, 244, 255, 0.65)',
                  }}
                />
              )}
              {localChill.fridgeChillActive && (
                <div
                  role="status"
                  data-testid="fridge-chill-badge"
                  className={`pointer-events-none absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold shadow-lg backdrop-blur-sm transition-colors duration-300 ${
                    localChill.warmingByFire
                      ? 'border-[#ffcf78]/85 bg-[#4a2610]/88 text-[#fff0d4]'
                      : 'border-[#a8e2ff]/85 bg-[#123047]/88 text-[#e6f7ff]'
                  }`}
                >
                  {localChill.warmingByFire ? (
                    <>
                      <Flame className="h-3.5 w-3.5 text-[#ffb854]" aria-hidden="true" />
                      <span>
                        {localChill.effectiveChill <= 0.05
                          ? 'Cozy by the fire'
                          : 'Warming up by the fire'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Snowflake className="h-3.5 w-3.5 animate-pulse text-[#9be0ff]" aria-hidden="true" />
                      <span>Fridge left open — getting chilly!</span>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {/* Brief celebration / action toast */}
          {isInGame && bannerToast && (
            <div
              key={bannerToast.id}
              role="status"
              data-testid="banner-toast"
              className={`rpg-panel pointer-events-none absolute top-14 left-1/2 z-30 w-[min(90vw,340px)] -translate-x-1/2 rounded-lg border px-4 py-2.5 text-center backdrop-blur-sm ${TOAST_TONES[bannerToast.tone]}`}
            >
              <div className="font-display text-xs font-bold tracking-wide">{bannerToast.title}</div>
              {bannerToast.subtitle && (
                <div className="mt-0.5 text-xs opacity-90">{bannerToast.subtitle}</div>
              )}
            </div>
          )}

          {/* Non-blocking dining table prompt when Aisha asks "Sir, wanna eat?" */}
          {isInGame &&
            activeModal === 'none' &&
            eligibility.isSitting &&
            eligibility.dinnerOrder?.status === 'asking' && (
              <div
                role="dialog"
                aria-label="Aisha dinner offer"
                data-testid="dinner-offer-prompt"
                className="rpg-panel pointer-events-auto absolute top-20 left-1/2 z-30 w-[min(90vw,320px)] -translate-x-1/2 rounded-xl border-2 border-[#f2c14e] bg-[#2c1a2e]/96 px-4 py-3 text-center shadow-[0_10px_28px_rgba(0,0,0,0.5)] backdrop-blur-sm"
              >
                <div className="flex items-center justify-center gap-1.5 font-display text-[11px] font-bold tracking-wide text-[#ffe082] uppercase">
                  <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Aisha · Dining</span>
                </div>
                <div className="mt-1 text-sm font-semibold text-[#fff5e8]">
                  &ldquo;Sir, wanna eat?&rdquo;
                </div>
                {eligibility.hasDrinkBottle && (
                  <div className="mt-0.5 text-[11px] text-[#f3d9ff]">
                    Your bar drink will be served right beside your dinner!
                  </div>
                )}
                <div className="mt-2.5 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-dinner-accept"
                    onClick={handleAcceptDinner}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border-2 border-[#ffe082] bg-[#b87b1a] px-4 text-xs font-bold text-[#fff8e6] shadow transition-transform hover:scale-105 active:scale-95"
                  >
                    <span>Yes, please!</span>
                  </button>
                  <button
                    type="button"
                    data-testid="btn-dinner-decline"
                    onClick={handleDeclineDinner}
                    className="inline-flex h-9 items-center rounded-lg border border-[#a990b8]/70 bg-[#3a253d] px-3.5 text-xs font-semibold text-[#e6d5ee] transition-colors hover:border-white"
                  >
                    <span>No thanks</span>
                  </button>
                </div>
              </div>
            )}

          {isInGame &&
            activeModal === 'none' &&
            eligibility.isSitting &&
            eligibility.dinnerOrder?.status === 'fetching' && (
              <div
                role="status"
                data-testid="dinner-fetching-badge"
                className="rpg-panel pointer-events-none absolute top-20 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[#f5c878]/85 bg-[#2c1a2e]/92 px-3.5 py-1.5 text-[11px] font-semibold text-[#fff0d4] shadow-lg backdrop-blur-sm"
              >
                <UtensilsCrossed className="h-3.5 w-3.5 text-[#ffd166]" aria-hidden="true" />
                <span>Bringing your dinner from the Waitress Corner...</span>
              </div>
            )}

          {/* Compact bottom bar when a dancer blows you kisses (keeps the scene clear!) */}
          {isInGame && activeModal === 'none' && eligibility.kissingDancer && (
            <div
              role="dialog"
              aria-label="Dancer kiss prompt"
              data-testid="dancer-kiss-prompt"
              className={`rpg-panel pointer-events-auto absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border-2 border-[#ff85b3] bg-[#361529]/95 px-3 py-1.5 shadow-[0_6px_22px_rgba(255,70,145,0.38)] backdrop-blur-sm ${
                showTouchControls
                  ? 'bottom-[70px] landscape:bottom-[62px]'
                  : 'bottom-16'
              }`}
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#fff0f6]">
                <Heart className="h-3.5 w-3.5 fill-current text-[#ff85b3]" aria-hidden="true" />
                <span>
                  {eligibility.kissingDancer.coupleDancing
                    ? `${eligibility.kissingDancer.name} · Close Dance 💕`
                    : `${eligibility.kissingDancer.name} 😘`}
                </span>
              </span>
              <button
                type="button"
                data-testid="btn-dancer-join"
                onClick={() => handleJoinDancer(eligibility.kissingDancer!.id)}
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-[#7de0cf] bg-[#1f6b64] px-3 text-[11px] font-bold text-[#e8fffb] shadow transition-transform hover:scale-105 active:scale-95"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>{eligibility.kissingDancer.coupleDancing ? 'Hold Close' : 'Close Dance'}</span>
              </button>
              <button
                type="button"
                data-testid="btn-dancer-kiss"
                onClick={() => handleKissDancer(eligibility.kissingDancer!.id)}
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-[#ffb3d1] bg-[#c9386b] px-3 text-[11px] font-bold text-white shadow transition-transform hover:scale-105 active:scale-95"
              >
                <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Kiss Back</span>
              </button>
              <button
                type="button"
                data-testid="btn-dancer-dismiss"
                onClick={() => handleDismissDancer(eligibility.kissingDancer!.id)}
                aria-label="Stop couple dance"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#a86a88]/70 bg-[#4a1e38] text-[#f5d5e6] transition-colors hover:border-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Compact bottom bar for Birthday Boy's girlfriend Maya (Dance, Close Dance, Kiss anytime!) */}
          {isInGame &&
            activeModal === 'none' &&
            !eligibility.kissingDancer &&
            eligibility.nearGirlfriend && (
              <div
                role="dialog"
                aria-label="Girlfriend Maya actions"
                data-testid="gf-action-bar"
                className={`rpg-panel pointer-events-auto absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-2 border-[#ff85b3] bg-[#361529]/95 px-2.5 py-1.5 shadow-[0_6px_22px_rgba(255,70,145,0.4)] backdrop-blur-sm ${
                  showTouchControls
                    ? 'bottom-[70px] landscape:bottom-[62px]'
                    : 'bottom-16'
                }`}
              >
                <span className="inline-flex items-center gap-1 whitespace-nowrap px-1 text-xs font-semibold text-[#fff0f6]">
                  <Heart className="h-3.5 w-3.5 fill-current text-[#ff85b3]" aria-hidden="true" />
                  <span>
                    {eligibility.nearGirlfriend.coupleDancing ? 'Maya · Close 💕' : 'Maya'}
                  </span>
                </span>
                <button
                  type="button"
                  data-testid="btn-gf-dance"
                  onClick={handleGfDance}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-[#ffd68a] bg-[#6e471a] px-2.5 text-[11px] font-bold text-[#fff5dc] shadow transition-transform hover:scale-105 active:scale-95"
                >
                  <Music className="h-3 w-3" aria-hidden="true" />
                  <span>Dance</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-gf-close-dance"
                  onClick={handleGfCloseDance}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-[#7de0cf] bg-[#1f6b64] px-2.5 text-[11px] font-bold text-[#e8fffb] shadow transition-transform hover:scale-105 active:scale-95"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>{eligibility.nearGirlfriend.coupleDancing ? 'Hold Close' : 'Close Dance'}</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-gf-kiss"
                  onClick={handleGfKiss}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-[#ffb3d1] bg-[#c9386b] px-2.5 text-[11px] font-bold text-white shadow transition-transform hover:scale-105 active:scale-95"
                >
                  <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Kiss</span>
                </button>
                {(eligibility.nearGirlfriend.coupleDancing ||
                  Boolean(eligibility.nearGirlfriend.kissingPlayerId)) && (
                  <button
                    type="button"
                    data-testid="btn-gf-dismiss"
                    onClick={handleGfDismiss}
                    aria-label="Stop couple dance"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#a86a88]/70 bg-[#4a1e38] text-[#f5d5e6] transition-colors hover:border-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

          {isInGame &&
            !showTouchControls &&
            activeModal === 'none' &&
            (activeDance ||
              joinableDance ||
              eligibility.canSlap ||
              eligibility.nearDj ||
              eligibility.nearFridge ||
              eligibility.canPlaceFreshCake ||
              (eligibility.hasFreshCake && eligibility.nearCake && eligibility.cakeTableOccupied) ||
              eligibility.hasFreshCake ||
              eligibility.hasSlice ||
              eligibility.isSitting ||
              eligibility.nearSeat ||
              eligibility.nearBottleTable ||
              eligibility.nearMiniBar ||
              eligibility.nearToilet ||
              eligibility.hasDrinkBottle ||
              eligibility.canGetDrinkFromStaff ||
              eligibility.canGetSnackFromStaff ||
              eligibility.hasSnack ||
              eligibility.canEatDinner ||
              eligibility.nearDancer ||
              eligibility.nearWindowIndex !== null ||
              eligibility.nearFireplace ||
              eligibility.nearCandleTarget !== null) && (
              <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2">
                {eligibility.canSlap && eligibility.slapTarget && (
                  <button
                    type="button"
                    data-testid="desktop-btn-slap"
                    disabled={slapCooldownSec > 0}
                    onClick={() => handleSlap(eligibility.slapTarget!.id)}
                    className={`rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 px-3.5 text-xs font-bold shadow-lg transition-transform ${
                      slapCooldownSec > 0
                        ? 'cursor-not-allowed border-[#8f5258]/70 bg-[#3a1f23]/90 text-[#d8b4b8] opacity-80'
                        : 'border-[#ff9a9e] bg-[#7a242c]/95 text-[#ffecee] hover:scale-105 active:scale-95'
                    }`}
                  >
                    <span className="text-sm leading-none" aria-hidden="true">
                      👋
                    </span>
                    <span>
                      {slapCooldownSec > 0
                        ? `Slap ${eligibility.slapTarget.name} (${slapCooldownSec}s)`
                        : `Slap ${eligibility.slapTarget.name}`}
                    </span>
                  </button>
                )}
                {activeDance && (
                  <button
                    type="button"
                    data-testid="desktop-btn-cancel-dance"
                    onClick={handleCancelDance}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ff9bb3] bg-[#6e233d]/95 px-3.5 text-xs font-bold text-[#fff0f4] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Cancel {EMOTE_META[activeDance].label}</span>
                  </button>
                )}

                {joinableDance && (
                  <button
                    type="button"
                    data-testid="desktop-btn-join-dance"
                    onClick={() => handleSendEmote(joinableDance.emote, joinableDance.groupId)}
                    className={`rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 px-3.5 text-xs font-bold shadow-lg transition-transform hover:scale-105 active:scale-95 ${
                      EMOTE_META[joinableDance.emote].category === 'couple'
                        ? 'border-[#ff9ec7] bg-[#4a1d35]/95 text-[#ffe8f2]'
                        : 'border-[#85dcff] bg-[#18384a]/95 text-[#e6f8ff]'
                    }`}
                  >
                    <span className="text-base" aria-hidden="true">
                      {EMOTE_META[joinableDance.emote].symbol}
                    </span>
                    <span>
                      Join {joinableDance.hostName}&apos;s {EMOTE_META[joinableDance.emote].label} (
                      {joinableDance.currentCount}/{joinableDance.maxCount})
                    </span>
                  </button>
                )}

                {eligibility.canPlaceFreshCake && (
                  <button
                    type="button"
                    data-testid="desktop-btn-place-cake"
                    onClick={handlePlaceFreshCake}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ffe082] bg-[#7a4b14]/95 px-3.5 text-xs font-bold text-[#fff4cc] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <CakeSlice className="h-4 w-4" aria-hidden="true" />
                    <span>Put Cake on Table</span>
                  </button>
                )}

                {eligibility.hasFreshCake && eligibility.nearCake && eligibility.cakeTableOccupied && (
                  <div
                    data-testid="desktop-cake-table-occupied-hint"
                    className="rpg-panel pointer-events-none inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#f29bb0]/75 bg-[#3b1d26]/92 px-3 text-xs font-semibold text-[#ffe6ee]"
                  >
                    <CakeSlice className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Finish or throw existing cake first!</span>
                  </div>
                )}

                {(eligibility.hasFreshCake || eligibility.hasSlice) && (
                  <button
                    type="button"
                    data-testid="desktop-btn-throw-held-cake"
                    onClick={() => handleThrowCake()}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ff9bb3] bg-[#78263b]/95 px-3.5 text-xs font-bold text-[#fff0f4] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Target className="h-4 w-4" aria-hidden="true" />
                    <span>{eligibility.hasFreshCake ? 'Throw Cake' : 'Throw Slice'}</span>
                  </button>
                )}

                {(eligibility.isSitting || eligibility.nearSeat) && (
                  <button
                    type="button"
                    data-testid="desktop-btn-toggle-seat"
                    onClick={() => handleToggleSeat(eligibility.nearSeat?.id)}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#7de0cf] bg-[#1b4a46]/95 px-3.5 text-xs font-bold text-[#e8fffb] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Armchair className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {eligibility.isSitting
                        ? 'Stand Up'
                        : `Sit on ${eligibility.nearSeat?.label ?? 'Seat'}`}
                    </span>
                  </button>
                )}

                {eligibility.nearBottleTable && (
                  <button
                    type="button"
                    data-testid="desktop-btn-spin-bottle"
                    disabled={eligibility.isBottleSpinning}
                    onClick={handleSpinBottle}
                    className={`rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 px-3.5 text-xs font-bold shadow-lg transition-transform ${
                      eligibility.isBottleSpinning
                        ? 'cursor-not-allowed border-[#b89b5e]/70 bg-[#3a2d18]/90 text-[#e6d5b3] opacity-80'
                        : 'border-[#ffe082] bg-[#5c3d12]/95 text-[#fff4cc] hover:scale-105 active:scale-95'
                    }`}
                  >
                    <RotateCw
                      className={`h-4 w-4 ${eligibility.isBottleSpinning ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{eligibility.isBottleSpinning ? 'Spinning...' : 'Spin Bottle'}</span>
                  </button>
                )}

                {eligibility.nearMiniBar && (
                  <div
                    data-testid="desktop-minibar-bar"
                    className="rpg-panel pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#8f6142]/90 bg-[#21140f]/92 px-2.5 py-2 backdrop-blur-sm"
                  >
                    <button
                      type="button"
                      data-testid="desktop-btn-take-drink"
                      onClick={handleTakeDrink}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#f2a65a]/85 bg-[#543214] px-2.5 text-xs font-semibold text-[#fff0d4] transition-colors hover:border-[#ffe0a3]"
                    >
                      <Wine className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{eligibility.hasDrinkBottle ? 'New Drink' : 'Get Drink'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="desktop-btn-take-smoke"
                      onClick={handleTakeSmoke}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#cbd5e1]/70 bg-[#2c2f36] px-2.5 text-xs font-semibold text-[#f1f5f9] transition-colors hover:border-white"
                    >
                      <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{eligibility.isSmoking ? 'Fresh Smoke' : 'Smoke'}</span>
                    </button>
                  </div>
                )}

                {eligibility.hasDrinkBottle && (
                  <button
                    type="button"
                    data-testid="desktop-btn-spill-drink"
                    onClick={handleSpillDrink}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#7fd4f5] bg-[#164259]/95 px-3.5 text-xs font-bold text-[#e6f9ff] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Droplets className="h-4 w-4" aria-hidden="true" />
                    <span>Spill</span>
                  </button>
                )}

                {eligibility.canGetDrinkFromStaff && !eligibility.nearMiniBar && (
                  <button
                    type="button"
                    data-testid="desktop-btn-staff-drink"
                    onClick={handleRequestDrinkFromStaff}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#f2a65a] bg-[#5c2536]/95 px-3.5 text-xs font-bold text-[#fff0d4] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Wine className="h-4 w-4" aria-hidden="true" />
                    <span>Order Drink</span>
                  </button>
                )}

                {eligibility.canGetSnackFromStaff && (
                  <button
                    type="button"
                    data-testid="desktop-btn-staff-snack"
                    onClick={handleRequestSnackFromStaff}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ffd166] bg-[#1f5242]/95 px-3.5 text-xs font-bold text-[#fff6dc] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                    <span>Get Snack</span>
                  </button>
                )}

                {eligibility.hasSnack && (
                  <button
                    type="button"
                    data-testid="desktop-btn-eat-snack"
                    onClick={handleEatSnack}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ff9bb3] bg-[#6e243e]/95 px-3.5 text-xs font-bold text-[#fff0f4] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                    <span>Eat {eligibility.heldSnackLabel ?? 'Snack'}</span>
                  </button>
                )}

                {eligibility.canEatDinner && (
                  <button
                    type="button"
                    data-testid="desktop-btn-eat-dinner"
                    onClick={handleEatDinner}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ffe082] bg-[#7a4b14]/95 px-3.5 text-xs font-bold text-[#fff6d6] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                    <span>Eat Dinner</span>
                  </button>
                )}

                {eligibility.canGiveSnackToDancer && eligibility.nearDancer && (
                  <button
                    type="button"
                    data-testid="desktop-btn-give-dancer-snack"
                    onClick={() => handleGiveSnackToDancer(eligibility.nearDancer!.id)}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#f5c878] bg-[#7a3f7d]/95 px-3.5 text-xs font-bold text-[#fff2ff] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                    <span>Give Snack to {eligibility.nearDancer.name}</span>
                  </button>
                )}

                {eligibility.canGiveDrinkToDancer && eligibility.nearDancer && (
                  <button
                    type="button"
                    data-testid="desktop-btn-give-dancer-drink"
                    onClick={() => handleGiveDrinkToDancer(eligibility.nearDancer!.id)}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#ffe082] bg-[#7a4214]/95 px-3.5 text-xs font-bold text-[#fff4d6] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <Wine className="h-4 w-4" aria-hidden="true" />
                    <span>Give Drink to {eligibility.nearDancer.name}</span>
                  </button>
                )}

                {eligibility.nearDancer &&
                  !(
                    eligibility.kissingDancer &&
                    eligibility.kissingDancer.id === eligibility.nearDancer.id &&
                    eligibility.kissingDancer.coupleDancing
                  ) && (
                    <button
                      type="button"
                      data-testid="desktop-btn-dance-dancer"
                      onClick={() => handleDanceDancer(eligibility.nearDancer!.id)}
                      className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#7de0cf] bg-[#1f6b64]/95 px-3.5 text-xs font-bold text-[#e8fffb] shadow-lg transition-transform hover:scale-105 active:scale-95"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Dance with {eligibility.nearDancer.name}</span>
                    </button>
                  )}

                {eligibility.nearToilet && (
                  <button
                    type="button"
                    data-testid="desktop-btn-use-toilet"
                    onClick={handleUseToilet}
                    className="rpg-panel pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#9ce2f2] bg-[#1f5568]/95 px-3.5 text-xs font-bold text-[#eafaff] shadow-lg transition-transform hover:scale-105 active:scale-95"
                  >
                    <span className="text-sm leading-none" aria-hidden="true">
                      🚽
                    </span>
                    <span>Use Toilet</span>
                  </button>
                )}

                {eligibility.nearFridge && (
                  <div
                    data-testid="desktop-fridge-bar"
                    className="rpg-panel pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#8f6142]/90 bg-[#21140f]/92 px-2.5 py-2 backdrop-blur-sm"
                  >
                    <button
                      type="button"
                      data-testid="desktop-btn-toggle-fridge"
                      onClick={handleToggleFridge}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        eligibility.fridgeIsOpen
                          ? 'border-[#96d9ff]/80 bg-[#1c3d52] text-[#e8f6ff] hover:border-[#c2ebff]'
                          : 'border-[#7de0cf]/80 bg-[#1d4a45] text-[#e6fffb] hover:border-[#a8f0e4]'
                      }`}
                    >
                      <Refrigerator className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{eligibility.fridgeIsOpen ? 'Close Fridge' : 'Open Fridge'}</span>
                    </button>
                    {eligibility.canTakeFridgeCake && (
                      <button
                        type="button"
                        data-testid="desktop-btn-take-fridge-cake"
                        onClick={handleTakeFridgeCake}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ffe082]/90 bg-[#7a4b14] px-2.5 text-xs font-semibold text-[#fff4cc] transition-colors hover:border-white"
                      >
                        <CakeSlice className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Take Cake</span>
                      </button>
                    )}
                  </div>
                )}

                {eligibility.nearDj && (
                  <div
                    data-testid="desktop-dj-lights-bar"
                    className="rpg-panel pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#8f6142]/90 bg-[#21140f]/92 px-2.5 py-2 backdrop-blur-sm"
                  >
                    <span className="mr-1 font-display text-[10px] font-bold tracking-wide text-[#f1dcc3]">
                      LIGHTS
                    </span>
                    <button
                      type="button"
                      data-testid="desktop-btn-lights-party"
                      onClick={() => handleSetLighting('party')}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        snapshot.dj.lightingMode === 'party'
                          ? 'border-[#f08cff] bg-[#522066] text-[#fde8ff] shadow-[0_0_12px_rgba(214,78,255,0.45)]'
                          : 'border-[#4a3225] bg-[#2e1c14] text-[#e0cbb5] hover:border-[#b86bd1]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Party Mode</span>
                    </button>
                    <button
                      type="button"
                      data-testid="desktop-btn-lights-natural"
                      onClick={() => handleSetLighting('natural')}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        snapshot.dj.lightingMode === 'natural'
                          ? 'border-[#96c0ff] bg-[#1e3152] text-[#e8f2ff] shadow-[0_0_12px_rgba(120,175,255,0.35)]'
                          : 'border-[#4a3225] bg-[#2e1c14] text-[#e0cbb5] hover:border-[#6895d1]'
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Party Lights Off</span>
                    </button>
                    <button
                      type="button"
                      data-testid="desktop-btn-lights-normal"
                      onClick={() => handleSetLighting('normal')}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        snapshot.dj.lightingMode === 'normal'
                          ? 'border-[#ffe082] bg-[#5e411a] text-[#fff4cc]'
                          : 'border-[#4a3225] bg-[#2e1c14] text-[#e0cbb5] hover:border-[#c89854]'
                      }`}
                    >
                      <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Room On</span>
                    </button>
                  </div>
                )}

                {(eligibility.nearWindowIndex !== null ||
                  eligibility.nearFireplace ||
                  eligibility.nearCandleTarget !== null) && (
                  <div
                    data-testid="desktop-ambiance-bar"
                    className="rpg-panel pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#8f6142]/90 bg-[#21140f]/92 px-2.5 py-2 backdrop-blur-sm"
                  >
                    {eligibility.nearWindowIndex !== null && (
                      <>
                        <button
                          type="button"
                          data-testid="desktop-btn-toggle-window"
                          onClick={() => handleToggleWindow(eligibility.nearWindowIndex ?? undefined)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#6895d1]/80 bg-[#1e3152] px-2.5 text-xs font-semibold text-[#e8f2ff] transition-colors hover:border-[#96c0ff]"
                        >
                          {eligibility.isNearestWindowClosed ? (
                            <PanelTopOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <PanelTopClose className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {eligibility.isNearestWindowClosed ? 'Open Window' : 'Close Window'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="desktop-btn-toggle-all-windows"
                          onClick={() => handleSetAllWindows(!eligibility.allWindowsClosed)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#4a3225] bg-[#2e1c14] px-2.5 text-xs font-semibold text-[#e0cbb5] transition-colors hover:border-[#96c0ff]"
                        >
                          <span>{eligibility.allWindowsClosed ? 'Open All' : 'Close All'}</span>
                        </button>
                      </>
                    )}

                    {eligibility.nearFireplace && (
                      <button
                        type="button"
                        data-testid="desktop-btn-toggle-fireplace"
                        onClick={handleToggleFireplace}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                          eligibility.fireplaceLit
                            ? 'border-[#e8a454]/80 bg-[#4f2814] text-[#ffe9cc] hover:border-[#ffd28a]'
                            : 'border-[#6895d1]/80 bg-[#1e3152] text-[#e8f2ff] hover:border-[#96c0ff]'
                        }`}
                      >
                        <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{eligibility.fireplaceLit ? 'Put Out Fire' : 'Light Fire'}</span>
                      </button>
                    )}

                    {eligibility.nearCandleTarget !== null && (
                      <button
                        type="button"
                        data-testid="desktop-btn-toggle-candles"
                        onClick={() => handleToggleCandles(eligibility.nearCandleTarget ?? undefined)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                          eligibility.isNearestCandleLit
                            ? 'border-[#f2c14e]/80 bg-[#4a3214] text-[#fff1c7] hover:border-[#ffe082]'
                            : 'border-[#6895d1]/80 bg-[#1e3152] text-[#e8f2ff] hover:border-[#96c0ff]'
                        }`}
                      >
                        {eligibility.isNearestCandleLit ? (
                          <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {eligibility.isNearestCandleLit ? 'Blow Candles' : 'Light Candles'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

          {isInGame && showTouchControls && (
            <MobileControls
              disabled={snapshot.phase !== 'active'}
              eligibility={eligibility}
              isBirthdayBoy={isBirthdayBoy}
              lightingMode={snapshot.dj.lightingMode}
              onJoystickChange={handleJoystickChange}
              onCakeAimChange={handleCakeAimChange}
              onThrowCake={handleThrowCake}
              onPopBalloon={() => void controllerRef.current?.popNearestBalloon()}
              onOpenDj={() => setActiveModal('dj')}
              onSetLighting={handleSetLighting}
              onOpenTv={() => setActiveModal('tv')}
              onToggleWindow={handleToggleWindow}
              onToggleFireplace={handleToggleFireplace}
              onToggleCandles={handleToggleCandles}
              onToggleFridge={handleToggleFridge}
              onTakeFridgeCake={handleTakeFridgeCake}
              onPlaceFreshCake={handlePlaceFreshCake}
              onOpenGift={() => setActiveModal(isBirthdayBoy ? 'gift_inbox' : 'gift_compose')}
              onUnlockCake={() => void controllerRef.current?.unlockCake()}
              onCutCake={() => void controllerRef.current?.cutCake()}
              onTakeSlice={() => void controllerRef.current?.pickupSlice()}
              onFeed={() => void controllerRef.current?.feedNearest()}
              onSmear={() => void controllerRef.current?.smearBirthdayBoy()}
              onSlap={handleSlap}
              slapCooldownSec={slapCooldownSec}
              onSendEmote={handleSendEmote}
              onCancelDance={handleCancelDance}
              onToggleSeat={handleToggleSeat}
              onSpinBottle={handleSpinBottle}
              onTakeDrink={handleTakeDrink}
              onTakeSmoke={handleTakeSmoke}
              onSpillDrink={handleSpillDrink}
              onUseToilet={handleUseToilet}
              onRequestDrinkFromStaff={handleRequestDrinkFromStaff}
              onRequestSnackFromStaff={handleRequestSnackFromStaff}
              onEatSnack={handleEatSnack}
              onEatDinner={handleEatDinner}
              onGiveSnackToDancer={handleGiveSnackToDancer}
              onGiveDrinkToDancer={handleGiveDrinkToDancer}
              onDanceDancer={handleDanceDancer}
              onJoinDancer={handleJoinDancer}
              onKissDancer={handleKissDancer}
              activeDance={activeDance}
              joinableDance={joinableDance}
            />
          )}

          {/* Special Birthday Boy welcome banner for /kunu */}
          {isInGame && showBirthdayWelcome && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Happy Birthday ${APP_CONFIG.birthdayBoyName}`}
              data-testid="birthday-welcome-banner"
              className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
            >
              <div className="rpg-panel relative w-full max-w-md overflow-hidden rounded-2xl border-2 border-[#f2c14e] bg-gradient-to-b from-[#3d2316] via-[#2b1812] to-[#21130e] p-6 text-center shadow-[0_0_50px_rgba(242,193,78,0.35)]">
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#ffe28a] bg-[#693f14] shadow-[0_0_24px_rgba(242,193,78,0.45)]">
                  <Crown className="h-9 w-9 text-[#ffe28a]" aria-hidden="true" />
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#f2c14e]/70 bg-[#4c2e12] px-3 py-1 text-[11px] font-semibold tracking-wider text-[#ffe7a3] uppercase">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Birthday Boy</span>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <h1 className="font-display mt-3 text-xl font-bold tracking-wide text-[#fff0c2] sm:text-2xl">
                  Happy Birthday, {APP_CONFIG.birthdayBoyName}!
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-[#ecd8c4]">
                  Welcome to your party room! Pop balloons to find the golden key, unlock and cut your cake, dance at the DJ booth, and open secret gifts from your friends.
                </p>
                <button
                  type="button"
                  data-testid="btn-start-birthday-party"
                  onClick={() => {
                    controllerRef.current?.unlockAudio();
                    controllerRef.current?.triggerCelebrationBurst();
                    setShowBirthdayWelcome(false);
                  }}
                  className="font-display mt-5 inline-flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#ffe7a3] bg-[#c98722] px-7 text-sm font-bold text-[#1f1208] shadow-lg transition-transform hover:bg-[#e09d32] active:scale-95"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Let&apos;s Party!</span>
                </button>
              </div>
            </div>
          )}

          {isInGame && snapshot.phase === 'paused_birthday_boy_away' && (
            <RoomPausedOverlay reason={snapshot.pausedReason} />
          )}

          {isInGame && !isFullscreen && playersDrawerOpen && (
            <MobilePlayersDrawer
              snapshot={snapshot}
              localPlayerId={session.playerId}
              notice={notice}
              connectionState={connectionState}
              onClose={() => setPlayersDrawerOpen(false)}
            />
          )}
        </main>

        {isInGame && !isFullscreen && (
          <GameSidebar
            snapshot={snapshot}
            localPlayerId={session.playerId}
            notice={notice}
          />
        )}
      </div>

      {/* Gameplay modals */}
      {isInGame && activeModal === 'dj' && (
        <DjModal
          djState={snapshot.dj}
          nearDj={eligibility.nearDj}
          localPlayerId={session.playerId}
          audioSettings={audioSettings}
          djProximityPercent={controllerRef.current?.getDjProximityPercent() ?? 100}
          autoplayBlocked={autoplayBlocked}
          audioError={audioError}
          getPlaybackProgress={() =>
            controllerRef.current?.getDjPlaybackProgress() ?? {
              elapsedMs: snapshot.dj.pausedPositionMs,
              durationMs: 15_000,
              ratio: 0,
            }
          }
          onControl={handleDjControl}
          onUploadLocalTrack={(file) => void controllerRef.current?.playLocalDjFile(file)}
          onClearLocalTrack={() => void controllerRef.current?.clearLocalDjFile()}
          onUpdateAudioSettings={handleUpdateAudioSettings}
          onUnlockAudio={() => controllerRef.current?.unlockAudio()}
          onClose={() => setActiveModal('none')}
        />
      )}

      {isInGame && activeModal === 'tv' && (
        <TvModal
          tvState={snapshot.tv}
          nearTv={eligibility.nearTv}
          onControl={handleTvControl}
          onClose={() => setActiveModal('none')}
        />
      )}

      {isInGame && activeModal === 'gift_compose' && (
        <GiftComposeModal
          onSend={async (msg) =>
            controllerRef.current
              ? controllerRef.current.sendGift(msg)
              : { ok: false, message: 'Not connected.' }
          }
          onClose={() => setActiveModal('none')}
        />
      )}

      {isInGame && activeModal === 'gift_inbox' && (
        <GiftInboxModal
          gifts={snapshot.gifts}
          onOpenGift={async (giftId) =>
            controllerRef.current
              ? controllerRef.current.openGift(giftId)
              : { ok: false, message: 'Not connected.' }
          }
          onClose={() => setActiveModal('none')}
        />
      )}

      {revealedGift && (
        <GiftRevealModal
          event={revealedGift}
          onClose={() => setRevealedGift(null)}
        />
      )}
    </div>
  );
}

export default App;
