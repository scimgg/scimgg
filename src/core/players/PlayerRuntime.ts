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
  /** The tick Cure Me was last cast on, which can take only one; null before the first. */
  cureMeTick: number | null;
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
  /** The Spellbook Swap still holding the player, through the tick their hits and prayers land on; else null. */
  spellbookSwap: SpellbookSwapDelay | null;
}

/**
 * What a Spellbook Swap cast on `castTick` holds of its caster (docs/architecture/spellbook-swap.md). Not an action
 * lock ({@link PlayerRuntime.actionsUnlockTick}): the target and the walk in hand live on, prayer clicks wait in
 * `PlayerActor.pendingInputOps`, and hits wait here.
 */
export interface SpellbookSwapDelay {
  readonly castTick: number;
  /**
   * The ground click in force on the cast tick, which the caster keeps whatever is clicked during the delay; null
   * for none, or once something took the walk away.
   */
  walkTarget: Coordinate | null;
  /** The NPC the caster was already walking to before the cast tick's clicks: the only one they step toward on it. */
  chasedNpcId: ActorId | null;
  /** Whether the caster took a step on the last tick: one who stands stays put until the delay ends. */
  walking: boolean;
  /** The hits that came due during the delay, in that order, each landing on its own when run. */
  heldHits: (() => void)[];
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
    cureMeTick: null,
    pendingEncounterInputs: createEncounterInputs(),
    encounterInputs: createEncounterInputs(),
    bandPosition: [0, 0],
    specEnergyAtTickStart: 0,
    actionsUnlockTick: Number.NEGATIVE_INFINITY,
    movementUnbindTick: Number.NEGATIVE_INFINITY,
    walkTargetDiscarded: false,
    stunned: false,
    spellbookSwap: null,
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
