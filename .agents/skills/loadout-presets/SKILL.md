---
name: loadout-presets
description: Add, change or re-lay out an encounter loadout preset in src/data/playerPresets.ts, covering its sourcing, worn gear, inventory layout (swap clusters, zig-zag click order, specials, supplies, utilities), supplies and the per-encounter preset tests.
---

# Loadout presets

A preset loads what a real player of that account type brings into the fight, ready to play. The
rules live in [`docs/design/loadout-presets.md`](../../../docs/design/loadout-presets.md): which
presets exist, what goes in them, and the inventory layout. This guide is the working path. Read
the rules first; when this guide and the rules disagree, the rules win, so fix this guide.

Presets are `EncounterPreset` entries in
[`src/data/playerPresets.ts`](../../../src/data/playerPresets.ts) (`EQUIPMENT_PRESETS`, keyed by
encounter). Inventories are written with `parseInventoryFromSetup` in slot order: slot 1 is
top-left, four to a row, slot 28 bottom-right; `null` is a free slot.

## The working path

1. **Source it.** Take the setup from the encounter's OSRS Wiki strategy page and cite the page
   (with `oldid`) and the tab or row beside the preset. A community replica or maintainer setup
   copies its source slot for slot instead, is cited as one, and skips the layout steps below.
2. **Check every item works.** Each id must resolve in the item catalog and each weapon must pass
   `describeWeaponVerificationGaps` in
   [`equipmentSupport.ts`](../../../src/data/equipmentSupport.ts). Substitute the wiki's next
   listed alternative and say so in a comment. An item with nothing that works in its place (a
   teleport tablet, the Awakener's orb) becomes one more main food or restore, not an empty slot.
3. **Wear the main style.** Equip the fight's main weapon and armour (or the opening
   Defence-reducing special, as Great Olm does).
4. **List the swaps before placing anything.** Write down each thing the player does with the
   inventory: each style switch, each special, each ring or amulet swap. A swap is everything
   equipped in one go. A weapon used only in certain armour belongs to that armour's swap and leads
   it (the Leviathan Webweaver bow with elite Void). This step decides the clusters; most layout
   mistakes come from grouping by item type instead.
5. **Place the gear, in the guide's order:**
   - the most-used switch at slot 1, zig-zagging 1, 5, 2, 6, 3, 7, 4, 8, weapon first, then the
     biggest gain;
   - a free slot only if a switch equips a two-handed weapon while an off-hand is worn (it drops
     the off-hand), and then directly under that two-handed weapon, with the armour zig-zagging on
     from the next column. A worn two-handed weapon, or a one-handed weapon plus off-hand switch,
     needs no free slot: every piece swaps in place;
   - specials continue the zig-zag straight after, with the Defence-reducing special first;
   - off-weapons and one-way switches outside the zig-zag, normally column 4;
   - jewellery swaps beside the style they belong to.
6. **Place utilities**, bottom-right from slot 28 (rune pouch, heart, teleports).
7. **Fill supplies:** boosts first, then brews in columns 1-2 and restores in columns 3-4, with
   combo food (karambwan, halibut) directly under its anglerfish. If it runs past 28, drop
   supplies, never a switch.
8. **Set `supplies`** to match what is carried: ammo, quiver, blowpipe darts, rune pouch runes and
   the spellbook they need.
9. **Comment the layout** beside the inventory in a sentence or two: which slots each cluster
   takes and anything unusual. Keep the derivation short; the rules are in the guide.

## Tests

Each encounter has a preset test in [`src/data/__tests__/`](../../../src/data/__tests__/)
(`<encounter>PlayerPresets.test.ts`). Pin the layout you chose there: the cluster in zig-zag
order, the free off-hand slot, the specials, the supply columns, combo food under its fish and the
utilities. A replica or maintainer setup is pinned to its source (a maintainer setup through
`importInventorySetup`) instead. When adding or removing a preset, update the preset count in
[`src/types/__tests__/playerPresets.test.ts`](../../../src/types/__tests__/playerPresets.test.ts).

Before moving slots in a shipped preset, search for consumers that read it by position:
`rg -n "EQUIPMENT_PRESETS" src/training src/__tests__`. Training content looks items up by id
where it can, but a lesson's controls may name an `inventoryIndex`. A recording stores its own
starting inventory, so re-laying out a preset does not need a `replayVersion` bump.

Run `npx vitest run <the encounter's preset test>` and the tests of any consumer found above, then
`npm run typecheck`.
