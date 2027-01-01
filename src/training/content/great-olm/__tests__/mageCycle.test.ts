// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { chebyshevDistanceToRect } from '../../../../core/combat/chebyshevDistance';
import { getPlayerEffectiveCombatParams } from '../../../../core/combat/weaponCombatData';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { getWeaponCategory } from '../../../../types/attackStyles';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { placesOf } from '../../../__tests__/floorLabels';
import { asPlayed } from '../../../__tests__/lessonFixtures';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { inWorld } from '../../../__tests__/sessionFixtures';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { guidedAnswerOf } from '../../../controls';
import { exampleTake, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import type { OffsetInput, Sample, Situation, Tech, TickInput, Tile } from '../../../model';
import { spokenLines } from '../../../pointer';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import type { TrainingSessionView } from '../../../sessionView';
import { beforeTick, tech, techVariation, variationName, variationsOf, walkTo } from '../../../tech';
import {
  clawSpecial,
  HEAD_ATTACK_CHECK,
  headAttacked,
  headFacing,
  headTurned,
  OFF_ROUTE_HOLD,
  type OlmWall,
  olm,
  playerAttack,
} from '../binding';
import mageCycleLesson from '../mage-cycle.tech';
import mageDrag from '../mage-drag.tech';
import mageRecover from '../mage-recover.tech';
import mageRepeat from '../mage-repeat.tech';
import mageSplash from '../mage-splash.tech';
import {
  CASTS,
  CLAWS_RISE_ON,
  CYCLE_ROUTE,
  DRAG_ROUTE,
  facingOn,
  MAGE_SEEDS,
  type MageRoute,
  READ_ROUTES,
  type ReadBranch,
  routeExample,
  SECOND_CAST_ON,
  SPLASH_ROUTE,
} from '../mageCycle';
import { STANDARD_TILES, type StandardLabel, standardLabelAt, standardTile, tileName } from '../standardTiles';
import { hitsOnPlayer, standsOn, standsStill } from './olmProof';

/**
 * The 3:0 mage hand method the three lessons teach, proved on the engine the app plays with the game's
 * item stats, on both walls: every tile the player stands on, every cast's tick, target and tile, each
 * turn of Olm's head, and that his head never attacks and his claw never casts a special while the
 * route is followed. A tick late fails, the other way's route after the turn fails, and the valid
 * alternatives keep the same rolls. Last, Guided played as asked passes every world.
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

const WALLS: readonly OlmWall[] = ['east', 'west'];
const LESSONS = [mageDrag, mageCycleLesson, mageSplash];

/** `situation` from tick zero, its prefix and seek included, then `inputs` (by absolute tick) through `through`. */
function play(situation: Situation, inputs: readonly TickInput[], through: number): Sample[] {
  const lesson = { id: 'olm-mage-proof', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, itemStats));
  const samples = [retainSample(driver.applySituation(lesson).sample)];
  for (let tick = situation.throughTick + 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    samples.push(retainSample(sample));
  }
  return samples;
}

/** A section's example inputs, by absolute tick from its start sample `anchor`. */
const fromAnchor = (inputs: readonly OffsetInput[], anchor: number): TickInput[] =>
  inputs.map((input) => beforeTick(anchor + input.beforeOffset, asPlayed(input.input)));

const at = (samples: readonly Sample[], tick: number): Sample => {
  const sample = samples.find((each) => each.tick === tick);
  if (sample === undefined) throw new Error(`no sample of tick ${tick}`);
  return sample;
};
const ticksWhere = (samples: readonly Sample[], test: (sample: Sample) => boolean) =>
  samples.filter(test).map((sample) => sample.tick);
const castTicks = (samples: readonly Sample[]) =>
  ticksWhere(samples, (sample) => playerAttack(sample, 'mage', 'magic'));
const turns = (samples: readonly Sample[]) =>
  samples.flatMap((sample) => {
    const turn = headTurned(sample);
    return turn === null ? [] : [`${sample.tick} ${turn.from}->${turn.to}`];
  });
const olmActed = (samples: readonly Sample[]) =>
  ticksWhere(samples, (sample) => headAttacked(sample) || clawSpecial(sample) !== null);
/** The tile the player stood on as each cast's tick began, by its label. */
const castFrom = (samples: readonly Sample[], wall: OlmWall) =>
  samples
    .filter((sample) => playerAttack(sample, 'mage', 'magic'))
    .map((sample) => labelOf(wall, sample.state.playerPreviousPosition));
const labelOf = (wall: OlmWall, [x, y]: Tile | readonly number[]): StandardLabel | string =>
  (Object.entries(STANDARD_TILES[wall]).find(([, tile]) => tile[0] === x && tile[1] === y)?.[0] as StandardLabel) ??
  `[${x}, ${y}]`;
/** The player's first hit on the mage hand: its tick and damage (0 is a splash). A retained sample keeps its own tick's hits. */
const firstHit = (samples: readonly Sample[]) => {
  const hit = samples
    .flatMap((sample) => sample.state.damageHistory.filter((each) => each.tick === sample.tick))
    .find((each) => each.source === 'PlayerAttack' && each.targetId === 'olm-right-claw');
  return hit === undefined ? null : { tick: hit.tick, damage: hit.effectiveDamage };
};

const attackPartInput: OffsetInput['input'] & { kind: 'action' } = {
  kind: 'action',
  action: { type: 'attackTarget', targetId: 'olm-right-claw' },
};

/** Where the first cast's pull leaves the player: two tiles from Pinky toward the mage hand. The third cast is from there. */
const PULLED_TO: Readonly<Record<OlmWall, Tile>> = { east: [37, 40], west: [28, 48] };
/** Where a run back from Mage Far is as the third cast is due. */
const ON_THE_WAY: Readonly<Record<OlmWall, Tile>> = { east: [37, 42], west: [28, 46] };

const cycleInputs = (wall: OlmWall) => fromAnchor(routeExample(CYCLE_ROUTE, wall), CLAWS_RISE_ON);
const opening = (wall: OlmWall) => olm.methodSituation({ wall, style: 'mage', seed: MAGE_SEEDS.hits, throughTick: 1 });

describe('the 3:0 routes', () => {
  it('stand on the Solo Standard tiles, and cast a third time from a tile of our own', () => {
    expect(STANDARD_TILES.east).toMatchObject({
      Pinky: [37, 38],
      'Third cast': [37, 40],
      'Mage Mid / Turn': [37, 45],
      'Mage Far': [37, 50],
    });
    expect(STANDARD_TILES.west).toMatchObject({
      Pinky: [28, 50],
      'Third cast': [28, 48],
      'Mage Mid / Turn': [28, 43],
      'Mage Far': [28, 38],
    });
    const labels = (lesson: Tech) =>
      placesOf(lesson).places.map(
        ([x, y]) => standardLabelAt('east', [x, y]) ?? expect.fail(`[${x}, ${y}] has no label`),
      );
    expect(labels(mageDrag)).toEqual(['Pinky', 'Mage Mid / Turn']);
    expect(labels(mageCycleLesson)).toEqual(['Pinky', 'Mage Mid / Turn', 'Third cast']);
    expect(labels(mageSplash)).toEqual(['Pinky', 'Mage Mid / Turn', 'Third cast', 'Mage Far']);
    for (const lesson of LESSONS) {
      // Each world marks its own wall's tiles alone, under the same labels, and both walls are dealt.
      const walls = variationsOf(lesson).map((world) => lesson.variations?.[world.variation ?? 0].setup as OlmWall);
      expect(new Set(walls)).toEqual(new Set(WALLS));
      for (const [index, world] of variationsOf(lesson).entries()) {
        expect(world.markers).toEqual({
          places: labels(lesson).map((label) => standardTile(walls[index], label)),
          placeLabels: labels(lesson).map((label) => tileName('mage', label)),
        });
      }
    }
  });

  it("cast on each of Olm's actions and reach each tile on the tick before the next", () => {
    const casts = (route: MageRoute) => route.steps.flatMap((step) => (step.kind === 'cast' ? [step.offset] : []));
    const moves = (route: MageRoute) =>
      route.steps.flatMap((step) => (step.kind === 'move' ? [[step.offset, step.to, step.by]] : []));
    // From the claws rising on tick 7, Olm acts on 8, 12, 16 and 20.
    expect(casts(DRAG_ROUTE)).toEqual([1, 5]);
    expect(casts(CYCLE_ROUTE)).toEqual([1, 5, 9, 13]);
    expect(moves(CYCLE_ROUTE)).toEqual([
      [2, 'Mage Mid / Turn', 4],
      [6, 'Third cast', 8],
      [10, 'Pinky', 12],
    ]);
    expect(CYCLE_ROUTE.turns.map((turn) => [turn.offset, turn.from, turn.to])).toEqual([
      [1, 'MIDDLE', 'RIGHT'],
      [5, 'RIGHT', 'LEFT'],
      [9, 'LEFT', 'MIDDLE'],
      [13, 'MIDDLE', 'RIGHT'],
    ]);
    // After a splash he acts on 16 while they cast nothing, so the lap ends on 20 and the next one opens on 24.
    expect(casts(SPLASH_ROUTE)).toEqual([1, 5, 13, 17]);
    expect(moves(SPLASH_ROUTE)).toEqual([
      [2, 'Mage Mid / Turn', 4],
      [6, 'Mage Far', 8],
      [9, 'Third cast', 12],
      [14, 'Pinky', 16],
    ]);
    expect(SPLASH_ROUTE.turns.map((turn) => [turn.offset, turn.from, turn.to])).toEqual([
      [1, 'MIDDLE', 'RIGHT'],
      [5, 'RIGHT', 'MIDDLE'],
      [9, 'MIDDLE', 'LEFT'],
      [13, 'LEFT', 'MIDDLE'],
      [17, 'MIDDLE', 'RIGHT'],
    ]);
    // From the turn on tick 12, Olm acts on 16, 20 and 24: each way ends on the cast on 24.
    expect(casts(READ_ROUTES.across)).toEqual([4, 8, 12]);
    expect(moves(READ_ROUTES.across)).toEqual([
      [1, 'Third cast', 3],
      [5, 'Pinky', 7],
      [9, 'Mage Mid / Turn', 11],
    ]);
    expect(casts(READ_ROUTES.middle)).toEqual([8, 12]);
    expect(moves(READ_ROUTES.middle)).toEqual([
      [1, 'Mage Far', 3],
      [4, 'Third cast', 7],
      [9, 'Pinky', 11],
    ]);
  });

  it('pins its seeds and its worlds: each lesson on both walls, the splash lesson a splash on each', () => {
    expect(MAGE_SEEDS).toEqual({ hits: 3002, splashes: 4 });
    for (const lesson of [mageDrag, mageCycleLesson]) {
      expect(variationsOf(lesson).map((world) => variationName(world))).toEqual(['East wall', 'West wall']);
      expect(variationsOf(lesson).map((world) => world.situation.baseline.mechanics.olmSide)).toEqual(['east', 'west']);
      for (const world of variationsOf(lesson)) {
        expect(world.situation.baseline.seeds).toEqual({ encounterSeed: MAGE_SEEDS.hits });
      }
    }
    expect(variationsOf(mageDrag).map((world) => world.situation.baseline.mechanics.olmShowFov)).toEqual([true, true]);
    expect(variationsOf(mageSplash).map((world) => variationName(world))).toEqual(['East wall', 'West wall']);
    expect(
      variationsOf(mageSplash).map((world) => [
        world.situation.baseline.mechanics.olmSide,
        world.situation.baseline.seeds,
      ]),
    ).toEqual([
      ['east', { encounterSeed: MAGE_SEEDS.splashes }],
      ['west', { encounterSeed: MAGE_SEEDS.splashes }],
    ]);
  });

  it('is one method of four steps, each building on the one before, and a way back into it', () => {
    expect(
      [...LESSONS, mageRepeat, mageRecover].map((lesson) => [lesson.id, lesson.purpose, lesson.topic, lesson.buildsOn]),
    ).toEqual([
      ['olm-mage-drag', 'method', '3:0 mage hand', undefined],
      ['olm-mage-cycle', 'method', '3:0 mage hand', 'olm-mage-drag'],
      ['olm-mage-splash', 'method', '3:0 mage hand', 'olm-mage-cycle'],
      ['olm-mage-repeat', 'method', '3:0 mage hand', 'olm-mage-splash'],
      ['olm-mage-recover', 'drill', '3:0 mage hand', 'olm-mage-cycle'],
    ]);
    for (const lesson of [...LESSONS, mageRepeat, mageRecover]) expect(TECHS).toContain(lesson);
  });
});

describe("the lines over the example's head", () => {
  it('are each up long enough to read, in every lesson, section and world', () => {
    for (const lesson of [...LESSONS, mageRepeat, mageRecover]) {
      for (const world of variationsOf(lesson)) {
        for (const section of world.sections) {
          const lines = section.example.map((input) => ({
            tick: input.beforeOffset,
            tellTick: input.beforeOffset - 1,
            say: input.decision === undefined ? null : input.say === undefined ? input.decision : input.say,
          }));
          const spoken = spokenLines(lines);
          lines.forEach((line, index) => {
            if (line.say !== null) {
              expect(spoken[index], `${lesson.id} ${variationName(world)} ${section.id}: ${line.say}`).not.toBeNull();
            }
          });
        }
      }
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the 3:0 method on the engine, with the game item stats', () => {
  for (const wall of WALLS) {
    describe(`${wall} wall`, () => {
      it(
        'plays a whole cycle: four casts on four turns, from Pinky, Mage Mid / Turn, on the way back and Pinky, and no attack',
        () => {
          const samples = play(opening(wall), cycleInputs(wall), 23);
          expect(standsOn(at(samples, 7), 'Pinky')).toBe(true);
          // The first cast pulls the player two tiles in as it launches.
          expect(at(samples, 8).state.playerPreviousPosition).toEqual(standardTile(wall, 'Pinky'));
          expect(at(samples, 8).state.playerPosition).toEqual(PULLED_TO[wall]);
          expect(standsOn(at(samples, 10), 'Mage Mid / Turn')).toBe(false);
          expect(standsOn(at(samples, 11), 'Mage Mid / Turn')).toBe(true);
          // Out of his sight on the first tick of the run, on the tile a tick before the cast, and one tick from Pinky.
          expect(standsOn(at(samples, 13), 'Mage Back')).toBe(true);
          expect(standsOn(at(samples, 14), 'Third cast')).toBe(false);
          expect(standsOn(at(samples, 15), 'Third cast')).toBe(true);
          // Nothing pulls them back as they cast.
          expect(standsOn(at(samples, 16), 'Third cast')).toBe(true);
          expect(standsOn(at(samples, 17), 'Pinky')).toBe(true);
          expect(standsOn(at(samples, 19), 'Pinky')).toBe(true);
          expect(at(samples, 20).state.playerPosition).toEqual(PULLED_TO[wall]);

          expect(castTicks(samples)).toEqual([8, 12, 16, 20]);
          expect(castFrom(samples, wall)).toEqual(['Pinky', 'Mage Mid / Turn', 'Third cast', 'Pinky']);
          expect(
            ticksWhere(samples, (sample) => playerAttack(sample, 'melee') || playerAttack(sample, 'head')),
          ).toEqual([]);
          expect(turns(samples)).toEqual(['8 MIDDLE->RIGHT', '12 RIGHT->LEFT', '16 LEFT->MIDDLE', '20 MIDDLE->RIGHT']);
          expect(olmActed(samples)).toEqual([]);
          // The first cast hits: that is what turns him across on 12.
          expect(firstHit(samples)).toEqual({ tick: 12, damage: 51 });
          for (const sample of samples)
            expect(headFacing(sample), `tick ${sample.tick}`).toBe(facingOn('across', sample.tick));
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'casts a third time from the farthest tile toward Pinky the staff reaches from: the next one is pulled back',
        () => {
          const third = standardTile(wall, 'Third cast');
          expect(third).toEqual(PULLED_TO[wall]);
          const castAt = (to: Tile) =>
            at(
              play(
                opening(wall),
                cycleInputs(wall).map((input) => (input.beforeTick === 13 ? { ...input, input: walkTo(to) } : input)),
                16,
              ),
              16,
            );
          const [x, y] = third;
          const toward = wall === 'east' ? -1 : 1;
          for (const [tile, pulled] of [
            [third, false],
            [[x, y + toward], true],
            [standardTile(wall, 'Pinky'), true],
          ] as const) {
            const { state, events } = castAt(tile);
            expect(playerAttack(castAt(tile), 'mage', 'magic'), `${tile}`).toBe(true);
            expect(events.length, `${tile}`).toBeGreaterThan(0);
            expect(`${state.playerPosition}` !== `${state.playerPreviousPosition}`, `${tile}`).toBe(pulled);
          }
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        "the opening lesson's inputs are the cycle's first ones",
        () => {
          const drag = fromAnchor(routeExample(DRAG_ROUTE, wall), CLAWS_RISE_ON);
          expect(cycleInputs(wall).slice(0, drag.length)).toEqual(drag);
          expect(drag.map((input) => input.beforeTick)).toEqual([8, 9, 12]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'is attacked when a run starts a tick late or stops a tile short',
        () => {
          const retimed = (from: number, to: number) =>
            cycleInputs(wall).map((input) =>
              input.beforeTick === from && input.input.kind === 'walk' ? { ...input, beforeTick: to } : input,
            );
          // Mage Mid / Turn a tick late: on the center row, in his sight, as he acts on 12.
          const lateMid = play(opening(wall), retimed(9, 10), 13);
          expect(standsOn(at(lateMid, 11), 'Mage Mid / Turn')).toBe(false);
          expect(olmActed(lateMid)).toEqual([12]);
          expect(headAttacked(at(lateMid, 12))).toBe(true);
          // Pinky is one tick's run away: a tick or two late makes nothing of it.
          expect(olmActed(play(opening(wall), retimed(17, 19), 20))).toEqual([]);
          // From the packs' own third tile, a tick late is still in his middle sight on his special step, 20.
          const latePinky = play(
            opening(wall),
            retimed(17, 18).map((input) =>
              input.beforeTick === 13 ? { ...input, input: walkTo(standardTile(wall, 'Mage Back')) } : input,
            ),
            20,
          );
          expect(standsOn(at(latePinky, 19), 'Pinky')).toBe(false);
          expect(olmActed(latePinky)).toEqual([20]);
          expect(clawSpecial(at(latePinky, 20))).not.toBeNull();
          const short: Tile = wall === 'east' ? [37, 39] : [28, 49];
          const shortOfPinky = play(
            opening(wall),
            cycleInputs(wall).map((input) => (input.beforeTick === 17 ? { ...input, input: walkTo(short) } : input)),
            20,
          );
          expect(olmActed(shortOfPinky)).toEqual([20]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'casts from Pinky without the pull on Longrange, too far from Mage Mid / Turn to reach it by 11',
        () => {
          const longrange = play(
            opening(wall),
            [beforeTick(8, { kind: 'action', action: { type: 'attackStyleChange', index: 1 } }), ...cycleInputs(wall)],
            12,
          );
          expect(castTicks(longrange)[0]).toBe(8);
          expect(at(longrange, 8).state.playerPosition).toEqual(standardTile(wall, 'Pinky'));
          expect(standsOn(at(longrange, 11), 'Mage Mid / Turn')).toBe(false);
          expect(olmActed(longrange)).toEqual([12]);
          // Why: the staff reaches 7 tiles on Accurate and 9 on Longrange, and the hand is 9 from Pinky.
          const { state } = at(longrange, 7);
          const range = (style: number) =>
            getPlayerEffectiveCombatParams({
              equipmentStats: state.equipmentStats,
              equipment: state.playerEquipment,
              selectedAttackStyleIndex: style,
              combatSupplies: state.playerCombatSupplies,
            }).attackRange;
          expect([range(0), range(1)]).toEqual([7, 9]);
          expect(getWeaponCategory(22323).styles.map((style) => style.name)).toEqual(['Accurate', 'Longrange']);
          const hand = state.npcs.find((npc) => npc.id === 'olm-right-claw')!;
          const [px, py] = standardTile(wall, 'Pinky');
          expect(chebyshevDistanceToRect(px, py, hand.position[0], hand.position[1], hand.size)).toBe(9);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'keeps the same casts, turns and first roll on the valid alternatives',
        () => {
          const clean = play(opening(wall), cycleInputs(wall), 23);
          const laterBack = play(
            opening(wall),
            cycleInputs(wall).map((input) => (input.beforeTick === 13 ? { ...input, beforeTick: 14 } : input)),
            23,
          );
          const twiceMid = play(
            opening(wall),
            [...cycleInputs(wall), beforeTick(10, walkTo(standardTile(wall, 'Mage Mid / Turn')))],
            23,
          );
          for (const other of [laterBack, twiceMid]) {
            expect(castTicks(other)).toEqual(castTicks(clean));
            expect(turns(other)).toEqual(turns(clean));
            expect(olmActed(other)).toEqual([]);
            expect(firstHit(other)).toEqual(firstHit(clean));
          }
          expect(standsOn(at(laterBack, 14), 'Mage Back')).toBe(true);
          // A tile short of the marked one as the cast is due, and it leaves from there.
          expect(castFrom(laterBack, wall)).toEqual(['Pinky', 'Mage Mid / Turn', 'Thumb', 'Pinky']);
          expect(castFrom(twiceMid, wall)).toEqual(castFrom(clean, wall));
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        "passes the opening on a fight whose first cast splashes: Olm stopping in the middle is not the learner's miss",
        () => {
          const world = techVariation(mageDrag, wall === 'east' ? 0 : 1);
          const splashing = tech({
            ...world,
            id: 'olm-mage-drag-splashing',
            situation: olm.methodSituation({
              wall,
              style: 'mage',
              seed: MAGE_SEEDS.splashes,
              throughTick: 3,
              fov: true,
            }),
            variations: undefined,
          });
          const samples: Sample[] = [];
          const attempt = runAttempt(
            plainEngineFor(splashing, itemStats),
            splashing,
            scriptedPerformer(exampleTake(world), splashing),
            ({ sample }) => samples.push(retainSample(sample)),
          );
          expect(firstHit(samples)).toEqual({ tick: 12, damage: 0 });
          expect(headTurned(at(samples, 12))).toEqual({ from: 'RIGHT', to: 'MIDDLE' });
          expect(olmActed(samples)).toEqual([]);
          expect(attempt.verdict).toMatchObject({ passed: true });
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      describe('after the second cast', () => {
        /** The first cast and the run after it, its roll as `branch` needs; then the second cast and `readBranch`'s way. */
        const splashPlay = (branch: ReadBranch, readBranch: ReadBranch, change = (inputs: TickInput[]) => inputs) =>
          play(
            olm.methodSituation({
              wall,
              style: 'mage',
              seed: branch === 'across' ? MAGE_SEEDS.hits : MAGE_SEEDS.splashes,
              throughTick: CLAWS_RISE_ON + 2,
              prefix: fromAnchor(routeExample(DRAG_ROUTE, wall).slice(0, 2), CLAWS_RISE_ON),
            }),
            change([
              ...fromAnchor(routeExample(DRAG_ROUTE, wall).slice(2), CLAWS_RISE_ON),
              ...fromAnchor(routeExample(READ_ROUTES[readBranch], wall), SECOND_CAST_ON),
            ]),
            SECOND_CAST_ON + 12,
          );

        it(
          "the splash lesson's own inputs are those, and the learner sees the splash and the stop on one tick",
          () => {
            const lesson = variationsOf(mageSplash)[wall === 'east' ? 0 : 1];
            const samples = play(lesson.situation, fromAnchor(exampleTake(lesson).splash, CLAWS_RISE_ON), 24);
            const same = splashPlay('middle', 'middle');
            expect(castTicks(samples).slice(1)).toEqual(castTicks(same));
            expect(samples.slice(-12).map(({ state }) => state.playerPosition)).toEqual(
              same.slice(-12).map(({ state }) => state.playerPosition),
            );
            // It opens standing still on the start, with nothing on its way.
            expect(samples[0].tick).toBe(3);
            expect(standsOn(samples[0], 'Pinky')).toBe(true);
            expect(standsStill(samples[0])).toBe(true);
            expect(hitsOnPlayer(samples)).toEqual([]);
            const splash = at(samples, 12);
            expect(firstHit(samples)).toEqual({ tick: 12, damage: 0 });
            expect(splash.events.some(({ type }) => type === 'hitsplat_spawned')).toBe(true);
            expect(headTurned(splash)).toEqual({ from: 'RIGHT', to: 'MIDDLE' });
          },
          REAL_CACHE_TEST_TIMEOUT_MS,
        );

        it(
          'turns across when the first cast hits (seed 3002) and stops in the middle when it splashes (seed 4)',
          () => {
            const hit = splashPlay('across', 'across');
            const splash = splashPlay('middle', 'middle');
            for (const samples of [hit, splash]) {
              expect(standsOn(at(samples, 11), 'Mage Mid / Turn')).toBe(true);
              expect(standsOn(at(samples, 10), 'Mage Mid / Turn')).toBe(false);
              expect(castTicks(samples).slice(0, 1)).toEqual([12]);
            }
            expect(firstHit(hit)).toEqual({ tick: 12, damage: 51 });
            expect(headTurned(at(hit, 12))).toEqual({ from: 'RIGHT', to: 'LEFT' });
            expect(firstHit(splash)).toEqual({ tick: 12, damage: 0 });
            expect(headTurned(at(splash, 12))).toEqual({ from: 'RIGHT', to: 'MIDDLE' });
          },
          REAL_CACHE_TEST_TIMEOUT_MS,
        );

        it(
          'goes on across toward Pinky, casting on the way, and to Mage Mid / Turn with no attack',
          () => {
            const samples = splashPlay('across', 'across');
            expect(standsOn(at(samples, 15), 'Third cast')).toBe(true);
            expect(standsOn(at(samples, 17), 'Pinky')).toBe(true);
            expect(standsOn(at(samples, 19), 'Pinky')).toBe(true);
            expect(standsOn(at(samples, 22), 'Mage Mid / Turn')).toBe(false);
            expect(standsOn(at(samples, 23), 'Mage Mid / Turn')).toBe(true);
            expect(castTicks(samples)).toEqual([12, 16, 20, 24]);
            expect(castFrom(samples, wall)).toEqual(['Mage Mid / Turn', 'Third cast', 'Pinky', 'Mage Mid / Turn']);
            // The seek played the first turn, on 8.
            expect(turns(samples)).toEqual(['12 RIGHT->LEFT', '16 LEFT->MIDDLE', '20 MIDDLE->RIGHT', '24 RIGHT->LEFT']);
            expect(olmActed(samples)).toEqual([]);
            for (const sample of samples)
              expect(headFacing(sample), `tick ${sample.tick}`).toBe(facingOn('across', sample.tick));
          },
          REAL_CACHE_TEST_TIMEOUT_MS,
        );

        it(
          'after a splash, goes by Mage Far, casts on the way back and goes on to Pinky with no attack, skipping a cast',
          () => {
            const samples = splashPlay('middle', 'middle');
            expect(standsOn(at(samples, 14), 'Mage Far')).toBe(false);
            expect(standsOn(at(samples, 15), 'Mage Far')).toBe(true);
            // Two tiles short of the marked tile as the cast is due, in reach: it leaves from there.
            expect(at(samples, 19).state.playerPosition).toEqual(ON_THE_WAY[wall]);
            expect(at(samples, 20).state.playerPosition).toEqual(ON_THE_WAY[wall]);
            expect(standsOn(at(samples, 21), 'Pinky')).toBe(false);
            expect(standsOn(at(samples, 22), 'Pinky')).toBe(true);
            expect(castTicks(samples)).toEqual([12, 20, 24]);
            expect(castFrom(samples, wall)).toEqual(['Mage Mid / Turn', `[${ON_THE_WAY[wall].join(', ')}]`, 'Pinky']);
            expect(turns(samples)).toEqual([
              '12 RIGHT->MIDDLE',
              '16 MIDDLE->LEFT',
              '20 LEFT->MIDDLE',
              '24 MIDDLE->RIGHT',
            ]);
            expect(olmActed(samples)).toEqual([]);
            for (const sample of samples)
              expect(headFacing(sample), `tick ${sample.tick}`).toBe(facingOn('middle', sample.tick));
          },
          REAL_CACHE_TEST_TIMEOUT_MS,
        );

        it(
          "is attacked on 16 taking the other way's route, and on a run a tick late",
          () => {
            // The way back while he faces the middle, and Mage Far while he faces the mage hand, are both in his sight.
            expect(olmActed(splashPlay('middle', 'across'))[0]).toBe(16);
            expect(headAttacked(at(splashPlay('middle', 'across'), 16))).toBe(true);
            expect(headAttacked(at(splashPlay('across', 'middle'), 16))).toBe(true);
            const late = (from: number) => (inputs: TickInput[]) =>
              inputs.map((input) =>
                input.beforeTick === from && input.input.kind === 'walk' ? { ...input, beforeTick: from + 1 } : input,
              );
            expect(olmActed(splashPlay('middle', 'middle', late(13)))[0]).toBe(16);
            // The other runs have a tick to spare: the way back, and Pinky from as far on as the cast was.
            expect(olmActed(splashPlay('middle', 'middle', late(16)))[0]).toBe(20);
            expect(olmActed(splashPlay('middle', 'middle', late(21)))).toEqual([]);
            expect(olmActed(splashPlay('across', 'across', late(17)))).toEqual([]);
            expect(olmActed(splashPlay('across', 'across', late(13)))).toEqual([]);
          },
          REAL_CACHE_TEST_TIMEOUT_MS,
        );
      });
    });
  }
});

describe.skipIf(!WITH_ITEM_STATS)('what a miss and a hold say, on the engine with the game item stats', () => {
  const world = (lesson: Tech, name: string) => variationsOf(lesson).find((each) => variationName(each) === name)!;
  const verdictOf = (lesson: Tech, take: Record<string, readonly OffsetInput[]>) =>
    runAttempt(plainEngineFor(lesson, itemStats), lesson, scriptedPerformer(take, lesson)).verdict;
  const own = (lesson: Tech, section: string) => exampleTake(lesson)[section];
  const moved = (inputs: readonly OffsetInput[], offset: number, to: OffsetInput['input'] | number) =>
    inputs.map((input) =>
      input.beforeOffset === offset && input.input.kind === 'walk'
        ? typeof to === 'number'
          ? { ...input, beforeOffset: to }
          : { ...input, input: to }
        : input,
    );

  for (const wall of WALLS) {
    const name = wall === 'east' ? 'East wall' : 'West wall';

    it(`says what happened on a miss, never which tile it wanted, ${wall} wall`, () => {
      const cycle = world(mageCycleLesson, name);
      const lap = own(cycle, 'cycle');
      const SEEN = 'Olm could see you, so he attacked.';
      const seen = (tick: number) => ({ passed: false, tick, evidence: HEAD_ATTACK_CHECK, reason: SEEN });
      // The run back never made, stopped a tile short, or gone to a tile he does see.
      const short: Tile = wall === 'east' ? [37, 39] : [28, 49];
      for (const inputs of [
        lap.filter((input) => !(input.beforeOffset === 10 && input.input.kind === 'walk')),
        moved(lap, 10, walkTo(short)),
        moved(lap, 10, walkTo(standardTile(wall, 'Mage Mid / Turn'))),
      ]) {
        expect(verdictOf(cycle, { cycle: inputs })).toMatchObject(seen(20));
      }
      // Run back one tile past Pinky: he turns, and only the cast is late, for its distance.
      const past: Tile = wall === 'east' ? [37, 37] : [28, 51];
      expect(verdictOf(cycle, { cycle: moved(lap, 10, walkTo(past)) })).toMatchObject({
        passed: false,
        tick: 20,
        evidence: CASTS.nextFirst,
        reason: 'You were too far away to cast on time. Stay closer to the mage hand.',
        untipped: true,
      });
      // The cast never clicked.
      const noCast = lap.filter((input) => !(input.beforeOffset === 9 && input.input.kind === 'action'));
      expect(verdictOf(cycle, { cycle: noCast })).toMatchObject({
        tick: 16,
        evidence: CASTS.third,
        reason: "You didn't cast on time.",
      });
      // The usual run after a missed first cast: he still faces the middle, and sees them. The tip is about that run.
      const splash = world(mageSplash, name);
      const usual = verdictOf(splash, {
        splash: moved(own(splash, 'splash'), 6, walkTo(standardTile(wall, 'Third cast'))),
      });
      expect(usual).toMatchObject(seen(16));
      expect(usual).not.toHaveProperty('untipped');
    });

    it(`names Longrange when the cast on it did not drag the learner closer, ${wall} wall`, () => {
      const LONGRANGE: OffsetInput = {
        beforeOffset: 1,
        input: { kind: 'action', action: { type: 'attackStyleChange', index: 1 } },
      };
      const NO_DRAG = "On Longrange, your cast didn't drag you closer. Keep your staff on Accurate.";
      for (const [lesson, section] of [
        [world(mageDrag, name), 'opening'],
        [world(mageCycleLesson, name), 'cycle'],
      ] as const) {
        const take = own(lesson, section);
        expect(verdictOf(lesson, { [section]: [LONGRANGE, ...take] })).toMatchObject({
          passed: false,
          tick: 12,
          evidence: HEAD_ATTACK_CHECK,
          reason: `Olm could see you, so he attacked. ${NO_DRAG}`,
          untipped: true,
        });
        // The same attack on Accurate, from a run a tick late, says nothing of the style.
        expect(verdictOf(lesson, { [section]: moved(take, 2, 3) })).toMatchObject({
          reason: 'Olm could see you, so he attacked.',
        });
        // Guided says it as soon as no run can make it any more.
        expect(
          guidedAnswerOf(
            plainEngineFor(lesson, itemStats),
            lesson,
            { sectionId: section, offset: 2, click: walkTo(standardTile(wall, 'Mage Mid / Turn')), expect: 'accepted' },
            { [section]: [LONGRANGE, take[0]] },
          ),
        ).toEqual({ kind: 'not-held', reason: NO_DRAG });
      }
    });

    it(`names the mage hand when another part is clicked, ${wall} wall`, () => {
      const drag = world(mageDrag, name);
      expect(
        guidedAnswerOf(plainEngineFor(drag, itemStats), drag, {
          sectionId: 'opening',
          offset: 1,
          click: { kind: 'action', action: { type: 'attackTarget', targetId: 'olm-left-claw' } },
          expect: { refused: /mage hand/ },
        }),
      ).toEqual({ kind: 'refused', explanation: "That's not the mage hand." });
    });

    it(`keeps the world's route after a wrong turn, and says so rather than switch routes, ${wall} wall`, () => {
      // After a hit: Mage Far instead of the way back. Olm attacks there on 16 and still faces the mage hand,
      // where the route has him facing the middle: the run to Pinky is declined.
      const normal = world(mageCycleLesson, name);
      const wrong = { cycle: moved(own(normal, 'cycle'), 6, walkTo(standardTile(wall, 'Mage Far'))).slice(0, 4) };
      const engine = () => plainEngineFor(normal, itemStats);
      expect(
        guidedAnswerOf(engine(), normal, { sectionId: 'cycle', offset: 9, click: attackPartInput, expect: 'accepted' }),
      ).toEqual({ kind: 'accepted' });
      expect(
        guidedAnswerOf(
          engine(),
          normal,
          { sectionId: 'cycle', offset: 10, click: walkTo(standardTile(wall, 'Pinky')), expect: 'accepted' },
          wrong,
        ),
      ).toEqual({ kind: 'not-held', reason: OFF_ROUTE_HOLD });
      // After a splash: the way back instead of Mage Far. Olm attacks there on 16 and still faces the middle, where
      // the route has him facing the mage hand: the third cast is declined.
      const splash = world(mageSplash, name);
      const wrongSplash = {
        splash: moved(own(splash, 'splash'), 6, walkTo(standardTile(wall, 'Third cast'))).slice(0, 4),
      };
      expect(
        guidedAnswerOf(
          plainEngineFor(splash, itemStats),
          splash,
          { sectionId: 'splash', offset: 13, click: attackPartInput, expect: 'accepted' },
          wrongSplash,
        ),
      ).toEqual({ kind: 'not-held', reason: OFF_ROUTE_HOLD });
    });
  }
});

/**
 * Guided in world `index` of `lesson`, answering each hold with the example's own input for it, else
 * the marked tile, and making no other input.
 */
async function playGuided(lesson: Tech, index: number) {
  const world = variationsOf(lesson)[index];
  const host = new FakeHost(engineFor(lesson, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', inWorld(lesson, index));
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  const view = () => session.getSnapshot();
  const prompts: string[] = [];
  await host.settle();
  session.start();
  for (;;) {
    host.tickUntil(() => view().phase === 'holding' || view().guided?.state === 'done', 2000);
    if (view().guided?.state === 'done') return { views, prompts };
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

describe('Guided, answering only what each hold asks', () => {
  for (const lesson of LESSONS) {
    for (const [index, world] of variationsOf(lesson).entries()) {
      it.skipIf(!WITH_ITEM_STATS)(
        `${lesson.id}, ${variationName(world)}: holds for every input of the example and plays through with no miss`,
        async () => {
          const { views, prompts } = await playGuided(lesson, index);
          const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
          expect(notes).toEqual([]);
          expect(views.at(-1)!.guided).toMatchObject({ state: 'done', playedThrough: true });
          const decisions = world.sections.flatMap((section) => section.example.filter((input) => input.decision));
          expect(prompts).toHaveLength(decisions.length);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  }
});
