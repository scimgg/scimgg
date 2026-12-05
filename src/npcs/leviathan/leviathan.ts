import type { NpcActor } from '../../core/actors/NpcActor';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

// The Leviathan's type and 7×7 footprint, verified in cache 2772 (RuneLite gameval NpcID LEVIATHAN).
export const LEVIATHAN_NPC_ID = 12214;
export const LEVIATHAN_SIZE = 7;
// https://oldschool.runescape.wiki/w/The_Leviathan/Strategies#Awakened_mode: 900 rises to 2,700.
export const LEVIATHAN_MAX_HP = 2700;
export const LEVIATHAN_ID = 'leviathan';

const definition = createNpcDefinition<Record<string, never>, undefined>({
  id: LEVIATHAN_ID,
  move: false,
  attackTimer: ({ actor }) =>
    actor.alive ? { nextAttackTick: actor.combat.nextActionTick, attackSpeed: actor.combat.attackSpeed } : null,
});
export const leviathanDefinitions = new NpcDefinitionCollection([definition.register(undefined)]);

export function createLeviathan(position: Coordinate, hp: number): NpcActor {
  const formulaStats =
    getMonsterFormulaStats(LEVIATHAN_NPC_ID, { hitpoints: LEVIATHAN_MAX_HP }) ??
    getMonsterFormulaStats(LEVIATHAN_NPC_ID);
  if (!formulaStats) throw new TypeError('Missing Leviathan formula stats');
  return definition.createActor(
    {
      id: LEVIATHAN_ID,
      kind: 'npc',
      role: 'boss',
      npcTypeId: LEVIATHAN_NPC_ID,
      archetypeId: LEVIATHAN_ID,
      position: [...position],
      previousPosition: [...position],
      size: LEVIATHAN_SIZE,
      facing: 0,
      alive: true,
      alwaysShowHealthBar: true,
      history: new Map(),
      vitals: { hp, maxHp: LEVIATHAN_MAX_HP },
      formulaStats,
      // Awakened: "immune to stat drains" (Strategies, Awakened mode); see `blockStatDrains`.
      defenceDrainFloor: formulaStats.levels.defence,
      combat: {
        attackSpeed: 3,
        attackRange: 20,
        attackStyle: 'range',
        targetId: null,
        nextActionTick: 0,
        lastAttackTick: null,
        animations: { idle: null, walk: null, run: null, attack: null, death: null },
      },
    },
    {},
  );
}
