# Awakened Whisperer: facts

A local test version of the whole fight, from her opening volleys to the enrage. It is unlisted and reached at `/awakened-whisperer`. Its timings and visuals are fitted to one recorded kill of the **regular** fight and one recorded **Awakened** attempt that died in the enrage. Where the two differ, Awakened's value is in use. Each fact is one of:

- **Recorded**: read from a regular kill made with the Scim recorder on 2026-12-15 (`20261215-170108-manual.jsonl`, private). The facts the tests need are in [`whispererCapture.ts`](../../src/encounters/whisperer/__tests__/fixtures/whispererCapture.ts). One kill is one case.
- **Recorded in Awakened**: read from an attempt of 2026-12-18 (`20261218-172813-manual.jsonl`, private), through all eight specials. Its facts are in [`awakenedCapture.ts`](../../src/encounters/whisperer/__tests__/fixtures/awakenedCapture.ts).
- **Cache**: read from the pinned cache 2772, with names from RuneLite gameval at `5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4`. The asset exists; how the game uses it is a separate claim.
- **Wiki**: [The Whisperer](https://oldschool.runescape.wiki/w/The_Whisperer) and [its strategies](https://oldschool.runescape.wiki/w/The_Whisperer/Strategies), read 2026-12-13.
- **Placeholder**: a guess that puts something on screen. Each one has a question in [whisperer-open-questions.md](./whisperer-open-questions.md), and the rules chosen or fitted are in [whisperer-policy.md](./whisperer-policy.md).

## Arena and models (Cache)

| Thing | Value |
| --- | --- |
| Map square | 41, 99 (region 10595) |
| Her types | 12204, and 12205 while she chases, the same but for two parameters; 3×3; idle 10230, walk 10232 |
| Entrance | nine tentacles in a row at 28 to 36, 48, objects 47584 and, in the Shadow Realm, 47585 (47586 before the fight and after it, the same model); each blocks its tile; idle 10265; not in the map's own scenery, the server puts them there (recorded) |
| Odd Figure (before the fight) | 12203, 3×3 |
| Tentacle | 12208; 3×3; idle 10264; no options |
| Shadow Realm and special types | Floating Column 12209 and 12210 (2×2), Lost Soul 12211 and 12212 |
| Emerge, melee, death | 10227 (120 cycles), 10234 (60), 10260 (180) |
| Ranged clips | 10235 and 10236 (90 cycles), 10237 and 10238 (60) |
| Magic clips | 10241 and 10242 (90 cycles), 10243 and 10244 (60) |
| Tentacle rise, lash, death | 10263, 10266, 10267 (60 each) |
| Projectiles | ranged 2444, magic 2445; magic impact 2446 |
| Tentacle graphics | rise 2452, lash 2454; water splashes 2447 to 2451 |

## Recorded timings (regular fight)

| Thing | Value |
| --- | --- |
| Facing | she turns with the player, but keeps her facing for 15 ticks from emerging, after a teleport (Corrupted Seeds 10 ticks, the others 1) and for 2 as the player crosses into the Shadow Realm; the souls face her; the columns face south |
| Emerging | 4 ticks as type 12203, the Odd Figure's model, playing 10227, then her own |
| Her clips | a shot's clip is cut by the next shot's and the last plays out. 10227, 10247, 10248, 10250, 10252, 10256 and 10259 hold their last frame until her next clip (`frameStep` 1), 10251 and 10257 loop, 10254 and the attacks end. As the chant ends she chants on 2 ticks before 10259. The base pose's clock never restarts. `fixtures.test.ts` compares every tick |
| Deaths | the clip starts 1 tick after 0 hitpoints; a soul goes 4 ticks later, she 5. A soul killed as the player has already crossed back goes on the next tick, without a clip (Awakened, three times). Tentacles already up live out their 4 ticks. The player stays in the Shadow Realm through her death: the crossing starts 5 ticks after it, and they are back as she goes |
| Odd Figure | the player enters at 32, 46; she sits in her idle, turning with them, with Disturb as her one option; they walk up beside her (32, 35), reach down the next tick (sequence 827), and the tick after she rises and throws them back (9799, sound 3201); her health bar shows from the first hit |
| Opening | the player is knocked back to 32, 38, five tiles north of her centre; first shot 8 ticks later |
| Volley | a shot a tick, clips in turn; 30 cycles to launch, 60 in flight, the hit 3 ticks after the shot at every distance seen |
| Interval | 10 ticks, then 8 after two specials (Awakened: five) |
| Tentacles | rise 2 ticks after the last of the three shots; lash 30 cycles later, as that shot lands; splashes at 65, 70, 75 and 80 cycles; hit 3 ticks after the rise; gone at 4, holding the lash's last frame (10266, 59) until then. A step off the lashed tiles by the second tick saved the player |
| Special | starts on the tick before her next attack would; message 1 tick after the teleport |
| Pulse after the teleport | Corrupted Seeds 6, Screech 5, Soul Siphon 3 |
| Fragment | the player is across 1 tick after the click; the same for the exits and the enrage's pull. The view fades to black over 20 cycles from the click, and back over 20 once across |
| Sanity splats | hitsplat 71 for what a hit takes, 72 for what comes back; none for the Shadow Realm's drain |
| Sanity | one clock through the whole fight, every 4 ticks |
| Corrupted Seeds | each seed goes the tick after the step onto it, on every one in both recordings; the last light one then ends the special, and hatches instead of being squashed |
| Screech | blasts 12 ticks after the pulse, then every 6; the column the player is behind as the blast's tick ends takes it, even if they leave or run behind another on the next (all 18 blasts of both recordings, by the player's server tile); the shot at it leaves 1 tick after the blast, and the columns are hit 1 after the shot. Both came a tick sooner the two times the player stood 6 tiles from her, where the other 16 blasts were from 7 or more; next breath 4 after each blast; over 8 after the last |
| Columns | in the Shadow Realm a health bar over each, 40 wide (hers is 100); a splat for every blast, dimmed as another's damage (type 17), in both realms (the Wiki's screech clip shows it in the normal one); a broken one stands a tick longer, and blocks its tiles as long |
| Column hitpoints | from the west 60, 40, 40, 20, 20, 20, 20, 20 in the one regular Screech |
| Charge bar | in place of her health bar, 80 wide, draining evenly: Corrupted Seeds 40 ticks from the pulse, Screech 11 from the pulse and none between blasts, Soul Siphon 17 from the souls' appearance to the chant's end. Yellow on dark ([Wiki clips](https://oldschool.runescape.wiki/w/The_Whisperer/Strategies) of the Screech and the Lost Souls) |
| Soul colors | all light blue outside the Shadow Realm; inside, type 12212 in its own yellow for Vita and recolored by the server for Oratio (blue), Sanitas (cyan) and Mors (green) (`SOUL_SET_COLORS`); the chant is plain yellow text |
| Screech wave | every open tile within 19 steps of her centre, 3 cycles a step |
| Soul Siphon | the regular 20 ticks run from the message; the result 3 ticks after the chant ends. They raise their arms on the first phrase after the player crosses over and on every other one from it; none speaks on the tick the chant ends. At the result graphic 2469 is on the player inside the Shadow Realm, 2468 outside it, and on her too when she heals; a Strange Whisper then names the sets left |
| Bind after the result | Corrupted Seeds 4, Screech 2, Soul Siphon 5 ticks |
| Bind | lands 6 ticks after the cast; she walks ten tiles from the 5th; next special at 16, next volley at 17 |
| Enrage | she heals 1 tick after 0 hitpoints, the pull comes at 5, first shot at 8, then every 2 |
| Sounds | [`whispererAudioRules.ts`](../../src/audio/whispererAudioRules.ts), listed in [audio-sound-ids.md](../architecture/audio-sound-ids.md) |

The recorded kill also agreed with every special tile in use that it could show: the eight columns, the first twelve souls, one whole seed pattern and her screech tile.

## Recorded in Awakened

What the Awakened attempt changed or settled. The rest of the regular timings above held in it wherever both could be compared: the opening, the shots' flight, the tentacles, the pulses, the blasts, the payouts, the crossing and the enrage.

| Thing | Value |
| --- | --- |
| Volley | five shots, one a tick; the tentacles still rise 2 ticks after the last |
| Interval | 10 ticks through the fifth special, then 8 (the regular fight quickens after two) |
| Mix | two of one style and three of the other at first, either opening; then as the Wiki has it |
| Tentacle "X" | four tiles out on seven of the eight directions, any of them left out |
| Tentacle rows | from the fourth special on, 10 waves of 25: three abreast on two opposite sides, four tiles out, each lashing down its own lane, so the tiles beside the player are hit too. North and south, but east and west both times she stood on one of those |
| Tentacle hit | 30 damage and 30 sanity |
| Columns | 100, 80, 60, 40 and four of 20, not side by side; three layouts, two of them mirrored (`COLUMN_LAYOUTS`) |
| Soul Siphon | four souls in each set, the same sixteen tiles all three times; 36 ticks from the message; with only Sanitas killed, 62 to 67 damage and 40 prayer points, she heals 100, and the set still pays |
| Screech | the fragment closes 15 ticks after her teleport (14 in the regular fight), and the blast's graphic sits higher on her (140 for 125) |
| Corrupted Seeds | 27 ticks from the pulse; one light seed left dealt 15 damage and 15 sanity a tick later, and the bind came 6 ticks after the end instead of 4; two patterns seen, tile for tile as drawn |
| Bind | lands 5 ticks after the cast, and its graphic with it; she walks from the 3rd, a tile a tick, with no run seen; all eight chases ended in a freeze, and her next volley came 6 ticks after its cast |
| Enrage | one magic clip and one ranged clip in turn (10243, 10238); three tentacles drawn with every second shot, the same direction sometimes twice |
| No sanity left | 10 damage 3 ticks after it ran out, then 20 two ticks later (one case) |
| Full damage again | for hits launched 4 ticks after the seeds' end and 6 after the screech's; nothing seen sooner |

## Rules built (Wiki)

| Rule | Value |
| --- | --- |
| Hitpoints and levels | 2,700; attack and strength 378, defence 300, magic 225, ranged 243; immune to stat drains |
| Regular attack | five projectiles, every 10 ticks, and 8 after the fifth special (recorded) |
| Mix | R-R-M-M-M (recorded; the Wiki has R-R-R-M-M), then R-M-M-R-R after two specials, then R-M-R-M-R after the seventh |
| Max hits | ranged 53, magic 45; the right prayer blocks fully if it is up before the hit |
| Melee | next to or under her; cancels a volley at once; two hits in two ticks, the second equal to the first; 50 to 72, or 37 to 52 through Protect from Melee |
| Tentacles | seven for the "X", four tiles from the player, converging on the player's tile at the moment they rise; 30 damage, one hit a wave; none on blocked tiles or under her |
| Special marks | about 2,400, 2,120, 1,820, 1,600, 1,310, 1,050, 800 and 500 hitpoints |
| Elemental weakness | earth, 60% |
| Damage during a special | 30% outside the Shadow Realm, 40% inside, by the tick a hit is launched; thralls are exempt |
| Rotations | Screech, Soul Siphon, Corrupted Seeds; or Corrupted Seeds, Screech, Soul Siphon; either repeats over the eight marks |
| Shadow Realm | 4 sanity and 4 prayer a drain; no sanity comes back outside |
| No sanity left | 10 damage, doubling every 2 ticks to 160 (the first two recorded; the Wiki starts at 5) |
| Screech | five blasts of 70 damage and sanity; cover is the 2×2 right behind a column, which breaks; the others lose 20 |
| Soul Siphon | sixteen souls in four sets of four; 36 ticks; every soul must die; failing deals 60 to 75, takes 40 prayer points and heals her 100 |
| Corrupted Seeds | 27 ticks; each light seed left deals 15, up to 75 together; dark seeds deal 55 to 65; a clean finish restores 15 sanity |
| Bind | after every special unless the next mark is passed; a freeze on her ends it |
| Enrage | at 0 hitpoints she heals 250 and pulls the player into the Shadow Realm; a shot every 2 ticks, magic first, swapping each time; two or three tentacles every second shot, recorded |

## Second-hand data (unverified)

What the recorded kill did not show still comes from OpenScim's unmerged Whisperer, whose data was read from quest and post-quest fights: two of the four seed patterns and some message texts. It states that no Awakened fight was recorded for it. The Awakened attempt showed two of the patterns as it has them, and other tiles for the last four souls.

One independent check exists: RuneLite's "Awakened Whisperer" tile pack, made by a player for this fight, marks the same seed tiles and the cover behind the same columns.

## Stand-ins

- The sanity bar has the recorded interface's colors, without its icon, at the top of the view.
- The Blackstone fragment is in the inventory, glowing while it can be used (items 28357 and 28356, [Wiki](https://oldschool.runescape.wiki/w/Blackstone_fragment)). A loadout without it gets it in its last free slot, or a full one in place of its last double, where the game refuses to start the fight. Its Recall option does nothing.

## Not built

- The swap to type 12205 while she chases (recorded, same model) and her clip as the arena loads (10228).
- The sway of the entrance's tentacles. Their idle 10265 is a skeletal sequence, which scene objects draw in its rest pose (`LocModelLoader`), so they stand still.

## Plugins

- **Tile Packs**: the "Awakened Whisperer" pack (id 54), on by default, attributed in `scripts/vendoredNotices.ts`.
- **DT2 Boss Utilities** ([DT2-Boss-Failure](https://github.com/DominickCobb-rs/DT2-Boss-Failure), BSD-2-Clause, `e6792347a8f36bc3e70943f8ba10b478232c5172`) has two Whisperer features. Its projectile swap is **Whisperer Additions** here, off by default: her volley drawn as another boss's projectiles on the same flights (ranged and magic: Inferno 1378 and 1380, CoX 1343 and 1341, ToB 1607 and 1606, ToA 2241 and 2224, for 2444 and 2445). Its perfect-kill tracker, which fails on any damage taken, is not built.

## References

OpenScim's unmerged [Whisperer](https://github.com/realkadera/OpenScim/pull/204) (MIT or Apache-2.0, head `8f7324c5f557157e5ef0dcccccb3b1192d5e7c6e`) gave the second-hand data above, and the shot spacing and flight, the first volley's delay and the melee recovery. No code was taken from it.
