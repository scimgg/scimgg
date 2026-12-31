import { baseEncounterKind, isEncounterListed } from '../encounters/catalog';
import { encounterPresentationModuleForKind } from '../encounters/presentationModules';
import { encounterRegistry } from '../encounters/registry';
import { RETIRED_LESSONS, TECHS } from '../training/catalog';
import type { MethodDetails, SetupFilter, Tech, TrainingMenu, TrainingTopic } from '../training/model';
import type { PracticePathRef, TechProgress } from '../training/progress';
import { listTechs, type TechListing, topicOrder } from '../training/sessionView';

/** The chooser reads a fight's lessons on entry, so current practice facts are not cached with its name. */
export interface TrainingFight {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  intro?: string;
  keywords: string;
  topicOrder?: readonly string[];
  /*
   * Course metadata from the binding's `trainingMenu`, set only when every lesson of the course
   * shares one menu (a course of several kinds with different menus has none at this level; each
   * listing still carries its own).
   */
  /** Other words a learner searches the course by. */
  aliases?: readonly string[];
  /** The beginner's lesson and the terms that mean it. */
  startHere?: TrainingMenu['startHere'];
  /** The setup filter the course's lessons can be narrowed by. */
  filter?: SetupFilter;
  lessons: () => readonly TechListing[];
}

let catalog: readonly TrainingFight[] | undefined;
/**
 * One row per trained base fight, in the same descriptor order as Encounters. Never index untrained
 * contracts, nor an unlisted encounter (`catalog.ts`), which offers no training until it is listed.
 */
export function trainingFights(): readonly TrainingFight[] {
  if (catalog) return catalog;
  const byKind = new Map<string, Tech[]>();
  for (const tech of TECHS) {
    // Separate practice is offered after a miss only (`Tech.practiceFor`): no list, step, count or search has it.
    if (tech.practiceFor !== undefined || !isEncounterListed(tech.situation.encounter)) continue;
    const kind = baseEncounterKind(tech.situation.encounter);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind)!.push(tech);
  }
  catalog = encounterRegistry.getRegisteredKinds().flatMap((id) => {
    const techs = byKind.get(id);
    const desc = encounterRegistry.getDescriptor(id);
    if (!techs || !desc) return [];
    const meta = encounterPresentationModuleForKind(id)?.presentation;
    const kinds = [...new Set(techs.map((t) => t.situation.encounter))];
    const copy = techs.map((t) => t.situation.trainingMenu);
    const subtitles = new Set(copy.map((c) => c?.subtitle));
    const summaries = new Set(copy.map((c) => c?.summary));
    const intros = new Set(copy.map((c) => c?.intro));
    const contracts = desc.variants?.filter((v) => kinds.includes(v.encounterKind));
    const menus = new Set(copy);
    const menu = menus.size === 1 ? copy[0] : undefined;
    return [
      {
        id,
        title: meta?.title ?? desc.displayName,
        // A single phase's billing must not describe a whole multi-stage course.
        subtitle: subtitles.size === 1 ? copy[0]?.subtitle : undefined,
        summary: summaries.size === 1 && copy[0]?.summary ? copy[0].summary : (meta?.blurb ?? desc.description),
        intro: intros.size === 1 ? copy[0]?.intro : undefined,
        keywords: [
          desc.displayName,
          desc.description,
          meta?.tagline,
          ...subtitles,
          ...summaries,
          ...(contracts?.map((v) => `${v.name} ${v.subtitle}`) ?? []),
        ].join(' '),
        topicOrder: [...new Set(kinds.flatMap((kind) => topicOrder(techs, kind)))],
        ...(menu?.aliases ? { aliases: menu.aliases } : {}),
        ...(menu?.startHere ? { startHere: menu.startHere } : {}),
        ...(menu?.filter ? { filter: menu.filter } : {}),
        lessons: () => kinds.flatMap((kind) => listTechs(techs, kind)),
      },
    ];
  });
  return catalog;
}

export function trainingCourseForEncounterKind(kind: string | null | undefined) {
  return kind ? trainingFights().find((f) => f.id === baseEncounterKind(kind)) : undefined;
}

/** Name the fight as the chooser does. The app owns navigation out of the encounter. */
export function trainingDestinations(kind: string | null | undefined, onReturn: () => void) {
  const course = trainingCourseForEncounterKind(kind);
  return course && { fightName: course.title, returnLabel: 'Return to Lobby', onReturn };
}

/**
 * Whether an encounter offers training: a Tech for exactly this kind. A contract stays distinct:
 * the base fight's lessons do not teach a selected contract. An unlisted encounter has no course, so
 * no Train action either.
 */
export function hasTrainingForEncounter(kind: string): boolean {
  return isEncounterListed(kind) && TECHS.some((tech) => tech.situation.encounter === kind);
}

/**
 * One method of an exact encounter kind: its `method` Techs of one topic, built up step by step, or
 * independent ways to do it (`alternatives`). Never a prerequisite: every lesson can be chosen.
 */
export interface MethodPath {
  /** `${encounter}:${topic}`: stable and unique on a page. */
  readonly key: string;
  /** The exact encounter kind, not the base fight. */
  readonly encounter: string;
  /** The method's name, its heading. */
  readonly topic: string;
  /** What the binding says of it (`TrainingTopic`): what it gets the player, and when to use it. */
  readonly payoff?: string;
  readonly intro?: string;
  /** Its lessons are independent ways to do it: list the method once, and switch between them on its page. */
  readonly alternatives?: TrainingTopic['alternatives'];
  /** In `buildsOn` order, and numbered when there is more than one; alternatives in their topic's order. */
  readonly steps: readonly TechListing[];
  /**
   * The lesson to suggest in it: the first step with no attempts (attempts, not successes), undefined
   * once every step has one. Of alternatives, the first while none has an attempt, then undefined:
   * practicing one way is no reason to go on to another.
   */
  readonly next?: TechListing;
  /** The binding's details for the method (`TrainingMenu.methods`): its target, weapon, pattern and why. */
  readonly details?: MethodDetails;
  /**
   * The step `details.fullCycleTechId` names, which shows the whole repeating pattern. It changes neither
   * the order of `steps` nor which step comes first.
   */
  readonly fullCycle?: TechListing;
}

/**
 * A method's name on its row, without its count: one on a boss's hand by what the learner brings to it, its
 * weapon and the setup it is for ("Shadow · West wall"); any other by its topic.
 */
export function methodName({ details, topic }: Pick<MethodPath, 'details' | 'topic'>): string {
  if (!details?.weapon || !details.target.toLowerCase().endsWith(' hand')) return topic;
  return [details.weapon, details.where].filter(Boolean).join(' · ');
}

/** Methods listed under one heading. Presentation only: each stays a method of its own. */
export interface MethodGroup {
  readonly heading: string;
  readonly methods: readonly MethodPath[];
}

export interface TrainingIndex {
  /** The introductory `learn` path, in `buildsOn` order. */
  readonly path: readonly TechListing[];
  readonly fights: readonly TechListing[];
  /** In the binding's topic order, then as first seen. */
  readonly methods: readonly MethodPath[];
  /** `methods` in the same order, those side by side with one heading (`TrainingTopic.listHeading`) together. */
  readonly methodGroups: readonly MethodGroup[];
  /** Drills and Techs without a purpose, by topic in the binding's order; never a method. */
  readonly topics: ReadonlyMap<string, readonly TechListing[]>;
  /** The one lesson the page suggests to start with, if any; `nextStep` follows a practice path first. */
  readonly suggested: TechListing | undefined;
  /** The lesson the binding names for a beginner (`TrainingMenu.startHere`), if listed. It suggests nothing yet. */
  readonly startHere?: TechListing;
  /** The setup filter its lessons can be narrowed by, when any lesson has that dimension. */
  readonly filter?: SetupFilter;
}

const attempted = (tech: TechListing) => (tech.progress?.attempts ?? 0) > 0;

type LessonPath = Pick<MethodPath, 'steps' | 'alternatives'>;

/** The lesson to suggest on a path (`MethodPath.next`): its first step not tried, or none once one of its alternatives has been. */
function nextUntried({ steps, alternatives }: LessonPath, tried: (tech: TechListing) => boolean) {
  return alternatives && steps.some(tried) ? undefined : steps.find((t) => !tried(t));
}

/**
 * A group's Techs in `buildsOn` order: each first step (building on nothing in the group) followed by
 * what builds on it, depth first. Anything a broken catalog leaves unreached (a cycle, which the
 * catalog test refuses) follows, so every Tech is still listed once.
 */
function inBuildsOnOrder(group: readonly TechListing[]): TechListing[] {
  const ids = new Set(group.map((tech) => tech.id));
  const ordered: TechListing[] = [];
  const placed = new Set<string>();
  const visit = (tech: TechListing) => {
    if (placed.has(tech.id)) return;
    placed.add(tech.id);
    ordered.push(tech);
    for (const next of group) if (next.buildsOn === tech.id) visit(next);
  };
  for (const tech of group) if (!tech.buildsOn || !ids.has(tech.buildsOn)) visit(tech);
  for (const tech of group) visit(tech);
  return ordered;
}

/**
 * A player's problem is the index entry. The introductory path and each method are sequences, never
 * prerequisites. `order` is the fight's topic order (`topicOrder`).
 */
export function trainingIndex(techs: readonly TechListing[], order: readonly string[] = []): TrainingIndex {
  const path = inBuildsOnOrder(techs.filter((tech) => tech.purpose === 'learn'));
  const fights = techs.filter((t) => t.purpose === 'fight');
  const byMethod = new Map<string, TechListing[]>();
  const topics = new Map<string, TechListing[]>();
  for (const t of techs) {
    if (t.purpose === 'learn' || t.purpose === 'fight') continue;
    // A method is grouped by its exact kind; a drill that shares its topic is not one of its steps.
    const groups = t.purpose === 'method' ? byMethod : topics;
    const label = t.purpose === 'method' ? `${t.encounter}:${t.topic ?? ''}` : (t.topic ?? '');
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(t);
  }
  const rank = (topic: string) => {
    const at = order.indexOf(topic);
    return at < 0 ? order.length : at;
  };
  const methods = [...byMethod]
    .map(([key, group]): MethodPath => {
      const info = group.find((t) => t.topicInfo)?.topicInfo;
      const ways = info?.alternatives;
      const steps = ways ? [...group].sort((a, b) => ways.indexOf(a.id) - ways.indexOf(b.id)) : inBuildsOnOrder(group);
      const next = nextUntried({ steps, alternatives: ways }, attempted);
      const details = group.find((t) => t.method)?.method ?? undefined;
      const fullCycle = details?.fullCycleTechId && steps.find((t) => t.id === details.fullCycleTechId);
      return {
        key,
        encounter: group[0].encounter,
        topic: group[0].topic ?? '',
        ...(info ? { payoff: info.payoff } : {}),
        ...(info?.intro ? { intro: info.intro } : {}),
        ...(info?.alternatives ? { alternatives: info.alternatives } : {}),
        steps,
        ...(next ? { next } : {}),
        ...(details ? { details } : {}),
        ...(fullCycle ? { fullCycle } : {}),
      };
    })
    // Stable: methods of one rank (one topic on two kinds, or topics no binding orders) keep first-seen order.
    .sort((a, b) => rank(a.topic) - rank(b.topic));
  const headings = new Map(
    techs.flatMap((t) => (t.topicInfo?.listHeading ? [[`${t.encounter}:${t.topic}`, t.topicInfo.listHeading]] : [])),
  );
  const methodGroups: { heading: string; methods: MethodPath[] }[] = [];
  for (const method of methods) {
    const heading = headings.get(method.key) ?? method.topic;
    const last = methodGroups.at(-1);
    if (last?.heading === heading) last.methods.push(method);
    else methodGroups.push({ heading, methods: [method] });
  }
  const orderedTopics = new Map(
    [...new Set([...order, ...topics.keys()])]
      .filter((label) => topics.has(label))
      .map((label) => [label, topics.get(label)!]),
  );
  const startHere = techs.find((t) => t.startHere);
  const filter = techs.find((t) => t.filter)?.filter ?? undefined;
  return {
    path,
    fights,
    methods,
    methodGroups,
    topics: orderedTopics,
    suggested: startingSuggestion(path, fights[0], methods, attempted),
    ...(startHere ? { startHere } : {}),
    ...(filter ? { filter } : {}),
  };
}

/**
 * The page's one starting suggestion: the introductory path's next step, else `fight` (its whole
 * fight); else the method already started; else the first method with a step not yet tried.
 */
function startingSuggestion(
  path: readonly TechListing[],
  fight: TechListing | undefined,
  methods: readonly MethodPath[],
  tried: (tech: TechListing) => boolean,
): TechListing | undefined {
  const started = methods.find((m) => nextUntried(m, tried) && m.steps.some(tried));
  return (
    nextUntried({ steps: path }, tried) ??
    fight ??
    (started && nextUntried(started, tried)) ??
    methods.map((m) => nextUntried(m, tried)).find((t) => t !== undefined)
  );
}

/*
 * A practice path (`PracticePathRef`) is one of a course page's main paths: its introductory `learn`
 * walkthrough or one method. `courseId` is the course, `TrainingFight.id`: the base encounter kind of
 * the path's lessons (`baseEncounterKind`), so `trainingCourseForEncounterKind(courseId)` finds it and a
 * contract's method belongs to its base fight's course. `rootTechId` is the path's first step when it
 * was chosen; the path is found again by the step it names, in its current `buildsOn` order, so a
 * catalog that later reorders the path keeps it.
 */

/** The page's main paths: the introductory path, then each method, in page order. */
function mainPaths(index: TrainingIndex): readonly LessonPath[] {
  return [{ steps: index.path }, ...index.methods].filter(({ steps }) => steps.length > 0);
}

/** The main path holding `techId`, or undefined for a fight, a drill or an unlisted id. */
function mainPathWith(index: TrainingIndex, techId: string): LessonPath | undefined {
  return mainPaths(index).find(({ steps }) => steps.some((t) => t.id === techId));
}

/**
 * The path the stored ref names on this page, or undefined when it names none here (another course, or a
 * lesson that is gone with nothing in its place). One that began on a retired lesson is the path of the
 * lesson that replaced it (`RETIRED_LESSONS`).
 */
function resolvePath(index: TrainingIndex, ref: PracticePathRef | null): LessonPath | undefined {
  if (!ref) return undefined;
  const rootId = RETIRED_LESSONS.get(ref.rootTechId) ?? ref.rootTechId;
  const path = mainPathWith(index, rootId);
  const root = path?.steps.find((t) => t.id === rootId);
  return root && baseEncounterKind(root.encounter) === ref.courseId ? path : undefined;
}

/**
 * The practice path a deliberate Guided or Drill start of `techId` selects: the main path the lesson is
 * a step of. Null for a lesson on no path (a whole fight, a drill, a phase, a Tech
 * without a purpose, a tour), which never replaces the stored path.
 */
export function practicePathOf(index: TrainingIndex, techId: string): PracticePathRef | null {
  const steps = mainPathWith(index, techId)?.steps;
  return steps ? { courseId: baseEncounterKind(steps[0].encounter), rootTechId: steps[0].id } : null;
}

/** The lesson to go to next. Home Continue, a course's Next and a result's Next all use `nextStep`. */
export interface NextStep {
  readonly techId: string;
  readonly title: string;
  /** Its course, `TrainingFight.id`. */
  readonly courseId: string;
  /** True when the step was already tried under its current goal version: offered again, not as new. */
  readonly revisit: boolean;
}

const asNext = (tech: TechListing, revisit: boolean): NextStep => ({
  techId: tech.id,
  title: tech.title,
  courseId: baseEncounterKind(tech.encounter),
  revisit,
});

/** What separate practice leads back to: the lesson it is for (`Tech.practiceFor`). Null for any other lesson. */
export function practiceReturn(
  index: TrainingIndex,
  progress: ReadonlyMap<string, TechProgress>,
  tech: Tech,
): NextStep | null {
  const main = mainPathWith(index, tech.practiceFor ?? '')?.steps.find((step) => step.id === tech.practiceFor);
  return main === undefined ? null : asNext(main, triedIn(progress)(main));
}

/** A Tech's attempts in `progress`, which holds each Tech's progress under its current goal version. */
function triedIn(progress: ReadonlyMap<string, TechProgress>) {
  return (tech: TechListing) => (progress.get(tech.id)?.attempts ?? 0) > 0;
}

/** The last step on `steps`, in path order, whose latest recorded result was a miss. */
function lastMissedStep(
  steps: readonly TechListing[],
  progress: ReadonlyMap<string, TechProgress>,
): TechListing | undefined {
  return [...steps].reverse().find((t) => progress.get(t.id)?.lastResult?.outcome === 'miss');
}

/**
 * The one lesson to go to next on a course page. `progress` is each Tech's progress under its current
 * goal version, as `loadAllTechProgress` reads it (a step with none is untried); `path` is the stored
 * practice path (`loadPracticePath`).
 *
 * On the page's practice path: its first step, in `buildsOn` order, not yet tried. Once every step is
 * tried, or one of a method's `alternatives`, a lesson elsewhere on the page not yet tried (in the order of the starting suggestion), else
 * a step of the path again, marked `revisit`: its last missed step, else its first. Without a path on
 * this page, the page's starting suggestion (`TrainingIndex.suggested`), marked `revisit` when tried.
 * Null when the page has nothing to suggest.
 */
export function nextStep(
  index: TrainingIndex,
  progress: ReadonlyMap<string, TechProgress>,
  path: PracticePathRef | null,
): NextStep | null {
  const tried = triedIn(progress);
  const current = resolvePath(index, path);
  if (!current) {
    const suggested = startingSuggestion(index.path, index.fights[0], index.methods, tried);
    return suggested ? asNext(suggested, tried(suggested)) : null;
  }
  const untried = nextUntried(current, tried);
  if (untried) return asNext(untried, false);
  const elsewhere = startingSuggestion(
    index.path,
    index.fights.find((t) => !tried(t)),
    index.methods,
    tried,
  );
  if (elsewhere) return asNext(elsewhere, false);
  const { steps } = current;
  return asNext(lastMissedStep(steps, progress) ?? steps.find(tried) ?? steps[0], true);
}

/**
 * The practice path's step whose latest result was a miss, the furthest along when several were, with
 * the miss's reason; null without a path on this page or a missed step on it.
 */
export function lastMiss(
  index: TrainingIndex,
  progress: ReadonlyMap<string, TechProgress>,
  path: PracticePathRef | null,
): { techId: string; title: string; reason?: string } | null {
  const steps = resolvePath(index, path)?.steps;
  const missed = steps && lastMissedStep(steps, progress);
  if (!missed) return null;
  const reason = progress.get(missed.id)?.lastResult?.reason;
  return { techId: missed.id, title: missed.title, ...(reason ? { reason } : {}) };
}
