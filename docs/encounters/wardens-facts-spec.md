# Tumeken's Warden, from the enrage: facts spec

What the recordings and the Wiki show of the last phase of the Wardens fight, from the enrage to the kill. What they leave open is in the [open questions](./wardens-open-questions.md), and what the simulator does about it in the [policy](./wardens-policy.md). Elidinis' Warden is not covered: every recorded kill ends on Tumeken's.

Sources:

- **Recordings** = 31 third-party RuneLite recordings (format 6, 2026-11-25 to 2026-12-22, raid levels 150 to 440, one to four players). Four pairs are two players' views of one kill, so they hold 27 kills. They belong to the players who made them and are not in the repository. Each is cited by its UTC start. A 28th kill, 2026-12-24 00:57, came later and is used only where named. The numbers the tests need are in [`wardensCapture.ts`](../../src/encounters/wardens/__tests__/fixtures/wardensCapture.ts).
- **I2** = the private packet capture `toa-insanity-raid-level-170-full-raid-solo-packet-data.txt` (2026-12-25, a whole solo raid at raid level 170). It holds one more kill, not counted in the totals below, and is used only where named. Its invocations are Overclocked, Overclocked 2, Insanity, Walk the Path and one that starts every path at level 3. At the Wardens Crondis and Apmeken were both at level 4 (varbits 14376 and 14379). H is its tick 2342.
- **S** = [Tombs of Amascut/Strategies](https://oldschool.runescape.wiki/w/Tombs_of_Amascut/Strategies?oldid=15434007), **W** = [Tumeken's Warden](https://oldschool.runescape.wiki/w/Tumeken%27s_Warden?oldid=15430751), **T** = [Tombs of Amascut](https://oldschool.runescape.wiki/w/Tombs_of_Amascut?oldid=15439241).
- **RL** = RuneLite gameval (BSD-2-Clause) at `c6ab3b17068ea931c6ff9291618228db26c5b963`.

Labels: **Recorded** (every case shows it, with the count), **Wiki** (stated there, not seen), **Fitted** (a value or draw chosen to match the counts; no source states it).

The raid level is varbit 14380, or the same bits (12 up) of varplayer 3592 where the varbit never changed during a recording, and the path levels are 14376 (Crondis) and 14379 (Apmeken). One kill, 2026-12-19 04:55, shows no raid level; its heal fits 165, which its damage counts use.

Ticks are `H + n`, where H is the tick the Warden heals. Tiles are local to map square 61_80, level 1: world tile minus (3904, 5120). "The Insanity kill" is 2026-12-16 19:40, raid level 440.

## The Warden and the phantoms

| Fact | Value | Basis |
|---|---|---|
| Warden | NPC 11762, size 5, south-west tile (30, 32), facing 1024 (north) throughout | Recorded, 27 of 27 |
| Zebak's Phantom | NPC 11774, size 5, (39, 33), facing 703 | Recorded, 27 of 27 |
| Ba-Ba's Phantom | NPC 11775, size 5, (21, 33), facing 1345 | Recorded, 27 of 27 |
| Phantom behind the Warden | NPC 11767, size 8, (28, 7), facing 1030; becomes 11768 on H + 9 | Recorded, 27 of 27 |
| Hitpoints | 880 × (1 + 0.4 × raid level / 100) × 1, 1.9, 2.8 or 3.4 for one to four players, rounded to the nearest 10 | 880: W. Raid level: T ("for every 5 raid levels ... 2%"). Party factors and rounding: Fitted, exact for 26 of 26 kills with a known raid level |
| Enrage | At or below 5% of maximum, once, healing 20% of maximum | W, S. Recorded: the heal is exactly 20%, and the health before it was 2.5% to 4.8% |
| Defence | Resets to 180 at the enrage, drained to no less than 120 | W |
| Warden while enraged | 9684 on H, 9685 from H + 2, spotanim 2219 every 3 ticks, no attack | Recorded, 27 of 27 |
| Phantom behind him | 9718 with spotanim 2231 on H, then spotanim 2229 (every 2 ticks from H + 11), and spotanim 2230 two ticks before each row starts to fall, from the second row on | Recorded, 27 of 27 |

## Floor

Nine rows, y 37 to 45, x from and to: 37: 28–36, 38: 27–37, 39: 26–38, 40: 25–39, 41: 24–40, 42: 23–41, 43 to 45: 22–42. 147 tiles. Recorded, 27 of 27.

- **Rows fall from the back** (y 45 first) over 4 ticks from H + 6, and then one every 18 ticks: H + 24, H + 42 and so on. In the Insanity kill every 12. Row 37 never falls. Recorded: 147 rows, all on schedule; eight rows fell in two kills. I2 also had one every 12, and all eight fell.
- **Within a row** the middle column (x 32) always goes on the first tick (147 of 147). The rest are spread over the four: 830, 790, 708 and 491 of 2,819 tiles. A tile almost never goes on the same tick as its neighbor nearer the middle (98 of 2,672, 88 of those both on the first tick). All 88 are the tile next to the middle, whose tick is even over the four (90, 77, 72 and 69 of 308) whatever the middle one's. From there outward each way, the next tile's tick by the last one's, with the 28th kill:

  | Last | 1st | 2nd | 3rd | 4th |
  |---|---|---|---|---|
  | 1st | 0 | 210 | 219 | 211 |
  | 2nd | 458 | 10 | 129 | 136 |
  | 3rd | 109 | 445 | 0 | 97 |
  | 4th | 60 | 82 | 318 | 0 |

  Fitted: never the same tick. After the first, 1/3 for each other tick; after any other, 2/3 for the tick before it and 1/6 for each of the other two (chi-squared 0.2, 3.9, 1.5 and 4.4 on 2 degrees of freedom).

- **Objects.** The floor is ground objects 45646, 45647 and 45648 (RL `TOA_WARDENS_WARPED_FLOORTILE_02` and its variants), rotation 2. A falling tile's becomes a broken edge at once, with projectile 2228 from the tile to (32, 10) (0 to 90 cycles, heights 0 to 800, slope 20; 2,819 of 2,819). The edge turns to open void (45738, or 45727, 45735 and 45737 on the back row) on the tick the tile south of it falls (2,252 of 2,252). Ids and rotations by tile are in the fixture and were the same in every kill.
- **Players.** A player on a tile as it falls is hurt and pushed off it on that same tick. I2, four of four: "You are pushed off.", player clip 1114, a forced move over 30 cycles that keeps their facing, and one hit. They act as usual on the next tick.

  | Tick | From | To | Hit |
  |---|---|---|---|
  | H + 43 | (31, 42) | (30, 41) | 20 |
  | H + 54 | (34, 41) | (33, 40) | 20 |
  | H + 67 | (26, 40) | (26, 39) | 23 |
  | H + 79 | (34, 39) | (33, 38) | 25 |

  The push is one tile south-west, as the Leviathan's rubble pushes, and south for (26, 40), which has no floor south-west. At raid level 170 the hits are rolls of 12, 12, 14 and 15 under the bolt's rule; a protection prayer was up for all four. In the 31 recordings nobody was on a tile as it fell or in the two ticks before. W, 1 September 2022: players are "no longer forced into unwalkable terrain when the phantom removes a row".

## Lightning

- **Rhythm.** Shadows (spotanim 1446) appear on three ticks and then none for three, from H + 5. A bolt (2197) lands on each shadowed tile exactly 3 ticks later (15,201 of 15,201), even if the tile has fallen since. The Insanity kill has the same rhythm. Recorded, 27 of 27.
- **Zones.** The tiles come from a fixed list of 38 overlapping 3×3 zones, clipped to the floor. By south-west tile, in order, x going up by 2: y 43, x 22 to 40; y 41, x 22 to 40; y 39, x 24 to 38; y 37, x 26 to 36; y 36, x 28 to 34. The six zones on the floor's sloping edges (first and last at y 41, 39 and 37) leave out their outer corner: (22, 43), (42, 43), (24, 41), (40, 41), (26, 39) and (38, 39) are struck only from the zones beside them.
- **The walk.** Each shadow tick goes through all 38 zones in that order, starting afresh, and decides for each whether to strike it:
  - the chance is c / (c + 1), where c is the row cycle: floor((the wave's first tick − (H + 5)) / 18), or / 12 with Insanity. So 0, then 1/2, 2/3, 3/4, 4/5 and on;
  - after three zones struck in a row the next is passed over, and after three passed over the next is struck;
  - a struck zone shadows one of its standing tiles, evenly. If that tile is already shadowed in the same three ticks, or none stands, it adds nothing.

  With a chance of 0 only the streak strikes, so the first three waves (two with Insanity) hit every fourth zone from the fourth: nine zones, which hold all 1,769 shadows of those waves in 26 kills. No number here is fitted.
- **How it was read.** The game sends shadows by 8×8 block of the map, and within a block in the order it made them. That order gives away which zone each one came from. Recorded:
  - all 1,293 shadow ticks of 28 kills can be sent in the order of this walk, and no four zones in a row are ever all struck or all passed over;
  - with the streak rule set, the chance was measured cycle by cycle (95% interval): 0.47–0.51, 0.65–0.70, 0.72–0.77, 0.76–0.83, 0.77–0.86 and 0.83–0.97 for cycles 1 to 6. The chance does not depend on what came earlier in the streak;
  - Insanity's cycles count by 12: counting by 18 fits its 41 later ticks far worse (log-likelihood −1,548 against −991);
  - the chance does not change with the player's tile, the number of players, the zone's place in the list, or what the last tick or wave struck. The lightning is **not aimed**.
- **Fit.** The walk replaced a step table with 12 fitted numbers. Its log-likelihood is about 590 higher on the 27 kills it was found on, and 24 higher on the 2026-12-24 00:57 kill, which was kept out. Run through the simulator, 27 kills give 13,675 shadows (13,574 recorded), a first-tick spread of 2.11, 1.72, 1.67, 1.35, 1.28 and 1.12 for cycles 1 to 6 (recorded 1.75, 1.58, 1.70, 1.45, 1.30 and 1.14), and 49.7% of a wave's tiles struck in the wave before as well (48.1%).
- **The held-out kill.** None of its 631 shadows falls outside the zones, none of the 69 in its first three waves outside the nine or on (42, 43), and no tile repeats within a wave. The walk gives 637. One tick is out of line: H + 19 has a single shadow where about six are usual. Its one bolt landed too, so the recording did not lose the rest. It is the only such tick of 1,293.
- **Falling rows.** A tile can still be shadowed on the tick it falls (238 were), never after.
- **Last row.** The 31 recordings have only two waves with one row left, two ticks of each: 2026-12-16 19:40 struck x 28, 30, 35, 36 and then 29, 32, 33, 34; 2026-12-19 04:55 struck 30, 32, 35, 36 and then 28, 29, 33, 34. The walk averages 5.3, 1.9 and 0.8 tiles there. It gives exactly four and then four in 2.7% of waves, so twice is rare (about 1 in 1,400), but none of the four ticks is odd on its own: 16% to 40% of simulated ticks are at least as unlikely. Eight tiles over the two ticks, as in both, comes in 31% of waves. No separate rule is needed.
- **I2, a second Insanity kill.** 499 shadows, where the walk on 12-tick cycles gives 498. One row was left from H + 94, and seven waves struck it: 6, 3, 0; 7, 1, 0; 5, 2, 1; 6, 3, 0; 7, 1, 0; 6, 2, 1 and 7, 0, 1. That is 59 shadows, where the walk gives 56.7 (at least as many in 20% of runs), so the last row has the ordinary walk. Their first ticks hold 44, where the walk gives 37.4 (0.6% of runs); the two waves above had 4 each, fewer than its 5.3.
- **Who is hit.** The tile the player stood on as the landing tick began counts: 143 of 152 bolts there hit, and none of 32 that only the tile at the tick's end matched. All nine that missed came 1 or 2 ticks after a bolt had hit that player; bolts 4 or more ticks after always hit (36 of 36). So one bolt a wave can hit a player. S describes a "small grace time after it has been struck", but for the tile.
- **Damage.** floor(roll × (1 + 0.4 × raid level / 100)), the roll even from 7 to 11 and the multiplier at most 2.5. Recorded: all 129 clean hits at 13 raid levels, with 27, 23, 24, 27 and 28 of each roll. At raid level 300 that is 15, 17, 19, 22 or 24. The cap (T: "damage capping out at +150%") shows in one hit, 17 at raid level 440. No prayer, party size or path level changes it.

## Phantom attacks

- **Pace.** Every 8 ticks before the enrage and every 5 after it (26 of 26 kills). The Insanity kill: Zebak every 7 and then 4, Ba-Ba every 6 and then 3. That is Insanity, not the paths: the 2026-11-30 05:16 attempt, which ended before the enrage, had slams 3 ticks apart (T's Insanity speed) with both paths below level 2, and its phantoms attacked every 7 and 6 as well. It states no path level; Ba-Ba's own room dropped 2250 and Zebak threw 2176 and 2178, which both change at level 2. Without Insanity, path levels up to 4 (Crondis) and 2 (Apmeken, six kills) did not change it. With Insanity, level 4 in both did not either: I2 has Zebak every 7 and then 4 (50 attacks) and Ba-Ba every 6 and then 3 (59 attacks). The one gap out of line is 5 ticks between two of Zebak's, before the enrage, as Ba-Ba's phantom arrived.
- **First enraged attack.** The one already due: 8 ticks after the last one before H (42 of 42), and 7 and 6 in the Insanity kill. If the phantom attacks on H itself the next is 5 later (8 of 10) or 8 (2 of 10, both Ba-Ba).
- **Zebak and Ba-Ba together.** Without Insanity they attack on the same ticks from H + 1 to the end (25 of 27 kills); in the other two Ba-Ba is 3 ticks behind throughout, after the 8-tick wait above.
- **Zebak's style.** One style an attack, for everyone. Magic 350, ranged 384. The chance of changing rises with the run: 41 of 207 after one of a style, then 36 of 160, 30 of 115, 24 of 84, 20 of 58, and 34 of 83 after six or more. It shows no link to prayers beyond that (after one of a style: 26 of 97 with everyone praying against it, 7 of 49 with nobody), nor to the time since H.
- **Zebak's projectile.** Clip 9626. One projectile from (39, 36) to (37, 39), 30 to 120 cycles, heights 200 to 500, slope 20. It lands 4 ticks after the launch, showing NPC 11744 for 3 ticks with spotanim 2186 (magic) or 2185 (ranged), and splits into one projectile per living player (0 to 90 cycles, heights 500 to 90, slope 127) that hits 4 ticks later: 8 in all. Crondis levels 2 and 3 change only the graphics (all 485 completed shots in 13 recordings). At level 4 and 5 the two flights are 30 cycles shorter and the hit comes on launch + 6 (49 of 49 in I2; the kill cut off the 50th).

  | | Magic | Ranged |
  |---|---|---|
  | Launch, Crondis level 0–1 | 2176 | 2178 |
  | Launch, level 2 and up | 2177 | 2179 |
  | Split | 2181 | 2187, 2188, 2189 or 2190 |
  | On the player (height 90) | 131 | 1103 |

- **Zebak's damage.** The protection prayer counts as it stood when the hit tick began. The right one stops everything (929 of 929 splats from H + 1 on, leaving out ticks with a bolt or rock too). Without it, 40 hits: 5 zeros and 6 to 36. Fitted: 0 to floor(16 × the bolt's multiplier), after an accuracy roll; the largest, 36 at raid level 320, is that maximum.
- **Ba-Ba's rocks.** Clip 9743. A rock (2250, 20 cycles late) on every tile a player stood on as that tick began (1,467 of 1,467), one for a shared tile. It hits 6 ticks later whoever began the tick on that same tile, no wider: 25 of 25 before the kill. With Insanity it is 2251 (`TOA_BABA_ROCK_FALL_FASTER`): in that kill and in the 2026-11-30 05:16 attempt, where Apmeken was below level 2. The six kills at Apmeken level 2 without Insanity had 2250. In Ba-Ba's own room 2251 comes with Apmeken level 2 instead, and all five recorded hits there landed 4 ticks after the attack. I2, at Apmeken level 4, has 2251 as well, both here (59 of 59) and in Ba-Ba's own room. Its one hit here came 4 ticks after the attack. RL also names 2252 (`TOA_BABA_ROCK_FALL_FASTEST`), which no recording has.
- **Rock damage.** The bolt's rule with a roll from 13 to 17: 25 of 25 hits at Apmeken level 0. Protect from Magic and from Missiles do not reduce it.
- **Path levels and damage.** T: a path's first level adds 8% to its enemies' damage and each later one 5%. I2's rock hit 33 at raid level 170 and Apmeken level 4. The most a rock can do there at level 0 is 28; with T's 23% on top of the raid level's multiplier, a roll of 16 is 33 exactly. Adding the two increases together gives 32 at most. The only other rock hit above level 0 (38 at raid level 320, level 2) fits that rule with a roll of 15. The bolts and the falling tiles, which are not the phantoms', fit without it. Zebak's part is not shown: every hit of his in I2 was prayed against.

## The kill

D is the tick NPC 11762 is removed. Recorded, 27 of 27 unless noted.

- D: five NPC 11765 (size 5) appear at (30, 32), (30, 27), (30, 22), (30, 17) and (30, 12) with clips 9691 to 9695 in that order, so 9691 is where he stood. No bolt lands and nobody is hurt from D on.
- D + 2 to D + 4, usually D + 3: Zebak's and Ba-Ba's phantoms go.
- D + 22 or 23: 11765 goes. D + 22: the phantom behind plays 9719 with spotanim 2232, and is gone on D + 25.

## Sounds

"Area" sounds come from the named actor or tile; delays are in cycles. Recorded in every kill that had the sound on.

| Event | Sounds |
|---|---|
| H, H + 1, H + 2 | Area 167; 6162; 6189, all at the Warden |
| A bolt lands | 6116, once a tick |
| Two ticks before a row starts to fall | 1465 and 6160 (139 of 139) |
| A row's first tick | Area 6247, 6153 (30), 6124 (60), 6219 (90) at (32, that row), range 9 |
| Four ticks after a row starts to fall | 6216 (132 of 132) |
| Ten ticks after a row starts to fall | 6107 (117 times; never in either Insanity kill) |
| Zebak launches | Magic 5823 and 5878; ranged 5819 and 5896 (each second one 120, or 90 with the shorter flight) |
| A tick later | Area 5885, 5818, 5890 at Zebak |
| His projectile splits | 5884 (90, or 60 with the shorter flight) |
| Ba-Ba attacks | 5949 and 6014 (150; 90 for 2251); a tick later area 6018, 5962, 5978 at Ba-Ba |
| D, D + 1 | 6143 and 6044 (330); area 6240 and 6199 at the remains |
| D + 22 | 6051 (30) |

## Insanity

W and S: rows fall faster, the phantoms attack faster, "red lightning strikes faster", and slams come 3 ticks apart (T). No varbit names an invocation (RL `VarbitID`), so it is read from the slams before the enrage: 3 ticks apart in the 2026-12-16 19:40 kill, 4 in 25 others and 6 in one. I2, where the invocation itself was chosen on the raid's own screen, has the same slams, the same rows every 12 ticks and the same phantoms every 4 and 3. Its lightning kept the ordinary rhythm. The chance of a strike goes up every 12 ticks with the rows, not every 18, so the lightning thickens sooner.

## Supplies and the Keris partisan of the sun

All recordings of the raid, not only these kills. Effects show on the tick of the use.

| Item | Recorded | Uses |
|---|---|---|
| Ambrosia (27347, 27349) | Hitpoints to level + floor(level / 4) + 2, Prayer to level + floor(level / 5) + 5, run energy full. Special energy unchanged. Clip 829, sound 2401 | 44; 38 with no damage that tick, one of them a Hitpoint short |
| Liquid adrenaline (27339, 27341) | Special costs halved for 250 ticks; another sip restarts it. Clip 829, sound 2401 | 32; 27 of 28 ran 250 from the last sip, one was cut short by the raid ending |
| Smelling salts (27343, 27345) | 99 to 125; run energy + 25%; restored on multiples of 25 ticks; warning at 775 ticks and gone at 800. Clip 829, sound 2608 | 109; 28 of 30 at 800, two at 799 |
| Tumeken's Light (27291) | Hitpoints to level + floor(level / 5), or unchanged if higher; 50 prayer; 750 of 1000 energy, 375 under adrenaline; run energy full. Clip 9546 (RL `TOA_TUMEKANS_LIGHT_CAST01`), spotanim 2112 at height 0 | 7, one with adrenaline (2026-12-16 19:40: 27 to 118 Hitpoints, 79 to 28 prayer with a point of drain, 1000 to 625 energy) |

Sips share the 3-tick drink delay (closest recorded 3) and do not delay attacks: 5-tick weapons still attacked 5 ticks apart across an ambrosia (4 times), 4-tick ones 4 (4 times). Tumeken's Light does not delay the next attack either: in the one use followed by an attack at once (2026-12-19 04:08, tick 311) the partisan attacked on the next tick (clip 381, sound 2562) and hit on the one after.
