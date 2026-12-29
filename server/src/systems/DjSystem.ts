import {
  DJ_TRACKS,
  type DjAction,
  type DjState,
  type LightingMode,
  type RoomActionResult,
} from '@shared/index.ts';

/**
 * Authoritative DJ booth state machine.
 * Tracks only playback metadata, lighting mode, and timestamps so clients
 * synchronize locally without transmitting audio bytes over Socket.IO.
 */
export class DjSystem {
  private trackIndex = 0;
  private isPlaying = false;
  private lightingMode: LightingMode = 'normal';
  private startedAtServerTime: number | null = null;
  private pausedPositionMs = 0;
  private revision = 0;
  private updatedBy: string | null = null;

  getState(): DjState {
    const track = DJ_TRACKS[this.trackIndex] ?? DJ_TRACKS[0];
    return {
      trackIndex: this.trackIndex,
      trackId: track ? track.id : null,
      isPlaying: this.isPlaying,
      lightingMode: this.lightingMode,
      startedAtServerTime: this.startedAtServerTime,
      pausedPositionMs: Math.max(0, Math.round(this.pausedPositionMs)),
      revision: this.revision,
      updatedBy: this.updatedBy,
    };
  }

  derivePositionMs(now: number): number {
    if (!this.isPlaying || this.startedAtServerTime === null) {
      return Math.max(0, this.pausedPositionMs);
    }
    return Math.max(0, this.pausedPositionMs + Math.max(0, now - this.startedAtServerTime));
  }

  applyAction(
    action: DjAction,
    actorName: string,
    now: number,
    trackId?: string,
    lightingMode?: LightingMode,
  ): RoomActionResult<DjState> {
    if (action === 'set_lighting') {
      if (lightingMode !== 'normal' && lightingMode !== 'party' && lightingMode !== 'natural') {
        return {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Please choose a valid lighting mode.' },
        };
      }
      if (this.lightingMode !== lightingMode) {
        this.lightingMode = lightingMode;
        this.revision += 1;
        this.updatedBy = actorName;
      }
      return { ok: true, data: this.getState() };
    }

    if (DJ_TRACKS.length === 0) {
      return { ok: true, data: this.getState() };
    }

    switch (action) {
      case 'play': {
        if (!this.isPlaying) {
          this.isPlaying = true;
          this.startedAtServerTime = now;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case 'pause': {
        if (this.isPlaying) {
          this.pausedPositionMs = this.derivePositionMs(now);
          this.isPlaying = false;
          this.startedAtServerTime = null;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case 'next': {
        this.trackIndex = (this.trackIndex + 1) % DJ_TRACKS.length;
        this.pausedPositionMs = 0;
        this.startedAtServerTime = this.isPlaying ? now : null;
        this.revision += 1;
        this.updatedBy = actorName;
        break;
      }
      case 'prev': {
        this.trackIndex = (this.trackIndex - 1 + DJ_TRACKS.length) % DJ_TRACKS.length;
        this.pausedPositionMs = 0;
        this.startedAtServerTime = this.isPlaying ? now : null;
        this.revision += 1;
        this.updatedBy = actorName;
        break;
      }
      case 'select': {
        if (!trackId) {
          return {
            ok: false,
            error: { code: 'INVALID_PAYLOAD', message: 'Please specify a track ID.' },
          };
        }
        const foundIndex = DJ_TRACKS.findIndex((t) => t.id === trackId);
        if (foundIndex < 0) {
          return {
            ok: false,
            error: { code: 'NOT_FOUND', message: 'That track is not in the DJ library.' },
          };
        }
        this.trackIndex = foundIndex;
        this.pausedPositionMs = 0;
        this.startedAtServerTime = this.isPlaying ? now : null;
        this.revision += 1;
        this.updatedBy = actorName;
        break;
      }
    }
    return { ok: true, data: this.getState() };
  }
}
