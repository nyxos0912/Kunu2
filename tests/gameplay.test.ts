import { afterEach, describe, expect, it } from 'vitest';
import {
  BALLOON_COUNT,
  CAKE_KNOCKBACK_MAX_VELOCITY,
  CAKE_SLICE_COUNT,
  CAKE_STUN_DURATION_MS,
  COOLDOWN_EMOTE_MS,
  COOLDOWN_SLAP_MS,
  COOLDOWN_THROW_MS,
  DJ_TRACKS,
  EFFECT_CAKE_FED,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  EFFECT_CAKE_STUNNED,
  EMOTE_META,
  FIREPLACE_WARMTH_INNER_RADIUS,
  FIREPLACE_WARMTH_OUTER_RADIUS,
  FRIDGE_CHILL_DELAY_MS,
  INTERACTION_RANGE_SLAP,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_FRESH_CAKE,
  ITEM_TYPE_GOLDEN_KEY,
  PARTY_EMOTES,
  PARTY_ZONES,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  SLAP_SOUND_URL,
  getBanquetCandleAnchors,
  getEffectiveChillIntensity,
  getFireplaceAnchor,
  getFireplaceWarmthAt,
  getFridgeAnchor,
  getRoomSeats,
  getWindowAnchor,
  isCakeTableOccupied,
  isRoomInCompleteDarkness,
  tvControlPayloadSchema,
  type PartyFinaleEvent,
} from '@shared/index.ts';
import { RoomManager } from '@server/roomManager.ts';

describe('Birthday Party Room v0.2/v0.3/v1.0 gameplay systems', () => {
  const managers: RoomManager[] = [];

  const createManager = (options?: ConstructorParameters<typeof RoomManager>[0]) => {
    const manager = new RoomManager(options);
    managers.push(manager);
    return manager;
  };

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()?.destroy();
    }
  });

  function placePlayer(manager: RoomManager, roomCode: string, playerId: string, x: number, y: number) {
    const room = manager.getRoom(roomCode)!;
    const player = room.players.get(playerId)!;
    player.position.x = x;
    player.position.y = y;
  }

  it('cycles DJ playback across all 4 tracks (3 synth + uploaded MP3) with monotonic revision', () => {
    let clock = 1_000_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;

    // Out of range rejected
    placePlayer(manager, code, bb.data.playerId, 1400, 800);
    expect(manager.controlDj('s-bb', 'play').ok).toBe(false);

    // Move to DJ corner
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    const played = manager.controlDj('s-bb', 'play');
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.data.isPlaying).toBe(true);
    expect(played.data.revision).toBe(1);
    expect(DJ_TRACKS.length).toBeGreaterThanOrEqual(4);
    expect(DJ_TRACKS.some((t) => t.source === 'audio')).toBe(true);
    expect(played.data.trackId).toBe(DJ_TRACKS[0].id);

    clock += 2500;
    const paused = manager.controlDj('s-bb', 'pause');
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.data.isPlaying).toBe(false);
    expect(paused.data.pausedPositionMs).toBe(2500);
    expect(paused.data.revision).toBe(2);

    // Cycle forward through all tracks and wrap back to 0
    for (let i = 1; i <= DJ_TRACKS.length; i++) {
      clock += 300;
      const next = manager.controlDj('s-bb', 'next');
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.data.trackIndex).toBe(i % DJ_TRACKS.length);
      }
    }

    // Previous wraps cleanly to last track
    clock += 300;
    const prev = manager.controlDj('s-bb', 'prev');
    expect(prev.ok).toBe(true);
    if (prev.ok) {
      expect(prev.data.trackIndex).toBe(DJ_TRACKS.length - 1);
    }

    // Select specific track by ID, reject unknown trackId
    clock += 300;
    const selected = manager.controlDj('s-bb', 'select', undefined, DJ_TRACKS[1].id);
    expect(selected.ok).toBe(true);
    if (selected.ok) {
      expect(selected.data.trackId).toBe(DJ_TRACKS[1].id);
    }
    clock += 300;
    expect(manager.controlDj('s-bb', 'select', undefined, 'does_not_exist').ok).toBe(false);
  });

  it('switches room lighting between normal, party, and natural modes near DJ', () => {
    let clock = 2_000_000;
    const events: string[] = [];
    const manager = createManager({
      now: () => clock,
      onEvent: (_code, event) => {
        if (event.type === 'lighting:updated') {
          events.push(event.lightingMode);
        }
      },
    });
    const host = manager.createRoom('s-host', 'Kunnu', 'birthday_boy');
    if (!host.ok) throw new Error('create failed');
    const code = host.data.roomCode;
    expect(host.data.snapshot.dj.lightingMode).toBe('normal');

    // Out of range rejected
    placePlayer(manager, code, host.data.playerId, 1400, 800);
    expect(manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'party').ok).toBe(false);

    // Move to DJ corner
    placePlayer(manager, code, host.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);

    const party = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'party');
    expect(party.ok).toBe(true);
    if (party.ok) expect(party.data.lightingMode).toBe('party');

    clock += 300;
    const natural = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'natural');
    expect(natural.ok).toBe(true);
    if (natural.ok) expect(natural.data.lightingMode).toBe('natural');

    clock += 300;
    const normal = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'normal');
    expect(normal.ok).toBe(true);
    if (normal.ok) expect(normal.data.lightingMode).toBe('normal');

    expect(events).toEqual(['party', 'natural', 'normal']);
  });

  it('spawns 12 unique balloons, keeps keyBalloonId private, and delivers key even if BB joins later', () => {
    let clock = 500_000;
    const manager = createManager({ now: () => clock, forcedKeyBalloonIndex: 3 });

    // Friend joins FIRST before Birthday Boy exists!
    const f = manager.createRoom('s-f', 'Sam', 'friend');
    if (!f.ok) throw new Error('create failed');
    const code = f.data.roomCode;

    const snap = f.data.snapshot;
    expect(snap.balloons.items).toHaveLength(BALLOON_COUNT);
    const uniqueIds = new Set(snap.balloons.items.map((b) => b.id));
    expect(uniqueIds.size).toBe(BALLOON_COUNT);
    // Secret key balloon ID must NEVER leak in public snapshot
    expect('keyBalloonId' in snap.balloons).toBe(false);

    const keyBalloon = snap.balloons.items[3];
    expect(manager.getSecretKeyBalloonIdForTest(code)).toBe(keyBalloon.id);

    // Pop key balloon as Friend while Birthday Boy has not joined yet
    placePlayer(manager, code, f.data.playerId, keyBalloon.position.x, keyBalloon.position.y);
    const popped = manager.popBalloon('s-f', keyBalloon.id);
    expect(popped.ok).toBe(true);
    if (!popped.ok) return;
    expect(popped.data.containedKey).toBe(true);
    expect(popped.data.keyPendingForBirthdayBoy).toBe(true);
    expect(popped.data.keyHolderId).toBeNull();

    // Double pop rejected
    clock += 500;
    expect(manager.popBalloon('s-f', keyBalloon.id).ok).toBe(false);

    // Birthday Boy joins later and automatically receives the pending golden key!
    const bb = manager.joinRoom('s-bb', code, 'Maya', 'birthday_boy');
    expect(bb.ok).toBe(true);
    if (!bb.ok) return;
    const bbSnap = bb.data.snapshot.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.inventory.items.some((i) => i.itemType === ITEM_TYPE_GOLDEN_KEY)).toBe(true);
    expect(bb.data.snapshot.balloons.keyPendingForBirthdayBoy).toBe(false);
    expect(bb.data.snapshot.balloons.keyHolderId).toBe(bb.data.playerId);
  });

  it('enforces full cake lifecycle: unauthorized/duplicate unlock rejected, cut once into 4 slices, feed & smear', () => {
    let clock = 700_000;
    const finales: PartyFinaleEvent[] = [];
    const manager = createManager({
      now: () => clock,
      forcedKeyBalloonIndex: 0,
      onFinale: (_code, ev) => finales.push(ev),
    });

    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join fr failed');

    const keyBalloon = bb.data.snapshot.balloons.items[0];
    placePlayer(manager, code, fr.data.playerId, keyBalloon.position.x, keyBalloon.position.y);
    expect(manager.popBalloon('s-fr', keyBalloon.id).ok).toBe(true);

    // Move both to cake area
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.cake_area.center.x + 24, PARTY_ZONES.cake_area.center.y);

    // Friend cannot unlock or cut
    expect(manager.unlockCake('s-fr').ok).toBe(false);
    expect(manager.cutCake('s-bb').ok).toBe(false); // Still locked

    // Birthday Boy unlocks (consumes golden key)
    const unlock = manager.unlockCake('s-bb');
    expect(unlock.ok).toBe(true);
    const afterUnlock = manager.getRoomSnapshot(code)!;
    expect(afterUnlock.cake.lockState).toBe('unlocked');
    expect(
      afterUnlock.players
        .find((p) => p.id === bb.data.playerId)!
        .inventory.items.some((i) => i.itemType === ITEM_TYPE_GOLDEN_KEY),
    ).toBe(false);

    // Duplicate unlock rejected
    clock += 400;
    expect(manager.unlockCake('s-bb').ok).toBe(false);

    // Cut once into 4 distinct slices
    const cut = manager.cutCake('s-bb');
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    expect(cut.data.cake.slices).toHaveLength(CAKE_SLICE_COUNT);
    expect(new Set(cut.data.cake.slices.map((s) => s.id)).size).toBe(CAKE_SLICE_COUNT);

    // Second cut rejected
    clock += 400;
    expect(manager.cutCake('s-bb').ok).toBe(false);

    // Friend picks up slice 0
    const slice0 = cut.data.cake.slices[0].id;
    const picked = manager.pickupCakeSlice('s-fr', slice0);
    expect(picked.ok).toBe(true);
    // Picking same slice again rejected
    clock += 400;
    expect(manager.pickupCakeSlice('s-bb', slice0).ok).toBe(false);

    // Friend smears frosting onto Birthday Boy
    const smear = manager.smearCakeSlice('s-fr');
    expect(smear.ok).toBe(true);
    const bbAfterSmear = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbAfterSmear.statusEffects.some((e) => e.effectType === EFFECT_CAKE_SMEARED)).toBe(true);

    // Birthday Boy takes slice 1 and feeds Friend
    clock += 400;
    const slice1 = cut.data.cake.slices[1].id;
    expect(manager.pickupCakeSlice('s-bb', slice1).ok).toBe(true);
    const bbHolding = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbHolding.inventory.items.some((i) => i.itemType === ITEM_TYPE_CAKE_SLICE)).toBe(true);

    clock += 400;
    const feed = manager.feedCakeSlice('s-bb', fr.data.playerId);
    expect(feed.ok).toBe(true);
    const frAfterFeed = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frAfterFeed.statusEffects.some((e) => e.effectType === EFFECT_CAKE_FED)).toBe(true);

    // Birthday Boy cannot smear another player
    clock += 400;
    expect(manager.pickupCakeSlice('s-bb', cut.data.cake.slices[2].id).ok).toBe(true);
    clock += 400;
    expect(manager.smearCakeSlice('s-bb').ok).toBe(false);

    // Gift privacy + open triggers finale since cake is already cut!
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.gift_corner.center.x, PARTY_ZONES.gift_corner.center.y);
    const giftRes = manager.sendGift('s-fr', 'Happy birthday Maya!');
    expect(giftRes.ok).toBe(true);
    if (!giftRes.ok) return;
    expect(giftRes.data.message).toBeUndefined(); // Private while unopened

    // Friend cannot open gifts
    expect(manager.openGift('s-fr', giftRes.data.id).ok).toBe(false);

    // Unopened message omitted from room snapshots
    const publicGift = manager.getRoomSnapshot(code)!.gifts[0];
    expect(publicGift.opened).toBe(false);
    expect(publicGift.message).toBeUndefined();

    // Birthday Boy opens gift -> message revealed & Finale triggered!
    const opened = manager.openGift('s-bb', giftRes.data.id);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.gift.message).toBe('Happy birthday Maya!');
    expect(finales).toHaveLength(1);
    expect(manager.getRoomSnapshot(code)!.finaleTriggeredAt).not.toBeNull();
  });

  it('spawns cake-ball projectiles and applies frosting cake_hit effect on collision', () => {
    let clock = 900_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join failed');

    placePlayer(manager, code, fr.data.playerId, 600, 600);
    placePlayer(manager, code, bb.data.playerId, 670, 600);

    const thrown = manager.throwCakeBall('s-fr', 1, 0);
    expect(thrown.ok).toBe(true);

    // Step simulation ticks so the cake ball flies into the Birthday Boy
    for (let i = 0; i < 10; i++) {
      clock += 34;
      manager.tick(1 / 30);
    }

    const bbSnap = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.statusEffects.some((e) => e.effectType === EFFECT_CAKE_HIT)).toBe(true);
  });

  it('ignores duplicate idempotency eventId and enforces action cooldowns', () => {
    let clock = 1_200_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;

    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    expect(manager.controlDj('s-bb', 'play', 'evt-dj-1').ok).toBe(true);
    clock += 500;
    // Same eventId is idempotent: returns current state without mutating revision or playback
    const replay = manager.controlDj('s-bb', 'pause', 'evt-dj-1');
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.data.revision).toBe(1);
      expect(replay.data.isPlaying).toBe(true);
    }
    // New eventId applies, immediate follow-up blocked by cooldown
    const pauseRes = manager.controlDj('s-bb', 'pause', 'evt-dj-2');
    expect(pauseRes.ok).toBe(true);
    expect(manager.controlDj('s-bb', 'next', 'evt-dj-3').ok).toBe(false);
  });

  it('enforces exact 200ms cake stun, knockback velocity cap, wall clamping, no self-hit, and 800ms cooldown', () => {
    let clock = 2_000_000;
    const hitEvents: Array<{ stunDurationMs: number; knockbackVelocity: { x: number; y: number } }> = [];
    const manager = createManager({
      now: () => clock,
      onCakeBallHit: (_code, evt) => hitEvents.push(evt),
    });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join failed');

    // Place friend and BB in open central floor
    placePlayer(manager, code, fr.data.playerId, 600, 620);
    placePlayer(manager, code, bb.data.playerId, 660, 620);

    // Throw hits BB
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    // Cooldown enforced strictly at 800ms
    clock += COOLDOWN_THROW_MS - 100;
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(false);
    clock += 100;

    // Drain the first projectile before resetting positions for the stun-window test
    for (let i = 0; i < 15; i++) {
      clock += 20;
      manager.tick(0.02);
    }
    clock += CAKE_STUN_DURATION_MS + 100;
    manager.tick(0.02);

    // Reset BB position and verify a single fresh hit applies exact 200ms stun
    placePlayer(manager, code, fr.data.playerId, 560, 620);
    placePlayer(manager, code, bb.data.playerId, 610, 620);
    hitEvents.length = 0;

    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    let hitAt = 0;
    for (let i = 0; i < 12; i++) {
      clock += 20;
      manager.tick(0.02);
      if (hitEvents.length > 0 && hitAt === 0) {
        hitAt = clock;
        break;
      }
    }

    expect(hitEvents.length).toBe(1);
    expect(hitEvents[0].stunDurationMs).toBe(CAKE_STUN_DURATION_MS);
    expect(hitEvents[0].stunDurationMs).toBe(200);
    expect(hitEvents[0].knockbackVelocity.x).toBeGreaterThan(0);
    expect(
      Math.hypot(hitEvents[0].knockbackVelocity.x, hitEvents[0].knockbackVelocity.y),
    ).toBeLessThanOrEqual(CAKE_KNOCKBACK_MAX_VELOCITY + 0.01);

    const bbSnapDuringStun = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnapDuringStun.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(true);

    // Normal input during stun is ignored (no normal movement control)
    const xBeforeInput = bbSnapDuringStun.position.x;
    manager.enqueueInput('s-bb', { seq: 1, moveX: -1, moveY: 0, dt: 0.03, timestamp: clock });
    clock += 50;
    manager.tick(0.05);
    const bbAfterStunnedInput = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    // Knockback pushes right (+X); moving left (-X) must not pull BB back during stun
    expect(bbAfterStunnedInput.position.x).toBeGreaterThanOrEqual(xBeforeInput);

    // After exact 200ms expires, stun clears and normal movement resumes
    clock = hitAt + CAKE_STUN_DURATION_MS + 10;
    manager.tick(0.03);
    const bbAfterExpiry = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbAfterExpiry.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(false);

    // Wall clamping during heavy knockback near east wall
    placePlayer(manager, code, fr.data.playerId, PLAYABLE_BOUNDS.maxX - 90, 620);
    placePlayer(manager, code, bb.data.playerId, PLAYABLE_BOUNDS.maxX - 30, 620);
    clock += COOLDOWN_THROW_MS + 50;
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    for (let i = 0; i < 20; i++) {
      clock += 33;
      manager.tick(1 / 30);
    }
    const bbClamped = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbClamped.position.x).toBeLessThanOrEqual(PLAYABLE_BOUNDS.maxX - PLAYER_COLLIDER_RADIUS + 0.01);

    // Self-hit prevented: lone thrower never gets stunned
    placePlayer(manager, code, fr.data.playerId, 700, 700);
    placePlayer(manager, code, bb.data.playerId, 1400, 820);
    clock += COOLDOWN_THROW_MS + 50;
    expect(manager.throwCakeBall('s-fr', 0, 1).ok).toBe(true);
    for (let i = 0; i < 10; i++) {
      clock += 33;
      manager.tick(1 / 30);
    }
    const frSelf = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frSelf.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(false);
  });

  it('pops balloons with cake balls atomically and discovers/delivers the hidden golden key', () => {
    let clock = 2_500_000;
    const poppedEvents: Array<{ balloonId: string; containedKey: boolean }> = [];
    const manager = createManager({
      now: () => clock,
      forcedKeyBalloonIndex: 0,
      onBalloonPopped: (_code, evt) =>
        poppedEvents.push({ balloonId: evt.balloonId, containedKey: evt.containedKey }),
    });

    const fr = manager.createRoom('s-fr', 'Sam', 'friend');
    if (!fr.ok) throw new Error('create failed');
    const code = fr.data.roomCode;
    const targetBalloon = fr.data.snapshot.balloons.items[0];

    // Stand west of balloon and shoot east directly into it
    placePlayer(manager, code, fr.data.playerId, targetBalloon.position.x - 90, targetBalloon.position.y - 12);
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    for (let i = 0; i < 15; i++) {
      clock += 30;
      manager.tick(0.03);
    }

    expect(poppedEvents).toHaveLength(1);
    expect(poppedEvents[0].balloonId).toBe(targetBalloon.id);
    expect(poppedEvents[0].containedKey).toBe(true);

    // Balloon stays popped only once and key is pending for Birthday Boy
    const afterSnap = manager.getRoomSnapshot(code)!;
    expect(afterSnap.balloons.items[0].popped).toBe(true);
    expect(afterSnap.balloons.keyDiscovered).toBe(true);
    expect(afterSnap.balloons.keyPendingForBirthdayBoy).toBe(true);

    // Late-joining Birthday Boy automatically receives the key
    const bb = manager.joinRoom('s-bb', code, 'Kunnu', 'birthday_boy');
    expect(bb.ok).toBe(true);
    if (!bb.ok) return;
    const bbSnap = bb.data.snapshot.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY)).toBe(true);
  });

  it('controls shared TV with proximity validation and rejects arbitrary external URLs', () => {
    let clock = 3_000_000;
    const manager = createManager({ now: () => clock });
    const fr = manager.createRoom('s-fr', 'Sam', 'friend');
    if (!fr.ok) throw new Error('create failed');
    const code = fr.data.roomCode;

    // Out of range rejected
    placePlayer(manager, code, fr.data.playerId, 1400, 820);
    expect(manager.controlTv('s-fr', 'toggle_power').ok).toBe(false);

    // Move to TV zone
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.tv_area.center.x, PARTY_ZONES.tv_area.center.y);
    const on = manager.controlTv('s-fr', 'power_on');
    expect(on.ok).toBe(true);
    if (on.ok) expect(on.data.isOn).toBe(true);

    clock += 300;
    const off = manager.controlTv('s-fr', 'power_off');
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.data.isOn).toBe(false);

    // Unknown image ID rejected server-side
    clock += 300;
    expect(manager.controlTv('s-fr', 'select', undefined, 'evil_custom_image').ok).toBe(false);

    // Arbitrary external URL rejected at Zod boundary
    expect(
      tvControlPayloadSchema.safeParse({
        action: 'select',
        imageId: 'https://evil.example/pic.png',
      }).success,
    ).toBe(false);
  });

  it('controls windows, fireplace, and candles with proximity checks to reach complete darkness', () => {
    let clock = 4_000_000;
    const ambianceEvents: string[] = [];
    const manager = createManager({
      now: () => clock,
      onEvent: (_code, event) => {
        if (event.type === 'ambiance:updated') {
          ambianceEvents.push(`${event.action}:${event.candleTarget ?? event.windowIndex ?? 'all'}=${event.value}`);
        }
      },
    });

    const host = manager.createRoom('s-amb', 'Kunnu', 'birthday_boy');
    if (!host.ok) throw new Error('create failed');
    const code = host.data.roomCode;
    const pid = host.data.playerId;

    // Far away -> rejected for window, fireplace, candles
    placePlayer(manager, code, pid, 1300, 820);
    expect(manager.controlAmbiance('s-amb', 'toggle_window', { windowIndex: 0 }).ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_fireplace').ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'banquet' }).ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'cake' }).ok).toBe(false);

    // Switch to natural lighting mode at DJ corner
    placePlayer(manager, code, pid, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    expect(manager.controlDj('s-amb', 'set_lighting', undefined, undefined, 'natural').ok).toBe(true);

    // Close window 0 near DJ, then close all windows
    const win0 = getWindowAnchor(0)!;
    placePlayer(manager, code, pid, win0.x, win0.y + 80);
    clock += 300;
    const w0 = manager.controlAmbiance('s-amb', 'toggle_window', { windowIndex: 0 });
    expect(w0.ok).toBe(true);
    if (w0.ok) expect(w0.data.windowsClosed[0]).toBe(true);

    clock += 300;
    const allClosed = manager.controlAmbiance('s-amb', 'set_all_windows', { closed: true });
    expect(allClosed.ok).toBe(true);
    if (allClosed.ok) expect(allClosed.data.windowsClosed).toEqual([true, true, true, true]);

    // Put out fireplace and blow out mantle candles
    const fp = getFireplaceAnchor();
    placePlayer(manager, code, pid, fp.x, fp.y + 60);
    clock += 300;
    const fpOff = manager.controlAmbiance('s-amb', 'toggle_fireplace');
    expect(fpOff.ok).toBe(true);
    if (fpOff.ok) expect(fpOff.data.fireplaceLit).toBe(false);

    clock += 300;
    const mantleOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'mantle' });
    expect(mantleOff.ok).toBe(true);
    if (mantleOff.ok) expect(mantleOff.data.mantleCandlesLit).toBe(false);

    // Blow out banquet candles
    const bq = getBanquetCandleAnchors()[0];
    placePlayer(manager, code, pid, bq.x, bq.y + 60);
    clock += 300;
    const bqOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'banquet' });
    expect(bqOff.ok).toBe(true);
    if (bqOff.ok) expect(bqOff.data.banquetCandlesLit).toBe(false);

    // Not complete darkness yet because cake candles are still lit
    const beforeCakeSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        beforeCakeSnap.dj.lightingMode,
        beforeCakeSnap.ambiance,
        beforeCakeSnap.cake.isCut,
        beforeCakeSnap.tv.isOn,
      ),
    ).toBe(false);

    // Blow out cake candles -> complete darkness!
    placePlayer(manager, code, pid, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    clock += 300;
    const cakeOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'cake' });
    expect(cakeOff.ok).toBe(true);
    if (cakeOff.ok) expect(cakeOff.data.cakeCandlesLit).toBe(false);

    const darkSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        darkSnap.dj.lightingMode,
        darkSnap.ambiance,
        darkSnap.cake.isCut,
        darkSnap.tv.isOn,
      ),
    ).toBe(true);

    // Relight fireplace breaks complete darkness
    placePlayer(manager, code, pid, fp.x, fp.y + 60);
    clock += 300;
    const fpOn = manager.controlAmbiance('s-amb', 'toggle_fireplace');
    expect(fpOn.ok).toBe(true);
    const relitSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        relitSnap.dj.lightingMode,
        relitSnap.ambiance,
        relitSnap.cake.isCut,
        relitSnap.tv.isOn,
      ),
    ).toBe(false);

    expect(ambianceEvents.length).toBe(7);
  });

  it('broadcasts timed dance/clap/jump emotes, keeps couple/group dances opt-in, and supports cancelEmote', () => {
    let clock = 5_000_000;
    const cancelledIds: string[] = [];
    const manager = createManager({
      now: () => clock,
      onEmoteCancelled: (_code, evt) => cancelledIds.push(evt.playerId),
    });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const f1 = manager.joinRoom('s-f1', code, 'Sam', 'friend');
    const f2 = manager.joinRoom('s-f2', code, 'Maya', 'friend');
    if (!f1.ok || !f2.ok) throw new Error('join failed');

    // Solo timed emotes return exact requested durations
    const wiggle = manager.sendEmote('s-bb', 'dance_wiggle');
    expect(wiggle.ok && wiggle.data.durationMs).toBe(4000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const chicken = manager.sendEmote('s-bb', 'dance_chicken');
    expect(chicken.ok && chicken.data.durationMs).toBe(5000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const disco = manager.sendEmote('s-bb', 'dance_disco');
    expect(disco.ok && disco.data.durationMs).toBe(10000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const clap = manager.sendEmote('s-bb', 'clap');
    expect(clap.ok && clap.data.durationMs).toBe(6000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const jump = manager.sendEmote('s-bb', 'jump');
    expect(jump.ok && jump.data.durationMs).toBe(5000);

    // Couple dance starts strictly with the initiator (friends do NOT auto-start dancing)
    placePlayer(manager, code, bb.data.playerId, 600, 600);
    placePlayer(manager, code, f1.data.playerId, 680, 600);
    placePlayer(manager, code, f2.data.playerId, 1200, 600);
    clock += COOLDOWN_EMOTE_MS + 50;
    const waltz = manager.sendEmote('s-bb', 'couple_waltz');
    expect(waltz.ok).toBe(true);
    if (!waltz.ok) return;
    expect(waltz.data.participantIds).toEqual([bb.data.playerId]);
    expect(waltz.data.groupId).toBeTruthy();

    // f1 opts in explicitly by groupId -> now 2 dancers
    clock += COOLDOWN_EMOTE_MS + 50;
    const f1JoinWaltz = manager.sendEmote('s-f1', 'couple_waltz', undefined, waltz.data.groupId);
    expect(f1JoinWaltz.ok).toBe(true);
    if (f1JoinWaltz.ok) {
      expect(f1JoinWaltz.data.participantIds).toEqual([bb.data.playerId, f1.data.playerId]);
    }

    // 3rd player joining full couple dance is rejected
    clock += COOLDOWN_EMOTE_MS + 50;
    const thirdJoin = manager.sendEmote('s-f2', 'couple_waltz', undefined, waltz.data.groupId);
    expect(thirdJoin.ok).toBe(false);

    // Group dance also starts opt-in with only the initiator
    clock += COOLDOWN_EMOTE_MS + 50;
    const conga = manager.sendEmote('s-bb', 'group_conga');
    expect(conga.ok).toBe(true);
    if (!conga.ok) return;
    expect(conga.data.durationMs).toBe(10000);
    expect(conga.data.participantIds).toEqual([bb.data.playerId]);

    // f1 & f2 opt in explicitly by groupId
    clock += COOLDOWN_EMOTE_MS + 50;
    const f1JoinConga = manager.sendEmote('s-f1', 'group_conga', undefined, conga.data.groupId);
    expect(f1JoinConga.ok).toBe(true);
    clock += COOLDOWN_EMOTE_MS + 50;
    const f2Join = manager.sendEmote('s-f2', 'group_conga', undefined, conga.data.groupId);
    expect(f2Join.ok).toBe(true);
    if (f2Join.ok) {
      expect(f2Join.data.participantIds).toEqual([
        bb.data.playerId,
        f1.data.playerId,
        f2.data.playerId,
      ]);
    }

    // Cancelling dance detaches player and broadcasts cancellation
    const cancelled = manager.cancelEmote('s-f1');
    expect(cancelled.ok).toBe(true);
    if (cancelled.ok) expect(cancelled.data.cancelled).toBe(true);
    expect(cancelledIds).toEqual([f1.data.playerId]);
  });

  it('supports wall fridge with infinite fresh cakes that renew the cake and relight cake & banquet candles', () => {
    let clock = 6_000_000;
    const manager = createManager({ now: () => clock, forcedKeyBalloonIndex: 0 });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join fr failed');

    // Unlock and cut the initial cake, then blow out banquet & cake candles
    const keyBalloon = bb.data.snapshot.balloons.items[0];
    placePlayer(manager, code, fr.data.playerId, keyBalloon.position.x, keyBalloon.position.y);
    expect(manager.popBalloon('s-fr', keyBalloon.id).ok).toBe(true);
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    expect(manager.unlockCake('s-bb').ok).toBe(true);
    clock += 400;
    expect(manager.cutCake('s-bb').ok).toBe(true);
    const bq = getBanquetCandleAnchors()[0];
    placePlayer(manager, code, fr.data.playerId, bq.x, bq.y + 60);
    clock += 400;
    expect(manager.controlAmbiance('s-fr', 'toggle_candles', { candleTarget: 'banquet' }).ok).toBe(true);

    // Out-of-range fridge interactions rejected
    placePlayer(manager, code, fr.data.playerId, 300, 700);
    expect(manager.controlAmbiance('s-fr', 'toggle_fridge').ok).toBe(false);
    expect(manager.controlAmbiance('s-fr', 'take_fridge_cake').ok).toBe(false);

    // Move to the wall fridge near the dining table
    const fridge = getFridgeAnchor();
    placePlayer(manager, code, fr.data.playerId, fridge.x, fridge.y + 40);
    placePlayer(manager, code, bb.data.playerId, fridge.x - 16, fridge.y + 40);

    // Cannot take a cake while fridge is closed
    clock += 400;
    expect(manager.controlAmbiance('s-fr', 'take_fridge_cake').ok).toBe(false);

    // Open fridge -> take fresh cake (infinite: BB can also take one!) -> close fridge
    clock += 400;
    const opened = manager.controlAmbiance('s-fr', 'toggle_fridge');
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(opened.data.fridgeIsOpen).toBe(true);

    clock += 400;
    expect(manager.controlAmbiance('s-fr', 'take_fridge_cake').ok).toBe(true);
    clock += 400;
    expect(manager.controlAmbiance('s-bb', 'take_fridge_cake').ok).toBe(true);

    const frSnap = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frSnap.inventory.items.some((i) => i.itemType === ITEM_TYPE_FRESH_CAKE)).toBe(true);

    clock += 400;
    const closed = manager.controlAmbiance('s-fr', 'toggle_fridge');
    expect(closed.ok).toBe(true);
    if (closed.ok) expect(closed.data.fridgeIsOpen).toBe(false);

    // Cannot place a fresh cake while slices are still on the table
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    clock += 400;
    expect(isCakeTableOccupied(manager.getRoomSnapshot(code)!.cake)).toBe(true);
    const blockedPlace = manager.controlAmbiance('s-fr', 'place_fresh_cake');
    expect(blockedPlace.ok).toBe(false);

    // BB still holds a fresh cake taken earlier, so throwing once throws whole_cake first
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    clock += COOLDOWN_THROW_MS + 100;
    const thrownFirstWhole = manager.throwCakeBall('s-bb', 0, 1);
    expect(thrownFirstWhole.ok).toBe(true);
    if (thrownFirstWhole.ok) expect(thrownFirstWhole.data.kind).toBe('whole_cake');

    // Clear all 4 available slices (pick up & throw) so the table is free
    for (let i = 0; i < CAKE_SLICE_COUNT; i++) {
      clock += 400;
      const picked = manager.pickupCakeSlice('s-bb');
      expect(picked.ok).toBe(true);
      clock += COOLDOWN_THROW_MS + 100;
      const thrown = manager.throwCakeBall('s-bb', 0, 1);
      expect(thrown.ok).toBe(true);
      if (thrown.ok) expect(thrown.data.kind).toBe('cake_slice');
    }
    expect(isCakeTableOccupied(manager.getRoomSnapshot(code)!.cake)).toBe(false);

    // Place fresh cake on the cleared cake table -> renews uncut unlocked cake & relights both cake + banquet candles
    clock += 400;
    const placed = manager.controlAmbiance('s-fr', 'place_fresh_cake');
    expect(placed.ok).toBe(true);
    if (placed.ok) {
      expect(placed.data.cakeCandlesLit).toBe(true);
      expect(placed.data.banquetCandlesLit).toBe(true);
    }
    const afterSnap = manager.getRoomSnapshot(code)!;
    expect(afterSnap.cake.isCut).toBe(false);
    expect(afterSnap.cake.lockState).toBe('unlocked');
    expect(afterSnap.cake.slices).toHaveLength(0);
    const frAfter = afterSnap.players.find((p) => p.id === fr.data.playerId)!;
    expect(frAfter.inventory.items.some((i) => i.itemType === ITEM_TYPE_FRESH_CAKE)).toBe(false);
  });

  it('throws held whole cake and cake slice leaving floor splats and smearing hit players', () => {
    let clock = 7_000_000;
    const splats: string[] = [];
    const manager = createManager({
      now: () => clock,
      onCakeSplat: (_code, splat) => splats.push(splat.kind),
    });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join fr failed');

    // Take a fresh cake from the fridge
    const fridge = getFridgeAnchor();
    placePlayer(manager, code, fr.data.playerId, fridge.x, fridge.y + 40);
    expect(manager.controlAmbiance('s-fr', 'toggle_fridge').ok).toBe(true);
    clock += 400;
    expect(manager.controlAmbiance('s-fr', 'take_fridge_cake').ok).toBe(true);

    // Throw whole cake into the open floor (aim toward bottom wall/open room)
    placePlayer(manager, code, fr.data.playerId, 400, 620);
    placePlayer(manager, code, bb.data.playerId, 1100, 700);
    clock += COOLDOWN_THROW_MS + 100;
    const thrownCake = manager.throwCakeBall('s-fr', 1, 0);
    expect(thrownCake.ok).toBe(true);
    if (thrownCake.ok) expect(thrownCake.data.kind).toBe('whole_cake');

    // Fresh cake was consumed from inventory
    const afterThrow = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(afterThrow.inventory.items.some((i) => i.itemType === ITEM_TYPE_FRESH_CAKE)).toBe(false);

    // Step simulation until the whole cake splashes on floor/furniture/wall
    for (let i = 0; i < 40; i++) {
      clock += 50;
      manager.tick(0.05);
    }
    expect(splats.includes('whole_cake')).toBe(true);
    expect((manager.getRoomSnapshot(code)!.floorSplats ?? []).length).toBeGreaterThan(0);

    // Take another whole cake and hit Birthday Boy directly -> applies frosting smear!
    placePlayer(manager, code, fr.data.playerId, fridge.x, fridge.y + 40);
    clock += 400;
    expect(manager.controlAmbiance('s-fr', 'take_fridge_cake').ok).toBe(true);
    placePlayer(manager, code, fr.data.playerId, 500, 640);
    placePlayer(manager, code, bb.data.playerId, 570, 640);
    clock += COOLDOWN_THROW_MS + 100;
    const hitThrow = manager.throwCakeBall('s-fr', 1, 0);
    expect(hitThrow.ok).toBe(true);
    if (hitThrow.ok) expect(hitThrow.data.kind).toBe('whole_cake');
    for (let i = 0; i < 15; i++) {
      clock += 33;
      manager.tick(0.033);
    }
    const bbAfter = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbAfter.statusEffects.some((e) => e.effectType === EFFECT_CAKE_SMEARED)).toBe(true);
  });

  it('chills the room after the fridge is left open for 20 seconds and warms up when closed', () => {
    let clock = 8_000_000;
    const chillEvents: boolean[] = [];
    const manager = createManager({
      now: () => clock,
      onEvent: (_code, evt) => {
        if (evt.type === 'fridge:chill') {
          chillEvents.push(evt.active);
        }
      },
    });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;

    const fridge = getFridgeAnchor();
    placePlayer(manager, code, bb.data.playerId, fridge.x, fridge.y + 40);
    expect(manager.controlAmbiance('s-bb', 'toggle_fridge').ok).toBe(true);

    // At 10s open: not chilled yet
    clock += 10_000;
    manager.tick(0.033);
    expect(manager.getRoomSnapshot(code)!.ambiance.fridgeChillActive).toBe(false);
    expect(manager.getRoomSnapshot(code)!.ambiance.chillIntensity).toBe(0);

    // At 20s open: chill activates!
    clock += FRIDGE_CHILL_DELAY_MS - 10_000;
    manager.tick(0.033);
    expect(manager.getRoomSnapshot(code)!.ambiance.fridgeChillActive).toBe(true);
    expect(manager.getRoomSnapshot(code)!.ambiance.chillIntensity ?? 0).toBeGreaterThan(0);
    expect(chillEvents).toEqual([true]);

    // Closing fridge resets chill state cleanly
    clock += 400;
    expect(manager.controlAmbiance('s-bb', 'toggle_fridge').ok).toBe(true);
    manager.tick(0.033);
    expect(manager.getRoomSnapshot(code)!.ambiance.fridgeChillActive).toBe(false);
    expect(manager.getRoomSnapshot(code)!.ambiance.chillIntensity).toBe(0);
  });

  it('allows sitting on every chair and sofa seat, blocks double occupancy, and auto-stands on move', () => {
    let clock = 9_000_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join fr failed');

    const seats = getRoomSeats();
    expect(seats.length).toBeGreaterThanOrEqual(16);
    const sofaSeat = seats.find((s) => s.label === 'Sofa')!;
    const chairSeat = seats.find((s) => s.label === 'Chair')!;
    expect(sofaSeat).toBeTruthy();
    expect(chairSeat).toBeTruthy();

    // Sit on sofa seat
    placePlayer(manager, code, bb.data.playerId, sofaSeat.position.x, sofaSeat.position.y + 40);
    const sat = manager.toggleSeat('s-bb', sofaSeat.id);
    expect(sat.ok).toBe(true);
    if (sat.ok) expect(sat.data.seatId).toBe(sofaSeat.id);

    // Second player cannot occupy the exact same seat
    placePlayer(manager, code, fr.data.playerId, sofaSeat.position.x, sofaSeat.position.y + 45);
    const doubleSit = manager.toggleSeat('s-fr', sofaSeat.id);
    expect(doubleSit.ok).toBe(false);

    // Explicit toggleSeat stands up to exitPosition
    const stood = manager.toggleSeat('s-bb');
    expect(stood.ok).toBe(true);
    if (stood.ok) expect(stood.data.seatId).toBeNull();

    // Sit on dining chair, then send movement input -> auto-stands to exitPosition
    placePlayer(manager, code, fr.data.playerId, chairSeat.position.x, chairSeat.position.y + 30);
    const satChair = manager.toggleSeat('s-fr', chairSeat.id);
    expect(satChair.ok).toBe(true);
    manager.enqueueInput('s-fr', { seq: 1, moveX: 1, moveY: 0, dt: 0.033, timestamp: clock });
    manager.tick(0.033);
    const frSnap = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frSnap.seatId).toBeNull();
    expect(frSnap.isSitting).toBe(false);
  });

  it('fades chilling effect smoothly around the lit fireplace and gives no warmth when unlit', () => {
    const fp = getFireplaceAnchor();
    const nearPos = { x: fp.x, y: fp.y + 40 };
    const midDist = (FIREPLACE_WARMTH_INNER_RADIUS + FIREPLACE_WARMTH_OUTER_RADIUS) * 0.5;
    const midPos = { x: fp.x, y: fp.y + midDist };
    const farPos = { x: fp.x, y: fp.y + FIREPLACE_WARMTH_OUTER_RADIUS + 40 };

    expect(getFireplaceWarmthAt(nearPos, true)).toBe(1);
    expect(getEffectiveChillIntensity(1, nearPos, true)).toBe(0);

    const midWarmth = getFireplaceWarmthAt(midPos, true);
    expect(midWarmth).toBeGreaterThan(0);
    expect(midWarmth).toBeLessThan(1);
    const midChill = getEffectiveChillIntensity(0.8, midPos, true);
    expect(midChill).toBeGreaterThan(0);
    expect(midChill).toBeLessThan(0.8);

    expect(getFireplaceWarmthAt(farPos, true)).toBe(0);
    expect(getEffectiveChillIntensity(0.9, farPos, true)).toBeCloseTo(0.9);

    // Unlit fireplace provides no warmth anywhere
    expect(getFireplaceWarmthAt(nearPos, false)).toBe(0);
    expect(getEffectiveChillIntensity(1, nearPos, false)).toBe(1);
  });

  it('supports teasing slap emote with proximity check and 20s per-target cooldown', () => {
    expect(PARTY_EMOTES).toContain('slap');
    expect(EMOTE_META.slap.category).toBe('tease');
    expect(COOLDOWN_SLAP_MS).toBe(20_000);
    expect(SLAP_SOUND_URL).toBe('/assets/aistudio/freesound_community-hard-slap-46388_4cb085b8.mp3');

    let clock = 8_000_000;
    const broadcasts: Array<{ playerId: string; targetPlayerId?: string; targetName?: string; emote: string }> = [];
    const manager = createManager({
      now: () => clock,
      onEmote: (_code, evt) =>
        broadcasts.push({
          playerId: evt.playerId,
          targetPlayerId: evt.targetPlayerId,
          targetName: evt.targetName,
          emote: evt.emote,
        }),
    });

    const p1 = manager.createRoom('s-p1', 'Aarav', 'friend');
    if (!p1.ok) throw new Error('create failed');
    const code = p1.data.roomCode;
    const p2 = manager.joinRoom('s-p2', code, 'Kunnu', 'birthday_boy');
    if (!p2.ok) throw new Error('join p2 failed');
    const p3 = manager.joinRoom('s-p3', code, 'Riya', 'friend');
    if (!p3.ok) throw new Error('join p3 failed');

    // Out of range -> rejected
    placePlayer(manager, code, p1.data.playerId, 400, 600);
    placePlayer(manager, code, p2.data.playerId, 400 + INTERACTION_RANGE_SLAP + 80, 600);
    placePlayer(manager, code, p3.data.playerId, 1100, 600);
    const tooFar = manager.sendEmote('s-p1', 'slap', 'slap-far');
    expect(tooFar.ok).toBe(false);
    if (!tooFar.ok) expect(tooFar.error.code).toBe('OUT_OF_RANGE');

    // Move next to Kunnu -> slap succeeds and broadcasts target metadata
    placePlayer(manager, code, p2.data.playerId, 460, 600);
    const first = manager.sendEmote('s-p1', 'slap', 'slap-1');
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.data.targetPlayerId).toBe(p2.data.playerId);
      expect(first.data.targetName).toBe('Kunnu');
    }
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatchObject({
      playerId: p1.data.playerId,
      targetPlayerId: p2.data.playerId,
      targetName: 'Kunnu',
      emote: 'slap',
    });

    // Slapping Kunnu again within 20s is blocked with cooldown message mentioning remaining seconds
    clock += 5_000;
    const blocked = manager.sendEmote('s-p1', 'slap', 'slap-2', undefined, p2.data.playerId);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('COOLDOWN');
      expect(blocked.error.message).toContain('15s');
    }

    // Slapping a DIFFERENT player (Riya) is allowed once regular emote cooldown passed
    placePlayer(manager, code, p3.data.playerId, 455, 625);
    const otherTarget = manager.sendEmote('s-p1', 'slap', 'slap-3', undefined, p3.data.playerId);
    expect(otherTarget.ok).toBe(true);
    if (otherTarget.ok) {
      expect(otherTarget.data.targetPlayerId).toBe(p3.data.playerId);
    }

    // Just before 20s elapsed -> still blocked for Kunnu
    clock += 14_999; // 19,999ms since slap-1
    const almostReady = manager.sendEmote('s-p1', 'slap', 'slap-4', undefined, p2.data.playerId);
    expect(almostReady.ok).toBe(false);

    // At 20s elapsed -> slapping Kunnu is allowed again
    clock += 1; // 20,000ms since slap-1
    const readyAgain = manager.sendEmote('s-p1', 'slap', 'slap-5', undefined, p2.data.playerId);
    expect(readyAgain.ok).toBe(true);
    expect(readyAgain.ok && readyAgain.data.targetPlayerId).toBe(p2.data.playerId);
  });
});
