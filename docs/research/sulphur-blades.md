# Sulphur blades

Covers the sulphur blades (`ItemID.SULPHUR_BLADES = 29084`). Gameval names are from RuneLite
(BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Values marked **observed** are observed in game (community
encounter recordings; see [the evidence doc](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)),
with counts, all of them on other players. They are accepted with limitations
(`WEAPON_VERIFICATION_LIMITATIONS` in `src/data/equipmentVerification.ts`).

## Combat

From [/w/Sulphur_blades](https://oldschool.runescape.wiki/w/Sulphur_blades) (rev 15192275):

- Two-handed, +11 stab, +72 slash, +64 strength, speed 4, range 1.
- `CombatStyles|Slash Sword`, the `slash_sword` category: Chop, Slash and Block on slash, Lunge on stab.
- No special attack.
- "it performs two independently rolled hits per attack. The maximum damage of each hit is determined
  by calculating the combined max hit as normal and dividing it by two. If the combined max hit is
  odd, one max hit is rounded up while the other is rounded down (e.g., 45 → 22 + 23)."
  [/w/Multi-hit_weapons](https://oldschool.runescape.wiki/w/Multi-hit_weapons) (rev 15311031) lists
  them with the glacial temotli and earthbound tecpatl.

The simulator reads the bonuses and speed from the pinned cache; `equipmentStats.test.ts` checks the
cache against these values.

In the simulator (`twinWeaponProfile` in `playerAttackProfileSelection.ts`) the attack is an
`independentHits` profile: the combined max hit is the ordinary one, with the ordinary gear and
target modifiers, and each of the two hits rolls its own ordinary accuracy and a uniform 0 to its
half, floored on the first and rounded up on the second. Both land on the same tick.

## Swings, poses and blocks

| Value | Id | Source |
|---|---|---|
| Every swing | `BARROW_TORAG_CRUSH` 2068 | **observed**: 110 swings across 2 recordings |
| Poses | the default 808 set | **observed**: 15 pose sets |
| Block | `HUMAN_SWORD_DEF` 388 | **observed**: 13 blocks |

The gameval has `SULPHUR_BLADE_SLASH` 10990, but no recording plays it, and in the pinned cache (2772)
it is a copy of 2068: the same 11 frames with the same lengths, so either draws the same swing. The swings observed cannot be split by style, so Lunge is assumed
to play 2068 too.

## Sounds

No sound is attributable, and none is named for the blades:

- **Recordings.** Only other players wield them (2 recordings); no recording player ever does. No
  area sound comes from the swinging player (by `from`) on any of the 110 swings, and none placed
  on their tile recurs within 40 cycles (each id at most once). The only local sound recurring on
  their swing cycles is `tob_nylocas_hit` 4020, an NPC's.
- **Wiki.** /w/Sulphur_blades (rev 15192275) has no Sound effects section, nor do
  /w/Glacial_temotli (rev 15359046) or /w/Earthbound_tecpatl (rev 15193211). The List of sound IDs
  pages 1001–12000 (revs 15411137–15411170) name no sulphur-blades or temotli sound; the earthbound
  tecpatl has its own (`earthbound_tecpatl__slash` 10478, `earthbound_tecpatl_stab_01` 10600).
- **Cache.** Neither 2068 nor 10990 carries frame sounds in the pinned cache (2772).

The blades therefore play the slash-sword set of their category, as the Blade of Saeldor does by the
same assumption: `hacksword_slash` 2500 on the slash styles and `hacksword_stab` 2501 on Lunge
([/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000),
rev 15411138). This is one sound per attack, not one per hitsplat.

## Open questions and policies

- **Lunge** is not observed; its animation is assumed.
- **Swing sounds** are not observed.
- The glacial temotli and earthbound tecpatl, which the wiki describes the same way, are not changed
  here.
