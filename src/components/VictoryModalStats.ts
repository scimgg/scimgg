import { type DamageHistoryEntry, OSRS_TICK_MS, type SimulationState } from '../types/simulation';

export type VictoryStatSource = Pick<
  SimulationState,
  'encounterOutcome' | 'damageHistory' | 'playerHP' | 'maxHP' | 'prayerState' | 'partners'
>;

export type PartnerVictoryStats = { readonly id: string; readonly label: string; readonly damageDealt: number };

export type VictoryStats = {
  readonly killTime: string;
  readonly damageDealt: number;
  /** One for each simulated partner in the fight, in slot order; empty without any. */
  readonly partners: readonly PartnerVictoryStats[];
  readonly damageTaken: number;
  readonly hpRemaining: string;
  readonly prayerRemaining: string;
};

/**
 * The health a hit took, so overkill counts for nothing in any recording. A hit that left a living target's health
 * where it was (Infinite Boss Health) counts for what it showed.
 */
function damageCounted({ hpBefore, hpAfter, effectiveDamage }: DamageHistoryEntry): number {
  return hpBefore > 0 && hpAfter === hpBefore ? effectiveDamage : Math.max(0, hpBefore - hpAfter);
}

/**
 * Encounter-agnostic: the completion actor set comes from the typed
 * {@link EncounterOutcome}, never from encounter-specific state. Dealt damage is
 * {@link damageCounted} on the completion actors only, so adds and
 * void flares (which are not completion actors) never inflate the total. Every number but the kill time
 * is the user's own; a simulated partner's damage is counted apart, by the same rule.
 */
export function deriveVictoryStats(state: VictoryStatSource): VictoryStats | null {
  if (state.encounterOutcome.phase !== 'victory') return null;

  const completionActorIds = new Set<string>(state.encounterOutcome.completionActorIds);
  const totalSeconds = Math.floor((state.encounterOutcome.decisiveTick * OSRS_TICK_MS) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const damageBy = (dealt: (entry: DamageHistoryEntry) => boolean): number =>
    state.damageHistory
      .filter((entry) => dealt(entry) && completionActorIds.has(entry.targetId))
      .reduce((total, entry) => total + damageCounted(entry), 0);
  const damageTaken = state.damageHistory
    .filter((entry) => entry.targetId === 'player')
    .reduce((total, entry) => total + entry.effectiveDamage, 0);

  return {
    killTime: `${minutes}:${seconds.toString().padStart(2, '0')}`,
    damageDealt: damageBy(({ source }) => source === 'PlayerAttack'),
    partners: (state.partners ?? []).map(({ id, label }) => ({
      id,
      label,
      damageDealt: damageBy(({ source, sourceId }) => source === 'PartnerAttack' && sourceId === id),
    })),
    damageTaken,
    hpRemaining: `${state.playerHP} / ${state.maxHP}`,
    prayerRemaining: `${state.prayerState.points} / ${state.prayerState.maxPoints}`,
  };
}
