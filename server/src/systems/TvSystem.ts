import crypto from 'node:crypto';
import {
  TV_MEDIA_ITEMS,
  type RoomActionResult,
  type TvAction,
  type TvState,
} from '@shared/index.ts';

/**
 * Authoritative shared TV state machine.
 * Image IDs are strictly validated against the build-time TV_MEDIA_ITEMS manifest;
 * arbitrary external URLs are never accepted.
 */
export class TvSystem {
  private isOn = false;
  private currentIndex = TV_MEDIA_ITEMS.length > 0 ? 0 : -1;
  private revision = 0;
  private updatedBy: string | null = null;
  private updatedAt: number;

  constructor(now: number = Date.now()) {
    this.updatedAt = now;
  }

  getState(): TvState {
    const item =
      this.currentIndex >= 0 && this.currentIndex < TV_MEDIA_ITEMS.length
        ? TV_MEDIA_ITEMS[this.currentIndex]
        : undefined;
    return {
      isOn: this.isOn,
      currentImageId: item ? item.id : null,
      currentIndex: item ? this.currentIndex : -1,
      revision: this.revision,
      updatedBy: this.updatedBy,
      updatedAt: this.updatedAt,
    };
  }

  applyAction(
    action: TvAction,
    actorName: string,
    now: number,
    imageId?: string,
  ): RoomActionResult<TvState> {
    const total = TV_MEDIA_ITEMS.length;
    let changed = false;

    switch (action) {
      case 'power_on': {
        if (!this.isOn) {
          this.isOn = true;
          changed = true;
        }
        if (total > 0 && (this.currentIndex < 0 || this.currentIndex >= total)) {
          this.currentIndex = 0;
          changed = true;
        }
        break;
      }
      case 'power_off': {
        if (this.isOn) {
          this.isOn = false;
          changed = true;
        }
        break;
      }
      case 'toggle_power': {
        this.isOn = !this.isOn;
        if (this.isOn && total > 0 && (this.currentIndex < 0 || this.currentIndex >= total)) {
          this.currentIndex = 0;
        }
        changed = true;
        break;
      }
      case 'next': {
        if (total === 0) {
          if (!this.isOn) {
            this.isOn = true;
            changed = true;
          }
          break;
        }
        this.isOn = true;
        this.currentIndex = this.currentIndex < 0 ? 0 : (this.currentIndex + 1) % total;
        changed = true;
        break;
      }
      case 'prev': {
        if (total === 0) {
          if (!this.isOn) {
            this.isOn = true;
            changed = true;
          }
          break;
        }
        this.isOn = true;
        this.currentIndex = this.currentIndex < 0 ? total - 1 : (this.currentIndex - 1 + total) % total;
        changed = true;
        break;
      }
      case 'random': {
        if (total === 0) {
          if (!this.isOn) {
            this.isOn = true;
            changed = true;
          }
          break;
        }
        this.isOn = true;
        if (total === 1) {
          this.currentIndex = 0;
        } else {
          let nextIdx = crypto.randomInt(0, total);
          if (nextIdx === this.currentIndex) {
            nextIdx = (nextIdx + 1) % total;
          }
          this.currentIndex = nextIdx;
        }
        changed = true;
        break;
      }
      case 'select': {
        if (!imageId) {
          return {
            ok: false,
            error: { code: 'INVALID_PAYLOAD', message: 'Please choose a TV image ID.' },
          };
        }
        const foundIndex = TV_MEDIA_ITEMS.findIndex((item) => item.id === imageId);
        if (foundIndex < 0) {
          return {
            ok: false,
            error: { code: 'NOT_FOUND', message: 'That picture is not in the TV library.' },
          };
        }
        this.isOn = true;
        if (this.currentIndex !== foundIndex || !changed) {
          this.currentIndex = foundIndex;
          changed = true;
        }
        break;
      }
    }

    if (changed) {
      this.revision += 1;
      this.updatedBy = actorName;
      this.updatedAt = now;
    }

    return { ok: true, data: this.getState() };
  }
}
