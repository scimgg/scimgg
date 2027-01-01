import { afterEach, beforeEach, expect, it } from 'vitest';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import { VERZIK_ACTOR_ID, VERZIK_NYLO_WAVES, VERZIK_NYLOCAS } from '../../../../encounters/verzik/constants';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { itemStatsAvailable, saveArena } from '../../../__tests__/testEngine';
import type { Tech } from '../../../model';
import { variationName, variationsOf } from '../../../tech';
import { swung } from '../binding';
import east from '../p2-boak-east.tech';
import west from '../p2-boak-west.tech';
import { clicksTaken, followGuided, loadRoom, playExample, roomClicks, shownCounts } from './room';

let restore: () => void;
beforeEach(() => {
  restore = saveArena();
});
afterEach(() => restore());

/** Where the pattern has the player on each tick from the purple throw, in the two cycles after it. */
const ROUTES: readonly {
  readonly lesson: Tech;
  readonly route: readonly (readonly [number, number])[];
  /** What each click of the pattern is on, and the ticks from each to the next. */
  readonly clicks: readonly (number | 'boss')[];
  readonly waits: readonly number[];
}[] = [
  {
    lesson: west,
    clicks: [1, 'boss', 2, 3, 4, 'boss', 5, 'boss', 2, 'boss'],
    waits: [1, 2, 1, 1, 1, 2, 2, 2, 1],
    route: [
      [30, 27],
      [30, 27],
      [30, 27],
      [31, 29], // 1
      [31, 28],
      [31, 28],
      [29, 26], // 2
      [28, 27], // 3
      [30, 29], // 4
      [31, 28],
      [31, 28],
      [29, 30], // 5
      [29, 30],
      [31, 28],
      [31, 28],
      [29, 26], // 2
      [30, 26],
    ],
  },
  {
    lesson: east,
    clicks: [1, 'boss', 2, 3, 'boss', 4, 2, 'boss'],
    waits: [1, 3, 1, 1, 2, 1, 2],
    route: [
      [34, 25],
      [34, 25],
      [34, 25],
      [35, 26], // 1
      [34, 26],
      [34, 26],
      [34, 26],
      [36, 25], // 2
      [34, 23], // 3
      [33, 24],
      [33, 24],
      [32, 22], // 4
      [34, 23],
      [36, 25], // 2
      [34, 25],
    ],
  },
];

/** The lesson on every wave, layout and throw. */
function everyThrow(lesson: Tech) {
  // A lone crab has one spawn, so no layout to pin.
  const waves = [...VERZIK_NYLO_WAVES].flatMap(([count, layouts]) => layouts.map((_, layout) => ({ count, layout })));
  const { situation } = lesson;
  return [null, ...waves].flatMap((wave) =>
    [3, 4, 5].map((turn) => {
      const seeds = {
        ...(wave && { openingNylocas: wave.count, openingLayout: wave.layout }),
        openingPurpleTurn: turn,
      };
      return {
        world: { ...lesson, situation: { ...situation, baseline: { ...situation.baseline, seeds } } } as Tech,
        label: `${lesson.id}, ${wave?.count ?? 1} crabs, layout ${wave?.layout ?? 0}, turn ${turn}`,
        thrown: 3 + 4 * (turn - 1),
      };
    }),
  );
}

it(
  'runs the same tiles on every wave, layout and throw, with nothing but glancing blasts and lightning',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const { lesson, route, clicks, waits } of ROUTES) {
      const [walk, boak] = lesson.sections;
      const walkLine = walk.example.flatMap(({ say }) => say ?? [])[0];
      const start = lesson.situation.baseline.start;
      const [walkTip, burstTip] = lesson.tips!;
      for (const { world, label, thrown } of everyThrow(lesson)) {
        const { engine, frames } = playExample(world, stats);
        const tiles = frames.filter(({ tick }) => tick >= thrown).map(({ sample }) => sample.state.playerPosition);
        expect(tiles, label).toEqual(route);

        const counts = shownCounts(world, frames);
        const count = (tick: number) => counts.get(tick);
        // Nothing shows before her first attack, and then she keeps to her four ticks.
        expect(
          frames.map(({ tick }) => count(tick)),
          label,
        ).toEqual(frames.map(({ tick }) => (tick < 3 ? undefined : ((tick - 3) % 4) + 1)));
        const marked = roomClicks(frames).map(({ tick, on }) => ({
          tick,
          on:
            on === 'boss'
              ? on
              : String(on) === String(start)
                ? 'out'
                : Number(lesson.markers.pack!.markers.find(({ x, y }) => x === on[0] && y === on[1])?.label),
        }));
        const [, ...walked] = marked.filter(({ tick }) => tick < thrown);
        const [out, back] = ['out', 'boss'].map((on) => walked.filter((click) => click.on === on));
        expect(out.length + back.length, label).toBe(walked.length);
        for (const words of [walkLine, walkTip.text]) {
          for (const { tick } of out) expect(words.toLowerCase(), label).toContain(`out on tick ${count(tick)},`);
          for (const { tick } of back) expect(words, label).toContain(`Verzik on tick ${count(tick)}.`);
        }

        const pattern = marked.filter(({ tick }) => tick >= thrown);
        expect(
          pattern.map(({ on }) => on),
          label,
        ).toEqual(clicks);
        expect(
          pattern.slice(1).map(({ tick }, index) => tick - pattern[index].tick),
          label,
        ).toEqual(waits);
        // Tile 1 takes the walk's own two ticks, and the burst the ones its tip names.
        expect([count(pattern[0].tick), count(pattern[1].tick)], label).toEqual([3, 4]);
        const burst = pattern.slice(2, clicks.indexOf('boss', 2));
        expect(burst.length, label).toBeGreaterThan(1);
        expect(boak.example[2].say!.match(/\d/g)!.map(Number), label).toEqual(burst.map(({ on }) => on));
        const list = (values: readonly unknown[]) => `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
        const words = `Click tiles ${list(burst.map(({ on }) => on))} on ticks ${list(burst.map(({ tick }) => count(tick)))}`;
        expect(burstTip.text, label).toBe(`${words}.`);
        for (const hit of engine.getDamageHistory()) {
          if (hit.targetId !== PLAYER_ACTOR_ID || hit.source === 'Verzik lightning') continue;
          expect(hit, label).toMatchObject({ source: 'Verzik Nylocas', baseDamage: 7 });
        }
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'shows and practices the full wave, at the cost of a tick at most',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const { lesson } of ROUTES) {
      const worlds = variationsOf(lesson);
      expect(worlds).toHaveLength(2);
      for (const world of worlds) {
        const label = `${lesson.id}, ${variationName(world)}`;
        const { engine, frames } = playExample(world, stats);
        const crabs = ({ sample }: (typeof frames)[number]) =>
          sample.state.npcs.filter(({ npcTypeId }) => VERZIK_NYLOCAS.some((crab) => crab.npcTypeId === npcTypeId));
        const thrown = frames.find((frame) => crabs(frame).length > 0)!;
        expect(crabs(thrown), label).toHaveLength(5);

        // From the last swing before the pattern to its last click, a Scythe that is ready and not swung is a tick lost.
        const ready = 5;
        const swings = frames.flatMap(({ tick, sample }) => (swung(sample, VERZIK_ACTOR_ID) ? [tick] : []));
        const before = swings.filter((tick) => tick <= thrown.tick).at(-1)!;
        const after = swings.filter((tick) => tick > thrown.tick);
        const lost = [...after, frames.at(-1)!.tick].map((tick, index) =>
          Math.max(0, tick - (after[index - 1] ?? before) - ready),
        );
        expect(
          lost.reduce((sum, ticks) => sum + ticks, 0),
          label,
        ).toBeLessThanOrEqual(1);

        // The example says a 7 is fine a tick or so either side of the first one it takes.
        const blast = engine
          .getDamageHistory()
          .find(({ targetId, source }) => targetId === PLAYER_ACTOR_ID && source === 'Verzik Nylocas')!;
        expect(blast.baseDamage, label).toBe(7);
        expect(Math.abs(blast.tick - thrown.tick - 8), label).toBeLessThanOrEqual(1);
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'pops the same crabs for no more damage from the other tiles Guided takes, on every wave, layout and throw',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const { lesson } of ROUTES) {
      for (const { world, label } of everyThrow(lesson)) {
        const run = (turn: number) => {
          const { engine, verdict, holds } = followGuided(world, stats, (hold) => {
            const taken = clicksTaken(hold);
            return taken[(turn * (hold.tick + 1)) % taken.length];
          });
          const last = holds.at(-1)!.tick + 1;
          return {
            verdict,
            crabs: engine.getState().npcs.map(({ id }) => id),
            // The last step only has to get clear, so it may take the edge of one more blast.
            blasts: engine.getDamageHistory().filter(({ source, tick }) => source === 'Verzik Nylocas' && tick <= last)
              .length,
          };
        };
        const marked = run(0);
        expect(marked.verdict, label).toMatchObject({ passed: true });
        for (const turn of [1, 2, 3]) {
          const { blasts, ...others } = run(turn);
          expect(others, `${label}, spread ${turn}`).toEqual({ verdict: marked.verdict, crabs: marked.crabs });
          expect(blasts, `${label}, spread ${turn}`).toBeLessThanOrEqual(marked.blasts);
        }
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);
