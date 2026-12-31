// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import { getArenaConfig } from '../../../../core/constants';
import { BandosEncounter } from '../../../../encounters/bandos/BandosEncounter';
import { BANDOS_ALTAR_KEY, BANDOS_DOOR_KEY } from '../../../../encounters/bandos/constants';
import {
  type Answer,
  examplePlayed,
  FULL,
  follow,
  guidedAnswers,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  placeAfter,
  placesOf,
  play,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { beforeTick, clickObject, walkTo } from '../../../tech';
import { attackSergeant, bandos, bandosState, graardorAlive, protectAgainst, shotAtGraardor } from '../binding';
import doorAltar from '../door-altar.tech';
import doorAltarLap from '../door-altar-lap.tech';
import { lapsThrough } from '../doorAltar';
import runUnder from '../run-under.tech';
import { GRAARDOR_DIES_ON } from '../seeds';
import sergeants from '../sergeants.tech';
import shadow from '../shadow.tech';
import shadowLap from '../shadow-lap.tech';
import { lapInputs, PILE, shadowAttack, shadowSituation } from '../shadowLap';

/**
 * The Graardor routes against the real fight (`answersProof.ts`), in the seven versions of it the Shadow
 * lap is proved in: alone on two seeds, and with the sergeants on each tick they can arrive on.
 * - Drill passes a route if and only if every attack leaves on its tick, he never attacks, each run under
 *   him is held by the altar, the door or the fish, the fish stays on the floor and, for a lap judged
 *   once, the lap as taught can then be run again. One floor click is made on any tile, on any tick
 *   between two attacks, in place of the example's or before the rest of them.
 * - Guided refuses a run if and only if he gets an attack in or the next attack comes late, and says it
 *   puts the learner off the lap if and only if the lap as taught does not go on from there.
 * - From everywhere a run it takes leaves the learner, what Guided then asks passes the Drill.
 *
 * A few routes come down to a roll: which way he steps off a player he stands on, and whether a spell
 * splashes. Guided lets those through and says so; each is shown here to go the other way on another
 * seed, and they are counted apart. No click that works is refused.
 *
 * `TRAINING_ANSWERS=full` plays every version, every tile and the second laps.
 */
setUpProofEngine();
const counts = {
  drill: 0,
  drillPassed: 0,
  clicks: 0,
  taken: 0,
  costs: 0,
  refused: 0,
  rolls: 0,
  places: 0,
  offLap: 0,
  died: 0,
};
afterAll(() => {
  if (FULL) process.stdout.write(`graardor ${JSON.stringify(counts)}\n`);
});

interface Version {
  readonly name: string;
  readonly sergeants: boolean;
  readonly seed: number;
  /** The learner's Magic level, where their spells should mostly splash. */
  readonly magic?: number;
}
const VERSIONS: readonly Version[] = (() => {
  const offsets = new Map<number, number>();
  for (let seed = 1; offsets.size < 5 && seed < 200; seed++) {
    const encounter = new BandosEncounter(undefined, seed);
    const offset = encounter.sergeantSpawnTick - encounter.bossSpawnTick;
    if (!offsets.has(offset)) offsets.set(offset, seed);
  }
  return [
    { name: 'alone, seed 1', sergeants: false, seed: 1 },
    { name: 'alone, seed 16', sergeants: false, seed: 16 },
    ...[...offsets].map(([offset, seed]) => ({
      name: `sergeants ${offset} ticks after him, seed ${seed}`,
      sergeants: true,
      seed,
    })),
  ];
})();

/** Graardor appears on 10. */
const T0 = 10;
interface Method {
  readonly every: number;
  readonly lap: number;
  /** The ticks of a lap the run under him is held on, and by what. */
  readonly held: readonly { readonly on: readonly number[]; readonly by: string }[];
  readonly laps: readonly TickInput[];
  /** The floor clicks of a lap, by its tick. */
  readonly moves: readonly number[];
}
const BOW: Method = {
  every: 4,
  lap: 24,
  held: [
    { on: [2, 3], by: BANDOS_ALTAR_KEY },
    { on: [14, 15], by: BANDOS_DOOR_KEY },
  ],
  laps: lapsThrough(T0 + 4 * 24).filter((each) => each.beforeTick > T0),
  moves: [6, 10, 18, 22],
};
const SHADOW: Method = {
  every: 5,
  lap: 25,
  held: [{ on: [17, 18, 19], by: PILE }],
  laps: [0, 1, 2, 3].flatMap((lap) => lapInputs(lap)),
  moves: [2, 7, 12, 13, 14, 22, 25],
};
/** Each lesson: what its Drill judges through, and whether it then asks that the lap can go round again. */
const LESSONS: readonly {
  readonly lesson: Tech;
  readonly method: Method;
  readonly judged: number;
  readonly repeats: boolean;
}[] = [
  { lesson: runUnder, method: BOW, judged: 5, repeats: false },
  { lesson: doorAltarLap, method: BOW, judged: 25, repeats: true },
  { lesson: doorAltar, method: BOW, judged: 48, repeats: false },
  { lesson: shadowLap, method: SHADOW, judged: 26, repeats: true },
  { lesson: shadow, method: SHADOW, judged: 50, repeats: false },
];

/** `lesson` in `version` of the fight, with its example, played on lap after lap past its end. */
function worldOf(lesson: Tech, method: Method, { sergeants: with3, seed, magic }: Version): ProofWorld {
  const { situation } = lesson;
  const own = { sergeants: with3, encounterSeed: seed, combatSeed: seed, throughTick: situation.throughTick };
  const fought = method === SHADOW ? shadowSituation(own) : bandos.situation(own);
  const stats = { ...fought.baseline.stats, ...(magic === undefined ? {} : { magic: { current: magic, max: magic } }) };
  const world = { ...lesson, situation: { ...fought, baseline: { ...fought.baseline, stats } } };
  const example = examplePlayed(world);
  const last = Math.max(...example.map((each) => each.beforeTick));
  return {
    name: lesson.id,
    world,
    example: [...example, ...method.laps.filter((each) => each.beforeTick > last)],
  };
}

function roomTiles(): Tile[] {
  return [...(getArenaConfig().walkableTiles ?? [])].map((key): Tile => {
    const [x, y] = key.split(',').map(Number);
    return [x, y];
  });
}

/** What the fight did, by the engine's samples: the tick he died, his first attack, the first of the player's that did not leave, the first run not held. */
function fightOf(method: Method, samples: readonly Sample[]) {
  let attacked: number | null = null;
  let late: number | null = null;
  let loose: number | null = null;
  let died: number | null = null;
  for (const sample of samples) {
    const t = sample.tick - T0;
    if (t < 1) continue;
    if (!graardorAlive(sample)) died ??= t;
    if (bandosState(sample)?.lastBossAttack?.launchTick === sample.tick) attacked ??= t;
    const made = method === SHADOW ? shadowAttack(sample) === 'shadow' : shotAtGraardor(sample);
    if (!graardorAlive(sample) && !made) break;
    if (t % method.every === 1 && !made) late ??= t;
    if (method === SHADOW && !sample.state.groundItems.some((pile) => pile.id === PILE)) loose ??= t;
    const on = ((t - 1) % method.lap) + 1;
    const held = method.held.find((each) => each.on.includes(on));
    const by = method === SHADOW ? sample.pendingItemPickup : sample.pendingLocInteraction;
    if (held !== undefined && by !== held.by) loose ??= t;
    if (!graardorAlive(sample)) break;
  }
  return { attacked, late, loose, died };
}
/** Other seeds of the same kind of fight, for what a roll decides: with a spell, some where it mostly splashes. */
const seedsLike = (method: Method, { sergeants: with3 }: Version): Version[] =>
  (method === SHADOW ? [undefined, 1, 40] : [undefined]).flatMap((magic) =>
    Array.from({ length: method === SHADOW ? 24 : 72 }, (_, index) => ({
      name: `seed ${index + 1}`,
      sergeants: with3,
      seed: index + 1,
      ...(magic === undefined ? {} : { magic }),
    })),
  );

/**
 * The versions of the fight a lesson is compared in. Where he dies before what it judges is over there is no
 * fight left to compare: the next seed of the same kind of fight in which he does not stands in.
 */
function versionsOf(lesson: Tech, method: Method, judged: number): Version[] {
  const outlives = (version: Version) => {
    const world = worldOf(lesson, method, version);
    const { died } = fightOf(method, play(world, T0 + judged + 2, scripted(world.example)).samples);
    return died === null;
  };
  const offsetOf = ({ seed }: Version) => {
    const encounter = new BandosEncounter(undefined, seed);
    return encounter.sergeantSpawnTick - encounter.bossSpawnTick;
  };
  return (FULL ? VERSIONS : VERSIONS.slice(0, 1)).map((version) => {
    for (let seed = version.seed; seed < 200; seed++) {
      const like = { ...version, seed, name: version.name.replace(/seed \d+/, `seed ${seed}`) };
      if ((!version.sergeants || offsetOf(like) === offsetOf(version)) && outlives(like)) return like;
    }
    throw new Error(`no seed like ${version.name} for ${lesson.id}`);
  });
}

const beyond = (tick: number | null, t: number) => tick === null || tick > t;

describe.skipIf(!WITH_ITEM_STATS)('the Graardor Drills pass every route that works', () => {
  for (const { lesson, method, judged, repeats } of LESSONS) {
    it(
      `${lesson.id}: a floor click anywhere between two attacks`,
      () => {
        const mismatches: string[] = [];
        const unsettled: { readonly inputs: readonly TickInput[]; readonly text: string }[] = [];
        for (const version of versionsOf(lesson, method, judged)) {
          const world = worldOf(lesson, method, version);
          const through = T0 + (repeats ? judged + method.lap : judged);
          const route = (inputs: readonly TickInput[], key: string) => {
            const { samples, passed, failed } = play(world, through, scripted(inputs));
            const { attacked, late, loose, died } = fightOf(method, samples);
            const right = beyond(attacked, judged) && beyond(late, judged) && beyond(loose, judged);
            // The next lap is asked of a lap judged once: that he gets nothing in on it, as taught.
            const again = !repeats || (beyond(attacked, judged + method.lap) && beyond(late, judged + method.lap));
            const fight = right && again ? 'passes' : right ? 'cannot repeat' : 'fails';
            counts.drill += 1;
            if (passed === true) counts.drillPassed += 1;
            if ((passed === true) === (fight === 'passes')) return;
            // He died before the lap was over, or on the next one with nothing yet to show it could not repeat.
            if (died !== null && fight === 'passes' && (died <= judged || (repeats && failed === T0 + judged))) {
              counts.died += 1;
              return;
            }
            const text = `${version.name}, ${key}: the Drill ${passed}, the fight ${fight} (${attacked}, ${late}, ${loose})`;
            if (fight === 'cannot repeat' && passed === true) unsettled.push({ inputs, text });
            else mismatches.push(text);
          };
          route(world.example, 'the example');
          const tiles = roomTiles().filter((_, index) => FULL || index % 4 === 0);
          for (let shot = 1; shot < Math.min(judged, method.lap); shot += method.every) {
            for (let after = 1; after < method.every; after++) {
              const on = T0 + shot + after;
              for (const tile of tiles) {
                for (const rest of [true, false]) {
                  const kept = world.example.filter(
                    (each) =>
                      each.beforeTick !== on &&
                      (rest || each.beforeTick < on || each.beforeTick >= T0 + shot + method.every),
                  );
                  const key = `T${on - T0} [${tile}]${rest ? '' : ' alone'}`;
                  route([...kept, beforeTick(on, walkTo(tile))], key);
                }
              }
            }
          }
        }
        // The Drill cannot see a roll to come: it lets such a lap pass, where another version of the fight does repeat it.
        for (const { inputs, text } of unsettled) {
          const again = [...VERSIONS, ...seedsLike(method, VERSIONS[0])].some((version) => {
            const { attacked, late } = fightOf(
              method,
              play(worldOf(lesson, method, version), T0 + judged + method.lap, scripted(inputs)).samples,
            );
            return beyond(attacked, judged + method.lap) && beyond(late, judged + method.lap);
          });
          if (again) counts.rolls += 1;
          else mismatches.push(text);
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );

    if (judged <= method.every + 1) continue;
    // The looping lessons ask by the lap lessons' own rules: without the full run, those stand for them, but
    // for the last run of the second lap, where hits have put his attacks off as no first lap has them.
    const laps = !FULL && !repeats ? [1] : FULL && !repeats ? [0, 1] : [0];
    const moves = !FULL && !repeats ? method.moves.slice(-1) : method.moves;
    it(
      `${lesson.id}: Guided takes every run that works, and carries on from it`,
      () => {
        const mismatches: string[] = [];
        for (const version of versionsOf(lesson, method, judged)) {
          const world = worldOf(lesson, method, version);
          for (const lap of laps) {
            for (const move of moves) {
              const start = T0 + method.lap * lap;
              const t = start + move;
              if (!graardorAlive(play(world, t, scripted(world.example)).samples.at(-1)!)) continue;
              /** The next attack: on every `every`th tick from the first of the lap. */
              const next = start + 1 + method.every * Math.ceil((move - 1) / method.every);
              const through = start + 2 * method.lap;
              const before = world.example.filter((each) => each.beforeTick < t);
              const between = world.example.filter((each) => each.beforeTick > t && each.beforeTick < next);
              const rest = world.example.filter((each) => each.beforeTick >= next);
              /** What a click then does in `fought`, with the example's own clicks before the next attack or without them. */
              const outcomeOf = (fought: ProofWorld, click: TakeInput): Answer => {
                const routes = Array.from({ length: between.length + 1 }, (_, dropped) => {
                  const made = [...before, beforeTick(t, click), ...between.slice(dropped), ...rest];
                  return fightOf(method, play(fought, through, scripted(made)).samples);
                });
                // On the tick after an attack his turn still comes before the learner's next click can move them.
                const good = (attacked: number, late: number) =>
                  routes.some((route) => beyond(route.attacked, attacked - T0) && beyond(route.late, late - T0));
                return good(through, through) ? 'taken' : good(next + 1, next) ? 'costs' : 'refused';
              };
              const tiles = roomTiles().filter((_, index) => FULL || index % 5 === 0);
              const { answers, held } = guidedAnswers(world, before, t, [
                ...tiles.flatMap((tile) => [walkTo(tile), withCtrl(walkTo(tile))]),
                clickObject(BANDOS_ALTAR_KEY),
                clickObject(BANDOS_DOOR_KEY),
              ]);
              const where = `${version.name}, T${t - T0}`;
              if (!held) mismatches.push(`${where}: nothing held`);
              const taken: { click: TakeInput; place: string; answer: Answer }[] = [];
              for (const [click, answer] of answers) {
                const right = outcomeOf(world, click);
                counts.clicks += 1;
                counts[answer] += 1;
                if (answer !== 'refused') {
                  const placed = play(world, t + 1, scripted([...before, beforeTick(t, click)])).samples;
                  taken.push({ click, place: placeAfter(placed), answer });
                }
                if (answer === right) continue;
                const elsewhere = (went: (outcome: Answer) => boolean) =>
                  seedsLike(method, version).some((like) => went(outcomeOf(worldOf(lesson, method, like), click)));
                // A run Guided calls chancy is one another seed of this fight plays out the other way.
                if (
                  answer === 'costs' &&
                  elsewhere((outcome) => (right === 'refused' ? outcome !== 'refused' : outcome !== 'taken'))
                ) {
                  counts.rolls += 1;
                } else mismatches.push(`${where} ${textOf(click)}: Guided ${answer}, the fight ${right}`);
              }
              for (const { click, answer } of placesOf(taken)) {
                counts.places += 1;
                const on = follow(world, [...before, beforeTick(t, click)], t, T0 + judged);
                if (on.passed === true) continue;
                // Off the lap, Guided has said so; from any other run it takes, what it asks must pass.
                if (answer === 'costs') counts.offLap += 1;
                else mismatches.push(`${where} after ${textOf(click)}: failed on ${on.failed} ${on.said.join('; ')}`);
              }
            }
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }

  it(
    'bandos-sergeants: the prayer and the attack of each kill in either order, with the same fight',
    () => {
      const world: ProofWorld = { name: sergeants.id, world: sergeants, example: examplePlayed(sergeants) };
      const swapped = [...new Set(world.example.map((each) => each.beforeTick))].flatMap((tick) =>
        world.example.filter((each) => each.beforeTick === tick).reverse(),
      );
      const last = Math.max(...world.example.map((each) => each.beforeTick)) + 60;
      const fight = (inputs: readonly TickInput[]) => {
        const { samples, passed } = play(world, last, scripted(inputs));
        const seen = samples.map(({ tick, state }) => [tick, state.activePrayer, state.damageHistory.length]);
        return { passed, seen };
      };
      const own = fight(world.example);
      expect(own.passed).toBe(true);
      expect(fight(swapped)).toEqual(own);
      // Guided takes either first, on the first kill's own hold and on the next.
      for (const [index, tick] of [...new Set(world.example.map((each) => each.beforeTick))].entries()) {
        const next = (['steelwill', 'grimspike', 'strongstack'] as const)[index];
        const before = world.example.filter((each) => each.beforeTick < tick);
        const { answers } = guidedAnswers(world, before, tick, [
          protectAgainst(next),
          attackSergeant(next),
          withCtrl(attackSergeant(next)),
        ]);
        expect([...answers.values()], next).toEqual(['taken', 'taken', 'taken']);
      }
      expect(world.example[0].beforeTick).toBe(GRAARDOR_DIES_ON + 1);
    },
    PROOF_TIMEOUT_MS,
  );
});
