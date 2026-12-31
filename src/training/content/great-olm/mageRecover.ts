import type {
  Comparability,
  CycleContext,
  Goal,
  Guidance,
  Hazard,
  OffsetInput,
  Sample,
  Situation,
  Tip,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import { attackingNow, attackPart, OLM_ACTS_EVERY, type OlmWall, olm, olmCount, playerAttack, wallOf } from './binding';
import {
  CLAWS_RISE_ON,
  CYCLE_ID,
  type MageRoute,
  mageGuidance,
  type ReadBranch,
  routeExample,
  SECOND_CAST_ON,
  shiftedRoute,
} from './mageCycle';
import { branchAt, LAP_ROUTES, lapComparability, lapEnds } from './mageLap';
import { standardTile } from './standardTiles';
import { CLICK_ON, CLICK_PROMPT } from './turnTiming';

/**
 * Starting the 3:0 lap again after it went wrong: back to the start, and when Olm turns or attacks, that is a 4 of
 * the count he acts on (`turnTiming.ts`). The hand clicked on the next 3 is the lap's first cast (`mageLap.ts`),
 * whatever he did on the 4: he looks at the start only facing the melee hand, which is where the lap needs him.
 *
 * No recording shows this way back: it is worked out in the simulator from the documented run speed, staff
 * range and head rules. `__tests__/mageRecover.test.ts` plays the rule alone out of every tick of a lap, after
 * every kind of slip, on both walls, and says where it does not hold (`docs/encounters/great-olm-policy.md`).
 *
 * The drill has the claw specials off, so only the lap is practiced: which of them comes next, and where it
 * lands, is not the learner's to time.
 */

/** His turn back to the middle, the 4 the learner counts from: the lap started again is counted from it too. */
const TURNS_ON = SECOND_CAST_ON + OLM_ACTS_EVERY;
/**
 * The learner's first tick. They stand still on the start from the tick before it, a 1: he turns to the middle only
 * behind a learner still a step short of it, so none can stand there sooner without an attack of his on the way.
 */
export const TAKEOVER_ON = TURNS_ON + 2;
/** The lap offset the section opens on. */
const OPENS = TAKEOVER_ON - TURNS_ON;
/** The section offset of the first cast, clicked the tick before. */
export const FIRST_CAST_ON = OLM_ACTS_EVERY - OPENS;
/** Long enough to get a try wrong at its end, go back, and splash on the next (`mageRecover.test.ts`). */
export const RECOVER_WITHIN = 40;

/**
 * The first fight, searched from seed 1, in which the first cast of a restart hits on both walls, on the first count
 * and the two after it, and Olm sends no Prayer Sphere at a learner who only stands there.
 */
export const RECOVER_SEED = 2;

/**
 * A lap that has just gone wrong: the first cast hits, the second is never made, and they run back to the start. He
 * turns to the mage hand and back to the middle meanwhile, and attacks nobody.
 */
export function recoverSituation(
  wall: OlmWall,
  { seed = RECOVER_SEED, specials = false }: { readonly seed?: number; readonly specials?: boolean } = {},
): Situation {
  return olm.methodSituation({
    wall,
    style: 'mage',
    seed,
    specials,
    throughTick: TAKEOVER_ON - 1,
    prefix: [
      beforeTick(CLAWS_RISE_ON + 1, attackPart('mage')),
      beforeTick(CLAWS_RISE_ON + 2, walkTo(standardTile(wall, 'Mage Mid / Turn'))),
      beforeTick(SECOND_CAST_ON + 1, walkTo(standardTile(wall, 'Pinky'))),
    ],
  });
}

/* ------------------------------------------------------------------------------------------------
 * The route: the lap from its first cast.
 * --------------------------------------------------------------------------------------------- */

export const RECOVER_CHECKS = { first: 'cast on 4', lap: 'full cycle' } as const;

const fromFirstCast = (branch: ReadBranch): MageRoute => {
  const { steps, turns } = LAP_ROUTES[branch];
  return shiftedRoute(
    { steps: steps.slice(1), turns: turns.map((turn) => ({ ...turn, name: RECOVER_CHECKS.lap })) },
    -OPENS,
  );
};
const ROUTES: Readonly<Record<ReadBranch, MageRoute>> = {
  across: fromFirstCast('across'),
  middle: fromFirstCast('middle'),
};

export function recoverExample(wall: OlmWall): OffsetInput[] {
  const [, ...lap] = routeExample(ROUTES.across, wall);
  return [
    decision(CLICK_PROMPT.mage, beforeOffset(FIRST_CAST_ON, attackPart('mage')), 'Click on 3, then run.'),
    ...lap,
  ];
}

/* ------------------------------------------------------------------------------------------------
 * The checks: a cast with Olm's action, then a lap finished. Any way there counts.
 * --------------------------------------------------------------------------------------------- */

const castOut = (sample: Sample) => playerAttack(sample, 'mage', 'magic');
const actsNow = (sample: Sample) => olmCount(sample) === OLM_ACTS_EVERY;

/** The learner's last cast left between two of Olm's actions, and they are still attacking. */
function castingOffBeat(sample: Sample, { start }: CycleContext): boolean {
  const lastCast = sample.state.playerNextAttackTick - OLM_ACTS_EVERY;
  const count = olmCount(sample);
  if (count === null || !attackingNow(sample, 'mage') || lastCast <= start.tick || lastCast > sample.tick) return false;
  return (count - (sample.tick - lastCast)) % OLM_ACTS_EVERY !== 0;
}

const offBeat: Hazard = {
  name: 'cast off the count',
  observe: (sample, cycle) => (castingOffBeat(sample, cycle) ? 'You cast between counts of 4.' : null),
  reminder: { advice: 'You cast between counts of 4. Go back to the start and click on 3.' },
};

/**
 * Back in the lap: a cast that leaves as Olm acts, then the one that ends a lap, as he turns from the mage hand
 * back to the middle. He only looks there for a learner past the middle, and turns back only for one who left
 * his sight again, so no single lucky cast does it. A wrong try costs time and nothing else.
 */
export function recoverGoal(): Goal {
  const onBeat = new WeakSet<Sample>();
  return {
    expect: [
      {
        name: RECOVER_CHECKS.first,
        observe: (sample, { start, offset }) => {
          if (castOut(sample) && actsNow(sample)) {
            onBeat.add(start);
            return { passed: true };
          }
          return offset < RECOVER_WITHIN
            ? null
            : { passed: false, reason: "You didn't cast on 4. Click the mage hand on 3." };
        },
      },
      {
        name: RECOVER_CHECKS.lap,
        practicedIn: CYCLE_ID,
        observe: (sample, { start, offset }) => {
          if (lapEnds.matches(sample)) return { passed: true };
          if (offset < RECOVER_WITHIN) return null;
          // With no cast in time there was no lap to finish: only that is missed.
          return onBeat.has(start)
            ? { passed: false, reason: "You cast on 4, but you didn't finish the cycle." }
            : { passed: true };
        },
      },
    ],
    avoid: [offBeat],
    checkpoints: [],
    within: RECOVER_WITHIN,
    timeout: "You didn't get back into the cycle.",
  };
}

/** The lap's last cast ends the lesson. */
export const recoverUntil = {
  signal: lapEnds,
  // The section waits one tick for its start.
  within: RECOVER_WITHIN + 1,
  onTimeout: { passed: true },
  ending: "You're back in the cycle.",
} as const;

/* ------------------------------------------------------------------------------------------------
 * The rule as a tip, and Guided.
 * --------------------------------------------------------------------------------------------- */

export const RESTART_TIP: Tip = {
  text: 'When Olm turns or attacks, count 1, 2, 3 and click on 3.',
  checks: [RECOVER_CHECKS.first],
  decisions: [CLICK_PROMPT.mage],
  follow: (sample) => {
    const wall = wallOf(sample);
    const waits = wall !== null && `${sample.state.playerPosition}` === `${standardTile(wall, 'Pinky')}`;
    return waits && !attackingNow(sample, 'mage') && olmCount(sample) === CLICK_ON ? [attackPart('mage')] : [];
  },
};

export const RECOVER_GUIDANCE: Guidance = mageGuidance(
  (_section, { sample, offset }) => ROUTES[branchAt(sample, offset + OPENS)],
);

export const RECOVER_COMPARABILITY: Comparability = lapComparability(({ offset }) => ({
  branch: 'across',
  at: offset + OPENS,
}));
