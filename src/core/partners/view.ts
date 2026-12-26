import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { Inventory } from '../../types/inventory';
import type { CombatTimers, CooldownTrackState, PlayerStats } from '../../types/playerState';
import type { PrayerType } from '../../types/simulation';
import type { ActorId } from '../actors/types';
import type { MeleeReach } from '../combat/attackTypes';

/**
 * What a simulated partner is told after each committed tick: only what a player at the screen has, as plain
 * copied data. `observation.ts` builds it.
 */
export type Tile = readonly [number, number];

export const sameTile = (a: Tile, b: Tile): boolean => a[0] === b[0] && a[1] === b[1];

/** The partner's own attack in the air, as its projectile shows it. How hard it will hit is not known. */
export interface AttackInFlight {
  readonly targetId: ActorId;
  /** The tick its hit lands. */
  readonly lands: number;
}

/** The spell and item timers the game shows: how long an effect lasts and when it can be used again. */
export type ShownTimers = Pick<
  CombatTimers,
  'markOfDarknessActiveTicks' | 'markOfDarknessCooldownTicks' | 'saturatedHeartCooldownTicks'
> & {
  /** Ticks left of each potion that works over time, 0 without it. */
  readonly overloadTicks: number;
  readonly prayerEnhanceTicks: number;
  readonly staminaTicks: number;
};

/**
 * What the character can do on the next tick, as far as it is already settled. Bound: no step, but
 * attacks and inputs. Stunned: neither, but food, gear and prayers. Locked: nothing at all. What the
 * next tick itself starts is not foreseen.
 */
export interface NextTick {
  readonly move: boolean;
  readonly attack: boolean;
  readonly inputs: boolean;
}

export interface PartnerSelf {
  readonly id: ActorId;
  /** The tile held now, after this tick's movement: the one the next tick's first checks read. */
  readonly tile: Tile;
  readonly alive: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly prayerPoints: number;
  /** The skills tab: each level now, boosted or drained, beside its own. */
  readonly stats: PlayerStats;
  readonly protection: PrayerType | null;
  readonly boosts: readonly PrayerType[];
  readonly inventory: Inventory;
  readonly equipment: PlayerEquipment;
  readonly itemCooldowns: CooldownTrackState;
  readonly timers: ShownTimers;
  readonly running: boolean;
  /** What the run orb shows, 0 to 100. */
  readonly runEnergy: number;
  readonly next: NextTick;
  /** The ground click still in force, or null. */
  readonly walkTarget: Tile | null;
  readonly attackTarget: ActorId | null;
  /** Attacking {@link attackTarget}, rather than only walking to it after a gear or food click. */
  readonly attacking: boolean;
  /** The first tick the next attack may leave on; at or before now when it is ready. */
  readonly nextAttackTick: number;
  /** Ticks already taken off the delay running now: a further speedup only makes up the difference. */
  readonly attackSpeedup: number;
  readonly attackSpeed: number;
  readonly attackRange: number;
  readonly meleeReach: MeleeReach;
  readonly inFlight: readonly AttackInFlight[];
}

/**
 * Another character in the fight, the user's or a partner's, as it looks from outside. Whom it means to
 * attack is not here, since only an attack that has started shows it (`PartnerObservation.attacks`).
 */
export interface ObservedPlayer {
  readonly id: ActorId;
  readonly tile: Tile;
  readonly alive: boolean;
}

export interface PartnerNpc {
  readonly id: ActorId;
  readonly archetype: string;
  /** Its south-west tile. */
  readonly tile: Tile;
  readonly size: number;
  /** Shown clickable now, so a click made now is one a player could make. */
  readonly clickable: boolean;
}

export interface PartnerView {
  /** The last committed tick. Inputs decided on this view apply before `tick + 1`. */
  readonly tick: number;
  readonly self: PartnerSelf;
  /** Everyone else in the fight. */
  readonly party: readonly ObservedPlayer[];
  readonly npcs: readonly PartnerNpc[];
  /** The scenery the character could use now, by the key a `locInteraction` names it with. */
  readonly objects: readonly string[];
}
