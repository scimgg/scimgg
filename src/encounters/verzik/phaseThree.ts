import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId, NpcFormulaStats } from '../../core/actors/types';
import type { AttackPlan } from '../../core/combat/npcAttackRequest';
import { chebyshevDistance } from '../../core/coordinates';
import { npcProjectileSource } from '../../npcs/projectileCue';
import { createVerzikNpc } from '../../npcs/verzik/actors';
import { verzikMaxHp } from '../../npcs/verzik/scaling';
import type { Coordinate } from '../../types/simulation';
import {
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SEQS,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_WEB_WALK_IN,
} from './constants';
import { BASIC_INTERVAL, ENRAGE_INTERVAL, MELEE_MAX_HIT } from './hazards';

/** Her hitpoints at or below which she enrages. */
export const enrageHp = (maxHp: number): number => Math.floor(maxHp / 5);
const PHASE_THREE_STATS: NpcFormulaStats = {
  levels: { attack: 400, strength: 400, defence: 150, ranged: 300, magic: 300 },
  offensive: { atk: 80, str: 30, ranged: 80, rangedStr: 5, magic: 80, magicStr: 5 },
  defensive: { stab: 70, slash: 30, crush: 70, rangedLight: 230, rangedStandard: 230, rangedHeavy: 230, magic: 100 },
  magicDefenceUsesDefenceLevel: true,
  elementalWeakness: { element: 'fire', percent: 50 },
  poisonResistance: 100,
};

/** How an active Phase 3 form opens: from the transition or a P3 start, at Webs, or at Enrage. */
export type PhaseThreeOpening = 'phase-three' | 'webs' | 'enrage';

/**
 * Ticks from the active form's spawn to her first turn. +6 is the captured Phase 3 opening (all ten
 * captures) and +5 the Enrage opening, five ticks after its tornado appears. +1 for Webs is a
 * practice policy, not an OSRS rule: that turn starts the walk to the web anchor.
 */
export function phaseThreeOpeningDelay(opening: PhaseThreeOpening): number {
  if (opening === 'webs') return 1;
  return opening === 'enrage' ? ENRAGE_INTERVAL : 6;
}

/**
 * Where the Webs start and jump open her health unless the player picks another percent. A practice
 * policy, not an OSRS rule: teams usually reach webs low, just above her 20% enrage.
 */
export const DEFAULT_WEBS_HP_PERCENT = 27;

/** A whole health percent from 1 to 100; anything else is the Webs default. */
export function readWebsHpPercent(value: unknown): number {
  const percent = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : value;
  return typeof percent === 'number' && Number.isInteger(percent) && percent >= 1 && percent <= 100
    ? percent
    : DEFAULT_WEBS_HP_PERCENT;
}

export function websHp(percent: number, maxHp: number): number {
  return Math.round((maxHp * percent) / 100);
}

export function createPhaseThreeBoss({
  opening,
  raidScale,
  tick,
  targetId,
  websHpPercent = DEFAULT_WEBS_HP_PERCENT,
}: {
  readonly opening: PhaseThreeOpening;
  readonly raidScale: number;
  readonly tick: number;
  /** Whom she opens on, or null while that is still to be drawn. The Webs opening has nobody either way. */
  readonly targetId: ActorId | null;
  /** Read by the Webs opening only. */
  readonly websHpPercent?: number;
}): NpcActor {
  const maxHp = verzikMaxHp(raidScale);
  const enraged = opening === 'enrage';
  const webs = opening === 'webs';
  const boss = createVerzikNpc({
    id: VERZIK_PHASE_THREE_ID,
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    // Webs opens on her walk to the anchor: facing south (createVerzikNpc) and without the target
    // the walk drops.
    position: webs ? VERZIK_WEB_WALK_IN : VERZIK_PHASE_THREE_POSITION,
    size: VERZIK_PHASE_THREE_SIZE,
    hp: maxHp,
    tick,
  });
  const hp = enraged ? enrageHp(maxHp) : webs ? websHp(websHpPercent, maxHp) : maxHp;
  return {
    ...boss,
    archetypeId: 'Verzik Vitur',
    role: 'boss',
    vitals: { hp, maxHp },
    alwaysShowHealthBar: true,
    // Players cannot block her either (facts spec, Her tank).
    passThruNpcs: true,
    defenceDrainFloor: PHASE_THREE_STATS.levels.defence,
    formulaStats: structuredClone(PHASE_THREE_STATS),
    combat: {
      ...boss.combat,
      attackSpeed: enraged ? ENRAGE_INTERVAL : BASIC_INTERVAL,
      attackRange: 1,
      attackStyle: 'melee',
      targetId: webs ? null : targetId,
      nextActionTick: tick + phaseThreeOpeningDelay(opening),
      animations: { ...boss.combat.animations, death: VERZIK_PHASE_THREE_SEQS.death },
    },
  };
}

export const MELEE_PLAN: AttackPlan = {
  formulaStyle: 'melee_crush',
  damageType: 'melee',
  attackKind: 'melee_crush',
  impactDelayTicks: 2,
  maxHit: MELEE_MAX_HIT,
  sourceDeathPolicy: 'cancel-before-impact',
};

/**
 * How often she melees a tank she can reach (`basicAttack`). The Blert set gives about one in two both before enrage
 * (131/239) and after it (106/214), at every party size (facts spec, Basic attacks and rotation).
 */
export const MELEE_CHANCE = 1 / 2;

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
