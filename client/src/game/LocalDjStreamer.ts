import type { DjCustomTrackMeta, DjRtcSignalPayload } from '@shared/index.ts';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function sanitizeTrackTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
  return (withoutExt || 'Local Device Track').slice(0, 80);
}

export interface LocalFileLoaded {
  title: string;
  durationMs: number;
}

/**
 * Streams a user-selected audio file directly from their device via WebRTC P2P.
 * Audio bytes NEVER leave the browser toward the backend server — the uploader's
 * device is the sole medium for playback and live room streaming.
 */
export class LocalDjStreamer {
  private localPlayerId: string | null = null;
  private localObjectUrl: string | null = null;
  private localAudioEl: HTMLAudioElement | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;
  private activeCustomTrack: DjCustomTrackMeta | null = null;
  private captureStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private captureSource: MediaElementAudioSourceNode | null = null;
  private hostPeers = new Map<string, RTCPeerConnection>();
  private listenerPeer: RTCPeerConnection | null = null;
  private listenerTrackIdRequested: string | null = null;
  private pendingLocalSeekSec: number | null = null;
  private effectiveMusicVolume = 0.65;
  private muted = false;
  private sendSignal?: (payload: DjRtcSignalPayload) => void;
  private onAutoplayBlocked?: (blocked: boolean) => void;
  private onError?: (msg: string | null) => void;

  setCallbacks(callbacks: {
    sendSignal: (payload: DjRtcSignalPayload) => void;
    onAutoplayBlocked?: (blocked: boolean) => void;
    onError?: (msg: string | null) => void;
  }): void {
    this.sendSignal = callbacks.sendSignal;
    this.onAutoplayBlocked = callbacks.onAutoplayBlocked;
    this.onError = callbacks.onError;
  }

  setLocalPlayerId(playerId: string | null): void {
    this.localPlayerId = playerId;
  }

  setVolume(effectiveMusicVolume: number, muted: boolean): void {
    this.effectiveMusicVolume = Math.max(0, Math.min(1, effectiveMusicVolume));
    this.muted = muted;
    if (this.localAudioEl) {
      this.localAudioEl.volume = this.effectiveMusicVolume * 0.9;
      this.localAudioEl.muted = this.muted;
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.volume = this.effectiveMusicVolume * 0.9;
      this.remoteAudioEl.muted = this.muted;
    }
  }

  /**
   * Loads a user-picked local audio File into browser memory (never sent to server).
   */
  async loadLocalFile(file: File): Promise<LocalFileLoaded> {
    this.releaseLocalSource();
    const objectUrl = URL.createObjectURL(file);
    this.localObjectUrl = objectUrl;

    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.src = objectUrl;
    el.volume = this.effectiveMusicVolume * 0.9;
    el.muted = this.muted;
    this.localAudioEl = el;

    const durationMs = await new Promise<number>((resolve) => {
      let settled = false;
      const done = (ms: number) => {
        if (settled) return;
        settled = true;
        resolve(ms);
      };
      const timer = setTimeout(() => done(0), 2500);
      el.addEventListener(
        'loadedmetadata',
        () => {
          clearTimeout(timer);
          done(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : 0);
        },
        { once: true },
      );
      el.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          done(0);
        },
        { once: true },
      );
      el.load();
    });

    if (durationMs === 0 && el.error) {
      this.releaseLocalSource();
      throw new Error('Could not decode that audio file on this device.');
    }

    // Begin playback immediately on the host device so the user gesture unlocks audio
    this.playLocalElement(el);
    return {
      title: sanitizeTrackTitle(file.name),
      durationMs,
    };
  }

  /**
   * Synchronizes host or listener state whenever authoritative dj:state updates.
   */
  syncCustomTrack(track: DjCustomTrackMeta | null, isPlaying: boolean, elapsedMs: number): void {
    const prevId = this.activeCustomTrack?.id ?? null;
    const nextId = track?.id ?? null;
    this.activeCustomTrack = track;

    if (!track) {
      this.listenerTrackIdRequested = null;
      this.closeListenerPeer();
      this.closeAllHostPeers();
      if (this.localAudioEl && !this.localAudioEl.paused) {
        try {
          this.localAudioEl.pause();
        } catch {
          // ignore
        }
      }
      this.releaseLocalSource();
      return;
    }

    const isHost = Boolean(this.localPlayerId && track.hostPlayerId === this.localPlayerId);
    if (isHost) {
      this.closeListenerPeer();
      this.listenerTrackIdRequested = null;
      if (this.localAudioEl) {
        if (isPlaying) {
          if (Number.isFinite(this.localAudioEl.duration) && this.localAudioEl.duration > 0) {
            const targetSec = (elapsedMs / 1000) % this.localAudioEl.duration;
            if (Math.abs(this.localAudioEl.currentTime - targetSec) > 2.2) {
              try {
                this.localAudioEl.currentTime = targetSec;
              } catch {
                this.pendingLocalSeekSec = targetSec;
              }
            }
          }
          if (this.localAudioEl.paused) {
            this.playLocalElement(this.localAudioEl);
          }
        } else if (!this.localAudioEl.paused) {
          try {
            this.localAudioEl.pause();
          } catch {
            // ignore
          }
        }
      }
      return;
    }

    // Listener path: close old peer if track changed, then request live P2P stream from host
    if (prevId !== nextId) {
      this.closeListenerPeer();
      this.listenerTrackIdRequested = null;
    }

    if (isPlaying) {
      if (this.listenerTrackIdRequested !== track.id) {
        this.listenerTrackIdRequested = track.id;
        this.sendSignal?.({
          targetPlayerId: track.hostPlayerId,
          trackId: track.id,
          kind: 'request',
        });
      }
      if (this.remoteAudioEl && this.remoteAudioEl.paused && this.remoteAudioEl.srcObject) {
        this.playRemoteElement(this.remoteAudioEl);
      }
    } else if (this.remoteAudioEl && !this.remoteAudioEl.paused) {
      try {
        this.remoteAudioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Called on user pointer/keyboard gesture to unlock blocked audio playback.
   */
  tryResumeOnUnlock(): void {
    const track = this.activeCustomTrack;
    if (!track) return;
    const isHost = Boolean(this.localPlayerId && track.hostPlayerId === this.localPlayerId);
    if (isHost && this.localAudioEl && this.localAudioEl.paused) {
      this.playLocalElement(this.localAudioEl);
    } else if (!isHost && this.remoteAudioEl && this.remoteAudioEl.srcObject && this.remoteAudioEl.paused) {
      this.playRemoteElement(this.remoteAudioEl);
    }
  }

  handleRtcSignal(payload: DjRtcSignalPayload & { fromPlayerId: string }): void {
    const track = this.activeCustomTrack;
    if (!track || payload.trackId !== track.id) return;
    if (typeof RTCPeerConnection === 'undefined') return;

    const isHost = Boolean(this.localPlayerId && track.hostPlayerId === this.localPlayerId);

    if (isHost) {
      if (payload.kind === 'request') {
        void this.handleHostRequest(payload.fromPlayerId, track.id);
      } else if (payload.kind === 'answer' && payload.sdp) {
        const pc = this.hostPeers.get(payload.fromPlayerId);
        if (pc) {
          void pc
            .setRemoteDescription({ type: 'answer', sdp: payload.sdp })
            .catch(() => {
              // ignore transient negotiation errors
            });
        }
      } else if (payload.kind === 'ice' && payload.candidate) {
        const pc = this.hostPeers.get(payload.fromPlayerId);
        if (pc) {
          void pc.addIceCandidate(payload.candidate).catch(() => {
            // ignore stale candidate
          });
        }
      }
      return;
    }

    // Listener side
    if (payload.fromPlayerId !== track.hostPlayerId) return;
    if (payload.kind === 'offer' && payload.sdp) {
      void this.handleListenerOffer(payload.fromPlayerId, track.id, payload.sdp);
    } else if (payload.kind === 'ice' && payload.candidate && this.listenerPeer) {
      void this.listenerPeer.addIceCandidate(payload.candidate).catch(() => {
        // ignore stale candidate
      });
    }
  }

  getProgress(elapsedMsFallback: number): { elapsedMs: number; durationMs: number; ratio: number } {
    const track = this.activeCustomTrack;
    const isHost = Boolean(track && this.localPlayerId && track.hostPlayerId === this.localPlayerId);
    if (isHost && this.localAudioEl && Number.isFinite(this.localAudioEl.duration) && this.localAudioEl.duration > 0) {
      const durationMs = this.localAudioEl.duration * 1000;
      const elapsedMs = (this.localAudioEl.currentTime || 0) * 1000;
      return { elapsedMs, durationMs, ratio: Math.max(0, Math.min(1, elapsedMs / durationMs)) };
    }
    const durationMs = Math.max(1000, track?.durationMs ?? 0);
    const elapsedMs = track && track.durationMs > 0 ? elapsedMsFallback % durationMs : elapsedMsFallback;
    return {
      elapsedMs,
      durationMs,
      ratio: track && track.durationMs > 0 ? Math.max(0, Math.min(1, elapsedMs / durationMs)) : 0,
    };
  }

  isLocalHost(): boolean {
    return Boolean(
      this.activeCustomTrack &&
        this.localPlayerId &&
        this.activeCustomTrack.hostPlayerId === this.localPlayerId,
    );
  }

  hasLocalFileLoaded(): boolean {
    return this.localAudioEl !== null;
  }

  clearAll(): void {
    this.activeCustomTrack = null;
    this.listenerTrackIdRequested = null;
    this.closeAllHostPeers();
    this.closeListenerPeer();
    this.releaseLocalSource();
  }

  private ensureCapturedStream(): MediaStream | null {
    if (this.captureStream && this.captureStream.getAudioTracks().length > 0) {
      return this.captureStream;
    }
    const el = this.localAudioEl;
    if (!el) return null;

    const capturable = el as HTMLAudioElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    try {
      if (typeof capturable.captureStream === 'function') {
        this.captureStream = capturable.captureStream();
        return this.captureStream;
      }
      if (typeof capturable.mozCaptureStream === 'function') {
        this.captureStream = capturable.mozCaptureStream();
        return this.captureStream;
      }
    } catch {
      // Fallback below
    }

    // Fallback via Web Audio MediaStreamDestination (works in Safari & stricter sandboxes)
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.captureCtx) {
        this.captureCtx = new AudioCtx();
      }
      if (!this.captureSource) {
        this.captureSource = this.captureCtx.createMediaElementSource(el);
        const dest = this.captureCtx.createMediaStreamDestination();
        this.captureSource.connect(this.captureCtx.destination);
        this.captureSource.connect(dest);
        this.captureStream = dest.stream;
      }
      if (this.captureCtx.state === 'suspended') {
        void this.captureCtx.resume().catch(() => {});
      }
      return this.captureStream;
    } catch {
      return null;
    }
  }

  private async handleHostRequest(listenerPlayerId: string, trackId: string): Promise<void> {
    const stream = this.ensureCapturedStream();
    if (!stream) {
      this.onError?.('Your browser blocked live audio capture for sharing.');
      return;
    }
    const prev = this.hostPeers.get(listenerPlayerId);
    if (prev) {
      try {
        prev.close();
      } catch {
        // ignore
      }
      this.hostPeers.delete(listenerPlayerId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.hostPeers.set(listenerPlayerId, pc);

    for (const audioTrack of stream.getAudioTracks()) {
      pc.addTrack(audioTrack, stream);
    }

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      this.sendSignal?.({
        targetPlayerId: listenerPlayerId,
        trackId,
        kind: 'ice',
        candidate: {
          candidate: evt.candidate.candidate,
          sdpMid: evt.candidate.sdpMid,
          sdpMLineIndex: evt.candidate.sdpMLineIndex,
        },
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        try {
          pc.close();
        } catch {
          // ignore
        }
        if (this.hostPeers.get(listenerPlayerId) === pc) {
          this.hostPeers.delete(listenerPlayerId);
        }
      }
    };

    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: false });
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.sendSignal?.({
          targetPlayerId: listenerPlayerId,
          trackId,
          kind: 'offer',
          sdp: offer.sdp,
        });
      }
    } catch {
      try {
        pc.close();
      } catch {
        // ignore
      }
      this.hostPeers.delete(listenerPlayerId);
    }
  }

  private async handleListenerOffer(
    hostPlayerId: string,
    trackId: string,
    sdp: string,
  ): Promise<void> {
    this.closeListenerPeer();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.listenerPeer = pc;

    pc.ontrack = (evt) => {
      const stream = evt.streams[0] ?? new MediaStream([evt.track]);
      if (!this.remoteAudioEl) {
        this.remoteAudioEl = new Audio();
        this.remoteAudioEl.autoplay = true;
      }
      this.remoteAudioEl.srcObject = stream;
      this.remoteAudioEl.volume = this.effectiveMusicVolume * 0.9;
      this.remoteAudioEl.muted = this.muted;
      this.playRemoteElement(this.remoteAudioEl);
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      this.sendSignal?.({
        targetPlayerId: hostPlayerId,
        trackId,
        kind: 'ice',
        candidate: {
          candidate: evt.candidate.candidate,
          sdpMid: evt.candidate.sdpMid,
          sdpMLineIndex: evt.candidate.sdpMLineIndex,
        },
      });
    };

    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (answer.sdp) {
        this.sendSignal?.({
          targetPlayerId: hostPlayerId,
          trackId,
          kind: 'answer',
          sdp: answer.sdp,
        });
      }
    } catch {
      this.closeListenerPeer();
    }
  }

  private playLocalElement(el: HTMLAudioElement): void {
    if (this.pendingLocalSeekSec !== null && Number.isFinite(el.duration) && el.duration > 0) {
      try {
        el.currentTime = this.pendingLocalSeekSec;
      } catch {
        // ignore
      }
      this.pendingLocalSeekSec = null;
    }
    el.play()
      .then(() => {
        this.onError?.(null);
        this.onAutoplayBlocked?.(false);
      })
      .catch((err: unknown) => {
        const errName =
          typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : '';
        if (errName === 'NotAllowedError') {
          this.onAutoplayBlocked?.(true);
        }
      });
  }

  private playRemoteElement(el: HTMLAudioElement): void {
    el.play()
      .then(() => {
        this.onError?.(null);
        this.onAutoplayBlocked?.(false);
      })
      .catch((err: unknown) => {
        const errName =
          typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : '';
        if (errName === 'NotAllowedError') {
          this.onAutoplayBlocked?.(true);
        }
      });
  }

  private closeAllHostPeers(): void {
    for (const pc of this.hostPeers.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    this.hostPeers.clear();
  }

  private closeListenerPeer(): void {
    if (this.listenerPeer) {
      try {
        this.listenerPeer.close();
      } catch {
        // ignore
      }
      this.listenerPeer = null;
    }
    if (this.remoteAudioEl) {
      try {
        this.remoteAudioEl.pause();
        this.remoteAudioEl.srcObject = null;
      } catch {
        // ignore
      }
    }
  }

  private releaseLocalSource(): void {
    this.captureStream = null;
    if (this.captureSource) {
      try {
        this.captureSource.disconnect();
      } catch {
        // ignore
      }
      this.captureSource = null;
    }
    if (this.localAudioEl) {
      try {
        this.localAudioEl.pause();
        this.localAudioEl.removeAttribute('src');
        this.localAudioEl.load();
      } catch {
        // ignore
      }
      this.localAudioEl = null;
    }
    if (this.localObjectUrl) {
      try {
        URL.revokeObjectURL(this.localObjectUrl);
      } catch {
        // ignore
      }
      this.localObjectUrl = null;
    }
  }
}
