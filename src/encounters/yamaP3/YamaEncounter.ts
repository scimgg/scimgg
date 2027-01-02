import { isNpcBound, type NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { getArenaBounds, getDefaultArenaConfig } from '../../core/constants';
import type { EncounterCommand } from '../../core/encounters/commands';
import type { EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, YamaSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCommandResult,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { CHAT_HIGHLIGHT_COLORS } from '../../core/events/gameMessages';
import { canNpcActThisTurn } from '../../core/npcDeath';
import { pursuePlayer } from '../../core/npcPursuit';
import { NpcDefinitionCollection, type NpcDefinitionContext } from '../../core/npcs';
import { isPartner } from '../../core/players/playerIds';
import { mulberry32 } from '../../core/rng';
import { voidFlareDefinition } from '../../npcs/yama/voidFlare';
import {
  createYamaActor,
  getYamaState,
  markYamaFireballAttack,
  settleYamaFacing,
  YAMA_ACTOR_ID,
  type YamaAttackMechanics,
  yamaDefinition,
} from '../../npcs/yama/yama';
import { CLIENT_CYCLES_PER_TICK } from '../../render/core/animation';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import type { YamaEncounterCommand } from './commands';
import {
  getYamaBeatInfo,
  isSouthOfArenaEntrance,
  PLAYER_INTRO_ANIM_SEQ_ID,
  PLAYER_INTRO_FACING,
  randomLandingPosition,
  YAMA_START_POS,
  YAMA_VICTORY_COMPLETION_DELAY_TICKS,
  YAMA_VICTORY_QUOTES,
  type YamaDuoSide,
} from './constants';
import {
  BASE_YAMA_CONFIG,
  CONTRACT_COMBAT_LEVELS,
  type ResolvedYamaEncounterConfig,
  resolveEncounterConfig,
  type YamaContractConfig,
} from './contractConfig';
import type { YamaEncounterKind } from './contracts';
import { buildYamaControls } from './controls';
import { YamaFireballRuntime } from './fireballRuntime';
import {
  YAMA_MAX_PARTNERS,
  type YamaPlayer,
  yamaDuoSideOf,
  yamaPartyOnCommand,
  yamaPlayersIn,
  yamaPracticeSide,
} from './players';
import { YAMA_PURSUIT } from './pursuit';
import {
  crashesOf,
  createYamaSimulationState,
  toYamaSeedPayload,
  type YamaSeedPayload,
  type YamaSimulationState,
} from './state';
import { YamaVoidFlareCoordinator } from './voidFlareCoordinator';
import { getWaveTiles, isWaveTile } from './waves';

const WAVE_DAMAGE_SOURCE = 'Waves';
/** Sent by all 42 wave hits in the packet captures, with or without a protection prayer to drop. */
const WAVE_HIT_MESSAGE = [
  { text: "You've been injured and can't use protection prayers!", color: CHAT_HIGHLIGHT_COLORS.red },
] as const;

const YAMA_WAVE_FALLBACK_BOUNDS = { minX: 17, maxX: 44, minY: 0, maxY: 45 };

function getNearestWavePosition(playerPos: Coordinate, wavePositions: Coordinate[]): Coordinate {
  let nearest = wavePositions[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const wavePos of wavePositions) {
    const dx = wavePos[0] - playerPos[0];
    const dy = wavePos[1] - playerPos[1];
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = wavePos;
    }
  }
  return nearest;
}

/** The contract's own rules, plus the line every shadow-wave hit sends as it lands. */
function withWaveHitMessage(rules?: EncounterEngineRules): EncounterEngineRules {
  return {
    ...rules,
    onPlayerDamageTaken: (info, ctx) => {
      const result = rules?.onPlayerDamageTaken?.(info, ctx) ?? null;
      if (info.sourceKind !== 'environment' || info.source !== WAVE_DAMAGE_SOURCE) return result;
      return { ...(typeof result === 'string' ? { fail: result } : result), gameMessage: WAVE_HIT_MESSAGE };
    },
  };
}

/**
 * Which of the two ranged styles phase 3 opens on, rolled per fight.
 *
 * In-game it is phase 2's northern glyph color (Shadow means ranged, Fire means magic). A
 * phase-3-only fight has no phase 2, so the roll stands in for it. Do not fix it to a constant:
 * the captures include both openers (Yama captures). The alternation
 * that follows IS fixed, and is handled by the actor's alternating attack count.
 */
export class YamaEncounter implements Encounter {
  public readonly kind: YamaEncounterKind;
  /** The base fight is a duo at most; contracts are solo. */
  public readonly maxPartners: number | undefined;

  private readonly contract: YamaContractConfig;
  private readonly engineRules: EncounterEngineRules;
  private readonly resolvedConfig: ResolvedYamaEncounterConfig;
  private readonly fireballRuntime: YamaFireballRuntime;
  private readonly voidFlareCoordinator: YamaVoidFlareCoordinator;
  private npcDefinitions: NpcDefinitionCollection;
  private state: YamaSimulationState;
  /** Each partner's own rolls, for whether Yama's attacks on it land. */
  private partnerRolls: ReadonlyMap<ActorId, () => number> = new Map();
  private yamaActor: ReturnType<typeof createYamaActor> | null = null;
  /** The user's side as this tick's hazards resolve. */
  private practiceSide: YamaDuoSide = 'player1';
  private attackMechanics: YamaAttackMechanics = { meleeEnabled: false, rangedMagicEnabled: false };

  private sealedArenaConfig: ArenaConfig | null = null;
  private sealedArenaSource: Set<string> | null = null;

  constructor(contract?: YamaContractConfig, encounterSeed?: number) {
    this.contract = contract ?? BASE_YAMA_CONFIG;
    this.engineRules = withWaveHitMessage(this.contract.engineRules);
    this.resolvedConfig = resolveEncounterConfig(this.contract.encounter);
    this.kind = this.contract.kind;
    this.maxPartners = this.contract.contractId === null ? YAMA_MAX_PARTNERS : undefined;
    this.fireballRuntime = new YamaFireballRuntime(
      YAMA_ACTOR_ID,
      this.resolvedConfig.attackPattern,
      this.resolvedConfig.fireballs.damage,
      this.contract.contractId === null,
    );
    this.voidFlareCoordinator = new YamaVoidFlareCoordinator(this.resolvedConfig.voidFlares);
    this.state = createYamaSimulationState(
      { waves: this.resolvedConfig.waves },
      encounterSeed === undefined ? { source: 'constructor' } : { source: 'constructor', encounterSeed },
    );
    this.npcDefinitions = this.createNpcDefinitions();
  }

  getOutcome(): EncounterOutcome {
    return this.state.lifecycle.outcome;
  }

  getDefaultPlayerStart(): Coordinate {
    return randomLandingPosition() as Coordinate;
  }

  getIntroConfig(): { facingAngle: number; animationSeqId: number } | null {
    return { facingAngle: PLAYER_INTRO_FACING, animationSeqId: PLAYER_INTRO_ANIM_SEQ_ID };
  }

  createNpcs(_playerStart: Coordinate): NpcActor[] {
    this.yamaActor = createYamaActor({
      position: [...YAMA_START_POS] as Coordinate,
      hp: this.resolvedConfig.boss.hp,
      maxHp: this.resolvedConfig.boss.maxHp,
      openingStyle: this.state.run.openingStyleSeed,
      levelOverrides: this.contract.contractId === null ? undefined : CONTRACT_COMBAT_LEVELS,
      // Normal Yama: 225 Defence, at most 80 levels drained. Phase 3 raises bonuses, not levels.
      // https://oldschool.runescape.wiki/w/Yama?oldid=15337263#Fight_overview
      // The same absolute 145 on contracts is inferred from "stat draining effects which reference Yama's maximum stats
      // only consider his normal form" (/w/Yama, rev 15437789). The wiki's DPS calculator has no floor there, and the
      // recordings cannot tell. Contracted Yama can be drained, against the wiki's list of immune monsters: recorded.
      // docs/encounters/yama-facts-spec.md §2.3.
      defenceDrainFloor: 145,
      // "His Attack and Strength stats can be drained 120/150 levels respectively to a cap of 200"
      // (/w/Yama, rev 15437789): normal Yama's 320 and 350. The same 200 on contracts is simulator policy.
      attackStrengthDrainFloor: 200,
    });
    // Phase-3 Yama is "internally considered bound to prevent moving" (/w/Blue_Moon_spear § Changes,
    // 29 October 2025), so Break Shackles can release him into the pursuit below. Sensory clouding
    // already pursues and starts unbound.
    if (!this.resolvedConfig.pursuit) this.yamaActor.indefinitelyBound = true;
    return [this.yamaActor];
  }

  reset(seeds?: Record<string, unknown>): void {
    this.state = createYamaSimulationState(
      { waves: this.resolvedConfig.waves },
      seeds === undefined ? { source: 'reset' } : { source: 'reset', seeds },
    );
    this.yamaActor = null;
    this.attackMechanics = { meleeEnabled: false, rangedMagicEnabled: false };
    this.npcDefinitions = this.createNpcDefinitions();
  }

  getSeeds(): YamaSeedPayload {
    return toYamaSeedPayload(this.state);
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.npcDefinitions;
  }

  /**
   * "Yama will always attempt to attack with melee (non-stop pursuit), including in phase 3
   * regardless of the player's mainhand weapon" (wiki, Contract of sensory clouding § Contract
   * details). Every other variant holds him with an open-ended bind (`createNpcs`) until something
   * releases it, after which he pursues the same way (capture
   * yama-bluemoonspear-full-session-packet-data.txt).
   * A bound Yama is not asked for a route at all, so a hold draws nothing from `pursuitRng`.
   * With two players he goes for the one he faces.
   */
  moveNpc(actor: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    if (
      actor.id !== YAMA_ACTOR_ID ||
      !canNpcActThisTurn(actor, ctx.tick) ||
      isNpcBound(actor, ctx.tick) ||
      this.state.lifecycle.defeated
    )
      return [];
    const pursued = settleYamaFacing(actor, ctx.world)?.position ?? ctx.playerPos;
    return pursuePlayer(actor, pursued, this.state.run.pursuitRng, YAMA_PURSUIT);
  }

  resolveHazards(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    this.state.waveHitsDue = [];
    if (this.state.lifecycle.defeated) return [];
    const damages: EnvironmentalDamage[] = [];
    const players = yamaPlayersIn(ctx);
    this.state.waveHitsDue = this.decideWaveHits(ctx.tick, players, mechanicsEnabled);

    this.voidFlareCoordinator.drainPendingImpacts(this.state.voidFlares, ctx, players, damages);
    this.practiceSide = yamaPracticeSide(mechanicsEnabled);
    const player = ctx.world.getPlayer();
    if (player?.alive) {
      const definitionContext = this.toNpcDefinitionContext(ctx);
      for (const actor of ctx.world.getNpcs()) {
        damages.push(...this.npcDefinitions.resolveLocalEffects(actor, definitionContext));
      }
    }

    this.fireballRuntime.resolveHazards(this.state.fireballs, ctx, {
      mechanics: mechanicsEnabled,
      players,
      damages,
      waveHitsDue: this.state.waveHitsDue,
    });
    return damages;
  }

  /**
   * Shadow waves catch whoever starts the tick on one, but land in `processPostTick`, after his own attacks:
   * an attack landing on the same tick still meets the overhead the wave then drops (5 of 5 in the packet
   * captures, `docs/encounters/yama-facts-spec.md`, "Shadow waves and protection prayers").
   */
  private decideWaveHits(
    tick: number,
    players: readonly YamaPlayer[],
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): EnvironmentalDamage[] {
    if (!mechanicsEnabled.waves) return [];
    const { waves } = this.resolvedConfig;
    return players
      .filter(
        ({ id, position: [x, y] }) =>
          tick !== crashesOf(this.state.fireballs, id).shadowWaveImmunityTick &&
          isWaveTile(x, y, tick, this.state.run.waveConfig),
      )
      .map(({ id, position }) => ({
        baseDamage: waves.damage,
        attackType: 'typeless',
        source: WAVE_DAMAGE_SOURCE,
        targetId: id,
        playerPosition: [...position] as Coordinate,
        disablesProtectionPrayersForTicks: waves.prayerLockoutTicks,
      }));
  }

  /** Yama's turn: his swing. Void flares have no turn of their own; their fuse runs in `resolveHazards`. */
  processNpcTick(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanicsEnabled: Partial<MechanicsConfig>,
  ): EncounterTickResult {
    if (actor.id !== YAMA_ACTOR_ID || this.state.lifecycle.defeated) return { environmentalDamages: [] };
    this.setAttackMechanics(mechanicsEnabled, ctx);
    return this.npcDefinitions.tick(actor, this.toNpcDefinitionContext(ctx));
  }

  completeNpcBand(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.state.lifecycle.outcome.phase === 'resolving' && ctx.tick >= this.state.lifecycle.outcome.completionTick) {
      this.state.lifecycle.outcome = { ...this.state.lifecycle.outcome, phase: 'victory' };
    }
    // The flares his last beat decided, once every flare's hit queue has run: a flare killed anywhere in
    // this band frees its slot and tile first, as when kills resolved before NPC actions. A Yama killed in
    // his own hit pass still drops them.
    if (!this.state.lifecycle.defeated) this.spawnPendingVoidFlares(ctx, mechanicsEnabled);
    return [];
  }

  /**
   * The void flare shares its tick with the attack it belongs to. The beat one tick earlier only
   * DECIDES the attack (it has to, because whether he swings depends on where each player stands after moving); the
   * swing and its flare both land on this tick. Spawned in `completeNpcBand`, apart from the attack guard,
   * so a suppressed or disabled swing still drops its flare on the right tick. Confirmed by capture `yama-packet-data.txt`.
   */
  private spawnPendingVoidFlares(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): void {
    this.voidFlareCoordinator.processPendingSpawns(this.state.voidFlares, ctx, mechanicsEnabled.voidFlares === true);
  }

  processPostTick(ctx: EncounterContext, mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    // Taken before the check below: the hits land even on the tick he dies. The engine skips a player who
    // died earlier in the tick.
    const waveHits = this.state.waveHitsDue;
    this.state.waveHitsDue = [];
    if (this.state.lifecycle.defeated) return waveHits;
    const beatInfo = getYamaBeatInfo(ctx.tick, this.resolvedConfig.attackPattern);
    const yama = ctx.world.getNpc(YAMA_ACTOR_ID);
    this.setAttackMechanics(mechanicsEnabled, ctx);
    if (yama) this.npcDefinitions.postTick(yama, this.toNpcDefinitionContext(ctx));
    const yamaState = yama ? getYamaState(yama) : null;
    if (mechanicsEnabled.waves) {
      const bounds = this.getArenaConfig().bounds ?? getArenaBounds() ?? YAMA_WAVE_FALLBACK_BOUNDS;
      const waveTiles = getWaveTiles(
        ctx.tick,
        bounds.minX,
        bounds.maxX,
        bounds.minY,
        bounds.maxY,
        this.state.run.waveConfig,
      );
      if (waveTiles.length > 0) {
        const wavePositions = waveTiles.map((tile) => [tile.x, tile.y] as Coordinate);
        ctx.tickEvents.emit({
          type: 'wave_activated',
          position: getNearestWavePosition(ctx.playerPos, wavePositions),
          wavePositions,
        });
      }
    }

    const snapAttackStarted = this.fireballRuntime.processPostTick(this.state.fireballs, ctx, {
      beatInfo,
      // One swing takes the place of both players' crashes, whoever drew it.
      didMeleeThisTick: yamaState?.didPlanMelee === true,
      mechanics: mechanicsEnabled,
      players: yamaPlayersIn(ctx),
    });
    if (snapAttackStarted) {
      if (yama) markYamaFireballAttack(yama, ctx.tick);
    }

    this.voidFlareCoordinator.processPostTick(this.state.voidFlares, ctx, {
      enabled: mechanicsEnabled.voidFlares === true,
      beatInfo,
      didMeleeThisTick: yamaState?.didPlanMelee === true,
    });

    return waveHits;
  }

  getSnapshot(ctx: Pick<EncounterSnapshotContext, 'tick' | 'mechanics'>): YamaSnapshot {
    const yamaState = this.yamaActor ? getYamaState(this.yamaActor) : null;
    return {
      kind: this.kind,
      state: {
        contractId: this.contract.contractId,
        firstRangeMageType: yamaState?.openingStyle ?? this.state.run.openingStyleSeed,
        lastAttackKind: yamaState?.latestAttackKind ?? null,
        lastAttackTick: yamaState?.latestAttackTick ?? null,
        waveConfig: this.state.run.waveConfig,
        attackPattern: this.resolvedConfig.attackPattern,
      },
      visuals: this.fireballRuntime.buildVisuals(this.state.fireballs, {
        tick: ctx.tick,
        defeated: this.state.lifecycle.defeated,
        mechanics: ctx.mechanics,
      }),
    };
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== YAMA_ACTOR_ID || this.state.lifecycle.defeated) return;

    this.state.lifecycle.defeated = true;
    this.fireballRuntime.clearForDefeat(this.state.fireballs);
    this.voidFlareCoordinator.clearForDefeat(this.state.voidFlares, ctx, defeat.tick);
    ctx.world.removePendingHitsBySource(YAMA_ACTOR_ID);

    // Deterministic per encounter so replays match.
    const quoteRng = mulberry32(this.state.run.encounterSeed ^ 0x5941_4d41);
    const quoteIndex = Math.floor(quoteRng() * YAMA_VICTORY_QUOTES.length);
    ctx.tickEvents.emit({
      type: 'overhead_text',
      anchor: { kind: 'actor', actorId: YAMA_ACTOR_ID },
      overheadText: YAMA_VICTORY_QUOTES[quoteIndex],
      // Deliberately not an NPC's 100-cycle chat (`NPC_OVERHEAD_TEXT_CYCLES`): the line stays up for the
      // simulator's whole wait before it completes the fight, a presentation choice tied to that delay,
      // not a captured game timing.
      durationCycles: YAMA_VICTORY_COMPLETION_DELAY_TICKS * CLIENT_CYCLES_PER_TICK,
    });

    if (ownership === 'encounter-owned') {
      this.state.lifecycle.outcome = {
        phase: 'resolving',
        decisiveTick: defeat.tick,
        completionTick: defeat.tick + YAMA_VICTORY_COMPLETION_DELAY_TICKS,
        primaryActorId: YAMA_ACTOR_ID,
        completionActorIds: [YAMA_ACTOR_ID],
      };
    }
  }

  getEngineRules(): EncounterEngineRules {
    return this.engineRules;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return buildYamaControls(this.contract).defaultMechanicsConfig;
  }

  getNpcDamageSourceLabel(): string {
    return 'YamaAttack';
  }

  getArenaConfig(): ArenaConfig {
    // The fight seals the arena entrance (tile (31, 19)): every tile on or south
    // of that line is removed from the walkable set, so isWalkableTile() — the
    // single gate the pathfinder (findPath/findPathToNpc) and step validation
    // (canMoveInDirection) consult — rejects them, making the area south of the
    // entrance non-walkable and non-pathable. Memoized on the source set identity
    // so per-tick / reset callers don't rebuild the set every call.
    const base = getDefaultArenaConfig();
    if (!base.walkableTiles) {
      return base;
    }
    if (this.sealedArenaConfig && this.sealedArenaSource === base.walkableTiles) {
      return this.sealedArenaConfig;
    }
    const walkableTiles = new Set<string>();
    for (const key of base.walkableTiles) {
      const y = Number(key.slice(key.indexOf(',') + 1));
      if (!isSouthOfArenaEntrance(y)) {
        walkableTiles.add(key);
      }
    }
    this.sealedArenaSource = base.walkableTiles;
    this.sealedArenaConfig = { ...base, walkableTiles };
    return this.sealedArenaConfig;
  }

  executeCommand(
    command: EncounterCommand,
    ctx: EncounterCommandContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterCommandResult | undefined {
    if (command.encounter !== 'yama_p3') return undefined;
    return this.executeYamaCommand(command, ctx, mechanics);
  }

  private executeYamaCommand(
    command: YamaEncounterCommand,
    ctx: EncounterCommandContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterCommandResult {
    switch (command.type) {
      case 'spawn-fireball':
        if (!this.state.lifecycle.defeated) {
          this.fireballRuntime.spawnManualBurst(this.state.fireballs, { tick: ctx.tick, mechanics });
        }
        return {};
      case 'spawn-void-flare': {
        if (this.state.lifecycle.defeated) return {};
        const event = this.voidFlareCoordinator.spawnDebug(this.state.voidFlares, {
          tick: ctx.tick,
          world: ctx.world,
          spawnNpc: ctx.spawnNpc,
          party: yamaPartyOnCommand(ctx),
        });
        return event ? { gameEvents: [event] } : {};
      }
      default: {
        const exhaustive: never = command;
        return exhaustive;
      }
    }
  }

  private createNpcDefinitions(): NpcDefinitionCollection {
    return new NpcDefinitionCollection([
      yamaDefinition.register({
        attackPattern: this.resolvedConfig.attackPattern,
        meleeDamage: this.resolvedConfig.autoAttacks.meleeDamage,
        rangedMagicDamage: this.resolvedConfig.autoAttacks.rangedMagicDamage,
        meleePrayerReduction: this.resolvedConfig.autoAttacks.meleePrayerReduction,
        rangedMagicPrayerReduction: this.resolvedConfig.autoAttacks.rangedMagicPrayerReduction,
        wretchedStrength: this.resolvedConfig.autoAttacks.wretchedStrength,
        accuracyRandom: (targetId) => (this.partnerRolls.get(targetId) ?? this.state.run.accuracyRng)(),
        getMechanics: () => this.attackMechanics,
      }),
      voidFlareDefinition.register({
        damageSeed: this.state.fireballs.seed,
        explosionDamage: this.resolvedConfig.voidFlares.explosionDamage,
        getBoss: ({ world }) => world.getNpc(YAMA_ACTOR_ID),
        scheduleImpact: (impact) => this.state.voidFlares.pendingImpacts.push(impact),
        // The roll of the one whose Shadow Crash runs NE-SW, or of the only one left.
        healsBy: (hits) =>
          hits.find(({ targetId }) => yamaDuoSideOf(targetId, this.practiceSide) === 'player2') ?? hits[0],
      }),
    ]);
  }

  /** What Yama's definition reads of this tick through its configuration. */
  private setAttackMechanics(mechanics: Partial<MechanicsConfig>, { party }: Pick<EncounterContext, 'party'>): void {
    this.partnerRolls = new Map(
      party.filter(({ actor }) => isPartner(actor)).map(({ id, rollCombat }) => [id, rollCombat]),
    );
    this.attackMechanics = {
      meleeEnabled: mechanics.yamaMelee === true,
      rangedMagicEnabled: mechanics.yamaMageRange === true,
      // Only in place of a Shadow Crash that is switched off: with it on, the beat is the crash.
      attackOnShadowCrashBeats: mechanics.yamaAttackOnShadowCrashBeats === true && mechanics.fireballs !== true,
    };
  }

  private toNpcDefinitionContext(ctx: EncounterContext): NpcDefinitionContext {
    return { ...ctx, random: this.state.run.accuracyRng };
  }
}
