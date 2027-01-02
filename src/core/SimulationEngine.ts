import { isDizanasQuiver } from '../data/dizanasQuiver';
import {
  type EffectOp,
  EMPTY_VIAL_ID,
  getAttackDelayForTrack,
  getItemAction,
  getPrepotEffects,
  ITEM_ACTIONS,
  type ItemActionDef,
  type ItemActionOption,
  type ItemUseRules,
  isHealingEffect,
  isItemForbidden,
  isPrepottable,
  OVERLOAD_SHOCK_SEQ_ID,
  OVERLOAD_SHOCK_SPOTANIM_ID,
} from '../data/itemEffects';
import { applyMonsterStatOverrideToFormulaStats } from '../data/monsterData';
import { hasPrayerRestorationEnhancement, restorePrayerPoints } from '../data/prayerRestoration';
import { getSpellCastInfo } from '../data/spellCatalog';
import {
  CURE_ME_SPELL,
  DEATH_CHARGE_SPELL,
  MARK_OF_DARKNESS_SPELL,
  SPELLBOOK_SWAP_SPELL,
  VENGEANCE_SPELL,
} from '../data/spellRunes';
import { getPulsingEffect } from '../data/toaSupplies';
import { gracefulRegenBonusPercent } from '../data/weightReducingClothing';
import { baseEncounterKind, encounterPartnerVersion, encounterReplayVersion } from '../encounters/catalog';
import type { ObjTypeLoader } from '../rs/config/objtype/ObjTypeLoader';
import { SpotAnimID } from '../rs/config/spotanimtype/SpotAnimID';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import { packHsl } from '../rs/util/ColorUtil';
import { getDefaultAttackStyleIndex, getWeaponCategory, getWeaponCategoryKey } from '../types/attackStyles';
import type { CombatSupplies } from '../types/encounterLoadout';
import { cloneCombatSupplies } from '../types/encounterLoadout';
import type { EquipmentStats } from '../types/equipmentStats';
import {
  computeTotalEquipmentStats,
  computeTotalWeight,
  createEmptyStats as createEmptyEquipmentStats,
  loadItemStats,
} from '../types/equipmentStats';
import type { GroundItem } from '../types/groundItems';
import type { Inventory } from '../types/inventory';
import { addItemToInventory, createEmptyInventory, isStackableItem, removeInventorySlot } from '../types/inventory';
import type { MonsterStatOverride } from '../types/monsterStatOverride';
import { LOCAL_PLAYER_NAME } from '../types/player';
import type {
  CombatTimers,
  CooldownTrackState,
  EffectTimer,
  PlayerStats,
  RunEnergyState,
  SpecialAttackState,
} from '../types/playerState';
import {
  cloneBaseStats,
  clonePlayerStats,
  createDefaultRunEnergy,
  createDefaultStats,
  LIGHTBEARER_ITEM_ID,
  POISON_TICK_INTERVAL,
  PURGING_STAFF_ITEM_ID,
  RESTORABLE_STATS,
  RING_OF_ENDURANCE_ITEM_ID,
  RUN_ENERGY_MAX,
} from '../types/playerState';
import type {
  Coordinate,
  DamageHistoryEntry,
  MechanicsConfig,
  NpcAttackTimer,
  PartnerState,
  PrayerState,
  SimulationEvent,
  SimulationState,
  TickNumber,
} from '../types/simulation';
import {
  createDefaultPrayerState,
  DEFAULT_MECHANICS_CONFIG,
  EventType,
  type FailCondition,
  isPrayerUnlocked,
  mergeMechanicsConfig,
  PLAYER_MECHANICS_TOGGLE_KEYS,
  PRAYER_CATEGORIES,
  PrayerType,
  REDEMPTION_HEAL_FRACTION,
} from '../types/simulation';
import type { SpellbookType } from '../types/spellbook';
import { log } from '../util/Logger';
import type { ActorBase } from './actors/ActorBase';
import type { NpcActor } from './actors/NpcActor';
import type { PlayerActor } from './actors/PlayerActor';
import type { ActorId, DamageType, QueuedDropAction, QueuedEquipmentAction, QueuedItemAction } from './actors/types';
import { resolveAttackResources } from './combat/attackResources';
import type { AttackKind } from './combat/attackTypes';
import {
  type CombatBridge,
  CombatSystem,
  type DamageAppliedInfo,
  type HitBridges,
  type HitParties,
  isPlayerCredited,
  PLAYER_ACTOR_ID,
  type PrayerReduction,
} from './combat/CombatSystem';
import {
  calculatePrayerDamage,
  capToCalculationHp,
  type DamageValue,
  didPrayCorrectly as didPrayCorrectlyShared,
  resolveDamage,
} from './combat/damageCalculation';
import { chebyshevDistanceToRect, isInAttackRange, isUnderNpc } from './combat/distance';
import { advanceNpcRegeneration } from './combat/npcRegeneration';
import { phoenixNecklaceHeal } from './combat/phoenixNecklace';
import { isConflictionAttackEligible } from './combat/player/confliction';
import {
  applyBulwarkBlock,
  bulwarkAttackRefusal,
  isBulwarkBlocking,
  updateBulwarkBlock,
  wearBulwarkBlockIntoFight,
} from './combat/player/dinhsBulwark';
import {
  type FirstPartyPlayerAttackProjectionSummary,
  projectFirstPartyPlayerAttack,
} from './combat/player/firstPartyPlayerAttack';
import { obligatorRangeTiles, obligatorStrip } from './combat/player/obligator';
import {
  processPlayerAutoAttack,
  resolveOrdinaryAutocast,
  resolvePlayerAttackParams,
} from './combat/player/PlayerAutoAttackSystem';
import { playerAttackImpact, weaponAttackMotion } from './combat/player/playerAttackDelivery';
import {
  cancelBlockedPlayerAttack,
  canPlayerStartAttackOn,
  clearPlayerAttackIntent,
  playerAttackRefusalMessage,
  registerPlayerAttackIntent,
} from './combat/player/playerAttackIntent';
import { facePlayerTowardNpc } from './combat/player/playerFacing';
import { tickSoulreaperDecay } from './combat/player/soulreaper';
import {
  activateInstantSpecial,
  endPowerOfDeathOnDamage,
  type InstantSpecialContext,
  powerOfDeathMeleeMultiplier,
  resolveInstantSpecialActivation,
  TUMEKENS_LIGHT_EFFECTS,
} from './combat/player/specialAttacks/instantSpecial';
import { hasSpecialAttack } from './combat/player/specialAttacks/registry';
import type { OnKillEffect } from './combat/player/specialAttacks/types';
import { tickZoryasFlowExpiry } from './combat/player/zoryasFlow';
import { resolvedHitDamage } from './combat/playerHitApplication';
import { readoutTarget } from './combat/readoutTarget';
import { processNpcRetaliations } from './combat/retaliation';
import { canCastSpell } from './combat/runeAvailability';
import {
  formulaStyleToAttackKind,
  formulaStyleToDamageType,
  getFormulaStyle,
  getPlayerEffectiveCombatParams,
} from './combat/weaponCombatData';
import { reduceDamageByWornGear } from './combat/wornDamageReduction';
import {
  ACTOR_HISTORY_WINDOW_TICKS,
  DEAD_ACTOR_PRUNE_GRACE_TICKS,
  getResolvedArenaConfig,
  SIMULATION_START_TICK,
  setArenaConfig,
} from './constants';
import { exactBearing, isValidArenaCoordinate } from './coordinates';
import { type DecisionRandom, generatorDecisionRandom, uniformOptions } from './decisionRandom';
import type { EncounterCommand } from './encounters/commands';
import type { EncounterModifierSelection } from './encounters/encounterFactory';
import type { EncounterOutcome } from './encounters/outcome';
import type { EncounterSnapshot } from './encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterInterfaceClick,
  EncounterIntroConfig,
  EncounterLocInteractionTarget,
  EncounterNpcDefeat,
  EncounterPartyMember,
  EncounterPlayerAttackStartedInfo,
  EncounterPlayerDamageInfo,
  EncounterPlayerLockContext,
  EncounterPracticeRestart,
  EncounterPrayerDrainParams,
  EncounterRestartContext,
  EncounterRunStartContext,
  EnvironmentalDamage,
  EquipmentClickSlot,
  HookResult,
  ImmediateNpcImpact,
  InterfacePress,
  NpcAttackRequest,
  NpcInteractionReach,
  NpcMovementInfo,
  NpcMovementRequest,
} from './encounters/types';
import { DEFAULT_NPC_INTERACTION_REACH, resolveDynamic } from './encounters/types';
import {
  ENGINE_RUN_BOOTSTRAP_VERSION,
  type EngineRunBootstrap,
  type EngineRunConfig,
  resolveRunBootstrap,
} from './engineRunConfig';
import { emitEncounterVisual } from './events/encounterVisual';
import { type EmittableGameEvent, TickEvents } from './events/TickEvents';
import type { CoreGameEvent, EquipSoundKind, GameEvent, HitsplatType, OverheadTextSegment } from './events/types';
import { isPrayerOp, isWorldClickOp, type PendingInputOp } from './inputOps';
import type { ItemActionState } from './itemActions';
import {
  applyCooldown,
  applyEffects,
  canUseAction,
  consumeItem,
  isItemActionRefused,
  restoreRunEnergy,
} from './itemActions';
import { type MovementResult, playerMoveAutopath, playerMoveToApproachTiles, playerMoveToNpc } from './movement';
import { isNpcMovementSuppressed, targetedPlayer } from './npcCombatMovement';
import {
  canNpcActThisTurn,
  isCurrentActorInstance,
  isNpcDeathAnimationDue,
  isNpcDeathDue,
  isNpcDeathReleaseDue,
  isNpcKillTurnReleaseDue,
  type NpcDeathReleaseTiming,
  pruneGraceStartTick,
  recordNpcLethalTransition,
  recordNpcStep,
  reviveNpc,
  startNpcDeath,
} from './npcDeath';
import { canNpcTakeStep } from './npcMovementCollision';
import { npcFootprintsOverlap } from './npcOccupancy';
import { NpcDefinitionCollection, type NpcDefinitionContext } from './npcs';
import type { CharacterState } from './partners/observation';
import { type NextTick, sameTile } from './partners/view';
import { findPathToAnyTile } from './pathfinder';
import { applyPlayerInput, type CharacterAction, isPartnerControl, type PlayerInputEngine } from './playerInput';
import { createPlayerActor } from './players/createPlayerActor';
import { sendGameMessage } from './players/gameMessage';
import {
  createEncounterInputs,
  createPartnerRuntime,
  createPlayerRuntime,
  type PartnerSeat,
  type PlayerRuntime,
} from './players/PlayerRuntime';
import { type PartnerSetup, partnersOfRun, recordPartner, resolvePartnerRoster } from './players/partnerSetup';
import { eventOwner } from './players/playerIds';
import { applyPlayerPoison, cureWithAntipoison, newlyPoisonedMessage, VENOM_THRESHOLD } from './poison';
import {
  type PrayerActionStep,
  type PrayerInputOutcome,
  prayerSetLogChanges,
  type QueuedPrayerAction,
  resolvePrayerActionSteps,
  resolvePrayerActions,
} from './prayerInput';
import type { ReplayTakeoverWork } from './replayTakeover';
import { fmix32, mulberry32 } from './rng';
import {
  activeSpellbook,
  SPELLBOOK_SWAP_DELAY_TICKS,
  SPELLBOOK_SWAP_DURATION_TICKS,
  SWAPPABLE_SPELLBOOKS,
  type SwappableSpellbook,
  spendSpellbookSwap,
} from './spellbookSwap';
import {
  applyOverloadBoost,
  drainStat,
  expireStatDecayLocks,
  hpRegenInterval,
  resetBoostedCombatStats,
  tickNaturalHitpoints,
  tickNaturalStatChange,
  withStatCurrent,
} from './statLevels';
import { ThrallSystem, type ThrallSystemHost } from './thralls/ThrallSystem';
import { createThrallActor, type ThrallState, thrallDefinition } from './thralls/thrall';
import {
  BOOK_OF_THE_DEAD_ITEM_ID,
  getThrallVariant,
  THRALL_CAST_SEQ_ID,
  THRALL_KIND_VISUALS,
  THRALL_RESURRECT_COOLDOWN_TICKS,
} from './thralls/thrallData';
import {
  castDeathCharge as castDeathChargeTimer,
  castMarkOfDarkness as castMarkOfDarknessTimer,
  castVengeance as castVengeanceTimer,
  consumeDeathCharge,
  isPreserveQualified,
  isRapidRestoreDue,
  refillSpecialAttack,
  syncLightbearer,
  tickCombatTimers,
  tickPoisonState,
  tickPrayerDrain,
  tickRunEnergy,
  tickSpecialAttack,
} from './timers';
import { toSimulationState, WorldState } from './WorldState';

export type { EngineRunBootstrap, EngineRunConfig } from './engineRunConfig';
export { ENGINE_RUN_BOOTSTRAP_VERSION } from './engineRunConfig';

function normalizeCombatSeed(seed: number | undefined): number {
  return Number.isInteger(seed) && (seed as number) >= 0 ? (seed as number) : Math.floor(Math.random() * 0xffffffff);
}

/** Order-sensitive, since the player's prayer sets are insertion-ordered state. */
function samePrayers(a: readonly PrayerType[], b: readonly PrayerType[]): boolean {
  return a.length === b.length && a.every((prayer, index) => prayer === b[index]);
}

/**
 * `human_cast_selfimbue` — the shared Arceuus self-buff cast, which Mark of Darkness plays too.
 *
 * NOT `AnimationID.DEATH_CHARGE` (8983): that id names the spell but animates its EFFECT, and
 * playing it on the caster renders as a garbled pose. The capture settles it —
 * `yama-contract-of-sensory-clouding-packet-data-1` t8905 emits `sequence id=human_cast_selfimbue
 * (8970)` beside the cast spotanim.
 */
export const SELF_IMBUE_CAST_ANIM_ID = 8970;

/**
 * AnimationID.VENGEANCE_SPELL_ANIM_NOSTALLING, not _STALLING (8317): "The Vengeance spell no longer
 * disrupts a player's walk animation" outside PvP (https://oldschool.runescape.wiki/w/Vengeance).
 */
export const VENGEANCE_CAST_ANIM_ID = 8316;

/** gameval DREAM_PLAYER_SPELLBOOK_SWAP. Its frames carry the cast's sounds. */
export const SPELLBOOK_SWAP_CAST_ANIM_ID = 6299;
/** Cure Me's cast in all 7 recorded casts (`sub-820`), with its graphic at this height. */
export const CURE_ME_CAST_ANIM_ID = 4411;
const CURE_ME_GRAPHIC_HEIGHT = 92;

/** The flash played on the player when Redemption procs. */
export const REDEMPTION_SPOTANIM_ID = SpotAnimID.VFX_PLAYER_REDEMPTION;
// SpotanimID.DEATH_CHARGE_CAST_SPOTANIM / DEATH_CHARGE_UPGRADE_CAST_SPOTANIM. The upgraded id is
// the one the capture plays at t8905, alongside "your next two foes".
const DEATH_CHARGE_SPOTANIM_ID = SpotAnimID.VFX_PLAYER_DEATH_CHARGE;
const DEATH_CHARGE_UPGRADE_SPOTANIM_ID = SpotAnimID.VFX_PLAYER_DEATH_CHARGE_UPGRADE;
/** SpotanimID.MARK_OF_DARKNESS_CAST_SPOTANIM. */
const MARK_OF_DARKNESS_SPOTANIM_ID = 1852;

const WEAR_POS_TO_SLOT: Record<number, keyof PlayerEquipment> = {
  0: 'head',
  1: 'cape',
  2: 'amulet',
  3: 'weapon',
  4: 'body',
  5: 'shield',
  7: 'legs',
  9: 'hands',
  10: 'boots',
  12: 'ring',
};

/**
 * OSRS cache wear position for the ammunition/quiver slot. Ammo is equippable
 * (wearPos1 === 13) but is NOT a `keyof PlayerEquipment`; it lives in
 * `combatSupplies.equippedAmmo`, so it is intentionally absent from
 * WEAR_POS_TO_SLOT and routed separately.
 */
const AMMO_WEAR_POSITION = 13;

const PRAYER_LOCKOUT_MESSAGE: readonly OverheadTextSegment[] = [
  { text: "You've been injured and can't use that prayer!" },
];

/** The server's replies to a cast its cooldown refuses, as recorded. */
const SPELL_COOLDOWN_MESSAGES = {
  deathChargePending: 'You already have a Death Charge pending on you.',
  deathCharge: 'You can only cast Death Charge every 60 seconds.',
  markOfDarkness: 'You just cast Mark of Darkness.',
  resurrection: 'You can only cast resurrection spells every 10 seconds.',
  vengeance: 'You can only cast vengeance spells every 30 seconds.',
} as const;

/** The core events that mean the user's character unless they name a partner. */
type OwnedPlayerEvent = Extract<CoreGameEvent, { type: PlayerOwnedEventType }>;
type PlayerOwnedEventType =
  | 'player_forced_move'
  | 'item_consumed'
  | 'item_equipped'
  | 'player_graphic_applied'
  | 'spell_self_cast'
  | 'status_effect_expired'
  | 'death_charge_proc'
  | 'ground_item_dropped'
  | 'ground_item_taken';

/** Keeps the partners' roll streams apart from every other stream seeded from the run. */
const PARTNER_STREAM_SALT = 0x9a27;

/** The practice aids and account unlocks as a partner has them, whatever the user turned on. */
const PARTNER_OWN_MECHANICS: Readonly<Partial<MechanicsConfig>> = Object.fromEntries(
  ['infiniteHealth', 'infinitePrayer', 'infiniteSpecialAttack', 'infiniteStamina', ...PLAYER_MECHANICS_TOGGLE_KEYS].map(
    (key) => [key, DEFAULT_MECHANICS_CONFIG[key]],
  ),
);

interface PendingNpcDefeat {
  readonly actor: NpcActor;
  readonly defeat: EncounterNpcDefeat;
}

const METAL_BODY_NAME_FRAGMENTS = [
  'platebody',
  'chainbody',
  'hauberk',
  'cuirass',
  'chestplate',
  'platemail',
  'armour',
  'armor',
];

const NON_METAL_BODY_NAME_FRAGMENTS = [
  'robe',
  'robetop',
  'tunic',
  'shirt',
  'jacket',
  'vest',
  'leather',
  'hide',
  "d'hide",
];

export interface SimulationEngineOptions {
  replayTakeoverWork?: ReplayTakeoverWork;
  startPos?: Coordinate;
  initialInventory?: Inventory;
  objTypeLoader?: ObjTypeLoader | null;
  encounter?: Encounter;
  enableIntro?: boolean;
  stats?: PlayerStats;
  /**
   * Current hitpoints the player starts the encounter on, for variants that declare
   * `EncounterVariant.startingHitpoints`. Leaves max HP alone — the player keeps the
   * hitpoints level they configured, and only the bar they open the fight with moves.
   */
  startHp?: number;
  /**
   * The config `encounterRegistry.create` was called with (invocations). Held only so
   * `getRunConfig()` can hand it to a reconstruction; the encounter has already consumed it.
   */
  encounterConfig?: Record<string, unknown>;
  /**
   * Seeds {@link SimulationEngine.rollCombat}. Omitted for a fresh run (one is rolled and
   * recorded); supplied when reconstructing a recorded run, which is the whole point of it.
   */
  combatSeed?: number;
  /**
   * Replaces the seeded stream outright. Use it to force a specific roll (a guaranteed proc);
   * use {@link SimulationEngineOptions.combatSeed} when you want a real, reproducible fight.
   * Survives `reset`, so a run rebuilt from a run config keeps the injected stream.
   */
  combatRandom?: () => number;
  /**
   * Labels the decisions NPC definitions draw from the combat stream in engine-owned contexts
   * (death-animation releases, damage reactions). Default: plain draws, so seeded runs are unchanged.
   * Capture replays substitute constrained decisions over the same stream.
   */
  combatDecisions?: (next: () => number) => DecisionRandom;
  /**
   * The player's mechanics, applied before the world is built so the encounter opens the
   * configured run setup (a start wave) rather than its default. Same as a later
   * `setMechanicsConfig`, which a caller may still make.
   */
  mechanics?: Partial<MechanicsConfig>;
  /**
   * Simulated partners fighting beside the user's character. Every one is an ordinary player character with its
   * own loadout, rolls and controller. Throws for an encounter that does not declare `maxPartners` for them.
   */
  partners?: readonly PartnerSetup[];
}

/** The player's eight neighbors a thrall may spawn on; the order only fixes the spawn draw's option order. */
const THRALL_SPAWN_OFFSETS: readonly Coordinate[] = [
  [0, -1],
  [-1, 0],
  [0, 1],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

export type EngineAction =
  | { type: 'protectionPrayer'; prayer: PrayerType | null }
  // A click on any boost prayer (see `PRAYER_CATEGORIES`). Recordings made when the boost set was a
  // single offensive slot carry this same action, so its name and its null (turn every boost
  // prayer off) stay as recorded.
  | { type: 'offensivePrayer'; prayer: PrayerType | null }
  | { type: 'independentPrayer'; prayer: PrayerType }
  | { type: 'equipFromInventory'; inventoryIndex: number; itemId: number; slot: keyof PlayerEquipment }
  | { type: 'equipAmmoFromInventory'; inventoryIndex: number; itemId: number }
  | { type: 'unequipAmmo' }
  | { type: 'unequipQuiverAmmo' }
  | { type: 'itemAction'; inventoryIndex: number; option?: ItemActionOption }
  | { type: 'unequip'; slot: keyof PlayerEquipment }
  | { type: 'specialAttackToggle' }
  | { type: 'runToggle' }
  | { type: 'quickPrayerToggle'; selections: PrayerType[] }
  | { type: 'castMarkOfDarkness' }
  | { type: 'castDeathCharge' }
  | { type: 'castVengeance' }
  | { type: 'castCureMe' }
  | { type: 'castSpellbookSwap'; book: SwappableSpellbook }
  | { type: 'castThrall'; spellName: string }
  | { type: 'ctrlClick'; ctrlKey: boolean }
  | { type: 'swapInventory'; from: number; to: number }
  | { type: 'attackTarget'; targetId: ActorId | null }
  | { type: 'manualCast'; spellName: string; targetId: ActorId }
  | { type: 'npcInteraction'; targetId: ActorId }
  /** A click on an encounter-declared scenery object (`EncounterLocInteractionTarget.key`). */
  | { type: 'locInteraction'; key: string }
  | { type: 'equipmentSlotClick'; slot: EquipmentClickSlot }
  | ({ type: 'interfaceClick' } & EncounterInterfaceClick)
  /** The client's own answer to a press on an interface, recorded on the press so a replay draws it from the same cycle (`InterfacePress`). The engine ignores it. */
  | ({ type: 'interfacePress' } & InterfacePress)
  | { type: 'attackStyleChange'; index: number }
  | { type: 'selectedSpellChange'; spellName: string }
  | { type: 'setBossHp'; hp: number }
  /** `phase` only for a preset that has one (`BossHpPreset.phase`); absent otherwise. */
  | { type: 'applyBossHpPreset'; hp: number; phase?: string }
  | { type: 'dropItem'; inventoryIndex: number }
  | { type: 'pickupGroundItem'; groundItemId: string }
  /**
   * Mutates the engine outside the tick loop, so a reconstruction that does not replay it lands
   * on a different fight than the recording.
   */
  | { type: 'encounterCommand'; command: EncounterCommand };

export interface InventoryEquipmentPreview {
  inventory: Inventory;
  equipment: PlayerEquipment;
}

/** One countdown positioning step, for presentation; see `SimulationEngine.prepareStartPosition`. */
export interface StartPositionStep {
  readonly from: Coordinate;
  readonly stepTiles: readonly Coordinate[];
  readonly to: Coordinate;
  readonly isRunning: boolean;
}

export interface EquipmentInputState {
  readonly inventory: Inventory;
  readonly equipment: PlayerEquipment;
  readonly combatSupplies: CombatSupplies;
}

export class SimulationEngine {
  private replayTakeoverWork: ReplayTakeoverWork | undefined;
  private worldState: WorldState;
  private failedCondition: FailCondition | null;
  private encounter: Encounter;
  /** Effective mechanics: encounter defaults, then the player's, then this run's override. */
  private mechanicsConfig: MechanicsConfig;
  /** The mechanics the run opened with: `mechanicsConfig` as of its last tick-zero edit. */
  private openingMechanicsConfig: MechanicsConfig;
  private playerMechanicsConfig: Partial<MechanicsConfig> = {};
  /**
   * Mechanics this run alone uses (a practice restart's start wave, a reconstructed run's recorded
   * setup): never the player's setting, so they reach the recording through `mechanicsConfig` but not
   * the next plain reset.
   */
  private runMechanicsOverride: Readonly<Partial<MechanicsConfig>> = {};
  private damageHistory: DamageHistoryEntry[];
  private eventLog: SimulationEvent[];
  private objTypeLoader: ObjTypeLoader | null;
  private tickEvents: TickEvents;
  private combatSystem: CombatSystem;
  private npcDefinitions: NpcDefinitionCollection;
  private readonly thrallSystem: ThrallSystem;
  private encounterRules: EncounterEngineRules | undefined;
  /** The character the user plays: every public getter, preview and action of this class is theirs. */
  private user: PlayerRuntime;
  /** Every player character in turn order: the user's, then the partners' by slot, the dead included. */
  private players: readonly PlayerRuntime[];
  /** The simulated partners this engine can play, in slot order. */
  private readonly partnerSetups: readonly PartnerSetup[];
  /** The ones in this run: all of them, unless it was reset to a run config that has others or none. */
  private runPartners: readonly PartnerSetup[];
  /** The last committed tick's events, kept from {@link discardLastTickEvents} until the partners have seen them. */
  private committedEvents: readonly GameEvent[] = [];
  private lastTickEvents: GameEvent[] = [];
  /** True while NPC turns run: an NPC registered then takes its first turn this tick. */
  private npcTurnsRunning = false;
  /** The tick each NPC registered outside NPC turns was added; it first moves and acts the next tick. */
  private readonly addedOutsideNpcTurns = new WeakMap<NpcActor, number>();
  private _introActive = false;
  private _introEnabled = false;
  /** The intro the reset started this run with, playing or played (none when intros are off or its setup has none). */
  private startedIntro: EncounterIntroConfig | null = null;
  /**
   * The intro the run opens with as its setup stands: `startedIntro`, unless a tick-zero setup edit
   * has moved the run to a setup without it (`setMechanicsConfig`). Drives the landing message and
   * the opening facing.
   */
  private openingIntro: EncounterIntroConfig | null = null;
  private _tutorialPaused = false;
  /** Run at the start of the next tick; see {@link queueEncounterCommand}. */
  private pendingEncounterCommands: EncounterCommand[] = [];
  /** See {@link getHostileTargetResets}. Never reset: it only has to differ across a reset. */
  private hostileTargetResets = 0;
  private completionOwnership: EncounterCompletionOwnership = 'encounter-owned';
  private pendingNpcDefeats: PendingNpcDefeat[] = [];
  private configuredStats: PlayerStats;
  private startHp: number | undefined;
  private readonly encounterConfig: Record<string, unknown> | undefined;
  /** The tile the player was actually placed on. Encounters randomize it, so it is not re-derivable. */
  private runStartPosition: Coordinate;
  /**
   * Whether the run start invoked {@link applyPrepotEffects}. Recorded so a reconstruction
   * mirrors what the live path actually did instead of assuming it: Auto-Prepot casts spell
   * buffs, so applying it where the recording did not (or skipping it where it did) diverges
   * on tick one and aborts the takeover.
   */
  private prepotApplied = false;
  private combatSeed: number;
  private combatRandom: () => number;
  private readonly combatRandomOverride: (() => number) | undefined;
  /**
   * Every combat consumer captures this ONCE at construction, but `reset()` re-seeds the run.
   * Collapsing the indirection to expose `combatRandom` directly freezes them on the original
   * stream, and a reconstruction then rolls a different fight while looking correct.
   */
  public readonly rollCombat = (): number => this.combatRandom();
  /** Decisions over {@link rollCombat}; see {@link SimulationEngineOptions.combatDecisions}. */
  private readonly combatDecisions: DecisionRandom;

  constructor(options?: SimulationEngineOptions);
  constructor(
    startPos?: Coordinate,
    initialInventory?: Inventory,
    objTypeLoader?: ObjTypeLoader | null,
    encounter?: Encounter,
  );
  constructor(
    optionsOrStartPos?: SimulationEngineOptions | Coordinate,
    initialInventory?: Inventory,
    objTypeLoader?: ObjTypeLoader | null,
    encounter?: Encounter,
  ) {
    const options: SimulationEngineOptions = Array.isArray(optionsOrStartPos)
      ? {
          startPos: optionsOrStartPos,
          initialInventory,
          objTypeLoader,
          encounter,
        }
      : {
          initialInventory,
          objTypeLoader,
          encounter,
          ...(optionsOrStartPos ?? {}),
        };

    this.replayTakeoverWork = options.replayTakeoverWork;
    this.worldState = new WorldState();
    this.failedCondition = null;
    this._introEnabled = options.enableIntro ?? false;
    if (!options.encounter) {
      throw new Error('SimulationEngine requires an explicit encounter');
    }
    this.encounter = options.encounter;
    this.partnerSetups = resolvePartnerRoster(options.partners ?? [], this.encounter);
    this.runPartners = this.partnerSetups;
    this.npcDefinitions = this.loadNpcDefinitions();
    this.encounterRules = this.encounter.getEngineRules?.();
    this.playerMechanicsConfig = { ...(options.mechanics ?? {}) };
    this.mechanicsConfig = mergeMechanicsConfig(this.getEncounterDefaultMechanicsConfig(), this.playerMechanicsConfig);
    this.openingMechanicsConfig = this.mechanicsConfig;
    this.damageHistory = [];
    this.eventLog = [];
    this.objTypeLoader = options.objTypeLoader ?? null;
    this.tickEvents = new TickEvents();
    this.thrallSystem = new ThrallSystem({
      world: this.worldState,
      despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
      emit: (event) => this.tickEvents.emit(event),
      encounterAllowsAttack: (attackKind, targetId) =>
        this.getEncounterRules()?.validateAttack?.(attackKind, targetId, this.buildEngineContext(this.user)) !== false,
      projectHitDamage: (target, hit) => this.projectThrallHitDamage(target, hit),
    });
    this.combatRandomOverride = options.combatRandom;
    this.combatSeed = normalizeCombatSeed(options.combatSeed);
    this.combatRandom = this.combatRandomOverride ?? mulberry32(this.combatSeed);
    this.user = createPlayerRuntime(PLAYER_ACTOR_ID, this.rollCombat, {});
    this.players = [this.user];
    this.combatDecisions = (options.combatDecisions ?? generatorDecisionRandom)(this.rollCombat);
    this.combatSystem = new CombatSystem({
      random: this.rollCombat,
      holdPlayerHit: (playerId, land) => {
        const who = this.runtimeOf(playerId);
        return who !== undefined && this.holdHit(who, land);
      },
    });
    this.encounterConfig = options.encounterConfig;
    this.configuredStats = cloneBaseStats(options.stats ?? createDefaultStats());
    // Both clamps below pass NaN straight through into the player's hitpoints, so a
    // non-finite option is rejected here rather than at each use.
    this.startHp = Number.isFinite(options.startHp) ? options.startHp : undefined;

    this.applyEncounterArenaConfig(this.encounter);

    const playerStart = options.startPos ?? this.getEncounterDefaultPlayerStart(this.encounter);
    this.runStartPosition = [...playerStart] as Coordinate;
    this.initializeWorld(playerStart, options.initialInventory ?? createEmptyInventory());
  }

  /** The encounter's NPC definitions plus the engine's own: thralls are the player's, so they join every encounter. */
  private loadNpcDefinitions(): NpcDefinitionCollection {
    const encounterDefinitions = this.encounter.getNpcDefinitions?.() ?? new NpcDefinitionCollection();
    return encounterDefinitions.with([thrallDefinition.register(undefined)]);
  }

  private getEncounterRules(): EncounterEngineRules | undefined {
    return this.encounterRules;
  }

  private buildEngineContext(who: PlayerRuntime): EncounterEngineContext {
    return {
      tick: this.worldState.tick,
      player: this.actorOf(who) as Readonly<PlayerActor>,
      world: this.worldState as Readonly<WorldState>,
    };
  }

  private buildPlayerLockContext(who: PlayerRuntime): EncounterPlayerLockContext {
    return {
      ...this.buildEngineContext(who),
      party: this.buildParty(),
      lockPlayerActionsUntil: (unlockTick: number): void => this.lockPlayerActionsUntil(who, unlockTick),
      bindPlayerMovementUntil: (unbindTick: number): void => this.bindPlayerMovementUntil(who, unbindTick),
      teleportPlayer: (position, facing, options): void => this.teleportPlayer(who, position, facing, options),
    };
  }

  private buildEncounterCtx(npcMovements: ReadonlyMap<string, NpcMovementInfo>): EncounterContext {
    const { tick } = this.worldState;
    const party = this.buildParty();
    const [user] = party;
    return {
      tick,
      playerPos: user.position,
      world: this.worldState,
      tickEvents: this.tickEvents,
      logEvent: (event: SimulationEvent): void => this.logEvent(event),
      grantNextAttackSpeedup: (actorId: string, ticks: number): void =>
        this.combatSystem.speedUpNextAttack(actorId, ticks, tick),
      spawnNpc: (actor: NpcActor): void => this.spawnEncounterNpc(actor),
      despawnNpc: (npcId: ActorId): void => this.despawnEncounterNpc(npcId),
      queueNpcHit: (attack) => this.queueNpcHit(attack),
      applyNpcImpact: (attack) => this.applyNpcImpact(attack),
      rollCombat: this.rollCombat,
      inputs: user.inputs,
      npcMovements,
      setProtectionPrayer: user.setProtectionPrayer,
      disableProtectionPrayersUntil: user.disableProtectionPrayersUntil,
      teleportPlayer: user.teleport,
      forceMovePlayer: user.forceMove,
      walkPlayerTo: user.walkTo,
      drainPlayerPrayer: user.drainPrayer,
      lockPlayerActionsUntil: user.lockActionsUntil,
      bindPlayerMovementUntil: user.bindMovementUntil,
      releasePlayerMovementBind: user.releaseMovementBind,
      replacePlayerInventoryItem: user.replaceInventoryItem,
      refreshEngineRules: (): void => this.refreshEncounterRules(false),
      party,
    };
  }

  private buildParty(): readonly EncounterPartyMember[] {
    return this.players.filter((who) => this.isActing(who)).map((who) => this.partyMember(who));
  }

  /** One character as the encounter's hooks see and move it: the one binding for the user's and the partners'. */
  private partyMember(who: PlayerRuntime): EncounterPartyMember {
    return {
      id: who.id,
      name: who.partner?.setup.label ?? LOCAL_PLAYER_NAME,
      actor: this.actorOf(who),
      position: who.bandPosition,
      inputs: who.encounterInputs,
      rollCombat: who.random,
      setProtectionPrayer: (prayer) => this.forceSetProtectionPrayer(prayer, who),
      disableProtectionPrayersUntil: (untilTick) => this.disableProtectionPrayersUntil(who, untilTick),
      hpBeforeNecklace: (tick) => (who.necklaceHeal?.tick === tick ? who.necklaceHeal.hpBefore : undefined),
      teleport: (position, facing, options) => this.teleportPlayer(who, position, facing, options),
      forceMove: (position, options) => this.forceMovePlayer(who, position, options),
      walkTo: (position) => this.walkPlayerTo(who, position),
      drainPrayer: (points) => this.applyPrayerPointsDelta(-points, who),
      lockActionsUntil: (unlockTick) => this.lockPlayerActionsUntil(who, unlockTick),
      bindMovementUntil: (unbindTick) => this.bindPlayerMovementUntil(who, unbindTick),
      releaseMovementBind: (fromTick) => this.releasePlayerMovementBind(who, fromTick),
      replaceInventoryItem: (slotIndex, withId) => this.replacePlayerInventoryItem(who, slotIndex, withId),
    };
  }

  /** See {@link EncounterContext.replacePlayerInventoryItem}. */
  private replacePlayerInventoryItem(who: PlayerRuntime, slotIndex: number, withId: number): void {
    const player = this.actorOf(who);
    if (!player.inventory[slotIndex]) return;
    player.inventory = consumeItem(player.inventory, slotIndex, { type: 'replace', withId });
    this.recalculateEquipmentStats(who);
  }

  /** How near the player must be to `npc` for its pending interaction (`Encounter.getNpcInteractionReach`). */
  private npcInteractionReach(who: PlayerRuntime, npc: NpcActor): NpcInteractionReach {
    return (
      this.encounter.getNpcInteractionReach?.(npc.id, this.buildEngineContext(who)) ?? DEFAULT_NPC_INTERACTION_REACH
    );
  }

  private isInNpcInteractionReach(position: Coordinate, npc: NpcActor, reach: NpcInteractionReach): boolean {
    return (
      isInAttackRange(position, npc.position, npc.size, reach.range, true, reach.meleeReach) &&
      !isUnderNpc(position, npc.position, npc.size)
    );
  }

  /**
   * Re-read the encounter's rules after its run state changed them (a modifier taking effect). A
   * changed max HP reduction applies from the base level, never compounding; mid-run it only lowers
   * HP to the new ceiling (no heal), while at run start the player opens at the ceiling, as a fresh
   * run of that setup would.
   */
  private refreshEncounterRules(atRunStart: boolean): void {
    const before = this.encounterRules?.playerMaxHpReduction;
    this.encounterRules = this.encounter.getEngineRules?.();
    const reduction = this.encounterRules?.playerMaxHpReduction;
    if (reduction === before) return;
    for (const who of this.players) {
      if (!this.isActing(who)) continue;
      const player = this.actorOf(who);
      const base = (who.partner?.setup.stats ?? this.configuredStats).hitpoints.max;
      player.vitals.maxHp =
        reduction !== undefined && reduction > 0 && reduction <= 1
          ? Math.max(1, base - Math.floor(base * reduction))
          : base;
      player.vitals.hp = !atRunStart
        ? Math.min(player.vitals.hp, player.vitals.maxHp)
        : who === this.user && this.startHp !== undefined
          ? Math.max(1, Math.min(Math.floor(this.startHp), player.vitals.maxHp))
          : player.vitals.maxHp;
      this.syncVitalsToStats(who);
    }
  }

  /** See {@link EncounterContext.teleportPlayer}. */
  private teleportPlayer(
    who: PlayerRuntime,
    position: Coordinate,
    facing: number,
    { keepInteraction }: { readonly keepInteraction?: true } = {},
  ): void {
    const player = this.actorOf(who);
    if (keepInteraction) {
      player.pendingItemPickup = null;
      who.walkTargetDiscarded = true;
    } else this.endPlayerInteraction(who);
    player.position = [...position] as Coordinate;
    player.previousPosition = player.position;
    player.movementPath = [];
    player.isMoving = false;
    player.isRunning = false;
    player.facing = facing;
    // A snap: an earlier forced move this tick is no longer what the renderer should glide.
    delete player.forcedMove;
    // The player's turn reconciles collision flags before it steps; until then NPCs see the new tile.
    this.worldState.occupancy.reconcile(this.worldState.actors.values());
  }

  /** See {@link EncounterContext.forceMovePlayer}. */
  private forceMovePlayer(
    who: PlayerRuntime,
    position: Coordinate,
    { sequenceId, stumble }: { readonly sequenceId?: number; readonly stumble?: true } = {},
  ): void {
    const player = this.actorOf(who);
    const from = [...player.position] as Coordinate;
    player.position = [...position] as Coordinate;
    player.previousPosition = player.position;
    player.movementPath = [];
    player.isMoving = false;
    player.isRunning = false;
    player.forcedMove = {
      tick: this.worldState.tick,
      from,
      to: [...position] as Coordinate,
      ...(stumble ? { stumble } : {}),
    };
    // A pickup is walked to along the walk target, which ends here. The attack target and an NPC
    // interaction are walked to on their own, so they survive, idle for this tick only.
    player.pendingItemPickup = null;
    who.walkTargetDiscarded = true;
    this.worldState.occupancy.reconcile(this.worldState.actors.values());
    this.emitPlayerEvent(who, {
      type: 'player_forced_move',
      from: [...from] as Coordinate,
      to: [...position] as Coordinate,
      ...(sequenceId === undefined ? {} : { sequenceId }),
      ...(stumble ? { stumble } : {}),
    });
  }

  /** See {@link EncounterContext.walkPlayerTo}. */
  private walkPlayerTo(who: PlayerRuntime, position: Coordinate): void {
    const player = this.actorOf(who);
    const from = player.position;
    const tile = [...position] as Coordinate;
    player.pendingItemPickup = null;
    who.walkTargetDiscarded = true;
    const didMove = this.applyPlayerMovement(player, { position: tile, stepTiles: [tile] });
    this.recordPlayerMovement(who, player, from, didMove, this.worldState.tick);
  }

  /** See {@link EncounterContext.lockPlayerActionsUntil}. */
  private lockPlayerActionsUntil(who: PlayerRuntime, unlockTick: number): void {
    if (!Number.isSafeInteger(unlockTick)) {
      throw new RangeError(`lockPlayerActionsUntil needs a safe integer tick, got ${unlockTick}`);
    }
    if (unlockTick <= this.worldState.tick) return;
    who.actionsUnlockTick = Math.max(who.actionsUnlockTick, unlockTick);
    this.endPlayerInteraction(who);
  }

  /** See {@link EncounterContext.bindPlayerMovementUntil}. */
  private bindPlayerMovementUntil(who: PlayerRuntime, unbindTick: number): void {
    if (!Number.isSafeInteger(unbindTick)) {
      throw new RangeError(`bindPlayerMovementUntil needs a safe integer tick, got ${unbindTick}`);
    }
    who.movementUnbindTick = Math.max(who.movementUnbindTick, unbindTick);
  }

  /** See {@link EncounterContext.releasePlayerMovementBind}. */
  private releasePlayerMovementBind(who: PlayerRuntime, fromTick = this.worldState.tick + 1): void {
    who.movementUnbindTick = Math.min(who.movementUnbindTick, fromTick);
  }

  /**
   * Ends the player's interaction and queued walk, shared by a teleport and an action lock. The walk
   * target is owned by the caller, so the walk ends by discarding it: no step toward it this tick
   * (unless the player already took it), and the caller drops it before the next.
   */
  private endPlayerInteraction(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    clearPlayerAttackIntent(player);
    player.pendingItemPickup = null;
    player.pendingNpcInteraction = undefined;
    player.pendingLocInteraction = undefined;
    who.walkTargetDiscarded = true;
  }

  /**
   * Whether the tick just advanced discarded the walk target it was given: the player's actions were
   * locked ({@link EncounterContext.lockPlayerActionsUntil}), as the game drops clicks made while the
   * player is delayed, the player's movement was bound ({@link EncounterContext.bindPlayerMovementUntil}),
   * or the player was teleported, force-moved or walked by script ({@link EncounterContext.teleportPlayer},
   * {@link EncounterContext.forceMovePlayer}, {@link EncounterContext.walkPlayerTo}), which ends the queued walk.
   * Any further state that drops the walk belongs here; a caller that carries a walk target asks
   * {@link walkTargetAfterTick}, which answers for this and for a dropped click.
   */
  public didLastTickDiscardWalkTarget(): boolean {
    return this.user.walkTargetDiscarded;
  }

  /**
   * The walk target to carry into the next tick, given the one the caller holds after the tick just advanced:
   * `target` itself while it stands, null once the tick discarded it ({@link didLastTickDiscardWalkTarget}), and,
   * while a Spellbook Swap drops the player's clicks, the walk that was in force when it was cast, or null.
   * Every caller that carries a walk target into the next tick (the live loop, a manual step, the tutorial
   * fast-forward, a replay takeover's resume target) goes through it. A reconstructed engine answers for its last
   * re-simulated tick, so takeover reads it straight off the rebuilt engine.
   */
  public walkTargetAfterTick(target: Coordinate | null): Coordinate | null {
    if (this.user.walkTargetDiscarded) return null;
    if (!this.dropsClicks(this.user, this.worldState.tick)) return target;
    const kept = this.user.spellbookSwap?.walkTarget ?? null;
    if (kept !== null && target !== null && sameTile(kept, target)) return target;
    return kept === null ? null : [...kept];
  }

  /** Whether a click taken on `tick` is dropped by a Spellbook Swap, a prayer click held: the ticks after the cast through T+3. */
  private dropsClicks(who: PlayerRuntime, tick: number): boolean {
    const swap = who.spellbookSwap;
    return swap !== null && tick > swap.castTick && tick <= swap.castTick + SPELLBOOK_SWAP_DELAY_TICKS;
  }

  /** Whether a Spellbook Swap still keeps the player from acting and from being hit on `tick`: the cast tick through T+2. */
  private isDelayed(who: PlayerRuntime, tick: number): boolean {
    const swap = who.spellbookSwap;
    return swap !== null && tick >= swap.castTick && tick < swap.castTick + SPELLBOOK_SWAP_DELAY_TICKS;
  }

  /** Keeps a hit on a delayed player until {@link landHeldHits}; false when it should land now. */
  private holdHit(who: PlayerRuntime, land: () => void): boolean {
    if (who.spellbookSwap === null || !this.isDelayed(who, this.worldState.tick)) return false;
    who.spellbookSwap.heldHits.push(land);
    return true;
  }

  /** The hits a Spellbook Swap held, each a hit of its own, in the order they came due. */
  private landHeldHits(who: PlayerRuntime): void {
    const swap = who.spellbookSwap;
    if (swap === null || this.isDelayed(who, this.worldState.tick)) return;
    const player = this.actorOf(who);
    for (const land of swap.heldHits.splice(0)) if (player.alive) land();
  }

  /** Whether the last advanced tick had the player stunned (`EncounterEngineRules.playerStunned`). */
  public wasLastTickStunned(): boolean {
    return this.user.stunned;
  }

  /**
   * Whether a ground click made now is already known not to move the player on the next tick: their
   * actions are locked or their movement bound through it, or the encounter's `playerStunned` holds
   * for it as things stand (asked of the next tick, as its start will ask). Read-only; what the next
   * tick itself starts (a new stun, lock or bind) is not foreseen.
   */
  public isWalkHeldNextTick(): boolean {
    return !this.nextTickOf(this.user).move;
  }

  private buildNpcDefinitionContext(): NpcDefinitionContext {
    return {
      tick: this.worldState.tick,
      world: this.worldState,
      tickEvents: this.tickEvents,
      random: this.rollCombat,
      decisions: this.combatDecisions,
      spawnNpc: (actor) => this.spawnEncounterNpc(actor),
      despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
      queueNpcHit: (attack) => this.queueNpcHit(attack),
      logEvent: (event) => this.logEvent(event),
      setProtectionPrayer: (prayer) => this.forceSetProtectionPrayer(prayer),
      disableProtectionPrayersUntil: (untilTick) => this.disableProtectionPrayersUntil(this.user, untilTick),
    };
  }

  /** Refuses protection-prayer activation before `untilTick`; an existing longer lockout wins. */
  private disableProtectionPrayersUntil(who: PlayerRuntime, untilTick: number): void {
    who.protectionPrayersDisabledUntilTick = Math.max(who.protectionPrayersDisabledUntilTick, untilTick);
  }

  /**
   * Engine-owned dynamic NPC registration. See {@link EncounterContext.spawnNpc}.
   *
   * Seeding history here matters: an NPC spawned outside an NPC turn (an encounter's band hooks,
   * `processPostTick`, a command) would otherwise have no entry for the tick it appeared on, and
   * anything reading its position history that tick (interpolation, replay) would miss it.
   */
  private spawnEncounterNpc(actor: NpcActor): void {
    if (this.worldState.actors.has(actor.id)) {
      throw new Error(`spawnNpc: duplicate actor id '${actor.id}'`);
    }
    this.replayTakeoverWork?.admitNpcs(this.getNpcCount(), 1);
    this.npcDefinitions.validateActor(actor);
    this.applyEncounterMonsterStatOverride(actor);
    this.applyBossHealthHold(actor);
    delete actor.crawlMovement;
    delete actor.leapMovement;
    this.worldState.registerNpc(actor);
    if (!this.npcTurnsRunning) this.addedOutsideNpcTurns.set(actor, this.worldState.tick);
    actor.history.set(this.worldState.tick, [...actor.position] as Coordinate);
  }

  /**
   * Fold the encounter's restat into the actor's own formula stats at registration, so the
   * ACTOR and the DPS projection answer from one baseline. Doing it here rather than at each
   * read is what stops a percentage defence drain being computed off the dataset and then
   * subtracted from an overridden level.
   */
  private applyEncounterMonsterStatOverride(npc: NpcActor): void {
    npc.formulaStats = applyMonsterStatOverrideToFormulaStats(
      npc.formulaStats,
      this.getMonsterStatOverride(npc.npcTypeId),
    );
  }

  /**
   * Infinite Boss Health, at registration and on every mechanics change. It is the run's: the boss is held against
   * partners and thralls as against the user. Which NPCs it holds is theirs to say (`isHealthHeld`).
   */
  private applyBossHealthHold(npc: NpcActor): void {
    if (this.mechanicsConfig.infiniteBossHealth === true) npc.bossHealthHeld = true;
    else delete npc.bossHealthHeld;
  }

  /** Engine-owned vanish (OSRS `del`). See {@link EncounterContext.despawnNpc}. */
  private despawnEncounterNpc(npcId: ActorId): void {
    const npc = this.worldState.getNpc(npcId);
    if (!npc) return;
    this.worldState.removeActor(npcId);
    this.tickEvents.emit({ type: 'actor_despawned', actorId: npcId });
    this.npcDefinitions.notifyDespawn(npc, this.buildNpcDefinitionContext());
  }

  /**
   * Supports both plain string returns (FailCondition) and structured EncounterHookEffect.
   */
  private processHookResult(result: HookResult, who: PlayerRuntime = this.user): FailCondition | null {
    if (result === null || result === undefined) return null;
    if (typeof result === 'string') {
      // Plain string fail condition — suppress stamina failures when Infinite Run Energy is on.
      if (this.mechanicsFor(who).infiniteStamina && result === 'StaminaDepleted') return null;
      return result;
    }

    if (result.runEnergyDelta !== undefined && !this.mechanicsFor(who).infiniteStamina) {
      const player = this.actorOf(who);
      player.runEnergy = {
        energy: Math.max(0, Math.min(RUN_ENERGY_MAX, player.runEnergy.energy + result.runEnergyDelta)),
      };
    }

    // The hook's other effects (a lockout, say) apply whether or not Infinite Prayer ignores its drain.
    if (result.prayerPointsDelta !== undefined) this.applyPrayerPointsDelta(result.prayerPointsDelta, who);
    if (result.playerStatDrains !== undefined) {
      const player = this.actorOf(who);
      let stats = player.stats;
      for (const skill of RESTORABLE_STATS) {
        const amount = result.playerStatDrains[skill];
        if (amount !== undefined) stats = withStatCurrent(stats, skill, drainStat(stats[skill].current, amount));
      }
      player.stats = stats;
    }
    for (const splat of result.playerHitsplats ?? []) {
      this.emitPlayerHitsplat(who, splat);
    }
    if (result.gameMessage) this.sendGameMessage(who, result.gameMessage);
    if (result.visual) emitEncounterVisual(this.tickEvents, result.visual);

    const fail = result.fail ?? null;
    if (fail && this.mechanicsFor(who).infiniteStamina && fail === 'StaminaDepleted') return null;
    return fail;
  }

  /**
   * The weapon's ordinary attack, for the theoretical DPS projection. Where the player stands and
   * attacks follows the attack actually made, a manual cast included (`resolvePlayerAttackParams`).
   */
  private getPlayerCombatParams(player: PlayerActor): ReturnType<typeof getPlayerEffectiveCombatParams> {
    const params = getPlayerEffectiveCombatParams(player);
    const rules = this.getEncounterRules();
    if (rules?.modifyPlayerCombatParams) {
      return rules.modifyPlayerCombatParams(params, this.buildEngineContext(this.user));
    }
    return params;
  }

  private lookupItemStats(itemId: number): EquipmentStats | null {
    if (this.objTypeLoader === null) return null;
    try {
      return loadItemStats(itemId, this.objTypeLoader);
    } catch {
      return null;
    }
  }

  /**
   * What the combat system reads for a hit `dealer` made (or was credited with) on `victim`; either is
   * the user's when the hit has none, which then reads nothing of theirs. A hit's launch multipliers
   * replace these at impact; the rest is always its own two characters'.
   */
  private buildCombatBridge(
    overrides?: Partial<CombatBridge>,
    { dealer = this.user, victim = this.user }: { dealer?: PlayerRuntime; victim?: PlayerRuntime } = {},
  ): CombatBridge {
    const rules = this.getEncounterRules();
    const dealerCtx = this.buildEngineContext(dealer);
    const victimCtx = victim === dealer ? dealerCtx : this.buildEngineContext(victim);
    // A partner's rolls, dealt or taken, stay off the user's stream.
    const partner = dealer !== this.user ? dealer : victim !== this.user ? victim : null;
    return {
      events: this.tickEvents,
      ...(partner === null ? {} : { random: partner.random }),
      infiniteHealth: this.mechanicsFor(victim).infiniteHealth,
      incomingDamageMultiplier: resolveDynamic(rules?.incomingDamageMultiplier, victimCtx),
      outgoingDamageMultiplier: resolveDynamic(rules?.outgoingDamageMultiplier, dealerCtx),
      specDamageMultiplier: resolveDynamic(rules?.specialAttacks?.damageMultiplier, dealerCtx),
      redemptionDamageCap: victim.redemptionDamageCap,
      resolveTargetHitDamage: this.targetHitResolver(dealer),
      resolveCreditedTargetHits: rules?.resolveCreditedTargetHits === true,
      npcHitProtectionOverride: this.npcHitProtectionRule(victim),
      onDamageApplied: (info) => this.onCombatDamageApplied(info),
      onSourceSelfDamageApplied: () => this.reactToHit(this.worldState.tick, dealer),
      ...overrides,
    };
  }

  /** The bridge for one hit's own characters. */
  private bridgeFor({ source, target, creditedToId }: HitParties, overrides?: Partial<CombatBridge>): CombatBridge {
    return this.buildCombatBridge(overrides, {
      dealer: this.runtimeOf(creditedToId ?? source.id),
      victim: this.runtimeOf(target.id),
    });
  }

  /**
   * The bridges of one queue pass, each built once: what a character's first hit in a pass changes for
   * them (a Redemption ending the damage stall that set it off) starts with the next pass.
   */
  private passBridges(): HitBridges {
    const built = new Map<string, CombatBridge>();
    return (parties) => {
      const dealer = this.runtimeOf(parties.creditedToId ?? parties.source.id);
      const victim = this.runtimeOf(parties.target.id);
      const key = `${dealer?.id ?? ''}>${victim?.id ?? ''}`;
      const bridge = built.get(key) ?? this.buildCombatBridge(undefined, { dealer, victim });
      built.set(key, bridge);
      return bridge;
    };
  }

  private runtimeOf(id: ActorId): PlayerRuntime | undefined {
    return this.players.find((who) => who.id === id);
  }

  /**
   * The encounter's {@link EncounterEngineRules.resolveTargetHitDamage}, reading the dealer's engine
   * context as each hit lands. The one binding for both the hits a launch applies and the queued ones.
   */
  private targetHitResolver(dealer: PlayerRuntime): CombatBridge['resolveTargetHitDamage'] {
    const rule = this.getEncounterRules()?.resolveTargetHitDamage;
    return rule === undefined ? undefined : (hit) => rule(hit, this.buildEngineContext(dealer));
  }

  private projectThrallHitDamage(
    target: NpcActor,
    { impactDelayTicks, ...hit }: Parameters<ThrallSystemHost['projectHitDamage']>[1],
  ): number {
    const rules = this.getEncounterRules();
    if (rules?.resolveTargetHitDamage === undefined || rules.resolveCreditedTargetHits !== true) return hit.damage;
    const ctx = this.buildEngineContext(this.user);
    return resolvedHitDamage(
      rules.resolveTargetHitDamage(
        { ...hit, target, accurate: true, launchTick: ctx.tick, projectedLaunch: {}, via: 'thrall' },
        { ...ctx, tick: ctx.tick + impactDelayTicks },
      ),
    );
  }

  /** The encounter's {@link EncounterEngineRules.npcHitProtectionOverride}, reading the victim's engine context at the check. */
  private npcHitProtectionRule(victim: PlayerRuntime): CombatBridge['npcHitProtectionOverride'] {
    const rule = this.getEncounterRules()?.npcHitProtectionOverride;
    return rule === undefined ? undefined : (hit) => rule(hit, this.buildEngineContext(victim));
  }

  private applyEncounterArenaConfig(encounter: Encounter): void {
    // Prefer the cache-resolved config for this encounter's (base) kind — the
    // encounter-agnostic default. It carries real map-square loc collision plus
    // any declared dynamic locs, and is installed once the cache has loaded
    // (see useEncounterManager). Keyed by base kind so contract variants and
    // encounter re-entry always reinstall this encounter's own collision.
    const baseKind = baseEncounterKind(encounter.kind);
    const resolved = getResolvedArenaConfig(baseKind);
    if (resolved && (resolved.bounds !== null || resolved.walkableTiles !== null || resolved.collisionMap !== null)) {
      setArenaConfig(encounter.refineArenaConfig?.(resolved) ?? resolved, false);
      return;
    }

    // Otherwise the encounter's own config: a 'custom' encounter (e.g. Lobby),
    // or the pre-cache placeholder for an 'auto' encounter. Unbounded fallback
    // only when the encounter itself declares no constraints.
    const arenaConfig = encounter.getArenaConfig();
    const hasConstraints =
      arenaConfig.bounds !== null || arenaConfig.walkableTiles !== null || arenaConfig.collisionMap !== null;
    setArenaConfig(encounter.refineArenaConfig?.(arenaConfig) ?? arenaConfig, !hasConstraints);
  }

  /** Re-apply arena config after cache finishes loading (walkable tiles now available). */
  reapplyArenaConfig(): void {
    this.applyEncounterArenaConfig(this.encounter);
  }

  private getEncounterDefaultPlayerStart(encounter: Encounter): Coordinate {
    return encounter.getDefaultPlayerStart(this.mechanicsConfig);
  }

  /**
   * The tick-zero world an encounter's `configureRunStart` may rebuild. An actor added here is
   * registered as `initializeWorld` registers `createNpcs` ones; one removed vanishes without an event,
   * since it has done nothing yet.
   */
  private runStartContext(): EncounterRunStartContext {
    return {
      world: this.worldState,
      spawnNpc: (actor) => this.admitOpeningNpc(actor),
      despawnNpc: (npcId) => {
        const npc = this.worldState.getNpc(npcId);
        if (!npc) return;
        this.worldState.removeActor(npcId);
        // The practice HP control may have killed it before the run was set up again.
        this.pendingNpcDefeats = this.pendingNpcDefeats.filter((pending) => pending.actor !== npc);
        this.npcDefinitions.notifyDespawn(npc, this.buildNpcDefinitionContext());
      },
      placePlayer: (position) => {
        this.runStartPosition = [...position] as Coordinate;
        this.openOn(this.player(), position);
      },
    };
  }

  /** Stands an unstarted run's character on `tile`, as if its world had been built with them there. */
  private openOn(player: PlayerActor, tile: Readonly<Coordinate>): void {
    player.position = [tile[0], tile[1]];
    player.previousPosition = player.position;
    player.movementPath = [];
    player.isMoving = false;
    player.isRunning = false;
    player.facing = this.openingFacing();
    player.history.clear();
    player.history.set(SIMULATION_START_TICK, player.position);
    const occupancy = this.worldState.occupancy;
    occupancy.clear();
    for (const actor of this.worldState.actors.values()) occupancy.add(actor);
  }

  private admitOpeningNpc(npc: NpcActor): void {
    if (this.worldState.actors.has(npc.id)) throw new Error(`spawnNpc: duplicate actor id '${npc.id}'`);
    this.replayTakeoverWork?.admitNpcs(this.getNpcCount(), 1);
    this.npcDefinitions.validateActor(npc);
    this.applyEncounterMonsterStatOverride(npc);
    this.applyBossHealthHold(npc);
    delete npc.crawlMovement;
    delete npc.leapMovement;
    this.worldState.registerNpc(npc);
    npc.history.set(SIMULATION_START_TICK, npc.position);
  }

  private initializeWorld(playerStart: Coordinate, inventory: Inventory): void {
    this.user = createPlayerRuntime(PLAYER_ACTOR_ID, this.rollCombat, this.user.attackStylePerCategory);
    this.players = [
      this.user,
      ...this.runPartners.map((setup) => createPartnerRuntime(setup, this.partnerRandom(setup.slot))),
    ];
    this.worldState.tick = SIMULATION_START_TICK;
    this.worldState.pendingHits = [];
    this.worldState.nextHitSequence = 0;
    this.worldState.nextNpcProcessingOrder = 0;
    this.worldState.areaEffects = [];
    this.worldState.actors = new Map();
    this.worldState.occupancy.clear();
    this.worldState.groundItems = [];
    this.worldState.groundItemSeq = 0;
    // The run's setup chooses its intro (the Inferno lands only a run started on wave 1).
    const introConfig = this.setupIntro();
    this.startedIntro = introConfig;
    this.openingIntro = introConfig;
    this._introActive = introConfig !== null;

    const prepared = this.encounter.prepareInventory?.(inventory) ?? inventory;
    const player = createPlayerActor(PLAYER_ACTOR_ID, playerStart, this.configuredStats, prepared);
    player.outline = { color: packHsl(144, 246, 104), style: 'full' };
    player.facing = this.openingFacing();
    this.worldState.actors.set(player.id, player);
    this.worldState.occupancy.add(player);
    for (const who of this.players) if (who.partner !== null) this.addPartner(who, who.partner.setup);
    // Run setup first, so `createNpcs` opens the configured start (Inferno: wave 69's actors).
    if (this.encounter.configureRunStart) {
      this.encounter.configureRunStart(this.mechanicsConfig, this.runStartContext());
      // The setup can choose the run's opening stage, its arena and its modifiers.
      this.applyEncounterArenaConfig(this.encounter);
      this.encounterRules = this.encounter.getEngineRules?.();
    }
    const npcs = this.encounter.createNpcs(playerStart);
    this.replayTakeoverWork?.admitNpcs(0, npcs.length);
    for (const npc of npcs) {
      this.npcDefinitions.validateActor(npc);
      this.applyEncounterMonsterStatOverride(npc);
      this.applyBossHealthHold(npc);
      delete npc.crawlMovement;
      delete npc.leapMovement;
      this.worldState.registerNpc(npc);
      npc.history.set(SIMULATION_START_TICK, npc.position);
    }

    const maxHpReduction = this.encounterRules?.playerMaxHpReduction;
    for (const who of this.players) {
      const actor = this.actorOf(who);
      actor.history.set(SIMULATION_START_TICK, actor.position);
      if (maxHpReduction !== undefined && maxHpReduction > 0 && maxHpReduction <= 1) {
        actor.vitals.maxHp = Math.max(1, actor.vitals.maxHp - Math.floor(actor.vitals.maxHp * maxHpReduction));
        actor.vitals.hp = Math.min(actor.vitals.hp, actor.vitals.maxHp);
      }
    }
    // After the reduction, so the clamp uses the ceiling this encounter actually fights at.
    if (this.startHp !== undefined) {
      player.vitals.hp = Math.max(1, Math.min(Math.floor(this.startHp), player.vitals.maxHp));
    }
    for (const who of this.players) this.syncVitalsToStats(who);

    this.logEvent({
      tick: SIMULATION_START_TICK,
      type: EventType.TICK_START,
      playerPosition: [...player.position] as Coordinate,
    });

    this.tickEvents.setTick(SIMULATION_START_TICK);
    if (introConfig) {
      this.tickEvents.emit({
        type: 'intro_started',
        animationSeqId: introConfig.animationSeqId,
        landingPosition: [...playerStart] as Coordinate,
      });
    }
    this.commitTickEvents();
  }

  private commitTickEvents(): void {
    this.lastTickEvents = this.tickEvents.flush();
    this.committedEvents = this.lastTickEvents;
  }

  /** A partner's own roll stream. It is seeded from the run, so the user's never notices who else is in the fight. */
  private partnerRandom(slot: number): () => number {
    return mulberry32(fmix32(this.combatSeed ^ fmix32(PARTNER_STREAM_SALT + slot)));
  }

  private addPartner(who: PlayerRuntime, setup: PartnerSetup): void {
    const [x, y] = setup.startTile(this.mechanicsConfig);
    const partner = createPlayerActor(who.id, [x, y], setup.stats, []);
    // A role may start with its levels boosted.
    partner.stats = clonePlayerStats(setup.stats);
    partner.facing = this.openingFacing();
    partner.combatSupplies = cloneCombatSupplies(setup.loadout.supplies);
    this.worldState.actors.set(partner.id, partner);
    this.worldState.occupancy.add(partner);
    this.dressPartner(who, setup);
  }

  /** Puts an unstarted partner in its loadout, changed into what this run's setup opens in. */
  private dressPartner(who: PlayerRuntime, { loadout, opensIn }: PartnerSetup): void {
    const equipment = { ...loadout.equipment };
    const inventory = loadout.inventory.map((slot) => (slot === null ? null : { ...slot }));
    const worn = opensIn?.(this.mechanicsConfig) ?? {};
    for (const slot of Object.keys(worn) as (keyof PlayerEquipment)[]) {
      const at = inventory.findIndex((item) => item !== null && item.id === worn[slot]);
      if (at === -1) continue;
      const taken = equipment[slot];
      equipment[slot] = worn[slot];
      inventory[at] = taken === undefined ? null : { id: taken };
    }
    const partner = this.actorOf(who);
    partner.equipment = equipment;
    partner.inventory = inventory;
    this.recalculateEquipmentStats(who);
    this.syncAttackStyleForCurrentWeapon(who);
  }

  public setPlayerStats(stats: PlayerStats): void {
    this.configuredStats = cloneBaseStats(stats);
    const player = this.player();
    player.stats = cloneBaseStats(this.configuredStats);
    player.vitals = {
      hp: player.stats.hitpoints.current,
      maxHp: player.stats.hitpoints.max,
    };
    player.prayerState = {
      ...createDefaultPrayerState(),
      points: player.stats.prayer.current,
      maxPoints: player.stats.prayer.max,
    };
  }

  /** The user's character. A step that works on any character reads {@link actorOf} instead. */
  private player(): PlayerActor {
    return this.actorOf(this.user);
  }

  private actorOf(who: PlayerRuntime): PlayerActor {
    const actor = this.worldState.getPlayerById(who.id);
    if (!actor) {
      throw new Error(`Player actor '${who.id}' missing from world state`);
    }
    return actor;
  }

  /**
   * The mechanics in force for one character. The fight's own are everybody's; the practice aids and
   * account unlocks among them are the user's, and a partner has the defaults.
   */
  private mechanicsFor(who: PlayerRuntime): MechanicsConfig {
    return who === this.user ? this.mechanicsConfig : { ...this.mechanicsConfig, ...PARTNER_OWN_MECHANICS };
  }

  /** Whether `who` still takes turns. A dead user's run is over, but the tick they die on is played out. */
  private isActing(who: PlayerRuntime): boolean {
    return who === this.user || this.actorOf(who).alive;
  }

  private logEvent(event: SimulationEvent): void {
    this.eventLog.push(event);
  }

  /** The event log is the user's own; what happens to a partner is in the events and the damage history. */
  private logPlayerEvent(who: PlayerRuntime, event: SimulationEvent): void {
    if (who === this.user) this.logEvent(event);
  }

  /** An event about one character: a partner's says whose it is, the user's as it always has. */
  private emitPlayerEvent(who: PlayerRuntime, event: EmittableGameEvent<OwnedPlayerEvent>): void {
    this.tickEvents.emit({ ...event, ...eventOwner(who.id) });
  }

  private emitPlayerHitsplat(who: PlayerRuntime, splat: { amount: number; hitsplatType: HitsplatType }): void {
    this.tickEvents.emit({
      type: 'hitsplat_spawned',
      targetId: who.id,
      ...splat,
      ...(who === this.user ? {} : { otherSource: true }),
    });
  }

  private sendGameMessage(who: PlayerRuntime, segments: readonly OverheadTextSegment[]): void {
    sendGameMessage(this.tickEvents, this.actorOf(who), segments);
  }

  /**
   * advanceTick records one entry per actor per tick, so a single delete keeps
   * each history Map bounded to the window. These maps are unused by production
   * rendering (a recent trail + a couple of unit tests); bounding them keeps
   * every SimulationState — and therefore every replay-frame structuredClone —
   * O(1) instead of O(N), fixing the long-session OOM.
   */
  private recordActorHistory(history: Map<TickNumber, Coordinate>, tick: number, position: Coordinate): void {
    history.set(tick, position);
    history.delete(tick - ACTOR_HISTORY_WINDOW_TICKS);
  }

  /**
   * Remove dead, non-boss transient actors (e.g. exploded void flares) a short
   * grace period after death. They are no longer simulated, and the renderer
   * captures their death/fade animation into its own dyingInstances map the
   * first frame it sees alive=false — so pruning here does not cut the visual.
   * Left in worldState.actors they would accumulate without bound AND bloat
   * every replay-frame snapshot's npc list (each frame deep-clones state.npcs),
   * a primary long-session memory leak.
   */
  private pruneDeadActors(currentTick: number): void {
    let toRemove: NpcActor[] | null = null;
    for (const actor of this.worldState.actors.values()) {
      if (actor.alive || actor.kind !== 'npc') continue;
      const npc = actor as NpcActor;
      const graceStart = pruneGraceStartTick(npc);
      if (npc.role === 'boss' || npc.retainAfterDeath || graceStart === undefined) continue;
      if (currentTick - graceStart < DEAD_ACTOR_PRUNE_GRACE_TICKS) continue;
      if (toRemove === null) {
        toRemove = [];
      }
      toRemove.push(npc);
    }
    if (!toRemove) return;
    for (const npc of toRemove) {
      if (!isCurrentActorInstance(this.worldState, npc) || npc.alive) continue;
      const graceStart = pruneGraceStartTick(npc);
      if (npc.role === 'boss' || npc.retainAfterDeath || graceStart === undefined) continue;
      if (currentTick - graceStart < DEAD_ACTOR_PRUNE_GRACE_TICKS) continue;
      this.worldState.removeActor(npc.id);
      this.npcDefinitions.notifyDespawn(npc, this.buildNpcDefinitionContext());
    }
  }

  /**
   * The player's mechanics. A run override from `reset` stays on top of them until the next reset. True
   * where a tick-zero edit of the run's setup replaced the opening's boss, and so any phase preset
   * applied to him ({@link applyBossHpPreset}).
   */
  public setMechanicsConfig(config: Partial<MechanicsConfig>): boolean {
    const bossBefore = this.practiceBoss();
    const setupKeys = this.encounter.runStartMechanicsKeys ?? [];
    const setupBefore = setupKeys.map((key) => this.mechanicsConfig[key]);
    const openingFacingBefore = this.openingFacing();
    this.playerMechanicsConfig = { ...config };
    this.mergeMechanicsConfig();
    if (this.worldState.tick === SIMULATION_START_TICK) {
      this.openingMechanicsConfig = this.mechanicsConfig;
      // Before the run setup, which finds the partners on their start tiles, as when the world is built.
      for (const who of this.players) {
        if (who.partner === null) continue;
        const partner = this.actorOf(who);
        const [x, y] = who.partner.setup.startTile(this.mechanicsConfig);
        if (partner.position[0] !== x || partner.position[1] !== y) this.openOn(partner, [x, y]);
        if (who.partner.setup.opensIn) this.dressPartner(who, who.partner.setup);
      }
      if (this.encounter.configureRunStart) {
        this.encounter.configureRunStart(this.mechanicsConfig, this.runStartContext());
        // A changed setup can open another stage with its own arena (Sol Heredit's fence or the
        // open waves floor); an unchanged one keeps the installed arena.
        if (setupKeys.some((key, index) => this.mechanicsConfig[key] !== setupBefore[index])) {
          this.applyEncounterArenaConfig(this.encounter);
        }
        // The setup can also change the modifiers in force.
        this.refreshEncounterRules(true);
      }
      this.reopenIntro();
      // A dropped intro, or a setup with a facing of its own, turns the unstarted players to it.
      const openingFacing = this.openingFacing();
      if (openingFacing !== openingFacingBefore) {
        for (const who of this.players) this.actorOf(who).facing = openingFacing;
      }
    }
    // Unlock toggles are not changed mid-fight from the UI, but replay takeover applies the
    // viewer's settings to a recorded run, which can lock a prayer the recording had lit.
    if (this.worldState.getPlayer() !== null) {
      for (const who of this.players) {
        const mechanics = this.mechanicsFor(who);
        this.removeBoostPrayers(who, this.worldState.tick, (prayer) => !isPrayerUnlocked(prayer, mechanics));
      }
    }
    return this.practiceBoss() !== bossBefore;
  }

  private setupIntro(): EncounterIntroConfig | null {
    return this._introEnabled ? this.encounter.getIntroConfig(this.mechanicsConfig) : null;
  }

  /**
   * A tick-zero setup edit (the practice pane saves a start wave as it is typed, and an unstarted run
   * takes it up) keeps the run's started intro while the new setup opens with the same one, and drops
   * it otherwise: no landing message on tick 1, and the setup's own opening facing. It never starts or
   * swaps an intro, and one already playing plays out: the animation is the renderer's, the countdown
   * waits on it, and starting one per keystroke would land a player typing "12" on wave 1. A replay
   * takes the same path, since reconstruction applies the first frame's setup at tick 0.
   */
  private reopenIntro(): void {
    const intro = this.setupIntro();
    const started = this.startedIntro;
    const kept =
      intro !== null &&
      started !== null &&
      intro.facingAngle === started.facingAngle &&
      intro.animationSeqId === started.animationSeqId &&
      intro.message === started.message
        ? started
        : null;
    this.openingIntro = kept;
  }

  /**
   * Keep this run's setup (the encounter's `runStartMechanicsKeys`, as configured now) over any player
   * mechanics set later, until the next reset. A reconstructed run calls this: its start is the
   * recording's, and a tick-zero `setMechanicsConfig` must not reconfigure it from the viewer's setup.
   */
  public keepRunStartSetup(): void {
    const setup = Object.fromEntries(
      (this.encounter.runStartMechanicsKeys ?? []).map((key) => [key, this.mechanicsConfig[key]]),
    );
    this.runMechanicsOverride = { ...this.runMechanicsOverride, ...setup };
    this.mergeMechanicsConfig();
  }

  private mergeMechanicsConfig(): void {
    this.mechanicsConfig = mergeMechanicsConfig(this.getEncounterDefaultMechanicsConfig(), {
      ...this.playerMechanicsConfig,
      ...this.runMechanicsOverride,
    });
    for (const npc of this.worldState.getNpcs()) this.applyBossHealthHold(npc);
  }

  public getEncounterDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return this.encounter.getDefaultMechanicsConfig();
  }

  /**
   * Replace the floor wholesale. For replay takeover, which rebuilds a world from a
   * recorded snapshot; the id sequence is advanced past everything restored so a
   * later drop cannot collide with a pile that came from the snapshot.
   */
  public setGroundItems(groundItems: readonly GroundItem[]): void {
    this.worldState.groundItems = groundItems.map((item) => ({
      ...item,
      position: [item.position[0], item.position[1]] as Coordinate,
    }));
    for (const item of this.worldState.groundItems) {
      const sequence = Number.parseInt(item.id.replace(/^gi-/, ''), 10);
      if (Number.isFinite(sequence) && sequence > this.worldState.groundItemSeq) {
        this.worldState.groundItemSeq = sequence;
      }
    }
  }

  public setInventory(inventory: Inventory): void {
    this.player().inventory = this.encounter.prepareInventory?.(inventory) ?? inventory;
    this.recalculateEquipmentStats(this.user);
  }

  public setCombatSupplies(supplies: CombatSupplies): void {
    const player = this.player();
    const previousSpellbook = player.combatSupplies.spellbook;
    player.combatSupplies = cloneCombatSupplies(supplies);
    if (player.combatSupplies.spellbook !== previousSpellbook) {
      // The player's own book changed under the borrowed one, so there is nothing left to return to.
      spendSpellbookSwap(player);
      this.syncAttackStyleForCurrentWeapon(this.user);
    }
  }

  public getCombatSupplies(): CombatSupplies {
    return cloneCombatSupplies(this.player().combatSupplies);
  }

  /**
   * Set the autocast spell without disturbing the rest of the loadout's supplies. Whether it was taken: a borrowed
   * spellbook cannot set one (policy), and neither can a click a Spellbook Swap drops.
   */
  public setSelectedSpell(spellName: string | null): boolean {
    return this.selectSpell(this.user, spellName);
  }

  private selectSpell(who: PlayerRuntime, spellName: string | null): boolean {
    const player = this.actorOf(who);
    if (player.swappedSpellbook !== undefined || this.dropsClicks(who, this.worldState.tick + 1)) return false;
    player.combatSupplies = { ...player.combatSupplies, selectedSpell: spellName };
    return true;
  }

  public swapInventorySlots(indexA: number, indexB: number): void {
    this.swapSlots(this.user, indexA, indexB);
  }

  private swapSlots(who: PlayerRuntime, indexA: number, indexB: number): void {
    const player = this.actorOf(who);
    if (indexA === indexB) return;
    if (indexA < 0 || indexA >= player.inventory.length) return;
    if (indexB < 0 || indexB >= player.inventory.length) return;
    const newInventory = [...player.inventory];
    const temp = newInventory[indexA];
    newInventory[indexA] = newInventory[indexB];
    newInventory[indexB] = temp;
    player.inventory = newInventory;
  }

  public previewInventoryAfterEquipFromInventory(
    inventoryIndex: number,
    slot: keyof PlayerEquipment,
  ): Inventory | null {
    return (
      this.previewEquipFromInventoryState(this.player().inventory, this.player().equipment, inventoryIndex, slot)
        ?.inventory ?? null
    );
  }

  public previewEquipFromInventoryState(
    inventory: Inventory,
    equipment: PlayerEquipment,
    inventoryIndex: number,
    slot: keyof PlayerEquipment,
  ): InventoryEquipmentPreview | null {
    const invItem = inventory[inventoryIndex];
    if (!invItem) return null;

    const nextInventory = [...inventory];
    const equippingTwoHanded = slot === 'weapon' && this.isTwoHanded(invItem.id);
    const equippingShieldWhile2H =
      slot === 'shield' && equipment.weapon !== undefined && this.isTwoHanded(equipment.weapon);

    if (equippingTwoHanded) {
      const existingWeaponId = equipment.weapon;
      const existingShieldId = equipment.shield;
      if (existingShieldId !== undefined) {
        const emptySlots = this.countEmptySlotsInInventory(inventory, inventoryIndex);
        const availableForShield = emptySlots - (existingWeaponId !== undefined ? 1 : 0);
        if (availableForShield < 1) return null;
      }
      nextInventory[inventoryIndex] = existingWeaponId !== undefined ? { id: existingWeaponId } : null;
      if (existingShieldId !== undefined) {
        const emptyIndex = nextInventory.indexOf(null);
        if (emptyIndex !== -1) nextInventory[emptyIndex] = { id: existingShieldId };
      }
      return {
        inventory: nextInventory,
        equipment: { ...equipment, weapon: invItem.id, shield: undefined },
      };
    }

    if (equippingShieldWhile2H) {
      const existing2HId = equipment.weapon;
      const existingShieldId = equipment.shield;
      if (existing2HId !== undefined) {
        const emptySlots = this.countEmptySlotsInInventory(inventory, inventoryIndex);
        const availableFor2H = emptySlots - (existingShieldId !== undefined ? 1 : 0);
        if (availableFor2H < 1) return null;
      }
      nextInventory[inventoryIndex] = existingShieldId !== undefined ? { id: existingShieldId } : null;
      if (existing2HId !== undefined) {
        const emptyIndex = nextInventory.indexOf(null);
        if (emptyIndex !== -1) nextInventory[emptyIndex] = { id: existing2HId };
      }
      return {
        inventory: nextInventory,
        equipment: { ...equipment, weapon: undefined, shield: invItem.id },
      };
    }

    const existingItemId = equipment[slot];
    nextInventory[inventoryIndex] = existingItemId !== undefined ? { id: existingItemId } : null;
    return {
      inventory: nextInventory,
      equipment: { ...equipment, [slot]: invItem.id },
    };
  }

  public previewInventoryAfterUnequip(slot: keyof PlayerEquipment): Inventory | null {
    return this.previewUnequipState(this.player().inventory, this.player().equipment, slot)?.inventory ?? null;
  }

  public previewUnequipState(
    inventory: Inventory,
    equipment: PlayerEquipment,
    slot: keyof PlayerEquipment,
  ): InventoryEquipmentPreview | null {
    const itemId = equipment[slot];
    if (itemId === undefined) return null;
    const emptyIndex = inventory.indexOf(null);
    if (emptyIndex === -1) return null;
    const nextInventory = [...inventory];
    nextInventory[emptyIndex] = { id: itemId };
    return {
      inventory: nextInventory,
      equipment: { ...equipment, [slot]: undefined },
    };
  }

  /**
   * Client-prediction preview of the inventory after equipping ammo from a slot.
   * Mirrors the authoritative `equip_ammo` tick handler: merging onto a matching
   * equipped stack empties the slot, otherwise the previously equipped ammo swaps
   * back into it. Pure: returns the projected inventory (equipped ammo lives in
   * combat supplies, not equipment). Returns null when the slot is empty.
   */
  private previewEquipAmmoFromInventory(
    inventory: Inventory,
    supplies: CombatSupplies,
    inventoryIndex: number,
  ): Inventory | null {
    const inventoryAmmo = inventory[inventoryIndex];
    if (!inventoryAmmo) return null;
    const equippedAmmo = supplies.equippedAmmo;
    const nextInventory = [...inventory];
    if (equippedAmmo?.id === inventoryAmmo.id) {
      nextInventory[inventoryIndex] = null;
    } else {
      nextInventory[inventoryIndex] = equippedAmmo === null ? null : { ...equippedAmmo };
    }
    return nextInventory;
  }

  public advanceTick(playerClickTarget: Coordinate): void {
    if (!this.canAdvance()) {
      return;
    }
    const work = this.replayTakeoverWork;
    work?.beginTick(this.getNpcCount(), this.livingPartnerCount());
    try {
      this.advanceTickUnchecked(playerClickTarget);
    } finally {
      work?.endTick();
    }
  }

  public getNpcCount(): number {
    return this.worldState.actors.size - this.players.length;
  }

  private livingPartnerCount(): number {
    return this.players.filter((who) => who.partner !== null && this.isActing(who)).length;
  }

  public releaseReplayTakeoverLimits(): void {
    this.replayTakeoverWork = undefined;
  }

  public continueEventIdsAfter(eventId: number): void {
    this.tickEvents.continueAfter(eventId);
  }

  private advanceTickUnchecked(playerClickTarget: Coordinate): void {
    const player = this.player();
    // Before the tick starts, as the user's own inputs are given.
    this.playPartners();
    const nextTick = this.worldState.tick + 1;
    for (const who of this.players) {
      // Captured before anything can spend it — `tickSpecialAttack` needs the bar as it stood at the
      // START of the tick to decide whether a regen cycle was running at all.
      who.specEnergyAtTickStart = this.actorOf(who).specialAttack.energy;
      // Before anything that can return early or set it, so it only ever answers for this tick.
      who.walkTargetDiscarded = false;
      // Kept a tick past its delay, on which a second cast is still refused.
      if (who.spellbookSwap !== null && nextTick > who.spellbookSwap.castTick + SPELLBOOK_SWAP_DELAY_TICKS + 1) {
        who.spellbookSwap = null;
      }
      who.bandPosition = this.actorOf(who).position;
      // The last tick's clicks were its own: the tick-start hook runs before this tick takes any.
      who.encounterInputs = createEncounterInputs();
    }

    this.worldState.tick = nextTick;
    this.tickEvents.setTick(nextTick);
    this.combatSystem.judgeImpactStartPrayers(this.worldState);

    this.logEvent({
      tick: nextTick,
      type: EventType.TICK_START,
      playerPosition: [...player.position] as Coordinate,
    });

    const landingMessage = this.openingIntro?.message;
    if (nextTick === SIMULATION_START_TICK + 1 && landingMessage !== undefined) {
      this.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [{ text: landingMessage }] });
    }

    // First, so whatever a command spawns carries this tick and exists in its first snapshot.
    this.runPendingEncounterCommands();
    this.thrallSystem.releaseNotices(nextTick);

    const rules = this.getEncounterRules();
    if (rules?.onTickStart) {
      const result = rules.onTickStart(this.buildPlayerLockContext(this.user));
      const fail = this.processHookResult(result);
      if (fail) {
        this.applyFailCondition(fail, nextTick);
        this.thrallSystem.despawnAll('owner-died');
        this.commitTickEvents();
        return;
      }
    }

    for (const who of this.players) if (this.isActing(who)) this.runPlayerInput(who, nextTick);

    const encounterMechanics = this.getEncounterMechanics();
    const npcMovements = new Map<string, NpcMovementInfo>();
    const prePlayerMoveCtx = this.buildEncounterCtx(npcMovements);

    for (const damage of this.encounter.resolveHazards(prePlayerMoveCtx, encounterMechanics)) {
      this.applyEnvironmentalDamage(damage);
    }

    this.processNpcBand(prePlayerMoveCtx, encounterMechanics, npcMovements);

    this.processPlayerQueueBand();
    for (const who of this.players) if (this.isActing(who)) this.runPlayerTimers(who, nextTick);
    for (const who of this.players) {
      if (!this.isActing(who)) this.restPartner(who, nextTick);
      else this.runPlayerTurn(who, nextTick, this.walkTargetOf(who) ?? playerClickTarget, npcMovements);
    }

    const postPlayerMoveCtx = this.buildEncounterCtx(npcMovements);
    for (const damage of this.encounter.processPostTick(postPlayerMoveCtx, encounterMechanics)) {
      this.applyEnvironmentalDamage(damage);
    }
    for (const who of this.players) if (this.isActing(who)) this.tickPlayerRunEnergy(who);

    // BAND 5 — POST. Adjudication must see every same-tick damage source, and
    // pruning must follow it so encounter callbacks can still inspect the dead.
    this.adjudicateNpcDefeats(postPlayerMoveCtx);
    for (const who of this.players) if (this.isActing(who)) this.expireTimedProtectionPrayer(who, nextTick);
    if (!player.alive) this.thrallSystem.despawnAll('owner-died');
    this.pruneDeadActors(nextTick);
    // Last, since anything in the tick can take the walk away (a shove, a teleport, a bind).
    for (const { spellbookSwap, walkTargetDiscarded } of this.players) {
      if (spellbookSwap !== null && walkTargetDiscarded) spellbookSwap.walkTarget = null;
    }

    this.commitTickEvents();
    this.showPartnersTheTick();
  }

  /** The ground click a partner is still walking to, or where it stands; null for the user, whose caller keeps it. */
  private walkTargetOf(who: PlayerRuntime): Coordinate | null {
    return who.partner === null ? null : (who.partner.walkTarget ?? this.actorOf(who).position);
  }

  /** Shows every living partner the tick just committed. They read one snapshot, taken before anyone decides. */
  private showPartnersTheTick(): void {
    const living = this.players.filter((who) => who.partner !== null && this.isActing(who));
    if (living.length === 0) return;
    for (const who of living) {
      if (who.partner !== null && who.walkTargetDiscarded) who.partner.walkTarget = null;
    }
    const state = this.getState();
    for (const { id, partner } of living) {
      if (partner === null) continue;
      partner.controller?.observe({ state, events: this.committedEvents, self: this.getCharacterState(id) });
      partner.decided = null;
    }
  }

  /**
   * Has one partner that has not done so yet decide on what it last saw, so that the next tick need not wait for it. A
   * live loop calls this between ticks, once a frame. It changes nothing but when the work is done: a partner's view is
   * its own copy of the tick, and nothing decided is applied before the next one.
   */
  public decideAhead(): void {
    if (!this.canAdvance()) return;
    const who = this.players.find((one) => one.partner?.decided === null && this.isActing(one));
    if (who?.partner?.controller) who.partner.decided = who.partner.controller.decide();
  }

  /**
   * Every partner decides on what it last saw, and only then is anything any of them chose applied: none
   * can answer another's input before the game does. Runs before the tick number moves on, as the user's
   * inputs do. Those {@link decideAhead} did not reach decide here.
   */
  private playPartners(): void {
    // The opening tick is shown late, since the caller may still be setting the run up after it is built.
    if (this.worldState.tick === SIMULATION_START_TICK) {
      for (const { partner } of this.players)
        if (partner !== null) partner.controller = partner.setup.createController();
      this.showPartnersTheTick();
    }
    const decided = this.players.flatMap((who) => {
      const { partner } = who;
      return partner?.controller && this.isActing(who)
        ? [{ who, inputs: partner.decided ?? partner.controller.decide() }]
        : [];
    });
    for (const { who, inputs } of decided) {
      for (const input of inputs) {
        const walk = applyPlayerInput(this.controlsOf(who), input);
        if (who.partner !== null && walk !== undefined) who.partner.walkTarget = walk === null ? null : [...walk];
      }
    }
  }

  /** What {@link applyPlayerInput} drives, for one partner. */
  private controlsOf(who: PlayerRuntime): PlayerInputEngine {
    return {
      applyAction: (action) => {
        if (!isPartnerControl(action)) throw new Error(`'${action.type}' is not one of a simulated partner's controls`);
        this.applyPlayerAction(who, action);
      },
      getGroundItem: (id) => this.getGroundItem(id),
      getLocInteractionDestination: (key) => this.locDestinationFor(who, key),
      acceptsEncounterInput: (input) => this.acceptsInputFrom(who, input),
    };
  }

  /**
   * One player character's own data, as whatever plays it is shown it: a partner's controller, or a role
   * put in the user's place. The actor is live, so read it before the next tick. The user's `walkTarget` is
   * null here, since {@link advanceTick}'s caller keeps it. Throws for anyone who is not a player character.
   */
  public getCharacterState(actorId: ActorId): CharacterState {
    const who = this.runtimeOf(actorId);
    if (who === undefined) throw new Error(`'${actorId}' is not a player character of this fight`);
    const actor = this.actorOf(who);
    return {
      actor,
      walkTarget: who.partner?.walkTarget ?? null,
      nextAttackTick: this.getPlayerNextAttackTick(who.id),
      // Ticks an encounter has already taken off the running attack delay (Yama's perfect dodge).
      attackSpeedup: this.combatSystem.getAppliedAttackSpeedup(who.id),
      combat: resolvePlayerAttackParams(actor, { world: this.worldState, encounterRules: this.getEncounterRules() }),
      next: this.nextTickOf(who),
      objects: this.getLocInteractionTargets()
        .filter(({ key }) => this.acceptsInputFrom(who, { kind: 'locInteraction', key }))
        .map(({ key }) => key),
    };
  }

  /** A dead partner's tick: it stays where it fell. */
  private restPartner(who: PlayerRuntime, tick: number): void {
    const actor = this.actorOf(who);
    actor.previousPosition = actor.position;
    actor.movementPath = [];
    actor.isMoving = false;
    actor.isRunning = false;
    this.recordActorHistory(actor.history, tick, actor.position);
  }

  /**
   * A partner's death ends only that partner: no more turns, no tile held, nothing left in hand. Hits it
   * has in flight follow their own `sourceDeathPolicy`. Whoever calls this announces the death.
   */
  private endPartner(who: PlayerRuntime, partner: PartnerSeat, tick: number): void {
    const actor = this.actorOf(who);
    actor.alive = false;
    partner.diedTick = tick;
    partner.walkTarget = null;
    this.endPlayerInteraction(who);
    actor.pendingInputOps = [];
    who.pendingEncounterInputs = createEncounterInputs();
    actor.blocksNpcMovement = false;
    this.worldState.occupancy.remove(actor);
  }

  private partnerState(who: PlayerRuntime, { setup, diedTick }: PartnerSeat): PartnerState {
    const actor = this.actorOf(who);
    const forced = actor.forcedMove?.tick === this.worldState.tick ? actor.forcedMove : undefined;
    return {
      id: who.id,
      roleId: setup.roleId,
      label: setup.label,
      alive: actor.alive,
      ...(diedTick === null ? {} : { diedTick }),
      hp: actor.vitals.hp,
      maxHp: actor.vitals.maxHp,
      position: actor.position,
      previousPosition: actor.previousPosition,
      movementPath: actor.movementPath,
      ...(forced === undefined
        ? {}
        : {
            forcedMove: { from: forced.from, to: forced.to, ...(forced.stumble ? { stumble: true as const } : {}) },
          }),
      facingAngle: actor.facing,
      isMoving: actor.isMoving,
      isRunning: actor.isRunning,
      equipment: { ...actor.equipment },
      activePrayer: actor.activePrayer,
      attackTarget: actor.attackTarget,
    };
  }

  /**
   * Whether the encounter has this player stunned: no movement or attacks, though they can still pray,
   * eat, drink and switch gear. The action lock already drops everything, so the stun is only read
   * outside it.
   */
  private isPlayerStunned(who: PlayerRuntime, tick: number): boolean {
    return (
      tick >= who.actionsUnlockTick &&
      resolveDynamic(this.getEncounterRules()?.playerStunned, this.buildEngineContext(who)) === true
    );
  }

  /** BAND 2 — INPUT. Every client op one player made for this tick, in click order. */
  private runPlayerInput(who: PlayerRuntime, tick: number): void {
    const player = this.actorOf(who);
    // For a Spellbook Swap among this tick's clicks, so read before them.
    const chasedNpcId = player.isMoving ? (player.pendingNpcInteraction ?? player.attackTarget) : null;
    // A locked player loses this tick's inputs and walk; everything else runs on.
    if (tick < who.actionsUnlockTick) {
      player.pendingInputOps = [];
      who.pendingEncounterInputs = createEncounterInputs();
      this.endPlayerInteraction(who);
    }
    who.stunned = this.isPlayerStunned(who, tick);
    if (who.stunned) {
      who.walkTargetDiscarded = true;
      player.pendingInputOps = player.pendingInputOps.filter(
        (op) => op.type !== 'attack_target' && op.type !== 'pickup_ground_item' && op.type !== 'loc_interaction',
      );
      player.pendingItemPickup = null;
      player.pendingLocInteraction = undefined;
      clearPlayerAttackIntent(player);
    }

    // A Spellbook Swap drops the clicks of its delay but keeps the prayer clicks, which wait in the queue
    // for the tick it ends on.
    let heldPrayerClicks: PendingInputOp[] = [];
    if (this.dropsClicks(who, tick)) {
      who.pendingEncounterInputs = createEncounterInputs();
      player.pendingInputOps = player.pendingInputOps.filter(isPrayerOp);
      if (this.isDelayed(who, tick)) {
        heldPrayerClicks = player.pendingInputOps;
        player.pendingInputOps = [];
      }
    }

    who.redemptionDamageCap = undefined;
    if (tick === 1) wearBulwarkBlockIntoFight(player, tick);
    this.processInputBand(who, tick);
    updateBulwarkBlock(this.actorOf(who), tick);
    if (who.spellbookSwap?.castTick === tick) who.spellbookSwap.chasedNpcId = chasedNpcId;
    player.pendingInputOps.push(...heldPrayerClicks);

    // A self-damage item applied its HP loss mid-FIFO, where a worn Phoenix necklace answers it
    // (`applyItemOp`) but Redemption cannot, because a prayer clicked after the item was not lit yet.
    // Resolve it now, with the band drained and before any other damage source runs: deferring further
    // would let a hazard or NPC hit land in between and kill a player whose proc was already earned.
    if (who.selfDamageHitPending !== null) {
      const { hpBeforeStall } = who.selfDamageHitPending;
      who.selfDamageHitPending = null;
      this.tryRedemption(tick, who, hpBeforeStall);
    }

    who.encounterInputs = who.pendingEncounterInputs;
    who.pendingEncounterInputs = createEncounterInputs();
    who.bandPosition = player.position;
  }

  /** The player's timers, then what the tick's hits and hazards leave of the actions they had in hand. */
  private runPlayerTimers(who: PlayerRuntime, tick: number): void {
    const player = this.actorOf(who);
    this.processPlayerTimerBand(who, tick);
    const attackTargetBeforeBlock = player.attackTarget;
    if (cancelBlockedPlayerAttack(player, this.worldState)) this.emitAttackRefusal(who, attackTargetBeforeBlock);

    // A stun applied since the tick started (a hazard, an NPC turn, a hit from the player's queue)
    // already blocks this tick's walk and attack, because all of those act before the player does.
    // The prayer, food and gear inputs the input band ran this tick stand.
    if (!who.stunned && this.isPlayerStunned(who, tick)) {
      who.stunned = true;
      who.walkTargetDiscarded = true;
      player.pendingItemPickup = null;
      player.pendingLocInteraction = undefined;
      clearPlayerAttackIntent(player);
    }
  }

  /** BAND 4 — PLAYER. One player's pickup, movement, attack and interaction, in that order. */
  private runPlayerTurn(
    who: PlayerRuntime,
    tick: number,
    walkTarget: Coordinate,
    npcMovements: ReadonlyMap<string, NpcMovementInfo>,
  ): void {
    const player = this.actorOf(who);
    const swap = who.spellbookSwap;
    const delayed = this.isDelayed(who, tick);
    if (swap?.castTick === tick) {
      swap.walkTarget = sameTile(walkTarget, player.position) ? null : [...walkTarget];
    } else if (swap !== null && this.dropsClicks(who, tick)) {
      // Whatever the caller sends now is a click the delay dropped.
      walkTarget = swap.walkTarget ?? player.position;
    }
    // Pre-move interaction. Runs before the step below because standing
    // on the tile is a precondition, not something this tick's step can satisfy: clicking a
    // pile you are already on takes one tick, walking to one takes the arrival tick plus one.
    if (!delayed) this.processItemPickup(who);

    // A bound player drops the walk target, keeping the attack intent (EncounterContext.bindPlayerMovementUntil).
    if (tick < who.movementUnbindTick) who.walkTargetDiscarded = true;
    this.refuseBulwarkAttack(who, player, tick);
    const npc = this.getNpcInteractionTarget(who, player);
    const loc = this.getLocInteractionTarget(player);
    this.movePlayer(who, player, tick, walkTarget, npc, loc);
    if (swap !== null) swap.walking = player.isMoving;

    player.zoryasFlow = tickZoryasFlowExpiry(player.zoryasFlow, tick);

    // Post-move interaction. A forced move holds it for the tick, target kept, so an
    // attack due now fires next tick (Great Olm Crystal Burst recordings: 0 of 16 fired on the shove).
    // Its discarded walk target already held the step and the NPC interaction.
    // A Spellbook Swap holds it too, and the target clicked before it is attacked as the delay ends.
    if (player.forcedMove?.tick !== tick && !delayed) this.runPlayerAttack(who, player);
    // After the attack band, so an axe attack on the decay tick re-arms the clock (and rolls with
    // every stack) before any stack can decay.
    player.soulreaper = tickSoulreaperDecay(player.soulreaper, tick);

    who.bandPosition = player.position;
    if (delayed || who.walkTargetDiscarded || (npc === null && loc === null)) return;
    const ctx = this.buildEncounterCtx(npcMovements);
    if (npc) {
      // An NPC option sets the player's face target, as an attack does (`facePlayerTowardNpc`): every
      // tick the interaction waits, over the steps just taken, and on the tick it resolves. Nothing
      // re-faces the NPC after that, so the facing holds until the player moves or acts. Observed for
      // the Great Olm's Douse (RSProx and live kills; great-olm-facts-spec.md) and taken as the game's
      // rule for every NPC interaction.
      facePlayerTowardNpc(player, npc);
      if (this.isInNpcInteractionReach(player.position, npc, this.npcInteractionReach(who, npc))) {
        player.pendingNpcInteraction = undefined;
        this.encounter.onNpcInteraction?.({ kind: 'npcInteraction', targetId: npc.id }, ctx, who.id);
      }
    }
    // An object is used on the tick the player stands on one of its approach tiles after moving:
    // the arrival tick, or the next tick for a click made while already standing there. The NPC
    // interaction above can have ended the walk meanwhile.
    if (
      loc &&
      !who.walkTargetDiscarded &&
      loc.approachTiles.some(([x, y]) => x === player.position[0] && y === player.position[1])
    ) {
      player.pendingLocInteraction = undefined;
      this.encounter.onLocInteraction?.({ kind: 'locInteraction', key: loc.key }, ctx, who.id);
    }
  }

  /** Drops an attack Dinh's bulwark does not allow, before any step toward its target: the player only turns to it. */
  private refuseBulwarkAttack(who: PlayerRuntime, player: PlayerActor, tick: number): void {
    if (!player.alive || player.attackTarget === null || !player.attackInteractionActive) return;
    const refusal = bulwarkAttackRefusal(player, tick);
    const target = this.worldState.getNpc(player.attackTarget);
    if (refusal === undefined || !target || !canPlayerStartAttackOn(player, target)) return;
    facePlayerTowardNpc(player, target);
    clearPlayerAttackIntent(player);
    who.walkTargetDiscarded = true;
    if (refusal === 'message') this.sendGameMessage(who, [{ text: 'Your bulwark gets in the way.' }]);
  }

  /** One player's steps for the tick: to an object, an NPC or an attack target in hand, else the walk target. */
  private movePlayer(
    who: PlayerRuntime,
    player: PlayerActor,
    tick: number,
    walkTarget: Coordinate,
    interactionNpc: NpcActor | null,
    interactionLoc: EncounterLocInteractionTarget | null,
  ): void {
    const from = player.position;
    const effectiveRunning = player.ctrlClickOverride ? !player.isRunEnabled : player.isRunEnabled;
    const shouldRun = effectiveRunning && player.runEnergy.energy > 0;

    let movementResult: MovementResult;
    const obstacleRule = this.getEncounterRules()?.playerPathObstacle;
    const obstacle =
      obstacleRule === undefined ? undefined : resolveDynamic(obstacleRule, this.buildEngineContext(who));
    const attackNpc = player.attackTarget ? this.worldState.actors.get(player.attackTarget) : undefined;
    // Locked, bound, stunned or teleported earlier this tick: the walk target is no longer the player's to follow.
    // A player who stood as they cast Spellbook Swap, or whose walk has since ended, stands until its delay does.
    // On the cast tick itself they set off for a tile or an object, but not for an NPC they were not walking to.
    const swap = who.spellbookSwap;
    const npcId = player.pendingNpcInteraction ?? player.attackTarget;
    const standsOutSwap =
      swap !== null &&
      this.isDelayed(who, tick) &&
      (tick === swap.castTick ? npcId !== null && npcId !== swap.chasedNpcId : !swap.walking);
    if (who.walkTargetDiscarded || standsOutSwap) {
      movementResult = { position: [...player.position] as Coordinate, stepTiles: [] };
    } else if (interactionLoc) {
      // The route is the engine's, not the click target's: the nearest approach tile from here.
      movementResult = playerMoveToApproachTiles(player.position, interactionLoc.approachTiles, shouldRun, obstacle);
    } else if (interactionNpc) {
      // Already in a widened reach (a ranged Douse), the player stays put; cardinal contact keeps
      // the route, which is empty beside the NPC anyway.
      const reach = this.npcInteractionReach(who, interactionNpc);
      movementResult =
        reach !== DEFAULT_NPC_INTERACTION_REACH && this.isInNpcInteractionReach(player.position, interactionNpc, reach)
          ? { position: [...player.position] as Coordinate, stepTiles: [] }
          : playerMoveToNpc(player.position, interactionNpc.position, interactionNpc.size, shouldRun, obstacle);
    } else if (attackNpc !== undefined && canPlayerStartAttackOn(player, attackNpc) && attackNpc.kind === 'npc') {
      const npc = attackNpc as NpcActor;
      const { attackRange, meleeReach } = resolvePlayerAttackParams(player, {
        world: this.worldState,
        encounterRules: this.getEncounterRules(),
      });
      const underNpc = isUnderNpc(player.position, npc.position, npc.size);
      // OSRS "drag to melee" behavior: when interaction is canceled by an
      // interface action (eat/equip/drink), movement continues to melee range
      // (range 1) regardless of the weapon's actual attack range.
      const effectiveRange = player.attackInteractionActive ? attackRange : 1;
      const effectiveReach = player.attackInteractionActive ? meleeReach : 'cardinal';
      if (!underNpc && isInAttackRange(player.position, npc.position, npc.size, effectiveRange, true, effectiveReach)) {
        movementResult = { position: [...player.position] as Coordinate, stepTiles: [] };
      } else {
        movementResult = playerMoveToNpc(player.position, npc.position, npc.size, shouldRun, obstacle);
      }
    } else {
      movementResult = playerMoveAutopath(player.position, walkTarget, shouldRun, obstacle);
    }
    this.recordPlayerMovement(who, player, from, this.applyPlayerMovement(player, movementResult), tick);
  }

  private runPlayerAttack(who: PlayerRuntime, player: PlayerActor): void {
    // A spell clicked on an NPC is cast only from the active book: a borrowed one can run out on the way there,
    // and a click from outside the panel can name any spell.
    if (player.manualCastSpell && getSpellCastInfo(player.manualCastSpell)?.spellbook !== activeSpellbook(player)) {
      clearPlayerAttackIntent(player);
      return;
    }
    processPlayerAutoAttack(player, {
      random: who.random,
      world: this.worldState,
      tickEvents: this.tickEvents,
      combatSystem: this.combatSystem,
      infiniteHealth: this.mechanicsFor(who).infiniteHealth,
      encounterRules: this.getEncounterRules(),
      resolveTargetHitDamage: this.targetHitResolver(who),
      combatSupplies: player.combatSupplies,
      lookupItemStats: (itemId): EquipmentStats | null => this.lookupItemStats(itemId),
      onPlayerAttackStarted: (info): void => {
        // Thralls are the user's, and follow only the user's attacks.
        if (who === this.user) this.thrallSystem.onPlayerAttackStarted(info.targetId, info.tick);
        this.notifyPlayerAttackStarted(who, info);
      },
      onDamageApplied: (info: DamageAppliedInfo): void => {
        this.onCombatDamageApplied(info);
      },
    });
  }

  /** Reads the steps just taken, so it closes the player band — as in rsmod, which updates run energy post-tick. */
  private tickPlayerRunEnergy(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    if (!this.mechanicsFor(who).infiniteStamina) {
      const staminaActive = player.activeEffects.some((effect) => effect.type === 'stamina');
      player.runEnergy = tickRunEnergy(player.runEnergy, {
        isRunning: player.isRunning,
        agility: player.stats.agility.current,
        // ObjTypeLoader caches decoded items; derive from the live loadout so consumption,
        // swaps, and every other inventory mutation are reflected without invalidation hooks.
        weight: this.objTypeLoader ? computeTotalWeight(player.equipment, player.inventory, this.objTypeLoader) : 0,
        gracefulBonusPercent: gracefulRegenBonusPercent(player.equipment),
        staminaActive,
        ringOfEnduranceEquipped: player.equipment.ring === RING_OF_ENDURANCE_ITEM_ID,
      });
    }

    if (player.runEnergy.energy <= 0 && player.isRunEnabled) {
      player.isRunEnabled = false;
    }
  }

  /**
   * Apply one turn's player steps: position, the route the renderer walks, entity collision flags,
   * the moving/running flags and facing. Returns whether the player changed tile.
   */
  private applyPlayerMovement(player: PlayerActor, movementResult: MovementResult): boolean {
    const prevPlayerPos = player.position;
    const newPlayerPos = movementResult.position;

    if (!isValidArenaCoordinate(newPlayerPos)) {
      player.position = prevPlayerPos;
      player.previousPosition = prevPlayerPos;
      player.movementPath = [];
    } else {
      player.previousPosition = prevPlayerPos;
      player.position = newPlayerPos;
      player.movementPath = movementResult.stepTiles.map(([x, y]) => [x, y] as Coordinate);
      // Each step, a run's middle tile included, leaves and enters entity collision flags. Placements
      // since the last NPC turn are reconciled first (the player's turn boundary).
      const occupancy = this.worldState.occupancy;
      occupancy.reconcile(this.worldState.actors.values());
      let stepFrom = prevPlayerPos;
      for (const tile of player.movementPath) {
        occupancy.step(player, stepFrom, tile);
        stepFrom = tile;
      }
    }

    const didMove = prevPlayerPos[0] !== player.position[0] || prevPlayerPos[1] !== player.position[1];
    player.isMoving = didMove;
    player.isRunning = didMove && player.movementPath.length > 1;

    if (didMove) {
      const lastStep = player.movementPath[player.movementPath.length - 1];
      const secondToLast =
        player.movementPath.length > 1 ? player.movementPath[player.movementPath.length - 2] : prevPlayerPos;
      player.facing = this.calculateAngleFromDelta(
        lastStep[0] - secondToLast[0],
        lastStep[1] - secondToLast[1],
        player.facing,
      );
    }
    return didMove;
  }

  /** Record where `tick`'s movement left the player and, if it changed tile, the move itself. */
  private recordPlayerMovement(
    who: PlayerRuntime,
    player: PlayerActor,
    from: Coordinate,
    didMove: boolean,
    tick: number,
  ): void {
    this.recordActorHistory(player.history, tick, player.position);
    if (!didMove) return;
    this.logPlayerEvent(who, {
      tick,
      type: EventType.PLAYER_MOVE,
      from: [...from] as Coordinate,
      to: [...player.position] as Coordinate,
    });
    this.tickEvents.emit({
      type: 'movement',
      actorId: player.id,
      from: [...from] as Coordinate,
      to: [...player.position] as Coordinate,
    });
  }

  /**
   * One countdown positioning step of an unstarted run: ground-walk toward `target` by the ordinary
   * walk/run rules, and nothing else. The tick, encounter, NPCs, combat, prayer, run energy, timers,
   * RNG and pending inputs are untouched; the queued inputs still reach tick 1. Run follows the
   * preference tick 1 will apply: queued run-orb clicks flip it and drop a Ctrl-click override, as
   * the input band does. Returns the step for presentation, or null when the player stayed put.
   *
   * Only for a run at tick 0 past its intro; {@link finalizeStartPosition} must follow before tick 1.
   * See docs/architecture/movement-and-facing.md#countdown-start-positioning.
   */
  public prepareStartPosition(target: Coordinate): StartPositionStep | null {
    this.assertUnstartedRun('prepareStartPosition');
    const player = this.player();
    if (!player.alive) return null;
    const runToggles = player.pendingInputOps.filter((op) => op.type === 'run_toggle').length;
    const runEnabled = runToggles % 2 === 1 ? !player.isRunEnabled : player.isRunEnabled;
    const ctrlClickOverride = runToggles > 0 ? false : player.ctrlClickOverride;
    const shouldRun = (ctrlClickOverride ? !runEnabled : runEnabled) && player.runEnergy.energy > 0;
    const from = player.position;
    if (!this.applyPlayerMovement(player, playerMoveAutopath(from, target, shouldRun))) return null;
    return {
      from: [...from] as Coordinate,
      stepTiles: player.movementPath.map(([x, y]) => [x, y] as Coordinate),
      to: [...player.position] as Coordinate,
      isRunning: player.isRunning,
    };
  }

  /**
   * Commit the countdown's chosen tile as this run's start, exactly as if the run had been built
   * there: the start position a reconstruction uses, stationary opening locomotion and facing, the
   * opening history entry, and entity collision flags rebuilt as a fresh world adds them. Seeds,
   * loadout, mechanics, run overrides and queued inputs are kept; `reset` would reroll and drop them.
   *
   * Sound only because no encounter derives its opening NPC state from the player start (see
   * docs/architecture/encounters.md#determinism-and-run-setup).
   */
  public finalizeStartPosition(): void {
    this.assertUnstartedRun('finalizeStartPosition');
    const player = this.player();
    const start = [...player.position] as Coordinate;
    this.runStartPosition = [...start] as Coordinate;
    this.openOn(player, start);
    const opening = this.eventLog[0];
    if (opening?.type === EventType.TICK_START && opening.tick === SIMULATION_START_TICK) {
      this.eventLog[0] = { ...opening, playerPosition: [...start] as Coordinate };
    }
  }

  private assertUnstartedRun(operation: string): void {
    if (this.worldState.tick !== SIMULATION_START_TICK || this._introActive) {
      throw new Error(`${operation} needs an unstarted run past its intro`);
    }
  }

  /** The facing a run opens with: the landing intro's, else the setup's own, else north. */
  private openingFacing(): number {
    return this.openingIntro?.facingAngle ?? this.encounter.getDefaultPlayerFacing?.(this.mechanicsConfig) ?? 1024;
  }

  /**
   * BAND 3 — NPC (`docs/architecture/npc-hit-queue-and-death.md`, section 2). Retaliation, then the
   * encounter's once-per-tick preparation, then one complete turn per NPC in `processingOrder`, then
   * the encounter's once-per-tick completion. The roster is walked live: an NPC registered during the
   * band takes its turn after every NPC registered before it (W69 t877: Jad's healers, spawned by his
   * half-health hit, cast that tick; Inferno split children and revived NPCs take an ordinary first
   * step, so the captured add tile is where it ended). One registered before the turns (a command,
   * `prepareNpcBand`) or after them first moves and acts next tick. One removed or replaced before its
   * turn loses it, and no instance gets two turns in a tick.
   */
  private processNpcBand(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    npcMovements: Map<string, NpcMovementInfo>,
  ): void {
    // A pre-pass, not part of each turn: a reaction only ever comes from a player attack, which is
    // committed in the player band or at launch, never inside this band. Running them all first keeps
    // `docs/architecture/npc-retaliation.md`'s order ("processNpcRetaliations runs first in the NPC band").
    processNpcRetaliations(this.worldState);
    this.encounter.prepareNpcBand?.(ctx, mechanics);
    const hitBridges = this.passBridges();
    const hadTurn = new Set<NpcActor>();
    let lastOrder = Number.NEGATIVE_INFINITY;
    this.npcTurnsRunning = true;
    try {
      for (;;) {
        const npc = this.nextNpcInProcessingOrder(lastOrder);
        if (npc === null) break;
        lastOrder = npc.processingOrder ?? lastOrder;
        // A re-registered instance has a new, later order; it has already had this tick's turn.
        if (hadTurn.has(npc)) continue;
        hadTurn.add(npc);
        this.runNpcTurn(npc, ctx, mechanics, npcMovements, hitBridges);
      }
    } finally {
      this.npcTurnsRunning = false;
    }
    for (const damage of this.encounter.completeNpcBand?.(ctx, mechanics) ?? []) {
      this.applyEnvironmentalDamage(damage);
    }
  }

  /**
   * The registered NPC with the lowest processing order after `afterOrder`, read from the world each
   * time so a registration made by an earlier turn is seen. An NPC must be registered to take a turn.
   */
  private nextNpcInProcessingOrder(afterOrder: number): NpcActor | null {
    let next: NpcActor | null = null;
    for (const npc of this.worldState.getAllNpcs()) {
      const order = npc.processingOrder;
      if (order === undefined) {
        throw new Error(`NPC '${npc.id}' is in the world without a processing order; register it with registerNpc`);
      }
      if (order <= afterOrder) continue;
      if (next === null || order < (next.processingOrder ?? order)) next = npc;
    }
    return next;
  }

  /**
   * One NPC's turn: its removal if due (`Encounter.removeNpcIfDue`), its incoming hits and any death now due, its burn, poison and regeneration, then —
   * if its life state still allows a turn — its movement, local effects and action. Attacks the action
   * returns are committed at once, so a later NPC's turn already sees them.
   */
  private runNpcTurn(
    npc: NpcActor,
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    npcMovements: Map<string, NpcMovementInfo>,
    hitBridges: HitBridges,
  ): void {
    // The player's thrall takes its own turn (ThrallSystem): no encounter hook, hit queue or death step applies to it.
    if (thrallDefinition.isActor(npc)) {
      this.runThrallTurn(npc, npcMovements);
      return;
    }
    const tick = ctx.tick;
    this.encounter.removeNpcIfDue?.(npc, ctx, mechanics);
    if (!isCurrentActorInstance(this.worldState, npc)) return;
    this.reconcileNpcCrawlMovement(npc, tick);
    this.combatSystem.processPendingHitsForTarget(this.worldState, hitBridges, npc);
    if (!isCurrentActorInstance(this.worldState, npc)) return;
    if (isNpcDeathDue(npc, tick)) this.startNpcDeath(npc);
    // Told once per life (`claimNpcDeathAnimation`): a death processed this turn may already have been.
    if (isNpcDeathAnimationDue(npc, tick)) {
      this.npcDefinitions.notifyDeathAnimation(npc, this.buildNpcDefinitionContext());
    }
    // A timer kill made here waits for K+1: its death is never due this turn.
    this.combatSystem.processBurnStacks(this.worldState, hitBridges, npc);
    this.combatSystem.processNpcPoison(this.worldState, hitBridges, npc);
    advanceNpcRegeneration(npc, tick);
    if (!isCurrentActorInstance(this.worldState, npc)) return;

    const target = npc.combat.targetId === null ? undefined : this.worldState.actors.get(npc.combat.targetId);
    npc.combat.startedTurnOverlappingTarget = target?.alive === true && npcFootprintsOverlap(npc, target);
    npc.previousPosition = npc.position;
    npc.movementPath = [];
    npc.isMoving = false;
    npc.isRunning = false;
    delete npc.leapMovement;
    if (isNpcKillTurnReleaseDue(npc, tick)) {
      // A promoted kill lost this turn; what it had committed to for it still launches (a Manticore's due orb).
      for (const attack of this.encounter.releaseNpcKillTurn?.(npc, ctx, mechanics) ?? []) {
        if (!isCurrentActorInstance(this.worldState, npc)) return;
        this.commitNpcDeathRelease(npc, attack, 'kill-turn');
      }
      if (!isCurrentActorInstance(this.worldState, npc)) return;
    }
    if (isNpcDeathReleaseDue(npc, tick)) {
      // A windup it committed to before dying still launches on its death-animation tick (Jal-Ak, Q t3860).
      for (const attack of this.npcDefinitions.releaseOnDeathAnimation(npc, this.buildNpcDefinitionContext())) {
        if (!isCurrentActorInstance(this.worldState, npc)) break;
        this.commitNpcDeathRelease(npc, attack, 'death-animation');
      }
      return;
    }
    if (!canNpcActThisTurn(npc, tick)) return;
    // Added this tick before the turns began: its first movement and action are next tick.
    if (this.addedOutsideNpcTurns.get(npc) === tick) return;

    // The turn boundary for collision flags: placements made since (a resurface, a teleport) leave
    // and enter now. Spawns and removals already updated them as they happened.
    this.worldState.occupancy.reconcile(this.worldState.actors.values());
    const requests = this.encounter.moveNpc
      ? this.encounter.moveNpc(npc, ctx, mechanics)
      : this.npcDefinitions.move(npc, this.buildNpcDefinitionContext());
    for (const request of requests) {
      // A movement callback that removed or replaced this NPC ends its turn.
      if (!isCurrentActorInstance(this.worldState, npc)) return;
      this.applyNpcMovement(npc, request, npcMovements);
    }
    if (!isCurrentActorInstance(this.worldState, npc)) return;
    this.reconcileNpcCrawlMovement(npc, tick);
    this.faceStationaryNpcTarget(npc);
    // Includes a pending-death NPC's permitted turn, whose final step the death animation waits on.
    this.recordActorHistory(npc.history, tick, npc.position);

    for (const damage of this.encounter.resolveNpcLocalEffects?.(npc, ctx, mechanics) ?? []) {
      this.applyEnvironmentalDamage(damage);
    }
    if (!isCurrentActorInstance(this.worldState, npc) || !canNpcActThisTurn(npc, tick)) return;
    const result = this.encounter.processNpcTick?.(npc, ctx, mechanics);
    if (!result) return;
    for (const attack of result.npcAttacks ?? []) {
      // The turn's attacks belong to the instance that took it: once its action hook (or an earlier commit's
      // callback) removed or replaced it, the rest are dropped, never re-bound to a same-id successor.
      if (!isCurrentActorInstance(this.worldState, npc)) break;
      this.commitNpcAttack(npc, attack, tick);
    }
    for (const damage of result.environmentalDamages) this.applyEnvironmentalDamage(damage);
  }

  /**
   * A thrall's turn: its removal at expiry, or its movement and attack. The attack is committed like any NPC→NPC attack and told to the encounter as a launch credited to the player.
   */
  private runThrallTurn(thrall: NpcActor<ThrallState>, npcMovements: Map<string, NpcMovementInfo>): void {
    const tick = this.worldState.tick;
    thrall.previousPosition = thrall.position;
    thrall.movementPath = [];
    thrall.isMoving = false;
    thrall.isRunning = false;
    // Added this tick before the turns began (a cast in the input band): its first turn is next tick.
    if (this.addedOutsideNpcTurns.get(thrall) === tick) return;
    const result = this.thrallSystem.runTurn(thrall, this.buildNpcDefinitionContext());
    if (result.despawn) {
      this.thrallSystem.despawnAll('timeout');
      return;
    }
    this.worldState.occupancy.reconcile(this.worldState.actors.values());
    for (const request of result.movement) this.applyNpcMovement(thrall, request, npcMovements);
    this.faceStationaryNpcTarget(thrall);
    this.recordActorHistory(thrall.history, tick, thrall.position);
    const attack = result.attack;
    if (!attack) return;
    const target = this.worldState.getNpc(attack.targetId);
    if (!this.commitNpcAttack(thrall, attack, tick)) return;
    if (target) this.thrallSystem.announceAttack(thrall, target, tick);
    this.notifyCreditedAttackStarted({
      tick,
      sourceId: thrall.id,
      targetId: attack.targetId,
      attackType: attack.style,
      attackKind: attack.attackKind,
      accurate: true,
      rolledDamage: typeof attack.rolledDamage === 'number' ? attack.rolledDamage : attack.rolledDamage[0],
      via: 'thrall',
    });
  }

  private reconcileNpcCrawlMovement(npc: NpcActor, tick: number): void {
    const crawl = npc.crawlMovement;
    if (
      crawl &&
      (tick >= crawl.startTick + 2 ||
        tick < crawl.startTick ||
        npc.position[0] !== crawl.to[0] ||
        npc.position[1] !== crawl.to[1])
    )
      delete npc.crawlMovement;
  }

  private applyNpcMovement(
    npc: NpcActor,
    request: NpcMovementRequest,
    npcMovements: Map<string, NpcMovementInfo>,
  ): void {
    if (request.npcId !== npc.id) {
      throw new Error(`NPC '${npc.id}' returned a movement request for '${request.npcId}' from its own turn`);
    }
    const tick = this.worldState.tick;
    const from: Coordinate = [...npc.position];
    let path = isNpcMovementSuppressed(npc, targetedPlayer(this.worldState, npc), tick) ? [] : request.path;
    if (request.movementSpeed === 'crawl' && path.length > 0) {
      const step = path[0];
      const dx = step[0] - from[0];
      const dy = step[1] - from[1];
      // Invalid crawl requests are no-ops, not teleports or partially accepted runs.
      if (
        path.length !== 1 ||
        !Number.isInteger(dx) ||
        !Number.isInteger(dy) ||
        Math.max(Math.abs(dx), Math.abs(dy)) !== 1
      )
        path = [];
    }
    // A leap is one forced move to its last tile, however far: no steps between.
    const leap = request.movementSpeed === 'leap';
    if (leap && path.length > 1) path = [path[path.length - 1]];
    const dest = path.length > 0 ? path[path.length - 1] : from;
    const moved = dest[0] !== from[0] || dest[1] !== from[1];
    if (moved) {
      if (request.movementSpeed === 'crawl') {
        npc.crawlMovement = { from: [...from], to: [...dest], startTick: tick };
      } else {
        delete npc.crawlMovement;
      }
      if (leap) npc.leapMovement = { from: [...from], to: [...dest], startTick: tick };
      else delete npc.leapMovement;
      let stepFrom = from;
      for (const tile of path) {
        this.worldState.occupancy.step(npc, stepFrom, tile);
        stepFrom = tile;
      }
      npc.position = [dest[0], dest[1]] as Coordinate;
      npc.movementPath = path.map(([x, y]) => [x, y] as Coordinate);
      npc.isMoving = true;
      recordNpcStep(npc, tick);
      npc.isRunning = path.length > 1;
      const prevStep = path.length > 1 ? path[path.length - 2] : from;
      // A leap faces its exact bearing, not the nearest of 8 step directions.
      npc.facing =
        npc.lockedFacing ??
        (leap
          ? exactBearing(dest[0] - from[0], dest[1] - from[1])
          : this.calculateAngleFromDelta(dest[0] - prevStep[0], dest[1] - prevStep[1], npc.facing));
      this.tickEvents.emit({
        type: 'movement',
        actorId: npc.id,
        from: [...from] as Coordinate,
        to: [...npc.position] as Coordinate,
      });
    }
    npcMovements.set(npc.id, {
      npcId: npc.id,
      from,
      to: [...npc.position] as Coordinate,
      path: npc.movementPath ?? [],
      moved,
    });
  }

  /** See {@link EncounterContext.queueNpcHit}. */
  private queueNpcHit(npcAttack: NpcAttackRequest): void {
    const attacker = this.worldState.getNpc(npcAttack.attackerId);
    if (!attacker) throw new Error(`queueNpcHit: attacker '${npcAttack.attackerId}' is not registered`);
    const target = this.worldState.actors.get(npcAttack.targetId);
    if (!target) return;
    this.combatSystem.queueHitRequest(
      this.worldState,
      { attacker, target, attack: npcAttack },
      this.bridgeFor({ source: attacker, target }),
    );
  }

  private applyNpcImpact(npcAttack: ImmediateNpcImpact): void {
    const attacker = this.worldState.getNpc(npcAttack.attackerId);
    if (!attacker) throw new Error(`applyNpcImpact: attacker '${npcAttack.attackerId}' is not registered`);
    const target = this.worldState.actors.get(npcAttack.targetId);
    if (!target) return;
    this.combatSystem.processSupplementalHitRequest(
      this.worldState,
      { attacker, target, attack: { ...npcAttack, impactDelayTicks: 0 } },
      this.bridgeFor({ source: attacker, target }),
    );
  }

  /** Whether the combat system committed the attack. */
  private commitNpcAttack(attacker: NpcActor, npcAttack: NpcAttackRequest, tick: number): boolean {
    if (npcAttack.attackerId !== attacker.id) {
      throw new Error(`NPC '${attacker.id}' returned an attack for '${npcAttack.attackerId}' from its own turn`);
    }
    const target = this.worldState.actors.get(npcAttack.targetId);
    if (!target) return false;
    const request = { attacker, target, attack: npcAttack };
    const bridge = this.bridgeFor(
      { source: attacker, target, creditedToId: npcAttack.creditedToId },
      { enablePendingHits: true },
    );
    const committed = npcAttack.isContinuation
      ? this.combatSystem.processSupplementalHitRequest(this.worldState, request, bridge)
      : this.combatSystem.processAttackRequest(this.worldState, request, bridge);
    if (committed && !npcAttack.isContinuation) attacker.combat.lastAttackTick = tick;
    return committed;
  }

  private commitNpcDeathRelease(attacker: NpcActor, npcAttack: NpcAttackRequest, timing: NpcDeathReleaseTiming): void {
    if (npcAttack.attackerId !== attacker.id) {
      throw new Error(`NPC '${attacker.id}' released an attack for '${npcAttack.attackerId}' as it died`);
    }
    const target = this.worldState.actors.get(npcAttack.targetId);
    if (!target) return;
    this.combatSystem.processDeathReleaseRequest(
      this.worldState,
      { attacker, target, attack: npcAttack },
      this.bridgeFor({ source: attacker, target }, { enablePendingHits: true }),
      timing,
    );
  }

  /** Death processing plus the definition's own cleanup (`onDeathStarted`). */
  private startNpcDeath(npc: NpcActor): void {
    startNpcDeath(npc);
    this.npcDefinitions.notifyDeathStarted(npc, this.buildNpcDefinitionContext());
  }

  private processPlayerQueueBand(): void {
    // BAND 4 — PLAYER queues. A hit that came due this tick lands before any timer
    // or player action, as in rsmod: it resolves hits from the entity queue stage
    // (`hit_queues.standard`/`impact`) and runs queues ahead of timers and
    // interaction. So a lethal projectile kills before the player's own attack.
    // The hits a Spellbook Swap held came due earlier, so they land first.
    for (const who of this.players) this.landHeldHits(who);
    this.combatSystem.processPendingHits(this.worldState, this.passBridges(), 'player');
  }

  private processPlayerTimerBand(who: PlayerRuntime, nextTick: number): void {
    const player = this.actorOf(who);
    const previousTick = nextTick - 1;
    // BAND 4 — PLAYER timers. Everything here runs after the tick's input and
    // before movement and the player's attack: rsmod drains prayer and applies
    // poison damage from soft timers, and the timer stage precedes
    // `processInteractions` where movement and attacks live.
    // A boost or prayer that expires on this tick therefore does not apply to it.
    this.processActiveEffects(who, nextTick);
    this.processPoison(who, nextTick);
    if (player.swappedSpellbook !== undefined && nextTick >= player.swappedSpellbook.expiresTick) {
      spendSpellbookSwap(player);
    }

    const prayerRules = this.getEncounterRules()?.prayerDrain;
    const prayerDrainModifiers = prayerRules
      ? {
          drainMultiplier: prayerRules.multiplier,
          modifyDrainResistance: prayerRules.modifyDrainResistance
            ? (params: EncounterPrayerDrainParams) =>
                prayerRules.modifyDrainResistance!(params, this.buildEngineContext(who))
            : undefined,
        }
      : undefined;
    if (this.mechanicsFor(who).infinitePrayer) {
      // Refilled each tick like Infinite Special Attack, so switching it on mid-fight tops the points up.
      const { points, maxPoints } = player.prayerState;
      player.prayerState = { ...player.prayerState, points: Math.max(points, maxPoints) };
    } else {
      const prayerResult = tickPrayerDrain(
        player.prayerState,
        player.equipmentStats.prayer,
        nextTick,
        prayerDrainModifiers,
      );
      player.prayerState = prayerResult.state;
      if (prayerResult.drained) {
        this.finalizePrayerDepletion(who, nextTick);
      }
    }

    if (this.mechanicsFor(who).infiniteStamina) {
      // Refilled before this tick's movement, so switching it on at 0 lets the player run at once. Nothing
      // drains it afterwards: the movement drain in the tick loop and every hook's `runEnergyDelta` are skipped.
      player.runEnergy = createDefaultRunEnergy();
    }

    // Re-read the ring every tick rather than on equip alone: a mid-fight inventory switch changes
    // it without going through any equipment entry point.
    player.specialAttack = syncLightbearer(player.specialAttack, player.equipment.ring === LIGHTBEARER_ITEM_ID);
    player.specialAttack = this.mechanicsFor(who).infiniteSpecialAttack
      ? refillSpecialAttack(player.specialAttack)
      : tickSpecialAttack(player.specialAttack, who.specEnergyAtTickStart);
    const prevMarkOfDarknessTicks = player.combatTimers.markOfDarknessActiveTicks;
    // The last proc paying out zeroes the window itself, so only a charge that times out with a proc
    // still pending is seen running down to 0 here.
    const deathChargeFading =
      player.combatTimers.deathChargeActiveTicks > 0 && player.combatTimers.deathChargeProcsRemaining > 0;
    player.combatTimers = tickCombatTimers(player.combatTimers);
    // Decay locks are released before natural change below, so a lock ending this tick cannot also
    // shield this tick's decay.
    const lockResult = expireStatDecayLocks(player.stats, player.combatTimers);
    player.stats = lockResult.stats;
    player.combatTimers = lockResult.timers;
    if (lockResult.expired.includes('saturated_heart')) {
      this.emitPlayerEvent(who, {
        type: 'status_effect_expired',
        effect: 'saturated_heart',
      });
    }
    if (prevMarkOfDarknessTicks > 0 && player.combatTimers.markOfDarknessActiveTicks === 0) {
      this.emitPlayerEvent(who, {
        type: 'status_effect_expired',
        effect: 'mark_of_darkness',
      });
    }
    if (deathChargeFading && player.combatTimers.deathChargeActiveTicks === 0) {
      this.emitPlayerEvent(who, {
        type: 'status_effect_expired',
        effect: 'death_charge',
      });
    }

    // Cycles are booked against `previousTick`; the prayer checks read `nextTick` because that is
    // the tick activation stamps are written with. Prayer drain ran first, so a prayer that went
    // dark on this tick neither postpones a decay nor fires Rapid Restore.
    const naturalChange = tickNaturalStatChange(
      player.stats,
      player.combatTimers,
      previousTick,
      // Preserve only postpones a drain once it has been lit for 25 ticks; that gate is what stops
      // a flick timed just before the check from buying the extension.
      isPreserveQualified(player.prayerState, nextTick),
      isRapidRestoreDue(player.prayerState, nextTick),
    );
    player.stats = naturalChange.stats;
    player.combatTimers = naturalChange.timers;

    // After poison and prayer depletion, so a Rapid Heal that went dark this tick no longer counts,
    // and never for a player something killed earlier this tick. Not a hit: it writes HP directly,
    // so it cannot proc Redemption or show a hitsplat.
    if (player.alive && player.vitals.hp > 0) {
      const regen = tickNaturalHitpoints(
        player.vitals.hp,
        player.vitals.maxHp,
        player.combatTimers.hpRegenTick,
        nextTick,
        player.independentPrayers.includes(PrayerType.RapidHeal),
      );
      player.vitals.hp = regen.hp;
      player.combatTimers = { ...player.combatTimers, hpRegenTick: regen.regenTick };
    }

    // Closes the timer band: the combat formulas below read `player.stats`, so
    // every timer that moved a stat must be folded in before them.
    this.syncVitalsToStats(who);
  }

  private resetPlayerAttackDelay(playerId: ActorId, tick: number): void {
    this.combatSystem.resetNextAttackTick(playerId, tick + 1);
  }

  private pausePlayerAutoAttack(who: PlayerRuntime, targetId: ActorId, resumeTick: number): void {
    const player = this.actorOf(who);
    const current = player.autoAttackPause;
    player.autoAttackPause = {
      targetId,
      resumeTick: current?.targetId === targetId ? Math.max(current.resumeTick, resumeTick) : resumeTick,
    };
  }

  /** The launch of a hit credited to the player (their thrall's), told to the encounter as the player's own launch is. */
  notifyCreditedAttackStarted(info: EncounterPlayerAttackStartedInfo): void {
    this.notifyPlayerAttackStarted(this.user, info);
  }

  private notifyPlayerAttackStarted(who: PlayerRuntime, info: EncounterPlayerAttackStartedInfo): void {
    this.encounter.onPlayerAttackStarted?.(info, {
      world: this.worldState,
      tickEvents: this.tickEvents,
      spawnNpc: (actor) => this.spawnEncounterNpc(actor),
      despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
      resetPlayerAttackDelay: (): void => this.resetPlayerAttackDelay(who.id, this.worldState.tick),
      // Only the player's own attack has a delay to waive: a thrall's launch leaves it alone.
      waivePlayerAttackDelay: (): void => {
        if (info.sourceId === who.id) this.combatSystem.waiveLastAttackDelay(info.sourceId, info.tick);
      },
    });
  }

  private onCombatDamageApplied(info: DamageAppliedInfo): void {
    /** Whoever dealt or is credited with the hit, and whoever took it, when they are player characters. */
    const dealer = this.runtimeOf(info.creditedToId ?? info.sourceId);
    const victim = this.runtimeOf(info.targetId);
    const partnerDealt = dealer !== undefined && dealer !== this.user;
    const playerCredited = isPlayerCredited(info);
    const source = playerCredited
      ? 'PlayerAttack'
      : partnerDealt
        ? 'PartnerAttack'
        : this.encounter.getNpcDamageSourceLabel(info.sourceId);
    const targetNpc = this.worldState.getNpcs().find((npc) => npc.id === info.targetId);

    const expectedHit = dealer === undefined ? undefined : info.expectedHit;
    const viaThrall = playerCredited && info.sourceId !== PLAYER_ACTOR_ID;
    if (dealer !== undefined) {
      if (targetNpc) {
        this.encounter.onPlayerAttackResolved?.(
          {
            tick: info.tick,
            sourceId: info.sourceId,
            targetId: info.targetId,
            attackType: info.attackType,
            baseDamage: info.baseDamage,
            effectiveDamage: info.effectiveDamage,
            hpBefore: info.hpBefore,
            hpAfter: info.hpAfter,
            ...(viaThrall ? { via: 'thrall' as const } : {}),
          },
          {
            world: this.worldState,
            tickEvents: this.tickEvents,
            spawnNpc: (actor) => this.spawnEncounterNpc(actor),
            despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
            resetPlayerAttackDelay: (): void => this.resetPlayerAttackDelay(info.sourceId, info.tick),
            pausePlayerAutoAttack: (targetId, resumeTick): void => {
              this.pausePlayerAutoAttack(dealer, targetId, resumeTick);
            },
          },
        );
      }
    }
    if (targetNpc) this.npcDefinitions.notifyDamageResolved(targetNpc, info, this.buildNpcDefinitionContext());

    this.damageHistory.push({
      tick: info.tick,
      source,
      // From the instance that launched the hit: its source may since have been pruned, or its id reused.
      sourceNpcTypeId: info.sourceNpcTypeId,
      ...(partnerDealt ? { sourceId: dealer.id } : {}),
      targetId: info.targetId,
      baseDamage: info.baseDamage,
      attackType: info.attackType,
      activePrayer: info.activePrayer,
      prayedCorrectly: info.prayedCorrectly,
      effectiveDamage: info.effectiveDamage,
      hpBefore: info.hpBefore,
      hpAfter: info.hpAfter,
      expectedHit,
      ...(dealer === undefined || info.attackCycle === undefined ? {} : { attackCycle: info.attackCycle }),
      ...(viaThrall ? { creditedToId: info.creditedToId, via: 'thrall' as const } : {}),
    });

    // An NPC's hit on another NPC is logged as it always was; a partner's own dealings are not the user's log.
    this.logPlayerEvent(partnerDealt ? dealer : (victim ?? this.user), {
      tick: info.tick,
      type: EventType.DAMAGE_TAKEN,
      source,
      attackType: info.attackType,
      baseDamage: info.baseDamage,
      effectiveDamage: info.effectiveDamage,
      prayedCorrectly: info.prayedCorrectly,
      hpAfter: info.hpAfter,
    });

    // The user dies of one hit, not of what lands on anyone after it.
    const user = this.player();
    const killedUser = victim === this.user && info.hpBefore > 0 && user.vitals.hp <= 0;
    if (killedUser && !this.mechanicsConfig.infiniteHealth) {
      user.alive = false;
      this.failedCondition = 'Death';
      this.logEvent({
        tick: info.tick,
        type: EventType.DEATH,
        cause: source,
      });
    }

    // Every kill reward below belongs to the killing blow alone. An overkill hit landing after it (a
    // later multi-hit splat, a projectile already in flight) arrives at 0 HP and repeats none of them.
    const killingBlow = info.hpBefore > 0 && info.hpAfter === 0;
    if (info.onKillEffect && killingBlow && dealer?.id === info.sourceId) {
      this.applySpecOnKillEffect(dealer, info.onKillEffect, info.tick);
      if (targetNpc) this.emitSpecOnKillGraphic(dealer, targetNpc, info.onKillEffect);
    }

    // Death Charge pays out on ANY killing blow its caster lands, not just a weapon special's —
    // at Yama that is overwhelmingly a void flare rather than the boss. A thrall's kill counts too.
    if (targetNpc && killingBlow && dealer !== undefined) {
      const player = this.actorOf(dealer);
      const charged = consumeDeathCharge(player.specialAttack, player.combatTimers);
      if (charged) {
        player.specialAttack = charged.special;
        player.combatTimers = charged.timers;
        this.emitPlayerEvent(dealer, { type: 'death_charge_proc' });
      }
    }

    if (targetNpc && killingBlow) {
      // The combat system recorded the death at the lethal transition. Rewards and the defeat stay
      // anchored to K; an immediate death is processed now, a queued one at its `processTick`.
      if (targetNpc.death?.killTick !== info.tick) {
        throw new Error(`NPC '${targetNpc.id}' reached 0 HP without its lethal transition being recorded`);
      }
      targetNpc.despawnTick ??= info.tick;
      if (isNpcDeathDue(targetNpc, info.tick)) this.startNpcDeath(targetNpc);
      this.pendingNpcDefeats.push({ actor: targetNpc, defeat: { npcId: targetNpc.id, tick: info.tick } });
    }

    if (victim !== undefined) {
      // The combat system announces a death its own hit caused.
      const { partner } = victim;
      if (partner !== null && partner.diedTick === null && info.hpAfter <= 0)
        this.endPartner(victim, partner, info.tick);
      // Redemption resolves here, after the death check above: it cannot save a lethal hit, and it
      // must see the hit that was just applied. Every combat hit is eligible, including 0-damage.
      this.reactToHit(info.tick, victim);
      if (typeof info.applyPoison === 'number' && this.isActing(victim)) {
        this.applyPoisonToPlayer(victim, info.applyPoison);
      }
      this.notifyEncounterPlayerDamageTaken(victim, {
        sourceKind: 'combat',
        source,
        tick: info.tick,
        attackType: info.attackType,
        baseDamage: info.baseDamage,
        effectiveDamage: info.effectiveDamage,
        prayedCorrectly: info.prayedCorrectly,
        hpBefore: info.hpBefore,
        hpAfter: info.hpAfter,
        ...(info.sourceNpcTypeId === undefined ? {} : { sourceNpcTypeId: info.sourceNpcTypeId }),
      });
    }

    for (const who of new Set([this.user, dealer, victim])) if (who !== undefined) this.syncVitalsToStats(who);
  }

  private adjudicateNpcDefeats(ctx: EncounterContext): void {
    const defeats = this.pendingNpcDefeats;
    this.pendingNpcDefeats = [];
    if (!this.player().alive || this.failedCondition !== null) return;
    for (const { actor, defeat } of defeats) {
      this.encounter.onNpcDefeated?.(defeat, ctx, this.completionOwnership);
      this.npcDefinitions.notifyDefeated(actor, defeat, this.completionOwnership, this.buildNpcDefinitionContext());
    }
  }

  private emitSpecOnKillGraphic(killer: PlayerRuntime, target: NpcActor, effect: OnKillEffect): void {
    const variants = effect.targetGraphicBySize;
    if (!variants || variants.length === 0) return;
    const spotAnimId = variants[Math.min(Math.max(1, target.size), variants.length) - 1];
    this.tickEvents.emit({
      type: 'npc_graphic_applied',
      targetId: target.id,
      spotAnimId,
      height: 0,
      ...(killer === this.user ? {} : { sourceId: killer.id }),
    });
  }

  private applyKillHeal(
    who: PlayerRuntime,
    { amount, maxOverheal, prayerCost }: NonNullable<OnKillEffect['heal']>,
  ): void {
    const player = this.actorOf(who);
    if (!player.alive) return;
    if (this.mechanicsFor(who).infinitePrayer !== true && player.prayerState.points < prayerCost) return;
    const hpBefore = player.vitals.hp;
    this.applyEffectsToPlayer(who, [{ op: 'heal_limited_overheal', amount, overhealPercent: 1, maxOverheal }]);
    if (player.vitals.hp > hpBefore) this.applyPrayerPointsDelta(-prayerCost, who);
  }

  private applySpecOnKillEffect(who: PlayerRuntime, effect: OnKillEffect, tick: number): void {
    const player = this.actorOf(who);
    if (effect.refundSpecEnergy) {
      const SPECIAL_ATTACK_MAX_ENERGY = 100;
      player.specialAttack = {
        ...player.specialAttack,
        energy: Math.min(SPECIAL_ATTACK_MAX_ENERGY, player.specialAttack.energy + effect.refundSpecEnergy),
      };
    }
    if (effect.heal) this.applyKillHeal(who, effect.heal);
    if (effect.reduceAttackDelayTicks) {
      this.combatSystem.reduceNextAttackTick(player.id, effect.reduceAttackDelayTicks, tick);
    }
  }

  /**
   * OSRS 2048-unit angle from movement delta.
   * 0=south, 512=west, 1024=north, 1536=east.
   */
  private calculateAngleFromDelta(dx: number, dy: number, currentFacing: number): number {
    if (dx === 0 && dy === 0) return currentFacing;

    if (dx === 0) {
      if (dy > 0) return 1024;
      if (dy < 0) return 0;
    } else if (dx > 0) {
      if (dy > 0) return 1280;
      if (dy < 0) return 1792;
      return 1536;
    } else {
      if (dy > 0) return 768;
      if (dy < 0) return 256;
      return 512;
    }
    return currentFacing;
  }

  private faceStationaryNpcTarget(npc: NpcActor): void {
    if (npc.isMoving === true) return;
    // A locked-facing NPC (e.g. Zuk's shield always faces south) must never be
    // auto-turned toward its target, even when it has one.
    if (npc.lockedFacing !== undefined) return;
    const targetId = npc.combat.targetId;
    if (targetId === null) return;
    const target = this.worldState.actors.get(targetId);
    if (!target?.alive) return;
    npc.facing = this.calculateAngleTowardActor(npc, target);
  }

  private calculateAngleTowardActor(npc: NpcActor, target: ActorBase): number {
    const targetCenterX = target.position[0] + (target.size - 1) / 2;
    const targetCenterY = target.position[1] + (target.size - 1) / 2;
    const npcMaxX = npc.position[0] + npc.size - 1;
    const npcMaxY = npc.position[1] + npc.size - 1;
    const closestNpcX = Math.max(npc.position[0], Math.min(targetCenterX, npcMaxX));
    const closestNpcY = Math.max(npc.position[1], Math.min(targetCenterY, npcMaxY));

    return this.calculateAngleFromDelta(targetCenterX - closestNpcX, targetCenterY - closestNpcY, npc.facing);
  }

  private getEncounterMechanics(): MechanicsConfig {
    return { ...this.mechanicsConfig };
  }

  public setCtrlClickOverride(override: boolean): void {
    this.setCtrlClick(this.user, override);
  }

  private setCtrlClick(who: PlayerRuntime, override: boolean): void {
    if (this.dropsClicks(who, this.worldState.tick + 1)) return;
    this.actorOf(who).ctrlClickOverride = override;
  }

  /**
   * Whether the player can cast a self-cast spell right now: the spellbook it lives on,
   * its Magic level, and its rune types — the same gate that grays the icon in the spellbook.
   *
   * The engine has to own it rather than trusting the panel. A cast arrives here from a replay,
   * from the tutorial director and from a context menu as well as from a click on an enabled
   * icon, and none of those consult the panel's graying.
   */
  private canCastSelfSpell(who: PlayerRuntime, spellName: string, book: SpellbookType): boolean {
    const player = this.actorOf(who);
    // Swapping spellbook mid-fight takes the whole book away, and the panel stops drawing its
    // spells — but nothing outside the panel would notice on its own.
    if (activeSpellbook(player) !== book) return false;
    return canCastSpell(spellName, {
      equipment: player.equipment,
      inventory: player.inventory,
      runePouch: player.combatSupplies.runePouch ?? null,
      // Boosted, not base: casting is gated on the current Magic level, so a Magic potion or a
      // saturated heart genuinely unlocks Death Charge at 79 base.
      magicLevel: player.stats.magic.current,
    });
  }

  /** Cast Mark of Darkness. On cooldown it only says so. */
  public castMarkOfDarkness(): void {
    this.castMarkOfDarknessAs(this.user);
  }

  private castMarkOfDarknessAs(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    // Applied as it is clicked, so the delay that would drop it from the queue is asked here.
    if (this.dropsClicks(who, this.worldState.tick + 1)) return;
    if (!this.canCastSelfSpell(who, MARK_OF_DARKNESS_SPELL, 'arceuus')) {
      return;
    }
    const hasPurgingStaff = player.equipment.weapon === PURGING_STAFF_ITEM_ID;
    const nextTimers = castMarkOfDarknessTimer(player.stats.magic.max, hasPurgingStaff, player.combatTimers);
    if (!nextTimers) {
      this.sendGameMessage(who, [{ text: SPELL_COOLDOWN_MESSAGES.markOfDarkness }]);
      return;
    }

    player.combatTimers = nextTimers;
    spendSpellbookSwap(player);
    this.emitPlayerEvent(who, {
      type: 'spell_self_cast',
      animationId: SELF_IMBUE_CAST_ANIM_ID,
      spotAnimId: MARK_OF_DARKNESS_SPOTANIM_ID,
    });
  }

  /**
   * Cast Death Charge. On cooldown it only says why: the last cast is still up, or is spent and
   * cannot be recast yet.
   *
   * `doubleDeathCharge` is the rite of vile transference, a permanent account unlock rather than
   * anything carried into the fight, so it reads off a mechanics toggle. The upgraded cast has its
   * own spotanim (3288, `death_charge_upgrade_cast_spotanim` — the one in the sensory capture at
   * t8905).
   */
  public castDeathCharge(): void {
    this.castDeathChargeAs(this.user);
  }

  private castDeathChargeAs(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    // Applied as it is clicked, so the delay that would drop it from the queue is asked here.
    if (this.dropsClicks(who, this.worldState.tick + 1)) return;
    if (!this.canCastSelfSpell(who, DEATH_CHARGE_SPELL, 'arceuus')) {
      return;
    }
    const upgraded = this.mechanicsFor(who).doubleDeathCharge === true;
    const nextTimers = castDeathChargeTimer(player.combatTimers, upgraded);
    if (!nextTimers) {
      const pending = player.combatTimers.deathChargeActiveTicks > 0;
      const text = pending ? SPELL_COOLDOWN_MESSAGES.deathChargePending : SPELL_COOLDOWN_MESSAGES.deathCharge;
      this.sendGameMessage(who, [{ text }]);
      return;
    }

    player.combatTimers = nextTimers;
    spendSpellbookSwap(player);
    this.emitPlayerEvent(who, {
      type: 'spell_self_cast',
      animationId: SELF_IMBUE_CAST_ANIM_ID,
      spotAnimId: upgraded ? DEATH_CHARGE_UPGRADE_SPOTANIM_ID : DEATH_CHARGE_SPOTANIM_ID,
    });
  }

  /**
   * Cast Vengeance. On cooldown it only says so.
   * "0 ticks" to cast (https://oldschool.runescape.wiki/w/Vengeance), so it touches neither the attack
   * timer nor the target. `CombatSystem.queueRecoil` spends it.
   *
   * Runs from the input band at the cast's place in the tick's FIFO, as {@link castThrall} does: a staff
   * equipped earlier in the tick pays for its runes, and an action lock drops the cast.
   */
  private castVengeance(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    if (!this.canCastSelfSpell(who, VENGEANCE_SPELL, 'lunar')) return;
    const nextTimers = castVengeanceTimer(player.combatTimers);
    if (!nextTimers) {
      this.sendGameMessage(who, [{ text: SPELL_COOLDOWN_MESSAGES.vengeance }]);
      return;
    }

    player.combatTimers = nextTimers;
    this.emitPlayerEvent(who, {
      type: 'spell_self_cast',
      animationId: VENGEANCE_CAST_ANIM_ID,
      spotAnimId: SpotAnimID.VFX_PLAYER_VENGEANCE,
    });
  }

  /**
   * Cast Cure Me: it cures poison, turns venom into poison, and gives no immunity
   * (docs/architecture/spellbook-swap.md). "Can no longer be cast multiple times in the same tick"
   * (https://oldschool.runescape.wiki/w/Cure_Me, 24 May 2023), and does nothing for a player who has neither
   * (policy). It holds nothing up: no attack delay, and the target and the walk stay.
   */
  private castCureMe(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    if (who.cureMeTick === this.worldState.tick || player.poisonState.poisonVarp <= 0) return;
    if (!this.canCastSelfSpell(who, CURE_ME_SPELL, 'lunar')) return;

    who.cureMeTick = this.worldState.tick;
    player.poisonState = cureWithAntipoison(player.poisonState, 0, this.worldState.tick);
    this.emitPlayerEvent(who, {
      type: 'spell_self_cast',
      animationId: CURE_ME_CAST_ANIM_ID,
      spotAnimId: SpotAnimID.VFX_PLAYER_CURE_ME,
      height: CURE_ME_GRAPHIC_HEIGHT,
    });
    // What venom turning into poison says is not recorded, so it says nothing (policy).
    if (player.poisonState.poisonVarp === 0) this.sendGameMessage(who, [{ text: 'Your poison has been cured.' }]);
  }

  /**
   * Cast Spellbook Swap: `book` is the active book until one spell of it is cast or its time runs out
   * (`activeSpellbook`), and the caster is delayed ({@link isDelayed}, {@link dropsClicks}). Whether it was cast.
   * Only the Lunar book has it, so it cannot be cast while already swapped.
   */
  private castSpellbookSwap(who: PlayerRuntime, book: SwappableSpellbook): boolean {
    const player = this.actorOf(who);
    if (!SWAPPABLE_SPELLBOOKS.includes(book)) return false;
    // The spell that spends the last swap lands on T+4 at the earliest, and the next swap on T+5.
    if (who.spellbookSwap !== null) return false;
    if (!this.canCastSelfSpell(who, SPELLBOOK_SWAP_SPELL, 'lunar')) return false;

    const castTick = this.worldState.tick;
    player.swappedSpellbook = { book, expiresTick: castTick + SPELLBOOK_SWAP_DURATION_TICKS };
    who.spellbookSwap = { castTick, walkTarget: null, chasedNpcId: null, walking: false, heldHits: [] };
    this.emitPlayerEvent(who, {
      type: 'spell_self_cast',
      animationId: SPELLBOOK_SWAP_CAST_ANIM_ID,
      spotAnimId: SpotAnimID.VFX_PLAYER_SPELLBOOK_SWAP,
    });
    return true;
  }

  /**
   * Cast a Resurrect spell. A cast that fails (cooldown, no Book of the Dead, too few prayer points, wrong spellbook, Magic level or runes) changes nothing: no prayer is spent and the old thrall stays. The cooldown is checked last, so its message means nothing else was wrong. A good cast spends the prayer points, starts the shared cooldown, removes the old thrall at once (its grave message goes out on the cast tick) and spawns the new one. It never touches the player's attack timer or target.
   *
   * Spawn tile: a uniformly random free neighbor of the player ({@link thrallSpawnTile}), facing south. With no free neighbor it spawns on the player's tile, since thralls do not block movement.
   *
   * https://oldschool.runescape.wiki/w/Thrall: it lasts one tick per current Magic level, doubled with the Master Combat Achievement rewards.
   *
   * Runs from the input band at the cast's place in the tick's FIFO, so it sees the prayer points an earlier op in the same tick wrote, and an action lock drops it with the rest of the queue.
   */
  private castThrall(spellName: string): void {
    const player = this.player();
    const variant = getThrallVariant(spellName);
    if (!variant) return;
    if (!this.hasBookOfTheDead()) return;
    const infinitePrayer = this.mechanicsConfig.infinitePrayer === true;
    if (!infinitePrayer && player.prayerState.points < variant.prayerCost) return;
    if (!this.canCastSelfSpell(this.user, variant.spellName, 'arceuus')) return;
    if (player.combatTimers.resurrectCooldownTicks > 0) {
      this.sendGameMessage(this.user, [{ text: SPELL_COOLDOWN_MESSAGES.resurrection }]);
      return;
    }

    if (!infinitePrayer) {
      player.prayerState = { ...player.prayerState, points: player.prayerState.points - variant.prayerCost };
      player.stats.prayer.current = player.prayerState.points;
      if (player.prayerState.points === 0) this.finalizePrayerDepletion(this.user, this.worldState.tick);
    }
    player.combatTimers = { ...player.combatTimers, resurrectCooldownTicks: THRALL_RESURRECT_COOLDOWN_TICKS };
    spendSpellbookSwap(player);

    this.thrallSystem.despawnAll('recast');
    const tick = this.worldState.tick;
    const durationTicks = player.stats.magic.current * (this.mechanicsConfig.masterCombatAchievements === true ? 2 : 1);
    const thrall = createThrallActor({
      variant,
      position: this.thrallSpawnTile(player.position),
      tick,
      durationTicks,
      ownerId: PLAYER_ACTOR_ID,
    });
    this.spawnEncounterNpc(thrall);
    const visuals = THRALL_KIND_VISUALS[variant.kind];
    this.tickEvents.emit({
      type: 'spell_self_cast',
      animationId: THRALL_CAST_SEQ_ID,
      spotAnimId: visuals.playerCastSpotAnimId,
    });
    // Its spawn seq plays from the snapshot's `spawnTick`.
    this.tickEvents.emit({
      type: 'npc_graphic_applied',
      targetId: thrall.id,
      spotAnimId: visuals.spawnSpotAnimId,
      height: 0,
    });
  }

  private hasBookOfTheDead(): boolean {
    const player = this.player();
    return (
      Object.values(player.equipment).includes(BOOK_OF_THE_DEAD_ITEM_ID) ||
      player.inventory.some((slot) => slot?.id === BOOK_OF_THE_DEAD_ITEM_ID)
    );
  }

  /**
   * A uniformly random neighbor of `from` the thrall could step to under its own movement rules (`canNpcTakeStep`), or `from` itself when none is free; a lone free neighbor is taken without a draw. Captures: every one of the 8 neighbors occurs (docs/research/thrall-open-questions.md, What is settled).
   */
  private thrallSpawnTile(from: Coordinate): Coordinate {
    const free = THRALL_SPAWN_OFFSETS.map(([dx, dy]): Coordinate => [from[0] + dx, from[1] + dy]).filter((tile) =>
      canNpcTakeStep(from, tile, { width: 1, height: 1 }),
    );
    if (free.length === 0) return [from[0], from[1]];
    if (free.length === 1) return free[0];
    return this.combatDecisions.choose(
      { site: 'thrall.spawn.tile', tick: this.worldState.tick, actorId: PLAYER_ACTOR_ID },
      uniformOptions(free),
    );
  }

  public triggerHomeTeleport(): void {
    this.tickEvents.emit({
      type: 'spell_self_cast',
      animationId: 714,
      spotAnimId: 111,
    });
    this.lastTickEvents = this.tickEvents.flush();
  }

  public applyAction(action: EngineAction): void {
    this.replayTakeoverWork?.recordAction();
    switch (action.type) {
      case 'interfaceClick':
        this.queueInterfaceClick(action.interfaceId, action.component);
        break;
      case 'interfacePress':
        break;
      case 'setBossHp':
        this.setBossHp(action.hp);
        break;
      case 'applyBossHpPreset':
        this.applyBossHpPreset(action.hp, action.phase);
        break;
      case 'encounterCommand':
        this.queueEncounterCommand(action.command);
        break;
      default:
        this.applyPlayerAction(this.user, action);
    }
  }

  /** One of a character's own controls, whoever plays it. */
  private applyPlayerAction(who: PlayerRuntime, action: CharacterAction): void {
    switch (action.type) {
      case 'protectionPrayer':
        this.queueInput({ type: 'protection', prayer: action.prayer }, who);
        break;
      case 'offensivePrayer':
        this.queueInput({ type: 'boost', prayer: action.prayer }, who);
        break;
      case 'independentPrayer':
        this.queueInput({ type: 'independent', prayer: action.prayer }, who);
        break;
      case 'quickPrayerToggle':
        this.queueInput({ type: 'quickPrayers', selections: [...action.selections] }, who);
        break;
      case 'equipFromInventory': {
        const { inventoryIndex, itemId, slot } = action;
        this.queueInput({ type: 'equip', inventoryIndex, itemId, slot }, who);
        break;
      }
      case 'equipAmmoFromInventory':
        this.queueInput({ type: 'equip_ammo', inventoryIndex: action.inventoryIndex, itemId: action.itemId }, who);
        break;
      case 'unequip':
        this.queueInput({ type: 'unequip', slot: action.slot }, who);
        break;
      case 'unequipAmmo':
        this.queueInput({ type: 'unequip_ammo' }, who);
        break;
      case 'unequipQuiverAmmo':
        this.queueInput({ type: 'unequip_quiver_ammo' }, who);
        break;
      case 'itemAction': {
        const { inventoryIndex, option = 'default' } = action;
        this.queueInput({ type: 'use_item', inventoryIndex, option }, who);
        break;
      }
      case 'specialAttackToggle':
        this.queueInput({ type: 'special_attack_toggle' }, who);
        break;
      case 'runToggle':
        this.queueInput({ type: 'run_toggle' }, who);
        break;
      case 'castMarkOfDarkness':
        this.castMarkOfDarknessAs(who);
        break;
      case 'castDeathCharge':
        this.castDeathChargeAs(who);
        break;
      case 'castVengeance':
        this.queueInput({ type: 'cast_vengeance' }, who);
        break;
      case 'castCureMe':
        this.queueInput({ type: 'cast_cure_me' }, who);
        break;
      case 'castSpellbookSwap':
        this.queueInput({ type: 'cast_spellbook_swap', book: action.book }, who);
        break;
      case 'castThrall':
        this.queueInput({ type: 'cast_thrall', spellName: action.spellName }, who);
        break;
      case 'ctrlClick':
        this.setCtrlClick(who, action.ctrlKey);
        break;
      case 'swapInventory':
        this.swapSlots(who, action.from, action.to);
        break;
      case 'attackTarget':
        this.queueInput({ type: 'attack_target', targetId: action.targetId, manualCastSpell: null }, who);
        break;
      case 'manualCast':
        this.queueInput({ type: 'attack_target', targetId: action.targetId, manualCastSpell: action.spellName }, who);
        break;
      case 'npcInteraction':
        this.queueInput({ type: 'npc_interaction', targetId: action.targetId }, who);
        break;
      case 'locInteraction':
        this.queueInput({ type: 'loc_interaction', key: action.key }, who);
        break;
      case 'equipmentSlotClick':
        who.pendingEncounterInputs.equipmentSlotClicks.push(action.slot);
        break;
      case 'attackStyleChange':
        this.selectAttackStyle(who, action.index);
        break;
      case 'selectedSpellChange':
        this.selectSpell(who, action.spellName);
        break;
      case 'dropItem':
        this.queueInput({ type: 'drop_item', inventoryIndex: action.inventoryIndex }, who);
        break;
      case 'pickupGroundItem':
        this.queueInput({ type: 'pickup_ground_item', groundItemId: action.groundItemId }, who);
        break;
      default: {
        const _exhaustive: never = action;
        void _exhaustive;
      }
    }
  }

  public setObjTypeLoader(loader: ObjTypeLoader | null): void {
    this.objTypeLoader = loader;
    for (const who of this.players) this.recalculateEquipmentStats(who);
  }

  public setEquipment(equipment: PlayerEquipment): void {
    const player = this.player();
    const prevWeapon = player.equipment.weapon;
    player.equipment = equipment;
    this.recalculateEquipmentStats(this.user);
    if (equipment.weapon !== prevWeapon) {
      player.isSpecialAttackActive = false;
      this.syncAttackStyleForCurrentWeapon(this.user);
    }
  }

  private queueInput(op: PendingInputOp, who: PlayerRuntime = this.user): void {
    this.actorOf(who).pendingInputOps.push(op);
  }

  public queueUnequip(slot: keyof PlayerEquipment): void {
    this.queueInput({ type: 'unequip', slot });
  }

  public queueEquipFromInventory(inventoryIndex: number, itemId: number, slot: keyof PlayerEquipment): void {
    this.queueInput({ type: 'equip', inventoryIndex, itemId, slot });
  }

  public queueEquipAmmoFromInventory(inventoryIndex: number, itemId: number): void {
    this.queueInput({ type: 'equip_ammo', inventoryIndex, itemId });
  }

  public queueUnequipAmmo(): void {
    this.queueInput({ type: 'unequip_ammo' });
  }

  public queueUnequipQuiverAmmo(): void {
    this.queueInput({ type: 'unequip_quiver_ammo' });
  }

  public queueItemAction(inventoryIndex: number, option: ItemActionOption = 'default'): void {
    this.queueInput({ type: 'use_item', inventoryIndex, option });
  }

  /**
   * Queue a "Drop". Unlike eat/drink/equip this does NOT cancel the attack
   * interaction: dropping vials or bones mid-fight is routine in game and does not
   * stop the player attacking.
   */
  public queueDropItem(inventoryIndex: number): void {
    this.queueInput({ type: 'drop_item', inventoryIndex });
  }

  /**
   * Queue a "Take". The interaction persists across ticks while the player walks
   * onto the tile; {@link processItemPickup} resolves it before each tick's movement.
   */
  public queuePickupGroundItem(groundItemId: string): void {
    this.queueInput({ type: 'pickup_ground_item', groundItemId });
  }

  public queueSpecialAttackToggle(): void {
    this.queueInput({ type: 'special_attack_toggle' });
  }

  public getPendingSpecialAttackToggles(): number {
    return this.player().pendingInputOps.filter((op) => op.type === 'special_attack_toggle').length;
  }

  public projectSpecialAttackState(additionalOps: readonly PendingInputOp[] = []): boolean {
    const player = this.player();
    const isToggle = (op: PendingInputOp): boolean => op.type === 'special_attack_toggle';
    // Only a toggle turns it on, and this runs on every live render: skip working out the queued loadout.
    if (!player.isSpecialAttackActive && !player.pendingInputOps.some(isToggle) && !additionalOps.some(isToggle)) {
      return false;
    }
    return this.projectPendingInput(additionalOps).specialAttackActive;
  }

  /**
   * Predict what the queued inputs will do, walking the FIFO in arrival order as the next tick drains it,
   * so each sees what the ones before it spent and restored: at zero prayer a restore dose lets a prayer
   * clicked after it light, and Tumeken's Light can spend the points one would have needed. Answers whether
   * the special attack ends armed, and which prayer clicks find points left.
   *
   * A thrall cast also spends points within a tick but is not predicted. A `prayer_regeneration` or
   * `prayer_enhance` timer gives none on the tick it is drunk, so neither lights a prayer.
   */
  private projectPendingInput(additionalOps: readonly PendingInputOp[] = []): {
    readonly specialAttackActive: boolean;
    readonly prayerSteps: readonly PrayerActionStep[];
  } {
    const player = this.player();
    let active = player.isSpecialAttackActive;
    const prayerSteps: PrayerActionStep[] = [];
    const opQueues = [player.pendingInputOps, additionalOps];
    let loadout: EquipmentInputState = {
      inventory: player.inventory,
      equipment: player.equipment,
      combatSupplies: player.combatSupplies,
    };
    let itemState = this.getItemActionState(this.user, this.worldState.tick + 1);
    let tracklessItemUsed = false;
    let dropsClicks = this.dropsClicks(this.user, this.worldState.tick + 1);
    for (const ops of opQueues) {
      for (const op of ops) {
        if (dropsClicks && !isPrayerOp(op)) continue;
        switch (op.type) {
          case 'equip':
          case 'unequip':
          case 'equip_ammo':
          case 'unequip_ammo':
          case 'unequip_quiver_ammo': {
            const next = this.previewEquipmentOp(loadout, op);
            if (next) {
              if (next.equipment.weapon !== loadout.equipment.weapon) active = false;
              loadout = next;
            }
            break;
          }
          case 'special_attack_toggle': {
            const projectedPlayer = {
              ...player,
              ...loadout,
              specialAttack: itemState.specialAttack,
              activeEffects: itemState.activeEffects,
              prayerState: itemState.prayerState,
            };
            const activation = resolveInstantSpecialActivation(
              loadout.equipment.weapon,
              projectedPlayer,
              itemState.currentTick,
              this.instantSpecialContext(this.user, projectedPlayer, itemState.currentTick),
            );
            if (activation !== null) {
              active = false;
              const points = itemState.prayerState.points - (activation.activated ? activation.prayerCost : 0);
              itemState = {
                ...itemState,
                specialAttack: activation.specialAttack,
                prayerState: { ...itemState.prayerState, points },
              };
              break;
            }
            if (loadout.equipment.weapon !== undefined && hasSpecialAttack(loadout.equipment.weapon)) {
              active = !active;
            }
            break;
          }
          case 'drop_item':
            loadout = { ...loadout, inventory: removeInventorySlot(loadout.inventory, op.inventoryIndex) };
            break;
          case 'use_item': {
            const item = loadout.inventory[op.inventoryIndex];
            if (!item) break;
            const def = getItemAction(item.id, op.option);
            if (!def || isItemForbidden(def, this.itemUseRules())) break;
            const { track, delayTicks } = def;
            if (track === undefined && tracklessItemUsed) break;
            if (def.minHpToUse !== undefined && itemState.playerHP < def.minHpToUse) break;
            if (
              track !== undefined &&
              delayTicks > 0 &&
              !canUseAction(itemState.cooldownTracks, track, itemState.currentTick)
            )
              break;
            if (isItemActionRefused(def.effects, itemState)) break;
            itemState = this.resolveItemEffects(def.effects, itemState, loadout).newState;
            loadout = {
              ...loadout,
              inventory: this.consumeInventoryItem(this.user, loadout.inventory, op.inventoryIndex, def),
            };
            if (track !== undefined && delayTicks > 0) {
              itemState = {
                ...itemState,
                cooldownTracks: applyCooldown(itemState.cooldownTracks, track, itemState.currentTick, delayTicks),
              };
            }
            tracklessItemUsed ||= track === undefined;
            break;
          }
          case 'protection':
          case 'boost':
          case 'independent':
          case 'quickPrayers':
            prayerSteps.push({ action: op, hasPrayerPoints: itemState.prayerState.points > 0 });
            break;
          case 'run_toggle':
          case 'attack_target':
          case 'npc_interaction':
          case 'loc_interaction':
          case 'pickup_ground_item':
          case 'cast_thrall':
          case 'cast_vengeance':
          case 'cast_cure_me':
            break;
          case 'cast_spellbook_swap':
            dropsClicks = this.canCastSelfSpell(this.user, SPELLBOOK_SWAP_SPELL, 'lunar');
            break;
          default: {
            const exhaustive: never = op;
            void exhaustive;
          }
        }
      }
    }
    return { specialAttackActive: active, prayerSteps };
  }

  /**
   * This encounter's restat of one NPC, if any.
   */
  public getMonsterStatOverride(npcTypeId: number | undefined): MonsterStatOverride | undefined {
    if (npcTypeId === undefined) return undefined;
    return this.getEncounterRules()?.monsterStatOverrides?.[npcTypeId];
  }

  public getAdjustedTheoreticalDps(): FirstPartyPlayerAttackProjectionSummary | null {
    const player = this.player();
    const target = readoutTarget(this.worldState.getNpcs(), player, this.worldState.tick);

    if (!target || target.vitals.hp <= 0 || isBulwarkBlocking(player)) {
      return null;
    }

    const combatParams = this.getPlayerCombatParams(player);
    const formulaStyle = getFormulaStyle(player.equipment.weapon, player.selectedAttackStyleIndex);
    const activeSpell = resolveOrdinaryAutocast(player, target, player.combatSupplies);
    const resources = resolveAttackResources({
      weaponId: player.equipment.weapon,
      equipment: player.equipment,
      inventory: player.inventory,
      formulaStyle,
      supplies: player.combatSupplies,
      magicLevel: player.stats.magic.current,
      activeSpell: activeSpell?.name ?? null,
    });
    const engineContext = this.buildEngineContext(this.user);
    const encounterRules = this.getEncounterRules();
    const outgoingDamageMultiplier = resolveDynamic(encounterRules?.outgoingDamageMultiplier, engineContext) ?? 1;
    const standardAccuracyMode = isConflictionAttackEligible({
      equipment: player.equipment,
      formulaStyle,
      attackResources: resources,
    })
      ? 'steady_state'
      : 'single_roll';

    const weaponMotion = weaponAttackMotion(player, formulaStyle, false);
    // The Obligator's Thrust strip, for its large-target bonus.
    const thrustStrip = weaponMotion === 'thrust' ? obligatorStrip(player.position, target) : undefined;
    const targetDistance = chebyshevDistanceToRect(
      player.position[0],
      player.position[1],
      target.position[0],
      target.position[1],
      target.size,
    );
    const { impactDelayTicks } = playerAttackImpact({
      weaponId: player.equipment.weapon,
      formulaStyle,
      distance: targetDistance,
      timingSpell: activeSpell,
      weaponMotion,
    });
    return projectFirstPartyPlayerAttack({
      player,
      target,
      formulaStyle,
      resources,
      attackSpeedTicks: combatParams.attackSpeed,
      delivery: {
        style: formulaStyleToDamageType(formulaStyle),
        attackKind: formulaStyleToAttackKind(formulaStyle),
        impactDelayTicks,
      },
      application: { outgoingDamageMultiplier, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: false,
      standardAccuracyMode,
      ...(encounterRules === undefined ? {} : { encounterRules }),
      encounterContext: engineContext,
      lookupItemStats: (itemId): EquipmentStats | null => this.lookupItemStats(itemId),
      targetDistance,
      ...(thrustStrip === undefined ? {} : { obligatorRangeTiles: obligatorRangeTiles(thrustStrip, target) }),
    });
  }

  public setAttackTarget(targetId: ActorId | null): void {
    const player = this.player();
    player.pendingNpcInteraction = undefined;
    player.pendingLocInteraction = undefined;
    registerPlayerAttackIntent(player, this.worldState, { targetId, manualCastSpell: null });
    if (targetId !== null && player.attackTarget === null) this.emitAttackRefusal(this.user, targetId);
  }

  /**
   * The chat line for an attack an attack-blocked NPC just dropped, if it has one
   * (`NpcActor.attackBlockedMessage`). The attack itself is already gone: no swing, roll or hit.
   */
  private emitAttackRefusal(who: PlayerRuntime, targetId: ActorId | null): void {
    const target = targetId === null ? null : this.worldState.getNpc(targetId);
    const text = target ? playerAttackRefusalMessage(target, this.worldState.tick) : undefined;
    if (text !== undefined) this.sendGameMessage(who, [{ text }]);
  }

  /**
   * Whether the active encounter consumes this interaction. Pure query — nothing is queued.
   *
   * Callers gate on this and then dispatch through their normal input path, so the click is
   * still recorded for replay and still honors input lag.
   */
  public acceptsEncounterInput(input: EncounterInput): boolean {
    return this.acceptsInputFrom(this.user, input);
  }

  private acceptsInputFrom(who: PlayerRuntime, input: EncounterInput): boolean {
    return this.encounter.acceptsInput?.(input, this.buildEngineContext(who)) ?? false;
  }

  private getNpcInteractionTarget(who: PlayerRuntime, player: PlayerActor): NpcActor | null {
    const targetId = player.pendingNpcInteraction;
    if (targetId === undefined) return null;
    const target = this.worldState.getNpc(targetId);
    if (player.alive && target?.alive && this.acceptsInputFrom(who, { kind: 'npcInteraction', targetId })) {
      return target;
    }
    player.pendingNpcInteraction = undefined;
    return null;
  }

  /** The scenery objects the active encounter lets the player use (`Encounter.getLocInteractionTargets`). */
  public getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return this.encounter.getLocInteractionTargets?.() ?? [];
  }

  /**
   * Where a click on the object `key` would walk the player from where they stand now: the approach
   * tile the route search reaches first, or null for an unknown key. A pure query for the viewport's
   * destination marker; the engine routes the walk itself each tick.
   */
  public getLocInteractionDestination(key: string): Coordinate | null {
    return this.locDestinationFor(this.user, key);
  }

  private locDestinationFor(who: PlayerRuntime, key: string): Coordinate | null {
    const target = this.getLocInteractionTargets().find((candidate) => candidate.key === key);
    if (!target) return null;
    const from = this.actorOf(who).position;
    const route = findPathToAnyTile(from, target.approachTiles);
    return route[route.length - 1] ?? ([...from] as Coordinate);
  }

  /** The pile with this id, or null once it is gone. */
  public getGroundItem(id: string): Readonly<GroundItem> | null {
    return this.worldState.groundItems.find((item) => item.id === id) ?? null;
  }

  /**
   * The object the player has clicked and is walking to use (`EncounterLocInteractionTarget.key`), or
   * null when none is pending. A pure query; an object click still queued for the next tick is not
   * pending until that tick's input band takes it.
   */
  public getPendingLocInteraction(): string | null {
    return this.player().pendingLocInteraction ?? null;
  }

  /**
   * The ground-item pile the player has clicked Take on and not yet picked up (its `GroundItem.id`),
   * or null when none is pending. A pure query; a Take still queued for the next tick is not pending
   * until that tick's input band takes it.
   */
  public getPendingItemPickup(): string | null {
    return this.player().pendingItemPickup?.groundItemId ?? null;
  }

  private getLocInteractionTarget(player: PlayerActor): EncounterLocInteractionTarget | null {
    const key = player.pendingLocInteraction;
    if (key === undefined) return null;
    const target = this.getLocInteractionTargets().find((candidate) => candidate.key === key);
    if (player.alive && target && target.approachTiles.length > 0) return target;
    player.pendingLocInteraction = undefined;
    return null;
  }

  public queueEquipmentSlotClick(slot: EquipmentClickSlot): void {
    this.user.pendingEncounterInputs.equipmentSlotClicks.push(slot);
  }

  public queueInterfaceClick(interfaceId: string, component: number): void {
    this.user.pendingEncounterInputs.interfaceClicks.push({ interfaceId, component });
  }

  private forceSetProtectionPrayer(prayer: PrayerType | null, who: PlayerRuntime = this.user): void {
    if (prayer === null) {
      this.removeProtectionPrayer(who, this.worldState.tick);
      return;
    }
    const player = this.actorOf(who);
    if (player.activePrayer === prayer) {
      return;
    }
    const previousPrayer = player.activePrayer;
    player.activePrayer = prayer;
    this.enforceQuickPrayerInvariant(who);
    this.rebuildActivePrayers(who);
    this.tickEvents.emit({ type: 'prayer_changed', actorId: player.id, from: previousPrayer, to: prayer });
  }

  public getAttackTarget(): ActorId | null {
    return this.player().attackTarget;
  }

  /**
   * Whether the player's attack on its target is still on: false once an interface action on the
   * tick of the attack click (an equip) called the attack off while keeping the target to walk to.
   */
  public isAttackInteractionActive(): boolean {
    return this.player().attackInteractionActive;
  }

  /** Whether the style was taken: a click a Spellbook Swap drops is not. */
  public setSelectedAttackStyleIndex(index: number): boolean {
    return this.selectAttackStyle(this.user, index);
  }

  private selectAttackStyle(who: PlayerRuntime, index: number): boolean {
    if (this.dropsClicks(who, this.worldState.tick + 1)) return false;
    const player = this.actorOf(who);
    player.selectedAttackStyleIndex = index;
    const categoryKey = getWeaponCategoryKey(player.equipment.weapon);
    who.attackStylePerCategory[categoryKey] = index;
    return true;
  }

  public setAttackStylePerCategory(map: Record<string, number>): void {
    this.user.attackStylePerCategory = { ...map };
    this.syncAttackStyleForCurrentWeapon(this.user);
  }

  public getAttackStylePerCategory(): Record<string, number> {
    return this.user.attackStylePerCategory;
  }

  private syncAttackStyleForCurrentWeapon(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    const categoryKey = getWeaponCategoryKey(player.equipment.weapon);
    const rememberedIndex = who.attackStylePerCategory[categoryKey];
    player.selectedAttackStyleIndex =
      rememberedIndex !== undefined && getWeaponCategory(player.equipment.weapon).styles[rememberedIndex] !== undefined
        ? rememberedIndex
        : getDefaultAttackStyleIndex(
            player.equipment.weapon,
            player.combatSupplies.spellbook,
            player.equipmentStats.attackSpeed,
          );
  }

  private isTwoHanded(itemId: number): boolean {
    if (!this.objTypeLoader) return false;
    try {
      const obj = this.objTypeLoader.load(itemId);
      return obj.wearPos2 === 5;
    } catch {
      return false;
    }
  }

  private countEmptySlotsInInventory(inventory: Inventory, excludeIndex?: number): number {
    let count = 0;
    for (let i = 0; i < inventory.length; i++) {
      if (inventory[i] === null || i === excludeIndex) count += 1;
    }
    return count;
  }

  /**
   * BAND 2 — drain this tick's client ops as one FIFO.
   *
   * Ops are applied in the order they were clicked and each sees the state every
   * earlier op wrote, which is the whole of what a real server does with a tick's
   * packets (rsmod `PlayerInputProcess`).
   * Nothing here may re-group by op type: doing so decides same-tick races by
   * phase order, which is how a restore dose stopped enabling a prayer clicked
   * after it.
   */
  private processInputBand(who: PlayerRuntime, tick: number): void {
    const player = this.actorOf(who);
    this.enforcePrayerRestrictions(who, tick);

    const ops = player.pendingInputOps;
    if (ops.length === 0) return;
    player.pendingInputOps = [];

    // The replay log records the NET slot change for the tick, while tickEvents
    // carry every individual op. An off→on flick inside one tick is two ops and
    // two sounds, but nothing a replay has to reproduce.
    const protectionBefore = player.activePrayer;
    const boostBefore = player.boostPrayers;
    const independentBefore = player.independentPrayers;

    // An attack op earlier in this same tick outranks the interaction cancel an
    // eat/equip/drink op would otherwise apply: the target survives (movement
    // continues, "drag to melee") while the attack itself is called off.
    let attackOpSeen = false;
    // A trackless item (locator orb, rock cake) takes no cooldown, so nothing else stops a
    // second click landing on the same tick. One inventory option goes through per tick: the
    // capture shows nine orb uses, never two on one tick, but on CONSECUTIVE ticks.
    let tracklessItemUsed = false;
    // One rejection sound per tick, however many activations were refused.
    let prayerRejectionEmitted = false;
    let swapped = false;

    for (const op of ops) {
      // A click made after the swap on its own tick counts as made during the delay: a prayer waits and the rest is
      // dropped. A target or a tile works in either order (policy: the recordings do not order one tick's clicks).
      if (swapped && !isWorldClickOp(op)) {
        if (isPrayerOp(op)) player.pendingInputOps.push(op);
        continue;
      }
      switch (op.type) {
        case 'protection':
        case 'boost':
        case 'independent':
        case 'quickPrayers':
          prayerRejectionEmitted = this.applyPrayerOp(who, op, tick, prayerRejectionEmitted);
          break;
        case 'unequip':
        case 'equip':
        case 'equip_ammo':
        case 'unequip_ammo':
        case 'unequip_quiver_ammo':
          this.applyEquipmentOp(who, op, attackOpSeen);
          // Any click on an inventory item calls off an object the player was walking to use, whether
          // or not the item op then goes through; the walk goes on. Equipment-tab clicks (the unequip
          // ops) do not (osrs-docs, Entity Interactions). An object clicked after this op stands.
          if (op.type === 'equip' || op.type === 'equip_ammo') player.pendingLocInteraction = undefined;
          break;
        case 'use_item':
          tracklessItemUsed = this.applyItemOp(who, op, attackOpSeen, tracklessItemUsed);
          player.pendingLocInteraction = undefined;
          break;
        case 'drop_item':
          this.applyDropOp(who, op, tick);
          // Drop is an inventory click too: it calls off the object click as eating does, but keeps the
          // attack (queueDropItem) and the walk.
          player.pendingLocInteraction = undefined;
          break;
        case 'special_attack_toggle':
          this.applySpecialAttackToggle(who, player, tick);
          break;
        case 'run_toggle':
          // Any run-orb interaction drops a ctrl-click walk override, even when a
          // second click in the same tick puts run mode back where it started.
          player.ctrlClickOverride = false;
          player.isRunEnabled = !player.isRunEnabled;
          break;
        case 'attack_target':
          registerPlayerAttackIntent(player, this.worldState, op);
          if (op.targetId !== null && player.attackTarget === null) this.emitAttackRefusal(who, op.targetId);
          // A new walk/attack click replaces whatever the player was walking to take or use.
          player.pendingItemPickup = null;
          player.pendingNpcInteraction = undefined;
          player.pendingLocInteraction = undefined;
          attackOpSeen = true;
          break;
        case 'npc_interaction':
          if (this.acceptsInputFrom(who, { kind: 'npcInteraction', targetId: op.targetId })) {
            clearPlayerAttackIntent(player);
            player.pendingItemPickup = null;
            player.pendingLocInteraction = undefined;
            player.pendingNpcInteraction = op.targetId;
            player.lastInteractedNpcId = op.targetId;
          }
          break;
        case 'loc_interaction':
          // An unknown key (another encounter's recording, a retired object) or one the encounter
          // refuses is dropped, as a click on nothing would be. An accepted one replaces the attack,
          // talk or Take the player had in hand.
          if (
            this.getLocInteractionTargets().some((target) => target.key === op.key) &&
            this.acceptsInputFrom(who, { kind: 'locInteraction', key: op.key })
          ) {
            clearPlayerAttackIntent(player);
            player.pendingItemPickup = null;
            player.pendingNpcInteraction = undefined;
            player.pendingLocInteraction = op.key;
          }
          break;
        case 'pickup_ground_item':
          player.pendingNpcInteraction = undefined;
          player.pendingLocInteraction = undefined;
          player.pendingItemPickup = { groundItemId: op.groundItemId };
          break;
        case 'cast_thrall':
          this.castThrall(op.spellName);
          break;
        case 'cast_vengeance':
          this.castVengeance(who);
          break;
        case 'cast_cure_me':
          this.castCureMe(who);
          break;
        case 'cast_spellbook_swap':
          swapped = this.castSpellbookSwap(who, op.book);
          break;
        default: {
          const exhaustive: never = op;
          void exhaustive;
        }
      }
    }

    if (player.activePrayer !== protectionBefore) {
      this.logPlayerEvent(who, {
        tick,
        type: EventType.PRAYER_CHANGE,
        from: protectionBefore,
        to: player.activePrayer,
      });
    }
    for (const change of [
      ...prayerSetLogChanges(boostBefore, player.boostPrayers),
      ...prayerSetLogChanges(independentBefore, player.independentPrayers),
    ]) {
      this.logPlayerEvent(who, { tick, type: EventType.PRAYER_CHANGE, ...change });
    }
  }

  /**
   * Drop a protection prayer an encounter puts a timer on, at the END of the tick.
   *
   * The placement is the mechanic, not an implementation detail. Every source of damage
   * to the player resolves earlier in `advanceTick` (hazards, npc attacks, pending
   * projectile hits, post-tick), so a prayer expiring here has already covered this
   * tick's hits and only then goes dark. That is what the capture shows: under Divine
   * Severance the `prayer_protectfrom*` varbit flips to 0 on the same tick a hit reads
   * `value=0` (capture ticks 911 click / 912 off + blocked). Expiring at the TOP of a
   * tick instead would show the prayer up for a tick it no longer protects.
   *
   * So `expiresAfterTicks: n` means n ticks of protection, the last of which is also the
   * tick the player watches it switch off.
   */
  private expireTimedProtectionPrayer(who: PlayerRuntime, tick: number): void {
    const protRestrict = this.getEncounterRules()?.prayerRestrictions?.protection;
    if (typeof protRestrict !== 'object' || !('expiresAfterTicks' in protRestrict)) return;

    const player = this.actorOf(who);
    if (player.activePrayer === null || who.protectionPrayerActivatedTick === null) return;
    // `- 1` because the activation tick is the first protected one. Clamped so a
    // nonsensical 0 expires immediately rather than silently never expiring.
    const ticksBeforeExpiry = Math.max(0, protRestrict.expiresAfterTicks - 1);
    if (tick - who.protectionPrayerActivatedTick < ticksBeforeExpiry) return;

    this.removeProtectionPrayer(who, tick);
  }

  /**
   * The engine's single non-click path for taking the protection prayer down: expiry, encounter
   * blocks, disabling hits, and encounter/NPC callbacks all land here so their bookkeeping cannot
   * drift. Lockout durations and timing stay with the callers.
   */
  private removeProtectionPrayer(who: PlayerRuntime, tick: number): void {
    const player = this.actorOf(who);
    const previousPrayer = player.activePrayer;
    if (previousPrayer === null) return;
    player.activePrayer = null;
    // A later reactivation starts a fresh `expiresAfterTicks` window.
    who.protectionPrayerActivatedTick = null;
    this.enforceQuickPrayerInvariant(who);
    // Without this the prayer stays in `prayerState.activePrayers` and keeps draining
    // points after it has stopped protecting — `tickPrayerDrain` reads that list, not
    // `activePrayer`.
    this.rebuildActivePrayers(who);
    this.logPlayerEvent(who, { tick, type: EventType.PRAYER_CHANGE, from: previousPrayer, to: null });
    this.tickEvents.setTick(tick);
    this.tickEvents.emit({ type: 'prayer_changed', actorId: player.id, from: previousPrayer, to: null, forced: true });
  }

  /** Force off any prayer the encounter blocks outright, before this tick's ops run. */
  private enforcePrayerRestrictions(who: PlayerRuntime, tick: number): void {
    const rules = this.getEncounterRules();
    if (rules?.prayerRestrictions?.protection === 'blocked') this.removeProtectionPrayer(who, tick);
    if (rules?.prayerRestrictions?.offensive === 'blocked') this.removeBoostPrayers(who, tick, () => true);
    this.enforceQuickPrayerInvariant(who);
  }

  /** The non-click path for taking boost prayers down. See {@link removeProtectionPrayer}. */
  private removeBoostPrayers(who: PlayerRuntime, tick: number, shouldRemove: (prayer: PrayerType) => boolean): void {
    const player = this.actorOf(who);
    const removed = player.boostPrayers.filter(shouldRemove);
    if (removed.length === 0) return;
    player.boostPrayers = player.boostPrayers.filter((prayer) => !removed.includes(prayer));
    this.enforceQuickPrayerInvariant(who);
    this.rebuildActivePrayers(who);
    this.tickEvents.setTick(tick);
    for (const prayer of removed) {
      this.logPlayerEvent(who, { tick, type: EventType.PRAYER_CHANGE, from: prayer, to: null });
      this.tickEvents.emit({ type: 'prayer_changed', actorId: player.id, from: prayer, to: null, forced: true });
    }
  }

  /**
   * Apply ONE prayer-book or quick-prayer click against live state.
   *
   * Resolved one op at a time because the activation guard can observe prayer points restored by
   * an earlier op in the same tick (RSMod `PrayerTabScript.enablePrayer`).
   *
   * Returns the updated "a rejection was already announced this tick" flag.
   */
  private applyPrayerOp(who: PlayerRuntime, op: QueuedPrayerAction, tick: number, rejectionEmitted: boolean): boolean {
    // The book never offers a locked upgrade prayer, so an op naming one is dropped, not refused.
    const unlocked = (prayer: PrayerType): boolean => isPrayerUnlocked(prayer, this.mechanicsFor(who));
    if (op.type !== 'quickPrayers' && op.prayer !== null && !unlocked(op.prayer)) return rejectionEmitted;
    const action = op.type === 'quickPrayers' ? { ...op, selections: op.selections.filter(unlocked) } : op;
    const player = this.actorOf(who);
    const rules = this.getEncounterRules();
    const protRestrict = rules?.prayerRestrictions?.protection;
    const offRestrict = rules?.prayerRestrictions?.offensive;

    const outcome = resolvePrayerActions(
      {
        protection: player.activePrayer,
        boost: player.boostPrayers,
        independent: player.independentPrayers,
        quickPrayersActive: player.quickPrayersActive,
      },
      [action],
      player.prayerState.points > 0,
    );
    player.quickPrayersActive = outcome.quickPrayersActive;

    // A disabling hit refuses protection prayers for a few ticks; the attempt is a failed activation.
    const protectionLocked = tick < who.protectionPrayersDisabledUntilTick;
    const lockedAttempt =
      protectionLocked && outcome.protection !== null && outcome.activated.includes(outcome.protection)
        ? outcome.protection
        : null;
    const protectionBlocked = protRestrict === 'blocked' || protectionLocked;
    const rejected = outcome.rejected[0] ?? lockedAttempt;

    let nextRejectionEmitted = rejectionEmitted;
    if (rejected !== null && rejected !== undefined && !rejectionEmitted) {
      this.tickEvents.setTick(tick);
      this.tickEvents.emit({
        type: 'prayer_activation_failed',
        actorId: player.id,
        attemptedPrayer: rejected,
      });
      nextRejectionEmitted = true;
    }
    // The server's reply to a refused click under the lockout (L:5150; also ToB, Vardorvis, Yama).
    if (lockedAttempt !== null && outcome.rejected.length === 0) {
      this.tickEvents.setTick(tick);
      this.sendGameMessage(who, PRAYER_LOCKOUT_MESSAGE);
    }

    const nextProtection = protectionBlocked ? null : outcome.protection;
    const nextBoost = offRestrict === 'blocked' ? [] : outcome.boost;

    for (const transition of outcome.transitions) {
      if (
        (transition.slot === 'protection' && protectionBlocked) ||
        (transition.slot === 'boost' && offRestrict === 'blocked')
      ) {
        continue;
      }
      this.tickEvents.setTick(tick);
      this.tickEvents.emit({
        type: 'prayer_changed',
        actorId: player.id,
        from: transition.from,
        to: transition.to,
      });
      if (transition.from === PrayerType.RapidHeal || transition.to === PrayerType.RapidHeal) {
        this.restartHpRegen(who, tick, transition.to === PrayerType.RapidHeal);
      }
    }

    // Drain grace period (OSRS: a prayer does not drain on the tick it was
    // activated). Only a real inactive→active transition earns it, so a genuine
    // off→on flick keeps prayer free while rejected or no-op inputs do not.
    const activated = outcome.activated.filter(
      (prayer) => prayer === nextProtection || nextBoost.includes(prayer) || outcome.independent.includes(prayer),
    );
    if (activated.length > 0) {
      const prayerActivationTicks = { ...player.prayerState.prayerActivationTicks };
      for (const prayer of activated) {
        prayerActivationTicks[prayer] = tick;
      }
      player.prayerState = { ...player.prayerState, prayerActivationTicks };
    }

    if (
      nextProtection !== null &&
      outcome.activated.includes(nextProtection) &&
      typeof protRestrict === 'object' &&
      'expiresAfterTicks' in protRestrict
    ) {
      who.protectionPrayerActivatedTick = tick;
    }

    let changed = false;
    if (outcome.protectionTouched && player.activePrayer !== nextProtection) {
      player.activePrayer = nextProtection;
      changed = true;
    }

    if (outcome.boostTouched && !samePrayers(player.boostPrayers, nextBoost)) {
      player.boostPrayers = [...nextBoost];
      changed = true;
    }

    if (outcome.independentTouched && !samePrayers(player.independentPrayers, outcome.independent)) {
      player.independentPrayers = [...outcome.independent];
      changed = true;
    }

    this.enforceQuickPrayerInvariant(who);
    if (changed) this.rebuildActivePrayers(who);

    return nextRejectionEmitted;
  }

  /**
   * What one queued equipment op does to inventory, equipment and supplies, as the tick applies it.
   * Instant Inventory chains its client prediction through this, so it cannot drift from the tick.
   */
  public previewEquipmentOp(state: EquipmentInputState, action: QueuedEquipmentAction): EquipmentInputState | null {
    switch (action.type) {
      case 'unequip': {
        const preview = this.previewUnequipState(state.inventory, state.equipment, action.slot);
        return preview ? { ...state, ...preview } : null;
      }
      case 'equip': {
        const inventoryIndex = this.resolveQueuedEquipInventoryIndex(
          state.inventory,
          action.inventoryIndex,
          action.itemId,
        );
        const preview = this.previewEquipFromInventoryState(
          state.inventory,
          state.equipment,
          inventoryIndex,
          action.slot,
        );
        return preview ? { ...state, ...preview } : null;
      }
      case 'equip_ammo': {
        const inventoryIndex = this.resolveQueuedEquipInventoryIndex(
          state.inventory,
          action.inventoryIndex,
          action.itemId,
        );
        const inventory = this.previewEquipAmmoFromInventory(state.inventory, state.combatSupplies, inventoryIndex);
        return inventory
          ? { ...state, inventory, combatSupplies: { ...state.combatSupplies, equippedAmmo: { id: action.itemId } } }
          : null;
      }
      case 'unequip_ammo':
      case 'unequip_quiver_ammo': {
        // The stack drops into the first empty inventory slot. Only a worn quiver's stack is
        // reachable from the equipment panel.
        const source = action.type === 'unequip_ammo' ? 'equippedAmmo' : 'quiverAmmo';
        const ammo = state.combatSupplies[source];
        if (ammo === null || (source === 'quiverAmmo' && !isDizanasQuiver(state.equipment.cape))) return null;
        const emptyIndex = state.inventory.indexOf(null);
        if (emptyIndex === -1) return null;
        const inventory = [...state.inventory];
        inventory[emptyIndex] = { ...ammo };
        return { ...state, inventory, combatSupplies: { ...state.combatSupplies, [source]: null } };
      }
      default: {
        const exhaustive: never = action;
        return exhaustive;
      }
    }
  }

  private applyEquipmentOp(who: PlayerRuntime, action: QueuedEquipmentAction, attackOpSeen: boolean): void {
    const player = this.actorOf(who);
    const prevWeapon = player.equipment.weapon;
    const preview = this.previewEquipmentOp(
      { inventory: player.inventory, equipment: player.equipment, combatSupplies: player.combatSupplies },
      action,
    );
    if (!preview) return;
    player.inventory = preview.inventory;
    player.equipment = preview.equipment;
    player.combatSupplies = preview.combatSupplies;
    if (action.type === 'equip') {
      this.emitPlayerEvent(who, {
        type: 'item_equipped',
        slot: action.slot,
        itemId: action.itemId,
        equipSound: this.getEquipSoundKind(action.slot, action.itemId),
      });
    }

    this.recalculateEquipmentStats(who);
    if (player.equipment.weapon !== prevWeapon) {
      player.isSpecialAttackActive = false;
      this.syncAttackStyleForCurrentWeapon(who);
    }
    if (action.type === 'equip' || action.type === 'equip_ammo') {
      // OSRS: an interface action clears the weak queue, canceling the attack.
      // A target clicked earlier in THIS tick outranks that: it keeps the target
      // (so movement continues) and only the interaction is called off.
      if (attackOpSeen) {
        player.attackInteractionActive = false;
      } else {
        player.attackTarget = null;
      }
    }
  }

  private resolveQueuedEquipInventoryIndex(inventory: Inventory, preferredIndex: number, itemId: number): number {
    if (inventory[preferredIndex]?.id === itemId) {
      return preferredIndex;
    }
    return inventory.findIndex((slot) => slot?.id === itemId);
  }

  private getEquipSoundKind(slot: keyof PlayerEquipment, itemId: number): EquipSoundKind {
    if (slot === 'head') return 'helmet';
    if (slot === 'legs') return 'legs';
    if (slot === 'hands') return 'hands';
    if (slot === 'body') return this.isMetalBodyItem(itemId) ? 'metal_body' : 'fun';
    if (slot === 'weapon') {
      const category = getWeaponCategoryKey(itemId);
      return category === 'staff' || category === 'bladed_staff' || category === 'powered_staff' ? 'staff' : 'fun';
    }
    return 'fun';
  }

  private isMetalBodyItem(itemId: number): boolean {
    if (!this.objTypeLoader) return false;

    try {
      const name = this.objTypeLoader.load(itemId).name.toLowerCase();
      if (NON_METAL_BODY_NAME_FRAGMENTS.some((fragment) => name.includes(fragment))) {
        return false;
      }
      return METAL_BODY_NAME_FRAGMENTS.some((fragment) => name.includes(fragment));
    } catch {
      return false;
    }
  }

  private instantSpecialContext(who: PlayerRuntime, player: PlayerActor, tick: number): InstantSpecialContext {
    const rules = this.encounter.getEngineRules?.();
    return {
      energyCostMultiplier: resolveDynamic(rules?.specialAttacks?.energyCostMultiplier, {
        tick,
        player,
        world: this.worldState,
      }),
      raid: rules?.raid,
      infinitePrayer: this.mechanicsFor(who).infinitePrayer === true,
    };
  }

  /** The special attack click: an instant special goes off now, any other arms or disarms. */
  private applySpecialAttackToggle(who: PlayerRuntime, player: PlayerActor, tick: number): void {
    const activation = activateInstantSpecial(player, tick, this.instantSpecialContext(who, player, tick));
    if (activation === null) {
      if (player.equipment.weapon !== undefined && hasSpecialAttack(player.equipment.weapon)) {
        player.isSpecialAttackActive = !player.isSpecialAttackActive;
      }
      return;
    }
    if (!activation.activated) {
      if (activation.message !== undefined) {
        this.sendGameMessage(who, [{ text: activation.message }]);
      }
      return;
    }
    if (activation.visual) this.emitPlayerEvent(who, { type: 'player_graphic_applied', ...activation.visual });
    if (activation.effect === 'tumekensLight') this.applyEffectsToPlayer(who, TUMEKENS_LIGHT_EFFECTS);
    if (activation.prayerCost > 0) this.applyPrayerPointsDelta(-activation.prayerCost, who);
  }

  /** What the encounter says about using items, as {@link isItemForbidden} reads it. */
  private itemUseRules(): ItemUseRules {
    const rules = this.getEncounterRules();
    return { raid: rules?.raid, blockHealingPotions: rules?.itemRestrictions?.blockHealingPotions };
  }

  private commitItemActionState(who: PlayerRuntime, newState: ItemActionState): void {
    const player = this.actorOf(who);
    player.vitals.hp = newState.playerHP;
    player.vitals.maxHp = newState.maxHP;
    player.stats = newState.stats;
    player.poisonState = newState.poisonState;
    player.prayerState = newState.prayerState;
    player.runEnergy = newState.runEnergy;
    player.specialAttack = newState.specialAttack;
    player.combatTimers = newState.combatTimers;
    player.activeEffects = newState.activeEffects;
  }

  /** Apply effects from no item click (a special, a passive, a supply's pulse), under the encounter's rules. */
  private applyEffectsToPlayer(who: PlayerRuntime, effects: readonly EffectOp[]): void {
    const state = this.getItemActionState(who, this.worldState.tick);
    this.commitItemActionState(who, this.resolveItemEffects(effects, state, this.actorOf(who)).newState);
    this.syncVitalsToStats(who);
  }

  private getItemActionState(who: PlayerRuntime, tick: number): ItemActionState {
    const player = this.actorOf(who);
    return {
      playerHP: player.vitals.hp,
      maxHP: player.vitals.maxHp,
      stats: player.stats,
      poisonState: player.poisonState,
      prayerState: player.prayerState,
      runEnergy: player.runEnergy,
      specialAttack: player.specialAttack,
      combatTimers: player.combatTimers,
      cooldownTracks: player.cooldownTracks,
      activeEffects: player.activeEffects,
      currentTick: tick,
    };
  }

  private resolveItemEffects(
    effects: readonly EffectOp[],
    state: ItemActionState,
    loadout: Pick<EquipmentInputState, 'equipment' | 'inventory'>,
  ) {
    const itemRules = this.getEncounterRules()?.itemRestrictions;
    const filteredEffects = effects.filter((effect) => {
      if (itemRules?.blockHealing && isHealingEffect(effect)) return false;
      if (
        itemRules?.blockPrayerRestore &&
        (effect.op === 'restore_prayer_formula' ||
          effect.op === 'restore_prayer_full' ||
          effect.op === 'prayer_enhance' ||
          (effect.op === 'apply_timed_effect' && effect.effectType === 'prayer_regeneration'))
      )
        return false;
      return true;
    });
    return {
      filteredEffects,
      newState: applyEffects(filteredEffects, state, {
        healing: itemRules?.blockHealing ? 0 : itemRules?.healingMultiplier,
        prayerRestore: itemRules?.blockPrayerRestore ? 0 : itemRules?.prayerRestoreMultiplier,
        blockOverheal: itemRules?.blockOverheal,
        enhancedPrayerRestoration: hasPrayerRestorationEnhancement(loadout),
        ringOfEnduranceEquipped: loadout.equipment.ring === RING_OF_ENDURANCE_ITEM_ID,
      }),
    };
  }

  private consumeInventoryItem(who: PlayerRuntime, inventory: Inventory, index: number, def: ItemActionDef): Inventory {
    const policy =
      this.mechanicsFor(who).vialSmasher === true &&
      def.consume.type === 'replace' &&
      def.consume.withId === EMPTY_VIAL_ID
        ? ({ type: 'remove' } as const)
        : def.consume;
    return consumeItem(inventory, index, policy);
  }

  private applyItemOp(
    who: PlayerRuntime,
    action: QueuedItemAction,
    attackOpSeen: boolean,
    tracklessItemUsed: boolean,
  ): boolean {
    const player = this.actorOf(who);
    // Canceling the attack splits in two, and the halves fire at different points.
    //
    // The interaction cancel is unconditional: the click cancels the attack even
    // when the consume itself is refused. Only a target clicked earlier in THIS
    // tick reaches here, and it keeps its target so movement continues ("drag to
    // melee"); the attack alone is called off.
    if (attackOpSeen) {
      player.attackInteractionActive = false;
    }

    const item = player.inventory[action.inventoryIndex];
    if (!item) return tracklessItemUsed;

    const def = getItemAction(item.id, action.option);
    if (!def) {
      if (action.option === 'default') {
        who.pendingEncounterInputs.usedItemIds.push(item.id);
        if (this.getEncounterRules()?.itemUseEndsAttack?.(item.id, this.buildEngineContext(who))) {
          clearPlayerAttackIntent(player);
        }
      }
      return tracklessItemUsed;
    }
    if (isItemForbidden(def, this.itemUseRules())) return tracklessItemUsed;

    const { track, delayTicks } = def;
    const usesTrackCooldown = track !== undefined && delayTicks > 0;

    if (usesTrackCooldown && !canUseAction(player.cooldownTracks, track, this.worldState.tick)) {
      return tracklessItemUsed;
    }

    // One trackless use per tick. Nothing else gates them — that is the point of having no
    // cooldown — so without this a queued double-click would deal double damage on one tick.
    if (track === undefined && tracklessItemUsed) {
      return tracklessItemUsed;
    }

    // Minimum HP guard (e.g. divine potions can't be drunk below 11 HP).
    if (def.minHpToUse !== undefined && player.vitals.hp < def.minHpToUse) {
      return tracklessItemUsed;
    }

    const state = this.getItemActionState(who, this.worldState.tick);
    // Refused like a click on cooldown: no dose used, no cooldown started, and the player keeps attacking.
    if (isItemActionRefused(def.effects, state)) return tracklessItemUsed;
    const { filteredEffects, newState } = this.resolveItemEffects(def.effects, state, player);
    const effectApplied = newState !== state;

    this.commitItemActionState(who, newState);

    // Self-damage items (divine potions, rock cake, locator orb) show a real
    // damage hitsplat in OSRS — which also makes the overhead health bar
    // appear. applyEffects only mutates HP silently, so emit the visual event
    // here. Damage is clamped to the 1-HP floor handleSelfDamage enforces.
    const hasSelfDamage = filteredEffects.some(
      (effect) => effect.op === 'self_damage' || effect.op === 'self_damage_formula',
    );
    if (effectApplied && hasSelfDamage) {
      const selfDamageDealt = Math.max(0, state.playerHP - newState.playerHP);
      endPowerOfDeathOnDamage(player, selfDamageDealt);
      // Emitted even at 0: a guzzle against the 1-HP floor still hits, for 0 (OSRS Wiki, Dwarven
      // rock cake rev 15341177). `block` is the 0-damage splat type the combat path already uses.
      this.emitPlayerHitsplat(who, {
        amount: selfDamageDealt,
        hitsplatType: selfDamageDealt > 0 ? 'damage' : 'block',
      });

      // Not gated on `selfDamageDealt`, for the same reason the splat above is not: the 0-damage
      // guzzle is still a hit, and Redemption procs on any hit (rev 15148542).
      //
      // Only ROCK CAKE is established as a hit. The locator orb and the divine-potion HP cost are
      // undocumented either way, and are included as a deliberate call that all three are one
      // mechanism. Revisit if a capture settles them.
      //
      // The necklace answers now, with what is worn and the hitpoints left at this click. Redemption is
      // deferred until the input FIFO finishes draining: one clicked after the item on this same tick
      // is not lit yet.
      who.selfDamageHitPending = this.tryPhoenixNecklace(this.worldState.tick, who)
        ? null
        : {
            hpBeforeStall:
              track === undefined && def.consume.type === 'none'
                ? state.playerHP
                : who.selfDamageHitPending?.hpBeforeStall,
          };
    }

    player.inventory = this.consumeInventoryItem(who, player.inventory, action.inventoryIndex, def);

    if (usesTrackCooldown) {
      player.cooldownTracks = applyCooldown(player.cooldownTracks, track, this.worldState.tick, delayTicks);
      this.emitPlayerEvent(who, {
        type: 'item_consumed',
        track,
        itemId: item.id,
      });
    }

    // OSRS Wiki (Food/Fast foods): eating food adds to the existing attack
    // cooldown while a weapon is mid-swing. The helper no-ops when the weapon
    // is already ready, preserving the wiki rule "eating with a ready weapon
    // adds no delay". Values stack additively across combo-eats (e.g. shark +
    // karambwan = 3 + 2 = 5 tick total delay).
    if (track !== undefined) {
      this.combatSystem.extendNextAttackTickIfActive(player.id, this.worldState.tick, getAttackDelayForTrack(track));
    }

    // The target clear is the other half, and only a consume that actually ran
    // earns it: a click refused by the cooldown leaves the player attacking.
    if (!attackOpSeen) {
      player.attackTarget = null;
    }

    if (def.playerGraphic !== undefined && effectApplied) {
      this.emitPlayerEvent(who, {
        type: 'player_graphic_applied',
        spotAnimId: def.playerGraphic,
      });
    }

    this.syncVitalsToStats(who);
    return tracklessItemUsed || track === undefined;
  }

  /**
   * Drop one item onto the player's current tile. A stackable id merges into a
   * pile of the same id already on that tile.
   *
   * A merge keeps the pile's original `droppedTick`, so it holds its place in the
   * right-click list instead of jumping to the top. Both servers refresh a lifetime
   * on merge, but there is no lifetime here (see GROUND_ITEM despawn note in
   * types/groundItems.ts) and ordering is the only thing the tick still drives.
   */
  private applyDropOp(who: PlayerRuntime, action: QueuedDropAction, currentTick: number): void {
    const player = this.actorOf(who);

    const item = player.inventory[action.inventoryIndex];
    if (!item) return;

    const quantity = item.quantity ?? 1;
    const stackable = isStackableItem(item.id, quantity, this.objTypeLoader);
    const tile: Coordinate = [player.position[0], player.position[1]];

    player.inventory = removeInventorySlot(player.inventory, action.inventoryIndex);

    const mergeIndex = stackable
      ? this.worldState.groundItems.findIndex(
          (pile) => pile.itemId === item.id && pile.position[0] === tile[0] && pile.position[1] === tile[1],
        )
      : -1;
    const mergeTarget = mergeIndex === -1 ? undefined : this.worldState.groundItems[mergeIndex];

    if (mergeTarget) {
      this.worldState.groundItems[mergeIndex] = {
        ...mergeTarget,
        quantity: mergeTarget.quantity + quantity,
      };
    } else {
      this.worldState.groundItems.push({
        id: this.worldState.nextGroundItemId(),
        itemId: item.id,
        quantity,
        position: tile,
        droppedTick: currentTick,
      });
    }

    this.emitPlayerEvent(who, { type: 'ground_item_dropped', itemId: item.id, quantity, position: tile });

    this.recalculateEquipmentStats(who);
  }

  /**
   * Resolve a pending "Take" once the player is standing on the pile's tile.
   *
   * Runs BEFORE this tick's movement, so being on the tile is a precondition the
   * step cannot satisfy for itself: clicking a pile you already stand on takes one
   * tick, walking to one takes the arrival tick and then one more.
   *
   * Only ever one pile per tick — {@link PendingItemPickup} is a single slot that
   * {@link queuePickupGroundItem} overwrites, so several Takes inside one tick
   * resolve to the last one clicked, exactly as the client's single interaction does.
   *
   * The interaction is dropped when the pile is gone (despawned or already taken) and
   * kept alive while the player is still walking. A full inventory ends the
   * interaction rather than retrying every tick, matching the single failure message
   * the real client shows.
   */
  private processItemPickup(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    const pending = player.pendingItemPickup;
    if (!pending) return;

    const index = this.worldState.groundItems.findIndex((item) => item.id === pending.groundItemId);
    const target = index === -1 ? undefined : this.worldState.groundItems[index];
    if (!target) {
      player.pendingItemPickup = null;
      return;
    }

    if (player.position[0] !== target.position[0] || player.position[1] !== target.position[1]) {
      return;
    }

    player.pendingItemPickup = null;

    const stackable = isStackableItem(target.itemId, target.quantity, this.objTypeLoader);
    const nextInventory = addItemToInventory(player.inventory, target.itemId, target.quantity, stackable);
    if (!nextInventory) {
      // Nothing to tell the player with: this app has no chatbox, so the client's
      // "You don't have enough inventory space to hold that item." has nowhere to
      // go. The interaction simply ends and the pile stays put.
      return;
    }

    player.inventory = nextInventory;
    this.worldState.groundItems.splice(index, 1);
    this.recalculateEquipmentStats(who);
    this.emitPlayerEvent(who, {
      type: 'ground_item_taken',
      itemId: target.itemId,
      quantity: target.quantity,
      position: [target.position[0], target.position[1]] as Coordinate,
    });
  }

  private processActiveEffects(who: PlayerRuntime, currentTick: number): void {
    const player = this.actorOf(who);
    if (player.activeEffects.length === 0) {
      return;
    }

    const nextEffects: EffectTimer[] = [];
    for (const effect of player.activeEffects) {
      if (effect.startedTick === currentTick) {
        nextEffects.push(effect);
        continue;
      }
      const nextTicksRemaining = effect.ticksRemaining - 1;

      // Ahead of the expiry check: the last of a prayer enhance's restores lands on its expiry tick.
      if (
        effect.type === 'prayer_enhance' &&
        player.alive &&
        (effect.tickDuration - nextTicksRemaining) % effect.data.intervalTicks === 0
      ) {
        player.prayerState = {
          ...player.prayerState,
          points: restorePrayerPoints(player.prayerState.points, player.prayerState.maxPoints, 1),
        };
      }

      // Also ahead of it: a silk dressing's last heal lands as it runs out.
      const pulsing = getPulsingEffect(effect.type);
      if (pulsing !== undefined && player.alive) {
        const elapsed = effect.tickDuration - nextTicksRemaining;
        if (elapsed % pulsing.intervalTicks === 0 && elapsed / pulsing.intervalTicks <= pulsing.pulses) {
          this.applyEffectsToPlayer(who, pulsing.effects);
        }
      }

      if (nextTicksRemaining <= 0) {
        // A delayed heal that comes due on the tick a queued hit killed the player must not
        // land: the timer band runs AFTER the queue band, so without this the death
        // screen reports positive hitpoints on a player who is already `alive: false`.
        if (effect.type === 'delayed_heal' && player.alive) {
          const cappedHeal = Math.min(player.vitals.maxHp, player.vitals.hp + effect.data.amount);
          player.vitals.hp = Math.max(player.vitals.hp, cappedHeal);
          this.syncVitalsToStats(who);
          if (effect.data.runEnergy !== undefined) {
            player.runEnergy = restoreRunEnergy(player.runEnergy, effect.data.runEnergy);
          }
        } else if (effect.type === 'overload' && player.alive) {
          // On expiry: heals 50 HP and combat boosts wear off
          // (https://oldschool.runescape.wiki/w/Overload_(Nightmare_Zone)?oldid=15184317);
          // leaving drained skills below base untouched matches divine potion expiry.
          const cappedHeal = Math.min(player.vitals.maxHp, player.vitals.hp + effect.data.expiryHeal);
          player.vitals.hp = Math.max(player.vitals.hp, cappedHeal);
          player.stats = resetBoostedCombatStats(player.stats);
          this.syncVitalsToStats(who);
          // Expiry game message corroborated by RuneLite BSD-2 NightmareZonePlugin.java (commit ba34df51).
          this.sendGameMessage(who, [{ text: 'The effects of overload have worn off, and you feel normal again.' }]);
        }
        continue;
      }

      if (effect.type === 'overload') {
        let nextData = effect.data;
        if (player.alive && nextData.selfDamageHitsRemaining > 0 && currentTick >= nextData.nextSelfDamageTick) {
          const { selfDamagePerHit } = nextData;
          const land = (): void => this.landOverloadHit(who, selfDamagePerHit);
          if (!this.holdHit(who, land)) land();
          nextData = {
            ...nextData,
            selfDamageHitsRemaining: nextData.selfDamageHitsRemaining - 1,
            nextSelfDamageTick: nextData.nextSelfDamageTick + nextData.selfDamageIntervalTicks,
          };
        }
        // The shock a hit lands after. Not a hit itself: no flinch, and the player's own attack
        // on the tick keeps the slot (`describePlayerPrimaryEvents`).
        if (
          player.alive &&
          nextData.selfDamageHitsRemaining > 0 &&
          currentTick === nextData.nextSelfDamageTick - nextData.selfDamageHitDelayTicks
        ) {
          this.emitPlayerEvent(who, {
            type: 'player_graphic_applied',
            spotAnimId: OVERLOAD_SHOCK_SPOTANIM_ID,
            sequenceId: OVERLOAD_SHOCK_SEQ_ID,
          });
        }
        if (
          player.alive &&
          nextData.pulseIntervalTicks > 0 &&
          (effect.tickDuration - nextTicksRemaining) % nextData.pulseIntervalTicks === 0
        ) {
          player.stats = applyOverloadBoost(player.stats, nextData.percent, nextData.flat);
        }
        nextEffects.push({ ...effect, ticksRemaining: nextTicksRemaining, data: nextData });
        continue;
      }

      if (effect.type === 'prayer_regeneration' && (effect.tickDuration - nextTicksRemaining) % 12 === 0) {
        player.prayerState = {
          ...player.prayerState,
          points: restorePrayerPoints(player.prayerState.points, player.prayerState.maxPoints, 1),
        };
      }

      nextEffects.push({ ...effect, ticksRemaining: nextTicksRemaining });
    }

    player.activeEffects = nextEffects;
  }

  private landOverloadHit(who: PlayerRuntime, damage: number): void {
    const player = this.actorOf(who);
    const { tick } = this.worldState;
    // Hits after the first can kill if HP dropped below 10 while the remaining hits are landing
    // (https://oldschool.runescape.wiki/w/Overload_(Nightmare_Zone)?oldid=15184317).
    const dealt = Math.min(damage, Math.max(0, player.vitals.hp));
    if (dealt > 0) {
      endPowerOfDeathOnDamage(player, dealt);
      player.vitals.hp -= dealt;
      this.syncVitalsToStats(who);
    }
    this.emitPlayerHitsplat(who, {
      amount: dealt,
      hitsplatType: dealt > 0 ? 'damage' : 'block',
    });
    this.killPlayerIfDepleted(who, tick, 'Overload');
    this.reactToHit(tick, who);
  }

  /**
   * The counter steps every 30 ticks and each step's hit lands on the tick after: 13 of 13 poison hits and the one
   * venom hit after a step in the private gameplay captures of the Great Olm, Duke, Yama and Zulrah
   * (great-olm-sub-820: poison 10 to 9 on t5158, a hit of 2 on t5159).
   */
  private processPoison(who: PlayerRuntime, currentTick: number): void {
    const player = this.actorOf(who);
    const due = who.poisonHitDue;
    who.poisonHitDue = null;
    if (due !== null) {
      const source = due.kind === 'venom' ? 'Venom' : 'Poison';
      const land = (): void => {
        const { tick } = this.worldState;
        this.applyDamage(due.damage, 'typeless', source, tick, undefined, undefined, { damageOverTime: due.kind }, who);
      };
      if (!this.holdHit(who, land)) land();
      if (!player.alive) return;
    }
    // Timer is inactive while not poisoned/immune — don't advance counter.
    if (player.poisonState.poisonVarp === 0) {
      return;
    }
    // A poison applied by THIS tick's hit does not also tick down on it.
    if (player.poisonState.startedTick === currentTick) {
      return;
    }

    const nextCounter = player.poisonState.poisonTickCounter - 1;
    if (nextCounter > 0) {
      player.poisonState = {
        ...player.poisonState,
        poisonTickCounter: nextCounter,
      };
      return;
    }

    const tickResult = tickPoisonState(player.poisonState);
    player.poisonState = {
      ...tickResult.state,
      poisonTickCounter: POISON_TICK_INTERVAL,
    };

    if (tickResult.damage > 0) {
      const kind = tickResult.state.poisonVarp >= VENOM_THRESHOLD ? 'venom' : 'poison';
      who.poisonHitDue = { damage: tickResult.damage, kind };
    }
  }

  public getItemEquipSlot(itemId: number): keyof PlayerEquipment | null {
    if (!this.objTypeLoader) return null;
    try {
      const obj = this.objTypeLoader.load(itemId);
      if (!obj.isEquippable()) return null;
      return WEAR_POS_TO_SLOT[obj.wearPos1] ?? null;
    } catch {
      return null;
    }
  }

  /**
   * True when the item is worn ammunition (cache wear position 13). Ammo is
   * equippable but not a `keyof PlayerEquipment`, so `getItemEquipSlot` returns
   * null for it; callers use this to route to the ammo-supply equip path.
   */
  public isAmmoItem(itemId: number): boolean {
    if (!this.objTypeLoader) return false;
    try {
      const obj = this.objTypeLoader.load(itemId);
      return obj.isEquippable() && obj.wearPos1 === AMMO_WEAR_POSITION;
    } catch (error) {
      if (error instanceof Error && error.message === `Unknown item ${itemId}`) return false;
      throw error;
    }
  }

  public getEquipmentStats(): EquipmentStats {
    return this.player().equipmentStats;
  }

  private recalculateEquipmentStats(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    // https://oldschool.runescape.wiki/w/Ring_of_endurance: removing the ring
    // immediately halves its extended stamina. Every equipment mutation passes here.
    if (player.equipment.ring !== RING_OF_ENDURANCE_ITEM_ID) {
      player.activeEffects = player.activeEffects.flatMap((effect) => {
        if (effect.type !== 'stamina' || !effect.ringExtended) return [effect];
        const ticksRemaining = Math.floor(effect.ticksRemaining / 2);
        return ticksRemaining > 0 ? [{ ...effect, ticksRemaining, ringExtended: false }] : [];
      });
    }
    if (this.objTypeLoader) {
      player.equipmentStats = computeTotalEquipmentStats(player.equipment, this.objTypeLoader);
    } else {
      player.equipmentStats = createEmptyEquipmentStats();
    }
  }

  /**
   * Queue one prayer-book click on a protection prayer. Appends rather than
   * overwrites: clicks arriving inside the same tick are separate server actions
   * and the off→on pair of a 1-tick flick has to survive as two of them.
   */
  public queueProtectionPrayer(prayer: PrayerType | null): void {
    this.queueInput({ type: 'protection', prayer });
  }

  /**
   * Queue one prayer-book click on a boost prayer, which turns off every lit prayer it conflicts
   * with. Null turns every boost prayer off. See {@link queueProtectionPrayer}.
   */
  public queueBoostPrayer(prayer: PrayerType | null): void {
    this.queueInput({ type: 'boost', prayer });
  }

  /**
   * Queue one prayer-book click on an independent prayer. Unlike the slot clicks this is a
   * membership toggle: it never evicts another prayer. See {@link queueProtectionPrayer}.
   */
  public queueIndependentPrayer(prayer: PrayerType): void {
    this.queueInput({ type: 'independent', prayer });
  }

  /**
   * Queue one quick-prayer orb click. The op is a flip of the quick-prayer flag, so
   * the direction is decided here against live simulation state, never by the caller
   * — two clicks inside one tick are two actions that land back on the starting state
   * (https://oldschool.runescape.wiki/w/Prayer#Quick_prayers).
   */
  public queueQuickPrayerToggle(selections: readonly PrayerType[]): void {
    this.queueInput({ type: 'quickPrayers', selections: [...selections] });
  }

  /** Queue one run-orb click. Same flip semantics as {@link queueQuickPrayerToggle}. */
  public queueRunToggle(): void {
    this.queueInput({ type: 'run_toggle' });
  }

  /**
   * Client-side prediction of the queued prayer inputs: what the prayer state
   * will be once the next tick drains the queue. The real client lights the button
   * the moment it is clicked and lets the server confirm, which is exactly what the
   * interface reads this for.
   */
  public resolvePendingPrayerInput(): PrayerInputOutcome {
    const player = this.player();
    return resolvePrayerActionSteps(
      {
        protection: player.activePrayer,
        boost: player.boostPrayers,
        independent: player.independentPrayers,
        quickPrayersActive: player.quickPrayersActive,
      },
      // Read on every published state, and most have no prayer click to work out.
      player.pendingInputOps.some(isPrayerOp) ? this.projectPendingInput().prayerSteps : [],
    );
  }

  /** The encounter's typed payload for the current tick: fight state and visuals together. */
  public getEncounterSnapshot(): EncounterSnapshot {
    return this.encounter.getSnapshot({
      tick: this.worldState.tick,
      mechanics: this.mechanicsConfig,
      world: this.worldState,
    });
  }

  /**
   * Snapshot this engine as the START of a run.
   *
   * The loadout below is read live, which is only the run's STARTING loadout because every
   * caller invokes this at run start (right after seeding inventory/equipment/supplies, before
   * the first tick). Calling it mid-run instead yields a bootstrap whose "initial" loadout is
   * whatever the player is holding now, and a takeover reconstructing from it replays the whole
   * fight with gear the player did not open with.
   */
  public getRunConfig(): EngineRunConfig {
    const player = this.player();
    const encounterVersion = encounterReplayVersion(this.encounter.kind);
    const partnerVersion = encounterPartnerVersion(this.encounter.kind);
    return {
      completionOwnership: this.completionOwnership,
      encounter: {
        kind: this.encounter.kind,
        seeds: this.encounter.getSeeds(),
      },
      bootstrap: {
        version: ENGINE_RUN_BOOTSTRAP_VERSION,
        // A kind outside the catalog (a test fixture) has no epoch; omitted, its takeover is refused.
        ...(encounterVersion === null ? {} : { encounterVersion }),
        startPosition: [...this.runStartPosition] as Coordinate,
        baseStats: cloneBaseStats(this.configuredStats),
        ...(this.startHp === undefined ? {} : { startHp: this.startHp }),
        enableIntro: this._introEnabled,
        ...(this.encounterConfig === undefined ? {} : { encounterConfig: this.encounterConfig }),
        mechanicsConfig: { ...this.mechanicsConfig },
        inventory: player.inventory.map((slot) => (slot ? { ...slot } : null)),
        equipment: { ...player.equipment },
        combatSupplies: cloneCombatSupplies(player.combatSupplies),
        attackStylePerCategory: { ...this.user.attackStylePerCategory },
        prepotApplied: this.prepotApplied,
        combatSeed: this.combatSeed,
        ...(this.runPartners.length === 0
          ? {}
          : {
              partners: this.runPartners.map((partner) => recordPartner(partner, this.mechanicsConfig)),
              ...(partnerVersion === null ? {} : { partnerVersion }),
            }),
      },
    };
  }

  private seedCombatRandom(seed: number): void {
    this.combatSeed = seed;
    this.combatRandom = this.combatRandomOverride ?? mulberry32(seed);
  }

  /**
   * Restore every input a reconstruction must reproduce, before the world is rebuilt.
   *
   * Ordering is load-bearing: these all feed `initializeWorld`/`createPlayerActor`, so a caller
   * that applies them after `reset()` gets a world built from the wrong baseline.
   *
   * The mechanics are merged, not applied through `setMechanicsConfig`: its tick-zero run setup
   * edit would configure the opening against the outgoing world, which `initializeWorld` then
   * clears, leaving the encounter believing its opening actors exist. `initializeWorld` configures
   * the run start once, against the new world.
   */
  private applyRunBootstrap(bootstrap: EngineRunBootstrap): void {
    this.configuredStats = cloneBaseStats(bootstrap.baseStats);
    this.startHp = Number.isFinite(bootstrap.startHp) ? bootstrap.startHp : undefined;
    this._introEnabled = bootstrap.enableIntro;
    this.user.attackStylePerCategory = { ...bootstrap.attackStylePerCategory };
    this.seedCombatRandom(bootstrap.combatSeed);
    this.playerMechanicsConfig = { ...bootstrap.mechanicsConfig };
    this.mergeMechanicsConfig();
  }

  private rebuildActivePrayers(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    const prayers: PrayerType[] = [];
    if (player.activePrayer && PRAYER_CATEGORIES[player.activePrayer] === 'protection') {
      prayers.push(player.activePrayer);
    }
    for (const prayer of player.boostPrayers) {
      if (PRAYER_CATEGORIES[prayer] === 'boost') prayers.push(prayer);
    }
    for (const prayer of player.independentPrayers) {
      if (PRAYER_CATEGORIES[prayer] === 'independent') prayers.push(prayer);
    }
    player.prayerState = { ...player.prayerState, activePrayers: prayers };
  }

  private enforceQuickPrayerInvariant(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    if (player.activePrayer === null && player.boostPrayers.length === 0 && player.independentPrayers.length === 0) {
      player.quickPrayersActive = false;
    }
  }

  /**
   * "Activating or deactivating Rapid Heal resets the countdown timer … to 30 seconds or 60
   * seconds, respectively" (https://oldschool.runescape.wiki/w/Rapid_Heal?oldid=14872669). Driven by
   * real on/off transitions only, so a rejected click or a quick-prayer op that keeps it lit does not
   * restart the timer.
   */
  private restartHpRegen(who: PlayerRuntime, tick: number, rapidHealActive: boolean): void {
    const player = this.actorOf(who);
    player.combatTimers = { ...player.combatTimers, hpRegenTick: tick + hpRegenInterval(rapidHealActive) };
  }

  /**
   * An encounter's change to the player's prayer points (a hook's `prayerPointsDelta`, or
   * `ctx.drainPlayerPrayer`), clamped to `0..max` (a drain counts down from points boosted above it).
   * Infinite Prayer ignores a drain but keeps a restore; a drain that empties the points switches the
   * prayers off. `stats.prayer` is mirrored at once, as every other direct change to the points does (a
   * thrall's cost, a weapon's prayer restore), so a hook outside the damage and timer bands that sync the
   * vitals leaves no desync behind.
   */
  private applyPrayerPointsDelta(delta: number, who: PlayerRuntime = this.user): void {
    if (this.mechanicsFor(who).infinitePrayer && delta < 0) return;
    const player = this.actorOf(who);
    const previousPoints = player.prayerState.points;
    player.prayerState = {
      ...player.prayerState,
      points:
        delta < 0
          ? Math.max(0, previousPoints + delta)
          : restorePrayerPoints(previousPoints, player.prayerState.maxPoints, delta),
    };
    if (previousPoints > 0 && player.prayerState.points === 0) this.finalizePrayerDepletion(who, this.worldState.tick);
    player.stats = withStatCurrent(player.stats, 'prayer', player.prayerState.points);
  }

  /**
   * The single shutdown path for "prayer points reached zero".
   *
   * Drain and Redemption both land here so the two cannot drift into different reset shapes.
   */
  private finalizePrayerDepletion(who: PlayerRuntime, tick: number): void {
    const player = this.actorOf(who);
    // Going dark at 0 points is a deactivation like any other. Read before the prayers are cleared:
    // prayer drain has already emptied `prayerState.activePrayers` by the time it calls this.
    if (player.independentPrayers.includes(PrayerType.RapidHeal)) this.restartHpRegen(who, tick, false);
    player.prayerState = {
      ...player.prayerState,
      points: 0,
      drainCounter: 0,
      activePrayers: [],
      prayerActivationTicks: {},
    };
    player.activePrayer = null;
    player.boostPrayers = [];
    player.independentPrayers = [];
    player.quickPrayersActive = false;
    who.protectionPrayerActivatedTick = null;
    this.tickEvents.setTick(tick);
    this.tickEvents.emit({ type: 'prayer_depleted', actorId: player.id });
  }

  /** What a hit just taken sets off. A Phoenix necklace goes before Redemption, which then does nothing (/w/Phoenix_necklace). */
  private reactToHit(tick: number, who: PlayerRuntime): void {
    if (!this.tryPhoenixNecklace(tick, who)) this.tryRedemption(tick, who);
  }

  /** Breaks a worn Phoenix necklace for its heal; false if it holds. Hits on their way still land (maintainer). */
  private tryPhoenixNecklace(tick: number, who: PlayerRuntime): boolean {
    const player = this.actorOf(who);
    const heal = phoenixNecklaceHeal(player);
    if (heal === null) return false;
    who.necklaceHeal = { tick, hpBefore: player.vitals.hp };
    player.vitals.hp = Math.min(player.vitals.maxHp, player.vitals.hp + heal);
    const { amulet: _broken, ...equipment } = player.equipment;
    player.equipment = equipment;
    this.tickEvents.setTick(tick);
    this.syncVitalsToStats(who);
    return true;
  }

  /**
   * Redemption: a hit leaving the player under 10% of max HP heals and burns every prayer point.
   *
   * Callers MUST invoke this after their own death check. Redemption cannot save a lethal hit
   * (OSRS Wiki rev 15148542), so a proc that healed first would make lethal hits survivable — hence
   * the `alive` and `hp > 0` guards rather than a pre-death insertion point.
   *
   * It deliberately does not require the hit to have dealt damage or to have crossed the threshold
   * on this hit: a 0-damage hit while already under 10% procs (same source). Zeroing the prayers
   * here is also what stops a second hitsplat in the same tick from proccing again.
   */
  private tryRedemption(tick: number, who: PlayerRuntime = this.user, hpBeforeStall?: number): void {
    const player = this.actorOf(who);
    if (!player.alive || player.activePrayer !== PrayerType.Redemption || player.prayerState.points <= 0) {
      return;
    }
    const { hp, maxHp } = player.vitals;
    // `hp * 10 < maxHp` is the integer-safe form of "below 10%": at 99 max it procs at 9 and not at
    // 10, matching the wiki's worked example.
    if (hp <= 0 || hp * 10 >= maxHp) return;

    const heal = Math.floor(player.stats.prayer.max * REDEMPTION_HEAL_FRACTION);
    player.vitals.hp = Math.min(maxHp, hp + heal);
    who.redemptionDamageCap = hpBeforeStall;

    this.finalizePrayerDepletion(who, tick);
    // Infinite Prayer keeps the points; the heal and the prayers going dark still apply, which is
    // also what stops it proccing again on the next hit.
    if (this.mechanicsFor(who).infinitePrayer) {
      player.prayerState = { ...player.prayerState, points: player.prayerState.maxPoints };
    }

    this.tickEvents.setTick(tick);
    this.emitPlayerEvent(who, { type: 'player_graphic_applied', spotAnimId: REDEMPTION_SPOTANIM_ID });
    this.syncVitalsToStats(who);
  }

  public getState(): SimulationState {
    const player = this.player();
    if (
      player.vitals.hp !== player.stats.hitpoints.current ||
      player.prayerState.points !== player.stats.prayer.current
    ) {
      log.warn('Simulation', 'Vitals desync detected in getState()', {
        playerHP: player.vitals.hp,
        statsHP: player.stats.hitpoints.current,
        prayerPoints: player.prayerState.points,
        statsPrayer: player.stats.prayer.current,
      });
    }

    const state = toSimulationState(this.worldState, this);
    state.pendingSpecialAttackActive = this.projectSpecialAttackState();
    const partners = this.players.flatMap((who) => (who.partner === null ? [] : [this.partnerState(who, who.partner)]));
    if (partners.length > 0) state.partners = partners;
    return state;
  }

  /**
   * `runMechanics` override the player's mechanics for this run only (see `EncounterPracticeRestart`);
   * the next reset drops them. A bootstrap's mechanics already include whatever its run overrode.
   *
   * The simulated partners stay in the fight unless `runConfig` has a bootstrap, which says who is in its run:
   * training resets to a solo one, and leaving it resets to the player's own. Throws, changing nothing,
   * for a roster it cannot read or hold, or a partner this engine was not built with.
   */
  public reset(
    startPos?: Coordinate,
    runConfig?: EngineRunConfig,
    runMechanics: Readonly<Partial<MechanicsConfig>> = {},
  ): void {
    const bootstrap = resolveRunBootstrap(runConfig ?? null);
    // Its epoch alone means a list has been lost.
    const { partners, partnerVersion } = runConfig?.bootstrap ?? {};
    if (bootstrap === null && (partners !== undefined || partnerVersion !== undefined)) {
      throw new Error("this run config's simulated partners cannot be read");
    }
    const runPartners = bootstrap
      ? partnersOfRun(this.partnerSetups, bootstrap.partners ?? [], bootstrap.mechanicsConfig, this.encounter)
      : this.runPartners;
    const combatSeed = bootstrap?.combatSeed ?? normalizeCombatSeed(undefined);
    if (runConfig?.encounter?.seeds) {
      this.encounter.reset(runConfig.encounter.seeds);
    } else {
      this.encounter.reset();
    }
    this.runPartners = runPartners;
    // The thralls of the run that ends here go with it, and so do events it had not published (a phase
    // preset's, applied between ticks).
    this.thrallSystem.reset();
    this.tickEvents.flush();
    this.runMechanicsOverride = { ...runMechanics };
    if (bootstrap) {
      this.applyRunBootstrap(bootstrap);
    } else {
      this.mergeMechanicsConfig();
      // A fresh run gets a fresh fight. Reusing the previous seed would make every retry of an
      // encounter roll the same damage in the same order.
      this.seedCombatRandom(combatSeed);
    }
    // After the mechanics: the run setup can choose where the run opens.
    const playerStart = startPos ?? bootstrap?.startPosition ?? this.getEncounterDefaultPlayerStart(this.encounter);
    this.runStartPosition = [...playerStart] as Coordinate;
    const currentInventory = this.player().inventory;
    const currentCombatSupplies = cloneCombatSupplies(this.player().combatSupplies);

    this.failedCondition = null;
    this.prepotApplied = false;
    this.pendingNpcDefeats = [];
    // A command queued against the old run must not land in the new one.
    this.pendingEncounterCommands = [];
    if (runConfig) {
      this.completionOwnership = runConfig.completionOwnership;
    }
    this.npcDefinitions = this.loadNpcDefinitions();
    this.encounterRules = this.encounter.getEngineRules?.();
    this.damageHistory = [];
    this.eventLog = [];

    this.combatSystem.reset();
    this.applyEncounterArenaConfig(this.encounter);
    this.openingMechanicsConfig = this.mechanicsConfig;
    this.initializeWorld(playerStart, currentInventory);
    this.player().combatSupplies = currentCombatSupplies;
    this.recalculateEquipmentStats(this.user);
  }

  /**
   * Scans inventory for items with persistent buff effects (stat boosts,
   * saturated heart, divine decay locks, timed effects like stamina) and applies those
   * effects to the player without consuming the items.
   */
  public applyPrepotEffects(): void {
    // Set on invocation, not on effect: what a reconstruction has to reproduce is whether the
    // run start called this at all, and a no-op call still leaves the engine reproducible.
    this.prepotApplied = true;
    if (!this.mechanicsConfig.autoPrepot) return;

    const player = this.player();
    const seen = new Set<number>();

    for (let i = 0; i < player.inventory.length; i++) {
      const item = player.inventory[i];
      if (!item) continue;
      if (seen.has(item.id)) continue;

      const def = ITEM_ACTIONS[item.id];
      if (!def || !isPrepottable(def) || isItemForbidden(def, this.itemUseRules())) continue;

      seen.add(item.id);

      const prepotEffects = getPrepotEffects(def.effects);
      if (prepotEffects.length === 0) continue;

      const state: ItemActionState = {
        playerHP: player.vitals.hp,
        maxHP: player.vitals.maxHp,
        stats: player.stats,
        poisonState: player.poisonState,
        prayerState: player.prayerState,
        runEnergy: player.runEnergy,
        specialAttack: player.specialAttack,
        combatTimers: player.combatTimers,
        cooldownTracks: player.cooldownTracks,
        activeEffects: player.activeEffects,
        currentTick: this.worldState.tick,
      };

      const newState = applyEffects(prepotEffects, state, {
        ringOfEnduranceEquipped: player.equipment.ring === RING_OF_ENDURANCE_ITEM_ID,
      });

      player.vitals.hp = newState.playerHP;
      player.vitals.maxHp = newState.maxHP;
      player.stats = newState.stats;
      player.poisonState = newState.poisonState;
      player.prayerState = newState.prayerState;
      player.runEnergy = newState.runEnergy;
      player.combatTimers = newState.combatTimers;
      player.activeEffects = newState.activeEffects;
    }

    const hasPurgingStaffEquipped = player.equipment.weapon === PURGING_STAFF_ITEM_ID;
    const hasPurgingStaffInInventory = player.inventory.some(
      (slot) => slot !== null && slot.id === PURGING_STAFF_ITEM_ID,
    );
    if (hasPurgingStaffEquipped || hasPurgingStaffInInventory) {
      const modTimers = castMarkOfDarknessTimer(
        player.stats.magic.max,
        true, // Always count as having purging staff for duration calc
        player.combatTimers,
      );
      if (modTimers) {
        player.combatTimers = modTimers;
      }
    }

    this.syncVitalsToStats(this.user);
  }

  public canAdvance(): boolean {
    return this.player().alive && !this._introActive && this.encounter.getOutcome().phase !== 'victory';
  }

  public getEncounterOutcome(): EncounterOutcome {
    return this.encounter.getOutcome();
  }

  /**
   * External pause flag toggled by the tutorial system. Independent of
   * `canAdvance()` (which gates on player alive + intro state) — the wiring
   * layer is responsible for honoring this flag in its tick loop.
   */
  public setTutorialPaused(paused: boolean): void {
    this._tutorialPaused = paused;
  }

  public setCompletionOwnership(ownership: EncounterCompletionOwnership): void {
    this.completionOwnership = ownership;
  }

  public isTutorialPaused(): boolean {
    return this._tutorialPaused;
  }

  public getIntroActive(): boolean {
    return this._introActive;
  }

  public completeIntro(): void {
    if (!this._introActive) return;
    this._introActive = false;
    this.tickEvents.setTick(SIMULATION_START_TICK);
    this.tickEvents.emit({ type: 'intro_completed' });
    this.lastTickEvents = this.tickEvents.flush();
  }

  private acceptsEncounterCommand(command: EncounterCommand): boolean {
    return (
      baseEncounterKind(this.encounter.kind) === baseEncounterKind(command.encounter) &&
      this.encounter.executeCommand !== undefined
    );
  }

  /**
   * Player-facing entry point (debug buttons, tutorials, replay): the command takes effect at the
   * start of the next tick, as a server applies a request on its tick boundary. Running it
   * mid-tick stamped spawns with a tick the presentation was already partway through, so a
   * one-tick spawn clip could start late or not at all, depending on when the click landed.
   * Returns whether this encounter accepts the command; acceptance is decided now, not at the
   * tick, so a caller can report a mismatched command immediately.
   */
  /** The fresh run this encounter offers for a practice command, or null to run it in-fight. */
  public planPracticeRestart(command: EncounterCommand): EncounterPracticeRestart | null {
    if (baseEncounterKind(this.encounter.kind) !== baseEncounterKind(command.encounter)) return null;
    return this.encounter.planPracticeRestart?.(command, this.restartMechanics(), this.restartContext()) ?? null;
  }

  /**
   * Where a plain restart of this run (a fresh run of the player's setup) opens, by the encounter's
   * choice; null for its default start. Pass the answer to `reset` so the run records it.
   */
  public planRestartStart(): Coordinate | null {
    return this.encounter.planRestartStart?.(this.restartMechanics(), this.restartContext()) ?? null;
  }

  /** A restart drops this run's overrides (`reset`), so it is planned against the player's setup. */
  private restartMechanics(): MechanicsConfig {
    return mergeMechanicsConfig(this.getEncounterDefaultMechanicsConfig(), this.playerMechanicsConfig);
  }

  private restartContext(): EncounterRestartContext {
    return { playerPos: [...this.player().position] as Coordinate };
  }

  public queueEncounterCommand(command: EncounterCommand): boolean {
    if (!this.acceptsEncounterCommand(command)) return false;
    this.pendingEncounterCommands.push(command);
    return true;
  }

  /**
   * Runs the command NOW, mid-tick, stamped with the tick that last completed. Scenario setup for
   * tests and drivers that pin a command to an exact tick; live input goes through
   * {@link queueEncounterCommand} so that it and its replay land on the same tick.
   */
  public executeEncounterCommand(command: EncounterCommand): boolean {
    if (!this.acceptsEncounterCommand(command)) return false;
    const gameEvents = this.runEncounterCommand(command);
    if (gameEvents === null) return false;
    for (const gameEvent of gameEvents) this.tickEvents.emit(gameEvent);
    if (gameEvents.length > 0) {
      const flushed = this.tickEvents.flush();
      this.lastTickEvents = [...this.lastTickEvents, ...flushed];
    }
    return true;
  }

  private runPendingEncounterCommands(): void {
    const commands = this.pendingEncounterCommands;
    this.pendingEncounterCommands = [];
    for (const command of commands) {
      for (const gameEvent of this.runEncounterCommand(command) ?? []) this.tickEvents.emit(gameEvent);
    }
  }

  private runEncounterCommand(command: EncounterCommand): readonly EmittableGameEvent[] | null {
    const result = this.encounter.executeCommand?.(
      command,
      {
        playerPos: this.player().position,
        tick: this.worldState.tick,
        world: this.worldState,
        releasePlayerMovementBind: () => this.releaseMovementBinds(),
        resetPlayerHostileTargets: () => this.resetPlayerHostileTargets(),
        dropPartnerInputs: () => this.dropPartnerInputs(),
        // Encounter commands are the practice aids, so everything they spawn is tagged here, once,
        // for every encounter. Mechanic toggles then leave these instances alone.
        spawnNpc: (actor) => {
          actor.spawnOrigin = 'practice';
          this.spawnEncounterNpc(actor);
        },
        despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
      },
      this.mechanicsConfig,
    );
    return result ? (result.gameEvents ?? []) : null;
  }

  /**
   * How many times an encounter command or a practice preset has reset the player's hostile targets
   * ({@link EncounterCommandContext.resetPlayerHostileTargets}). A click aimed at an NPC before the
   * count moved names the replaced fight, whatever now holds that id, so input still in flight
   * outside the engine (the UI's input-lag buffer) compares it before it applies the click.
   */
  public getHostileTargetResets(): number {
    return this.hostileTargetResets;
  }

  /** For a command that replaces the fight: whatever held anyone in the old one is gone. */
  private releaseMovementBinds(): void {
    for (const who of this.players) this.releasePlayerMovementBind(who);
  }

  /** See {@link EncounterCommandContext.dropPartnerInputs}. */
  private dropPartnerInputs(): void {
    for (const who of this.players) {
      const { partner } = who;
      if (!partner?.controller || !this.isActing(who)) continue;
      // Asked all the same: a controller remembers its choices, and a live run may have asked it already
      // ({@link decideAhead}) where a rebuilt one has not.
      if (partner.decided === null) partner.controller.decide();
      partner.decided = [];
    }
  }

  /** See {@link EncounterCommandContext.resetPlayerHostileTargets}. */
  private resetPlayerHostileTargets(): void {
    this.hostileTargetResets += 1;
    for (const who of this.players) {
      const player = this.actorOf(who);
      clearPlayerAttackIntent(player);
      player.lastAttackTarget = undefined;
      player.pendingInputOps = player.pendingInputOps.filter(
        (op) => op.type !== 'attack_target' || op.targetId === null,
      );
    }
    this.thrallSystem.forgetPlayerTargets();
  }

  /** The NPC the practice HP controls act on. */
  private practiceBoss(): NpcActor | undefined {
    const npcs = this.worldState.getNpcs();
    return npcs.find((npc) => npc.role === 'boss') ?? npcs[0];
  }

  /**
   * Practice tool: directly set the current HP of the primary boss NPC.
   * Encounter-agnostic so Practice's boss HP control works for any boss. Returns the
   * HP actually applied.
   */
  public setBossHp(hp: number): number {
    if (this.encounter.acceptsBossHpChange?.() === false) return 0;
    const boss = this.practiceBoss();
    if (!boss) return 0;
    const wasAlive = boss.alive;
    if (!wasAlive && !this.pendingNpcDefeats.some((pending) => pending.actor === boss)) return boss.vitals.hp;
    const clamped = Math.max(0, Math.min(boss.vitals.maxHp, Math.floor(hp)));
    boss.vitals.hp = clamped;
    if (!wasAlive && clamped > 0) {
      // A new life: hits queued against the one just ended do not carry over.
      reviveNpc(boss);
      this.pendingNpcDefeats = this.pendingNpcDefeats.filter((pending) => pending.actor !== boss);
    } else if (wasAlive && clamped === 0) {
      // A scripted kill, processed at once (it also clears burn and poison, so dragging the bar back
      // up cannot resume them). Queue the same defeat a lethal hit would: without it the boss is left
      // dead but undefeated, `onNpcDefeated` never runs, and the encounter never resolves.
      recordNpcLethalTransition(boss, this.worldState.tick, 'scripted');
      this.startNpcDeath(boss);
      this.pendingNpcDefeats.push({ actor: boss, defeat: { npcId: boss.id, tick: this.worldState.tick } });
    }
    this.encounter.syncBossHp?.(clamped, { world: this.worldState });
    return clamped;
  }

  /**
   * Practice tool: apply one of the encounter's named HP presets. Unlike the raw
   * health slider this is a PHASE jump — an encounter whose phases own actors (Zuk's
   * Jad and Jal-MejJak) rebuilds that phase, so the same chip always lands on the same
   * fight state. Encounters without `enterBossHpPhase` just get the HP set. `phase` names the
   * phase when the HP cannot (`BossHpPreset.phase`). False where it did nothing: no living boss, or
   * one that takes no change now (`Encounter.acceptsBossHpChange`).
   */
  public applyBossHpPreset(hp: number, phase?: string): boolean {
    const applied = this.setBossHp(hp);
    if (applied <= 0) return false;
    this.encounter.enterBossHpPhase?.(
      applied,
      {
        tick: this.worldState.tick,
        world: this.worldState,
        spawnNpc: (actor) => this.spawnEncounterNpc(actor),
        despawnNpc: (npcId) => this.despawnEncounterNpc(npcId),
        releasePlayerMovementBind: () => this.releaseMovementBinds(),
        replacePlayerInventoryItem: (slotIndex, withId) =>
          this.replacePlayerInventoryItem(this.user, slotIndex, withId),
        resetPlayerHostileTargets: () => this.resetPlayerHostileTargets(),
        dropPartnerInputs: () => this.dropPartnerInputs(),
      },
      phase,
    );
    return true;
  }

  public getEncounterKind(): string {
    return this.encounter.kind;
  }

  /**
   * The run's modifier selection as it stands (`Encounter.getConfiguredModifiers`); undefined for an
   * encounter whose selection is only the one it was built with, in `getRunConfig()`.
   */
  public getConfiguredModifiers(): EncounterModifierSelection | undefined {
    return this.encounter.getConfiguredModifiers?.();
  }

  /** Who a hazard's damage is for. With partners in the fight an encounter must say, or the user would take theirs. */
  private environmentalTarget({ targetId, source }: EnvironmentalDamage): PlayerRuntime {
    if (targetId === undefined && this.players.length === 1) return this.user;
    const target = targetId === undefined ? undefined : this.runtimeOf(targetId);
    if (target === undefined) throw new Error(`'${source}' damage names no player character: ${targetId ?? 'none'}`);
    return target;
  }

  private applyEnvironmentalDamage(damage: EnvironmentalDamage): void {
    // A batch can hold several hazards for one tick; once one kills, the rest must not roll, record
    // a hit, or log a second death.
    const who = this.environmentalTarget(damage);
    const player = this.actorOf(who);
    if (!player.alive) return;
    // Held whole, with the overhead it came due under: what it does beside its damage comes with it.
    const { checkedPrayer = player.activePrayer } = damage;
    if (this.holdHit(who, () => this.landEnvironmentalDamage(who, { ...damage, checkedPrayer }))) return;
    this.landEnvironmentalDamage(who, damage);
  }

  private landEnvironmentalDamage(who: PlayerRuntime, damage: EnvironmentalDamage): void {
    const { tick } = this.worldState;
    const player = this.actorOf(who);
    const hit = damage.accuracy === undefined || who.random() < damage.accuracy;
    const effectiveDamage = this.applyDamage(
      hit ? damage.baseDamage : 0,
      damage.attackType,
      damage.source,
      tick,
      damage.prayerReduction,
      damage.playerPosition,
      {
        hitsplatType: damage.hitsplatType,
        checkedPrayer: damage.checkedPrayer,
        hpAtCalculation: damage.hpAtCalculation,
        defenceKind: damage.defenceKind,
      },
      who,
    );
    if (!hit) return;
    const dealer = damage.dealtById === undefined ? null : this.worldState.getNpc(damage.dealtById);
    if (dealer) this.combatSystem.queueRecoil(this.worldState, this.tickEvents, dealer, player, effectiveDamage);
    const lockoutTicks = damage.disablesProtectionPrayersForTicks;
    if (damage.applyPoison !== undefined && player.alive) this.applyPoisonToPlayer(who, damage.applyPoison);
    if (lockoutTicks === undefined || !player.alive) return;
    this.disableProtectionPrayersUntil(who, tick + lockoutTicks);
    this.removeProtectionPrayer(who, tick);
  }

  private applyDamage(
    rawBaseDamage: DamageValue,
    attackType: DamageType,
    source: FailCondition,
    tick: TickNumber,
    prayerReduction?: PrayerReduction,
    playerPosition?: Coordinate,
    {
      damageOverTime,
      hitsplatType,
      checkedPrayer,
      hpAtCalculation,
      defenceKind,
    }: {
      /** A poison or venom pulse: shows its own splat and is held out of Redemption. */
      damageOverTime?: 'poison' | 'venom';
      /** See {@link EnvironmentalDamage.hitsplatType}. */
      hitsplatType?: EnvironmentalDamage['hitsplatType'];
      /** See {@link EnvironmentalDamage.checkedPrayer}. */
      checkedPrayer?: PrayerType | null;
      /** See {@link EnvironmentalDamage.hpAtCalculation}. */
      hpAtCalculation?: number;
      /** See {@link EnvironmentalDamage.defenceKind}. */
      defenceKind?: AttackKind;
    } = {},
    who: PlayerRuntime = this.user,
  ): number {
    const player = this.actorOf(who);
    const overhead = checkedPrayer === undefined ? player.activePrayer : checkedPrayer;
    let baseDamage = Math.max(0, Math.floor(resolveDamage(rawBaseDamage, who.random)));
    const rules = this.getEncounterRules();
    const incomingDamageMultiplier = resolveDynamic(rules?.incomingDamageMultiplier, this.buildEngineContext(who));
    if (incomingDamageMultiplier !== undefined) {
      baseDamage = Math.max(0, Math.floor(baseDamage * incomingDamageMultiplier));
    }
    const hpBefore = player.vitals.hp;
    if (attackType === 'melee') baseDamage = Math.floor(baseDamage * powerOfDeathMeleeMultiplier(player, tick));
    if (damageOverTime === undefined) baseDamage = applyBulwarkBlock(baseDamage, player, tick);
    const cappedDamage = capToCalculationHp(
      calculatePrayerDamage(baseDamage, attackType, overhead, prayerReduction),
      hpAtCalculation,
    );
    const effectiveDamage =
      defenceKind === undefined ? cappedDamage : reduceDamageByWornGear(cappedDamage, player, defenceKind, who.random);

    if (!this.mechanicsFor(who).infiniteHealth) {
      endPowerOfDeathOnDamage(player, effectiveDamage);
      player.vitals.hp -= effectiveDamage;
      if (player.vitals.hp < 0) {
        player.vitals.hp = 0;
      }
    }

    // Captured once, because Redemption can raise `player.vitals.hp` further down. History, the
    // event log, and the encounter hook all describe the HIT, not the healed state that follows it.
    const hpAfter = player.vitals.hp;

    const prayedCorrectly = attackType === 'typeless' ? null : didPrayCorrectlyShared(attackType, overhead);

    this.damageHistory.push({
      tick,
      source,
      targetId: who.id,
      baseDamage,
      attackType,
      activePrayer: overhead,
      prayedCorrectly,
      effectiveDamage,
      hpBefore,
      hpAfter,
      playerPosition,
    });

    this.logPlayerEvent(who, {
      tick,
      type: EventType.DAMAGE_TAKEN,
      source,
      attackType,
      baseDamage,
      effectiveDamage,
      prayedCorrectly,
      hpAfter,
    });

    this.tickEvents.emit({
      type: 'hit_applied',
      targetId: who.id,
      // `playerPosition` is the caller's snapshot of where the hit was aimed; hazards that do not
      // pass one land on the player wherever they now are.
      targetPosition: [...(playerPosition ?? player.position)] as Coordinate,
      damage: effectiveDamage,
      blocked: effectiveDamage === 0,
      prayedCorrectly,
      attackKind:
        attackType === 'typeless'
          ? 'typeless'
          : attackType === 'magic'
            ? 'magic_shadow'
            : attackType === 'range'
              ? 'range_shadow'
              : 'melee_crush',
    });
    this.emitPlayerHitsplat(who, {
      amount: effectiveDamage,
      hitsplatType: damageOverTime ?? (effectiveDamage > 0 ? (hitsplatType ?? 'damage') : 'block'),
    });

    this.killPlayerIfDepleted(who, tick, source);

    // Poison and venom pulses are held OUT of Redemption. The permitted sources establish "any hit,
    // including a 0-damage one" but never classify damage-over-time pulses, and those pulses only
    // reach this generic path incidentally. Excluding them keeps an unsettled rule from being
    // decided by routing; the attack that applied the poison still procs normally.
    if (damageOverTime === undefined) this.reactToHit(tick, who);
    else this.tryPhoenixNecklace(tick, who);

    this.notifyEncounterPlayerDamageTaken(who, {
      sourceKind: 'environment',
      source,
      tick,
      attackType,
      baseDamage,
      effectiveDamage,
      prayedCorrectly,
      hpBefore,
      hpAfter,
      ...(damageOverTime === undefined ? {} : { damageOverTime }),
    });

    this.syncVitalsToStats(who);
    return effectiveDamage;
  }

  private notifyEncounterPlayerDamageTaken(who: PlayerRuntime, info: EncounterPlayerDamageInfo): void {
    const rules = this.getEncounterRules();
    if (rules?.onPlayerDamageTaken) {
      const result = rules.onPlayerDamageTaken(info, this.buildPlayerLockContext(who));
      const fail = this.processHookResult(result, who);
      if (fail) {
        this.applyFailCondition(fail, info.tick, who);
      }
    }
  }

  private applyFailCondition(condition: FailCondition, tick: number, who: PlayerRuntime = this.user): void {
    const { partner } = who;
    if (partner !== null) {
      if (partner.diedTick !== null) return;
      this.endPartner(who, partner, tick);
    } else {
      this.player().alive = false;
      this.failedCondition = condition;
      this.logEvent({ tick, type: EventType.DEATH, cause: condition });
    }
    this.tickEvents.emit({ type: 'actor_died', actorId: who.id });
  }

  private killPlayerIfDepleted(who: PlayerRuntime, tick: TickNumber, cause: FailCondition): void {
    const player = this.actorOf(who);
    if (!player.alive || this.mechanicsFor(who).infiniteHealth || player.vitals.hp > 0) return;
    if (who.partner !== null) {
      this.endPartner(who, who.partner, tick);
    } else {
      player.alive = false;
      this.failedCondition = 'Death';
      this.logEvent({ tick, type: EventType.DEATH, cause });
    }
    this.tickEvents.emit({ type: 'actor_died', actorId: who.id });
  }

  private syncVitalsToStats(who: PlayerRuntime): void {
    const player = this.actorOf(who);
    player.stats = {
      ...player.stats,
      hitpoints: {
        current: player.vitals.hp,
        max: player.vitals.maxHp,
      },
      prayer: {
        current: player.prayerState.points,
        max: player.prayerState.maxPoints,
      },
    };
  }

  private applyPoisonToPlayer(who: PlayerRuntime, severity: number): void {
    const player = this.actorOf(who);
    const before = player.poisonState;
    player.poisonState = applyPlayerPoison(before, severity, player.equipment.head, this.worldState.tick);
    const message = newlyPoisonedMessage(before, player.poisonState);
    if (message !== undefined) {
      this.sendGameMessage(who, [{ text: message }]);
    }
  }

  public getFailedCondition(): FailCondition | null {
    return this.failedCondition;
  }

  public getDamageHistory(): DamageHistoryEntry[] {
    return this.damageHistory;
  }

  public getEventLog(): SimulationEvent[] {
    return this.eventLog;
  }

  public getMechanicsConfig(): MechanicsConfig {
    return { ...this.mechanicsConfig };
  }

  /** The mechanics the run opened with, which settings changed since its first tick leave alone. */
  public getOpeningMechanicsConfig(): Readonly<MechanicsConfig> {
    return this.openingMechanicsConfig;
  }

  public getNpcHistory(npcId: string): Map<TickNumber, Coordinate> {
    const npc = this.worldState.getNpc(npcId);
    return npc?.history ?? new Map<TickNumber, Coordinate>();
  }

  public getPlayerAttackCooldown(playerId: string, currentTick: number): number {
    const nextTick = this.combatSystem.getNextAttackTick(playerId);
    if (nextTick === undefined) return 0;
    return Math.max(0, nextTick - currentTick);
  }

  public getPlayerNextAttackTick(playerId: string): number {
    return this.combatSystem.getNextAttackTick(playerId) ?? -1;
  }

  public getNpcAttackTimer(npcId: string): NpcAttackTimer | null {
    const npc = this.worldState.getNpc(npcId);
    if (!npc?.alive) return null;
    return this.npcDefinitions.attackTimer(npc, this.buildNpcDefinitionContext());
  }

  /**
   * What a character can do on the next tick, as far as this one settles it: an action lock leaves
   * nothing, a stun its food, gear and prayers, a bind everything but steps. What the next tick itself
   * starts is not foreseen.
   */
  private nextTickOf(who: PlayerRuntime): NextTick {
    const tick = this.worldState.tick + 1;
    if (tick < who.actionsUnlockTick || this.dropsClicks(who, tick))
      return { move: false, attack: false, inputs: false };
    const stunned = resolveDynamic(this.getEncounterRules()?.playerStunned, { ...this.buildEngineContext(who), tick });
    return { move: stunned !== true && tick >= who.movementUnbindTick, attack: stunned !== true, inputs: true };
  }

  public getPlayerAttackSpeed(playerId: string): number {
    // Prefer the cycle length used to schedule the CURRENT cooldown so the
    // metronome UI stays stable across weapon/style swaps mid-cooldown. Fall
    // back to the current effective speed before the first attack.
    const scheduled = this.combatSystem.getScheduledAttackCycle(playerId);
    if (scheduled !== undefined) return scheduled;
    return getPlayerEffectiveCombatParams(this.worldState.getPlayerById(playerId) ?? this.player()).attackSpeed;
  }

  public get isAlive(): boolean {
    return this.player().alive;
  }

  public get prayerState(): PrayerState {
    return this.player().prayerState;
  }

  public get stats(): PlayerStats {
    return this.player().stats;
  }

  public get specialAttack(): SpecialAttackState {
    return this.player().specialAttack;
  }

  public get combatTimers(): CombatTimers {
    return this.player().combatTimers;
  }

  public get inventory(): Inventory {
    return this.player().inventory;
  }

  public get runEnergy(): RunEnergyState {
    return this.player().runEnergy;
  }

  public get activePrayer(): PrayerType | null {
    return this.player().activePrayer;
  }

  public get boostPrayers(): readonly PrayerType[] {
    return this.player().boostPrayers;
  }

  public get independentPrayers(): readonly PrayerType[] {
    return this.player().independentPrayers;
  }

  public get markOfDarknessActive(): boolean {
    return this.player().combatTimers.markOfDarknessActiveTicks > 0;
  }

  /** The live position, as `getState().playerPosition` holds it. */
  public get playerPosition(): Coordinate {
    return this.player().position;
  }

  public get playerEquipment(): PlayerEquipment {
    return this.player().equipment;
  }

  public get equipmentStats(): EquipmentStats {
    return this.player().equipmentStats;
  }

  public get cooldownTracks(): CooldownTrackState {
    return this.player().cooldownTracks;
  }

  public get pendingProtectionPrayer(): [boolean, PrayerType | null] {
    const pending = this.resolvePendingPrayerInput();
    return [pending.protectionTouched, pending.protection];
  }

  public get pendingBoostPrayers(): [boolean, readonly PrayerType[]] {
    const pending = this.resolvePendingPrayerInput();
    return [pending.boostTouched, pending.boost];
  }

  public get pendingIndependentPrayers(): [boolean, readonly PrayerType[]] {
    const pending = this.resolvePendingPrayerInput();
    return [pending.independentTouched, pending.independent];
  }

  public get pendingSpecialAttackToggles(): number {
    return this.getPendingSpecialAttackToggles();
  }

  public get playerHistory(): Map<TickNumber, Coordinate> {
    return this.player().history;
  }

  public get currentTick(): TickNumber {
    return this.worldState.tick;
  }

  public getLastTickEvents(): GameEvent[] {
    return this.lastTickEvents;
  }

  /**
   * Drops the last tick's events from what the renderer and audio read, for a run reached by a quiet
   * seek that must never be shown or heard. Presentation only: the simulation never reads them, and
   * the event-id sequence goes on, so the next tick's events are still newer than any shown before.
   */
  public discardLastTickEvents(): void {
    this.lastTickEvents = [];
  }
}
