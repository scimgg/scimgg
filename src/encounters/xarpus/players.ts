import type { Coordinate } from '../../types/simulation';

/** The most simulated partners the fight holds beside the user: a full raid party. */
export const XARPUS_MAX_PARTNERS = 4;

/** The rest of the entrance, the user's default start being the middle of its front row. */
const PARTNER_STARTS: readonly Coordinate[] = [
  [33, 29],
  [35, 29],
  [33, 28],
  [35, 28],
];

/** Where the partner in `slot` stands when a run opens. */
export function xarpusPartnerStart(slot: number): Coordinate {
  return [...PARTNER_STARTS[slot - 1]];
}
