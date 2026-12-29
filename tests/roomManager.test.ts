import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_MOVE_SPEED, type GameEvent } from '@shared/index.ts';
import { RoomManager } from '@server/roomManager.ts';

describe('RoomManager authoritative rules', () => {
  const managers: RoomManager[] = [];

  const createManager = (options?: ConstructorParameters<typeof RoomManager>[0]) => {
    const manager = new RoomManager(options);
    managers.push(manager);
    return manager;
  };

  afterEach(() => {
    vi.useRealTimers();
    while (managers.length > 0) {
      managers.pop()?.destroy();
    }
  });

  it('creates a room with server-generated ID, session token, and chosen role', () => {
    const manager = createManager();
    const res = manager.createRoom('sock-1', 'Alex', 'birthday_boy');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.roomCode).toHaveLength(6);
    expect(res.data.playerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.data.sessionToken.length).toBeGreaterThanOrEqual(24);
    expect(res.data.role).toBe('birthday_boy');
    expect(res.data.snapshot.players).toHaveLength(1);
    expect(res.data.snapshot.players[0].inventory).toEqual({ maxSlots: 6, items: [] });
  });

  it('allows up to 11 players (1 Birthday Boy + 10 Friends) and rejects a 12th player', () => {
    const manager = createManager();
    const created = manager.createRoom('sock-1', 'Host', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.data.roomCode;

    for (let i = 1; i <= 10; i++) {
      expect(manager.joinRoom(`sock-f-${i}`, code, `F${i}`, 'friend').ok).toBe(true);
    }

    const twelfth = manager.joinRoom('sock-12', code, 'Extra', 'friend');
    expect(twelfth.ok).toBe(false);
    if (!twelfth.ok) {
      expect(twelfth.error.code).toBe('ROOM_FULL');
    }
  });

  it('rejects duplicate Birthday Boy and enforces max 10 Friends', () => {
    const manager = createManager();
    const created = manager.createRoom('sock-1', 'Host', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const dup = manager.joinRoom('sock-2', created.data.roomCode, 'Imposter', 'birthday_boy');
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error.code).toBe('ROLE_TAKEN');
    }

    // Room created by a Friend allows 9 more Friends, then requires Birthday Boy for slot 11.
    const friendHost = manager.createRoom('sock-a', 'F1', 'friend');
    expect(friendHost.ok).toBe(true);
    if (!friendHost.ok) return;
    const fCode = friendHost.data.roomCode;

    for (let i = 2; i <= 10; i++) {
      expect(manager.joinRoom(`sock-fh-${i}`, fCode, `F${i}`, 'friend').ok).toBe(true);
    }

    const eleventhFriend = manager.joinRoom('sock-d', fCode, 'F11', 'friend');
    expect(eleventhFriend.ok).toBe(false);
    if (!eleventhFriend.ok) {
      expect(eleventhFriend.error.code).toBe('ROLE_TAKEN');
    }

    const eleventhBirthdayBoy = manager.joinRoom('sock-d', fCode, 'VIP', 'birthday_boy');
    expect(eleventhBirthdayBoy.ok).toBe(true);
  });

  it('keeps room active and reserves Birthday Boy role on disconnect, restoring slot on reconnect', () => {
    const events: GameEvent[] = [];
    const manager = createManager({
      reconnectGraceMs: 30_000,
      onEvent: (_code, event) => events.push(event),
    });

    const bb = manager.createRoom('sock-bb', 'Maya', 'birthday_boy');
    expect(bb.ok).toBe(true);
    if (!bb.ok) return;
    const code = bb.data.roomCode;

    const friend = manager.joinRoom('sock-fr', code, 'Sam', 'friend');
    expect(friend.ok).toBe(true);
    if (!friend.ok) return;

    // Move Birthday Boy once so we can verify position is restored on reconnect.
    manager.enqueueInput('sock-bb', {
      seq: 1,
      moveX: 1,
      moveY: 0,
      dt: 1 / 30,
      timestamp: Date.now(),
    });
    manager.tick(1 / 30);
    const beforeDrop = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;

    // Disconnect Birthday Boy -> room stays active so Friends keep playing
    manager.handleDisconnect('sock-bb');
    const afterDropSnap = manager.getRoomSnapshot(code)!;
    expect(afterDropSnap.phase).toBe('active');
    expect(afterDropSnap.players.find((p) => p.id === bb.data.playerId)?.connectionStatus).toBe(
      'disconnected',
    );
    expect(events.some((e) => e.type === 'player:disconnected')).toBe(true);

    // Role remains reserved — another player cannot steal Birthday Boy while away.
    const stealAttempt = manager.joinRoom('sock-steal', code, 'Intruder', 'birthday_boy');
    expect(stealAttempt.ok).toBe(false);
    if (!stealAttempt.ok) {
      expect(stealAttempt.error.code).toBe('ROLE_TAKEN');
    }

    // Friend inputs continue to work while Birthday Boy is away.
    expect(
      manager.enqueueInput('sock-fr', {
        seq: 1,
        moveX: -1,
        moveY: 0,
        dt: 1 / 30,
        timestamp: Date.now(),
      }),
    ).toBe(true);

    // Reconnect with wrong token fails.
    const badReconnect = manager.reconnectPlayer('sock-bb-2', code, 'x'.repeat(32));
    expect(badReconnect.ok).toBe(false);

    // Reconnect with valid session token restores exact slot, role, and position.
    const restored = manager.reconnectPlayer('sock-bb-2', code, bb.data.sessionToken);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    expect(restored.data.playerId).toBe(bb.data.playerId);
    expect(restored.data.role).toBe('birthday_boy');
    expect(restored.data.snapshot.phase).toBe('active');
    const restoredPlayer = restored.data.snapshot.players.find((p) => p.id === bb.data.playerId)!;
    expect(restoredPlayer.position.x).toBeCloseTo(beforeDrop.position.x, 2);
    expect(restoredPlayer.connectionStatus).toBe('connected');
    expect(events.some((e) => e.type === 'player:reconnected')).toBe(true);
  });

  it('expires disconnected player after grace window and cleans up empty rooms', () => {
    vi.useFakeTimers();
    const manager = createManager({ reconnectGraceMs: 30_000 });

    const created = manager.createRoom('sock-1', 'Solo', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    manager.handleDisconnect('sock-1');
    expect(manager.getRoomCount()).toBe(1);

    vi.advanceTimersByTime(30_001);
    expect(manager.getRoomCount()).toBe(0);

    const lateReconnect = manager.reconnectPlayer(
      'sock-2',
      created.data.roomCode,
      created.data.sessionToken,
    );
    expect(lateReconnect.ok).toBe(false);
    if (!lateReconnect.ok) {
      expect(lateReconnect.error.code).toBe('SESSION_EXPIRED');
    }
  });

  it('clamps movement speed and ignores out-of-order sequence numbers', () => {
    const manager = createManager();
    const created = manager.createRoom('sock-1', 'Runner', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const startX = created.data.snapshot.players[0].position.x;

    expect(
      manager.enqueueInput('sock-1', {
        seq: 5,
        moveX: 1,
        moveY: 0,
        dt: 0.1, // Exceeds 1/30 + 0.02 server cap
        timestamp: Date.now(),
      }),
    ).toBe(true);

    // Older seq must be ignored.
    expect(
      manager.enqueueInput('sock-1', {
        seq: 3,
        moveX: -1,
        moveY: 0,
        dt: 1 / 30,
        timestamp: Date.now(),
      }),
    ).toBe(false);

    manager.tick(1 / 30);
    const after = manager.getRoomSnapshot(created.data.roomCode)!.players[0];
    const maxExpectedStep = PLAYER_MOVE_SPEED * (1 / 30 + 0.02) + 0.5;
    expect(after.position.x - startX).toBeGreaterThan(0);
    expect(after.position.x - startX).toBeLessThanOrEqual(maxExpectedStep);
  });

  it('routes everyone into the single shared Birthday Party Room and reports live lobby status', () => {
    const manager = createManager();
    const initial = manager.getLobbyStatus();
    expect(initial.playerCount).toBe(0);
    expect(initial.hasBirthdayBoy).toBe(false);

    const first = manager.enterMainRoom('sock-1', 'Maya', 'birthday_boy');
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const afterFirst = manager.getLobbyStatus();
    expect(afterFirst.playerCount).toBe(1);
    expect(afterFirst.hasBirthdayBoy).toBe(true);

    const dup = manager.enterMainRoom('sock-2', 'Other', 'birthday_boy');
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe('ROLE_TAKEN');

    const second = manager.enterMainRoom('sock-2', 'Sam', 'friend');
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data.roomCode).toBe(first.data.roomCode);
    expect(manager.getLobbyStatus().playerCount).toBe(2);
    expect(manager.getLobbyStatus().friendCount).toBe(1);
  });
});
