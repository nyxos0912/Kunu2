import {
  PARTY_ROOM_WORLD,
  findNearestWindowIndex,
  getWindowAnchor,
  isNearCandleTarget,
  isNearFireplace,
  isNearFridge,
  isWithinRange,
  INTERACTION_RANGE_WINDOW,
  FRIDGE_CHILL_DELAY_MS,
  FRIDGE_CHILL_RAMP_MS,
  type AmbianceAction,
  type AmbianceState,
  type CandleTargetId,
  type Player,
  type RoomActionResult,
} from '@shared/index.ts';

/**
 * Authoritative room ambiance state machine controlling window shutters,
 * the north fireplace fire, and all candle groups (mantle, banquet table, cake).
 */
export class AmbianceSystem {
  private windowsClosed: boolean[];
  private fireplaceLit = true;
  private mantleCandlesLit = true;
  private banquetCandlesLit = true;
  private cakeCandlesLit = true;
  private fridgeIsOpen = false;
  private fridgeOpenedAt: number | null = null;
  private fridgeChillActive = false;
  private chillIntensity = 0;
  private revision = 0;
  private updatedBy: string | null = null;

  constructor() {
    this.windowsClosed = PARTY_ROOM_WORLD.windows.map(() => false);
  }

  getState(): AmbianceState {
    return {
      windowsClosed: [...this.windowsClosed],
      fireplaceLit: this.fireplaceLit,
      mantleCandlesLit: this.mantleCandlesLit,
      banquetCandlesLit: this.banquetCandlesLit,
      cakeCandlesLit: this.cakeCandlesLit,
      fridgeIsOpen: this.fridgeIsOpen,
      fridgeOpenedAt: this.fridgeOpenedAt,
      fridgeChillActive: this.fridgeChillActive,
      chillIntensity: this.chillIntensity,
      revision: this.revision,
      updatedBy: this.updatedBy,
    };
  }

  /**
   * Advances the open-fridge chill timer. Once the fridge stays open for
   * FRIDGE_CHILL_DELAY_MS (20s), the room chills and intensity ramps 0 -> 1.
   */
  updateChill(now: number): {
    changed: boolean;
    activeTransition: boolean;
    active: boolean;
    state: AmbianceState;
  } {
    const prevActive = this.fridgeChillActive;
    const prevIntensity = this.chillIntensity;

    if (!this.fridgeIsOpen || this.fridgeOpenedAt === null) {
      this.fridgeChillActive = false;
      this.chillIntensity = 0;
    } else {
      const elapsed = now - this.fridgeOpenedAt;
      if (elapsed >= FRIDGE_CHILL_DELAY_MS) {
        this.fridgeChillActive = true;
        const raw = (elapsed - FRIDGE_CHILL_DELAY_MS) / FRIDGE_CHILL_RAMP_MS;
        this.chillIntensity = Math.round(Math.min(1, Math.max(0.05, raw)) * 100) / 100;
      } else {
        this.fridgeChillActive = false;
        this.chillIntensity = 0;
      }
    }

    const activeTransition = prevActive !== this.fridgeChillActive;
    const intensityChanged = Math.abs(prevIntensity - this.chillIntensity) >= 0.02;
    const changed = activeTransition || intensityChanged;
    if (activeTransition) {
      this.revision += 1;
    }

    return {
      changed,
      activeTransition,
      active: this.fridgeChillActive,
      state: this.getState(),
    };
  }

  isFridgeOpen(): boolean {
    return this.fridgeIsOpen;
  }

  relightCakeAndTableCandles(actorName: string): AmbianceState {
    this.cakeCandlesLit = true;
    this.banquetCandlesLit = true;
    this.revision += 1;
    this.updatedBy = actorName;
    return this.getState();
  }

  applyAction(
    player: Player,
    action: AmbianceAction,
    cakeIsCut: boolean,
    options?: {
      windowIndex?: number;
      closed?: boolean;
      candleTarget?: CandleTargetId;
      lit?: boolean;
      now?: number;
    },
  ): RoomActionResult<{
    state: AmbianceState;
    windowIndex?: number;
    candleTarget?: CandleTargetId;
    value: boolean;
  }> {
    if (action === 'toggle_window') {
      const idx =
        options?.windowIndex !== undefined
          ? options.windowIndex
          : findNearestWindowIndex(player.position);
      if (idx === null || idx < 0 || idx >= this.windowsClosed.length) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to a window to open or close it.' },
        };
      }
      const anchor = getWindowAnchor(idx);
      if (!anchor || !isWithinRange(player.position, anchor, INTERACTION_RANGE_WINDOW)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to that window to open or close it.' },
        };
      }
      const nextClosed =
        typeof options?.closed === 'boolean' ? options.closed : !this.windowsClosed[idx];
      if (this.windowsClosed[idx] !== nextClosed) {
        this.windowsClosed[idx] = nextClosed;
        this.revision += 1;
        this.updatedBy = player.name;
      }
      return {
        ok: true,
        data: { state: this.getState(), windowIndex: idx, value: nextClosed },
      };
    }

    if (action === 'set_all_windows') {
      const nearIdx = findNearestWindowIndex(player.position);
      if (nearIdx === null) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to a window to close or open all.' },
        };
      }
      const nextClosed =
        typeof options?.closed === 'boolean'
          ? options.closed
          : this.windowsClosed.some((c) => !c);
      let changed = false;
      for (let i = 0; i < this.windowsClosed.length; i++) {
        if (this.windowsClosed[i] !== nextClosed) {
          this.windowsClosed[i] = nextClosed;
          changed = true;
        }
      }
      if (changed) {
        this.revision += 1;
        this.updatedBy = player.name;
      }
      return {
        ok: true,
        data: { state: this.getState(), value: nextClosed },
      };
    }

    if (action === 'toggle_fireplace') {
      if (!isNearFireplace(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to the fireplace to control the fire.' },
        };
      }
      const nextLit =
        typeof options?.lit === 'boolean' ? options.lit : !this.fireplaceLit;
      if (this.fireplaceLit !== nextLit) {
        this.fireplaceLit = nextLit;
        this.revision += 1;
        this.updatedBy = player.name;
      }
      return {
        ok: true,
        data: { state: this.getState(), value: nextLit },
      };
    }

    if (action === 'toggle_candles') {
      const target = options?.candleTarget;
      if (!target) {
        return {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Please specify which candles to toggle.' },
        };
      }
      if (target === 'cake' && cakeIsCut) {
        return {
          ok: false,
          error: { code: 'INVALID_STATE', message: 'The cake has already been cut!' },
        };
      }
      if (!isNearCandleTarget(player.position, target, cakeIsCut)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to the candles to blow them out or light them.' },
        };
      }

      let nextLit: boolean;
      if (target === 'mantle') {
        nextLit = typeof options?.lit === 'boolean' ? options.lit : !this.mantleCandlesLit;
        if (this.mantleCandlesLit !== nextLit) {
          this.mantleCandlesLit = nextLit;
          this.revision += 1;
          this.updatedBy = player.name;
        }
      } else if (target === 'banquet') {
        nextLit = typeof options?.lit === 'boolean' ? options.lit : !this.banquetCandlesLit;
        if (this.banquetCandlesLit !== nextLit) {
          this.banquetCandlesLit = nextLit;
          this.revision += 1;
          this.updatedBy = player.name;
        }
      } else {
        nextLit = typeof options?.lit === 'boolean' ? options.lit : !this.cakeCandlesLit;
        if (this.cakeCandlesLit !== nextLit) {
          this.cakeCandlesLit = nextLit;
          this.revision += 1;
          this.updatedBy = player.name;
        }
      }

      return {
        ok: true,
        data: { state: this.getState(), candleTarget: target, value: nextLit },
      };
    }

    if (action === 'toggle_fridge') {
      if (!isNearFridge(player.position)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Walk closer to the fridge to open or close it.' },
        };
      }
      const nextOpen =
        typeof options?.closed === 'boolean' ? !options.closed : !this.fridgeIsOpen;
      if (this.fridgeIsOpen !== nextOpen) {
        this.fridgeIsOpen = nextOpen;
        if (nextOpen) {
          this.fridgeOpenedAt = options?.now ?? Date.now();
          this.fridgeChillActive = false;
          this.chillIntensity = 0;
        } else {
          this.fridgeOpenedAt = null;
          this.fridgeChillActive = false;
          this.chillIntensity = 0;
        }
        this.revision += 1;
        this.updatedBy = player.name;
      }
      return {
        ok: true,
        data: { state: this.getState(), value: nextOpen },
      };
    }

    return {
      ok: false,
      error: { code: 'INVALID_PAYLOAD', message: 'Unknown room ambiance action.' },
    };
  }
}
