import {
  isInOlmFov,
  lateralOffset,
  OLM_CLAW_SPECIAL,
  type OlmHeadDirection,
} from '../../../encounters/greatOlm/constants';
import type { LapCheck, LapReading, Sample } from '../../model';
import { clawSpecial, headAttacked, headFacing, headTurned, OLM_ACTS_EVERY, olmCount, wallOf } from './binding';

/**
 * Whether a 4:1 lap is in step with Olm, by what he does while the learner is at the melee hand: he attacks once and
 * then rests in a lap in step with his four actions, attacks twice in one that is an action late, and gets his claw
 * special off in one that is later still (`__tests__/lapCheck.test.ts`, policy doc).
 */

const HIT_ONCE = 'Olm hit you once';
const special = (answer: string): LapCheck => ({ state: 'fix', happened: 'Olm used his special', answer });
export const LAP_CHECKS = {
  before: { state: 'open', happened: 'No hit yet', answer: null },
  once: { state: 'open', happened: HIT_ONCE, answer: null },
  good: { state: 'good', happened: HIT_ONCE, answer: "You're in the cycle. Keep going." },
  twice: { state: 'fix', happened: 'Olm hit you twice', answer: 'Skip a hit next cycle.' },
  special: special('His next attack starts a new cycle.'),
  // It has to be stood on first.
  portal: special('Stand on the portal.'),
} as const satisfies Readonly<Record<string, LapCheck>>;

/** Rows of the center line that are at the hand: short of the start, and not yet past the middle. */
const AT_HAND_ROWS = 5;

/**
 * Whether he acted on a learner at the hand, on the tile he read them on. Not one past the middle: where both
 * swings do nothing, he attacks them on the Turn Olm tile too, and that lap is still in step.
 */
function actedAtHand(sample: Sample): boolean {
  const wall = wallOf(sample);
  const facing = headFacing(sample);
  if (wall === null || facing === null) return false;
  const [x, y] = sample.state.playerPreviousPosition;
  const row = lateralOffset(wall, y);
  // One he could not see he only turned to.
  const faced: OlmHeadDirection = headTurned(sample)?.from ?? facing;
  return row >= 0 && row <= AT_HAND_ROWS && isInOlmFov(faced, wall, [x, y]);
}

export const OLM_LAP_CHECK: LapReading = {
  before: LAP_CHECKS.before,
  follow: () => {
    let check: LapCheck = LAP_CHECKS.before;
    /** His attacks in this lap; the last lap's check stays until the first. */
    let hits = 0;
    return (sample) => {
      if (olmCount(sample) !== OLM_ACTS_EVERY) return check;
      if (!actedAtHand(sample)) {
        hits = 0;
        return check;
      }
      const cast = clawSpecial(sample);
      if (cast !== null) {
        // It decides, also with an attack on the same tick, and his next attack is a new lap's.
        hits = 0;
        check = cast === OLM_CLAW_SPECIAL.TELEPORT_PORTALS ? LAP_CHECKS.portal : LAP_CHECKS.special;
      } else if (headAttacked(sample)) {
        hits += 1;
        check = hits === 1 ? LAP_CHECKS.once : LAP_CHECKS.twice;
      } else if (hits === 1) check = LAP_CHECKS.good;
      return check;
    };
  },
};
