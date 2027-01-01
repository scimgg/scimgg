import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, matchesGlob, normalize, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTERED_CATALOG_KINDS } from '../../encounters/catalog';
import { MAX_TECH_TICKS, missingTeaching, TECH_FILES, TECHS, type TechFile, validateCatalog } from '../catalog';
import { controls, controlWorlds } from '../controls';
import {
  type ActiveSetupFilter,
  EVERY_SETUP,
  type LessonMarkers,
  type LessonTeaching,
  type Section,
  type SetupFilter,
  type Tech,
  type TrainingMenu,
  type Variation,
} from '../model';
import {
  beforeOffset,
  beforeTick,
  decision,
  eligibleVariations,
  isValidatedTech,
  protect,
  resolvedTeaching,
  tech,
  techVariation,
  variationName,
  variationsOf,
  walkTo,
  watchOpensOn,
} from '../tech';
import { FIXTURE_TECH_FILES, FIXTURE_TECHS } from './fixtures';
import prayerSwitch from './fixtures/yama/prayer-switch.tech';

const ROOT = resolve(import.meta.dirname, '../../..');

const context = {
  registeredKinds: new Set<string>(REGISTERED_CATALOG_KINDS),
  readFile: (path: string): string | null => {
    const absolute = resolve(ROOT, path);
    return existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
  },
};

/** The prayer switch with `change` applied, through tech() again. */
function variant(change: (definition: Tech) => Tech): Tech {
  return tech(change(prayerSwitch));
}

function withSection(definition: Tech, change: Partial<Section>): Tech {
  return { ...definition, sections: [{ ...definition.sections[0], ...change } as Section] };
}

describe('the Tech catalog', () => {
  // Adding a Tech is adding its files: nothing here lists them.
  it('finds every content/**/*.tech.ts file, in path order, and each is a valid Tech with a unique id', () => {
    const paths = TECH_FILES.map((file) => file.path);
    expect(paths).toEqual(expect.arrayContaining(['src/training/content/yama/mage-phase.tech.ts']));
    for (const path of paths) expect(path).toMatch(/^src\/training\/content\/[a-z0-9-]+\/[a-z0-9-]+\.tech\.ts$/);
    expect(paths).toEqual([...paths].sort());
    expect(TECHS).toHaveLength(TECH_FILES.length);
    expect(new Set(TECHS.map((tech) => tech.id)).size).toBe(TECHS.length);
    expect(validateCatalog(TECH_FILES, context)).toEqual([]);
  });

  it('gives every world of every Tech in the catalog its focus: what to notice and what to do', () => {
    // The framework's test Techs (`fixtures/`) and the synthetic lessons below may go without.
    expect(TECHS.flatMap(missingTeaching)).toEqual([]);
  });

  it('gives every Tech in the catalog its one line of what the exercise has the learner do', () => {
    // The goal on its page: nothing stands in for a missing one.
    expect(TECHS.filter((tech) => tech.about === undefined).map((tech) => tech.id)).toEqual([]);
  });

  it("keeps the framework's test Techs out of the catalog, valid as the catalog's are", () => {
    expect(FIXTURE_TECHS.map((tech) => tech.id)).toEqual([
      'duke-gaze-cover',
      'column-dodge',
      'line-dodge',
      'yama-prayer-switch',
      'yama-wave-lane',
    ]);
    expect(FIXTURE_TECHS).toHaveLength(FIXTURE_TECH_FILES.length);
    for (const fixture of FIXTURE_TECHS) expect(TECHS.map((tech) => tech.id)).not.toContain(fixture.id);
    expect(validateCatalog([...TECH_FILES, ...FIXTURE_TECH_FILES], context)).toEqual([]);
  });

  it('reports duplicate ids, unregistered encounters, unbounded drills, missing evidence and stray exports', () => {
    const files: TechFile[] = [
      { path: 'src/training/content/a.tech.ts', exported: prayerSwitch },
      { path: 'src/training/content/b.tech.ts', exported: prayerSwitch },
      {
        path: 'src/training/content/c.tech.ts',
        exported: variant((definition) => ({
          ...withSection(definition, { count: 200 }),
          id: 'elsewhere',
          situation: { ...definition.situation, encounter: 'nowhere' },
          evidence: ['docs/encounters/missing.md', 'docs/encounters/yama-facts-spec.md#no-such-heading'],
        })),
      },
      { path: 'src/training/content/d.tech.ts', exported: { id: 'hand-made' } },
    ];
    expect(validateCatalog(files, context)).toEqual([
      'yama-prayer-switch / id: expected a unique id; src/training/content/a.tech.ts uses it too. Inspect src/training/content/b.tech.ts.',
      "elsewhere / situation: expected a registered encounter kind, got 'nowhere'. Inspect situation.encounter.",
      `elsewhere / tick 4218: expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick 4218. Inspect the seek, the sections' count, start bounds and goal windows.`,
      'elsewhere / evidence: expected docs/encounters/missing.md to exist. Inspect evidence[0].',
      'elsewhere / evidence: expected docs/encounters/yama-facts-spec.md to have a heading for #no-such-heading. Inspect evidence[1].',
      'src/training/content/d.tech.ts / default export: expected a Tech made with tech(). Inspect the file.',
    ]);
  });

  it('checks every buildsOn names a Tech of the same encounter, with no cycle', () => {
    const lesson = (id: string, buildsOn?: string, encounter = prayerSwitch.situation.encounter) =>
      variant((definition) => ({
        ...definition,
        id,
        buildsOn,
        situation: { ...definition.situation, encounter },
      }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    expect(validateCatalog([file(lesson('first')), file(lesson('second', 'first'))], context)).toEqual([]);
    expect(
      validateCatalog(
        [
          lesson('orphan', 'no-such-tech'),
          lesson('in-the-lobby', undefined, 'lobby'),
          lesson('across', 'in-the-lobby'),
          lesson('loop-a', 'loop-b'),
          lesson('loop-b', 'loop-a'),
        ].map(file),
        context,
      ),
    ).toEqual([
      "orphan / buildsOn: expected the id of a Tech in the catalog, got 'no-such-tech'. Inspect buildsOn.",
      "across / buildsOn: expected a Tech of the same encounter (yama_p3), but 'in-the-lobby' is in lobby. Inspect buildsOn.",
      'loop-a / buildsOn: expected a path that ends, but loop-a builds on loop-b, which builds on loop-a. Inspect buildsOn.',
      'loop-b / buildsOn: expected a path that ends, but loop-b builds on loop-a, which builds on loop-b. Inspect buildsOn.',
    ]);
  });

  it('checks every practicedIn names a Tech of the same encounter', () => {
    /** The prayer switch with its first check naming `practicedIn` as the Tech that practices it alone. */
    const lesson = (id: string, practicedIn?: string, encounter = prayerSwitch.situation.encounter) =>
      variant((definition) => ({
        ...definition,
        id,
        situation: { ...definition.situation, encounter },
        sections: definition.sections.map((section) => {
          const { goal } = section;
          const [first, ...rest] = goal.expect;
          return {
            ...section,
            goal: { ...goal, expect: [practicedIn === undefined ? first : { ...first, practicedIn }, ...rest] },
          };
        }),
      }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    const check = prayerSwitch.sections[0].goal.expect[0].name;
    const section = prayerSwitch.sections[0].id;
    // Another Tech of the fight, and the Tech itself (the offer is then never made), are both fine.
    expect(
      validateCatalog([file(lesson('alone')), file(lesson('layered', 'alone')), file(lesson('own', 'own'))], context),
    ).toEqual([]);
    expect(
      validateCatalog(
        [
          lesson('orphan', 'no-such-tech'),
          lesson('in-the-lobby', undefined, 'lobby'),
          lesson('across', 'in-the-lobby'),
        ].map(file),
        context,
      ),
    ).toEqual([
      `orphan / section '${section}', check '${check}': expected the id of a Tech in the catalog, got 'no-such-tech'. Inspect its practicedIn.`,
      `across / section '${section}', check '${check}': expected a Tech of the same encounter (yama_p3), but 'in-the-lobby' is in lobby. Inspect its practicedIn.`,
    ]);
  });

  it('checks separate practice is for a listed lesson, one of whose checks sends the learner to it', () => {
    const { practiceFor: _none, ...plain } = prayerSwitch;
    const [section, ...rest] = plain.sections;
    const [first, ...others] = section.goal.expect;
    const lesson = (id: string, { practiceFor, practicedIn }: { practiceFor?: string; practicedIn?: string } = {}) =>
      tech({
        ...plain,
        id,
        ...(practiceFor === undefined ? {} : { practiceFor }),
        sections: [
          {
            ...section,
            goal: {
              ...section.goal,
              expect: [practicedIn === undefined ? first : { ...first, practicedIn }, ...others],
            },
          },
          ...rest,
        ],
      });
    const file = (made: Tech): TechFile => ({ path: `src/training/content/x/${made.id}.tech.ts`, exported: made });
    const problems = (...lessons: Tech[]) => validateCatalog(lessons.map(file), context);
    expect(problems(lesson('main', { practicedIn: 'part' }), lesson('part', { practiceFor: 'main' }))).toEqual([]);
    expect(problems(lesson('part', { practiceFor: 'main' }))).toEqual([
      "part / practiceFor: expected the id of a Tech in the catalog, got 'main'. Inspect practiceFor.",
    ]);
    expect(problems(lesson('main'), lesson('part', { practiceFor: 'main' }))).toEqual([
      "part / practiceFor: expected a check of 'main' to be practicedIn 'part': nothing else opens it. Inspect practiceFor.",
    ]);
    expect(() => tech({ ...plain, id: 'part', practiceFor: 'part' })).toThrow(/expected another Tech's id/);
    expect(() => tech({ ...plain, id: 'part', practiceFor: 'main', buildsOn: 'main' })).toThrow(/no place on a path/);
  });

  it('checks a lap sign: its parts are words of the sign in order, with a start and at least one cast each', () => {
    const part = (label: string, casts = 2) => ({ label, casts, meaning: 'Where it is.', live: 'There.' });
    const signed = (parts: ReturnType<typeof part>[], start = 0) =>
      variant((definition) => ({
        ...definition,
        lap: {
          text: 'B - A - C',
          parts,
          start,
          follow: () => () => ({ state: 'setup', part: 0, done: 0, next: null }),
        },
      }));
    expect(() => signed([part('B'), part('C')], 1)).not.toThrow();
    expect(() => signed([part('B')], 1)).toThrow(/expected start to be one of its 1 parts, got 1/);
    expect(() => signed([part('A'), part('B')])).toThrow(/words of the sign 'B - A - C', in order, got 'B'/);
    expect(() => signed([part('B', 0)])).toThrow(/at least one cast/);
  });

  it('checks every practicedOn names an arrangement of the lesson it offers', () => {
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    const arranged = variant((definition) => ({
      ...definition,
      id: 'arranged',
      variations: [
        { name: 'One', arrangement: 'left' },
        { name: 'Two', arrangement: 'right' },
      ],
    }));
    const offering = (practicedOn: string) =>
      variant((definition) => ({
        ...definition,
        id: 'offering',
        sections: definition.sections.map((section) => {
          const [first, ...rest] = section.goal.expect;
          return {
            ...section,
            goal: { ...section.goal, expect: [{ ...first, practicedIn: 'arranged', practicedOn }, ...rest] },
          };
        }),
      }));
    expect(validateCatalog([file(arranged), file(offering('right'))], context)).toEqual([]);
    const [problem, ...others] = validateCatalog([file(arranged), file(offering('up'))], context);
    expect(problem).toContain("expected an arrangement of 'arranged', got 'up'. Inspect its practicedOn.");
    expect(others).toEqual([]);
  });

  it('checks a lesson replaces only ids that are gone, each one alone', () => {
    const lesson = (id: string, replaces?: readonly string[]) =>
      variant((definition) => ({ ...definition, id, ...(replaces === undefined ? {} : { replaces }) }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    expect(validateCatalog([file(lesson('new', ['gone']))], context)).toEqual([]);
    expect(
      validateCatalog(
        [file(lesson('new', ['kept', 'gone'])), file(lesson('kept')), file(lesson('also', ['gone']))],
        context,
      ),
    ).toEqual([
      "new / replaces: expected a retired Tech's id, but 'kept' is still in the catalog. Inspect replaces.",
      "new / replaces: expected a retired Tech's id, but 'gone' is replaced by 'also' too. Inspect replaces.",
      "also / replaces: expected a retired Tech's id, but 'gone' is replaced by 'new' too. Inspect replaces.",
    ]);
    expect(() => lesson('new', ['Not an id'])).toThrow(/expected a retired Tech's id/);
  });

  describe('methods', () => {
    const menu = {
      summary: 'A fight.',
      topics: {
        Lap: { payoff: 'Run the lap.' },
        Cycle: { payoff: 'Run the cycle.' },
        Side: { payoff: 'Take either side.' },
        Solo: { payoff: 'One lesson.' },
      },
    };
    /** `Side` as ways to choose between, by lesson id. */
    const sides = (alternatives: readonly string[]) => ({
      ...menu,
      topics: { ...menu.topics, Side: { payoff: 'Take either side.', alternatives } },
    });
    const lesson = (
      id: string,
      purpose: Tech['purpose'],
      topic?: string,
      buildsOn?: string,
      encounter = prayerSwitch.situation.encounter,
      trainingMenu: Tech['situation']['trainingMenu'] = menu,
    ) =>
      variant((definition) => ({
        ...definition,
        id,
        purpose,
        topic,
        buildsOn,
        situation: { ...definition.situation, encounter, trainingMenu },
      }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    const lap = (problem: string) => `method 'Lap' (yama_p3) / buildsOn: ${problem}`;

    it('accepts each method of a kind and topic as one chain, its first step free to build on another lesson', () => {
      const catalog = [
        lesson('cycle-2', 'method', 'Cycle', 'cycle-1'),
        lesson('lap-3', 'method', 'Lap', 'lap-2'),
        lesson('intro-2', 'learn', undefined, 'intro-1'),
        // A first step may build on the introductory path without joining it.
        lesson('lap-1', 'method', 'Lap', 'intro-2'),
        lesson('cycle-1', 'method', 'Cycle'),
        lesson('intro-1', 'learn'),
        lesson('lap-2', 'method', 'Lap', 'lap-1'),
        lesson('solo', 'method', 'Solo'),
        // A drill sharing a method's topic, and building on one of its steps, is not one of them.
        lesson('lap-drill', 'drill', 'Lap', 'lap-1'),
        // Branches are fine outside methods: Yama's mage path forks from one lesson.
        lesson('intro-branch', 'learn', undefined, 'intro-1'),
        // The same topic on another kind is another method, with its own first step.
        lesson('lobby-lap-1', 'method', 'Lap', undefined, 'lobby'),
        lesson('lobby-lap-2', 'method', 'Lap', 'lobby-lap-1', 'lobby'),
      ];
      expect(validateCatalog(catalog.map(file), context)).toEqual([]);
    });

    it('refuses a second first step, a fork, a missing link and a method with no first step', () => {
      expect(
        validateCatalog(
          [
            lesson('lap-1', 'method', 'Lap'),
            lesson('lap-2', 'method', 'Lap', 'lap-1'),
            lesson('lap-again', 'method', 'Lap'),
          ].map(file),
          context,
        ),
      ).toEqual([
        lap(
          "expected one first step, but lap-1, lap-again each build on no step of the method. Inspect their buildsOn: each step after the first builds on the step of 'Lap' before it, and a separate method takes its own topic.",
        ),
      ]);
      expect(
        validateCatalog(
          [
            lesson('lap-1', 'method', 'Lap'),
            lesson('lap-left', 'method', 'Lap', 'lap-1'),
            lesson('lap-right', 'method', 'Lap', 'lap-1'),
          ].map(file),
          context,
        ),
      ).toEqual([
        lap(
          'expected one step after each, but lap-left, lap-right all build on lap-1. Inspect their buildsOn: chain them one after another, or give a branch its own topic.',
        ),
      ]);
      // A step whose link names no Tech is cut off from the method: a second first step.
      expect(
        validateCatalog(
          [lesson('lap-1', 'method', 'Lap'), lesson('lap-2', 'method', 'Lap', 'lap-one')].map(file),
          context,
        ),
      ).toEqual([
        "lap-2 / buildsOn: expected the id of a Tech in the catalog, got 'lap-one'. Inspect buildsOn.",
        lap(
          "expected one first step, but lap-1, lap-2 each build on no step of the method. Inspect their buildsOn: each step after the first builds on the step of 'Lap' before it, and a separate method takes its own topic.",
        ),
      ]);
      expect(
        validateCatalog(
          [lesson('lap-a', 'method', 'Lap', 'lap-b'), lesson('lap-b', 'method', 'Lap', 'lap-a')].map(file),
          context,
        ),
      ).toEqual([
        'lap-a / buildsOn: expected a path that ends, but lap-a builds on lap-b, which builds on lap-a. Inspect buildsOn.',
        'lap-b / buildsOn: expected a path that ends, but lap-b builds on lap-a, which builds on lap-b. Inspect buildsOn.',
        lap(
          "expected a first step, but lap-a, lap-b all build on steps of the method. Inspect their buildsOn: the first step builds on no step of 'Lap'.",
        ),
      ]);
    });

    it('takes independent alternatives where the topic declares them, each free to build on another topic', () => {
      const ways = sides(['side-east', 'side-middle', 'side-west']);
      const catalog = [
        lesson('lap-1', 'method', 'Lap', undefined, undefined, ways),
        lesson('side-east', 'method', 'Side', undefined, undefined, ways),
        lesson('side-west', 'method', 'Side', 'lap-1', undefined, ways),
        // Two may build on the same lesson of another topic, and a step of another method on one of them.
        lesson('side-middle', 'method', 'Side', 'lap-1', undefined, ways),
        lesson('cycle-1', 'method', 'Cycle', 'side-east', undefined, ways),
        // A drill sharing the topic is not one of its ways, nor is another kind's lesson.
        lesson('side-drill', 'drill', 'Side', undefined, undefined, ways),
        lesson('lobby-side', 'method', 'Side', undefined, 'lobby'),
      ];
      expect(validateCatalog(catalog.map(file), context)).toEqual([]);
    });

    it.each([
      [
        'a lesson it leaves out',
        ['side-east', 'side-west'],
        ['expected every lesson of the method, but side-middle is missing'],
      ],
      [
        "another method's lesson and an unknown id",
        ['side-east', 'side-west', 'side-middle', 'lap-1', 'side-north'],
        ['expected only lessons of the method, got lap-1, side-north'],
      ],
      [
        'one lesson',
        ['side-east'],
        [
          'expected every lesson of the method, but side-west, side-middle is missing',
          'expected at least two to choose between, got 1',
        ],
      ],
      [
        'a lesson twice',
        ['side-east', 'side-west', 'side-middle', 'side-west'],
        ['expected each lesson once, got side-west again'],
      ],
    ] satisfies [string, string[], string[]][])('refuses alternatives with %s', (_, listed, problems) => {
      const ways = sides(listed);
      expect(
        validateCatalog(
          [
            lesson('side-east', 'method', 'Side', undefined, undefined, ways),
            lesson('side-west', 'method', 'Side', undefined, undefined, ways),
            lesson('side-middle', 'method', 'Side', undefined, undefined, ways),
            lesson('lap-1', 'method', 'Lap', undefined, undefined, ways),
          ].map(file),
          context,
        ),
      ).toEqual(
        problems.map(
          (problem) =>
            `method 'Side' (yama_p3) / alternatives: ${problem}. Inspect the binding's trainingMenu.topics['Side'].alternatives: the id of each of its lessons, once.`,
        ),
      );
    });

    it('refuses an alternative that builds on another of its topic', () => {
      const ways = sides(['side-east', 'side-west', 'side-middle']);
      expect(
        validateCatalog(
          [
            lesson('side-east', 'method', 'Side', undefined, undefined, ways),
            lesson('side-west', 'method', 'Side', 'side-east', undefined, ways),
            lesson('side-middle', 'method', 'Side', undefined, undefined, ways),
          ].map(file),
          context,
        ),
      ).toEqual([
        "method 'Side' (yama_p3) / buildsOn: expected alternatives that stand alone, but side-west builds on side-east. Inspect their buildsOn: drop it, or drop alternatives from 'Side' if its lessons are successive steps.",
      ]);
    });

    it('refuses two descriptions of one topic on one kind, but not on two kinds', () => {
      const ways = sides(['side-east', 'side-west']);
      const reworded = { ...ways, topics: { ...ways.topics, Lap: { payoff: 'Another reason.' } } };
      expect(
        validateCatalog(
          [
            lesson('side-east', 'method', 'Side', undefined, undefined, ways),
            lesson('side-west', 'method', 'Side'),
            // Any lesson's menu counts, whatever topic the lesson itself has.
            lesson('solo', 'drill', undefined, undefined, undefined, reworded),
          ].map(file),
          context,
        ),
      ).toEqual([
        "topic 'Side' (yama_p3) / trainingMenu.topics: expected one description, but those of side-east, side-west differ. Inspect their bindings' trainingMenu.topics: share one entry.",
        "topic 'Lap' (yama_p3) / trainingMenu.topics: expected one description, but those of side-east, solo differ. Inspect their bindings' trainingMenu.topics: share one entry.",
      ]);
      // A contract is another kind: its topic of the same name may be a chain of its own.
      expect(
        validateCatalog(
          [
            lesson('side-east', 'method', 'Side', undefined, undefined, ways),
            lesson('side-west', 'method', 'Side', undefined, undefined, ways),
            lesson('lobby-side-1', 'method', 'Side', undefined, 'lobby'),
            lesson('lobby-side-2', 'method', 'Side', 'lobby-side-1', 'lobby'),
          ].map(file),
          context,
        ),
      ).toEqual([]);
    });

    it('names a method by its topic, whose payoff its binding gives', () => {
      expect(() => lesson('nameless', 'method')).toThrow(
        "nameless / topic: expected a method's name: the Techs of one method share it. Inspect topic.",
      );
      expect(() => lesson('unlisted', 'method', 'Unlisted')).toThrow(
        "unlisted / topic: expected the binding to say what method 'Unlisted' gets the player. Inspect the binding's trainingMenu.topics['Unlisted']: give it a one-line payoff.",
      );
      const described = (info: { payoff: string; intro?: string; listHeading?: string }) => () =>
        lesson('lap-1', 'method', 'Lap', undefined, undefined, { ...menu, topics: { Lap: info } });
      for (const payoff of ['', ' ', 'One.\nTwo.']) {
        expect(described({ payoff })).toThrow("expected the binding to say what method 'Lap' gets the player.");
      }
      for (const intro of [' ', 'One.\n\nTwo.']) {
        expect(described({ payoff: 'Run the lap.', intro })).toThrow(
          "lap-1 / topic: expected an intro of one paragraph, or none. Inspect the binding's trainingMenu.topics['Lap'].intro.",
        );
      }
      expect(described({ payoff: 'Run the lap.', listHeading: '' })).toThrow(
        'expected a one-line listHeading, or none',
      );
      expect(described({ payoff: 'Run the lap.', intro: 'When he is slow.', listHeading: 'Laps' })).not.toThrow();
      // Only a method needs one: a drill may name a topic its binding does not list.
      expect(lesson('drill', 'drill', 'Unlisted').topic).toBe('Unlisted');
    });
  });
});

describe('a lesson owns its goal version', () => {
  /**
   * `goalVersion` says when stored results stop counting, so it changes with one lesson's goal. A
   * number written once in a factory that builds several lessons resets them all together, or is
   * forgotten: each shipped lesson's own file states its own.
   */
  it('each shipped lesson states its goalVersion in its own file', () => {
    const root = resolve(import.meta.dirname, '../../..');
    for (const { path, exported } of TECH_FILES) {
      const stated = /\bgoalVersion: (\d+)/.exec(readFileSync(join(root, path), 'utf8'));
      expect(stated, `${path} states no goalVersion of its own`).not.toBeNull();
      expect(Number(stated![1]), path).toBe((exported as Tech).goalVersion);
    }
  });
});

describe('tech() validation', () => {
  it.each<[string, (definition: Tech) => Tech, string]>([
    [
      'an empty section name',
      (definition) => withSection(definition, { name: ' ' }),
      "yama-prayer-switch / switch: expected a one-line name for the learner, like 'Opening' or 'Cycle'. Inspect sections[0].name.",
    ],
    [
      'a section name of two lines',
      (definition) => withSection(definition, { name: 'Opening\nLoop' }),
      "yama-prayer-switch / switch: expected a one-line name for the learner, like 'Opening' or 'Cycle'. Inspect sections[0].name.",
    ],
    [
      'a measure without a name',
      (definition) =>
        withSection(definition, {
          goal: { ...definition.sections[0].goal, measures: [{ name: '', observe: () => 0 }] },
        }),
      'yama-prayer-switch / switch: expected each measure to have a one-line name. Inspect sections[0].goal.measures[0].',
    ],
    [
      'two measures with one name',
      (definition) =>
        withSection(definition, {
          goal: {
            ...definition.sections[0].goal,
            measures: [
              { name: 'clicks', observe: () => 0 },
              { name: 'clicks', observe: () => 0 },
            ],
          },
        }),
      "yama-prayer-switch / switch, measure 'clicks': expected a unique name. Inspect sections[0].goal.measures[1].",
    ],
    [
      'an input at the start sample',
      (definition) => withSection(definition, { example: [beforeOffset(0, protect('range'))] }),
      'yama-prayer-switch / switch, offset 0: expected beforeOffset >= 1: the start sample is already committed when its signal is seen, so the first input lands before the next tick. Inspect sections[0].example[0].',
    ],
    [
      'an input after the cycle',
      (definition) => withSection(definition, { example: [beforeOffset(8, protect('range'))] }),
      "yama-prayer-switch / switch, offset 8: expected the input inside the cycle's 7 ticks. Inspect sections[0].example[0].",
    ],
    [
      'inputs out of order',
      (definition) =>
        withSection(definition, { example: [beforeOffset(3, protect('range')), beforeOffset(2, protect(null))] }),
      'yama-prayer-switch / switch, offset 2: expected inputs in offset order, but offset 3 came first. Inspect sections[0].example[1].',
    ],
    [
      'a debug action in a take',
      (definition) =>
        withSection(definition, {
          example: [{ beforeOffset: 1, input: { kind: 'action', action: { type: 'setBossHp', hp: 1 } as never } }],
        }),
      "yama-prayer-switch / switch, offset 1: expected one of the player's own actions, got 'setBossHp' (debug, reset and encounter commands are not inputs). Inspect sections[0].example[0].",
    ],
    [
      'Ctrl on a prayer click',
      (definition) =>
        withSection(definition, {
          example: [
            {
              beforeOffset: 1,
              input: { kind: 'action', action: { type: 'protectionPrayer', prayer: null }, ctrl: true },
            },
          ],
        }),
      "yama-prayer-switch / switch, offset 1: expected ctrl only on a walk or a click on an NPC, got it on 'protectionPrayer'. Inspect sections[0].example[0].",
    ],
    [
      'a prefix input after the seek',
      (definition) => ({
        ...definition,
        situation: { ...definition.situation, prefix: [beforeTick(19, walkTo([30, 30]))] },
      }),
      "yama-prayer-switch / situation prefix, tick 19: expected beforeTick between 1 and the seek's last tick 18; later inputs belong to a section. Inspect situation.prefix[0].",
    ],
    [
      'a checkpoint window past the cycle',
      (definition) =>
        withSection(definition, {
          goal: {
            ...definition.sections[0].goal,
            checkpoints: [
              { name: 'here', fact: { kind: 'tile', actor: 'player', tile: [1, 1] }, window: [2, 9], miss: 'x' },
            ],
          },
        }),
      "yama-prayer-switch / switch, checkpoint 'here': expected an inclusive window of offsets inside 1..7, got [2, 9]; offset 0 is the start sample, which no input can change. Inspect sections[0].goal.checkpoints[0].",
    ],
    [
      'both count and until',
      (definition) =>
        withSection(definition, {
          count: 2,
          until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true } },
        }),
      'yama-prayer-switch / switch: expected either count or until, not both. Inspect sections[0].',
    ],
    [
      'an until ending of two lines',
      (definition) =>
        withSection(definition, {
          count: undefined,
          until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true }, ending: 'a\nb' },
        }),
      "yama-prayer-switch / switch: expected the until's ending to be one line for the learner. Inspect sections[0].until.ending.",
    ],
    [
      'an until ending on a section that does not end the Tech',
      (definition) => ({
        ...definition,
        sections: [
          {
            ...definition.sections[0],
            count: undefined,
            until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true }, ending: 'Over.' },
          },
          { ...definition.sections[0], id: 'after' },
        ],
      }),
      'yama-prayer-switch / switch: expected an until ending only on the last section, whose signal ends the Tech. Inspect sections[0].until.ending.',
    ],
    [
      'a reused section id',
      (definition) => ({ ...definition, sections: [definition.sections[0], definition.sections[0]] }),
      'yama-prayer-switch / switch: expected a unique section id. Inspect sections[1].id.',
    ],
  ])('names the Tech, section, tick, expectation and what to inspect for %s', (_name, change, message) => {
    expect(() => variant(change)).toThrow(message);
  });

  it('defaults a section to one cycle', () => {
    expect(prayerSwitch.sections[0].count).toBe(1);
  });

  it('requires a prompt on a decision beat', () => {
    expect(() =>
      variant((definition) => withSection(definition, { example: [decision(' ', beforeOffset(1, protect('range')))] })),
    ).toThrow(
      'yama-prayer-switch / switch, offset 1: expected a decision beat to carry a prompt. Inspect sections[0].example[0].',
    );
  });

  const marked = (markers: LessonMarkers) => variant((definition) => ({ ...definition, markers }));

  it('takes static places as whole tiles', () => {
    expect(marked({ places: [[1, 2]] }).markers).toEqual({ places: [[1, 2]] });
    expect(() => marked({ places: [[1.5, 2]] })).toThrow(
      'yama-prayer-switch / places: expected whole tiles, got [1.5,2]. Inspect markers.places[0].',
    );
  });

  it("takes a pack of the lesson's own encounter, which every world then shows", () => {
    const pack = { id: 'pack', name: 'Pack', description: '', encounterKind: 'yama_p3', markers: [] };
    expect(marked({ pack }).markers).toEqual({ pack });
    expect(() => marked({ pack: { ...pack, encounterKind: 'verzik' } })).toThrow(
      "yama-prayer-switch / markers: expected a pack for the lesson's encounter. Inspect markers.pack.encounterKind.",
    );
    expect(() =>
      variant((definition) => ({
        ...definition,
        markers: { pack },
        variations: [{ name: 'one' }, { name: 'two', markers: { places: [] } }],
      })),
    ).toThrow(
      'yama-prayer-switch / markers: expected the pack to supply all static markers. Inspect variations[].markers.',
    );
  });

  it('takes a one-line label for each place, or none', () => {
    const labeled = (placeLabels: readonly string[]) =>
      marked({
        places: [
          [1, 2],
          [3, 4],
        ],
        placeLabels,
      });
    expect(labeled(['1 · Start', '2']).markers).toMatchObject({ placeLabels: ['1 · Start', '2'] });
    // One a player's own pack leaves without a label.
    expect(labeled(['1 · Start', '']).markers).toMatchObject({ placeLabels: ['1 · Start', ''] });
    expect(() => labeled(['1 · Start'])).toThrow(
      'yama-prayer-switch / placeLabels: expected one label for each of its 2 places, got 1. Inspect markers.placeLabels.',
    );
    expect(() => marked({ places: [], placeLabels: ['Start'] })).toThrow(
      'yama-prayer-switch / placeLabels: expected one label for each of its 0 places, got 1. Inspect markers.placeLabels.',
    );
    expect(() => labeled(['1', ' '])).toThrow(
      `yama-prayer-switch / placeLabels: expected a one-line label, or '' for none, got " ". Inspect markers.placeLabels[1].`,
    );
  });

  it('takes a count whose last number is a whole number from 1', () => {
    const counting = (length: number) =>
      variant((definition) => ({ ...definition, count: { starts: () => false, length } }));
    expect(counting(4).count?.length).toBe(4);
    for (const length of [0, 2.5]) {
      expect(() => counting(length)).toThrow(
        `yama-prayer-switch / count: expected a last number of 1 or more, got ${length}. Inspect count.length.`,
      );
    }
  });

  it('takes what a Tech is for, its topic, what it gives and what it builds on, and checks their form', () => {
    const described = variant((definition) => ({
      ...definition,
      purpose: 'drill',
      topic: 'Prayer switching',
      about: 'Switch on every tell without looking at the prayer book.',
      buildsOn: 'yama-wave-lane',
    }));
    expect(described).toMatchObject({ purpose: 'drill', topic: 'Prayer switching', buildsOn: 'yama-wave-lane' });
    expect(prayerSwitch.purpose).toBeUndefined();
    expect(prayerSwitch.topic).toBeUndefined();
    expect(() => variant((definition) => ({ ...definition, purpose: 'practiced' as never }))).toThrow(
      "yama-prayer-switch / purpose: expected one of 'learn', 'fight', 'drill', 'method', got 'practiced'. Inspect purpose.",
    );
    for (const topic of [' ', 'Shadow\nCrash']) {
      expect(() => variant((definition) => ({ ...definition, topic }))).toThrow(
        'yama-prayer-switch / topic: expected a one-line label for the mechanic or style it is about. Inspect topic.',
      );
    }
    expect(() => variant((definition) => ({ ...definition, about: ' ' }))).toThrow(
      'yama-prayer-switch / about: expected one line saying what the exercise has the learner do. Inspect about.',
    );
    expect(() => variant((definition) => ({ ...definition, about: 'One.\nTwo.' }))).toThrow(
      'yama-prayer-switch / about: expected one line saying what the exercise has the learner do. Inspect about.',
    );
    expect(() => variant((definition) => ({ ...definition, buildsOn: 'yama-prayer-switch' }))).toThrow(
      "yama-prayer-switch / buildsOn: expected another Tech's id, got its own. Inspect buildsOn.",
    );
    expect(() => variant((definition) => ({ ...definition, buildsOn: 'Not An Id' }))).toThrow(
      "yama-prayer-switch / buildsOn: expected a Tech id, got 'Not An Id'. Inspect buildsOn.",
    );
  });

  it('freezes the validated Tech, so a changed one is a new object', () => {
    expect(Object.isFrozen(prayerSwitch)).toBe(true);
    expect(Object.isFrozen(prayerSwitch.sections)).toBe(true);
    expect(Object.isFrozen(prayerSwitch.sections[0])).toBe(true);
  });
});

describe('variations', () => {
  const later = [beforeOffset(2, protect('range'))];
  const varied = () =>
    variant((definition) => ({
      ...definition,
      variations: [{ name: 'On the tell' }, { name: 'A tick later', example: { switch: later } }],
    }));

  it('makes each variation a world of the same lesson: its own situation and examples, the rest shared', () => {
    const lesson = varied();
    const [first, second] = variationsOf(lesson);
    expect(first).toMatchObject({ id: lesson.id, variation: 0, situation: lesson.situation });
    expect(first.sections[0].example).toBe(lesson.sections[0].example);
    expect(second).toMatchObject({ id: lesson.id, variation: 1, situation: lesson.situation });
    expect(second.sections[0]).toMatchObject({ ...lesson.sections[0], example: later });
    for (const world of [first, second]) {
      expect(isValidatedTech(world)).toBe(true);
      expect(Object.isFrozen(world)).toBe(true);
    }
    // One object per world, so a performance cached per Tech is cached per world.
    expect(techVariation(lesson, 1)).toBe(second);
    expect(variationsOf(lesson)).toEqual([first, second]);
    // A Tech with none is its only world.
    expect(variationsOf(prayerSwitch)).toEqual([prayerSwitch]);
    expect(techVariation(prayerSwitch, 0)).toBe(prayerSwitch);
  });

  it('takes one variation alone when it names its setup: the whole lesson is on that choice of the filter', () => {
    const lesson = variant((definition) => ({ ...definition, variations: [{ name: 'West wall', setup: 'west' }] }));
    const [world, ...others] = variationsOf(lesson);
    expect(others).toEqual([]);
    expect(world).toMatchObject({ variation: 0, setup: 'west', situation: lesson.situation });
    expect(world.sections[0].example).toBe(lesson.sections[0].example);
  });

  it.each<[string, (definition: Tech) => Tech, string]>([
    [
      'a single variation',
      (definition) => ({ ...definition, variations: [{ name: 'Only' }] }),
      'yama-prayer-switch / variations: expected at least two variations, one that names its setup, or none. Inspect variations.',
    ],
    [
      'a reused name',
      (definition) => ({ ...definition, variations: [{ name: 'Same' }, { name: 'Same' }] }),
      "yama-prayer-switch / variation 'Same': expected a unique name. Inspect variations[1].name.",
    ],
    [
      'a blank name',
      (definition) => ({ ...definition, variations: [{ name: 'One' }, { name: ' ' }] }),
      'yama-prayer-switch / variations[1]: expected a one-line name. Inspect variations[1].name.',
    ],
    [
      'an example for a section the lesson does not have',
      (definition) => ({ ...definition, variations: [{ name: 'One' }, { name: 'Two', example: { elsewhere: [] } }] }),
      "yama-prayer-switch / variation 'Two': expected examples only for the lesson's sections, got 'elsewhere'. Inspect variations[1].example.",
    ],
    [
      'an example outside the cycle',
      (definition) => ({
        ...definition,
        variations: [{ name: 'One' }, { name: 'Two', example: { switch: [beforeOffset(8, protect('range'))] } }],
      }),
      "yama-prayer-switch / variation 'Two', switch, offset 8: expected the input inside the cycle's 7 ticks. Inspect variations[1].example.switch[0].",
    ],
    [
      'another encounter',
      (definition) => ({
        ...definition,
        variations: [{ name: 'One' }, { name: 'Two', situation: { ...definition.situation, encounter: 'lobby' } }],
      }),
      "yama-prayer-switch / variation 'Two': expected the lesson's encounter yama_p3, got 'lobby'. Inspect variations[1].situation.encounter.",
    ],
    [
      // The mounted engine is built once for the lesson: a world with other constructor options could never be played on it.
      'other encounter constructor options',
      (definition) => ({
        ...definition,
        variations: [
          { name: 'One' },
          { name: 'Two', situation: { ...definition.situation, options: { contract: 'another' } } },
        ],
      }),
      'yama-prayer-switch / variation \'Two\': expected the lesson\'s encounter options null, got {"contract":"another"}: every world is played on the one engine built for the lesson. Inspect variations[1].situation.options.',
    ],
    [
      'a prefix input after its seek',
      (definition) => ({
        ...definition,
        variations: [
          { name: 'One' },
          { name: 'Two', situation: { ...definition.situation, prefix: [beforeTick(19, walkTo([30, 30]))] } },
        ],
      }),
      "yama-prayer-switch / variation 'Two', situation prefix, tick 19: expected beforeTick between 1 and the seek's last tick 18; later inputs belong to a section. Inspect variations[1].situation.prefix[0].",
    ],
  ])('names the variation and what to inspect for %s', (_name, change, message) => {
    expect(() => variant(change)).toThrow(message);
  });

  it('runs a control on the variation it names, or on every one', () => {
    const lesson = varied();
    const missed = { sectionId: 'switch', evidence: "Yama's ranged hit" } as const;
    const set = controls(lesson, [
      { name: 'idle', take: {}, failsOn: missed },
      { name: 'late', take: { switch: later }, passes: true, variation: 'A tick later' },
    ]);
    expect(controlWorlds(set, set.controls[0]).map(variationName)).toEqual(['On the tell', 'A tick later']);
    expect(controlWorlds(set, set.controls[1])).toEqual([techVariation(lesson, 1)]);
    expect(() => controls(lesson, [{ name: 'idle', take: {}, failsOn: missed, variation: 'Nowhere' }])).toThrow(
      "yama-prayer-switch / control 'idle': expected one of the variations 'On the tell', 'A tick later', got 'Nowhere'. Inspect its variation.",
    );
    expect(() =>
      controls(prayerSwitch, [{ name: 'idle', take: {}, failsOn: missed, variation: 'On the tell' }]),
    ).toThrow(
      "yama-prayer-switch / control 'idle': expected no variation: the Tech has none, got 'On the tell'. Inspect its variation.",
    );
  });

  it('bounds every world by MAX_TECH_TICKS in the catalog', () => {
    const late = variant((definition) => ({
      ...definition,
      variations: [{ name: 'One' }, { name: 'Late', situation: { ...definition.situation, throughTick: 990 } }],
    }));
    expect(validateCatalog([{ path: 'src/training/content/x/late.tech.ts', exported: late }], context)).toEqual([
      `yama-prayer-switch / variation 'Late', tick 1011: expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick 1011. Inspect the seek, the sections' count, start bounds and goal windows.`,
    ]);
  });
});

describe('course metadata and teaching', () => {
  const TEACHING: LessonTeaching = {
    opening: 'Olm is on the east wall.',
    focus: 'Watch the casts.',
    ending: 'Three casts, no attack.',
  };
  const FILTER: SetupFilter = {
    key: 'wall',
    label: 'Wall',
    choices: [
      { id: 'east', label: 'East', aliases: ['e'] },
      { id: 'west', label: 'West' },
    ],
    everyLabel: 'Both walls',
  };
  const menu = (extra: Partial<TrainingMenu> = {}): TrainingMenu => ({
    summary: 'A fight.',
    topics: { Lap: { payoff: 'Run the lap.' }, Pair: { payoff: 'Kill both.' } },
    ...extra,
  });
  /** The prayer switch as a lesson of `menu`, with `change` applied. */
  const lesson = (id: string, change: Partial<Tech> = {}, trainingMenu: TrainingMenu = menu()) =>
    variant((definition) => ({
      ...definition,
      id,
      situation: { ...definition.situation, trainingMenu },
      ...change,
    }));
  const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
  const walls = (east: Partial<Variation> = {}, west: Partial<Variation> = {}): Variation[] => [
    { name: 'East', setup: 'east', ...east },
    { name: 'West', setup: 'west', ...west },
  ];

  it('checks the form of teaching, aliases, exercise groups, presentation and setups', () => {
    expect(lesson('taught', { teaching: TEACHING, aliases: ['3:0'], exerciseGroup: 'Specials' }).teaching).toEqual(
      TEACHING,
    );
    // Only the focus is required; what else is given is one line.
    expect(lesson('least', { teaching: { focus: 'Watch the casts.' } }).teaching).toEqual({
      focus: 'Watch the casts.',
    });
    expect(() => lesson('half', { teaching: { opening: 'Olm rises.' } as never })).toThrow(
      'half / teaching: expected a one-line focus. Inspect teaching.focus.',
    );
    expect(() => lesson('lines', { teaching: { ...TEACHING, ending: 'Two\nlines.' } })).toThrow(
      'lines / teaching: expected a one-line ending. Inspect teaching.ending.',
    );
    expect(() => lesson('blank', { teaching: { ...TEACHING, focus: ' ' } })).toThrow(
      'blank / teaching: expected a one-line focus. Inspect teaching.focus.',
    );
    expect(() => lesson('alias', { aliases: ['ok', 'two\nlines'] })).toThrow(
      'alias / aliases: expected a one-line alias, got "two\\nlines". Inspect aliases[1].',
    );
    expect(() => lesson('group', { exerciseGroup: '' })).toThrow(
      'group / exerciseGroup: expected a one-line name for the exercises it is listed with. Inspect exerciseGroup.',
    );
    expect(() => lesson('shown', { presentation: 'fight' as never })).toThrow(
      "shown / presentation: expected 'phase' when present, got 'fight'. Inspect presentation.",
    );
    // A variation's teaching is partial; what it gives is one line.
    expect(() => lesson('world', { variations: walls({ teaching: { opening: '' } }) })).toThrow(
      "world / variation 'East': expected a one-line opening. Inspect variations[0].teaching.opening.",
    );
    expect(() => lesson('world', { variations: walls({}, { aliases: [' '] }) })).toThrow(
      `world / variation 'West': expected a one-line alias, got " ". Inspect variations[1].aliases[0].`,
    );
    expect(() => lesson('world', { variations: walls({ setup: ' ' }) })).toThrow(
      "world / variation 'East': expected a one-line setup id, one of the course filter's choices. Inspect variations[0].setup.",
    );
    expect(() => lesson('world', { variations: walls({}, { setup: undefined }) })).toThrow(
      'world / variations: expected every variation to name its setup, or none to, but 1 of 2 do. Inspect variations[].setup.',
    );
    // A world's setup is techVariation's to set, never the lesson's.
    expect(lesson('own', { setup: 'east' }).setup).toBeUndefined();
  });

  it("gives each world its setup and its teaching resolved over the lesson's, at its original index", () => {
    const taught = lesson('taught', {
      teaching: TEACHING,
      variations: walls({}, { teaching: { opening: 'Olm is on the west wall.' }, aliases: ['west hit'] }),
    });
    const [east, west] = variationsOf(taught);
    expect(east).toMatchObject({ variation: 0, setup: 'east', teaching: TEACHING });
    expect(west).toMatchObject({
      variation: 1,
      setup: 'west',
      teaching: { ...TEACHING, opening: 'Olm is on the west wall.' },
    });
    expect(Object.isFrozen(west.teaching)).toBe(true);
    expect(resolvedTeaching(taught, 1)).toEqual(west.teaching);
    // Without the lesson's own, a world's teaching is only what it authors, and absent without a focus.
    const partly = lesson('partly', {
      variations: walls({ teaching: TEACHING }, { teaching: { opening: 'West.' } }),
    });
    expect(variationsOf(partly).map((world) => world.teaching)).toEqual([TEACHING, undefined]);
    expect(resolvedTeaching(partly, 1)).toEqual({ opening: 'West.' });
    // A world with no setup has none.
    expect(variationsOf(lesson('plain', { variations: [{ name: 'A' }, { name: 'B' }] }))[1].setup).toBeUndefined();
  });

  it('opens Watch on the world marked for it, the first where none is, and refuses two of one setup', () => {
    const hits = (...first: number[]): Variation[] =>
      ['East hit', 'East miss', 'West hit', 'West miss'].map((name, index) => ({
        name,
        setup: index < 2 ? 'east' : 'west',
        ...(first.includes(index) ? { watchFirst: true as const } : {}),
      }));
    const worlds = lesson('marked', { variations: hits(1, 3) }).variations!;
    expect(watchOpensOn(worlds)?.name).toBe('East miss');
    expect(watchOpensOn(worlds.slice(2))?.name).toBe('West miss');
    expect(watchOpensOn(hits())?.name).toBe('East hit');
    expect(watchOpensOn([])).toBeUndefined();
    expect(() => lesson('twice', { variations: hits(0, 1) })).toThrow(
      "twice / variation 'East miss': expected one variation of setup 'east' for Watch to open on, but 'East hit' is marked too. Inspect variations[1].watchFirst.",
    );
  });

  describe('eligible worlds under a setup filter', () => {
    const filtered = lesson(
      'walls',
      { variations: [...walls(), { name: 'East again', setup: 'east' }] },
      menu({ filter: FILTER }),
    );
    const at = (choice: string, extra: Partial<ActiveSetupFilter> = {}): ActiveSetupFilter => ({
      encounter: filtered.situation.encounter,
      key: 'wall',
      choice,
      ...extra,
    });

    it('gives every world without a filter, or for a lesson without the dimension', () => {
      expect(eligibleVariations(filtered)).toEqual({ kind: 'unfiltered', indexes: [0, 1, 2] });
      const spheres = lesson(
        'spheres',
        { variations: [{ name: 'Magic' }, { name: 'Ranged' }] },
        menu({ filter: FILTER }),
      );
      expect(eligibleVariations(spheres, at('west'))).toEqual({ kind: 'unfiltered', indexes: [0, 1] });
      expect(eligibleVariations(lesson('single', {}, menu({ filter: FILTER })), at('west'))).toEqual({
        kind: 'unfiltered',
        indexes: [0],
      });
    });

    it('gives the worlds on a valid choice by their original index, and none when the lesson has none on it', () => {
      expect(eligibleVariations(filtered, at('east'))).toEqual({ kind: 'filtered', indexes: [0, 2] });
      expect(eligibleVariations(filtered, at('west'))).toEqual({ kind: 'filtered', indexes: [1] });
      // Every setup mixed is a choice of its own, never read as no filter.
      expect(eligibleVariations(filtered, at(EVERY_SETUP))).toEqual({ kind: 'filtered', indexes: [0, 1, 2] });
      const eastOnly = lesson(
        'east-only',
        {
          variations: [
            { name: 'Hit', setup: 'east' },
            { name: 'Splash', setup: 'east' },
          ],
        },
        menu({ filter: FILTER }),
      );
      expect(eligibleVariations(eastOnly, at('west'))).toEqual({ kind: 'filtered', indexes: [] });
    });

    it('refuses a filter the encounter does not declare, never treating it as none', () => {
      const reason = (expected: string, id = 'walls') => ({
        kind: 'invalid',
        reason: `${id} / setup filter: ${expected}. Inspect the applied filter.`,
      });
      expect(eligibleVariations(filtered, at('north'))).toEqual(
        reason("expected one of the 'wall' choices 'east', 'west', got 'north'"),
      );
      expect(eligibleVariations(filtered, at('east', { key: 'side' }))).toEqual(
        reason("expected the filter 'wall', got 'side'"),
      );
      expect(eligibleVariations(filtered, at('east', { encounter: 'lobby' }))).toEqual(
        reason('expected a filter of yama_p3, got one of lobby'),
      );
      expect(eligibleVariations(lesson('unfiltered', { variations: walls() }), at(EVERY_SETUP))).toEqual(
        reason('expected no filter: yama_p3 declares none', 'unfiltered'),
      );
      expect(eligibleVariations(lesson('unfiltered', { variations: walls() }), at('east'))).toEqual(
        reason('expected no filter: yama_p3 declares none', 'unfiltered'),
      );
      expect(() => eligibleVariations(techVariation(filtered, 1), at('east'))).toThrow(
        'walls / setup filter: expected the lesson, not its world 1. Inspect the caller: pass the Tech the catalog lists.',
      );
    });
  });

  describe('the menu in the catalog', () => {
    const method = (id: string, topic: string, buildsOn?: string, trainingMenu = menu()) =>
      lesson(id, { purpose: 'method', topic, buildsOn }, trainingMenu);
    const where = 'trainingMenu (yama_p3)';

    it('accepts methods, a whole-cycle step, a start-here lesson and setups that are real', () => {
      const full = menu({
        startHere: { techId: 'lap-1', terms: ['beginner'] },
        methods: {
          Lap: {
            target: 'Mage hand',
            weapon: 'Staff',
            pattern: { player: 3, opponent: 0 },
            fullCycleTechId: 'lap-2',
          },
        },
        filter: FILTER,
      });
      const catalog = [
        method('lap-1', 'Lap', undefined, full),
        lesson('lap-2', { purpose: 'method', topic: 'Lap', buildsOn: 'lap-1', variations: walls() }, full),
      ];
      expect(validateCatalog(catalog.map(file), context)).toEqual([]);
    });

    it('refuses a method key, whole-cycle step or start-here lesson that is not one of the kind', () => {
      const broken = menu({
        startHere: { techId: 'in-the-lobby', terms: [] },
        methods: {
          Lap: { target: 'Hand', fullCycleTechId: 'pair-1' },
          Pair: { target: 'Hand', fullCycleTechId: 'nowhere' },
          Ghost: { target: 'Hand' },
        },
      });
      const catalog = [
        method('lap-1', 'Lap', undefined, broken),
        method('pair-1', 'Pair', undefined, broken),
        variant((definition) => ({
          ...definition,
          id: 'in-the-lobby',
          situation: { ...definition.situation, encounter: 'lobby' },
        })),
      ];
      expect(validateCatalog(catalog.map(file), context)).toEqual([
        `${where} / methods 'Lap': expected fullCycleTechId to name a step of the method 'Lap' of yama_p3, got 'pair-1'. Inspect its fullCycleTechId.`,
        `${where} / methods 'Pair': expected fullCycleTechId to name a step of the method 'Pair' of yama_p3, got 'nowhere'. Inspect its fullCycleTechId.`,
        `${where} / methods 'Ghost': expected the topic of a method of yama_p3, but no method Tech of it has that topic. Inspect the method's key: the topic its method Techs share.`,
        `${where} / startHere: expected the id of a Tech of yama_p3, got 'in-the-lobby'. Inspect startHere.techId.`,
      ]);
    });

    it("refuses a setup that is not a choice of the encounter's filter, and a filter without real choices", () => {
      const unfiltered = lesson('no-filter', { variations: walls() });
      const north = lesson('north', { variations: walls({}, { setup: 'north' }) }, menu({ filter: FILTER }));
      const thin = lesson(
        'thin',
        {},
        menu({ filter: { key: 'wall', label: 'Wall', choices: [{ id: 'east', label: 'East' }], everyLabel: 'Any' } }),
      );
      // The mixed choice needs its name, and its id is taken.
      const reserved = lesson(
        'reserved',
        {},
        menu({
          filter: { ...FILTER, choices: [...FILTER.choices, { id: EVERY_SETUP, label: 'All' }], everyLabel: ' ' },
        }),
      );
      expect(validateCatalog([unfiltered, north, thin, reserved].map(file), context)).toEqual([
        "no-filter / variation 'East': expected no setup: yama_p3's trainingMenu declares no filter, got 'east'. Inspect variations[0].setup.",
        "no-filter / variation 'West': expected no setup: yama_p3's trainingMenu declares no filter, got 'west'. Inspect variations[1].setup.",
        "north / variation 'West': expected one of the 'wall' choices 'east', 'west', got 'north'. Inspect variations[1].setup.",
        `${where} / filter: expected a key and at least two choices with unique ids, got 'wall' with 'east'. Inspect filter.`,
        `${where} / filter: expected the learner's name for every choice mixed. Inspect filter.everyLabel.`,
        `${where} / filter: expected no choice with the id '*', which means every choice. Inspect filter.choices.`,
      ]);
    });
  });

  describe('missingTeaching', () => {
    it('names each world whose resolved teaching has no focus, and asks for nothing else', () => {
      const expected = 'expected a focus: what to notice and what to do about it';
      expect(missingTeaching(lesson('whole', { teaching: TEACHING }))).toEqual([]);
      expect(missingTeaching(lesson('least', { teaching: { focus: 'Watch the casts.' } }))).toEqual([]);
      expect(missingTeaching(lesson('none'))).toEqual([`none / teaching: ${expected}. Inspect teaching.`]);
      expect(
        missingTeaching(
          lesson('worlds', {
            variations: walls({ teaching: TEACHING }, { teaching: { opening: 'West.', ending: 'Done.' } }),
          }),
        ),
      ).toEqual([`worlds / variation 'West', teaching: ${expected}. Inspect teaching, or variations[1].teaching.`]);
      expect(
        missingTeaching(lesson('shared', { teaching: TEACHING, variations: walls({ teaching: { focus: 'East.' } }) })),
      ).toEqual([]);
    });
  });
});

const TRAINING = resolve(import.meta.dirname, '..');

describe('drafts', () => {
  /** The glob literal a file passes to `import.meta.glob`, relative to `src/training/`. */
  function globIn(file: string): string {
    const source = readFileSync(join(TRAINING, file), 'utf8');
    const pattern = /import\.meta\.glob<[^>]*>\('([^']+)'/.exec(source)?.[1];
    if (pattern === undefined) throw new Error(`no import.meta.glob in ${file}`);
    return normalize(join(dirname(file), pattern));
  }
  const catalog = globIn('catalog.ts');
  const controlsGlob = globIn('__tests__/contract.test.ts');

  it('leaves `<name>.draft.ts` and `<name>.controls.draft.ts` out of the catalog and the contract tests', () => {
    expect([catalog, controlsGlob]).toEqual(['content/**/*.tech.ts', 'content/**/*.controls.ts']);
    for (const draft of ['content/yama/mage-crash.draft.ts', 'content/yama/mage-crash.controls.draft.ts']) {
      expect(matchesGlob(draft, catalog), draft).toBe(false);
      expect(matchesGlob(draft, controlsGlob), draft).toBe(false);
    }
    // The same names as a Tech are found, so the check is the catalog's own.
    expect(matchesGlob('content/yama/mage-crash.tech.ts', catalog)).toBe(true);
    expect(matchesGlob('content/yama/mage-crash.controls.ts', controlsGlob)).toBe(true);
  });
});
