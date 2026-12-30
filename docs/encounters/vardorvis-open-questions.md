# Awakened Vardorvis — open questions

What the sources behind the [facts spec](./vardorvis-facts-spec.md) do not settle. Each item says what is unknown and what evidence would settle it. Until it is settled, an implementation must either leave the behavior out or adopt an explicit policy, recorded in [`vardorvis-policy.md`](./vardorvis-policy.md) and marked as a policy rather than a fact. Answered questions leave this register, and the remaining ones keep their numbers, which code comments cite.

Source keys such as [V] and [S] are defined in the facts spec's [Sources](./vardorvis-facts-spec.md#sources) table. The evidence named is **video** (frame-stepped gameplay video), **recorder** (a per-tick client-state recording), **cache** and **Wiki**.

## Least certain: what the next recording should settle

The simulator plays these on policy with the least evidence behind it. The server packet logs reach his enrage, but only in two kills.

- **Enrage** (10, 39): fitted to two packet logs only: the threshold (between 279 and 284), the pair rate's misses, the sparse heads from 462 down, and three darts tied to the enrage.
- **Strangle choice** (37): the 1/8 chance per wave.
- **Strangle damage** (20): the roll's shape rests on one hit.
- **Unreachable player** (41): dart or crack, and how often.
- **Dash cadence** (7): 3 of 39 Awakened dash attacks came a swing late, unexplained.

## Source conflicts

**3. Arena layout.** The Wiki describes nine 3×3 quadrants, which suggests a 9×9 area, and its dodge tiles imply four pillars. The cache has a 21×21 walled area with chamfered corners (394 reachable tiles) and eight 1×1 pillars. The quadrant grid may cover only the centre of the cache floor, or the Wiki may describe the pillars as four pairs. Settle with: the cache plus video (where axes spawn and travel).

**4. Defence formula.** `round(0.1021 × damage − 0.2075)` comes from community data (imgur, unread). The Wiki does not say whether it applies per hit or to the cumulative damage taken. At 700 damage it gives 71, against the infobox range of 70. Settle with: the Wiki formula page if one exists, a Jagex statement, or measured accuracy (hard).

## Timing and sequencing

**6. How specials interleave with the 5-tick melee.** The recordings give each special's slot and timing ([policy](./vardorvis-policy.md#special-picker)). Unknown: whether the dash or the Strangle goes first when both are due, and whether a wave can give way to a Strangle while cracks are still to land.

**7. How specials are chosen.** The Wiki says only "random". Waves run on their own 8-tick timer, and the head and Strangle draws are fitted (open questions 35 and 37). The dashes keep a 5-attack clock (`ATTACKS_BEFORE_DASH`; melee swings, entangles and the Strangle's hidden swing all count, and a dash due on an entangle or hidden swing waits for the next slot, 8 ticks after the entangle). It fits 36 of 39 Awakened dash attacks: 16 of 17 in A1 and A2 and 20 of 22 in the server packet logs (ticks here relative to each log's first tick). In the other three he swung a sixth time and dashed on the next slot: A1 203 → 208, P1 118 → 123 and P2 119 → 124. The two packet-log cases are each fight's fourth dash attack, 103 ticks after his first swing, with the player in reach on (1133, 3423), north of his north-east tile, running to (1131, 3421) on the sixth swing's tick. Normal mode keeps 6 attacks, with one 7 in 8 (N2 137 → 142). Ruled out as the cause: his health (the count is 5 from 1,316 down to 131; health sets only the dart count), the axe wave's phase, the player moving on the slot tick (P2 200 and 228 dashed with the player running), head volleys, zero-damage swings, and a tendril covering the hop's footprint (N2 174 had the same setup and dashed). A timer of about 22 to 24 ticks from the last dart fits exactly as well as the count, since his swings are always 5 apart. Unknown: whether the clock counts attacks or ticks, and whether the late dash is a draw (3 of 39, about 8%) or has a cause not yet seen; the simulator keeps the fixed count ([policy](./vardorvis-policy.md#special-picker)). Settle with: more Awakened packet logs, especially around each fight's fourth dash attack.

**9. Head tile.** All 72 heads of the server packet logs rose in the central 5 by 5 (x 1127 to 1131, y 3416 to 3420), which the policy uses ([policy](./vardorvis-policy.md#head-tiles)), but three recorded heads rose outside it on true tiles (A1 62 on 1130, 3421, A1 112 on 1134, 3418, A2 211 on 1132, 3418). Unknown: what places those three. Settle with: more heads recorded from other stances.

**10. When enrage starts.** The policy enrages him from the attack after his first one below 280 HP, the Wiki's normal-mode lag with a threshold in the (278, 284] that lag implies ([policy](./vardorvis-policy.md#enrage)). An immediate enrage at a threshold in (207, 259] fits every recorded attack equally (`vardorvis-awakened-packet-data-1incomplete-death-scrubbed.txt`, `vardorvis-awakened-packet-data-2-scrubbed.txt`). Unknown: which of the two the game uses, and the exact boundary. Settle with: an attack recorded between 259 and 278 HP that is not the first below 280, or a first attack below 280 that is already enraged.

## Spawn and geometry rules

**11. Fourth axe.** The 8 routes and their uniform choice are recorded ([policy](./vardorvis-policy.md#axe-selection)). Unknown: how the chance of a fourth axe is rolled; the policy's ramp from 1,140 capped at 6/7 is fitted ([policy](./vardorvis-policy.md#axe-count)).

**14. Spike patterns.** The half X templates, their delays and the 3-tick spike delay are recorded, and the packet logs show second and third darts replacing already-cracked half X tiles with random tiles of the 5×5 around the player ([policy](./vardorvis-policy.md#crack-layout)). Unknown: how the random tiles are drawn (the policy's roll of 1 in 5 per cracked tile, on a free tile touching it, is fitted to 8 cases; all five replacements of the centre went west or south of it), the catch-up dart's crack count and one of its delays (A1 175), whether 40 is a fixed value or a maximum (one recorded hit), and the Awakened threshold for three dashes outside the enrage.

**15. Dash landing.** He lands on his footprint mirrored through the player's tile, and dashes in place when that leaves the floor; with the player under him he leaps to beside them on the far side (A1 98) or, where the wall or a pillar blocks that, to the nearest landing beside them (K 40, normal mode) ([policy](./vardorvis-policy.md#landing)). Unknown: what he does when the mirror of a player beside him meets a pillar (the policy takes the nearest other landing, `crossingLanding`), and with a player one tile in from the wall (the policy dashes in place); the under-player rule beyond those two cases; whether an under-player dash in place really makes no crack (Jagex says every dash spawns at least one spike); and the unreachable-player dart and crack ([policy](./vardorvis-policy.md#unreachable-player)). No recording has any of these.

## Damage, healing and stats

**17. HP-scaled stats.** Unknown: the Strength and max-hit formulas between their endpoints, whether scaling follows current HP (so his own healing raises his defence again), and whether a multi-hit weapon's second hit sees the lowered defence.

**19. Head hit damage.** Unblocked heads hit 6 and 5 in the recordings and 4, 5 and 4 in a packet log; the policy rolls 4 to 6 ([policy](./vardorvis-policy.md#flight-prayer-and-lockout)). Unknown: whether the roll reaches below 4 or above 6.

**20. Strangle damage.** A1's one failure dealt 31 through Protect from Melee, with no heal splat on that tick or the next, so prayer does not stop it and it does not heal him. The policy rolls 0 to 40. Unknown: whether the roughly 25 (regular) and 40 (Awakened) is fixed or rolled, and the roll's shape.

**21. Melee damage under protection.** The 81 recorded protected hits read 0 to 5, which fits 10% through, floored, far below the Wiki's 25% ([policy](./vardorvis-policy.md#melee-through-protect-from-melee)). Unknown: why 1s and 2s are rarer than that model expects, and whether the regular mode matches.

## Practice and simulator scope

**22. Regular versus Awakened.** Should the simulator ship Awakened only (as Duke does) or both, as variant kinds? A maintainer decision.

**23. Start phases.** The presets are full, heads (1,133), paired heads (699) and enrage (279), each one HP below its threshold. A maintainer decision.

**24. Captcha input.** A spore click lands on the first server tick at least 5 cycles after the press, with no cap per tick, and the spores take no click on the open tick ([policy](./vardorvis-policy.md#spore-clicks)). Unknown: when within the open tick's last 13 cycles they start taking clicks, and how spore clicks interleave with prayer and eat clicks on one tick. Settle with: a recorder (when the click lands versus the varbit changes).

## Raised by the A1 and A2 recordings

Both recordings are summarised in the facts spec's [Recorded facts](./vardorvis-facts-spec.md#recorded-facts-a1-and-a2) section.

**26. Stretched axe gaps.** A1's waves at 187 and 197 are 10 ticks apart with no Strangle, and P2 has two 9-tick gaps (237 to 246 and 254 to 263) while his swings kept their 5-tick cadence, so the wave clock is not his attack clock. That is 3 stretched gaps in about 100 Awakened gaps, none around a Strangle; one P2 window holds a dash pair and the other none, and his health crossed no threshold in the first. Unknown what stretches them; the simulator keeps 8.

**28. Axe contact geometry.** The policy's [Contact](./vardorvis-policy.md#contact) rule hits a player whose start-of-tick tile the axe's 3×3 footprint newly covers, once per axe, with no wake on the spawn step (open question 42), the throw's hit on `path[0]`'s 3×3, and the spawn hit on the same 3×3, which A2 216 (one tile south of the tendril's footprint) set. Unexplained: A1's 43 at tick 204, which no footprint of any axe on that tick or the three before matches; A2 219, the throw of that same wave, with no axe hit on 219 or 220 though the player's recorded tile on 219 is still 1133, 3421 inside `path[0]`'s 3×3, where A1 32 (same route and tile, after a spawn hit on 1134, 3422 at 29) was hit; the throw check gives A2 a hit if the player's server tile on 218 was in the 3×3. A2's per-tick tiles for 216 to 219, and a scan for false spawn hits on the inward tiles on every recorded tendril tick, would settle whether the throw check or one hit per tendril and axe holds; and A2 282, a predicted hit during the teleport animation (714), likely because a teleporting player is skipped, which the simulator does not model. In normal mode K 73, a spawn-step entry into `path[0]` ∩ `path[1]`, is a hit the current rule gives, while the identical move at tick 63 of the normal-mode attempt `20261128-184311-Vardorvis.jsonl` is not. That the server puts the axe on `path[1]` on its spawn tick rests on the recorder's event timing. The packet logs' spawn-tick `exact_move` draws the axe sliding from `path[1]` one tile on, where the recorder drew `path[0]`; the server tile agrees, but how RSProx bases an added NPC's move is unverified, so the drawn slide stays as recorded.

**29. Axe damage values.** Spawn hits are 39 to 45 and later contacts 14 to 78 in the recordings, against the Wiki's 96 maximum; the packet logs add a spawn hit of 45 with no overhead, 36 through Protect from Melee (a roll of 72 or 73), and 35 with Protect from Melee clicked on the hit tick. The policy rolls 28 to 96, the narrowest range that keeps every recorded hit, with 50% through Protect from Melee ([policy](./vardorvis-policy.md#contact)). Unknown: why 10 of the 12 uncapped rolls are 70 or more, which a uniform roll does not explain, and whether the roll reaches below 28.

**30. Strangle boss hits.** In all four Awakened Strangles the entangle replaces a swing 5 ticks after the last and lands a hit, another hit lands from a swing 3 ticks later with no clip, and his next melee clip comes 8 ticks after the entangle (9 at A2 160, across a dash) ([policy](./vardorvis-policy.md#strangle-timing)). Unknown: why the second gap is 3 and not 5.

**31. Bleed amount.** A1's first bleed hits 3 (ticks 38 to 48) while its later bleed and all of A2's and P2's hit 5. Unknown whether the amount depends on the axe hit that started it (14 in A1's first contact, 39 to 78 elsewhere) or on something else.

**33. Bleed during a teleport.** Both bleeds stopped for the whole teleport animation (anim 714: A1 205 to 212 and A2 278 to 285) and resumed after it, which looks like a queue that waits while the player is delayed. Not modelled, as the simulator has no teleport. His death ends the bleed in the one recorded case, `vardorvis-normal-packet-data-2-scrubbed.txt` (the + 16 hit was due the tick after he died and never came), which the policy follows ([policy](./vardorvis-policy.md#his-death)).

**34. Axe waves around a Strangle.** The Strangle takes the wave due 8 ticks after the last one, starts on his first swing at or after it, and the next wave comes 8 ticks after that swing, in all four Awakened Strangles and the normal-mode kill's 61 to 69 ([policy](./vardorvis-policy.md#strangle-choice)). In the normal-mode kills, with 13-tick waves, three entangles came 9 ticks after the last wave, up to 4 before the wave they replaced. Unknown whether the game decides the Strangle at the wave tick or at the first swing 8 ticks after the last wave: with Awakened's 8-tick waves the two are the same. The rule that picks the wave is fitted (open question 37).

**35. Head start threshold and spacing.** The first volley rides his first swing below 1,134 HP, and each later one rides an axe wave on his first swing 14 ticks after the last volley, 10 for a pair, with a wave carrying one on 3 draws in 4 ([policy](./vardorvis-policy.md#head-spacing)). Unknown: the chance from 462 to his enrage, 1/6 from six waves, and whether the gaps are exactly 14 and 10 (12 to 14 and 8 to 10 fit).

**36. Pair spacing against the melee hold.** Both complete pairs swung again 2 ticks after the first head landed, one tick after the second. Unknown whether the Wiki's "2 ticks after it lands" counts from the first head of a pair or from the second.

**37. Strangle choice.** The policy gives every wave below 1,134 HP a 1/8 chance to give way to a Strangle, a wave that would carry a head volley included, never twice in a row ([policy](./vardorvis-policy.md#strangle-choice)). From the packet logs: the Strangle takes a wave that would carry a volley and passes the volley to the next wave, and he still Strangles in his enrage. Unknown: whether the chance varies with health; the Awakened Strangles came at scattered health in the packet logs, as in normal mode.

**38. Spore boxes overlap.** The recorded 48×48 spore boxes overlap where rows are closer than 48 pixels (41 apart, down to 36), in 5 of the 6 recorded layouts. The overlay draws each spore at its full 48×48 with later spores on top, as the client draws a layer's children in order, so a press on an overlap goes to the later spore. Unknown: which spore the client gives such a press.

**39. Enrage head rate.** In enrage a pair rides nearly every swing, 16 of the 18 outside a Strangle, and never a Strangle's hidden swing ([policy](./vardorvis-policy.md#enrage)). Unknown: why P2 299 (the swing before an entangle) and P2 335 (at 4 HP) carried none; the policy draws 8/9.

**41. Unreachable player.** The Wiki says a player he can't reach makes him "either dart to them to catch up (without creating cracks) or launch a crack under the player". No recording has one. The policy picks either 50/50 on each attack slot, and a player outside the tendril wall always gets the crack. Unknown: the real choice and its rate.

**42. The axe's spawn step.** The policy gives the axe's first move (the check on `path[1]`) no wake, because the server spawns it on `path[1]` and `path[0]` is only where its model slides from, checked once as the throw's hit ([policy](./vardorvis-policy.md#contact)). It rests on an in-game play report of a spawn-tick step onto 1133,3414 against the axe from 1134,3413, and is corroborated by N2 179 (`vardorvis-normal-packet-data-2-scrubbed.txt`), a server-tile spawn-tick run onto `path[0]`'s centre that was hit. Scored on drawn tiles with a guessed one-tick lag, it gives more false hits than a wake on every step (4 against 1 Awakened, 14 against 2 normal-mode), mostly spawn-step entries into `path[0]` ∩ `path[1]`; all 62 skips in the Awakened logs are safe under either rule. Unknown for Awakened: a spawn-step entry into `path[0]` ∩ `path[1]` on server tiles, which would also separate the policy from counting only `path[0]`'s centre, and the wake on later steps. Settle with: a schema-6 recording (server tiles) of such Awakened steps.
