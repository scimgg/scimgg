import type { NpcActor } from '../../core/actors/NpcActor';
import { SIMULATION_START_TICK } from '../../core/constants';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

// Types and footprints verified in cache 2772 (RuneLite gameval NpcID WHISPERER, WHISPERER_TENTACLE).
export const WHISPERER_NPC_ID = 12204;
/** The Odd Figure she rises from. */
export const ODD_FIGURE_NPC_ID = 12203;
export const WHISPERER_SIZE = 3;
export const WHISPERER_TENTACLE_NPC_ID = 12208;
export const WHISPERER_TENTACLE_SIZE = 3;
// https://oldschool.runescape.wiki/w/The_Whisperer/Strategies#Awakened_mode: 900 rises to 2,700.
export const WHISPERER_MAX_HP = 2700;
export const WHISPERER_ID = 'whisperer';

const definition = createNpcDefinition<Record<string, never>, undefined>({
  id: WHISPERER_ID,
  move: false,
  // Recorded, 16 deaths of 16 (RSProx 3281, 3285, 3299): on the killing tick with another hit still to land, else a tick later.
  deathPolicy: 'queued',
  attackTimer: ({ actor }) =>
    actor.alive && actor.combat.nextActionTick > 0
      ? { nextAttackTick: actor.combat.nextActionTick, attackSpeed: actor.combat.attackSpeed }
      : null,
});
export const whispererDefinitions = new NpcDefinitionCollection([definition.register(undefined)]);

/** She rises on the run's first tick, or with no `firstActionTick` waits as the Odd Figure to be disturbed. */
export function createWhisperer(position: Coordinate, attackSpeed: number, firstActionTick: number | null): NpcActor {
  const formulaStats = getMonsterFormulaStats(WHISPERER_NPC_ID, { hitpoints: WHISPERER_MAX_HP });
  if (!formulaStats) throw new TypeError('Missing Whisperer formula stats');
  return definition.createActor(
    {
      id: WHISPERER_ID,
      kind: 'npc',
      role: 'boss',
      npcTypeId: ODD_FIGURE_NPC_ID,
      archetypeId: WHISPERER_ID,
      position: [...position],
      previousPosition: [...position],
      size: WHISPERER_SIZE,
      // North, to the player knocked back there. The encounter sets whom she turns with.
      facing: 1024,
      alive: true,
      // Until she takes her own form (`WhispererEncounter`).
      attackBlockedUntilTick: Number.POSITIVE_INFINITY,
      ...(firstActionTick === null ? {} : { spawnTick: SIMULATION_START_TICK }),
      // She never regenerates. Recorded: over the 435 ticks of the Awakened kill in RSProx archive capture 3299, each HP
      // update (varbit 6099) continues from the last, and none rises but the enrage's heal.
      hitpointRegenIntervalTicks: false,
      history: new Map(),
      vitals: { hp: WHISPERER_MAX_HP, maxHp: WHISPERER_MAX_HP },
      // Awakened: "The black mask and Slayer helmet do not apply their usual on-task damage and accuracy bonuses"
      // (/w/The_Whisperer/Strategies § Awakened mode, rev 15441663, citing Jagex's news post of 3 August 2023).
      formulaStats: { ...formulaStats, ineligibleForSlayerTaskBonus: true },
      // Awakened: "immune to stat drains" (Strategies, Awakened mode); the other stats are kept by `blockStatDrains`.
      defenceDrainFloor: formulaStats.levels.defence,
      combat: {
        attackSpeed,
        attackRange: 20,
        attackStyle: 'magic',
        targetId: null,
        nextActionTick: firstActionTick ?? 0,
        lastAttackTick: null,
        animations: { idle: null, walk: null, run: null, attack: null, death: null },
      },
    },
    {},
  );
}

/** A tentacle centred on `center`. Its type has no options in the cache, so nothing targets it. */
export function createTentacle(id: string, center: Coordinate, facing: number, spawnTick: number): NpcActor {
  const position: Coordinate = [center[0] - 1, center[1] - 1];
  return {
    id,
    kind: 'npc',
    role: 'npc',
    npcTypeId: WHISPERER_TENTACLE_NPC_ID,
    archetypeId: 'whisperer-tentacle',
    position,
    previousPosition: [...position],
    size: WHISPERER_TENTACLE_SIZE,
    facing,
    actionFacing: facing,
    alive: true,
    spawnTick,
    untargetable: true,
    blocksNpcMovement: false,
    passThruNpcs: true,
    history: new Map(),
    vitals: { hp: 1, maxHp: 1 },
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}
