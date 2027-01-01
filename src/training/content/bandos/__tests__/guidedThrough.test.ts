// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { placesOf } from '../../../__tests__/floorLabels';
import { asPlayed } from '../../../__tests__/lessonFixtures';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { TrainingDriver } from '../../../driver';
import { practicesOpenEnded } from '../../../judge';
import type { BeatContext, Sample, TakeInput, Tech } from '../../../model';
import { TrainingSession } from '../../../session';
import type { TrainingSessionView } from '../../../sessionView';
import { sectionCycles, variationName, variationsOf, walkTo } from '../../../tech';
import { GRAARDOR, SHOOT } from '../binding';
import { APPEARS_ON, lapGuidance } from '../doorAltar';
import { RUN_ON } from '../fightAhead';

/**
 * Every Graardor lesson in Guided, each world, played as a learner who answers each hold with what it
 * asks and makes no other input: the example's own click, else the marked tile. Following the guidance
 * is enough: no miss is said and no decision is given up on, through the run's end or, for open-ended
 * practice, its authored cycles. The door-altar and Shadow 5:0 methods are also played on to Graardor's death.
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

const LESSONS = TECHS.filter((tech) => tech.situation.encounter === 'bandos');

/**
 * Guided in world `index` of `lesson`. Open-ended practice is played through its authored cycles unless
 * `toTheEnd`, which plays on until the fight ends it. `answer` gives the learner's own click for a hold's
 * step instead of what it asks, where it returns one.
 */
async function playGuided(
  lesson: Tech,
  index = 0,
  options: {
    readonly toTheEnd?: boolean;
    readonly answer?: (step: { readonly text: string }, tick: number) => TakeInput | undefined;
  } = {},
) {
  const world = variationsOf(lesson)[index];
  const host = new FakeHost(engineFor(lesson, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  const view = () => session.getSnapshot();
  const last = world.sections[world.sections.length - 1];
  const pastAuthored = () =>
    options.toTheEnd !== true &&
    practicesOpenEnded(world) &&
    view().cycle?.sectionId === last.id &&
    view().cycle!.number > sectionCycles(last);
  let holds = 0;
  /** Each hold's prompt, with the tick it held on and where the learner stood. */
  const prompts: string[] = [];
  await host.settle();
  session.start();
  for (;;) {
    host.tickUntil(() => view().phase === 'holding' || view().guided?.state === 'done' || pastAuthored(), 2000);
    if (view().guided?.state === 'done' || pastAuthored()) return { views, holds, host, view, prompts };
    const hold = view().guided!.hold!;
    holds += 1;
    const [x, y] = host.engine.getState().playerPosition;
    prompts.push(`${hold.tick} ${hold.prompt} [${x},${y}]`);
    const example = world.sections.find((section) => section.id === hold.sectionId)!.example;
    for (const step of hold.steps) {
      if (view().phase !== 'holding' || step.done) continue;
      const own = options.answer?.(step, hold.tick);
      if (own !== undefined) {
        host.learner(own);
        continue;
      }
      // The example's input for this decision; one Guided held later than the example, by its prompt.
      const authored =
        example.find((input) => input.beforeOffset === hold.offset && input.decision === step.text) ??
        example.find((input) => input.decision === step.text);
      if (authored !== undefined) host.learner(asPlayed(authored.input));
      const mark = view().stepMarks?.[0];
      if (view().phase === 'holding' && mark !== undefined) host.learner(walkTo(mark.step));
    }
    expect(view().phase, `the hold on ${hold.tick} (${hold.prompt}) was never answered`).not.toBe('holding');
  }
}

describe('Guided, answering only what each hold asks', () => {
  it('covers every Graardor lesson', () => {
    expect(LESSONS.map((lesson) => lesson.id)).toEqual(
      expect.arrayContaining([
        'bandos-door-altar',
        'bandos-door-altar-lap',
        'bandos-offtick-prayers',
        'bandos-run-under',
        'bandos-sergeants',
        'bandos-shadow',
        'bandos-shadow-lap',
      ]),
    );
  });

  for (const lesson of LESSONS) {
    for (const [index, world] of variationsOf(lesson).entries()) {
      it.skipIf(!WITH_ITEM_STATS)(
        `${lesson.id}, ${variationName(world) ?? 'its world'}: plays its authored cycles with no miss`,
        async () => {
          const { views, holds } = await playGuided(lesson, index);
          const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
          expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
          if (!practicesOpenEnded(lesson)) {
            expect(views.at(-1)!.guided).toMatchObject({ state: 'done', playedThrough: true });
          }
          expect(holds).toBeGreaterThan(0);
        },
      );
    }
  }

  it.skipIf(!WITH_ITEM_STATS).each(['bandos-door-altar', 'bandos-shadow'])(
    "%s: leaves the fight with the sergeants in the learner's hands once Graardor is dead",
    async (id) => {
      const lesson = LESSONS.find((each) => each.id === id)!;
      const { host, view, views } = await playGuided(lesson, 0, { toTheEnd: true });
      const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
      expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
      expect(view()).toMatchObject({ phase: 'live', ending: 'Graardor is dead. The sergeants are still fighting.' });
      const sergeant = 'bandos-grimspike';
      // Well past any pause: not set up again, not held, and their own clicks still land.
      host.elapse(10_000);
      await host.settle();
      expect(host.prepares).toBe(1);
      expect(host.clock).toBe('running');
      expect(host.input).toBe('allowed');
      const from = host.engine.currentTick;
      host.learner({ kind: 'action', action: { type: 'attackTarget', targetId: sergeant } });
      expect(host.ticks(3)).toBe(3);
      expect(host.appliedLog.at(-1)).toMatchObject({ beforeTick: from + 1 });
      expect(host.engine.getState().attackTarget).toBe(sergeant);
      expect(view()).toMatchObject({ phase: 'live', mode: 'guided', guided: { state: 'done', playedThrough: true } });
      expect(view().actions.restart).toBe(true);
    },
  );
});

describe('the Shadow 5:0 lessons start on tile 1', () => {
  const SHADOW_LESSONS = ['bandos-shadow-lap', 'bandos-shadow'];
  const TILE_1 = [56, 54];
  const TILE_5 = [59, 48];

  it('marks the five attack tiles by what the player does there, and no other tile', () => {
    for (const id of SHADOW_LESSONS) {
      const lesson = LESSONS.find((each) => each.id === id)!;
      expect(placesOf(lesson).places, id).toEqual([TILE_1, [49, 51], [54, 44], [51, 40], TILE_5]);
      expect(placesOf(lesson).placeLabels, id).toEqual([
        'Start',
        'Second attack',
        'Third attack',
        'Fourth attack',
        'Fifth attack',
      ]);
    }
  });

  for (const id of SHADOW_LESSONS) {
    it.skipIf(!WITH_ITEM_STATS)(
      `${id}: Watch shows the player on tile 1, the fish on tile 5, and the first attack from tile 1 as he appears`,
      async () => {
        const lesson = LESSONS.find((each) => each.id === id)!;
        const host = new FakeHost(engineFor(lesson, itemStats));
        const session = new TrainingSession<FakeFrame>(lesson, host, 'watch');
        await host.settle();
        const state = () => host.engine.getState();
        const where = () => [state().playerPosition[0], state().playerPosition[1]];
        // The first frame Watch shows: the fight as the seek left it.
        expect(where()).toEqual(TILE_1);
        expect(state().groundItems.map((item) => [item.position[0], item.position[1]])).toEqual([TILE_5]);
        // The example the session shows, from its first frame.
        const track = session.getExampleTrack()!;
        expect(track.frames[0].tile).toEqual(TILE_1);
        let attack: { tick: number; tile: number[] } | null = null;
        host.tickUntil(() => {
          const attacked = host.engine
            .getLastTickEvents()
            .some(
              (event) => event.type === 'attack_started' && event.sourceId === 'player' && event.targetId === GRAARDOR,
            );
          if (attacked) attack = { tick: host.engine.currentTick, tile: where() };
          return attack !== null;
        }, 40);
        expect(attack).toEqual({ tick: APPEARS_ON + 1, tile: TILE_1 });
        const shown = session.getExampleTrack()!;
        const frame = shown.frames.find((each) => each.tick === APPEARS_ON + 1)!;
        expect(frame.tile).toEqual(TILE_1);
      },
    );
  }

  it.skipIf(!WITH_ITEM_STATS)(
    'bandos-shadow-lap: Guided holds each decision of the lap once, the run under him included',
    async () => {
      const lesson = LESSONS.find((each) => each.id === 'bandos-shadow-lap')!;
      const { views, prompts } = await playGuided(lesson);
      expect(prompts).toEqual([
        '10 Attack Graardor. [56,54]',
        `11 ${RUN_ON} [56,54]`,
        '15 Attack Graardor. [49,51]',
        `16 ${RUN_ON} [49,51]`,
        '20 Attack Graardor. [54,44]',
        '21 Step southeast to draw Graardor over. [54,44]',
        '22 Now step southwest, and keep drawing him over. [56,42]',
        `23 ${RUN_ON} [55,41]`,
        '25 Attack Graardor. [51,40]',
        '26 Click the anglerfish. [51,40]',
        '30 Attack Graardor. [59,48]',
        `31 ${RUN_ON} [59,48]`,
        `34 ${RUN_ON} [57,53]`,
        '35 Attack Graardor. [56,54]',
      ]);
      const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
      expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
      expect(views.at(-1)!.guided).toMatchObject({ state: 'done', playedThrough: true });
    },
  );
});

describe('Guided on the Shadow 5:0 detour', () => {
  it.skipIf(!WITH_ITEM_STATS)(
    'bandos-shadow-lap: takes a click straight onto the detour tile, asks for no second step, and the lap passes',
    async () => {
      const lesson = LESSONS.find((each) => each.id === 'bandos-shadow-lap')!;
      // Graardor appears on 10: the step southeast is held on 21, the step southwest would be on 22.
      const { views, prompts } = await playGuided(lesson, 0, {
        answer: (step) => (step.text === 'Step southeast to draw Graardor over.' ? walkTo([55, 41]) : undefined),
      });
      expect(prompts).toContain('21 Step southeast to draw Graardor over. [54,44]');
      expect(prompts.some((prompt) => prompt.includes('step southwest'))).toBe(false);
      // On the detour tile two ticks after the attack, then the fourth tile, its attack, the Take, the fifth.
      expect(prompts).toEqual(
        expect.arrayContaining([
          `23 ${RUN_ON} [55,41]`,
          '25 Attack Graardor. [51,40]',
          '26 Click the anglerfish. [51,40]',
          '30 Attack Graardor. [59,48]',
        ]),
      );
      // No miss is said: the judge's checks all hold.
      const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
      expect(notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
      expect(views.at(-1)!.guided).toMatchObject({ state: 'done', playedThrough: true });
    },
  );
});

describe("Guided's say on an attack an equip called off", () => {
  const OCCULT_NECKLACE = 12002;

  /** Run-under's fight to Graardor's appearance, then the shot clicked and the necklace worn on the same tick. */
  function shotThenEquip(): Sample {
    const lesson = TECHS.find((each) => each.id === 'bandos-run-under')!;
    const driver = new TrainingDriver(plainEngineFor(lesson, itemStats));
    let sample = driver.applySituation(lesson).sample;
    while (sample.tick < APPEARS_ON) sample = driver.advance()!;
    const necklace = sample.state.inventory.findIndex((slot) => slot?.id === OCCULT_NECKLACE);
    driver.apply(SHOOT);
    driver.apply({
      kind: 'action',
      action: { type: 'equipFromInventory', inventoryIndex: necklace, itemId: OCCULT_NECKLACE, slot: 'amulet' },
    });
    return driver.advance()!;
  }

  it.skipIf(!WITH_ITEM_STATS)('still asks for the shot: the target is kept, but the attack is not on', () => {
    const sample = shotThenEquip();
    expect(sample.state.attackTarget).toBe(GRAARDOR);
    expect(sample.attacking).toBe(false);
    const beat: BeatContext = {
      sectionId: 'crossing',
      cycle: 1,
      offset: 5,
      sample,
      input: { beforeOffset: 5, input: SHOOT },
      resolved: SHOOT,
      variation: null,
    };
    expect(lapGuidance('crossing').applies?.(beat)).toBeUndefined();
    // While the attack is on, it is already answered.
    expect(lapGuidance('crossing').applies?.({ ...beat, sample: { ...sample, attacking: true } })).toMatchObject({
      kind: 'satisfied',
    });
  });
});
