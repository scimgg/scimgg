# Awakened Whisperer: simulator policy

Rules the simulator adopts where the [facts spec](./whisperer-facts-spec.md) settles no exact rule. Each names its basis: **Fitted** (chosen to fit the recorded cases, stated by no source), **Regular** (seen only in the regular fight) or **Policy** (chosen, with no case behind it). Numbers in brackets are the [open questions](./whisperer-open-questions.md). The values are in [`constants.ts`](../../src/encounters/whisperer/constants.ts).

## Volleys and tentacles

- From the fourth special on, each wave is the two rows on a coin flip, else the "X". Fitted: 10 of 25 recorded waves were rows (4).
- The rows stand north and south of the player, or east and west when she is on one of those sides. Fitted: both recorded waves with her there (4).
- The shot style that opens a volley, and the direction an "X" leaves out, are drawn evenly. Policy.
- Her melee reaches no corners, takes 5 ticks to recover from, and cancels the volley's tentacles with it. Policy (5).

## Specials

- The rotation is drawn evenly between the Wiki's two. Policy.
- A column layout is drawn evenly from four: the three recorded and the mirror of the third, as the first two mirror each other. Fitted (8).
- A blast without cover hits 1 tick after it, when the shot at a column would leave. Policy (8).
- The shot at a column leaves with the blast for a player up to 6 tiles from her, and a tick later from 7. Fitted: two blasts at 6, sixteen at 7 or more (8).
- Each seed pattern is drawn evenly from the Wiki's four. Policy.
- Every light seed left deals 15 damage and takes 15 sanity, up to 75. Fitted: one recorded case, of a single seed (8).
- A dark seed deals 55 to 65, the lower of the Wiki's two ranges. Policy (8).
- A failed chant deals 60 to 75, evenly. Fitted: 67, 67 and 62, with the Wiki's 75 as the most (8). It takes 40 prayer points whichever sets are left, and no sanity. Fitted: three cases with only Sanitas killed (8).
- The last soul's death ends the chant at once. Policy (8).
- Hits launched from the tick a special ends on deal full damage. Policy (8).

## After a special, and the end

- An unfrozen chase lasts 10 tiles, with the hold and the next volley at 13 and 17 ticks from the cast. Regular (9).
- With no sanity left, the hits run 10, 20 and on, doubling to 160, every 2 ticks. Fitted: the first two recorded, the cap is the Wiki's (7).
- Each of the enrage's waves draws three of the eight directions, and may draw one twice. Fitted: 2 or 3 tentacles in all 13 recorded waves.
- The player stays in the Shadow Realm through her second death. Regular (10).
- Her hitpoints never rise on their own. Policy (11).

## Simulator only

- Infinite Health also keeps sanity full.
- A loadout without the Blackstone fragment is given it, where the game refuses to start the fight.
- A tentacle wave plays its converging splash once, where the game plays it once a tentacle.
