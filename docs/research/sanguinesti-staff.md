# Sanguinesti staff

Covers the Sanguinesti staff (`ItemID.SANGUINESTI_STAFF = 22323`), its holy copy
(`SANGUINESTI_STAFF_OR = 25731`) and their uncharged items (`SANGUINESTI_STAFF_UNCHARGED = 22481`,
`SANGUINESTI_STAFF_UNCHARGED_OR = 25733`). Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. The staff is verified, and the holy staff accepted with a limitation
(`src/data/equipmentVerification.ts`). The uncharged staves stay unverified: they cannot cast the
built-in spell.

## Combat

[/w/Sanguinesti_staff](https://oldschool.runescape.wiki/w/Sanguinesti_staff) (rev 15394295) and
[/w/Holy_sanguinesti_staff](https://oldschool.runescape.wiki/w/Holy_sanguinesti_staff) (rev
15276380) give the two staves the same combat:

- A powered staff with a built-in spell. Its max hit is `floor(Magic / 3)`, "at least 6, even when
  reduced to 0 magic" (`src/core/combat/poweredStaffData.ts`, which already had it). Magic damage
  bonuses and visible boosts apply through the ordinary powered-staff path.
- **Range.** 7 tiles: the staff's attack range parameter (13) in the pinned game cache
  (`PARAM_ATTACK_RANGE` in `src/types/equipmentStats.ts`). Longrange adds 2
  (`getEffectiveCombatParams` in `src/core/combat/weaponCombatData.ts`), so it reaches 9. From the 3:0
  mage hand method's first tile the hand is 9 away: an Accurate cast walks the player two tiles in, and
  a Longrange cast does not (`src/training/content/great-olm/__tests__/mageCycle.test.ts`).
- **Life leech.** "Successful hits with the spell have a 1/5 (20%) chance of dealing 8 additional
  damage and healing the user half the amount of hitpoints dealt to a target"
  (the constants in `src/core/combat/player/onHitPassives.ts`). The chance was raised from
  1/6, and the +8 added, in the same update (the page's Changes section).
  - The heal is half the boosted damage, the +8 included, floored. The page's efficiency formula,
    `1/10 × (Max/2 + 8) / (Max/2 + 1.6)`, is the heal from an average proc, `(Max/2 + 8) / 2`, at a 1/5
    chance over the average hit, `Max/2 + 1.6`; it only holds if the +8 is healed too.
  - Only the built-in spell leeches: a manual or autocast spell with the staff equipped does not, and
    neither does a cast that splashes or is forced to miss.
  - The heal is not capped by the target's remaining hitpoints. That is an assumption: no source
    settles overkill.
  - Like every other heal here, it never lowers Hitpoints boosted above the maximum; the graphic
    still plays.
- **Charges.** Each cast uses 2 blood runes from the staff's charges (/w/Sanguinesti_staff §
  Charging). Charges are not tracked, as for the tridents; the staff is always charged.

## Timing

The leech is part of the cast's attack plan, an `hitBonus` on its hit
(`src/core/combat/player/playerAttackProfileSelection.ts`): rolled when the cast is made, after an
accurate hit's damage, so the +8 is in the splat, the XP, the max hit and the DPS projection alike.
The heal is applied on the cast tick (`launchPlayerAttack` in
`src/core/combat/player/playerAttackLaunch.ts`).

## Visuals and sounds

Observed in game (community encounter recordings): four recordings, Theatre of Blood and Phosani's
Nightmare, with 152 casts by the recording's own player.

- **Animation.** `HUMAN_CASTWAVE_STAFF_WALKMERGE = 11430`, the generated entry's.
- **Cast.** `SANGUINESTI_STAFF_CASTING = 1540` on the player at height 92, then
  `SANGUINESTI_STAFF_TRAVEL = 1539` at delay 51, heights 92/60, slope 16, start offset 64, on 138/138
  casts that sent a projectile.
- **Impact.** `SANGUINESTI_STAFF_IMPACT = 1541` at height 60 when the projectile lands (109 seen, 29
  not visible in the recording).
- **Leech.** `SANGUINESTI_STAFF_HEAL = 1542` on the target at height 92, starting as the projectile
  lands, on 21 of 22 procs. The player's Hitpoints rose on the cast tick of every proc made below full
  health (12/12), by half the damage dealt: for example 68 to 87 with a 39 hit, and 90 to 94 with an
  8. Casts without the graphic changed no Hitpoints on the cast tick on 91 of 93.
- **Sound.** 178 on the cast cycle at delay 0 on 104 of 105 casts without another sound source.
  Then `area_sound 1460, range=10` on the target's tile, delayed to the projectile's end cycle, on
  144/144 landed casts; the 2 splashes played 227 (`MAGIC_SPLASH_BOING`) there instead. This is the
  trident's and the Dawnbringer's pattern, and `src/audio/coreAudioRules.ts` plays it through the
  same rule (`castWithTargetImpact`).

The visuals are the generated entries in `src/data/weaponCombatVisuals.generated.ts`. The heal
graphic is an `npc_graphic_applied` event whose new optional `delayCycles` delays it to the
projectile's arrival (`src/render/effects/playerEffectDescriptors.ts`).

## Holy sanguinesti staff

The holy staff shares the code, its leech included. It has its own cache graphics,
`SANGUINESTI_STAFF_CASTING_JUSTICIAR = 1900`, `SANGUINESTI_STAFF_TRAVEL_JUSTICIAR = 1899` and
`SANGUINESTI_STAFF_IMPACT_JUSTICIAR = 1901`, but no heal graphic of its own, so it plays 1542. None of
the recordings has it, so its graphics and sounds are assumed to follow the plain staff's.

## Tests

`onHitPassives.test.ts`, `PlayerAutoAttackSystem.test.ts`, `coreAudioRules.test.ts`,
`playerEffectDescriptors.test.ts` and `equipmentSupport.test.ts`.
