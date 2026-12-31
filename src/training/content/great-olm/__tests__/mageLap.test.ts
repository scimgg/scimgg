// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { inWorld } from '../../../__tests__/sessionFixtures';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import type { TakeInput, Tech, TickInput, Tile } from '../../../model';
import { TrainingSession } from '../../../session';
import { practiceOffers, type TrainingSessionView } from '../../../sessionView';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { clawSpecial, handDefeated, headAttacked, type OlmWall, olm, playerAttack } from '../binding';
import mageRecover from '../mage-recover.tech';
import mageRepeat from '../mage-repeat.tech';
import { LAP_CHECKS, REPEAT_SEEDS, repeatedLap, repeatSituation } from '../mageLap';
import { standardTile } from '../standardTiles';
import { type LapFight, playLaps } from './lapLearner';

/**
 * The 3:0 lap after lap until the mage hand falls, on the engine the app plays, by a learner who reads each
 * first cast off Olm's head (`lapLearner.ts`); and `olm-mage-repeat` through the session: a mistake is the one
 * thing its lap reports, the next lap is judged again, and it ends with the hand.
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
const attacks = ({ samples }: LapFight) =>
  samples.filter((sample) => headAttacked(sample) || clawSpecial(sample) !== null).map(({ tick }) => tick);
const lengths = ({ laps }: LapFight) => laps.map((tick, index) => tick - (laps[index - 1] ?? 4));
const castsOf = ({ samples }: LapFight) =>
  samples.filter((sample) => playerAttack(sample, 'mage', 'magic')).map(({ tick }) => tick);
const ends = ({ samples }: LapFight) => samples[samples.length - 1];

describe.skipIf(!WITH_ITEM_STATS)('the 3:0 until the mage hand falls', () => {
  for (const wall of WALLS) {
    it(
      `${wall} wall: read off his head it never lets Olm attack, in laps of 12 ticks, 16 after a splash`,
      () => {
        const seeds = [...Object.values(REPEAT_SEEDS), 1, 2, 3, 4, 6, 7, 8, 9];
        for (const seed of seeds) {
          const situation = olm.methodSituation({ wall, style: 'mage', seed, throughTick: 4 });
          const fight = playLaps({ wall, itemStats, situation, through: 300 });
          expect(handDefeated(ends(fight), 'mage'), `seed ${seed}`).toBe(true);
          expect(attacks(fight), `seed ${seed}`).toEqual([]);
          expect(fight.cues, `seed ${seed}`).toEqual([]);
          for (const length of lengths(fight)) expect([12, 16], `seed ${seed}`).toContain(length);
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      `${wall} wall: the third cast is as good from any tile on the way back, to the hand's death`,
      () => {
        const [x, y] = standardTile(wall, 'Mage Back');
        const toward = wall === 'east' ? -1 : 1;
        const tiles: readonly Tile[] = [0, 1, 2, 3, 4, 5].map((by) => [x, y + by * toward]);
        expect(tiles).toContainEqual(standardTile(wall, 'Third cast'));
        expect(tiles.at(-1)).toEqual(standardTile(wall, 'Pinky'));
        const seeds = Array.from({ length: 30 }, (_, index) => index + 1);
        for (const specials of [true, false]) {
          const fought = tiles.map((back) =>
            seeds.map((seed) => {
              const situation = olm.methodSituation({ wall, style: 'mage', seed, throughTick: 4, specials });
              const fight = playLaps({ wall, itemStats, situation, through: 300, back });
              expect(handDefeated(ends(fight), 'mage'), `${back}, seed ${seed}`).toBe(true);
              expect(attacks(fight), `${back}, seed ${seed}`).toEqual([]);
              expect(fight.cues, `${back}, seed ${seed}`).toEqual([]);
              return { laps: fight.laps, casts: castsOf(fight) };
            }),
          );
          // The same laps and casts, tick for tick, wherever on the way it was made.
          for (const [index, fights] of fought.entries()) expect(fights, `${tiles[index]}`).toEqual(fought[0]);
          if (process.env.PROOF_COUNTS) {
            const sum = (of: 'laps' | 'casts') => fought[0].reduce((all, each) => all + each[of].length, 0);
            process.stdout.write(`${wall} specials ${specials}: ${sum('laps')} laps, ${sum('casts')} casts\n`);
          }
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      `${wall} wall: the lesson's two fights open one each way, and splash again later`,
      () => {
        const lap = (branch: keyof typeof REPEAT_SEEDS) =>
          lengths(playLaps({ wall, itemStats, situation: repeatSituation(wall, branch), through: 300 }));
        // The example's own laps, the opening's and the two after it.
        expect(lap('across').slice(0, 3)).toEqual([12, 12, 12]);
        expect(lap('middle').slice(0, 3)).toEqual([16, 12, 12]);
        for (const branch of ['across', 'middle'] as const) expect(lap(branch).slice(3)).toContain(16);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  }
});

/** The lesson in world `index`, with the learner clicking `inputs`, until it ends. */
async function drill(index: number, inputs: readonly TickInput[]) {
  const host = new FakeHost(engineFor(mageRepeat, itemStats));
  for (const { beforeTick: tick, input } of inputs) {
    host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(mageRepeat, host, 'solo', inWorld(mageRepeat, index));
  const view = () => session.getSnapshot();
  let fell: number | null = null;
  host.subscribe((event) => {
    if (event.type === 'tick' && handDefeated(event.sample, 'mage')) fell ??= event.sample.tick;
  });
  await host.settle();
  session.start();
  host.tickUntil(() => fell !== null || view().phase === 'verdict', 400);
  host.tickUntil(() => view().phase === 'verdict', 40);
  return { view, fell };
}

const WORLDS = variationsOf(mageRepeat).map((world, index) => ({
  index,
  name: variationName(world)!,
  wall: world.setup as OlmWall,
  situation: world.situation,
}));
const judgedOf = (view: TrainingSessionView) =>
  view.receipts.filter(({ outcome }) => outcome === 'clean' || outcome === 'miss');

/** One slip in the first repeated lap, by the tick into it, with what it reports and the lesson it offers. */
const SLIPS: readonly {
  readonly what: string;
  readonly at: number;
  readonly click: (wall: OlmWall) => TakeInput | null;
  readonly check: string;
  readonly offers: string;
}[] = [
  {
    what: 'staying where the third cast was made',
    at: 1,
    click: () => null,
    check: LAP_CHECKS.melee,
    offers: 'olm-turn-timing',
  },
  {
    what: 'staying at the start after the first cast',
    at: 5,
    click: () => null,
    check: LAP_CHECKS.away,
    offers: 'olm-mage-drag',
  },
  {
    what: 'running too far after a hit',
    at: 9,
    click: (wall) => walkTo(standardTile(wall, 'Mage Far')),
    check: LAP_CHECKS.back,
    offers: 'olm-mage-cycle',
  },
];

/**
 * Guided in world `index`, answered as it asks: a ground click on its marked tile, any other input as it is.
 * `quick`: a learner who clicks each running prompt as it shows, else one who clicks only while the fight is held.
 */
async function guided(lesson: Tech, index: number, quick: boolean) {
  const host = new FakeHost(engineFor(lesson, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', inWorld(lesson, index));
  const view = () => session.getSnapshot();
  const said = new Set<string>();
  let holds = 0;
  let attacked = 0;
  host.subscribe((event) => {
    if (event.type === 'tick' && (headAttacked(event.sample) || clawSpecial(event.sample) !== null)) attacked += 1;
  });
  await host.settle();
  session.start();
  for (let guard = 0; guard < 400 && view().guided?.state !== 'done' && view().ending === null; guard++) {
    const holding = view().phase === 'holding';
    if (holding) holds += 1;
    if (holding || (quick && view().guided?.flow?.now)) {
      for (const { input, aim } of session.getHeldInputs() ?? []) {
        host.learner(aim?.mark ? walkTo(aim.mark.step) : input);
      }
    }
    expect(view().phase, `tick ${host.engine.currentTick}: not answered`).not.toBe('holding');
    host.tick();
    const { note } = view();
    if (note !== null) said.add(note.text);
  }
  return { view, said: [...said], holds, attacked };
}

describe.skipIf(!WITH_ITEM_STATS)('Guided through the two lap lessons', () => {
  it.each(WORLDS)(
    '$name: follows the learner own casts, later splashes included, until the hand falls',
    async ({ index }) => {
      const quick = await guided(mageRepeat, index, true);
      const slow = await guided(mageRepeat, index, false);
      for (const run of [quick, slow]) {
        expect(run.said).toEqual([]);
        expect(run.attacked).toBe(0);
        expect(run.view().ending).toBe(repeatedLap.endsWhen.ending);
      }
      // The fight stops where the lesson is, the run after Olm's turn; the rest only for one who does not keep up.
      expect(quick.holds).toBeGreaterThan(0);
      expect(slow.holds).toBeGreaterThan(2 * quick.holds);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it.each(variationsOf(mageRecover).map((world, index) => ({ name: variationName(world)!, index })))(
    'Restart the mage cycle, $name: plays through as asked',
    async ({ index }) => {
      const { view, said } = await guided(mageRecover, index, false);
      expect(said).toEqual([]);
      expect(view().guided).toMatchObject({ state: 'done', playedThrough: true });
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe.skipIf(!WITH_ITEM_STATS)('Keep casting until the hand falls', () => {
  it.each(WORLDS)(
    '$name: passes every lap to the end of the hand, and ends there',
    async ({ index, wall, situation }) => {
      const fight = playLaps({ wall, itemStats, situation, through: 300 });
      const { view, fell } = await drill(index, fight.inputs);
      expect(fell).toBe(ends(fight).tick);
      const judged = judgedOf(view());
      expect(judged.map(({ outcome }) => outcome)).not.toContain('miss');
      expect(view().ending).toBe(repeatedLap.endsWhen.ending);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  for (const world of WORLDS) {
    it.each(SLIPS)(
      `${world.name}, $what: reports that alone, offers its lesson, and judges the laps after it`,
      async ({ at, click, check, offers }) => {
        const { index, wall, situation } = world;
        const [opened] = playLaps({ wall, itemStats, situation, through: 40 }).laps;
        const slip = { on: opened + at, click: click(wall) };
        const fight = playLaps({ wall, itemStats, situation, through: 400, slip });
        const { view } = await drill(index, fight.inputs);
        const judged = judgedOf(view());
        const misses = judged.filter(({ outcome }) => outcome === 'miss');
        // One for each lap given up: on one fight, lightning also holds them in the lap after.
        expect(misses).toHaveLength(fight.cues.length);
        const [miss] = misses;
        expect(miss.evidence).toBe(check);
        expect(practiceOffers(miss, TECHS).map(({ techId }) => techId)).toEqual([offers]);
        expect(judged[0].outcome).toBe('clean');
        expect(judged.filter(({ outcome }) => outcome === 'clean').length).toBeGreaterThan(3);
        expect(view().ending).toBe(repeatedLap.endsWhen.ending);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  }

  it.each(WORLDS)(
    '$name: a learner who does not get back into the lap is offered the lesson that shows how',
    async ({ index, wall, situation }) => {
      const [opened] = playLaps({ wall, itemStats, situation, through: 40 }).laps;
      const clean = playLaps({ wall, itemStats, situation, through: opened + 4 }).inputs;
      // They run out to wait, and never come back in.
      const away = [beforeTick(opened + 5, walkTo(standardTile(wall, 'Thumb')))];
      const { view } = await drill(index, [...clean, ...away]);
      const miss = judgedOf(view()).find(({ outcome }) => outcome === 'miss')!;
      expect(miss.reports.flatMap(({ missed }) => missed.map(({ name }) => name))).toContain(LAP_CHECKS.restart);
      expect(practiceOffers(miss, TECHS).map(({ techId }) => techId)).toContain('olm-mage-recover');
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
