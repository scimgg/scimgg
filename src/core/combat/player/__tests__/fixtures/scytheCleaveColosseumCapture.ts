/**
 * Fortis Colosseum wave 4 gameplay capture. The player clicked a 1x1 serpent shaman
 * in both setups. Offsets are the NPCs' southwest tiles relative to the player's true tile
 * on the swing tick. The splats exclude the greater ghost's nearby projectile impacts.
 */
export const COLOSSEUM_SCYTHE_CLEAVES = [
  {
    secondary: 'manticore',
    primaryOffset: [1, 0],
    secondaryOffset: [1, 1],
    secondarySize: 3,
    swings: [
      { tick: 365, primarySplat: 32, secondarySplat: 13 },
      { tick: 370, primarySplat: 46, secondarySplat: 1 },
      { tick: 375, primarySplat: 2, secondarySplat: 4 },
    ],
  },
  {
    secondary: 'jaguar',
    primaryOffset: [0, -1],
    secondaryOffset: [-2, -2],
    secondarySize: 2,
    swings: [
      { tick: 464, primarySplat: 30, secondarySplat: 21 },
      { tick: 469, primarySplat: 4, secondarySplat: 18 },
      { tick: 474, primarySplat: 17, secondarySplat: 6 },
    ],
  },
] as const;

/**
 * A second Colosseum capture, waves 6 and 10. The flanker occupies a tile in the front row.
 * Each primary is size 3 and all three Scythe hits go to it on every swing listed.
 */
export const COLOSSEUM_SCYTHE_LARGE_PRIMARIES = [
  { matchup: 'two Javelins', primaryOffset: [-2, 1], secondaryOffset: [1, 1], swings: [364, 369, 374] },
  {
    matchup: 'Minotaur and Manticore',
    primaryOffset: [1, 0],
    secondaryOffset: [1, -3],
    swings: [1224, 1229, 1234, 1239, 1244, 1249, 1254, 1259],
  },
  {
    matchup: 'Javelin and Manticore',
    primaryOffset: [1, 0],
    secondaryOffset: [1, -3],
    swings: [1370, 1375, 1380, 1385, 1390],
  },
] as const;
