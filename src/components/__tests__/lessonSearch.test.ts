import { describe, expect, it } from 'vitest';
import { getStartableTutorials, TRAINING_COURSES } from '../../tutorial/content';
import { searchLessons } from '../lessonSearch';
import { type TrainingFight, trainingFights, trainingIndex } from '../trainingCourses';

/* Every case runs against the shipped catalog and the startable tours, as the picker passes them. */
const COURSES = trainingFights();
const TOURS = TRAINING_COURSES.flatMap(getStartableTutorials);
const search = (query: string, courseId?: string) =>
  searchLessons(COURSES, TOURS, query, courseId ? { courseId } : undefined);
const top = (query: string, courseId?: string) => search(query, courseId).results[0];

const course = (id: string): TrainingFight => {
  const found = COURSES.find((c) => c.id === id);
  if (!found) throw new Error(`no course ${id}`);
  return found;
};
const lesson = (techId: string) => {
  for (const c of COURSES) {
    const found = c.lessons().find((l) => l.id === techId);
    if (found) return found;
  }
  throw new Error(`no lesson ${techId}`);
};
const methodOf = (courseId: string, topic: string) => {
  const c = course(courseId);
  const found = trainingIndex(c.lessons(), c.topicOrder).methods.find((m) => m.topic === topic);
  if (!found) throw new Error(`no method ${topic}`);
  return found;
};
const variationWith = (techId: string, alias: string) =>
  lesson(techId).variations?.find((v) => v.aliases.includes(alias) || v.name.includes(alias));

const OLM = 'great_olm';
const beginnerCourse = COURSES.find((c) => c.startHere);

describe('searchLessons: the plan §9 acceptance table', () => {
  it('reads beginner intent from start-here metadata, not a list of its own', () => {
    expect(beginnerCourse?.startHere).toBeDefined();
    const startHere = beginnerCourse!.startHere!;
    for (const [query, mode] of [
      ['beginner watch', 'watch'],
      ['basics drill', 'drill'],
      ['watch tutorial', 'watch'],
    ] as const) {
      const result = top(query);
      expect(result).toMatchObject({ kind: 'lesson', courseId: beginnerCourse!.id, techId: startHere.techId, mode });
      expect(result.subtitle).toContain('Start here');
    }
    // Every term the course declares means its start-here lesson, and none other is invented.
    for (const term of startHere.terms) expect(top(term).techId).toBe(startHere.techId);
    // Any other course that names its own is asked for by its name.
    for (const { id, title, startHere: own } of COURSES) {
      for (const term of own?.terms ?? []) {
        expect(top(`${title} ${term}`), `${title} ${term}`).toMatchObject({ courseId: id, techId: own!.techId });
      }
    }
  });

  it('`4:1` leads with the method and its whole cycle, not only the fragment', () => {
    const method = methodOf(OLM, '4:1 melee hand');
    const fullCycle = method.details?.fullCycleTechId;
    expect(fullCycle).toBe('olm-melee-cycle');
    const results = search('4:1').results;
    expect(results.slice(0, 2).map((r) => [r.kind, r.techId])).toEqual([
      ['method', fullCycle],
      ['lesson', fullCycle],
    ]);
    expect(results.map((r) => r.techId)).toContain('olm-melee-setup');
    expect(results.every((r) => r.courseId === OLM)).toBe(true);
  });

  it('a plain method result opens the first step, and one asked for by cycle, ratio or Drill its whole cycle', () => {
    const methodHit = (query: string) => search(query).results.find((r) => r.kind === 'method');
    for (const [topic, weapon] of [
      ['3:0 mage hand', 'Sanguinesti staff'],
      ['4:1 melee hand', 'Dragon hunter lance'],
    ] as const) {
      const { steps, fullCycle } = methodOf(OLM, topic);
      const name = topic.slice(4);
      const ratio = topic.slice(0, 3);
      // By its weapon, as its row names it, with its count.
      const title = `${weapon} · ${ratio}`;
      for (const query of [name, `olm ${name}`, `${name} watch`, `${name} guided`]) {
        const hit = methodHit(query);
        expect(hit, query).toMatchObject({ title, techId: steps[0].id });
        expect(hit!.subtitle, query).toContain(`Opens: ${steps[0].title}`);
        if (fullCycle !== steps[0]) expect(hit!.subtitle, query).not.toContain(fullCycle!.title);
      }
      for (const query of [ratio, `${name} drill`, `${ratio} west drill`]) {
        const hit = methodHit(query);
        expect(hit, query).toMatchObject({ title, techId: fullCycle!.id });
        expect(hit!.subtitle, query).toContain(`Opens: ${fullCycle!.title}`);
        if (fullCycle !== steps[0]) expect(hit!.subtitle, query).not.toContain(steps[0].title);
      }
    }
    // Asked for by name, the cycle's own lesson leads.
    for (const topic of ['3:0 mage hand', '4:1 melee hand']) {
      expect(top(`${topic.slice(4)} full cycle`).techId).toBe(methodOf(OLM, topic).fullCycle!.id);
    }
    // Without a whole-cycle step there is only the first.
    const only = methodOf('bandos', 'Sergeants');
    expect(only.fullCycle).toBeUndefined();
    expect(methodHit('bandos sergeants drill')).toMatchObject({ techId: only.steps[0].id });
  });

  it('`4:1 west drill` is the full 4:1 cycle with the West filter and Drill', () => {
    const result = top('4:1 west drill');
    expect(result).toEqual({
      kind: 'lesson',
      courseId: OLM,
      techId: 'olm-melee-cycle',
      filter: { encounter: OLM, key: 'wall', choice: 'west' },
      mode: 'drill',
      title: lesson('olm-melee-cycle').title,
      subtitle: expect.stringContaining('Wall: West'),
    });
    // The filter is the setup; no one example world is chosen for it.
    expect(result.variation).toBeUndefined();
  });

  it('`olm 4:1 step 2` is the authored second step of 4:1', () => {
    const step2 = methodOf(OLM, '4:1 melee hand').steps[1];
    const results = search('olm 4:1 step 2').results;
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ kind: 'lesson', techId: step2.id });
    expect(results[0].subtitle).toContain('Step 2');
  });

  it('`olm methods watch` lists the methods once each, with no full-cycle rows beside them', () => {
    const results = search('olm methods watch').results;
    const { methods } = trainingIndex(course(OLM).lessons(), course(OLM).topicOrder);
    expect(results.map((r) => r.techId)).toEqual(methods.map((m) => m.steps[0].id));
    expect(results.map((r) => r.title)).toEqual([
      'Sanguinesti staff · 3:0',
      'Dragon hunter lance · 4:1',
      'Shadow · West wall · 12:0',
      'Shadow · East wall · 8:1',
    ]);
    expect(results.every((r) => r.kind === 'method' && r.mode === 'watch')).toBe(true);
  });

  it('`olm east melee hand timing drill` picks that example and the East filter; the drill stays random', () => {
    const east = lesson('olm-turn-timing').variations?.find((v) => v.name === 'East wall, melee hand');
    expect(east?.setup).toBe('east');
    const result = top('olm east melee hand timing drill');
    expect(result).toMatchObject({
      techId: 'olm-turn-timing',
      variation: east!.index,
      filter: { encounter: OLM, key: 'wall', choice: 'east' },
      mode: 'drill',
    });
    // East + timing never picks a West world, nor a West filter.
    for (const r of search('olm east melee hand timing drill').results) {
      expect(r.filter?.choice ?? 'east').toBe('east');
      if (r.variation !== undefined) expect(lesson(r.techId!).variations?.[r.variation].setup).toBe('east');
    }
  });

  it('`bandos door altar guided` goes to the door-altar method', () => {
    const method = methodOf('bandos', 'Door-altar');
    const results = search('bandos door altar guided').results;
    expect(results[0]).toMatchObject({ kind: 'lesson', techId: method.fullCycle?.id, mode: 'guided' });
    expect(results.some((r) => r.kind === 'method' && r.title === 'Door-altar')).toBe(true);
    expect(results.every((r) => r.courseId === 'bandos')).toBe(true);
  });

  it('`yama fire first watch` opens the authored fire-first example', () => {
    const results = search('yama fire first watch').results;
    const fireFirst = variationWith(results[0].techId!, 'fire first');
    expect(results[0]).toMatchObject({ courseId: 'yama_p3', variation: fireFirst?.index, mode: 'watch' });
    expect(results[0].techId).toBe(trainingIndex(course('yama_p3').lessons()).path[0].id);
    expect(results.every((r) => r.courseId === 'yama_p3')).toBe(true);
  });

  it('`zulrah west watch` stays in Zulrah and invents no West filter', () => {
    expect(course('zulrah').filter).toBeUndefined();
    const results = search('zulrah west watch').results;
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.courseId).toBe('zulrah');
      expect(r.filter).toBeUndefined();
    }
    // An authored world whose name says west is a real example, not a setup.
    const first = results[0];
    expect(lesson(first.techId!).variations?.[first.variation!].name.toLowerCase()).toContain('west');
  });

  it('`cover` ranks whole words above "recover"', () => {
    const ids = search('cover').results.map((r) => r.techId);
    expect(lesson('olm-mage-splash').title).toMatch(/Recover/);
    expect(lesson('olm-mage-recover').aliases).toContain('recover');
    // Every lesson that only has "recover" comes last.
    const recoveries = ['olm-mage-splash', 'olm-mage-recover', 'olm-melee-recover'];
    expect(new Set(ids.slice(-recoveries.length))).toEqual(new Set(recoveries));
    const recover = ids.length - recoveries.length;
    expect(ids.indexOf('zulrah-start-and-tail')).toBeLessThan(recover);
    expect(recover).toBeGreaterThan(0);
  });

  it('finds both ways back into a lap by what a learner who lost it says, and the 4:1 one by its old names', () => {
    for (const query of ['lost rhythm', 'lost my rhythm', 'lost your rhythm', 'off rhythm', 'olm lost rhythm']) {
      const ids = search(query).results.map((r) => r.techId);
      expect(new Set(ids.slice(0, 2)), query).toEqual(new Set(['olm-mage-recover', 'olm-melee-recover']));
    }
    for (const query of ['late swing', 'fix a late swing', 'olm late']) {
      expect(top(query).techId, query).toBe('olm-melee-recover');
    }
    for (const query of ['olm hit twice', 'double hit', 'resync', 'restart the melee lap', '3:1', 'olm 3:1']) {
      expect(top(query).techId, query).toBe('olm-melee-recover');
    }
    expect(top('restart the mage lap').techId).toBe('olm-mage-recover');
    expect(top('set up the melee lap').techId).toBe('olm-melee-setup');
  });

  it("finds the lessons for Olm's acid and flames by what players call them", () => {
    for (const query of ['olm acid', 'acid drip', 'acid walk', 'smothered in acid']) {
      expect(top(query).techId, query).toBe('olm-acid');
    }
    for (const query of ['flame wall', 'flame skip', 'fire wall', 'douse', 'olm flame', 'watering can']) {
      expect(top(query).techId, query).toBe('olm-flame-wall');
    }
    // The words for the lap's own tiles are still the lap's.
    expect(top('mid skip').techId).toBe('olm-melee-cycle');
    expect(top('right side').techId).toBe('olm-melee-cycle');
  });

  it('a ratio with no lesson is how to read a ratio, with no method asserted', () => {
    for (const ratio of ['13:0', '4:0', '2:0']) {
      expect(search(ratio, OLM), ratio).toEqual({ results: [], notation: { courseId: OLM } });
      expect(search(`olm ${ratio}`).notation, ratio).toEqual({ courseId: OLM });
      expect(search(ratio), ratio).toEqual({ results: [], notation: { courseId: null } });
    }
  });

  describe('the hands by their weapons', () => {
    /** The rows a query lists, in order. */
    const rows = (query: string, scope?: string) =>
      search(query, scope)
        .results.filter((r) => r.kind === 'method')
        .map((r) => r.title);
    const WEST = 'Shadow · West wall · 12:0';
    const EAST = 'Shadow · East wall · 8:1';

    it.each([
      'shadow',
      "Tumeken's shadow",
      '5-tick mage',
      '5 tick mage',
      '5t mage',
      'shadow method',
    ])('`%s` finds both Shadow rows, and a count or a wall one of them', (query) => {
      expect(rows(query, OLM)).toEqual([WEST, EAST]);
      for (const [more, row] of [
        ['12:0', WEST],
        ['west', WEST],
        ['8:1', EAST],
        ['east', EAST],
      ]) {
        expect(rows(`${query} ${more}`, OLM), more).toEqual([row]);
      }
    });

    it('finds the lap that explains PULL by the word on its sign, and never the separate practice', () => {
      for (const query of ['pull', 'PULL', 'practice']) {
        const found = search(query, OLM).results.map((each) => each.techId);
        expect(found).not.toContain('olm-shadow-west-pull');
        if (query !== 'practice') expect(found[0]).toBe('olm-shadow-west-lap');
      }
      const lap = lesson('olm-shadow-west-lap');
      expect(top('olm pull')).toMatchObject({ title: `${lap.title} (includes PULL)`, lapPart: 'PULL' });
    });

    it('says once what both Shadow laps share, and nothing over one of them or beside another method', () => {
      const shared = methodOf(OLM, '12:0 mage hand').intro;
      expect(shared).toBeTruthy();
      expect(methodOf(OLM, '8:1 mage hand').intro).toBe(shared);
      expect(search('shadow method', OLM).sharedIntro).toBe(shared);
      for (const query of ['12:0', 'shadow west', 'olm methods', 'mage hand']) {
        expect(search(query, OLM).sharedIntro, query).toBeUndefined();
      }
    });

    it.each([
      ['4t mage', 'Sanguinesti staff · 3:0'],
      ['sang', 'Sanguinesti staff · 3:0'],
      ['4t melee', 'Dragon hunter lance · 4:1'],
      ['lance', 'Dragon hunter lance · 4:1'],
      ['DHL', 'Dragon hunter lance · 4:1'],
      ['12:0', WEST],
      ['8:1', EAST],
    ])('`%s` finds %s first', (query, row) => {
      expect(rows(query, OLM)[0]).toBe(row);
      expect(rows(query)).toContain(row);
    });
  });

  it('matches a ratio only whole: `2:0` never matches `12:0`, nor `3:0` a longer one', () => {
    /** Olm with its 3:0 method counted as `player`:0 instead, and no other word for it. */
    const counted = (player: number): TrainingFight => ({
      ...course(OLM),
      lessons: () =>
        course(OLM)
          .lessons()
          .filter((l) => l.topic === '3:0 mage hand')
          .map((l) => ({
            ...l,
            topic: 'Mage hand',
            title: 'The cycle',
            aliases: [],
            method: { ...l.method!, aliases: [], pattern: { player, opponent: 0, explanation: 'Casts.' } },
          })),
    });
    const find = (query: string, player: number) => searchLessons([counted(player)], [], query, { courseId: OLM });
    expect(find('12:0', 12).results.length).toBeGreaterThan(0);
    expect(find('12:0', 12).notation).toBeNull();
    expect(find('2:0', 12)).toEqual({ results: [], notation: { courseId: OLM } });
    expect(find('12:0', 2)).toEqual({ results: [], notation: { courseId: OLM } });
    expect(search('3:0').results.length).toBeGreaterThan(0);
    expect(search('13:0').results).toEqual([]);
  });

  it('`olm full fight watch` fabricates no full fight', () => {
    expect(
      course(OLM)
        .lessons()
        .some((l) => l.purpose === 'fight'),
    ).toBe(false);
    const results = search('olm full fight watch').results;
    expect(results).toEqual([
      { kind: 'course', courseId: OLM, title: course(OLM).title, subtitle: expect.any(String) },
    ]);
    // Where a whole fight exists, the same words find it.
    expect(lesson(top('yama full fight').techId!).purpose).toBe('fight');
  });
});

describe('searchLessons: scope, modifiers and results', () => {
  it('searches within one course, and answers notation for that course only', () => {
    const olm = search('4:1', OLM).results;
    expect(olm.length).toBeGreaterThan(0);
    expect(olm.every((r) => r.courseId === OLM)).toBe(true);
    // Olm's methods never answer in another course.
    expect(search('4:1', 'zulrah')).toEqual({ results: [], notation: { courseId: 'zulrah' } });
    expect(search('3:1', 'zulrah').notation).toEqual({ courseId: 'zulrah' });
    expect(search('5:0', OLM).notation).toEqual({ courseId: OLM });
    // A course page lists its own lessons for modifiers alone; tours are the home's.
    const west = search('west drill', OLM).results;
    expect(west.length).toBeGreaterThan(0);
    expect(west.every((r) => r.filter?.choice === 'west' && r.mode === 'drill')).toBe(true);
    expect(search('tour', OLM).results.some((r) => r.kind === 'tour')).toBe(false);
  });

  it('lets a modifier refine but never empty a result', () => {
    for (const [subject, refined] of [
      ['olm 4:1', 'olm 4:1 step 9'],
      ['crystal burst', 'crystal burst west'],
      ['zulrah', 'zulrah full fight'],
      ['prayer spheres', 'prayer spheres east drill'],
      ['olm', 'olm drill'],
      ['bandos', 'bandos step 7'],
    ]) {
      expect(search(subject).results.length, subject).toBeGreaterThan(0);
      expect(search(refined).results.length, refined).toBeGreaterThan(0);
    }
    expect(top('crystal burst west').techId).toBe(top('crystal burst').techId);
  });

  it('never invents a setup, a step or a whole fight a lesson does not have', () => {
    const queries = [
      'crystal burst west',
      'prayer spheres east drill',
      'zulrah west watch',
      'zulrah east',
      'yama west',
      'olm west',
      'olm east hit drill',
      '4:1 west drill',
      'olm 4:1 step 9',
      'bandos step 7',
      'olm full fight watch',
      'zulrah full fight',
    ];
    for (const query of queries) {
      for (const r of search(query).results) {
        if (r.kind === 'lesson' || r.kind === 'exercise') {
          const l = lesson(r.techId!);
          if (r.filter)
            expect(
              l.variations?.some((v) => v.setup === r.filter!.choice),
              query,
            ).toBe(true);
          else if (!l.filter) expect(r.subtitle, query).not.toMatch(/Wall:/);
          if (r.variation !== undefined) expect(l.variations?.[r.variation], query).toBeDefined();
          if (/full fight/.test(query)) expect(l.purpose, query).toBe('fight');
        }
        expect(r.subtitle, query).not.toMatch(/Step [79]\b/);
      }
    }
    expect(search('crystal burst west').results.every((r) => !r.filter)).toBe(true);
    expect(search('prayer spheres east drill').results.every((r) => !r.filter)).toBe(true);
  });

  it('returns each result once, each with its scope and starting point', () => {
    const queries = [
      '4:1',
      'olm',
      'shadow',
      'cover',
      'tour',
      'prayer',
      'olm methods watch',
      'olm step 2',
      'yama fire first watch',
      'zulrah green',
      'bandos door altar guided',
    ];
    for (const query of queries) {
      const results = search(query).results;
      expect(results.length, query).toBeGreaterThan(0);
      const keys = results.map((r) => [r.kind, r.courseId, r.techId, r.tourId, r.title].join('|'));
      expect(new Set(keys).size, query).toBe(keys.length);
      for (const r of results) {
        expect(r.subtitle.trim(), query).not.toBe('');
        if (r.courseId) expect(r.subtitle.startsWith(course(r.courseId).title), query).toBe(true);
      }
    }
    expect(top('zulrah green').subtitle).toBe(
      `Zulrah · Walkthrough · Step 2 · Example: ${variationWith('zulrah-protection-prayer', 'Green')!.name}`,
    );
  });

  it("finds the Olm method lessons by the tile packs' names, which the lessons no longer say", () => {
    for (const [query, ids] of [
      ['pinky', ['olm-mage-drag', 'olm-mage-cycle', 'olm-mage-splash', 'olm-melee-cycle']],
      ['thumb', ['olm-melee-cycle', 'olm-melee-setup', 'olm-melee-recover']],
      ['mage back', ['olm-mage-cycle', 'olm-mage-splash']],
      ['mage far', ['olm-mage-splash', 'olm-mage-repeat']],
      ['mage mid', ['olm-mage-drag', 'olm-melee-cycle']],
    ] as const) {
      expect(
        search(query).results.map((r) => r.techId),
        query,
      ).toEqual(expect.arrayContaining([...ids]));
    }
    // The style the first cast needs, by either style's name.
    for (const query of ['olm accurate', 'olm longrange', 'attack style']) {
      expect(top(query).techId, query).toBe('olm-mage-drag');
    }
    // A pack name shared by both methods does not put the melee hand's lessons before the mage hand's.
    expect(top('mage hand')).toMatchObject({ kind: 'method', title: 'Sanguinesti staff · 3:0' });
  });

  it('finds a lesson by the words only its removed Guided line had', () => {
    expect(search('spellbook').results.map((r) => r.techId)).toEqual(
      expect.arrayContaining(['yama-flare-pair', 'yama-mage-flares', 'yama-mage-phase']),
    );
  });

  it('gives every tour result its stable tour id', () => {
    const ids = new Set(TOURS.map((t) => t.id));
    const tourResults = ['tour', 'tours', 'simulator', 'plugins', 'advanced', 'getting started'].flatMap((query) =>
      search(query).results.filter((r) => r.kind === 'tour'),
    );
    expect(tourResults.length).toBeGreaterThanOrEqual(TOURS.length);
    for (const r of tourResults) {
      expect(r.tourId).toBeDefined();
      expect(ids.has(r.tourId!)).toBe(true);
      expect(r.title).toBe(TOURS.find((t) => t.id === r.tourId)?.title);
    }
    expect(search('tour').results.map((r) => r.tourId)).toEqual(TOURS.map((t) => t.id));
    expect(top('plugins')).toMatchObject({ kind: 'tour', tourId: 'plugins' });
    // Only tours carry one.
    expect(search('4:1').results.some((r) => r.tourId !== undefined)).toBe(false);
  });

  it('returns nothing for an empty query', () => {
    expect(search('')).toEqual({ results: [], notation: null });
    expect(search('   ')).toEqual({ results: [], notation: null });
  });
});
