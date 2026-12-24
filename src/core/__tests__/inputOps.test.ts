import { describe, expect, it } from 'vitest';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { PrayerType } from '../../types/simulation';
import type { EncounterEngineRules } from '../encounters/types';
import { isPrayerOp, type PendingInputOp } from '../inputOps';
import { SimulationEngine } from '../SimulationEngine';

/** Super restore (4). Restores prayer immediately via `restore_prayer_formula`. */
const SUPER_RESTORE_4 = 3024;
/** Saradomin brew (4). Heals and boosts, but puts no prayer points in. */
const SARADOMIN_BREW_4 = 6685;

class RuledEncounter extends YamaEncounter {
  constructor(private readonly rules: EncounterEngineRules) {
    super();
  }
  override getEngineRules(): EncounterEngineRules {
    return this.rules;
  }
}

/** What the engine predicts of `ops`, from no prayer points and a super restore unless told otherwise. */
function project(
  ops: readonly PendingInputOp[],
  setup: { points?: number; item?: number; potionBusyUntil?: number; rules?: EncounterEngineRules } = {},
) {
  const engine = new SimulationEngine({ encounter: new RuledEncounter(setup.rules ?? {}), startPos: [31, 37] });
  engine.setInventory([{ id: setup.item ?? SUPER_RESTORE_4 }]);
  const player = engine['worldState'].getPlayer()!;
  player.prayerState.points = setup.points ?? 0;
  player.cooldownTracks.potion = setup.potionBusyUntil ?? 0;
  player.pendingInputOps = [...ops];
  return engine.resolvePendingPrayerInput();
}

const drinkFirstSlot: PendingInputOp = { type: 'use_item', inventoryIndex: 0 };
const prayMelee: PendingInputOp = { type: 'protection', prayer: PrayerType.ProtectMelee };

describe('isPrayerOp', () => {
  it('accepts the three prayer ops and nothing else', () => {
    expect(isPrayerOp(prayMelee)).toBe(true);
    expect(isPrayerOp({ type: 'boost', prayer: PrayerType.Piety })).toBe(true);
    expect(isPrayerOp({ type: 'quickPrayers', selections: [] })).toBe(true);
    expect(isPrayerOp(drinkFirstSlot)).toBe(false);
    expect(isPrayerOp({ type: 'run_toggle' })).toBe(false);
  });
});

describe('the predicted prayer input', () => {
  it('activates a prayer clicked after a restore dose in the same tick', () => {
    // The whole point of the single FIFO: the activation guard reads the points the dose
    // just wrote. Filtering the queue down to prayer ops predicts the opposite.
    const outcome = project([drinkFirstSlot, prayMelee]);
    expect(outcome.protection).toBe(PrayerType.ProtectMelee);
    expect(outcome.rejected).toEqual([]);
  });

  it('refuses a prayer clicked before the restore dose', () => {
    const outcome = project([prayMelee, drinkFirstSlot]);
    expect(outcome.protection).toBeNull();
    expect(outcome.rejected).toEqual([PrayerType.ProtectMelee]);
  });

  it('leaves a prayer on when the player already had points', () => {
    expect(project([prayMelee], { points: 1 }).protection).toBe(PrayerType.ProtectMelee);
  });

  it('does not credit a dose the encounter blocks', () => {
    const rules = { itemRestrictions: { blockPrayerRestore: true } };
    const outcome = project([drinkFirstSlot, prayMelee], { rules });
    expect(outcome.protection).toBeNull();
    expect(outcome.rejected).toEqual([PrayerType.ProtectMelee]);
  });

  it('does not credit a dose a multiplier floors to nothing', () => {
    const rules = { itemRestrictions: { prayerRestoreMultiplier: 0 } };
    expect(project([drinkFirstSlot, prayMelee], { rules }).protection).toBeNull();
  });

  it('does not credit a dose the potion cooldown will refuse', () => {
    // The queue drains on tick 1, and the potion track is busy until 5.
    expect(project([drinkFirstSlot, prayMelee], { potionBusyUntil: 5 }).protection).toBeNull();
  });

  it('does not credit a consumable that restores no prayer', () => {
    expect(project([drinkFirstSlot, prayMelee], { item: SARADOMIN_BREW_4 }).protection).toBeNull();
  });

  it('ignores ops that cannot move prayer points', () => {
    const ops: PendingInputOp[] = [{ type: 'run_toggle' }, { type: 'special_attack_toggle' }, prayMelee];
    expect(project(ops, { points: 1 }).protection).toBe(PrayerType.ProtectMelee);
  });
});
