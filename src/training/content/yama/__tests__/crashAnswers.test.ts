import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { type AttemptTick, exampleTake, type Performer, resolveInput, runAttempt } from '../../../driver';
import { moveFactsOf, projectGroundClick } from '../../../groundClick';
import { applicableBeat, beatAt, respond } from '../../../guided';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { variationsOf, worldContextOf } from '../../../tech';
import crashRead from '../crash-read.tech';
import {
  type CrashHold,
  type CrashSet,
  type CrashTell,
  crashAim,
  crashAnswer,
  crashFacts,
  crashInstruction,
  crashSetAimedIn,
  crashTicks,
  markUpAtExplosion,
  perfectAnswer,
  perfectInstruction,
} from '../crashAnswers';
import perfectDodge from '../perfect-dodge.tech';

/**
 * The crash answers against the real engine: for a spread of ground clicks at each set's tell, what
 * the classification says equals what the fight then resolves, with no further input until the set
 * has exploded. The classification is given the tiles the engine actually moved the player through,
 * so this pins the danger rules and when they are read; projecting a click onto those tiles is the
 * framework's helper, checked there.
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  // Building an engine also sets its arena, which each test starts without.
  engines.clear();
});
afterEach(() => restoreArena());

/** The burst's first line is aimed on 56, the next two on 59 and 62 (`burstDrill.ts`). */
const AIMS = [56, 59, 62];

interface Played {
  readonly tell: Sample;
  readonly set: CrashSet;
  readonly at: (tick: number) => Tile;
  readonly impactHit: boolean;
  readonly explosionHit: boolean;
  readonly perfect: boolean;
}

/**
 * One engine for each world a test plays: an attempt starts by resetting it, and `contract.test.ts`
 * proves that exact from a dirty engine.
 */
const engines = new Map<Tech, SimulationEngine>();
async function engineOf(world: Tech): Promise<SimulationEngine> {
  const declared = world.situation.baseline.reliesOnItemStats === true;
  const engine = engines.get(world) ?? engineFor(world, declared ? await loadItemStats() : null);
  engines.set(world, engine);
  return engine;
}

/** The example up to the tell of the set aimed on `aim`, then `click` (if any), then nothing until it has exploded. */
async function play(world: Tech, aim: number, click: TakeInput | null): Promise<Played> {
  const take = exampleTake(world);
  // Only what the checks read, copied as each tick passes: a live sample changes under later ticks.
  let tell = null as Sample | null;
  const ticks = new Map<
    number,
    { readonly at: Tile; readonly fireballHit: boolean; readonly perfectDodged: readonly unknown[] }
  >();
  const performer: Performer = ({ position, spawns, nextTick }) => {
    if (position === null) return [];
    if (nextTick === aim + 1) return click === null ? [] : [click];
    if (nextTick > aim) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  let exploded = Number.POSITIVE_INFINITY;
  let now = 0;
  const onTick = ({ sample }: AttemptTick) => {
    now = sample.tick;
    if (now === aim) {
      tell = retainSample(sample);
      exploded = crashTicks(crashSetAimedIn(tell)!).explosion;
    }
    const [x, y] = sample.state.playerPosition;
    ticks.set(sample.tick, {
      at: [x, y],
      // The damage history is the fight's whole log: this tick's own hits are the ones it adds.
      fireballHit: sample.state.damageHistory.some(
        (entry) => entry.tick === sample.tick && entry.targetId === 'player' && entry.source === 'Fireball',
      ),
      perfectDodged: sample.events.flatMap((event) =>
        event.type === 'yama_perfect_dodge' ? [event.fireballIndex] : [],
      ),
    });
  };
  runAttempt(await engineOf(world), world, performer, onTick, { stopWhen: () => now >= exploded });
  if (tell === null) throw new Error(`the attempt never reached the aim on ${aim}`);
  const set = crashSetAimedIn(tell)!;
  const { impact, explosion } = crashTicks(set);
  return {
    tell,
    set,
    at: (tick) => {
      const [x, y] = ticks.get(tick)!.at;
      return [x, y];
    },
    impactHit: ticks.get(impact)!.fireballHit,
    explosionHit: ticks.get(explosion)!.fireballHit,
    perfect: ticks.get(explosion)!.perfectDodged.some((index) => index === set.id),
  };
}

const walk = (to: Tile, ctrl = false): TakeInput => ({ kind: 'walk', to, ...(ctrl ? { ctrl: true as const } : {}) });

/**
 * The tiles around the middle, and the ones two along and two straight across the line: between them on
 * the fireballs, in the explosion, clear and perfect. Plus farther clicks, still being walked as the set
 * lands: along a straight line, Ctrl-walked, and a long run.
 */
function candidates({ center, angle }: CrashSet): { readonly name: string; readonly click: TakeInput | null }[] {
  const across: Record<CrashSet['angle'], [number, number]> = {
    vertical: [1, 0],
    horizontal: [0, 1],
    diagonal: [1, 1],
    'diagonal-alt': [-1, 1],
  };
  const [ax, ay] = across[angle];
  const near: [number, number][] = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
    [2 * ax, 2 * ay],
    [-2 * ax, -2 * ay],
    [2 * ay, -2 * ax],
    [-2 * ay, 2 * ax],
  ];
  const far: [number, number][] = [
    [0, 5],
    [4, 4],
    [-6, 3],
  ];
  const to = (dx: number, dy: number): Tile => [center[0] + dx, center[1] + dy];
  return [
    { name: 'no click', click: null },
    ...near.map(([dx, dy]) => ({ name: `${dx},${dy}`, click: walk(to(dx, dy)) })),
    ...far.flatMap(([dx, dy]) => [
      { name: `${dx},${dy}`, click: walk(to(dx, dy)) },
      { name: `${dx},${dy} with Ctrl`, click: walk(to(dx, dy), true) },
    ]),
  ];
}

describe('ordinary avoidance and the perfect dodge agree with what the fight resolves', () => {
  // The clicks below are played in one lesson's worlds, and stand for the other's while this holds.
  // What the example's figure says may differ between them.
  it('is one fight in both lessons: the same worlds, played by the same example', () => {
    const clicks = (world: Tech) =>
      Object.entries(exampleTake(world)).map(([id, inputs]) => [id, inputs.map(({ say: _, ...click }) => click)]);
    const fights = [crashRead, perfectDodge].map((tech) =>
      variationsOf(tech).map((world) => ({ situation: world.situation, clicks: clicks(world) })),
    );
    expect(fights[1]).toEqual(fights[0]);
  });

  for (const world of variationsOf(crashRead)) {
    for (const [index, aim] of AIMS.entries()) {
      const declared = world.situation.baseline.reliesOnItemStats === true;
      it.skipIf(declared && !itemStatsAvailable())(
        `world ${world.variation ?? 0}, line ${index + 1}`,
        async () => {
          const { set: own } = await play(world, aim, null);
          const mismatches: string[] = [];
          const seen = new Set<string>();
          const ctrlChanged: string[] = [];
          const reads = new Map<string, string>();
          for (const { name, click } of candidates(own)) {
            const played = await play(world, aim, click);
            const { impact, explosion } = crashTicks(played.set);
            const read = JSON.stringify([played.at(impact - 1), played.at(explosion - 1)]);
            const plain = reads.get(name.replace(' with Ctrl', ''));
            if (name.endsWith('with Ctrl') && plain !== read) ctrlChanged.push(name);
            reads.set(name, read);
            seen.add(
              played.impactHit ? 'impact' : played.explosionHit ? 'explosion' : played.perfect ? 'perfect' : 'clear',
            );
            const facts = crashFacts(played.set, played.at);
            const resolved = {
              impact: played.impactHit,
              explosion: played.explosionHit,
              perfect: played.perfect,
            };
            const classified = {
              impact: facts.impact,
              explosion: facts.explosion,
              perfect: !facts.impact && !facts.explosion && facts.perfectTile,
            };
            if (JSON.stringify(resolved) !== JSON.stringify(classified)) {
              mismatches.push(
                `${name} (${played.set.angle}): fight ${JSON.stringify(resolved)}, rule ${JSON.stringify(classified)}`,
              );
            }
            expect(crashAnswer(played.set, played.at).accepted).toBe(!played.impactHit && !played.explosionHit);
            expect(markUpAtExplosion(played.set, played.tell) && perfectAnswer(played.set, played.at).accepted).toBe(
              played.perfect,
            );
          }
          expect(mismatches).toEqual([]);
          // The spread meets every result the fight gives (both Techs have Mark of Darkness up), and
          // Ctrl's walk changes where some clicks are read.
          expect([...seen].sort()).toEqual(['clear', 'explosion', 'impact', 'perfect']);
          expect(ctrlChanged.length).toBeGreaterThan(0);
        },
        60_000,
      );
    }
  }
});

describe('the answers a learner meets', () => {
  /** The first line of `crash-read`'s north-south world is aimed at [30,36] on 56. */
  const northSouth = async (to: Tile | null, ctrl = false) => play(crashRead, 56, to === null ? null : walk(to, ctrl));

  it('accepts either side, and two tiles across, for ordinary avoidance; refuses a step along the line', async () => {
    const answer = async (to: Tile) => {
      const played = await northSouth(to);
      return crashAnswer(played.set, played.at);
    };
    expect((await northSouth(null)).set).toMatchObject({ center: [30, 36], angle: 'vertical' });
    for (const to of [
      [31, 36],
      [29, 36],
      [32, 36],
      [28, 36],
    ] as Tile[]) {
      expect(await answer(to), to.join(',')).toEqual({ accepted: true });
    }
    expect(await answer([30, 37])).toEqual({
      accepted: false,
      reason: 'The explosion spreads along the line and would catch you there. Step to the side, east or west.',
    });
  });

  it('tells the impact from the explosion: no failure on the impact for [30,37], the explosion catches it', async () => {
    const along = await northSouth([30, 37]);
    expect([along.impactHit, along.explosionHit]).toEqual([false, true]);
    const stay = await northSouth(null);
    expect(crashAnswer(stay.set, stay.at)).toEqual({
      accepted: false,
      reason: 'You would still be on the line of fireballs when they land. Step to the side, east or west.',
    });
  });

  it('for a perfect dodge, takes both one-tile sides and refuses two tiles across', async () => {
    const answer = async (to: Tile) => {
      const played = await play(perfectDodge, 56, walk(to));
      return perfectAnswer(played.set, played.at);
    };
    expect(await answer([31, 36])).toEqual({ accepted: true });
    expect(await answer([29, 36])).toEqual({ accepted: true });
    expect(await answer([32, 36])).toEqual({
      accepted: false,
      reason: 'For a perfect dodge, step exactly one tile to the side of the center fireball.',
    });
  });

  it('without Mark of Darkness, takes any clearing answer and says why there is no perfect dodge', async () => {
    const played = await play(perfectDodge, 56, walk([32, 36]));
    const tell = (markUp: boolean): CrashTell => ({
      set: played.set,
      facts: moveFactsOf(played.tell),
      markUp,
    });
    expect(markUpAtExplosion(played.set, played.tell)).toBe(true);
    const noMark = crashAim(tell(false), 'perfect') as CrashHold;
    expect(noMark.instruction).toBe('No Mark of Darkness: step to either side.');
    expect(noMark.answer(played.at)).toEqual({ accepted: true });
    const marked = crashAim(tell(true), 'perfect') as CrashHold;
    expect(marked.instruction).toBe('One tile east or west of the center fireball.');
    expect(marked.answer(played.at)).toMatchObject({ accepted: false });
    // The tell's own Mark: with a tick left after the one before the explosion, it is up.
    const lapsing = (ticks: number) =>
      markUpAtExplosion(played.set, {
        ...played.tell,
        state: { ...played.tell.state, markOfDarknessTicksRemaining: ticks },
      } as Sample);
    expect([lapsing(0), lapsing(3), lapsing(4)]).toEqual([false, false, true]);
  });

  it('holds with an instruction for either side, in a few words', async () => {
    const sets: CrashSet[] = [
      { id: 0, center: [30, 36], angle: 'vertical', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'horizontal', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'diagonal', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'diagonal-alt', aimedTick: 56 },
    ];
    expect(sets.map(crashInstruction)).toEqual([
      'Fireballs north–south: step to either side.',
      'Fireballs east–west: step to either side.',
      'Diagonal fireballs: step to either side.',
      'Diagonal fireballs: step to either side.',
    ]);
    expect(sets.map(perfectInstruction)).toEqual([
      'One tile east or west of the center fireball.',
      'One tile north or south of the center fireball.',
      'One tile northeast or southwest of the center fireball.',
      'One tile northwest or southeast of the center fireball.',
    ]);
    const fallbacks = ['No Mark of Darkness: step to either side.', 'No perfect dodge in reach. Step to either side.'];
    for (const text of [...sets.map(crashInstruction), ...sets.map(perfectInstruction), ...fallbacks]) {
      expect(text.split(' ').length, text).toBeLessThanOrEqual(9);
    }
  });

  it('reads a long click only as far as the set: a run that clears it is taken however low the energy after', async () => {
    const { tell } = await play(crashRead, 56, null);
    const low = { ...tell, state: { ...tell.state, runEnergy: { energy: 300 } } } as Sample;
    const far = walk([40, 36]);
    // Projected to its end, the run could run out of energy on the way.
    expect(projectGroundClick(moveFactsOf(low), { to: [40, 36] })).toEqual({
      unknown: 'Your run energy could run out on the way.',
    });
    const [section] = crashRead.sections;
    const beat = beatAt(section.example, { sectionId: section.id, cycle: 1, offset: 1, tick: 56 });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the first crash step');
    const { held } = applicableBeat(beat, low, crashRead.guidance, worldContextOf(crashRead));
    expect(respond({ beat: held!, staged: [], next: 0 }, far)).toEqual({ kind: 'stage', complete: true });
  });
});
