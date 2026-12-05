import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { ZULRAH_PLAYER_START, ZulrahEncounter } from '../../../encounters/zulrah/ZulrahEncounter';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { resolveTutorialEncounterCommand } from '../../encounterCommands';
import type { CheckpointStep, DemoStep, InfoStep, TutorialStep, WaitForEventStep } from '../../types';
import {
  isZulrahAttackPrayedRight,
  isZulrahAttackPrayedWrong,
  isZulrahTailDodged,
  isZulrahTailHit,
  ZULRAH_JAD_ATTACK_TICKS,
  ZULRAH_JAD_DRILL_MECHANICS,
  ZULRAH_JAD_PRACTICE_START_TICK,
  ZULRAH_PRAYER_DRILL_MECHANICS,
  ZULRAH_PRAYER_PRACTICE_START_TICK,
  ZULRAH_TAIL_DEMO_DODGE_TILE,
  ZULRAH_TAIL_DRILL_MECHANICS,
  ZULRAH_TAIL_PRACTICE_START_TICK,
  zulrahBasicsTutorial,
} from '../zulrah-basics';

const steps = zulrahBasicsTutorial.steps;

function stepByTitle(title: string): TutorialStep {
  const found = steps.find((s) => 'title' in s && s.title === title);
  if (!found) throw new Error(`No step titled "${title}"`);
  return found;
}

function stepAfter(title: string): TutorialStep {
  const idx = steps.findIndex((s) => 'title' in s && s.title === title);
  if (idx < 0) throw new Error(`No step titled "${title}"`);
  return steps[idx + 1];
}

function attack(form: string, style: string, prayer: PrayerType | null): GameEvent {
  return { type: 'zulrah_attack', eventId: 1, tick: 1, form, style, prayer };
}

function slam(hitPlayer: boolean): GameEvent {
  return { type: 'zulrah_tail_slam', eventId: 1, tick: 1, target: [28, 61], hitPlayer };
}

function setupOf(demo: DemoStep) {
  return demo.setup ?? [];
}

function fastForwardTick(demo: DemoStep): number {
  const setup = setupOf(demo);
  const last = setup[setup.length - 1];
  if (last?.type !== 'fast-forward-ticks') throw new Error('Demo setup must end with a fast-forward');
  return last.toTick;
}

/**
 * The tick the practice's form surfaces (snapshot stage `emerging` with a non-serpentine form) and
 * the tick of its first turn of interest, from a fresh run of the demo's encounter.
 */
function practiceTimeline(demo: DemoStep, firstEvent: 'zulrah_attack' | 'zulrah_tail_slam') {
  const run = startDemoRun(demo, 11);
  let greenDives: number | null = null;
  let surfaces: number | null = null;
  let first: number | null = null;
  while (first === null && run.world.tick < 200) {
    run.engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
    const snapshot = run.engine.getEncounterSnapshot();
    if (snapshot.kind !== 'zulrah') throw new Error('Expected a Zulrah snapshot');
    if (greenDives === null && snapshot.state.stage === 'diving') greenDives = run.world.tick;
    if (surfaces === null && snapshot.state.phaseIndex === 1) surfaces = run.world.tick;
    if (run.engine.getLastTickEvents().some((event) => event.type === firstEvent)) first = run.world.tick;
  }
  return { greenDives, surfaces, first };
}

/** A headless run of the demo's encounter: the same mechanics and opening command, the player at the start. */
function startDemoRun(demo: DemoStep, seed: number) {
  const setMechanics = setupOf(demo).find((a) => a.type === 'set-mechanics');
  const mechanics = (setMechanics?.type === 'set-mechanics' ? setMechanics.mechanics : {}) as Partial<MechanicsConfig>;
  const engine = new SimulationEngine({
    encounter: new ZulrahEncounter(seed),
    startPos: [...ZULRAH_PLAYER_START] as Coordinate,
  });
  engine.setMechanicsConfig(mechanics);
  for (const action of setupOf(demo)) {
    if (action.type === 'encounter-command') {
      expect(engine.queueEncounterCommand(resolveTutorialEncounterCommand(action.commandId))).toBe(true);
    }
  }
  const world = engine['worldState'] as WorldState;
  return { engine, world };
}

describe('zulrahBasicsTutorial — opening steps', () => {
  it('enters Zulrah in the hybrid preset', () => {
    expect(zulrahBasicsTutorial.encounterContext).toEqual({
      kind: 'zulrah',
      autoEnter: true,
      equipmentPresetKey: 'max_hybrid',
    });
  });

  it('opens with the welcome, then highlights Zulrah', () => {
    const welcome = steps[0] as InfoStep;
    expect(welcome.kind).toBe('info');
    expect(welcome.title).toBe('Welcome to Zulrah');
    for (const form of ['Green', 'blue', 'red']) expect(welcome.body).toContain(form);

    const meet = steps[1] as InfoStep;
    expect(meet.title).toBe('Meet Zulrah');
    expect(meet.highlight).toEqual({ type: 'npc', actorId: 'zulrah' });
  });
});

describe('zulrahBasicsTutorial — prayer drill', () => {
  const demo = stepByTitle('Watch: Blue') as DemoStep;

  it('isolates Zulrah on rotation 4 and forces blue to open magic then ranged', () => {
    expect(demo.resetBefore).toBe(false);
    expect(setupOf(demo)[0]).toEqual({ type: 'reset' });
    expect(setupOf(demo)).toContainEqual({ type: 'set-mechanics', mechanics: ZULRAH_PRAYER_DRILL_MECHANICS });
    expect(ZULRAH_PRAYER_DRILL_MECHANICS).toMatchObject({
      zulrahRotation: '4',
      zulrahClouds: false,
      zulrahSnakelings: false,
    });
    expect(setupOf(demo)).toContainEqual({
      type: 'encounter-command',
      commandId: 'zulrah-tanzanite-magic-then-range',
    });
  });

  it('fast-forwards to tick 36, prays Magic on tick 40 and stops at offset 14', () => {
    expect(fastForwardTick(demo)).toBe(36);
    expect(demo.stopAtTickOffset).toBe(14);
    expect((demo.cursor?.cues ?? []).map((c) => [c.target, c.time])).toEqual([
      [
        { kind: 'panel-tab', tab: 'prayer' },
        { kind: 'ms', ms: 900 },
      ],
      [
        { kind: 'prayer', prayer: PrayerType.ProtectMagic },
        { kind: 'tick', tick: 40 },
      ],
    ]);
    for (const cue of demo.cursor?.cues ?? []) expect(cue.click ?? true).toBe(true);
  });

  it('matches the engine: blue attacks magic on 43 and ranged on 46, whatever the seed', () => {
    for (const seed of [1, 2, 3, 99]) {
      const run = startDemoRun(demo, seed);
      const attacks: [number, unknown, unknown][] = [];
      while (run.world.tick < 47) {
        run.engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
        for (const event of run.engine.getLastTickEvents()) {
          if (event.type === 'zulrah_attack') attacks.push([run.world.tick, event.form, event.style]);
        }
      }
      expect(attacks).toEqual([
        [43, 'tanzanite', 'magic'],
        [46, 'tanzanite', 'range'],
      ]);
    }
  });

  it('matches the engine: Magic clicked on tick 40 blocks the magic hit, and the ranged one gets through', () => {
    const run = startDemoRun(demo, 7);
    const hits: [number, unknown, unknown][] = [];
    const stopTick = fastForwardTick(demo) + (demo.stopAtTickOffset ?? 0);
    while (run.world.tick < stopTick) {
      if (run.world.tick === 40) run.engine.queueProtectionPrayer(PrayerType.ProtectMagic);
      run.engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
      for (const event of run.engine.getLastTickEvents()) {
        if (event.type === 'hit_applied' && event.targetId === 'player') {
          hits.push([run.world.tick, event.attackKind, event.prayedCorrectly]);
        }
      }
    }
    expect(hits).toEqual([
      [46, 'magic_water', true],
      [49, 'range_arrow', false],
    ]);
  });

  it('seeds the ready checkpoint with the demo encounter', () => {
    const ready = stepAfter('Watch: Blue') as CheckpointStep;
    expect(ready.kind).toBe('checkpoint');
    expect(ready.autoAdvance).toBe(false);
    expect(ready.seed).toEqual({
      encounterKind: 'zulrah',
      mechanics: ZULRAH_PRAYER_DRILL_MECHANICS,
      encounterCommandIds: ['zulrah-tanzanite-magic-then-range'],
      fastForwardToTick: ZULRAH_PRAYER_PRACTICE_START_TICK,
    });
  });

  it('practices five right prayers in a row on zulrah_attack', () => {
    const practice = stepAfter('Your turn') as WaitForEventStep;
    expect(practice).toMatchObject({
      kind: 'wait-for-event',
      eventName: 'zulrah_attack',
      count: 5,
      failEventName: 'zulrah_attack',
      failResetsProgress: true,
    });
    expect(practice.matcher).toBe(isZulrahAttackPrayedRight);
    expect(practice.failMatcher).toBe(isZulrahAttackPrayedWrong);
  });

  it("skips green and blue's empty snakeling turns: the practice seeks to 38, five ticks before blue's first attack", () => {
    const ready = stepByTitle('Your turn') as CheckpointStep;
    expect(ready.seed.fastForwardToTick).toBe(ZULRAH_PRAYER_PRACTICE_START_TICK);
    expect((stepAfter('Your turn') as WaitForEventStep).setup).toBeUndefined();
    const timeline = practiceTimeline(demo, 'zulrah_attack');
    expect(timeline).toEqual({ greenDives: 25, surfaces: 28, first: 43 });
    // Blue is already up, and the player has five ticks to pray before its first attack.
    expect(ZULRAH_PRAYER_PRACTICE_START_TICK).toBeGreaterThan(timeline.surfaces ?? Infinity);
    expect((timeline.first ?? 0) - ZULRAH_PRAYER_PRACTICE_START_TICK).toBe(5);
  });

  it.each([
    ['tanzanite', 'magic', PrayerType.ProtectMagic, true],
    // Blue's ranged under Protect from Magic is still the right call: the style cannot be seen coming.
    ['tanzanite', 'range', PrayerType.ProtectMagic, true],
    ['tanzanite', 'range', PrayerType.ProtectRange, false],
    ['tanzanite', 'magic', null, false],
    ['serpentine', 'range', PrayerType.ProtectRange, true],
    ['serpentine', 'range', PrayerType.ProtectMagic, false],
    // Green's jad phase alternates, so the prayer follows the style.
    ['serpentine', 'magic', PrayerType.ProtectMagic, true],
    ['serpentine', 'range', null, false],
  ] as const)('grades %s %s under %s as right=%s', (form, style, prayer, right) => {
    const event = attack(form, style, prayer);
    expect(isZulrahAttackPrayedRight(event)).toBe(right);
    expect(isZulrahAttackPrayedWrong(event)).toBe(!right);
  });

  it('ignores events that are not Zulrah attacks', () => {
    const hit = { type: 'hit_applied', eventId: 1, tick: 1, targetId: 'player' } as GameEvent;
    expect(isZulrahAttackPrayedRight(hit)).toBe(false);
    expect(isZulrahAttackPrayedWrong(hit)).toBe(false);
  });
});

describe('zulrahBasicsTutorial — tail drill', () => {
  const demo = stepByTitle('Watch: Dodging the tail') as DemoStep;

  it('isolates red on rotation 1 and has no opening command', () => {
    expect(setupOf(demo)).toContainEqual({ type: 'set-mechanics', mechanics: ZULRAH_TAIL_DRILL_MECHANICS });
    expect(ZULRAH_TAIL_DRILL_MECHANICS).toMatchObject({ zulrahRotation: '1', zulrahClouds: false });
    expect(setupOf(demo).some((a) => a.type === 'encounter-command')).toBe(false);
  });

  it('fast-forwards to 29, walks two tiles east at offset 3 and stops at offset 9', () => {
    expect(fastForwardTick(demo)).toBe(29);
    expect(demo.scriptedActions).toEqual([{ tickOffset: 3, clickTarget: [...ZULRAH_TAIL_DEMO_DODGE_TILE] }]);
    expect(demo.stopAtTickOffset).toBe(9);
  });

  it('matches the engine: the stare starts on 31, and the slam on 37 misses the moved player', () => {
    const ff = fastForwardTick(demo);
    const moveTick = ff + (demo.scriptedActions[0]?.tickOffset ?? 0);
    const stopTick = ff + (demo.stopAtTickOffset ?? 0);
    const run = startDemoRun(demo, 3);
    const slams: [number, unknown][] = [];
    while (run.world.tick < stopTick) {
      const target = run.world.tick >= moveTick ? ZULRAH_TAIL_DEMO_DODGE_TILE : ZULRAH_PLAYER_START;
      run.engine.advanceTick([...target] as Coordinate);
      for (const event of run.engine.getLastTickEvents()) {
        if (event.type === 'zulrah_tail_slam') slams.push([run.world.tick, event.hitPlayer]);
      }
    }
    expect(slams).toEqual([[37, false]]);

    // Standing still, the same slam lands.
    const still = startDemoRun(demo, 3);
    const stillSlams: [number, unknown][] = [];
    while (still.world.tick < stopTick) {
      still.engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
      for (const event of still.engine.getLastTickEvents()) {
        if (event.type === 'zulrah_tail_slam') stillSlams.push([still.world.tick, event.hitPlayer]);
      }
    }
    expect(stillSlams).toEqual([[37, true]]);
  });

  it('skips green: the practice seeks to 29, after red surfaces and before its first stare', () => {
    const ready = stepByTitle('Ready?') as CheckpointStep;
    expect(ready.seed.fastForwardToTick).toBe(ZULRAH_TAIL_PRACTICE_START_TICK);
    expect((stepAfter('Ready?') as WaitForEventStep).setup).toBeUndefined();
    // Red rises on 28, stares on 31 and slams on 37: the first slam is the practice's.
    const timeline = practiceTimeline(demo, 'zulrah_tail_slam');
    expect(timeline).toEqual({ greenDives: 25, surfaces: 28, first: 37 });
    // The ready card and countdown hold the sim on this tick, so it must show red, not green mid-dive.
    expect(ZULRAH_TAIL_PRACTICE_START_TICK).toBeGreaterThan(timeline.surfaces ?? Infinity);
    expect(ZULRAH_TAIL_PRACTICE_START_TICK).toBeLessThan(31);
    expect(ZULRAH_TAIL_PRACTICE_START_TICK).toBe(fastForwardTick(demo));
  });

  it('practices two dodges in a row on zulrah_tail_slam', () => {
    const practice = stepAfter('Ready?') as WaitForEventStep;
    expect(practice).toMatchObject({
      kind: 'wait-for-event',
      eventName: 'zulrah_tail_slam',
      count: 2,
      failEventName: 'zulrah_tail_slam',
      failResetsProgress: true,
    });
    expect(isZulrahTailDodged(slam(false))).toBe(true);
    expect(isZulrahTailDodged(slam(true))).toBe(false);
    expect(isZulrahTailHit(slam(true))).toBe(true);
    expect(isZulrahTailHit(slam(false))).toBe(false);
  });

  it('teaches the sourced rule, not a tile list', () => {
    const explain = stepByTitle("Red's tail") as InfoStep;
    expect(explain.body).toContain('two tiles away');
    expect(explain.body).not.toMatch(/safe tile|pillar/i);
  });
});

describe('zulrahBasicsTutorial — jad drill', () => {
  const demo = stepByTitle('Watch: The jad phase') as DemoStep;

  /** Rotation 1's jad attacks from a fresh run, praying each `prayAt` entry on its tick. */
  function jadRun(prayAt: ReadonlyMap<number, PrayerType>, untilTick: number) {
    const run = startDemoRun(demo, 21);
    const attacks: [number, unknown, unknown][] = [];
    const hits: [number, unknown][] = [];
    let surfaced: number | null = null;
    while (run.world.tick < untilTick) {
      const prayer = prayAt.get(run.world.tick);
      if (prayer) run.engine.queueProtectionPrayer(prayer);
      run.engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
      const snapshot = run.engine.getEncounterSnapshot();
      if (snapshot.kind !== 'zulrah') throw new Error('Expected a Zulrah snapshot');
      if (surfaced === null && snapshot.state.phaseInRotation === 9) surfaced = run.world.tick;
      for (const event of run.engine.getLastTickEvents()) {
        if (event.type === 'zulrah_attack' && surfaced !== null) {
          attacks.push([run.world.tick, event.form, event.style]);
        }
        if (event.type === 'hit_applied' && event.targetId === 'player' && surfaced !== null) {
          hits.push([run.world.tick, event.prayedCorrectly]);
        }
      }
    }
    return { surfaced, attacks, hits };
  }

  it('isolates rotation 1 and needs no forced styles', () => {
    expect(setupOf(demo)).toContainEqual({ type: 'set-mechanics', mechanics: ZULRAH_JAD_DRILL_MECHANICS });
    expect(ZULRAH_JAD_DRILL_MECHANICS).toMatchObject({
      zulrahRotation: '1',
      zulrahClouds: false,
      zulrahSnakelings: false,
    });
    expect(setupOf(demo).some((a) => a.type === 'encounter-command')).toBe(false);
  });

  it('fast-forwards to 218, switches two ticks before each of the ten attacks, and stops at offset 34', () => {
    expect(fastForwardTick(demo)).toBe(218);
    expect(demo.stopAtTickOffset).toBe(34);
    expect(ZULRAH_JAD_ATTACK_TICKS).toEqual([221, 224, 227, 230, 233, 236, 239, 242, 245, 248]);
    expect((demo.cursor?.cues ?? []).map((c) => [c.target, c.time])).toEqual([
      [
        { kind: 'panel-tab', tab: 'prayer' },
        { kind: 'ms', ms: 150 },
      ],
      ...ZULRAH_JAD_ATTACK_TICKS.map((tick, i) => [
        { kind: 'prayer', prayer: i % 2 === 0 ? PrayerType.ProtectRange : PrayerType.ProtectMagic },
        { kind: 'tick', tick: tick - 2 },
      ]),
    ]);
  });

  it('matches the engine: jad surfaces on 218 and alternates from ranged on 221, ten attacks', () => {
    const { surfaced, attacks } = jadRun(new Map(), 250);
    expect(surfaced).toBe(218);
    // The demo starts as jad rises, so its countdown shows jad and not the blue before it.
    expect(fastForwardTick(demo)).toBe(surfaced);
    expect(attacks).toEqual(
      [221, 224, 227, 230, 233, 236, 239, 242, 245, 248].map((tick, i) => [
        tick,
        'serpentine',
        i % 2 === 0 ? 'range' : 'magic',
      ]),
    );
  });

  it("matches the engine: the demo's clicks block all ten of its attacks", () => {
    const clicks = new Map<number, PrayerType>();
    for (const cue of demo.cursor?.cues ?? []) {
      if (cue.target.kind === 'prayer' && cue.time.kind === 'tick') clicks.set(cue.time.tick, cue.target.prayer);
    }
    const stopTick = fastForwardTick(demo) + (demo.stopAtTickOffset ?? 0);
    expect(jadRun(clicks, stopTick).hits).toEqual(ZULRAH_JAD_ATTACK_TICKS.map((tick) => [tick + 3, true]));
  });

  it('practices six right prayers in a row, starting one tick after jad surfaces', () => {
    const ready = stepAfter('Watch: The jad phase') as CheckpointStep;
    expect(ready.seed).toEqual({
      encounterKind: 'zulrah',
      mechanics: ZULRAH_JAD_DRILL_MECHANICS,
      fastForwardToTick: ZULRAH_JAD_PRACTICE_START_TICK,
    });
    const practice = stepAfter('Ready to switch?') as WaitForEventStep;
    expect(practice).toMatchObject({
      kind: 'wait-for-event',
      eventName: 'zulrah_attack',
      count: 6,
      failEventName: 'zulrah_attack',
      failResetsProgress: true,
    });
    expect(practice.matcher).toBe(isZulrahAttackPrayedRight);
    expect(practice.failMatcher).toBe(isZulrahAttackPrayedWrong);
    expect(practice.setup).toBeUndefined();
    // After the rise (218), before the first attack (221). Ten attacks leave room to miss the opener.
    expect(ZULRAH_JAD_PRACTICE_START_TICK).toBeGreaterThan(218);
    expect(ZULRAH_JAD_PRACTICE_START_TICK).toBeLessThan(221);
  });
});

describe('zulrahBasicsTutorial — explain cards', () => {
  it.each([
    ['Green and blue', ZULRAH_PRAYER_DRILL_MECHANICS, 36, ['zulrah-tanzanite-magic-then-range']],
    ["Red's tail", ZULRAH_TAIL_DRILL_MECHANICS, 29, []],
    ['The jad phase', ZULRAH_JAD_DRILL_MECHANICS, ZULRAH_JAD_PRACTICE_START_TICK, []],
  ] as const)('%s previews its drill with the drilled form up, and highlights Zulrah', (title, mechanics, tick, commands) => {
    const card = stepByTitle(title) as InfoStep;
    expect(card.highlight).toEqual({ type: 'npc', actorId: 'zulrah' });
    expect(card.setup).toEqual([
      { type: 'reset' },
      { type: 'set-mechanics', mechanics },
      ...commands.map((commandId) => ({ type: 'encounter-command', commandId })),
      { type: 'fast-forward-ticks', toTick: tick },
    ]);
  });
});

describe('zulrahBasicsTutorial — shape', () => {
  it('has three practices, each after a non-auto-advancing checkpoint', () => {
    const practiceIndexes = steps.flatMap((s, i) => (s.kind === 'wait-for-event' ? [i] : []));
    expect(practiceIndexes).toHaveLength(3);
    for (const i of practiceIndexes) {
      const before = steps[i - 1] as CheckpointStep;
      expect(before.kind).toBe('checkpoint');
      expect(before.autoAdvance).toBe(false);
    }
  });
});
