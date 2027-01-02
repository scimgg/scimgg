/**
 * What worn gear and the caster's base Magic level add to a spellbook cast, each at its own step of
 * /w/Maximum_magic_hit (rev 15414371): the base damage, the magic damage percentages that share one sum, and
 * the tome's floored multiplier on the finished max hit. Powered staves' built-in spells take none of them.
 */
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import { getElementalTier, getSpellCastInfo } from '../../../data/spellCatalog';
import { SPELL_LEVEL_REQUIREMENTS } from '../../../data/spellRunes';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { ElementalTomeBonus, FormulaRatio } from '../playerAttackProfiles';
import { TWINFLAME_STAFF } from './twinflame';

const CHAOS_GAUNTLETS = 777;
/** "ChaosGauntlets 3 When wearing chaos gauntlets while casting bolt spells" (/w/Maximum_magic_hit, effective base damage). */
const CHAOS_GAUNTLETS_BOLT_DAMAGE = 3;

/**
 * The amulets of air, water, earth and fire add 2 to the base damage of their own element's spells, by the wiki's DPS
 * calculator alone (compared as a black box, 1 January 2027).
 */
const ELEMENTAL_AMULETS: ReadonlyMap<number, string> = new Map([
  [34407, 'air'],
  [34413, 'water'],
  [34419, 'earth'],
  [34425, 'fire'],
]);
const ELEMENTAL_AMULET_DAMAGE = 2;

/** The spells a tier unlocks after its first, the Wind one, which is the lowest a cast can be. */
const LATER_TIER_ELEMENTS = ['Water', 'Earth', 'Fire'] as const;

/**
 * A spell's base max hit before every percentage, elemental weakness included. `baseMagicLevel` leaves out boosts
 * and drains: the article below says only "unlocked", and that the base level decides it is the wiki's DPS
 * calculator's alone. Its level boosts change nothing; that a drain changes nothing either is inferred.
 *
 * `spell.maxHit` is its tier's highest, which drops for each of the tier's spells still locked: "The maximum hit for
 * air, water, and earth spells increases to match the maximum hit of the highest unlocked elemental spell for that
 * tier" (/w/Maximum_magic_hit, rev 15414371). The Strikes are "2, 4, 6, or 8" (/w/Wind_Strike, rev 15341514) and the
 * Surges 21 to 24 (/w/Elemental_spells, rev 15403184). That the other tiers step by 1 too is the calculator's.
 */
export function spellBaseMaxHit(
  spell: { readonly name: string; readonly maxHit: number; readonly element: string | null },
  baseMagicLevel: number,
  { hands, amulet }: Pick<Readonly<PlayerEquipment>, 'hands' | 'amulet'>,
): number {
  const tier = getElementalTier(spell.name);
  if (tier === null) return spell.maxHit;
  const locked = LATER_TIER_ELEMENTS.filter(
    (element) => (SPELL_LEVEL_REQUIREMENTS[`${element} ${tier}`] ?? 0) > baseMagicLevel,
  ).length;
  const step = tier === 'Strike' ? 2 : 1;
  const gauntlets = tier === 'Bolt' && hands === CHAOS_GAUNTLETS ? CHAOS_GAUNTLETS_BOLT_DAMAGE : 0;
  const amuletDamage =
    amulet !== undefined && ELEMENTAL_AMULETS.get(amulet) === spell.element ? ELEMENTAL_AMULET_DAMAGE : 0;
  return spell.maxHit - locked * step + gauntlets + amuletDamage;
}

const UNIQUE_STAFF_IDS: ReadonlySet<number> = new Set([
  11998, // Smoke battlestaff
  12000, // Mystic smoke staff
  TWINFLAME_STAFF,
]);
/**
 * Smoke staves: "a 10% increase to Magic accuracy and damage when casting spells from the standard spellbook"
 * (/w/Smoke_battlestaff, rev 15419350); the Twinflame staff's is the same (/w/Twinflame_staff, rev 15389683).
 * /w/Maximum_magic_hit gives both as one `UniqueStaffBonus`, which adds to the magic damage percentages rather
 * than multiplying the hit; the accuracy is a 10% attack roll multiplier.
 */
export const UNIQUE_STAFF_ACCURACY: FormulaRatio = { numerator: 11, denominator: 10 };
const UNIQUE_STAFF_MAGIC_DAMAGE_PERCENT = 10;

/** Whether this cast takes the unique staff's accuracy and damage. */
export function hasUniqueStaffBonus(weaponId: number | undefined, spellId: string): boolean {
  return (
    weaponId !== undefined &&
    UNIQUE_STAFF_IDS.has(getEquipmentCombatBaseId(weaponId)) &&
    getSpellCastInfo(spellId)?.spellbook === 'standard'
  );
}

/** Virtus mask, robe top and robe bottom. */
const VIRTUS_IDS: ReadonlySet<number> = new Set([26241, 26243, 26245]);
/**
 * "Each piece of Virtus robes gives a 2% magic damage bonus ... When using combat spells from Ancient Magicks, the
 * magic damage bonus is increased to 5% for each piece" (/w/Virtus_robe_top, rev 15315190). The worn stats already
 * hold the 2%.
 */
const VIRTUS_ANCIENT_EXTRA_PERCENT = 3;

/** Magic damage percent this cast adds to the worn bonus, in the one sum that is floored once. */
export function spellMagicDamagePercent(spellId: string, equipment: Readonly<PlayerEquipment>): number {
  const staff = hasUniqueStaffBonus(equipment.weapon, spellId) ? UNIQUE_STAFF_MAGIC_DAMAGE_PERCENT : 0;
  if (getSpellCastInfo(spellId)?.spellbook !== 'ancient') return staff;
  const virtusPieces = [equipment.head, equipment.body, equipment.legs].filter(
    (id) => id !== undefined && VIRTUS_IDS.has(getEquipmentCombatBaseId(id)),
  ).length;
  return staff + virtusPieces * VIRTUS_ANCIENT_EXTRA_PERCENT;
}

const TOME_OF_WATER = 25574;
/** Charged tomes only: the empty ones are 20716, 25576 and 30066. Charges are not spent here. */
const TOME_ELEMENTS: ReadonlyMap<number, string> = new Map([
  [20714, 'fire'],
  [TOME_OF_WATER, 'water'],
  [30064, 'earth'],
]);
const UNCHANGED: FormulaRatio = { numerator: 1, denominator: 1 };
const TOME_DAMAGE: FormulaRatio = { numerator: 11, denominator: 10 };
const TOME_OF_WATER_ACCURACY: FormulaRatio = { numerator: 6, denominator: 5 };

/**
 * A charged tome's bonus to a standard spell of its element against an NPC: 10% damage from each
 * (/w/Tome_of_fire, rev 15362122; /w/Tome_of_water, rev 15440397; /w/Tome_of_earth, rev 15310850), and 20%
 * accuracy from water's alone, which Entangle gets too. Null when it adds nothing.
 */
export function elementalTomeBonus(
  spell: { readonly name: string; readonly element: string | null },
  shieldId: number | undefined,
): ElementalTomeBonus | null {
  if (shieldId === undefined) return null;
  const attackRoll = shieldId === TOME_OF_WATER ? TOME_OF_WATER_ACCURACY : UNCHANGED;
  if (shieldId === TOME_OF_WATER && spell.name === 'Entangle') return { attackRoll, maxHit: UNCHANGED };
  return spell.element !== null && TOME_ELEMENTS.get(shieldId) === spell.element
    ? { attackRoll, maxHit: TOME_DAMAGE }
    : null;
}
