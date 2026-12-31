// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { GREAT_OLM_KIND } from '../../../../encounters/greatOlm/constants';
import { shownText } from '../../../__tests__/floorLabels';
import { missingTeaching, TECHS } from '../../../catalog';
import type { Tech } from '../../../model';
import { eligibleVariations, resolvedTeaching, variationsOf } from '../../../tech';
import type { OlmWall } from '../binding';
import { olm } from '../binding';
import mageCycle from '../mage-cycle.tech';
import mageRepeat from '../mage-repeat.tech';
import mageSplash from '../mage-splash.tech';
import { CYCLE_ROUTE, CYCLE_STUDY } from '../mageCycle';
import meleeCycle from '../melee-cycle.tech';
import meleeRecover from '../melee-recover.tech';
import meleeSetup from '../melee-setup.tech';
import meleeSpecial from '../melee-special.tech';
import meleeTurn from '../melee-turn.tech';
import {
  cleanSwing,
  FIRST_LAP_TICK,
  LAP,
  LAP_STUDY,
  LAP_TICKS,
  SPECIAL_SPAN,
  SPECIAL_STUDY,
  TURN_SPAN,
  TURN_STUDY,
} from '../meleeCycle';
import { SHADOW_LAPS, STAYED_ACCURATE, STAYED_LONGRANGE } from '../shadowCycle';
import { ORDER_SIGNS } from '../shadowTiles';
import { SHADOW_LESSONS } from './shadowLessons';

/** The course's copy: what it teaches, the methods it offers, and the wall filter. */

const OLM_TECHS = TECHS.filter((lesson) => lesson.situation.encounter === GREAT_OLM_KIND);
const METHODS = OLM_TECHS.filter((lesson) => lesson.purpose === 'method');
const menu = olm.trainingMenu;
/** Every lesson file of this folder, whatever it is called. */
const FILES = Object.values(
  import.meta.glob<Tech>('../*.tech.ts', { eager: true, import: 'default' }) as Record<string, Tech>,
);
const wallsOf = (lesson: Tech) => variationsOf(lesson).map((world) => world.situation.baseline.mechanics.olmSide);

describe('Great Olm teaching', () => {
  it('ships every lesson of the folder with a focus for each world, and a lesson for every topic', () => {
    expect(FILES.length).toBeGreaterThan(0);
    expect(new Set(OLM_TECHS)).toEqual(new Set(FILES));
    for (const lesson of OLM_TECHS) expect(missingTeaching(lesson), lesson.id).toEqual([]);
    // A lesson that goes takes its topic with it, and none is listed under a topic the menu does not explain.
    expect(new Set(OLM_TECHS.map((lesson) => lesson.topic))).toEqual(new Set(Object.keys(menu.topics)));
  });

  it('names the wall of every world where it matters, so the filter keeps the worlds on it', () => {
    const choices = menu.filter?.choices.map((choice) => choice.id) ?? [];
    expect(choices).toEqual(['east', 'west']);
    for (const lesson of OLM_TECHS) {
      const walls = wallsOf(lesson);
      // Where his head acts, his sight and the tiles depend on the wall. A lone mechanic on one wall is the same on both.
      const matters =
        new Set(walls).size > 1 ||
        variationsOf(lesson).some((world) => world.situation.baseline.mechanics.olmAttacks === true);
      expect(
        variationsOf(lesson).map((world) => world.setup),
        lesson.id,
      ).toEqual(walls.map((wall) => (matters ? wall : undefined)));
      for (const choice of choices) {
        expect(eligibleVariations(lesson, { encounter: GREAT_OLM_KIND, key: 'wall', choice }), lesson.id).toEqual(
          matters
            ? { kind: 'filtered', indexes: walls.flatMap((wall, index) => (wall === choice ? [index] : [])) }
            : { kind: 'unfiltered', indexes: walls.map((_, index) => index) },
        );
      }
    }
    // Whichever wall is chosen, there is a method for each hand.
    for (const choice of choices) {
      const hands = METHODS.filter((lesson) => wallsOf(lesson).includes(choice)).map(
        (lesson) => menu.methods![lesson.topic!].target,
      );
      expect(new Set(hands), choice).toEqual(new Set(['Mage hand', 'Melee hand']));
    }
  });

  it('says the splash first where it teaches the way back from one, and why Olm stops', () => {
    // One world a wall, every one a splash, so nothing about it is held back.
    expect(mageSplash.variations?.map(({ name, setup }) => [name, setup])).toEqual([
      ['East wall', 'east'],
      ['West wall', 'west'],
    ]);
    expect(resolvedTeaching(mageSplash, 1)).toEqual(resolvedTeaching(mageSplash, 0));
    const { opening, focus, ending } = resolvedTeaching(mageSplash, 0);
    expect(opening).toMatch(/^Your first spell will splash and do no damage\./);
    expect(opening).toMatch(/Olm stops in the middle/);
    expect(focus).toMatch(/^When Olm stops in the middle, run farther/);
    expect(ending).toMatch(/^Your first spell splashed/);
    expect(mageSplash.about).toMatch(/^Your first spell splashes/);
    // Reading it off his head is for the laps that deal both.
    expect(resolvedTeaching(mageRepeat, 0).focus).toMatch(
      /Olm turns to the mage hand, run back.*he stops in the middle, run farther/,
    );
  });

  it('keeps the way the first cast goes out of the worlds that repeat the lap', () => {
    expect(mageRepeat.variations?.map((variation) => variation.setup)).toEqual(['east', 'east', 'west', 'west']);
    const shown = (index: number) => {
      const { ending: _ending, ...rest } = resolvedTeaching(mageRepeat, index);
      return rest;
    };
    for (const index of [1, 2, 3]) expect(shown(index)).toEqual(shown(0));
    const floors = variationsOf(mageRepeat).map(({ places, placeLabels }) => ({ places, placeLabels }));
    expect(floors[1]).toEqual(floors[0]);
    expect(floors[3]).toEqual(floors[2]);
  });

  it('studies the whole 3:0 cycle with one mark for each cast, the last one the repeat', () => {
    const casts = CYCLE_ROUTE.steps.flatMap((step) => (step.kind === 'cast' ? [step] : []));
    const { marks } = CYCLE_STUDY;
    expect(marks.map((mark) => mark.offset)).toEqual(casts.map((cast) => cast.offset));
    expect(marks.map((mark) => [mark.offset, mark.tag, mark.label])).toEqual([
      [1, 'Cast & run', 'First cast, from the start'],
      [5, 'Cast & run', 'Second cast'],
      [9, 'Cast & run', 'Third cast'],
      [13, 'Repeat', 'Repeat: first cast'],
    ]);
    // Olm turns on the tick of every cast, never attacks: the cast's own mark says so.
    expect(CYCLE_ROUTE.turns.map((turn) => turn.offset)).toEqual(marks.map((mark) => mark.offset));
    for (const mark of marks) {
      expect(mark.by, mark.label).toBeUndefined();
      expect(mark.observation, mark.label).toMatch(/Olm turns/);
    }
    // Each cast's mark names the run after it.
    const runs = CYCLE_ROUTE.steps.flatMap((step) => (step.kind === 'move' ? [step.prompt] : []));
    expect(runs).toEqual([
      'Run to the Second cast tile.',
      'Run back toward the start and cast on the way.',
      'Run back to the start.',
    ]);
    runs.forEach((run, index) => {
      expect(marks[index].observation).toContain(run);
    });
    expect(CYCLE_STUDY.lengthTicks).toBe(casts[3].offset - casts[0].offset);
    expect(marks.map((mark) => mark.repeat === true)).toEqual([false, false, false, true]);
    expect(mageCycle.study).toBe(CYCLE_STUDY);
  });

  it('studies the whole 4:1 lap on its swings and Olm attack, and each half its own part', () => {
    expect(LAP_STUDY.lengthTicks).toBe(LAP_TICKS);
    expect(LAP_STUDY.marks.map((mark) => [mark.offset, mark.tag, mark.label])).toEqual([
      [1, 'Swing', 'Swing from the start'],
      [4, 'Olm attacks', 'Olm attacks'],
      [5, 'Swing', 'First swing after Olm attacks'],
      [9, 'Swing & run', 'Second swing: run now'],
      [13, 'Swing', 'Swing on the way back'],
      [17, 'Repeat', 'Repeat: swing from the start'],
    ]);
    // The swings are the clean route's, lap after lap; Olm's attack is the lap's one, and the only mark of his.
    const swings = LAP_STUDY.marks.filter((mark) => mark.by === undefined);
    expect(swings).toHaveLength(5);
    for (const mark of swings) expect(cleanSwing(FIRST_LAP_TICK + mark.offset), mark.label).toBe(true);
    expect(LAP_STUDY.marks.filter((mark) => mark.by === 'opponent').map((mark) => mark.offset)).toEqual([
      LAP.olmAttack,
    ]);
    // The repeat is the first swing again, a whole lap later.
    expect(LAP_STUDY.marks.filter((mark) => mark.repeat).map((mark) => mark.offset)).toEqual([
      LAP_STUDY.marks[0].offset + LAP_TICKS,
    ]);
    expect(meleeCycle.study).toBe(LAP_STUDY);

    expect(meleeTurn.study).toBe(TURN_STUDY);
    expect(TURN_STUDY.marks).toBe(LAP_STUDY.marks);
    expect(TURN_STUDY.clipStartOffset).toBe(TURN_SPAN.from);
    const about = (study: typeof TURN_STUDY) => study.emphasis?.map((index) => study.marks[index].label);
    expect(about(TURN_STUDY)).toEqual(['First swing after Olm attacks', 'Second swing: run now']);

    // The other half opens at the end of one lap and goes on into the lap studied.
    expect(meleeSpecial.study).toBe(SPECIAL_STUDY);
    expect(SPECIAL_STUDY.marks).toBe(LAP_STUDY.marks);
    expect(SPECIAL_STUDY.clipStartOffset).toBe(SPECIAL_SPAN.from - LAP_TICKS);
    expect(about(SPECIAL_STUDY)).toEqual(['Swing from the start']);
    expect(meleeSetup.study).toBeUndefined();
  });

  it('teaches the 4:1 lap whole, then until the hand falls, then the way back into it, its two halves on no list', () => {
    const steps = [meleeCycle, meleeSetup, meleeRecover];
    expect(new Set(METHODS.filter(({ topic }) => topic === '4:1 melee hand'))).toEqual(new Set(steps));
    expect(steps.map(({ title, buildsOn }) => [title, buildsOn])).toEqual([
      ['Run the full melee cycle', undefined],
      ['Keep swinging until the hand falls', meleeCycle.id],
      ['Get back into the cycle', meleeSetup.id],
    ]);
    expect([meleeTurn, meleeSpecial].map(({ practiceFor }) => practiceFor)).toEqual([meleeCycle.id, meleeCycle.id]);
    // Each ends on the swing the other opens on or first asks for.
    expect(SPECIAL_SPAN.from).toBe(TURN_SPAN.through);
    expect(SPECIAL_SPAN.through).toBe(LAP_TICKS + LAP.thumbAttack);
    const halves = [
      { lesson: meleeTurn, from: TURN_SPAN.from },
      { lesson: meleeSpecial, from: SPECIAL_SPAN.from },
    ];
    for (const [index, lap] of variationsOf(meleeCycle).entries()) {
      // Between them the learner makes every click of the lap, on its ticks, and only the one they share twice.
      const made = halves.flatMap(({ lesson, from }) =>
        variationsOf(lesson)[index].sections[0].example.map(({ beforeOffset, input }) => ({
          offset: (from + beforeOffset) % LAP_TICKS,
          input,
        })),
      );
      const whole = lap.sections[0].example.map(({ beforeOffset, input }) => ({ offset: beforeOffset, input }));
      expect(made).toHaveLength(whole.length + 1);
      for (const click of made) expect(whole).toContainEqual(click);
      expect(new Set(made.map(({ offset }) => offset))).toEqual(new Set(whole.map(({ offset }) => offset)));
    }
    // Every check of the lap sends its miss to one of them, and both are sent to.
    const sentTo = meleeCycle.sections[0].goal.expect.map((check) => check.practicedIn);
    expect(new Set(sentTo)).toEqual(new Set(halves.map(({ lesson }) => lesson.id)));
  });
});

describe('the 5-tick mage hand, as its lessons say it', () => {
  const rows = { west: '12:0 mage hand', east: '8:1 mage hand' } as const;
  const allOn = (wall: OlmWall) => SHADOW_LESSONS.filter((world) => world.setup === wall);
  const stepsOn = (wall: OlmWall) => allOn(wall).filter((world) => world.practiceFor === undefined);
  const said = (world: Tech) => shownText({ teaching: world.teaching, sections: world.sections });

  it('is a row for each wall, whose steps are on that wall alone and end on its whole lap', () => {
    for (const wall of ['west', 'east'] as const) {
      const steps = stepsOn(wall);
      expect(steps.map(({ title }) => title)).toEqual(['Start the cycle', 'Run the full cycle']);
      expect(steps.map(({ buildsOn }) => buildsOn)).toEqual([undefined, steps[0].id]);
      for (const world of allOn(wall)) {
        const lesson = OLM_TECHS.find(({ id }) => id === world.id)!;
        expect(world.topic, world.id).toBe(rows[wall]);
        // The rest is separate practice for the lap, on no list.
        if (!steps.includes(world)) expect(world.practiceFor, world.id).toBe(steps[1].id);
        const onWall = (choice: string) =>
          eligibleVariations(lesson, { encounter: GREAT_OLM_KIND, key: 'wall', choice });
        expect(onWall(wall)).toEqual({ kind: 'filtered', indexes: [0] });
        // The other wall leaves it out, never plays it there.
        expect(onWall(wall === 'west' ? 'east' : 'west')).toEqual({ kind: 'filtered', indexes: [] });
      }
      const { pattern, fullCycleTechId, where } = menu.methods![rows[wall]];
      expect(fullCycleTechId).toBe(steps[steps.length - 1].id);
      expect(where).toBe(wall === 'west' ? 'West wall' : 'East wall');
      // The count is the lap's own: its casts from one Longrange cast to the next, and the attack it lets through.
      const { steps: lap, attack } = SHADOW_LAPS[wall];
      expect([pattern!.player, pattern!.opponent]).toEqual([
        lap.filter((step) => step.kind === 'cast' && step.offset > 0).length,
        attack === null ? 0 : 1,
      ]);
    }
  });

  it('leaves the sign and its meanings to the key, and explains what starts each part', () => {
    for (const wall of ['west', 'east'] as const) {
      const [start, full] = stepsOn(wall);
      expect(start.teaching!.opening).toContain('casts every 5 ticks. Olm turns or attacks every 4');
      expect(start.teaching!.focus).toContain('switch back to Accurate');
      // Which casts drag the learner on purpose, once, in the lap; and that the marker past the middle is a guide, once.
      const drags =
        wall === 'west'
          ? 'PULL and the casts from tiles 2, 3 and 1 drag you in.'
          : 'Only TANK and the cast from tile 1 drag you in.';
      expect(full.teaching!.focus).toContain(`${drags} Make the other casts as you run.`);
      expect(start.teaching!.opening).toContain('Anywhere past the middle works, not just the marked tile.');
      for (const world of allOn(wall)) {
        const others = said(world).filter((text) => text.includes('Anywhere past the middle'));
        expect(others, world.id).toHaveLength(world === start ? 1 : 0);
        for (const text of said(world)) expect(text, world.id).not.toMatch(/mage side|Mage Mid/i);
      }
      expect(full.lap!.parts.map(({ label }) => label).join(' - ')).toBe(ORDER_SIGNS[wall].text);
      for (const world of [start, full]) {
        const introduction = `${world.teaching!.opening} ${world.teaching!.focus}`;
        expect(introduction).not.toMatch(/sign by the mage hand/);
        for (const { meaning } of world.lap!.parts) {
          expect(meaning).not.toBe('');
          expect(introduction).not.toContain(meaning);
        }
      }
      for (const world of allOn(wall)) {
        for (const text of said(world)) expect(text, world.id).not.toMatch(/order of your casts/);
      }
    }
  });

  it('says drag for the movement, and pull only as the word on the sign', () => {
    for (const lesson of OLM_TECHS) {
      for (const text of shownText({ title: lesson.title, teaching: lesson.teaching, sections: lesson.sections })) {
        expect(text, lesson.id).not.toMatch(/\b(?:pull|Pull)/);
      }
    }
    for (const reason of [STAYED_ACCURATE, STAYED_LONGRANGE]) expect(reason).toMatch(/\bdrag/);
  });

  it('says what the thrall is for, and says TANK is coming before he attacks', () => {
    // Once a method, in the lesson that has LR.
    for (const wall of ['west', 'east'] as const) {
      const [start, ...others] = allOn(wall);
      expect(start.teaching!.ending).toMatch(
        wall === 'west'
          ? /Keep your mage thrall out\. .* On every other cycle, only your thrall/
          : /mage thrall out, so .* splashes/,
      );
      for (const world of others) for (const text of said(world)) expect(text, world.id).not.toMatch(/thrall/);
    }
    // In every lesson that lets him attack, and in no other.
    const warned = SHADOW_LESSONS.filter((world) =>
      said(world).some((text) => text.includes('attacks once after this')),
    );
    expect(warned.map(({ id }) => id)).toEqual(['olm-shadow-east-start', 'olm-shadow-east-lap']);
  });
});

describe('the way back into the 4:1 lap, as its lessons say it', () => {
  const LESSONS = [meleeCycle, meleeSetup, meleeRecover, meleeTurn, meleeSpecial];
  it('uses the words the lap check does, and none of our own', () => {
    for (const lesson of LESSONS) {
      for (const world of variationsOf(lesson)) {
        const text = shownText({ ...lesson, ...world }).join(' ');
        expect(text, lesson.id).not.toMatch(/at the hand|watch olm|\blaps?\b|in step\b(?! with him)/i);
      }
    }
    for (const lesson of [meleeCycle, meleeRecover]) {
      expect(resolvedTeaching(lesson, 0).opening).toMatch(/^In a good cycle, Olm hits you once\./);
    }
    expect(meleeRecover.teaching!.focus).toMatch(/^If he hits you twice, skip a hit to get back in\./);
  });

  it('names the short lap once', () => {
    const texts = variationsOf(meleeRecover).flatMap((world) => shownText({ ...meleeRecover, ...world }));
    expect(new Set(texts.filter((text) => text.includes('3:1'))).size).toBe(1);
  });
});

describe('Great Olm methods and notation', () => {
  it('leads each method with its hand and translates its count', () => {
    expect(
      Object.entries(menu.methods ?? {}).map(([topic, details]) => [
        topic,
        details.target,
        details.weapon,
        details.speedTicks,
        details.pattern?.player,
        details.pattern?.opponent,
        details.fullCycleTechId,
      ]),
    ).toEqual([
      ['3:0 mage hand', 'Mage hand', 'Sanguinesti staff', 4, 3, 0, mageCycle.id],
      ['4:1 melee hand', 'Melee hand', 'Dragon hunter lance', 4, 4, 1, meleeCycle.id],
      ['12:0 mage hand', 'Mage hand', 'Shadow', 5, 12, 0, 'olm-shadow-west-lap'],
      ['8:1 mage hand', 'Mage hand', 'Shadow', 5, 8, 1, 'olm-shadow-east-lap'],
    ]);
  });

  it('starts a newcomer on the first step of the first method, and offers each hand before the 5-tick laps', () => {
    const listed = Object.keys(menu.topics).filter((topic) => topic in menu.methods!);
    expect(listed).toEqual(Object.keys(menu.methods!));
    const speeds = listed.map((topic) => menu.methods![topic].speedTicks!);
    expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
    const start = METHODS.find((lesson) => lesson.id === menu.startHere?.techId);
    expect(start).toMatchObject({ topic: listed[0] });
    expect(start?.buildsOn).toBeUndefined();
  });

  it('names no count but those it teaches', () => {
    const copy = JSON.stringify(menu);
    expect(new Set(copy.match(/\d+:\d+/g))).toEqual(new Set(['3:0', '12:0', '8:1', '4:1']));
    expect(copy).not.toMatch(/head phase/i);
  });

  it('lists the timing of a turn first, then its other exercises by group', () => {
    const topics = Object.keys(menu.topics);
    const drills = OLM_TECHS.filter((lesson) => lesson.purpose === 'drill' && lesson.practiceFor === undefined).sort(
      (a, b) => topics.indexOf(a.topic!) - topics.indexOf(b.topic!),
    );
    expect(drills.map((lesson) => [lesson.exerciseGroup, lesson.title])).toEqual([
      [undefined, 'Move as Olm turns'],
      ['Start again after a mistake', 'Restart the mage cycle'],
      ['Handle a special', "Block Olm's Prayer Spheres"],
      ['Handle a special', 'Dodge Crystal Burst'],
      ['Handle a special', 'Avoid the teleport and restart the cycle'],
      ['Handle a special', 'Step out of acid between swings'],
      ['Handle a special', 'Skip or escape a Flame Wall'],
    ]);
  });

  it('is the menu of every lesson in the course', () => {
    for (const lesson of OLM_TECHS) {
      expect(lesson.situation.trainingMenu, lesson.id).toBe(menu);
    }
  });
});
