import {
  type AmmoType,
  type EquipmentCatalogItem,
  findEquipmentCatalogItem,
  getEquipmentCatalog,
} from '../../data/equipmentCatalog';
import { getEquipmentCombatBaseId } from '../../data/equipmentCombatFamilies';
import { SEEKING_ARROWS } from '../../data/seekingArrows';
import { ASCENSION_CROSSBOWS_ID } from './player/ascensionCrossbows';

/** The catalog's types, and the ascension bolts, which the cache counts as bolts. */
type FiredType = AmmoType | 'ascension bolt';

/** Ammunition, or the most a weapon takes: its type, and the Ranged level it needs. */
interface Ammunition {
  readonly type: FiredType;
  readonly rangedLevel: number;
}

// /w/Ascension_crossbows (rev 15411492): "The crossbows can only fire ascension bolts and their
// gem-tipped variants", and the enchanted ones "can only be used with the ascension crossbows"
// (/w/Diamond_ascension_bolts_(e), rev 15417605). Dizana's quiver holds any bolts.
const ASCENSION_BOLT_NAME = /^(?:diamond |onyx )?ascension bolts/i;
// One of the five bows that fire dragon arrows (/w/Arrows, rev 15402238), and the only one of them the cache gives no type.
const SCORCHING_BOW_ID = 29591;

/** Ammunition the cache gives no type, its poisoned copies among them. Quest, ogre and kebbit ammunition stays out. */
const AMMO_TYPE_BY_NAME: readonly (readonly [RegExp, AmmoType])[] = [
  [/^(?:bronze|iron|steel|mithril|adamant|rune|broad|amethyst|dragon|ice)(?: fire)? arrows?/i, 'arrow'],
  [/^(?:bronze|blurite|iron|steel|mithril|adamant|runite|silver|broad|amethyst broad|dragon) bolts?/i, 'bolt'],
  [/^(?:opal|jade|pearl|topaz|sapphire|emerald|ruby|diamond|dragonstone|onyx)(?: dragon)? bolts?/i, 'bolt'],
  [/^(?:bronze|iron|steel|mithril|adamant|rune|amethyst|dragon) javelin/i, 'javelin'],
];
/**
 * Castle wars arrows and bolts, which the cache types like any other. Nothing here fires them, by the wiki's DPS
 * calculator alone (compared as a black box, 1 January 2027).
 */
const MINIGAME_AMMO_IDS: ReadonlySet<number> = new Set([30694, 30696]);
/** Plain wooden bows and metal crossbows, by tier: the cache types the maple and magic shortbows and the rune and dragon crossbows alone. */
const WEAPON_AMMO_TYPE_BY_NAME: readonly (readonly [RegExp, AmmoType])[] = [
  [/^(?:(?:oak|willow|maple|yew|magic) )?(?:shortbow|longbow|comp bow)$/i, 'arrow'],
  [/^(?:bronze|blurite|iron|steel|mithril|adamant) crossbow$/i, 'bolt'],
];

/** A row of each name whose cache entry has a type. All such rows of a name agree, which a test checks. */
const TYPED_ITEM_BY_NAME: ReadonlyMap<string, EquipmentCatalogItem> = new Map(
  getEquipmentCatalog()
    .filter((item) => item.ammoType !== undefined)
    .map((item) => [item.name, item]),
);

/**
 * The item, or the typed row of its name for a mode or worn-down copy that has no type of its own ("Karil's crossbow 75").
 * The level comes with the type: a Last Man Standing copy's own is that mode's 1.
 */
function typedItem(itemId: number): EquipmentCatalogItem | undefined {
  const item = findEquipmentCatalogItem(getEquipmentCombatBaseId(itemId));
  if (item === undefined || item.ammoType !== undefined) return item;
  return TYPED_ITEM_BY_NAME.get(item.name.replace(/ \d+$/, '')) ?? item;
}

function typeByName(names: readonly (readonly [RegExp, AmmoType])[], name: string): AmmoType | undefined {
  return names.find(([pattern]) => pattern.test(name))?.[1];
}

function classifyAmmo(ammoId: number): Ammunition | undefined {
  if (MINIGAME_AMMO_IDS.has(ammoId)) return undefined;
  const item = typedItem(SEEKING_ARROWS[ammoId]?.baseArrowId ?? ammoId);
  if (item?.slot !== 'ammo') return undefined;
  const type = ASCENSION_BOLT_NAME.test(item.name)
    ? 'ascension bolt'
    : (item.ammoType ?? typeByName(AMMO_TYPE_BY_NAME, item.name));
  return type === undefined ? undefined : { type, rangedLevel: item.rangedLevel ?? 0 };
}

/** What a bow or crossbow fires: its own shots, ammunition, or something we do not know. Undefined for any other weapon. */
function classifyLauncher(weaponId: number): Ammunition | 'own' | 'unknown' | undefined {
  const baseId = getEquipmentCombatBaseId(weaponId);
  const item = findEquipmentCatalogItem(baseId);
  if (!/^(?:bow|crossbow)$/i.test(item?.category ?? '')) return undefined;
  if (item?.version === 'Uncharged') return 'unknown';
  if (item?.firesOwnAmmo) return 'own';
  const typed = typedItem(baseId);
  const type =
    baseId === ASCENSION_CROSSBOWS_ID
      ? 'ascension bolt'
      : baseId === SCORCHING_BOW_ID
        ? 'arrow'
        : (typed?.ammoType ?? typeByName(WEAPON_AMMO_TYPE_BY_NAME, typed?.name ?? ''));
  return type === undefined ? 'unknown' : { type, rangedLevel: typed?.rangedLevel ?? 0 };
}

export function isQuiverStorableAmmo(ammoId: number): boolean {
  const type = classifyAmmo(ammoId)?.type;
  return type === 'arrow' || type === 'bolt' || type === 'ascension bolt';
}

/** Dragon arrows, poisoned ones included. Dragon fire and seeking dragon arrows are items of their own. */
export function isDragonArrow(ammoId: number): boolean {
  const item = typedItem(ammoId);
  return item?.slot === 'ammo' && /^dragon arrow/i.test(item.name);
}

/** Whether the weapon fires nothing without ammunition, known or not. */
export function weaponRequiresExternalAmmo(weaponId: number | undefined): boolean {
  const fires = weaponId === undefined ? undefined : classifyLauncher(weaponId);
  return fires !== undefined && fires !== 'own';
}

/** A bow or crossbow whose ammunition has no source, or that is out of charges. */
export function hasUnknownAmmunition(weaponId: number): boolean {
  return classifyLauncher(weaponId) === 'unknown';
}

/**
 * Whether the weapon fires this: its own type of ammunition, needing no more Ranged than the weapon does. Every limit we
 * have a quote for is that rule: "up to amethyst" from the magic shortbow (/w/Magic_shortbow, rev 15183117), dragon
 * arrows from the dark bow and better (/w/Arrows, rev 15402238), ice arrows from "Yew or stronger" (/w/Ice_arrows, rev
 * 15397285), dragon bolts from the Dragon hunter crossbow and not the rune one. For the rest it is assumed.
 */
export function isAmmoCompatible(weaponId: number, ammoId: number): boolean {
  const fires = classifyLauncher(weaponId);
  if (fires === undefined || typeof fires === 'string') return false;
  const ammo = classifyAmmo(ammoId);
  return ammo !== undefined && ammo.type === fires.type && ammo.rangedLevel <= fires.rangedLevel;
}
