# Xarpus open questions

What the sources in the [facts spec](./xarpus-facts-spec.md) do not settle. Most splat behavior rests on Blert, which records new pools but not projectiles. RSP-3285 shows the projectiles of one solo room.

| # | Question | Evidence so far | What would settle it |
| --- | --- | --- | --- |
| 1 | Can a splatter pick the tile the spit just hit? | It is covered by then, so the uncovered rule already leaves it out, and none of B81's 3,696 is thrown at it | The game's own rule |
| 2 | Does the [late acid rule](./xarpus-policy.md#late-acid) miss a case? | Where every hit on him is known it fits every spit (P24 and RSP-3285) and every splatter (P24). In B81's Normal rooms 94 of 3,696 splatters it calls late were on time, and none the other way. Those rooms have thralls out, whose hits of 0 Blert does not show | A cause in the game itself. A thrall that acts before him attacking on the tick he spits, with nothing else on him, would test it: the rule's cause says on time, and the simulator has it late |
| 3 | Why do some spits leave no new bounce pool? | 378 of 5,059 in S103, from 2% on a clean floor to 13% at 40% to 50% covered. In 293 the spit landed on an old pool, where the source of a bounce can be hard to match. RSP-3285 shows it does happen: one of its 34 landings, on clear floor, throws nothing | More solo packet captures |
| 4 | How much do pools, landings and guano hit in solo, and how do absorbed exhumed scale them? | Base 4 to 8 (Mod Kieren). In S103, 116 of 119 isolated pool hits cost 4 to 8, and guano costs 7 to 13 a tick whatever he absorbed. In S246 a landing costs 5 to 9 on the player's tile and 3 to 6 beside it. These are net hitpoints, so the splat count is unknown | Solo hitsplats at a known number of absorbed orbs |
| 5 | How strong is the poison? | The Wiki says it starts at 2. In RSP-3285 the first acid set the poison to 11 after about 17 absorbed orbs. In S246 the hits with no pool or landing to explain them come 30 ticks apart and are 2 in 182 cases, 3 in 13 and 1 in 13. A severity of 10 gives 2, falling to 1. The 3s would fit 11, but how absorbed exhumed raise it is unclear | A solo poison timer and its hits |
| 6 | What is the retaliation range? | Mod Ash: 50 to 75 base. Two players in T249 survived one, for 62 and 69. All ten likely retaliations in S246 killed the player, so they show only the hitpoints left | Solo retaliation hits with food and armour known |
| 7 | What does acid cost on a player's own pool that was already there? | 8, 9 and 10 in three team landings, and the Wiki gives his acid a maximum of 11 | More landings on a player who stays on a pool |
| 8 | Why does he screech at 33.26%? | In 249 rooms of every size the share is between 33.262% and 33.265%, with one room of four about a hitpoint over | The game's own rule |
| 9 | Whose turn is it after a spit nobody could be aimed at? | No recording shows it with two or more alive | A duo both under him as he aims, then both out |
| 10 | Does his scale go by the party that entered the raid or the players in the room? | No recording has a team enter the room short of a player | One that does |
