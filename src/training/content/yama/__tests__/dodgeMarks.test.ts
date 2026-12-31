// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import {
  examplePlayed,
  FULL,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, TickInput, Tile } from '../../../model';
import { tilesWithinReach } from '../../../stepMarks';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { crashSetAimedIn } from '../crashAnswers';
import mageFlares from '../mage-flares.tech';
import magePhase from '../mage-phase.tech';
import mageWaves from '../mage-waves.tech';

/**
 * The Shadow Crash dodge Guided marks, for a learner anywhere in the arena while shadow waves cross it,
 * against the real fight (`answersProof.ts`): the marked click never leaves them hit, by the fireballs or
 * by a wave, where some click within reach would have left them clear of both. Every set of the two bursts
 * that fall with waves about, in the lessons that have both. What a click meets is read off the engine's
 * damage up to the hit that the next set's own dodge could still avoid.
 *
 * `TRAINING_ANSWERS=full` starts from every tile around the middle, not every third, in every world.
 */
setUpProofEngine();
const HOME: Tile = [30, 36];
const counts = { starts: 0, marks: 0, clear: 0, noneClear: 0 };
afterAll(() => {
  if (FULL) process.stdout.write(`dodges ${JSON.stringify(counts)}\n`);
});

/** The bursts met with waves in the arena: the learner walks off on `from`, and the sets are aimed on these ticks. */
const BURSTS = [
  { from: 87, sets: [98, 101, 104] },
  { from: 116, sets: [126, 129, 132] },
] as const;
const NEXT_SET = 3;

const hitBy = (samples: readonly Sample[], source: string, after: number, through: number) =>
  samples.some((sample) =>
    sample.state.damageHistory.some(
      (hit) =>
        hit.tick === sample.tick &&
        hit.targetId === 'player' &&
        hit.source === source &&
        hit.tick > after &&
        hit.tick <= through,
    ),
  );

/** Whether a click leaves the learner clear of the set aimed on `tell` and of every wave until the next set's dodge can act. */
function clear(world: ProofWorld, inputs: readonly TickInput[], tell: number, click: TakeInput): boolean {
  const { samples } = play(world, tell + 6, scripted([...inputs, beforeTick(tell + 1, click)]));
  // The first tick after the tell is hit where they already stood; the set explodes by its own offset.
  return !hitBy(samples, 'Waves', tell + 1, tell + NEXT_SET + 1) && !hitBy(samples, 'Fireball', tell + 1, tell + 5);
}

const LESSONS = [mageWaves, mageFlares, magePhase];
const WORLDS = LESSONS.flatMap((lesson) => variationsOf(lesson).slice(0, FULL ? 2 : 1));

describe.skipIf(!WITH_ITEM_STATS)('the marked dodge, with shadow waves about', () => {
  for (const tech of WORLDS) {
    it(
      `${tech.id}, ${variationName(tech)}: never leads into a wave where a clear dodge is in reach`,
      () => {
        const world: ProofWorld = { name: tech.id, world: tech, example: examplePlayed(tech) };
        const mismatches: string[] = [];
        for (const { from, sets } of BURSTS) {
          for (let dx = -9; dx <= 9; dx += FULL ? 1 : 3) {
            for (let dy = -6; dy <= 6; dy += FULL ? 1 : 3) {
              const start: Tile = [HOME[0] + dx, HOME[1] + dy];
              counts.starts += 1;
              const made: TickInput[] = [
                ...world.example.filter((each) => each.beforeTick < from),
                beforeTick(from, walkTo(start)),
              ];
              const marks: { readonly tell: number; readonly to: Tile; readonly before: readonly TickInput[] }[] = [];
              play(world, sets[2] + 1, (tick, ask) => {
                // Only the sets are answered: a wave's own hold, and the way back, would move them.
                const tell = tick > from ? ask() : null;
                if (tick <= from) return scripted(made)(tick);
                const held = (sets as readonly number[]).includes(tick - 1) ? tell?.held?.required : undefined;
                const dodge = held?.find((input) => input.aim?.instruction.toLowerCase().includes('fireballs'));
                if (dodge?.aim?.mark == null) return [];
                marks.push({ tell: tick - 1, to: dodge.aim.mark.step, before: [...made] });
                made.push(beforeTick(tick, walkTo(dodge.aim.mark.step)));
                return [walkTo(dodge.aim.mark.step)];
              });
              for (const { tell, to, before } of marks) {
                counts.marks += 1;
                if (clear(world, before, tell, walkTo(to))) {
                  counts.clear += 1;
                  continue;
                }
                const { samples } = play(world, tell, scripted(before));
                const last = samples[samples.length - 1];
                expect(crashSetAimedIn(last), `${tell}`).not.toBeNull();
                const at: Tile = [last.state.playerPosition[0], last.state.playerPosition[1]];
                const better = tilesWithinReach(at).find((tile) => clear(world, before, tell, walkTo(tile)));
                if (better === undefined) counts.noneClear += 1;
                else
                  mismatches.push(`from [${start}], set of ${tell} at [${at}]: marked [${to}], clear on [${better}]`);
              }
            }
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }
});
