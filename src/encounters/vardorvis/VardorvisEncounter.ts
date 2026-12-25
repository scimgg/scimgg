import type { NpcActor } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { scheduleNpcAction } from '../../core/combat/npcActionClock';
import { getArenaAllowUnboundedFallback, SIMULATION_START_TICK, setArenaConfig } from '../../core/constants';
import { exactBearing } from '../../core/coordinates';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot, EncounterSnapshotContext } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterNpcDefeat,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { type EncounterGraphicCue, emitEncounterVisual } from '../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../core/events/gameMessages';
import type { GameMessageKind } from '../../core/events/types';
import { isNpcLiving } from '../../core/npcDeath';
import { isPlayerUnderFootprint } from '../../core/npcPursuit';
import { mulberry32 } from '../../core/rng';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import {
  AXE_BLEED_DAMAGE,
  AXE_DELAY_AFTER_TENDRIL_TICKS,
  AXE_MAX_HIT,
  AXE_MIN_HIT,
  AXE_PRAYER_MULTIPLIER,
  AXE_TRAVEL_TICKS,
  AXE_WAVE_INTERVAL_TICKS,
  type AxeRoute,
  axeHits,
  axeStepPath,
  bleedRunHitTick,
  bleedTicks,
  createStaticAxe,
  createTendril,
  createTravellingAxe,
  FIRST_AXE_WAVE_AFTER_SWING_TICKS,
  TENDRIL_THROW_CLIP,
  tendrilHits,
  travellingAxeSlideStart,
} from '../../npcs/vardorvis/axe';
import {
  createHead,
  HEAD_FLIGHT_CYCLES,
  HEAD_FLIGHT_TICKS,
  HEAD_GAZE_MESSAGE,
  HEAD_IMPACT_HEIGHT,
  HEAD_LAUNCH_DELAY_CYCLES,
  HEAD_LOCKOUT_TICKS,
  HEAD_MAX_HIT,
  HEAD_MIN_HIT,
  HEAD_PRAYER_DRAIN,
  HEAD_PROJECTILE_SHAPE,
  HEAD_SPOTANIMS,
  HEAD_START_HP,
  type HeadStyle,
  MELEE_RESUME_AFTER_HEAD_TICKS,
  SECOND_HEAD_LINGER_TICKS,
} from '../../npcs/vardorvis/head';
import {
  applyVardorvisScaling,
  createVardorvis,
  getVardorvisState,
  healVardorvis,
  holdVardorvisMelee,
  isVardorvisAttackSlot,
  isVardorvisInReach,
  isVardorvisPosed,
  isVardorvisUnreachable,
  poseVardorvisUntil,
  setVardorvisNextSwing,
  VARDORVIS_ATTACK_SPEED,
  VARDORVIS_AWAKENED_MAX_HP,
  VARDORVIS_ID,
  VARDORVIS_NPC_ID,
  vardorvisDefinitions,
  wakeVardorvis,
} from '../../npcs/vardorvis/vardorvis';
import { CLIENT_CYCLES_PER_TICK } from '../../render/core/animation';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import {
  VARDORVIS_AXES_KEY,
  VARDORVIS_HEADS_KEY,
  VARDORVIS_SEED_KEY,
  VARDORVIS_START_PHASE_KEY,
  VARDORVIS_STRANGLE_KEY,
} from '../../types/vardorvis';
import { VARDORVIS_KIND } from '../catalog';
import { BESIDE_BOSS_TILE, BOSS_SPAWN_TILE, buildArena, HEAD_AREA, RUN_START_TILE } from './arena';
import { emitVardorvisAudio } from './audioCues';
import { VARDORVIS_CONTROLS, vardorvisStartHp } from './controls';
import type { VardorvisState } from './snapshot';
import {
  attackEnrage,
  axeCountFor,
  enragedSwingCarriesPair,
  headGapTicks,
  headVolley,
  pickAxeRoutes,
  pickHeadTile,
  pickSpecial,
  type SpecialPickerState,
  waveCarriesVolley,
  waveGivesWayToStrangle,
} from './specials';
import {
  catchUpCracks,
  catchUpDartLandings,
  catchUpLandings,
  crossingLanding,
  DASH_CLIP,
  dashCount,
  dashSide,
  inPlaceCrack,
  inPlaceHop,
  SPIKE_DAMAGE_SOURCE,
  SPIKE_DELAY_TICKS,
  SPIKE_MAX_HIT,
  SPIKE_SPOTANIMS,
  type SpikeTile,
  spikeTiles,
  UNDER_PLAYER_SIDE_ROWS,
  underPlayerDart,
} from './spikes';
import {
  AXES_RESUME_AFTER_STRANGLE_TICKS,
  layoutSpores,
  SPORE_PRESS_AFTER_OPEN_TICKS,
  STRANGLE_CLIPS,
  STRANGLE_CLOSE_AFTER_RESOLVE_TICKS,
  STRANGLE_DAMAGE_SOURCE,
  STRANGLE_HIDDEN_SWING_TICKS,
  STRANGLE_INTERFACE_ID,
  STRANGLE_MAX_HIT,
  STRANGLE_MESSAGES,
  STRANGLE_OPEN_AFTER_START_TICKS,
  STRANGLE_PLAYER_SPOTANIMS,
  STRANGLE_WINDOW_TICKS,
  sporeCount,
} from './strangle';
import {
  composeTendrilWallArena,
  EXIT_ROCK,
  standingTendrils,
  TENDRIL_WALL_FALL_AFTER_KILL_TICKS,
  tendrilWallFall,
  tendrilWallRise,
} from './tendrilWall';

// Policy: the fight completes as the Tendril wall falls, so the fall, its sound and the exit rock's "Leave" (kill + 4) all play before the victory screen, which stops the run; no committed fixture times his removal after the kill.
const VICTORY_COMPLETION_DELAY_TICKS = TENDRIL_WALL_FALL_AFTER_KILL_TICKS;

export const AXE_DAMAGE_SOURCE = 'Swinging Axe';
export const AXE_BLEED_SOURCE = 'Bleed';
const AXE_DAMAGE = {
  source: AXE_DAMAGE_SOURCE,
  attackType: 'melee',
  baseDamage: [AXE_MIN_HIT, AXE_MAX_HIT],
  prayerReduction: { type: 'reduce', value: AXE_PRAYER_MULTIPLIER },
} as const satisfies EnvironmentalDamage;
// Bleed hits ignore prayer (A2 bleeds read 5 under Protect from Melee). Every recorded bleed hit is hitsplat type 67 (RuneLite HitsplatID.BLEED) and plays no hit sound.
const BLEED_DAMAGE = {
  source: AXE_BLEED_SOURCE,
  attackType: 'typeless',
  baseDamage: AXE_BLEED_DAMAGE,
  hitsplatType: 'bleed',
} as const satisfies EnvironmentalDamage;
// Kept apart from the boss's melee stream, so the axes' rolls never shift his.
const AXE_STREAM_SALT = 0x9e3779b9;
// The heads' own stream, so a head never shifts the axes' rolls or his.
const HEAD_STREAM_SALT = 0x85ebca6b;
// The Strangle's own stream (its choice and its spore layout), so a Strangle never shifts the other rolls.
const STRANGLE_STREAM_SALT = 0xc2b2ae35;
// A failed Strangle: typeless, so prayer does not reduce it (A1 160: 31 through Protect from Melee), and environmental, so it never heals him (no heal splat after it). The roll is uniform up to the Wiki's 40; one recorded failure cannot settle its shape.
const STRANGLE_DAMAGE = {
  source: STRANGLE_DAMAGE_SOURCE,
  attackType: 'typeless',
  baseDamage: [0, STRANGLE_MAX_HIT],
} as const satisfies EnvironmentalDamage;
// The Darting Spikes' own stream (the random cracks, and the reach for an unreachable player), so a dash never shifts the other rolls.
const SPIKE_STREAM_SALT = 0x27d4eb2f;
// A spike: typeless, as the recorded 40 came through Protect from Melee (A2 279). Uniform up to the Wiki's 40; one recorded hit cannot settle its shape. Its heal is applied by the encounter (`onPlayerDamageTaken`).
const SPIKE_DAMAGE = {
  source: SPIKE_DAMAGE_SOURCE,
  attackType: 'typeless',
  baseDamage: [0, SPIKE_MAX_HIT],
} as const satisfies EnvironmentalDamage;
// Wiki (https://oldschool.runescape.wiki/w/Vardorvis/Strategies, Fight overview): a player he cannot reach makes him "either dart to them to catch up (without creating cracks) or launch a crack under the player". No recording has one, so the two are even.
const UNREACHABLE_DART_CHANCE = 0.5;
// The recorded dashes that caught a player up moved him 2 tiles (A1 175, N1 105 and P2 202), and no recorded dash moved him more than 3 except a dart off a hop the player ran from, which the server moved 4 tiles from the hop tile (P2 229: (1133, 3421) to (1129, 3422)). So a later dart leaps at most 3 tiles to reach one.
const CATCH_UP_DART_TILES = 3;

export const HEAD_DAMAGE_SOURCE = "Vardorvis' Head";
// The prayer check runs at impact, after the tick's input: both attempts blocked heads with a protection prayer clicked on the impact tick (A1 65, 81, 96). An unblocked head drops the overhead and refuses it for 3 ticks through the engine's lockout, which also sends the "can't use that prayer!" reply to a refused click. Its damage is environmental, so it never heals him (no heal splat after either recorded head hit) and a blocked head leaves no splat, as recorded.
const HEAD_DAMAGE = {
  source: HEAD_DAMAGE_SOURCE,
  baseDamage: [HEAD_MIN_HIT, HEAD_MAX_HIT],
  disablesProtectionPrayersForTicks: HEAD_LOCKOUT_TICKS,
} as const satisfies Omit<EnvironmentalDamage, 'attackType'>;
const HEAD_PROTECTION: Record<HeadStyle, PrayerType> = {
  magic: PrayerType.ProtectMagic,
  ranged: PrayerType.ProtectRange,
};
// A1 tick 115 and A2 tick 246, the impact tick of each unblocked head: once per head, in red <col=ff3045> (P1 334, 335 and 339, all 3 in the packet logs). The engine's white "can't use that prayer!" answers each refused click during the lockout.
const HEAD_LOCKOUT_MESSAGE = [
  { text: "You've been injured and can't use protection prayers!", color: CHAT_HIGHLIGHT_COLORS.red },
] as const;
// On every axe hit that starts or restarts the bleed, in red <col=ff3045> (4 of 4 in the packet logs).
const BLEED_START_MESSAGE = 'You have started bleeding!';

interface AxeWave {
  readonly tendrilTick: number;
  readonly routes: readonly AxeRoute[];
  readonly tendrilIds: string[];
  readonly staticIds: string[];
  /** Travelling axe id to its route, while it is in the arena. */
  readonly axes: Map<string, AxeRoute>;
  /** Axes that have already hit the player: each hits once. */
  readonly hit: Set<string>;
}

interface Strangle {
  /** The tick of his entangle swing. */
  readonly startTick: number;
  readonly openTick: number;
  readonly spores: { readonly x: number; readonly y: number; destroyedCycle: number | null }[];
  /** The tick it was cleared or failed, null while it runs. */
  resolvedTick: number | null;
}

interface SpikeCrack {
  readonly tiles: readonly SpikeTile[];
  readonly landTick: number;
}

interface HeadShot {
  readonly id: string;
  readonly tile: Coordinate;
  readonly style: HeadStyle;
  readonly landTick: number;
  /** The tick it is removed: its landing, or a tick later for the second head of a pair (`SECOND_HEAD_LINGER_TICKS`). */
  readonly despawnTick: number;
}

function newEncounterSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

export class VardorvisEncounter implements Encounter {
  readonly kind = VARDORVIS_KIND;
  readonly runStartMechanicsKeys = [VARDORVIS_START_PHASE_KEY];
  private readonly arena = buildArena();
  /**
   * His health at the start of a run (`controls.ts`, `VARDORVIS_START_PHASES`). Everything health-gated reads his live health, so a later start is in its phase from his first wave. His maximum stays 1,400, so the damage he has taken (maximum - health + healed, for the axe count) starts at the health missing: a mid-fight start never counts as under 20 damage taken. The opening is unchanged: he waits for the first hit, swings a tick after it, and the first wave comes 8 ticks after that swing.
   */
  private startHp = VARDORVIS_AWAKENED_MAX_HP;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private random: () => number;
  private axeRandom: () => number;
  private waves: AxeWave[] = [];
  private nextWaveTick: number | null = null;
  /** The bleed's pending hit ticks, sorted: its core, plus the extras run steps have added. */
  private bleed: number[] = [];
  /** The tick of the axe hit that started the bleed, which its run extras count from; null with no bleed. */
  private bleedHitTick: number | null = null;
  /** A bleed hit due this tick, taken off `bleed` as the tick starts so an axe hit that restarts the bleed this tick does not cancel it; it lands in `processPostTick`. */
  private bleedDue = false;
  /** Axe hits decided this tick, against the player's tile and overhead as it started; they land in `processPostTick`, after his melee. */
  private axeHitsDue: EnvironmentalDamage[] = [];
  private healed = 0;
  private pendingHeals: number[] = [];
  private headRandom: () => number;
  /** The tick of his last head volley; null until his first swing below 1,134 health. */
  private lastVolleyTick: number | null = null;
  /** The last wave carries a volley, which waits for his first swing far enough from the last (`headGapTicks`) and lapses at the next wave. */
  private volleyDue = false;
  /** His enrage (`attackEnrage`): on from the attack after his first below 280 health. */
  private enraged = false;
  /** The second head of a pair, launched the tick after the first. */
  private queuedHead: { readonly style: HeadStyle; readonly tick: number } | null = null;
  private heads: HeadShot[] = [];
  /** The first-hit tick, on which the Tendril wall rises; null until he is first hit. */
  private wallRaisedTick: number | null = null;
  /** The tick the wall goes, set when he dies. */
  private wallFallTick: number | null = null;
  /** The tick the exit rock gets its "Leave" back, set when he dies. */
  private rockRestoreTick: number | null = null;
  /** The ring blocks from the first-hit tick until the wall goes. */
  private wallBlocking = false;
  /** The arena the engine last installed, which the wall's collision is laid over. */
  private arenaBase: ArenaConfig | null = null;
  private strangleRandom: () => number;
  /** A wave gave way to a Strangle, which starts on his next swing; the axe waves wait for it. */
  private strangleDue = false;
  /** The last axe wave due gave way to a Strangle, so the next cannot (never two in a row). */
  private lastWaveWasStrangle = false;
  private strangle: Strangle | null = null;
  /** Strangles started this run, which sets the next one's spore count. */
  private strangles = 0;
  private spikeRandom: () => number;
  /** His attacks since his last dash attack (`pickSpecial`). */
  private attacksSinceDash = 0;
  /** Dashes still to come in his Darting Spikes attack, one a tick, and the number of the last one. */
  private dartsLeft = 0;
  private dart: 0 | 1 | 2 | 3 = 0;
  /** The next dart waited a tick for a player out of his reach (`takeSlot`), so it comes now whatever their tile. */
  private dartHeld = false;
  /** The tile his dash attack began on, which a dart after his chase tick lands against (`catchUpDartLandings`). */
  private attackOrigin: Coordinate | null = null;
  /** The last dart's hop in place: the tile he hopped off and the player's tile it was aimed against (`dartOrigin`). */
  private hop: { readonly from: Coordinate; readonly player: Coordinate } | null = null;
  /** The tick he last took his attack slot with a dash or a reach, on which he does not swing. */
  private slotTakenTick: number | null = null;
  private spikes: SpikeCrack[] = [];
  /** Spike damage on this tick, and on the last, which heals him now: the recorded spike's heal came a tick after it. */
  private spikeHeals: number[] = [];
  private spikeHealsDue: number[] = [];
  /** The last tick a player hit on him resolved: only the first splat of a tick decides his hit sound. */
  private lastBossHitTick: number | null = null;
  /** The practice switches as this tick started (`readMechanics`). */
  private switchedOn = { axes: true, heads: true, strangle: true };
  /** See `VardorvisState.cueCutBeforeTick`; null until a practice phase jump. */
  private cueCutBeforeTick: number | null = null;

  constructor(private encounterSeed = newEncounterSeed()) {
    this.random = mulberry32(encounterSeed);
    this.axeRandom = mulberry32((encounterSeed + AXE_STREAM_SALT) >>> 0);
    this.headRandom = mulberry32((encounterSeed + HEAD_STREAM_SALT) >>> 0);
    this.strangleRandom = mulberry32((encounterSeed + STRANGLE_STREAM_SALT) >>> 0);
    this.spikeRandom = mulberry32((encounterSeed + SPIKE_STREAM_SALT) >>> 0);
  }

  getDefaultPlayerStart(): Coordinate {
    return [...RUN_START_TILE];
  }

  getIntroConfig(): null {
    return null;
  }

  getArenaConfig() {
    return this.arena;
  }

  getDefaultMechanicsConfig() {
    return VARDORVIS_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDefinitions() {
    return vardorvisDefinitions;
  }

  getSeeds() {
    return { [VARDORVIS_SEED_KEY]: this.encounterSeed };
  }

  reset(seeds?: Record<string, unknown>): void {
    if (seeds === undefined) {
      this.encounterSeed = newEncounterSeed();
    } else {
      const seed = seeds[VARDORVIS_SEED_KEY];
      if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
        throw new TypeError('Awakened Vardorvis requires a recorded uint32 seed');
      }
      this.encounterSeed = seed;
    }
    this.random = mulberry32(this.encounterSeed);
    this.axeRandom = mulberry32((this.encounterSeed + AXE_STREAM_SALT) >>> 0);
    this.headRandom = mulberry32((this.encounterSeed + HEAD_STREAM_SALT) >>> 0);
    this.strangleRandom = mulberry32((this.encounterSeed + STRANGLE_STREAM_SALT) >>> 0);
    this.spikeRandom = mulberry32((this.encounterSeed + SPIKE_STREAM_SALT) >>> 0);
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.wallRaisedTick = null;
    this.wallFallTick = null;
    this.rockRestoreTick = null;
    this.wallBlocking = false;
    this.cueCutBeforeTick = null;
    // The engine clears the world and the movement bind for a new run.
    this.clearCombatSequence();
  }

  /**
   * Everything a new run and a practice phase jump both start over: what he has under way, his clocks and what they count. What belongs to the run (its seed and streams, its outcome, the wall and the exit rock, the practice switches) is not here, so a jump keeps it. State only: the caller removes the actors (`removeHazards`) and ends the Strangle's movement bind.
   */
  private clearCombatSequence(): void {
    this.waves = [];
    this.nextWaveTick = null;
    this.bleed = [];
    this.bleedHitTick = null;
    this.bleedDue = false;
    this.axeHitsDue = [];
    this.healed = 0;
    this.pendingHeals = [];
    this.lastVolleyTick = null;
    this.volleyDue = false;
    this.enraged = false;
    this.queuedHead = null;
    this.heads = [];
    this.strangleDue = false;
    this.lastWaveWasStrangle = false;
    this.strangle = null;
    this.strangles = 0;
    this.attacksSinceDash = 0;
    this.dartsLeft = 0;
    this.dart = 0;
    this.dartHeld = false;
    this.attackOrigin = null;
    this.hop = null;
    this.slotTakenTick = null;
    this.spikes = [];
    this.spikeHeals = [];
    this.spikeHealsDue = [];
    this.lastBossHitTick = null;
  }

  /** Takes his tendrils, axes and heads out of the world, for his death and a practice phase jump. */
  private removeHazards(ctx: Pick<EncounterContext, 'despawnNpc'>): void {
    for (const wave of this.waves) {
      for (const id of [...wave.tendrilIds, ...wave.staticIds, ...wave.axes.keys()]) ctx.despawnNpc(id);
    }
    this.waves = [];
    for (const head of this.heads) ctx.despawnNpc(head.id);
    this.heads = [];
  }

  refineArenaConfig(base: ArenaConfig): ArenaConfig {
    this.arenaBase = base;
    return composeTendrilWallArena(base, this.wallBlocking);
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const hp = vardorvisStartHp(mechanics[VARDORVIS_START_PHASE_KEY]);
    if (hp === this.startHp) return;
    this.startHp = hp;
    // The chip wins whichever came first: a rebuilt run applies the first tick's setup before its chips (`reconstructReplayPrefix`).
    if (this.chipOpenedRun()) return;
    if (ctx.world.getNpc(VARDORVIS_ID)) {
      ctx.despawnNpc(VARDORVIS_ID);
      ctx.spawnNpc(this.createBoss());
    }
  }

  /** Whether a phase chip picked before the run's first tick put its boss in the world. */
  private chipOpenedRun(): boolean {
    return this.cueCutBeforeTick === SIMULATION_START_TICK + 1;
  }

  createNpcs(): NpcActor[] {
    return [this.createBoss()];
  }

  private createBoss(position: Coordinate = BOSS_SPAWN_TILE, hp = this.startHp): NpcActor {
    const boss = createVardorvis(position, 'player', hp);
    boss.alwaysShowHealthBar = true;
    return boss;
  }

  /** A practice health set (a preset or the slider) rescales his levels; the rest of the fight reads his health live. */
  syncBossHp(_hp: number, ctx: Pick<EncounterContext, 'world'>): void {
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    if (boss) applyVardorvisScaling(boss);
  }

  /**
   * A practice phase chip (docs/encounters/vardorvis-policy.md#phase-jumps): the combat sequence starts over at `hp` where he stands, in the same run. The engine has already revived a boss the health slider killed since the last tick; one whose defeat was adjudicated takes no chip (`setBossHp`), so the wall's fall and the exit rock are never pending here.
   */
  enterBossHpPhase(hp: number, ctx: Omit<EncounterCommandContext, 'playerPos'>): void {
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    if (!boss?.alive) return;
    const awake = getVardorvisState(boss)?.firstActionTick != null;
    this.removeHazards(ctx);
    if (this.strangle) ctx.releasePlayerMovementBind?.();
    this.clearCombatSequence();
    // A new actor rather than the old one edited: it has no pose, hold, swing override or cooldown, hits in flight to or from the old one never land (they are bound to the instance), and its removal ends his looping Strangle clip, which his melee clip could not replace.
    ctx.despawnNpc(VARDORVIS_ID);
    const replacement = this.createBoss(boss.position, hp);
    replacement.facing = boss.facing;
    ctx.spawnNpc(replacement);
    ctx.resetPlayerHostileTargets?.();
    // Awake, he goes on as if first hit on this tick, and `scheduleWave` times the first wave from that swing.
    if (awake) wakeVardorvis(replacement, ctx.tick);
    // Picked between ticks, so this tick's cues are the replaced fight's.
    this.cueCutBeforeTick = ctx.tick + 1;
  }

  getNpcDamageSourceLabel(): string {
    return 'Vardorvis';
  }

  getEngineRules(): EncounterEngineRules {
    return {
      // Wiki (https://oldschool.runescape.wiki/w/Vardorvis/Strategies?oldid=15404623, Awakened mode): "The boss is immune to stat drains." Every drain a player hit carries is dropped (`blockStatDrains`), so his health-scaled levels are all that sets his stats.
      resolveTargetHitDamage: ({ target, damage }) => ({
        kind: 'damage',
        damage,
        blockStatDrains: target.id === VARDORVIS_ID,
      }),
      // He heals for half of each melee hit he lands (Wiki), counting the damage that got through the prayer. Axe and bleed hits are environmental and never heal him: none of the 9 recorded axe hits has a heal splat (docs/encounters/vardorvis-policy.md#healing). This hook has no tick events, so the heal is applied in `processPostTick`, after the player's hit queue, on the same tick.
      onPlayerDamageTaken: (info) => {
        if (info.sourceKind === 'environment' && info.source === HEAD_DAMAGE_SOURCE) {
          return { prayerPointsDelta: -HEAD_PRAYER_DRAIN, gameMessage: HEAD_LOCKOUT_MESSAGE };
        }
        // A spike heals him for half too, a tick after it lands (A2 279 → 280).
        if (info.sourceKind === 'environment' && info.source === SPIKE_DAMAGE_SOURCE && info.effectiveDamage > 0) {
          this.spikeHeals.push(info.effectiveDamage);
          return null;
        }
        if (info.sourceKind !== 'combat' || info.sourceNpcTypeId !== VARDORVIS_NPC_ID || info.effectiveDamage <= 0) {
          return null;
        }
        this.pendingHeals.push(info.effectiveDamage);
        return null;
      },
    };
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  /** His hit sound plays once on a tick whose first splat on him is damage, on his south-west tile, and not at all when the first is a zero, however many damage splats follow (`VARDORVIS_BOSS_HIT_SOUND_MIXED_TICKS`). */
  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, { world, tickEvents }: EncounterPlayerAttackContext): void {
    if (info.targetId !== VARDORVIS_ID || this.lastBossHitTick === info.tick) return;
    this.lastBossHitTick = info.tick;
    const boss = world.getNpc(VARDORVIS_ID);
    if (info.effectiveDamage > 0 && boss) emitVardorvisAudio(tickEvents, 'bossHit', boss.position);
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== VARDORVIS_ID) return;
    // His death ends a Strangle on the spot, with no damage, and frees the player. His axes, heads and cracks go with him and never hit, as Duke's hazards do, and the bleed's later hits never come: N2's + 16 hit was due the tick after he died (docs/encounters/vardorvis-policy.md#his-death).
    this.strangleDue = false;
    this.bleed = [];
    this.bleedHitTick = null;
    this.dartsLeft = 0;
    this.hop = null;
    this.removeHazards(ctx);
    this.queuedHead = null;
    this.volleyDue = false;
    this.spikes = [];
    this.spikeHeals = [];
    this.spikeHealsDue = [];
    if (this.strangle) {
      this.strangle = null;
      ctx.releasePlayerMovementBind();
    }
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: defeat.tick + VICTORY_COMPLETION_DELAY_TICKS,
      primaryActorId: VARDORVIS_ID,
      completionActorIds: [VARDORVIS_ID],
    };
    this.rockRestoreTick = defeat.tick + EXIT_ROCK.restoredAfterKillTicks;
    this.wallFallTick = defeat.tick + TENDRIL_WALL_FALL_AFTER_KILL_TICKS;
  }

  moveNpc(actor: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    for (const wave of this.waves) {
      const route = wave.axes.get(actor.id);
      if (!route) continue;
      const path = axeStepPath(route, ctx.tick - (wave.tendrilTick + AXE_DELAY_AFTER_TENDRIL_TICKS));
      return path.length > 0 ? [{ npcId: actor.id, path }] : [];
    }
    if (actor.id === VARDORVIS_ID) {
      const special = this.takeSlot(actor, ctx);
      if (special) return special;
    }
    return vardorvisDefinitions.move(actor, { ...ctx, random: this.random });
  }

  /** A travelling axe spawned this tick takes its first step next tick, and its turn resets its slide, so the slide from `path[0]` onto its spawn tick's true tile is put back here, after every turn. */
  completeNpcBand(ctx: EncounterContext): EnvironmentalDamage[] {
    for (const wave of this.waves) {
      if (ctx.tick !== wave.tendrilTick + AXE_DELAY_AFTER_TENDRIL_TICKS) continue;
      for (const [id, route] of wave.axes) {
        const axe = ctx.world.getNpc(id);
        if (axe) axe.previousPosition = travellingAxeSlideStart(route);
      }
    }
    return [];
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const isBoss = actor.id === VARDORVIS_ID;
    // A dash or a reach took this slot. A dash that is due but found the player out of reach holds nothing: he chases and swings as usual, and the dash takes the next slot that starts with the player in reach.
    if (isBoss && this.slotTakenTick === ctx.tick) {
      return { environmentalDamages: [] };
    }
    // A swing comes only on a slot the dash did not take (`takeSlot`), so it is never a dash: a Strangle due takes it, with the entangle clip and the hidden swing 3 ticks later.
    const pick = isBoss ? pickSpecial(this.pickerState(actor, ctx.tick, false)) : 'melee';
    if (pick === 'strangle') {
      setVardorvisNextSwing(actor, { clipId: STRANGLE_CLIPS.start, nextAfterTicks: STRANGLE_HIDDEN_SWING_TICKS });
    }
    const result = vardorvisDefinitions.tick(actor, { ...ctx, random: this.random });
    const swung = isBoss && (result.npcAttacks?.length ?? 0) > 0;
    if (isBoss && !swung) setVardorvisNextSwing(actor, null);
    if (!swung) return result;
    this.attacksSinceDash++;
    const enraged = this.noteAttack(actor.vitals.hp);
    // A Strangle due takes his swing. Otherwise a volley may launch with it (`swingCarriesVolley`).
    if (pick === 'strangle') {
      this.startStrangle(actor, ctx);
    } else if (this.swingCarriesVolley(actor.vitals.hp, enraged, ctx.tick)) {
      this.launchVolley(actor, ctx);
    }
    return result;
  }

  /** An attack of his at `hp` (a swing, an entangle, a dash or a reach): whether it is enraged, and his enrage after it. */
  private noteAttack(hp: number): boolean {
    const { now, after } = attackEnrage(this.enraged, hp);
    this.enraged = after;
    return now;
  }

  /**
   * Whether his swing now carries a head volley (docs/encounters/vardorvis-policy.md#head-spacing): never while a Strangle holds the player (he hits through it without his swing, OQ 30, and no recording shows a head during one), nor at 1,134 health or more. His first swing below 1,134 carries the first volley; in his enrage a swing carries a pair on a draw (`enragedSwingCarriesPair`); otherwise a volley a wave carries rides his first swing far enough from the last (`headGapTicks`).
   */
  private swingCarriesVolley(hp: number, enraged: boolean, tick: number): boolean {
    if (!this.switchedOn.heads || this.strangle !== null || hp >= HEAD_START_HP) return false;
    if (this.lastVolleyTick === null) return true;
    if (enraged) return enragedSwingCarriesPair(this.headRandom);
    if (!this.volleyDue || tick - this.lastVolleyTick < headGapTicks(hp)) return false;
    this.volleyDue = false;
    return true;
  }

  private pickerState(boss: NpcActor, tick: number, inReach: boolean): SpecialPickerState {
    return {
      attacksSinceDash: this.attacksSinceDash,
      strangleDue: this.strangleDue,
      posed: isVardorvisPosed(boss, tick),
      inReach,
    };
  }

  /**
   * His attack slot, taken before his move when it is a dash or a reach (docs/encounters/vardorvis-policy.md#darting-spikes): the next dash of an attack under way, a dart or a crack for a player he cannot reach, or the first dash of an attack when the picker says so and the player is in reach. Null leaves the slot to his chase and swing.
   */
  private takeSlot(boss: NpcActor, ctx: EncounterContext): NpcMovementRequest[] | null {
    const player = ctx.world.getPlayer();
    if (!player?.alive || !isVardorvisAttackSlot(boss, ctx.tick) || isVardorvisPosed(boss, ctx.tick)) return null;
    if (this.dartsLeft > 0) {
      const from = this.dartOrigin(boss, ctx.playerPos);
      const inReach =
        from === boss.position
          ? isVardorvisInReach(boss, player)
          : isVardorvisInReach({ ...boss, position: from }, player);
      // A later dart that finds the player stepped out of his reach waits one tick while he chases them, then dashes at them (A1 173, 174 and 175). A player under him gets the dash at once, beside them (A1 98, K 40).
      if (!inReach && !this.dartHeld && !isPlayerUnderFootprint(from, boss.size, player.position)) {
        this.dartHeld = true;
        this.slotTakenTick = ctx.tick;
        scheduleNpcAction(boss.combat, ctx.tick, 1);
        return null;
      }
      const caughtUp = this.dartHeld;
      this.dartHeld = false;
      return this.dash(boss, from, ctx, inReach, caughtUp);
    }
    if (isVardorvisUnreachable(boss, player, ctx.world)) return this.reachFor(boss, ctx);
    // A player under him counts as in reach for a dash: A1 98 (and the normal-mode K 40) dashed off a player under his footprint.
    const inReach =
      isVardorvisInReach(boss, player) || isPlayerUnderFootprint(boss.position, boss.size, player.position);
    if (pickSpecial(this.pickerState(boss, ctx.tick, inReach)) !== 'dash') return null;
    this.attacksSinceDash = 0;
    this.dartsLeft = dashCount(boss.vitals.hp, this.noteAttack(boss.vitals.hp));
    this.dart = 0;
    this.hop = null;
    this.attackOrigin = [...boss.position];
    return this.dash(boss, boss.position, ctx, true, false);
  }

  /**
   * The tile a later dart starts from. After a hop in place that is the tile he hopped to, unless the player ran off on the hop's tick: then the next dart is planned from the tile he hopped off, so it lands and cracks as recorded (A2 276, K 72). The hop itself still happens, as the server did it: the packet logs hop him while the player runs (P2 228: (1132, 3421) to (1133, 3421) as the player ran from (1133, 3423); P1 289 hopped him back the same way), and the next dart leaps from the hop tile (P2 229, 4 tiles). The RuneLite recordings' snapshots showed him on his tile on those ticks (A2 275 and K 71, `playerRan`).
   */
  private dartOrigin(boss: NpcActor, player: Readonly<Coordinate>): Coordinate {
    const hop = this.hop;
    this.hop = null;
    if (!hop || (hop.player[0] === player[0] && hop.player[1] === player[1])) return boss.position;
    return hop.from;
  }

  /**
   * One dash of his Darting Spikes: across the player, or in place by the wall, with the cracks warned now and the spikes 3 ticks later, laid around the player's tile as this tick starts. Each dash puts his next attack a tick later (Wiki), so the swing after the last comes a tick after it. A player under him gets a leap to beside them, on the far side or else the nearest side the floor allows, with the half X on the rows he sweeps (`underPlayerDart`, A1 98 and K 40), or a dash in place with no crack where no landing fits. A later dash after his chase tick (`takeSlot`) leaps beside the player against the tile his attack began on, with 0 to 2 random cracks (`catchUpDartLandings`, `catchUpCracks`; A1 175, N1 105 and P2 202), when such a landing lies within 3 tiles (`CATCH_UP_DART_TILES`); else, as any later dart, across a player in reach or to the nearest landing beside one out of it, within 3 tiles. Beyond that, or for a player under the tile he hopped off (`dartOrigin`), he dashes in place. Every move is one straight leap (`leapMove`).
   */
  private dash(
    boss: NpcActor,
    from: Coordinate,
    ctx: EncounterContext,
    inReach: boolean,
    caughtUp: boolean,
  ): NpcMovementRequest[] {
    const player = ctx.playerPos;
    this.dartsLeft--;
    this.dart = (this.dart + 1) as 1 | 2 | 3;
    // Under the tile he stands on, not one he hopped off this attack: that player stays where they are, and so does he.
    const onOwnTile = from[0] === boss.position[0] && from[1] === boss.position[1];
    const under = onOwnTile && isPlayerUnderFootprint(from, boss.size, player);
    const offPlayer = under ? underPlayerDart(from, boss.size, player) : null;
    const origin = this.attackOrigin ?? from;
    // After his chase tick he lands against the tile his attack began on (`catchUpDartLandings`), and lays random cracks.
    const caughtUpLanding = !under && caughtUp ? this.caughtUpLanding(boss, origin, from, player) : null;
    const landing = under
      ? (offPlayer?.landing ?? null)
      : (caughtUpLanding ??
        (inReach ? crossingLanding(from, boss.size, player) : this.catchUpLanding(boss, from, player)));
    const taken = this.spikes.flatMap(({ tiles }) => tiles.map(({ tile }) => tile));
    const side = offPlayer?.side ?? dashSide(from, boss.size, player);
    const sideRows = under ? UNDER_PLAYER_SIDE_ROWS : undefined;
    // A dash in place cracks once, under himself, on the first dash only (A1 149 and A2 249 made none); never for a player under him, whose tile it would be.
    const tiles = caughtUpLanding
      ? catchUpCracks(player, dashSide(origin, boss.size, player), this.spikeRandom, taken)
      : landing
        ? spikeTiles(player, side, this.spikeRandom, taken, sideRows)
        : this.dart === 1 && !under
          ? [inPlaceCrack(from, boss.size, player)]
          : [];
    this.takeSlotFor(boss, ctx, 1, DASH_CLIP, tiles);
    // Only a dash that leaps across the player sounds its cracks: no dash in place did (A1 148, A2 66, 92, 248, 275).
    if (landing && tiles.length > 0) emitVardorvisAudio(ctx.tickEvents, 'spikeWarning', player);
    // In place beside the player he hops a tile along the wall, facing the hop, and back on the next dart (`inPlaceHop`).
    const hop = !landing && inReach ? inPlaceHop(from, boss.size, player) : null;
    if (hop) this.hop = { from: [...from], player: [...player] };
    const to = landing ?? hop ?? from;
    if (to[0] === boss.position[0] && to[1] === boss.position[1]) return [];
    // Back off a hop onto a player who stepped under the tile he hopped off on its tick: he stays on the hop tile, never moving onto the player.
    if (isPlayerUnderFootprint(to, boss.size, player)) return [];
    return [leapMove(boss, to)];
  }

  /** The landing of a dart after his chase tick (`catchUpDartLandings`, against the tile his attack began on), within `CATCH_UP_DART_TILES` of his tile and never his tile itself; null for none, when he dashes as any later dart. */
  private caughtUpLanding(boss: NpcActor, origin: Coordinate, from: Coordinate, player: Coordinate): Coordinate | null {
    const [x, y] = boss.position;
    return (
      catchUpDartLandings(origin, from, boss.size, player, boss.position).find(
        (landing) => Math.max(Math.abs(landing[0] - x), Math.abs(landing[1] - y)) <= CATCH_UP_DART_TILES,
      ) ?? null
    );
  }

  /** The landing beside the player nearest `from` for a later dart, within `CATCH_UP_DART_TILES` of the tile he dashes off (his own, a tile off `from` after a hop); null for a player under `from` or beyond it. */
  private catchUpLanding(boss: NpcActor, from: Coordinate, player: Coordinate): Coordinate | null {
    if (isPlayerUnderFootprint(from, boss.size, player)) return null;
    const [landing] = catchUpLandings(from, boss.size, player);
    if (!landing) return null;
    const [x, y] = boss.position;
    const tiles = Math.max(Math.abs(landing[0] - x), Math.abs(landing[1] - y));
    return tiles <= CATCH_UP_DART_TILES ? landing : null;
  }

  /**
   * A player he cannot reach (docs/encounters/vardorvis-policy.md#unreachable-player): on his attack slot he darts beside them on the floor inside the wall, with no cracks, and swings a tick later, or cracks the floor under them, a spike 3 ticks later, and waits his 5 ticks. A dart needs a landing beside the player inside the wall, so a player outside it always gets the crack.
   */
  private reachFor(boss: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    this.noteAttack(boss.vitals.hp);
    const player = ctx.playerPos;
    const landings = catchUpLandings(boss.position, boss.size, player);
    if (this.spikeRandom() < UNREACHABLE_DART_CHANCE && landings.length > 0) {
      this.takeSlotFor(boss, ctx, 1, DASH_CLIP, []);
      return [leapMove(boss, landings[0])];
    }
    // The one crack a normal-mode recording shows outside a dash came with his melee clip (20261128-185918-Vardorvis.jsonl 148).
    this.takeSlotFor(boss, ctx, VARDORVIS_ATTACK_SPEED, 'attack', [{ tile: [...player], delayCycles: 0 }]);
    return [];
  }

  /** Takes his attack slot with `clipId` and the cracks on `tiles`, his next attack `nextAfterTicks` later. */
  private takeSlotFor(
    boss: NpcActor,
    ctx: EncounterContext,
    nextAfterTicks: number,
    clipId: string,
    tiles: readonly SpikeTile[],
  ): void {
    this.slotTakenTick = ctx.tick;
    scheduleNpcAction(boss.combat, ctx.tick, nextAfterTicks);
    if (tiles.length > 0) this.spikes.push({ tiles, landTick: ctx.tick + SPIKE_DELAY_TICKS });
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: boss.id, clipId, delayCycles: 0 }],
      projectiles: [],
      graphics: spikeGraphics(SPIKE_SPOTANIMS.warning, tiles),
    });
  }

  /** The spikes due this tick, against the player's tile from the end of the last one; one hit per dash however many of its tiles the player is on. */
  private landSpikes(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const player = ctx.world.getPlayer();
    // One landing sound a tick, however many cracks land on it (A1 176, A2 278), on the first one's first tile.
    const first = this.spikes.find((crack) => crack.landTick === ctx.tick);
    if (first) emitVardorvisAudio(ctx.tickEvents, 'spikeLand', first.tiles[0].tile);
    for (const crack of this.spikes) {
      if (crack.landTick !== ctx.tick) continue;
      emitEncounterVisual(ctx.tickEvents, {
        animations: [],
        projectiles: [],
        graphics: spikeGraphics(SPIKE_SPOTANIMS.spike, crack.tiles),
      });
      const [x, y] = ctx.playerPos;
      if (player?.alive && crack.tiles.some(({ tile }) => tile[0] === x && tile[1] === y)) {
        damages.push({ ...SPIKE_DAMAGE });
      }
    }
    this.spikes = this.spikes.filter((crack) => crack.landTick > ctx.tick);
  }

  /** Only a spore still standing, from the tick after the open while the Strangle is unresolved: on the open tick a click on a spore goes to the scene (`SPORE_PRESS_AFTER_OPEN_TICKS`). */
  acceptsInput(input: EncounterInput, ctx: EncounterEngineContext): boolean {
    if (input.kind !== 'interfaceClick' || input.interfaceId !== STRANGLE_INTERFACE_ID) return false;
    const strangle = this.strangle;
    if (!strangle || strangle.resolvedTick !== null || ctx.tick < strangle.openTick + SPORE_PRESS_AFTER_OPEN_TICKS)
      return false;
    return strangle.spores[input.component]?.destroyedCycle === null;
  }

  /** Swinging Axes, at the start of the tick against the player's tile from the end of the last one (docs/encounters/vardorvis-policy.md#swinging-axes). Each axe is checked on the tile it was put on last tick, its true tile as the player saw it while stepping; its own NPC turn then moves it a step on. A hit lands in `processPostTick`. */
  resolveHazards(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    this.readMechanics(mechanics);
    const damages: EnvironmentalDamage[] = [];
    // Kill + 5 in the kill recording: the Tendrils go before anyone moves that tick.
    if (ctx.tick === this.wallFallTick) {
      this.wallBlocking = false;
      emitEncounterVisual(ctx.tickEvents, tendrilWallFall());
      emitVardorvisAudio(ctx.tickEvents, 'wallFall');
      this.installArena();
    }
    // Before the axes: a hit this tick restarts the bleed, and the hit already due still lands (policy).
    this.bleedDue = this.bleed[0] === ctx.tick;
    if (this.bleedDue) this.bleed.shift();
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    // Before the axes and the movement step: the bind and the spore clicks belong to this tick.
    this.advanceStrangle(ctx, damages);
    this.scheduleWave(ctx, boss);
    for (const wave of this.waves) this.advanceWave(wave, ctx);
    this.waves = this.waves.filter((wave) => wave.tendrilIds.length + wave.staticIds.length + wave.axes.size > 0);
    this.landSpikes(ctx, damages);
    if (this.queuedHead?.tick === ctx.tick) {
      if (boss && isNpcLiving(boss)) this.launchHead(this.queuedHead.style, ctx, true);
      this.queuedHead = null;
    }
    // After the axes, which take the overhead the player had before a head drops it (policy).
    this.landHeads(ctx, damages);
    return damages;
  }

  /** The practice switches (docs/encounters/vardorvis-policy.md#practice-switches) stop new axes, volleys and Strangles only: whatever is under way finishes, a Strangle a wave has already given way to included. A volley still waiting for his swing has not started, so it goes. */
  private readMechanics(mechanics: Partial<MechanicsConfig>): void {
    this.switchedOn = {
      axes: mechanics[VARDORVIS_AXES_KEY] !== false,
      heads: mechanics[VARDORVIS_HEADS_KEY] !== false,
      strangle: mechanics[VARDORVIS_STRANGLE_KEY] !== false,
    };
    if (!this.switchedOn.heads) this.volleyDue = false;
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick && ctx.world.getPlayer()?.alive) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    // After the NPC and player bands: his melee splat comes before the axe's on P2 196 and before the bleed's in all 10 recorded ticks with both (docs/encounters/vardorvis-policy.md#contact, #bleed).
    const damages = this.axeHitsDue;
    this.axeHitsDue = [];
    if (this.bleedDue) {
      this.bleedDue = false;
      damages.push({ ...BLEED_DAMAGE });
    }
    // A run step during the bleed, its hit's own tick included, adds a hit 2 ticks later; a walk adds none (P2 196, N2 42 and 179).
    const player = ctx.world.getPlayer();
    if (this.bleedHitTick !== null && player?.alive && player.isRunning) {
      const extra = bleedRunHitTick(this.bleedHitTick, ctx.tick);
      if (extra !== null && !this.bleed.includes(extra)) {
        this.bleed.push(extra);
        this.bleed.sort((a, b) => a - b);
      }
    }
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    this.raiseWall(ctx, boss);
    for (const damage of this.pendingHeals) {
      if (boss) this.healed += healVardorvis(boss, damage, ctx.tickEvents);
    }
    this.pendingHeals = [];
    for (const damage of this.spikeHealsDue) {
      if (boss) this.healed += healVardorvis(boss, damage, ctx.tickEvents);
    }
    this.spikeHealsDue = this.spikeHeals;
    this.spikeHeals = [];
    return damages;
  }

  /**
   * The wall rises on the tick the first damage on him resolves, the event that also sets his first swing: in all four recordings the invisible blockers (loc 26209) spawn and the rise graphics start on the tick of his first hitsplat, as does the exit rock's swap (docs/encounters/vardorvis-policy.md#tendril-wall). Installed after the tick's moves, so it blocks from the next one.
   */
  private raiseWall(ctx: EncounterContext, boss: NpcActor | null | undefined): void {
    if (this.wallRaisedTick !== null || !boss || getVardorvisState(boss)?.firstActionTick == null) return;
    this.wallRaisedTick = ctx.tick;
    this.wallBlocking = true;
    emitEncounterVisual(ctx.tickEvents, tendrilWallRise());
    emitVardorvisAudio(ctx.tickEvents, 'wallRise');
    this.installArena();
  }

  /** Reinstalls the arena the engine last gave us, with or without the wall. */
  private installArena(): void {
    if (this.arenaBase === null) return;
    setArenaConfig(composeTendrilWallArena(this.arenaBase, this.wallBlocking), getArenaAllowUnboundedFallback());
  }

  private scheduleWave(ctx: EncounterContext, boss: NpcActor | null | undefined): void {
    if (!boss || !isNpcLiving(boss)) return;
    const firstSwing = getVardorvisState(boss)?.firstActionTick ?? null;
    if (firstSwing === null) return;
    this.nextWaveTick ??= firstSwing + FIRST_AXE_WAVE_AFTER_SWING_TICKS;
    if (this.strangleDue) {
      // A Strangle that is due waits for his swing, but no longer than the next wave's tick: every recorded one started 2 or 3 ticks after the wave it replaced. If he has not swung by then (a player he cannot reach), it lapses and that wave comes as usual, still counting as following a Strangle.
      if (ctx.tick < this.nextWaveTick) return;
      this.strangleDue = false;
    }
    if (ctx.tick !== this.nextWaveTick) return;
    this.nextWaveTick += AXE_WAVE_INTERVAL_TICKS;
    // The last wave's volley lapses if no swing took it.
    this.volleyDue = false;
    // The wave may give way to a Strangle (docs/encounters/vardorvis-policy.md#strangle-choice), a wave that would carry a volley included, but not while a dash attack of his is under way or a crack of it has still to land: the swing after a dash would be the entangle, and its spikes would land as the interface opens. Cracks landing on this tick count as landed, as A1's spikes at 101 and 152 did on the waves that gave way (docs/encounters/vardorvis-policy.md#special-picker).
    const dashUnderWay = this.dartsLeft > 0 || this.spikes.some((crack) => crack.landTick > ctx.tick);
    const afterStrangle = this.lastWaveWasStrangle;
    const strangle =
      this.switchedOn.strangle &&
      !dashUnderWay &&
      waveGivesWayToStrangle(boss.vitals.hp, this.lastWaveWasStrangle, this.strangleRandom);
    this.lastWaveWasStrangle = strangle;
    if (strangle) {
      // His next swing is the entangle (`pickSpecial`); the volley moves to the next wave.
      this.strangleDue = true;
      return;
    }
    this.scheduleHeads(boss.vitals.hp, afterStrangle);
    // Only the axes are left out: the heads and the Strangle are timed from the wave.
    if (!this.switchedOn.axes) return;
    const damageTaken = boss.vitals.maxHp - boss.vitals.hp + this.healed;
    const count = axeCountFor(boss.vitals.hp, damageTaken, this.axeRandom);
    this.waves.push({
      tendrilTick: ctx.tick,
      routes: pickAxeRoutes(count, this.axeRandom),
      tendrilIds: [],
      staticIds: [],
      axes: new Map(),
      hit: new Set(),
    });
  }

  /** On his entangle swing: the spores are laid out now and the interface opens 2 ticks later. The axe waves resume 8 ticks after the swing. */
  private startStrangle(boss: NpcActor, ctx: EncounterContext): void {
    this.strangleDue = false;
    const count = sporeCount(this.strangles++);
    const openTick = ctx.tick + STRANGLE_OPEN_AFTER_START_TICKS;
    this.strangle = {
      startTick: ctx.tick,
      openTick,
      spores: layoutSpores(count, this.strangleRandom).map(([x, y]) => ({ x, y, destroyedCycle: null })),
      resolvedTick: null,
    };
    this.nextWaveTick = ctx.tick + AXES_RESUME_AFTER_STRANGLE_TICKS;
    emitVardorvisAudio(ctx.tickEvents, 'strangleStart');
    // Held on his tile with no swing clip until the interface would close at the latest; resolving shortens it.
    poseVardorvisUntil(boss, openTick + STRANGLE_WINDOW_TICKS + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS);
  }

  /** The open, the clicks and the resolution, at the start of the tick (docs/encounters/vardorvis-policy.md#strangle). */
  private advanceStrangle(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const strangle = this.strangle;
    if (!strangle || ctx.tick < strangle.openTick) return;
    if (strangle.resolvedTick !== null) {
      if (ctx.tick >= strangle.resolvedTick + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS) this.strangle = null;
      return;
    }
    const player = ctx.world.getPlayer();
    if (ctx.tick === strangle.openTick) {
      // Bound for the whole window; resolving releases it from the next tick.
      ctx.bindPlayerMovementUntil(strangle.openTick + STRANGLE_WINDOW_TICKS + 1);
      this.message(ctx, STRANGLE_MESSAGES.start, CHAT_HIGHLIGHT_COLORS.red);
      emitVardorvisAudio(ctx.tickEvents, 'strangleOpen');
      this.strangleVisual(ctx, STRANGLE_CLIPS.hold, player ? STRANGLE_PLAYER_SPOTANIMS.entangle : null);
      return;
    }
    for (const click of ctx.inputs?.interfaceClicks ?? []) {
      if (click.interfaceId !== STRANGLE_INTERFACE_ID) continue;
      const spore = strangle.spores[click.component];
      if (!spore || spore.destroyedCycle !== null) continue;
      // The server's destroy; the client drew its fade and played its sound from the press (StrangleOverlay).
      spore.destroyedCycle = ctx.tick * CLIENT_CYCLES_PER_TICK;
    }
    const cleared = strangle.spores.every((spore) => spore.destroyedCycle !== null);
    if (!cleared && ctx.tick < strangle.openTick + STRANGLE_WINDOW_TICKS) {
      this.strangleVisual(ctx, STRANGLE_CLIPS.hold, player ? STRANGLE_PLAYER_SPOTANIMS.hold : null);
      return;
    }
    strangle.resolvedTick = ctx.tick;
    ctx.releasePlayerMovementBind();
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    if (boss) poseVardorvisUntil(boss, ctx.tick + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS);
    if (cleared) this.message(ctx, STRANGLE_MESSAGES.escape, CHAT_HIGHLIGHT_COLORS.green, 'spam');
    else this.message(ctx, STRANGLE_MESSAGES.fail);
    emitVardorvisAudio(ctx.tickEvents, cleared ? 'strangleEscape' : 'strangleFail');
    this.strangleVisual(ctx, STRANGLE_CLIPS.end, player ? STRANGLE_PLAYER_SPOTANIMS.release : null);
    if (!cleared && player?.alive) damages.push({ ...STRANGLE_DAMAGE });
  }

  private message(ctx: EncounterContext, text: string, color?: string, kind: GameMessageKind = 'game'): void {
    ctx.tickEvents.emit({ type: 'game_message', kind, segments: [color === undefined ? { text } : { text, color }] });
  }

  /** His Strangle clip, and the tendrils' graphic on the player when there is one. */
  private strangleVisual(ctx: EncounterContext, clipId: string, playerSpotAnim: number | null): void {
    const player = ctx.world.getPlayer();
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: VARDORVIS_ID, clipId, delayCycles: 0 }],
      projectiles: [],
      graphics:
        player && playerSpotAnim !== null
          ? [
              {
                spotAnimId: playerSpotAnim,
                target: { kind: 'attached', actorId: player.id },
                delayCycles: 0,
                height: 0,
              },
            ]
          : [],
    });
  }

  /** Whether this wave carries a head volley (docs/encounters/vardorvis-policy.md#head-spacing): only after his first volley, and not in his enrage, whose pairs ride his swings. */
  private scheduleHeads(hp: number, afterStrangle: boolean): void {
    if (!this.switchedOn.heads || hp >= HEAD_START_HP || this.lastVolleyTick === null || this.enraged) return;
    this.volleyDue = waveCarriesVolley(hp, afterStrangle, this.headRandom);
  }

  private launchVolley(boss: NpcActor, ctx: EncounterContext): void {
    this.volleyDue = false;
    this.lastVolleyTick = ctx.tick;
    const [first, second] = headVolley(boss.vitals.hp, this.headRandom);
    ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: HEAD_GAZE_MESSAGE });
    this.launchHead(first, ctx, false);
    const firstLand = ctx.tick + HEAD_FLIGHT_TICKS;
    if (second) this.queuedHead = { style: second, tick: ctx.tick + 1 };
    // No swing while a head flies, the next 2 ticks after it lands (Wiki). Both recorded pairs swung 2 ticks after the first head landed, a tick after the second (A1 181 to 186, A2 260 to 265).
    const lastLand = second ? firstLand + 1 : firstLand;
    holdVardorvisMelee(boss, Math.max(firstLand + MELEE_RESUME_AFTER_HEAD_TICKS, lastLand + 1));
  }

  private launchHead(style: HeadStyle, ctx: EncounterContext, second: boolean): void {
    const player = ctx.world.getPlayer();
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    const footprint: Coordinate[] = boss
      ? Array.from({ length: boss.size * boss.size }, (_, i) => [
          boss.position[0] + (i % boss.size),
          boss.position[1] + Math.floor(i / boss.size),
        ])
      : [];
    // The player's tile as the tick starts: the NPC turn and the hazard step both run before the player moves.
    const tile = pickHeadTile(HEAD_AREA, player?.position ?? BESIDE_BOSS_TILE, footprint, this.headRandom);
    const head = createHead(
      tile,
      ctx.tick,
      player ? exactBearing(player.position[0] - tile[0], player.position[1] - tile[1]) : 0,
    );
    ctx.spawnNpc(head);
    emitVardorvisAudio(ctx.tickEvents, style === 'magic' ? 'magicHeadLaunch' : 'rangedHeadLaunch');
    const landTick = ctx.tick + HEAD_FLIGHT_TICKS;
    this.heads.push({
      id: head.id,
      tile,
      style,
      landTick,
      despawnTick: second ? landTick + SECOND_HEAD_LINGER_TICKS : landTick,
    });
    const spot = HEAD_SPOTANIMS[style];
    const arrival = HEAD_LAUNCH_DELAY_CYCLES + HEAD_FLIGHT_CYCLES;
    const target = player ? actorVisualTarget(player) : null;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: target
        ? [
            {
              ...HEAD_PROJECTILE_SHAPE,
              spotAnimId: spot.projectile,
              // The cue's source is a world-space point, so the head's tile centre, as every recorded source_at is.
              sourcePosition: npcProjectileSource(head),
              target,
              startDelayCycles: HEAD_LAUNCH_DELAY_CYCLES,
              endDelayCycles: arrival,
            },
          ]
        : [],
      graphics: [
        { spotAnimId: spot.tell, target: { kind: 'attached', actorId: head.id }, delayCycles: 0, height: 0 },
        ...(target ? [{ spotAnimId: spot.impact, target, delayCycles: arrival, height: HEAD_IMPACT_HEIGHT }] : []),
      ],
    });
  }

  /** Each head lands once, on its `landTick`; the second of a pair is only removed a tick later. */
  private landHeads(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const player = ctx.world.getPlayer();
    for (const head of this.heads) {
      if (head.despawnTick === ctx.tick) ctx.despawnNpc(head.id);
      if (head.landTick !== ctx.tick) continue;
      // The same impact sound whether the prayer blocks it or not (A1 115 and A2 246 were unblocked).
      emitVardorvisAudio(ctx.tickEvents, 'headImpact');
      if (!player?.alive || player.activePrayer === HEAD_PROTECTION[head.style]) continue;
      damages.push({ ...HEAD_DAMAGE, attackType: head.style === 'magic' ? 'magic' : 'range' });
    }
    this.heads = this.heads.filter((head) => head.despawnTick > ctx.tick);
  }

  /** An axe hit decided now, before a head landing this tick can drop the overhead, to land after his melee. */
  private axeHit(ctx: EncounterContext): EnvironmentalDamage {
    return { ...AXE_DAMAGE, checkedPrayer: ctx.world.getPlayer()?.activePrayer ?? null };
  }

  private advanceWave(wave: AxeWave, ctx: EncounterContext): void {
    const axeTick = wave.tendrilTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    if (ctx.tick === wave.tendrilTick) {
      for (const route of wave.routes) {
        const tendril = createTendril(route, ctx.tick);
        ctx.spawnNpc(tendril);
        wave.tendrilIds.push(tendril.id);
      }
      emitVardorvisAudio(ctx.tickEvents, 'tendrilSpawn');
      // Appearing deals damage without a bleed (Wiki, Awakened) to a player in the 3×3 around path[0], which reaches a tile inward of the tendril's footprint (A2 216); one hit a wave.
      if (wave.routes.some((route) => tendrilHits(route, ctx.playerPos))) {
        this.axeHitsDue.push(this.axeHit(ctx));
        emitVardorvisAudio(ctx.tickEvents, 'axeSpawnHit');
      }
      return;
    }
    if (ctx.tick === wave.tendrilTick + 1) {
      // The server switches each tendril from its spawn clip (10364, one tick long) to the throw (10365), which plays once until it goes.
      emitEncounterVisual(ctx.tickEvents, {
        animations: wave.tendrilIds.map((actorId) => ({ actorId, clipId: TENDRIL_THROW_CLIP, delayCycles: 0 })),
        projectiles: [],
        graphics: [],
      });
      return;
    }
    if (ctx.tick === axeTick) {
      for (const id of wave.tendrilIds.splice(0)) ctx.despawnNpc(id);
      for (const route of wave.routes) {
        const placed = createStaticAxe(route, ctx.tick);
        ctx.spawnNpc(placed);
        wave.staticIds.push(placed.id);
        const axe = createTravellingAxe(route, ctx.tick);
        ctx.spawnNpc(axe);
        wave.axes.set(axe.id, route);
      }
    } else if (ctx.tick === axeTick + 1) {
      for (const id of wave.staticIds.splice(0)) ctx.despawnNpc(id);
    }
    const sinceAxe = ctx.tick - axeTick;
    for (const [id, route] of wave.axes) {
      // Drawn onto its last tile a tick ago and removed now, after that tile's contact check: A2 275 is that tile's hit.
      if (sinceAxe >= AXE_TRAVEL_TICKS) {
        ctx.despawnNpc(id);
        wave.axes.delete(id);
      }
      if (wave.hit.has(id) || !axeHits(route, sinceAxe, ctx.playerPos)) continue;
      wave.hit.add(id);
      this.axeHitsDue.push(this.axeHit(ctx));
      // A new hit restarts the bleed rather than stacking a second one (policy).
      this.bleed = bleedTicks(ctx.tick);
      this.bleedHitTick = ctx.tick;
      this.message(ctx, BLEED_START_MESSAGE, CHAT_HIGHLIGHT_COLORS.red);
      emitVardorvisAudio(ctx.tickEvents, 'axeHit');
    }
  }

  private exitRockLocId(tick: number): number {
    const fighting =
      this.wallRaisedTick !== null &&
      tick >= this.wallRaisedTick &&
      (this.rockRestoreTick === null || tick < this.rockRestoreTick);
    return fighting ? EXIT_ROCK.fighting : EXIT_ROCK.idle;
  }

  private strangleSnapshot(tick: number): VardorvisState['strangle'] {
    const strangle = this.strangle;
    if (!strangle || tick < strangle.openTick) return null;
    return {
      openTick: strangle.openTick,
      ...(strangle.resolvedTick === null ? {} : { resolvedTick: strangle.resolvedTick }),
      spores: strangle.spores.map((spore) => ({ ...spore })),
    };
  }

  getSnapshot(ctx: EncounterSnapshotContext): Extract<EncounterSnapshot, { kind: typeof VARDORVIS_KIND }> {
    const boss = ctx.world.getNpc(VARDORVIS_ID);
    const state = boss ? getVardorvisState(boss) : null;
    return {
      kind: this.kind,
      state: {
        phase: state?.firstActionTick === null || !state ? 'waiting' : 'fighting',
        bossHp: boss?.vitals.hp ?? 0,
        nextAxeWaveTick: this.strangleDue ? null : this.nextWaveTick,
        bleedHitsLeft: this.bleed.length,
        nextHeadTick:
          this.volleyDue && this.lastVolleyTick !== null && boss
            ? this.lastVolleyTick + headGapTicks(boss.vitals.hp)
            : null,
        headsInFlight: this.heads.filter((head) => head.landTick > ctx.tick).length,
        exitRockLocId: this.exitRockLocId(ctx.tick),
        strangle: this.strangleSnapshot(ctx.tick),
        ...(this.cueCutBeforeTick === null ? {} : { cueCutBeforeTick: this.cueCutBeforeTick }),
      },
      visuals: { tendrilWall: standingTendrils(this.wallRaisedTick, this.wallFallTick, ctx.tick) },
    };
  }
}

/**
 * A dash's move: one straight leap from his tile to `to` over the tick, under his idle base and facing its exact bearing for the tick. Every recorded dart (85, docs/encounters/vardorvis-policy.md#the-leap) moved him on the straight line from start to landing at linear speed over about 32 client cycles whatever the distance, in his idle pose under 10341, never his walk, facing the leap's bearing until the next tick.
 */
function leapMove(boss: NpcActor, to: Readonly<Coordinate>): NpcMovementRequest {
  return { npcId: boss.id, path: [[to[0], to[1]]], movementSpeed: 'leap' };
}

/** One graphic per crack, on its tile, with its recorded delay. */
function spikeGraphics(spotAnimId: number, tiles: readonly SpikeTile[]): EncounterGraphicCue[] {
  return tiles.map(({ tile, delayCycles }) => ({
    spotAnimId,
    target: { kind: 'tile', position: [...tile] },
    delayCycles,
    height: 0,
  }));
}
