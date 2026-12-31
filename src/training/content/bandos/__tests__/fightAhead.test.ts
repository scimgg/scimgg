// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { getArenaConfig } from '../../../../core/constants';
import {
  FULL,
  PROOF_TIMEOUT_MS,
  play,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, Situation, Tech, TickInput, Tile } from '../../../model';
import { beforeTick, walkTo } from '../../../tech';
import { bandos, bandosState, graardorAlive } from '../binding';
import doorAltarLap from '../door-altar-lap.tech';
import { lapsThrough } from '../doorAltar';
import { fighterOn, fightOn, playAhead } from '../fightAhead';
import shadowLap from '../shadow-lap.tech';
import { ATTACK_TILES, lapInputs, shadowSituation } from '../shadowLap';

/**
 * The look ahead against the fight it stands for, tick for tick: from each attack of a lap, a click on
 * every tile of the room and then the lap's own clicks, played on for a lap. Graardor's first attack, the
 * first of the player's that comes late, and both their tiles at the end are the engine's: in the one way
 * the fight can go, or where a roll decides, in one of them.
 */
setUpProofEngine();

const SEEDS = FULL ? [1, 2, 3, 16] : [1];
const METHODS: readonly {
  readonly name: string;
  readonly lesson: Tech;
  readonly every: number;
  readonly lap: number;
  readonly inputs: readonly TickInput[];
  readonly situation: (sergeants: boolean, seed: number) => Situation;
}[] = [
  {
    name: 'the bow lap',
    lesson: doorAltarLap,
    every: 4,
    lap: 24,
    inputs: lapsThrough(58).filter((each) => each.beforeTick > 10),
    situation: (sergeants, seed) => bandos.situation({ sergeants, encounterSeed: seed, combatSeed: seed }),
  },
  {
    name: 'the Shadow lap',
    lesson: shadowLap,
    every: 5,
    lap: 25,
    inputs: [...lapInputs(0), ...lapInputs(1)],
    situation: (sergeants, seed) =>
      shadowSituation({ sergeants, encounterSeed: seed, combatSeed: seed, throughTick: 6 }),
  },
];

const beyond = (tick: number | null, limit: number) => tick === null || tick >= limit;

describe.skipIf(!WITH_ITEM_STATS)('the look ahead at Graardor', () => {
  for (const { name, lesson, every, lap, inputs, situation } of METHODS) {
    it(
      `${name}: plays on as the engine does`,
      () => {
        const mismatches: string[] = [];
        let compared = 0;
        let unsure = 0;
        for (const seed of SEEDS) {
          for (const sergeants of FULL ? [false, true] : [false]) {
            const tech = { ...lesson, situation: situation(sergeants, seed) };
            const world = { name, world: tech, example: inputs };
            for (let shot = 1; shot < lap; shot += every) {
              const tell = 10 + shot;
              const before = inputs.filter((each) => each.beforeTick <= tell);
              const { samples } = play(world, tell, scripted(before));
              const live = samples[samples.length - 1];
              if (!graardorAlive(live)) continue;
              const start = fightOn(live)!;
              const fighter = fighterOn(live);
              const inFlight = fighter.flinchAfter(start.player, start.graardor);
              const rest = inputs.filter((each) => each.beforeTick >= tell + every);
              const room = [...(getArenaConfig().walkableTiles ?? [])].map((key): Tile => {
                const [x, y] = key.split(',').map(Number);
                return [x, y];
              });
              for (const [index, tile] of room.entries()) {
                if (!FULL && index % 3 !== 0) continue;
                for (const click of [walkTo(tile), withCtrl(walkTo(tile))]) {
                  const made = [beforeTick(tell + 1, click), ...rest];
                  const through = tell + lap;
                  const fought = play(world, through, scripted([...before, ...made])).samples.filter(
                    (sample) => sample.tick > tell,
                  );
                  const dies = fought.find((sample) => !graardorAlive(sample))?.tick ?? through + 1;
                  const attacked =
                    // He keeps the turn he is killed on: past what is looked ahead at.
                    fought.find(
                      (sample) => sample.tick < dies && bandosState(sample)?.lastBossAttack?.launchTick === sample.tick,
                    )?.tick ?? null;
                  const { ways, complete } = playAhead(
                    start,
                    fighter,
                    made.map(({ beforeTick: tick, input }) => ({ tick, input })),
                    Math.min(through, dies - 1),
                    { inFlight: [{ on: tell, after: inFlight }], pile: ATTACK_TILES[4] },
                  );
                  compared += 1;
                  if (ways.length > 1) unsure += 1;
                  if (!complete) continue;
                  // One of the ways it can go is the way it went.
                  const went = ways.filter(
                    (way) => way.attacked === attacked || (way.late !== null && beyond(attacked, way.late)),
                  );
                  const ends = went.filter((way) => {
                    if (way.attacked !== null) return true;
                    const seen = fightOn(fought.find((sample) => sample.tick === way.end.tick) as Sample);
                    return `${way.end.player} ${way.end.graardor}` === `${seen?.player} ${seen?.graardor}`;
                  });
                  if (ends.length > 0) continue;
                  const label = `seed ${seed}${sergeants ? ' with the sergeants' : ''}, T${shot} ${textOf(click)}`;
                  mismatches.push(`${label}: attacked on ${ways.map((way) => way.attacked)}, the fight ${attacked}`);
                }
              }
            }
          }
        }
        if (FULL)
          process.stdout.write(`look ahead, ${name}: ${compared} compared, ${unsure} with more ways than one\n`);
        expect(mismatches.slice(0, 40), `${mismatches.length} of ${compared}, ${unsure} unsure`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }
});
