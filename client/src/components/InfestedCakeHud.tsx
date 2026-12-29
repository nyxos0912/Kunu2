import { useState } from 'react';
import { Crown, EyeOff, HeartPulse, Play, RotateCcw, Smile, Sparkles, Target, Trophy } from 'lucide-react';
import {
  SURVIVOR_ABILITY_META,
  TEASING_EMOTES,
  TEASING_EMOTE_META,
  THROWABLE_META,
  type InfestedCakeMatchSnapshot,
  type TeasingEmote,
} from '@shared/index.ts';
import { VirtualJoystick } from './VirtualJoystick.tsx';

interface InfestedCakeHudProps {
  snapshot: InfestedCakeMatchSnapshot;
  localPlayerId: string;
  showTouchControls: boolean;
  onJoystickChange: (x: number, y: number) => void;
  onThrow: () => void;
  onInteract: () => void;
  onReviveHoldChange: (holding: boolean) => void;
  onUseAbility: () => void;
  onEmote: (emote: TeasingEmote) => void;
  onPlayAgain: () => void;
  onReturnToParty: () => void;
}

function formatTimeMs(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function InfestedCakeHud({
  snapshot,
  localPlayerId,
  showTouchControls,
  onJoystickChange,
  onThrow,
  onInteract,
  onReviveHoldChange,
  onUseAbility,
  onEmote,
  onPlayAgain,
  onReturnToParty,
}: InfestedCakeHudProps) {
  const [emoteMenuOpen, setEmoteMenuOpen] = useState(false);

  const localPlayer = snapshot.players.find((p) => p.playerId === localPlayerId);
  const isBb = localPlayer?.role === 'birthday_boy';
  const serverNow = snapshot.serverTime;

  const countdownSec =
    snapshot.phase === 'COUNTDOWN' && snapshot.countdownEndsAt !== null
      ? Math.max(1, Math.ceil((snapshot.countdownEndsAt - serverNow) / 1000))
      : null;

  const headStartSec =
    snapshot.phase === 'ACTIVE' && !snapshot.bbReleased && snapshot.bbReleaseAt !== null
      ? Math.max(1, Math.ceil((snapshot.bbReleaseAt - serverNow) / 1000))
      : null;

  const matchRemainingMs =
    snapshot.matchEndsAt !== null ? Math.max(0, snapshot.matchEndsAt - serverNow) : 120_000;

  const friends = snapshot.players.filter((p) => p.role === 'friend');
  const anyDownedNearby =
    localPlayer && localPlayer.role === 'friend' && localPlayer.lifeState === 'alive'
      ? friends.some(
          (f) =>
            f.playerId !== localPlayerId &&
            f.lifeState === 'downed' &&
            Math.hypot(f.position.x - localPlayer.position.x, f.position.y - localPlayer.position.y) <= 64,
        )
      : false;

  const hideCooldownSec =
    localPlayer && serverNow < localPlayer.hideCooldownUntil
      ? Math.ceil((localPlayer.hideCooldownUntil - serverNow) / 1000)
      : 0;
  const hideRemainingSec =
    localPlayer && localPlayer.hidingSpotId && localPlayer.hideEndsAt !== null
      ? Math.max(0, Math.ceil((localPlayer.hideEndsAt - serverNow) / 1000))
      : 0;

  const isFinished = snapshot.phase === 'FINISHED' || snapshot.phase === 'CANCELLED';

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4">
      {/* Top HUD bar */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="rpg-panel pointer-events-auto flex items-center gap-2.5 rounded-lg border border-[#c89854]/90 bg-[#21140f]/92 px-3 py-1.5 text-xs">
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold ${
              isBb ? 'bg-[#6e3a12] text-[#ffe599]' : 'bg-[#1c4b46] text-[#c8fff7]'
            }`}
          >
            {isBb && <Crown className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{isBb ? 'HUNTER (BB)' : 'SURVIVOR'}</span>
          </span>
          <span
            data-testid="ic-timer"
            className="font-mono text-sm font-bold text-[#fff2dc] tabular-nums"
          >
            {formatTimeMs(matchRemainingMs)}
          </span>
        </div>

        {/* Friends life state strip */}
        <div className="rpg-panel flex flex-wrap items-center gap-1.5 rounded-lg border border-[#613f2b] bg-[#21140f]/88 px-2.5 py-1.5 text-[11px]">
          {friends.map((f) => {
            const stateColor =
              f.lifeState === 'alive'
                ? 'border-[#4ade80]/70 bg-[#143a24] text-[#dcfce7]'
                : f.lifeState === 'downed'
                  ? 'border-[#fbbf24]/80 bg-[#4a2f0c] text-[#fef3c7]'
                  : 'border-[#f87171]/60 bg-[#3f1616] text-[#fee2e2] line-through opacity-75';
            const revivesLeft = Math.max(0, f.maxRevives - f.revivesUsed);
            return (
              <div
                key={f.playerId}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${stateColor}`}
              >
                <span className="max-w-[70px] truncate">{f.name}</span>
                {f.lifeState !== 'eliminated' && (
                  <span className="font-mono text-[10px] opacity-85" title="Revives remaining">
                    {'♥'.repeat(revivesLeft)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Countdown / Head-Start Center Banner */}
      {(countdownSec !== null || headStartSec !== null) && (
        <div className="pointer-events-none flex flex-1 items-center justify-center">
          <div className="rpg-panel rounded-2xl border-2 border-[#f2c14e] bg-[#241610]/94 px-7 py-4 text-center shadow-2xl">
            <div className="font-display text-3xl font-bold text-[#ffe599] tabular-nums sm:text-4xl">
              {countdownSec ?? headStartSec}
            </div>
            <div className="mt-1 text-xs font-semibold text-[#f7ede2]">
              {countdownSec !== null
                ? 'Get Ready!'
                : isBb
                  ? 'Friends have a head start...'
                  : 'RUN! Hide & grab throwables!'}
            </div>
          </div>
        </div>
      )}

      {/* BB Disconnect warning */}
      {snapshot.bbDisconnectDeadlineAt !== null && !isFinished && (
        <div className="rpg-panel mx-auto rounded-lg border border-[#fbbf24] bg-[#4a2a0b]/95 px-4 py-2 text-center text-xs font-semibold text-[#fef3c7]">
          Birthday Boy reconnecting... ({formatTimeMs(snapshot.bbDisconnectDeadlineAt - serverNow)})
        </div>
      )}

      {/* Bottom Bar: Touch Joystick & Action Buttons */}
      {!isFinished && (
        <div className="flex items-end justify-between gap-2">
          {showTouchControls ? (
            <div className="pointer-events-auto">
              <VirtualJoystick onChange={onJoystickChange} disabled={snapshot.phase !== 'ACTIVE'} />
            </div>
          ) : (
            <div />
          )}

          {/* Status & Action Buttons */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            {/* Emote picker popover */}
            {emoteMenuOpen && (
              <div className="rpg-panel flex flex-wrap justify-end gap-1 rounded-xl border border-[#c89854] bg-[#21140f]/95 p-1.5">
                {TEASING_EMOTES.map((emoteId) => (
                  <button
                    key={emoteId}
                    type="button"
                    data-testid={`ic-emote-${emoteId}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      onEmote(emoteId);
                      setEmoteMenuOpen(false);
                    }}
                    title={TEASING_EMOTE_META[emoteId].label}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#4a3225] bg-[#2f1e16] text-lg hover:border-[#f2c14e]"
                  >
                    {TEASING_EMOTE_META[emoteId].icon}
                  </button>
                ))}
              </div>
            )}

            {/* Carried item / Hide timer */}
            {localPlayer && (
              <div className="flex flex-wrap items-center justify-end gap-1.5 text-[11px] font-semibold">
                {localPlayer.hidingSpotId && (
                  <span className="rounded border border-[#fbbf24] bg-[#4a2f0c]/95 px-2 py-0.5 text-[#fef3c7]">
                    Hiding {hideRemainingSec}s
                  </span>
                )}
                {!isBb && localPlayer.carriedThrowable && (
                  <span className="rounded border border-[#7de0cf] bg-[#19403c]/95 px-2 py-0.5 text-[#e8fffb]">
                    {THROWABLE_META[localPlayer.carriedThrowable].icon}{' '}
                    {THROWABLE_META[localPlayer.carriedThrowable].label}
                  </span>
                )}
                {isBb && serverNow < localPlayer.slowedUntil && (
                  <span className="rounded border border-[#ec4899] bg-[#4f1434]/95 px-2 py-0.5 text-[#fce7f3]">
                    FROSTED!
                  </span>
                )}
                {isBb && serverNow < localPlayer.throwInterruptUntil && (
                  <span className="rounded border border-[#f472b6] bg-[#4f1434]/95 px-2 py-0.5 text-[#fce7f3]">
                    CONFETTI!
                  </span>
                )}
              </div>
            )}

            {/* Action buttons (touch-friendly Pointer Events) */}
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                data-testid="ic-btn-emote"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setEmoteMenuOpen((v) => !v);
                }}
                className="flex h-11 items-center gap-1 rounded-xl border border-[#c89854] bg-[#2e1c14]/92 px-3 text-xs font-bold text-[#ffe5a3]"
              >
                <Smile className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Tease</span>
              </button>

              <button
                type="button"
                data-testid="ic-btn-interact"
                onPointerDown={(e) => {
                  e.preventDefault();
                  onInteract();
                }}
                className="flex h-11 items-center gap-1 rounded-xl border border-[#96c0ff] bg-[#1e3152]/92 px-3 text-xs font-bold text-[#e8f2ff]"
              >
                <EyeOff className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isBb
                    ? 'Check'
                    : localPlayer?.hidingSpotId
                      ? 'Exit'
                      : hideCooldownSec > 0
                        ? `Grab/${hideCooldownSec}s`
                        : 'Hide/Grab'}
                </span>
              </button>

              {!isBb && anyDownedNearby && (
                <button
                  type="button"
                  data-testid="ic-btn-revive"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onReviveHoldChange(true);
                  }}
                  onPointerUp={() => onReviveHoldChange(false)}
                  onPointerLeave={() => onReviveHoldChange(false)}
                  onPointerCancel={() => onReviveHoldChange(false)}
                  className="flex h-11 items-center gap-1 rounded-xl border-2 border-[#4ade80] bg-[#14532d]/95 px-3 text-xs font-bold text-[#dcfce7]"
                >
                  <HeartPulse className="h-4 w-4" aria-hidden="true" />
                  <span>Hold Revive</span>
                </button>
              )}

              {!isBb && localPlayer && (
                <button
                  type="button"
                  data-testid="ic-btn-ability"
                  disabled={localPlayer.abilityUsed || localPlayer.lifeState !== 'alive'}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onUseAbility();
                  }}
                  className="flex h-11 items-center gap-1 rounded-xl border border-[#f08cff] bg-[#522066]/92 px-3 text-xs font-bold text-[#fde8ff] disabled:opacity-40"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{SURVIVOR_ABILITY_META[localPlayer.ability].shortLabel}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="ic-btn-throw"
                onPointerDown={(e) => {
                  e.preventDefault();
                  onThrow();
                }}
                className="flex h-12 items-center gap-1.5 rounded-xl border-2 border-[#ffe082] bg-[#c97e2f]/95 px-4 text-xs font-bold text-[#1a0f0a] shadow-lg active:scale-95"
              >
                <Target className="h-4 w-4" aria-hidden="true" />
                <span>{isBb ? 'Cake Ball' : 'Throw'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Results Overlay */}
      {isFinished && snapshot.stats && (
        <div
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Infested Cake Results"
          data-testid="ic-results-modal"
        >
          <div className="rpg-panel w-full max-w-md rounded-2xl border-2 border-[#f2c14e] bg-gradient-to-b from-[#3d2316] to-[#21130e] p-6 text-center text-[#f7ede2] shadow-2xl">
            <Trophy className="mx-auto mb-2 h-10 w-10 text-[#ffe28a]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#fff0c2]">
              {snapshot.phase === 'CANCELLED'
                ? 'Match Cancelled'
                : snapshot.stats.winner === 'birthday_boy'
                  ? 'Birthday Boy Wins!'
                  : 'Friends Survive!'}
            </h2>
            <p className="mt-1 text-xs text-[#e6cfba]">{snapshot.stats.reason}</p>

            <div className="mt-4 grid grid-cols-2 gap-2 text-left text-xs">
              <div className="rounded-lg border border-[#4a3225] bg-[#1a110d] p-2.5">
                <div className="text-[#a68c79]">Duration</div>
                <div className="font-mono text-sm font-bold text-[#fff2dc]">
                  {formatTimeMs(snapshot.stats.durationMs)}
                </div>
              </div>
              <div className="rounded-lg border border-[#4a3225] bg-[#1a110d] p-2.5">
                <div className="text-[#a68c79]">Cake Hits</div>
                <div className="font-mono text-sm font-bold text-[#fff2dc]">
                  {snapshot.stats.cakeHits}
                </div>
              </div>
              <div className="rounded-lg border border-[#4a3225] bg-[#1a110d] p-2.5">
                <div className="text-[#a68c79]">Throws vs BB</div>
                <div className="font-mono text-sm font-bold text-[#fff2dc]">
                  {snapshot.stats.throwsAgainstBb}
                </div>
              </div>
              <div className="rounded-lg border border-[#4a3225] bg-[#1a110d] p-2.5">
                <div className="text-[#a68c79]">Revivals / Outs</div>
                <div className="font-mono text-sm font-bold text-[#fff2dc]">
                  {snapshot.stats.revivalsCompleted} / {snapshot.stats.playersEliminated}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-testid="btn-ic-play-again"
                onClick={onPlayAgain}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[#86efac] bg-[#1d6e3f] px-4 text-xs font-bold text-[#eafff2] hover:bg-[#258a4f]"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                data-testid="btn-ic-return-party"
                onClick={onReturnToParty}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[#c89854] bg-[#4c2e14] px-4 text-xs font-bold text-[#ffe5a3] hover:bg-[#613b1a]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Return to Party</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
