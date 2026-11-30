import type { PlayerActor } from '../actors/PlayerActor';

/**
 * Rings that reflect part of every damaging hit back at its attacker: the Ring of recoil and the
 * recoil-charged Rings of suffering, (r) and (ri) (/w/Ring_of_recoil, /w/Ring_of_suffering).
 * An uncharged Ring of suffering does not recoil.
 */
const RECOIL_RING_IDS: ReadonlySet<number> = new Set([
  2550, // Ring of recoil
  20655, // Ring of suffering (r)
  20657, // Ring of suffering (ri)
  25248, // Ring of suffering (ri)
  26762, // Ring of suffering (ri)
]);

/**
 * Ticks from a hit to its recoil, ordinarily: the next tick (private gameplay captures
 * zulrah-packet-data-1.txt and zulrah-packet-data-2.txt, e.g. a hit of 24 on t242 and its 3 on t243). An
 * encounter may hold a queued recoil later: Zulrah's dive holds one due from its sink to the next form's
 * first turn, the captures' only exceptions (t273 to t279, t3036 to t3042; `ZulrahEncounter`).
 */
export const RECOIL_DELAY_TICKS = 1;

export function wearsRecoilRing(player: PlayerActor): boolean {
  const ring = player.equipment.ring;
  return ring !== undefined && RECOIL_RING_IDS.has(ring);
}

/**
 * Damage reflected by a hit of `damage`: "10% of the damage taken, rounded down, plus 1"
 * (/w/Ring_of_recoil). A 0 hit reflects nothing.
 *
 * Simulator policy: charges are not tracked, so a Ring of recoil never breaks.
 */
export function recoilDamage(damage: number): number {
  return damage > 0 ? Math.floor(damage / 10) + 1 : 0;
}
