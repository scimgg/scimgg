import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { Coordinate } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';

/**
 * Sweep, the dragon and crystal halberds' special (/w/Dragon_halberd § Special attack, rev 15395372;
 * /w/Crystal_halberd § Special attack, rev 15414704; /w/Special_attacks, rev 15410960): 30% energy,
 * a slash defence roll and +10% max hit on every hit. Against an NPC "larger than 1x1" it "will hit
 * the target twice and ignore the rest of the NPCs", the second hit at 25% less accuracy. Against a
 * 1x1 target "it can also hit 10 NPCs in a multi-combat area in a 3x1 area centred on the main
 * target". The hit profiles are in `playerAttackProfileSelection.ts`.
 *
 * Observed in game (community encounter recordings), 10 of the recorder's crystal halberd specials,
 * all on NPCs of size 4 to 6: two hitsplats on the target, both landing the tick after the swing.
 * No special on a 1x1 target is observed, so the area is a reading (simulator policy): the target's
 * tile and its two neighbours across the line of attack, a target not straight ahead of the player
 * sweeps no one else, and each other NPC rolls its own accuracy and damage against its own defences,
 * twice when it is itself larger than 1x1 (/w/Special_attacks: "For monsters that occupy two or
 * more tiles, the halberd will hit twice").
 */
const SWEEP_WEAPON_IDS: ReadonlySet<number> = new Set([3204, 23987, 24125]);
/** "Hits up to 10 NPCs", the main target among them. */
export const HALBERD_SWEEP_MAX_TARGETS = 10;

export function isHalberdSweep(weaponId: number | undefined): boolean {
  return weaponId !== undefined && SWEEP_WEAPON_IDS.has(getEquipmentCombatBaseId(weaponId));
}

/** The 3x1 area around a 1x1 target straight ahead of the player; undefined otherwise. */
export function halberdSweepArea(
  player: Readonly<Coordinate>,
  target: Pick<NpcActor, 'position' | 'size'>,
): Coordinate[] | undefined {
  if (target.size !== 1) return undefined;
  const [targetX, targetY] = target.position;
  const dx = targetX - player[0];
  const dy = targetY - player[1];
  if ((dx === 0) === (dy === 0)) return undefined;
  const [acrossX, acrossY] = dx === 0 ? [1, 0] : [0, 1];
  return [
    [targetX - acrossX, targetY - acrossY],
    [targetX, targetY],
    [targetX + acrossX, targetY + acrossY],
  ];
}

function occupiesAny(npc: Pick<NpcActor, 'position' | 'size'>, area: readonly Readonly<Coordinate>[]): boolean {
  return area.some(
    ([x, y]) =>
      x >= npc.position[0] && x < npc.position[0] + npc.size && y >= npc.position[1] && y < npc.position[1] + npc.size,
  );
}

/** The other NPCs with a tile in the area, in `candidates` order. `canTarget` is the caller's rule. */
export function selectHalberdSweepTargets(
  primary: NpcActor,
  area: readonly Readonly<Coordinate>[],
  candidates: readonly NpcActor[],
  canTarget: (candidate: NpcActor) => boolean,
): readonly NpcActor[] {
  return candidates
    .filter((candidate) => candidate.id !== primary.id && occupiesAny(candidate, area) && canTarget(candidate))
    .slice(0, HALBERD_SWEEP_MAX_TARGETS - 1);
}
