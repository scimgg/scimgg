# Arkan blade

Covers the Arkan blade (`ItemID.ARKAN_BLADE = 30955`) and its special attack, Flames of Ralos.
Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. No capture of the blade exists; it is verified on
observations in game (community encounter recordings; see
[the evidence note](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)), in
`VERIFIED_WEAPONS` in `src/data/equipmentVerification.ts`. Counts below are swings in the
recordings; sounds are counted only for the recording's own player.

## Combat

From [/w/Arkan_blade](https://oldschool.runescape.wiki/w/Arkan_blade) (rev 15255954):

- Bonuses: +55 stab, +70 slash, +64 strength, +1 prayer. One-handed; 60 Attack. The simulator reads
  them from the pinned cache, and `equipmentStats.test.ts` checks the cache against these values.
- Styles: `CombatStyles|Slash Sword`, which is Chop (slash, Accurate), Slash (slash, Aggressive),
  Lunge (stab, Controlled), Block (slash, Defensive): the `slash_sword` category. Speed 4, range 1.

## Swings and sounds

Neither gameval nor the wiki names an ordinary swing or swing sound of the blade's own, and its page
has no sound table. It takes the shared slash-sword set: `human_sword_slash` (390) on the slash
styles and `human_sword_stab` (386) on Lunge (`src/data/weaponAnimations.ts`), with the slash sound
2500 and the sword stab 2501 (`src/audio/coreAudioRules.ts`). Observed in game (community encounter
recordings): Slash plays 390 (166 swings, 83 with sound, all 2500) and Lunge plays 386 (18 swings, 9
with sound, all 2501), with no delay. Chop and Block are not seen; as slash styles they take Slash's
swing. The poses are the default set (808, 819 to 824).

Wielding it plays 2248, not the 2238 a weapon's kind would give: observed on 30 of 34 wields, the
rest silent or 2238 alone (`WEAPON_EQUIP_SOUNDS` in `src/audio/coreAudioRules.ts`).

## Flames of Ralos

From the blade's page and [/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks)
(rev 15410960):

- 30% special attack energy.
- One hit with +50% accuracy and +50% damage (attack and damage roll modifiers 50%), rolled against
  the target's slash defence whatever style is selected.
- "If the attack is successful, it will apply a strong burn effect to the target, dealing 10 damage
  over 40 ticks (24 seconds)." Burns stack with each use and with other burns.

[/w/Burn](https://oldschool.runescape.wiki/w/Burn) (rev 15410099): a burn deals one damage every four
ticks, 10 over 40 ticks; up to five stacks share one four-tick clock and each pulse deals the stack
count; further burns are discarded. The Arkan blade's is a strong burn, refused only by monsters
immune to strong burns.

What plays is not ten pulses one period apart. Observed in game (community encounter recordings),
34 specials: a fresh burn splats on the special's own impact tick and then every four ticks, eleven
splats in all. Seven specials on a target that outlived the burn each show exactly those eleven; a
burn joining one already running keeps that clock. Community encounter recordings of 157 fresh burns agree, and
show how long a joining one lasts: laid on a pulse tick it has eleven pulses (36 of 36), laid between two it has
ten, so its last possible pulse is 40 ticks after the hit. No special that hit 0 started a burn on its impact tick. The recordings
take precedence, as they do for the Scorching bow's six-splat burn.

The simulator registers it as one `burn` post-hit effect with 11 pulses, the first on the impact tick
(`firstPulseDelayTicks: 0`) and the last at most 40 ticks later (`lifetimeTicks`), and `strong` severity on the shared burn owner
(`src/core/combat/burnStacks.ts`), so it stacks with Burning claws and Scorching bow burns and obeys
the five-stack cap. As a post-hit effect it lands only on a hit that deals damage.

Visuals, from gameval: `AnimationID.VMQ4_ARKAN_BLADE_SPECIAL = 12297` and
`SpotanimID.VMQ4_ARKAN_BLADE_SPECIAL_SPOTANIM = 3336` on the player. Gameval also names
`VMQ4_ARKAN_BLADE_SPECIAL_SPOTANIM_F = 3337`, the body type B copy. Observed in game (community
encounter recordings): all 68 specials play 12297 and draw 3337 on the wielder, and every wielder
seen is body type B. The simulator's player is always body type A, so it draws 3336, which no
recording shows. Both spotanims run sequence 12298, which, like 12297, carries no frame sounds in the
pinned cache. Of the 34 specials whose energy is visible, 33 drop 30%.

Sound: `arkan_blade_special_attack_01`, id 10601
([/w/List_of_sound_IDs/10001–11000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/10001%E2%80%9311000),
rev 15411164), observed on the swing tick with no delay on all 34 of the recording's own player's
specials.

## Open questions and policies

- **Body type A graphic.** 3336 is taken from its gameval name; only the body type B copy is seen.
- **"Successful".** Taken as a hit dealing damage, as for every other damage-gated special effect;
  an accurate roll of 0 lays no burn, which agrees with the recordings.
- **Chop and Block** are not seen; they take the slash swing and sound by attack type.
