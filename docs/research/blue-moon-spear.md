# Blue Moon spear, Break Shackles and Frostweaver

Covers the Blue Moon spear (`ItemID.FROSTMOON_SPEAR = 28988`) and the set it completes with the Blue
Moon helm, chestplate and tassets. Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. The spear is accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Items

- Spear: `FROSTMOON_SPEAR = 28988`.
- Armour, gameval `FROST_MOON_HELM = 29019`, `FROST_MOON_CHESTPLATE = 29013`,
  `FROST_MOON_TASSETS = 29016`, and their `_DEGRADED` copies 29041, 29037 and 29039 (the catalog's
  "New" and "Used" versions). Either version fills its slot (`BLUE_MOON_ARMOUR` in
  `src/core/combat/player/blueMoonSet.ts`).
- The `_BROKEN` pieces (29064, 29058, 29061) are not in the equipment catalog, so they cannot be worn
  here. [/w/Blue_Moon_armour](https://oldschool.runescape.wiki/w/Blue_Moon_armour) (rev 15347382)
  says the set effect still works with broken pieces.
- The Last Man Standing copies (`BR_FROSTMOON_SPEAR`, `BR_FROST_MOON_*`) are separate items and do not
  count.

## Combat

From [/w/Blue_Moon_spear](https://oldschool.runescape.wiki/w/Blue_Moon_spear) (rev 15355018):

- A two-handed bladed staff: +70 stab, +62 slash, +62 crush, +30 magic, +71 strength, 5% magic
  damage. Speed 5, range 1. The simulator reads these from the pinned cache, and
  `equipmentStats.test.ts` checks the cache against them.
- It autocasts the standard spellbook's elemental spells, the Arceuus combat spells and the Ancient
  Magicks, through the ordinary autocast styles.

Styles: [Module:CombatStyles](https://oldschool.runescape.wiki/w/Module:CombatStyles) (rev 15399017),
`Bladed Staff`: Jab (stab, Accurate), Swipe (slash, Aggressive), Fend (crush, Defensive), and the two
Spell styles. This is the new `bladed_staff` category in `src/types/attackStyles.ts`. Its buttons
use the staff's icons: the wiki's `CombatStyles (bladed staff, *)` images are pixel-identical to the
staff ones.

[/w/Bladed_staff](https://oldschool.runescape.wiki/w/Bladed_staff) (rev 15355048) also lists the
Staff of the dead family as bladed staves. The simulator keeps those on the `staff` category; moving
them is outside this change.

## Animations and sounds

Observed in game (community encounter recordings), one recording of another player who wore the spear
without the rest of the set:

- Poses on 51 pose sets: ready 1713, turn 1702, walk 1703, walk back 1704, sideways 1706 and 1705,
  run 1707. These are the Zamorakian spear's (`HUMAN_ZAMORAKSPEAR_*`).
- Block `HUMAN_STAFF_BLOCK = 415`, 9 times.
- Undead Grasp autocasts, 62 times: `HUMAN_SPELLCAST_GRASP = 8972` with the spell's own
  `UNDEAD_GRASP_CAST_SPOTANIM = 1862`, and `area_sound 5055` 30 cycles later on 60 of them (227, the
  splash, on 2). These are the spell's, not the spear's.

The spear's melee swings were never observed, and no public source names them. **Policy:** it swings
the Zamorakian spear's clips, whose poses it shares: Jab 1711, Swipe 1712, Fend 1710, with the
Zamorakian spear's captured swing sounds (2562, 2556, 2555). See `STYLE_ATTACK_ANIMATIONS` in
`src/data/weaponAnimations.ts` and `STYLE_ATTACK_SOUNDS` in `src/audio/coreAudioRules.ts`. The spear's
wiki page has no sound table.

## Break Shackles

The special attack (/w/Blue_Moon_spear § Special attack;
[/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks), rev 15410960):

- 50% energy. It needs the full Blue Moon set; without it the special is refused (no energy is spent
  and an ordinary attack is made), like the Scorching bow's on a non-demon.
- +1.5% accuracy and damage for every tick of bind on the target. The damage is capped at +112.5%
  (75 ticks), and the accuracy is uncapped, since the 30 October 2025 hotfix. The simulator applies
  them as exact per-mille stages on the attack roll and the max hit, floored
  (`breakShacklesProfile` in `src/core/combat/player/playerAttackProfileSelection.ts`).
- The ticks are those left on the bind when the special is launched (`npcBoundTicksRemaining` in
  `src/core/actors/NpcActor.ts`). An Ice Barrage cast the tick before gives 32, the most an ordinary
  target can hold.
- "After dealing damage, the binding effects are removed from the target." The `unbind` effect ends
  the bind on the hit tick. **Policy:** the shared freeze immunity then runs from that tick, as it
  would from a natural thaw; the wiki names no immunity for Break Shackles. A bind that is reserved
  for a later tick (the Scorching bow's) is not active yet and is left alone.
- It "uses the Fend animation", so it plays 1710. No public source names a graphic or sound for it,
  so it shows none and plays the Fend swing's sound.
- It is a melee special. While the spear casts, a toggled special is neither fired nor spent, and it
  stays armed for the next melee attack (`SpecialAttackDef.attackType`, melee by default).

Not modeled:

- "Yama is considered indefinitely bound in his final phase, guaranteeing a hit and granting the
  maximum damage increase." The Yama encounter does not mark him as bound.
- The combo: "When the special attack is used while casting movement impairing attack spells, the
  next activation of the Frostweaver effect will also trigger the special." Here, an armed special
  waits for the next ordinary melee attack, and a Frostweaver hit is never the special.
- "The special attack ... actually grants Strength experience." Here it grants experience by the
  selected style, as every special does.

## Frostweaver

From /w/Blue_Moon_armour § Set effect: with the spear and the full set, after a cast that "would bind,
freeze or root a target", there is a chance of "a melee attack instantly, without any action delays":

- 20% after a standard spellbook Bind spell or an Ancient Ice spell, "even if it does not bind a
  target";
- 50% after an Arceuus Grasp spell, likewise.

`rollFrostweaverAfterCast` in `src/core/combat/player/frostweaver.ts` implements it after the cast
launches. **Policies**, since the wiki leaves these open:

- **Successful cast.** A cast whose accuracy roll succeeds. The page's strategy counts "spells that
  land", and the chance applies "even if it does not bind", which a splash would not need to say. The
  chance is drawn on every eligible cast, landed or not, so a cast's accuracy cannot shift the rolls
  after it.
- **Timing.** On the cast's own tick, outside the attack cooldown, so the cast keeps its five-tick
  delay. The renderer shows the later of the two animations on that tick, the jab.
- **Reach.** It is the "automatically performed" attack, which "can hit targets across diagonal
  spaces and over small fences or walls". It needs the target within one tile, diagonals included,
  and ignores walls. Further away, the chance is spent and nothing happens.
- **Style.** The page names the hit's animation, the Jab, and says it gives Strength experience. It
  rolls stab with the Aggressive stance (Swipe's) and grants Strength experience.
- **Theoretical DPS.** The HUD's theoretical DPS rates the cast alone and leaves out the jab
  (`SimulationEngine.getAdjustedTheoreticalDps`): its chance, reach and landed-cast rule are this
  page's policies, not a stable share of the damage.

Inputs that are not available:

- Bind, Snare and Entangle are not in the spell catalog, so they cannot be cast. Their 20% is in the
  table, ready for them.
- Grasp spells do not bind here (their bind chance and duration, from
  [/w/Grasp_spells](https://oldschool.runescape.wiki/w/Grasp_spells), rev 15393916, are not
  modeled). Frostweaver still triggers on them, as the wiki says, but Break Shackles finds no Grasp
  bind to scale from.
- Ice spells freeze as `src/core/combat/player/spellHitEffects.ts` models them
  ([/w/Ice_spells](https://oldschool.runescape.wiki/w/Ice_spells), rev 15410917).

None of the set effect or the special was observed: the only recording of the spear has no Blue Moon
armour. Tests: `PlayerAutoAttackSystem.blueMoon.test.ts`, `playerAttackProfileSelection.test.ts` and
`postHitEffects.test.ts`.
