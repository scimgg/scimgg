# Tumeken's Warden, from the enrage: open questions

What the [facts spec](./wardens-facts-spec.md) does not settle. The simulator's choice for each is in the [policy](./wardens-policy.md).

| # | Question | What is known | What would settle it |
|---|---|---|---|
| 1 | Does lightning keep its ordinary walk on the last row? | Two waves, two ticks each (2026-12-16 19:40 and 2026-12-19 04:55): four tiles, then four others. The walk gives exactly that in 2.7% of waves, so both is about 1 in 1,400, though each tick on its own is ordinary. No third tick, and no second wave, is recorded. | A few kills that spend ten ticks or more on the last row |
| 2 | What exactly does Insanity change? | One kill. The Wiki says lightning "strikes faster"; there it kept 3 ticks on and 3 off. The phantoms' pace before the enrage and the faster rocks are its own: the 2026-11-30 05:16 attempt had both with its paths below level 2. Whether the pace after the enrage is the same at every path level is not shown. | Another Insanity kill, with other path levels |
| 3 | When does the faster rock (2251) land here? | Taken as 4 ticks after the attack, from five hits in Ba-Ba's own room and its sound, 60 cycles sooner than 2250's. It hit nobody here. | A hit by one from the phantom |
| 4 | What happens to a player on a falling tile? | Never recorded: nobody was on a tile within 2 ticks of its fall. | One case |
| 5 | Does another kind of hit start or share the bolts' grace? | Only bolts were checked. The nine misses fit two rules equally: 2 ticks of grace, or one bolt a wave. | Bolts landing a tick after a rock on the same player |
| 6 | Do path levels raise the phantoms' damage? | T gives +8% for the first level and +5% for each after it, and says the Wardens are not part of a path. The only rock hit above level 0 (38 at raid level 320, Apmeken 2, before the enrage) fits with and without it, and Zebak's 16 unprayed hits above level 0 all stay under the level 0 maximum. | More rock hits at Apmeken level 1 or higher |
| 7 | Zebak's maximum and accuracy | 40 unprayed hits, 5 of them zero. The largest gives a base maximum of at least 15.8; 17 is possible. | About 100 more, with the player's gear |
| 8 | Why did Ba-Ba twice wait 8 ticks after attacking on H? | 2026-12-15 15:57 and 2026-12-17 13:06; Zebak took 5 in the same kills. Which of the two acts before the heal in the tick would explain it. | More attacks on H |
| 9 | Zebak's style rule | The chance of changing rises from 0.20 to 0.41 with the run (707 chances). No rule gives those numbers. | A longer sample, his own fight included |
| 10 | Why did H + 19 of the 2026-12-24 00:57 kill have one shadow? | About six are usual, and no other of 1,293 ticks is like it. Nothing else in the recording marks the tick. | Another such tick |
| 11 | What does the lightning chance do past cycle 6? | c / (c + 1) is measured to cycle 6. Cycle 7, the last recorded, has 10 ticks, which allow 0.52 to 0.90 against 7/8. The simulator keeps the formula. | Kills that spend longer on the last two rows |
| 12 | What does the Path of Apmeken do at level 3 and up? | The Wiki says her rocks fall "much quicker" every two levels, in her own room. T also says Insanity's phantom speed "can be further increased depending on the boss's path level". Here level 2 changed nothing without Insanity (six kills). RL names a third, fastest rock (2252); no recording has it, nor does any capture in the rsprox.net archive as of 2026-12-23. | A Wardens recording at Apmeken level 4 or higher |
