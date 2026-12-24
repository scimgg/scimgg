import type { EffectTimer } from '../../../../types/playerState';

/**
 * What a special attack takes off the bar, in percent: its own cost under the encounter's
 * `specialAttacks.energyCostMultiplier` (floored to a whole percent), then halved by liquid adrenaline.
 *
 * The half is never rounded: "a player's special attack bar energy is out of 1000, meaning no rounding is
 * applied (e.g. a 75% special attack will use 37.5%...)" (/w/Liquid_adrenaline, rev 15355208). Every cost
 * is a whole percent before it, so halves stay exact here.
 */
export function specialEnergyCost(
  baseCost: number,
  energyCostMultiplier: number | undefined,
  activeEffects: readonly EffectTimer[],
): number {
  const cost = energyCostMultiplier === undefined ? baseCost : Math.max(0, Math.floor(baseCost * energyCostMultiplier));
  return activeEffects.some((effect) => effect.type === 'liquid_adrenaline') ? cost / 2 : cost;
}
