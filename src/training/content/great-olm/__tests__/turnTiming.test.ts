// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { isOlmMainFloorTile } from '../../../../encounters/greatOlm/constants';
import {
  examplePlayed,
  follow,
  guidedAnswers,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { inWorld } from '../../../__tests__/sessionFixtures';
import { engineFor, loadItemStats } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { runAttempt, scriptedPerformer } from '../../../driver';
import { EVERY_SETUP, type Sample, type Tech, type TickInput, type Tile } from '../../../model';
import { TrainingSession } from '../../../session';
import { countNumber, practiceOffers, type ResultReceipt, type TrainingSessionView } from '../../../sessionView';
import { beforeTick, techVariation, walkTo } from '../../../tech';
import {
  attackPart,
  clawSpecial,
  headAttacked,
  headTurned,
  OLM_ACTS_EVERY,
  olmCount,
  olmState,
  playerAttack,
} from '../binding';
import mageCycle from '../mage-cycle.tech';
import { NO_DRAG } from '../mageCycle';
import meleeTurn from '../melee-turn.tech';
import turnTiming from '../turn-timing.tech';
import {
  CLICK_ON,
  EARLY,
  EARLY_RUN,
  HAND_TIMING,
  LATE,
  LATE_RUN,
  TIMING_WORLDS,
  type TimingWorld,
  TURN_ON,
  TURN_TICK,
} from '../turnTiming';

/**
 * The turn's timing on the engine, on both hands and both walls: the count shown is Olm's own, on every
 * sample of a fight; the click made on 3 is the one that moves the learner as he turns, and every other
 * tick's goes wrong the way its miss says; and Guided and the Drill judge each as the fight does.
 */
setUpProofEngine();

const tileOf = (sample: Sample): Tile => [sample.state.playerPosition[0], sample.state.playerPosition[1]];
const movedOn = ({ state }: Sample) => String(state.playerPosition) !== String(state.playerPreviousPosition);
const worldOf = (world: TimingWorld) => techVariation(turnTiming, TIMING_WORLDS.indexOf(world));
const proofOf = (world: TimingWorld) => {
  const tech = worldOf(world);
  return { name: world.name, world: tech, example: examplePlayed(tech) };
};
const FLOOR: readonly Tile[] = Array.from(
  { length: 20 * 40 },
  (_, index): Tile => [20 + (index % 20), 20 + Math.floor(index / 20)],
).filter(([x, y]) => isOlmMainFloorTile(x, y));

/** What the fight did about one run and one click: whether he saw them, and whether the attack left on time. */
function fightOf({ hand }: TimingWorld, samples: readonly Sample[]) {
  const T = TURN_TICK[hand];
  const { leavesAfter, style } = HAND_TIMING[hand];
  const turn = sampleOn(samples, T);
  return {
    acted: headAttacked(turn) || clawSpecial(turn) !== null,
    turned: headTurned(turn) !== null,
    moved: movedOn(turn),
    onTime: playerAttack(sampleOn(samples, T + leavesAfter), hand, style),
  };
}

describe.skipIf(!WITH_ITEM_STATS)('Olm’s count', () => {
  it.each(TIMING_WORLDS)('is 4 on every tick he acts and on no other, whatever the learner does: $name', (world) => {
    const proof = proofOf(world);
    const T = TURN_TICK[world.hand];
    const [run] = proof.example;
    for (const inputs of [
      proof.example,
      [],
      [run],
      [beforeTick(T - 1, attackPart(world.hand))],
      [run, beforeTick(T + 1, attackPart(world.hand)), beforeTick(T + 6, walkTo([33, 44]))],
    ] as readonly (readonly TickInput[])[]) {
      const { samples } = play(proof, T + 40, scripted(inputs));
      let acts = 0;
      for (const [index, sample] of samples.entries()) {
        const before = samples[index - 1];
        if (before === undefined || olmState(sample)!.head.state !== 'active') continue;
        // His cycle steps on each action, an unseen one too: the encounter's own clock.
        const acted = olmState(before)!.cycleStep !== olmState(sample)!.cycleStep;
        if (acted) acts += 1;
        expect(olmCount(sample) === OLM_ACTS_EVERY, `tick ${sample.tick}`).toBe(acted);
        expect(olmCount(sample), `tick ${sample.tick}`).toBe((olmCount(before)! % OLM_ACTS_EVERY) + 1);
      }
      expect(acts).toBeGreaterThan(8);
    }
  });

  it.each(
    TIMING_WORLDS,
  )('is counted through once before the first click, and shown in every mode: $name', async (world) => {
    const index = TIMING_WORLDS.indexOf(world);
    const T = TURN_TICK[world.hand];
    const itemStats = await loadItemStats();
    for (const mode of ['watch', 'guided', 'solo'] as const) {
      const host = new FakeHost(engineFor(worldOf(world), itemStats));
      const session = new TrainingSession<FakeFrame>(turnTiming, host, mode, inWorld(turnTiming, index));
      const seen = new Map<number, number>();
      const read = ({ tick, count, phase }: TrainingSessionView) => {
        const now = countNumber({ tick, count });
        if (tick === null || !count || now === null || phase === 'preparing') return;
        expect(count).toMatchObject({ length: 4, beat: { clickOn: 3, acts: 'Olm acts' } });
        const before = seen.get(tick);
        if (before !== undefined) expect(now, `${mode}, tick ${tick}`).toBe(before);
        seen.set(tick, now);
      };
      session.subscribe(() => read(session.getSnapshot()));
      const { example } = proofOf(world);
      if (mode === 'solo') for (const { beforeTick: on, input } of example) host.learnerScript.set(on, [input]);
      await host.settle();
      if (mode === 'watch') session.play();
      else session.start();
      for (let guard = 0; guard < 60 && host.engine.currentTick < T; guard++) {
        const hold = session.getSnapshot().phase === 'holding' ? session.getSnapshot().guided!.hold! : null;
        if (hold !== null) host.learner(example.find(({ beforeTick: on }) => on === hold.tick + 1)!.input);
        host.tick();
      }
      // The turn is a 4 on screen, the click's tick a 3, and a whole count came before the run.
      expect(seen.get(T), mode).toBe(4);
      expect(seen.get(T - 1), mode).toBe(CLICK_ON);
      const beforeTheRun = [...seen].filter(([tick]) => tick < example[0].beforeTick).map(([, now]) => now);
      expect(beforeTheRun.slice(0, 4), mode).toEqual([1, 2, 3, 4]);
      session.exit();
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the click on every tick around the turn', () => {
  it.each(TIMING_WORLDS)('moves them with the turn from 3 alone, and Drill and Guided say so: $name', (world) => {
    const proof = proofOf(world);
    const T = TURN_TICK[world.hand];
    const [run, click] = proof.example;
    expect(click.beforeTick).toBe(T);
    for (const by of [-2, -1, 0, 1, 2]) {
      const on = T + by;
      // A click no later than the run replaces it: that is the run left out, below.
      if (on <= run.beforeTick) continue;
      const { samples, passed } = play(proof, T + 1, scripted([run, beforeTick(on, click.input)]));
      const fight = fightOf(world, samples);
      const label = `${world.name}, click for T${by >= 0 ? '+' : ''}${by}`;
      if (by < 0) expect(fight, label).toMatchObject({ acted: true, turned: false });
      else if (by === 0) expect(fight, label).toEqual({ acted: false, turned: true, moved: true, onTime: true });
      else expect(fight, label).toEqual({ acted: false, turned: true, moved: false, onTime: false });
      expect(passed, label).toBe(by === 0);
      // Guided, the same clicks made and what it asks for followed from there.
      const guided = follow(proof, by < 0 ? [run, beforeTick(on, click.input)] : [run], T - 1, T + 1);
      expect(guided.passed, `${label}, Guided`).toBe(by >= 0);
    }
  });

  it.each(TIMING_WORLDS)('says what went wrong as the fight shows it: $name', async (world) => {
    const itemStats = await loadItemStats();
    const tech = worldOf(world);
    const { example } = proofOf(world);
    const T = TURN_TICK[world.hand];
    const reason = (inputs: readonly TickInput[]) => {
      const { verdict } = runAttempt(
        engineFor(tech, itemStats),
        tech,
        scriptedPerformer(
          { turn: inputs.map(({ beforeTick: on, input }) => ({ beforeOffset: on - (T - TURN_ON), input })) },
          tech,
        ),
      );
      return verdict.passed ? null : verdict.reason;
    };
    const [run, click] = example;
    expect(reason([run, click])).toBeNull();
    expect(reason([run, beforeTick(T - 1, click.input)])).toBe(EARLY);
    expect(reason([run, beforeTick(T + 1, click.input)])).toBe(LATE);
    expect(reason([run])).toBe(LATE);
    expect(reason([beforeTick(run.beforeTick + 1, run.input), click])).toBe(LATE_RUN);
    expect(reason([])).toBe(LATE_RUN);
    if (world.hand === 'mage') {
      const longrange = { kind: 'action', action: { type: 'attackStyleChange', index: 1 } } as const;
      expect(reason([beforeTick(run.beforeTick, longrange), run, click])).toBe(NO_DRAG);
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('a run made before the 4 it is counted from', () => {
  /** The Drill's miss on `world` with the run made on `on` and the click on time; null when it is clean. */
  const missOf = async (world: TimingWorld, on: number) => {
    const host = new FakeHost(engineFor(worldOf(world), await loadItemStats()));
    const session = new TrainingSession<FakeFrame>(
      turnTiming,
      host,
      'solo',
      inWorld(turnTiming, TIMING_WORLDS.indexOf(world)),
    );
    const [run, click] = proofOf(world).example;
    host.learnerScript.set(on, [run.input]);
    host.learnerScript.set(click.beforeTick, [click.input]);
    await host.settle();
    session.start();
    host.tickUntil(() => session.getSnapshot().phase === 'verdict', 40);
    const { reason } = session.getSnapshot().receipts.at(-1)!;
    session.exit();
    return reason;
  };

  it.each(
    TIMING_WORLDS,
  )('is as good from the mage hand, and has him turn too soon from the melee hand: $name', async (world) => {
    const T = TURN_TICK[world.hand];
    // Olm acts on T - 4: out of his sight by then, the learner has him turn to them on it.
    expect(await missOf(world, T - 6)).toBe(world.hand === 'mage' ? null : EARLY_RUN);
    expect(await missOf(world, T - 3)).toBeNull();
  });
});

describe.skipIf(!WITH_ITEM_STATS)('any spot that works', () => {
  it.each(
    TIMING_WORLDS,
  )('passes a run to every tile the fight takes, and no other, in the Drill and Guided: $name', (world) => {
    const proof = proofOf(world);
    const T = TURN_TICK[world.hand];
    const [run, click] = proof.example;
    let works = 0;
    const { answers, held } = guidedAnswers(
      proof,
      [],
      run.beforeTick,
      FLOOR.map((tile) => walkTo(tile)),
    );
    expect(held).toBe(true);
    for (const [walk, answer] of answers) {
      const { samples, passed } = play(proof, T + 1, scripted([beforeTick(run.beforeTick, walk), click]));
      const { acted, turned, moved, onTime } = fightOf(world, samples);
      const label = `${world.name}, run to ${JSON.stringify(walk)}, standing on ${tileOf(sampleOn(samples, T - 1))}`;
      const right = turned && !acted && onTime;
      // On time from out of his sight is only ever a move on the turn's own tick.
      if (right) expect(moved, label).toBe(true);
      expect(passed, label).toBe(right);
      expect(answer, label).toBe(right ? 'taken' : turned && !acted ? 'costs' : 'refused');
      if (right) works += 1;
    }
    expect(works).toBeGreaterThan(4);
  });
});

describe('the hand a learner practices', () => {
  const played = async (options: object) => {
    const names = new Set<string>();
    for (let pick = 0; pick < 4; pick++) {
      const host = new FakeHost(engineFor(turnTiming, WITH_ITEM_STATS ? await loadItemStats() : null));
      const session = new TrainingSession<FakeFrame>(turnTiming, host, 'solo', {
        pickVariation: (count) => pick % count,
        ...options,
      });
      await host.settle();
      const { markers } = session.getSnapshot();
      names.add(TIMING_WORLDS.find((world) => String(markersOf(world)) === String(markers?.places))!.name);
      session.exit();
    }
    return [...names].sort();
  };
  const markersOf = (world: TimingWorld) => worldOf(world).places;

  it.runIf(WITH_ITEM_STATS)('is the example’s, on its wall alone or on both when the walls are mixed', async () => {
    const both = { encounter: 'great_olm', key: 'wall', choice: EVERY_SETUP };
    expect(await played({ variation: 1 })).toEqual(['East wall, melee hand']);
    expect(await played({ variation: 2 })).toEqual(['West wall, mage hand']);
    expect(await played({ variation: 1, filter: both })).toEqual(['East wall, melee hand', 'West wall, melee hand']);
    expect(await played({ variation: 0, filter: both })).toEqual(['East wall, mage hand', 'West wall, mage hand']);
    expect(await played({ filter: { ...both, choice: 'west' } })).toEqual(['West wall, mage hand']);
  });

  it.runIf(WITH_ITEM_STATS)('is the one missed, on the same wall, when another lesson’s miss offers it', async () => {
    const itemStats = await loadItemStats();
    const offered = async (lesson: Tech, index: number, inputs: readonly TickInput[], through: number) => {
      const host = new FakeHost(engineFor(lesson, itemStats));
      const session = new TrainingSession<FakeFrame>(lesson, host, 'solo', inWorld(lesson, index));
      for (const { beforeTick: on, input } of inputs) {
        host.learnerScript.set(on, [...(host.learnerScript.get(on) ?? []), input]);
      }
      await host.settle();
      session.start();
      host.tickUntil(() => session.getSnapshot().phase === 'verdict' || host.engine.currentTick >= through, 200);
      const receipt = session.getSnapshot().receipts.at(-1) as ResultReceipt;
      session.exit();
      return practiceOffers(receipt, TECHS).find((offer) => offer.techId === turnTiming.id);
    };
    for (const [index, wall] of [
      [0, 'East wall'],
      [1, 'West wall'],
    ] as const) {
      // The cast back at the start a tick late.
      const cycle = examplePlayed(techVariation(mageCycle, index));
      const lateCast = cycle.map((each) => (each.beforeTick === 20 ? { ...each, beforeTick: 21 } : each));
      const mage = await offered(mageCycle, index, lateCast, 40);
      expect(TIMING_WORLDS[mage!.variation!].name).toBe(`${wall}, mage hand`);
      // The swing from the Turn Olm tile a tick late. A whole lap offers its first half before this one click.
      const turn = examplePlayed(techVariation(meleeTurn, index));
      const lateSwing = turn.map((each) => (each.beforeTick === 31 ? { ...each, beforeTick: 32 } : each));
      const melee = await offered(meleeTurn, index, lateSwing, 60);
      expect(TIMING_WORLDS[melee!.variation!].name).toBe(`${wall}, melee hand`);
    }
  });
});
