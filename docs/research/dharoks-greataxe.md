# Dharok's greataxe and Wretched Strength

Covers the undegraded Dharok's greataxe (`ItemID.BARROWS_DHAROK_WEAPON = 4718`) and the set effect it
completes with the helm, platebody and platelegs (`BARROWS_DHAROK_HEAD = 4716`, `_BODY = 4720`,
`_LEGS = 4722`). Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. No capture of the greataxe exists. Its swings and sounds
are observed in game (community encounter recordings; see
[the evidence note](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)), and it is
accepted with degradation as its one limitation (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Items

Only the undegraded pieces are modeled. The degraded copies of the helm, greataxe, platebody and
platelegs, 100/75/50/25 (`BARROWS_DHAROK_HEAD_100 = 4880` to `_25 = 4883`, `_WEAPON_100 = 4886` to
`_25 = 4889`, `_BODY_100 = 4892` to `_25 = 4895`, `_LEGS_100 = 4898` to `_25 = 4901`), and the broken
copies (`_BROKEN`: 4884, 4890, 4896, 4902) are kept out of the catalog by `EXCLUDED_EQUIPMENT_IDS` in
`scripts/sync-osrs-data.ts`. The broken copies have no equip op and would be dropped as unwearable
anyway. Degradation is not tracked, so no piece ever degrades.
The Last Man Standing copies (`BR_BARROWS_DHAROK_*`) are separate items and do not count toward the
set.

## Combat

From [/w/Dharok's_greataxe](https://oldschool.runescape.wiki/w/Dharok%27s_greataxe) (rev 15365309)
and [/w/Dharok_the_Wretched's_equipment](https://oldschool.runescape.wiki/w/Dharok_the_Wretched%27s_equipment)
(rev 15236529):

- Greataxe bonuses: -4 stab, +103 slash, +95 crush, -4 magic attack, -1 ranged defence, +105
  strength. Two-handed; 70 Attack and 70 Strength.
- Helm, platebody and platelegs bonuses are as the set page lists them. The simulator reads all of
  these from the pinned cache, and `equipmentStats.test.ts` checks the cache against these values.
- Styles: Chop (slash, Accurate), Hack (slash, Aggressive), Smash (crush, Aggressive), Block (slash,
  Defensive): the `axe` category. 7 ticks, range 1. No special attack.

## Animations

RuneLite gameval `AnimationID`: `BARROW_DHAROK_READY = 2065`, `BARROW_DHAROK_WALK = 2064`,
`BARROW_DHAROK_RUN = 11466` (the greataxe page records a new run animation on 7 August 2024),
`BARROW_DHAROK_SLASH = 2066`, `BARROW_DHAROK_CRUSH = 2067`.

Observed in game (community encounter recordings), all on the 100 copy, whose look is the
undegraded greataxe's: Smash plays 2066 (245 swings by the recording's own player, in 15
recordings) and Hack plays 2067 (4 swings, one recording). The names are swapped, as the Soulreaper
axe's are in its capture (`src/data/weaponAnimations.ts`). Chop and Block are not seen; as slash
styles they take Hack's 2067. The pose sets seen while wielding it (45) are the gameval ready, walk and run: 2065, 2064 and
11466.

## Sounds

From the greataxe page's sound table; the two attack sounds' `File:` pages give the same names and
ids:

| Sound | Use | ID |
|---|---|---|
| `equip_baxe` | Wielding | 2232 |
| `dharok_axe_slash` | Attacking, with slash | 1321 |
| `dharok_axe_crush` | Attacking, with crush | 1316 |

Each swing sound follows the attack type, so the slash styles play 1321 and Smash plays 1316
(`STYLE_ATTACK_SOUNDS` in `src/audio/coreAudioRules.ts`). Observed in game (community encounter
recordings), with no delay: 1316 on all 245 Smash swings and 1321 on all 4 Hack swings above, and
2232 on 43 of 45 wields. The unused `dharok_axe` (1320) is not played.

## Wretched Strength

The set page: with the full set, including the greataxe, "the following damage modifier is applied
to a player's hit after the damage roll":

`1 + (Max HP − Current HP) / 100 × Max HP / 100`

[/w/Maximum_melee_hit](https://oldschool.runescape.wiki/w/Maximum_melee_hit) (rev 15382973) lists the
same factor among the passive effects, applied as `floor(floor(base damage) × bonus)`. The simulator
applies it that way, as a max-hit multiplier with no accuracy change, in exact integer arithmetic:
`floor(maxHit × (10000 + missing × maxHp) / 10000)`
(`wretchedStrengthBonus` in `src/core/combat/player/playerAttackProfileSelection.ts`).

Worked values at 99 maximum HP: 1 HP gives ×1.9702 (the set page's "97.02% higher"), 50 HP gives
×1.4851. A 29 max hit becomes 57 at 1 HP and 43 at 50 HP.

The greataxe page says "up to 98.9% bonus damage with 1 hitpoint remaining for a player with 99
hitpoints". That does not follow from the formula both pages give; the simulator follows the
formula.

Inputs: the player's current HP and maximum HP, read when the attack is planned (`vitals`, as the
Yama contracts' Wretched Strength reads them).

## Open questions and policies

- **Post-roll or max-hit multiplier.** The set page says the modifier applies to the hit after the
  damage roll; the Maximum melee hit page treats it as a max-hit multiplier. Both give the same
  maximum. A floored post-roll multiplier would make the damage distribution non-uniform; the
  simulator rolls uniformly up to the multiplied maximum.
- **HP above the maximum.** Boosted HP would make the formula's factor fall below 1. The simulator
  treats it as nothing missing (factor 1). Unverified.
- **Reduced maximum HP.** Where an encounter lowers the player's maximum HP (the Colosseum's
  Frailty), the simulator uses the lowered maximum. Whether the game uses that or the Hitpoints
  level is unverified.
- **Order with other passives.** The Maximum melee hit page lists it before Slayer, Salve and
  Inquisitor's armour, and it is applied first. Of those, the simulator models only the Slayer
  helmet and Inquisitor's armour, and the set's own helm, body and legs exclude both.
