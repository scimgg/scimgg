import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { resolveDamage } from '../../core/combat/damageCalculation';
import {
  calculateAccuracy,
  calculateNpcMaxHit,
  lookupPrayerMultipliersFromState,
  type NpcFormulaActor,
} from '../../core/combat/formulas';
import { npcFormulaActor, playerFormulaActor } from '../../core/combat/npcAttackRequest';
import { SIMULATION_START_TICK } from '../../core/constants';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot, EncounterSnapshotContext } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterNpcDefeat,
  EncounterNpcInteraction,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
} from '../../core/encounters/types';
import {
  type EncounterVisualBatch,
  emitEncounterVisual,
  type NpcVisualTarget,
} from '../../core/events/encounterVisual';
import type { TickEvents } from '../../core/events/TickEvents';
import { mulberry32 } from '../../core/rng';
import { ARDER_MUSCA_POISON_ITEM_ID } from '../../data/itemIds';
import {
  createWarden,
  createWardenPlan,
  DUKE_ASLEEP_NPC_ID,
  DUKE_NPC_ID,
  getWardenPlan,
  WARDEN_ID,
  WARDEN_MAX_HP,
  type WardenPlan,
  wardenDefinitions,
} from '../../npcs/duke/duke';
import { DUKE_ALWAYS_BILE_KEY, DUKE_START_PHASE_KEY } from '../../types/duke';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { DUKE_KIND } from '../catalog';
import {
  buildArena,
  COVER_TILES,
  DUKE_CENTER_TILE,
  DUKE_MOUTH_POSITION,
  isInMeleeLane,
  MELEE_LANE_TILES,
  ORB_LANE,
  SLAM_TILES,
  START_TILE,
  sameTile,
  square,
  VENTS,
  WARDEN_TILE,
} from './arena';
import { emitDukeAudio } from './audioCues';
import {
  DUKE_ENRAGED_VENT_ACTIVE_TICKS,
  DUKE_FIRST_ATTACK_DELAY_TICKS,
  DUKE_GAS_FLIGHT_TICKS,
  DUKE_GAZE_COVER_CHECK_TICKS,
  DUKE_GAZE_DURATION_TICKS,
  DUKE_GAZE_HIT_DELAY_TICKS,
  DUKE_GROUND_ICICLES,
  DUKE_MAGIC_FLIGHT_TICKS,
  DUKE_MAGIC_PROJECTILE,
  DUKE_POISON_PER_DOSE,
  DUKE_POISON_TOLERANCE,
  DUKE_SLAM_IMPACT_DELAY_TICKS,
  DUKE_SPOT_ANIMS,
  DUKE_VENT_ACTIVE_TICKS,
  DUKE_VENT_ARM_TICKS,
  DUKE_VENT_FADE_TICKS,
  DUKE_VENT_SMOKE_CYCLE_TICKS,
  DUKE_WAKE_AFTER_FEED_TICKS,
} from './constants';
import { BILE_HP, DUKE_CONTROLS, dukeStartHp, ENRAGE_HP, ORB_HP, VENTS_HP } from './controls';
import type {
  DukeDoorEyes,
  DukePose,
  DukeTileGraphic,
  WardenHazard,
  WardenHazardKind,
  WardenVentHazard,
} from './snapshot';

// `<col=ff289d>` in duke-awakened-packet-data-2.txt:420.
const DUKE_AWAKENS_MESSAGE_COLOR = '#ff289d';
// 20261127-005253-Duke-Sucellus_2.jsonl, first spawn tick 228 and every 12 ticks through 432.
const ORB_PERIOD = 12;
// Graphic 382 marks the spawn tile from the HP crossing (or the previous orb's spawn + 9) until
// the orb appears: 25 of 25 spawns in duke-awakened-packet-data-1(incomplete).txt and -2.txt.
const ORB_SPAWN_DELAY_TICKS = 3;
// Graphic 379's cache sequence 1973 lasts 48 client cycles.
const ORB_BURST_TICKS = 2;
// Graphic 382's cache sequence 1976 lasts 193 client cycles.
const ORB_WARNING_TICKS = 7;
const BILE_TICKS = 15;
// Practice rate from the eight Awakened recordings in docs/encounters/duke-unverified.md.
const BILE_CHANCE = 27 / 58;
// Practice rate: 18 of the 55 off-row basics across the Awakened recordings and captures were melee.
const OFF_ROW_MELEE_CHANCE = 18 / 55;
const OFF_ROW_STREAM_SALT = 0x4f46_4652;
// All 23 complete pool lifetimes in 20261126-232238-Duke.jsonl (lines 6586–6824 and 7575–7937).
const BILE_POOL_TICKS = 9;
const ORB_DAMAGE_SOURCE = 'Orb of Darkness';

// 20261126-232238-Duke.jsonl and 20261127-005253-Duke-Sucellus_2.jsonl (ticks 258–270).
function wardenCadence(hp: number): number {
  return hp <= ENRAGE_HP ? 4 : 5;
}

// The post-volley countdown model is documented in docs/encounters/duke-unverified.md.
function wardenGasInterval(hp: number): number {
  return hp <= ENRAGE_HP ? 3 : hp <= VENTS_HP ? 4 : 5;
}

// The timer interval is the wait until this action, not Duke's basic attack speed.
function scheduleWardenAction(duke: NpcActor, tick: number, intervalTicks: number): void {
  duke.combat.nextActionTick = tick + intervalTicks;
  duke.combat.attackSpeed = intervalTicks;
}

function newEncounterSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

function makeDukeAwake(duke: NpcActor): void {
  duke.npcTypeId = DUKE_NPC_ID;
  duke.attackBlockedUntilTick = undefined;
  duke.healthBarVitals = undefined;
  duke.alwaysShowHealthBar = true;
}

// The associated cache effects finish within two ticks after the damage window.
function visualEndTick({ kind, expiresTick }: WardenHazard): number {
  if (kind === 'vent') return expiresTick + DUKE_VENT_FADE_TICKS;
  return kind === 'spikes' || kind === 'magic' ? expiresTick + 2 : expiresTick;
}

// The NPC formula gives Awakened caps of 81 (slam) and 71 (bolt).
// https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode
const SLAM_DAMAGE = {
  source: 'Slam',
  attackType: 'melee',
  // The style its max hit and his chip's accuracy are rolled in.
  defenceKind: 'melee_crush',
  prayerReduction: { type: 'reduce', value: 0.75 },
} satisfies Omit<EnvironmentalDamage, 'baseDamage'>;
// Whole-percent penetration that gives the documented protected cap of 36 after flooring.
const BOLT_PRAYER_REDUCTION = { type: 'reduce', value: 0.51 } as const;

const HAZARD_DAMAGE = {
  spikes: {
    source: 'Icicles',
    attackType: 'melee',
    // 20261127-012348-Duke-Sucellus_3.jsonl:8445–8472 records 8 with Protect from Melee.
    // 16 is the smallest cap consistent with that hit and the documented 50% reduction.
    // https://oldschool.runescape.wiki/w/Duke_Sucellus#Mechanics
    baseDamage: [0, 16],
    prayerReduction: { type: 'reduce', value: 0.5 },
    // A ring of suffering rebounds "the unavoidable ice shards, if they hit"
    // (/w/Duke_Sucellus_Speed-Runner, read 2026-12-29).
    dealtById: WARDEN_ID,
  },
  // 20261127-014756-Duke-Sucellus_5.jsonl:11238–11350 records a hit of 93.
  // The 65 minimum is modeled. https://oldschool.runescape.wiki/w/Duke_Sucellus#Awakened
  gaze: { source: 'Freezing Gaze', attackType: 'typeless', baseDamage: [65, 121] },
  // All 11 isolated hits are 25–27, among them 20261127-192944-Duke-Sucellus_12.jsonl:7245 and :7303,
  // duke-awakened-packet-data-2.txt:16240 and :16662 and duke-awakened-packet-data-1(incomplete).txt:5875.
  vent: { source: 'Gas flare', attackType: 'typeless', baseDamage: [25, 27] },
  // 20261127-002024-Duke-Sucellus_1.jsonl:8472. Poison varp 10 starts at 2 damage per pulse.
  // Pool contact shows the poison splat (hitsplat 65), as at duke-awakened-packet-data-1(incomplete).txt:12908.
  bile: {
    source: 'Bile pool',
    attackType: 'typeless',
    baseDamage: [9, 12],
    applyPoison: 10,
    hitsplatType: 'poison',
  },
} satisfies Record<Exclude<WardenHazardKind, 'slam' | 'magic'>, EnvironmentalDamage>;

// https://oldschool.runescape.wiki/w/Duke_Sucellus#Mechanics
const AVOIDABLE_DAMAGE_SOURCES = new Set([
  SLAM_DAMAGE.source,
  HAZARD_DAMAGE.gaze.source,
  HAZARD_DAMAGE.vent.source,
  HAZARD_DAMAGE.bile.source,
  ORB_DAMAGE_SOURCE,
]);

function message(ctx: EncounterContext, text: string): void {
  ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [{ text }] });
}

function dukeFormulaActor(duke: NpcActor): NpcFormulaActor {
  const attacker = npcFormulaActor(duke);
  if (!attacker) throw new TypeError('Missing Awakened Duke formula stats');
  return attacker;
}

function attackAccuracy(attacker: NpcFormulaActor, ctx: EncounterContext, style: 'melee_crush' | 'magic'): number {
  const player = ctx.world.getPlayer();
  if (!player) return 0;
  return calculateAccuracy(
    attacker,
    playerFormulaActor(player),
    style,
    player.equipmentStats,
    lookupPrayerMultipliersFromState(player.activePrayer, player.boostPrayers),
  );
}

function targetedVent([x, y]: Coordinate, smokingVents: ReadonlySet<string>): Coordinate {
  let nearest = VENTS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const vent of VENTS) {
    if (smokingVents.has(vent.join(','))) continue;
    const [vx, vy] = vent;
    const distance = (vx - x) ** 2 + (vy - y) ** 2;
    // 20261127-192944-Duke-Sucellus_12.jsonl:7142–7181. The northern grate wins the distance tie.
    if (distance < bestDistance || (distance === bestDistance && vy > nearest[1])) {
      nearest = vent;
      bestDistance = distance;
    }
  }
  return nearest;
}

function orbSpawnTile(eastbound: boolean): Coordinate {
  return [eastbound ? ORB_LANE.west : ORB_LANE.east, ORB_LANE.y];
}

function boltTarget(player: PlayerActor): NpcVisualTarget {
  return { kind: 'actor', actorId: player.id, size: player.size, position: player.position };
}

export class DukeEncounter implements Encounter {
  readonly kind = DUKE_KIND;
  readonly runStartMechanicsKeys = [DUKE_START_PHASE_KEY];
  private readonly arena = buildArena();
  private startHp = WARDEN_MAX_HP;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private perfectKillEligible = true;
  private lastIncomingHitTick: number | null = null;
  private doorEyes: DukeDoorEyes = {};
  /** The tick Duke's death roar plays, once he is defeated. */
  private defeatCueTick: number | null = null;
  private hazards: WardenHazard[] = [];
  private pose: DukePose | undefined;
  private bileThroughTick = 0;
  private nextOrbTick: number | null = null;
  /** The next orb's side, from {@link nextOrbRoll}, once its warning shows. */
  private nextOrbEastbound: boolean | null = null;
  /**
   * The next orb's side roll, drawn when its warning first shows and spent when it spawns. A phase
   * change keeps it, so re-applying a tick-zero setup shows the same side without drawing again.
   */
  private nextOrbRoll: number | null = null;
  private orb: { startTick: number; eastbound: boolean } | null = null;
  private orbBursts: DukeTileGraphic[] = [];
  private orbWarnings: DukeTileGraphic[] = [];
  /** Each bolt in flight's outcome, rolled at its windup and keyed by that tick. */
  private boltRolls = new Map<number, { accurate: boolean; damage: number }>();
  private orbRandom: () => number;
  private bileRandom: () => number;
  private offRowRandom: () => number;

  constructor(private encounterSeed = newEncounterSeed()) {
    this.orbRandom = mulberry32(encounterSeed);
    this.bileRandom = mulberry32(~encounterSeed);
    this.offRowRandom = mulberry32(encounterSeed ^ OFF_ROW_STREAM_SALT);
  }

  getDefaultPlayerStart(): Coordinate {
    return [...START_TILE];
  }

  getIntroConfig(): null {
    return null;
  }

  getArenaConfig() {
    return this.arena;
  }

  getDefaultMechanicsConfig() {
    return DUKE_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDefinitions() {
    return wardenDefinitions;
  }

  getSeeds() {
    return { dukeSeed: this.encounterSeed };
  }

  reset(seeds?: Record<string, unknown>): void {
    if (seeds === undefined) {
      this.encounterSeed = newEncounterSeed();
    } else {
      const seed = seeds.dukeSeed;
      if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
        throw new TypeError('Awakened Duke requires a recorded uint32 seed');
      }
      this.encounterSeed = seed;
    }
    this.orbRandom = mulberry32(this.encounterSeed);
    this.nextOrbRoll = null;
    this.bileRandom = mulberry32(~this.encounterSeed);
    this.offRowRandom = mulberry32(this.encounterSeed ^ OFF_ROW_STREAM_SALT);
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.perfectKillEligible = true;
    this.lastIncomingHitTick = null;
    this.doorEyes = {};
    this.defeatCueTick = null;
    this.clearHazards();
  }

  private clearHazards(): void {
    this.hazards = [];
    this.pose = undefined;
    this.bileThroughTick = 0;
    this.nextOrbTick = null;
    this.nextOrbEastbound = null;
    this.orb = null;
    this.orbBursts = [];
    this.orbWarnings = [];
    this.boltRolls.clear();
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const hp = dukeStartHp(mechanics[DUKE_START_PHASE_KEY]);
    if (hp === this.startHp) return;
    this.startHp = hp;
    if (ctx.world.getNpc(WARDEN_ID)) {
      ctx.despawnNpc(WARDEN_ID);
      this.clearHazards();
      ctx.spawnNpc(this.createStartWarden());
    }
  }

  enterBossHpPhase(hp: number, ctx: Pick<EncounterContext, 'tick' | 'world'>): void {
    const duke = ctx.world.getNpc(WARDEN_ID);
    if (!duke?.alive) return;
    this.restartWardenPhase(duke, hp, ctx.tick, hp <= VENTS_HP);
  }

  private restartWardenPhase(duke: NpcActor, hp: number, tick: number, awake: boolean): void {
    const plan = getWardenPlan(duke);
    if (!plan) return;

    const cadence = wardenCadence(hp);
    Object.assign(plan, createWardenPlan(awake ? tick : plan.openingAttackTick), {
      poisonToleranceFilled: plan.poisonToleranceFilled,
    });
    const wakePose = this.pose?.clip === 'wake' ? this.pose : undefined;
    this.clearHazards();
    if (awake) {
      makeDukeAwake(duke);
      scheduleWardenAction(duke, tick, cadence);
      if (hp <= ENRAGE_HP) {
        // 20261127-025030-Duke-Sucellus_10.jsonl ticks 346–358 show three basics before the volley.
        plan.autosUntilGas = wardenGasInterval(hp);
      } else {
        // Begin at a volley. In the same capture, ticks 86, 123 and 254 have 3, 2 and 1 basics since Gaze.
        plan.autosUntilGas = 0;
        plan.autosSinceGaze = hp > BILE_HP ? 3 : hp > ORB_HP ? 2 : 1;
      }
      if (hp <= ORB_HP) {
        this.nextOrbTick = tick + ORB_SPAWN_DELAY_TICKS;
        // The warning shows from the phase change itself, in the snapshot taken before the next tick.
        this.warnNextOrb(tick);
      }
      return;
    }

    this.pose = wakePose;
    if (plan.openingAttackTick !== null && tick >= plan.openingAttackTick) {
      scheduleWardenAction(duke, tick, cadence);
    }
  }

  createNpcs(): NpcActor[] {
    return [this.createStartWarden()];
  }

  private createStartWarden(): NpcActor {
    const duke = createWarden(WARDEN_TILE, this.startHp, wardenCadence(this.startHp));
    if (this.startHp <= VENTS_HP) {
      this.restartWardenPhase(duke, this.startHp, SIMULATION_START_TICK, true);
    } else {
      duke.healthBarVitals = { hp: 0, maxHp: DUKE_POISON_TOLERANCE };
    }
    return duke;
  }

  getNpcDamageSourceLabel(): string {
    return 'Magic bolt';
  }

  getEngineRules(): EncounterEngineRules {
    return {
      // https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode
      resolveTargetHitDamage: ({ target, damage }) => ({
        kind: 'damage',
        damage,
        blockStatDrains: target.id === WARDEN_ID,
      }),
      onPlayerDamageTaken: (info) => {
        if (
          info.effectiveDamage > 0 &&
          (AVOIDABLE_DAMAGE_SOURCES.has(info.source) || info.damageOverTime === 'poison')
        ) {
          this.perfectKillEligible = false;
        }
        return info.source === ORB_DAMAGE_SOURCE && info.effectiveDamage > 0
          ? {
              // https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode
              playerStatDrains: { attack: 8, strength: 8, defence: 8, ranged: 8, magic: 8, agility: 8 },
              prayerPointsDelta: -8,
            }
          : null;
      },
    };
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== WARDEN_ID) return;
    // The regular Duke defeat sample (R2:t182–185 in the capture analysis)
    // shows the committed flight continuing with no hit or impact graphic.
    const flights = this.hazards
      .filter(({ kind, impactTick }) => kind === 'magic' && ctx.tick < impactTick)
      .map((hazard) => ({ ...hazard, missed: true }));
    // The last orb's burst and the next orb's warning play out, but no orb spawns again
    // (duke-awakened-packet-data-2.txt:19234 and :19302).
    const { orbBursts, orbWarnings } = this;
    this.clearHazards();
    this.hazards = flights;
    this.orbBursts = orbBursts;
    this.orbWarnings = orbWarnings;
    const duke = ctx.world.getNpc(WARDEN_ID);
    // Duke's death sequence (10181) and his eyes' (10190) start the tick after the lethal hit
    // (duke-awakened-packet-data-2.txt:19294, :19326 and :19329). His death itself stays immediate,
    // so he takes no turn on either tick; only its presentation waits. A practice-bar kill animates
    // as it is made.
    if (duke && duke.death?.causeStage !== 'scripted') duke.deathAnimationTick ??= defeat.tick + 1;
    // The death roar is the death sequence's own sound (seq 10181), so it waits for it too.
    this.defeatCueTick = Math.max(this.recordEyesDeath(duke, defeat.tick), ctx.tick);
    this.emitDueDefeatCue(ctx);
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: defeat.tick + 2,
      primaryActorId: WARDEN_ID,
      completionActorIds: [WARDEN_ID],
    };
  }

  /**
   * The practice HP bar kills Duke at once, a tick before the engine reports the defeat, and can
   * revive him, which opens the eyes again.
   */
  syncBossHp(_hp: number, { world }: Pick<EncounterContext, 'world'>): void {
    const duke = world.getNpc(WARDEN_ID);
    if (!duke) return;
    if (!duke.alive) this.recordEyesDeath(duke, world.tick);
    else if (this.doorEyes.deathTick !== undefined) {
      const { deathTick: _revived, ...awake } = this.doorEyes;
      this.doorEyes = awake;
      this.defeatCueTick = null;
    }
  }

  private emitDueDefeatCue(ctx: EncounterContext): void {
    if (this.defeatCueTick !== ctx.tick) return;
    this.defeatCueTick = null;
    emitDukeAudio(ctx.tickEvents, 'defeat', DUKE_CENTER_TILE);
  }

  /**
   * Records and returns the tick the door eyes start dying with Duke's death sequence
   * (duke-awakened-packet-data-2.txt:19326–19334): his `deathAnimationTick` (the tick after a lethal
   * hit), or for a practice-bar kill, which animates as it is made, the defeat tick.
   */
  private recordEyesDeath(duke: NpcActor | null, defeatTick: number): number {
    const deathTick = duke?.deathAnimationTick ?? defeatTick;
    this.doorEyes = { ...this.doorEyes, deathTick };
    return deathTick;
  }

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    const warden = ctx.world.getNpc(WARDEN_ID);
    // A5:t359 in the capture analysis shows damage on the removal tick.
    // Check contact before removing the pool on the ninth tick since placement.
    const onBilePool = this.hazards.some(
      ({ kind, impactTick, expiresTick, tiles }) =>
        kind === 'bile' && impactTick <= ctx.tick && ctx.tick <= expiresTick && sameTile(ctx.playerPos, tiles[0]),
    );
    this.hazards = this.hazards.filter((hazard) => ctx.tick < visualEndTick(hazard));
    // Before the life check: the graphics a defeat leaves behind still run out.
    this.orbBursts = this.orbBursts.filter(({ tick }) => ctx.tick < tick + ORB_BURST_TICKS);
    this.orbWarnings = this.orbWarnings.filter(({ tick }) => ctx.tick < tick + ORB_WARNING_TICKS);
    if (!warden?.alive) return [];

    const damages: EnvironmentalDamage[] = [];
    const ventClouds = new Map<string, WardenVentHazard>();
    for (const [index, hazard] of this.hazards.entries()) {
      const { kind, impactTick, expiresTick, tiles } = hazard;
      if (hazard.kind === 'vent') {
        // The replacement smoke NPC spawns a tick before landing and cancels the previous pulse.
        // 20261126-232238-Duke.jsonl:5736–5800.
        if (ctx.tick >= hazard.landingTick - 1) ventClouds.set(tiles[4].join(','), hazard);
        continue;
      }
      if (kind === 'gaze') {
        if (ctx.tick === impactTick - DUKE_GAZE_HIT_DELAY_TICKS) {
          const covered = tiles.some((tile) => sameTile(ctx.playerPos, tile));
          this.hazards[index] = { ...hazard, missed: covered };
          emitDukeAudio(ctx.tickEvents, covered ? 'gazeAvoided' : 'gazeFailed');
          message(
            ctx,
            covered ? "You manage to avoid Duke Sucellus' gaze." : "You failed to avoid Duke Sucellus' gaze.",
          );
        } else if (ctx.tick === impactTick && hazard.missed === false) {
          damages.push(HAZARD_DAMAGE.gaze);
        }
        continue;
      }
      if (ctx.tick < impactTick || ctx.tick >= expiresTick) continue;
      if (kind === 'magic') {
        const player = ctx.world.getPlayer();
        if (!player?.alive) continue;
        if (!ctx.applyNpcImpact) throw new Error('Duke bolt needs NPC impact resolution');
        const windupTick = impactTick - DUKE_MAGIC_FLIGHT_TICKS;
        const roll = this.boltRolls.get(windupTick);
        if (!roll) throw new Error(`Duke bolt launched on tick ${windupTick} was never rolled`);
        this.boltRolls.delete(windupTick);
        const { accurate, damage } = roll;
        // A2:t434 in the capture analysis puts the bolt ahead of the bile pool and
        // new icicles. The player hit queue drains after the NPC turn.
        ctx.applyNpcImpact({
          attackerId: warden.id,
          targetId: player.id,
          style: 'magic',
          attackKind: 'magic_fire',
          rolledDamage: damage,
          accuracySucceeded: accurate,
          // The roll is fixed at launch; whether prayer is judged at launch or here is unsettled
          // (duke-awakened-packet-data-1(incomplete).txt ticks 447→451 and 703→707 are ambiguous).
          prayerCheckAt: 'impact',
          prayerReduction: BOLT_PRAYER_REDUCTION,
          sourceDeathPolicy: 'cancel-before-impact',
        });
        this.hazards[index] = { ...hazard, tiles: [ctx.playerPos], missed: !accurate };
        if (accurate) {
          // A connecting zero still disqualifies a perfect kill.
          this.perfectKillEligible = false;
          emitDukeAudio(ctx.tickEvents, 'magic');
          // 20261127-002024-Duke-Sucellus_1.jsonl:8637 attaches graphic 2435 to the player.
          emitEncounterVisual(ctx.tickEvents, {
            animations: [],
            projectiles: [],
            graphics: [
              { spotAnimId: DUKE_SPOT_ANIMS.magicImpact, target: boltTarget(player), delayCycles: 0, height: 0 },
            ],
          });
        }
        continue;
      }
      if (kind === 'slam') {
        emitDukeAudio(ctx.tickEvents, kind);
        if (tiles.some((tile) => sameTile(ctx.playerPos, tile))) {
          damages.push({
            ...SLAM_DAMAGE,
            baseDamage: [0, calculateNpcMaxHit(dukeFormulaActor(warden), 'melee_crush')],
            // Vengeance returns his melee as it does his magic (/w/Duke_Sucellus_Speed-Runner, read 2026-12-28).
            dealtById: WARDEN_ID,
          });
        }
      }
    }
    if (onBilePool) damages.push(HAZARD_DAMAGE.bile);
    for (const { tiles, landingTick, impactTick, expiresTick } of ventClouds.values()) {
      if (ctx.tick === landingTick) {
        emitDukeAudio(ctx.tickEvents, 'vent', tiles[4]);
      } else if (
        ctx.tick >= impactTick &&
        ctx.tick < expiresTick &&
        (ctx.tick - impactTick) % DUKE_VENT_SMOKE_CYCLE_TICKS === 0
      ) {
        emitDukeAudio(ctx.tickEvents, 'ventIdle', tiles[4]);
        // 20261127-022231-Duke-Sucellus_7.jsonl:5529–5607. Only the smoke pulses hit.
        if (tiles.some((tile) => sameTile(ctx.playerPos, tile))) damages.push(HAZARD_DAMAGE.vent);
      }
    }

    const bileCastTick = this.bileThroughTick - BILE_TICKS;
    if (ctx.tick > bileCastTick && ctx.tick <= this.bileThroughTick) {
      this.dropBile(ctx, ctx.playerPos);
      const path = ctx.world.getPlayer()?.movementPath;
      // 20261127-192944-Duke-Sucellus_12.jsonl:4708–4732. Movement on the cast tick precedes the trail.
      if (ctx.tick > bileCastTick + 1 && path && path.length > 1) this.dropBile(ctx, path[0]);
    }

    const orbDamage = this.resolveOrb(ctx, warden.vitals.hp);
    if (orbDamage) damages.push(orbDamage);
    return damages;
  }

  acceptsInput(input: EncounterInput, ctx: EncounterEngineContext): boolean {
    return (
      input.kind === 'npcInteraction' &&
      input.targetId === WARDEN_ID &&
      ctx.world.getNpc(WARDEN_ID)?.npcTypeId === DUKE_ASLEEP_NPC_ID
    );
  }

  onNpcInteraction({ targetId }: EncounterNpcInteraction, ctx: EncounterContext): void {
    const player = ctx.world.getPlayer();
    const duke = ctx.world.getNpc(targetId);
    if (!player?.alive || !duke?.alive || duke.npcTypeId !== DUKE_ASLEEP_NPC_ID) return;
    const plan = getWardenPlan(duke);
    if (!plan) return;
    if (plan.openingAttackTick !== null) {
      // A Feed on a full meter before Duke wakes. Unreachable with one Feed a tick, since he wakes
      // in his own turn first; kept as the documented reading of duke-awakened-packet-data-1(incomplete).txt:1321–1328
      // (docs/encounters/duke-unverified.md, "Game messages").
      message(ctx, 'Duke is waking up.');
      return;
    }

    if (!player.inventory.some((item) => item?.id === ARDER_MUSCA_POISON_ITEM_ID)) {
      message(ctx, 'You need Arder-musca poison to feed Duke.');
      return;
    }
    // A1:t8–10 and A6:t730–732 show progress on the NPC's health bar and poison splats.
    const amount = Math.min(DUKE_POISON_PER_DOSE, DUKE_POISON_TOLERANCE - plan.poisonToleranceFilled);
    plan.poisonToleranceFilled += amount;
    duke.healthBarVitals = { hp: plan.poisonToleranceFilled, maxHp: DUKE_POISON_TOLERANCE };
    ctx.tickEvents.emit({ type: 'hitsplat_spawned', targetId: duke.id, amount, hitsplatType: 'poison' });
    emitDukeAudio(ctx.tickEvents, 'feed');
    if (plan.poisonToleranceFilled === DUKE_POISON_TOLERANCE) {
      plan.openingAttackTick = ctx.tick + DUKE_WAKE_AFTER_FEED_TICKS + DUKE_FIRST_ATTACK_DELAY_TICKS;
    }
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, { tickEvents }: EncounterPlayerAttackContext): void {
    if (info.targetId !== WARDEN_ID || this.lastIncomingHitTick === info.tick) return;
    this.lastIncomingHitTick = info.tick;
    // One cue per tick with any splat on Duke, zeros included: all 299 such ticks in the server
    // dumps, e.g. duke-awakened-packet-data-2.txt:1256–1268 (three zeros).
    emitDukeAudio(tickEvents, 'dukeHit', DUKE_CENTER_TILE);
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EncounterTickResult {
    const plan = getWardenPlan(actor);
    if (!plan || plan.openingAttackTick === null || !ctx.world.getPlayer()?.alive) return { environmentalDamages: [] };
    const wakeTick = plan.openingAttackTick - DUKE_FIRST_ATTACK_DELAY_TICKS;
    if (actor.npcTypeId === DUKE_ASLEEP_NPC_ID && ctx.tick >= wakeTick) {
      makeDukeAwake(actor);
      scheduleWardenAction(actor, wakeTick, DUKE_FIRST_ATTACK_DELAY_TICKS);
      // The door eyes play their wake animation on the same tick (duke-awakened-packet-data-2.txt:426–441).
      this.doorEyes = { wakeTick };
      this.playPose(ctx.tickEvents, wakeTick, 'wake');
      emitDukeAudio(ctx.tickEvents, 'wake', DUKE_CENTER_TILE);
      // duke-awakened-packet-data-2.txt:420 and -1(incomplete).txt:1361, on the wake tick.
      ctx.tickEvents.emit({
        type: 'game_message',
        kind: 'game',
        segments: [{ text: 'Duke Sucellus awakens...', color: DUKE_AWAKENS_MESSAGE_COLOR }],
      });
    }
    if (ctx.tick < plan.openingAttackTick || ctx.tick < actor.combat.nextActionTick) {
      return { environmentalDamages: [] };
    }

    const hp = actor.vitals.hp;
    const alwaysBile = mechanics[DUKE_ALWAYS_BILE_KEY] === true;
    scheduleWardenAction(actor, ctx.tick, wardenCadence(hp));
    if (plan.bileQueued) {
      plan.bileQueued = false;
      this.beginBile(ctx);
      return { environmentalDamages: [] };
    }

    if (plan.flaresRemaining > 0) {
      this.launchFlare(actor, plan, ctx, alwaysBile);
    } else if (plan.autosSinceGaze === 5) {
      // The gaze comes after five basics and takes six ticks from windup to next action.
      // https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Fight_overview
      this.schedule('gaze', COVER_TILES, ctx.tick + DUKE_GAZE_COVER_CHECK_TICKS + DUKE_GAZE_HIT_DELAY_TICKS);
      this.playPose(ctx.tickEvents, ctx.tick, 'gaze');
      emitDukeAudio(ctx.tickEvents, 'gazeWindup', DUKE_CENTER_TILE);
      scheduleWardenAction(actor, ctx.tick, DUKE_GAZE_DURATION_TICKS);
      plan.autosSinceGaze = 0;
      // The first flare follows three basics after the first Gaze.
      // 20261127-002024-Duke-Sucellus_1.jsonl:5148–5470 (ticks 41–62).
      plan.autosUntilGas ??= 3;
      plan.basicAfterGaze = true;
      message(ctx, 'Freezing gaze. Move behind a pillar.');
    } else if (plan.autosUntilGas === 0 && !plan.basicAfterGaze) {
      // A basic follows Gaze and then the due volley begins.
      // 20261126-232238-Duke.jsonl, ticks 139–150.
      plan.flaresRemaining = hp <= VENTS_HP ? 4 : 1;
      plan.autosUntilGas = wardenGasInterval(hp);
      this.launchFlare(actor, plan, ctx, alwaysBile);
    } else {
      plan.autosSinceGaze++;
      if (plan.autosUntilGas !== null) plan.autosUntilGas = Math.max(0, plan.autosUntilGas - 1);
      plan.basicAfterGaze = false;
      // A same-tick step into cover is too late: 20261126-232238-Duke.jsonl:6911–6937.
      const onLane = isInMeleeLane(ctx.playerPos);
      // Off the lane the same tiles draw either attack (duke-awakened-packet-data-2.txt:12282 and :14574 on (26, 51)).
      if (onLane || this.offRowRandom() < OFF_ROW_MELEE_CHANCE) {
        this.schedule('spikes', MELEE_LANE_TILES, ctx.tick);
        this.schedule('slam', SLAM_TILES, ctx.tick + DUKE_SLAM_IMPACT_DELAY_TICKS);
        this.playPose(ctx.tickEvents, ctx.tick, 'slam', {
          graphics: [
            // Graphic 2439 has its frontal offset baked relative to Duke's center.
            {
              spotAnimId: DUKE_SPOT_ANIMS.npcIcicles,
              target: { kind: 'tile', position: DUKE_CENTER_TILE },
              delayCycles: 0,
              height: 0,
            },
            ...SLAM_TILES.map((position, index) => ({
              spotAnimId: DUKE_GROUND_ICICLES[index],
              target: { kind: 'tile' as const, position },
              delayCycles: 0,
              height: 0,
            })),
          ],
        });
        emitDukeAudio(ctx.tickEvents, 'slamWindup', DUKE_CENTER_TILE);
        // The icicles chip the lane at windup, so an off-row melee chips no one; its shatter still
        // hits the front row two ticks later. None of the four captured off-row melees dealt either.
        if (!onLane) return { environmentalDamages: [] };
        const accuracy = attackAccuracy(dukeFormulaActor(actor), ctx, 'melee_crush');
        return { environmentalDamages: [{ ...HAZARD_DAMAGE.spikes, accuracy }] };
      } else {
        if (!ctx.rollCombat) throw new Error('Duke bolt needs the combat stream');
        const attacker = dukeFormulaActor(actor);
        // The game sends the impact graphic and the block animation at launch, delayed 120 cycles
        // (duke-awakened-packet-data-2.txt:11952 and :12124), so accuracy and damage are decided here.
        // Like any NPC hit, the damage is drawn whether or not the bolt is accurate.
        const accurate = ctx.rollCombat() < attackAccuracy(attacker, ctx, 'magic');
        const damage = resolveDamage([0, calculateNpcMaxHit(attacker, 'magic')], ctx.rollCombat);
        this.boltRolls.set(ctx.tick, { accurate, damage });
        const impactTick = ctx.tick + DUKE_MAGIC_FLIGHT_TICKS;
        this.hazards.push({
          kind: 'magic',
          tiles: [ctx.playerPos],
          impactTick,
          expiresTick: impactTick + 1,
          windupTick: ctx.tick,
        });
        const player = ctx.world.getPlayer();
        const { startCycle, endCycle, ...flight } = DUKE_MAGIC_PROJECTILE;
        this.playPose(ctx.tickEvents, ctx.tick, 'magic', {
          projectiles: player
            ? [
                {
                  ...flight,
                  spotAnimId: DUKE_SPOT_ANIMS.magicProjectile,
                  sourcePosition: DUKE_MOUTH_POSITION,
                  target: boltTarget(player),
                  startDelayCycles: startCycle,
                  endDelayCycles: endCycle,
                },
              ]
            : [],
        });
        emitDukeAudio(ctx.tickEvents, 'magicLaunch', DUKE_CENTER_TILE);
      }
    }
    return { environmentalDamages: [] };
  }

  private playPose(
    tickEvents: TickEvents,
    tick: number,
    clip: DukePose['clip'],
    { graphics = [], projectiles = [] }: Partial<Pick<EncounterVisualBatch, 'graphics' | 'projectiles'>> = {},
  ): void {
    this.pose = { clip, startTick: tick };
    emitEncounterVisual(tickEvents, {
      animations: [{ actorId: WARDEN_ID, clipId: clip, delayCycles: 0 }],
      projectiles,
      graphics,
    });
  }

  private launchFlare(actor: NpcActor, plan: WardenPlan, ctx: EncounterContext, alwaysBile: boolean): void {
    const landingTick = ctx.tick + DUKE_GAS_FLIGHT_TICKS;
    const impactTick = landingTick + DUKE_VENT_ARM_TICKS;
    const hp = actor.vitals.hp;
    const activeTicks = hp <= ENRAGE_HP ? DUKE_ENRAGED_VENT_ACTIVE_TICKS : DUKE_VENT_ACTIVE_TICKS;
    // A grate is blocked from landing through the last active smoke tick.
    // In-flight shots can share it (20261126-232238-Duke.jsonl:5694–5746).
    // A grate is eligible again during the fade (20261127-005253-Duke-Sucellus_2.jsonl:11672–12060).
    const smokingVents = new Set(
      this.hazards
        .filter((hazard) => hazard.kind === 'vent' && hazard.landingTick <= ctx.tick && ctx.tick < hazard.expiresTick)
        .map(({ tiles }) => tiles[4].join(',')),
    );
    this.hazards.push({
      kind: 'vent',
      tiles: square(targetedVent(ctx.playerPos, smokingVents), 1),
      windupTick: ctx.tick,
      landingTick,
      impactTick,
      expiresTick: impactTick + activeTicks,
    });
    this.playPose(ctx.tickEvents, ctx.tick, 'fastMagic');
    emitDukeAudio(ctx.tickEvents, 'ventLaunch', DUKE_CENTER_TILE);
    const firstOfFour = plan.flaresRemaining === 4;
    if (firstOfFour) message(ctx, 'Gas flares. Run south to bait the rest of the volley.');
    plan.flaresRemaining--;
    if (plan.flaresRemaining > 0) {
      // Awakened spit windups around 3:24–3:29: https://www.youtube.com/watch?v=h-Pqf0Y0td4&t=203s
      scheduleWardenAction(actor, ctx.tick, firstOfFour ? 3 : 2);
      return;
    }
    plan.bileQueued = hp <= BILE_HP && (alwaysBile || this.bileRandom() < BILE_CHANCE);
    if (hp <= VENTS_HP) {
      message(ctx, 'Last flare launched.');
      // 20261127-005253-Duke-Sucellus_2.jsonl: bile follows the last flare at 123–127 and 423–426.
      scheduleWardenAction(actor, ctx.tick, wardenCadence(hp) - 1);
    }
  }

  private beginBile(ctx: EncounterContext): void {
    this.bileThroughTick = ctx.tick + BILE_TICKS;
    // 20261126-232238-Duke.jsonl:6554–6590 and :7537–7579.
    this.playPose(ctx.tickEvents, ctx.tick, 'bile');
    // Duke's turn precedes the player's step, so this is the tile the spit is sent to.
    this.pose = { clip: 'bile', startTick: ctx.tick, target: [...ctx.playerPos] };
    emitDukeAudio(ctx.tickEvents, 'bile', DUKE_CENTER_TILE);
    message(ctx, 'Bile is dripping onto the floor. Keep moving to leave the pools behind.');
  }

  private dropBile(ctx: EncounterContext, tile: Coordinate): void {
    if (this.hazards.some((hazard) => hazard.kind === 'bile' && sameTile(hazard.tiles[0], tile))) return;
    this.schedule('bile', [tile], ctx.tick + 1, BILE_POOL_TICKS - 1);
  }

  private schedule(
    kind: Exclude<WardenHazardKind, 'vent'>,
    tiles: readonly Coordinate[],
    impactTick: number,
    duration = 1,
  ): void {
    this.hazards.push({ kind, tiles, impactTick, expiresTick: impactTick + duration });
  }

  private resolveOrb(ctx: EncounterContext, hp: number): EnvironmentalDamage | undefined {
    if (hp > ORB_HP) {
      this.nextOrbTick = null;
      this.nextOrbEastbound = null;
      this.orb = null;
      return;
    }
    this.warnNextOrb(ctx.tick);

    // Contact at the end of one tick deals damage and removes the orb on the next.
    // 20261127-005253-Duke-Sucellus_2.jsonl, ticks 266–267 and 332–333.
    const previousTile = this.orbTile(ctx.tick - 1);
    if (previousTile && this.orb) {
      const hit = sameTile(ctx.playerPos, previousTile);
      const nextTile = this.orbTile(ctx.tick);
      if (hit || !nextTile) {
        // Every removal sounds one tile past the burst in the direction of travel, so a sweep end
        // sounds just outside the lane (20261127-023028-Duke-Sucellus_8.jsonl:9004–9005 for a
        // contact, duke-awakened-packet-data-2.txt:11079–11080 for a sweep end).
        const soundTile: Coordinate = [previousTile[0] + (this.orb.eastbound ? 1 : -1), previousTile[1]];
        this.orb = null;
        this.orbBursts.push({ tick: ctx.tick, tile: previousTile });
        emitDukeAudio(ctx.tickEvents, hit ? 'orbHit' : 'orbEnd', soundTile);
      }
      if (hit) {
        // 35 isolated nonlethal contacts span 25–27. See docs/encounters/duke-unverified.md.
        return { source: ORB_DAMAGE_SOURCE, attackType: 'typeless', baseDamage: [25, 27] };
      }
    }

    if (ctx.tick !== this.nextOrbTick || this.nextOrbEastbound === null) return;
    const eastbound = this.nextOrbEastbound;
    const tile = orbSpawnTile(eastbound);
    this.orb = { startTick: ctx.tick, eastbound };
    this.orbBursts.push({ tick: ctx.tick, tile });
    emitDukeAudio(ctx.tickEvents, 'orbSpawn', tile);
    this.nextOrbTick = ctx.tick + ORB_PERIOD;
    this.nextOrbEastbound = null;
    this.nextOrbRoll = null;
  }

  /** Picks the next orb's side once its warning is due and shows the warning on its spawn tile. */
  private warnNextOrb(tick: number): void {
    if (this.nextOrbTick === null || this.nextOrbEastbound !== null) return;
    const warningTick = this.nextOrbTick - ORB_SPAWN_DELAY_TICKS;
    if (tick < warningTick) return;
    // Both openers and repeated sides are observed. Practice rolls an even chance each spawn.
    this.nextOrbRoll ??= this.orbRandom();
    this.nextOrbEastbound = this.nextOrbRoll < 0.5;
    this.orbWarnings.push({ tick: warningTick, tile: orbSpawnTile(this.nextOrbEastbound) });
  }

  private orbTile(tick: number): Coordinate | null {
    if (!this.orb) return null;
    const distance = tick - this.orb.startTick;
    if (distance < 0 || distance > ORB_LANE.east - ORB_LANE.west) return null;
    return [this.orb.eastbound ? ORB_LANE.west + distance : ORB_LANE.east - distance, ORB_LANE.y];
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    this.emitDueDefeatCue(ctx);
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick && ctx.world.getPlayer()?.alive) {
      this.outcome = { ...this.outcome, phase: 'victory' };
      if (this.perfectKillEligible) message(ctx, 'Perfect kill.');
    }
    const warden = ctx.world.getNpc(WARDEN_ID);
    if (ctx.tick === 1 && warden?.npcTypeId === DUKE_ASLEEP_NPC_ID) {
      message(ctx, 'Feed Duke three Arder-musca poisons to wake him.');
    }
    if (warden?.alive && warden.vitals.hp <= ORB_HP && this.nextOrbTick === null) {
      const openingAttackTick = getWardenPlan(warden)?.openingAttackTick;
      if (openingAttackTick != null && ctx.tick > openingAttackTick) {
        // Count from the HP change, including hits after the NPC band.
        // 20261127-005253-Duke-Sucellus_2.jsonl, ticks 225–228.
        this.nextOrbTick = ctx.tick + ORB_SPAWN_DELAY_TICKS;
        // The first warning plays on the crossing tick (duke-awakened-packet-data-2.txt:10576).
        this.warnNextOrb(ctx.tick);
        message(ctx, 'Orbs of darkness will sweep across the front lane.');
      }
    }
    return [];
  }

  getSnapshot(ctx: EncounterSnapshotContext): Extract<EncounterSnapshot, { kind: typeof DUKE_KIND }> {
    const warden = ctx.world.getNpc(WARDEN_ID);
    const plan = warden ? getWardenPlan(warden) : undefined;
    const fadingEffects = this.hazards.filter(({ expiresTick }) => ctx.tick >= expiresTick);
    const orbTile = this.orbTile(ctx.tick);
    // 20261127-022231-Duke-Sucellus_7.jsonl:9385–9404 shows visible positions between true tiles.
    const orbPreviousTile = orbTile && this.orbTile(ctx.tick - 1);
    return {
      kind: this.kind,
      state: {
        ...(warden?.npcTypeId === DUKE_ASLEEP_NPC_ID
          ? { poisonToleranceFilled: plan?.poisonToleranceFilled ?? 0 }
          : {}),
        bileTicksRemaining: Math.max(0, this.bileThroughTick - ctx.tick),
        enraged: !!warden?.alive && warden.vitals.hp <= ENRAGE_HP,
        perfectKillEligible: this.perfectKillEligible,
      },
      visuals: {
        hazards: this.hazards.filter(({ expiresTick }) => ctx.tick < expiresTick),
        orbTile,
        ...(orbPreviousTile ? { orbPreviousTile } : {}),
        ...(this.orbBursts.length ? { orbBursts: [...this.orbBursts] } : {}),
        ...(this.orbWarnings.length ? { orbWarnings: [...this.orbWarnings] } : {}),
        ...(this.pose ? { pose: this.pose } : {}),
        ...(fadingEffects.length ? { fadingEffects } : {}),
        ...(this.doorEyes.wakeTick !== undefined || this.doorEyes.deathTick !== undefined
          ? { doorEyes: { ...this.doorEyes } }
          : {}),
      },
    };
  }
}
