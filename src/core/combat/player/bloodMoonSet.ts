import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { AttackProjection } from '../playerAttackTypes';
import { type RequiredPieces, wearsRequiredPieces } from './wornPieces';

/**
 * The full Blood Moon set with the dual macuahuitl (/w/Blood_moon_armour, rev 15445001): "a 33% chance upon a
 * successful hit to attack one tick earlier than usual, allowing the player to attack again after 3 ticks".
 * "If both hits are successful, it rolls twice and takes the lower of the two values, giving a 55.11% chance",
 * so two procs still take off one tick. New and used pieces count, as Break Shackles takes either of the
 * Blue Moon set; the Last Man Standing copies are left out.
 */
const SPEEDUP_CHANCE = 0.33;

const BLOOD_MOON_SET: RequiredPieces = {
  weapon: [28997],
  head: [29028, 29047],
  body: [29022, 29043],
  legs: [29025, 29045],
};

export function hasBloodMoonSet(equipment: Readonly<PlayerEquipment>): boolean {
  return wearsRequiredPieces(equipment, BLOOD_MOON_SET);
}

/** The ticks an attack brings the next one forward: one roll for each of its `landedHits`, at most one tick. */
export function rollBloodMoonSpeedup(landedHits: number, random: () => number): 0 | 1 {
  const rolls = Array.from({ length: landedHits }, () => random());
  return rolls.some((roll) => roll < SPEEDUP_CHANCE) ? 1 : 0;
}

/**
 * The chance of {@link rollBloodMoonSpeedup} taking its tick, over a projected attack. The second hit rolls only after the first
 * lands, so its probability is already that of both landing.
 */
export function bloodMoonSpeedupChance(hits: AttackProjection['hits']): number {
  const [first, second] = hits;
  const both = second?.accuracyProbability ?? 0;
  const miss = 1 - SPEEDUP_CHANCE;
  return (first.accuracyProbability - both) * SPEEDUP_CHANCE + both * (1 - miss * miss);
}
