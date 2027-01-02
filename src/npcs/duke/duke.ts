import type { NpcActor } from '../../core/actors/NpcActor';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

// Awakened Duke types and 7×7 footprint verified in cache 2772.
export const DUKE_NPC_ID = 12191;
export const DUKE_ASLEEP_NPC_ID = 12167;
export const WARDEN_SIZE = 7;
// https://oldschool.runescape.wiki/w/Duke_Sucellus#Awakened
export const WARDEN_MAX_HP = 1697;
export const WARDEN_ID = 'rift-warden';

export interface WardenPlan {
  openingAttackTick: number | null;
  poisonToleranceFilled: number;
  autosSinceGaze: number;
  autosUntilGas: number | null;
  basicAfterGaze: boolean;
  flaresRemaining: number;
  bileQueued: boolean;
}

const definition = createNpcDefinition<WardenPlan, undefined>({
  id: WARDEN_ID,
  move: false,
  attackTimer: ({ actor }) =>
    actor.alive && actor.npcTypeId === DUKE_NPC_ID
      ? { nextAttackTick: actor.combat.nextActionTick, attackSpeed: actor.combat.attackSpeed }
      : null,
});
export const wardenDefinitions = new NpcDefinitionCollection([definition.register(undefined)]);
export const getWardenPlan = definition.getState;

export function createWardenPlan(openingAttackTick: number | null): WardenPlan {
  return {
    openingAttackTick,
    poisonToleranceFilled: 0,
    autosSinceGaze: 0,
    autosUntilGas: null,
    basicAfterGaze: false,
    flaresRemaining: 0,
    bileQueued: false,
  };
}

export function createWarden(position: Coordinate, hp: number, attackSpeed: number): NpcActor {
  // https://oldschool.runescape.wiki/w/Duke_Sucellus#Awakened
  const formulaStats = getMonsterFormulaStats(DUKE_NPC_ID, { hitpoints: WARDEN_MAX_HP });
  if (!formulaStats) throw new TypeError('Missing Awakened Duke formula stats');

  return definition.createActor(
    {
      id: WARDEN_ID,
      kind: 'npc',
      role: 'boss',
      npcTypeId: DUKE_ASLEEP_NPC_ID,
      attackBlockedUntilTick: Number.POSITIVE_INFINITY,
      archetypeId: WARDEN_ID,
      position: [...position],
      previousPosition: [...position],
      size: WARDEN_SIZE,
      facing: 0,
      alive: true,
      history: new Map(),
      vitals: { hp, maxHp: WARDEN_MAX_HP },
      formulaStats: {
        ...formulaStats,
        // The Slayer helmet's bonus excludes the Awakened variants even on a Duke Sucellus task
        // (/w/Slayer_helmet, rev 15389555).
        slayerTaskEligible: false,
        // https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Battle_phase
        demonbaneVulnerability: 0.7,
        // The post-quest infobox's value (https://oldschool.runescape.wiki/w/Duke_Sucellus); the Awakened
        // infobox and the monster data give 0. Moot either way: Duke never moves.
        freezeResistance: 100,
        // Poisonable, as the monster data has it: the Awakened infobox gives `poisonresistance = 0`
        // (https://oldschool.runescape.wiki/w/Duke_Sucellus#Awakened). Venom lands as poison,
        // its `venomresistance = Poison` (`npcPoison.ts`).
      },
      // Awakened Duke's stats cannot be drained (`DukeEncounter`'s `blockStatDrains`). The floor says so
      // before impact too, so a drain planned ahead of it (Division's second roll) leaves his Defence.
      defenceDrainFloor: formulaStats.levels.defence,
      combat: {
        attackSpeed,
        attackRange: 12,
        attackStyle: 'melee',
        targetId: null,
        nextActionTick: 0,
        lastAttackTick: null,
        animations: { idle: null, walk: null, run: null, attack: null, death: null },
      },
    },
    createWardenPlan(null),
  );
}
