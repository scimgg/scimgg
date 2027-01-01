import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import { isNpcBound } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  SIMULATION_START_TICK,
  setArenaConfig,
} from '../../core/constants';
import { coordToStr, exactBearing } from '../../core/coordinates';
import type { EncounterCommand } from '../../core/encounters/commands';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCommandResult,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterEngineRules,
  EncounterInput,
  EncounterNpcDefeat,
  EncounterNpcInteraction,
  EncounterPlayerAttackInfo,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { reviveNpc } from '../../core/npcDeath';
import { isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { pursuePlayer } from '../../core/npcPursuit';
import { mulberry32 } from '../../core/rng';
import { BLACKSTONE_FRAGMENT_ITEM_ID, GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID } from '../../data/itemIds';
import { getSpellCastInfo } from '../../data/spellCatalog';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import {
  createTentacle,
  createWhisperer,
  ODD_FIGURE_NPC_ID,
  WHISPERER_ID,
  WHISPERER_NPC_ID,
  WHISPERER_SIZE,
  whispererDefinitions,
} from '../../npcs/whisperer/whisperer';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { overlayCollisionMap } from '../../rs/collision/WalkabilityAnalyzer';
import type { Inventory } from '../../types/inventory';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { WHISPERER_BIND_KEY, WHISPERER_TENTACLES_KEY, WHISPERER_VOLLEYS_KEY } from '../../types/whisperer';
import { WHISPERER_KIND } from '../catalog';
import { emitWhispererAudio } from './audioCues';
import type { WhispererEncounterCommand } from './commands';
import * as C from './constants';
import { ENRAGE_PHASE, WHISPERER_CONTROLS, WHISPERER_START_PHASE_KEY, whispererStartPhase } from './controls';
import { isFragment, withFragment } from './fragment';
import { Screech } from './specials/screech';
import { CorruptedSeeds, LEECHES_SOURCE } from './specials/seeds';
import { hurtBySouls, SOULS_SANITY_SOURCE, SoulSiphon } from './specials/souls';
import type { RealmChangeContext, Special, SpecialFight } from './specials/special';
import { rowSpots, scatteredSpots, type TentacleSpot, type TentacleWave, tentacleSpots } from './tentacles';
import { type ShotStyle, volleyPattern, volleyStyles } from './volley';

const seedsSchema = z.object({ whispererSeed: z.number().int().min(0).max(0xffffffff) }).strict();

/** The marks strictly above `hp`: her special at a mark still comes at exactly that health. */
function specialsPassed(hp: number): number {
  return C.SPECIAL_HP.filter((mark) => hp < mark).length;
}

function newSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

/** The damage that gets through Protect from Melee for an unprotected `damage`, spread evenly over the Wiki's range. */
export function protectedMeleeDamage(damage: number): number {
  const [low, high] = C.MELEE_DAMAGE;
  const [protectedLow, protectedHigh] = C.MELEE_PROTECTED_DAMAGE;
  return protectedLow + Math.round(((damage - low) * (protectedHigh - protectedLow)) / (high - low));
}

/** "Next to or under her" (Wiki): in her footprint or on any tile around it, the corners included (a player's account of the fight). */
export function isInMeleeReach([x, y]: Coordinate, [bx, by]: Coordinate): boolean {
  const dx = Math.max(bx - x, 0, x - (bx + WHISPERER_SIZE - 1));
  const dy = Math.max(by - y, 0, y - (by + WHISPERER_SIZE - 1));
  return Math.max(dx, dy) <= 1;
}

function isUnder([x, y]: Coordinate, { position: [bx, by] }: NpcActor): boolean {
  return x >= bx && x < bx + WHISPERER_SIZE && y >= by && y < by + WHISPERER_SIZE;
}

type TriggeredAttack = WhispererEncounterCommand['attack'];
/** Tentacles rise on top of what is under way, or of the attack; any other attack takes its place. */
interface Triggered {
  readonly attack: Exclude<TriggeredAttack, 'tentacles'> | null;
  readonly tentacles: boolean;
}
const NOTHING_TRIGGERED: Triggered = { attack: null, tentacles: false };

const TENTACLE_SOURCE = 'Shadow tentacle';
/** Wiki, Awakened mode: these take as much sanity as they deal damage. So does Screech, which takes it a tick before the damage. */
const SANITY_SOURCES: ReadonlySet<string> = new Set([TENTACLE_SOURCE, LEECHES_SOURCE, SOULS_SANITY_SOURCE]);

interface Volley {
  readonly startTick: number;
  readonly styles: readonly ShotStyle[];
  /** The Volleys switch as it started. Off, it runs through all its shots in silence. */
  readonly enabled: boolean;
}

const SPECIALS: Readonly<Record<C.SpecialKind, new () => Special>> = {
  screech: Screech,
  souls: SoulSiphon,
  seeds: CorruptedSeeds,
};

/**
 * Awakened Whisperer, a test version: volleys, tentacles, melee, the three specials, the Shadow Realm and sanity, the
 * bind and the enrage. Its rules come from the Wiki, its timings from a recorded regular kill and an Awakened attempt. See docs/encounters/whisperer-facts-spec.md and whisperer-open-questions.md.
 */
export class WhispererEncounter implements Encounter {
  readonly kind = WHISPERER_KIND;
  readonly runStartMechanicsKeys = [WHISPERER_START_PHASE_KEY];
  private random: () => number;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private startPhase = whispererStartPhase(undefined);
  private arenaBase: ArenaConfig | null = null;
  /** The volley in progress: shot i leaves on `startTick + i`. */
  private volley: Volley | null = null;
  private tentaclesDueTick: number | null = null;
  private waves: TentacleWave[] = [];
  /** Hits already sent, such as the leeches of failed seeds. */
  private laterHits: { readonly tick: number; readonly damage: EnvironmentalDamage }[] = [];
  /** Hits on her still to come: the souls' reward for a full clear. */
  private laterBossHits: { readonly tick: number; readonly damage: number }[] = [];
  /** The tick she rises on, from which every opening time counts. Null while she waits as the Odd Figure. */
  private riseTick: number | null = SIMULATION_START_TICK;
  /** The second half of a melee, the same hit a tick later. */
  private secondMelee: { readonly tick: number; readonly damage: number } | null = null;
  private rotation = 0;
  private specialsUsed = 0;
  /** How long before her next attack a special can start. */
  private specialLead: number = C.SPECIAL_LEAD_TICKS.volley;
  /** The special under way; `run` is null until the fragment pulses. */
  private special: { readonly kind: C.SpecialKind; readonly startTick: number; run: Special | null } | null = null;
  /** The share of a hit she takes, from each tick it changed on. A hit goes by the tick it was launched. */
  private damageShares: { readonly tick: number; readonly percent: number }[] = [];
  /** A finished special's reduced share holds for hits launched before this tick. */
  private reducedUntilTick: number | null = null;
  private fragmentReady = false;
  private shadowRealm = false;
  /** When a finished special lets the player out of the Shadow Realm, and when she casts the bind. */
  private realmExitTick: number | null = null;
  private bindDueTick: number | null = null;
  /** The crossing under way, from the click or pull to the tick the player is in the other realm, on `tile`. */
  private crossing: { readonly tick: number; readonly shadowRealm: boolean; readonly tile: Coordinate } | null = null;
  /** Shots in flight, for their impact sounds. */
  private impacts: { readonly tick: number; readonly magic: boolean }[] = [];
  private lastHitSoundTick: number | null = null;
  /** The bind's cast, for as long as her chase goes on. */
  private bindCastTick: number | null = null;
  /** When the bind in flight lands, whatever has become of the chase (recorded). */
  private bindLandTick: number | null = null;
  private sanity: number = C.MAX_SANITY;
  /** The tick the sanity ran out, from which its hits count. Null while any is left. */
  private emptyTick: number | null = null;
  /** Infinite Health keeps sanity full too. */
  private infiniteSanity = false;
  /** Until this tick she keeps her facing; from it she turns with the player. */
  private turnsFromTick: number = SIMULATION_START_TICK + C.FACING_HOLD_TICKS.opening;
  private realmClock = 0;
  private enrage: { readonly startTick: number; shots: number } | null = null;
  /** The Practice actions for her next turn: the last attack chosen, and tentacles. */
  private triggered = NOTHING_TRIGGERED;
  /** The first tick of her death clip, once she has fallen for good. */
  private deathTick: number | null = null;

  constructor(private seed = newSeed()) {
    this.random = mulberry32(seed);
    this.clearFight();
  }

  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>> = {}): Coordinate {
    return [
      ...(whispererStartPhase(mechanics[WHISPERER_START_PHASE_KEY]).undisturbed ? C.ENTRANCE_TILE : C.START_TILE),
    ];
  }

  getIntroConfig(): null {
    return null;
  }

  /** The arena is baked from the cache (the descriptor's `auto` collision). */
  getArenaConfig() {
    return { bounds: null, collisionMap: null, walkableTiles: null };
  }

  getDefaultMechanicsConfig() {
    return WHISPERER_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDefinitions() {
    return whispererDefinitions;
  }

  getSeeds() {
    return { whispererSeed: this.seed };
  }

  reset(seeds?: Record<string, unknown>): void {
    this.seed = seedsSchema.parse(seeds ?? { whispererSeed: newSeed() }).whispererSeed;
    this.random = mulberry32(this.seed);
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.clearFight();
  }

  /** Back to the start phase, with nothing under way. */
  private clearFight(): void {
    this.triggered = NOTHING_TRIGGERED;
    this.clearAttacks();
    this.waves = [];
    this.laterHits = [];
    this.laterBossHits = [];
    // Drawn whatever the phase, so a phase never shifts the rolls after it.
    const rotation = Math.floor(mulberry32(this.seed ^ 0x5eed)() * C.SPECIAL_ROTATIONS.length);
    this.rotation = this.startPhase.rotation ?? rotation;
    this.specialsUsed = specialsPassed(this.startPhase.hp);
    this.special = null;
    this.specialLead = C.SPECIAL_LEAD_TICKS.volley;
    this.damageShares = [];
    this.reducedUntilTick = null;
    this.fragmentReady = false;
    this.shadowRealm = false;
    this.realmExitTick = null;
    this.crossing = null;
    this.bindDueTick = null;
    this.bindCastTick = null;
    this.bindLandTick = null;
    this.sanity = C.MAX_SANITY;
    this.emptyTick = null;
    this.turnsFromTick = SIMULATION_START_TICK + C.FACING_HOLD_TICKS.opening;
    this.realmClock = 0;
    this.lastHitSoundTick = null;
    this.deathTick = null;
    this.enrage = this.startPhase.value === ENRAGE_PHASE ? { startTick: SIMULATION_START_TICK, shots: 0 } : null;
    this.riseTick = this.opensUndisturbed() ? null : SIMULATION_START_TICK;
  }

  /** Whether the run opens on the Odd Figure. */
  protected opensUndisturbed(): boolean {
    return this.startPhase.undisturbed === true;
  }

  refineArenaConfig(base: ArenaConfig): ArenaConfig {
    this.arenaBase = base;
    return this.blockedArena(base);
  }

  private blockedArena(base: ArenaConfig): ArenaConfig {
    const columns = this.special?.run?.blockers?.() ?? [];
    const columnTiles = columns.flatMap(([x, y]) => [
      [x, y],
      [x + 1, y],
      [x, y + 1],
      [x + 1, y + 1],
    ]);
    const collisionMap = base.collisionMap ? overlayCollisionMap(base.collisionMap) : null;
    const walkableTiles = base.walkableTiles ? new Set(base.walkableTiles) : null;
    for (const [x, y] of [...C.BARRIER_TILES, ...columnTiles]) {
      collisionMap?.flag(x, y, CollisionFlag.OBJECT);
      walkableTiles?.delete(`${x},${y}`);
    }
    // Recorded: an attack from behind a column walks the player into the open before it fires.
    for (const [x, y] of columnTiles) collisionMap?.flag(x, y, CollisionFlag.OBJECT_PROJECTILE_BLOCKER);
    return { bounds: base.bounds, walkableTiles, collisionMap };
  }

  private installArena(): void {
    if (this.arenaBase) setArenaConfig(this.blockedArena(this.arenaBase), getArenaAllowUnboundedFallback());
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const phase = whispererStartPhase(mechanics[WHISPERER_START_PHASE_KEY]);
    if (phase === this.startPhase) return;
    this.startPhase = phase;
    this.clearFight();
    // A tick-zero edit of the setup (she is up only then) also moves the player to the new phase's start, as a fresh
    // run would open; a run's own start, a recorded one included, stays put.
    if (ctx.world.getNpc(WHISPERER_ID)) {
      ctx.despawnNpc(WHISPERER_ID);
      for (const boss of this.createNpcs()) ctx.spawnNpc(boss);
      ctx.placePlayer(this.getDefaultPlayerStart(mechanics));
    }
  }

  /** A practice health set: the marks above the new health count as used, and more health than the enrage's ends it. */
  syncBossHp(hp: number): void {
    if (hp <= 0) return;
    this.specialsUsed = specialsPassed(hp);
    if (hp > C.ENRAGE_HP && this.enrage) {
      this.enrage = null;
      this.crossing = null;
      this.shadowRealm = false;
    }
  }

  /**
   * A phase jump opens that phase afresh, whatever was under way: she is up, on her own tile, with full sanity for the
   * player. A new boss, so that no hit of the player's in flight carries over (`CombatSystem`); hers are dropped here.
   */
  enterBossHpPhase(
    hp: number,
    ctx: Pick<
      EncounterContext,
      'tick' | 'world' | 'spawnNpc' | 'despawnNpc' | 'releasePlayerMovementBind' | 'replacePlayerInventoryItem'
    > &
      Pick<EncounterCommandContext, 'resetPlayerHostileTargets'>,
    phase?: string,
  ): void {
    ctx.releasePlayerMovementBind();
    // The new boss takes the old one's id, so nothing aimed at the old fight carries over to her.
    ctx.resetPlayerHostileTargets?.();
    ctx.world.removePendingHitsBySource(WHISPERER_ID);
    this.clearSpecial(ctx);
    // Whatever is left of the old fight, the corpses of its souls included.
    for (const npc of ctx.world.getNpcs()) ctx.despawnNpc(npc.id);
    this.clearFight();
    this.specialsUsed = specialsPassed(hp);
    this.enrage = null;
    this.turnsFromTick = ctx.tick;
    const boss = createWhisperer(C.WHISPERER_TILE, C.VOLLEY_INTERVAL_TICKS, ctx.tick + 1);
    boss.spawnTick = ctx.tick;
    boss.vitals.hp = hp;
    this.wake(boss, ctx.tick);
    if (phase === ENRAGE_PHASE) this.startEnrage(boss, ctx.tick);
    ctx.spawnNpc(boss);
    // Now, not as the next tick ends: a paused run shows the jump at once.
    this.showSpecial(boss, ctx);
  }

  /** She is up in her own form by `tick`, without the Odd Figure's rise. */
  private wake(boss: NpcActor, tick: number): void {
    this.riseTick = Math.min(this.riseTick ?? tick, tick);
    this.takeOwnForm(boss);
  }

  /** The Odd Figure has no Attack option (recorded); in her own form she can be attacked but for the start of the enrage. */
  private takeOwnForm(boss: NpcActor): void {
    boss.npcTypeId = WHISPERER_NPC_ID;
    boss.attackBlockedUntilTick = this.enrage ? this.enrage.startTick + C.ENRAGE_ATTACKABLE_TICKS : undefined;
  }

  /** The enrage's own clock from `tick`, in place of whatever her last attack left on hers. */
  private startEnrage(boss: NpcActor, tick: number): void {
    this.specialsUsed = C.SPECIAL_HP.length;
    this.enrage = { startTick: tick, shots: 0 };
    this.takeOwnForm(boss);
    this.schedule(boss, tick, C.ENRAGE_FIRST_SHOT_TICKS);
  }

  /** Notes what she takes from this tick on, as a special starts or ends or the player crosses. */
  private noteDamageShare(tick: number): void {
    const { shadowRealm, outside } = C.SPECIAL_DAMAGE_PERCENT;
    const reduced = this.special !== null || (this.reducedUntilTick !== null && tick < this.reducedUntilTick);
    this.damageShares.push({ tick, percent: reduced ? (this.shadowRealm ? shadowRealm : outside) : 100 });
  }

  /** The share for a hit launched on `launchTick`: the latest change at or before it, the last noted on a tie. */
  private damageShareAt(launchTick: number): number {
    let share: { readonly tick: number; readonly percent: number } | undefined;
    for (const entry of this.damageShares) {
      if (entry.tick <= launchTick && (!share || entry.tick >= share.tick)) share = entry;
    }
    return share?.percent ?? 100;
  }

  /** Drops the end of a finished special's reduction, still to come on `tick`. Hits already launched keep theirs. */
  private dropShareTail(tick: number): void {
    this.reducedUntilTick = null;
    this.damageShares = this.damageShares.filter((entry) => entry.tick <= tick);
  }

  private clearSpecial(ctx: Pick<EncounterContext, 'despawnNpc' | 'tick'>): void {
    this.special?.run?.clear(ctx);
    this.laterHits = [];
    this.laterBossHits = [];
    this.special = null;
    this.fragmentReady = false;
    this.shadowRealm = false;
    this.realmExitTick = null;
    this.crossing = null;
    this.bindDueTick = null;
    this.bindCastTick = null;
    this.bindLandTick = null;
    this.dropShareTail(ctx.tick);
    this.noteDamageShare(ctx.tick);
    this.installArena();
  }

  private clearAttacks(): void {
    this.volley = null;
    this.impacts = [];
    this.tentaclesDueTick = null;
    this.secondMelee = null;
  }

  createNpcs(): NpcActor[] {
    this.riseTick = this.opensUndisturbed() ? null : SIMULATION_START_TICK;
    const firstDelay = this.startPhase.value === ENRAGE_PHASE ? C.ENRAGE_FIRST_SHOT_TICKS : C.FIRST_VOLLEY_DELAY_TICKS;
    const firstActionTick = this.riseTick === null ? null : this.riseTick + firstDelay;
    const boss = createWhisperer(C.WHISPERER_TILE, C.VOLLEY_INTERVAL_TICKS, firstActionTick);
    boss.vitals.hp = this.startPhase.hp;
    return [boss];
  }

  prepareInventory(inventory: Inventory): Inventory {
    return withFragment(inventory);
  }

  getNpcDamageSourceLabel(): string {
    return 'The Whisperer';
  }

  getEngineRules(): EncounterEngineRules {
    return {
      onTickStart: (ctx) => {
        if (this.crossing && ctx.tick >= this.crossing.tick) {
          ctx.teleportPlayer(this.crossing.tile, ctx.player.facing, { keepInteraction: true });
          this.enterRealm(this.crossing.shadowRealm, ctx);
          this.crossing = null;
        }
        this.realmClock++;
        // The sanity goes in `resolveHazards`, once the tick's Infinite Health is known.
        return this.realmDrains() ? { prayerPointsDelta: -C.SHADOW_REALM_DRAIN } : null;
      },
      onPlayerDamageTaken: ({ source, baseDamage, tick }) => {
        const lost = SANITY_SOURCES.has(source) ? -this.changeSanity(-baseDamage, tick) : 0;
        return lost > 0 ? { playerHitsplats: [{ amount: lost, hitsplatType: 'sanity_drain' }] } : null;
      },
      // Recorded in Awakened, five of five: a click that crosses ends the attack, where a crossing she forces does not.
      itemUseEndsAttack: (itemId) => this.fragmentReady && isFragment(itemId),
      // Recorded in Awakened: all eight Ice Barrages cast on her as she chased landed, and none splashed. The Wiki has it for the standard binding spells too.
      playerAttackAlwaysAccurate: ({ targetId, spellId }) =>
        targetId === WHISPERER_ID &&
        this.bindCastTick !== null &&
        spellId !== undefined &&
        getSpellCastInfo(spellId)?.secondaryEffect?.kind === 'freeze',
      resolveTargetHitDamage: ({ target, damage, launchTick }) => {
        if (target.id !== WHISPERER_ID) return { kind: 'damage', damage };
        const percent = this.damageShareAt(launchTick);
        // Awakened: "immune to stat drains" (Wiki, Awakened mode).
        return { kind: 'damage', damage: Math.floor((damage * percent) / 100), blockStatDrains: true };
      },
    };
  }

  private realmDrains(): boolean {
    return this.shadowRealm && this.realmClock % C.SHADOW_REALM_DRAIN_TICKS === 0;
  }

  /** Returns what it changed. */
  private changeSanity(amount: number, tick: number): number {
    const before = this.sanity;
    this.sanity = this.infiniteSanity ? C.MAX_SANITY : Math.max(0, Math.min(C.MAX_SANITY, before + amount));
    if (this.sanity > 0) this.emptyTick = null;
    else this.emptyTick ??= tick;
    return this.sanity - before;
  }

  private gainSanity(amount: number, ctx: EncounterContext): void {
    const gained = this.changeSanity(amount, ctx.tick);
    if (gained <= 0) return;
    ctx.tickEvents.emit({
      type: 'hitsplat_spawned',
      targetId: 'player',
      amount: gained,
      hitsplatType: 'sanity_restore',
    });
  }

  private loseSanity(amount: number, ctx: EncounterContext): void {
    const lost = -this.changeSanity(-amount, ctx.tick);
    if (lost <= 0) return;
    ctx.tickEvents.emit({ type: 'hitsplat_spawned', targetId: 'player', amount: lost, hitsplatType: 'sanity_drain' });
  }

  private say(ctx: EncounterContext, message: keyof typeof C.WHISPERER_MESSAGES): void {
    ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [C.WHISPERER_MESSAGES[message]] });
  }

  private cross(shadowRealm: boolean, ctx: EncounterContext): void {
    // A special that ends on the tick of a click turns that crossing around.
    if ((this.crossing?.shadowRealm ?? this.shadowRealm) === shadowRealm) return;
    // Recorded, 12 of 12: the step of the tick it starts on is undone, a forced crossing's too, and the walk ends.
    this.crossing = { tick: ctx.tick + C.CROSSING_TICKS, shadowRealm, tile: [...ctx.playerPos] };
    if (shadowRealm) this.holdFacing(ctx.tick + C.FACING_HOLD_TICKS.crossing);
    emitWhispererAudio(ctx.tickEvents, 'crossing');
  }

  private holdFacing(untilTick: number): void {
    this.turnsFromTick = Math.max(this.turnsFromTick, untilTick);
  }

  private enterRealm(shadowRealm: boolean, ctx: RealmChangeContext): void {
    this.shadowRealm = shadowRealm;
    this.noteDamageShare(ctx.tick);
    this.special?.run?.onRealmChange?.(shadowRealm, ctx);
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  resolveHazards(ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): EnvironmentalDamage[] {
    const damages: EnvironmentalDamage[] = [];
    // Read every tick, before anything takes sanity: the toggle can change mid-fight, and fills the bar when it does.
    this.infiniteSanity = mechanics.infiniteHealth === true;
    if (this.infiniteSanity) this.changeSanity(C.MAX_SANITY, ctx.tick);
    if (ctx.tick === this.deathTick) this.changeSanity(C.MAX_SANITY, ctx.tick);
    // Recorded: her death stops the sanity's drain, and leaves the prayer's until the player is out.
    if (this.realmDrains() && this.deathTick === null) this.changeSanity(-C.SHADOW_REALM_DRAIN, ctx.tick);
    // The health tool takes her to 0 between ticks, and her defeat is told only as the next one ends: until then
    // things go as they do after it (`onNpcDefeated`).
    const fallen = ctx.world.getNpc(WHISPERER_ID)?.alive === false;
    const fallenForGood = fallen && this.enrage !== null;
    for (const { tick, magic } of this.impacts) {
      if (tick === ctx.tick && !fallenForGood)
        emitWhispererAudio(ctx.tickEvents, magic ? 'magicImpact' : 'rangedImpact');
    }
    this.impacts = this.impacts.filter(({ tick }) => tick > ctx.tick);
    if (this.realmExitTick !== null && ctx.tick >= this.realmExitTick) {
      this.realmExitTick = null;
      this.cross(false, ctx);
    }
    for (const itemId of ctx.inputs?.usedItemIds ?? []) {
      if (!isFragment(itemId)) continue;
      if (this.fragmentReady) this.cross(!this.shadowRealm, ctx);
      else this.say(ctx, 'unresponsive');
    }
    this.resolveInsanity(ctx, damages);
    if (!fallen && ctx.tick === this.bindLandTick) {
      this.bindLandTick = null;
      // With the chase already over it holds for this tick alone.
      ctx.bindPlayerMovementUntil(ctx.tick + (this.bindCastTick === null ? 1 : C.BIND_HOLD_TICKS));
      this.say(ctx, 'bind');
      emitWhispererAudio(ctx.tickEvents, 'bindLand');
    }
    for (const { tick, damage } of this.laterHits) if (!fallen && tick === ctx.tick) damages.push(damage);
    this.laterHits = this.laterHits.filter(({ tick }) => tick > ctx.tick);
    if (!fallen && this.secondMelee?.tick === ctx.tick) {
      damages.push(this.meleeHit(this.secondMelee.damage));
      this.secondMelee = null;
    }
    for (const wave of this.waves) {
      const age = ctx.tick - wave.spawnTick;
      if (age === 1) emitWhispererAudio(ctx.tickEvents, 'tentacleLash');
      if (age === 2) emitWhispererAudio(ctx.tickEvents, 'tentacleSplash', wave.target);
      if (!fallenForGood && age === C.TENTACLE_HIT_TICKS && wave.tiles.has(coordToStr(ctx.playerPos))) {
        emitWhispererAudio(ctx.tickEvents, 'tentacleHit');
        damages.push({ source: TENTACLE_SOURCE, attackType: 'typeless', baseDamage: C.TENTACLE_DAMAGE });
      }
      if (ctx.tick >= wave.spawnTick + C.TENTACLE_LIFE_TICKS) for (const id of wave.ids) ctx.despawnNpc(id);
    }
    this.waves = this.waves.filter((wave) => ctx.tick < wave.spawnTick + C.TENTACLE_LIFE_TICKS);
    return damages;
  }

  /** "Upon reaching 0 health, the Whisperer will heal" (Wiki, Enrage phase), at once. A new life: the player's hits still in flight are lost. */
  private healIntoEnrage(boss: NpcActor, ctx: EncounterContext): void {
    reviveNpc(boss);
    applyNpcHealing(boss, C.ENRAGE_HP, ctx.tickEvents, 'phase');
    emitWhispererAudio(ctx.tickEvents, 'enrageHeal');
  }

  /** Counted from the tick the sanity ran out, whatever took it: a drain comes before this, an attack after it. */
  private resolveInsanity(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    if (this.emptyTick === null || this.outcome.phase !== 'active') return;
    const since = ctx.tick - this.emptyTick - C.INSANITY_FIRST_TICKS;
    if (since < 0 || since % C.INSANITY_TICKS !== 0) return;
    const baseDamage = C.INSANITY_STEP_DAMAGE * (1 + since / C.INSANITY_TICKS);
    damages.push({ source: 'Insanity', attackType: 'typeless', baseDamage });
  }

  /** She stands still but for the walk after a bind. */
  moveNpc(actor: NpcActor, ctx: EncounterContext): Iterable<NpcMovementRequest> {
    const player = ctx.world.getPlayer();
    if (actor.id !== WHISPERER_ID || !actor.alive || !player?.alive || this.bindCastTick === null) return [];
    const chased = ctx.tick - this.bindCastTick - C.CHASE_DELAY_TICKS;
    if (chased < 0 || chased >= C.CHASE_TICKS || this.givesUpChase(actor)) return [];
    // Recorded in Awakened, twice: a freeze from before she sets out does not hold her, nor keep the player from freezing
    // her on her way.
    if (chased === 0 && actor.debuffs) {
      actor.debuffs = { ...actor.debuffs, boundFromTick: undefined, boundUntilTick: undefined };
    }
    if (isNpcBound(actor, ctx.tick) || isInMeleeReach(player.position, actor.position)) return [];
    return pursuePlayer(actor, player.position, this.random, {
      size: actor.size,
      maxSpeed: 1,
      canOccupy: isArenaFootprintWalkable,
      underFootprint: 'hold',
      unreachable: 'nearest-reachable',
    });
  }

  processNpcTick(
    actor: NpcActor,
    ctx: EncounterContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterTickResult {
    const player = ctx.world.getPlayer();
    if (actor.id !== WHISPERER_ID || !actor.alive || !player?.alive) return { environmentalDamages: [] };
    this.takeTriggered(actor, ctx);
    if (this.riseTick === null) return { environmentalDamages: [] };
    if (ctx.tick < this.riseTick) {
      // Her turn comes before the player's: this holds them where they stand, reaching down.
      if (ctx.tick === this.riseTick - 1) ctx.forceMovePlayer(player.position, { sequenceId: C.PLAYER_DISTURB_SEQ });
      return { environmentalDamages: [] };
    }
    if (ctx.tick === this.riseTick && actor.combat.nextActionTick === 0) {
      this.turnsFromTick = ctx.tick + C.FACING_HOLD_TICKS.opening;
      this.schedule(actor, ctx.tick, C.FIRST_VOLLEY_DELAY_TICKS);
      actor.combat.attackSpeed = C.VOLLEY_INTERVAL_TICKS;
      this.clip(ctx, 'emerge');
      this.knockBack(player.position, actor, ctx);
    }
    if (ctx.tick >= this.riseTick + C.EMERGE_TICKS) this.takeOwnForm(actor);

    // After the player's own hits of the tick, which land as her turn starts (recorded).
    for (const { tick, damage } of this.laterBossHits) {
      if (tick === ctx.tick) hurtBySouls(actor, damage, ctx.tickEvents, true);
    }
    this.laterBossHits = this.laterBossHits.filter(({ tick }) => tick > ctx.tick);
    this.raiseDueTentacles(actor, ctx, mechanics);
    if (this.enrage) return this.actEnraged(this.enrage, actor, ctx, mechanics);
    if (this.special) return this.stepSpecial(actor, ctx);
    if (this.bindDueTick !== null) {
      if (ctx.tick >= this.bindDueTick) this.castBind(actor, ctx, mechanics);
      return { environmentalDamages: [] };
    }
    const castTick = this.bindCastTick;
    if (castTick !== null && this.givesUpChase(actor)) {
      // A bind still on its way lands all the same (recorded).
      this.bindCastTick = null;
      ctx.releasePlayerMovementBind();
      this.schedule(actor, ctx.tick, C.CHASE_GIVE_UP_VOLLEY_TICKS);
    } else if (castTick !== null && this.chaseReaches(actor, ctx, castTick)) {
      return this.melee(actor, ctx, ctx.tick < castTick + C.BIND_LAND_TICKS + C.BIND_HOLD_TICKS);
    }
    const due = actor.combat.nextActionTick;
    if (
      !this.volley &&
      ctx.tick >= due - this.specialLead &&
      actor.vitals.hp <= (C.SPECIAL_HP[this.specialsUsed] ?? 0)
    ) {
      this.startSpecial(actor, ctx);
      return { environmentalDamages: [] };
    }
    if (ctx.tick < due && !this.volley) return { environmentalDamages: [] };
    // "If the player runs into melee distance in the middle of a volley, she will immediately cancel it for a melee
    // attack" (Wiki, Fight overview).
    if (isInMeleeReach(player.position, actor.position)) return this.melee(actor, ctx);

    const volley = this.volley ?? this.startVolley(actor, ctx.tick, mechanics[WHISPERER_VOLLEYS_KEY] !== false);
    const index = ctx.tick - volley.startTick;
    const style = volley.styles[index];
    if (index >= volley.styles.length - 1) this.volley = null;
    return style ? this.shoot(style, index, actor, ctx, volley.enabled) : { environmentalDamages: [] };
  }

  /** On the tick of her first 0 hitpoints she takes no turn, but a finished volley's wave still rises (recorded). */
  completeNpcBand(ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): EnvironmentalDamage[] {
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (boss?.alive === false && !this.enrage) this.raiseDueTentacles(boss, ctx, mechanics);
    return [];
  }

  private raiseDueTentacles(
    boss: NpcActor,
    ctx: EncounterContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): void {
    if (this.tentaclesDueTick === null || ctx.tick < this.tentaclesDueTick) return;
    this.tentaclesDueTick = null;
    // Drawn with the Tentacles switch off too, so that it never shifts the rolls after it.
    const spots = this.volleySpots(boss, ctx);
    if (mechanics[WHISPERER_TENTACLES_KEY] !== false) this.raiseTentacles(spots, boss, ctx);
  }

  private startVolley(actor: NpcActor, tick: number, enabled: boolean): Volley {
    const first: ShotStyle = this.random() < 0.5 ? 'range' : 'magic';
    const volley = { startTick: tick, styles: volleyStyles(volleyPattern(this.specialsUsed), first), enabled };
    this.volley = volley;
    this.tentaclesDueTick = tick + volley.styles.length - 1 + C.TENTACLE_DELAY_TICKS;
    const late = this.specialsUsed >= C.LATE_VOLLEY_SPECIALS;
    this.schedule(actor, tick, late ? C.LATE_VOLLEY_INTERVAL_TICKS : C.VOLLEY_INTERVAL_TICKS);
    return volley;
  }

  /** Refused while she is at 0 hitpoints, before her heal and after her death: there is no one to attack. */
  executeCommand(command: EncounterCommand, ctx: EncounterCommandContext): EncounterCommandResult | undefined {
    if (command.encounter !== WHISPERER_KIND || !ctx.world.getNpc(WHISPERER_ID)?.alive) return undefined;
    const { attack } = command;
    this.triggered = attack === 'tentacles' ? { ...this.triggered, tentacles: true } : { ...this.triggered, attack };
    return {};
  }

  private takeTriggered(actor: NpcActor, ctx: EncounterContext): void {
    const { attack, tentacles } = this.triggered;
    if (attack === null && !tentacles) return;
    this.triggered = NOTHING_TRIGGERED;
    if (actor.npcTypeId === ODD_FIGURE_NPC_ID) {
      this.wake(actor, ctx.tick);
      // Not risen yet: her opening counts from here, in place of the rise that throws the player back.
      if (actor.combat.nextActionTick === 0) {
        this.turnsFromTick = ctx.tick;
        this.schedule(actor, ctx.tick, C.FIRST_VOLLEY_DELAY_TICKS);
      }
    }
    if (attack !== null) this.startTriggered(attack, actor, ctx);
    if (tentacles) this.raiseTentacles(this.volleySpots(actor, ctx), actor, ctx);
  }

  /**
   * `attack` in place of whatever is under way, which goes as it does in a phase jump. The fight around it stands: her
   * place, the sanity, and her health but for the enrage's. A special started here is not one of her eight. A volley or
   * a bind comes with its Practice switch off too; the enrage's own attacks follow theirs.
   */
  private startTriggered(attack: NonNullable<Triggered['attack']>, actor: NpcActor, ctx: EncounterContext): void {
    ctx.releasePlayerMovementBind();
    this.clearAttacks();
    ctx.world.removePendingHitsBySource(WHISPERER_ID);
    this.clearSpecial(ctx);
    for (const npc of ctx.world.getNpcs()) if (npc.id !== WHISPERER_ID) ctx.despawnNpc(npc.id);
    this.waves = [];
    this.enrage = null;
    if (attack === 'volley') this.startVolley(actor, ctx.tick, true);
    else if (attack === 'bind') this.launchBind(actor, ctx);
    else if (attack === 'enrage') {
      actor.vitals.hp = C.ENRAGE_HP;
      this.startEnrage(actor, ctx.tick);
    } else this.beginSpecial(attack, actor, ctx);
  }

  private clip(ctx: EncounterContext, clipId: string): void {
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: WHISPERER_ID, clipId, delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
  }

  /** The Odd Figure can be disturbed until she has taken her own form; a click as she rises does nothing more. */
  acceptsInput(input: EncounterInput, ctx: EncounterEngineContext): boolean {
    return (
      input.kind === 'npcInteraction' &&
      input.targetId === WHISPERER_ID &&
      ctx.world.getNpc(WHISPERER_ID)?.npcTypeId === ODD_FIGURE_NPC_ID
    );
  }

  onNpcInteraction(_input: EncounterNpcInteraction, ctx: EncounterContext): void {
    this.riseTick ??= ctx.tick + C.DISTURB_WAKE_TICKS;
  }

  /** Straight away from her, as far as the water goes. Recorded from the north; the other sides are UNVERIFIED (question 1). */
  private knockBack([x, y]: Coordinate, { position: [bx, by] }: NpcActor, ctx: EncounterContext): void {
    const walkable = getArenaConfig().walkableTiles;
    const dx = x < bx ? -1 : x >= bx + WHISPERER_SIZE ? 1 : 0;
    const dy = y < by ? -1 : y >= by + WHISPERER_SIZE ? 1 : 0;
    let to: Coordinate = [x, y];
    for (let step = 1; step <= C.KNOCK_BACK_TILES; step++) {
      const next: Coordinate = [x + dx * step, y + dy * step];
      if (walkable && !walkable.has(coordToStr(next))) break;
      to = next;
    }
    ctx.forceMovePlayer(to, { sequenceId: C.PLAYER_KNOCK_BACK_SEQ });
    emitWhispererAudio(ctx.tickEvents, 'knockBack');
  }

  private startSpecial(actor: NpcActor, ctx: EncounterContext): void {
    const order = C.SPECIAL_ROTATIONS[this.rotation];
    this.beginSpecial(order[this.specialsUsed % order.length], actor, ctx);
    this.specialsUsed++;
  }

  private beginSpecial(kind: C.SpecialKind, actor: NpcActor, ctx: EncounterContext): void {
    this.clearAttacks();
    this.special = { kind, startTick: ctx.tick, run: null };
    this.dropShareTail(ctx.tick);
    this.noteDamageShare(ctx.tick);
    actor.combat.lastAttackTick = ctx.tick;
    this.clip(ctx, 'teleport');
  }

  private specialFight(boss: NpcActor, ctx: EncounterContext, damages: EnvironmentalDamage[]): SpecialFight {
    return {
      ctx,
      boss,
      random: this.random,
      shadowRealm: this.shadowRealm,
      damages,
      hitLater: (ticks, damage) => this.laterHits.push({ tick: ctx.tick + ticks, damage }),
      hurtBossLater: (ticks, damage) => this.laterBossHits.push({ tick: ctx.tick + ticks, damage }),
      gainSanity: (amount) => this.gainSanity(amount, ctx),
      loseSanity: (amount) => this.loseSanity(amount, ctx),
      closeFragment: () => this.closeFragment(ctx),
      say: (message) => this.say(ctx, message),
    };
  }

  private closeFragment(ctx: EncounterContext): void {
    if (!this.fragmentReady) return;
    this.fragmentReady = false;
    this.say(ctx, 'deplete');
  }

  private stepSpecial(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const special = this.special;
    if (!special) return { environmentalDamages: [] };
    const { kind } = special;
    const age = ctx.tick - special.startTick;
    const pulse = C.SPECIAL_ACTIVATION_TICKS[kind];
    if (age === 1) {
      const tile = kind === 'screech' ? C.SCREECH_TILE : C.WHISPERER_TILE;
      actor.position = [...tile];
      actor.previousPosition = [...tile];
      // Recorded, 12 of 12: she comes up facing the player, before their step, and holds or turns from there.
      actor.facing = exactBearing(ctx.playerPos[0] - (tile[0] + 1), ctx.playerPos[1] - (tile[1] + 1));
      this.holdFacing(ctx.tick + C.FACING_HOLD_TICKS[kind]);
      this.clip(ctx, kind === 'souls' ? 'souls' : 'appear');
      this.say(ctx, kind);
    }
    if (age === 3) this.clip(ctx, kind === 'souls' ? 'soulChant' : kind === 'seeds' ? 'bind' : 'screech');
    if (age === 3 && kind === 'screech') emitWhispererAudio(ctx.tickEvents, 'screechRise');
    const damages: EnvironmentalDamage[] = [];
    const fight = this.specialFight(actor, ctx, damages);
    if (age === pulse) {
      special.run = new SPECIALS[kind]();
      this.fragmentReady = true;
      this.say(ctx, 'pulse');
      emitWhispererAudio(ctx.tickEvents, 'pulse');
      special.run.start(fight);
    } else if (special.run?.step(age - pulse, fight)) this.finishSpecial(actor, ctx);
    // Columns rise and fall on her turn, before the player moves.
    if (kind === 'screech') this.installArena();
    return { environmentalDamages: damages };
  }

  private finishSpecial(actor: NpcActor, ctx: EncounterContext): void {
    const special = this.special;
    if (!special) return;
    this.closeFragment(ctx);
    special.run?.clear(ctx);
    this.special = null;
    // The reduction outlasts the special; crossings before it runs out are noted at their realm's share.
    this.reducedUntilTick = ctx.tick + C.SPECIAL_DAMAGE_TAIL_TICKS[special.kind];
    this.noteDamageShare(ctx.tick);
    this.damageShares.push({ tick: this.reducedUntilTick, percent: 100 });
    this.installArena();
    const end = special.run?.endTicks ?? C.SPECIAL_END_TICKS[special.kind];
    if (end.exit === 0) this.cross(false, ctx);
    else this.realmExitTick = ctx.tick + end.exit;
    this.bindDueTick = ctx.tick + end.bind;
    this.schedule(actor, this.bindDueTick, C.BIND_NEXT_VOLLEY_TICKS);
  }

  private castBind(actor: NpcActor, ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): void {
    this.bindDueTick = null;
    // "If the Whisperer is damaged below the next special attack health threshold, she will begin that special rather
    // than launch the bind" (Wiki, Post Special Attack Bind).
    if (actor.vitals.hp <= (C.SPECIAL_HP[this.specialsUsed] ?? 0)) {
      this.startSpecial(actor, ctx);
      return;
    }
    if (mechanics[WHISPERER_BIND_KEY] !== false) this.launchBind(actor, ctx);
    // Her clock runs on as after a bind and a chase that reached no one.
    else this.schedule(actor, ctx.tick, C.BIND_NEXT_VOLLEY_TICKS, C.SPECIAL_LEAD_TICKS.bind);
  }

  private launchBind(actor: NpcActor, ctx: EncounterContext): void {
    const player = ctx.world.getPlayer();
    if (!player) return;
    this.bindCastTick = ctx.tick;
    this.bindLandTick = ctx.tick + C.BIND_LAND_TICKS;
    this.schedule(actor, ctx.tick, C.BIND_NEXT_VOLLEY_TICKS, C.SPECIAL_LEAD_TICKS.bind);
    emitWhispererAudio(ctx.tickEvents, 'bindCast');
    const target = actorVisualTarget(player);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: WHISPERER_ID, clipId: 'bind', delayCycles: 0 }],
      projectiles: [
        {
          spotAnimId: C.SPECIAL_SPOTANIMS.bind,
          sourcePosition: npcProjectileSource(actor),
          target,
          ...C.BIND_PROJECTILE,
        },
      ],
      graphics: [
        {
          spotAnimId: C.SPECIAL_SPOTANIMS.bindCast,
          target: actorVisualTarget(actor),
          delayCycles: 0,
          height: 120,
        },
        {
          spotAnimId: C.SPECIAL_SPOTANIMS.bindImpact,
          target,
          delayCycles: C.BIND_IMPACT_DELAY_CYCLES,
          height: 100,
        },
      ],
    });
  }

  /** "The Whisperer will simply cancel the melee attempt if she falls below 100 health" (Wiki, Post Special Attack Bind), once her last special is behind her. Recorded, nine of nine, on the very tick. */
  private givesUpChase(actor: NpcActor): boolean {
    return this.specialsUsed >= C.SPECIAL_HP.length && actor.vitals.hp < C.CHASE_MIN_HP;
  }

  /** Her chase: a freeze ends it and the player's bind (Wiki), and so does reaching the player (recorded), which is when it is true: on the turn after the step that brings her there, if the player is still in reach. */
  private chaseReaches(actor: NpcActor, ctx: EncounterContext, castTick: number): boolean {
    const chased = ctx.tick - castTick - C.CHASE_DELAY_TICKS;
    if (chased < 0) return false;
    if (isNpcBound(actor, ctx.tick)) {
      this.bindCastTick = null;
      ctx.releasePlayerMovementBind();
      // Frozen on the player's turn, after hers: this is the tick after.
      this.schedule(actor, ctx.tick - 1, C.FREEZE_NEXT_VOLLEY_TICKS, C.SPECIAL_LEAD_TICKS.freeze);
      return false;
    }
    if (actor.isMoving) return false;
    if (isInMeleeReach(ctx.playerPos, actor.position)) {
      this.bindCastTick = null;
      // Her turn comes before the player's, who walked on the tick of her swing (recorded).
      ctx.releasePlayerMovementBind(ctx.tick);
      return true;
    }
    if (chased >= C.CHASE_TICKS) this.bindCastTick = null;
    return false;
  }

  private actEnraged(
    enrage: { readonly startTick: number; shots: number },
    actor: NpcActor,
    ctx: EncounterContext,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): EncounterTickResult {
    const age = ctx.tick - enrage.startTick;
    if (age === C.ENRAGE_PULL_TICKS) {
      this.cross(true, ctx);
      this.say(ctx, 'enrage');
      this.clip(ctx, 'appear');
    }
    if (ctx.tick < actor.combat.nextActionTick) return { environmentalDamages: [] };
    if (isInMeleeReach(ctx.playerPos, actor.position)) return this.melee(actor, ctx);
    const shot = enrage.shots++;
    this.schedule(actor, ctx.tick, C.ENRAGE_ATTACK_TICKS);
    if (shot % 2 === 1) {
      const spots = scatteredSpots(ctx.playerPos, this.random, C.ENRAGE_TENTACLE_DRAWS);
      if (mechanics[WHISPERER_TENTACLES_KEY] !== false) this.raiseTentacles(spots, actor, ctx);
    }
    return this.shoot(shot % 2 === 0 ? 'magic' : 'range', shot, actor, ctx, mechanics[WHISPERER_VOLLEYS_KEY] !== false);
  }

  private schedule(
    actor: NpcActor,
    tick: number,
    ticks: number,
    specialLead: number = C.SPECIAL_LEAD_TICKS.volley,
  ): void {
    this.specialLead = specialLead;
    actor.combat.nextActionTick = tick + ticks;
    actor.combat.attackSpeed = ticks;
  }

  /** With `enabled` false, only the shot's rolls: none is fired, and the ones after it stay as they would have been. */
  private shoot(
    style: ShotStyle,
    index: number,
    actor: NpcActor,
    ctx: EncounterContext,
    enabled: boolean,
  ): EncounterTickResult {
    const player = ctx.world.getPlayer();
    if (!player) return { environmentalDamages: [] };
    const magic = style === 'magic';
    const attack = resolveAttackRequest({
      attacker: actor,
      target: player,
      random: this.random,
      plan: {
        formulaStyle: magic ? 'magic' : 'ranged',
        damageType: style,
        attackKind: magic ? 'magic_fire' : 'range_arrow',
        maxHit: C.SHOT_MAX_HIT[style],
        impactDelayTicks: C.SHOT_IMPACT_TICKS,
        // Blocked "if activated before the projectile hits the player" (Wiki, Fight overview).
        prayerCheckAt: 'impact',
        // Recorded, 13 of 13: her first 0 hitpoints stop none already launched. Her death stops the enrage's: "any
        // attacks launched in transition will not cause damage" (Wiki, Enrage phase).
        sourceDeathPolicy: this.enrage ? 'cancel-before-impact' : 'persist',
      },
    });
    if (!attack) throw new TypeError('Missing Whisperer formula stats');
    if (!enabled) return { environmentalDamages: [] };
    actor.combat.attackStyle = style;
    this.impacts.push({ tick: ctx.tick + C.SHOT_IMPACT_TICKS, magic });
    actor.combat.lastAttackTick = ctx.tick;
    const target = actorVisualTarget(player);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [
        {
          actorId: WHISPERER_ID,
          clipId: `${magic ? 'magic' : 'ranged'}${index % 2 === 0 ? 'A' : 'B'}`,
          delayCycles: 0,
        },
      ],
      projectiles: [
        {
          spotAnimId: magic ? C.WHISPERER_SPOTANIMS.magic : C.WHISPERER_SPOTANIMS.ranged,
          sourcePosition: npcProjectileSource(actor),
          target,
          ...C.SHOT_PROJECTILE,
        },
      ],
      graphics: magic
        ? [
            {
              spotAnimId: C.WHISPERER_SPOTANIMS.magicImpact,
              target,
              delayCycles: C.SHOT_PROJECTILE.endDelayCycles,
              height: C.SHOT_PROJECTILE.endHeight,
            },
          ]
        : [],
    });
    return { environmentalDamages: [], npcAttacks: [attack] };
  }

  /** `inHold`: it ends a chase before the bind would have let go of the player. */
  private melee(actor: NpcActor, ctx: EncounterContext, inHold = false): EncounterTickResult {
    // The volley goes, and its tentacles with it (recorded in the regular fight).
    this.clearAttacks();
    if (inHold) this.schedule(actor, ctx.tick, C.HOLD_MELEE_RECOVERY_TICKS, C.SPECIAL_LEAD_TICKS.holdMelee);
    else this.schedule(actor, ctx.tick, C.MELEE_RECOVERY_TICKS, C.SPECIAL_LEAD_TICKS.melee);
    emitWhispererAudio(ctx.tickEvents, 'melee');
    const [low, high] = C.MELEE_DAMAGE;
    const damage = low + Math.floor(this.random() * (high - low + 1));
    this.secondMelee = { tick: ctx.tick + 1, damage };
    actor.combat.attackStyle = 'melee';
    actor.combat.lastAttackTick = ctx.tick;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: WHISPERER_ID, clipId: 'melee', delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
    return { environmentalDamages: [this.meleeHit(damage)] };
  }

  private meleeHit(damage: number): EnvironmentalDamage {
    return {
      source: 'The Whisperer',
      attackType: 'melee',
      baseDamage: damage,
      prayerReduction: { type: 'cap', value: protectedMeleeDamage(damage) },
      // Wiki, Ring of recoil: it answers melee as it does her shots.
      dealtById: WHISPERER_ID,
    };
  }

  /** A volley's: the "X", or from the fourth special on, on a coin flip, the two rows. */
  private volleySpots(boss: NpcActor, ctx: EncounterContext): TentacleSpot[] {
    if (this.specialsUsed < C.ROW_TENTACLE_SPECIALS || this.random() < 0.5) {
      return tentacleSpots(ctx.playerPos, this.random, (center) => !this.canRise(center, boss));
    }
    // North and south of the player, but for the two recorded waves where she stood on one of them.
    const rows = rowSpots(ctx.playerPos, true);
    return rows.some(({ center }) => isUnder(center, boss)) ? rowSpots(ctx.playerPos, false) : rows;
  }

  /** Not on the arena's edge, nor where she stands (Wiki, Fight overview). */
  private canRise(center: Coordinate, boss: NpcActor): boolean {
    const walkable = getArenaConfig().walkableTiles;
    return (!walkable || walkable.has(coordToStr(center))) && !isUnder(center, boss);
  }

  private raiseTentacles(candidates: readonly TentacleSpot[], boss: NpcActor, ctx: EncounterContext): void {
    // One wave a tick, a triggered one or the fight's own: they share their ids, and the player takes one hit of either.
    if (this.waves.some(({ spawnTick }) => spawnTick === ctx.tick)) return;
    const spots = candidates.filter(({ center }) => this.canRise(center, boss));
    if (spots.length === 0) return;
    const ids = spots.map((_, index) => `whisperer-tentacle-${ctx.tick}-${index}`);
    spots.forEach(({ center, facing }, index) => {
      ctx.spawnNpc(createTentacle(ids[index], center, facing, ctx.tick));
    });
    this.waves.push({
      spawnTick: ctx.tick,
      target: [...ctx.playerPos],
      ids,
      tiles: new Set(spots.flatMap(({ path }) => path.map(coordToStr))),
    });
    emitWhispererAudio(ctx.tickEvents, 'tentacleRise');
    const tileGraphic = (spotAnimId: number, position: Coordinate, delayCycles: number) => ({
      spotAnimId,
      target: { kind: 'tile' as const, position },
      delayCycles,
      height: 0,
    });
    emitEncounterVisual(ctx.tickEvents, {
      animations: ids.map((actorId) => ({ actorId, clipId: 'lash', delayCycles: C.TENTACLE_LASH_DELAY_CYCLES })),
      projectiles: [],
      graphics: spots.flatMap(({ path }, index) => [
        // Both ride the tentacle and turn with it; the lash's takes the place of the rise's (recorded).
        {
          spotAnimId: C.WHISPERER_SPOTANIMS.tentacleRise,
          target: { kind: 'attached' as const, actorId: ids[index] },
          delayCycles: 0,
          durationCycles: C.TENTACLE_LASH_DELAY_CYCLES,
          height: 0,
        },
        {
          spotAnimId: C.WHISPERER_SPOTANIMS.tentacleLash,
          target: { kind: 'attached' as const, actorId: ids[index] },
          delayCycles: C.TENTACLE_LASH_DELAY_CYCLES,
          height: 0,
        },
        ...path.map((tile, step) =>
          tileGraphic(C.TENTACLE_SPLASHES[step], tile, C.TENTACLE_SPLASH_DELAY_CYCLES + 5 * (step + 1)),
        ),
      ]),
    });
  }

  /** The time left in a special, in place of her health bar (recorded). */
  private charge(tick: number): NpcActor['chargeBar'] {
    if (!this.special?.run) return undefined;
    const { kind, startTick, run } = this.special;
    const bar = run.charge(tick - startTick - C.SPECIAL_ACTIVATION_TICKS[kind]);
    if (!bar || bar.remaining <= 0) return undefined;
    const endTick = tick + bar.remaining;
    return { startTick: endTick - bar.total, endTick, countsDown: true };
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    // She fell before her turn came: a trigger does not wait for her to heal.
    this.triggered = NOTHING_TRIGGERED;
    this.special?.run?.endTick?.(ctx);
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (boss) boss.combat.targetId = ctx.tick < this.turnsFromTick || !boss.alive ? null : 'player';
    this.showSpecial(boss, ctx);
    if (this.emptyTick === ctx.tick) this.say(ctx, 'insanity');
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick && ctx.world.getPlayer()?.alive) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    return [];
  }

  /** Her charge bar, and the fragment glowing while it can be used. After everything in the tick that opens or closes either, her defeat included. */
  private showSpecial(
    boss: NpcActor | null,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'replacePlayerInventoryItem'>,
  ): void {
    if (boss) boss.chargeBar = this.charge(ctx.tick);
    const shown = this.fragmentReady ? GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID : BLACKSTONE_FRAGMENT_ITEM_ID;
    ctx.world.getPlayer()?.inventory.forEach((item, slot) => {
      if (item && isFragment(item.id) && item.id !== shown) ctx.replacePlayerInventoryItem(slot, shown);
    });
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (defeat.npcId !== WHISPERER_ID) {
      const soul = ctx.world.getNpc(defeat.npcId);
      if (soul) soul.deathAnimationTick ??= defeat.tick + C.DEATH_CLIP_DELAY_TICKS;
      if (boss?.alive) this.special?.run?.onNpcDefeated?.(defeat.npcId, this.specialFight(boss, ctx, []));
      return;
    }
    // Defeats come by id. One is not hers if a changed setup has put a new boss in her place since, and a second one
    // told in the same tick, of that new boss, adds nothing to the first.
    if (!boss || boss.alive) return;
    const { shadowRealm } = this;
    this.clearSpecial(ctx);
    this.showSpecial(boss, ctx);
    ctx.releasePlayerMovementBind();
    if (!this.enrage) {
      // Recorded: what she has launched still lands, and so do the waves up or due from a finished volley. One cut
      // short fires no more and raises none.
      this.secondMelee = null;
      if (this.volley) this.tentaclesDueTick = null;
      this.volley = null;
      this.wake(boss, defeat.tick);
      this.startEnrage(boss, defeat.tick);
      this.healIntoEnrage(boss, ctx);
      return;
    }
    this.clearAttacks();
    ctx.world.removePendingHitsBySource(WHISPERER_ID);
    // The tentacles already up finish their lash (recorded), but "any attacks launched in transition will not cause damage" (Wiki, Enrage phase).
    this.waves = this.waves.map((wave) => ({ ...wave, tiles: new Set() }));
    // Recorded, 16 of 16, and the engine's own rule (`promoteHitQueueDeath`): on the killing tick if another hit on her
    // was still to land, else a tick later. The health tool's 0 leaves no such hit to go by.
    const { death } = boss;
    this.deathTick = death && death.causeStage !== 'scripted' ? death.processTick : defeat.tick + 1;
    boss.deathAnimationTick = this.deathTick;
    if (shadowRealm) {
      this.shadowRealm = true;
      this.realmExitTick = this.deathTick + C.DEATH_REALM_EXIT_TICKS;
    }
    if (this.deathTick <= ctx.tick) this.changeSanity(C.MAX_SANITY, ctx.tick);
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: this.deathTick + C.DEATH_TICKS,
      primaryActorId: WHISPERER_ID,
      completionActorIds: [WHISPERER_ID],
    };
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, ctx: Pick<EncounterContext, 'world' | 'tickEvents'>): void {
    // Her hit sound once on every tick she takes a hit, on her centre.
    if (info.targetId !== WHISPERER_ID || this.lastHitSoundTick === info.tick) return;
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (!boss) return;
    this.lastHitSoundTick = info.tick;
    emitWhispererAudio(ctx.tickEvents, 'bossHit', [boss.position[0] + 1, boss.position[1] + 1]);
  }

  getSnapshot(): Extract<EncounterSnapshot, { kind: typeof WHISPERER_KIND }> {
    return {
      kind: this.kind,
      state: {
        volleyPattern: volleyPattern(this.specialsUsed),
        specialsUsed: this.specialsUsed,
        special: this.special?.kind ?? null,
        enraged: this.enrage !== null,
        sanity: this.sanity,
        shadowRealm: this.shadowRealm,
        crossing: this.crossing !== null,
        fragmentReady: this.fragmentReady,
      },
      visuals: { seeds: [...(this.special?.run?.seeds?.() ?? [])] },
    };
  }
}
