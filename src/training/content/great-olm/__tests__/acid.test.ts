// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  follow,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import type { Sample, Tech, TickInput, Tile } from '../../../model';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { ACID_CHECK, acidHit, acidSituation, dripsAcid, SPECIAL_LAP, STEP_BACK, STEP_OUT } from '../acid';
import acid from '../acid.tech';
import { type OlmWall, playerAttack } from '../binding';
import meleeRecover from '../melee-recover.tech';
import { ATTACK, LAP, LAP_TICKS, WALLS } from '../meleeCycle';
import { specialTile, standardTile } from '../standardTiles';
import { headOn } from './olmProof';

/**
 * The step 'Step out of acid between swings' teaches, on the engine and on both walls: which hits it saves, that the other two
 * come whatever the learner does if the lap is to go on, and that it works lap after lap under Olm's own casts.
 * Every click on the run out is tried in `meleeAnswers.test.ts`.
 */
setUpProofEngine();

/** Fights in which he casts it on this lap's attack, on both walls. */
const SEEDS = [1, 6, 7, 13, 14, 15, 20, 40];
const proofOf = (wall: OlmWall, seed?: number): ProofWorld => {
  const world = variationsOf(acid)[WALLS.indexOf(wall)];
  return {
    name: `${variationName(world)}, seed ${seed}`,
    world: seed === undefined ? world : ({ ...world, situation: acidSituation(wall, seed) } as Tech),
    example: [],
  };
};
const at = (lap: number) => SPECIAL_LAP + lap;
/** The lap's ticks acid hit the learner on. */
const hitOn = (samples: readonly Sample[]) => samples.filter(acidHit).map(({ tick }) => tick - SPECIAL_LAP);
const swungOn = (samples: readonly Sample[]) =>
  samples.filter((sample) => playerAttack(sample, 'melee', 'melee')).map(({ tick }) => tick - SPECIAL_LAP);

/** From his attack to the turn, `out` between the swings; `lap` ticks later for the laps after. */
const throughTurn = (wall: OlmWall, out: Tile | null, lap = 0): TickInput[] => [
  beforeTick(at(lap + LAP.thumbAttack), ATTACK),
  ...(out === null ? [] : [beforeTick(at(lap + STEP_OUT), walkTo(out)), beforeTick(at(lap + STEP_BACK), ATTACK)]),
  beforeTick(at(lap + LAP.toTurn), walkTo(standardTile(wall, 'Mage Mid / Turn'))),
  beforeTick(at(lap + LAP.turnAttack), ATTACK),
];

describe.skipIf(!WITH_ITEM_STATS)('stepping out of the acid between two swings', () => {
  it(
    'is hurt on two ticks of the half lap where standing still is hurt on five, with every swing and the turn kept',
    () => {
      for (const wall of WALLS) {
        for (const seed of SEEDS) {
          const proof = proofOf(wall, seed);
          const still = play(proof, at(LAP.dragAttack), scripted(throughTurn(wall, null))).samples;
          const steps = play(
            proof,
            at(LAP.dragAttack),
            scripted(throughTurn(wall, specialTile(wall, 'stepOut'))),
          ).samples;
          expect(dripsAcid(sampleOn(still, at(LAP.olmAttack))), proof.name).toBe(true);
          const upToTurn = (samples: readonly Sample[]) => hitOn(samples).filter((tick) => tick <= LAP.turnAttack);
          expect(upToTurn(still), proof.name).toEqual([6, 7, 8, 9, 10]);
          expect(upToTurn(steps), proof.name).toEqual([6, 10]);
          for (const samples of [still, steps]) {
            expect(swungOn(samples), proof.name).toEqual([5, 9, 13]);
            expect(headOn(sampleOn(samples, at(LAP.turnAttack))), proof.name).toEqual({
              attacked: false,
              faces: 'MIDDLE',
            });
          }
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'cannot save the other two: the second swing is hurt after unless it leaves from a tile no turn can be made from',
    () => {
      for (const wall of WALLS) {
        const proof = proofOf(wall);
        const [hx, hy] = standardTile(wall, 'Thumb');
        // Back on the Swing here tile, whichever way they went out.
        for (let x = hx - 4; x <= hx + 4; x++) {
          for (let y = hy - 4; y <= hy + 4; y++) {
            const { samples } = play(proof, at(10), scripted(throughTurn(wall, [x, y]).slice(0, 3)));
            if (!swungOn(samples).includes(LAP.secondThumbAttack)) continue;
            if (`${sampleOn(samples, at(LAP.secondThumbAttack)).state.playerPosition}` !== `${[hx, hy]}`) continue;
            expect(hitOn(samples), `${proof.name}, out to ${[x, y]}`).toEqual(expect.arrayContaining([6, 10]));
          }
        }
        // Back at the hand on any other tile, there is no hit, and no run that makes him turn.
        const toStart = wall === 'east' ? -1 : 1;
        for (const by of [1, 2, 3, 4]) {
          const stand: Tile = [hx, hy + by * toStart];
          const back = [
            beforeTick(at(LAP.thumbAttack), ATTACK),
            beforeTick(at(STEP_OUT), walkTo([hx + (wall === 'east' ? -2 : 2), hy + 2 * toStart])),
            beforeTick(at(STEP_BACK), walkTo(stand)),
            beforeTick(at(LAP.secondThumbAttack), ATTACK),
          ];
          const { samples } = play(proof, at(10), scripted(back));
          expect(sampleOn(samples, at(9)).state.playerPosition, `${proof.name}, ${stand}`).toEqual(stand);
          expect(swungOn(samples), `${proof.name}, ${stand}`).toEqual([5, 9]);
          for (let x = 28; x <= 37; x++) {
            for (let y = 34; y <= 54; y++) {
              const run = [...back, beforeTick(at(LAP.toTurn), walkTo([x, y]))];
              const head = headOn(sampleOn(play(proof, at(12), scripted(run)).samples, at(LAP.turnAttack)));
              expect(head.faces === 'MIDDLE' && !head.attacked, `${proof.name}, ${stand} to ${[x, y]}`).toBe(false);
            }
          }
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'works again on the next cycle, by when the tiles of this one are dry',
    () => {
      for (const wall of WALLS) {
        for (const seed of SEEDS) {
          const proof = proofOf(wall, seed);
          const out = specialTile(wall, 'stepOut');
          const script = [
            ...throughTurn(wall, out),
            beforeTick(at(LAP.toPinky), walkTo(standardTile(wall, 'Pinky'))),
            beforeTick(at(LAP_TICKS + LAP.pinkyAttack), ATTACK),
            beforeTick(at(LAP_TICKS + LAP.toThumb), walkTo(standardTile(wall, 'Thumb'))),
            ...throughTurn(wall, out, LAP_TICKS),
          ];
          const { samples } = play(proof, at(LAP_TICKS + LAP.dragAttack), scripted(script));
          expect(swungOn(samples), proof.name).toEqual([5, 9, 13, 17, 21, 25, 29]);
          const between = hitOn(samples).filter((tick) => tick > STEP_OUT + LAP_TICKS && tick <= LAP_TICKS + 9);
          expect(between, proof.name).toEqual([]);
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'is what Guided asks: following it alone passes',
    () => {
      for (const wall of WALLS) {
        const proof = proofOf(wall);
        const { passed, said } = follow(proof, [], at(LAP.olmAttack), at(LAP.dragAttack));
        expect({ passed, said }, proof.name).toEqual({ passed: true, said: [] });
      }
    },
    PROOF_TIMEOUT_MS,
  );
});

it('sends a missed swing or turn to the way back into the cycle, and the acid nowhere', () => {
  const [{ goal }] = acid.sections;
  expect(goal.expect.length).toBeGreaterThan(1);
  for (const { name, practicedIn } of goal.expect) {
    expect(practicedIn, name).toBe(name === ACID_CHECK ? undefined : meleeRecover.id);
  }
});
