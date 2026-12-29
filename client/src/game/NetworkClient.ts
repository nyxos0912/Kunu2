import {
  type AmbianceAction,
  type AmbianceState,
  type BalloonPoppedEvent,
  type CakeBallHitEvent,
  type CakeBallSnapshot,
  type CakeCutEvent,
  type CakeFedEvent,
  type CakeFloorSplat,
  type CakeSlicePickedEvent,
  type CakeSmearedEvent,
  type CakeStateSnapshot,
  type CakeUnlockedEvent,
  type CandleTargetId,
  type ClientToServerEvents,
  type DjAction,
  type DjState,
  type EmoteBroadcastEvent,
  type FacingDirection,
  type GameEvent,
  type GiftOpenedEvent,
  type GiftSummary,
  type InfestedCakeFxEvent,
  type InfestedCakeLobbySnapshot,
  type InfestedCakeMatchSnapshot,
  type LightingMode,
  type LobbyStatus,
  type MemeAudioEvent,
  type PartyEmote,
  type PartyFinaleEvent,
  type PlayerInput,
  type PlayerRole,
  type RoomActionResult,
  type RoomErrorData,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SessionJoinedData,
  type SurvivorAbility,
  type TeasingEmote,
  type TvAction,
  type TvState,
  type Vec2,
} from '@shared/index.ts';
import { io, type Socket } from 'socket.io-client';

export type NetworkConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export interface ActiveSession {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  role: PlayerRole;
}

export interface NetworkClientListeners {
  onConnectionChange?: (state: NetworkConnectionState) => void;
  onSnapshot?: (snapshot: RoomSnapshot) => void;
  onLobbyStatus?: (status: LobbyStatus) => void;
  onGameEvent?: (event: GameEvent) => void;
  onRoomError?: (error: RoomErrorData) => void;
  onSessionRestored?: (data: SessionJoinedData) => void;
  onSessionExpired?: (error: RoomErrorData) => void;
  onRttUpdate?: (rttMs: number, serverOffsetMs: number) => void;
  onDjState?: (state: DjState) => void;
  onTvState?: (state: TvState) => void;
  onAmbianceState?: (state: AmbianceState) => void;
  onBalloonPopped?: (event: BalloonPoppedEvent) => void;
  onCakeState?: (state: CakeStateSnapshot) => void;
  onCakeUnlocked?: (event: CakeUnlockedEvent) => void;
  onCakeCut?: (event: CakeCutEvent) => void;
  onCakeSlicePicked?: (event: CakeSlicePickedEvent) => void;
  onCakeFed?: (event: CakeFedEvent) => void;
  onCakeSmeared?: (event: CakeSmearedEvent) => void;
  onCakeBallHit?: (event: CakeBallHitEvent) => void;
  onCakeSplat?: (splat: CakeFloorSplat) => void;
  onSeatUpdated?: (event: {
    roomCode: string;
    playerId: string;
    seatId: string | null;
    position: Vec2;
    facing: FacingDirection;
  }) => void;
  onGiftReceived?: (gift: GiftSummary) => void;
  onGiftOpened?: (event: GiftOpenedEvent) => void;
  onEmote?: (event: EmoteBroadcastEvent) => void;
  onEmoteCancelled?: (event: { roomCode: string; playerId: string; timestamp: number }) => void;
  onFinale?: (event: PartyFinaleEvent) => void;
  onMiniGameLobby?: (lobby: InfestedCakeLobbySnapshot | null) => void;
  onMiniGameSnapshot?: (snapshot: InfestedCakeMatchSnapshot | null) => void;
  onMiniGameMemeAudio?: (event: MemeAudioEvent) => void;
  onMiniGameFx?: (event: InfestedCakeFxEvent) => void;
}

let actionSeq = 1;
function makeEventId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(actionSeq++).toString(36)}`;
}

function resolveServerUrl(): string | undefined {
  // Frontend and Socket.IO backend are served from the same origin (Render.com ready).
  return undefined;
}

/**
 * Typed Socket.IO 4.8.4 client wrapper (same-origin, zero environment variables needed).
 */
export class NetworkClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private listeners: NetworkClientListeners = {};
  private activeSession: ActiveSession | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectionState: NetworkConnectionState = 'disconnected';
  private manualDisconnect = false;

  setListeners(listeners: NetworkClientListeners): void {
    this.listeners = listeners;
  }

  connect(): void {
    if (this.socket) {
      if (!this.socket.connected) {
        this.manualDisconnect = false;
        this.setConnectionState('connecting');
        this.socket.connect();
      }
      return;
    }

    this.manualDisconnect = false;
    this.setConnectionState('connecting');

    const serverUrl = resolveServerUrl();
    const socketOptions = {
      transports: ['polling', 'websocket'] as string[],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 3000,
      timeout: 10000,
    };

    this.socket = serverUrl ? io(serverUrl, socketOptions) : io(socketOptions);

    this.socket.on('connect', () => {
      this.setConnectionState('connected');
      this.startPingLoop();

      if (this.activeSession) {
        const session = this.activeSession;
        this.socket?.emit(
          'room:reconnect',
          { roomCode: session.roomCode, sessionToken: session.sessionToken },
          (result) => {
            if (result.ok) {
              this.activeSession = {
                roomCode: result.data.roomCode,
                playerId: result.data.playerId,
                sessionToken: result.data.sessionToken,
                role: result.data.role,
              };
              this.listeners.onSessionRestored?.(result.data);
            } else {
              this.activeSession = null;
              this.listeners.onSessionExpired?.(result.error);
            }
          },
        );
      }
    });

    this.socket.on('disconnect', () => {
      this.stopPingLoop();
      if (this.manualDisconnect) {
        this.setConnectionState('disconnected');
      } else {
        this.setConnectionState(this.activeSession ? 'reconnecting' : 'disconnected');
      }
    });

    this.socket.on('connect_error', () => {
      this.setConnectionState(this.activeSession ? 'reconnecting' : 'disconnected');
    });

    this.socket.io.on('reconnect_attempt', () => {
      this.setConnectionState('reconnecting');
    });

    this.socket.on('room:snapshot', (snapshot) => this.listeners.onSnapshot?.(snapshot));
    this.socket.on('lobby:status', (status) => this.listeners.onLobbyStatus?.(status));
    this.socket.on('game:event', (event) => this.listeners.onGameEvent?.(event));
    this.socket.on('room:error', (error) => this.listeners.onRoomError?.(error));
    this.socket.on('dj:state', (state) => this.listeners.onDjState?.(state));
    this.socket.on('tv:state', (state) => this.listeners.onTvState?.(state));
    this.socket.on('ambiance:state', (state) => this.listeners.onAmbianceState?.(state));
    this.socket.on('balloon:popped', (event) => this.listeners.onBalloonPopped?.(event));
    this.socket.on('cake:state', (state) => this.listeners.onCakeState?.(state));
    this.socket.on('cake:unlocked', (event) => this.listeners.onCakeUnlocked?.(event));
    this.socket.on('cake:cut_result', (event) => this.listeners.onCakeCut?.(event));
    this.socket.on('cake:slice_picked', (event) => this.listeners.onCakeSlicePicked?.(event));
    this.socket.on('cake:fed', (event) => this.listeners.onCakeFed?.(event));
    this.socket.on('cake:smeared', (event) => this.listeners.onCakeSmeared?.(event));
    this.socket.on('cake:ball_hit', (event) => this.listeners.onCakeBallHit?.(event));
    this.socket.on('cake:splat', (splat) => this.listeners.onCakeSplat?.(splat));
    this.socket.on('seat:updated', (event) => this.listeners.onSeatUpdated?.(event));
    this.socket.on('gift:received', (gift) => this.listeners.onGiftReceived?.(gift));
    this.socket.on('gift:opened', (event) => this.listeners.onGiftOpened?.(event));
    this.socket.on('emote:broadcast', (event) => this.listeners.onEmote?.(event));
    this.socket.on('emote:cancelled', (event) => this.listeners.onEmoteCancelled?.(event));
    this.socket.on('party:finale', (event) => this.listeners.onFinale?.(event));
    this.socket.on('minigame:lobby', (lobby) => this.listeners.onMiniGameLobby?.(lobby));
    this.socket.on('minigame:snapshot', (snapshot) => this.listeners.onMiniGameSnapshot?.(snapshot));
    this.socket.on('minigame:meme_audio', (event) => this.listeners.onMiniGameMemeAudio?.(event));
    this.socket.on('minigame:fx', (event) => this.listeners.onMiniGameFx?.(event));

    this.socket.on('server:pong', (payload) => {
      const now = Date.now();
      const rtt = Math.max(0, Math.round(now - payload.clientSentAt));
      const estimatedServerNow = payload.serverTime + rtt * 0.5;
      const offsetMs = Math.round(estimatedServerNow - now);
      this.listeners.onRttUpdate?.(rtt, offsetMs);
    });
  }

  private setConnectionState(next: NetworkConnectionState): void {
    if (this.connectionState === next) return;
    this.connectionState = next;
    this.listeners.onConnectionChange?.(next);
  }

  getConnectionState(): NetworkConnectionState {
    return this.connectionState;
  }

  getActiveSession(): ActiveSession | null {
    return this.activeSession ? { ...this.activeSession } : null;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.socket?.emit('client:ping', { clientSentAt: Date.now() });
    this.pingTimer = setInterval(() => {
      this.socket?.emit('client:ping', { clientSentAt: Date.now() });
    }, 5000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private ensureSocketReady(): Promise<Socket<ServerToClientEvents, ClientToServerEvents>> {
    this.connect();
    const socket = this.socket!;
    if (socket.connected) {
      return Promise.resolve(socket);
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Could not connect to the game server.'));
      }, 8000);

      const onConnect = () => {
        cleanup();
        resolve(socket);
      };

      const onError = () => {
        cleanup();
        reject(new Error('Could not connect to the game server.'));
      };

      const cleanup = () => {
        clearTimeout(timeout);
        socket.off('connect', onConnect);
        socket.off('connect_error', onError);
      };

      socket.once('connect', onConnect);
      socket.once('connect_error', onError);
    });
  }

  async enterMainRoom(playerName: string, role: PlayerRole): Promise<RoomActionResult<SessionJoinedData>> {
    try {
      const socket = await this.ensureSocketReady();
      return await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
        socket.emit('room:enter', { playerName, role }, (result) => {
          if (result.ok) {
            this.activeSession = {
              roomCode: result.data.roomCode,
              playerId: result.data.playerId,
              sessionToken: result.data.sessionToken,
              role: result.data.role,
            };
          }
          resolve(result);
        });
      });
    } catch {
      return {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Unable to reach the game server. Please try again.',
        },
      };
    }
  }

  async leaveRoom(): Promise<void> {
    this.activeSession = null;
    if (!this.socket || !this.socket.connected) return;
    await new Promise<void>((resolve) => {
      this.socket?.emit('room:leave', () => resolve());
    });
  }

  sendInput(input: PlayerInput): void {
    if (!this.socket || !this.socket.connected || !this.activeSession) return;
    this.socket.emit('player:input', input);
  }

  controlDj(
    action: DjAction,
    trackId?: string,
    lightingMode?: LightingMode,
  ): Promise<RoomActionResult<DjState>> {
    return this.emitAction((socket, cb) =>
      socket.emit('dj:control', { action, trackId, lightingMode, eventId: makeEventId('dj') }, cb),
    );
  }

  controlTv(action: TvAction, imageId?: string): Promise<RoomActionResult<TvState>> {
    return this.emitAction((socket, cb) =>
      socket.emit('tv:control', { action, imageId, eventId: makeEventId('tv') }, cb),
    );
  }

  controlAmbiance(
    action: AmbianceAction,
    options?: {
      windowIndex?: number;
      closed?: boolean;
      candleTarget?: CandleTargetId;
      lit?: boolean;
    },
  ): Promise<RoomActionResult<AmbianceState>> {
    return this.emitAction((socket, cb) =>
      socket.emit(
        'ambiance:control',
        {
          action,
          windowIndex: options?.windowIndex,
          closed: options?.closed,
          candleTarget: options?.candleTarget,
          lit: options?.lit,
          eventId: makeEventId('amb'),
        },
        cb,
      ),
    );
  }

  popBalloon(balloonId: string): Promise<RoomActionResult<BalloonPoppedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('balloon:pop', { balloonId, eventId: makeEventId('bal') }, cb),
    );
  }

  unlockCake(): Promise<RoomActionResult<CakeUnlockedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:unlock', { eventId: makeEventId('unl') }, cb),
    );
  }

  cutCake(): Promise<RoomActionResult<CakeCutEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:cut', { eventId: makeEventId('cut') }, cb),
    );
  }

  pickupSlice(sliceId?: string): Promise<RoomActionResult<CakeSlicePickedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:pickup_slice', { sliceId, eventId: makeEventId('slc') }, cb),
    );
  }

  feedSlice(targetPlayerId?: string): Promise<RoomActionResult<CakeFedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:feed', { targetPlayerId, eventId: makeEventId('fed') }, cb),
    );
  }

  smearSlice(): Promise<RoomActionResult<CakeSmearedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:smear', { eventId: makeEventId('smr') }, cb),
    );
  }

  throwCakeBall(aimX?: number, aimY?: number): Promise<RoomActionResult<CakeBallSnapshot>> {
    return this.emitAction((socket, cb) =>
      socket.emit('cake:throw', { aimX, aimY, eventId: makeEventId('thr') }, cb),
    );
  }

  sendGift(message: string): Promise<RoomActionResult<GiftSummary>> {
    return this.emitAction((socket, cb) =>
      socket.emit('gift:send', { message, eventId: makeEventId('gft') }, cb),
    );
  }

  openGift(giftId: string): Promise<RoomActionResult<GiftOpenedEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('gift:open', { giftId, eventId: makeEventId('opn') }, cb),
    );
  }

  sendEmote(emote: PartyEmote, groupId?: string): Promise<RoomActionResult<EmoteBroadcastEvent>> {
    return this.emitAction((socket, cb) =>
      socket.emit('emote:send', { emote, groupId, eventId: makeEventId('emt') }, cb),
    );
  }

  cancelEmote(): Promise<RoomActionResult<{ cancelled: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('emote:cancel', cb));
  }

  toggleSeat(
    seatId?: string,
  ): Promise<RoomActionResult<{ seatId: string | null; position: Vec2; facing: FacingDirection }>> {
    return this.emitAction((socket, cb) => socket.emit('seat:toggle', { seatId }, cb));
  }

  openMiniGameLobby(): Promise<RoomActionResult<InfestedCakeLobbySnapshot>> {
    return this.emitAction((socket, cb) =>
      socket.emit('minigame:open_lobby', { miniGameId: 'infested_cake' }, cb),
    );
  }

  joinMiniGameLobby(): Promise<RoomActionResult<InfestedCakeLobbySnapshot>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:join_lobby', cb));
  }

  leaveMiniGameLobby(): Promise<RoomActionResult<InfestedCakeLobbySnapshot | null>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:leave_lobby', cb));
  }

  selectMiniGameAbility(ability: SurvivorAbility): Promise<RoomActionResult<InfestedCakeLobbySnapshot>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:select_ability', { ability }, cb));
  }

  startMiniGame(): Promise<RoomActionResult<InfestedCakeMatchSnapshot>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:start', cb));
  }

  cancelMiniGameLobby(): Promise<RoomActionResult<{ cancelled: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:cancel_lobby', cb));
  }

  miniGameThrow(aimX?: number, aimY?: number): Promise<RoomActionResult<{ thrown: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:throw', { aimX, aimY }, cb));
  }

  miniGameInteract(): Promise<RoomActionResult<{ action: string }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:interact', cb));
  }

  miniGameRevive(active: boolean, targetId?: string): Promise<RoomActionResult<{ reviving: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:revive', { active, targetId }, cb));
  }

  miniGameAbility(): Promise<RoomActionResult<{ used: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:ability', cb));
  }

  miniGameEmote(emote: TeasingEmote): Promise<RoomActionResult<{ emote: TeasingEmote }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:emote', { emote }, cb));
  }

  miniGamePlayAgain(): Promise<RoomActionResult<InfestedCakeLobbySnapshot>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:play_again', cb));
  }

  miniGameReturnToParty(): Promise<RoomActionResult<{ returned: boolean }>> {
    return this.emitAction((socket, cb) => socket.emit('minigame:return_to_party', cb));
  }

  private emitAction<T>(
    emitter: (
      socket: Socket<ServerToClientEvents, ClientToServerEvents>,
      cb: (res: RoomActionResult<T>) => void,
    ) => void,
  ): Promise<RoomActionResult<T>> {
    if (!this.socket || !this.socket.connected || !this.activeSession) {
      return Promise.resolve({
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'Reconnect to perform that action.' },
      });
    }
    return new Promise((resolve) => {
      emitter(this.socket!, resolve);
    });
  }

  dispose(): void {
    this.manualDisconnect = true;
    this.stopPingLoop();
    this.activeSession = null;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.setConnectionState('disconnected');
  }
}
