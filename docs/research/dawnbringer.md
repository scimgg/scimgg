# Dawnbringer and Pulsate

Covers the Dawnbringer (`ItemID.VERZIK_SPECIAL_WEAPON = 22516`). Gameval names are from RuneLite
(BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. It is accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Encounter

[/w/Dawnbringer](https://oldschool.runescape.wiki/w/Dawnbringer) (rev 15235020): it is taken from a
skeleton outside Verzik Vitur's room in the Theatre of Blood, breaks her shield in the fight's first
phase, and crumbles once the shield is destroyed;
[/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks) (rev 15410960) says "This
weapon only works in the Theatre of Blood". None of that is simulated: the Verzik encounter starts at
Phase 2, so the Dawnbringer can be equipped in a loadout like any other weapon and works against any
target. Phase 1's damage caps on other weapons
([/w/Verzik_Vitur](https://oldschool.runescape.wiki/w/Verzik_Vitur), rev 15391510) are not modeled
either; the [Verzik facts spec](../encounters/verzik-facts-spec.md#phase-1) records what Phase 1 would need.

## Combat

From /w/Dawnbringer:

- A powered staff: +25 magic, +15 magic defence (and +2/+3/+1 melee defence). Speed 4. Its styles are
  the `powered_staff` category's (Accurate, Longrange).
- The infobox gives range 7, but the pinned cache's attack range parameter is 10, and the simulator
  reads the cache. The recordings below show casts from up to 7 tiles, which fits either.
- It "ignores accuracy rolls, meaning the player will always deal successful hits"
  (`dawnbringerOrdinaryProfile` in `src/core/combat/player/playerAttackProfileSelection.ts`).
- Max hit `floor((floor(Magic / 3) - 2) / 2)`, the Trident of the swamp's halved, "at least 2, even
  when reduced to 0 magic" (`poweredStaffData.ts` and `dawnbringerOrdinaryProfile`). At 99 Magic it is 15. Visible boosts
  apply; invisible style boosts do not.
- The magic damage bonus goes on the trident's hit before the halving, by the wiki's DPS calculator alone
  (compared as a black box, 1 January 2027): 31 at 99 Magic is 16 with +4%, where 15 with +4% is 15. The least 2
  comes after both: it is still 2 with the Cursed amulet of magic's -80%.

## Pulsate

The special: 35% energy, a guaranteed 75-150 that "Magic damage gear bonuses, prayer and base magic
level/boosts do not affect" (/w/Dawnbringer § Special attack, citing Mod Ash on 8 March 2021: no
accuracy roll and a completely random roll). It is a new `uniformFixed` damage roll in
`src/core/combat/playerAttackProfiles.ts`, which no max hit moves. Encounter-wide damage multipliers
still apply to it, as to every hit.

## Visuals and sounds

Observed in game (community encounter recordings): two Theatre of Blood recordings, which may cover
the same raid from two players' views. The recording's own player made 18 ordinary casts and 6
Pulsates; other players made 11 more Pulsates.

- **Animation.** `HUMAN_CASTWAVE_STAFF = 1167` on all 18 casts and all 17 Pulsates.
- **Cast.** `DAWNBRINGER_CASTING = 1543` on the player at height 92, then `DAWNBRINGER_PROJECTILE =
  1544` at delay 51, heights 92/60, slope 16, start offset 64 (18/18).
- **Pulsate.** The same, with `DAWNBRINGER_CASTING_SPEC = 1546` and `DAWNBRINGER_PROJECTILE_SPEC =
  1547` (17/17). The 6 whose energy is visible each drop 35%.
- **Flight.** End cycle `46 + 10 × distance` at distances 1, 6 and 7: the ordinary spell timing
  (`PROJ_ANIM_TIMINGS.magic_spell`), which the powered-staff category already uses.
- **Impact.** `DAWNBRINGER_IMPACT = 1545` (15 seen) and `DAWNBRINGER_IMPACT_SPEC = 1548` (16 seen) on
  the target at height 60, when the projectile lands.
- **Sound.** 178 on the cast cycle (18/18 casts and 6/6 Pulsates of the recording's own player).
  Then `area_sound 1460, range=10` on the target's tile, delayed to the projectile's end cycle, on
  18/18 casts and 17/17 Pulsates, other players' included. This is the trident's pair, and
  `src/audio/coreAudioRules.ts` plays it through the same rule. A sound 3977 also plays on the cast
  cycle of 12 of the 18 casts and no Pulsate; it is inconsistent and not attributed to the weapon.
- **Poses.** The staff set, 813 ready, 1209 turn, 1205 walk, 1206 back, 1207 and 1208 sideways and
  1210 run, on 9 pose sets: the `powered_staff` category's `STAFF_ANIMS`.

The visuals are `dawnbringerVisuals` in `src/data/weaponCombatVisuals.ts`. Tests:
`playerAttackProfileSelection.test.ts`, `weaponCombatVisuals.test.ts` and `coreAudioRules.test.ts`.
