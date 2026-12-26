import type { Tile } from '../../../core/partners/view';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { OLM_ACTION_INTERVAL_TICKS, OLM_ARENA_RECT } from '../constants';
import type { OlmGroundPlan } from './ground';
import { type HeadPlan, type OlmRow, olmRowOf, planHead, ROW_OFFSET } from './headPlan';
import { type OlmPart, olmTile, placeOf } from './tactics';
import type { OlmPartnerView } from './view';

/** The Melee Hand would cast on a SPECIAL that finds someone. */
export const castsSpecials = ({ specials, phase, head, clenched, npcs }: OlmPartnerView): boolean =>
  specials && head !== null && phase !== 'head' && !clenched && npcs.some(({ id }) => id === OLM_LEFT_CLAW_ACTOR_ID);

/**
 * Crossing the room as he turns, to be where he does not look on his next two actions. `mustBeIn` holds the player on
 * those rows for the next one.
 */
export function crossing(view: OlmPartnerView, goal: OlmPart, mustBeIn?: readonly OlmRow[]): OlmGroundPlan {
  return runOf(view, goal, headPlanFor(view, goal, mustBeIn));
}

function headPlanFor(view: OlmPartnerView, goal: OlmPart, mustBeIn?: readonly OlmRow[]): HeadPlan | null {
  const { head, self } = view;
  if (head === null) return null;
  const { side, direction, step, attackMissed } = head;
  return planHead({
    ...{ side, direction, step, attackMissed, self: self.tile, others: view.counted },
    hit: {
      left: goal === OLM_RIGHT_CLAW_ACTOR_ID || view.othersOn.includes('mage'),
      right: view.hurtsFrom === null && (goal === OLM_LEFT_CLAW_ACTOR_ID || view.othersOn.includes('melee')),
    },
    castsSpecials: castsSpecials(view),
    alone: view.party.length === 0,
    stepsLeft: head.actsOn - view.tick - 1,
    ...(mustBeIn === undefined ? {} : { mustBeIn }),
  });
}

/** Columns from Olm's wall, one to each partner, so that what is aimed at one is not at the feet of the next. */
const LANE_WIDTH = 2;
/** Where a runner on the Melee Hand stands beside it, by lane. */
const MELEE_ROWS = [3, 5, 4] as const;

/**
 * How the plan bears on where to go. On the Mage Hand, which its staff reaches from both sides, being where the head
 * does not look is the job itself. Beside the Melee Hand it would cost swings, so there it only fills the time between
 * them, as for recorded runners.
 */
function runOf(view: OlmPartnerView, goal: OlmPart, plan: HeadPlan | null): OlmGroundPlan {
  const { head } = view;
  const [homeX, homeY] = homeOf(view, goal, plan);
  const seen = (tick: number, held: Tile): number => {
    if (plan === null || head === null) return 0;
    if (tick === head.actsOn) return plan.next[olmRowOf(head.side, held)];
    return tick === head.actsOn + OLM_ACTION_INTERVAL_TICKS ? plan.after[olmRowOf(head.side, held)] : 0;
  };
  const fromHome = ([x, y]: Tile): number => Math.max(Math.abs(x - homeX), Math.abs(y - homeY));
  return goal === OLM_LEFT_CLAW_ACTOR_ID
    ? { missed: () => 0, distaste: (tile, tick) => fromHome(tile) + SEEN_DISTASTE * seen(tick + 1, tile) }
    : { missed: seen, distaste: fromHome };
}
/** Worth running out from beside the Melee Hand and back for. */
const SEEN_DISTASTE = 40;

/** Where to stand when nothing else decides: in this partner's lane, on the row its plan is for, or beside the Melee Hand. */
function homeOf(view: OlmPartnerView, goal: OlmPart, plan: HeadPlan | null): Tile {
  const lane = placeOf(view);
  if (view.side === null) return [32 + lane, OLM_ARENA_RECT.centerY];
  return goal === OLM_LEFT_CLAW_ACTOR_ID
    ? olmTile(view.side, 0, MELEE_ROWS[lane % MELEE_ROWS.length])
    : olmTile(view.side, LANE_WIDTH * lane, ROW_OFFSET[plan?.rows[0] ?? 'mageSide']);
}
