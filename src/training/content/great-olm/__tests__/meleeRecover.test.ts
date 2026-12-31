// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { PROOF_TIMEOUT_MS, setUpProofEngine, WITH_ITEM_STATS } from '../../../__tests__/answersProof';
import { loadItemStats } from '../../../__tests__/testEngine';
import type { Sample, TakeInput } from '../../../model';
import { beforeTick, walkTo } from '../../../tech';
import { headAttacked, headFacing, headTurned, type OlmWall, olm } from '../binding';
import { burstHit, pendingBurst, shownPortal } from '../drills';
import { ATTACK, FIRST_LAP_TICK, LAP, LAP_TICKS, quietUntil, routeInputs, WALLS } from '../meleeCycle';
import { standardTile } from '../standardTiles';
import { type MeleeFight, type MeleeLearnerOptions, playMelee } from './meleeLearner';

/**
 * The way back into the 4:1 from the start that `olm-teleport-portal` and `olm-flame-wall` teach, played on the engine by a
 * learner who knows the taught words alone (`meleeLearner.ts`): out of every tick of a lap, after every kind of
 * slip, on both walls. No recording shows it, so this is its evidence, with how often it fails and why.
 */
setUpProofEngine();

const SEEDS = [1, 2, 3];
/** What a learner clicks by mistake: nothing, the hand, past the middle, or far beyond it. */
const slipsOn = (wall: OlmWall): readonly (TakeInput | null)[] => [
  null,
  ATTACK,
  walkTo(standardTile(wall, 'Mage Mid / Turn')),
  walkTo(wall === 'east' ? [37, 51] : [28, 36]),
];

interface Slipped extends MeleeFight {
  readonly name: string;
  readonly on: number;
}

/** Every slip on every tick of the lap that starts on `from`; they notice it three ticks later. */
async function everySlip(from: number, options: Partial<MeleeLearnerOptions> = {}): Promise<Slipped[]> {
  const itemStats = await loadItemStats();
  const lap = routeInputs('east', 1).length;
  expect(lap).toBeGreaterThan(0);
  return WALLS.flatMap((wall) =>
    SEEDS.flatMap((seed) =>
      Array.from({ length: LAP_TICKS }, (_, index) => from + 1 + index).flatMap((on) =>
        slipsOn(wall).map((click, kind) => {
          const played = [
            ...quietUntil(wall, from),
            // The route's first lap, moved to this one.
            ...routeInputs(wall, 1)
              .filter((input) => input.beforeTick > FIRST_LAP_TICK)
              .map((input) => ({ ...input, beforeTick: input.beforeTick + from - FIRST_LAP_TICK })),
          ].filter((input) => input.beforeTick < on);
          const fight = playMelee({
            wall,
            itemStats,
            situation: olm.methodSituation({ wall, style: 'melee', seed, throughTick: 1 }),
            through: on + 110,
            played: click === null ? played : [...played, beforeTick(on, click)],
            lostOn: on + 2,
            ...options,
          });
          return { ...fight, on, name: `${wall}, seed ${seed}, slip ${kind} on ${on}` };
        }),
      ),
    ),
  );
}

const on = (samples: readonly Sample[], tick: number) => samples.find((sample) => sample.tick === tick);

type Cause = 'portal' | 'lightning' | 'no damage' | 'crystals' | 'unexplained';
/** Why the try begun on `cue` did not finish a lap. */
function causeOf({ samples }: MeleeFight, cue: number): Cause {
  const way = samples.filter((sample) => sample.tick > cue && sample.tick <= cue + LAP_TICKS);
  if (way.some((sample) => shownPortal(sample) !== null)) return 'portal';
  if (way.some((sample) => sample.walkHeld)) return 'lightning';
  if (way.some(burstHit)) return 'crystals';
  // He looks to the hand on his quiet step only if a swing since the claw special damaged it.
  const quiet = on(samples, cue + LAP.olmAttack * 2);
  return quiet !== undefined && headFacing(quiet) !== 'RIGHT' ? 'no damage' : 'unexplained';
}

/** Tries, those that finished a lap, and the causes of the rest. */
function tally(fights: readonly Slipped[]) {
  const causes: Partial<Record<Cause, number>> = {};
  let tries = 0;
  let back = 0;
  for (const fight of fights) {
    for (const [index, cue] of fight.cues.entries()) {
      const finished = index === fight.cues.length - 1 && fight.back !== null;
      // One the fight was stopped in is no try.
      if (!finished && fight.samples[fight.samples.length - 1].tick < cue + LAP_TICKS) continue;
      tries += 1;
      if (finished) back += 1;
      else {
        const cause = causeOf(fight, cue);
        causes[cause] = (causes[cause] ?? 0) + 1;
      }
    }
  }
  return {
    fights: fights.length,
    first: fights.filter(({ cues, back: done }) => cues.length === 1 && done).length,
    tries,
    back,
    causes,
  };
}

/** A learner standing at the start, on each wall, as he uses each of his specials that starts a lap. */
const WAITS = WALLS.flatMap((wall) =>
  [
    { special: 'crystals', cueOn: FIRST_LAP_TICK, seed: 2 },
    { special: 'lightning', cueOn: FIRST_LAP_TICK + LAP_TICKS, seed: 49 },
  ].map(({ special, cueOn, seed }) => ({
    name: `${wall}, ${special}`,
    wall,
    special,
    cueOn,
    /** Up to `throughTick`, the hand left alone. */
    situation: (throughTick = cueOn - 1) =>
      olm.methodSituation({
        wall,
        style: 'melee',
        seed,
        combatSeed: 1,
        throughTick,
        prefix: cueOn === FIRST_LAP_TICK ? [] : quietUntil(wall, FIRST_LAP_TICK),
      }),
  })),
);

describe.skipIf(!WITH_ITEM_STATS)('the way back into the melee lap, on the engine', () => {
  it(
    'works out of every tick of a lap, whatever the slip, but for a portal, lightning, crystals on the tile or a swing for nothing',
    async () => {
      // Crystal Burst comes next in one lap, Lightning in the other.
      const burst = await everySlip(FIRST_LAP_TICK + 2 * LAP_TICKS);
      const lightning = await everySlip(FIRST_LAP_TICK);
      const counts = { burst: tally(burst), lightning: tally(lightning) };
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify(counts)}\n`);
      for (const fight of [...burst, ...lightning]) {
        // The claw special they need is never more than two cycles off.
        expect(fight.cues[0] - fight.on, fight.name).toBeLessThanOrEqual(2 * LAP_TICKS);
      }
      for (const { tries, back, causes } of Object.values(counts)) {
        expect(causes.unexplained).toBeUndefined();
        expect((back / (tries - (causes.portal ?? 0))) * 100).toBeGreaterThan(50);
      }
      // Nearly everyone is back in the end, by going back to the start and waiting again.
      const all = [...burst, ...lightning];
      expect(all.filter(({ back }) => back !== null).length / all.length).toBeGreaterThan(0.95);
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'leaves two ticks to see the claw special in, and not three',
    async () => {
      const itemStats = await loadItemStats();
      for (const { wall, cueOn, name, situation } of WAITS) {
        const common = { wall, itemStats, situation: situation(), lostOn: cueOn };
        const through = cueOn + LAP_TICKS;
        for (const slow of [0, 1, 2]) {
          expect(playMelee({ ...common, through, slow }).back, `${name}, ${slow} late`).toBe(through);
        }
        expect(playMelee({ ...common, through, slow: 3 }).back, `${name}, 3 late`).toBeNull();
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'has no simpler cue in what Olm does: his attacks and turns start a lap only by chance',
    async () => {
      const firstTry = async (cue?: (sample: Sample) => boolean) => {
        const options = cue === undefined ? {} : { cue };
        const { first, fights } = tally(await everySlip(FIRST_LAP_TICK + 2 * LAP_TICKS, options));
        return first / fights;
      };
      const [special, attack, turn] = [
        await firstTry(),
        await firstTry(headAttacked),
        await firstTry((sample) => headTurned(sample) !== null),
      ];
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify({ special, attack, turn })}\n`);
      expect(special).toBeGreaterThan(0.7);
      expect(attack).toBeLessThan(0.5);
      expect(turn).toBeLessThan(0.5);
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'keeps the crystals off the tile the lap is swung from by waiting at the start',
    async () => {
      const itemStats = await loadItemStats();
      for (const { name, wall, special, cueOn, situation } of WAITS) {
        if (special !== 'crystals') continue;
        const thumb = standardTile(wall, 'Thumb');
        const common = { wall, itemStats, lostOn: cueOn, through: cueOn + LAP.thumbAttack };
        const taught = playMelee({ ...common, situation: situation() });
        const burst = pendingBurst(on(taught.samples, cueOn)!)!;
        expect([burst.x, burst.y], name).not.toEqual(thumb);
        expect(taught.samples.some(burstHit), name).toBe(false);
        // The same fight from its beginning, waiting on that tile, brings them onto it.
        const waits = playMelee({ ...common, situation: situation(1), played: [beforeTick(2, walkTo(thumb))] });
        const under = pendingBurst(on(waits.samples, cueOn)!)!;
        expect([under.x, under.y], name).toEqual(thumb);
      }
    },
    PROOF_TIMEOUT_MS,
  );
});
