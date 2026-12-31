// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OLM_CLAW_SPECIAL, type PrayerSphereType } from '../../../../encounters/greatOlm/constants';
import { engineFor, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { controlWorlds, guidedAnswerOf, type TechControls } from '../../../controls';
import { exampleTake, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import { moveFactsOf, projectGroundClick } from '../../../groundClick';
import type { CycleContext, GroundClickAim, Outcome, Sample, Situation, Tech, TickInput, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { beforeTick, protect, variationName, variationsOf, walkTo } from '../../../tech';
import { clawSpecial, DRILL_START, headAttacked, headTurned, olm, olmState } from '../binding';
import crystalBurstControls from '../crystal-burst.controls';
import crystalBurst from '../crystal-burst.tech';
import {
  burstAim,
  burstDodged,
  burstErupted,
  burstHit,
  burstOpportunity,
  portalAim,
  portalOpportunity,
  portalReached,
  portalWarped,
  SPHERES,
  sphereBlocked,
  sphereFired,
  sphereFiredOpportunity,
  sphereHit,
  sphereLanded,
  spherePrompt,
} from '../drills';
import prayerSpheresControls from '../prayer-spheres.controls';
import prayerSpheres from '../prayer-spheres.tech';

/**
 * The Great Olm's isolated drills on the engine the app plays. Each opens one mechanic with the
 * encounter's own trigger, in Phase 2 with Olm's attacks and specials off. That is honest only if the
 * mechanic then runs as a natural cast does in the shipped fight, so this pins, for each, the ticks
 * from its cast (or its first sight) to its warning, impact and damage, and which answers succeed and
 * which come too late, in the drill and in a natural cast of the full Phase 2 (Olm's attacks and
 * specials on), normalized by the cast. The triggers do not play the head's or claw's cast animation:
 * nothing here claims they do. The portal lesson has a natural cast of its own (`teleportPortal.test.ts`);
 * what a natural one asks in Phase 2 is here.
 *
 * It also pins what the lessons' text and aims state: the protection prayer the sphere saps, the last
 * tick each answer still works, and that each aim's judgment of a click agrees with what the engine
 * then does.
 */

let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

/** `situation` from tick zero, then `inputs` by absolute tick through `through`: every sample from the seek's last, retained. */
function play(situation: Situation, inputs: readonly TickInput[], through: number): Sample[] {
  const lesson = { id: 'olm-drill-proof', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, null));
  const samples = [retainSample(driver.applySituation(lesson).sample)];
  for (let tick = situation.throughTick + 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    samples.push(retainSample(sample));
  }
  return samples;
}

const at = (samples: readonly Sample[], tick: number): Sample => {
  const sample = samples.find((each) => each.tick === tick);
  if (sample === undefined) throw new Error(`no sample of tick ${tick}`);
  return sample;
};
const ticksWhere = (samples: readonly Sample[], test: (sample: Sample) => boolean) =>
  samples.filter(test).map((sample) => sample.tick);

/** The full Phase 2 of the shipped fight, as the drills set it up but with Olm's attacks and specials on and no trigger. */
function naturalPhase2(seed: number): Situation {
  const drill = olm.drillSituation({ openingCommands: [], seed });
  return {
    ...drill,
    baseline: { ...drill.baseline, mechanics: { ...drill.baseline.mechanics, olmAttacks: true, olmSpecials: true } },
  };
}

/** What `outcome` says on each sample after `start`, as the judge would ask it for a cycle starting there. */
function outcomeVerdicts(outcome: Outcome, samples: readonly Sample[], start: number) {
  const first = at(samples, start);
  return samples
    .filter((sample) => sample.tick > start)
    .flatMap((sample) => {
      const cycle: CycleContext = { start: first, offset: sample.tick - start };
      const seen = outcome.observe(sample, cycle);
      return seen === null ? [] : [{ tick: sample.tick, passed: seen.passed }];
    })
    .slice(0, 1);
}

/** Olm's chat lines on `sample`, as text. */
const chatOf = (sample: Sample): string[] =>
  sample.events.flatMap((event) =>
    event.type === 'game_message'
      ? (event as unknown as { readonly segments: readonly { readonly text: string }[] }).segments.map(
          (segment) => segment.text,
        )
      : [],
  );

/** The chat line Olm sends as he fires each sphere (`specialsAndPhases.test.ts` pins its color). */
const SPHERE_CHAT: Readonly<Record<PrayerSphereType, string>> = {
  magic: 'The Great Olm fires a sphere of magical power your way.',
  range: 'The Great Olm fires a sphere of accuracy and dexterity your way.',
  melee: 'The Great Olm fires a sphere of aggression your way.',
};

/** The miss reason a named control of `set` gets, played on its world as the contract plays it. */
function missReason(set: TechControls, name: string): string | null {
  const control = set.controls.find((each) => each.name === name);
  if (control === undefined || !('failsOn' in control)) throw new Error(`no failing control '${name}'`);
  const [world] = controlWorlds(set, control);
  const { verdict } = runAttempt(engineFor(world), world, scriptedPerformer(control.take, world));
  return verdict.passed ? null : verdict.reason;
}

/**
 * Guided's answer on each tell from offset 2 through `last` of a learner playing the example: a
 * ground click the learner's fight alone would ask for (`unmarkedGroundClick`) is not held, because
 * making no click already answers it.
 */
function quietAfterExample(world: Tech, sectionId: string, last: number, click: Tile) {
  const offsets = Array.from({ length: last - 1 }, (_, index) => index + 2);
  return offsets.map((offset) => {
    const answer = guidedAnswerOf(
      engineFor(world),
      world,
      { sectionId, offset, click: walkTo(click), expect: 'accepted' },
      exampleTake(world),
    );
    return answer.kind === 'not-held' ? answer.reason : answer.kind;
  });
}

const standsOn = (sample: Sample, tile: Tile) =>
  sample.state.playerPosition[0] === tile[0] && sample.state.playerPosition[1] === tile[1];

/** Whether `aim` takes a plain click on `to` made on its tell (`tell`); read while the tell's arena is installed. */
function aimTakes(tell: Sample, aim: GroundClickAim, to: Tile): boolean {
  const move = projectGroundClick(moveFactsOf(tell), { to }, [], aim.readsThrough);
  if ('unknown' in move) throw new Error(move.unknown);
  return aim.answeredBy(move).accepted;
}

describe('each drill has only its mechanic live', () => {
  const lessons = [prayerSpheres, crystalBurst] as const;
  const TRIGGERS = {
    'olm-prayer-spheres': 'trigger-prayer-sphere',
    'olm-crystal-burst': 'trigger-crystal-burst',
  } as const;

  it.each(
    lessons.flatMap((lesson) =>
      variationsOf(lesson).map(
        (world) => [`${lesson.id}, ${variationName(world) ?? 'its world'}`, lesson, world] as const,
      ),
    ),
  )('%s', (_name, lesson, world) => {
    const { situation } = world;
    expect(situation.baseline.mechanics).toMatchObject({
      olmStartPhase: '2',
      olmSide: 'east',
      olmAttacks: false,
      olmSpecials: false,
    });
    expect(situation.baseline.openingCommands).toMatchObject([{ type: TRIGGERS[lesson.id as keyof typeof TRIGGERS] }]);
    expect(situation.baseline.reliesOnItemStats).toBeUndefined();
    expect({ prefix: situation.prefix, throughTick: situation.throughTick }).toEqual({ prefix: [], throughTick: 0 });
    const samples = play(situation, [], 12);
    expect(ticksWhere(samples, (sample) => headAttacked(sample) || headTurned(sample) !== null)).toEqual([]);
    expect(ticksWhere(samples, (sample) => clawSpecial(sample) !== null)).toEqual([]);
    // No other hazard of Olm's: a sphere world grows no crystals and opens no portal, and so on.
    const hazards = samples.map((sample) => {
      const state = olmState(sample)!;
      return {
        sphere: sphereFired(sample) !== null,
        burst: state.crystalBursts.length > 0,
        portal: state.portals.length > 0,
        other: state.lightningBolts.length + state.fallingCrystals.length + state.lifeSiphons.length,
      };
    });
    expect(hazards.every((each) => each.other === 0)).toBe(true);
    expect(hazards.some((each) => each.sphere)).toBe(lesson === prayerSpheres);
    expect(hazards.some((each) => each.burst)).toBe(lesson === crystalBurst);
    expect(hazards.some((each) => each.portal)).toBe(false);
  });
});

describe('Prayer Spheres', () => {
  const WORLDS: readonly PrayerSphereType[] = ['magic', 'range', 'melee'];
  /** Natural spheres of the full Phase 2 from the drills' start tile: the seed and the tick Olm fired each. */
  const NATURAL: Readonly<Record<PrayerSphereType, readonly [number, number]>> = {
    range: [11, 12],
    magic: [11, 44],
    melee: [4, 12],
  };

  /** The sphere fired on `fired` blocks or hits, by the tick the matching prayer is clicked before: `fired + k` for k = 1..7. */
  function answers(situation: Situation, sphere: PrayerSphereType, fired: number): string[] {
    return [1, 2, 3, 4, 5, 6, 7].map((k) => {
      const samples = play(situation, [beforeTick(fired + k, protect(sphere))], fired + 9);
      return samples.some((sample) => sample.tick > fired && sphereHit(sample)) ? 'hit' : 'blocked';
    });
  }

  it.each(
    variationsOf(prayerSpheres).map((world, index) => [WORLDS[index], world] as const),
  )('the %s sphere is fired on tick 1, lands on 7 and hits on 8; the matching prayer blocks it through a click before tick 7', (sphere, world) => {
    expect(world.situation.baseline.openingCommands).toMatchObject([{ sphere }]);
    expect(world.situation.baseline.seeds).toEqual({ encounterSeed: 42 });
    const idle = play(world.situation, [], 10);
    expect(ticksWhere(idle, (sample) => sphereFired(sample) === sphere)).toEqual([1]);
    // The cue the lesson teaches: Olm's chat line on the tick he fires it, with the prompt's words in it.
    expect(chatOf(at(idle, 1))).toContain(SPHERE_CHAT[sphere]);
    expect(ticksWhere(idle, (sample) => chatOf(sample).some((line) => line.includes('fires a sphere')))).toEqual([1]);
    expect(SPHERE_CHAT[sphere]).toContain(SPHERES[sphere].cue.toLowerCase());
    expect(world.sections[0].example.map((input) => input.decision)).toEqual([spherePrompt(sphere)]);
    expect(ticksWhere(idle, (sample) => sphereFiredOpportunity(3).matches(sample))).toEqual([1]);
    expect(ticksWhere(idle, (sample) => sphereLanded(sample) === sphere)).toEqual([7]);
    expect(ticksWhere(idle, sphereHit)).toEqual([8]);
    expect(outcomeVerdicts(sphereBlocked, idle, 1)).toEqual([{ tick: 8, passed: false }]);
    // The last click that blocks it is before the tick it lands (offset 6); a click before tick 8 is too late.
    expect(answers(world.situation, sphere, 1)).toEqual([
      'blocked',
      'blocked',
      'blocked',
      'blocked',
      'blocked',
      'blocked',
      'hit',
    ]);
    const blocked = play(world.situation, [beforeTick(3, protect(sphere))], 10);
    expect(at(blocked, 7).state.activePrayer).toBe(SPHERES[sphere].prayer);
    expect(outcomeVerdicts(sphereBlocked, blocked, 1)).toEqual([{ tick: 8, passed: true }]);
    // Switched off before the tick it lands, it hits; switched off on the tick after, it is already blocked.
    expect(
      play(world.situation, [beforeTick(3, protect(sphere)), beforeTick(7, protect(null))], 10).some(sphereHit),
    ).toBe(true);
    expect(
      play(world.situation, [beforeTick(3, protect(sphere)), beforeTick(8, protect(null))], 10).some(sphereHit),
    ).toBe(false);
  });

  it('switches off a protection prayer that is on as it is fired, as the summary says', () => {
    const [world] = variationsOf(prayerSpheres);
    const samples = play(world.situation, [beforeTick(1, protect('magic'))], 10);
    expect(at(samples, 0).state.activePrayer).toBeNull();
    expect(at(samples, 1).state.activePrayer).toBeNull();
    expect(ticksWhere(samples, sphereHit)).toEqual([8]);
  });

  it.each(WORLDS)('a natural %s sphere lands, hits and is answered on the same ticks after it is fired', (sphere) => {
    const [seed, fired] = NATURAL[sphere];
    const situation = naturalPhase2(seed);
    const idle = play(situation, [], fired + 9);
    expect(sphereFired(at(idle, fired))).toBe(sphere);
    expect(chatOf(at(idle, fired))).toContain(SPHERE_CHAT[sphere]);
    expect(headAttacked(at(idle, fired))).toBe(true);
    expect(ticksWhere(idle, (sample) => sample.tick > fired && sphereLanded(sample) === sphere)).toEqual([fired + 6]);
    expect(ticksWhere(idle, (sample) => sample.tick > fired && sphereHit(sample))).toEqual([fired + 7]);
    expect(outcomeVerdicts(sphereBlocked, idle, fired)).toEqual([{ tick: fired + 7, passed: false }]);
    const world = variationsOf(prayerSpheres)[WORLDS.indexOf(sphere)];
    expect(answers(situation, sphere, fired)).toEqual(answers(world.situation, sphere, 1));
  });
});

describe('Crystal Burst', () => {
  const TILE: Tile = DRILL_START;
  const AROUND: readonly Tile[] = [-1, 0, 1].flatMap((dx) =>
    [-1, 0, 1].map((dy): Tile => [TILE[0] + dx, TILE[1] + dy]),
  );
  /** The full Phase 2's first Crystal Burst, cast by the claw on the player standing on the drills' start tile. */
  const NATURAL = { seed: 1, cast: 16 } as const;

  /**
   * For each click onto a tile around the crystals made before `cast + k` (k = 1..4): whether the burst
   * then hit, and whether the lesson's aim, asked on that click's tell, takes it.
   */
  function answers(situation: Situation, cast: number) {
    const idle = play(situation, [], cast + 4);
    const judged = [1, 2, 3, 4].flatMap((k) => {
      const tell = at(idle, cast + k - 1);
      const aim = burstAim(tell);
      return AROUND.map((to) => ({ k, to, takes: 'kind' in aim ? false : aimTakes(tell, aim, to) }));
    });
    return judged.map((each) => {
      const samples = play(situation, [beforeTick(cast + each.k, walkTo(each.to))], cast + 5);
      return { ...each, hit: samples.some(burstHit) };
    });
  }

  it('grows under the learner on tick 1 and erupts on tick 5; any click off it before tick 4 dodges, and the aim agrees', () => {
    const idle = play(crystalBurst.situation, [], 7);
    expect(olmState(at(idle, 1))?.crystalBursts).toEqual([{ x: 33, y: 44, ticksRemaining: 4, erupted: false }]);
    expect(ticksWhere(idle, (sample) => burstOpportunity(3).matches(sample))).toEqual([1]);
    expect(ticksWhere(idle, (sample) => burstErupted(sample, TILE))).toEqual([5]);
    expect(ticksWhere(idle, burstHit)).toEqual([5]);
    expect(outcomeVerdicts(burstDodged, idle, 1)).toEqual([{ tick: 5, passed: false }]);
    const dodged = play(crystalBurst.situation, [beforeTick(2, walkTo([34, 44]))], 7);
    expect(outcomeVerdicts(burstDodged, dodged, 1)).toEqual([{ tick: 5, passed: true }]);

    const judged = answers(crystalBurst.situation, 1);
    // The engine: off the tile by the tick before the eruption, clicked before tick 4 at the latest.
    for (const each of judged)
      expect(each.hit, `[${each.to}] before offset ${each.k}`).toBe(
        each.k === 4 || (each.to[0] === 33 && each.to[1] === 44),
      );
    // The aim takes exactly the clicks that dodge.
    for (const each of judged) expect(each.takes, `[${each.to}] before offset ${each.k}`).toBe(!each.hit);
  });

  it('is answered the same as a natural Crystal Burst, normalized by its cast', () => {
    const situation = naturalPhase2(NATURAL.seed);
    const idle = play(situation, [], NATURAL.cast + 5);
    expect(ticksWhere(idle, (sample) => clawSpecial(sample) !== null)).toEqual([NATURAL.cast]);
    expect(clawSpecial(at(idle, NATURAL.cast))).toBe(OLM_CLAW_SPECIAL.CRYSTAL_BURST);
    expect(olmState(at(idle, NATURAL.cast))?.crystalBursts).toEqual([
      { x: 33, y: 44, ticksRemaining: 4, erupted: false },
    ]);
    expect(burstOpportunity(3).matches(at(idle, NATURAL.cast))).toBe(true);
    expect(ticksWhere(idle, (sample) => burstErupted(sample, TILE))).toEqual([NATURAL.cast + 4]);
    expect(outcomeVerdicts(burstDodged, idle, NATURAL.cast)).toEqual([{ tick: NATURAL.cast + 4, passed: false }]);
    const strip = (rows: ReturnType<typeof answers>) => rows.map(({ k, to, hit, takes }) => ({ k, to, hit, takes }));
    expect(strip(answers(situation, NATURAL.cast))).toEqual(strip(answers(crystalBurst.situation, 1)));
  });
});

describe('Teleport Portal', () => {
  /** The full Phase 2's first Teleport Portal; a Crystal Burst before it shoves the player to (33, 45). */
  const NATURAL = { seed: 1, cast: 48, portal: [35, 46] as Tile } as const;

  /**
   * For a click on the portal made before `shown + k` (k = 1..6): the tick the learner reaches it,
   * whether it teleported them, and whether the lesson's aim, asked on that click's tell, takes it
   * (null when it holds for nothing there).
   */
  function answers(situation: Situation, shown: number, portal: Tile) {
    const idle = play(situation, [], shown + 7);
    const judged = [1, 2, 3, 4, 5, 6].map((k) => {
      const tell = at(idle, shown + k - 1);
      const aim = portalAim(tell);
      return { k, takes: 'kind' in aim ? null : aimTakes(tell, aim, portal) };
    });
    return judged.map((each) => {
      const samples = play(situation, [beforeTick(shown + each.k, walkTo(portal))], shown + 8);
      const reached = samples.find((sample) => sample.tick >= shown + each.k && standsOn(sample, portal))?.tick ?? null;
      return { ...each, reached: reached === null ? null : reached - shown, warped: samples.some(portalWarped) };
    });
  }

  it('shows two ticks after its cast and goes off six later, on whoever is not on it by the tick before; the aim agrees', () => {
    const situation = naturalPhase2(NATURAL.seed);
    const idle = play(situation, [], NATURAL.cast + 9);
    expect(ticksWhere(idle, (sample) => clawSpecial(sample) === OLM_CLAW_SPECIAL.TELEPORT_PORTALS)).toEqual([
      NATURAL.cast,
    ]);
    const shown = NATURAL.cast + 2;
    expect(
      ticksWhere(idle, (sample) => sample.tick >= NATURAL.cast && (olmState(sample)?.portals.length ?? 0) > 0),
    ).toEqual([2, 3, 4, 5, 6, 7].map((dt) => NATURAL.cast + dt));
    expect(olmState(at(idle, shown))?.portals).toMatchObject([
      { x: NATURAL.portal[0], y: NATURAL.portal[1], ticksRemaining: 6 },
    ]);
    expect(portalOpportunity(5).matches(at(idle, shown))).toBe(true);
    expect(ticksWhere(idle, portalWarped)).toEqual([NATURAL.cast + 8]);
    expect(ticksWhere(idle, (sample) => sample.state.damageHistory.some((hit) => hit.source === 'OlmPortal'))).toEqual([
      NATURAL.cast + 9,
    ]);
    expect(outcomeVerdicts(portalReached, idle, shown)).toEqual([{ tick: NATURAL.cast + 8, passed: false }]);
    // The same rule, from the portal's first sight: on it by the sample before it goes off, or teleported.
    const judged = answers(situation, shown, NATURAL.portal);
    for (const each of judged)
      expect(each.warped, `before offset ${each.k}`).toBe(each.reached === null || each.reached > 5);
    for (const each of judged) expect(each.takes, `before offset ${each.k}`).toBe(each.warped ? null : true);
    // This portal is a run tick away, so every click but the one made as it goes off gets there.
    expect(judged.map((each) => each.warped)).toEqual([false, false, false, false, false, true]);
  });
});

describe('what the lessons say', () => {
  it('names the chat words and the prayer they call for in each sphere decision and miss', () => {
    expect([spherePrompt('magic'), spherePrompt('range'), spherePrompt('melee')]).toEqual([
      'Magical power: Protect from Magic.',
      'Accuracy and dexterity: Protect from Missiles.',
      'Aggression: Protect from Melee.',
    ]);
    expect(variationsOf(prayerSpheres).map((world) => variationName(world))).toEqual([
      'Magic sphere',
      'Ranged sphere',
      'Melee sphere',
    ]);
    expect(missReason(prayerSpheresControls, 'Magic sphere: the wrong prayer')).toBe(
      `"Magical power" means Protect from Magic. It wasn't on when the sphere landed.`,
    );
    expect(missReason(prayerSpheresControls, 'Ranged sphere: the right prayer as it lands')).toBe(
      `"Accuracy and dexterity" means Protect from Missiles. It wasn't on when the sphere landed.`,
    );
    expect(missReason(prayerSpheresControls, 'Melee sphere: the right prayer, off the tick it lands')).toBe(
      `"Aggression" means Protect from Melee. It wasn't on when the sphere landed.`,
    );
  });

  it('tells a learner who stayed on the crystals from one who went back onto them', () => {
    const stayed = 'You were still on the crystals when they grew. Step off as soon as they appear.';
    expect(missReason(crystalBurstControls, 'idle')).toBe(stayed);
    expect(missReason(crystalBurstControls, 'steps off as the crystals grow')).toBe(stayed);
    expect(missReason(crystalBurstControls, 'steps off, then walks back onto the crystals')).toBe(
      'You stepped back too soon. Stay clear until the crystals grow.',
    );
  });

  it('stays quiet after the first step for a learner playing the example: clear of the crystals', () => {
    const quiet = 'making no input already answers it';
    expect(quietAfterExample(crystalBurst, 'burst', 4, [34, 44])).toEqual(Array(3).fill(quiet));
  });
});
