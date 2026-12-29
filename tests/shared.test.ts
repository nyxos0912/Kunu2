import { describe, expect, it } from 'vitest';
import {
  APP_CONFIG,
  BALLOON_COUNT,
  GIFT_MESSAGE_MAX_LENGTH,
  MAX_FRIENDS_PER_ROOM,
  PARTY_ROOM_WORLD,
  PARTY_ZONES,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  PLAYER_MOVE_SPEED,
  createRoomPayloadSchema,
  detectZoneAt,
  gameEventSchema,
  giftMessageSchema,
  isNearZone,
  isRoomInCompleteDarkness,
  joinRoomPayloadSchema,
  normalizeInputVector,
  playerInputSchema,
  playerNameSchema,
  resolvePlayerCollisions,
  roomCodeSchema,
  roomSnapshotSchema,
  stepPlayerMovement,
  type MovableBody,
} from '@shared/index.ts';

describe('Shared schemas and validation', () => {
  it('validates valid player names and trims whitespace', () => {
    expect(playerNameSchema.parse('  Maya  ')).toBe('Maya');
    expect(playerNameSchema.parse('Player_One-2')).toBe('Player_One-2');
  });

  it('rejects empty, oversized, or disallowed player names', () => {
    expect(playerNameSchema.safeParse('').success).toBe(false);
    expect(playerNameSchema.safeParse('   ').success).toBe(false);
    expect(playerNameSchema.safeParse('A'.repeat(17)).success).toBe(false);
    expect(playerNameSchema.safeParse('<script>alert(1)</script>').success).toBe(false);
  });

  it('normalizes valid room codes and rejects invalid codes', () => {
    expect(roomCodeSchema.parse('abc234')).toBe('ABC234');
    expect(roomCodeSchema.safeParse('AB12').success).toBe(false);
    expect(roomCodeSchema.safeParse('IO0123').success).toBe(false); // Excluded ambiguous chars
    expect(roomCodeSchema.safeParse('ABC-23').success).toBe(false);
  });

  it('validates create and join payloads strictly', () => {
    expect(
      createRoomPayloadSchema.safeParse({ playerName: 'Alex', role: 'birthday_boy' }).success,
    ).toBe(true);
    expect(
      createRoomPayloadSchema.safeParse({ playerName: 'Alex', role: 'admin' }).success,
    ).toBe(false);
    expect(
      joinRoomPayloadSchema.safeParse({ roomCode: 'abc234', playerName: 'Sam', role: 'friend' })
        .success,
    ).toBe(true);
  });

  it('rejects out-of-range or non-finite player input packets', () => {
    expect(
      playerInputSchema.safeParse({ seq: 1, moveX: 1, moveY: -1, dt: 1 / 30, timestamp: Date.now() })
        .success,
    ).toBe(true);
    expect(
      playerInputSchema.safeParse({ seq: 1, moveX: 2.5, moveY: 0, dt: 1 / 30, timestamp: Date.now() })
        .success,
    ).toBe(false);
    expect(
      playerInputSchema.safeParse({ seq: 1, moveX: 0, moveY: 0, dt: 5, timestamp: Date.now() })
        .success,
    ).toBe(false);
    expect(
      playerInputSchema.safeParse({ seq: 0, moveX: 0, moveY: 0, dt: 1 / 30, timestamp: Date.now() })
        .success,
    ).toBe(false);
  });

  it('validates gift messages as plain text within 300 characters', () => {
    expect(giftMessageSchema.parse('  Happy birthday!\u0007  ')).toBe('Happy birthday!');
    expect(giftMessageSchema.safeParse('').success).toBe(false);
    expect(giftMessageSchema.safeParse('   ').success).toBe(false);
    expect(giftMessageSchema.safeParse('x'.repeat(GIFT_MESSAGE_MAX_LENGTH)).success).toBe(true);
    expect(giftMessageSchema.safeParse('x'.repeat(GIFT_MESSAGE_MAX_LENGTH + 1)).success).toBe(false);
  });

  it('detects party zones and interaction proximity accurately', () => {
    expect(detectZoneAt(PARTY_ZONES.dj_corner.center)).toBe('dj_corner');
    expect(detectZoneAt(PARTY_ZONES.cake_area.center)).toBe('cake_area');
    expect(isNearZone(PARTY_ZONES.gift_corner.center, 'gift_corner')).toBe(true);
    expect(isNearZone({ x: 100, y: 100 }, 'gift_corner')).toBe(false);
  });

  it('validates game events and room snapshots with Zod', () => {
    const playerSnap = {
      id: 'player-1',
      name: 'Maya',
      role: 'birthday_boy' as const,
      position: { x: 608, y: 492 },
      velocity: { x: 0, y: 0 },
      facing: 'down' as const,
      animationState: 'idle' as const,
      color: '#d9483b',
      inventory: { maxSlots: 6, items: [] },
      statusEffects: [],
      connectionStatus: 'connected' as const,
      lastProcessedInputSeq: 0,
    };

    const balloons = Array.from({ length: BALLOON_COUNT }, (_, i) => ({
      id: `balloon-${i}`,
      index: i,
      position: { x: 1000 + i * 20, y: 200 },
      color: '#e05a5a',
      popped: false,
      poppedByPlayerId: null,
      poppedAt: null,
    }));

    const snapshotResult = roomSnapshotSchema.safeParse({
      code: 'ABC234',
      phase: 'active',
      pausedReason: null,
      maxPlayers: 4,
      tick: 12,
      serverTime: Date.now(),
      players: [playerSnap],
      dj: {
        trackIndex: 0,
        trackId: 'sunset_groove',
        isPlaying: false,
        lightingMode: 'normal',
        startedAtServerTime: null,
        pausedPositionMs: 0,
        revision: 0,
        updatedBy: null,
      },
      tv: {
        isOn: false,
        currentImageId: null,
        currentIndex: -1,
        revision: 0,
        updatedBy: null,
        updatedAt: Date.now(),
      },
      ambiance: {
        windowsClosed: [false, false, false, false],
        fireplaceLit: true,
        mantleCandlesLit: true,
        banquetCandlesLit: true,
        cakeCandlesLit: true,
        revision: 0,
        updatedBy: null,
      },
      balloons: {
        items: balloons,
        keyDiscovered: false,
        keyPendingForBirthdayBoy: false,
        keyHolderId: null,
      },
      cake: {
        lockState: 'locked',
        isCut: false,
        unlockedAt: null,
        cutAt: null,
        slices: [],
      },
      gifts: [],
      projectiles: [],
      finaleTriggeredAt: null,
    });
    expect(snapshotResult.success).toBe(true);

    expect(
      isRoomInCompleteDarkness(
        'natural',
        {
          windowsClosed: [true, true, true, true],
          fireplaceLit: false,
          mantleCandlesLit: false,
          banquetCandlesLit: false,
          cakeCandlesLit: false,
          revision: 1,
          updatedBy: 'Maya',
        },
        false,
        false,
      ),
    ).toBe(true);

    expect(
      isRoomInCompleteDarkness(
        'natural',
        {
          windowsClosed: [true, true, true, true],
          fireplaceLit: false,
          mantleCandlesLit: false,
          banquetCandlesLit: false,
          cakeCandlesLit: true,
          revision: 1,
          updatedBy: 'Maya',
        },
        true,
        false,
      ),
    ).toBe(true);

    expect(
      gameEventSchema.safeParse({
        type: 'player:joined',
        roomCode: 'ABC234',
        player: playerSnap,
        timestamp: Date.now(),
      }).success,
    ).toBe(true);

    expect(
      gameEventSchema.safeParse({
        type: 'room:paused',
        roomCode: 'ABC234',
        reason: 'Birthday Boy disconnected.',
        timestamp: Date.now(),
      }).success,
    ).toBe(true);

    expect(
      gameEventSchema.safeParse({
        type: 'room:unknown',
        roomCode: 'ABC234',
        timestamp: Date.now(),
      }).success,
    ).toBe(false);
  });
});

describe('Movement normalization and collision system', () => {
  it('normalizes diagonal movement so speed never exceeds cardinal speed', () => {
    const diag = normalizeInputVector(1, 1);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 5);

    const step = stepPlayerMovement({ x: 608, y: 492 }, 'down', 1, 1, 1 / 30);
    const speed = Math.hypot(step.velocity.x, step.velocity.y);
    expect(speed).toBeCloseTo(PLAYER_MOVE_SPEED, 3);
  });

  it('prevents players from leaving room boundaries', () => {
    const farLeft = stepPlayerMovement(
      { x: PLAYABLE_BOUNDS.minX + 14, y: 500 },
      'left',
      -1,
      0,
      0.1,
    );
    expect(farLeft.position.x).toBeGreaterThanOrEqual(PLAYABLE_BOUNDS.minX + PLAYER_COLLIDER_RADIUS);

    const farTop = stepPlayerMovement(
      { x: 608, y: PLAYABLE_BOUNDS.minY + 14 },
      'up',
      0,
      -1,
      0.1,
    );
    expect(farTop.position.y).toBeGreaterThanOrEqual(PLAYABLE_BOUNDS.minY + PLAYER_COLLIDER_RADIUS);

    const farRight = stepPlayerMovement(
      { x: PLAYABLE_BOUNDS.maxX - 14, y: 500 },
      'right',
      1,
      0,
      0.1,
    );
    expect(farRight.position.x).toBeLessThanOrEqual(PLAYABLE_BOUNDS.maxX - PLAYER_COLLIDER_RADIUS);

    const farBottom = stepPlayerMovement(
      { x: 608, y: PLAYABLE_BOUNDS.maxY - 14 },
      'down',
      0,
      1,
      0.1,
    );
    expect(farBottom.position.y).toBeLessThanOrEqual(PLAYABLE_BOUNDS.maxY - PLAYER_COLLIDER_RADIUS);
  });

  it('blocks walking through the central banquet table collider', () => {
    const table = PARTY_ROOM_WORLD.furniture.find((item) => item.id === 'banquet_table_main');
    expect(table?.collider).toBeTruthy();
    const collider = table!.collider!;

    // Approach from open lane between chair_s_1 (maxX 648) and chair_s_2 (minX 730).
    const result = stepPlayerMovement(
      { x: 690, y: collider.y + collider.height + PLAYER_COLLIDER_RADIUS + 2 },
      'up',
      0,
      -1,
      0.1,
    );

    expect(result.position.y).toBeGreaterThanOrEqual(
      collider.y + collider.height + PLAYER_COLLIDER_RADIUS - 0.01,
    );
  });

  it('keeps all spawn points clear of walls and furniture colliders', () => {
    expect(PARTY_ROOM_WORLD.spawnPoints.length).toBeGreaterThanOrEqual(MAX_FRIENDS_PER_ROOM + 1);
    for (const spawn of PARTY_ROOM_WORLD.spawnPoints) {
      const clamped = stepPlayerMovement(spawn, 'down', 0, 0, 0);
      expect(clamped.position.x).toBeCloseTo(spawn.x, 2);
      expect(clamped.position.y).toBeCloseTo(spawn.y, 2);
    }
  });

  it('separates overlapping players cleanly', () => {
    const bodies: MovableBody[] = [
      { id: 'a', position: { x: 608, y: 500 }, velocity: { x: 0, y: 0 }, facing: 'down' },
      { id: 'b', position: { x: 608, y: 500 }, velocity: { x: 0, y: 0 }, facing: 'down' },
    ];
    resolvePlayerCollisions(bodies, PLAYER_COLLIDER_RADIUS);
    const dist = Math.hypot(
      bodies[1].position.x - bodies[0].position.x,
      bodies[1].position.y - bodies[0].position.y,
    );
    expect(dist).toBeGreaterThanOrEqual(PLAYER_COLLIDER_RADIUS * 2 - 0.1);
  });

  it('enforces max 10 friends constant alongside 1 birthday boy', () => {
    expect(MAX_FRIENDS_PER_ROOM).toBe(10);
  });

  it('defines in-code APP_CONFIG defaults for Render and the /kunu Birthday Boy route', () => {
    expect(APP_CONFIG.serverPort).toBe(3000);
    expect(APP_CONFIG.serverHost).toBe('0.0.0.0');
    expect(APP_CONFIG.birthdayBoyPath).toBe('/kunu');
    expect(APP_CONFIG.birthdayBoyName).toBe('Kunnu');
  });
});
