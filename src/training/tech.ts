import type { ActorId } from '../core/actors/types';
import type { DamageType } from '../core/combat/attackTypes';
import { PrayerType } from '../types/simulation';
import { canonicalJson } from './canonicalJson';
import {
  type ActiveSetupFilter,
  type AuthoredInput,
  type Checkpoint,
  EVERY_SETUP,
  type LessonMarkers,
  type LessonTeaching,
  type OffsetInput,
  type Section,
  type SetupFilter,
  type Situation,
  type SpawnedAction,
  type SpawnedInput,
  type SpawnKind,
  TAKE_ACTION_TYPES,
  type TakeInput,
  TECH_PURPOSES,
  type Tech,
  type TickInput,
  type Tile,
  type Variation,
  WORLD_CLICK_ACTION_TYPES,
  type WorldContext,
} from './model';
import { tipTextProblem } from './tips';

/** The one shape of every training problem: the Tech, where (section, tick), what was expected, what to inspect. */
export function trainingMessage(techId: string, where: string, expected: string, inspect: string): string {
  return `${techId} / ${where}: ${expected}. Inspect ${inspect}.`;
}

export class TrainingError extends Error {
  constructor(techId: string, where: string, expected: string, inspect: string) {
    super(trainingMessage(techId, where, expected, inspect));
    this.name = 'TrainingError';
  }
}

export function beforeTick(tick: number, input: TakeInput): TickInput {
  return { beforeTick: tick, input };
}

export function beforeOffset(offset: number, input: AuthoredInput): OffsetInput {
  return { beforeOffset: offset, input };
}

/**
 * A click on the `index`th (0-based) NPC of spawn kind `spawned` that the cycle produced (see
 * `Tech.spawns`), resolved to that NPC as the cycle is played: attacking it, unless `action` says
 * another world click.
 */
export function clickSpawned(
  spawned: string,
  index: number,
  action: SpawnedAction = { type: 'attackTarget' },
): SpawnedInput {
  return { kind: 'spawned', target: { spawned, index }, action };
}

/**
 * Marks an example input as a decision beat, with the prompt shown for it. `say` is what the
 * example's figure says for it when that is not the prompt: a line shared with the decision after
 * it, or null to say nothing (`OffsetInput.say`).
 */
export function decision(prompt: string, input: OffsetInput, say?: string | null): OffsetInput {
  return say === undefined ? { ...input, decision: prompt } : { ...input, decision: prompt, say };
}

export function walkTo(tile: Tile): TakeInput {
  return { kind: 'walk', to: [tile[0], tile[1]] };
}

/**
 * A click on the scenery object the encounter declares under `key` (`EncounterLocInteractionTarget.key`):
 * the player walks to it and uses it, which a ground click to the same tile does not.
 */
export function clickObject(key: string): TakeInput {
  return { kind: 'action', action: { type: 'locInteraction', key } };
}

const PROTECTION_PRAYERS = {
  magic: PrayerType.ProtectMagic,
  range: PrayerType.ProtectRange,
  melee: PrayerType.ProtectMelee,
} as const;

/** Turn on the protection prayer for `style`, or turn protection off. */
export function protect(style: keyof typeof PROTECTION_PRAYERS | null): TakeInput {
  return {
    kind: 'action',
    action: { type: 'protectionPrayer', prayer: style === null ? null : PROTECTION_PRAYERS[style] },
  };
}

export function onTile(
  tile: Tile,
  window: readonly [number, number],
  miss: string,
  actor: ActorId = 'player',
): Checkpoint {
  return { name: `${actor} on [${tile[0]},${tile[1]}]`, fact: { kind: 'tile', actor, tile }, window, miss };
}

/** The actor arrives on `to` inside the window, straight from `from`. */
export function movedTo(
  from: Tile,
  to: Tile,
  window: readonly [number, number],
  miss: string,
  actor: ActorId = 'player',
): Checkpoint {
  return {
    name: `${actor} from [${from[0]},${from[1]}] to [${to[0]},${to[1]}]`,
    fact: { kind: 'moved', actor, from, to },
    window,
    miss,
  };
}

export function prayerActive(prayer: PrayerType, window: readonly [number, number], miss: string): Checkpoint {
  return { name: `${prayer} active`, fact: { kind: 'prayer', prayer }, window, miss };
}

export function attackStarted(
  attack: { readonly source: ActorId; readonly target?: ActorId; readonly style?: DamageType },
  window: readonly [number, number],
  miss: string,
): Checkpoint {
  const on = attack.target === undefined ? '' : ` on ${attack.target}`;
  const style = attack.style === undefined ? '' : ` (${attack.style})`;
  return {
    name: `${attack.source} attack started${on}${style}`,
    fact: { kind: 'attack-started', ...attack },
    window,
    miss,
  };
}

/** How many cycles a section plays: `count`, or unbounded until its `until` signal. */
export function sectionCycles(section: Section): number {
  return section.until === undefined ? (section.count ?? 1) : Number.POSITIVE_INFINITY;
}

/** The most ticks an attempt can take after the seek, if every wait and window runs to its bound. */
export function attemptTickBound(tech: Tech): number {
  let bound = tech.entry?.withinTicks ?? 0;
  for (const section of tech.sections) {
    bound +=
      section.until === undefined
        ? sectionCycles(section) * (section.start.within + section.goal.within)
        : section.until.within + section.goal.within;
  }
  return bound;
}

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALIDATED = new WeakSet<Tech>();

/** Whether `value` came out of {@link tech}, so it was validated. */
export function isValidatedTech(value: unknown): value is Tech {
  return typeof value === 'object' && value !== null && VALIDATED.has(value as Tech);
}
const TAKE_ACTIONS: ReadonlySet<string> = new Set(TAKE_ACTION_TYPES);

/**
 * The author entry point: validates a Tech and fills its defaults. Throws a
 * {@link TrainingError} naming the Tech, the section, the tick, what was expected and what to
 * inspect.
 */
export function tech(definition: Tech): Tech {
  const id = definition.id;
  const fail = (where: string, expected: string, inspect: string): never => {
    throw new TrainingError(id, where, expected, inspect);
  };
  if (!ID_PATTERN.test(id)) fail('id', `expected a kebab-case id, got '${id}'`, 'the id');
  if (definition.title.trim() === '') fail('title', 'expected a title', 'the title');
  if (!isCount(definition.goalVersion)) {
    fail('goalVersion', `expected a positive integer, got ${definition.goalVersion}`, 'goalVersion');
  }
  if (definition.evidence.length === 0) fail('evidence', 'expected at least one committed source', 'evidence');
  for (const [index, path] of definition.evidence.entries()) {
    if (path.trim() === '' || path.startsWith('/')) {
      fail('evidence', `expected a repository-relative path, got '${path}'`, `evidence[${index}]`);
    }
  }

  if (definition.purpose !== undefined && !(TECH_PURPOSES as readonly string[]).includes(definition.purpose)) {
    fail(
      'purpose',
      `expected one of ${TECH_PURPOSES.map((purpose) => `'${purpose}'`).join(', ')}, got '${definition.purpose}'`,
      'purpose',
    );
  }
  if (
    definition.pauseAfterAttempt &&
    (definition.sections.some((section) => section.endsWhen || (section.count ?? 1) > 1) ||
      definition.sections.at(-1)?.until)
  ) {
    fail('pauseAfterAttempt', 'expected a single bounded attempt', 'sections');
  }
  if (definition.topic !== undefined && (definition.topic.trim() === '' || /\n/.test(definition.topic))) {
    fail('topic', 'expected a one-line label for the mechanic or style it is about', 'topic');
  }
  if (definition.purpose === 'method') {
    if (definition.topic === undefined) {
      fail('topic', "expected a method's name: the Techs of one method share it", 'topic');
    } else {
      const info = definition.situation.trainingMenu?.topics[definition.topic];
      const inspect = `the binding's trainingMenu.topics['${definition.topic}']`;
      if (!isOneLine(info?.payoff)) {
        fail(
          'topic',
          `expected the binding to say what method '${definition.topic}' gets the player`,
          `${inspect}: give it a one-line payoff`,
        );
      }
      if (info?.intro !== undefined && !isOneLine(info.intro)) {
        fail('topic', 'expected an intro of one paragraph, or none', `${inspect}.intro`);
      }
      if (info?.listHeading !== undefined && !isOneLine(info.listHeading)) {
        fail('topic', 'expected a one-line listHeading, or none', `${inspect}.listHeading`);
      }
    }
  }
  if (definition.about !== undefined && (definition.about.trim() === '' || /\n/.test(definition.about))) {
    fail('about', 'expected one line saying what the exercise has the learner do', 'about');
  }
  checkTeaching(definition.teaching, 'teaching', true, fail);
  checkAliases(definition.aliases, 'aliases', fail);
  if (definition.exerciseGroup !== undefined && !isOneLine(definition.exerciseGroup)) {
    fail('exerciseGroup', 'expected a one-line name for the exercises it is listed with', 'exerciseGroup');
  }
  if (definition.presentation !== undefined && definition.presentation !== 'phase') {
    fail('presentation', `expected 'phase' when present, got '${definition.presentation}'`, 'presentation');
  }
  if (definition.buildsOn !== undefined) {
    if (!ID_PATTERN.test(definition.buildsOn)) {
      fail('buildsOn', `expected a Tech id, got '${definition.buildsOn}'`, 'buildsOn');
    }
    if (definition.buildsOn === id) fail('buildsOn', "expected another Tech's id, got its own", 'buildsOn');
  }
  if (definition.practiceFor !== undefined) {
    if (!ID_PATTERN.test(definition.practiceFor) || definition.practiceFor === id) {
      fail('practiceFor', `expected another Tech's id, got '${definition.practiceFor}'`, 'practiceFor');
    }
    if (definition.buildsOn !== undefined) {
      fail('buildsOn', 'expected no place on a path for separate practice, which no list shows', 'buildsOn');
    }
  }
  for (const retired of definition.replaces ?? []) {
    if (!ID_PATTERN.test(retired)) fail('replaces', `expected a retired Tech's id, got '${retired}'`, 'replaces');
  }

  const { situation } = definition;
  if (situation.encounter === '') fail('situation', 'expected an encounter kind', 'situation.encounter');
  checkSituation(situation, '', 'situation', fail);
  checkSpawns(definition.spawns, fail);
  if (definition.count !== undefined) {
    const { length, beat } = definition.count;
    if (!isCount(length)) fail('count', `expected a last number of 1 or more, got ${length}`, 'count.length');
    if (beat !== undefined) {
      const { clickOn, acts } = beat;
      if (!isCount(clickOn) || clickOn >= length) {
        fail(
          'count',
          `expected a click before the last of the counts, got ${clickOn} of ${length}`,
          'count.beat.clickOn',
        );
      }
      if (!isOneLine(acts)) {
        fail('count', 'expected a few words for what happens on the last count', 'count.beat.acts');
      }
    }
  }
  if (definition.lap !== undefined) {
    const { text, parts, start } = definition.lap;
    if (parts[start] === undefined) {
      fail('lap', `expected start to be one of its ${parts.length} parts, got ${start}`, 'lap.start');
    }
    const words = text.split(' - ');
    let after = -1;
    for (const [index, { label, meaning, live, casts }] of parts.entries()) {
      after = words.indexOf(label, after + 1);
      if (after < 0) {
        fail(
          'lap',
          `expected its parts to be words of the sign '${text}', in order, got '${label}'`,
          `lap.parts[${index}]`,
        );
      }
      if (!isOneLine(meaning) || !isOneLine(live) || !isCount(casts)) {
        fail('lap', `expected part '${label}' to have one-line meanings and at least one cast`, `lap.parts[${index}]`);
      }
    }
  }
  if (definition.check !== undefined && !isOneLine(definition.check.before.happened)) {
    fail('check', 'expected one line of what has happened', 'check.before.happened');
  }
  const spawns = definition.spawns ?? {};

  if (definition.entry) {
    const { entry } = definition;
    if (!isCount(entry.withinCycles)) fail('entry', `expected withinCycles >= 1, got ${entry.withinCycles}`, 'entry');
    if (!isCount(entry.withinTicks)) fail('entry', `expected withinTicks >= 1, got ${entry.withinTicks}`, 'entry');
    checkWindow(entry.corroborate, Number.POSITIVE_INFINITY, (expected) =>
      fail('entry', expected, 'entry.corroborate.window'),
    );
    checkExample(entry.example, entry.corroborate.window[1], spawns, (offset, index, expected) =>
      fail(`entry, offset ${offset}`, expected, `entry.example[${index}]`),
    );
  }

  if (definition.placePack) {
    if (definition.placePack.encounterKind !== definition.situation.encounter) {
      fail('placePack', "expected a pack for the lesson's encounter", 'placePack.encounterKind');
    }
    if (
      definition.places ||
      definition.placeLabels ||
      definition.cuePlaces ||
      definition.variations?.some((variation) => variation.markers !== undefined)
    ) {
      fail('placePack', 'expected the pack to supply all static markers', 'placePack');
    }
  }
  checkMarkers(markersOf(definition), '', fail);
  for (const [index, tip] of (definition.tips ?? []).entries()) {
    const problem = tipTextProblem(tip.text);
    if (problem !== null) fail('tips', `${problem}: "${tip.text}"`, `tips[${index}].text`);
    const checks = new Set(
      definition.sections.flatMap(({ goal }) =>
        [...goal.avoid, ...goal.expect, ...goal.checkpoints].map((check) => check.name),
      ),
    );
    const prompts = new Set(
      [
        ...(definition.entry?.example ?? []),
        ...definition.sections.flatMap((section) => section.example),
        ...(definition.variations ?? []).flatMap((world) => Object.values(world.example ?? {}).flat()),
      ].flatMap((input) => (input.decision === undefined ? [] : [input.decision])),
    );
    // A binding's tip names every check and prompt of its mechanic; a lesson has some of them.
    if (!tip.checks.some((check) => checks.has(check)) && !tip.decisions.some((prompt) => prompts.has(prompt))) {
      fail(
        'tips',
        `expected the tip "${tip.text}" to belong to one of this lesson's checks or decisions, but it names none of them`,
        `tips[${index}]`,
      );
    }
  }
  if (definition.sections.length === 0) fail('sections', 'expected at least one section', 'sections');
  const sectionIds = new Set<string>();
  const sections = definition.sections.map((section, sectionIndex): Section => {
    const where = section.id;
    const at = `sections[${sectionIndex}]`;
    if (!ID_PATTERN.test(section.id) || section.id === 'entry') {
      fail(at, `expected a kebab-case section id other than 'entry', got '${section.id}'`, `${at}.id`);
    }
    if (sectionIds.has(section.id)) fail(where, 'expected a unique section id', `${at}.id`);
    sectionIds.add(section.id);
    if (section.name !== undefined && (section.name.trim() === '' || section.name.includes('\n'))) {
      fail(where, "expected a one-line name for the learner, like 'Opening' or 'Cycle'", `${at}.name`);
    }
    if (section.count !== undefined && section.until !== undefined) {
      fail(where, 'expected either count or until, not both', at);
    }
    if (section.count !== undefined && !isCount(section.count)) {
      fail(where, `expected count >= 1, got ${section.count}`, `${at}.count`);
    }
    checkSignal(section.start.within, (expected) => fail(where, expected, `${at}.start (${section.start.name})`));
    if (section.until !== undefined && !isCount(section.until.within)) {
      fail(where, `expected until.within >= 1, got ${section.until.within}`, `${at}.until`);
    }
    if (section.endsWhen !== undefined) {
      if (sectionIndex !== definition.sections.length - 1 || section.until !== undefined) {
        fail(where, 'expected endsWhen only on the last section, with no until', `${at}.endsWhen`);
      }
      const { ending: practiceEnding } = section.endsWhen;
      if (practiceEnding !== undefined && (practiceEnding.trim() === '' || practiceEnding.includes('\n'))) {
        fail(where, "expected the endsWhen's ending to be one line for the learner", `${at}.endsWhen.ending`);
      }
      // The ending is what tells the learner the fight is now theirs to play on.
      if (section.endsWhen.fightGoesOn === true && practiceEnding === undefined) {
        fail(where, 'expected an ending on an endsWhen whose fight goes on', `${at}.endsWhen.ending`);
      }
      // A whole fight rests on its ending; one that goes on after it is not the whole fight.
      if (section.endsWhen.fightGoesOn === true && definition.purpose === 'fight') {
        fail(
          where,
          "expected no fightGoesOn on a Tech with purpose 'fight', which rests on its ending",
          `${at}.endsWhen.fightGoesOn`,
        );
      }
    }
    const ending = section.until?.ending;
    if (ending !== undefined) {
      if (ending.trim() === '' || ending.includes('\n')) {
        fail(where, "expected the until's ending to be one line for the learner", `${at}.until.ending`);
      }
      if (sectionIndex !== definition.sections.length - 1) {
        fail(
          where,
          'expected an until ending only on the last section, whose signal ends the Tech',
          `${at}.until.ending`,
        );
      }
    }

    const { goal } = section;
    if (!isCount(goal.within)) fail(where, `expected goal.within >= 1, got ${goal.within}`, `${at}.goal`);
    const checks = [
      ...goal.expect.map((check, index) => ({ check, inspect: `${at}.goal.expect[${index}]` })),
      ...goal.avoid.map((check, index) => ({ check, inspect: `${at}.goal.avoid[${index}]` })),
      ...goal.checkpoints.map((check, index) => ({ check, inspect: `${at}.goal.checkpoints[${index}]` })),
    ];
    if (checks.length === 0) {
      fail(where, 'expected the goal to have at least one outcome, hazard or checkpoint', `${at}.goal`);
    }
    // A goal of reminders alone would pass whatever the learner did.
    if (checks.every(({ check }) => check.reminder !== undefined)) {
      fail(where, 'expected the goal to have at least one required outcome, hazard or checkpoint', `${at}.goal`);
    }
    for (const { check, inspect } of checks) {
      const advice = check.reminder?.advice;
      if (advice !== undefined && (advice.trim() === '' || advice.includes('\n'))) {
        fail(`${where}, reminder '${check.name}'`, 'expected one line of advice', inspect);
      }
    }
    const measures = new Set<string>();
    for (const [index, { name }] of (goal.measures ?? []).entries()) {
      const inspect = `${at}.goal.measures[${index}]`;
      if (name.trim() === '' || name.includes('\n'))
        fail(where, 'expected each measure to have a one-line name', inspect);
      if (measures.has(name)) fail(`${where}, measure '${name}'`, 'expected a unique name', inspect);
      measures.add(name);
    }
    for (const [index, checkpoint] of goal.checkpoints.entries()) {
      checkWindow(checkpoint, goal.within, (expected) =>
        fail(`${where}, checkpoint '${checkpoint.name}'`, expected, `${at}.goal.checkpoints[${index}]`),
      );
    }

    checkExample(section.example, goal.within, spawns, (offset, index, expected) =>
      fail(`${where}, offset ${offset}`, expected, `${at}.example[${index}]`),
    );
    return Object.freeze(section.until === undefined ? { ...section, count: section.count ?? 1 } : { ...section });
  });

  if (definition.variations !== undefined) checkVariations(definition, fail);

  // Frozen: a performance is cached per Tech object, so a changed Tech must be a new one. A world's
  // index and setup are `techVariation`'s to set.
  const { variation: _world, setup: _setup, ...lesson } = definition;
  const validated: Tech = Object.freeze({ ...lesson, sections: Object.freeze(sections) });
  VALIDATED.add(validated);
  return validated;
}

type Fail = (where: string, expected: string, inspect: string) => never;

/**
 * A marker set (the Tech's own, or a variation's at `at`): whole tiles, one one-line label for each
 * place when labeled, and cue places among the places.
 */
function checkMarkers(markers: LessonMarkers, at: string, fail: Fail): void {
  const where = (field: string) => (at === '' ? field : `${at}.${field}`);
  for (const [index, place] of markers.places.entries()) {
    if (!Number.isInteger(place[0]) || !Number.isInteger(place[1])) {
      fail('places', `expected whole tiles, got [${place.join(',')}]`, `${where('places')}[${index}]`);
    }
  }
  if (markers.placeLabels !== undefined) {
    const places = markers.places.length;
    if (markers.placeLabels.length !== places) {
      fail(
        'placeLabels',
        `expected one label for each of its ${places} places, got ${markers.placeLabels.length}`,
        where('placeLabels'),
      );
    }
    for (const [index, label] of markers.placeLabels.entries()) {
      if ((label !== '' && label.trim() === '') || label.includes('\n')) {
        fail(
          'placeLabels',
          `expected a one-line label, or '' for none, got ${JSON.stringify(label)}`,
          `${where('placeLabels')}[${index}]`,
        );
      }
    }
  }
  for (const [index, cue] of (markers.cuePlaces ?? []).entries()) {
    if (!markers.places.some((place) => place[0] === cue[0] && place[1] === cue[1])) {
      fail('cuePlaces', `expected one of its places, got [${cue.join(',')}]`, `${where('cuePlaces')}[${index}]`);
    }
  }
}

/** A world's marker set: its variation's, whole, or else the Tech's own. */
export function markersOf(
  lesson: Pick<Tech, 'places' | 'placeLabels' | 'cuePlaces'>,
  variation?: Variation,
): LessonMarkers {
  if (variation?.markers !== undefined) return variation.markers;
  return {
    places: lesson.places ?? [],
    ...(lesson.placeLabels === undefined ? {} : { placeLabels: lesson.placeLabels }),
    ...(lesson.cuePlaces === undefined ? {} : { cuePlaces: lesson.cuePlaces }),
  };
}

/** The seek: a tick to stop on, and prefix inputs in tick order inside it. `where` prefixes the location. */
function checkSituation(situation: Situation, where: string, at: string, fail: Fail): void {
  if (!Number.isInteger(situation.throughTick) || situation.throughTick < 0) {
    fail(
      `${where}situation`,
      `expected throughTick to be a tick >= 0, got ${situation.throughTick}`,
      `${at}.throughTick`,
    );
  }
  let previousTick = 0;
  for (const [index, { beforeTick: tick, input }] of situation.prefix.entries()) {
    const location = `${where}situation prefix, tick ${tick}`;
    const inspect = `${at}.prefix[${index}]`;
    if (!Number.isInteger(tick) || tick < 1 || tick > situation.throughTick) {
      fail(
        location,
        `expected beforeTick between 1 and the seek's last tick ${situation.throughTick}; later inputs belong to a section`,
        inspect,
      );
    }
    if (tick < previousTick) {
      fail(location, `expected inputs in tick order, but tick ${previousTick} came first`, inspect);
    }
    previousTick = tick;
    checkInput(input, {}, (expected) => fail(location, expected, inspect));
  }
  const { bossHp, reliesOnItemStats } = situation.baseline;
  if (reliesOnItemStats !== undefined && reliesOnItemStats !== true) {
    fail(
      `${where}situation baseline`,
      `expected reliesOnItemStats to be true when present, got ${reliesOnItemStats}`,
      `${at}.baseline.reliesOnItemStats`,
    );
  }
  if (bossHp !== undefined && (!Number.isInteger(bossHp) || bossHp < 1)) {
    fail(`${where}situation baseline`, `expected bossHp to be a whole HP >= 1, got ${bossHp}`, `${at}.baseline.bossHp`);
  }
}

const SPAWN_KEY = /^[A-Za-z][\w-]*$/;

/** Each spawn kind: a key a take can name, a one-line name and its reading of a sample. */
function checkSpawns(spawns: Tech['spawns'], fail: Fail): void {
  for (const [key, kind] of Object.entries(spawns ?? {})) {
    const inspect = `spawns.${key}`;
    if (!SPAWN_KEY.test(key))
      fail('spawns', `expected a spawn kind key of letters, digits, '-' or '_', got '${key}'`, inspect);
    if (kind.name.trim() === '' || kind.name.includes('\n')) {
      fail(`spawns '${key}'`, 'expected a one-line name', `${inspect}.name`);
    }
    if (typeof kind.spawnedIn !== 'function') fail(`spawns '${key}'`, 'expected spawnedIn to read a sample', inspect);
  }
}

/** Each world: a unique one-line name, the lesson's encounter, a valid seek, and examples for the lesson's spans. */
function checkVariations(definition: Tech, fail: Fail): void {
  const variations = definition.variations ?? [];
  // One alone says which of the course filter's choices the whole lesson is on.
  if (variations.length < 2 && variations[0]?.setup === undefined) {
    fail('variations', 'expected at least two variations, one that names its setup, or none', 'variations');
  }
  const names = new Set<string>();
  const windows = new Map(definition.sections.map((section) => [section.id, section.goal.within]));
  if (definition.entry) windows.set('entry', definition.entry.corroborate.window[1]);
  for (const [index, variation] of variations.entries()) {
    const at = `variations[${index}]`;
    if (variation.name.trim() === '' || variation.name.includes('\n')) {
      fail(at, 'expected a one-line name', `${at}.name`);
    }
    const where = `variation '${variation.name}'`;
    if (names.has(variation.name)) fail(where, 'expected a unique name', `${at}.name`);
    names.add(variation.name);
    if (variation.situation !== undefined) {
      if (variation.situation.encounter !== definition.situation.encounter) {
        fail(
          where,
          `expected the lesson's encounter ${definition.situation.encounter}, got '${variation.situation.encounter}'`,
          `${at}.situation.encounter`,
        );
      }
      // The app plays every world on the one engine it built for the lesson, and the driver refuses a
      // situation whose constructor options are not that engine's (`applySituation`). Seeds, mechanics
      // and opening commands are applied per run and may differ.
      const own = canonicalJson(definition.situation.options ?? null);
      const other = canonicalJson(variation.situation.options ?? null);
      if (other !== own) {
        fail(
          where,
          `expected the lesson's encounter options ${own}, got ${other}: every world is played on the one engine built for the lesson`,
          `${at}.situation.options`,
        );
      }
      checkSituation(variation.situation, `${where}, `, `${at}.situation`, fail);
    }
    for (const [spanId, example] of Object.entries(variation.example ?? {})) {
      const within = windows.get(spanId);
      if (within === undefined) {
        fail(where, `expected examples only for the lesson's sections, got '${spanId}'`, `${at}.example`);
      }
      checkExample(example, within, definition.spawns ?? {}, (offset, inputIndex, expected) =>
        fail(`${where}, ${spanId}, offset ${offset}`, expected, `${at}.example.${spanId}[${inputIndex}]`),
      );
    }
    if (variation.setup !== undefined && !isOneLine(variation.setup)) {
      fail(where, "expected a one-line setup id, one of the course filter's choices", `${at}.setup`);
    }
    if (variation.arrangement !== undefined && !isOneLine(variation.arrangement)) {
      fail(where, 'expected a one-line arrangement id', `${at}.arrangement`);
    }
    checkTeaching(variation.teaching, `${at}.teaching`, false, (_where, expected, inspect) =>
      fail(where, expected, inspect),
    );
    checkAliases(variation.aliases, `${at}.aliases`, (_where, expected, inspect) => fail(where, expected, inspect));
    if (variation.markers !== undefined) {
      checkMarkers(variation.markers, `${at}.markers`, (_where, expected, inspect) => fail(where, expected, inspect));
    }
  }
  // Worlds of one setup (and arrangement, which the learner sees from the start) are the outcomes the fight
  // deals there: a marker that told them apart would give the outcome away before the fight shows it.
  const bySetup = new Map<string, { readonly index: number; readonly markers: string }>();
  for (const [index, variation] of variations.entries()) {
    const markers = canonicalJson(markersOf(definition, variation));
    const setup = variation.setup ?? '';
    const key = canonicalJson([setup, variation.arrangement ?? null]);
    const first = bySetup.get(key);
    if (first === undefined) bySetup.set(key, { index, markers });
    else if (first.markers !== markers) {
      fail(
        `variation '${variation.name}'`,
        `expected the markers of variation ${first.index}, which ${setup === '' ? 'every world shares' : `shares its setup '${setup}'`}: worlds of one setup mark the same tiles`,
        `variations[${index}].markers`,
      );
    }
  }
  const opensWatch = new Map<string, string>();
  for (const [index, variation] of variations.entries()) {
    if (variation.watchFirst !== true) continue;
    const setup = variation.setup ?? '';
    const other = opensWatch.get(setup);
    if (other !== undefined) {
      fail(
        `variation '${variation.name}'`,
        `expected one variation${setup === '' ? '' : ` of setup '${setup}'`} for Watch to open on, but '${other}' is marked too`,
        `variations[${index}].watchFirst`,
      );
    }
    opensWatch.set(setup, variation.name);
  }
  // A lesson either has the setup dimension in every world or in none: a world without one could
  // never be told apart from the filter's choices.
  const named = variations.filter((variation) => variation.setup !== undefined).length;
  if (named > 0 && named < variations.length) {
    fail(
      'variations',
      `expected every variation to name its setup, or none to, but ${named} of ${variations.length} do`,
      'variations[].setup',
    );
  }
  const arranged = variations.filter((variation) => variation.arrangement !== undefined).length;
  if (arranged > 0 && arranged < variations.length) {
    fail(
      'variations',
      `expected every variation to name its arrangement, or none to, but ${arranged} of ${variations.length} do`,
      'variations[].arrangement',
    );
  }
}

/** The fields of a {@link LessonTeaching}, in the order a lesson says them. Only `focus` is required. */
export const TEACHING_FIELDS = ['opening', 'focus', 'ending'] as const satisfies readonly (keyof LessonTeaching)[];

function isOneLine(text: unknown): boolean {
  return typeof text === 'string' && text.trim() !== '' && !text.includes('\n');
}

/** Each field given is one line; `complete`: the lesson's own, which has its `focus`. */
function checkTeaching(teaching: Partial<LessonTeaching> | undefined, at: string, complete: boolean, fail: Fail): void {
  if (teaching === undefined) return;
  for (const field of TEACHING_FIELDS) {
    const text = teaching[field];
    if (text === undefined && !(complete && field === 'focus')) continue;
    if (!isOneLine(text)) fail('teaching', `expected a one-line ${field}`, `${at}.${field}`);
  }
}

function checkAliases(aliases: readonly string[] | undefined, at: string, fail: Fail): void {
  for (const [index, alias] of (aliases ?? []).entries()) {
    if (!isOneLine(alias))
      fail('aliases', `expected a one-line alias, got ${JSON.stringify(alias)}`, `${at}[${index}]`);
  }
}

/**
 * The teaching of world `index` of a lesson as `tech()` returns it: the Tech's own with that
 * variation's merged over it, field by field. Partial until `focus` is authored somewhere.
 */
export function resolvedTeaching(lesson: Tech, index: number): Partial<LessonTeaching> {
  const own = lesson.variations?.[index]?.teaching;
  return own === undefined ? { ...lesson.teaching } : { ...lesson.teaching, ...own };
}

/** A resolved teaching with its required `focus`, or null while that is missing. */
function completeTeaching(teaching: Partial<LessonTeaching>): LessonTeaching | null {
  return isOneLine(teaching.focus) ? (teaching as LessonTeaching) : null;
}

/**
 * Which worlds of a lesson a launch may pick under an applied setup filter (`ActiveSetupFilter`), by
 * their original index in `variations` (0 for a Tech without variations):
 * - `unfiltered`: no filter is applied, or the lesson has no setup dimension (none of its variations
 *   names a `setup`): every world;
 * - `filtered`: the filter is valid for the lesson's encounter, and these are the worlds on its
 *   choice, in order (`EVERY_SETUP`: all of them); empty when none is, and the lesson is then
 *   excluded, never substituted;
 * - `invalid`: the filter is not one the lesson's encounter declares (another encounter, another key,
 *   or a choice its `TrainingMenu.filter` does not have), with why. Never treated as no filter.
 */
export type EligibleVariations =
  | { readonly kind: 'unfiltered'; readonly indexes: readonly number[] }
  | { readonly kind: 'filtered'; readonly indexes: readonly number[] }
  | { readonly kind: 'invalid'; readonly reason: string };

/** See {@link EligibleVariations}. `lesson` is a Tech as `tech()` returns it, never one of its worlds. */
export function eligibleVariations(lesson: Tech, filter?: ActiveSetupFilter): EligibleVariations {
  if (lesson.variation !== undefined) {
    throw new TrainingError(
      lesson.id,
      'setup filter',
      `expected the lesson, not its world ${lesson.variation}`,
      'the caller: pass the Tech the catalog lists',
    );
  }
  const worlds = variationsOf(lesson);
  const all = Object.freeze(worlds.map((_, index) => index));
  if (filter === undefined) return { kind: 'unfiltered', indexes: all };
  const declared = lesson.situation.trainingMenu?.filter;
  const invalid = (expected: string): EligibleVariations => ({
    kind: 'invalid',
    reason: trainingMessage(lesson.id, 'setup filter', expected, 'the applied filter'),
  });
  if (filter.encounter !== lesson.situation.encounter) {
    return invalid(`expected a filter of ${lesson.situation.encounter}, got one of ${filter.encounter}`);
  }
  if (declared === undefined) return invalid(`expected no filter: ${filter.encounter} declares none`);
  if (filter.key !== declared.key) return invalid(`expected the filter '${declared.key}', got '${filter.key}'`);
  const every = filter.choice === EVERY_SETUP;
  if (!every && !declared.choices.some((choice) => choice.id === filter.choice)) {
    const choices = declared.choices.map((choice) => `'${choice.id}'`).join(', ');
    return invalid(`expected one of the '${declared.key}' choices ${choices}, got '${filter.choice}'`);
  }
  if (worlds.every((world) => world.setup === undefined)) return { kind: 'unfiltered', indexes: all };
  if (every) return { kind: 'filtered', indexes: all };
  return { kind: 'filtered', indexes: Object.freeze(all.filter((index) => worlds[index].setup === filter.choice)) };
}

/**
 * The worlds a launch of `lesson` under `filter` may play, by original index: every world without a
 * filter or a setup dimension, else the filter's own. Throws a `TrainingError` for a filter the
 * lesson's encounter does not declare (never read as no filter) and for a filter none of its worlds
 * is on: such a lesson is not launched, and no other world stands in.
 */
export function launchWorlds(lesson: Tech, filter?: ActiveSetupFilter): readonly number[] {
  // One world launched by itself (a test's, say) is its only world; a filter applies to lessons alone.
  if (lesson.variation !== undefined && filter === undefined) return [0];
  const eligible = eligibleVariations(lesson, filter);
  if (eligible.kind === 'invalid') throw new Error(eligible.reason);
  if (eligible.indexes.length === 0) {
    throw new TrainingError(
      lesson.id,
      'setup filter',
      `expected a world on '${filter?.choice}', but none of its worlds is`,
      'the launch: a lesson the filter excludes is not offered',
    );
  }
  return eligible.indexes;
}

/**
 * The world Watch opens on among `worlds`, those a launch keeps in `variations` order: the one marked
 * `watchFirst`, else the first. For a Tech's variations and for their listings alike.
 */
export function watchOpensOn<World extends { readonly watchFirst?: boolean }>(
  worlds: readonly World[],
): World | undefined {
  return worlds.find((world) => world.watchFirst === true) ?? worlds[0];
}

const WORLDS = new WeakMap<Tech, readonly Tech[]>();

/**
 * Every world of a lesson, in `variations` order: each the Tech with that variation's situation and
 * examples, and its index in `variation`. A Tech without variations is its only world. The same
 * objects each time, so anything cached per Tech (a performance) is cached per world.
 */
export function variationsOf(tech: Tech): readonly Tech[] {
  if (tech.variations === undefined || tech.variation !== undefined) return [tech];
  let worlds = WORLDS.get(tech);
  if (worlds === undefined) {
    worlds = Object.freeze(tech.variations.map((variation, index) => world(tech, variation, index)));
    WORLDS.set(tech, worlds);
  }
  return worlds;
}

/** World `index` of a lesson; see {@link variationsOf}. */
export function techVariation(tech: Tech, index: number): Tech {
  const worlds = variationsOf(tech);
  const found = worlds[index];
  if (found === undefined)
    throw new TrainingError(
      tech.id,
      'variation',
      `expected a world 0..${worlds.length - 1}, got ${index}`,
      'variations',
    );
  return found;
}

/** By when a run has shown which case it is: the tick `offset` of a span, or from the takeover on. */
export type CaseTell = { readonly spanId: string; readonly offset: number } | 'takeover';

/**
 * By when the fight has shown the learner which case of `lesson` its world `index` is. The cases are the
 * worlds of one setup and arrangement: those two are seen from the start and are no outcome. Two cases
 * part where their examples first ask for something different, and the tell of that answer has passed on
 * the tick it lands. Cases that ask for the same throughout are told apart by what was played before the
 * learner took over; where that is the same too, only a roll still to come differs, and nothing here
 * says when it has shown. Null for that, and for a lesson with a single case.
 */
export function caseTell(lesson: Tech, index: number): CaseTell | null {
  const worlds = variationsOf(lesson);
  const own = lesson.variations?.[index];
  if (own === undefined) return null;
  const cases = worlds.filter((_, other) => {
    const { setup, arrangement } = lesson.variations![other];
    return other !== index && setup === own.setup && arrangement === own.arrangement;
  });
  if (cases.length === 0) return null;
  const world = worlds[index];
  let last: { readonly span: number; readonly offset: number } | null = null;
  for (const other of cases) {
    const parts = partsAt(world, other);
    if (parts === null) {
      if (playedBefore(world) === playedBefore(other)) return null;
    } else if (last === null || parts.span > last.span || (parts.span === last.span && parts.offset > last.offset)) {
      last = parts;
    }
  }
  return last === null ? 'takeover' : { spanId: exampleSpans(world)[last.span].id, offset: last.offset };
}

const playedBefore = ({ situation: { prefix, throughTick, baseline } }: Tech) =>
  canonicalJson([prefix, throughTick, baseline.start]);

/** A world's example, span by span in the order they are played. */
const exampleSpans = ({ entry, sections }: Tech) => [
  ...(entry === undefined ? [] : [{ id: 'entry', example: entry.example }]),
  ...sections.map(({ id, example }) => ({ id, example })),
];

/** The first answer two worlds of a lesson do not share, by span and the earlier offset; null when they share all. */
function partsAt(a: Tech, b: Tech): { readonly span: number; readonly offset: number } | null {
  const theirs = exampleSpans(b);
  for (const [span, { example }] of exampleSpans(a).entries()) {
    const other = theirs[span].example;
    for (let at = 0; at < Math.max(example.length, other.length); at++) {
      const [mine, its] = [example[at], other[at]];
      if (mine && its && canonicalJson(mine) === canonicalJson(its)) continue;
      return { span, offset: Math.min(mine?.beforeOffset ?? Infinity, its?.beforeOffset ?? Infinity) };
    }
  }
  return null;
}

/** What a learner calls choice `id` of a course's setup filter: "West wall", or "Both walls" for every one mixed. */
export function setupName(filter: SetupFilter, id: string): string | null {
  if (id === EVERY_SETUP) return filter.everyLabel;
  const choice = filter.choices.find((each) => each.id === id);
  return choice === undefined ? null : `${choice.label} ${filter.label.toLowerCase()}`;
}

/** The name of the world a Tech is; null for a Tech without variations. */
export function variationName(tech: Tech): string | null {
  return tech.variations?.[tech.variation ?? 0]?.name ?? null;
}

/** Which world `tech` is, for its binding code. */
export function worldContextOf(tech: Tech): WorldContext {
  const name = variationName(tech);
  return { variation: name === null ? null : { name, index: tech.variation ?? 0 } };
}

function world(lesson: Tech, variation: Variation, index: number): Tech {
  const example = variation.example ?? {};
  const { teaching: _own, places: _places, placeLabels: _labels, cuePlaces: _cues, ...shared } = lesson;
  const teaching = completeTeaching(resolvedTeaching(lesson, index));
  const markers = markersOf(lesson, variation);
  const made: Tech = Object.freeze({
    ...shared,
    // The world's marker set as a whole: a variation's replaces all three fields.
    ...(markers.places.length === 0 && lesson.places === undefined ? {} : { places: markers.places }),
    ...(markers.placeLabels === undefined ? {} : { placeLabels: markers.placeLabels }),
    ...(markers.cuePlaces === undefined ? {} : { cuePlaces: markers.cuePlaces }),
    ...(teaching === null ? {} : { teaching: Object.freeze(teaching) }),
    ...(variation.setup === undefined ? {} : { setup: variation.setup }),
    situation: variation.situation ?? lesson.situation,
    entry: lesson.entry && Object.freeze({ ...lesson.entry, example: example.entry ?? lesson.entry.example }),
    sections: Object.freeze(
      lesson.sections.map((section) => Object.freeze({ ...section, example: example[section.id] ?? section.example })),
    ),
    variation: index,
  });
  VALIDATED.add(made);
  return made;
}

function checkExample(
  example: readonly OffsetInput[],
  within: number,
  spawns: Readonly<Record<string, SpawnKind>>,
  fail: (offset: number, index: number, expected: string) => never,
): void {
  let previousOffset = 1;
  for (const [index, { beforeOffset: offset, input }] of example.entries()) {
    if (!Number.isInteger(offset) || offset < 1) {
      fail(
        offset,
        index,
        'expected beforeOffset >= 1: the start sample is already committed when its signal is seen, so the first input lands before the next tick',
      );
    }
    if (offset > within) fail(offset, index, `expected the input inside the cycle's ${within} ticks`);
    if (offset < previousOffset) {
      fail(offset, index, `expected inputs in offset order, but offset ${previousOffset} came first`);
    }
    previousOffset = offset;
    checkInput(input, spawns, (expected) => fail(offset, index, expected));
    const { say } = example[index];
    if (say !== undefined && example[index].decision === undefined) {
      fail(offset, index, 'expected only a decision beat to say a line');
    }
    if (typeof say === 'string' && (say.trim() === '' || say.includes('\n'))) {
      fail(offset, index, 'expected the line a decision says to be one line, or null for none');
    }
    if (example[index].flow !== undefined && example[index].decision === undefined) {
      fail(offset, index, 'expected only a decision beat to let the fight run on');
    }
    if (example[index].decision !== undefined && example[index].decision.trim() === '') {
      fail(offset, index, 'expected a decision beat to carry a prompt');
    }
  }
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

function checkSignal(within: number, fail: (expected: string) => never): void {
  if (!isCount(within)) fail(`expected a signal bound of at least 1 tick, got ${within}`);
}

function checkWindow(checkpoint: Checkpoint, within: number, fail: (expected: string) => never): void {
  const [from, to] = checkpoint.window;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > within) {
    fail(
      `expected an inclusive window of offsets inside 1..${within}, got [${from}, ${to}]; offset 0 is the start sample, which no input can change`,
    );
  }
}

function checkInput(
  input: AuthoredInput,
  spawns: Readonly<Record<string, SpawnKind>>,
  fail: (expected: string) => never,
): void {
  const problem = authoredInputProblem(input, spawns);
  if (problem !== null) fail(problem);
}

/**
 * What makes an authored input something a take cannot hold, as an expectation; null when it is valid.
 * A click on a cycle-produced NPC must name one of `spawns`, by a whole index, with a world click.
 */
export function authoredInputProblem(input: AuthoredInput, spawns: Readonly<Record<string, SpawnKind>>): string | null {
  if (input.kind !== 'spawned') return takeInputProblem(input);
  if (input.ctrl !== undefined && input.ctrl !== true)
    return `expected ctrl to be true when present, got ${input.ctrl}`;
  const { spawned, index } = input.target;
  if (!Object.hasOwn(spawns, spawned)) {
    const known = Object.keys(spawns);
    return known.length === 0
      ? `expected the Tech to declare spawn kind '${spawned}' in its spawns, but it declares none`
      : `expected one of the Tech's spawn kinds ${known.map((key) => `'${key}'`).join(', ')}, got '${spawned}'`;
  }
  if (!Number.isInteger(index) || index < 0) return `expected a whole spawn index >= 0, got ${index}`;
  if (!WORLD_CLICKS.has(input.action.type)) {
    return `expected a click on an NPC (${WORLD_CLICK_ACTION_TYPES.join(', ')}), got '${input.action.type}'`;
  }
  return null;
}

/** What makes `input` something a take cannot hold, as an expectation; null when it is a valid take input. */
export function takeInputProblem(input: TakeInput): string | null {
  if (input.ctrl !== undefined && input.ctrl !== true)
    return `expected ctrl to be true when present, got ${input.ctrl}`;
  if (input.kind === 'walk') {
    if (!Number.isInteger(input.to[0]) || !Number.isInteger(input.to[1])) {
      return `expected a walk to a whole tile, got [${input.to.join(',')}]`;
    }
    return null;
  }
  if (!TAKE_ACTIONS.has(input.action.type)) {
    return `expected one of the player's own actions, got '${input.action.type}' (debug, reset and encounter commands are not inputs)`;
  }
  if (input.ctrl === true && !WORLD_CLICKS.has(input.action.type)) {
    return `expected ctrl only on a walk or a click on an NPC, got it on '${input.action.type}'`;
  }
  if (
    input.action.type === 'locInteraction' &&
    (typeof input.action.key !== 'string' || input.action.key.trim() === '')
  ) {
    return `expected an object click to name the object's key, got ${canonicalJson(input.action.key)}`;
  }
  return null;
}

const WORLD_CLICKS: ReadonlySet<string> = new Set(WORLD_CLICK_ACTION_TYPES);
