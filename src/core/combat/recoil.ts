import type { NpcActor } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import { chebyshevDistanceToRect } from './chebyshevDistance';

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

/** Echo boots (/w/Echo_boots). */
const ECHO_BOOTS_ID = 28945;

/** "limited to a 3x3 square centred on the player" (/w/Echo_boots): one tile, diagonals included. */
const ECHO_BOOTS_RANGE = 1;

/** "the boots deal 1 recoil damage to any target that damages the player" (/w/Echo_boots). */
const ECHO_BOOTS_DAMAGE = 1;

/**
 * Ticks from a hit to its recoil, ordinarily: the next tick (private gameplay captures
 * zulrah-packet-data-1.txt and zulrah-packet-data-2.txt, e.g. a hit of 24 on t242 and its 3 on t243). An
 * encounter may hold a queued recoil later: Zulrah's dive holds one due from its sink to the next form's
 * first turn, the captures' only exceptions (t273 to t279, t3036 to t3042; `ZulrahEncounter`).
 *
 * Simulator policy: Echo boots recoil on the same tick as a ring. No source gives their timing.
 */
export const RECOIL_DELAY_TICKS = 1;

function wearsRecoilRing(player: PlayerActor): boolean {
  const ring = player.equipment.ring;
  return ring !== undefined && RECOIL_RING_IDS.has(ring);
}

/**
 * Damage a recoil ring reflects from a hit of `damage`: "10% of the damage taken, rounded down, plus 1"
 * (/w/Ring_of_recoil). A 0 hit reflects nothing.
 *
 * Simulator policy: charges are not tracked, so a Ring of recoil never breaks.
 */
export function recoilDamage(damage: number): number {
  return damage > 0 ? Math.floor(damage / 10) + 1 : 0;
}

/**
 * Damage Echo boots reflect onto `attacker` for a hit of `damage`: a flat 1 when any tile of its
 * footprint is in the 3x3 square around the player, whatever the hit's style.
 *
 * Simulator policy: the square is checked as the hit lands, and charges and the boots' toggle are not
 * tracked, so the boots always recoil.
 */
function echoBootsRecoilDamage(player: PlayerActor, attacker: NpcActor, damage: number): number {
  if (damage <= 0 || player.equipment.boots !== ECHO_BOOTS_ID) return 0;
  const [playerX, playerY] = player.position;
  const [npcX, npcY] = attacker.position;
  const distance = chebyshevDistanceToRect(playerX, playerY, npcX, npcY, attacker.size);
  return distance <= ECHO_BOOTS_RANGE ? ECHO_BOOTS_DAMAGE : 0;
}

/**
 * Every recoil a hit of `damage` from `attacker` sets off, one entry per hit to queue.
 *
 * A recoil ring and Echo boots both reflect, as separate hits: "The boots deal a separate recoil effect,
 * so they "stack" with rings of recoil" (a Wiki editor's answer, /w/Talk:Echo_boots, 5 August 2024; no
 * capture). Simulator policy: the ring's lands first, and the boots recoil every hit, with no cooldown.
 */
export function recoilHits(player: PlayerActor, attacker: NpcActor, damage: number): number[] {
  const ring = wearsRecoilRing(player) ? recoilDamage(damage) : 0;
  return [ring, echoBootsRecoilDamage(player, attacker, damage)].filter((reflected) => reflected > 0);
}
