// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStorageNamespace } from '../../../../util/storage';
import {
  examplePlayed,
  FULL,
  instead,
  PROOF_TIMEOUT_MS,
  play,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import type { LapPlace, Sample, Tech, TickInput } from '../../../model';
import { TrainingSession } from '../../../session';
import type { LapView } from '../../../sessionView';
import { beforeTick, walkTo } from '../../../tech';
import { LONGRANGE_ON, OFF_TRACK, SHADOW_LAPS, shadowSituation, wholeLap } from '../shadowCycle';
import { ORDER_SIGNS } from '../shadowTiles';
import { GROUND_CLICKS } from './olmProof';
import { SHADOW_LESSONS, spanOf } from './shadowLessons';

/**
 * Where a learner is on the 5-tick mage hand's sign: from their own casts and Olm's own actions on the real
 * engine, in every lesson, and as a session shows it in Watch, Guided and Drill.
 */
setUpProofEngine();
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => vi.unstubAllGlobals());

const lessonOf = (name: string) => SHADOW_LESSONS.find(({ id }) => id === `olm-shadow-${name}`)!;

/** The place on each sample of a fight, by lap offset, following `world`'s sign from its seek. */
function placesOf(world: Tech, samples: readonly Sample[]): Map<number, LapPlace> {
  const at = world.lap!.follow();
  at({ ...samples[0], tick: samples[0].tick - 1 });
  return new Map(samples.map((sample) => [sample.tick - LONGRANGE_ON, at(sample)]));
}
const run = (world: Tech, inputs: readonly TickInput[] = examplePlayed(world)) =>
  play({ name: world.id, world, example: [] }, LONGRANGE_ON + spanOf(world).until, scripted(inputs));

/** Every change of a run's place, as `offset part done/total>next`. */
function changes(world: Tech, places: ReadonlyMap<number, LapPlace>): string[] {
  const { parts } = world.lap!;
  let last = '';
  return [...places].flatMap(([offset, place]) => {
    const text =
      place.state === 'off-track'
        ? `off: ${place.reason}`
        : `${place.state === 'active' ? '' : `${place.state} `}${parts[place.part].label} ${place.done}/${parts[place.part].casts}>${place.next === null ? '' : parts[place.next].label}`;
    if (text === last) return [];
    last = text;
    return [`${offset} ${text}`];
  });
}

const TIMELINES: Readonly<Record<string, readonly string[]>> = {
  'west-lap': [
    '-5 setup LR 0/3>2',
    '0 LR 1/3>2',
    '5 LR 2/3>2',
    '10 LR 3/3>2',
    // The run to 2, then its cast.
    '13 2 0/2>PULL',
    '15 2 1/2>PULL',
    '20 2 2/2>PULL',
    '21 PULL 0/3>3',
    '25 PULL 1/3>3',
    '30 PULL 2/3>3',
    '35 PULL 3/3>3',
    '37 3 0/2>1',
    '40 3 1/2>1',
    '45 3 2/2>1',
    '49 1 0/2>LR',
    '50 1 1/2>LR',
    '55 1 2/2>LR',
    // The closing Longrange cast is the next lap's first.
    '56 repeat LR 0/3>2',
    '60 repeat LR 1/3>2',
  ],
  'east-lap': [
    '-5 setup LR 0/3>TANK',
    '0 LR 1/3>TANK',
    '5 LR 2/3>TANK',
    '10 LR 3/3>TANK',
    '11 TANK 0/3>1',
    '15 TANK 1/3>1',
    '20 TANK 2/3>1',
    '25 TANK 3/3>1',
    '29 1 0/2>LR',
    '30 1 1/2>LR',
    '35 1 2/2>LR',
    '37 repeat LR 0/3>TANK',
    '40 repeat LR 1/3>TANK',
  ],
  'west-start': ['-5 setup LR 0/3>2', '0 LR 1/3>2', '5 LR 2/3>2', '10 LR 3/3>2', '13 2 0/2>', '15 2 1/2>', '20 2 2/2>'],
  'east-start': [
    '-5 setup LR 0/3>TANK',
    '0 LR 1/3>TANK',
    '5 LR 2/3>TANK',
    '10 LR 3/3>TANK',
    '11 TANK 0/3>',
    '15 TANK 1/3>',
    '20 TANK 2/3>',
    '25 TANK 3/3>',
  ],
  'west-pull': ['22 setup PULL 0/3>', '25 PULL 1/3>', '30 PULL 2/3>', '35 PULL 3/3>'],
  // PULL's last cast, on 35, is not one of the two parts practiced.
  'west-three-one': ['34 setup 3 0/2>1', '40 3 1/2>1', '45 3 2/2>1', '49 1 0/2>', '50 1 1/2>', '55 1 2/2>'],
  // TANK's last cast, on 25, likewise.
  'east-one': ['22 setup 1 0/2>', '30 1 1/2>', '35 1 2/2>'],
};

describe('the sign as data', () => {
  it.each([
    'west',
    'east',
  ] as const)("%s: the whole lap's parts are the pack's own sign, and its casts add up", (wall) => {
    const { text, parts, start } = lessonOf(`${wall}-lap`).lap!;
    expect(text).toBe(ORDER_SIGNS[wall].text);
    expect(parts.map(({ label }) => label).join(' - ')).toBe(text);
    expect(parts[start].label).toBe('LR');
    // Without the closing Longrange cast.
    const casts = SHADOW_LAPS[wall].steps.filter(
      (step) => step.kind === 'cast' && step.offset < SHADOW_LAPS[wall].longrange,
    );
    expect(parts.reduce((sum, part) => sum + part.casts, 0)).toBe(casts.length);
  });

  it('a shorter lesson has only the parts it plays', () => {
    const labels = Object.fromEntries(
      SHADOW_LESSONS.map(({ id, lap }) => [id.slice('olm-shadow-'.length), lap!.parts.map(({ label }) => label)]),
    );
    expect(labels).toEqual({
      'west-start': ['LR', '2'],
      'west-lap': ['LR', '2', 'PULL', '3', '1'],
      'west-pull': ['PULL'],
      'west-three-one': ['3', '1'],
      'east-start': ['LR', 'TANK'],
      'east-lap': ['1', 'LR', 'TANK'],
      'east-one': ['1'],
    });
  });

  it("says 'drag', never 'pull', but for the sign's own word", () => {
    for (const { lap } of SHADOW_LESSONS) {
      for (const { meaning, live } of lap!.parts) expect(`${meaning} ${live}`).not.toMatch(/pull/i);
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('following a learner on the sign, on the engine', () => {
  it.each(Object.keys(TIMELINES))('%s: each part from its first setup, each cast as it leaves', (name) => {
    const world = lessonOf(name);
    const { samples, passed } = run(world);
    expect(passed).toBe(true);
    expect(changes(world, placesOf(world, samples))).toEqual(TIMELINES[name]);
  });

  it(
    'splashes, zeros and thrall misses change nothing, on any seed',
    () => {
      for (const wall of ['west', 'east'] as const) {
        const world = lessonOf(`${wall}-lap`);
        const inputs = examplePlayed(world);
        for (let seed = 1; seed <= (FULL ? 400 : 40); seed++) {
          const theirs = { ...world, situation: shadowSituation(wholeLap(wall), { seed }) };
          const { samples, interrupted } = run(theirs, inputs);
          // A hand that dies in the lap leaves it where it stood, never off track.
          const seen = changes(theirs, placesOf(theirs, samples));
          if (interrupted || wall === 'west') expect(TIMELINES[`${wall}-lap`].slice(0, seen.length)).toEqual(seen);
          else expect(seen, `${wall} ${seed}`).toEqual(TIMELINES[`${wall}-lap`]);
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'whatever route a learner takes, they are off track from the tick the lap is missed, and never before or without one',
    () => {
      const seen = { on: 0, off: 0 };
      const wrong: string[] = [];
      for (const world of SHADOW_LESSONS) {
        const example = examplePlayed(world);
        for (const on of example.filter(({ input }) => input.kind === 'walk').map((each) => each.beforeTick)) {
          const clicks = GROUND_CLICKS.filter((_, index) => FULL || index % 9 === on % 9);
          for (const inputs of [[], ...clicks.map((click) => [beforeTick(on, click)])]) {
            const { samples, passed, failed } = run(world, instead(example, on, inputs));
            const lost = [...placesOf(world, samples)].find(([, place]) => place.state === 'off-track');
            const lostOn = lost === undefined ? null : lost[0] + LONGRANGE_ON;
            if (lostOn !== failed || (lost === undefined) !== passed) {
              wrong.push(`${world.id}, run on ${on}: off track on ${lostOn}, missed on ${failed}`);
            }
            seen[passed ? 'on' : 'off'] += 1;
          }
        }
      }
      expect(wrong.slice(0, 20), `${wrong.length} wrong`).toEqual([]);
      // Many other routes stay on the lap.
      expect(seen.on).toBeGreaterThan(200);
      expect(seen.off).toBeGreaterThan(100);
    },
    PROOF_TIMEOUT_MS,
  );

  it('says why they are off track, and stays off: a clock or a facing that fits again is no proof', () => {
    const world = lessonOf('west-lap');
    const example = examplePlayed(world);
    const without = (...offsets: number[]) =>
      example.filter((each) => !offsets.includes(each.beforeTick - LONGRANGE_ON));
    const lost = (inputs: readonly TickInput[]) => {
      const places = [...placesOf(world, run(world, inputs).samples)];
      const from = places.findIndex(([, place]) => place.state === 'off-track');
      const reasons = new Set(
        places.slice(from).map(([, place]) => (place.state === 'off-track' ? place.reason : 'back')),
      );
      return [places[from][0], ...reasons];
    };
    expect(lost(without(26))).toEqual([29, OFF_TRACK.attacked]);
    expect(lost(without(30))).toEqual([30, OFF_TRACK.late]);
    // The wrong style shows as what it leads to.
    expect(lost(without(-3))).toEqual([1, OFF_TRACK.attacked]);
  });
});

describe.skipIf(!itemStatsAvailable())('the sign as a session shows it', () => {
  async function open(name: string, mode: 'solo' | 'guided' | 'watch') {
    const lesson = TECHS.find(({ id }) => id === `olm-shadow-${name}`)!;
    const host = new FakeHost(engineFor(lessonOf(name), await loadItemStats()));
    const session = new TrainingSession<FakeFrame>(lesson, host, mode);
    await host.settle();
    return { host, session, lap: () => session.getSnapshot().lap ?? null, view: () => session.getSnapshot() };
  }
  const word = (lap: LapView | null) =>
    lap === null
      ? null
      : `${lap.state} ${lap.current === null ? '-' : lap.parts[lap.current].label} ${lap.parts.map((part) => part.done).join('')}`;

  it('Watch shows the frame on screen, played or sought, backward too', async () => {
    const { session, view, lap } = await open('west-lap', 'watch');
    const at = (offset: number) => {
      const frames = view().transport!;
      // The first frame is the seek's own, the tick before the lesson's first.
      session.seek(offset + 6);
      expect(frames.length).toBeGreaterThan(offset + 6);
      return word(lap());
    };
    expect(word(lap())).toBe('setup LR 00000');
    expect(at(35)).toBe('active PULL 32300');
    expect(at(12)).toBe('active LR 30000');
    expect(at(60)).toBe('repeat LR 10000');
    expect(at(37)).toBe('active 3 32300');
    expect(at(-5)).toBe('setup LR 00000');
  });

  it.each([
    ['west-lap', ['LR', '2', 'PULL', '3', '1', 'LR']],
    ['east-lap', ['LR', 'TANK', '1', 'LR']],
  ] as const)("%s: Watch has a mark on each part's first cast, and one where the next cycle starts", async (name, tags) => {
    const { session, view, lap } = await open(name, 'watch');
    const { marks } = view().watch!.study!;
    expect(marks.map(({ tag }) => tag)).toEqual(tags);
    expect(marks.map(({ repeat }) => repeat)).toEqual(tags.map((_, index) => index === tags.length - 1));
    for (const { frame, tag, repeat, observation } of marks) {
      session.seek(frame!);
      const at = lap()!;
      expect([at.state, at.parts[at.current!].label, at.parts[at.current!].done]).toEqual([
        repeat ? 'repeat' : 'active',
        tag,
        1,
      ]);
      // The frame before it, the cast has not left.
      session.seek(frame! - 1);
      expect(lap()!.parts[lap()!.current!].done, tag).toBe(0);
      expect(observation).not.toMatch(/pull/);
    }
  });

  it('a Drill follows the casts the learner makes, starts again with each attempt, and claims nothing after its end', async () => {
    const { host, session, view, lap } = await open('west-lap', 'solo');
    expect(word(lap())).toBe('setup LR 00000');
    // Everything but the run after PULL.
    for (const { beforeTick: tick, input } of examplePlayed(lessonOf('west-lap'))) {
      if (tick - LONGRANGE_ON === 26) continue;
      host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input]);
    }
    session.start();
    const until = (offset: number) => host.tickUntil(() => host.engine.currentTick === LONGRANGE_ON + offset);
    until(24);
    expect(word(lap())).toBe('active PULL 32000');
    until(25);
    expect(word(lap())).toBe('active PULL 32100');
    expect(lap()).toMatchObject({ next: 3, reason: null });
    until(29);
    expect(lap()).toMatchObject({ state: 'off-track', current: null, next: null, reason: OFF_TRACK.attacked });
    expect(lap()!.parts.every((part) => part.done === 0)).toBe(true);
    host.tickUntil(() => view().phase === 'verdict', 100);
    expect(lap()).toBeNull();
    session.restart();
    await host.settle();
    expect(word(lap())).toBe('setup LR 00000');
  });

  it("counts nothing for a click: only the learner's own casts, a tick late or not at all, move a Drill on", async () => {
    const { host, session, lap } = await open('east-start', 'solo');
    session.start();
    // Longrange, then nothing: the example casts on, and the learner has not.
    host.tickUntil(() => host.engine.currentTick === LONGRANGE_ON - 1);
    host.learner(walkTo([31, 38]));
    expect(word(lap())).toBe('setup LR 00');
    host.tick();
    expect(lap()).toMatchObject({ state: 'off-track', reason: OFF_TRACK.late });
  });
});
