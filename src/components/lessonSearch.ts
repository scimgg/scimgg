import type { ActiveSetupFilter, SetupChoice, SetupFilter } from '../training/model';
import type { TechListing } from '../training/sessionView';
import type { Tutorial } from '../tutorial/types';
import { type MethodPath, methodName, type TrainingFight, trainingIndex } from './trainingCourses';

/*
 * Lessons search: one pure function over the shipped catalog's own metadata (course names and aliases,
 * start-here terms, method details, lesson titles, aliases, teaching, variation names and aliases, setup
 * choices). It never names an encounter. Plan §9, "Search contract".
 *
 * The query is read as a subject (an encounter, method, skill, weapon, mechanic or authored example)
 * plus modifiers (watch, guided, drill, step N, full cycle, whole fight, methods, a setup choice). A
 * modifier only refines what the subject found: it never empties the result, and it never gives a
 * lesson a setup, a step or a whole fight it does not have.
 */

export type LessonSearchTour = Pick<Tutorial, 'id' | 'title' | 'description'>;

export interface LessonSearchResult {
  readonly kind: 'course' | 'method' | 'lesson' | 'exercise' | 'tour';
  /** `TrainingFight.id`, the base encounter kind. */
  readonly courseId?: string;
  /**
   * The lesson's Tech, which selecting the result opens. On a `method` result, the method's first step, or
   * its whole-cycle step for a query that asks for that (`methodOpens`); the subtitle names the same lesson.
   */
  readonly techId?: string;
  /** The tour's stable id (`Tutorial.id`), the one it launches with. Set on every `tour` result. */
  readonly tourId?: string;
  /** One authored example world, only when the query names it. */
  readonly variation?: number;
  /** A setup choice the query names that the lesson really has. */
  readonly filter?: ActiveSetupFilter;
  /** The mode a modifier named, to pre-select; never a launch. */
  readonly mode?: 'watch' | 'guided' | 'drill';
  /** The part of the lesson's lap the query names by its word on the sign ("PULL"): its example opens on it. */
  readonly lapPart?: string;
  readonly title: string;
  /** Scope and starting point ("Zulrah · Walkthrough · Step 2 · Example: Green Zulrah"). */
  readonly subtitle: string;
}

export interface LessonSearchOutcome {
  readonly results: readonly LessonSearchResult[];
  /** Set when several methods match and they, and every other match, share one line of advice: said once, over them. */
  readonly sharedIntro?: string;
  /**
   * A ratio-shaped query ("4:0", "3:1") with no playable match: explain how a ratio reads, in the
   * course searched or named (null: none), and never name a method for it.
   */
  readonly notation: { readonly courseId: string | null } | null;
}

type Mode = NonNullable<LessonSearchResult['mode']>;

const MODES: Readonly<Record<string, Mode>> = {
  watch: 'watch',
  example: 'watch',
  examples: 'watch',
  guided: 'guided',
  drill: 'drill',
  drills: 'drill',
  practice: 'drill',
  practise: 'drill',
};
const CYCLE_WORDS = new Set(['full', 'whole', 'cycle', 'cycles', 'lap', 'laps']);
const METHOD_WORDS = new Set(['method', 'methods', 'route', 'routes']);
const IGNORED = new Set(['lesson', 'lessons']);
const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'and',
  'or',
  'in',
  'on',
  'at',
  'for',
  'with',
  'from',
  'by',
  'my',
  'me',
  'i',
  'how',
  'do',
  'is',
  'it',
]);

const isRatio = (word: string) => /^\d+:\d+$/.test(word);

/** Lower case, without accents, possessives or punctuation; a ratio stays one word ("4 : 1" → "4:1"). */
function words(text: string | null | undefined): string[] {
  if (!text) return [];
  return (
    text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/'s\b/g, '')
      .replace(/'/g, '')
      .replace(/(\d+)\s*:\s*(\d+)/g, '$1:$2')
      .match(/\d+:\d+|[a-z0-9]+/g) ?? []
  );
}

/* Field strength: a name, a line about it, or prose. */
const NAME = 3;
const LINE = 2;
const PROSE = 1;
interface Field {
  readonly words: readonly string[];
  readonly strength: number;
}
const field = (strength: number, ...texts: (string | null | undefined)[]): Field => ({
  words: texts.flatMap(words),
  strength,
});

/* Match type: a whole word, a word's beginning, or inside a word. */
const WHOLE = 3;
const PREFIX = 2;
const INFIX = 1;

const sameWord = (a: string, b: string) =>
  a === b || (a.length > 3 && b === `${a}s`) || (b.length > 3 && a === `${b}s`);

/** How `token` matches one word: a ratio or a number only exactly, a word whole, by its start or inside. */
function matchWord(token: string, word: string): number {
  if (/^[\d:]+$/.test(token)) return token === word ? WHOLE : 0;
  if (sameWord(token, word)) return WHOLE;
  if (token.length < 3) return 0;
  if (word.startsWith(token)) return PREFIX;
  return word.includes(token) ? INFIX : 0;
}

/** The best match of `token` in `fields`, by match type then field strength; a ratio only in a name. */
function bestMatch(token: string, fields: readonly Field[]): { type: number; strength: number } {
  let best = { type: 0, strength: 0 };
  for (const f of fields) {
    if (isRatio(token) && f.strength < NAME) continue;
    for (const word of f.words) {
      const type = matchWord(token, word);
      if (type > best.type || (type === best.type && type > 0 && f.strength > best.strength))
        best = { type, strength: f.strength };
    }
  }
  return best;
}

const ratioOf = (pattern: { readonly player: number; readonly opponent: number } | undefined) =>
  pattern ? `${pattern.player}:${pattern.opponent}` : undefined;
const choiceNames = (choice: SetupChoice) => [choice.id, choice.label, ...(choice.aliases ?? [])];

/** The query read once: its modifiers, the courses it names, and what is left to match. */
interface Query {
  /** Words every match must have. */
  readonly required: readonly string[];
  /** Modifier words that also rank: setup choices, start-here terms, full-cycle words. */
  readonly optional: readonly string[];
  readonly ratio: string | null;
  readonly step: number | null;
  readonly mode: Mode | null;
  readonly wholeFight: boolean;
  readonly fullCycle: boolean;
  readonly methodsOnly: boolean;
  /** Setup choice names the query uses, in query order (normalized, words joined by a space). */
  readonly setups: readonly string[];
  /** Start-here terms the query uses (normalized). */
  readonly beginnerTerms: ReadonlySet<string>;
  /** The courses the query names by title or alias. */
  readonly named: readonly TrainingFight[];
}

function parse(query: string, courses: readonly TrainingFight[]): Query {
  const raw = words(query);
  const used = new Array<boolean>(raw.length).fill(false);
  const optional = new Set<number>();
  /** Finds `phrase` among unused words; its last word may be a prefix when it ends the query (still typing). */
  const find = (phrase: readonly string[], prefixAtEnd = false): number => {
    if (!phrase.length) return -1;
    for (let at = 0; at + phrase.length <= raw.length; at++) {
      const fits = phrase.every((word, i) => {
        const index = at + i;
        if (used[index] || optional.has(index)) return false;
        if (raw[index] === word) return true;
        const last = i === phrase.length - 1 && index === raw.length - 1;
        return prefixAtEnd && last && raw[index].length >= 3 && word.startsWith(raw[index]);
      });
      if (fits) return at;
    }
    return -1;
  };

  let step: number | null = null;
  raw.forEach((word, i) => {
    const glued = /^step(\d+)$/.exec(word);
    if (glued) {
      step = Number(glued[1]);
      used[i] = true;
    } else if (word === 'step' && /^\d+$/.test(raw[i + 1] ?? '')) {
      step = Number(raw[i + 1]);
      used[i] = used[i + 1] = true;
    }
  });

  const named: TrainingFight[] = [];
  for (const course of courses) {
    for (const name of [course.title, ...(course.aliases ?? [])]) {
      const phrase = words(name);
      for (let at = find(phrase, true); at >= 0; at = find(phrase, true)) {
        for (let i = 0; i < phrase.length; i++) used[at + i] = true;
        if (!named.includes(course)) named.push(course);
      }
    }
  }
  const subject = named.length ? named : courses;

  let mode: Mode | null = null;
  let methodsOnly = false;
  raw.forEach((word, i) => {
    if (used[i]) return;
    if (MODES[word]) mode = MODES[word];
    else if (METHOD_WORDS.has(word)) methodsOnly = true;
    else if (!IGNORED.has(word)) return;
    used[i] = true;
  });
  const fightAt = raw.findIndex((word, i) => !used[i] && word === 'fight');
  const wholeAt = raw.findIndex((word, i) => !used[i] && (word === 'full' || word === 'whole'));
  const wholeFight = fightAt >= 0 && wholeAt >= 0;
  if (wholeFight) used[fightAt] = used[wholeAt] = true;

  const markOptional = (phrase: readonly string[]): boolean => {
    const at = find(phrase);
    if (at < 0) return false;
    for (let i = 0; i < phrase.length; i++) optional.add(at + i);
    return true;
  };
  const beginnerTerms = new Set<string>();
  const terms = subject.flatMap((c) => c.startHere?.terms ?? []).map(words);
  for (const term of terms.sort((a, b) => b.length - a.length))
    if (markOptional(term)) beginnerTerms.add(term.join(' '));
  const setupMatches: { at: number; name: string }[] = [];
  const setupNames = subject
    .flatMap((c) => [c.filter, ...c.lessons().map((l) => l.filter)])
    .flatMap((f) => f?.choices.flatMap(choiceNames) ?? [])
    .map(words);
  for (const name of [...new Set(setupNames.map((n) => n.join(' ')))].sort((a, b) => b.length - a.length)) {
    const phrase = name.split(' ');
    for (let at = find(phrase); at >= 0; at = find(phrase)) {
      for (let i = 0; i < phrase.length; i++) optional.add(at + i);
      setupMatches.push({ at, name });
    }
  }
  let fullCycle = false;
  raw.forEach((word, i) => {
    if (used[i] || optional.has(i) || !CYCLE_WORDS.has(word)) return;
    fullCycle = true;
    optional.add(i);
  });

  const left = (keep: (i: number) => boolean) => raw.filter((word, i) => !used[i] && keep(i) && !STOPWORDS.has(word));
  return {
    required: left((i) => !optional.has(i)),
    optional: left((i) => optional.has(i)),
    ratio: raw.find(isRatio) ?? null,
    step,
    mode,
    wholeFight,
    fullCycle,
    methodsOnly,
    setups: setupMatches.sort((a, b) => a.at - b.at).map((m) => m.name),
    beginnerTerms,
    named,
  };
}

/** One thing a result can name, before it is matched. */
interface Candidate {
  readonly kind: LessonSearchResult['kind'];
  readonly title: string;
  readonly fields: readonly Field[];
  /** Its course and their order in `courses`; tours come after every course. */
  readonly course?: TrainingFight;
  readonly courseOrder: number;
  /** Its order on the course page. */
  place: number;
  readonly lesson?: TechListing;
  readonly method?: MethodPath;
  readonly tour?: LessonSearchTour;
  /** Its number on its walkthrough or method, when that has more than one step. */
  readonly step?: number;
  readonly fullCycle?: boolean;
  /** Fields that say what it is (title, topic, method): a word in them never picks an example world. */
  readonly identity?: readonly Field[];
  /** The subtitle's scope, before any example or setup. */
  readonly scope: string;
  readonly startHere?: boolean;
}

/** A candidate the query matched: how well, and what its modifiers resolved to. */
interface Hit {
  readonly candidate: Candidate;
  readonly quality: number;
  readonly strength: number;
  readonly fit: number;
  readonly filter?: ActiveSetupFilter;
  readonly filterLabel?: string;
  readonly variation?: { readonly index: number; readonly name: string };
}

/** A method as its row names it: with its count, where that is not in the name already. */
function methodTitle(method: MethodPath): string {
  const name = methodName(method);
  return name === method.topic ? name : [name, ratioOf(method.details?.pattern)].filter(Boolean).join(' · ');
}

/** The lesson's own title already says it is the whole thing. */
const saysWhole = ({ title }: TechListing) => words(title).some((word) => word === 'full' || word === 'whole');

function methodFields(method: MethodPath, setupWords: readonly string[]): Field[] {
  const d = method.details;
  return [
    field(NAME, method.topic, ...(d?.aliases ?? []), ratioOf(d?.pattern), ...setupWords),
    field(LINE, method.payoff, d?.target, d?.weapon, d?.where),
    field(PROSE, method.intro),
  ];
}

/** The setup choice names of the worlds `lessons` have, for matching a choice the query names. */
function setupWords(lessons: readonly TechListing[]): string[] {
  return lessons.flatMap((l) => {
    const setups = new Set((l.variations ?? []).map((v) => v.setup));
    return l.filter?.choices.filter((c) => setups.has(c.id)).flatMap(choiceNames) ?? [];
  });
}

/** Every method, lesson and course row of `course`, in page order. */
function courseCandidates(course: TrainingFight, courseOrder: number): Candidate[] {
  const lessons = course.lessons();
  const index = trainingIndex(lessons, course.topicOrder ?? []);
  const out: Candidate[] = [];
  const placed = new Set<string>();
  const courseScope = course.title;

  const addLesson = (lesson: TechListing, where: { path?: boolean; method?: MethodPath; step?: number }) => {
    if (placed.has(lesson.id)) return;
    placed.add(lesson.id);
    const fullCycle = !!where.method && where.method.fullCycle?.id === lesson.id;
    const stepLabel = where.step ? `Step ${where.step}` : undefined;
    const place =
      lesson.presentation === 'phase'
        ? ['Phase']
        : lesson.purpose === 'fight'
          ? ['Full fight']
          : where.path
            ? ['Walkthrough', stepLabel]
            : where.method
              ? [methodTitle(where.method), stepLabel, fullCycle && !saysWhole(lesson) ? 'Whole cycle' : undefined]
              : ['Exercise', lesson.exerciseGroup];
    const kind =
      where.path || where.method || lesson.purpose === 'fight' || lesson.presentation ? 'lesson' : 'exercise';
    const d = lesson.method;
    const variations = lesson.variations ?? [];
    const identity = [
      field(NAME, lesson.title, lesson.topic, ...(d?.aliases ?? [])),
      field(LINE, d?.target, d?.weapon),
    ];
    const teaching = [lesson.teaching, ...variations.map((v) => v.teaching)].flatMap((t) =>
      t ? [t.opening, t.focus, t.ending] : [],
    );
    out.push({
      kind,
      title: lesson.title,
      course,
      courseOrder,
      place: out.length,
      lesson,
      ...(where.method ? { method: where.method } : {}),
      ...(where.step ? { step: where.step } : {}),
      fullCycle,
      identity,
      fields: [
        field(
          NAME,
          lesson.title,
          lesson.topic,
          ...(lesson.aliases ?? []),
          ...(d?.aliases ?? []),
          ratioOf(d?.pattern),
          ...variations.flatMap((v) => [v.name, ...v.aliases]),
          ...setupWords([lesson]),
        ),
        field(
          LINE,
          lesson.about,
          lesson.topicInfo?.payoff,
          lesson.exerciseGroup,
          d?.target,
          d?.weapon,
          ...(lesson.startHere ?? []),
        ),
        field(PROSE, lesson.topicInfo?.intro, ...teaching),
      ],
      scope: [courseScope, ...place].filter(Boolean).join(' · '),
      ...(lesson.startHere ? { startHere: true } : {}),
    });
  };

  index.path.forEach((lesson, i) => {
    addLesson(lesson, { path: true, ...(index.path.length > 1 ? { step: i + 1 } : {}) });
  });
  for (const method of index.methods) {
    out.push({
      kind: 'method',
      title: methodTitle(method),
      course,
      courseOrder,
      place: out.length,
      method,
      fields: methodFields(method, setupWords(method.steps)),
      scope: [courseScope, 'Method', method.steps.length === 1 ? '1 step' : `${method.steps.length} steps`].join(' · '),
    });
    const numbered = method.steps.length > 1;
    const stepOf = (lesson: TechListing) => method.steps.indexOf(lesson) + 1;
    if (method.fullCycle)
      addLesson(method.fullCycle, { method, ...(numbered ? { step: stepOf(method.fullCycle) } : {}) });
    for (const lesson of method.steps) addLesson(lesson, { method, ...(numbered ? { step: stepOf(lesson) } : {}) });
  }
  for (const group of index.topics.values()) for (const lesson of group) addLesson(lesson, {});
  for (const lesson of index.fights) addLesson(lesson, {});
  for (const lesson of lessons) addLesson(lesson, {});

  const startHere = lessons.find((l) => l.startHere);
  out.push({
    kind: 'course',
    title: course.title,
    course,
    courseOrder,
    place: out.length,
    fields: [
      field(NAME, course.title, ...(course.aliases ?? [])),
      field(LINE, course.subtitle, course.summary),
      field(PROSE, course.intro, course.keywords),
    ],
    scope: [
      course.subtitle,
      'Course',
      lessons.length === 1 ? '1 lesson' : `${lessons.length} lessons`,
      startHere ? `Starts with ${startHere.title}` : undefined,
    ]
      .filter(Boolean)
      .join(' · '),
  });
  return out;
}

function tourCandidates(tours: readonly LessonSearchTour[], courseOrder: number): Candidate[] {
  return tours.map((tour, place) => ({
    kind: 'tour',
    title: tour.title,
    courseOrder,
    place,
    tour,
    fields: [field(NAME, tour.title, 'simulator tour'), field(LINE, tour.description)],
    scope: 'Simulator tour',
  }));
}

/** The setup choice the query names for a lesson or method with `filter`, by the query's last such name. */
function namedChoice(filter: SetupFilter | null | undefined, q: Query): SetupChoice | undefined {
  if (!filter) return undefined;
  for (const name of [...q.setups].reverse()) {
    const choice = filter.choices.find((c) => choiceNames(c).some((n) => words(n).join(' ') === name));
    if (choice) return choice;
  }
  return undefined;
}

/**
 * Resolves a candidate's modifiers: the setup filter (null when the query names a choice the lesson
 * has a dimension for but no world of), and an example world the query names uniquely.
 */
function resolve(
  c: Candidate,
  q: Query,
  tokens: readonly string[],
): Pick<Hit, 'filter' | 'filterLabel' | 'variation'> | null {
  const steps = c.lesson ? [c.lesson] : c.kind === 'method' ? (c.method?.steps ?? []) : [];
  const withFilter = steps.find((l) => l.filter);
  let filter: ActiveSetupFilter | undefined;
  let filterLabel: string | undefined;
  let choiceWords: string[] = [];
  if (withFilter?.filter) {
    const choice = namedChoice(withFilter.filter, q);
    if (choice) {
      const has = steps.some((l) => (l.variations ?? []).some((v) => v.setup === choice.id));
      if (!has) return null;
      filter = { encounter: withFilter.encounter, key: withFilter.filter.key, choice: choice.id };
      filterLabel = `${withFilter.filter.label}: ${choice.label}`;
      choiceWords = choiceNames(choice).flatMap(words);
    }
  }
  if (c.kind === 'course' && c.course?.filter) {
    const choice = namedChoice(c.course.filter, q);
    const encounter = c.course.lessons().find((l) => l.filter)?.encounter;
    if (choice && encounter) {
      filter = { encounter, key: c.course.filter.key, choice: choice.id };
      filterLabel = `${c.course.filter.label}: ${choice.label}`;
    }
  }
  let variation: Hit['variation'];
  if (c.lesson?.variations?.length) {
    const identity = c.identity ?? [];
    const own = tokens.filter((t) => !choiceWords.includes(t) && bestMatch(t, identity).type !== WHOLE);
    const worlds = c.lesson.variations.filter((v) => !filter || v.setup === filter.choice);
    const scored = worlds.map((v) => {
      const names = [v.name, ...v.aliases].flatMap(words);
      return { v, score: own.filter((t) => names.some((w) => sameWord(t, w))).length };
    });
    const best = Math.max(0, ...scored.map((s) => s.score));
    const top = scored.filter((s) => s.score === best);
    if (best > 0 && top.length === 1) variation = { index: top[0].v.index, name: top[0].v.name };
  }
  return {
    ...(filter ? { filter } : {}),
    ...(filterLabel ? { filterLabel } : {}),
    ...(variation ? { variation } : {}),
  };
}

/** Matches `tokens` against each candidate: every token must match one of its fields. */
function match(candidates: readonly Candidate[], q: Query, tokens: readonly string[]): Hit[] {
  const hits: Hit[] = [];
  for (const c of candidates) {
    let quality = 0;
    let strength = 0;
    let missing = false;
    for (const token of tokens) {
      const best = bestMatch(token, c.fields);
      if (!best.type) {
        missing = true;
        break;
      }
      quality += best.type;
      strength += best.strength;
    }
    if (missing) continue;
    const resolved = resolve(c, q, [...q.required, ...q.optional]);
    if (!resolved) continue;
    const fit = (resolved.filter ? 1 : 0) + (resolved.variation ? 1 : 0) + (q.fullCycle && c.fullCycle ? 1 : 0);
    hits.push({ candidate: c, quality, strength, fit, ...resolved });
  }
  return hits;
}

/** Keeps the hits `keep` accepts, unless none is: a modifier refines, never empties. */
function refine(hits: Hit[], keep: (hit: Hit) => boolean): { hits: Hit[]; applied: boolean } {
  const kept = hits.filter(keep);
  return kept.length ? { hits: kept, applied: true } : { hits, applied: false };
}

const isPlayable = (kind: LessonSearchResult['kind']) => kind === 'method' || kind === 'lesson' || kind === 'exercise';

/**
 * The step a method's own result opens, and how its subtitle says so: its first, where a new learner
 * starts, unless the query asks for the whole cycle in so many words, by its ratio, or to drill it.
 */
function methodOpens(method: MethodPath, q: Query): { readonly step: TechListing; readonly says: string } {
  const { fullCycle, steps } = method;
  return fullCycle && (q.fullCycle || q.ratio !== null || q.mode === 'drill')
    ? { step: fullCycle, says: `${saysWhole(fullCycle) ? 'Opens' : 'Whole cycle'}: ${fullCycle.title}` }
    : { step: steps[0], says: `Opens: ${steps[0].title}` };
}

function toResult(hit: Hit, q: Query): LessonSearchResult {
  const c = hit.candidate;
  const opens = c.kind === 'method' && c.method ? methodOpens(c.method, q) : undefined;
  const start = [
    opens?.says,
    c.startHere && q.beginnerTerms.size ? 'Start here' : undefined,
    hit.filterLabel,
    hit.variation ? `Example: ${hit.variation.name}` : undefined,
  ].filter(Boolean);
  const techId = c.lesson?.id ?? opens?.step.id;
  // A part whose word is a number ("3") is no name to find it by.
  const part = c.lesson?.lap?.parts.find(
    ({ label }) => /^[a-z]+$/i.test(label) && q.required.includes(label.toLowerCase()),
  )?.label;
  return {
    kind: c.kind,
    ...(c.course ? { courseId: c.course.id } : {}),
    ...(techId ? { techId } : {}),
    ...(c.tour ? { tourId: c.tour.id } : {}),
    ...(hit.variation ? { variation: hit.variation.index } : {}),
    ...(hit.filter ? { filter: hit.filter } : {}),
    ...(q.mode && isPlayable(c.kind) ? { mode: q.mode } : {}),
    ...(part && (!q.mode || q.mode === 'watch') ? { lapPart: part } : {}),
    title: part ? `${c.title} (includes ${part})` : c.title,
    subtitle: [c.course && c.kind === 'course' ? c.course.title : undefined, c.scope, ...start]
      .filter(Boolean)
      .join(' · '),
  };
}

/**
 * Searches the Lessons directory, or one course of it with `scope`. Pure: it reads the catalog and
 * returns what to show; selecting a result opens it, and nothing here launches anything.
 *
 * Order: whole words above word starts above substrings; then results that fit more of the query's
 * modifiers (a named setup the lesson has, a named example world, the whole cycle when asked for);
 * then names above lines above prose; then a lesson or method above a whole course; then
 * course order and page order, where a method's whole-cycle step leads its row when the query asks to
 * play (a mode, setup, cycle or step) and follows it otherwise.
 */
export function searchLessons(
  courses: readonly TrainingFight[],
  tours: readonly LessonSearchTour[],
  query: string,
  scope?: { courseId: string },
): LessonSearchOutcome {
  const inScope = scope ? courses.filter((c) => c.id === scope.courseId) : courses;
  const q = parse(query, inScope);
  const global = !scope;
  const subject = q.named.length ? q.named : inScope;
  const all = subject.flatMap((course) => courseCandidates(course, courses.indexOf(course)));
  const playIntent = !!(q.mode || q.setups.length || q.fullCycle || q.step);
  for (const c of all) {
    // A method's whole-cycle step and its row trade places by what the query asks for.
    if (c.kind === 'method' && playIntent) c.place += 1;
    else if (c.fullCycle && playIntent) c.place -= 1;
  }
  const searchable = all.filter((c) => c.kind !== 'course' || (global && !q.named.length));
  if (global && !q.named.length) searchable.push(...tourCandidates(tours, courses.length));

  let hits: Hit[] = [];
  // Beginner intent: only start-here terms (and modifiers) on a course that has a start-here lesson.
  if (!q.required.length && q.beginnerTerms.size) {
    const starts = subject.filter((c) => c.startHere?.terms.some((t) => q.beginnerTerms.has(words(t).join(' '))));
    const ids = new Set(starts.map((c) => c.startHere?.techId));
    hits = match(
      all.filter((c) => c.lesson && ids.has(c.lesson.id)),
      q,
      [],
    );
  }
  const strict = [...q.required, ...q.optional];
  let refinable = false;
  if (!hits.length && strict.length) {
    hits = match(searchable, q, strict);
    refinable = true;
  }
  if (!hits.length && q.required.length && q.optional.length) hits = match(searchable, q, q.required);
  if (refinable && hits.length) {
    if (q.methodsOnly) hits = refine(hits, (h) => h.candidate.kind === 'method').hits;
    if (q.step !== null) {
      const stepped = refine(hits, (h) => h.candidate.step === q.step);
      if (stepped.applied) hits = stepped.hits;
    }
    if (q.wholeFight) hits = refine(hits, (h) => h.candidate.lesson?.purpose === 'fight').hits;
  } else if (!hits.length && !q.required.length && (q.named.length || scope)) {
    // The course alone is the subject: its modifiers pick from its page, or it is the result.
    hits = match(
      all.filter((c) => c.kind === 'method' || c.lesson),
      q,
      [],
    );
    let applied = false;
    const apply = (keep: (hit: Hit) => boolean) => {
      const refined = refine(hits, keep);
      hits = refined.hits;
      applied ||= refined.applied;
    };
    if (q.methodsOnly) apply((h) => h.candidate.kind === 'method');
    if (q.step !== null) apply((h) => h.candidate.step === q.step);
    if (q.wholeFight) apply((h) => h.candidate.lesson?.purpose === 'fight');
    if (q.fullCycle) apply((h) => !!h.candidate.fullCycle);
    if (!applied)
      hits = global
        ? match(
            all.filter((c) => c.kind === 'course'),
            q,
            [],
          )
        : hits.filter((h) => h.candidate.lesson);
  }

  let notation: LessonSearchOutcome['notation'] = null;
  if (q.ratio && !hits.some((h) => isPlayable(h.candidate.kind))) {
    const owner = scope ? inScope[0] : q.named[0];
    notation = { courseId: scope?.courseId ?? owner?.id ?? null };
  }

  const rank = (kind: LessonSearchResult['kind']) => (kind === 'course' ? 1 : 0);
  hits.sort(
    (a, b) =>
      b.quality - a.quality ||
      b.fit - a.fit ||
      b.strength - a.strength ||
      rank(a.candidate.kind) - rank(b.candidate.kind) ||
      a.candidate.courseOrder - b.candidate.courseOrder ||
      a.candidate.place - b.candidate.place,
  );
  const seen = new Set<string>();
  const results: LessonSearchResult[] = [];
  for (const hit of hits) {
    const result = toResult(hit, q);
    const key = [result.kind, result.courseId, result.techId, result.tourId, result.title].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(result);
  }
  const methods = hits.filter((h) => h.candidate.kind === 'method');
  const intro = methods[0]?.candidate.method?.intro;
  const shared = methods.length > 1 && intro && hits.every((h) => h.candidate.method?.intro === intro);
  return { results, ...(shared ? { sharedIntro: intro } : {}), notation };
}
