import type { NpcActor } from '../../../core/actors/NpcActor';
import { isWalkableTile } from '../../../core/constants';
import type { EncounterModifierTier } from '../../../core/encounters/encounterFactory';
import type { EncounterContext, EnvironmentalDamage } from '../../../core/encounters/types';
import { emitEncounterVisual } from '../../../core/events/encounterVisual';
import { createNpcDefinition, type DefinedNpcActor } from '../../../core/npcs';
import type { Coordinate } from '../../../types/simulation';
import type { ColosseumMoltenPools, MoltenPoolPlacement } from '../modifiers/moltenPools';
import {
  VOLATILITY_GIB_LIFETIME_TICKS,
  type VolatilityGib,
  volatilityExplosionCentre,
  volatilityExplosionDamage,
  volatilityExplosionGraphics,
} from '../modifiers/volatility';

export const VOLATILITY_GIB_ACTOR_PREFIX = 'colosseum_gib';

/** Cache sizes of 12828-12831 (human 1; manticore, minotaur and colossi 3; facts spec NPC ids). */
const GIB_SIZES: Readonly<Record<number, number>> = { 12828: 1, 12829: 3, 12830: 3, 12831: 3 };

type GibState = { readonly removeAt: number };
export type VolatilityGibActor = DefinedNpcActor<GibState>;

/** The non-interactable leftover a Volatility death adds; it never moves, acts or takes a hit. */
export const volatilityGibDefinition = createNpcDefinition<GibState, undefined>({
  id: 'colosseum-volatility-gib',
  move: false,
});

export function createVolatilityGib(input: {
  readonly id: string;
  readonly gib: VolatilityGib;
  readonly position: Readonly<Coordinate>;
  readonly tick: number;
}): VolatilityGibActor {
  const actor: NpcActor = {
    id: input.id,
    kind: 'npc',
    npcTypeId: input.gib.npcTypeId,
    archetypeId: 'colosseum_volatility_gib',
    role: 'npc',
    size: GIB_SIZES[input.gib.npcTypeId] ?? 1,
    alive: true,
    position: [...input.position],
    previousPosition: [...input.position],
    facing: 0,
    spawnTick: input.tick,
    blocksNpcMovement: false,
    passThruNpcs: true,
    // Not an enemy: no attack, area secondary or ricochet hop may pick it (they select by
    // targetability before rolling, so a refusal alone would still spend a slot and a draw).
    untargetable: true,
    vitals: { hp: 1, maxHp: 1 },
    history: new Map(),
    formulaStats: {
      levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
      offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
      defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
      attributes: [],
    },
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: input.gib.sequenceId, walk: null, run: null, attack: null, death: null },
    },
  };
  return volatilityGibDefinition.createActor(actor, { removeAt: input.tick + VOLATILITY_GIB_LIFETIME_TICKS });
}

/**
 * A gib leaves on its own clock, in its own turn, whichever stage added it. True when `actor` is a gib
 * (due or not), so the caller's turn for it is done; false for any other actor.
 */
export function removeVolatilityGibIfDue(actor: NpcActor, ctx: Pick<EncounterContext, 'tick' | 'despawnNpc'>): boolean {
  const gib = volatilityGibDefinition.getState(actor);
  if (!gib) return false;
  if (ctx.tick >= gib.removeAt) ctx.despawnNpc(actor.id);
  return true;
}

/**
 * Volatility on a dying enemy's removal tick, for every owner that removes one (the waves, and Sol's
 * Quartet warbander): the explosion around its last footprint, its gib added on its south-west tile
 * for three ticks, and the damage to the player's start-of-tick tile (Run A, 33/33). The damage is
 * returned for the owner to resolve with its NPC band. Draws no random number.
 *
 * Volatility III also leaves a molten pool on the explosion's centre tile, SW + floor(size / 2), on the
 * same tick (capture A, 9/9 in wave 11: e.g. a 3x3 manticore removed at A:4379 from SW (1816,3107), its
 * pool on (1817,3108); W-Mod rev 15163385 "the tile at the centre of the explosion").
 */
export function explodeVolatilityDeath(
  ctx: Pick<EncounterContext, 'tick' | 'tickEvents' | 'spawnNpc' | 'playerPos'>,
  input: {
    readonly gib: VolatilityGib;
    readonly gibId: string;
    readonly npcPosition: Readonly<Coordinate>;
    readonly npcSize: number;
    readonly tier: EncounterModifierTier;
    readonly pools: ColosseumMoltenPools;
    readonly poolPlacement?: Pick<MoltenPoolPlacement, 'isCoveredElsewhere'>;
  },
): EnvironmentalDamage[] {
  const { gib, npcPosition, npcSize, tier } = input;
  const damages = volatilityExplosionDamage(npcPosition, npcSize, tier, ctx.playerPos);
  emitEncounterVisual(ctx.tickEvents, {
    animations: [],
    projectiles: [],
    graphics: volatilityExplosionGraphics({
      npcPosition,
      npcSize,
      tier,
      explosionSpotAnimId: gib.explosionSpotAnimId,
      isWalkable: ([x, y]) => isWalkableTile(x, y),
    }),
  });
  ctx.spawnNpc(createVolatilityGib({ id: input.gibId, gib, position: npcPosition, tick: ctx.tick }));
  if (tier === 3) input.pools.add(volatilityExplosionCentre(npcPosition, npcSize), input.poolPlacement);
  return damages;
}
