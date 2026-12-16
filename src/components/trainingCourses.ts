import { baseEncounterKind, isEncounterListed } from '../encounters/catalog';
import { encounterPresentationModuleForKind } from '../encounters/presentationModules';
import { encounterRegistry } from '../encounters/registry';
import { TECHS } from '../training/catalog';
import type { Tech } from '../training/model';
import { listTechs, type TechListing, topicOrder } from '../training/sessionView';

/** The chooser reads a fight's lessons on entry, so current practice facts are not cached with its name. */
export interface TrainingFight {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  intro?: string;
  keywords: string;
  topicLines: Readonly<Record<string, string>>;
  topicOrder?: readonly string[];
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
    if (!isEncounterListed(tech.situation.encounter)) continue;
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
        topicLines: Object.fromEntries(copy.flatMap((c) => Object.entries(c?.topics ?? {}))),
        topicOrder: [...new Set(kinds.flatMap((kind) => topicOrder(techs, kind)))],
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
 * One method of an exact encounter kind: its `method` Techs of one topic, built up step by step. A
 * sequence to show, never a prerequisite: every step can be chosen.
 */
export interface MethodPath {
  /** `${encounter}:${topic}`: stable and unique on a page. */
  readonly key: string;
  /** The exact encounter kind, not the base fight. */
  readonly encounter: string;
  /** The method's name, its heading. */
  readonly topic: string;
  /** The binding's line for the topic (`Situation.trainingMenu.topics`). */
  readonly line?: string;
  /** In `buildsOn` order; numbered only when there is more than one. */
  readonly steps: readonly TechListing[];
  /** The first step with no attempts (attempts, not successes); undefined once every step has one. */
  readonly next?: TechListing;
}

export interface TrainingIndex {
  /** The introductory `learn` path, in `buildsOn` order. */
  readonly path: readonly TechListing[];
  readonly fights: readonly TechListing[];
  /** In the binding's topic order, then as first seen. */
  readonly methods: readonly MethodPath[];
  /** Drills and Techs without a purpose, by topic in the binding's order; never a method. */
  readonly topics: ReadonlyMap<string, readonly TechListing[]>;
  /** The one lesson the page suggests, if any. */
  readonly suggested: TechListing | undefined;
}

const attempted = (tech: TechListing) => (tech.progress?.attempts ?? 0) > 0;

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
  const methodGroups = new Map<string, TechListing[]>();
  const topics = new Map<string, TechListing[]>();
  for (const t of techs) {
    if (t.purpose === 'learn' || t.purpose === 'fight') continue;
    // A method is grouped by its exact kind; a drill that shares its topic is not one of its steps.
    const groups = t.purpose === 'method' ? methodGroups : topics;
    const label = t.purpose === 'method' ? `${t.encounter}:${t.topic ?? ''}` : (t.topic ?? '');
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(t);
  }
  const rank = (topic: string) => {
    const at = order.indexOf(topic);
    return at < 0 ? order.length : at;
  };
  const methods = [...methodGroups]
    .map(([key, group]): MethodPath => {
      const steps = inBuildsOnOrder(group);
      const line = group.find((t) => t.topicLine)?.topicLine;
      const next = steps.find((t) => !attempted(t));
      return {
        key,
        encounter: group[0].encounter,
        topic: group[0].topic ?? '',
        ...(line ? { line } : {}),
        steps,
        ...(next ? { next } : {}),
      };
    })
    // Stable: methods of one rank (one topic on two kinds, or topics no binding orders) keep first-seen order.
    .sort((a, b) => rank(a.topic) - rank(b.topic));
  const orderedTopics = new Map(
    [...new Set([...order, ...topics.keys()])]
      .filter((label) => topics.has(label))
      .map((label) => [label, topics.get(label)!]),
  );
  // One suggestion: the introductory path's next step, else its whole fight; else the method already
  // started; else the first method with a step not yet tried.
  const intro = path.find((t) => !attempted(t)) ?? fights[0];
  const started = methods.find((m) => m.next && m.steps.some(attempted));
  return {
    path,
    fights,
    methods,
    topics: orderedTopics,
    suggested: intro ?? started?.next ?? methods.find((m) => m.next)?.next,
  };
}
