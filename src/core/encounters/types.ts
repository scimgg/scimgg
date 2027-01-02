import type { BoltEffectKind } from '../../data/enchantedBolts';
import type { Inventory } from '../../types/inventory';
import type { MonsterStatOverrides } from '../../types/monsterStatOverride';
import type { RestorableStat } from '../../types/playerState';
import type { Raid } from '../../types/raid';
import type {
  AttackCycle,
  Coordinate,
  FailCondition,
  MechanicsConfig,
  PrayerType,
  SimulationEvent,
} from '../../types/simulation';
import type { NpcActor } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import type { ActorId, DamageType, EquipmentSlot } from '../actors/types';
import type { ArenaConfig } from '../arena/ArenaConfig';
import type { MeleeReach } from '../combat/attackTypes';
import type {
  AttackResolution,
  DamageAppliedInfo,
  NpcHitPrayerCheck,
  PrayerCheckTiming,
  PrayerReduction,
  SourceDeathPolicy,
  TargetHitParams,
  TargetHitResolution,
} from '../combat/CombatSystem';
import type { DamageValue } from '../combat/damageCalculation';
import type { PlayerDamageRoll } from '../combat/playerAttackPlanTransforms';
import type { EffectiveCombatParams } from '../combat/weaponCombatData';
import type { EncounterVisualBatch } from '../events/encounterVisual';
import type { EmittableGameEvent, TickEvents } from '../events/TickEvents';
import type { AttackKind, HitsplatType, OverheadTextSegment } from '../events/types';
import type { NpcBounds } from '../movement';
import type { NpcDefinitionCollection } from '../npcs';
import type { WorldState } from '../WorldState';
import type { EncounterCommand } from './commands';
import type { EncounterModifierSelection } from './encounterFactory';
import type { EncounterOutcome } from './outcome';
import type { EncounterSnapshot, EncounterSnapshotContext } from './snapshot';

export type EncounterPrayerAccess = 'allowed' | 'blocked';

export interface EncounterEngineContext {
  tick: number;
  player: Readonly<PlayerActor>;
  world: Readonly<WorldState>;
}

/**
 * The context of the per-tick hooks that may lock the player's actions, bind their movement or teleport them
 * ({@link EncounterEngineRules.onTickStart}, {@link EncounterEngineRules.onPlayerDamageTaken}).
 * Rule queries and damage calculations get the plain {@link EncounterEngineContext}. Its `player`, and
 * whoever these operations and a returned {@link HookResult} act on, is the character the hook is about:
 * the one hit, or the user's for the tick start, which runs once whoever is in the fight and before
 * anyone's clicks for the tick are taken, so every party member's `inputs` are empty there.
 */
export type EncounterPlayerLockContext = EncounterEngineContext &
  Pick<EncounterContext, 'lockPlayerActionsUntil' | 'bindPlayerMovementUntil' | 'teleportPlayer' | 'party'>;

export interface EncounterPrayerDrainParams {
  totalDrainEffect: number;
  drainResistance: number;
  prayerBonus: number;
}

export interface EncounterPlayerDamageInfo {
  sourceKind: 'combat' | 'environment';
  /** Encounter/hazard-owned damage source label, also used for damage history and failure. */
  source: FailCondition;
  tick: number;
  attackType: DamageType;
  baseDamage: number;
  effectiveDamage: number;
  prayedCorrectly: boolean | null;
  hpBefore: number;
  hpAfter: number;
  /** Set when the damage is a poison/venom pulse rather than a hit from an enemy or hazard. */
  damageOverTime?: 'poison' | 'venom';
  /** For a combat hit from an NPC: the launching instance's NPC type, kept even once it has been removed. */
  sourceNpcTypeId?: number;
}

/** The engine applies mutations (e.g. run energy drain) then checks for failure. */
export interface EncounterHookEffect {
  fail?: FailCondition;
  /** Delta applied to player run energy (0-10000 scale). Negative = drain. */
  runEnergyDelta?: number;
  prayerPointsDelta?: number;
  /** Levels drained from the player's current skill stats (floored at 1, see `drainStat`). */
  playerStatDrains?: Readonly<Partial<Record<RestorableStat, number>>>;
  /** Additional splats emitted at the hook's normal timing (after the triggering damage splat). */
  playerHitsplats?: readonly { amount: number; hitsplatType: HitsplatType }[];
  /** A game chat line emitted with the hook. */
  gameMessage?: readonly OverheadTextSegment[];
  /** Visual cues emitted with the hook, as one `encounter_visual` batch (a graphic on the hit player, say). */
  visual?: EncounterVisualBatch;
}

export type HookResult = FailCondition | EncounterHookEffect | null;

/**
 * A rule value that may instead be computed from live encounter state, re-read at each use
 * rather than captured once.
 *
 * Resolve it with {@link resolveDynamic} at the layer that HAS a context. `CombatBridge`
 * deliberately keeps taking plain numbers, so the engine stays the only place that resolves.
 */
export type EncounterDynamic<T> = T | ((ctx: EncounterEngineContext) => T);

/** Reads either form of an {@link EncounterDynamic}, preserving `undefined` for "unset". */
export function resolveDynamic<T>(value: EncounterDynamic<T> | undefined, ctx: EncounterEngineContext): T | undefined {
  return typeof value === 'function' ? (value as (ctx: EncounterEngineContext) => T)(ctx) : value;
}

export interface EncounterEngineRules {
  /**
   * The raid the encounter takes place in. Raid-only items (`ItemActionDef.raid`), special attacks
   * (`SpecialAttackDef.raid`) and passives (the Keris partisan of the sun's) work only where it matches;
   * absent, they are refused or do nothing.
   */
  readonly raid?: Raid;
  /** Burst/Barrage fan-out and the Venator bow ricochet are off only where an encounter models single combat. */
  multiCombat?: boolean;
  prayerRestrictions?: {
    protection?: EncounterPrayerAccess | { expiresAfterTicks: number };
    /** Every `boost` prayer (`PRAYER_CATEGORIES`), the defence-only skin prayers included. */
    offensive?: EncounterPrayerAccess;
  };
  prayerDrain?: {
    multiplier?: number;
    modifyDrainResistance?(params: EncounterPrayerDrainParams, ctx: EncounterEngineContext): number;
  };
  itemRestrictions?: {
    /**
     * Refuse every potion whose dose restores Hitpoints, mixes and teas included: the click spends
     * nothing (the Tombs of Amascut's Dehydration). Unlike `blockHealing`, which lets the item be used
     * without its heal, it does not reach special attacks or passives.
     */
    blockHealingPotions?: boolean;
    blockHealing?: boolean;
    blockPrayerRestore?: boolean;
    healingMultiplier?: number;
    prayerRestoreMultiplier?: number;
    /** Cap every heal at max HP — disables Saradomin brew / anglerfish overheal (Frailty). */
    blockOverheal?: boolean;
  };
  /**
   * Whether using `itemId`, an item with no action of its own (`EncounterInputState.usedItemIds`), ends the
   * player's attack. Asked as the click is processed, in click order: an attack clicked after it on the same
   * tick stands. Absent, such a click leaves the attack alone. It must be side-effect free.
   */
  itemUseEndsAttack?(itemId: number, ctx: EncounterEngineContext): boolean;
  /**
   * Subtract floor(base max Hitpoints * reduction) at encounter start, and again from base whenever
   * the encounter asks for a rules refresh (`EncounterContext.refreshEngineRules`) and it has changed.
   * `undefined` leaves max HP unchanged.
   */
  playerMaxHpReduction?: number;
  modifyPlayerCombatParams?(params: EffectiveCombatParams, ctx: EncounterEngineContext): EffectiveCombatParams;
  consumePlayerGuaranteedMaxHit?(ctx: EncounterEngineContext): boolean;
  /**
   * Floor the player's ACCURATE hit at the returned damage, leaving higher rolls alone
   * (Bloodied Blows' Wretched Strength). Read at the tick the attack is LAUNCHED — the
   * capture's opening 48 was rolled at 27 HP and landed three ticks later at 17, and
   * fitting it against the landing HP moves the whole curve. `maxHit` is the swing's own
   * first-hitsplat maximum, which differs by weapon and by target.
   */
  playerMinimumHit?(maxHit: number, ctx: EncounterEngineContext): number;
  /**
   * The damage roll of the player's attack, or null to leave it: each hit rolls `rolls` times uniformly from
   * `minimumPercent` of its max hit, floored, to the max and keeps the highest, where `playerMinimumHit` lifts every
   * lower roll to its minimum. Read at launch, like `playerMinimumHit`, so it must be side-effect free. A roll that is
   * not plain uniform (magic's, kept at least 1, counts as plain), or a hit whose bolt effect or hit bonus changes its
   * damage, takes only the minimum, as `playerMinimumHit` would (`PlayerAttackPlanTransformOptions.damageRoll`). It
   * replaces a special attack's own cap on its hits where the special says so (Swarm's 40%, `playerAttackProfileSelection.ts`).
   */
  playerDamageRoll?(attack: EncounterPlayerAttackRef, ctx: EncounterEngineContext): PlayerDamageRoll | null;
  /**
   * Whether the player's attack on `attack.targetId` never misses, ORed with the target's own
   * `alwaysAccuratePlayerHit`. Read when the attack is LAUNCHED (and by the DPS projection), so it
   * must be side-effect free. A forced miss (`validateAttack`) or an immunity
   * (`resolveTargetHitDamage`) still wins over it.
   */
  playerAttackAlwaysAccurate?(attack: EncounterPlayerAttackRef, ctx: EncounterEngineContext): boolean;
  /**
   * `false` makes the player's attack of `attackKind` on `targetId` miss whatever it rolled, and keeps the target out of
   * a multi-target attack or a ricochet. Read when an attack is launched, for a thrall's, and by the DPS projection, so
   * it must be side-effect free.
   */
  validateAttack?(attackKind: AttackKind, targetId: ActorId, ctx: EncounterEngineContext): boolean | null;
  /**
   * Whether the player's attack on `attack.targetId` may start while their attack delay is still running: one that
   * "may be attacked on attack cooldown". `attack.style` is the one it will be delivered in, a special attack's or a
   * manual cast's included. The attack then launches as any other, and adds its own delay from its tick, which
   * `onPlayerAttackStarted` may waive (`waivePlayerAttackDelay`). Read each tick the player would attack but for the
   * delay, so it must be side-effect free.
   */
  playerAttackIgnoresDelay?(attack: EncounterPlayerAttackRef, ctx: EncounterEngineContext): boolean;
  /**
   * Enchanted bolt effects that never activate in this encounter, by gem, whatever the bolt's metal or the
   * target. The bolts still fire as ordinary ones: no chance is rolled, no cue shows, and Evoke forces nothing.
   */
  readonly disabledBoltEffects?: readonly BoltEffectKind[];
  incomingDamageMultiplier?: EncounterDynamic<number>;
  outgoingDamageMultiplier?: EncounterDynamic<number>;
  /**
   * Resolve each player hit on an NPC as it lands, accurate or not: immediate, delayed and
   * extra-target hits alike, but not burn or poison pulses, nor a hit on an NPC already at 0 HP.
   * `damage` is the hit after the outgoing and special-attack multipliers (e.g. for off-style
   * damage reduction, temporary immunity, or a target that absorbs hits as healing).
   *
   * - `damage`: the hit deals this instead (a negative or non-finite value deals 0), and
   *   `blockStatDrains` drops its stat-drain effects (`isStatDrainEffect`). With it,
   *   `defenceDrainBlockedMessage` is the game message for a dropped effect that would have lowered
   *   Defence on this hit (`lowersDefence`); silent when absent.
   * - `heal`: the hit is absorbed. The target heals `amount` (a block splat if that heals nothing)
   *   and the hit does nothing else: no on-hit effects, equipment procs or bolt self-damage.
   *
   * It is also asked what an attack launched now would deal (`TargetHitParams.projectedLaunch`), once per damage the
   * attack can roll: by the DPS projection, by a hit's expected damage and by Division's second roll. It must then
   * change no state.
   */
  resolveTargetHitDamage?(hit: TargetHitParams, ctx: EncounterEngineContext): TargetHitResolution;
  /**
   * Also resolve hits credited to the player through `resolveTargetHitDamage` (the player's thrall's,
   * marked `via: 'thrall'`). Off by default: a thrall's hit is otherwise left as it rolled. The hit
   * keeps its own roll, so a thrall's 0 stays 0 (no player minimum), and a `heal` resolution heals the
   * target as for a player hit.
   */
  readonly resolveCreditedTargetHits?: boolean;
  /**
   * How the protection prayer judged against a queued NPC hit on the player reduces it, in place of the
   * attack's own `prayerReduction`. Asked once per hit, on its prayer-check tick
   * (`AttackResolution.prayerCheckAt`), in the player's hit-queue pass, so `ctx` holds the NPCs after this
   * tick's moves and the player before theirs. Undelayed hits are not queued and are never asked.
   *
   * A reduction (`{ type: 'reduce', value }` lets that share through a correct prayer, `bypass` all of it)
   * applies only when the judged prayer is correct; the hit is still reported as prayed correctly.
   * Everything else (the Elysian spirit shield, recoil, hitsplats, `onDamageApplied` and the NPC-hit
   * hooks) runs as for any NPC hit. Absent or null, the hit is judged as usual.
   *
   * It must be side-effect free: it may be asked about a hit that is later dropped, such as one
   * cancelled before impact by its source's death or one the target can no longer receive.
   */
  npcHitProtectionOverride?(hit: NpcHitPrayerCheck, ctx: EncounterEngineContext): PrayerReduction | null;
  /**
   * Restat NPCs for this encounter, keyed by npc type id. The synchronized monster dataset only
   * models a boss in its ordinary form, so anything that restats one for a single run supplies
   * the delta here rather than
   * waiting for a dataset row that will never exist. Reaches accuracy AND damage, since both
   * come out of the same calculator.
   */
  monsterStatOverrides?: MonsterStatOverrides;
  specialAttacks?: {
    energyCostMultiplier?: EncounterDynamic<number>;
    damageMultiplier?: EncounterDynamic<number>;
  };
  /**
   * Called at the start of each tick, BEFORE player movement and `tickRunEnergy()`.
   * Mutations (e.g. runEnergyDelta) are applied immediately; later hooks see the updated state.
   * A returned fail condition stops the tick entirely (no further processing). Runs after
   * encounter commands and before this tick's input band, so a `ctx.lockPlayerActionsUntil` here
   * already drops this tick's inputs.
   */
  onTickStart?(ctx: EncounterPlayerLockContext): HookResult;
  /**
   * Called after damage is applied to the player (combat or environmental).
   * Runs AFTER `onTickStart` but BEFORE `tickRunEnergy()` in the same tick.
   * Mutations are applied immediately. A returned fail condition always applies
   * (not gated by infiniteHealth — contract failures are independent of HP immortality).
   */
  onPlayerDamageTaken?(info: EncounterPlayerDamageInfo, ctx: EncounterPlayerLockContext): HookResult;
  /**
   * While true for a tick, the player is stunned: it cannot move or attack (that tick's attack and
   * pick-up inputs are dropped, the attack target is cleared and it does not walk), but prayer, food,
   * potion and gear inputs still go through. The wiki's stun status: stuns "disable a player's ability
   * to perform several game actions such as attacking and moving"
   * (https://oldschool.runescape.wiki/w/Stun_(status)). Read at the start of each tick, and again after
   * the hazards, NPC band, player hit queue and timers, just before the player moves and attacks: a stun
   * applied by any of those (an NPC's hit) blocks that same tick's walk and attack, while the inputs
   * already run that tick stand. A stunned tick drops the walk target
   * (`SimulationEngine.didLastTickDiscardWalkTarget`). Not read while an action lock
   * (`EncounterContext.lockPlayerActionsUntil`) holds, which already drops every input.
   */
  playerStunned?: EncounterDynamic<boolean>;
  /**
   * An additional blocked rectangle for the player's routes: a walk, the approach to an NPC to attack
   * or interact with, and the approach to an object. Read after the NPC band. The destination previews
   * (`getLocInteractionDestination`) do not read it.
   */
  playerPathObstacle?: EncounterDynamic<NpcBounds | undefined>;
}

/** The worn ammunition slot and a worn Dizana's quiver, both stored in supplies rather than PlayerEquipment. */
export type AmmoSlot = 'ammo' | 'quiver-ammo';

/** Clickable equipment-panel slots, including ammunition stored outside PlayerEquipment. */
export type EquipmentClickSlot = EquipmentSlot | AmmoSlot;

/** A click on component `component` (its index) of an encounter's on-screen interface `interfaceId`. */
export interface EncounterInterfaceClick {
  readonly interfaceId: string;
  readonly component: number;
}

export interface EncounterInputState {
  /** Equipment slots the player clicked this tick (e.g. for grapple parry). */
  equipmentSlotClicks: readonly EquipmentClickSlot[];
  /** On-screen interface components the player clicked this tick, in click order. */
  interfaceClicks: readonly EncounterInterfaceClick[];
  /** Inventory items the player used this tick that have no action of their own (`ITEM_ACTIONS`), in click order. */
  usedItemIds: readonly number[];
}

/**
 * A press on component `component` of an encounter's on-screen interface, at the client cycle it was made on (the cycle the overlay showed, floored). The client answers a press itself from the next cycle, before the server sees the click, so the press is kept apart from the `interfaceClick` that reaches the encounter through the input lag: it is presentation only, and the engine never reads it. A replay keeps it (`EngineAction` `interfacePress`) so it draws the same answer from the same cycle.
 */
export interface InterfacePress {
  readonly interfaceId: string;
  readonly component: number;
  readonly cycle: number;
}

/**
 * The encounter answers whether it claims an interaction so generic UI does not inspect
 * encounter-specific state or use replay data as a command-routing API.
 */
export type EncounterNpcInteraction = { readonly kind: 'npcInteraction'; readonly targetId: ActorId };
/** A click on one of the encounter's interactable scenery objects, by its {@link EncounterLocInteractionTarget.key}. */
export type EncounterLocInteraction = { readonly kind: 'locInteraction'; readonly key: string };
/**
 * Where an NPC interaction resolves from (`Encounter.getNpcInteractionReach`): within `range` tiles
 * of the NPC's footprint, through the same obstruction test as an attack (`isInAttackRange` with
 * walls): line of sight beyond one tile, and at one tile a wall-free cardinal edge, or line of sight
 * to a diagonal tile too with `meleeReach: 'diagonal'`.
 */
export interface NpcInteractionReach {
  readonly range: number;
  readonly meleeReach: MeleeReach;
}

/** Standing beside the NPC, as for a melee attack: every interaction an encounter does not widen. */
export const DEFAULT_NPC_INTERACTION_REACH: NpcInteractionReach = { range: 1, meleeReach: 'cardinal' };

export type EncounterInput =
  | { readonly kind: 'equipmentSlotClick'; readonly slot: EquipmentClickSlot }
  | ({ readonly kind: 'interfaceClick' } & EncounterInterfaceClick)
  | EncounterNpcInteraction
  | EncounterLocInteraction;

/**
 * A scenery object (a cache loc the map already draws) the player can click to use, declared by the
 * encounter (`Encounter.getLocInteractionTargets`). The engine owns the walk and the interaction
 * state; the encounter owns where the object is, where it can be used from, and what using it does.
 *
 * The click is a red-X interaction: while it is pending the player walks to the nearest approach
 * tile the route search reaches (`findPathToAnyTile`), any walk, attack, talk or Take click replaces
 * it, and an NPC the player stands under is held (docs/architecture/npc-combat-movement.md). It
 * resolves on the tick the player stands on an approach tile after moving, through
 * `Encounter.onLocInteraction`.
 */
export interface EncounterLocInteractionTarget {
  /** Stable id of this object within the encounter. Recorded in replays, so never rename one. */
  readonly key: string;
  /** Cache loc id of the object as the map places it, for the viewport's click target. */
  readonly locId: number;
  /** South-west tile of the object's footprint, in simulation tiles. */
  readonly position: Coordinate;
  readonly sizeX: number;
  readonly sizeY: number;
  /** Menu text, shown as `<option> <name>`: the cache loc's name and its first option. */
  readonly name: string;
  readonly option: string;
  /** Every tile the object can be used from. At least one. */
  readonly approachTiles: readonly Coordinate[];
}

export interface NpcMovementRequest {
  npcId: string;
  /** Ordered step tiles taken this tick; the encounter decides max speed. */
  path: Coordinate[];
  /**
   * `crawl`: only one adjacent step is accepted; its visual segment lasts two ticks.
   * `leap`: a forced move straight to the path's last tile, any distance, drawn as one straight line over the
   * tick under the NPC's idle base, facing the leap's exact bearing for that tick (`NpcLeapMovement`).
   */
  movementSpeed?: 'crawl' | 'leap';
}

export interface NpcMovementInfo {
  npcId: string;
  from: Coordinate;
  to: Coordinate;
  path: Coordinate[];
  moved: boolean;
}

export interface EncounterContext {
  tick: number;
  /** Pre-player-move for NPC phases; final player coordinate for processPostTick. */
  playerPos: Coordinate;
  /** Note: Readonly<> is shallow — WorldState internals (Maps, arrays, actors) remain mutable. */
  world: Readonly<WorldState>;
  tickEvents: TickEvents;
  logEvent: (event: SimulationEvent) => void;
  /**
   * Grant a one-shot "next attack is `ticks` ticks faster" bonus to an actor. Clamped per
   * cooldown window; repeated triggers before the next swing do not stack.
   *
   * Wired by SimulationEngine to `CombatSystem.speedUpNextAttack`.
   */
  grantNextAttackSpeedup: (actorId: string, ticks: number) => void;
  /**
   * Register a dynamically spawned NPC (a Zuk set, a Yama void flare).
   *
   * Owns the engine-side invariants: inserting into the actor map and seeding movement history
   * at the current tick. THROWS on a duplicate id, which a bare `Map.set` would instead silently
   * replace while pending hits and attack cooldowns still referenced it.
   *
   * Timing: the NPC band walks the roster live in `processingOrder`, so an NPC spawned during it (by an
   * earlier NPC's hits, movement or action) takes its turn that same tick, after everyone registered
   * before it. One spawned in `completeNpcBand`, `processPostTick` or a command waits for the next tick.
   * Either way, targeting sees it at once.
   * The encounter still owns everything encounter-shaped: actor construction, id allocation,
   * `spawnTick`/`despawnTick`, initial target and cooldown, and its own spawn events.
   */
  spawnNpc: (actor: NpcActor) => void;
  /**
   * Remove an actor outright with NO death: it vanishes, matching OSRS `del`.
   *
   * Does not mark it dead, emit `actor_died`, play a death animation, or invoke
   * `onNpcDefeated` — the renderer distinguishes a missing actor (vanish) from `alive: false`
   * (death clip). Pending hits are deliberately left in the queue: they are dropped at their
   * impact tick when either actor is absent, so no damage lands either way, and leaving them
   * preserves the queue's existing resolution order.
   */
  despawnNpc: (npcId: ActorId) => void;
  /**
   * Deliver an NPC-sourced hit from outside its attacker's own action (a structure collapsing on
   * whatever stands beside it). No attack event; the hit joins the target's hit queue and lands at
   * `launch + impactDelayTicks` on the target's own turn: this tick if that turn is still to come,
   * otherwise the next. The attacker must be registered and alive.
   */
  queueNpcHit?: (attack: NpcAttackRequest) => void;
  /**
   * Resolve a committed NPC hit during a hazard or post-turn mechanic. Uses the
   * shared combat rules with the current HP and prayer, without starting another attack or
   * deferring the impact to the player's turn.
   */
  applyNpcImpact?: (attack: ImmediateNpcImpact) => void;
  /** Read the combat stream when the encounter calculates an NPC hit outside its normal turn. */
  rollCombat?: () => number;
  /** Tick-local player inputs the encounter may react to (parry clicks, etc.). */
  inputs?: EncounterInputState;
  /** NPC movements applied so far this tick: empty in resolveHazards, complete by `completeNpcBand`. */
  npcMovements?: ReadonlyMap<string, NpcMovementInfo>;
  /** Force a protection-prayer change through the engine (e.g. a parry fail drops the overhead). */
  setProtectionPrayer?: (prayer: PrayerType | null) => void;
  /** Refuse protection-prayer activation before `untilTick` (exclusive); never shortens a lockout. */
  disableProtectionPrayersUntil?: (untilTick: number) => void;
  /**
   * Place the player on `position`, facing `facing` (OSRS angle), as a scripted teleport. Like the
   * game's forced-move primitive (RSMod `PathingEntityCommon.telemove` aborts the route and clears
   * the interaction), it ends the queued walk and the interaction: the player takes no step toward
   * this tick's walk target and `didLastTickDiscardWalkTarget` reports it, so the caller drops it;
   * a fresh click next tick walks again. The renderer snaps rather than slides. Inputs already
   * processed this tick, timers, prayers, the inventory and pending hits are untouched, and it
   * does not lock the player's actions. Call it before the player band (an NPC-band hook) so this
   * tick's player turn starts from the new tile. From `onTickStart` it comes before the tick's input too.
   *
   * With `keepInteraction` the attack target and an NPC interaction stay: the player takes no step this
   * tick, but an attack that is ready and in range from the new tile fires on it (unlike
   * {@link forceMovePlayer}, which holds it a tick). A pending item pickup still ends, with the walk.
   */
  teleportPlayer: (position: Coordinate, facing: number, options?: { readonly keepInteraction?: true }) => void;
  /**
   * Shove the player onto `position` as a forced move (the game's `exactmove`): the true tile and
   * collision flags change at once, the facing does not, and the renderer glides the player there
   * over the next tick on the standing pose, playing `sequenceId` if given. Unlike
   * {@link teleportPlayer} the interaction survives: the attack target and an NPC interaction stay,
   * so an attack due this tick fires on the next one without a new click (a melee attacker walks
   * back into range first). Instead the player's own turn this tick is held: no step, no attack.
   * The queued walk ends as a teleport's does (`didLastTickDiscardWalkTarget`), taking a pending
   * item pickup with it; inputs already processed this tick, timers, prayers and pending hits are
   * untouched, and the next tick the player acts as usual. Call it before the player band (a hazard
   * or an NPC-band hook): after it, this tick's turn has already been taken. `stumble` slides them in
   * the walk pose instead and lets an attack playing keep its animation ({@link PlayerForcedMove}).
   */
  forceMovePlayer: (position: Coordinate, options?: { readonly sequenceId?: number; readonly stumble?: true }) => void;
  /**
   * Walk the player straight onto `position`, one or two tiles away, as a scripted step through tiles
   * they could not path across: an ordinary movement in every way (path, facing, collision flags,
   * history, `movement` event) except that it is one walked step whatever its length. The true tile
   * changes at once and the renderer walks there at walking pace, about two ticks for two tiles, so
   * bind the player's movement if they should not set off again before it is drawn. The queued walk
   * ends as a teleport's does (`didLastTickDiscardWalkTarget`), taking a pending item pickup with it.
   * Call it after the player's own step (`onLocInteraction`, `processPostTick`) and only on a tick
   * they took none: it replaces that tick's movement rather than adding to it.
   */
  walkPlayerTo: (position: Coordinate) => void;
  /**
   * Drain `points` prayer points at once, to no less than 0 (ignored under Infinite Prayer). Emptying
   * them switches every prayer off, as running out does.
   */
  drainPlayerPrayer: (points: number) => void;
  /**
   * The encounter's run state has changed its `getEngineRules()` (a modifier took effect): the engine
   * re-reads them, applying a changed `playerMaxHpReduction` from base max HP without healing.
   */
  refreshEngineRules?: () => void;
  /**
   * Lock the player's actions until `unlockTick`, the first tick that accepts input again (absolute,
   * as {@link disableProtectionPrayersUntil}). Throws a RangeError unless it is a safe integer; one
   * at or before the current tick has already expired and does nothing. Otherwise the single lock
   * deadline extends (never shortens) and the interaction ends at once: the attack intent and any
   * pending pickup are cancelled and this tick's walk target is discarded
   * (`didLastTickDiscardWalkTarget`). Called at tick T, it means:
   *
   * - before input (`onTickStart`): T's queued inputs are dropped and the player takes no step;
   * - after input, before movement (an NPC-band hook, or `onPlayerDamageTaken` for a combat hit or
   *   a `resolveHazards` hazard): what the input already did (a prayer, a gear swap) stays, and the
   *   player takes no step;
   * - after movement (`processPostTick`, or `onPlayerDamageTaken` for its environmental damage):
   *   the step, its run energy and an attack already launched stand; only the walk target is
   *   reported discarded.
   *
   * Every later tick before `unlockTick` drops its queued inputs and takes no step. Timers, pending
   * hits and every NPC keep running. This is an action lock, stricter than the game's `p_delay`,
   * which only rejects NEW move clicks (RSMod `MoveGameClickHandler`) and lets a route accepted
   * earlier continue; this also ends a walk in progress.
   */
  lockPlayerActionsUntil: (unlockTick: number) => void;
  /**
   * Bind the player's movement until `unbindTick`, the first tick the player may step again (a
   * freeze; /w/Freeze). Validated and extended like {@link lockPlayerActionsUntil}. Each tick before
   * it whose player step is still to come takes no step and discards its walk target
   * (`didLastTickDiscardWalkTarget`), so a walk in progress ends and a tile clicked while bound is
   * dropped rather than walked to once the bind ends. That drop is the simulator's policy: the
   * Freeze article does not say whether the game keeps the click. Only movement is restricted: the
   * attack intent stays, so a target in range is still attacked (one out of range is walked to once
   * the bind ends), and inputs such as prayers and the inventory still apply.
   */
  bindPlayerMovementUntil: (unbindTick: number) => void;
  /**
   * Ends a movement bind early ({@link bindPlayerMovementUntil}): the player may step again from the
   * next tick, whichever band calls it, so the current tick's step is held either way. Pass the
   * current tick as `fromTick`, from a band before the player's step, to let them step on it too.
   */
  releasePlayerMovementBind: (fromTick?: number) => void;
  /**
   * Turn the item in inventory slot `slotIndex` into `withId` (a watering can's next dose down, an
   * emptied vial, an item that starts to glow), as a consumable's `replace` policy does. An empty slot is left as it is.
   */
  replacePlayerInventoryItem: (slotIndex: number, withId: number) => void;
  /**
   * Every player character in the fight: the user's first, whatever its state, then each simulated partner alive
   * when the context was made, in slot order. `playerPos`, `inputs` and the player operations above are
   * the first one's. An encounter that declares {@link Encounter.maxPartners} reads this for anything
   * that can happen to any of them.
   */
  party: readonly EncounterPartyMember[];
}

/** One player character as an encounter's hooks see and move it. Each operation is the {@link EncounterContext} one named beside it. */
export interface EncounterPartyMember {
  readonly id: ActorId;
  /** What another player's chat calls it: the name over its head. */
  readonly name: string;
  /** Live, so a death or a hit earlier in the band already shows. */
  readonly actor: Readonly<PlayerActor>;
  /** Where the band's checks see it, as {@link EncounterContext.playerPos} is for the user. */
  readonly position: Coordinate;
  /** The clicks it made this tick (`inputs`). */
  readonly inputs: EncounterInputState;
  /**
   * The stream for rolls about this character alone, such as whether an attack on it lands
   * (`rollCombat`). A partner has its own, so nothing rolled for it moves the user's fight.
   */
  readonly rollCombat: () => number;
  /** `setProtectionPrayer` */
  readonly setProtectionPrayer: (prayer: PrayerType | null) => void;
  /** `disableProtectionPrayersUntil` */
  readonly disableProtectionPrayersUntil: (untilTick: number) => void;
  /** The hitpoints a Phoenix necklace healed it from on `tick`, for a hit worked out on that tick; undefined if none did. */
  readonly hpBeforeNecklace: (tick: number) => number | undefined;
  /** `teleportPlayer` */
  readonly teleport: EncounterContext['teleportPlayer'];
  /** `forceMovePlayer` */
  readonly forceMove: EncounterContext['forceMovePlayer'];
  /** `walkPlayerTo` */
  readonly walkTo: EncounterContext['walkPlayerTo'];
  /** `drainPlayerPrayer` */
  readonly drainPrayer: EncounterContext['drainPlayerPrayer'];
  /** `lockPlayerActionsUntil` */
  readonly lockActionsUntil: EncounterContext['lockPlayerActionsUntil'];
  /** `bindPlayerMovementUntil` */
  readonly bindMovementUntil: EncounterContext['bindPlayerMovementUntil'];
  /** `releasePlayerMovementBind` */
  readonly releaseMovementBind: EncounterContext['releasePlayerMovementBind'];
  /** `replacePlayerInventoryItem` */
  readonly replaceInventoryItem: EncounterContext['replacePlayerInventoryItem'];
}

/**
 * What `Encounter.configureRunStart` may do to the unstarted world (tick 0 only): add or remove the
 * actors its run setup opens with, and put the player on that setup's start tile. Actors added here
 * are registered exactly as `createNpcs` ones are; removed ones vanish without an event, because
 * nothing has happened to them yet.
 */
export interface EncounterRunStartContext {
  readonly world: Readonly<WorldState>;
  readonly spawnNpc: (actor: NpcActor) => void;
  readonly despawnNpc: (npcId: ActorId) => void;
  /** Moves the player (and the run's recorded start) to `position`, as if the run had opened there. */
  readonly placePlayer: (position: Coordinate) => void;
}

export type EncounterCommandContext = Pick<
  EncounterContext,
  'playerPos' | 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'
> &
  Partial<Pick<EncounterContext, 'releasePlayerMovementBind'>> & {
    /**
     * Drops everything the player has aimed at any NPC, for a command that replaces the fight with
     * actors that may reuse earlier ids (a practice phase jump): the attack in progress, the
     * remembered last target the HUD reads, attack clicks still buffered for this tick's input band,
     * and every thrall's memory of the player's target. The attack cooldown, special attack energy
     * and every other input stand.
     */
    readonly resetPlayerHostileTargets?: () => void;
    /**
     * Drops what the simulated partners do on the next tick, for a phase jump: they choose it from the
     * tick they last saw, which was the fight the jump replaces. What they were already doing goes on.
     */
    readonly dropPartnerInputs?: () => void;
  };

export type EncounterCompletionOwnership = 'encounter-owned' | 'external-owned';

export interface EncounterNpcDefeat {
  readonly npcId: ActorId;
  readonly tick: number;
}

export type EncounterPlayerAttackInfo = Readonly<
  Pick<
    DamageAppliedInfo,
    'tick' | 'sourceId' | 'targetId' | 'attackType' | 'baseDamage' | 'effectiveDamage' | 'hpBefore' | 'hpAfter'
  > & {
    /** Set when the hit is the player's thrall's, credited to the player; `sourceId` is then the thrall. */
    via?: 'thrall';
  }
>;

export interface EncounterPlayerAttackContext {
  readonly world: Readonly<WorldState>;
  readonly tickEvents: TickEvents;
  /**
   * Actor lifecycle, same semantics as on {@link EncounterContext}. An encounter may spawn or
   * remove actors in direct response to a player hit — Zuk's Jad HP threshold spawns its
   * Yt-HurKot the moment the landing hit crosses half health — so these hooks need them too.
   */
  readonly spawnNpc: EncounterContext['spawnNpc'];
  readonly despawnNpc: EncounterContext['despawnNpc'];
  /**
   * Lets the player attack again on the next tick, discarding whatever attack delay is left — the weapon's own
   * cooldown, including that of the attack this hook is running for. Called from `onPlayerAttackStarted` it wins
   * over that attack's delay, because the engine writes the delay before the attack starts: a reset on tick T
   * makes tick T + 1 the player's next attack tick. Calling it again the same tick changes nothing. It never delays
   * an attack, and it does not affect the target-specific pause of {@link EncounterPlayerAttackResolvedContext}.
   */
  readonly resetPlayerAttackDelay: () => void;
}

export interface EncounterPlayerAttackStartedContext extends EncounterPlayerAttackContext {
  /**
   * The player's own attack this hook is running for adds no attack delay. The next attack comes when it would have
   * had this one not been made (the delay still running from an earlier attack runs on), and no sooner than next
   * tick. A thrall's launch has no delay, so for one it does nothing.
   */
  readonly waivePlayerAttackDelay: () => void;
}

export interface EncounterPlayerAttackResolvedContext extends EncounterPlayerAttackContext {
  /** Request an engine-owned target-specific pause through an absolute resume tick. */
  readonly pausePlayerAutoAttack: (targetId: ActorId, resumeTick: number) => void;
}

/**
 * A player attack as `playerDamageRoll`, `playerAttackAlwaysAccurate` and `playerAttackIgnoresDelay` see it: the
 * style it is delivered in, its target and its spell.
 */
export interface EncounterPlayerAttackRef {
  readonly style: DamageType;
  readonly targetId: ActorId;
  /**
   * The spell cast, by its catalog name (`getSpellCastInfo`); absent for any other attack, and always for
   * `playerAttackIgnoresDelay`, which is asked before the spell is resolved.
   */
  readonly spellId?: string;
}

export interface EncounterPlayerAttackStartedInfo {
  readonly tick: number;
  readonly sourceId: ActorId;
  readonly targetId: ActorId;
  readonly attackType: DamageType;
  readonly attackKind: AttackKind;
  /**
   * Launch-time facts about the primary hit: whether it passed accuracy (false on a miss or splash)
   * and its rolled damage, before any damage multiplier. Neither reflects what happens at impact
   * (`resolveTargetHitDamage`), nor launch heals or Blood fury.
   */
  readonly accurate: boolean;
  readonly rolledDamage: number;
  /** See {@link EncounterPlayerAttackHitRoll.dealsDamageOnMiss}. */
  readonly dealsDamageOnMiss?: true;
  /**
   * The attack's later hits on this same target, in landing order, with the launch-time meaning of
   * `accurate` and `rolledDamage` above: a Scythe of vitur's second and third hits, the later splats of a
   * claw special, a second hit that rolls its own accuracy. Absent for a single hit. Other targets' hits
   * (a Burst, a Sweep) are not here. It is still one launch: an encounter that counts attacks counts it once.
   */
  readonly additionalHits?: readonly EncounterPlayerAttackHitRoll[];
  /** The spell cast, by its catalog name, when the attack is one. */
  readonly spellId?: string;
  /**
   * The primary hit's launch rolls gave it a poison effect (a Smoke spell's chance, a poisoned
   * weapon's, the blowpipe's venom, an emerald bolt's effect), which it applies on landing if it deals damage and the
   * target can be poisoned.
   */
  readonly carriesPoison?: true;
  /** See {@link EncounterPlayerAttackInfo.via}. */
  readonly via?: 'thrall';
}

/** One more hit of a launch on its target; see {@link EncounterPlayerAttackStartedInfo.additionalHits}. */
export interface EncounterPlayerAttackHitRoll {
  readonly attackType: DamageType;
  readonly accurate: boolean;
  readonly rolledDamage: number;
  /** The hit missed, but deals `rolledDamage` anyway: an opal or pearl bolt's bonus. */
  readonly dealsDamageOnMiss?: true;
}

export interface NpcAttackRequest {
  readonly attackerId: ActorId;
  readonly targetId: ActorId;
  /** Everyone else the attack is at, for its `attack_started`; their hits are requests of their own (`asOneNpcAttack`). */
  readonly alsoTargetIds?: readonly ActorId[];
  readonly style: DamageType;
  readonly attackKind: AttackKind;
  readonly rolledDamage: DamageValue;
  readonly accuracySucceeded: boolean;
  readonly impactDelayTicks: number;
  readonly applyPoison?: number;
  readonly prayerReduction?: PrayerReduction;
  /** Boost an ACCURATE roll, before prayer mitigation. See {@link AttackResolution.damageBonusPercent}. */
  readonly damageBonusPercent?: number;
  readonly damageCap?: AttackResolution['damageCap'];
  readonly isContinuation?: boolean;
  /**
   * Whether the hit still lands if this NPC dies or is removed before impact. Every producer
   * classifies its attacks explicitly; see {@link SourceDeathPolicy}.
   */
  readonly sourceDeathPolicy: SourceDeathPolicy;
  /**
   * When the protection-prayer check runs. Defaults to `'launch'`, which is OSRS
   * behavior for essentially every NPC: accuracy and prayer are both decided on the
   * tick the NPC attacks, and the projectile flight is only a visual delay. Use
   * `{ afterLaunchTicks: n }` for an attack whose animation precedes its release by `n`
   * ticks (JalTok-Jad), and `'impact'` or `'impact-start'` (before that tick's clicks) only for a mechanic
   * that genuinely resolves late.
   */
  readonly prayerCheckAt?: PrayerCheckTiming;
  /** The actor the hit counts as dealt by: `'player'` for the player's thrall. See {@link AttackResolution.creditedToId}. */
  readonly creditedToId?: ActorId;
  /** The mean damage of a credited hit, for the HUD's expected rate (`DamageHistoryEntry.expectedHit`). */
  readonly expectedHit?: number;
  /** The credited attack's own timing, for that rate (`DamageHistoryEntry.attackCycle`). */
  readonly attackCycle?: AttackCycle;
  /** See {@link AttackResolution.splashesOnMiss}. */
  readonly splashesOnMiss?: true;
  /** See {@link AttackResolution.notReturnable}. */
  readonly notReturnable?: true;
  /** See {@link AttackResolution.defenceKind}. */
  readonly defenceKind?: AttackKind;
}

export type ImmediateNpcImpact = Omit<NpcAttackRequest, 'impactDelayTicks'> & Pick<AttackResolution, 'hitsplatType'>;

export interface EnvironmentalDamage {
  baseDamage: DamageValue;
  attackType: DamageType;
  source: FailCondition;
  /**
   * The player character it is for. Absent, the user's, which only a fight without simulated partners allows:
   * with one in it the engine throws, so no hazard can fall on the wrong character unnoticed.
   */
  targetId?: ActorId;
  /** Chance for a hit on an eligible tile. Omit for damage that bypasses defence. */
  accuracy?: number;
  prayerReduction?: PrayerReduction;
  playerPosition?: Coordinate;
  /** Ordinary poison/venom severity, applied through the engine's existing immunity/timer policy. */
  applyPoison?: number;
  /**
   * The splat a damaging hit shows instead of the red one (Duke's bile pools show a poison splat,
   * Vardorvis' bleed its bleed splat, the Doom's acid blood a venom splat). Presentation only: the hit is
   * still a direct hit, not a poison pulse, so Redemption and the encounter's `onPlayerDamageTaken` treat it
   * like any other. A zero still shows a block. The hit sound follows the splat's type (a bleed splat is
   * silent).
   */
  hitsplatType?: 'poison' | 'venom' | 'bleed';
  /**
   * The hit switches protection prayers off and refuses them until this many ticks after it lands
   * ("You've been injured and can't use protection prayers!"). Captures of other bosses show the
   * prayer dropping on the hit tick, with the lockout length set per attack.
   */
  disablesProtectionPrayersForTicks?: number;
  /** The overhead the hit is checked against, for a hit decided earlier in the tick than it lands (returned from `processPostTick`), so a prayer dropped in between does not count. Omitted, the hit meets the overhead the player has as it lands. */
  checkedPrayer?: PrayerType | null;
  /**
   * The NPC whose own hit this is, which decides whether it can be returned (`CombatSystem.queueRecoil`).
   * Set it when an NPC strikes the player: an attack aimed at them or a blow of its body (Zulrah's tail
   * slam, a Bee Swarm's sting, Verzik's bounce). Leave it out for a hazard, which hurts whoever stands in
   * it whoever made it (Yama's fire across the floor, pools, falling rocks): a hazard neither spends
   * Vengeance nor recoils. An `NpcAttackRequest` always has an attacker, and opts out with `notReturnable`.
   * An NPC immune to recoil says so itself (`NpcActor.immuneToRecoil`).
   */
  dealtById?: ActorId;
  /**
   * The defence bonus the hit meets, for an NPC's own melee attack that its encounter lands itself. The Elysian and
   * the full Justiciar set then reduce it as they do an `NpcAttackRequest` (`wornDamageReduction.ts`). Leave it out
   * for a hazard, and for an attack whose stab, slash or crush nothing states.
   */
  defenceKind?: AttackKind;
  /**
   * The player's HP when this hit was calculated, for a hit committed on an earlier tick than it lands:
   * the damage, after protection-prayer mitigation, is capped to it, so healing in between can survive
   * it (tick eating, docs/architecture/tick-eating.md). Absent, environmental damage is uncapped. Set it
   * only where the hazard is known or decided to commit its damage early (Olm's portal).
   */
  hpAtCalculation?: number;
}

export interface EncounterTickResult {
  npcAttacks?: NpcAttackRequest[];
  environmentalDamages: EnvironmentalDamage[];
}

export interface EncounterCommandResult {
  readonly gameEvents?: readonly EmittableGameEvent[];
}

export interface MechanicsToggleInfo {
  key: string;
  label: string;
  /** The group title in the narrow Mobile Practice picker; desktop keeps the full label. */
  compactLabel?: string;
  /**
   * Where the configurer files this toggle. `player` is for things about the ACCOUNT rather than
   * the fight — permanent unlocks the player either has or has not earned — which belong beside
   * their stats rather than in a list of the boss's mechanics. `aid` is for practice conveniences
   * and cheats, which the settings UI groups together below the boss's real mechanics; without it
   * they are indistinguishable from the fight behavior a player came here to switch off, and
   * position alone cannot express it because the shared globals splice in around every encounter's
   * own list. `party` belongs beside the simulated partners, only when at least one is selected.
   * With `setup: true` it still goes there in the configurer, but leads with Fight Setup in
   * Practice, subject to `visibleInPractice` for the running fight. Defaults to `mechanics`.
   */
  group?: 'mechanics' | 'aid' | 'player' | 'party';
  /**
   * Keep this control with the essential setup choices rather than the separate practice aid group.
   * In-fight visibility is unchanged. Player-group controls stay beside combat stats.
   */
  setup?: boolean;
  /**
   * Render a segmented picker over these values instead of a checkbox, storing the chosen
   * `value` string under `key`. Present only for settings with more than two meaningful
   * states — a boolean pair belongs in a checkbox, which is one click rather than two.
   */
  choices?: readonly MechanicsChoice[];
  /**
   * Show ordered choices as stops on a slider instead of segments. An unreadable saved value
   * shows the encounter's fallback, which need not be the first stop.
   */
  choiceSlider?: { fallback: string };
  /**
   * Disable this control when its parent is off and appears in the same settings list.
   * Separate setup pickers stay editable for preselection without changing their parent.
   */
  dependsOn?: string;
  /**
   * Explanation, reachable from a marker beside the label. Keep it behind the marker rather than
   * rendering it inline as a caption: this list has to fit the Practice pane (150px at its
   * narrowest), where a caption per row is both the largest and the least read text on the surface.
   *
   * Segments color a run of it, for words the game itself shows in that color; the hint reads as
   * their plain concatenation.
   */
  info?: string | readonly MechanicsInfoSegment[];
  /**
   * When this control takes effect, for one that is live now but whose moment comes later: in the
   * run (TzKal-Zuk's choices on an Inferno run that starts at wave 1), or in the next one (a setup
   * choice changed since the run opened). A few words at most, shown as the row's own trailing note;
   * return null once it applies and the row shows nothing.
   *
   * The control stays enabled either way. This is for settings that are DEFERRED, never for ones
   * that cannot apply — those belong disabled, with the reason beside them.
   *
   * The encounter owns both the rule and the words, so no generic component has to know which
   * boss a control belongs to; the settings UI only decides where the note sits.
   */
  appliesLater?: (context: MechanicsToggleContext) => string | null;
  /** Practice-only visibility, owned by the encounter. Hiding never changes the saved value. */
  visibleInPractice?: (context: MechanicsToggleContext) => boolean;
  /**
   * A named group of its own, for controls that belong to one part of the fight rather than to
   * the fight as a whole: TzKal-Zuk's on an Inferno run. The configurer and Practice list a
   * section after the boss's mechanics and before the aids, under this heading, whatever its
   * members' `setup` and `group` say. A deferral every member shares is stated once at the head
   * rather than on each row.
   */
  section?: string;
}

/** What a toggle's own rules may read about the run around it. */
export interface MechanicsToggleContext {
  /**
   * The editable (saved) settings: what the next run starts from, which may not have been applied
   * to the run in progress. Read it for choices and deferral notes, not for what the run is doing.
   */
  readonly config: Readonly<Partial<MechanicsConfig>>;
  /** The stage a run in progress is on, where the encounter publishes one. Absent before a run. */
  readonly stage?: number;
  /** The run's own published state, for rules about what it is doing. Absent before a fight. */
  readonly encounterSnapshot?: EncounterSnapshot;
}

export interface MechanicsInfoSegment {
  readonly text: string;
  readonly color?: string;
}

/**
 * Drawing the settings UI puts beside a choice's label. Encounters are plain TypeScript
 * and cannot carry the markup, so they name the drawing and the component owns it.
 */
export type MechanicsChoiceIcon = 'fireball-line-vertical' | 'fireball-line-horizontal' | 'left' | 'right';

export interface MechanicsChoice {
  value: string;
  /** Visible and accessible name; the optional drawing supplements it. */
  label: string;
  icon?: MechanicsChoiceIcon;
}

/**
 * `practice` actions change the fight (spawn, clear, reset); `inspection` actions only stage a
 * visual for looking at. The Mobile Practice tab lists inspection actions after practice ones, by
 * this field, never by label. Defaults to `practice`.
 */
export type DebugActionPurpose = 'practice' | 'inspection';

export interface DebugActionInfo {
  readonly command: EncounterCommand;
  readonly label: string;
  readonly purpose?: DebugActionPurpose;
  /** Restricts the Actions palette and Mobile Practice's action list, not the command route. */
  readonly visibleInPractice?: (context: MechanicsToggleContext) => boolean;
}

/**
 * `hp` is the exact HP the boss is set to when the preset is chosen.
 */
export interface BossHpPreset {
  label: string;
  hp: number;
  /** Optional tooltip spelling out what choosing this preset does (e.g. what it spawns). */
  hint?: string;
  /**
   * The encounter's own id for the phase this preset enters, for encounters whose phases share a
   * boss HP (Great Olm's head is full in every phase before its last), so HP alone cannot name the
   * phase. Passed to {@link Encounter.enterBossHpPhase} and recorded with the preset; leave it out
   * when the HP identifies the phase, as it then never appears in a recorded input.
   */
  phase?: string;
}

/** Applies a {@link BossHpPreset}: its HP, and its `phase` when it has one. */
export type ApplyBossHpPreset = (hp: number, phase?: string) => void;

export interface DebugFlagInfo {
  key: string;
  label: string;
}

/**
 * A run setup an encounter keeps in the address beside its route path (`/<encounter-slug>/?<param>=<value>`): written from the saved setup while the encounter is the route, and read back when the address opens it (`src/encounters/routeQuery.ts`). It need not carry the whole setup: what it leaves out, the start included, stays as saved.
 */
export interface EncounterRouteQueryCodec {
  /** Every parameter name it reads or writes. */
  readonly params: readonly string[];
  /** The mechanics `search` asks for; null leaves the saved setup in charge. A bad value falls back to a valid one, and it never throws. */
  readonly read: (search: URLSearchParams) => Partial<MechanicsConfig> | null;
  /** The raw query, without `?`, for the saved `mechanics`; '' for the default setup, so the plain route stays plain. */
  readonly write: (mechanics: Readonly<Partial<MechanicsConfig>>) => string;
}

/**
 * The static control surface of one encounter kind: everything the settings UI, Practice and
 * debug overlay render for it. Lives on the manifest (`encounters/modules.ts`), keyed per
 * kind including variants, so the UI never instantiates a fight to draw a settings list.
 * `defaultMechanicsConfig` also backs the live `Encounter.getDefaultMechanicsConfig` —
 * implementations must delegate to the same builder, and `encounterModules.test.ts` fails
 * on drift between the two.
 */
export interface EncounterControls {
  readonly defaultMechanicsConfig: Readonly<Partial<MechanicsConfig>>;
  readonly mechanicsToggles: readonly MechanicsToggleInfo[];
  readonly debugActions: readonly DebugActionInfo[];
  readonly bossHpPresets?: readonly BossHpPreset[];
  readonly debugFlags?: readonly DebugFlagInfo[];
  readonly routeQuery?: EncounterRouteQueryCodec;
  /**
   * The largest raid scale the fight can be set to (`src/encounters/raidScale.ts`), at least as many as can be in it.
   * Declaring it offers the choice in the setup; absent, the encounter has no raid scale.
   */
  readonly maxRaidScale?: number;
  /** What the setup says beside the raid scale, where a larger one does not always mean a tougher fight. */
  readonly raidScaleHint?: string;
}

/** A fresh run an encounter offers in answer to one of its practice commands. */
export interface EncounterPracticeRestart {
  /**
   * The encounter seeds the restarted run opens with, chosen by the encounter (the Inferno's Retry:
   * this run's layout seed under a fresh attempt seed); omitted, the restart draws new ones. They are
   * the run's recorded seeds, so its replay rebuilds it exactly.
   */
  readonly encounterSeeds?: Readonly<Record<string, unknown>>;
  /**
   * Mechanics for the restarted run alone (e.g. a checkpoint's start wave), over the player's own.
   * Never saved: the recording keeps them, but the next plain restart uses the player's setup again.
   */
  readonly runMechanics: Readonly<Partial<MechanicsConfig>>;
  /**
   * Where the restarted run opens instead of the encounter's default start for its setup (e.g. the
   * tile the player restarted from). The engine records it as the run's start, so a replay opens there.
   */
  readonly startPosition?: Coordinate;
}

/** What a restart may read from the run it replaces. */
export interface EncounterRestartContext {
  /** The player's tile when the restart was asked for. */
  readonly playerPos: Coordinate;
}

export type { EncounterSnapshot, EncounterSnapshotContext } from './snapshot';
export type { EncounterVariant } from './variantTypes';

/** A run's landing intro: the player's opening facing and animation, before tick 0 runs. */
export interface EncounterIntroConfig {
  readonly facingAngle: number;
  readonly animationSeqId: number;
  /**
   * A game message for the landing, shown on the run's first tick: tick-0 events are never recorded,
   * so the chat, which reads the recording, would not show it any earlier.
   */
  readonly message?: string;
}

export interface Encounter {
  readonly kind: string;
  /**
   * The most simulated partners the fight can hold beside the user's character. Declaring it promises that its
   * hooks and rules work for every member of {@link EncounterContext.party}: hazards name their target
   * ({@link EnvironmentalDamage.targetId}), attacks choose one, and a rule reads `ctx.player` as the
   * character it is asked about. Absent, the encounter is solo and the engine refuses a partner.
   */
  readonly maxPartners?: number;

  /** Where a fresh run opens, for the run setup in `mechanics` (an encounter may start stages apart). */
  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate;

  /**
   * The landing intro a fresh run with the setup in `mechanics` opens with, when the run enables
   * intros. When present, the engine applies facingAngle before the first tick and emits an
   * intro_started event with the animationSeqId. Read again on a tick-zero setup edit, which can
   * drop the run's intro (its message and facing) but never starts one (`SimulationEngine.reopenIntro`).
   */
  getIntroConfig(mechanics: Readonly<Partial<MechanicsConfig>>): EncounterIntroConfig | null;

  /**
   * The facing a fresh run with the setup in `mechanics` opens with when no landing intro sets one.
   * Omit, or answer undefined, for north (1024). Read again on a tick-zero setup edit.
   */
  getDefaultPlayerFacing?(mechanics: Readonly<Partial<MechanicsConfig>>): number | undefined;

  createNpcs(playerStart: Coordinate): NpcActor[];
  /**
   * The inventory a run is given, with what the fight cannot be played without. Asked whenever a loadout is
   * installed, a recorded one included, so it must be pure and leave an inventory it has already prepared as it is.
   */
  prepareInventory?(inventory: Inventory): Inventory;
  /**
   * Applies the run setup. Called while the world is built (before `createNpcs`, so that can open
   * the configured setup) and again on every tick-zero mechanics edit; `ctx` lets an edit that
   * changes the opening actors or start tile rebuild them. Must not advance time or randomness.
   */
  configureRunStart?(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void;
  /**
   * The mechanics `configureRunStart` reads as the run's setup (a start wave, the shield's first side)
   * rather than as policy. A reconstructed run keeps its recorded values for these
   * (`SimulationEngine.keepRunStartSetup`), so a viewer's own setup cannot reconfigure its start.
   */
  readonly runStartMechanicsKeys?: readonly string[];
  /**
   * The run's modifier selection as it stands: the one it was built with (its `modifiers` option),
   * or what a tick-zero setup edit made it (a Fortis Colosseum start wave's default). Picks a run
   * takes as it goes are not part of it. Omit where the built selection never changes.
   */
  getConfiguredModifiers?(): EncounterModifierSelection;
  getNpcDefinitions?(): NpcDefinitionCollection;
  reset(seeds?: Record<string, unknown>): void;
  getSeeds(): Record<string, unknown>;

  /**
   * Resolve hazards at start of tick, BEFORE player movement.
   * Checks use the player's pre-movement position (where they stood at end of last tick).
   */
  resolveHazards(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[];

  /*
   * The NPC band (`docs/architecture/npc-hit-queue-and-death.md`, section 2). After retaliation the
   * engine calls `prepareNpcBand` once, then runs each registered NPC's whole turn in
   * `processingOrder` — its incoming hits and timers (engine-owned), then, if it may still act,
   * `moveNpc`, `resolveNpcLocalEffects` and `processNpcTick` — and finally `completeNpcBand` once.
   * Every hook receives the start-of-tick player coordinate. Per-NPC work belongs in the per-actor
   * hooks. The band hooks hold encounter-wide work, plus the owner-sequenced turn an immediate boss
   * keeps by approval (Sol's attacks, beams and phases in `completeNpcBand`); they never repeat work a
   * per-actor hook does for the same NPC.
   *
   * Only movement defaults to the definition (`moveNpc` falls back to its `move`). Local effects and
   * actions run only where the encounter forwards them, because Sol and Yama already run some from
   * their own sequence (`completeNpcBand`, `resolveHazards`); a default would run those twice.
   */

  /** Encounter-wide work before any NPC's turn this tick (toggles, schedules that read no NPC damage). */
  prepareNpcBand?(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): void;
  /**
   * First thing in each NPC's turn, in `processingOrder`: remove `actor` (`ctx.despawnNpc`) if its
   * removal is due. Removal is part of the removed NPC's own turn, so its tiles stay occupied for every
   * NPC whose turn came earlier this tick and are free for every later one (Inferno 1-68: Q t4119 and
   * Q t4180 corpses still block the lower-index mager, which moves the next tick; P t7687 a
   * higher-index bat enters a corpse's tiles on its removal tick). A removed NPC takes no turn.
   */
  removeNpcIfDue?(actor: NpcActor, ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): void;
  /**
   * This NPC's step for its turn; every request must be for `actor`. Applied by the engine as it is
   * yielded. Defaults to the actor's definition `move`.
   */
  moveNpc?(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): Iterable<NpcMovementRequest>;
  /** This NPC's local effects after it moves; returned damage is applied at once. */
  resolveNpcLocalEffects?(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): EnvironmentalDamage[];
  /**
   * This NPC's action. Every returned attack must name `actor` as its attacker. They are committed for this
   * instance through the combat system immediately, before the next NPC's turn (dropped if the hook removed
   * or replaced it), then returned damage is applied.
   */
  processNpcTick?(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): EncounterTickResult;
  /**
   * The kill turn of a `queued` NPC whose death the hit queue promoted to its kill tick
   * (`isNpcKillTurnReleaseDue`): it takes no ordinary turn, so `processNpcTick` is not called. Return only
   * attacks it had already committed to that fall due on this turn (never a new one). Asked once, in its
   * turn slot, before any death-animation release; each is committed as a launch from a dying source
   * (`CombatSystem.processDeathReleaseRequest`, timing `kill-turn`). A pending death keeps its ordinary
   * turn instead and is never asked.
   */
  releaseNpcKillTurn?(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): readonly NpcAttackRequest[];
  /**
   * Encounter-wide work after every NPC's turn and before the player band: it sees every NPC's
   * damage, movement and attacks for the tick. Returned damage is applied at once.
   */
  completeNpcBand?(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[];

  /**
   * Run post-player encounter work after the FIFO pending-hit pass, movement, and autoattack.
   * Receives the final player coordinate; returned damage is applied immediately.
   */
  processPostTick(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[];

  onNpcDefeated?(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void;
  /**
   * Called synchronously when a player attack resolves against an encounter NPC.
   * Target HP and alive state have already been mutated, and `hit_applied` and
   * `hitsplat_spawned` have already been emitted, so a hitsplat this hook emits renders
   * after the one for the hit itself. Immediate attacks invoke this during `processAttack`;
   * delayed attacks invoke it during the pending-hit pass. Both run before `processPostTick`.
   * Player combat-supply state in `ctx.world` is not guaranteed to be consistent
   * between these paths: immediate hits may run before launch-time consumption,
   * while delayed and later same-tick hits run after it. Do not rely on combat-supply
   * state from this hook.
   */
  onPlayerAttackResolved?(info: EncounterPlayerAttackInfo, ctx: EncounterPlayerAttackResolvedContext): void;
  onPlayerAttackStarted?(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackStartedContext): void;

  /**
   * A pure query, asked synchronously at click time. It must NOT queue anything: the caller still
   * routes the accepted input through the engine's normal input-lag + replay-recording path, so
   * that a replay reproduces the click exactly.
   */
  acceptsInput?(input: EncounterInput, ctx: EncounterEngineContext): boolean;
  /**
   * How near the player must be to a claimed NPC interaction's target, asked each tick the
   * interaction is pending: the player stands still while in reach and otherwise walks toward the
   * NPC. Absent, or `undefined` for a target, is cardinal contact ({@link DEFAULT_NPC_INTERACTION_REACH}).
   * Whatever the reach, the player faces the NPC while the interaction is pending and on the tick it
   * resolves, as while attacking it (`SimulationEngine`). `ctx.player` is the character asking.
   */
  getNpcInteractionReach?(targetId: ActorId, ctx: EncounterEngineContext): NpcInteractionReach | undefined;
  /** Resolve a claimed non-combat interaction once `playerId` is in its reach ({@link getNpcInteractionReach}). */
  onNpcInteraction?(input: EncounterNpcInteraction, ctx: EncounterContext, playerId: ActorId): void;
  /**
   * The scenery objects the player can use in this encounter. Static for the encounter's life: the
   * viewport reads it for click targets and menu entries, the engine for routing.
   */
  getLocInteractionTargets?(): readonly EncounterLocInteractionTarget[];
  /** Resolve an object interaction on the tick `playerId` stands on one of its approach tiles. */
  onLocInteraction?(input: EncounterLocInteraction, ctx: EncounterContext, playerId: ActorId): void;

  getSnapshot(ctx: EncounterSnapshotContext): EncounterSnapshot;
  getOutcome(): EncounterOutcome;
  /**
   * The engine merges player-set mechanics over these defaults. Delegate to the same
   * builder that feeds the manifest's {@link EncounterControls} — a hand-rolled copy
   * here drifts from the settings UI, and `encounterModules.test.ts` fails on it.
   */
  getDefaultMechanicsConfig(): Partial<MechanicsConfig>;
  getArenaConfig(): ArenaConfig;
  /**
   * Called whenever the engine installs this encounter's arena (construction, reset, cache resolution)
   * with the config it is about to install; the return value is installed instead. An encounter whose
   * collision changes mid-run (destructible scenery) keeps `base` and reinstalls a refined copy through
   * `setArenaConfig` when that state changes, so a later reinstall from the engine cannot undo it.
   */
  refineArenaConfig?(base: ArenaConfig): ArenaConfig;
  /** Label for NPC-sourced damage in damage history and event logs (e.g. 'YamaAttack'). */
  getNpcDamageSourceLabel(sourceId?: string): string;

  executeCommand?(
    command: EncounterCommand,
    ctx: EncounterCommandContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterCommandResult | undefined;

  /**
   * Practice: answer one of this encounter's commands with a fresh run (tick 0, a fresh loadout)
   * instead of an in-run effect, e.g. retrying the current wave. A pure query asked before the command
   * would be queued; the caller performs the restart. Undefined for every in-run command.
   * `mechanics` is the setup the restarted run applies `runMechanics` over: the player's own, not
   * this run's overrides.
   */
  planPracticeRestart?(
    command: EncounterCommand,
    mechanics: Readonly<Partial<MechanicsConfig>>,
    ctx: EncounterRestartContext,
  ): EncounterPracticeRestart | undefined;

  /**
   * Where a plain restart (Restart fight: a fresh run of the player's own setup, `mechanics`) opens
   * instead of {@link getDefaultPlayerStart}; undefined for the default. A pure query about the run
   * being replaced, asked before the restart; the engine records the answer as the run's start.
   */
  planRestartStart?(
    mechanics: Readonly<Partial<MechanicsConfig>>,
    ctx: EncounterRestartContext,
  ): Coordinate | undefined;

  /**
   * Practice tool: called after the engine directly sets the boss's HP so an
   * encounter that owns HP-driven state can snap that state
   * to match the new HP atomically, instead of cascading through transitions.
   * State only — dragging the health slider must never spawn or remove actors.
   */
  syncBossHp?(hp: number, ctx: Pick<EncounterContext, 'world'>): void;
  /**
   * Practice tool: false while the boss HP slider and presets must do nothing although a boss NPC is
   * still in the world (Great Olm's falling head, kept until its removal but out of the fight). Absent
   * means they always apply.
   */
  acceptsBossHpChange?(): boolean;
  /**
   * Practice tool: called INSTEAD of a plain HP set when the player picks a named
   * preset from the manifest's {@link EncounterControls.bossHpPresets}. A preset is a
   * FIXED phase: the encounter rebuilds that phase's actors from scratch, so picking
   * the same chip twice always lands on the same fight state regardless of what was on
   * the floor beforehand. Omit it and a preset behaves like any other HP set. `phase` is the
   * preset's {@link BossHpPreset.phase}, when it has one.
   */
  enterBossHpPhase?(
    hp: number,
    ctx: Omit<EncounterCommandContext, 'playerPos'> & Pick<EncounterContext, 'replacePlayerInventoryItem'>,
    phase?: string,
  ): void;
  getEngineRules?(): EncounterEngineRules | undefined;
}
