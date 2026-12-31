import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { isWaveTile } from '../../../../encounters/yamaP3/waves';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { type AttemptTick, exampleTake, type Performer, resolveInput, runAttempt } from '../../../driver';
import { moveFactsOf, projectGroundClick, projectNoInput } from '../../../groundClick';
import { applicableBeat, beatAt, NOTHING_ANSWERS, respond } from '../../../guided';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { exampleStep, stepFrom } from '../../../stepMarks';
import { variationName, variationsOf, worldContextOf } from '../../../tech';
import mageWaves from '../mage-waves.tech';
import { WAVE_INSTRUCTION, type WavePass, waveHits, wavePassIn } from '../waveAnswers';

/**
 * The wave answers against the fight: for a spread of ground clicks on each wave step's tell, what the
 * rule says equals what the fight then resolves, with no further input.
 *
 * Each tell is reached on the engine. What a click then does is read off the fight's own wave tiles
 * along the path the framework projects ({@link play}), and one click of each kind is played on, on the
 * engine, to show that the fight resolves it so ({@link fight}). Either way it is read to the wave's
 * real end, found here by looking at every tile of the arena, and never through the rule's own idea of
 * how long to look (`waveLastCheck`): a rule that stops looking early is then seen to.
 */

type WaveConfig = WavePass['config'];
/** The fight's waves with only the one at `delta`: which wave a tile belongs to, asked of the fight itself. */
const only = (config: WaveConfig, delta: number): WaveConfig => ({ ...config, deltas: [delta] });
/** Larger than the arena: the fight confines each wave to its own band of it. */
const FIELD = 64;

interface WavesAt {
  readonly own: number;
  readonly later: readonly number[];
  readonly gone: number;
}
const KNOWN_WAVES = new Map<string, WavesAt>();

/**
 * The deltas of the wave reaching `start` on `arrives`, and of those that follow it (they reach it
 * later, within half a period). Looking at every tile is the dear part, and the clicks played from
 * one tell share their wave, so each is found once.
 */
function wavesAt(config: WaveConfig, start: Tile, arrives: number): WavesAt {
  const key = JSON.stringify([config, start, arrives]);
  const known = KNOWN_WAVES.get(key) ?? findWaves(config, start, arrives);
  KNOWN_WAVES.set(key, known);
  return known;
}

function findWaves(config: WaveConfig, start: Tile, arrives: number): WavesAt {
  expect(config.randomOffsets, 'the base phase: no jittered arms').toBe(false);
  const own = config.deltas.filter((delta) => isWaveTile(start[0], start[1], arrives, only(config, delta)));
  expect(own).toHaveLength(1);
  const one = only(config, own[0]);
  /** The last tick any tile of the arena is this wave's: its real end. */
  let gone = arrives;
  for (let tick = arrives + 1; tick <= arrives + 40; tick++) {
    let anywhere = false;
    for (let x = 0; x < FIELD && !anywhere; x++) {
      for (let y = 0; y < FIELD && !anywhere; y++) anywhere = isWaveTile(x, y, tick, one);
    }
    if (!anywhere) break;
    gone = tick;
  }
  const later = config.deltas.filter(
    (delta) =>
      delta !== own[0] &&
      Array.from({ length: Math.floor(config.periodTicks / 2) }, (_, ahead) => arrives + 1 + ahead).some((tick) =>
        isWaveTile(start[0], start[1], tick, only(config, delta)),
      ),
  );
  return { own: own[0], later, gone };
}

/**
 * The last tick a hit by a wave that follows is still this decision's: the step back is asked on the
 * sample of this wave's arrival, and its click moves the learner the tick after. A hit read before
 * that is one no later click avoids; from then on the later wave is the following decisions'.
 */
const laterIsOurs = (arrives: number) => arrives + 1;

const WORLDS = variationsOf(mageWaves);
/**
 * One engine for each world a test plays: an attempt starts by resetting it, and `contract.test.ts`
 * proves that exact from a dirty engine.
 */
const engines = new Map<Tech, SimulationEngine>();
function engineOf(world: Tech): SimulationEngine {
  const engine = engines.get(world) ?? engineFor(world);
  engines.set(world, engine);
  return engine;
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  // Building an engine also sets its arena, which each test starts without.
  engines.clear();
  tells.clear();
});
afterEach(() => restoreArena());

const WAVE_PROMPT = 'Step into the wave.';
const RETURN_PROMPT = 'Return to your tile.';

/** A wave step of the example: its section, offset and the tick of its tell. */
interface WaveStep {
  readonly sectionId: string;
  readonly offset: number;
  readonly tell: number;
  /** Where the example stands on the tell. */
  readonly from: Tile;
  readonly to: Tile;
  /** The tick before which the example's last supporting walk (back home) before this step lands. */
  readonly homeStep: number | null;
}

/** The example's wave steps in its opening and first loop, with their tells, as the example plays them. */
function waveSteps(world: Tech): WaveStep[] {
  const take = exampleTake(world);
  const found: WaveStep[] = [];
  let homeStep: number | null = null;
  const play: Performer = ({ position, spawns, nextTick, sample }) => {
    if (position === null) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        if (input.input.kind === 'walk' && (input.decision === undefined || input.decision === RETURN_PROMPT)) {
          homeStep = nextTick;
        }
        if (input.decision === WAVE_PROMPT && input.input.kind === 'walk' && position.cycle === 1) {
          const [x, y] = sample.state.playerPosition;
          found.push({
            sectionId: position.sectionId,
            offset: input.beforeOffset,
            tell: sample.tick,
            from: [x, y],
            to: [input.input.to[0], input.input.to[1]],
            homeStep,
          });
        }
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  runAttempt(engineOf(world), world, play);
  return found;
}

interface Played {
  readonly tell: Sample;
  readonly pass: WavePass;
  /** The player's tile as each tick's sample shows it. */
  readonly at: (tick: number) => Tile;
  /**
   * The player is hit, after the tell, by the wave the decision is about (or one already in the arena
   * before it) at any time until that wave has left the arena, whatever the rule looks at. A wave that reaches the start tile later is the following
   * decisions', from the tick they can act on (`laterIsOurs`).
   */
  readonly hit: boolean;
  /** The ticks of those hits, and the last tick any tile of the arena is that wave's. */
  readonly hits: readonly number[];
  readonly gone: number;
}

interface PlayOptions {
  /** The example's walk before this tick goes to this tile instead; `last`, and it does nothing more before the tell. */
  readonly detour?: { readonly at: number; readonly to: Tile; readonly last?: true };
  /** The tile whose next wave the decision is about: the learner's own by default. */
  readonly start?: Tile;
}

/** The hits of `ticks` after the tell, until the wave is gone, that are this decision's; see {@link Played.hit}. */
function ownHits(ticks: readonly number[], pass: WavePass, waves: WavesAt, at: (tick: number) => Tile): number[] {
  return (
    ticks
      .filter((tick) => tick > pass.tell && tick <= waves.gone)
      // A wave hits the tile the tick before left the player on: one that is only a later wave's is not
      // this decision's once a later click could have avoided it.
      .filter((tick) => {
        const [x, y] = at(tick - 1);
        if (tick <= laterIsOurs(pass.arrives)) return true;
        return !waves.later.some((delta) => isWaveTile(x, y, tick, only(pass.config, delta)));
      })
  );
}

/**
 * The example on the engine up to the tell on `tell`, then `click` (if any), then nothing until the
 * wave has left the arena, or with `stop` until the tell.
 */
function fight(
  world: Tech,
  tell: number,
  click: TakeInput | null,
  options: PlayOptions = {},
  stop: 'on the tell' | null = null,
): Played {
  const take = exampleTake(world);
  // Only what the checks read, copied as each tick passes: a live sample changes under later ticks.
  let shown = null as { readonly tell: Sample; readonly pass: WavePass; readonly waves: WavesAt } | null;
  let now = 0;
  const ticks = new Map<number, { readonly at: Tile; readonly waveHit: boolean }>();
  const { detour } = options;
  const performer: Performer = ({ position, spawns, nextTick }) => {
    if (position === null) return [];
    if (nextTick === tell + 1) return click === null ? [] : [click];
    if (nextTick > tell) return [];
    if (nextTick === detour?.at) return [walk(detour.to)];
    if (detour?.last && nextTick > detour.at) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  const onTick = ({ sample }: AttemptTick) => {
    now = sample.tick;
    const [x, y] = sample.state.playerPosition;
    if (now === tell) {
      const kept = retainSample(sample);
      const pass = wavePassIn(kept, options.start ?? [x, y])!;
      shown = { tell: kept, pass, waves: wavesAt(pass.config, pass.start, pass.arrives) };
    }
    ticks.set(sample.tick, {
      at: [x, y],
      // The damage history is the fight's whole log: this tick's own hits are the ones it adds.
      waveHit: sample.state.damageHistory.some(
        (entry) => entry.tick === sample.tick && entry.targetId === 'player' && entry.source === 'Waves',
      ),
    });
  };
  // Nothing after the wave's end is read, so the attempt is stopped there.
  runAttempt(engineOf(world), world, performer, onTick, {
    stopWhen: () => shown !== null && (stop !== null || now >= shown.waves.gone),
  });
  if (shown === null) throw new Error(`the attempt never reached the tell on ${tell}`);
  const { pass, waves } = shown;
  const at = (tick: number): Tile => {
    const [x, y] = ticks.get(tick)!.at;
    return [x, y];
  };
  // The fight was played on to the wave's end.
  if (stop === null) expect(Math.max(...ticks.keys())).toBeGreaterThanOrEqual(waves.gone);
  const struck = [...ticks].flatMap(([tick, { waveHit }]) => (waveHit ? [tick] : [])).sort((a, b) => a - b);
  const hits = ownHits(struck, pass, waves, at);
  return { tell: shown.tell, pass, at, hit: hits.length > 0, hits, gone: waves.gone };
}

/** Each tell a test asks about, reached on the engine once: the clicks made on it only read it. */
const tells = new Map<string, Played>();
function tellOf(world: Tech, tell: number, options: PlayOptions): Played {
  const key = JSON.stringify([WORLDS.indexOf(world), tell, options]);
  const known = tells.get(key) ?? fight(world, tell, null, options, 'on the tell');
  tells.set(key, known);
  return known;
}

/**
 * The example up to the tell on `tell`, then `click` (if any), then nothing: the path the click walks,
 * and the ticks a wave of the fight's is on the tile the tick before left the player on. Null where
 * the click takes the player cannot be known.
 */
function played(world: Tech, tell: number, click: TakeInput | null, options: PlayOptions = {}): Played | null {
  const { tell: sample, pass } = tellOf(world, tell, options);
  const waves = wavesAt(pass.config, pass.start, pass.arrives);
  const facts = moveFactsOf(sample);
  if (click !== null && click.kind !== 'walk') throw new Error('expected a ground click');
  const move = click === null ? projectNoInput(facts) : projectGroundClick(facts, click);
  if ('unknown' in move) return null;
  const { at } = move;
  const struck: number[] = [];
  for (let tick = tell + 1; tick <= waves.gone; tick++) {
    const [x, y] = at(tick - 1);
    if (isWaveTile(x, y, tick, pass.config)) struck.push(tick);
  }
  const hits = ownHits(struck, pass, waves, at);
  return { tell: sample, pass, at, hit: hits.length > 0, hits, gone: waves.gone };
}

function play(world: Tech, tell: number, click: TakeInput | null, options: PlayOptions = {}): Played {
  const known = played(world, tell, click, options);
  if (known === null) throw new Error(`cannot tell where ${JSON.stringify(click)} goes`);
  return known;
}

const walk = (to: Tile, ctrl = false): TakeInput => ({ kind: 'walk', to, ...(ctrl ? { ctrl: true as const } : {}) });

/** Every tile within `reach` of `from`, staying put, and farther runs in each straight direction. */
function candidates(from: Tile, reach = 2): { readonly name: string; readonly click: TakeInput | null }[] {
  const near: { name: string; click: TakeInput | null }[] = [{ name: 'no click', click: null }];
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dy = -reach; dy <= reach; dy++) {
      if (dx !== 0 || dy !== 0) near.push({ name: `${dx},${dy}`, click: walk([from[0] + dx, from[1] + dy]) });
    }
  }
  for (const [dx, dy] of [
    [0, 4],
    [0, -4],
    [4, 0],
    [-4, 0],
  ] as const) {
    near.push({ name: `${dx},${dy} with Ctrl`, click: walk([from[0] + dx, from[1] + dy], true) });
  }
  return near;
}

describe('the wave rule agrees with what the fight resolves', () => {
  // One of each kind of click the tests below ask about: hit and missed, on the first wave and on the
  // loop's, from the example's tile and off it, short, long and hit by the wave's other arm.
  it('and a click is read here as the fight plays it: the same tiles walked, the same ticks hit', () => {
    const world = WORLDS[0];
    const steps = waveSteps(world);
    const [first] = steps;
    const [, , , last] = steps;
    const from = first.from;
    const off = (to: Tile): PlayOptions => ({ detour: { at: first.tell - 4, to }, start: from });
    const cases: [WaveStep, TakeInput | null, PlayOptions, boolean][] = [
      [first, null, {}, true],
      [first, walk([from[0], from[1] - 1]), {}, false],
      [first, walk([from[0], from[1] - 2], true), {}, false],
      [first, walk([from[0], from[1] + 1]), {}, true],
      [first, walk([19, 37]), {}, true],
      [first, walk([35, 35]), off([28, 35]), false],
      [first, walk([27, 30]), off([32, 37]), true],
      [last, walk([last.from[0], last.from[1] - 1]), {}, false],
      [
        last,
        null,
        { detour: { at: last.homeStep!, to: [last.from[0] + 1, last.from[1] + 1] }, start: last.from },
        true,
      ],
    ];
    for (const [step, click, options, hit] of cases) {
      const at = `tell ${step.tell}, ${JSON.stringify([click, options])}`;
      const [fought, read] = [fight(world, step.tell, click, options), play(world, step.tell, click, options)];
      expect(fought.hits, at).toEqual(read.hits);
      for (let tick = step.tell; tick <= read.gone; tick++)
        expect(fought.at(tick), `${at}, ${tick}`).toEqual(read.at(tick));
      expect(fought.hit, at).toBe(hit);
    }
  });

  /**
   * The loop's second wave has another seven ticks behind it. Far enough down their path that one hits
   * first: before the step back can be asked it is this step's to avoid, a tick later it is not.
   */
  it('counts a hit by the wave behind only until the next click could avoid it', () => {
    const world = WORLDS[0];
    const step = waveSteps(world)[2];
    const standing = (y: number): PlayOptions => ({
      detour: { at: step.tell - 7, to: [step.from[0], y], last: true },
      start: step.from,
    });
    const ruleOn = (y: number) => {
      const here = play(world, step.tell, null, standing(y));
      expect(here.tell.state.playerPosition).toEqual([step.from[0], y]);
      return { hits: here.hits, rule: waveHits(here.pass, { from: [step.from[0], y], at: here.at }), pass: here.pass };
    };
    const near = ruleOn(step.from[1] - 11);
    expect(near.pass.later).toHaveLength(1);
    expect(near).toMatchObject({ hits: [near.pass.arrives + 1], rule: true });
    expect(fight(world, step.tell, null, standing(step.from[1] - 11)).hits).toEqual(near.hits);
    // Two tiles nearer it hits a tick later.
    expect(ruleOn(step.from[1] - 9)).toMatchObject({ hits: [], rule: false });
  });

  for (const [index, world] of WORLDS.entries()) {
    it(`${variationName(world)}`, () => {
      // The worlds differ in the crashes they open with, not in their waves: the second checks that
      // its own steps meet the same rule, on the tiles beside them.
      const reach = index === 0 ? 2 : 1;
      const steps = waveSteps(world);
      // The opening's one wave, and the loop's three.
      expect(steps.map((step) => step.sectionId)).toEqual(['opening', 'loop', 'loop', 'loop']);
      const mismatches: string[] = [];
      const seen = new Set<boolean>();
      for (const step of steps) {
        const from = play(world, step.tell, null).tell.state.playerPosition;
        for (const { name, click } of candidates([from[0], from[1]], reach)) {
          const played = play(world, step.tell, click);
          const rule = waveHits(played.pass, { from: [from[0], from[1]], at: played.at });
          seen.add(played.hit);
          if (rule !== played.hit)
            mismatches.push(`${step.sectionId}+${step.offset} ${name}: fight ${played.hit}, rule ${rule}`);
        }
      }
      expect(mismatches).toEqual([]);
      expect([...seen].sort()).toEqual([false, true]);
    }, 120_000);
  }
});

describe('a wave step met from another tile than the example’s', () => {
  const world = WORLDS[0];
  /**
   * The loop's last wave: the example walks home from the one before just ahead of it, and the
   * detour sends the learner to another tile instead.
   */
  const step = waveSteps(world).at(-1)!;
  const STARTS: readonly Tile[] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
    [0, -1],
  ];

  it('is held, clear or unanswerable exactly as the fight then resolves, and its marker answers', () => {
    expect(step).toMatchObject({ sectionId: 'loop', offset: 31, homeStep: expect.any(Number) });
    const kinds: string[] = [];
    const mismatches: string[] = [];
    for (const [dx, dy] of STARTS) {
      const start: Tile = [step.from[0] + dx, step.from[1] + dy];
      const options = { detour: { at: step.homeStep!, to: start }, start: step.from };
      const still = play(world, step.tell, null, options);
      const label = `${dx},${dy}`;
      expect(still.tell.state.playerPosition, label).toEqual(start);
      const section = world.sections.find((candidate) => candidate.id === 'loop')!;
      const beat = beatAt(section.example, { sectionId: 'loop', cycle: 1, offset: step.offset, tick: step.tell });
      if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
      const { held, skipped, clear } = applicableBeat(beat, still.tell, world.guidance, worldContextOf(world));
      const kind = held !== null ? 'held' : clear.length > 0 ? 'clear' : 'nothing answers';
      kinds.push(`${label}: ${kind}`);
      const outcomes = candidates(start).map(({ name, click }) => {
        const played = play(world, step.tell, click, options);
        const rule = waveHits(played.pass, { from: start, at: played.at });
        if (rule !== played.hit) mismatches.push(`${label} ${name}: fight ${played.hit}, rule ${rule}`);
        return { click, hit: played.hit };
      });
      if (kind === 'clear') expect(still.hit, label).toBe(false);
      if (kind === 'nothing answers') {
        expect(skipped[0]?.applicability, label).toEqual({ kind: 'not-applicable', reason: NOTHING_ANSWERS });
        expect(
          outcomes.every(({ hit }) => hit),
          label,
        ).toBe(true);
      }
      if (kind === 'held') {
        expect(still.hit, label).toBe(true);
        const aim = held!.required[0].aim!;
        const mark = stepFrom(aim.facts, aim.aimed, step.to);
        expect(mark, label).not.toBeNull();
        expect(play(world, step.tell, walk(mark!.step), options).hit, `${label}, marked [${mark!.step}]`).toBe(false);
      }
    }
    expect(mismatches).toEqual([]);
    // The tell is the tick before the wave reaches the example's tile: by then it is already on its
    // way across the tiles level with it and behind it, and only the tiles it has still to reach hold.
    expect(kinds).toEqual(['1,0: nothing answers', '0,1: held', '1,1: held', '-1,1: held', '0,-1: nothing answers']);
  }, 300_000);
});

describe('the wave step a learner meets in Guided', () => {
  const world = WORLDS[0];
  const [step] = waveSteps(world);

  /** Guided's answer to `click` on the opening wave step's tell, by the code Guided runs. */
  function guided(tell: Sample, click: TakeInput) {
    const section = world.sections.find((candidate) => candidate.id === step.sectionId)!;
    const beat = beatAt(section.example, {
      sectionId: step.sectionId,
      cycle: 1,
      offset: step.offset,
      tick: tell.tick,
    });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
    const { held, skipped } = applicableBeat(beat, tell, world.guidance, worldContextOf(world));
    return { held, skipped, response: held === null ? null : respond({ beat: held, staged: [], next: 0 }, click) };
  }

  it('holds with its own instruction and takes the example’s step, a run two tiles through, and refuses standing in it', () => {
    const { tell } = play(world, step.tell, null);
    const from = tell.state.playerPosition;
    expect(step.to).toEqual([from[0], from[1] - 1]);
    const example = guided(tell, walk(step.to));
    expect(example.held?.required[0].aim?.instruction).toBe(WAVE_INSTRUCTION);
    expect(example.response).toEqual({ kind: 'stage', complete: true });
    // Two tiles through the wave, walked or run: the fight leaves the player unhit either way.
    const through: Tile = [from[0], from[1] - 2];
    expect(play(world, step.tell, walk(through)).hit).toBe(false);
    expect(play(world, step.tell, walk(through, true)).hit).toBe(false);
    expect(guided(tell, walk(through)).response).toEqual({ kind: 'stage', complete: true });
    // Judged by where it goes, however clicked: the example's click had no Ctrl.
    expect(guided(tell, walk(through, true)).response).toEqual({ kind: 'stage', complete: true });
    // Away from the wave: it catches the player, and Guided says why without calling the example's tile the answer.
    const away: Tile = [from[0], from[1] + 1];
    expect(play(world, step.tell, walk(away)).hit).toBe(true);
    const refused = guided(tell, walk(away)).response;
    expect(refused).toMatchObject({ kind: 'wrong' });
    expect(refused?.kind === 'wrong' ? refused.explanation : '').toContain('The wave would hit you there.');
    expect(refused?.kind === 'wrong' ? refused.explanation : '').not.toMatch(/\[|tile \d/);
  });

  it("marks the example's own landing tile, whatever tile the learner then takes", () => {
    const { tell } = play(world, step.tell, null);
    const { held } = guided(tell, walk(step.to));
    const aim = held!.required[0].aim!;
    expect(exampleStep(aim.facts, aim.aimed, { kind: 'walk', to: step.to })).toMatchObject({
      tellTick: tell.tick,
      step: step.to,
    });
  });

  it('where a click cannot be projected, takes it for the fight to decide; on a held walk, does not hold', () => {
    const { tell } = play(world, step.tell, null);
    const low = { ...tell, state: { ...tell.state, runEnergy: { energy: 0 } } } as Sample;
    const far = walk([tell.state.playerPosition[0], tell.state.playerPosition[1] - 8]);
    // Still held: a step within reach clears the wave without running.
    const { held, response } = guided(low, far);
    expect(held).not.toBeNull();
    // Energy could run out on the way, so nothing says it fails. It is never the tile marked.
    expect(response).toEqual({ kind: 'stage', complete: true });
    expect(held!.required[0].aim!.mark!.step).not.toEqual(far.kind === 'walk' ? far.to : null);
    expect(guided(low, walk(step.to)).response).toEqual({ kind: 'stage', complete: true });
    const stuck = guided({ ...tell, walkHeld: true }, walk(step.to));
    expect(stuck.held).toBeNull();
    expect(stuck.skipped[0]?.applicability).toEqual({
      kind: 'not-applicable',
      reason: 'You cannot move on this tick.',
    });
    // Read from the tell: the facts a projection needs.
    expect(moveFactsOf(tell).from).toEqual(tell.state.playerPosition);
  });
});

/**
 * A click further than the player gets before the wave has gone by: they are still on their way for
 * some of the ticks the decision is judged on. The rule reads each of those ticks' tile on the path
 * the click walks, never the tile clicked, so it says what the fight then does.
 */
describe('a long click, judged on the path actually walked', () => {
  const world = WORLDS[0];
  const [step] = waveSteps(world);
  const section = world.sections.find((candidate) => candidate.id === step.sectionId)!;

  /** Guided's answer to `click` on the opening wave step's tell, with the learner on `from`. */
  function answer(from: Tile, click: TakeInput) {
    const options = { detour: { at: step.tell - 4, to: from }, start: step.from };
    const { tell } = tellOf(world, step.tell, options);
    expect(tell.state.playerPosition, `[${from}]`).toEqual(from);
    const beat = beatAt(section.example, {
      sectionId: step.sectionId,
      cycle: 1,
      offset: step.offset,
      tick: step.tell,
    });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
    const { held } = applicableBeat(beat, tell, world.guidance, worldContextOf(world));
    const response = held === null ? null : respond({ beat: held, staged: [], next: 0 }, click);
    return { played: played(world, step.tell, click, options), held, response };
  }

  it('running from [28,35] to [35,35] on the opening wave: still on the way while the wave’s later checks run', () => {
    expect(step.tell).toBe(41);
    const from: Tile = [28, 35];
    const to: Tile = [35, 35];
    const { played: read, response } = answer(from, walk(to));
    const played = read!;
    // Running two tiles a tick from the tick after the tell: the wave reaches the example's tile on 43,
    // and the learner is on [32,35] then, [34,35] on 44, and on the clicked tile only on 45.
    expect(played.pass.arrives).toBe(43);
    expect(played.at(43)).toEqual([32, 35]);
    expect(played.at(44)).toEqual([34, 35]);
    expect(played.at(45)).toEqual([35, 35]);
    // The tile walked and the tile clicked are not hit alike on the ticks the decision is judged on.
    const differ: number[] = [];
    for (let tick = step.tell + 1; tick <= played.gone; tick++) {
      const [x, y] = played.at(tick - 1);
      if (isWaveTile(x, y, tick, played.pass.config) !== isWaveTile(to[0], to[1], tick, played.pass.config)) {
        differ.push(tick);
      }
    }
    expect(differ.length).toBeGreaterThan(0);
    expect(waveHits(played.pass, { from, at: played.at })).toBe(played.hit);
    expect(response?.kind === 'stage').toBe(!played.hit);
  });

  it('takes and refuses long clicks exactly as the fight resolves them, from other tiles, walking and running', () => {
    const STARTS: readonly Tile[] = [step.from, [28, 35], [32, 37], [29, 37]];
    const FAR: readonly (readonly [number, number])[] = [
      [7, 0],
      [-7, 0],
      [0, -6],
      [0, 5],
      [5, -5],
      [-5, -5],
      [6, 2],
      [-6, -2],
    ];
    const mismatches: string[] = [];
    const seen = new Set<string>();
    let stillWalking = 0;
    for (const from of STARTS) {
      for (const [dx, dy] of FAR) {
        for (const ctrl of [false, true]) {
          const to: Tile = [from[0] + dx, from[1] + dy];
          const label = `[${from}] to [${to}]${ctrl ? ' with Ctrl' : ''}`;
          const { played, held, response } = answer(from, walk(to, ctrl));
          if (held === null || response === null) continue;
          expect(response.kind === 'wrong' && response.explanation.includes('cannot tell'), label).toBe(
            played === null,
          );
          if (played === null) continue;
          const arrivedAt = played.at(played.pass.arrives);
          if (arrivedAt[0] !== to[0] || arrivedAt[1] !== to[1]) stillWalking++;
          const accepted = response.kind === 'stage';
          seen.add(`${accepted ? 'taken' : 'refused'}, ${ctrl ? 'walking' : 'running'}`);
          if (accepted === played.hit) mismatches.push(`${label}: fight hit ${played.hit}, Guided took it ${accepted}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
    // Most of these clicks are still being walked as the wave arrives; both answers were met, at a walk and at a run.
    expect(stillWalking).toBeGreaterThan(20);
    expect([...seen].sort()).toEqual(['refused, running', 'refused, walking', 'taken, running', 'taken, walking']);
  }, 300_000);

  /**
   * A wave is two arms that cross on one column, and off that column they pass a tile ticks apart:
   * a click far to the side is past the first arm and then stands where the second arrives. The
   * decision is judged for as long as that wave is in the arena, wherever the click goes.
   */
  it('refuses a click far to the side that the wave’s other arm then hits, long after it passed the middle', () => {
    expect(step.from).toEqual([30, 36]);
    const { played: read, held, response } = answer(step.from, walk([19, 37]));
    const played = read!;
    expect(held).not.toBeNull();
    // With no further input the learner is on the clicked tile on 47, and the wave hits them there on 49.
    expect(played.at(47)).toEqual([19, 37]);
    expect(played.hits).toEqual([49]);
    expect(played.gone).toBeGreaterThanOrEqual(49);
    expect(waveHits(played.pass, { from: step.from, at: played.at })).toBe(true);
    expect(response).toMatchObject({ kind: 'wrong' });
  });

  it('takes and refuses clicks across the arena exactly as the fight resolves them to the wave’s end, from the middle and from off it', () => {
    const STARTS: readonly Tile[] = [step.from, [27, 36], [33, 34]];
    const ACROSS: readonly (readonly [number, number])[] = [
      [-11, 1],
      [11, 1],
      [-9, -4],
      [9, -4],
      [-12, 6],
      [12, 6],
      [-6, 9],
      [6, 9],
      [0, 10],
      [-10, 10],
      [10, 10],
      [0, -9],
    ];
    const mismatches: string[] = [];
    const seen = new Set<string>();
    let late = 0;
    for (const from of STARTS) {
      for (const [dx, dy] of ACROSS) {
        const to: Tile = [from[0] + dx, from[1] + dy];
        const { played, held, response } = answer(from, walk(to));
        if (held === null || response === null || played === null) continue;
        const accepted = response.kind === 'stage';
        seen.add(accepted ? 'taken' : 'refused');
        // Hit after the wave had passed the middle tile by more than a click's reach: what a short look misses.
        if (played.hits.some((tick) => tick > played.pass.arrives + 5)) late++;
        if (accepted === played.hit) {
          mismatches.push(`[${from}] to [${to}]: the fight hit on ${played.hits}, Guided took it ${accepted}`);
        }
        const rule = waveHits(played.pass, { from, at: played.at });
        if (rule !== played.hit)
          mismatches.push(`[${from}] to [${to}]: the fight hit on ${played.hits}, the rule ${rule}`);
      }
    }
    expect(mismatches).toEqual([]);
    expect(late).toBeGreaterThan(0);
    expect([...seen].sort()).toEqual(['refused', 'taken']);
  }, 300_000);
});
