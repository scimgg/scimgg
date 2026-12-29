import { clearBurnStacks, clearNpcPoison, type NpcActor } from '../../core/actors/NpcActor';
import type { NpcFormulaStats } from '../../core/actors/types';
import type { NpcMovementRequest } from '../../core/encounters/types';
import { isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { findNpcExactTileRoute } from '../../core/npcRouteFinding';
import type { Coordinate } from '../../types/simulation';

// Low-defence solo targets until the exact web and Verzik Nylocas rolls are measured.
export const VERZIK_ADD_STATS: NpcFormulaStats = {
  levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
  offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
};

/**
 * The combat Nylocas (Ischyros 8381, Toxobolos 8382, Hagios 8383) on the same approximation, with
 * their published 15% fire weakness and 100% poison and venom resistance:
 * https://oldschool.runescape.wiki/w/Nylocas_Ischyros?oldid=15359977,
 * https://oldschool.runescape.wiki/w/Nylocas_Toxobolos?oldid=15359978 and
 * https://oldschool.runescape.wiki/w/Nylocas_Hagios?oldid=15372974.
 */
export const VERZIK_NYLOCAS_STATS: NpcFormulaStats = {
  ...VERZIK_ADD_STATS,
  elementalWeakness: { element: 'fire', percent: 15 },
  poisonResistance: 100,
};

/**
 * The base every Verzik room actor is built on: her forms, the adds, the webs and the visual-only
 * stand-ins. `tick` becomes `spawnTick`; the run's opening Phase 2 boss has none.
 */
export function createVerzikNpc(input: {
  id: string;
  npcTypeId: number;
  position: Coordinate;
  size: number;
  hp: number;
  tick: number | undefined;
}): NpcActor {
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
    facing: 0,
    history: new Map(),
    spawnTick: input.tick,
    vitals: { hp: input.hp, maxHp: input.hp },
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
 * An add commits to its scripted exit (a Nylocas exploding, Athanatos passing on its poison, a
 * Matomenos absorbed or dismissed) and leaves the fight: it cannot be targeted, a hit already on its
 * way lands as 0 (`resolveTargetHitDamage`), and its burn and poison end so a pulse cannot kill it
 * before its scheduled removal.
 */
export function beginAddExit(npc: NpcActor): void {
  npc.untargetable = true;
  clearBurnStacks(npc);
  clearNpcPoison(npc);
}

/** Manhattan steps from the footprint's nearest tile to `tile`: 0 underneath, 1 cardinally adjacent. */
export function footprintDistance(npc: Pick<NpcActor, 'position' | 'size'>, [x, y]: Coordinate): number {
  const [minX, minY] = npc.position;
  return Math.max(minX - x, x - minX - npc.size + 1, 0) + Math.max(minY - y, y - minY - npc.size + 1, 0);
}

/** The first step of `findRoute`'s route to `tile` across the room floor, or none. */
export function stepToTile(
  npc: Pick<NpcActor, 'id' | 'position' | 'size'>,
  tile: Coordinate,
  findRoute = findNpcExactTileRoute,
): NpcMovementRequest[] {
  const route = findRoute({
    source: npc.position,
    destination: tile,
    size: npc.size,
    canOccupy: isArenaFootprintWalkable,
  });
  const step = route.kind === 'exact' ? route.steps[0] : undefined;
  return step ? [{ npcId: npc.id, path: [step] }] : [];
}
