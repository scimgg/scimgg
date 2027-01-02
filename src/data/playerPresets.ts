import type { CombatSupplies } from '../types/encounterLoadout';
import { createEmptyInventory, parseInventoryFromSetup } from '../types/inventory';
import type { EncounterPreset } from '../types/player';
import { ARDER_MUSCA_POISON_ITEM_ID, BLACKSTONE_FRAGMENT_ITEM_ID, HALIBUT_ITEM_ID } from './itemIds';
import { computeSetRequirements } from './itemRequirements';
import { COMBINATION_RUNE, RUNE } from './spellRunes';

/**
 * Shared No-Equipment fallback set. Marked {@link EncounterPreset.isFallback} so the
 * loadout picker never offers it as a selectable row when a group has real equipment
 * sets: it is auto-applied only when every real set is blocked by the configured stats,
 * and the loadout auto-recovers to the first compatible real set once stats allow.
 */
const NO_EQUIPMENT_FALLBACK: EncounterPreset = {
  name: 'No Equipment',
  equipment: {},
  inventory: createEmptyInventory(),
  isFallback: true,
};

/**
 * Divine rune pouch contents (item 27281) shared by the Yama sets and the Sol Heredit sets that
 * carry one; both are fought on the Arceuus book.
 *
 * The three Arceuus spells a trip actually
 * needs are Death Charge (1 blood, 1 death, 1 soul), Dark Demonbane (7 fire, 2 soul)
 * and a greater thrall (10 fire, 5 blood, 1 cosmic). Aether runes count as one cosmic
 * AND one soul rune each, which is what collapses those requirements to four distinct
 * runes — exactly the number of slots a divine rune pouch has
 * (https://oldschool.runescape.wiki/w/Aether_rune).
 */
const ARCEUUS_DIVINE_RUNE_POUCH = {
  kind: 'divine',
  slots: [{ id: RUNE.death }, { id: RUNE.fire }, { id: RUNE.blood }, { id: COMBINATION_RUNE.aether }],
} as const satisfies CombatSupplies['runePouch'];

/**
 * Supplies for the Yama sets. Every set, melee ones included, casts from the Arceuus pouch, and
 * none but Sensory Clouding's carries ammo or a blowpipe. No spell is preselected: the player
 * picks their own autocast.
 */
const YAMA_SUPPLIES: CombatSupplies = {
  equippedAmmo: null,
  quiverAmmo: null,
  runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
  blowpipe: null,
  selectedSpell: null,
  spellbook: 'arceuus',
};

/**
 * Sensory Clouding is the one Yama set that carries a bow (the scorching bow switch, for its
 * demon-binding special), and a bow with an empty ammo slot resolves to `unavailable` and simply
 * never fires. Dragon arrows are the best the bow accepts; they are `ALLOWED` rather than
 * `INCLUDED` alongside the equipped staff, so they change nothing about the magic setup.
 */
const YAMA_SENSORY_SUPPLIES: CombatSupplies = {
  ...YAMA_SUPPLIES,
  equippedAmmo: { id: 11212 },
};

/**
 * Slots 7-27 of the Max Tbow and Bowfa sets: 2 Bastion potion(4), 2 Prayer regeneration
 * potion(4), 1 Stamina potion(4), then 8 Saradomin brew(4) in columns 1-2 and 8 Super restore(4)
 * in columns 3-4. The five boosts leave row 3 one short, so the first restore starts its
 * columns at slot 12.
 *
 * The wiki lists a third prayer regeneration potion, but its inventory images equip the MAGE
 * setup and carry only the ranged pieces as switches. These sets equip the RANGED gear, so the
 * one-handed weapon and shield are carried instead, costing a slot.
 * https://oldschool.runescape.wiki/w/Inferno/Strategies#Inventory_Setups (retrieved 2026-07-29)
 */
const INFERNO_WIKI_SUPPLIES = [
  { id: 22461 }, // Bastion potion(4)
  { id: 22461 }, // Bastion potion(4)
  { id: 30125 }, // Prayer regeneration potion(4)
  { id: 30125 }, // Prayer regeneration potion(4)
  { id: 12625 }, // Stamina potion(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
];

/**
 * Divine rune pouch contents shared by the two wiki Inferno setups (item 27281): Ice
 * Barrage (6 water, 2 blood, 4 death) plus Blood Barrage (4 blood, 4 death, 1 soul) need
 * four distinct runes, which is exactly what a divine pouch holds.
 * https://oldschool.runescape.wiki/w/Inferno/Strategies#Inventory_Setups (retrieved 2026-07-29)
 */
const INFERNO_DIVINE_RUNE_POUCH = {
  kind: 'divine',
  slots: [{ id: RUNE.soul }, { id: RUNE.blood }, { id: RUNE.death }, { id: RUNE.water }],
} as const satisfies CombatSupplies['runePouch'];

/**
 * Three-slot Rune pouch for the lowest sets, which autocast Ice Burst (70 Magic) rather
 * than Ice Barrage (94 Magic). Ice Burst costs 4 water, 4 chaos and 2 death, so all three
 * rune types fit and no loose stack is needed.
 * https://oldschool.runescape.wiki/w/Ice_Burst (retrieved 2026-07-29)
 */
const INFERNO_BURST_RUNE_POUCH = {
  kind: 'standard',
  slots: [{ id: RUNE.water }, { id: RUNE.chaos }, { id: RUNE.death }],
} as const satisfies CombatSupplies['runePouch'];

/**
 * Supplies shared by the community 2025 Inferno sets. The ammo slot holds Rada's blessing 4, and the quiver
 * of the worn Dizana's max cape holds the arrows. The screenshots show 114k Dragon arrows; Seeking
 * dragon arrows are the user's choice. The darts in the Blazing blowpipe cannot be seen, so Dragon
 * darts are assumed.
 */
const SPEEDRUN_2025_SUPPLIES = {
  equippedAmmo: { id: 22947 }, // Rada's blessing 4
  quiverAmmo: { id: 33595 }, // Seeking dragon arrow (preset policy; shown: Dragon arrow)
  blowpipe: { id: 11230 }, // Dragon dart (assumed; not visible)
} as const satisfies Partial<CombatSupplies>;

/**
 * Preset policy: Water replaces the screenshot's fourth rune (Air) so that Ice Barrage (water,
 * death, blood) and Blood Barrage (death, blood, soul) can both be cast without the Kodai worn.
 */
const SPEEDRUN_ANCIENTS_RUNE_POUCH = {
  kind: 'divine',
  slots: [{ id: RUNE.death }, { id: RUNE.blood }, { id: RUNE.soul }, { id: RUNE.water }],
} as const satisfies CombatSupplies['runePouch'];

/**
 * The Zuk sets follow docs/design/loadout-presets.md. Two constraints shape them, both checked by
 * src/data/__tests__/zukPlayerPresets.test.ts:
 *
 * 1. SWAP HEADROOM. Equipping a two-handed weapon from a one-handed weapon and shield unequips
 *    BOTH into the inventory, a net +1 item. The crossbow sets carry two-handers (the atlatl and
 *    the toxic blowpipe), so each keeps exactly one slot free, directly under the first two-hander
 *    that drops the Crystal shield. Sets that start on a two-hander run a full 28.
 *
 * 2. AMMO SLOTS. Dizana's quiver is a second ammo slot, so a set wearing one can hold two ammo
 *    types at once (worn + stored). A set on Ava's assembler has ONE ammo slot, so its second
 *    ammo type is carried as an inventory stack and swapped by hand.
 */
const INFERNO_PRESETS: Record<string, EncounterPreset> = {
  // Inferno sets below follow the OSRS Wiki Inferno strategy page, retrieved 2026-07-29:
  // https://oldschool.runescape.wiki/w/Inferno/Strategies
  //
  // One wiki pick has no entry in the bundled DPS item dataset, so the closest modeled
  // equivalent stands in: Blessed d'hide boots -> Ancient d'hide boots, which is the very
  // icon the wiki uses for them (they are the same god-dragonhide item in every stat).
  //
  // The ranged presets invert the wiki's mage-start inventories, carrying magic gear as
  // switches. Mage Tank starts with Shadow and Ancestral, carrying tank gear as switches.
  // Every ranged set puts its magic switch top-left, the switch it reaches for at each healer
  // spawn, in zig-zag click order (slots 1, 5, 2, 6, 3, ...): weapon first, then the pieces that
  // add the most magic damage and accuracy, with the defensive shield last.
  max_tbow: {
    // Wiki #Inventory_Setups, Max Twisted bow inventory.
    name: 'Max Tbow',
    equipment: {
      head: 25912, // TzKal slayer helmet (i) — receives its Inferno task bonus automatically
      cape: 28951, // Dizana's quiver (charged)
      amulet: 33639, // Necklace of rupture
      weapon: 20997, // Twisted bow (two-handed, so no shield)
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 28310,
    },
    inventory: parseInventoryFromSetup([
      { id: 21006 }, // Kodai wand
      { id: 26243 }, // Virtus robe top
      { id: 12817 }, // Elysian spirit shield
      { id: 12926 }, // Toxic blowpipe (loaded; off-weapon, outside the zig-zag)
      { id: 31106 }, // Confliction gauntlets
      { id: 26245 }, // Virtus robe bottom
      ...INFERNO_WIKI_SUPPLIES,
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: { id: 33595 },
      runePouch: INFERNO_DIVINE_RUNE_POUCH,
      blowpipe: { id: 11230 }, // Dragon dart
      selectedSpell: 'Ice Barrage',
      spellbook: 'ancient',
    },
  },
  bowfa: {
    // Wiki #Inventory_Setups, Bow of faerdhinen inventory.
    name: 'Bowfa',
    equipment: {
      head: 23971, // Crystal helm
      cape: 22109, // Ava's assembler
      amulet: 19547, // Necklace of anguish
      weapon: 25865, // Bow of faerdhinen (two-handed, so no shield)
      body: 23975, // Crystal body
      legs: 23979, // Crystal legs
      hands: 7462, // Barrows gloves
      boots: 22954, // Devout boots
      ring: 26764,
    },
    inventory: parseInventoryFromSetup([
      { id: 27624 }, // Ancient sceptre
      { id: 4712 }, // Ahrim's robetop
      { id: 23991 }, // Crystal shield
      { id: 12926 }, // Toxic blowpipe (loaded; off-weapon, outside the zig-zag)
      { id: 12002 }, // Occult necklace
      { id: 4714 }, // Ahrim's robeskirt
      ...INFERNO_WIKI_SUPPLIES,
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      // Ava's assembler is not a quiver, but nothing here needs a second ammo type: the Bow
      // of faerdhinen consumes no ammo and the blowpipe carries its own darts.
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: INFERNO_DIVINE_RUNE_POUCH,
      blowpipe: { id: 11230 }, // Dragon dart
      selectedSpell: 'Ice Barrage',
      spellbook: 'ancient',
    },
  },
  atlatl_eclipse: {
    // The wiki has no Inferno atlatl loadout, so this is built from the Eclipse atlatl's own
    // recommended-equipment guidance (https://oldschool.runescape.wiki/w/Eclipse_atlatl):
    //  - Max hit scales off MELEE Strength while accuracy stays Ranged, so best-in-slot ranged
    //    gear is not best here. Against high-Defence targets the page names Amulet of fury,
    //    Barrows gloves and Aranea boots as beating specialized ranged pieces — the Inferno case.
    //  - The full eclipse moon set is worn rather than split, because the set effect (20% chance
    //    of a stacking burn on an atlatl hit) needs all three pieces.
    //  - Ava's assembler, not Dizana's quiver: atlatl darts cannot be stored in the quiver, and
    //    only Ava's devices retrieve them (https://oldschool.runescape.wiki/w/Atlatl_dart).
    // Opens on the one-handed rune crossbow so the Crystal shield is up; the two-handed atlatl
    // and its darts are the paired weapon+ammo swap. The atlatl's special attack is not
    // simulated (its one verification gap); the set never relies on it.
    //
    // The inventory follows the wiki Bowfa inventory: the same magic switch slots, blowpipe and
    // supplies, with a Super combat potion in place of one Bastion potion, and one brew and one
    // restore dropped for the atlatl, its darts and the free slot.
    name: 'Atlatl / RCB (Eclipse)',
    equipment: {
      head: 29035, // Eclipse moon helm
      cape: 22109, // Ava's assembler
      amulet: 6585, // Amulet of fury
      weapon: 9185, // Rune crossbow
      body: 29031, // Eclipse moon chestplate
      shield: 23991, // Crystal shield
      legs: 29033, // Eclipse moon tassets
      hands: 7462, // Barrows gloves
      boots: 29806, // Aranea boots
      ring: 26764, // Ring of the gods (i)
    },
    inventory: parseInventoryFromSetup([
      // Rows 1-2: the magic switch (slots 1, 5, 2, 6), then the atlatl (3) with the one free slot
      // directly under it (7) and its darts at the next stop (4). The one-handed wand keeps the
      // shield on; the atlatl drops it into slot 7, so swapping back is the crossbow in slot 3, then
      // the shield below it, then the bolts. The blowpipe in column 4 drops the shield there too.
      { id: 6914 }, // Master wand
      { id: 4712 }, // Ahrim's robetop
      { id: 29000 }, // Eclipse atlatl (two-handed)
      { id: 28991 }, // Atlatl dart — paired ammo swap, no quiver worn
      { id: 12002 }, // Occult necklace
      { id: 4714 }, // Ahrim's robeskirt
      null, // Free: the Crystal shield lands here, under the atlatl, when a two-hander is wielded
      { id: 12926 }, // Toxic blowpipe (loaded, two-handed; off-weapon, outside the zig-zag)
      // Super combat, NOT a plain Strength potion: this set's max hit scales off melee
      // Strength (see the header), and Super combat is the only Strength boost itemEffects
      // implements — a Strength/Super strength id would sit in the inventory doing nothing.
      { id: 12695 }, // Super combat potion(4)
      { id: 22461 }, // Bastion potion(4)
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 12625 }, // Stamina potion(4)
      // Brews in columns 1-2, restores in columns 3-4; the last brew and restore share row 7.
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 12791 }, // Rune pouch (bottom-right utility slot)
    ]),
    supplies: {
      // One ammo slot only. The crossbow's bolts are worn because the set opens on it; the
      // atlatl's darts ride in the inventory and are equipped alongside the atlatl.
      equippedAmmo: { id: 9242 }, // Ruby bolts (e)
      quiverAmmo: null,
      runePouch: INFERNO_BURST_RUNE_POUCH,
      blowpipe: { id: 11230 }, // Dragon dart
      selectedSpell: 'Ice Burst',
      spellbook: 'ancient',
    },
  },
  budget_rcb: {
    // Bottom column of the wiki's First cape table (blessed dragonhide + Bloodbark, Master
    // wand, Crystal shield, Barrows gloves) with the crossbow dropped from Dragon to Rune.
    // A Rune crossbow tops out at RUNITE bolts, so this set fires Ruby/Diamond bolts (e) and
    // NOT the ruby/diamond dragon bolts (e) the wiki lists for the dragon-bolt crossbows
    // (https://oldschool.runescape.wiki/w/Rune_crossbow).
    //
    // Ava's assembler replaces the wiki's cape3/cape4 (Max cape, Ranging cape (t)) because both
    // of those want 99s while the assembler wants 70 Ranged and retrieves ammo. Ice Burst
    // replaces Ice Barrage: 70 Magic instead of 94 fits the rest of this set.
    //
    // That table has no inventory, so this follows the wiki Bowfa inventory: the same magic
    // switch slots, blowpipe and supplies, plus the Diamond bolts (e) swap, with one Bastion
    // potion dropped for the free slot.
    name: 'Budget (Rune xbow)',
    equipment: {
      head: 4753, // Verac's helm
      cape: 22109, // Ava's assembler
      amulet: 6585, // Amulet of fury
      weapon: 9185, // Rune crossbow
      body: 12492, // Ancient d'hide body (wiki: Blessed dragonhide body)
      shield: 23991, // Crystal shield
      legs: 12494, // Ancient chaps (wiki: Blessed dragonhide chaps)
      hands: 7462, // Barrows gloves
      boots: 19921, // Ancient d'hide boots (wiki: Blessed d'hide boots)
      ring: 26764, // Ring of the gods (i)
    },
    inventory: parseInventoryFromSetup([
      // Rows 1-2: the magic switch (slots 1, 5, 2, 6), then the bolt swap at the next stop (3). The
      // one-handed wand keeps the shield on; only the two-handed blowpipe, the off-weapon in column 4,
      // drops it, so the one free slot is directly under the blowpipe (8).
      { id: 6914 }, // Master wand
      { id: 25404 }, // Bloodbark body
      { id: 9243 }, // Diamond bolts (e) — manual ammo swap, no quiver worn
      { id: 12926 }, // Toxic blowpipe (loaded, two-handed; off-weapon, outside the zig-zag)
      { id: 12002 }, // Occult necklace
      { id: 25416 }, // Bloodbark legs
      { id: 22461 }, // Bastion potion(4)
      null, // Free: the Crystal shield lands here, under the blowpipe, when the blowpipe is wielded
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 12625 }, // Stamina potion(4)
      // Brews in columns 1-2, restores in columns 3-4; the first restore starts at slot 12.
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 12791 }, // Rune pouch (bottom-right utility slot)
    ]),
    supplies: {
      equippedAmmo: { id: 9242 }, // Ruby bolts (e)
      quiverAmmo: null,
      runePouch: INFERNO_BURST_RUNE_POUCH,
      blowpipe: { id: 11230 }, // Dragon dart
      selectedSpell: 'Ice Burst',
      spellbook: 'ancient',
    },
  },
  mage_tank: {
    // Wiki Mage tank inventory: https://oldschool.runescape.wiki/w/Inferno/Strategies#Inventory_Setups
    // Retrieved 2026-11-07. Starts in Shadow/Ancestral with the tank gear as switches, so the ward
    // the wiki wears is carried, and one of the wiki's "2-3" Prayer regeneration potions makes room.
    // The Eldritch Nightmare staff autocasts the barrages; its Invocate special is not simulated.
    name: 'Mage Tank',
    equipment: {
      head: 21018, // Ancestral hat
      cape: 21791, // Imbued saradomin cape
      amulet: 12002, // Occult necklace
      weapon: 27275, // Tumeken's shadow (charged, two-handed)
      body: 21021, // Ancestral robe top
      legs: 21024, // Ancestral robe bottom
      hands: 31106, // Confliction gauntlets
      boots: 31097, // Avernic treads (max)
      ring: 28313, // Magus ring
    },
    inventory: parseInventoryFromSetup([
      // Rows 1-2: the tank switch in zig-zag order (slots 1, 5, 2, 6, 3): weapon first, then the
      // biggest defensive gain, with the ward last. Swapping back, re-wielding the two-handed
      // Shadow drops the ward into its old slot 3, the last stop, so the return clicks end before
      // it; with the ward mid-cluster, the return would re-equip it and take the Shadow off.
      // The worn Shadow drops no off-hand on loading, so no slot is kept free.
      { id: 31113 }, // Eye of Ayak (charged)
      { id: 4759 }, // Verac's plateskirt
      { id: 27251 }, // Elidinis' ward (f)
      { id: 24425 }, // Eldritch Nightmare staff (one-handed barrage autocast; off-weapon, outside the zig-zag)
      { id: 11832 }, // Bandos chestplate
      { id: 22326 }, // Justiciar faceguard
      // Supplies: ten restores need columns 3-4 from row 2; the boosts take columns 1-2 above
      // the brews.
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 31638 }, // Extended stamina potion(4)
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 30125 }, // Prayer regeneration potion(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 27641 }, // Saturated heart (utility, before the pouch)
      { id: 27281 }, // Divine rune pouch (bottom-right utility slot)
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: INFERNO_DIVINE_RUNE_POUCH,
      blowpipe: null,
      selectedSpell: 'Ice Barrage', // Eldritch Nightmare staff autocast; Shadow and Ayak use their own spells
      spellbook: 'ancient',
    },
  },
  // Community replicas. Each set below copies one community player's Inferno screenshots slot for slot:
  // the worn gear, the 28 inventory slots in the screenshot's row-major order, and the rune
  // pouch. They are therefore exempt from the house layout rules in
  // docs/design/loadout-presets.md. Every worn item was checked against the screenshot's
  // "Equip Your Character" totals. The 2025 sets matched every bonus exactly on the simulator's
  // stats; the 2023 set differs only where items have been rebalanced since (noted per set).
  //
  // Preset policy choices that deviate from the screenshots, marked "preset policy" where they appear:
  //  - Extended stamina potion(4) replaces Stamina potion(4) in all four sets.
  //  - Seeking dragon arrows replace Dragon arrows (2025 quiver, First cape: Tbow ammo slot).
  //  - Avernic treads (max) replace the Echo and Aranea boots in the 2025 sets, so their bonuses
  //    differ from the screenshot totals.
  //  - The 2025 Ancients pouches hold Water in place of Air (see SPEEDRUN_ANCIENTS_RUNE_POUCH).
  //  - S65 carries an Elysian spirit shield for its Kodai switch in place of the chinchompas.
  //
  // Substitutions shared by these sets, each made because the shown item is (or was) not modeled:
  //  - The Twisted bow is worn in place of the Black chinchompa, which was unmodeled when these
  //    sets were built; the chinchompas are simulated now, and the layout is kept. They take the
  //    bow's inventory slot (S45; S65 carries an Elysian spirit shield there instead). The Twisted
  //    buckler worn beside them cannot stay on with the two-handed bow, and the inventory is
  //    full, so it is left out.
  //  - Sanguine scythe of vitur -> Scythe of Vitur (the sanguine recolor's swing sound is
  //    unverified). Dragon claws (cr) -> Dragon claws.
  //  - Divine bastion potion(4) and Ranging potion(4) are absent from the simulator catalog,
  //    so both become Bastion potion(4).
  //  - Tzkal slayer helmet (i) and Ring of the gods (i): the screenshots cannot tell the
  //    imbue variants apart, so the ids the wiki sets above use are kept.
  //
  // Read from the 2025 screenshots: the pink potions are Sanfew serum(4) (their salmon color
  // fits Sanfew, not the magenta Super restore). The potion under a magenta RuneLite tag is read
  // as Prayer regeneration potion(4) (best color fit). The tan potion is a plain Stamina
  // potion(4), swapped for Extended stamina as preset policy.
  s65_ancients: {
    // Source: community speedrun setup, 2025-04-09, "Setup 1 (s65 Ancients)", https://i.imgur.com/bHjuk8A.png.
    name: 'S65 Ancients',
    section: 'Speedrun',
    equipment: {
      head: 25912, // Tzkal slayer helmet (i)
      cape: 28902, // Dizana's max cape (its quiver holds the arrows)
      amulet: 22249, // Necklace of anguish (or)
      weapon: 20997, // Twisted bow — stands in for the worn Black chinchompa (see the group note)
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max) (preset policy; shown: Echo boots)
      ring: 26764, // Ring of the gods (i)
    },
    inventory: parseInventoryFromSetup([
      { id: 21006 }, // Kodai wand
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 27281 }, // Divine rune pouch
      { id: 30439 }, // Echo virtus robe top
      { id: 28688 }, // Blazing blowpipe
      // Preset policy: the Kodai switch's shield takes the Tbow's slot. The screenshot's buckler
      // drops with the two-handed bow, and the chinchompas are left out of this set.
      { id: 12817 }, // Elysian spirit shield
      { id: 10925 }, // Sanfew serum(4)
      { id: 22325 }, // Scythe of Vitur (shown: Sanguine scythe of vitur)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 22981 }, // Ferocious gloves
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 12695 }, // Super combat potion(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 22461 }, // Bastion potion(4) (shown: Ranging potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 10925 }, // Sanfew serum(4)
      { id: 31638 }, // Extended stamina potion(4) (preset policy; shown: Stamina potion(4))
      { id: 30125 }, // Prayer regeneration potion(4) (tagged; see the group note)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
    ]),
    supplies: {
      ...SPEEDRUN_2025_SUPPLIES,
      runePouch: SPEEDRUN_ANCIENTS_RUNE_POUCH,
      selectedSpell: 'Ice Barrage', // Kodai switch; the wand supplies the water runes
      spellbook: 'ancient',
    },
  },
  s50_ancients: {
    // Source: community speedrun setup, 2025-04-09, "Setup 2 (s50 Ancients)", https://i.imgur.com/xy4aFqB.png. Worn as shown:
    // the Kodai and the Twisted buckler, with the 3.0s weapon speed of an autocast barrage.
    name: 'S50 Ancients',
    section: 'Speedrun',
    equipment: {
      head: 25912, // Tzkal slayer helmet (i)
      cape: 28902, // Dizana's max cape (its quiver holds the arrows)
      amulet: 22249, // Necklace of anguish (or)
      weapon: 21006, // Kodai wand
      body: 27238, // Masori body (f)
      shield: 21000, // Twisted buckler
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max) (preset policy; shown: Aranea boots)
      ring: 26764, // Ring of the gods (i)
    },
    inventory: parseInventoryFromSetup([
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 27281 }, // Divine rune pouch
      { id: 28688 }, // Blazing blowpipe
      { id: 20997 }, // Twisted bow
      { id: 11959 }, // Black chinchompa
      { id: 10925 }, // Sanfew serum(4)
      { id: 22325 }, // Scythe of Vitur (shown: Sanguine scythe of vitur)
      { id: 22981 }, // Ferocious gloves
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 24780 }, // Amulet of blood fury
      { id: 21285 }, // Infernal max cape
      { id: 6685 }, // Saradomin brew(4)
      { id: 22461 }, // Bastion potion(4) (shown: Ranging potion(4))
      { id: 12695 }, // Super combat potion(4)
      { id: 12695 }, // Super combat potion(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 10925 }, // Sanfew serum(4)
      { id: 31638 }, // Extended stamina potion(4) (preset policy; shown: Stamina potion(4))
      { id: 30125 }, // Prayer regeneration potion(4) (tagged; see the group note)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
    ]),
    supplies: {
      ...SPEEDRUN_2025_SUPPLIES,
      runePouch: SPEEDRUN_ANCIENTS_RUNE_POUCH,
      selectedSpell: 'Ice Barrage',
      spellbook: 'ancient',
    },
  },
  s45_arceuus: {
    // Source: community speedrun setup, 2025-04-09, "Setup 3 (s45 Arceuus)", https://i.imgur.com/jphWR61.png. No magic weapon:
    // thralls come from the Book of the Dead, and the 934k loose Soul runes cover Death Charge
    // and Mark of Darkness with the pouch's blood, death and cosmic. Nothing is autocast, so no
    // spell is preselected. The thrall spells themselves are not simulated.
    name: 'S45 Arceuus',
    section: 'Speedrun',
    equipment: {
      head: 25912, // Tzkal slayer helmet (i)
      cape: 28902, // Dizana's max cape (its quiver holds the arrows)
      amulet: 22249, // Necklace of anguish (or)
      weapon: 20997, // Twisted bow — stands in for the worn Black chinchompa (see the group note)
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max) (preset policy; shown: Aranea boots)
      ring: 28310, // Venator ring
    },
    inventory: parseInventoryFromSetup([
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 27281 }, // Divine rune pouch
      { id: 28688 }, // Blazing blowpipe
      { id: 11959 }, // Black chinchompa — the worn weapon in the screenshot (Tbow's slot)
      { id: 25818 }, // Book of the dead
      { id: RUNE.soul }, // Soul rune
      { id: 22325 }, // Scythe of Vitur (shown: Sanguine scythe of vitur)
      { id: 24780 }, // Amulet of blood fury
      { id: 28256 }, // Sanguine torva platebody
      { id: 10925 }, // Sanfew serum(4)
      { id: 13652 }, // Dragon claws (shown: Dragon claws (cr))
      { id: 22981 }, // Ferocious gloves
      { id: 28258 }, // Sanguine torva platelegs
      { id: 10925 }, // Sanfew serum(4)
      { id: 23685 }, // Divine super combat potion(4)
      { id: 23685 }, // Divine super combat potion(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 22461 }, // Bastion potion(4) (shown: Divine bastion potion(4))
      { id: 10925 }, // Sanfew serum(4)
      { id: 10925 }, // Sanfew serum(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 31638 }, // Extended stamina potion(4) (preset policy; shown: Stamina potion(4))
      { id: 30125 }, // Prayer regeneration potion(4) (tagged; see the group note)
    ]),
    supplies: {
      ...SPEEDRUN_2025_SUPPLIES,
      runePouch: {
        kind: 'divine',
        // Smoke chosen over Dust and Mud from the gray cloud glyph.
        slots: [{ id: RUNE.blood }, { id: RUNE.death }, { id: COMBINATION_RUNE.smoke }, { id: RUNE.cosmic }],
      },
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  // The 2023 set comes from a community first-cape guide and is worn as shown, starting on the
  // Kodai. Its pouch holds Ice Barrage and Blood Barrage runes, which puts it on Ancients.
  // Its 2023 panel shows more Magic damage than these items give now: Occult necklace was
  // 10% then and is 5% now.
  first_cape_tbow: {
    // Source: community first-cape guide, 2023-06-15, "Tbow setup", https://imgur.com/fxhos5k. Every
    // bonus matches except Magic damage: 25% then, 20% now. The panel's +72 ranged strength
    // counted the screenshot's Dragon arrows even with the Kodai worn, as the 2023 panel did.
    name: 'First cape: Tbow',
    section: 'Speedrun',
    equipment: {
      head: 27235, // Masori mask (f)
      cape: 27363, // Masori assembler max cape
      amulet: 19720, // Occult necklace (or)
      weapon: 21006, // Kodai wand
      body: 27238, // Masori body (f)
      shield: 12817, // Elysian spirit shield
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 22954, // Devout boots
      ring: 26764, // Ring of the gods (i)
    },
    inventory: parseInventoryFromSetup([
      { id: 12926 }, // Toxic blowpipe
      { id: 24666 }, // Twisted ancestral robe top
      { id: 20997 }, // Twisted bow
      { id: 27281 }, // Divine rune pouch
      { id: 22249 }, // Necklace of anguish (or)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 22461 }, // Bastion potion(4)
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      { id: 31638 }, // Extended stamina potion(4) (preset policy; shown: Stamina potion(4))
      { id: 22461 }, // Bastion potion(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
    ]),
    supplies: {
      equippedAmmo: { id: 33595 }, // Seeking dragon arrow (preset policy; shown: 131k Dragon arrows)
      quiverAmmo: null,
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.death }, { id: RUNE.water }, { id: RUNE.blood }, { id: RUNE.soul }],
      },
      blowpipe: { id: 11230 }, // Dragon dart (assumed; not visible)
      selectedSpell: 'Ice Barrage',
      spellbook: 'ancient',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

/**
 * Zulrah. Every set is one of the wiki's own loadouts (https://oldschool.runescape.wiki/w/Zulrah/Strategies,
 * Inventory Setups, read 2026-11-27): its worn gear and every inventory item, laid out by the
 * preset guide's inventory rules (docs/design/loadout-presets.md). The Twisted bow set is the Ranged
 * Only loadout with the Ranged equipment tab's top row. Substitutions, because the catalog lacks the item:
 * - "Cheap food" and sharks: Anglerfish (the wiki's "rest Shark or better");
 * - Zul-andra teleport and Teleport to house tablets (no teleports in the simulator): one more
 *   Anglerfish each. The Zul-andra teleport is read on the way in, so in the two sets whose switch
 *   drops the worn ward its slot is instead the one free slot, directly under the two-handed weapon;
 * - Crystal halberd (not yet verified in the simulator): the Melee tab's next special, Dragon halberd;
 * - Twinflame staff (not yet supported): Staff of the Dead, which the Magic tab lists in the same row
 *   (weapon3, "[fire]"), on the same fire spells.
 * Zulrah "has no melee defence in any form" and "can only be reached with a halberd-type weapon"
 * (Melee); every spot the simulator puts Zulrah is within the halberd's two tiles of the island.
 */
const ANGLERFISH = { id: 13441 };
const KARAMBWAN = { id: 3144 };
const PRAYER_POTION = { id: 2434 }; // The wiki's "Cheap prayer"
const EXTENDED_ANTI_VENOM = { id: 29824 };
// No switch: boosts first, the blowpipe off-weapon in column 4, prayer potions in columns 3-4, food
// below with each karambwan under an Anglerfish, utilities bottom-right.
const ZULRAH_RANGED_ONLY_INVENTORY = parseInventoryFromSetup([
  { id: 23733 }, // Divine ranging potion(4)
  EXTENDED_ANTI_VENOM,
  PRAYER_POTION,
  { id: 12926 }, // Toxic blowpipe
  ANGLERFISH,
  ANGLERFISH,
  PRAYER_POTION,
  PRAYER_POTION,
  ...Array.from({ length: 12 }, () => ANGLERFISH), // Slots 9-20: "Cheap food"
  KARAMBWAN,
  KARAMBWAN,
  ANGLERFISH,
  ANGLERFISH, // In place of the Zul-andra teleport
  { id: 2552 }, // Ring of dueling(8)
  { id: RUNE.death }, // Death rune
  { id: 25818 }, // Book of the Dead
  { id: 27281 }, // Divine rune pouch
]);
const ZULRAH_RANGED_ONLY_SUPPLIES = {
  equippedAmmo: { id: 22947 }, // Rada's blessing 4
  quiverAmmo: null,
  runePouch: {
    kind: 'divine',
    slots: [{ id: RUNE.fire }, { id: RUNE.blood }, { id: RUNE.cosmic }, { id: RUNE.soul }],
  },
  blowpipe: { id: 11230 }, // Dragon dart (assumed; the loadout does not show the darts)
  selectedSpell: null,
  spellbook: 'arceuus',
} as const satisfies CombatSupplies;

const ZULRAH_PRESETS: Record<string, EncounterPreset> = {
  max_noxious: {
    // Loadout "Zulrah (melee)" (Melee Only). Ring of suffering (ri) worn and the Bellator ring carried:
    // the Melee tab's ring1 lists them together, the suffering ring "as swap when snakelings spawn".
    name: 'Max (Noxious Halberd)',
    equipment: {
      head: 30750, // Oathplate helm
      cape: 21295, // Infernal cape
      amulet: 29801, // Amulet of rancour
      weapon: 29796, // Noxious halberd (two-handed; its special and venom passive are not simulated)
      body: 30753, // Oathplate chest
      legs: 30756, // Oathplate legs
      hands: 22981, // Ferocious gloves
      boots: 31097, // Avernic treads (max)
      ring: 20657, // Ring of suffering (ri)
    },
    // No switch: the special and the ring swap beside it, boosts, prayer potions in columns 3-4 (the
    // odd one a row early), food with each karambwan under an Anglerfish, utilities bottom-right.
    inventory: parseInventoryFromSetup([
      { id: 3204 }, // Dragon halberd (the loadout's Crystal halberd is not yet verified here)
      { id: 28316 }, // Bellator ring (swapped with the worn Ring of suffering)
      { id: 23685 }, // Divine super combat potion(4)
      EXTENDED_ANTI_VENOM,
      ANGLERFISH,
      ANGLERFISH,
      ANGLERFISH,
      PRAYER_POTION,
      ANGLERFISH,
      ANGLERFISH,
      PRAYER_POTION,
      PRAYER_POTION,
      ...Array.from({ length: 8 }, () => ANGLERFISH), // Slots 13-20: "Cheap food"
      KARAMBWAN,
      KARAMBWAN,
      ANGLERFISH,
      ANGLERFISH,
      ANGLERFISH, // In place of the Teleport to house tablet
      ANGLERFISH, // In place of the Zul-andra teleport
      { id: 25818 }, // Book of the Dead
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH, // The loadout's Fire, Blood, Aether, Death
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  max_hybrid: {
    // Loadout "Zulrah (max hybrid)" (Max Magic & Ranged): Eye of Ayak worn, Twisted bow switch.
    name: 'Max Hybrid (Eye of Ayak / Twisted Bow)',
    equipment: {
      head: 21018, // Ancestral hat
      cape: 21791, // Imbued saradomin cape
      amulet: 12002, // Occult necklace
      weapon: 31113, // Eye of Ayak
      body: 21021, // Ancestral robe top
      shield: 27251, // Elidinis' ward (f)
      legs: 21024, // Ancestral robe bottom
      hands: 31106, // Confliction gauntlets
      boots: 31097, // Avernic treads (max)
      ring: 20657, // Ring of suffering (ri)
    },
    // The two-handed Twisted bow drops the worn ward, so the bow takes slot 1 with the one free slot
    // directly under it (5), which the Zul-andra teleport, read on the way in, leaves. The rest of the
    // switch zig-zags on from slot 2 (2, 6, 3, 7, 4, 8) in the loadout's order. Row 3: boosts, the
    // prayer potion and the blowpipe off-weapon in column 4. Food below, each karambwan under an
    // Anglerfish; utilities bottom-right.
    inventory: parseInventoryFromSetup([
      { id: 20997 }, // Twisted bow
      { id: 27238 }, // Masori body (f)
      { id: 33639 }, // Necklace of rupture
      { id: 27235 }, // Masori mask (f)
      null, // Free: the ward lands here, under the bow (the Zul-andra teleport's slot)
      { id: 27241 }, // Masori chaps (f)
      { id: 28951 }, // Dizana's quiver
      { id: 26235 }, // Zaryte vambraces
      { id: 23733 }, // Divine ranging potion(4)
      EXTENDED_ANTI_VENOM,
      PRAYER_POTION,
      { id: 12926 }, // Toxic blowpipe
      ...Array.from({ length: 7 }, () => ANGLERFISH),
      KARAMBWAN,
      KARAMBWAN,
      KARAMBWAN,
      KARAMBWAN,
      { id: 2552 }, // Ring of dueling(8)
      { id: 13136 }, // Desert amulet 4
      { id: 27641 }, // Saturated heart
      { id: 25818 }, // Book of the Dead
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: { id: 33595 }, // Seeking dragon arrow, in Dizana's quiver
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.fire }, { id: RUNE.blood }, { id: RUNE.cosmic }, null],
      },
      blowpipe: { id: 11230 }, // Dragon dart (assumed; the loadout does not show the darts)
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  void_hybrid: {
    // Loadout "Zulrah (hybrid)" (Void Mage and Ranged), on fire spells with a blowpipe switch.
    name: 'Void Hybrid (Staff of the Dead)',
    equipment: {
      head: 11663, // Void mage helm
      cape: 21791, // Imbued saradomin cape
      amulet: 12002, // Occult necklace
      weapon: 11791, // Staff of the dead (the loadout's Twinflame staff is not yet supported)
      body: 13072, // Elite void top
      shield: 11924, // Malediction ward
      legs: 13073, // Elite void robe
      hands: 8842, // Void knight gloves
      boots: 6920, // Infinity boots
      ring: 20657, // Ring of suffering (ri)
    },
    // The two-handed blowpipe drops the worn ward, so the blowpipe takes slot 1 with the one free slot
    // directly under it (5), which the Zul-andra teleport, read on the way in, leaves. The rest of the
    // switch zig-zags on through slots 2, 6 and 3: the Void ranger helm (the set's ranged bonus),
    // anguish and the assembler. Boosts fill the rest of rows 1-2; prayer potions in column 4 from
    // row 3, then columns 3-4; food with each karambwan under an Anglerfish; utilities bottom-right.
    inventory: parseInventoryFromSetup([
      { id: 12926 }, // Toxic blowpipe
      { id: 11664 }, // Void ranger helm
      { id: 22109 }, // Ava's assembler
      { id: 23733 }, // Divine ranging potion(4)
      null, // Free: the ward lands here, under the blowpipe (the Zul-andra teleport's slot)
      { id: 19547 }, // Necklace of anguish
      { id: 27629 }, // Forgotten brew(4)
      EXTENDED_ANTI_VENOM,
      ANGLERFISH,
      ANGLERFISH,
      ANGLERFISH,
      PRAYER_POTION,
      ANGLERFISH,
      ANGLERFISH,
      PRAYER_POTION,
      PRAYER_POTION,
      ...Array.from({ length: 7 }, () => ANGLERFISH), // Slots 17-23: sharks
      KARAMBWAN,
      KARAMBWAN,
      KARAMBWAN,
      { id: 2552 }, // Ring of dueling(8)
      { id: 12791 }, // Rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      // The loadout's Air and Blood, plus Fire, which the Twinflame staff would have supplied.
      runePouch: { kind: 'standard', slots: [{ id: RUNE.air }, { id: RUNE.blood }, { id: RUNE.fire }] },
      blowpipe: { id: 11230 }, // Dragon dart (assumed; the loadout does not show the darts)
      selectedSpell: 'Fire Wave',
      spellbook: 'standard',
    },
  },
  magic_only: {
    // Loadout "Zulrah (magic)" (Magic Only): Tome of fire on fire spells.
    name: 'Magic Only (Staff of the Dead)',
    equipment: {
      head: 4708, // Ahrim's hood
      cape: 21791, // Imbued saradomin cape
      amulet: 12002, // Occult necklace
      weapon: 11791, // Staff of the dead (the loadout's Twinflame staff is not yet supported)
      body: 4712, // Ahrim's robetop
      shield: 20714, // Tome of fire
      legs: 4714, // Ahrim's robeskirt
      hands: 19544, // Tormented bracelet
      boots: 6920, // Infinity boots
      ring: 20657, // Ring of suffering (ri)
    },
    // No switch: the anti-venom first, prayer potions in columns 3-4, then rows of Anglerfish with a row
    // of karambwans under each, utilities bottom-right.
    inventory: parseInventoryFromSetup([
      EXTENDED_ANTI_VENOM,
      KARAMBWAN,
      PRAYER_POTION,
      PRAYER_POTION,
      ...Array.from({ length: 4 }, () => ANGLERFISH), // Row 2: sharks
      ...Array.from({ length: 4 }, () => KARAMBWAN),
      ...Array.from({ length: 4 }, () => ANGLERFISH),
      ...Array.from({ length: 4 }, () => KARAMBWAN),
      ...Array.from({ length: 4 }, () => ANGLERFISH),
      ANGLERFISH, // In place of the Zul-andra teleport
      { id: 2552 }, // Ring of dueling(8)
      { id: 27641 }, // Saturated heart
      { id: 12791 }, // Rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: { kind: 'standard', slots: [{ id: RUNE.air }, { id: RUNE.blood }, null] },
      blowpipe: null,
      selectedSpell: 'Fire Wave', // Air and blood from the pouch, fire from the Tome of fire
      spellbook: 'standard',
    },
  },
  ranged_bowfa: {
    // Loadout "Zulrah (ranged)" (Ranged Only): Bow of Faerdhinen in crystal armor.
    name: 'Ranged Only (Bow of Faerdhinen)',
    equipment: {
      head: 23971, // Crystal helm
      cape: 22109, // Ava's assembler
      amulet: 33639, // Necklace of rupture
      weapon: 25865, // Bow of Faerdhinen
      body: 23975, // Crystal body
      legs: 23979, // Crystal legs
      hands: 7462, // Barrows gloves
      boots: 19933, // Saradomin d'hide boots
      ring: 20657, // Ring of suffering (ri)
    },
    inventory: ZULRAH_RANGED_ONLY_INVENTORY,
    supplies: ZULRAH_RANGED_ONLY_SUPPLIES,
  },
  ranged_tbow: {
    // The Ranged Only loadout's inventory with the Ranged equipment tab's top row: its bullets name
    // "Twisted bow or Bow of Faerdhinen", and weapon1 is the Twisted bow.
    name: 'Ranged Only (Twisted Bow)',
    equipment: {
      head: 27235, // Masori mask (f)
      cape: 28951, // Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 20997, // Twisted bow
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 20657, // Ring of suffering (ri)
    },
    inventory: ZULRAH_RANGED_ONLY_INVENTORY,
    supplies: {
      ...ZULRAH_RANGED_ONLY_SUPPLIES,
      equippedAmmo: { id: 33595 }, // Seeking dragon arrow (ammo1)
      quiverAmmo: { id: 33595 }, // Seeking dragon arrow, in Dizana's quiver
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

/**
 * The Colosseum's two preset sections. The configurer opens the one its start's default set is in
 * (`EncounterDescriptor.defaultPreset`): Waves for a wave 1-11 start, Sol Heredit for a direct Sol
 * start.
 */
export const COLOSSEUM_PRESET_SECTIONS = { waves: 'Waves', sol: 'Sol Heredit' } as const;

/**
 * The Colosseum's default set for each kind of start (`EncounterDescriptor.defaultPreset`): Max
 * (Shadow) for a wave 1-11 start, Max (Scythe), the first preset, for a direct Sol start.
 */
export const COLOSSEUM_DEFAULT_PRESETS = { waves: 'waves_max', sol: 'max' } as const;

export const EQUIPMENT_PRESETS: Record<string, Record<string, EncounterPreset>> = {
  lobby: {
    naked: NO_EQUIPMENT_FALLBACK,
  },
  zulrah: ZULRAH_PRESETS,
  zuk: INFERNO_PRESETS,
  inferno: INFERNO_PRESETS,
  sol_heredit: {
    max: {
      // OSRS Wiki: /w/Fortis_Colosseum/Strategies#Ranged inventory and hands1 row, plus
      // #Melee_only weapon1/special2 rows. The committed melee gear stays worn; ranged gear is
      // moved here as inventory switches.
      name: 'Max (Scythe)',
      section: COLOSSEUM_PRESET_SECTIONS.sol,
      equipment: {
        head: 28254, // Sanguine torva full helm (recolor of Torva full helm)
        cape: 21295, // Infernal cape
        amulet: 29804, // Amulet of rancour (s)
        weapon: 22325, // Scythe of Vitur
        body: 30779, // Radiant oathplate chest (recolor of Oathplate chest)
        legs: 30781, // Radiant oathplate legs (recolor of Oathplate legs)
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 28307, // Ultor ring
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the ranged switch in zig-zag click order (slot 1, 5, 2, 6, 3, 7): bow first, then the
        // biggest-gain pieces. Column 4: the one-way magic switch (slot 4) and the ranged off-weapon (slot
        // 8). Row 3: specials, the Defence-reduction one first as in every Sol set, then the blood fury swap.
        { id: 20997 }, // Twisted bow
        { id: 27238 }, // Masori body (f)
        { id: 28951 }, // Dizana's quiver
        { id: 31113 }, // Eye of Ayak (one-way magic switch)
        { id: 33639 }, // Necklace of rupture
        { id: 27241 }, // Masori chaps (f)
        { id: 26235 }, // Zaryte vambraces
        { id: 27610 }, // Venator bow (off-weapon, outside the zig-zag)
        { id: 21003 }, // Elder maul (Defence-reduction special)
        { id: 13652 }, // Dragon claws
        { id: 11806 }, // Saradomin godsword
        { id: 24780 }, // Amulet of blood fury (melee healing swap)
        { id: 23685 }, // Divine super combat potion(4)
        { id: 22461 }, // Bastion potion(4); Divine bastion potion(4) is absent from the simulator catalog
        // Supplies: restores in columns 3-4 from row 4, brews in columns 1-2 from row 5.
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 27281 }, // Divine rune pouch (bottom-right utility slot)
      ]),
      supplies: {
        equippedAmmo: { id: 33595 }, // Seeking dragon arrow
        quiverAmmo: { id: 33595 }, // Seeking dragon arrow in Dizana's quiver
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    mid: {
      // OSRS Wiki: /w/Fortis_Colosseum/Strategies#Ranged weapon2/head2/body3/legs2/legs3
      // rows plus #Melee_only weapon2/body3/legs3/hands2/feet2 and special2 rows; melee stays worn.
      name: 'Mid (Soulreaper Axe)',
      section: COLOSSEUM_PRESET_SECTIONS.sol,
      equipment: {
        head: 24271, // Neitiznot faceguard
        cape: 21295, // Infernal cape
        amulet: 24780, // Amulet of blood fury
        weapon: 28338, // Soulreaper axe
        body: 11832, // Bandos chestplate
        legs: 11834, // Bandos tassets
        hands: 7462, // Barrows gloves
        boots: 13239, // Primordial boots
        ring: 28307, // Ultor ring (wiki ring1)
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the ranged switch in zig-zag click order (slot 1, 5, 2, 6, 3): bow first, then the
        // biggest-gain pieces. Column 4: the one-way magic switch (slot 4) and the ranged off-weapon (slot
        // 8). The specials start in slot 7, the one slot the five-piece switch leaves, and run into row 3.
        { id: 25865 }, // Bow of Faerdhinen
        { id: 23979 }, // Crystal legs
        { id: 23971 }, // Crystal helm
        { id: 31113 }, // Eye of Ayak (one-way magic switch)
        { id: 23975 }, // Crystal body
        { id: 19547 }, // Necklace of anguish
        { id: 13576 }, // Dragon warhammer (Sol opening special)
        { id: 12926 }, // Toxic blowpipe (off-weapon, outside the zig-zag)
        { id: 13652 }, // Dragon claws
        { id: 11806 }, // Saradomin godsword
        { id: 23685 }, // Divine super combat potion(4)
        { id: 12695 }, // Super combat potion(4)
        // Supplies: brews in columns 1-2, restores in columns 3-4; the odd pair shares row 7.
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 27281 }, // Divine rune pouch (bottom-right utility slot)
      ]),
      supplies: {
        equippedAmmo: { id: 22947 }, // Rada's blessing 4 for the Toxic blowpipe
        quiverAmmo: null,
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: { id: 11230 }, // Dragon dart
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    budget: {
      // OSRS Wiki: /w/Fortis_Colosseum/Strategies#Budget — weapon1, hands1, feet3, ring1,
      // plus Melee-only weapon3, legs4, and special2 rows for the Sol-only setup.
      name: 'Budget (Tentacle)',
      section: COLOSSEUM_PRESET_SECTIONS.sol,
      equipment: {
        head: 12931, // Serpentine helm
        cape: 21295, // Infernal cape
        amulet: 24780, // Amulet of blood fury
        weapon: 12006, // Abyssal tentacle
        shield: 12954, // Dragon defender
        body: 10551, // Fighter torso
        legs: 29025, // Blood Moon tassets
        hands: 7462, // Barrows gloves
        boots: 11840, // Dragon boots (Budget feet3; echo boots are rarely run)
        ring: 11773, // Berserker ring (i)
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the ranged switch. The two-handed bow drops the Dragon defender, so the bow takes slot 1
        // with the one free slot directly under it (5), and the biggest-gain pieces zig-zag on from slot 2
        // (2, 6, 3, 7). Swapping back is the tentacle in slot 1, the defender below it, then the armour.
        // Column 4: the one-way magic switch (slot 4) and the ranged off-weapon (slot 8). Row 3: specials.
        { id: 25865 }, // Bow of Faerdhinen
        { id: 23975 }, // Crystal body
        { id: 19547 }, // Necklace of anguish
        { id: 12899 }, // Trident of the Swamp (one-handed, one-way magic switch)
        null, // Free: the Dragon defender lands here, under the bow, when the Bow of Faerdhinen is equipped
        { id: 23979 }, // Crystal legs
        { id: 23971 }, // Crystal helm
        { id: 12926 }, // Toxic blowpipe (off-weapon, outside the zig-zag)
        { id: 13576 }, // Dragon warhammer (Sol opening special)
        { id: 26219 }, // Osmumten's fang
        { id: 13652 }, // Dragon claws
        { id: 11806 }, // Saradomin godsword
        { id: 12695 }, // Super combat potion(4)
        { id: 2444 }, // Ranging potion(4)
        // Supplies: restores in columns 3-4 from row 4, brews in columns 1-2 from row 5.
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 27281 }, // Divine rune pouch (bottom-right utility slot)
      ]),
      supplies: {
        equippedAmmo: { id: 22947 }, // Rada's blessing 4 for the Toxic blowpipe
        quiverAmmo: null,
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: { id: 11230 }, // Dragon dart
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    ironman: {
      // Midgame ironman before abyssal demons (85 Slayer). /w/Zombie_axe: "particularly useful for
      // midgame ironman players who do not have level 85 Slayer to kill abyssal demons". The rest
      // follows /w/Fortis_Colosseum/Strategies rows an ironman reaches first: Fire cape (cape2),
      // Amulet of glory (torture needs 98 Crafting for its zenyte amulet and fury 90 for onyx; glory
      // needs 80, or comes charged from drops), Trident of the Swamp
      // ("easiest to obtain for Ironmen"), Burning claws (special2), Dragon boots (Budget feet3).
      name: 'Ironman (Zombie Axe)',
      section: COLOSSEUM_PRESET_SECTIONS.sol,
      equipment: {
        head: 12931, // Serpentine helm
        cape: 6570, // Fire cape
        amulet: 1712, // Amulet of glory(4)
        weapon: 28810, // Zombie axe
        shield: 12954, // Dragon defender
        body: 10551, // Fighter torso
        legs: 29025, // Blood Moon tassets
        hands: 7462, // Barrows gloves
        boots: 11840, // Dragon boots (Budget feet3; echo boots are rarely run)
        ring: 11773, // Berserker ring (i)
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the ranged switch. The two-handed bow drops the Dragon defender, so the bow takes slot 1
        // with the one free slot directly under it (5), and the biggest-gain pieces zig-zag on from slot 2
        // (2, 6, 3). The worn Amulet of glory stays on for every style (no zenyte anguish at this tier).
        // Column 4: the one-way magic switch (slot 4) and the ranged off-weapon (slot 8). The specials
        // start in slot 7, the one slot left in rows 1-2, and run into row 3; the boosts follow.
        { id: 25865 }, // Bow of Faerdhinen
        { id: 23975 }, // Crystal body
        { id: 23971 }, // Crystal helm
        { id: 12899 }, // Trident of the Swamp (one-handed, one-way magic switch)
        null, // Free: the Dragon defender lands here, under the bow, when the Bow of Faerdhinen is equipped
        { id: 23979 }, // Crystal legs
        { id: 13576 }, // Dragon warhammer (Sol opening special)
        { id: 12926 }, // Toxic blowpipe (off-weapon, outside the zig-zag)
        { id: 29577 }, // Burning claws
        { id: 11806 }, // Saradomin godsword
        { id: 23685 }, // Divine super combat potion(4)
        { id: 12695 }, // Super combat potion(4)
        { id: 12695 }, // Super combat potion(4)
        // Supplies: brews in columns 1-2 (from slot 14), restores in columns 3-4.
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 12791 }, // Rune pouch (bottom-right utility slot)
      ]),
      supplies: {
        equippedAmmo: { id: 22945 }, // Rada's blessing 3 (hard Kourend diary) for the Toxic blowpipe
        quiverAmmo: null,
        // A standard pouch has three slots; plain Death Charge runes, no aether, for the ironman set.
        runePouch: { kind: 'standard', slots: [{ id: RUNE.blood }, { id: RUNE.soul }, { id: RUNE.death }] },
        blowpipe: { id: 11230 }, // Dragon dart
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    waves_max: {
      // Maintainer setup: the maintainers' own RuneLite Inventory Setups export for a full Colosseum
      // run, kept slot for slot like a community replica (docs/design/loadout-presets.md), so it is
      // exempt from the inventory layout rules. Pinned to the export in solHereditPlayerPresets.test.ts.
      // As requested, Sanfew serums replace the heart and both anglerfish in place.
      // The export's stack counts (100,000 arrows and each rune) are dropped: supplies never deplete.
      name: 'Max (Shadow)',
      section: COLOSSEUM_PRESET_SECTIONS.waves,
      equipment: {
        head: 21018, // Ancestral hat
        cape: 28955, // Blessed Dizana's quiver
        amulet: 12002, // Occult necklace
        weapon: 27275, // Tumeken's shadow
        body: 27238, // Masori body (f)
        legs: 27241, // Masori chaps (f)
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 28310, // Venator ring
      },
      inventory: parseInventoryFromSetup([
        { id: 22324 }, // Ghrazi rapier
        { id: 28307 }, // Ultor ring
        { id: 30779 }, // Radiant oathplate chest
        { id: 21295 }, // Infernal cape
        { id: 29804 }, // Amulet of rancour (s)
        { id: 22981 }, // Ferocious gloves
        { id: 30781 }, // Radiant oathplate legs
        { id: 28254 }, // Sanguine torva full helm
        { id: 27610 }, // Venator bow
        { id: 26235 }, // Zaryte vambraces
        { id: 24780 }, // Amulet of blood fury
        { id: 25736 }, // Holy Scythe of Vitur
        { id: 33639 }, // Necklace of rupture
        { id: 27235 }, // Masori mask (f)
        { id: 13652 }, // Dragon claws
        { id: 20997 }, // Twisted bow
        { id: 6685 }, // Saradomin brew(4)
        { id: 25818 }, // Book of the Dead
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 30875 }, // Surge potion(4)
        { id: 23733 }, // Divine ranging potion(4)
        { id: 21003 }, // Elder maul
        { id: 23685 }, // Divine super combat potion(4)
        { id: 12695 }, // Super combat potion(4)
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: {
        equippedAmmo: { id: 33595 }, // Seeking dragon arrow
        quiverAmmo: null, // The export's quiver is empty.
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH, // The export's pouch: death, fire, blood, aether.
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  // OSRS Wiki: /w/Yama/Strategies, Phase 3 equipment and Inventory setups sections (the contract sets
  // below follow its Contracts section). The wiki inventories' Teleport to house tablet is not
  // simulated, so its slot holds one more of the set's main food; the wiki fills spare slots with food.
  yama_p3: {
    'max-mage': {
      name: 'Max Mage',
      equipment: {
        head: 21018, // Ancestral hat
        cape: 21791, // Imbued saradomin cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 21021, // Ancestral robe top
        shield: 27251, // Elidinis' ward (f)
        legs: 21024, // Ancestral robe bottom
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 28313, // Magus ring
      },
      inventory: parseInventoryFromSetup([
        // Slot 1: the two-handed Tumeken's shadow switch, with the one free slot directly under it (5),
        // where the Elidinis' ward drops for it or the special. The special takes the next stop, slot 2.
        // Restores in columns 3-4, anglerfish in columns 1-2 and every slot left over.
        { id: 27275 }, // Tumeken's shadow
        { id: 11806 }, // Saradomin godsword
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        null, // Free: the Elidinis' ward lands here when a two-handed weapon is equipped
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    melee: {
      name: 'Melee',
      equipment: {
        head: 28254, // Sanguine torva full helm
        cape: 21295, // Infernal cape
        amulet: 29804, // Amulet of rancour
        weapon: 29589, // Emberlight
        body: 30779, // Radiant oathplate chest
        shield: 22322, // Avernic defender
        legs: 30781, // Radiant oathplate legs
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 28307, // Ultor ring
      },
      inventory: parseInventoryFromSetup([
        // Slots 1, 5, 2: the magic switch in zig-zag order; the one-handed staff keeps the defender on.
        // The two-handed specials continue the zig-zag, the Defence-reducing Elder maul first. Its turn
        // falls on slot 6, a lower-row slot, so it takes the top of the next column (3) with the one free
        // slot directly under it (7), where the Avernic defender drops for any of them. The claws fill
        // the skipped slot 6, the godsword takes slot 4 and the boost slot 8. Supplies fill rows 3-7:
        // restores in columns 3-4, anglerfish in columns 1-2 and every slot left over.
        { id: 29594 }, // Purging staff
        { id: 31106 }, // Confliction gauntlets
        { id: 21003 }, // Elder maul
        { id: 11806 }, // Saradomin godsword
        { id: 12002 }, // Occult necklace
        { id: 29577 }, // Burning claws
        null, // Free: the Avernic defender lands here, under the Elder maul, when a two-handed weapon is equipped
        { id: 23685 }, // Divine super combat potion(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 10925 }, // Sanfew serum(4)
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    hybrid: {
      name: 'Melee and Mage',
      equipment: {
        head: 28254, // Sanguine torva full helm
        cape: 21295, // Infernal cape
        amulet: 29804, // Amulet of rancour
        weapon: 29589, // Emberlight
        body: 30779, // Radiant oathplate chest
        shield: 22322, // Avernic defender
        legs: 30781, // Radiant oathplate legs
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 28307, // Ultor ring
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the eight-piece magic switch in zig-zag order (1, 5, 2, 6, 3, 7, 4, 8); the one-handed
        // staff keeps the defender on. The two-handed specials continue the zig-zag in row 3, the
        // Defence-reducing Elder maul first at slot 9 with the one free slot directly under it (13), where
        // the Avernic defender drops for any two-handed weapon; the godsword takes the next stop (10). The
        // Tumeken's shadow off-weapon is in column 4. Supplies fill the rest: the boost first.
        { id: 29594 }, // Purging staff
        { id: 31106 }, // Confliction gauntlets
        { id: 21024 }, // Ancestral robe bottom
        { id: 28313 }, // Magus ring
        { id: 12002 }, // Occult necklace
        { id: 21021 }, // Ancestral robe top
        { id: 21791 }, // Imbued saradomin cape
        { id: 21018 }, // Ancestral hat
        { id: 21003 }, // Elder maul
        { id: 11806 }, // Saradomin godsword
        { id: 23685 }, // Divine super combat potion(4)
        { id: 27275 }, // Tumeken's shadow (off-weapon, outside the zig-zag)
        null, // Free: the Avernic defender lands here, under the Elder maul, when a two-handed weapon is equipped
        { id: 13441 }, // Anglerfish
        { id: 10925 }, // Sanfew serum(4)
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    // Not a sourced community setup: a maintainer-approved adaptation of `hybrid` (Melee and Mage)
    // above for the Robospear method (/w/Yama/Strategies, RoboSpear tab). Break Shackles un-sticks
    // phase-3 Yama, who then follows the player and is kited; it needs the full Blue Moon set worn and
    // the spear on a melee style (jeremiah855's video description), so the set and the spear are worn,
    // with the hybrid's melee cape, amulet, gloves, boots and ring. The hybrid's melee weapon, defender
    // and armour are the melee swap; its magic switch keeps the staff and jewellery, and its Ancestral
    // pieces are gone, the worn Blue Moon set taking their place. One anglerfish makes room.
    robospear: {
      name: 'Robospear',
      equipment: {
        head: 29019, // Blue moon helm
        cape: 21295, // Infernal cape
        amulet: 29804, // Amulet of rancour
        weapon: 28988, // Blue Moon spear
        body: 29013, // Blue moon chestplate
        legs: 29016, // Blue moon tassets
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 28307, // Ultor ring
      },
      inventory: parseInventoryFromSetup([
        // Rows 1-2: the melee swap in zig-zag order (slots 1, 5, 2, 6, 3), weapon first and the defender
        // last. The spear is two-handed, so nothing is worn in the shield slot and no slot is kept free:
        // equipping the defender empties its own slot 3, and with the inventory otherwise full, that is
        // where it drops again when the spear or a two-handed special goes back on. Rows 3-4: the magic
        // switch in zig-zag order (9, 13, 10, 14, 11), with the Tumeken's shadow off-weapon beside it in
        // column 4. The specials continue the zig-zag past it (15, 16), the Defence-reducing Elder maul
        // first. Supplies fill every other slot: the boost first, restores in columns 3-4.
        { id: 29589 }, // Emberlight
        { id: 30781 }, // Radiant oathplate legs
        { id: 22322 }, // Avernic defender
        { id: 23685 }, // Divine super combat potion(4)
        { id: 30779 }, // Radiant oathplate chest
        { id: 28254 }, // Sanguine torva full helm
        { id: 10925 }, // Sanfew serum(4)
        { id: 3024 }, // Super restore(4)
        { id: 29594 }, // Purging staff
        { id: 31106 }, // Confliction gauntlets
        { id: 28313 }, // Magus ring
        { id: 27275 }, // Tumeken's shadow (off-weapon, outside the zig-zag)
        { id: 12002 }, // Occult necklace
        { id: 21791 }, // Imbued saradomin cape
        { id: 21003 }, // Elder maul
        { id: 11806 }, // Saradomin godsword
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 3024 }, // Super restore(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    'learner-mage': {
      name: 'Learner (Mage)',
      equipment: {
        head: 29019, // Blue moon helm
        cape: 21791, // Imbued saradomin cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 29013, // Blue moon chestplate
        shield: 6889, // Mage's book
        legs: 29016, // Blue moon tassets
        hands: 19544, // Tormented bracelet
        boots: 6920, // Infinity boots
        ring: 11770, // Seers ring (i)
      },
      inventory: parseInventoryFromSetup([
        // No switches. Brews in columns 1-2 and restores in columns 3-4 of row 1. Each karambwan, the
        // combo-eat partner, sits directly below an anglerfish (rows 2-3 and 4-5), so a double eat is
        // one click and then the slot below it. The Antidote++ sits with the utilities, used once if at
        // all.
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 3024 }, // Super restore(4)
        { id: 3024 }, // Super restore(4)
        ...Array.from({ length: 4 }, () => ({ id: 13441 })), // Anglerfish
        ...Array.from({ length: 4 }, () => ({ id: 3144 })), // Cooked karambwan
        ...Array.from({ length: 4 }, () => ({ id: 13441 })), // Anglerfish
        ...Array.from({ length: 4 }, () => ({ id: 3144 })), // Cooked karambwan
        ...Array.from({ length: 5 }, () => ({ id: 13441 })), // Anglerfish
        { id: 5952 }, // Antidote++(4)
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  // Contract sets: /w/Yama/Strategies#Contracts. A contract is used up when the fight starts, so no
  // set keeps a slot for it. Each set's one free slot is where the worn off-hand drops when a
  // two-handed weapon is equipped, directly under the first two-handed special.
  yama_p3_forfeit_breath: {
    mage: {
      name: 'Mage',
      equipment: {
        head: 21018, // Ancestral hat
        cape: 21793, // Imbued guthix cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 21021, // Ancestral robe top
        shield: 27251, // Elidinis' ward (f)
        legs: 21024, // Ancestral robe bottom
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 24736, // Ring of endurance (charged)
      },
      inventory: parseInventoryFromSetup([
        // No style switch: the special leads, the Elidinis' ward drops into the free slot below it, and
        // the Eye of Ayak off-weapon sits in column 4. The run-energy potions, the contract's answer to
        // its drain, go first among the supplies.
        { id: 11806 }, // Saradomin godsword
        { id: 31638 }, // Extended stamina potion(4)
        { id: 31614 }, // Extreme energy potion(4)
        { id: 31113 }, // Eye of Ayak (off-weapon)
        null, // Free: the Elidinis' ward lands here when a two-handed weapon is equipped
        { id: 31614 }, // Extreme energy potion(4)
        { id: 31614 }, // Extreme energy potion(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 10925 }, // Sanfew serum(4)
        { id: 13441 }, // Anglerfish
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 29143 }, // Cooked moonlight antelope
        { id: 3144 }, // Cooked karambwan
        { id: 3144 }, // Cooked karambwan
        { id: 3144 }, // Cooked karambwan
        { id: 561 }, // Nature rune
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  yama_p3_glyphic: {
    melee: {
      name: 'Melee',
      equipment: {
        head: 28933, // Sunfire fanatic helm
        cape: 13124, // Ardougne cloak 4
        amulet: 22986, // Bonecrusher necklace
        // Kept although weapon verification lists a gap: only its Spike (stab) style is unverified,
        // and Glyphic leaves stab useless. Its crush styles are verified from the Glyphic captures.
        weapon: 24417, // Inquisitor's mace
        body: 28936, // Sunfire fanatic cuirass
        shield: 22322, // Avernic defender
        legs: 28939, // Sunfire fanatic chausses
        hands: 22981, // Ferocious gloves
        boots: 22954, // Devout boots
        ring: 13202, // Ring of the gods (i)
      },
      inventory: parseInventoryFromSetup([
        // No style switch: the specials lead, the Defence-reducing Elder maul in slot 1 with the free slot
        // the Avernic defender drops into directly under it (5), and the godsword at the next zig-zag
        // stop (2). The one-way Purging staff magic switch sits in column 4; the boosts fill the rest of
        // rows 1-2.
        { id: 21003 }, // Elder maul
        { id: 11806 }, // Saradomin godsword
        { id: 12695 }, // Super combat potion(4)
        { id: 29594 }, // Purging staff (one-way magic switch)
        null, // Free: the Avernic defender lands here, under the Elder maul, when a two-handed weapon is equipped
        { id: 12695 }, // Super combat potion(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 10925 }, // Sanfew serum(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  yama_p3_sensory: {
    mage: {
      name: 'Mage',
      equipment: {
        head: 21018, // Ancestral hat
        cape: 21793, // Imbued guthix cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 21021, // Ancestral robe top
        shield: 27251, // Elidinis' ward (f)
        legs: 21024, // Ancestral robe bottom
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 25975, // Lightbearer
      },
      inventory: parseInventoryFromSetup([
        // No style switch: the specials lead, the Accursed sceptre's Defence-reducing Condemn first in
        // slot 1. The one-handed sceptre keeps the Elidinis' ward on; the two-handed godsword drops it.
        // The godsword's turn falls on slot 5, a lower-row slot, so it takes the top of the next column
        // (2) with the one free slot directly under it (6). The Scorching bow, a one-way switch for its
        // demon-binding special, is the next gear and fills the skipped slot 5; equipping it drops the
        // ward into slot 6 too, the first free slot. The boosts fill the rest of row 1; sanfews in
        // columns 3-4 and brews in columns 1-2 below.
        // Kept although weapon verification lists a gap: its ordinary casts all splashed in the captures,
        // but it is carried for its Condemn special, which is verified.
        { id: 27665 }, // Accursed sceptre
        { id: 11806 }, // Saradomin godsword
        { id: 27629 }, // Forgotten brew(4)
        { id: 30875 }, // Surge potion(4)
        { id: 29591 }, // Scorching bow (one-way bind switch)
        null, // Free: the Elidinis' ward lands here, under the godsword, when a two-handed weapon is equipped
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 6685 }, // Saradomin brew(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 561 }, // Nature rune
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SENSORY_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  yama_p3_divine: {
    mage: {
      name: 'Mage',
      equipment: {
        head: 21018, // Ancestral hat
        cape: 21793, // Imbued guthix cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 21021, // Ancestral robe top
        shield: 27251, // Elidinis' ward (f)
        legs: 21024, // Ancestral robe bottom
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 28313, // Magus ring
      },
      inventory: parseInventoryFromSetup([
        // No style switch: the specials lead, the Accursed sceptre's Defence-reducing Condemn first in
        // slot 1. The one-handed sceptre keeps the Elidinis' ward on; the two-handed godsword drops it.
        // The godsword's turn falls on slot 5, a lower-row slot, so it takes the top of the next column
        // (2) with the one free slot directly under it (6). No gear is left for the skipped slot 5, so
        // an antelope fills it. Restores in columns 3-4; antelope, the main food, in columns 1-2. Each
        // karambwan sits directly below an anglerfish for a combo eat.
        // Kept although weapon verification lists a gap: its ordinary casts all splashed in the captures,
        // but it is carried for its Condemn special, which is verified.
        { id: 27665 }, // Accursed sceptre
        { id: 11806 }, // Saradomin godsword
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 29143 }, // Cooked moonlight antelope
        null, // Free: the Elidinis' ward lands here, under the godsword, when a two-handed weapon is equipped
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 3144 }, // Cooked karambwan
        { id: 3144 }, // Cooked karambwan
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 13441 }, // Anglerfish
        { id: 13441 }, // Anglerfish
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 3144 }, // Cooked karambwan
        { id: 561 }, // Nature rune
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  yama_p3_bloodied: {
    mage: {
      name: 'Mage',
      equipment: {
        head: 21018, // Ancestral hat
        cape: 21793, // Imbued guthix cape
        amulet: 12002, // Occult necklace
        weapon: 29594, // Purging staff
        body: 21021, // Ancestral robe top
        shield: 27251, // Elidinis' ward (f)
        legs: 21024, // Ancestral robe bottom
        hands: 31106, // Confliction gauntlets
        boots: 31097, // Avernic treads (max)
        ring: 28313, // Magus ring
      },
      inventory: parseInventoryFromSetup([
        // No style switch: the special leads, the Elidinis' ward drops into the free slot below it, and
        // the Eye of Ayak off-weapon sits in column 4. The Locator orb and rock cake, which hold hitpoints
        // low for Wretched Strength, sit with the utilities.
        { id: 11806 }, // Saradomin godsword
        { id: 29143 }, // Cooked moonlight antelope
        { id: 29143 }, // Cooked moonlight antelope
        { id: 31113 }, // Eye of Ayak (off-weapon)
        null, // Free: the Elidinis' ward lands here when a two-handed weapon is equipped
        { id: 29143 }, // Cooked moonlight antelope
        { id: 10925 }, // Sanfew serum(4)
        { id: 10925 }, // Sanfew serum(4)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 4417 }, // Guthix rest(4)
        { id: 4417 }, // Guthix rest(4)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 4417 }, // Guthix rest(4)
        { id: 4417 }, // Guthix rest(4)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 29183 }, // Snowy knight mix(2)
        { id: 4417 }, // Guthix rest(4)
        { id: 4417 }, // Guthix rest(4)
        { id: 4417 }, // Guthix rest(4)
        { id: 4417 }, // Guthix rest(4)
        { id: 22081 }, // Locator orb
        { id: 7510 }, // Dwarven rock cake
        { id: 561 }, // Nature rune
        { id: 27641 }, // Saturated heart
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: YAMA_SUPPLIES,
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
  great_olm: {
    // Solo Great Olm sets from the OSRS Wiki's Chambers of Xeric strategy guide,
    // https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies?oldid=15435086 (CoX
    // Strategies below). The guide's "Setups" table is for a whole raid, so each set keeps the
    // column's switches and supplies the Olm room uses and leaves out the items it gives other rooms
    // (pickaxe for Guardians, salve amulet for Mystics, stab weapon for Vasa, blowpipe for low-Defence
    // monsters, lockpick). Every set opens in its melee armor holding its Defence-reducing special
    // weapon, the Elder maul or the BGS (Equipment, Melee tab, special row 1), ready for the spec (a
    // maintainer decision); magic and ranged are switches. Solo players take the mage hand down first
    // ("Great Olm" section), so magic is the first switch, and the default set plays the beginner
    // 3:0 mage hand and 4:1 melee hand methods that section recommends.
    //
    // Layout: the magic switch zig-zags from slot 1 and the ranged switch from slot 9. The main melee
    // weapon, over its defender where it has one, is the melee switch, clicked down the next free
    // column of rows 3-4: column 4 (slots 12 and 16), or column 3 (11 and 15) after the three-piece
    // crossbow switch. No special is carried, as the opening special is worn. Supplies fill the rest:
    // boosts first, then restores in columns 3-4 and brews in columns 1-2. No slot is left free: no
    // off-hand is worn at load, as the special weapon is two-handed, and an off-hand's own slot
    // empties when it is worn, so with the inventory otherwise full, a two-handed weapon drops it back
    // into the one free slot.
    //
    // Supplies are the raid's own strong potions, which by Olm replace the column's outside ones: each
    // Saradomin brew is a Xeric's aid (+) and each super restore a Revitalisation (+), the same roles
    // with larger effects, and a Prayer enhance (+) restores prayer over its duration ("Great Olm":
    // "each player should have at least one overload, one prayer enhance, 2-3 restores and 6-7
    // brews"). The column's Sanfew serum is another Revitalisation (+) (a maintainer decision). Every
    // set carries a stamina potion, which that section highly recommends for a solo Olm.
    max_sang_tbow: {
      // CoX Strategies, "Setups" table, "Max" column, with the Sanguinesti staff (Equipment, Magic
      // tab, weapon row 3; "Great Olm Right Claw" table) for its Tumeken's shadow: a 4-tick staff for
      // the 3:0 mage hand method. The Dragon hunter lance replaces its Scythe for the 4:1 melee hand
      // method (both from the "Great Olm" section and its "Great Olm Left Claw" table), and the Elder
      // maul its BGS (Melee tab, special row 1). Both Max sets leave the column's Masori mask (f) for
      // another Xeric's aid (a maintainer decision; the Ranged tab's note on helmet switches: "an
      // extra brew is almost always more useful").
      name: 'Max (Sanguinesti)',
      equipment: {
        head: 26382, // Torva full helm
        cape: 21295, // Infernal cape
        amulet: 29801, // Amulet of rancour
        weapon: 21003, // Elder maul (two-handed)
        body: 26384, // Torva platebody
        legs: 26386, // Torva platelegs
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 25975, // Lightbearer
      },
      inventory: parseInventoryFromSetup([
        { id: 22323 }, // Sanguinesti staff (one-handed, 4-tick, range 7 on Accurate)
        { id: 12002 }, // Occult necklace
        { id: 21024 }, // Ancestral robe bottom
        { id: 21018 }, // Ancestral hat
        { id: 31106 }, // Confliction gauntlets
        { id: 21021 }, // Ancestral robe top
        { id: 21791 }, // Imbued saradomin cape
        { id: 27251 }, // Elidinis' ward (f)
        { id: 20997 }, // Twisted bow (two-handed)
        { id: 27238 }, // Masori body (f)
        { id: 28955 }, // Blessed Dizana's quiver
        { id: 22978 }, // Dragon hunter lance
        { id: 33639 }, // Necklace of rupture
        { id: 27241 }, // Masori chaps (f)
        { id: 26235 }, // Zaryte vambraces
        { id: 22322 }, // Avernic defender
        { id: 20996 }, // Overload (+)(4)
        { id: 12625 }, // Stamina potion(4)
        { id: 20972 }, // Prayer enhance (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4): the fifth brew overflows the brew columns
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: {
        equippedAmmo: { id: 33595 }, // Seeking dragon arrow
        quiverAmmo: null, // The blessed quiver holds no ammunition
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    max_shadow_tbow: {
      // CoX Strategies, "Setups" table, "Max" column: Tumeken's shadow, Twisted bow, Torva, Masori
      // (f) without the mask, Ancestral, Book of the dead, the Elder maul as in Max (Sanguinesti),
      // and the column's Scythe of Vitur, first in the "Great Olm Left Claw" table; the "Great Olm"
      // section notes it "usually outperforms the dragon hunter lance" despite its 3:1 cycle. The
      // two-handed scythe needs no defender, so the set carries a seventh Xeric's aid in its place.
      name: 'Max (Shadow)',
      equipment: {
        head: 26382, // Torva full helm
        cape: 21295, // Infernal cape
        amulet: 29801, // Amulet of rancour
        weapon: 21003, // Elder maul (two-handed)
        body: 26384, // Torva platebody
        legs: 26386, // Torva platelegs
        hands: 22981, // Ferocious gloves
        boots: 31097, // Avernic treads (max)
        ring: 25975, // Lightbearer
      },
      inventory: parseInventoryFromSetup([
        { id: 27275 }, // Tumeken's shadow (two-handed)
        { id: 12002 }, // Occult necklace
        { id: 21024 }, // Ancestral robe bottom
        { id: 21018 }, // Ancestral hat
        { id: 31106 }, // Confliction gauntlets
        { id: 21021 }, // Ancestral robe top
        { id: 21791 }, // Imbued saradomin cape
        { id: 20996 }, // Overload (+)(4)
        { id: 20997 }, // Twisted bow (two-handed)
        { id: 27238 }, // Masori body (f)
        { id: 28955 }, // Blessed Dizana's quiver
        { id: 22325 }, // Scythe of Vitur (charged, two-handed)
        { id: 33639 }, // Necklace of rupture
        { id: 27241 }, // Masori chaps (f)
        { id: 26235 }, // Zaryte vambraces
        { id: 12625 }, // Stamina potion(4)
        { id: 20972 }, // Prayer enhance (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4): the sixth and seventh brews overflow the brew columns
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 25818 }, // Book of the dead
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: {
        equippedAmmo: { id: 33595 }, // Seeking dragon arrow
        quiverAmmo: null, // The blessed quiver holds no ammunition
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    bowfa_ayak: {
      // CoX Strategies, "Setups" table, "Bowfa" column: the lance with Serpentine helm, Bandos
      // chestplate and Crystal legs for melee, worn here with the column's BGS; Eye of Ayak, Ahrim's,
      // Tormented bracelet and Elidinis' ward for magic; the Bow of Faerdhinen with crystal armor for
      // the head, its Crystal legs already worn.
      name: 'Bowfa (Eye of Ayak)',
      equipment: {
        head: 12931, // Serpentine helm
        cape: 6570, // Fire cape
        amulet: 19553, // Amulet of torture
        weapon: 11804, // Bandos godsword (two-handed)
        body: 11832, // Bandos chestplate
        legs: 23979, // Crystal legs
        hands: 22981, // Ferocious gloves
        boots: 11840, // Dragon boots
        ring: 25975, // Lightbearer
      },
      inventory: parseInventoryFromSetup([
        { id: 31113 }, // Eye of Ayak (one-handed)
        { id: 12002 }, // Occult necklace
        { id: 4714 }, // Ahrim's robeskirt
        { id: 25985 }, // Elidinis' ward
        { id: 19544 }, // Tormented bracelet
        { id: 4712 }, // Ahrim's robetop
        { id: 21791 }, // Imbued saradomin cape
        { id: 20996 }, // Overload (+)(4)
        { id: 25865 }, // Bow of Faerdhinen (two-handed)
        { id: 19547 }, // Necklace of anguish
        { id: 22109 }, // Ava's assembler
        { id: 22978 }, // Dragon hunter lance
        { id: 23975 }, // Crystal body
        { id: 23971 }, // Crystal helm
        { id: 12625 }, // Stamina potion(4)
        { id: 12954 }, // Dragon defender
        { id: 20972 }, // Prayer enhance (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4): the last two brews overflow the brew columns
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 27281 }, // Divine rune pouch
      ]),
      supplies: {
        equippedAmmo: { id: 22947 }, // Rada's blessing 4, the column's ammo slot
        quiverAmmo: null,
        runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    minimum_trident: {
      // CoX Strategies, "Setups" table, "Minimum" column: the Abyssal tentacle with Helm of
      // neitiznot, Fighter torso and Black d'hide chaps, worn here with the column's BGS; Trident of
      // the Swamp with mystic robes; and the head switch. Its Dragon crossbow is not verified in the
      // simulator, so the head switch uses the guide's next listed crossbow, the Rune crossbow
      // (Equipment, Ranged tab, weapon row 5; "Great Olm Head" table), with Ruby bolts (e) (ammo row
      // 2). The dragon defender, once worn with the tentacle, stays on for the one-handed trident and
      // crossbow.
      name: 'Minimum (Trident)',
      equipment: {
        head: 10828, // Helm of neitiznot
        cape: 6570, // Fire cape
        amulet: 6585, // Amulet of fury
        weapon: 11804, // Bandos godsword (two-handed)
        body: 10551, // Fighter torso
        legs: 2497, // Black d'hide chaps
        hands: 7462, // Barrows gloves
        boots: 11840, // Dragon boots
        ring: 25975, // Lightbearer
      },
      inventory: parseInventoryFromSetup([
        { id: 12899 }, // Trident of the swamp
        { id: 21791 }, // Imbued saradomin cape
        { id: 4093 }, // Mystic robe bottom
        { id: 20996 }, // Overload (+)(4)
        { id: 12002 }, // Occult necklace
        { id: 4091 }, // Mystic robe top
        { id: 12625 }, // Stamina potion(4)
        { id: 20972 }, // Prayer enhance (+)(4)
        { id: 9185 }, // Rune crossbow
        { id: 10499 }, // Ava's accumulator
        { id: 12006 }, // Abyssal tentacle
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 2503 }, // Black d'hide body
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 12954 }, // Dragon defender
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20960 }, // Revitalisation (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4)
        { id: 20984 }, // Xeric's aid (+)(4): the eighth brew overflows the brew columns
        { id: 12791 }, // Rune pouch
      ]),
      supplies: {
        equippedAmmo: { id: 9242 }, // Ruby bolts (e)
        quiverAmmo: null,
        runePouch: {
          kind: 'standard',
          slots: [{ id: RUNE.blood }, { id: RUNE.soul }, { id: RUNE.death }],
        },
        blowpipe: null,
        selectedSpell: null,
        spellbook: 'arceuus',
      },
    },
    naked: NO_EQUIPMENT_FALLBACK,
  },
};

// Adapted from the Duke strategy's recommended Melee gear table and its Oathplate
// special-attack recommendations.
// https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Equipment
// The Awakened loadout opens with Burning claws and carries Scythe and Emberlight as switches.
const dukeEquipment = {
  head: 30777, // Radiant oathplate helm
  cape: 21295, // Infernal cape
  amulet: 29804, // Amulet of rancour (s)
  weapon: 29577, // Burning claws
  body: 30779, // Radiant oathplate chest
  legs: 30781, // Radiant oathplate legs
  hands: 22981, // Ferocious gloves
  boots: 31097, // Avernic treads (max)
  ring: 28307, // Ultor ring, recommended for Emberlight when it adds a max hit
};
// Supplies for one simulated Awakened attempt. Emberlight and its defender zig-zag through slots 1
// and 5 (the defender's slot empties when it is worn, so a later Scythe or claws click drops it back
// there); the Scythe is the off-weapon in column 4. The combat potions fill row 1, brews take
// columns 1-2 and restores columns 3-4 from row 2, Anglerfish fill rows 5-6 and the slot after the
// restores, each Halibut sits under an Anglerfish for a combo eat, and the poison is bottom-right.
const dukeInventory = parseInventoryFromSetup([
  { id: 29589 }, // Emberlight
  { id: 12695 }, // Super combat potion(4)
  { id: 12695 }, // Super combat potion(4)
  { id: 22325 }, // Scythe of Vitur
  { id: 22322 }, // Avernic defender
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  ...Array.from({ length: 9 }, () => ({ id: 13441 })), // Anglerfish
  ...Array.from({ length: 3 }, () => ({ id: HALIBUT_ITEM_ID })), // Halibut, under the last row of Anglerfish
  { id: ARDER_MUSCA_POISON_ITEM_ID }, // Arder-musca poison
]);

const unarmedDukeInventory = createEmptyInventory();
unarmedDukeInventory[27] = { id: ARDER_MUSCA_POISON_ITEM_ID };

EQUIPMENT_PRESETS.duke = {
  burning_claws: { name: 'Max (Burning claws)', equipment: dukeEquipment, inventory: dukeInventory },
  naked: { ...NO_EQUIPMENT_FALLBACK, inventory: unarmedDukeInventory },
};

// Awakened Leviathan, from https://oldschool.runescape.wiki/w/The_Leviathan/Strategies?oldid=15429719.
// The page has no Awakened gear table; its Awakened mode section prefers the Twisted bow ("the boss's
// magic level is significantly increased"), and recommends bringing Masori and elite Void and swapping
// to Void before the enrage. Worn: the Normal mode "Range" tab's first choice for each slot (Masori (f),
// Necklace of rupture, Dizana's quiver, Zaryte vambraces, Avernic treads (max), Venator ring), with the
// tab's arrows, Seeking dragon arrows. Inventory: the Awakened mode inventory with four Anglerfish
// replaced by the elite Void switch, as its note says for the Masori/Void setup, and its rune pouch.
// Two substitutions: a second Bastion potion(4) for the Divine bastion potion(4), and one more Anglerfish
// for the Awakener's orb; the catalog has neither. Every switch is two-handed, as is the worn bow, so no
// off-hand drops and no slot is kept free.
const leviathanWikiEquipment = {
  head: 27235, // Masori mask (f)
  cape: 28951, // Dizana's quiver
  amulet: 33639, // Necklace of rupture
  weapon: 20997, // Twisted bow
  body: 27238, // Masori body (f)
  legs: 27241, // Masori chaps (f)
  hands: 26235, // Zaryte vambraces
  boots: 31097, // Avernic treads (max)
  ring: 28310, // Venator ring
};
// The enrage switch is the Webweaver bow worn in elite Void, one cluster: the bow in slot 1, then the
// Void pieces in worn-slot order through 5, 2, 6 and 3 (the set bonus needs all four), so one run of
// clicks equips it and the same run swaps back. The boosts fill the rest of rows 1-2, restores take
// columns 3-4 from row 3, each Cooked karambwan sits under an Anglerfish for a combo eat, and the
// utilities are bottom-right.
const leviathanWikiInventory = parseInventoryFromSetup([
  { id: 27655 }, // Webweaver bow: two Swarm specials to open the enrage
  { id: 13072 }, // Elite void top
  { id: 8842 }, // Void knight gloves
  { id: 22461 }, // Bastion potion(4)
  { id: 11664 }, // Void ranger helm
  { id: 13073 }, // Elite void robe
  { id: 22461 }, // Bastion potion(4), for the listed Divine bastion potion(4)
  { id: 31638 }, // Extended stamina potion(4)
  { id: 13441 }, // Anglerfish
  { id: 13441 }, // Anglerfish
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 13441 }, // Anglerfish
  { id: 13441 }, // Anglerfish
  { id: 3024 }, // Super restore(4)
  ...Array.from({ length: 5 }, () => ({ id: 13441 })), // Anglerfish
  ...Array.from({ length: 4 }, () => ({ id: 3144 })), // Cooked karambwan, under the Anglerfish above
  { id: 13441 }, // Anglerfish
  { id: 13441 }, // Anglerfish, in place of the Awakener's orb
  { id: 28327 }, // Ring of shadows
  { id: 27281 }, // Divine rune pouch
]);

// A contributor's Awakened setup, shared 2026-11-30, kept as given like a maintainer setup
// (docs/design/loadout-presets.md), so it is exempt from the inventory layout rules: worn gear and
// rune pouch from a RuneLite Inventory Setups export, inventory as listed, later carrying the
// Ascension crossbows for the enrage. The original export string was not kept, so
// `leviathanPlayerPresets.test.ts` pins the set to its own export. The original's locked divine rune
// pouch (27509) is not in the catalog; the plain one stands in. Twisted bow worn with Seeking dragon
// arrows in the max cape's quiver.
const leviathanAscensionEquipment = {
  head: 27235, // Masori mask (f)
  cape: 28906, // Dizana's max cape (l)
  amulet: 33639, // Necklace of rupture
  weapon: 20997, // Twisted bow
  body: 27238, // Masori body (f)
  legs: 27241, // Masori chaps (f)
  hands: 26235, // Zaryte vambraces
  boots: 31097, // Avernic treads (max)
  ring: 28310, // Venator ring
};
const leviathanAscensionInventory = parseInventoryFromSetup([
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 12625 }, // Stamina potion(4)
  { id: 23733 }, // Divine ranging potion(4)
  { id: 27655 }, // Webweaver bow: two specs to open the enrage
  { id: 34681 }, // Ascension crossbows
  ...Array.from({ length: 5 }, () => ({ id: 13441 })), // Anglerfish
  ...Array.from({ length: 4 }, () => ({ id: HALIBUT_ITEM_ID })),
  ...Array.from({ length: 4 }, () => ({ id: 13441 })), // Anglerfish
  ...Array.from({ length: 4 }, () => ({ id: HALIBUT_ITEM_ID })),
  null, // Awakener's orb, left empty
  { id: 28327 }, // Ring of shadows
  { id: 13441 }, // Anglerfish
  { id: 27281 }, // Divine rune pouch
]);

// Both sets stun with Shadow Rush (chaos, death, soul and air), which the Wiki says stuns as well as
// Shadow Barrage at a third of the cost. It is cast by hand beside a bow, so no autocast is selected,
// which also keeps each set exactly what an Inventory Setups export carries.
EQUIPMENT_PRESETS.leviathan = {
  max_tbow: {
    name: 'Max (Twisted bow)',
    equipment: leviathanWikiEquipment,
    inventory: leviathanWikiInventory,
    supplies: {
      equippedAmmo: { id: 33595 }, // Seeking dragon arrow
      quiverAmmo: null,
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.death }, { id: RUNE.chaos }, { id: RUNE.soul }, { id: RUNE.air }],
      },
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'ancient',
    },
  },
  max_tbow_ascension: {
    name: 'Max (Twisted bow / Ascension crossbows)',
    equipment: leviathanAscensionEquipment,
    inventory: leviathanAscensionInventory,
    supplies: {
      equippedAmmo: { id: 34696 }, // Diamond ascension bolts (e), for the crossbows
      quiverAmmo: { id: 33595 }, // Seeking dragon arrow, for the twisted bow
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.chaos }, { id: RUNE.death }, { id: RUNE.soul }, { id: RUNE.air }],
      },
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'ancient',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// Awakened Vardorvis, a chosen single-style melee practice setup, cited against https://oldschool.runescape.wiki/w/Vardorvis/Strategies?oldid=15404623. Worn, from the melee equipment table: Infernal cape (Back), Amulet of rancour (Neck; the Equipment section strongly recommends it in Awakened), Ferocious gloves (Hands), Avernic treads (max) (Feet), Bellator ring (Ring) and the Soulreaper axe (Weapon; the Equipment section calls it the best weapon). The helm, chest and legs are the Radiant oathplate shared with the Duke preset, where the table lists the plain Oathplate pieces. Inventory, from the Inventory section's Awakened list: Dragon claws (its special attack weapon), 2 Super combat potions and 1 Divine super combat potion (the list has 1 Super combat), 3 Super restores (2-3 listed), 4 Saradomin brews, 9 Anglerfish (7-9 listed) and 4 Halibut as the combo food in place of the listed Cooked karambwan, the Ring of shadows to teleport out, the Book of the dead and the Divine rune pouch, whose thralls come from YAMA_SUPPLIES. The listed Awakener's orb is not in the catalog, so a tenth Anglerfish takes its slot. There is no switch cluster, so the special leads row 1 with the combat potions beside it; the worn axe and the claws are both two-handed, so no off-hand drops and no slot is kept free. Brews take columns 1-2 and restores columns 3-4 of rows 2-3 (the third restore beside the last brews), Anglerfish fill the rest of row 3 and rows 4-5, the four Halibut sit directly below the row 5 Anglerfish, so a double eat clicks an Anglerfish and then the Halibut under it, and the utilities are bottom-right, beside the Anglerfish in the orb's slot.
const vardorvisEquipment = {
  ...dukeEquipment,
  weapon: 28338, // Soulreaper axe (two-handed, so no shield)
  ring: 28316, // Bellator ring
};
const vardorvisInventory = parseInventoryFromSetup([
  { id: 13652 }, // Dragon claws (special attack)
  { id: 12695 }, // Super combat potion(4)
  { id: 12695 }, // Super combat potion(4)
  { id: 23685 }, // Divine super combat potion(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 13441 }, // Anglerfish
  ...Array.from({ length: 8 }, () => ({ id: 13441 })), // Anglerfish
  ...Array.from({ length: 4 }, () => ({ id: HALIBUT_ITEM_ID })), // Halibut, below the Anglerfish for combo eats
  { id: 13441 }, // Anglerfish, in place of the Awakener's orb
  { id: 28327 }, // Ring of shadows (teleport out)
  { id: 25818 }, // Book of the dead
  { id: 27281 }, // Divine rune pouch
]);

EQUIPMENT_PRESETS.vardorvis = {
  soulreaper: {
    name: 'Max (Soulreaper Axe)',
    equipment: vardorvisEquipment,
    inventory: vardorvisInventory,
    supplies: YAMA_SUPPLIES,
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// Awakened Whisperer, from https://oldschool.runescape.wiki/w/The_Whisperer/Strategies (read 2026-12-13). Worn: the Magic table's first choice for each slot, with the Ancestral hat over the Slayer helmet, whose bonus the Awakened fight ignores. Inventory, the maintainer's choice: at Soul Siphon only the four Sanitas souls are killed before leaving the Shadow Realm, so one Webweaver bow replaces the page's Venator bow. Ancient Magicks with Ice Barrage runes replace the thralls and their Book of the dead, and 5 Super restores leave the rest to food. Zorya's tome is left out, as the catalog has none.
EQUIPMENT_PRESETS.whisperer = {
  max_shadow: {
    name: 'Max (Shadow)',
    equipment: {
      head: 21018, // Ancestral hat
      cape: 21791, // Imbued saradomin cape
      amulet: 12002, // Occult necklace
      weapon: 27275, // Tumeken's shadow (two-handed)
      body: 21021, // Ancestral robe top
      legs: 21024, // Ancestral robe bottom
      hands: 31106, // Confliction gauntlets
      boots: 31097, // Avernic treads (max)
      ring: 28313, // Magus ring
    },
    // The bow, the only switch, is top-left; the restores start columns 3-4, food fills the rest, and the utilities take the bottom row.
    inventory: parseInventoryFromSetup([
      { id: 27655 }, // Webweaver bow (two-handed, as is the Shadow: no off-hand drops, so no free slot)
      ANGLERFISH,
      ANGLERFISH,
      { id: 3024 }, // Super restore(4)
      ...[0, 1].flatMap(() => [ANGLERFISH, ANGLERFISH, { id: 3024 }, { id: 3024 }]), // Anglerfish x2, Super restore(4) x2
      ...Array.from({ length: 12 }, () => ANGLERFISH),
      { id: 27641 }, // Saturated heart
      { id: BLACKSTONE_FRAGMENT_ITEM_ID }, // Blackstone fragment
      { id: 28327 }, // Ring of shadows
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: null, // The Webweaver bow makes its own arrows
      quiverAmmo: null,
      runePouch: INFERNO_DIVINE_RUNE_POUCH, // Ice Barrage, with soul runes in the fourth slot for Blood Barrage
      blowpipe: null,
      selectedSpell: null, // The Shadow uses its own spell; the barrages are cast by hand
      spellbook: 'ancient',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// General Graardor: the three solo setups of https://oldschool.runescape.wiki/w/General_Graardor/Strategies?oldid=15402176
// (retrieved 2026-12-14), the Solo tabs of its Equipment section and the inventory under each. The
// simulator runs the solo fight, so the Team tabs (tanks and attackers, built around another player
// holding Graardor's attention) have no preset. Each set wears its tab's first choice in every row,
// off task (no Slayer helmet). Across all three, the inventories' Teleport to house tablets and
// Bones to peaches tablets are not in the item catalog, and the Explorer's ring 4's run energy and
// alchemy are not simulated, so their slots go to what the tab's notes say fills the rest. Bones to
// Peaches heals between kills, which the simulator's single kill does not reach either.

// Solo Ranged, the default: the bow of Faerdhinen in full crystal armour (the table's footnote) on
// Rapid suits every kiting method, the altar-door one included. Worn: Crystal helm, Dizana's quiver,
// Necklace of rupture, Bow of Faerdhinen, Crystal body and legs, Zaryte vambraces, Avernic treads
// (max), Ring of suffering (i) and a War blessing. Inventory, from the tab's inventory image: the
// Kodai wand and Occult necklace for Blood Barrage, the Toxic blowpipe (the table's special, "for
// mage minion"), 2 Divine ranging potions for the 2 Divine bastion potions (not in the catalog; the
// notes allow either), a Stamina potion, 4 Saradomin brews, 10 Super restores and the Divine rune
// pouch with its blood, death and soul runes. The image's 4 Cooked karambwan become 7, taking the
// three slots above ("4-8 Saradomin brews or Cooked karambwan"). Layout: the magic switch zig-zags
// through slots 1 and 5, the blowpipe off-weapon sits in column 4, the boosts follow, restores take
// columns 3-4 from row 2, brews and then karambwan columns 1-2 (the last karambwan finishing row 7),
// and the pouch is bottom-right. No slot is kept free: no off-hand is worn, so no switch drops one.
const bandosRangedInventory = parseInventoryFromSetup([
  { id: 21006 }, // Kodai wand
  { id: 23733 }, // Divine ranging potion(4)
  { id: 23733 }, // Divine ranging potion(4)
  { id: 12926 }, // Toxic blowpipe (off-weapon, outside the zig-zag)
  { id: 12002 }, // Occult necklace
  { id: 12625 }, // Stamina potion(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  ...[0, 1].flatMap(() => [{ id: 6685 }, { id: 6685 }, { id: 3024 }, { id: 3024 }]), // Saradomin brew(4) x2, Super restore(4) x2
  ...[0, 1].flatMap(() => [KARAMBWAN, KARAMBWAN, { id: 3024 }, { id: 3024 }]), // Cooked karambwan x2, Super restore(4) x2
  KARAMBWAN,
  KARAMBWAN,
  KARAMBWAN,
  { id: 27281 }, // Divine rune pouch
]);

// Solo Melee: Osmumten's fang ("strongly recommended") with an Elysian spirit shield, which shares
// the shield row's first choice with the Rondache (not in the catalog). Worn: Torva full helm,
// Amulet of blood fury, Infernal cape, Masori body (f) (the body row's choice "if not flicking", the
// Torva platebody being "only if flicking"), Torva platelegs, Barrows gloves, Avernic treads (max),
// Lightbearer and an Unholy blessing. Inventory, from the tab's inventory image: a Kodai wand for the
// Blood ancient sceptre (which the simulator cannot attack with yet; the notes list the Kodai wand
// next) and the Virtus robe top for Blood Barrage, the Saradomin godsword special, 3 Super combat
// potions, 5 Super restores, 8 Saradomin brews and the Rune pouch with blood, death and soul runes.
// The image's 6 Anglerfish become 7 ("Rest high-healing food"), and one slot is kept free. Layout:
// the magic switch zig-zags through slots 1 and 5 (the one-handed wand keeps the shield on); the
// godsword follows at slot 2, its next stop, with the one free slot directly under it (6), where the
// shield drops when the two-handed godsword is equipped; the combat potions fill the rest of rows
// 1-2. Brews take columns 1-2 from row 3 and restores columns 3-4 (the odd one starting in row 2),
// the Anglerfish fill what is left, and the pouch is bottom-right.
const bandosMeleeInventory = parseInventoryFromSetup([
  { id: 21006 }, // Kodai wand
  { id: 11806 }, // Saradomin godsword (special attack)
  { id: 12695 }, // Super combat potion(4)
  { id: 12695 }, // Super combat potion(4)
  { id: 26243 }, // Virtus robe top
  null, // Free: the Elysian spirit shield lands here, under the godsword, when the godsword is equipped
  { id: 12695 }, // Super combat potion(4)
  { id: 3024 }, // Super restore(4)
  ...[0, 1].flatMap(() => [{ id: 6685 }, { id: 6685 }, { id: 3024 }, { id: 3024 }]), // Saradomin brew(4) x2, Super restore(4) x2
  ...[0, 1].flatMap(() => [{ id: 6685 }, { id: 6685 }, ANGLERFISH, ANGLERFISH]), // Saradomin brew(4) x2, Anglerfish x2
  ANGLERFISH,
  ANGLERFISH,
  ANGLERFISH,
  { id: 12791 }, // Rune pouch
]);

// Solo Magic: Tumeken's shadow in full Ancestral. Worn: Ancestral hat, Occult necklace, Imbued
// Zamorak cape, Tumeken's shadow (two-handed, so no shield), Ancestral robe top and bottom,
// Confliction gauntlets, Avernic treads (max), Magus ring and a War blessing. Inventory, from the
// tab's inventory image: the Kodai wand, which autocasts Ice Barrage to freeze Graardor and Blood
// Barrage, a Stamina potion, 2 Saradomin brews, 8 Anglerfish, the Saturated heart and the Divine rune
// pouch with soul, blood, death and water runes. The image's 11 Super restores become 14 ("Rest
// Super restores"). Layout: the Kodai wand, the only switch, is top-left with the Stamina potion
// beside it; restores take columns 3-4 from row 1, the brews and then the Anglerfish columns 1-2 from
// row 2, the two spare restores start row 7, and the heart and pouch fill the bottom-right corner.
const bandosMagicInventory = parseInventoryFromSetup([
  { id: 21006 }, // Kodai wand
  { id: 12625 }, // Stamina potion(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 }, // Saradomin brew(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  ...[0, 1, 2, 3].flatMap(() => [ANGLERFISH, ANGLERFISH, { id: 3024 }, { id: 3024 }]), // Anglerfish x2, Super restore(4) x2
  { id: 3024 }, // Super restore(4)
  { id: 3024 }, // Super restore(4)
  { id: 27641 }, // Saturated heart
  { id: 27281 }, // Divine rune pouch
]);

/** Blood Barrage: blood, death and soul runes (https://oldschool.runescape.wiki/w/Blood_Barrage). */
const BANDOS_BLOOD_BARRAGE_RUNES = [{ id: RUNE.blood }, { id: RUNE.death }, { id: RUNE.soul }] as const;

EQUIPMENT_PRESETS.bandos = {
  bowfa: {
    name: 'Max (Bow of Faerdhinen)',
    equipment: {
      head: 23971, // Crystal helm
      cape: 28951, // Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 25865, // Bow of Faerdhinen (two-handed, so no shield)
      body: 23975, // Crystal body
      legs: 23979, // Crystal legs
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 19710, // Ring of suffering (i)
    },
    inventory: bandosRangedInventory,
    supplies: {
      equippedAmmo: { id: 20232 }, // War blessing: the bow of Faerdhinen uses no ammunition
      quiverAmmo: null,
      runePouch: { kind: 'divine', slots: [...BANDOS_BLOOD_BARRAGE_RUNES, null] }, // As the tab's pouch shows
      blowpipe: { id: 11230 }, // Dragon dart (assumed; the page does not name the darts)
      selectedSpell: 'Blood Barrage', // Kodai wand autocast
      spellbook: 'ancient',
    },
  },
  fang: {
    name: "Max (Osmumten's fang)",
    equipment: {
      head: 26382, // Torva full helm
      cape: 21295, // Infernal cape
      amulet: 24780, // Amulet of blood fury
      weapon: 26219, // Osmumten's fang
      shield: 12817, // Elysian spirit shield
      body: 27238, // Masori body (f)
      legs: 26386, // Torva platelegs
      hands: 7462, // Barrows gloves
      boots: 31097, // Avernic treads (max)
      ring: 25975, // Lightbearer
    },
    inventory: bandosMeleeInventory,
    supplies: {
      equippedAmmo: { id: 20223 }, // Unholy blessing
      quiverAmmo: null,
      runePouch: { kind: 'standard', slots: [...BANDOS_BLOOD_BARRAGE_RUNES] },
      blowpipe: null,
      selectedSpell: 'Blood Barrage', // Kodai wand autocast
      spellbook: 'ancient',
    },
  },
  shadow: {
    name: "Max (Tumeken's shadow)",
    equipment: {
      head: 21018, // Ancestral hat
      cape: 21795, // Imbued Zamorak cape
      amulet: 12002, // Occult necklace
      weapon: 27275, // Tumeken's shadow (two-handed, so no shield)
      body: 21021, // Ancestral robe top
      legs: 21024, // Ancestral robe bottom
      hands: 31106, // Confliction gauntlets
      boots: 31097, // Avernic treads (max)
      ring: 28313, // Magus ring
    },
    inventory: bandosMagicInventory,
    supplies: {
      equippedAmmo: { id: 20232 }, // War blessing
      quiverAmmo: null,
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.soul }, { id: RUNE.blood }, { id: RUNE.death }, { id: RUNE.water }],
      },
      blowpipe: null,
      selectedSpell: 'Ice Barrage', // Kodai wand autocast; the Shadow casts its own spell
      spellbook: 'ancient',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

EQUIPMENT_PRESETS.verzik = {
  // Theatre of Blood Strategies, "Recommended equipment for Melee" and "Verzik Vitur - phase 2".
  // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Equipment
  // Phase 2–3 only: the poisoned dagger handles Athanatos.
  // The Melee table (oldid=15434605) lists Amulet of rancour first, and notes that a Torva helm with
  // Oathplate chest and legs is the most accurate best-in-slot set that keeps the Scythe's max hit of 50.
  // The helm is the Sanguine recolor; the chest and legs are the Radiant one.
  // Pack raid supplies for one attempt, with supported Anglerfish in place of the supply chest's
  // Sharks and a Book of the Dead for thralls.
  max_scythe: {
    name: 'Max (Scythe)',
    equipment: {
      head: 28254, // Sanguine torva full helm
      cape: 24224, // Infernal cape (l)
      amulet: 29801, // Amulet of rancour
      weapon: 22325, // Scythe of Vitur
      body: 30779, // Radiant oathplate chest
      legs: 30781, // Radiant oathplate legs
      hands: 22981, // Ferocious gloves
      boots: 31097, // Avernic treads (max)
      ring: 28307, // Ultor ring
    },
    // The specials zig-zag down column 1 (dagger, then claws). The worn Scythe is two-handed and no
    // switch carries an off-hand, so nothing drops and there is no free slot: the boosts fill row 1,
    // then brews in columns 1-2 and restores in 3-4, the utilities bottom-right.
    inventory: parseInventoryFromSetup([
      { id: 5698 }, // Dragon dagger(p++)
      { id: 23685 }, // Divine super combat potion(4)
      { id: 12695 }, // Super combat potion(4)
      { id: 12625 }, // Stamina potion(4)
      { id: 13652 }, // Dragon claws
      { id: 6685 }, // Saradomin brew(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 },
      ...Array.from({ length: 2 }, () => [{ id: 6685 }, { id: 6685 }, { id: 3024 }, { id: 3024 }]).flat(),
      ...Array.from({ length: 2 }, () => [{ id: 6685 }, { id: 6685 }, { id: 13441 }, { id: 13441 }]).flat(),
      { id: 13441 }, // Anglerfish
      { id: 22081 }, // Locator orb for Green ball Redemption (Verzik Vitur - phase 3).
      { id: 25818 }, // Book of the Dead
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// Tumeken's Warden from the enrage to the last row, from
// https://oldschool.runescape.wiki/w/Tombs_of_Amascut/Strategies?oldid=15434007: weapons from its "Wardens
// (Phase 3/4)" and "Wardens (Phase 3/4 specials)" tables, armour from the "Example setups" column named at
// each set. The columns pack for the whole raid; these sets leave out what only the earlier rooms or the
// Warden's core use. The Warden stands against the last row, so every style reaches him. Every set wears
// the Lightbearer, which the Example setups' notes encourage over a damage ring, for the special energy,
// and carries its column's Book of the dead and thrall runes (he is not immune to thralls:
// /w/Tumeken%27s_Warden?oldid=15430751).
//
// Healing and restoring come from the raid's own supplies: ambrosia, which the page's Enrage phase section
// advises, nectar (the raid's brew) beside it, and Tears of Elidinis (its restore) in place of the columns'
// Sanfew serums and super restores. The page does not recommend brewing here, for the stats it drains; the
// boost, smelling salts, puts them back every 25 ticks. The raid hands these out in small bundles (its
// Nexus section: Life has 5 nectars, 5 Tears and 1-2 ambrosias, Power 2 salts and 1 liquid adrenaline), so
// the larger counts below are for practice repetitions, not one raid's supplies. Ambrosia is column 1 and
// nectar column 2, Tears columns 3-4, and the book and rune pouch are bottom-right.

/** Rows of an ambrosia and a nectar in columns 1-2 beside two Tears of Elidinis in columns 3-4. */
const wardensSupplyRows = (rows: number) =>
  Array.from({ length: rows }, () => [
    { id: AMBROSIA },
    { id: NECTAR },
    { id: TEARS_OF_ELIDINIS },
    { id: TEARS_OF_ELIDINIS },
  ]).flat();

const AMBROSIA = 27347; // Ambrosia (2)
const NECTAR = 27315; // Nectar (4)
const TEARS_OF_ELIDINIS = 27327; // Tears of Elidinis (4)
const SMELLING_SALTS = { id: 27343 }; // Smelling salts (2)
const LIQUID_ADRENALINE = { id: 27339 }; // Liquid adrenaline (2)
const KERIS_PARTISAN_OF_THE_SUN = { id: 27291 };

const BOOK_OF_THE_DEAD = { id: 25818 };
const DIVINE_RUNE_POUCH = { id: 27281 };

const wardensShadowEquipment = {
  head: 21018, // Ancestral hat
  cape: 21791, // Imbued Saradomin cape
  amulet: 12002, // Occult necklace
  weapon: 27275, // Tumeken's shadow (two-handed, so no shield)
  body: 21021, // Ancestral robe top
  legs: 21024, // Ancestral robe bottom
  hands: 31106, // Confliction gauntlets
  boots: 31097, // Avernic treads (max)
  ring: 25975, // Lightbearer
};

/** The columns' divine pouch: fire, blood, aether and death. */
const WARDENS_SUPPLIES: CombatSupplies = {
  equippedAmmo: null,
  quiverAmmo: null,
  runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
  blowpipe: null,
  selectedSpell: null,
  spellbook: 'arceuus',
};

EQUIPMENT_PRESETS.wardens = {
  max: {
    // "Max/Expert+" column with its magic gear worn: Tumeken's shadow is the Phase 3/4 table's first
    // weapon, the Twisted bow its second and the Zaryte crossbow its first special.
    name: 'Max (Shadow)',
    equipment: wardensShadowEquipment,
    // The Zaryte crossbow special and its ranged armour zig-zag through slots 1, 5, 2, 6 and 3, the Sun
    // Keris follows at slot 7, and the Twisted bow for the same armour is the off-weapon in column 4. The
    // worn Shadow is two-handed, so no off-hand drops and no slot is free.
    inventory: parseInventoryFromSetup([
      { id: 26374 }, // Zaryte crossbow
      { id: 27238 }, // Masori body (f)
      { id: 28951 }, // Dizana's quiver
      { id: 20997 }, // Twisted bow (off-weapon, outside the zig-zag)
      { id: 33639 }, // Necklace of rupture
      { id: 27241 }, // Masori chaps (f)
      KERIS_PARTISAN_OF_THE_SUN,
      SMELLING_SALTS,
      LIQUID_ADRENALINE,
      { id: AMBROSIA },
      { id: TEARS_OF_ELIDINIS },
      { id: TEARS_OF_ELIDINIS },
      ...wardensSupplyRows(3),
      { id: AMBROSIA },
      { id: NECTAR },
      BOOK_OF_THE_DEAD,
      DIVINE_RUNE_POUCH,
    ]),
    supplies: {
      ...WARDENS_SUPPLIES,
      equippedAmmo: { id: 21944 }, // Ruby dragon bolts (e), for the crossbow
      quiverAmmo: { id: 33595 }, // Seeking dragon arrow, for the bow
    },
  },
  mid: {
    // "Bowfa+Ayak/Expert+" column with its ranged gear worn; the Phase 3/4 table ranks its Bow of
    // Faerdhinen and Eye of Ayak together. The column's boots are its melee pair.
    name: 'Mid (Bow of Faerdhinen)',
    equipment: {
      head: 23971, // Crystal helm
      cape: 28951, // Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 25865, // Bow of Faerdhinen (two-handed, so no shield)
      body: 23975, // Crystal body
      legs: 23979, // Crystal legs
      hands: 7462, // Barrows gloves
      boots: 13239, // Primordial boots
      ring: 25975, // Lightbearer
    },
    // Rows 1-2: the magic switch in zig-zag order, with the Mage's book last. The bow then drops the book
    // back into slot 8, which it left empty, so no slot is kept free. The specials zig-zag on through
    // slots 9, 13 and 10, the Defence-reducing godsword first.
    inventory: parseInventoryFromSetup([
      { id: 31113 }, // Eye of Ayak
      { id: 12002 }, // Occult necklace
      { id: 26245 }, // Virtus robe bottom
      { id: 26241 }, // Virtus mask
      { id: 31106 }, // Confliction gauntlets
      { id: 26243 }, // Virtus robe top
      { id: 21791 }, // Imbued Saradomin cape
      { id: 6889 }, // Mage's book
      { id: 11804 }, // Bandos godsword (Defence-reduction special)
      KERIS_PARTISAN_OF_THE_SUN,
      SMELLING_SALTS,
      LIQUID_ADRENALINE,
      { id: 27690 }, // Voidwaker
      { id: AMBROSIA },
      { id: TEARS_OF_ELIDINIS },
      { id: TEARS_OF_ELIDINIS },
      ...wardensSupplyRows(2),
      { id: AMBROSIA },
      { id: NECTAR },
      BOOK_OF_THE_DEAD,
      DIVINE_RUNE_POUCH,
    ]),
    supplies: { ...WARDENS_SUPPLIES, equippedAmmo: { id: 22947 } }, // Rada's blessing 4
  },
  budget: {
    // "Hybrid/Normal" column with its ranged gear worn. The simulator cannot attack with its Dragon
    // crossbow, so this uses the Phase 3/4 table's next row, the Rune crossbow, which the "Minimum" column
    // carries. That fires no dragon bolts, so its bolts are the Minimum column's Ruby bolts (e). Neither
    // column has a Sun Keris.
    name: 'Budget (Rune Crossbow)',
    equipment: {
      head: 12931, // Serpentine helm
      cape: 22109, // Ava's assembler
      amulet: 19547, // Necklace of anguish
      weapon: 9185, // Rune crossbow
      body: 29031, // Eclipse moon chestplate
      shield: 21000, // Twisted buckler
      legs: 29033, // Eclipse moon tassets
      hands: 7462, // Barrows gloves
      boots: 11840, // Dragon boots
      ring: 25975, // Lightbearer
    },
    // The godsword is the only switch, so it takes slot 1 with the one free slot under it.
    inventory: parseInventoryFromSetup([
      { id: 11804 }, // Bandos godsword (Defence-reduction special, two-handed)
      SMELLING_SALTS,
      LIQUID_ADRENALINE,
      { id: TEARS_OF_ELIDINIS },
      null, // Free: the Twisted buckler lands here, under the godsword, when the godsword is equipped
      { id: AMBROSIA },
      { id: TEARS_OF_ELIDINIS },
      { id: TEARS_OF_ELIDINIS },
      ...wardensSupplyRows(4),
      { id: AMBROSIA },
      { id: NECTAR },
      BOOK_OF_THE_DEAD,
      { id: 12791 }, // Rune pouch
    ]),
    supplies: {
      ...WARDENS_SUPPLIES,
      equippedAmmo: { id: 9242 }, // Ruby bolts (e)
      // The column's standard pouch: a greater thrall's fire, blood and cosmic runes.
      runePouch: { kind: 'standard', slots: [{ id: RUNE.fire }, { id: RUNE.blood }, { id: RUNE.cosmic }] },
    },
  },
  melee: {
    // "Max/Expert+" column with its melee gear worn. The Phase 3/4 table lists no melee weapon, so the
    // specials are the Melee tab's: the Elder maul, which its note calls more consistent than the
    // godsword against the enraged Warden, and the Voidwaker.
    name: "Max Melee (Osmumten's Fang)",
    equipment: {
      head: 26382, // Torva full helm
      cape: 21295, // Infernal cape
      amulet: 29801, // Amulet of rancour
      weapon: 26219, // Osmumten's fang
      body: 26384, // Torva platebody
      shield: 22322, // Avernic defender
      legs: 26386, // Torva platelegs
      hands: 22981, // Ferocious gloves
      boots: 31097, // Avernic treads (max)
      ring: 25975, // Lightbearer
    },
    // The two-handed maul takes slot 1 with the one free slot under it; the one-handed specials follow
    // in slots 2 and 6 and keep the defender on.
    inventory: parseInventoryFromSetup([
      { id: 21003 }, // Elder maul (Defence-reduction special, two-handed)
      { id: 27690 }, // Voidwaker
      SMELLING_SALTS,
      LIQUID_ADRENALINE,
      null, // Free: the Avernic defender lands here, under the maul, when the maul is equipped
      KERIS_PARTISAN_OF_THE_SUN,
      { id: TEARS_OF_ELIDINIS },
      { id: TEARS_OF_ELIDINIS },
      ...wardensSupplyRows(4),
      { id: AMBROSIA },
      { id: NECTAR },
      BOOK_OF_THE_DEAD,
      DIVINE_RUNE_POUCH,
    ]),
    supplies: WARDENS_SUPPLIES,
  },
  dehydration: {
    // Dehydration blocks ambrosia, nectar and brews, so Tumeken's Light, the Sun Keris special, is the
    // heal: 75% energy, or 37.5% under liquid adrenaline, and 50 prayer. The page's Nexus section calls
    // the adrenaline "crucial" for it, and its notes give the "Max/Expert+" column for these runs. That
    // column's magic gear is worn, without the Zaryte crossbow switch: the energy goes to healing.
    name: 'Dehydration (Sun Keris)',
    equipment: wardensShadowEquipment,
    // The Keris is the only switch, in slot 1; the worn Shadow is two-handed, so no slot is free. The
    // prayer it costs comes back from the raid's own Blessed crystal scarabs and Tears of Elidinis. The
    // four adrenalines, like the eighteen Tears (a Life bundle has five), are for practice repetitions.
    inventory: parseInventoryFromSetup([
      KERIS_PARTISAN_OF_THE_SUN,
      SMELLING_SALTS,
      LIQUID_ADRENALINE,
      LIQUID_ADRENALINE,
      LIQUID_ADRENALINE,
      LIQUID_ADRENALINE,
      { id: 27335 }, // Blessed crystal scarab (2)
      { id: 27335 }, // Blessed crystal scarab (2)
      ...Array.from({ length: 18 }, () => ({ id: TEARS_OF_ELIDINIS })),
      BOOK_OF_THE_DEAD,
      DIVINE_RUNE_POUCH,
    ]),
    supplies: WARDENS_SUPPLIES,
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// Doom of Mokhaiotl, delve 8. The two sets are the Inventory setups tabs of
// https://oldschool.runescape.wiki/w/Doom_of_Mokhaiotl/Strategies?oldid=15434940, Max Ranged first as
// the page has them, each carrying the tab's whole inventory. Where the page pictures an item the
// simulator cannot use, the page's own alternative stands in:
//   - Darklight is not verified. The Larvae tab lists "Darklight, Arclight or Emberlight";
//     Arclight is not either, so both sets carry Emberlight.
//   - Slayer's staff (e) is not verified. The tab asks for "any staff that can auto-cast
//     demonbane spells", Superior Demonbane rather than Dark: both sets carry the Purging staff.
//   - Rosewood blowpipe (Budget) cannot attack here. The notes ask for the "best available
//     blowpipe" and the Summary's budget route names "a toxic blowpipe".
//   - The Teleport to house tablet and the Mokhaiotl waystone are teleports the simulator does not
//     have: each is one more Anglerfish.
// Holy water, the page's one-hit answer to ranged larvae, is an unverified weapon in the simulator; neither
// tab carries it, and the Scorching bow answers ranged larvae instead.
//
// Layout, the same in both: the worn bow is two-handed and no switch brings an off-hand, so every
// switch swaps in place and no slot is kept free. Each switch is one weapon, zig-zagging from slot 1
// (1, 5, 2, 6, 3, 7): the demonbane weapons for the shield and its larvae first, then the melee
// punish, then the special, then the off-weapon. Boosts fill the rest of rows 1-2 and run on into
// row 3, restores take columns 3-4 and brews columns 1-2, the Anglerfish follow the restores, and the
// utilities are bottom-right.

// Max Ranged tab. The page pictures the Zaryte crossbow and Book of the Dead worn, for the crossbow
// special that opens delves 1 to 4, and the Twisted bow in the inventory. Its Summary has delves 5 to
// 8+ open without it, so delve 8 loads with the Twisted bow worn and the crossbow carried as the
// special. The Book of the Dead takes the house tablet's place among the utilities. The pictured
// Noxious halberd works with the limitations listed in the equipment panel.
const doomMaxRangedInventory = parseInventoryFromSetup([
  { id: 29591 }, // 1 Scorching bow (demonbane; the shield and ranged larvae)
  { id: 29594 }, // 2 Purging staff (the tab's Slayer's staff (e); autocasts Superior Demonbane at magic larvae)
  { id: 26374 }, // 3 Zaryte crossbow (special attack, ruby bolts (e) from the quiver)
  { id: 23733 }, // 4 Divine ranging potion(4)
  { id: 29589 }, // 5 Emberlight (the tab's Darklight; demonbane melee for melee larvae)
  { id: 22325 }, // 6 Scythe of Vitur (melee punish; the notes' choice below delve 13)
  { id: 29796 }, // 7 Noxious halberd (off-weapon: the melee punish from two tiles)
  { id: 2444 }, // 8 Ranging potion(4)
  { id: 2444 }, // 9 Ranging potion(4)
  { id: 29824 }, // 10 Extended anti-venom+(4)
  { id: 3024 }, // 11 Super restore(4)
  { id: 3024 }, // 12 Super restore(4)
  { id: 6685 }, // 13 Saradomin brew(4)
  { id: 6685 }, // 14 Saradomin brew(4)
  { id: 3024 }, // 15 Super restore(4)
  { id: 3024 }, // 16 Super restore(4)
  { id: 6685 }, // 17 Saradomin brew(4)
  { id: 6685 }, // 18 Saradomin brew(4)
  { id: 3024 }, // 19 Super restore(4)
  ANGLERFISH, // 20
  { id: 6685 }, // 21 Saradomin brew(4)
  { id: 6685 }, // 22 Saradomin brew(4)
  ANGLERFISH, // 23
  ANGLERFISH, // 24
  { id: 6685 }, // 25 Saradomin brew(4)
  ANGLERFISH, // 26 in place of the Mokhaiotl waystone
  { id: 25818 }, // 27 Book of the Dead
  { id: 27281 }, // 28 Divine rune pouch
]);

// Budget tab, as pictured: the Scorching bow worn with Amethyst arrows, so the demonbane switches are
// the Emberlight and the Purging staff alone.
const doomBudgetInventory = parseInventoryFromSetup([
  { id: 29589 }, // 1 Emberlight (the tab's Darklight; demonbane melee for melee larvae)
  { id: 23987 }, // 2 Crystal halberd (melee punish, with its special attack)
  { id: 23733 }, // 3 Divine ranging potion(4)
  { id: 2444 }, // 4 Ranging potion(4)
  { id: 29594 }, // 5 Purging staff (the tab's Slayer's staff (e); autocasts Superior Demonbane at magic larvae)
  { id: 12926 }, // 6 Toxic blowpipe (off-weapon; the tab's Rosewood blowpipe)
  { id: 2444 }, // 7 Ranging potion(4)
  { id: 29824 }, // 8 Extended anti-venom+(4)
  { id: 6685 }, // 9 Saradomin brew(4)
  { id: 6685 }, // 10 Saradomin brew(4)
  { id: 3024 }, // 11 Super restore(4)
  { id: 3024 }, // 12 Super restore(4)
  { id: 6685 }, // 13 Saradomin brew(4)
  { id: 6685 }, // 14 Saradomin brew(4)
  { id: 3024 }, // 15 Super restore(4)
  { id: 3024 }, // 16 Super restore(4)
  { id: 6685 }, // 17 Saradomin brew(4)
  { id: 6685 }, // 18 Saradomin brew(4)
  { id: 3024 }, // 19 Super restore(4)
  ANGLERFISH, // 20
  { id: 6685 }, // 21 Saradomin brew(4)
  ANGLERFISH, // 22
  ANGLERFISH, // 23
  ANGLERFISH, // 24
  ANGLERFISH, // 25 in place of the Teleport to house tablet
  { id: 29893 }, // 26 Pendant of Ates
  { id: 25818 }, // 27 Book of the Dead
  { id: 27281 }, // 28 Divine rune pouch
]);

EQUIPMENT_PRESETS.doom = {
  max_tbow: {
    name: 'Max (Twisted bow)',
    equipment: {
      head: 27235, // Masori mask (f)
      cape: 28951, // Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 20997, // Twisted bow (two-handed, so no shield)
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 25975, // Lightbearer
    },
    inventory: doomMaxRangedInventory,
    supplies: {
      equippedAmmo: { id: 33595 }, // Seeking dragon arrow
      quiverAmmo: { id: 9242 }, // Ruby bolts (e), in Dizana's quiver for the Zaryte crossbow
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH, // The tab's pouch: Death, Aether, Blood and Fire runes
      blowpipe: null,
      selectedSpell: 'Superior Demonbane', // Purging staff autocast
      spellbook: 'arceuus',
    },
  },
  budget_scorching_bow: {
    name: 'Budget (Scorching bow)',
    equipment: {
      head: 11664, // Void ranger helm
      cape: 22109, // Ava's assembler
      amulet: 19547, // Necklace of anguish
      weapon: 29591, // Scorching bow (two-handed, so no shield)
      body: 13072, // Elite void top
      legs: 13073, // Elite void robe
      hands: 8842, // Void knight gloves
      boots: 29806, // Aranea boots
      ring: 25975, // Lightbearer
    },
    inventory: doomBudgetInventory,
    supplies: {
      equippedAmmo: { id: 21326 }, // Amethyst arrow
      quiverAmmo: null,
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH, // The tab's pouch: Death, Aether, Blood and Fire runes
      blowpipe: { id: 25849 }, // Amethyst dart (assumed; the page does not name the darts)
      selectedSpell: 'Superior Demonbane', // Purging staff autocast
      spellbook: 'arceuus',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

EQUIPMENT_PRESETS.xarpus = {
  // Theatre of Blood Strategies, "Recommended equipment for Melee" and "Xarpus":
  // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605
  // The Verzik set's worn gear. The blowpipe is for ranging the poison phase from the walls.
  max_scythe: {
    name: 'Max (Scythe)',
    equipment: { ...EQUIPMENT_PRESETS.verzik.max_scythe.equipment },
    // The Defence specials zig-zag down column 1 (maul, godsword), then the claws; the blowpipe is
    // the off-weapon in column 4. Brews fill columns 1-2 and restores 3-4, the utilities bottom-right.
    inventory: parseInventoryFromSetup([
      { id: 21003 }, // Elder maul
      { id: 13652 }, // Dragon claws
      { id: 23685 }, // Divine super combat potion(4)
      { id: 12926 }, // Toxic blowpipe
      { id: 11804 }, // Bandos godsword
      { id: 12625 }, // Stamina potion(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      ...Array.from({ length: 3 }, () => [{ id: 6685 }, { id: 6685 }, { id: 3024 }, { id: 3024 }]).flat(),
      ...Array.from({ length: 6 }, () => ({ id: 13441 })), // Anglerfish
      { id: 25818 }, // Book of the Dead
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 22947 }, // Rada's blessing 4
      quiverAmmo: null,
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
      blowpipe: { id: 11230 }, // Dragon dart
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  // The Range tab and the Range role's inventory of the same page: "A Twisted bow is powerful for [...] Xarpus", with the
  // Ascension crossbows beside it for once his Defence is gone. Masori (f), which the tab lists for the body and legs, is
  // worn whole instead of the tab's Elite Void: he keeps +160 ranged defence, and the bow does more in it. The tab names
  // no ring; the Venator is the ranged one.
  max_tbow: {
    name: 'Max (Twisted bow)',
    equipment: {
      head: 27235, // Masori mask (f)
      cape: 28955, // Blessed Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 20997, // Twisted bow
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 28310, // Venator ring
    },
    // Laid out as the Scythe set, with the crossbows as the off-weapon in column 4.
    inventory: parseInventoryFromSetup([
      { id: 21003 }, // Elder maul
      { id: 13652 }, // Dragon claws
      { id: 23733 }, // Divine ranging potion(4)
      { id: 34681 }, // Ascension crossbows
      { id: 11804 }, // Bandos godsword
      { id: 12625 }, // Stamina potion(4)
      { id: 3024 }, // Super restore(4)
      { id: 3024 }, // Super restore(4)
      ...Array.from({ length: 3 }, () => [{ id: 6685 }, { id: 6685 }, { id: 3024 }, { id: 3024 }]).flat(),
      ...Array.from({ length: 6 }, () => ({ id: 13441 })), // Anglerfish
      { id: 25818 }, // Book of the Dead
      { id: 27281 }, // Divine rune pouch
    ]),
    supplies: {
      equippedAmmo: { id: 34696 }, // Diamond ascension bolts (e), for the crossbows
      quiverAmmo: { id: 33595 }, // Seeking dragon arrow, for the bow
      runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'arceuus',
    },
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

/** What every Sotetseg set carries after its one switch. */
const SOTETSEG_SUPPLIES = [
  { id: 21003 }, // Elder maul
  { id: 13652 }, // Dragon claws
  { id: 23685 }, // Divine super combat potion(4)
  { id: 3024 }, // Super restore(4)
  { id: 3024 },
  { id: 6685 }, // Saradomin brew(4)
  { id: 6685 },
  { id: 3024 },
  { id: 12625 }, // Stamina potion(4)
  { id: 6685 },
  { id: 6685 },
  { id: 385 }, // Shark
  { id: 385 },
  { id: 4417 }, // Guthix rest(4)
  { id: 4417 },
  { id: 11090 }, // Phoenix necklace
  { id: 11090 },
  { id: 385 },
  { id: 385 },
  { id: 25818 }, // Book of the Dead
  { id: 27281 }, // Divine rune pouch
];
const SOTETSEG_COMBAT_SUPPLIES: CombatSupplies = {
  equippedAmmo: { id: 33595 }, // Seeking dragon arrow
  quiverAmmo: null,
  runePouch: ARCEUUS_DIVINE_RUNE_POUCH,
  blowpipe: null,
  selectedSpell: null,
  spellbook: 'arceuus',
};

/** The set each start opens in (`EncounterDescriptor.defaultPreset`). */
export const SOTETSEG_START_PRESETS = { range: 'max_scythe', melee: 'melee_start', maze: 'melee_start' } as const;

EQUIPMENT_PRESETS.sotetseg = {
  // Worn: what the players of a recorded team shoot him in from the entrance, before they change to the Scythe set of
  // Theatre of Blood Strategies on the run to him (docs/encounters/sotetseg-facts-spec.md, "The start").
  max_scythe: {
    name: 'Range Start',
    equipment: {
      head: 11664, // Void ranger helm
      cape: 28955, // Blessed Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: 20997, // Twisted bow
      body: 13072, // Elite void top
      legs: 13073, // Elite void robe
      hands: 8842, // Void knight gloves
      boots: 31097, // Avernic treads (max)
      ring: 28307, // Ultor ring
    },
    // The one switch, to melee, zig-zags from slot 1 to 4: Scythe, cape, chest, legs, amulet, gloves, helm. The specials
    // follow it, then the boost. Brews in columns 1-2, and the Guthix rests beside two Phoenix necklaces: a ball tick
    // eaten with a rest leaves few enough hitpoints to set one off. The utilities are bottom-right. The bow is
    // two-handed, so nothing drops and there is no free slot.
    inventory: parseInventoryFromSetup([
      { id: 22325 }, // Scythe of Vitur
      { id: 30779 }, // Radiant oathplate chest
      { id: 29801 }, // Amulet of rancour
      { id: 28254 }, // Sanguine torva full helm
      { id: 24224 }, // Infernal cape (l)
      { id: 30781 }, // Radiant oathplate legs
      { id: 22981 }, // Ferocious gloves
      ...SOTETSEG_SUPPLIES,
    ]),
    supplies: SOTETSEG_COMBAT_SUPPLIES,
  },
  // The same set, already changed into melee: the bow and its Void take the slots the melee pieces came from.
  melee_start: {
    name: 'Melee Start',
    equipment: {
      head: 28254, // Sanguine torva full helm
      cape: 24224, // Infernal cape (l)
      amulet: 29801, // Amulet of rancour
      weapon: 22325, // Scythe of Vitur
      body: 30779, // Radiant oathplate chest
      legs: 30781, // Radiant oathplate legs
      hands: 22981, // Ferocious gloves
      boots: 31097, // Avernic treads (max)
      ring: 28307, // Ultor ring
    },
    inventory: parseInventoryFromSetup([
      { id: 20997 }, // Twisted bow
      { id: 13072 }, // Elite void top
      { id: 33639 }, // Necklace of rupture
      { id: 11664 }, // Void ranger helm
      { id: 28955 }, // Blessed Dizana's quiver
      { id: 13073 }, // Elite void robe
      { id: 8842 }, // Void knight gloves
      ...SOTETSEG_SUPPLIES,
    ]),
    supplies: SOTETSEG_COMBAT_SUPPLIES,
  },
  naked: NO_EQUIPMENT_FALLBACK,
};

// Derive every real set's requirements from the items it uses (see itemRequirements.ts),
// so a set is only selectable when the player can wield/wear all of its gear. The
// No-Equipment fallback stays requirement-free by design.
for (const group of new Set(Object.values(EQUIPMENT_PRESETS))) {
  for (const [key, preset] of Object.entries(group)) {
    if (preset.isFallback) {
      continue;
    }
    group[key] = { ...preset, requirements: computeSetRequirements(preset.equipment, preset.inventory) };
  }
}
