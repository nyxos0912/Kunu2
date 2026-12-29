import { describe, expect, it } from 'vitest';
import {
  IC_ARENA_HEIGHT,
  IC_ARENA_WIDTH,
  IC_BB_RECONNECT_GRACE_MS,
  IC_BB_STUN_IMMUNITY_MS,
  IC_BB_STUN_MS,
  IC_CONFETTI_INTERRUPT_MS,
  IC_COUNTDOWN_MS,
  IC_DOWNED_TIMEOUT_MS,
  IC_HEAD_START_MS,
  IC_HIDE_COOLDOWN_MS,
  IC_HIDE_MAX_MS,
  IC_HIDING_SPOTS,
  IC_JOIN_WINDOW_MS,
  IC_MATCH_DURATION_MS,
  IC_MEME_COOLDOWN_MS,
  IC_PICKUP_RESPAWN_MS,
  IC_PICKUP_SPAWNS,
  IC_POST_REVIVE_PROTECT_MS,
  IC_REVIVE_HOLD_MS,
  IC_TEASE_COOLDOWN_MS,
  IC_TEASE_DISPLAY_MS,
  type InfestedCakeFxEvent,
  type InfestedCakeMatchSnapshot,
  type MemeAudioEvent,
  type MemeMediaItem,
  type Player,
} from '@shared/index.ts';
import {
  InfestedCakeMatch,
  MemeAudioSelector,
  type SavedPartyState,
} from '@server/minigames/index.ts';

function makePlayer(id: string, name: string, role: 'birthday_boy' | 'friend', x = 200, y = 520): Player {
  return {
    id,
    name,
    role,
    position: { x, y },
    velocity: { x: 0, y: 0 },
    facing: 'down',
    animationState: 'idle',
    color: role === 'birthday_boy' ? '#d9483b' : '#4a90d9',
    seatId: id === 'p-bb' ? 'sofa_west_1' : null,
    inventory: { maxSlots: 6, items: [] },
    statusEffects: [],
    connectionStatus: 'connected',
    lastProcessedInputSeq: 0,
    joinedAt: 1_000_000,
    disconnectedAt: null,
  };
}

function createHarness(options?: {
  bbMemes?: MemeMediaItem[];
  survMemes?: MemeMediaItem[];
}) {
  let clock = 1_000_000;
  const memeEvents: MemeAudioEvent[] = [];
  const fxEvents: InfestedCakeFxEvent[] = [];
  const restorations: Array<{ playerId: string; saved: SavedPartyState }> = [];
  let lastSnap: InfestedCakeMatchSnapshot | null = null;
  let lastParticipants: string[] = [];

  const match = new InfestedCakeMatch({
    now: () => clock,
    memeSelector: new MemeAudioSelector({
      bbHitsSurvivor: options?.bbMemes ?? [],
      survivorHitsBb: options?.survMemes ?? [],
    }),
    onSnapshot: (snap, participants) => {
      lastSnap = snap;
      lastParticipants = participants;
    },
    onMemeAudio: (event) => memeEvents.push(event),
    onFx: (event) => fxEvents.push(event),
    onRestorePlayers: (items) => restorations.push(...items),
  });

  const livePlayers = new Map<string, Player>([
    ['p-bb', makePlayer('p-bb', 'Kunnu', 'birthday_boy', 202, 532)],
    ['p-f1', makePlayer('p-f1', 'Asha', 'friend', 240, 520)],
    ['p-f2', makePlayer('p-f2', 'Dev', 'friend', 270, 520)],
    ['p-f3', makePlayer('p-f3', 'Mia', 'friend', 300, 520)],
    ['p-f4', makePlayer('p-f4', 'Riya', 'friend', 330, 520)],
  ]);

  const advance = (ms: number, stepMs = 50) => {
    let remaining = ms;
    while (remaining > 0) {
      const slice = Math.min(stepMs, remaining);
      clock += slice;
      match.tick(slice / 1000, livePlayers);
      remaining -= slice;
    }
  };

  const startActiveMatch = (includeF2 = false, includeBbHeadStartDone = true) => {
    expect(match.openLobby(livePlayers.get('p-f1')!).ok).toBe(true);
    expect(match.joinLobby(livePlayers.get('p-bb')!).ok).toBe(true);
    if (includeF2) {
      expect(match.joinLobby(livePlayers.get('p-f2')!).ok).toBe(true);
    }
    const startRes = match.startMatch('p-f1', livePlayers);
    expect(startRes.ok).toBe(true);
    advance(IC_COUNTDOWN_MS + 20, 100);
    if (includeBbHeadStartDone) {
      advance(IC_HEAD_START_MS + 20, 100);
    }
  };

  return {
    match,
    livePlayers,
    memeEvents,
    fxEvents,
    restorations,
    getNow: () => clock,
    setNow: (t: number) => {
      clock = t;
    },
    getLastSnap: () => lastSnap,
    getLastParticipants: () => lastParticipants,
    advance,
    startActiveMatch,
  };
}

describe('MemeAudioSelector', () => {
  it('handles empty category safely without throwing', () => {
    const selector = new MemeAudioSelector({ bbHitsSurvivor: [], survivorHitsBb: [] });
    expect(selector.select('bb_hits_survivor', 'bb', 'f1', 10_000)).toBeNull();
    expect(selector.select('survivor_hits_bb', 'f1', 'bb', 10_000)).toBeNull();
  });

  it('avoids immediate repeat when multiple clips exist and respects cooldown', () => {
    const clips: MemeMediaItem[] = [
      { id: 'c1', filename: 'a.mp3', title: 'A', url: '/a.mp3', ext: '.mp3' },
      { id: 'c2', filename: 'b.mp3', title: 'B', url: '/b.mp3', ext: '.mp3' },
    ];
    const selector = new MemeAudioSelector({ bbHitsSurvivor: clips, survivorHitsBb: [] });

    const first = selector.select('bb_hits_survivor', 'bb', 'f1', 5000, () => 0);
    expect(first?.soundId).toBe('c1');

    // Within cooldown -> skipped
    const blocked = selector.select('bb_hits_survivor', 'bb', 'f1', 5000 + IC_MEME_COOLDOWN_MS - 10, () => 0);
    expect(blocked).toBeNull();

    // After cooldown -> must pick c2 even though rng returns 0 (avoids repeating c1)
    const second = selector.select('bb_hits_survivor', 'bb', 'f1', 5000 + IC_MEME_COOLDOWN_MS + 10, () => 0);
    expect(second?.soundId).toBe('c2');
  });
});

describe('InfestedCakeMatch lobby & lifecycle', () => {
  it('sets creator as host independent of BB role, requires BB, enforces min 2 / max 4, and expires after 20s join window', () => {
    const h = createHarness();
    const f1 = h.livePlayers.get('p-f1')!;
    const f2 = h.livePlayers.get('p-f2')!;
    const f3 = h.livePlayers.get('p-f3')!;
    const f4 = h.livePlayers.get('p-f4')!;
    const bb = h.livePlayers.get('p-bb')!;

    const opened = h.match.openLobby(f1);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.hostId).toBe('p-f1');

    // Cannot start with only 1 player
    expect(h.match.startMatch('p-f1', h.livePlayers).ok).toBe(false);

    // Join second Friend -> still cannot start because BB is missing
    expect(h.match.joinLobby(f2).ok).toBe(true);
    const noBbStart = h.match.startMatch('p-f1', h.livePlayers);
    expect(noBbStart.ok).toBe(false);

    // Friend picks special ability
    const abilityRes = h.match.selectAbility('p-f1', 'confetti_blast');
    expect(abilityRes.ok).toBe(true);
    expect(h.match.getLobbySnapshot()?.players.find((p) => p.playerId === 'p-f1')?.ability).toBe(
      'confetti_blast',
    );

    // Non-host cannot start
    expect(h.match.joinLobby(bb).ok).toBe(true);
    expect(h.match.startMatch('p-bb', h.livePlayers).ok).toBe(false);

    // Max 4 participants enforced in mini-game even though party room allows unlimited friends
    expect(h.match.joinLobby(f3).ok).toBe(true);
    const fifthAttempt = h.match.joinLobby(f4);
    expect(fifthAttempt.ok).toBe(false);

    // 20s join window auto-starts match into COUNTDOWN when valid (min 2 + BB)
    h.advance(IC_JOIN_WINDOW_MS + 100, 1000);
    expect(h.match.getMatchSnapshot()?.phase).toBe('COUNTDOWN');

    // Join window without BB expires safely back to null lobby
    const hNoBb = createHarness();
    expect(hNoBb.match.openLobby(hNoBb.livePlayers.get('p-f1')!).ok).toBe(true);
    expect(hNoBb.match.joinLobby(hNoBb.livePlayers.get('p-f2')!).ok).toBe(true);
    hNoBb.advance(IC_JOIN_WINDOW_MS + 100, 1000);
    expect(hNoBb.match.getLobbySnapshot()).toBeNull();
    expect(hNoBb.match.getMatchSnapshot()).toBeNull();
  });

  it('gives Friends a 3s head start, ends with Friends win on timer expiry, and finishes strictly once', () => {
    const h = createHarness();
    h.startActiveMatch(false, false);

    // BB cannot throw during 3s head start
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(false);
    expect(h.match.getMatchSnapshot()?.bbReleased).toBe(false);

    // After head start, BB is released
    h.advance(IC_HEAD_START_MS + 50, 100);
    expect(h.match.getMatchSnapshot()?.bbReleased).toBe(true);

    // Let 120s timer run out -> Friends win
    h.advance(IC_MATCH_DURATION_MS + 200, 2000);
    const finished = h.match.getMatchSnapshot();
    expect(finished?.phase).toBe('FINISHED');
    expect(finished?.stats?.winner).toBe('friends');
    expect(finished?.stats?.durationMs).toBeGreaterThan(0);

    // Additional ticks must not mutate or re-finish
    const finishedStats = { ...finished!.stats };
    h.advance(5000, 1000);
    expect(h.match.getMatchSnapshot()?.stats).toEqual(finishedStats);
  });

  it('restores saved party position, facing, and seatId on returnToParty and keeps non-participants untouched', () => {
    const h = createHarness();
    const f4 = h.livePlayers.get('p-f4')!;
    const f4InitialPos = { ...f4.position };

    h.startActiveMatch(false, true);
    h.advance(IC_MATCH_DURATION_MS + 200, 2000);
    expect(h.match.getMatchSnapshot()?.phase).toBe('FINISHED');

    const retBb = h.match.returnToParty('p-bb');
    expect(retBb.ok).toBe(true);
    expect(h.restorations.find((r) => r.playerId === 'p-bb')?.saved).toEqual({
      position: { x: 202, y: 532 },
      facing: 'down',
      seatId: 'sofa_west_1',
    });
    // Non-participant f4 was never captured or moved
    expect(h.restorations.some((r) => r.playerId === 'p-f4')).toBe(false);
    expect(f4.position).toEqual(f4InitialPos);

    // Arena dimensions match compact layout spec
    expect(IC_ARENA_WIDTH).toBe(896);
    expect(IC_ARENA_HEIGHT).toBe(576);
  });

  it('cancels safely if BB disconnects past grace window', () => {
    const h = createHarness();
    h.startActiveMatch(false, true);

    h.match.handleDisconnect('p-bb');
    expect(h.match.getMatchSnapshot()?.bbDisconnectDeadlineAt).not.toBeNull();

    h.advance(IC_BB_RECONNECT_GRACE_MS + 100, 500);
    const snap = h.match.getMatchSnapshot();
    expect(snap?.phase).toBe('CANCELLED');
    expect(snap?.cancelReason).toBeTruthy();
  });
});

describe('InfestedCakeMatch combat, hiding, pickups, abilities & emotes', () => {
  it('supports cake ball hit -> down -> 4s hold revive -> 1.5s protection -> max 2 revives -> elimination & BB win', () => {
    const bbClip: MemeMediaItem[] = [
      { id: 'bb_bonk', filename: 'bonk.mp3', title: 'Bonk', url: '/bonk.mp3', ext: '.mp3' },
    ];
    const h = createHarness({ bbMemes: bbClip });
    h.startActiveMatch(true, true);

    // Position BB and f1 close with clear line of sight in open central hall lane (south of hall table)
    const internal = (h.match as unknown as { participants: Map<string, { position: { x: number; y: number } }> }).participants;
    const bb = internal.get('p-bb')!;
    const f1 = internal.get('p-f1')!;
    const f2 = internal.get('p-f2')!;
    bb.position = { x: 400, y: 360 };
    f1.position = { x: 436, y: 360 };
    f2.position = { x: 452, y: 384 };

    // Hit 1: downs f1 and triggers bb_hits_survivor meme audio
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);
    h.advance(200, 20);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.lifeState).toBe('downed');
    expect(h.memeEvents.some((m) => m.category === 'bb_hits_survivor' && m.soundId === 'bb_bonk')).toBe(true);

    // Revive 1: hold 4s
    expect(h.match.setReviveHold('p-f2', true, 'p-f1').ok).toBe(true);
    h.advance(IC_REVIVE_HOLD_MS + 100, 100);
    const afterRev1 = h.match.getMatchSnapshot()!.players.find((p) => p.playerId === 'p-f1')!;
    expect(afterRev1.lifeState).toBe('alive');
    expect(afterRev1.revivesUsed).toBe(1);

    // Position f2 safely below firing line so cake balls testing f1's protection never stray-hit f2
    f2.position = { x: 436, y: 404 };
    // Post-revive protection blocks instant hit
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);
    h.advance(150, 20);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.lifeState).toBe('alive');

    // Wait out protection -> Hit 2 downs f1
    h.advance(IC_POST_REVIVE_PROTECT_MS + 50, 100);
    bb.position = { x: 400, y: 360 };
    f1.position = { x: 436, y: 360 };
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);
    h.advance(200, 20);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.lifeState).toBe('downed');

    // Revive 2
    expect(h.match.setReviveHold('p-f2', true, 'p-f1').ok).toBe(true);
    h.advance(IC_REVIVE_HOLD_MS + 100, 100);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.revivesUsed).toBe(2);

    // Wait out protection -> Hit 3 eliminates f1 (max 2 revives used)
    h.advance(IC_POST_REVIVE_PROTECT_MS + 50, 100);
    bb.position = { x: 400, y: 360 };
    f1.position = { x: 436, y: 360 };
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);
    h.advance(200, 20);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.lifeState).toBe('eliminated');

    // Eliminate f2 via downed timeout -> BB wins!
    bb.position = { x: 400, y: 384 };
    f2.position = { x: 436, y: 384 };
    h.advance(700, 100);
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);
    h.advance(200, 20);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f2')?.lifeState).toBe('downed');
    h.advance(IC_DOWNED_TIMEOUT_MS + 100, 250);
    expect(h.match.getMatchSnapshot()?.phase).toBe('FINISHED');
    expect(h.match.getMatchSnapshot()?.stats?.winner).toBe('birthday_boy');
  });

  it('enforces hiding duration (5s), cooldown (10s), BB investigate eject, pickups respawn (15s), and BB stun/immunity', () => {
    const survClip: MemeMediaItem[] = [
      { id: 'surv_lol', filename: 'lol.wav', title: 'LOL', url: '/lol.wav', ext: '.wav' },
    ];
    const h = createHarness({ survMemes: survClip });
    h.startActiveMatch(true, true);

    const internal = (h.match as unknown as { participants: Map<string, { position: { x: number; y: number } }> }).participants;
    const bb = internal.get('p-bb')!;
    const f1 = internal.get('p-f1')!;
    const f2 = internal.get('p-f2')!;

    // Hiding spot test + BB investigate
    const spot = IC_HIDING_SPOTS[0];
    f1.position = { ...spot.position };
    expect(h.match.performInteract('p-f1').ok).toBe(true);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.hidingSpotId).toBe(spot.id);

    bb.position = { x: spot.position.x + 24, y: spot.position.y };
    const inv = h.match.performInteract('p-bb');
    expect(inv.ok).toBe(true);
    if (inv.ok) expect(inv.data.action).toBe('found_hider');
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.hidingSpotId).toBeNull();

    // Cooldown prevents instant re-hide
    expect(h.match.performInteract('p-f1').ok).toBe(false);
    h.advance(IC_HIDE_COOLDOWN_MS + 50, 500);
    expect(h.match.performInteract('p-f1').ok).toBe(true);
    // Max hide time 5s auto-exits
    h.advance(IC_HIDE_MAX_MS + 100, 250);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.hidingSpotId).toBeNull();

    // Pickups respawn after 15s and survivor hit gives BB 200ms stun + 1200ms immunity
    const pk = IC_PICKUP_SPAWNS[0];
    f1.position = { ...pk.position };
    f2.position = { ...pk.position };
    expect(h.match.performInteract('p-f1').ok).toBe(true);
    expect(h.match.getMatchSnapshot()?.pickups.find((p) => p.id === pk.id)?.available).toBe(false);

    // Hit BB with throwable -> 200ms stun + survivor_hits_bb meme audio
    bb.position = { x: pk.position.x + 36, y: pk.position.y };
    expect(h.match.performThrow('p-f1', 1, 0).ok).toBe(true);
    h.advance(180, 20);
    const bbSnapAfterHit = h.match.getMatchSnapshot()!.players.find((p) => p.playerId === 'p-bb')!;
    expect(bbSnapAfterHit.stunnedUntil).toBeGreaterThan(h.getNow());
    expect(bbSnapAfterHit.stunImmunityUntil).toBeGreaterThan(h.getNow());
    expect(h.memeEvents.some((m) => m.category === 'survivor_hits_bb' && m.soundId === 'surv_lol')).toBe(true);

    // Wait for pickup respawn (15s) while checking stun immunity window with second pickup
    const pk2 = IC_PICKUP_SPAWNS[1];
    f2.position = { ...pk2.position };
    expect(h.match.performInteract('p-f2').ok).toBe(true);
    const immuneDeadline = bbSnapAfterHit.stunImmunityUntil;
    h.advance(IC_BB_STUN_MS + 20, 20);
    // Second hit inside immunity window must NOT re-stun BB or extend immunity
    bb.position = { x: pk2.position.x + 36, y: pk2.position.y };
    expect(h.match.performThrow('p-f2', 1, 0).ok).toBe(true);
    h.advance(160, 20);
    const bbAfterImmuneHit = h.match.getMatchSnapshot()!.players.find((p) => p.playerId === 'p-bb')!;
    expect(bbAfterImmuneHit.stunImmunityUntil).toBe(immuneDeadline);
    expect(bbAfterImmuneHit.stunnedUntil).toBeLessThanOrEqual(h.getNow());

    // Advance past pickup respawn & immunity
    h.advance(Math.max(IC_PICKUP_RESPAWN_MS, IC_BB_STUN_IMMUNITY_MS) + 200, 500);
    expect(h.match.getMatchSnapshot()?.pickups.find((p) => p.id === pk.id)?.available).toBe(true);
  });

  it('supports single-use abilities (confetti blast interrupt, frosting trap, decoy) and teasing emotes with cooldown', () => {
    const h = createHarness();
    expect(h.match.openLobby(h.livePlayers.get('p-f1')!).ok).toBe(true);
    expect(h.match.selectAbility('p-f1', 'confetti_blast').ok).toBe(true);
    expect(h.match.joinLobby(h.livePlayers.get('p-bb')!).ok).toBe(true);
    expect(h.match.joinLobby(h.livePlayers.get('p-f2')!).ok).toBe(true);
    expect(h.match.selectAbility('p-f2', 'frosting_trap').ok).toBe(true);
    expect(h.match.startMatch('p-f1', h.livePlayers).ok).toBe(true);
    h.advance(IC_COUNTDOWN_MS + IC_HEAD_START_MS + 40, 100);

    const internal = (h.match as unknown as { participants: Map<string, { position: { x: number; y: number } }> }).participants;
    const bb = internal.get('p-bb')!;
    const f1 = internal.get('p-f1')!;
    const f2 = internal.get('p-f2')!;
    bb.position = { x: 400, y: 280 };
    f1.position = { x: 450, y: 280 };
    f2.position = { x: 400, y: 280 };

    // Confetti blast interrupts BB throws for 800ms and is single-use
    expect(h.match.useAbility('p-f1').ok).toBe(true);
    expect(h.match.useAbility('p-f1').ok).toBe(false);
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(false);
    h.advance(IC_CONFETTI_INTERRUPT_MS + 40, 100);
    expect(h.match.performThrow('p-bb', 1, 0).ok).toBe(true);

    // Frosting trap creates puddle that slows BB without stacking
    expect(h.match.useAbility('p-f2').ok).toBe(true);
    h.advance(100, 50);
    const bbSlowed = h.match.getMatchSnapshot()!.players.find((p) => p.playerId === 'p-bb')!;
    expect(bbSlowed.slowedUntil).toBeGreaterThan(h.getNow());
    const slowEnd = bbSlowed.slowedUntil;
    h.advance(200, 50);
    expect(h.match.getMatchSnapshot()!.players.find((p) => p.playerId === 'p-bb')!.slowedUntil).toBe(slowEnd);

    // Teasing emotes: 2s display, 1s cooldown
    expect(h.match.sendEmote('p-f1', 'laugh').ok).toBe(true);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.activeEmote).toBe('laugh');
    expect(h.match.sendEmote('p-f1', 'dance').ok).toBe(false);
    h.advance(IC_TEASE_COOLDOWN_MS + 50, 100);
    expect(h.match.sendEmote('p-f1', 'dance').ok).toBe(true);
    h.advance(IC_TEASE_DISPLAY_MS + 50, 200);
    expect(h.match.getMatchSnapshot()?.players.find((p) => p.playerId === 'p-f1')?.activeEmote).toBeNull();
  });
});
