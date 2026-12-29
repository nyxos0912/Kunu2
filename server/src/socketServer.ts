import {
  ACTION_RATE_LIMIT_PER_WINDOW,
  ACTION_RATE_WINDOW_MS,
  APP_CONFIG,
  INPUT_RATE_LIMIT_PER_SECOND,
  INPUT_RATE_WINDOW_MS,
  SIMULATION_TICK_MS,
  SNAPSHOT_BROADCAST_MS,
  ambianceControlPayloadSchema,
  balloonPopPayloadSchema,
  cakeActionPayloadSchema,
  cakeFeedPayloadSchema,
  cakePickupSlicePayloadSchema,
  cakeSmearPayloadSchema,
  cakeThrowPayloadSchema,
  createRoomPayloadSchema,
  djControlPayloadSchema,
  emoteSendPayloadSchema,
  enterRoomPayloadSchema,
  giftOpenPayloadSchema,
  giftSendPayloadSchema,
  joinRoomPayloadSchema,
  miniGameEmoteSchema,
  miniGameOpenLobbySchema,
  miniGameReviveSchema,
  miniGameSelectAbilitySchema,
  miniGameThrowSchema,
  playerInputSchema,
  reconnectRoomPayloadSchema,
  seatTogglePayloadSchema,
  tvControlPayloadSchema,
  type ClientToServerEvents,
  type RoomActionResult,
  type ServerToClientEvents,
  type SessionJoinedData,
} from '@shared/index.ts';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import { RoomManager } from './roomManager.ts';

export type TypedSocketServer = Server<ClientToServerEvents, ServerToClientEvents>;

export interface GameSocketRuntime {
  io: TypedSocketServer;
  roomManager: RoomManager;
  stop: () => Promise<void>;
}

function resolveAllowedOrigins(configuredOrigin?: string): string[] | boolean {
  const raw = configuredOrigin ?? '';
  const trimmed = raw.trim();
  if (!trimmed) {
    return APP_CONFIG.corsOrigin;
  }
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function safeAck<T>(callback: unknown, result: RoomActionResult<T>): void {
  if (typeof callback === 'function') {
    (callback as (res: RoomActionResult<T>) => void)(result);
  }
}

export function attachGameSocketServer(
  httpServer: HttpServer,
  options?: {
    reconnectGraceMs?: number;
    corsOrigin?: string;
    tickMs?: number;
    snapshotMs?: number;
    forcedKeyBalloonIndex?: number;
  },
): GameSocketRuntime {
  const io: TypedSocketServer = new Server(httpServer, {
    cors: {
      origin: resolveAllowedOrigins(options?.corsOrigin),
      methods: ['GET', 'POST'],
      credentials: false,
    },
    maxHttpBufferSize: 16 * 1024,
    pingTimeout: 10_000,
    pingInterval: 5_000,
  });

  const inputLimiter = new SlidingWindowRateLimiter(
    INPUT_RATE_LIMIT_PER_SECOND,
    INPUT_RATE_WINDOW_MS,
  );
  const actionLimiter = new SlidingWindowRateLimiter(
    ACTION_RATE_LIMIT_PER_WINDOW,
    ACTION_RATE_WINDOW_MS,
  );

  const roomManager = new RoomManager({
    reconnectGraceMs: options?.reconnectGraceMs,
    forcedKeyBalloonIndex: options?.forcedKeyBalloonIndex,
    onEvent: (roomCode, event) => {
      io.to(roomCode).emit('game:event', event);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    },
    onSnapshotImmediate: (roomCode, snapshot) => {
      io.to(roomCode).emit('room:snapshot', snapshot);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    },
    onLobbyChange: (status) => {
      io.emit('lobby:status', status);
    },
    onDjState: (roomCode, state) => {
      io.to(roomCode).emit('dj:state', state);
    },
    onTvState: (roomCode, state) => {
      io.to(roomCode).emit('tv:state', state);
    },
    onAmbianceState: (roomCode, state) => {
      io.to(roomCode).emit('ambiance:state', state);
    },
    onBalloonPopped: (roomCode, event) => {
      io.to(roomCode).emit('balloon:popped', event);
    },
    onCakeUnlocked: (roomCode, event) => {
      io.to(roomCode).emit('cake:unlocked', event);
      io.to(roomCode).emit('cake:state', event.cake);
    },
    onCakeCut: (roomCode, event) => {
      io.to(roomCode).emit('cake:cut_result', event);
      io.to(roomCode).emit('cake:state', event.cake);
    },
    onCakeSlicePicked: (roomCode, event) => {
      io.to(roomCode).emit('cake:slice_picked', event);
      io.to(roomCode).emit('cake:state', event.cake);
    },
    onCakeFed: (roomCode, event) => {
      io.to(roomCode).emit('cake:fed', event);
      io.to(roomCode).emit('cake:state', event.cake);
    },
    onCakeSmeared: (roomCode, event) => {
      io.to(roomCode).emit('cake:smeared', event);
      io.to(roomCode).emit('cake:state', event.cake);
    },
    onCakeBallHit: (roomCode, event) => {
      io.to(roomCode).emit('cake:ball_hit', event);
    },
    onCakeSplat: (roomCode, splat) => {
      io.to(roomCode).emit('cake:splat', splat);
    },
    onSeatUpdated: (roomCode, event) => {
      io.to(roomCode).emit('seat:updated', event);
    },
    onGiftReceived: (roomCode, gift) => {
      // Strictly never contains unopened message text.
      io.to(roomCode).emit('gift:received', gift);
    },
    onGiftOpened: (roomCode, event) => {
      io.to(roomCode).emit('gift:opened', event);
    },
    onEmote: (roomCode, event) => {
      io.to(roomCode).emit('emote:broadcast', event);
    },
    onEmoteCancelled: (roomCode, event) => {
      io.to(roomCode).emit('emote:cancelled', event);
    },
    onFinale: (roomCode, event) => {
      io.to(roomCode).emit('party:finale', event);
    },
    onMiniGameLobby: (roomCode, lobby) => {
      io.to(roomCode).emit('minigame:lobby', lobby);
    },
    onMiniGameSnapshot: (_roomCode, snapshot, participantIds) => {
      const socketIds = roomManager.getSocketIdsForPlayers(participantIds);
      for (const sid of socketIds) {
        io.to(sid).emit('minigame:snapshot', snapshot);
      }
    },
    onMiniGameMemeAudio: (_roomCode, event, participantIds) => {
      const socketIds = roomManager.getSocketIdsForPlayers(participantIds);
      for (const sid of socketIds) {
        io.to(sid).emit('minigame:meme_audio', event);
      }
    },
    onMiniGameFx: (_roomCode, event, participantIds) => {
      const socketIds = roomManager.getSocketIdsForPlayers(participantIds);
      for (const sid of socketIds) {
        io.to(sid).emit('minigame:fx', event);
      }
    },
  });

  const tickMs = options?.tickMs ?? SIMULATION_TICK_MS;
  const snapshotMs = options?.snapshotMs ?? SNAPSHOT_BROADCAST_MS;

  let lastTickTime = Date.now();
  const simulationInterval = setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTickTime) / 1000;
    lastTickTime = now;
    roomManager.tick(dt);
  }, tickMs);
  simulationInterval.unref?.();

  const snapshotInterval = setInterval(() => {
    const snapshots = roomManager.collectDirtySnapshots();
    for (let i = 0; i < snapshots.length; i++) {
      const snapshot = snapshots[i];
      io.to(snapshot.code).emit('room:snapshot', snapshot);
    }
  }, snapshotMs);
  snapshotInterval.unref?.();

  io.on('connection', (socket) => {
    const rateKey = socket.id;

    const checkActionRate = <T,>(callback: unknown): boolean => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck<T>(callback, {
          ok: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
        });
        return false;
      }
      return true;
    };

    socket.emit('lobby:status', roomManager.getLobbyStatus());

    socket.on('room:enter', (rawPayload, callback) => {
      if (!checkActionRate<SessionJoinedData>(callback)) return;
      const parsed = enterRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === 'playerName' ? 'INVALID_NAME' : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? 'Invalid player details.' },
        });
        return;
      }

      const result = roomManager.enterMainRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
        socket.emit('minigame:lobby', roomManager.getMiniGameLobby(result.data.roomCode));
      }
      safeAck(callback, result);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    });

    socket.on('room:create', (rawPayload, callback) => {
      if (!checkActionRate<SessionJoinedData>(callback)) return;
      const parsed = createRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === 'playerName' ? 'INVALID_NAME' : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? 'Invalid room creation details.' },
        });
        return;
      }

      const result = roomManager.createRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });

    socket.on('room:join', (rawPayload, callback) => {
      if (!checkActionRate<SessionJoinedData>(callback)) return;
      const parsed = joinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const field = firstIssue?.path[0];
        const code =
          field === 'playerName'
            ? 'INVALID_NAME'
            : field === 'roomCode'
              ? 'INVALID_ROOM_CODE'
              : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? 'Invalid join details.' },
        });
        return;
      }

      const result = roomManager.joinRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.playerName,
        parsed.data.role,
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });

    socket.on('room:reconnect', (rawPayload, callback) => {
      if (!checkActionRate<SessionJoinedData>(callback)) return;
      const parsed = reconnectRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code: 'SESSION_EXPIRED', message: 'Invalid reconnect session data.' },
        });
        return;
      }

      const result = roomManager.reconnectPlayer(
        socket.id,
        parsed.data.roomCode,
        parsed.data.sessionToken,
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
        socket.emit('minigame:lobby', roomManager.getMiniGameLobby(result.data.roomCode));
        const mgSnap = roomManager.getMiniGameSnapshot(result.data.roomCode);
        if (mgSnap && mgSnap.players.some((p) => p.playerId === result.data.playerId)) {
          socket.emit('minigame:snapshot', mgSnap);
        }
      }
      safeAck(callback, result);
    });

    socket.on('room:leave', (callback) => {
      const binding = roomManager.leaveRoom(socket.id);
      if (binding) {
        socket.leave(binding.roomCode);
      }
      if (typeof callback === 'function') {
        callback({ ok: true });
      }
    });

    socket.on('player:input', (rawPayload) => {
      if (!inputLimiter.allow(rateKey)) return;
      const parsed = playerInputSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      roomManager.enqueueInput(socket.id, parsed.data);
    });

    // === v0.2 / v0.3 / v1.0 DEDICATED HANDLERS ===

    socket.on('dj:control', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = djControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid DJ control command.' },
        });
        return;
      }
      safeAck(
        callback,
        roomManager.controlDj(
          socket.id,
          parsed.data.action,
          parsed.data.eventId,
          parsed.data.trackId,
          parsed.data.lightingMode,
        ),
      );
    });

    socket.on('tv:control', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = tvControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid TV control command.' },
        });
        return;
      }
      safeAck(
        callback,
        roomManager.controlTv(socket.id, parsed.data.action, parsed.data.eventId, parsed.data.imageId),
      );
    });

    socket.on('ambiance:control', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = ambianceControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid room control command.' },
        });
        return;
      }
      safeAck(
        callback,
        roomManager.controlAmbiance(socket.id, parsed.data.action, {
          windowIndex: parsed.data.windowIndex,
          closed: parsed.data.closed,
          candleTarget: parsed.data.candleTarget,
          lit: parsed.data.lit,
          eventId: parsed.data.eventId,
        }),
      );
    });

    socket.on('balloon:pop', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = balloonPopPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid balloon request.' },
        });
        return;
      }
      safeAck(callback, roomManager.popBalloon(socket.id, parsed.data.balloonId, parsed.data.eventId));
    });

    socket.on('cake:unlock', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeActionPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid cake unlock request.' },
        });
        return;
      }
      safeAck(callback, roomManager.unlockCake(socket.id, parsed.data.eventId));
    });

    socket.on('cake:cut', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeActionPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid cake cut request.' },
        });
        return;
      }
      safeAck(callback, roomManager.cutCake(socket.id, parsed.data.eventId));
    });

    socket.on('cake:pickup_slice', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakePickupSlicePayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid slice pickup request.' },
        });
        return;
      }
      safeAck(callback, roomManager.pickupCakeSlice(socket.id, parsed.data.sliceId, parsed.data.eventId));
    });

    socket.on('cake:feed', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeFeedPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid feed request.' },
        });
        return;
      }
      safeAck(callback, roomManager.feedCakeSlice(socket.id, parsed.data.targetPlayerId, parsed.data.eventId));
    });

    socket.on('cake:smear', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeSmearPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid smear request.' },
        });
        return;
      }
      safeAck(callback, roomManager.smearCakeSlice(socket.id, parsed.data.eventId));
    });

    socket.on('cake:throw', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeThrowPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid throw request.' },
        });
        return;
      }
      safeAck(
        callback,
        roomManager.throwCakeBall(socket.id, parsed.data.aimX, parsed.data.aimY, parsed.data.eventId),
      );
    });

    socket.on('gift:send', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = giftSendPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: {
            code: 'INVALID_PAYLOAD',
            message: parsed.error.issues[0]?.message ?? 'Invalid gift message.',
          },
        });
        return;
      }
      safeAck(callback, roomManager.sendGift(socket.id, parsed.data.message, parsed.data.eventId));
    });

    socket.on('gift:open', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = giftOpenPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid gift open request.' },
        });
        return;
      }
      safeAck(callback, roomManager.openGift(socket.id, parsed.data.giftId, parsed.data.eventId));
    });

    socket.on('emote:send', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = emoteSendPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid emote.' },
        });
        return;
      }
      safeAck(
        callback,
        roomManager.sendEmote(socket.id, parsed.data.emote, parsed.data.eventId, parsed.data.groupId),
      );
    });

    socket.on('emote:cancel', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.cancelEmote(socket.id));
    });

    socket.on('seat:toggle', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = seatTogglePayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid seat request.' },
        });
        return;
      }
      safeAck(callback, roomManager.toggleSeat(socket.id, parsed.data.seatId));
    });

    // === MINI-GAME: INFESTED CAKE ===

    socket.on('minigame:open_lobby', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = miniGameOpenLobbySchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid mini-game selection.' },
        });
        return;
      }
      safeAck(callback, roomManager.openMiniGameLobby(socket.id));
    });

    socket.on('minigame:join_lobby', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.joinMiniGameLobby(socket.id));
    });

    socket.on('minigame:leave_lobby', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.leaveMiniGameLobby(socket.id));
    });

    socket.on('minigame:select_ability', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = miniGameSelectAbilitySchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid ability selection.' },
        });
        return;
      }
      safeAck(callback, roomManager.selectMiniGameAbility(socket.id, parsed.data.ability));
    });

    socket.on('minigame:start', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.startMiniGame(socket.id));
    });

    socket.on('minigame:cancel_lobby', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.cancelMiniGameLobby(socket.id));
    });

    socket.on('minigame:throw', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = miniGameThrowSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid throw aim.' },
        });
        return;
      }
      safeAck(callback, roomManager.miniGameThrow(socket.id, parsed.data.aimX, parsed.data.aimY));
    });

    socket.on('minigame:interact', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.miniGameInteract(socket.id));
    });

    socket.on('minigame:revive', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = miniGameReviveSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid revive payload.' },
        });
        return;
      }
      safeAck(callback, roomManager.miniGameRevive(socket.id, parsed.data.active, parsed.data.targetId));
    });

    socket.on('minigame:ability', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.miniGameAbility(socket.id));
    });

    socket.on('minigame:emote', (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = miniGameEmoteSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid teasing emote.' },
        });
        return;
      }
      safeAck(callback, roomManager.miniGameEmote(socket.id, parsed.data.emote));
    });

    socket.on('minigame:play_again', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.miniGamePlayAgain(socket.id));
    });

    socket.on('minigame:return_to_party', (callback) => {
      if (!checkActionRate(callback)) return;
      safeAck(callback, roomManager.miniGameReturnToParty(socket.id));
    });

    socket.on('client:ping', (rawPayload) => {
      const sentAt =
        rawPayload && typeof rawPayload === 'object' && typeof rawPayload.clientSentAt === 'number'
          ? rawPayload.clientSentAt
          : Date.now();
      socket.emit('server:pong', {
        clientSentAt: sentAt,
        serverTime: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      inputLimiter.clear(rateKey);
      actionLimiter.clear(rateKey);
      roomManager.handleDisconnect(socket.id);
    });
  });

  const stop = async (): Promise<void> => {
    clearInterval(simulationInterval);
    clearInterval(snapshotInterval);
    inputLimiter.clearAll();
    actionLimiter.clearAll();
    roomManager.destroy();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  };

  return { io, roomManager, stop };
}
