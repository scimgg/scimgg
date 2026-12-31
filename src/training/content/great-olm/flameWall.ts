import { WATERING_CAN_DOSE_ITEM_IDS } from '../../../data/itemIds';
import {
  canSpawnOlmFlameWallAt,
  lateralOffset,
  OLM_ARENA_RECT,
  OLM_FIRE_DOUSED_EVENT,
} from '../../../encounters/greatOlm/constants';
import { FLAME_WALL_EXPIRY_TICKS } from '../../../encounters/greatOlm/hazards';
import { OLM_FIRE_WALL_ACTOR_PREFIX } from '../../../npcs/olm/constants';
import { moveFactsOf } from '../../groundClick';
import type {
  BeatApplicability,
  BeatContext,
  Comparability,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  OffsetInput,
  Outcome,
  Sample,
  Situation,
  SpawnKind,
  TakeInput,
  Tile,
  Tip,
  UntilRule,
  WorldContext,
} from '../../model';
import { beforeOffset, beforeTick, clickSpawned, decision, walkTo } from '../../tech';
import { SPECIAL_LAP } from './acid';
import { actHead, attackReach, type OlmWall, olm, olmState, playerAttack, tickOfOffset, wallOf } from './binding';
import {
  ATTACK,
  canTurnFrom,
  goalOf,
  LAP,
  LAP_CHECKS,
  LAP_LOST,
  LAP_TICKS,
  lapAt,
  lapEnds,
  type MeleePlan,
  meleeLapComparability,
  planGuidance,
  quietUntil,
  RECOVER_ID,
  RUN_PROMPT,
  TOO_FAR_TO_SWING,
  TOO_FAR_TO_TURN,
  WALL_NAMES,
  WALLS,
} from './meleeCycle';
import {
  backInLap,
  startAim,
  tilesApart,
  type WayBack,
  wayBackExample,
  wayBackGuidance,
  wayBackReminders,
} from './meleeRecover';
import { specialTile, standardTile } from './standardTiles';

/**
 * Flame Wall in the 4:1 lap, before it and in it. It stands on the rows either side of the player he attacks, and he
 * cannot cast it where one of them is off the floor or out of his sight (facts spec, Flame Skip;
 * `canSpawnOlmFlameWallAt`). The lap's one attack is taken at Thumb, where it always fits. Two ways to deal with it,
 * each a pair of worlds, and which one the learner is in shows from the first tick: there is a wall or there is not.
 *
 * - `skip`: his attack is taken past the start, where no wall fits. The first swing is made on the way back and the
 *   second at Thumb, so the lap keeps all four and can be played so every time.
 * - `escape`: the wall is up around Thumb. One Fire put out opens its tile, and whoever is off the row by the time
 *   the wall ends is not burned. The lap is lost by then, and the way back is `meleeRecover.ts`'s own: the start,
 *   and his next claw special. Hence the Fire on the start's side.
 *
 * Both are his own casts. `__tests__/flameWall.test.ts` plays them, on both walls.
 */

/* ------------------------------------------------------------------------------------------------
 * The worlds.
 * --------------------------------------------------------------------------------------------- */

export type FlameWay = 'skip' | 'escape';
export interface FlameWorld {
  readonly name: string;
  readonly wall: OlmWall;
  readonly way: FlameWay;
}
const WAY_NAMES: Readonly<Record<FlameWay, string>> = {
  skip: 'skip the flames',
  escape: 'get out of the flames',
};
export const FLAME_WORLDS: readonly FlameWorld[] = WALLS.flatMap((wall) =>
  (['skip', 'escape'] as const).map((way) => ({ name: `${WALL_NAMES[wall]}, ${WAY_NAMES[way]}`, wall, way })),
);
const worldOf = ({ variation }: WorldContext) => FLAME_WORLDS[variation?.index ?? 0];

/** The lap offset each way opens on: Olm turning back to the melee hand, or the wall closing. */
export const OPENS: Readonly<Record<FlameWay, number>> = { skip: 0, escape: LAP.olmAttack + 2 };
/**
 * The lap each way is played in. The way out is three laps later, one round of his claw specials: Crystal Burst is
 * the next one, then Lightning. No tick is in both, so the clock tells them apart for {@link untilDealtWith}, which
 * sees one sample and not how the section opened.
 */
const LAPS: Readonly<Record<FlameWay, number>> = { skip: SPECIAL_LAP, escape: SPECIAL_LAP + 3 * LAP_TICKS };
/** A fight in which he casts it on that lap's attack, on both walls. */
const FLAME_SEED: Readonly<Record<FlameWay, number>> = { skip: 1, escape: 27 };
/** The player's rolls: the first swings hold his head on the hand, and so do those back in after the flames. */
const COMBAT_SEED: Readonly<Record<FlameWay, number>> = { skip: 1, escape: 4 };
/** The courses' gear has nothing that douses, on the Arceuus spellbook: a watering can does (facts spec, Douse). */
const WATERING_CAN = WATERING_CAN_DOSE_ITEM_IDS[WATERING_CAN_DOSE_ITEM_IDS.length - 1];

export const flameSituation = (
  { wall, way }: Pick<FlameWorld, 'wall' | 'way'>,
  { seed = FLAME_SEED[way], combatSeed = COMBAT_SEED[way] } = {},
): Situation => {
  const lap = LAPS[way];
  return olm.methodSituation({
    wall,
    style: 'melee',
    element: 'flame',
    carries: WATERING_CAN,
    seed,
    combatSeed,
    prefix: [
      ...quietUntil(wall, lap),
      ...(way === 'skip'
        ? []
        : [
            beforeTick(lap + LAP.pinkyAttack, ATTACK),
            beforeTick(lap + LAP.toThumb, walkTo(standardTile(wall, 'Thumb'))),
            beforeTick(lap + LAP.thumbAttack, ATTACK),
          ]),
    ],
    throughTick: lap + OPENS[way] - 1,
  });
};
/** The tick a way's section opens on. */
export const opensOn = (way: FlameWay) => LAPS[way] + OPENS[way];

/* ------------------------------------------------------------------------------------------------
 * Reading the flames.
 * --------------------------------------------------------------------------------------------- */

/** The row between the walls of the Flame Wall that stands, or is on its way; null for none. */
export const flameRow = (sample: Sample): number | null => olmState(sample)?.flameWalls?.[0]?.corridorY ?? null;
const between = (sample: Sample) => sample.state.playerPosition[1] === flameRow(sample);
export const flameBurned = (sample: Sample) =>
  sample.state.damageHistory.some((hit) => hit.source === 'OlmFlameWall' && hit.tick === sample.tick);
export const fireDoused = (sample: Sample) => sample.events.some((event) => event.type === OLM_FIRE_DOUSED_EVENT);
const isFire = (input: TakeInput) =>
  input.kind === 'action' &&
  input.action.type === 'npcInteraction' &&
  input.action.targetId.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX);

/** A tile of either wall is open: a doused Fire's is, a tick after the douse. */
function gapOpen(sample: Sample): boolean {
  const row = flameRow(sample);
  const { walkableTiles } = moveFactsOf(sample).arena;
  if (row === null) return false;
  for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
    if (walkableTiles?.has(`${x},${row - 1}`) || walkableTiles?.has(`${x},${row + 1}`)) return true;
  }
  return false;
}

/** The Fires lit on this sample in the wall on the start's side, nearest the learner first. */
export const startFires: SpawnKind = {
  name: 'fire between you and the start',
  spawnedIn: (sample) => {
    const row = flameRow(sample);
    const wall = wallOf(sample);
    if (row === null || wall === null) return [];
    const [x] = sample.state.playerPosition;
    return sample.state.npcs
      .filter(
        (npc) =>
          npc.id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX) &&
          npc.spawnTick === sample.tick &&
          lateralOffset(wall, npc.position[1]) > lateralOffset(wall, row),
      )
      .sort((a, b) => Math.abs(a.position[0] - x) - Math.abs(b.position[0] - x))
      .map((npc) => npc.id);
  },
};

/* ------------------------------------------------------------------------------------------------
 * The routes.
 * --------------------------------------------------------------------------------------------- */

const SKIP_PROMPT = 'Run to the No wall here tile.';
/** The run back to Thumb, straight after the first swing, and the click there for the second. */
const BACK_ON = LAP.thumbAttack + 1;
const AGAIN_ON = LAP.secondThumbAttack - 1;

const skipExample = (wall: OlmWall): OffsetInput[] => [
  decision('Attack the melee hand.', beforeOffset(LAP.pinkyAttack, ATTACK), 'Attack the melee hand, then run.'),
  decision(SKIP_PROMPT, beforeOffset(LAP.toThumb, walkTo(specialTile(wall, 'noWall'))), null),
  decision(
    'Olm attacked. Click the melee hand.',
    beforeOffset(LAP.thumbAttack, ATTACK),
    'No wall. Swing, then run back.',
  ),
  decision(RUN_PROMPT('Thumb'), beforeOffset(BACK_ON, walkTo(standardTile(wall, 'Thumb'))), null),
  decision('Click the melee hand.', beforeOffset(AGAIN_ON, ATTACK), 'Click the hand again.'),
];

/** The Fires can be clicked from this offset, and the gap is open two ticks after the click. */
export const DOUSE_ON = 3;
const GAP_AFTER = 2;
/** Back at the start until his next special step, a lap after the last. */
export const WAY_BACK: WayBack = { backOn: DOUSE_ON + GAP_AFTER, cueOn: LAP_TICKS - OPENS.escape };
const DOUSE_PROMPT = 'Click a fire between you and the start.';

const escapeExample = (wall: OlmWall): OffsetInput[] => [
  decision(
    DOUSE_PROMPT,
    beforeOffset(DOUSE_ON, clickSpawned('fire', 0, { type: 'npcInteraction' })),
    'Put out this fire.',
  ),
  ...wayBackExample(wall, WAY_BACK),
];

export const flameExample = ({ wall, way }: FlameWorld): OffsetInput[] =>
  way === 'skip' ? skipExample(wall) : escapeExample(wall);

/* ------------------------------------------------------------------------------------------------
 * The checks: each way's own, by whether a wall stands as the section opens.
 * --------------------------------------------------------------------------------------------- */

export const FLAME_CHECKS = { skip: 'skipping the Flame Wall', escape: 'getting out of the Flame Wall' } as const;
/** Long enough to miss the first claw special, and finish a lap from the next. */
export const FLAME_WITHIN = WAY_BACK.cueOn + 2 * LAP_TICKS;

const wayAt = (start: Sample): FlameWay => (flameRow(start) === null ? 'skip' : 'escape');
const only = (way: FlameWay, outcome: Outcome): Outcome => ({
  ...outcome,
  observe: (sample, cycle) => (wayAt(cycle.start) === way ? outcome.observe(sample, cycle) : { passed: true }),
});

/** Nothing on the floor as he attacks: read the fight, not the tile. */
const skipped: Outcome = {
  name: FLAME_CHECKS.skip,
  observe: (sample, { offset }) => {
    if (offset !== LAP.olmAttack) return null;
    return flameRow(sample) === null
      ? { passed: true }
      : { passed: false, reason: 'Olm put a Flame Wall around you. There was room for it where you stood.' };
  },
};

/** The wall that stands as the section opens ends without burning them. */
function gotOut(): Outcome {
  const doused = new WeakSet<Sample>();
  return {
    name: FLAME_CHECKS.escape,
    observe: (sample, { start }) => {
      if (fireDoused(sample)) doused.add(start);
      if (flameBurned(sample)) {
        return {
          passed: false,
          reason: doused.has(start)
            ? "You put out a fire but didn't run through the gap, so the flames burned you."
            : 'You stayed between the walls, so the flames burned you.',
        };
      }
      return flameRow(sample) === null ? { passed: true } : null;
    },
  };
}

/** The lap up to its second swing, from where the next turn can still be made. */
const throughSecondSwing = () =>
  goalOf(
    LAP_CHECKS.filter(({ offset }) => offset <= LAP.secondThumbAttack),
    { within: LAP.secondThumbAttack, timeout: '', practice: LAP_LOST },
  );

export function flameGoal(): Goal {
  return {
    expect: [
      only('skip', skipped),
      ...throughSecondSwing().expect.map((outcome) => only('skip', outcome)),
      only('escape', gotOut()),
      ...backInLap(FLAME_WITHIN).map((outcome) => only('escape', { ...outcome, practicedIn: RECOVER_ID })),
    ],
    avoid: wayBackReminders.map(
      (hazard): Hazard => ({
        ...hazard,
        // Between the walls, getting out is all there is to say.
        observe: (sample, cycle) =>
          wayAt(cycle.start) === 'escape' && flameRow(sample) === null ? hazard.observe(sample, cycle) : null,
      }),
    ),
    checkpoints: [],
    within: FLAME_WITHIN,
    timeout: "You didn't get back into the cycle.",
  };
}

/** The second swing of a lap with no wall in it, or the end of the lap started again. */
export const untilDealtWith: UntilRule = {
  signal: {
    name: 'the cycle going on',
    matches: (sample) => sample.tick === LAPS.skip + LAP.secondThumbAttack || lapEnds.matches(sample),
  },
  // The section waits one tick for its start.
  within: FLAME_WITHIN + 1,
  onTimeout: { passed: true },
  ending: "You're back in the cycle.",
};

/* ------------------------------------------------------------------------------------------------
 * Guided: before the wall.
 * --------------------------------------------------------------------------------------------- */

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;
type Aim = GroundClickAim | NotApplicable;
const NOT_HERE: NotApplicable = { kind: 'not-applicable', reason: 'Olm is not here.' };

const FITS = 'A Flame Wall still fits around that tile.';
const UNSEEN = "Olm can't see you there. He'd turn instead of attacking.";
const TURNS_EARLY = 'Olm would lose sight of you there and turn early.';

/** Seen as he attacks, from where no wall fits, and back in reach for the swing after it. */
function skipAim(sample: Sample, wall: OlmWall, tickOf: (offset: number) => number): Aim {
  const state = olmState(sample);
  const reach = attackReach(sample, 'melee');
  if (state === null || reach === null) return NOT_HERE;
  const { headDirection: direction, cycleStep: step, shiftedAuto } = state;
  const acts = tickOf(LAP.olmAttack);
  return {
    instruction: "Stand where a Flame Wall doesn't fit.",
    readsThrough: acts,
    marksAt: acts - 1,
    checks: [FLAME_CHECKS.skip],
    marks: [specialTile(wall, 'noWall')],
    answeredBy: (move) => {
      const [x, y] = move.at(acts - 1);
      if (!actHead(wall, 'melee', { direction, step, shiftedAuto, hit: false }, [x, y]).attacks) {
        return { accepted: false, reason: UNSEEN };
      }
      if (canSpawnOlmFlameWallAt([x, y], direction, wall)) return { accepted: false, reason: FITS };
      return reach.leavesFrom(move.at(acts)) ? { accepted: true } : { accepted: false, reason: TOO_FAR_TO_SWING };
    },
  };
}

/** Back along the hand for the second swing, to where the next turn can be made from, his head still on it. */
function backAim(sample: Sample, wall: OlmWall, tickOf: (offset: number) => number): Aim {
  const state = olmState(sample);
  const reach = attackReach(sample, 'melee');
  if (state === null || reach === null) return NOT_HERE;
  const { headDirection: direction, cycleStep: step, shiftedAuto } = state;
  const facts = moveFactsOf(sample);
  const swing = tickOf(LAP.secondThumbAttack);
  const quiet = tickOf(2 * LAP.olmAttack);
  const turnable = new Map<string, boolean>();
  return {
    instruction: 'Run along his hand toward the middle.',
    readsThrough: swing - 1,
    checks: LAP_CHECKS.filter(({ offset }) => offset === LAP.secondThumbAttack).map(({ name }) => name),
    marks: [standardTile(wall, 'Thumb')],
    answeredBy: (move) => {
      const seen = actHead(wall, 'melee', { direction, step, shiftedAuto, hit: true }, move.at(quiet - 1));
      if (seen.head.direction !== direction) return { accepted: false, reason: TURNS_EARLY };
      // The hand is clicked a tick ahead, as they get there.
      const from = move.at(quiet - 1);
      if (!reach.leavesFrom(from, 2)) return { accepted: false, reason: TOO_FAR_TO_SWING };
      const stand: Tile = reach.after(from, 2);
      const turns =
        turnable.get(`${stand}`) ?? canTurnFrom(facts, wall, stand, tickOf(LAP.toTurn), tickOf(LAP.turnAttack));
      turnable.set(`${stand}`, turns);
      return turns ? { accepted: true } : { accepted: true, costs: TOO_FAR_TO_TURN };
    },
  };
}

const SKIP_PLAN: MeleePlan = {
  runs: [
    { kind: 'aimed', offset: LAP.toThumb, aim: skipAim },
    { kind: 'aimed', offset: BACK_ON, aim: backAim },
  ],
  shift: 0,
  walksBack: [AGAIN_ON],
};
const skipGuidance = planGuidance(() => SKIP_PLAN);

/* ------------------------------------------------------------------------------------------------
 * Guided: out of it.
 * --------------------------------------------------------------------------------------------- */

const BURNED = "You'd still be between the walls when they end, and they'd burn you.";
/** Tiles a learner can run, from the claw special to the swing that starts the lap, and be at the hand for it. */
const RUN_BACK_IN = 2 * LAP.olmAttack;
const back = wayBackGuidance(() => WAY_BACK);

const isRunOut = ({ input }: Pick<BeatContext, 'input'>) => input.beforeOffset === WAY_BACK.backOn;

/** The start, or anywhere else out of the flames that his next claw special finds them on, near enough to the hand. */
function outAim(beat: BeatContext): Aim | undefined {
  const { sample } = beat;
  const wall = wallOf(sample);
  const row = flameRow(sample);
  if (wall === null) return undefined;
  const cueOn = tickOfOffset(beat, WAY_BACK.cueOn);
  // The walls are gone by then, though they still stand on the tell: only how far it is counts.
  const aim = startAim(sample, wall, cueOn, (from) => tilesApart(from, standardTile(wall, 'Thumb')) <= RUN_BACK_IN);
  if ('kind' in aim || row === null || !between(sample)) return aim;
  const ends = cueOn - (LAP_TICKS - LAP.olmAttack - FLAME_WALL_EXPIRY_TICKS);
  return {
    ...aim,
    checks: [FLAME_CHECKS.escape, ...(aim.checks ?? [])],
    answeredBy: (move) => (move.at(ends - 1)[1] === row ? { accepted: false, reason: BURNED } : aim.answeredBy(move)),
  };
}

const STILL_BURNING = 'The fire is still burning. Click it again, then run back to the start.';
/**
 * A douse is on its way: they are running to the Fire, with no walk of their own over it, or it went out on this
 * tick and its tile opens on the next.
 */
const dousing = (sample: Sample) =>
  fireDoused(sample) || (sample.walkTarget === null && sample.state.playerMovementPath.length > 0);

const escapeGuidance: Guidance = {
  ...back,
  applies: (beat) => {
    const { sample, resolved } = beat;
    if (isFire(resolved)) {
      if (flameRow(sample) === null) return { kind: 'not-applicable', reason: 'The Flame Wall is gone.' };
      return between(sample) ? undefined : { kind: 'satisfied', reason: "You're already out of the Flame Wall." };
    }
    if (isRunOut(beat) && between(sample) && !gapOpen(sample)) {
      return dousing(sample) ? { kind: 'later' } : { kind: 'not-applicable', reason: STILL_BURNING };
    }
    return back.applies?.(beat);
  },
  groundClickAim: (beat) => (isRunOut(beat) ? outAim(beat) : back.groundClickAim?.(beat)),
  otherAnswer: (beat) =>
    // Any Fire of either wall makes a way out in time.
    isFire(beat.resolved) ? (input) => (isFire(input) ? { accepted: true } : undefined) : back.otherAnswer?.(beat),
};

const guidanceOf = (context: WorldContext) => (worldOf(context).way === 'skip' ? skipGuidance : escapeGuidance);
export const FLAME_GUIDANCE: Guidance = {
  targetName: (input) => (isFire(input) ? 'a fire between you and the start' : skipGuidance.targetName?.(input)),
  applies: (beat) => guidanceOf(beat).applies?.(beat),
  groundClickAim: (beat) => guidanceOf(beat).groundClickAim?.(beat),
  otherAnswer: (beat) => guidanceOf(beat).otherAnswer?.(beat),
};

export const FLAME_COMPARABILITY: Comparability = meleeLapComparability((offset, world) => {
  if (FLAME_WORLDS[world].way === 'skip') return offset;
  const at = offset - WAY_BACK.cueOn;
  return at < LAP.olmAttack ? null : at;
});

/* ------------------------------------------------------------------------------------------------
 * The tips.
 * --------------------------------------------------------------------------------------------- */

export const FLAME_TIPS: readonly Tip[] = [
  {
    text: "Stand where the wall won't fit before Olm attacks.",
    checks: [FLAME_CHECKS.skip],
    decisions: [SKIP_PROMPT],
    follow: (sample) => {
      const wall = wallOf(sample);
      const swung = playerAttack(sample, 'melee') && lapAt(sample) === LAP.pinkyAttack;
      return wall !== null && swung ? [walkTo(specialTile(wall, 'noWall'))] : [];
    },
  },
  {
    text: 'Between the walls? Put out one fire, then run through the gap.',
    checks: [FLAME_CHECKS.escape],
    decisions: [DOUSE_PROMPT],
    follow: (sample) => {
      const [targetId] = between(sample) ? startFires.spawnedIn(sample) : [];
      return targetId === undefined ? [] : [{ kind: 'action', action: { type: 'npcInteraction', targetId } }];
    },
  },
];
