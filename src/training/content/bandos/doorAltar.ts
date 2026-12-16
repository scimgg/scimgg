import {
  BANDOS_ALTAR_KEY,
  BANDOS_DEFAULT_LEAD_IN_TICKS,
  BANDOS_DOOR_KEY,
  BANDOS_MIDDLE_ROW,
} from '../../../encounters/bandos/constants';
import { protectionAlreadyActive } from '../../guided';
import type {
  Comparability,
  ExampleMatch,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  OffsetInput,
  Outcome,
  Sample,
  TakeInput,
  TickInput,
  Tile,
  Tip,
} from '../../model';
import { beforeOffset, clickObject, decision, protect, walkTo } from '../../tech';
import { attackingNow, bandos, bandosState, GRAARDOR, graardorAlive, SHOOT, shotAtGraardor, standsOn } from './binding';

/**
 * The door-altar lap on the middle row, as the Wiki's markers lay it out (facts spec, The altar-door
 * route) and capture K12 plays it (Packet-observed laps): a shot every four ticks from Graardor's
 * appearance, from the six marked tiles in turn; a click on the altar after the Shoot-Altar shot and
 * on the door after the Shoot-Door shot, which runs the player under him while he is held; and a
 * floor click to the next marked tile after each shot between. Objects at the ends, floor in between.
 *
 * This is one route, declared once. The three ranged lessons and the clean-up's opening are all made
 * from it. `__tests__/doorAltarLap.test.ts` proves it on the engine, with the game's item stats: the
 * shots on their ticks from their tiles, and no attack from Graardor.
 */

/** Ticks between shots: the bow on Rapid. */
export const SHOT_TICKS = 4;
/** One lap: six shots, from Shoot-Altar round to Shoot-Altar. */
export const LAP_TICKS = 6 * SHOT_TICKS;
/** The tick Graardor appears in the respawn preset (policy 4), which every lap counts from. */
export const APPEARS_ON = BANDOS_DEFAULT_LEAD_IN_TICKS;

/** The lap's stops, by index into the Wiki's middle row (south to north): up the A tiles, down the D tiles. */
const LAP_ORDER = [0, 2, 4, 5, 3, 1] as const;
/** The six marked tiles, the method's places. */
export const ROW_TILES: readonly Tile[] = BANDOS_MIDDLE_ROW.map((marker): Tile => [marker.tile[0], marker.tile[1]]);

/**
 * The labels of `tiles`, each a tile of the middle row, as the Wiki's altar-door pack labels it
 * (Shoot-Altar, D, A, D, A, Shoot-Door): a lesson's `placeLabels` for those places. Throws for a tile
 * off the row, so a lesson's places and their labels cannot drift apart.
 */
export function rowLabels(tiles: readonly Tile[]): readonly string[] {
  return tiles.map(([x, y]) => {
    const marker = BANDOS_MIDDLE_ROW.find(({ tile }) => tile[0] === x && tile[1] === y);
    if (marker === undefined) throw new Error(`[${x}, ${y}] is not a tile of the altar-door middle row`);
    return marker.label;
  });
}
const ROW_X = BANDOS_MIDDLE_ROW[0].tile[0];

interface Stop {
  readonly tile: Tile;
  /** The tile in a sentence: "the first A tile". */
  readonly place: string;
  /** The shot's check. */
  readonly shot: string;
  /** Reaching it: its check, for a stop reached by a move of the lap. */
  readonly arrival: string;
  /** Going back down the row, where leaving the row is the mistake to name. */
  readonly southbound: boolean;
}

const STOP_WORDS = [
  { place: 'Shoot-Altar', shot: 'opening shot', arrival: 'return to Shoot-Altar' },
  { place: 'the first A tile', shot: 'shot from the first A tile', arrival: 'first A tile' },
  { place: 'the second A tile', shot: 'shot from the second A tile', arrival: 'second A tile' },
  { place: 'Shoot-Door', shot: 'Shoot-Door shot', arrival: 'Shoot-Door tile' },
  { place: 'the first D tile', shot: 'shot from the first D tile', arrival: 'first D tile' },
  { place: 'the second D tile', shot: 'shot from the second D tile', arrival: 'second D tile' },
] as const;

export const STOPS: readonly Stop[] = LAP_ORDER.map((row, index) => ({
  tile: ROW_TILES[row],
  ...STOP_WORDS[index],
  // From the first D tile to Shoot-Altar: the way back.
  southbound: index >= 4 || index === 0,
}));

/** The opening shot of the next lap, from Shoot-Altar again. */
export const NEXT_LAP_SHOT = "next lap's first shot";

type Move =
  | {
      readonly kind: 'object';
      readonly key: string;
      readonly object: string;
      readonly crossing: string;
      /** Graardor's south-west tile while the click holds him, from the click to his next step. */
      readonly holdAnchor: Tile;
    }
  | { readonly kind: 'floor' };

/**
 * After each stop's shot: the altar after Shoot-Altar's, the door after Shoot-Door's, the floor after
 * the rest. The anchors he is held on are K12's and the video's (facts spec, What the shared rules
 * derive from that, Boss holds).
 */
const MOVES: readonly Move[] = [
  { kind: 'object', key: BANDOS_ALTAR_KEY, object: 'altar', crossing: 'altar crossing', holdAnchor: [54, 44] },
  { kind: 'floor' },
  { kind: 'floor' },
  { kind: 'object', key: BANDOS_DOOR_KEY, object: 'door', crossing: 'door crossing', holdAnchor: [54, 52] },
  { kind: 'floor' },
  { kind: 'floor' },
];
/** He is held from the tick of the click to the tick before his next step, which is when the next shot is fired. */
export const HOLD_TICKS = SHOT_TICKS;

/** What the click after stop `index`'s shot is on, in a prompt: "the altar", "the next A tile". */
const CLICK_ON = [
  'the altar',
  'the next A tile',
  'the Shoot-Door tile',
  'the door',
  'the next D tile',
  'the Shoot-Altar tile',
];

/** One step of the lap: stop `index`'s shot, then the move to the next stop. Offsets from Graardor's appearance. */
export interface LapStep {
  readonly index: number;
  readonly stop: Stop;
  readonly shotOffset: number;
  readonly moveOffset: number;
  readonly move: Move;
  readonly to: Stop;
  /** The move's input: the object, or the floor of the next stop. */
  readonly input: TakeInput;
  readonly prompt: string;
}

export const LAP: readonly LapStep[] = STOPS.map((stop, index) => {
  const move = MOVES[index];
  const to = STOPS[(index + 1) % STOPS.length];
  return {
    index,
    stop,
    shotOffset: 1 + SHOT_TICKS * index,
    moveOffset: 2 + SHOT_TICKS * index,
    move,
    to,
    input: move.kind === 'object' ? clickObject(move.key) : walkTo(to.tile),
    prompt: `Click ${CLICK_ON[index]}.`,
  };
});

const SHOOT_PROMPT = 'Attack Graardor.';

/** The lap steps a lesson plays (by index into {@link LAP}), and whether the next stop's shot ends it. */
export interface LapPart {
  readonly steps: readonly number[];
  /** The shot from the stop after the last step, four ticks after that step's shot. */
  readonly thenShot: boolean;
}

/** The shot after `part`'s last step: the stop it moves to, and the offset it is due on. */
function closingShot(part: LapPart): { readonly stop: Stop; readonly offset: number; readonly name: string } | null {
  if (!part.thenShot) return null;
  const last = LAP[part.steps[part.steps.length - 1]];
  const wraps = last.to === STOPS[0];
  return { stop: last.to, offset: last.shotOffset + SHOT_TICKS, name: wraps ? NEXT_LAP_SHOT : last.to.shot };
}

/**
 * The example of `part`: each step's shot and its move, then the closing shot. Every input is a
 * decision. A shot and the click after it are a tick apart, too close for two lines over the
 * figure's head: the shot's line names both.
 */
export function lapExample(part: LapPart): OffsetInput[] {
  const inputs = part.steps.flatMap((index) => {
    const step = LAP[index];
    return [
      decision(SHOOT_PROMPT, beforeOffset(step.shotOffset, SHOOT), `Shoot, then click ${CLICK_ON[index]}.`),
      decision(step.prompt, beforeOffset(step.moveOffset, step.input), null),
    ];
  });
  const closing = closingShot(part);
  return closing === null ? inputs : [...inputs, decision(SHOOT_PROMPT, beforeOffset(closing.offset, SHOOT))];
}

const WHOLE_LAP = [0, 1, 2, 3, 4, 5] as const;

/** One lap's inputs played as the lesson plays them, from `appearsOn` + `lap` laps, by absolute tick. */
function lapInputs(lap: number): TickInput[] {
  return lapExample({ steps: WHOLE_LAP, thenShot: false }).map((input) => ({
    beforeTick: APPEARS_ON + LAP_TICKS * lap + input.beforeOffset,
    input: input.input as TakeInput,
  }));
}

/** Protect from Missiles, on before Graardor appears, as the Wiki's middle row says (facts spec, The altar-door route). */
export const MISSILES: TakeInput = protect('range');
/** Ticks before he appears that the preparation for him starts. */
export const PREPARE_LEAD = 4;

/**
 * The lap played from the respawn up to tick `throughTick`, by absolute tick: Protect from Missiles as the
 * preparation turns it on, then the lap round and round. For a lesson that opens later in the fight.
 */
export function lapsThrough(throughTick: number): TickInput[] {
  const laps = Math.ceil((throughTick - APPEARS_ON) / LAP_TICKS) + 1;
  return [
    { beforeTick: APPEARS_ON - PREPARE_LEAD + 1, input: MISSILES },
    ...Array.from({ length: laps }, (_, lap) => lapInputs(lap)).flat(),
  ].filter((input) => input.beforeTick <= throughTick);
}

/**
 * The shot from `stop`'s tile on the tick it is due: the engine's own `attack_started` from the player at
 * Graardor, on a sample that stands them on the tile. A zero hit is still the shot. `nextLap`: the
 * opening shot of the lap after the one the cycle plays.
 */
function shotFrom(stop: Stop, offset: number, name: string, nextLap = false): Outcome {
  return {
    name,
    observe: (sample, cycle) => {
      if (cycle.offset !== offset) return null;
      if (shotAtGraardor(sample) && standsOn(sample, stop.tile)) return { passed: true };
      const appeared = bandosState(cycle.start)?.bossSpawnTick === cycle.start.tick;
      // Shoot-Altar is on the way back except for the very first shot of the fight.
      const wayBack = stop.southbound && (stop !== STOPS[0] || nextLap || !appeared);
      if (wayBack && sample.state.playerPosition[0] !== ROW_X) {
        return { passed: false, reason: 'You left the row on the way back.', untipped: true };
      }
      if (shotAtGraardor(sample)) {
        return { passed: false, reason: `You were not on ${stop.place} when you shot.`, untipped: true };
      }
      if (nextLap && standsOn(sample, stop.tile)) {
        return { passed: false, reason: 'You got back to the start but missed the next shot.' };
      }
      if (stop === STOPS[0] && !nextLap && appeared) {
        return { passed: false, reason: 'You did not shoot as Graardor appeared.' };
      }
      return { passed: false, reason: `You did not shoot from ${stop.place} on time.` };
    },
  };
}

/** Standing on `stop` by the tick before its shot, reached by the move after the shot before it. */
function arrivalOn(step: LapStep): Outcome {
  const { to } = step;
  const last = step.shotOffset + SHOT_TICKS - 1;
  return {
    name: to.arrival,
    observe: (sample, cycle) => {
      if (cycle.offset < step.moveOffset || cycle.offset > last) return null;
      if (standsOn(sample, to.tile)) return { passed: true };
      if (cycle.offset < last) return null;
      if (to.southbound && sample.state.playerPosition[0] !== ROW_X) {
        return { passed: false, reason: 'You left the row on the way back.' };
      }
      return {
        passed: false,
        reason:
          to === STOPS[0] ? 'You did not get back to Shoot-Altar in time.' : `You did not reach ${to.place} in time.`,
      };
    },
  };
}

/**
 * The object click in force for the two ticks after it is made, while the player runs under Graardor
 * and he is held (facts spec, What the shared rules derive from that): the engine's own pending
 * interaction. Any other click, or an item, calls it off (policy 3); that it ended is all that is said.
 */
function crossing(step: LapStep): Outcome {
  const { move } = step;
  if (move.kind !== 'object') throw new Error('a crossing is an object click');
  const other = move.key === BANDOS_ALTAR_KEY ? 'door' : 'altar';
  /** The cycles whose click was in force on its first tick: keyed by the cycle's own start sample. */
  const held = new WeakSet<Sample>();
  return {
    name: move.crossing,
    observe: (sample, cycle) => {
      const pending = sample.pendingLocInteraction;
      if (cycle.offset === step.moveOffset) {
        if (pending === move.key) {
          held.add(cycle.start);
          return null;
        }
        if (pending !== null) return { passed: false, reason: `You clicked the ${other}, not the ${move.object}.` };
        return {
          passed: false,
          reason: standsOn(sample, step.stop.tile)
            ? `You did not click the ${move.object}.`
            : `You moved without targeting the ${move.object}.`,
        };
      }
      if (cycle.offset !== step.moveOffset + 1 || !held.has(cycle.start)) return null;
      return pending === move.key
        ? { passed: true }
        : { passed: false, reason: `The ${move.object} click was canceled before you got past Graardor.` };
    },
  };
}

/**
 * The lessons that practice a lap's checks alone, where the lesson is not it: `opening` for the opening
 * (the first shot, the run under him and the shot from the first A tile), `route` for the rest.
 */
export interface LapPractice {
  readonly opening?: string;
  readonly route?: string;
}

/** The checks of `part`: each step's shot, its crossing or the arrival its move makes, then the closing shot. */
export function lapChecks(part: LapPart & { readonly practice?: LapPractice }): Outcome[] {
  const offer = (id: string | undefined) => (id === undefined ? {} : { practicedIn: id });
  const opening = offer(part.practice?.opening ?? part.practice?.route);
  const route = offer(part.practice?.route);
  const checks = part.steps.flatMap((index) => {
    const step = LAP[index];
    const practice = index === 0 ? opening : route;
    return [
      { ...shotFrom(step.stop, step.shotOffset, step.stop.shot), ...(index <= 1 ? opening : route) },
      ...(step.move.kind === 'object' ? [{ ...crossing(step), ...practice }] : []),
      { ...arrivalOn(step), ...practice },
    ];
  });
  const closing = closingShot(part);
  const next =
    closing === null
      ? []
      : [
          {
            ...shotFrom(closing.stop, closing.offset, closing.name, closing.name === NEXT_LAP_SHOT),
            ...(closing.stop === STOPS[1] ? opening : route),
          },
        ];
  return [...checks, ...next];
}

/**
 * The lap's goal for `part`, through `within` ticks: every check, and no attack from Graardor. `also`
 * adds the lesson's own hazards.
 */
export function lapGoal(
  part: LapPart & { readonly within: number; readonly practice?: LapPractice; readonly also?: readonly Hazard[] },
): Goal {
  return {
    expect: lapChecks(part),
    avoid: [bandos.graardorAttack, ...(part.also ?? [])],
    checkpoints: [],
    within: part.within,
    timeout: 'The lap did not finish.',
  };
}

/** The names of the shot checks, for the rhythm tip. */
const SHOT_CHECKS = [...STOPS.map((stop) => stop.shot), NEXT_LAP_SHOT];

/**
 * The rhythm as a rule: a shot on every fourth tick from the one Graardor appears on, counted from his
 * appearance and nothing else. The ticks the lap's shots are due on (`SHOT_TICKS`).
 */
export const RHYTHM_TIP: Tip = {
  text: 'Shoot as he appears, then every four ticks.',
  checks: SHOT_CHECKS,
  decisions: [SHOOT_PROMPT],
  follow: (sample) => {
    const phase = lapPhase(sample);
    return phase !== null && graardorAlive(sample) && phase.since % SHOT_TICKS === 0 ? [SHOOT] : [];
  },
};

/**
 * The floor click after stop `index`'s shot, judged by where it takes the learner: on the next marked
 * tile by the tick before its shot. The lesson teaches that one tile, so it is the marker.
 */
function floorAim(step: LapStep, tellTick: number): GroundClickAim {
  const { to } = step;
  // The tell is the tick before the click lands; the next shot is due three ticks after it lands.
  const readsThrough = tellTick + (step.shotOffset + SHOT_TICKS - 1) - (step.moveOffset - 1);
  return {
    instruction: step.prompt,
    readsThrough,
    checks: [to.arrival],
    marks: [to.tile],
    answeredBy: (move) => {
      const [x, y] = move.at(readsThrough);
      return x === to.tile[0] && y === to.tile[1]
        ? { accepted: true }
        : { accepted: false, reason: `That click won't put you on ${to.place} in time for the next shot.` };
    },
  };
}

/**
 * Guided's say on the lap: a shot is not asked of a learner already attacking Graardor or once he is
 * dead; Protect from Missiles not once it is on; a floor click is judged by its aim; an object click is
 * exact, because the floor beside it does not hold him.
 */
export function lapGuidance(lapSection: string): Guidance {
  return {
    applies: (beat) => {
      const { resolved, sample } = beat;
      if (protectionAlreadyActive(resolved, sample)) {
        return { kind: 'satisfied', reason: 'Protect from Missiles is already on.' };
      }
      if (
        resolved.kind === 'action' &&
        resolved.action.type === 'attackTarget' &&
        resolved.action.targetId === GRAARDOR
      ) {
        if (!graardorAlive(sample)) return { kind: 'not-applicable', reason: 'Graardor is dead.' };
        if (attackingNow(sample, GRAARDOR)) return { kind: 'satisfied', reason: 'You are already attacking Graardor.' };
      }
      return undefined;
    },
    groundClickAim: (beat) => {
      if (beat.sectionId !== lapSection) return undefined;
      const step = LAP.find((candidate) => candidate.moveOffset === beat.offset && candidate.move.kind === 'floor');
      if (step === undefined) return undefined;
      if (!graardorAlive(beat.sample)) return { kind: 'not-applicable', reason: 'Graardor is dead.' };
      return floorAim(step, beat.sample.tick);
    },
  };
}

/**
 * Where the lap stands on `sample`, by the fight's own clock: the ticks since Graardor appeared and
 * the tick within the lap, the next shot and the stop it is fired from, the crossing whose hold is on
 * (if any), and when the clean lap has him ready to attack. One reading of the route, for anything
 * that asks what the method expects now. Null before he appears.
 */
export interface LapPhase {
  readonly since: number;
  /** Ticks into the lap: 0 on the tick a lap starts (Graardor's appearance, then every 24 ticks). */
  readonly offset: number;
  /** The next shot at or after this tick, by its offset in the lap (25 for the next lap's opening shot). */
  readonly shot: { readonly offset: number; readonly stop: Stop };
  /** The object crossing whose hold is on: from its click to his next step. */
  readonly crossing: (LapStep & { readonly move: Extract<Move, { readonly kind: 'object' }> }) | null;
  /**
   * The tick the clean lap has him ready on, by the shared flinch rule: each end shot's hit lands
   * three ticks after it and puts his next attack three ticks after that (facts spec, Why he does not
   * swing); null before the first of those hits. `doorAltarLap.test.ts` pins it on the engine.
   */
  readonly readyOn: number | null;
}

/** The two end shots (Shoot-Altar's and Shoot-Door's): their hits land three ticks after, and flinch him three more. */
const END_SHOT_HIT_TICKS = 3;
const FLINCH_TICKS = 3;

export function lapPhase(sample: Sample): LapPhase | null {
  const state = bandosState(sample);
  if (state === null) return null;
  const since = sample.tick - state.bossSpawnTick;
  if (since < 0) return null;
  const offset = since % LAP_TICKS;
  const lapStart = sample.tick - offset;
  const next = LAP.find((step) => step.shotOffset >= offset);
  const shot =
    next === undefined ? { offset: LAP_TICKS + 1, stop: STOPS[0] } : { offset: next.shotOffset, stop: next.stop };
  const crossing =
    LAP.find(
      (step): step is LapStep & { readonly move: Extract<Move, { readonly kind: 'object' }> } =>
        step.move.kind === 'object' && offset >= step.moveOffset && offset <= step.moveOffset + HOLD_TICKS,
    ) ?? null;
  // The latest end-shot hit at or before this tick, this lap or the one before.
  const hits = [LAP[0], LAP[3]].flatMap((step) => {
    const lands = step.shotOffset + END_SHOT_HIT_TICKS;
    return [lapStart + lands, lapStart - LAP_TICKS + lands];
  });
  const landed = hits.filter((tick) => tick <= sample.tick && tick >= state.bossSpawnTick);
  const readyOn = landed.length === 0 ? null : Math.max(...landed) + FLINCH_TICKS;
  return { since, offset, shot, crossing, readyOn };
}

/** The ticks a run covers: two tiles a tick. */
const runReach = (ticks: number) => 2 * Math.max(0, ticks);

/**
 * What the ghost shows of the example's lap beside the learner's fight on this sample, read afresh on
 * every sample and never shifted in time (the lap's rhythm is what is judged). HP, damage, the
 * sergeants and the prayer do not enter it.
 * - Graardor's next attack off the lap's tick (he got an attack in, or a shot of the lap came late):
 *   the clean lap as a reference only. His rhythm does not come back to the lap's by itself, and no
 *   way back to it is proven, so the lesson says only to restart.
 * - Off the lap for now (off the route for the next shot, Graardor off his hold tile or not held
 *   through a crossing, the bow not ready on the tick before a shot): hidden, until the first sample
 *   the learner's fight is back in a state the lap shows.
 * - Graardor dead: hidden.
 */
export const OUT_OF_STEP = "Graardor's attack timing changed. Restart to try the opening again.";

export function lapMatch(sample: Sample): Extract<ExampleMatch, { readonly kind: 'aligned' | 'hidden' | 'reference' }> {
  const phase = lapPhase(sample);
  if (phase === null) return { kind: 'aligned' };
  const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR);
  if (graardor === undefined || !graardor.alive) return { kind: 'hidden', reason: 'Graardor is dead.' };
  const ready = graardor.attackTimer?.nextAttackTick ?? null;
  if (ready !== phase.readyOn) return { kind: 'reference', reason: OUT_OF_STEP };
  const { crossing } = phase;
  if (crossing !== null) {
    const [x, y] = graardor.position;
    if (x !== crossing.move.holdAnchor[0] || y !== crossing.move.holdAnchor[1]) {
      return { kind: 'hidden', reason: 'Graardor is on a different tile.' };
    }
    // The click is in force from the tick it lands until the next shot replaces it.
    if (phase.offset < crossing.shotOffset + SHOT_TICKS && sample.pendingLocInteraction !== crossing.move.key) {
      return { kind: 'hidden', reason: `You aren't targeting the ${crossing.move.object}.` };
    }
  }
  // On the shot's own tick and the tick before it, on its tile; before that, near enough to run there.
  const ticksLeft = Math.max(0, phase.shot.offset - 1 - phase.offset);
  const [px, py] = sample.state.playerPosition;
  const [tx, ty] = phase.shot.stop.tile;
  if (Math.max(Math.abs(px - tx), Math.abs(py - ty)) > runReach(ticksLeft)) {
    return { kind: 'hidden', reason: "You're too far from the tile for this shot." };
  }
  // On the tick before a shot, the bow must be ready for it.
  if (phase.offset === phase.shot.offset - 1 && sample.state.playerNextAttackTick > sample.tick + 1) {
    return { kind: 'hidden', reason: 'Your bow is not ready for this shot.' };
  }
  return { kind: 'aligned' };
}

/** The ghost's policy for the door-altar lessons, per sample: {@link lapMatch}. */
export const LAP_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: ({ sample }) => lapMatch(sample),
};
