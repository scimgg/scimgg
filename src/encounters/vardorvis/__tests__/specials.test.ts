import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { AXE_WAVE_INTERVAL_TICKS } from '../../../npcs/vardorvis/axe';
import { getVardorvisState, setVardorvisNextSwing, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import type { Coordinate } from '../../../types/simulation';
import { BESIDE_BOSS_TILE, isInnerFloorTile } from '../arena';
import { toLocal, VARDORVIS_NPC_IDS } from '../constants';
import { ATTACKS_BEFORE_DASH, ENRAGE_BELOW_HP, pickSpecial } from '../specials';
import { DASH_CLIP, SPIKE_DELAY_TICKS, SPIKE_SPOTANIMS } from '../spikes';
import { STRANGLE_CLIPS, STRANGLE_HIDDEN_SWING_TICKS } from '../strangle';
import { VardorvisEncounter } from '../VardorvisEncounter';
import {
  VARDORVIS_AXE_WAVES,
  VARDORVIS_DASH_ATTACKS,
  VARDORVIS_DASHES,
  VARDORVIS_MELEE_SWINGS,
  VARDORVIS_SPIKES,
  VARDORVIS_STRANGLES,
} from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const ATTEMPTS = ['A1', 'A2'] as const;

/** His recorded attacks other than dashes: melee swings, Strangle entangles and the hidden swing 3 ticks after each. */
function recordedAttacks(attempt: 'A1' | 'A2'): number[] {
  const strangles = VARDORVIS_STRANGLES[attempt].flatMap(({ animTick }) => [
    animTick,
    animTick + STRANGLE_HIDDEN_SWING_TICKS,
  ]);
  return [...VARDORVIS_MELEE_SWINGS[attempt], ...strangles].sort((a, b) => a - b);
}

/** Attacks between consecutive recorded dash attacks, and before the first one from his first swing. */
function recordedRuns(attempt: 'A1' | 'A2'): number[] {
  const attacks = recordedAttacks(attempt);
  const dashes = VARDORVIS_DASH_ATTACKS[attempt].map(({ tick }) => tick);
  return dashes.map(
    (tick, i) => attacks.filter((attack) => attack < tick && (i === 0 || attack > dashes[i - 1])).length,
  );
}

/** The share of his recorded attack slots (attacks plus dash attacks) from his first swing to his last dash attack that were dash attacks. */
function recordedDashShare(attempt: 'A1' | 'A2'): number {
  const dashes = VARDORVIS_DASH_ATTACKS[attempt];
  const last = dashes[dashes.length - 1].tick;
  const attacks = recordedAttacks(attempt).filter((tick) => tick < last).length;
  return dashes.length / (attacks + dashes.length);
}

describe('Special picker: recorded facts', () => {
  it('dashed after exactly 5 attacks in 16 of the 17 recorded dash attacks, counting the Strangle swings', () => {
    const runs = ATTEMPTS.flatMap(recordedRuns);
    expect(runs.length).toBe(17);
    // A1 208 came after 6 (A1 176 to 203), the one exception; the first of each attempt after his first 5 swings.
    expect(runs.filter((run) => run === ATTACKS_BEFORE_DASH).length).toBe(16);
    expect(runs.filter((run) => run !== ATTACKS_BEFORE_DASH)).toEqual([6]);
  });
});

describe('Special picker', () => {
  it('dashes on the attack slot after 5 attacks when it starts with the player in reach, unless his Strangle pose holds him', () => {
    const state = { strangleDue: false, posed: false, inReach: true };
    for (let attacks = 0; attacks < ATTACKS_BEFORE_DASH; attacks++) {
      expect(pickSpecial({ ...state, attacksSinceDash: attacks })).toBe('melee');
      expect(pickSpecial({ ...state, attacksSinceDash: attacks, strangleDue: true })).toBe('strangle');
    }
    expect(pickSpecial({ ...state, attacksSinceDash: ATTACKS_BEFORE_DASH })).toBe('dash');
    // A Strangle that is due takes the slot first; the dash waits for the first slot after his Strangle pose.
    expect(pickSpecial({ ...state, attacksSinceDash: ATTACKS_BEFORE_DASH, strangleDue: true })).toBe('strangle');
    expect(pickSpecial({ ...state, attacksSinceDash: ATTACKS_BEFORE_DASH + 1, posed: true })).toBe('melee');
    // A slot that starts with the player out of reach, and the swing his chase step brings, are never a dash.
    expect(pickSpecial({ ...state, attacksSinceDash: ATTACKS_BEFORE_DASH, inReach: false })).toBe('melee');
    expect(pickSpecial({ ...state, attacksSinceDash: ATTACKS_BEFORE_DASH, strangleDue: true, inReach: false })).toBe(
      'strangle',
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// In the fight

function createRun(seed: number): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function boss(engine: SimulationEngine) {
  const actor = world(engine).getNpc(VARDORVIS_ID);
  if (!actor) throw new TypeError('missing Vardorvis');
  return actor;
}

/** Puts the player on `tile` with no walk queued: a test stand-in for a player who ended up there, for example outside the wall when it rose. */
function placePlayer(engine: SimulationEngine, tile: Coordinate): void {
  const player = world(engine).getPlayer();
  if (!player) throw new TypeError('missing player');
  player.position = [...tile];
  player.previousPosition = [...tile];
  player.movementPath = [];
}

function wakeAt(engine: SimulationEngine, hp: number): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 40; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const first = getVardorvisState(boss(engine))?.firstActionTick;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      engine.setBossHp(hp);
      return first;
    }
  }
  throw new Error('Vardorvis never woke');
}

type Slot = 'melee' | 'dash' | 'strangle';

/** His attack slots in order until `slots` have come: each attack (melee, an entangle or a hidden swing) and each dash attack (its first dash). Also the axe wave ticks. */
function slotsOf(seed: number, hp: number, slots: number) {
  const engine = createRun(seed);
  wakeAt(engine, hp);
  const seen: { tick: number; slot: Slot }[] = [];
  const waves: number[] = [];
  let lastDash = -10;
  while (seen.length < slots) {
    engine.setBossHp(hp);
    engine.advanceTick(BESIDE_BOSS_TILE);
    const tick = engine.currentTick;
    const clips = engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.animations.filter((cue) => cue.actorId === VARDORVIS_ID).map((cue) => cue.clipId));
    if (clips.includes(DASH_CLIP)) {
      if (tick !== lastDash + 1) seen.push({ tick, slot: 'dash' });
      lastDash = tick;
    } else if (boss(engine).combat.lastAttackTick === tick) {
      seen.push({ tick, slot: clips.includes(STRANGLE_CLIPS.start) ? 'strangle' : 'melee' });
    }
    for (const npc of world(engine).getNpcs()) {
      if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === tick && !waves.includes(tick))
        waves.push(tick);
    }
  }
  return { seen, waves };
}

describe('Special picker: in the fight', () => {
  it('over 2,000 seeded attack slots dashes as often as the recordings and never starts two Strangles in a row', () => {
    const shares = ATTEMPTS.map(recordedDashShare);
    let total = 0;
    let dashes = 0;
    let strangles = 0;
    for (const [seed, hp] of [
      [1, 1300],
      [2, 1000],
      [3, 1000],
      [4, 800],
    ] as const) {
      const { seen, waves } = slotsOf(seed, hp, 500);
      total += seen.length;
      dashes += seen.filter(({ slot }) => slot === 'dash').length;
      strangles += seen.filter(({ slot }) => slot === 'strangle').length;
      // Every dash attack comes after exactly 5 attacks, or after the hidden swing of a Strangle whose entangle is the fifth or sixth: that swing comes under the Strangle pose, which he does not dash from.
      const dashIndices = seen.flatMap(({ slot }, i) => (slot === 'dash' ? [i] : []));
      expect(dashIndices.length).toBeGreaterThan(50);
      // A Strangle that is due takes his slot ahead of a dash, so an entangle on the sixth slot puts the dash after its hidden swing, the seventh.
      for (const [i, index] of dashIndices.slice(1).entries()) {
        const run = seen.slice(dashIndices[i] + 1, index);
        const expected = run[4]?.slot === 'strangle' ? 6 : run[5]?.slot === 'strangle' ? 7 : 5;
        expect(run.length, JSON.stringify(run)).toBe(expected);
      }
      // An axe wave always comes between two Strangles.
      const starts = seen.filter(({ slot }) => slot === 'strangle').map(({ tick }) => tick);
      for (const [i, tick] of starts.slice(1).entries()) {
        expect(
          waves.some((wave) => wave > starts[i] && wave < tick),
          `seed ${seed}: ${starts[i]} and ${tick}`,
        ).toBe(true);
      }
    }
    expect(total).toBe(2000);
    const share = dashes / total;
    expect(share).toBeGreaterThanOrEqual(Math.min(...shares) - 0.01);
    expect(share).toBeLessThanOrEqual(Math.max(...shares) + 0.01);
    expect(strangles).toBeGreaterThan(0);
  });

  it('starts a due Strangle on a swing whose slot the due dash could not take, with no head pair', () => {
    // Both due on one slot, the player a step out of his reach as it starts: the dash waits, his chase step brings the player into reach, and the swing that follows is the Strangle's entangle.
    for (const hp of [1000, ENRAGE_BELOW_HP - 1]) {
      const engine = createRun(5);
      wakeAt(engine, hp);
      let swing = -1;
      while (swing < 0) {
        engine.setBossHp(hp);
        engine.advanceTick(BESIDE_BOSS_TILE);
        if (boss(engine).combat.lastAttackTick === engine.currentTick) swing = engine.currentTick;
      }
      const encounter = engine['encounter'] as unknown as Record<string, unknown>;
      // What a wave giving way to a Strangle sets (`scheduleWave`), with his dash due on the same slot.
      encounter.attacksSinceDash = ATTACKS_BEFORE_DASH;
      encounter.strangleDue = true;
      setVardorvisNextSwing(boss(engine), {
        clipId: STRANGLE_CLIPS.start,
        nextAfterTicks: STRANGLE_HIDDEN_SWING_TICKS,
      });
      const slot = boss(engine).combat.nextActionTick;
      while (engine.currentTick < slot - 1) {
        engine.setBossHp(hp);
        engine.advanceTick(world(engine).getPlayer()?.position ?? BESIDE_BOSS_TILE);
      }
      const [x, y] = boss(engine).position;
      const away = (
        [
          [x + 3, y],
          [x - 2, y],
          [x, y + 3],
          [x, y - 2],
        ] as Coordinate[]
      ).find(isInnerFloorTile);
      if (!away) throw new Error('no tile a step from him');
      placePlayer(engine, away);
      const clips: { tick: number; clip: string }[] = [];
      let projectiles = 0;
      const attacks: number[] = [];
      while (engine.currentTick < slot + 4) {
        engine.setBossHp(hp);
        engine.advanceTick(away);
        const tick = engine.currentTick;
        if (boss(engine).combat.lastAttackTick === tick) attacks.push(tick);
        for (const event of engine.getLastTickEvents().filter(isEncounterVisualEvent)) {
          for (const cue of event.animations) if (cue.actorId === VARDORVIS_ID) clips.push({ tick, clip: cue.clipId });
          if (tick <= slot + 1) projectiles += event.projectiles.length;
        }
      }
      expect(attacks, `${hp}`).toEqual([slot, slot + STRANGLE_HIDDEN_SWING_TICKS]);
      expect(
        clips.filter(({ tick }) => tick === slot).map(({ clip }) => clip),
        `${hp}`,
      ).toEqual([STRANGLE_CLIPS.start]);
      expect(projectiles, `${hp}: a head on the entangle`).toBe(0);
      expect(encounter.strangleDue, `${hp}`).toBe(false);
      const snapshot = engine.getEncounterSnapshot();
      if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
      expect(snapshot.state.strangle?.openTick, `${hp}`).toBe(slot + 2);
    }
  });

  it('lets a Strangle that is due lapse at the next wave when he cannot swing, so the axes never stall', () => {
    const outside: Coordinate = toLocal([1121, 3418]);
    let checked = 0;
    for (let seed = 1; seed <= 120 && checked < 2; seed++) {
      const engine = createRun(seed);
      const first = wakeAt(engine, 1000);
      placePlayer(engine, outside);
      let dueSince: number | null = null;
      let lapsed = false;
      while (engine.currentTick < first + 120) {
        engine.setBossHp(1000);
        engine.advanceTick(outside);
        const snapshot = engine.getEncounterSnapshot();
        if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
        const due = snapshot.state.phase === 'fighting' && snapshot.state.nextAxeWaveTick === null;
        if (due) dueSince ??= engine.currentTick;
        if (!due && dueSince !== null) {
          expect(engine.currentTick - dueSince).toBeLessThanOrEqual(AXE_WAVE_INTERVAL_TICKS);
          lapsed = true;
          break;
        }
      }
      if (dueSince === null) continue;
      expect(lapsed, `seed ${seed}`).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Strangles and Darting Spikes apart

/** The last recorded tick in `ticks` before `tick`, or null. */
function lastBefore(ticks: readonly number[], tick: number): number | null {
  const before = ticks.filter((other) => other < tick);
  return before.length > 0 ? Math.max(...before) : null;
}

function firstAfter(ticks: readonly number[], tick: number): number | null {
  const after = ticks.filter((other) => other > tick);
  return after.length > 0 ? Math.min(...after) : null;
}

/** The recorded gaps around each Strangle: from his last dash, his last spike landing, his last axe wave and his last swing to the entangle, and from the entangle and the interface's close to his next dash. */
function recordedStrangleGaps(attempt: 'A1' | 'A2') {
  const dashes = VARDORVIS_DASHES[attempt].map(({ tick }) => tick);
  const landings = VARDORVIS_SPIKES[attempt].map(({ tick }) => tick + SPIKE_DELAY_TICKS);
  const waves = VARDORVIS_AXE_WAVES[attempt].map(({ tendrilTick }) => tendrilTick);
  return VARDORVIS_STRANGLES[attempt].map(({ animTick, close }) => {
    const nextDash = firstAfter(dashes, animTick);
    return {
      animTick,
      close,
      dashToEntangle: animTick - (lastBefore(dashes, animTick) ?? Number.NEGATIVE_INFINITY),
      spikeToEntangle: animTick - (lastBefore(landings, animTick) ?? Number.NEGATIVE_INFINITY),
      waveToEntangle: animTick - (lastBefore(waves, animTick) ?? Number.NEGATIVE_INFINITY),
      swingToEntangle: animTick - (lastBefore(VARDORVIS_MELEE_SWINGS[attempt], animTick) ?? Number.NEGATIVE_INFINITY),
      entangleToDash: nextDash === null ? null : nextDash - animTick,
      closeToDash: nextDash === null ? null : nextDash - close,
      overlapping: [...dashes, ...VARDORVIS_SPIKES[attempt].map(({ tick }) => tick), ...landings].filter(
        (tick) => tick >= animTick && tick <= close,
      ),
    };
  });
}

describe('Strangles and Darting Spikes: recorded facts', () => {
  it('never dashed, warned or landed a spike from an entangle to the interface closing, and kept them apart by at least 6, 3 and 8 ticks', () => {
    const gaps = ATTEMPTS.flatMap(recordedStrangleGaps);
    expect(gaps).toHaveLength(4);
    for (const gap of gaps) expect(gap.overlapping, `${gap.animTick}`).toEqual([]);
    // His last dash 6 ticks before the entangle (A1 98 to 104 and 149 to 155), its spikes landing 3 ticks before it (A1 101 and 152).
    expect(Math.min(...gaps.map(({ dashToEntangle }) => dashToEntangle))).toBe(6);
    expect(Math.min(...gaps.map(({ spikeToEntangle }) => spikeToEntangle))).toBe(3);
    // His next dash 8 ticks after the entangle, 2 after the interface closed (A2 160, 166 and 168).
    expect(Math.min(...gaps.map(({ entangleToDash }) => entangleToDash ?? Number.POSITIVE_INFINITY))).toBe(8);
    expect(Math.min(...gaps.map(({ closeToDash }) => closeToDash ?? Number.POSITIVE_INFINITY))).toBe(2);
  });

  it('entangled 10 or 11 ticks after the last axe wave, on his first swing 2 or 3 ticks after the wave it replaced, 5 after his last swing', () => {
    const gaps = ATTEMPTS.flatMap(recordedStrangleGaps);
    expect(gaps.map(({ waveToEntangle }) => waveToEntangle)).toEqual([11, 11, 10, 11]);
    expect(gaps.map(({ waveToEntangle }) => waveToEntangle - AXE_WAVE_INTERVAL_TICKS)).toEqual([3, 3, 2, 3]);
    expect(gaps.map(({ swingToEntangle }) => swingToEntangle)).toEqual([5, 5, 5, 5]);
  });
});

/** One seeded run's ticks of each event: entangles, interface closes, dashes, spike warnings and landings, axe waves and melee swings (swings that are neither a dash nor an entangle). */
function strangleTimeline(seed: number, hp: number, ticks: number) {
  const engine = createRun(seed);
  wakeAt(engine, hp);
  const events = {
    entangles: [] as number[],
    closes: [] as number[],
    dashes: [] as number[],
    warnings: [] as number[],
    landings: [] as number[],
    waves: [] as number[],
    swings: [] as number[],
  };
  let open = false;
  const end = engine.currentTick + ticks;
  while (engine.currentTick < end) {
    engine.setBossHp(hp);
    engine.advanceTick(BESIDE_BOSS_TILE);
    const tick = engine.currentTick;
    const visuals = engine.getLastTickEvents().filter(isEncounterVisualEvent);
    const clips = visuals.flatMap((event) =>
      event.animations.filter((cue) => cue.actorId === VARDORVIS_ID).map((cue) => cue.clipId),
    );
    const spots = visuals.flatMap((event) => event.graphics.map((cue) => cue.spotAnimId));
    if (clips.includes(DASH_CLIP)) events.dashes.push(tick);
    if (clips.includes(STRANGLE_CLIPS.start)) events.entangles.push(tick);
    else if (!clips.includes(DASH_CLIP) && boss(engine).combat.lastAttackTick === tick) events.swings.push(tick);
    if (spots.includes(SPIKE_SPOTANIMS.warning)) events.warnings.push(tick);
    if (spots.includes(SPIKE_SPOTANIMS.spike)) events.landings.push(tick);
    if (
      world(engine)
        .getNpcs()
        .some((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === tick)
    )
      events.waves.push(tick);
    const snapshot = engine.getEncounterSnapshot();
    if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
    const nowOpen = snapshot.state.strangle !== null;
    if (open && !nowOpen) events.closes.push(tick);
    open = nowOpen;
  }
  return events;
}

describe('Strangles and Darting Spikes: in the fight', () => {
  it('over 48 seeded runs never dashes, warns or lands a spike from an entangle to the interface closing, with the recorded gaps around it', () => {
    const overlaps: string[] = [];
    const gaps = { dashToEntangle: [] as number[], spikeToEntangle: [] as number[], entangleToDash: [] as number[] };
    const lulls: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      for (const hp of [1050, 900, 700, 500]) {
        const run = strangleTimeline(seed, hp, 400);
        for (const entangle of run.entangles) {
          const close = firstAfter(run.closes, entangle);
          if (close === null) continue;
          const during = [...run.dashes, ...run.warnings, ...run.landings].filter(
            (tick) => tick >= entangle && tick <= close,
          );
          if (during.length > 0)
            overlaps.push(`seed ${seed} at ${hp}: entangle ${entangle}, close ${close}: ${during}`);
          const dash = lastBefore(run.dashes, entangle);
          const landing = lastBefore(run.landings, entangle);
          const nextDash = firstAfter(run.dashes, close);
          const wave = lastBefore(run.waves, entangle);
          if (dash !== null) gaps.dashToEntangle.push(entangle - dash);
          if (landing !== null) gaps.spikeToEntangle.push(entangle - landing);
          if (nextDash !== null) gaps.entangleToDash.push(nextDash - entangle);
          if (wave !== null) lulls.push(entangle - wave);
        }
      }
    }
    expect(overlaps).toEqual([]);
    // The recorded minimums (above) are the sim's too: the swing after a dash is never an entangle, and the dash after a Strangle waits for his pose to end.
    expect(gaps.dashToEntangle.length).toBeGreaterThan(200);
    expect(Math.min(...gaps.dashToEntangle)).toBe(6);
    expect(Math.min(...gaps.spikeToEntangle)).toBe(3);
    expect(Math.min(...gaps.entangleToDash)).toBe(8);
    // The lull from the last axe wave to the entangle: the wave due 8 ticks after it gives way and his first swing at or after that starts the Strangle, so 8 to 12 ticks, the recorded 10 and 11 among them.
    expect(Math.min(...lulls)).toBe(AXE_WAVE_INTERVAL_TICKS);
    expect(Math.max(...lulls)).toBe(AXE_WAVE_INTERVAL_TICKS + 4);
  });
});
