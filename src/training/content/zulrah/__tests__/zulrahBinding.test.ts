// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECOIL_DELAY_TICKS, recoilDamage } from '../../../../core/combat/recoil';
import { ZULRAH_CLOUD_SEQUENCES } from '../../../../encounters/zulrah/clouds';
import { ZULRAH_CLOUDS_KEY } from '../../../../encounters/zulrah/controls';
import { type ZulrahRotationNumber, zulrahPhaseAt } from '../../../../encounters/zulrah/rotation';
import {
  SNAKELING_MAGIC_NPC_ID,
  SNAKELING_MELEE_NPC_ID,
  ZULRAH_MAGIC_NPC_ID,
  ZULRAH_PROJECTILE_TIMING,
  ZULRAH_RANGED_NPC_ID,
} from '../../../../npcs/zulrah/constants';
import { CLIENT_TICK_MS, GAME_TICK_MS } from '../../../../render/core/animation';
import { PrayerType } from '../../../../types/simulation';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { missingTeaching, TECHS } from '../../../catalog';
import { guidedAnswerOf } from '../../../controls';
import { exampleTake, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import { NOTHING_ANSWERS } from '../../../guided';
import { TechJudge } from '../../../judge';
import type { Sample, Take, TakeInput, Tech, Tile } from '../../../model';
import { performTake } from '../../../performance';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import { listTechs } from '../../../sessionView';
import { beforeOffset, protect, tech, variationName, variationsOf, walkTo } from '../../../tech';
import {
  JAD_TILE,
  MOVE_ON,
  MOVE_ON_INSTRUCTION,
  NE_TIP,
  plannedClouds,
  type Stare,
  stareOn,
  stareSince,
  TAIL_DODGE,
  TRAPPED,
  WEST_SIDE,
  zulrah,
} from '../binding';
import jadPhase from '../jad-phase.tech';
import protectionPrayer from '../protection-prayer.tech';
import startAndTail from '../start-and-tail.tech';
import stepsTogether from '../steps-together.tech';
import venomClouds from '../venom-clouds.tech';

/**
 * The rules the Zulrah lessons state or rely on, played on the engine: where the clouds land and
 * when, the tail's two timings and what a stun leaves answerable, the prayer each attack is judged
 * against, and a learner who only does what Guided asks.
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const NW_TIP: Tile = [24, 70];

/** Every Zulrah lesson in the catalog, so a new one is covered without being listed. */
const ZULRAH_LESSONS = TECHS.filter((lesson) => lesson.situation.encounter === 'zulrah');

describe("the Zulrah course's teaching", () => {
  it.each(
    ZULRAH_LESSONS.map((lesson) => [lesson.id, lesson] as const),
  )('is complete in every world of %s', (_id, lesson) => {
    expect(missingTeaching(lesson)).toEqual([]);
  });

  /**
   * Guided and Drill draw a world at random and show the Tech's own teaching before the tell, so it
   * names nothing that tells its worlds apart: a word of {@link WORLD_WORDS} some world's teaching
   * names and another's does not. It names no protection prayer at all.
   */
  const WORLD_WORDS = [
    'red',
    'green',
    'blue',
    'Protect from Missiles',
    'Protect from Magic',
    'Protect from Melee',
    'Ranged',
    'Magic',
    'Melee',
    'north',
    'south',
    'east',
    'west',
    'middle',
  ];
  const names = (text: string, word: string) => new RegExp(`\\b${word}\\b`, 'i').test(text);
  const textOf = (teaching: object | undefined) => Object.values(teaching ?? {}).join(' ');
  const multiWorld = ZULRAH_LESSONS.filter((lesson) => (lesson.variations?.length ?? 0) > 1);

  it('has lessons with several worlds', () => {
    expect(multiWorld.length).toBeGreaterThan(0);
  });

  it.each(
    multiWorld.map((lesson) => [lesson.id, lesson] as const),
  )("names nothing in %s's own teaching that only some of its worlds have", (_id, lesson) => {
    const worlds = (lesson.variations ?? []).map((variation) => textOf(variation.teaching));
    const telling = WORLD_WORDS.filter(
      (word) => worlds.some((text) => names(text, word)) && !worlds.every((text) => names(text, word)),
    );
    // The worlds' own teaching does tell them apart, so the check below is not vacuous.
    expect(telling.length).toBeGreaterThan(0);
    const own = textOf(lesson.teaching);
    expect(telling.filter((word) => names(own, word))).toEqual([]);
    expect(own).not.toMatch(/Protect from/);
  });

  it("recommends the lesson that starts on the fight's first tick to a beginner", () => {
    const first = ZULRAH_LESSONS.filter((lesson) => lesson.purpose === 'learn' && lesson.buildsOn === undefined);
    expect(first.map((lesson) => lesson.id)).toEqual([startAndTail.id]);
    expect(zulrah.trainingMenu.startHere.techId).toBe(startAndTail.id);
    expect(startAndTail.situation.throughTick).toBe(0);
  });
});

/** Every sample of `take` played on `world`, retained, with the verdict. */
function play(world: Tech, take: Take = exampleTake(world)) {
  const samples: Sample[] = [];
  const attempt = runAttempt(engineFor(world), world, scriptedPerformer(take, world), ({ sample }) =>
    samples.push(retainSample(sample)),
  );
  return { attempt, samples };
}

const playerHits = (samples: readonly Sample[], source: string) =>
  samples.flatMap((sample) =>
    sample.state.damageHistory.filter(
      (entry) => entry.tick === sample.tick && entry.targetId === 'player' && entry.source === source,
    ),
  );

/** Lesson 1 with the clouds off: the tail alone, so a learner off the north-east tip can still dodge it. */
const tailOnly = tech({
  ...startAndTail,
  id: 'zulrah-tail-only',
  situation: {
    ...startAndTail.situation,
    baseline: {
      ...startAndTail.situation.baseline,
      mechanics: { ...startAndTail.situation.baseline.mechanics, [ZULRAH_CLOUDS_KEY]: false },
    },
  },
});

describe("the clouds Zulrah's phases spit, ahead of the spit", () => {
  it.each([
    ['the opening', startAndTail, { rotation: null, index: 0 }, 1],
    ['green Zulrah on the west spot', venomClouds, { rotation: 2, index: 3 }, 67],
  ] as const)('match where and when the encounter lands them: %s', (_name, lesson, position, surfaced) => {
    const { samples } = play(lesson);
    const planned = plannedClouds(position, surfaced);
    expect(planned).not.toBeNull();
    // Each cloud first seen while the phase surfaced on `surfaced` is up: the ones it spat.
    const landed = new Map<string, { center: readonly number[]; landTick: number; expireTick: number }>();
    const seen = new Set<string>();
    for (const sample of samples) {
      const snapshot = sample.state.encounter;
      if (snapshot.kind !== 'zulrah') continue;
      const inPhase =
        snapshot.state.rotation === position.rotation && snapshot.state.phaseInRotation === position.index + 1;
      for (const cloud of snapshot.visuals.clouds) {
        const id = `${cloud.center}@${cloud.landTick}`;
        if (!seen.has(id) && inPhase) landed.set(id, cloud);
        seen.add(id);
      }
    }
    // Every cloud the phase spat, as the encounter placed it, against the plan: the same set.
    const key = (cloud: { center: readonly number[]; landTick: number; expireTick: number }) =>
      `${cloud.center}@${cloud.landTick}-${cloud.expireTick}`;
    expect([...landed.values()].map(key).sort()).toEqual(planned!.map(key).sort());
  });

  it("holds the opening's last orb, which lands on the dive, for the next form's first turn", () => {
    const planned = plannedClouds({ rotation: null, index: 0 }, 1)!;
    expect(planned.map((cloud) => cloud.landTick)).toEqual([15, 16, 18, 19, 21, 22, 24, 31]);
  });

  it("covers the east arm's tip and the base from the west spot, and leaves the west arm clear", () => {
    expect(ZULRAH_CLOUD_SEQUENCES[2]?.[3]).toBeDefined();
    const planned = plannedClouds({ rotation: 2, index: 3 }, 67)!;
    const covered = (tile: Tile) =>
      planned.some((cloud) => Math.max(Math.abs(tile[0] - cloud.center[0]), Math.abs(tile[1] - cloud.center[1])) <= 1);
    expect(covered(NE_TIP)).toBe(true);
    expect(covered(WEST_SIDE)).toBe(false);
    expect(covered([22, 62])).toBe(false);
  });
});

describe("red Zulrah's tail", () => {
  /**
   * Every stare of `take` played on `lesson`, as `stareOn` reads it on its own sample, checked against
   * `stareSince` on each later sample before it lands. Read live: a retained sample keeps no position
   * history, and guidance is only ever asked on the live one.
   */
  function stares(lesson: Tech, take: Take = exampleTake(lesson)) {
    const seen: Stare[] = [];
    const attempt = runAttempt(engineFor(lesson), lesson, scriptedPerformer(take, lesson), ({ sample }) => {
      const stare = stareOn(sample);
      if (stare !== null) seen.push(stare);
      for (const earlier of seen.filter((each) => each.tick < sample.tick && sample.tick < each.lands)) {
        expect(stareSince(sample, earlier.tick), `stare of ${earlier.tick} read on ${sample.tick}`).toEqual(earlier);
      }
    });
    return { attempt, stares: seen };
  }

  it("locks the example's tiles on the ticks its comparability names, whipping from the right", () => {
    const run = stares(startAndTail);
    expect(run.attempt.verdict.passed).toBe(true);
    expect(run.stares).toEqual([
      { tick: 31, target: NE_TIP, side: 'tailRight', lands: 36 },
      { tick: 38, target: TAIL_DODGE, side: 'tailRight', lands: 43 },
    ]);
  });

  it('whips from the left, a tick slower, at a learner west of its middle', () => {
    const { attempt, stares: seen } = stares(tailOnly, {
      opening: [beforeOffset(1, walkTo(NW_TIP)), beforeOffset(8, zulrah.attackZulrah)],
    });
    expect(seen[0]).toEqual({ tick: 31, target: NW_TIP, side: 'tailLeft', lands: 37 });
    expect(attempt.verdict).toMatchObject({ passed: false, sectionId: 'first-stare', evidence: 'tail slam', tick: 37 });
  });

  it.each([
    ['right', startAndTail, NE_TIP, TAIL_DODGE, 4, 5],
    ['left', tailOnly, NW_TIP, [24, 68] as Tile, 5, 6],
  ] as const)('is dodged from the %s by a step clicked up to two ticks before it lands, not one', (_side, lesson, stand, dodge, inTime, late) => {
    const opening = [beforeOffset(1, walkTo(stand)), beforeOffset(8, zulrah.attackZulrah)];
    const at = (offset: number): Take => ({ opening, 'first-stare': [beforeOffset(offset, walkTo(dodge))] });
    const onTime = play(lesson, at(inTime)).attempt;
    expect(onTime.cycles.find((cycle) => cycle.sectionId === 'first-stare')?.verdict).toMatchObject({
      passed: true,
    });
    expect(play(lesson, at(late)).attempt.verdict).toMatchObject({
      passed: false,
      sectionId: 'first-stare',
      evidence: 'tail slam',
    });
  });

  it('has no clear tile two away from the northwest tip, where Guided says nothing answers', () => {
    const take: Take = { opening: [beforeOffset(1, walkTo(NW_TIP)), beforeOffset(8, zulrah.attackZulrah)] };
    const answer = guidedAnswerOf(
      engineFor(startAndTail),
      startAndTail,
      {
        sectionId: 'first-stare',
        offset: 1,
        click: walkTo([24, 68]),
        expect: 'accepted',
      },
      take,
    );
    expect(answer).toEqual({ kind: 'not-held', reason: NOTHING_ANSWERS });
  });

  it('is not asked of a learner a right slam stunned, who cannot move before the next lands', () => {
    const take: Take = { ...exampleTake(startAndTail), 'first-stare': [] };
    const answer = guidedAnswerOf(
      engineFor(startAndTail),
      startAndTail,
      {
        sectionId: 'second-stare',
        offset: 1,
        click: walkTo([32, 69]),
        expect: 'accepted',
      },
      take,
    );
    expect(answer).toEqual({ kind: 'not-held', reason: "You're stunned, so you can't move before this tail lands." });
  });

  it('is asked of a learner a left slam stunned on the last tell they can still get clear from', () => {
    const opening = [beforeOffset(1, walkTo(NW_TIP)), beforeOffset(8, zulrah.attackZulrah)];
    // Hit on 37, stunned through 43; the second stare starts on 39 and lands on 45.
    const take: Take = { opening, 'first-stare': [], 'second-stare': [beforeOffset(5, walkTo([24, 68]))] };
    const ask = (offset: number) =>
      guidedAnswerOf(
        engineFor(tailOnly),
        tailOnly,
        { sectionId: 'second-stare', offset, click: walkTo([24, 68]), expect: 'accepted' },
        take,
      );
    expect(ask(1)).toEqual({ kind: 'not-held', reason: 'the decision waits for a later tell in this fight' });
    expect(ask(5)).toEqual({ kind: 'accepted' });
    const { attempt } = play(tailOnly, take);
    expect(attempt.cycles.find((cycle) => cycle.sectionId === 'second-stare')?.verdict).toMatchObject({ passed: true });
  });
});

describe('the attack after the run', () => {
  it('waits while the learner is still on their way to the tip, and is asked on the tick they get there', () => {
    const guidance = zulrah.guidance();
    const attack = startAndTail.sections[0].example[1];
    const asked: { tick: number; kind: string; moving: boolean; tile: readonly number[] }[] = [];
    const take: Take = { opening: [beforeOffset(1, { kind: 'walk', to: NE_TIP, ctrl: true })] };
    runAttempt(engineFor(startAndTail), startAndTail, scriptedPerformer(take, startAndTail), ({ sample }) => {
      if (sample.tick < 5 || sample.tick > 13) return;
      const answer = guidance.applies?.({
        sectionId: 'opening',
        cycle: 1,
        offset: sample.tick,
        sample,
        input: attack,
        resolved: zulrah.attackZulrah,
        variation: null,
      });
      const [x, y] = sample.state.playerPosition;
      asked.push({
        tick: sample.tick,
        kind: answer?.kind ?? 'applies',
        moving: sample.state.playerIsMoving,
        tile: [x, y],
      });
    });
    // On the tip as their last step lands: moving that tick is no reason to wait another.
    const arrived = asked.find((each) => each.tile[0] === NE_TIP[0] && each.tile[1] === NE_TIP[1]);
    expect(arrived).toMatchObject({ kind: 'applies', moving: true });
    expect(asked.filter((each) => each.tick < arrived!.tick).every((each) => each.kind === 'later')).toBe(true);
    expect(arrived!.tick).toBeGreaterThan(8);
  });
});

describe('a target kept with no attack on it', () => {
  /** Guided's say on the attack, on the tick after `inputs` are all made on the tip. */
  function askedAfter(inputs: readonly TakeInput[]) {
    const driver = new TrainingDriver(engineFor(startAndTail));
    let sample = driver.applySituation(startAndTail).sample;
    while (sample.tick < 8) {
      if (sample.tick === 1) driver.apply(walkTo(NE_TIP));
      sample = driver.advance()!;
    }
    for (const input of inputs) driver.apply(input);
    sample = driver.advance()!;
    const answer = zulrah.guidance().applies?.({
      sectionId: 'opening',
      cycle: 1,
      offset: sample.tick,
      sample,
      input: startAndTail.sections[0].example[1],
      resolved: zulrah.attackZulrah,
      variation: null,
    });
    return { target: sample.state.attackTarget, asked: answer?.kind ?? 'applies' };
  }

  it('is asked for again: gear worn after the click called the attack off', () => {
    const TWISTED_BOW = 20997;
    const wear: TakeInput = {
      kind: 'action',
      action: { type: 'equipFromInventory', inventoryIndex: 0, itemId: TWISTED_BOW, slot: 'weapon' },
    };
    expect(askedAfter([zulrah.attackZulrah])).toEqual({ target: 'zulrah', asked: 'satisfied' });
    expect(askedAfter([zulrah.attackZulrah, wear])).toEqual({ target: 'zulrah', asked: 'applies' });
  });
});

describe("the prayer for Zulrah's color", () => {
  const [green, blue] = variationsOf(protectionPrayer);

  it('is judged as each attack is made: a switch on as green attacks is too late, though on when it lands', () => {
    const { attempt, samples } = play(green, { prayer: [beforeOffset(4, protect('range'))] });
    expect(attempt.verdict).toMatchObject({
      passed: false,
      evidence: 'green attack without Protect from Missiles',
      tick: 34,
    });
    const landed = samples.find((sample) => sample.tick === 34)!;
    expect(landed.state.activePrayer).toBe(PrayerType.ProtectRange);
    expect(playerHits([landed], 'ZulrahAttack')[0]).toMatchObject({ activePrayer: null });
  });

  it("passes blue's ranged attacks taken on Protect from Magic", () => {
    const { attempt, samples } = play(blue);
    expect(attempt.verdict.passed).toBe(true);
    const blues = playerHits(samples, 'ZulrahAttack').filter((hit) => hit.sourceNpcTypeId === 2044);
    expect(blues.some((hit) => hit.attackType === 'range' && hit.activePrayer === PrayerType.ProtectMagic)).toBe(true);
    expect(blues.some((hit) => hit.attackType === 'magic')).toBe(true);
  });

  // Blue's attacks land on 46, 49, 52, ...: the one made on 49 rolls 0. Protect from Missiles is on for
  // that attack alone.
  it('fails a wrong prayer on a zero roll', () => {
    const { attempt, samples } = play(blue, {
      prayer: [
        beforeOffset(1, protect('magic')),
        beforeOffset(21, protect('range')),
        beforeOffset(22, protect('magic')),
      ],
    });
    const zero = playerHits(samples, 'ZulrahAttack').find((hit) => hit.tick === 52);
    expect(zero).toMatchObject({ sourceNpcTypeId: ZULRAH_MAGIC_NPC_ID, baseDamage: 0, effectiveDamage: 0 });
    expect(zero?.activePrayer).toBe(PrayerType.ProtectRange);
    expect(attempt.verdict).toMatchObject({
      passed: false,
      evidence: 'blue attack without Protect from Magic',
      tick: 52,
    });
  });

  it("does not judge the snakelings' hits", () => {
    const { attempt, samples } = play(green);
    expect(attempt.verdict.passed).toBe(true);
    const snakelings = playerHits(samples, 'ZulrahAttack').filter(
      (hit) => hit.sourceNpcTypeId === 2045 || hit.sourceNpcTypeId === 2046,
    );
    expect(
      snakelings.some((hit) => hit.activePrayer !== PrayerType.ProtectRange || hit.prayedCorrectly === false),
    ).toBe(true);
  });

  it('says how to handle the snakelings in the line the chooser shows for the lesson', () => {
    const listing = listTechs(TECHS, 'zulrah').find((each) => each.id === protectionPrayer.id);
    expect(listing?.teaching?.opening).toBe(
      'Your ring of recoil kills snakelings when they hurt you. Focus on Zulrah.',
    );
  });

  it("says it in Watch with green, and with blue to keep Magic on, while Guided's prompt stays the short one", () => {
    const decisions = variationsOf(protectionPrayer).flatMap((world) =>
      world.sections.flatMap((section) => section.example.filter((input) => input.decision !== undefined)),
    );
    expect(decisions.map(({ decision, say }) => [decision, say])).toEqual(
      expect.arrayContaining([
        [zulrah.prompts.green, 'Green: Protect from Missiles. Ignore snakelings.'],
        [zulrah.prompts.blue, 'Blue: Protect from Magic, even when it uses Ranged.'],
      ]),
    );
  });

  it('has the recoil ring kill a snakeling that hurts the learner, as the advice says', () => {
    const { samples } = play(green);
    // The first snakeling to hurt the learner: its hit, the ring's recoil on it, and its death.
    const hurt = samples
      .flatMap((sample) => playerHits([sample], 'ZulrahAttack').map((hit) => ({ sample, hit })))
      .find(
        ({ hit }) => hit.sourceNpcTypeId === SNAKELING_MELEE_NPC_ID || hit.sourceNpcTypeId === SNAKELING_MAGIC_NPC_ID,
      );
    expect(hurt?.hit.effectiveDamage).toBeGreaterThan(0);
    const snakeling = hurt!.sample.state.npcs.find(
      (npc) => npc.alive && npc.npcTypeId === hurt!.hit.sourceNpcTypeId && npc.id.startsWith('zulrah-snakeling-'),
    );
    expect(snakeling).toBeDefined();
    const recoilTick = hurt!.hit.tick + RECOIL_DELAY_TICKS;
    const recoiled = samples.find((sample) => sample.tick === recoilTick)!;
    expect(
      recoiled.state.damageHistory.find((entry) => entry.tick === recoilTick && entry.targetId === snakeling!.id),
    ).toMatchObject({ attackType: 'typeless', baseDamage: recoilDamage(hurt!.hit.effectiveDamage) });
    expect(recoiled.events).toContainEqual(expect.objectContaining({ type: 'actor_died', actorId: snakeling!.id }));
  });
});

describe('the clouds drill', () => {
  it("lands the same clouds with Zulrah's attacks and snakelings on as off", () => {
    const fullFight = tech({
      ...venomClouds,
      id: 'zulrah-venom-clouds-full',
      situation: zulrah.situation({
        rotation: 2,
        snakelings: true,
        prefix: venomClouds.situation.prefix,
        throughTick: venomClouds.situation.throughTick,
      }),
    });
    const clouds = (lesson: Tech) =>
      play(lesson).samples.map((sample) =>
        sample.state.encounter.kind === 'zulrah' ? JSON.stringify(sample.state.encounter.visuals.clouds) : '',
      );
    expect(clouds(venomClouds)).toEqual(clouds(fullFight));
  });

  it("is reached on the same ticks by lesson 1's route as by the drill's", () => {
    const route = tech({
      ...venomClouds,
      id: 'zulrah-venom-clouds-route',
      situation: zulrah.situation({
        rotation: 2,
        snakelings: false,
        attacks: false,
        prefix: [
          ...zulrah.openingRoute(),
          { beforeTick: 32, input: walkTo(TAIL_DODGE) },
          { beforeTick: 39, input: walkTo(NE_TIP) },
        ],
        throughTick: venomClouds.situation.throughTick,
      }),
    });
    expect(play(route).attempt.verdict.passed).toBe(true);
  });
});

describe('the crossing the drill and "Change sides and attack again" share', () => {
  const crossingOf = (lesson: Tech) => lesson.sections.find((section) => section.id === 'crossing')!;

  it('is the same run in both; the lesson then attacks Zulrah again', () => {
    const [run, ...rest] = crossingOf(stepsTogether).example;
    expect([run]).toEqual(crossingOf(venomClouds).example);
    expect(rest.map((input) => input.decision)).toEqual([zulrah.prompts.attackAgain]);
    expect(crossingOf(stepsTogether).start.name).toBe(crossingOf(venomClouds).start.name);
    expect(crossingOf(stepsTogether).goal.within).toBe(crossingOf(venomClouds).goal.within);
  });

  it('fails the lesson, not the drill, for crossing without attacking again', () => {
    const run = crossingOf(stepsTogether).example.slice(0, 1);
    const { attempt } = play(stepsTogether, { ...exampleTake(stepsTogether), crossing: run });
    expect(attempt.verdict).toMatchObject({
      passed: false,
      sectionId: 'crossing',
      evidence: 'attack on Zulrah',
      reason: 'Click Zulrah after you reach the west side.',
    });
    expect(play(venomClouds, { ...exampleTake(venomClouds), crossing: run }).attempt.verdict.passed).toBe(true);
  });

  it('takes the attack again only once the learner stands on the west side', async () => {
    const host = new FakeHost(engineFor(stepsTogether));
    const session = new TrainingSession<FakeFrame>(stepsTogether, host, 'guided');
    await host.settle();
    session.start();
    const view = () => session.getSnapshot();
    for (let guard = 0; guard < 20; guard++) {
      host.tickUntil(() => view().phase === 'holding', 200);
      const prompt = view().guided?.hold?.prompt;
      if (prompt === zulrah.prompts.attackAgain) {
        const [x, y] = host.engine.getState().playerPosition;
        expect(host.engine.getState().playerIsMoving).toBe(false);
        expect([x, y]).toEqual([...WEST_SIDE]);
        return;
      }
      const [next] = session.getHeldInputs() ?? [];
      const mark = view().stepMarks?.[0]?.step;
      host.learner(next.aim !== undefined && mark !== undefined ? walkTo(mark) : next.input);
    }
    throw new Error('Guided never asked for the attack again');
  });

  it.each([
    ['staying on the tip', [], 77, 'The clouds reached your starting spot. Change sides sooner.'],
    [
      'starting as the first orbs are spat',
      [beforeOffset(3, walkTo(WEST_SIDE))],
      73,
      'The clouds cut you off. Run as green Zulrah comes up.',
    ],
  ] as const)('judges %s the same in both', (_name, inputs, tick, reason) => {
    for (const lesson of [venomClouds, stepsTogether]) {
      const { attempt } = play(lesson, { ...exampleTake(lesson), crossing: [...inputs] });
      expect(attempt.verdict, lesson.id).toMatchObject({ passed: false, sectionId: 'crossing', tick, reason });
    }
  });
});

/**
 * A missed cloud's receipt in a drill run: the tip is found by the missed check's name (`tipForCheck`)
 * and the practice offer by its `practicedIn`, so each cloud check is named for where it is met.
 */
describe("a missed cloud's receipt", () => {
  const OPENING_TIP = zulrah.tips.clouds.text;
  const CROSSING_TIP = zulrah.tips.crossing.text;
  const toDrill = [{ check: 'venom cloud while crossing', techId: venomClouds.id }];
  const late = [beforeOffset(3, walkTo(WEST_SIDE))];
  it.each([
    ['idling at the start of lesson 1', startAndTail, {}, 'venom cloud at the start', OPENING_TIP, []],
    [
      'dodging the tail into a cloud',
      startAndTail,
      { ...exampleTake(startAndTail), 'first-stare': [beforeOffset(1, walkTo([32, 68]))] },
      'venom cloud while dodging',
      null,
      [],
    ],
    // Idle through the crossing too, so its cloud offers the drill; the opening's never does.
    ['idling through lesson 3', stepsTogether, {}, 'venom cloud at the start', OPENING_TIP, toDrill],
    [
      'staying on the tip in lesson 3',
      stepsTogether,
      { ...exampleTake(stepsTogether), crossing: [] },
      'venom cloud while crossing',
      CROSSING_TIP,
      toDrill,
    ],
    [
      'crossing late in lesson 3',
      stepsTogether,
      { ...exampleTake(stepsTogether), crossing: late },
      'venom cloud while crossing',
      CROSSING_TIP,
      toDrill,
    ],
    // The drill never offers itself.
    [
      'staying on the tip in the drill',
      venomClouds,
      { ...exampleTake(venomClouds), crossing: [] },
      'venom cloud while crossing',
      CROSSING_TIP,
      [],
    ],
  ] as const)('%s: its own tip, and the drill offered only for the crossing', async (_name, lesson, take, evidence, tip, practice) => {
    const host = new FakeHost(engineFor(lesson));
    for (const { beforeTick, input } of performTake(engineFor(lesson), lesson, take).intents) {
      host.learnerScript.set(beforeTick, [...(host.learnerScript.get(beforeTick) ?? []), input]);
    }
    const session = new TrainingSession<FakeFrame>(lesson, host, 'solo');
    await host.settle();
    session.start();
    host.tickUntil(() => session.getSnapshot().receipts.length > 0, 400);
    expect(session.getSnapshot().receipts[0]).toMatchObject({ outcome: 'miss', evidence, tip, practice });
  });
});

describe('the Jad phase', () => {
  const [west, east] = variationsOf(jadPhase);
  const jadStart = jadPhase.sections[0].start;

  /**
   * The fight from its first tick in `rotation`, the learner on the Jad lesson's tile: the tick green
   * Zulrah surfaces in the Jad phase, the ticks of its attacks, and its hits' styles and ticks.
   */
  function jadOf(rotation: ZulrahRotationNumber, options: { readonly clouds: boolean; readonly snakelings: boolean }) {
    const situation = zulrah.situation({
      rotation,
      snakelings: options.snakelings,
      clouds: options.clouds,
      prefix: [{ beforeTick: 2, input: walkTo(JAD_TILE) }],
      throughTick: 2,
    });
    const world = tech({ ...jadPhase, id: `zulrah-jad-${rotation}`, variations: undefined, situation });
    const driver = new TrainingDriver(engineFor(world));
    driver.applySituation(world);
    let surfaced: number | null = null;
    const launches: number[] = [];
    const hits: { tick: number; style: string | undefined }[] = [];
    for (let tick = 3; tick < 340; tick++) {
      const sample = driver.advance()!;
      const snapshot = sample.state.encounter.kind === 'zulrah' ? sample.state.encounter.state : null;
      const inJad =
        snapshot !== null &&
        zulrahPhaseAt({ rotation: snapshot.rotation, index: snapshot.phaseInRotation - 1 }).mode === 'jad';
      if (!inJad) continue;
      surfaced ??= sample.tick;
      for (const event of sample.events) {
        if (event.type === 'attack_started' && event.sourceId === 'zulrah' && event.targetId === 'player') {
          launches.push(sample.tick);
        }
      }
      for (const entry of sample.state.damageHistory) {
        if (entry.tick === sample.tick && entry.sourceNpcTypeId === ZULRAH_RANGED_NPC_ID) {
          hits.push({ tick: entry.tick, style: entry.attackType });
        }
      }
    }
    return { surfaced, launches, hits };
  }

  it.each([
    [1, 214, 10, 'range'],
    [2, 214, 10, 'range'],
    [3, 244, 10, 'magic'],
    [4, 278, 8, 'magic'],
  ] as const)('comes in rotation %i on tick %i, with %i attacks in turn from %s, whether clouds and snakelings are on or off', (rotation, surfaces, attacks, opening) => {
    const off = jadOf(rotation, { clouds: false, snakelings: false });
    expect(off.surfaced).toBe(surfaces);
    expect(off.launches).toEqual(Array.from({ length: attacks }, (_, shot) => surfaces + 3 + 3 * shot));
    expect(off.hits.map((hit) => hit.tick)).toEqual(off.launches.map((launch) => launch + 3));
    expect(off.hits.map((hit) => hit.style)).toEqual(
      off.hits.map((_, shot) => (shot % 2 === 0 ? opening : opening === 'range' ? 'magic' : 'range')),
    );
    expect(jadOf(rotation, { clouds: true, snakelings: true })).toEqual(off);
  });

  it("is told by where green comes up after blue, and is not rotation 2's early green in the west", () => {
    const crossingStart = stepsTogether.sections.find((section) => section.id === 'crossing')!.start;
    const seen = (lesson: Tech) => {
      const jad: number[] = [];
      const crossing: number[] = [];
      runAttempt(engineFor(lesson), lesson, scriptedPerformer(exampleTake(lesson), lesson), ({ sample }) => {
        if (jadStart.matches(sample)) jad.push(sample.tick);
        if (crossingStart.matches(sample)) crossing.push(sample.tick);
      });
      return { jad, crossing };
    };
    expect(seen(stepsTogether)).toEqual({ jad: [], crossing: [67] });
    expect(seen(west)).toEqual({ jad: [214], crossing: [] });
    expect(seen(east)).toEqual({ jad: [244], crossing: [] });
  });

  /**
   * Guided holds the opener as Zulrah comes up, and each switch the tick after the attack before it:
   * the scene plays a held tick to its end (`RenderViewport`'s tick progress), so the attack's
   * projectile, drawn `ZULRAH_PROJECTILE_TIMING.delay` client cycles after it is made, is on the screen;
   * held on the attack's own tick it would not be yet. The answer lands before the next attack is made.
   */
  it.each([
    ['Green in the west', west],
    ['Green in the east', east],
  ] as const)('holds each switch with the attack before it on the screen, in time for the next: %s', async (_name, world) => {
    const index = variationsOf(jadPhase).indexOf(world);
    const host = new FakeHost(engineFor(world));
    const session = new TrainingSession<FakeFrame>(jadPhase, host, 'guided', { pickVariation: () => index });
    const launches: number[] = [];
    host.subscribe((event) => {
      if (event.type !== 'tick') return;
      for (const each of event.sample.events) {
        if (each.type === 'attack_started' && each.sourceId === 'zulrah' && each.targetId === 'player') {
          launches.push(event.sample.tick);
        }
      }
    });
    await host.settle();
    session.start();
    const view = () => session.getSnapshot();
    const holds: { tick: number; prompt: string }[] = [];
    for (let guard = 0; guard < 40 && launches.length < 10; guard++) {
      host.tickUntil(() => view().phase === 'holding' || launches.length >= 10, 60);
      if (view().phase !== 'holding') continue;
      holds.push({ tick: view().tick ?? -1, prompt: view().guided?.hold?.prompt ?? '' });
      for (const next of session.getHeldInputs() ?? []) host.learner(next.input);
    }
    const cyclesShown = (hold: number, launch: number) => (hold - launch + 1) * (GAME_TICK_MS / CLIENT_TICK_MS);
    const [opener, ...switches] = holds;
    expect(launches).toHaveLength(10);
    expect(opener.tick).toBe(launches[0] - 3);
    expect(switches).toHaveLength(9);
    switches.forEach((hold, shot) => {
      expect(hold.tick, hold.prompt).toBe(launches[shot] + 1);
      expect(cyclesShown(hold.tick, launches[shot])).toBeGreaterThan(ZULRAH_PROJECTILE_TIMING.delay);
      expect(cyclesShown(launches[shot], launches[shot])).toBeLessThanOrEqual(ZULRAH_PROJECTILE_TIMING.delay);
      expect(hold.tick + 1).toBeLessThanOrEqual(launches[shot + 1]);
    });
  });
});

/**
 * The app discards the seek's last tick's events (`useSimulationWiring`'s training `prepare`): a cue
 * there is never drawn. Zulrah's sink is cued only on its dive tick, so a seek ending there left it
 * idle until it vanished and popped up at the next spot.
 */
describe('the quiet seek before a lesson', () => {
  const sought = ZULRAH_LESSONS.flatMap((lesson) =>
    variationsOf(lesson)
      .filter((world) => world.situation.throughTick > 0)
      .map((world) => [`${lesson.id}, ${variationName(world) ?? 'its world'}`, world] as const),
  );

  it.each(sought)('ends before the dive into the section, which plays live: %s', (_name, world) => {
    const driver = new TrainingDriver(engineFor(world));
    const boundary = driver.applySituation(world);
    expect(boundary.sample.events.filter((event) => event.type === 'encounter_visual')).toEqual([]);
    const live = Array.from({ length: 6 }, () => driver.advance());
    expect(live.some((sample) => JSON.stringify(sample?.events).includes('"clipId":"dive"'))).toBe(true);
  });
});

/**
 * Each lesson in Guided, each world, by a learner who answers every hold as asked (a ground click
 * on the marked tile, anything else with the held input) and makes no other input: the lesson's own
 * judge passes them.
 */
describe('a learner who only does what Guided asks', () => {
  /** Plays `lesson`'s `index`th world in Guided, answering each hold as `answer` does, else as asked. */
  async function guided(
    lesson: Tech,
    index: number,
    answer: (prompt: string) => TakeInput | undefined = () => undefined,
  ) {
    const world = variationsOf(lesson)[index];
    const host = new FakeHost(engineFor(world));
    const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
    let judge: TechJudge | null = null;
    host.subscribe((event) => {
      if (event.type !== 'tick') return;
      judge ??= new TechJudge(world, event.sample.tick - 1, 'bounded');
      if (!judge.done) judge.observe(event.sample);
    });
    await host.settle();
    session.start();
    const view = () => session.getSnapshot();
    const held: string[] = [];
    const notes = new Set<string>();
    session.subscribe(() => {
      const { note } = view();
      if (note !== null) notes.add(note.text);
    });
    for (let guard = 0; guard < 400 && !(judge as TechJudge | null)?.done; guard++) {
      host.tickUntil(() => view().phase === 'holding' || ((judge as TechJudge | null)?.done ?? false), 400);
      if (view().phase !== 'holding') continue;
      const prompt = view().guided?.hold?.prompt ?? '';
      held.push(prompt);
      for (let step = 0; step < 4 && view().phase === 'holding'; step++) {
        const [next] = session.getHeldInputs() ?? [];
        if (next === undefined) break;
        const mark = view().stepMarks?.[0]?.step;
        const input: TakeInput =
          (step === 0 ? answer(prompt) : undefined) ??
          (next.aim !== undefined && mark !== undefined ? walkTo(mark) : next.input);
        host.learner(input);
      }
      expect(view().phase, `the hold "${held.at(-1)}" was not answered`).not.toBe('holding');
    }
    return { held, notes: [...notes], verdict: (judge as TechJudge | null)?.result().verdict };
  }

  const worlds = ZULRAH_LESSONS.flatMap((lesson) =>
    variationsOf(lesson).map(
      (world, index) => [`${lesson.id}, ${variationName(world) ?? 'its world'}`, lesson, index] as const,
    ),
  );
  it.each(worlds)('passes %s', async (_name, lesson, index) => {
    const { held, verdict } = await guided(lesson, index);
    expect(held.length).toBeGreaterThan(0);
    expect(verdict).toMatchObject({ passed: true });
  });

  // The tile below the tip is as good a start: Guided takes it, and marks a dodge for each stare from there.
  it.each([startAndTail, stepsTogether])('passes $id from the tile below the north-east tip', async (lesson) => {
    const { held, verdict } = await guided(lesson, 0, (prompt) =>
      prompt === zulrah.prompts.run ? walkTo([32, 69]) : undefined,
    );
    expect(held).toEqual(expect.arrayContaining([zulrah.prompts.run, ...zulrah.prompts.tail]));
    expect(verdict).toMatchObject({ passed: true });
  });

  /**
   * The clouds miss the tile beside the tip and the north-west tip too, but the tail cannot be dodged from
   * either: Guided takes the run, says so as it is taken, and asks the learner to move on once they stand
   * there. Every tile is tried in `zulrahAnswers.test.ts`.
   */
  it.each([
    [[33, 69] as Tile],
    [NW_TIP],
  ] as const)('takes a run to %j, says the tail has to be met elsewhere, and has the learner move on in time', async (tile) => {
    const { held, notes, verdict } = await guided(startAndTail, 0, (prompt) =>
      prompt === zulrah.prompts.run ? walkTo(tile) : undefined,
    );
    expect(notes).toContain(MOVE_ON);
    expect(held).toEqual(expect.arrayContaining([MOVE_ON_INSTRUCTION, ...zulrah.prompts.tail]));
    expect(verdict).toMatchObject({ passed: true });
  });

  it('says a learner who walks to the north-west tip is trapped there', async () => {
    const { held, notes, verdict } = await guided(startAndTail, 0, (prompt) =>
      prompt === zulrah.prompts.run ? { kind: 'walk', to: NW_TIP, ctrl: true } : undefined,
    );
    expect(notes).toContain(TRAPPED);
    expect(held).not.toContain(MOVE_ON_INSTRUCTION);
    expect(verdict).toMatchObject({ passed: false, evidence: 'tail slam' });
  });
});
