/**
 * The Twinflame staff's passives (/w/Twinflame_staff, rev 15389683; research and observations:
 * docs/research/twinflame-staff.md). Its cast speed is `getSpellCastSpeed`'s and its infinite fire and
 * water runes are `spellRunes.ts`'s; its 10% accuracy and damage on standard spells is `spellBonuses.ts`'s.
 */
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import {
  type ElementalTier,
  getAutocastableSpells,
  getElementalTier,
  type SpellElement,
} from '../../../data/spellCatalog';

export const TWINFLAME_STAFF = 30634;

const STANDARD_ELEMENTAL_SPELLS = getAutocastableSpells('standard').filter((spell) => spell.element !== null);

/** "casting elemental spells (excluding Strike and Surge spells), the staff will fire off two spells at once". */
const DOUBLE_CAST_TIERS: ReadonlySet<ElementalTier> = new Set(['Bolt', 'Blast', 'Wave']);

export function isTwinflameStaff(weaponId: number | undefined): boolean {
  return weaponId !== undefined && getEquipmentCombatBaseId(weaponId) === TWINFLAME_STAFF;
}

/** Whether a cast of this spell with this weapon fires the second spell. */
export function isTwinflameDoubleCast(weaponId: number | undefined, spellId: string | undefined): boolean {
  if (!isTwinflameStaff(weaponId) || spellId === undefined) return false;
  const tier = getElementalTier(spellId);
  return tier !== null && DOUBLE_CAST_TIERS.has(tier);
}

/**
 * The second spell: "the second hit will land one tick after the first, dealing 40% of the damage
 * dealt by the first, rounded down" and "does not give Magic or Hitpoints experience". It is not
 * gated on the first landing: observed in game (community encounter recordings), a splash shows a
 * blocked splat for each spell a tick apart, and a first hit of 1 is followed by a blocked 0.
 */
export const TWINFLAME_SECOND_HIT = {
  fraction: { numerator: 2, denominator: 5 },
  impactDelayOffsetTicks: 1,
} as const;

/**
 * The second projectile: observed in game (community encounter recordings), both spells' projectiles
 * are sent on the cast tick with the same id, launch delay, heights, slope and start offset, and the
 * second arrives 30 client cycles after the first (122/122 casts).
 */
export const TWINFLAME_SECOND_PROJECTILE_EXTRA_CYCLES = 30;

/**
 * The spell to cast in place of an autocast elemental spell against a target weak to another
 * element: "will automatically cast the appropriate elemental spell for an NPC with a different
 * elemental weakness than what the player is autocasting, provided that the player has the required
 * runes and Magic level". The same tier of the weakness's element is taken to be the appropriate
 * spell, as in the wiki's Wind Wave to Fire Wave example; null when nothing changes. The caller
 * checks the runes and level.
 */
export function twinflameWeaknessSpell(
  weaponId: number | undefined,
  spellId: string | undefined,
  weakness: SpellElement | undefined,
): string | null {
  if (!isTwinflameStaff(weaponId) || spellId === undefined || weakness === undefined) return null;
  const spell = STANDARD_ELEMENTAL_SPELLS.find((candidate) => candidate.name === spellId);
  if (spell === undefined || spell.element === weakness) return null;
  const tier = getElementalTier(spellId);
  const replacement = STANDARD_ELEMENTAL_SPELLS.find(
    (candidate) => candidate.element === weakness && getElementalTier(candidate.name) === tier,
  );
  return replacement?.name ?? null;
}
