# Loadout presets

Rules for the encounter loadout presets in [`src/data/playerPresets.ts`](../../src/data/playerPresets.ts)
(`EQUIPMENT_PRESETS`). A preset should load exactly what a real player of that account type
brings into the fight, ready to play: the gear for the fight's main style worn, and every switch
sitting where a player would keep it. Follow every rule below when adding or changing a preset. The
[loadout preset guide](../../.agents/skills/loadout-presets/SKILL.md) walks through applying them.

## Which presets exist

- **Source every setup.** Build presets from the encounter's OSRS Wiki strategy page (its gear
  tables, inventory images and notes). Cite the page and the tab or row beside each preset. Do not
  invent setups.
- **One preset per distinct, common account type.** A tier earns a preset only when its gear
  differs meaningfully (a different main weapon or armour set). Setups a few items apart do not:
  players can edit those themselves.
- **Only what the simulator covers.** A preset exists only if it helps in a fight the simulator
  actually has. For example, the Colosseum's Sol Heredit sets are built for Sol alone; a setup for
  the waves belongs only because the simulator now runs waves 1-11 too.
- **Name presets by tier and main weapon**, e.g. `Max (Scythe)`, `Budget (Tentacle)`,
  `Ironman (Zombie Axe)`. Keep the shared `naked` fallback last.
- **The first preset is the default loadout.** A new player starts in it, so it must suit the
  encounter's default setup (for the Colosseum, a direct Sol start). An encounter whose default
  depends on its setup names it instead (`EncounterDescriptor.defaultPreset`): the Colosseum's is
  `Max (Shadow)` for a wave 1-11 start and `Max (Scythe)` for a direct Sol start
  (`COLOSSEUM_DEFAULT_PRESETS`). When the player changes the setup so that the default moves (a
  start-wave pick in the configurer or Practice, or a link such as `/sol-heredit` that enters wave
  12), a worn unmodified shipped set (any of them) switches to the new default, and an entry starts
  in it; a custom loadout (edited, imported or one of the player's saved presets) never does. A
  change that leaves the default in place, such as wave 3 to wave 7, changes nothing, and Reset to
  defaults and its Undo change no gear. With nothing saved the player wears the setup's default,
  which a Reset to defaults that would move it saves first.

### Sections

A preset may name a `section`. The picker lists unsectioned presets first, then folds each section
under its own heading, in the order the presets declare them. A section is open while it holds
the worn set or the setup's default set (`EncounterDescriptor.defaultPreset`), and closed otherwise
until the player opens it.

- **Inferno**: the community replicas sit in `Speedrun`.
- **Colosseum**: every set is in `Sol Heredit` or `Waves` (`COLOSSEUM_PRESET_SECTIONS`). A start at
  waves 1-11 opens Waves; a direct Sol start (wave 12) opens Sol Heredit. Sol-only sets go in Sol
  Heredit and full-run sets in Waves. Each start's default set is in its own section, so with the
  default worn only that section is open.

### Community replicas

A preset may instead copy a community player's published setup: a screenshot whose source and date
are cited beside the preset (the Inferno `S65 Ancients` and `First cape: Tbow` sets copy one player's).
A replica is placed after the wiki sets and keeps the screenshot as shown: the worn gear, every
inventory slot in its row-major order, and the rune pouch. It is therefore exempt from the
**Inventory layout** rules below. Every other rule still applies. Where a shown item is not
supported, put the nearest supported equivalent in the same slot and say so in a comment; where
nothing equivalent exists, leave the slot empty and say so. Check the worn items against the
screenshot's equipment-bonus totals.

A **maintainer setup** is the same kind of replica, copied from the maintainers' own RuneLite
Inventory Setups export rather than a screenshot. It is cited as a maintainer setup, without player
names, and its test pins it to the export through `importInventorySetup`, so the ids need no
bonus check. The Colosseum's `Max (Shadow)` is one.

## What goes in a preset

- **Wear the main style for the fight.** If the fight is melee (Sol Heredit), the melee weapon and
  armour are worn when the preset loads. A fight that opens on a Defence-reducing special may
  hold that weapon instead: the Great Olm sets load in melee armor with their Elder maul or BGS,
  and carry the main melee weapon (with its defender, if it takes one) as a switch.
- **Carry the whole run inventory.** Include every switch and supply the tier actually brings (the
  wiki's full inventory for that setup), not a trimmed subset. Gear moved off the body to make
  room for the worn style goes into the inventory.
- **Every item must work in the simulator.** It must resolve in the item catalog, and a weapon
  must pass weapon verification (`describeWeaponVerificationGaps` in
  [`equipmentSupport.ts`](../../src/data/equipmentSupport.ts)); an unverified weapon may have the
  wrong animation or lack its passive, and one whose styles, ammunition or max hit we do not know cannot attack at all. If an item is not supported, use the wiki's next listed alternative for that slot and
  say so in a comment. An item with no working alternative (a teleport tablet, the Awakener's orb)
  is replaced by one more of the set's main food or restore, not left as an empty slot.
- **Supplies must match the weapons.** Set `supplies` to match what is carried: equipped and
  quiver ammo for bows, darts loaded in a blowpipe, rune pouch runes, and the spellbook those runes
  are for (for example Death Charge runes on Arceuus).
- **Requirements must fit the tier.** Every item's skill requirements must be at most 99, and
  realistic for the account the preset represents.

## Inventory layout

The inventory is 4 columns by 7 rows; slot 1 is top-left, slot 28 bottom-right.

- **Swaps return in place.** Equipping an item puts the item it replaces into the slot that was
  clicked. Keep each style's pieces together so swapping back is the same clicks again.
- **One swap, one cluster.** Build a cluster from what the player equips together in one go, not
  from item type. If a weapon is only used in a particular set of armour, the weapon belongs to that
  set's cluster and comes first, then the armour. It does not go in the specials row with its
  armour in a separate cluster. At Awakened Leviathan, for example, the enrage swap is the Webweaver
  bow worn with elite Void. The bow goes in slot 1 and the Void pieces follow it in the zig-zag,
  so a single run of clicks equips the whole switch and the same run swaps it back. Look at what each
  item is for: a weapon kept beside armour it never leaves is part of that armour's cluster.
- **Switch clusters at the top.** The style switched to most often goes first, top-left, in rows
  1-2. A style switch is usually at most 8 items, so it fits two rows.
- **Zig-zag click order.** A cluster is clicked down a column and across: slot 1, the slot below it
  (5), then slot 2, the slot below that (6), then 3, 7, 4, 8. The cluster is the main weapon first,
  then the armour and jewellery in order of how much they add (biggest gain first).
- **Off-weapons outside the zig-zag.** Other weapons for the same style used only in special cases
  (a Venator bow beside a twisted bow, a blowpipe beside a Bow of Faerdhinen) and one-way switches
  for another style (Eye of Ayak, trident) go in the spots left after the zig-zag, normally column 4,
  not inside it. A weapon that comes with its own armour switch is not an off-weapon: it leads that
  cluster (see **One swap, one cluster**).
- **A free slot only where an off-hand drops.** Equipping a two-handed weapon while an off-hand is
  worn (a defender, a book, any shield-slot item) puts the off-hand in the first free inventory slot.
  Only then does the inventory need a free slot, and then exactly one. If the worn weapon is already
  two-handed (a twisted bow, a scythe), nothing drops: every switch swaps in place, so the preset has
  no free slot. Equipping a one-handed weapon and its off-hand from the inventory needs none either:
  each piece takes the slot that was clicked, and when the two-handed weapon goes back on, the
  off-hand drops into the slot it came from, as long as no free slot comes before it. An empty slot with no such job wastes space: fill
  it with supplies.
- **Put that free slot directly under the two-handed weapon.** The off-hand then drops beside the
  weapon it came off with: the clicked two-handed weapon's slot receives the worn weapon, and the
  slot below it receives the off-hand. Swapping back is those same two slots, weapon then off-hand,
  before the rest of the cluster. So a cluster led by a two-handed weapon in slot 1 keeps slot 5 free
  and zig-zags its armour from slot 2 (2, 6, 3, 7, 4, 8). Leave no free slot before it, or the off-hand
  lands there instead. If several switches would drop the same off-hand, the slot goes under the
  first cluster's weapon. If the switch is a lone two-handed special or off-weapon (no armour), the
  slot goes under that weapon.
- **Keep that free slot with the gear.** The two-handed weapon that needs it sits in the top row of
  a two-row band (row 1, or row 3 for gear in rows 3-4), so the free slot below it stays among the
  gear and never sits among the supplies. If that weapon's turn in the zig-zag falls on a lower-row
  slot, it takes the top of the next column instead, and the next piece of gear (another special,
  then an off-weapon) fills the slot it skipped. Supplies fill it only when no gear is left.
- **Jewellery and other single swaps** sit next to the style they belong to (e.g. an amulet of
  blood fury swap next to the melee specials).
- **Special-attack weapons** used in whatever is already worn continue the zig-zag right after the
  last switch cluster, the Defence-reducing special first. After a full two-row switch that is
  row 3; after a short switch they fill the rest of rows 1-2, so gear stays together at the top and
  supplies never sit between a switch and its specials. A special that needs its own armour leads
  that armour's cluster instead (see **One swap, one cluster**).
- **Utility items go bottom-right.** Rune pouches, a saturated heart and similar always-carried
  utilities fill the bottom-right corner, slot 28 first, then 27.
- **Supplies fill the rest**, kept in a consistent pattern: boost potions first, then brews and
  restores, each type in its own two-column block: brews in columns 1-2 and restores in columns
  3-4, so a full row reads brew, brew, restore, restore. Never alternate them slot by slot. Where
  the counts or the boosts leave a partial row, keep each type to its own side as far as it goes
  (spare restores start the restore columns a row early; a last odd brew and restore share a row).
- **Combo food sits under its main food.** A karambwan or halibut goes directly below an
  anglerfish (or the set's main food), so a double eat is one click and then the slot below it.
- If the inventory runs past 28, drop supplies first, never a switch.

## Ironman presets

- **Only items an ironman can get at that tier.** Check how each item is obtained, not only
  whether it is tradeable. Respect skill requirements (an amulet of torture needs 98 Crafting for
  its zenyte amulet, so it does not belong in a mid-game ironman preset).
- **Keep the tier consistent.** A preset built around a mid-game weapon (zombie axe, used before 85
  Slayer gives an abyssal whip) should not carry late-game gear.
- **Prefer the wiki's ironman notes.** For example the Colosseum strategy page calls the trident of
  the swamp the magic switch "easiest to obtain for Ironmen" and says irons are "limited on blood
  shards".
- Ironman presets follow the same layout rules as every other preset.

## Tests

Each encounter with presets has a test (for Sol, `src/data/__tests__/solHereditPlayerPresets.test.ts`)
that checks:

- every item and supply resolves in the catalog;
- the inventory fits in 28 slots;
- the main weapon (or, for an opening special, the special weapon) is worn;
- each threat in the fight has an answer in the inventory;
- the layout rules above, such as utilities in the bottom-right (for wiki sets; community replicas
  are pinned to their screenshot, and maintainer setups to their export, instead).

The Colosseum's section split and its start-wave default are covered in
`src/components/__tests__/EncounterPanel.test.tsx` and `LoadoutPicker.test.tsx`; its start-wave
default loadout in `src/hooks/__tests__/useEncounterEquipment.test.ts` and `src/__tests__/App.test.tsx`.

`src/types/__tests__/playerPresets.test.ts` counts the real presets across all encounters; update
it when presets are added or removed.
