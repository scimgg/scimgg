import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import { type AttackPlan, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { getArenaAllowUnboundedFallback, SIMULATION_START_TICK, setArenaConfig } from '../../core/constants';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot, EncounterSnapshotContext } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackRef,
  EncounterPlayerAttackStartedInfo,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { type EncounterVisualBatch, emitEncounterVisual } from '../../core/events/encounterVisual';
import { mulberry32 } from '../../core/rng';
import { createLeviathan, LEVIATHAN_ID, LEVIATHAN_NPC_ID, leviathanDefinitions } from '../../npcs/leviathan/leviathan';
import { actorVisualTarget } from '../../npcs/projectileCue';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { LEVIATHAN_KIND } from '../catalog';
import {
  buildArena,
  isBehind,
  isBiteTile,
  LEVIATHAN_CENTER,
  LEVIATHAN_TILE,
  platformTiles,
  poolDistance,
  START_TILE,
} from './arena';
import { emitLeviathanAudio, type LeviathanAudioCue } from './audioCues';
import {
  debrisFallTicks,
  LEVIATHAN_AWAKENED_OPENING_STEP,
  LEVIATHAN_BITE_CHANCE,
  LEVIATHAN_BITE_HIT_DELAY_TICKS,
  LEVIATHAN_BITE_RECOVERY_TICKS,
  LEVIATHAN_BOULDER_MAX_HIT,
  LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS,
  LEVIATHAN_MAX_HIT,
  LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS,
  LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES,
  LEVIATHAN_ORB_PROJECTILE,
  LEVIATHAN_PLAYER_PUSH_SEQ,
  LEVIATHAN_RANDOM_DEBRIS_MIN,
  LEVIATHAN_RANDOM_DEBRIS_SPREAD,
  LEVIATHAN_RANDOM_DEBRIS_WEIGHTS,
  LEVIATHAN_RESET_DAMAGE,
  LEVIATHAN_RESET_STEP,
  LEVIATHAN_ROAR_CHIP_DELAY_TICKS,
  LEVIATHAN_ROAR_MAX_HIT,
  LEVIATHAN_ROCK_DELAY_CYCLES,
  LEVIATHAN_SMOKE_RING_HEIGHT,
  LEVIATHAN_SPOTANIMS,
  LEVIATHAN_STAY_ROCK_DELAY_CYCLES,
  LEVIATHAN_STUN_DELAY_TICKS,
  LEVIATHAN_STUN_TICKS,
  LEVIATHAN_STUNNED_HIT_CAP,
  LEVIATHAN_VOLLEY_STEPS,
  LEVIATHAN_WOUND_HOLD_MAX_TICKS,
  LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT,
  type LeviathanOrbStyle,
  type LeviathanVolleyStep,
} from './constants';
import { ENRAGE_HP, LEVIATHAN_CONTROLS, LEVIATHAN_START_PHASE_KEY, leviathanStartHp } from './controls';
import {
  beamDelayCycles,
  beamTiles,
  bearingTo,
  drawOrbBurst,
  firstBeamBearing,
  isBeamSpoke,
  LIGHTNING_BEAM_MAX_HIT,
  LIGHTNING_FIRST_BEAM_OFFSET,
  LIGHTNING_LAST_BEAM_OFFSET,
  LIGHTNING_ORB_MAX_HIT,
  LIGHTNING_ORB_PROJECTILE,
  LIGHTNING_SPIN_FACING_OFFSET,
  orbCycles,
  turnBeam,
} from './lightningBarrage';
import {
  isEnrageDebrisTick,
  isInLivePathfinderArea,
  LeviathanPathfinder,
  orbPiercesPrayer,
  PATHFINDER_ARRIVAL_DELAYS_CYCLES,
  PATHFINDER_ID,
  PATHFINDER_OUTSIDE_PRAYER_SHARE,
  PATHFINDER_RANGED_MINIMUM_PERCENT,
  PATHFINDER_SPAWN_DELAY_TICKS,
  pathfinderArrivalTiles,
  pathfinderSpawnCentre,
} from './pathfinder';
import {
  blastIsBlocked,
  isSpitTick,
  SMOKE_BLAST_MAX_HIT,
  SMOKE_BLAST_OFFSET,
  SMOKE_SPIT_FLIGHT_CYCLES,
  SMOKE_SPIT_FLIGHT_TICKS,
  SMOKE_SPIT_PROJECTILE,
  smokeWaveGraphics,
} from './smokeBlast';
import type { LeviathanDebris } from './snapshot';
import {
  type ActiveSpecial,
  firstSpecial,
  type LeviathanSpecial,
  nextSpecial,
  reduceSpecialDamage,
  SPECIAL_MESSAGES,
  specialClipsAt,
  startSpecial,
} from './specials';
import { createTails, TAIL_ACTOR_IDS } from './tails';
import { LeviathanTornado, TORNADO_ID } from './tornado';

const seedsSchema = z.object({ leviathanSeed: z.number().int().min(0).max(0xffffffff) }).strict();
const DEBRIS_STREAM_SALT = 0x4445_4252;
const FIRST_SPECIAL_SALT = 0x5350_4543;
const STAY_ROCKS = [
  LEVIATHAN_SPOTANIMS.rockStay,
  LEVIATHAN_SPOTANIMS.rockStay2,
  LEVIATHAN_SPOTANIMS.rockStay3,
  LEVIATHAN_SPOTANIMS.rockStay4,
] as const;
/**
 * Ticks from the kill to the rubble crumbling, which is when the fight completes. Recorded (P1): the death clip on 7162,
 * the Leviathan gone on 7168, and on 7169 graphic 2474 on every rock as each turns into the walkable LOC 29733; R1 also
 * has the rubble gone on the tick after the Leviathan.
 */
const RUBBLE_CRUMBLE_DELAY_TICKS = 7;
const ORB_DAMAGE_SOURCE = 'Leviathan orb';
/**
 * Bookkeeping, not a mechanic: how long a recorded area magic launch is kept, well past any magic hit's flight (a
 * few ticks) so every splat of the launch still finds it.
 */
const AREA_MAGIC_RECORD_TICKS = 20;
// Awakened enrage attacks every tick (Strategies, Awakened mode), magic and ranged only. Recorded
// (P1, leviathan-awakened-packet-data-1.txt): one orb every tick from 7136 to 7161, each with a 60-cycle flight
// (start 30, end 90), the first landing 3 ticks later on 7139. R1's normal-mode enrage has 5 ticks and 120 cycles.
export const ENRAGE_STEP: LeviathanVolleyStep = {
  intervalTicks: 1,
  styles: ['range', 'magic'],
  orbs: Number.POSITIVE_INFINITY,
  hitDelayTicks: 3,
  flightCycles: 60,
};
/**
 * From the enrage roar's debris to the first enraged orb. Recorded (P1 7130 → 7136, P2 2853 → 2859, both Awakened);
 * R1 (normal mode) has 5, 133 → 138. The pathfinder spawns `PATHFINDER_SPAWN_DELAY_TICKS` after the wound.
 */
export const ENRAGE_FIRST_ORB_DELAY_TICKS = 6;
/** Recorded: R1's and R2's chat on each wound tick, before the special's own line (`SPECIAL_MESSAGES`). */
const WOUND_MESSAGE = 'You hit the Leviathan right in its weak spot!';
/** Recorded: R1's chat on the pathfinder's spawn tick (`LEVIATHAN_PATHFINDER`, relative tick 136). */
const PATHFINDER_MESSAGE = 'The Leviathan focuses on you intensely...';
// "Any shadow spell" stuns it (Strategies, Fight overview).
const SHADOW_SPELLS = new Set(['Shadow Rush', 'Shadow Burst', 'Shadow Blitz', 'Shadow Barrage']);

/**
 * The orbs (and the bite, the melee plan) skip the accuracy roll: every one the recordings show landing without its
 * prayer hit, ten orbs (1 to 39) and five bites (34 to 53), where an accuracy roll against the player's armour would
 * have splashed some (Fitted, R2 and R3; open question 5).
 */
const ORB_PLANS: Readonly<Record<LeviathanOrbStyle, Omit<AttackPlan, 'impactDelayTicks'>>> = {
  range: {
    formulaStyle: 'ranged',
    damageType: 'range',
    attackKind: 'range_arrow',
    maxHit: LEVIATHAN_MAX_HIT.range,
    alwaysHits: true,
    prayerCheckAt: 'impact',
    sourceDeathPolicy: 'cancel-before-impact',
  },
  magic: {
    formulaStyle: 'magic',
    damageType: 'magic',
    attackKind: 'magic_fire',
    maxHit: LEVIATHAN_MAX_HIT.magic,
    alwaysHits: true,
    prayerCheckAt: 'impact',
    sourceDeathPolicy: 'cancel-before-impact',
  },
  melee: {
    formulaStyle: 'melee_crush',
    damageType: 'melee',
    attackKind: 'melee_crush',
    maxHit: LEVIATHAN_MAX_HIT.melee,
    alwaysHits: true,
    prayerCheckAt: 'impact',
    sourceDeathPolicy: 'cancel-before-impact',
  },
};

/** Recorded (P1): each orb's launch sound, on its launch tick (magic 24 of 24, ranged 20 of 20, melee 6 of 6). */
const ORB_LAUNCH_CUE: Readonly<Record<LeviathanOrbStyle, LeviathanAudioCue>> = {
  range: 'rangedLaunch',
  magic: 'magicLaunch',
  melee: 'meleeLaunch',
};

/**
 * Recorded (P1, P2): a sound with each special's start clips: 7051 with the spin start (6 of 6), 7032 with the spit start
 * (5 of 5) and 7044 with the explosion start (5 of 5).
 */
const SPECIAL_CLIP_CUES: Readonly<Partial<Record<string, LeviathanAudioCue>>> = {
  spinStart: 'spinStart',
  spitStart: 'spitStart',
  explosionStart: 'explosionStart',
};

const ORB_SPOT_ANIM: Readonly<Record<LeviathanOrbStyle, number>> = {
  range: LEVIATHAN_SPOTANIMS.rangedOrb,
  magic: LEVIATHAN_SPOTANIMS.magicOrb,
  melee: LEVIATHAN_SPOTANIMS.meleeOrb,
};
const LAUNCH_SPOT_ANIM: Readonly<Record<LeviathanOrbStyle, number>> = {
  range: LEVIATHAN_SPOTANIMS.rangedLaunch,
  magic: LEVIATHAN_SPOTANIMS.magicLaunch,
  melee: LEVIATHAN_SPOTANIMS.meleeLaunch,
};
const LOOP_LAUNCH_SPOT_ANIM: Readonly<Record<LeviathanOrbStyle, number>> = {
  range: LEVIATHAN_SPOTANIMS.rangedLoopLaunch,
  magic: LEVIATHAN_SPOTANIMS.magicLoopLaunch,
  melee: LEVIATHAN_SPOTANIMS.meleeLoopLaunch,
};
/** The stun idle's length in ticks (sequence 10294 runs 120 cycles); replayed until the stun ends. */
const STUN_IDLE_TICKS = 4;

type Phase =
  | { readonly kind: 'volley'; readonly step: number; orbsLeft: number }
  | { readonly kind: 'roar'; readonly intervalTicks: number }
  | { readonly kind: 'waiting' };

function newSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

function key([x, y]: Coordinate): string {
  return `${x},${y}`;
}

function message(ctx: Pick<EncounterContext, 'tickEvents'>, text: string): void {
  ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [{ text }] });
}

function pose(ctx: Pick<EncounterContext, 'tickEvents'>, clipId: string, extra: Partial<EncounterVisualBatch> = {}) {
  emitEncounterVisual(ctx.tickEvents, {
    animations: [{ actorId: LEVIATHAN_ID, clipId, delayCycles: 0 }],
    projectiles: extra.projectiles ?? [],
    graphics: extra.graphics ?? [],
  });
}

/**
 * The Tails' flick with its bite, and with the roar of a wound hit (not a volley's roar). Recorded (R3 and R4,
 * 2026-12-01): all five on every bite and every wound roar, on the same tick, and on no other roar.
 */
function flickTails(ctx: Pick<EncounterContext, 'tickEvents'>, clipId: 'bite' | 'roar') {
  emitEncounterVisual(ctx.tickEvents, {
    animations: TAIL_ACTOR_IDS.map((actorId) => ({ actorId, clipId, delayCycles: 0 })),
    projectiles: [],
    graphics: [],
  });
}

function flash(spotAnimId: number, height = 0) {
  return { spotAnimId, target: { kind: 'attached' as const, actorId: LEVIATHAN_ID }, delayCycles: 0, height };
}

/**
 * Awakened Leviathan, an early version: the volley sequence and its speed-up, the roar and falling
 * boulders (one permanent, as a "+" in Awakened mode), the bite next to the pool, the shadow-spell stun,
 * the wound on its back, the specials it starts (the Lightning Barrage and the Smoke Blast), the tornado at
 * half HP, and the enrage with its pathfinder and continual debris.
 * See docs/encounters/leviathan-facts-spec.md and leviathan-policy.md.
 */
/**
 * Where a roar's two telegraph blockers fall, within two tiles of the centre's axis. S: the first roar's debris "to
 * the east and west" means a Lightning Barrage first, "to the north and south" a Smoke Blast. Recorded: R1's first
 * roar left (35, 28) and (34, 42) before its Smoke Blast, R2's 1709 roar (35, 30) and (32, 42) when a Smoke Blast was
 * next, and R4's first roar (2026-12-01, tick 60) (24, 37) and (42, 37), the platform's west and east edges, before a
 * Lightning Barrage. Only the first roar since the last special drops them: R4's next roar (81) left none with a
 * Lightning Barrage still next. The two need not share a row or column:
 * three recorded east-west pairs share their row, (-9, 1)/(9, 1), (-8, -1)/(8, -1) and (-8, 1)/(7, 1) from the centre
 * (2026-12-01 R4 and 15:08, 2026-12-02), but the Awakened packet log's (-7, 0)/(8, 1) does not (2026-12-02, tick 7130),
 * nor do the north-south (0, 8)/(1, -7) in R3 and (-1, 6)/(2, -6) in R2. Policy: the bands and a tile drawn evenly in
 * each (open question 13).
 */
export const TELEGRAPH_SIDES: Readonly<Record<LeviathanSpecial, readonly ((tile: Coordinate) => boolean)[]>> = {
  smoke: [
    ([x, y]) => y >= 42 && y <= 44 && Math.abs(x - LEVIATHAN_CENTER[0]) <= 2,
    ([x, y]) => y >= 28 && y <= 30 && Math.abs(x - LEVIATHAN_CENTER[0]) <= 2,
  ],
  lightning: [
    ([x, y]) => x >= 40 && x <= 42 && Math.abs(y - LEVIATHAN_CENTER[1]) <= 2,
    ([x, y]) => x >= 24 && x <= 26 && Math.abs(y - LEVIATHAN_CENTER[1]) <= 2,
  ],
};

/** The open tile nearest `from` (straight-line distance, then south before north, then west before east). */
function nearestOpenTile([fx, fy]: Coordinate, open: ReadonlySet<string> | null | undefined): Coordinate | null {
  let best: Coordinate | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const tile of open ?? []) {
    const [x, y] = tile.split(',').map(Number);
    const score = ((x - fx) ** 2 + (y - fy) ** 2) * 1e6 + (y - fy + 500) * 1e3 + (x - fx + 500);
    if (score < bestScore) {
      bestScore = score;
      best = [x, y];
    }
  }
  return best;
}

/** A compass bearing (0° north, clockwise) as an OSRS angle (0 south, 512 west, 1024 north, 1536 east). */
function osrsAngle(bearing: number): number {
  return Math.round(1024 + (bearing * 2048) / 360) % 2048;
}

export class LeviathanEncounter implements Encounter {
  readonly kind = LEVIATHAN_KIND;
  readonly runStartMechanicsKeys = [LEVIATHAN_START_PHASE_KEY];
  private startHp = leviathanStartHp(undefined);
  private random: () => number;
  private debrisRandom: () => number;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private phase: Phase = { kind: 'waiting' };
  /** The step the next volley plays. */
  private nextStep = LEVIATHAN_AWAKENED_OPENING_STEP;
  /** Damage dealt to it since the last reset (or the start), for the 25% rule. */
  private damageSinceReset = 0;
  private stunnedUntilTick = 0;
  /** A vector from its centre towards the player at the stun, the direction it faces. */
  private stunFacing: Coordinate | null = null;
  /** The launch tick of the pending wound hit: an attack started from behind during the stun, matched to its hit by `TargetHitParams.launchTick`, so an earlier shadow hit still in flight is not mistaken for it. */
  private woundLaunchTick: number | null = null;
  /**
   * The launch ticks of the magic attacks on it started inside the pathfinder's area, whose hits are doubled; a
   * hit names its launch (`TargetHitParams.launchTick`), so every splat of one launch is matched to it.
   */
  private areaMagicLaunches = new Set<number>();
  /** Set by a stun cast after `LEVIATHAN_RESET_DAMAGE`: the volleys reset as the stun ends. */
  private resetOnStunEnd = false;
  /** Visual only: the tick a wound hit broke the stun, when the break clip plays. */
  private breakTick = Number.NEGATIVE_INFINITY;
  private enraged = false;
  private debris: LeviathanDebris[] = [];
  private blockers = new Set<string>();
  /** Visual only: the clip that follows on the next tick unless a new action replaces it. */
  private followUp: { readonly tick: number; readonly clipId: string } | null = null;
  /** The tick the roar's chip hit lands on. */
  private chipTick = Number.NEGATIVE_INFINITY;
  /** The tick the rubble crumbles after the kill (`RUBBLE_CRUMBLE_DELAY_TICKS`). */
  private crumbleTick = Number.NEGATIVE_INFINITY;
  private lastOrbTick = Number.NEGATIVE_INFINITY;
  /** The last tick it took a hit on: its hit sound plays once a tick. */
  private lastHitSoundTick = Number.NEGATIVE_INFINITY;
  /** Orb hits that hurt the player this tick, sounded in `processPostTick` (the damage hook has no tick events). */
  private orbImpacts: LeviathanAudioCue[] = [];
  /** The tick its enrage roar clip plays, when that is a tick after the roar. */
  private enrageCryTick = Number.NEGATIVE_INFINITY;
  private stunStartTick = Number.NEGATIVE_INFINITY;
  /** A stunning shadow spell in flight: the stun takes hold on `landTick`, when it lands. */
  private pendingStun: { readonly landTick: number; readonly facing: Coordinate } | null = null;
  /** The special the last wound started; it runs until its end clip, the volleys until its next volley. */
  private special: ActiveSpecial | null = null;
  private lastSpecial: LeviathanSpecial | null = null;
  /** Whether a roar has dropped the telegraph since the last special (or the run's start). */
  private telegraphed = false;
  /** Smoke Blast spits in flight. */
  private spits: { readonly tile: Coordinate; readonly landTick: number; readonly first: boolean }[] = [];
  /** The Lightning Barrage's beam direction once it shows, and the player's tile it turns towards next. */
  private beamBearing: number | null = null;
  private beamTarget: Coordinate | null = null;
  /** The bearing it locked on as the barrage's spin started, which the first beam comes from. */
  private spinFacing: number | null = null;
  /** Lightning Barrage orbs in flight. */
  private orbs: { readonly tile: Coordinate; readonly landTick: number }[] = [];
  private readonly tornado = new LeviathanTornado();
  private readonly pathfinder = new LeviathanPathfinder();
  /** The enrage roar's tick (or an enraged start's first tick), which the continual debris counts from. */
  private enrageTick: number | null = null;
  /** The tick a wound's enrage roar is due: the one after the wound's clip (`enrageDuringSpecial`). */
  private enrageRoarTick: number | null = null;

  constructor(private seed = newSeed()) {
    this.random = mulberry32(seed);
    this.debrisRandom = mulberry32(seed ^ DEBRIS_STREAM_SALT);
  }

  getDefaultPlayerStart(): Coordinate {
    return [...START_TILE];
  }

  getIntroConfig(): null {
    return null;
  }

  getArenaConfig() {
    return buildArena(this.blockers);
  }

  getDefaultMechanicsConfig() {
    return LEVIATHAN_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDefinitions() {
    return leviathanDefinitions;
  }

  getSeeds() {
    return { leviathanSeed: this.seed };
  }

  reset(seeds?: Record<string, unknown>): void {
    this.seed = seedsSchema.parse(seeds ?? { leviathanSeed: newSeed() }).leviathanSeed;
    this.random = mulberry32(this.seed);
    this.debrisRandom = mulberry32(this.seed ^ DEBRIS_STREAM_SALT);
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.clearFight();
  }

  private clearFight(): void {
    this.phase = { kind: 'waiting' };
    this.nextStep = LEVIATHAN_AWAKENED_OPENING_STEP;
    this.damageSinceReset = 0;
    this.stunnedUntilTick = 0;
    this.stunFacing = null;
    this.woundLaunchTick = null;
    this.areaMagicLaunches.clear();
    this.resetOnStunEnd = false;
    this.breakTick = Number.NEGATIVE_INFINITY;
    this.enraged = this.startHp <= ENRAGE_HP;
    this.debris = [];
    this.blockers = new Set();
    this.followUp = null;
    this.chipTick = Number.NEGATIVE_INFINITY;
    this.crumbleTick = Number.NEGATIVE_INFINITY;
    this.lastOrbTick = Number.NEGATIVE_INFINITY;
    this.lastHitSoundTick = Number.NEGATIVE_INFINITY;
    this.orbImpacts = [];
    this.enrageCryTick = Number.NEGATIVE_INFINITY;
    this.stunStartTick = Number.NEGATIVE_INFINITY;
    this.pendingStun = null;
    this.lastSpecial = null;
    this.telegraphed = false;
    this.clearSpecial();
    this.tornado.clear();
    this.pathfinder.clear();
    this.enrageTick = null;
    this.enrageRoarTick = null;
  }

  /** Drops the special under way with everything it has in flight. */
  private clearSpecial(): void {
    this.special = null;
    this.spits = [];
    this.beamBearing = null;
    this.beamTarget = null;
    this.spinFacing = null;
    this.orbs = [];
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const hp = leviathanStartHp(mechanics[LEVIATHAN_START_PHASE_KEY]);
    if (hp === this.startHp) return;
    this.startHp = hp;
    if (ctx.world.getNpc(LEVIATHAN_ID)) {
      this.tornado.despawn(ctx);
      this.pathfinder.despawn(ctx);
      ctx.despawnNpc(LEVIATHAN_ID);
      ctx.spawnNpc(this.createStartLeviathan());
    }
  }

  createNpcs(): NpcActor[] {
    return [this.createStartLeviathan(), ...createTails()];
  }

  private createStartLeviathan(): NpcActor {
    this.clearFight();
    const leviathan = createLeviathan(LEVIATHAN_TILE, this.startHp);
    leviathan.combat.nextActionTick = SIMULATION_START_TICK + LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS;
    return leviathan;
  }

  enterBossHpPhase(hp: number, ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>): void {
    const leviathan = ctx.world.getNpc(LEVIATHAN_ID);
    if (!leviathan?.alive) return;
    this.enraged = hp <= ENRAGE_HP;
    this.phase = { kind: 'waiting' };
    // A phase jump ends a stun with its pending wound and 25% reset, and drops a special under way with what it
    // has in flight, so the volleys resume at once. The special order carries on (Policy, open question 13).
    this.stunnedUntilTick = 0;
    this.pendingStun = null;
    this.stunFacing = null;
    this.woundLaunchTick = null;
    this.resetOnStunEnd = false;
    this.breakTick = Number.NEGATIVE_INFINITY;
    this.clearSpecial();
    // And rebuilds the tornado: none above half HP, a fresh one at its spawn tile at or below it.
    this.tornado.despawn(ctx);
    this.tornado.clear();
    this.tornado.spawnIfDue(hp, ctx, this.seed);
    // And the pathfinder, with its debris count: a fresh one at the enrage, as for an enraged start.
    this.pathfinder.despawn(ctx);
    this.pathfinder.clear();
    this.enrageTick = null;
    this.enrageRoarTick = null;
    if (this.enraged) {
      this.startEnrage(ctx, 0);
      this.pathfinder.spawnIfDue(this.blockers, ctx);
    }
    leviathan.combat.nextActionTick = ctx.tick + 1;
  }

  getNpcDamageSourceLabel(): string {
    return ORB_DAMAGE_SOURCE;
  }

  getEngineRules(): EncounterEngineRules {
    return {
      // "Your melee attacks can't reach the lure!" (main page, Fight overview).
      validateAttack: (attackKind, targetId) =>
        targetId === LEVIATHAN_ID && attackKind.startsWith('melee_') ? false : null,
      // Ranged started inside the pathfinder's area or at the wound never misses, and takes the larger minimum.
      playerAttackAlwaysAccurate: (attack, ctx) => this.rangedMinimumPercent(attack, ctx) > 0,
      playerMinimumHit: (maxHit, ctx, attack) =>
        attack === undefined ? 0 : Math.floor((maxHit * this.rangedMinimumPercent(attack, ctx)) / 100),
      resolveTargetHitDamage: ({ target, style, damage, launchTick }, ctx) => {
        if (target.id !== LEVIATHAN_ID) return { kind: 'damage', damage, blockStatDrains: false };
        // Magic started inside the pathfinder's area deals "doubled damage" (S, Enrage phase), after its accuracy
        // roll as on the wound; the wound's doubling does not stack on it.
        const areaDoubled = style === 'magic' && launchTick !== undefined && this.areaMagicLaunches.has(launchTick);
        // A typeless hit (a recoil) is no attack, though one queued on the wound attack's tick shares its launch tick.
        if (style !== 'typeless' && launchTick !== undefined && this.woundLaunchTick === launchTick) {
          // The wound skips the cap; magic "will deal double damage" after its accuracy roll (Strategies,
          // Fight overview). Ranged's minimum is `playerMinimumHit`'s, set at launch.
          this.breakStun(target, ctx.tick);
          return { kind: 'damage', damage: style === 'magic' ? damage * 2 : damage, blockStatDrains: true };
        }
        const doubled = areaDoubled ? damage * 2 : damage;
        const dealt =
          ctx.tick < this.stunAt(ctx.tick).until
            ? Math.min(doubled, LEVIATHAN_STUNNED_HIT_CAP)
            : reduceSpecialDamage(this.special, ctx.tick, doubled);
        this.damageSinceReset += dealt;
        return { kind: 'damage', damage: dealt, blockStatDrains: true };
      },
      // Enraged orbs (never a bite) pierce the protection prayer outside the pathfinder's area (`orbPiercesPrayer`),
      // letting a share of the hit through (`PATHFINDER_OUTSIDE_PRAYER_SHARE`, fitted).
      // Recorded (P1, P2): a magic or ranged orb that hurts the player sounds its impact; a blocked one does not.
      onPlayerDamageTaken: (info) => {
        if (info.sourceKind === 'combat' && info.sourceNpcTypeId === LEVIATHAN_NPC_ID && info.effectiveDamage > 0) {
          if (info.attackType === 'magic') this.orbImpacts.push('magicImpact');
          if (info.attackType === 'range') this.orbImpacts.push('rangedImpact');
        }
        return null;
      },
      npcHitProtectionOverride: ({ attackerId, style, launchTick }, ctx) =>
        attackerId === LEVIATHAN_ID && style !== 'melee' && orbPiercesPrayer(launchTick, ctx)
          ? { type: 'reduce', value: PATHFINDER_OUTSIDE_PRAYER_SHARE }
          : null,
    };
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackContext): void {
    // A thrall's hit is credited to the player, but it neither hits the wound nor casts (Policy).
    if (info.targetId !== LEVIATHAN_ID || info.via === 'thrall') return;
    const leviathan = ctx.world.getNpc(LEVIATHAN_ID);
    const player = ctx.world.getPlayer();
    if (!leviathan?.alive || !player) return;
    this.endStunAtEnrageHp(leviathan, info.tick);
    // A stun whose spell has landed holds from its landing, though its turn has not come round yet.
    if (this.pendingStun && info.tick >= this.pendingStun.landTick) this.applyStun(leviathan, ctx);
    if (info.attackType === 'magic') this.recordAreaMagic(info.tick, player.position, ctx);
    if (info.tick < this.stunnedUntilTick) {
      // During the stun, a second shadow spell does nothing more; an attack from behind hits the wound.
      if (this.hitsWound(info.tick, player.position)) this.woundLaunchTick = info.tick;
      return;
    }
    // Policy: a shadow spell during a special, through its end clip, does nothing.
    if (this.special && info.tick <= this.special.endTick) return;
    // At or below 540 HP it cannot be stunned, enrage roar or not (Crecket, in game).
    if (this.enraged || leviathan.vitals.hp <= ENRAGE_HP) return;
    if (info.spellId === undefined || !SHADOW_SPELLS.has(info.spellId)) return;
    // One stun at a time: a second shadow spell while the first is in flight does nothing more.
    if (this.pendingStun !== null) return;
    // The stun "will always succeed" (main page), and takes hold `LEVIATHAN_STUN_DELAY_TICKS` after the cast, with
    // its chat. The wound attacks went out 8 ticks after the stun in R2 (1531 → 1539, 1593 → 1601).
    const [px, py] = player.position;
    this.pendingStun = {
      landTick: info.tick + LEVIATHAN_STUN_DELAY_TICKS,
      facing: [px - LEVIATHAN_CENTER[0], py - LEVIATHAN_CENTER[1]],
    };
    // "Stunning the Leviathan resets the player's attack delay" (Wiki, The Leviathan/Strategies rev 15416382,
    // Awakened mode): the next attack may launch on the tick after the cast. Only a stun that takes hold resets;
    // the ignored casts returned above.
    ctx.resetPlayerAttackDelay();
  }

  onPlayerAttackResolved(
    info: EncounterPlayerAttackInfo,
    ctx: Pick<EncounterPlayerAttackContext, 'world' | 'tickEvents'>,
  ): void {
    // `resolveTargetHitDamage` sees only the player's own hits; a thrall's damage "counts as damage dealt by the
    // player that summoned it" (/w/Thrall), so it counts toward the 25% reset here.
    if (info.targetId !== LEVIATHAN_ID) return;
    // Recorded (P1): its hit sound on its centre once on every tick it took a hit, zeros too (86 of 86 ticks).
    if (this.lastHitSoundTick !== info.tick) {
      this.lastHitSoundTick = info.tick;
      emitLeviathanAudio(ctx.tickEvents, 'bossHit', LEVIATHAN_CENTER);
    }
    if (info.via === 'thrall') this.damageSinceReset += info.effectiveDamage;
    const leviathan = ctx.world.getNpc(LEVIATHAN_ID);
    if (leviathan?.alive) this.endStunAtEnrageHp(leviathan, info.tick);
  }

  /**
   * At or below 540 HP every stun effect is gone (Crecket, in game): a stun, one in flight and a pending wound all
   * end at once, and a stunned Leviathan takes its next action, the enrage roar, without waiting the stun out.
   */
  private endStunAtEnrageHp(leviathan: NpcActor, tick: number): void {
    if (this.enraged || leviathan.vitals.hp > ENRAGE_HP) return;
    this.pendingStun = null;
    this.woundLaunchTick = null;
    this.resetOnStunEnd = false;
    if (tick >= this.stunnedUntilTick) return;
    this.stunnedUntilTick = tick;
    this.stunFacing = null;
    leviathan.combat.nextActionTick = tick;
  }

  /** The stun taking hold as its spell lands: the volley pauses where it is, for `LEVIATHAN_STUN_TICKS`. */
  private applyStun(leviathan: NpcActor, ctx: Pick<EncounterContext, 'tickEvents'>): void {
    const stun = this.pendingStun;
    this.pendingStun = null;
    if (!stun) return;
    const tick = stun.landTick;
    this.stunStartTick = tick;
    this.stunnedUntilTick = tick + 1 + LEVIATHAN_STUN_TICKS;
    leviathan.combat.nextActionTick = Math.max(leviathan.combat.nextActionTick, tick + 1) + LEVIATHAN_STUN_TICKS;
    leviathan.combat.attackSpeed = LEVIATHAN_STUN_TICKS;
    this.stunFacing = stun.facing;
    this.woundLaunchTick = null;
    // "Stun and have done 25% of The Leviathan's health in damage" (Strategies, Fight overview). Counting
    // from the last reset, and resetting as the stun ends, is Policy (open question 6).
    this.resetOnStunEnd = this.damageSinceReset >= LEVIATHAN_RESET_DAMAGE;
    this.followUp = null;
    pose(ctx, 'stunIdle', { graphics: [flash(LEVIATHAN_SPOTANIMS.stunImpact)] });
    // Recorded: R1 and R2's chat on each stun.
    message(ctx, 'Your spell stuns the Leviathan!');
  }

  /**
   * Records a magic launch on it from inside the pathfinder's area, dropping launches too old for any hit still in
   * flight to name them.
   */
  private recordAreaMagic(tick: number, from: Coordinate, ctx: Pick<EncounterPlayerAttackContext, 'world'>): void {
    for (const launch of this.areaMagicLaunches) {
      if (launch < tick - AREA_MAGIC_RECORD_TICKS) this.areaMagicLaunches.delete(launch);
    }
    if (isInLivePathfinderArea(ctx.world, from)) this.areaMagicLaunches.add(tick);
  }

  /** Whether an attack started on `tick` from `from` hits the wound: the first one from behind during the stun. */
  private hitsWound(tick: number, from: Coordinate): boolean {
    const { until, facing } = this.stunAt(tick);
    return tick < until && this.woundLaunchTick === null && facing !== null && isBehind(facing, from);
  }

  /** The stun as it stands on `tick`, counting a spell that has landed before its turn has taken it up. */
  private stunAt(tick: number): { until: number; facing: Coordinate | null } {
    const pending = this.pendingStun;
    if (pending && tick >= pending.landTick) {
      return { until: pending.landTick + 1 + LEVIATHAN_STUN_TICKS, facing: pending.facing };
    }
    return { until: this.stunnedUntilTick, facing: this.stunFacing };
  }

  /**
   * The minimum, as a percentage of the max hit, of a ranged attack on it started now: 20% inside the pathfinder's
   * area, 65% at the wound, the larger when both apply, and 0 otherwise. Either way it never misses.
   */
  private rangedMinimumPercent(
    { style, targetId }: EncounterPlayerAttackRef,
    { tick, player, world }: EncounterEngineContext,
  ): number {
    if (targetId !== LEVIATHAN_ID || style !== 'range') return 0;
    // The plan reads `hitsWound` before `onPlayerAttackStarted` sets `woundLaunchTick` for this attack: keep that order.
    return Math.max(
      isInLivePathfinderArea(world, player.position) ? PATHFINDER_RANGED_MINIMUM_PERCENT : 0,
      this.hitsWound(tick, player.position) ? LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT : 0,
    );
  }

  /**
   * A wound hit: it "will break out of its stun" and uses a special attack (Strategies, Fight overview), and
   * the volleys reset to resume after the special.
   */
  private breakStun(leviathan: NpcActor, tick: number): void {
    this.stunnedUntilTick = Math.min(this.stunnedUntilTick, tick);
    this.breakTick = tick;
    this.followUp = null;
    const kind = this.upcomingSpecial();
    this.lastSpecial = kind;
    this.telegraphed = false;
    this.clearSpecial();
    this.special = startSpecial(kind, tick);
    this.resetVolleys(leviathan, tick, this.special.nextVolleyTick - tick);
  }

  /**
   * Restarts the volleys at `LEVIATHAN_RESET_STEP` (Fitted from R2), the next volley `delayTicks` later:
   * after a wound, the special's gap; after the 25% reset, `LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS` (Policy).
   */
  private resetVolleys(leviathan: NpcActor, tick: number, delayTicks = LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS): void {
    this.nextStep = LEVIATHAN_RESET_STEP;
    this.phase = { kind: 'waiting' };
    this.damageSinceReset = 0;
    this.resetOnStunEnd = false;
    this.woundLaunchTick = null;
    this.schedule(leviathan, tick, delayTicks);
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== LEVIATHAN_ID) return;
    // Recorded (P1 7162): its death sound on its centre, on the kill tick.
    emitLeviathanAudio(ctx.tickEvents, 'death', LEVIATHAN_CENTER);
    this.phase = { kind: 'waiting' };
    this.followUp = null;
    // Nothing lands after he dies: the pending chip and every falling rock are dropped.
    this.debris = [];
    this.chipTick = Number.NEGATIVE_INFINITY;
    // Nor do the pending spits and blast, nor the beam and the orbs; the tornado goes (Policy, open question 12).
    this.clearSpecial();
    this.tornado.despawn(ctx);
    // The pathfinder goes too (R1: it despawned on the death tick).
    this.pathfinder.despawn(ctx);
    this.crumbleTick = defeat.tick + RUBBLE_CRUMBLE_DELAY_TICKS;
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: defeat.tick + RUBBLE_CRUMBLE_DELAY_TICKS,
      primaryActorId: LEVIATHAN_ID,
      completionActorIds: [LEVIATHAN_ID],
    };
  }

  /** Every rock crumbles (graphic 2474) and leaves the arena open, as after the kill in P1. */
  private crumbleRubble(ctx: EncounterContext): void {
    if (this.blockers.size === 0) return;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: [...this.blockers].map((tile) => ({
        spotAnimId: LEVIATHAN_SPOTANIMS.rubbleCrumble,
        target: { kind: 'tile' as const, position: tile.split(',').map(Number) as Coordinate },
        delayCycles: 0,
        height: 0,
      })),
    });
    this.blockers = new Set();
    setArenaConfig(buildArena(this.blockers), getArenaAllowUnboundedFallback());
  }

  /** The tornado's and the pathfinder's steps; the Leviathan never moves. */
  moveNpc(actor: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    if (actor.id === TORNADO_ID) return this.tornado.move(actor, ctx);
    if (actor.id === PATHFINDER_ID) return this.pathfinder.move(actor, ctx);
    return [];
  }

  /**
   * The enrage begins: the continual debris counts from here, and the pathfinder is due `spawnDelayTicks` later,
   * `PATHFINDER_SPAWN_DELAY_TICKS` after the enrage roar (Recorded, R1). The caller spawns it once due.
   */
  private startEnrage(
    ctx: Pick<EncounterContext, 'tick'> & Partial<Pick<EncounterContext, 'tickEvents'>>,
    spawnDelayTicks: number,
    roarTick: number = ctx.tick,
  ): void {
    this.enraged = true;
    // A shadow spell still in flight lands on an enraged boss: no stun.
    this.pendingStun = null;
    this.enrageTick = roarTick;
    this.pathfinder.schedule(ctx.tick + spawnDelayTicks);
    // An enraged start or phase change spawns it at once, with no arrival.
    if (spawnDelayTicks === 0 || !ctx.tickEvents || roarTick !== ctx.tick) return;
    this.emitArrival(ctx.tickEvents);
  }

  /** The pathfinder's arrival graphics, with the enrage roar's debris. */
  private emitArrival(tickEvents: EncounterContext['tickEvents']): void {
    // Its arrival on the corner it is due on, as the blockers stand now (`pathfinderArrivalTiles`).
    const centre = pathfinderSpawnCentre(this.blockers);
    // Recorded (P1 7130, P2): the rumble with the arrival.
    emitLeviathanAudio(tickEvents, 'enrageArrival');
    emitEncounterVisual(tickEvents, {
      animations: [],
      projectiles: [],
      graphics: PATHFINDER_ARRIVAL_DELAYS_CYCLES.flatMap((delayCycles) =>
        pathfinderArrivalTiles(centre).map((position) => ({
          spotAnimId: LEVIATHAN_SPOTANIMS.pathfinderArrival,
          target: { kind: 'tile' as const, position },
          delayCycles,
          height: 0,
        })),
      ),
    });
  }

  /**
   * At or below 540 HP during a special, the special ends at once and the enrage begins on that tick. Recorded for a
   * wound (R1 relative 132, P1 7129, P2 2852): its special's effects never come, and the pathfinder is up 4 ticks later.
   * That a hit during a special ends it the same way is Policy (open question 11).
   */
  private enrageDuringSpecial(ctx: EncounterContext): void {
    const leviathan = ctx.world.getNpc(LEVIATHAN_ID);
    const special = this.special;
    if (this.enraged || !leviathan?.alive || leviathan.vitals.hp > ENRAGE_HP) return;
    if (!special || ctx.tick > special.endTick) return;
    this.clearSpecial();
    if (ctx.tick === this.breakTick) {
      // Recorded (R1, P1 and P2): the wound's clip plays on its tick; the debris and arrival graphics come a tick
      // later with the throw end, and in P1 and P2 the roar clip and chip a tick after that.
      this.enrageRoarTick = ctx.tick + 1;
      this.startEnrage(ctx, PATHFINDER_SPAWN_DELAY_TICKS, this.enrageRoarTick);
      leviathan.combat.nextActionTick = this.enrageRoarTick;
      return;
    }
    this.startEnrage(ctx, PATHFINDER_SPAWN_DELAY_TICKS);
    // The debris centres on the player's tile as the tick began, as for a roar on the boss's own turn.
    const tickStartTile = ctx.world.getPlayer()?.history.get(ctx.tick - 1) ?? ctx.playerPos;
    this.enrageRoar(leviathan, ctx, tickStartTile);
  }

  /**
   * The enrage roar, with the cry on its roar clip (Recorded: P1 7131, P2 2854), which comes a tick later when a
   * throw ends this tick.
   */
  private enrageRoar(actor: NpcActor, ctx: EncounterContext, playerTile?: Coordinate): EncounterTickResult {
    const result = this.roar(actor, ctx, ENRAGE_FIRST_ORB_DELAY_TICKS, playerTile);
    this.enrageCryTick = this.followUp?.clipId === 'roar' ? this.followUp.tick : ctx.tick;
    return result;
  }

  /**
   * Where it faces this tick, as an OSRS angle. Recorded (R1 and R2, every tick it interacted with the player): it
   * faces the player's tile; stunned, it holds the direction it faced at the stun; during a Lightning Barrage it
   * locks on the player's tile as its spin starts, holds that until the beam shows, then turns with the beam.
   */
  private facing(ctx: EncounterContext): number {
    const special = this.special;
    const offset = special?.kind === 'lightning' ? ctx.tick - special.woundTick : null;
    if (offset !== null && offset >= LIGHTNING_SPIN_FACING_OFFSET && offset <= LIGHTNING_LAST_BEAM_OFFSET) {
      if (offset === LIGHTNING_SPIN_FACING_OFFSET || this.spinFacing === null)
        this.spinFacing = bearingTo(ctx.playerPos);
      return osrsAngle(this.beamBearing ?? this.spinFacing);
    }
    if (ctx.tick < this.stunnedUntilTick && this.stunFacing !== null) {
      return osrsAngle(bearingTo([LEVIATHAN_CENTER[0] + this.stunFacing[0], LEVIATHAN_CENTER[1] + this.stunFacing[1]]));
    }
    return osrsAngle(bearingTo(ctx.playerPos));
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const player = ctx.world.getPlayer();
    if (actor.id !== LEVIATHAN_ID || !actor.alive) return { environmentalDamages: [] };
    // Before the enrage below, so one hit from above half HP to under 540 brings both, the tornado first.
    this.tornado.spawnIfDue(actor.vitals.hp, ctx, this.seed);
    // A run started enraged has no enrage roar: the enrage begins on its first turn, with the pathfinder at once
    // (Policy, open question 11).
    if (this.enraged && this.enrageTick === null) this.startEnrage(ctx, 0);
    if (this.pathfinder.spawnIfDue(this.blockers, ctx)) message(ctx, PATHFINDER_MESSAGE);
    if (!player?.alive) return { environmentalDamages: [] };
    this.endStunAtEnrageHp(actor, ctx.tick);
    if (this.pendingStun && ctx.tick >= this.pendingStun.landTick) this.applyStun(actor, ctx);
    // The renderer turns the primary NPC from `facing` as well as `actionFacing`: keep the two in step.
    actor.actionFacing = this.facing(ctx);
    actor.facing = actor.actionFacing;
    this.dropEnrageDebris(ctx);
    this.playSpecial(ctx);
    if (this.resetOnStunEnd && ctx.tick >= this.stunnedUntilTick) this.resetVolleys(actor, ctx.tick);
    if (ctx.tick < this.stunnedUntilTick || ctx.tick < actor.combat.nextActionTick) return { environmentalDamages: [] };
    // A wound attack in flight holds it until the hit lands, past the stun's end (`LEVIATHAN_WOUND_HOLD_MAX_TICKS`).
    if (this.woundLaunchTick !== null && ctx.tick <= this.woundLaunchTick + LEVIATHAN_WOUND_HOLD_MAX_TICKS) {
      return { environmentalDamages: [] };
    }

    if (this.enrageRoarTick !== null && ctx.tick >= this.enrageRoarTick) {
      this.enrageRoarTick = null;
      this.followUp = { tick: ctx.tick, clipId: 'projectileEnd' };
      this.emitArrival(ctx.tickEvents);
      return this.enrageRoar(actor, ctx);
    }
    if (!this.enraged && actor.vitals.hp <= ENRAGE_HP) {
      // "The boss roars, drops one set of debris" (Strategies, Enrage phase). The first enraged orb follows
      // `ENRAGE_FIRST_ORB_DELAY_TICKS` later (Recorded, R1).
      this.startEnrage(ctx, PATHFINDER_SPAWN_DELAY_TICKS);
      return this.enrageRoar(actor, ctx);
    }

    // Recorded: the next volley starts 5 ticks after the debris, 6 after a 1-tick step.
    if (this.phase.kind === 'roar') {
      const delay = LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS + (this.phase.intervalTicks === 1 ? 1 : 0);
      return this.roar(actor, ctx, delay);
    }
    if (this.phase.kind === 'waiting') {
      const first = this.enraged ? ENRAGE_STEP : LEVIATHAN_VOLLEY_STEPS[this.nextStep];
      this.phase = { kind: 'volley', step: this.nextStep, orbsLeft: first.orbs };
    }
    const phase = this.phase;
    const step = this.enraged ? ENRAGE_STEP : LEVIATHAN_VOLLEY_STEPS[phase.step];
    this.schedule(actor, ctx.tick, step.intervalTicks);

    // It "can also bite players in the tiles right next to the pool"; "this is rarely used since it interrupts the
    // volley sequence" (Strategies). A bite replaces the orb due, now and then (`LEVIATHAN_BITE_CHANCE`), and does not
    // count toward the volley's orbs (open question 8).
    if (isBiteTile(player.position) && this.random() < LEVIATHAN_BITE_CHANCE) return this.bite(actor, ctx);

    const style = step.styles[Math.floor(this.random() * step.styles.length)] ?? 'range';
    const attack = resolveAttackRequest({
      attacker: actor,
      target: player,
      random: this.random,
      plan: { ...ORB_PLANS[style], impactDelayTicks: step.hitDelayTicks },
    });
    if (!attack) throw new TypeError('Missing Leviathan formula stats');
    actor.combat.attackStyle = style;
    actor.combat.lastAttackTick = ctx.tick;
    // Back-to-back orbs hold the loop; any other orb plays the two-tick single form (constants.ts).
    const looping = this.lastOrbTick === ctx.tick - 1;
    this.lastOrbTick = ctx.tick;
    this.followUp = { tick: ctx.tick + 1, clipId: looping ? 'projectileEnd' : 'projectileSingle' };
    pose(ctx, looping ? 'projectileLoop' : 'projectileStart', {
      graphics: [flash((looping ? LOOP_LAUNCH_SPOT_ANIM : LAUNCH_SPOT_ANIM)[style])],
      projectiles: [
        {
          spotAnimId: ORB_SPOT_ANIM[style],
          sourcePosition: tileCentre(launchTile(LEVIATHAN_CENTER, player.position, 'straight')),
          target: actorVisualTarget(player),
          startDelayCycles: LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES,
          endDelayCycles: LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES + step.flightCycles,
          ...LEVIATHAN_ORB_PROJECTILE,
        },
      ],
    });

    emitLeviathanAudio(ctx.tickEvents, ORB_LAUNCH_CUE[style]);
    this.countVolleyOrb(phase, step);
    return { environmentalDamages: [], npcAttacks: [attack] };
  }

  /** Ends the volley after its last orb: the roar follows one interval later. Enraged, it never ends. */
  private countVolleyOrb(phase: Extract<Phase, { kind: 'volley' }>, step: LeviathanVolleyStep): void {
    if (this.enraged) return;
    phase.orbsLeft--;
    if (phase.orbsLeft > 0) return;
    this.nextStep = Math.min(phase.step + 1, LEVIATHAN_VOLLEY_STEPS.length - 1);
    this.phase = { kind: 'roar', intervalTicks: step.intervalTicks };
  }

  /**
   * The special's clips due this tick, and the Smoke Blast's spit: aimed at the player's tile as the tick
   * begins (R2: the server tile of the tick before), landing 2 ticks later. The volleys wait for the
   * special, as the wound scheduled the next one after it.
   */
  private playSpecial(ctx: EncounterContext): void {
    const special = this.special;
    if (!special || ctx.tick > special.endTick) return;
    const clips = specialClipsAt(special, ctx.tick);
    const spitting = special.kind === 'smoke' && isSpitTick(special.woundTick, ctx.tick);
    if (clips.length === 0 && !spitting) return;
    const tile: Coordinate = [...ctx.playerPos];
    // Recorded: the landing graphic shows only for the first spit at a tile (`LEVIATHAN_SMOKE`).
    const first = !this.blockers.has(key(tile)) && !this.spits.some((spit) => key(spit.tile) === key(tile));
    if (spitting) {
      this.spits.push({ tile, landTick: ctx.tick + SMOKE_SPIT_FLIGHT_TICKS, first });
      emitLeviathanAudio(ctx.tickEvents, 'spit');
    }
    for (const { clipId } of clips) {
      const cue = SPECIAL_CLIP_CUES[clipId];
      if (cue) emitLeviathanAudio(ctx.tickEvents, cue);
    }
    if (special.kind === 'smoke' && ctx.tick === special.woundTick + SMOKE_BLAST_OFFSET) {
      emitLeviathanAudio(ctx.tickEvents, 'explosion');
    }
    emitEncounterVisual(ctx.tickEvents, {
      animations: clips.map(({ clipId }) => ({ actorId: LEVIATHAN_ID, clipId, delayCycles: 0 })),
      projectiles: spitting
        ? [
            {
              spotAnimId: LEVIATHAN_SPOTANIMS.smokeSpit,
              sourcePosition: tileCentre(launchTile(LEVIATHAN_CENTER, tile, 'diagonal')),
              target: { kind: 'tile', position: tile },
              startDelayCycles: 0,
              endDelayCycles: SMOKE_SPIT_FLIGHT_CYCLES,
              ...SMOKE_SPIT_PROJECTILE,
            },
          ]
        : [],
      graphics: [
        ...clips.flatMap(({ spotAnimId }) =>
          spotAnimId === undefined ? [] : [flash(spotAnimId, LEVIATHAN_SMOKE_RING_HEIGHT)],
        ),
        // The blast's wave across the floor, which rubble shields (`smokeWaveGraphics`).
        ...(special.kind === 'smoke' && ctx.tick === special.woundTick + SMOKE_BLAST_OFFSET
          ? smokeWaveGraphics(this.blockers).map(({ spotAnimId, tile: position, delayCycles }) => ({
              spotAnimId,
              target: { kind: 'tile' as const, position },
              delayCycles,
              height: 0,
            }))
          : []),
        ...(spitting && first
          ? [
              {
                spotAnimId: LEVIATHAN_SPOTANIMS.smokeSpitLanding,
                target: { kind: 'tile' as const, position: tile },
                delayCycles: SMOKE_SPIT_FLIGHT_CYCLES,
                height: 0,
              },
            ]
          : []),
      ],
    });
  }

  private schedule(actor: NpcActor, tick: number, intervalTicks: number): void {
    actor.combat.nextActionTick = tick + intervalTicks;
    actor.combat.attackSpeed = intervalTicks;
  }

  private bite(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const player = ctx.world.getPlayer();
    if (!player) return { environmentalDamages: [] };
    const attack = resolveAttackRequest({
      attacker: actor,
      target: player,
      random: this.random,
      // No warning animation and blocked by Protect from Melee (Strategies, Fight overview).
      plan: { ...ORB_PLANS.melee, prayerCheckAt: 'launch', impactDelayTicks: LEVIATHAN_BITE_HIT_DELAY_TICKS },
    });
    if (!attack) throw new TypeError('Missing Leviathan formula stats');
    actor.combat.attackStyle = 'melee';
    actor.combat.lastAttackTick = ctx.tick;
    this.followUp = null;
    this.schedule(actor, ctx.tick, LEVIATHAN_BITE_RECOVERY_TICKS);
    pose(ctx, 'bite');
    flickTails(ctx, 'bite');
    return { environmentalDamages: [], npcAttacks: [attack] };
  }

  /**
   * The roar after a volley, or the enrage roar: chip damage and a round of boulders centred on `playerTile`, one
   * set landing as blockers, and the next volley `nextVolleyDelayTicks` later.
   */
  /** The special the next wound starts: the run's first, then the other one in turn. */
  private upcomingSpecial(): LeviathanSpecial {
    return nextSpecial(this.lastSpecial, firstSpecial(mulberry32(this.seed ^ FIRST_SPECIAL_SALT)));
  }

  private roar(
    actor: NpcActor,
    ctx: EncounterContext,
    nextVolleyDelayTicks: number,
    playerTile: Coordinate = ctx.playerPos,
  ): EncounterTickResult {
    this.phase = { kind: 'waiting' };
    this.schedule(actor, ctx.tick, nextVolleyDelayTicks);
    // A loop that ends this tick still plays its end; the roar clip then follows on the next tick.
    const trailing = this.followUp?.tick === ctx.tick ? this.followUp : null;
    this.followUp = trailing ? { tick: ctx.tick + 1, clipId: 'roar' } : null;
    this.chipTick = ctx.tick + LEVIATHAN_ROAR_CHIP_DELAY_TICKS;
    const telegraph = this.telegraphed ? undefined : this.upcomingSpecial();
    this.telegraphed = true;
    pose(ctx, trailing?.clipId ?? 'roar', { graphics: this.dropDebris(ctx, playerTile, telegraph) });
    return { environmentalDamages: [] };
  }

  /**
   * The enrage's continual debris: a roar's set, with no clip and no chip, 8 ticks after the enrage roar and then
   * every 10 (S: debris "will continually drop from above, including the permanent blocker debris"). Recorded in
   * three enrages (`isEnrageDebrisTick`).
   */
  private dropEnrageDebris(ctx: EncounterContext): void {
    if (this.enrageTick === null || !isEnrageDebrisTick(ctx.tick - this.enrageTick)) return;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: this.dropDebris(ctx, ctx.playerPos),
    });
  }

  /**
   * A set of debris: the random rocks (`scatterRocks`) and the "+" of permanent blockers on the player, returning their graphics. A
   * roar's set also leaves two more blockers that show the next special (`telegraph`): north and south of the pool
   * for a Smoke Blast, east and west for a Lightning Barrage.
   */
  private dropDebris(ctx: EncounterContext, [px, py]: Coordinate, telegraph?: LeviathanSpecial) {
    // Awakened: the blocker on the player's tile becomes five, in a "+" (Strategies, Awakened mode).
    const plus: Coordinate[] = [
      [px, py],
      [px + 1, py],
      [px - 1, py],
      [px, py + 1],
      [px, py - 1],
    ];
    const platform = platformTiles();
    const permanent = plus.filter((tile) => platform.has(key(tile)) && !this.blockers.has(key(tile)));
    if (telegraph) {
      for (const side of TELEGRAPH_SIDES[telegraph]) {
        const open = [...platform]
          .filter((tile) => !this.blockers.has(tile) && !permanent.some((p) => key(p) === tile))
          .map((tile) => tile.split(',').map(Number) as unknown as Coordinate)
          .filter(side);
        if (open.length === 0) continue;
        permanent.push(open[Math.floor(this.debrisRandom() * open.length)]);
      }
    }
    const open = [...platform].filter((tile) => !this.blockers.has(tile) && !permanent.some((p) => key(p) === tile));
    const scattered = scatterRocks(
      open.map((tile) => tile.split(',').map(Number) as unknown as Coordinate),
      this.debrisRandom,
    );
    const rocks = [
      ...permanent.map((tile) => ({ tile, stays: true })),
      ...scattered.map((tile) => ({ tile, stays: false })),
    ].map(({ tile, stays }, index) => ({
      tile,
      stays,
      // Recorded: rocks that stay fall as any of FALLING_STAY 2477-2480 (all five recordings), shattering ones as 2475/2476.
      spotAnimId: stays
        ? STAY_ROCKS[index % STAY_ROCKS.length]
        : index % 2 === 0
          ? LEVIATHAN_SPOTANIMS.rockBreak
          : LEVIATHAN_SPOTANIMS.rockBreakAlt,
      // Every recorded stays rock fell at 50 cycles; Policy: the scattered ones spread the 20/50/80 in turn.
      delayCycles: stays
        ? LEVIATHAN_STAY_ROCK_DELAY_CYCLES
        : LEVIATHAN_ROCK_DELAY_CYCLES[index % LEVIATHAN_ROCK_DELAY_CYCLES.length],
    }));
    for (const { tile, stays, delayCycles } of rocks) {
      this.debris.push({
        tile,
        thrownTick: ctx.tick,
        landTick: ctx.tick + debrisFallTicks(delayCycles),
        permanent: stays,
      });
    }
    return rocks.map(({ tile, spotAnimId, delayCycles }) => ({
      spotAnimId,
      target: { kind: 'tile' as const, position: tile },
      delayCycles,
      height: 0,
    }));
  }

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    const damages: EnvironmentalDamage[] =
      ctx.tick === this.chipTick
        ? [{ source: 'Leviathan roar', attackType: 'typeless', baseDamage: [0, LEVIATHAN_ROAR_MAX_HIT] }]
        : [];
    const player = key(ctx.playerPos);
    let blockersChanged = false;
    const landing = this.debris.filter(({ landTick }) => landTick === ctx.tick);
    if (landing.length > 0) {
      this.debris = this.debris.filter(({ landTick }) => landTick > ctx.tick);
      for (const { tile, permanent } of landing) {
        // Recorded (P1): every rock sounds on its tile as it lands (106 of 106 before the kill).
        emitLeviathanAudio(ctx.tickEvents, 'rockLanding', tile);
        if (!permanent) continue;
        this.blockers.add(key(tile));
        blockersChanged = true;
      }
      // Moving one tile away avoids it (Strategies, Fight overview); there is no prayer for it.
      if (landing.some(({ tile }) => key(tile) === player)) {
        damages.push({ source: 'Falling debris', attackType: 'typeless', baseDamage: [0, LEVIATHAN_BOULDER_MAX_HIT] });
      }
    }
    const spits = this.spits.filter(({ landTick }) => landTick === ctx.tick);
    if (spits.length > 0) {
      this.spits = this.spits.filter(({ landTick }) => landTick > ctx.tick);
      for (const { tile, first } of spits) {
        // Recorded (P1): the first spit at a tile sounds as it lands (31 of 31), a later one there does not (0 of 19).
        if (first) emitLeviathanAudio(ctx.tickEvents, 'rockLanding', tile);
        // Recorded: each spit leaves rubble where none is (`LEVIATHAN_SMOKE`).
        if (!this.blockers.has(key(tile))) blockersChanged = true;
        this.blockers.add(key(tile));
      }
      // Policy: a spit hits as a falling boulder does; the Wiki gives no spit damage.
      if (spits.some(({ tile }) => key(tile) === player)) {
        damages.push({
          source: 'Smoke Blast debris',
          attackType: 'typeless',
          baseDamage: [0, LEVIATHAN_BOULDER_MAX_HIT],
        });
      }
    }
    if (blockersChanged) {
      const arena = buildArena(this.blockers);
      setArenaConfig(arena, getArenaAllowUnboundedFallback());
      // Rubble that lands on the player pushes them a tile south-west, on its landing tick. Recorded: R3's roar rock on
      // (28, 35) moved the player to (27, 34) (184) and its spit on (28, 34) to (27, 33) (205); R7's spit on (39, 45),
      // north-east of the pool, to (38, 44) (2026-12-01, tick 113), towards it. Policy: the nearest open tile when the
      // south-west one is closed (open question 4).
      if (this.blockers.has(player)) {
        const [px, py] = ctx.playerPos;
        const southWest: Coordinate = [px - 1, py - 1];
        const free = arena.walkableTiles?.has(key(southWest))
          ? southWest
          : nearestOpenTile(ctx.playerPos, arena.walkableTiles);
        // The stumble starts with the push (R3: animation 1114, the hit and the push all on 205).
        if (free) ctx.forceMovePlayer(free, { sequenceId: LEVIATHAN_PLAYER_PUSH_SEQ, stumble: true });
      }
    }
    const special = this.special;
    if (
      special?.kind === 'smoke' &&
      ctx.tick === special.woundTick + SMOKE_BLAST_OFFSET &&
      !blastIsBlocked(ctx.playerPos, this.blockers)
    ) {
      damages.push({ source: 'Smoke Blast', attackType: 'typeless', baseDamage: [0, SMOKE_BLAST_MAX_HIT] });
    }
    const tornadoHit = this.tornado.resolveHit(ctx.tick, ctx.world.getNpc(TORNADO_ID));
    // Recorded (R2 tick 1611): graphic 2507 on the player with the tornado's hit.
    if (tornadoHit.length > 0) {
      emitEncounterVisual(ctx.tickEvents, {
        animations: [],
        projectiles: [],
        graphics: [
          {
            spotAnimId: LEVIATHAN_SPOTANIMS.tornadoHit,
            target: { kind: 'attached', actorId: 'player' },
            delayCycles: 0,
            height: 0,
          },
        ],
      });
    }
    damages.push(...this.landOrbs(ctx), ...this.playBeam(ctx), ...tornadoHit);
    return damages;
  }

  /**
   * The Lightning Barrage's orbs landing this tick: graphic 2504 on each tile, and a hit on a player who stood on
   * one as the tick began (R2's one orb hit). Typeless, so no prayer blocks it (Policy).
   */
  private landOrbs(ctx: EncounterContext): EnvironmentalDamage[] {
    const landing = this.orbs.filter(({ landTick }) => landTick === ctx.tick);
    if (landing.length === 0) return [];
    this.orbs = this.orbs.filter(({ landTick }) => landTick > ctx.tick);
    // Recorded (P1): a sound on each orb's tile as it lands (305 of 305).
    for (const { tile } of landing) emitLeviathanAudio(ctx.tickEvents, 'orbLanding', tile);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: landing.map(({ tile }) => ({
        spotAnimId: LEVIATHAN_SPOTANIMS.lightningOrbLanding,
        target: { kind: 'tile' as const, position: tile },
        delayCycles: 0,
        height: 0,
      })),
    });
    const player = key(ctx.playerPos);
    if (!landing.some(({ tile }) => key(tile) === player)) return [];
    return [{ source: 'Lightning Barrage orb', attackType: 'typeless', baseDamage: [0, LIGHTNING_ORB_MAX_HIT] }];
  }

  /**
   * The Lightning Barrage's beam this tick (lightningBarrage.ts): it turns towards the player's tile of the tick
   * before, and hits a player on one of its tiles as the tick begins. Recorded in R2 (wound 398): each beam hit
   * came on the tick the beam lit the tile the player stood on as the tick began. Typeless, so no prayer blocks
   * it (Policy). Turning onto a spoke launches an orb burst from the debris stream.
   */
  private playBeam(ctx: EncounterContext): EnvironmentalDamage[] {
    const special = this.special;
    if (special?.kind !== 'lightning') return [];
    const offset = ctx.tick - special.woundTick;
    if (offset < LIGHTNING_FIRST_BEAM_OFFSET - 1 || offset > LIGHTNING_LAST_BEAM_OFFSET) return [];
    const target = this.beamTarget;
    this.beamTarget = [...ctx.playerPos];
    if (offset < LIGHTNING_FIRST_BEAM_OFFSET || !target) return [];
    const previous = this.beamBearing;
    const bearing =
      previous === null ? firstBeamBearing(this.spinFacing ?? bearingTo(target)) : turnBeam(previous, target);
    this.beamBearing = bearing;
    const tiles = beamTiles(bearing);
    const burst =
      previous !== null && bearing !== previous && isBeamSpoke(bearing) ? drawOrbBurst(this.debrisRandom) : [];
    for (const { tile, flightTicks } of burst) this.orbs.push({ tile, landTick: ctx.tick + flightTicks });
    // Recorded (P1): the beam's sound on every beam tick (210 of 210).
    emitLeviathanAudio(ctx.tickEvents, 'beam');
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: burst.map(({ tile, flightTicks }) => {
        const { startDelayCycles, endDelayCycles } = orbCycles(flightTicks);
        return {
          spotAnimId: LEVIATHAN_SPOTANIMS.lightningOrb,
          sourcePosition: [LEVIATHAN_CENTER[0] + 0.5, LEVIATHAN_CENTER[1] + 0.5] as Coordinate,
          target: { kind: 'tile' as const, position: tile },
          startDelayCycles,
          endDelayCycles,
          ...LIGHTNING_ORB_PROJECTILE,
        };
      }),
      graphics: [
        flash(LEVIATHAN_SPOTANIMS.lightningCharge),
        ...tiles.map((tile) => ({
          spotAnimId: LEVIATHAN_SPOTANIMS.lightningBeam,
          target: { kind: 'tile' as const, position: tile },
          delayCycles: beamDelayCycles(tile),
          height: 0,
        })),
        ...burst.map(({ tile, flightTicks }) => ({
          spotAnimId: LEVIATHAN_SPOTANIMS.lightningOrbMarker,
          target: { kind: 'tile' as const, position: tile },
          delayCycles: orbCycles(flightTicks).markerDelayCycles,
          height: 0,
        })),
      ],
    });
    const player = key(ctx.playerPos);
    if (!tiles.some((tile) => key(tile) === player)) return [];
    return [{ source: 'Lightning Barrage', attackType: 'typeless', baseDamage: [0, LIGHTNING_BEAM_MAX_HIT] }];
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    for (const cue of this.orbImpacts) emitLeviathanAudio(ctx.tickEvents, cue);
    this.orbImpacts = [];
    if (ctx.tick === this.crumbleTick) this.crumbleRubble(ctx);
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick && ctx.world.getPlayer()?.alive) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    if (ctx.tick === 1) {
      message(ctx, 'Pray against each orb as it lands, and step off the falling debris.');
      if (ctx.world.getNpc(LEVIATHAN_ID)?.alive) {
        pose(ctx, 'spawn');
        emitLeviathanAudio(ctx.tickEvents, 'spawn');
      }
    }
    this.tornado.checkContact(ctx.world.getNpc(TORNADO_ID), ctx);
    this.announceWound(ctx);
    this.enrageDuringSpecial(ctx);
    this.playFollowUps(ctx);
    return [];
  }

  /** The chat on a wound tick, naming the special it starts (Recorded, R1 and R2). */
  private announceWound(ctx: EncounterContext): void {
    if (ctx.tick !== this.breakTick || !this.special || !ctx.world.getNpc(LEVIATHAN_ID)?.alive) return;
    message(ctx, WOUND_MESSAGE);
    message(ctx, SPECIAL_MESSAGES[this.special.kind]);
  }

  /** The follow-up clip due this tick, the stun idle replayed for as long as the stun lasts, and the break. */
  private playFollowUps(ctx: EncounterContext): void {
    if (!ctx.world.getNpc(LEVIATHAN_ID)?.alive) return;
    // R1 and R2 play `roar` (STUN_01) on the tick the wound hit lands.
    if (ctx.tick === this.breakTick) {
      pose(ctx, 'roar');
      flickTails(ctx, 'roar');
      // Recorded (P1, P2): the cry with the wound's roar clip, twice when the wound brings the enrage (P1 7129, P2
      // 2852), and the Lightning Barrage's start sound on its wound (6 of 6).
      emitLeviathanAudio(ctx.tickEvents, 'stunCry');
      if (this.enrageRoarTick === ctx.tick + 1) emitLeviathanAudio(ctx.tickEvents, 'stunCry');
      if (this.special?.kind === 'lightning') emitLeviathanAudio(ctx.tickEvents, 'lightningStart');
    }
    if (ctx.tick === this.enrageCryTick) emitLeviathanAudio(ctx.tickEvents, 'stunCry');
    if (this.followUp?.tick === ctx.tick) {
      pose(ctx, this.followUp.clipId);
      this.followUp = null;
    }
    const sinceStun = ctx.tick - this.stunStartTick;
    if (ctx.tick < this.stunnedUntilTick && sinceStun > 0 && sinceStun % STUN_IDLE_TICKS === 0) pose(ctx, 'stunIdle');
  }

  getSnapshot(ctx: EncounterSnapshotContext): Extract<EncounterSnapshot, { kind: typeof LEVIATHAN_KIND }> {
    return {
      kind: this.kind,
      state: {
        volleyStep: this.phase.kind === 'volley' ? this.phase.step : this.nextStep,
        stunnedUntilTick: this.stunnedUntilTick,
        enraged: this.enraged,
      },
      visuals: {
        debris: this.debris.filter(({ landTick }) => landTick > ctx.tick),
        blockers: [...this.blockers].map((tile) => {
          const [x, y] = tile.split(',').map(Number);
          return [x, y] as Coordinate;
        }),
      },
    };
  }
}

/** A set's random rocks: a drawn number of different `open` tiles, the far ones less likely (constants.ts). */
export function scatterRocks(open: readonly Coordinate[], random: () => number): Coordinate[] {
  const draw = () => Math.floor(random() * (LEVIATHAN_RANDOM_DEBRIS_SPREAD + 1));
  const count = LEVIATHAN_RANDOM_DEBRIS_MIN + draw() + draw();
  const left = open
    .map((tile) => ({ tile, weight: LEVIATHAN_RANDOM_DEBRIS_WEIGHTS[poolDistance(tile)] ?? 0 }))
    .filter(({ weight }) => weight > 0);
  const picked: Coordinate[] = [];
  while (picked.length < count && left.length > 0) {
    let roll = random() * left.reduce((sum, { weight }) => sum + weight, 0);
    let index = 0;
    while (index < left.length - 1 && roll >= left[index].weight) {
      roll -= left[index].weight;
      index += 1;
    }
    picked.push(left.splice(index, 1)[0].tile);
  }
  return picked;
}

const tileCentre = ([x, y]: Coordinate): Coordinate => [x + 0.5, y + 0.5];

/**
 * The tile an orb (the boss's boulder) or a Smoke Blast spit launches from: two tiles out from its centre, towards the
 * mouth of its 7×7 body, in the 8-way direction of the target, where an axis counts only while its distance is more
 * than half the other's. On a 2:1 line (`ties`) an orb mostly launches straight (12 of 15) and a spit diagonally (6 of
 * 6). Recorded: 235 of 238 orbs, and all 110 spits whose boss centre is known (20261201-145249's 10 are unchecked).
 */
export function launchTile(centre: Coordinate, target: Coordinate, ties: 'straight' | 'diagonal'): Coordinate {
  const dx = target[0] - centre[0];
  const dy = target[1] - centre[1];
  const counts = (axis: number, other: number) =>
    ties === 'diagonal' ? Math.abs(axis) * 2 >= Math.abs(other) : Math.abs(axis) * 2 > Math.abs(other);
  const stepX = counts(dx, dy) ? Math.sign(dx) : 0;
  const stepY = counts(dy, dx) ? Math.sign(dy) : 0;
  return [centre[0] + stepX * 2, centre[1] + stepY * 2];
}
