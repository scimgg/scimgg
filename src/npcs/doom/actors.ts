/**
 * The Doom of Mokhaiotl's NPCs as live actors. Sequencing is the encounter's
 * (`src/encounters/doom/DoomEncounter.ts`): these definitions only give each actor its identity,
 * so the engine pairs it at admission and reports its damage, defeat and despawn.
 */
import type { NpcActor } from '../../core/actors/NpcActor';
import type { NpcFormulaStats } from '../../core/actors/types';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { requireMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

/** NPC ids (cache 2772; RuneLite gameval `NpcID.DOM_*`). */
export const DOOM_NPC_ID = 14707;
export const DOOM_SHIELDED_NPC_ID = 14708;
export const DOOM_BURROWED_NPC_ID = 14709;
export const DOOM_RANGE_LARVA_NPC_ID = 14711;
export const DOOM_MAGIC_LARVA_NPC_ID = 14712;
export const DOOM_MELEE_LARVA_NPC_ID = 14713;
export const DOOM_VOLATILE_EARTH_NPC_ID = 14714;
export const DOOM_EARTHEN_SHIELD_NPC_ID = 14715;
export const DOOM_GIANT_RANGE_LARVA_NPC_ID = 14788;
export const DOOM_GIANT_MAGIC_LARVA_NPC_ID = 14789;

/** Cache 2772: the Doom is 5 by 5, a larva 1, a giant larva 2, volatile earth 1 and the earthen shield 3. */
export const DOOM_NPC_SIZE = 5;
export const DOOM_EARTHEN_SHIELD_SIZE = 3;

/** The style a larva must be attacked with: the one of the three it does not pray against (W-L). */
export type DoomLarvaStyle = 'range' | 'magic' | 'melee';

export interface DoomLarvaState {
  readonly style: DoomLarvaStyle;
  readonly giant: boolean;
  /** The first tick it may step: its spawn clip plays until then. */
  readonly moveFromTick: number;
  /** The tick its turn first found it on the Doom's centre tile, for as long as it stays there. */
  onCentreSince?: number;
}

export interface DoomEarthState {
  /** Its place among the volley's nodes, for a stable order. */
  readonly index: number;
}

const doomDefinition = createNpcDefinition<Record<string, never>, undefined>({
  id: 'doom-of-mokhaiotl',
  move: false,
  attackTimer: ({ actor }) =>
    actor.alive ? { nextAttackTick: actor.combat.nextActionTick, attackSpeed: actor.combat.attackSpeed } : null,
});
const larvaDefinition = createNpcDefinition<DoomLarvaState, undefined>({ id: 'doom-demonic-larva', move: false });
const earthDefinition = createNpcDefinition<DoomEarthState, undefined>({ id: 'doom-volatile-earth', move: false });
const shieldDefinition = createNpcDefinition<Record<string, never>, undefined>({
  id: 'doom-earthen-shield',
  move: false,
});

export function createDoomNpcDefinitions(): NpcDefinitionCollection {
  return new NpcDefinitionCollection([
    doomDefinition.register(undefined),
    larvaDefinition.register(undefined),
    earthDefinition.register(undefined),
    shieldDefinition.register(undefined),
  ]);
}

export function doomLarvaState(actor: NpcActor): DoomLarvaState | null {
  return larvaDefinition.getState(actor);
}
export function isDoomLarva(actor: NpcActor): boolean {
  return larvaDefinition.isActor(actor);
}
export function isDoomVolatileEarth(actor: NpcActor): boolean {
  return earthDefinition.isActor(actor);
}
export function isDoomEarthenShield(actor: NpcActor): boolean {
  return shieldDefinition.isActor(actor);
}

/** Stats for the fight's helpers, which the Wiki gives none: nothing to defend with, so every hit on them lands. */
const HELPER_STATS: NpcFormulaStats = {
  attributes: ['demon'],
  alwaysAccuratePlayerHit: true,
  levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
  offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
};

function baseCombat(): NpcActor['combat'] {
  return {
    attackSpeed: 1,
    attackRange: 0,
    attackStyle: 'typeless',
    nextActionTick: 0,
    targetId: null,
    lastAttackTick: null,
    animations: { idle: null, walk: null, run: null, attack: null, death: null },
  };
}

/** The infobox has a version of each form for every delve, and they differ in none of these stats. The fight is delve 8. */
function doomFormulaStats(npcTypeId: number): NpcFormulaStats {
  // His shielded form's immunity to thralls is judged as the hit lands, since he may change form while it flies
  // (`DoomEncounter`'s `resolveTargetHitDamage`).
  const { immuneToThralls: _, ...stats } = requireMonsterFormulaStats(npcTypeId, 'Delve 8');
  return stats;
}

/**
 * Turns him into another of his three forms, with that form's own stats and immunities (W-D infobox). His health,
 * drained Defence, poison and binds stay as they are. In his shielded form the bar is the demonic shield's, which
 * Infinite Boss Health leaves alone: it has to break for the fight to go on (simulator policy 40).
 */
export function setDoomForm(actor: NpcActor, npcTypeId: number): void {
  actor.formulaStats = doomFormulaStats(npcTypeId);
  actor.npcTypeId = npcTypeId;
  if (npcTypeId === DOOM_SHIELDED_NPC_ID) actor.bossHealth = false;
  else delete actor.bossHealth;
}

export function createDoom(options: {
  readonly id: string;
  readonly position: Coordinate;
  readonly hitpoints: number;
  readonly spawnTick: number;
  readonly targetId: string | null;
}): NpcActor {
  return doomDefinition.createActor(
    {
      id: options.id,
      kind: 'npc',
      role: 'boss',
      npcTypeId: DOOM_NPC_ID,
      archetypeId: 'doom',
      position: [...options.position],
      previousPosition: [...options.position],
      size: DOOM_NPC_SIZE,
      facing: 0,
      alive: true,
      alwaysShowHealthBar: true,
      // Its hitpoints only fall or are healed by a larva: the health HUD value never rose on its own
      // in RSP-3340 or RSP-1164.
      hitpointRegenIntervalTicks: false,
      history: new Map(),
      vitals: { hp: options.hitpoints, maxHp: options.hitpoints },
      formulaStats: doomFormulaStats(DOOM_NPC_ID),
      // W-S: "a defence drain cap of 30, meaning that its Defence can only be lowered to a minimum of 60".
      defenceDrainFloor: 60,
      spawnTick: options.spawnTick,
      passThruNpcs: true,
      // He only moves in his burrowed runs, which go over the player: the red-X hold never stops one
      // (W-S: he tramples a player in his way and shoves one he stops on).
      movesWithAttackerUnder: true,
      combat: { ...baseCombat(), attackRange: 30, attackStyle: 'range', targetId: options.targetId },
    },
    {},
  );
}

const LARVA_TYPE: Readonly<Record<DoomLarvaStyle, { readonly small: number; readonly giant: number }>> = {
  range: { small: DOOM_RANGE_LARVA_NPC_ID, giant: DOOM_GIANT_RANGE_LARVA_NPC_ID },
  magic: { small: DOOM_MAGIC_LARVA_NPC_ID, giant: DOOM_GIANT_MAGIC_LARVA_NPC_ID },
  melee: { small: DOOM_MELEE_LARVA_NPC_ID, giant: DOOM_MELEE_LARVA_NPC_ID },
};

/**
 * Each coloured larva wears the icon of the two prayers it uses, from the tick it is added (RSP: head icon
 * sheet 440, frame 6 on melee larvae, 7 on magic ones and 8 on ranged ones, giant or not; W-L: "praying
 * against two styles").
 */
const LARVA_HEAD_ICON: Readonly<Record<DoomLarvaStyle, number>> = { melee: 6, magic: 7, range: 8 };

export function createDoomLarva(options: {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  readonly hitpoints: number;
  readonly state: DoomLarvaState;
}): NpcActor {
  const { state } = options;
  const type = LARVA_TYPE[state.style];
  return larvaDefinition.createActor(
    {
      id: options.id,
      kind: 'npc',
      role: 'minion',
      npcTypeId: state.giant ? type.giant : type.small,
      archetypeId: 'doom_larva',
      headIcon: LARVA_HEAD_ICON[state.style],
      position: [...options.position],
      previousPosition: [...options.position],
      size: state.giant ? 2 : 1,
      facing: 0,
      alive: true,
      history: new Map(),
      vitals: { hp: options.hitpoints, maxHp: options.hitpoints },
      formulaStats: HELPER_STATS,
      hitpointRegenIntervalTicks: false,
      spawnTick: options.spawnTick,
      // J-2025-09-03: the Attack option is hidden until the spawn animation finishes.
      targetableFromTick: state.moveFromTick,
      passThruNpcs: true,
      blocksNpcMovement: false,
      combat: baseCombat(),
    },
    state,
  );
}

export function createDoomVolatileEarth(options: {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  readonly index: number;
}): NpcActor {
  return earthDefinition.createActor(
    {
      id: options.id,
      kind: 'npc',
      role: 'npc',
      npcTypeId: DOOM_VOLATILE_EARTH_NPC_ID,
      archetypeId: 'doom_volatile_earth',
      position: [...options.position],
      previousPosition: [...options.position],
      size: 1,
      facing: 0,
      alive: true,
      history: new Map(),
      // W-V: 1 Hitpoint, and any hit takes it.
      vitals: { hp: 1, maxHp: 1 },
      // W-V, W-S: it takes the player's max hit, whatever the style, which is what a heal by damage counts.
      formulaStats: { ...HELPER_STATS, alwaysMaximumPlayerHitStyles: ['melee', 'range', 'magic'] },
      hitpointRegenIntervalTicks: false,
      spawnTick: options.spawnTick,
      // J-2025-07-30: no click box before the spawn animation finishes.
      targetableFromTick: options.spawnTick + 1,
      passThruNpcs: true,
      blocksNpcMovement: false,
      combat: baseCombat(),
    },
    { index: options.index },
  );
}

export function createDoomEarthenShield(options: {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
}): NpcActor {
  return shieldDefinition.createActor(
    {
      id: options.id,
      kind: 'npc',
      role: 'npc',
      npcTypeId: DOOM_EARTHEN_SHIELD_NPC_ID,
      archetypeId: 'doom_earthen_shield',
      position: [...options.position],
      previousPosition: [...options.position],
      size: DOOM_EARTHEN_SHIELD_SIZE,
      facing: 0,
      alive: true,
      // Cache 2772: no option, so nothing targets it.
      untargetable: true,
      history: new Map(),
      vitals: { hp: 1, maxHp: 1 },
      hitpointRegenIntervalTicks: false,
      spawnTick: options.spawnTick,
      passThruNpcs: true,
      blocksNpcMovement: false,
      combat: baseCombat(),
    },
    {},
  );
}
