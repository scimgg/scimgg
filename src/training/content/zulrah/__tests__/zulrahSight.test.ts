import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setResolvedArenaConfig } from '../../../../core/constants';
import { isCoreEvent } from '../../../../core/events/types';
import { zulrahPillarArena } from '../../../../encounters/zulrah/__tests__/fixtures/zulrahPillars';
import { GhostInputSource } from '../../../../hooks/trainingGhost';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import { TechJudge } from '../../../judge';
import type { Sample, Take, Tech, Tile } from '../../../model';
import { TrainingSession } from '../../../session';
import { beforeOffset, protect, tech, variationName, variationsOf, walkTo } from '../../../tech';
import { JAD_TILE, zulrah } from '../binding';
import jadPhase from '../jad-phase.tech';
import protectionPrayer from '../protection-prayer.tech';
import stepsTogether from '../steps-together.tech';

/**
 * The lessons where Zulrah cannot see the learner: on the island's tiles with the two pillars that
 * block its line of sight (`zulrahPillarArena`, the pinned cache's blockers, without the cache). Out
 * of sight a due attack waits for the first tick Zulrah sees the player, and is made off its 3-tick
 * grid (`waitForSight`): the lessons judge every attack it does make, hold Guided's decisions for the
 * attacks it makes, and say so when hiding cost the learner attacks to practice on.
 */

/** Hidden from the east spot by the west pillar, and the tile above it, which the east spot sees. */
const BEHIND_WEST_PILLAR: Tile = [24, 63];
const ABOVE_WEST_PILLAR: Tile = [24, 64];
/** Hidden from the middle spot by the east pillar, and the tile above it, which the middle spot sees. */
const BEHIND_EAST_PILLAR: Tile = [32, 62];
const ABOVE_EAST_PILLAR: Tile = [32, 63];
/** One step south of the Jad lesson's tile: hidden from the west spot. */
const HIDDEN_FROM_WEST: Tile = [32, 63];

const BLUE_UNPRAYED = 'blue attack without Protect from Magic';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  setResolvedArenaConfig('zulrah', zulrahPillarArena());
  vi.stubGlobal('localStorage', memoryStorage());
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const zulrahAttacked = (sample: Sample) =>
  sample.events.some(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'zulrah' && event.targetId === 'player',
  );

const zulrahIsUp = (sample: Sample) =>
  sample.state.encounter.kind === 'zulrah' && sample.state.encounter.state.stage === 'active';
const formOf = (sample: Sample) =>
  sample.state.encounter.kind === 'zulrah' ? sample.state.encounter.state.form : null;

/**
 * `take` played on `world`, with the ticks Zulrah made an attack at the player on. `walks`, steps made
 * by tick (the tick the step is made before) whatever section is open, as a take's cannot be while
 * none is.
 */
function play(world: Tech, take: Take = exampleTake(world), walks: Readonly<Record<number, Tile>> = {}) {
  const launches: number[] = [];
  const scripted = scriptedPerformer(take, world);
  const performer: Performer = (context) => {
    const step = walks[context.nextTick];
    return step === undefined ? scripted(context) : [...scripted(context), walkTo(step)];
  };
  const attempt = runAttempt(engineFor(world), world, performer, ({ sample }) => {
    if (zulrahAttacked(sample)) launches.push(sample.tick);
  });
  return { attempt, launches };
}

/** `world` with the learner sent to `tile` before Zulrah's opening, instead of its own route. */
function standingOn(world: Tech, tile: Tile): Tech {
  return tech({
    ...world,
    id: `${world.id}-on-${tile[0]}-${tile[1]}`,
    variations: undefined,
    variation: undefined,
    situation: { ...world.situation, prefix: [{ beforeTick: 2, input: walkTo(tile) }] },
  });
}

describe('the prayer lesson out of sight', () => {
  const [, blue] = variationsOf(protectionPrayer);

  it.each(
    variationsOf(protectionPrayer).map((world) => [variationName(world), world] as const),
  )('fails a learner hidden behind the west pillar from %s, who meets none of its attacks', (_name, world) => {
    const prayer = world.sections[0].example[0];
    const { attempt } = play(standingOn(world, BEHIND_WEST_PILLAR), {
      prayer: [beforeOffset(1, prayer.input.kind === 'action' ? prayer.input : protect('range'))],
    });
    expect(attempt.verdict).toMatchObject({
      passed: false,
      evidence: 'staying in sight for the full attack sequence',
      reason: 'Stay on the marked tile so Zulrah can see you.',
    });
  });

  /**
   * Blue surfaces on tick 28 (offset 0) and makes its first attack on 43 in sight. Hidden for its turns
   * on 43 and 44 (behind the pillar through the end of ticks 42 and 43), the learner puts all six off
   * two ticks: the last is made on 60 and lands on 63, past where a window ending on the last on-time
   * hit (62) would have stopped judging.
   */
  const putOff = [beforeOffset(14, walkTo(BEHIND_WEST_PILLAR)), beforeOffset(16, walkTo(ABOVE_WEST_PILLAR))];

  it('judges every attack Zulrah puts off out of sight: a wrong prayer on the last one fails', () => {
    const { attempt, launches } = play(standingOn(blue, ABOVE_WEST_PILLAR), {
      prayer: [beforeOffset(1, protect('magic')), ...putOff, beforeOffset(30, protect('range'))],
    });
    expect(launches).toEqual([45, 48, 51, 54, 57, 60]);
    expect(attempt.verdict).toMatchObject({ passed: false, sectionId: 'prayer', evidence: BLUE_UNPRAYED, tick: 63 });
  });

  it('passes the same delay with the prayer kept on', () => {
    const { attempt, launches } = play(standingOn(blue, ABOVE_WEST_PILLAR), {
      prayer: [beforeOffset(1, protect('magic')), ...putOff],
    });
    expect(launches.at(-1)).toBe(60);
    expect(attempt.verdict.passed).toBe(true);
  });

  it('says to stay in sight when hiding puts an attack off past the window', () => {
    const { attempt, launches } = play(standingOn(blue, ABOVE_WEST_PILLAR), {
      prayer: [
        beforeOffset(1, protect('magic')),
        beforeOffset(14, walkTo(BEHIND_WEST_PILLAR)),
        beforeOffset(20, walkTo(ABOVE_WEST_PILLAR)),
      ],
    });
    expect(launches.at(-1)).toBe(64);
    expect(attempt.verdict).toMatchObject({
      passed: false,
      evidence: 'staying in sight for the full attack sequence',
      reason: 'Stay on the marked tile so Zulrah can see you.',
    });
  });
});

describe('"Change sides and attack again" out of sight', () => {
  /**
   * Blue surfaces in the middle on tick 49 and attacks on 52, 55 and 58 in sight; hidden behind the
   * east pillar for its turns on 61 and 62, the learner puts its last attack off to 63, landing on 66,
   * past where a window ending on the last on-time hit (65) would have handed over to the crossing.
   * Green then comes up on 69: the crossing still starts.
   */
  const lateLast: Take = {
    ...exampleTake(stepsTogether),
    prayer: [
      beforeOffset(1, protect('magic')),
      beforeOffset(1, walkTo(ABOVE_EAST_PILLAR)),
      beforeOffset(11, walkTo(BEHIND_EAST_PILLAR)),
      beforeOffset(13, walkTo(ABOVE_EAST_PILLAR)),
    ],
  };

  it('judges the last attack Zulrah puts off out of sight: a wrong prayer on it fails the prayer', () => {
    const take: Take = {
      ...lateLast,
      prayer: [...lateLast.prayer, beforeOffset(12, protect('range'))].sort((a, b) => a.beforeOffset - b.beforeOffset),
      crossing: [],
    };
    const { attempt, launches } = play(stepsTogether, take);
    expect(launches).toEqual([52, 55, 58, 63]);
    expect(attempt.verdict).toMatchObject({ passed: false, sectionId: 'prayer', evidence: BLUE_UNPRAYED, tick: 66 });
  });

  it('hands over to the crossing when green comes up late, after a delayed blue', () => {
    const { attempt } = play(stepsTogether, lateLast);
    expect(attempt.cycles.map((cycle) => [cycle.sectionId, cycle.startTick, cycle.verdict?.passed])).toEqual([
      ['opening', 1, true],
      ['first-stare', 31, true],
      ['second-stare', 38, true],
      ['prayer', 49, true],
      ['crossing', 69, expect.any(Boolean)],
    ]);
  });

  /**
   * The lesson as the example plays it, but for the learner stepping behind the east pillar at the
   * end of the second stare, so blue cannot see them as it comes up.
   */
  const hiddenForBlue: Take = (() => {
    const take = exampleTake(stepsTogether);
    return {
      ...take,
      'second-stare': [...take['second-stare'], beforeOffset(6, walkTo(BEHIND_EAST_PILLAR))].sort(
        (a, b) => a.beforeOffset - b.beforeOffset,
      ),
    };
  })();

  /**
   * However blue's attacks go out of sight, its prayer is judged (a miss, not every attack met) and
   * the crossing opens on the tick green comes up: before the prayer's window ends when blue gave up
   * its attacks and dived early, and after it when the learner put them off.
   */
  it.each([
    {
      name: 'blue gives up without attacking',
      take: hiddenForBlue,
      prayer: [beforeOffset(1, protect('magic'))],
      launches: [],
      missed: 60,
      green: 63,
    },
    {
      name: 'blue attacks once, then gives up',
      take: exampleTake(stepsTogether),
      prayer: [beforeOffset(1, protect('magic')), beforeOffset(1, walkTo(BEHIND_EAST_PILLAR))],
      launches: [52],
      missed: 63,
      green: 66,
    },
    {
      name: 'blue is put off again and again',
      take: hiddenForBlue,
      prayer: [
        beforeOffset(1, protect('magic')),
        beforeOffset(9, walkTo(ABOVE_EAST_PILLAR)),
        beforeOffset(12, walkTo(BEHIND_EAST_PILLAR)),
        beforeOffset(17, walkTo(ABOVE_EAST_PILLAR)),
      ],
      launches: [59, 67, 70, 73],
      missed: 67,
      green: 79,
    },
    {
      name: 'blue is put off as long as it waits, every attack',
      take: hiddenForBlue,
      prayer: [
        beforeOffset(1, protect('magic')),
        beforeOffset(9, walkTo(ABOVE_EAST_PILLAR)),
        beforeOffset(12, walkTo(BEHIND_EAST_PILLAR)),
      ],
      // Out again each time just before blue gives up, after the prayer's window has closed.
      walks: {
        68: ABOVE_EAST_PILLAR,
        71: BEHIND_EAST_PILLAR,
        78: ABOVE_EAST_PILLAR,
        81: BEHIND_EAST_PILLAR,
        88: ABOVE_EAST_PILLAR,
      },
      launches: [59, 69, 79, 89],
      missed: 67,
      green: 95,
    },
  ])('misses the prayer and opens the crossing as green comes up: $name', ({
    take,
    prayer,
    walks,
    launches,
    missed,
    green,
  }) => {
    const run = play(stepsTogether, { ...take, prayer, crossing: [] }, walks);
    expect(run.launches.filter((tick) => tick < green)).toEqual(launches);
    const cycle = (id: string) => run.attempt.cycles.find((each) => each.sectionId === id);
    expect(run.attempt.cycles.slice(0, 3).map((each) => each.verdict?.passed)).toEqual([true, true, true]);
    expect(cycle('prayer')?.verdict).toMatchObject({
      passed: false,
      evidence: 'staying in sight for the full attack sequence',
      reason: 'Stay on the marked tile so Zulrah can see you.',
      tick: missed,
    });
    expect(cycle('crossing')?.startTick).toBe(green);
  });

  it("stops showing the example once blue's attacks are off its schedule", () => {
    const diverged = (take: Take) => {
      const world = { variation: null };
      let first: { tick: number; reason: string } | null = null;
      runAttempt(engineFor(stepsTogether), stepsTogether, scriptedPerformer(take, stepsTogether), ({ sample }) => {
        const reason = first === null ? stepsTogether.comparability!.diverged(sample, world) : null;
        if (reason !== null) first = { tick: sample.tick, reason };
      });
      return first;
    };
    expect(diverged(exampleTake(stepsTogether))).toBeNull();
    // Blue's last attack was due on 61: it came on 63.
    expect(diverged(lateLast)).toEqual({
      tick: 61,
      reason: 'Zulrah waited to see you. Its attacks now come later than in the example.',
    });
  });
});

describe('the Jad phase out of sight', () => {
  it.each([
    ['Green in the west', [32, 63]],
    ['Green in the east', [24, 63]],
  ] as const)('tells a learner who steps out of sight in the Jad phase to stay in sight: %s', (name, hidden) => {
    const world = variationsOf(jadPhase).find((each) => variationName(each) === name)!;
    const take = exampleTake(world);
    const { attempt } = play(world, {
      jad: [...take.jad, beforeOffset(5, walkTo([hidden[0], hidden[1]]))].sort(
        (a, b) => a.beforeOffset - b.beforeOffset,
      ),
    });
    expect(attempt.verdict).toMatchObject({
      passed: false,
      evidence: 'whole attack sequence',
      reason: 'Stay in sight to practice the whole attack sequence.',
    });
  });

  /**
   * Guided in the west world with the ghost on, its learner answering every hold and stepping where
   * `script` sends them (by the tick the step is made on): the ticks Zulrah attacked on, the holds, the
   * verdict, and on each tick whether the example still matched and the ghost was drawn.
   */
  async function guidedWest(script: Readonly<Record<number, Tile>>) {
    const [west] = variationsOf(jadPhase);
    const host = new FakeHost(engineFor(west));
    for (const [tick, tile] of Object.entries(script)) host.learnerScript.set(Number(tick), [walkTo(tile)]);
    const session = new TrainingSession<FakeFrame>(jadPhase, host, 'guided', { pickVariation: () => 0 });
    const ghost = new GhostInputSource('test');
    const launches: number[] = [];
    const shown: { tick: number; comparable: boolean; ghost: boolean; speech: number }[] = [];
    let judge: TechJudge | null = null;
    host.subscribe((event) => {
      if (event.type !== 'tick') return;
      judge ??= new TechJudge(west, event.sample.tick - 1, 'bounded');
      if (!judge.done) judge.observe(event.sample);
      if (zulrahAttacked(event.sample)) launches.push(event.sample.tick);
    });
    await host.settle();
    session.setHelp('ghost', true);
    session.start();
    const view = () => session.getSnapshot();
    const record = () => {
      const track = session.getExampleTrack();
      const tick = view().tick;
      if (track === null || tick === null || tick === undefined || shown.at(-1)?.tick === tick) return;
      const drawn = ghost.next(track, tick);
      shown.push({
        tick,
        comparable: track.comparable,
        ghost: drawn?.visible ?? false,
        speech: drawn?.speech?.length ?? 0,
      });
    };
    const done = () => (judge as TechJudge | null)?.done ?? false;
    const holds: { tick: number; prompt: string }[] = [];
    for (let guard = 0; guard < 80 && !done(); guard++) {
      host.tickUntil(() => {
        record();
        return view().phase === 'holding' || done();
      }, 80);
      if (view().phase !== 'holding') continue;
      holds.push({ tick: view().tick ?? -1, prompt: view().guided?.hold?.prompt ?? '' });
      for (const next of session.getHeldInputs() ?? []) host.learner(next.input);
      expect(view().phase).not.toBe('holding');
    }
    const [opener, ...switches] = holds;
    return { launches, opener, switches, shown, verdict: (judge as TechJudge | null)?.result().verdict };
  }

  /** The window of the west world's Jad section: surfacing on 214, 34 ticks. */
  const JAD_END = 214 + 34;
  /**
   * Each switch Guided can ask in the window: the tick after each attack Zulrah made in it but the
   * last of all ten, and never for an attack it did not make.
   */
  const switchesFor = (launches: readonly number[]) =>
    launches
      .slice(0, 9)
      .map((launch) => launch + 1)
      .filter((tick) => tick < JAD_END);
  const prompts = (count: number) =>
    Array.from({ length: count }, (_, shot) =>
      shot % 2 === 0 ? 'Switch to Protect from Magic.' : 'Switch to Protect from Missiles.',
    );

  /**
   * One tick out of sight after the fourth attack: Zulrah's fifth attack comes a tick late, off its
   * grid, and every switch after it is still held the tick after the attack before it, for the prayer
   * the next one needs.
   */
  it('holds every switch after Zulrah puts an attack off for a tick out of sight', async () => {
    const run = await guidedWest({ 228: HIDDEN_FROM_WEST, 229: JAD_TILE });
    expect(run.launches).toEqual([217, 220, 223, 226, 230, 233, 236, 239, 242, 245]);
    expect(run.opener).toEqual({ tick: 214, prompt: 'Blue south, green west: Protect from Missiles.' });
    expect(run.switches.map((hold) => hold.tick)).toEqual(switchesFor(run.launches));
    expect(run.switches.map((hold) => hold.prompt)).toEqual(prompts(9));
    expect(run.verdict).toMatchObject({ passed: true });
  });

  /**
   * Seven ticks out of sight after the fourth attack, the longest Zulrah waits: its fifth attack comes
   * on 236, seven late, and the switches follow the attacks it makes, none in the wait. With eight it
   * gives the rest up: no switch is asked after the fourth, through the turns it takes after.
   */
  it.each<{ name: string; script: Readonly<Record<number, Tile>>; fifth: number | undefined }>([
    { name: 'seven ticks: the attack waits', script: { 228: HIDDEN_FROM_WEST, 235: JAD_TILE }, fifth: 236 },
    { name: 'eight ticks: the rest are given up', script: { 228: HIDDEN_FROM_WEST }, fifth: undefined },
  ])('asks a switch only after each attack Zulrah makes: $name', async ({ script, fifth }) => {
    const run = await guidedWest(script);
    expect(run.launches.slice(0, 5)).toEqual([217, 220, 223, 226, ...(fifth === undefined ? [] : [fifth])]);
    const holds = run.switches.map((hold) => hold.tick);
    expect(holds).toEqual(switchesFor(run.launches));
    expect(run.switches.map((hold) => hold.prompt)).toEqual(prompts(holds.length));
    expect(run.verdict).toMatchObject({ passed: false, evidence: 'whole attack sequence' });
  });

  /**
   * Out of sight from 216 to 218, so the first attack, due on 217, comes on 220: the example's ghost,
   * whose first attack came on 217 and whose prayer is switched for the second by then, stops being
   * drawn (and says nothing) from 217 for the rest of the section, while Guided asks for the prayer the
   * learner's own fight needs.
   */
  it("hides the ghost once Zulrah's attacks are off the example's schedule", async () => {
    const run = await guidedWest({ 216: HIDDEN_FROM_WEST, 219: JAD_TILE });
    expect(run.launches[0]).toBe(220);
    expect(run.switches[0]).toEqual({ tick: 221, prompt: 'Switch to Protect from Magic.' });
    const at = (tick: number) => run.shown.find((each) => each.tick === tick);
    expect(at(216)).toMatchObject({ comparable: true, ghost: true });
    for (const each of run.shown.filter((shown) => shown.tick >= 217)) {
      expect(each, `tick ${each.tick}`).toMatchObject({ comparable: false, ghost: false, speech: 0 });
    }
    expect(run.shown.at(-1)?.tick).toBeGreaterThan(230);
  });

  it("keeps showing the example's own fight", () => {
    for (const world of variationsOf(jadPhase)) {
      runAttempt(engineFor(world), world, scriptedPerformer(exampleTake(world), world), ({ sample }) => {
        expect(jadPhase.comparability!.diverged(sample, { variation: null }), `${sample.tick}`).toBeNull();
      });
    }
  });

  it('asks no leftover Jad switch as a color prayer once the phase is over', () => {
    const [west] = variationsOf(jadPhase);
    const last = west.sections[0].example.at(-1)!;
    const ask = (sample: Sample) =>
      zulrah.guidance().applies?.({
        sectionId: 'jad',
        cycle: 1,
        offset: last.beforeOffset + 30,
        sample,
        input: last,
        resolved: protect('magic'),
        variation: null,
      });
    const driver = new TrainingDriver(engineFor(west));
    let { sample } = driver.applySituation(west);
    // On past the Jad phase: red Zulrah, then green in the middle, whose color asks Protect from Missiles.
    const asked: string[] = [];
    for (let guard = 0; guard < 200 && asked.length < 2; guard++) {
      sample = driver.advance() ?? sample;
      const form = formOf(sample);
      const next = asked.length === 0 ? 'magma' : 'serpentine';
      if (form !== next || !zulrahIsUp(sample)) continue;
      asked.push(form);
      expect(ask(sample), `${form} on ${sample.tick}`).toEqual({
        kind: 'not-applicable',
        reason: 'The Jad phase is over.',
      });
    }
    expect(asked).toEqual(['magma', 'serpentine']);
  });
});
