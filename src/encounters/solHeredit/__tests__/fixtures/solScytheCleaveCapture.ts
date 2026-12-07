import type { Coordinate } from '../../../../types/simulation';

/**
 * Reinforcements kill, https://youtu.be/wEYRyxlXLWY?t=31. Rotate the marked footprints so
 * the swing faces east and translate Sol's 5x5 footprint to [0, 0]. The 2x2 swarm positions are
 * read from the frames immediately before the hitsplats appear at 31.67s and 34.67s.
 */
export const SOL_SCYTHE_PLAYER_OFFSET: Readonly<Coordinate> = [-1, 0];

export const SOL_SCYTHE_CLEAVE = [
  { seconds: 31.67, swarmOffset: [2, 0], solSplats: [6, 2, 0], swarmSplats: [] },
  { seconds: 34.67, swarmOffset: [1, 1], solSplats: [4], swarmSplats: [1, 0] },
] as const;
