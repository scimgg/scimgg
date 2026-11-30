import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { getArenaAllowUnboundedFallback, setArenaConfig } from '../../core/constants';
import type { EncounterCommand } from '../../core/encounters/commands';
import type { EncounterModifierSelection } from '../../core/encounters/encounterFactory';
import type { EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, SolHereditSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCommandResult,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterNpcDefeat,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterPracticeRestart,
  EncounterRestartContext,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcAttackRequest,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { NpcDefinitionCollection } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { BEAM_CRYSTAL_ACTOR_PREFIX, COLOSSEUM_SPOTANIMS } from '../../npcs/colosseum/constants';
import { crystalDefinition } from '../../npcs/colosseum/crystal';
import { manticoreDefinition, manticoreHeldOrbs } from '../../npcs/colosseum/manticore';
import { solDefinition } from '../../npcs/colosseum/sol';
import { isInsideArena } from '../../npcs/colosseum/solAttacks';
import { COLOSSEUM_NPC_HIT_EVENT, emitColosseumNpcSound } from '../../npcs/colosseum/soundEvents';
import { warbanderDefinition } from '../../npcs/colosseum/warband';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { beesDefinition } from '../colosseum/modifiers/bees';
import { validateColosseumModifierSet } from '../colosseum/modifiers/definitions';
import { ColosseumMoltenPools } from '../colosseum/modifiers/moltenPools';
import { ColosseumModifierState } from '../colosseum/modifiers/rules';
import { solarflareDefinition } from '../colosseum/modifiers/solarflare';
import { healingTotemDefinition } from '../colosseum/modifiers/totemic';
import { colosseumWaveArenaPlaceholder } from '../colosseum/waves/arena';
import { ColosseumWaveRun } from '../colosseum/waves/ColosseumWaveRun';
import {
  removeVolatilityGibIfDue,
  VOLATILITY_GIB_ACTOR_PREFIX,
  volatilityGibDefinition,
} from '../colosseum/waves/gibs';
import { type ColosseumRunPublicState, DIRECT_SOL_RUN_STATE } from '../colosseum/waves/snapshot';
import { isColosseumStartTileOpen } from '../colosseum/waves/spawnLayout';
import { colosseumWaveSpeciesRegistrations } from '../colosseum/waves/species';
import { COLOSSEUM_MODIFIER_CONFIRMED_EVENT, FIRST_COLOSSEUM_WAVE, SOL_WAVE } from '../colosseum/waves/waveTable';
import { composeSolStageArena, SOL_BOUNDARY_WARRIORS } from './arenaBoundary';
import type { SolBeamRounds } from './beams';
import {
  SOL_ARENA,
  SOL_ARRIVAL,
  SOL_LAND_CLIP,
  SOL_LAND_GRAPHIC_DELAY_CYCLES,
  SOL_PLAYER_START,
  SOL_QUARTET_ACTOR_ID,
  SOL_SOLARFLARE_ACTOR_PREFIX,
} from './constants';
import {
  buildSolHereditControls,
  COLOSSEUM_RETRY_KEY,
  COLOSSEUM_SET_FOLLOWS_SETUP,
  COLOSSEUM_SPAWN_LAYOUT_KEY,
  COLOSSEUM_START_TILE_KEY,
  COLOSSEUM_START_WAVE_KEY,
  type ColosseumOpening,
  type ColosseumSetSource,
  planColosseumOpening,
  resolveColosseumSpawnLayout,
  serializeColosseumRetry,
} from './controls';
import { isSolStageCommand, SOL_ENTRY_MESSAGE, type SolStagePublicState, SolWaveDirector } from './SolWaveDirector';

/** OSRS facing angle: the arrival's move to Sol's arena faces north, toward him (K:3997 `facing`). */
const FACING_NORTH = 1024;

const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();
type SpawnContext = Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'> & {
  tickEvents?: EncounterContext['tickEvents'];
};

/** Sol's stage before he arrives: nothing of his fight is on the floor. */
const NO_SOL_STAGE: SolStagePublicState = {
  phase: 0,
  solarflareTiles: [],
  beeTiles: [],
  dangerTiles: [],
  beamTiles: [],
  beamFiredTiles: [],
  sandTiles: [],
  sandDespawning: false,
  grapple: null,
  tripleHitTicks: [],
  crystalCount: 0,
};

/**
 * One Fortis Colosseum run: waves 1-11 (`ColosseumWaveRun`) flowing into Sol Heredit's wave 12
 * (`SolWaveDirector`), or Sol alone for a direct start (`colosseumStartWave` 12, the default), which
 * keeps the preset modifiers, spawn, seeded stream and timing it always had (C = 0).
 */
export class SolHereditEncounter implements Encounter {
  readonly kind = 'sol_heredit';
  readonly runStartMechanicsKeys = [
    COLOSSEUM_START_WAVE_KEY,
    COLOSSEUM_SPAWN_LAYOUT_KEY,
    COLOSSEUM_START_TILE_KEY,
    COLOSSEUM_RETRY_KEY,
  ] as const;
  /**
   * Where the configured set comes from, as built: the player's own set, which every opening plays
   * as given, or the start wave's default, which every opening resolves from its own start wave, a
   * tick-zero edit's and a reconstruction's alike (fortis-colosseum-policy.md, Configured set).
   */
  private readonly setSource: ColosseumSetSource;
  /**
   * The opening in force (`planColosseumOpening`): Sol at C = 0 with its owned set, or a wave run's
   * first choice. Its configured set is the one the in-fight Modifiers picker opens on, a Retry's run
   * included, whose owned set replaced it.
   */
  private opening: ColosseumOpening;
  private encounterSeed: number;
  /** Sol's seeded stream. Wave runs draw everything else from their own per-wave streams. */
  private random: () => number;
  private readonly definitions = new NpcDefinitionCollection([
    solDefinition.register({ arena: SOL_ARENA }),
    crystalDefinition.register(undefined),
    solarflareDefinition.register(undefined),
    beesDefinition.register(undefined),
    warbanderDefinition.register(undefined),
    healingTotemDefinition.register(undefined),
    volatilityGibDefinition.register(undefined),
    ...colosseumWaveSpeciesRegistrations(),
  ]);
  private modifierState = new ColosseumModifierState();
  /** The run's modifier sand (Volatility III, Reentry), from its first wave through Sol's fight. */
  private pools = new ColosseumMoltenPools();
  private run: ColosseumWaveRun | null = null;
  private director: SolWaveDirector | null = null;
  /** Set once `createNpcs` has put the opening in the world; a start-wave change after it is an edit. */
  private openingInstalled = false;
  /** The tick `hitSoundTargets` belongs to: NPCs whose first splat this tick already chose the hit sound. */
  private hitSoundTick = -1;
  private readonly hitSoundTargets = new Set<string>();
  /** The arena the engine installed, before Sol's fence; wave 12 encloses it at C. */
  private arenaBase: ArenaConfig | null = null;

  /**
   * `modifiers` is the player's own set; `modifiersFollowSetup` builds a run on the start wave's
   * default instead, which carries no set of its own (`ColosseumSetSource`).
   */
  constructor(
    encounterSeed = Math.floor(Math.random() * 0x100000000),
    modifiers: EncounterModifierSelection = {},
    options: { readonly modifiersFollowSetup?: boolean } = {},
  ) {
    this.encounterSeed = seedsSchema.parse({ encounterSeed }).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    const set = validateColosseumModifierSet(modifiers);
    if (options.modifiersFollowSetup === true && Object.keys(set).length > 0) {
      throw new TypeError('A set that follows the setup is resolved from its start wave, so it is given none');
    }
    this.setSource = options.modifiersFollowSetup === true ? COLOSSEUM_SET_FOLLOWS_SETUP : { followsSetup: false, set };
    // A direct Sol start until the run setup says otherwise (`configureRunStart`).
    this.opening = planColosseumOpening({}, this.setSource);
    this.openRun(this.opening);
  }

  /** The run's configured modifier set (see `opening`), which the in-fight Modifiers picker opens on. */
  getConfiguredModifiers(): EncounterModifierSelection {
    return this.opening.configured;
  }

  /** Sol's beam rounds, for tests that stage a round; only while his stage runs. */
  get beams(): SolBeamRounds {
    if (!this.director) throw new Error('Sol Heredit has not arrived');
    return this.director.beams;
  }
  /** When Sol's enrage drip next strikes, for tests; null before he arrives. */
  get nextEnrageSandTick(): number | null {
    return this.director?.nextEnrageSandTick ?? null;
  }

  /**
   * The run setup, from tick 0. Before `createNpcs` it only selects the opening (a Retry's
   * `colosseumRetry` included, a run override the engine keeps until the next reset), whose actors
   * `createNpcs` then supplies; the run keeps the tile it was given (a replay bootstrap's included).
   * A changed start wave once the opening is installed (a tick-zero edit) rebuilds it as a fresh
   * start of the new wave would open: every actor of the old opening goes (Sol, his crystals from a
   * preset, modifier actors), the new stage brings its own pools, Sol's stream and modifier state,
   * and a set that follows the start wave takes the new wave's default. An edit that crosses between
   * the waves and Sol also opens on the new start's tile. A changed start tile alone moves no one,
   * as in the Inferno: it applies from the next fresh start. The spawn layout is the run's from here.
   */
  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx?: EncounterRunStartContext): void {
    const opening = planColosseumOpening(mechanics, this.setSource);
    if (!this.openingInstalled) {
      this.openRun(opening);
    } else if (opening.wave !== this.opening.wave) {
      const crossed = opening.stage !== this.opening.stage;
      // At tick 0 every NPC in the world is the opening's.
      if (ctx) for (const npc of ctx.world.getNpcs()) ctx.despawnNpc(npc.id);
      this.random = mulberry32(this.encounterSeed);
      this.openRun(opening);
      if (ctx) {
        for (const actor of this.createNpcs()) ctx.spawnNpc(actor);
        ctx.world.occupancy.reconcile(ctx.world.actors.values());
        if (crossed) ctx.placePlayer(opening.start);
      }
    }
    this.run?.configureSetup(resolveColosseumSpawnLayout(mechanics), opening.start);
    this.director?.configureRunStart(mechanics);
    this.modifierState.configureRunStart(mechanics);
  }

  /** Sol's start for a direct start; a wave start's chosen tile (`colosseumStartTile`) or its default. */
  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
    return planColosseumOpening(mechanics, this.setSource).start;
  }
  /** A start on a choice (a Retry of wave 12 included) faces east; a direct Sol start keeps the engine's north. */
  getDefaultPlayerFacing(mechanics: Readonly<Partial<MechanicsConfig>>): number | undefined {
    return planColosseumOpening(mechanics, this.setSource).facing;
  }
  getIntroConfig(): null {
    return null;
  }
  getNpcDefinitions(): NpcDefinitionCollection {
    return this.definitions;
  }
  /** The opening's actors: Sol for a direct start; a wave run opens on its choice with none. */
  createNpcs(): NpcActor[] {
    this.openingInstalled = true;
    return this.director ? [this.director.createSol()] : [];
  }
  getSeeds(): Record<string, unknown> {
    return { encounterSeed: this.encounterSeed };
  }
  reset(seeds?: Record<string, unknown>): void {
    this.encounterSeed = seedsSchema.parse(
      seeds ?? { encounterSeed: Math.floor(Math.random() * 0x100000000) },
    ).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.openingInstalled = false;
    this.hitSoundTick = -1;
    this.hitSoundTargets.clear();
    // The same start wave without its Retry until the run setup is configured again.
    this.openRun(planColosseumOpening({ [COLOSSEUM_START_WAVE_KEY]: String(this.opening.wave) }, this.setSource));
  }

  /** Puts `opening` in place: Sol at C = 0 with its owned set, or a wave run's first choice. No world. */
  private openRun(opening: ColosseumOpening): void {
    this.opening = opening;
    this.pools = new ColosseumMoltenPools();
    if (opening.stage === 'sol') {
      this.modifierState = new ColosseumModifierState(opening.owned);
      this.run = null;
      this.director = this.createDirector(0);
      return;
    }
    this.modifierState = new ColosseumModifierState();
    this.director = null;
    this.run = new ColosseumWaveRun({
      encounterSeed: this.encounterSeed,
      startWave: opening.wave,
      configured: opening.owned,
      modifierState: this.modifierState,
      definitions: this.definitions,
      pools: this.pools,
    });
  }

  private createDirector(controlTick: number): SolWaveDirector {
    return new SolWaveDirector({
      controlTick,
      encounterSeed: this.encounterSeed,
      // Read through the field, so the stream is the encounter's own whatever replaces it.
      random: () => this.random(),
      modifiers: this.modifierState.selection,
      definitions: this.definitions,
      pools: this.pools,
    });
  }

  /**
   * Wave 12 after wave 11, before Sol is added (`SOL_ARRIVAL`, relative to control C): the jump
   * message at C-5 and, before the player band so the player's turn starts there, the move to Sol's
   * arena at C-2, facing north as a direct start opens. The wave run fixed C at wave 12's T0 and locked
   * the player's actions through C; the add itself is `startSol`, after the run's post-tick at C.
   */
  private advanceSolArrival(ctx: EncounterContext): void {
    const control = this.run?.solControlTick ?? null;
    if (control === null || this.director !== null) return;
    const offset = ctx.tick - control;
    if (offset === SOL_ARRIVAL.jumpMessage)
      ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: SOL_ENTRY_MESSAGE });
    if (offset === SOL_ARRIVAL.relocate) ctx.teleportPlayer(SOL_PLAYER_START, FACING_NORTH);
  }

  /**
   * Wave 12's control tick: Sol is added with the modifiers now owned, landing (seq 10877 with
   * spotanim 2666 after 15 cycles, 5/5: A:4976, K:3998, M:8273, N:7302, L:3451), and the fence closes.
   * His spawn tick is C, as a direct start's is 0, so the fight from C is the direct one's.
   */
  private startSol(ctx: EncounterContext, controlTick: number): void {
    // The fence's warriors take the tiles of any permanent pool under them: third-party encounter
    // recordings (not redistributed, used by maintainer decision) delete exactly those at C, 4/4.
    this.pools.removeTiles(SOL_BOUNDARY_WARRIORS.map((warrior): Coordinate => [warrior.localX, warrior.localY]));
    this.director = this.createDirector(controlTick);
    const sol = this.director.createSol();
    ctx.spawnNpc(sol);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: sol.id, clipId: SOL_LAND_CLIP, delayCycles: 0 }],
      projectiles: [],
      graphics: [
        {
          spotAnimId: COLOSSEUM_SPOTANIMS.solLand,
          target: { kind: 'attached', actorId: sol.id },
          delayCycles: SOL_LAND_GRAPHIC_DELAY_CYCLES,
          height: 0,
        },
      ],
    });
    setArenaConfig(this.refineArenaConfig(this.arenaBase ?? this.getArenaConfig()), getArenaAllowUnboundedFallback());
  }

  /** Before the cache bake: Sol's floor once his fence stands, else the waves arena's. */
  getArenaConfig(): ArenaConfig {
    if (this.director === null) return colosseumWaveArenaPlaceholder();
    const walkableTiles = new Set<string>();
    for (let x = SOL_ARENA.minX; x <= SOL_ARENA.maxX; x++) {
      for (let y = SOL_ARENA.minY; y <= SOL_ARENA.maxY; y++) {
        if (isInsideArena([x, y], SOL_ARENA)) walkableTiles.add(`${x},${y}`);
      }
    }
    return { bounds: { ...SOL_ARENA, width: 14, height: 14 }, walkableTiles, collisionMap: null };
  }
  /** The descriptor bakes the open waves arena; Sol's fence encloses it from C (A:4976, K:3998). */
  refineArenaConfig(base: ArenaConfig): ArenaConfig {
    this.arenaBase = base;
    return this.director ? composeSolStageArena(base) : base;
  }
  getNpcDamageSourceLabel(sourceId?: string): string {
    if (sourceId === SOL_QUARTET_ACTOR_ID) return 'FremennikWarbandAttack';
    return this.run?.damageLabel(sourceId) ?? 'SolHereditAttack';
  }
  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return buildSolHereditControls().defaultMechanicsConfig;
  }
  getOutcome(): EncounterOutcome {
    return this.director?.getOutcome() ?? { phase: 'active' };
  }
  getEngineRules(): EncounterEngineRules {
    return {
      ...this.modifierState.getEngineRules(),
      validateAttack: (_kind, targetId) =>
        targetId.startsWith(BEAM_CRYSTAL_ACTOR_PREFIX) ||
        targetId.startsWith(SOL_SOLARFLARE_ACTOR_PREFIX) ||
        targetId.startsWith(VOLATILITY_GIB_ACTOR_PREFIX)
          ? false
          : null,
      consumePlayerGuaranteedMaxHit: (ctx) => this.director?.consumePlayerGuaranteedMaxHit(ctx.tick) ?? false,
    };
  }
  acceptsInput(input: EncounterInput): boolean {
    return this.director?.acceptsInput(input) ?? false;
  }

  prepareNpcBand(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    this.director?.prepareNpcBand(ctx, mechanics);
    this.advanceSolArrival(ctx);
  }
  /** Each owner removes only its own dead: the run its wave fighters, Sol's stage his Quartet warbander. */
  removeNpcIfDue(actor: NpcActor, ctx: EncounterContext): void {
    if (removeVolatilityGibIfDue(actor, ctx)) return;
    this.run?.removeNpcIfDue(actor, ctx);
    this.director?.removeNpcIfDue(actor, ctx);
  }
  moveNpc(actor: NpcActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): NpcMovementRequest[] {
    return this.director?.moveNpc(actor, ctx, mechanics) ?? this.run?.moveNpc(actor, ctx) ?? [];
  }
  processNpcTick(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    if (this.director) return this.director.processNpcTick(actor, ctx);
    return this.run?.processNpcTick(actor, ctx) ?? { environmentalDamages: [] };
  }
  releaseNpcKillTurn(actor: NpcActor, ctx: EncounterContext): readonly NpcAttackRequest[] {
    return this.run?.releaseNpcKillTurn(actor, ctx) ?? [];
  }
  resolveHazards(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    // Refresh practice aids before any tick damage, including when toggled during a run.
    this.modifierState.configureRunStart(mechanics);
    if (this.director) return this.director.resolveHazards(ctx, mechanics);
    return this.run?.resolveHazards(ctx) ?? [];
  }
  completeNpcBand(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    const damages = this.run?.completeNpcBand(ctx) ?? [];
    if (this.director) damages.push(...this.director.completeNpcBand(ctx, mechanics));
    return damages;
  }
  /**
   * The waves' post-tick, then Sol's add at C (wave 12's hand-off, `startSol`), then Sol's stage: one
   * added here first acts next tick, as a direct start's Sol first acts on tick 1.
   */
  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    this.run?.processPostTick(ctx);
    const control = this.run?.solControlTick ?? null;
    if (this.director === null && control !== null && ctx.tick >= control) this.startSol(ctx, control);
    this.director?.processPostTick(ctx);
    return [];
  }
  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    this.director?.onNpcDefeated(defeat, ctx, ownership);
  }

  /**
   * The hit sound's cue, once per NPC per tick, decided by the tick's first splat on it: one that deals
   * damage sounds (1,199/1,206 NPC-ticks over A/B/C, the Scythe's three splats sharing one sound), and
   * a tick that opens on a 0 is left silent (only 119/315 of those sound; A:869 opens 0, 16, 2 and is
   * silent). Which sound, if any, is the audio rules' choice by NPC type.
   */
  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, { world, tickEvents }: EncounterPlayerAttackContext): void {
    if (this.hitSoundTick !== info.tick) {
      this.hitSoundTick = info.tick;
      this.hitSoundTargets.clear();
    }
    if (this.hitSoundTargets.has(info.targetId)) return;
    this.hitSoundTargets.add(info.targetId);
    const npc = world.getNpcs().find((candidate) => candidate.id === info.targetId);
    if (npc && info.effectiveDamage > 0) emitColosseumNpcSound(tickEvents, COLOSSEUM_NPC_HIT_EVENT, npc);
  }

  getSnapshot(ctx: EncounterSnapshotContext): SolHereditSnapshot {
    const tiles = (npcs: readonly NpcActor[]) => npcs.map((npc) => [...npc.position] as Coordinate);
    const sol = this.director?.getSnapshotState(ctx) ?? {
      ...NO_SOL_STAGE,
      solarflareTiles: tiles(ctx.world.getNpcs().filter(solarflareDefinition.isActor)),
      beeTiles: tiles(ctx.world.getNpcs().filter(beesDefinition.isActor)),
    };
    const heldOrbs = ctx.world
      .getNpcs()
      .filter(manticoreDefinition.isActor)
      .flatMap((manticore) => manticoreHeldOrbs(manticore, ctx.tick));
    const pools = this.pools.tiles();
    return {
      kind: 'sol_heredit',
      state: {
        ...sol,
        modifiers: this.modifierState.selection,
        doomStacks: this.modifierState.doomStacks,
        run: this.runState(),
        // Omitted while no pool is down, so runs without them snapshot as they did.
        ...(pools.length > 0 ? { moltenPoolTiles: pools } : {}),
        // Omitted for a direct Sol start, so its snapshots stay as they were.
        ...(this.run ? { runSetup: this.run.getSetupState() } : {}),
      },
      visuals: {
        solControlTick: this.director?.controlTick ?? null,
        // Omitted while no orb is held, so a direct Sol start's snapshots stay as they were.
        ...(heldOrbs.length > 0 ? { heldOrbs } : {}),
      },
    };
  }
  private runState(): ColosseumRunPublicState {
    return this.run?.getPublicState() ?? DIRECT_SOL_RUN_STATE;
  }

  executeCommand(
    command: EncounterCommand,
    ctx: EncounterCommandContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterCommandResult | undefined {
    if (command.encounter !== 'sol_heredit') return undefined;
    if (command.type === 'confirm-modifier') {
      const accepted = this.run?.confirm(command, ctx.tick) ?? false;
      // The game's confirm sound (synth 8010) plays on Tk for every accepted choice, never a rejected one.
      return accepted ? { gameEvents: [{ type: COLOSSEUM_MODIFIER_CONFIRMED_EVENT, wave: command.wave }] } : {};
    }
    if (!isSolStageCommand(command) || !this.director) return {};
    return this.director.executeCommand(command, ctx, mechanics);
  }
  /**
   * The practice restarts (docs/encounters/fortis-colosseum-policy.md, Retry and restarts).
   *
   * The layout tool's Start (`go-to-wave`): a fresh run of the saved setup from the wave it names, on
   * the setup's own start tile. As the Inferno's Go, the wave being fought again keeps the run's seed,
   * so an edited layout is tried against the same wave (its warband, reinforcements, offer and the rest
   * of a partial layout); another wave is a new attempt with new seeds.
   *
   * Retry (`retry-wave`, also Ctrl+R): the wave being fought, or the one the intermission leads into,
   * again for this run only, opening on its choice with the set owned before it (`colosseumRetry`),
   * where the player stands, as a start on that wave opens. Wave 12 too: its choice, then the hand-off
   * to Sol. It draws new seeds, as Restart fight does, so random spawns and offers stay random and a
   * saved layout for that wave repeats. A direct Sol start, which has no waves, retries as itself.
   */
  planPracticeRestart(
    command: EncounterCommand,
    mechanics: Readonly<Partial<MechanicsConfig>>,
    ctx: EncounterRestartContext,
  ): EncounterPracticeRestart | undefined {
    if (command.encounter !== 'sol_heredit') return undefined;
    if (command.type === 'retry-wave') {
      if (!this.run) return { runMechanics: { [COLOSSEUM_START_WAVE_KEY]: String(SOL_WAVE) } };
      const target = this.run.retryTarget();
      const runMechanics = {
        [COLOSSEUM_START_WAVE_KEY]: String(target.wave),
        [COLOSSEUM_RETRY_KEY]: serializeColosseumRetry(target.modifiers),
      };
      const startPosition = this.restartStart({ ...mechanics, ...runMechanics }, ctx.playerPos);
      return { runMechanics, ...(startPosition ? { startPosition } : {}) };
    }
    if (command.type !== 'go-to-wave') return undefined;
    const wave = Math.min(SOL_WAVE, Math.max(FIRST_COLOSSEUM_WAVE, Math.round(command.wave)));
    const current = this.run?.getPublicState().wave ?? SOL_WAVE;
    return {
      ...(wave === current ? { encounterSeeds: { encounterSeed: this.encounterSeed } } : {}),
      runMechanics: { [COLOSSEUM_START_WAVE_KEY]: String(wave) },
    };
  }
  /**
   * Restart fight: the player's own start wave and set, opened where they stand, as Retry is, except
   * from Sol's stage (wave 12's jump on, a direct start included), which opens on the destination's
   * default: the jump moved the player there.
   */
  planRestartStart(
    mechanics: Readonly<Partial<MechanicsConfig>>,
    ctx: EncounterRestartContext,
  ): Coordinate | undefined {
    return this.runState().stage === 'sol' ? undefined : this.restartStart(mechanics, ctx.playerPos);
  }
  /**
   * Where a restart into `mechanics` opens: the tile the player stands on, for a run that opens on a
   * choice (waves 1-11, or a Retry of wave 12). A direct Sol start opens on his own tile, and a tile
   * off the waves floor on the default. Undefined: the default.
   */
  private restartStart(mechanics: Readonly<Partial<MechanicsConfig>>, at: Coordinate): Coordinate | undefined {
    const opening = planColosseumOpening(mechanics, this.setSource);
    if (opening.stage === 'sol') return undefined;
    const [defaultX, defaultY] = opening.start;
    if ((at[0] === defaultX && at[1] === defaultY) || !isColosseumStartTileOpen(at)) return undefined;
    return [at[0], at[1]];
  }
  syncBossHp(hp: number, ctx: Pick<EncounterContext, 'world'>): void {
    this.director?.syncBossHp(hp, ctx);
  }
  enterBossHpPhase(hp: number, ctx: SpawnContext): void {
    this.director?.enterBossHpPhase(hp, ctx);
  }
}
