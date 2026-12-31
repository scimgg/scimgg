import type { Goal, Guidance, OffsetInput, Situation, Tile, WorldContext } from '../../model';
import { beforeOffset, decision, walkTo } from '../../tech';
import { type OlmWall, olm } from './binding';
import { PORTAL_PROMPT, PORTAL_SHOWN_FOR, portalGuidance, portalReached } from './drills';
import { FIRST_LAP_TICK, LAP_TICKS, quietUntil, RECOVER_ID, WALL_NAMES } from './meleeCycle';
import {
  backInLap,
  untilBack,
  type WayBack,
  wayBackComparability,
  wayBackExample,
  wayBackGuidance,
  wayBackReminders,
} from './meleeRecover';

/**
 * Olm's Teleport Portal while the melee hand is up: stand on it until it goes off, then the way back into the
 * lap that `meleeRecover.ts` has. It is a natural cast, his third claw special, at a learner waiting at the
 * start: the hand is left alone until then (`quietUntil`). It shows two ticks after the cast and goes off six
 * later. Coming back from far enough off, they reach the start after his last attack before the next special: he
 * turns to them there instead of casting it, and the wait is a whole cycle longer (`__tests__/teleportPortal.test.ts`).
 */

export const PORTAL_CAST_ON = FIRST_LAP_TICK + 2 * LAP_TICKS;
/** The tick it shows, the lesson's first. */
export const PORTAL_SHOWS_ON = PORTAL_CAST_ON + 2;

export interface PortalWorld {
  readonly name: string;
  readonly wall: OlmWall;
  readonly seed: number;
  /** Where that seed opens it. */
  readonly portal: Tile;
  readonly cueOn: number;
}
const NEXT = PORTAL_CAST_ON + LAP_TICKS - PORTAL_SHOWS_ON;
const ONE_LATER = NEXT + LAP_TICKS;

const world = (wall: OlmWall, name: string, rest: Omit<PortalWorld, 'name' | 'wall'>): PortalWorld => ({
  name: `${WALL_NAMES[wall]}, ${name}`,
  wall,
  ...rest,
});
/**
 * Three portals on each wall: five tiles from the start; as far from it as the room is wide, and still back in
 * time for his next special; and on the other side of the middle. Each fight is pinned for its portal's tile, with
 * the lightning of the special after it leaving the way in free.
 */
export const PORTAL_WORLDS: readonly PortalWorld[] = [
  world('east', 'near portal', { seed: 142, portal: [32, 37], cueOn: NEXT }),
  world('east', 'portal across the room', { seed: 24, portal: [28, 35], cueOn: NEXT }),
  world('east', 'portal past the middle', { seed: 34, portal: [37, 46], cueOn: ONE_LATER }),
  world('west', 'near portal', { seed: 5, portal: [33, 50], cueOn: NEXT }),
  world('west', 'portal across the room', { seed: 81, portal: [37, 50], cueOn: NEXT }),
  world('west', 'portal past the middle', { seed: 151, portal: [36, 42], cueOn: ONE_LATER }),
];

/** The player's rolls: the first swings back in damage the hand. */
const COMBAT_SEED = 1;
export const portalFight = ({ wall, seed }: Pick<PortalWorld, 'wall' | 'seed'>): Situation =>
  olm.methodSituation({
    wall,
    style: 'melee',
    seed,
    combatSeed: COMBAT_SEED,
    prefix: quietUntil(wall, PORTAL_CAST_ON - LAP_TICKS),
    throughTick: PORTAL_SHOWS_ON - 1,
  });

/** Back to the start once the portal has gone. */
const wayBackOf = ({ cueOn }: PortalWorld): WayBack => ({ backOn: PORTAL_SHOWN_FOR + 1, cueOn });
const worldOf = ({ variation }: WorldContext) => PORTAL_WORLDS[variation?.index ?? 0];

export const portalExample = (each: PortalWorld): OffsetInput[] => [
  decision(PORTAL_PROMPT, beforeOffset(1, walkTo(each.portal)), 'Stand on the portal.'),
  ...wayBackExample(each.wall, wayBackOf(each)),
];

/** Long enough to miss the first special after a portal on the hand's side, and finish a lap from the next. */
export const RETURN_WITHIN = 48;

/** The portal first: one missed ends the try. A lap not started or finished offers the way back alone. */
export function portalGoal(): Goal {
  return {
    expect: [portalReached, ...backInLap(RETURN_WITHIN).map((outcome) => ({ ...outcome, practicedIn: RECOVER_ID }))],
    avoid: wayBackReminders,
    checkpoints: [],
    within: RETURN_WITHIN,
    timeout: "You didn't get back into the cycle.",
  };
}
export const untilReturned = untilBack(RETURN_WITHIN);

const back = wayBackGuidance((context) => wayBackOf(worldOf(context)));
export const RETURN_GUIDANCE: Guidance = {
  ...back,
  groundClickAim: (beat) => (beat.offset === 1 ? portalGuidance.groundClickAim?.(beat) : back.groundClickAim?.(beat)),
  unmarkedGroundClick: (tell) => portalGuidance.unmarkedGroundClick?.(tell),
};
export const RETURN_COMPARABILITY = wayBackComparability((index) => PORTAL_WORLDS[index].cueOn);
