import type { NpcActor } from '../../core/actors/NpcActor';
import type { NpcFormulaStats } from '../../core/actors/types';
import type { AttackPlan } from '../../core/combat/npcAttackRequest';
import { chebyshevDistance } from '../../core/coordinates';
import { npcProjectileSource } from '../../npcs/projectileCue';
import { createVerzikNpc } from '../../npcs/verzik/actors';
import type { Coordinate } from '../../types/simulation';
import {
  SOLO_HP,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SEQS,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_PHASE_THREE_SPOTS,
} from './constants';

export const ENRAGE_HP = SOLO_HP / 5;
const BASIC_INTERVAL = 7;
export const ENRAGE_INTERVAL = 5;
const PHASE_THREE_STATS: NpcFormulaStats = {
  levels: { attack: 400, strength: 400, defence: 150, ranged: 300, magic: 300 },
  offensive: { atk: 80, str: 30, ranged: 80, rangedStr: 5, magic: 80, magicStr: 5 },
  defensive: { stab: 70, slash: 30, crush: 70, rangedLight: 230, rangedStandard: 230, rangedHeavy: 230, magic: 100 },
  magicDefenceUsesDefenceLevel: true,
  elementalWeakness: { element: 'fire', percent: 50 },
  poisonResistance: 100,
};

export function createPhaseThreeBoss(enraged: boolean, spawnTick = 0): NpcActor {
  const boss = createVerzikNpc({
    id: VERZIK_PHASE_THREE_ID,
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    position: VERZIK_PHASE_THREE_POSITION,
    size: VERZIK_PHASE_THREE_SIZE,
    hp: SOLO_HP,
    tick: spawnTick,
  });
  const hp = enraged ? ENRAGE_HP : SOLO_HP;
  return {
    ...boss,
    archetypeId: 'Verzik Vitur',
    role: 'boss',
    vitals: { hp, maxHp: SOLO_HP },
    alwaysShowHealthBar: true,
    defenceDrainFloor: PHASE_THREE_STATS.levels.defence,
    formulaStats: structuredClone(PHASE_THREE_STATS),
    combat: {
      ...boss.combat,
      attackSpeed: enraged ? ENRAGE_INTERVAL : BASIC_INTERVAL,
      attackRange: 1,
      attackStyle: 'melee',
      targetId: 'player',
      // All ten captures open at +6. Enrage opens five ticks after its tornado appears.
      nextActionTick: spawnTick + (enraged ? ENRAGE_INTERVAL : 6),
      animations: { ...boss.combat.animations, death: VERZIK_PHASE_THREE_SEQS.death },
    },
  };
}

export const MELEE_PLAN: AttackPlan = {
  formulaStyle: 'melee_crush',
  damageType: 'melee',
  attackKind: 'melee_crush',
  impactDelayTicks: 2,
  maxHit: 63,
  sourceDeathPolicy: 'cancel-before-impact',
};

// The captures give the fixed release offsets and 15 cycles per tile, with style-specific caps.
const FLIGHTS = {
  magic: { spotAnimId: VERZIK_PHASE_THREE_SPOTS.magic, release: 53, maxDuration: 126 },
  range: { spotAnimId: VERZIK_PHASE_THREE_SPOTS.range, release: 62, maxDuration: 117 },
} as const;

export function projectileBasic(npc: NpcActor, style: keyof typeof FLIGHTS, playerTile: Coordinate) {
  const { spotAnimId, release, maxDuration } = FLIGHTS[style];
  // All 664 basics in the earlier projectile audit (315 magic and 349 ranged, a subset of A–P's 915)
  // use the anchor before Verzik's windup-tick step. The melee reach check uses the post-step
  // footprint. A:t474 and B:t211 distinguish them.
  const sourcePosition = npcProjectileSource({ position: npc.previousPosition, size: npc.size });
  const distance = chebyshevDistance(sourcePosition, [playerTile[0] + 0.5, playerTile[1] + 0.5]);
  const endDelayCycles = release + Math.min(maxDuration, 15 * Math.max(distance, 1));
  return {
    spotAnimId,
    sourcePosition,
    startDelayCycles: release,
    endDelayCycles,
    startHeight: 400,
    endHeight: 100,
    slope: 20,
    startOffset: 100,
  };
}
