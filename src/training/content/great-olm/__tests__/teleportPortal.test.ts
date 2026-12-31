// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  follow,
  guidedAnswers,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import { loadItemStats } from '../../../__tests__/testEngine';
import type { Sample, TakeInput } from '../../../model';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { clawSpecial, headFacing } from '../binding';
import { PORTAL_SHOWN_FOR, portalWarped, shownPortal } from '../drills';
import meleeRecover from '../melee-recover.tech';
import { LAP, LAP_TICKS, WALLS } from '../meleeCycle';
import { standardTile } from '../standardTiles';
import teleportPortal from '../teleport-portal.tech';
import { PORTAL_CAST_ON, PORTAL_SHOWS_ON, PORTAL_WORLDS, portalFight, RETURN_WITHIN } from '../teleportPortal';
import { playMelee } from './meleeLearner';

/**
 * Olm's own portal in the middle of the melee hand, on random tiles and both walls, by a learner who knows the
 * taught words alone (`meleeLearner.ts`): how far off it can be reached from the start, and that the way back
 * into the lap works from wherever it was.
 */
setUpProofEngine();

const away = (a: readonly number[], b: readonly number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

describe.skipIf(!WITH_ITEM_STATS)('returning from a portal', () => {
  it(
    'is reached from the start within ten tiles, and one of the next two claw specials starts the lap again',
    async () => {
      const itemStats = await loadItemStats();
      const counts = { reached: 0, warped: 0, next: 0, later: 0, back: 0 };
      for (const wall of WALLS) {
        const start = standardTile(wall, 'Pinky');
        for (let seed = 1; seed <= 40; seed++) {
          const name = `${wall}, seed ${seed}`;
          const { samples, cues, back } = playMelee({
            wall,
            itemStats,
            situation: portalFight({ wall, seed }),
            lostOn: PORTAL_SHOWS_ON,
            through: PORTAL_SHOWS_ON + RETURN_WITHIN,
          });
          const portal = samples.map(shownPortal).find((each) => each !== null)!;
          const reached = !samples.some(portalWarped);
          expect(reached, name).toBe(away([portal.x, portal.y], start) <= 10);
          counts[reached ? 'reached' : 'warped'] += 1;
          if (!reached) continue;
          expect([PORTAL_CAST_ON + LAP_TICKS, PORTAL_CAST_ON + 2 * LAP_TICKS], name).toContain(cues[0]);
          counts[cues[0] === PORTAL_CAST_ON + LAP_TICKS ? 'next' : 'later'] += 1;
          const done = back === cues[0] + LAP_TICKS;
          if (done) counts.back += 1;
          else expect(spoiled(samples, cues[0]), name).toBe(true);
        }
      }
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify(counts)}\n`);
      expect(counts.reached).toBeGreaterThan(counts.warped);
      expect(counts.back / counts.reached).toBeGreaterThan(0.8);
    },
    PROOF_TIMEOUT_MS,
  );

  /** Lightning on the way in, or a first swing for nothing (`meleeRecover.test.ts`). */
  const spoiled = (samples: readonly Sample[], cue: number) =>
    samples.some((sample) => sample.tick > cue && sample.tick <= cue + LAP_TICKS && sample.walkHeld) ||
    headFacing(samples.find(({ tick }) => tick === cue + 2 * LAP.olmAttack)!) !== 'RIGHT';

  it(
    'is his own cast, on the tile each world names, with nothing moved by it',
    () => {
      for (const [index, world] of variationsOf(teleportPortal).entries()) {
        const { portal, cueOn } = PORTAL_WORLDS[index];
        const proof: ProofWorld = { name: variationName(world)!, world, example: [] };
        const { samples, passed, said } = follow(proof, [], PORTAL_SHOWS_ON - 1, PORTAL_SHOWS_ON + RETURN_WITHIN);
        const shown = shownPortal(samples[0])!;
        expect(samples[0].tick, proof.name).toBe(PORTAL_SHOWS_ON);
        expect([shown.x, shown.y], proof.name).toEqual(portal);
        expect(samples.some(portalWarped), proof.name).toBe(false);
        expect(samples.find((sample) => clawSpecial(sample) !== null)?.tick, proof.name).toBe(PORTAL_SHOWS_ON + cueOn);
        // Following Guided alone passes.
        expect({ passed, said }, proof.name).toEqual({ passed: true, said: [] });
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'is asked for on the ticks a run still gets there, and on no others',
    () => {
      for (const [index, world] of variationsOf(teleportPortal).entries()) {
        const { portal } = PORTAL_WORLDS[index];
        const proof: ProofWorld = { name: variationName(world)!, world, example: [] };
        const through = PORTAL_SHOWS_ON + PORTAL_SHOWN_FOR;
        for (let tick = PORTAL_SHOWS_ON + 1; tick <= through; tick++) {
          const run = beforeTick(tick, walkTo(portal));
          const warped = play(proof, through, scripted([run])).samples.some(portalWarped);
          const { answers, held } = guidedAnswers(proof, [], tick, [run.input as TakeInput]);
          expect(held, `${proof.name}, on ${tick}`).toBe(!warped);
          if (held) expect([...answers.values()], `${proof.name}, on ${tick}`).toEqual(['taken']);
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it('sends a lap not started or not finished to the way back alone, and a missed portal nowhere', () => {
    expect(teleportPortal.sections[0].goal.expect.map((check) => check.practicedIn)).toEqual([
      undefined,
      meleeRecover.id,
      meleeRecover.id,
    ]);
  });
});
