// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { PrayerType } from '../../../../types/simulation';
import {
  examplePlayed,
  follow,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import { loadItemStats } from '../../../__tests__/testEngine';
import type { Sample, TakeInput } from '../../../model';
import { beforeTick, resolvedTeaching, variationName, variationsOf, walkTo } from '../../../tech';
import { attackPart, clawSpecial, headAttacked, headTurned, type OlmWall, olm, olmCount } from '../binding';
import mageRecover from '../mage-recover.tech';
import { FIRST_CAST_ON, RECOVER_WITHIN, recoverSituation, TAKEOVER_ON } from '../mageRecover';
import { standardTile } from '../standardTiles';
import { type LapFight, type LapOptions, playLaps } from './lapLearner';
import { hitsOnPlayer, idleFrom, standsOn, standsStill } from './olmProof';

/**
 * The way back into the 3:0 that `olm-mage-recover` teaches, played on the engine by a learner who knows the
 * taught words alone (`lapLearner.ts`): out of every tick of three laps, after every kind of slip, on both walls.
 * No recording shows it, so this is its evidence, with where it does not hold.
 */
setUpProofEngine();

const WALLS: readonly OlmWall[] = ['east', 'west'];
/** The first cast hits on 5 and splashes on 30, so the slips come in both kinds of lap. */
const SEEDS = [5, 30];
/** What a learner clicks by mistake: nothing, the hand, far past the mage side, or the start. */
const slipsOn = (wall: OlmWall): readonly (TakeInput | null)[] => [
  null,
  attackPart('mage'),
  walkTo(wall === 'east' ? [37, 52] : [28, 36]),
  walkTo(standardTile(wall, 'Pinky')),
];

interface Slipped extends LapFight {
  readonly name: string;
  readonly on: number;
}

/** Every slip, on every tick from Olm's first action through the end of the third lap. */
async function everySlip(options: Partial<LapOptions> & { readonly specials: boolean }): Promise<Slipped[]> {
  const { specials, ...rest } = options;
  const itemStats = await loadItemStats();
  return WALLS.flatMap((wall) =>
    SEEDS.flatMap((seed) =>
      Array.from({ length: 25 }, (_, index) => 8 + index).flatMap((on) =>
        slipsOn(wall).map((click, kind) => {
          const situation = olm.methodSituation({ wall, style: 'mage', seed, throughTick: 4, specials });
          const fight = playLaps({
            wall,
            itemStats,
            situation,
            through: on + 90,
            slip: { on, click },
            stopAfter: 1,
            ...rest,
          });
          return { ...fight, name: `${wall}, seed ${seed}, slip ${kind} on ${on}`, on };
        }),
      ),
    ),
  );
}

const attacks = (samples: readonly Sample[]) =>
  samples.filter((sample) => headAttacked(sample) || clawSpecial(sample) !== null).map(({ tick }) => tick);

/** Held in place by lightning, or moved by a portal, in the lap started on `cue`. */
const heldOrWarped = (samples: readonly Sample[], cue: number) =>
  samples.some(({ tick, walkHeld, state }, index) => {
    if (tick <= cue || tick > cue + 16) return false;
    const [x, y] = state.playerPosition;
    const [fromX, fromY] = samples[index - 1].state.playerPosition;
    return walkHeld || Math.max(Math.abs(x - fromX), Math.abs(y - fromY)) > 2;
  });

const WORLDS = variationsOf(mageRecover).map((world): ProofWorld & { readonly wall: OlmWall } => ({
  name: variationName(world)!,
  wall: world.setup as OlmWall,
  world,
  example: [],
}));

describe('the worlds of "Restart the mage cycle"', () => {
  it('are one a wall, and say the same', () => {
    expect(WORLDS.map(({ name }) => name)).toEqual(['East wall', 'West wall']);
    expect(resolvedTeaching(mageRecover, 1)).toEqual(resolvedTeaching(mageRecover, 0));
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the opening of "Restart the mage cycle"', () => {
  it.each(WORLDS)('$name: stands still on the start, on 1, with nothing on its way to them', async ({ world }) => {
    const itemStats = await loadItemStats();
    const idle = idleFrom(world, itemStats, 12);
    const [opening] = idle;
    expect(opening.tick).toBe(TAKEOVER_ON - 1);
    expect(standsOn(opening, 'Pinky')).toBe(true);
    expect(standsStill(opening)).toBe(true);
    expect(opening.state.activePrayer).toBe(PrayerType.ProtectMagic);
    expect(olmCount(opening)).toBe(1);
    // He turned to the middle on the 4 before it.
    expect(headTurned(opening, 1)).toEqual({ from: 'LEFT', to: 'MIDDLE' });
    // No hit just landed, and left alone he only turns to them on his next action: his first attack is the one after.
    expect(opening.events.filter(({ type }) => type === 'hitsplat_spawned')).toEqual([]);
    const firstCast = TAKEOVER_ON + FIRST_CAST_ON;
    expect(attacks(idle)[0]).toBe(firstCast + 4);
    expect(hitsOnPlayer(idle).every((tick) => tick > firstCast + 4)).toBe(true);
  });

  it.each(WORLDS)('$name: played as shown, nothing ever hits them', (proof) => {
    const { samples, passed } = play(proof, TAKEOVER_ON + 10, scripted(examplePlayed(proof.world)));
    expect(passed).toBe(true);
    expect(attacks(samples)).toEqual([]);
    expect(hitsOnPlayer(samples)).toEqual([]);
    // Every cast is clicked on a 3 of the count shown.
    for (const { beforeTick: tick, input } of examplePlayed(proof.world)) {
      if (input.kind === 'action') expect(olmCount(sampleOn(samples, tick))).toBe(4);
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the way back into the cycle, on the engine', () => {
  it(
    'works the first time out of every tick of a lap, whatever the slip, with the claw specials off',
    async () => {
      const fights = await everySlip({ specials: false });
      expect(fights).toHaveLength(400);
      const waiting: number[] = [];
      for (const { name, cues, on, laps, samples } of fights) {
        expect(cues, name).toHaveLength(1);
        expect(laps.at(-1)! - on, name).toBeLessThanOrEqual(24);
        // From the start to the first cast; he never gets them again once it has left.
        const away = samples.filter((sample) => sample.tick <= cues[0] && !standsOn(sample, 'Pinky'));
        const home = Math.max(on, (away.at(-1)?.tick ?? 0) + 1);
        const caught = attacks(samples).filter((tick) => tick >= home);
        expect(
          caught.every((tick) => tick <= cues[0] + 4),
          name,
        ).toBe(true);
        waiting.push(caught.length);
      }
      if (process.env.PROOF_COUNTS) {
        process.stdout.write(`${JSON.stringify([0, 1, 2].map((n) => waiting.filter((each) => each === n).length))}\n`);
      }
      // Waiting there costs an attack in most of them, and never more than two: the lesson says he may hit them.
      expect(Math.max(...waiting)).toBe(2);
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'needs the click on 3: a tick to either side never gets the lap back',
    async () => {
      for (const off of [-1, 1]) {
        const fights = await everySlip({ specials: false, off });
        for (const { name, laps, on } of fights)
          expect(
            laps.filter((tick) => tick > on + 3),
            `${name}, ${off}`,
          ).toEqual([]);
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'with the specials on is spoiled only by lightning or a portal, and then works from another count',
    async () => {
      const fights = await everySlip({ specials: true });
      const spoiled = fights.filter(({ cues }) => cues.length > 1);
      for (const { name, cues, samples, on, laps } of fights) {
        expect(laps.at(-1), name).toBeGreaterThan(on);
        expect(laps.at(-1)! - on, name).toBeLessThanOrEqual(48);
        for (const cue of cues.slice(0, -1)) expect(heldOrWarped(samples, cue), `${name}, from ${cue}`).toBe(true);
      }
      if (process.env.PROOF_COUNTS) process.stdout.write(`spoiled ${spoiled.length} of ${fights.length}\n`);
      expect(spoiled.length).toBeGreaterThan(0);
      expect(spoiled.length).toBeLessThan(fights.length / 20);
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'works from any 3 of his count at the start, whatever he did on the 4 before it',
    async () => {
      const itemStats = await loadItemStats();
      for (const wall of WALLS) {
        const did = new Set<string>();
        for (const seed of [1, 2, 3, 4, 5]) {
          const situation = recoverSituation(wall, { seed });
          const idle = playLaps({ wall, itemStats, situation, lost: true, off: 100, through: 60 });
          for (let on = TAKEOVER_ON + FIRST_CAST_ON; on < TAKEOVER_ON + 36; on += 4) {
            const four = idle.samples.find(({ tick }) => tick === on - 4);
            if (four) did.add(headAttacked(four) ? 'attacked' : headTurned(four) ? 'turned' : 'nothing');
            // Counted from the 4 before `on`, which a silent action still is on the count shown.
            const fight = playLaps({ wall, itemStats, situation, startsOn: on, through: on + 13, stopAfter: 1 });
            expect(fight.laps, `${wall}, seed ${seed}, cast on ${on}`).toHaveLength(1);
          }
        }
        expect(did, wall).toEqual(new Set(['attacked', 'turned', 'nothing']));
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'never works walking, and with the staff on Longrange on every other count alone',
    async () => {
      const itemStats = await loadItemStats();
      const walks = (input: TakeInput) => (input.kind === 'walk' ? withCtrl(input) : input);
      const longrange = beforeTick(TAKEOVER_ON, { kind: 'action', action: { type: 'attackStyleChange', index: 1 } });
      const counts = Array.from({ length: 8 }, (_, index) => TAKEOVER_ON + FIRST_CAST_ON + 4 * index);
      for (const wall of WALLS) {
        const situation = recoverSituation(wall);
        const works = (options: Partial<LapOptions>) =>
          counts.map(
            (on) =>
              playLaps({ wall, itemStats, situation, startsOn: on, through: on + 17, stopAfter: 1, ...options }).laps
                .length === 1,
          );
        expect(new Set(works({ as: walks })), `${wall}, walking`).toEqual(new Set([false]));
        // A tile short of past the middle: he lets it by only where that action is a free one. Not on the lesson's own.
        expect(works({ before: [longrange] }), `${wall}, Longrange`).toEqual(counts.map((_, index) => index % 2 === 1));
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'has time in the lesson for one more try, wherever the first goes wrong',
    async () => {
      const itemStats = await loadItemStats();
      const ends = TAKEOVER_ON + RECOVER_WITHIN;
      for (const wall of WALLS) {
        const situation = recoverSituation(wall);
        for (let on = TAKEOVER_ON + FIRST_CAST_ON; on <= TAKEOVER_ON + 10; on++) {
          for (const [kind, click] of slipsOn(wall).entries()) {
            const slip = { on, click };
            const startsOn = TAKEOVER_ON + FIRST_CAST_ON;
            const { laps } = playLaps({ wall, itemStats, situation, startsOn, slip, stopAfter: 1, through: ends });
            expect(laps.length, `${wall}, slip ${kind} on ${on}`).toBeGreaterThan(0);
          }
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'is what Guided asks: following it alone passes on both walls',
    () => {
      for (const proof of WORLDS) {
        const { passed, said } = follow(proof, [], TAKEOVER_ON - 1, TAKEOVER_ON + RECOVER_WITHIN + 1);
        expect({ passed, said }, proof.name).toEqual({ passed: true, said: [] });
      }
    },
    PROOF_TIMEOUT_MS,
  );
});
