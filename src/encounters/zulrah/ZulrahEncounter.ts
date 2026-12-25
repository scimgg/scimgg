import { z } from 'zod';
import { clearBurnStacks, clearNpcPoison, type NpcActor, submergeNpc } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, ZulrahSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterTickResult,
  EnvironmentalDamage,
} from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { markNpcDead } from '../../core/npcDeath';
import { NpcDefinitionCollection, type NpcDefinitionContext } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { SNAKELING, ZULRAH_CLOUD } from '../../npcs/zulrah/constants';
import {
  createSnakeling,
  type SnakelingStyle,
  snakelingDefinition,
  snakelingExpireTick,
} from '../../npcs/zulrah/snakeling';
import {
  createZulrahActor,
  getZulrahState,
  transformZulrah,
  type ZulrahAction,
  zulrahDefinition,
} from '../../npcs/zulrah/zulrah';
import { getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import {
  cloudCenter,
  isInCloud,
  liveClouds,
  randomCloudBarrage,
  type ZulrahCloud,
  zulrahBarrageClouds,
  zulrahCloudSequence,
} from './clouds';
import { zulrahIslandTiles } from './constants';
import {
  buildZulrahControls,
  parseZulrahStartPhase,
  ZULRAH_ATTACKS_KEY,
  ZULRAH_CLOUDS_KEY,
  ZULRAH_ROTATION_KEY,
  ZULRAH_SNAKELINGS_KEY,
  ZULRAH_START_PHASE_KEY,
  ZULRAH_VENOM_KEY,
  type ZulrahStartPhase,
  zulrahMaxHp,
  zulrahRotationPin,
} from './controls';
import {
  nextZulrahPosition,
  ZULRAH_DIVE_TICKS,
  ZULRAH_EMERGE_TICKS,
  ZULRAH_OPENING_POSITION,
  ZULRAH_OPENING_RISE_TICKS,
  ZULRAH_ROTATION_NUMBERS,
  ZULRAH_ROTATIONS,
  ZULRAH_SPOTS,
  ZULRAH_UNDERWATER_TICKS,
  type ZulrahPosition,
  type ZulrahRotationNumber,
  zulrahDiveTick,
  zulrahFirstPhaseIn,
  zulrahFirstTurnDelay,
  zulrahHeldUntil,
  zulrahPhaseActions,
  zulrahPhaseAt,
} from './rotation';
import { randomSnakelingSite, zulrahSnakelingSequence } from './snakelingOrbs';
import type { ZulrahStage } from './snapshot';

/** Zulrah is one actor for the whole fight; each form change transforms it in place. */
export const ZULRAH_ACTOR_ID = 'zulrah';
const SNAKELING_ID_PREFIX = 'zulrah-snakeling-';

/** On the island's base, centered between the arms. Wiki tile-marker (28, 61) in region 9007. */
export const ZULRAH_PLAYER_START: Coordinate = [28, 61];
const VICTORY_COMPLETION_DELAY_TICKS = 4;
/**
 * Tanzanite's magic share, drawn per attack. Private gameplay captures zulrah-packet-data-1.txt to -4.txt: 33 magic of
 * 50 blue attacks (95% interval about 0.51–0.79), with no forced switch, per-phase script or prayer dependence seen.
 */
const TANZANITE_MAGIC_CHANCE = 2 / 3;

type PhaseRuntime = {
  /** Phases surfaced since the fight began, counting from 0; a practice entry counts from its rotation's index. */
  index: number;
  position: ZulrahPosition;
  /** Cloud barrages spat so far this phase. */
  cloudBarrages: number;
  /** Where this phase's snakeling orbs have been aimed, in order. */
  snakelingSites: Coordinate[];
  actorId: string;
  stage: ZulrahStage;
  /** Tick the current stage ends: emerge → active, idle phase → dive, dive → next form. */
  stageEndTick: number | null;
  hp: number;
};

/** A replay's seed record: exactly the 32-bit encounter seed, as `getSeeds` writes it. */
const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();

/** Keep the rotation and cloud-site draws on their own streams, apart from the attack rolls. */
const ROTATION_STREAM_SALT = 0x5a55_4c52;
const CLOUD_STREAM_SALT = 0x434c_4f55;
const SNAKELING_STREAM_SALT = 0x534e_414b;

/**
 * The tick the current phase dives, once its last turn is taken: when that turn's last projectile has
 * landed and its turn clock has run out (`zulrahDiveTick`). So 3 ticks after a last attack or tail hit,
 * and 4 after a last cloud barrage or snakeling orb (private gameplay capture zulrah-packet-data-1.txt,
 * all 11 dives that followed an action, e.g. t270 to t273, t329 to t333, t475 to t479, tail hit t549
 * to t552). Null while turns remain.
 */
function diveTick(actor: NpcActor): number | null {
  const state = getZulrahState(actor);
  if (!state || state.actions.length > 0 || state.pendingTail) return null;
  return zulrahDiveTick(state.lastImpactTick, actor.combat.nextActionTick);
}

/** Zulrah or one of its snakelings, still in the world or not. */
function isFightActorId(id: string): boolean {
  return id === ZULRAH_ACTOR_ID || id.startsWith(SNAKELING_ID_PREFIX);
}

/** A snakeling orb in flight: where it lands, when, and what comes out. */
type PendingSnakeling = { readonly tile: Coordinate; readonly landTick: number; readonly style: SnakelingStyle };

/**
 * Zulrah: the four rotations with ranged, magic, jad and tail phases. Zulrah is one actor that dives
 * and transforms into its next form at its next spot (`transformZulrah`), so its HP and any hits still
 * in flight carry across forms.
 */
export class ZulrahEncounter implements Encounter {
  public readonly kind = 'zulrah';

  private readonly maxHp: number;
  private encounterSeed: number;
  private random: () => number;
  private rotationRandom: () => number;
  private cloudRandom: () => number;
  /** Clouds in flight or on the island. */
  private clouds: ZulrahCloud[] = [];
  private cloudsEnabled = true;
  private snakelingRandom: () => number;
  private pendingSnakelings: PendingSnakeling[] = [];
  private snakelingsEnabled = true;
  private venomEnabled = true;
  private snakelingCounter = 0;
  /** The setup's start phase. */
  private startPhase: ZulrahStartPhase = 'opening';
  /** What Zulrah, underwater, comes up in at the end of the next tick: the run's start phase (`setup`), or a chip's. */
  private pendingEntry: ZulrahStartPhase | 'setup' | null = 'setup';
  /** See `ZulrahPublicState.cueCutBeforeTick`. */
  private cueCutBeforeTick: number | null = null;
  /** The setup's rotation pin; null picks each rotation at random. */
  private rotationPin: ZulrahRotationNumber | null = null;
  private phase: PhaseRuntime;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private attacksEnabled = true;
  /** The player is stunned (no moving or attacking) through the tick before this one. */
  private stunUntilTick = 0;
  private readonly engineRules: EncounterEngineRules = {
    playerStunned: (ctx) => ctx.tick < this.stunUntilTick,
  };
  private npcDefinitions: NpcDefinitionCollection;

  constructor(encounterSeed = Math.floor(Math.random() * 0x100000000)) {
    this.maxHp = zulrahMaxHp();
    this.encounterSeed = encounterSeed >>> 0;
    this.random = mulberry32(this.encounterSeed);
    this.rotationRandom = mulberry32(this.encounterSeed ^ ROTATION_STREAM_SALT);
    this.cloudRandom = mulberry32(this.encounterSeed ^ CLOUD_STREAM_SALT);
    this.snakelingRandom = mulberry32(this.encounterSeed ^ SNAKELING_STREAM_SALT);
    this.phase = this.initialPhase();
    this.npcDefinitions = this.createNpcDefinitions();
  }

  readonly runStartMechanicsKeys = [ZULRAH_START_PHASE_KEY, ZULRAH_ROTATION_KEY] as const;

  /**
   * Stores the start phase and the rotation pin. Zulrah is still underwater, the same for every start, so
   * nothing is rebuilt, and the rotation is drawn only as it comes up. A phase chip waiting to come up
   * stands over a later edit: a rebuild applies the first tick's settings before its picks
   * (`reconstructReplayPrefix`), so either order must open on the chip.
   */
  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>): void {
    this.rotationPin = zulrahRotationPin(mechanics);
    this.startPhase = parseZulrahStartPhase(mechanics[ZULRAH_START_PHASE_KEY]) ?? 'opening';
  }

  getDefaultPlayerStart(): Coordinate {
    return [...ZULRAH_PLAYER_START];
  }

  getIntroConfig(): null {
    return null;
  }

  /**
   * Zulrah starts underwater, hidden and untargetable, and `processPostTick` raises it on the fight's
   * first tick. Reported from play: it rises without waiting for the player to act (the wiki's "as soon
   * as the player continues the dialogue or performs an action" is the boat dialogue, which the
   * simulator skips).
   */
  createNpcs(_playerStart: Coordinate): NpcActor[] {
    const zulrah = this.createPhaseActor(ZULRAH_OPENING_POSITION, 0, this.maxHp);
    this.awaitEntry(zulrah, 'setup');
    return [zulrah];
  }

  /**
   * Practice: a phase chip replaces the fight at once with a run's own start, Zulrah underwater, and it
   * comes up in the chip's phase at the end of the next tick. Everything of the old fight that could
   * still act or hit goes now; the player, the random streams and the snakeling ids carry on
   * (docs/encounters/zulrah-policy.md, Practice entries).
   */
  enterBossHpPhase(_hp: number, ctx: Omit<EncounterCommandContext, 'playerPos'>, phase?: string): void {
    const entry = parseZulrahStartPhase(phase);
    const zulrah = ctx.world.getNpc(ZULRAH_ACTOR_ID);
    if (entry === undefined || this.phase.stage === 'defeated' || !zulrah?.alive) return;
    this.clearHazards();
    for (const npc of ctx.world.getNpcs()) {
      if (snakelingDefinition.isActor(npc)) ctx.despawnNpc(npc.id);
    }
    // By id: a snakeling already gone may still have a bolt in the air or a recoil due.
    const { pendingHits } = ctx.world;
    for (let index = pendingHits.length - 1; index >= 0; index--) {
      const { sourceId, targetId } = pendingHits[index];
      if (isFightActorId(sourceId) || isFightActorId(targetId)) pendingHits.splice(index, 1);
    }
    ctx.resetPlayerHostileTargets?.();

    clearBurnStacks(zulrah);
    clearNpcPoison(zulrah);
    delete zulrah.debuffs;
    delete zulrah.lastDamagedBy;
    zulrah.combat.targetId = null;
    const opening = zulrahPhaseAt(ZULRAH_OPENING_POSITION);
    transformZulrah(zulrah, {
      form: opening.form,
      mode: opening.mode,
      actions: [],
      position: [...ZULRAH_SPOTS[opening.spot]],
      spawnTick: ctx.tick,
      emergeTicks: ZULRAH_OPENING_RISE_TICKS,
    });
    this.awaitEntry(zulrah, entry);
    // Applied between ticks: this tick's cues are the old fight's.
    this.cueCutBeforeTick = ctx.tick + 1;
  }

  /** The HP slider, applied between ticks: the snapshot agrees with Zulrah's own HP at once. */
  syncBossHp(hp: number): void {
    this.phase.hp = hp;
  }

  /** Puts Zulrah underwater, hidden and untargetable, until `processPostTick` brings it up in `entry`'s phase. */
  private awaitEntry(zulrah: NpcActor, entry: ZulrahStartPhase | 'setup'): void {
    this.pendingEntry = entry;
    this.phase = { ...this.initialPhase(), stage: 'submerged', stageEndTick: null, hp: zulrah.vitals.hp };
    zulrah.hidden = true;
    submergeNpc(zulrah, Number.MAX_SAFE_INTEGER);
    zulrah.combat.nextActionTick = Number.MAX_SAFE_INTEGER;
  }

  /** Brings Zulrah up in `entry`'s phase: the opening rise, or a form surfacing as after a dive. */
  private takeUpEntry(actor: NpcActor, entry: ZulrahStartPhase, ctx: EncounterContext): void {
    this.pendingEntry = null;
    if (entry === 'opening') {
      this.riseForOpening(actor, ctx);
      return;
    }
    const position = zulrahFirstPhaseIn(this.chooseRotation(), entry === 'melee' ? 'tail' : 'jad');
    // It opens on the attacks being practiced: rotation 3's red phase has six specials before them.
    const actions = zulrahPhaseActions({ ...zulrahPhaseAt(position), before: [] });
    this.surface(ctx, position, position.index, actions);
  }

  /** Raises the opening form on SNAKEBOSS_SPAWN, as if it had surfaced this tick. */
  private riseForOpening(actor: NpcActor, ctx: EncounterContext): void {
    const phase = zulrahPhaseAt(ZULRAH_OPENING_POSITION);
    transformZulrah(actor, {
      form: phase.form,
      mode: phase.mode,
      actions: zulrahPhaseActions(phase),
      position: [...ZULRAH_SPOTS[phase.spot]],
      spawnTick: ctx.tick,
      emergeTicks: ZULRAH_OPENING_RISE_TICKS,
    });
    // It stays up, targetable, for the opening pause before its first barrage.
    actor.combat.nextActionTick = ctx.tick + zulrahFirstTurnDelay(ZULRAH_OPENING_POSITION);
    this.phase.stage = 'emerging';
    this.phase.stageEndTick = ctx.tick + ZULRAH_OPENING_RISE_TICKS;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: actor.id, clipId: 'spawn', delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
  }

  /** Restores exactly the seeds given (a replay), throwing on a malformed record; none, a fresh fight. */
  reset(seeds?: Record<string, unknown>): void {
    this.encounterSeed = seedsSchema.parse(
      seeds ?? { encounterSeed: Math.floor(Math.random() * 0x100000000) },
    ).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.rotationRandom = mulberry32(this.encounterSeed ^ ROTATION_STREAM_SALT);
    this.cloudRandom = mulberry32(this.encounterSeed ^ CLOUD_STREAM_SALT);
    this.snakelingRandom = mulberry32(this.encounterSeed ^ SNAKELING_STREAM_SALT);
    this.snakelingCounter = 0;
    this.clearHazards();
    this.cueCutBeforeTick = null;
    this.phase = this.initialPhase();
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.attacksEnabled = true;
    this.npcDefinitions = this.createNpcDefinitions();
  }

  /** Drops the clouds and snakeling orbs, in flight or landed, and the tail's stun. */
  private clearHazards(): void {
    this.clouds = [];
    this.pendingSnakelings = [];
    this.stunUntilTick = 0;
  }

  getSeeds(): { encounterSeed: number } {
    return { encounterSeed: this.encounterSeed };
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.npcDefinitions;
  }

  /** One cloud hit per tick while the player stands in any landed cloud. */
  resolveHazards(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    this.clouds = liveClouds(this.clouds, ctx.tick);
    if (this.phase.stage === 'defeated' || mechanics[ZULRAH_CLOUDS_KEY] === false) return [];
    if (!this.clouds.some((cloud) => isInCloud(ctx.playerPos, cloud, ctx.tick))) return [];
    return [
      {
        baseDamage: ZULRAH_CLOUD.damage,
        attackType: 'typeless',
        source: 'Zulrah venom cloud',
        playerPosition: [...ctx.playerPos],
      },
    ];
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EncounterTickResult {
    this.attacksEnabled = mechanics[ZULRAH_ATTACKS_KEY] !== false;
    this.cloudsEnabled = mechanics[ZULRAH_CLOUDS_KEY] !== false;
    this.snakelingsEnabled = mechanics[ZULRAH_SNAKELINGS_KEY] !== false;
    this.venomEnabled = mechanics[ZULRAH_VENOM_KEY] !== false;
    if (this.phase.stage === 'defeated') return { environmentalDamages: [] };
    if (actor.id !== this.phase.actorId && !snakelingDefinition.isActor(actor)) return { environmentalDamages: [] };
    return this.npcDefinitions.tick(actor, this.toDefinitionContext(ctx));
  }

  /**
   * A snakeling that has lingered `SNAKELING.lifetimeTicks` dies off as a killed one dies, without a
   * hit: SNAKEBOSS_PET_DEATH on its expiry tick, then removal (private gameplay capture
   * zulrah-packet-data-2.txt, death 51 ticks after appearing, e.g. t3096 to t3147). Dying, it neither
   * acts nor can be attacked. The engine's scripted death, as for Zuk's minions.
   */
  removeNpcIfDue(actor: NpcActor, ctx: EncounterContext): void {
    const expireTick = snakelingExpireTick(actor);
    if (expireTick === null || ctx.tick < expireTick || !actor.alive) return;
    actor.vitals.hp = 0;
    markNpcDead(actor, ctx.tick);
    this.npcDefinitions.notifyDeathStarted(actor, this.toDefinitionContext(ctx));
    ctx.tickEvents.emit({ type: 'actor_died', actorId: actor.id });
  }

  /** Advances the phase machine once the tick's attacks are out. */
  processPostTick(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    const phase = this.phase;
    if (phase.stage === 'defeated') return [];
    this.landSnakelings(ctx);
    const actor = ctx.world.getNpc(phase.actorId);
    if (actor) phase.hp = actor.vitals.hp;
    if (actor && this.pendingEntry !== null) {
      this.takeUpEntry(actor, this.pendingEntry === 'setup' ? this.startPhase : this.pendingEntry, ctx);
      return [];
    }

    switch (phase.stage) {
      case 'emerging':
        if (phase.stageEndTick !== null && ctx.tick >= phase.stageEndTick) {
          phase.stage = 'active';
          phase.stageEndTick = null;
        }
        break;
      case 'active':
        if (this.isPhaseDone(actor, ctx.tick)) this.startDive(actor, ctx);
        else if (actor && this.isPhaseDone(actor, ctx.tick + 1)) this.holdRecoilForDive(actor, ctx, ctx.tick + 1);
        break;
      case 'diving':
        if (phase.stageEndTick !== null && ctx.tick >= phase.stageEndTick) this.goUnderwater(ctx);
        break;
      case 'submerged':
        if (phase.stageEndTick !== null && ctx.tick >= phase.stageEndTick) this.surfaceNextForm(ctx);
        break;
      default:
        break;
    }
    return [];
  }

  getSnapshot(_ctx: Pick<EncounterSnapshotContext, 'tick' | 'mechanics'>): ZulrahSnapshot {
    const { position } = this.phase;
    const current = zulrahPhaseAt(position);
    return {
      kind: 'zulrah',
      state: {
        phaseIndex: this.phase.index,
        rotation: position.rotation,
        phaseInRotation: position.index + 1,
        rotationLength: ZULRAH_ROTATIONS[position.rotation ?? 1].length,
        form: current.form,
        spot: current.spot,
        stage: this.phase.stage,
        hp: this.phase.hp,
        ...(this.cueCutBeforeTick === null ? {} : { cueCutBeforeTick: this.cueCutBeforeTick }),
      },
      visuals: {
        clouds: this.clouds.map((cloud) => ({
          center: [cloud.center[0], cloud.center[1]] as const,
          landTick: cloud.landTick,
          expireTick: cloud.expireTick,
        })),
      },
    };
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== this.phase.actorId || this.phase.stage === 'defeated') return;
    // Its snakelings die with it (wiki, Zulrah/Strategies), and no more land.
    this.pendingSnakelings = [];
    for (const npc of ctx.world.getNpcs()) {
      if (snakelingDefinition.isActor(npc)) ctx.despawnNpc(npc.id);
    }
    this.phase.stage = 'defeated';
    this.phase.hp = 0;
    this.phase.stageEndTick = null;
    // Its released attacks still land: damage is decided when the attack is generated (wiki, Zulrah),
    // so each keeps `sourceDeathPolicy: 'persist'` (`npcs/zulrah/zulrah.ts`).
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'resolving',
        decisiveTick: defeat.tick,
        completionTick: defeat.tick + VICTORY_COMPLETION_DELAY_TICKS,
        primaryActorId: defeat.npcId,
        completionActorIds: [defeat.npcId],
      };
    }
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  getEngineRules(): EncounterEngineRules {
    return this.engineRules;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return buildZulrahControls().defaultMechanicsConfig;
  }

  getNpcDamageSourceLabel(): string {
    return 'ZulrahAttack';
  }

  /**
   * The pre-cache arena: the island's own walkable tiles, until the cache bake (real collision,
   * pillars included) replaces it. Not the global default, which the cache sets to Yama's arena.
   * Simulator policy, as Sol Heredit's: the player can move on the island from the first tick.
   */
  getArenaConfig(): ArenaConfig {
    const walkableTiles = zulrahIslandTiles();
    return { bounds: getBoundsFromRegion(walkableTiles), walkableTiles, collisionMap: null };
  }

  private initialPhase(): PhaseRuntime {
    return {
      index: 0,
      position: ZULRAH_OPENING_POSITION,
      cloudBarrages: 0,
      snakelingSites: [],
      actorId: ZULRAH_ACTOR_ID,
      stage: 'emerging',
      stageEndTick: ZULRAH_OPENING_RISE_TICKS,
      hp: this.maxHp,
    };
  }

  private isPhaseDone(actor: NpcActor | null, tick: number): boolean {
    if (!actor) return true;
    const dive = diveTick(actor);
    return dive !== null && tick >= dive;
  }

  /**
   * When an orb's effect (a cloud, a snakeling) lands: on its landing tick, unless that is the dive
   * tick, when it waits for the next form's first turn (private gameplay capture
   * zulrah-packet-data-1.txt: snakeling orbs t329, t385, t440, t506 and the second cloud orb of t475).
   */
  private effectTick(actor: NpcActor, landTick: number): number {
    return landTick === diveTick(actor) ? zulrahHeldUntil(landTick) : landTick;
  }

  /**
   * Recoil due on Zulrah from its sink tick S on is held, like an orb landing on the dive, to the next
   * form's first turn (E+3), with its damage: private gameplay captures zulrah-packet-data-1.txt (a hit
   * on the sink, t273, its recoil of 2 on t279) and zulrah-packet-data-2.txt (t3036, 3 on t3042), 2 of
   * 2. Run at the end of S-1, so a recoil due on S (from a hit on S-1, not captured) is held before S's
   * NPC band, and again on S, for the recoil of Zulrah's last hit, which lands on S at the latest and
   * queues its recoil for S+1 before this runs. Zulrah makes no hit after S, so nothing is queued later.
   */
  private holdRecoilForDive(actor: NpcActor, ctx: EncounterContext, sinkTick: number): void {
    const held = zulrahHeldUntil(sinkTick);
    for (const hit of ctx.world.pendingHits) {
      if (hit.recoil === true && hit.targetId === actor.id) hit.impactTick = Math.max(hit.impactTick, held);
    }
  }

  private startDive(actor: NpcActor | null, ctx: EncounterContext): void {
    const diveEnd = ctx.tick + ZULRAH_DIVE_TICKS;
    if (actor) {
      this.holdRecoilForDive(actor, ctx, ctx.tick);
      // Still drawn and clickable while it sinks, but no new attack starts on it (simulator policy,
      // docs/encounters/zulrah-policy.md); `goUnderwater` takes it out of reach at the dive's end.
      actor.attackBlockedUntilTick = diveEnd + 1;
      emitEncounterVisual(ctx.tickEvents, {
        animations: [{ actorId: actor.id, clipId: 'dive', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
    }
    this.phase.stage = 'diving';
    this.phase.stageEndTick = diveEnd;
  }

  /**
   * The dive is over: Zulrah is underwater, so it is not drawn and cannot be targeted, but it stays in
   * the world, so hits already in flight still land.
   */
  private goUnderwater(ctx: EncounterContext): void {
    const zulrah = ctx.world.getNpc(this.phase.actorId);
    if (zulrah) {
      zulrah.hidden = true;
      // Until it surfaces; `surfaceNextForm` lifts this and the attack lock covers the emerge.
      submergeNpc(zulrah, ctx.tick + ZULRAH_UNDERWATER_TICKS);
    }
    this.phase.stage = 'submerged';
    this.phase.stageEndTick = ctx.tick + ZULRAH_UNDERWATER_TICKS;
  }

  /** The next form surfaces: the same actor, transformed, at its next spot. */
  private surfaceNextForm(ctx: EncounterContext): void {
    const position = nextZulrahPosition(this.phase.position, () => this.chooseRotation());
    this.surface(ctx, position, this.phase.index + 1, zulrahPhaseActions(zulrahPhaseAt(position)));
  }

  /** Zulrah surfaces on EMERGEFAST in the phase at `position`, the fight's `index`th, to take `actions`. */
  private surface(
    ctx: EncounterContext,
    position: ZulrahPosition,
    index: number,
    actions: readonly ZulrahAction[],
  ): void {
    const zulrah = ctx.world.getNpc(this.phase.actorId);
    if (zulrah) {
      const phase = zulrahPhaseAt(position);
      transformZulrah(zulrah, {
        form: phase.form,
        mode: phase.mode,
        actions,
        jadOpening: phase.jadOpening,
        position: [...ZULRAH_SPOTS[phase.spot]],
        spawnTick: ctx.tick,
        emergeTicks: ZULRAH_EMERGE_TICKS,
        firstTurnDelayTicks: zulrahFirstTurnDelay(position),
      });
      this.phase.hp = zulrah.vitals.hp;
    }
    this.phase = {
      index,
      position,
      cloudBarrages: 0,
      snakelingSites: [],
      actorId: this.phase.actorId,
      stage: 'emerging',
      stageEndTick: ctx.tick + ZULRAH_EMERGE_TICKS,
      hp: this.phase.hp,
    };
  }

  /** The setup's pin, else a uniform draw: the wiki says only that the rotation is "chosen at random". */
  private chooseRotation(): ZulrahRotationNumber {
    if (this.rotationPin !== null) return this.rotationPin;
    const pick = ZULRAH_ROTATION_NUMBERS[Math.floor(this.rotationRandom() * ZULRAH_ROTATION_NUMBERS.length)];
    if (pick === undefined) throw new TypeError('Rotation draw out of range');
    return pick;
  }

  private createPhaseActor(position: ZulrahPosition, tick: number, hp: number): NpcActor {
    const phase = zulrahPhaseAt(position);
    const id = ZULRAH_ACTOR_ID;
    return createZulrahActor({
      id,
      form: phase.form,
      mode: phase.mode,
      actions: zulrahPhaseActions(phase),
      jadOpening: phase.jadOpening,
      position: [...ZULRAH_SPOTS[phase.spot]],
      hp,
      maxHp: this.maxHp,
      spawnTick: tick,
      emergeTicks: tick === 0 ? ZULRAH_OPENING_RISE_TICKS : ZULRAH_EMERGE_TICKS,
    });
  }

  /** Snakeling orbs that have landed become snakelings on their tiles. */
  private landSnakelings(ctx: EncounterContext): void {
    const landed = this.pendingSnakelings.filter((orb) => ctx.tick >= orb.landTick);
    if (landed.length === 0) return;
    this.pendingSnakelings = this.pendingSnakelings.filter((orb) => ctx.tick < orb.landTick);
    for (const orb of landed) {
      ctx.spawnNpc(
        createSnakeling({
          id: `${SNAKELING_ID_PREFIX}${this.snakelingCounter++}`,
          style: orb.style,
          position: [orb.tile[0], orb.tile[1]],
          spawnTick: ctx.tick,
        }),
      );
    }
  }

  private createNpcDefinitions(): NpcDefinitionCollection {
    return new NpcDefinitionCollection([
      zulrahDefinition.register({
        tanzaniteMagicChance: TANZANITE_MAGIC_CHANCE,
        attacksEnabled: () => this.attacksEnabled,
        venomEnabled: () => this.venomEnabled,
        stunPlayer: (untilTick) => {
          this.stunUntilTick = Math.max(this.stunUntilTick, untilTick);
        },
        launchCloudBarrage: (actor, context) => {
          if (!this.cloudsEnabled) return [];
          // The phase's captured or inferred sequence, else the fallback (`clouds.ts`).
          const index = this.phase.cloudBarrages++;
          const barrage = zulrahCloudSequence(this.phase.position)?.[index] ?? randomCloudBarrage(this.cloudRandom);
          const sites = barrage.map(cloudCenter);
          this.clouds.push(...zulrahBarrageClouds(sites, context.tick, diveTick(actor)));
          return sites;
        },
        launchSnakelingOrb: (actor, context) => {
          if (!this.snakelingsEnabled) return null;
          // The phase's captured sequence, else the fallback (`snakelingOrbs.ts`).
          const sites = this.phase.snakelingSites;
          const captured = zulrahSnakelingSequence(this.phase.position)?.[sites.length];
          const site = captured ?? randomSnakelingSite(this.snakelingRandom, sites);
          sites.push(site);
          const tile: Coordinate = [site[0], site[1]];
          // Simulator policy: each style equally likely; the wiki says only that each has one.
          const style: SnakelingStyle = this.snakelingRandom() < 0.5 ? 'melee' : 'magic';
          const landTick = this.effectTick(actor, context.tick + SNAKELING.orbFlightTicks);
          this.pendingSnakelings.push({ tile, landTick, style });
          return tile;
        },
      }),
      snakelingDefinition.register({
        attacksEnabled: () => this.attacksEnabled,
        venomEnabled: () => this.venomEnabled,
      }),
    ]);
  }

  private toDefinitionContext(ctx: EncounterContext): NpcDefinitionContext {
    return { ...ctx, random: this.random };
  }
}
