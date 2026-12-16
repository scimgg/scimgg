import { isCoreEvent } from '../../../core/events/types';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { BANDOS_DEFAULT_LEAD_IN_TICKS } from '../../../encounters/bandos/constants';
import { moveFactsOf, projectGroundClick } from '../../groundClick';
import { protectionAlreadyActive } from '../../guided';
import type {
  Comparability,
  ExampleMatch,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  OffsetInput,
  Opportunity,
  Outcome,
  ProjectedMove,
  Sample,
  Situation,
  TakeInput,
  TickInput,
  Tile,
  Tip,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import { attackingNow, bandos, bandosState, GRAARDOR, graardorAlive, SHOOT, standsOn } from './binding';

/**
 * GeChallengeM's no-tickloss 5:0 with Tumeken's shadow (facts spec, Shadow 5:0): five attacks a lap,
 * one every five ticks from Graardor's appearance, from five marked tiles, and a lap every 25 ticks.
 * Graardor never attacks. Between tiles 4 and 5 the player clicks Take on an anglerfish dropped on
 * tile 5 before he appears: the run to it passes under him, and the Take in force
 * holds him there. The attack clicked as the player reaches the fish replaces the Take, so the fish
 * stays for the next lap.
 *
 * This is one route, declared once (`ROUTE`). The three Shadow lessons are all made from it, and
 * `__tests__/fiveZeroProof.test.ts` proves it on the engine with the game's item stats: the video's
 * inputs are this route, Graardor never attacks, and each rule the lessons state.
 */

/** Ticks between attacks: Tumeken's shadow. */
export const ATTACK_TICKS = 5;
/** One lap: five attacks, from tile 1 round to tile 1. */
export const LAP_TICKS = 5 * ATTACK_TICKS;
/** The tick Graardor appears in the respawn preset (policy 4), which every lap counts from. */
export const APPEARS_ON = BANDOS_DEFAULT_LEAD_IN_TICKS;

const TUMEKENS_SHADOW = 27275;
/** The Magic preset's anglerfish: the item dropped on tile 5. */
export const ANGLERFISH = 13441;
/**
 * The pile the prefix's drop makes: the engine names ground items `gi-1`, `gi-2`, ... in the order
 * they are made since the reset, and the drop is the first. `fiveZeroProof.test.ts` pins it.
 */
export const PILE = 'gi-1';

/**
 * The five attack tiles, in lap order (facts spec, Shadow 5:0: the uploader's tile markers), which the
 * lessons call tile 1 (the start) to tile 5.
 */
const START: Tile = [56, 54];
const SECOND: Tile = [49, 51];
const THIRD: Tile = [54, 44];
const FOURTH: Tile = [51, 40];
const FIFTH: Tile = [59, 48];
export const ATTACK_TILES: readonly Tile[] = [START, SECOND, THIRD, FOURTH, FIFTH];
/** The attack tiles' marker labels, as the lessons name them: a lesson's `placeLabels` for `ATTACK_TILES`. */
export const ATTACK_TILE_LABELS: readonly string[] = ['1 · Start', '2', '3', '4', '5'];

/** After the third attack: one step southeast, then onto the column the video marks (facts spec). */
const SOUTHEAST: Tile = [56, 42];
const DETOUR: Tile = [55, 41];
/** The column the detour must be on two ticks after the third attack: any of its three tiles, the taught one first. */
const DETOUR_COLUMN: readonly Tile[] = [DETOUR, [55, 40], [55, 42]];
/** On the way back: the marked tile beside tile 1, which the video says is optional. */
const NEAR_START: Tile = [57, 53];

interface Stop {
  readonly tile: Tile;
  /** The tile in a sentence. */
  readonly place: string;
  /** The attack's check. */
  readonly attack: string;
  /** Reaching it: its check. */
  readonly arrival: string;
}

export const STOPS: readonly Stop[] = [
  { tile: START, place: 'tile 1', attack: 'attack from tile 1', arrival: 'return to tile 1' },
  { tile: SECOND, place: 'tile 2', attack: 'attack from tile 2', arrival: 'reach tile 2' },
  { tile: THIRD, place: 'tile 3', attack: 'attack from tile 3', arrival: 'reach tile 3' },
  { tile: FOURTH, place: 'tile 4', attack: 'attack from tile 4', arrival: 'reach tile 4' },
  { tile: FIFTH, place: 'tile 5', attack: 'attack from tile 5', arrival: 'reach tile 5' },
];

/** The next lap's first attack, from tile 1 again. */
const NEXT_LAP_ATTACK = "next lap's first attack";
const DETOUR_CHECK = 'detour';
const CROSSING_CHECK = 'run under Graardor';
const FISH_CHECK = 'keep the anglerfish on the floor';

const ATTACK_PROMPT = 'Attack Graardor.';
const TAKE_PROMPT = 'Take the anglerfish.';
/** Take on the anglerfish: the click that runs the player under him. */
export const TAKE: TakeInput = { kind: 'action', action: { type: 'pickupGroundItem', groundItemId: PILE } };

/** A floor click of the route, the tick it lands on, and the tiles that answer it there. */
interface Walk {
  readonly kind: 'walk';
  readonly t: number;
  readonly to: Tile;
  readonly landsOn: number;
  readonly prompt: string;
  /** The check it answers: the arrival it makes, or the detour. */
  readonly check: string;
  /** Where the click may put the player on `landsOn`, all proven: the taught tile first. */
  readonly answers: readonly Tile[];
  /**
   * A click that lands elsewhere on `landsOn` still answers if it carries the player on, with no
   * further click, onto one of `tiles` on tick `t`: proven too.
   */
  readonly orOnBy?: { readonly t: number; readonly tiles: readonly Tile[] };
  /** The attack's line before it already names it: the example's figure says nothing for it. */
  readonly silent: boolean;
}

interface Attack {
  readonly kind: 'attack';
  readonly t: number;
  readonly stop: number;
  /** The figure's line when the clicks after it come too close for their own (`silent`). */
  readonly say?: string;
}

type RouteStep = Attack | Walk | { readonly kind: 'take'; readonly t: number; readonly silent: boolean };

/**
 * The lap, by ticks since Graardor appeared (the tick each input lands on). The video's inputs, and
 * the ticks the simulator puts the player on each tile (facts spec, Shadow 5:0).
 */
export const ROUTE: readonly RouteStep[] = [
  { kind: 'attack', t: 1, stop: 0, say: 'Attack, then run to tile 2.' },
  walk(2, SECOND, 5, 'Click tile 2.', STOPS[1].arrival, { silent: true }),
  { kind: 'attack', t: 6, stop: 1, say: 'Attack, then run to tile 3.' },
  walk(7, THIRD, 10, 'Click tile 3.', STOPS[2].arrival, { silent: true }),
  { kind: 'attack', t: 11, stop: 2, say: 'Attack, then step southeast and southwest.' },
  // Or a click that carries the player onto the column by T13 by itself: straight to (55,41) lands
  // (54,42) on T12 and (55,41) on T13 (fiveZeroProof.test.ts).
  walk(12, SOUTHEAST, 12, 'Step southeast.', DETOUR_CHECK, {
    silent: true,
    orOnBy: { t: 13, tiles: DETOUR_COLUMN },
  }),
  walk(13, DETOUR, 13, 'Step southwest.', DETOUR_CHECK, { silent: true, answers: DETOUR_COLUMN }),
  walk(14, FOURTH, 15, 'Click tile 4.', STOPS[3].arrival),
  { kind: 'attack', t: 16, stop: 3, say: 'Attack, then take the anglerfish.' },
  { kind: 'take', t: 17, silent: true },
  { kind: 'attack', t: 21, stop: 4, say: 'Attack, then click the marked tile.' },
  // Straight to tile 1, two ticks early, is as good (fiveZeroProof.test.ts); the video goes by it.
  walk(22, NEAR_START, 24, 'Click the marked tile next to tile 1.', STOPS[0].arrival, {
    silent: true,
    answers: [NEAR_START, START],
  }),
  walk(25, START, 25, 'Return to tile 1.', STOPS[0].arrival),
];

function walk(
  t: number,
  to: Tile,
  landsOn: number,
  prompt: string,
  check: string,
  options: {
    readonly silent?: boolean;
    readonly answers?: readonly Tile[];
    readonly orOnBy?: Walk['orOnBy'];
  } = {},
): Walk {
  return {
    kind: 'walk',
    t,
    to,
    landsOn,
    prompt,
    check,
    answers: options.answers ?? [to],
    ...(options.orOnBy === undefined ? {} : { orOnBy: options.orOnBy }),
    silent: options.silent === true,
  };
}

const WALKS = ROUTE.filter((step): step is Walk => step.kind === 'walk');
const ATTACKS = ROUTE.flatMap((step) => (step.kind === 'attack' ? [step] : []));
/** The tick the detour must be on its column: two after the third attack. */
const DETOUR_ON = 13;
/**
 * Graardor's south-west tile, by tick of the lap, on the two ticks before the Take in every proven lap:
 * the video's route and each proven detour, alone and with the sergeants on every arrival offset, lap
 * after lap (`fiveZeroProof.test.ts`). Straight from tile 3 to tile 4 leaves him on (51,43) and then
 * (51,42), and he attacks. T16 is the Take's tell; T15 is the tell of the attack before it, whose line
 * already names the Take.
 */
const CROSSING_ANCHORS: ReadonlyMap<number, Tile> = new Map<number, Tile>([
  [15, [54, 43]],
  [16, [53, 42]],
]);
/** The Take's tick, and the ticks the run under him lasts. */
const TAKE_ON = 17;
const CROSSING_TICKS = [17, 18, 19];
const FIFTH_ATTACK = 21;

function inputOf(step: RouteStep): TakeInput {
  return step.kind === 'attack' ? SHOOT : step.kind === 'take' ? TAKE : walkTo(step.to);
}

function promptOf(step: RouteStep): string {
  return step.kind === 'attack' ? ATTACK_PROMPT : step.kind === 'take' ? TAKE_PROMPT : step.prompt;
}

/**
 * The example of the route from tick `from` to tick `to` of a lap, with offsets counted from tick
 * `startsOn` (the section's start), then the next lap's first attack if `thenAttack`. Every input is a
 * decision. An attack and the click after it are a tick apart, too close for two lines over the
 * figure's head: the attack's line names both, and the steps that follow it say nothing.
 */
export function routeExample(part: {
  readonly from: number;
  readonly to: number;
  readonly startsOn: number;
  readonly thenAttack?: boolean;
}): OffsetInput[] {
  const steps = ROUTE.filter((step) => step.t >= part.from && step.t <= part.to);
  const inputs = steps.map((step, index) => {
    const at = beforeOffset(step.t - part.startsOn, inputOf(step));
    if (step.kind === 'attack') {
      // Its own line names the clicks after it only where they are in this example too.
      const names = steps[index + 1]?.t === step.t + 1 && step.say !== undefined;
      return names ? decision(ATTACK_PROMPT, at, step.say) : decision(ATTACK_PROMPT, at);
    }
    return step.silent ? decision(promptOf(step), at, null) : decision(promptOf(step), at);
  });
  if (part.thenAttack !== true) return inputs;
  return [...inputs, decision(ATTACK_PROMPT, beforeOffset(LAP_TICKS + 1 - part.startsOn, SHOOT))];
}

/**
 * The setup every Shadow lesson shares: the Tumeken's shadow preset, started on tile 5; the
 * anglerfish dropped there on tick 1 and a run to tile 1 on tick 2, so the fish lies on tile 5 and the
 * player waits on tile 1 as Graardor appears.
 */
export function shadowSituation(options: {
  readonly sergeants: boolean;
  readonly encounterSeed: number;
  readonly combatSeed: number;
  readonly throughTick: number;
}): Situation {
  const fish = EQUIPMENT_PRESETS.bandos.shadow.inventory.findIndex((slot) => slot?.id === ANGLERFISH);
  if (fish < 0) throw new Error("the Tumeken's shadow preset carries no anglerfish to drop");
  const setup: TickInput[] = [
    beforeTick(1, { kind: 'action', action: { type: 'dropItem', inventoryIndex: fish } }),
    beforeTick(2, walkTo(START)),
  ];
  return bandos.situation({
    sergeants: options.sergeants,
    encounterSeed: options.encounterSeed,
    combatSeed: options.combatSeed,
    gear: 'shadow',
    start: FIFTH,
    prefix: setup,
    throughTick: options.throughTick,
  });
}

/** One lap's inputs by absolute tick, `lap` laps after his appearance: for proofs and prefixes. */
export function lapInputs(lap: number): TickInput[] {
  return ROUTE.map((step) => beforeTick(APPEARS_ON + LAP_TICKS * lap + step.t, inputOf(step)));
}

/** Graardor's appearance `t` ticks ago, as a section's start. */
export function sinceAppearing(t: number, within: number): Opportunity {
  return {
    name: 'Graardor',
    within,
    matches: (sample) => {
      const state = bandosState(sample);
      return state !== null && graardorAlive(sample) && sample.tick - state.bossSpawnTick === t;
    },
  };
}

/**
 * The player's attack with Tumeken's shadow on Graardor started on this sample: its own spell, which
 * casts with no spell named. A splash is still the attack.
 */
export function shadowAttack(sample: Sample): 'shadow' | 'other' | null {
  let found: 'shadow' | 'other' | null = null;
  for (const event of sample.events) {
    if (!isCoreEvent(event, 'attack_started') || event.sourceId !== 'player' || event.targetId !== GRAARDOR) continue;
    if (event.weaponId === TUMEKENS_SHADOW && event.spellId === undefined && event.style === 'magic') return 'shadow';
    found = 'other';
  }
  return found;
}

const pileOnFloor = (sample: Sample) => sample.state.groundItems.some((item) => item.id === PILE);
const onAny = (sample: Sample, tiles: readonly Tile[]) => tiles.some((tile) => standsOn(sample, tile));

/** The tick of the lap that offset `offset` of the section's cycle is on. */
type At = (offset: number) => number;

function attackFrom(stop: number, t: number, at: At, next = false): Outcome {
  const { tile, place, attack } = STOPS[stop];
  return {
    name: next ? NEXT_LAP_ATTACK : attack,
    observe: (sample, cycle) => {
      if (at(cycle.offset) !== t) return null;
      const attacked = shadowAttack(sample);
      if (attacked === 'shadow' && standsOn(sample, tile)) return { passed: true };
      if (attacked === 'other') return { passed: false, reason: "That was not an attack with Tumeken's shadow." };
      if (attacked === 'shadow')
        return { passed: false, reason: `You were not on ${place} when you attacked.`, untipped: true };
      if (next && standsOn(sample, tile)) {
        return { passed: false, reason: 'You got back to tile 1 but missed the next attack.' };
      }
      const appeared = bandosState(sample)?.bossSpawnTick === sample.tick - 1;
      if (stop === 0 && appeared) return { passed: false, reason: 'You did not attack as Graardor appeared.' };
      return { passed: false, reason: `You did not attack from ${place} on time.` };
    },
  };
}

/** Standing on `stop` by the tick before its attack, from the tick the click toward it lands. */
function arrivalOn(stop: number, from: number, by: number, at: At): Outcome {
  const { tile, place, arrival } = STOPS[stop];
  return {
    name: arrival,
    observe: (sample, cycle) => {
      const t = at(cycle.offset);
      if (t < from || t > by) return null;
      if (standsOn(sample, tile)) return { passed: true };
      if (t < by) return null;
      return {
        passed: false,
        reason: stop === 0 ? 'You did not get back to tile 1 in time.' : `You did not reach ${place} in time.`,
      };
    },
  };
}

/** Two ticks after the third attack, on the detour's column (the video: "required"; facts spec). */
function detour(at: At): Outcome {
  return {
    name: DETOUR_CHECK,
    observe: (sample, cycle) => {
      if (at(cycle.offset) !== DETOUR_ON) return null;
      return onAny(sample, DETOUR_COLUMN)
        ? { passed: true }
        : { passed: false, reason: 'You missed the detour tile two ticks after the third attack.' };
    },
  };
}

/**
 * The Take in force while the player runs under Graardor, on every tick from the one it lands to the
 * tick before they reach the fish: the engine's own pending pickup on each sample. That is what holds
 * him; a floor click onto the fish's tile does not (`fiveZeroProof.test.ts`). Guided names a floor
 * click as it is made; the judge says only what the fight shows.
 */
function crossing(at: At): Outcome {
  const last = CROSSING_TICKS[CROSSING_TICKS.length - 1];
  return {
    name: CROSSING_CHECK,
    observe: (sample, cycle) => {
      const t = at(cycle.offset);
      if (!CROSSING_TICKS.includes(t)) return null;
      if (sample.pendingItemPickup !== PILE) {
        return {
          passed: false,
          reason:
            t === TAKE_ON
              ? 'The Take on the anglerfish was not active.'
              : 'The Take on the anglerfish stopped before you got past Graardor.',
        };
      }
      return t === last ? { passed: true } : null;
    },
  };
}

/** The fish still on the floor after the fifth attack: the attack replaced the Take before it was picked up. */
function fishKept(at: At): Outcome {
  return {
    name: FISH_CHECK,
    observe: (sample, cycle) => {
      if (at(cycle.offset) !== FIFTH_ATTACK) return null;
      return pileOnFloor(sample)
        ? { passed: true }
        : { passed: false, reason: 'You picked up the anglerfish. Attack as soon as you reach it.' };
    },
  };
}

/**
 * The lessons that practice part of the lap alone, where the lesson is not it: `crossing` for the run
 * under him (the fourth attack to the fifth), `route` for the rest.
 */
export interface ShadowPractice {
  readonly crossing?: string;
  readonly route?: string;
}

/**
 * The checks of the route from tick `from` to tick `to` of a lap, judged on a section starting on
 * tick `startsOn` of it, then the next lap's first attack if `thenAttack`. Each in the order they
 * fall: attacks, arrivals, the detour, the run under him and the fish.
 */
export function routeChecks(part: {
  readonly from: number;
  readonly to: number;
  readonly startsOn: number;
  readonly thenAttack?: boolean;
  readonly practice?: ShadowPractice;
}): Outcome[] {
  const at: At = (offset) => offset + part.startsOn;
  const offer = (id: string | undefined) => (id === undefined ? {} : { practicedIn: id });
  const route = offer(part.practice?.route);
  const crossingPart = offer(part.practice?.crossing ?? part.practice?.route);
  const inPart = (t: number) => t >= part.from && t <= part.to;
  const checks: Outcome[] = [];
  for (const step of ROUTE) {
    if (!inPart(step.t)) continue;
    const isCrossing = step.t >= 16 && step.t <= FIFTH_ATTACK;
    const practice = isCrossing ? crossingPart : route;
    if (step.kind === 'attack') {
      // A late fifth attack lets the Take pick the fish up on that tick: that is the miss to name.
      if (step.t === FIFTH_ATTACK) checks.push({ ...fishKept(at), ...practice });
      checks.push({ ...attackFrom(step.stop, step.t, at), ...practice });
    } else if (step.kind === 'take') {
      checks.push({ ...crossing(at), ...practice });
      checks.push({ ...arrivalOn(4, TAKE_ON, FIFTH_ATTACK - 1, at), ...practice });
    } else if (step.check === DETOUR_CHECK) {
      if (step.t === DETOUR_ON) checks.push({ ...detour(at), ...practice });
    } else if (step.t !== 22) {
      // The arrival a floor click makes: by the tick before the next attack.
      const stop = STOPS.findIndex((each) => each.tile === step.to);
      const by = (ATTACKS.find((attack) => attack.t > step.t)?.t ?? LAP_TICKS + 1) - 1;
      const first = WALKS.find((each) => each.check === step.check)!.t;
      checks.push({ ...arrivalOn(stop, first, by, at), ...practice });
    }
  }
  if (part.thenAttack === true) checks.push({ ...attackFrom(0, LAP_TICKS + 1, at, true), ...route });
  return checks;
}

/**
 * The goal for the route from tick `from` to tick `to`, through `within` ticks of the section: every
 * check, and no attack from Graardor. `also` adds the lesson's own hazards.
 */
export function routeGoal(
  part: Parameters<typeof routeChecks>[0] & { readonly within: number; readonly also?: readonly Hazard[] },
): Goal {
  return {
    expect: routeChecks(part),
    avoid: [bandos.graardorAttack, ...(part.also ?? [])],
    checkpoints: [],
    within: part.within,
    timeout: 'The lap did not finish.',
  };
}

/** Where the lap stands on `sample`: ticks since Graardor appeared and the tick within the lap. Null before he appears. */
export interface ShadowPhase {
  readonly since: number;
  /** Ticks into the lap: 0 on the tick a lap starts (his appearance, then every 25 ticks). */
  readonly t: number;
}

export function shadowPhase(sample: Sample): ShadowPhase | null {
  const state = bandosState(sample);
  if (state === null) return null;
  const since = sample.tick - state.bossSpawnTick;
  return since < 0 ? null : { since, t: since % LAP_TICKS };
}

const ATTACK_CHECKS = [...STOPS.map((stop) => stop.attack), NEXT_LAP_ATTACK];

/** The rhythm as a rule: an attack as he appears, then on every fifth tick, counted from his appearance alone. */
export const SHADOW_RHYTHM_TIP: Tip = {
  text: 'Attack as he appears, then every five ticks.',
  checks: ATTACK_CHECKS,
  decisions: [ATTACK_PROMPT],
  follow: (sample) => {
    const phase = shadowPhase(sample);
    return phase !== null && graardorAlive(sample) && phase.since % ATTACK_TICKS === 0 ? [SHOOT] : [];
  },
};

const sameTile = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];

/**
 * The floor click of `step`, judged by where it puts the learner: on one of the tiles proven for the
 * tick it lands (`Walk.answers`), or carried on by itself onto one proven for a later tick
 * (`Walk.orOnBy`), read that far. The lesson teaches the video's tile, so it is the marker, shown on
 * the tick it lands. None reachable in time from where the learner stands: not held.
 */
function floorAim(
  step: Walk,
  tellTick: number,
  sample: Sample,
): GroundClickAim | { kind: 'not-applicable'; reason: string } {
  const tickOf = (t: number) => tellTick + 1 + (t - step.t);
  const landsOn = tickOf(step.landsOn);
  const later = step.orOnBy === undefined ? null : { tick: tickOf(step.orOnBy.t), tiles: step.orOnBy.tiles };
  const readsThrough = later === null ? landsOn : Math.max(landsOn, later.tick);
  const onTime = (move: ProjectedMove) => {
    if (step.answers.some((tile) => sameTile(move.at(landsOn), tile))) return true;
    return later?.tiles.some((tile) => sameTile(move.at(later.tick), tile)) === true;
  };
  const answeredBy = (move: ProjectedMove) =>
    onTime(move)
      ? ({ accepted: true } as const)
      : ({ accepted: false, reason: "That click won't put you on the marked tile in time." } as const);
  const facts = moveFactsOf(sample);
  const reachable = [...step.answers, ...(later?.tiles ?? [])].some((to) => {
    const move = projectGroundClick(facts, { to }, [], readsThrough);
    return !('unknown' in move) && answeredBy(move).accepted;
  });
  if (!reachable) return { kind: 'not-applicable', reason: "You can't reach the marked tile in time from here." };
  return {
    instruction: step.prompt,
    readsThrough,
    ...(readsThrough === landsOn ? {} : { marksAt: landsOn }),
    checks: [step.check],
    marks: [step.answers[0]],
    answeredBy,
  };
}

/**
 * Guided's say on the lap: an attack is not asked of a learner already attacking Graardor or once he
 * is dead; the Take not while it is in force; Protect from Missiles not once it is on; a floor click
 * is judged by its aim on the `lap` section, which starts as a lap does.
 */
export const SHADOW_GUIDANCE: Guidance = {
  applies: (beat) => {
    const { resolved, sample } = beat;
    if (protectionAlreadyActive(resolved, sample))
      return { kind: 'satisfied', reason: 'Protect from Missiles is already on.' };
    if (resolved.kind !== 'action') return undefined;
    const { action } = resolved;
    if (action.type === 'attackTarget' && action.targetId === GRAARDOR) {
      if (!graardorAlive(sample)) return { kind: 'not-applicable', reason: 'Graardor is dead.' };
      if (attackingNow(sample, GRAARDOR)) return { kind: 'satisfied', reason: 'You are already attacking Graardor.' };
    }
    if (action.type === 'pickupGroundItem' && action.groundItemId === PILE) {
      if (!graardorAlive(sample)) return { kind: 'not-applicable', reason: 'Graardor is dead.' };
      if (sample.pendingItemPickup === PILE)
        return { kind: 'satisfied', reason: 'You are already taking the anglerfish.' };
    }
    return undefined;
  },
  groundClickAim: (beat) => {
    if (beat.sectionId !== 'lap') return undefined;
    const step = WALKS.find((candidate) => candidate.t === beat.offset);
    if (step === undefined) return undefined;
    if (!graardorAlive(beat.sample)) return { kind: 'not-applicable', reason: 'Graardor is dead.' };
    return floorAim(step, beat.sample.tick, beat.sample);
  },
};

/** The ticks a run covers: two tiles a tick. */
const runReach = (ticks: number) => 2 * Math.max(0, ticks);

/** Why the ghost shows the clean lap only as a reference: no way back into the lap is proven. */
export const FISH_GONE = 'The anglerfish is gone. Restart to practice the crossing.';
export const ATTACKED = 'Graardor got an attack in. Restart to try the lap again.';

/**
 * What the ghost shows of the example's lap beside the learner's fight on this sample, read afresh on
 * every sample and never shifted in time (the lap's rhythm is what is judged). Nothing compares his
 * attack timing: done right he is never in reach to use it (`fiveZeroProof.test.ts`).
 * - The fish picked up, or Graardor got an attack in: the clean lap as a reference only. No way back
 *   to the lap is proven, so the lesson says only to restart.
 * - Off the lap for now (too far from the next attack tile to make it, off the detour's column two
 *   ticks after the third attack, Graardor not where every proven lap has him on the two ticks before
 *   the Take, the
 *   Take not in force while the lap runs under him, the staff not ready on the tick before an attack):
 *   hidden, until the first sample the learner's fight is back in a state the lap shows. Each is read
 *   from that sample alone.
 * - Graardor dead: hidden.
 */
export function shadowMatch(
  sample: Sample,
): Extract<ExampleMatch, { readonly kind: 'aligned' | 'hidden' | 'reference' }> {
  const phase = shadowPhase(sample);
  if (phase === null) return { kind: 'aligned' };
  if (!graardorAlive(sample)) return { kind: 'hidden', reason: 'Graardor is dead.' };
  if (!pileOnFloor(sample)) return { kind: 'reference', reason: FISH_GONE };
  const state = bandosState(sample)!;
  if (state.lastBossAttack !== null && state.lastBossAttack.launchTick >= state.bossSpawnTick) {
    return { kind: 'reference', reason: ATTACKED };
  }
  const { t } = phase;
  if (t === DETOUR_ON && !onAny(sample, DETOUR_COLUMN))
    return { kind: 'hidden', reason: "You're not on the detour tile." };
  // Before the Take the run under him needs him where every proven lap has him.
  const anchor = CROSSING_ANCHORS.get(t);
  if (anchor !== undefined) {
    const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR);
    if (graardor === undefined || !sameTile([graardor.position[0], graardor.position[1]], anchor)) {
      return { kind: 'hidden', reason: 'Graardor is on a different tile.' };
    }
  }
  if (CROSSING_TICKS.includes(t) && sample.pendingItemPickup !== PILE) {
    return { kind: 'hidden', reason: "You aren't taking the anglerfish." };
  }
  // The next attack at or after this tick, and its tile; past the fifth, the next lap's first.
  const next = ATTACKS.find((attack) => attack.t >= t) ?? { t: LAP_TICKS + 1, stop: 0 };
  const ticksLeft = Math.max(0, next.t - 1 - t);
  const [px, py] = sample.state.playerPosition;
  const [tx, ty] = STOPS[next.stop].tile;
  if (Math.max(Math.abs(px - tx), Math.abs(py - ty)) > runReach(ticksLeft)) {
    return { kind: 'hidden', reason: "You're too far from the tile for this attack." };
  }
  if (t === next.t - 1 && sample.state.playerNextAttackTick > sample.tick + 1) {
    return { kind: 'hidden', reason: "Tumeken's shadow is not ready for this attack." };
  }
  return { kind: 'aligned' };
}

/** The ghost's policy for the Shadow lessons, per sample: {@link shadowMatch}. */
export const SHADOW_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: ({ sample }) => shadowMatch(sample),
};
