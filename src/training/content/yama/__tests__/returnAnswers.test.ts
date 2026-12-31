// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import { isWaveTile } from '../../../../encounters/yamaP3/waves';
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
  sampleOn,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { beforeTick, variationsOf, walkTo } from '../../../tech';
import mageFlares from '../mage-flares.tech';
import magePhase from '../mage-phase.tech';
import mageWaves from '../mage-waves.tech';
import shadowWaves from '../shadow-waves.tech';
import {
  RETURN_BEFORE_WAVE_INSTRUCTION,
  RETURN_INSTRUCTION,
  WAVE_INSTRUCTION,
  type WavePass,
  waveConfigIn,
} from '../waveAnswers';

/**
 * Every click a learner could make where Guided asks them back before the next shadow wave, against the
 * real fight (`answersProof.ts`), from the tiles they may stand on then. A click works if no wave hits
 * them before that wave's own step is asked, and some click there (or none) then clears it: read off the
 * engine's damage, and in the waves lesson off its Drill, which asks for each wave to go by them. Guided takes a click if and only if it works, walks still under way included;
 * asks for none where making none works; and where it takes one, following it clears the wave.
 *
 * `TRAINING_ANSWERS=full` tries every tile within seven, walked and run to, and long clicks past them.
 */
setUpProofEngine();
const HOME: Tile = [30, 36];
const counts = { asked: 0, quiet: 0, step: 0, clicks: 0, taken: 0, costs: 0, refused: 0, walking: 0, followed: 0 };
afterAll(() => {
  if (FULL) process.stdout.write(`yama ${JSON.stringify(counts)}\n`);
});

const around = (from: Tile, reach: number, ctrl: boolean): TakeInput[] => {
  const clicks: TakeInput[] = [];
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dy = -reach; dy <= reach; dy++) {
      const to = walkTo([from[0] + dx, from[1] + dy]);
      clicks.push(to, ...(ctrl ? [withCtrl(to)] : []));
    }
  }
  return clicks;
};
const nearestFirst = (from: Tile, clicks: readonly TakeInput[]) => {
  const away = (click: TakeInput) =>
    click.kind === 'walk' ? Math.max(Math.abs(click.to[0] - from[0]), Math.abs(click.to[1] - from[1])) : 0;
  return [...clicks].sort((a, b) => away(a) - away(b));
};
const LONG = (
  [
    [12, 0],
    [-12, 0],
    [0, -10],
    [0, 10],
    [10, 8],
    [-10, 8],
    [9, -7],
    [-9, -7],
  ] as const
).flatMap(([dx, dy]) => [walkTo([HOME[0] + dx, HOME[1] + dy]), withCtrl(walkTo([HOME[0] + dx, HOME[1] + dy]))]);

type WaveConfig = WavePass['config'];
const only = (config: WaveConfig, delta: number): WaveConfig => ({ ...config, deltas: [delta] });
const tileOn = (samples: readonly Sample[], tick: number): Tile => {
  const [x, y] = sampleOn(samples, tick).state.playerPosition;
  return [x, y];
};
/** The ticks a wave hit the player on, by the engine's damage. */
const waveHits = (samples: readonly Sample[]) =>
  samples.flatMap((sample) =>
    sample.state.damageHistory.some(
      (hit) => hit.tick === sample.tick && hit.targetId === 'player' && hit.source === 'Waves',
    )
      ? [sample.tick]
      : [],
  );
/** Ticks after the wave reaches home by which it has left the arena (`waveAnswers.test.ts` finds the end itself). */
const GONE = 24;

interface Case {
  readonly name: string;
  readonly world: ProofWorld;
  readonly before: readonly TickInput[];
  /** The tick a click made on the ask lands before. */
  readonly click: number;
  /** The tick the next wave reaches home on. */
  readonly arrives: number;
}

/** Whether some answer on the next wave's own tell clears it, for a learner the fight has as `inputs` leave them. */
const cleared = new Map<string, Answer>();
function canClear({ name, world, arrives }: Case, inputs: readonly TickInput[]): Answer {
  const tell = arrives - 2;
  const { samples } = play(world, tell, scripted(inputs));
  const key = `${world.name} ${arrives} ${placeAfter(samples)}`;
  let known = cleared.get(key);
  if (known === undefined) {
    const from = tileOn(samples, tell);
    const config = waveConfigIn(sampleOn(samples, tell));
    if (config === null) throw new Error(`${name}: no waves`);
    const own = config.deltas.find((delta) => isWaveTile(HOME[0], HOME[1], arrives, only(config, delta)));
    if (own === undefined) throw new Error(`${name}: no wave on ${arrives}`);
    const clears = (click: TakeInput | null) => {
      const { samples: then, passed } = play(
        world,
        arrives + GONE,
        scripted(click === null ? inputs : [...inputs, beforeTick(tell + 1, click)]),
      );
      // The waves lesson asks for its waves to be stepped through, not fled: its Drill says whether they were.
      if (world.name === CLOSE_PAIR && passed !== true) return false;
      // A later wave's hit is this step's only until the click after it could have moved the learner.
      return !waveHits(then).some((tick) => {
        if (tick <= tell) return false;
        const [x, y] = tileOn(then, tick - 1);
        return tick <= arrives + 1 || isWaveTile(x, y, tick, only(config, own));
      });
    };
    const near = nearestFirst(from, around(from, 4, true));
    const plain = clears(null) || near.filter((click) => click.ctrl !== true).some(clears);
    // Guided marks a plain click alone: one that needs Ctrl held it can only say.
    known = plain ? 'taken' : near.some(clears) ? 'costs' : 'refused';
    cleared.set(key, known);
  }
  return known;
}

function outcomeOf(each: Case, inputs: readonly TickInput[]): Answer {
  const { samples } = play(each.world, each.arrives - 1, scripted(inputs));
  return waveHits(samples).some((tick) => tick >= each.click) ? 'refused' : canClear(each, inputs);
}

const LEARNER_PATH = [mageWaves, mageFlares, magePhase];
const CLOSE_PAIR = 'yama-shadow-waves';
const played = new Map<string, ProofWorld>();
/** The world of `lesson` whose loop these waves come in, with its example as its fight plays it. */
function worldOf(lesson: Tech): ProofWorld {
  let world = played.get(lesson.id);
  if (world === undefined) {
    const own = lesson.id === CLOSE_PAIR ? variationsOf(lesson)[1] : variationsOf(lesson)[0];
    world = { name: lesson.id, world: own, example: examplePlayed(own) };
    played.set(lesson.id, world);
  }
  return world;
}

/** Where a learner stands before a return is asked: walked there on `on`, instead of what the example does from then. */
interface Start {
  readonly name: string;
  readonly lesson: Tech;
  readonly from: Tile;
  readonly on: number;
  readonly click: number;
  readonly arrives: number;
}
const STARTS: readonly Start[] = [
  // Between the close pair, reaching home on 113 and 120: from the example's tile, and from others that clear the first.
  ...[...LEARNER_PATH, shadowWaves].flatMap((lesson) =>
    (
      [
        [30, 35],
        [30, 34],
        [29, 34],
        [31, 33],
      ] as const
    ).map(
      (from): Start => ({
        name: `${lesson.id}, between two waves from [${from}]`,
        lesson,
        from,
        on: 112,
        click: 114,
        arrives: 120,
      }),
    ),
  ),
  // Off home with a lone wave coming on 99 and a Shadow Crash burst aimed from 98, asked on each tell from
  // which one more tick can matter.
  ...LEARNER_PATH.flatMap((lesson) =>
    (
      [
        [32, 37],
        [29, 33],
        [33, 35],
        [28, 38],
      ] as const
    ).flatMap((from) =>
      (FULL ? [92, 93, 94, 95, 96, 97] : [94, 96]).map(
        (click): Start => ({
          name: `${lesson.id}, off the tile on [${from}], ${99 - click} ticks before a wave`,
          lesson,
          from,
          on: 87,
          click,
          arrives: 99,
        }),
      ),
    ),
  ),
];

describe.skipIf(!WITH_ITEM_STATS)('every click back before the next shadow wave, against the fight', () => {
  // The flares and full-phase lessons play the same waves: without the full run, their first start stands for the rest.
  const quick = (start: Start) =>
    (start.lesson !== mageFlares && start.lesson !== magePhase) ||
    `${start.from}` === '30,35' ||
    (`${start.from}` === '32,37' && start.click === 94);
  for (const start of FULL ? STARTS : STARTS.filter(quick)) {
    it(
      start.name,
      () => {
        const world = worldOf(start.lesson);
        const before = [
          ...world.example.filter((made) => made.beforeTick < start.on),
          beforeTick(start.on, walkTo(start.from)),
        ];
        const on = start.click;
        const each: Case = { name: start.name, world, before, click: on, arrives: start.arrives };
        const mismatches: string[] = [];
        const from = tileOn(play(world, on - 1, scripted(before)).samples, on - 1);
        const clicks = [...around(from, FULL ? 7 : 2, FULL), ...LONG];
        const { answers, held, prompt } = guidedAnswers(world, before, on, clicks);
        const alone = outcomeOf(each, before);
        counts[held ? 'asked' : 'quiet'] += 1;
        // Not held, and yet not clear: only where no click made now could help.
        const helps = () => clicks.some((click) => outcomeOf(each, [...before, beforeTick(on, click)]) === 'taken');
        if (held ? alone === 'taken' : alone !== 'taken' && helps()) {
          mismatches.push(`no click ${alone}: Guided holds ${held}`);
        }
        // Too late to go back, Guided asks for the step into the wave itself (`waveAnswers.test.ts`).
        if (held && prompt !== RETURN_INSTRUCTION && prompt !== RETURN_BEFORE_WAVE_INSTRUCTION) {
          expect(prompt).toBe(WAVE_INSTRUCTION);
          expect(mismatches).toEqual([]);
          counts.step += 1;
          return;
        }
        const taken: { click: TakeInput; place: string }[] = [];
        for (const [click, answer] of answers) {
          const inputs = [...before, beforeTick(on, click)];
          const right = outcomeOf(each, inputs);
          counts.clicks += 1;
          counts[right] += 1;
          if (answer !== right) mismatches.push(`${textOf(click)}: Guided ${answer}, the fight ${right}`);
          if (right === 'refused') continue;
          const { samples } = play(world, each.arrives - 2, scripted(inputs));
          if (sampleOn(samples, each.arrives - 2).state.playerIsMoving) counts.walking += 1;
          if (right === 'taken') taken.push({ click, place: placeAfter(samples) });
        }
        for (const { click } of placesOf(taken)) {
          counts.followed += 1;
          const { samples } = follow(world, [...before, beforeTick(on, click)], on, each.arrives + 4);
          const hits = waveHits(samples).filter((tick) => tick >= on);
          if (hits.length > 0) mismatches.push(`after ${textOf(click)}: hit on ${hits}`);
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }
});
