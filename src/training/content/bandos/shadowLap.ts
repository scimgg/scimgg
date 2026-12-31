import { isCoreEvent } from '../../../core/events/types';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { BANDOS_DEFAULT_LEAD_IN_TICKS } from '../../../encounters/bandos/constants';
import { protectionAlreadyActive } from '../../guided';
import type {
  BeatContext,
  Comparability,
  ExampleMatch,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Situation,
  TakeInput,
  TickInput,
  Tile,
  Tip,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import {
  attackingNow,
  bandos,
  bandosState,
  GRAARDOR,
  graardorAlive,
  otherClick,
  outOfRange,
  SHOOT,
  standsOn,
} from './binding';
import { type AheadInput, lapGoesOn, RUN_ON, runAim } from './fightAhead';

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
 * The five attack tiles, in lap order (facts spec, Shadow 5:0: the uploader's tile markers): tile 1 (the
 * start) to tile 5 in this code. A learner knows them by `ATTACK_TILE_LABELS`.
 */
const START: Tile = [56, 54];
const SECOND: Tile = [49, 51];
const THIRD: Tile = [54, 44];
const FOURTH: Tile = [51, 40];
const FIFTH: Tile = [59, 48];
export const ATTACK_TILES: readonly Tile[] = [START, SECOND, THIRD, FOURTH, FIFTH];
/**
 * What a learner sees on each of them: what the player does there. The fish lies on the fifth, and is
 * clicked from the fourth. A lesson's `placeLabels` for `ATTACK_TILES`.
 */
export const ATTACK_TILE_LABELS = ['Start', 'Second attack', 'Third attack', 'Fourth attack', 'Fifth attack'] as const;

/** After the third attack: one step southeast, then onto the column the video marks (facts spec). */
const SOUTHEAST: Tile = [56, 42];
const DETOUR: Tile = [55, 41];
/** The column every proven lap has the learner on two ticks after the third attack, which is where the ghost expects them. */
const DETOUR_COLUMN: readonly Tile[] = [DETOUR, [55, 40], [55, 42]];
/** The tick the detour must be on its column: two after the third attack. */
const DETOUR_ON = 13;
/** On the way back: the marked tile beside tile 1, which the video says is optional. */
const NEAR_START: Tile = [57, 53];

interface Stop {
  readonly tile: Tile;
  /** The tile in a sentence, by its name on the floor, for the example's prompts. */
  readonly place: string;
  /** The attack's check. */
  readonly attack: string;
}

const ATTACK_NAMES = ['first attack', 'second attack', 'third attack', 'fourth attack', 'fifth attack'] as const;
export const STOPS: readonly Stop[] = ATTACK_TILES.map((tile, index) => ({
  tile,
  place: `the ${ATTACK_TILE_LABELS[index]} tile`,
  attack: ATTACK_NAMES[index],
}));

/** The next lap's first attack. */
const NEXT_LAP_ATTACK = "next lap's first attack";
const CROSSING_CHECK = 'run under Graardor';
const FISH_CHECK = 'keep the anglerfish on the floor';

const ATTACK_PROMPT = 'Attack Graardor.';
/** Said as the click it is: picking the fish up is the miss. The game's option on it is Take. */
const TAKE_PROMPT = 'Click the anglerfish.';
const DETOUR_PROMPTS = ['Step southeast.', 'Step southwest.'] as const;
/** Take on the anglerfish: the click that runs the player under him. */
export const TAKE: TakeInput = { kind: 'action', action: { type: 'pickupGroundItem', groundItemId: PILE } };

/** A floor click of the route. */
interface Walk {
  readonly kind: 'walk';
  readonly t: number;
  readonly to: Tile;
  readonly prompt: string;
  /** What Guided asks for it: what the click is for, wherever it goes. */
  readonly ask: string;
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
  { kind: 'attack', t: 1, stop: 0, say: 'Cast, then run.' },
  walk(2, SECOND, `Run to ${STOPS[1].place}.`, { silent: true }),
  { kind: 'attack', t: 6, stop: 1, say: 'Cast, then run.' },
  walk(7, THIRD, `Run to ${STOPS[2].place}.`, { silent: true }),
  { kind: 'attack', t: 11, stop: 2, say: 'Cast, then step southeast and southwest.' },
  walk(12, SOUTHEAST, DETOUR_PROMPTS[0], { silent: true, ask: 'Step southeast to draw Graardor over.' }),
  walk(13, DETOUR, DETOUR_PROMPTS[1], { silent: true, ask: 'Now step southwest, and keep drawing him over.' }),
  walk(14, FOURTH, `Run to ${STOPS[3].place}.`),
  { kind: 'attack', t: 16, stop: 3, say: 'Cast, then click the anglerfish.' },
  { kind: 'take', t: 17, silent: true },
  { kind: 'attack', t: 21, stop: 4, say: 'Cast, then head back.' },
  // Straight to tile 1 is as good (fiveZeroProof.test.ts); the video goes by the tile next to it.
  walk(22, NEAR_START, 'Click the tile next to the start.', { silent: true }),
  walk(25, START, 'Run back to the start.'),
];

function walk(
  t: number,
  to: Tile,
  prompt: string,
  options: { readonly silent?: boolean; readonly ask?: string } = {},
): Walk {
  return { kind: 'walk', t, to, prompt, ask: options.ask ?? RUN_ON, silent: options.silent === true };
}

const WALKS = ROUTE.filter((step): step is Walk => step.kind === 'walk');
const ATTACKS = ROUTE.flatMap((step) => (step.kind === 'attack' ? [step] : []));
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
 * figure's head: the attack's line names both, and the steps that follow it say nothing. `lines` gives
 * the attack on a tick of the lap a line of its own instead.
 */
export function routeExample(part: {
  readonly from: number;
  readonly to: number;
  readonly startsOn: number;
  readonly thenAttack?: boolean;
  readonly lines?: Readonly<Record<number, string>>;
}): OffsetInput[] {
  const steps = ROUTE.filter((step) => step.t >= part.from && step.t <= part.to);
  const inputs = steps.map((step, index) => {
    const at = beforeOffset(step.t - part.startsOn, inputOf(step));
    if (step.kind === 'attack') {
      const line = part.lines?.[step.t];
      if (line !== undefined) return decision(ATTACK_PROMPT, at, line);
      // Its own line names the clicks after it only where they are in this example too.
      const names = steps[index + 1]?.t === step.t + 1 && step.say !== undefined;
      return names ? decision(ATTACK_PROMPT, at, step.say) : decision(ATTACK_PROMPT, at);
    }
    return decision(promptOf(step), at, step.silent ? null : step.kind === 'walk' ? 'Run now.' : TAKE_PROMPT);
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

/** An attack with the staff on the tick it is due, wherever it is made from. */
function attackOn(stop: number, t: number, at: At, next = false): Outcome {
  return {
    name: next ? NEXT_LAP_ATTACK : STOPS[stop].attack,
    observe: (sample, cycle) => {
      if (at(cycle.offset) !== t) return null;
      const attacked = shadowAttack(sample);
      if (attacked === 'shadow') return { passed: true };
      if (attacked === 'other') return { passed: false, reason: "That was not an attack with Tumeken's shadow." };
      const appeared = bandosState(sample)?.bossSpawnTick === sample.tick - 1;
      if (stop === 0 && appeared) return { passed: false, reason: 'You did not attack as Graardor appeared.' };
      if (attackingNow(sample, GRAARDOR) && outOfRange(sample)) {
        return {
          passed: false,
          reason: 'You were too far away to attack on time. Stay closer to Graardor.',
          untipped: true,
        };
      }
      return {
        passed: false,
        reason: next ? 'You finished the lap but missed the next attack.' : "You didn't cast on time.",
      };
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
              ? 'Click the anglerfish itself to run under Graardor.'
              : 'You stopped going for the fish too early. Wait until you pass Graardor before clicking again.',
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

/** What a whole lap leaves behind: it can be run again. Read on the next lap's first attack, by looking ahead at the lap as taught. */
function lapRepeats(at: At): Outcome {
  return {
    name: 'ready for another lap',
    observe: (sample, cycle) => {
      if (at(cycle.offset) !== LAP_TICKS + 1) return null;
      return lapGoesOn(sample, {
        inputs: clicksAfter(sample.tick, 1, LAP_TICKS),
        through: sample.tick + LAP_TICKS,
        pile: FIFTH,
      })
        ? { passed: true }
        : {
            passed: false,
            reason:
              "You finished the lap, but the next one wouldn't work from there. Finish closer to where you started.",
            untipped: true,
          };
    },
  };
}

/** The lap's clicks on the `ticks` ticks after tick `tick`, which is tick `t` of a lap: lap after lap, as the example makes them. */
function clicksAfter(tick: number, t: number, ticks: number): AheadInput[] {
  const lapStart = tick - t;
  return [0, 1, 2]
    .flatMap((lap) => ROUTE.map((step) => ({ tick: lapStart + LAP_TICKS * lap + step.t, input: inputOf(step) })))
    .filter((input) => input.tick > tick && input.tick <= tick + ticks);
}

/**
 * The checks of the route from tick `from` to tick `to` of a lap, judged on a section starting on tick
 * `startsOn` of it, then with `thenAttack` the next lap's first attack and that the lap can go round
 * again. Each in the order they fall: attacks, the run under him and the fish. Nothing asks where the
 * learner stood. `practice`: the lesson that practices the route alone, where the lesson is not it.
 */
export function routeChecks(part: {
  readonly from: number;
  readonly to: number;
  readonly startsOn: number;
  readonly thenAttack?: boolean;
  readonly practice?: string;
}): Outcome[] {
  const at: At = (offset) => offset + part.startsOn;
  const checks = ROUTE.filter((step) => step.t >= part.from && step.t <= part.to).flatMap((step): Outcome[] => {
    if (step.kind === 'walk') return [];
    if (step.kind === 'take') return [crossing(at)];
    // A late fifth attack lets the Take pick the fish up on that tick: that is the miss to name.
    return [...(step.t === FIFTH_ATTACK ? [fishKept(at)] : []), attackOn(step.stop, step.t, at)];
  });
  if (part.thenAttack === true) checks.push(attackOn(0, LAP_TICKS + 1, at, true), lapRepeats(at));
  return part.practice === undefined ? checks : checks.map((check) => ({ ...check, practicedIn: part.practice }));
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

/**
 * The way round to the fourth attack's tile as a rule: the two steps on the two ticks after the third attack. Straight
 * there, he attacks in six of the seven worlds `fiveZeroProof.test.ts` plays (facts spec, Shadow 5:0).
 */
export const SHADOW_DETOUR_TIP: Tip = {
  text: 'After your third cast, step southeast, then southwest. Going straight risks an attack.',
  checks: [],
  decisions: DETOUR_PROMPTS,
  follow: (sample) => {
    const phase = shadowPhase(sample);
    if (phase === null || !graardorAlive(sample)) return [];
    // A click made on this sample lands on the next tick.
    const lands = phase.t + 1;
    return lands === DETOUR_ON - 1 ? [walkTo(SOUTHEAST)] : lands === DETOUR_ON ? [walkTo(DETOUR)] : [];
  },
};

const sameTile = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];

/**
 * The floor click `beat` asks for, judged by what it does for the lap (`runAim`): any tile he does not
 * reach them on, that the next attack leaves from on time, with the route's other clicks still to come or
 * without them. The route's tile is the one marked. Undefined where the section asks for none.
 */
function walkAim(beat: BeatContext, engaged = false): GroundClickAim | null | undefined {
  if (beat.sectionId !== 'lap') return undefined;
  const step = WALKS.find((candidate) => candidate.t === beat.offset);
  if (step === undefined) return undefined;
  const { tick } = beat.sample;
  const next = ATTACKS.find((attack) => attack.t > step.t);
  const attack = tick + 1 + (next?.t ?? LAP_TICKS + 1) - step.t;
  // Through the lap after this one: what it takes to go round again.
  const ahead = 2 * LAP_TICKS - step.t;
  return runAim(
    beat.sample,
    {
      inputs: clicksAfter(tick + 1, step.t, ahead),
      attack,
      through: tick + 1 + ahead,
      pile: FIFTH,
    },
    {
      instruction: step.ask,
      checks: [next === undefined ? NEXT_LAP_ATTACK : STOPS[next.stop].attack, bandos.graardorAttack.name],
      marks: [step.to],
      engaged,
    },
  );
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
        return { kind: 'satisfied', reason: 'You have already clicked the anglerfish.' };
    }
    return undefined;
  },
  groundClickAim: (beat) => {
    const aim = walkAim(beat);
    return aim === null ? { kind: 'not-applicable', reason: 'Graardor is dead.' } : aim;
  },
  otherAnswer: (beat) => otherClick(beat, walkAim(beat, true) ?? null),
};

/** The ticks a run covers: two tiles a tick. */
const runReach = (ticks: number) => 2 * Math.max(0, ticks);

/** Why the ghost shows the clean lap only as a reference: no way back into the lap is proven. */
export const FISH_GONE = 'The anglerfish is gone. Restart to practice the crossing.';
export const ATTACKED = 'Graardor attacked you. Restart to try the lap again.';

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
    return { kind: 'hidden', reason: 'You took a different route after the third cast.' };
  // Before the Take the run under him needs him where every proven lap has him.
  const anchor = CROSSING_ANCHORS.get(t);
  if (anchor !== undefined) {
    const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR);
    if (graardor === undefined || !sameTile([graardor.position[0], graardor.position[1]], anchor)) {
      return { kind: 'hidden', reason: 'Graardor is on a different tile.' };
    }
  }
  if (CROSSING_TICKS.includes(t) && sample.pendingItemPickup !== PILE) {
    return { kind: 'hidden', reason: "You aren't targeting the anglerfish." };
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
