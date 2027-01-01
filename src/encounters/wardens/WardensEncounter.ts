import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { PLAYER_ACTOR_ID } from '../../core/combat/CombatSystem';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { getArenaAllowUnboundedFallback, setArenaConfig } from '../../core/constants';
import { AllDefeatedVictory, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, WardensSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
} from '../../core/encounters/types';
import {
  type EncounterGraphicCue,
  emitEncounterVisual,
  type NpcProjectileCue,
} from '../../core/events/encounterVisual';
import { NpcDefinitionCollection } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { createAmascutPhantom, createWarden, createWardenRemains, wardenRemainsClip } from '../../npcs/wardens/actors';
import { AMASCUT_PHANTOM_ENRAGED_NPC_ID, BABA_ROCK_ROLL } from '../../npcs/wardens/constants';
import {
  babaPhantomDefinition,
  createBabaPhantom,
  createZebakPhantom,
  zebakPhantomDefinition,
} from '../../npcs/wardens/phantoms';
import { rollRaidDamage, wardenFormulaStats, wardenMaxHp } from '../../npcs/wardens/raidScaling';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { WARDENS_AUDIO_EVENT, type WardensAudioCue } from '../../types/wardens';
import {
  AMASCUT_AURA_FIRST,
  AMASCUT_AURA_INTERVAL,
  AMASCUT_PHANTOM_ACTOR_ID,
  AMASCUT_PHANTOM_POSITION,
  BABA_PHANTOM_ACTOR_ID,
  BABA_PHANTOM_POSITION,
  ENRAGE_HEAL_FRACTION,
  ENRAGE_HP_FRACTION,
  ENRAGE_PHANTOM_CHANGE,
  FALLEN_TILE_FLIGHT,
  FALLING_TILE_PUSH_SEQ,
  FALLING_TILE_ROLL,
  LIGHTNING_BOLT_DELAY,
  LIGHTNING_GRACE_TICKS,
  LIGHTNING_ROLL,
  PHANTOMS_LEAVE_DELAY,
  ROW_DOWN_DELAY,
  ROW_SETTLED_DELAY,
  ROW_WARNING_LEAD,
  WARDEN_ACTOR_ID,
  WARDEN_AURA_INTERVAL,
  WARDEN_POSITION,
  WARDEN_REMAINS_DELAY,
  WARDEN_REMAINS_POSITIONS,
  WARDENS_KIND,
  WARDENS_PLAYER_START,
  WARDENS_ROW_COUNT,
  WARDENS_SPOTANIMS,
  WARDENS_VICTORY_DELAY,
  ZEBAK_PHANTOM_ACTOR_ID,
  ZEBAK_PHANTOM_POSITION,
} from './constants';
import {
  resolveWardensSetup,
  WARDENS_BABA_ATTACKS_KEY,
  WARDENS_CONTROLS,
  WARDENS_LIGHTNING_KEY,
  WARDENS_SETUP_KEYS,
  WARDENS_ZEBAK_ATTACKS_KEY,
  type WardensSetup,
} from './controls';
import {
  type FallenTiles,
  fallenTilesAt,
  INTACT_FLOOR,
  isStandingTile,
  newlyFallenTiles,
  pushedOffTile,
  rowsStanding,
  wardensArena,
} from './floor';
import { lightningTiles } from './lightning';
import {
  babaPhantomInterval,
  firstPhantomAttacks,
  lightningBeat,
  nextOnCadence,
  openingClock,
  openingRowCycle,
  rowFallStart,
  zebakPhantomInterval,
} from './timeline';

export const LIGHTNING_DAMAGE_SOURCE = 'Lightning';
export const BABA_ROCK_DAMAGE_SOURCE = 'Phantom rock';
export const FALLING_FLOOR_DAMAGE_SOURCE = 'Falling floor';

const ATTACKING_PHANTOM_IDS = [ZEBAK_PHANTOM_ACTOR_ID, BABA_PHANTOM_ACTOR_ID];
const PHANTOM_STREAM_SALT = 0x5048_414e;
const HAZARD_STREAM_SALT = 0x4841_5a44;
const PHANTOM_PHASE_SALT = 0x5048_4153;
const FACING_SOUTH = 0;

/** A replay's seed record: exactly the 32-bit encounter seed, as `getSeeds` writes it. */
const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();

const newSeed = (): number => Math.floor(Math.random() * 0x100000000);

const attachedGraphic = (spotAnimId: number, actorId: string): EncounterGraphicCue => ({
  spotAnimId,
  target: { kind: 'attached', actorId },
  delayCycles: 0,
  height: 0,
});

/** Something on its way to a tile, which hits a player still standing there on `landTick`. */
type FallingHazard = { readonly tile: Coordinate; readonly landTick: number };

/**
 * Tumeken's Warden, solo, from his enrage to his death: the floor collapses row by row while
 * lightning strikes it and the phantoms of Zebak and Ba-Ba attack.
 *
 * Everything on a schedule reads one clock, the ticks since he healed (`timeline.ts`). A start is a
 * place on that clock, with the floor, the lightning and the phantoms' cadence as a run that got there
 * would have them; only what was already in the air is left out (simulator policy: the player never saw
 * its warning). The floor's one owner is `fallen` (`floor.ts`).
 */
export class WardensEncounter implements Encounter {
  readonly kind = WARDENS_KIND;
  readonly runStartMechanicsKeys = WARDENS_SETUP_KEYS;

  private setup: WardensSetup = resolveWardensSetup({});
  private encounterSeed: number;
  private phantomRandom: () => number;
  /** Damage of what falls on the player. */
  private hazardRandom: () => number;
  /** The tick the Warden heals on, which for any start past the enrage is before the run. */
  private healTick = 0;
  private fallen: FallenTiles = INTACT_FLOOR;
  /** The wave of lightning under way and the tiles it has shadowed. */
  private wave: { readonly index: number; readonly shadowed: Set<string> } | null = null;
  private bolts: FallingHazard[] = [];
  private lastBoltHitTick = Number.NEGATIVE_INFINITY;
  private rocks: FallingHazard[] = [];
  private defeatTick: number | null = null;
  /** The attacks the player has on, as of this tick. */
  private switchedOn = { zebak: true, baba: true, lightning: true };
  /** The Hitpoints the practice health control last gave the Warden this run. */
  private healthEdit: number | null = null;
  private readonly victory = new AllDefeatedVictory({
    primaryActorId: WARDEN_ACTOR_ID,
    otherRequiredActorIds: () => [],
    delayTicks: WARDENS_VICTORY_DELAY,
  });
  private readonly npcDefinitions = new NpcDefinitionCollection([
    zebakPhantomDefinition.register({
      attacksEnabled: () => this.defeatTick === null,
      switchedOn: () => this.switchedOn.zebak,
      attackInterval: () => zebakPhantomInterval(this.setup.insanity),
      raidLevel: () => this.setup.raidLevel,
      pathLevel: () => this.setup.zebakPathLevel,
    }),
    babaPhantomDefinition.register({
      attacksEnabled: () => this.defeatTick === null,
      switchedOn: () => this.switchedOn.baba,
      attackInterval: () => babaPhantomInterval(this.setup.insanity),
      fastRocks: () => this.setup.insanity,
      onRockThrown: (tile, landTick) => this.rocks.push({ tile, landTick }),
    }),
  ]);

  constructor(encounterSeed = newSeed()) {
    this.encounterSeed = encounterSeed >>> 0;
    this.phantomRandom = mulberry32(this.encounterSeed ^ PHANTOM_STREAM_SALT);
    this.hazardRandom = mulberry32(this.encounterSeed ^ HAZARD_STREAM_SALT);
    this.restartRun();
  }

  getDefaultPlayerStart(): Coordinate {
    return [...WARDENS_PLAYER_START];
  }

  getDefaultPlayerFacing(): number {
    return FACING_SOUTH;
  }

  getIntroConfig(): null {
    return null;
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const setup = resolveWardensSetup(mechanics);
    if (JSON.stringify(setup) === JSON.stringify(this.setup)) return;
    this.setup = setup;
    this.restartRun();
    // A tick-zero edit. The phantoms are replaced, for their stats and attack clocks. The Warden stays the
    // same actor, dead if he was set to 0, and keeps a health edit, which a recording replays after the setup.
    const warden = ctx.world.getNpc(WARDEN_ACTOR_ID);
    if (!warden) return;
    const maxHp = wardenMaxHp(setup.raidLevel);
    warden.vitals = { hp: Math.min(this.healthEdit ?? this.openingHp(), maxHp), maxHp };
    warden.formulaStats = wardenFormulaStats(setup.raidLevel);
    const isWarden = ({ id }: NpcActor): boolean => id === WARDEN_ACTOR_ID;
    for (const npc of ctx.world.getNpcs()) if (!isWarden(npc)) ctx.despawnNpc(npc.id);
    for (const npc of this.createNpcs()) if (!isWarden(npc)) ctx.spawnNpc(npc);
  }

  syncBossHp(hp: number): void {
    this.healthEdit = hp;
  }

  createNpcs(): NpcActor[] {
    const { raidLevel, insanity } = this.setup;
    const spawnTick = 0;
    // The phantoms' place in their cadence is the run's, however far into the enrage it opens.
    const phase = mulberry32(this.encounterSeed ^ PHANTOM_PHASE_SALT);
    const first = firstPhantomAttacks(insanity, [phase(), phase()]);
    const firstAttackTick = (firstAttack: number, interval: number): number =>
      this.healTick + nextOnCadence(firstAttack, interval, this.clockAt(1));
    return [
      createWarden({
        id: WARDEN_ACTOR_ID,
        position: WARDEN_POSITION,
        spawnTick,
        raidLevel,
        hp: this.openingHp(),
      }),
      createZebakPhantom({
        id: ZEBAK_PHANTOM_ACTOR_ID,
        position: ZEBAK_PHANTOM_POSITION,
        spawnTick,
        raidLevel,
        firstAttackTick: firstAttackTick(first.zebak, zebakPhantomInterval(insanity)),
      }),
      createBabaPhantom({
        id: BABA_PHANTOM_ACTOR_ID,
        position: BABA_PHANTOM_POSITION,
        spawnTick,
        firstAttackTick: firstAttackTick(first.baba, babaPhantomInterval(insanity)),
      }),
      this.createAmascut(),
    ];
  }

  /** Restores exactly the seed given (a replay), throwing on a malformed record; none, a fresh fight. */
  reset(seeds?: Record<string, unknown>): void {
    this.encounterSeed = seedsSchema.parse(seeds ?? { encounterSeed: newSeed() }).encounterSeed;
    this.healthEdit = null;
    this.restartRun();
  }

  getSeeds(): { encounterSeed: number } {
    return { encounterSeed: this.encounterSeed };
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.npcDefinitions;
  }

  /** What lands this tick, on the tile the player ended the last one on. The floor falls first. */
  resolveHazards(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    this.readMechanics(ctx, mechanics);
    if (this.defeatTick !== null) return [];
    const pushedOff = this.collapseFloor(ctx);
    const damages: EnvironmentalDamage[] = [];
    const boltsLanding = this.bolts.filter((bolt) => bolt.landTick === ctx.tick);
    this.bolts = this.bolts.filter((bolt) => bolt.landTick > ctx.tick);
    this.emitTileGraphics(
      ctx,
      WARDENS_SPOTANIMS.bolt,
      boltsLanding.map(({ tile }) => tile),
    );
    const rocksLanding = this.rocks.filter((rock) => rock.landTick === ctx.tick);
    this.rocks = this.rocks.filter((rock) => rock.landTick > ctx.tick);

    const underPlayer = ({ tile: [x, y] }: FallingHazard): boolean => x === ctx.playerPos[0] && y === ctx.playerPos[1];
    const { raidLevel, babaPathLevel } = this.setup;
    const hit = (source: string, roll: [number, number], pathLevel = 0): EnvironmentalDamage => ({
      baseDamage: rollRaidDamage(roll, raidLevel, pathLevel, this.hazardRandom),
      attackType: 'typeless',
      source,
      playerPosition: [...ctx.playerPos],
    });
    if (pushedOff) damages.push(hit(FALLING_FLOOR_DAMAGE_SOURCE, FALLING_TILE_ROLL));
    const inGrace = ctx.tick - this.lastBoltHitTick <= LIGHTNING_GRACE_TICKS;
    if (!inGrace && boltsLanding.some(underPlayer)) {
      this.lastBoltHitTick = ctx.tick;
      damages.push(hit(LIGHTNING_DAMAGE_SOURCE, LIGHTNING_ROLL));
    }
    if (rocksLanding.some(underPlayer)) damages.push(hit(BABA_ROCK_DAMAGE_SOURCE, BABA_ROCK_ROLL, babaPathLevel));
    return damages;
  }

  prepareNpcBand(ctx: EncounterContext): void {
    if (this.defeatTick !== null) return;
    const clock = this.clockAt(ctx.tick);
    if (clock === 0) this.enrage(ctx);
    if (clock === ENRAGE_PHANTOM_CHANGE) {
      const amascut = ctx.world.getNpc(AMASCUT_PHANTOM_ACTOR_ID);
      if (amascut) amascut.npcTypeId = AMASCUT_PHANTOM_ENRAGED_NPC_ID;
    }
    this.emitAuras(ctx, clock);
    this.emitRowCues(ctx, clock);
    this.castLightning(ctx, clock);
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    return this.npcDefinitions.tick(actor, { ...ctx, random: this.phantomRandom });
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    this.victory.advance(ctx.tick);
    if (this.defeatTick === null) return [];
    const sinceDefeat = ctx.tick - this.defeatTick;
    // Due, not exactly on its tick: a kill with the health control is only reported a tick later.
    if (sinceDefeat >= WARDEN_REMAINS_DELAY && ctx.world.getNpc(WARDEN_ACTOR_ID)) {
      ctx.despawnNpc(WARDEN_ACTOR_ID);
      const remains = WARDEN_REMAINS_POSITIONS.map((position, index) =>
        createWardenRemains(`wardens-remains-${index}`, position, ctx.tick),
      );
      for (const actor of remains) ctx.spawnNpc(actor);
      emitEncounterVisual(ctx.tickEvents, {
        animations: remains.map(({ id }, index) => ({ actorId: id, clipId: wardenRemainsClip(index), delayCycles: 0 })),
        projectiles: [],
        graphics: [],
      });
    }
    if (sinceDefeat >= PHANTOMS_LEAVE_DELAY) for (const id of ATTACKING_PHANTOM_IDS) ctx.despawnNpc(id);
    return [];
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (!this.victory.recordDefeat(defeat, ownership)) return;
    // Nobody was hurt from the Warden's removal on; the tick between it and the kill is policy.
    this.defeatTick = defeat.tick;
    this.bolts = [];
    this.rocks = [];
    ctx.world.removePendingHitsBySource(ZEBAK_PHANTOM_ACTOR_ID);
  }

  getSnapshot({ tick }: Pick<EncounterSnapshotContext, 'tick'>): WardensSnapshot {
    return {
      kind: this.kind,
      state: {
        stage: this.defeatTick === null ? 'enrage' : 'defeated',
        clock: this.clockAt(this.defeatTick ?? tick),
        rowsStanding: rowsStanding(this.fallen),
        start: this.setup.start,
        raidLevel: this.setup.raidLevel,
        zebakPathLevel: this.setup.zebakPathLevel,
        babaPathLevel: this.setup.babaPathLevel,
        insanity: this.setup.insanity,
        dehydration: this.setup.dehydration,
        fallenTiles: [...this.fallen],
        ...(this.setup.fallingFloor ? {} : { floorHeld: true }),
      },
      visuals: {},
    };
  }

  getOutcome(): EncounterOutcome {
    return this.victory.getOutcome();
  }

  getEngineRules(): EncounterEngineRules {
    return {
      raid: 'tombs_of_amascut',
      ...(this.setup.dehydration ? { itemRestrictions: { blockHealingPotions: true } } : {}),
    };
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return WARDENS_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDamageSourceLabel(sourceId?: string): string {
    return sourceId === ZEBAK_PHANTOM_ACTOR_ID ? "Zebak's phantom" : "Tumeken's Warden";
  }

  getArenaConfig(): ArenaConfig {
    return wardensArena(this.fallen);
  }

  private clockAt(tick: number): number {
    return tick - this.healTick;
  }

  /** The floor as `clock` leaves it, or as the run opened where its rows never fall. */
  private floorAt(clock: number): FallenTiles {
    const { insanity, fallingFloor } = this.setup;
    return fallenTilesAt(fallingFloor ? clock : this.clockAt(0), insanity, this.encounterSeed);
  }

  /** An attack switched off drops what it has under way: nothing already in the air hits. */
  private readMechanics(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    this.switchedOn = {
      zebak: mechanics[WARDENS_ZEBAK_ATTACKS_KEY] !== false,
      baba: mechanics[WARDENS_BABA_ATTACKS_KEY] !== false,
      lightning: mechanics[WARDENS_LIGHTNING_KEY] !== false,
    };
    if (!this.switchedOn.zebak) ctx.world.removePendingHitsBySource(ZEBAK_PHANTOM_ACTOR_ID);
    if (!this.switchedOn.baba) this.rocks = [];
    if (!this.switchedOn.lightning) {
      this.bolts = [];
      this.wave = null;
    }
  }

  /** Puts the run at its setup's opening, on the current seed. The engine installs the arena after it. */
  private restartRun(): void {
    const { rowsStanding: rows, insanity } = this.setup;
    this.healTick = 1 - openingClock(rows, insanity);
    this.phantomRandom = mulberry32(this.encounterSeed ^ PHANTOM_STREAM_SALT);
    this.hazardRandom = mulberry32(this.encounterSeed ^ HAZARD_STREAM_SALT);
    this.wave = null;
    this.lastBoltHitTick = Number.NEGATIVE_INFINITY;
    this.bolts = [];
    this.rocks = [];
    this.defeatTick = null;
    this.victory.reset();
    this.fallen = this.floorAt(this.clockAt(0));
  }

  /** The Hitpoints the Warden opens the run with: what his heal leaves him, or 5% where it is still to come. */
  private openingHp(): number {
    const { rowsStanding: rows, raidLevel } = this.setup;
    const maxHp = wardenMaxHp(raidLevel);
    const enraged = Math.floor(maxHp * ENRAGE_HP_FRACTION);
    return rows >= WARDENS_ROW_COUNT ? enraged : enraged + Math.floor(maxHp * ENRAGE_HEAL_FRACTION);
  }

  private createAmascut(): NpcActor {
    const amascut = createAmascutPhantom(AMASCUT_PHANTOM_ACTOR_ID, AMASCUT_PHANTOM_POSITION, 0);
    if (this.clockAt(0) >= ENRAGE_PHANTOM_CHANGE) amascut.npcTypeId = AMASCUT_PHANTOM_ENRAGED_NPC_ID;
    return amascut;
  }

  /** The heal. His Defence comes back with it: every drain on him is dropped. */
  private enrage(ctx: EncounterContext): void {
    const warden = ctx.world.getNpc(WARDEN_ACTOR_ID);
    if (!warden) return;
    applyNpcHealing(warden, Math.floor(warden.vitals.maxHp * ENRAGE_HEAL_FRACTION), ctx.tickEvents, 'phase');
    if (warden.debuffs) delete warden.debuffs.defenceDrain;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [
        { actorId: warden.id, clipId: 'enrage', delayCycles: 0 },
        { actorId: AMASCUT_PHANTOM_ACTOR_ID, clipId: 'enrage', delayCycles: 0 },
      ],
      projectiles: [],
      graphics: [attachedGraphic(WARDENS_SPOTANIMS.amascutEnrage, AMASCUT_PHANTOM_ACTOR_ID)],
    });
  }

  /** The glows the Warden and the phantom behind him keep showing. */
  private emitAuras(ctx: EncounterContext, clock: number): void {
    const graphics: EncounterGraphicCue[] = [];
    if (clock >= 0 && clock % WARDEN_AURA_INTERVAL === 0) {
      graphics.push(attachedGraphic(WARDENS_SPOTANIMS.wardenAura, WARDEN_ACTOR_ID));
    }
    if (clock >= AMASCUT_AURA_FIRST && (clock - AMASCUT_AURA_FIRST) % AMASCUT_AURA_INTERVAL === 0) {
      graphics.push(attachedGraphic(WARDENS_SPOTANIMS.amascutAura, AMASCUT_PHANTOM_ACTOR_ID));
    }
    emitEncounterVisual(ctx.tickEvents, { animations: [], projectiles: [], graphics });
  }

  /** The sounds around each row's fall, and the flash of the phantom behind the Warden that warns of it. */
  private emitRowCues(ctx: EncounterContext, clock: number): void {
    if (!this.setup.fallingFloor) return;
    const emitCue = (cue: WardensAudioCue): void => ctx.tickEvents.emit({ type: WARDENS_AUDIO_EVENT, cue });
    for (let index = 0; index < WARDENS_ROW_COUNT - 1; index++) {
      const sinceFall = clock - rowFallStart(index, this.setup.insanity);
      if (sinceFall === -ROW_WARNING_LEAD) {
        emitCue('rowWarning');
        if (index === 0) continue;
        emitEncounterVisual(ctx.tickEvents, {
          animations: [],
          projectiles: [],
          graphics: [attachedGraphic(WARDENS_SPOTANIMS.amascutFlash, AMASCUT_PHANTOM_ACTOR_ID)],
        });
      }
      if (sinceFall === ROW_DOWN_DELAY) emitCue('rowDown');
      if (sinceFall === ROW_SETTLED_DELAY && !this.setup.insanity) emitCue('rowSettled');
    }
  }

  /**
   * Drops this tick's tiles out of the floor before anyone moves, pushing the player, and their thrall, off
   * one. True when the player was on one, which hurts them (docs/encounters/wardens-facts-spec.md).
   */
  private collapseFloor(ctx: EncounterContext): boolean {
    const next = this.floorAt(this.clockAt(ctx.tick));
    const fell = newlyFallenTiles(this.fallen, next);
    if (fell.length === 0) return false;
    this.fallen = next;
    setArenaConfig(this.getArenaConfig(), getArenaAllowUnboundedFallback());
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: fell.map(
        ([x, y]): NpcProjectileCue => ({
          spotAnimId: WARDENS_SPOTANIMS.fallenTile,
          sourcePosition: [x + 0.5, y + 0.5],
          target: { kind: 'tile', position: [...FALLEN_TILE_FLIGHT.to] },
          startDelayCycles: 0,
          endDelayCycles: FALLEN_TILE_FLIGHT.endCycles,
          slope: FALLEN_TILE_FLIGHT.slope,
          startOffset: 0,
          startHeight: FALLEN_TILE_FLIGHT.startHeight,
          endHeight: FALLEN_TILE_FLIGHT.endHeight,
        }),
      ),
      graphics: [],
    });
    const pushedOff = !isStandingTile(next, ctx.playerPos);
    if (pushedOff) {
      ctx.forceMovePlayer(pushedOffTile(next, ctx.playerPos), { sequenceId: FALLING_TILE_PUSH_SEQ, stumble: true });
    }
    for (const thrall of ctx.world.getOwnedNpcs(PLAYER_ACTOR_ID)) {
      if (!isStandingTile(next, thrall.position)) thrall.position = pushedOffTile(next, thrall.position);
    }
    return pushedOff;
  }

  private castLightning(ctx: EncounterContext, clock: number): void {
    const beat = lightningBeat(clock);
    if (beat === null || !this.switchedOn.lightning) return;
    if (this.wave?.index !== beat.wave) {
      // Switched back on during a wave, it waits for the next.
      if (beat.beat > 0) return;
      this.wave = { index: beat.wave, shadowed: new Set() };
    }
    const { shadowed } = this.wave;
    const { insanity, fallingFloor, rowsStanding: openingRows } = this.setup;
    const tiles = lightningTiles({
      seed: this.encounterSeed,
      clock,
      insanity,
      fallen: this.floorAt(clock - 1),
      used: shadowed,
      ...(fallingFloor ? {} : { heldCycle: openingRowCycle(openingRows, insanity) }),
    });
    for (const [x, y] of tiles) shadowed.add(`${x},${y}`);
    const landTick = ctx.tick + LIGHTNING_BOLT_DELAY;
    this.bolts.push(...tiles.map((tile) => ({ tile, landTick })));
    this.emitTileGraphics(ctx, WARDENS_SPOTANIMS.shadow, tiles);
  }

  private emitTileGraphics(ctx: EncounterContext, spotAnimId: number, tiles: readonly Coordinate[]): void {
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: tiles.map(
        (tile): EncounterGraphicCue => ({
          spotAnimId,
          target: { kind: 'tile', position: [...tile] },
          delayCycles: 0,
          height: 0,
        }),
      ),
    });
  }
}
