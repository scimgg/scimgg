# Awakened Whisperer: simulator policy

Rules the simulator adopts where the [facts spec](./whisperer-facts-spec.md) settles no exact rule. Each names its basis: **Fitted** (chosen to fit the recorded cases, stated by no source), **Regular** (seen only in the regular fight) or **Policy** (chosen, with no case behind it). Numbers in brackets are the [open questions](./whisperer-open-questions.md). The values are in [`constants.ts`](../../src/encounters/whisperer/constants.ts).

## Volleys and tentacles

- From the fourth special on, each wave is the two rows on a coin flip, else the "X". Fitted: 10 of 25 recorded waves were rows (4).
- The rows stand north and south of the player, or east and west when she is on one of those sides. Fitted: both recorded waves with her there (4).
- The shot style that opens a volley is drawn evenly. Policy.
- The direction an "X" leaves out is one that is blocked, by her or by the arena's edge, or else one drawn evenly. Fitted: all three recorded openings with her on one had the other seven.
- Her melee reaches the tiles at her corners too, in a volley, the enrage and the chase alike. From a player's account of the fight, not a recording (5).
- Her next volley comes 4 ticks after a melee, or a special that is due 1 tick after it, and the canceled volley raises no tentacles. Regular (5).
- After a melee that ends a chase before the bind would have let go of the player it is 5, and 3 for the special. Regular: four cases; the special's 3 in Awakened too, once (5).

## Specials

- The rotation is drawn evenly between the Wiki's two. Policy.
- A column layout is drawn evenly from seven: the six recorded and the mirror of the attempt's third, as its first two mirror each other. Fitted (8).
- A blast without cover takes the sanity as the shot leaves and the health a tick later, as the columns are hit. Regular: two cases (8).
- The shot leaves with the blast for a player up to 6 tiles from her, and a tick later from 7. Fitted: three blasts at 6, the others at 7 or more (8).
- Each seed pattern is drawn evenly from the Wiki's four. Policy.
- The pattern of twelve light seeds runs 23 ticks, the others 27. Fitted: one charge bar's pace (8).
- When the time runs out the player is let out of the Shadow Realm 4 ticks later, and the bind comes after 6, against 2 and 4 after a success. Fitted: the bind's 6 is recorded in Awakened.
- Every light seed left deals 15 damage and takes 15 sanity, up to 75. Fitted: one recorded case, of a single seed (8).
- A dark seed deals 60 to 75, as the Wiki's strategy guide has it; its Corrupted seed page has 55 to 65.
- Mors left standing deals 60 to 75, evenly. Fitted: 67, 67, 62 and 63, with the Wiki's 75 as the most (8).
- Every other set left also does for her what killing it does for the player: Vita heals her 100, Oratio takes 40 prayer points, and Sanitas deals a hit of 30 and takes 30 sanity. With no set killed that is 90 to 105 damage. The Wiki: sets left "will restore her as normal". The amounts are fitted to the four recorded Awakened chants, three with only Sanitas killed (prayer, one hit, the heal) and one with only Vita (sanity, prayer, two hits, no heal). Oratio and Mors were left all four times, so their parts go by the Wiki alone (8).
- The last soul's death does not end the chant: its end, the fragment's and the result keep their ticks. Recorded: all 14 chants in the RSProx captures, two of them full clears ([facts](./whisperer-facts-spec.md)).
- With every soul dead, she takes one hit of 75 a tick after the result, in place of Mors' 50, and never her last hitpoint. The hit and its tick are recorded (two full clears); the last hitpoint is Policy.
- A Lost Soul has 1 hitpoint, and every hit on one lands. Fitted: all 32 hits on souls in the two full clears dealt 1 and killed (8).
- Hits deal full damage again when launched 4 ticks after a Screech or Soul Siphon ends. Fitted: reduced up to 3 ticks after both in Awakened, full 4 after Soul Siphon in the regular fight (8).
- After Corrupted Seeds it takes 2 ticks. Regular: two cases (8).

## After a special, and the end

- An unfrozen chase lasts 10 tiles, with the next volley 17 ticks from the cast, or a special that is due at 15. Regular (9).
- A special that is due comes 4 ticks after a freeze that ends the chase, where the next volley comes after 6. Regular: three of three (9).
- A freeze cast on her before she sets out, or left from before the bind, goes as she does, with its immunity. Fitted: two Awakened binds.
- The bind holds the player from the tick it lands and lets go on the 7th after it, or as she swings at them. Regular (9).
- A bind that lands with her chase already over, by a freeze, a melee or her low health, holds for that tick alone. That it lands is recorded in Awakened; how long it holds is fitted to two regular binds, where she had fallen below 100 hitpoints and never set out (9).
- Once her last special is behind her she gives up the chase on the tick she falls below 100 hitpoints, lets go of the player and starts a volley 2 ticks later. A bind still on its way lands. Regular: nine of nine, and the Wiki (9).
- With no sanity left, the hits run 10, 20, 30 and on, 10 more every 2 ticks, from 3 ticks after the tick it ran out, whatever took it. Recorded to 40 in Awakened and 60 in the regular fight; that nothing caps them is Policy (7).
- At her first 0 hitpoints the shots in flight land and a finished volley's tentacles rise and hit. Hers still to come of any other kind, a second melee hit, a leech or the souls' hits, are dropped. Policy for the latter.
- Her death drops everything she has sent: the Wiki's "any attacks launched in transition will not cause damage".
- Her heal comes on the tick she reaches her first 0, whatever is still in flight, and the player's own hits in flight are lost to it. From a player's account and 12 of 16 recorded kills; the pull and her first shot follow it by 4 and 7 ticks (10). The player cannot attack her until 6 ticks after it (recorded), and nor does a thrall, though recorded ones did.
- Each of the enrage's waves draws three of the eight directions, and may draw one twice. Fitted: 2 or 3 tentacles in all 13 recorded waves.

## Simulator only

- Infinite Health also keeps sanity full, by the setting on the tick of each drain or hit.
- Infinite Boss Health holds her health through the souls' hits and heal as through any other. At 0, which only the health slider takes her to then, she still heals into the enrage.
- A practice health preset opens its phase afresh from any state: she is up on her own tile, the player is free, outside the Shadow Realm and at full sanity, and nothing in flight lands. The health slider keeps the fight as it is, but at 0 it enrages her even as the Odd Figure, as a kill with no other hit in flight does.
- A Practice action starts its attack on her next turn, in place of whatever is under way, which goes as it does for a preset; her place, her health and the sanity stay, but the enrage sets its own 250. She wakes for it if she is still the Odd Figure. Tentacles alone replace nothing, and at most one wave rises a tick. A special started this way is not one of her eight. At 0 hitpoints the actions do nothing.
- **Tentacles**, **Volleys** and **Bind and chase**, on by default and live during a run, each stop new ones of that attack; one under way finishes. Her clocks and random draws run on, so with one off the rest of the fight keeps its timing (but for the chase's own steps, which draw), and nothing is made up for once it is back on.
  - **Tentacles off:** no wave rises, a volley's or the enrage's, by the switch on the tick it would.
  - **Volleys off:** a volley that starts so fires none of its five shots, even if switched back on halfway, and one that started before fires them all. The enrage reads it shot by shot. The tentacles, the melee and the specials come as ever.
  - **Bind and chase off:** read as the bind would be cast. The next volley comes 17 ticks from there and a special that is due 15, as after an unfrozen chase.
  - The Volley, Tentacles and Bind actions each bring their attack once with its switch off. A triggered volley's own tentacles, and all of a triggered enrage's attacks, follow the switches.
- A loadout without the Blackstone fragment is given it, where the game refuses to start the fight.
- A tentacle wave plays its converging splash once, where the game plays it once a tentacle.
