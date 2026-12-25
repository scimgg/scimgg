import { z } from 'zod';
import { isNpcTargetable, type NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import type { ActorId, DamageType } from '../../core/actors/types';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import type { TargetHitParams, TargetHitResolution } from '../../core/combat/CombatSystem';
import { lookupPrayerMultipliersFromState } from '../../core/combat/formulaInputs';
import { npcFormulaActor, playerFormulaActor } from '../../core/combat/npcAttackRequest';
import { resolveNpcAttack } from '../../core/combat/npcAttackResolution';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { getArenaAllowUnboundedFallback, setArenaConfig } from '../../core/constants';
import { chebyshevDistance, exactBearing } from '../../core/coordinates';
import type { EncounterCommand } from '../../core/encounters/commands';
import type { EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, GreatOlmSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCommandResult,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterLocInteraction,
  EncounterLocInteractionTarget,
  EncounterNpcDefeat,
  EncounterNpcInteraction,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackHitRoll,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackResolvedContext,
  EncounterPlayerAttackStartedInfo,
  EncounterPlayerDamageInfo,
  EncounterRunStartContext,
  EnvironmentalDamage,
  HookResult,
  NpcInteractionReach,
} from '../../core/encounters/types';
import {
  type EncounterClipCue,
  type EncounterGraphicCue,
  emitEncounterVisual,
  encounterVisual,
  type NpcProjectileCue,
  type NpcVisualTarget,
} from '../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../core/events/gameMessages';
import type { TickEvents } from '../../core/events/TickEvents';
import { type AttackKind, PLAYER_OVERHEAD_TEXT_CYCLES } from '../../core/events/types';
import { canNpcActThisTurn } from '../../core/npcDeath';
import { NpcDefinitionCollection } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { drainStat, withStatCurrent } from '../../core/statLevels';
import {
  createOlmClawRegenActor,
  createOlmFireWallActor,
  createOlmHeadActor,
  createOlmLeftClawActor,
  createOlmRightClawActor,
  olmFireWallDefinition,
  olmHeadDefinition,
  olmLeftClawDefinition,
  olmRightClawDefinition,
} from '../../npcs/olm/actors';
import {
  OLM_FIRE_WALL_ACTOR_PREFIX,
  OLM_HEAD_ACTOR_ID,
  OLM_KNOCKBACK_SEQ,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_REGEN_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_REGEN_ACTOR_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../npcs/olm/constants';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import { LOCAL_PLAYER_NAME } from '../../types/player';
import { COMBAT_SKILLS } from '../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import type { GreatOlmEncounterCommand } from './commands';
import {
  buildOlmArenaConfig,
  canSpawnOlmFlameWallAt,
  GREAT_OLM_KIND,
  hasOlmFlameWallRoom,
  isInOlmFov,
  isOlmElement,
  isOlmMainFloorTile,
  lateralOffset,
  OLM_ACID_SPLASH_EVENT,
  OLM_ARENA_PLAYER_START,
  OLM_ARENA_RECT,
  OLM_AUTO_HEAL_END_EVENT,
  OLM_BARRIER_APPROACH_Y,
  OLM_BARRIER_KEY,
  OLM_BARRIER_LOC_INTERACTION,
  OLM_BARRIER_Y,
  OLM_CHEST_TILE,
  OLM_CLAW_SPECIAL,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_CYCLE_STEP,
  OLM_DOUSE_ITEM_METHOD,
  OLM_ELEMENT_CHAT_COLORS,
  OLM_ELEMENTS,
  OLM_ENTRANCE_Y,
  OLM_EXIT_CRYSTAL_EVENT,
  OLM_EXIT_CRYSTAL_SHATTER_TICKS,
  OLM_EXIT_CRYSTAL_TILE,
  OLM_FIRE_DOUSED_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_LOC_INTERACTIONS,
  OLM_MAGIC_SPLASH_EVENT,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_PLAYER_START,
  OLM_PORTAL_WARP_EVENT,
  OLM_SOUND_ORIGINS,
  OLM_TARGETED_CRYSTALS_CAST_EVENT,
  OLM_TRANSITION_WAVE_EVENT,
  OLM_TRANSITION_WAVE_SOUND_ORIGIN,
  type OlmClawSpecial,
  type OlmCycleStep,
  type OlmElement,
  type OlmElementState,
  type OlmHeadDirection,
  type OlmPhase,
  type OlmSide,
  type OlmSidePreference,
  olmHeadAttackSeq,
  olmHeadIdleSeq,
  olmHeadTurnSeq,
  olmMouthTile,
  type PrayerSphereType,
} from './constants';
import {
  buildGreatOlmControls,
  greatOlmOpensAtBarrier,
  OLM_ELEMENT_KEY,
  OLM_SIDE_KEY,
  OLM_START_PHASE_KEY,
} from './controls';
import { DOUSE_ITEM_ANIMATION_ID, type DouseMethod, douseReach, findDouseMethod } from './douse';
import { OLM_FLOOR_INDEX_MAX, olmFacedFloorIndexRange, pickStratifiedFloorTiles } from './floorTargeting';
import {
  chooseHeadAttack,
  type ElementalAttackId,
  type HeadAttackReadyAt,
  initialHeadAttackReadyAt,
  startHeadAttackCooldowns,
} from './headAttacks';
import type { GreatOlmPublicState, OlmCueCut, OlmPartLoc } from './snapshot';

const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();

interface PrayerSphereConfig {
  readonly chatMessage: string;
  readonly chatColor: string;
  readonly requiredPrayer: PrayerType;
  readonly projectileSpotAnim: number;
  readonly hitSpotAnim: number;
}

const PRAYER_SPHERE_CONFIG: Readonly<Record<PrayerSphereType, PrayerSphereConfig>> = {
  magic: {
    chatMessage: 'The Great Olm fires a sphere of magical power your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.blue,
    requiredPrayer: PrayerType.ProtectMagic,
    projectileSpotAnim: OLM_SPOTANIMS.magicSphere,
    hitSpotAnim: OLM_SPOTANIMS.magicSphereHit,
  },
  range: {
    chatMessage: 'The Great Olm fires a sphere of accuracy and dexterity your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.green,
    requiredPrayer: PrayerType.ProtectRange,
    projectileSpotAnim: OLM_SPOTANIMS.rangeSphere,
    hitSpotAnim: OLM_SPOTANIMS.rangeSphereHit,
  },
  melee: {
    chatMessage: 'The Great Olm fires a sphere of aggression your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.red,
    requiredPrayer: PrayerType.ProtectMelee,
    projectileSpotAnim: OLM_SPOTANIMS.meleeSphere,
    hitSpotAnim: OLM_SPOTANIMS.meleeSphereHit,
  },
};

const P1_P2_SPECIALS: readonly OlmClawSpecial[] = [
  OLM_CLAW_SPECIAL.CRYSTAL_BURST,
  OLM_CLAW_SPECIAL.LIGHTNING,
  OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
];

const P3_SPECIALS: readonly OlmClawSpecial[] = [
  OLM_CLAW_SPECIAL.CRYSTAL_BURST,
  OLM_CLAW_SPECIAL.LIGHTNING,
  OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
  OLM_CLAW_SPECIAL.LEFT_HAND_HEAL,
];

/** Solo Normal standard auto max hits by phase (OSRS Wiki infobox & 101 unscaled solo Normal RuneLogs kills). */
const OLM_AUTO_MAX_HIT_P1_P2 = 27;
const OLM_AUTO_MAX_HIT_P3 = 28;
const OLM_AUTO_MAX_HIT_HEAD = 29;
/** Share of a standard auto that gets through the matching protection prayer: floor(raw / 4), a 75% reduction. */
const OLM_AUTO_PROTECTED_SHARE = 0.25;
/** Auto flight: `endDelayCycles = 46 + 5 * chebyshev(mouth tile, player tile)` (great-olm-facts-spec.md). */
const OLM_AUTO_BASE_END_CYCLES = 46;
const OLM_AUTO_CYCLES_PER_TILE = 5;
/**
 * The slower head projectiles (Acid Spray, Life Siphon, Deep Burn, Crystal Bomb): `46 + 10 *
 * chebyshev(mouth tile, target tile)` end cycles (great-olm-facts-spec.md).
 */
const OLM_SLOW_HEAD_PROJECTILE_BASE_END_CYCLES = 46;
const OLM_SLOW_HEAD_PROJECTILE_CYCLES_PER_TILE = 10;
/** Each head attack (standard auto, Prayer Sphere, or phase attack) keeps the current style with a 4/5 chance. */
const OLM_AUTO_STYLE_KEEP_CHANCE = 0.8;
/** Left Claw clenches after taking >= 30 melee damage (floor(600 / 20)) within a fixed 8-tick NULL/SPECIAL bucket while Right Claw lives. */
const OLM_CLENCH_DAMAGE_THRESHOLD = 30;
/** Left Claw clench duration (44 ticks / 26.4 s; RSProx 7360 -> 7362, Wiki, Synq guide). */
const OLM_CLENCH_DURATION_TICKS = 44;
/**
 * Phase 3: a lone downed claw is regained this many ticks after its fall seq (recordings 4/4:
 * `aubQPjl1@6142`, `gUS5-fHs@4911`, `@4947`, `kyaBh0bd@7932`), 34 after a lone lethal hit.
 */
const OLM_CRIPPLE_FALL_TO_REGAIN_TICKS = 33;
/** A down hand's regeneration bar stands from 3 ticks after its fall seq to the regain. */
const OLM_REGEN_BAR_TICKS = OLM_CRIPPLE_FALL_TO_REGAIN_TICKS - 3;
/**
 * The rise seqs start this many ticks after the parts appear (a phase rise or a P3 claw's regain), in
 * the later delayed-action timing the simulator keeps (great-olm-policy.md).
 */
const OLM_RISE_SEQ_DELAY_TICKS = 2;
/** Clench and unclench seqs return to idle this many ticks after they start (later timing: 8/8, 5/5; the other 2). */
const OLM_CLENCH_SEQ_TICKS = 3;
/** A missed magic auto's splash on the player (recordings: height 320). */
const OLM_MAGIC_SPLASH_HEIGHT = 320;
/** The exit's shatter graphic is this many client cycles late (recordings 22/22). */
const OLM_EXIT_SHATTER_GRAPHIC_DELAY_CYCLES = 5;
/** Life Siphon's graphic on a struck player (recordings: height 124). */
const OLM_LIFE_SIPHON_HIT_GRAPHIC_HEIGHT = 124;
/** A fallen part's active object becomes the empty pocket this many ticks after its fall seq (recordings: 44/44 head falls). */
const OLM_FALL_TO_EMPTY_LOC_TICKS = 2;
/**
 * A fallen part's NPC stays, unattackable and idle, until this many ticks after its fall seq
 * ({@link GreatOlmEncounter.removeNpcIfDue}); live kills: claws 275/275, a head that rises again 93/93,
 * the dead head 44/45 (great-olm-facts-spec.md).
 */
const OLM_CLAW_FALL_TO_REMOVAL_TICKS = 3;
const OLM_HEAD_FALL_TO_REMOVAL_TICKS = 2;
const OLM_DEAD_HEAD_FALL_TO_REMOVAL_TICKS = 3;
/** Phase 3 Left Claw Auto-Heal absorption window (16 ticks; https://oldschool.runescape.wiki/w/Great_Olm#Claw_mechanics). */
const OLM_AUTO_HEAL_DURATION_TICKS = 16;
/** A regained claw, and every part after a rise, cannot be attacked for this many ticks. */
const OLM_PART_UNATTACKABLE_TICKS = 6;
/** Minimum delay from a claw's fall to Olm's next 2-tick heartbeat (`3` or `4` ticks: head fall or Left Claw solo grip). */
const OLM_MIN_FALL_DELAY_TICKS = 3;
/**
 * Dedicated RNG salt for Olm's 4-tick room-entry polling clock so it never shifts existing seeded
 * draws (wall, element, auto style, specials, hazards).
 */
const OLM_ROOM_CLOCK_SALT = 0x4f4c4d31;
/**
 * Ticks from Olm's 4-tick room clock first observing a player inside the Mystical Barrier (`y >= 34`)
 * to the P1 spawning parts appearing (`T_detect + 6` -> `7..10` ticks after the crossing tick, matching
 * 46/46 captures across RSProx `sub-843`/`3282`/`3285`/`3389`, outside.wiki, and solo RuneLogs).
 */
const OLM_BARRIER_DETECT_TO_RISE_TICKS = 6;
/**
 * Movement bind after crossing the Mystical Barrier: crossing lands on `b + 0`, movement stays bound
 * on `b + 1` while prayers/gear/potions remain usable, and the player can run north on `b + 2`
 * (RSProx 4/4; solo RuneLogs 37/37: 0 moved on `b + 1`, 19 moved on `b + 2`).
 */
const OLM_BARRIER_POST_CROSS_BIND_TICKS = 2;
/** Spam message emitted on the barrier crossing tick (RSProx 4/4, outside.wiki 4/4). */
const OLM_BARRIER_CROSS_LINE = 'As you pass through the barrier, a sense of dread washes over you.';
/** Northward facing angle while waiting to step through the Mystical Barrier (`+Y`). */
const OLM_NORTH_FACING_ANGLE = 1024;
/** Head fall to the next phase's rise. */
const OLM_FALL_TO_RISE_TICKS = 34;
/** Length of the rise LOC animations (cache 2772 seqs 7335/7383/7350/7354), from {@link OLM_RISE_SEQ_DELAY_TICKS} after the rise. */
const OLM_RISE_ANIM_TICKS = 5;
/** A risen or regained part's active object returns when its rise seq ends. */
const OLM_RISE_TO_ACTIVE_LOC_TICKS = OLM_RISE_SEQ_DELAY_TICKS + OLM_RISE_ANIM_TICKS;
/** The head's top-ups before the Head Phase: from its phase's parts appearing + 6, every 10 ticks ({@link GreatOlmEncounter.topUpHead}). */
const OLM_HEAD_TOP_UP_FIRST_TICKS = 6;
const OLM_HEAD_TOP_UP_INTERVAL_TICKS = 10;
/** Ticks between head actions; after a P2/P3 rise the first action follows the 6t unattackable window by 4t (+10t total). */
const OLM_ACTION_INTERVAL_TICKS = 4;
/**
 * P1's first head action comes this many ticks after its parts appear, one tick after the unattackable
 * window (5/5 RSProx openings, 7/9 outside.wiki recordings, d3mGPAE2M9C0wqIw0EclVA); a risen P1 start
 * (a phase chip, Start 4:1) keeps it from tick 0.
 */
const OLM_P1_FIRST_ACTION_TICKS = 7;
/** Prayer Sphere flight time in solo (6 ticks / 180 cycles; RSProx captures + https://oldschool.runescape.wiki/w/Great_Olm#Standard_Attacks). */
const OLM_PRAYER_SPHERE_DELAY_TICKS = 6;
/** Minimum spacing between Prayer Spheres: blocks +4/+8/+12/+16 ticks (16t CD), earliest next at +20t via catch-up (RuneLogs 1,385 saps). */
const OLM_PRAYER_SPHERE_COOLDOWN_TICKS = 20;
/**
 * Acid Drip pools on cast + 1 through cast + 20 in P1/P2 (live kills: 20 of 26 drips end exactly there,
 * none pools at + 23 or + 24) and through cast + 24 in P3 and the Head Phase, where 11 of 22 reach + 24
 * and 10 end at + 23; the simulator keeps the later end there (great-olm-policy.md).
 */
const OLM_ACID_DRIP_TICKS_P1_P2 = 20;
const OLM_ACID_DRIP_TICKS_EMPOWERED = 24;
/** An acid pool stands this many ticks from its LOC add to its delete: 15 for a drip pool, 14 for a spray pool (RSProx). */
const OLM_ACID_DRIP_POOL_TICKS = 15;
const OLM_ACID_SPRAY_POOL_TICKS = 14;
/** An acid pool hits for 3–6 on the poison splat and poisons at severity 10 (RSProx; Wiki). */
const OLM_ACID_POOL_MIN_DAMAGE = 3;
const OLM_ACID_POOL_MAX_DAMAGE = 6;
const OLM_ACID_POOL_POISON_SEVERITY = 10;
/** Spits per Acid Spray at raid scale 1, weighted as seen in solo kills; larger raids throw more (open question 30). */
const OLM_ACID_SPRAY_COUNT_WEIGHTS: readonly (readonly [count: number, weight: number])[] = [
  [7, 3],
  [8, 9],
  [9, 3],
  [10, 1],
];
const OLM_ACID_DRIP_MESSAGE = 'The Great Olm has smothered you in acid. It starts to drip off slowly.';
/**
 * Lines Olm sends as `<col=ff0000>` (RSProx): Acid Drip's, the Targeted Falling Crystals target line
 * (2/2) and the lightning hit's "You've been electrocuted to the spot!" (19/19).
 */
const OLM_RED_LINE_COLOR = '#ff0000';
/** Lightning bolt damage, typeless: 5–15 in P1/P2, 5–16 (floor(15 * 1.08)) in P3 (90 solo/group Normal RuneLogs single hits). */
const OLM_LIGHTNING_MIN_DAMAGE = 5;
const OLM_LIGHTNING_MAX_DAMAGE_P1_P2 = 15;
const OLM_LIGHTNING_MAX_DAMAGE_P3 = 16;
/** A lightning hit refuses protection prayers while `tick < hitTick + 8` (solo RuneLogs: 0 at +7, 16 at +8; RSProx `sub-820@5484`). */
const OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS = 8;
/** Lightning movement bind: 4 ticks in P1/P2, 6 ticks in P3 (100 Normal RuneLogs hits: 42 P1/P2, 58 P3). */
const OLM_LIGHTNING_BIND_TICKS_P1_P2 = 4;
const OLM_LIGHTNING_BIND_TICKS_P3 = 6;
/** Bolts per Lightning cast, each in its own column: 4 in P1/P2, 5 in P3 (live kills: 118/118, 109/109, 140/140). */
const OLM_LIGHTNING_BOLTS_P1_P2 = 4;
const OLM_LIGHTNING_BOLTS_P3 = 5;
/** Crystal Burst damage, typeless: 20–40 (RSProx 17–34 under 15% DR; main-game solo Normal RuneLogs up to 40). */
const OLM_CRYSTAL_BURST_MIN_DAMAGE = 20;
const OLM_CRYSTAL_BURST_MAX_DAMAGE = 40;
/** Crystal Burst erupts at cast + 4 (solo 3/3; group raids also show + 3; great-olm-policy.md). */
const OLM_CRYSTAL_BURST_ERUPT_TICKS = 4;
/** The shatter `1338` on a Crystal Burst tile as its large crystal goes: delay 0, floor height (439/439 recorded). */
const OLM_CRYSTAL_BURST_SHATTER_AFTER_ERUPT_TICKS = 1;
/** The portal teleports at cast + 8; its damage lands a tick later. */
const OLM_PORTAL_TELEPORT_TICKS = 8;
/** The portal's first floor graphic, so the first sign of its tile, comes at cast + 2. */
const OLM_PORTAL_TILE_SHOWN_TICKS = 2;
/**
 * A falling crystal lands (shatter 1358 and damage) 4 ticks after its wave, the timing the simulator
 * keeps throughout (great-olm-policy.md); recorded group stretches also land at + 3.
 */
const OLM_FALLING_CRYSTAL_LAND_TICKS = 4;
/**
 * The shatter (`1358`) stands 20 units above the floor graphics: recorded `z = -820` on all 4,374,
 * against `-800` for every shadow `1447`, bolt `1356`, portal `1359` and pool `1363`.
 */
const OLM_FALLING_CRYSTAL_SHATTER_HEIGHT = 20;
/**
 * A falling crystal hits 15–25 typeless on its own tile (live kills: 62 isolated on-tile hits span
 * 15–25, at raid scales 1 to 23 with no trend) and 10–16 on the 8 around it.
 */
const OLM_FALLING_CRYSTAL_DAMAGE = { min: 15, max: 25 } as const;
const OLM_FALLING_CRYSTAL_SPLASH_DAMAGE = { min: 10, max: 16 } as const;
/** Falling crystal waves come every 2 ticks, alternating 1 crystal on the player and 3 on random tiles. */
const OLM_CRYSTAL_WAVE_INTERVAL_TICKS = 2;
/** A falling crystal triple: 3 stratified picks over the whole floor (`pickStratifiedFloorTiles`). */
const OLM_TRIPLE_CRYSTAL_COUNT = 3;
/** Transition waves run from the head's fall + 6 through the rise (fall + 34). */
const OLM_TRANSITION_CRYSTALS_AFTER_FALL_TICKS = 6;
/** Life Siphon resolves at cast + 8 whatever the flight time (15/15 recorded casts). */
const OLM_LIFE_SIPHON_RESOLVE_TICKS = 8;
/**
 * Every bomb of a Crystal Bomb cast detonates together at cast + 11, whatever its flight, in the later
 * delayed-action timing the simulator keeps (great-olm-policy.md).
 */
const OLM_CRYSTAL_BOMB_DETONATE_TICKS = 11;
/** Bombs per cast at raid scale 1, the scale the simulator implements (open question 34). */
const OLM_CRYSTAL_BOMB_COUNT = 1;
const OLM_CRYSTAL_BOMB_COUNT_EMPOWERED = 2;
/** `15 * (4 - d)` typeless within 3 tiles of a bomb; the 60 on its own tile is extrapolated (open question 34). */
const OLM_CRYSTAL_BOMB_DAMAGE_PER_RING = 15;
const OLM_CRYSTAL_BOMB_RADIUS = 3;
/** The detonation graphic `40` stands 40 above the floor (RSProx). */
const OLM_CRYSTAL_BOMB_EXPLODE_HEIGHT = 40;
/** Targeted Falling Crystals: 11 drops, from cast + 2 every 2 ticks, in the later delayed-action timing. */
const OLM_TARGETED_CRYSTAL_DROPS = 11;
const OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS = 2;
const OLM_TARGETED_CRYSTAL_INTERVAL_TICKS = 2;
/** A targeted crystal (`1352`, 60 cycles) shatters 2 ticks after its launch. */
const OLM_TARGETED_CRYSTAL_LAND_TICKS = 2;
/** A targeted crystal hits its own tile only, for 10–20 typeless (open question 34). */
const OLM_TARGETED_CRYSTAL_MIN_DAMAGE = 10;
const OLM_TARGETED_CRYSTAL_MAX_DAMAGE = 20;
/** The targeted crystal's shatter `1353` stands 10 above the floor (RSProx). */
const OLM_TARGETED_CRYSTAL_SHATTER_HEIGHT = 10;
/** The head heals five times a Life Siphon's damage (Wiki Great_Olm; recordings). */
const OLM_LIFE_SIPHON_HEAL_MULTIPLIER = 5;
/**
 * Each pool graphic (`1363`, 183 cycles) is re-sent at cast + 3 and + 6, on top of the first one timed to
 * its projectile's landing, in the later delayed-action timing (great-olm-policy.md).
 */
const OLM_LIFE_SIPHON_POOL_RESEND_TICKS: readonly number[] = [3, 6];
const CYCLES_PER_TICK = 30;
/**
 * A head attack or turn seq returns to idle 3 ticks after it starts (solo: 133/133; group raids also
 * show 2, with crystals landing at + 3; great-olm-policy.md).
 */
const OLM_HEAD_ACTION_SEQ_TICKS = 3;

/** Per-tile `fireWallTravel2` (1348) wave slopes from far wall toward Olm (RSProx `MAP_PROJANIM` captures). */
const FLAME_WALL_WAVE_SLOPES = [50, 44, 38, 33, 27, 22, 16, 11, 5] as const;
/**
 * Flame Wall timing in the later delayed-action timing (great-olm-policy.md): the blocking and any leap
 * at cast + 2, the Fire NPCs at + 4, expiry (and the scorch) at + 11. The other timing is + 1, + 3, + 10.
 */
const FLAME_WALL_BLOCK_TICKS = 2;
const FLAME_WALL_FIRE_SPAWN_TICKS = 4;
const FLAME_WALL_EXPIRY_TICKS = 11;
/** Typeless damage of a leap off a wall tile and of the scorch at expiry: group-raid ranges, kept for scale 1 (open question 32). */
const FLAME_WALL_LEAP_DAMAGE = { min: 5, max: 10 } as const;
const FLAME_WALL_SCORCH_DAMAGE = { min: 41, max: 65 } as const;
/** A doused Fire's tile opens a tick after the douse and the Fire goes a tick later (RSProx `sub-3285`). */
const FIRE_DOUSE_UNBLOCK_TICKS = 1;
const FIRE_DOUSE_DESPAWN_TICKS = 2;
/** Deep Burn's pulses ({@link GreatOlmEncounter.stepDeepBurn}). */
const DEEP_BURN_PULSES = 6;
const DEEP_BURN_PULSE_INTERVAL_TICKS = 8;
const DEEP_BURN_DAMAGE = 5;
const DEEP_BURN_STAT_DRAIN = 2;
const DEEP_BURN_SPOT_HEIGHT = 110;
/**
 * The burning player's say on every pulse from the landing tick (RSProx: six a burn, 77 in all), which
 * the client also prints as the player's public chat (live kills: 398 of 398).
 */
const DEEP_BURN_SAY = 'Burn with me!';

const NEIGHBOUR_OFFSETS: readonly Coordinate[] = [
  [-1, 1],
  [0, 1],
  [1, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

/**
 * The tile a falling crystal's projectile starts above: one of the 8 around its target, about evenly
 * (recordings: 4,376/4,376 adjacent; never beyond the side or north walls, sometimes the row south of
 * the floor). Purely visual, so the pick hashes the hazard's sequence number instead of drawing from
 * the fight's RNG.
 */
function fallingCrystalSourceTile(target: Coordinate, hazardSeq: number): Coordinate {
  const options = NEIGHBOUR_OFFSETS.map(([dx, dy]): Coordinate => [target[0] + dx, target[1] + dy]).filter(
    ([x, y]) => x >= OLM_ARENA_RECT.minX && x <= OLM_ARENA_RECT.maxX && y <= OLM_ARENA_RECT.maxY,
  );
  return options[(Math.imul(hazardSeq, 0x9e3779b1) >>> 16) % options.length] ?? target;
}

function olmAutoMaxHit(phase: OlmPhase): number {
  if (phase === 'head') return OLM_AUTO_MAX_HIT_HEAD;
  if (phase === 3) return OLM_AUTO_MAX_HIT_P3;
  return OLM_AUTO_MAX_HIT_P1_P2;
}

function slowHeadProjectileEndCycles(mouth: Coordinate, target: Coordinate): number {
  return (
    OLM_SLOW_HEAD_PROJECTILE_BASE_END_CYCLES +
    OLM_SLOW_HEAD_PROJECTILE_CYCLES_PER_TILE * chebyshevDistance(mouth, target)
  );
}

function olmLightningMaxHit(phase: OlmPhase): number {
  return phase === 3 || phase === 'head' ? OLM_LIGHTNING_MAX_DAMAGE_P3 : OLM_LIGHTNING_MAX_DAMAGE_P1_P2;
}

function olmLightningBindTicks(phase: OlmPhase): number {
  return phase === 3 || phase === 'head' ? OLM_LIGHTNING_BIND_TICKS_P3 : OLM_LIGHTNING_BIND_TICKS_P1_P2;
}

/** Deterministic solo/group portal warp damage: `5 * d` in P1/P2, `floor(5.4 * d)` in empowered P3 (207/207 RuneLogs warps). */
function olmPortalDamage(phase: OlmPhase, distance: number): number {
  return phase === 3 || phase === 'head' ? Math.floor((27 * distance) / 5) : 5 * distance;
}

const PROTECTION_PRAYERS: ReadonlySet<PrayerType> = new Set([
  PrayerType.ProtectMagic,
  PrayerType.ProtectRange,
  PrayerType.ProtectMelee,
]);

interface PendingPrayerSphere {
  readonly sphere: PrayerSphereType;
  readonly impactTick: number;
}

/**
 * Damage fixed earlier that lands on `tick`: an unprotected sphere's (the tick after its impact) and a
 * portal's (the tick after its teleport).
 */
interface PendingHazardDamage {
  readonly tick: number;
  readonly damage: number;
  readonly source: 'OlmPrayerSphere' | 'OlmPortal' | 'OlmDeepBurn';
  /** See {@link EnvironmentalDamage.hpAtCalculation}: set for a hit committed when it was queued. */
  readonly hpAtCalculation?: number;
}

/** An acid pool (LOC `30032`), gone on `expireTick`. */
interface AcidPoolState {
  readonly x: number;
  readonly y: number;
  readonly expireTick: number;
}

/** An Acid Spray spit in flight: its pool appears on `landTick`. */
interface PendingAcidSplash {
  readonly x: number;
  readonly y: number;
  readonly landTick: number;
}

/** Erupts on `eruptTick` (cast + 4, live trigger or real cast alike) and is gone the tick after. */
interface CrystalBurstState {
  readonly x: number;
  readonly y: number;
  readonly eruptTick: number;
}

/** Shown (LOC `29766`) from `landTick`, when its projectile lands; detonates on `explodeTick`. */
interface CrystalBombState {
  readonly x: number;
  readonly y: number;
  readonly landTick: number;
  readonly explodeTick: number;
}

/** On its start tile on `spawnTick`, then one tile a tick along `dy` until it leaves the floor. */
interface LightningBoltState {
  readonly id: string;
  readonly x: number;
  y: number;
  readonly dy: 1 | -1;
  readonly spawnTick: number;
}

interface PortalState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly castTick: number;
}

interface FallingCrystalState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly landTick: number;
  readonly targeted?: boolean;
}

/** A pool is published once its projectile has landed; both resolve together on `resolveTick`. */
interface LifeSiphonState {
  readonly id: string;
  readonly pools: readonly { readonly x: number; readonly y: number; readonly visibleFromTick: number }[];
  readonly resolveTick: number;
}

/** The next falling crystal wave, the last tick a wave may fall, and whether the next wave is the single one. */
interface CrystalWaveSchedule {
  nextTick: number;
  readonly endTick: number;
  single: boolean;
}

/** A Fire (NPC 7558) standing on one wall tile. */
interface FlameWallFire {
  readonly actorId: string;
  readonly tile: Coordinate;
}

/**
 * A Flame Wall cast on `castTick`: its 20 tiles (`x = 28..37` on `corridorY ± 1`) block from cast + 2
 * (`blocked`), carry a Fire each from cast + 4 (`spawned`) and expire at cast + 11. A tile whose Fire
 * was doused or is otherwise gone (`openTiles`) stops blocking.
 */
interface FlameWallState {
  readonly corridorY: number;
  readonly castTick: number;
  readonly tiles: readonly Coordinate[];
  readonly fires: FlameWallFire[];
  readonly openTiles: Set<string>;
  blocked: boolean;
  spawned: boolean;
}

/** Whether `fw` closes `(x, y)`: one of its tiles, once it blocks, unless that tile has opened. */
function wallBlocksTile(fw: FlameWallState, x: number, y: number): boolean {
  return fw.blocked && !fw.openTiles.has(tileKey(x, y)) && fw.tiles.some(([tx, ty]) => tx === x && ty === y);
}

/** A doused Fire: its tile opens on `unblockTick`, and the Fire goes on `despawnTick`. */
interface PendingDouse {
  readonly actorId: string;
  readonly tile: Coordinate;
  readonly unblockTick: number;
  readonly despawnTick: number;
}

interface VisualBatch {
  readonly animations: EncounterClipCue[];
  readonly projectiles: NpcProjectileCue[];
  readonly graphics: EncounterGraphicCue[];
}

interface PartAnimState {
  seqId: number;
  seqStartTick: number;
  returnTick: number | null;
  returnSeqId: number | null;
  /** A one-shot that starts on a later tick: a claw's fall waits for its death processing. */
  deferred: { seqId: number; startTick: number; durationTicks: number; idleSeqId: number } | null;
}

const createVisualBatch = (): VisualBatch => ({ animations: [], projectiles: [], graphics: [] });

/** A Douse with nothing that will do (live kills: 20 of 20 failures, each after walking beside the Fire). */
const DOUSE_FAILED_LINE = "The magical fire doesn't seem likely to be affected by anything you're carrying.";

/** Douse projectiles fly from cycle 51 to 60 and impacts land at 60, whatever the distance (`douse.ts`). */
const DOUSE_PROJECTILE_START_CYCLES = 51;
const DOUSE_IMPACT_CYCLES = 60;

/**
 * A Douse as the player is seen to do it: the method's seq (and a spell's cast graphic at height 92),
 * then a spell's projectile and its impact on the Fire's tile.
 */
function emitDouseVisuals(tickEvents: TickEvents, player: PlayerActor, fire: Coordinate, method: DouseMethod): void {
  if (method.kind === 'item') {
    tickEvents.emit({ type: 'spell_self_cast', animationId: DOUSE_ITEM_ANIMATION_ID, spotAnimId: -1 });
    return;
  }
  const { spell } = method;
  tickEvents.emit({ type: 'spell_self_cast', animationId: spell.castAnimationId, spotAnimId: -1 });
  const fireCenter: Coordinate = [fire[0] + 0.5, fire[1] + 0.5];
  const projectiles: NpcProjectileCue[] =
    spell.projectileId < 0
      ? []
      : [
          {
            spotAnimId: spell.projectileId,
            sourcePosition: spell.projectileFromTarget ? fireCenter : npcProjectileSource(player),
            target: { kind: 'tile', position: [...fire] },
            startDelayCycles: DOUSE_PROJECTILE_START_CYCLES,
            endDelayCycles: DOUSE_IMPACT_CYCLES,
            slope: 16,
            startOffset: 64,
            startHeight: 172,
            endHeight: spell.projectileEndHeight,
          },
        ];
  const graphics: EncounterGraphicCue[] = [
    tileGraphic(spell.impactSpotAnimId, fire[0], fire[1], DOUSE_IMPACT_CYCLES, spell.impactHeight),
  ];
  if (spell.castSpotAnimId >= 0) {
    graphics.unshift({
      spotAnimId: spell.castSpotAnimId,
      target: { kind: 'attached', actorId: player.id },
      delayCycles: 0,
      height: 92,
    });
  }
  emitEncounterVisual(tickEvents, { animations: [], projectiles, graphics });
}

function tileGraphic(spotAnimId: number, x: number, y: number, delayCycles = 0, height = 0): EncounterGraphicCue {
  return { spotAnimId, target: { kind: 'tile', position: [x, y] }, delayCycles, height };
}

/**
 * Targeted Falling Crystals' red aura `246` on the target (RSProx), at each of its nominal pulses. In the game
 * other player graphics can displace a pulse; the simulator sends every pulse (great-olm-policy.md).
 */
function targetedCrystalAura(actorId: string): EncounterGraphicCue {
  return {
    spotAnimId: OLM_SPOTANIMS.targetedCrystalAura,
    target: { kind: 'attached', actorId },
    delayCycles: 0,
    height: 0,
  };
}

function emitGameMessage(tickEvents: TickEvents, text: string, color?: string): void {
  tickEvents.emit({
    type: 'game_message',
    kind: 'game',
    segments: [color ? { text, color } : { text }],
  });
}

type OlmPart = 'head' | 'leftClaw' | 'rightClaw';

/**
 * Which wall object a part shows (its LOC): the game swaps objects on its own timeline, separate from
 * the part's seqs. `next` takes over from its tick.
 */
interface PartLocState {
  kind: OlmPartLoc;
  next: { readonly kind: OlmPartLoc; readonly tick: number } | null;
}

function partLocAt(loc: PartLocState, tick: number): OlmPartLoc {
  return loc.next !== null && tick >= loc.next.tick ? loc.next.kind : loc.kind;
}

function createPartAnim(seqId: number, seqStartTick = 0): PartAnimState {
  return { seqId, seqStartTick, returnTick: null, returnSeqId: null, deferred: null };
}

/** A phase id as the `Start at` choices and the phase chips write it (`OLM_PHASE_CHOICES`). */
function parseOlmPhase(value: unknown): OlmPhase | null {
  if (value === '1') return 1;
  if (value === '2') return 2;
  if (value === '3') return 3;
  if (value === 'head') return 'head';
  return null;
}

function parseStartPhase(value: unknown): OlmPhase {
  return parseOlmPhase(value) ?? 1;
}

function parseSidePreference(value: unknown): OlmSidePreference {
  if (value === 'west' || value === 'random') return value;
  return 'east';
}

const OLM_CLAW_REGEN_ACTOR_IDS = { left: OLM_LEFT_CLAW_REGEN_ACTOR_ID, right: OLM_RIGHT_CLAW_REGEN_ACTOR_ID } as const;

function parseElementPreference(value: unknown): OlmElement | 'random' {
  return isOlmElement(value) ? value : 'random';
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

function drawRoomClockOffset(encounterSeed: number): number {
  const next = mulberry32((encounterSeed ^ OLM_ROOM_CLOCK_SALT) >>> 0);
  return Math.floor(next() * OLM_ACTION_INTERVAL_TICKS);
}

function isSameTile(a: Readonly<Coordinate>, b: Readonly<Coordinate>): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export class GreatOlmEncounter implements Encounter {
  readonly kind = GREAT_OLM_KIND;
  readonly runStartMechanicsKeys = [OLM_START_PHASE_KEY, OLM_SIDE_KEY, OLM_ELEMENT_KEY, 'olmMageHandDead'] as const;

  private encounterSeed: number;
  private random: () => number;
  private outcome: EncounterOutcome = { phase: 'active' };
  private readonly definitions = new NpcDefinitionCollection([
    olmHeadDefinition.register(undefined),
    olmLeftClawDefinition.register(undefined),
    olmRightClawDefinition.register(undefined),
    olmFireWallDefinition.register(undefined),
  ]);

  // Run configuration (from mechanics)
  private startPhaseOption: OlmPhase = 1;
  private sidePreference: OlmSidePreference = 'east';
  private elementPreference: OlmElement | 'random' = 'random';
  private startWithMageHandDead = false;
  /** The setup choices `configureRunStart` last opened the run on, until a reset. */
  private configuredSetup: string | null = null;
  /**
   * Whether `createNpcs` has opened this run's world (since construction or the last reset): a tick-zero
   * setup change then rebuilds the opening in it (`configureRunStart`). A P1 start opens it empty.
   */
  private npcsOpened = false;

  // Encounter state
  private phase: OlmPhase = 1;
  private side: OlmSide = 'east';
  private element: OlmElementState = 'acid';
  private headDirection: OlmHeadDirection = 'MIDDLE';
  private cycleStep: OlmCycleStep = OLM_CYCLE_STEP.AUTO_1;
  private specialIndex = 0;
  /** Each claw's latest fall seq tick (`handleClawDefeated`). */
  private clawFallTicks = { left: Number.NEGATIVE_INFINITY, right: Number.NEGATIVE_INFINITY };
  /**
   * A regained P3 Left Claw is rising until this tick (its active LOC): it neither casts nor uses up a
   * SPECIAL step before then (`reviveClaw`).
   */
  private leftClawRiseEndTick = Number.NEGATIVE_INFINITY;
  private shiftedAuto = false;
  private headActionTimer = OLM_P1_FIRST_ACTION_TICKS;
  /** Non-splash hit registered on Olm's LEFT side (Right Claw / Mage hand) since the last 4-tick check. */
  private leftSideHit = false;
  /** Non-splash hit registered on Olm's RIGHT side (Left Claw / Melee hand) since the last 4-tick check. */
  private rightSideHit = false;
  private lastAutoStyle: 'magic' | 'range' = 'magic';

  private transitionTicks = 0;
  /** True while a P1 start waits outside the Mystical Barrier (`y <= 32`) before the player enters. */
  private awaitingBarrierEntry = false;
  /** Deferred crossing after arriving on `[31..34, 32]` while moving (`p_arrivedelay`, 1-tick pause). */
  private pendingBarrierPass: { readonly tick: number; readonly x: number } | null = null;
  /** The tick after a crossing (`b + 1`), when an idle player turns back to the Mystical Barrier. */
  private barrierTurnTick: number | null = null;
  /** Seeded phase (0..3) of Olm's 4-tick room clock that detects barrier crossings. */
  private roomClockOffset = 0;
  /** Scheduled P1 rise tick once the player crosses the Mystical Barrier (`b + 7..10`). */
  private openingRiseTick: number | null = null;
  /** An in-room P1 start (explicit `startPos` with `y >= 34`) opens on empty pockets and rises on tick 1. */
  private openingRiseDue = false;
  private risingTicks = 0;
  /** The tick the Head Phase starts on, once P3's last claw is down. */
  private headPhaseStartTick: number | null = null;
  private isComplete = false;

  // Body part logical states & LOC animations
  private headState: 'active' | 'hidden' | 'fallen' = 'active';
  private headAnim: PartAnimState = createPartAnim(OLM_SEQS.headNormal.idleMiddle);
  private partLocs: Record<OlmPart, PartLocState> = {
    head: { kind: 'active', next: null },
    leftClaw: { kind: 'active', next: null },
    rightClaw: { kind: 'active', next: null },
  };

  private leftClawState: 'active' | 'clenched' | 'crippled' | 'defeated' | 'hidden' = 'active';
  private leftClawClenchTicks = 0;
  private leftClawCrippleTicks = 0;
  /** Auto-Heal turns hits into healing on ticks `[start, end]` (cast + 1 through cast + 16). */
  private leftClawAutoHealStartTick = Number.NEGATIVE_INFINITY;
  private leftClawAutoHealEndTick = Number.NEGATIVE_INFINITY;
  /** Melee damage taken by the Left Claw since the last NULL/SPECIAL step. */
  private leftClawWindowDamage = 0;
  /** True once Left Claw has retracted into its gripping stance (`7363`/`7364` -> `7365`) after Mage Hand falls. */
  private leftClawGripping = false;
  private leftClawAnim: PartAnimState = createPartAnim(OLM_SEQS.leftClaw.idle);

  private rightClawState: 'active' | 'crippled' | 'defeated' | 'hidden' = 'active';
  private rightClawCrippleTicks = 0;
  private rightClawAnim: PartAnimState = createPartAnim(OLM_SEQS.rightClaw.idle);

  /** Each fallen part's NPC instance, or a regen bar going with one, and the tick it is removed ({@link removeNpcIfDue}). */
  private partRemovalTicks = new Map<NpcActor, number>();
  /** The tick this phase's head appeared: its top-ups before the Head Phase count from it ({@link topUpHead}). */
  private headTopUpAnchorTick = 0;
  /** The head's heal from each Life Siphon hit landed this tick, applied with its cues in `processPostTick`. */
  private landedLifeSiphonHeals: number[] = [];
  /** The head's death: its fall seq tick, the exit's and the win's (`completeVictory`). */
  private victory: { readonly fallTick: number; readonly exitTick: number; readonly completionTick: number } | null =
    null;
  /** The cues the renderer drops, issued before a rebuild or the head's death (`OlmCueCut`). */
  private cueCut: OlmCueCut | null = null;

  // Cooldowns
  private phaseHeadAttackCount = 0;
  /** Elemental and Life Siphon readiness, on the `phaseHeadAttackCount` clock (`headAttacks.ts`). */
  private headAttackReadyAt: HeadAttackReadyAt = initialHeadAttackReadyAt();
  private prayerSphereCooldown = 0;

  private burnTicksRemaining = 0;
  /** The tick a Deep Burn in flight lands and starts the burn ({@link stepDeepBurn}). */
  private deepBurnLandTick: number | null = null;
  /** Targeted Falling Crystals still to drop, the next on `nextTargetedCrystalTick`. */
  private targetedCrystalsRemaining = 0;
  private nextTargetedCrystalTick = Number.POSITIVE_INFINITY;

  // Active hazards
  /** Restarts with every run: ids, and the falling crystals' drop tiles hashed from them, must replay. */
  private nextHazardId = 1;
  private pendingSpheres: PendingPrayerSphere[] = [];
  private pendingHazardDamage: PendingHazardDamage[] = [];
  /** Spheres requested by the practice trigger, launched in the next NPC band. */
  private queuedDebugSpheres: PrayerSphereType[] = [];
  /** The Acid Drip on the player: pools are added after `castTick` through `endTick`. */
  private acidDrip: { readonly castTick: number; readonly endTick: number } | null = null;
  private pendingAcidSplashes: PendingAcidSplash[] = [];
  private acidPools: AcidPoolState[] = [];
  /** The rise's element line is due in the next NPC band (a run start or phase jump has no tick events). */
  private elementLinePending = false;
  private crystalBursts: CrystalBurstState[] = [];
  private crystalBombs: CrystalBombState[] = [];
  private lightningBolts: LightningBoltState[] = [];
  private portals: PortalState[] = [];
  private fallingCrystals: FallingCrystalState[] = [];
  private crystalWaves: CrystalWaveSchedule | null = null;
  private lifeSiphons: LifeSiphonState[] = [];
  private flameWalls: FlameWallState[] = [];
  private pendingDouses: PendingDouse[] = [];
  /** A Flame Wall hit the player this tick; the leap waits for their own turn ({@link finishFlameWallLeap}). */
  private flameWallLeapDue = false;
  /** The tiles every blocking Flame Wall closes, less its open ones ({@link rebuildBlockedFireTiles}). */
  private readonly blockedFireTiles = new Set<string>();

  constructor(encounterSeed = Math.floor(Math.random() * 0x100000000)) {
    this.encounterSeed = seedsSchema.parse({ encounterSeed }).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.roomClockOffset = drawRoomClockOffset(this.encounterSeed);
    this.initializeFreshState(0, OLM_PLAYER_START[1]);
  }

  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>> = {}): Coordinate {
    return greatOlmOpensAtBarrier(mechanics) ? [...OLM_PLAYER_START] : [...OLM_ARENA_PLAYER_START];
  }

  getIntroConfig(): null {
    return null;
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.definitions;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return { ...buildGreatOlmControls().defaultMechanicsConfig };
  }

  getArenaConfig(): ArenaConfig {
    const wallEmpty =
      this.awaitingBarrierEntry || this.openingRiseTick !== null || this.openingRiseDue || this.transitionTicks > 0;
    return buildOlmArenaConfig(wallEmpty ? null : this.side, this.blockedFireTiles);
  }

  refineArenaConfig(): ArenaConfig {
    return this.getArenaConfig();
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  getNpcDamageSourceLabel(sourceId?: string): string {
    if (sourceId === OLM_LEFT_CLAW_ACTOR_ID) return 'GreatOlmLeftClaw';
    if (sourceId === OLM_RIGHT_CLAW_ACTOR_ID) return 'GreatOlmRightClaw';
    return 'GreatOlm';
  }

  getSeeds(): Record<string, unknown> {
    return { encounterSeed: this.encounterSeed };
  }

  reset(seeds?: Record<string, unknown>): void {
    if (seeds !== undefined) {
      this.encounterSeed = seedsSchema.parse(seeds).encounterSeed;
    } else {
      this.encounterSeed = Math.floor(Math.random() * 0x100000000);
    }
    this.random = mulberry32(this.encounterSeed);
    this.roomClockOffset = drawRoomClockOffset(this.encounterSeed);
    this.outcome = { phase: 'active' };
    this.configuredSetup = null;
    this.npcsOpened = false;
    this.initializeFreshState(0, OLM_PLAYER_START[1]);
    this.reinstallArenaConfig();
  }

  /**
   * Opens the run on its setup. The engine also calls this on every tick-zero mechanics change, so an
   * unchanged setup keeps the run as it stands (a practice phase chip's fight included); a changed one
   * rebuilds the opening. At construction and reset the world is not opened yet and `createNpcs`
   * supplies its parts.
   */
  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx?: EncounterRunStartContext): void {
    const startPhase = parseStartPhase(mechanics[OLM_START_PHASE_KEY]);
    const side = parseSidePreference(mechanics[OLM_SIDE_KEY]);
    const element = parseElementPreference(mechanics[OLM_ELEMENT_KEY]);
    const mageHandDead = mechanics.olmMageHandDead === true;
    const setup = `${startPhase}|${side}|${element}|${mageHandDead}`;
    if (setup === this.configuredSetup) return;
    const prevOpensAtBarrier = this.startPhaseOption === 1 && !this.startWithMageHandDead;
    const nextOpensAtBarrier = startPhase === 1 && !mageHandDead;
    this.configuredSetup = setup;
    this.startPhaseOption = startPhase;
    this.sidePreference = side;
    this.elementPreference = element;
    this.startWithMageHandDead = mageHandDead;

    // Relocate between the outside-barrier start and the in-room start on a tick-zero setup switch,
    // leaving explicit custom test/replay start tiles untouched.
    if (ctx && this.npcsOpened && prevOpensAtBarrier !== nextOpensAtBarrier) {
      const currentPos = ctx.world.getPlayer()?.position;
      if (currentPos && (isSameTile(currentPos, OLM_PLAYER_START) || isSameTile(currentPos, OLM_ARENA_PLAYER_START))) {
        ctx.placePlayer(this.getDefaultPlayerStart(mechanics));
      }
    }

    const playerY =
      ctx?.world.getPlayer()?.position[1] ?? (nextOpensAtBarrier ? OLM_PLAYER_START[1] : OLM_ARENA_PLAYER_START[1]);

    this.random = mulberry32(this.encounterSeed);
    this.roomClockOffset = drawRoomClockOffset(this.encounterSeed);
    this.outcome = { phase: 'active' };
    this.initializeFreshState(0, playerY);
    this.reinstallArenaConfig();

    if (!ctx || !this.npcsOpened) return;
    for (const npc of ctx.world.getNpcs()) ctx.despawnNpc(npc.id);
    for (const npc of this.createNpcs()) ctx.spawnNpc(npc);
  }

  /** The opening's parts: none for a P1 start (waiting outside the barrier, or rising on tick 1). */
  createNpcs(): NpcActor[] {
    this.npcsOpened = true;
    if (this.awaitingBarrierEntry || this.openingRiseDue) return [];
    return this.buildWallNpcs(this.phase !== 'head', this.phase !== 'head' && !this.startWithMageHandDead, 0);
  }

  private buildWallNpcs(includeLeftClaw: boolean, includeRightClaw: boolean, addedTick: number): NpcActor[] {
    const spawns = OLM_NPC_SPAWNS[this.side];
    const actors = [createOlmHeadActor({ position: spawns.head, facingAngle: spawns.facingAngle, addedTick })];
    if (includeLeftClaw) {
      actors.push(createOlmLeftClawActor({ position: spawns.leftClaw, facingAngle: spawns.facingAngle, addedTick }));
    }
    if (includeRightClaw) {
      actors.push(createOlmRightClawActor({ position: spawns.rightClaw, facingAngle: spawns.facingAngle, addedTick }));
    }
    return actors;
  }

  private resetCycleState(): void {
    this.headDirection = 'MIDDLE';
    this.cycleStep = OLM_CYCLE_STEP.AUTO_1;
    this.specialIndex = 0;
    this.leftClawRiseEndTick = Number.NEGATIVE_INFINITY;
    this.shiftedAuto = false;
    this.headActionTimer = this.phase === 1 ? OLM_P1_FIRST_ACTION_TICKS : OLM_ACTION_INTERVAL_TICKS;
    this.leftSideHit = false;
    this.rightSideHit = false;
  }

  private resetClawTimers(): void {
    this.clawFallTicks = { left: Number.NEGATIVE_INFINITY, right: Number.NEGATIVE_INFINITY };
    this.leftClawClenchTicks = 0;
    this.leftClawCrippleTicks = 0;
    this.endLeftClawAutoHeal();
    this.leftClawWindowDamage = 0;
    this.leftClawGripping = false;
    this.rightClawCrippleTicks = 0;
  }

  /**
   * Ticks from a claw's defeat (now) to Olm's next 2-tick heartbeat at least 3 ticks after the claw's
   * fall seq, which starts `fallOffset` (0 or 1) ticks after the defeat (`onNpcDefeated`). Recordings:
   * 42/42 P1/P2 head falls and 48/48 grips from the fall seq (great-olm-facts-spec.md).
   */
  private transitionFallDelay(fallOffset: number): number {
    // Heartbeats are the ticks whose action timer is even; the timer drops by one a tick.
    const delay = OLM_MIN_FALL_DELAY_TICKS + fallOffset;
    return (this.headActionTimer + delay) % 2 === 0 ? delay : delay + 1;
  }

  /** True once Mage Hand is down (defeated or P3-crippled) and its 3-tick fall animation (`7352`) has completed. */
  private hasRightClawFallen(): boolean {
    return (
      this.rightClawState !== 'active' && this.rightClawAnim.returnTick === null && this.rightClawAnim.deferred === null
    );
  }

  /** True while Left Claw is still up (open or clenched) and has not yet retracted into its gripping stance. */
  private canLeftClawStartGripping(tick: number): boolean {
    // A rising regained claw grips once its rise is over (the grip would cut the rise seq).
    return (
      !this.leftClawGripping &&
      tick >= this.leftClawRiseEndTick &&
      (this.leftClawState === 'active' || this.leftClawState === 'clenched')
    );
  }

  /** Retract Left Claw into its gripping stance (`7363` open / `7364` clenched -> `7365`), lifting any active clench. */
  private enterLeftClawGripping(ctx: EncounterContext): void {
    const wasClenched = this.leftClawState === 'clenched';
    if (wasClenched) {
      this.leftClawState = 'active';
      this.liftLeftClawAttackBlock(ctx);
      this.leftClawClenchTicks = 0;
    }
    this.leftClawWindowDamage = 0;
    this.leftClawGripping = true;
    const seqId = wasClenched ? OLM_SEQS.leftClaw.crippleFromClench : OLM_SEQS.leftClaw.crippleFromOpen;
    this.setPartOneShotAnim(this.leftClawAnim, seqId, ctx.tick, 3, OLM_SEQS.leftClaw.crippledIdle);
  }

  private endLeftClawAutoHeal(): void {
    this.leftClawAutoHealStartTick = Number.NEGATIVE_INFINITY;
    this.leftClawAutoHealEndTick = Number.NEGATIVE_INFINITY;
  }

  private isLeftClawAutoHealing(tick: number): boolean {
    return tick >= this.leftClawAutoHealStartTick && tick <= this.leftClawAutoHealEndTick;
  }

  private initPartStatesForPhase(tick: number, mageHandDead: boolean): void {
    const empowered = this.isEmpowered();
    this.resetClawTimers();
    this.headState = 'active';
    this.headAnim = createPartAnim(olmHeadIdleSeq('MIDDLE', empowered), tick);

    this.setPartLoc('head', tick, 'active');
    this.setPartLoc('leftClaw', tick, this.phase === 'head' ? 'empty' : 'active');
    this.setPartLoc('rightClaw', tick, this.phase === 'head' || mageHandDead ? 'empty' : 'active');
    if (this.phase === 'head') {
      this.leftClawState = 'defeated';
      this.rightClawState = 'defeated';
      this.leftClawAnim = createPartAnim(OLM_SEQS.leftClaw.hidden, tick);
      this.rightClawAnim = createPartAnim(OLM_SEQS.rightClaw.hidden, tick);
      // A direct start's waves open single with the head's first action (`completeNpcBand`), so singles
      // fall on its action beat and triples between, as after a P3 final stand (`enterHeadPhase`).
      this.crystalWaves = null;
    } else {
      this.rightClawState = mageHandDead ? 'defeated' : 'active';
      this.rightClawAnim = createPartAnim(mageHandDead ? OLM_SEQS.rightClaw.hidden : OLM_SEQS.rightClaw.idle, tick);
      this.leftClawState = 'active';
      this.leftClawGripping = mageHandDead;
      this.leftClawAnim = createPartAnim(this.leftClawIdleSeq(), tick);
    }
  }

  private initializeFreshState(tick: number, playerY = OLM_PLAYER_START[1]): void {
    this.phase = this.startPhaseOption;
    this.side = this.chooseSide();
    this.element = this.chooseElement(this.phase);
    this.resetCycleState();
    this.lastAutoStyle = this.drawAutoStyle();
    this.headTopUpAnchorTick = tick;

    this.transitionTicks = 0;
    this.pendingBarrierPass = null;
    this.barrierTurnTick = null;
    this.openingRiseTick = null;
    this.risingTicks = 0;
    this.headPhaseStartTick = null;
    this.isComplete = false;
    this.victory = null;
    this.cueCut = null;
    this.partRemovalTicks.clear();

    this.resetCooldowns();
    this.clearAllHazardState();
    this.nextHazardId = 1;
    const opensWithRise = this.opensWithRise();
    this.awaitingBarrierEntry = opensWithRise && playerY < OLM_ENTRANCE_Y;
    this.openingRiseDue = opensWithRise && !this.awaitingBarrierEntry;
    this.elementLinePending = !opensWithRise && this.element !== 'empowered';
    if (opensWithRise) this.clearWall(tick);
    else this.initPartStatesForPhase(tick, this.startWithMageHandDead);
  }

  /**
   * Whether the run opens on empty pockets, its parts rising on the first tick: a P1 start does, as the
   * game's does (RSProx `sub-843`, `sub-3282`, `sub-3285`, `sub-3389`); Start 4:1 and the other phases
   * open already risen. Tests of the fight past its opening override it to open P1 risen.
   */
  protected opensWithRise(): boolean {
    return this.phase === 1 && !this.startWithMageHandDead;
  }

  /** No part on the wall: the empty pockets before a P1 start's rise. */
  private clearWall(tick: number): void {
    this.resetClawTimers();
    this.headState = 'hidden';
    this.leftClawState = 'hidden';
    this.rightClawState = 'hidden';
    this.headAnim = createPartAnim(OLM_SEQS.headNormal.hidden, tick);
    this.leftClawAnim = createPartAnim(OLM_SEQS.leftClaw.hidden, tick);
    this.rightClawAnim = createPartAnim(OLM_SEQS.rightClaw.hidden, tick);
    for (const part of ['head', 'leftClaw', 'rightClaw'] as const) this.setPartLoc(part, tick, 'empty');
  }

  private resetCooldowns(): void {
    this.phaseHeadAttackCount = 0;
    this.headAttackReadyAt = initialHeadAttackReadyAt();
    this.prayerSphereCooldown = 0;
  }

  private clearAllHazardState(): void {
    this.pendingSpheres = [];
    this.pendingHazardDamage = [];
    this.queuedDebugSpheres = [];
    this.landedLifeSiphonHeals = [];
    this.acidDrip = null;
    this.pendingAcidSplashes = [];
    this.acidPools = [];
    this.burnTicksRemaining = 0;
    this.deepBurnLandTick = null;
    this.targetedCrystalsRemaining = 0;
    this.nextTargetedCrystalTick = Number.POSITIVE_INFINITY;
    this.crystalBursts = [];
    this.crystalBombs = [];
    this.lightningBolts = [];
    this.portals = [];
    this.fallingCrystals = [];
    this.crystalWaves = null;
    this.lifeSiphons = [];
    this.flameWalls = [];
    this.pendingDouses = [];
    this.flameWallLeapDue = false;
    this.blockedFireTiles.clear();
  }

  private isEmpowered(): boolean {
    return this.phase === 3 || this.phase === 'head';
  }

  private chooseSide(): OlmSide {
    if (this.sidePreference === 'east') return 'east';
    if (this.sidePreference === 'west') return 'west';
    return this.random() < 0.5 ? 'east' : 'west';
  }

  private chooseElement(phase: OlmPhase, previous?: OlmElementState): OlmElementState {
    if (phase === 3 || phase === 'head') return 'empowered';
    if (this.elementPreference !== 'random') return this.elementPreference;
    const pool = OLM_ELEMENTS.filter((candidate) => candidate !== previous);
    const candidates = pool.length > 0 ? pool : OLM_ELEMENTS;
    return candidates[Math.floor(this.random() * candidates.length)];
  }

  private reinstallArenaConfig(): void {
    setArenaConfig(this.getArenaConfig(), getArenaAllowUnboundedFallback());
  }

  private setPartOneShotAnim(
    anim: PartAnimState,
    seqId: number,
    tick: number,
    durationTicks: number,
    idleSeqId: number,
  ): void {
    anim.seqId = seqId;
    anim.seqStartTick = tick;
    anim.returnTick = tick + durationTicks;
    anim.returnSeqId = idleSeqId;
    anim.deferred = null;
  }

  /** {@link setPartOneShotAnim} from `startTick`, which may be later than `tick` (the current one). */
  private schedulePartOneShotAnim(
    anim: PartAnimState,
    seqId: number,
    startTick: number,
    tick: number,
    durationTicks: number,
    idleSeqId: number,
  ): void {
    if (startTick <= tick) {
      this.setPartOneShotAnim(anim, seqId, tick, durationTicks, idleSeqId);
    } else {
      anim.deferred = { seqId, startTick, durationTicks, idleSeqId };
    }
  }

  /**
   * The part shows `kind` from now (`null` keeps the object it shows now) and, if given, `next` from its
   * tick (timings: great-olm-policy.md, Wall Objects).
   */
  private setPartLoc(part: OlmPart, tick: number, kind: OlmPartLoc | null, next?: PartLocState['next']): void {
    const loc = this.partLocs[part];
    loc.kind = kind ?? partLocAt(loc, tick);
    loc.next = next ?? null;
  }

  private setPartIdleAnim(anim: PartAnimState, seqId: number, tick: number): void {
    anim.seqId = seqId;
    anim.seqStartTick = tick;
    anim.returnTick = null;
    anim.returnSeqId = null;
    anim.deferred = null;
  }

  private tickPartAnimReturn(anim: PartAnimState, tick: number): void {
    const deferred = anim.deferred;
    if (deferred !== null && tick >= deferred.startTick) {
      this.setPartOneShotAnim(anim, deferred.seqId, tick, deferred.durationTicks, deferred.idleSeqId);
      return;
    }
    if (anim.returnTick !== null && tick >= anim.returnTick && anim.returnSeqId !== null) {
      anim.seqId = anim.returnSeqId;
      anim.seqStartTick = tick;
      anim.returnTick = null;
      anim.returnSeqId = null;
    }
  }

  getEngineRules(): EncounterEngineRules {
    return {
      multiCombat: true,
      validateAttack: (_attackKind: AttackKind, targetId: ActorId) => {
        // Fire Wall NPCs (7558) are doused via npcInteraction rather than attacked.
        if (targetId.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX)) return false;
        if (this.transitionTicks > 0 || this.isComplete) return false;
        return null;
      },
      resolveTargetHitDamage: (params, ctx) => this.resolvePlayerHitOnOlm(params, ctx.tick),
      // Thrall hits take the same part rules (ghost thralls, `outside-wiki-cox` recordings: see `resolvePlayerHitOnOlm`).
      resolveCreditedTargetHits: true,
      onPlayerDamageTaken: (info) => (info.source === 'OlmLifeSiphon' ? this.onLifeSiphonHit(info) : null),
    };
  }

  /**
   * A Life Siphon hit that landed: "Your health is sapped!" with it, and the head heals five times the
   * damage on the same tick (recordings 10/10), in `processPostTick`, which can emit its heal splat.
   */
  private onLifeSiphonHit(info: EncounterPlayerDamageInfo): HookResult {
    // Five times the HP it took: no more than the player had.
    this.landedLifeSiphonHeals.push(OLM_LIFE_SIPHON_HEAL_MULTIPLIER * Math.min(info.hpBefore, info.effectiveDamage));
    return { gameMessage: [{ text: 'Your health is sapped!' }] };
  }

  acceptsInput(input: EncounterInput, ctx: EncounterEngineContext): boolean {
    if (input.kind === 'locInteraction') {
      if (input.key !== OLM_BARRIER_KEY) return false;
      const player = ctx.world.getPlayer();
      return player?.alive === true && player.position[1] < OLM_BARRIER_Y && this.pendingBarrierPass === null;
    }
    return input.kind === 'npcInteraction' && this.isDousableFire(input.targetId, ctx.world);
  }

  getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return OLM_LOC_INTERACTIONS;
  }

  /**
   * `Quick-pass` on the Mystical Barrier (`29879`, `[31..34, 33]`): follows OSRS `p_arrivedelay`.
   * Arriving at `[31..34, 32]` on a movement tick pauses 1 tick before crossing (RSProx `sub-3282`,
   * `sub-3285`, `sub-3389`, `sub-843`, 4/4); clicking while already standing on `[31..34, 32]` crosses
   * on the click-processing tick itself (outside.wiki 4/4).
   */
  onLocInteraction(input: EncounterLocInteraction, ctx: EncounterContext): void {
    if (input.key !== OLM_BARRIER_KEY) return;
    const player = ctx.world.getPlayer();
    if (!player?.alive || player.position[1] !== OLM_BARRIER_APPROACH_Y || this.pendingBarrierPass !== null) return;
    const movedThisTick =
      player.previousPosition[0] !== player.position[0] || player.previousPosition[1] !== player.position[1];
    if (movedThisTick) {
      player.facing = OLM_NORTH_FACING_ANGLE;
      this.pendingBarrierPass = { tick: ctx.tick + 1, x: player.position[0] };
      ctx.bindPlayerMovementUntil(ctx.tick + 2);
      return;
    }
    this.crossMysticalBarrier(ctx, player.position[0]);
  }

  /**
   * Walks the player across the Mystical Barrier (`(x, 32) -> (x, 34)`), binds movement through the
   * following tick (`b + 1`, free on `b + 2`, keeping prayers/gear/potions usable), and schedules the
   * P1 opening rise on Olm's 4-tick room clock (`b + 7..10`). The crossing is one ordinary two-tile
   * movement at walk speed, with no exact-move, sequence or graphic (RSProx 5/5: `sub-820@4884`,
   * `sub-843@1388`, `sub-3282@7073`, `sub-3285@16293`, `sub-3389@4802`).
   */
  private crossMysticalBarrier(ctx: EncounterContext, x: number): void {
    const player = ctx.world.getPlayer();
    if (!player?.alive) return;
    ctx.walkPlayerTo([x, OLM_ENTRANCE_Y]);
    this.barrierTurnTick = ctx.tick + 1;
    ctx.bindPlayerMovementUntil(ctx.tick + OLM_BARRIER_POST_CROSS_BIND_TICKS);
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'spam',
      segments: [{ text: OLM_BARRIER_CROSS_LINE }],
    });
    if (this.awaitingBarrierEntry) {
      this.awaitingBarrierEntry = false;
      const waitToClock =
        (((this.roomClockOffset - (ctx.tick + 1)) % OLM_ACTION_INTERVAL_TICKS) + OLM_ACTION_INTERVAL_TICKS) %
        OLM_ACTION_INTERVAL_TICKS;
      const detectTick = ctx.tick + 1 + waitToClock;
      this.openingRiseTick = detectTick + OLM_BARRIER_DETECT_TO_RISE_TICKS;
    }
  }

  /**
   * On `b + 1` the idle player is turned to the barrier's center (RSProx: `1897` from `x = 32` in
   * `sub-843`, `sub-3285` and `sub-3389`, `151` from `x = 33` in `sub-3282`). Drawn once the walk ends.
   */
  private turnToCrossedBarrier(player: PlayerActor): void {
    if (player.isMoving || player.attackTarget) return;
    const { position, sizeX, sizeY } = OLM_BARRIER_LOC_INTERACTION;
    player.facing = exactBearing(
      position[0] + (sizeX - 1) / 2 - player.position[0],
      position[1] + (sizeY - 1) / 2 - player.position[1],
    );
  }

  /** A Douse resolves from a spell's range when the player can cast one, else from beside the Fire. */
  getNpcInteractionReach(targetId: ActorId, ctx: EncounterEngineContext): NpcInteractionReach | undefined {
    const player = ctx.world.getPlayer();
    return player && this.isDousableFire(targetId, ctx.world) ? douseReach(player) : undefined;
  }

  /**
   * Douse on a Fire, once the player is in its reach (`douse.ts`): the lowest-level water or ice spell of
   * their spellbook they can cast, else the first water vessel they carry, which it uses up. "You douse
   * the flame." (a spam line), the method's cast, projectile and impact, and the splash sound on the
   * Fire's tile at once; the tile opens a tick later and the Fire goes the tick after (RSProx
   * `sub-3285`). With neither, the game line that nothing carried will do and no douse. Runes are
   * checked, not spent, and nothing gives XP (policy).
   */
  onNpcInteraction({ targetId }: EncounterNpcInteraction, ctx: EncounterContext): void {
    const player = ctx.world.getPlayer();
    const fireNpc = ctx.world.getNpc(targetId);
    if (!player?.alive || !fireNpc || !this.isDousableFire(targetId, ctx.world)) return;

    const method = findDouseMethod(player);
    if (!method) {
      emitGameMessage(ctx.tickEvents, DOUSE_FAILED_LINE);
      return;
    }
    if (method.kind === 'item' && method.leaves !== null)
      ctx.replacePlayerInventoryItem(method.slotIndex, method.leaves);

    const tile: Coordinate = [...fireNpc.position];
    this.pendingDouses.push({
      actorId: targetId,
      tile,
      unblockTick: ctx.tick + FIRE_DOUSE_UNBLOCK_TICKS,
      despawnTick: ctx.tick + FIRE_DOUSE_DESPAWN_TICKS,
    });
    emitDouseVisuals(ctx.tickEvents, player, tile, method);
    ctx.tickEvents.emit({
      type: OLM_FIRE_DOUSED_EVENT,
      position: [...tile],
      method: method.kind === 'spell' ? method.spell.name : OLM_DOUSE_ITEM_METHOD,
    });
    ctx.tickEvents.emit({ type: 'game_message', kind: 'spam', segments: [{ text: 'You douse the flame.' }] });
  }

  /** A living Fire not already being doused. */
  private isDousableFire(targetId: ActorId, world: EncounterEngineContext['world']): boolean {
    return (
      targetId.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX) &&
      world.getNpc(targetId)?.alive === true &&
      !this.pendingDouses.some((douse) => douse.actorId === targetId)
    );
  }

  private resolvePlayerHitOnOlm(params: TargetHitParams, tick: number): TargetHitResolution {
    const { target, style, damage } = params;
    // Nothing lands between the last claw's death and the rise, nor while a risen or regained part
    // is still unattackable (a hit launched before the window opened lands for 0).
    if (this.transitionTicks > 0 || this.isComplete || !isNpcTargetable(target, tick)) {
      return { kind: 'damage', damage: 0, blockStatDrains: true };
    }

    if (target.id === OLM_HEAD_ACTOR_ID) {
      const adjusted = style === 'range' ? damage : Math.floor(damage / 3);
      // HP is restored next tick before the head phase, but stat drains still land. P3
      // keeps this actor into the head phase; a burrow/rise respawns it and resets drains.
      // https://github.com/scimgg/scimgg/issues/83 (approved correction to open question 12).
      return { kind: 'damage', damage: adjusted };
    }

    if (target.id === OLM_LEFT_CLAW_ACTOR_ID) {
      if (this.leftClawState !== 'active') {
        return { kind: 'damage', damage: 0, blockStatDrains: true };
      }
      const adjusted = style === 'melee' ? damage : Math.floor(damage / 3);
      if (this.isLeftClawAutoHealing(tick)) {
        // A ghost thrall's hit heals what it would have dealt off-style, never more than 1 (`ByLHHnoS@4573`).
        // The player's own off-style hits keep healing their full roll, which no recording has checked.
        return { kind: 'heal', amount: Math.abs(params.via === 'thrall' ? adjusted : damage) };
      }
      return { kind: 'damage', damage: adjusted };
    }

    if (target.id === OLM_RIGHT_CLAW_ACTOR_ID) {
      if (this.rightClawState !== 'active') {
        return { kind: 'damage', damage: 0, blockStatDrains: true };
      }
      const adjusted = style === 'magic' ? damage : Math.floor(damage / 3);
      return { kind: 'damage', damage: adjusted };
    }

    return { kind: 'damage', damage };
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, _ctx: EncounterPlayerAttackResolvedContext): void {
    if (this.transitionTicks > 0 || this.isComplete || info.effectiveDamage <= 0) return;

    if (
      info.targetId === OLM_LEFT_CLAW_ACTOR_ID &&
      this.leftClawState === 'active' &&
      !this.isLeftClawAutoHealing(info.tick) &&
      info.attackType === 'melee' &&
      (this.phase === 1 || this.phase === 2) &&
      this.rightClawState === 'active' &&
      info.hpAfter > 0
    ) {
      // Accumulate melee damage since the last NULL/SPECIAL step; checked and reset on NULL / SPECIAL.
      this.leftClawWindowDamage += info.effectiveDamage;
    }
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, _ctx: EncounterPlayerAttackContext): void {
    if (this.transitionTicks > 0 || this.isComplete) return;

    // Any hit of the attack counts, not just its first: a Scythe swing of [0, 14, 0] on the Left Claw
    // turns the head (solo `OeNrkmq8@3811`, turn at 3815).
    const hits = [info, ...(info.additionalHits ?? [])];
    if (info.targetId === OLM_RIGHT_CLAW_ACTOR_ID && this.rightClawState === 'active') {
      if (hits.some((hit) => this.hitTurnsHead(hit, 'magic'))) this.leftSideHit = true;
    } else if (
      info.targetId === OLM_LEFT_CLAW_ACTOR_ID &&
      this.leftClawState === 'active' &&
      !this.isLeftClawAutoHealing(info.tick)
    ) {
      if (hits.some((hit) => this.hitTurnsHead(hit, 'melee'))) this.rightSideHit = true;
    }
  }

  /**
   * Whether a launched hit on a claw would deal damage: Project Rebalance boosts an accurate player
   * roll of 0 to 1 (CombatSystem.ts), an opal or pearl bolt's bonus lands even on a miss, and an
   * off-style hit deals floor(damage / 3). A thrall's 0 is
   * read the same way, though it lands as 0 (great-olm-open-questions.md 10).
   */
  private hitTurnsHead(hit: EncounterPlayerAttackHitRoll, onStyle: DamageType): boolean {
    if (!hit.accurate && hit.dealsDamageOnMiss !== true) return false;
    const baseHit = Math.max(1, hit.rolledDamage);
    return (hit.attackType === onStyle ? baseHit : Math.floor(baseHit / 3)) > 0;
  }

  resolveHazards(): EnvironmentalDamage[] {
    return [];
  }

  private livePlayerPos(ctx: EncounterContext): Coordinate {
    return ctx.world.getPlayer()?.position ?? ctx.playerPos;
  }

  /**
   * Run Olm's boss cycle in Band 3 (NPC band, before Band 4 player movement/drag and attacks),
   * matching live OSRS turn order: head turning and attacks on tick T evaluate the player's
   * start-of-tick position and prior-tick claw hits before any same-tick drag or step executes.
   * Prayer Spheres resolve here too, so an impact reads the player's HP before the tick's queued hits.
   * Lightning, falling crystals and Life Siphon also judge the start-of-tick tile (recordings: a step
   * onto or off the hazard tile on the deciding tick does not change the outcome).
   */
  completeNpcBand(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.isComplete) return [];

    const player = ctx.world.getPlayer();
    if (!player) return [];

    const damages: EnvironmentalDamage[] = [];
    const visuals = createVisualBatch();
    // Every hazard below judges the tile the player started the tick on: taken before a rise's alcove
    // eviction and this tick's shoves and teleports, and before Band 4 movement (so a teleport also
    // discards the stale walk target).
    const startPos: Coordinate = [...this.livePlayerPos(ctx)];

    if (this.elementLinePending) {
      this.elementLinePending = false;
      this.emitElementLine(ctx);
    }

    // Advance one-shot LOC animations back to idle when their window finishes.
    this.tickPartAnimReturn(this.headAnim, ctx.tick);
    this.tickPartAnimReturn(this.leftClawAnim, ctx.tick);
    this.tickPartAnimReturn(this.rightClawAnim, ctx.tick);

    this.topUpHead(ctx);

    // Step claw clench / auto-heal / cripple timers.
    this.stepClawTimers(ctx);
    this.stepPendingSpheres(ctx, player, visuals);
    this.stepPendingHazardDamage(ctx, damages);

    // Only the sphere's cooldown counts ticks; the elemental ones count head attacks (`headAttacks.ts`).
    if (this.prayerSphereCooldown > 0) this.prayerSphereCooldown--;

    // Before this tick's head action, which is already a Head Phase one (recordings: a Life Siphon
    // cast on the final stand tick, `NGECvgVC@5261`).
    // A head already dead (the practice HP slider) never opens it: the pending marker stays, so this
    // tick's defeat (`onNpcDefeated`) ends the fight.
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    if (this.headPhaseStartTick === ctx.tick && head?.alive && head.vitals.hp > 0) {
      this.headPhaseStartTick = null;
      this.enterHeadPhase(ctx);
    }

    // Step barrier entry wait, a P1 start's rise, phase transitions, the rise, or the 4-tick action cycle.
    if (this.awaitingBarrierEntry) {
      // Player is still south of the Mystical Barrier; Olm stays dormant until they cross into the chamber.
    } else if (this.openingRiseTick !== null) {
      if (ctx.tick >= this.openingRiseTick) {
        this.openingRiseTick = null;
        this.riseOnWall(ctx);
      }
    } else if (this.openingRiseDue) {
      this.openingRiseDue = false;
      this.riseOnWall(ctx);
    } else if (this.transitionTicks > 0) {
      this.transitionTicks--;
      if (this.transitionTicks > OLM_FALL_TO_RISE_TICKS) {
        this.stepActionCycle(ctx, mechanics, visuals);
      } else if (this.transitionTicks === OLM_FALL_TO_RISE_TICKS) {
        this.startHeadFall(ctx);
      } else if (this.transitionTicks === 0) {
        this.completePhaseTransition(ctx);
      }
    } else if (this.risingTicks > 0) {
      this.risingTicks--;
      if (this.risingTicks === OLM_PART_UNATTACKABLE_TICKS - OLM_RISE_SEQ_DELAY_TICKS) {
        this.startRiseAnimations(ctx);
      }
      if (this.risingTicks === 0) {
        // P1 rises only at a run start; its first action comes sooner than a later phase's.
        this.headActionTimer =
          this.phase === 1 ? OLM_P1_FIRST_ACTION_TICKS - OLM_PART_UNATTACKABLE_TICKS : OLM_ACTION_INTERVAL_TICKS;
      }
    } else {
      this.stepActionCycle(ctx, mechanics, visuals);
    }

    this.launchQueuedDebugSpheres(ctx, mechanics, player, visuals);

    this.stepTargetedCrystals(ctx, mechanics, player, startPos, visuals);
    this.stepCrystalWaves(ctx, mechanics, startPos, visuals);
    this.stepFallingCrystals(ctx, startPos, damages, visuals);
    this.stepCrystalBombs(ctx, startPos, damages, visuals);
    this.stepLightningBolts(ctx, player, startPos, damages, visuals);
    this.stepLifeSiphons(ctx, startPos, damages, visuals);
    this.stepCrystalBursts(ctx, startPos, damages, visuals);
    this.stepPortals(ctx, startPos, damages, visuals);
    this.stepFlameWalls(ctx, damages);
    // After this band's shoves and teleports: a drip pools the tile they put the player on.
    this.stepAcidPools(ctx, player, startPos, damages);

    emitEncounterVisual(ctx.tickEvents, visuals);
    return damages;
  }

  /**
   * One tick of the head's 4-tick action clock (turns, attacks and the Left Claw's steps). It keeps
   * running after a P1/P2 last claw's death until the head falls: recordings show fresh head
   * actions in that gap only on the action beat (13/42 transitions: 11 attacks, 2 turns; none where
   * no beat falls in it, none on the fall tick).
   */
  private stepActionCycle(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>, visuals: VisualBatch): void {
    this.headActionTimer--;
    // Every 2-tick heartbeat, once Mage Hand has finished falling, retract Melee Hand into its
    // gripping stance (7363 from open, 7364 from clenched). When this lands on NULL or SPECIAL,
    // that claw step is suppressed (specialIndex does not advance).
    let enteredGripping = false;
    if (this.headActionTimer % 2 === 0 && this.hasRightClawFallen() && this.canLeftClawStartGripping(ctx.tick)) {
      this.enterLeftClawGripping(ctx);
      enteredGripping = true;
    }
    if (this.headActionTimer <= 0) {
      this.headActionTimer = OLM_ACTION_INTERVAL_TICKS;
      if (this.phase === 'head' && this.crystalWaves === null) this.startHeadPhaseCrystalWaves(ctx.tick, true);
      const step = this.cycleStep;
      const clawStep = step === OLM_CYCLE_STEP.NULL || step === OLM_CYCLE_STEP.SPECIAL;
      if (clawStep) this.clenchLeftClawIfDue(ctx);
      const gripShiftedClawStep = enteredGripping && clawStep;
      // A claw step on which the Left Claw grips, or is clenched (a clench starting on it included),
      // does not alternate: the next claw step is the same kind, while the head autos keep their
      // cadence (SPECIAL -> AUTO_2 -> SPECIAL, NULL -> AUTO_1 -> NULL). A full 44-tick clench holds six
      // steps, so it shifts nothing; one the Mage Hand's death cuts short keeps the kind it started on
      // (recordings: `WyrlE3Pn@7245`, `TD_ZTlJc@3119`, `LN8ExE-X@5275`, `NGECvgVC@4597`; 68/68 grips).
      const heldClawStep = clawStep && (gripShiftedClawStep || this.leftClawState === 'clenched');
      this.cycleStep = heldClawStep ? ((step - 1) as OlmCycleStep) : (((step + 1) % 4) as OlmCycleStep);
      // "Olm Attacks" off keeps the cycle and claw mechanics running but holds the head still.
      if (mechanics.olmAttacks !== false) {
        this.performFourTickAction(ctx, mechanics, visuals, step, gripShiftedClawStep);
      }
    }
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    this.stepVictory(ctx);
    const landed = this.landedLifeSiphonHeals;
    this.landedLifeSiphonHeals = [];
    const heal = landed.reduce((sum, amount) => sum + amount, 0);
    if (heal > 0) {
      const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
      if (head?.alive) applyNpcHealing(head, heal, ctx.tickEvents);
    }
    // A landed siphon hit's cues (recordings): graphic `147` on the player (9/10 saps, 0/13 unsapped)
    // and a sound from the head's NPC tile (14/14, `LkQFdwRQ@4017+8`).
    const player = ctx.world.getPlayer();
    if (landed.length > 0 && player) {
      const graphic: EncounterGraphicCue = {
        spotAnimId: OLM_SPOTANIMS.lifeSiphonHit,
        target: { kind: 'attached', actorId: player.id },
        delayCycles: 0,
        height: OLM_LIFE_SIPHON_HIT_GRAPHIC_HEIGHT,
      };
      emitEncounterVisual(ctx.tickEvents, { animations: [], projectiles: [], graphics: [graphic] });
      for (let i = 0; i < landed.length; i++) {
        ctx.tickEvents.emit({ type: OLM_LIFE_SIPHON_HIT_EVENT, position: [...OLM_NPC_SPAWNS[this.side].head] });
      }
    }
    const flameWallLeapDue = this.flameWallLeapDue;
    this.flameWallLeapDue = false;
    // A player killed earlier this tick is burned no more, nor leaps or crosses the barrier.
    if (this.isComplete || !player?.alive) return [];
    if (this.pendingBarrierPass !== null && ctx.tick >= this.pendingBarrierPass.tick) {
      const { x } = this.pendingBarrierPass;
      this.pendingBarrierPass = null;
      this.crossMysticalBarrier(ctx, x);
    }
    if (ctx.tick === this.barrierTurnTick) this.turnToCrossedBarrier(player);
    if (flameWallLeapDue) this.finishFlameWallLeap(ctx);
    const visuals = createVisualBatch();
    this.stepDeepBurn(ctx, player, visuals);
    emitEncounterVisual(ctx.tickEvents, visuals);
    return [];
  }

  /** A fallen part goes in its own turn, before that turn's hits land (none do in the recordings). */
  removeNpcIfDue(actor: NpcActor, ctx: EncounterContext): void {
    const removalTick = this.partRemovalTicks.get(actor);
    if (removalTick === undefined || ctx.tick < removalTick) return;
    this.partRemovalTicks.delete(actor);
    ctx.despawnNpc(actor.id);
  }

  private schedulePartRemoval(id: ActorId, removalTick: number, ctx: Pick<EncounterContext, 'world'>): void {
    const part = ctx.world.getNpc(id);
    if (part) this.partRemovalTicks.set(part, removalTick);
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (this.isComplete || this.transitionTicks > 0) return;
    // A defeat adjudicated after a `jump-phase` rebuilt the fight names a part that has since been
    // replaced under the same id by a living one.
    const part = ctx.world.getNpc(defeat.npcId);
    if (part?.alive) return;
    // The part's fall seq starts with its death processing (`makeOlmDef`), the defeat tick or the
    // next; the part has not been despawned yet.
    const fallTick = part?.death?.processTick ?? defeat.tick;

    // A head that dies in P3 (only the practice HP slider can kill it before the Head Phase) ends the
    // fight as one in the Head Phase would: P3's head carries into it, so nothing would revive it, and
    // the Head Phase never opens. In P1 and P2 the next rise brings a fresh head.
    if (defeat.npcId === OLM_HEAD_ACTOR_ID && (this.phase === 'head' || this.phase === 3)) {
      this.headPhaseStartTick = null;
      this.completeVictory(defeat.tick, fallTick, ctx, ownership);
      return;
    }

    if (defeat.npcId === OLM_LEFT_CLAW_ACTOR_ID) {
      this.handleClawDefeated('left', defeat.tick, fallTick, ctx);
    } else if (defeat.npcId === OLM_RIGHT_CLAW_ACTOR_ID) {
      this.handleClawDefeated('right', defeat.tick, fallTick, ctx);
    }
  }

  executeCommand(command: EncounterCommand, ctx: EncounterCommandContext): EncounterCommandResult | undefined {
    if (command.encounter !== GREAT_OLM_KIND) return undefined;
    // After the head's death the fight is closing out; Restart is the way back in.
    if (this.isComplete) return undefined;
    const cmd = command as GreatOlmEncounterCommand;
    // Outside the Mystical Barrier a triggered hazard could warp the player in without the crossing that
    // wakes Olm, or shove them off a crossing already under way.
    if (this.awaitingBarrierEntry && cmd.type !== 'jump-phase') return undefined;
    const visuals = createVisualBatch();
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);

    switch (cmd.type) {
      // The hazards alone: the claw animation belongs to a real cast (`executeClawSpecial`), so a
      // trigger while the claw is down or hidden does not animate it.
      case 'trigger-crystal-burst': {
        this.spawnCrystalBurst(ctx.playerPos, ctx.tick);
        return { gameEvents: [] };
      }
      case 'trigger-lightning': {
        this.spawnLightningWave(ctx.tick, visuals);
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'trigger-portal': {
        this.spawnTeleportPortal(ctx.playerPos, ctx.tick);
        return { gameEvents: [] };
      }
      case 'trigger-prayer-sphere': {
        // Launched through the normal sphere path in the next NPC band, which owns the prayer sap
        // and chat message.
        this.queuedDebugSpheres.push(cmd.sphere);
        return { gameEvents: [] };
      }
      case 'trigger-acid-drip': {
        if (head) {
          this.startAcidDrip(ctx.tick);
        }
        return { gameEvents: [] };
      }
      case 'trigger-flame-wall': {
        // On an edge row (`y <= 35` or `y >= 51`) it does nothing, as a real cast does; ignores head
        // facing so the trigger works with `Olm Attacks` off (great-olm-policy.md, Flame Wall).
        if (head) {
          this.startFlameWall(ctx.playerPos, ctx.tick, visuals);
        }
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'trigger-crystal-bomb': {
        if (head) {
          this.startCrystalBombs(ctx.tick, visuals);
        }
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'trigger-life-siphon': {
        if (head) {
          this.startLifeSiphon(ctx.tick, visuals);
        }
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'jump-phase': {
        // A queued command runs at the start of its tick, before any of the tick's cues.
        this.jumpToPhase(cmd.phase, ctx, ctx.tick);
        return { gameEvents: [] };
      }
      default:
        return undefined;
    }
  }

  private buildVisualEvents(visuals: VisualBatch): NonNullable<EncounterCommandResult['gameEvents']> {
    if (visuals.graphics.length === 0 && visuals.projectiles.length === 0 && visuals.animations.length === 0) {
      return [];
    }
    return [encounterVisual(visuals)];
  }

  /**
   * Practice: a phase chip (`bossHpPresets`) rebuilds its phase on the current wall, then sets the fresh
   * head to the chip's HP. The head is full in every phase before the Head Phase, so the chips name
   * their phase; a preset without one (none is offered) stays the plain HP set the engine applied.
   */
  enterBossHpPhase(
    hp: number,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>,
    phase?: string,
  ): void {
    const target = parseOlmPhase(phase);
    if (target === null) return;
    // Applied between ticks: the current tick's cues are the old fight's.
    this.jumpToPhase(target, ctx, ctx.tick + 1);
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    // `hp` is already the applied value (1..max) of the head this replaced.
    if (head) head.vitals.hp = Math.min(head.vitals.maxHp, hp);
  }

  /**
   * From a P1/P2 head's fall until the rise the practice HP slider and phase chips do nothing
   * (great-olm-policy.md, Practice Controls), as when no head is spawned: the falling head's NPC stays
   * its last 2 ticks ({@link OLM_HEAD_FALL_TO_REMOVAL_TICKS}) but is out of the fight.
   */
  acceptsBossHpChange(): boolean {
    return !(this.headState === 'fallen' && this.transitionTicks > 0);
  }

  /**
   * Rebuilds `targetPhase` from scratch on the current wall: the wall the player chose stays put, and
   * none of its tiles become unwalkable. The `jump-phase` command runs it whatever is in progress, a
   * transition included; a phase chip only reaches it while the head is spawned and alive
   * (`applyBossHpPreset`), so not from a head's fall until the rise ({@link acceptsBossHpChange}), nor after the kill. The old parts'
   * attacks still in flight are dropped; player debuffs (lightning bind, prayer lockout) are the
   * engine's and stay as they are.
   */
  private jumpToPhase(
    targetPhase: OlmPhase,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>,
    cueCutTick: number,
  ): void {
    // The old fight's cues go with it, its autos included.
    this.cueCut = { beforeTick: cueCutTick, includesAutos: true };
    this.clearAllHazardState();
    this.resetCooldowns();
    this.transitionTicks = 0;
    // A jump's parts are already risen, a P1 start's included.
    this.awaitingBarrierEntry = false;
    this.pendingBarrierPass = null;
    this.barrierTurnTick = null;
    this.openingRiseTick = null;
    this.openingRiseDue = false;
    this.risingTicks = 0;
    this.headPhaseStartTick = null;
    this.isComplete = false;
    this.victory = null;
    this.phase = targetPhase;
    this.element = this.chooseElement(targetPhase);
    this.elementLinePending = this.element !== 'empowered';
    this.resetCycleState();
    // A fresh head, as at a run start or a rise (a jump to the Head Phase too: it is no P3 head carried on).
    this.lastAutoStyle = this.drawAutoStyle();
    this.headTopUpAnchorTick = ctx.tick;

    // An attack a replaced part already launched would otherwise land from the new fight: by id, as a
    // part despawned at a head fall still has its attacks in flight.
    for (const id of [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID]) {
      ctx.world.removePendingHitsBySource(id);
    }
    for (const npc of ctx.world.getNpcs()) ctx.despawnNpc(npc.id);
    this.partRemovalTicks.clear();

    this.initPartStatesForPhase(ctx.tick, false);
    const hasClaws = targetPhase !== 'head';
    for (const npc of this.buildWallNpcs(hasClaws, hasClaws, ctx.tick)) {
      ctx.spawnNpc(npc);
    }

    this.reinstallArenaConfig();
  }

  private performFourTickAction(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
    step: OlmCycleStep,
    suppressClawSpecial: boolean,
  ): void {
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    const player = ctx.world.getPlayer();
    if (!head || !head.alive || !player || !player.alive) return;

    const visible = isInOlmFov(this.headDirection, this.side, ctx.playerPos);
    const s = lateralOffset(this.side, ctx.playerPos[1]);
    const empowered = this.isEmpowered();
    const leftHit = this.leftSideHit;
    const rightHit = this.rightSideHit;

    const specialList = this.isEmpowered() ? P3_SPECIALS : P1_P2_SPECIALS;
    let specToFire: OlmClawSpecial | null = null;
    // A rising regained Left Claw skips the step without using it up (`reviveClaw`).
    if (step === OLM_CYCLE_STEP.SPECIAL && !suppressClawSpecial && ctx.tick >= this.leftClawRiseEndTick) {
      specToFire = specialList[this.specialIndex % specialList.length];
      // Every SPECIAL step advances the rotation, skipped ones included, except while the Left Claw is
      // clenched (checked just before this step, so a clench starting now counts): the rotation pauses
      // and the same special comes next (recordings: 449/460 pairs advance; clenches cut short by the
      // Mage Hand's death repeat it, `NGECvgVC`, `LN8ExE`, `WyrlE3Pn`).
      if (this.leftClawState !== 'clenched') {
        this.specialIndex = (this.specialIndex + 1) % specialList.length;
      }
    }

    // Case A: Player outside current LOS -> turn toward player (no attack / no special).
    // Turning on AUTO_1 or AUTO_2 sets shiftedAuto = true for catchup on the following NULL / SPECIAL slot.
    if (!visible) {
      const oldDir = this.headDirection;
      let newDir: OlmHeadDirection;
      if (oldDir === 'MIDDLE' || !isInOlmFov('MIDDLE', this.side, ctx.playerPos)) {
        newDir = s < 0 ? 'LEFT' : 'RIGHT';
      } else if (oldDir === 'RIGHT' && leftHit) {
        newDir = 'LEFT';
      } else if (oldDir === 'LEFT' && rightHit) {
        newDir = 'RIGHT';
      } else {
        newDir = 'MIDDLE';
      }
      this.headDirection = newDir;
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadTurnSeq(oldDir, newDir, empowered),
        ctx.tick,
        OLM_HEAD_ACTION_SEQ_TICKS,
        olmHeadIdleSeq(newDir, empowered),
      );
      this.shiftedAuto = step === OLM_CYCLE_STEP.AUTO_1 || step === OLM_CYCLE_STEP.AUTO_2;
      this.leftSideHit = false;
      this.rightSideHit = false;
      return;
    }

    // Case B: Player inside current LOS.
    const isShiftedSpecial = step === OLM_CYCLE_STEP.SPECIAL && this.shiftedAuto;
    const isAuto =
      step === OLM_CYCLE_STEP.AUTO_1 ||
      step === OLM_CYCLE_STEP.AUTO_2 ||
      (step === OLM_CYCLE_STEP.NULL && this.shiftedAuto) ||
      isShiftedSpecial;
    this.shiftedAuto = false;

    if (isAuto) {
      // Pending claw hits survive an ordinary auto, for the next NULL/SPECIAL turn check, but not a
      // shifted auto, which uses up that free slot (solo `cEhyuva1@3222`: a hit before the 3225 shifted
      // auto does not turn the head on the 3233 SPECIAL). An 8-tick expiry fits the recordings as well
      // (great-olm-open-questions.md 17).
      if (step === OLM_CYCLE_STEP.NULL || step === OLM_CYCLE_STEP.SPECIAL) {
        this.leftSideHit = false;
        this.rightSideHit = false;
      }
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadAttackSeq(this.headDirection, empowered),
        ctx.tick,
        OLM_HEAD_ACTION_SEQ_TICKS,
        olmHeadIdleSeq(this.headDirection, empowered),
      );
      this.performHeadAttack(head, player, ctx, mechanics, visuals);
      if (
        isShiftedSpecial &&
        specToFire !== null &&
        mechanics.olmSpecials !== false &&
        this.phase !== 'head' &&
        this.canLeftClawPerformSpecials(ctx)
      ) {
        this.executeClawSpecial(specToFire, ctx, visuals);
      }
      return;
    }

    // Non-auto visible slot (unshifted NULL or SPECIAL): fire Left Claw special first if scheduled,
    // then apply free-slot claw-hit turning (from MIDDLE or center s = 0) and the return to MIDDLE
    // from a side when standing near the centre without a fresh hit on that side's claw (every phase).
    this.leftSideHit = false;
    this.rightSideHit = false;

    if (
      step === OLM_CYCLE_STEP.SPECIAL &&
      specToFire !== null &&
      mechanics.olmSpecials !== false &&
      this.phase !== 'head' &&
      this.canLeftClawPerformSpecials(ctx)
    ) {
      this.executeClawSpecial(specToFire, ctx, visuals);
    }

    const oldDir = this.headDirection;
    let newDir: OlmHeadDirection = oldDir;
    if (oldDir === 'MIDDLE') {
      if (leftHit && s <= 0) {
        newDir = 'LEFT';
      } else if (rightHit && s >= 0) {
        newDir = 'RIGHT';
      }
    } else if (oldDir === 'RIGHT') {
      if (leftHit && s === 0) {
        newDir = 'LEFT';
      } else if (!rightHit && Math.abs(s) <= 2) {
        newDir = 'MIDDLE';
      }
    } else if (oldDir === 'LEFT') {
      if (rightHit && s === 0) {
        newDir = 'RIGHT';
      } else if (!leftHit && Math.abs(s) <= 2) {
        newDir = 'MIDDLE';
      }
    }
    if (newDir !== oldDir) {
      this.headDirection = newDir;
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadTurnSeq(oldDir, newDir, empowered),
        ctx.tick,
        OLM_HEAD_ACTION_SEQ_TICKS,
        olmHeadIdleSeq(newDir, empowered),
      );
    }
  }

  /**
   * A claw killed this tick still casts a special due on it while its death is pending (its fall seq
   * next tick), not once its death has started (its fall seq this tick), as `canNpcActThisTurn` rules
   * for any queued death. Live kills, lethal tick on a SPECIAL step: 1/1 pending cast
   * (`wrMmy1fb@11720`, Lightning; fall 11721), 5/5 started did not.
   */
  private canLeftClawPerformSpecials(ctx: EncounterContext): boolean {
    const claw = ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID);
    return (
      this.leftClawState === 'active' &&
      this.transitionTicks <= 0 &&
      !this.isComplete &&
      claw !== null &&
      canNpcActThisTurn(claw, ctx.tick)
    );
  }

  private leftClawIdleSeq(): number {
    return this.leftClawGripping ? OLM_SEQS.leftClaw.crippledIdle : OLM_SEQS.leftClaw.idle;
  }

  private headProjectileStartHeight(): number {
    if (this.headDirection === 'LEFT') return 360;
    if (this.headDirection === 'RIGHT') return 355;
    return 340;
  }

  /** Game ticks from launch to the hitsplat for a flight of `endDelayCycles` client cycles. */
  private impactTicksFromEndDelayCycles(endDelayCycles: number): number {
    return Math.max(1, Math.floor((endDelayCycles - 1) / CYCLES_PER_TICK));
  }

  private pushHeadProjectile(
    visuals: VisualBatch,
    spotAnimId: number,
    target: NpcVisualTarget,
    endDelayCycles: number,
    endHeight = 0,
    slope = 5,
  ): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    visuals.projectiles.push({
      spotAnimId,
      sourcePosition: [mouth[0] + 0.5, mouth[1] + 0.5],
      target,
      startDelayCycles: 32,
      endDelayCycles,
      slope,
      startOffset: 0,
      startHeight: this.headProjectileStartHeight(),
      endHeight,
    });
  }

  /** A fresh head's auto style: magic or ranged, evenly. */
  private drawAutoStyle(): 'magic' | 'range' {
    return this.random() < 0.5 ? 'magic' : 'range';
  }

  /**
   * Every head attack (standard auto, Prayer Sphere, or phase-specific attack — not turns) rolls a
   * 1/5 chance to switch Olm's active auto style (Mod Ash 1287733801398009857, verified across 502
   * RSProx auto pairs).
   */
  private rollHeadAttackStyle(): 'magic' | 'range' {
    const style: 'magic' | 'range' =
      this.random() < OLM_AUTO_STYLE_KEEP_CHANCE
        ? this.lastAutoStyle
        : this.lastAutoStyle === 'magic'
          ? 'range'
          : 'magic';
    this.lastAutoStyle = style;
    return style;
  }

  /**
   * One head attack: the 1/5 style roll, then `chooseHeadAttack` (great-olm-facts-spec.md). A chosen
   * elemental attack or Life Siphon starts its cooldowns; with Special Attacks off a standard auto
   * fires in its place, so every roll and the Prayer Sphere rate stay as with it on (great-olm-policy.md,
   * Practice Controls). A Flame Wall chosen where it cannot be cast (a Flame Skip: no room for both
   * walls, or a wall row outside the head's FOV) still counts as the attack but starts no cooldown and
   * fires nothing, or the auto with specials off.
   */
  private performHeadAttack(
    head: NpcActor,
    player: PlayerActor,
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
  ): void {
    const autoStyle = this.rollHeadAttackStyle();
    const attackIndex = this.phaseHeadAttackCount++;
    const choice = chooseHeadAttack(
      {
        phase: this.phase,
        element: this.element,
        attackIndex,
        readyAt: this.headAttackReadyAt,
        prayerSphereReady: this.prayerSphereCooldown === 0,
      },
      this.random,
    );
    switch (choice.kind) {
      case 'elemental':
      case 'lifeSiphon':
        if (
          choice.kind === 'elemental' &&
          choice.id === 'flameWall' &&
          !canSpawnOlmFlameWallAt(ctx.playerPos, this.headDirection, this.side)
        ) {
          if (mechanics.olmSpecials === false) this.fireStandardAutoAttack(head, player, ctx, visuals, autoStyle);
          return;
        }
        startHeadAttackCooldowns(this.headAttackReadyAt, choice, attackIndex);
        if (mechanics.olmSpecials === false) this.fireStandardAutoAttack(head, player, ctx, visuals, autoStyle);
        else if (choice.kind === 'lifeSiphon') this.fireLifeSiphon(ctx, visuals);
        else this.fireElementalAttack(choice.id, player, ctx, visuals);
        return;
      case 'prayerSphere':
        this.firePrayerSphere(player, choice.sphere, ctx, mechanics, visuals);
        return;
      case 'auto':
        this.fireStandardAutoAttack(head, player, ctx, visuals, autoStyle);
        return;
    }
  }

  private fireElementalAttack(
    id: ElementalAttackId,
    player: PlayerActor,
    ctx: EncounterContext,
    visuals: VisualBatch,
  ): void {
    switch (id) {
      case 'acidDrip':
        this.fireAcidDrip(player, ctx, visuals);
        return;
      case 'acidSpray':
        this.fireAcidSpray(ctx, visuals);
        return;
      case 'flameWall':
        this.startFlameWall(ctx.playerPos, ctx.tick, visuals);
        return;
      case 'deepBurn':
        this.fireDeepBurn(player, ctx, visuals);
        return;
      case 'targetedCrystals':
        this.fireTargetedFallingCrystals(player, ctx, visuals);
        return;
      case 'crystalBomb':
        this.startCrystalBombs(ctx.tick, visuals);
        return;
    }
  }

  private fireStandardAutoAttack(
    head: NpcActor,
    player: PlayerActor,
    ctx: EncounterContext,
    visuals: VisualBatch,
    style: 'magic' | 'range',
  ): void {
    const formulaAttacker = npcFormulaActor(head);
    const roll = formulaAttacker
      ? resolveNpcAttack({
          attacker: formulaAttacker,
          target: playerFormulaActor(player),
          targetEquipmentStats: player.equipmentStats,
          targetPrayerMultipliers: lookupPrayerMultipliersFromState(player.activePrayer, player.boostPrayers),
          style: style === 'magic' ? 'magic' : 'ranged',
          random: this.random,
          maxHitOverride: olmAutoMaxHit(this.phase),
        })
      : { accuracySucceeded: false, rolledDamage: 0 };

    const dist = chebyshevDistance(olmMouthTile(this.side, this.headDirection), ctx.playerPos);
    const endDelayCycles = OLM_AUTO_BASE_END_CYCLES + OLM_AUTO_CYCLES_PER_TILE * dist;
    const impactDelayTicks = this.impactTicksFromEndDelayCycles(endDelayCycles);

    ctx.queueNpcHit?.({
      attackerId: head.id,
      targetId: player.id,
      style,
      attackKind: style === 'magic' ? 'magic_shadow' : 'range_arrow',
      rolledDamage: roll.rolledDamage,
      accuracySucceeded: roll.accuracySucceeded,
      impactDelayTicks,
      prayerReduction: { type: 'reduce', value: OLM_AUTO_PROTECTED_SHARE },
      prayerCheckAt: 'launch',
      sourceDeathPolicy: 'persist',
      ...(style === 'magic' ? { splashesOnMiss: true as const } : {}),
    });

    this.pushHeadProjectile(
      visuals,
      style === 'magic' ? OLM_SPOTANIMS.magicAuto : OLM_SPOTANIMS.rangeAuto,
      actorVisualTarget(player),
      endDelayCycles,
      160,
    );
    // A magic auto whose roll failed splashes as it arrives, with no splat (recordings: graphic `85`
    // at height 320 on 101/658 magic autos, its sound `227` from the player's tile on 90/90 with area
    // sounds, `NnQw7JNV@3357`).
    if (style === 'magic' && !roll.accuracySucceeded) {
      visuals.graphics.push({
        spotAnimId: OLM_SPOTANIMS.magicSplash,
        target: { kind: 'attached', actorId: player.id },
        delayCycles: endDelayCycles,
        height: OLM_MAGIC_SPLASH_HEIGHT,
      });
      ctx.tickEvents.emit({
        type: OLM_MAGIC_SPLASH_EVENT,
        position: [...ctx.playerPos],
        delayCycles: endDelayCycles,
      });
    }
  }

  private launchQueuedDebugSpheres(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    player: PlayerActor,
    visuals: VisualBatch,
  ): void {
    const queued = this.queuedDebugSpheres;
    this.queuedDebugSpheres = [];
    if (!ctx.world.getNpc(OLM_HEAD_ACTOR_ID)?.alive) return;
    for (const sphere of queued) this.firePrayerSphere(player, sphere, ctx, mechanics, visuals);
  }

  private executeClawSpecial(special: OlmClawSpecial, ctx: EncounterContext, visuals: VisualBatch): void {
    const solo = this.leftClawGripping;
    const seqs = OLM_SEQS.leftClaw;
    // A special cast while the grip seq plays is cut short at the grip's own return to its idle
    // (`gUS5-fHs@4915`, `d3mGPAE2@4659`); its effect is unchanged.
    const grip = this.leftClawAnim;
    const gripReturnTick =
      (grip.seqId === seqs.crippleFromOpen || grip.seqId === seqs.crippleFromClench) &&
      grip.returnTick !== null &&
      grip.returnTick > ctx.tick
        ? grip.returnTick
        : null;
    const playSpecial = (pairedSeqId: number, soloSeqId: number, durationTicks: number): void =>
      this.setPartOneShotAnim(
        this.leftClawAnim,
        solo ? soloSeqId : pairedSeqId,
        ctx.tick,
        gripReturnTick === null ? durationTicks : Math.min(durationTicks, gripReturnTick - ctx.tick),
        this.leftClawIdleSeq(),
      );

    switch (special) {
      case OLM_CLAW_SPECIAL.CRYSTAL_BURST:
        playSpecial(seqs.crystalBurstSpec, seqs.crystalBurstSoloSpec, 3);
        this.spawnCrystalBurst(ctx.playerPos, ctx.tick);
        break;
      case OLM_CLAW_SPECIAL.LIGHTNING:
        playSpecial(seqs.lightningSpec, seqs.lightningSoloSpec, 3);
        this.spawnLightningWave(ctx.tick, visuals);
        break;
      case OLM_CLAW_SPECIAL.TELEPORT_PORTALS:
        playSpecial(seqs.portalsSpec, seqs.portalsSoloSpec, 3);
        this.spawnTeleportPortal(ctx.playerPos, ctx.tick);
        emitGameMessage(
          ctx.tickEvents,
          'The Great Olm had no one to pair you with! The magical power will enact soon...',
        );
        break;
      case OLM_CLAW_SPECIAL.LEFT_HAND_HEAL:
        // A hit landing on the cast tick still damages (recordings: 43 casts).
        playSpecial(seqs.autoHealSpec, seqs.autoHealSoloSpec, OLM_AUTO_HEAL_DURATION_TICKS);
        this.leftClawAutoHealStartTick = ctx.tick + 1;
        this.leftClawAutoHealEndTick = ctx.tick + OLM_AUTO_HEAL_DURATION_TICKS;
        break;
    }

    const origins = OLM_SOUND_ORIGINS[this.side];
    ctx.tickEvents.emit({
      type: OLM_CLAW_SPECIAL_EVENT,
      special,
      position: [...(special === OLM_CLAW_SPECIAL.LEFT_HAND_HEAL ? origins.autoHeal : origins.clawSpecial)],
    });
  }

  private spawnCrystalBurst(playerPos: Coordinate, tick: number): void {
    this.crystalBursts.push({ x: playerPos[0], y: playerPos[1], eruptTick: tick + OLM_CRYSTAL_BURST_ERUPT_TICKS });
  }

  /**
   * Four bolts in P1/P2, five in P3, in distinct columns, each heading north or south at random
   * (recordings: solo waves split 2/2, 3/1, 1/3 and 4/0). A bolt starts on its column's floor row furthest from where it heads:
   * southbound on the northernmost, northbound on the southernmost, the entrance row `y = 34` in the
   * barrier columns `x = 31..34` (10/10 solo bolts there). Each bolt's graphic is re-sent on its tile
   * every tick (`stepLightningBolts`).
   */
  private spawnLightningWave(tick: number, visuals: VisualBatch): void {
    const columns: number[] = [];
    for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
      columns.push(x);
    }
    this.shuffleInPlace(columns);
    const bolts = this.isEmpowered() ? OLM_LIGHTNING_BOLTS_P3 : OLM_LIGHTNING_BOLTS_P1_P2;
    for (const x of columns.slice(0, bolts)) {
      const dy = this.random() < 0.5 ? 1 : -1;
      const northStartY = isOlmMainFloorTile(x, OLM_ARENA_RECT.maxY) ? OLM_ARENA_RECT.maxY : OLM_ARENA_RECT.maxY - 1;
      const southStartY = isOlmMainFloorTile(x, OLM_ENTRANCE_Y) ? OLM_ENTRANCE_Y : OLM_ARENA_RECT.minY;
      const y = dy === 1 ? southStartY : northStartY;
      this.lightningBolts.push({ id: `bolt-${this.nextHazardId++}`, x, y, dy, spawnTick: tick });
      visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lightning, x, y));
    }
  }

  /** Solo: one portal on any floor tile but the player's. */
  private spawnTeleportPortal(playerPos: Coordinate, tick: number): void {
    const tile = this.pickPortalTile(playerPos);
    if (tile) {
      this.portals.push({ id: `portal-${this.nextHazardId++}`, x: tile[0], y: tile[1], castTick: tick });
    }
  }

  /**
   * Launch a Prayer Sphere. A protection prayer on at launch is switched off and prayer points are
   * halved, keeping the larger half ("Your prayers have been sapped."); other prayers stay on, and without a protection prayer
   * nothing changes. The impact then only checks the prayer (`stepPendingSpheres`).
   */
  private firePrayerSphere(
    player: PlayerActor,
    sphere: PrayerSphereType,
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
  ): void {
    this.prayerSphereCooldown = OLM_PRAYER_SPHERE_COOLDOWN_TICKS;
    const sapped = player.activePrayer !== null && PROTECTION_PRAYERS.has(player.activePrayer);
    if (sapped) this.sapPrayers(player, ctx, mechanics);

    const { chatMessage, chatColor, projectileSpotAnim } = PRAYER_SPHERE_CONFIG[sphere];
    emitGameMessage(ctx.tickEvents, sapped ? `${chatMessage} Your prayers have been sapped.` : chatMessage, chatColor);

    this.pendingSpheres.push({ sphere, impactTick: ctx.tick + OLM_PRAYER_SPHERE_DELAY_TICKS });
    this.pushHeadProjectile(
      visuals,
      projectileSpotAnim,
      actorVisualTarget(player),
      OLM_PRAYER_SPHERE_DELAY_TICKS * CYCLES_PER_TICK,
      160,
    );
  }

  private sapPrayers(player: PlayerActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    ctx.setProtectionPrayer?.(null);
    if (mechanics.infinitePrayer) return;
    // The sap takes the smaller half, so it never empties prayer (recordings: `cEhyuva1@3029` 39 -> 20,
    // `LkQFdwRQ@3761` 87 -> 44, `NnQw7JNV@3437` 1 -> 1; great-olm-facts-spec.md).
    const nextPoints = player.prayerState.points - Math.floor(player.prayerState.points / 2);
    player.prayerState = { ...player.prayerState, points: nextPoints };
    player.stats = withStatCurrent(player.stats, 'prayer', nextPoints);
  }

  /** Acid Drip: a spit at the player on an auto's flight, the red chat line, then pools ({@link stepAcidPools}). */
  private fireAcidDrip(player: PlayerActor, ctx: EncounterContext, visuals: VisualBatch): void {
    this.startAcidDrip(ctx.tick);
    emitGameMessage(ctx.tickEvents, OLM_ACID_DRIP_MESSAGE, OLM_RED_LINE_COLOR);
    const dist = chebyshevDistance(olmMouthTile(this.side, this.headDirection), ctx.playerPos);
    this.pushHeadProjectile(
      visuals,
      OLM_SPOTANIMS.acidSpit,
      actorVisualTarget(player),
      OLM_AUTO_BASE_END_CYCLES + OLM_AUTO_CYCLES_PER_TILE * dist,
      160,
      0,
    );
  }

  /** The drip adds its first pool on the next tick, whatever the projectile's flight. */
  private startAcidDrip(castTick: number): void {
    const ticks = this.isEmpowered() ? OLM_ACID_DRIP_TICKS_EMPOWERED : OLM_ACID_DRIP_TICKS_P1_P2;
    this.acidDrip = { castTick, endTick: castTick + ticks };
  }

  /**
   * Acid Spray, with no chat line: its spits on the faced floor, each pool a tick after its spit's hit
   * delay, in the later delayed-action timing the simulator keeps (great-olm-policy.md).
   */
  private fireAcidSpray(ctx: EncounterContext, visuals: VisualBatch): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    const [lo, hi] = olmFacedFloorIndexRange(mouth);
    for (const tile of pickStratifiedFloorTiles(lo, hi, this.rollAcidSprayCount(), this.random)) {
      const endDelayCycles = slowHeadProjectileEndCycles(mouth, tile);
      this.pushHeadProjectile(visuals, OLM_SPOTANIMS.acidSpit, { kind: 'tile', position: [...tile] }, endDelayCycles);
      this.pendingAcidSplashes.push({
        x: tile[0],
        y: tile[1],
        landTick: ctx.tick + this.impactTicksFromEndDelayCycles(endDelayCycles) + 1,
      });
    }
  }

  private rollAcidSprayCount(): number {
    const total = OLM_ACID_SPRAY_COUNT_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = this.random() * total;
    for (const [count, weight] of OLM_ACID_SPRAY_COUNT_WEIGHTS) {
      roll -= weight;
      if (roll < 0) return count;
    }
    return OLM_ACID_SPRAY_COUNT_WEIGHTS[OLM_ACID_SPRAY_COUNT_WEIGHTS.length - 1][0];
  }

  /**
   * Flame Wall: walls on the rows either side of the target's start-of-tick row, with no chat line: two
   * `1347` from the mouth to the far wall's tile on each wall row, then a `1348` from there to each of
   * the row's other 9 tiles (RSProx: every cast sends all 18). On an edge row with no floor room for
   * both walls ({@link hasOlmFlameWallRoom}) it sends nothing; a real cast also requires both wall rows
   * inside the head's current FOV ({@link canSpawnOlmFlameWallAt} in {@link performHeadAttack}).
   */
  private startFlameWall(playerPos: Coordinate, castTick: number, visuals: VisualBatch): void {
    if (!hasOlmFlameWallRoom(playerPos)) return;
    const corridorY = playerPos[1];
    const farWallX = this.side === 'east' ? OLM_ARENA_RECT.minX : OLM_ARENA_RECT.maxX;
    const stepX = this.side === 'east' ? 1 : -1;
    const rows = [corridorY - 1, corridorY + 1];
    const tiles: Coordinate[] = [];

    for (const rowY of rows) {
      this.pushHeadProjectile(visuals, OLM_SPOTANIMS.fireWallTravel1, { kind: 'tile', position: [farWallX, rowY] }, 60);
      for (let i = 0; i < FLAME_WALL_WAVE_SLOPES.length; i++) {
        const destX = farWallX + stepX * (i + 1);
        visuals.projectiles.push({
          spotAnimId: OLM_SPOTANIMS.fireWallTravel2,
          sourcePosition: [farWallX + 0.5, rowY + 0.5],
          target: { kind: 'tile', position: [destX, rowY] },
          startDelayCycles: 60,
          endDelayCycles: 90,
          slope: FLAME_WALL_WAVE_SLOPES[i],
          startOffset: 0,
          startHeight: 0,
          endHeight: 0,
        });
      }
      for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
        if (isOlmMainFloorTile(x, rowY)) tiles.push([x, rowY]);
      }
    }

    this.flameWalls.push({
      corridorY,
      castTick,
      tiles,
      fires: [],
      openTiles: new Set(),
      blocked: false,
      spawned: false,
    });
  }

  /**
   * Deep Burn: a `1349` projectile that burns the player from the tick it lands; the burn's pulses are
   * {@link stepDeepBurn}. No cast line; the landing sends the infection line (RSProx `sub-843`).
   */
  private fireDeepBurn(player: PlayerActor, ctx: EncounterContext, visuals: VisualBatch): void {
    const endDelayCycles = slowHeadProjectileEndCycles(olmMouthTile(this.side, this.headDirection), ctx.playerPos);
    const impactDelayTicks = this.impactTicksFromEndDelayCycles(endDelayCycles);
    this.pushHeadProjectile(visuals, OLM_SPOTANIMS.burnProjectile, actorVisualTarget(player), endDelayCycles, 160, 0);
    this.deepBurnLandTick = ctx.tick + impactDelayTicks;
  }

  /**
   * Targeted Falling Crystals: the cry and the red target line, the launch sound's event from the mouth
   * tile and the red aura on the target, then the drops ({@link stepTargetedCrystals}).
   */
  private fireTargetedFallingCrystals(player: PlayerActor, ctx: EncounterContext, visuals: VisualBatch): void {
    this.targetedCrystalsRemaining = OLM_TARGETED_CRYSTAL_DROPS;
    this.nextTargetedCrystalTick = ctx.tick + OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS;
    emitGameMessage(ctx.tickEvents, 'The Great Olm sounds a cry...');
    emitGameMessage(ctx.tickEvents, 'The Great Olm has chosen you as its target - watch out!', OLM_RED_LINE_COLOR);
    ctx.tickEvents.emit({
      type: OLM_TARGETED_CRYSTALS_CAST_EVENT,
      position: [...olmMouthTile(this.side, this.headDirection)],
    });
    visuals.graphics.push(targetedCrystalAura(player.id));
  }

  /**
   * Crystal Bomb, with no chat line: `1357` lobbed at stratified tiles of the faced floor, each shown as
   * LOC `29766` from its landing tick and all detonating together ({@link stepCrystalBombs}), also while
   * the head is down after a fall.
   */
  private startCrystalBombs(tick: number, visuals: VisualBatch): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    const count = this.isEmpowered() ? OLM_CRYSTAL_BOMB_COUNT_EMPOWERED : OLM_CRYSTAL_BOMB_COUNT;
    const [lo, hi] = olmFacedFloorIndexRange(mouth);
    for (const tile of pickStratifiedFloorTiles(lo, hi, count, this.random)) {
      const endDelayCycles = slowHeadProjectileEndCycles(mouth, tile);
      this.pushHeadProjectile(
        visuals,
        OLM_SPOTANIMS.crystalBombProjectile,
        { kind: 'tile', position: [...tile] },
        endDelayCycles,
      );
      this.crystalBombs.push({
        x: tile[0],
        y: tile[1],
        landTick: tick + Math.ceil(endDelayCycles / CYCLES_PER_TICK),
        explodeTick: tick + OLM_CRYSTAL_BOMB_DETONATE_TICKS,
      });
    }
  }

  private fireLifeSiphon(ctx: EncounterContext, visuals: VisualBatch): void {
    emitGameMessage(ctx.tickEvents, 'The Great Olm prepares to absorb energy from anyone unprotected...');
    this.startLifeSiphon(ctx.tick, visuals);
  }

  /**
   * Two pools on the faced floor, one in each half, each shown once its projectile lands (its graphic
   * sent at the cast, delayed to the landing); both resolve at cast + 8 (`stepLifeSiphons`).
   */
  private startLifeSiphon(tick: number, visuals: VisualBatch): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    const [lo, hi] = olmFacedFloorIndexRange(mouth);
    const pools = pickStratifiedFloorTiles(lo, hi, 2, this.random).map((tile) => {
      const endDelayCycles = slowHeadProjectileEndCycles(mouth, tile);
      this.pushHeadProjectile(visuals, OLM_SPOTANIMS.healSpit, { kind: 'tile', position: [...tile] }, endDelayCycles);
      visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lifeSiphonPool, tile[0], tile[1], endDelayCycles));
      // Shown from its landing, or from the first undelayed re-send if that comes first.
      const shownAfter = Math.min(Math.ceil(endDelayCycles / CYCLES_PER_TICK), OLM_LIFE_SIPHON_POOL_RESEND_TICKS[0]);
      return { x: tile[0], y: tile[1], visibleFromTick: tick + shownAfter };
    });
    this.lifeSiphons.push({
      id: `siphon-${this.nextHazardId++}`,
      pools,
      resolveTick: tick + OLM_LIFE_SIPHON_RESOLVE_TICKS,
    });
  }

  /**
   * A crystal dropped from above a tile next to `tile`: an ambient one (`1357`) lands
   * {@link OLM_FALLING_CRYSTAL_LAND_TICKS} later with its shadow (`1447`, 120 cycles, as long as the fall)
   * sent once on the target (4,376/4,376 recorded crystals); a targeted one (`1352`) lands
   * {@link OLM_TARGETED_CRYSTAL_LAND_TICKS} later with no shadow (RSProx and live kills: always from a
   * neighboring tile). Their hits differ ({@link stepFallingCrystals}).
   */
  private spawnFallingCrystal(
    kind: 'ambient' | 'targeted',
    tile: Coordinate,
    tick: number,
    visuals: VisualBatch,
  ): void {
    const targeted = kind === 'targeted';
    const landTicks = targeted ? OLM_TARGETED_CRYSTAL_LAND_TICKS : OLM_FALLING_CRYSTAL_LAND_TICKS;
    const hazardSeq = this.nextHazardId++;
    this.fallingCrystals.push({
      id: `fall-${hazardSeq}`,
      x: tile[0],
      y: tile[1],
      landTick: tick + landTicks,
      ...(targeted ? { targeted: true } : {}),
    });
    const [sourceX, sourceY] = fallingCrystalSourceTile(tile, hazardSeq);
    if (!targeted) visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.crystalShadow, tile[0], tile[1]));
    visuals.projectiles.push({
      spotAnimId: targeted ? OLM_SPOTANIMS.targetedCrystal : OLM_SPOTANIMS.fallingCrystal,
      sourcePosition: [sourceX + 0.5, sourceY + 0.5],
      target: { kind: 'tile', position: [...tile] },
      startDelayCycles: 0,
      endDelayCycles: landTicks * CYCLES_PER_TICK,
      slope: 10,
      startOffset: 64,
      startHeight: 1000,
      endHeight: 0,
    });
  }

  /**
   * Run on Olm's fixed 8-tick non-auto steps (`NULL` / `SPECIAL`): clenches if melee damage taken
   * since the last check reached the threshold, then resets the counter to 0. Because Band 3
   * resolves queued hitsplats on the claw before `completeNpcBand` runs, a threshold-crossing
   * hitsplat landing on the check tick itself triggers the clench on that same tick (RSProx
   * `sub-3285@16378`, `sub-3282@7092`; RuneLogs `d84e6a2c`, `b62734a2`, `08337367`), while Band 4
   * swings on the check tick are refused (if clenched) or belong to the next 8-tick window.
   */
  private clenchLeftClawIfDue(ctx: EncounterContext): void {
    const windowDamage = this.leftClawWindowDamage;
    this.leftClawWindowDamage = 0;

    if (windowDamage < OLM_CLENCH_DAMAGE_THRESHOLD) return;
    if (this.phase !== 1 && this.phase !== 2) return;
    if (this.rightClawState !== 'active' || this.leftClawState !== 'active') return;
    // The Mage Hand must be alive: one killed earlier this tick is defeated only at the tick's end.
    if (!ctx.world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)?.alive) return;
    const claw = ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID);
    if (!claw?.alive) return;
    this.leftClawState = 'clenched';
    this.leftClawClenchTicks = OLM_CLENCH_DURATION_TICKS;
    // Attacks on the clenched claw are refused with its message (`attackBlockedMessage`); the block
    // lifts on the tick it opens (`stepClawTimers`).
    claw.attackBlockedUntilTick = ctx.tick + OLM_CLENCH_DURATION_TICKS;
    this.setPartOneShotAnim(
      this.leftClawAnim,
      OLM_SEQS.leftClaw.clench,
      ctx.tick,
      OLM_CLENCH_SEQ_TICKS,
      OLM_SEQS.leftClaw.clenchedIdle,
    );
    emitGameMessage(ctx.tickEvents, "The Great Olm's left claw clenches to protect itself temporarily.");
  }

  private liftLeftClawAttackBlock(ctx: EncounterContext): void {
    const claw = ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID);
    if (claw) claw.attackBlockedUntilTick = undefined;
  }

  /**
   * Before the Head Phase the head is restored to full every {@link OLM_HEAD_TOP_UP_INTERVAL_TICKS} ticks,
   * from {@link OLM_HEAD_TOP_UP_FIRST_TICKS} after its phase's parts appeared, with one heal splat for
   * whatever it is missing then; natural regeneration runs as for any NPC. Live kills and RSProx: every
   * recorded heal splat lands on `appear + 6 (mod 10)` and restores the whole deficit, 1 to 9 ticks after
   * the hits (great-olm-facts-spec.md). A run start or a phase jump counts from its own tick. Policy (no
   * capture): from the final stand's tick there is no top-up, so a hit landing on it stays (`ByLHHnoS@4679`)
   * and so does any damage since the last top-up; a top-up sees the hits that landed earlier in its band.
   */
  private topUpHead(ctx: EncounterContext): void {
    if (
      this.headState === 'fallen' ||
      this.phase === 'head' ||
      (this.headPhaseStartTick !== null && ctx.tick >= this.headPhaseStartTick)
    )
      return;
    const sinceAppear = ctx.tick - this.headTopUpAnchorTick;
    if (sinceAppear < OLM_HEAD_TOP_UP_FIRST_TICKS) return;
    if ((sinceAppear - OLM_HEAD_TOP_UP_FIRST_TICKS) % OLM_HEAD_TOP_UP_INTERVAL_TICKS !== 0) return;
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    if (!head?.alive || head.vitals.hp <= 0) return;
    const deficit = head.vitals.maxHp - head.vitals.hp;
    if (deficit > 0) applyNpcHealing(head, deficit, ctx.tickEvents);
  }

  private stepClawTimers(ctx: EncounterContext): void {
    if (ctx.tick === this.leftClawAutoHealEndTick) {
      ctx.tickEvents.emit({ type: OLM_AUTO_HEAL_END_EVENT, position: [...OLM_SOUND_ORIGINS[this.side].autoHeal] });
    }
    if (this.leftClawState === 'clenched') {
      this.leftClawClenchTicks--;
      if (this.leftClawClenchTicks <= 0) {
        this.leftClawState = 'active';
        this.leftClawClenchTicks = 0;
        this.liftLeftClawAttackBlock(ctx);
        this.leftClawWindowDamage = 0;
        this.setPartOneShotAnim(
          this.leftClawAnim,
          OLM_SEQS.leftClaw.unclench,
          ctx.tick,
          OLM_CLENCH_SEQ_TICKS,
          OLM_SEQS.leftClaw.idle,
        );
      }
    }

    if (this.leftClawState === 'crippled' && this.phase === 3) {
      this.leftClawCrippleTicks--;
      if (this.leftClawCrippleTicks <= 0) {
        this.reviveClaw('left', ctx);
      } else {
        this.stepRegenBar('left', this.leftClawCrippleTicks, ctx);
      }
    }

    if (this.rightClawState === 'crippled' && this.phase === 3) {
      this.rightClawCrippleTicks--;
      if (this.rightClawCrippleTicks <= 0) {
        this.reviveClaw('right', ctx);
      } else {
        this.stepRegenBar('right', this.rightClawCrippleTicks, ctx);
      }
    }
  }

  /**
   * The bar over a P3 hand that is down (`createOlmClawRegenActor`): it appears 3 ticks after the hand's
   * fall seq and fills until the regain (recordings: 26/26 in the 22 full views, `kyaBh0bd` fall 7933,
   * bar 7936 to the regain at 7966).
   */
  private stepRegenBar(hand: 'left' | 'right', crippleTicks: number, ctx: EncounterContext): void {
    if (crippleTicks > OLM_REGEN_BAR_TICKS) return;
    const filled = OLM_REGEN_BAR_TICKS - crippleTicks;
    const bar = ctx.world.getNpc(OLM_CLAW_REGEN_ACTOR_IDS[hand]);
    if (bar) {
      bar.healthBarVitals = { hp: filled, maxHp: OLM_REGEN_BAR_TICKS };
      return;
    }
    const spawns = OLM_NPC_SPAWNS[this.side];
    ctx.spawnNpc(
      createOlmClawRegenActor(
        hand,
        {
          position: hand === 'left' ? spawns.leftClaw : spawns.rightClaw,
          facingAngle: spawns.facingAngle,
          addedTick: ctx.tick,
        },
        filled,
        OLM_REGEN_BAR_TICKS,
      ),
    );
  }

  private despawnRegenBars(
    ctx: Pick<EncounterContext, 'world' | 'despawnNpc'>,
    hands: readonly ('left' | 'right')[] = ['left', 'right'],
  ): void {
    for (const hand of hands) {
      const id = OLM_CLAW_REGEN_ACTOR_IDS[hand];
      if (ctx.world.getNpc(id)) ctx.despawnNpc(id);
    }
  }

  /** P3: a claw left down for the whole window comes back at full HP, unattackable for its first ticks. */
  private reviveClaw(hand: 'left' | 'right', ctx: EncounterContext): void {
    this.despawnRegenBars(ctx, [hand]);
    const spawns = OLM_NPC_SPAWNS[this.side];
    const targetableFromTick = ctx.tick + OLM_PART_UNATTACKABLE_TICKS;
    const riseEndTick = ctx.tick + OLM_RISE_TO_ACTIVE_LOC_TICKS;
    this.setPartLoc(hand === 'left' ? 'leftClaw' : 'rightClaw', ctx.tick, 'hidden', {
      kind: 'active',
      tick: riseEndTick,
    });
    if (hand === 'left') {
      this.leftClawState = 'active';
      this.leftClawCrippleTicks = 0;
      this.leftClawWindowDamage = 0;
      // FITTED (great-olm-policy.md): the rotation restarts at Crystal Burst, the first special cast once
      // the rise is over; the SPECIAL step during the rise is skipped without using it up (3/3 recorded
      // regains: `aubQPjl1@6175`, `kyaBh0bd@7966`, `gUS5-fHs@4980`).
      this.specialIndex = 0;
      this.leftClawRiseEndTick = riseEndTick;
      this.schedulePartOneShotAnim(
        this.leftClawAnim,
        OLM_SEQS.leftClaw.rise,
        ctx.tick + OLM_RISE_SEQ_DELAY_TICKS,
        ctx.tick,
        OLM_RISE_ANIM_TICKS,
        OLM_SEQS.leftClaw.idle,
      );
      if (ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
      ctx.spawnNpc(
        createOlmLeftClawActor({
          position: spawns.leftClaw,
          facingAngle: spawns.facingAngle,
          addedTick: ctx.tick,
          targetableFromTick,
        }),
      );
    } else {
      this.rightClawState = 'active';
      this.rightClawCrippleTicks = 0;
      this.leftClawGripping = false;
      this.schedulePartOneShotAnim(
        this.rightClawAnim,
        OLM_SEQS.rightClaw.rise,
        ctx.tick + OLM_RISE_SEQ_DELAY_TICKS,
        ctx.tick,
        OLM_RISE_ANIM_TICKS,
        OLM_SEQS.rightClaw.idle,
      );
      if (this.leftClawState === 'active') {
        if (this.leftClawAnim.returnTick !== null) {
          this.leftClawAnim.returnSeqId = OLM_SEQS.leftClaw.idle;
        } else {
          this.setPartIdleAnim(this.leftClawAnim, OLM_SEQS.leftClaw.idle, ctx.tick);
        }
      }
      if (ctx.world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
      ctx.spawnNpc(
        createOlmRightClawActor({
          position: spawns.rightClaw,
          facingAngle: spawns.facingAngle,
          addedTick: ctx.tick,
          targetableFromTick,
        }),
      );
    }
    emitGameMessage(ctx.tickEvents, `The Great Olm regains control of its ${hand} claw!`);
  }

  private handleClawDefeated(hand: 'left' | 'right', tick: number, fallTick: number, ctx: EncounterContext): void {
    this.clawFallTicks[hand] = fallTick;
    // The head fall or final stand follows the later of the two claws' fall seqs: with both killed on
    // one tick, the other claw's may be the later one whichever defeat is adjudicated last. A lone
    // P3 claw's regain follows its own.
    const fallOffset = Math.max(this.clawFallTicks.left, this.clawFallTicks.right) - tick;
    const ownFallOffset = fallTick - tick;
    if (this.phase === 1 || this.phase === 2) {
      if (hand === 'left') {
        if (this.leftClawState === 'defeated') return;
        this.leftClawState = 'defeated';
        this.leftClawClenchTicks = 0;
        this.leftClawGripping = false;
        this.endLeftClawAutoHeal();
        this.scheduleClawFall('left', fallTick, tick, ctx);
      } else {
        if (this.rightClawState === 'defeated') return;
        this.rightClawState = 'defeated';
        this.scheduleClawFall('right', fallTick, tick, ctx);
      }

      if (this.leftClawState === 'defeated' && this.rightClawState === 'defeated') {
        this.beginPhaseTransition(fallOffset);
      }
      return;
    }

    if (this.phase === 3) {
      const otherAlreadyDown =
        hand === 'left'
          ? this.rightClawState === 'crippled' || this.rightClawState === 'defeated'
          : this.leftClawState === 'crippled' || this.leftClawState === 'defeated';

      // Only the dying claw falls; one already down stays down (recordings: `NGECvgVC@5257`).
      this.scheduleClawFall(hand, fallTick, tick, ctx);
      if (otherAlreadyDown) {
        this.leftClawState = 'defeated';
        this.rightClawState = 'defeated';
        this.resetClawTimers();
        // A bar already standing goes with this claw's fall seq, not its lethal hit (live kills 37/37); one
        // not yet up never comes.
        if (fallTick <= tick) this.despawnRegenBars(ctx);
        else for (const id of Object.values(OLM_CLAW_REGEN_ACTOR_IDS)) this.schedulePartRemoval(id, fallTick, ctx);
        // The final stand comes on the heartbeat a P1/P2 head fall would (see transitionFallDelay), the head
        // acting through the wait.
        this.headPhaseStartTick = tick + this.transitionFallDelay(fallOffset);
      } else if (hand === 'left') {
        this.leftClawState = 'crippled';
        // Counted down from the next tick: the regain comes 33 ticks after the fall seq.
        this.leftClawCrippleTicks = OLM_CRIPPLE_FALL_TO_REGAIN_TICKS + ownFallOffset;
        this.leftClawClenchTicks = 0;
        this.leftClawGripping = false;
        this.endLeftClawAutoHeal();
      } else {
        this.rightClawState = 'crippled';
        this.rightClawCrippleTicks = OLM_CRIPPLE_FALL_TO_REGAIN_TICKS + ownFallOffset;
      }
    }
  }

  /** A defeated or crippled claw's fall seq (`7370` / `7352`), from its death processing, and its NPC's removal. */
  private scheduleClawFall(
    hand: 'left' | 'right',
    fallTick: number,
    tick: number,
    ctx: Pick<EncounterContext, 'world'>,
  ): void {
    const id = hand === 'left' ? OLM_LEFT_CLAW_ACTOR_ID : OLM_RIGHT_CLAW_ACTOR_ID;
    this.schedulePartRemoval(id, fallTick + OLM_CLAW_FALL_TO_REMOVAL_TICKS, ctx);
    this.setPartLoc(hand === 'left' ? 'leftClaw' : 'rightClaw', tick, null, {
      kind: 'empty',
      tick: fallTick + OLM_FALL_TO_EMPTY_LOC_TICKS,
    });
    const [anim, seqs] =
      hand === 'left' ? [this.leftClawAnim, OLM_SEQS.leftClaw] : [this.rightClawAnim, OLM_SEQS.rightClaw];
    this.schedulePartOneShotAnim(anim, seqs.fall, fallTick, tick, 3, seqs.hidden);
  }

  /**
   * P1/P2 last claw death: the head keeps acting on its action beats (`stepActionCycle`), falls on the
   * next 2-tick heartbeat at least 3 ticks after the claw's fall seq ({@link transitionFallDelay}) and
   * rises on the other wall {@link OLM_FALL_TO_RISE_TICKS} later (`completeNpcBand` counts down).
   */
  private beginPhaseTransition(fallOffset: number): void {
    this.transitionTicks = this.transitionFallDelay(fallOffset) + OLM_FALL_TO_RISE_TICKS;
    this.leftClawGripping = false;
    this.reinstallArenaConfig();
  }

  private startHeadFall(ctx: EncounterContext): void {
    this.headState = 'fallen';
    this.setPartLoc('head', ctx.tick, null, { kind: 'empty', tick: ctx.tick + OLM_FALL_TO_EMPTY_LOC_TICKS });
    this.setPartOneShotAnim(this.headAnim, OLM_SEQS.headNormal.fall, ctx.tick, 3, OLM_SEQS.headNormal.hidden);
    this.emitPhaseAnimSound(ctx, 'fall');
    this.clearTemporaryEffects();
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    if (head) {
      head.untargetable = true;
      this.schedulePartRemoval(OLM_HEAD_ACTOR_ID, ctx.tick + OLM_HEAD_FALL_TO_REMOVAL_TICKS, ctx);
    }
    // Waves from fall + 6 through the rise (fall + 34): 15 waves (recordings: 22/22 transitions).
    // The action clock ran until this tick (not on it): `fall + 6` is an action beat when the timer,
    // which would reach 0 on `fall + headActionTimer - 1`, is 3 mod 4 now.
    this.crystalWaves = {
      nextTick: ctx.tick + OLM_TRANSITION_CRYSTALS_AFTER_FALL_TICKS,
      endTick: ctx.tick + OLM_FALL_TO_RISE_TICKS,
      single: this.headActionTimer % 4 === 3,
    };
  }

  /** Head Phase waves run until victory; a direct start opens single on its first action beat, P3->Head on the heartbeat. */
  private startHeadPhaseCrystalWaves(firstWaveTick: number, single: boolean): void {
    this.crystalWaves = { nextTick: firstWaveTick, endTick: Number.POSITIVE_INFINITY, single };
  }

  /** The next phase rises on the other wall ({@link riseOnWall}). */
  private completePhaseTransition(ctx: EncounterContext): void {
    const prevPhase = this.phase;
    const prevElement = this.element;

    this.phase = prevPhase === 1 ? 2 : 3;
    this.side = this.side === 'east' ? 'west' : 'east';
    this.element = this.chooseElement(this.phase, prevElement);
    // The fresh head draws its own auto style (live kills: the autos either side of a rise switch 30/50,
    // within a phase 500/2,363).
    this.lastAutoStyle = this.drawAutoStyle();
    this.riseOnWall(ctx);
  }

  /**
   * The rise of the phase, side and element already chosen (a phase transition's, or a P1 start's on its
   * first tick): its parts appear unattackable for {@link OLM_PART_UNATTACKABLE_TICKS}, their rise
   * animations start {@link OLM_RISE_SEQ_DELAY_TICKS} ticks later (`startRiseAnimations`), and the first
   * head action comes one action gap after the window, or a tick after it in P1.
   */
  private riseOnWall(ctx: EncounterContext): void {
    this.headTopUpAnchorTick = ctx.tick;
    this.emitElementLine(ctx);
    this.resetCycleState();
    this.resetCooldowns();

    // Evict player from the newly occupied wall alcove if they stood in it during transition.
    const playerPos = this.livePlayerPos(ctx);
    const blockedAlcove: Coordinate = this.side === 'east' ? [38, 48] : [27, 40];
    if (playerPos[0] === blockedAlcove[0] && playerPos[1] === blockedAlcove[1]) {
      const safeX = this.side === 'east' ? OLM_ARENA_RECT.maxX : OLM_ARENA_RECT.minX;
      ctx.teleportPlayer([safeX, blockedAlcove[1]], ctx.world.getPlayer()?.facing ?? 0);
    }

    this.headState = 'active';
    this.leftClawState = 'active';
    this.rightClawState = 'active';
    this.resetClawTimers();

    const activeLocAt = { kind: 'active', tick: ctx.tick + OLM_RISE_TO_ACTIVE_LOC_TICKS } as const;
    for (const part of ['head', 'leftClaw', 'rightClaw'] as const)
      this.setPartLoc(part, ctx.tick, 'hidden', activeLocAt);
    // Still below the wall until the rise animations start (OLM_RISE_SEQ_DELAY_TICKS).
    this.setPartIdleAnim(this.headAnim, OLM_SEQS.headNormal.hidden, ctx.tick);
    this.setPartIdleAnim(this.leftClawAnim, OLM_SEQS.leftClaw.hidden, ctx.tick);
    this.setPartIdleAnim(this.rightClawAnim, OLM_SEQS.rightClaw.hidden, ctx.tick);

    const spawns = OLM_NPC_SPAWNS[this.side];
    const targetableFromTick = ctx.tick + OLM_PART_UNATTACKABLE_TICKS;
    ctx.spawnNpc(
      createOlmHeadActor({
        position: spawns.head,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );
    ctx.spawnNpc(
      createOlmLeftClawActor({
        position: spawns.leftClaw,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );
    ctx.spawnNpc(
      createOlmRightClawActor({
        position: spawns.rightClaw,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );

    this.risingTicks = OLM_PART_UNATTACKABLE_TICKS;
    this.reinstallArenaConfig();
  }

  /**
   * "The Great Olm rises with the power of acid." (flame, crystal) as an elemental phase's parts appear, the
   * element's name colored (RSProx; no line for P3).
   */
  private emitElementLine(ctx: EncounterContext): void {
    if (this.element === 'empowered') return;
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'game',
      segments: [
        { text: 'The Great Olm rises with the power of ' },
        { text: this.element, color: OLM_ELEMENT_CHAT_COLORS[this.element] },
        { text: '.' },
      ],
    });
  }

  private startRiseAnimations(ctx: EncounterContext): void {
    const empowered = this.isEmpowered();
    this.setPartOneShotAnim(
      this.headAnim,
      empowered ? OLM_SEQS.headEmpowered.rise : OLM_SEQS.headNormal.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      olmHeadIdleSeq('MIDDLE', empowered),
    );
    this.setPartOneShotAnim(
      this.leftClawAnim,
      OLM_SEQS.leftClaw.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      OLM_SEQS.leftClaw.idle,
    );
    this.setPartOneShotAnim(
      this.rightClawAnim,
      OLM_SEQS.rightClaw.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      OLM_SEQS.rightClaw.idle,
    );
    this.emitPhaseAnimSound(ctx, 'rise');
  }

  /**
   * On a heartbeat, before the cycle steps: its first wave comes this tick, 1 crystal on an action
   * beat (the head acts this tick, `headActionTimer === 1`) and 3 between (21/21 recorded: 11 and 10).
   */
  private enterHeadPhase(ctx: EncounterContext): void {
    this.phase = 'head';
    this.startHeadPhaseCrystalWaves(ctx.tick, this.headActionTimer % 4 === 1);
    emitGameMessage(ctx.tickEvents, 'The Great Olm is giving its all. This is its final stand.');
  }

  /**
   * The head's death, which decides the fight (great-olm-policy.md, Victory Cleanup). Its fall seq
   * starts with the death processing (`fallTick`, the death tick or the next); the exit comes
   * {@link OLM_FALL_TO_EMPTY_LOC_TICKS} later and the win {@link OLM_EXIT_CRYSTAL_SHATTER_TICKS} after
   * that (`stepVictory`).
   */
  private completeVictory(
    tick: number,
    fallTick: number,
    ctx: EncounterContext,
    ownership: EncounterCompletionOwnership,
  ): void {
    this.isComplete = true;
    this.headState = 'fallen';
    this.despawnRegenBars(ctx);
    this.schedulePartOneShotAnim(
      this.headAnim,
      OLM_SEQS.headNormal.fall,
      fallTick,
      tick,
      4,
      OLM_SEQS.headNormal.hidden,
    );
    this.schedulePartRemoval(OLM_HEAD_ACTOR_ID, fallTick + OLM_DEAD_HEAD_FALL_TO_REMOVAL_TICKS, ctx);
    const exitTick = fallTick + OLM_FALL_TO_EMPTY_LOC_TICKS;
    const completionTick = exitTick + OLM_EXIT_CRYSTAL_SHATTER_TICKS;
    this.setPartLoc('head', tick, null, { kind: 'empty', tick: exitTick });
    this.victory = { fallTick, exitTick, completionTick };
    // The cleared hazards' cues go too; the head's autos in flight still land, so theirs stay.
    this.cueCut = { beforeTick: tick + 1, includesAutos: false };
    if (fallTick <= tick) this.emitPhaseAnimSound(ctx, 'fall');
    // Policy: the hazards still in flight are cleared; in the game they play out.
    for (const fw of this.flameWalls) this.despawnFires(ctx, fw);
    this.clearAllHazardState();
    this.reinstallArenaConfig();
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'resolving',
        decisiveTick: tick,
        completionTick,
        primaryActorId: OLM_HEAD_ACTOR_ID,
        // Every part, so the victory stats count the claws' HP too.
        completionActorIds: [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID],
      };
    }
  }

  private emitPhaseAnimSound(ctx: EncounterContext, kind: 'fall' | 'rise'): void {
    ctx.tickEvents.emit({ type: OLM_PHASE_ANIM_EVENT, kind, position: [...OLM_SOUND_ORIGINS[this.side].head] });
  }

  /**
   * After the head's death (`completeVictory`): its delayed fall seq, the exit, then the win. Its
   * scene objects (the exit crystal and the chest) are `OlmSceneObjectController`'s.
   */
  private stepVictory(ctx: EncounterContext): void {
    const victory = this.victory;
    if (victory === null) return;
    this.tickPartAnimReturn(this.headAnim, ctx.tick);
    if (ctx.tick === victory.fallTick) this.emitPhaseAnimSound(ctx, 'fall');
    if (ctx.tick === victory.exitTick) {
      // The exit crystal (LOC `30018`) shatters: seq `7506`, its sounds from its corner tile, and
      // graphic `1337` on the floor of the chest's tile, 5 cycles late (recordings 22/22).
      const [x, y] = OLM_EXIT_CRYSTAL_TILE;
      const [chestX, chestY] = OLM_CHEST_TILE;
      emitEncounterVisual(ctx.tickEvents, {
        animations: [],
        projectiles: [],
        graphics: [
          tileGraphic(OLM_SPOTANIMS.exitCrystalShatter, chestX, chestY, OLM_EXIT_SHATTER_GRAPHIC_DELAY_CYCLES),
        ],
      });
      ctx.tickEvents.emit({ type: OLM_EXIT_CRYSTAL_EVENT, position: [x, y] });
      emitGameMessage(ctx.tickEvents, 'As the Great Olm collapses, the crystal blocking your exit has been shattered.');
    }
    // The head's death decided the fight: a player killed during the closeout (by a hit already in
    // flight) does not undo it, and the engine stops with the player's death.
    const decided = ctx.tick >= victory.completionTick || !ctx.world.getPlayer()?.alive;
    if (this.outcome.phase === 'resolving' && decided) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
  }

  /**
   * At a P1/P2 head fall. Launched Prayer Spheres finish, with the damage they leave for the next tick
   * (recordings: impacts on the fall tick, `DmNE3_ZY@2471`, and after it, `OeNrkmq8@3675`); a portal's
   * damage is always due before a fall could clear it. Flame Walls, their Fires and a running Deep Burn
   * run on to their normal end (great-olm-facts-spec.md): `stepFlameWalls` and `stepDeepBurn` keep
   * running through the transition, and the arena keeps the walls' tiles while the side is null.
   */
  private clearTemporaryEffects(): void {
    // Spits still in flight leave no pool; a drip runs on (live kills: drips cast 2 ticks before a
    // fall kept adding pools for their full length).
    this.pendingAcidSplashes = [];
    // A Deep Burn still in flight is dropped as the spits are (policy: no recording has one).
    this.deepBurnLandTick = null;
    // A Targeted Falling Crystals stream runs on to its 11th drop (live kills: every cast running at a
    // fall), so it is not cleared here.
    this.queuedDebugSpheres = [];
    this.lifeSiphons = [];
  }

  /**
   * Sphere impacts. At impact the matching protection prayer blocks the sphere outright; otherwise it
   * deals floor(HP / 2) typeless, judged on the HP the player has at impact before that tick's queued
   * hits, with the hitsplat one tick after the impact graphic.
   */
  private stepPendingSpheres(ctx: EncounterContext, player: PlayerActor, visuals: VisualBatch): void {
    const remaining: PendingPrayerSphere[] = [];
    for (const entry of this.pendingSpheres) {
      if (ctx.tick < entry.impactTick) {
        remaining.push(entry);
        continue;
      }
      const { hitSpotAnim, requiredPrayer } = PRAYER_SPHERE_CONFIG[entry.sphere];
      visuals.graphics.push({
        spotAnimId: hitSpotAnim,
        target: { kind: 'attached', actorId: player.id },
        delayCycles: 0,
        height: 64,
      });

      if (player.activePrayer !== requiredPrayer) {
        this.pendingHazardDamage.push({
          tick: ctx.tick + 1,
          damage: Math.floor(player.vitals.hp / 2),
          source: 'OlmPrayerSphere',
        });
      }
    }
    this.pendingSpheres = remaining;
  }

  private stepPendingHazardDamage(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const waiting: PendingHazardDamage[] = [];
    for (const entry of this.pendingHazardDamage) {
      if (ctx.tick < entry.tick) {
        waiting.push(entry);
        continue;
      }
      damages.push({
        baseDamage: entry.damage,
        attackType: 'typeless',
        source: entry.source,
        ...(entry.hpAtCalculation === undefined ? {} : { hpAtCalculation: entry.hpAtCalculation }),
      });
    }
    this.pendingHazardDamage = waiting;
  }

  /**
   * A Deep Burn starts on the tick its projectile lands, with the infection line, and pulses every 8
   * ticks from then, six in all: graphic `1351` on the player (and its `740`) as the player says
   * "Burn with me!" over their head and in public chat, 2 drained from each combat stat (to no less
   * than 1, the shared `drainStat` floor) and from Prayer at once, and 5 typeless the next tick
   * (RSProx `sub-843`). The last pulse sends the dissipate line.
   */
  private stepDeepBurn(ctx: EncounterContext, player: PlayerActor, visuals: VisualBatch): void {
    if (this.deepBurnLandTick !== null && ctx.tick >= this.deepBurnLandTick) {
      this.deepBurnLandTick = null;
      // A fresh hit restarts the burn; the first pulse is this tick.
      this.burnTicksRemaining = (DEEP_BURN_PULSES - 1) * DEEP_BURN_PULSE_INTERVAL_TICKS + 1;
      emitGameMessage(ctx.tickEvents, 'The Great Olm infects you with a burning overwhelming power.');
    }
    if (this.burnTicksRemaining <= 0) return;
    this.burnTicksRemaining--;
    if (this.burnTicksRemaining % DEEP_BURN_PULSE_INTERVAL_TICKS !== 0) return;
    visuals.graphics.push({
      spotAnimId: OLM_SPOTANIMS.burnSpot,
      target: { kind: 'attached', actorId: player.id },
      delayCycles: 0,
      height: DEEP_BURN_SPOT_HEIGHT,
    });
    ctx.tickEvents.emit({
      type: 'overhead_text',
      anchor: { kind: 'actor', actorId: player.id },
      overheadText: DEEP_BURN_SAY,
      durationCycles: PLAYER_OVERHEAD_TEXT_CYCLES,
    });
    let nextStats = player.stats;
    for (const skill of COMBAT_SKILLS) {
      nextStats = withStatCurrent(nextStats, skill, drainStat(nextStats[skill].current, DEEP_BURN_STAT_DRAIN));
    }
    player.stats = nextStats;
    ctx.drainPlayerPrayer(DEEP_BURN_STAT_DRAIN);
    this.pendingHazardDamage.push({ tick: ctx.tick + 1, damage: DEEP_BURN_DAMAGE, source: 'OlmDeepBurn' });
    if (this.burnTicksRemaining === 0) {
      emitGameMessage(ctx.tickEvents, 'You feel the deep burning inside dissipate.');
    }
    // The client also prints the say as the player's public chat, after the tick's game lines.
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'public',
      speaker: LOCAL_PLAYER_NAME,
      segments: [{ text: DEEP_BURN_SAY }],
    });
  }

  /**
   * Falling crystal waves every 2 ticks while a window is open, alternating 1 crystal on the player's
   * start-of-tick tile (`0 mod 4` action beats) and 3 over the floor (`pickStratifiedFloorTiles`) (`2 mod 4`
   * half-beats; 24/24 across RSProx + outside.wiki, 41/41 single crystals on the solo player's tile).
   * The schedule keeps running while the toggles are off, so turning them back on keeps the cadence.
   */
  private stepCrystalWaves(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    startPos: Coordinate,
    visuals: VisualBatch,
  ): void {
    const waves = this.crystalWaves;
    if (!waves || ctx.tick < waves.nextTick) return;
    if (ctx.tick > waves.endTick) {
      this.crystalWaves = null;
      return;
    }
    const single = waves.single;
    waves.nextTick = ctx.tick + OLM_CRYSTAL_WAVE_INTERVAL_TICKS;
    waves.single = !single;
    if (mechanics.olmAttacks === false || mechanics.olmSpecials === false) return;
    const tiles = single
      ? [[...startPos] as Coordinate]
      : pickStratifiedFloorTiles(0, OLM_FLOOR_INDEX_MAX, OLM_TRIPLE_CRYSTAL_COUNT, this.random);
    for (const tile of tiles) this.spawnFallingCrystal('ambient', tile, ctx.tick, visuals);
    // A transition wave's launch sound, once a wave (recordings: 600/600 P1/P2 transition waves, none
    // in the Head Phase, `OeNrkmq8@3447`).
    if (Number.isFinite(waves.endTick)) {
      ctx.tickEvents.emit({ type: OLM_TRANSITION_WAVE_EVENT, position: [...OLM_TRANSITION_WAVE_SOUND_ORIGIN] });
    }
  }

  /**
   * A Targeted Falling Crystals drop, on the target's start-of-tick tile (great-olm-facts-spec.md). Like
   * the crystal waves, the toggles skip drops without stopping the schedule.
   */
  private stepTargetedCrystals(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    player: PlayerActor,
    startPos: Coordinate,
    visuals: VisualBatch,
  ): void {
    if (this.targetedCrystalsRemaining <= 0 || ctx.tick < this.nextTargetedCrystalTick) return;
    this.targetedCrystalsRemaining--;
    this.nextTargetedCrystalTick = ctx.tick + OLM_TARGETED_CRYSTAL_INTERVAL_TICKS;
    if (mechanics.olmAttacks === false || mechanics.olmSpecials === false) return;
    visuals.graphics.push(targetedCrystalAura(player.id));
    this.spawnFallingCrystal('targeted', startPos, ctx.tick, visuals);
  }

  /**
   * Acid pools, after this band's other hazards. A pool hits a player who started the tick on it, from
   * the tick after it appears through the tick it goes: the hit is judged before this tick's pools are
   * added. Then expired pools go, spray pools land, and a drip pools the tile the player is on and the
   * tiles last tick's steps passed. A tile that already has a pool keeps it, and its end (RSProx).
   */
  private stepAcidPools(
    ctx: EncounterContext,
    player: PlayerActor,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
  ): void {
    const tick = ctx.tick;
    if (this.acidPools.some((pool) => pool.x === startPos[0] && pool.y === startPos[1])) {
      damages.push({
        baseDamage: this.randomInt(OLM_ACID_POOL_MIN_DAMAGE, OLM_ACID_POOL_MAX_DAMAGE),
        attackType: 'typeless',
        source: 'OlmAcidPool',
        applyPoison: OLM_ACID_POOL_POISON_SEVERITY,
        hitsplatType: 'poison',
      });
    }
    this.acidPools = this.acidPools.filter((pool) => pool.expireTick > tick);

    const inFlight: PendingAcidSplash[] = [];
    for (const splash of this.pendingAcidSplashes) {
      if (tick < splash.landTick) {
        inFlight.push(splash);
        continue;
      }
      this.addAcidPool(splash.x, splash.y, tick, OLM_ACID_SPRAY_POOL_TICKS);
      ctx.tickEvents.emit({ type: OLM_ACID_SPLASH_EVENT, position: [splash.x, splash.y] });
    }
    this.pendingAcidSplashes = inFlight;

    const drip = this.acidDrip;
    if (drip && tick > drip.castTick) {
      for (const [x, y] of [...player.movementPath, this.livePlayerPos(ctx)]) {
        this.addAcidPool(x, y, tick, OLM_ACID_DRIP_POOL_TICKS);
      }
      if (tick >= drip.endTick) this.acidDrip = null;
    }
  }

  private addAcidPool(x: number, y: number, tick: number, lifeTicks: number): void {
    if (this.acidPools.some((pool) => pool.x === x && pool.y === y)) return;
    this.acidPools.push({ x, y, expireTick: tick + lifeTicks });
  }

  private stepCrystalBursts(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    // Kept through its eruption tick, when the large crystals (LOC 30034) show. The tick after, the
    // crystal goes and its shatter plays on the tile.
    const remaining: CrystalBurstState[] = [];
    for (const burst of this.crystalBursts) {
      if (ctx.tick >= burst.eruptTick + OLM_CRYSTAL_BURST_SHATTER_AFTER_ERUPT_TICKS) {
        visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.crystalBurstShatter, burst.x, burst.y));
        continue;
      }
      remaining.push(burst);
      if (ctx.tick !== burst.eruptTick) continue;
      // The eruption has no graphic of its own.
      ctx.tickEvents.emit({ type: OLM_CRYSTAL_BURST_EVENT, position: [burst.x, burst.y] });
      if (startPos[0] !== burst.x || startPos[1] !== burst.y) continue;
      damages.push({
        baseDamage: this.randomInt(OLM_CRYSTAL_BURST_MIN_DAMAGE, OLM_CRYSTAL_BURST_MAX_DAMAGE),
        attackType: 'typeless',
        source: 'OlmCrystalBurst',
      });
      this.shovePlayerOffTile(ctx);
      emitGameMessage(ctx.tickEvents, 'The crystal beneath your feet grows rapidly and shunts you to the side.');
    }
    this.crystalBursts = remaining;
  }

  /**
   * A bomb's detonation: its LOC goes, `40` plays on its tile, and each bomb in range of the start-of-tick
   * tile hits separately. The hit is judged and dealt here, with no earlier calculation point (no
   * `hpAtCalculation`): who is in range can change up to the detonation tick, and the graphic and the hit
   * come together (live kills).
   */
  private stepCrystalBombs(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: CrystalBombState[] = [];
    for (const bomb of this.crystalBombs) {
      if (ctx.tick < bomb.explodeTick) {
        remaining.push(bomb);
        continue;
      }
      visuals.graphics.push(
        tileGraphic(OLM_SPOTANIMS.crystalBombExplode, bomb.x, bomb.y, 0, OLM_CRYSTAL_BOMB_EXPLODE_HEIGHT),
      );
      const d = chebyshevDistance(startPos, [bomb.x, bomb.y]);
      if (d <= OLM_CRYSTAL_BOMB_RADIUS) {
        damages.push({
          baseDamage: OLM_CRYSTAL_BOMB_DAMAGE_PER_RING * (OLM_CRYSTAL_BOMB_RADIUS + 1 - d),
          attackType: 'typeless',
          source: 'OlmCrystalBomb',
        });
      }
    }
    this.crystalBombs = remaining;
  }

  /**
   * A bolt keeps travelling after a hit (recordings). Its graphic (`1356`, 45 cycles) is sent anew on
   * each tile it moves to, so the last one fades out behind it: one per bolt per tick in the later
   * delayed-action timing the simulator keeps (great-olm-policy.md).
   */
  private stepLightningBolts(
    ctx: EncounterContext,
    player: PlayerActor,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: LightningBoltState[] = [];
    for (const bolt of this.lightningBolts) {
      if (ctx.tick > bolt.spawnTick) {
        const nextY = bolt.y + bolt.dy;
        if (!isOlmMainFloorTile(bolt.x, nextY)) continue;
        bolt.y = nextY;
        visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lightning, bolt.x, bolt.y));
      }
      remaining.push(bolt);

      if (startPos[0] !== bolt.x || startPos[1] !== bolt.y) continue;
      damages.push({
        baseDamage: this.randomInt(OLM_LIGHTNING_MIN_DAMAGE, olmLightningMaxHit(this.phase)),
        attackType: 'typeless',
        source: 'OlmLightning',
        disablesProtectionPrayersForTicks: OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS,
      });
      ctx.bindPlayerMovementUntil(ctx.tick + olmLightningBindTicks(this.phase));
      // `<col=ff0000>` (RSProx 19/19), then the injury line in `@mes_hl_red@` (live kills 41/41), in that
      // order in all 12 recorded hits. Every recorded hit dropped a protection prayer, so the injury line
      // is sent only when there is one to drop (great-olm-open-questions.md 14).
      emitGameMessage(ctx.tickEvents, "You've been electrocuted to the spot!", OLM_RED_LINE_COLOR);
      if (player.activePrayer !== null && PROTECTION_PRAYERS.has(player.activePrayer)) {
        emitGameMessage(
          ctx.tickEvents,
          "You've been injured and can't use protection prayers!",
          CHAT_HIGHLIGHT_COLORS.red,
        );
      }
    }
    this.lightningBolts = remaining;
  }

  /**
   * Solo portal: the portal graphic (1359, 67 cycles) plays on the player every 2 ticks from the cast
   * through the teleport, and on the portal's tile every 2 ticks from cast + 2 (recordings: 18/19
   * casts, e.g. `cEhyuva1@2905`; the other ended early); the tile has no lasting effect. At cast + 8 a
   * player not already on the portal is moved onto it, and deterministic damage (`5 * d` in P1/P2,
   * `floor(5.4 * d)` in empowered P3; 207/207 RuneLogs warps, uncapped at 50) lands a tick later,
   * capped to the HP the player has at the warp, so eating on the next tick survives it (tick eating;
   * great-olm-policy.md, Portal damage).
   * Olm does not heal from it (recordings: 19 casts). The portal can stand on a Flame Wall's tiles or
   * its corridor; a warp onto a wall tile that already blocks leaps the player off it
   * ({@link leapOffBlockingWallTile}).
   */
  private stepPortals(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const player = ctx.world.getPlayer();
    const remaining: PortalState[] = [];
    for (const portal of this.portals) {
      const elapsed = ctx.tick - portal.castTick;
      if (elapsed >= 0 && elapsed <= OLM_PORTAL_TELEPORT_TICKS && elapsed % 2 === 0) {
        if (player) {
          visuals.graphics.push({
            spotAnimId: OLM_SPOTANIMS.portalWhite,
            target: { kind: 'attached', actorId: player.id },
            delayCycles: 0,
            height: 0,
          });
        }
        if (elapsed >= OLM_PORTAL_TILE_SHOWN_TICKS) {
          visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.portalWhite, portal.x, portal.y));
        }
      }
      if (elapsed < OLM_PORTAL_TELEPORT_TICKS) {
        remaining.push(portal);
        continue;
      }
      const d = chebyshevDistance(startPos, [portal.x, portal.y]);
      if (d === 0) {
        emitGameMessage(ctx.tickEvents, 'The teleport attack has no effect!');
        continue;
      }
      // The warp sound plays on the tile the player leaves (recordings 6/6, `kyaBh0bd@3834`).
      ctx.tickEvents.emit({ type: OLM_PORTAL_WARP_EVENT, position: [...this.livePlayerPos(ctx)] });
      ctx.teleportPlayer([portal.x, portal.y], player?.facing ?? 0);
      emitGameMessage(ctx.tickEvents, 'As you had no pairing... you are taken to a random spot.');
      // Committed at the warp, before this tick's other hazards and queued hits land, as an NPC attack
      // is calculated on its turn.
      this.pendingHazardDamage.push({
        tick: ctx.tick + 1,
        damage: olmPortalDamage(this.phase, d),
        source: 'OlmPortal',
        ...(player ? { hpAtCalculation: player.vitals.hp } : {}),
      });
      this.leapOffBlockingWallTile(ctx, damages);
    }
    this.portals = remaining;
  }

  /**
   * Lands {@link OLM_FALLING_CRYSTAL_LAND_TICKS} ticks after its wave: 15–25 on the tile, 10–16 on the 8
   * around it ({@link OLM_FALLING_CRYSTAL_DAMAGE}). A targeted crystal lands {@link OLM_TARGETED_CRYSTAL_LAND_TICKS} after its drop and hits
   * its own tile only, judged and dealt on landing like a Crystal Bomb's (no `hpAtCalculation`).
   */
  private stepFallingCrystals(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: FallingCrystalState[] = [];
    for (const crystal of this.fallingCrystals) {
      if (ctx.tick < crystal.landTick) {
        remaining.push(crystal);
        continue;
      }
      const dx = Math.abs(startPos[0] - crystal.x);
      const dy = Math.abs(startPos[1] - crystal.y);
      if (crystal.targeted) {
        visuals.graphics.push(
          tileGraphic(
            OLM_SPOTANIMS.targetedCrystalShatter,
            crystal.x,
            crystal.y,
            0,
            OLM_TARGETED_CRYSTAL_SHATTER_HEIGHT,
          ),
        );
        if (dx !== 0 || dy !== 0) continue;
        damages.push({
          baseDamage: this.randomInt(OLM_TARGETED_CRYSTAL_MIN_DAMAGE, OLM_TARGETED_CRYSTAL_MAX_DAMAGE),
          attackType: 'typeless',
          source: 'OlmTargetedCrystal',
        });
        // RSProx `sub-820`, `sub-3282`, `sub-3285`: with every hit, and never with an ambient crystal's.
        emitGameMessage(ctx.tickEvents, 'The falling crystal shatters into you.');
        continue;
      }
      visuals.graphics.push(
        tileGraphic(OLM_SPOTANIMS.fallingCrystalShatter, crystal.x, crystal.y, 0, OLM_FALLING_CRYSTAL_SHATTER_HEIGHT),
      );
      if (dx === 0 && dy === 0) {
        const { min, max } = OLM_FALLING_CRYSTAL_DAMAGE;
        damages.push({ baseDamage: this.randomInt(min, max), attackType: 'typeless', source: 'OlmFallingCrystal' });
      } else if (dx <= 1 && dy <= 1) {
        const { min, max } = OLM_FALLING_CRYSTAL_SPLASH_DAMAGE;
        damages.push({ baseDamage: this.randomInt(min, max), attackType: 'typeless', source: 'OlmFallingCrystal' });
      }
    }
    this.fallingCrystals = remaining;
  }

  /**
   * A player off both pools at the start of cast + 8 takes `floor(HP / 5) + 1` (provisional fit) and the
   * head heals five times that.
   */
  private stepLifeSiphons(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const player = ctx.world.getPlayer();
    const remaining: LifeSiphonState[] = [];
    for (const siphon of this.lifeSiphons) {
      if (ctx.tick < siphon.resolveTick) {
        const elapsed = ctx.tick - (siphon.resolveTick - OLM_LIFE_SIPHON_RESOLVE_TICKS);
        if (OLM_LIFE_SIPHON_POOL_RESEND_TICKS.includes(elapsed)) {
          for (const pool of siphon.pools) {
            visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lifeSiphonPool, pool.x, pool.y));
          }
        }
        remaining.push(siphon);
        continue;
      }
      if (!player || siphon.pools.some((pool) => pool.x === startPos[0] && pool.y === startPos[1])) continue;
      // The chat line and the head's heal follow the hit once it lands (`onLifeSiphonHit`): a hazard
      // that kills the player first this tick leaves the siphon nothing to take.
      const damage = Math.floor(player.vitals.hp / 5) + 1;
      damages.push({ baseDamage: damage, attackType: 'typeless', source: 'OlmLifeSiphon' });
    }
    this.lifeSiphons = remaining;
  }

  /**
   * Flame Walls, in the later delayed-action timing: at cast + 2 the wall tiles block and a player on one
   * is scorched and, unless they step off it, leaps ({@link startFlameWallLeap}); at cast + 4 a Fire stands on each tile still blocking; at cast + 11 the walls and Fires
   * go, scorching a player still on the corridor row (great-olm-facts-spec.md). Douses open their tiles
   * here, as does a Fire gone or dead for any other reason (defensive: Fires cannot be attacked).
   */
  private stepFlameWalls(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    let collisionChanged = this.stepPendingDouses(ctx);
    const remaining: FlameWallState[] = [];

    for (const fw of this.flameWalls) {
      const age = ctx.tick - fw.castTick;
      if (!fw.blocked && age >= FLAME_WALL_BLOCK_TICKS) {
        fw.blocked = true;
        collisionChanged = true;
        this.rebuildBlockedFireTiles();
        this.startFlameWallLeap(ctx, fw, damages);
      }

      if (!fw.spawned && age >= FLAME_WALL_FIRE_SPAWN_TICKS) {
        fw.spawned = true;
        for (const tile of fw.tiles) {
          if (fw.openTiles.has(tileKey(tile[0], tile[1]))) continue;
          const actorId = `${OLM_FIRE_WALL_ACTOR_PREFIX}${this.nextHazardId++}`;
          fw.fires.push({ actorId, tile });
          ctx.spawnNpc(createOlmFireWallActor(actorId, tile, ctx.tick));
        }
      }

      for (const fire of fw.fires) {
        const key = tileKey(fire.tile[0], fire.tile[1]);
        if (fw.openTiles.has(key) || ctx.world.getNpc(fire.actorId)?.alive === true) continue;
        if (this.pendingDouses.some((douse) => douse.actorId === fire.actorId)) continue;
        fw.openTiles.add(key);
        collisionChanged = true;
      }

      if (age >= FLAME_WALL_EXPIRY_TICKS) {
        if (this.livePlayerPos(ctx)[1] === fw.corridorY) {
          damages.push({
            baseDamage: this.randomInt(FLAME_WALL_SCORCH_DAMAGE.min, FLAME_WALL_SCORCH_DAMAGE.max),
            attackType: 'typeless',
            source: 'OlmFlameWall',
          });
          emitGameMessage(ctx.tickEvents, 'You are scorched by the imbued flames.');
        }
        this.despawnFires(ctx, fw);
        collisionChanged = true;
        continue;
      }
      remaining.push(fw);
    }

    this.flameWalls = remaining;
    if (collisionChanged) {
      this.rebuildBlockedFireTiles();
      this.reinstallArenaConfig();
    }
  }

  /**
   * A player on one of the wall's tiles as it starts to block takes 5-10 typeless with the leap line
   * now, then takes their own step; one still on a blocking wall tile after it leaps off
   * ({@link finishFlameWallLeap}). Live kills: 6 of 6 players standing on the tile were hit and leapt,
   * 3 of 3 stepping off were hit, finished their step and did not leap. A portal warp onto a blocking
   * wall tile leaps the same way ({@link leapOffBlockingWallTile}). One leap a tick, so overlapping
   * walls hit once.
   */
  private startFlameWallLeap(ctx: EncounterContext, fw: FlameWallState, damages: EnvironmentalDamage[]): void {
    const [px, py] = this.livePlayerPos(ctx);
    if (this.flameWallLeapDue || !wallBlocksTile(fw, px, py)) return;
    damages.push({
      baseDamage: this.randomInt(FLAME_WALL_LEAP_DAMAGE.min, FLAME_WALL_LEAP_DAMAGE.max),
      attackType: 'typeless',
      source: 'OlmFlameWall',
    });
    emitGameMessage(ctx.tickEvents, 'You leap away from the flame, getting slightly scorched in the process.');
    this.flameWallLeapDue = true;
  }

  /**
   * After the player's own turn, a leap started this tick moves a player still on a blocking wall tile
   * one tile away from that wall's corridor, or into it where that tile is not open floor (the NE rock
   * `(37, 52)`, the entrance row's walls; {@link flameWallLeapTile}): a forced move with seq 1114. The
   * game sends the forced move the tick after the hit (RSProx `sub-820`); the simulator moves the
   * player at the end of the hit's tick. A player who stepped off keeps their walk.
   */
  private finishFlameWallLeap(ctx: EncounterContext): void {
    const [px, py] = this.livePlayerPos(ctx);
    // Walls can overlap (debug triggers), so the one that blocks the tile, not one that opened it.
    const wall = this.flameWalls.find((fw) => wallBlocksTile(fw, px, py));
    if (!wall) return;
    ctx.forceMovePlayer(this.flameWallLeapTile(ctx, wall, [px, py]), { sequenceId: OLM_KNOCKBACK_SEQ });
  }

  /**
   * One tile away from the corridor, else into it. Only overlapping walls (debug triggers can cast one
   * while another stands) can close both: then the nearest open floor tile, so the player never ends
   * the tick inside a wall (policy).
   */
  private flameWallLeapTile(ctx: EncounterContext, fw: FlameWallState, [px, py]: Coordinate): Coordinate {
    const closing = this.closingWallTiles(ctx);
    const open = ([x, y]: Coordinate) =>
      isOlmMainFloorTile(x, y) && !this.blockedFireTiles.has(tileKey(x, y)) && !closing.has(tileKey(x, y));
    const outward: Coordinate = [px, py < fw.corridorY ? py - 1 : py + 1];
    const corridor: Coordinate = [px, fw.corridorY];
    if (open(outward)) return outward;
    if (open(corridor)) return corridor;
    const span = OLM_ARENA_RECT.maxY - OLM_ARENA_RECT.minY;
    for (let r = 1; r <= span; r++) {
      for (let dy = r; dy >= -r; dy--) {
        for (let dx = -r; dx <= r; dx++) {
          const tile: Coordinate = [px + dx, py + dy];
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && open(tile)) return tile;
        }
      }
    }
    return corridor;
  }

  /**
   * A player warped onto a wall tile that already blocks is pushed out of the wall: by a maintainer's
   * recollection of the live game, not yet confirmed by a capture (open question 32). How is simulator
   * policy mirroring the leap at cast + 2: on the warp's tick, the same damage, chat line and
   * destination (the warp ends the walk, so the player is still there after their turn). A wall that
   * only starts to block this tick is left to its own leap ({@link stepFlameWalls}, later in the band),
   * so the player is moved once, and never ends the tick inside a wall.
   */
  private leapOffBlockingWallTile(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const [px, py] = this.livePlayerPos(ctx);
    const wall = this.flameWalls.find((fw) => wallBlocksTile(fw, px, py));
    if (wall) this.startFlameWallLeap(ctx, wall, damages);
  }

  /** Opens a doused Fire's tile a tick after the douse and despawns the Fire a tick later. */
  private stepPendingDouses(ctx: EncounterContext): boolean {
    let collisionChanged = false;
    const waiting: PendingDouse[] = [];
    for (const douse of this.pendingDouses) {
      if (ctx.tick >= douse.unblockTick) {
        const wall = this.flameWalls.find((fw) => fw.fires.some((fire) => fire.actorId === douse.actorId));
        const key = tileKey(douse.tile[0], douse.tile[1]);
        if (wall && !wall.openTiles.has(key)) {
          wall.openTiles.add(key);
          collisionChanged = true;
        }
      }
      if (ctx.tick >= douse.despawnTick) {
        if (ctx.world.getNpc(douse.actorId)) ctx.despawnNpc(douse.actorId);
      } else {
        waiting.push(douse);
      }
    }
    this.pendingDouses = waiting;
    return collisionChanged;
  }

  private despawnFires(ctx: EncounterContext, fw: FlameWallState): void {
    for (const fire of fw.fires) {
      if (ctx.world.getNpc(fire.actorId)) ctx.despawnNpc(fire.actorId);
    }
    this.pendingDouses = this.pendingDouses.filter((douse) => !fw.fires.some((fire) => fire.actorId === douse.actorId));
  }

  /** The tiles of the walls that start to block this tick and have not yet ({@link stepFlameWalls}). */
  private closingWallTiles(ctx: EncounterContext): Set<string> {
    return new Set(
      this.flameWalls
        .filter((fw) => !fw.blocked && ctx.tick - fw.castTick >= FLAME_WALL_BLOCK_TICKS)
        .flatMap((fw) => fw.tiles.map(([x, y]) => tileKey(x, y))),
    );
  }

  /** Every blocking wall's tiles less its open ones; callers reinstall the arena after. */
  private rebuildBlockedFireTiles(): void {
    this.blockedFireTiles.clear();
    for (const fw of this.flameWalls) {
      for (const [x, y] of fw.tiles) {
        if (wallBlocksTile(fw, x, y)) this.blockedFireTiles.add(tileKey(x, y));
      }
    }
  }

  /**
   * Onto a random walkable neighbouring tile (recordings: NE, NE, N, NW, E), as a forced move with
   * the knockback sequence: the target survives and the player's turn waits a tick (open questions
   * item 15).
   */
  private shovePlayerOffTile(ctx: EncounterContext): void {
    const [px, py] = this.livePlayerPos(ctx);
    const walkable = this.getArenaConfig().walkableTiles;
    // A Flame Wall that starts to block later this band ({@link stepFlameWalls}) is closed to the shove
    // too, so one tick never moves the player twice, shoved onto a wall tile and leaped off it (policy).
    const closing = this.closingWallTiles(ctx);
    const targets = NEIGHBOUR_OFFSETS.map(([dx, dy]): Coordinate => [px + dx, py + dy]).filter(
      ([x, y]) => walkable?.has(tileKey(x, y)) && !closing.has(tileKey(x, y)),
    );
    if (targets.length === 0) return;
    const target = targets[Math.floor(this.random() * targets.length)];
    ctx.forceMovePlayer(target, { sequenceId: OLM_KNOCKBACK_SEQ });
  }

  private randomInt(min: number, max: number): number {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  /** The whole floor but the player's tile, shuffled in full (the replayed draws), and its first tile. */
  private pickPortalTile(playerPos: Coordinate): Coordinate | null {
    const candidates: Coordinate[] = [];
    for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
      for (let y = OLM_ARENA_RECT.minY; y <= OLM_ARENA_RECT.maxY; y++) {
        if (isOlmMainFloorTile(x, y) && (x !== playerPos[0] || y !== playerPos[1])) candidates.push([x, y]);
      }
    }
    return this.shuffleInPlace(candidates)[0] ?? null;
  }

  private shuffleInPlace<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  getSnapshot(ctx: EncounterSnapshotContext): GreatOlmSnapshot {
    const state: GreatOlmPublicState = {
      phase: this.phase,
      side: this.side,
      element: this.element,
      headDirection: this.headDirection,
      cycleStep: this.cycleStep,
      shiftedAuto: this.shiftedAuto,
      specialIndex: this.specialIndex,
      transitionTicks: this.transitionTicks,
      risingTicks: this.risingTicks,
      awaitingEntry: this.awaitingBarrierEntry,
      isComplete: this.isComplete,
      head: {
        state: this.headState,
        loc: partLocAt(this.partLocs.head, ctx.tick),
        seqId: this.headAnim.seqId,
        seqStartTick: this.headAnim.seqStartTick,
        lastAutoStyle: this.lastAutoStyle,
      },
      leftClaw: {
        state: this.leftClawState,
        loc: partLocAt(this.partLocs.leftClaw, ctx.tick),
        clenchTicks: this.leftClawClenchTicks,
        crippleTicks: this.leftClawCrippleTicks,
        autoHealTicks: Math.max(0, this.leftClawAutoHealEndTick - ctx.tick),
        seqId: this.leftClawAnim.seqId,
        seqStartTick: this.leftClawAnim.seqStartTick,
      },
      rightClaw: {
        state: this.rightClawState,
        loc: partLocAt(this.partLocs.rightClaw, ctx.tick),
        crippleTicks: this.rightClawCrippleTicks,
        seqId: this.rightClawAnim.seqId,
        seqStartTick: this.rightClawAnim.seqStartTick,
      },
      exitCrystalShatterTick: this.victory?.exitTick ?? null,
      cueCut: this.cueCut,
      acidPools: this.acidPools.map(({ x, y, expireTick }) => ({ x, y, ticksRemaining: expireTick - ctx.tick })),
      crystalBursts: this.crystalBursts.map(({ x, y, eruptTick }) => ({
        x,
        y,
        ticksRemaining: Math.max(0, eruptTick - ctx.tick),
        erupted: ctx.tick >= eruptTick,
      })),
      // Only once landed, as the LOC shows, so 2D reveals no more than 3D.
      crystalBombs: this.crystalBombs.flatMap(({ x, y, landTick, explodeTick }) =>
        ctx.tick >= landTick ? [{ x, y, ticksRemaining: explodeTick - ctx.tick }] : [],
      ),
      lightningBolts: this.lightningBolts.map(({ id, x, y, dy }) => ({ id, x, y, dy })),
      // Hidden until the game first marks the tile (`stepPortals`), so 2D reveals no more than 3D.
      portals: this.portals.flatMap(({ id, x, y, castTick }) =>
        ctx.tick >= castTick + OLM_PORTAL_TILE_SHOWN_TICKS
          ? [{ id, x, y, ticksRemaining: castTick + OLM_PORTAL_TELEPORT_TICKS - ctx.tick }]
          : [],
      ),
      fallingCrystals: this.fallingCrystals.map(({ id, x, y, landTick }) => ({
        id,
        x,
        y,
        ticksRemaining: landTick - ctx.tick,
      })),
      lifeSiphons: this.lifeSiphons.flatMap((siphon) =>
        siphon.pools.flatMap((pool, idx) =>
          pool.visibleFromTick <= ctx.tick
            ? [{ id: `${siphon.id}-${idx}`, x: pool.x, y: pool.y, ticksRemaining: siphon.resolveTick - ctx.tick }]
            : [],
        ),
      ),
      flameWalls: this.flameWalls.map(({ corridorY }) => ({ corridorY })),
      burnTicksRemaining: this.burnTicksRemaining,
      acidDripTicks: this.acidDrip ? Math.max(0, this.acidDrip.endTick - ctx.tick) : 0,
    };

    return {
      kind: GREAT_OLM_KIND,
      state,
      visuals: {
        showFovOverlay: ctx.mechanics.olmShowFov === true,
      },
    };
  }
}
