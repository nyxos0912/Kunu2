import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  Armchair,
  CakeSlice,
  Disc3,
  Droplets,
  Flame,
  Gift,
  Heart,
  KeyRound,
  Moon,
  PanelTopClose,
  PanelTopOpen,
  Refrigerator,
  RotateCw,
  Scissors,
  Smile,
  Sparkles,
  Square,
  Sun,
  Target,
  Tv,
  UtensilsCrossed,
  Wind,
  Wine,
  Zap,
} from 'lucide-react';
import {
  EMOTE_META,
  type CandleTargetId,
  type LightingMode,
  type PartyEmote,
} from '@shared/index.ts';
import type { JoinableDanceInvite } from '../game/GameController.ts';
import type { InteractionEligibility } from '../game/interactionHelpers.ts';
import { EmotePicker } from './EmotePicker.tsx';
import { VirtualJoystick } from './VirtualJoystick.tsx';

interface MobileControlsProps {
  disabled: boolean;
  eligibility: InteractionEligibility;
  isBirthdayBoy: boolean;
  lightingMode: LightingMode;
  onJoystickChange: (x: number, y: number) => void;
  onCakeAimChange: (aim: { x: number; y: number } | null) => void;
  onThrowCake: (aimX?: number, aimY?: number) => void;
  onPopBalloon: () => void;
  onOpenDj: () => void;
  onSetLighting: (mode: LightingMode) => void;
  onOpenTv: () => void;
  onToggleWindow: (windowIndex?: number) => void;
  onToggleFireplace: () => void;
  onToggleCandles: (candleTarget?: CandleTargetId) => void;
  onToggleFridge: () => void;
  onTakeFridgeCake: () => void;
  onPlaceFreshCake: () => void;
  onOpenGift: () => void;
  onUnlockCake: () => void;
  onCutCake: () => void;
  onTakeSlice: () => void;
  onFeed: () => void;
  onSmear: () => void;
  onSlap: (targetPlayerId: string) => void;
  slapCooldownSec?: number;
  onSendEmote: (emote: PartyEmote, groupId?: string) => void;
  onCancelDance?: () => void;
  onToggleSeat?: (seatId?: string) => void;
  onSpinBottle?: () => void;
  onTakeDrink?: () => void;
  onTakeSmoke?: () => void;
  onSpillDrink?: () => void;
  onUseToilet?: () => void;
  onRequestDrinkFromStaff?: () => void;
  onRequestSnackFromStaff?: () => void;
  onEatSnack?: () => void;
  onEatDinner?: () => void;
  onGiveSnackToDancer?: (npcId: string) => void;
  onGiveDrinkToDancer?: (npcId: string) => void;
  onDanceDancer?: (npcId: string) => void;
  onJoinDancer?: (npcId: string) => void;
  onKissDancer?: (npcId: string) => void;
  activeDance?: PartyEmote | null;
  joinableDance?: JoinableDanceInvite | null;
}

interface ActionButtonProps {
  testId: string;
  label: string;
  icon: ReactNode;
  accent: 'gold' | 'pop' | 'dj' | 'party' | 'moon' | 'tv' | 'gift' | 'fun' | 'neutral';
  badge?: number;
  disabled?: boolean;
  onTrigger: () => void;
}

const ACCENT_STYLES: Record<ActionButtonProps['accent'], { idle: string; active: string }> = {
  gold: {
    idle: 'border-[#ffe082]/90 bg-[#a8741e]/92 text-[#fff8e1] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#d4972a] scale-95',
  },
  pop: {
    idle: 'border-[#ff9bb3]/90 bg-[#9e355b]/90 text-[#fff0f4] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#c94775] scale-95',
  },
  dj: {
    idle: 'border-[#7de0cf]/90 bg-[#1f6b64]/90 text-[#e8fffb] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#2c948b] scale-95',
  },
  party: {
    idle: 'border-[#f08cff]/90 bg-[#5b2170]/92 text-[#fde8ff] shadow-[0_4px_14px_rgba(180,70,240,0.38)]',
    active: 'border-white bg-[#82329e] scale-95',
  },
  moon: {
    idle: 'border-[#96c0ff]/90 bg-[#1e3152]/92 text-[#e8f2ff] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#2d4a7a] scale-95',
  },
  tv: {
    idle: 'border-[#91c4ff]/90 bg-[#1f4d78]/90 text-[#ecf6ff] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#2e6da6] scale-95',
  },
  gift: {
    idle: 'border-[#f5c878]/90 bg-[#7a3f7d]/90 text-[#fdf2ff] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#9f54a3] scale-95',
  },
  fun: {
    idle: 'border-[#ffc2d1]/90 bg-[#b5486e]/92 text-[#fff5f8] shadow-[0_4px_14px_rgba(0,0,0,0.4)]',
    active: 'border-white bg-[#db5e89] scale-95',
  },
  neutral: {
    idle: 'border-[#c89854]/65 bg-[#231510]/82 text-[#f6e4cd] shadow-[0_4px_12px_rgba(0,0,0,0.38)]',
    active: 'border-[#f2c14e] bg-[#3d251a] scale-95',
  },
};

const AIM_MAX_RADIUS = 30;
const AIM_DEAD_ZONE = 0.16;

/**
 * Dual-purpose CAKE aim joystick:
 * - Drag in any direction to aim with the live dotted trajectory line in the game world.
 * - Release to fire the cake ball along that aimed vector.
 * - Quick tap fires straight forward along your facing direction.
 * Uses independent pointerId tracking so moving with the left joystick works simultaneously.
 */
function CakeAimJoystick({
  disabled,
  throwLabel = 'CAKE',
  onAimChange,
  onFire,
}: {
  disabled: boolean;
  throwLabel?: string;
  onAimChange: (aim: { x: number; y: number } | null) => void;
  onFire: (aimX?: number, aimY?: number) => void;
}) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const aimVecRef = useRef<{ x: number; y: number } | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [aiming, setAiming] = useState(false);

  const updateFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const base = baseRef.current;
      if (!base) return;
      const rect = base.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, AIM_MAX_RADIUS);
      const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
      const offsetX = dist > 0.001 ? Math.cos(angle) * clamped : 0;
      const offsetY = dist > 0.001 ? Math.sin(angle) * clamped : 0;

      setKnobOffset({ x: offsetX, y: offsetY });

      if (clamped / AIM_MAX_RADIUS < AIM_DEAD_ZONE) {
        aimVecRef.current = null;
        onAimChange(null);
      } else {
        const dir = { x: Math.cos(angle), y: Math.sin(angle) };
        aimVecRef.current = dir;
        onAimChange(dir);
      }
    },
    [onAimChange],
  );

  const cancelAim = useCallback(() => {
    pointerIdRef.current = null;
    aimVecRef.current = null;
    setAiming(false);
    setKnobOffset({ x: 0, y: 0 });
    onAimChange(null);
  }, [onAimChange]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || pointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic event fallback
    }
    setAiming(true);
    updateFromPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    updateFromPoint(event.clientX, event.clientY);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const finalAim = aimVecRef.current;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    cancelAim();
    if (finalAim) {
      onFire(finalAim.x, finalAim.y);
    } else {
      onFire();
    }
  };

  const handleCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    cancelAim();
  };

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label="Cake aim joystick — drag to aim, release to fire"
      data-testid="btn-action-cake"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handleCancel}
      onLostPointerCapture={handleCancel}
      className={`touch-control pointer-events-auto relative flex h-[88px] w-[88px] items-center justify-center rounded-full border-2 backdrop-blur-[2px] transition-colors select-none landscape:h-[82px] landscape:w-[82px] ${
        aiming
          ? 'border-[#ffe5a3] bg-[#5c2320]/75 shadow-[0_0_22px_rgba(255,140,165,0.45)]'
          : 'border-[#ffd9a0]/75 bg-[#3b1c19]/65 shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      {/* Aim direction ticks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-t-2 border-l-2 border-[#ffd9a0]/65"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-[#ffd9a0]/65"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1.5 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-b-2 border-l-2 border-[#ffd9a0]/65"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-1.5 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-t-2 border-r-2 border-[#ffd9a0]/65"
      />

      {/* Inner aim reticle ring */}
      <span
        aria-hidden="true"
        className="pointer-events-none h-9 w-9 rounded-full border border-dashed border-[#ffd9a0]/35"
      />

      {/* Draggable frosting thumb knob */}
      <div
        aria-hidden="true"
        style={{
          transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
        }}
        className={`pointer-events-none absolute flex h-12 w-12 flex-col items-center justify-center rounded-full border-2 shadow-lg transition-colors ${
          aiming
            ? 'border-white bg-[#d95b4e] text-[#fff8ee]'
            : 'border-[#ffe2b3] bg-[#b8473c]/95 text-[#fff7eb]'
        }`}
      >
        <Target className="h-4 w-4" aria-hidden="true" />
        <span className="font-display text-[8px] leading-none font-bold tracking-wide">
          {aiming ? 'AIM' : throwLabel}
        </span>
      </div>
    </div>
  );
}

/**
 * Dedicated mobile action button using Pointer Events with independent pointerId
 * tracking so pressing/releasing one button never affects the joysticks or other buttons.
 */
function PointerActionButton({
  testId,
  label,
  icon,
  accent,
  badge,
  disabled = false,
  onTrigger,
}: ActionButtonProps) {
  const pointerIdRef = useRef<number | null>(null);
  const [pressed, setPressed] = useState(false);

  const release = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = null;
    setPressed(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors when pointer was lost.
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || pointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic event fallback.
    }
    setPressed(true);
    onTrigger();
  };

  const handleLostCapture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    setPressed(false);
  };

  const style = ACCENT_STYLES[accent];

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={handleLostCapture}
      className={`touch-control pointer-events-auto relative flex h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-2.5 font-display uppercase tracking-wide backdrop-blur-[2px] transition-transform select-none disabled:opacity-40 landscape:h-12 landscape:min-w-12 ${
        pressed ? style.active : style.idle
      }`}
    >
      <span className="pointer-events-none flex items-center justify-center">{icon}</span>
      <span className="pointer-events-none text-[9px] leading-none font-bold">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border border-[#fff3d6] bg-[#d9483b] px-1 font-sans text-[10px] font-bold text-white tabular-nums">
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * Full dual-stick touch control layer for Android & mobile browsers.
 * - Left joystick: analog movement.
 * - Right joystick (CAKE): drag to aim with dotted trajectory line, release to fire.
 * - Independent Pointer Events (`pointerId`) on every control.
 */
export function MobileControls({
  disabled,
  eligibility,
  isBirthdayBoy,
  lightingMode,
  onJoystickChange,
  onCakeAimChange,
  onThrowCake,
  onPopBalloon,
  onOpenDj,
  onSetLighting,
  onOpenTv,
  onToggleWindow,
  onToggleFireplace,
  onToggleCandles,
  onToggleFridge,
  onTakeFridgeCake,
  onPlaceFreshCake,
  onOpenGift,
  onUnlockCake,
  onCutCake,
  onTakeSlice,
  onFeed,
  onSmear,
  onSlap,
  slapCooldownSec = 0,
  onSendEmote,
  onCancelDance,
  onToggleSeat,
  onSpinBottle,
  onTakeDrink,
  onTakeSmoke,
  onSpillDrink,
  onUseToilet,
  onRequestDrinkFromStaff,
  onRequestSnackFromStaff,
  onEatSnack,
  onEatDinner,
  onGiveSnackToDancer,
  onGiveDrinkToDancer,
  onDanceDancer,
  activeDance,
  joinableDance,
}: MobileControlsProps) {
  const [emoteOpen, setEmoteOpen] = useState(false);

  const showGiftButton =
    eligibility.canSendGift ||
    (isBirthdayBoy && (eligibility.nearGiftCorner || eligibility.unopenedGiftCount > 0));

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
      data-testid="mobile-controls"
    >
      {/* Bottom-center Emote & Cancel Dance cluster (easy thumb reach, well away from aiming joystick) */}
      <div
        className="pointer-events-none absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2 landscape:bottom-3"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* Expandable grouped emote & dance picker */}
        {emoteOpen && (
          <div className="pointer-events-auto max-h-[calc(100dvh-96px)] touch-pan-y overflow-y-auto rounded-xl">
            <EmotePicker
              compact
              testIdPrefix="mobile-emote"
              onSelect={(emote) => {
                onSendEmote(emote);
                setEmoteOpen(false);
              }}
            />
          </div>
        )}

        <div className="pointer-events-none flex items-center gap-2">
          {activeDance && onCancelDance && (
            <PointerActionButton
              testId="btn-action-cancel-dance"
              label="CANCEL"
              accent="pop"
              disabled={disabled}
              icon={<Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />}
              onTrigger={onCancelDance}
            />
          )}

          <PointerActionButton
            testId="btn-action-emote"
            label="EMOTE"
            accent="neutral"
            disabled={disabled}
            icon={<Smile className="h-4 w-4" aria-hidden="true" />}
            onTrigger={() => setEmoteOpen((prev) => !prev)}
          />
        </div>
      </div>

      {/* Bottom-left analog movement joystick (inset from edge for full 360° thumb reach) */}
      <div
        className="pointer-events-none absolute bottom-8 left-7 landscape:bottom-7 landscape:left-10"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
        }}
      >
        <VirtualJoystick disabled={disabled} onChange={onJoystickChange} />
      </div>

      {/* Bottom-right dedicated action cluster + CAKE aim joystick */}
      <div
        className="pointer-events-none absolute right-5 bottom-8 flex flex-col items-end gap-2.5 landscape:right-8 landscape:bottom-7"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >

        {/* Contextual dedicated buttons row */}
        <div className="pointer-events-none flex max-w-[62vw] flex-wrap-reverse items-end justify-end gap-2 landscape:max-w-[54vw]">
          {joinableDance && (
            <PointerActionButton
              testId="btn-action-join-dance"
              label="JOIN"
              accent={EMOTE_META[joinableDance.emote].category === 'couple' ? 'fun' : 'dj'}
              disabled={disabled}
              icon={<span className="text-sm leading-none">{EMOTE_META[joinableDance.emote].symbol}</span>}
              onTrigger={() => onSendEmote(joinableDance.emote, joinableDance.groupId)}
            />
          )}

          {eligibility.canPlaceFreshCake && (
            <PointerActionButton
              testId="btn-action-place-cake"
              label="SET CAKE"
              accent="gold"
              disabled={disabled}
              icon={<CakeSlice className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onPlaceFreshCake}
            />
          )}

          {eligibility.canUnlockCake && (
            <PointerActionButton
              testId="btn-action-unlock"
              label="UNLOCK"
              accent="gold"
              disabled={disabled}
              icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onUnlockCake}
            />
          )}

          {eligibility.canCutCake && (
            <PointerActionButton
              testId="btn-action-cut"
              label="CUT"
              accent="gold"
              disabled={disabled}
              icon={<Scissors className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onCutCake}
            />
          )}

          {eligibility.canTakeSlice && (
            <PointerActionButton
              testId="btn-action-take"
              label="TAKE"
              accent="gold"
              disabled={disabled}
              icon={<CakeSlice className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onTakeSlice}
            />
          )}

          {eligibility.nearFridge && (
            <>
              <PointerActionButton
                testId="btn-action-fridge"
                label={eligibility.fridgeIsOpen ? 'CLOSE' : 'FRIDGE'}
                accent={eligibility.fridgeIsOpen ? 'moon' : 'tv'}
                disabled={disabled}
                icon={<Refrigerator className="h-4 w-4" aria-hidden="true" />}
                onTrigger={onToggleFridge}
              />
              {eligibility.canTakeFridgeCake && (
                <PointerActionButton
                  testId="btn-action-take-fridge-cake"
                  label="CAKE"
                  accent="gold"
                  disabled={disabled}
                  icon={<CakeSlice className="h-4 w-4" aria-hidden="true" />}
                  onTrigger={onTakeFridgeCake}
                />
              )}
            </>
          )}

          {eligibility.canFeed && (
            <PointerActionButton
              testId="btn-action-feed"
              label="FEED"
              accent="fun"
              disabled={disabled}
              icon={<Heart className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onFeed}
            />
          )}

          {eligibility.canSmear && (
            <PointerActionButton
              testId="btn-action-smear"
              label="SMEAR"
              accent="fun"
              disabled={disabled}
              icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onSmear}
            />
          )}

          {eligibility.canSlap && eligibility.slapTarget && (
            <PointerActionButton
              testId="btn-action-slap"
              label={slapCooldownSec > 0 ? `SLAP ${slapCooldownSec}s` : 'SLAP'}
              accent="pop"
              disabled={disabled || slapCooldownSec > 0}
              icon={<span className="text-sm leading-none" aria-hidden="true">👋</span>}
              onTrigger={() => onSlap(eligibility.slapTarget!.id)}
            />
          )}

          {eligibility.nearestBalloon && (
            <PointerActionButton
              testId="btn-action-pop"
              label="POP"
              accent="pop"
              disabled={disabled}
              icon={<Zap className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onPopBalloon}
            />
          )}

          {eligibility.nearDj && (
            <>
              {lightingMode !== 'party' ? (
                <PointerActionButton
                  testId="btn-action-party-mode"
                  label="PARTY"
                  accent="party"
                  disabled={disabled}
                  icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                  onTrigger={() => onSetLighting('party')}
                />
              ) : (
                <PointerActionButton
                  testId="btn-action-party-off"
                  label="NATURAL"
                  accent="moon"
                  disabled={disabled}
                  icon={<Moon className="h-4 w-4" aria-hidden="true" />}
                  onTrigger={() => onSetLighting('natural')}
                />
              )}

              {lightingMode === 'normal' ? (
                <PointerActionButton
                  testId="btn-action-natural-only"
                  label="MOON"
                  accent="moon"
                  disabled={disabled}
                  icon={<Moon className="h-4 w-4" aria-hidden="true" />}
                  onTrigger={() => onSetLighting('natural')}
                />
              ) : (
                <PointerActionButton
                  testId="btn-action-lights-on"
                  label="LIGHTS"
                  accent="gold"
                  disabled={disabled}
                  icon={<Sun className="h-4 w-4" aria-hidden="true" />}
                  onTrigger={() => onSetLighting('normal')}
                />
              )}

              <PointerActionButton
                testId="btn-action-dj"
                label="DJ"
                accent="dj"
                disabled={disabled}
                icon={<Disc3 className="h-4 w-4" aria-hidden="true" />}
                onTrigger={onOpenDj}
              />
            </>
          )}

          {eligibility.nearTv && (
            <PointerActionButton
              testId="btn-action-tv"
              label="TV"
              accent="tv"
              disabled={disabled}
              icon={<Tv className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onOpenTv}
            />
          )}

          {eligibility.nearWindowIndex !== null && (
            <PointerActionButton
              testId="btn-action-window"
              label={eligibility.isNearestWindowClosed ? 'OPEN' : 'CLOSE'}
              accent="moon"
              disabled={disabled}
              icon={
                eligibility.isNearestWindowClosed ? (
                  <PanelTopOpen className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PanelTopClose className="h-4 w-4" aria-hidden="true" />
                )
              }
              onTrigger={() => onToggleWindow(eligibility.nearWindowIndex ?? undefined)}
            />
          )}

          {eligibility.nearFireplace && (
            <PointerActionButton
              testId="btn-action-fireplace"
              label={eligibility.fireplaceLit ? 'OUT FIRE' : 'FIRE'}
              accent={eligibility.fireplaceLit ? 'moon' : 'gold'}
              disabled={disabled}
              icon={<Flame className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onToggleFireplace}
            />
          )}

          {eligibility.nearCandleTarget !== null && (
            <PointerActionButton
              testId="btn-action-candles"
              label={eligibility.isNearestCandleLit ? 'BLOW' : 'CANDLE'}
              accent={eligibility.isNearestCandleLit ? 'moon' : 'gold'}
              disabled={disabled}
              icon={
                eligibility.isNearestCandleLit ? (
                  <Wind className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Flame className="h-4 w-4" aria-hidden="true" />
                )
              }
              onTrigger={() => onToggleCandles(eligibility.nearCandleTarget ?? undefined)}
            />
          )}

          {showGiftButton && (
            <PointerActionButton
              testId="btn-action-gift"
              label="GIFT"
              accent="gift"
              badge={isBirthdayBoy ? eligibility.unopenedGiftCount : undefined}
              disabled={disabled}
              icon={<Gift className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onOpenGift}
            />
          )}

          {(eligibility.isSitting || eligibility.nearSeat) && onToggleSeat && (
            <PointerActionButton
              testId="btn-action-seat"
              label={eligibility.isSitting ? 'STAND' : 'SIT'}
              accent={eligibility.isSitting ? 'moon' : 'dj'}
              disabled={disabled}
              icon={<Armchair className="h-4 w-4" aria-hidden="true" />}
              onTrigger={() => onToggleSeat(eligibility.nearSeat?.id)}
            />
          )}

          {eligibility.nearBottleTable && onSpinBottle && (
            <PointerActionButton
              testId="btn-action-spin-bottle"
              label={eligibility.isBottleSpinning ? 'SPIN...' : 'SPIN'}
              accent="gold"
              disabled={disabled || eligibility.isBottleSpinning}
              icon={
                <RotateCw
                  className={`h-4 w-4 ${eligibility.isBottleSpinning ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              }
              onTrigger={onSpinBottle}
            />
          )}

          {eligibility.nearMiniBar && onTakeDrink && (
            <PointerActionButton
              testId="btn-action-take-drink"
              label="DRINK"
              accent="gold"
              disabled={disabled}
              icon={<Wine className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onTakeDrink}
            />
          )}

          {eligibility.nearMiniBar && onTakeSmoke && (
            <PointerActionButton
              testId="btn-action-take-smoke"
              label="SMOKE"
              accent="neutral"
              disabled={disabled}
              icon={<Wind className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onTakeSmoke}
            />
          )}

          {eligibility.hasDrinkBottle && onSpillDrink && (
            <PointerActionButton
              testId="btn-action-spill-drink"
              label="SPILL"
              accent="tv"
              disabled={disabled}
              icon={<Droplets className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onSpillDrink}
            />
          )}

          {eligibility.canGetDrinkFromStaff && !eligibility.nearMiniBar && onRequestDrinkFromStaff && (
            <PointerActionButton
              testId="btn-action-staff-drink"
              label="DRINK"
              accent="gold"
              disabled={disabled}
              icon={<Wine className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onRequestDrinkFromStaff}
            />
          )}

          {eligibility.canGetSnackFromStaff && onRequestSnackFromStaff && (
            <PointerActionButton
              testId="btn-action-staff-snack"
              label="SNACK"
              accent="gift"
              disabled={disabled}
              icon={<UtensilsCrossed className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onRequestSnackFromStaff}
            />
          )}

          {eligibility.hasSnack && onEatSnack && (
            <PointerActionButton
              testId="btn-action-eat-snack"
              label={eligibility.heldSnackLabel ? `EAT ${eligibility.heldSnackLabel}` : 'EAT'}
              accent="fun"
              disabled={disabled}
              icon={<UtensilsCrossed className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onEatSnack}
            />
          )}

          {eligibility.canEatDinner && onEatDinner && (
            <PointerActionButton
              testId="btn-action-eat-dinner"
              label="EAT DINNER"
              accent="gold"
              disabled={disabled}
              icon={<UtensilsCrossed className="h-4 w-4" aria-hidden="true" />}
              onTrigger={onEatDinner}
            />
          )}

          {eligibility.canGiveSnackToDancer && eligibility.nearDancer && onGiveSnackToDancer && (
            <PointerActionButton
              testId="btn-action-give-dancer-snack"
              label="GIVE SNACK"
              accent="gift"
              disabled={disabled}
              icon={<UtensilsCrossed className="h-4 w-4" aria-hidden="true" />}
              onTrigger={() => onGiveSnackToDancer(eligibility.nearDancer!.id)}
            />
          )}

          {eligibility.canGiveDrinkToDancer && eligibility.nearDancer && onGiveDrinkToDancer && (
            <PointerActionButton
              testId="btn-action-give-dancer-drink"
              label="GIVE DRINK"
              accent="gold"
              disabled={disabled}
              icon={<Wine className="h-4 w-4" aria-hidden="true" />}
              onTrigger={() => onGiveDrinkToDancer(eligibility.nearDancer!.id)}
            />
          )}

          {eligibility.nearDancer &&
            onDanceDancer &&
            !(
              eligibility.kissingDancer &&
              eligibility.kissingDancer.id === eligibility.nearDancer.id &&
              eligibility.kissingDancer.coupleDancing
            ) && (
              <PointerActionButton
                testId="btn-action-dance-dancer"
                label="DANCE"
                accent="dj"
                disabled={disabled}
                icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                onTrigger={() => onDanceDancer(eligibility.nearDancer!.id)}
              />
            )}

          {eligibility.nearToilet && onUseToilet && (
            <PointerActionButton
              testId="btn-action-use-toilet"
              label="TOILET"
              accent="tv"
              disabled={disabled}
              icon={
                <span className="text-base leading-none" aria-hidden="true">
                  🚽
                </span>
              }
              onTrigger={onUseToilet}
            />
          )}
        </div>

        {/* Bottom primary row: CAKE aim joystick */}
        <div className="pointer-events-none flex items-end gap-2.5">
          <CakeAimJoystick
            disabled={disabled}
            throwLabel={
              eligibility.heldThrowKind === 'whole_cake'
                ? 'THROW'
                : eligibility.heldThrowKind === 'cake_slice'
                  ? 'SLICE'
                  : 'CAKE'
            }
            onAimChange={onCakeAimChange}
            onFire={onThrowCake}
          />
        </div>
      </div>
    </div>
  );
}
