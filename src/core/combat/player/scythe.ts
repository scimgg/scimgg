import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { Coordinate } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import { isCoordinateInsideFootprint } from '../../npcRouteFinding';
import { clampAxis } from '../distance';
import type { FormulaRatio } from '../playerAttackProfiles';

const SCYTHE_IDS: ReadonlySet<number> = new Set([22325, 22486, 25736, 25738, 25739, 25741, 28543, 28545]);
// https://oldschool.runescape.wiki/w/Update:The_Theatre_of_Blood gives three hits at 100%, 50%, and 25%.
const HIT_MAXIMA = [
  { numerator: 1, denominator: 1 },
  { numerator: 1, denominator: 2 },
  { numerator: 1, denominator: 4 },
] as const satisfies readonly FormulaRatio[];

export type ScytheMaximumFractions = readonly [FormulaRatio, ...FormulaRatio[]];

export function isScythe(weaponId: number | undefined): boolean {
  return weaponId !== undefined && SCYTHE_IDS.has(getEquipmentCombatBaseId(weaponId));
}

function hitCountForSize(size: number): number {
  return Math.min(Math.max(size, 1), HIT_MAXIMA.length);
}

export function isolatedScytheMaximumFractions(size: number): ScytheMaximumFractions {
  const [first, ...remaining] = HIT_MAXIMA;
  return [first, ...remaining.slice(0, hitCountForSize(size) - 1)];
}

interface CleaveTarget {
  readonly target: NpcActor;
  readonly maximumFractions: ScytheMaximumFractions;
}

/**
 * The published 1x3 arc covers the tile ahead and its two neighbors across the swing. The Sol
 * footage adds a hit on an overlapping swarm in the second row and a miss one row farther back
 * (youtu.be/wEYRyxlXLWY at 31.67s and 34.67s). Extend the arc into that second row only on tiles
 * the primary also occupies. See docs/research/weapon-wiki-gameval-evidence.md#scythe-cleave.
 */
export function selectScytheCleaveTargets(
  [x, y]: Readonly<Coordinate>,
  primary: NpcActor,
  candidates: readonly NpcActor[],
  canTarget: (target: NpcActor) => boolean,
): readonly CleaveTarget[] | undefined {
  if (candidates.length < 2) return undefined;
  const [targetX, targetY] = primary.position;
  const dx = clampAxis(x, targetX, targetX + primary.size - 1) - x;
  const dy = clampAxis(y, targetY, targetY + primary.size - 1) - y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return undefined;

  const front = [-1, 0, 1].map((across): Coordinate => [x + dx - across * dy, y + dy + across * dx]);
  const overlap = front
    .map(([tileX, tileY]): Coordinate => [tileX + dx, tileY + dy])
    .filter((tile) => isCoordinateInsideFootprint(primary.position, primary.size, tile));
  const rows = [front, overlap];
  const eligible = candidates.flatMap((target) => {
    if (target.id === primary.id) return [];
    const row = rows.findIndex((tiles) =>
      tiles.some((tile) => isCoordinateInsideFootprint(target.position, target.size, tile)),
    );
    return row >= 0 && canTarget(target) ? [{ target, row }] : [];
  });
  if (eligible.length === 0) return undefined;

  // Colosseum captures keep all three hits on a size-three primary with a flanking NPC. The
  // second-row overlap is different: the swarm under Sol gets two hits and Sol gets one.
  const primaryMinimum = eligible.some(({ row }) => row > 0) ? 1 : hitCountForSize(primary.size);
  let remaining = HIT_MAXIMA.length - primaryMinimum;
  if (remaining === 0) return undefined;
  // Prefer the nearer row, then the existing NPC order when two candidates share a row.
  eligible.sort((left, right) => left.row - right.row);

  // One secondary hit per front-row NPC. Targets reached through the overlap can take size-based hits.
  const secondaries: { target: NpcActor; count: number }[] = [];
  for (const { target, row } of eligible) {
    const count = row === 0 ? 1 : Math.min(hitCountForSize(target.size), remaining);
    secondaries.push({ target, count });
    remaining -= count;
    if (remaining === 0) break;
  }
  const assignments = [
    { target: primary, count: Math.min(hitCountForSize(primary.size), primaryMinimum + remaining) },
    ...secondaries,
  ];
  let nextHit = 0;
  return assignments.map(({ target, count }): CleaveTarget => {
    const [first, ...rest] = HIT_MAXIMA.slice(nextHit, nextHit + count);
    if (first === undefined) throw new Error('Scythe cleave target needs at least one hit');
    nextHit += count;
    return { target, maximumFractions: [first, ...rest] };
  });
}
