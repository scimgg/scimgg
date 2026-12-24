# Tombs of Amascut supplies and the Keris partisan of the sun

What the simulator does with the raid's supplies and with this weapon, where each rule comes from, and
what is not known. Wiki revisions are the ones read on 2026-12-23. RuneLite (BSD-2-Clause) is cited at
`c6ab3b17068ea931c6ff9291618228db26c5b963`. Recorded values come from the raid recordings in
[wardens-facts-spec.md](../encounters/wardens-facts-spec.md), and outrank both.

Code: `src/data/toaSupplies.ts`, `src/core/combat/player/specialAttacks/instantSpecial.ts` and
`energyCost.ts`, `src/core/combat/player/kerisPartisanOfTheSun.ts`.

## What an encounter declares

- `EncounterEngineRules.raid: 'tombs_of_amascut'` turns on the supplies, Tumeken's Light and the Keris
  passives. Without it the supplies do nothing when clicked, and the special is refused with its message.
  It also makes Tumeken's shadow multiply worn magic attack bonus and magic damage by 4 instead of 3
  ([rev 15411592](https://oldschool.runescape.wiki/w/Tumeken%27s_shadow?oldid=15411592)), to at most 100%
  magic damage (`playerAttackRuntime.ts`).
- `itemRestrictions.blockHealingPotions` is Dehydration: "Players can no longer drink potions that restore
  health" ([/w/Tombs_of_Amascut](https://oldschool.runescape.wiki/w/Tombs_of_Amascut?oldid=15439241)). It
  covers every such potion the simulator has: nectar, ambrosia, Saradomin and Armadyl brews, Xeric's aid
  (+), Guthix rest and the snowy knight mix. The last two, a tea and a mix, are included as a policy. An
  overload's heal comes when it wears off, not from the dose, so it is not blocked.
- **On a Diet is not supported.** An encounter that offers it needs a rule for food. By the same page it
  leaves healing potions alone, and it includes silk dressings ("considered as a food item",
  /w/Silk_dressing) and honey locusts, which the raid no longer offers either.
- **Overly Draining is not supported.** "All special attacks use 100% special attack energy" is a fixed cost.
  `specialAttacks.energyCostMultiplier` scales each weapon's own cost, so it cannot express that. An
  encounter that offers it needs a rule for a fixed cost, which liquid adrenaline then halves to 50%.

## Supplies

Ids are the Wiki infoboxes', matching gameval `ItemID.TOA_SUPPLY_*` and `TOA_HONEY_LOCUST`.

| Item | Ids (fullest first) | Effect | Source |
|---|---|---|---|
| Ambrosia | 27347, 27349 | Hitpoints to full + floor(level / 4) + 2; Prayer to full + floor(level / 5) + 5; full run energy; cures poison and venom, then an antidote++'s immunity | [rev 15342920](https://oldschool.runescape.wiki/w/Ambrosia?oldid=15342920) |
| Liquid adrenaline | 27339, 27341 | Special attacks cost half for 150 seconds (250 ticks), never rounded | [rev 15355208](https://oldschool.runescape.wiki/w/Liquid_adrenaline?oldid=15355208) |
| Nectar | 27315, 27317, 27319, 27321 | Heals and overheals floor(15%) + 3; drains floor(current / 20 + 5) from each combat stat | [rev 15191034](https://oldschool.runescape.wiki/w/Nectar?oldid=15191034) |
| Tears of Elidinis | 27327, 27329, 27331, 27333 | Drained stats + floor(level / 4) + 3; Prayer + floor(level / 4) + 10 | [rev 15307994](https://oldschool.runescape.wiki/w/Tears_of_Elidinis?oldid=15307994) |
| Smelling salts | 27343, 27345 | Combat stats + floor(16%) + 11 and 25% run energy, every 15 seconds for 8 minutes | [rev 15191036](https://oldschool.runescape.wiki/w/Smelling_salts?oldid=15191036) |
| Silk dressing | 27323, 27325 | 5 Hitpoints every 5 ticks, 20 times, to at most 5 above maximum | [rev 15191035](https://oldschool.runescape.wiki/w/Silk_dressing?oldid=15191035) |
| Blessed crystal scarab | 27335, 27337 | 8 Prayer every 4 ticks, 9 times | [rev 15191032](https://oldschool.runescape.wiki/w/Blessed_crystal_scarab?oldid=15191032) |
| Honey locust | 27351 | 20 Hitpoints with overheal, a prayer potion's Prayer, a super restore's stats | [rev 15352003](https://oldschool.runescape.wiki/w/Honey_locust?oldid=15352003) |

Recorded in [wardens-facts-spec.md](../encounters/wardens-facts-spec.md):

- **Ambrosia** (44 uses): both formulas, at the levels in the fixture, and full run energy.
- **Liquid adrenaline** (32): 250 ticks, restarted by another sip. The simulator counts the tick of the sip as
  the first, for instant and attacking specials alike.
- **Smelling salts** (109): 99 to 125, 25% run energy, pulses on multiples of 25 ticks, gone at 800.
- All three play animation 829. Ambrosia and adrenaline sound as any drink (2401), the salts as 2608. Sips
  share the 3-tick cooldown and do not delay attacks.

Sources that disagree:

- **Tears of Elidinis, stats.** The page's formula, the raid page and RuneLite's `ItemStatChanges` give + 3
  (27 at 99); the page's own table gives + 8 (32 at 99). The simulator uses + 3.
- **Nectar, drain.** RuneLite's `ItemStatChanges` has `perc(0.2, -5)`, which does not match either Wiki page.
  The simulator uses the Wiki's.

## Keris partisan of the sun

[/w/Keris_partisan_of_the_sun](https://oldschool.runescape.wiki/w/Keris_partisan_of_the_sun?oldid=15314679),
item 27291, with the special's entry on
[/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks?oldid=15421099).

- **Tumeken's Light**: 75% energy and 50 prayer points, refused below 50. Heals to 20% of base Hitpoints
  above maximum, cures poison and venom, and fully restores run energy and drained stats except Prayer. It
  goes off on the special attack click, without a target.
  - Recorded (7 uses, [wardens-facts-spec.md](../encounters/wardens-facts-spec.md)): animation 9546 (gameval
    `TOA_TUMEKANS_LIGHT_CAST01`) with graphic 2112 (`SP_ATTACKGLOW_YELLOW`); 118 Hitpoints at 99, which is
    99 + floor(19.8); 50 prayer points; and 75% energy, or 37.5% under liquid adrenaline (1 use).
  - It does not delay the next attack: one use was followed by a stab on the next tick.
- **Passives**, in the raid only: 25% more accuracy against a target under 25% health, and 12 Hitpoints (to
  at most 12 above base) for 5 prayer points on a kill.

The other jeweled partisans are not supported. Corruption (27287) needs a target debuff that raises all
damage taken and a longer attack delay, and Amascut (30891) has different stats inside the raid.
Breaching (25981) and the plain partisan (25979) differ only against kalphites and scabarites. That bonus
(33% damage and a 1/51 triple hit) is not simulated for any of them.

## Open questions and the policy used meanwhile

- Whether two special clicks on one tick both count. Policy: they do.
- The message, if any, for a special refused below 50 prayer, or a potion refused by an invocation. None
  is shown.
- The partisan's Pound. Policy: the Zamorakian hasta's clip (419) and sound (2555). Its stab is recorded
  once: clip 381, sound 2562.
- Use animations, sounds and delays of nectar, tears, dressings, scarabs and locusts. Policy: the potion
  cooldown (3 ticks) with no attack delay, and the ordinary drinking clip and sound; the locust is food.
- What the last use leaves. Policy: nothing.
- The scarab's phase. Nine restores 4 ticks apart span 36 ticks, but the page says 40, as does RuneLite's
  timer. Policy: restores on ticks 4 to 36, timer to 40. It does not restore above maximum.
- Using salts, a dressing or a scarab while one is running. Policy: it restarts, as adrenaline does.
- Whether the smelling salts' boosts end with the timer, and the text of the warning recorded at 775 ticks.
  Policy: the boosts decay as usual, and no warning is shown.
- Whether Prayer boosted above maximum decays. Policy: it only drains.
- Whether the kill heal costs prayer when nothing can be healed. Policy: it does not.
- Expert mode's reset of a large honey locust stack is not simulated.
- Auto-Prepot starts smelling salts, but not ambrosia, liquid adrenaline, silk dressings or scarabs.
