import { moveFactsOf } from '../../groundClick';
import type {
  BeatApplicability,
  Goal,
  GroundClickAim,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Situation,
  Tile,
  Tip,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import { actHead, attackReach, type OlmWall, olm, olmState, playerAttack, wallOf } from './binding';
import {
  ATTACK,
  CHECKS,
  canTurnFrom,
  FIRST_LAP_TICK,
  goalOf,
  LAP,
  LAP_CHECKS,
  LAP_LOST,
  LAP_TICKS,
  lapAt,
  type MeleePlan,
  olmAttacks,
  planGuidance,
  quietUntil,
  RUN_PROMPT,
  shifted,
  TO_TURN,
  TOO_FAR_TO_SWING,
  TOO_FAR_TO_TURN,
  TURN_SPAN,
} from './meleeCycle';
import { specialTile, standardTile } from './standardTiles';

/**
 * Acid Drip in the first half of the 4:1 lap. It pools the tile the learner stands on, and every tile they step
 * over, on each tick; a pool hurts whoever starts a tick on it once it has been there one (facts spec, Acid Drip and
 * Pools). So standing at Thumb between the two swings is hurt on every tick, and a run two ticks out and two back,
 * ending on no tile twice, on none of them. The tick after each swing is hurt whatever is done: both swings and the
 * turn after them are only made from Thumb.
 *
 * It is Olm's own cast, on the lap's one attack. The next lap's tiles are dry again by the time they are used, so
 * the same steps work there. `__tests__/acid.test.ts` plays it, on both walls.
 */

/** The first lap whose attack can be an elemental one: his fourth of the phase. */
export const SPECIAL_LAP = FIRST_LAP_TICK + 2 * LAP_TICKS;
/** A fight in which he casts it then, on both walls. */
const ACID_SEED = 1;
/** The player's rolls: the swings hold his head on the hand. */
const COMBAT_SEED = 1;

/** The lap up to his attack, the hand left alone before it. */
export const acidSituation = (wall: OlmWall, seed = ACID_SEED): Situation =>
  olm.methodSituation({
    wall,
    style: 'melee',
    seed,
    combatSeed: COMBAT_SEED,
    prefix: [
      ...quietUntil(wall, SPECIAL_LAP),
      beforeTick(SPECIAL_LAP + LAP.pinkyAttack, ATTACK),
      beforeTick(SPECIAL_LAP + LAP.toThumb, walkTo(standardTile(wall, 'Thumb'))),
    ],
    throughTick: SPECIAL_LAP + LAP.olmAttack - 1,
  });

export const dripsAcid = (sample: Sample) => (olmState(sample)?.acidDripTicks ?? 0) > 0;
const cast = olmAttacks(1);
export const acidLands: Opportunity = {
  ...cast,
  name: 'the acid',
  matches: (sample) => cast.matches(sample) && dripsAcid(sample),
};

/** The run out, and the click that brings the learner back for the second swing, by the lap's offsets. */
export const STEP_OUT = LAP.thumbAttack + 1;
export const STEP_BACK = LAP.secondThumbAttack - 1;
const at = (lap: number) => lap - TURN_SPAN.from;

const SWING_PROMPT = 'Click the melee hand once.';
const OUT_PROMPT = 'Run to the Step out tile.';
const BACK_PROMPT = 'Click the melee hand to run straight back.';

export function acidExample(wall: OlmWall): OffsetInput[] {
  return [
    decision(SWING_PROMPT, beforeOffset(at(LAP.thumbAttack), ATTACK), 'Swing once, then run out.'),
    decision(OUT_PROMPT, beforeOffset(at(STEP_OUT), walkTo(specialTile(wall, 'stepOut'))), null),
    decision(BACK_PROMPT, beforeOffset(at(STEP_BACK), ATTACK), 'Straight back.'),
    decision(
      RUN_PROMPT('Mage Mid / Turn'),
      beforeOffset(at(LAP.toTurn), walkTo(standardTile(wall, 'Mage Mid / Turn'))),
      'Second swing. Run now.',
    ),
    decision('Click the melee hand.', beforeOffset(at(LAP.turnAttack), ATTACK), 'Click the hand to return.'),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * The checks.
 * --------------------------------------------------------------------------------------------- */

export const ACID_CHECK = 'moving off the acid';

export const acidHit = (sample: Sample) =>
  sample.state.damageHistory.some((hit) => hit.source === 'OlmAcidPool' && hit.tick === sample.tick);

/** No acid between the two swings, whichever way they kept off it. The tick after a swing is not theirs to help. */
const keptMoving: Outcome = {
  name: ACID_CHECK,
  observe: (sample, { offset }) => {
    if (offset > at(STEP_OUT) && acidHit(sample)) {
      return { passed: false, reason: 'You were on your own acid between your two swings.' };
    }
    return offset < at(LAP.secondThumbAttack) ? null : { passed: true };
  },
};

/**
 * The lap's own checks from his attack to the turn, and the acid's. The learner is there as it opens, but not on the
 * way back, so where the second swing leaves from counts too. A miss of the lap offers the way back into it.
 */
export function acidGoal(): Goal {
  const { from, through } = TURN_SPAN;
  const checks = LAP_CHECKS.filter(({ kind, offset }) => offset > from && offset <= through && kind !== 'at-hand');
  const goal = goalOf(
    checks.map((check) => shifted(check, from)),
    { within: through - from, timeout: 'The turn did not finish.', practice: LAP_LOST },
  );
  return { ...goal, expect: [...goal.expect, keptMoving] };
}

/* ------------------------------------------------------------------------------------------------
 * Guided and the tip.
 * --------------------------------------------------------------------------------------------- */

const OUT_INSTRUCTION = "You're standing in acid. Run out.";
const ON_ACID = "You'd still be on your own acid.";
const BACK_ON_ACID = "You'd come back over your own acid.";
const OUT_OF_SIGHT = 'Olm would lose sight of you there and turn early.';

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

const key = ([x, y]: readonly number[]) => `${x},${y}`;

/**
 * The run out: on a fresh tile as each tick begins until the hand is clicked, and as the way back from there goes,
 * in time for the swing.
 */
function outAim(sample: Sample, wall: OlmWall, tickOf: (offset: number) => number): GroundClickAim | NotApplicable {
  const state = olmState(sample);
  const reach = attackReach(sample, 'melee');
  if (state === null || reach === null || !dripsAcid(sample)) {
    return { kind: 'not-applicable', reason: 'No acid is dripping off you.' };
  }
  const { headDirection: direction, cycleStep: step, shiftedAuto } = state;
  const facts = moveFactsOf(sample);
  const back = tickOf(STEP_BACK);
  /** What has acid on it by the time the tile they are on after the next tick can hurt. */
  const pooled = [
    ...(state.acidPools ?? []).map(({ x, y }) => `${x},${y}`),
    ...sample.state.playerMovementPath.map(key),
    key(sample.state.playerPosition),
  ];
  const turnable = new Map<string, boolean>();
  return {
    instruction: OUT_INSTRUCTION,
    readsThrough: back - 1,
    checks: [ACID_CHECK, CHECKS.secondThumbAttack, CHECKS.inPlace],
    marks: [specialTile(wall, 'stepOut')],
    answeredBy: (move) => {
      const wet = new Set(pooled);
      for (let tick = sample.tick + 1; tick < back; tick++) {
        if (wet.has(key(move.at(tick)))) return { accepted: false, reason: ON_ACID };
        for (const each of move.ticks.find((moved) => moved.tick === tick)?.steps ?? []) wet.add(key(each));
      }
      const from = move.at(back - 1);
      if (!reach.leavesFrom(from, 2)) return { accepted: false, reason: TOO_FAR_TO_SWING };
      // His quiet step comes as they are out there: seen, he goes on facing the hand they hit.
      if (actHead(wall, 'melee', { direction, step, shiftedAuto, hit: true }, from).head.direction !== direction) {
        return { accepted: false, reason: OUT_OF_SIGHT };
      }
      if (wet.has(key(reach.after(from, 1)))) return { accepted: false, reason: BACK_ON_ACID };
      const stand: Tile = reach.after(from, 2);
      const turns =
        turnable.get(key(stand)) ?? canTurnFrom(facts, wall, stand, tickOf(LAP.toTurn), tickOf(LAP.turnAttack));
      turnable.set(key(stand), turns);
      return turns ? { accepted: true } : { accepted: true, costs: TOO_FAR_TO_TURN };
    },
  };
}

const PLAN: MeleePlan = {
  runs: [{ kind: 'aimed', offset: STEP_OUT, aim: outAim }, TO_TURN],
  shift: TURN_SPAN.from,
  walksBack: [STEP_BACK, LAP.turnAttack],
};
export const ACID_GUIDANCE = planGuidance(() => PLAN);

/** Out after the first swing, and back as soon as they are out. */
export const ACID_TIP: Tip = {
  text: 'Run out after your first swing, then straight back for the second.',
  checks: [ACID_CHECK],
  decisions: [OUT_PROMPT, BACK_PROMPT],
  follow: (sample) => {
    const wall = wallOf(sample);
    if (wall === null || !dripsAcid(sample)) return [];
    const out = specialTile(wall, 'stepOut');
    if (key(sample.state.playerPosition) === key(out)) return [ATTACK];
    return playerAttack(sample, 'melee') && lapAt(sample) === LAP.thumbAttack ? [walkTo(out)] : [];
  },
};
