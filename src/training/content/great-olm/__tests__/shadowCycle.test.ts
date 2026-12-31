// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { isOlmMainFloorTile, lateralOffset, OLM_CYCLE_STEP } from '../../../../encounters/greatOlm/constants';
import {
  examplePlayed,
  FULL,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { walkTo } from '../../../tech';
import {
  actHead,
  attackReach,
  clawSpecial,
  type HeadAhead,
  headAttacked,
  headFacing,
  OLM_ACTS_EVERY,
  OLM_PART_IDS,
  type OlmWall,
  olmState,
  playerAttack,
  STYLE_INDEX,
} from '../binding';
import {
  LONGRANGE_ON,
  SHADOW_LAPS,
  SHADOW_SEEDS,
  STAYED_ACCURATE,
  STAYED_LONGRANGE,
  shadowFacing,
  shadowSituation,
  wholeLap,
} from '../shadowCycle';
import { shadowTile } from '../shadowTiles';
import { SHADOW_LESSONS, spanOf } from './shadowLessons';

/**
 * The 5-tick mage hand's two laps on the engine with the game's item stats, and each lesson as a part of
 * one: what each cast, drag and turn is on the pinned fights, that no roll can fail a correct lap, and what
 * the Longrange cast, the drags and the thrall are for. Offsets count from the lap's Longrange cast.
 */
setUpProofEngine();

const WALLS: readonly OlmWall[] = ['west', 'east'];
const worldOf = (wall: OlmWall): Tech => SHADOW_LESSONS.find((world) => world.id === `olm-shadow-${wall}-lap`)!;
const lapTicks = (wall: OlmWall) => wholeLap(wall).until;
const endOf = (wall: OlmWall) => LONGRANGE_ON + lapTicks(wall);
/** Where the Longrange cast is made from. */
const outOfSight = (wall: OlmWall) => shadowTile(wall, wall === 'west' ? 'blank' : 'LR');

/** `wall`'s whole lap on `seed`'s fight, the encounter's rolls and the player's alike. */
function onSeed(wall: OlmWall, seed: number): ProofWorld {
  const situation = shadowSituation(wholeLap(wall), { seed });
  return { name: `${wall} ${seed}`, world: { ...worldOf(wall), situation }, example: [] };
}
const examples = new Map<OlmWall, TickInput[]>();
/** The example's inputs by tick: none depends on a roll. */
function exampleOf(wall: OlmWall): TickInput[] {
  let inputs = examples.get(wall);
  if (inputs === undefined) {
    inputs = examplePlayed(worldOf(wall));
    examples.set(wall, inputs);
  }
  return inputs;
}
const lap = (wall: OlmWall, seed: number, inputs = exampleOf(wall), world = onSeed(wall, seed)) =>
  play(world, endOf(wall), scripted(inputs));

const offsetsOf = (samples: readonly Sample[], test: (sample: Sample) => boolean) =>
  samples.filter(test).map((sample) => sample.tick - LONGRANGE_ON);
const attacksIn = (samples: readonly Sample[]) => offsetsOf(samples, headAttacked);
const specialsIn = (samples: readonly Sample[]) => offsetsOf(samples, (sample) => clawSpecial(sample) !== null);
const castsIn = (samples: readonly Sample[]) => offsetsOf(samples, (sample) => playerAttack(sample, 'mage', 'magic'));
const handHp = (sample: Sample) => sample.state.npcs.find((npc) => npc.id === OLM_PART_IDS.mage)?.hp ?? 0;
/** The hits on the mage hand that dealt nothing, by whose they were. */
function zeroes(samples: readonly Sample[]) {
  const { damageHistory } = samples[samples.length - 1].state;
  const on = damageHistory.filter((hit) => hit.targetId === OLM_PART_IDS.mage && hit.effectiveDamage === 0);
  return {
    splashes: on.filter((hit) => hit.via !== 'thrall').length,
    thrall: on.filter((hit) => hit.via === 'thrall').length,
  };
}

/** Whether his head on `tick` is where the example's lap, played over and over, has it. */
const facesAs = (wall: OlmWall, length: number, samples: readonly Sample[], tick: number) => {
  const lapped = tick <= LONGRANGE_ON ? tick : LONGRANGE_ON + ((tick - LONGRANGE_ON) % length);
  return headFacing(sampleOn(samples, tick)) === shadowFacing(wall, lapped);
};

const EXPECTED = {
  // Twelve casts after the Longrange one, the twelfth the next Longrange cast.
  west: { casts: [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60], attacks: [], drags: [15, 25, 40, 50] },
  east: { casts: [0, 5, 10, 15, 20, 25, 30, 35, 40], attacks: [17], drags: [15, 30] },
} as const;

/** The packs' own route, by the runs it makes to other tiles: `Mage Mid / Turn`, and all the way back each time. */
const PACK_RUNS: Readonly<Record<OlmWall, Readonly<Record<number, Tile>>>> = {
  west: { 1: [28, 43], 6: [33, 50], 17: [33, 50], 26: [28, 43], 31: [33, 50], 41: [35, 49], 53: [33, 50] },
  east: { 1: [37, 45], 6: [31, 38], 16: [37, 45], 21: [30, 39], 33: [31, 38] },
};
const packRoute = (wall: OlmWall): TickInput[] =>
  exampleOf(wall).map((each) => {
    const to = PACK_RUNS[wall][each.beforeTick - LONGRANGE_ON];
    return to === undefined ? each : { ...each, input: walkTo(to) };
  });

const THRALL: TakeInput = { kind: 'action', action: { type: 'castThrall', spellName: 'Resurrect Greater Ghost' } };
/** `lap` played over and over through `end`, the thrall cast again each time it runs out. */
function overAndOver(wall: OlmWall, inputs: readonly TickInput[], end: number): TickInput[] {
  const length = SHADOW_LAPS[wall].longrange;
  const again = inputs.filter(({ beforeTick: tick }) => tick > LONGRANGE_ON);
  const made = [...inputs];
  for (let by = length; by < end; by += length) {
    made.push(...again.map((each) => ({ ...each, beforeTick: each.beforeTick + by })));
  }
  for (let tick = 105; tick < end; tick += 100) made.push({ beforeTick: tick, input: THRALL });
  return made.sort((a, b) => a.beforeTick - b.beforeTick);
}

/** The offsets of the casts that move the learner as they leave. */
const dragsIn = (samples: readonly Sample[]) =>
  offsetsOf(samples.slice(1), (sample) => {
    const before = sampleOn(samples, sample.tick - 1).state.playerPosition;
    return playerAttack(sample, 'mage', 'magic') && String(before) !== String(sample.state.playerPosition);
  });
/** The first cast after each stay past the middle: the ones made on the way back from there. */
function castsOnTheWayBack(wall: OlmWall, samples: readonly Sample[]): number[] {
  const casts: number[] = [];
  let back = false;
  for (const [index, sample] of samples.entries()) {
    const stood = samples[index - 1]?.state.playerPosition;
    if (back && stood !== undefined && lateralOffset(wall, stood[1]) >= 0 && playerAttack(sample, 'mage', 'magic')) {
      casts.push(sample.tick - LONGRANGE_ON);
      back = false;
    }
    if (lateralOffset(wall, sample.state.playerPosition[1]) < 0) back = true;
  }
  return casts;
}

describe.skipIf(!WITH_ITEM_STATS)('the Shadow laps on the engine', () => {
  it.each(WALLS)('%s: every cast on its tick, his attacks, the drags and every turn', (wall) => {
    const { casts, attacks, drags } = EXPECTED[wall];
    const { samples, passed } = lap(wall, SHADOW_SEEDS[wall]);
    expect(passed).toBe(true);
    expect(castsIn(samples)).toEqual(casts);
    expect(attacksIn(samples)).toEqual(attacks);
    expect(specialsIn(samples)).toEqual([]);
    expect(dragsIn(samples)).toEqual(drags);
    for (const sample of samples)
      expect(headFacing(sample), `tick ${sample.tick}`).toBe(shadowFacing(wall, sample.tick));
    // He turns on every action but the one he attacks on.
    const turns = samples.filter(
      (sample, index) =>
        index > 0 && headFacing(sample) !== headFacing(samples[index - 1]) && sample.tick > LONGRANGE_ON,
    );
    expect(turns).toHaveLength((lapTicks(wall) - 1) / 4 + 1 - attacks.length);
    // The lap ends where it began, a whole lap on, out of his sight and on Longrange.
    for (const offset of [0, SHADOW_LAPS[wall].longrange]) {
      const { state } = sampleOn(samples, LONGRANGE_ON + offset);
      expect(state.playerPosition).toEqual(outOfSight(wall));
      expect(state.selectedAttackStyleIndex).toBe(1);
    }
    // The hand has health to spare on the pinned fight.
    expect(handHp(samples[samples.length - 1])).toBeGreaterThan(300);
  });

  it(
    'no splash, thrall hit or roll of his fails a correct lap, on any seed',
    () => {
      for (const wall of WALLS) {
        const seen = { laps: 0, splashes: 0, thrall: 0, dead: 0 };
        const failures: string[] = [];
        for (let seed = 1; seed <= (FULL ? 400 : 60); seed++) {
          const { samples, passed, failed } = lap(wall, seed);
          const dead = samples.find((sample) => handHp(sample) === 0);
          if (dead !== undefined) {
            // Only a fight whose hand dies within the lap cannot finish it, and nothing went wrong until then.
            seen.dead += 1;
            if (failed !== null && failed < dead.tick) failures.push(`${wall} ${seed}: failed on ${failed}`);
            continue;
          }
          const zero = zeroes(samples);
          seen.laps += 1;
          if (zero.splashes > 0) seen.splashes += 1;
          if (zero.thrall > 0) seen.thrall += 1;
          if (passed !== true || String(attacksIn(samples)) !== String(EXPECTED[wall].attacks)) {
            failures.push(`${wall} ${seed}: failed on ${failed}, attacks ${attacksIn(samples)}`);
          }
        }
        expect(failures).toEqual([]);
        // Splashes and thrall zeros are among them.
        expect(seen.splashes, wall).toBeGreaterThan(seen.laps / 4);
        expect(seen.thrall, wall).toBeGreaterThan(seen.laps / 2);
        expect(seen.dead, wall).toBeLessThan(seen.laps / 10);
        if (FULL) process.stdout.write(`shadow laps ${wall} ${JSON.stringify(seen)}\n`);
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it.each([
    ['west-start', [10, 20], [15]],
    ['west-lap', [10, 20, 35, 45, 55], [15, 25, 40, 50]],
    ['west-pull', [35], [25]],
    ['west-three-one', [45, 55], [40, 50]],
    ['east-start', [10, 25], [15]],
    ['east-lap', [10, 25, 35], [15, 30]],
    ['east-one', [35], [30]],
  ] as const)('%s: no cast on the way back from past the middle drags the learner', (name, back, drags) => {
    const world = SHADOW_LESSONS.find(({ id }) => id === `olm-shadow-${name}`)!;
    const { wall, until } = spanOf(world);
    const { samples } = play({ name, world, example: [] }, LONGRANGE_ON + until, scripted(examplePlayed(world)));
    expect(castsOnTheWayBack(wall, samples)).toEqual(back);
    expect(dragsIn(samples)).toEqual(drags);
  });

  it('the turns need the drags of 2, PULL, 3 and 1 on the West wall and of 1 on the East, and no other', () => {
    const floor = Array.from({ length: 10 * 19 }, (_, index): Tile => [28 + (index % 10), 34 + Math.floor(index / 10)]);
    const tiles = floor.filter(([x, y]) => isOlmMainFloorTile(x, y));
    for (const wall of WALLS) {
      const { longrange, attack } = SHADOW_LAPS[wall];
      const start = sampleOn(lap(wall, SHADOW_SEEDS[wall]).samples, LONGRANGE_ON);
      const reach = {
        accurate: attackReach(start, 'mage', STYLE_INDEX.shadow)!,
        longrange: attackReach(start, 'mage', 1)!,
      };
      const { headDirection, cycleStep, shiftedAuto } = olmState(start)!;
      type Place = { readonly tile: Tile; readonly head: Omit<HeadAhead, 'hit'> };
      /** Whether any route at all plays the lap with a drag only where `mayDrag` has one: two tiles a tick, any way. */
      const playable = (mayDrag: (offset: number) => boolean): boolean => {
        let places: Place[] = [
          { tile: outOfSight(wall), head: { direction: headDirection, step: cycleStep, shiftedAuto } },
        ];
        for (let offset = 1; offset <= longrange + 1; offset++) {
          const next = new Map<string, Place>();
          for (const { tile, head: before } of places) {
            let head = before;
            if ((offset - 1) % OLM_ACTS_EVERY === 0) {
              const acted = actHead(wall, 'mage', { ...before, hit: true }, tile);
              const special = before.step === OLM_CYCLE_STEP.SPECIAL && acted.seen;
              if (special || (acted.attacks && offset !== attack)) continue;
              head = acted.head;
            }
            let after = tiles.filter(([x, y]) => Math.max(Math.abs(x - tile[0]), Math.abs(y - tile[1])) <= 2);
            if (offset % 5 === 0) {
              const on = offset === longrange ? reach.longrange : reach.accurate;
              after = [mayDrag(offset) ? on.after(tile, 1, false) : tile].filter((at) => on.inReach(at));
            }
            for (const at of after)
              next.set(`${at}|${head.direction}|${head.step}|${head.shiftedAuto}`, { tile: at, head });
          }
          places = [...next.values()];
        }
        return places.length > 0;
      };
      const needed = wall === 'west' ? [15, 25, 40, 50] : [30];
      expect(
        playable((offset) => needed.includes(offset)),
        wall,
      ).toBe(true);
      for (const cast of needed)
        expect(
          playable((offset) => offset !== cast),
          `${wall} ${cast}`,
        ).toBe(false);
    }
  });

  it("the packs' own route still passes, each cast on the same tick, with its extra drags", () => {
    const drags = { west: [10, 15, 25, 35, 40, 45, 50], east: [10, 15, 25, 30] };
    for (const wall of WALLS) {
      const { samples, passed } = lap(wall, SHADOW_SEEDS[wall], packRoute(wall));
      expect(passed, wall).toBe(true);
      expect(castsIn(samples)).toEqual(EXPECTED[wall].casts);
      expect(attacksIn(samples)).toEqual(EXPECTED[wall].attacks);
      expect(dragsIn(samples)).toEqual(drags[wall]);
    }
  });

  it("no run has to start sooner than on the packs' route", () => {
    for (const wall of WALLS) {
      const isRun = ({ input }: TickInput) => input.kind === 'walk';
      /** The latest `run` can start before the next run or cast, with every other input on its tick. */
      const latest = (inputs: readonly TickInput[], on: number): number => {
        const next = inputs.find(
          ({ beforeTick: tick, input }) =>
            tick > on && (input.kind !== 'action' || input.action.type !== 'attackStyleChange'),
        )!.beforeTick;
        let start = on;
        while (start + 1 < next) {
          const made = inputs.map((each) =>
            isRun(each) && each.beforeTick === on ? { ...each, beforeTick: start + 1 } : each,
          );
          if (lap(wall, SHADOW_SEEDS[wall], made).passed !== true) break;
          start += 1;
        }
        return start - LONGRANGE_ON;
      };
      const starts = (inputs: readonly TickInput[]) =>
        inputs.filter(isRun).map(({ beforeTick: on }) => latest(inputs, on));
      const [ours, theirs] = [exampleOf(wall), packRoute(wall)].map(starts);
      expect(ours).toHaveLength(theirs.length);
      ours.forEach((start, index) => {
        expect(start, `${wall}, run ${index}`).toBeGreaterThanOrEqual(theirs[index]);
      });
    }
  });

  it(
    'lap after lap until the hand dies, every cast leaves on its tick and he attacks only on TANK, on any seed',
    () => {
      for (const wall of WALLS) {
        const length = SHADOW_LAPS[wall].longrange;
        const end = LONGRANGE_ON + 6 * length;
        const inputs = scripted(overAndOver(wall, exampleOf(wall), end));
        const seen = { fights: 0, laps: 0, secondLaps: 0, casts: 0 };
        for (let seed = 1; seed <= (FULL ? 400 : 60); seed++) {
          const { samples } = play(onSeed(wall, seed), end, inputs);
          const dies = samples.findIndex((sample) => handHp(sample) === 0);
          expect(dies, `${wall} ${seed}: the hand outlived the laps`).toBeGreaterThan(0);
          const alive = samples.slice(0, dies);
          const last = alive[alive.length - 1].tick - LONGRANGE_ON;
          const casts = Array.from({ length: Math.floor(last / 5) + 1 }, (_, index) => index * 5);
          expect(castsIn(alive), `${wall} ${seed}`).toEqual(casts);
          expect(specialsIn(alive), `${wall} ${seed}`).toEqual([]);
          const { attack } = SHADOW_LAPS[wall];
          const tanked = casts.filter((offset) => attack !== null && offset % length === 15 && offset + 2 <= last);
          expect(attacksIn(alive), `${wall} ${seed}`).toEqual(tanked.map((offset) => offset + 2));
          seen.fights += 1;
          seen.laps += Math.floor(last / length);
          seen.casts += casts.length;
          // Past the turn after the second lap's Longrange cast, which is where an odd lap can differ.
          if (last > length + 5) seen.secondLaps += 1;
        }
        expect(seen.secondLaps, wall).toBeGreaterThan(seen.fights / 2);
        if (process.env.SHADOW_LAPS) process.stdout.write(`shadow ${wall} to the death ${JSON.stringify(seen)}\n`);
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'asks nothing before the Longrange cast: a learner who only waits is never attacked in the setup',
    () => {
      for (const wall of WALLS) {
        for (let seed = 1; seed <= (FULL ? 400 : 60); seed++) {
          const { samples } = play(onSeed(wall, seed), LONGRANGE_ON, () => []);
          expect([...attacksIn(samples), ...specialsIn(samples)], `${wall} ${seed}`).toEqual([]);
          expect(samples[samples.length - 1].state.playerPosition).toEqual(outOfSight(wall));
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it('on Accurate the Longrange cast drags them into his sight and he attacks; on Longrange they stay', () => {
    for (const wall of WALLS) {
      const stayed = exampleOf(wall).filter(
        ({ input }) => input.kind !== 'action' || input.action.type !== 'attackStyleChange',
      );
      const { samples, passed, failed, reason } = lap(wall, SHADOW_SEEDS[wall], stayed);
      expect(castsIn(samples)[0]).toBe(0);
      expect(sampleOn(samples, LONGRANGE_ON).state.playerPosition).not.toEqual(outOfSight(wall));
      expect(attacksIn(samples)[0]).toBe(1);
      expect({ passed, failed, reason }).toEqual({
        passed: false,
        failed: LONGRANGE_ON + 1,
        reason: `LR: ${STAYED_ACCURATE}`,
      });
    }
  });

  it.each(
    SHADOW_LESSONS.map((world) => [world.id, world] as const),
  )('%s is its own part of the lap: the same fight, tick for tick', (_id, world) => {
    const { wall, from, until } = spanOf(world);
    const whole = lap(wall, SHADOW_SEEDS[wall]).samples;
    const { samples, passed } = play(
      { name: world.id, world, example: [] },
      LONGRANGE_ON + until,
      scripted(examplePlayed(world)),
    );
    expect(passed).toBe(true);
    expect(samples[0].tick).toBe(LONGRANGE_ON + from);
    const shown = (sample: Sample) => [sample.tick, sample.state.playerPosition, headFacing(sample), handHp(sample)];
    // The lap's next run is clicked for the last tick, so only the ticks before it are the same.
    expect(samples.slice(0, -1).map(shown)).toEqual(
      whole.filter(({ tick }) => tick >= LONGRANGE_ON + from && tick < LONGRANGE_ON + until).map(shown),
    );
  });

  it(
    "a Drill of any step passes when played right, or isn't counted because the hand died, on any seed",
    () => {
      // By default the fights whose hand dies within the west lap, and a few more; all 400 with `TRAINING_ANSWERS=full`.
      const seeds = FULL ? Array.from({ length: 400 }, (_, index) => index + 1) : [1, 2, 3, 6, 83, 92, 313, 386];
      const failures: string[] = [];
      const cut: Record<string, number[]> = {};
      for (const lesson of SHADOW_LESSONS) {
        const span = spanOf(lesson);
        const inputs = scripted(examplePlayed(lesson));
        for (const seed of seeds) {
          const world = { ...lesson, situation: shadowSituation(span, { seed }) };
          const { passed, interrupted, failed, reason, samples } = play(
            { name: `${lesson.id} ${seed}`, world, example: [] },
            LONGRANGE_ON + span.until,
            inputs,
            'practice',
          );
          if (interrupted) cut[lesson.id] = [...(cut[lesson.id] ?? []), seed];
          const dead = samples.some((sample) => handHp(sample) === 0);
          if (interrupted ? !dead : passed !== true) failures.push(`${lesson.id} ${seed}: ${failed} ${reason}`);
        }
      }
      expect(failures).toEqual([]);
      // Two die on 56, as the lap runs back from its last drag, and three on its last cast.
      expect(cut).toEqual({ 'olm-shadow-west-lap': [6, 83, 92, 313, 386], 'olm-shadow-west-three-one': [92, 313] });
    },
    PROOF_TIMEOUT_MS,
  );

  it('every marked tile earns its place: without its drag, or run a tick late from PULL, Olm attacks', () => {
    const cut = (wall: OlmWall, ...offsets: number[]) =>
      exampleOf(wall).filter((each) => !offsets.includes(each.beforeTick - LONGRANGE_ON));
    const firstAttack = (wall: OlmWall, inputs: readonly TickInput[]) =>
      attacksIn(lap(wall, SHADOW_SEEDS[wall], [...inputs]).samples).find((on) => on !== EXPECTED[wall].attacks[0]);
    // Without 2, 3 and 1 with Olm west; without 1 with Olm east.
    expect([13, 37, 49].map((offset) => firstAttack('west', cut('west', offset)))).toEqual([17, 41, 53]);
    expect(firstAttack('east', cut('east', 29))).toBe(33);
    // PULL: on Longrange it does not pull, and the same run is too short.
    const style = (tick: number, index: number): TickInput => ({
      beforeTick: LONGRANGE_ON + tick,
      input: { kind: 'action', action: { type: 'attackStyleChange', index } },
    });
    expect(firstAttack('west', [...exampleOf('west'), style(24, 1), style(27, 0)])).toBe(29);
    // The pull from 3 is out of his sight by itself, with no run.
    expect(firstAttack('west', cut('west', 41))).toBeGreaterThan(41);
  });

  it('gives what follows a first attack no advice of its own: only the cast that caused it is to be fixed', () => {
    for (const wall of WALLS) {
      const stayed = exampleOf(wall).filter(
        ({ beforeTick: tick, input }) =>
          tick > LONGRANGE_ON || input.kind !== 'action' || input.action.type !== 'attackStyleChange',
      );
      const { samples } = lap(wall, SHADOW_SEEDS[wall], stayed);
      const start = sampleOn(samples, LONGRANGE_ON + wholeLap(wall).from);
      const { avoid } = worldOf(wall).sections[0].goal;
      const said = samples
        .filter((sample) => sample.tick >= start.tick)
        .flatMap((sample) => avoid.map((h) => h.observe(sample, { start, offset: sample.tick - start.tick })))
        .filter((reason) => reason !== null);
      expect(said[0], wall).toBe(`LR: ${STAYED_ACCURATE}`);
      expect(said.length, wall).toBeGreaterThan(1);
      expect(
        said.filter((reason) => String(reason).includes('sooner')),
        wall,
      ).toEqual([]);
    }
  });

  it('left on Longrange, the first drag does not come and he attacks: 12:0 on 17, 8:1 on 33', () => {
    for (const [wall, on, part] of [
      ['west', 17, '2'],
      ['east', 33, '1'],
    ] as const) {
      const stayed = exampleOf(wall).filter(
        ({ beforeTick: tick, input }) =>
          tick <= LONGRANGE_ON || input.kind !== 'action' || input.action.type !== 'attackStyleChange',
      );
      const { failed, reason } = lap(wall, SHADOW_SEEDS[wall], stayed);
      expect({ failed, reason }, wall).toEqual({ failed: LONGRANGE_ON + on, reason: `${part}: ${STAYED_LONGRANGE}` });
    }
  });

  it(
    'without a thrall and with no splash, 12:0 fails on every other lap and 8:1 on none',
    () => {
      for (const wall of WALLS) {
        const length = SHADOW_LAPS[wall].longrange;
        const once = exampleOf(wall);
        const twice = [
          ...once,
          ...once
            .filter(({ beforeTick: tick }) => tick > LONGRANGE_ON)
            .map((each) => ({ ...each, beforeTick: each.beforeTick + length })),
        ];
        const seen = { clean: 0, splashed: 0 };
        for (let seed = 1; seed <= (FULL ? 400 : 60); seed++) {
          const fight = onSeed(wall, seed);
          const { situation } = fight.world;
          const prefix = situation.prefix.filter(
            ({ input }) => input.kind !== 'action' || input.action.type !== 'castThrall',
          );
          const alone = { ...fight, world: { ...fight.world, situation: { ...situation, prefix } } };
          const { samples } = play(alone, LONGRANGE_ON + 2 * length, scripted(twice));
          const dead = samples.find((sample) => handHp(sample) === 0)?.tick ?? Number.POSITIVE_INFINITY;
          const wrong = samples.find(({ tick }) => tick >= dead || !facesAs(wall, length, samples, tick));
          const failed = wrong === undefined || wrong.tick >= dead ? null : wrong.tick - LONGRANGE_ON;
          if (zeroes(samples).splashes > 0) {
            if (failed !== null && failed !== length + 5) seen.splashed += 1;
            continue;
          }
          // His turn on 1 keeps the Longrange cast's hit where it takes an auto's place, and that hit turns
          // him again on 5, before the next cast leaves. 60 ticks later the turn is on a free step, which
          // forgets it; 40 ticks keep it on an auto.
          if (wall === 'west' && dead <= LONGRANGE_ON + length + 5) continue;
          seen.clean += 1;
          expect(failed, `${wall} ${seed}`).toBe(wall === 'west' ? length + 5 : null);
        }
        expect(seen.clean, wall).toBeGreaterThan(5);
        // A splash is what the thrall covers on either wall.
        expect(seen.splashed, wall).toBeGreaterThan(0);
      }
    },
    PROOF_TIMEOUT_MS,
  );
});
