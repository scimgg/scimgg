# Doom of Mokhaiotl facts spec

Solo, normal-mode Doom of Mokhaiotl, **delve 8 only**. This file holds the sourced facts. What the
sources do not settle is in [`doom-open-questions.md`](./doom-open-questions.md). What the simulator
decided past the evidence is in [`doom-policy.md`](./doom-policy.md), including its trainer policy, a
practice start on delve 8's first tick, and the acid that start opens with (policy 23). Delves 1 to 7,
delve 9 and the 8+ loop are out of scope.

Every fact carries one of these evidence classes:

| Class | Meaning |
|---|---|
| cache | Read from the game cache (ids, sizes, map data, loc and NPC definitions) |
| runelite | RuneLite `gameval` constant names (BSD-2-Clause) |
| wiki | OSRS Wiki article text, infobox or table, at the pinned revision |
| jagex | A dated Jagex post, quoted or paraphrased; dated change entries the Wiki's Changes section records are marked as such |
| recording | Blert's per-tick event stream of a public normal-mode run: the boss's and the player's tiles, NPC ids and hitpoints, the boss's attack events, the player's attacks and weapons, projectiles (orbs), rocks, acid and shockwave tiles. Its player hitpoints are the client's, with gaps, so it measures timing and position, never a damage value; one row (the earthen shield's cover) reads them for whether a wave's tick took 25 or more, or killed |
| log | RuneLogs' combat log of a public normal-mode run (RLG): hitsplats, object spawns and NPC changes, without a reliable tick anchor |
| packet | Read from an RSProx public archive transcript (RSP-*): every NPC clip, spotanim, projectile packet, head bar, loc change, chat line and hitsplat on every tick. All six are Grid Master or Leagues VI: their ids, graphics and timers are used, their damage and kill speeds are not, unless a row says why |
| derived | Follows from the facts above by a shared engine rule; the rule is named |
| regression | What the simulator does, pinned by a named test. A statement about the simulator, not about the game |

**One run is one observation.** No run below is counted twice. One BL-F run turned out to be one of
the BL-N runs (the same tiles and attacks tick for tick), so it is counted once, as BL-N14.

## Sources

| Key | Source |
|---|---|
| C | Game cache, the pinned OpenRS2 archive entry 2772 (live, build 242), as `npm run setup` downloads it. Every cache row is asserted by `src/encounters/doom/__tests__/doomArena.cache.test.ts`, which runs after setup and is skipped without it |
| RL | RuneLite `runelite-api/src/main/java/net/runelite/api/gameval/{NpcID,AnimationID,SpotanimID,ObjectID}.java` at `e30376689bfe344d0cbc0e97cc1ba03a644f9de9` |
| W-D | [Doom of Mokhaiotl](https://oldschool.runescape.wiki/w/Doom_of_Mokhaiotl?oldid=15432060), infobox, text and Changes section, revision 15432060 (2026-12-12) |
| W-S | [Doom of Mokhaiotl/Strategies](https://oldschool.runescape.wiki/w/Doom_of_Mokhaiotl/Strategies?oldid=15434940), text, delve table and Inventory setups, revision 15434940 (2026-12-15) |
| W-A | [Acid blood](https://oldschool.runescape.wiki/w/Acid_blood?oldid=15432238), revision 15432238 |
| W-E | [Earthen shield](https://oldschool.runescape.wiki/w/Earthen_shield?oldid=15414778), revision 15414778 |
| W-V | [Volatile earth](https://oldschool.runescape.wiki/w/Volatile_earth?oldid=15299791), revision 15299791 |
| W-L | [Demonic larva](https://oldschool.runescape.wiki/w/Demonic_larva?oldid=15399541), revision 15399541 |
| W-SB | [Scorching bow](https://oldschool.runescape.wiki/w/Scorching_bow?oldid=15317455), Special attack, revision 15317455 |
| PT | A playtester's check in the live game, reported in writing with no recording of it. A lead, not evidence: no row of this spec rests on one, and a policy that follows one says so |
| W-Y, W-H | [Eye of Ayak](https://oldschool.runescape.wiki/w/Eye_of_Ayak?oldid=15414522) (15414522) and [Holy water](https://oldschool.runescape.wiki/w/Holy_water?oldid=15404517) (15404517) |
| W-RT | The Wiki's own clip [Doom of Mokhaiotl - Rock Throw](https://oldschool.runescape.wiki/w/File:Doom_of_Mokhaiotl_-_Rock_Throw.mp4), which W-S embeds: a normal-mode delve 8 Rock Throw with a punish, stepped frame by frame around his next attack |
| J-2025-08-06 | Jagex, [Varlamore & Summer Sweep-Up Combat Tweaks](https://secure.runescape.com/m=news/varlamore--summer-sweep-up-combat-tweaks?oldschool=1), 6 August 2025 |
| J-2026-05-06 | Jagex, [Further Leagues VI Changes](https://secure.runescape.com/m=news/further-leagues-vi-changes?oldschool=1), 6 May 2026: the volatile earth double-hit fix applies to the main game too |
| J-(date) | Any other date: a dated change entry as W-D's Changes section records it (24 July 2025 hotfix, 7 and 8 August 2025) |
| BL-A | Blert, a public normal-mode solo challenge recorded 2026-07-03 that cleared delves 1 to 8 with a Scorching bow (the example replay the build brief links): its delve 8 stream |
| BL-B | Blert, a public normal-mode solo challenge recorded 2026-08-21 (Twisted bow, Eye of Ayak): its delve 8 stream |
| BL-F | Blert, the last delve of ten public normal-mode runs that failed, listed 2026-12-15 (two each on delves 4 to 8). Of its two delve 8 streams, one is counted in BL and the other is BL-N14 |
| BL-N1 to BL-N24 | Blert, 24 public single-player normal-mode runs recorded 2026-12-13 to 2026-12-15, one per player: 12 that cleared delve 8 and 12 that died on it. Their delve 8 streams |
| BL | All 27 distinct delve 8 streams above |
| BL-D | Blert, every delve (1 to 8) of the BL-A and BL-B runs and the ten BL-F streams: 26 streams, read for what the delves share |
| RLG | RuneLogs, the public normal-mode run of 2026-05-10 the brief links; its delve 3 combat log, for values the delves share |
| RSP-1164, RSP-1168 | RSProx archive transcripts 1164 and 1168 (revision 237, Leagues VI), decoded with RSProx's transcriber at `20ef1235` (MIT) |
| RSP-3285 | RSProx 3285 (revision 234, Grid Master) |
| RSP-3340, RSP-3342, RSP-3343 | RSProx 3340, 3342 and 3343 (revision 235, Grid Master) |
| RSP | All six transcripts |
| T | Tests in this repository. A regression row is what the simulator does, not evidence about the game |

Blert streams were read through Blert's public JSON (`/api/v1/challenges/mokhaiotl/<id>/events?stage=57`),
with the schema of `blert-io/protos` (MIT, `dfa0af1c`). Blert's own server code carries no licence and was
not read. The run references (Blert and RuneLogs ids) and every transcript stay in the local evidence audit,
not in the repository, because the pages they lead to name players.

## Ticks and coordinates

**T0 is the first tick the Doom is targetable**: the tick his NPC is added. In BL it is the tick of his
first NPC event in the delve 8 stream. The newer streams also log an attack (code 61) on T0. That is his
opening clip, which every delve opens with, and it is not counted as an attack. In RSP, T0 is the tick of
the `[add] npc=dom_boss` row. Blert logs his melee charge one tick after it starts (RSP-3340: the bar
and clip at throw + 2, Blert's event at + 3), and his shield-phase charge events on their own tick.
RLG has no tick anchor shared with the others and is used for values only.

Coordinates are simulation tiles: region-local tiles of map square 55_100, where (0, 0) is world (3520, 6400).

## Identity (cache, runelite)

| Fact | Source | Test |
|---|---|---|
| Doom 14707 (`DOM_BOSS`), shielded 14708, burrowed 14709, size 5; idle 12405, burrowed idle 12421 | C, RL | `doomArena.cache.test.ts` |
| Larvae 14711 range, 14712 magic, 14713 melee, size 1; giant range 14788 and giant magic 14789, size 2 | C, RL | same |
| Volatile earth 14714 (`DOM_SHOCKWAVE_PATH_NODE`), size 1; earthen shield 14715 (`DOM_SHOCKWAVE_SHIELD`), size 3 | C, RL | same |
| Acid blood loc 57283; rock loc 57286 (clip type 1: blocks walking, not projectiles); burrow hole loc 57285, 5 by 5. None is placed by a map square | C, RL | same |
| Clips 12405 to 12422 (standard 12406, Rock Throw 12407, beam charge 12408/12409/cancel 12410/fire 12411, area charge 12412 and its loop 12413, slam 12414 and its return to idle 12415, melee 12416, burrowed movement 12417, emerge 12418, burrowed explosion 12419, burrow 12420, despawn 12422) and spotanims 3370 to 3451 | RL, RSP (each seen) | `renderConfig.ts` |

## The arena and the opening (cache, recording, packet, wiki)

| Fact | Source | Test |
|---|---|---|
| Delve 8 is fought in map square 55_100, which holds delves 6 to 8. His south-west tile is world (3549, 6435), local (29, 35) | C; BL (27 of 27); RSP-3343 | `doomArena.cache.test.ts` |
| The floor is a 25 by 25 square, x 19 to 43, y 25 to 49, less its two cut corner tiles (19, 25) and (19, 26): 623 tiles | C | same |
| The player lands on local (31, 30) facing north | RSP-3343 (`face_angle` 1024 on each landing) | `DoomEncounter.test.ts` "opens on tick 1 as a practice start" |
| He is added 5 ticks after the descent lands the player, at the soonest. The first tick a landed player moves on is the second after the landing, 3 before he appears: tick 4 of a run whose first tick is the first the player can act on. W-S: he does not appear until the prompt is advanced or the player moves, prays, equips or moves an item. Players in BL had often walked before he appeared, and stood 1 to 8 tiles from him on T0 + 6 | RSP (182 delves: added 5 ticks after the landing teleport in 117, 6 in 45, 7 in 13, later in 7, never sooner; the "Delve level" line the tick after the landing; the first step 2 ticks after the landing in 60 of the 117, never sooner; his first attack clip 6 ticks after he is added in 161); W-S; BL | same |
| His first attack starts on T0 + 6 | BL (26 of 27; the other had the player beside him, open question 2); RSP-3343 | same |
| A real run reaches delve 8 with Demonic Charge stacks and supplies spent. Special attack energy does not regenerate between delves | W-S; J-2025-08-06 | (policy 1: a practice start) |
| "Acid bloods are carried over between delve levels, with the exception of delve level 6, where reaching it will wipe the entire area clear for one time only": delve 8 opens on the acid delves 6 and 7 left | W-A; RSP (no pool as delve 6 opened, 15 of 15; 21 to 89 as delve 8 did, 13 runs: 66, 71 and 89 in Leagues, 21 to 38 in Grid Master); BL, normal mode (none as delve 6 opened in 3 of 4 and one pool in the other; 19, 34, 40 and 53 as delve 8 did) | `DoomEncounter.test.ts` "opens by default on the acid delves 6 and 7 left…" (policy 23) |
| Each earlier delve's acid lies on that delve's one side of him, where delve 8 finds him and where he surfaced from its burrow. In normal mode delve 6 left 9, 18, 21 and 26 pools and delve 7 added 10 and 27; 0 to 15 of a delve's 8 to 28 new pools were laid after he surfaced elsewhere. A whole delve 8 added 16 and 17 | BL (10 delves); RSP-1168 (delves 6 and 7 kept one side each, at home and after surfacing) | "lays the starting acid from the run seed alone…" (policy 23) |
| On a kill: despawn 12422 on the kill tick K, the hole loc at K + 5, the NPC deleted at K + 7. The chat reads "Delve level: 8 duration: m:ss.hh" | RSP-1164, RSP-3343 | "clearing delve 8" |

## Delve 8's numbers (wiki, recording, packet)

| Number | Value | Source |
|---|---|---|
| Hitpoints | 675 | W-D |
| Attack interval | 4 ticks | W-D; BL (83 of 83 gaps after a standard attack, outside the shockwave windows) |
| Standard attack flight | 5 ticks | BL-A, BL-B (orb start to end); RSP (end time 145 cycles) |
| Standard max hit | 65 | W-D |
| Rock Throw | two rocks, three ticks apart, each splitting into 3 projectiles | W-S; BL (orbs and rocks, 19 throws) |
| Shockwaves a volley | 5 | W-S; BL (8 of 8 complete volleys) |
| Beam | 99 | W-S; RSP-1164, RSP-1168 (Leagues: the beam hits for 60, 80 and 99, the Wiki's values by delve) |
| Punish delay | 6 ticks after the swing | W-S; BL (21 of 22) |
| Runs a burrow, and their speed | 3 runs at 8 tiles a tick | W-S; BL (21 of 21 burrows; 66 runs) |
| Trample | 40 | W-S |
| Burrowed projectiles' max hit | 58 | W-D (burrowed infobox) |
| Larvae outside the shield | one giant (range or magic) a spawn | W-S; BL (40 giants in 23 streams) |

Pinned by `DoomEncounter.test.ts`, `doomPhases.test.ts` and `doomBurrow.test.ts`; the numbers are
`DOOM_DELVE_8` and the other constants in `constants.ts`.

## The Doom's attacks (recording, packet, wiki)

| Fact | Source | Confidence | Test |
|---|---|---|---|
| Standard attack: one projectile of a random style that never misses; its prayer is judged as it lands. Styles in BL: 45 melee, 40 magic, 39 range. Packet start 55 cycles, angle 30, heights 387 to 100 | W-S; BL; RSP | high | "attacks every four ticks with projectiles that fly five" |
| After a standard attack, a turn is a Rock Throw 44 times in 85; after a Rock Throw, 4 times in 45. Rock styles 43 range, 37 magic | BL (outside the shockwave windows); J-2025-08-06 ("less likely to be used in succession") | medium (sample size) | "comes on about half his turns after a standard attack and about one in eleven after a Rock Throw" |
| On his turn with the player beside him (within a tile of his 5 by 5, diagonals included) he licks, whatever else was due: up to 40, halved by Protect from Melee | W-S; RSP (his tongue clip on 160 of his 161 turns with the player beside him, the other a Rock Throw, and on none of his 338 turns with the player two or more tiles away); BL-F (one, on delve 4, with the player diagonally beside him) | high for the turn; low for the tick of its hit (open question 2) | "his turn with the player beside him" |
| A Rock Throw takes three of his turns when no charge comes with it: his next turn is 12 ticks after the throw, as the first rock's last projectile lands, and a standard attack started then lands 17 ticks after the throw, two ticks after the second rock's last | BL (15 of 18; 3 at 16, open question 1); RSP-1168 (a double throw with no charge: his standard attack's clip at throw + 12, its projectile landing at + 17) | high | "takes three of his attack turns when no melee charge comes with it"; "starts his next attack as the first rock's last projectile lands…" |
| The launch shows the throw's style (3384 range, 3385 magic). The rock shatters 6 ticks after the throw, switching protection prayers off; the solid rock and debris land 9 ticks after the throw, where the player stood as it shattered, in a 9 by 9 field. The second rock follows 3 ticks behind. The rocks' own projectiles land 10, 11, 12 and 13, 14, 15 ticks after the throw | BL (orbs and rocks, 19 throws); W-S ("9x9 debris field") | high for timing, medium for the field | "throws two rocks three ticks apart" |
| A melee charge comes with 33 of 58 Rock Throws, never with the one before a shockwave volley. He prays against ranged and magic from 2 ticks after the throw; the bar runs 13 ticks; only a melee hit ends it, dealing floor(Strength bonus / 5) more per hitsplat, so a multi-hit attack's every hitsplat has it | W-S; RSP-3340 (bar at throw + 2); BL (logged at + 3, 33 of 33); RSP (390-cycle bar in every capture; the beam fires 13 ticks on, 5 of 5); RLG (extra hitsplats of 17) | high | "the melee charge"; "adds the fifth to every hitsplat of the punish…" (when the bonus is read: policy 34) |
| The punish "can be done whilst on attack cooldown and this attack overwrites the original attack cooldown" | W-S | medium (text only) | "the punish on cooldown" (which attack, and how often: policy 9) |
| His next attack comes 6 ticks after the punishing swing. The engine lands a melee hit the tick after its swing, so the encounter counts from the swing | W-S; BL (21 of 22, swing to next attack) | high | "a melee hit ends it… and delays his next attack" |
| His own attacks are not held back for a Rock Throw's projectiles. Of 57 throws with his normal form through the 17 ticks after them, his next attack started before the last rock projectile landed in 33: 15 of the 19 with no charge and no shockwave volley near, 12 of the 20 with a charge, 6 of the 18 by a volley. The tongue is not kept clear of them either | BL; W-RT (after the punish his next attack starts about a tick before the rocks' last projectile lands on the player, counted back 55 cycles from his orb's first frame, and the orb reaches the player about four ticks after it); RSP (3 tongue clips on a tick a rock projectile lands) | high | "starts his next attack as the first rock's last projectile lands…" |
| After a punish, a standard attack landing on the tick a rock projectile lands has that projectile's style: "two styles will never overlap" | J-2025-08-20; BL (2 of 2 such orbs, both launched 10 ticks after a throw with a charge and landing with its last projectile) | medium (sample size) | "after a punish, his standard attack takes the style of a rock projectile landing with it"; "after a punish, whenever it comes, no orb of his lands with a rock projectile of another style" |
| A full melee charge fires the beam: it lands 1 tick after the fire clip, for 99; he attacks again 10 ticks after firing | RSP (the player's hit one tick after the fire clip, for every beam in every capture); RSP-1164, RSP-3340 (next attack + 10); W-S | high for timing | "the beam then lands for 99" |

## The demonic shield (wiki, recording, log, packet)

| Fact | Source | Test |
|---|---|---|
| At 75% of his health or less, after at least two attacks, his next attack turn starts it; the form changes 2 ticks later. From delve 5 it also comes two attacks after each shockwave volley. 500 shield health | W-S; J-2025-08-08 (on his attack timer); BL-A, BL-B; BL (the shield 11 ticks after the last wave when both attacks were standards, 3 of 3) | "comes up two ticks after the attack turn…" |
| Only demonbane harms it, holy water excepted, and each such hit restarts the 17-tick charge, whose bar starts with the form change | W-S; RSP (510-cycle bar on the form change tick, 61 of 61) | "resists everything but demonbane…" |
| Left to charge, he fires the beam 17 ticks after the last restart, for the delve's beam damage, and starts to burrow 2 ticks after firing | RSP (fire 17 after the last bar, 56 of 56; the burrow clip 2 after the fire clip, 36 of 36; Leagues hits of 60, 80 and 99 by delve); W-S ("will result in the shield phase instantly ending") | "left to charge, he fires the beam for 99…" |
| Broken, he starts to burrow on the tick it breaks | RSP-1164 (1 of 1); BL (shield health at zero to the burrowed form, 5 ticks, 24 of 24) | "broken, he starts to burrow that tick…", "a hit that breaks it ends it before he acts…", "a hit that breaks it leaves no larva to drop…" (policy 15) |
| From the tick a shield breaks until his burrowed form appears, no attack starts on him: the attack under way is dropped, a click starts nothing, and attacking him again takes a new click once he is burrowed | BL (24 breaks: no attack on him on the break's tick or the four after it, with the player off cooldown in every one; the first attack on his burrowed form on its own tick in 1, one to three ticks after it in 19); RSP-1164 (the one broken shield: three clicks on him after the break, the weapon ready, and no attack until a click made after his form); PT (the lead) | "broken, no attack starts on him until his burrowed form…", "broken and left alone, the player does not go on attacking him…" |
| A shield his beam ends is not broken: attacks start on it as before | BL (15 such endings: 4 attacks on his shielded form after the beam, in 3 of them); RSP ("The demonic shield resists your attack!" on 16 ticks in the four after the burrow clip, in 14 burrows) | "resists a weapon that is not demonbane…" |
| Until his burrowed form the bar is the shield's: the overlay keeps the shielded NPC, the shield's health of 500 (zero when broken) and its colours, and changes to his own NPC, health and base health on the tick of his burrowed form | RSP (`hpbar_hud_npc` 14708 to 14709 with `hpbar_hud_hp` and `hpbar_hud_basehp` on that tick, 38 of 38 burrows, none sooner); PT (the lead) | "left to charge, he fires the beam for 99…", "broken, he starts to burrow that tick…" |
| In those ticks a shield his beam left standing is still the shield: another weapon is resisted, demonbane takes its health, and a larva's blast takes its 100. None of it touches his own health | RSP (the message above; demonbane hits taking it from 98 to 9 after the burrow clip in RSP-1164, the game sending a new charge bar and cancel clip with them; 100 off the shield from a blast 5 times) | "a shield his beam ends stands until his burrowed form": "resists a weapon that is not demonbane…", "still loses health to demonbane…" (policy 15) |
| A broken shield costs him health: one hit 7 ticks after it breaks (2 ticks after his burrowed form appears), of 4 plus 1 for every two ticks his shielded form had stood when it broke. A shield that ends with his beam costs him nothing | BL-D, normal mode (8 of the 10 shields broken at delves 4 to 8: 17 after 26 ticks, 18 after 29, 21 after 34, 22 after 36 and 37, 23 after 38 and 39, 24 after 40; the other two 6 and 8 higher, as much as a larva's blast takes. Three more, whose break tick is not logged, fit when it is taken 5 ticks before his burrowed form: 20, 21 and 26. None after the three shields his beam ended); RSP-1164 delve 5 (29 after 51 ticks, a hitsplat that is not the player's, with the sound of his being struck) | `doomPhases.test.ts` "what a broken shield costs him": "one hit two ticks after his burrowed form…", "costs him nothing when his beam ends the shield", "never takes his last hitpoint" (policy 26) |
| That hit is "up to a maximum of 50 damage" | W-S | "is never more than 50…" |
| His shielded form (14708) is immune to thralls and to poison; his own form (14707) and his burrowed one (14709) are immune to neither. His burrowed form alone has a freeze resistance, of 100. All three are immune to venom, and "any hits that would inflict venom are converted to poison instead" (`npcPoison.ts`) | W-D (infobox); `/w/Doom_of_Mokhaiotl/Strategies`, rev 15444930 | `doomPhases.test.ts` "his forms' own stats and immunities"; "a thrall's hit: is nothing to his shielded form…" |
| A larva exploding against it takes 100 | W-S; RLG (three hitsplats of 100) | "a larva killed beside him takes 100 off the shield" |
| Larvae of all three styles drop from one side, "usually from the south-west, west, north-west or north": the first 5 ticks after the form change, then 4, 5 or 6 ticks apart | W-S; BL (27 of 27; 168 gaps: 59, 55 and 54) | "drops larvae of all three styles…", "spaces its larvae 4, 5 or 6 ticks apart…" |
| They drop 6 to 12 tiles from his centre, never nearer. With him at the arena's centre every phase drops them on its western half, from due north round to due south. With him off centre, as he is for a shield after a burrow, 3 of the 6 recorded phases dropped them on his eastern side, each the mirror through him of a western spot that would have been off the floor | BL (287 of 287 drops 6 to 12 tiles out, 37 of them in the 6 phases off centre; 38 of 38 phases at centre on the western half); RSP (238 of 238 drops; 61 of 61 phases, all at centre) | `doomPhases.test.ts` "drops them 6 to 12 tiles from him on the floor wherever he stands…" (the side off centre: policy 30) |

## The burrow (packet, recording, wiki)

| Fact | Source | Test |
|---|---|---|
| He starts to burrow with clip 12420 and spotanim 3375 while the rocks start to fall (map anim 2529). His burrowed form appears 5 ticks later, and the fallen rocks stand as locs the tick after that | RSP (38 of 38 burrows for each step); BL-A, BL-B | "broken, he starts to burrow…", "drops 15 or 16 rocks…" |
| "During this transition, there is a short grace period in which players are immune to all incoming damage incurred from Doom and its related assets; exploding larvae, acid blood and the beam cannon" | W-S | "the grace period"; "his orbs in the grace period" (span: policy 13) |
| After a break the grace starts on the break's own tick: a player standing in acid is burned the tick before it and not on it, nor in the ticks after it. Acid burns again from his burrowed form | BL (a player who began a tick on a pool: health lost the tick before the break, 2 of 2; no change on the break's tick, the tick after it or three ticks after it, 5 of 5; health lost the tick after his burrowed form, 2 of 2, one after a break and one after his beam); RSP-3340 (after his beam, an acid splat on the tick of his burrowed form and on the next); PT (the lead) | "from the tick the shield breaks to his burrowed form nothing of his hurts the player, acid included" |
| 14, 15 or 16 rocks fall, on his own tiles too | BL (16 in 12 of 21 burrows, 15 in 8, 14 in 1) | "drops 15 or 16 rocks…", "shove a player they land on to a tile none of them stands on" |
| The burrowed charge runs 20 ticks (600 cycles) from his burrowed form; any hit restarts it | RSP (the bar on the form tick); W-S | "tramples a player who stays…" |
| His first run starts 6 ticks after his burrowed form | BL (23 of 23) | "drops 15 or 16 rocks…" |
| His eye is placed, and drawn, 3 ticks before each run: four tiles past the player, in the one of the 8 compass directions the player stood in, from his centre, as that tick began | W-S; RSP (eye graphics 3415 and 3416 three ticks before his first step, 60 of 60); BL (every run went the way the player stood at the end of the tick four before it, 66 of 66) | "his eye: is placed three ticks before the run…" |
| Burrowed, he does not follow the player: his facing target is cleared with the burrow clip and set again as he emerges, and between them he is sent angles alone. As the eye appears, and again 2 ticks later, the angle from his centre to the tile his south-west corner will stop on (so two tiles off the line of any run that is not north-east or south-west); on each tick of a run the run's own compass angle, with the forced move; the tick after his last step the angle to where the player stood as that tick began, which he holds until the next eye | RSP (the target cleared with the burrow clip, 38 of 38, and set to the player with the emerge clip, 15 of 15; the eye's angle within a unit, 64 of 69; the run's compass angle with the forced move on 156 of 156 run ticks; an angle the tick after the last step on 59 of 60 runs, within a unit of the bearing to the player's tile a tick earlier 59 of 59) | `doomBurrow.test.ts` "where he looks while burrowed": "holds an angle instead of following the player…", "looks two tiles off the line of a run…" (policy 27) |
| He runs along that direction alone, 8 tiles a tick, until his centre is level with the eye or his footprint would leave the 25 by 25 square; the cut corner tiles do not stop him | W-S; BL (66 of 66 run end tiles; two runs crossed the cut corner) | "sends him to the edge of the arena square…" |
| He fires a projectile every second tick, on one 2-tick clock for the whole burrow, on the ticks he moves and the tick after each run's last step (one or two a run at delve 8), with a 3-tick flight. A shot starts from his centre as the tick's move began, not from where the move leaves him: he is moved by a forced move that glides over the tick, so that is where he is seen | W-S ("1-3 standard attacks depending on distance travelled"); BL-A; RSP (43 of 45 runs in burrows that fired; end time 90 cycles; the source his centre before the move on 51 of 51 shots on ticks he moved, his centre on 26 of 26 on ticks he stood; each step sent as a teleport with a forced move of 30 cycles from the old tile to the new) | "drops 15 or 16 rocks…"; `doomBurrow.test.ts` "the shots of a run: start from his centre as the tick began…" |
| No bind holds him while he is burrowed. The Wiki gives his burrowed form (14709) a freeze resistance of 100 and lists none for his own form or his shielded one; Scorching shackles "will bind demons for 20 ticks", and he ran inside that window all the same | W-D (infobox); W-SB; BL-A (delve 7: two Scorching bow specials on his burrowed form 4 ticks apart, then one run of 9 tiles over the ticks 9 and 10 after the second special, 13 and 14 after the first); RSP (each step of a run a forced move, the row above) | `doomBurrow.test.ts` "a bind on him: does not hold his burrowed runs, laid on his own form or on his burrowed one", "is what Scorching shackles lays, and he still runs inside its 21 ticks" |
| He tramples a player in his way (40) and shoves one he stops on | W-S | "tramples a player who stays in his way…" |
| After each run: the explosion clip 12419 (sent with a 4-tick delay) on the tick after his last step, the Car Slam 7 ticks after his last step, and his next run 7 ticks after the slam | RSP-1164 (12419 the tick after the last step; the next run 13 ticks after it); BL (the slam to the next run, 26 of 27) | "runs three times… a slam after each", "hits a player in the open…" |
| He surfaces on the tick of his third slam. Blert logs no slam for most third runs; the form changes 7 or 8 ticks after the run starts | RSP-1164 (the emerge 6 ticks after the third 12419); BL | "drops 15 or 16 rocks…" |
| A Car Slam breaks every rock within 15 tiles of his centre that no other rock shields, and hits a player no rock shields, on the slam's own tick, for 25 to 39. A rock on his centre stops the whole slam: it and any rock still under him break, nothing else. That rock survives the run, though at delve 8 his footprint covers it the tick before he stops (policy 10). The broken rocks crumble the tick after the slam (dust 2699) | W-S (incl. Rockblock); BL-A, BL-B; RSP (the hit on the slam tick, 30 of 30; 25 to 39 unreduced in RSP-1164 and RSP-1168, a player 21 tiles off hit too) | "crumbles the rocks in reach…", "hits a player in the open and not one standing behind a rock", "rolls the Car Slam from 25 to 39", "Rockblock: a rock where his centre stops…" |
| His next attack comes 5 ticks after he surfaces, and the volatile earth 6 ticks after | BL (21 of 21 each); RSP-1164, RSP-1168, RSP-3285 (13 of 13 for the attack) | "appears six ticks after he surfaces…" |

## Volatile earth and shockwaves (recording, packet, wiki)

| Fact | Source | Test |
|---|---|---|
| 14 to 27 nodes appear | BL (22 volleys) | "appears six ticks after he surfaces…" |
| The first wave lands 21 ticks after they appear and each later one 2 ticks after the one before: 5 waves. The wave's graphics, its hit and the camera's shake are on one tick, which Blert logs as his slam; his slam clip for it starts 2 ticks earlier (What the game draws) | BL (16 of 16; 58 of 58 gaps; 8 of 8 complete volleys); RSP-1164 (the hits on the tick of the ground graphics, 6 of 6 waves); W-S | "sends five waves two ticks apart…" |
| Each wave hits for 30 to 42 | W-S | same |
| Before the waves he attacks on his usual turns (the attack 5 ticks after he surfaces, then every 4 ticks) up to 10 ticks before the first wave and never later. One of those turns is a Rock Throw, unless the attack after he surfaced was one. He attacks again 1 tick after the last wave | BL (16 volleys: an attack 10 ticks before the first wave in 5, none later in any; a Rock Throw 4, 8 or 12 ticks after the earth appeared in 12 of 12 windows that began with a standard attack, none in the 4 that began with a Rock Throw; 8 of 8 attacked 1 tick after the last wave); W-S ("The second or third attack is guaranteed to be a Rock Throw") | "before the waves he attacks at most three more times…" |
| The earthen shield (3 by 3) rises the tick after a node is destroyed, once the player has attacked two nodes: on the second node attacked, walking to the first, diagonal steps first, one tile a tick ("spawning at the location of the second volatile earth hit and moving towards the first"). It clears acid under its centre | W-E, W-V, W-S; BL (26 shields, both attacks logged for 18: on the second node attacked, 18 of 18); RSP (3 of 3, one tile a tick); J-2025-08-06; PT (the lead) | "two nodes destroyed raise a shield…", "goes by the order the nodes are attacked in…" |
| With the second node attacked before the first is destroyed, it does not wait for the second hit: it rises the tick after the first hit, on the node the second attack is still flying at, and that hit lands on the node after it. An attack launched on the tick the first hit lands counts. With the second attacked later, it rises the tick after the second node's hit | RSP-1164 and RSP-3285 (2 of 2 shot this way: the shield the tick after the first node's hit, the second node hit a tick later in one, and attacked on the first hit's own tick in the other); BL (the tick after the first hit in the 3 shot this way; the tick after the second node's hit in 12 of the other 15, a tick sooner in 2 and three sooner in 1, taking the bow's flight from the logged tiles) | "with a second node attacked before the first is destroyed…" |
| A node counts once, however many hits it takes: "striking a volatile earth with double-hitting weapons will no longer cause the orb to spawn and despawn" | J-2026-05-06 | "two hits on one node count once…", "one node destroyed raises nothing" |
| It is gone on the tick of the last wave, or the tick after the one after it arrives, playing its death clip 12437 on its last tick | BL-A, BL-B; RSP-1164 (arrived, the death clip on the idle tick, deleted; 2 of 2) | same; "the shield plays its death clip on its last tick…" |
| Its cover: on each of its turns but the one it is removed on after arriving, a player who began the tick under its 3 by 3, where it stood before its step, is covered from waves for that tick and the next ("The protective effects offered by the earthen shield will now last one tick longer"). So a player may be out from under it for one tick as a wave lands; stepping under it on the wave's own tick does not cover, nor does stepping under it on its last full tick when it goes on the wave's | W-E (the 24 July 2025 hotfix); BL-D and BL-N (22 streams, the 77 waves with a shield up within 3 ticks and the player's health read on both sides: all 77, 4 of them covered only by the extra tick; cover judged on the wave's tick alone fits 73; 4 of 4 who stepped under on the wave's tick were hit); RSP-1164 (the tint, What the game draws; a player under it until it went, hit by the wave on the tick after it went) | `doomPhases.test.ts` "the shield's cover: holds for the tick after the player last began a tick under it…", "is gone after two ticks out of it", "does not reach a player who steps under it on the tick of the wave", "is not given on the tick the shield goes after arriving…" |
| The node the player destroys pops (12434) the tick after the hit. The tick before the shield rises, the rest lose their Attack option; they die (12433) the tick after it rises and are gone two ticks later | RSP (3 of 3 pops; RSP-1164 12 of 12 deaths the tick after the rise, gone 2 later); BL (30 volleys: the rest gone 2 or 3 ticks after the shield); J-2025-09-03 | "two nodes destroyed raise a shield…" |
| A player under it as a wave lands takes nothing; its protection was lengthened by a tick in a hotfix | W-E; J-2025-07-24 | same |
| A volatile earth takes the player's max hit, whatever the style, so what heals by damage heals its most from one | W-V; W-S | `doomPhases.test.ts` "takes the player's max hit, for what heals by damage…" |
| One node hit twice by a double-hitting weapon counts once | J-2026-05-06 | (no multi-hit weapon in the fixture; open question 12) |

## Acid blood (wiki, recording, log)

| Fact | Source | Test |
|---|---|---|
| Any damage to him outside the shield and the burrow sprays acid to one cardinal side, chosen once per delve, and under him | W-S, W-A; BL-A, BL-B, BL-F (11 of 11 delves read kept one side) | "is sprayed to one side as he is hit…" |
| Four tiles per damage instance at delve 8 and deeper; three on delves 4 to 7 and two on delve 3 | W-S; RSP (blood projectiles a spray: 4 in 527 of 527 at delve 8 and deeper, 3 in 1,076 of 1,076 on delves 4 to 7, 2 in 396 of 396 on delve 3; a tick's count is a multiple of it on 1,533 of 1,549 ticks, and on the other 16 he stood against a wall, next row but one); RLG (one to three locs at a time on delve 3) | `doomAudit.test.ts` "sprays four tiles a hit as a chain…" |
| Every tick a player begins on a pool hits them for 3 to 7, as a venom splat: from the tick after they step onto it, or it lands under them, for as long as they stay, whatever their immunity. It envenoms a player who is not immune. Only the tile a tick ends on counts: a run across a pool that ends on clear floor is not hit. With no Doom up the pools do nothing, and none hits on the tick his health runs out | W-A; RSP, pools tracked from each run's start and delve 6's wipe, him up in his own or his shielded form (ended a tick on a pool from clear floor: hit the tick after, 15 of 15; ran across one onto clear floor: 0 of 18; moved from pool to pool: 15 of 15). Grid Master, him up in his own form, ticks begun on a pool stood on since the tick before: an envenomed player 17 of 17, one immune to poison or venom 69 of 73, the other 4 the tick his health reached zero; between delves, 0 of 178 in all six. An earlier reading here, that an immune player takes the step's hit alone, counted those ticks between delves | `doomAudit.test.ts` "hits on the tick after the step into it…", "spares a run across a pool that ends on clear floor…", "hits a player immune to poison or venom every tick they stay too…", "does nothing before he appears or once he is dead…" |
| A rock landing on acid hides it; it is back, unrotated, when the rock goes | RSP (26 of 32); BL-A (acid gone under rocks) | "under a rock it is hidden, and back when the rock goes" |

## Demonic larvae (wiki, recording, jagex)

| Fact | Source | Test |
|---|---|---|
| Outside the shield phase a spawn is one giant larva, ranged or magic; in it, larvae of all three styles. Melee larvae only in the shield phase | W-S; J-2025-08-06; BL | "drop giant, as ranged or magic ones" |
| A larva prays against the two styles it is not | W-L; BL | "takes only its own style…" |
| 2 hitpoints, 4 for a giant. Demonbane, multi-hit weapons and the Eye of Ayak kill one outright (a giant takes two); anything else deals 1 | W-S, W-L | same |
| They crawl one tile every 2 ticks to his centre, each step drawn across both ticks, the first the tick after one drops; there one heals him 10 and hits the player for 1, each plus the Demonic Charge stacks, and adds a stack | W-S; BL-A, BL-B; RSP (2,657 of 2,657 larva steps are crawls; added to first step, 1 tick, 113 of 113 that leaked); BL (dropped to its first change of tile, 1 tick, 234 of 235) | "crawls one tile over two ticks", "one that steps onto his centre is taken in the tick after…" |
| One is taken in on the tick after it steps onto his centre: it is on that tile for one tick first. The heal, the player's hit and its removal come together | RSP (113 of 113 leaks from his centre the tick after the larva's step onto it: 36 in his own form, 52 shielded, 25 burrowed; from the tick it is added to the leak, twice its distance in tiles, 102 of 105 with him still); BL, normal mode (the 19 larvae that leaked were each recorded on his centre for one tick, then gone) | "one that steps onto his centre is taken in the tick after…" |
| It is not taken in while a hit that will kill it is on its way: it stays on his centre and dies there | RSP (4 of 4 larvae shot as they stepped onto his centre: still there when the hit landed 3 ticks on, removed 2 ticks after that, no leak); BL (4 of 4: attacked on the tick they arrived, dead there 1 to 3 ticks on); J-2025-08-08 (W-D's Changes: larvae "stay in place when KO damage is incoming") | "one with a killing hit on its way is not taken in…" |
| A giant counts for three. It heals 30 and hits the player for 3, each plus the stacks, and adds three stacks: the stacks are not tripled with the base | W-S ("tripled penalties"); RSP (4 of 4 giant leaks: heals of 30, 30, 36 and 38 at 0, 0, 6 and 8 stacks, the counter up by 3 each time; hits of 3, 3, 9 and, in a capture whose other leak hits run one low, 10); BL, normal mode (a giant's hit of 5, then small ones of 6, 7, 8 and 9; a giant's of 3, then small ones of 3, a point under the rule, and 5, and a giant's of 8) | "a giant counts for three…" |
| One that has neither reached his centre nor died is removed 30 ticks after it drops, with no death clip, blast or heal ("Larvae will despawn after ~20 or so seconds have passed after spawning", which W-S says can only happen once he has moved in the burrow or is walled in by boulders). They are not removed as he burrows ("Larvae no longer despawn and persist into the car phase"), so the larvae of a shield phase follow him into it and go around his first two runs | W-S; J-2025-08-07 (W-D's Changes); RSP (358 larvae from add to del: none lasted more than 30 ticks, and 31 were removed exactly 30 after being added with no death clip, 28 of them 2 or more tiles from his centre); BL (of the 27 that went with their health whole and away from his centre, 23 went 30 ticks after they spawned, the others at 24, 24, 28 and 29; none of the rest outlived it) | `doomPhases.test.ts` "a larva's 30 ticks: is all it has…", "does not follow him through a burrow…" |
| Its route there is the game's path search from its tile to his centre tile (breadth first; west, east, south, north, then the diagonals; a one-tile diagonal step needs both of its straight halves open), around the rocks, for a footprint of its own size, a giant's 2 by 2. In open ground that is straight along the longer way until the two are level, then diagonally: a larva comes in at a corner | RSP (while he stood still, 1,973 of 1,973 steps are that search's: 1,893 of small larvae and 80 of giants. The open-ground reading alone fits 1,954; "diagonally first" fits 1,016 of all 2,657. Both larvae with a rock straight ahead to the north stepped west, and RSP-1168's giant climbed two tiles to pass a rock its upper row would have met. While he was burrowed, 559 of 684 by his centre as last sent: open question 27) | `doomAudit.test.ts` "a larva's way to him": "in open ground goes straight…", "steps around a rock…", "waits where rocks close every way…", "a giant keeps its 2 by 2 footprint clear…" |
| A larva or a volatile earth "may be attacked on attack cooldown": the attack goes while the delay of an earlier one runs | W-S; BL-D (after a bow shot at the Doom the next attack was on a larva 74 times, 55 of them sooner than the bow's delay on Rapid (4 ticks for the Scorching bow, 5 for the Twisted bow), most 2 or 3 ticks on; on a volatile earth 11 times, 7 of them sooner); RSP-1164 (a Bow of Faerdhinen firing at one larva on two ticks running; Leagues, where attack speeds are boosted, so on its own it proves little) | `doomPhases.test.ts` "can be shot every tick whatever delay is running…", "is shot while the delay of a shot at the Doom runs…", "a node is shot while the delay of a shot at the Doom runs…"; `SimulationEngine.test.ts` "starts an attack the encounter lets through the delay…" |
| Such an attack with a demonbane weapon or spell or the Eye of Ayak "will not incur any attack delay": the delay already running runs on | W-S; BL-D (a bow shot at the Doom, then only demonbane or Eye attacks on larvae or volatile earth, then the same bow at the Doom: at the first shot's own delay 15 times and later 31, never sooner, 46 of 46) | "adds no delay with a demonbane bow…", "lets the next shot go the tick after a demonbane shot…", "after a shot at a node, a demonbane bow adds no delay" |
| With any other weapon it incurs "the weapon's attack delay afterwards", in place of the one running ("Fast non-demonbane weapons (e.g. a blowpipe) may be used to overwrite the original attack cooldown") | W-S; BL-D (a Twisted bow at a volatile earth, then at the Doom 5 ticks on, 3 of 3) | "adds the bow's own delay with a bow that is not demonbane…", "after a shot at a node, a plain bow adds its own delay" |
| Both rows hold whatever the larva prays against: the November 2026 change to attacks of a style it prays against is listed as undone by a hotfix of 11 November 2026, "The previous change was reverted" | W-L; W-D (Changes) | "a shot at a larva praying against it…" (policy 9) |
| Killed, one explodes for up to 21 in a 3 by 3 (giants 4 by 4), or deals 5 to 10 to the Doom (100 to the shield) instead when he is in it | W-S | "a larva killed beside him takes 100 off the shield" |
| Holy water one-shots ranged larvae; the Eye of Ayak magic ones | J-2025-08-06 | (no test; holy water is an unverified weapon, left out of the presets: policy 12) |

## Melee punish kill restore (jagex, wiki)

| Fact | Source |
|---|---|
| A kill during the melee punish throws holy water: up to 32 Hitpoints, 24 Prayer and 25% special energy, and clears acid in 3 by 3 around each splash | J-2025-08-06 |
| It comes "regardless whether the player was hit or not", and since 7 August 2025 is "guaranteed when killing the boss during the melee punish phase" | W-S; W-D (Changes) |
| W-S gives 28 Hitpoints and 14 Prayer for the same | W-S (open question 9) |
| Seven waters (192) fly from his centre onto tiles within 4 of it, one landing a tick from the tick after the kill (end 30 to 210 cycles, angle 10, height 600), each with a shadow (1446) and a splash (68); prayer rises about 3 a splash, 24 in all | RSP-1164, RSP-3342 (the prayer's rise backs J-2025-08-06 over W-S) |

## Loadouts (wiki)

The two sets carry W-S's Max Ranged and Budget Inventory setups, Max Ranged first as the page has it,
with the substitutions `playerPresets.ts` lists and laid out as
[`docs/design/loadout-presets.md`](../design/loadout-presets.md) asks. Darklight and Slayer's staff (e) are
unverified weapons and the Rosewood blowpipe cannot attack in the simulator, so the sets carry
Emberlight, a Purging staff autocasting Superior Demonbane and a Toxic blowpipe, and one more Anglerfish for each teleport.
Max (Twisted bow) loads the way the page's setup stands for delve 8: the Twisted bow worn and the Zaryte
crossbow carried. Pinned by `src/data/__tests__/doomPlayerPresets.test.ts` and, with the pinned cache's
real items, `doomLoadouts.cache.test.ts`.

## From the packets (packet)

What every tick of the six transcripts shows beyond the recordings: when each hit lands, what the game draws
and plays, and its health overlay. Their ids, graphics, timers and tick timing are used; their damage only
where a row says why (the Leagues VI and Grid Master captures carry relics and reductions).

### When the hits land

| Fact | Source | Test |
|---|---|---|
| A trample lands on the tick he crosses the player | RSP (33 of 39) | "a run tramples the player on the tick it crosses them" |
| A larva's leak hits the player on the tick it heals him, with spotanim 3426 on the player | RSP (70 of 85) | `doomPhases.test.ts` "one that steps onto his centre is taken in the tick after…" |
| Through a broken shield's five ticks a larva on his centre is not taken in: it stands there until his burrowed form and is taken in on that form's tick, the player hit on it and the heal on his own health | BL, normal mode (3 of 3 larvae on his centre in those ticks, there from the tick before the break, its own tick and the tick after it: each recorded there until the tick before his burrowed form and gone on it, the player's health down 5, 8 and 9 on that tick; his own health 14, 17 and 18 higher than the break's cost leaves it, read one tick later in one and with the cost two ticks later in two) | "stands on his centre through a broken shield's ticks…" |
| After his beam larvae go on being taken in as he burrows, and the player is hit by each | RSP (36 shields ended by his beam: 7 ticks with a leak between the burrow clip and the tick before his burrowed form, 9 leaks, the player hit on all 7) | "after his beam goes on being taken in as he burrows…" |
| A killed larva blasts the tick after it dies: its death clip and 3374 on each tile of its 3 by 3 (4 by 4, 16 tiles, for a giant), hitting a player in it that tick; its damage to him or the shield lands a tick after that | RSP | "a killed larva blasts the tick after it dies…" |
| A blast reaching him burrowed takes 5 to 10 and leaves his charge running | RSP (6 of 6, 6 each at delve 5) | "a blast that reaches him burrowed…" |
| A heal while he is shielded heals the shield, and his own health is untouched | RSP (the shield's health and bar rise by each heal; his own health as his burrowed form appears is what it was before the shield in 38 of 38 shield phases, 13 of them with heals, 28 heals) | "a larva that reaches his centre while the shield stands heals the shield…" |
| A hit launched before the shield's form change that lands in its first ticks harms the shield and restarts its bar | RSP; J-2025-08-20 | "a hit launched before his shielded form harms the shield…" |

### Acid blood

| Fact | Source | Test |
|---|---|---|
| Each spray is a projectile (3445) from his centre to each tile, landing in 15 cycles plus 3 a tile, with a splat graphic (3429 to 3432) on the tile; the pool appears the tick after the hit, at a random rotation | RSP (2,489 of 2,489 pools the tick after) | "lands the tick after the hit that sprayed it…" |
| A spray lands as a chain. Its first tile is the one 3 from his centre toward the delve's side, just outside his edge; each next is one of the 24 tiles within 2 of the tile one further out than the last, never that tile itself, each as likely as another. So it fans out to 12 tiles from his centre and 6 to either side, and back under him | RSP, delves 3 to 8 and deeper (1,999 of 1,999 first tiles; 4,129 of 4,129 later ones within the rule; spread evenly over the 24, chi-square 17.2 on 23 degrees of freedom) | "sprays four tiles a hit as a chain…", "is sprayed to one side as he is hit…" |
| Where the first tile is off the floor no projectile is sent to it, and the chain goes on from it | RSP-1164 delve 5 and RSP-1168 delve 6, against a wall on his spray's side (20 of 20 sprays: one projectile fewer, the rest by the rule from that tile) | "draws a spray past a wall or a rock from the tiles left open…" |
| A later landing is never off the floor or on a rock: it falls on one of the open tiles in its reach | RSP (51 of 52 draws whose reach crossed a wall landed on the floor, 20 of them with 19 or more of the 24 tiles closed; the other, in the arena's cut corner, sent nothing. 77 draws had a rock in reach and none landed on one, where 3.6 would have by chance) | same (policy 6) |
| No landing is drawn onto the tile the player stood on as the tick began. The first tile, which is not drawn, lands there all the same | RSP (0 of the 528 draws that had the player's tile among the 24, where an even draw would put 22 on it; taking the player's tile as the tick ended instead, 4 of 512; the first tile on the player's tile in 50 of 1,999 sprays) | "never draws the tile the player stood on…", "sprays around a player standing in its reach…" |
| A thrall's hit sprays it as any other | W-S; RSP | "is sprayed by a thrall hit too" |

### What the game draws

| Fact | Source | Test |
|---|---|---|
| The ground thrown up (3405, 3406 or 3407): every floor tile 2 to 15 tiles from his centre with a squared distance of at most 250, delayed its distance less 2 cycles. A Car Slam leaves out the rocks and the tiles they cover; a wave the rocks and the earthen shield's 3 by 3 | RSP (about 98 tiles in 100 per slam; policy 16) | "the Car Slam hits a player in the open…" |
| The camera shakes (random 5 on all three axes): 5 ticks for a burrow, 3 for a Car Slam, 1 for a wave and 3 for the last | RSP | same; "burrows with its spotanim…" |
| A volley's clips: the charge 12412 6 ticks before the first wave lands and its loop 12413 4 before; the slam 12414 with spotanim 3370 2 ticks before every wave, so on the tick the wave before it lands; his return to idle 12415 on the last wave's tick. None is sent as the volatile earth appears. 12412 is 60 cycles and holds its end (frame step 1), 12413 is 30 and 12414 60, each repeating whole, and 12415 is 30, played once; 12412 and 12414 carry their sounds on their frames, and the server sends none of its own for a wave | RSP-1164 (2 of 2 volleys, 6 of 6 waves; the ground, the hit and the shake 2 ticks after each slam clip); C | `doomAudit.test.ts` "charges 6 ticks before the first wave, loops from 4 before, slams 2 before each wave…" |
| Under the earthen shield the player is tinted white: a colour override of hue 0, saturation 0, lightness 106 and weight 112 for 30 cycles, sent on each of the shield's turns the player began under it, and cleared on its other turns. Nothing is sent on the tick the shield is added or the tick it is removed | RSP-1164 (white on 4 of 4 such turns, cleared on 20 of 20 others, 2 of them turns the player ended under it; 3 added and 3 removed ticks with none, one of them begun under it) | `doomSceneBuilder.test.ts`; `doomPhases.test.ts` "the shield's cover…" |
| His runs: clip 12417 and 3371 on every step tick; the explosion clip 12419 with 3373 the tick after his last step, 120 cycles late; the burrowed glow 3414 every tick; the rocks of a burrow (2529) 20 cycles late | RSP | "burrows with its spotanim…" |
| His eye: 3416, and 3415 60 cycles later | RSP (60 of 60) | "places the eye with its spawn graphic…" |
| The melee charge: clip 12408, the bar (81, 390 cycles) and his protection icon (frame 6) 2 ticks after the throw; from a tick later the loop 12409 and glow 3412 every tick; cancelled with 12410 | RSP (35 of 35 icons) | "charges with its clip, then its loop and glow…" |
| The charge loop 12409 is one tick long and loops itself (30 cycles, frame step 30), its reply mode 2, the default. The server sends it on every tick. That a clip sent again while it plays then plays on, and that a reply mode of 1 would start it over, is simulator playback policy. The charge clip 12408 is two ticks long and holds its last frame | C; RSP (the loop a tick after the last on 1,367 of 1,367 sendings); RuneLite at the RL commit (BSD-2-Clause) for what a reply mode is: opcode 11 (`cache/src/main/java/net/runelite/cache/definitions/loaders/SequenceLoader.java`), 2 by default (`cache/src/main/java/net/runelite/cache/definitions/SequenceDefinition.java`), and it governs restarting during playback (`runelite-api/src/main/java/net/runelite/api/Animation.java`) | "cues the charge loop on every tick of a charge…"; `NpcAnimationController.test.ts` "a looping attack clip sent again while it runs" |
| The shield: clip 12408 on the turn that starts it; the form change, the loop and glow and the bar (81, 510 cycles) 2 ticks later; a restart sends the bar again with 12410 | RSP | "shows the shield in its own colours…" |
| The beam: a head (3409, 0 to 25 cycles), three middles (3410, 1 to 26, 27 and 28) and an end (3411, 2 to 29), all at height 100; its impact 3413 on the player at height 50 | RSP | "fires the beam as its five projectiles…" |
| A Rock Throw: two launches (3384 or 3385) on the throw's tick, ending 180 and 270 cycles later, at a split point about halfway from his centre to the player; the splits (3386, 3387) at height 244, 6 and 9 ticks after the throw; the debris (3388 to 3395) from the split onto each marked tile (from height 500, landing in 60 cycles plus 3 a tile), a shadow (2380) on each and its impact graphic (3404) timed to the landing; the rock loc 3 ticks after its split; its three projectiles from three different debris tiles, never the solid rock's | RSP (55 of 55 styles in landing order; 15 of 15 sources; the split point: policy 17) | "shatters a rock up in the air…", "after a punish, his standard attack takes the style…" |
| A rock's debris: the solid rock's tile (the player's as it shatters) and tiles of the 9 by 9 around it, none further: a throw's first rock marks 22 to 26 tiles in open floor and its second 15 to 20, sharing 0 to 2 with the first | RSP (20 of 20 delve 8 splits within 4 tiles; 5 first rocks, 5 second; the count rises with the delve, 7 or 8 at delve 1; the rule behind it: policy 4) | "marks the solid rock's tile and 20 to 25 picks…" |
| Head bars: 20 (120 pixels) on his own and his burrowed form, 11 (the shield's, teal, 120 pixels) while shielded | RSP (556 of 559 bars on the shielded form, the rest at its change) | "shows the shield in its own colours…" |
| Protection icons (sprite sheet 440): frame 6 (magic and missiles) on him through the melee charge and on melee larvae, 7 (melee and missiles) on magic larvae, 8 (melee and magic) on ranged larvae | RSP | "wears the icon of its two prayers…" |
| "Delve level: 8" in red the tick after the landing, 4 ticks before he appears at the soonest (the run's first tick here, 3 before); the resist lines in purple; the delve's duration on a kill | RSP (117 of 182 delves 4 ticks before, the rest more) | `opens with "Delve level: 8" in red` |
| After his death a rock still in the air splits and its debris falls, graphics and sounds included, but no rock forms and none of its projectiles come | RSP (16 of 16 kills with a rock up) | "a rock thrown just before he dies…" |
| The volatile earth left standing at his death despawns (10800) on the kill's tick and is gone two ticks later | RSP (11 of 11) | "the volatile earth left standing despawns with him…" |
| The game's health overlay shows him alone ("Doom of Mokhaiotl (Level 8)"), whatever the player attacks; never a larva or the volatile earth | RSP (`hpbar_hud_npc` 14707, 14708 and 14709 only); recordings | `overlays.test.tsx` |

### What the game plays

| Fact | Source | Test |
|---|---|---|
| His being struck (10345, from his centre tile, range 9), once on each tick a block or damage splat lands on him, a larva's blast included; a splash shows none and is silent | RSP (3,075 of 3,076 ticks with one) | "the sound of his being struck…" |
| A debris impact (10297 on its tile, range 1, with the impact graphic's delay), a split (10331, range 10), a larva's blast (163 on the larva's tile, range 7) | RSP (one per graphic) | `doomAudioRules.test.ts` |
| To the player alone: the beam firing (10344) and striking (10295), a leak striking (5036), and the burrow's rumble (10303, 10301 45 cycles on and 10372 160 on) sent once for each batch of up to four falling rocks: four times at delve 8 | RSP (62 of 64, 64 of 64, 122 of 122; 7 of 7 delve 8 burrows) | same |
| To the player alone, each orb of his own as it starts to fly: 10341 for a ranged orb, 10375 for a magic one and 10367 for a melee one, 55 cycles on for a standard attack's orb and at once for a burrowed shot's. The orbs that leave a landed rock have none | RSP (215 of 215 standard orbs; 77 of 77 burrowed shots; 0 of 260 rock orbs) | `doomAudit.test.ts` "the sound of his orbs"; `doomAudioRules.test.ts` "sounds each of his orbs by its style…" |
| To the player alone, an orb's impact on the tick it lands, with no delay: 7026 for a ranged orb, 7023 for a magic one and 7025 for a melee one, the sounds of the Leviathan's orbs. An orb of his own attack or of his burrowed form has it only when it hurts. An orb from a landed rock has it on every landing, blocked or not. Neither the packets nor the cache has any other sound for an orb landing: the orb graphics carry no frame sounds, and the impact graphics 3381 to 3383 are never sent | RSP (280 sent: 266 on a tick an orb of that style landed, the other 14 in a Leviathan fight of the same session. His own orbs: 10 of 10 that left a damage splat, none of 152 a prayer blocked. Burrowed shots: 13 of 13, none of 51. Rock orbs: 242 of 242 landings with a splat, 164 of them blocks); C; W-S (the sound of its clip of the shield starting: nothing as a blocked orb lands); PT (the lead) | `doomAudit.test.ts` "the sound of his orbs' impacts"; `doomAudioRules.test.ts` "sounds an orb's impact by its style…" (policy 33) |
| His clips' and the nodes' own frame sounds play from the cache. The music (song 828) is not played: the simulator has no music | C; RSP | `frameSoundManifest.test.ts` |

## External comparison (recording)

The simulator's delve 8 was compared, tick by tick from T0, with BL-A, BL-B and BL-N1 to BL-N24. Compared
on each tick: every Doom attack and its style (Blert codes 51 to 53 standard, 55 and 56 Rock Throw, 57
charge, 58 beam, 59 run, 61 wave, 62 tongue), his form changes (14707, 14708, 14709) and the volatile
earth's appearance. Left out of the comparison, because the player's own hits drive them: his shield and
burrowed charge restarts, and Blert's slam events, which most third runs do not have. The analysis reads
the raw streams and stays out of the repository; only these results are kept.

- **free**: the simulator's own rolls (seed 1) and its own scripted player. The runs' rolls are unknown
  and are not invented, so the timelines part at the first roll that comes out differently.
- **aligned**: the four attack-choice rolls (a Rock Throw or not, the projectile's style, the rock's
  style, a charge or not) set to what the run did next; the scripted player is still the simulator's.
- **replay**: aligned, and the player is the run's: its tile on every tick, its attacks on the Doom on the
  ticks it made them (a melee weapon as the fixture's crystal halberd, anything else as its bow), the
  Doom's hitpoints as the run's on each tick until his first shield, the shield's health and restarts as
  the run's, and its break where the run's shield ran out (or, in the newer streams that keep no shield
  health, 5 ticks before the run's burrowed form). No click or roll is invented: each comes from the run.

First divergent tick, as ticks after T0 (the run's last tick in brackets):

| Stream | free | aligned | replay |
|---|---|---|---|
| BL-A (223) | 12 | 42 | none |
| BL-B (155) | 6 | 14 | none |
| BL-N1 (130) | 6 | 30 | none |
| BL-N2 (153) | 6 | 22 | none |
| BL-N3 (130) | 10 | 30 | none |
| BL-N4 (187) | 6 | 22 | 187, its last tick |
| BL-N5 (165) | 6 | 34 | none |
| BL-N6 (150) | 6 | 14 | none |
| BL-N7 (243) | 6 | 14 | none |
| BL-N8 (239) | 6 | 38 | none |
| BL-N9 (201) | 6 | 18 | none |
| BL-N10 (224) | 10 | 26 | none |
| BL-N11 (128) | 6 | 22 | 22: a Rock Throw that waited 16 ticks (open question 1) |
| BL-N12 (221) | 6 | 42 | none |
| BL-N13 (186) | 6 | 42 | 184, after the player died |
| BL-N14 (177) | 6 | 6 | 6: no attack with the player beside him (open question 2) |
| BL-N15 (211) | 6 | 22 | 206, after the player died |
| BL-N16 (59) | 10 | 46 | none |
| BL-N17 (46) | 6 | 18 | 42, after the player died |
| BL-N18 (96) | 6 | 14 | none |
| BL-N19 (167) | 6 | 34 | none |
| BL-N20 (190) | 6 | 42 | none |
| BL-N21 (118) | 6 | 18 | 18: a Rock Throw that waited 16 ticks (open question 1) |
| BL-N22 (26) | 6 | 22 | 22, after the player died |
| BL-N23 (185) | 6 | 34 | 183, after the player died |
| BL-N24 (172) | 6 | 14 | 171, after the player died |

- In replay, 16 of the 26 match every compared event to the run's end (406 events matched across all 26
  before their first divergence). Six more match until the run's player died: a dead player draws no more
  attacks, and the replayed one does. BL-N4 parts on its last tick. Three part on the two open questions.
- In free and aligned, the first divergence is the first roll that differs (free) or the first moment the
  scripted player and the run's differ: when it punished a melee charge, or how fast it brought him to
  75% (aligned).
- **What the comparison changed.** The first replay passes parted inside every run. Five simulator rules
  were wrong, each now fixed and pinned by a test that fails when it is undone (the mutation checks):
  1. His next attack after a punish counted from the hit's landing, a tick late; it counts from the swing.
  2. He took his burrowed form the tick after the shield ended. He now keeps his shielded form for 5 ticks
     after a break (7 after a fired beam), with the grace period, and the rocks stand the tick after.
  3. His eye read the player's tile a tick late; it is placed 3 ticks before the run.
  4. His runs stopped short of the cut corner tiles; they run to the edge of the square.
  5. Before a volley he attacked until a tick before the first wave and on the last wave's tick, and a Rock
     Throw was always forced on his second turn after the earth's cast. After a volley one was forced again.
     Each now follows the windows recorded above. His Rock Throw odds rose from one turn in three to the
     recorded ones.
