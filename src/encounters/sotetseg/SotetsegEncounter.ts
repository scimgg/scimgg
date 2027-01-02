import { z } from 'zod';
import { clearBurnStacks, type NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import { didPrayCorrectly } from '../../core/combat/damageCalculation';
import { resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { isHealthHeld } from '../../core/combat/npcHealthHold';
import { chebyshevDistance, exactBearing } from '../../core/coordinates';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterLocInteraction,
  EncounterLocInteractionTarget,
  EncounterNpcDefeat,
  EncounterPartyMember,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  ImmediateNpcImpact,
  NpcMovementRequest,
} from '../../core/encounters/types';
import {
  type EncounterGraphicTarget,
  emitEncounterVisual,
  type NpcProjectileCue,
} from '../../core/events/encounterVisual';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import { mulberry32 } from '../../core/rng';
import { requireMonsterFormulaStats } from '../../data/monsterData';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import type { Coordinate, MechanicsConfig, NpcAttackTimer } from '../../types/simulation';
import { effectiveRaidScale, RAID_SCALE_KEY } from '../raidScale';
import { sotetsegPlaceholderArena } from './arena';
import {
  distanceToSotetseg,
  SOTETSEG_ATTACK_RANGE,
  SOTETSEG_ATTACK_SPEED,
  SOTETSEG_BALL_FLIGHT,
  SOTETSEG_BALL_MESSAGE_COLOR,
  SOTETSEG_BALL_RECOVERY,
  SOTETSEG_BALL_SHOT,
  SOTETSEG_BOUNDS,
  SOTETSEG_DEFENCE_FLOOR,
  SOTETSEG_FIRST_ATTACK,
  SOTETSEG_HP_BY_SCALE,
  SOTETSEG_ID,
  SOTETSEG_KIND,
  SOTETSEG_LOC_INTERACTIONS,
  SOTETSEG_MAX_RAID_SCALE,
  SOTETSEG_MAZE_GAZE,
  SOTETSEG_MAZE_RECOVERY,
  SOTETSEG_MAZE_SHARES,
  SOTETSEG_MAZE_TELEPORT,
  SOTETSEG_MELEE_CHANCE,
  SOTETSEG_MELEE_MAX_HIT,
  SOTETSEG_NPC_ID,
  SOTETSEG_ORB_FLIGHT,
  SOTETSEG_ORB_MAX_HIT,
  SOTETSEG_ORB_SHOT,
  SOTETSEG_ORB_SPLIT,
  SOTETSEG_ORBS_BEFORE_BALL,
  SOTETSEG_PORTAL_DELAY,
  SOTETSEG_PORTAL_KEY,
  SOTETSEG_PRAYER_LOCKOUT,
  SOTETSEG_ROOM_CYCLE,
  SOTETSEG_RUNNER_CHIP_DAMAGE,
  SOTETSEG_RUNNER_CHIP_DELAY,
  SOTETSEG_RUNNER_CHIP_INTERVAL,
  SOTETSEG_RUNNER_RETURN,
  SOTETSEG_RUNNER_START,
  SOTETSEG_SIZE,
  SOTETSEG_SOUND_EVENT,
  SOTETSEG_SPLIT_AFTER_ORB,
  SOTETSEG_SPOTS,
  SOTETSEG_TEAM_START,
  SOTETSEG_TELEPORT_SEQ,
  SOTETSEG_TILE,
  SOTETSEG_TORNADO_DAMAGE,
  SOTETSEG_TORNADO_FIRST_ROW,
  SOTETSEG_TORNADO_IDS,
  SOTETSEG_TORNADO_NPC_ID,
  SOTETSEG_TORNADO_SIZE,
  SOTETSEG_TORNADO_SPLASH_REACH,
  SOTETSEG_TORNADO_SPLASHES,
  SOTETSEG_WORDS_LEAVE,
  SOTETSEG_WORDS_STAY,
  SOTETSEG_WRONG_TILE_REACH,
  type SotetsegSound,
  sotetsegBallShare,
  sotetsegHpAt,
  sotetsegSplitFlight,
  sotetsegSplitShot,
  sotetsegTornadoSplash,
  sotetsegWrongTileDamage,
  sotetsegWrongTileSplash,
} from './constants';
import {
  marksSotetsegMistakes,
  readSotetsegMazeRole,
  readSotetsegStart,
  SOTETSEG_CONTROLS,
  SOTETSEG_MAZE_ROLE_KEY,
  SOTETSEG_PRACTICE_PHASES,
  SOTETSEG_START_KEY,
  type SotetsegMazeRole,
  type SotetsegStart,
} from './controls';
import { drawMazePath, isInShadowRealm, isOnMaze, MAZE_LAST_Y, mazeRow, tileKey, toArenaTile } from './maze';
import { SOTETSEG_MAX_PARTNERS, sotetsegPlayerStart } from './players';
import {
  type SotetsegBelow,
  type SotetsegLight,
  type SotetsegMaze,
  type SotetsegSummons,
  sotetsegRoomTick,
} from './snapshot';

const NO_ACTION: EncounterTickResult = { environmentalDamages: [] };
/** Towards the entrance. */
const FACING_SOUTH = 0;
const FACING_NORTH = 1024;
const FACING_EAST = 1536;
const DEATH_TICKS = 4;
/** Until nothing of the white light is left once it begins to go: the runner's words go last. */
const LIGHT_TICKS = Math.ceil((SOTETSEG_WORDS_STAY + SOTETSEG_WORDS_LEAVE) / 30);
const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();
const drawSeed = (): number => Math.floor(Math.random() * 0x100000000);

type OrbStyle = 'magic' | 'range';
type Orb = {
  readonly style: OrbStyle;
  readonly targetId: ActorId;
  readonly lands: number;
  /** The tick his own shot splits on; null for what it splits into. */
  readonly splitsOn: number | null;
};
type Ball = { readonly targetId: ActorId; readonly lands: number; readonly hpBefore: Map<ActorId, number> };
type WrongTileHit = { readonly targetId: ActorId; readonly damage: (hp: number) => number };
function wrongTileDamages(
  hits: readonly WrongTileHit[],
  living: readonly EncounterPartyMember[],
): EnvironmentalDamage[] {
  return hits.flatMap(({ targetId, damage }): EnvironmentalDamage[] => {
    const member = living.find(({ id }) => id === targetId);
    if (!member) return [];
    const baseDamage = damage(member.actor.vitals.hp);
    return [{ targetId, source: 'Sotetseg maze', attackType: 'typeless', baseDamage }];
  });
}
/** All of a maze's tornadoes: they are on the same tiles and strike on the same ticks. */
type Tornado = {
  /** Their place on the path. */
  readonly at: number;
  /** The tick they last struck on; they are back at the start of the path on the next. */
  readonly struckOn: number | null;
};
type Maze = SotetsegMaze & {
  readonly mistakes: readonly Coordinate[];
  /** Which of the two mazes the user last got past: a lone player has both to cross. */
  readonly crossed: 'below' | 'arena' | null;
  /** 1 or 2, the first or the second, and so how many tornadoes it has. */
  readonly number: number;
  readonly safe: ReadonlySet<string>;
  /** Nobody else was alive as it started: the runner has the arena's maze to cross too. */
  readonly isAlone: boolean;
  readonly tornado: Tornado | null;
  /** Who the last tick's wrong tiles still hurt, and by which rule. */
  readonly pending: readonly WrongTileHit[];
};
/** Whether `tile` of the arena is one of the maze's wrong ones. */
const isWrongTile = ({ safe }: Maze, tile: Coordinate): boolean => isOnMaze(tile) && !safe.has(tileKey(tile));
/** The runner's own stay below, which the maze neither ends nor waits for. */
type Below = SotetsegBelow & {
  /** The partners out of the user's sight: the runner, or everyone else when the user runs. */
  readonly hidden: readonly ActorId[];
  readonly returnsTo: Coordinate;
  /** The tick they step into the portal on, once they are in front of it. */
  readonly leavesOn: number | null;
};
/** From the tornado's south-west tile to its middle one. */
const TORNADO_REACH = (SOTETSEG_TORNADO_SIZE - 1) / 2;

/** The bearing of a point from his middle. */
function bearingFrom(boss: NpcActor, [x, y]: Coordinate): number {
  const [centerX, centerY] = npcProjectileSource(boss);
  return exactBearing(x - centerX, y - centerY);
}

/** He keeps his own clock, so the attack timer asks the fight for it. */
const definition = createNpcDefinition<Record<string, never>, { attackTimer(): NpcAttackTimer | null }>({
  id: SOTETSEG_ID,
  move: false,
  attackTimer: ({ actor, config }) => (actor.alive ? config.attackTimer() : null),
});

function createNpc(form: {
  id: string;
  npcTypeId: number;
  position: Coordinate;
  size: number;
  hp: number;
  role: 'boss' | 'npc';
  tick: number;
}): NpcActor {
  const { hp, tick, ...rest } = form;
  return {
    ...rest,
    archetypeId: 'Sotetseg',
    kind: 'npc',
    position: [...form.position],
    previousPosition: [...form.position],
    alive: true,
    facing: 0,
    history: new Map(),
    spawnTick: tick,
    vitals: { hp, maxHp: hp },
    combat: {
      attackSpeed: SOTETSEG_ATTACK_SPEED,
      attackRange: 0,
      attackStyle: 'typeless',
      targetId: null,
      nextActionTick: 0,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

/**
 * Normal Mode Sotetseg (docs/encounters/sotetseg-facts-spec.md). The chosen runner goes through the Shadow Realm's copy
 * of the maze. The maze is kept in the arena's tiles for both.
 */
export class SotetsegEncounter implements Encounter {
  readonly kind = SOTETSEG_KIND;
  readonly maxPartners = SOTETSEG_MAX_PARTNERS;
  readonly runStartMechanicsKeys = [SOTETSEG_START_KEY, RAID_SCALE_KEY];

  private raidScale = 1;
  private start: SotetsegStart = 'range';
  private mazeRole: SotetsegMazeRole = 'random';
  private encounterSeed: number;
  private random: () => number;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private nextAttack = SOTETSEG_FIRST_ATTACK;
  private orbsShot = 0;
  private orbs: Orb[] = [];
  private ball: Ball | null = null;
  private mazesBegun = 0;
  /** Between his hitpoints reaching a maze and its teleport. */
  private summons: SotetsegSummons | null = null;
  private maze: Maze | null = null;
  private below: Below | null = null;
  private light: SotetsegLight | null = null;
  private cueCutBeforeTick: number | null = null;
  /** The runner of a maze that was broken off, to be brought back up on the next tick. */
  private strandedRunner: ActorId | null = null;
  /** The first tick he turns to a player on; until then he looks at the entrance. */
  private watchesFrom = SOTETSEG_FIRST_ATTACK - 1;
  /** The last tick he turned to whoever he was to attack. */
  private turnedOn: number | null = null;
  private readonly definitions = new NpcDefinitionCollection([
    definition.register({
      attackTimer: () =>
        this.summons === null && this.maze === null
          ? { nextAttackTick: this.nextAttack, attackSpeed: SOTETSEG_ATTACK_SPEED }
          : null,
    }),
  ]);
  /** What names the hit being dealt, while it is one of his projectiles. */
  private landing: string | null = null;
  /** The room is older than the fight, so where its cycle is differs from run to run. */
  private roomOffset: number;
  /** The same for the clock of the runner's damage. */
  private chipOffset: number;

  constructor(encounterSeed = drawSeed()) {
    this.encounterSeed = encounterSeed >>> 0;
    this.random = mulberry32(this.encounterSeed);
    this.roomOffset = this.drawRoomOffset();
    this.chipOffset = this.drawChipOffset();
  }

  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
    return sotetsegPlayerStart(mechanics);
  }

  getIntroConfig(): null {
    return null;
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    // The run's partners are in the world before it is set up.
    const raidScale = effectiveRaidScale(mechanics, ctx.world.getPlayers().length, SOTETSEG_MAX_RAID_SCALE);
    const start = readSotetsegStart(mechanics[SOTETSEG_START_KEY]);
    if (raidScale === this.raidScale && start === this.start) return;
    const movesPlayer = (start === 'maze') !== (this.start === 'maze');
    this.raidScale = raidScale;
    this.start = start;
    if (!ctx.world.getNpc(SOTETSEG_ID)) return;
    ctx.despawnNpc(SOTETSEG_ID);
    if (movesPlayer) ctx.placePlayer(this.getDefaultPlayerStart(mechanics));
    // Whatever a practice jump had set up was the replaced boss's.
    this.openFight();
    for (const npc of this.createNpcs()) ctx.spawnNpc(npc);
  }

  createNpcs(): NpcActor[] {
    const maxHp = SOTETSEG_HP_BY_SCALE[this.raidScale - 1];
    // A maze start opens at the hitpoints that set the first one off.
    const hp = this.start === 'maze' ? sotetsegHpAt(maxHp, SOTETSEG_MAZE_SHARES[0]) : maxHp;
    return [
      definition.createActor(
        {
          ...createNpc({
            id: SOTETSEG_ID,
            npcTypeId: SOTETSEG_NPC_ID,
            position: SOTETSEG_TILE,
            size: SOTETSEG_SIZE,
            hp: maxHp,
            role: 'boss',
            tick: 0,
          }),
          vitals: { hp, maxHp },
          formulaStats: requireMonsterFormulaStats(SOTETSEG_NPC_ID),
          defenceDrainFloor: SOTETSEG_DEFENCE_FLOOR,
          immuneToLifeLeech: true,
          alwaysShowHealthBar: true,
        },
        {},
      ),
    ];
  }

  reset(seeds?: Record<string, unknown>): void {
    this.encounterSeed = seedsSchema.parse(seeds ?? { encounterSeed: drawSeed() }).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.roomOffset = this.drawRoomOffset();
    this.chipOffset = this.drawChipOffset();
    this.openFight();
  }

  /** Everything as it is before the first tick, but for what the seed decides. */
  private openFight(): void {
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.nextAttack = SOTETSEG_FIRST_ATTACK;
    this.orbsShot = 0;
    this.orbs = [];
    this.ball = null;
    this.mazesBegun = 0;
    this.summons = null;
    this.maze = null;
    this.below = null;
    this.light = null;
    this.cueCutBeforeTick = null;
    this.strandedRunner = null;
    this.watchesFrom = SOTETSEG_FIRST_ATTACK - 1;
    this.turnedOn = null;
  }

  getSeeds(): { encounterSeed: number } {
    return { encounterSeed: this.encounterSeed };
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return SOTETSEG_CONTROLS.defaultMechanicsConfig;
  }

  getArenaConfig() {
    return sotetsegPlaceholderArena();
  }

  getEngineRules(): EncounterEngineRules {
    return {
      playerPathObstacle: ({ world }) => (world.getNpc(SOTETSEG_ID)?.alive ? SOTETSEG_BOUNDS : undefined),
      resolveTargetHitDamage: ({ target, damage }) => ({ kind: 'damage', damage: this.damageTaken(target, damage) }),
      resolveCreditedTargetHits: true,
    };
  }

  /**
   * What a hit on him does: it stops at the next maze he owes, and nothing hurts him from then until that is over.
   * Held, his health goes nowhere, so there is no maze for a hit to stop at.
   */
  private damageTaken(target: Readonly<NpcActor>, damage: number): number {
    if (target.id !== SOTETSEG_ID) return damage;
    if (this.summons !== null || this.maze !== null) return 0;
    if (isHealthHeld(target)) return damage;
    const { hp, maxHp } = target.vitals;
    const share = SOTETSEG_MAZE_SHARES.at(this.mazesBegun);
    return share === undefined ? damage : Math.min(damage, Math.max(0, hp - sotetsegHpAt(maxHp, share)));
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.definitions;
  }

  getNpcDamageSourceLabel(): string {
    return this.landing ?? 'Sotetseg';
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  /** His hitpoints decide when a maze starts, so they are left alone during one. */
  acceptsBossHpChange(): boolean {
    return this.summons === null;
  }

  /** Dragged back up past a maze, he owes it again. */
  syncBossHp(_hp: number, ctx: Pick<EncounterContext, 'world'>): void {
    const boss = ctx.world.getNpc(SOTETSEG_ID);
    if (boss) this.mazesBegun = Math.min(this.mazesBegun, this.mazesDue(boss));
  }

  /** A practice jump: his attacks start over at that phase, with nothing left in the air. */
  enterBossHpPhase(_hp: number, ctx: Omit<EncounterCommandContext, 'playerPos'>, phase?: string): void {
    const boss = ctx.world.getNpc(SOTETSEG_ID);
    const entered = SOTETSEG_PRACTICE_PHASES.find((candidate) => candidate.phase === phase);
    if (!boss?.alive || entered === undefined) return;
    ctx.releasePlayerMovementBind?.();
    this.breakOffMaze(ctx);
    ctx.dropPartnerInputs?.();
    // The tick it was picked on has already sent out its cues.
    this.cueCutBeforeTick = ctx.tick + 1;
    boss.vitals.hp = sotetsegHpAt(boss.vitals.maxHp, entered.share);
    if (boss.debuffs) delete boss.debuffs.defenceDrain;
    this.mazesBegun = entered.mazesBegun;
    this.orbsShot = 0;
    this.orbs = [];
    this.ball = null;
    this.nextAttack = ctx.tick + SOTETSEG_FIRST_ATTACK;
    this.watchesFrom = this.nextAttack - 1;
  }

  getSnapshot(): EncounterSnapshot {
    const { summons, maze, below, light } = this;
    return {
      kind: SOTETSEG_KIND,
      state: {
        phase: (this.mazesBegun + 1) as 1 | 2 | 3,
        roomOffset: this.roomOffset,
        ...(this.cueCutBeforeTick === null ? {} : { cueCutBeforeTick: this.cueCutBeforeTick }),
        ...(summons === null ? {} : { summons: { ...summons } }),
        ...(maze === null
          ? {}
          : {
              maze: {
                runnerId: maze.runnerId,
                startedOn: maze.startedOn,
                path: maze.path.map((tile): Coordinate => [...tile]),
                lit: maze.lit === null ? null : [...maze.lit],
                mistakes: maze.mistakes.map((tile): Coordinate => [...tile]),
              },
            }),
        ...(below === null
          ? {}
          : {
              below: { runnerId: below.runnerId, arrivedOn: below.arrivedOn },
              partners: below.hidden.map((id) => ({ id, hidden: true as const })),
            }),
        ...(light === null ? {} : { light: { ...light } }),
      },
      visuals: {},
    };
  }

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    if (!ctx.world.getNpc(SOTETSEG_ID)?.alive) return [];
    // The maze first: it reads where the last tick left everyone, the runner in the portal included.
    const damages = this.resolveMaze(ctx);
    if (this.below !== null) damages.push(...this.resolveBelow(this.below, ctx));
    this.splitOrbs(ctx);
    this.landOrbs(ctx);
    this.landBall(ctx);
    return damages;
  }

  processNpcTick(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterTickResult {
    if (actor.id !== SOTETSEG_ID || !actor.alive) return NO_ACTION;
    if (this.summons !== null || this.maze !== null) {
      // A hit that lands now does nothing, but could still set him on fire.
      clearBurnStacks(actor);
      return NO_ACTION;
    }
    if (this.startsMaze(actor)) {
      this.mazeRole = readSotetsegMazeRole(mechanics[SOTETSEG_MAZE_ROLE_KEY]);
      this.summonTeam(actor, ctx);
      return NO_ACTION;
    }
    if (ctx.tick < this.nextAttack) return NO_ACTION;
    // Unless he attacks now, he tries again on the next tick.
    this.nextAttack = ctx.tick + 1;
    const target = this.pick(this.inArena(ctx));
    if (target === undefined) return NO_ACTION;
    this.lookAt(actor, target);
    this.turnedOn = ctx.tick;
    this.watchesFrom = Math.min(this.watchesFrom, ctx.tick);
    // He does not pass over someone out of reach for someone who is not.
    const distance = distanceToSotetseg(target.actor.position);
    if (distance > SOTETSEG_ATTACK_RANGE) return NO_ACTION;
    actor.combat.lastAttackTick = ctx.tick;
    this.nextAttack = ctx.tick + SOTETSEG_ATTACK_SPEED;
    if (this.orbsShot >= SOTETSEG_ORBS_BEFORE_BALL) {
      this.throwBall(actor, target, ctx);
      return NO_ACTION;
    }
    if (distance <= 1 && this.random() < SOTETSEG_MELEE_CHANCE) return this.melee(actor, target, ctx);
    this.orbsShot += 1;
    this.emitClip(ctx, 'magic');
    this.emitSound(ctx, 'orb', actor.position);
    this.orbs.push({
      style: 'magic',
      targetId: target.id,
      lands: ctx.tick + SOTETSEG_ORB_FLIGHT,
      splitsOn: ctx.tick + SOTETSEG_ORB_SPLIT,
    });
    this.showOrb(ctx, 'magic', npcProjectileSource(actor), target, SOTETSEG_ORB_SHOT);
    return NO_ACTION;
  }

  moveNpc(npc: NpcActor): NpcMovementRequest[] {
    if (!this.maze?.tornado || !SOTETSEG_TORNADO_IDS.some((id) => id === npc.id)) return [];
    const tile = this.tornadoTile(this.maze, this.maze.tornado.at);
    return tileKey(tile) === tileKey(npc.position) ? [] : [{ npcId: npc.id, path: [tile] }];
  }

  completeNpcBand(ctx: EncounterContext): EnvironmentalDamage[] {
    const stranded = ctx.party.find(({ id }) => id === this.strandedRunner);
    if (stranded?.actor.alive) {
      stranded.releaseMovementBind();
      stranded.teleport([...SOTETSEG_TEAM_START], FACING_NORTH);
    }
    this.strandedRunner = null;
    const boss = ctx.world.getNpc(SOTETSEG_ID);
    if (!boss?.alive) return [];
    this.turn(boss, ctx);
    if (this.summons !== null && ctx.tick >= this.summons.startedOn + SOTETSEG_MAZE_TELEPORT) {
      this.beginMaze(boss, this.summons, ctx);
    }
    return [];
  }

  /** Where he looks: at someone else every tick, but for the entrance until his first attack and after a maze's teleport. */
  private turn(boss: NpcActor, ctx: EncounterContext): void {
    if (ctx.tick >= this.watchesFrom) {
      if (this.turnedOn === ctx.tick) return;
      const watched = this.pick(this.inArena(ctx));
      if (watched !== undefined) {
        this.lookAt(boss, watched);
        return;
      }
    }
    boss.combat.targetId = null;
    if (this.summons !== null) boss.facing = bearingFrom(boss, SOTETSEG_MAZE_GAZE);
    else if (ctx.tick < this.watchesFrom) boss.facing = FACING_SOUTH;
  }

  private lookAt(boss: NpcActor, { id, actor }: EncounterPartyMember): void {
    boss.combat.targetId = id;
    boss.facing = bearingFrom(boss, [actor.position[0] + 0.5, actor.position[1] + 0.5]);
  }

  /** The living he can see: all but whoever is in the Shadow Realm. */
  private inArena(ctx: EncounterContext): EncounterPartyMember[] {
    return ctx.party.filter(({ id, actor }) => actor.alive && id !== this.below?.runnerId);
  }

  acceptsInput(input: EncounterInput, { player }: EncounterEngineContext): boolean {
    if (input.kind !== 'locInteraction' || input.key !== SOTETSEG_PORTAL_KEY) return false;
    return player.alive && this.below?.runnerId === player.id && this.below.leavesOn === null;
  }

  getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return SOTETSEG_LOC_INTERACTIONS;
  }

  /** The runner stands in front of the portal for a moment, steps in, and is back in the arena a tick later. */
  onLocInteraction({ key: used }: EncounterLocInteraction, ctx: EncounterContext, playerId: ActorId): void {
    const { below } = this;
    if (used !== SOTETSEG_PORTAL_KEY || below?.runnerId !== playerId || below.leavesOn !== null) return;
    const runner = ctx.party.find(({ id }) => id === playerId);
    if (!runner?.actor.alive) return;
    // Policy: someone already standing there goes a tick sooner, as at Olm's barrier.
    const hasArrived = tileKey(runner.actor.previousPosition) !== tileKey(runner.actor.position);
    const leavesOn = ctx.tick + SOTETSEG_PORTAL_DELAY - (hasArrived ? 0 : 1);
    this.below = { ...below, leavesOn };
    // Every recorded runner is still where they came back a tick later.
    runner.bindMovementUntil(leavesOn + 3);
  }

  processPostTick(ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): EnvironmentalDamage[] {
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    if (this.light !== null && ctx.tick >= this.light.fadesOn + LIGHT_TICKS) this.light = null;
    const runner = this.below && ctx.party.find(({ id }) => id === this.below?.runnerId);
    if (runner?.actor.alive && this.below?.leavesOn === ctx.tick) this.stepIntoPortal(runner, ctx);
    if (this.maze === null) return [];
    const tile = runner?.actor.alive ? toArenaTile(runner.actor.position) : null;
    this.maze = this.followUser({ ...this.maze, lit: tile && isOnMaze(tile) ? tile : null }, ctx, mechanics);
    return [];
  }

  /** Notes the wrong tiles the user touched on this tick, and tells them how many it was once they are through. */
  private followUser(maze: Maze, ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): Maze {
    const user = ctx.party.find(({ id }) => id === PLAYER_ACTOR_ID)?.actor;
    if (!user?.alive) return maze;
    const mistakes = [...maze.mistakes];
    for (const [x, y] of [...user.movementPath, user.position]) {
      const isNew = !mistakes.some((tile) => tileKey(tile) === tileKey([x, y]));
      if (isNew && isWrongTile(maze, toArenaTile([x, y]))) mistakes.push([x, y]);
    }
    const isBelow = isInShadowRealm(user.position);
    const crossing = isBelow ? 'below' : 'arena';
    // A runner who comes back to a team has no maze up here to cross.
    const isCrossing = isBelow || maze.isAlone || maze.runnerId !== PLAYER_ACTOR_ID;
    const isThrough = isCrossing && toArenaTile(user.position)[1] > MAZE_LAST_Y;
    if (!isThrough || maze.crossed === crossing) return { ...maze, mistakes };
    if (marksSotetsegMistakes(mechanics)) {
      const count = mistakes.filter((tile) => isInShadowRealm(tile) === isBelow).length;
      this.say(ctx, `Maze crossed with ${count || 'no'} wrong ${count === 1 ? 'tile' : 'tiles'}.`);
    }
    return { ...maze, mistakes, crossed: crossing };
  }

  private stepIntoPortal(runner: EncounterPartyMember, ctx: EncounterContext): void {
    const [x, y] = runner.actor.position;
    runner.walkTo([x, y + 1]);
    // The next maze's light, once it rises, is already over everyone.
    if (this.summons === null) {
      this.light = {
        runnerId: runner.id,
        isWayBack: true,
        risesOn: ctx.tick,
        // The tick after they are back.
        fadesOn: ctx.tick + 2,
      };
    }
    if (runner.id === PLAYER_ACTOR_ID) this.emitSound(ctx, 'teleport', null);
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== SOTETSEG_ID) return;
    this.orbs = [];
    this.ball = null;
    // A maze may be on, or its runner still below.
    this.breakOffMaze(ctx);
    this.emitSound(ctx, 'death', SOTETSEG_TILE);
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: defeat.tick + DEATH_TICKS,
      primaryActorId: SOTETSEG_ID,
      completionActorIds: [SOTETSEG_ID],
    };
  }

  /** Whether his hitpoints have reached the next maze. Set straight below the second, they skip the first. */
  private startsMaze(boss: NpcActor): boolean {
    const due = this.mazesDue(boss);
    if (due <= this.mazesBegun) return false;
    this.mazesBegun = due;
    return true;
  }

  private mazesDue({ vitals: { hp, maxHp } }: NpcActor): number {
    return SOTETSEG_MAZE_SHARES.filter((share) => hp <= sotetsegHpAt(maxHp, share)).length;
  }

  private melee(boss: NpcActor, target: EncounterPartyMember, ctx: EncounterContext): EncounterTickResult {
    this.emitClip(ctx, 'melee');
    const attack = resolveAttackRequest({
      attacker: boss,
      target: target.actor,
      random: target.rollCombat,
      plan: {
        formulaStyle: 'melee_crush',
        damageType: 'melee',
        attackKind: 'melee_crush',
        maxHit: SOTETSEG_MELEE_MAX_HIT,
        impactDelayTicks: 1,
        sourceDeathPolicy: 'cancel-before-impact',
      },
    });
    if (attack === null) return NO_ACTION;
    return { npcAttacks: [{ ...attack, prayerReduction: { type: 'reduce', value: 0.5 } }], environmentalDamages: [] };
  }

  private showOrb(
    ctx: EncounterContext,
    style: OrbStyle,
    sourcePosition: Coordinate,
    { actor }: EncounterPartyMember,
    shot: Omit<NpcProjectileCue, 'spotAnimId' | 'sourcePosition' | 'target'>,
  ): void {
    const isMagic = style === 'magic';
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [
        {
          spotAnimId: isMagic ? SOTETSEG_SPOTS.magicOrb : SOTETSEG_SPOTS.rangedOrb,
          sourcePosition,
          target: actorVisualTarget(actor),
          ...shot,
        },
      ],
      graphics: isMagic
        ? [
            {
              spotAnimId: SOTETSEG_SPOTS.magicImpact,
              target: { kind: 'attached', actorId: actor.id },
              delayCycles: shot.endDelayCycles,
              height: shot.endHeight,
            },
          ]
        : [],
    });
  }

  private landOrbs(ctx: EncounterContext): void {
    const landing = this.orbs.filter(({ lands }) => lands <= ctx.tick);
    if (landing.length === 0) return;
    this.orbs = this.orbs.filter(({ lands }) => lands > ctx.tick);
    const boss = ctx.world.getNpc(SOTETSEG_ID);
    for (const { style, targetId } of landing) {
      const target = ctx.party.find(({ id }) => id === targetId);
      if (!boss || !target?.actor.alive) continue;
      const blocked = didPrayCorrectly(style, target.actor.activePrayer);
      this.hit(ctx, style === 'magic' ? 'Sotetseg magic orb' : 'Sotetseg ranged orb', {
        targetId,
        attackKind: style === 'magic' ? 'magic_shadow' : 'range_shadow',
        style,
        // Orbs bypass accuracy.
        rolledDamage: Math.floor(target.rollCombat() * (SOTETSEG_ORB_MAX_HIT + 1)),
        accuracySucceeded: true,
      });
      if (!blocked && target.actor.alive) {
        target.disableProtectionPrayersUntil(ctx.tick + SOTETSEG_PRAYER_LOCKOUT);
        target.setProtectionPrayer(null);
      }
    }
  }

  /** One of his projectiles landing: an NPC's hit, so the Elysian spirit shield and recoil count. */
  private hit(
    ctx: EncounterContext,
    source: string,
    impact: Omit<ImmediateNpcImpact, 'attackerId' | 'sourceDeathPolicy'>,
  ): void {
    if (!ctx.applyNpcImpact) throw new Error('Sotetseg needs NPC impact resolution');
    this.landing = source;
    ctx.applyNpcImpact({ ...impact, attackerId: SOTETSEG_ID, sourceDeathPolicy: 'persist' });
    this.landing = null;
  }

  /** His orbs split a tick before they hit, blocked or not. */
  private splitOrbs(ctx: EncounterContext): void {
    for (const { splitsOn, targetId } of [...this.orbs]) {
      const target = splitsOn === ctx.tick ? this.inArena(ctx).find(({ id }) => id === targetId) : undefined;
      if (target === undefined) continue;
      this.emitSound(ctx, 'orbHit', target.actor.position);
      this.splitOrb(target, ctx);
    }
  }

  /** One magic and one ranged orb, at two other players; with one other, one of the two. */
  private splitOrb(from: EncounterPartyMember, ctx: EncounterContext): void {
    const others = this.inArena(ctx).filter(({ id }) => id !== from.id);
    const styles: OrbStyle[] = this.random() < 0.5 ? ['magic', 'range'] : ['range', 'magic'];
    const [x, y] = from.actor.position;
    for (const style of styles) {
      const target = this.pick(others);
      if (target === undefined) return;
      others.splice(others.indexOf(target), 1);
      const next = this.orbs.find(({ targetId, splitsOn }) => targetId === target.id && splitsOn !== null);
      const ticks = Math.max(
        sotetsegSplitFlight(style, chebyshevDistance([x, y], target.actor.position)),
        next === undefined ? 0 : next.lands + SOTETSEG_SPLIT_AFTER_ORB - ctx.tick,
      );
      const shot = sotetsegSplitShot(ticks);
      this.orbs.push({ style, targetId: target.id, lands: ctx.tick + ticks, splitsOn: null });
      this.showOrb(ctx, style, [x + 0.5, y + 0.5], target, shot);
      const sound = style === 'magic' ? 'splitMagicHit' : 'splitRangedHit';
      this.emitSound(ctx, sound, target.actor.position, shot.endDelayCycles);
    }
  }

  private throwBall(boss: NpcActor, target: EncounterPartyMember, ctx: EncounterContext): void {
    this.orbsShot = 0;
    this.nextAttack = ctx.tick + SOTETSEG_BALL_RECOVERY;
    this.ball = { targetId: target.id, lands: ctx.tick + SOTETSEG_BALL_FLIGHT, hpBefore: new Map() };
    this.emitSound(ctx, 'ball', boss.position);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: boss.id, clipId: 'magic', delayCycles: 0 }],
      projectiles: [
        {
          spotAnimId: SOTETSEG_SPOTS.ball,
          sourcePosition: npcProjectileSource(boss),
          target: actorVisualTarget(target.actor),
          ...SOTETSEG_BALL_SHOT,
        },
      ],
      graphics: [],
    });
    if (target.id === PLAYER_ACTOR_ID) {
      this.say(ctx, 'A large ball of energy is shot your way...', SOTETSEG_BALL_MESSAGE_COLOR);
    }
  }

  private landBall(ctx: EncounterContext): void {
    const { ball } = this;
    if (ball === null) return;
    // Policy: the hit is worked out the tick before it lands, so healing in between is a tick eat.
    if (ctx.tick === ball.lands - 1) for (const { id, actor } of ctx.party) ball.hpBefore.set(id, actor.vitals.hp);
    if (ctx.tick < ball.lands) return;
    this.ball = null;
    const living = ctx.party.filter(({ actor }) => actor.alive);
    const target = living.find(({ id }) => id === ball.targetId);
    if (!target) return;
    const sharing = living.filter(({ position }) => chebyshevDistance(position, target.position) <= 1);
    const share = sotetsegBallShare(living.length, sharing.length);
    for (const { id, hpBeforeNecklace } of sharing) {
      // A Phoenix necklace's heal on that tick counts as food would.
      const hp = Math.min(ball.hpBefore.get(id) ?? share, hpBeforeNecklace(ball.lands - 1) ?? share);
      this.hit(ctx, 'Sotetseg death ball', {
        targetId: id,
        attackKind: 'typeless',
        style: 'typeless',
        rolledDamage: Math.min(share, hp),
        accuracySucceeded: true,
        damageCap: 'none',
      });
      this.emitGraphic(ctx, SOTETSEG_SPOTS.ballImpact, { kind: 'attached', actorId: id });
    }
    this.emitSound(ctx, 'ballHit', target.position);
  }

  /** His hitpoints have reached a maze: the runner is chosen, and the team fades out. */
  private summonTeam(boss: NpcActor, ctx: EncounterContext): void {
    const living = ctx.party.filter(({ actor }) => actor.alive);
    const runner = this.pick(this.mazeRunners(living));
    if (runner === undefined) return;
    boss.untargetable = true;
    this.watchesFrom = Number.POSITIVE_INFINITY;
    this.summons = { runnerId: runner.id, startedOn: ctx.tick };
    this.light = {
      runnerId: runner.id,
      isWayBack: false,
      risesOn: ctx.tick,
      fadesOn: ctx.tick + SOTETSEG_MAZE_TELEPORT + 1,
    };
    // Nothing already in the air hurts anyone, though it flies on.
    this.orbs = [];
    this.ball = null;
    clearBurnStacks(boss);
    this.emitClip(ctx, 'magic');
    this.emitSound(ctx, 'teleport', null);
    for (const { id } of living) {
      ctx.tickEvents.emit({
        type: 'player_graphic_applied',
        sequenceId: SOTETSEG_TELEPORT_SEQ,
        sequenceCycles: 30 * SOTETSEG_MAZE_TELEPORT,
        ...(id === PLAYER_ACTOR_ID ? {} : { actorId: id }),
      });
    }
  }

  private beginMaze(boss: NpcActor, { runnerId }: SotetsegSummons, ctx: EncounterContext): void {
    this.summons = null;
    const living = ctx.party.filter(({ actor }) => actor.alive);
    // Someone else if the one chosen has died since.
    const runner = living.find(({ id }) => id === runnerId) ?? this.pick(this.mazeRunners(living));
    if (runner === undefined) return;
    if (this.light !== null) this.light = { ...this.light, runnerId: runner.id };
    const path = drawMazePath(this.random);
    const isAlone = living.length === 1;
    this.maze = {
      runnerId: runner.id,
      startedOn: ctx.tick,
      number: this.mazesBegun,
      path,
      safe: new Set(path.map(tileKey)),
      lit: null,
      isAlone,
      tornado: null,
      pending: [],
      mistakes: [],
      crossed: null,
    };
    // Whoever is still below from the maze before is moved with the rest.
    this.below = {
      runnerId: runner.id,
      arrivedOn: ctx.tick,
      hidden: ctx.party
        .map(({ id }) => id)
        .filter((id) => id !== PLAYER_ACTOR_ID && (runner.id === PLAYER_ACTOR_ID || id === runner.id)),
      returnsTo: isAlone ? SOTETSEG_TEAM_START : SOTETSEG_RUNNER_RETURN,
      leavesOn: null,
    };
    // Every maze gives him his Defence back.
    if (boss.debuffs) delete boss.debuffs.defenceDrain;
    for (const member of living) {
      member.releaseMovementBind();
      member.teleport(member === runner ? [...SOTETSEG_RUNNER_START] : [...SOTETSEG_TEAM_START], FACING_NORTH);
    }
    this.showChip(ctx, runner.id);
  }

  /** Who may be sent below. A follower the user wants to be needs someone else to run. */
  private mazeRunners(living: readonly EncounterPartyMember[]): readonly EncounterPartyMember[] {
    if (this.mazeRole === 'random') return living;
    const chosen = living.filter(({ id }) => (id === PLAYER_ACTOR_ID) === (this.mazeRole === 'run'));
    return chosen.length > 0 ? chosen : living;
  }

  /** The maze reads where the last tick left everyone, and what they ran across on it. */
  private resolveMaze(ctx: EncounterContext): EnvironmentalDamage[] {
    const { maze } = this;
    const living = ctx.party.filter(({ actor }) => actor.alive);
    if (maze === null) return [];
    // Those who have the arena's maze to cross.
    const followers = maze.isAlone
      ? living.filter(() => this.below === null)
      : living.filter(({ id }) => id !== maze.runnerId);
    const damages = this.driveTornado(maze, living, followers, ctx);
    damages.push(...wrongTileDamages(maze.pending, living));
    const isLook = sotetsegRoomTick(ctx.tick, this.roomOffset) === SOTETSEG_ROOM_CYCLE;
    const isOver = followers.every(({ position }) => position[1] > MAZE_LAST_Y);
    // Wherever the runner is by then, but for one with no followers from the start.
    if (isLook && isOver && !(maze.isAlone && followers.length === 0)) {
      // What was stepped on a tick ago does not go off any more.
      this.endMaze(ctx);
      return damages;
    }
    damages.push(...this.setOffWrongTiles(maze, living, ctx));
    return damages;
  }

  /** The arena's tiles stepped on a tick ago go off. Gives who is hurt at once; the others are a tick later. */
  private setOffWrongTiles(
    maze: Maze,
    living: readonly EncounterPartyMember[],
    ctx: EncounterContext,
  ): EnvironmentalDamage[] {
    const atOnce: WrongTileHit[] = [];
    const pending: WrongTileHit[] = [];
    for (const [turn, member] of living.entries()) {
      const { actor, id, position } = member;
      // Of several run across on one tick, the last goes off. The Shadow Realm's do nothing.
      const wrong = [...actor.movementPath, position].filter((tile) => isWrongTile(maze, tile)).at(-1);
      if (wrong === undefined) continue;
      this.emitGraphic(ctx, SOTETSEG_SPOTS.wrongTile, { kind: 'tile', position: [wrong[0], wrong[1]] });
      this.emitSound(ctx, 'wrongTile', wrong);
      // Recorded two ticks after the step on whoever took it, and one or two after on those near, as if by turn order.
      pending.push({ targetId: id, damage: sotetsegWrongTileDamage });
      for (const [otherTurn, other] of living.entries()) {
        if (other === member || chebyshevDistance(other.position, position) > SOTETSEG_WRONG_TILE_REACH) continue;
        (otherTurn > turn ? atOnce : pending).push({ targetId: other.id, damage: sotetsegWrongTileSplash });
      }
    }
    if (this.maze) this.maze = { ...this.maze, pending };
    return wrongTileDamages(atOnce, living);
  }

  /** The runner's way back, and what the Shadow Realm does to them until then, whether or not the maze is over. */
  private resolveBelow(below: Below, ctx: EncounterContext): EnvironmentalDamage[] {
    const runner = ctx.party.find(({ id }) => id === below.runnerId);
    if (!runner?.actor.alive) return [];
    if (below.leavesOn !== null && ctx.tick > below.leavesOn) {
      this.below = null;
      runner.teleport([...below.returnsTo], FACING_EAST);
      return [];
    }
    this.showChip(ctx, runner.id);
    // Only after a graphic that was on them.
    const isHurt =
      this.chipTick(ctx.tick) === SOTETSEG_RUNNER_CHIP_DELAY &&
      ctx.tick - SOTETSEG_RUNNER_CHIP_DELAY >= below.arrivedOn;
    if (!isHurt) return [];
    return [
      {
        targetId: runner.id,
        source: 'Shadow Realm',
        attackType: 'typeless',
        baseDamage: [...SOTETSEG_RUNNER_CHIP_DAMAGE],
      },
    ];
  }

  /**
   * The tornado is there on every tick after one that left a follower on the maze's fourth row or further on. Each of the
   * second maze's two strikes on its own.
   */
  private driveTornado(
    maze: Maze,
    living: readonly EncounterPartyMember[],
    followers: readonly EncounterPartyMember[],
    ctx: EncounterContext,
  ): EnvironmentalDamage[] {
    const isWanted = followers.some(
      ({ position }) => isOnMaze(position) && mazeRow(position[1]) >= SOTETSEG_TORNADO_FIRST_ROW,
    );
    const ids = SOTETSEG_TORNADO_IDS.slice(0, maze.number);
    if (!isWanted) {
      this.removeTornado(ctx);
      return [];
    }
    if (maze.tornado === null) {
      this.maze = { ...maze, tornado: { at: 0, struckOn: null } };
      for (const id of ids) {
        ctx.spawnNpc({
          ...createNpc({
            id,
            npcTypeId: SOTETSEG_TORNADO_NPC_ID,
            position: this.tornadoTile(maze, 0),
            size: SOTETSEG_TORNADO_SIZE,
            hp: 1,
            role: 'npc',
            tick: ctx.tick,
          }),
          untargetable: true,
          blocksNpcMovement: false,
        });
      }
      return [];
    }
    const { at, struckOn } = maze.tornado;
    const next = struckOn === null ? Math.min(at + 1, maze.path.length - 1) : 0;
    // Recorded on the tile it goes to on this tick.
    this.emitSound(ctx, 'tornado', maze.path[next]);
    if (struckOn !== null) {
      this.maze = { ...maze, tornado: { at: next, struckOn: null } };
      for (const id of ids) {
        const tornado = ctx.world.getNpc(id);
        if (!tornado) continue;
        tornado.position = this.tornadoTile(maze, next);
        tornado.previousPosition = [...tornado.position];
      }
      return [];
    }
    const onIt = living.filter(({ position }) => chebyshevDistance(position, maze.path[at]) <= TORNADO_REACH);
    const base = onIt.length === 0 ? undefined : this.pick(SOTETSEG_TORNADO_SPLASHES);
    const damages = base === undefined ? [] : ids.flatMap(() => this.strike(onIt, living, base));
    this.maze = { ...maze, tornado: { at: next, struckOn: onIt.length === 0 ? null : ctx.tick } };
    return damages;
  }

  /** One tornado's hit: on one of those on its tiles, and a splash on everyone near that one. */
  private strike(
    onIt: readonly EncounterPartyMember[],
    living: readonly EncounterPartyMember[],
    base: number,
  ): EnvironmentalDamage[] {
    const struck = this.pick(onIt);
    if (struck === undefined) return [];
    const near = living.filter(
      (other) =>
        other !== struck && chebyshevDistance(other.position, struck.position) <= SOTETSEG_TORNADO_SPLASH_REACH,
    );
    const hit = { source: 'Sotetseg tornado', attackType: 'typeless' } as const;
    return [
      { ...hit, targetId: struck.id, baseDamage: SOTETSEG_TORNADO_DAMAGE },
      ...near.map(
        ({ id, actor }): EnvironmentalDamage => ({
          ...hit,
          targetId: id,
          baseDamage: sotetsegTornadoSplash(base, actor.vitals.hp),
        }),
      ),
    ];
  }

  private removeTornado(ctx: Pick<EncounterContext, 'world' | 'despawnNpc'>): void {
    for (const id of SOTETSEG_TORNADO_IDS) if (ctx.world.getNpc(id)) ctx.despawnNpc(id);
    if (this.maze?.tornado) this.maze = { ...this.maze, tornado: null };
  }

  /** The south-west tile of one whose middle is on the path's tile `at`. */
  private tornadoTile({ path }: Maze, at: number): Coordinate {
    const [x, y] = path[at];
    return [x - TORNADO_REACH, y - TORNADO_REACH];
  }

  private drawRoomOffset(): number {
    return Math.floor(this.random() * SOTETSEG_ROOM_CYCLE);
  }

  private drawChipOffset(): number {
    return Math.floor(this.random() * SOTETSEG_RUNNER_CHIP_INTERVAL);
  }

  /** Ticks since the Shadow Realm's clock last went off. */
  private chipTick(tick: number): number {
    return (tick + this.chipOffset) % SOTETSEG_RUNNER_CHIP_INTERVAL;
  }

  /** What comes before each hit of the Shadow Realm, on whoever is there. */
  private showChip(ctx: EncounterContext, runnerId: ActorId): void {
    if (this.chipTick(ctx.tick) !== 0) return;
    ctx.tickEvents.emit({
      type: 'player_graphic_applied',
      spotAnimId: SOTETSEG_SPOTS.runnerChip,
      ...(runnerId === PLAYER_ACTOR_ID ? {} : { actorId: runnerId }),
    });
  }

  private endMaze(ctx: EncounterContext): void {
    this.clearMaze(ctx);
    this.nextAttack = ctx.tick + SOTETSEG_MAZE_RECOVERY;
  }

  /** A kill or a practice jump calls off whatever there is of a maze, and brings its runner back up. */
  private breakOffMaze(ctx: Pick<EncounterContext, 'world' | 'despawnNpc'>): void {
    this.summons = null;
    this.light = null;
    if (this.below !== null) this.strandedRunner = this.below.runnerId;
    this.below = null;
    this.clearMaze(ctx);
  }

  private clearMaze(ctx: Pick<EncounterContext, 'world' | 'despawnNpc'>): void {
    this.removeTornado(ctx);
    this.maze = null;
    const boss = ctx.world.getNpc(SOTETSEG_ID);
    if (boss) delete boss.untargetable;
  }

  private pick<T>(choices: readonly T[]): T | undefined {
    return choices[Math.floor(this.random() * choices.length)];
  }

  private emitClip(ctx: EncounterContext, clipId: 'melee' | 'magic'): void {
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: SOTETSEG_ID, clipId, delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
  }

  private emitGraphic(ctx: EncounterContext, spotAnimId: number, target: EncounterGraphicTarget): void {
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: [{ spotAnimId, target, delayCycles: 0, height: 0 }],
    });
  }

  /** From `position`, or in everyone's ears without one, `delayCycles` after this tick. */
  private emitSound(ctx: EncounterContext, sound: SotetsegSound, position: Coordinate | null, delayCycles = 0): void {
    ctx.tickEvents.emit({
      type: SOTETSEG_SOUND_EVENT,
      sound,
      ...(position === null ? {} : { position: [...position] }),
      ...(delayCycles === 0 ? {} : { delayCycles }),
    });
  }

  private say(ctx: EncounterContext, text: string, color?: string): void {
    ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [{ text, ...(color ? { color } : {}) }] });
  }
}
