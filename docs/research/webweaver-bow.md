# Webweaver bow

Covers the charged Webweaver bow (`ItemID.WILD_CAVE_WEBWEAVER_CHARGED = 27655`); the uncharged bow
(`WILD_CAVE_WEBWEAVER_UNCHARGED = 27652`) cannot fire and stays unverified. Gameval names are from
RuneLite (BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. It is accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Combat

From [/w/Webweaver_bow](https://oldschool.runescape.wiki/w/Webweaver_bow) (rev 15309891):

- A bow (`bow` category): speed 4, so Accurate 4, Rapid 3 and Longrange 4 ticks, and attack range 9,
  10 on Longrange, from the pinned cache's stats (+85 ranged attack, +65 ranged strength). It
  "generates its own ammo", so it needs no arrows.
- **Revenant ether.** It "requires revenant ether to fire", 1 per shot. Ether is not tracked; the bow
  is always charged. That is a limitation.
- **Wilderness passive.** "When attacking any NPC in the Wilderness, an additional 50% ranged
  accuracy and damage boost is applied." The simulator has no Wilderness, so it is not modeled. That
  is a limitation.

## Swarm

"Swarm, which consumes 50% of the player's special attack energy. The special attack hits an enemy
four times in succession with doubled accuracy" (/w/Webweaver_bow § Special attack), rolled
separately: "It doubles the value used for the accuracy roll on all four. Yes, they're rolled
separately" (Mod Ash, 8 April 2023, cited there). `swarmProfile` in
`src/core/combat/player/playerAttackProfileSelection.ts` is four independent hits, each with the
ordinary attack roll doubled. The registry entry is in
`src/core/combat/player/specialAttacks/registry.ts`.

- **Damage.** The page says each hit deals "up to 40%, rounded up, of the player's max hit". That is
  not followed. Observed in game (community encounter recordings), 7 specs in 5 recordings, each hit
  rolls up to the ordinary max hit. For every spec, the ordinary max hit was computed with this
  repository's formula from the recorded gear and Ranged level (Rigour, elite void):

  | Max hit | Hits    |
  |--------:|---------|
  | 35      | 17, 14, 18, 34 |
  | 34      | 29, 24, 25, 27 |
  | 34      | 9, 26, 30, 13  |
  | 28      | 28, 22, 26, 20 |
  | 35      | 35, 19, 35, 14 |
  | 37      | 30, 37, 33, 36 |
  | 37      | 10, 35, 31, 29 |

  No hit exceeds the computed max, all four max-hit splats (28, 35, 35, 37) equal it, and 23 of the
  28 are above 40% of it rounded up (12 to 15). The 40% cap is the maintainers' decision to drop: the
  observations contradict the wiki's statement.
- **Poison.** "Each hit also has a chance to inflict poison, starting at four damage." Severity 20
  starts at 4, since poison damage is `floor((severity + 4) / 5)`
  ([/w/Poison](https://oldschool.runescape.wiki/w/Poison), rev 15409179). The page gives no chance;
  each hit takes /w/Poison's ranged one, "1/8 for ranged" (Mod Ash, 5 July 2017: "Damage must be
  non-zero"). That chance is a simulator policy. The poison goes through the existing special-attack
  `poison` effect, rolled per hitsplat at launch and applied only by a damaging hit.
- **Timing.** Observed in game, on 7/7 specs at distance 4-5 from a size-7 target: the first hit lands
  with the ordinary shot's delay (2 ticks there) and the other three together a tick later. Other
  distances are assumed to keep that spacing.

## Visuals and sounds

Observed in game (community encounter recordings), 7 specs by the recording's own player:

- **Swarm.** `HUMAN_SPECIAL01_WEBWEAVER = 9964` with `FX_WEBWEAVER01_LAUNCH_SPOTANIM = 2354` on the
  player at height 0, on the cast cycle, 7/7. The 50% energy drop is visible on 7/7. No sound plays,
  local or `area_sound`, that is attributable to the spec, and no projectile attributable to it.
  `FX_WEBWEAVER01_IMPACT_SPOTANIM = 2355` was never seen, so it is not shown.
- **Ordinary shot.** Never observed: no recording has one, by its player or any other (all 122
  recordings scanned; the recordings' player used another bow for ordinary shots). No recording
  shows the cache's wild cave bow arrows (1574, 1611, 2282, 2283) or `FX_WEBWEAVER01_IMPACT_SPOTANIM`
  at all. The wiki gives no graphic: the bow "is identical in function to Craw's bow" (/w/Webweaver_bow),
  and [/w/Craw's_bow](https://oldschool.runescape.wiki/w/Craw%27s_bow) (rev 15411947) describes no
  projectile either; Craw's bow is not in the repository. Nor do the wiki's sound ID lists name a
  sound for either bow.
  - **Arrow and launch graphic (assumed).** RuneLite gameval names two "wild cave" bow arrows, the
    revenant ether bows': `WILD_CAVE_BOW_ARROW_TRAVEL = 1574` / `_LAUNCH = 1611`, and
    `WILD_CAVE_BOW_ARROW_TRAVEL02 = 2282` / `_LAUNCH02 = 2283`. In the pinned cache the first pair is
    model 3473, an older model from Craw's bow's era, and the `02` pair model 47410, which sits between
    the Venator bow's arrow (46991, 46993) and Swarm's own graphics (`FX_WEBWEAVER01_*`, 47227) from
    the Webweaver's release. The `02` pair is therefore taken to be the Webweaver's
    (`WEBWEAVER_BOW_VISUALS` in `src/data/weaponCombatVisuals.ts`): 2283 on the player at height 96, 2282
    in flight. Its launch graphic uses sequence 366, as dragon arrows' 1116 does.
  - **Flight (assumed).** Every launched arrow's here: heights 163/146, slope 15, start delay 41, as on
    the Twisted bow's observed dragon arrow (1116/1120), and the `bow` category's timing.
  - **Animation and sound (assumed).** The uncharged bow's generated attack animation, `HUMAN_BOW =
    426` (`src/data/weaponAnimations.ts`), and the generic bow sound.

  These are limitations.
- **Swarm draws no arrow.** Its visuals (`SPECIAL_ATTACK_VISUALS` in `weaponCombatVisuals.ts`) have
  no projectile, so the bow's arrow does not fly on a spec.

## Tests

`specialAttacks.test.ts`, `playerAttackProfileSelection.test.ts`, `playerEffectDescriptors.test.ts`,
`coreAudioRules.test.ts` and `equipmentSupport.test.ts`.
