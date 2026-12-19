# Awakened Whisperer: open questions

One regular kill and one Awakened attempt, through all eight specials and into the enrage, are recorded; their answers are in [whisperer-facts-spec.md](./whisperer-facts-spec.md). What is left below was not seen in either. Values still in doubt are marked UNVERIFIED in `src/encounters/whisperer/constants.ts`.

## The fight

1. **Opening.** The direction of the knock-back when she is disturbed from another side than the north. In use: straight away from her.
2. **Attack clips.** Answered.
3. **Shots.** Answered, but for the flight at the far edge of the arena.
4. **Tentacles.** How often the two rows come, 10 waves of 25 so far (in use: a coin flip from the fourth special on), and what picks their sides (in use: north and south, unless she stands there).
5. **Melee.** Exact reach (are corners in?), recovery, and whether a canceled volley still raises its tentacles. In use: no corners, 5 ticks, no tentacles.
6. **Volley interval.** Answered.

## The specials and the enrage

7. **Sanity.** Whether the damage at no sanity always starts at 10, 3 ticks after it runs out. Seen once; the Wiki starts at 5.
8. **Specials.**
   - Screech: the tick an uncovered player is hit. In use: 1 after the blast, as the shot at a column leaves. Where exactly the shot leaves a tick sooner: seen at 6 tiles from her, not at 7. Whether there are more column layouts than the three seen and the mirror of the third.
   - Soul Siphon: what sets the damage of a failed chant. Seen: 67, 67 and 62 with one set killed. In use: 60 to 75, the Wiki's 75 as the most. Whether the last soul's death ends the chant at once. Whether a failed chant takes sanity too when the Sanitas souls are left: they were killed all three times.
   - Corrupted Seeds: whether several light seeds left add up, 15 each to the Wiki's 75, as in use. A dark seed's hit is 55 to 65 on one Wiki page and 60 to 75 on another; in use: 55 to 65.
   - The exact tick her damage is full again. It goes by the tick a hit is launched. In use: from the tick a special ends on. Seen full for hits launched 4 ticks after the seeds, 6 after the screech and 6 after the souls; nothing sooner.
9. **The bind.** An unfrozen chase in Awakened: its length, the hold, and the volley after it. In use: the regular ones, 10 tiles, 13 and 17 ticks.
10. **Enrage.** Her second death in Awakened. In use: the regular fight's.
11. **Regeneration.** Whether her hitpoints ever rise on their own.

## Ideas

- A toggle of its own for infinite sanity. Infinite Health keeps sanity full for now, and a separate option is probably not worth it.

## What to record

Use the Scim recorder (schema 8 or later), which starts by itself in her cathedral (region 10595) and keeps one file through the Shadow Realm (region 9571). Turn projectile replacers off first: they record as stand-in projectiles.

Normal attempts are enough, failed ones included. On an attempt already lost, one of these, most useful first:

1. **Seeds.** Leave two or more light seeds. (8)
2. **Screech.** Take one blast without cover, with more than 70 hitpoints and sanity. (8)
3. **Melee.** Step straight beside her during a volley. (5)

Keep attacking as each special ends: a big hit there narrows the tick her damage is full again. (8)

Keep the files outside this repository; only the derived facts are committed, as fixtures.
