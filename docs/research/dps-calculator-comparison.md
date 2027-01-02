# DPS calculator comparison

The OSRS Wiki's DPS calculator was compared with the simulator as a black box on 1 January 2027: what it shows, never its
code. This lists the rules the simulator takes from it alone and the differences left as they are.

## Rules taken from it

No article we quote states these, and two contradict it. They are simulator policies; the code says so beside each. A capture
or a quoted article that settles one replaces it.

| Rule | What the wiki's articles say |
|---|---|
| The tier of an elemental spell is unlocked by the base Magic level; Bolts, Blasts and Waves start at 9, 13 and 17 | "unlocked", without naming the level; no lower hits for these tiers |
| Elemental weakness adds its percentage of the attack roll before every bonus, on top of the boosted roll | nothing |
| A spell cast by hand with a Dragon hunter lance or crossbow gets its accuracy bonus | only the damage bonus |
| Magic void's 1.45 multiplies the stance bonus and the 9 too | **the opposite:** `/w/Damage_per_second/Magic` (rev 15395468) multiplies first |
| Dragonstone bolts do nothing to a dragon or a fiery target | **otherwise:** only a target that is both is immune ([enchanted bolts](enchanted-bolts.md#rules)) |
| A demonbane bonus scaled by vulnerability drops to a whole percent | nothing. Only burning claws on Duke tell (3.5% is 3%) |
| Each Tonalztics hit's 75% of the max hit rounds up | nothing |
| Spike on a Spiked weapon is Controlled | not quoted |
| The Twisted bow reads a drained Magic level | "the target's Magic level" |
| Soul stacks' share of the Strength level and the prayer's each floor | they add, without the rounding |
| Behead's minimum is taken from the max hit before its own bonus | not which max hit |
| The dark bow's special costs 55%. Each arrow rolls at the ordinary accuracy, from 8 to 1.5 times the max hit with dragon arrows, or 5 to 1.3 times with any other; a miss deals the 8 or 5, and no arrow more than 48 | not quoted. Only dragon arrows were seen to reach 48. That an encounter's own roll (the Leviathan's) comes before the cap is assumed |
| Dragon fire and seeking dragon arrows count as any other arrow for it | not quoted |
| The amulets of air, water, earth and fire add 2 to the base damage of their element's spells | not quoted |
| Soul Rend's +30% goes on the base, floored, before the magic damage bonus. Condemn's goes after it | not the order |
| A magic damage penalty rounds toward zero (the Cursed amulet of magic) | not quoted |
| With an obsidian melee weapon, obsidian armour adds 10% accuracy and max hit, then the berserker necklace 20% to the roll, floored | not quoted |
| Eviscerate off Stab rolls accuracy once | only that the passive's second roll is a stab's |
| V's helm counts as an imbued Slayer helmet on a task, with its own stats | not quoted |
| The Dawnbringer's magic damage bonus comes before its halving and its least 2 | "halved" and "at least 2", not when ([research](dawnbringer.md)) |
| A spell cast by hand with the Dawnbringer is halved too, with the usual accuracy roll and no least damage | speaks of its built-in spell |
| The Accursed and Thammaron's sceptres' own spell has a max hit of at least 1 | not quoted |
| Burning barrage moves no damage between its hitsplats on a total of 0 or 1 | the amounts moved, not what a smaller total does |
| Burst of Strength's and Sharp Eye's least 1 level reaches damage, not accuracy, and no higher prayer has it | the level itself, below 20 |
| The Bone mace and shortbow attack rats only | only the Bone staff's rule |
| Castle wars arrows and bolts are not fired here | not quoted |
| The Brimstone ring gives a magic attack, specials included, a 25% chance to roll against 90% of the defence roll, floored | not quoted |
| The Confliction gauntlets help the Condemn of the autocast Accursed sceptre, charged or not | not quoted |
| Ice spells, Entangle and the Grasps ignore the defence of the Fremennik warband. Their chance is `(100 × (attack roll / (base Magic + 9) - 64) + 1) / 14000`, in effect the magic attack bonus out of 140 (`bindingSpellsIgnoreDefence`) | not quoted, and no recording has one. Read on the archer and the seer; every magic hit lands on the berserker. The Confliction gauntlets' second roll does not help there |
| The warband's weaknesses go by the attack's style, so the Voidwaker's special, which deals magic damage, always hits its maximum on the one weak to melee and not on the one weak to magic | not quoted |
| On a special, Inquisitor's armour comes after the Slayer helmet and before the special's own multiplier: a dragon warhammer's 30 is 30, then 45, not 46. On an ordinary attack it comes last (`withGearBonuses`). The accuracy fits either order | after Slayer and Salve; nothing of specials |
| A Dragon hunter wand's bash gets its bonus too | names no attack style |
| The Colossal blade adds 2 to the max hit per tile of the target's size, up to 10, after everything else | not quoted |
| The Hunter's spear's max hit is from Strength and melee strength, with the ranged prayer | not quoted |
| Torag's hammers, the glacial temotli and the earthbound tecpatl hit twice, as the sulphur blades do | not quoted |
| Holy water harms demons only, with a 60% demonbane bonus to damage and none to accuracy | not quoted |
| Thammaron's sceptre (a) and the echo axe, pickaxe and harpoon attack every 5 ticks, the imbued tephra every 3 (`EQUIPMENT_STAT_OVERRIDES`) | not quoted. The item data has 4 for the sceptre and nothing for the rest |
| Vardorvis's Defence rounds down as his HP falls | the two ends, not the rounding |
| Olm's claws grow their Magic as Defence grows, the right one's half the left's | not quoted; [the community sheets](../encounters/great-olm-facts-spec.md#olms-stats-by-raid-scale) give Magic one curve |
| Glyphic Attenuation's damage is 0.85% a point of prayer bonus, floored, plus 7, 17, 32 or 47 from +20, +30, +40 or +50 | "larger at the higher thresholds". Five captured max hits at +44 and +46 agree ([§ 2.3](../encounters/yama-facts-spec.md#23-glyphic-attenuation)) |

## Differences left as they are

- **Accursed sceptre (a) and (au).** The calculator gives Condemn, cast while autocasting, the Accurate stance's +2 effective
  level, and the (a) gets it on Longrange too. We give it the stance selected, so its attack roll is up to about 3% lower. The
  (au) on Longrange does not get it there, so it looks like a quirk of the calculator, not a rule.
- **Contracted Yama's drains.** We stop his Defence at 145 and size drains of his maximum levels from his normal form. The
  calculator has no floor on a contract and uses the contract's levels. The article supports the sizes; the floor is inferred,
  and the recordings cannot tell ([§ 2.3](../encounters/yama-facts-spec.md#23-glyphic-attenuation)).
- **Eviscerate on Slash.** The calculator rolls it against Slash defence. We roll it against Stab, by the article's "Defence roll"
  row. It is 11% against 27% on Duke.
- **Attack speeds.** We read the item data for these until their articles are checked: the three mjolnirs 5 ticks (the calculator
  has 6), the shadow sword 7 (6), the western banner 2 6 (5) and the giant stopwatch 6 (4).
- **Dark bow (bh).** The calculator fires one arrow. Ours fires two, as the Dark bow does; that is assumed.
- **A max hit of 0.** With the Cursed amulet of magic, Tumeken's shadow can lose all of its max hit. The calculator shows 0
  damage; here an accurate hit still deals 1, as any other does.
- **Glyphic Attenuation's rolls.** The calculator scales the maximum and rolls up to it, up to 1.5% more on average. We scale
  each roll, as all 74 recorded mace hits show ([§ 2.3](../encounters/yama-facts-spec.md#23-glyphic-attenuation)).
- **Demonbane on Glyphic Attenuation.** The calculator gives Yama there the ordinary 100% effectiveness, and we keep his 120%.
  Nothing else says that the contract changes it.
- **Melee on a void flare.** The calculator always gives the maximum. Recorded melee hits are rolled, so ours are too
  ([§ 1](../encounters/yama-facts-spec.md#1-shared-sigil-baseline)).
