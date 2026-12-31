// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { asPlayed } from '../../../__tests__/lessonFixtures';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { inWorld } from '../../../__tests__/sessionFixtures';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import { practicesOpenEnded } from '../../../judge';
import type { Sample, Situation, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { spokenLines } from '../../../pointer';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import { practiceOffers, type TrainingSessionView } from '../../../sessionView';
import { beforeTick, sectionCycles, techVariation, variationName, variationsOf, walkTo } from '../../../tech';
import acid from '../acid.tech';
import {
  clawSpecial,
  HEAD_ATTACK_CHECK,
  headAttacked,
  headFacing,
  headTurned,
  OLM_PART_IDS,
  type OlmWall,
  olmState,
  playerAttack,
} from '../binding';
import flameWall from '../flame-wall.tech';
import cycleControls from '../melee-cycle.controls';
import meleeCycle from '../melee-cycle.tech';
import meleeRecover from '../melee-recover.tech';
import setupControls from '../melee-setup.controls';
import meleeSetup from '../melee-setup.tech';
import specialControls from '../melee-special.controls';
import meleeSpecial from '../melee-special.tech';
import turnControls from '../melee-turn.controls';
import meleeTurn from '../melee-turn.tech';
import {
  ATTACK,
  cleanFacing,
  FIRST_LAP_TICK,
  LAP,
  LAP_TICKS,
  lapStart,
  MELEE_HAND_DOWN,
  meleeHandFalls,
  meleeMatch,
  meleeSituation,
  olmAttacks,
  olmRestsOnMelee,
  routeInputs,
  swingAfterTurn,
  WALLS,
} from '../meleeCycle';
import { type StandardLabel, standardTile } from '../standardTiles';
import teleportPortal from '../teleport-portal.tech';
import { standsOn } from './olmProof';

/**
 * The 4:1 melee hand method on the engine the app plays, with the game's item stats, on both walls: the
 * route's absolute ticks, tiles, lance attacks and Olm's head, the same swings when the attack is left on
 * as when the encounter's own method test resets it, the mistakes the lessons fail and the alternatives
 * they pass, the clean route through the melee hand's death, and the four lessons in Guided and in
 * practice, where a miss offers the half of the lap it was made in.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const LANCE = 22978;

/** The 4:1 fight on `wall` from its first tick, then `inputs` by absolute tick through `through`: every sample, retained. */
function play(wall: OlmWall, inputs: readonly TickInput[], through: number) {
  const situation: Situation = meleeSituation(wall, { throughTick: 1 });
  const lesson = { id: 'olm-melee-proof', situation } as unknown as Tech;
  const engine = plainEngineFor(lesson, itemStats);
  const driver = new TrainingDriver(engine);
  const samples = [retainSample(driver.applySituation(lesson).sample)];
  for (let tick = situation.throughTick + 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    samples.push(retainSample(sample));
  }
  return { samples, engine, driver };
}

const at = (samples: readonly Sample[], tick: number): Sample => {
  const sample = samples.find((each) => each.tick === tick);
  if (sample === undefined) throw new Error(`no sample of tick ${tick}`);
  return sample;
};
const ticksWhere = (samples: readonly Sample[], test: (sample: Sample) => boolean) =>
  samples.filter(test).map((sample) => sample.tick);
const swings = (samples: readonly Sample[]) => ticksWhere(samples, (sample) => playerAttack(sample, 'melee', 'melee'));
const headAttacks = (samples: readonly Sample[]) => ticksWhere(samples, headAttacked);
const specials = (samples: readonly Sample[]) => ticksWhere(samples, (sample) => clawSpecial(sample) !== null);
const turns = (samples: readonly Sample[]) =>
  samples.flatMap((sample) => {
    const turn = headTurned(sample);
    return turn === null ? [] : [`${sample.tick} ${turn.from}->${turn.to}`];
  });
const meleeHandDied = (sample: Sample) =>
  sample.events.some((event) => event.type === 'actor_died' && event.actorId === OLM_PART_IDS.melee);
const lapTick = (lap: number, offset: number) => FIRST_LAP_TICK + LAP_TICKS * lap + offset;

/** The route with the input on `tick` replaced by `input` (dropped for null), or moved to `to`. */
function routeWith(wall: OlmWall, laps: number, tick: number, change: { input?: TakeInput | null; to?: number }) {
  return routeInputs(wall, laps).flatMap((each): TickInput[] => {
    if (each.beforeTick !== tick) return [each];
    if (change.input === null) return [];
    return [beforeTick(change.to ?? tick, change.input ?? each.input)];
  });
}

const tile = (wall: OlmWall, label: StandardLabel): Tile => standardTile(wall, label);

describe('the route tiles', () => {
  it('are the Solo Standard packs’ tiles on each wall', () => {
    expect(
      ['Pinky', 'Thumb', 'Mage Back', 'Mage Mid / Turn'].map((label) => tile('east', label as StandardLabel)),
    ).toEqual([
      [37, 38],
      [37, 41],
      [37, 43],
      [37, 45],
    ]);
    expect(
      ['Pinky', 'Thumb', 'Mage Back', 'Mage Mid / Turn'].map((label) => tile('west', label as StandardLabel)),
    ).toEqual([
      [28, 50],
      [28, 47],
      [28, 45],
      [28, 43],
    ]);
  });

  it('has Olm facing as the route plays him, tick by tick', () => {
    expect([6, 7, 10, 11, 18, 19, 30, 31, 34, 35].map(cleanFacing)).toEqual([
      'MIDDLE',
      'RIGHT',
      'RIGHT',
      'MIDDLE',
      'MIDDLE',
      'RIGHT',
      'RIGHT',
      'MIDDLE',
      'MIDDLE',
      'RIGHT',
    ]);
  });
});

describe('the lines over the example’s head', () => {
  it('are each up long enough to read, in every lesson and world', () => {
    const others = [meleeRecover, teleportPortal, acid, flameWall];
    for (const lesson of [...LESSONS, ...others]) {
      for (const world of variationsOf(lesson)) {
        for (const section of world.sections) {
          const lines = section.example.map((input) => ({
            tick: input.beforeOffset,
            tellTick: input.beforeOffset - 1,
            say: input.decision === undefined ? null : input.say === undefined ? input.decision : input.say,
          }));
          const spoken = spokenLines(lines);
          lines.forEach((line, index) => {
            if (line.say !== null) expect(spoken[index], `${lesson.id} ${section.id}: ${line.say}`).not.toBeNull();
          });
        }
      }
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the 4:1 route on the engine, with the game item stats', () => {
  for (const wall of WALLS) {
    describe(`${wall} wall`, () => {
      it(
        'sets up, then laps with four lance attacks, one head attack on Thumb and no claw special',
        () => {
          const { samples } = play(wall, routeInputs(wall, 3), lapTick(3, 0));
          // The setup: the run lands on Mage Mid / Turn on 10, the attack from there walks back to Thumb by 12.
          expect(at(samples, 6).state.playerPosition).toEqual(tile(wall, 'Pinky'));
          expect(standsOn(at(samples, 10), 'Mage Mid / Turn')).toBe(true);
          expect(at(samples, 11).state.playerPosition).toEqual(tile(wall, 'Mage Back'));
          expect(standsOn(at(samples, 12), 'Thumb')).toBe(true);
          expect(standsOn(at(samples, 18), 'Pinky')).toBe(true);
          for (let lap = 0; lap < 3; lap++) {
            expect(standsOn(at(samples, lapTick(lap, LAP.pinkyAttack)), 'Pinky')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.onThumb - 1)), 'Thumb')).toBe(false);
            expect(standsOn(at(samples, lapTick(lap, LAP.onThumb)), 'Thumb')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.onTurn - 1)), 'Mage Back')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.onTurn)), 'Mage Mid / Turn')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.turnAttack)), 'Mage Back')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.dragAttack)), 'Thumb')).toBe(true);
            expect(standsOn(at(samples, lapTick(lap, LAP.onPinky - 1)), 'Pinky')).toBe(false);
            expect(standsOn(at(samples, lapTick(lap, LAP.onPinky)), 'Pinky')).toBe(true);
            const inLap = samples.filter(
              (sample) => sample.tick > lapTick(lap, 0) && sample.tick <= lapTick(lap + 1, 0),
            );
            expect(swings(inLap)).toHaveLength(4);
            expect(headAttacks(inLap)).toEqual([lapTick(lap, LAP.olmAttack)]);
            expect(standsOn(at(samples, lapTick(lap, LAP.olmAttack) - 1), 'Thumb')).toBe(true);
          }
          expect(swings(samples)).toEqual([12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64]);
          for (const tick of swings(samples)) {
            expect(
              at(samples, tick).events.find((event) => event.type === 'attack_started' && event.sourceId === 'player'),
            ).toMatchObject({ targetId: OLM_PART_IDS.melee, weaponId: LANCE, style: 'melee' });
          }
          expect(headAttacks(samples)).toEqual([15, 23, 39, 55]);
          expect(turns(samples)).toEqual([
            '7 MIDDLE->RIGHT',
            '11 RIGHT->MIDDLE',
            '19 MIDDLE->RIGHT',
            '31 RIGHT->MIDDLE',
            '35 MIDDLE->RIGHT',
            '47 RIGHT->MIDDLE',
            '51 MIDDLE->RIGHT',
            '63 RIGHT->MIDDLE',
            '67 MIDDLE->RIGHT',
          ]);
          expect(specials(samples)).toEqual([]);
          // The route keeps the ghost's model of Olm: his facing and the lance's readiness match it on every tick.
          for (const sample of samples) {
            expect(meleeMatch(sample, { tile: sample.state.playerPosition }), `tick ${sample.tick}`).toEqual({
              kind: 'aligned',
            });
          }
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'swings on the same ticks, with the same hits, as the encounter’s method test that resets the attack',
        () => {
          const laps = 3;
          const held = play(wall, routeInputs(wall, laps), lapTick(laps, 0));
          const reset = helperRun(wall, laps);
          expect(swings(reset.samples)).toEqual(swings(held.samples));
          expect(headAttacks(reset.samples)).toEqual(headAttacks(held.samples));
          expect(turns(reset.samples)).toEqual(turns(held.samples));
          const clawHp = (samples: readonly Sample[]) =>
            samples.map((sample) => sample.state.npcs.find((npc) => npc.id === OLM_PART_IDS.melee)?.hp);
          expect(clawHp(reset.samples)).toEqual(clawHp(held.samples));
          expect(reset.samples.map((sample) => sample.state.playerPosition)).toEqual(
            held.samples.map((sample) => sample.state.playerPosition),
          );
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'starts each cycle on Olm’s special step, on his own clock even after a broken cycle',
        () => {
          const clean = play(wall, routeInputs(wall, 3), lapTick(3, 0)).samples;
          const starts = (samples: readonly Sample[]) => ticksWhere(samples, (sample) => lapStart(16).matches(sample));
          expect(starts(clean)).toEqual([19, 35, 51, 67]);
          expect(ticksWhere(clean, (sample) => olmRestsOnMelee(4).matches(sample))[0]).toBe(10);
          expect(ticksWhere(clean, (sample) => olmAttacks(2).matches(sample))).toEqual([23, 39, 55]);
          expect(ticksWhere(clean, (sample) => swingAfterTurn(2).matches(sample))).toEqual([12, 32, 48, 64]);
          // Left on Thumb from the lap's second attack there: Olm attacks and casts, and his clock runs on.
          const idle = play(
            wall,
            routeInputs(wall, 3).filter((input) => input.beforeTick < 28),
            lapTick(3, 0),
          ).samples;
          expect(specials(idle)).toEqual([35, 51, 67]);
          expect(starts(idle)).toEqual([19, 35, 51, 67]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'gives Olm another attack and his special for each tick late or wrong tile, and none for the alternatives',
        () => {
          const through = lapTick(1, 0);
          const clean = play(wall, routeInputs(wall, 1), through).samples;
          const runToTurn = lapTick(0, LAP.toTurn);
          const turnAttack = lapTick(0, LAP.turnAttack);
          const runToPinky = lapTick(0, LAP.toPinky);

          // Mage Back instead of Mage Mid / Turn: still in his sight facing the melee hand.
          const back = play(wall, routeWith(wall, 1, runToTurn, { input: walkTo(tile(wall, 'Mage Back')) }), through);
          expect(back.samples.find((sample) => sample.tick === 30)?.state.playerPosition).toEqual(
            tile(wall, 'Mage Back'),
          );
          expect(headAttacks(back.samples)).toEqual([15, 23, 31]);
          expect(specials(back.samples)).toEqual([35]);

          // The same run a tick late stops on Mage Back as he acts.
          const lateTurn = play(wall, routeWith(wall, 1, runToTurn, { to: runToTurn + 1 }), through).samples;
          expect(at(lateTurn, 30).state.playerPosition).toEqual(tile(wall, 'Mage Back'));
          expect(headAttacks(lateTurn)).toEqual([15, 23, 31]);
          expect(specials(lateTurn)).toEqual([35]);

          // The attack from the turn tile a tick late: he turns, but the swing and the run back come late.
          const lateAttack = play(wall, routeWith(wall, 1, turnAttack, { to: turnAttack + 1 }), through).samples;
          expect(swings(lateAttack)).toEqual([12, 16, 20, 24, 28]);
          expect(headAttacks(lateAttack)).toEqual([15, 23, 35]);
          expect(specials(lateAttack)).toEqual([35]);

          // Pinky a tick late: one tile short as he acts, in his sight facing the middle.
          const latePinky = play(wall, routeWith(wall, 1, runToPinky, { to: runToPinky + 1 }), through).samples;
          expect(standsOn(at(latePinky, 34), 'Pinky')).toBe(false);
          expect(standsOn(at(latePinky, 35), 'Pinky')).toBe(true);
          expect(headAttacks(latePinky)).toEqual([15, 23, 35]);
          expect(specials(latePinky)).toEqual([35]);

          // Staying on Thumb.
          const stay = play(wall, routeWith(wall, 1, runToPinky, { input: null }), through).samples;
          expect(headAttacks(stay)).toEqual([15, 23, 35]);
          expect(specials(stay)).toEqual([35]);

          // The alternatives the controls pass change nothing Olm does, nor when the lance swings.
          const same = (inputs: readonly TickInput[]) => {
            const samples = play(wall, inputs, through).samples;
            expect(swings(samples)).toEqual(swings(clean));
            expect(headAttacks(samples)).toEqual([15, 23]);
            expect(turns(samples)).toEqual(turns(clean));
            expect(specials(samples)).toEqual([]);
          };
          // Clicked as the run lands on Thumb, before Olm's attack.
          same(routeWith(wall, 1, lapTick(0, LAP.thumbAttack), { to: lapTick(0, LAP.thumbAttack) - 1 }));
          // Clicked again and again while attacking at Thumb, and while walking back after the turn.
          same([
            ...routeInputs(wall, 1),
            ...[6, 7, 8, LAP.turnAttack + 1].map((offset) => beforeTick(lapTick(0, offset), ATTACK)),
          ]);
          // The next lap's attack clicked on Pinky before Olm turns.
          same([...routeInputs(wall, 1), beforeTick(lapTick(1, 0), ATTACK)]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'opens the turn lesson as the run lands on Thumb, and starts it on Olm’s attack there',
        () => {
          const lesson = { id: 'olm-melee-turn-seek', situation: meleeTurn.situation } as unknown as Tech;
          const world =
            wall === 'east'
              ? lesson
              : ({ id: lesson.id, situation: variationsOf(meleeTurn)[1].situation } as unknown as Tech);
          const driver = new TrainingDriver(plainEngineFor(world, itemStats));
          const samples = [retainSample(driver.applySituation(world).sample)];
          for (let tick = world.situation.throughTick + 1; tick <= 28; tick++)
            samples.push(retainSample(driver.advance()!));
          expect(samples[0].tick).toBe(22);
          expect(standsOn(samples[0], 'Thumb')).toBe(true);
          expect(samples[0].attacking).toBe(false);
          expect(ticksWhere(samples, (sample) => olmAttacks(2).matches(sample))).toEqual([23]);
          // Left alone, nothing swings: the attack at Thumb is the learner's.
          expect(swings(samples)).toEqual([]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'runs clean through the melee hand’s death on tick 113, in the sixth lap',
        () => {
          const { samples } = play(wall, routeInputs(wall, 7), 160);
          expect(ticksWhere(samples, meleeHandDied)[0]).toBe(113);
          expect(ticksWhere(samples, (sample) => meleeHandFalls.matches(sample))[0]).toBe(113);
          expect(Math.floor((113 - FIRST_LAP_TICK) / LAP_TICKS) + 1).toBe(6);
          const before = samples.filter((sample) => sample.tick <= 113);
          expect(headAttacks(before)).toEqual([15, 23, 39, 55, 71, 87, 103]);
          expect(specials(before)).toEqual([]);
          expect(swings(before)).toHaveLength(2 + 4 * 6 - 1 + 1);
          // The next phase rises on the opposite wall, as the ending says.
          expect(olmState(at(samples, 160))).toMatchObject({ phase: 2, side: wall === 'east' ? 'west' : 'east' });
          // The lap the hand dies in starts no next one.
          expect(ticksWhere(before, (sample) => lapStart(16).matches(sample))).toEqual([19, 35, 51, 67, 83, 99]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    });
  }

  it(
    'shows the ghost as a reference once Olm faces another way than the route',
    () => {
      const wall = 'east';
      const late = play(wall, routeWith(wall, 1, lapTick(0, LAP.toTurn), { to: lapTick(0, LAP.toTurn) + 1 }), 32);
      const sample = at(late.samples, 31);
      expect(headFacing(sample)).toBe('RIGHT');
      expect(meleeMatch(sample, null)).toMatchObject({ kind: 'reference' });
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

/**
 * The 4:1 route as the encounter's `runEastMelee41` (`soloMethods.test.ts`) steps it: each tick the
 * attack target set or cleared explicitly, then one tick toward that tick's tile.
 */
function helperRun(wall: OlmWall, laps: number) {
  const situation = meleeSituation(wall, { throughTick: 1 });
  const lesson = { id: 'olm-melee-helper', situation } as unknown as Tech;
  const engine: SimulationEngine = plainEngineFor(lesson, itemStats);
  const samples = [retainSample(new TrainingDriver(engine).applySituation(lesson).sample)];
  const P = tile(wall, 'Pinky');
  const T = tile(wall, 'Thumb');
  const M = tile(wall, 'Mage Mid / Turn');
  const CLAW = OLM_PART_IDS.melee;
  const steps: [Tile, string | null][] = [];
  const add = (count: number, to: Tile, target: string | null) => {
    for (let k = 0; k < count; k++) steps.push([to, target]);
  };
  // Ticks 2..19: the helper's setup from tick 2 on (tick 1 is the seek's).
  add(5, P, null);
  add(4, M, null);
  add(2, M, CLAW);
  add(3, T, null);
  add(1, T, CLAW);
  add(3, P, null);
  for (let lap = 0; lap < laps; lap++) {
    add(1, P, CLAW);
    add(3, T, null);
    add(1, T, CLAW);
    add(3, T, null);
    add(1, T, CLAW);
    add(2, M, null);
    add(2, M, CLAW);
    add(3, P, null);
  }
  let target: string | null = null;
  for (const [to, wanted] of steps) {
    if (wanted !== target) {
      target = wanted;
      engine.applyAction({ type: 'attackTarget', targetId: target });
    }
    engine.advanceTick([to[0], to[1]]);
    // Only the state and events are read from these.
    samples.push(
      retainSample({
        tick: engine.getState().currentTick,
        state: engine.getState(),
        events: engine.getLastTickEvents(),
        walkHeld: false,
        walkTarget: null,
        pendingLocInteraction: null,
        usableLocInteractions: [],
        pendingItemPickup: null,
        attacking: false,
      }),
    );
  }
  return { samples };
}

/** What each miss says, on each wall: what happened, never the tile the example used. A control pins the check and tick; the words are pinned here. */
const MISSES: readonly (readonly [TechControlsLike, string, string])[] = [
  [cycleControls, 'leaves Thumb a tick late', 'Olm could see you, so he attacked.'],
  [cycleControls, 'stops on Mage Back instead', 'Olm could see you, so he attacked.'],
  [
    cycleControls,
    'stays at the start for both swings',
    "You're too far back to make Olm turn. Run along the melee hand toward the middle.",
  ],
  [cycleControls, 'runs to Pinky a tick late', 'Olm could see you, so he used a claw special.'],
  [setupControls, 'runs to Pinky a tick late in the setup', 'Olm could see you, so he used a claw special.'],
  [turnControls, 'stays on Thumb attacking', 'Olm could see you, so he attacked.'],
  [specialControls, 'runs to Pinky a tick late', 'Olm could see you, so he used a claw special.'],
  [
    specialControls,
    'does not attack from Pinky',
    'You missed the swing after Olm turned back. Click the melee hand as soon as he turns.',
  ],
  [
    specialControls,
    'stays at the start',
    "You're too far back to make Olm turn. Run along the melee hand toward the middle.",
  ],
  [
    cycleControls,
    'does not attack at Thumb',
    'You missed the first swing after Olm attacked. Click the melee hand as he attacks.',
  ],
  [
    cycleControls,
    'leaves Thumb before the second attack',
    'You missed the second swing after Olm attacked. Let your lance swing again before you run.',
  ],
  [
    cycleControls,
    'runs the route without attacking',
    'You missed the opening swing. Click the melee hand as soon as Olm turns toward it.',
  ],
  [
    cycleControls,
    'runs past the hand before he attacks',
    "You weren't back at the melee hand in time. Click it sooner, or stay closer.",
  ],
  [
    turnControls,
    'attacks from Mage Mid / Turn a tick late',
    "You weren't back at the melee hand in time. Click it sooner, or stay closer.",
  ],
  [
    specialControls,
    'runs back too far out to swing on time',
    "You weren't back at the melee hand in time. Click it sooner, or stay closer.",
  ],
  [
    setupControls,
    'runs to Pinky before the second attack',
    'You missed the swing after Olm attacked. Let your lance swing again before you run.',
  ],
];
type TechControlsLike = typeof cycleControls;

describe.skipIf(!WITH_ITEM_STATS)('a miss, in the learner’s words', () => {
  for (const [set, name, reason] of MISSES) {
    for (const wall of WALLS) {
      it(
        `${set.tech.id}, ${name}, ${wall} wall`,
        () => {
          const control = set.controls.find(
            (each) => each.name === `${name}, ${wall === 'east' ? 'East' : 'West'} wall`,
          );
          if (control === undefined || !('failsOn' in control)) throw new Error(`no failing control '${name}'`);
          const world = techVariation(set.tech, WALLS.indexOf(wall));
          const attempt = runAttempt(engineFor(world, itemStats), world, scriptedPerformer(control.take, world));
          expect(attempt.verdict).toMatchObject({ passed: false, evidence: control.failsOn.evidence, reason });
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  }
});

/* ------------------------------------------------------------------------------------------------
 * The lessons in Guided and in practice.
 * --------------------------------------------------------------------------------------------- */

const LESSONS = [meleeTurn, meleeSpecial, meleeCycle, meleeSetup];

/**
 * Guided in world `index` of `lesson`, answering each hold with what it asks and nothing else: the
 * example's own click, else the marked tile. Open-ended practice stops after its authored cycles unless
 * `toTheEnd`.
 */
async function playGuided(lesson: Tech, index: number, toTheEnd = false) {
  const world = variationsOf(lesson)[index];
  const host = new FakeHost(engineFor(lesson, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', inWorld(lesson, index));
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  const view = () => session.getSnapshot();
  const last = world.sections[world.sections.length - 1];
  const pastAuthored = () =>
    !toTheEnd &&
    practicesOpenEnded(world) &&
    view().cycle?.sectionId === last.id &&
    view().cycle!.number > sectionCycles(last);
  const prompts: string[] = [];
  await host.settle();
  session.start();
  for (;;) {
    host.tickUntil(() => view().phase === 'holding' || view().guided?.state === 'done' || pastAuthored(), 2000);
    if (view().guided?.state === 'done' || pastAuthored() || (toTheEnd && view().ending !== null)) {
      return { views, view, prompts };
    }
    const hold = view().guided!.hold!;
    prompts.push(`${hold.tick} ${hold.prompt}`);
    const example = world.sections.find((section) => section.id === hold.sectionId)!.example;
    for (const step of hold.steps) {
      if (view().phase !== 'holding' || step.done) continue;
      const authored =
        example.find((input) => input.beforeOffset === hold.offset && input.decision === step.text) ??
        example.find((input) => input.decision === step.text);
      if (authored !== undefined) host.learner(asPlayed(authored.input));
      const mark = view().stepMarks?.[0];
      if (view().phase === 'holding' && mark !== undefined) host.learner(walkTo(mark.step));
    }
    expect(view().phase, `the hold on ${hold.tick} (${hold.prompt}) was never answered`).not.toBe('holding');
  }
}

describe.skipIf(!WITH_ITEM_STATS)('the 4:1 lessons in Guided, answering only what each hold asks', () => {
  for (const lesson of LESSONS) {
    for (const [index, world] of variationsOf(lesson).entries()) {
      it(
        `${lesson.id}, ${variationName(world)}: asks for every click and plays its authored cycles with no miss`,
        async () => {
          const { views, prompts } = await playGuided(lesson, index);
          const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
          expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
          if (!practicesOpenEnded(lesson)) {
            expect(views.at(-1)!.guided).toMatchObject({ state: 'done', playedThrough: true });
          }
          // Every input of every authored cycle is a decision Guided held for.
          const decisions = world.sections.reduce(
            (sum, section) => sum + section.example.length * sectionCycles(section),
            0,
          );
          expect(prompts).toHaveLength(decisions);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  }

  it(
    'plays the setup lesson on to the melee hand’s death and ends there',
    async () => {
      const { views, view } = await playGuided(meleeSetup, 0, true);
      const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
      expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
      expect(view().ending).toBe(MELEE_HAND_DOWN);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

/** A Drill of the setup lesson on `wall` with the learner clicking `script`, ticked until the melee hand dies. */
async function practice(wall: OlmWall, script: readonly TickInput[]) {
  const host = new FakeHost(engineFor(meleeSetup, itemStats));
  for (const { beforeTick: tick, input } of script) {
    host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(meleeSetup, host, 'solo', inWorld(meleeSetup, WALLS.indexOf(wall)));
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  const view = () => session.getSnapshot();
  let died: number | null = null;
  host.subscribe((event) => {
    if (event.type === 'tick' && meleeHandDied(event.sample)) died ??= event.sample.tick;
  });
  await host.settle();
  session.start();
  host.tickUntil(() => died !== null, 400);
  host.tickUntil(() => view().phase === 'verdict', 40);
  return { view, views, died };
}

/** The learner's clicks after the seek: the route from the setup's attack on. */
const learnerRoute = (wall: OlmWall, laps: number) =>
  routeInputs(wall, laps).filter((input) => input.beforeTick > meleeSetup.situation.throughTick);

/** A Drill of `lesson` on `wall` with the learner clicking `script`, to its first result of that `outcome`, or the one `after` more. */
async function resultOf(
  lesson: Tech,
  wall: OlmWall,
  script: readonly TickInput[],
  outcome: 'clean' | 'miss',
  after = 0,
) {
  const host = new FakeHost(engineFor(lesson, itemStats));
  for (const { beforeTick: tick, input } of script) {
    if (tick <= lesson.situation.throughTick) continue;
    host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(lesson, host, 'solo', inWorld(lesson, WALLS.indexOf(wall)));
  const judged = () =>
    session.getSnapshot().receipts.filter((each) => each.outcome === 'clean' || each.outcome === 'miss');
  const result = () => judged().filter((each) => each.outcome === outcome)[after];
  await host.settle();
  session.start();
  host.tickUntil(() => result() !== undefined || session.getSnapshot().phase === 'verdict', 200);
  const receipt = result();
  if (receipt === undefined) throw new Error(`${lesson.id}: not ${outcome}, ${judged().at(-1)?.reason}`);
  session.exit();
  return receipt;
}

/** One mistake in a lap: the click due on `at` (in the lap) made `to` ticks later, or never, and the half that has it. */
const LAP_MISTAKES: readonly { what: string; at: number; to: number | null; half: Tech }[] = [
  { what: 'no swing from the start', at: LAP.pinkyAttack, to: null, half: meleeSpecial },
  { what: 'staying at the start', at: LAP.toThumb, to: null, half: meleeSpecial },
  { what: 'on past the hand before Olm attacks', at: LAP.toTurn, to: -8, half: meleeSpecial },
  { what: 'no click as Olm attacks', at: LAP.thumbAttack, to: null, half: meleeTurn },
  { what: 'running before the second swing', at: LAP.toTurn, to: -1, half: meleeTurn },
  { what: 'running a tick after it', at: LAP.toTurn, to: 1, half: meleeTurn },
  { what: 'clicking the hand a tick late on the turn', at: LAP.turnAttack, to: 1, half: meleeTurn },
  { what: 'running back to the start a tick late', at: LAP.toPinky, to: 1, half: meleeSpecial },
];

describe.skipIf(!WITH_ITEM_STATS)('a miss in a whole lap', () => {
  for (const wall of WALLS) {
    it.each(LAP_MISTAKES)(
      `${wall} wall, $what: offers its own half and nothing else`,
      async ({ at, to, half }) => {
        const tick = lapTick(0, at);
        const script = routeWith(wall, 1, tick, to === null ? { input: null } : { to: tick + to });
        // The setup lesson's first lap is the same one, after a setup played clean.
        for (const lesson of [meleeCycle, meleeSetup]) {
          const receipt = await resultOf(lesson, wall, script, 'miss');
          expect(receipt.reports.at(-1)?.sectionId, lesson.id).toBe('cycle');
          expect(
            practiceOffers(receipt, TECHS).map(({ techId }) => techId),
            lesson.id,
          ).toEqual([half.id]);
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      `${wall} wall: a late first swing offers the way back alone, where laps go on`,
      async () => {
        const click = lapTick(0, LAP.thumbAttack);
        for (const late of [1, 3]) {
          const script = routeWith(wall, 1, click, { to: click + late });
          const offers = async (lesson: Tech) =>
            practiceOffers(await resultOf(lesson, wall, script, 'miss'), TECHS).map(({ techId }) => techId);
          expect(await offers(meleeCycle), `${late} late`).toEqual([meleeTurn.id]);
          expect(await offers(meleeSetup), `${late} late`).toEqual([meleeRecover.id]);
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      `${wall} wall: a lap that opens on his claw special offers the way back, the lap before it its own half`,
      async () => {
        // Back to the start a tick late, then nothing.
        const last = lapTick(0, LAP.toPinky);
        const script = learnerRoute(wall, 1).flatMap((input) =>
          input.beforeTick > last
            ? []
            : [{ ...input, beforeTick: input.beforeTick + (input.beforeTick === last ? 1 : 0) }],
        );
        const misses = [
          await resultOf(meleeSetup, wall, script, 'miss'),
          await resultOf(meleeSetup, wall, script, 'miss', 1),
        ];
        const [first, second] = misses.map((receipt) => practiceOffers(receipt, TECHS).map(({ techId }) => techId));
        expect(first).toEqual([meleeSpecial.id]);
        expect(second).toEqual([meleeRecover.id]);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      `${wall} wall: a learner who runs back on the held opening, before the swing, still starts the second half and passes`,
      async () => {
        const opening = meleeSpecial.situation.throughTick + 1;
        const script = routeInputs(wall, 2)
          .filter((input) => input.beforeTick > opening && input.beforeTick <= lapTick(1, LAP.thumbAttack))
          .map((input) => (input.beforeTick === opening + 1 ? { ...input, beforeTick: opening } : input));
        expect(script[0].beforeTick).toBe(opening);
        expect(await resultOf(meleeSpecial, wall, script, 'clean')).toMatchObject({ outcome: 'clean' });
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  }
});

describe.skipIf(!WITH_ITEM_STATS)('the setup lesson, practiced until the melee hand dies', () => {
  for (const wall of WALLS) {
    it(
      `${wall} wall: counts the setup and each whole lap, leaves the lap the hand dies in uncounted, and ends`,
      async () => {
        const { view, died } = await practice(wall, learnerRoute(wall, 7));
        expect(died).toBe(113);
        expect(view().ending).toBe(MELEE_HAND_DOWN);
        // The setup and five laps, each clean; the sixth, cut short by the death, is not counted.
        expect(view().recent.map((unit) => unit.passed)).toEqual([true, true, true, true, true, true]);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  }

  it(
    'judges every lap after a missed one, on Olm’s clock',
    async () => {
      const wall = 'east';
      // In the second lap only, the run to Mage Mid / Turn a tick late.
      const late = lapTick(1, LAP.toTurn);
      const script = learnerRoute(wall, 7).map((input) =>
        input.beforeTick === late ? { ...input, beforeTick: late + 1 } : input,
      );
      const { view, views, died } = await practice(wall, script);
      const slips = views.flatMap((shown) => (shown.slip === null ? [] : [shown.slip]));
      expect(slips[0]).toMatchObject({
        sectionId: 'cycle',
        cycle: 2,
        name: HEAD_ATTACK_CHECK,
        tick: lapTick(1, LAP.turnAttack),
      });
      expect(died).not.toBeNull();
      const laps = Math.floor((died! - FIRST_LAP_TICK) / LAP_TICKS);
      // The setup, then every whole lap, judged: the missed one, and the ones after it.
      expect(view().recent).toHaveLength(1 + laps);
      expect(
        view()
          .recent.slice(0, 3)
          .map((unit) => unit.passed),
      ).toEqual([true, true, false]);
      expect(view().ending).toBe(MELEE_HAND_DOWN);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
