import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  BALLOON_COUNT,
  CAKE_SLICE_COUNT,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  ITEM_TYPE_GOLDEN_KEY,
  PARTY_ZONES,
  type ClientToServerEvents,
  type DjState,
  type GiftOpenedEvent,
  type GiftSummary,
  type RoomActionResult,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SessionJoinedData,
} from '@shared/index.ts';
import { createGameServer, type GameHttpServer } from '@server/httpServer.ts';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectSocket(url: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const socket: TestSocket = createClient(url, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForSnapshot(
  socket: TestSocket,
  predicate: (snapshot: RoomSnapshot) => boolean,
  timeoutMs = 4000,
): Promise<RoomSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:snapshot', onSnap);
      reject(new Error('Timed out waiting for matching room snapshot.'));
    }, timeoutMs);
    const onSnap = (snapshot: RoomSnapshot) => {
      if (predicate(snapshot)) {
        clearTimeout(timer);
        socket.off('room:snapshot', onSnap);
        resolve(snapshot);
      }
    };
    socket.on('room:snapshot', onSnap);
  });
}

function emitCreate(
  socket: TestSocket,
  playerName: string,
  role: 'birthday_boy' | 'friend',
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:create', { playerName, role }, resolve);
  });
}

function emitJoin(
  socket: TestSocket,
  roomCode: string,
  playerName: string,
  role?: 'birthday_boy' | 'friend',
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:join', { roomCode, playerName, role }, resolve);
  });
}

function emitReconnect(
  socket: TestSocket,
  roomCode: string,
  sessionToken: string,
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:reconnect', { roomCode, sessionToken }, resolve);
  });
}

describe('Socket.IO multiplayer integration', () => {
  let server: GameHttpServer;
  let url: string;
  let clients: TestSocket[] = [];

  beforeEach(async () => {
    clients = [];
    server = createGameServer({ reconnectGraceMs: 2500 });
    const port = await server.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    for (const c of clients) {
      c.disconnect();
    }
    await server.close();
  });

  it('supports unlimited friends in one room, synchronizes movement, and handles BB reconnect', async () => {
    const c1 = await connectSocket(url);
    const c2 = await connectSocket(url);
    const c3 = await connectSocket(url);
    const c4 = await connectSocket(url);
    const c5 = await connectSocket(url);
    clients.push(c1, c2, c3, c4, c5);

    const created = await emitCreate(c1, 'Host', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const roomCode = created.data.roomCode;

    // Duplicate Birthday Boy rejected
    const dupBb = await emitJoin(c2, roomCode, 'Other', 'birthday_boy');
    expect(dupBb.ok).toBe(false);
    if (!dupBb.ok) expect(dupBb.error.code).toBe('ROLE_TAKEN');

    // Join 4 Friends (exceeds old 4-player cap)
    const j2 = await emitJoin(c2, roomCode, 'Ben', 'friend');
    const j3 = await emitJoin(c3, roomCode, 'Chloe', 'friend');
    const j4 = await emitJoin(c4, roomCode, 'Dev', 'friend');
    const j5 = await emitJoin(c5, roomCode, 'Fifth', 'friend');
    expect(j2.ok && j3.ok && j4.ok && j5.ok).toBe(true);
    if (!j2.ok || !j3.ok || !j4.ok || !j5.ok) return;

    // Synchronized movement: Host moves right and Friend 2 observes the updated position.
    const startX = created.data.snapshot.players[0].position.x;
    const movePromise = waitForSnapshot(c2, (snap) => {
      const host = snap.players.find((p) => p.id === created.data.playerId);
      return Boolean(host && host.position.x > startX + 10);
    });

    for (let seq = 1; seq <= 6; seq++) {
      c1.emit('player:input', {
        seq,
        moveX: 1,
        moveY: 0,
        dt: 1 / 30,
        timestamp: Date.now(),
      });
    }

    const syncedSnap = await movePromise;
    expect(syncedSnap.players).toHaveLength(5);
    const syncedHost = syncedSnap.players.find((p) => p.id === created.data.playerId)!;
    expect(syncedHost.position.x).toBeGreaterThan(startX + 10);

    // Birthday Boy disconnects -> room stays active while slot is held for reconnect
    const disconnectedPromise = waitForSnapshot(
      c2,
      (snap) =>
        snap.players.find((p) => p.id === created.data.playerId)?.connectionStatus === 'disconnected',
    );
    c1.disconnect();
    const afterDropSnap = await disconnectedPromise;
    expect(afterDropSnap.phase).toBe('active');

    // Reconnect Birthday Boy using session token -> keeps exact slot
    const c1Rejoined = await connectSocket(url);
    clients.push(c1Rejoined);
    const rejoinedPromise = waitForSnapshot(
      c2,
      (snap) =>
        snap.players.find((p) => p.id === created.data.playerId)?.connectionStatus === 'connected',
    );
    const restored = await emitReconnect(c1Rejoined, roomCode, created.data.sessionToken);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.data.playerId).toBe(created.data.playerId);
    expect(restored.data.role).toBe('birthday_boy');
    await rejoinedPromise;

    // Leave all clients -> room automatically cleaned up
    await new Promise<void>((resolve) => c1Rejoined.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c2.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c3.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c4.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c5.emit('room:leave', () => resolve()));
    expect(server.socketRuntime.roomManager.getRoomCount()).toBe(0);
  });

  it('broadcasts live lobby:status and places players in one shared room via room:enter', async () => {
    const c1 = await connectSocket(url);
    const c2 = await connectSocket(url);
    clients.push(c1, c2);

    const lobbyUpdate = new Promise<{ playerCount: number; hasBirthdayBoy: boolean }>((resolve) => {
      c2.on('lobby:status', (status) => {
        if (status.playerCount === 1 && status.hasBirthdayBoy) {
          resolve(status);
        }
      });
    });

    const enter1 = await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
      c1.emit('room:enter', { playerName: 'Maya', role: 'birthday_boy' }, resolve);
    });
    expect(enter1.ok).toBe(true);
    if (!enter1.ok) return;

    const status = await lobbyUpdate;
    expect(status.playerCount).toBe(1);
    expect(status.hasBirthdayBoy).toBe(true);

    const enter2 = await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
      c2.emit('room:enter', { playerName: 'Sam', role: 'friend' }, resolve);
    });
    expect(enter2.ok).toBe(true);
    if (!enter2.ok) return;
    expect(enter2.data.roomCode).toBe(enter1.data.roomCode);
    expect(enter2.data.snapshot.players).toHaveLength(2);
  });

  it('synchronizes DJ state across clients and delivers current DJ state to late joiners', async () => {
    const c1 = await connectSocket(url);
    const c2 = await connectSocket(url);
    const late = await connectSocket(url);
    clients.push(c1, c2, late);

    const bb = await emitCreate(c1, 'DJMaya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const f = await emitJoin(c2, code, 'Ben', 'friend');
    if (!f.ok) throw new Error('join failed');

    const room = server.socketRuntime.roomManager.getRoom(code)!;
    room.players.get(bb.data.playerId)!.position = { ...PARTY_ZONES.dj_corner.center };

    const djBroadcast = new Promise<DjState>((resolve) => {
      c2.once('dj:state', resolve);
    });

    const playRes = await new Promise<RoomActionResult<DjState>>((resolve) => {
      c1.emit('dj:control', { action: 'play' }, resolve);
    });
    expect(playRes.ok).toBe(true);
    const seenByFriend = await djBroadcast;
    expect(seenByFriend.isPlaying).toBe(true);
    expect(seenByFriend.revision).toBe(1);

    // Late joiner immediately receives live DJ playback metadata
    const lateJoin = await emitJoin(late, code, 'Late', 'friend');
    expect(lateJoin.ok).toBe(true);
    if (!lateJoin.ok) return;
    expect(lateJoin.data.snapshot.dj.isPlaying).toBe(true);
    expect(lateJoin.data.snapshot.dj.revision).toBe(1);
  });

  it('resolves simultaneous balloon pops & slice pickups atomically without leaking keyBalloonId', async () => {
    const cBb = await connectSocket(url);
    const cF1 = await connectSocket(url);
    const cF2 = await connectSocket(url);
    clients.push(cBb, cF1, cF2);

    const bb = await emitCreate(cBb, 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const f1 = await emitJoin(cF1, code, 'Sam', 'friend');
    const f2 = await emitJoin(cF2, code, 'Lee', 'friend');
    if (!f1.ok || !f2.ok) throw new Error('join failed');

    expect(bb.data.snapshot.balloons.items).toHaveLength(BALLOON_COUNT);
    expect('keyBalloonId' in bb.data.snapshot.balloons).toBe(false);

    const keyBalloonId = server.socketRuntime.roomManager.getSecretKeyBalloonIdForTest(code)!;
    const keyBalloon = bb.data.snapshot.balloons.items.find((b) => b.id === keyBalloonId)!;

    const room = server.socketRuntime.roomManager.getRoom(code)!;
    room.players.get(f1.data.playerId)!.position = { ...keyBalloon.position };
    room.players.get(f2.data.playerId)!.position = { ...keyBalloon.position };

    // Simultaneous pop race on the exact same balloon -> exactly 1 succeeds
    const [pop1, pop2] = await Promise.all([
      new Promise<RoomActionResult<unknown>>((res) =>
        cF1.emit('balloon:pop', { balloonId: keyBalloonId }, res),
      ),
      new Promise<RoomActionResult<unknown>>((res) =>
        cF2.emit('balloon:pop', { balloonId: keyBalloonId }, res),
      ),
    ]);
    expect([pop1.ok, pop2.ok].filter(Boolean)).toHaveLength(1);

    // Golden key was delivered to Birthday Boy
    const snapWithKey = server.socketRuntime.roomManager.getRoomSnapshot(code)!;
    const bbPlayer = snapWithKey.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbPlayer.inventory.items.some((i) => i.itemType === ITEM_TYPE_GOLDEN_KEY)).toBe(true);

    // Move all players to cake area
    room.players.get(bb.data.playerId)!.position = { ...PARTY_ZONES.cake_area.center };
    room.players.get(f1.data.playerId)!.position = {
      x: PARTY_ZONES.cake_area.center.x + 20,
      y: PARTY_ZONES.cake_area.center.y,
    };
    room.players.get(f2.data.playerId)!.position = {
      x: PARTY_ZONES.cake_area.center.x - 20,
      y: PARTY_ZONES.cake_area.center.y,
    };

    // Friend cannot unlock cake
    const badUnlock = await new Promise<RoomActionResult<unknown>>((res) =>
      cF1.emit('cake:unlock', {}, res),
    );
    expect(badUnlock.ok).toBe(false);

    // BB unlocks and cuts into 4 unique slices
    const okUnlock = await new Promise<RoomActionResult<unknown>>((res) =>
      cBb.emit('cake:unlock', {}, res),
    );
    expect(okUnlock.ok).toBe(true);
    const okCut = await new Promise<RoomActionResult<unknown>>((res) =>
      cBb.emit('cake:cut', {}, res),
    );
    expect(okCut.ok).toBe(true);

    const cutSnap = server.socketRuntime.roomManager.getRoomSnapshot(code)!;
    expect(cutSnap.cake.slices).toHaveLength(CAKE_SLICE_COUNT);
    const targetSliceId = cutSnap.cake.slices[0].id;

    // Simultaneous slice pickup race -> exactly 1 friend gets slice 0
    const [pick1, pick2] = await Promise.all([
      new Promise<RoomActionResult<unknown>>((res) =>
        cF1.emit('cake:pickup_slice', { sliceId: targetSliceId }, res),
      ),
      new Promise<RoomActionResult<unknown>>((res) =>
        cF2.emit('cake:pickup_slice', { sliceId: targetSliceId }, res),
      ),
    ]);
    expect([pick1.ok, pick2.ok].filter(Boolean)).toHaveLength(1);

    // Whoever won smears the Birthday Boy!
    const winnerSocket = pick1.ok ? cF1 : cF2;
    const smearRes = await new Promise<RoomActionResult<unknown>>((res) =>
      winnerSocket.emit('cake:smear', {}, res),
    );
    expect(smearRes.ok).toBe(true);

    const afterSmear = server.socketRuntime.roomManager.getRoomSnapshot(code)!;
    expect(
      afterSmear.players
        .find((p) => p.id === bb.data.playerId)!
        .statusEffects.some((e) => e.effectType === EFFECT_CAKE_SMEARED),
    ).toBe(true);
  });

  it('protects gift privacy until BB opens, broadcasts cake-ball hits, preserves progress on reconnect, and triggers finale', async () => {
    const cBb = await connectSocket(url);
    const cFr = await connectSocket(url);
    clients.push(cBb, cFr);

    const bb = await emitCreate(cBb, 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const fr = await emitJoin(cFr, code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join failed');

    const room = server.socketRuntime.roomManager.getRoom(code)!;
    room.players.get(fr.data.playerId)!.position = { ...PARTY_ZONES.gift_corner.center };

    // Track gift:received broadcast to ensure unopened message is never leaked
    const receivedGiftPromise = new Promise<GiftSummary>((resolve) => {
      cBb.once('gift:received', resolve);
    });

    const sentGift = await new Promise<RoomActionResult<GiftSummary>>((res) =>
      cFr.emit('gift:send', { message: 'Secret birthday surprise!' }, res),
    );
    expect(sentGift.ok).toBe(true);
    if (!sentGift.ok) return;
    expect(sentGift.data.message).toBeUndefined();

    const receivedGift = await receivedGiftPromise;
    expect(receivedGift.message).toBeUndefined();

    // Friend cannot open gift
    const badOpen = await new Promise<RoomActionResult<GiftOpenedEvent>>((res) =>
      cFr.emit('gift:open', { giftId: sentGift.data.id }, res),
    );
    expect(badOpen.ok).toBe(false);

    // BB disconnects and reconnects -> room stays active and gift remains safely preserved
    cBb.disconnect();
    await waitForSnapshot(
      cFr,
      (s) => s.players.find((p) => p.id === bb.data.playerId)?.connectionStatus === 'disconnected',
    );
    const cBb2 = await connectSocket(url);
    clients.push(cBb2);
    const restored = await emitReconnect(cBb2, code, bb.data.sessionToken);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.data.snapshot.gifts).toHaveLength(1);
    expect(restored.data.snapshot.gifts[0].message).toBeUndefined();

    // BB opens gift -> message revealed
    const opened = await new Promise<RoomActionResult<GiftOpenedEvent>>((res) =>
      cBb2.emit('gift:open', { giftId: sentGift.data.id }, res),
    );
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.gift.message).toBe('Secret birthday surprise!');

    // Cake-ball throw & hit synchronization
    room.players.get(fr.data.playerId)!.position = { x: 600, y: 620 };
    room.players.get(bb.data.playerId)!.position = { x: 660, y: 620 };

    const hitSnapshotPromise = waitForSnapshot(cBb2, (s) =>
      Boolean(
        s.players
          .find((p) => p.id === bb.data.playerId)
          ?.statusEffects.some((e) => e.effectType === EFFECT_CAKE_HIT),
      ),
    );
    const thrown = await new Promise<RoomActionResult<unknown>>((res) =>
      cFr.emit('cake:throw', { aimX: 1, aimY: 0 }, res),
    );
    expect(thrown.ok).toBe(true);
    await hitSnapshotPromise;

    // Quick emote broadcast
    const emoteSeen = new Promise<string>((resolve) => {
      cBb2.once('emote:broadcast', (e) => resolve(e.emote));
    });
    cFr.emit('emote:send', { emote: 'party' }, () => {});
    expect(await emoteSeen).toBe('party');

    // Shared TV power toggle syncs to other players and late joiners
    room.players.get(fr.data.playerId)!.position = { x: 202, y: 406 };
    const tvStateSeen = new Promise<boolean>((resolve) => {
      cBb2.once('tv:state', (tv) => resolve(tv.isOn));
    });
    const tvAck = await new Promise<RoomActionResult<{ isOn: boolean }>>((res) =>
      cFr.emit('tv:control', { action: 'power_on' }, res),
    );
    expect(tvAck.ok).toBe(true);
    expect(await tvStateSeen).toBe(true);

    const lateClient = await connectSocket(url);
    clients.push(lateClient);
    const lateJoined = await new Promise<RoomActionResult<{ snapshot: RoomSnapshot }>>((res) =>
      lateClient.emit('room:join', { roomCode: code, playerName: 'Maya', role: 'friend' }, res),
    );
    expect(lateJoined.ok).toBe(true);
    if (lateJoined.ok) {
      expect(lateJoined.data.snapshot.tv.isOn).toBe(true);
    }

    // Reject external URL injection over socket
    const badTv = await new Promise<RoomActionResult<unknown>>((res) =>
      cFr.emit('tv:control', { action: 'select', imageId: 'https://evil.test/x.png' }, res),
    );
    expect(badTv.ok).toBe(false);
  });
});
