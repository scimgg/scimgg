import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import { getWeaponCategory } from '../../../types/attackStyles';
import type { Coordinate } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import type { WeaponMotion } from '../attackTypes';
import type { FormulaRatio } from '../playerAttackProfiles';

/**
 * The Obligator, per /w/Obligator (rev 15416856). Smash (3 ticks) is an ordinary single hit with no
 * passive. Either Thrust (5 ticks) reaches "up to two additional targets on or behind the main target,
 * giving it an effective reach of 3 tiles", charged or not; charged, each hitsplat rolls damage at
 * least twice and keeps the highest, plus one roll for each of the target's stab and slash defences
 * above its crush defence, and a large target takes 20% more damage when two of its tiles lie in the
 * player's 3x1 attack range and 40% when three do. Charges are not tracked: the charged id is always
 * charged.
 *
 * The 3x1 range is read as the three tiles straight ahead of the player toward the main target, which a
 * melee attack always touches on a side. Simulator readings (docs/research/fractured-archive-weapons.md):
 * the pierce takes the nearest NPCs along that line first, ignores line of sight, and each target rolls
 * its own accuracy and damage against its own defences and tiles in range.
 */
export const OBLIGATOR_ID = 34715;
export const OBLIGATOR_UNCHARGED_ID = 34717;
export const OBLIGATOR_PIERCE_TARGETS = 2;
const STRIP_LENGTH = 3;
const MINIMUM_DAMAGE_ROLLS = 2;

export function isObligator(weaponId: number | undefined): boolean {
  if (weaponId === undefined) return false;
  const baseId = getEquipmentCombatBaseId(weaponId);
  return baseId === OBLIGATOR_ID || baseId === OBLIGATOR_UNCHARGED_ID;
}

export function isChargedObligator(weaponId: number | undefined): boolean {
  return weaponId !== undefined && getEquipmentCombatBaseId(weaponId) === OBLIGATOR_ID;
}

/** Thrust or Smash, by the selected style button's name; undefined for any other weapon. */
export function obligatorMotion(weaponId: number | undefined, styleIndex: number): WeaponMotion | undefined {
  if (!isObligator(weaponId)) return undefined;
  const styles = getWeaponCategory(weaponId).styles;
  return (styles[styleIndex] ?? styles[0])?.name === 'Smash' ? 'smash' : 'thrust';
}

/** One more roll for each of stab and slash defence above crush defence, two at least. */
export function obligatorDamageRolls(defensive: {
  readonly stab: number;
  readonly slash: number;
  readonly crush: number;
}): number {
  return (
    MINIMUM_DAMAGE_ROLLS + (defensive.stab > defensive.crush ? 1 : 0) + (defensive.slash > defensive.crush ? 1 : 0)
  );
}

/** +20% damage for two tiles in the 3x1 range ({@link obligatorRangeTiles}), +40% for three; none for fewer. */
export function obligatorLargeTargetBonus(rangeTiles: number): FormulaRatio | null {
  if (rangeTiles >= 3) return { numerator: 7, denominator: 5 };
  if (rangeTiles === 2) return { numerator: 6, denominator: 5 };
  return null;
}

/** The three tiles ahead of the player toward a target it touches on a side; undefined otherwise. */
export function obligatorStrip(
  player: Readonly<Coordinate>,
  target: Pick<NpcActor, 'position' | 'size'>,
): Coordinate[] | undefined {
  const [targetX, targetY] = target.position;
  const dx = Math.min(Math.max(player[0], targetX), targetX + target.size - 1) - player[0];
  const dy = Math.min(Math.max(player[1], targetY), targetY + target.size - 1) - player[1];
  if ((dx === 0) === (dy === 0) || Math.abs(dx) + Math.abs(dy) !== 1) return undefined;
  return Array.from(
    { length: STRIP_LENGTH },
    (_, index): Coordinate => [player[0] + dx * (index + 1), player[1] + dy * (index + 1)],
  );
}

function occupies(npc: Pick<NpcActor, 'position' | 'size'>, [x, y]: Readonly<Coordinate>): boolean {
  return (
    x >= npc.position[0] && x < npc.position[0] + npc.size && y >= npc.position[1] && y < npc.position[1] + npc.size
  );
}

/**
 * How many of `target`'s tiles lie in a Thrust's 3x1 range ({@link obligatorStrip}): the count the
 * large-target bonus reads, for the primary and each pierced NPC alike.
 */
export function obligatorRangeTiles(
  strip: readonly Readonly<Coordinate>[],
  target: Pick<NpcActor, 'position' | 'size'>,
): number {
  return strip.filter((tile) => occupies(target, tile)).length;
}

/**
 * Up to two other NPCs with a tile in the strip, nearest first along it, then in `candidates` order.
 * `canTarget` is the caller's life and targetability rule.
 */
export function selectObligatorPierceTargets(
  primary: NpcActor,
  strip: readonly Readonly<Coordinate>[],
  candidates: readonly NpcActor[],
  canTarget: (candidate: NpcActor) => boolean,
): readonly NpcActor[] {
  return candidates
    .filter((candidate) => candidate.id !== primary.id && canTarget(candidate))
    .map((candidate) => ({ candidate, nearest: strip.findIndex((tile) => occupies(candidate, tile)) }))
    .filter(({ nearest }) => nearest >= 0)
    .sort((left, right) => left.nearest - right.nearest)
    .slice(0, OBLIGATOR_PIERCE_TARGETS)
    .map(({ candidate }) => candidate);
}
