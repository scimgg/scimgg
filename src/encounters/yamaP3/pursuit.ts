import { isWalkableTile } from '../../core/constants';
import { isPlayerUnderFootprint, type NpcPursuitProfile, npcPursuitPath } from '../../core/npcPursuit';
import type { Coordinate } from '../../types/simulation';
import { YAMA_SIZE } from './constants';

/**
 * Yama WALKS under Contract of sensory clouding, confirmed by
 * capture `yama-contract-of-sensory-clouding-packet-data-1(incomplete).txt`.
 */
const YAMA_PURSUIT_SPEED = 1;

export const YAMA_PURSUIT: NpcPursuitProfile = {
  size: YAMA_SIZE,
  maxSpeed: YAMA_PURSUIT_SPEED,
  underFootprint: 'random-cardinal',
  unreachable: 'nearest-reachable',
  canOccupy: (sw, size) => {
    for (let dx = 0; dx < size; dx++) {
      for (let dy = 0; dy < size; dy++) {
        if (!isWalkableTile(sw[0] + dx, sw[1] + dy)) return false;
      }
    }
    return true;
  },
};

/** The two coin flips that pick his step off a player he stands on, each way they can fall. */
const FLIPS = [
  [0, 0],
  [0, 0.5],
  [0.5, 0],
  [0.5, 0.5],
] as const;

/** Where one step after a player on `pursued` can leave him. More than one tile only when a roll decides it. */
export function yamaStepsFrom(from: Coordinate, pursued: Coordinate): Coordinate[] {
  const rolled = isPlayerUnderFootprint(from, YAMA_SIZE, pursued);
  return (rolled ? FLIPS : FLIPS.slice(0, 1)).map((flips) => {
    let next = 0;
    const path = npcPursuitPath({ ...YAMA_PURSUIT, bossSW: from, player: pursued, rng: () => flips[next++] });
    return path.at(-1) ?? from;
  });
}
