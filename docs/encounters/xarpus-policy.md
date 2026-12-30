# Xarpus policy

What the simulator chooses where the [facts spec](./xarpus-facts-spec.md) has no answer, or where practice comes first. The fight is Normal Mode, for one to five players.

| # | Choice | Why |
| --- | --- | --- |
| 1 | The exhumed are not simulated. A run starts at Base, the default, or Enrage, and practice can jump to either mid-run | They are mostly a team mechanic, and the later phases are what players practice |
| 2 | Base opens 8 ticks before he gets up, and Enrage 8 ticks before he screeches | Time to get into position. Practice cannot change his hitpoints until he is up |
| 3 | He starts phase 2 at his scale's own hitpoints, 3,750 alone, with no damage uplift, as if every orb was stopped | 103 solo Normal kills from Blert absorbed four to 18 orbs, with a median of eight. Each adds 20 hitpoints and so raises the screech by about 7 |
| 4 | Enrage opens at the screech threshold, 1,247 hitpoints alone, with his Defence undrained | 33.263% of his start, inside the recorded 33.262% to 33.265%. The Defence left at the screech depends on the player's specials |
| 5 | His four corner tiles do not count as under him | Pools land there, and in 103 solo Normal kills from Blert he still spat in 23 of the 25 slots with the player on a corner |
| 6 | Acid landing on a player's own tile that already had a pool hits for 7 to 11 | Three recorded cases, of 8, 9 and 10. It is 2 more than on a clear tile, as recorded beside the player, and reaches the Wiki's maximum of 11 |
| 7 | A pool hits 2 ticks after each tick that ended on it or ran across it, and two pools touched in one tick hit separately | 13 of 16 isolated steps in S1. S103 shows the same delay for running across, and S246 the double hit |
| 8 | Acid poisons at severity 10, a first hit of 2 | The Wiki's starting damage |
| 9 | Pool and retaliation damage take their base ranges | With no exhumed absorbed there is no uplift |
| 10 | A splatter that goes to a random tile never picks the tile of the other from its landing, but it can pick one that acid from another landing is already flying to. Two aimed at players on one tile both go there | The first is not recorded. RSP-3285 shows the second, and the [facts](./xarpus-facts-spec.md#splatters) cover aimed ones |
| 11 | With the bounces off, a spit's landing still counts as if it had thrown a splatter | The timing of the [late spits](./xarpus-facts-spec.md#late-spits) then matches a fight with them on |
| 12 | A retaliation is judged on the tile the player attacks from, the same one its flight is measured from | The flight is recorded. No recorded attack crossed into or out of the stared quadrant on its own tick |
| 13 | Acid and hits in flight vanish when he dies | Not recorded |
| 14 | A retaliation from 6 tiles flies for 90 cycles | On the line through the recorded 4, 5 and 7, and recorded once in P24 |
| 15 | All pools end together 4 ticks after the killing tick | They end over several ticks in the game, which would delay the victory screen |
| 16 | The Annoyance Mute plugin is on by default and silences his wing flaps (3541, 3975, 3964) and hit sound (4018) | Players mute them to hear the spit (3290), the cue to step back |
| 17 | Practice can turn the random bounces off, and they are on by default. The spit still lands and leaves its own pool, and a bounce already in the air still lands | Practice without the floor filling up at random |
| 18 | The retaliations to one attack count its misses | The user confirms that a scythe swing draws three hits at once. The sources say every hitsplat, and a miss shows one |

## Late acid

**Provisional.** One rule decides whether a spit's acid and the splatters it throws come on time, for any number of players:

What is put on him joins a queue in order: his aim and the spit it becomes, each splatter, and each hit from the tick its attack starts until it lands. **When a spit comes up with nothing queued behind it, what it does next is a tick late.** As he spits that is its own acid, and as the acid lands it is every splatter it throws. Only the splash, the pool and the damage move. The projectiles keep their cycles.

So a landing's splatters are on time if, at that moment, there is still

- a later spit, whether aimed, in the air or aimed on that very tick,
- a hit whose attack started after he aimed this spit, one that lands on that tick included, or
- a splatter thrown after the tick he spat, also one thrown on that very tick by a spit that landed just before.

| | Splatters | Right | Wrong |
| --- | --- | --- | --- |
| P24, every hit seen | 1,135 | 1,135 | 0 |
| B81 Normal, thralls not recorded | 3,696 | 3,602 | 94 called late that came on time |

The cause is a guess that fits: [no source shows it](./xarpus-open-questions.md). The same rule gives the recorded late spits, 761 of 761 in P24 and 34 of 34 in RSP-3285. One choice in it is ours: a thrall that acts before him and attacks on the tick he spits does not count, as no recording shows one.

## Teams

| # | Choice | Why |
| --- | --- | --- |
| 19 | The party order is the user, then the partners by slot | Recorded players hold every place in it |
| 20 | A spit nobody can be aimed at is lost, and the same player's turn comes next | [Not recorded](./xarpus-open-questions.md); they had no turn |
| 21 | A dead partner is passed over at once, also on the tick its body goes | A partner's body is not a target here. In the game it matters for one tick |
| 22 | The raid scale sets his hitpoints alone. It can be set above the number of players, and is fixed when a run starts | Whom he spits at and where splatters go are rules about who is there |
