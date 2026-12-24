import type { EffectTimer } from '../../../../types/playerState';

/**
 * What a special attack takes off the bar, in percent: its own cost under the encounter's
 * `specialAttacks.energyCostMultiplier` (floored to a whole percent), then halved by liquid adrenaline.
 *
 * The half is never rounded: "a player's special attack bar energy is out of 1000, meaning no rounding is
 * applied (e.g. a 75% special attack will use 37.5%...)" (/w/Liquid_adrenaline, rev 15355208). Every cost
 * is a whole percent before it, so halves stay exact here.
 *
 * Adrenaline covers its `tickDuration` ticks counting the one it is drunk on. That is read from the tick,
 * not from the timer still being there: an instant special goes off before the tick's timers run, and an
 * attacking one after.
 */
export function specialEnergyCost(
  baseCost: number,
  energyCostMultiplier: number | undefined,
  activeEffects: readonly EffectTimer[],
  tick: number,
): number {
  const cost = energyCostMultiplier === undefined ? baseCost : Math.max(0, Math.floor(baseCost * energyCostMultiplier));
  const halved = activeEffects.some(
    (effect) => effect.type === 'liquid_adrenaline' && tick < effect.startedTick + effect.tickDuration,
  );
  return halved ? cost / 2 : cost;
}
