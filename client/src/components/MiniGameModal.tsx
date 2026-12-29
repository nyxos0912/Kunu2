import { useEffect, useState } from 'react';
import { Crown, Gamepad2, Lock, Play, Shield, Users, X } from 'lucide-react';
import {
  MINI_GAME_CATALOG,
  SURVIVOR_ABILITIES,
  SURVIVOR_ABILITY_META,
  type InfestedCakeLobbySnapshot,
  type SurvivorAbility,
} from '@shared/index.ts';

interface MiniGameModalProps {
  lobby: InfestedCakeLobbySnapshot | null;
  localPlayerId: string;
  localRole: 'birthday_boy' | 'friend';
  onOpenInfestedCake: () => void;
  onJoinLobby: () => void;
  onLeaveLobby: () => void;
  onSelectAbility: (ability: SurvivorAbility) => void;
  onStartMatch: () => void;
  onCancelLobby: () => void;
  onClose: () => void;
}

export function MiniGameModal({
  lobby,
  localPlayerId,
  localRole,
  onOpenInfestedCake,
  onJoinLobby,
  onLeaveLobby,
  onSelectAbility,
  onStartMatch,
  onCancelLobby,
  onClose,
}: MiniGameModalProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const localEntry = lobby?.players.find((p) => p.playerId === localPlayerId) ?? null;
  const isHost = Boolean(lobby && lobby.hostId === localPlayerId);
  const secondsLeft =
    lobby?.joinDeadlineAt !== null && lobby?.joinDeadlineAt !== undefined
      ? Math.max(0, Math.ceil((lobby.joinDeadlineAt - now) / 1000))
      : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Sofa Mini-Games"
      data-testid="minigame-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-xl border-2 border-[#c89854] bg-[#241610] p-4 text-[#f7ede2] shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#f2c14e]/80 bg-[#4c2e14] text-[#ffe394]">
              <Gamepad2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1] sm:text-base">
                {lobby ? 'Infested Cake Lobby' : 'Sofa Mini-Games'}
              </h2>
              <p className="text-xs text-[#cbb5a2]">
                {lobby
                  ? `${lobby.players.length}/${lobby.maxPlayers} players joined${secondsLeft !== null ? ` · ${secondsLeft}s left` : ''}`
                  : 'Pick a party mini-game to play together'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mini-games"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5a3b29] bg-[#311f16] text-[#d6beaa] hover:border-[#c89854] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mini-game selector (3 slots) */}
        {!lobby && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {MINI_GAME_CATALOG.map((game) => (
              <div
                key={game.id}
                data-testid={`minigame-slot-${game.id}`}
                className={`flex flex-col justify-between rounded-xl border p-3.5 ${
                  game.available
                    ? 'border-[#f2c14e]/85 bg-gradient-to-b from-[#3d2514] to-[#26170e]'
                    : 'border-[#4a3225] bg-[#1a110d] opacity-65'
                }`}
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <span className="text-lg" aria-hidden="true">
                      {game.available ? '🎂' : '🔒'}
                    </span>
                    {!game.available && (
                      <Lock className="h-3.5 w-3.5 text-[#a68c79]" aria-hidden="true" />
                    )}
                  </div>
                  <h3 className="font-display text-xs font-bold text-[#ffe5a3]">
                    {game.title}
                  </h3>
                  <p className="mt-1 text-[11px] leading-snug text-[#cbb5a2]">
                    {game.subtitle}
                  </p>
                </div>

                {game.available ? (
                  <button
                    type="button"
                    data-testid="btn-open-infested-cake"
                    onClick={onOpenInfestedCake}
                    className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#ffe082] bg-[#c97e2f] px-3 text-xs font-bold text-[#1a0f0a] transition-colors hover:bg-[#e0933b]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Lobby</span>
                  </button>
                ) : (
                  <div className="mt-3 rounded-lg border border-[#3d2a20] bg-[#140d0a] py-1.5 text-center text-[11px] font-semibold text-[#9a8272]">
                    Coming Soon
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Active Lobby View */}
        {lobby && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#5a3b29] bg-[#1a110d] p-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#eedbc6]">Joined Players</span>
                <span
                  className={
                    lobby.hasBirthdayBoy ? 'font-semibold text-[#4ade80]' : 'font-semibold text-[#fbbf24]'
                  }
                >
                  {lobby.hasBirthdayBoy ? 'Birthday Boy ready!' : 'Waiting for Birthday Boy...'}
                </span>
              </div>
              <ul className="space-y-1.5" data-testid="ic-lobby-players">
                {lobby.players.map((p) => (
                  <li
                    key={p.playerId}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-xs ${
                      p.role === 'birthday_boy'
                        ? 'border-[#f2c14e]/80 bg-[#3d2712]'
                        : 'border-[#3d281d] bg-[#241610]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm border border-black/40"
                        style={{ backgroundColor: p.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-[#f7ede2]">{p.name}</span>
                      {p.role === 'birthday_boy' && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#694312] px-1.5 py-0.5 text-[10px] font-bold text-[#ffe599]">
                          <Crown className="h-3 w-3" aria-hidden="true" />
                          BB
                        </span>
                      )}
                      {p.isHost && (
                        <span className="rounded bg-[#2b3f47] px-1.5 py-0.5 text-[10px] font-semibold text-[#b8e7f5]">
                          HOST
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] text-[#cbb5a2]">
                      {p.role === 'birthday_boy'
                        ? 'Hunter'
                        : `${SURVIVOR_ABILITY_META[p.ability].icon} ${SURVIVOR_ABILITY_META[p.ability].shortLabel}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Friend Ability Selection */}
            {localEntry && localRole === 'friend' && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#eedbc6]">
                  <Shield className="h-3.5 w-3.5 text-[#7de0cf]" aria-hidden="true" />
                  <span>Choose Your Special Ability (1 use per match)</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {SURVIVOR_ABILITIES.map((abilityId) => {
                    const meta = SURVIVOR_ABILITY_META[abilityId];
                    const selected = localEntry.ability === abilityId;
                    return (
                      <button
                        key={abilityId}
                        type="button"
                        data-testid={`btn-ability-${abilityId}`}
                        onClick={() => onSelectAbility(abilityId)}
                        className={`rounded-lg border p-2.5 text-left transition-colors ${
                          selected
                            ? 'border-[#7de0cf] bg-[#19403c] text-[#e8fffb]'
                            : 'border-[#4a3225] bg-[#1c120d] text-[#d6beaa] hover:border-[#8f6142]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <span aria-hidden="true">{meta.icon}</span>
                          <span>{meta.shortLabel}</span>
                        </div>
                        <p className="mt-1 text-[10px] leading-snug opacity-85">{meta.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Lobby Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#40291d] pt-3">
              {!localEntry ? (
                <button
                  type="button"
                  data-testid="btn-ic-join"
                  disabled={lobby.players.length >= lobby.maxPlayers}
                  onClick={onJoinLobby}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#ffe082] bg-[#c97e2f] px-4 text-xs font-bold text-[#1a0f0a] hover:bg-[#e0933b] disabled:opacity-45"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>Join Match</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="btn-ic-leave"
                    onClick={onLeaveLobby}
                    className="inline-flex h-10 items-center rounded-lg border border-[#5a3b29] bg-[#2e1c14] px-3.5 text-xs font-semibold text-[#e6cfba] hover:border-[#a35547]"
                  >
                    Leave Lobby
                  </button>
                  {isHost && (
                    <>
                      <button
                        type="button"
                        data-testid="btn-ic-cancel"
                        onClick={onCancelLobby}
                        className="inline-flex h-10 items-center rounded-lg border border-[#7c342e] bg-[#421b18] px-3.5 text-xs font-semibold text-[#ffd4cf] hover:bg-[#57231e]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        data-testid="btn-ic-start"
                        disabled={!lobby.canStart}
                        onClick={onStartMatch}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#86efac] bg-[#1d6e3f] px-4 text-xs font-bold text-[#eafff2] hover:bg-[#258a4f] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        <span>Start Match</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
