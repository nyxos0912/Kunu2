import type { SyntheticEvent } from 'react';
import { EMOTE_META, PARTY_EMOTES, type EmoteCategory, type PartyEmote } from '@shared/index.ts';

interface EmotePickerProps {
  onSelect: (emote: PartyEmote) => void;
  testIdPrefix?: string;
  compact?: boolean;
}

const SECTION_STYLE: Record<EmoteCategory, string> = {
  quick: 'border-[#5a3c29] bg-[#332118] text-[#fff2dc] hover:border-[#f2c14e] hover:bg-[#493022]',
  dance: 'border-[#b8863d]/70 bg-[#3d2914] text-[#fff1c7] hover:border-[#ffe082] hover:bg-[#523719]',
  action: 'border-[#b8863d]/70 bg-[#3d2914] text-[#fff1c7] hover:border-[#ffe082] hover:bg-[#523719]',
  tease: 'border-[#e06a6a]/85 bg-[#451d20] text-[#ffe8e8] hover:border-[#ff9a9e] hover:bg-[#5c262a]',
  couple: 'border-[#c46b94]/80 bg-[#3e1d2f] text-[#ffe8f2] hover:border-[#ff9ec7] hover:bg-[#542740]',
  group: 'border-[#529cb8]/80 bg-[#17303f] text-[#e6f8ff] hover:border-[#85dcff] hover:bg-[#214559]',
};

const QUICK_EMOTES = PARTY_EMOTES.filter((e) => EMOTE_META[e].category === 'quick');
const SOLO_MOVE_EMOTES = PARTY_EMOTES.filter(
  (e) => EMOTE_META[e].category === 'dance' || EMOTE_META[e].category === 'action',
);
const COUPLE_EMOTES = PARTY_EMOTES.filter((e) => EMOTE_META[e].category === 'couple');
const GROUP_EMOTES = PARTY_EMOTES.filter((e) => EMOTE_META[e].category === 'group');

function formatDuration(ms: number): string {
  return `${Math.round(ms / 1000)}s`;
}

export function EmotePicker({ onSelect, testIdPrefix = 'emote', compact = false }: EmotePickerProps) {
  const trigger = (event: SyntheticEvent, emote: PartyEmote) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect(emote);
  };

  const buttonHandlers = (emote: PartyEmote) => ({
    onClick: (e: SyntheticEvent) => trigger(e, emote),
  });

  return (
    <div
      className={`rpg-panel pointer-events-auto flex select-none flex-col gap-2 rounded-xl border border-[#8f6142] bg-[#211510]/96 p-2.5 shadow-2xl backdrop-blur-sm touch-pan-y ${
        compact
          ? 'w-[272px] max-w-[calc(100vw-24px)] landscape:grid landscape:w-[500px] landscape:grid-cols-2 landscape:items-start landscape:gap-x-3 landscape:gap-y-2'
          : 'w-[292px]'
      }`}
      role="group"
      aria-label="Emotes and dances"
      data-testid={`${testIdPrefix}-bar`}
    >
      <div className="flex flex-col gap-2">
        {/* Quick reactions */}
        <div>
          <div className="mb-1 text-[9px] font-bold tracking-wider text-[#b89b82] uppercase">
            Quick
          </div>
          <div className="grid grid-cols-6 gap-1">
            {QUICK_EMOTES.map((emote) => (
              <button
                key={emote}
                type="button"
                data-testid={`${testIdPrefix}-${emote}`}
                title={EMOTE_META[emote].label}
                aria-label={EMOTE_META[emote].label}
                {...buttonHandlers(emote)}
                className={`flex h-9 touch-manipulation items-center justify-center rounded-lg border text-lg transition-transform active:scale-90 landscape:h-8 ${SECTION_STYLE.quick}`}
              >
                <span aria-hidden="true">{EMOTE_META[emote].symbol}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Funny solo dances, clapping & jumping */}
        <div>
          <div className="mb-1 text-[9px] font-bold tracking-wider text-[#e3bf76] uppercase">
            Dances &amp; Moves
          </div>
          <div className="grid grid-cols-2 gap-1">
            {SOLO_MOVE_EMOTES.map((emote) => {
              const meta = EMOTE_META[emote];
              return (
                <button
                  key={emote}
                  type="button"
                  data-testid={`${testIdPrefix}-${emote}`}
                  aria-label={`${meta.label} (${formatDuration(meta.durationMs)})`}
                  {...buttonHandlers(emote)}
                  className={`flex h-9 touch-manipulation items-center justify-between gap-1 rounded-lg border px-2 text-left transition-transform active:scale-95 landscape:h-8 ${SECTION_STYLE[meta.category]}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="text-sm leading-none" aria-hidden="true">
                      {meta.symbol}
                    </span>
                    <span className="truncate text-[11px] font-semibold">{meta.shortLabel}</span>
                  </span>
                  <span className="shrink-0 rounded bg-black/30 px-1 py-0.5 font-mono text-[9px] text-[#ffe8a3]">
                    {formatDuration(meta.durationMs)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {/* Couple dances (2 players) */}
        <div>
          <div className="mb-1 text-[9px] font-bold tracking-wider text-[#f59dc4] uppercase">
            Couple Dance · 2
          </div>
          <div className="grid grid-cols-2 gap-1">
            {COUPLE_EMOTES.map((emote) => {
              const meta = EMOTE_META[emote];
              return (
                <button
                  key={emote}
                  type="button"
                  data-testid={`${testIdPrefix}-${emote}`}
                  aria-label={`${meta.label} (${formatDuration(meta.durationMs)})`}
                  {...buttonHandlers(emote)}
                  className={`flex h-9 touch-manipulation items-center justify-between gap-1 rounded-lg border px-2 text-left transition-transform active:scale-95 ${SECTION_STYLE.couple}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="text-sm leading-none" aria-hidden="true">
                      {meta.symbol}
                    </span>
                    <span className="truncate text-[11px] font-semibold">{meta.shortLabel}</span>
                  </span>
                  <span className="shrink-0 rounded bg-black/30 px-1 py-0.5 font-mono text-[9px] text-[#ffd1e6]">
                    {formatDuration(meta.durationMs)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Group dances (3+ players) */}
        <div>
          <div className="mb-1 text-[9px] font-bold tracking-wider text-[#85dcff] uppercase">
            Group Dance · 3+
          </div>
          <div className="grid grid-cols-3 gap-1">
            {GROUP_EMOTES.map((emote) => {
              const meta = EMOTE_META[emote];
              return (
                <button
                  key={emote}
                  type="button"
                  data-testid={`${testIdPrefix}-${emote}`}
                  aria-label={`${meta.label} (${formatDuration(meta.durationMs)})`}
                  {...buttonHandlers(emote)}
                  className={`flex h-10 touch-manipulation flex-col items-center justify-center rounded-lg border px-1 transition-transform active:scale-95 ${SECTION_STYLE.group}`}
                >
                  <span className="flex items-center gap-1">
                    <span className="text-xs leading-none" aria-hidden="true">
                      {meta.symbol}
                    </span>
                    <span className="font-mono text-[8px] text-[#b9ecff]">
                      {formatDuration(meta.durationMs)}
                    </span>
                  </span>
                  <span className="truncate text-[10px] font-semibold leading-tight">
                    {meta.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
