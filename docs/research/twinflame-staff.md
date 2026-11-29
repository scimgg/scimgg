# Twinflame staff

Covers the Twinflame staff (`ItemID.TWINFLAME_STAFF = 30634`). Gameval names are from RuneLite
(BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. It is accepted with a limitation (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`). The passives are in `src/core/combat/player/twinflame.ts`.

## Combat

From [/w/Twinflame_staff](https://oldschool.runescape.wiki/w/Twinflame_staff) (rev 15389683):

- A staff (`staff` category: Bash, Pound, Focus and the two casting styles). "The staff has an attack
  and cast speed of 6" (`getSpellCastSpeed` in `src/core/combat/weaponCombatData.ts`, for manual
  casts and autocasts alike). It is an infinite source of fire and water runes (`src/data/spellRunes.ts`,
  which already had it).
- **Standard spells.** "a 10% increase in accuracy and damage when casting spells from the standard
  spellbook". The accuracy is a 10% attack roll multiplier (`twinflameSpellProfile` in
  `src/core/combat/player/playerAttackProfileSelection.ts`). The damage is
  [/w/Maximum_magic_hit](https://oldschool.runescape.wiki/w/Maximum_magic_hit)'s `UniqueStaffBonus`
  (rev 15414371), 0.10 for the Twinflame staff on a standard combat spell, added beside the magic
  damage bonus; it is added to that bonus here (`applyWeaponStatEffects` in
  `src/core/combat/playerAttackRuntime.ts`). The page keeps the unique-staff bonus outside the magic
  damage bonus's 100% cap, which no ordinary gear reaches.
- **Second spell.** "when casting elemental spells (excluding Strike and Surge spells), the staff
  will fire off two spells at once; the second hit will land one tick after the first, dealing 40% of
  the damage dealt by the first, rounded down. Note that the second spell does not give Magic or
  Hitpoints experience, nor consume runes". /w/Maximum_magic_hit § Twinflame staff total damage
  agrees: 40% of the final hit, floored, for Bolt, Blast and Wave spells. It is a
  `priorDamageHits` profile whose follow-up has no accuracy roll of its own (it is accurate when it
  deals damage) and grants no experience (`grantsExperience: false` on the planned and resolved
  hit, skipped by `emitPlayerAttackXp`). The 40% is of the first hit as dealt, after an encounter's
  damage multipliers, and is not scaled again (`appliedDamage` on the follow-up). It runs whether or not the first spell landed: see the
  observations below.
- **Elemental weakness.** The staff "will automatically cast the appropriate elemental spell for an
  NPC with a different elemental weakness than what the player is autocasting, provided that the
  player has the required runes and Magic level for the selected spell", for example Wind Wave to
  Fire Wave against a moss giant. The appropriate spell is taken to be the same tier of the
  weakness's element (`twinflameWeaknessSpell`); `PlayerAutoAttackSystem` swaps the autocast when the
  player can cast it (`checkSpellCast`), and never a manual cast. Only elemental autocasts are
  swapped.

Not modeled: the Royal Titans wall behavior (Blast spells against the walls while autocasting Waves),
the F2P and Elite Dark Mage bugs, and the sunfire minimum hit, which per the page applies only to
the first spell anyway. Like every staff here, the staff is not held to the standard autocasts the
page allows (`{{Autocasting|standard=yes|arceuus=no|ancient=no}}`): the autocast picker follows the
loadout's spellbook, not the weapon. That is the accepted limitation.

## Observations

Observed in game (community encounter recordings): two Chambers of Xeric recordings of the
recording's own player, Earth Wave (cast graphic 164) and Fire Wave (cast graphic 155) autocasts.

- **Speed.** 101 of 116 intervals between consecutive casts were 6 ticks, and 13 were 7.
- **Animation.** `HUMAN_CASTWAVE_STAFF_WALKMERGE = 11430`. The repository's Wave spells play
  `HUMAN_CASTWAVE_STAFF = 1167` (`src/data/spellVisuals.ts`); that is a spell-level choice, left as it
  is.
- **Projectiles.** Two projectiles are sent on the cast tick with the same spell id, launch delay 51,
  heights 172/124, slope 16 and start offset 64; the second arrives 30 client cycles after the first
  (122/122 casts). The second projectile is drawn with that extra length
  (`TWINFLAME_SECOND_PROJECTILE_EXTRA_CYCLES`, `src/render/effects/playerEffectDescriptors.ts`).
- **Impact.** One target graphic per cast, at the second spell's arrival: the spell's impact
  graphic (166, 157) or the splash (85, at height 124). The first projectile is drawn without one.
- **Cast sound.** Two identical cast sounds at delay 0 on all 136 Earth and Fire Wave casts (79 with
  no other player animating): 134 for Earth Wave, 162 for Fire Wave. The repository plays one
  generic cast sound for every standard spell (the `magic_fire` attack kind's 160 in
  `ATTACK_KIND_SOUNDS`, `src/audio/coreAudioRules.ts`), so the Twinflame staff doubles that one.
  Four Water Wave casts were not consistent (one copy on three).
- **Impact sound.** An `area_sound` at the target, range 10, delayed to each spell's own arrival: 135
  twice for a landed Earth Wave (76 casts), 163 twice for a landed Fire Wave (10), and 227 twice on
  the 25 splashes. Standard spells' impact sounds are not modeled here; the splash's 227 plays for
  each spell through `hit_applied`.
- **Damage.** The second splat is the first's 40%, floored: 21 then 8, 42 then 16, 20 then 8. A first
  hit of 1 was followed by a blocked 0, and a splash blocked both.

## Tests

`playerAttackProfileSelection.test.ts`, `PlayerAutoAttackSystem.test.ts`,
`playerEffectDescriptors.test.ts`, `coreAudioRules.test.ts`, `autocast.test.ts` and
`equipmentSupport.test.ts`.
