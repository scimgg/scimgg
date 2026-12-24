import type { NpcActor } from '../../core/actors/NpcActor';
import type { Coordinate } from '../../types/simulation';
import {
  AMASCUT_PHANTOM_NPC_ID,
  AMASCUT_PHANTOM_SIZE,
  TUMEKENS_WARDEN_NPC_ID,
  WARDEN_DEFENCE_FLOOR,
  WARDEN_REMAINS_NPC_ID,
  WARDEN_SIZE,
} from './constants';
import { wardenFormulaStats, wardenMaxHp } from './raidScaling';

/** Recorded facings (OSRS angles): the Warden due north, the phantoms turned toward the floor. */
const FACING_NORTH = 1024;
export const ZEBAK_PHANTOM_FACING = 703;
export const BABA_PHANTOM_FACING = 1345;
const AMASCUT_PHANTOM_FACING = 1030;

/** The base of every actor in the room: a stationary NPC that never turns, with an idle combat state. */
function createWardensNpc(input: {
  readonly id: string;
  readonly npcTypeId: number;
  readonly position: Coordinate;
  readonly size: number;
  readonly spawnTick: number;
  readonly facing?: number;
}): NpcActor {
  const facing = input.facing ?? FACING_NORTH;
  return {
    id: input.id,
    archetypeId: input.id,
    kind: 'npc',
    role: 'npc',
    npcTypeId: input.npcTypeId,
    position: [...input.position],
    previousPosition: [...input.position],
    size: input.size,
    alive: true,
    facing,
    lockedFacing: facing,
    history: new Map(),
    spawnTick: input.spawnTick,
    vitals: { hp: 1, maxHp: 1 },
    combat: {
      attackSpeed: 0,
      attackRange: 0,
      attackStyle: 'typeless',
      targetId: null,
      nextActionTick: 0,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

/**
 * An actor the player can neither target, hurt nor be blocked by: the phantoms and the Warden's remains.
 * Without the immunity a ring of recoil would kill Zebak's phantom on its first hit.
 */
export function createWardensPresence(input: Parameters<typeof createWardensNpc>[0]): NpcActor {
  return { ...createWardensNpc(input), untargetable: true, immuneToRecoil: true, blocksNpcMovement: false };
}

export function createWarden(input: {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  readonly raidLevel: number;
  readonly hp: number;
}): NpcActor {
  return {
    ...createWardensNpc({ ...input, npcTypeId: TUMEKENS_WARDEN_NPC_ID, size: WARDEN_SIZE }),
    // The boss bar's name.
    archetypeId: "Tumeken's Warden",
    role: 'boss',
    vitals: { hp: input.hp, maxHp: wardenMaxHp(input.raidLevel) },
    alwaysShowHealthBar: true,
    defenceDrainFloor: WARDEN_DEFENCE_FLOOR,
    formulaStats: wardenFormulaStats(input.raidLevel),
  };
}

export function createAmascutPhantom(id: string, position: Coordinate, spawnTick: number): NpcActor {
  return createWardensPresence({
    id,
    npcTypeId: AMASCUT_PHANTOM_NPC_ID,
    position,
    size: AMASCUT_PHANTOM_SIZE,
    spawnTick,
    facing: AMASCUT_PHANTOM_FACING,
  });
}

export function createWardenRemains(id: string, position: Coordinate, spawnTick: number): NpcActor {
  return createWardensPresence({ id, npcTypeId: WARDEN_REMAINS_NPC_ID, position, size: WARDEN_SIZE, spawnTick });
}

/** The `attackClips` key of the clip the `index`th of the Warden's remains plays. */
export function wardenRemainsClip(index: number): string {
  return `collapse${index}`;
}
