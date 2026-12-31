// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseEncounterKind, ENCOUNTER_CATALOG, isEncounterListed } from '../../encounters/catalog';
import { encounterRegistry } from '../../encounters/registry';
import { TECHS } from '../../training/catalog';
import type { MethodDetails, SetupFilter } from '../../training/model';
import {
  loadAllTechProgress,
  loadPracticePath,
  recordPracticeStart,
  recordSoloVerdict,
  type TechProgress,
} from '../../training/progress';
import { practiceRefsOf, type TechListing } from '../../training/sessionView';
import { TutorialPickerModal } from '../TutorialPickerModal';
import {
  hasTrainingForEncounter,
  lastMiss,
  nextStep,
  practicePathOf,
  practiceReturn,
  trainingCourseForEncounterKind,
  trainingFights,
  trainingIndex,
} from '../trainingCourses';

/** An unlisted encounter's lessons wait, unlisted with it, until it is released. */
const LISTED_TECHS = TECHS.filter((tech) => isEncounterListed(tech.situation.encounter));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('the Training picker’s courses', () => {
  it('lists just the listed fights with lessons, once each in the Encounters order', () => {
    const trained = new Set(LISTED_TECHS.map((t) => baseEncounterKind(t.situation.encounter)));
    const fights = trainingFights();
    expect(fights.map((f) => f.id)).toEqual(encounterRegistry.getRegisteredKinds().filter((k) => trained.has(k)));
    expect(new Set(fights.map((f) => f.id))).toEqual(trained);
    for (const f of fights) expect(f.title).not.toBe('');
  });
  it('opens a variant on its owning fight, without listing the variant as another fight', () => {
    const yama = trainingCourseForEncounterKind('yama_p3');
    expect(yama?.title).toBe('Yama');
    for (const variant of encounterRegistry.getDescriptor('yama_p3')!.variants!) {
      expect(trainingCourseForEncounterKind(variant.encounterKind)).toBe(yama);
      // The “No Contract” row enters the base kind itself; only distinct contracts must be absent.
      if (variant.encounterKind !== yama?.id)
        expect(trainingFights().find((f) => f.id === variant.encounterKind)).toBeUndefined();
    }
    expect(trainingCourseForEncounterKind('lobby')).toBeUndefined();
    expect(trainingCourseForEncounterKind(null)).toBeUndefined();
  });
  // Duke's lesson was retired: a registered, playable fight with no lesson has no course and no Train action.
  it('gives a fight with no shipped lesson no course', () => {
    expect(encounterRegistry.getRegisteredKinds()).toContain('duke');
    expect(TECHS.filter((t) => baseEncounterKind(t.situation.encounter) === 'duke')).toEqual([]);
    expect(hasTrainingForEncounter('duke')).toBe(false);
    expect(trainingCourseForEncounterKind('duke')).toBeUndefined();
    expect(trainingFights().map((f) => f.id)).not.toContain('duke');
  });
  it('keeps separate practice off every list, path and step, and sends it back to its lesson', () => {
    const separate = LISTED_TECHS.filter((tech) => tech.practiceFor !== undefined);
    expect(separate.length).toBeGreaterThan(0);
    for (const tech of separate) {
      const course = trainingCourseForEncounterKind(tech.situation.encounter)!;
      const lessons = course.lessons();
      expect(lessons.map(({ id }) => id)).not.toContain(tech.id);
      const index = trainingIndex(lessons, course.topicOrder);
      // Started, it leaves the stored path alone; played clean, it offers the lesson it is for.
      expect(practicePathOf(index, tech.id)).toBeNull();
      expect(practiceReturn(index, new Map(), tech)).toMatchObject({ techId: tech.practiceFor, revisit: false });
      // Passing it is no attempt at that lesson.
      recordSoloVerdict({ techId: tech.id, goalVersion: tech.goalVersion, passed: true });
      const progress = loadAllTechProgress(new Map(LISTED_TECHS.map((each) => [each.id, each.goalVersion])));
      expect(practiceReturn(index, progress, tech)).toMatchObject({ techId: tech.practiceFor, revisit: false });
      const main = LISTED_TECHS.find(({ id }) => id === tech.practiceFor)!;
      expect(practiceReturn(index, progress, main)).toBeNull();
    }
  });
  it('gives a course the intro its lessons share, and none when they differ', () => {
    for (const fight of trainingFights()) {
      const intros = new Set(
        LISTED_TECHS.filter((t) => baseEncounterKind(t.situation.encounter) === fight.id).map(
          (t) => t.situation.trainingMenu?.intro,
        ),
      );
      expect(fight.intro, fight.id).toBe(intros.size === 1 ? [...intros][0] : undefined);
    }
  });
  it('puts every listed Tech in exactly one fight, without reading another fight’s lessons', () => {
    const ids = trainingFights().flatMap((f) => f.lessons().map((t) => t.id));
    expect(ids.sort()).toEqual(
      LISTED_TECHS.filter((t) => t.practiceFor === undefined)
        .map((t) => t.id)
        .sort(),
    );
    for (const tech of LISTED_TECHS.filter((t) => t.practiceFor === undefined)) {
      expect(hasTrainingForEncounter(tech.situation.encounter)).toBe(true);
      expect(
        trainingCourseForEncounterKind(tech.situation.encounter)
          ?.lessons()
          .some((t) => t.id === tech.id),
      ).toBe(true);
    }
  });
  // Relative order and grouping only: other lessons may join either method (exhaustive index shapes
  // are pinned on synthetic listings below).
  it('lists Graardor’s door-altar method before his sergeants, each lesson under its own method, in build order', () => {
    const course = trainingCourseForEncounterKind('bandos')!;
    const index = trainingIndex(course.lessons(), course.topicOrder);
    const topics = index.methods.map((m) => m.topic);
    expect(topics.indexOf('Door-altar')).toBeGreaterThanOrEqual(0);
    expect(topics.indexOf('Door-altar')).toBeLessThan(topics.indexOf('Sergeants'));
    const steps = (topic: string) => index.methods.find((m) => m.topic === topic)!.steps.map((t) => t.id);
    const doorAltar = steps('Door-altar');
    const built = ['bandos-run-under', 'bandos-door-altar-lap', 'bandos-door-altar'];
    expect(built.map((id) => doorAltar.indexOf(id))).toEqual(
      [...built.map((id) => doorAltar.indexOf(id))].sort((a, b) => a - b),
    );
    for (const id of built) expect(doorAltar).toContain(id);
    expect(steps('Sergeants')).toContain('bandos-sergeants');
    expect(index.methods.find((m) => m.topic === 'Door-altar')!.payoff).toMatch(/\S/);
    expect(index.suggested?.id).toBe('bandos-run-under');
  });
  it('goes on from the lesson that took a retired one in, for progress stored before it was', () => {
    const course = trainingCourseForEncounterKind('bandos')!;
    const index = trainingIndex(course.lessons(), course.topicOrder);
    const versions = new Map(TECHS.map((tech) => [tech.id, tech.goalVersion]));
    const missed = { goalVersion: 1, attempts: 3, successes: 0, lastResult: { outcome: 'miss', reason: 'Too late.' } };
    const passed = { goalVersion: 1, attempts: 4, successes: 2, lastResult: { outcome: 'clean' } };
    /** What an older build wrote: every entry under goal version 1, the path on its first Shadow lesson. */
    const store = (techs: object) =>
      localStorage.setItem(
        'osrs-training-progress',
        JSON.stringify({ version: 1, techs, path: { courseId: 'bandos', rootTechId: 'bandos-shadow-crossing' } }),
      );
    for (const techs of [
      { 'bandos-shadow-crossing': missed },
      { 'bandos-shadow-crossing': passed, 'bandos-shadow-lap': missed },
      { 'bandos-shadow-crossing': passed, 'bandos-shadow-lap': passed, 'bandos-shadow': passed },
    ]) {
      store(techs);
      const progress = loadAllTechProgress(versions);
      // The attempts were made under the old checks: the lap that took its place is a new step.
      expect(nextStep(index, progress, loadPracticePath())).toEqual({
        techId: 'bandos-shadow-lap',
        title: TECHS.find((tech) => tech.id === 'bandos-shadow-lap')!.title,
        courseId: 'bandos',
        revisit: false,
      });
      expect(lastMiss(index, progress, loadPracticePath())).toBeNull();
    }
    // From there the path goes on as any other.
    recordSoloVerdict({ techId: 'bandos-shadow-lap', goalVersion: 2, passed: true });
    expect(nextStep(index, loadAllTechProgress(versions), loadPracticePath())?.techId).toBe('bandos-shadow');
  });
  it('offers no course or Train action for an unlisted encounter', () => {
    for (const entry of ENCOUNTER_CATALOG.filter((candidate) => candidate.unlisted)) {
      for (const kind of [entry.kind, ...entry.variantKinds]) {
        expect(hasTrainingForEncounter(kind), kind).toBe(false);
        expect(trainingCourseForEncounterKind(kind), kind).toBeUndefined();
      }
    }
  });
});

describe('a fight page’s index', () => {
  /** Display data only: a listing as `listTechs` gives it. */
  function listing(
    id: string,
    purpose: TechListing['purpose'],
    { topic = null, buildsOn = null, encounter = 'fight', attempts = 0, alternatives, listHeading } = {} as {
      topic?: string | null;
      buildsOn?: string | null;
      encounter?: string;
      attempts?: number;
      alternatives?: readonly string[];
      listHeading?: string;
    },
  ): TechListing {
    return {
      id,
      encounter,
      title: id,
      unit: 'attempt',
      progress: attempts ? { goalVersion: 1, attempts, successes: 0 } : null,
      purpose,
      drillRepeats: true,
      topic,
      topicInfo: topic
        ? {
            payoff: `Why ${topic}.`,
            ...(alternatives && { alternatives }),
            ...(listHeading && { listHeading }),
          }
        : null,
      about: null,
      buildsOn,
    };
  }
  const ids = (techs: readonly TechListing[]) => techs.map((t) => t.id);
  /** Every listing on the page, wherever it is listed. */
  const listed = (index: ReturnType<typeof trainingIndex>) => [
    ...index.path,
    ...index.fights,
    ...index.methods.flatMap((m) => m.steps),
    ...[...index.topics.values()].flat(),
  ];

  it('lists each method of a kind and topic as its own path, in the binding’s order, steps in buildsOn order', () => {
    const techs = [
      listing('lap-3', 'method', { topic: 'Lap', buildsOn: 'lap-2' }),
      listing('cycle-2', 'method', { topic: 'Cycle', buildsOn: 'cycle-1' }),
      listing('intro-2', 'learn', { buildsOn: 'intro-1' }),
      // A first step may build on the introductory path without joining it, or its numbering.
      listing('lap-1', 'method', { topic: 'Lap', buildsOn: 'intro-2' }),
      listing('whole', 'fight'),
      listing('cycle-1', 'method', { topic: 'Cycle' }),
      listing('intro-1', 'learn'),
      listing('lap-2', 'method', { topic: 'Lap', buildsOn: 'lap-1' }),
      listing('solo', 'method', { topic: 'Solo' }),
      // A drill sharing a method's topic is not one of its steps, even when it builds on one.
      listing('lap-drill', 'drill', { topic: 'Lap', buildsOn: 'lap-1' }),
      listing('loose', null),
    ];
    const index = trainingIndex(techs, ['Lap', 'Pairs', 'Cycle']);
    expect(ids(index.path)).toEqual(['intro-1', 'intro-2']);
    expect(ids(index.fights)).toEqual(['whole']);
    expect(index.methods.map((m) => ({ ...m, steps: ids(m.steps), next: m.next?.id }))).toEqual([
      {
        key: 'fight:Lap',
        encounter: 'fight',
        topic: 'Lap',
        payoff: 'Why Lap.',
        steps: ['lap-1', 'lap-2', 'lap-3'],
        next: 'lap-1',
      },
      {
        key: 'fight:Cycle',
        encounter: 'fight',
        topic: 'Cycle',
        payoff: 'Why Cycle.',
        steps: ['cycle-1', 'cycle-2'],
        next: 'cycle-1',
      },
      // A one-lesson method, and one no binding orders, after the ordered ones.
      { key: 'fight:Solo', encounter: 'fight', topic: 'Solo', payoff: 'Why Solo.', steps: ['solo'], next: 'solo' },
    ]);
    expect([...index.topics].map(([topic, rows]) => [topic, ids(rows)])).toEqual([
      ['Lap', ['lap-drill']],
      ['', ['loose']],
    ]);
    expect(index.suggested?.id).toBe('intro-1');
    expect(ids(listed(index)).sort()).toEqual(ids(techs).sort());
  });

  it('keeps one topic on two kinds two methods, each with its own steps', () => {
    const index = trainingIndex([
      listing('base-1', 'method', { topic: 'Melee' }),
      listing('contract-1', 'method', { topic: 'Melee', encounter: 'fight_contract' }),
      listing('base-2', 'method', { topic: 'Melee', buildsOn: 'base-1' }),
      listing('contract-2', 'method', { topic: 'Melee', encounter: 'fight_contract', buildsOn: 'contract-1' }),
    ]);
    expect(index.methods.map((m) => [m.key, ids(m.steps)])).toEqual([
      ['fight:Melee', ['base-1', 'base-2']],
      ['fight_contract:Melee', ['contract-1', 'contract-2']],
    ]);
  });

  it('suggests a method only without an introductory path or fight, the one already started first', () => {
    const lap = (attempts: number[]) =>
      attempts.map((n, i) =>
        listing(`lap-${i + 1}`, 'method', { topic: 'Lap', buildsOn: i ? `lap-${i}` : null, attempts: n }),
      );
    const cycle = (attempts: number[]) =>
      attempts.map((n, i) =>
        listing(`cycle-${i + 1}`, 'method', { topic: 'Cycle', buildsOn: i ? `cycle-${i}` : null, attempts: n }),
      );
    const order = ['Lap', 'Cycle'];
    // Nothing tried: the first method's first step.
    expect(trainingIndex([...cycle([0, 0]), ...lap([0, 0, 0])], order).suggested?.id).toBe('lap-1');
    // Attempts, not successes, move a method on; each method keeps its own next step.
    const started = trainingIndex([...lap([0, 0, 0]), ...cycle([2, 0])], order);
    expect(started.methods.map((m) => m.next?.id)).toEqual(['lap-1', 'cycle-2']);
    expect(started.suggested?.id).toBe('cycle-2');
    // A step tried out of order does not skip the one before it.
    expect(trainingIndex([...lap([0, 1, 0])], order).methods[0].next?.id).toBe('lap-1');
    // Every step tried: no next; the other method is suggested.
    const done = trainingIndex([...lap([1, 1, 1]), ...cycle([0, 0])], order);
    expect(done.methods[0].next).toBeUndefined();
    expect(done.suggested?.id).toBe('cycle-1');
    expect(trainingIndex(lap([1, 1, 1]), order).suggested).toBeUndefined();
    // The introductory path and its fight come first, whatever the methods' state.
    expect(trainingIndex([...lap([1, 0, 0]), listing('intro', 'learn')], order).suggested?.id).toBe('intro');
    expect(
      trainingIndex([...lap([1, 0, 0]), listing('intro', 'learn', { attempts: 1 }), listing('whole', 'fight')], order)
        .suggested?.id,
    ).toBe('whole');
  });

  it('lists alternatives in the order their topic gives, and suggests the first', () => {
    const alternatives = ['under', 'away'];
    const index = trainingIndex(['away', 'under'].map((id) => listing(id, 'method', { topic: 'Tank', alternatives })));
    expect(ids(index.methods[0].steps)).toEqual(['under', 'away']);
    expect(index.suggested?.id).toBe('under');
  });

  it('never continues alternatives: one way tried, it suggests another method, not another way', () => {
    const ways = (encounter = 'fight') => [1, 2].map((n) => `${encounter}-side-${n}`);
    const sides = (attempts: number[], encounter = 'fight') =>
      attempts.map((n, i) =>
        listing(`${encounter}-side-${i + 1}`, 'method', {
          topic: 'Side',
          encounter,
          attempts: n,
          alternatives: ways(encounter),
        }),
      );
    const lap = listing('lap-1', 'method', { topic: 'Lap' });
    const order = ['Side', 'Lap'];
    // Untouched, it is suggested as any method is.
    const fresh = trainingIndex([...sides([0, 0]), lap], order);
    expect(fresh.methods[0]).toMatchObject({ payoff: 'Why Side.', alternatives: ways() });
    expect(fresh.methods[1]).not.toHaveProperty('alternatives');
    expect(fresh.suggested?.id).toBe('fight-side-1');
    // Whichever way was tried, the rest are not next.
    for (const attempts of [
      [1, 0],
      [0, 1],
    ]) {
      const tried = trainingIndex([...sides(attempts), lap], order);
      expect(ids(tried.methods[0].steps)).toEqual(['fight-side-1', 'fight-side-2']);
      expect(tried.methods[0].next).toBeUndefined();
      expect(tried.suggested?.id).toBe('lap-1');
      expect(trainingIndex(sides(attempts)).suggested).toBeUndefined();
    }
    // Another kind's alternatives are its own: trying a way of one says nothing of the other.
    const contract = trainingIndex([...sides([1, 0]), ...sides([0, 0], 'fight_contract')], order);
    expect(contract.methods.map((m) => [m.key, m.next?.id])).toEqual([
      ['fight:Side', undefined],
      ['fight_contract:Side', 'fight_contract-side-1'],
    ]);
  });

  it('lists neighboring methods with one heading together, changing nothing else of them', () => {
    const alternatives = ['west', 'east'];
    const lessons = (listHeading?: string) => [
      listing('cycle-1', 'method', { topic: 'Cycle', listHeading }),
      listing('lap-2', 'method', { topic: 'Lap', buildsOn: 'lap-1', listHeading }),
      listing('lap-1', 'method', { topic: 'Lap', listHeading }),
      listing('west', 'method', { topic: 'Side', alternatives, listHeading: 'Start' }),
      listing('east', 'method', { topic: 'Side', alternatives, listHeading: 'Start' }),
      listing('late', 'method', { topic: 'Late', listHeading }),
    ];
    const order = ['Lap', 'Cycle', 'Side', 'Late'];
    const groups = (index: ReturnType<typeof trainingIndex>) =>
      index.methodGroups.map(({ heading, methods }) => [heading, methods.map((m) => m.topic)]);
    const plain = trainingIndex(lessons(), order);
    const headed = trainingIndex(lessons('End'), order);
    // By itself each is under its topic; topics apart in the fight's order stay apart under one heading.
    expect(groups(plain)).toEqual([
      ['Lap', ['Lap']],
      ['Cycle', ['Cycle']],
      ['Start', ['Side']],
      ['Late', ['Late']],
    ]);
    expect(groups(headed)).toEqual([
      ['End', ['Lap', 'Cycle']],
      ['Start', ['Side']],
      ['End', ['Late']],
    ]);
    const shape = (index: ReturnType<typeof trainingIndex>) =>
      index.methods.map(({ steps, next, ...method }) => ({ ...method, steps: ids(steps), next: next?.id }));
    expect(shape(headed)).toEqual(shape(plain));
    expect(headed.methodGroups.flatMap(({ methods }) => methods)).toEqual(headed.methods);
    expect(headed.suggested?.id).toBe(plain.suggested?.id);
  });

  it('lists a page without methods as before', () => {
    const index = trainingIndex([
      listing('intro-2', 'learn', { buildsOn: 'intro-1' }),
      listing('intro-1', 'learn', { attempts: 1 }),
      listing('drill', 'drill', { topic: 'Pairs' }),
    ]);
    expect(index.methods).toEqual([]);
    expect(ids(index.path)).toEqual(['intro-1', 'intro-2']);
    expect(index.suggested?.id).toBe('intro-2');
  });

  it('carries each method’s details and whole-cycle step, the start-here lesson and the filter, ordering nothing by them', () => {
    const details: MethodDetails = {
      target: 'Mage hand',
      weapon: 'Staff',
      speedTicks: 4,
      pattern: { player: 3, opponent: 0 },
      fullCycleTechId: 'cycle-2',
    };
    const filter: SetupFilter = {
      key: 'wall',
      label: 'Wall',
      choices: [
        { id: 'east', label: 'East' },
        { id: 'west', label: 'West' },
      ],
      everyLabel: 'Both walls',
    };
    const index = trainingIndex(
      [
        { ...listing('cycle-1', 'method', { topic: 'Cycle' }), method: details, filter },
        { ...listing('cycle-2', 'method', { topic: 'Cycle', buildsOn: 'cycle-1' }), method: details, filter },
        { ...listing('lap-1', 'method', { topic: 'Lap' }), method: null },
        { ...listing('drill', 'drill', { topic: 'Pairs' }), startHere: ['beginner'], filter: null },
      ],
      ['Lap', 'Cycle'],
    );
    const [lap, cycle] = index.methods;
    // The whole cycle is named, not moved: buildsOn alone orders the steps, and the suggestion is unchanged.
    expect(ids(cycle.steps)).toEqual(['cycle-1', 'cycle-2']);
    expect(cycle.details).toBe(details);
    expect(cycle.fullCycle?.id).toBe('cycle-2');
    expect(lap).not.toHaveProperty('details');
    expect(lap).not.toHaveProperty('fullCycle');
    expect(index.startHere?.id).toBe('drill');
    expect(index.suggested?.id).toBe('lap-1');
    expect(index.filter).toBe(filter);
    // A page without them has none.
    const plain = trainingIndex([listing('intro', 'learn')]);
    expect(plain).not.toHaveProperty('startHere');
    expect(plain).not.toHaveProperty('filter');
  });

  it('still lists each Tech once where a broken catalog forks or loops a method', () => {
    const techs = [
      listing('fork-1', 'method', { topic: 'Fork' }),
      listing('fork-a', 'method', { topic: 'Fork', buildsOn: 'fork-1' }),
      listing('fork-b', 'method', { topic: 'Fork', buildsOn: 'fork-1' }),
      listing('loop-a', 'method', { topic: 'Loop', buildsOn: 'loop-b' }),
      listing('loop-b', 'method', { topic: 'Loop', buildsOn: 'loop-a' }),
      listing('orphan', 'method', { topic: 'Fork', buildsOn: 'missing' }),
    ];
    const index = trainingIndex(techs);
    expect(index.methods.map((m) => ids(m.steps))).toEqual([
      ['fork-1', 'fork-a', 'fork-b', 'orphan'],
      ['loop-a', 'loop-b'],
    ]);
    expect(ids(listed(index)).sort()).toEqual(ids(techs).sort());
  });

  describe('the next step', () => {
    const tried = (attempts: number, lastResult?: TechProgress['lastResult']): TechProgress => ({
      goalVersion: 1,
      attempts,
      successes: lastResult?.outcome === 'miss' ? attempts - 1 : attempts,
      ...(lastResult ? { lastResult } : {}),
    });
    /** The progress the listings carry, as `loadAllTechProgress` would read it. */
    const progressOf = (techs: readonly TechListing[]) =>
      new Map(techs.flatMap((t) => (t.progress ? [[t.id, t.progress] as const] : [])));
    const steps = (topic: string, attempts: number[]) =>
      attempts.map((n, i) =>
        listing(`${topic}-${i + 1}`, 'method', { topic, buildsOn: i ? `${topic}-${i}` : null, attempts: n }),
      );
    const intro = (attempts: number[]) =>
      attempts.map((n, i) => listing(`intro-${i + 1}`, 'learn', { buildsOn: i ? `intro-${i}` : null, attempts: n }));
    const order = ['lap', 'cycle'];

    it('puts a lesson on its main path, and a fight, drill or unpurposed lesson on none', () => {
      const index = trainingIndex(
        [
          ...intro([0, 0]),
          ...steps('lap', [0, 0]),
          listing('whole', 'fight'),
          listing('exercise', 'drill', { topic: 'lap', buildsOn: 'lap-1' }),
          listing('loose', null),
        ],
        order,
      );
      expect(practicePathOf(index, 'intro-2')).toEqual({ courseId: 'fight', rootTechId: 'intro-1' });
      expect(practicePathOf(index, 'lap-1')).toEqual({ courseId: 'fight', rootTechId: 'lap-1' });
      expect(practicePathOf(index, 'lap-2')).toEqual({ courseId: 'fight', rootTechId: 'lap-1' });
      for (const id of ['whole', 'exercise', 'loose', 'missing']) expect(practicePathOf(index, id), id).toBeNull();
    });

    it('names a shipped lesson’s path by its course, a contract’s by its base fight', () => {
      for (const course of trainingFights()) {
        const index = trainingIndex(course.lessons(), course.topicOrder);
        const onPath = new Set([...index.path, ...index.methods.flatMap((m) => m.steps)].map((t) => t.id));
        for (const tech of course.lessons()) {
          const path = practicePathOf(index, tech.id);
          if (!onPath.has(tech.id)) {
            expect(path, tech.id).toBeNull();
            continue;
          }
          expect(path?.courseId, tech.id).toBe(course.id);
          expect(trainingCourseForEncounterKind(path!.courseId)).toBe(course);
          // The path it names resolves again to the lesson's own path.
          expect(practicePathOf(index, path!.rootTechId)).toEqual(path);
        }
      }
    });

    it('gives a linked exercise that is a drill no path, so practicing it from its row leaves the path alone', () => {
      let drills = 0;
      for (const course of trainingFights()) {
        const index = trainingIndex(course.lessons(), course.topicOrder);
        for (const parent of course.lessons()) {
          const tech = TECHS.find((t) => t.id === parent.id)!;
          for (const checks of practiceRefsOf(tech).values()) {
            for (const { techId: id } of checks.values()) {
              const linked = course.lessons().find((t) => t.id === id);
              if (id === parent.id || (linked?.purpose ?? 'drill') !== 'drill') continue;
              drills += 1;
              expect(practicePathOf(index, id), `${parent.id} -> ${id}`).toBeNull();
            }
          }
        }
      }
      // Zulrah's crossing links its venom clouds drill, among others.
      expect(drills).toBeGreaterThan(0);
    });

    it('keeps the starting suggestion without a path on the page', () => {
      const pages = [
        [...steps('cycle', [0, 0]), ...steps('lap', [0, 0, 0])],
        [...steps('lap', [0, 0, 0]), ...steps('cycle', [2, 0])],
        [...steps('lap', [1, 1, 1]), ...steps('cycle', [0, 0])],
        [...steps('lap', [1, 0, 0]), ...intro([0])],
        [...steps('lap', [1, 0, 0]), ...intro([1]), listing('whole', 'fight')],
        [...intro([1, 0]), listing('drill', 'drill', { topic: 'Pairs' })],
      ];
      for (const techs of pages) {
        const index = trainingIndex(techs, order);
        const progress = progressOf(techs);
        const expected = index.suggested?.id;
        expect(expected).toBeDefined();
        // No path, a path of another course, and a path whose lesson no longer ships all keep it.
        for (const path of [
          null,
          { courseId: 'other', rootTechId: 'lap-1' },
          { courseId: 'fight', rootTechId: 'retired' },
        ]) {
          expect(nextStep(index, progress, path)).toEqual({
            techId: expected,
            title: expected,
            courseId: 'fight',
            revisit: false,
          });
        }
      }
      // The whole fight it suggests once the path is tried is offered again, not as new.
      const done = [...intro([1]), listing('whole', 'fight', { attempts: 1 })];
      expect(trainingIndex(done).suggested?.id).toBe('whole');
      expect(nextStep(trainingIndex(done), progressOf(done), null)).toMatchObject({ techId: 'whole', revisit: true });
      // Nothing to suggest: nothing next.
      const empty = trainingIndex([listing('drill', 'drill', { topic: 'Pairs' })]);
      expect(nextStep(empty, new Map(), null)).toBeNull();
    });

    it('follows an active method past an untouched introductory path', () => {
      const techs = [...intro([0, 0]), listing('whole', 'fight'), ...steps('lap', [1, 0, 0]), ...steps('cycle', [0])];
      const index = trainingIndex(techs, order);
      expect(index.suggested?.id).toBe('intro-1');
      const path = practicePathOf(index, 'lap-1');

      expect(nextStep(index, progressOf(techs), path)).toEqual({
        techId: 'lap-2',
        title: 'lap-2',
        courseId: 'fight',
        revisit: false,
      });
    });

    it('picks the first untried step in the current buildsOn order, whatever was tried after it', () => {
      const techs = steps('lap', [1, 0, 1]);
      const index = trainingIndex(techs, order);
      expect(nextStep(index, progressOf(techs), practicePathOf(index, 'lap-3'))?.techId).toBe('lap-2');
      // Progress is read from the map given, not the listings: a verdict since the page was listed counts.
      expect(
        nextStep(index, new Map([...progressOf(techs), ['lap-2', tried(1)]]), practicePathOf(index, 'lap-1')),
      ).toMatchObject({ techId: 'lap-1', revisit: true });
    });

    it('finds a path again by its root lesson after the catalog reorders it', () => {
      const before = trainingIndex(steps('lap', [0, 0]), order);
      const path = practicePathOf(before, 'lap-1')!;
      // lap-1 now builds on a new first step.
      const techs = [
        listing('lap-0', 'method', { topic: 'lap', attempts: 1 }),
        listing('lap-1', 'method', { topic: 'lap', buildsOn: 'lap-0', attempts: 1 }),
        listing('lap-2', 'method', { topic: 'lap', buildsOn: 'lap-1' }),
        ...intro([0]),
      ];
      expect(nextStep(trainingIndex(techs, order), progressOf(techs), path)?.techId).toBe('lap-2');
    });

    it('starts a step again when its goal version changes', () => {
      const techs = steps('lap', [0, 0]);
      const index = trainingIndex(techs, order);
      const path = practicePathOf(index, 'lap-1');
      recordSoloVerdict({ techId: 'lap-1', goalVersion: 1, passed: true });
      const read = (lap1: number) =>
        loadAllTechProgress(
          new Map([
            ['lap-1', lap1],
            ['lap-2', 1],
          ]),
        );

      expect(nextStep(index, read(1), path)).toMatchObject({ techId: 'lap-2', revisit: false });
      // Under its new goal version lap-1 has no attempts: untried again.
      expect(nextStep(index, read(2), path)).toMatchObject({ techId: 'lap-1', revisit: false });
    });

    it('goes on to a genuine next lesson once the path is tried, else revisits a step of it, never as untried', () => {
      // Another method still has an untried step.
      let techs = [...steps('lap', [1, 1]), ...steps('cycle', [0, 0])];
      let index = trainingIndex(techs, order);
      expect(nextStep(index, progressOf(techs), practicePathOf(index, 'lap-1'))).toEqual({
        techId: 'cycle-1',
        title: 'cycle-1',
        courseId: 'fight',
        revisit: false,
      });
      // An introductory path tried through: the whole fight while it is untried, then a method.
      techs = [...intro([1, 1]), listing('whole', 'fight'), ...steps('lap', [0])];
      index = trainingIndex(techs, order);
      const introPath = practicePathOf(index, 'intro-1');
      expect(nextStep(index, progressOf(techs), introPath)).toMatchObject({ techId: 'whole', revisit: false });
      techs = [...intro([1, 1]), listing('whole', 'fight', { attempts: 1 }), ...steps('lap', [0])];
      index = trainingIndex(techs, order);
      expect(nextStep(index, progressOf(techs), introPath)).toMatchObject({ techId: 'lap-1', revisit: false });
      // Everything tried: the path's last missed step, else its first, as a revisit.
      techs = [...steps('lap', [1, 1, 1]), ...steps('cycle', [1]), listing('whole', 'fight', { attempts: 1 })];
      index = trainingIndex(techs, order);
      const lap = practicePathOf(index, 'lap-2');
      expect(nextStep(index, progressOf(techs), lap)).toEqual({
        techId: 'lap-1',
        title: 'lap-1',
        courseId: 'fight',
        revisit: true,
      });
      const missed = new Map([...progressOf(techs), ['lap-2', tried(2, { outcome: 'miss', reason: 'Too late.' })]]);
      expect(nextStep(index, missed, lap)).toMatchObject({ techId: 'lap-2', revisit: true });
      // Whatever it offers, a step it calls new has no attempts.
      for (const progress of [progressOf(techs), missed]) {
        const next = nextStep(index, progress, lap)!;
        expect(next.revisit).toBe((progress.get(next.techId)?.attempts ?? 0) > 0);
      }
    });

    it('keeps following the path through a drill practiced on the side, which selects no path of its own', () => {
      const techs = [
        ...steps('lap', [1, 0]),
        listing('exercise', 'drill', { topic: 'Specials', attempts: 3 }),
        ...intro([0]),
      ];
      const index = trainingIndex(techs, order);
      recordPracticeStart(practicePathOf(index, 'lap-1')!);
      // A drill (and the whole fight) has no path to record; the caller records nothing for it.
      expect(practicePathOf(index, 'exercise')).toBeNull();
      recordSoloVerdict({ techId: 'exercise', goalVersion: 1, passed: false, reason: 'Wrong prayer.' });

      expect(loadPracticePath()).toEqual({ courseId: 'fight', rootTechId: 'lap-1' });
      expect(nextStep(index, progressOf(techs), loadPracticePath())?.techId).toBe('lap-2');
    });

    it('names the path’s last missed step, with its reason', () => {
      const techs = [...steps('lap', [1, 1, 0]), listing('exercise', 'drill', { topic: 'Specials' })];
      const index = trainingIndex(techs, order);
      const path = practicePathOf(index, 'lap-1');
      const progress = new Map([
        ['lap-1', tried(1, { outcome: 'miss', reason: 'You left Thumb too early.' })],
        ['lap-2', tried(1, { outcome: 'clean' })],
        ['exercise', tried(1, { outcome: 'miss', reason: 'Wrong prayer.' })],
      ]);

      expect(lastMiss(index, progress, path)).toEqual({
        techId: 'lap-1',
        title: 'lap-1',
        reason: 'You left Thumb too early.',
      });
      // The furthest along of several, and a miss stored without a reason has none.
      progress.set('lap-2', tried(2, { outcome: 'miss' }));
      expect(lastMiss(index, progress, path)).toEqual({ techId: 'lap-2', title: 'lap-2' });
      // A clean result since, no path, or a path of another page: none.
      progress.set('lap-1', tried(2, { outcome: 'clean' }));
      progress.set('lap-2', tried(3, { outcome: 'clean' }));
      expect(lastMiss(index, progress, path)).toBeNull();
      expect(lastMiss(index, progress, null)).toBeNull();
      expect(lastMiss(index, progress, { courseId: 'other', rootTechId: 'lap-1' })).toBeNull();
    });
  });
});

describe('every discovered Tech in the picker', () => {
  it('selects every discovered Tech without launching, then offers each explicit mode', () => {
    const onSelectLesson = vi.fn();
    const onLaunch = vi.fn();
    for (const course of trainingFights()) {
      for (const tech of course.lessons()) {
        const view = render(
          <TutorialPickerModal
            open
            initialCourseId={course.id}
            dock={null}
            onClose={vi.fn()}
            onSelectLesson={onSelectLesson}
            onLaunch={onLaunch}
          />,
        );
        const row = () => document.querySelector(`[data-tech-id="${tech.id}"]`);
        const method = () => document.querySelector(`[data-method="${tech.encounter}:${tech.topic}"]`);
        onLaunch.mockClear();
        const group = view.queryByRole('button', { name: new RegExp(`^${tech.exerciseGroup}, `) });
        if (!row() && group) fireEvent.click(group);
        if (!row() && !method()) {
          const index = trainingIndex(course.lessons());
          const section =
            tech.presentation === 'phase'
              ? 'Phases'
              : index.path.some((t) => t.id === tech.id)
                ? 'Walkthrough'
                : tech.purpose === 'fight'
                  ? 'Full fight'
                  : tech.purpose === 'method'
                    ? 'Methods'
                    : 'Exercises';
          fireEvent.click(view.getByRole('button', { name: section }));
        }
        if (!row() && method()) fireEvent.click(method()!);
        onSelectLesson.mockClear();
        fireEvent.click(row()!);
        expect(onSelectLesson).toHaveBeenCalledWith(expect.objectContaining({ techId: tech.id }));
        // A method says what it gets the player and when to use it; the lesson, its goal.
        const { topicInfo } = tech;
        if (tech.purpose === 'method') {
          const method = document.querySelector('.tp-steps')?.textContent;
          for (const text of [topicInfo!.payoff, topicInfo!.intro ?? '']) expect(method, tech.id).toContain(text);
        }
        const pattern = tech.method?.fullCycleTechId === tech.id && tech.method.pattern;
        expect(document.querySelector('.tp-goal')?.textContent, tech.id).toBe(
          `Goal ${pattern ? `(${pattern.player}:${pattern.opponent}) ` : ''}${tech.about}`,
        );
        expect(onLaunch).not.toHaveBeenCalled();
        for (const name of ['Play', 'Guided', 'Drill']) fireEvent.click(view.getByRole('button', { name }));
        expect(onLaunch.mock.calls).toEqual([
          [expect.objectContaining({ kind: 'example', techId: tech.id, play: true })],
          [expect.objectContaining({ kind: 'practice', techId: tech.id, mode: 'guided' })],
          [expect.objectContaining({ kind: 'practice', techId: tech.id, mode: 'drill' })],
        ]);
        view.unmount();
      }
    }
  });
  it('gives each authored topic a plain-language payoff in its encounter binding', () => {
    for (const tech of TECHS)
      if (tech.topic)
        expect(tech.situation.trainingMenu?.topics[tech.topic]?.payoff, `${tech.id}: ${tech.topic}`).toMatch(/\S/);
  });
});
