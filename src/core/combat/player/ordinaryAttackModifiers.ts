/**
 * Every ratio here is a percentage the engine floors once per stage, matching how OSRS folds
 * equipment bonuses into the attack roll and max hit.
 */
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { Raid } from '../../../types/raid';
import type { ResolvedAttackResources } from '../attackResources';
import type { FormulaRatio } from '../playerAttackProfiles';
import type { NonEmptyReadonlyArray } from '../playerAttackTypes';
import { kerisSunLowHealthAccuracy } from './kerisPartisanOfTheSun';
import { hasUniqueStaffBonus, UNIQUE_STAFF_ACCURACY } from './spellBonuses';
import { type RequiredPieces, wearsRequiredPieces } from './wornPieces';

export type OrdinaryModifierInput = {
  readonly weaponId: number | undefined;
  readonly headId: number | undefined;
  readonly bodyId: number | undefined;
  readonly legsId: number | undefined;
  readonly amuletId: number | undefined;
  readonly resources: ResolvedAttackResources | undefined;
  readonly targetAttributes: readonly string[];
  readonly targetSize: number;
  /** The target's current Magic level, drains included. */
  readonly targetMagicLevel: number;
  readonly targetMagicAttackBonus: number;
  readonly markOfDarknessActive: boolean;
  readonly demonbaneVulnerability: number;
  readonly raid?: Raid | undefined;
  readonly targetCurrentHp?: number | undefined;
  readonly targetMaxHp?: number | undefined;
};

export type OrdinaryModifierStages = {
  readonly attackRollStages: readonly FormulaRatio[];
  readonly maxHitStages: readonly FormulaRatio[];
  /** Added to the max hit after every stage, the Slayer helmet's included. */
  readonly maxHitBonus?: number;
  /** `DamageRollProfile`'s `postRollBonus`: Mark of Darkness on a demonbane spell, or the berserker necklace. */
  readonly postRollBonus?: NonEmptyReadonlyArray<FormulaRatio>;
};

const NO_STAGES: OrdinaryModifierStages = { attackRollStages: [], maxHitStages: [] };

const TWISTED_BOW_IDS: ReadonlySet<number> = new Set([20997, 28540]);
/** The crystal bow and the Bow of Faerdhinen; /w/Crystal_equipment § Crystal armour. */
export const CRYSTAL_ARMOUR_BOW_IDS: ReadonlySet<number> = new Set([23983, 24123, 25865, 25867, 27187]);
const CRYSTAL_HELM_ID = 23971;
const CRYSTAL_BODY_ID = 23975;
const CRYSTAL_LEGS_ID = 23979;

/**
 * The scaling input stops at 250, so a 550 Magic-attack boss like TzKal-Zuk scales identically to
 * a 250 one; only a Chambers of Xeric monster, which carries the xerician attribute, raises it to
 * 350. /w/Twisted_bow § Passive effect; /w/Xerician_(attribute)
 */
const TWISTED_BOW_MAGIC_CAP = 250;
const TWISTED_BOW_XERICIAN_MAGIC_CAP = 350;
const XERICIAN_ATTRIBUTE = 'xerician';

const DEMONBANE_SPELLS: ReadonlySet<string> = new Set(['Inferior Demonbane', 'Superior Demonbane', 'Dark Demonbane']);

export function isDemonbaneSpell(resources: ResolvedAttackResources | undefined): boolean {
  return resources?.kind === 'spell' && DEMONBANE_SPELLS.has(resources.spellId);
}

const PURGING_STAFF_IDS: ReadonlySet<number> = new Set([29594, 33184]);

type DemonbaneBonus = {
  readonly percent: number;
  /** No accuracy bonus. */
  readonly damageOnly?: true;
};

const DEMONBANE_WEAPON_BONUS: ReadonlyMap<number, DemonbaneBonus> = new Map([
  // Holy water, by the wiki's DPS calculator alone (compared as a black box, 1 January 2027).
  [732, { percent: 60, damageOnly: true }],
  [2402, { percent: 60 }],
  [6745, { percent: 60 }],
  [6746, { percent: 60 }],
  [19675, { percent: 70 }],
  [29577, { percent: 5 }],
  [29589, { percent: 70 }],
  [29591, { percent: 30 }],
]);

/** Whether the weapon's own attacks are demonbane (/w/Demonbane_weapons); a spell cast with it goes by itself. */
export function isDemonbaneWeapon(weaponId: number): boolean {
  return DEMONBANE_WEAPON_BONUS.has(getEquipmentCombatBaseId(weaponId));
}

const DEMON_ATTRIBUTE = 'demon';
const DRAGON_ATTRIBUTE = 'dragon';

/** Base of the (b) and (t) recolours, 25916 and 25918. */
export const DRAGON_HUNTER_CROSSBOW_ID = 21012;

type DragonbaneBonus = { readonly accuracyPercent: number; readonly damagePercent: number };

/**
 * Dragonbane bonuses against a draconic target. The lance (/w/Dragon_hunter_lance) and the crossbow
 * (/w/Dragon_hunter_crossbow) give theirs to a spell cast by hand while holding them too: for the damage,
 * /w/Maximum_magic_hit (rev 15414371). No article quoted gives that cast's accuracy; it is the wiki's DPS
 * calculator's (compared as a black box, 1 January 2027). The crossbow's bonus adds to an imbued Slayer helmet's
 * instead of multiplying it; see `withSlayerTaskBonus`.
 *
 * The wand: "its accuracy is increased by 75% and damage increased by 40% when fighting draconic creatures"
 * (/w/Dragon_hunter_wand, rev 15288834), which names no attack style. That a bash gets it too is that calculator's.
 */
const DRAGONBANE_WEAPON_BONUS: ReadonlyMap<number, DragonbaneBonus> = new Map([
  [22978, { accuracyPercent: 120, damagePercent: 120 }], // Dragon hunter lance
  [DRAGON_HUNTER_CROSSBOW_ID, { accuracyPercent: 130, damagePercent: 125 }],
  [30070, { accuracyPercent: 175, damagePercent: 140 }], // Dragon hunter wand
]);

function percent(value: number): FormulaRatio {
  return { numerator: value, denominator: 100 };
}

/**
 * A target's demonbane vulnerability scales the INCREASE a demonbane bonus grants, so a 200%
 * vulnerability turns +50% damage into +100% rather than into 100% of the max hit. The scaled bonus drops to a whole
 * percent, by the wiki's DPS calculator alone: 5% on Duke's 70% is 3%.
 */
function demonbaneStage(bonusPercent: number, vulnerability: number): FormulaRatio {
  return percent(100 + Math.floor((bonusPercent * wholePercent(vulnerability)) / 100));
}

/** A vulnerability as the whole percent it is written as: 0.7 x 100 need not be exactly 70. */
function wholePercent(vulnerability: number): number {
  return Math.round(vulnerability * 100);
}

export function ordinaryModifierStages(input: OrdinaryModifierInput): OrdinaryModifierStages {
  const demonbaneSpell = input.targetAttributes.includes(DEMON_ATTRIBUTE) ? demonbaneSpellStages(input) : null;
  if (demonbaneSpell !== null) return demonbaneSpell;
  const dragonbane = input.targetAttributes.includes(DRAGON_ATTRIBUTE) ? dragonbaneWeaponStages(input) : null;
  if (dragonbane !== null) return dragonbane;
  if (input.resources?.kind === 'spell') {
    return hasUniqueStaffBonus(input.weaponId, input.resources.spellId)
      ? { attackRollStages: [UNIQUE_STAFF_ACCURACY], maxHitStages: [] }
      : NO_STAGES;
  }

  const kerisSun = kerisSunLowHealthAccuracy(input);
  if (kerisSun !== null) return { attackRollStages: [kerisSun], maxHitStages: [] };
  const twistedBow = twistedBowStages(input);
  if (twistedBow !== null) return twistedBow;
  const crystalArmour = crystalArmourStages(input);
  if (crystalArmour !== null) return crystalArmour;
  const obsidian = obsidianStages(input);
  if (obsidian !== null) return obsidian;
  if (input.weaponId === COLOSSAL_BLADE_ID) return { ...NO_STAGES, maxHitBonus: colossalBladeBonus(input.targetSize) };
  if (!input.targetAttributes.includes(DEMON_ATTRIBUTE)) return NO_STAGES;
  return demonbaneWeaponStages(input);
}

/** Toktz-xil-ak, Tzhaar-ket-em, Toktz-mej-tal, Toktz-xil-ek and Tzhaar-ket-om: the thrown rings are not among them. */
const OBSIDIAN_MELEE_WEAPON_IDS: ReadonlySet<number> = new Set([6523, 6525, 6526, 6527, 6528]);
const OBSIDIAN_ARMOUR: RequiredPieces = { head: [21298], body: [21301], legs: [21304] };
const OBSIDIAN_ARMOUR_BONUS: FormulaRatio = { numerator: 11, denominator: 10 };
const BERSERKER_NECKLACE_ID = 11128;
const BERSERKER_NECKLACE_BONUS: FormulaRatio = { numerator: 1, denominator: 5 };

/**
 * With an obsidian melee weapon, the full obsidian armour adds 10% to the attack roll and the max hit, and the berserker
 * necklace 20% to the damage rolled, floored, after it. The rules are the wiki's DPS calculator's alone (compared as a
 * black box, 1 January 2027).
 */
function obsidianStages(input: OrdinaryModifierInput): OrdinaryModifierStages | null {
  if (input.weaponId === undefined || !OBSIDIAN_MELEE_WEAPON_IDS.has(getEquipmentCombatBaseId(input.weaponId))) {
    return null;
  }
  const worn = { head: input.headId, body: input.bodyId, legs: input.legsId };
  const set = wearsRequiredPieces(worn, OBSIDIAN_ARMOUR) ? [OBSIDIAN_ARMOUR_BONUS] : [];
  const necklace =
    input.amuletId !== undefined && getEquipmentCombatBaseId(input.amuletId) === BERSERKER_NECKLACE_ID
      ? { postRollBonus: [BERSERKER_NECKLACE_BONUS] as const }
      : {};
  return { attackRollStages: set, maxHitStages: set, ...necklace };
}

const COLOSSAL_BLADE_ID = 27021;

/** 2 per tile of the target's size, up to 5, by the wiki's DPS calculator alone (compared as a black box, 1 January 2027). */
function colossalBladeBonus(targetSize: number): number {
  return 2 * Math.min(5, targetSize);
}

function crystalArmourStages(input: OrdinaryModifierInput): OrdinaryModifierStages | null {
  if (input.weaponId === undefined || !CRYSTAL_ARMOUR_BOW_IDS.has(getEquipmentCombatBaseId(input.weaponId))) {
    return null;
  }
  const equipped = [input.headId, input.bodyId, input.legsId].map((id) =>
    id === undefined ? undefined : getEquipmentCombatBaseId(id),
  );
  const accuracyPercent =
    (equipped.includes(CRYSTAL_HELM_ID) ? 5 : 0) +
    (equipped.includes(CRYSTAL_BODY_ID) ? 15 : 0) +
    (equipped.includes(CRYSTAL_LEGS_ID) ? 10 : 0);
  const damageHalfPercent =
    (equipped.includes(CRYSTAL_HELM_ID) ? 5 : 0) +
    (equipped.includes(CRYSTAL_BODY_ID) ? 15 : 0) +
    (equipped.includes(CRYSTAL_LEGS_ID) ? 10 : 0);
  return {
    attackRollStages: [percent(100 + accuracyPercent)],
    maxHitStages: [{ numerator: 200 + damageHalfPercent, denominator: 200 }],
  };
}

/**
 * Both curves are quadratics in `3 * magic / 10` that peak and then fall away, so they are clamped
 * at both ends: without the floor a high-Magic target would produce a negative multiplier.
 * /w/Twisted_bow § Passive effect
 */
function twistedBowStages(input: OrdinaryModifierInput): OrdinaryModifierStages | null {
  if (input.weaponId === undefined || !TWISTED_BOW_IDS.has(input.weaponId)) return null;

  const magicCap = input.targetAttributes.includes(XERICIAN_ATTRIBUTE)
    ? TWISTED_BOW_XERICIAN_MAGIC_CAP
    : TWISTED_BOW_MAGIC_CAP;
  const magic = Math.min(Math.max(input.targetMagicLevel, input.targetMagicAttackBonus), magicCap);
  const accuracy = twistedBowBonusPercent(magic, true);
  const damage = twistedBowBonusPercent(magic, false);

  return {
    attackRollStages: [percent(accuracy)],
    maxHitStages: [percent(damage)],
  };
}

function dragonbaneWeaponStages(input: OrdinaryModifierInput): OrdinaryModifierStages | null {
  if (input.weaponId === undefined) return null;
  const bonus = DRAGONBANE_WEAPON_BONUS.get(getEquipmentCombatBaseId(input.weaponId));
  if (bonus === undefined) return null;
  return {
    attackRollStages: [percent(bonus.accuracyPercent)],
    maxHitStages: [percent(bonus.damagePercent)],
  };
}

function twistedBowBonusPercent(magic: number, accuracy: boolean): number {
  const factor = accuracy ? 10 : 14;
  const base = accuracy ? 140 : 250;
  const linear = Math.trunc((3 * magic - factor) / 100);
  const quadratic = Math.trunc((Math.trunc((3 * magic) / 10) - 10 * factor) ** 2 / 100);
  return clamp(base + linear - quadratic, 0, base);
}

/**
 * The 20% accuracy bonus of a demonbane spell, 40% with a Purging staff: its "passive effect ... doubles the base
 * accuracy bonus of demonbane spells from 20% to 40%" (/w/Purging_staff, rev 15394072), with or without Mark of
 * Darkness, which doubles either and adds 25% damage, 50% with the staff (/w/Demonbane_spells).
 *
 * That damage is a "post-roll modifier": `PostRollMaxHit + floor(floor(PostRollMaxHit × MarkOfDarkness) ×
 * DemonbaneVulnerability)` (/w/Maximum_magic_hit, rev 15414371, step four), on the damage rolled rather than on the max
 * hit. The max-hit splats of the Glyphic Attenuation captures agree: a loadout whose pre-Mark max is 33 hits 49 on the
 * Judge of Yama and 65, not 66, on a 200%-vulnerable void flare (docs/encounters/yama-facts-spec.md § 2.3).
 */
function demonbaneSpellStages(input: OrdinaryModifierInput): OrdinaryModifierStages | null {
  if (!isDemonbaneSpell(input.resources)) return null;

  const vulnerability = input.demonbaneVulnerability;
  const purgingStaff = input.weaponId !== undefined && PURGING_STAFF_IDS.has(input.weaponId);
  const accuracyBonus = purgingStaff ? 40 : 20;
  if (!input.markOfDarknessActive)
    return { attackRollStages: [demonbaneStage(accuracyBonus, vulnerability)], maxHitStages: [] };
  return {
    attackRollStages: [demonbaneStage(2 * accuracyBonus, vulnerability)],
    maxHitStages: [],
    postRollBonus: [percent(purgingStaff ? 50 : 25), percent(wholePercent(vulnerability))],
  };
}

function demonbaneWeaponStages(input: OrdinaryModifierInput): OrdinaryModifierStages {
  const weaponId = input.weaponId;
  if (weaponId === undefined) return NO_STAGES;

  const bonus = DEMONBANE_WEAPON_BONUS.get(getEquipmentCombatBaseId(weaponId));
  if (bonus === undefined) return NO_STAGES;
  const stage = demonbaneStage(bonus.percent, input.demonbaneVulnerability);
  return { attackRollStages: bonus.damageOnly === true ? [] : [stage], maxHitStages: [stage] };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
