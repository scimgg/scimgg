import type { Coordinate, TickNumber } from '../../types/simulation';
import type { ActorId } from '../actors/types';
import type { EncounterInputState, EncounterInterfaceClick, EquipmentClickSlot } from '../encounters/types';
import type { PartnerControllerInstance } from '../partners/partner';
import type { PlayerInput } from '../playerInput';
import type { PartnerSetup } from './partnerSetup';
import { partnerActorId } from './playerIds';

/**
 * What the engine keeps for one player character beside its actor. Every engine step that works on a
 * character is given its runtime, the user's or a partner's; there is no current one.
 */
export interface PlayerRuntime {
  readonly id: ActorId;
  /** The simulated partner it belongs to; null for the user's. */
  readonly partner: PartnerSeat | null;
  /** The rolls of this character's own fight: what it deals, takes and suffers. */
  readonly random: () => number;
  /** The style last chosen for each weapon category; it outlives a reset. */
  attackStylePerCategory: Record<string, number>;
  protectionPrayerActivatedTick: number | null;
  /** Protection prayers refuse activation before this tick; set by a disabling hit. */
  protectionPrayersDisabledUntilTick: number;
  /** The remaining input may still change the prayer this check is judged against. */
  selfDamageHitPending: { readonly hpBeforeStall: number | undefined } | null;
  redemptionDamageCap: number | undefined;
  /** The poison or venom hit the counter's last step dealt, which lands on the next tick; null for none. */
  poisonHitDue: { readonly damage: number; readonly kind: 'poison' | 'venom' } | null;
  /** The encounter clicks made since the last tick took them. */
  pendingEncounterInputs: PendingEncounterInputs;
  /** The encounter clicks the current tick took. */
  encounterInputs: EncounterInputState;
  /** Where the current band's encounter hooks see the player: before their turn, then after their attack. */
  bandPosition: Coordinate;
  specEnergyAtTickStart: number;
  /**
   * The first tick that accepts this player's input again (`EncounterContext.lockPlayerActionsUntil`):
   * every tick before it drops their inputs and walk.
   */
  actionsUnlockTick: number;
  /** The first tick the player may step again (`EncounterContext.bindPlayerMovementUntil`). */
  movementUnbindTick: number;
  /**
   * Whether this tick discarded the walk target it was given (an action lock, a bind or a teleport).
   * Cleared at the start of every advanced tick; see `SimulationEngine.didLastTickDiscardWalkTarget`.
   */
  walkTargetDiscarded: boolean;
  /** Whether the last advanced tick had the player stunned (`EncounterEngineRules.playerStunned`). */
  stunned: boolean;
}

/** A simulated partner's own part: its setup, what plays it, and what the user's caller keeps for the user. */
export interface PartnerSeat {
  readonly setup: PartnerSetup;
  /** Made as the run's opening tick is shown, after every edit an unstarted run can still take; null until then. */
  controller: PartnerControllerInstance | null;
  /** What it does on the next tick, once it has been asked since it was shown the last one; null until then. */
  decided: readonly PlayerInput[] | null;
  /** The ground click it is still walking to. Anything that ends the user's walk ends this one. */
  walkTarget: Coordinate | null;
  diedTick: TickNumber | null;
}

/** {@link EncounterInputState} while it is still being filled. */
export interface PendingEncounterInputs extends EncounterInputState {
  readonly equipmentSlotClicks: EquipmentClickSlot[];
  readonly interfaceClicks: EncounterInterfaceClick[];
  readonly usedItemIds: number[];
}

export function createEncounterInputs(): PendingEncounterInputs {
  return { equipmentSlotClicks: [], interfaceClicks: [], usedItemIds: [] };
}

/** A character at the start of a run. Only its remembered attack styles come from an earlier one. */
export function createPlayerRuntime(
  id: ActorId,
  random: () => number,
  attackStylePerCategory: Record<string, number>,
  partner: PartnerSeat | null = null,
): PlayerRuntime {
  return {
    id,
    partner,
    random,
    attackStylePerCategory,
    protectionPrayerActivatedTick: null,
    protectionPrayersDisabledUntilTick: Number.NEGATIVE_INFINITY,
    selfDamageHitPending: null,
    redemptionDamageCap: undefined,
    poisonHitDue: null,
    pendingEncounterInputs: createEncounterInputs(),
    encounterInputs: createEncounterInputs(),
    bandPosition: [0, 0],
    specEnergyAtTickStart: 0,
    actionsUnlockTick: Number.NEGATIVE_INFINITY,
    movementUnbindTick: Number.NEGATIVE_INFINITY,
    walkTargetDiscarded: false,
    stunned: false,
  };
}

/** A partner's character at the start of a run. */
export function createPartnerRuntime(setup: PartnerSetup, random: () => number): PlayerRuntime {
  return createPlayerRuntime(
    partnerActorId(setup.slot),
    random,
    {},
    {
      setup,
      controller: null,
      decided: null,
      walkTarget: null,
      diedTick: null,
    },
  );
}
