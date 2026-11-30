# Crimson kisten

Covers the crimson kisten (`ItemID.CRIMSON_KISTEN = 33631`) and its special, Brutal Swing. Gameval
names are from RuneLite (BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Values marked **observed** are observed in game (community
encounter recordings; see [the evidence doc](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)),
with counts. It is accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Combat

From [/w/Crimson_kisten](https://oldschool.runescape.wiki/w/Crimson_kisten) (rev 15396945):

- Two-handed, +80 crush, +56 strength, speed 4, range 1.
- `CombatStyles|Spiked`: Pound, Pummel and Block on crush and Spike on stab, the existing `spiked`
  category.

The simulator reads the bonuses and speed from the pinned cache; `equipmentStats.test.ts` checks the
cache against these values, and `src/data/__tests__/specialAttacks.test.ts` the cache's 50% cost.

## Swings, poses and blocks

| Value | Id | Source |
|---|---|---|
| Crush styles | `HUMAN_WEAPONS_CRIMSON_KISTEN_ATTACK` 14253 | **observed**: 10 swings (1 the recording player's) |
| Spike | `HUMAN_WEAPONS_CRIMSON_KISTEN_ATTACK_ALT` 566 | wiki: the update changed the attack animation and "the original remains for its stab attack style"; not observed |
| Idle | `HUMAN_WEAPONS_CRIMSON_KISTEN_READY01` 14251 | **observed** |
| Walk and turns | `HUMAN_WEAPONS_CRIMSON_KISTEN_WALK_F` 14252 | **observed**: 14252 fills all six walk and turn slots |
| Run | `HUMAN_WEAPONS_CRIMSON_KISTEN_RUN_F` 14254 | **observed** |
| Block | `HUMAN_WEAPONS_CRIMSON_KISTEN_DEF` 14257 | **observed**: 19 blocks |

The pose set is the same on all 96 observed pose sets.

In the pinned cache, 14253 and 14255 are the same 21 frames with the same lengths, so the crush
styles' ordinary swing looks exactly like Brutal Swing without its graphic (3908). That is the
8 July 2026 change: the update made the special's animation the standard attack, and "the original
remains for its stab attack style" (/w/Crimson_kisten § Changes and Trivia, quoting the Jagex news
post: "using the Special Attack animation as the weapon's standard attack feels like a better fit").
The recording player's swings are all on Pummel (combat mode 1, weapon type 16, Spiked); the other
players' styles are not recorded, and every one of their 9 ordinary swings plays 14253.

## Sounds

In the pinned cache (2772), the clips carry frame sounds, which `FrameSoundTracker` plays from the
clip rather than any swing rule:

| Clip | Frame sounds (frame) | Cycles after the swing starts |
|---|---|---|
| 14253, crush styles | 11874 (5), 11875 (8), 11873 (11) | 13, 22, 31 |
| 566, Spike | 11872 (6), 11871 (8) | 22, 30 |
| 14255, Brutal Swing | 11874 (5), 11875 (8), 11997 (11) | 13, 22, 31 |

The recordings log the client's frame sounds for the recording player only, as plain sounds from the
player; no recorded area sound carries any of these ids, for the recording player or anyone else.

- **Brutal Swing.** **Observed**: all three of 14255's frame sounds on 18/18 of the recording
  player's specials, at 13, 22 and 31 cycles, and no server sound recurs (none on the 18, and no area
  sound recurs on any of the 90 specials observed). The kisten is therefore a silent-special weapon
  (`SILENT_SPEC_WEAPONS` in `coreAudioRules.ts`): the clip supplies the whole sound, and nothing is
  played twice.
- **Crush styles.** The recording player's one 14253 swing carried the server sound `unarmed_punch`
  2566 ([/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000),
  rev 15411138) at 0. The same recording plays 2566 on the player's unarmed punch (422), so it is
  the server's swing sound, not a frame sound, and it plays beside the clip's frame sounds. A server
  sound at delay 20 on the same cycle is a hit sound and is not modeled here.
- **That swing's frame sounds were 566's**, not 14253's: 11872 at 22 and 11871 at 30 cycles, and the
  clip ended after 54 cycles, which is 566's length. The 9 other players' 14253 swings each run 74
  cycles, the cache's 14253's length (as 88 of the 90 Brutal Swings run 74, 14255's identical lengths;
  the other two are cut short or held). With one swing
  against nine, the cache's frame sounds are kept for 14253; why that swing ran 566 is open.
- **Spike** is not observed, and is assumed to play 2566 with 566's frame sounds.

## Brutal Swing

From /w/Crimson_kisten § Special attack and [/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks)
(rev 15410960):

- 50% energy; rolls against crush defence (the 8 July 2026 update changed it from slash).
- "four separate accuracy rolls in a single hit. If at least one roll succeeds, the attack deals
  70-110% of the player's maximum hit, with additional successful rolls increasing the attack's
  minimum and maximum hit by 20%": 1 roll 70–110%, 2 rolls 90–130%, 3 rolls 110–150%, 4 rolls
  130–170%.
- "If the special attack is used against an enemy where the player is guaranteed a successful hit,
  the attack will act as if all four rolls were successful."
- No accuracy or damage modifier beyond the bands.

**Observed**: 17/18 of the recording player's specials drop 50%; `HUMAN_WEAPONS_CRIMSON_KISTEN_SPECIAL` 14255 with `VFX_CRIMSON_KISTEN_SPECIAL` 3908 at height
0 on 16/18, no delay.

In the simulator (`BRUTAL_SWING_PROFILE` in `playerAttackProfileSelection.ts`) it is one hitsplat on
an `accuracyBranchedSplit` profile with `selection: 'accurateCount'`: all four attempts roll the
ordinary crush accuracy, and the number that land picks the band. Each band's ends are floored
fractions of the ordinary max hit, and the damage is uniform across it. A guaranteed hit lands all
four (`playerAttackPlanTransforms.ts`).

## Open questions and policies

- **Band rounding.** Both ends are floored (`floor(max × 0.7)` to `floor(max × 1.1)`); the wiki does
  not state the rounding, and the observed damage cannot settle it without the max hits.
- **All four miss.** Deals 0, as the wiki's "if at least one roll succeeds" implies.
- **Spike** is not observed: its animation follows the wiki and its sound is assumed.
- **14253's frame sounds** were not heard on the recording player's one swing, which played 566's
  (see Sounds). They are kept from the cache; a second observation would settle it.
