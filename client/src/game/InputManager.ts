import { normalizeInputVector, PARTY_EMOTES, type PartyEmote, type Vec2 } from '@shared/index.ts';

const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function isTextInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export interface InputActionCallbacks {
  onInteract?: () => void;
  onThrowCake?: () => void;
  onToggleLights?: () => void;
  onToggleCandles?: () => void;
  onOpenMiniGames?: () => void;
  onAbility?: () => void;
  onHideInteract?: () => void;
  onReviveChange?: (holding: boolean) => void;
  onEmote?: (emote: PartyEmote) => void;
  onFirstGesture?: () => void;
}

/**
 * Tracks desktop WASD/Arrow keys, E/Space/F/1-6 shortcuts, and mobile analog
 * joystick vector independently with zero interference when typing in modals.
 */
export class InputManager {
  private readonly pressed = new Set<string>();
  private touchVec: Vec2 = { x: 0, y: 0 };
  private attached = false;
  private enabled = true;
  private callbacks: InputActionCallbacks = {};

  setActionCallbacks(callbacks: InputActionCallbacks): void {
    this.callbacks = callbacks;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    this.callbacks.onFirstGesture?.();
    if (!this.enabled || isTextInputFocused(event.target)) {
      return;
    }
    if (MOVEMENT_KEYS.has(event.code)) {
      event.preventDefault();
      this.pressed.add(event.code);
      return;
    }
    if (!event.repeat) {
      if (event.code === 'KeyE') {
        event.preventDefault();
        this.callbacks.onInteract?.();
      } else if (event.code === 'KeyL') {
        event.preventDefault();
        this.callbacks.onToggleLights?.();
      } else if (event.code === 'KeyC') {
        event.preventDefault();
        this.callbacks.onToggleCandles?.();
      } else if (event.code === 'KeyG') {
        event.preventDefault();
        this.callbacks.onOpenMiniGames?.();
      } else if (event.code === 'KeyQ') {
        event.preventDefault();
        this.callbacks.onAbility?.();
      } else if (event.code === 'KeyH') {
        event.preventDefault();
        this.callbacks.onHideInteract?.();
      } else if (event.code === 'KeyR') {
        event.preventDefault();
        this.callbacks.onReviveChange?.(true);
      } else if (event.code === 'Space' || event.code === 'KeyF') {
        event.preventDefault();
        this.callbacks.onThrowCake?.();
      } else if (event.code.startsWith('Digit')) {
        const idx = Number.parseInt(event.code.slice(5), 10) - 1;
        if (idx >= 0 && idx < PARTY_EMOTES.length) {
          this.callbacks.onEmote?.(PARTY_EMOTES[idx]);
        }
      }
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (MOVEMENT_KEYS.has(event.code)) {
      this.pressed.delete(event.code);
    } else if (event.code === 'KeyR') {
      this.callbacks.onReviveChange?.(false);
    }
  };

  private readonly onPointerGesture = (): void => {
    this.callbacks.onFirstGesture?.();
  };

  private readonly onBlur = (): void => {
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.pressed.clear();
      this.touchVec = { x: 0, y: 0 };
    }
  };

  attach(): void {
    if (this.attached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onPointerGesture, { passive: true });
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.attached = true;
  }

  detach(): void {
    if (!this.attached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onPointerGesture);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
    this.attached = false;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pressed.clear();
      this.touchVec = { x: 0, y: 0 };
    }
  }

  setTouchVector(x: number, y: number): void {
    if (!this.enabled) {
      this.touchVec = { x: 0, y: 0 };
      return;
    }
    const mag = Math.hypot(x, y);
    if (mag < 0.12) {
      this.touchVec = { x: 0, y: 0 };
      return;
    }
    this.touchVec = normalizeInputVector(x, y);
  }

  reset(): void {
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
  }

  getMovementVector(): Vec2 {
    if (!this.enabled) {
      return { x: 0, y: 0 };
    }
    let rawX = this.touchVec.x;
    let rawY = this.touchVec.y;
    if (this.pressed.has('KeyA') || this.pressed.has('ArrowLeft')) rawX -= 1;
    if (this.pressed.has('KeyD') || this.pressed.has('ArrowRight')) rawX += 1;
    if (this.pressed.has('KeyW') || this.pressed.has('ArrowUp')) rawY -= 1;
    if (this.pressed.has('KeyS') || this.pressed.has('ArrowDown')) rawY += 1;
    return normalizeInputVector(rawX, rawY);
  }
}
