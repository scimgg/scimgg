# Magic shortbow

Implemented: the magic shortbow (`ItemID.MAGIC_SHORTBOW = 861`) and its imbued copy (`MAGIC_SHORTBOW_I = 12788`), their arrows and Snapshot. No packet capture or community recording of either bow exists yet.

Gameval names are from RuneLite (BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit `75590423cde5fbd6a7e6fe089b8a0c9a60ed68b1`. Wiki pages were read on 2026-12-22 at the revisions given.

## Combat

From [/w/Magic_shortbow](https://oldschool.runescape.wiki/w/Magic_shortbow) (rev 15183117) and [/w/Magic_shortbow_(i)](https://oldschool.runescape.wiki/w/Magic_shortbow_(i)) (rev 15200994):

- A `bow`, speed 4 (3 on Rapid), attack range 7 (9 on Longrange), 50 Ranged. Ranged attack +69, or +75 imbued.
- **Arrows.** It "can fire arrows up to amethyst". Dragon arrows need a dark, twisted, 3rd age, venator or scorching bow ([/w/Arrows](https://oldschool.runescape.wiki/w/Arrows), rev 15402238). Seeking dragon arrows are refused as dragon arrows are: the page's Seeking arrows table lists the same five bows for seeking dragon arrows. Ice arrows (78) need a yew bow or stronger (the same page; [/w/Ice_arrows](https://oldschool.runescape.wiki/w/Ice_arrows?oldid=15397285), rev 15397285), so this bow and every other arrow bow here fire them.

Hits land on the ordinary bow table, `1 + floor((3 + distance) / 6)`, plus the tick every hit on an NPC adds ([/w/Hit_delay](https://oldschool.runescape.wiki/w/Hit_delay), rev 15406093).

## Snapshot

- **Energy.** 55%, or 50% imbued.
- **Hits.** Two arrows. Whether their accuracy rolls are independent is unconfirmed. **Simulator policy:** accuracy and damage are rolled separately for each arrow. They land on the same tick: the wiki's Snapshot.gif shows both hitsplats (1 and 6) appear together, and /w/Hit_delay excepts only the dark bow's second arrow from the bow table.
- **Accuracy.** "Looks to me like it's a 43% buff, not a nerf" (Mod Ash, 18 September 2018, cited there), which the page reads as 10/7. Prayers count (Mod Ash, 23 May 2021), and so do void and a Slayer helmet, which the page excludes from damage only.
- **Max hit.** `floor(0.5 + (visible Ranged level + 10) × (ammo ranged strength + 64) / 640)`. The level includes potion boosts. Prayer, void, the Slayer helmet (i), stance and all worn ranged strength are ignored. At 112 Ranged, amethyst arrows give 23 and rune arrows 22.

## Visuals and sounds

- **Ordinary shot (assumed).** `HUMAN_BOW = 426` with the fired arrow's own launch and travel graphics, as every other bow, and the bow sound 2700.
- **Snapshot.** Clip `SNAPSHOT = 1074` with `SP_ATTACK_SNAPSHOT_SPOTANIM = 256` on the player, firing `SP_ATTACK_GLOW_ARROW_TRAVEL = 249`. Snapshot.gif shows the green glowing arrow on the string and in flight, twice. In the pinned cache 249 and 256 share model 3473.
- **Release times.** Seq 1074 releases at cycles 21 and 50 by its frame lengths. The clip's 20 ms frames agree within a few cycles. The flight of 5 cycles a tile is a simulator policy that brings the second arrow in by the hit tick.
- **Second launch graphic.** In the clip the second draw shows the arrow on the string again. The player graphic is one per tick here, so it is not shown.
- **Sound (unconfirmed).** `snapshot` (2545), by name ([/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000), rev 15429535).

Broad arrows (4160), which had no graphics on any bow, now use `SLAYER_BROAD_ARROW_LAUNCH = 325` and `_TRAVEL = 326`. Poisoned arrows, which had none either, fly with their plain arrow's graphics. Their stats are read from their own items, and equal the plain arrow's in the pinned cache. They do not inflict poison: the simulator models weapon poison only for melee ([/w/Poison](https://oldschool.runescape.wiki/w/Poison?oldid=15409179), rev 15409179). Fire arrows other than the lit bronze one still have none.
