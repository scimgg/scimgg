import { afterEach, beforeEach } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import {
  type EncounterGraphicCue,
  type EncounterGraphicTarget,
  type EncounterVisualEvent,
  isEncounterVisualEvent,
  type NpcProjectileCue,
} from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { RUNE } from '../../../data/spellRunes';
import { OLM_SEQS, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { ObjType } from '../../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import {
  PARAM_ATTACK_CRUSH,
  PARAM_ATTACK_MAGIC,
  PARAM_ATTACK_RANGE,
  PARAM_ATTACK_RANGED,
  PARAM_ATTACK_SLASH,
  PARAM_ATTACK_SPEED,
  PARAM_ATTACK_STAB,
  PARAM_MAGIC_DAMAGE,
  PARAM_MELEE_STRENGTH,
  PARAM_RANGED_STRENGTH_AMMO,
  PARAM_RANGED_STRENGTH_WORN,
} from '../../../types/equipmentStats';
import { createEmptyInventory } from '../../../types/inventory';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import type { SpellbookType } from '../../../types/spellbook';
import { OLM_TARGETED_CRYSTALS_CAST_EVENT } from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';

const ITEM_PARAMS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  // Dragon hunter lance
  22978: [
    [PARAM_ATTACK_STAB, 85],
    [PARAM_ATTACK_SLASH, 65],
    [PARAM_ATTACK_CRUSH, 65],
    [PARAM_MELEE_STRENGTH, 70],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 1],
  ],
  // Elder maul
  21003: [
    [PARAM_ATTACK_CRUSH, 135],
    [PARAM_MELEE_STRENGTH, 147],
    [PARAM_ATTACK_SPEED, 6],
    [PARAM_ATTACK_RANGE, 1],
  ],
  // Scythe of vitur
  22325: [
    [PARAM_ATTACK_STAB, 70],
    [PARAM_ATTACK_SLASH, 125],
    [PARAM_ATTACK_CRUSH, 30],
    [PARAM_MELEE_STRENGTH, 75],
    [PARAM_ATTACK_SPEED, 5],
    [PARAM_ATTACK_RANGE, 1],
  ],
  // Tumeken's shadow
  27275: [
    [PARAM_ATTACK_MAGIC, 35],
    [PARAM_MAGIC_DAMAGE, 50],
    [PARAM_ATTACK_SPEED, 5],
    [PARAM_ATTACK_RANGE, 8],
  ],
  // Trident of the swamp
  12899: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 7],
  ],
  // Sanguinesti staff
  22323: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 7],
  ],
  // Twisted bow
  20997: [
    [PARAM_ATTACK_RANGED, 70],
    [PARAM_RANGED_STRENGTH_WORN, 20],
    [PARAM_ATTACK_SPEED, 6],
    [PARAM_ATTACK_RANGE, 10],
  ],
  // Dragon arrow
  11212: [[PARAM_RANGED_STRENGTH_AMMO, 60]],
  // Ancestral robes + Occult + Ward + Confliction + Treads + Ultor + Capes + Oathplate + Defender + Rancour + Ferocious
  21018: [
    [PARAM_ATTACK_MAGIC, 8],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  21021: [
    [PARAM_ATTACK_MAGIC, 35],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  21024: [
    [PARAM_ATTACK_MAGIC, 26],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  12002: [
    [PARAM_ATTACK_MAGIC, 12],
    [PARAM_MAGIC_DAMAGE, 50],
  ],
  21791: [
    [PARAM_ATTACK_MAGIC, 15],
    [PARAM_MAGIC_DAMAGE, 20],
  ],
  27251: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_MAGIC_DAMAGE, 50],
  ],
  31106: [
    [PARAM_ATTACK_MAGIC, 15],
    [PARAM_MAGIC_DAMAGE, 70],
  ],
  31097: [
    [PARAM_ATTACK_STAB, 4],
    [PARAM_ATTACK_SLASH, 4],
    [PARAM_ATTACK_CRUSH, 4],
    [PARAM_ATTACK_MAGIC, 6],
    [PARAM_MELEE_STRENGTH, 5],
    [PARAM_MAGIC_DAMAGE, 10],
  ],
  28307: [[PARAM_MELEE_STRENGTH, 12]],
  12954: [
    [PARAM_ATTACK_STAB, 25],
    [PARAM_ATTACK_SLASH, 24],
    [PARAM_ATTACK_CRUSH, 23],
    [PARAM_MELEE_STRENGTH, 6],
  ],
  21295: [
    [PARAM_ATTACK_STAB, 4],
    [PARAM_ATTACK_SLASH, 4],
    [PARAM_ATTACK_CRUSH, 4],
    [PARAM_MELEE_STRENGTH, 8],
  ],
  29804: [
    [PARAM_ATTACK_STAB, 25],
    [PARAM_ATTACK_SLASH, 25],
    [PARAM_ATTACK_CRUSH, 25],
    [PARAM_MELEE_STRENGTH, 12],
  ],
  22981: [
    [PARAM_ATTACK_STAB, 16],
    [PARAM_ATTACK_SLASH, 16],
    [PARAM_ATTACK_CRUSH, 16],
    [PARAM_MELEE_STRENGTH, 14],
  ],
  30779: [
    [PARAM_ATTACK_SLASH, 16],
    [PARAM_MELEE_STRENGTH, 4],
  ],
  30781: [
    [PARAM_ATTACK_SLASH, 12],
    [PARAM_MELEE_STRENGTH, 2],
  ],
};

/**
 * Lightweight ObjTypeLoader supplying verified OSRS weapon/ammo combat params so headless
 * Great Olm simulations run with realistic ranges, attack speeds, and bonuses without loading cache zips.
 */
export function createOlmTestObjTypeLoader(): ObjTypeLoader {
  return {
    load(id: number): ObjType {
      const entries = ITEM_PARAMS[id];
      const params = new Map<number, number | string>(entries ?? []);
      return {
        id,
        name: `item-${id}`,
        params,
        weight: 0,
        isEquippable: () => entries !== undefined,
        wearPos1: id === 11212 ? 13 : 3,
      } as unknown as ObjType;
    },
    getCount: () => 40000,
    clearCache: () => {},
  };
}

/**
 * Great Olm with P1 opened already risen, as Start 4:1 opens it but with both claws: the parts attackable
 * from tick 0 and the first head action on tick 7. For tests of the fight past its opening, which keep the
 * timeline and seeded draws they were written against; a P1 start's rise (`opensWithRise`) is tested with
 * `GreatOlmEncounter` itself. A phase chip or jump cannot stand in: none applies before the parts rise,
 * and each draws the element and auto style again.
 */
export class RisenOlmEncounter extends GreatOlmEncounter {
  protected override opensWithRise(): boolean {
    return false;
  }
}

export function createOlmTestEngine(
  startPos: Coordinate,
  mechanics: Partial<MechanicsConfig> = {},
  seed = 12345,
): SimulationEngine {
  return new SimulationEngine({
    encounter: new RisenOlmEncounter(seed),
    startPos,
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: true,
      olmSpecials: false,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    combatSeed: seed,
  });
}

/**
 * An engine for hazard tests: Special Attacks on and the head's attacks off by default, so a test
 * triggers what it needs, on the East wall in P1.
 */
export function createOlmHazardEngine(
  mechanics: Partial<MechanicsConfig> = {},
  startPos: Coordinate = [37, 41],
  seed = 4242,
): SimulationEngine {
  return createOlmTestEngine(
    startPos,
    {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: false,
      olmSpecials: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    seed,
  );
}

/** Water Strike's runes: on the standard spellbook a Douse casts it from range (`douse.ts`). */
export const WATER_STRIKE_RUNES = [RUNE.air, RUNE.water, RUNE.mind] as const;
/** Ice Rush's runes. */
export const ICE_RUSH_RUNES = [RUNE.water, RUNE.chaos, RUNE.death] as const;
/** Ice Blitz's and Ice Barrage's runes, without Ice Rush's chaos. */
export const ICE_BLITZ_RUNES = [RUNE.water, RUNE.blood, RUNE.death] as const;

/** Fills the inventory with `itemIds` from slot 0, the rest empty, and puts the player on `spellbook`. */
export function carryItems(
  engine: SimulationEngine,
  itemIds: readonly number[],
  spellbook: SpellbookType = 'standard',
): void {
  const inventory = createEmptyInventory();
  itemIds.forEach((id, index) => {
    inventory[index] = { id };
  });
  engine.setInventory(inventory);
  engine.setCombatSupplies({ ...engine.getCombatSupplies(), spellbook });
}

/** A Dragon hunter lance set, to kill claws and heads quickly. */
export const LANCE_GEAR = { weapon: 22978, shield: 12954, amulet: 29804, body: 30779, legs: 30781, hands: 22981 };

/** Restores, after each test, the arena globals the encounter installs (`setArenaConfig`). */
export function restoreArenaGlobalsAfterEach(): void {
  let arena = getArenaConfig();
  let allowUnbounded = getArenaAllowUnboundedFallback();
  beforeEach(() => {
    arena = getArenaConfig();
    allowUnbounded = getArenaAllowUnboundedFallback();
  });
  afterEach(() => {
    setArenaConfig(arena, allowUnbounded);
  });
}

/**
 * Runs `fn`, then restores the arena globals it installed. For engines built in a `beforeAll`, which
 * runs before {@link restoreArenaGlobalsAfterEach} takes its baseline.
 */
export function withArenaGlobalsRestored<T>(fn: () => T): T {
  const arena = getArenaConfig();
  const allowUnbounded = getArenaAllowUnboundedFallback();
  try {
    return fn();
  } finally {
    setArenaConfig(arena, allowUnbounded);
  }
}

export function olmState(engine: SimulationEngine) {
  const snapshot = engine.getEncounterSnapshot();
  if (!isGreatOlmSnapshot(snapshot)) throw new Error('Expected great_olm snapshot');
  return snapshot.state;
}

/** Attack seqs of both heads, the empowered one (`P3`, Head Phase) included; turns are not attacks. */
export const OLM_HEAD_ATTACK_SEQS: ReadonlySet<number> = new Set(
  [OLM_SEQS.headNormal, OLM_SEQS.headEmpowered].flatMap((set) => [set.attackMiddle, set.attackLeft, set.attackRight]),
);

/**
 * Whether the head started an attack (auto, Prayer Sphere or special) on the engine's current tick: the
 * denominator for head-attack rates and cooldowns, whatever the attack launched.
 */
export function headAttackedThisTick(engine: SimulationEngine): boolean {
  const { head } = olmState(engine);
  return head.seqStartTick === engine.currentTick && OLM_HEAD_ATTACK_SEQS.has(head.seqId);
}

/**
 * An ambient falling crystal's drop (`1357` from above a tile: no start delay, start height 1000). The
 * head's Crystal Bomb lob shares the spotanim; it leaves the mouth 32 cycles in ({@link isCrystalBombLob}).
 */
export function isAmbientFallingCrystal(projectile: NpcProjectileCue): boolean {
  return (
    projectile.spotAnimId === OLM_SPOTANIMS.fallingCrystal &&
    projectile.startDelayCycles === 0 &&
    projectile.startHeight === 1000
  );
}

/** The head's Crystal Bomb lob (`1357` from the mouth, 32 cycles in). */
export function isCrystalBombLob(projectile: NpcProjectileCue): boolean {
  return projectile.spotAnimId === OLM_SPOTANIMS.crystalBombProjectile && projectile.startDelayCycles === 32;
}

const VISUAL_BATCHES = new WeakMap<readonly GameEvent[], EncounterVisualEvent[]>();

/** The visual batches among a tick's events. Telling one checks its whole shape, so each tick's are found once. */
function visualBatchesOf(events: readonly GameEvent[]): readonly EncounterVisualEvent[] {
  const batches = VISUAL_BATCHES.get(events) ?? events.filter(isEncounterVisualEvent);
  VISUAL_BATCHES.set(events, batches);
  return batches;
}

/**
 * What the head launched this tick: every projectile but the falling crystals (ambient drops and the
 * Targeted Falling Crystals' `1352` drops), which fall from above and are no head attack.
 */
export function headLaunchesOf(events: readonly GameEvent[]): NpcProjectileCue[] {
  return visualBatchesOf(events)
    .flatMap((ev) => ev.projectiles)
    .filter((p) => !isAmbientFallingCrystal(p) && p.spotAnimId !== OLM_SPOTANIMS.targetedCrystal);
}

/** Whether the head cast Targeted Falling Crystals this tick (it launches nothing itself). */
export function castsTargetedCrystals(events: readonly GameEvent[]): boolean {
  return events.some((event) => event.type === OLM_TARGETED_CRYSTALS_CAST_EVENT);
}

/**
 * A head attack that launched nothing, cast nothing and sent no line: a failed Flame Wall (every other
 * head attack shows itself, Crystal Bomb only by its lob).
 */
export function isBlankHeadAttack(engine: SimulationEngine, events: readonly GameEvent[]): boolean {
  return (
    headAttackedThisTick(engine) &&
    headLaunchesOf(events).length === 0 &&
    !castsTargetedCrystals(events) &&
    chatLinesOf(events).length === 0
  );
}

export type ChatLine = { readonly text: string; readonly color?: string };

/** Every chat line the events send, with its colour only when it has one. */
export function chatLinesOf(events: readonly GameEvent[]): ChatLine[] {
  return events.flatMap((ev) =>
    ev.type === 'game_message'
      ? (ev as { readonly segments: readonly ChatLine[] }).segments.map(({ text, color }) =>
          color === undefined ? { text } : { text, color },
        )
      : [],
  );
}

export function graphicsOf(events: readonly GameEvent[], spotAnimId: number): EncounterGraphicCue[] {
  return visualBatchesOf(events)
    .flatMap((ev) => ev.graphics)
    .filter((g) => g.spotAnimId === spotAnimId);
}

export function projectilesOf(events: readonly GameEvent[], spotAnimId: number): NpcProjectileCue[] {
  return visualBatchesOf(events)
    .flatMap((ev) => ev.projectiles)
    .filter((p) => p.spotAnimId === spotAnimId);
}

export function tileOf(target: EncounterGraphicTarget): Coordinate {
  if (target.kind !== 'tile') throw new Error(`Expected a tile target, got ${target.kind}`);
  return [...target.position];
}

/** A tile's floor index, `10 * (y - 35) + (x - 28)` (the numbering of `FACED_FLOOR_INDEX_RANGES`). */
export function floorIndexOf([x, y]: Readonly<Coordinate>): number {
  return 10 * (y - 35) + (x - 28);
}

/** Each of `count` stratified picks over `[lo, hi]`, as `[first, last]` floor indices. */
export function floorIndexStrata(lo: number, hi: number, count: number): [first: number, last: number][] {
  const stride = Math.ceil((hi - lo) / count);
  return Array.from({ length: count }, (_, k) => [lo + k * stride, Math.min(lo + (k + 1) * stride - 1, hi)]);
}

/** Whether `tiles`, in the order sent, are stratified picks over `[lo, hi]`, one in each stratum. */
export function isInFloorIndexStrata(tiles: readonly Readonly<Coordinate>[], lo: number, hi: number): boolean {
  const strata = floorIndexStrata(lo, hi, tiles.length);
  return tiles.every((tile, k) => {
    const index = floorIndexOf(tile);
    return index >= strata[k][0] && index <= strata[k][1];
  });
}

/** Advances one tick and returns it; throws instead of spinning once the run can no longer advance. */
export function stepTick(engine: SimulationEngine, walkTarget: Coordinate): number {
  const before = engine.currentTick;
  engine.advanceTick([...walkTarget]);
  if (engine.currentTick !== before + 1) throw new Error(`The run stopped advancing at tick ${before}`);
  return engine.currentTick;
}

/** Advances until `tick` has completed (each step either advances or throws, so this always ends). */
export function advanceToTick(engine: SimulationEngine, tick: number, walkTarget: Coordinate): void {
  while (engine.currentTick < tick) stepTick(engine, walkTarget);
}

/** An encounter event's `position` (encounter events are untyped in the `GameEvent` union). */
export function positionOf(event: GameEvent): unknown {
  return (event as { readonly position?: unknown }).position;
}
