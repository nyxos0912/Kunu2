import { useState } from 'react';
import {
  CakeSlice,
  Crown,
  Disc3,
  Gamepad2,
  Gift,
  KeyRound,
  LogOut,
  Maximize2,
  Minimize2,
  Pause,
  Smile,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BALLOON_COUNT,
  CAKE_SLICE_COUNT,
  getHeldSliceId,
  hasGoldenKey,
  type PartyEmote,
  type RoomSnapshot,
} from '@shared/index.ts';
import type { NetworkConnectionState } from '../game/NetworkClient.ts';
import { EmotePicker } from './EmotePicker.tsx';

interface GameHeaderProps {
  snapshot: RoomSnapshot;
  localPlayerId: string;
  connectionState: NetworkConnectionState;
  rttMs: number | null;
  isFullscreen: boolean;
  showTouchControls: boolean;
  playersDrawerOpen: boolean;
  audioMuted: boolean;
  onToggleFullscreen: () => void;
  onToggleTouchControls: () => void;
  onTogglePlayersDrawer: () => void;
  onOpenDjModal: () => void;
  onOpenGiftModal: () => void;
  onSendEmote: (emote: PartyEmote) => void;
  onLeaveRoom: () => void;
}

const CONNECTION_TEXT: Record<NetworkConnectionState, string> = {
  connecting: 'Connecting',
  connected: 'Online',
  reconnecting: 'Reconnecting',
  disconnected: 'Offline',
};

const CONNECTION_DOT: Record<NetworkConnectionState, string> = {
  connecting: 'bg-[#e3a84f]',
  connected: 'bg-[#4ea876]',
  reconnecting: 'bg-[#e3a84f]',
  disconnected: 'bg-[#d9584f]',
};

export function GameHeader({
  snapshot,
  localPlayerId,
  connectionState,
  rttMs,
  isFullscreen,
  showTouchControls,
  playersDrawerOpen,
  audioMuted,
  onToggleFullscreen,
  onToggleTouchControls,
  onTogglePlayersDrawer,
  onOpenDjModal,
  onOpenGiftModal,
  onSendEmote,
  onLeaveRoom,
}: GameHeaderProps) {
  const [emoteOpen, setEmoteOpen] = useState(false);
  const localPlayer = snapshot.players.find((p) => p.id === localPlayerId);
  const isBb = localPlayer?.role === 'birthday_boy';
  const unopenedGifts = snapshot.gifts.filter((g) => !g.opened).length;
  const playerHasKey = localPlayer ? hasGoldenKey(localPlayer.inventory) : false;
  const playerHasSlice = localPlayer ? getHeldSliceId(localPlayer.inventory) !== null : false;

  return (
    <header className="relative flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#533625] bg-[#211510]/96 px-3 sm:h-14 sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <span className="font-display truncate text-xs font-bold tracking-wide text-[#f6d992] whitespace-nowrap sm:text-sm">
          <span className="hidden sm:inline">Birthday Party Room</span>
          <span className="sm:hidden">Party Room</span>
        </span>

        <span aria-hidden="true" className="hidden text-[#5a3c29] sm:inline">·</span>

        <div className="whitespace-nowrap shrink-0 text-xs tabular-nums text-[#e8d6c4]" data-testid="hud-player-count">
          <span className="font-semibold text-[#fff2dc]">
            {snapshot.players.length}/{snapshot.maxPlayers}
          </span>
          <span className="hidden text-[#a88f7d] sm:inline"> inside</span>
        </div>

        <div
          className="hidden items-center gap-1.5 whitespace-nowrap shrink-0 text-xs md:flex"
          data-testid="hud-connection-status"
        >
          <span
            className={`h-2 w-2 rounded-full ${CONNECTION_DOT[connectionState]}`}
            aria-hidden="true"
          />
          <span className="text-[#cbb5a2]">{CONNECTION_TEXT[connectionState]}</span>
          {connectionState === 'connected' && rttMs !== null && (
            <span className="font-mono text-[#9d8573] tabular-nums">{rttMs} ms</span>
          )}
        </div>

        {(playerHasKey || playerHasSlice) && (
          <div className="hidden items-center gap-1.5 sm:flex" aria-label="Held items">
            {playerHasKey && (
              <span
                data-testid="hud-key-indicator"
                className="inline-flex items-center gap-1 rounded border border-[#e3a84f]/80 bg-[#4c3416] px-1.5 py-0.5 text-[11px] font-medium text-[#ffe394]"
              >
                <KeyRound className="h-3 w-3" aria-hidden="true" />
                <span>Key</span>
              </span>
            )}
            {playerHasSlice && (
              <span
                data-testid="hud-slice-indicator"
                className="inline-flex items-center gap-1 rounded border border-[#e48d9e]/80 bg-[#4a232b] px-1.5 py-0.5 text-[11px] font-medium text-[#ffd4de]"
              >
                <CakeSlice className="h-3 w-3" aria-hidden="true" />
                <span>Slice</span>
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onOpenDjModal}
          data-testid="btn-open-dj"
          aria-label="Open DJ & Audio controls"
          className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#f2c14e] sm:h-8 sm:px-2.5 ${
            snapshot.dj.isPlaying && !audioMuted
              ? 'border-[#4ea89b]/80 bg-[#1f4742] text-[#a5f3e5]'
              : 'border-[#613f2b] bg-[#2f1e16] text-[#edd9c6] hover:border-[#c99552]'
          }`}
        >
          {audioMuted ? (
            <VolumeX className="h-4 w-4 shrink-0 text-[#f59c9c]" aria-hidden="true" />
          ) : (
            <Disc3
              className={`h-4 w-4 shrink-0 ${snapshot.dj.isPlaying ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          )}
          <span className="hidden md:inline">DJ</span>
        </button>

        {isBb && (
          <button
            type="button"
            onClick={onOpenGiftModal}
            data-testid="btn-open-gifts"
            aria-label="Open birthday gifts"
            className="relative inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#9e69a6]/80 bg-[#3a2040] px-2 text-xs font-medium text-[#f6ddff] transition-colors hover:border-[#e3a84f] sm:h-8 sm:px-2.5"
          >
            <Gift className="h-4 w-4 shrink-0 text-[#ffe082]" aria-hidden="true" />
            <span className="hidden md:inline">Gifts</span>
            {unopenedGifts > 0 && (
              <span
                data-testid="gift-badge-count"
                className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d9483b] px-1 text-[10px] font-bold text-white tabular-nums"
              >
                {unopenedGifts}
              </span>
            )}
          </button>
        )}

        <div className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setEmoteOpen((prev) => !prev)}
            data-testid="btn-header-emote"
            aria-expanded={emoteOpen}
            aria-label="Send emote"
            className="inline-flex h-8 items-center justify-center rounded-md border border-[#613f2b] bg-[#2f1e16] px-2 text-[#edd9c6] transition-colors hover:border-[#c99552]"
          >
            <Smile className="h-4 w-4" aria-hidden="true" />
          </button>
          {emoteOpen && (
            <div className="absolute top-10 right-0 z-30">
              <EmotePicker
                testIdPrefix="desktop-emote"
                onSelect={(emote) => {
                  onSendEmote(emote);
                  setEmoteOpen(false);
                }}
              />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTouchControls}
          data-testid="btn-toggle-joystick"
          aria-pressed={showTouchControls}
          aria-label={showTouchControls ? 'Hide touch controls' : 'Show touch controls'}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-[#f2c14e] sm:h-8 sm:w-auto sm:gap-1.5 sm:px-2.5 ${
            showTouchControls
              ? 'border-[#e6b355] bg-[#4c2e1b] text-[#ffe5a3]'
              : 'border-[#613f2b] bg-[#2f1e16] text-[#edd9c6] hover:border-[#c99552]'
          }`}
        >
          <Gamepad2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden text-xs font-medium md:inline">Pad</span>
        </button>

        <button
          type="button"
          onClick={onTogglePlayersDrawer}
          data-testid="btn-toggle-players"
          aria-pressed={playersDrawerOpen}
          aria-label="Toggle players list"
          className={`inline-flex h-9 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#f2c14e] lg:hidden ${
            playersDrawerOpen
              ? 'border-[#e6b355] bg-[#4c2e1b] text-[#ffe5a3]'
              : 'border-[#613f2b] bg-[#2f1e16] text-[#edd9c6] hover:border-[#c99552]'
          }`}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{snapshot.players.length}</span>
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          data-testid="btn-fullscreen"
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#613f2b] bg-[#2f1e16] text-[#edd9c6] transition-colors hover:border-[#c99552] hover:text-[#fff3df] focus-visible:outline-2 focus-visible:outline-[#f2c14e] sm:h-8 sm:w-auto sm:gap-1.5 sm:px-2.5"
        >
          {isFullscreen ? (
            <Minimize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="hidden text-xs font-medium md:inline">
            {isFullscreen ? 'Exit' : 'Fullscreen'}
          </span>
        </button>

        <button
          type="button"
          data-testid="btn-leave-room"
          onClick={onLeaveRoom}
          aria-label="Leave room"
          className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-[#613f2b] bg-[#2f1e16] px-2 text-xs font-medium text-[#edd9c6] transition-colors hover:border-[#a35547] hover:bg-[#3f221d] hover:text-[#ffe1db] focus-visible:outline-2 focus-visible:outline-[#f2c14e] sm:h-8 sm:px-3"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </header>
  );
}

function PartyProgressSummary({ snapshot }: { snapshot: RoomSnapshot }) {
  const poppedCount = snapshot.balloons.items.filter((b) => b.popped).length;
  const availableSlices = snapshot.cake.slices.filter((s) => s.status === 'available').length;
  const cakeLabel = snapshot.cake.isCut
    ? `${availableSlices}/${CAKE_SLICE_COUNT} left`
    : snapshot.cake.lockState === 'unlocked'
      ? 'Unlocked'
      : 'Locked';

  return (
    <div className="border-t border-[#3a2519] pt-3 text-xs text-[#b59d8a]">
      <h2 className="mb-2 text-xs font-semibold text-[#d6beaa]">Party Progress</h2>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span>Balloons popped</span>
          <span className="font-mono text-[#eedbc6] tabular-nums">
            {poppedCount}/{BALLOON_COUNT}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Golden key</span>
          <span className={snapshot.balloons.keyDiscovered ? 'text-[#ffe082]' : 'text-[#9d8573]'}>
            {snapshot.cake.lockState === 'unlocked'
              ? 'Used'
              : snapshot.balloons.keyDiscovered
                ? 'Found'
                : 'Hidden'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Cake</span>
          <span className="text-[#eedbc6]">{cakeLabel}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Gifts</span>
          <span className="font-mono text-[#eedbc6] tabular-nums">{snapshot.gifts.length}</span>
        </div>
      </div>
    </div>
  );
}

export function PlayerListContent({
  snapshot,
  localPlayerId,
  notice,
}: {
  snapshot: RoomSnapshot;
  localPlayerId: string;
  notice: string | null;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="mb-2 text-xs font-semibold text-[#d6beaa]">Players in room</h2>
        <ul className="divide-y divide-[#3a2519]" data-testid="hud-player-list">
          {snapshot.players.map((player) => {
            const isYou = player.id === localPlayerId;
            const isBirthdayBoy = player.role === 'birthday_boy';
            const isConnected = player.connectionStatus === 'connected';
            const pKey = hasGoldenKey(player.inventory);
            const pSlice = getHeldSliceId(player.inventory) !== null;
            return (
              <li
                key={player.id}
                data-testid={`player-row-${player.id}`}
                className="flex items-center gap-3 py-2"
              >
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-sm border border-[#1a0f0a]"
                  style={{ backgroundColor: player.color }}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-[#f5e7d8]">
                      {player.name}
                    </span>
                    {isYou && (
                      <span className="shrink-0 text-xs text-[#a88f7d]">(You)</span>
                    )}
                    {pKey && <KeyRound className="h-3 w-3 shrink-0 text-[#ffe082]" aria-label="Has key" />}
                    {pSlice && <CakeSlice className="h-3 w-3 shrink-0 text-[#ff9bb3]" aria-label="Holding slice" />}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#b59c89]">
                    {isBirthdayBoy && (
                      <Crown className="h-3 w-3 shrink-0 text-[#f2c14e]" aria-hidden="true" />
                    )}
                    <span>{isBirthdayBoy ? 'Birthday Boy' : 'Friend'}</span>
                    {!isConnected && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#e3a84f]">Away</span>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <PartyProgressSummary snapshot={snapshot} />

      {notice && (
        <div
          role="status"
          data-testid="hud-event-notice"
          className="border-t border-[#3a2519] pt-3 text-xs leading-relaxed text-[#e6cfba]"
        >
          {notice}
        </div>
      )}
    </div>
  );
}

export function GameSidebar({
  snapshot,
  localPlayerId,
  notice,
}: {
  snapshot: RoomSnapshot;
  localPlayerId: string;
  notice: string | null;
}) {
  return (
    <aside
      aria-label="Room players and controls"
      className="hidden w-60 shrink-0 flex-col justify-between border-l border-[#4a3021] bg-[#20140f] p-4 lg:flex"
    >
      <PlayerListContent snapshot={snapshot} localPlayerId={localPlayerId} notice={notice} />

      <div className="border-t border-[#3a2519] pt-4 text-xs text-[#b59d8a]">
        <div className="mb-2 font-medium text-[#e6d2bf]">Controls</div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a68c79]">Move</span>
            <span className="font-mono text-[#eedbc6]">WASD / Arrows</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a68c79]">Interact</span>
            <span className="font-mono text-[#eedbc6]">E</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a68c79]">Throw cake</span>
            <span className="font-mono text-[#eedbc6]">Space / F</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a68c79]">Emotes</span>
            <span className="font-mono text-[#eedbc6]">1 – 6</span>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function MobilePlayersDrawer({
  snapshot,
  localPlayerId,
  notice,
  connectionState,
  onClose,
}: {
  snapshot: RoomSnapshot;
  localPlayerId: string;
  notice: string | null;
  connectionState: NetworkConnectionState;
  onClose: () => void;
}) {
  return (
    <div
      className="rpg-panel fixed top-14 right-3 z-30 w-64 max-w-[calc(100vw-24px)] rounded-lg border border-[#8f6142]/80 bg-[#231510]/96 p-4 lg:hidden"
      role="dialog"
      aria-label="Players in room"
    >
      <div className="mb-2 flex items-center justify-between border-b border-[#3f291c] pb-2 text-xs text-[#cbb5a2]">
        <span className="flex items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${CONNECTION_DOT[connectionState]}`}
            aria-hidden="true"
          />
          <span>{CONNECTION_TEXT[connectionState]}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close players list"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-[#c9b09a] hover:bg-[#382319] hover:text-[#fff2dc]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <PlayerListContent snapshot={snapshot} localPlayerId={localPlayerId} notice={notice} />
    </div>
  );
}

export function RoomPausedOverlay({ reason }: { reason: string | null }) {
  return (
    <div
      role="status"
      data-testid="room-paused-banner"
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
    >
      <div className="rpg-panel max-w-sm rounded-lg border border-[#c89643]/80 bg-[#261812]/95 px-6 py-5 text-center">
        <Pause className="mx-auto mb-2 h-6 w-6 text-[#f2c14e]" aria-hidden="true" />
        <h2 className="font-display text-sm font-bold text-[#ffe3a1]">Room Paused</h2>
        <p className="mt-2 text-xs leading-relaxed text-[#dec8b4]">
          {reason ?? 'Waiting for the Birthday Boy to reconnect. Their role is reserved.'}
        </p>
      </div>
    </div>
  );
}
