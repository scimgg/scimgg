// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseEncounterKind, ENCOUNTER_CATALOG, isEncounterListed } from '../../encounters/catalog';
import { encounterRegistry } from '../../encounters/registry';
import { TECHS } from '../../training/catalog';
import type { TechListing } from '../../training/sessionView';
import { TutorialPickerModal } from '../TutorialPickerModal';
import {
  hasTrainingForEncounter,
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
    expect(ids.sort()).toEqual(LISTED_TECHS.map((t) => t.id).sort());
    for (const tech of LISTED_TECHS) {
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
    expect(index.methods.find((m) => m.topic === 'Door-altar')!.line).toMatch(/\S/);
    expect(index.suggested?.id).toBe('bandos-run-under');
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
    { topic = null, buildsOn = null, encounter = 'fight', attempts = 0 } = {} as {
      topic?: string | null;
      buildsOn?: string | null;
      encounter?: string;
      attempts?: number;
    },
  ): TechListing {
    return {
      id,
      encounter,
      title: id,
      summary: null,
      unit: 'attempt',
      progress: attempts ? { goalVersion: 1, attempts, successes: 0 } : null,
      purpose,
      topic,
      topicLine: topic ? `The ${topic} line.` : null,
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
        line: 'The Lap line.',
        steps: ['lap-1', 'lap-2', 'lap-3'],
        next: 'lap-1',
      },
      {
        key: 'fight:Cycle',
        encounter: 'fight',
        topic: 'Cycle',
        line: 'The Cycle line.',
        steps: ['cycle-1', 'cycle-2'],
        next: 'cycle-1',
      },
      // A one-lesson method, and one no binding orders, after the ordered ones.
      { key: 'fight:Solo', encounter: 'fight', topic: 'Solo', line: 'The Solo line.', steps: ['solo'], next: 'solo' },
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
});

describe('every discovered Tech in the picker', () => {
  it('puts every Tech on the encounter page and starts the selected lesson in Watch', () => {
    const onStartTech = vi.fn();
    for (const course of trainingFights()) {
      for (const tech of course.lessons()) {
        const view = render(
          <TutorialPickerModal
            open
            initialCourseId={course.id}
            // A centered row starts Watch; a docked row previews instead.
            dock={null}
            onClose={vi.fn()}
            onStart={vi.fn()}
            onStartTech={onStartTech}
          />,
        );
        const rows = [...document.querySelectorAll<HTMLButtonElement>('[data-tech-id]')];
        expect(rows.map((r) => r.dataset.techId).sort()).toEqual(
          course
            .lessons()
            .map((t) => t.id)
            .sort(),
        );
        onStartTech.mockClear();
        fireEvent.click(rows.find((r) => r.dataset.techId === tech.id)!);
        expect(onStartTech.mock.calls).toEqual([[tech.id, 'watch']]);
        view.unmount();
      }
    }
  });
  it('gives each authored topic a plain-language line in its encounter binding', () => {
    for (const tech of TECHS)
      if (tech.topic)
        expect(tech.situation.trainingMenu?.topics[tech.topic], `${tech.id}: ${tech.topic}`).toMatch(/\S/);
  });
});
