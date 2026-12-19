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
import { coordToStr } from '../../core/coordinates';
import type { EncounterCommand } from '../../core/encounters/commands';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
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
import { WHISPERER_KIND } from '../catalog';
import { emitWhispererAudio } from './audioCues';
import type { WhispererCommand } from './commands';
import * as C from './constants';
import { ENRAGE_PHASE, WHISPERER_CONTROLS, WHISPERER_START_PHASE_KEY, whispererStartPhase } from './controls';
import { isFragment, withFragment } from './fragment';
import { SCREECH_SOURCE, Screech } from './specials/screech';
import { CorruptedSeeds, LEECHES_SOURCE } from './specials/seeds';
import { SOULS_SOURCE, SoulSiphon } from './specials/souls';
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

/** "Next to or under her" (Wiki): in her footprint or orthogonally beside it, as for any melee. */
export function isInMeleeReach([x, y]: Coordinate, [bx, by]: Coordinate): boolean {
  const dx = Math.max(bx - x, 0, x - (bx + WHISPERER_SIZE - 1));
  const dy = Math.max(by - y, 0, y - (by + WHISPERER_SIZE - 1));
  return dx + dy <= 1;
}

function isUnder([x, y]: Coordinate, { position: [bx, by] }: NpcActor): boolean {
  return x >= bx && x < bx + WHISPERER_SIZE && y >= by && y < by + WHISPERER_SIZE;
}

const TENTACLE_SOURCE = 'Shadow tentacle';
/** Wiki, Awakened mode: these take as much sanity as they deal damage. */
const SANITY_SOURCES: ReadonlySet<string> = new Set([TENTACLE_SOURCE, SCREECH_SOURCE, LEECHES_SOURCE]);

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
  private volley: { readonly startTick: number; readonly styles: readonly ShotStyle[] } | null = null;
  private tentaclesDueTick: number | null = null;
  private waves: TentacleWave[] = [];
  /** Hits already sent, such as the leeches of failed seeds. */
  private laterHits: { readonly tick: number; readonly damage: EnvironmentalDamage }[] = [];
  /** A debug command, carried out on her turn. */
  private triggered: WhispererCommand['attack'] | null = null;
  /** The tick she rises on, from which every opening time counts. Null while she waits as the Odd Figure. */
  private riseTick: number | null = SIMULATION_START_TICK;
  /** The second half of a melee, the same hit a tick later. */
  private secondMelee: { readonly tick: number; readonly damage: number } | null = null;
  private rotation = 0;
  private specialsUsed = 0;
  /** The special under way; `run` is null until the fragment pulses. */
  private special: { readonly kind: C.SpecialKind; readonly startTick: number; run: Special | null } | null = null;
  /** The share of a hit she takes, from each tick it changed on. A hit goes by the tick it was launched. */
  private damageShares: { readonly tick: number; readonly percent: number }[] = [];
  private fragmentReady = false;
  private shadowRealm = false;
  /** When a finished special lets the player out of the Shadow Realm, and when she casts the bind. */
  private realmExitTick: number | null = null;
  private bindDueTick: number | null = null;
  /** The crossing under way, from the click or pull to the tick the player is in the other realm. */
  private crossing: { readonly tick: number; readonly shadowRealm: boolean } | null = null;
  /** Shots in flight, for their impact sounds. */
  private impacts: { readonly tick: number; readonly magic: boolean }[] = [];
  private lastHitSoundTick: number | null = null;
  /** The bind in flight or holding, with her chase, from its cast. */
  private bindCastTick: number | null = null;
  private sanity: number = C.MAX_SANITY;
  /** Infinite Health keeps sanity full too. */
  private infiniteSanity = false;
  /** Until this tick she keeps her facing; from it she turns with the player. */
  private turnsFromTick: number = SIMULATION_START_TICK + C.FACING_HOLD_TICKS.opening;
  private realmClock = 0;
  private insaneTicks = 0;
  private enrage: { readonly startTick: number; shots: number } | null = null;
  /** When she rises again, healed, from her first 0 hitpoints. */
  private healTick: number | null = null;

  constructor(private seed = newSeed()) {
    this.random = mulberry32(seed);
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
    this.waves = [];
    this.triggered = null;
    this.clearFight();
  }

  /** Back to the start phase, with nothing under way. */
  private clearFight(): void {
    this.clearAttacks();
    this.laterHits = [];
    // Drawn whatever the phase, so a phase never shifts the rolls after it.
    const rotation = Math.floor(mulberry32(this.seed ^ 0x5eed)() * C.SPECIAL_ROTATIONS.length);
    this.rotation = this.startPhase.rotation ?? rotation;
    this.specialsUsed = specialsPassed(this.startPhase.hp);
    this.special = null;
    this.damageShares = [];
    this.fragmentReady = false;
    this.shadowRealm = false;
    this.realmExitTick = null;
    this.crossing = null;
    this.bindDueTick = null;
    this.bindCastTick = null;
    this.sanity = C.MAX_SANITY;
    this.turnsFromTick = SIMULATION_START_TICK + C.FACING_HOLD_TICKS.opening;
    this.realmClock = 0;
    this.insaneTicks = 0;
    this.lastHitSoundTick = null;
    this.healTick = null;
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
    const blocked = [
      ...C.BARRIER_TILES,
      ...columns.flatMap(([x, y]) => [
        [x, y],
        [x + 1, y],
        [x, y + 1],
        [x + 1, y + 1],
      ]),
    ];
    const collisionMap = base.collisionMap ? overlayCollisionMap(base.collisionMap) : null;
    const walkableTiles = base.walkableTiles ? new Set(base.walkableTiles) : null;
    for (const [x, y] of blocked) {
      collisionMap?.flag(x, y, CollisionFlag.OBJECT);
      walkableTiles?.delete(`${x},${y}`);
    }
    return { bounds: base.bounds, walkableTiles, collisionMap };
  }

  private installArena(): void {
    if (this.arenaBase) setArenaConfig(this.blockedArena(this.arenaBase), getArenaAllowUnboundedFallback());
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    this.infiniteSanity = mechanics.infiniteHealth === true;
    const phase = whispererStartPhase(mechanics[WHISPERER_START_PHASE_KEY]);
    if (phase === this.startPhase) return;
    this.startPhase = phase;
    this.clearFight();
    if (ctx.world.getNpc(WHISPERER_ID)) {
      ctx.despawnNpc(WHISPERER_ID);
      for (const boss of this.createNpcs()) ctx.spawnNpc(boss);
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

  enterBossHpPhase(
    _hp: number,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>,
    phase?: string,
  ): void {
    this.clearAttacks();
    this.clearSpecial(ctx);
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (phase === ENRAGE_PHASE) this.enrage = { startTick: ctx.tick, shots: 0 };
    if (boss) boss.combat.nextActionTick = ctx.tick + 1;
  }

  /** Notes what she takes from this tick on, as a special starts or ends or the player crosses. */
  private noteDamageShare(tick: number): void {
    const { shadowRealm, outside } = C.SPECIAL_DAMAGE_PERCENT;
    this.damageShares.push({ tick, percent: this.special ? (this.shadowRealm ? shadowRealm : outside) : 100 });
  }

  private clearSpecial(ctx: Pick<EncounterContext, 'despawnNpc' | 'tick'>): void {
    this.special?.run?.clear(ctx);
    this.laterHits = [];
    this.special = null;
    this.fragmentReady = false;
    this.shadowRealm = false;
    this.realmExitTick = null;
    this.crossing = null;
    this.bindDueTick = null;
    this.bindCastTick = null;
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
    const firstActionTick = this.riseTick === null ? null : this.riseTick + C.FIRST_VOLLEY_DELAY_TICKS;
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
          this.enterRealm(this.crossing.shadowRealm, ctx);
          this.crossing = null;
        }
        this.realmClock++;
        if (!this.shadowRealm || this.realmClock % C.SHADOW_REALM_DRAIN_TICKS !== 0) return null;
        this.changeSanity(-C.SHADOW_REALM_DRAIN);
        return { prayerPointsDelta: -C.SHADOW_REALM_DRAIN };
      },
      onPlayerDamageTaken: ({ source, baseDamage }) => {
        if (source === SOULS_SOURCE) return { prayerPointsDelta: -C.SOULS_FAIL_PRAYER };
        const lost = SANITY_SOURCES.has(source) ? -this.changeSanity(-baseDamage) : 0;
        return lost > 0 ? { playerHitsplats: [{ amount: lost, hitsplatType: 'sanity_drain' }] } : null;
      },
      resolveTargetHitDamage: ({ target, damage, launchTick }) => {
        if (target.id !== WHISPERER_ID) return { kind: 'damage', damage };
        const percent = this.damageShares.filter(({ tick }) => tick <= launchTick).at(-1)?.percent ?? 100;
        // Awakened: "immune to stat drains" (Wiki, Awakened mode).
        return { kind: 'damage', damage: Math.floor((damage * percent) / 100), blockStatDrains: true };
      },
    };
  }

  /** Returns what it changed. */
  private changeSanity(amount: number): number {
    const before = this.sanity;
    this.sanity = this.infiniteSanity ? C.MAX_SANITY : Math.max(0, Math.min(C.MAX_SANITY, before + amount));
    return this.sanity - before;
  }

  private gainSanity(amount: number, ctx: EncounterContext): void {
    const gained = this.changeSanity(amount);
    if (gained <= 0) return;
    ctx.tickEvents.emit({
      type: 'hitsplat_spawned',
      targetId: 'player',
      amount: gained,
      hitsplatType: 'sanity_restore',
    });
  }

  private say(ctx: EncounterContext, message: keyof typeof C.WHISPERER_MESSAGES): void {
    ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [C.WHISPERER_MESSAGES[message]] });
  }

  private cross(shadowRealm: boolean, ctx: EncounterContext): void {
    // A special that ends on the tick of a click turns that crossing around.
    if ((this.crossing?.shadowRealm ?? this.shadowRealm) === shadowRealm) return;
    this.crossing = { tick: ctx.tick + C.CROSSING_TICKS, shadowRealm };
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

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    const damages: EnvironmentalDamage[] = [];
    this.healIntoEnrage(ctx);
    for (const { tick, magic } of this.impacts) {
      if (tick === ctx.tick) emitWhispererAudio(ctx.tickEvents, magic ? 'magicImpact' : 'rangedImpact');
    }
    this.impacts = this.impacts.filter(({ tick }) => tick > ctx.tick);
    if (this.realmExitTick !== null && ctx.tick >= this.realmExitTick) {
      this.realmExitTick = null;
      this.cross(false, ctx);
    }
    for (const itemId of ctx.inputs?.usedItemIds ?? []) {
      if (isFragment(itemId) && this.fragmentReady) this.cross(!this.shadowRealm, ctx);
    }
    this.resolveInsanity(ctx, damages);
    if (this.bindCastTick !== null && ctx.tick === this.bindCastTick + C.BIND_LAND_TICKS) {
      ctx.bindPlayerMovementUntil(this.bindCastTick + C.BIND_HOLD_TICKS);
      this.say(ctx, 'bind');
      emitWhispererAudio(ctx.tickEvents, 'bindLand');
    }
    for (const { tick, damage } of this.laterHits) if (tick === ctx.tick) damages.push(damage);
    this.laterHits = this.laterHits.filter(({ tick }) => tick > ctx.tick);
    if (this.secondMelee?.tick === ctx.tick) {
      damages.push(this.meleeHit(this.secondMelee.damage));
      this.secondMelee = null;
    }
    for (const wave of this.waves) {
      const age = ctx.tick - wave.spawnTick;
      if (age === 1) emitWhispererAudio(ctx.tickEvents, 'tentacleLash');
      if (age === 2) emitWhispererAudio(ctx.tickEvents, 'tentacleSplash', wave.target);
      if (age === C.TENTACLE_HIT_TICKS && wave.tiles.has(coordToStr(ctx.playerPos))) {
        emitWhispererAudio(ctx.tickEvents, 'tentacleHit');
        damages.push({ source: TENTACLE_SOURCE, attackType: 'typeless', baseDamage: C.TENTACLE_DAMAGE });
      }
      if (ctx.tick >= wave.spawnTick + C.TENTACLE_LIFE_TICKS) for (const id of wave.ids) ctx.despawnNpc(id);
    }
    this.waves = this.waves.filter((wave) => ctx.tick < wave.spawnTick + C.TENTACLE_LIFE_TICKS);
    return damages;
  }

  /** "Upon reaching 0 health, the Whisperer will heal" (Wiki, Enrage phase), a tick later (recorded). */
  private healIntoEnrage(ctx: EncounterContext): void {
    if (this.healTick === null || ctx.tick < this.healTick) return;
    this.healTick = null;
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (!boss) return;
    reviveNpc(boss);
    applyNpcHealing(boss, C.ENRAGE_HP, ctx.tickEvents);
    emitWhispererAudio(ctx.tickEvents, 'enrageHeal');
  }

  private resolveInsanity(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    if (this.sanity > 0 || this.outcome.phase !== 'active') {
      this.insaneTicks = 0;
      return;
    }
    if (this.insaneTicks === 0) this.say(ctx, 'insanity');
    const since = this.insaneTicks++ - C.INSANITY_FIRST_TICKS;
    if (since < 0 || since % C.INSANITY_TICKS !== 0) return;
    const damage = C.INSANITY_FIRST_DAMAGE * 2 ** (since / C.INSANITY_TICKS);
    damages.push({ source: 'Insanity', attackType: 'typeless', baseDamage: Math.min(C.INSANITY_MAX_DAMAGE, damage) });
  }

  /** She stands still but for the walk after a bind. */
  moveNpc(actor: NpcActor, ctx: EncounterContext): Iterable<NpcMovementRequest> {
    const player = ctx.world.getPlayer();
    if (actor.id !== WHISPERER_ID || !actor.alive || !player?.alive || this.bindCastTick === null) return [];
    const chased = ctx.tick - this.bindCastTick - C.CHASE_DELAY_TICKS;
    if (chased < 0 || chased >= C.CHASE_TICKS) return [];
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
    // Read every tick: the toggle can change mid-fight, and fills the bar when it does.
    this.infiniteSanity = mechanics.infiniteHealth === true;
    if (this.infiniteSanity) this.sanity = C.MAX_SANITY;
    if (this.riseTick === null) {
      if (!this.triggered) return { environmentalDamages: [] };
      this.rise(actor, ctx);
    } else if (ctx.tick < this.riseTick) {
      // Her turn comes before the player's: this holds them where they stand, reaching down.
      if (ctx.tick === this.riseTick - 1) ctx.forceMovePlayer(player.position, { sequenceId: C.PLAYER_DISTURB_SEQ });
      return { environmentalDamages: [] };
    } else if (ctx.tick === this.riseTick && actor.combat.nextActionTick === 0) {
      this.rise(actor, ctx);
      this.clip(ctx, 'emerge');
      this.knockBack(player.position, actor, ctx);
    }
    if (ctx.tick >= (this.riseTick ?? ctx.tick) + C.EMERGE_TICKS) actor.npcTypeId = WHISPERER_NPC_ID;

    if (this.triggered) {
      const attack = this.triggered;
      this.triggered = null;
      this.trigger(attack, actor, ctx);
      if (attack === 'bind') return { environmentalDamages: [] };
    }
    if (this.tentaclesDueTick !== null && ctx.tick >= this.tentaclesDueTick) {
      this.tentaclesDueTick = null;
      this.raiseTentacles(this.volleySpots(actor, ctx), actor, ctx);
    }
    if (this.enrage) return this.actEnraged(this.enrage, actor, ctx);
    if (this.special) return this.stepSpecial(actor, ctx);
    if (this.bindDueTick !== null) {
      if (ctx.tick >= this.bindDueTick) this.castBind(actor, ctx);
      return { environmentalDamages: [] };
    }
    if (this.bindCastTick !== null && this.chaseReaches(actor, ctx, this.bindCastTick)) return this.melee(actor, ctx);
    const due = actor.combat.nextActionTick;
    if (
      !this.volley &&
      ctx.tick >= due - C.SPECIAL_LEAD_TICKS &&
      actor.vitals.hp <= (C.SPECIAL_HP[this.specialsUsed] ?? 0)
    ) {
      this.startSpecial(actor, ctx);
      return { environmentalDamages: [] };
    }
    if (ctx.tick < due && !this.volley) return { environmentalDamages: [] };
    // "If the player runs into melee distance in the middle of a volley, she will immediately cancel it for a melee
    // attack" (Wiki, Fight overview).
    if (isInMeleeReach(player.position, actor.position)) return this.melee(actor, ctx);

    if (!this.volley) {
      const first: ShotStyle = this.random() < 0.5 ? 'range' : 'magic';
      this.volley = { startTick: ctx.tick, styles: volleyStyles(volleyPattern(this.specialsUsed), first) };
      this.tentaclesDueTick = ctx.tick + this.volley.styles.length - 1 + C.TENTACLE_DELAY_TICKS;
      const late = this.specialsUsed >= C.LATE_VOLLEY_SPECIALS;
      this.schedule(actor, ctx.tick, late ? C.LATE_VOLLEY_INTERVAL_TICKS : C.VOLLEY_INTERVAL_TICKS);
    }
    const index = ctx.tick - this.volley.startTick;
    const style = this.volley.styles[index];
    if (index >= this.volley.styles.length - 1) this.volley = null;
    return style ? this.shoot(style, index, actor, ctx) : { environmentalDamages: [] };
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

  private rise(actor: NpcActor, ctx: EncounterContext): void {
    this.riseTick = ctx.tick;
    this.turnsFromTick = ctx.tick + C.FACING_HOLD_TICKS.opening;
    if (this.enrage) this.enrage = { startTick: ctx.tick, shots: 0 };
    this.schedule(actor, ctx.tick, C.FIRST_VOLLEY_DELAY_TICKS);
    actor.combat.attackSpeed = C.VOLLEY_INTERVAL_TICKS;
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

  executeCommand(command: EncounterCommand): EncounterCommandResult | undefined {
    if (command.encounter !== 'whisperer') return undefined;
    this.triggered = command.attack;
    return {};
  }

  /** Debug: starts `attack` now, in place of whatever is under way. */
  private trigger(attack: WhispererCommand['attack'], actor: NpcActor, ctx: EncounterContext): void {
    if (attack === 'tentacles') {
      this.raiseTentacles(this.volleySpots(actor, ctx), actor, ctx);
      return;
    }
    // Her clips are all on her own form.
    actor.npcTypeId = WHISPERER_NPC_ID;
    this.clearAttacks();
    this.clearSpecial(ctx);
    ctx.releasePlayerMovementBind();
    this.enrage = null;
    if (attack === 'volley') actor.combat.nextActionTick = ctx.tick;
    else if (attack === 'bind') this.castBind(actor, ctx);
    else if (attack === 'enrage') {
      actor.vitals.hp = C.ENRAGE_HP;
      this.specialsUsed = C.SPECIAL_HP.length;
      this.enrage = { startTick: ctx.tick, shots: 0 };
    } else this.beginSpecial(attack, actor, ctx);
  }

  private startSpecial(actor: NpcActor, ctx: EncounterContext): void {
    const order = C.SPECIAL_ROTATIONS[this.rotation];
    this.beginSpecial(order[this.specialsUsed % order.length], actor, ctx);
    this.specialsUsed++;
  }

  private beginSpecial(kind: C.SpecialKind, actor: NpcActor, ctx: EncounterContext): void {
    this.clearAttacks();
    this.special = { kind, startTick: ctx.tick, run: null };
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
      gainSanity: (amount) => this.gainSanity(amount, ctx),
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
    this.noteDamageShare(ctx.tick);
    this.installArena();
    const end = C.SPECIAL_END_TICKS[special.kind];
    if (end.exit === 0) this.cross(false, ctx);
    else this.realmExitTick = ctx.tick + end.exit;
    this.bindDueTick = ctx.tick + (special.run?.bindTicks ?? end.bind);
    this.schedule(actor, this.bindDueTick, C.BIND_NEXT_VOLLEY_TICKS);
  }

  private castBind(actor: NpcActor, ctx: EncounterContext): void {
    this.bindDueTick = null;
    // "If the Whisperer is damaged below the next special attack health threshold, she will begin that special rather
    // than launch the bind" (Wiki, Post Special Attack Bind).
    if (actor.vitals.hp <= (C.SPECIAL_HP[this.specialsUsed] ?? 0)) {
      this.startSpecial(actor, ctx);
      return;
    }
    const player = ctx.world.getPlayer();
    if (!player) return;
    this.bindCastTick = ctx.tick;
    this.schedule(actor, ctx.tick, C.BIND_NEXT_VOLLEY_TICKS);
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

  /** Her chase: a freeze ends it and the player's bind (Wiki); true on the tick she reaches the player. */
  private chaseReaches(actor: NpcActor, ctx: EncounterContext, castTick: number): boolean {
    if (isNpcBound(actor, ctx.tick)) {
      this.bindCastTick = null;
      ctx.releasePlayerMovementBind();
      // Frozen on the player's turn, after hers: this is the tick after.
      this.schedule(actor, ctx.tick - 1, C.FREEZE_NEXT_VOLLEY_TICKS);
      return false;
    }
    const chased = ctx.tick - castTick - C.CHASE_DELAY_TICKS;
    if (chased < 0) return false;
    if (isInMeleeReach(ctx.playerPos, actor.position)) {
      this.bindCastTick = null;
      return true;
    }
    if (chased >= C.CHASE_TICKS) this.bindCastTick = null;
    return false;
  }

  private actEnraged(
    enrage: { readonly startTick: number; shots: number },
    actor: NpcActor,
    ctx: EncounterContext,
  ): EncounterTickResult {
    const age = ctx.tick - enrage.startTick;
    if (age === C.ENRAGE_PULL_TICKS) {
      this.cross(true, ctx);
      this.say(ctx, 'enrage');
      this.clip(ctx, 'appear');
    }
    if (age < C.ENRAGE_FIRST_SHOT_TICKS || ctx.tick < actor.combat.nextActionTick) return { environmentalDamages: [] };
    if (isInMeleeReach(ctx.playerPos, actor.position)) return this.melee(actor, ctx);
    const shot = enrage.shots++;
    this.schedule(actor, ctx.tick, C.ENRAGE_ATTACK_TICKS);
    if (shot % 2 === 1) {
      this.raiseTentacles(scatteredSpots(ctx.playerPos, this.random, C.ENRAGE_TENTACLE_DRAWS), actor, ctx);
    }
    return this.shoot(shot % 2 === 0 ? 'magic' : 'range', shot, actor, ctx);
  }

  private schedule(actor: NpcActor, tick: number, ticks: number): void {
    actor.combat.nextActionTick = tick + ticks;
    actor.combat.attackSpeed = ticks;
  }

  private shoot(style: ShotStyle, index: number, actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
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
        // "Any attacks launched in transition will not cause damage" once she dies (Wiki, Enrage phase).
        sourceDeathPolicy: 'cancel-before-impact',
      },
    });
    if (!attack) throw new TypeError('Missing Whisperer formula stats');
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

  private melee(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    // The volley goes, and its tentacles with it (the latter UNVERIFIED, question 5).
    this.clearAttacks();
    this.schedule(actor, ctx.tick, C.MELEE_RECOVERY_TICKS);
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
    };
  }

  /** A volley's: the "X", or from the fourth special on, on a coin flip, the two rows. */
  private volleySpots(boss: NpcActor, ctx: EncounterContext): TentacleSpot[] {
    if (this.specialsUsed < C.ROW_TENTACLE_SPECIALS || this.random() < 0.5) {
      return tentacleSpots(ctx.playerPos, this.random);
    }
    // North and south of the player, but for the two recorded waves where she stood on one of them.
    const rows = rowSpots(ctx.playerPos, true);
    return rows.some(({ center }) => isUnder(center, boss)) ? rowSpots(ctx.playerPos, false) : rows;
  }

  private raiseTentacles(candidates: readonly TentacleSpot[], boss: NpcActor, ctx: EncounterContext): void {
    const walkable = getArenaConfig().walkableTiles;
    // Not on the arena's edge, nor where she stands (Wiki, Fight overview).
    const spots = candidates.filter(
      ({ center }) => (!walkable || walkable.has(coordToStr(center))) && !isUnder(center, boss),
    );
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
    return bar && bar.remaining > 0 ? bar : undefined;
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (boss) boss.combat.targetId = ctx.tick < this.turnsFromTick || !boss.alive ? null : 'player';
    if (boss) boss.chargeBar = this.charge(ctx.tick);
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick && ctx.world.getPlayer()?.alive) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    // The fragment glows while it can be used. Last, after everything that opens or closes it.
    if (this.fragmentReady) {
      ctx.replaceInventoryItem?.(BLACKSTONE_FRAGMENT_ITEM_ID, GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID);
    } else ctx.replaceInventoryItem?.(GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID, BLACKSTONE_FRAGMENT_ITEM_ID);
    return [];
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    const boss = ctx.world.getNpc(WHISPERER_ID);
    if (defeat.npcId !== WHISPERER_ID) {
      const soul = ctx.world.getNpc(defeat.npcId);
      if (soul) soul.deathAnimationTick ??= defeat.tick + C.DEATH_CLIP_DELAY_TICKS;
      if (boss?.alive) this.special?.run?.onNpcDefeated?.(defeat.npcId, this.specialFight(boss, ctx, []));
      return;
    }
    const { shadowRealm } = this;
    this.clearAttacks();
    this.clearSpecial(ctx);
    ctx.releasePlayerMovementBind();
    // The tentacles already up finish their lash (recorded), but "any attacks launched in transition will not cause damage" (Wiki, Enrage phase).
    this.waves = this.waves.map((wave) => ({ ...wave, tiles: new Set() }));
    if (boss) boss.deathAnimationTick ??= defeat.tick + C.DEATH_CLIP_DELAY_TICKS;
    if (!this.enrage && boss) {
      this.specialsUsed = C.SPECIAL_HP.length;
      this.enrage = { startTick: defeat.tick, shots: 0 };
      this.healTick = defeat.tick + C.ENRAGE_HEAL_TICKS;
      return;
    }
    if (shadowRealm) {
      this.shadowRealm = true;
      this.realmExitTick = defeat.tick + C.DEATH_REALM_EXIT_TICKS;
    }
    this.sanity = C.MAX_SANITY;
    if (ownership !== 'encounter-owned') return;
    this.outcome = {
      phase: 'resolving',
      decisiveTick: defeat.tick,
      completionTick: defeat.tick + C.DEATH_TICKS,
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
