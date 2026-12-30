# Awakened Whisperer: open questions

Four regular kills and one Awakened attempt, through all eight specials and into the enrage, are recorded, and three captures of the public RSProx archive add fifteen regular kills and an Awakened one; their answers are in [whisperer-facts-spec.md](./whisperer-facts-spec.md). What is left below was not seen in them, was seen too few times to settle a rule, or was seen only in the regular fight. The two fights share most of her mechanics but not all: a regular Soul Siphon with every set left heals her and deals one hit with sanity, without Awakened's large hit or prayer drain. So a regular recording suggests an Awakened rule but does not settle it. Values still in doubt are marked UNVERIFIED in `src/encounters/whisperer/constants.ts`.

## The fight

1. **Opening.** The direction of the knock-back when she is disturbed from another side than the north. In use: straight away from her.
2. **Attack clips.** Answered.
3. **Shots.** Answered, but for the flight at the far edge of the arena.
4. **Tentacles.** How often the two rows come, 10 waves of 25 so far (in use: a coin flip from the fourth special on), and what picks their sides (in use: north and south, unless she stands there).
5. **Melee.** Whether she can melee a player on a tile at her corners. In use: yes, by a player's account; no recorded melee shows it either way. A canceled volley raises no tentacles, and the next one comes 4 ticks after the melee, or a special that is due 1 tick after it, seen in the regular fight only. After a chase melee inside the bind's hold it is 5, regular only, and 3, seen in Awakened too. Also seen, and not built:
   - one more step after the player, on the tick after a chase melee (regular, twice);
   - 3 ticks to her next attack after a melee in the enrage (regular, once);
   - what a prayer switched between her two hits does. In use: each hit checks it.
6. **Volley interval.** Answered.

## The specials and the enrage

7. **Sanity.** Whether the damage at no sanity has a most. In use: none; seen as far as 60. A hit due as a crossing starts landed a tick later (Awakened, twice); in use: on its own tick.
8. **Specials.**
   - Screech: without cover, seen twice, in the regular fight only. Whether there are more column layouts than the six seen and the mirror of the attempt's third. All four regular Screeches had different ones, but five blasts leave Awakened less choice: each column that is needed next must be within reach before the next blast.
   - Soul Siphon, failed: what sets the damage. Seen: 67, 67, 62 and 63. In use: 60 to 75, the Wiki's 75 as the most.
   - Soul Siphon, sets left: in use, each turns its reward her way, as the Wiki says ([policy](./whisperer-policy.md)): Vita heals her 100, Oratio takes 40 prayer points, Sanitas deals 30 and takes 30 sanity, Mors deals the large hit. The four recorded Awakened chants agree but never had Oratio or Mors killed; one of each would confirm those two.
   - Soul Siphon, full clear: which graphic it shows inside the Shadow Realm; in use: 2469. In both recorded ones (RSProx 3299) the player was outside 3 ticks after the last soul died, which fits the Wiki's advice to leave as soon as it does, so the simulator leaves the exit to the player's click.
   - Lost Souls: whether they have more than 1 hitpoint or can be missed. In use: 1, and every hit lands ([`adds.ts`](../../src/npcs/whisperer/adds.ts)). All 32 hits seen dealt 1 and killed, one player's, with a blowpipe; the Wiki has no monster entry for them.
   - Corrupted Seeds: whether the pattern of twelve light seeds ends at 23 ticks. Its charge bar ran at that pace once; the end was not seen.
   - Corrupted Seeds: how the damage adds up over several light seeds left. In use: 15 each, as recorded for a single one, up to the Wiki's 75. Three left cost 22 hitpoints in 3285, but also the player's last 22 sanity, so either could have set it. And a dark seed's damage. In use: the strategy guide's 60 to 75; the Corrupted seed page has 55 to 65.
   - The exact tick her damage is full again after each special. It goes by the tick a hit is launched. In use: 2 ticks after Corrupted Seeds, 4 after the other two. Seen in Awakened: reduced up to 3 ticks after both, full 4 after the seeds and 6 after the screech. Seen in the regular fight: full 2 after the seeds (twice) and 4 after the souls (once). Nothing telling at 4 or 5 after the screech. In 3299 hits launched 1 and 3 ticks after a Screech dealt 70 and 72, against the attempt's low ones, so it may end sooner.
   - After a clean first Corrupted Seeds she may skip the bind (seen in the regular fight, and "sometimes" after the first special on the Wiki). What decides it is not known. In use: she casts it, unless enough damage has brought her next special.
   - Reaching 0 hitpoints during a special, inside the Shadow Realm: once, in the regular fight, no pull came and the player stayed inside. In use: the special ends, the player is outside, and the pull comes as ever.
9. **The bind.** An unfrozen chase in Awakened, where all eight ended in a freeze. In use, from the regular kills: 10 tiles, a hold of 7 ticks from the landing, and 17 ticks from the cast to her next volley, or 15 to a special that is due. Entangle freezes her as an Ice spell does and is sure to land during her chase: the Wiki has both, the recordings only Ice Barrage. Bind, Snare and Undead Grasp cannot freeze her in the simulator, a gap of the shared spells. The hold could also count from the cast, a tick longer in Awakened. How long a bind holds that lands after a freeze; in use: that tick alone.
10. **Enrage.** Answered: she heals as she reaches 0, by a player's account and most recordings. In the regular fight it is mostly on that very tick, with the pull and the first shot a tick sooner too, and her death's rule explains all but three ([the facts](./whisperer-facts-spec.md#rsprox-both-fights)). In use: always at once, and the player's hits in flight are lost. She cannot be attacked for 6 ticks from the heal (recorded); a thrall's attacks in that time, seen in two of three regular kills for 2 damage each, are not built.

## Ideas

- A toggle of its own for infinite sanity. Infinite Health keeps sanity full for now, and a separate option is probably not worth it.

## What to record

Use the Scim recorder (schema 8 or later), which starts by itself in her cathedral (region 10595) and keeps one file through the Shadow Realm (region 9571). Turn projectile replacers off first: they record as stand-in projectiles.

Normal attempts are enough, failed ones included. On an Awakened attempt already lost, a failed Soul Siphon would confirm the sets left: kill only the Sanitas (cyan) and Oratio (blue) sets, or only Sanitas and Mors (green), with more than 75 hitpoints and 50 prayer points. (8)

Keep attacking as each special ends: a big hit there narrows the tick her damage is full again. (8)

Keep the files outside this repository; only the derived facts are committed, as fixtures.
