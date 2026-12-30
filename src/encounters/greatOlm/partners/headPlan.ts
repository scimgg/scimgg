import type { Tile } from '../../../core/partners/view';
import type { Coordinate } from '../../../types/simulation';
import {
  isInOlmFov,
  lateralOffset,
  OLM_ARENA_RECT,
  OLM_CYCLE_STEP,
  type OlmCycleStep,
  type OlmHeadDirection,
  type OlmSide,
} from '../constants';
import { decideOlmHead } from '../headTurning';
import { isOlmAutoStep } from './view';

/**
 * Where to be as the head acts, so that it sees nobody or as few as can be: its own turning rule
 * ({@link decideOlmHead}) played a few actions ahead, with everyone else taken to stay where they are.
 *
 * Only the row matters to him, and only through which of his three views it is in, so there are five places to be.
 */
export const OLM_ROWS = ['mageFar', 'mageSide', 'centre', 'meleeSide', 'meleeFar'] as const;
export type OlmRow = (typeof OLM_ROWS)[number];

/** The row of each place nearest the centre: what a runner has to reach. */
export const ROW_OFFSET: Readonly<Record<OlmRow, number>> = {
  mageFar: -6,
  mageSide: -1,
  centre: 0,
  meleeSide: 1,
  meleeFar: 6,
};

export function olmRowOf(side: OlmSide, [, y]: Tile): OlmRow {
  const s = lateralOffset(side, y);
  if (s === 0) return 'centre';
  if (s < 0) return s <= ROW_OFFSET.mageFar ? 'mageFar' : 'mageSide';
  return s >= ROW_OFFSET.meleeFar ? 'meleeFar' : 'meleeSide';
}

/** A cost for each place, 0 for the best. */
export type RowCosts = Readonly<Record<OlmRow, number>>;

/** What it costs to be where he can act, in hits taken by the runner. */
const COST = {
  attackOnSelf: 1,
  /** Still on the side he has turned to, on a step he only looks around on: a runner leaves it at once, not when it must. */
  lookedAt: 0.3,
  /** What reaches others is only a reason to choose between equals, over every action looked at together. */
  attackOnOther: 0.02,
  special: 0.04,
  /** A row run: too little to change where to be, enough to not run for nothing. */
  row: 0.001,
} as const;

/** Six actions: a whole loop of four, from wherever this one stands. */
const ACTIONS_AHEAD = 6;
/** After seeing what he did there are three steps, of two tiles, before he acts again. */
const ROWS_PER_ACTION = 6;

export interface HeadSituation {
  readonly side: OlmSide;
  readonly direction: OlmHeadDirection;
  /** The step of the next action. */
  readonly step: OlmCycleStep;
  /** A turn put an attack off: it comes with the next action, whatever its step. */
  readonly attackMissed: boolean;
  readonly self: Tile;
  readonly others: readonly Tile[];
  /** The hands that are being hit: Olm's left is the Mage Hand. */
  readonly hit: { readonly left: boolean; readonly right: boolean };
  /** The Melee Hand can cast on a SPECIAL. */
  readonly castsSpecials: boolean;
  /** Nobody else is in the fight ({@link decideOlmHead}). */
  readonly alone: boolean;
  /** Steps left before the next action. */
  readonly stepsLeft: number;
  /** Places the next action is to find the runner in, whatever it costs; absent, it is free to choose. */
  readonly mustBeIn?: readonly OlmRow[];
}

export interface HeadPlan {
  /** For the next action and the one after. */
  readonly next: RowCosts;
  readonly after: RowCosts;
  /** Where it means to be as he acts next, then after that. */
  readonly rows: readonly [OlmRow, OlmRow];
}

interface Turned {
  readonly direction: OlmHeadDirection;
  readonly attackMissed: boolean;
  readonly chance: number;
}

const costsOver = (cost: (row: OlmRow) => number): Record<OlmRow, number> =>
  Object.fromEntries(OLM_ROWS.map((row) => [row, cost(row)])) as Record<OlmRow, number>;
const cheapest = (costs: RowCosts): OlmRow => OLM_ROWS.reduce((best, row) => (costs[row] < costs[best] ? row : best));
const rowsBetween = (from: number, to: OlmRow): number => Math.abs(from - ROW_OFFSET[to]);

export function planHead(now: HeadSituation): HeadPlan {
  const { side, others, alone } = now;
  const tileIn = (row: OlmRow): Coordinate => {
    const { centerY, minX } = OLM_ARENA_RECT;
    return [minX, side === 'east' ? centerY - ROW_OFFSET[row] : centerY + ROW_OFFSET[row]];
  };
  const known = new Map<string, { readonly cost: number; readonly turns: readonly Turned[] }>();

  /** One action with the runner in `row`: what it costs, and every way he may look after it. */
  const act = (direction: OlmHeadDirection, step: OlmCycleStep, attackMissed: boolean, row: OlmRow) => {
    const key = `${direction},${step},${attackMissed},${row}`;
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    const autoStep = isOlmAutoStep(step);
    const attackDue = autoStep || attackMissed;
    const self = tileIn(row);
    const players: Coordinate[] = [self, ...others.map(([x, y]): Coordinate => [x, y])];
    // How hard each hand was hit is not known before the hits land, so with both hit either may win, and so may
    // either side of a tie he tosses for.
    const amounts = now.hit.left && now.hit.right ? [1, 2] : [1];
    const answers = amounts.flatMap((right) =>
      [0, 0.75].map((toss) =>
        decideOlmHead(
          {
            ...{ side, direction, players, attackDue, solo: alone },
            handDamage: { left: now.hit.left ? 1.5 : 0, right: now.hit.right ? right : 0 },
          },
          () => toss,
        ),
      ),
    );
    const inView = players.filter((tile) => isInOlmFov(direction, side, tile)).length;
    const selfSeen = isInOlmFov(direction, side, self);
    const missesNow = inView === 0 && autoStep;
    let cost = 0;
    if (answers[0].kind === 'attack') {
      cost += selfSeen ? COST.attackOnSelf : 0;
      cost += COST.attackOnOther * (inView - (selfSeen ? 1 : 0));
    } else if (selfSeen && direction !== 'MIDDLE') {
      cost += COST.lookedAt;
    }
    if (step === OLM_CYCLE_STEP.SPECIAL && now.castsSpecials && inView > 0) cost += COST.special;
    const turns = answers.map((answer) => ({
      direction: answer.kind === 'turn' ? answer.to : direction,
      attackMissed: missesNow,
      chance: 1 / answers.length,
    }));
    const result = { cost, turns };
    known.set(key, result);
    return result;
  };

  /** The least the actions from `ahead` on can still cost, the runner having just stood in `row`. */
  const best = new Map<string, number>();
  const costFrom = (ahead: number, from: OlmRow, { direction, attackMissed }: Omit<Turned, 'chance'>): number => {
    if (ahead === ACTIONS_AHEAD) return 0;
    const key = `${ahead},${from},${direction},${attackMissed}`;
    const seen = best.get(key);
    if (seen !== undefined) return seen;
    const cost = Math.min(
      ...OLM_ROWS.filter((row) => rowsBetween(ROW_OFFSET[from], row) <= ROWS_PER_ACTION).map((row) =>
        costIn(ahead, row, direction, attackMissed, ROW_OFFSET[from]),
      ),
    );
    best.set(key, cost);
    return cost;
  };
  const costIn = (ahead: number, row: OlmRow, direction: OlmHeadDirection, missed: boolean, from: number): number => {
    const step = ((now.step + ahead) % 4) as OlmCycleStep;
    const { cost, turns } = act(direction, step, missed, row);
    return (
      cost +
      COST.row * rowsBetween(from, row) +
      turns.reduce((sum, turned) => sum + turned.chance * costFrom(ahead + 1, row, turned), 0)
    );
  };

  const standsOn = lateralOffset(side, now.self[1]);
  const here = olmRowOf(side, now.self);
  const reach = 2 * now.stepsLeft;
  const next = costsOver((row) => costIn(0, row, now.direction, now.attackMissed, standsOn));
  if (now.mustBeIn !== undefined) {
    for (const row of OLM_ROWS) next[row] += now.mustBeIn.includes(row) ? 0 : COST.attackOnSelf * ACTIONS_AHEAD;
  }
  const reachable = OLM_ROWS.filter((row) => row === here || rowsBetween(standsOn, row) <= reach);
  const first = reachable.reduce((least, row) => (next[row] < next[least] ? row : least));
  const { turns } = act(now.direction, now.step, now.attackMissed, first);
  const after = costsOver((row) =>
    rowsBetween(ROW_OFFSET[first], row) > ROWS_PER_ACTION
      ? COST.attackOnSelf
      : turns.reduce(
          (sum, { direction, attackMissed, chance }) =>
            sum + chance * costIn(1, row, direction, attackMissed, ROW_OFFSET[first]),
          0,
        ),
  );
  const second = cheapest(after);
  return {
    next: costsOver((row) => overBest(next[row], next[first])),
    after: costsOver((row) => overBest(after[row], after[second])),
    rows: [first, second],
  };
}

/** Rounded so that running a few rows is never held against a place. */
function overBest(cost: number, least: number): number {
  const over = cost - least;
  return over < COST.attackOnOther / 2 ? 0 : over;
}
