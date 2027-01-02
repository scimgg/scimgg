# Tumeken's Warden, from the enrage: policy

Rules the simulator should follow where the [facts spec](./wardens-facts-spec.md) stops, and how sure each is. Everything the spec marks Recorded or Fitted is used as written there. The numbers refer to the [open questions](./wardens-open-questions.md).

| Rule | Basis |
|---|---|
| The last row takes the ordinary lightning walk, with no rule of its own. | Inferred: the nine waves recorded there fit it, seven of them in one kill, though their first ticks ran heavy (1) |
| Insanity: rows every 12 ticks, Zebak every 4, Ba-Ba every 3, lightning by the same walk on 12-tick cycles. | Recorded: two kills agree, one with both paths at level 4 (2). A third recording, with its paths below level 2, shows the faster phantoms before the enrage |
| Insanity's rocks use graphic 2251 and land 4 ticks after the attack. | Recorded: the graphic in two kills here, the landing by one hit here and five in Ba-Ba's own room |
| A tile stops being walkable on the tick its object changes. | Recorded for the player: all four were pushed on that tick |
| A player on a falling tile takes an even roll from 12 to 15, scaled by raid level and not by path or prayer, and is pushed one tile south-west with clip 1114. | The hits, the pushes and the clip are recorded four times, in one kill at raid level 170 with a prayer up. The rest is Policy: the roll is exactly the range seen and may be a little wider, and its scaling is the bolt's, which fits all four without the paths (4) |
| Where there is no floor south-west, the push goes to the standing tile nearest that one: south, or south-east from the west end of a row that is wider than the next. It never goes along the falling row. | One recorded case, pushed south; the west end is Policy (4) |
| A push, a bolt and a rock can all hit on one tick, the push first, each judged on the tile the player began it on. The push neither causes nor respects the bolt's grace. | Policy: no recording shows two of them together (5) |
| The player's thrall on a falling tile is moved the same way, unhurt. | Policy: no source or recording shows one |
| A ring of recoil or Vengeance reflects nothing onto Zebak's phantom, and his hits leave Vengeance up. | Policy: the player cannot attack him, and no source gives him Hitpoints |
| After a bolt hits a player no bolt hits them for 2 ticks. Rocks and Zebak's hits neither cause nor respect this. | The gap is recorded; leaving the others out is Policy (5) |
| Zebak's phantom has the Path of Crondis level: from level 2 he throws 2177 and 2179, and from level 4 both flights are 30 cycles shorter and the hit comes on launch + 6. | Recorded at levels 0 to 5; level 6 is taken to be the same |
| Ba-Ba's phantom has the Path of Apmeken level, which changes only the rock's damage. Its graphic, its landing and both phantoms' pace stay as they are. | Recorded at level 2 without Insanity and level 4 with it; the other levels are Policy (12) |
| A path's first level adds 8% to its phantom's damage and each later one 5%. This multiplies the raid level's multiplier, with one rounding down at the end. | T gives the percentages. For Ba-Ba two recorded hits fit: 38 at raid level 320 and level 2, and 33 at raid level 170 and level 4, which level 0 cannot make and which rounding between the two multipliers would lose. For Zebak it is the Wiki alone (6) |
| The +150% damage cap holds the raid level's part only, so the path's comes on top of it. | Policy: no hit above raid level 375 with a path level is recorded |
| Path levels leave the lightning, the falling tiles, the Warden and Zebak's accuracy alone. | The recorded bolts and falling tiles fit without them; the rest is Policy |
| Zebak rolls accuracy against the player's Defence; the hit is then even from 0 to the maximum. | Policy (7) |
| A phantom's last attack before the enrage fell evenly on H − 7 to H, which sets its first after it. An attack on H is followed 5 ticks later. | The 8-tick gap is recorded; the draw, and ignoring the two cases of 8, are Policy (8) |
| Zebak's first style is even. After that the chance of changing is 0.20, 0.23, 0.26, 0.29, 0.34 and 0.41 after runs of one to six or more. | Fitted (9) |
| Every start past the heal opens with the 25% it leaves him, however few rows are left. | Practice choice. In the raid a Tumeken's shadow gets through that in 73 to 127 ticks (six recorded solo kills), so little is left by the last row |
| Zebak's attacks, Ba-Ba's attacks, the lightning and the falling floor can each be switched off. An attack switched off mid-fight drops what is in the air, and comes back at its next place on its cadence, the lightning with its next wave. A floor that never falls keeps the opening's rows, and the lightning the chance of the run's first wave. | Trainer options, not game behavior |
| Raid level scales the Warden's whole defence roll, so his Defence level and bonuses stay the ones a drain is measured against. | Policy: T says Defence scales, not how |
