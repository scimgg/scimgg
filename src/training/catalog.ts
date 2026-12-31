import { canonicalJson } from './canonicalJson';
import { EVERY_SETUP, type Tech, type TrainingMenu } from './model';
import {
  attemptTickBound,
  isValidatedTech,
  resolvedTeaching,
  trainingMessage,
  variationName,
  variationsOf,
} from './tech';

/** No drill runs past this tick (ten minutes): an attempt, its pre-roll and its CI run stay cheap. */
export const MAX_TECH_TICKS = 1000;

export interface TechFile {
  /** Repository path. */
  readonly path: string;
  readonly exported: unknown;
}

/** Every Tech file, found by one glob: adding a Tech is adding a file. */
export const TECH_FILES: readonly TechFile[] = Object.entries(
  import.meta.glob<{ readonly default?: unknown }>('./content/**/*.tech.ts', { eager: true }),
)
  .map(([path, module]) => ({ path: `src/training/${path.slice(2)}`, exported: module.default }))
  .sort((a, b) => (a.path < b.path ? -1 : 1));

export const TECHS: readonly Tech[] = TECH_FILES.flatMap(({ exported }) =>
  isValidatedTech(exported) ? [exported] : [],
);

/** Each lesson taken out of the catalog, by id, and the one that took its teaching in (`Tech.replaces`). */
export const RETIRED_LESSONS: ReadonlyMap<string, string> = new Map(
  TECHS.flatMap((tech) => (tech.replaces ?? []).map((retired) => [retired, tech.id] as const)),
);

export interface CatalogContext {
  readonly registeredKinds: ReadonlySet<string>;
  /** A repository file's text, or null when it does not exist. */
  readonly readFile: (path: string) => string | null;
}

/** Every problem with the catalog, each naming the Tech, where, what was expected and what to inspect. */
export function validateCatalog(files: readonly TechFile[], context: CatalogContext): string[] {
  const problems: string[] = [];
  const owners = new Map<string, string>();
  for (const { path, exported } of files) {
    if (!isValidatedTech(exported)) {
      problems.push(trainingMessage(path, 'default export', 'expected a Tech made with tech()', 'the file'));
      continue;
    }
    const tech = exported;
    const owner = owners.get(tech.id);
    if (owner !== undefined) {
      problems.push(trainingMessage(tech.id, 'id', `expected a unique id; ${owner} uses it too`, path));
    }
    owners.set(tech.id, path);
    if (!context.registeredKinds.has(tech.situation.encounter)) {
      problems.push(
        trainingMessage(
          tech.id,
          'situation',
          `expected a registered encounter kind, got '${tech.situation.encounter}'`,
          'situation.encounter',
        ),
      );
    }
    for (const world of variationsOf(tech)) {
      const lastTick = world.situation.throughTick + attemptTickBound(world);
      if (lastTick <= MAX_TECH_TICKS) continue;
      const name = variationName(world);
      problems.push(
        trainingMessage(
          tech.id,
          `${name === null ? '' : `variation '${name}', `}tick ${lastTick}`,
          `expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick ${lastTick}`,
          "the seek, the sections' count, start bounds and goal windows",
        ),
      );
    }
    problems.push(...buildsOnProblems(tech, files));
    problems.push(...practicedInProblems(tech, files));
    problems.push(...practiceForProblems(tech, files));
    problems.push(...replacesProblems(tech, files));
    for (const [index, citation] of tech.evidence.entries()) {
      const [file, anchor] = citation.split('#', 2);
      const text = context.readFile(file);
      if (text === null) {
        problems.push(trainingMessage(tech.id, 'evidence', `expected ${file} to exist`, `evidence[${index}]`));
      } else if (anchor !== undefined && !headingAnchors(text).has(anchor)) {
        problems.push(
          trainingMessage(
            tech.id,
            'evidence',
            `expected ${file} to have a heading for #${anchor}`,
            `evidence[${index}]`,
          ),
        );
      }
    }
  }
  problems.push(...topicProblems(files));
  problems.push(...methodProblems(files));
  problems.push(...menuProblems(files));
  problems.push(...alternativesProblems(files));
  return problems;
}

/**
 * Each variation of `tech` whose resolved teaching (`resolvedTeaching`) lacks its `focus`, the one
 * field a lesson must say; empty when every world has it. Required of every shipped lesson by the
 * catalog test, not by `validateCatalog`, so the framework's test Techs may go without teaching.
 */
export function missingTeaching(tech: Tech): string[] {
  const count = tech.variations?.length ?? 1;
  const problems: string[] = [];
  for (let index = 0; index < count; index++) {
    if (resolvedTeaching(tech, index).focus?.trim()) continue;
    const name = tech.variations?.[index]?.name;
    problems.push(
      trainingMessage(
        tech.id,
        name === undefined ? 'teaching' : `variation '${name}', teaching`,
        'expected a focus: what to notice and what to do about it',
        name === undefined ? 'teaching' : `teaching, or variations[${index}].teaching`,
      ),
    );
  }
  return problems;
}

/**
 * What an encounter's `trainingMenu` names must be real for its exact kind: each method key a topic
 * of its `method` Techs, each whole-cycle Tech one of that method's steps, the start-here Tech one of
 * its lessons, and every variation's `setup` one of its filter's choices.
 */
function menuProblems(files: readonly TechFile[]): string[] {
  const techs = files.flatMap(({ exported }) => (isValidatedTech(exported) ? [exported] : []));
  const byId = new Map(techs.map((tech) => [tech.id, tech]));
  const problems: string[] = [];
  const seen = new Map<string, Set<TrainingMenu>>();
  for (const tech of techs) {
    const kind = tech.situation.encounter;
    const menu = tech.situation.trainingMenu;
    problems.push(...setupProblems(tech));
    if (menu === undefined) continue;
    if (!seen.has(kind)) seen.set(kind, new Set());
    if (seen.get(kind)!.has(menu)) continue;
    seen.get(kind)!.add(menu);
    const where = `trainingMenu (${kind})`;
    const problem = (at: string, expected: string, inspect: string) =>
      problems.push(trainingMessage(where, at, expected, inspect));
    const methodTopics = new Set(
      techs.filter((t) => t.situation.encounter === kind && t.purpose === 'method').map((t) => t.topic!),
    );
    for (const [topic, details] of Object.entries(menu.methods ?? {})) {
      if (!methodTopics.has(topic)) {
        problem(
          `methods '${topic}'`,
          `expected the topic of a method of ${kind}, but no method Tech of it has that topic`,
          "the method's key: the topic its method Techs share",
        );
      }
      const fullCycle = details.fullCycleTechId;
      if (fullCycle === undefined) continue;
      const step = byId.get(fullCycle);
      if (
        step === undefined ||
        step.situation.encounter !== kind ||
        step.purpose !== 'method' ||
        step.practiceFor !== undefined ||
        step.topic !== topic
      ) {
        problem(
          `methods '${topic}'`,
          `expected fullCycleTechId to name a step of the method '${topic}' of ${kind}, got '${fullCycle}'`,
          'its fullCycleTechId',
        );
      }
    }
    const startHere = menu.startHere?.techId;
    if (startHere !== undefined && byId.get(startHere)?.situation.encounter !== kind) {
      problem('startHere', `expected the id of a Tech of ${kind}, got '${startHere}'`, 'startHere.techId');
    }
    const filter = menu.filter;
    if (filter !== undefined) {
      const ids = filter.choices.map((choice) => choice.id);
      if (!filter.everyLabel?.trim()) {
        problem('filter', "expected the learner's name for every choice mixed", 'filter.everyLabel');
      }
      if (ids.includes(EVERY_SETUP)) {
        problem(
          'filter',
          `expected no choice with the id '${EVERY_SETUP}', which means every choice`,
          'filter.choices',
        );
      }
      if (!filter.key.trim() || ids.length < 2 || new Set(ids).size !== ids.length || ids.some((id) => !id.trim())) {
        problem(
          'filter',
          `expected a key and at least two choices with unique ids, got '${filter.key}' with ${ids.map((id) => `'${id}'`).join(', ')}`,
          'filter',
        );
      }
    }
  }
  return problems;
}

/** Each variation's `setup` is a choice of the filter its encounter's menu declares. */
function setupProblems(tech: Tech): string[] {
  const filter = tech.situation.trainingMenu?.filter;
  const choices = new Set(filter?.choices.map((choice) => choice.id));
  return (tech.variations ?? []).flatMap((variation, index) => {
    if (variation.setup === undefined || choices.has(variation.setup)) return [];
    return [
      trainingMessage(
        tech.id,
        `variation '${variation.name}'`,
        filter === undefined
          ? `expected no setup: ${tech.situation.encounter}'s trainingMenu declares no filter, got '${variation.setup}'`
          : `expected one of the '${filter.key}' choices ${[...choices].map((id) => `'${id}'`).join(', ')}, got '${variation.setup}'`,
        `variations[${index}].setup`,
      ),
    ];
  });
}

/**
 * A topic of one encounter kind is described once: every Tech's `trainingMenu` that lists it says the
 * same, so what a chooser shows does not depend on which lesson it reads.
 */
function topicProblems(files: readonly TechFile[]): string[] {
  const first = new Map<string, { readonly id: string; readonly info: string }>();
  const differing = new Map<string, { readonly encounter: string; readonly topic: string; readonly ids: string[] }>();
  for (const { exported } of files) {
    if (!isValidatedTech(exported)) continue;
    const { encounter, trainingMenu } = exported.situation;
    for (const [topic, entry] of Object.entries(trainingMenu?.topics ?? {})) {
      const key = `${encounter}:${topic}`;
      const info = canonicalJson(entry);
      const described = first.get(key);
      if (described === undefined) first.set(key, { id: exported.id, info });
      else if (described.info !== info) {
        if (!differing.has(key)) differing.set(key, { encounter, topic, ids: [described.id] });
        differing.get(key)!.ids.push(exported.id);
      }
    }
  }
  return [...differing.values()].map(({ encounter, topic, ids }) =>
    trainingMessage(
      `topic '${topic}' (${encounter})`,
      'trainingMenu.topics',
      `expected one description, but those of ${ids.join(', ')} differ`,
      "their bindings' trainingMenu.topics: share one entry",
    ),
  );
}

/**
 * The `method` Techs of one encounter kind and topic are one method, listed step by step: exactly one
 * first step (building on no step of the method, though it may build on another lesson) and each
 * later step building on the one before it, never two on one. Where the topic declares
 * `alternatives` they are independent instead: none builds on another of them. Unknown ids and
 * cycles are `buildsOnProblems`'.
 */
function methodProblems(files: readonly TechFile[]): string[] {
  const methods = new Map<string, Tech[]>();
  for (const { exported } of files) {
    if (!isValidatedTech(exported) || exported.purpose !== 'method' || exported.practiceFor !== undefined) continue;
    const key = `${exported.situation.encounter}:${exported.topic}`;
    if (!methods.has(key)) methods.set(key, []);
    methods.get(key)!.push(exported);
  }
  const problems: string[] = [];
  for (const steps of methods.values()) {
    const { encounter } = steps[0].situation;
    const topic = steps[0].topic;
    const method = `method '${topic}' (${encounter})`;
    const ids = new Set(steps.map((step) => step.id));
    const list = (techs: readonly Tech[]) => techs.map((step) => step.id).join(', ');
    if (topic !== undefined && steps[0].situation.trainingMenu?.topics[topic]?.alternatives) {
      const chained = steps.filter((step) => step.buildsOn !== undefined && ids.has(step.buildsOn));
      if (chained.length > 0) {
        problems.push(
          trainingMessage(
            method,
            'buildsOn',
            `expected alternatives that stand alone, but ${chained.map((step) => `${step.id} builds on ${step.buildsOn}`).join(', ')}`,
            `their buildsOn: drop it, or drop alternatives from '${topic}' if its lessons are successive steps`,
          ),
        );
      }
      continue;
    }
    const firsts = steps.filter((step) => step.buildsOn === undefined || !ids.has(step.buildsOn));
    if (firsts.length > 1) {
      problems.push(
        trainingMessage(
          method,
          'buildsOn',
          `expected one first step, but ${list(firsts)} each build on no step of the method`,
          `their buildsOn: each step after the first builds on the step of '${topic}' before it, and a separate method takes its own topic`,
        ),
      );
    } else if (firsts.length === 0) {
      problems.push(
        trainingMessage(
          method,
          'buildsOn',
          `expected a first step, but ${list(steps)} all build on steps of the method`,
          `their buildsOn: the first step builds on no step of '${topic}'`,
        ),
      );
    }
    for (const step of steps) {
      const next = steps.filter((other) => other.buildsOn === step.id);
      if (next.length < 2) continue;
      problems.push(
        trainingMessage(
          method,
          'buildsOn',
          `expected one step after each, but ${list(next)} all build on ${step.id}`,
          'their buildsOn: chain them one after another, or give a branch its own topic',
        ),
      );
    }
  }
  return problems;
}

/**
 * A topic's `alternatives` are the one place that orders its ways, so they list exactly its `method`
 * Techs of that encounter kind, once each: at least two.
 */
function alternativesProblems(files: readonly TechFile[]): string[] {
  const techs = files.map(({ exported }) => exported).filter(isValidatedTech);
  const seen = new Set<string>();
  return techs.flatMap(({ situation: { encounter, trainingMenu } }) =>
    Object.entries(trainingMenu?.topics ?? {}).flatMap(([topic, { alternatives }]) => {
      const key = `${encounter}:${topic}`;
      if (!alternatives || seen.has(key)) return [];
      seen.add(key);
      const lessons = techs
        .filter((t) => t.purpose === 'method' && t.situation.encounter === encounter && t.topic === topic)
        .map((t) => t.id);
      const missing = lessons.filter((id) => !alternatives.includes(id));
      const foreign = alternatives.filter((id) => !lessons.includes(id));
      const repeated = new Set(alternatives.filter((id, at) => alternatives.indexOf(id) !== at));
      const problem = (expected: string) =>
        trainingMessage(
          `method '${topic}' (${encounter})`,
          'alternatives',
          expected,
          `the binding's trainingMenu.topics['${topic}'].alternatives: the id of each of its lessons, once`,
        );
      return [
        ...(missing.length > 0
          ? [problem(`expected every lesson of the method, but ${missing.join(', ')} is missing`)]
          : []),
        ...(foreign.length > 0 ? [problem(`expected only lessons of the method, got ${foreign.join(', ')}`)] : []),
        ...(alternatives.length < 2
          ? [problem(`expected at least two to choose between, got ${alternatives.length}`)]
          : []),
        ...(repeated.size > 0 ? [problem(`expected each lesson once, got ${[...repeated].join(', ')} again`)] : []),
      ];
    }),
  );
}

/** A check's `practicedIn` must name a Tech in the catalog, of the same encounter. */
function practicedInProblems(tech: Tech, files: readonly TechFile[]): string[] {
  const byId = new Map<string, Tech>();
  for (const { exported } of files) if (isValidatedTech(exported)) byId.set(exported.id, exported);
  const problems = new Set<string>();
  for (const section of tech.sections) {
    const { goal } = section;
    for (const check of [...goal.avoid, ...goal.expect, ...goal.checkpoints]) {
      if (check.practicedIn === undefined) continue;
      const where = `section '${section.id}', check '${check.name}'`;
      const practice = byId.get(check.practicedIn);
      if (practice === undefined) {
        problems.add(
          trainingMessage(
            tech.id,
            where,
            `expected the id of a Tech in the catalog, got '${check.practicedIn}'`,
            'its practicedIn',
          ),
        );
      } else if (practice.situation.encounter !== tech.situation.encounter) {
        problems.add(
          trainingMessage(
            tech.id,
            where,
            `expected a Tech of the same encounter (${tech.situation.encounter}), but '${practice.id}' is in ${practice.situation.encounter}`,
            'its practicedIn',
          ),
        );
      } else if (
        'practicedOn' in check &&
        check.practicedOn !== undefined &&
        !practice.variations?.some((world) => world.arrangement === check.practicedOn)
      ) {
        problems.add(
          trainingMessage(
            tech.id,
            where,
            `expected an arrangement of '${practice.id}', got '${check.practicedOn}'`,
            'its practicedOn',
          ),
        );
      }
    }
  }
  return [...problems];
}

/** A `practiceFor` lesson is reached only from a miss: the lesson it names must send one of its checks to it. */
function practiceForProblems(tech: Tech, files: readonly TechFile[]): string[] {
  if (tech.practiceFor === undefined) return [];
  const main = files
    .flatMap(({ exported }) => (isValidatedTech(exported) ? [exported] : []))
    .find((other) => other.id === tech.practiceFor);
  const fail = (expected: string) => [trainingMessage(tech.id, 'practiceFor', expected, 'practiceFor')];
  if (main === undefined) return fail(`expected the id of a Tech in the catalog, got '${tech.practiceFor}'`);
  if (main.practiceFor !== undefined)
    return fail(`expected a listed lesson, but '${main.id}' is separate practice too`);
  const offered = main.sections.some(({ goal }) =>
    [...goal.avoid, ...goal.expect, ...goal.checkpoints].some((check) => check.practicedIn === tech.id),
  );
  return offered ? [] : fail(`expected a check of '${main.id}' to be practicedIn '${tech.id}': nothing else opens it`);
}

/** A lesson `replaces` only ids that are gone from the catalog, each one's alone. */
function replacesProblems(tech: Tech, files: readonly TechFile[]): string[] {
  const others = files.flatMap(({ exported }) => (isValidatedTech(exported) ? [exported] : []));
  return (tech.replaces ?? []).flatMap((retired) => {
    const taken = others.find(
      (other) => other.id === retired || (other !== tech && (other.replaces ?? []).includes(retired)),
    );
    if (taken === undefined) return [];
    const why = taken.id === retired ? 'is still in the catalog' : `is replaced by '${taken.id}' too`;
    return [trainingMessage(tech.id, 'replaces', `expected a retired Tech's id, but '${retired}' ${why}`, 'replaces')];
  });
}

/** A `buildsOn` must name a Tech of the same encounter, and following it must end. */
function buildsOnProblems(tech: Tech, files: readonly TechFile[]): string[] {
  if (tech.buildsOn === undefined) return [];
  const byId = new Map<string, Tech>();
  for (const { exported } of files) if (isValidatedTech(exported)) byId.set(exported.id, exported);
  const base = byId.get(tech.buildsOn);
  const fail = (expected: string) => [trainingMessage(tech.id, 'buildsOn', expected, 'buildsOn')];
  if (base === undefined) return fail(`expected the id of a Tech in the catalog, got '${tech.buildsOn}'`);
  if (base.situation.encounter !== tech.situation.encounter) {
    return fail(
      `expected a Tech of the same encounter (${tech.situation.encounter}), but '${base.id}' is in ${base.situation.encounter}`,
    );
  }
  const seen = new Set([tech.id]);
  for (
    let step: Tech | undefined = base;
    step !== undefined;
    step = step.buildsOn ? byId.get(step.buildsOn) : undefined
  ) {
    if (seen.has(step.id)) {
      return fail(`expected a path that ends, but ${tech.id} builds on ${base.id}, which builds on ${base.buildsOn}`);
    }
    seen.add(step.id);
  }
  return [];
}

/** The anchors GitHub generates for a Markdown file's headings. */
function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  for (const line of markdown.split('\n')) {
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading === null) continue;
    anchors.add(
      heading[1]
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-'),
    );
  }
  return anchors;
}
