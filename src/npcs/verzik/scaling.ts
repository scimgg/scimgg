/**
 * What the raid scale decides in Verzik's room: her hitpoints, her adds' and the Nylocas's blast. Nothing else in
 * the fight grows with it, and counts and targets go by the players there (facts spec, Scaling).
 */

/** The largest raid the Theatre of Blood takes. */
export const VERZIK_MAX_RAID_SCALE = 5;

/** For a raid of up to three players, of four, and of five. */
type ByRaidSize<T> = readonly [T, T, T];

function forRaidScale<T>(values: ByRaidSize<T>, raidScale: number): T {
  return raidScale >= 5 ? values[2] : raidScale === 4 ? values[1] : values[0];
}

/** Hitpoints at `raidScale`, from the published ones for five players (facts spec, Scaling). */
const hitpoints =
  (fivePlayers: number) =>
  (raidScale: number): number =>
    Math.floor(fivePlayers * forRaidScale([0.75, 0.875, 1], raidScale));

export const verzikMaxHp = hitpoints(3500);
/** C:t232–272 records 146 damage followed by a 4 heal from one red, which had 150. */
export const matomenosHp = hitpoints(200);
export const athanatosHp = hitpoints(180);
export const verzikNylocasHp = hitpoints(25);
export const verzikWebHp = hitpoints(10);

/**
 * By band, from inside the footprint outward. C:t145, D:t49 and N:t55 show the first through two tiles, and S5:t330
 * and H5:t351 its 7 at three. Inside the footprint, the larger raids' are in proportion.
 */
const NYLOCAS_BLAST: ByRaidSize<readonly number[]> = [
  [56, 40, 24, 7],
  [64, 46, 27, 8],
  [76, 54, 32, 10],
];

export const verzikNylocasBlast = (raidScale: number): readonly number[] => forRaidScale(NYLOCAS_BLAST, raidScale);
