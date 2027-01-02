import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import type { DamageType } from '../../core/actors/types';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { type AttackPlan, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { damageableHitpoints, isHealthHeld } from '../../core/combat/npcHealthHold';
import { isDemonbaneWeapon } from '../../core/combat/player/ordinaryAttackModifiers';
import { getArenaAllowUnboundedFallback, setArenaConfig } from '../../core/constants';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot, EncounterSnapshotContext } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackResolvedContext,
  EncounterPlayerAttackStartedContext,
  EncounterPlayerAttackStartedInfo,
  EncounterPlayerDamageInfo,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcAttackRequest,
  NpcMovementRequest,
} from '../../core/encounters/types';
import {
  type EncounterGraphicCue,
  emitEncounterVisual,
  type NpcProjectileCue,
} from '../../core/events/encounterVisual';
import { findNpcExactTileRoute } from '../../core/npcRouteFinding';
import type { NpcDefinitionCollection } from '../../core/npcs';
import { VENOM_THRESHOLD } from '../../core/poison';
import { mulberry32 } from '../../core/rng';
import {
  createDoom,
  createDoomEarthenShield,
  createDoomLarva,
  createDoomNpcDefinitions,
  createDoomVolatileEarth,
  DOOM_BURROWED_NPC_ID,
  DOOM_NPC_ID,
  DOOM_SHIELDED_NPC_ID,
  type DoomLarvaState,
  type DoomLarvaStyle,
  doomLarvaState,
  isDoomEarthenShield,
  isDoomLarva,
  isDoomVolatileEarth,
  setDoomForm,
} from '../../npcs/doom/actors';
import { actorVisualTarget } from '../../npcs/projectileCue';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import {
  composeDoomArena,
  DOOM_FLOOR_TILES,
  doomArrivalTile,
  doomPlaceholderArena,
  doomSpawnTile,
  doomSprayTiles,
  isCoveredByRock,
  isDoomFloor,
  tileKey,
} from './arena';
import {
  DOOM_ACID_LAND_TICKS,
  DOOM_ACID_MAX_HIT,
  DOOM_ACID_MIN_HIT,
  DOOM_ACID_PROJECTILE,
  DOOM_AFTER_BEAM_ATTACK_TICKS,
  DOOM_APPEAR_DELAY_TICKS,
  DOOM_ATTACK_AFTER_SURFACING_TICKS,
  DOOM_BEAM_IMPACT_TICKS,
  DOOM_BEAM_SEGMENTS,
  DOOM_BLOOD_SPLAT_SPOTANIMS,
  DOOM_BOSS_ID,
  DOOM_BURROW_AFTER_SHIELD_BEAM_TICKS,
  DOOM_BURROW_CHARGE_TICKS,
  DOOM_BURROW_ROCKS,
  DOOM_BURROW_ROCKS_STAND_TICKS,
  DOOM_BURROW_TO_DASH_TICKS,
  DOOM_BURROWED_FORM_TICKS,
  DOOM_CAR_PROJECTILE_FLIGHT_TICKS,
  DOOM_CAR_SLAM_MAX_HIT,
  DOOM_CAR_SLAM_MIN_HIT,
  DOOM_CHARGE_AFTER_THROW_TICKS,
  DOOM_DASH_OVERSHOOT_TILES,
  DOOM_DASH_TO_SLAM_TICKS,
  DOOM_DEBRIS_PICKS,
  DOOM_DEBRIS_PROJECTILE,
  DOOM_DEBRIS_RADIUS,
  DOOM_DEBRIS_SPOTANIMS,
  DOOM_DELVE,
  DOOM_DELVE_8,
  DOOM_EARTH_CLIP_TO_GONE_TICKS,
  DOOM_EARTHEN_SHIELD_COVER_LASTS_TICKS,
  DOOM_EARTHEN_SHIELD_LINGER_TICKS,
  DOOM_EXPLOSION_CLIP_DELAY_CYCLES,
  DOOM_EYE_TELEGRAPH_DELAY_CYCLES,
  DOOM_FALLING_ROCK_DELAY_CYCLES,
  DOOM_FIRST_ATTACK_DELAY_TICKS,
  DOOM_FLAT_PROJECTILE,
  DOOM_FLOOR,
  DOOM_GIANT_LARVA_HP,
  DOOM_HOLE_AFTER_KILL_TICKS,
  DOOM_HOLY_WATER,
  DOOM_KIND,
  DOOM_LARVA_DOOM_DAMAGE,
  DOOM_LARVA_EXPLOSION_MAX_HIT,
  DOOM_LARVA_HEAL,
  DOOM_LARVA_HP,
  DOOM_LARVA_LEAK_DAMAGE,
  DOOM_LARVA_LIFETIME_TICKS,
  DOOM_LARVA_SHIELD_DAMAGE,
  DOOM_LARVA_SPAWN_TURNS,
  DOOM_LARVA_TICKS_PER_TILE,
  DOOM_MELEE_CHARGE_TICKS,
  DOOM_MESSAGES,
  DOOM_ORB_EVENT,
  DOOM_ORB_IMPACT_EVENT,
  DOOM_PURPLE,
  DOOM_QUIET_BEFORE_WAVES_TICKS,
  DOOM_RED,
  DOOM_REMOVE_AFTER_KILL_TICKS,
  DOOM_RIPPLE_REACH_SQUARED,
  DOOM_RIPPLE_SPOTANIMS,
  DOOM_ROCK_AFTER_ROCK_CHANCE,
  DOOM_ROCK_CHANCE,
  DOOM_ROCK_LAUNCH_PROJECTILE,
  DOOM_ROCK_MAX_HIT,
  DOOM_ROCK_SPLIT_HEIGHT,
  DOOM_SECOND_ROCK_DELAY_TICKS,
  DOOM_SHAKE,
  DOOM_SHIELD_BREAK_HIT,
  DOOM_SHIELD_CHARGE_TICKS,
  DOOM_SHIELD_FIRST_LARVA_TICKS,
  DOOM_SHIELD_HP,
  DOOM_SHIELD_HP_FRACTION,
  DOOM_SHIELD_LARVA_MIN_DISTANCE,
  DOOM_SHIELD_LARVA_SPACING,
  DOOM_SHIELD_MIN_ATTACKS,
  DOOM_SHIELD_TRANSITION_TICKS,
  DOOM_SHOCKWAVE_AFTER_EARTH_TICKS,
  DOOM_SHOCKWAVE_CLIP_LEAD_TICKS,
  DOOM_SHOCKWAVE_MAX_HIT,
  DOOM_SHOCKWAVE_MIN_HIT,
  DOOM_SHOCKWAVE_SPACING_TICKS,
  DOOM_SIZE,
  DOOM_SLAM_RADIUS,
  DOOM_SLAM_TO_DASH_TICKS,
  DOOM_SPOTANIMS,
  DOOM_STANDARD_PROJECTILE,
  DOOM_STRUCK_EVENT,
  DOOM_TONGUE_MAX_HIT,
  DOOM_VICTORY_DELAY_TICKS,
  DOOM_VOLATILE_EARTH_AFTER_BURROW_TICKS,
  DOOM_VOLATILE_EARTH_COUNT,
  type DoomDelveConfig,
} from './constants';
import {
  buildDoomControls,
  DOOM_ATTACKS_KEY,
  DOOM_LARVAE_KEY,
  DOOM_PHASE_JUMPS,
  DOOM_START_PHASE_KEY,
  DOOM_STARTING_ACID_DEFAULT,
  DOOM_STARTING_ACID_KEY,
  type DoomJumpPhase,
  type DoomPhaseJump,
  type DoomStartingAcid,
  doomStartingAcidOf,
  doomStartPhaseOf,
} from './controls';
import type {
  DoomAttackName,
  DoomAttackStyle,
  DoomChargeKind,
  DoomPhase,
  DoomPublicState,
  DoomStage,
  DoomVisuals,
} from './snapshot';
import { doomStartingPools } from './startingAcid';

/** Clip keys the render config maps to the Doom's sequences. */
export const DOOM_CLIPS = {
  standard: 'standard',
  rock: 'rock',
  melee: 'melee',
  charge: 'charge',
  chargeLoop: 'chargeLoop',
  chargeCancel: 'chargeCancel',
  beam: 'beam',
  earth: 'earth',
  earthLoop: 'earthLoop',
  slam: 'slam',
  slamReturn: 'slamReturn',
  burrow: 'burrow',
  dash: 'dash',
  emerge: 'emerge',
  explode: 'explode',
  earthDeath: 'earthDeath',
  earthDespawn: 'earthDespawn',
  shieldDeath: 'shieldDeath',
} as const;

type AcidDirection = NonNullable<DoomPublicState['acidDirection']>;
const DIRECTIONS: readonly AcidDirection[] = ['north', 'east', 'south', 'west'];
const DIRECTION_VECTOR: Readonly<Record<AcidDirection, Coordinate>> = {
  north: [0, 1],
  east: [1, 0],
  south: [0, -1],
  west: [-1, 0],
};

/** The eight compass steps, by octant counter-clockwise from east. */
const COMPASS_STEPS: readonly Coordinate[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/**
 * The eye is placed, and drawn, three ticks before the run, from where the player stood as that tick began
 * (RSP: the eye's graphics three ticks before his first burrowed step, 60 of 60; BL: every run
 * goes the way the player stood at the end of the tick four before it, 66 of 66).
 */
const DOOM_EYE_BEFORE_DASH_TICKS = 3;
/** The damage source of a larva reaching him. */
const DOOM_LEAK_SOURCE = 'DoomLarvaLeak';

/**
 * Where shield-phase larvae come from, as unit steps from his centre: "usually from the south-west,
 * west, north-west or north" (W-S). South is the side the player lands on.
 */
const SHIELD_LARVA_SIDES: readonly Coordinate[] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];
/** They drop 8 to 10 tiles out along their side (`shieldTurn`); this is the middle of that, the side's own spot. */
const SHIELD_LARVA_SIDE_REACH = 9;
/** What his orbs and the shield phase's larvae are drawn from, evenly (`drawStyle`). */
const STYLES: readonly DoomAttackStyle[] = ['range', 'magic', 'melee'];

/** The charged Eye of Ayak (BL-B: weapon 31113 on every larva attack of that run). */
const EYE_OF_AYAK_ID = 31113;
/** Holy water (item 732): one-shots ranged larvae and cannot harm the shield (J-2025-08-06, W-S). */
const HOLY_WATER_ID = 732;

interface LaunchInfo {
  readonly style: DamageType;
  readonly demonbane: boolean;
  readonly eye: boolean;
  readonly holyWater: boolean;
  /** What each melee hitsplat deals more as a punish: a fifth of the Strength bonus worn at launch (policy 34). */
  readonly punishBonus: number;
  /** A melee attack launched during his melee charge, or one that landed in it: a punish, though he fire first. */
  punishes: boolean;
}

/** A hazard that resolves against the player's tile at the start of `tick`. */
type Hazard =
  | {
      readonly kind: 'debris';
      readonly tick: number;
      readonly tiles: readonly Coordinate[];
      readonly solid: Coordinate | null;
    }
  /** The rocks a Car Slam broke, gone the tick after it. */
  | { readonly kind: 'crumble'; readonly tick: number; readonly doomed: readonly Coordinate[] }
  | { readonly kind: 'beam'; readonly tick: number; readonly damage: number }
  /** A killed larva's blast, the tick after the kill: its graphics, and the player in it unless it reaches him. */
  | { readonly kind: 'blast'; readonly tick: number; readonly min: Coordinate; readonly max: Coordinate }
  /** What a blast that reached him does to the Doom, a tick after the blast. */
  | { readonly kind: 'blastDoom'; readonly tick: number }
  /** What a broken shield costs him (`DOOM_SHIELD_BREAK_HIT`). */
  | { readonly kind: 'shieldBreak'; readonly tick: number; readonly damage: number };

/** One attack the Doom started. `rock-projectile` is a projectile leaving a landed rock. */
export interface DoomAttackRecord {
  readonly name: DoomAttackName | 'rock-projectile';
  readonly style: DoomAttackStyle | null;
  readonly launchTick: number;
  readonly impactTick: number;
}
const ATTACK_LOG_LIMIT = 64;

interface RockThrow {
  readonly style: Exclude<DoomAttackStyle, 'melee'>;
  /** The tick it shatters: prayers off, and the tiles under the player are marked. */
  readonly shatterTick: number;
  readonly landTick: number;
  readonly impactTicks: readonly number[];
  /** Where it splits in the air: the launch's target. */
  readonly splitTile: Coordinate;
  marked: Coordinate[] | null;
}

interface Charge {
  readonly kind: DoomChargeKind;
  startTick: number;
  fireTick: number;
  /** Melee charge only: a melee attack has launched at him during it, so no other goes through the attack delay. */
  punishLaunched?: true;
}

interface Burrow {
  /** The tick he starts to burrow (the burrow clip, the rocks' fall, the grace period), or null once he has. */
  startTick: number | null;
  /** The tick his burrowed form appears and its charge starts, or null once it has. */
  formTick: number | null;
  /** The tick the fallen rocks stand, or null once they do. */
  rocksTick: number | null;
  /** Where the rocks fall: chosen as they start to fall, standing from `rocksTick`. */
  fallingRocks: Coordinate[];
  dashesDone: number;
  /** The tick the next dash starts, or null while a dash or its slam is pending. */
  nextDashTick: number | null;
  /** The tiles the Doom's south-west corner still has to cross in the dash planned or under way. */
  path: Coordinate[];
  /** Where that dash ends: his south-west tile. */
  destination: Coordinate | null;
  dashStartTick: number | null;
  slamTick: number | null;
  eye: Coordinate | null;
  trampled: boolean;
  /**
   * His dash shots keep a 2-tick clock across the whole burrow: he fires on the ticks whose parity this is
   * (simulator policy 22 picks it as the burrow starts).
   */
  shotParity: 0 | 1;
  /** The tick after a dash's last step, when a shot on the clock still goes out (RSP), or null. */
  shotAfterDashTick: number | null;
}

const seedsSchema = z.object({ runSeed: z.number().int().min(0).max(0xffffffff) }).strict();
const newSeed = (): number => Math.floor(Math.random() * 0x100000000);
/** The seed of the looks-only stream, derived from the run's. */
const visualSeed = (runSeed: number): number => (runSeed ^ 0x5bd1e995) >>> 0;
const sign = (value: number): number => (value > 0 ? 1 : value < 0 ? -1 : 0);
const chebyshev = (a: Readonly<Coordinate>, b: Readonly<Coordinate>): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
/** Whether a tile is under his footprint with his south-west tile on `corner`. */
const isUnder = (corner: Readonly<Coordinate>, x: number, y: number): boolean =>
  x >= corner[0] && x < corner[0] + DOOM_SIZE && y >= corner[1] && y < corner[1] + DOOM_SIZE;

function message(ctx: Pick<EncounterContext, 'tickEvents'>, text: string, color?: string): void {
  ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [color ? { text, color } : { text }] });
}

/**
 * The style of a rock's projectile, by its place among the rock's: they alternate, starting with the style the
 * launch showed (W-S; BL-A, BL-B; RSP: 55 of 55 by landing order).
 */
function rockProjectileStyle(rock: RockThrow, index: number): RockThrow['style'] {
  if (index % 2 === 0) return rock.style;
  return rock.style === 'range' ? 'magic' : 'range';
}

/** Whether a tile is under the earthen shield's 3 by 3, from its south-west tile. */
const underEarthenShield = (corner: Readonly<Coordinate>, [x, y]: Coordinate): boolean =>
  x >= corner[0] && x <= corner[0] + 2 && y >= corner[1] && y <= corner[1] + 2;

/** A tick count as the game prints a delve time: minutes, seconds and hundredths (0.6 s a tick). */
function formatDuration(ticks: number): string {
  const hundredths = Math.round(ticks * 60);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = Math.floor((hundredths % 6000) / 100);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
}

/** OSRS facing angle (0 south, 512 west, 1024 north, 1536 east) from one tile centre to another. */
function facingAngle(from: readonly [number, number], to: readonly [number, number]): number | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (dx === 0 && dy === 0) return null;
  return (Math.round(Math.atan2(-dx, -dy) * (2048 / (2 * Math.PI))) + 2048) % 2048;
}

/**
 * The Doom of Mokhaiotl's delve 8, from its first tick: a practice start with the chosen loadout, no
 * Demonic Charge and the acid the Starting acid setup lays, delve 8's by default
 * (docs/encounters/doom-policy.md, policies 1 and 23). A real run reaches delve 8 with what delves 1 to 7
 * left.
 *
 * The encounter owns the sequencing (attack turns, the shield, burrow and shockwave phases, larva
 * and hazard schedules, and the outcome). The actors only carry identity
 * (`src/npcs/doom/actors.ts`). The player's side is the shared engine's: movement, targeting,
 * prayers, gear, attacks, specials and supplies. A new attempt is the app's ordinary Restart fight.
 */
export class DoomEncounter implements Encounter {
  public readonly kind = DOOM_KIND;

  private runSeed: number;
  private random: () => number;
  /**
   * Rolls for looks alone (which of a graphic's variants, a pool's rotation), apart from the fight's stream so
   * that drawing them never changes what happens.
   */
  private visualRandom: () => number;
  private npcDefinitions: NpcDefinitionCollection;
  private arenaBase: ArenaConfig | null = null;

  private readonly config: DoomDelveConfig = DOOM_DELVE_8;
  private readonly bossId = DOOM_BOSS_ID;
  private stage: DoomStage = 'arrival';
  private phase: DoomPhase = 'normal';
  private bossSpawnTick: number | null = null;
  private killTick: number | null = null;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;

  private attacksEnabled = true;
  private larvaeEnabled = true;
  /** The phase chip picked since the last tick, and the health to start it on (`enterBossHpPhase`). */
  private pendingJump: { readonly phase: DoomJumpPhase; hp: number } | null = null;
  /** The phase he appears in: the run's setup, read at its start alone, and apart from any chip (`pendingJump`). */
  private startAt: DoomPhaseJump = doomStartPhaseOf(undefined);
  /** The acid the run opens with: the run's setup, read at its start alone (`configureRunStart`). */
  private startingAcid: DoomStartingAcid = DOOM_STARTING_ACID_DEFAULT;
  /** A reconstructed run keeps its recorded start, whatever the viewer's own setup says. */
  readonly runStartMechanicsKeys = [DOOM_START_PHASE_KEY, DOOM_STARTING_ACID_KEY];
  private nextAttackTick = 0;
  private attacksMade = 0;
  private turnsSinceLarva = 0;
  private lastAttack: DoomPublicState['lastAttack'] = null;
  /**
   * Whether his last attack turn was a Rock Throw. A charge's beam or punish in between does not change it:
   * in the delve 8 recordings a Rock Throw followed 3 of 21 charged throws and 1 of 18 others.
   */
  private lastTurnWasRock = false;
  private prayersDisabledTick: number | null = null;
  private rockThrows: RockThrow[] = [];
  private pendingRockAttacks: {
    readonly tick: number;
    readonly style: Exclude<DoomAttackStyle, 'melee'>;
    readonly impactDelay: number;
    /** The debris tile it flies from. */
    readonly source: Coordinate;
  }[] = [];
  private charge: Charge | null = null;
  /** The tick the last melee punish to land was swung on, for the holy water kill. */
  private punishTick: number | null = null;
  /** His next standard attack is the one after a punish (J-2025-08-20: it matches a rock projectile landing with it). */
  private afterPunish = false;
  /** The delve's opening message has been sent. */
  private delveAnnounced = false;
  /** The tick his shielded form appeared: hits launched before it harm the shield (J-2025-08-20). */
  private shieldStartTick: number | null = null;
  /**
   * A Rock Throw is owed before the shockwave volley: forced on his last attack turn before the waves unless
   * one comes first (W-S; BL: in each of the 16 delve 8 windows).
   */
  private rockOwed = false;

  private demonicCharge = 0;
  private acid = new Set<string>();
  /** Acid a rock landed on: hidden while the rock stands, back when it goes. */
  private hiddenAcid = new Set<string>();
  /** Sprayed acid still in the air, by the tick it lands. */
  private pendingAcid: { readonly key: string; readonly tick: number }[] = [];
  /** Where the player stood at the last acid check, and whether that was in acid. */
  private acidTrack: { readonly tile: Coordinate; readonly onAcid: boolean } | null = null;
  private acidDirection: AcidDirection | null = null;
  private rocks = new Map<string, Coordinate>();
  /** Each standing rock's and pool's rotation (RSP: 0 to 3 at random), keyed `rock:x,y` and `acid:x,y`. */
  private rotations = new Map<string, number>();
  /** Hits that land on the tick of the NPC turn that dealt them, paid out in `completeNpcBand`. */
  private bandDamages: EnvironmentalDamage[] = [];
  /** Camera shakes (RSP `cam_shake`): from the first tick to the tick before `until`. */
  private shakes: { readonly from: number; readonly until: number }[] = [];
  private debris: { readonly tile: Coordinate; readonly landTick: number }[] = [];
  private hazards: Hazard[] = [];
  private holeTile: Coordinate | null = null;

  private shieldUsed = false;
  private shieldDueTick: number | null = null;
  private shieldCycleDue = false;
  private attacksAfterShockwave = 0;
  private realHp = 0;
  private shieldBroken = false;
  /** The tick the shield's health ran out. */
  private shieldBreakTick: number | null = null;
  /**
   * How the shield ended, from then until his burrowed form appears. Through those ticks he keeps the shield's
   * health and its bar, as he keeps his shielded form (RSP: the overlay swaps from the shield's health to his
   * own on the tick of his burrowed form, 38 of 38 burrows, and never sooner).
   */
  private shieldEnd: 'broken' | 'fired' | null = null;
  /**
   * W-S: "a short grace period in which players are immune to all incoming damage incurred from Doom and
   * its related assets" as he burrows. From the tick the shield breaks, or after his beam the tick he starts
   * to burrow, to the tick before his burrowed form appears (simulator policy 13). BL: a player who began a
   * tick on a pool lost health the tick before the break (2 of 2), none on the break's tick or the three after
   * it (0 of 5), and health again the tick after his burrowed form (2 of 2).
   */
  private grace: { readonly from: number; readonly until: number } | null = null;
  private nextShieldLarvaTick: number | null = null;
  private shieldLarvaSide: Coordinate = [-1, 0];

  private earthPending = false;
  private earthSeenTick: number | null = null;
  private earthIds: string[] = [];
  /** Volatile earth on its way out: untargetable, its clip on `clipTick`, gone on `goneTick` (RSP). */
  private retiringEarth: {
    readonly id: string;
    readonly clipId: string;
    readonly clipTick: number;
    readonly goneTick: number;
  }[] = [];
  /** The volatile earth the player has attacked this volley, in the order of the attacks, each node once. */
  private earthAttacked: Coordinate[] = [];
  /** An earthen shield to raise on the next tick: where, and the tile it walks to. */
  private pendingEarthenShield: { at: Coordinate; destination: Coordinate } | null = null;
  private shockwaveTicks: number[] = [];
  private earthenShield: {
    id: string;
    destination: Coordinate;
    spawnTick: number;
    arrivedTick: number | null;
    /** Its death clip has played: the tick before it goes (RSP-1164). */
    dying?: true;
  } | null = null;
  /**
   * Rocks in the air as he died, or as his attacks were switched off, still to split: the game splits the ones he
   * dies on all the same, harmlessly (RSP).
   */
  private lateRocks: RockThrow[] = [];
  /** The earthen shield's south-west tile as the NPC band began: what a wave landing this tick is judged against. */
  private shieldAtBandStart: Coordinate | null = null;
  /**
   * The last tick the earthen shield covered the player: one of its turns the player began under it, where it
   * stood before its step. The cover holds through the tick after (`DOOM_EARTHEN_SHIELD_COVER_LASTS_TICKS`), and
   * the game tints the player white on the tick itself (the snapshot's `shieldGlow`).
   */
  private earthCoverTick: number | null = null;
  /** His centre as this tick's move began, for the shots he fires while he runs. */
  private centreBeforeMove: { tick: number; point: Coordinate } | null = null;
  /** A shockwave lands this tick. */
  private waveDue = false;

  private burrow: Burrow | null = null;
  private larvaSerial = 0;
  private launches = new Map<number, LaunchInfo>();
  /** The launch of the hit being resolved, kept from `resolveTargetHitDamage` for `onPlayerAttackResolved`. */
  private landing: {
    readonly targetId: string;
    readonly launch: LaunchInfo | undefined;
    readonly launchTick: number;
    /** A spell that missed: it splashes, with no splat and so no sound of his being struck. */
    readonly splashed: boolean;
  } | null = null;
  /** The last tick his being struck sounded: it sounds once a tick, however many splats land (RSP). */
  private struckTick = -1;
  /**
   * His orbs that landed on the player this tick: the logged attacks already matched to a hit, and the styles
   * whose impact is to sound, sent after the player's turn (`processPostTick`).
   */
  private orbLandings: { tick: number; matched: Set<DoomAttackRecord>; sounding: DoomAttackStyle[] } = {
    tick: -1,
    matched: new Set(),
    sounding: [],
  };
  /** The player's tile as the tick began: where no acid is drawn to (`doomSprayTiles`). */
  private tickStartTile: Coordinate | null = null;
  private attackLog: DoomAttackRecord[] = [];
  /** Holy water splashes still to land: each restores its share and clears acid around its tile. */
  private pendingSplashes: {
    readonly tick: number;
    readonly tile: Coordinate;
    readonly hitpoints: number;
    readonly prayer: number;
    readonly specialEnergy: number;
  }[] = [];

  constructor(runSeed = newSeed()) {
    this.runSeed = runSeed >>> 0;
    this.random = mulberry32(this.runSeed);
    this.visualRandom = mulberry32(visualSeed(this.runSeed));
    this.npcDefinitions = createDoomNpcDefinitions();
    this.openFight();
    this.layStartingAcid();
  }

  // --- Run setup -----------------------------------------------------------------------------------

  getDefaultPlayerStart(): Coordinate {
    return doomArrivalTile();
  }

  getIntroConfig(): null {
    return null;
  }

  /** The descent lands facing north (RSP-3343: `face_angle` 1024 on each landing). */
  getDefaultPlayerFacing(): number {
    return 1024;
  }

  createNpcs(_playerStart: Coordinate): NpcActor[] {
    return [];
  }

  reset(seeds?: Record<string, unknown>): void {
    this.runSeed = seedsSchema.parse(seeds ?? { runSeed: newSeed() }).runSeed;
    this.random = mulberry32(this.runSeed);
    this.visualRandom = mulberry32(visualSeed(this.runSeed));
    this.npcDefinitions = createDoomNpcDefinitions();
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.demonicCharge = 0;
    this.acid = new Set();
    this.hiddenAcid = new Set();
    this.pendingAcid = [];
    this.acidTrack = null;
    this.rocks = new Map();
    this.rotations = new Map();
    this.larvaSerial = 0;
    this.launches = new Map();
    this.landing = null;
    this.attackLog = [];
    this.orbLandings = { tick: -1, matched: new Set(), sounding: [] };
    this.pendingSplashes = [];
    this.openFight();
    this.layStartingAcid();
  }

  /**
   * The run's setup: the phase he appears in and the acid it opens with. The acid is laid again on a tick-zero edit
   * of it, from the run seed alone.
   */
  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>): void {
    this.startAt = doomStartPhaseOf(mechanics[DOOM_START_PHASE_KEY]);
    const level = doomStartingAcidOf(mechanics[DOOM_STARTING_ACID_KEY]);
    if (level === this.startingAcid) return;
    this.startingAcid = level;
    this.layStartingAcid();
  }

  /** Puts the opening acid on the floor (simulator policy 23). Only ever called before the first tick. */
  private layStartingAcid(): void {
    for (const key of this.acid) this.rotations.delete(`acid:${key}`);
    this.acid = new Set();
    for (const { tile, rotation } of doomStartingPools(this.startingAcid, this.runSeed)) {
      const key = tileKey(tile[0], tile[1]);
      this.acid.add(key);
      this.rotations.set(`acid:${key}`, rotation);
    }
  }

  getSeeds(): { runSeed: number } {
    return { runSeed: this.runSeed };
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.npcDefinitions;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return buildDoomControls().defaultMechanicsConfig;
  }

  getArenaConfig(): ArenaConfig {
    return doomPlaceholderArena();
  }

  /** The baked arena with the standing rocks blocked. */
  refineArenaConfig(base: ArenaConfig): ArenaConfig {
    this.arenaBase = base;
    return composeDoomArena(base, [...this.rocks.values()]);
  }

  getNpcDamageSourceLabel(): string {
    return 'DoomOfMokhaiotl';
  }

  /** Puts the encounter on delve 8's first tick: the practice start of policy 1. */
  private openFight(): void {
    this.attacksEnabled = true;
    this.pendingJump = null;
    this.stage = 'arrival';
    this.clearPhases();
    this.restartTurns();
    this.struckTick = -1;
    this.tickStartTile = null;
    this.bossSpawnTick = DOOM_APPEAR_DELAY_TICKS;
    this.killTick = null;
    this.nextAttackTick = this.bossSpawnTick + DOOM_FIRST_ATTACK_DELAY_TICKS;
    this.lastAttack = null;
    this.prayersDisabledTick = null;
    this.delveAnnounced = false;
    this.shieldStartTick = null;
    // W-S, W-A: the spray's side. BL-A, BL-B and RLG: one side for the whole delve (11 of 11 delves).
    // Drawn from the run seed alone, apart from the fight's stream.
    const side = mulberry32((this.runSeed ^ Math.imul(DOOM_DELVE, 0x9e3779b1)) >>> 0)();
    this.acidDirection = DIRECTIONS[Math.floor(side * DIRECTIONS.length)] ?? 'north';
    this.hazards = [];
    this.holeTile = null;
    this.realHp = 0;
    this.earthIds = [];
    this.retiringEarth = [];
    this.earthAttacked = [];
    this.earthenShield = null;
    this.lateRocks = [];
    this.shieldAtBandStart = null;
    this.earthCoverTick = null;
    this.centreBeforeMove = null;
    this.waveDue = false;
    this.bandDamages = [];
    this.setRocks([]);
  }

  /** His turns as he comes up for the first time: none made, and his first shield still to come. */
  private restartTurns(): void {
    this.attacksMade = 0;
    // The first larva can come with his second attack (BL-A delve 1: tick 12).
    this.turnsSinceLarva = DOOM_LARVA_SPAWN_TURNS - 2;
    this.lastTurnWasRock = false;
    this.punishTick = null;
    this.shieldUsed = false;
    this.shieldCycleDue = false;
    this.attacksAfterShockwave = 0;
  }

  // --- Phase chips and starts (simulator policies 38 and 39) ---------------------------------------

  /** The health slider moved after a chip, before the tick that takes it up: the phase starts on that instead. */
  syncBossHp(hp: number): void {
    if (this.pendingJump) this.pendingJump.hp = hp;
  }

  /**
   * A chip is picked between ticks, with no tick for its cues to go out on, so the next one takes it up
   * (`startPhase`). The health it was picked with is capped by whatever bar he has up, so the phase's own counts.
   */
  enterBossHpPhase(_hp: number, _ctx: unknown, phase?: string): void {
    const jump = DOOM_PHASE_JUMPS.find((entry) => entry.phase === phase);
    if (jump) this.pendingJump = { phase: jump.phase, hp: jump.hp };
  }

  /**
   * Starts a phase from the same state whatever he was at: everything he has under way goes, as when his attacks
   * are switched off, and the fight's own rules start the phase and carry on from it. A run set to start at one
   * comes here too, as he appears.
   */
  private startPhase(boss: NpcActor, { phase, hp }: { phase: DoomJumpPhase; hp: number }, ctx: EncounterContext): void {
    // The volley's own start brings him up with the clip that ends any other.
    if (phase !== 'shockwaves') this.endClip(ctx);
    this.standDown(boss, ctx);
    this.restartTurns();
    boss.vitals = { hp, maxHp: this.config.hitpoints };
    // Switched off, he stands idle: the chip sets his health alone.
    if (!this.attacksEnabled) return;
    this.nextAttackTick = ctx.tick + DOOM_FIRST_ATTACK_DELAY_TICKS;
    if (phase === 'opening') return;
    this.shieldUsed = true;
    if (phase === 'shockwaves') {
      this.emerge(boss, ctx);
      return;
    }
    this.startShield(boss, ctx);
    // The burrow follows a shield: he goes into it as after his beam.
    if (phase === 'burrow') this.endShield(boss, ctx, true);
  }

  // --- Engine rules --------------------------------------------------------------------------------

  getEngineRules(): EncounterEngineRules {
    return {
      // W-S: "Attacks whilst charging are 100% accurate".
      playerAttackAlwaysAccurate: (attack, ctx) => attack.targetId === this.bossId && this.isCharging(ctx.tick),
      // W-S: larvae and volatile earth "may be attacked on attack cooldown". BL-D: after a bow shot at the Doom,
      // 55 of 74 next attacks on a larva and 7 of 11 on a volatile earth came sooner than the bow's delay.
      // W-S: the melee punish too "can be done whilst on attack cooldown and this attack overwrites the original
      // attack cooldown": the first melee attack of a charge (simulator policy 9).
      playerAttackIgnoresDelay: (attack, ctx) => {
        if (attack.targetId === this.bossId)
          return attack.style === 'melee' && this.isMeleeCharging(ctx.tick) && !this.charge?.punishLaunched;
        const target = ctx.world.getNpc(attack.targetId);
        return !!target && target.alive && (isDoomLarva(target) || isDoomVolatileEarth(target));
      },
      resolveCreditedTargetHits: true,
      resolveTargetHitDamage: (hit, ctx) => {
        const { target } = hit;
        // W-D: his shielded form is immune to thralls, and no other of his forms is. A thrall's hit is no launch of
        // the player's, so it leaves theirs alone.
        if (hit.via === 'thrall')
          return { kind: 'damage', damage: target.id === this.bossId && this.isShielded() ? 0 : hit.damage };
        const { projectedLaunch } = hit;
        // A recoil ring's hit, the one typeless hit that comes here, has no launch, though one may share its tick.
        const launch = projectedLaunch
          ? this.launchInfo(hit.style, projectedLaunch.spellId, hit.launchTick, ctx.player)
          : hit.style === 'typeless'
            ? undefined
            : this.launches.get(hit.launchTick);
        // The resolved-attack hook only knows the tick a hit lands on; this is how it finds the launch.
        if (!projectedLaunch)
          this.landing = {
            targetId: target.id,
            launch,
            launchTick: hit.launchTick,
            splashed: !hit.accurate && hit.attackKind.startsWith('magic'),
          };
        if (target.id === this.bossId) {
          return {
            kind: 'damage',
            damage: this.resolveBossHit(target, hit.damage, hit.style, launch, ctx.tick, hit.launchTick),
          };
        }
        if (isDoomLarva(target as NpcActor)) {
          return { kind: 'damage', damage: this.resolveLarvaHit(target, hit.style, launch) };
        }
        // W-V: a volatile earth has 1 Hitpoint and any hit takes it.
        if (isDoomVolatileEarth(target as NpcActor)) return { kind: 'damage', damage: Math.max(1, hit.damage) };
        return { kind: 'damage', damage: hit.damage };
      },
      onTickStart: (ctx) => {
        this.tickStartTile = [ctx.player.position[0], ctx.player.position[1]];
        const due = this.pendingSplashes.filter((splash) => splash.tick <= ctx.tick);
        if (due.length === 0) return null;
        this.pendingSplashes = this.pendingSplashes.filter((splash) => splash.tick > ctx.tick);
        // Each splash clears the acid in the 3 by 3 around its tile (W-S, J-2025-08-06).
        for (const { tile } of due)
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) this.acid.delete(tileKey(tile[0] + dx, tile[1] + dy));
        const heal = due.reduce(
          (sum, splash) => ({
            hitpoints: sum.hitpoints + splash.hitpoints,
            prayer: sum.prayer + splash.prayer,
            specialEnergy: sum.specialEnergy + splash.specialEnergy,
          }),
          { hitpoints: 0, prayer: 0, specialEnergy: 0 },
        );
        const player = ctx.world.getPlayer();
        if (!player?.alive) return null;
        // J-2025-08-06: "up to" these amounts, so neither passes the base level.
        const maxHp = player.stats.hitpoints.max;
        const hp = Math.max(
          player.stats.hitpoints.current,
          Math.min(maxHp, player.stats.hitpoints.current + heal.hitpoints),
        );
        player.stats = { ...player.stats, hitpoints: { ...player.stats.hitpoints, current: hp } };
        player.vitals = { ...player.vitals, hp };
        player.specialAttack = {
          ...player.specialAttack,
          energy: Math.min(100, player.specialAttack.energy + heal.specialEnergy),
        };
        return { prayerPointsDelta: heal.prayer };
      },
      onPlayerDamageTaken: (info) => {
        this.noteOrbLanding(info);
        return null;
      },
    };
  }

  /**
   * An orb's impact sounds to the player as it lands (RSP: 7026, 7023 and 7025 by style, on the landing tick,
   * 266 sent with an orb of that style landing). An orb of his own attack or of his burrowed form sounds only
   * when it hurts: 23 of 23 that left a damage splat, none of 203 that a prayer blocked. An orb from a landed
   * rock sounds on every landing, blocked or not: 242 of 242. His tongue is no orb and has none. An orb no
   * prayer blocks that deals nothing is silent (simulator policy 33).
   */
  private noteOrbLanding(info: EncounterPlayerDamageInfo): void {
    if (info.sourceKind !== 'combat' || info.source !== this.getNpcDamageSourceLabel()) return;
    const style = info.attackType;
    if (style !== 'range' && style !== 'magic' && style !== 'melee') return;
    if (this.orbLandings.tick !== info.tick) this.orbLandings = { tick: info.tick, matched: new Set(), sounding: [] };
    const landings = this.orbLandings;
    const orb = this.attackLog.find(
      (attack) =>
        attack.impactTick === info.tick &&
        attack.style === style &&
        (attack.name === 'standard' || attack.name === 'rock-projectile' || attack.name === 'dash') &&
        !landings.matched.has(attack),
    );
    if (!orb) return;
    landings.matched.add(orb);
    if (orb.name === 'rock-projectile' || info.effectiveDamage > 0) landings.sounding.push(style);
  }

  /** What one player hit deals to the Doom. A pure read: the phase changes it causes are made as it resolves. */
  private resolveBossHit(
    boss: Readonly<NpcActor>,
    damage: number,
    style: string,
    launch: LaunchInfo | undefined,
    tick: number,
    launchTick: number,
  ): number {
    // A broken shield takes nothing more, and neither does he, until his burrowed form (simulator policy 15).
    if (this.shieldEnd === 'broken') return 0;
    if (this.phase === 'shield' || this.shieldEnd === 'fired') {
      // W-S: only demonbane, holy water excepted, harms the shield (and what was launched before it rose). The
      // shield's last point is kept for the tick it breaks on, so the Doom himself is never killed through it.
      // A shield his beam ended stands, by the same rules, until his burrowed form (RSP: "The demonic shield
      // resists your attack!" on 16 ticks after the burrow clip, and demonbane hits taking it from 98 to 9).
      if (!this.harmsShield(launch, launchTick)) return 0;
      return Math.max(0, Math.min(damage, boss.vitals.hp - 1));
    }
    // W-S: he prays against ranged and magic while he charges, and a melee hit also deals a fifth of the visible
    // Strength bonus, once per hitsplat: those that land after the charge has ended too, whether the punish's first
    // ended it or his beam did.
    // The projection asks at launch of the tick a shot lands on. By its fire tick the charge is over.
    const charging = this.isMeleeCharging(tick) && tick < (this.charge?.fireTick ?? tick);
    if (style !== 'melee') return charging ? 0 : damage;
    return launch && (charging || launch.punishes) ? damage + launch.punishBonus : damage;
  }

  /** The bar and the hits are the shield's: from his shielded form to the tick before his burrowed one. */
  private isShielded(): boolean {
    return this.phase === 'shield' || this.shieldEnd !== null;
  }

  /** The melee charge is up from the tick its bar starts, two ticks after the throw (BL-A, BL-B). */
  private isMeleeCharging(tick: number): boolean {
    return this.charge?.kind === 'melee' && tick >= this.charge.startTick;
  }

  private isCharging(tick: number): boolean {
    return this.charge !== null && (this.charge.kind !== 'melee' || tick >= this.charge.startTick);
  }

  private resolveLarvaHit(
    target: Readonly<NpcActor>,
    style: string,
    launch: LaunchInfo | undefined,
    hp = target.vitals.hp,
  ): number {
    const state = doomLarvaState(target as NpcActor);
    if (!state) return 0;
    // W-L: a coloured larva prays against the other two styles.
    if (!this.larvaTakes(state, style)) return 0;
    // J-2025-08-06: holy water one-shots ranged larvae and the Eye of Ayak magic ones.
    if ((launch?.holyWater && state.style === 'range') || (launch?.eye && state.style === 'magic')) return hp;
    // W-L: demonbane or the Eye kills a larva outright; a giant takes two such hits.
    if (launch?.demonbane || launch?.eye) return state.giant ? Math.min(hp, DOOM_GIANT_LARVA_HP / 2) : hp;
    return Math.min(hp, 1);
  }

  /**
   * Whether the hits in the air at this larva or volatile earth will kill it between them, by the rule they land by
   * (`resolveTargetHitDamage`): a thrall's for what it rolled, the player's by their launch.
   */
  private killingHitIncoming(target: NpcActor, world: EncounterContext['world']): boolean {
    const playerId = world.getPlayer()?.id;
    const earth = isDoomVolatileEarth(target);
    let hp = target.vitals.hp;
    for (const hit of world.pendingHits) {
      if (hit.targetId !== target.id) continue;
      if (hit.sourceId !== playerId) hp -= hit.rolledDamage;
      // W-V: any hit of the player's takes a volatile earth.
      else hp -= earth ? hp : this.resolveLarvaHit(target, hit.style, this.launches.get(hit.launchTick), hp);
    }
    return hp <= 0;
  }

  /**
   * The player holds fire on a larva or a volatile earth that the hits in the air will take (simulator policy 21).
   * Asked once every NPC and thrall has had its turn, before the player attacks, and for this tick alone.
   */
  private holdFire(ctx: EncounterContext): void {
    const player = ctx.world.getPlayer();
    const target = player?.attackTarget ? ctx.world.getNpc(player.attackTarget) : null;
    if (!player || !target || !(isDoomLarva(target) || isDoomVolatileEarth(target))) return;
    if (this.killingHitIncoming(target, ctx.world))
      player.autoAttackPause = { targetId: target.id, resumeTick: ctx.tick + 1 };
  }

  /** Whether a larva's prayers let a hit of `style` through. */
  private larvaTakes(state: { readonly style: DoomLarvaStyle }, style: string): boolean {
    return state.style === style;
  }

  /** What an attack of `style` launched on `tick` is to him, by the gear worn and the spell cast. */
  private launchInfo(
    style: DamageType,
    spellId: string | undefined,
    tick: number,
    player: Readonly<PlayerActor> | null,
  ): LaunchInfo {
    const weapon = player?.equipment.weapon ?? -1;
    // A spell, from an autocast or by hand, is what it is whatever weapon is held; the weapon counts for its own hits.
    const spell = spellId?.toLowerCase();
    return {
      style,
      demonbane: spell === undefined ? isDemonbaneWeapon(weapon) : spell.includes('demonbane'),
      eye: spell === undefined && weapon === EYE_OF_AYAK_ID,
      holyWater: spell === undefined && weapon === HOLY_WATER_ID,
      punishBonus: Math.floor(Math.max(0, player?.equipmentStats.meleeStrength ?? 0) / 5),
      punishes: style === 'melee' && this.isMeleeCharging(tick),
    };
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackStartedContext): void {
    if (info.via === 'thrall') return;
    const launch = this.launchInfo(info.attackType, info.spellId, info.tick, ctx.world.getPlayer());
    this.launches.set(info.tick, launch);
    for (const tick of this.launches.keys()) if (tick < info.tick - 20) this.launches.delete(tick);
    if (this.charge && launch.punishes && info.targetId === this.bossId) this.charge.punishLaunched = true;
    const target = ctx.world.getNpc(info.targetId);
    if (!target) return;
    const earth = isDoomVolatileEarth(target);
    if (!earth && !isDoomLarva(target)) return;
    // The earthen shield goes by the order the nodes are attacked in, not the order their hits land in.
    if (earth) this.noteEarthAttacked(target.position);
    // W-S: a larva or a volatile earth "may be attacked on attack cooldown" (`playerAttackIgnoresDelay`), and
    // what delay the attack leaves depends on the weapon: "Non-demonbane attacks incur the weapon's attack delay
    // afterwards, whereas demonbane attacks and the Eye of Ayak will not incur any attack delay". BL-D: after
    // demonbane or Eye attacks on them the next shot at the Doom came at the earlier shot's own delay or later,
    // never sooner (46 of 46); after a Twisted bow on a volatile earth, 5 ticks on (3 of 3). Whatever the larva
    // prays against: W-L and W-D list the November 2026 change to that as reverted.
    if (launch.demonbane || launch.eye) ctx.waivePlayerAttackDelay();
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, ctx: EncounterPlayerAttackResolvedContext): void {
    const target = ctx.world.getNpc(info.targetId);
    if (!target) return;
    const onDoom = info.targetId === this.bossId && this.stage === 'fight';
    if (info.via === 'thrall') {
      if (info.targetId === this.bossId) this.guardShield(target);
      if (!onDoom) return;
      this.struck(target, info.tick, ctx);
      // W-S: "Doom will spray acid from thralls", as from any hit he takes outside the shield and the burrow.
      if (info.effectiveDamage > 0) this.sprayAcid(target, { tick: info.tick, tickEvents: ctx.tickEvents });
      return;
    }
    const landing = this.landing?.targetId === info.targetId ? this.landing : null;
    this.landing = null;
    // A hit in the air as its target died: a splat of 0 to be heard, and nothing else.
    if (info.hpBefore === 0) {
      if (onDoom) this.struck(target, info.tick, ctx);
      return;
    }
    // A burn or poison pulse: the one damage to a living target that never passes through `resolveTargetHitDamage`.
    // It is no attack (simulator policy 35): nothing is resisted, struck or restarted, only the acid is sprayed.
    if (!landing) {
      if (!onDoom) return;
      // First: another pulse may land this same turn.
      this.guardShield(target);
      if (info.effectiveDamage > 0) this.sprayAcid(target, { tick: info.tick, tickEvents: ctx.tickEvents });
      return;
    }
    // RSP: every splat on him sounds, a block's included; a splash shows none, so it is silent.
    if (onDoom && !landing.splashed) this.struck(target, info.tick, ctx);
    const { launch, launchTick } = landing;
    const larva = doomLarvaState(target);
    if (larva && launch && !this.larvaTakes(larva, launch.style)) {
      message(ctx, DOOM_MESSAGES.larvaResists, DOOM_PURPLE);
      return;
    }
    if (!onDoom) return;
    this.guardShield(target);
    if (this.phase === 'shield') {
      if (!this.harmsShield(launch, launchTick)) {
        message(ctx, DOOM_MESSAGES.shieldResists, DOOM_PURPLE);
        return;
      }
      // W-S: a demonbane hit resets the charge. The shield breaks on the hit that leaves it one point.
      if (target.vitals.hp <= 1) this.breakShield(target, info.tick);
      else if (this.charge) this.restartCharge(info.tick, DOOM_SHIELD_CHARGE_TICKS, ctx);
      return;
    }
    if (this.shieldEnd !== null) {
      // The shield is over and he is on his way down: a hit on a shield his beam left standing is still the
      // shield's, and changes nothing else.
      if (this.shieldEnd === 'fired' && !this.harmsShield(launch, launchTick))
        message(ctx, DOOM_MESSAGES.shieldResists, DOOM_PURPLE);
      return;
    }
    if (this.phase === 'burrow') {
      // W-S: any attack resets the burrowed charge.
      if (this.charge) this.restartCharge(info.tick, DOOM_BURROW_CHARGE_TICKS, ctx);
      return;
    }
    const charging = this.isMeleeCharging(info.tick);
    if (launch && info.attackType === 'melee' && (charging || launch.punishes)) {
      launch.punishes = true;
      this.punishTick = launchTick;
    }
    if (charging && info.attackType === 'melee') {
      // The melee punish: the charge ends as the hit lands, and his next attack comes `punishDelayTicks`
      // after the swing (W-S; BL: 21 of 22 punishes, from the player's swing to his next attack). The
      // engine lands a melee hit the tick after its swing, so counting from the landing would be a tick late.
      // One that lands on the tick he fires finds the charge gone: his beam's own timing stands (policy 36).
      this.charge = null;
      this.nextAttackTick = launchTick + this.config.punishDelayTicks;
      this.cue(ctx, DOOM_CLIPS.chargeCancel);
      this.afterPunish = true;
    }
    if (info.effectiveDamage > 0) this.sprayAcid(target, { tick: info.tick, tickEvents: ctx.tickEvents });
  }

  /**
   * What harms the shield: demonbane, holy water excepted (W-S), and any attack launched before his shielded form
   * that lands on it (J-2025-08-20: "Attacks that are nulled during the transition to the Doom's shielded form
   * will now instead count as damage towards the shield"; RSP: 16 such hits in the form's first three ticks,
   * each with a new charge bar). A hit with no launch, a recoil, is neither (simulator policy 35).
   */
  private harmsShield(launch: LaunchInfo | undefined, launchTick: number): boolean {
    if (!launch) return false;
    if (this.shieldStartTick !== null && launchTick < this.shieldStartTick) return true;
    return launch.demonbane && !launch.holyWater;
  }

  /**
   * While his actor holds the shield's health, no hit takes its last point, whatever dealt it. A burn or poison
   * pulse does not pass through the encounter's hit rule, and the engine kills an NPC whose health reaches zero:
   * the engine's own hit cap brings any hit that would down to what leaves one point (simulator policy 31). Set
   * again after everything that changes that health.
   */
  private guardShield(boss: NpcActor): void {
    if (this.stage === 'fight' && this.isShielded()) {
      const most = Math.max(0, boss.vitals.hp - 1);
      boss.incomingHitCap = { above: most, min: most, max: most };
    } else delete boss.incomingHitCap;
  }

  /**
   * The shield's health has run out. From this tick until his burrowed form no attack starts on him: the engine
   * drops the attack under way and any click on him (`attackBlockedUntilTick`), as it does for Zulrah as it
   * dives. BL: no attack started on him in the 24 breaks recorded, on the break's tick or the four after it,
   * with the player off cooldown in every one; the first on his burrowed form came on its tick in 1 and one to
   * three ticks after it in 19. RSP-1164: three clicks on him after the break, and no attack until a click made
   * after his form. A shield his beam ends is not broken, and attacks start on it as before (BL: 4 in 3 of 15
   * such endings; RSP: 16 with the shield's message after the burrow clip).
   */
  private breakShield(boss: NpcActor, tick: number): void {
    if (this.shieldBroken) return;
    this.shieldBroken = true;
    this.shieldBreakTick = tick;
    boss.attackBlockedUntilTick = tick + DOOM_BURROWED_FORM_TICKS;
    // The grace period starts here, ahead of the burrow: a blast breaks the shield among the hazards of the tick,
    // and what else falls due with it is spent.
    this.grace = { from: tick, until: tick + DOOM_BURROWED_FORM_TICKS };
  }

  private restartCharge(tick: number, ticks: number, ctx: Pick<EncounterContext, 'tickEvents'>): void {
    if (!this.charge) return;
    this.charge.startTick = tick;
    this.charge.fireTick = tick + ticks;
    // RSP: the shield charge's restart plays the cancel clip with its new bar; the burrowed form has none.
    if (this.charge.kind === 'shield') this.cue(ctx, DOOM_CLIPS.chargeCancel);
  }

  /**
   * What the game sends each tick of a charge (RSP, 35 melee charges and 41 shield phases): the melee charge's
   * clip on its first tick, then the charge loop and its glow on every tick after it until the punish or the
   * beam; the shield charge's loop and glow on every tick from his shielded form; and, burrowed, his own glow
   * on every tick of his burrowed form.
   */
  private chargeVisuals(ctx: EncounterContext): void {
    if (this.phase === 'burrow') {
      if (this.burrow && this.burrow.formTick === null)
        this.graphics(ctx, [this.bossGraphic(DOOM_SPOTANIMS.beamChargeUpBurrowed)]);
      return;
    }
    const charge = this.charge;
    if (!charge || charge.kind === 'burrow' || ctx.tick < charge.startTick) return;
    if (charge.kind === 'melee' && ctx.tick === charge.startTick) this.cue(ctx, DOOM_CLIPS.charge);
    else this.cue(ctx, DOOM_CLIPS.chargeLoop, DOOM_SPOTANIMS.beamChargeUp);
  }

  // --- Tick pipeline -------------------------------------------------------------------------------

  resolveHazards(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    // First, so that attacks switched off since the last tick land nothing on this one.
    this.readMechanics(ctx, mechanics);
    // Dead before the tick began (his health set to nothing between ticks): nothing of his is left to land on it.
    // His defeat is only told at its end (`onBossKilled`).
    const doom = ctx.world.getNpc(this.bossId);
    if (this.stage === 'fight' && doom?.alive === false) this.dropUnderWay();
    if (this.pendingJump && this.stage === 'fight' && doom?.alive) this.startPhase(doom, this.pendingJump, ctx);
    this.pendingJump = null;
    const damages: EnvironmentalDamage[] = [];
    const [px, py] = ctx.playerPos;
    const due = this.hazards.filter((hazard) => hazard.tick <= ctx.tick);
    this.hazards = this.hazards.filter((hazard) => hazard.tick > ctx.tick);
    for (const hazard of due) {
      if (hazard.kind === 'debris') {
        const struck = hazard.tiles.some(([x, y]) => x === px && y === py);
        const shield = this.earthenShield ? ctx.world.getNpc(this.earthenShield.id) : null;
        const underShield = !!shield && underEarthenShield(shield.position, ctx.playerPos);
        if (struck)
          damages.push({ baseDamage: [0, DOOM_ROCK_MAX_HIT], attackType: 'typeless', source: 'DoomRockfall' });
        // J-2025-08-06: no permanent rock where the player is struck under the earthen shield.
        if (hazard.solid && !(struck && underShield)) {
          if (hazard.solid[0] === px && hazard.solid[1] === py) this.pushPlayerOff(ctx, hazard.solid);
          this.addRock(hazard.solid);
        }
      } else if (hazard.kind === 'crumble') {
        // The rocks a Car Slam broke go the tick after it, each in a puff of dust (RSP: 30 of 30 slams).
        for (const tile of hazard.doomed) this.removeRock(tile, false);
        if (hazard.doomed.length > 0) this.installArena();
        this.graphics(
          ctx,
          hazard.doomed.map((tile) => this.tileGraphic(DOOM_SPOTANIMS.rockCrumble, tile)),
        );
      } else if (hazard.kind === 'beam') {
        damages.push({ baseDamage: hazard.damage, attackType: 'typeless', source: 'DoomBeam' });
        const player = ctx.world.getPlayer();
        if (player) {
          // RSP-3340: the impact graphic on the player, 50 up, as the hit lands.
          this.graphics(ctx, [
            {
              spotAnimId: DOOM_SPOTANIMS.beamImpact,
              target: { kind: 'attached', actorId: player.id },
              delayCycles: 0,
              height: 50,
            },
          ]);
        }
      } else if (hazard.kind === 'blast') {
        // The tick after the kill: the blast's graphic on each of its tiles (RSP: 82 kills, 9 tiles, 16 for a
        // giant), and the player in it is hit unless the blast reaches the Doom (W-L), who takes his share a tick
        // later (RSP: the shield's 100 the tick after the blast, 25 of 25).
        const tiles: Coordinate[] = [];
        for (let x = hazard.min[0]; x <= hazard.max[0]; x++)
          for (let y = hazard.min[1]; y <= hazard.max[1]; y++) tiles.push([x, y]);
        this.graphics(
          ctx,
          tiles.map((tile) => this.tileGraphic(DOOM_SPOTANIMS.burrowedExplosionAoe, tile)),
        );
        const boss = ctx.world.getNpc(this.bossId);
        const reachesDoom =
          boss?.alive &&
          this.stage === 'fight' &&
          hazard.max[0] >= boss.position[0] &&
          hazard.min[0] <= boss.position[0] + DOOM_SIZE - 1 &&
          hazard.max[1] >= boss.position[1] &&
          hazard.min[1] <= boss.position[1] + DOOM_SIZE - 1;
        if (reachesDoom) this.hazards.push({ kind: 'blastDoom', tick: ctx.tick + 1 });
        else if (px >= hazard.min[0] && px <= hazard.max[0] && py >= hazard.min[1] && py <= hazard.max[1]) {
          damages.push({
            baseDamage: [0, DOOM_LARVA_EXPLOSION_MAX_HIT],
            attackType: 'typeless',
            source: 'DoomLarvaExplosion',
          });
        }
      } else if (hazard.kind === 'blastDoom') {
        this.blastDoom(ctx);
      } else this.shieldBreakHit(hazard.damage, ctx);
    }
    // A spray's acid lands the tick after the hit (RSP: 2,489 of 2,489 new pools).
    this.landAcid(ctx.tick);
    // The pool under the player burns after his turn (`completeNpcBand`), so a shield broken this tick already
    // spares them: BL, a player on a pool lost no health on the break's own tick.
    const acidHit = this.acidHit(ctx);
    if (acidHit) this.bandDamages.push(acidHit);
    // W-S: nothing of his hurts the player while he burrows (policy 13). What fell due in it is spent.
    if (this.isInGrace(ctx.tick)) return [];
    return damages;
  }

  private isInGrace(tick: number): boolean {
    return this.grace !== null && tick >= this.grace.from && tick < this.grace.until;
  }

  /**
   * Acid blood (W-S: "up to 7 venom damage and envenom the player if they are not immune to venom"). From the
   * packets (RSP): every tick a player begins on a pool hits them, 3 to 7 as a venom splat, from the tick after
   * they step onto it (or it lands under them) for as long as they stay, whatever their immunity: with him up in
   * his own form, 17 of 17 such ticks for an envenomed player and 69 of 69 for one immune to poison or venom
   * (Grid Master), the tick his health runs out apart. It envenoms a player who is not immune. Only the tile a
   * tick ends on counts: a run over a pool onto clear floor is never hit (0 of 18, against 15 of 15 that stopped
   * on one). With no Doom up the pools do nothing (0 of 178 ticks stood on one between delves).
   */
  private acidHit(ctx: EncounterContext): EnvironmentalDamage | null {
    const player = ctx.world.getPlayer();
    const [px, py] = ctx.playerPos;
    const last = this.acidTrack;
    const onAcid = this.acid.has(tileKey(px, py));
    this.acidTrack = { tile: [px, py], onAcid };
    if (!player?.alive || this.stage !== 'fight' || !onAcid || last === null) return null;
    // Nor with him dead before the tick began (his health set to nothing between ticks).
    if (!ctx.world.getNpc(this.bossId)?.alive) return null;
    const poison = player.poisonState.poisonVarp;
    // Onto a pool from another tile, or a pool landing under a player who stood clear: envenomed afresh. One
    // who stays is envenomed again only if the venom has left them without leaving them immune.
    const stepped = !last.onAcid || last.tile[0] !== px || last.tile[1] !== py;
    const envenoms = poison >= 0 && (stepped || poison < VENOM_THRESHOLD);
    return {
      baseDamage: [DOOM_ACID_MIN_HIT, DOOM_ACID_MAX_HIT],
      attackType: 'typeless',
      source: 'DoomAcidBlood',
      ...(envenoms ? { applyPoison: VENOM_THRESHOLD } : {}),
      hitsplatType: 'venom',
    };
  }

  /** The acid a spray threw onto the floor, now that it lands; under a rock it waits for the rock to go. */
  private landAcid(tick: number): void {
    const landing = this.pendingAcid.filter((entry) => entry.tick <= tick);
    if (landing.length === 0) return;
    this.pendingAcid = this.pendingAcid.filter((entry) => entry.tick > tick);
    for (const { key } of landing) {
      if (this.rocks.has(key)) this.hiddenAcid.add(key);
      else if (!this.acid.has(key)) {
        this.acid.add(key);
        this.rotations.set(`acid:${key}`, this.visualRotation());
      }
    }
  }

  /**
   * A blast that reached him: 100 off the shield, or 5 to 10 off him (W-S, W-L), the tick after the blast. Not
   * while he prays for his beam, nor as he goes into the burrow (W-L: "during the transition into the burrow
   * phase at delves 6+"); burrowed, he takes it (RSP-1168: 6 twice on his burrowed form) and his charge runs on.
   * A shield his beam left standing still takes its 100 as he goes down (RSP: 5 blasts after the burrow clip,
   * 100 off the shield each); a broken one is gone, and nothing lands.
   */
  private blastDoom(ctx: EncounterContext): void {
    const boss = ctx.world.getNpc(this.bossId);
    if (!boss?.alive || this.stage !== 'fight') return;
    if (this.phase === 'shield' || this.shieldEnd === 'fired') {
      // W-S, RLG: 100 shield damage.
      const hp = boss.vitals.hp - DOOM_LARVA_SHIELD_DAMAGE;
      ctx.tickEvents.emit({
        type: 'hitsplat_spawned',
        targetId: boss.id,
        amount: Math.min(DOOM_LARVA_SHIELD_DAMAGE, boss.vitals.hp - 1),
        hitsplatType: 'damage',
      });
      boss.vitals = { ...boss.vitals, hp: Math.max(1, hp) };
      this.guardShield(boss);
      this.struck(boss, ctx.tick, ctx);
      if (this.phase === 'shield' && hp <= 1) this.breakShield(boss, ctx.tick);
      return;
    }
    if (this.isMeleeCharging(ctx.tick) || this.shieldEnd !== null) return;
    const [low, high] = DOOM_LARVA_DOOM_DAMAGE;
    const rolled = low + Math.floor(this.random() * (high - low + 1));
    // Simulator policy 8: a larva's blast never takes his last hitpoint.
    const dealt = Math.min(rolled, damageableHitpoints(boss) - 1);
    if (dealt <= 0) return;
    if (!isHealthHeld(boss)) boss.vitals = { ...boss.vitals, hp: boss.vitals.hp - dealt };
    ctx.tickEvents.emit({ type: 'hitsplat_spawned', targetId: boss.id, amount: dealt, hitsplatType: 'damage' });
    this.struck(boss, ctx.tick, ctx);
    if (this.phase === 'normal') this.sprayAcid(boss, ctx);
  }

  /**
   * RSP: the sound of his being struck (`DOOM_SOUNDS.struck`), from his centre, on a tick a splat lands on
   * him: a block or damage, never a heal or poison. Once a tick, however many land (3,076 of 3,076 ticks).
   */
  private struck(boss: Pick<NpcActor, 'position'>, tick: number, ctx: Pick<EncounterContext, 'tickEvents'>): void {
    if (tick === this.struckTick) return;
    this.struckTick = tick;
    // The centre tile, as the server sends it (RSP `coord`), since the falloff is measured tile to tile.
    ctx.tickEvents.emit({ type: DOOM_STRUCK_EVENT, position: this.centreOf(boss) });
  }

  private readMechanics(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    this.larvaeEnabled = mechanics[DOOM_LARVAE_KEY] !== false;
    const enabled = mechanics[DOOM_ATTACKS_KEY] !== false;
    if (enabled === this.attacksEnabled) return;
    this.attacksEnabled = enabled;
    const boss = ctx.world.getNpc(this.bossId);
    if (this.stage !== 'fight' || !boss?.alive) return;
    if (!enabled) {
      this.endClip(ctx);
      this.standDown(boss, ctx);
    }
    // Back on, he takes his turns again after an attack's interval (simulator policy 37).
    else this.nextAttackTick = Math.max(this.nextAttackTick, ctx.tick + this.config.attackSpeed);
  }

  /** Plays the clip that ends the one he is in, where one loops or he is out of his own form. */
  private endClip(ctx: EncounterContext): void {
    const burrowing = this.burrow !== null && this.burrow.startTick === null;
    const firstWave = this.shockwaveTicks[0];
    if (burrowing) this.cue(ctx, DOOM_CLIPS.emerge, DOOM_SPOTANIMS.emerge);
    else if (this.charge && ctx.tick > this.charge.startTick) this.cue(ctx, DOOM_CLIPS.chargeCancel);
    else if (firstWave !== undefined && firstWave - ctx.tick < DOOM_SHOCKWAVE_CLIP_LEAD_TICKS.charge)
      this.cue(ctx, DOOM_CLIPS.slamReturn);
  }

  /**
   * Whatever he has under way goes, and he stands in his own form, with his own health, where he is: his attacks
   * are switched off (simulator policy 37) or a phase chip starts another phase (38). What the player caused stays.
   */
  private standDown(boss: NpcActor, ctx: EncounterContext): void {
    if (this.isShielded()) boss.vitals = { hp: Math.max(1, this.realHp), maxHp: this.config.hitpoints };
    this.clearPhases();
    this.dropHitsOnPlayer(ctx, () => true);
    this.retireEarth(ctx, DOOM_CLIPS.earthDeath, 0);
    this.removeEarthenShield(ctx);
    // A shield he has had comes again as after a volley, two attacks into his turns.
    this.shieldCycleDue = this.shieldUsed;
    this.attacksAfterShockwave = 0;
    // The wait his last attack left goes with it.
    this.nextAttackTick = ctx.tick;
    delete boss.attackBlockedUntilTick;
    this.standUp(boss, ctx);
    this.guardShield(boss);
  }

  /** Takes him out of whatever phase he is in, with nothing under way and nothing kept from it. */
  private clearPhases(): void {
    this.dropUnderWay();
    this.phase = 'normal';
    this.shieldBroken = false;
    this.shieldBreakTick = null;
    this.shieldEnd = null;
    this.nextShieldLarvaTick = null;
    this.grace = null;
    this.shakes = [];
    this.afterPunish = false;
    this.rockOwed = false;
  }

  /** What he has under way when he dies or his attacks are switched off, all but what the player made of it. */
  private dropUnderWay(): void {
    this.charge = null;
    this.lateRocks.push(...this.rockThrows.filter((rock) => rock.marked === null));
    this.rockThrows = [];
    this.pendingRockAttacks = [];
    this.shockwaveTicks = [];
    this.debris = [];
    this.hazards = this.hazards.filter((hazard) => hazard.kind === 'blast' || hazard.kind === 'blastDoom');
    this.burrow = null;
    this.shieldDueTick = null;
    this.earthSeenTick = null;
    this.earthPending = false;
    this.pendingEarthenShield = null;
  }

  /** Takes his hits on the player that `drop` picks out of the player's queue: they land nothing. */
  private dropHitsOnPlayer(
    { world }: Pick<EncounterContext, 'world'>,
    drop: (hit: { readonly impactTick: number }) => boolean,
  ): void {
    const playerId = world.getPlayer()?.id;
    for (let index = world.pendingHits.length - 1; index >= 0; index--) {
      const hit = world.pendingHits[index];
      if (hit && hit.sourceId === this.bossId && hit.targetId === playerId && drop(hit))
        world.pendingHits.splice(index, 1);
    }
  }

  prepareNpcBand(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): void {
    const player = ctx.world.getPlayer();
    const boss = ctx.world.getNpc(this.bossId);
    // Before any hit of this tick lands on him (his health may have been set between ticks, by the practice tool).
    if (boss?.alive) this.guardShield(boss);

    if ((this.stage === 'cleared' || this.stage === 'complete') && this.killTick !== null) {
      if (this.holeTile === null && ctx.tick >= this.killTick + DOOM_HOLE_AFTER_KILL_TICKS) {
        this.holeTile = boss ? ([...boss.position] as Coordinate) : doomSpawnTile();
      }
      if (boss && ctx.tick >= this.killTick + DOOM_REMOVE_AFTER_KILL_TICKS) ctx.despawnNpc(this.bossId);
    }

    // J-2025-08-06: special attack energy does not regenerate while the Doom is not present. W-S: the
    // first restore of the next delve always takes the full interval.
    if (player && this.stage !== 'fight') {
      const interval = player.specialAttack.lightbearerEquipped ? 25 : 50;
      if (player.specialAttack.regenTickCounter !== interval + 1) {
        player.specialAttack = { ...player.specialAttack, regenTickCounter: interval + 1 };
      }
    }

    // RSP: "Delve level: 8" in red the tick after the landing, four ticks before he appears at the soonest (117
    // of 182 delves). A run's first tick is the one after that, so it is sent on it (policy 2).
    if (this.stage === 'arrival' && !this.delveAnnounced) {
      this.delveAnnounced = true;
      message(ctx, `Delve level: ${DOOM_DELVE}`, DOOM_RED);
    }

    this.advanceRetiringEarth(ctx);
    // RSP: a rock thrown before his death still splits, its debris falling with its graphics (16 of 16), but no
    // rock forms and no attack comes from it.
    for (const rock of this.lateRocks) if (ctx.tick >= rock.shatterTick) this.shatterRock(rock, ctx, true);
    this.lateRocks = this.lateRocks.filter((rock) => ctx.tick < rock.shatterTick);

    if (this.stage !== 'fight' || !boss?.alive) return;
    this.debris = this.debris.filter((mark) => mark.landTick >= ctx.tick);

    // A thrown rock shatters: prayers off, and the tiles under and around the player are marked.
    for (const rock of this.rockThrows) {
      if (rock.marked === null && ctx.tick >= rock.shatterTick) this.shatterRock(rock, ctx);
    }
    this.rockThrows = this.rockThrows.filter((rock) => rock.landTick >= ctx.tick);

    // The shield comes up two ticks after the attack turn that triggered it.
    if (this.shieldDueTick !== null && ctx.tick >= this.shieldDueTick) this.startShield(boss, ctx);
    // Broken by a larva's blast this tick; a hit of the player's lands later, in his turn (`bossTurn`).
    if (this.phase === 'shield' && this.shieldBroken) this.endShield(boss, ctx, false);
    else this.advanceBurrowing(boss, ctx);

    if (this.charge && ctx.tick >= this.charge.fireTick) this.fireBeam(boss, ctx);
    this.chargeVisuals(ctx);

    // A shockwave lands on the tick he slams (BL-A, BL-B; RSP-1164). It is judged in `completeNpcBand`
    // against where the player stood as the tick began and where the earthen shield stood as his turn
    // came, before the shield's own step: he acts first.
    const shield = this.earthenShield ? ctx.world.getNpc(this.earthenShield.id) : undefined;
    this.shieldAtBandStart = shield ? ([...shield.position] as Coordinate) : null;
    if (this.shockwaveTicks.length > 0 && ctx.tick >= this.shockwaveTicks[0]) {
      this.shockwaveTicks.shift();
      this.waveDue = true;
      this.noteAttack('shockwave', null, ctx.tick, ctx.tick);
      // RSP-1164: the ground thrown up across his reach except on the rocks and the earthen shield (6 of 6
      // waves), and the camera shaking until the next wave. His slam for it began two ticks ago.
      const cover = this.shieldAtBandStart;
      const sheltered = (x: number, y: number) => cover !== null && underEarthenShield(cover, [x, y]);
      this.throwUpGround(ctx, this.centreOf(boss), (x, y) => !this.rocks.has(tileKey(x, y)) && !sheltered(x, y));
      this.shake(ctx.tick, this.shockwaveTicks.length === 0 ? DOOM_SHAKE.lastWaveTicks : DOOM_SHAKE.waveTicks);
      // RSP-1164: as the last wave lands he returns to his idle (2 of 2 volleys).
      if (this.shockwaveTicks.length === 0) this.cue(ctx, DOOM_CLIPS.slamReturn);
    }
    this.shockwaveClips(ctx);
  }

  /**
   * His clips ahead of the waves (`DOOM_SHOCKWAVE_CLIP_LEAD_TICKS`): the charge and its loop before the first, and
   * the slam with its spotanim two ticks before each, which for every wave but the first is the tick the wave
   * before it lands.
   */
  private shockwaveClips(ctx: EncounterContext): void {
    const next = this.shockwaveTicks[0];
    if (next === undefined) return;
    const lead = next - ctx.tick;
    const first = this.earthSeenTick !== null && next === this.earthSeenTick + DOOM_SHOCKWAVE_AFTER_EARTH_TICKS;
    if (lead === DOOM_SHOCKWAVE_CLIP_LEAD_TICKS.slam) this.cue(ctx, DOOM_CLIPS.slam, DOOM_SPOTANIMS.areaSlamBoss);
    else if (first && lead === DOOM_SHOCKWAVE_CLIP_LEAD_TICKS.charge) this.cue(ctx, DOOM_CLIPS.earth);
    else if (first && lead === DOOM_SHOCKWAVE_CLIP_LEAD_TICKS.loop) this.cue(ctx, DOOM_CLIPS.earthLoop);
  }

  moveNpc(actor: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    if (actor.id === this.bossId) return this.moveBurrowed(actor, ctx);
    const boss = ctx.world.getNpc(this.bossId);
    const larva = doomLarvaState(actor);
    if (larva) {
      // No bind holds a larva (simulator policy 29), and one whose time is up takes no last step.
      this.shedBind(actor);
      if (!boss || !actor.alive || ctx.tick < larva.moveFromTick || this.larvaSpent(actor, ctx.tick)) return [];
      // One tile every two ticks (BL-A, BL-B), sent as a crawl, so the client draws the step over both
      // ticks (RSP: all 2,657 larva steps in the six captures are crawls).
      if ((ctx.tick - larva.moveFromTick) % DOOM_LARVA_TICKS_PER_TILE !== 0) return [];
      // J-2025-08-08: a larva stays where it is while a hit that will kill it is on its way.
      if (this.killingHitIncoming(actor, ctx.world)) return [];
      const step = this.larvaStep(actor.position, this.centreOf(boss), actor.size);
      return step ? [{ npcId: actor.id, path: [step], movementSpeed: 'crawl' }] : [];
    }
    if (isDoomEarthenShield(actor) && this.earthenShield?.id === actor.id) {
      const shield = this.earthenShield;
      // W-E; RSP-1164: one tile a tick from delve 3, starting the tick after it rises.
      if (ctx.tick === shield.spawnTick) return [];
      // W-E: diagonal steps first, then straight to its destination.
      const centre: Coordinate = [actor.position[0] + 1, actor.position[1] + 1];
      const dx = sign(shield.destination[0] - centre[0]);
      const dy = sign(shield.destination[1] - centre[1]);
      if (dx === 0 && dy === 0) return [];
      return [{ npcId: actor.id, path: [[actor.position[0] + dx, actor.position[1] + dy]] }];
    }
    return [];
  }

  /**
   * A larva's next tile: the first of the route the game's own path search finds from its tile to his centre,
   * around the rocks, for a footprint of its size. RSP: every one of the 1,973 steps larvae took while he stood
   * still is that search's (breadth first; west, east, south, north, then the diagonals), the giants' as 2 by 2.
   * In open ground that is straight along the longer way until the two are level and then diagonally, so a larva
   * comes in at a corner; "diagonally first" fits 1,016 of the 2,657 steps recorded. Null where no route leads
   * there: the larva waits.
   */
  private larvaStep(from: Coordinate, centre: Coordinate, size: number): Coordinate | null {
    const route = findNpcExactTileRoute({
      source: from,
      destination: centre,
      size,
      canOccupy: ([x, y], width) => {
        for (let dx = 0; dx < width; dx++)
          for (let dy = 0; dy < width; dy++) if (!this.isOpen(x + dx, y + dy)) return false;
        return true;
      },
      // A one-tile diagonal step needs both of its straight halves open; a larger footprint only the tiles it
      // newly covers, which `canOccupy` has checked.
      canStep: ([x, y], [nx, ny], width) =>
        width > 1 || x === nx || y === ny || (this.isOpen(nx, y) && this.isOpen(x, ny)),
    });
    return route.kind === 'exact' ? (route.steps[0] ?? null) : null;
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EncounterTickResult {
    if (actor.id === this.bossId) return this.bossTurn(actor, ctx);
    const larva = doomLarvaState(actor);
    if (larva && actor.alive) {
      // Its time up, a larva is simply removed: no blast, no heal (`DOOM_LARVA_LIFETIME_TICKS`).
      if (this.larvaSpent(actor, ctx.tick)) ctx.despawnNpc(actor.id);
      else this.larvaTurn(actor, larva, ctx);
    }
    if (isDoomEarthenShield(actor) && this.earthenShield?.id === actor.id) {
      // J-2025-08-06: the shield's centre tile clears the acid in its path.
      const centre: Coordinate = [actor.position[0] + 1, actor.position[1] + 1];
      this.acid.delete(tileKey(centre[0], centre[1]));
      // It stays the tick after it arrives and goes on the next (RSP-1164).
      const arrived =
        centre[0] === this.earthenShield.destination[0] && centre[1] === this.earthenShield.destination[1];
      if (arrived && this.earthenShield.arrivedTick === null) this.earthenShield.arrivedTick = ctx.tick;
      const { arrivedTick } = this.earthenShield;
      if (arrivedTick !== null && ctx.tick >= arrivedTick + DOOM_EARTHEN_SHIELD_LINGER_TICKS) {
        this.removeEarthenShield(ctx);
      } else {
        // Its cover (`earthCoverTick`): judged on each of its turns but the one it goes on, from where the player
        // stood as the tick began and where it stood before its step.
        const cover = this.shieldAtBandStart;
        if (cover && underEarthenShield(cover, ctx.playerPos)) this.earthCoverTick = ctx.tick;
        // RSP-1164: its death clip on its last tick (2 of 2), whether it arrived or the last wave is next.
        const goesNext =
          (arrivedTick !== null && ctx.tick + 1 >= arrivedTick + DOOM_EARTHEN_SHIELD_LINGER_TICKS) ||
          (this.shockwaveTicks.length === 1 && this.shockwaveTicks[0] === ctx.tick + 1);
        if (goesNext && !this.earthenShield.dying) {
          this.earthenShield.dying = true;
          emitEncounterVisual(ctx.tickEvents, {
            animations: [{ actorId: actor.id, clipId: DOOM_CLIPS.shieldDeath, delayCycles: 0 }],
            projectiles: [],
            graphics: [],
          });
        }
      }
    }
    return { environmentalDamages: [] };
  }

  completeNpcBand(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    // The hits his turns dealt this tick (the Car Slam, a trample, a larva reaching him), on this tick.
    // The grace spares the player what W-S lists: "exploding larvae, acid blood and the beam cannon". A larva
    // reaching him is not among them, and hits through it (RSP: after his beam, 7 of 7 ticks with a leak
    // between the burrow clip and his burrowed form hit the player).
    const damages: EnvironmentalDamage[] = this.isInGrace(ctx.tick)
      ? this.bandDamages.filter((damage) => damage.source === DOOM_LEAK_SOURCE)
      : this.bandDamages;
    this.bandDamages = [];
    this.holdFire(ctx);
    // Nor do his orbs and the rocks' that fall due in it: they are spent, and land nothing.
    if (this.isInGrace(ctx.tick)) this.dropHitsOnPlayer(ctx, (hit) => hit.impactTick <= ctx.tick);
    if (this.waveDue) {
      this.waveDue = false;
      // The shield's cover holds through the tick after the one it was given on (`earthCoverTick`).
      const covered =
        this.earthCoverTick !== null && ctx.tick - this.earthCoverTick <= DOOM_EARTHEN_SHIELD_COVER_LASTS_TICKS;
      if (!covered) {
        damages.push({
          baseDamage: [DOOM_SHOCKWAVE_MIN_HIT, DOOM_SHOCKWAVE_MAX_HIT],
          attackType: 'typeless',
          source: 'DoomShockwave',
        });
      }
      // BL-A, BL-B: the earth and the earthen shield are gone on the tick of the last wave.
      if (this.shockwaveTicks.length === 0) this.endShockwaves(ctx);
    }
    const player = ctx.world.getPlayer();
    if (this.stage === 'arrival' && this.bossSpawnTick !== null && ctx.tick >= this.bossSpawnTick && player?.alive) {
      // Added after the tick's NPC turns: visible and targetable on T0, his first turn on T0 + 1.
      ctx.spawnNpc(
        createDoom({
          id: this.bossId,
          position: doomSpawnTile(),
          hitpoints: this.config.hitpoints,
          spawnTick: ctx.tick,
          targetId: player.id,
        }),
      );
      this.bossSpawnTick = ctx.tick;
      this.nextAttackTick = ctx.tick + DOOM_FIRST_ATTACK_DELAY_TICKS;
      this.stage = 'fight';
      // The volley's own start brings him up with this clip (`emerge`), unless his attacks are off and none starts.
      if (this.startAt.phase !== 'shockwaves' || !this.attacksEnabled)
        this.cue(ctx, DOOM_CLIPS.emerge, DOOM_SPOTANIMS.emerge);
      const doom = ctx.world.getNpc(this.bossId);
      if (doom && this.startAt.phase !== 'opening') this.startPhase(doom, this.startAt, ctx);
    }
    const boss = ctx.world.getNpc(this.bossId);
    if (
      boss?.alive &&
      this.stage === 'fight' &&
      this.earthPending &&
      this.earthSeenTick !== null &&
      ctx.tick >= this.earthSeenTick
    ) {
      this.spawnVolatileEarth(boss, ctx);
    }
    if (this.pendingEarthenShield && this.stage === 'fight' && boss?.alive) {
      const { at, destination } = this.pendingEarthenShield;
      this.pendingEarthenShield = null;
      const id = `doom-earthen-shield-${ctx.tick}`;
      ctx.spawnNpc(createDoomEarthenShield({ id, position: [at[0] - 1, at[1] - 1], spawnTick: ctx.tick }));
      this.earthenShield = { id, destination, spawnTick: ctx.tick, arrivedTick: null };
      // The rest of the volatile earth went untargetable with the second node (`onNpcDefeated`).
      this.retireEarth(ctx, DOOM_CLIPS.earthDeath, 1);
    }
    return damages;
  }

  processPostTick(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    if (this.orbLandings.tick === ctx.tick) {
      for (const style of this.orbLandings.sounding) ctx.tickEvents.emit({ type: DOOM_ORB_IMPACT_EVENT, style });
      this.orbLandings.sounding = [];
    }
    // His charge bar (head bar 81): empty as the charge starts, full on the tick it fires, gone when it ends
    // (RSP: 390, 510 and 600 cycles for the melee, shield and burrowed charges, restarted with each restart).
    const boss = ctx.world.getNpc(this.bossId);
    if (boss) {
      const charge = this.charge;
      if (charge && this.stage === 'fight' && ctx.tick >= charge.startTick)
        boss.chargeBar = { startTick: charge.startTick, endTick: charge.fireTick };
      else delete boss.chargeBar;
      // RSP: protection from magic and missiles over him through the melee charge (head icon frame 6, sent
      // with the charge's bar, 35 of 35), gone with the charge.
      if (this.stage === 'fight' && this.isMeleeCharging(ctx.tick)) boss.headIcon = 6;
      else delete boss.headIcon;
      // The game's health overlay: "Doom of Mokhaiotl (Level 8)" whatever his form (J-2025-08-06: "The current
      // delve level now appears in the Doom's health overlay"), its bar teal while the shield is up (recordings).
      boss.hudName = `Doom of Mokhaiotl (Level ${DOOM_DELVE})`;
      if (this.isShielded()) boss.hudShieldBar = true;
      else delete boss.hudShieldBar;
    }
    return [];
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    const actor = ctx.world.getNpc(defeat.npcId);
    if (defeat.npcId === this.bossId) {
      this.onBossKilled(defeat.tick, ctx, ownership);
      return;
    }
    if (!actor) return;
    const larva = doomLarvaState(actor);
    if (larva) {
      this.explodeLarva(actor, larva.giant, defeat.tick);
      return;
    }
    if (isDoomVolatileEarth(actor)) {
      // A node destroyed by a hit that was never launched at it as an attack still counts as attacked.
      this.noteEarthAttacked(actor.position);
      // The earthen shield rises the tick after a node is destroyed, once the player has attacked two: on the
      // second attacked, walking to the first (W-E: "spawn at the location of the second volatile earth hit and
      // move towards the first"). With the second attacked before the first is destroyed it does not wait for
      // the second hit: RSP-1164 and RSP-3285, the shield the tick after the first node's hit, on the node the
      // second attack was still flying at (2 of 2); BL, on the second node attacked in 18 of 18, the tick after
      // the first hit in the 3 where the second was already attacked, and the tick after the second node's hit
      // in 12 of the other 15. A defeat is told after the player's turn, so an attack launched on the tick the
      // first hit lands counts (RSP-3285). A node counts once, however many hits it takes (J-2026-05-06).
      const [first, second] = this.earthAttacked;
      // None once the last wave has landed or he is dead (simulator policy 32).
      const volley = this.stage === 'fight' && this.earthSeenTick !== null;
      if (volley && first && second && !this.earthenShield && !this.pendingEarthenShield) {
        this.pendingEarthenShield = { at: second, destination: first };
        // J-2025-09-03; RSP-3285: the rest lose their Attack option at once, and die the tick after the shield
        // rises (a tick from now), going two ticks after that. A shot already flying at the second node lands.
        this.retireEarth(ctx, DOOM_CLIPS.earthDeath, 2);
      }
    }
  }

  private noteEarthAttacked(tile: Readonly<Coordinate>): void {
    if (this.earthAttacked.some(([x, y]) => x === tile[0] && y === tile[1])) return;
    this.earthAttacked.push([tile[0], tile[1]]);
  }

  // --- The Doom's turn -----------------------------------------------------------------------------

  private bossTurn(boss: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const none: EncounterTickResult = { environmentalDamages: [] };
    const player = ctx.world.getPlayer();
    if (this.stage !== 'fight' || !boss.alive || !player?.alive) return none;
    // The engine turns a standing NPC to its target before its turn; while he holds an angle (`turnTo`), the
    // facing published with it keeps to that angle.
    if (boss.actionFacing !== undefined) boss.facing = boss.actionFacing;
    const attacks: NpcAttackRequest[] = [];

    // A rock's own projectiles leave it as it lands.
    const due = this.pendingRockAttacks.filter((attack) => attack.tick <= ctx.tick);
    this.pendingRockAttacks = this.pendingRockAttacks.filter((attack) => attack.tick > ctx.tick);
    for (const { style, impactDelay, source } of due) {
      const attack = this.projectileAttack(boss, player, style, this.config.standardMaxHit, impactDelay);
      if (attack) attacks.push(attack);
      this.logAttack('rock-projectile', style, ctx.tick, ctx.tick + impactDelay);
      // RSP: flat at 100 from its debris tile, landing as it hits (end times 30, 60 and 90 on delve 8).
      emitEncounterVisual(ctx.tickEvents, {
        animations: [],
        projectiles: [
          {
            spotAnimId: this.projectileSpotAnim(style),
            sourcePosition: [source[0] + 0.5, source[1] + 0.5],
            target: actorVisualTarget(player),
            startDelayCycles: DOOM_FLAT_PROJECTILE.startCycles,
            endDelayCycles: impactDelay * 30,
            slope: DOOM_FLAT_PROJECTILE.slope,
            startOffset: DOOM_FLAT_PROJECTILE.startOffset,
            startHeight: DOOM_FLAT_PROJECTILE.startHeight,
            endHeight: DOOM_FLAT_PROJECTILE.endHeight,
          },
        ],
        graphics: [],
      });
    }

    // A hit that has just broken the shield, landing as his turn began, ends it now: he starts to burrow this tick.
    if (this.phase === 'shield' && this.shieldBroken) this.endShield(boss, ctx, false);
    if (this.phase === 'shield') this.shieldTurn(boss, ctx);
    else if (this.phase === 'burrow') attacks.push(...this.burrowTurn(boss, player, ctx));
    else if (this.attacksEnabled) attacks.push(...this.normalTurn(boss, player, ctx));
    boss.combat.nextActionTick = this.nextAttackTick;
    boss.combat.attackSpeed = this.config.attackSpeed;
    return attacks.length > 0 ? { environmentalDamages: [], npcAttacks: attacks } : none;
  }

  private normalTurn(boss: NpcActor, player: PlayerActor, ctx: EncounterContext): NpcAttackRequest[] {
    // Charging, mid-volley or before his turn: nothing new starts.
    if (this.charge || this.shieldDueTick !== null || ctx.tick < this.nextAttackTick) return [];
    // BL: no attack starts in the six ticks before the first wave (16 of 16 delve 8 volleys:
    // an attack 10 ticks before it, never one 6 before). Simulator policy 14 for the ticks between.
    // The last wave's own tick too: it has left the queue, and he attacks the tick after it (BL-A).
    if (this.waveDue) return [];
    if (this.shockwaveTicks.length > 0 && this.shockwaveTicks[0] - ctx.tick <= DOOM_QUIET_BEFORE_WAVES_TICKS) return [];
    const speed = this.config.attackSpeed;
    this.face(boss, player);

    // The demonic shield: at or under 75% after two attacks (W-S), on his attack timer (J-2025-08-08),
    // and from delve 5 two attacks after each shockwave volley.
    const hpTrigger = !this.shieldUsed && boss.vitals.hp <= Math.floor(boss.vitals.maxHp * DOOM_SHIELD_HP_FRACTION);
    const cycleTrigger = this.shieldCycleDue && this.attacksAfterShockwave >= 2;
    if (this.attacksMade >= DOOM_SHIELD_MIN_ATTACKS && (hpTrigger || cycleTrigger) && this.earthSeenTick === null) {
      this.shieldUsed = true;
      this.shieldCycleDue = false;
      this.shieldDueTick = ctx.tick + DOOM_SHIELD_TRANSITION_TICKS;
      this.nextAttackTick = ctx.tick + speed;
      // RSP: the charge clip on this turn, two ticks before his shielded form (41 of 41).
      this.cue(ctx, DOOM_CLIPS.charge);
      return [];
    }

    this.attacksMade += 1;
    this.turnsSinceLarva += 1;
    if (this.shieldCycleDue) this.attacksAfterShockwave += 1;
    const afterPunish = this.afterPunish;
    this.afterPunish = false;
    this.maybeSpawnLarva(boss, player, ctx);

    // W-S: beside him, the tongue: up to 40, halved by Protect from Melee.
    if (this.isBeside(boss, player.position)) {
      this.nextAttackTick = ctx.tick + speed;
      this.lastTurnWasRock = false;
      const attack = resolveAttackRequest({
        attacker: boss,
        target: player,
        random: this.random,
        plan: {
          formulaStyle: 'melee_crush',
          damageType: 'melee',
          attackKind: 'melee_crush',
          impactDelayTicks: 0,
          maxHit: DOOM_TONGUE_MAX_HIT,
          alwaysHits: true,
          sourceDeathPolicy: 'cancel-before-impact',
        },
      });
      if (!attack) throw new TypeError('Missing Doom formula stats');
      this.noteAttack('tongue', 'melee', ctx.tick, ctx.tick);
      this.cue(ctx, DOOM_CLIPS.melee);
      return [{ ...attack, prayerReduction: { type: 'reduce', value: 0.5 } }];
    }

    // Rock Throw (policy 3, from the delve 8 recordings outside the shockwave windows): after a standard attack
    // half his turns are Rock Throws (44 of 85), after a Rock Throw about one in eleven (4 of 45; J-2025-08-06:
    // "less likely to be used in succession"). Before a volley one is owed, and forced on his last turn.
    const beforeShockwave = this.earthSeenTick !== null;
    const firstWave = this.shockwaveTicks[0];
    const lastTurnBeforeWaves =
      firstWave !== undefined && firstWave - (ctx.tick + speed) <= DOOM_QUIET_BEFORE_WAVES_TICKS;
    const forced = this.rockOwed && lastTurnBeforeWaves;
    const rockChance = this.lastTurnWasRock ? DOOM_ROCK_AFTER_ROCK_CHANCE : DOOM_ROCK_CHANCE;
    if (forced || this.random() < rockChance) {
      this.rockOwed = false;
      this.lastTurnWasRock = true;
      // W-S: a melee charge never comes with the Rock Throw before a shockwave volley.
      this.throwRocks(boss, player, ctx, !beforeShockwave);
      // A Rock Throw takes two attack turns, three on delve 8 (BL-A, BL-B, BL-F; see rockThrowTurns).
      this.nextAttackTick = ctx.tick + this.config.rockThrowTurns * speed;
      return [];
    }

    // W-S: the melee-style projectile joins the pool from delve 2.
    const rolled = this.drawStyle();
    // J-2025-08-20: after a melee punish his standard attack takes the style of a rock projectile landing on its
    // tick, "ensuring that two styles will never overlap".
    const style = (afterPunish ? this.rockStyleLandingAt(ctx.tick + this.config.standardFlightTicks) : null) ?? rolled;
    this.nextAttackTick = ctx.tick + speed;
    this.lastTurnWasRock = false;
    const attack = this.projectileAttack(
      boss,
      player,
      style,
      this.config.standardMaxHit,
      this.config.standardFlightTicks,
    );
    this.noteAttack('standard', style, ctx.tick, ctx.tick + this.config.standardFlightTicks);
    ctx.tickEvents.emit({ type: DOOM_ORB_EVENT, style, delayCycles: DOOM_STANDARD_PROJECTILE.startCycles });
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: this.bossId, clipId: DOOM_CLIPS.standard, delayCycles: 0 }],
      projectiles: [
        {
          spotAnimId: this.projectileSpotAnim(style),
          sourcePosition: this.centrePoint(boss),
          target: actorVisualTarget(player),
          startDelayCycles: DOOM_STANDARD_PROJECTILE.startCycles,
          endDelayCycles: this.config.standardFlightTicks * 30 - 5,
          slope: DOOM_STANDARD_PROJECTILE.slope,
          startOffset: DOOM_STANDARD_PROJECTILE.startOffset,
          startHeight: DOOM_STANDARD_PROJECTILE.startHeight,
          endHeight: DOOM_STANDARD_PROJECTILE.endHeight,
        },
      ],
      graphics: [],
    });
    return attack ? [attack] : [];
  }

  /** The style of a rock projectile that lands on `tick`, if one does. */
  private rockStyleLandingAt(tick: number): Exclude<DoomAttackStyle, 'melee'> | null {
    for (const pending of this.pendingRockAttacks)
      if (pending.tick + pending.impactDelay === tick) return pending.style;
    for (const rock of this.rockThrows) {
      const index = rock.marked === null ? rock.impactTicks.indexOf(tick) : -1;
      if (index >= 0) return rockProjectileStyle(rock, index);
    }
    return null;
  }

  private drawStyle(): DoomAttackStyle {
    return STYLES[Math.floor(this.random() * STYLES.length)] ?? 'range';
  }

  private projectileSpotAnim(style: DoomAttackStyle): number {
    return style === 'range'
      ? DOOM_SPOTANIMS.projectileRange
      : style === 'magic'
        ? DOOM_SPOTANIMS.projectileMagic
        : DOOM_SPOTANIMS.projectileMelee;
  }

  /** One of his projectiles: it never misses, and its prayer is checked as it lands (W-S). */
  private projectileAttack(
    boss: NpcActor,
    player: PlayerActor,
    style: DoomAttackStyle,
    maxHit: number,
    impactDelayTicks: number,
  ): NpcAttackRequest | null {
    const plan: AttackPlan =
      style === 'range'
        ? {
            formulaStyle: 'ranged',
            damageType: 'range',
            attackKind: 'range_arrow',
            impactDelayTicks,
            maxHit,
            alwaysHits: true,
            prayerCheckAt: 'impact',
            sourceDeathPolicy: 'cancel-before-impact',
          }
        : style === 'magic'
          ? {
              formulaStyle: 'magic',
              damageType: 'magic',
              attackKind: 'magic_fire',
              impactDelayTicks,
              maxHit,
              alwaysHits: true,
              prayerCheckAt: 'impact',
              sourceDeathPolicy: 'cancel-before-impact',
            }
          : {
              formulaStyle: 'melee_crush',
              damageType: 'melee',
              attackKind: 'melee_crush',
              impactDelayTicks,
              maxHit,
              alwaysHits: true,
              prayerCheckAt: 'impact',
              sourceDeathPolicy: 'cancel-before-impact',
            };
    return resolveAttackRequest({ attacker: boss, target: player, random: this.random, plan });
  }

  /** The Rock Throw, with its melee charge where one follows (W-S: never before a shockwave). */
  private throwRocks(boss: NpcActor, player: PlayerActor, ctx: EncounterContext, mayCharge: boolean): void {
    const style: Exclude<DoomAttackStyle, 'melee'> = this.random() < 0.5 ? 'range' : 'magic';
    const { config } = this;
    // RSP (10 delve 8 throws): both rocks are launched as he throws, at one tile about halfway from his centre
    // to the player, where they split six and nine ticks on (the tile is within a step of halfway in each).
    const centre = this.centreOf(boss);
    const half = (from: number, to: number) => from + Math.sign(to - from) * Math.round(Math.abs(to - from) / 2);
    const splitTile: Coordinate = [half(centre[0], player.position[0]), half(centre[1], player.position[1])];
    for (let index = 0; index < config.rocksPerThrow; index++) {
      const throwTick = ctx.tick + index * DOOM_SECOND_ROCK_DELAY_TICKS;
      this.rockThrows.push({
        style,
        shatterTick: throwTick + config.rockPrayerOffTicks,
        landTick: throwTick + config.rockLandTicks,
        impactTicks: config.rockProjectileImpactTicks.map((ticks) => throwTick + ticks),
        splitTile,
        marked: null,
      });
    }
    this.noteAttack('rock', style, ctx.tick, ctx.tick + config.rockLandTicks);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: this.bossId, clipId: DOOM_CLIPS.rock, delayCycles: 0 }],
      projectiles: Array.from({ length: config.rocksPerThrow }, (_, index) => ({
        spotAnimId: style === 'range' ? DOOM_SPOTANIMS.rockLaunchRange : DOOM_SPOTANIMS.rockLaunchMagic,
        sourcePosition: this.centrePoint(boss),
        target: { kind: 'tile' as const, position: splitTile },
        startDelayCycles: DOOM_ROCK_LAUNCH_PROJECTILE.startCycles,
        endDelayCycles: (config.rockPrayerOffTicks + index * DOOM_SECOND_ROCK_DELAY_TICKS) * 30,
        slope: DOOM_ROCK_LAUNCH_PROJECTILE.slope,
        startOffset: DOOM_ROCK_LAUNCH_PROJECTILE.startOffset,
        startHeight: DOOM_ROCK_LAUNCH_PROJECTILE.startHeight,
        endHeight: DOOM_ROCK_LAUNCH_PROJECTILE.endHeight,
      })),
      graphics: [],
    });
    // W-S: a melee charge comes only with a Rock Throw, and not with every one. Simulator policy 3: half of them.
    if (mayCharge && this.random() < 0.5) {
      const startTick = ctx.tick + DOOM_CHARGE_AFTER_THROW_TICKS;
      this.charge = { kind: 'melee', startTick, fireTick: startTick + DOOM_MELEE_CHARGE_TICKS };
    }
  }

  /** `harmless`: one of the `lateRocks`: the same graphics, but no prayers off, debris hit or rock. */
  private shatterRock(rock: RockThrow, ctx: EncounterContext, harmless = false): void {
    const solid: Coordinate = [...ctx.playerPos];
    if (!harmless) {
      // W-S: the shattering rock switches protection prayers off.
      ctx.setProtectionPrayer?.(null);
      this.prayersDisabledTick = ctx.tick;
    }
    const earlier = this.rockThrows
      .filter((other) => other !== rock && other.marked !== null)
      .flatMap((other) => other.marked ?? []);
    const taken = new Set(earlier.map(([x, y]) => tileKey(x, y)));
    const field: Coordinate[] = [];
    for (let dx = -DOOM_DEBRIS_RADIUS; dx <= DOOM_DEBRIS_RADIUS; dx++) {
      for (let dy = -DOOM_DEBRIS_RADIUS; dy <= DOOM_DEBRIS_RADIUS; dy++) {
        if (dx !== 0 || dy !== 0) field.push([solid[0] + dx, solid[1] + dy]);
      }
    }
    const marked: Coordinate[] = taken.has(tileKey(solid[0], solid[1])) ? [] : [solid];
    const [fewest, most] = DOOM_DEBRIS_PICKS;
    const picks = fewest + Math.floor(this.random() * (most - fewest + 1));
    for (let count = 0; count < picks && field.length > 0; count++) {
      const tile = field.splice(Math.floor(this.random() * field.length), 1)[0] as Coordinate;
      // A pick off the floor or under a standing rock is dropped, and so is one the throw's other rock marked
      // (W-S: the two rocks never mark the same tile), which leaves the second rock fewer (RSP).
      if (this.isOpen(tile[0], tile[1]) && !taken.has(tileKey(tile[0], tile[1]))) marked.push(tile);
    }
    rock.marked = marked;
    const hasSolid = marked[0] === solid;
    if (!harmless) {
      this.debris.push(...marked.map((tile) => ({ tile, landTick: rock.landTick })));
      this.hazards.push({ kind: 'debris', tick: rock.landTick, tiles: marked, solid: hasSolid ? solid : null });
    }
    // Each of its projectiles leaves a different one of its debris tiles, never the solid rock's (RSP: 15 of 15).
    const sources = marked.filter((tile) => tile !== solid);
    if (!harmless)
      rock.impactTicks.forEach((impactTick, index) => {
        const [source] = sources.splice(Math.floor(this.visualRandom() * sources.length), 1);
        this.pendingRockAttacks.push({
          tick: rock.landTick,
          style: rockProjectileStyle(rock, index),
          impactDelay: Math.max(1, impactTick - rock.landTick),
          source: source ?? solid,
        });
      });
    // RSP: the split up in the air, a shadow on each marked tile, and the debris falling from the split onto each
    // of them, its impact graphic timed to its landing.
    const split = rock.splitTile;
    const landing = (tile: Coordinate) =>
      DOOM_DEBRIS_PROJECTILE.baseCycles + DOOM_DEBRIS_PROJECTILE.cyclesPerTile * chebyshev(split, tile);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: marked.map((tile) => ({
        spotAnimId: this.pickVisual(DOOM_DEBRIS_SPOTANIMS),
        sourcePosition: [split[0] + 0.5, split[1] + 0.5] as Coordinate,
        target: { kind: 'tile' as const, position: [tile[0], tile[1]] as Coordinate },
        startDelayCycles: 0,
        endDelayCycles: landing(tile),
        slope: 0,
        startOffset: 0,
        startHeight: DOOM_DEBRIS_PROJECTILE.startHeight,
        endHeight: DOOM_DEBRIS_PROJECTILE.endHeight,
      })),
      graphics: [
        this.tileGraphic(
          rock.style === 'range' ? DOOM_SPOTANIMS.rockSplitRange : DOOM_SPOTANIMS.rockSplitMagic,
          split,
          0,
          DOOM_ROCK_SPLIT_HEIGHT,
        ),
        ...marked.map((tile) => this.tileGraphic(DOOM_SPOTANIMS.debrisShadow, tile)),
        ...marked.map((tile) => this.tileGraphic(DOOM_SPOTANIMS.rockImpact, tile, landing(tile))),
      ],
    });
  }

  private fireBeam(boss: NpcActor, ctx: EncounterContext): void {
    const charge = this.charge;
    if (!charge) return;
    this.hazards.push({ kind: 'beam', tick: ctx.tick + DOOM_BEAM_IMPACT_TICKS, damage: this.config.beamDamage });
    this.noteAttack('beam', null, ctx.tick, ctx.tick + DOOM_BEAM_IMPACT_TICKS);
    // RSP-3340: the fire clip, and the beam itself as five flat projectiles from his centre to the player.
    const player = ctx.world.getPlayer();
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: this.bossId, clipId: DOOM_CLIPS.beam, delayCycles: 0 }],
      projectiles: player
        ? DOOM_BEAM_SEGMENTS.map(({ part, start, end }) => ({
            spotAnimId:
              part === 'head'
                ? DOOM_SPOTANIMS.beamHead
                : part === 'middle'
                  ? DOOM_SPOTANIMS.beamMiddle
                  : DOOM_SPOTANIMS.beamEnd,
            sourcePosition: this.centrePoint(boss),
            target: actorVisualTarget(player),
            startDelayCycles: start,
            endDelayCycles: end,
            slope: DOOM_FLAT_PROJECTILE.slope,
            startOffset: DOOM_FLAT_PROJECTILE.startOffset,
            startHeight: DOOM_FLAT_PROJECTILE.startHeight,
            endHeight: DOOM_FLAT_PROJECTILE.endHeight,
          }))
        : [],
      graphics: [],
    });
    if (charge.kind === 'melee') {
      this.charge = null;
      this.nextAttackTick = ctx.tick + DOOM_AFTER_BEAM_ATTACK_TICKS;
    } else if (charge.kind === 'shield') {
      // W-S: a full charge ends the shield phase at once.
      this.endShield(boss, ctx, true);
    } else {
      this.charge = { kind: 'burrow', startTick: ctx.tick, fireTick: ctx.tick + DOOM_BURROW_CHARGE_TICKS };
    }
  }

  // --- Demonic shield ------------------------------------------------------------------------------

  private startShield(boss: NpcActor, ctx: EncounterContext): void {
    this.shieldDueTick = null;
    this.phase = 'shield';
    this.shieldBroken = false;
    this.realHp = boss.vitals.hp;
    setDoomForm(boss, DOOM_SHIELDED_NPC_ID);
    // The health bar and the hits are the shield's until it breaks (W-S: 500 shield health).
    boss.vitals = { hp: DOOM_SHIELD_HP, maxHp: DOOM_SHIELD_HP };
    this.guardShield(boss);
    this.charge = { kind: 'shield', startTick: ctx.tick, fireTick: ctx.tick + DOOM_SHIELD_CHARGE_TICKS };
    this.nextShieldLarvaTick = ctx.tick + DOOM_SHIELD_FIRST_LARVA_TICKS;
    this.shieldLarvaSide = this.shieldSide(
      boss,
      SHIELD_LARVA_SIDES[Math.floor(this.random() * SHIELD_LARVA_SIDES.length)] ?? [-1, 0],
    );
    this.shieldStartTick = ctx.tick;
  }

  /**
   * The side a shield phase's larvae drop on, turned to keep them on the floor. Where he stands at the arena's
   * centre every recorded phase drops them on its western half (BL 38, RSP 61). Off centre, as he is for a shield
   * after a burrow, 3 of the 6 recorded phases dropped them on his eastern side, each the mirror through him of
   * a western spot that would have been off the floor (BL). So a drawn side whose spot is off the floor is
   * taken through him to its opposite. In a corner neither may fit: then the first way round from the drawn
   * side that does (simulator policy 30).
   */
  private shieldSide(boss: NpcActor, drawn: Coordinate): Coordinate {
    const [cx, cy] = this.centreOf(boss);
    const fits = ([vx, vy]: Coordinate): boolean =>
      isDoomFloor(cx + vx * SHIELD_LARVA_SIDE_REACH, cy + vy * SHIELD_LARVA_SIDE_REACH);
    if (fits(drawn)) return drawn;
    const opposite: Coordinate = [-drawn[0], -drawn[1]];
    if (fits(opposite)) return opposite;
    const from = COMPASS_STEPS.findIndex(([vx, vy]) => vx === drawn[0] && vy === drawn[1]);
    for (let turn = 1; turn < COMPASS_STEPS.length; turn++) {
      const side = COMPASS_STEPS[(from + turn) % COMPASS_STEPS.length];
      if (side && fits(side)) return side;
    }
    return drawn;
  }

  /**
   * What a broken shield costs him (`DOOM_SHIELD_BREAK_HIT`): a hitsplat on his burrowed form and the sound of
   * his being struck, and no acid, since he is burrowed. Simulator policy 26: it never takes his last hitpoint.
   */
  private shieldBreakHit(damage: number, ctx: EncounterContext): void {
    const boss = ctx.world.getNpc(this.bossId);
    if (!boss?.alive || this.stage !== 'fight' || this.phase !== 'burrow') return;
    const dealt = Math.min(damage, damageableHitpoints(boss) - 1);
    if (dealt <= 0) return;
    if (!isHealthHeld(boss)) boss.vitals = { ...boss.vitals, hp: boss.vitals.hp - dealt };
    ctx.tickEvents.emit({ type: 'hitsplat_spawned', targetId: boss.id, amount: dealt, hitsplatType: 'damage' });
    this.struck(boss, ctx.tick, ctx);
  }

  private shieldTurn(boss: NpcActor, ctx: EncounterContext): void {
    if (!this.larvaeEnabled || this.nextShieldLarvaTick === null || ctx.tick < this.nextShieldLarvaTick) return;
    const [soonest, latest] = DOOM_SHIELD_LARVA_SPACING;
    this.nextShieldLarvaTick = ctx.tick + soonest + Math.floor(this.random() * (latest - soonest + 1));
    // W-S: they drop from one side and walk in. BL-A: 7 to 10 tiles from his centre.
    const [vx, vy] = this.shieldLarvaSide;
    const [cx, cy] = this.centreOf(boss);
    const distance = 8 + Math.floor(this.random() * 3);
    const lateral = Math.floor(this.random() * 5) - 2;
    // The spread runs across the line they walk in on. Brought back onto the floor, a tile never ends nearer
    // him than the recordings have one (`DOOM_SHIELD_LARVA_MIN_DISTANCE`): the side's own spot stands in.
    const clamped = this.clampToFloor([cx + vx * distance - vy * lateral, cy + vy * distance + vx * lateral]);
    const tile =
      chebyshev(clamped, [cx, cy]) >= DOOM_SHIELD_LARVA_MIN_DISTANCE
        ? clamped
        : this.clampToFloor([cx + vx * SHIELD_LARVA_SIDE_REACH, cy + vy * SHIELD_LARVA_SIDE_REACH]);
    this.spawnLarva(tile, this.drawStyle(), false, ctx);
  }

  private endShield(boss: NpcActor, ctx: EncounterContext, fired: boolean): void {
    // His own health comes back with his burrowed form (`advanceBurrowing`): until then the bar is the shield's.
    this.shieldEnd = fired ? 'fired' : 'broken';
    this.shieldBroken = false;
    this.nextShieldLarvaTick = null;
    this.charge = null;
    if (!fired) this.cue(ctx, DOOM_CLIPS.chargeCancel);
    // W-S: broken or fired, the shield gives way to the burrow from delve 5. He starts to burrow on the
    // tick the shield breaks, or two ticks after a full charge fires its beam, and is burrowed five ticks
    // after he starts (RSP-1164, -1168, -3285, -3340, -3342: 38 of 38, the burrow clip to the burrowed
    // form; 1 broken, the clip on the break tick; 36 fired, the clip two ticks after the fire clip;
    // BL-A, BL-B: the shield's health at zero to the burrowed form, 5, 2 of 2).
    const start = fired ? ctx.tick + DOOM_BURROW_AFTER_SHIELD_BEAM_TICKS : (this.shieldBreakTick ?? ctx.tick);
    if (!fired && this.shieldStartTick !== null) {
      const { afterTicks, base, ticksPerPoint, max } = DOOM_SHIELD_BREAK_HIT;
      const stood = Math.max(0, start - this.shieldStartTick);
      this.hazards.push({
        kind: 'shieldBreak',
        tick: start + afterTicks,
        damage: Math.min(max, base + Math.floor(stood / ticksPerPoint)),
      });
    }
    this.shieldBreakTick = null;
    this.guardShield(boss);
    this.startBurrow(boss, ctx, start, start + DOOM_BURROWED_FORM_TICKS);
  }

  // --- Burrow --------------------------------------------------------------------------------------

  /** The shield is over: he does nothing until he starts to burrow, and keeps his shielded form until `formTick`. */
  private startBurrow(boss: NpcActor, ctx: EncounterContext, startTick: number, formTick: number): void {
    this.phase = 'burrow';
    this.burrow = {
      startTick,
      formTick,
      rocksTick: formTick + DOOM_BURROW_ROCKS_STAND_TICKS,
      fallingRocks: [],
      dashesDone: 0,
      nextDashTick: null,
      path: [],
      destination: null,
      dashStartTick: null,
      slamTick: null,
      eye: null,
      trampled: false,
      shotParity: this.random() < 0.5 ? 0 : 1,
      shotAfterDashTick: null,
    };
    this.grace = { from: startTick, until: formTick };
    this.advanceBurrowing(boss, ctx);
  }

  /** The burrow's opening steps, each on its own tick: he starts to burrow, his form changes, the rocks stand. */
  private advanceBurrowing(boss: NpcActor, ctx: EncounterContext): void {
    const burrow = this.burrow;
    if (this.phase !== 'burrow' || !burrow) return;
    if (burrow.startTick !== null && ctx.tick >= burrow.startTick) {
      burrow.startTick = null;
      this.cue(ctx, DOOM_CLIPS.burrow, DOOM_SPOTANIMS.burrow);
      // RSP: his facing target is cleared with the burrow clip. He keeps the way he looked: at the player.
      this.turnTo(boss, this.bearingTo(boss, ctx.playerPos));
      // RSP: the camera shakes from the burrow clip to his burrowed form (31 of 31).
      this.shake(ctx.tick, DOOM_SHAKE.burrowTicks);
      // Rocks fall as he starts to burrow: the cover for his slams (W-S), on his own tiles too. Never on the
      // player or on a standing rock (simulator policy 10).
      const [px, py] = ctx.playerPos;
      const candidates = DOOM_FLOOR_TILES.filter(([x, y]) => this.isOpen(x, y) && (x !== px || y !== py));
      const [fewest, most] = DOOM_BURROW_ROCKS;
      const falling = fewest + Math.floor(this.random() * (most - fewest + 1));
      for (let count = 0; count < falling && candidates.length > 0; count++) {
        const [[x, y]] = candidates.splice(Math.floor(this.random() * candidates.length), 1);
        burrow.fallingRocks.push([x, y]);
      }
      this.graphics(
        ctx,
        burrow.fallingRocks.map((tile) =>
          this.tileGraphic(DOOM_SPOTANIMS.fallingRock, tile, DOOM_FALLING_ROCK_DELAY_CYCLES),
        ),
      );
    }
    if (burrow.formTick !== null && ctx.tick >= burrow.formTick) {
      burrow.formTick = null;
      this.grace = null;
      setDoomForm(boss, DOOM_BURROWED_NPC_ID);
      // RSP: the overlay's NPC, health and base health change from the shield's to his own on this tick.
      this.shieldEnd = null;
      boss.vitals = { hp: Math.max(1, this.realHp), maxHp: this.config.hitpoints };
      delete boss.attackBlockedUntilTick;
      this.guardShield(boss);
      // RSP-1164 and the other captures: the burrowed charge's bar starts with the form (600 cycles).
      this.charge = { kind: 'burrow', startTick: ctx.tick, fireTick: ctx.tick + DOOM_BURROW_CHARGE_TICKS };
      burrow.nextDashTick = ctx.tick + DOOM_BURROW_TO_DASH_TICKS;
    }
    if (burrow.rocksTick !== null && ctx.tick >= burrow.rocksTick) {
      burrow.rocksTick = null;
      // A rock landing on acid hides it until the rock goes (J-2025-08-20: these rocks no longer remove
      // the acid; RSP: 26 of 32 pools under rocks back as the rock went); one landing on the player shoves
      // them off it, once all of them stand, so onto a tile none of them took.
      const at = ctx.world.getPlayer()?.position ?? ctx.playerPos;
      const under = burrow.fallingRocks.find(([x, y]) => x === at[0] && y === at[1]);
      for (const tile of burrow.fallingRocks) this.addRock(tile, false);
      if (under) this.pushPlayerOff(ctx, under);
      burrow.fallingRocks = [];
      this.installArena();
    }
  }

  private burrowTurn(boss: NpcActor, player: PlayerActor, ctx: EncounterContext): NpcAttackRequest[] {
    const burrow = this.burrow;
    if (!burrow) return [];
    const attacks: NpcAttackRequest[] = [];
    const afterDash = burrow.shotAfterDashTick === ctx.tick;
    // RSP: the tick after a run's last step he turns to where the player stood as that tick began, and holds it
    // until the next eye (59 of 60 runs; the angle 59 of 59).
    if (afterDash) this.turnTo(boss, this.bearingTo(boss, ctx.playerPos));
    if (burrow.dashStartTick !== null || afterDash) {
      // W-S: from delve 6 he fires as he moves, "1-3 standard attacks depending on distance travelled". RSP (43 of
      // 45 dashes in burrows that fired): one every second tick on a clock kept for the whole burrow, on the
      // ticks he moves and the tick after his last step, so a dash of two or three moving ticks fires once or twice.
      if (this.attacksEnabled && ctx.tick % 2 === burrow.shotParity) {
        const style = this.drawStyle();
        const attack = this.projectileAttack(
          boss,
          player,
          style,
          this.config.carMaxHit,
          DOOM_CAR_PROJECTILE_FLIGHT_TICKS,
        );
        if (attack) attacks.push(attack);
        this.noteAttack('dash', style, ctx.tick, ctx.tick + DOOM_CAR_PROJECTILE_FLIGHT_TICKS);
        ctx.tickEvents.emit({ type: DOOM_ORB_EVENT, style, delayCycles: DOOM_FLAT_PROJECTILE.startCycles });
        // RSP: a shot starts from his centre as the tick's move began, not where the move left him (51 of 51
        // shots on ticks he moved). He is drawn gliding from there over the tick, so that is where he is seen.
        const from = this.centreBeforeMove?.tick === ctx.tick ? this.centreBeforeMove.point : this.centrePoint(boss);
        emitEncounterVisual(ctx.tickEvents, {
          animations: [],
          projectiles: [
            {
              spotAnimId: this.projectileSpotAnim(style),
              sourcePosition: from,
              target: actorVisualTarget(player),
              startDelayCycles: DOOM_FLAT_PROJECTILE.startCycles,
              endDelayCycles: DOOM_CAR_PROJECTILE_FLIGHT_TICKS * 30,
              slope: DOOM_FLAT_PROJECTILE.slope,
              startOffset: DOOM_FLAT_PROJECTILE.startOffset,
              startHeight: DOOM_FLAT_PROJECTILE.startHeight,
              endHeight: DOOM_FLAT_PROJECTILE.endHeight,
            },
          ],
          graphics: [],
        });
      }
      if (burrow.dashStartTick !== null && burrow.path.length === 0) this.endDash(burrow, ctx);
    }

    if (burrow.slamTick !== null && ctx.tick >= burrow.slamTick) {
      burrow.slamTick = null;
      this.slam(boss, ctx);
      // BL-A, BL-B: he is up again on the tick of his last slam, and attacks one attack interval on.
      if (burrow.dashesDone >= this.config.dashes) this.emerge(boss, ctx);
      else burrow.nextDashTick = ctx.tick + DOOM_SLAM_TO_DASH_TICKS;
    }
    return attacks;
  }

  /**
   * W-S: he "checks which of the 8 compass directions the player is located in relative to its centre,
   * then spawns a yellow eye four tiles past the player in that direction", and then goes straight at
   * it. BL (66 runs, every one): he moves along that direction alone until his centre is
   * level with the eye, or his footprint would leave the arena's 25 by 25 square (its two cut corner tiles
   * do not stop him), and the direction is read where the player stood as the eye is placed.
   */
  private placeEye(boss: NpcActor, player: PlayerActor, burrow: Burrow, ctx: EncounterContext): void {
    const [cx, cy] = this.centreOf(boss);
    const dx = player.position[0] - cx;
    const dy = player.position[1] - cy;
    // Under him there is no direction to read: south, the side the delve is entered from (simulator policy).
    const octant = dx === 0 && dy === 0 ? 6 : (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
    const step = COMPASS_STEPS[octant] ?? [0, -1];
    const eye: Coordinate = [
      player.position[0] + step[0] * DOOM_DASH_OVERSHOOT_TILES,
      player.position[1] + step[1] * DOOM_DASH_OVERSHOOT_TILES,
    ];
    const reach = Math.max(step[0] === 0 ? 0 : Math.abs(eye[0] - cx), step[1] === 0 ? 0 : Math.abs(eye[1] - cy));
    const path: Coordinate[] = [];
    let [x, y] = boss.position;
    for (let moved = 0; moved < reach; moved++) {
      const next: Coordinate = [x + step[0], y + step[1]];
      // He stops where his footprint would leave the arena's square.
      const fits =
        next[0] >= DOOM_FLOOR.minX &&
        next[1] >= DOOM_FLOOR.minY &&
        next[0] + DOOM_SIZE - 1 <= DOOM_FLOOR.maxX &&
        next[1] + DOOM_SIZE - 1 <= DOOM_FLOOR.maxY;
      if (!fits) break;
      path.push(next);
      [x, y] = next;
    }
    burrow.path = path;
    burrow.destination = [x, y];
    // Drawn where his centre will stop, which is the eye itself unless the floor ends first: its spawn graphic
    // and, 60 cycles on, its telegraph (RSP: 69 of 69).
    burrow.eye = [x + 2, y + 2];
    // RSP: as the eye appears he turns toward the tile his south-west corner will stop on, read from his centre,
    // so two tiles off the line he then runs unless it runs north-east or south-west (64 of 69 eyes).
    this.turnTo(boss, this.bearingTo(boss, [x, y]) ?? facingAngle([0, 0], step));
    this.graphics(ctx, [
      this.tileGraphic(DOOM_SPOTANIMS.dashTelegraphSpawn, burrow.eye),
      this.tileGraphic(DOOM_SPOTANIMS.dashTelegraph, burrow.eye, DOOM_EYE_TELEGRAPH_DELAY_CYCLES),
    ]);
  }

  /** His step for the tick: a dash starts on its own tick (BL-A, BL-B: his tile changes on the dash tick). */
  private moveBurrowed(boss: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    const burrow = this.burrow;
    this.centreBeforeMove = { tick: ctx.tick, point: this.centrePoint(boss) };
    if (this.phase !== 'burrow' || !burrow || this.stage !== 'fight') return [];
    this.shedBind(boss);
    const player = ctx.world.getPlayer();
    if (!player) return [];
    if (
      burrow.nextDashTick !== null &&
      burrow.eye === null &&
      ctx.tick >= burrow.nextDashTick - DOOM_EYE_BEFORE_DASH_TICKS
    ) {
      this.placeEye(boss, player, burrow, ctx);
    }
    if (burrow.nextDashTick !== null && ctx.tick >= burrow.nextDashTick) {
      burrow.nextDashTick = null;
      burrow.dashStartTick = ctx.tick;
      burrow.trampled = false;
    }
    if (burrow.dashStartTick === null || burrow.path.length === 0) return [];
    // RSP: the movement clip and its spotanim on every tick of the run he moves.
    this.cue(ctx, DOOM_CLIPS.dash, DOOM_SPOTANIMS.burrowedMovement);
    const steps = burrow.path.splice(0, this.config.dashSpeed);
    const last = steps[steps.length - 1];
    // RSP: on each tick of a run he is moved facing along it (the forced move's angle, 60 of 60 runs).
    const first = steps[0];
    if (first) this.turnTo(boss, facingAngle(boss.position, first));
    // W-S: he tramples a player in his way. Every tile of the tick's run counts, not only where it ends.
    const [px, py] = ctx.playerPos;
    const inWay = steps.some((step) => isUnder(step, px, py));
    if (inWay && !burrow.trampled) {
      burrow.trampled = true;
      // On the tick of the step itself (RSP: 33 of 39 trampled players hit that tick).
      this.bandDamages.push({ baseDamage: this.config.trampleDamage, attackType: 'typeless', source: 'DoomTrample' });
    }
    // W-S: and shoves them aside where he stops on them.
    if (last && isUnder(last, px, py)) this.pushPlayerOff(ctx, [px, py], last);
    // Policy 10: the rocks under the tick's end footprint break, but not one where his centre will stop: that
    // one blocks the slam (W-S "Rockblock"). At delve 8's speed his footprint covers that tile on the tick
    // before he stops, so it is spared for the whole run, not only on his last tick.
    if (last) this.crushRocksUnder(last, burrow.destination);
    return [{ npcId: boss.id, path: steps }];
  }

  /**
   * No bind holds him while he is burrowed. W-D: his burrowed form's freeze resistance is 100, where his own
   * form's and his shielded one's list none. BL-A: two Scorching bow specials on his burrowed form at delve 7, and
   * he ran 9 tiles 9 to 14 ticks later, inside the 21 ticks the special holds a demon for. RSP: each step of a
   * run is a forced move, not a walk. The engine holds a bound NPC still even on its encounter's own route, so
   * a bind laid on him, in this form or before it, is dropped on each of his burrowed turns. A larva's is
   * dropped on each of its turns too: a playtester's check in the game found the special does not hold one
   * (simulator policy 29).
   */
  private shedBind(npc: NpcActor): void {
    if (!npc.debuffs) return;
    delete npc.debuffs.boundFromTick;
    delete npc.debuffs.boundUntilTick;
  }

  private endDash(burrow: Burrow, ctx: EncounterContext): void {
    burrow.dashStartTick = null;
    burrow.shotAfterDashTick = ctx.tick + 1;
    burrow.dashesDone += 1;
    burrow.eye = null;
    burrow.destination = null;
    burrow.slamTick = ctx.tick + DOOM_DASH_TO_SLAM_TICKS;
    // RSP: the explosion clip and its spotanim go out the tick after his last step, 4 ticks delayed (42 of 42).
    this.cue(ctx, DOOM_CLIPS.explode, DOOM_SPOTANIMS.burrowedExplosion, 30 + DOOM_EXPLOSION_CLIP_DELAY_CYCLES);
  }

  /**
   * The Car Slam (W-S): every rock within 15 tiles of his centre crumbles unless another rock stands
   * between it and him, and the player is hit unless a rock does. A rock on his very centre stops the
   * whole slam: only it crumbles (W-S "Rockblock"; BL-A, BL-B: 7 slams that took one or two rocks at
   * his centre and nothing else). The hit lands on the slam's own tick (RSP: 30 of 30 players in the open,
   * the hitsplat with the thrown-up ground and the camera shake) and the broken rocks go the tick after
   * (BL-A, BL-B: 12 of 12; RSP: the dust then).
   */
  private slam(boss: NpcActor, ctx: EncounterContext): void {
    const centre = this.centreOf(boss);
    this.noteAttack('slam', null, ctx.tick, ctx.tick);
    if (this.rocks.has(tileKey(centre[0], centre[1]))) {
      this.hazards.push({ kind: 'crumble', tick: ctx.tick + 1, doomed: [centre] });
      return;
    }
    const rocks = new Set(this.rocks.keys());
    if (!isCoveredByRock(centre, ctx.playerPos, rocks)) {
      this.bandDamages.push({
        baseDamage: [DOOM_CAR_SLAM_MIN_HIT, DOOM_CAR_SLAM_MAX_HIT],
        attackType: 'typeless',
        source: 'DoomCarSlam',
      });
    }
    const doomed = [...this.rocks.values()].filter(
      (rock) => chebyshev(rock, centre) <= DOOM_SLAM_RADIUS && !isCoveredByRock(centre, rock, rocks),
    );
    this.hazards.push({ kind: 'crumble', tick: ctx.tick + 1, doomed });
    this.throwUpGround(ctx, centre, (x, y) => !rocks.has(tileKey(x, y)) && !isCoveredByRock(centre, [x, y], rocks));
    this.shake(ctx.tick, DOOM_SHAKE.slamTicks);
  }

  /**
   * The ground a Car Slam or a wave throws up (`DOOM_RIPPLE_REACH_SQUARED`): one of three graphics on each
   * floor tile in reach that `include` keeps, its delay its distance from his centre less 2 cycles. Within a
   * tile of his centre that delay is negative: the game sends those graphics, and they never play.
   */
  private throwUpGround(
    ctx: Pick<EncounterContext, 'tickEvents'>,
    centre: Coordinate,
    include: (x: number, y: number) => boolean,
  ): void {
    const graphics: EncounterGraphicCue[] = [];
    for (const [x, y] of DOOM_FLOOR_TILES) {
      const dx = x - centre[0];
      const dy = y - centre[1];
      const reach = Math.max(Math.abs(dx), Math.abs(dy));
      if (reach < 2 || reach > DOOM_SLAM_RADIUS || dx * dx + dy * dy > DOOM_RIPPLE_REACH_SQUARED) continue;
      if (!include(x, y)) continue;
      graphics.push(this.tileGraphic(this.pickVisual(DOOM_RIPPLE_SPOTANIMS), [x, y], reach - 2));
    }
    this.graphics(ctx, graphics);
  }

  /** The camera shakes from `tick` for `ticks` ticks (RSP `cam_shake` random 5 on all three axes, then `cam_reset`). */
  private shake(tick: number, ticks: number): void {
    this.shakes = [...this.shakes.filter((shake) => shake.until > tick - 20), { from: tick, until: tick + ticks }];
  }

  private emerge(boss: NpcActor, ctx: EncounterContext): void {
    this.burrow = null;
    this.charge = null;
    this.standUp(boss, ctx);
    this.nextAttackTick = ctx.tick + DOOM_ATTACK_AFTER_SURFACING_TICKS;
    this.cue(ctx, DOOM_CLIPS.emerge, DOOM_SPOTANIMS.emerge);
    // From delve 5 the volatile earth follows the burrow phase (W-S; BL-A: six ticks on).
    this.castVolatileEarth(ctx, ctx.tick + DOOM_VOLATILE_EARTH_AFTER_BURROW_TICKS);
  }

  /** Back in his own form, facing the player. */
  private standUp(boss: NpcActor, ctx: EncounterContext): void {
    this.phase = 'normal';
    setDoomForm(boss, DOOM_NPC_ID);
    // RSP: he faces the player again as he comes up (the facing target is set with the emerge clip).
    delete boss.actionFacing;
    const player = ctx.world.getPlayer();
    if (player) this.face(boss, player);
    // BL-A, BL-B: the rocks left under him go as he comes up.
    this.crushRocksUnder(boss.position, null);
  }

  /**
   * Rocks under his footprint at `[x, y]` break, except one on `keep`'s centre: the rock a dash ends
   * on, which is what blocks the slam that follows (simulator policy 10).
   */
  private crushRocksUnder([x, y]: Coordinate, keep: Coordinate | null): void {
    const kept = keep ? tileKey(keep[0] + 2, keep[1] + 2) : null;
    let crushed = false;
    for (let dx = 0; dx < DOOM_SIZE; dx++) {
      for (let dy = 0; dy < DOOM_SIZE; dy++) {
        const key = tileKey(x + dx, y + dy);
        if (key === kept || !this.rocks.has(key)) continue;
        this.removeRock([x + dx, y + dy], false);
        crushed = true;
      }
    }
    if (crushed) this.installArena();
  }

  // --- Volatile earth and shockwaves ---------------------------------------------------------------

  private castVolatileEarth(ctx: EncounterContext, seenTick: number): void {
    this.earthSeenTick = seenTick;
    this.earthPending = true;
    this.rockOwed = true;
    this.earthAttacked = [];
    this.shockwaveTicks = Array.from(
      { length: this.config.shockwaves },
      (_, index) => seenTick + DOOM_SHOCKWAVE_AFTER_EARTH_TICKS + index * DOOM_SHOCKWAVE_SPACING_TICKS,
    );
    // His clips for the volley wait for its waves (`shockwaveClips`): none is sent as the earth appears.
    this.noteAttack('earth', null, ctx.tick, this.shockwaveTicks[0] ?? ctx.tick);
  }

  private spawnVolatileEarth(boss: NpcActor, ctx: EncounterContext): void {
    this.earthPending = false;
    const [px, py] = ctx.playerPos;
    const candidates = DOOM_FLOOR_TILES.filter(
      ([x, y]) => this.isOpen(x, y) && (x !== px || y !== py) && !isUnder(boss.position, x, y),
    );
    const [fewest, most] = DOOM_VOLATILE_EARTH_COUNT;
    const count = fewest + Math.floor(this.random() * (most - fewest + 1));
    for (let index = 0; index < count && candidates.length > 0; index++) {
      const [[x, y]] = candidates.splice(Math.floor(this.random() * candidates.length), 1);
      const id = `doom-earth-${ctx.tick}-${index}`;
      ctx.spawnNpc(createDoomVolatileEarth({ id, position: [x, y], spawnTick: ctx.tick, index }));
      this.earthIds.push(id);
    }
  }

  private endShockwaves(ctx: EncounterContext): void {
    // Any volatile earth still standing dies as the last wave lands (simulator policy: no capture has a volley
    // whose nodes outlast the waves).
    this.retireEarth(ctx, DOOM_CLIPS.earthDeath, 0);
    // W-E: the shield dissipates when the shockwaves end, and one still to rise never does.
    this.removeEarthenShield(ctx);
    this.pendingEarthenShield = null;
    this.earthSeenTick = null;
    this.rockOwed = false;
    // BL-A: he attacks one tick after the last of several shockwaves.
    this.nextAttackTick = ctx.tick + 1;
    // From delve 5 the shield comes back two attacks after each volley.
    this.shieldCycleDue = true;
    this.attacksAfterShockwave = 0;
  }

  private removeEarthenShield(ctx: EncounterContext): void {
    if (!this.earthenShield) return;
    if (ctx.world.getNpc(this.earthenShield.id)) ctx.despawnNpc(this.earthenShield.id);
    this.earthenShield = null;
  }

  /**
   * Sends the volatile earth left standing on its way (`DOOM_EARTH_CLIP_TO_GONE_TICKS`): untargetable from now
   * (J-2025-09-03), `clipId` played `clipDelay` ticks on, and gone two ticks after that.
   */
  private retireEarth(
    ctx: Pick<EncounterContext, 'world' | 'tick' | 'tickEvents'>,
    clipId: string,
    clipDelay: number,
  ): void {
    const now: string[] = [];
    for (const id of this.earthIds) {
      const node = ctx.world.getNpc(id);
      if (!node?.alive) continue;
      node.untargetable = true;
      const clipTick = ctx.tick + clipDelay;
      this.retiringEarth.push({ id, clipId, clipTick, goneTick: clipTick + DOOM_EARTH_CLIP_TO_GONE_TICKS });
      if (clipDelay === 0) now.push(id);
    }
    this.earthIds = [];
    if (now.length > 0) this.earthClips(ctx, now, clipId);
  }

  /** Plays each retiring node's clip on its tick, and removes each on its own. */
  private advanceRetiringEarth(ctx: EncounterContext): void {
    for (const clipId of new Set(this.retiringEarth.map((node) => node.clipId))) {
      const due = this.retiringEarth.filter((node) => node.clipId === clipId && node.clipTick === ctx.tick);
      if (due.length > 0)
        this.earthClips(
          ctx,
          due.map((node) => node.id),
          clipId,
        );
    }
    for (const node of this.retiringEarth) {
      if (node.goneTick <= ctx.tick && ctx.world.getNpc(node.id)) ctx.despawnNpc(node.id);
    }
    this.retiringEarth = this.retiringEarth.filter((node) => node.goneTick > ctx.tick);
  }

  private earthClips(
    ctx: Pick<EncounterContext, 'world' | 'tickEvents'>,
    ids: readonly string[],
    clipId: string,
  ): void {
    const alive = ids.filter((id) => ctx.world.getNpc(id)?.alive);
    if (alive.length === 0) return;
    emitEncounterVisual(ctx.tickEvents, {
      animations: alive.map((actorId) => ({ actorId, clipId, delayCycles: 0 })),
      projectiles: [],
      graphics: [],
    });
  }

  // --- Larvae --------------------------------------------------------------------------------------

  /** Outside the shield phase: one spawn every few attack turns, beyond the player (J-2025-08-06, policy 7). */
  private maybeSpawnLarva(boss: NpcActor, player: PlayerActor, ctx: EncounterContext): void {
    if (!this.larvaeEnabled || this.turnsSinceLarva < DOOM_LARVA_SPAWN_TURNS || this.earthSeenTick !== null) return;
    if (this.random() < 0.5) return;
    this.turnsSinceLarva = 0;
    // J-2025-08-06: "further away from the boss in addition to spawning on the same side as the player". RSP (21
    // giant larvae on delves 8 to 49): 8 to 12 tiles from his centre, mostly 9 to 12, toward the player give or
    // take a couple of tiles across. Simulator policy 7 draws 9 to 12 along the player's line, 2 either side, and
    // takes south, as his eye does, with the player on his centre and so no line to draw along.
    const [cx, cy] = this.centreOf(boss);
    const dx = player.position[0] - cx;
    const dy = player.position[1] - cy || (dx === 0 ? -1 : 0);
    const far = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
    const reach = 9 + Math.floor(this.random() * 4);
    const across = Math.floor(this.random() * 5) - 2;
    const [ux, uy] = [dx / far, dy / far];
    const base: Coordinate = [Math.round(cx + ux * reach - uy * across), Math.round(cy + uy * reach + ux * across)];
    // W-L, J-2025-08-06: range or magic outside the shield phase; W-S: a giant one at delve 8.
    const style: DoomLarvaStyle = this.random() < 0.5 ? 'range' : 'magic';
    this.spawnLarva(this.clampToFloor(base, 2), style, true, ctx);
  }

  private spawnLarva(tile: Coordinate, style: DoomLarvaStyle, giant: boolean, ctx: EncounterContext): void {
    this.larvaSerial += 1;
    ctx.spawnNpc(
      createDoomLarva({
        id: `doom-larva-${this.larvaSerial}`,
        position: tile,
        spawnTick: ctx.tick,
        hitpoints: giant ? DOOM_GIANT_LARVA_HP : DOOM_LARVA_HP,
        state: {
          style,
          giant,
          moveFromTick: ctx.tick + 1,
        },
      }),
    );
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: [
        { spotAnimId: DOOM_SPOTANIMS.larvaSpawn, target: { kind: 'tile', position: tile }, delayCycles: 0, height: 0 },
      ],
    });
  }

  /** Whether a larva has had its 30 ticks since it dropped. */
  private larvaSpent(larva: NpcActor, tick: number): boolean {
    return larva.spawnTick !== undefined && tick >= larva.spawnTick + DOOM_LARVA_LIFETIME_TICKS;
  }

  /**
   * W-S: a larva reaching his very centre heals him, hits the player, and adds a Demonic Charge. It is taken in
   * on its turn after the one that stepped it there: one tick on his centre tile first (RSP: 113 of 113 leaks
   * the tick after the larva's step onto it; BL: the 19 larvae that leaked were each recorded there for one tick).
   */
  private larvaTurn(larva: NpcActor, state: DoomLarvaState, ctx: EncounterContext): void {
    const boss = ctx.world.getNpc(this.bossId);
    if (!boss?.alive || this.stage !== 'fight') return;
    const [cx, cy] = this.centreOf(boss);
    if (larva.position[0] !== cx || larva.position[1] !== cy) {
      delete state.onCentreSince;
      return;
    }
    state.onCentreSince ??= ctx.tick;
    if (ctx.tick === state.onCentreSince) return;
    // It is not taken in while a hit that will kill it is on its way: it stays on his centre and dies there
    // (RSP: 4 of 4 larvae shot as they stepped onto it, each still there when the hit landed three ticks on;
    // BL: 4 of 4). Nor through a broken shield's ticks: it waits there for his burrowed form (BL: 3 of 3, each
    // gone on the form's own tick with the player hit on it).
    if (this.killingHitIncoming(larva, ctx.world) || this.shieldEnd === 'broken') return;
    // W-S: a giant's penalties are tripled. It counts for three: three times the heal and the hit before the
    // stacks are added, and three stacks (RSP: 4 of 4 giant leaks: heals of 30, 30, 36 and 38 at 0, 0, 6 and 8
    // stacks, the counter up by 3 each time; BL: a giant's hit of 5 followed by small ones of 6, 7, 8 and 9).
    const count = state.giant ? 3 : 1;
    const heal = DOOM_LARVA_HEAL * count + this.demonicCharge;
    // RSP: a heal while the shield stands heals the shield. Its health and bar rise by each heal, and his own
    // health is what it was when his burrowed form appears (38 of 38 shield phases, 13 of them with heals).
    applyNpcHealing(boss, heal, ctx.tickEvents);
    this.guardShield(boss);
    // The player is hit on the tick of the heal, with the larva's impact graphic (RSP: 70 of 85 leaks;
    // dom_missed_orbs old to new, the heal 10 + old and the hit 1 + old, every one). The grace period as he
    // burrows does not spare it (`completeNpcBand`).
    this.bandDamages.push({
      baseDamage: DOOM_LARVA_LEAK_DAMAGE * count + this.demonicCharge,
      attackType: 'typeless',
      source: DOOM_LEAK_SOURCE,
    });
    const player = ctx.world.getPlayer();
    if (player)
      this.graphics(ctx, [
        {
          spotAnimId: DOOM_SPOTANIMS.larvaPlayerImpact,
          target: { kind: 'attached', actorId: player.id },
          delayCycles: 0,
          height: 0,
        },
      ]);
    this.demonicCharge += count;
    ctx.despawnNpc(larva.id);
  }

  /**
   * W-S, W-L: a killed larva explodes in a 3 by 3 (4 by 4 for a giant), hitting the player in it, or the Doom
   * instead where the blast reaches him. The blast comes the tick after the killing hit, with the larva's
   * death clip (RSP: 82 of 82 blasts on the tick after the larva's health bar emptied).
   */
  private explodeLarva(larva: NpcActor, giant: boolean, tick: number): void {
    const min: Coordinate = [larva.position[0] - 1, larva.position[1] - 1];
    const max: Coordinate = [larva.position[0] + (giant ? 2 : 1), larva.position[1] + (giant ? 2 : 1)];
    this.hazards.push({ kind: 'blast', tick: tick + 1, min, max });
  }

  // --- Acid, rocks and the floor -------------------------------------------------------------------

  /** W-S, W-A: each hit he takes sprays acid under him and up to a few tiles out on the delve's side. */
  private sprayAcid(boss: NpcActor, ctx: Pick<EncounterContext, 'tick' | 'tickEvents'>): void {
    if (!this.acidDirection || this.phase !== 'normal') return;
    const centre = this.centreOf(boss);
    const projectiles: NpcProjectileCue[] = [];
    const graphics: EncounterGraphicCue[] = [];
    const landings = doomSprayTiles(
      boss.position,
      DIRECTION_VECTOR[this.acidDirection],
      this.config.acidTiles,
      this.random,
      (x, y) => this.isOpen(x, y),
      this.tickStartTile,
    );
    for (const tile of landings) {
      this.pendingAcid.push({ key: tileKey(tile[0], tile[1]), tick: ctx.tick + DOOM_ACID_LAND_TICKS });
      // RSP: a blood projectile from his centre to the tile, and a splash there as it lands.
      const flight = DOOM_ACID_PROJECTILE.baseCycles + DOOM_ACID_PROJECTILE.cyclesPerTile * chebyshev(centre, tile);
      projectiles.push({
        spotAnimId: DOOM_SPOTANIMS.acidProjectile,
        sourcePosition: this.centrePoint(boss),
        target: { kind: 'tile', position: tile },
        startDelayCycles: 0,
        endDelayCycles: flight,
        slope: 0,
        startOffset: 0,
        startHeight: DOOM_ACID_PROJECTILE.startHeight,
        endHeight: DOOM_ACID_PROJECTILE.endHeight,
      });
      graphics.push(this.tileGraphic(this.pickVisual(DOOM_BLOOD_SPLAT_SPOTANIMS), tile, flight));
    }
    emitEncounterVisual(ctx.tickEvents, { animations: [], projectiles, graphics });
  }

  /** A rock now stands on `tile`; acid under it is hidden until it goes (RSP: 26 of 32 rocks on acid gave it back). */
  private addRock(tile: Coordinate, install = true): void {
    const key = tileKey(tile[0], tile[1]);
    this.rocks.set(key, [...tile]);
    this.rotations.set(`rock:${key}`, this.visualRotation());
    if (this.acid.delete(key)) this.hiddenAcid.add(key);
    if (install) this.installArena();
  }

  /** The rock on `tile` goes, and any acid it hid is back. */
  private removeRock(tile: Coordinate, install = true): void {
    const key = tileKey(tile[0], tile[1]);
    if (!this.rocks.delete(key)) return;
    // RSP-1164: the pool comes back unturned.
    if (this.hiddenAcid.delete(key)) {
      this.acid.add(key);
      this.rotations.set(`acid:${key}`, 0);
    }
    if (install) this.installArena();
  }

  private setRocks(rocks: readonly Coordinate[]): void {
    this.rocks = new Map(rocks.map((tile) => [tileKey(tile[0], tile[1]), [...tile] as Coordinate]));
    this.installArena();
  }

  /** Reinstalls the arena the engine last gave us, with the rocks now standing. */
  private installArena(): void {
    if (this.arenaBase === null) return;
    setArenaConfig(composeDoomArena(this.arenaBase, [...this.rocks.values()]), getArenaAllowUnboundedFallback());
  }

  /** W-S: a player on the solid rock's tile is pushed to a random free tile beside it. */
  private pushPlayerOff(ctx: EncounterContext, from: Coordinate, footprint?: Coordinate): void {
    const free = (x: number, y: number): boolean => this.isOpen(x, y) && !(footprint && isUnder(footprint, x, y));
    for (let radius = 1; radius <= DOOM_SIZE + 1; radius++) {
      const options: Coordinate[] = [];
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === radius && free(from[0] + dx, from[1] + dy))
            options.push([from[0] + dx, from[1] + dy]);
        }
      }
      if (options.length > 0) {
        ctx.forceMovePlayer(options[Math.floor(this.random() * options.length)] ?? options[0]);
        return;
      }
    }
  }

  /** The tile nearest `[x, y]` where a footprint `size` tiles wide stands on open floor, by its south-west tile. */
  private clampToFloor([x, y]: Coordinate, size = 1): Coordinate {
    let best = DOOM_FLOOR_TILES[0] ?? [x, y];
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const tile of DOOM_FLOOR_TILES) {
      let fits = true;
      for (let dx = 0; dx < size; dx++)
        for (let dy = 0; dy < size; dy++) fits &&= this.isOpen(tile[0] + dx, tile[1] + dy);
      if (!fits) continue;
      const distance = Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y));
      if (distance < bestDistance) {
        best = tile;
        bestDistance = distance;
      }
    }
    return [best[0], best[1]];
  }

  /** Floor with no rock standing on it. */
  private isOpen(x: number, y: number): boolean {
    return isDoomFloor(x, y) && !this.rocks.has(tileKey(x, y));
  }

  // --- Kill, descent and outcome -------------------------------------------------------------------

  private onBossKilled(tick: number, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (this.stage !== 'fight') return;
    this.stage = 'cleared';
    this.killTick = tick;
    // RSP-3343: his despawn spotanim with the despawn clip, on the tick of the killing hit.
    this.graphics(ctx, [this.bossGraphic(DOOM_SPOTANIMS.despawn)]);
    // Everything he had under way goes with him; a shield already walking finishes its path (W-S).
    this.dropUnderWay();
    for (const npc of ctx.world.getNpcs()) if (isDoomLarva(npc)) ctx.despawnNpc(npc.id);
    // RSP: the volatile earth left standing despawns with him, its clip on this tick and gone two ticks later
    // (11 of 11 deaths with nodes up).
    this.retireEarth(ctx, DOOM_CLIPS.earthDespawn, 0);
    // J-2025-08-06: a kill during the melee punish restores the player and the water clears acid.
    if (this.punishTick !== null && tick - this.punishTick <= this.config.punishDelayTicks) {
      this.throwHolyWater(ctx, tick);
    }
    // RSP-3340: "Delve level: 1 duration: 0:44.40", the time in red. The game's "Total duration" line
    // counts the whole run, which a delve 8 practice start has not had, so it is left out (policy 1).
    const ticks = tick - (this.bossSpawnTick ?? tick);
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'game',
      segments: [{ text: `Delve level: ${DOOM_DELVE} duration: ` }, { text: formatDuration(ticks), color: DOOM_RED }],
    });
    if (ownership === 'encounter-owned') {
      this.stage = 'complete';
      this.outcome = {
        phase: 'resolving',
        decisiveTick: tick,
        completionTick: tick + DOOM_VICTORY_DELAY_TICKS,
        primaryActorId: this.bossId,
        completionActorIds: [this.bossId],
      };
    }
  }

  /**
   * The holy water a punish kill throws (J-2025-08-06; RSP-1164, RSP-3342): seven projectiles from his centre,
   * each onto a floor tile within 4 of it with a shadow under it, landing one a tick from the tick after the
   * kill with a splash; each restores a seventh of the 32 Hitpoints, 24 Prayer and 25% special energy and
   * clears the acid around its tile.
   */
  private throwHolyWater(ctx: EncounterContext, tick: number): void {
    const boss = ctx.world.getNpc(this.bossId);
    if (!boss) return;
    const centre = this.centreOf(boss);
    const floor = DOOM_FLOOR_TILES.filter((tile) => chebyshev(tile, centre) <= DOOM_HOLY_WATER.reach);
    const { splashes } = DOOM_HOLY_WATER;
    const share = (total: number, index: number) =>
      Math.floor((total * (index + 1)) / splashes) - Math.floor((total * index) / splashes);
    const projectiles: NpcProjectileCue[] = [];
    const graphics: EncounterGraphicCue[] = [];
    for (let index = 0; index < splashes; index++) {
      const [x, y] = floor[Math.floor(this.random() * floor.length)] ?? centre;
      const tile: Coordinate = [x, y];
      const landing = (index + 1) * 30;
      this.pendingSplashes.push({
        tick: tick + index + 1,
        tile,
        hitpoints: share(DOOM_HOLY_WATER.hitpoints, index),
        prayer: share(DOOM_HOLY_WATER.prayer, index),
        specialEnergy: share(DOOM_HOLY_WATER.specialEnergy, index),
      });
      projectiles.push({
        spotAnimId: DOOM_SPOTANIMS.holyWater,
        sourcePosition: this.centrePoint(boss),
        target: { kind: 'tile', position: tile },
        startDelayCycles: 0,
        endDelayCycles: landing,
        slope: DOOM_HOLY_WATER.slope,
        startOffset: 0,
        startHeight: DOOM_HOLY_WATER.startHeight,
        endHeight: 0,
      });
      graphics.push(
        this.tileGraphic(DOOM_SPOTANIMS.holyWaterShadow, tile, Math.max(0, landing - 60)),
        this.tileGraphic(DOOM_SPOTANIMS.holyWaterSplash, tile, landing),
      );
    }
    emitEncounterVisual(ctx.tickEvents, { animations: [], projectiles, graphics });
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  // --- Small helpers -------------------------------------------------------------------------------

  private centreOf(boss: Pick<NpcActor, 'position'>): Coordinate {
    return [boss.position[0] + 2, boss.position[1] + 2];
  }

  private centrePoint(boss: Pick<NpcActor, 'position'>): Coordinate {
    return [boss.position[0] + 2.5, boss.position[1] + 2.5];
  }

  private isBeside(boss: NpcActor, [x, y]: Coordinate): boolean {
    const [bx, by] = boss.position;
    const dx = x < bx ? bx - x : x > bx + DOOM_SIZE - 1 ? x - (bx + DOOM_SIZE - 1) : 0;
    const dy = y < by ? by - y : y > by + DOOM_SIZE - 1 ? y - (by + DOOM_SIZE - 1) : 0;
    return Math.max(dx, dy) <= 1;
  }

  private face(boss: NpcActor, player: PlayerActor): void {
    const angle = facingAngle(this.centrePoint(boss), [player.position[0] + 0.5, player.position[1] + 0.5]);
    if (angle !== null) boss.facing = angle;
  }

  /**
   * Turns him to a fixed angle and holds it, in place of following the player: what he does from the burrow clip
   * until he surfaces (RSP: his facing target is cleared with the burrow clip and set again as he emerges, and
   * between them he is sent angles alone).
   */
  private turnTo(boss: NpcActor, angle: number | null): void {
    if (angle === null) return;
    boss.facing = angle;
    boss.actionFacing = angle;
  }

  /** The angle from his centre to a tile's centre. */
  private bearingTo(boss: NpcActor, [x, y]: Coordinate): number | null {
    return facingAngle(this.centrePoint(boss), [x + 0.5, y + 0.5]);
  }

  /** One of his clips, with the spotanim the game sends with it where there is one, both `delayCycles` late. */
  private cue(ctx: Pick<EncounterContext, 'tickEvents'>, clipId: string, spotAnimId?: number, delayCycles = 0): void {
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: this.bossId, clipId, delayCycles }],
      projectiles: [],
      graphics: spotAnimId === undefined ? [] : [this.bossGraphic(spotAnimId, delayCycles)],
    });
  }

  private graphics(ctx: Pick<EncounterContext, 'tickEvents'>, graphics: readonly EncounterGraphicCue[]): void {
    emitEncounterVisual(ctx.tickEvents, { animations: [], projectiles: [], graphics: [...graphics] });
  }

  private tileGraphic(spotAnimId: number, tile: Coordinate, delayCycles = 0, height = 0): EncounterGraphicCue {
    return { spotAnimId, target: { kind: 'tile', position: [tile[0], tile[1]] }, delayCycles, height };
  }

  /** A spotanim on the Doom, riding his model as the game's NPC spotanims do. */
  private bossGraphic(spotAnimId: number, delayCycles = 0): EncounterGraphicCue {
    return { spotAnimId, target: { kind: 'attached', actorId: this.bossId }, delayCycles, height: 0 };
  }

  private pickVisual(options: readonly number[]): number {
    return options[Math.floor(this.visualRandom() * options.length)] ?? options[0] ?? 0;
  }

  private visualRotation(): number {
    return Math.floor(this.visualRandom() * 4);
  }

  private noteAttack(
    name: DoomAttackName,
    style: DoomAttackStyle | null,
    launchTick: number,
    impactTick: number,
  ): void {
    this.lastAttack = { name, style, launchTick, impactTick };
    this.logAttack(name, style, launchTick, impactTick);
  }

  private logAttack(
    name: DoomAttackRecord['name'],
    style: DoomAttackStyle | null,
    launchTick: number,
    impactTick: number,
  ): void {
    this.attackLog.push({ name, style, launchTick, impactTick });
    if (this.attackLog.length > ATTACK_LOG_LIMIT) this.attackLog.splice(0, this.attackLog.length - ATTACK_LOG_LIMIT);
  }

  /** The attacks the Doom started on `tick`, in order: what the traces and the tests read. */
  getTickAttacks(tick: number): readonly DoomAttackRecord[] {
    return this.attackLog.filter((attack) => attack.launchTick === tick);
  }

  getSnapshot(ctx: EncounterSnapshotContext): EncounterSnapshot {
    const boss = ctx.world.getNpc(this.bossId);
    const state: DoomPublicState = {
      stage: this.stage,
      phase: this.phase,
      bossSpawnTick: this.stage === 'arrival' || this.stage === 'fight' ? this.bossSpawnTick : null,
      killTick: this.killTick,
      demonicCharge: this.demonicCharge,
      shieldHp: this.isShielded() ? (boss?.vitals.hp ?? null) : null,
      charge: this.charge
        ? { kind: this.charge.kind, startTick: this.charge.startTick, fireTick: this.charge.fireTick }
        : null,
      lastAttack: this.lastAttack ? { ...this.lastAttack } : null,
      acidDirection: this.acidDirection,
      prayersDisabledTick: this.prayersDisabledTick,
    };
    const toTile = (key: string): Coordinate => key.split(',').map(Number) as Coordinate;
    const acid = [...this.acid];
    const rocks = [...this.rocks.entries()];
    const visuals: DoomVisuals = {
      acid: acid.map(toTile),
      rocks: rocks.map(([, tile]) => [...tile] as Coordinate),
      hole: this.holeTile ? [...this.holeTile] : null,
      debris: this.debris.map(({ tile, landTick }) => ({ tile: [...tile] as Coordinate, landTick })),
      eye: this.burrow?.eye ? [...this.burrow.eye] : null,
      acidRotations: acid.map((key) => this.rotations.get(`acid:${key}`) ?? 0),
      rockRotations: rocks.map(([key]) => this.rotations.get(`rock:${key}`) ?? 0),
      shake: this.shakes.length > 0 ? { ...this.shakes[this.shakes.length - 1] } : null,
      shieldGlow: this.earthCoverTick === ctx.tick,
    };
    return { kind: DOOM_KIND, state, visuals };
  }
}
