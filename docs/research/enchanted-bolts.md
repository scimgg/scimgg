# Enchanted bolts

What each enchanted bolt (e) does to an NPC, and what its effect shows and plays. The rules are in
`src/core/combat/player/enchantedBolts.ts`, the ids and cues in `src/data/enchantedBolts.ts`, and the
lines the equipment selector shows for the assumed parts in `AMMO_VERIFICATION_LIMITATIONS`
(`src/data/equipmentVerification.ts`). The crossbows themselves are in
[armadyl-zaryte-crossbows-tonalztics.md](./armadyl-zaryte-crossbows-tonalztics.md) and
[fractured-archive-weapons.md](./fractured-archive-weapons.md#ascension-crossbows-and-bolts).

Regular bolts are 9236–9245 and dragon bolts the even ids 21932–21950, both in the order opal, jade,
pearl, topaz, sapphire, emerald, ruby, diamond, dragonstone, onyx. The ascension bolts have a diamond
(34696) and an onyx (34708).

## Rules

"Ranged" is the player's current level, boosts and drains included. Every fraction is floored. The
Zaryte column is the Zaryte crossbow's passive
([/w/Zaryte_crossbow](https://oldschool.runescape.wiki/w/Zaryte_crossbow), rev 15382611).

| Bolt (wiki revision) | Chance | Rolled | Effect | Zaryte |
|---|---|---|---|---|
| [Opal](https://oldschool.runescape.wiki/w/Opal_bolts_(e)) (15182539) | 5% | before accuracy | adds Ranged / 10 | / 9 |
| [Pearl](https://oldschool.runescape.wiki/w/Pearl_bolts_(e)) (15364368) | 6% | before accuracy | adds Ranged / 20, or / 15 against a fiery target | / 18, / 13 |
| [Ruby](https://oldschool.runescape.wiki/w/Ruby_bolts_(e)) (15438030) | 6% | before accuracy | 20% of the target's hitpoints, up to 100 | 22%, up to 110 |
| [Diamond](https://oldschool.runescape.wiki/w/Diamond_bolts_(e)) (15421991) | 10% | before accuracy | rolls up to 115% of the max hit | 126% |
| [Dragonstone](https://oldschool.runescape.wiki/w/Dragonstone_bolts_(e)) (15327824) | 6% | on an accurate shot | adds 20% of Ranged; not on dragons or fiery targets | 22% |
| [Onyx](https://oldschool.runescape.wiki/w/Onyx_bolts_(e)) (15372871) | 11% | on an accurate shot | rolls up to 120% of the max hit, heals 25% of the damage; not on the undead | 132% |
| [Emerald](https://oldschool.runescape.wiki/w/Emerald_bolts_(e)) (15322913) | 55% | on an accurate shot | poison from 5 damage (severity 25, 75 in all) | from 6 (severity 27, 87 in all) |
| [Sapphire](https://oldschool.runescape.wiki/w/Sapphire_bolts_(e)) (15413880) | 25% | on an accurate shot | restores (target's Ranged / 10) / 8 prayer, floored at each step | none applied |
| [Jade](https://oldschool.runescape.wiki/w/Jade_bolts_(e)) (15364367) | | | no effect on monsters is documented; none modeled | |
| [Topaz](https://oldschool.runescape.wiki/w/Topaz_bolts_(e)) (15184484) | | | "can only be triggered while fighting other players" | |

- **Accuracy.** A ruby or diamond effect lands the shot. An opal or pearl one does not: "bonus damage is
  applied regardless of whether the accuracy roll succeeds" (pearl's page; Mod Ash there: "It affects
  damage only"), so a missed shot deals the bonus alone, with no minimum. That opal does the same is
  **assumed**.
- **Ruby.** Costs the player a tenth of their current hitpoints, and does nothing below 10 hitpoints.
- **Onyx.** The heal is a quarter of the shot's damage as launched, after the player's damage multipliers but
  before anything the target does to it: its hit cap, its remaining hitpoints, or an immunity as the shot
  lands. So it can be more than a quarter of the hitsplat, as with the other launch heals. "110% x 120%, avoiding
  rounding down at this step" (Mod Ash) is the Zaryte crossbow's 132%.
- **Dragonstone.** Does nothing to a target with the draconic or the fiery attribute. This is the wiki's DPS calculator's
  rule alone ([comparison](dps-calculator-comparison.md#rules-taken-from-it)): it has no effect on the
  Great Olm, the Hydra, a Wyrm and a Baby black dragon (draconic only), a Fire giant and a Pyrefiend (fiery only), or a
  Black dragon and Vorkath (both). It **contradicts** the wiki's
  [Monster attribute](https://oldschool.runescape.wiki/w/Monster_attribute) page, where the draconic attribute is
  "Immune to dragonfire if also Fiery", so only a target that is both would be immune. The game's own list is not known.
- **Fiery** targets are those of
  [/w/Fiery_(attribute)](https://oldschool.runescape.wiki/w/Fiery_(attribute)) (rev 15275310), which
  leaves out the TzHaar, the Great Olm, Zulrah and the Tormented Demons. No monster in
  `src/data/osrs/monsters.json` is fiery or undead yet.
- **Sapphire.** The Zaryte crossbow's page contradicts itself on a bonus, so its prose is followed and
  none is applied. The target's own prayer is not simulated. A target below 80 Ranged restores nothing;
  the effect still activates. The level is the one a drain leaves (policy: we have no source on a drained target).

Specials: *Armadyl Eye* doubles the chance. *Evoke* guarantees the effect on an accurate roll; where the
chance rolls before accuracy it still rolls first, so a missed Evoke can activate as an ordinary shot
would (a simulator reading). The ascension crossbows' chance is halved
([/w/Onyx_ascension_bolts_(e)](https://oldschool.runescape.wiki/w/Onyx_ascension_bolts_(e)), rev
15406633, gives 5.5%). The Kandarin diary's bonus is not modeled.

Yama's Contract of Glyphic Attenuation turns ruby and diamond effects off, and no other gem's
([yama-facts-spec.md § 2.3](../encounters/yama-facts-spec.md#23-glyphic-attenuation)).

Assumed, for want of any source:

- Onyx's heal is floored, and it and sapphire's prayer come on the shot's own tick, as the Sanguinesti
  staff's leech and the other launch heals do.
- Emerald does not activate, so shows nothing, on a target that cannot be poisoned. Its poison starts
  when the shot lands.
- Glyphic Attenuation turns the diamond ascension bolts' effect off like the other diamond bolts'.

## Graphics and sounds

An effect's sound plays beside the shot's own, and its graphic is on the target at height 0. Delays are
client cycles from the shot. Spotanim names are RuneLite's gameval
(BSD-2-Clause, `SpotanimID.java`, commit `e7631d05ec5ffd9133da0d4233d3bb1ffb2c7672`); sound names are
[/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000)
(rev 15429535).

| Bolt | Sound | At | Graphic | At | Evidence |
|---|---|---|---|---|---|
| Ruby | 2911 `blood_sacrifice` | 2 | 754 `XBOWS_BLOOD_SACRIFICE_SPOT_ANIM` | 2 | captured, observed |
| Diamond | 2913 `crossbow_diamond` | 1 | 758 `XBOWS_DIAMOND_TIPS_SPOTANIM` | 1 | observed |
| Sapphire | 2912 `clear_mind` | 0 | 751 `XBOWS_CLEAR_MIND_GLOWING_SPOT_ANIM` | 2 | observed |
| Opal | 2918 `lucky_lightning` | 2 | 749 `XBOWS_LUCKY_LIGHTENING_STRIKE_SPOT_ANIM` | 2 | graphic observed, sound assumed |
| Dragonstone | 2915 `dragons_breath` | 2 | 756 `XBOWS_DRAGONS_BREATH_SPOT_ANIM` | 2 | graphic observed, sound assumed |
| Onyx | 2917 `life_leech` | 2 | 753 `XBOWS_LIFE_LEACH_SPOT_ANIM` | 2 | graphic observed, sound assumed |
| Pearl | 2920 `sea_curse` | 2 | 750 `XBOWS_SEA_CURSE_WATERFALL_SPOT_ANIM` | 2 | assumed from the names |
| Emerald | 2919 `magical_poison` | 2 | 752 `XBOWS_MAGICAL_POISON_SPOT_ANIM` | 2 | assumed from the names |

**Captured:** ruby, 6 of 6 effects, with the ordinary 2695 or Evoke's 5306 beside 2911: five in
`inferno-waves-69-zuk-packet-data.txt` (e.g. tick 256) and one Evoke in
`tob-normal-mage-packet-data-1.txt`.

**Observed in game (community encounter recordings).** Delays vary by about a cycle; the commonest is
used.

- 2911 at 2 on 944 of 1200, at 1 on 249. 2913 at 1 on 1562 of 1704, at 2 on 142, all from ascension
  crossbows. The wiki's list labels 2910 the diamond effect, but it never plays.
- 754 at 2 on 14551 of 16718; 758 at 1 on 2945 of 3714; 756 at 2 on 50 of 55; 753 at 2 on 13 of 13; 749
  at 2 on 6 of 8; 751 at 2 on 16 of 19.
- 2912 at 0 on 20 of 20, all Zaryte crossbow shots at the Phantom Muspah. Each also had 2920, pearl's
  sound, at 2 as an area sound of range 8. That is unexplained, and is not played for sapphire.
- The opal, dragonstone and onyx graphics came from other players' shots, which carry no bolt sound, so
  those sounds were not heard. Pearl and emerald were never seen.

In the pinned cache none of the graphics' sequences has a frame sound, so nothing plays twice
(`src/data/__tests__/rangedSpecialWeapons.realCache.test.ts`).
