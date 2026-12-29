import { useEffect, useState, type FormEvent } from 'react';
import {
  PLAYER_NAME_MAX_LENGTH,
  enterRoomPayloadSchema,
  type LobbyStatus,
  type PlayerRole,
} from '@shared/index.ts';
import type { NetworkConnectionState } from '../game/NetworkClient.ts';
import { AlertCircle, Crown, Maximize2, Minimize2, Users } from 'lucide-react';

interface JoinScreenProps {
  connectionState: NetworkConnectionState;
  lobbyStatus: LobbyStatus;
  externalError: string | null;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onClearExternalError: () => void;
  onEnterRoom: (
    playerName: string,
    role: PlayerRole,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
}

const CONNECTION_LABELS: Record<NetworkConnectionState, string> = {
  connecting: 'Connecting',
  connected: 'Online',
  reconnecting: 'Reconnecting',
  disconnected: 'Offline',
};

const CONNECTION_DOT_CLASSES: Record<NetworkConnectionState, string> = {
  connecting: 'bg-[#e3a84f]',
  connected: 'bg-[#4ea876]',
  reconnecting: 'bg-[#e3a84f]',
  disconnected: 'bg-[#d9584f]',
};

export function JoinScreen({
  connectionState,
  lobbyStatus,
  externalError,
  isFullscreen,
  onToggleFullscreen,
  onClearExternalError,
  onEnterRoom,
}: JoinScreenProps) {
  const [playerName, setPlayerName] = useState('');
  const [role, setRole] = useState<PlayerRole>('birthday_boy');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isFull = lobbyStatus.playerCount >= lobbyStatus.maxPlayers;
  const friendsRemaining = Math.max(0, lobbyStatus.maxFriends - lobbyStatus.friendCount);
  const displayedError = formError ?? externalError;

  // Automatically pick the available role when the selected role gets taken.
  useEffect(() => {
    if (role === 'birthday_boy' && lobbyStatus.hasBirthdayBoy && friendsRemaining > 0) {
      setRole('friend');
    } else if (role === 'friend' && friendsRemaining === 0 && !lobbyStatus.hasBirthdayBoy) {
      setRole('birthday_boy');
    }
  }, [role, lobbyStatus.hasBirthdayBoy, friendsRemaining]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    onClearExternalError();

    const parsed = enterRoomPayloadSchema.safeParse({
      playerName,
      role,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Please enter a valid name.');
      return;
    }

    setSubmitting(true);
    const res = await onEnterRoom(parsed.data.playerName, parsed.data.role);
    setSubmitting(false);
    if (!res.ok) {
      setFormError(res.message);
    }
  };

  return (
    <div className="relative z-10 flex h-full w-full items-center justify-center p-4 sm:p-6">
      <div className="pointer-events-none fixed inset-0 bg-[#180f0b]/45" />

      <button
        type="button"
        onClick={onToggleFullscreen}
        data-testid="btn-fullscreen"
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        className="fixed top-3 right-3 z-20 inline-flex h-10 items-center gap-1.5 rounded-md border border-[#8f6142]/70 bg-[#261812]/90 px-3 text-xs font-medium text-[#f2e2ce] transition-colors hover:border-[#e6b355] hover:text-[#fff6e5] focus-visible:outline-2 focus-visible:outline-[#f2c14e]"
      >
        {isFullscreen ? (
          <Minimize2 className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
      </button>

      <section
        aria-label="Enter Birthday Party Room"
        className="rpg-panel relative z-10 w-full max-w-[400px] rounded-lg border border-[#8f6142]/75 bg-[#261812]/94 p-5 sm:p-7"
      >
        <div className="mb-5 text-center">
          <h1 className="font-display text-xl leading-snug font-bold tracking-wide text-[#f6d992] [text-wrap:balance] sm:text-[22px]">
            Birthday Party Room
          </h1>
          <p className="mt-2 text-xs text-[#cbb5a2] tabular-nums sm:text-sm" data-testid="lobby-occupancy">
            {lobbyStatus.playerCount}/{lobbyStatus.maxPlayers} inside
            <span aria-hidden="true" className="mx-1.5 text-[#7a563d]">·</span>
            {isFull
              ? 'Room is full'
              : lobbyStatus.hasBirthdayBoy
                ? 'Birthday Boy taken'
                : 'Birthday Boy open'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-[#cbb5a2]">
              <label htmlFor="player-name" className="font-medium text-[#eedecb]">
                Your Name
              </label>
              <span className="font-mono tabular-nums text-[#a88e7c]">
                {playerName.trim().length}/{PLAYER_NAME_MAX_LENGTH}
              </span>
            </div>
            <input
              id="player-name"
              name="playerName"
              type="text"
              data-testid="input-player-name"
              value={playerName}
              onChange={(e) => {
                setPlayerName(e.target.value);
                if (formError) setFormError(null);
              }}
              maxLength={PLAYER_NAME_MAX_LENGTH}
              placeholder="Enter your name"
              autoComplete="off"
              className="w-full rounded-md border border-[#6e4a32] bg-[#170f0b] px-3.5 py-2.5 text-sm text-[#f7ede2] placeholder-[#7f695b] transition-colors focus:border-[#e6b355] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#e6b355]"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[#eedecb]">
              Choose Role
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="role-birthday-boy"
                aria-pressed={role === 'birthday_boy'}
                disabled={lobbyStatus.hasBirthdayBoy}
                onClick={() => {
                  setRole('birthday_boy');
                  if (formError) setFormError(null);
                }}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-md border px-2.5 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#f2c14e] disabled:cursor-not-allowed disabled:opacity-45 ${
                  role === 'birthday_boy'
                    ? 'border-[#e6b355] bg-[#4c2e1b] text-[#ffe5a3]'
                    : 'border-[#543726] bg-[#1c120e] text-[#b9a08f] hover:border-[#855a3e] hover:text-[#f2e2d2]'
                }`}
              >
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Birthday Boy</span>
                </span>
                <span className="mt-0.5 text-[11px] font-normal text-[#b59b87]">
                  {lobbyStatus.hasBirthdayBoy ? 'Taken' : 'Available'}
                </span>
              </button>

              <button
                type="button"
                data-testid="role-friend"
                aria-pressed={role === 'friend'}
                disabled={friendsRemaining === 0}
                onClick={() => {
                  setRole('friend');
                  if (formError) setFormError(null);
                }}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-md border px-2.5 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#f2c14e] disabled:cursor-not-allowed disabled:opacity-45 ${
                  role === 'friend'
                    ? 'border-[#e6b355] bg-[#2a3f44] text-[#e5f2f4]'
                    : 'border-[#543726] bg-[#1c120e] text-[#b9a08f] hover:border-[#855a3e] hover:text-[#f2e2d2]'
                }`}
              >
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Friend</span>
                </span>
                <span className="mt-0.5 text-[11px] font-normal text-[#a5bcc0] tabular-nums">
                  {friendsRemaining} left
                </span>
              </button>
            </div>
          </div>

          {displayedError && (
            <div
              role="alert"
              data-testid="join-error"
              className="flex items-start gap-2 rounded-md border border-[#a3423a] bg-[#3f1c19] px-3 py-2.5 text-xs leading-relaxed text-[#ffd7d2]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#f28479]" aria-hidden="true" />
              <span>{displayedError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || isFull}
            data-testid="submit-room-action"
            className="min-h-[44px] w-full whitespace-nowrap rounded-md border border-[#f2c14e]/70 bg-[#c97e2f] px-4 py-2.5 text-sm font-semibold text-[#1a0f0a] transition-colors duration-150 hover:bg-[#dc903d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2c14e] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isFull ? 'Room Full' : submitting ? 'Entering...' : 'Enter Room'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between border-t border-[#4b3121] pt-3 text-xs text-[#b59d8b]">
          <span className="flex items-center gap-2" data-testid="connection-status">
            <span
              className={`h-2 w-2 rounded-full ${CONNECTION_DOT_CLASSES[connectionState]}`}
              aria-hidden="true"
            />
            <span>{CONNECTION_LABELS[connectionState]}</span>
          </span>
          <span>Joystick on touch · WASD</span>
        </div>
      </section>
    </div>
  );
}
