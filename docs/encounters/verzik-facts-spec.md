# Verzik Vitur — facts spec

Capture evidence for the Normal Mode simulator, which plays one to five players. The [recording backtest](#full-recording-backtest)
uses the 16 full team captures to verify shared rules with the same positions, windups and targets
as the game. [Teams](#teams) has what a party of two to five changes. The
[open questions](./verzik-open-questions.md) track the remaining uncertainties.

## Captures

The dataset contains 15 completed kills and one Phase 3 wipe (H). The recordings begin during
the Phase 1 → 2 transition and have continuous tick frames through completion or wipe. Party
size counts the recorder and the other players present at the start. A `:t` citation gives the
tick relative to that recording. Counts refer to the A–J baseline unless the text includes K–P.

| Alias | Recording | Tick range | Party | Outcome |
| --- | --- | --- | ---: | --- |
| A | `20261206-173933-Verzik-Vitur.jsonl` | 0–502 | 4 | Kill, completion t498 |
| B | `20261206-180327-Verzik-Vitur_1.jsonl` | 0–400 | 4 | Kill, completion t396 |
| C | `20261207-172737-Verzik-Vitur_2.jsonl` | 0–605 | 3 | Kill, completion t601. Two players die during Phase 3 |
| D | `20261207-175733-Verzik-Vitur_3.jsonl` | 0–745 | 3 | Kill, completion t741. One death each in Phases 2 and 3 |
| E | `20261207-183752-Verzik-Vitur_4.jsonl` | 0–537 | 4 | Kill, completion t533 |
| F | `20261207-191105-Verzik-Vitur_5.jsonl` | 0–567 | 4 | Kill, completion t563. One Phase 3 death |
| G | `20261207-193926-Verzik-Vitur_6.jsonl` | 0–437 | 4 | Kill, completion t433. Two Phase 3 deaths |
| H | `20261207-200534-Verzik-Vitur_7.jsonl` | 0–446 | 5 | Phase 3 wipe. The actor despawns at t442 |
| I | `20261207-202936-Verzik-Vitur_8.jsonl` | 0–426 | 5 | Kill, completion t422. One Phase 2 death |
| J | `20261207-205543-Verzik-Vitur_9.jsonl` | 0–379 | 4 | Kill, completion t375 |
| K | `20261213-113058-Verzik-Vitur_10.jsonl` | 0–304 | 4 | Kill, completion t300 |
| L | `20261213-120048-Verzik-Vitur_11.jsonl` | 0–286 | 4 | Kill, completion t282 |
| M | `20261213-122032-Verzik-Vitur_12.jsonl` | 0–312 | 4 | Kill, completion t308 |
| N | `20261213-124239-Verzik-Vitur_13.jsonl` | 0–575 | 3 | Kill, completion t571 |
| O | `20261213-130908-Verzik-Vitur_14.jsonl` | 0–310 | 5 | Kill, completion t306 |
| P | `20261213-132913-Verzik-Vitur_15.jsonl` | 0–295 | 5 | Kill, completion t291 |

Use the template map square `12611` (49, 67). Subtract (3136, 4288) from the template-world tile
coordinates in the capture. The instanced scene bases differ between runs. Player `tile` is the
true tile. NPC `tile` is the southwest footprint anchor. X increases east and Y increases north.
One game tick is 30 client cycles.

The Phase 2 solo comparisons also use eleven public Normal Mode replay exports from the
[Blert solo leaderboard](https://blert.io/leaderboards/tob/regular/1). S1–S11 refer to
these runs. Blert records player HP, positions, equipment changes and NPC spawns. The public exports
have attack labels and HP changes, while the full team captures include individual projectiles
and hitsplats used to verify the shared combat rules.
Blert's Phase 2 attack labels come from the projectile seen by the plugin and can appear on the
next attack slot during a longer flight. NPC HP is scaled from the plugin's own table.
[Blert plugin, MIT, aa1a94d6](https://github.com/blert-io/plugin/tree/aa1a94d624c4079e68379f56b57a67e1a2f0c8a1)

| Solo replays | Public recordings |
| --- | --- |
| S1–S3 | [S1](https://blert.io/raids/tob/76f6bcd5-ff8b-4284-9f23-0d11e78dcc8f/verzik) · [S2](https://blert.io/raids/tob/3eaa7011-d3ea-415c-94a0-2b7cb1501221/verzik) · [S3](https://blert.io/raids/tob/dfc0f656-d682-4ff1-8b97-c2b5b7f2fb2d/verzik) |
| S4–S6 | [S4](https://blert.io/raids/tob/9eccd577-0e8a-45d9-aeaf-9d11153fa9f1/verzik) · [S5](https://blert.io/raids/tob/b80a5d88-54bd-4bde-8b15-97783ec37d76/verzik) · [S6](https://blert.io/raids/tob/abca21af-a2d2-4908-ae1e-eb51272ffa01/verzik) |
| S7–S9 | [S7](https://blert.io/raids/tob/c813f619-e44a-4db5-bd01-8c20f35d953d/verzik) · [S8](https://blert.io/raids/tob/d0e4162d-7c14-4fcb-a17b-e5e88164f532/verzik) · [S9](https://blert.io/raids/tob/5478485e-c89e-45e8-b65a-0ffb014a09a2/verzik) |
| S10–S11 | [S10](https://blert.io/raids/tob/19008555-1c7c-4014-886c-f1c1f5f85eea/verzik) · [S11](https://blert.io/raids/tob/ab0b7508-f552-4db8-a784-3e4f148e5701/verzik) |

Eleven additional runs from the same leaderboard serve as a separate check.

| Solo replays | Public recordings |
| --- | --- |
| H1–H5 | [H1](https://blert.io/raids/tob/af3ca82d-3348-4284-867d-89a98db89c18/verzik) · [H2](https://blert.io/raids/tob/3d549d81-68dd-4109-8678-bb449d37cdeb/verzik) · [H3](https://blert.io/raids/tob/2463453c-17e5-4f3c-ba32-ce8ab14c72e1/verzik) · [H5](https://blert.io/raids/tob/350b5bed-299c-4a4a-ba40-450b92360459/verzik) |
| H7–H11 | [H7](https://blert.io/raids/tob/5adddde9-f55e-4ca6-9e26-f4d5b901a1cf/verzik) · [H8](https://blert.io/raids/tob/a3d88d37-47ed-488b-ae63-f8bed85eccd9/verzik) · [H10](https://blert.io/raids/tob/7f26def0-ef27-4014-9e1d-8fddc58c3bab/verzik) · [H11](https://blert.io/raids/tob/6c381364-372f-4939-9379-2a9563858217/verzik) |
| H12–H14 | [H12](https://blert.io/raids/tob/bd915acc-bd1c-4263-8b43-bceeea1e347b/verzik) · [H13](https://blert.io/raids/tob/23a41ffd-de86-49c9-b449-7f0d876f4653/verzik) · [H14](https://blert.io/raids/tob/6104228f-f28e-4bf3-974d-3cc9f5485422/verzik) |

The **Blert set** is a wider sample: Blert.io, 250 Normal Mode recordings reaching Verzik, 50 per
scale from solo to five players (40 completions and 10 wipes each), archived 2026-12-18. Its counts
use Blert's recorded actor tiles, attack labels, NPC spawns and HP changes, with no projectile or
explosion sequences. Runs are cited by their recording link and Blert tick, as in
[solo 73846f37](https://blert.io/raids/tob/73846f37-2aca-4c57-9458-4d75fe4615d7/verzik) t1166. The 50 Normal Mode runs per scale have 4, 24,
36, 43 and 32 distinct rosters for scales 1 to 5, so solo rates lean on a few players. A few
counts also use Blert's Hard Mode recordings (31, 50, 50, 50 and 50 runs for scales 1 to 5) and say
so; Hard Mode is corroboration only and is never pooled into Normal Mode rates. Blert's actor
position is the southwest tile of the footprint: 200/200 bat positions, 4,920/4,920 attack
coordinates and 238/238 melee windups fit that anchor.

## Cache assets

The tables below pair capture events with definitions decoded from Scim.GG's full pinned cache,
OpenRS2 `2772`, revision `242`. The production loaders resolved the model archives, animation frames
and bases, and frame-sound archives for the listed effects. `MapLoader` decoded the terrain and
locations in region `12611`.

The room's fight floor spans x18–46 and y15–34. In the template, x31 and x33 use floor
overlay 103 without an underlay. The captures show players crossing both strips. The simulator
includes those tiles in the connected floor while retaining the template's collision flags.

| Actor or form | NPC ID | Size | Body model | Idle / walk sequence |
| --- | ---: | ---: | ---: | --- |
| Phase 1 | 8370 | 5 | 35179 | 8107 / — |
| Phase 1 → 2 | 8371 | 5 | 35378 | 8112 / 8112 |
| Phase 2 | 8372 | 3 | 35378 | 8113 / 8113 |
| Phase 2 → 3 | 8373 | 7 | 35381 | 8120 / 8121 |
| Phase 3 | 8374 | 7 | 35381 | 8120 / 8121 |
| Death form | 8375 | 3 | 35379 | 8129 / 8129 |
| Web | 8376 | 1 | 21832 | — |
| Collapsing pillar / fading rubble | 8377 / 8378 | 5 | 35229 / 35230 | — |
| Supporting pillar / throne | 8379 / 8380 | 3 | 32999 / 35190 | — |
| Nylocas Ischyros / Toxobolos / Hagios | 8381 / 8382 / 8383 | 2 | 35183 / 35184 / 35182 | 8002 / 8003, 7993 / 7997, 7988 / 7987 |
| Nylocas Athanatos | 8384 | 3 | 35181 | 8076 / 8077 |
| Nylocas Matomenos | 8385 | 2 | 35402 | 8096 / 8095 |
| Tornado | 8386 | 1 | 35398 | 8100 / 8100 |

Before Phase 1, the full cache's NPC `8369` resolves to `14795` or `14796`. Both offer Talk-to.
`14796` also offers Quick-start. The recordings start later than this interaction. Each records at
least five pillar-collapse sequences (`8052` on `8377`) and the ensuing fading rubble (`8104` on
`8378`). L and N record all six collapses.

| Cue | NPC sequence | Projectile or graphic | Selected frame sounds |
| --- | --- | --- | --- |
| Phase 1 magic | 8109 | — | 3543, 3986 |
| Phase 2 urnbomb | 8114 | 1583 in flight, 1584 on landing (model 35390, sequence 8131) | 3987 |
| Phase 2 lightning | — | 1585 | — |
| Athanatos landing | 8079 on the new actor | 1586 in flight, 1589 on landing | Cache frame cues |
| Phase 2 bounce | 8116 | Player knockback sequence 1157 | 3997, 3968 |
| Phase 2 red pair | 8117 | NPC 8385 | 3543, 4013 |
| Nylocas healing transfer | 8097 on Matomenos absorption | 1587 | 3980, 3289, 3984 on 8097 |
| Athanatos poison transfer | 8078 after damage | 1590 poison aura on the Athanatos, 1588 transfer | 3980, 3289, 3984 on 8078 |
| Phase 2 blood spell | Shares 8114 | 1591 in flight, 1592 on the recipient | See 8114 |
| Phase 3 melee | 8123 | — | 3957, 3936 |
| Phase 3 magic | 8124 | 1594 in flight, 1581 on the recipient | 3543, 4004 |
| Phase 3 ranged | 8125 | 1593 | 3990 |
| Phase 3 web spin | 8127 | 1601, NPC 8376, floor LOC 32734 | 3973 once, then movement sounds |
| Phase 3 yellow pools | 8126 | 1595 pool, 1596 falling projectile, 1597 on a protected player, 140 on an unprotected player | 3991, 4000, 1418 on an unprotected landing |
| Phase 3 green ball | 8125 | 1598 in flight, 1599 on a pass, 1600 on the final recipient | 3990 on the cast, 1418 on a terminal hit |
| Phase 3 tornado contact | — | 1602 on the contacted player | 860 |

A dash marks an open mapping. Use the captures to label the attack
and classify its damage. For example, Gameval calls `8114` a magic animation, and the captures show
the ranged urnbomb released from that sequence. Capture audio tags `3987` at windup +3 client
cycles for all 438 uses of `8114` in A–J, matching frame 1 in the cache. The logger assigns it the
following game tick's label. All 59 uses of `8116` have `3997` and `3968`, logged on windup +1
and +2 ticks. Those IDs are on the animation frames.

The recordings also carry server area sounds separate from the animation cues. Delays below
are client cycles from the scheduled cast or impact, and positions are ground tiles.
The simulator emits ground impacts on the landing tick so the listener's position can change
between the cast and the impact.

| Event | Sound, delay and range | Capture coverage |
| --- | --- | --- |
| Phase 2 cast | 1514 at delay 0 and range 10 from the boss's center | All 438 uses of 8114 in A–J |
| Urnbomb landing | 1021 at delay 0 and range 4 on the marked tile | All 910 landings in A–J |
| Bounce | 1514 at delay 10 and 1021 at delay 25, both range 10, at the boss's center. 3201 at delay 0 and range 10 on the player's original tile when 1157 starts | All 77 bounces in A–P, including A:t20–21 |
| Lightning, purple and blood launches | 1715, 205 and 106 respectively, at delay 21 and range 7 from the boss's center | 54 lightning, 15 purple and 131 blood launches in A–J |
| Purple landing | 360 and 684 at delay 0 with ranges 10 and 7 on the marked tile | All 15 landings in A–J, including A:t37 |
| Matomenos summon | Area sound 684 at each spawn anchor, with range 7 and delays of 0 on the west and 10 on the east. The boss's 8117 clip plays frame sounds 3543 and 4013. | All 45 summons in A–P, including A:t152–154. The west spawn comes first; the east one needs a second living player |
| Lightning impact | 581 at delay 0 and range 7 on the recipient's pre-move tile | All 54 first impacts in A–J, including A:t42 and the four-cycle logging offset at B:t106 |
| Tornado contact | 860 at delay 0 and range 6 on the contact tile | All 20 contacts, including B:t358 |
| Athanatos heal | 167 at delay 0 and range 6 on the Athanatos's centre tile, the 1587 transfer's source | `verzik-normal.txt` t2306, a four-player Normal Mode packet log |
| Athanatos poison transfer | 1930 at delay 0 and range 6, and 3423 at delay 20 and range 8, on the Athanatos's centre tile | `verzik-normal.txt` t2310 and t2394 |
| Matomenos heal | 167 at delay 0 and range 10 on the Matomenos's southwest tile, the 1587 transfer's source | `verzik-normal.txt` t2495 |

The encounter declares the map square, NPC forms, summons, projectiles and animations in its
manifests. Frame-sound extraction includes the Phase 2 urn and the Phase 3 motion and attack
sounds. The ordinary cache trim follows those dependencies.
[Pinned cache](../../scripts/pinnedCache.ts) · [Root collection](../../scripts/cacheRoots.ts)

### Sound audit across A–P

The audit compared the recorded client-cycle timestamps with frame offsets from the pinned cache.
All 16 throne departures play 3235 and six flaps. All 82 captured pillar collapses play 3969
on the recorded frames. The 637 Phase 2 casts, 45 red windups and 16 death and transition
sequences match their cache cues. Both bounce roars occur ten cycles later than the raw
frames at every one of the 77 windups, so the sim delays the bounce animation by ten cycles.
All 1,355 cabbage landings and 22 purple landings in A–P match their tile sounds within five
client cycles. All 78 lightning, 22 purple and 184 blood casts in A–P have their release sound.
These A–P totals extend the A–J counts in the area sound table above.

All 19 P3 melees and 12 yellow charges match their cache sounds. All 129 magic and 149 range
animations, including green-ball casts using the range animation, match when cut off by death.
G:t422 and M:t299 lose the late magic cue at death. K:t291 loses the late range cue. The
20 web spins have 914 frame sounds before death, including one 3973 per spin. All 914 match,
and none of the 26 later cues from interrupted spins play. The tornado's moving ambience
uses sequence 8100, and contact adds 860. All 15 completed kills emit 4008. The recordings
have 4012 flaps on the death form and no 3948 cry. The reason the cache's first cry is absent
from the captures remains unresolved. The sim suppresses 3948 on the death form to match the
recordings; the cause is unknown. The Phase 1 samples begin during the throne departure.

Player attacks also play unpositioned hit sounds on Verzik and the Nylocas. Counting the first
combat hitsplat on each target per tick and each additional block exactly reproduces 752
Phase 2 sounds (4021), 543 Phase 3 sounds (4022), and 137 add sounds (4020). Only the
recorder hears the sound attributed to their own hit. A:t54 has two cues for a block, hit,
block sequence. A:t325 has one cue for three successful Scythe hits. The solo sim applies
the same ordering to the player's hits, including credited thrall hits. Lightning and green-ball
passes between teammates are part of the group fight.

The packet capture disagrees on that multi-hit case. Where one attack lands three positive hits,
the A–P client logs play a single 4021 or 4022 cue, as at A:t325 (16, 7 and 10).
tob-normal-mage-packet-data-1.txt instead sends one `synth_sound` packet per hit: three 4021 at
t2313 (18, 7 and 7) and three 4022 at t2554 (45, 21 and 9). All 21 such ticks in that Normal Mode
capture and all 60 in the Hard Mode captures do the same. The sim keeps the A–P client behavior
until a synchronized packet and client capture of the same hits settles it
([open questions](./verzik-open-questions.md)). The other area sound IDs, ranges and delays above
match the packet captures.

The ID labels also use RuneLite’s BSD-2-Clause Gameval lists at `53b7a5e`.
[NPCs](https://github.com/runelite/runelite/blob/53b7a5ec927c2afd2d2ae9c43b369a86a0de23a1/runelite-api/src/main/java/net/runelite/api/gameval/NpcID.java) · [Animations](https://github.com/runelite/runelite/blob/53b7a5ec927c2afd2d2ae9c43b369a86a0de23a1/runelite-api/src/main/java/net/runelite/api/gameval/AnimationID.java) · [Projectiles and graphics](https://github.com/runelite/runelite/blob/53b7a5ec927c2afd2d2ae9c43b369a86a0de23a1/runelite-api/src/main/java/net/runelite/api/gameval/SpotanimID.java) · [Sound effects](https://github.com/runelite/runelite/blob/53b7a5ec927c2afd2d2ae9c43b369a86a0de23a1/runelite-api/src/main/java/net/runelite/api/gameval/SoundEffectID.java)

## Normal Mode combat stats

The Wiki infobox values apply to the active Phase 2 and Phase 3 forms. Both are aggressive,
have 100% poison and venom resistance, and their attacks do not inflict poison. The attack
intervals are the listed base speeds. See the phase timing below for Phase 3 enrage.
[OSRS Wiki Verzik Vitur infoboxes](https://oldschool.runescape.wiki/w/Verzik_Vitur)

| Stat | Phase 2 (8372) | Phase 3 (8374) |
| --- | ---: | ---: |
| Combat level | 1,265 | 1,520 |
| Footprint | 3×3 | 7×7 |
| XP bonus | 30% | 57.5% |
| Full-scale HP | 3,500 | 3,500 |
| Attack / Strength / Defence | 400 / 400 / 200 | 400 / 400 / 150 |
| Magic / Ranged | 400 / 400 | 300 / 300 |
| Attack / Strength bonuses | 0 / 0 | +80 / +30 |
| Magic accuracy / damage bonuses | +80 / +80 | +80 / +5 |
| Ranged accuracy / strength bonuses | +80 / +80 | +80 / +5 |
| Stab / Slash / Crush defence bonuses | +100 / +60 / +100 | +70 / +30 / +70 |
| Magic defence bonus | +70 | +100 |
| Light / Standard / Heavy ranged defence bonuses | +250 / +250 / +250 | +230 / +230 / +230 |
| Elemental weakness | None | Fire, 50% |
| Base attack interval | 4 ticks | 7 ticks |
| Attack styles | Crush, magic, ranged | Crush, magic, ranged, typeless |
| Listed max hits | 47 with no style specified, 50 bounce, about 80 after standing underneath | 63 melee, 33 magic, 33 ranged |

In every phase, Verzik uses her Defence level and her magic defence bonus for her magic defence
roll. Defence drains cannot lower her level. A hit whose landed defence reduction she refuses (a
Dragon warhammer special, say) gives "Verzik Vitur absorbs the defence reduction!", and a hit with
no such reduction says nothing.
[ToB strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605). With the listed stats, the ordinary NPC roll formula
gives `(200 + 9) × (70 + 64) = 28,006` in Phase 2 and `(150 + 9) × (100 + 64) = 26,076` in
Phase 3. These are derived incoming-magic rolls. Outgoing magic accuracy still uses the Magic
level from each phase's stat block.
[Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Monster magic defence formula](https://oldschool.runescape.wiki/w/Magic#Monster_Magic_defence)

Normal Mode boss HP scales from the five-player base to 87.5% for four players and 75% for
three or fewer. The listed 3,500 therefore gives 2,625 HP at the three-player scale.
[Jagex team scaling update](https://secure.runescape.com/m=news/theatre-of-blood-changes--deadman-summer-finals?oldschool=1) · [Normal Mode scaling](https://oldschool.runescape.wiki/w/Theatre_of_Blood#Bosses)

The adds' infoboxes give their own stats. The Normal Mode Verzik Matomenos (8385) has Attack 1,
Strength 1, Defence 50, Magic 50 and Ranged 1, no bonuses and a 15% fire weakness. The Maiden
variant's levels of 100 do not apply; with Defence 50 its defence roll is `(50 + 9) × 64 = 3,776`.
It has 150 HP at raid scales up to three ([Scaling](#scaling)). The combat Nylocas (Ischyros 8381, Toxobolos 8382, Hagios 8383)
share a 15% fire weakness and 100% poison and venom resistance. Their infoboxes give 0 for
every level; here each is 1, the solo model's low-defence approximation, as the webs' are.
[Nylocas Matomenos](https://oldschool.runescape.wiki/w/Nylocas_Matomenos?oldid=15434131) · [Nylocas Ischyros](https://oldschool.runescape.wiki/w/Nylocas_Ischyros?oldid=15359977) · [Nylocas Toxobolos](https://oldschool.runescape.wiki/w/Nylocas_Toxobolos?oldid=15359978) · [Nylocas Hagios](https://oldschool.runescape.wiki/w/Nylocas_Hagios?oldid=15372974)

## Phase boundaries

| Event | A | B | C |
| --- | ---: | ---: | ---: |
| Phase 1 → 2 transition actor 8371 already present | 0 | 0 | 0 |
| Morph to Phase 2 actor 8372 at (31,25), size 3 | 13 | 13 | 13 |
| First Phase 2 attack | 16 | 16 | 16 |
| Phase 2 death sequence 8118 | 302 | 199 | 318 |
| Phase 2 → 3 transition spawns 8373 with 8119 | 304 | 201 | 320 |
| Phase 3 actor 8374 spawns at (29,23), size 7 | 308 | 205 | 324 |
| First Phase 3 attack sequence | 314 | 211 | 330 |
| Phase 3 death sequence 8128 | 488 | 386 | 593 |
| Death form 8375 | 492 | 390 | 595 |
| Death form disappears and the completion message appears | 498 | 396 | 601 |

The 8371 morph preserves the observed NPC index. The Phase 2 → 3 handoff uses two new NPC
indices. In all ten runs, the first Phase 2 attack is at t16, three ticks after the morph. The
Blert set's solo and duo openings agree in all 50 of each: active at +13 and the first boss attack
at +16. The players' own first attack is a choice, not boss timing: +14 in 46 of 50 solo openings
(the others at +15, +16, +16 and +18) and all 50 duo openings.
D:t16 is a bounce with 8116. The other nine open with 8114. The Phase 2 death sequence precedes
the transition actor by two ticks, the transition actor lasts four ticks, and the first Phase 3
attack is six ticks after the active actor spawns. In 12 of 16 group runs the recorder starts a
Scythe swing one tick after Phase 2 becomes active. The recordings leave the earliest legal
attack on the Phase 3 morph open.

In A–P, Verzik speaks overhead one tick into the throne departure on NPC 8371, and again
on the tick the active Phase 3 form 8374 spawns. The Phase 2 setup also displays the opening
line above 8371 on the opening frame. The initial load uses the configured countdown.
On a restart, the throne departure itself serves as the Phase 2 lead-in. The practice starts and
jumps that skip this progression are simulator checkpoints, described under
[Simulator checkpoints](#simulator-checkpoints).

The 5×5 transition form starts at southwest tile (30,35), with its center on the throne. It
uses pose `8112` throughout the flight due south. Its southwest Y from +0 through +12 is 35, 34, 33,
31, 30, 29, 28, 27, 26, 25, 24, 24, 24, with the active form at +13. In
tob-normal-mage-packet-data-1.txt it appears at t2282, teleports to Y34 at t2283 with the dialogue,
to Y33 at t2284 and two tiles to Y31 at t2285 as the throne disappears, then walks one tile a tick to
Y24 at t2292 and morphs at t2295. All 248 Normal Mode transitions in the Blert set and 224 complete
Hard Mode ones follow the same table, e.g. [f1717d11](https://blert.io/raids/tob/f1717d11-75eb-4819-873e-e5bc52d90d25/verzik) t457–469. The sim
draws the teleports as steps, the +3 one as two tiles in a tick, because it has no NPC teleport
presentation. In A–P it keeps that pose through t12, after
its last true-tile step. The sim runs the same clip continuously until the form changes at t13.
At +3 the throne actor leaves and A records varbit 6400 switching to 1. Cache LOC `32736`
resolves to throne `32686` in that state. It uses the same model `35190` at bridge level 1,
anchored at (30,36). The bridge at (32,37) is 96 height units above the arena floor in cache
2772. In L and N, all six pillars start `8052` at tick 0,
change to rubble with `8104` at +4, and disappear at +6. A, I and O show rubble at +5 and
removal at +7. The sim plays the six-pillar sequence from L and N and opens the player at
(35,26), two tiles east of the Phase 2 footprint. All six standing is a constructed entry state:
Blert's Normal Mode solo transitions start with five pillars 40 times, four 9 times and three once,
and duo ones with five 38 times and six 12 times.

## Phase 1

The published fight starts with Verzik's dialogue. Dawnbringer and its Pulsate special are the
intended way through her shield. Other weapons have reduced accuracy and a cap on each individual
hit, 3 for ranged or magic and 10 for melee. Rolls above those caps are rerolled into the allowed
range. The existing [Dawnbringer research](../research/dawnbringer.md) covers the weapon's own rolls
and visuals. [Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Per-hit damage caps](https://oldschool.runescape.wiki/w/Maximum_damage_cap#Verzik_Vitur)

Pillars provide cover from the magic attack. The published Normal Mode maximum without cover is
137, reduced to 68 under Protect from Magic. Both cases prevent tick-eating. Pillar collapse can
deal up to 70 to nearby players in Normal Mode and 50 in Entry Mode. The captures show the collapse
animations during the transition. Phase 1 attack windup, cover checks and pre-transition collapse
damage need an earlier recording. [Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics)

## Phase 2

### Opening step-back cycle

The checkpoint starts two tiles east of Verzik, outside her knockback range. In F:t13–30,
the recorder prays Protect from Missiles, swings at t14 from (30,25), and steps west to (29,25)
at t15. Verzik marks the west tile at t16. The player returns at t17, then steps out at t19,
t23 and t27 and clicks back in on the next tick. The four recorded cabbages miss on arrival.
The same inputs in the sim give the recorded Scythe swings at t14, t20, t25 and t30. With an
abyssal tentacle, the test swings at t14, t18, t22, t26 and t30. The boss checks the pre-move
tile on each four-tick windup, independently of the weapon cooldown.
[Phase 2 strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

At Phase 2's active morph, the 16 group recorders have 15–50% special attack energy. The
Phase 2 checkpoint starts a new player with 100%. From that checkpoint, the same player's
special attack energy and regeneration carry through the Phase 3 transition.

### Phase 2 Boak lessons

There is one lesson a side: [West](../../src/training/content/verzik/p2-boak-west.tech.ts) and
[East](../../src/training/content/verzik/p2-boak-east.tech.ts).

**Why players use it.** Boak pops the Phase 2 crabs without much damage taken and
[keeps hits on Verzik going](https://www.youtube.com/watch?v=O0bt6tMRRMA&t=13s) meanwhile. It needs
[the whole team](https://www.youtube.com/watch?v=O0bt6tMRRMA&t=26s). The Wiki says it loses
["minimal if no ticks"](https://oldschool.runescape.wiki/w/Guide:Advanced_Theatre_of_Blood), so the lessons do not promise that every swing lands.

**What the guides teach.** [Jukkii's guide](https://www.youtube.com/watch?v=JuaAT1E3QrY) gives one
pattern a side, run in full [whatever spawns](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=36s) and
[whatever the attack cooldown](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=63s).

- The walk: step out the tick before she attacks and click her as she attacks,
  ["out on three, in on four"](https://www.youtube.com/watch?v=kwxg5dkVSFM&t=230s).
- [West](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=80s): tile 1 in place of the next step back,
  Verzik, wait a tick, tiles 2, 3 and 4, Verzik, wait a tick, tile 5, wait a tick, Verzik, wait a tick,
  tile 2, Verzik.
- [East](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=144s): tile 1 in place of the next step back,
  Verzik, then on the next step back tiles 2 and 3 and Verzik, wait a tick, tile 4, tile 2.
- West pops north and [East pops south](https://www.youtube.com/watch?v=kwxg5dkVSFM&t=309s).

[Sani's guide](https://www.youtube.com/watch?v=O0bt6tMRRMA&t=47s) starts the pattern on the same tick
and has its own tile numbers and ending. For West it gives the count the lesson uses:
[tile 2 on tick 2, tile 3 on tick 3 and tile 4 on tick 4](https://www.youtube.com/watch?v=O0bt6tMRRMA&t=437s). S2L slows
West down as [tile 1, Verzik, a tick's wait and then tile 2 on tick 2](https://www.youtube.com/watch?v=kwxg5dkVSFM&t=704s).

**What the sim shows.** With the purple throw on tick 0, the clicks land on these ticks. The tiles are
the ones in the supplied Boak packs (region 12611).

| Side | Clicks |
| --- | --- |
| West | 1 on +3, Verzik +4, 2 on +6, 3 on +7, 4 on +8, Verzik +9, 5 on +11, Verzik +13, 2 on +15, Verzik +16 |
| East | 1 on +3, Verzik +4, 2 on +7, 3 on +8, Verzik +9, 4 on +11, 2 on +12 (reached on +13), Verzik +14 |

In 13 throws across 11 team recordings a west player stays on (30,27) through +2, reaches tile 1 (31,29)
on +3, then tile 2 (29,26) on +6 and tile 3 (28,27) on +7. See A:t28–35, B:t28–35, E:t20–27 and
t104–111, G:t16–23 and t112–119, I:t20–27, K:t20–27, L:t32–39, M:t24–31, N:t40–47 and t124–131, and
O:t20–27. In N the two west players are back beside her at +4, as taught, and in A the player waits
until +5. In N the north Nylocas starts moving at +4, explodes at (31,29) on +8 and hits both west
players for 7 as they return to tile 4 (30,29). Jukkii's
[west run](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=122s) shows a 7 as well.

The [room test](../../src/training/content/verzik/__tests__/boak.test.ts) plays both patterns on the
pinned room floor against every [solo and team wave layout](#combat-nylocas-in-a-team), with the throw
on her third, fourth and fifth attack. No bounce, throw or close blast reaches the player. The outermost
ring of a blast does, for 7, and so can solo lightning.

**What it costs.** A Scythe swings every five ticks and she attacks every four, so the two drift apart. The
plain walk already loses about one tick in 16. The guides say to run the route
[whatever the attack cooldown](https://www.youtube.com/watch?v=JuaAT1E3QrY&t=63s), so a swing that is not
ready on a click at her comes late. The attack that throws purple sets the phase, whatever the wave. These
are the Scythe swings from the last one before tile 1, with the throw on tick 0:

| Purple on attack | West | East |
| --- | --- | --- |
| 3 | +2, +9, +14: 2 ticks lost | +2, +9, +14: 2 lost |
| 4 | -2, +4, +9, +14: 1 lost | -2, +4, +9, +14: 1 lost |
| 5 | 0, +5, +10, +16: 1 lost | 0, +5, +10: none lost by its last click, on +14 |

Players lose the same ones. In the [Blert set](#captures), 216 Normal Mode runs by 70 players hit the tiles
exactly through tile 4 west or tile 3 east. 194 of them attacked at least a tick late by the end of the route, most by one to
three. Of the 22 that did not, 19 fitted in a blowpipe attack, usually on the Athanatos while stepped out.

So the topic text says it usually costs a tick or two.

**Which tiles count.** The lessons mark the numbered tiles and take any other that does the same: played on
the pinned floor on every wave, layout and throw above, the same crabs pop and no more damage is taken.

| Step | Also counts | Why the rest do not |
| --- | --- | --- |
| West 1 / East 1 | (29,29), (30,29) / (36,26) | A crab explodes within two tiles |
| West 2 / East 2 | (30,26) / none | The same |
| West 3 | none | An extra 7, or tile 4 is out of reach |
| West 4 / East 3 | (29,29), (30,28) / (35,23) | The next tile is out of reach, or a crab explodes within two tiles. Standing beside her on (30,27) for west 4 is one of these |
| West 5 | On the tick after the wait: (29,29), (28,29), (28,30), (28,31), (27,31) and (27,24) to (27,27) | Cut short, a crab explodes beside the player for 24 or 40 in the bigger waves |
| East 4 | (32,23), (33,23) | Cut short, a south crab is still alive at the end in 24 of the 33 cases |
| Last step out | Any tile clear of her bounce, close enough to click her next, and three tiles from the crab exploding then | West only has tile 2 left in the full wave. East has nine on its own side |

Each step is judged on the last tick before the next click takes effect. For West 5 that is the tick after the
wait, since a longer run may still be on its way before then. From (28,29) and the (27,y) tiles one crab of some
four-crab waves pops a tick later. A click made a tick late is still beside her on that tick, and fails.

In the Blert set players agree on the first tiles and spread out over the last ones, and many cut tile 5 west
or tile 4 east short. Out of the walk, any tile counts that clears her bounce and leaves the next click on her and tile 1 in
reach, but not one right beside where the player stands after tile 1: purple comes down six ticks later where they
stepped out, and catches them there. Any of the walk's throws could be the purple one.

**Practice choices.** The lessons are solo, so every Nylocas follows the player and nobody pops the
other half. The raid scale stays at one player. The lesson judges each step of the route on its tick,
the bounce, her throws and a close blast. Swings are not judged. A glancing blast and lightning
do not count as a miss. The practice seeds `openingNylocas`, `openingLayout` and `openingPurpleTurn` pick
the first wave and the attack that throws it. Every example and attempt has five Nylocas, on her fourth or
fifth attack. The full wave shows the most of what the route is for, and the clicks are the same for a smaller
one. On the third attack the route costs a second tick, so the lessons do not open there. Afterward the
normal purple rolls resume.

The lessons on her attacks share one clock: the tick her attack starts is 1, and a number is the tick to
click on. The click takes effect a tick later. The player's Tick Counter shows that number
(`Tech.count`), restarted by the fight's own events: her throw or bounce animation here, and the start of her
basic attack in Phase 3. The room tests compare it with every click of every example. On that clock the walk is out on 3 and Verzik on 4, and the
purple throw is 1 as well, so tile 1 is a click on 3. East next leaves on 3 again, with tiles 2 and 3 on 3 and 4. West leaves on 2, with
tiles 2, 3 and 4 on 2, 3 and 4. The room test holds the lesson text to those numbers on every wave, layout
and throw. Tiles are numbers as well, so the Boak text says "tick" with each count. The lesson
text does not say which crabs pop or that all are gone at the end: a lone crab spawns north whichever side
the player is on, and with five some are still alive when the East pattern ends.

### Cabbages

Raiders call the ranged urnbombs cabbages. Verzik's floor dip and throw animation `8114` starts
the projectile toward the player's pre-movement tile. The knockback slam uses `8116` on a separate
turn, and in 15 of 16 group recordings a cabbage goes out before the first knockback. Normal
attack slots are four ticks apart. At the usual close range, a cabbage lands two ticks after
windup and a pre-move can already leave the marked tile on the windup tick. The reds subphase
retains cabbages and lightning alongside the blood spell.

Phase 2's two prayable attacks check prayer at different times. Protect from Missiles against a
cabbage counts if it is on by the landing tick, so a player can turn it on after the throw: O:t16–18
and P:t16–18 switch from Magic to Missiles in flight and take 16 and 24. Protect from Magic against the blood spell must already be on at the
windup, before the projectile leaves at +21 cycles. M:t172 and E:t240 drain Prayer on the windup
tick, and in J:t172–175 a player who turns Magic on in flight takes 38 ([Blood spell](#blood-spell)).
The sim reads the overhead once per attack, after that tick's inputs: on the landing tick for a
cabbage, and on the windup tick for blood. That windup read decides the damage, the drain and the
heal, and a prayer change after it has no effect. [Phase 2 and Phase 2.5 strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

| Mechanic | Observation | Evidence |
| --- | --- | --- |
| Attack slots | The 528 observed 8114, 8116 and 8117 cues all fall on the four-tick grid starting at t16, as do the Blert set's Phase 2 attacks. Of 518 gaps, 466 are four ticks, 21 are eight and 31 are twelve. | A–J |
| Urnbomb target lock | All 910 projectile 1583 destinations in A–J match a party member’s tile at the start of the windup tick. The projectile event is logged on windup +1, so that position comes from the snapshot two ticks before the projectile event. | 238 volleys. Matching destination tiles with their multiplicity gives 910 at windup −1 and 264 at windup |
| Urnbomb facing | In all 238 urn volleys, the commanded heading matches the bearing from the boss center to a party member’s pre-move tile. Two casts face a player on a tile the new volley does not mark. | A:t16 turns toward (28,29), heading 721, as that player moves to (30,27) |
| Urnbomb destination reuse | All 353 volleys mark distinct tiles. The three occupied tiles with an earlier urn landing on the windup tick are all skipped. Four tiles are reused one tick after landing and 372 two ticks after. Two players on the same unmarked tile draw one urn. | Same-tick exclusions at B:t44/48 and I:t28/32. One-tick reuse at C:t28/32, H:t52/56, K:t56/60 and N:t56/60. Shared mark at G:t156 |
| Urnbomb landing | Each volley has one shared arrival tick. From windup, 208 volleys land at +2, 18 at +3, 11 at +4 and one at +5. All 910 projectiles in A–J have a matching 1584 graphic on the scheduled landing tick. | A:t16, A:t24, B:t44 and C:t72 are examples of the four delays |
| Urnbomb occupancy | All 59 pre-move exposures on a marked tile at landing coincide with a splat, including 35 where the player leaves the tile. Of 20 entries onto a marked tile on the landing tick, 19 have no splat. The remaining entry coincides with Nylocas impact graphic 1589. | A:t18 moves from (35,25) to (34,25) and takes 22. G:t22 moves onto the mark and takes 9 on the Nylocas impact tick. B:t34's off-mark splat also coincides with 1589 |
| Urnbomb protection | With the same overhead held in both frames around landing, the isolated on-mark hits are 15–25 under Protect from Missiles (40 samples), 31–43 under Protect from Magic (12) and 37 with no overhead (one). Exclude landings that coincide with a recorded add or lightning arrival, another impact graphic or multiple splats on the exposed player. | A–J. No sampled exposure switches overhead on the landing tick |
| Bounce | All 59 uses of 8116 have exactly one player react with sequence 1157 at +1. The player is on a side of the footprint in 58 samples and diagonally adjacent in one, both before and after movement on the windup tick. Splat values on the reaction tick range from 0 to 40. None of the 59 were under the footprint or using Protect from Melee at windup. A further 24 urn volleys have at least one adjacent or underneath player at windup. | E:t161 shows 40 after a side bounce. I:t124/125 knocks a player from (34,28) to (37,31) and shows 35 |
| Red Nylocas | Sequence 8117 and two 8385 spawns occur on the same tick, with southwest anchors at (27,26) and (35,26). The next recorded action is +12. Later pairs spawn +44 after the preceding pair. | 31 pairs across A–J |

The first red pairs appear with prior health bar readings of 37–42/120. This fits the published
35% transition. The displayed bar leaves the exact HP comparison open.
[Published Phase 2 mechanics](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

For every volley, the delay fits `floor(2 * distance / 3)` ticks, where `distance` is the
Chebyshev distance from the boss center to the pre-move tile she faces. Distances 3–8 occur in
192, 16, 18, 10, 1 and 1 volleys respectively. The rule fits A–C (80 volleys) and the seven
later recordings (158). A:t24 and t136 have the same destination set and both follow a bounce.
Verzik faces (37,22) at t24 and (29,25) at t136, giving distances 5 and 3 and delays +3 and
+2. These samples establish the observed relationship and leave the choice of which party
member to face open.

Solo urns use the same distance formula. H13:t414–421 starts an urn turn 11 tiles from
Verzik, leaves the marked tile at +5 and takes no damage. A five-tick cap produces an extra
hit at t419 because the impact check precedes the step. Extending the measured distance
rule to +7 removes that extra hit. The solo export supports a longer flight through its
tiles and HP changes. It omits the projectile arrival cycle at that distance.

The Wiki's strategy guide lists an unprotected urnbomb maximum of 44 and a protected maximum of
22. The Phase 2 infobox lists 47 without a style. Halving 47 would still give at most 24, even
with upward rounding. B:t62 and G:t74 each show the recorder taking a single 25 with Protect
from Missiles held from windup through impact. Both are stationary on a marked tile at landing,
with no concurrent recorded add or lightning impact. The urnbomb cap and prayer formula remain
open.
[Published protection timing](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Published protected maximum](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

N:t18 takes 48 on the marked tile with Protect from Magic held. O:t16–18 and P:t16–18
switch from Magic to Missiles between the windup and landing and take 16 and 24 respectively.
These support checking protection after windup. No one switches on the landing tick in these
cases.

The strategy guide gives 45 for an adjacent bounce and 82 for the underneath stomp. It reports a
crush defence roll for the bounce and no reduction from Protect from Melee for either attack. The
sim uses the guide's guaranteed accuracy for the underneath stomp. The infobox gives 50 and
about 80 respectively. The adjacent bounces in A–P reach 40. N:t132–133 shows an underneath
stomp that hits 53 through Protect from Missiles and knocks the recorder five tiles east from
(33,26) to (38,26). Verzik speaks overhead on the stomp windup in N:t132. The adjacent
bounce plays without this line. The captures still have no Protect from Melee sample.
In the Blert set's solo runs, 21 of 25 bounce reactions cost no net HP (20 of them at Defence 118)
and the others lost 1, 2, 17 and 22, which supports the crush accuracy roll. All 25 bounces had the
selected player in range, and none of 5,103 turns with that player clear bounced.
[Wiki guide](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

A player on her exact center tile (32,26) has no outward bearing. All five Normal Mode center
stomps in the Blert set send the player south to (32,21):
[duo 8e07d4af](https://blert.io/raids/tob/8e07d4af-3aae-40d4-83d3-c11b06fbcaa2/verzik) t457 and t477,
[trio f670a559](https://blert.io/raids/tob/f670a559-c4d3-459c-8af1-aefc9841438f/verzik) t124 and
[five d54f4307](https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik) t287 and t299. The sim uses OSRS bearing 0 (south)
for that tile, whatever her facing.

The bounce changes the true tile when player sequence 1157 begins. In all 26 recorder samples,
the displayed model is still at its previous position on that tick. It reaches the new tile by
the next snapshot in 17 samples and has covered 78–98% of the distance in the other nine. The
animation is 114 client cycles in cache 2772 and remains active for four observed tick snapshots
in 58 of 59 cases. The simulator draws a one-tick slide with that sequence, facing the side the
player exits. The one-tick interpolation approximates the observed sub-tick motion. Rounding the
outward bearing from (32,26) up to the next 256-angle octant gives the correct three-tile
destination in all 76 adjacent cases in A–P. N:t133 uses the same direction rule with a five-tile
slide from underneath. A:t21 slides southeast from (34,25), and E:t45 slides due west
from (30,25). A:t61/63 shows food taking effect during the bounce animation, and E:t165/167
shows an overhead changing at the same offset. H:t101/106 shows an attack against a red
Nylocas five ticks after the bounce, later than the earliest possible. In the Blert set, 17
victims (nine Normal solo, two duo, three larger Normal and three Hard Mode) resume attacking four
ticks after their reaction, at windup +5, and none earlier:
[solo ff196fc1](https://blert.io/raids/tob/ff196fc1-fefe-4c13-8656-67d28890e2e2/verzik) winds up at t470, reacts at t471 (to (31,31)) and attacks at t475, as do
[c3f82b4a](https://blert.io/raids/tob/c3f82b4a-ef76-4d01-91c8-a7bd0aa667dd/verzik) t622/623/627, [815568fb](https://blert.io/raids/tob/815568fb-1221-4408-9c6e-0675d146713c/verzik) t835/836/840 (on a Matomenos),
[23ca8f55](https://blert.io/raids/tob/23ca8f55-b36f-4cb1-b842-c49e1bd8fe63/verzik) t713/714/718 and [671ffadd](https://blert.io/raids/tob/671ffadd-a155-47a5-8975-78e43fcba2c4/verzik) t638/639/643. All 25 solo victims
first move at windup +7 or later, and in A:t21–27 walk clicks on +5 leave the player on the
marked tile through the cabbage hit. The simulator allows supplies and prayer changes during
recovery, attacks in reach from reaction +4 (windup +5) and the first movement step at reaction
+6 (windup +7).
The movement lock starts on the windup. A:t20 and E:t44 show walk clicks before that
tick's snapshot with the player still on the original tile. All 59 selected players
hold their tile through the windup, and 19 of the recorder's 26 windups show a walk or
attack click during that tick.

After 27 bounces in A–P, Verzik aimed a cabbage at the bounced player's landing tile on her
next attack slot. In 26 cases the player stayed on the mark through the impact check and took
damage. D:t49–56 shows the
exception. The four-tick cabbage flight lets the player move at knockback +6 and dodge the
cabbage at +7. In the solo replays, S9:t419–425 and H5:t353–359 take cabbage damage on +6
as they start moving. In H8:t595–601, the next turn spawns a red Nylocas and the player recovers
without a cabbage. The sim checks the usual marked tile at impact for every cabbage.

Across A–P, all 77 bounces select a player within one tile of the footprint before movement,
including the underneath stomp in N:t132. All 637 projectile windups face from at least two
tiles away. Other party members can be closer during a projectile windup, as in C:t36 and
H:t88. The pre-movement range check fits the selected target. The group target selection
itself remains unknown.

Across 2,249 eligible attack slots in the 22 solo traces, the same range check
matches all three recorded bounces and all 2,246 turns without a bounce.

Jagex announced one red Nylocas and a lightning cap when one Normal Mode player remains. All
58 Matomenos in S1–S11 spawn alone at (27,26). The strategy guide separately reports that the
cap fails for the last survivor of a team. In S1–S11, 105 positive HP changes on predicted
lightning arrivals range from 10 to 14 in ordinary boots. Twenty other arrivals have no
net loss or coincide with HP recovery. At S3:t345, HP drops by nine on the established
one-HP recovery tick, yielding ten damage. The measured distances span 3–11 tiles.
The sim uses 10–14 for ordinary boots. It applies the item page's 40% reduction to
the solo roll and rounds down to 6–8 in insulated boots. The public solo replays
use ordinary boots, so the item effect and rounding remain unmeasured at solo scale.
[Jagex's May 2024 update](https://secure.runescape.com/m=news/minigame-tweaks-skilling-adjustments--more?oldschool=1) · [Solo footage, 7:27](https://www.youtube.com/watch?v=hVds9i_o46g&t=447s) · [Insulated boots](https://oldschool.runescape.wiki/w/Insulated_boots)

A pre-cap solo clip shows the player at 2 HP as the bolt reaches them, followed by one
eaten purple sweet, a 2 splat and 1 HP remaining. The model caps the bolt using the
previous tick's HP so a landing-tick eat can preserve its heal. The footage establishes
the late eat and leaves the earliest successful eat in the current fight open.
[Solo Normal Mode, 1:32:53](https://www.youtube.com/watch?v=DfWGqABnUmQ&t=5573s) · [Tick eating](https://oldschool.runescape.wiki/w/Tick_eating)

### Lightning and Nylocas

| Mechanic | Observation | Evidence |
| --- | --- | --- |
| Lightning cadence | All 78 lightning casts in A–P follow four urn volleys since the previous lightning or start of the phase. Bounces, summons and blood casts leave the count alone. Blood can delay a due bolt. In four solo sequences, the next lightning impact fits counting an urn turn even when the mark is already occupied by an earlier projectile. | A:t176 follows four urns, a red summon, a bounce and two blood spells. S1:t463–482, S3:t479–493, S7:t371–383 and S11:t378–392 have repeated marks |
| Lightning launch | All 54 first legs of projectile 1585 launch from Verzik's center at +21 client cycles from an 8114 windup. The captures have 38 chains of two legs and 16 of three. The first legs fit the urnbomb arrival formula, and all 70 continuation legs fly for at least one tick with the same distance formula measured from their launch tile. First-leg hits are 3–7 in the team recordings. | A–J. D:t142 is a terminal player hit of 45 |
| Lightning absorption | 53 chains end with a tile-directed leg into the 3×3 footprint. Several coincide with an isolated damage splat in the published 15–20 range. | A:t40–43 ends at (31,25) and Verzik takes 17 at t43. D:t136–142 instead ends at a player |
| Common Nylocas and purple projectile | Across 22 group casts, the common Nylocas spawn on windup. Summons range from one up to the number of players present in that capture, with a maximum of five. In all 36 S1–S11 casts, one spawns at (31,32). Projectile 1586 marks the pre-movement tile. The Athanatos centers on that tile on arrival after three times the urnbomb delay. The formula fits all 36 S1–S11 flights, extending the observed range to ten tiles. | A:t28–37 is a +9 flight. S11:t586–604 is +18. G:t112–118 has a 55 splat on the marked tile |
| Purple cast windows | All 55 repeat summons across A–P and the 22 solo replays follow at least 20 intervening offensive turns, including lightning and bounces. S1's first purple follows ten regular turns. A summon can occur on an eligible ranged attack slot, including the phase's opening attack. | C:t52–136 and S11:t418–502 show the minimum. The twenty turns in S11 include the missed urn mark at t498. S1:t291–331 shows the long opener. In the Blert set all 247 repeats, solo 119/119 and duo 48/48, come at least 84 ticks (20 intervening turns) after the previous cast |
| Athanatos poison transfer | In all 22 cases in A–P, graphic 1590 appears on the Athanatos at height 64. Verzik takes the poison transfer on the first attack slot strictly after the aura, including when the slot is a bounce or lightning. Projectile 1588 starts within five client cycles of the poison splat. The A–P splats range from 68 to 75; the Blert set's 110 inferred solo transfers spread over 65–75 (65 to 75 in turn: 12, 12, 13, 10, 7, 6, 11, 7, 12, 12 and 8), 37 of them below 68, as in [67ecdab6](https://blert.io/raids/tob/67ecdab6-1b6e-4d53-8985-58273a0e801a/verzik) t603 (818 to 753) and [cdd299a4](https://blert.io/raids/tob/cdd299a4-019d-49ed-884b-05c4e844eb0c/verzik) t363 (2,346 to 2,280). The packet captures show 65 (tob-hmt-5-packet-data-1(no-maiden).txt t7060) and 67 (tob-hmt-5-packet-data-3.txt t11377) in Hard Mode, and 74 (t2310) and 70 (t2394) in tob-normal-mage-packet-data-1.txt. The sim rolls 65–75, an empirical estimate rather than proven endpoints. Sequence 8078 starts at +1 in 20 cases where the Athanatos has a higher NPC index than Verzik, and +2 in both cases where it has a lower index. Removal follows the sequence by two ticks in all 22. | K:t43–47 transfers on a bounce. M:t38–43 shows a blowpipe launch with the aura, a normal splat two ticks later and the transfer on that same attack slot. N:t75–80 and t148–156 distinguish the NPC order |
| Add spawn clips | Athanatos starts 8079 on landing. Its spawn packet faces the nearest octant toward Verzik in the 20 later-index cases, and it settles on her exact center one tick later. The two earlier-index cases spawn facing south and settle after two ticks. Matomenos starts 8098 on spawn. Both clips clear after two ticks. | A:t37–38, B:t34–36, N:t46–48 and A:t152–154 |
| Athanatos healing | All 91 projectiles 1587 with slope 2 in A–P coincide with a Verzik attack slot and a heal. There are 33 heals of 9, 32 of 10, and 26 of 11. The first eligible slot is at least two ticks after landing. Red summons and their recovery pause these heals. A poison transfer suppresses the heal on that tick. | A:t37–48 and t152–164. B:t34–44 shows two heals and then a poison transfer on the next attack slot |
| Red absorption | A surviving Matomenos sends 1587 from the center of its southwest tile, with slope 8 and a 30-cycle flight. Verzik heals on launch. In A–P, all 34 adds with an NPC index above Verzik's transfer at +40. All 14 with a lower index transfer at +41. The solo sim registers its add after Verzik and transfers at +40. The add starts 8097 on the later of the launch tick and three ticks after its last step, then disappears two ticks after the animation starts, so removal comes at max(transfer, last step + 3) + 2. In the Blert set's 188 positive-HP solo exits before Phase 3, removal comes at spawn +42 for 114, +43 for 25 and +44 for 49: 178 fit a +40 transfer and the other 10 need +41, as in [ec102d3a](https://blert.io/raids/tob/ec102d3a-8b18-4f56-b0de-ce985706e294/verzik) (spawn t655, last step t689 with 13 HP, Verzik 728 to 741 at t696, removal t698). The sim's +40 transfer puts its removal at +42 at the earliest. | All 48 transfers in A–P. A:t240–284 shows the t280 transfers and the animations at t281 and t282 |
| Red defeat and dismissal | A Matomenos killed by the party retains 8097 through its two-tick death animation. The 12 zero-HP cases fit the shared queued death rule, including I:t143 when death processes on the kill tick. Surviving adds also animate and despawn at the Phase 2 kill without a transfer. | B:t179–184 last steps on the lethal tick. Both reds in G:t251–253 disappear two ticks after the defeat |

The first common Nylocas can spawn on the first Phase 2 attack, three ticks after the active
form appears. This occurs in G and H out of 16 group runs, and in S4, S8, H8 and H14 out of 22
solo runs. In G and H the common Nylocas spawns at t16 and the Athanatos appears at t22, when
the purple projectile lands. Eight of 16 group runs summon within the first three offensive
turns, including any bounces. Fifteen of 22 solo runs summon by the third attack slot. The 22
solo runs record 4 summons on the opening attack and 18 on
58 later eligible attacks before the first summon. The Blert set's first eligible turn summons
in 19/49 solo and 20/50 duo openings, and 81/223 across Normal Mode (36.3%, 95% CI 30.3–42.8%).
Normal Mode solo has only four players, with 26, 12, 8 and 4 runs. The dominant player opens with
purple 15/26 times and the other three 4/23 (about 25.7% weighting each player equally), and 11/17
against 3/17 when only openings four tiles away are counted. Excluding that player, Normal Mode
gives 66/197, and weighting each of the 122 rosters equally gives 34.6%. Hard Mode solo and duo
give 25/81. These pooled openings show no clearly lower rate, so the sim uses one in three on every
eligible turn, the opening included, keeping the cooldown and the active-Athanatos restriction
below. One in three is a pooled calibration, not a recovered rule, and whether the opener and
later turns share the same roll is open.

All 16 first red casts follow the previous offensive action by four ticks. E:t132 falls below
35% on the bounce tick and summons at t136. The sim reads the threshold before that tick's
NPC hit queue, so a hit during the turn leaves the pending attack in place. All 29 repeat
red casts (277/277 in the Blert set) occur 44 ticks after the last red and eight ticks after the previous offensive
action. The preceding attack slot is reserved at +40, whether there is health left to
absorb or no add remains. A:t188, t192 and t196 show the last blood cast, the quiet
absorption tick and the next summon. All 45 casts have a 12-tick recovery until the next
attack.

Solo footage also shows four urns between two bolts after reds. On the room clock, the
bolts wind up at 9:23.4 and 10:33.0. Urns wind up at 9:45.0, 9:47.4, 9:52.2 and
10:16.2. The other ordinary turns in that interval show blood spells, including two
between the fourth urn and the last red summon. Three Matomenos summons occur between
the bolts. [Solo Normal Mode footage, 50:39–51:50](https://www.youtube.com/watch?v=eKdMB_QJMGo&t=3038s)

At eligible purple slots before the first red summon, the group runs and S1–S11 have 27 first
casts in 97 chances and 31 repeat casts in 88 chances. An active Athanatos suppresses the summon.
All six team repeats in A–P follow the fourth lightning of the phase. Three occur after
three lightning casts since the preceding purple, and three after four. Four repeats
immediately follow a cabbage, and two follow lightning. All 49 repeat windows across the
22 solo replays contain at least 20 intervening attack slots. S11:t418–502 contains exactly
20 slots, with four lightning labels at t434, t454, t474 and t494. The strategy guide places
a one-in-four repeat chance after every third lightning. The group sequence and the solo
windows support the 20-slot minimum used by the sim. They leave the exact eligibility
rule and random chance open. [Phase 2 strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Nylocas)

In S11 the player holds
(21,32) for the urn turns at t378 and t382. A 12-HP loss at t392 agrees with a t386
lightning windup from (23,32), six ticks away. The attack label at t386 is absent. The next
purple interval in S11 contains twenty turns, with the tile at (23,32) held for both t494 and
t498. The model counts these missed urn marks in both rotations. Across S1–S11, 33 common
Nylocas move first at spawn +3 and three at +4. The model uses +3 for its own spawn order.
Across all 22 solo runs, the same fuse rule predicts all 70 identifiable explosions
from the recorded add and player positions. The movement rule matches all 171 moving
ticks and 389 of 392 movement decisions. The three extras are add turns at age three
where the recorded add waits another tick. All five isolated blasts at distance three
deal 7 damage, as in S5:t330, S11:t426 and H5:t351.

Red Nylocas walk in bursts starting as early as three ticks after spawn. Their anchors stay
within three tiles of their starting anchors, and their footprints stay outside Verzik's.
The solo model draws a wander destination within this radius, with a one-in-eight chance of
starting a new route per idle tick. C:t232–272 records 146 damage to the west red by t242,
leaving 4 HP. It remains alive until absorption at t272 and heals Verzik for those 4 HP.
The sim uses that value up to three players and scales it beyond ([Scaling](#scaling)). Taking a red below 20% limits the
later heal by reducing its remaining HP.

The published lightning rule allows up to four player recipients, with a large hit for a final
recipient or a player separated from the team. The Wiki lists 78 for the purple landing and
gives the Athanatos a healing role and a poison-triggered transfer. All seven observed players
one tile from a purple impact on their pre-move tile took 8–12 damage. This includes I:t26,
where the recipient runs out another two tiles on the impact tick. The simulator uses the
observed adjacent range. Ordinary Nylocas chase
players and can explode. The boss article gives 63 for those explosions and the strategy guide
gives 46 and lists the common adds at 25 HP. G:t121 records a single direct hit of 21
on an Ischyros with a full health bar and four players present. It reaches zero on that
tick, starts ordinary death sequence 8005 at t123, and is removed at t125. The guide's
25 HP is for five players, and the sim has 21 for four and 18 for fewer ([Scaling](#scaling)). Hard Mode's eight direct kills follow the same timing: the death clip
starts two ticks after the last step, never sooner than the tick after the lethal hit, and removal is
two ticks into the clip, with no explosion. A kill on the last step keeps that step
(tob-hmt-5-packet-data-1(no-maiden).txt, melee 8005, step and hit t7229, clip t7231, removal t7233),
and a kill during the fuse dies instead of exploding (tob-hmt-5-packet-data-2.txt, magic 7991, last
step t9251, hit t9252, clip t9253, removal t9255; also t9170–9174). Ranged 7998 is seen only on a
Hard Mode dismissal at Verzik's death (tob-hmt-5-packet-data-1(no-maiden).txt, t7405, removal t7407),
so its use for a kill is inferred.

The simulator gives a directly killed add the engine's queued death with a two-tick movement floor:
its death is processed at `processTick`, the clip (melee 8005, magic 7991, ranged 7998) starts at
max(`processTick`, last step + 2), and Verzik removes it at the clip + 2. It never explodes. An
ordinary kill processes at the lethal tick + 1, so the add keeps its turn on the kill tick, a step
included, and this reproduces every capture above. A lethal hit followed in the same pass by another
accepted splat, or with another accepted hit still queued, follows the engine's shared hit-queue
promotion: the death is processed on the kill tick, the add loses that tick's step, and the clip can
start a tick earlier. That overkill case is unverified for these adds. The captures also have no kill
long after the Nylocas stopped moving, where the rule starts the clip at `processTick`, an assumption
([open questions](./verzik-open-questions.md)). Red absorption heals Verzik by the surviving adds' remaining HP.
[Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Phase 2 strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Verzik_Vitur_-_phase_2)

During the red summon, incoming hits can heal Verzik. C:t232 records three scythe splats
before the summon animation on the same tick. I:t200–211 records damage before the summon,
heal splats through +10, and damage again at +11. A:t292 has a 35 heal at +8 and I:t210
has three heals at +10 without any healing projectile. L:t93 and P:t105 show damage
alongside healing at summon +1. Their hitsplat sources remain unresolved. The sim starts
healing after Verzik takes her summon turn. Hits can still heal her at +10 (six seconds
after the summon), and deal ordinary damage again at +11. The red adds can take damage
throughout, as at I:t202.
The resulting window agrees with 121 of 123 nonzero damage or heal splats on Verzik
at summon +1 through +11, up from 98 with the previous window.

#### Athanatos health and poison

Across A–P, 31 direct splats show zero and 35 deal 1–12 damage. B:t43 shows the 12,
and D:t48 shows three scythe hits of 2, 2 and 1. B:t36–37, D:t48–49 and N:t48–57 show
the add's health bar recovering without a heal splat, independently of the heal it sends
to Verzik. The published Normal Mode stats list 180 HP, 50 Defence and Magic, and a
15% fire weakness. The solo model uses 135 HP on the three-player scale. A one-fifth
incoming hit, with a minimum of one on a successful roll, and two HP regenerated every ten
ticks from spawn +3 approximate the direct splats and 30-unit health bars. That regeneration
replaces the default NPC hitpoint timer. The recordings
leave the unreduced rolls and exact regeneration timing open. A direct kill before the red
threshold makes the next purple cast eligible. A corpse still on its death clip does not hold
that cast back, and the landing purple replaces it. Once the poison transfer starts, the add has left
the fight: a hit still in flight, the player's or a thrall's, lands as 0 and kills nothing, as on a
Matomenos being absorbed or dismissed, and its burn and poison end so a pulse cannot kill it either. That is a simulator choice; the captures show no hit landing in that window. [Nylocas Athanatos](https://oldschool.runescape.wiki/w/Nylocas_Athanatos)

The first successful abyssal tentacle hit marks the Athanatos in C:t75, F:t42 and H:t24.
C:t67 and t71 show two earlier misses without an aura. B:t42 and F:t124 show the same
mark on a noxious halberd hit. M:t38 and O:t41 show the toxic and blazing blowpipes marking
at launch. These cases agree with the Wiki's rule that a hit from a poison- or venom-capable
weapon triggers the green aura. The solo model checks accuracy at launch for these weapons,
poisoned daggers, and hits made while wearing a serpentine helm. Any accurate hit of the launch
marks, so a poisoned dagger special whose first stab misses still marks on an accurate second. It does not roll the weapon's
ordinary poison chance for the mark. Two magic cases are simulator choices, since the Wiki gives the
interaction but not its tick. An accurate cast from a charged Trident of the swamp, Trident of the swamp (e)
or Toxic staff of the dead marks at launch, as the blowpipe does. A Smoke spell marks at launch only
when its own 1-in-8 poison roll succeeds on a damaging hit; the spell's poison cannot land, because
Athanatos resists poison, but the Wiki names Smoke's poison as another way to kill it.
The charged Toxic staff of the dead also envenoms with its melee attack
([Toxic staff of the dead](https://oldschool.runescape.wiki/w/Toxic_staff_of_the_dead?oldid=15421763)),
so an accurate melee hit with it marks at launch too, again a simulator choice for the timing. The
uncharged staff does not mark.
[Nylocas Athanatos](https://oldschool.runescape.wiki/w/Nylocas_Athanatos?oldid=15359976)

The 3×3 footprint allows player movement. G:t28–29 shows a Walk here click onto (28,25),
inside the active Athanatos at southwest anchor (28,24), while the exploding Nylocas are still
in the room.

### Blood spell

After the first red summon, A–P record 184 blood casts, 53 cabbage volleys and nine lightning
casts. Blood accounts for 74.8% of these 246 projectile turns, and 1,278/1,708 in the Blert set, consistent with Mod Ash's 75%
chance. The sim rolls for blood on eligible turns after the summon. The other outcome advances
the cabbage and lightning rotation. [Phase 2.5 strategy and Mod Ash's explanation](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Phase_2.5)

All 184 blood projectiles use 1591 after 8114 and lock to a player whose pre-windup true tile
matches the projectile's initial destination. The first blood windup is 12 ticks after the first
red summon in nine attempts, 16 in five, 20 in one and 24 in one. The projectile launches at +21
client cycles and lands +2, +3 or +4 ticks after windup in 161, 16 and seven cases respectively.
All 184 delays fit the urnbomb distance formula using the blood target's pre-windup tile.
F:t260/261/262 shows a windup, release on the Phase 2 death-sequence tick, and a block splat one
tick later.

The Wiki describes checking Protect from Magic during the cast and checking Protect from Missiles
for urnbombs at landing. Among blood impacts with an isolated target splat, all 118 under steady
Protect from Magic show 0 damage. In J:t172–175 the player activates Magic after windup and before
landing, takes 38, and Verzik heals 19. The sim therefore reads the overhead once, on the windup
tick after that tick's inputs, and uses it for the damage, the drain and the heal. In nine cases with one observed damaged target splat
and one simultaneous boss heal, the heal equals half the splat rounded down. Mod Ash describes
halving the roll for prayer and then halving the result for healing. The solo sim therefore
heals up to 11 on a protected cast and up to 22 on an unprotected cast. Across A–P, isolated
protected casts show heals up to 11, including O:t168–170, where a block restores 5 HP.
[Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Phase 2.5 strategy and Mod Ash's explanation](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Phase_2.5)

In A–P, 153 of 184 blood flights schedule the player-attached 1592 at height 0 on the
projectile's end cycle, including K:t120–122. Another 29 instead schedule magic splash
85 at height 96 and produce a zero splat without a corresponding heal. J:t140–142 shows
this with Protect from Missiles active. The other two flights schedule 1592 on a secondary
player adjacent to the primary player's pre-cast tile. In G:t244–246 the secondary is
outside that radius by landing. The solo sim uses the shared NPC magic accuracy roll
at windup and schedules the corresponding graphic on the projectile's arrival. On a
miss it applies no damage, prayer drain or healing. The exact in-game accuracy formula
remains open. The secondary recipients are everyone within a tile of the target as she casts
([Phase 2 targets](#phase-2-targets)).

Protected blood casts can drain 1–5 Prayer points on the windup tick. A:t188, M:t172 and
E:t240 show losses of 1, 3 and 5 after accounting for ordinary prayer upkeep. In 19 casts
with an isolated heal and a recoverable upkeep cycle, the loss fits rounding the pre-prayer
damage up to one point per ten damage. The solo sim uses that rule. A base damage roll that
is an exact multiple of ten would distinguish it from rounding down and adding one.

## Phase 3

C:t318–324 shows a super restore taking effect during the Phase 2 → 3 transition,
raising the recorder's Prayer from 14 to 45 at t323. The sim accepts supply inputs
during the transition and carries the player's current stats into Phase 3.

### Phase 3 approach

- Use the phase transition to restore Prayer, brew up and refresh combat boosts. The default
  Scythe loadout carries brews, restores, super combat potions and Dragon claws for the finish.
- Get the matching overhead up at least one tick before a basic's hitsplat. Position for the
  southern web start as Verzik walks to the center. If the push or a late arrival breaks the
  running cycle, move to the outside of the room. [Basic protection](#basic-attacks-and-rotation) · [Sticky webs](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Sticky_webs)
- Keeping Verzik above 20% through the yellow blast avoids combining pool cover with tornado
  pursuit. After enrage, spend the saved melee specials when there is a safe opening. If the
  tornado is already active during yellows, plan to reach the pool before impact and leave on
  the landing tick. H8 shows that stepping off still gives blast cover, but a tornado that has
  already reached the pool can hit and heal Verzik on that tick. [Enrage strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Enrage_phase) · [H8 replay](https://blert.io/raids/tob/a3d88d37-47ed-488b-ae63-f8bed85eccd9/verzik)

### Basic attacks and rotation

The mobile form can use melee, blue magic projectile 1594 and ranged barbs 1593. The published
melee cap is 63. The primary target needs to be in melee range for Verzik to select melee.
The Wiki describes adjacent players taking the melee hit and the corresponding overhead halving
magic or ranged damage on impact. [Wiki mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Impact timing update](https://oldschool.runescape.wiki/w/Verzik_Vitur#Changes)

| Mechanic | Observation | Evidence |
| --- | --- | --- |
| Basic attack cues | Sequence 8124 precedes the magic projectile by two ticks. Sequence 8125 precedes the ranged projectile by three ticks. Regular stretches show seven-tick spacing before tornadoes and five-tick spacing afterwards, as do 1,230/1,230 pre-enrage and 306/307 enraged Blert set intervals. | B:t211/t218 and t367/t372/t377 |
| Basic projectile flight | Magic releases at +53 client cycles and flies for 15 cycles per tile of Chebyshev distance, capped at 126. Ranged releases at +62 with the same rate and a 117-cycle cap. Both use start height 400, end height 100, slope 20 and start offset 100. Measure from the boss center and target tile before their movement on the windup tick. | All 915 projectiles in A–P match. A:t474 and B:t211 distinguish the previous and current boss anchors |
| Magic impact graphic | 425 of 426 magic flights in A–P schedule 1581 at height 0 on the recipient at the projectile's end cycle. | E:t473–476 |
| Projectile style persistence | Across adjacent ordinary attack slots the style repeats in 162/210 group pairs and 461/602 solo pairs. Immediately after webs, yellows or green, it repeats in 21/31 group pairs and 60/83 solo pairs. After melee it repeats in 10/13 group pairs and 5/5 solo pairs. The solo model estimates a 75% repeat chance from the previous projectile style and uses an even roll for the first projectile basic. The Blert set repeats it in 1,130/1,522 solo and 576/779 duo pairs, close to 75%. | A:t370–420 and t441–469 retain ranged across webs and yellows. A:t321–328 and E:t492–509 retain ranged across melee and green respectively |
| Basic protection check | All 595 isolated pre-death splats with matching prayer one tick earlier stay within the protected cap for their phase. Five splats exceed that cap when the matching overhead appears on the same tick as the splat. | E:t364–369 and F:t315–319 show late Missiles. E:t473–476 shows late Magic. B:t325–330 shows a successful previous-tick switch |
| Basic hits after death | Thirteen basic magic flights have a target splat on or after the death cue, including six strictly after it. Living recipients have splats through the morph tick. The only recorded flight due after the morph has no splat on its living target. | A:t484–490, B:t382–387, G:t422–428 and J:t361–366 |
| Melee selection | At all 19 melee windups in A–P, Verzik's primary target is cardinally adjacent when comparing her footprint after her move with the target's tile before theirs. In two baseline windups, the player was diagonal to the previous footprint. All 238 Normal Mode melee windups in the Blert set also had the tank touching her footprint before her move and no turn starting underneath. Stepping in from two or more tiles gives 0/254 melees (solo 0/49, duo 0/45; 95% upper bound about 1.5%), and a turn starting underneath gives 0/35 | E:t487 and H:t318. [Duo 9d56ec36](https://blert.io/raids/tob/9d56ec36-b24e-4176-8c80-09980160ba0a/verzik) t651 steps from (30,20) to (31,20) and melees the tank, who goes from (37,27) to (39,25) |
| First Phase 3 attack | Never melee. Her first attack after all 465 natural Phase 2 to Phase 3 transitions in the Blert set (Normal and Hard Mode, scales 1–5) is 244 ranged and 221 magic. 463 land at the phase event +12; the other two, at +5 and +13, are Normal Mode runs at scales 4 and 5. Its target touched her footprint on the tick before in 446 of them. With the same check, later attacks melee 494/2,077 times (24%), so the opener would be expected to melee about 74–105 times. The sim drops the melee option, and the mistake tracker's lines, on the first attack of a Phase 3 opening: the natural transition, a P3 start and a P3 jump. The Enrage start's first attack keeps it, since enrage is never her first attack in the real fight | Blert set |
| Melee frequency | About one in two of her eligible windups, before enrage and after it and at every party size, once the first Phase 3 attack, which is never a melee, is left out. Before enrage, scales 1–5: 12/19, 10/22, 22/50, 40/76 and 47/72 (131/239, 55%). Enraged: 5/11, 22/37, 20/37, 24/49 and 35/80 (106/214, 50%). An earlier reading of the same runs, 12/66 solo and 10/68 duo rising to 41.2% for fives, had counted that first attack, and the rise with party size came from it. The sim rolls one in two throughout (`MELEE_CHANCE`); up to replay version 4 it rolled one in six before enrage. The eligibility geometry is strongly supported (238/238 above). The counts exclude the duplicate ranged label Blert records on green casts | Blert set. The 24 team recordings give 14/37 before enrage and 22/52 after |
| Melee impact | In the baseline, ten splats at +2 land after a player moves away or steps underneath from a cardinally adjacent windup tile. Across A–P, 39 adjacent exposures have one splat and no recorded competing impact. Sixteen show zero, and the largest is 59. The published 63 remains the cap. | E:t357–359 takes 50 after stepping away. E:t424–426 shows 59. A:t321–323 shows 33 underneath, and J:t226–228 shows 0 |
| Special rotation | Across the observed transitions the order is combat Nylocas, webs, yellow pools, then green ball. Four basic attacks precede the first special and separate consecutive specials. The add slot also fires a basic attack. The first add spawn is +34 from the active form in all 16 group attempts, with one to four 8381–8383 actors. The Blert set keeps the rotation with four basics between specials in all 351 solo and 181 duo cases. | C, D, F and H reach a second add slot. D reaches a second green windup before the final hit |

At normal speed, magic is airborne for 0.30 to 2.52 seconds. The most common flight is
60 client cycles (1.20 seconds, 182 of 426 captures). Cached sequence 7571 plays one pose
every five client cycles and repeats while the projectile is in flight.

The sim checks the matching overhead one tick before the hitsplat. B:t329 and F:t392
show ranged and magic switches one tick before hits within the protected range. F:t505
and I:t396 show the same timing during enrage. At close range, ranged can appear on
the hitsplat tick. F:t294–297 has the ranged animation at windup, the barbs released
at +62 cycles and the impact at +77 cycles on the same tick as release. The windup
animation gives the player time to switch before that deadline.

The solo sim's mistake tracker speaks above the tank on every basic windup that finds them
eligible for melee: "I'm PKing my team!" when she rolls melee, and "Was I lucky?" when she rolls
a projectile instead. A tank who stepped in from outside reach is not eligible and gets neither
line. A step underneath on the windup tick is late because the player's movement follows that
check.

A tank who was underneath Verzik when her turn started is never eligible for melee, even when
her step off leaves them cardinal; she still casts a projectile. This follows the engine's rule for
every NPC, which refuses an attack from a turn that started with the
footprints overlapping. tob-normal-mage-packet-data-1.txt t2603–2604 shows this geometry with a
magic attack, and the Blert set has no melee in 35 turns that started with the tank underneath.
A diagonal tank she ends cardinal (E:t487, H:t318) and a cardinal tank who steps under on the
windup tick remain eligible, and the tracker speaks for exactly the eligible windups.

Her step on the windup tick does not bring a tank who was clear of her footprint into reach. A
cardinal tank who steps one tile away on the tick before her windup is two tiles out when her
turn begins. She closes the gap on the windup tick, but has no melee option and the tracker stays
silent. The Blert set confirms it: all 238 Normal Mode melee windups had the tank touching her
footprint, cardinal or diagonal, before her move, and none of 254 windups where she closed from two
or more tiles is a melee (solo 0/49, duo 0/45). A step two ticks early lets her chase arrive on the tick before,
so the windup finds the tank cardinal and eligible. A step on the windup tick follows her check and is
late, as the Melee impact row shows.

In B:t225, Verzik switches to another player while her previous target is beneath her.
In C:t536, the previous target is outside the footprint when she switches. Both follow from
[her tank](#her-tank)'s ten ticks out of reach.

In group captures, common Nylocas use six southwest anchors in both phases: (21,23), (21,27),
(31,32), (40,27), (41,31) and (43,22). A volley can repeat a type across distinct anchors.
All 47 solo Phase 3 waves in the public recordings spawn a single Nylocas at (31,32), with
all three types represented. The Blert set's solo summons stay at the north anchor (31,32) in all
169 Phase 2 waves. In Phase 3 they go north in all 93 waves with Verzik's footprint three or more
tiles from that anchor tile, and to (41,31) in all four at two tiles or closer:
[solo ec102d3a](https://blert.io/raids/tob/ec102d3a-8b18-4f56-b0de-ce985706e294/verzik) t1150 and
[solo b0c3faac](https://blert.io/raids/tob/b0c3faac-00b0-44df-829d-c0c07d04738f/verzik) t1537 with her at (26,26),
[solo ae5e8bc1](https://blert.io/raids/tob/ae5e8bc1-4d1d-4d41-ad5d-28d34fa7b0bc/verzik) t937 at (29,24) and
[solo 4f2e6f61](https://blert.io/raids/tob/4f2e6f61-8629-4a9a-a456-f598e5551020/verzik) t1807 at (27,24). Measuring from the 2×2
footprint instead of the anchor tile fits these four as well. Within Normal Mode solo the rule is
robust: the four near cases come from three players other than the dominant one, and the far
cases still go north 40/40 without that player. The sim applies this empirical solo rule after her
step on the summon tick and rolls the type. It is not generalised to Hard Mode or larger parties:
Hard Mode solo near-north summons go to (41,31) 19/22 times, but some far ones go there too, and
larger parties have exceptions, so the exact selection algorithm stays open
([in a team](#combat-nylocas-in-a-team)). NPC Highlights tags each type's 2×2 true tile by default.
The first step occurs at +3 for all 88 adds with an NPC index above Verzik's and
at +4 for the eight with a lower index. H:t406, K:t215 and N:t124 include the later starts.
The solo sim processes adds after Verzik and takes the first step at +3 in both phases.

All 504 steps with a recorded target follow a diagonal-first route from the add's southwest
anchor to the target's pre-movement true tile. The same route matches 44 final steps from two
tiles away when following the last visible target. In the six remaining cases the player moves
diagonally adjacent, and the add takes a horizontal step into cardinal contact. A:t31 shows
both adds taking a diagonal on approach, and A:t36 shows the horizontal adjustment.

For the 51 Phase 2 explosions in A–P, compare the add's footprint before and after
its last step with its target's pre-move tile. In 26 cases there is one empty tile
in a straight line before the step. All 26 close that gap and explode two ticks later.
For example, in N:t130 the north add moves from (31,30) to (31,29) beside its target
at (31,28), then explodes on t132. Across the 51, the target is in cardinal contact
after the step in 50 cases. D:t47 is the exception below.

Two ticks before all 95 common Nylocas explosions in A–P, the add's post-movement footprint comes within
one tile diagonally or cardinally of a player on their pre-move tile. All 95 explosions occur at
spawn age seven or later. S10:t502–512 shows the add reaching the player at age three, resuming its
chase, and arming on contact at age eight. At S8:t475, a diagonally adjacent add continues pursuing
until cardinal contact at t479. The solo model starts the two-tick fuse on cardinal contact from
age five onward. I:t275–277 has only a diagonal player two ticks before the explosion and a player
inside the footprint one tick before. D:t47–49 has a similar group exception. The add stops
at (30,27) on t47 with its recorded target at (30,25) and a teammate at (30,27). It explodes
on t49. The solo contact rule would keep it chasing the recorded target. A fusing Nylocas
holds its position through the explosion.
In D:t46–49, a common Nylocas walks past a teammate in cardinal contact and keeps pursuing
its target. The blast can still hit teammates. In A:t44, the target takes 8 damage at a
distance of three, and a teammate at a distance of two takes 27. In Phase 3 at J:t242,
Verzik's tank also takes 27 at two tiles from a Nylocas that was pursuing another player.
The damage is dealt when the explosion sequence starts, and the actor despawns three ticks later.
Like a transferring Athanatos, an exploding add takes a hit still in flight as 0 and is not killed
by it, and its burn and poison end as it commits (simulator choice). Verzik's death does not cut the clip short: in `verzik-normal.txt`
Nylocas #44697 explodes at t2786, Verzik dies at t2788 and the add is removed at t2789. The solo
model keeps an add that is already exploding to its usual +3. An add already dying from a direct
kill also finishes its ordinary death clip (simulator choice). An add still chasing keeps moving
through her death animation and plays its ordinary death clip at the later of the bat morph and one
tick after its last step, leaving two ticks into it. In the Blert set, adds that last stepped on the
tick before the bat leave at bat +2 (11 Normal, 10 Hard Mode) and adds that stepped on the bat tick at
bat +3 (2 Normal, 11 Hard Mode):
[duo 8c4a499f](https://blert.io/raids/tob/8c4a499f-527a-4c40-899b-147fd9800904/verzik) spawns one with the kill at t596, which first steps on the t599 morph and
leaves at t602; [solo 28351297](https://blert.io/raids/tob/28351297-6c72-49f2-b53d-5bac49536fd6/verzik) (boss zero t1290, last step t1291, bat t1294, removed
t1296); [duo 9d56ec36](https://blert.io/raids/tob/9d56ec36-b24e-4176-8c80-09980160ba0a/verzik) (t657, t657, t660, t662); and
[five e76277d2](https://blert.io/raids/tob/e76277d2-671f-4108-80a0-064007ff3bee/verzik) (t589, t592, t593, t595).
tob-hmt-5-packet-data-1(no-maiden).txt #46462 steps at t7404 after the t7403 death sequence, starts
7998 at the t7405 morph and leaves at t7407. An add that never stepped dies on the morph itself, and
none lights a new fuse once she is dead, including an add whose turn comes later in her lethal tick,
before her defeat is processed; both are simulator choices. An add whose fuse is lit but has
not yet blown is removed with her, as before.
The three explosion sequences last 60 client cycles in cache 2772, with a one-frame loop tail.
The renderer uses that tail to hold the final pose until despawn. The poison and absorption
exits for Athanatos and Matomenos use the same one-frame tail.
In A:t348–350 a player outruns the blast after the fuse starts. In the Blert set 35 Normal Mode
adds are removed at age 29 or 30: the 31 at age 29 first stepped at +3 and the four at age 30 at +4,
so all 35 leave 26 ticks after their first step. On their final step, 29 of them had no cardinal or
overlapping contact with any player. Fifteen of those 29, from 12 runs with 12 different rosters and
no roster supplying more than two, moved on every tick for 22 steps with no recorded direct attack
on them, and 12 of the 15 had no contact from age 5 through their last step. Four of the 29 touched
a party member earlier, possibly not their target:
[8544e3ee](https://blert.io/raids/tob/8544e3ee-99c9-46fc-9b58-080bff87789f/verzik) t731/735,
[49c5ef30](https://blert.io/raids/tob/49c5ef30-7207-47d0-8d59-00d639d5624a/verzik) t402–405,
[e369c4c1](https://blert.io/raids/tob/e369c4c1-bb6d-4ff1-8a73-e9f53a116c4f/verzik) t561/563 and
[bca37692](https://blert.io/raids/tob/bca37692-f6fe-4225-a31f-23d0d28762a6/verzik) t357. With the three-tick exit the packet captures show, the blast is 23 ticks
after the first step. Blert records no explosion sequence, so that tick is inferred.
[Duo 9d74e7b8](https://blert.io/raids/tob/9d74e7b8-8913-409e-acdf-e7cc74e54228/verzik) spawns an add at t715 that first steps at t718,
last steps at t739 and leaves at t744. [Solo 8413d257](https://blert.io/raids/tob/8413d257-e899-4045-bb6d-219955371987/verzik) spawns one at t1369 that
first steps at t1373, last steps at t1394 and leaves at t1399. The solo model's adds always first
step at +3, so one that never reaches the player lights its fuse at age 24, explodes at 26 and
leaves at 29. Like a contact fuse, the timeout fuse holds it still, so its last step is two ticks
before the blast. Hard Mode keeps its own timing. The boss article describes an explosion on
timeout and the strategy guide gives the approximate 15-second lifetime.
[Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics) · [Nylocas strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Nylocas)

The shared fuse rule fits all 45 complete solo Phase 3 explosions. In S6:t1044–1073,
the add arms on contact at age 24 and explodes at age 26, the same ticks as the timeout fuse.

Measure exposure in Chebyshev distance from the closest tile of the 2×2 footprint before the
player's movement on the explosion tick. N:t55, A:t44 and O:t29 record two-tile hits of 24, 27
and 32 with three, four and five players present, respectively. The sim uses the
three-player damage values up to scale three, solo included (56 inside the footprint,
40 at one tile, 24 at two), and [larger ones](#scaling) beyond. Five solo exposures in Phase 2 and two in Phase 3 deal 7 at three
tiles. The model clears the blast at four tiles from the footprint. H14:t912 shows a 7-HP loss
at four tiles on the expected impact tick of a magic cast from t908.

The south-east exterior diagonal reaches one band less far. With signed offsets from the add's
southwest tile, the sim uses band `dx` for `2 ≤ dx ≤ 4` and `dy = 1 − dx`, instead of the
nearest-edge distance `dx − 1`; every other tile, inside the footprint included, keeps the
Chebyshev band. This is an empirical exterior correction measured on Blert, not a recovered server
formula. The strict filter excludes attacks on the add, an unstable last three frames, deaths and HP
caps, simultaneous adjacent adds, overlapping projectile timing and potion changes.

| Offset | Nearest-edge band | Observed band | Normal Mode | Hard Mode |
| --- | ---: | ---: | --- | --- |
| (2,−1) | 1 | 2 | 3/3 | — |
| (3,−2) | 2 | 3 | 4/4 | 8/8 |
| (4,−3) | 3 | none | 10/10 lose nothing | 2/2 |

It holds whatever the add's last step direction (E, S, W, SW, SE, NE and NW), with Verzik in
several quadrants, for all three types and in both phases. The 17 Normal Mode cases come from 11
local players; without the largest contributor (7 cases) the rest are 10/10. The 10 Hard Mode cases
come from eight players. Of the strict sample's 702 Normal Mode exterior observations, the full
square fits 671; omitting the south-west, north-west or north-east corner fits 663, 665 and 665, and
omitting only the south-east exterior corner 688. Hard Mode's 530 give 500, 485, 496, 493 and 510 in
the same order. None of the 14 Normal and 20 Hard Mode residual disagreements is on a changed
offset; they remain open, as does the inside of the footprint, where the sim keeps the borrowed 56
but [duo 213783b9](https://blert.io/raids/tob/213783b9-5df1-4bb5-a1b5-2c08a0c594ca/verzik) t284 at (1,0) lost 24.
Examples: [ee45b760](https://blert.io/raids/tob/ee45b760-d107-4f8e-8ac2-b84c27c33b9c/verzik) t146 (Phase 2, lost 24),
[e11f8efe](https://blert.io/raids/tob/e11f8efe-cca3-40d9-8470-07774f3875d9/verzik) t234 (lost 27), [8b4c3f8c](https://blert.io/raids/tob/8b4c3f8c-5195-4c25-ba67-fb8d1b9ec228/verzik) t590 (Phase 3,
lost 32), [f1717d11](https://blert.io/raids/tob/f1717d11-75eb-4819-873e-e5bc52d90d25/verzik) t500 (southwest (32,31), player (35,29), lost 7),
[8c2c8507](https://blert.io/raids/tob/8c2c8507-82a9-458c-9003-a24cd3db5d84/verzik) t714 and t806 (lost 0) and [74c77770](https://blert.io/raids/tob/74c77770-fc4d-436a-98ca-f17cfb026c64/verzik) t343
(Phase 3, lost 7). The other directions still take the ordinary band: north-west (−3,+4) loses 7 in
[18e533d0](https://blert.io/raids/tob/18e533d0-e4e7-457c-8a9e-8fae34bcbc1a/verzik) t274, south-west (−2,−2) 24 in [197c3d5d](https://blert.io/raids/tob/197c3d5d-2db9-48f7-a0cf-de2ef54f28c4/verzik) t158
and south-west (−3,−3) 7 in [ae5e8bc1](https://blert.io/raids/tob/ae5e8bc1-4d1d-4d41-ad5d-28d34fa7b0bc/verzik) t951 (pre-move player (28,19), southwest
tile (31,22), 19 to 12 HP). Two Hard Mode packet cases agree: north-east, tob-hmt-5-packet-data-2.txt
t9168 has the player at (38,27), (+3,+3) from an add at (35,24), taking 39, and tob-hmt-5-packet-data-3.txt t11365 has the player at (38,25) south-east (+4,−3) of an
add at (34,28) with no hit.

The infobox's 33 applies to the base magic and ranged maximum. The strategy guide describes
an increase to 34 on enrage. After excluding observable overlapping hazards, 313 pre-enrage
projectile splats under steady matching protection are at most 16. Of 144 enraged samples,
four deal 17, two for each style. The captures support the published split and leave the
exact unprotected upper ranges unmeasured. [Wiki infobox](https://oldschool.runescape.wiki/w/Verzik_Vitur) · [Enrage strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Enrage_phase)

### Webs and yellow pools

In all 16 attempts, the first web walk begins 69 ticks after active spawn and clears the target.
In every spin, Verzik walks to southwest anchor (29,21) and starts 8127 the next tick. All 74
steps across 20 approaches take the direct diagonal-first route. The spin faces the
dominant axis of the full walk for all 20 spins in A–P. It faces diagonally when the walk
covers the same distance along both axes, as in K:t250–251. Across 20 spins in
A–P, fourteen open at +3 and six at +4. In all 16 first spins, the near-player volleys start
at +4. The ten first spins that start facing due west or east also send a volley to the
corresponding far side at +3, including B:t281 and O:t265. The other six first spins skip
that volley. All four later spins open near a player at +3. The sim uses these timings
and samples the far-side volley from a mirrored band covering the observed tiles.

From +3 to +29 Verzik turns without a combat target, and the turns follow the tornado's 2:1 step
rule (see [Tornadoes](#tornadoes)): from her centre tile to the player's pre-move tile, an axis
moves when it is more than half the other, with the exact 2:1 boundary taking the next direction
in increasing OSRS angle. The rule fits all 81 recorded Hard Mode turns and all 16
locally-compatible Normal Mode turns, against 66/81 and 13/16 for the nearest octant. The cases
that separate them, as offsets from her centre, are tob-normal-mage-packet-data-1.txt t2618
(−4,−2), t2625 (−12,+5) and t2634 (−5,+10), and tob-hmt-5-packet-data-1(no-maiden).txt t7262
(−4,−2) and t7267 (−2,+4): she faces west, west, north, west and north, where the nearest octant
gives south-west, north-west, north-west, south-west and north-west. Her turn on a tick also
telegraphs the next tick's volley: in Normal Mode the volley follows the previous tick's facing in
24/27 cases against 8/27 for the same tick's. The sim turns her with the 2:1 rule toward the
next volley's player each tick, after that tick's volley.
All 539 volleys in A–P throw three projectiles to distinct tiles. All 11 spins with an
observed next attack have 40 ticks between the spin cue and that attack. Verzik can start
moving at +30, after the last volley. All 1,053 baseline web projectiles
launch from the center of the spin footprint (32.5,24.5), including A:t410 where she moves
to (28,22) on the same tick.

Verzik drops her combat target during the walk and spin and reacquires it at +30 in all
18 spins that reach that tick. P:t250–252 records Attack clicks on the final walking tick
and again on the spin tick, Scythe swings as 8127 starts, and damage on the following tick.
The Wiki describes Verzik as invulnerable during the walk and advises repeated clicks to
catch the opening. She stays clickable throughout. The attack lock blocks weapon swings
during the walk and accepts a fresh click on the first spin tick if the player is in reach and ready.
[Sticky webs](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Sticky_webs)

The [Running webs lesson](../../src/training/content/verzik/p3-webs.tech.ts) starts at 40% HP
so the player can practice the run before enrage. The [room test](../../src/training/content/verzik/__tests__/webs.test.ts)
checks the six swings and every tile against the partner route through the second west hit.
Plank2g has you [wait one tick before moving](https://www.youtube.com/watch?v=KJfzyMESMa8&t=14s) and
[attack from the middle of each side](https://www.youtube.com/watch?v=KJfzyMESMa8&t=25s). 07samsquanches
[waits the same tick](https://www.youtube.com/watch?v=oGPT3sZMnd8&t=402s) after the first swing. In the
lesson's run only that swing has the wait: the click on each later corner comes on the swing's own tick.

The run is clockwise, as teams run it, and the lesson fails a learner who runs the other way. Each swing has to come
from its own side of her. The middle of a side can be any tile level with it, up to three from her: the click on her
still swings on time. While more corners follow, each corner and middle has to be reached on its tick. No web caught
the marked run on 400 combat seeds. With one click of it a tile short or wide, at any of the first four corners or
middles, a web caught it on 52 to 214 of the 400.

The end of a run is freer, since few webs are left to land. On the same 400 seeds none caught a player who turned the
last corner on (28,19), (29,18) or (30,18), or who made the last swing from a tile short of the middle without
stopping. One who stopped two tiles short, on (28,22), was caught on 84. The room test repeats this on fewer seeds.

Across all 20 spin openings, seven players start the windup under her footprint. All seven
are moved to the center of the nearest outside edge and play player sequence 1114 on the
windup tick, including C:t395 and F:t342. East wins both
observed equal-distance exits. The model uses the horizontal edge on ties and the south
edge at the exact center. No player occupies her footprint from windup through +29.

In 528 of 529 ordinary volleys across A–P, all three destinations lie within the same
six-by-six square from one player's pre-move tile, spanning offsets -3 to +2 on each axis.
D:t631 fits the square around a player's post-move tile at (38,22). The solo sim samples
uniformly from the walkable tiles of that square around the pre-move tile, outside her footprint.
The square always keeps at least nine such tiles on the room floor, so the sim has no fallback
for fewer than three. The observed travel time is half the Chebyshev distance rounded down.

The packet captures confirm the targeting. Across tob-normal-mage-packet-data-1.txt and the three
Hard Mode captures, 110 raw volleys throw 330 projectiles, all with the `floor(Chebyshev / 2)`
flight. In Hard Mode, 243/243 shots land inside the `[−3,+2]` square around the targeted player's
pre-move tile at launch; the alternatives fit far worse (`[−2,+3]` 27/81, ±2 27/81 and a
Euclidean radius of three 34/81). No shot lands at a +3 offset, where about 60 would be expected
under ±3, and none in her footprint, where about 75 would be expected if it were not excluded.
Tiles with an active web can be targeted again: the overlaps per spin are 11, 11 and 14 against
12.31 predicted, and 4, 3 and 7 shots land on a tile already active at launch against 4.84. Only
5/81 shots hit the targeted player's exact tile against 10.03 expected, so nothing suggests the
sampler forces hits. The Wiki's strategy guide says the webs come "three at a time if they are
not on the same tile" and describes a bound player "requiring another player to free them"
([Theatre of Blood/Strategies, oldid 15434605](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605#Sticky_webs)).

| Situation | Outcome in the sim | Evidence |
| --- | --- | --- |
| A web lands on the player's tile and they stay | Bound until the web expires 14 ticks after landing (or the older web's deadline on a shared tile), then the snap | B:t285–299; 927/1,053 actors leave at +14 |
| The player leaves the tile on the landing tick | Not bound | 50 cases, including C:t410 |
| The player runs onto an active web and ends the tick there | Bound until its expiry | A:t388, A:t399 |
| The player runs across a web tile and ends the tick elsewhere | Not bound; movement continues | tob-normal-mage-packet-data-1.txt t2648–2649: (33,34) to (31,34) across (32,34), then to (29,34) across (30,34) |
| A teammate breaks the web | Released the next tick, no snap | A:t413–414 |
| A solo player tries to free themselves | Refused: the sim does not let the player attack an NPC on their own tile, so a bound solo player waits for the snap | Wiki "requiring another player to free them" |
| Bound when Verzik dies | The bind lasts and snaps at expiry | O:t298–301 |
| Aranea boots | The snap is suppressed once every eight ticks | See below |

For a player who stands still under this sampler, the chance that no web of a 27-volley first spin
lands on their tile is 9.54% on open floor, 7.01% in the south-west corner, 5.81% in the north-west
and south-east corners, 4.16% in the north-east corner, 2.72% beside her footprint to the south or
west and 0.73% beside it to the north or east. In the Blert set, 92 of 94 Normal Mode solo spin
trajectories are geometrically safe from the ordinary sampler, and no solo player stands still
through a spin. Team run [6378e262](https://blert.io/raids/tob/6378e262-c108-4713-b227-7ac398551c67/verzik) has two players on (28,24) from t423 to t452, going from 99 to 63 HP at t438 and from 95 to 52 at
t452, which fits consecutive snaps but does not prove them.
The resulting arrival tick and tile match all 1,053 web actors after their teleport from the
staging tile. In 92 cases an earlier web still occupies the same tile. Of those 1,053 actors,
927 despawn 14 ticks after landing. B:t285–299 supplies a 14-tick case. Eight snap splats
in A–P range from 26 to 55. In 50 cases a player leaves the tile a web lands on during the
same tick, including both players stepping from (36,26) to (36,24) in C:t410. Five players run
onto a new web and stay on its tile the following tick, including A:t388. The sim checks contact
after movement. A player runs onto an active web at A:t399 and takes 55 on expiration the next
tick. Feeding the eight observed stretches of web and player tiles into the sim reproduces all
eight snap ticks.

Across A–P, all 169 webs that land on a tile with an older active web disappear on that
older web's removal tick. This includes O:t269/271–283 and B:t287/288–301. Both actors remain
active in the overlap. A repeat arrival keeps the existing tile's expiration deadline.
The visible floor web is LOC 32734, as at A:t386, with NPC 8376 providing the attack target.
The renderer draws one LOC per occupied tile while any live web actor remains there.
All 20 spins play 3973 once at spin +48 client cycles. Sequence 8127 reuses the same pose
frames for later steps, with sound cues keyed to their position in the sequence.

The ToB Verzik tile pack marks the south start (32,20) and the three other attack tiles
(28,24), (32,28) and (36,24). In P:t251–277 a player swings on the spin tick at the south
tile, stays for +1, starts running clockwise at +2 and swings again at +6 west, +11 north,
+16 east, +21 south and +26 west. Each circuit leg after the opener leaves five ticks between swings.
[Sticky webs](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Sticky_webs)

The Wiki lists 10 HP for a web, which can bind a player until teammates break it or it
snaps and damages the player. That is the five-player number, and the sim scales it as her other
adds: 7, 8 and 10 at the three [raid scales](#scaling). Two webs in a three-player raid broke to 7 in
all, one of them to a 5 and a 2, and one in a four-player raid to a 3, a 1 and a 4, with health bars
of 9, 19 and 15 thirtieths on the way that fit 7 and 8. In A:t413–414 a teammate's
projectile breaks a web and the trapped player moves the following tick without a snap. E:t423–428 shows a
4-damage hit leaving half the web's health bar followed by a 26-damage snap. The Entry
Mode guide describes damage based on the web's remaining health. The solo Normal Mode
model scales its 26–55 roll by the surviving fraction. Its exact damage formula is
unmeasured. No solo or duo web was seen being attacked. Aranea boots suppress a snap once every eight ticks, with the message "Your Aranea
boots let you avoid the spider-based attack." ([Aranea boots](https://oldschool.runescape.wiki/w/Aranea_boots?oldid=15192520)). The binding remains
until the web expires. [Sticky webs](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Sticky_webs) · [Entry Mode webs](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Entry_Mode#Verzik_Vitur) · [Aranea boots](https://oldschool.runescape.wiki/w/Aranea_boots) · [Web NPC](https://oldschool.runescape.wiki/w/Web_%28Verzik_Vitur%29)

All 12 yellow casts use 8126 and mark pools with graphic 1595 on the windup tick. The graphics
repeat at +2, +5, +8 and +11. Each cast spawns one pool per targeted player, including the
single survivor in D:t688. All 40 pool placements are at least two tiles from both Verzik's
footprint and the nearest surviving player at the start of windup. Pools from the same cast are
at least three tiles apart. The solo model draws one tile from walkable floor that satisfies
the first two distances. Those distances are not a hard rule: the Blert set has real pools
closer than two tiles in 3 of 90 solo casts and 1 of 47 duo casts (90 duo pools), including
[solo ff196fc1](https://blert.io/raids/tob/ff196fc1-fefe-4c13-8656-67d28890e2e2/verzik) t1005 and [duo 9056f097](https://blert.io/raids/tob/9056f097-6bcb-452f-ad10-4eb8d39a5647/verzik) t541. Verzik holds her true tile from windup through +13.
All 40 projectiles 1596 in A–P first appear in the log at +9, with a 144-client-cycle flight
and an impact at +14 ticks. All 32 players already on a pool at the start of the impact tick
avoid damage and play 1597 at height 0, including A:t462. All eight unprotected hits play graphic
140 at height 120 and sound 1418 with range four at the recipient's pre-move tile. In B:t360,
a player steps onto a pool on impact and takes a splat. In D:t520 a player starts impact on a
pool, steps away and stays protected. The strategy guide says a shared pool fails to protect
any of its occupants, and the sim follows it. None of the captured players share a pool at impact.
Supplying the recorded pool and movement for each of these 40 landings reproduces the
protection, attached graphic and sound in all 40 cases.
Verzik resumes movement at +14 and winds up again at +21 in all 12 casts. In F:t409–410 the
recorder's Scythe swing lands its three splats as the windup starts. In J:t332–334 an Attack
click during the charge loses its target before the next walk click. In D:t520–521 a Scythe
swing on the blast tick lands at +15. Verzik stays clickable during the charge. In
`verzik-normal.txt` t2681 an attack during the charge is refused with "Verzik Vitur is currently
immune!", and at t2695 a player on a pool at impact gets "The power resonating here protects you
from the blast." with 1597. The model drops an attack on the web walk without a message. The attack
lock blocks weapon swings until a fresh click on the blast tick. The existing hit queue allows prior hits on the
windup tick and blocks hits landing during the charge through +14. The strategy guide gives
80 as the unprotected maximum.
The eight recorded splats range from 34 to 75 and include lethal hits. G:t405
shows a 52 splat on the recorder with 52 HP remaining.

The sim rolls 50–80, a provisional empirical estimate. The Blert set has 22 uncovered Normal Mode
exposures across 13 local players, none of them solo and all with 99 base HP. The 14 that started at
70 HP or more all lost 50–78:
51, 70, 58, 63, 72, 78, 65, 53, 71, 50, 55, 57, 60 and 60. Excluding exposures with tornado-heal
labels, 11/11 still lost 50 or more, and so did 9/9 (7 players) with no brew-like stat-drop
signature. Under a uniform 0–80 roll, all 14 reaching 50 has a probability of about 1.4 × 10⁻⁶.
Examples:
[78978e54](https://blert.io/raids/tob/78978e54-cf22-4b43-a156-69dc479441a9/verzik) t506 to t520 (86 to 36),
[5c94fd50](https://blert.io/raids/tob/5c94fd50-6450-4548-8f8d-e5618606f663/verzik) t672 to t686 (97 to 19, after stepping onto the pool on impact) and
[5cde8f34](https://blert.io/raids/tob/5cde8f34-4a56-4fa1-baa6-bb0d1566a52f/verzik) t552 to t566 (101 to 31). The six low-HP exposures the player survived,
30 to 16, 35 to 16, 42 to 16, 53 to 16 twice and 53 to 20, all end on a brew or shark heal amount,
consistent with a tick-eat cap. The other two low-HP exposures were lethal, 53 to 0 and 36 to 0.
The survivors include [930208dd](https://blert.io/raids/tob/930208dd-9060-4e8e-a0f7-d93e704a54e4/verzik) t479 (53 to 20), which has no brew signature;
Blert records no food events, so food cannot be ruled out there. None of the exposures shows a
concurrent source on the same player, Redemption or an active Nylocas, though the absence of an
observable source does not prove there was none.

The limits: the exact minimum and the distribution are unproven, so the sim's 50–80 stays
provisional. There are no solo uncovered observations. Every player had 99 base HP, so a roll
scaled by base or max HP cannot be told apart from a fixed range. The A–P 34 splat cannot be
classified as a full roll or a capped one. Hard Mode's 36 (with a brew signature) and 40 are net
HP losses, not individual hits, and are not pooled.

The strategy guide shows a successful tick-eat while the projectile is above the player.
The solo model samples the damage cap after the previous tick and applies it on landing.
This allows food eaten on the landing tick to preserve its heal. It still checks the pool
against the pre-move tile on landing. The clip does not establish exactly how early the
player can eat, and the uncapped damage minimum remains unknown.
[Power blast](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Power_blast_(yellows)) · [Tick-eat clip](https://oldschool.runescape.wiki/w/File:Verzik_Vitur_-_phase_3_yellow_power_blast_tick_eat.mp4)

### Green ball

Seven 8125 windups release a first 1598 projectile at +62 client cycles with a 180-cycle
flight. The logger first shows the ball at +3 ticks and the game resolves the first leg at
+8. D:t563, E:t505 and H:t382 show unpassed hits of 74. In C:t515 the recorder dies
with a splat of 38 and no other player within passing range. In F:t454–469 the target and
another player start the landing tick on the same tile and both take 9. A second 1598
launches toward the other player on that tick and hits them for 74 seven ticks later.
D:t729–737 and I:t407–415 show committed flights with no target splat at their scheduled landing after
Verzik's death. The five casts where a next basic is observed resume at +12 from windup.
F:t462 plays 1599 at height 100 on the pass. All six terminal hits play 1600 at the same
height and area sound 1418 with range eight at the recipient's pre-move tile. The pass and
the two cancelled hits have no 1418. The cast already uses frame sound 3990 on sequence 8125.

At 24 identifiable green landings across the 22 solo replays, Redemption is active in the
preceding snapshot and prayer drops to zero on the landing tick. S1 has 15 HP at windup,
reaches 1 HP before impact and finishes the tick at 24. H2 has 13, 3 and 22 HP at those
checkpoints. The snapshots omit the self-damage and green splats. The linked footage shows
a locator orb click as the ball arrives, and the Wiki describes the technique as a stall.
[Green ball strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Green_ball) · [Locator orb example at 24 seconds](https://www.youtube.com/watch?v=DxZIo1LKvuM&t=24s)

The model caps the 75% roll against HP at landing. When a locator orb or rock cake triggers
Redemption on that tick, it uses HP before the self-damage as the cap. Supplying a locator orb
click at impact reproduces all 24 ending HP values. A cap sampled at windup reproduces four.
The input assumption and the tested HP changes are separate from the recorded attack timing.
The seven ticks leading to each of these landings contain 39 HP losses. Every loss fits
the locator orb's ten-point drop with a 1 HP floor and falls outside the expected basic
impact ticks and recorded tornado contacts.

An unpassed hit can deal 74 at 99 Hitpoints. E:t505 records 102 HP dropping to 28.

In a team the first recipient is drawn at random from the living. The ball is passed when, as it
lands, another living player is within **two** tiles of the recipient. The first leg flies eight
ticks and every later one seven, whatever the distance (4/4). In the 24 team recordings (T under
[Teams](#teams)) it was passed 4 of 4 times with someone one or two tiles away and 0 of 22 with
nobody nearer than three. In the Blert set the nearest player was three or more tiles away at all 16
full hits. A pass deals 6–10 to the recipient, and the same splat to anyone within a tile of them
(3/3; with the other player two tiles away only the recipient is hit, 1/1). The last leg deals the
full hit to its recipient alone. Blert's green-ball target field is not the recipient: in
[duo 5cb81ce9](https://blert.io/raids/tob/5cb81ce9-203e-4078-93f2-43ae56797051/verzik) t723 the named target stays at 96 HP while the other player drops from 102 to 28.

*Policy*: among several within range the next one is drawn at random, and it goes back to the player
who just passed it only if nobody else is there. It has at most one leg for each living player, and
then deals the full hit. The Wiki has it end once it has visited the team, and says a repeat
recipient hurts both players; neither is recorded.
[Green ball](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Green_ball) · [Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics)

### Phase 3 tanking lessons

**Why players use it.** Beside her as she attacks, her tank can be meleed for up to 63
([Basic attacks and rotation](#basic-attacks-and-rotation)). Stepping under and stepping away both avoid
it, so the two lessons are alternatives. [Tank at enrage](#tank-at-enrage-lesson) is the third way.

**What the guides teach.** Step out of her melee range, usually under her, on the
[tick before she attacks](https://www.youtube.com/watch?v=D1b4eWwnOHU&t=162s), then click her again. S2L
[counts it](https://www.youtube.com/watch?v=D1b4eWwnOHU&t=50s) on a seven-tick metronome. Stepping as she
attacks [is a tick late](https://www.youtube.com/watch?v=D1b4eWwnOHU&t=152s), however alike the two look. The miss
says so only as a condition, since a player who never stepped is told the same.

**What the sim shows.** Her melee roll uses the player's tile before the attack tick's movement
([Basic attacks and rotation](#basic-attacks-and-rotation)). With the tick her attack starts as 1, the
click out is on 6 and the click back on 7. The step lands on 7, the tick before her next attack. A step under keeps her still. A step
away has her follow, a tile south each time. The
[room test](../../src/training/content/verzik/__tests__/tanking.test.ts) makes each step a tick late and
gets a melee risk every time.

The seek is not drawn, so in a Drill the first swing the learner sees is the one on tick 11. The first step
is a click on that same tick, in both worlds. That is the lessons' starting cue, and the room test checks it.

**Practice choices.** The two lessons turn P3 Specials off, open the tick after her first attack and
last six attacks. The chance of a melee is what counts, not whether she rolled one. Each lesson judges its own way: at
each of her attacks the player has to be under her in one, and outside her and out of her reach in the other. Any tile
that does it counts. A missed prayer is a reminder, said once.

### Tank at enrage lesson

**Why players use it.** From [20% health](#tornadoes) she attacks every five ticks and a tornado chases each player.
This is the plain way through: swing, run out of her reach before she attacks, let her follow and swing again.
[Pogtank](#pogtank-lesson) swings with her attacks and keeps her still, and is harder to learn.

**What the guides teach.** After the enrage,
[hit her, run to the other side and hit her again](https://www.youtube.com/watch?v=9GlUljXzkbA&t=95s), not in a
straight line. Another guide has the player [under or away from her on tick 4](https://www.youtube.com/watch?v=oGPT3sZMnd8)
of her five, with the tornado following at walking speed. In the public Blert set, over 1,484 enraged basic attacks on
146 tanks in Normal Mode, about 38% have the tank two or more tiles clear of her as she attacks or the tick before, and
about a third step under her for a tick.
[One tank](https://blert.io/raids/tob/ec102d3a-8b18-4f56-b0de-ce985706e294/verzik) swings a Scythe two ticks after every
attack from t1303, then runs two ticks to four tiles clear while she follows.

**What the sim shows.** With the tick her attack starts as 1, Verzik is a click on 2 and the run a click on 3. The swing
lands two ticks after her attack, and the player is three or four tiles clear on the tick before the next. The Scythe
swings in every cycle. A run of four tiles is not enough: the player then waits where they are, and the tornado reaches
them within a cycle or two. Six tiles, three ticks, are. The
[room test](../../src/training/content/verzik/__tests__/tankEnrage.test.ts) keeps making such runs for 20 cycles with a
swing in each, no melee risk and no tornado hit. She steps to any side off someone who runs under her, so a run under
her is never sure to end out of reach.

**Practice choices.** P3 Specials are off and the raid scale is five, which keeps her alive. The lesson opens as the
tornado comes out, with the player on (36,32), north of her. Her first attack cannot be a melee, since the player is out
of her reach as that turn begins, and she has walked up by the first swing. The example makes six runs, each on another
heading, and ends on a seventh swing. The lesson judges a swing in each cycle, being outside her and out of her reach at
each attack, and the tornado. Any tile and direction that does it counts. Guided works out from where the three of them
stand whether a run is clear of her, ahead of the tornado and back in time, and refuses one with nowhere to run after it.

### Pogtank lesson

**Why players use it.** From [20% health](#tornadoes) a tornado chases each player and she attacks every
five ticks. Pogtank steps under her on each attack without moving her. It
[avoids her melees, keeps her from wandering and loses no ticks with a five-tick weapon](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=44s).
It pays most where she lives longest: in [Hard Mode](https://oldschool.runescape.wiki/w/Guide:Advanced_Theatre_of_Blood), whose enrage "lasts much longer", and in
[Duos or alone](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=99s).

**What the guides teach.** [JoeWatermelon](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=114s) teaches
three clicks a side on three ticks in a row: two tiles under her from the corner, Verzik, the next
corner. Either direction works. After the tornadoes come out, S2L counts
["proc, 2, 3, 4"](https://www.youtube.com/watch?v=D1b4eWwnOHU&t=323s) and clicks under on 4. She then
stands still and a five-tick weapon [loses no ticks](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=83s).
[xzact's demonstration](https://www.youtube.com/watch?v=7M-bpmIwca8&t=31s) shows the same circle.

**What the sim shows.** The tornadoes come out on tick 0 and she attacks on ticks 5, 10, 15 and so on.
Counting her attack as 1, the corner is a click on 1, the step under on 4 and Verzik on 5. The step under
lands on the tick before her attack. The attack click made under her walks the player out to melee range and
[holds Verzik in place](#phase-3-replay-comparison), so the Scythe swings on each of her attacks.

The lesson opens on her first attack. The player stands on (30,31), two tiles north of her, with the solo
tornado coming up from its spawn near the usual start. She does not move before that attack. As she makes it
she takes one step, to (30,24), and stays there. The player was out of her reach as that turn began, so it
cannot be a melee. The run to her northeast corner, (36,31), is clicked on that same tick and is as long as a
side. It arrives on tick 8, when the first step under is clicked, with the tornado behind. No swing is owed on
the first attack: the eight swings land on ticks 10 to 45. The start needs that distance: from further out she keeps
walking and takes the corner with her, and beside her the first attack could be a melee.

The [lesson test](../../src/training/content/verzik/__tests__/pogtank.test.ts) plays this in both worlds. The
[controls](../../src/training/content/verzik/p3-pogtank.controls.ts) pass a counterclockwise loop and one
that clicks across her. Standing still is caught by the tornado on tick 9.

A lap clicked a tick early is a melee risk as she attacks. One extra tick at the next corner puts every later
swing back on her attacks, with no melee risk and no tornado hit. The lesson test checks that in both worlds from
each of the seven laps with a corner after it. The early lap still counts as a miss, so the lesson promises only the rhythm.

**Practice choices.** P3 Specials are off and the raid scale is five, which keeps her alive for the eight
swings. The example makes two on each side, and any other laps count as well. The lesson judges the swing every five ticks, the melee risk and the tornado. Prayers and Verzik
moving are reminders. It has no exact tiles. The example goes clockwise. Guided takes any step under that
lets the loop go on, either way around, and refuses one that comes out beside the tornado or is too deep
to swing from on the next tick. The lesson test checks those answers against the engine. The run counts to any
tile within two of the corner that has such a step from it, as long as the player stays right beside her on the way: she
steps after anyone she cannot reach.

### Pogwebs lesson

**Why players use it.** It is [the easiest way into Pogtank on the right tick](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=296s)
when the tornadoes come out during webs. The Wiki also calls it [a method of getting into Pogtank](https://oldschool.runescape.wiki/w/Guide:Advanced_Theatre_of_Blood)
from there.

**What the guides teach.** When the tornadoes come out during webs,
[switch to claws after the second west hit](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=314s), claw her
from the north, run to her corner while equipping the Scythe, step under and Pogtank.
[Kak_kis](https://www.youtube.com/watch?v=0lokXN2Vtc4&t=77s) also puts the claws on during the run north and the
Scythe on during the run to the corner. It works when the
tornadoes come out [before the last north hit](https://www.youtube.com/watch?v=QuXXNKwvRK4&t=386s). S2L
explains [why](https://www.youtube.com/watch?v=D1b4eWwnOHU&t=254s): her first attack after webs comes
seven ticks later and the ones after it every five.

**What the sim shows.** Her spin starts on tick 6. The second west hit lands on tick 32, the claws on 37
and the Scythe on 41, since claws are a tick faster. She does not attack on 41. The next swings land on
46, 51, 56 and 61 with her attacks, by the simulator's [web recovery timing](#tornadoes). She stands on (29,21) throughout. A claw
special and a normal claw hit both work. The [lesson test](../../src/training/content/verzik/__tests__/pogtank.test.ts)
is shared with Pogtank, and so is [the loop](../../src/training/content/verzik/pogtankLoop.ts).

**Practice choices.** The run starts at 21% HP with the raid scale at five. The first lap plays by itself.
The web run turns north on (28,28), marked Turn. The loop's own northwest corner is (28,27), marked NW.
The learner takes over on the second west hit, with the tornadoes out. The lesson judges the west
swing, the claw hit, each Scythe swing, the way round, webs, the melee risk and the tornado. The west swing and
the claw hit have to come from those sides. This is the end of the web run, so its tiles are freer: the last corner can
also be turned on (28,27), (27,27) or (27,28), and the claw hit can come from (31,28) as well as (32,28). No web caught
any of these on 200 seeds. She can move again as the learner arrives, and from further out they draw her after them.
Under her north edge they do not, because the click on her comes in time to hold her. The first step under has to come
out on the east side, away from the webs. From a tile as near to two of her sides the fight always picks the same one,
so it is judged by where it comes out.

### Tornadoes

All 16 group runs spawn NPC 8386 for each survivor as Verzik gives her enrage yell. The sim
shows an overhead enrage cue that tick. The published threshold is at or below 20% HP,
or 525 out of 2,625 in solo Normal Mode. When she enrages between ordinary turns, the next
attack starts five ticks later, including F:t439–444 and D:t587–592. A:t469 is both the end
of yellows and an enrage tick.
H:t313 and J:t310 are both the first turn after webs and the enrage tick. All three release
the basic attack that is already due, then attack again five ticks later. The Blert set has 20
enrage ticks with an action already due (one solo, nine duo and ten larger), nine of them yellow
specials, and all 20 go ahead on the enrage tick.
[Solo 73846f37](https://blert.io/raids/tob/73846f37-2aca-4c57-9458-4d75fe4615d7/verzik) attacks at t1159, fires the due ranged attack at t1166 on the
first-tornado tick and attacks again at t1171. [Duo da5d9085](https://blert.io/raids/tob/da5d9085-2872-462e-bc34-dafa3667260a/verzik) attacks at t500, t507
and t512. [Duo 8c4a499f](https://blert.io/raids/tob/8c4a499f-527a-4c40-899b-147fd9800904/verzik) attacks at t516, starts yellows on the enrage tick t523 and
attacks next at t544.

The sim sets the five-tick speed on the enrage tick and keeps an action already due. Otherwise a
mobile Verzik restarts her timer at enrage +5. The yellow charge and the web walk and spin keep
their scheduled recovery; once she can move again, the reset applies. That includes yellow
recovery from +14: in all 13 Blert set cases where the old +21 and enrage +5 predict different
attacks, +5 wins. Enrage at yellows +16, +17, +18, +19 and +20 gives the next attack at +21, +22,
+23, +24 and +25, and both enrages at +21 keep the attack due then.
[Duo 6bf521d1](https://blert.io/raids/tob/6bf521d1-4d18-4fcb-b2e4-a0146b2dc165/verzik) starts yellows at t488, enrages at t508 and attacks at t513 and
t518. The order of specials stays the same.
K, L and M cross 20% during the web spin. Their tornadoes appear immediately and the next
attack stays 40 ticks after the spin starts. O and P also enrage mid-spin and die before the
next attack.

In S1, S7, S9 and H12, the first tornado appears 31 ticks into the second web spin, after
the boss can move again. The next four basics and the yellow windup follow the new
five-tick cadence. S10 reaches enrage at spin +36 and attacks at +41, one tick after the
original recovery would have ended. The simulator resets the attack timer once pursuit
can resume at +30. The captures leave an enrage on the final volley tick unresolved. The
Blert set's duo web recoveries end 41 ticks after she reaches the anchor in all 47, the next
tick's spin plus the 40 ticks above.

All 20 boss heals after enrage coincide with a player splat one third the heal and a
disappearing tornado that occupied that player's true tile in the preceding frame. B:t358
shows 99 HP dropping to 50 with a 49 splat and a 147 heal on Verzik. H:t320 shows a 29 tornado
hit and a 16 basic attack hit on the same player and tick, with an 87 heal. A tornado spawns 16 ticks
after contact in 18 of these cases. In the other two, the hit player dies before the expected
respawn. All 24 distinct contacts in A–P play 1602 at height 0 on the player on the contact
tick. The Wiki gives half current HP rounded down, with a minimum of 5, and triple
healing for Verzik. At 115 HP this is 57 damage and 171 healing. The published five-damage
minimum can be lethal at sufficiently low HP. The captures leave that minimum open. The published
description of healing when a player dies to another mechanic differs from the eight observed deaths with
the player's tornado still active. Seven have no heal at death. At H:t416 the only heal
is 78, paired with another player's 26 tornado damage and contact sound. The sim heals
Verzik on tornado contact. [Enrage strategy](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Enrage_phase) · [Verzik mechanics](https://oldschool.runescape.wiki/w/Verzik_Vitur#Mechanics)

With tornado owners inferred from each pursuit and checked against recorded contact tiles,
diagonal-first movement matches 1,112 of 1,963 steps and straight-first route search matches
1,426. Moving along an axis whose distance exceeds half the other axis's distance matches
1,734. On an exact 2:1 boundary, choose the next direction in increasing OSRS angle. That
accounts for 1,879 steps overall and 1,879 of the 1,881 ticks on which the tornado moves.
The two unexplained moving ticks are D:t630–631. A:t476, t480 and t483 show the boundary
rule from three directions.

All 37 opening tornadoes start moving one tick after spawn. All 18 replacements stay on
their spawn tile at +1 and move at +2. Eight tracked owners die with their tornado still
active. In all eight cases their tornado holds position for the next eight ticks and then
despawns. Together these explain all 82 stationary ticks. Inferred owner distances at spawn
are 2–7 tiles for group opening tornadoes and 3–5 for replacements. The Blert set's Normal Mode
opening spawns at distances 2 to 8 number 65, 84, 88, 116, 105, 105 and 7: eight tiles is rare (7/570
against about 111 expected from a uniform draw) but occurs, as in
[duo 4bb029e4](https://blert.io/raids/tob/4bb029e4-7817-46cb-a0c3-542047b01f21/verzik) t589. Spawns are west of their owner in 495/570 Normal Mode cases
(86.8%), 31/44 solo, and 529/667 in Hard Mode. The 22 solo opening
spawns are 2–8 tiles from the pre-movement player tile. S4:t1108 and H12:t1238 are eight
tiles away. The solo sim samples walkable tiles uniformly in the observed distance bands, a known
approximation that over-weights eight tiles and has no westward bias. The exact spawn distribution
remains open.

No tornado spawns inside Verzik's 7×7 footprint while the web spin holds her, from the spin tick
through +29. In Normal Mode, 0 of 151 opening spawns and 0 of 11 replacements during the spin are
inside it, against 138 of 472 openings and 25 of 142 replacements at other times; Hard Mode has 0
of 294 and 0 of 76. Without that exclusion, the uniform spawn sampler would put about 21 Normal and 62 Hard
Mode spin spawns inside.
[H1](https://blert.io/raids/tob/af3ca82d-3348-4284-867d-89a98db89c18/verzik) t1045, at spin +26,
spawns one at (36,27), just outside her, and
[5e4c1f65](https://blert.io/raids/tob/5e4c1f65-b9e6-41d2-a2a0-b1419b5e6dc9/verzik) t654, at spin
+0, places a replacement at (31,20). Once the lock ends they can land inside again:
[9d0c65db](https://blert.io/raids/tob/9d0c65db-f4a7-48d8-be67-e0c506c219e7/verzik) t354, at +32
with her still at (29,21), spawns one at (30,24), and
[c0467931](https://blert.io/raids/tob/c0467931-bb4f-41a0-a1c5-ba78729f0621/verzik) t459, at +39,
at (32,26). No Normal Mode spawn falls at exactly +30, so that boundary is inferred. The sim leaves
her footprint out of the spawn candidates for opening and replacement tornadoes from the spin tick
through +29. Spin spawns also share an exterior side of the footprint with their owner in 113 of 115
Normal Mode cases (all 26 solo) and 324 of 326 in Hard Mode, where a uniform draw over the exterior
predicts about 44 on a different side. The exceptions, such as
[7a903035](https://blert.io/raids/tob/7a903035-7326-4524-b1db-3dd12146ae1e/verzik) t379 with the
owner at (32,20) and the spawn at (25,21), fit a clear line past a corner. That rule is unknown and
the sim does not encode it ([open questions](./verzik-open-questions.md)).

The same direction rule matches all 1,662 moving ticks in the 22 solo traces, and all 3,466
solo and 3,653 duo tornado steps in the Blert set, which also shows the +16 respawn and the +2
first move. Its contacts take half the player's current HP, as in
[cdd299a4](https://blert.io/raids/tob/cdd299a4-019d-49ed-884b-05c4e844eb0c/verzik) t1158 from 37 to 19. Both
observed contacts match the pre-movement tile and half of the recorded HP. At S6:t1106
the player loses 16 HP, the replacement spawns 16 ticks later and first moves at +2.
At H8:t1158 the player loses 13 HP and Verzik heals 39 while the player is on a yellow
pool. [S6 replay](https://blert.io/raids/tob/abca21af-a2d2-4908-ae1e-eb51272ffa01/verzik) · [H8 replay](https://blert.io/raids/tob/a3d88d37-47ed-488b-ae63-f8bed85eccd9/verzik)

Tornadoes move through Verzik. Of 29,536 Normal Mode tornado frames, 12,788 are inside her
footprint (solo 2,215 of 3,540): 49 of 220 during the web walk, 1,082 of 2,691 in the spin, 1,317
of 2,122 in web recovery, 799 of 3,904 in the yellow charge, 274 of 1,807 in yellow recovery and
9,267 of 18,792 at other times. All 1,452 entries into the footprint (solo 210) are the ordinary
direct step, with no detour or hold: 5 in the walk, 153 in the spin, 135 in web recovery, 82 in the
yellow charge, 59 in yellow recovery and 1,018 otherwise. Hard Mode has 3,747 of 3,749. The 879
holds are all explained by a dead owner (731) or a replacement's wait at +1 (148).
[Solo ff196fc1](https://blert.io/raids/tob/ff196fc1-fefe-4c13-8656-67d28890e2e2/verzik)
t1158–1165 crosses under the stationary spin footprint at (29,21): (32,20), (33,21), (34,22),
(34,23), (34,24), (34,25), (33,26) and (32,27). In tob-hmt-5-packet-data-2.txt, five tornadoes spawn
outside the t9402 spin at t9419 and all cross under her, such as #39647 from (35,23) to (30,23) over
t9423–9428. On the spin's push tick a tornado still steps toward the player's pre-push tile: in
[841b47a8](https://blert.io/raids/tob/841b47a8-751c-41e4-aa9a-7c954fc1e914/verzik) t738 the
player is pushed from (29,26) to (28,24) and the tornado steps from (31,27) to (30,27), not
(30,26). Hard Mode agrees 12 of 12. Tornadoes chasing a player who stands still during the spin
keep pursuing (27 of 27 steps) and make ordinary contact, but Blert cannot show whether that player
was bound in a web. The sim moves tornadoes through her footprint as it does elsewhere.

### Death sequence

All nine baseline kills play area sound 4008 at the death anchor with range 15. NPC 8375 appears two
tiles east and two tiles north of that anchor (200/200 in the Blert set), plays 8129, and lasts six
ticks. The morph comes at the later of death + 2 and her last step + 5. All four packet captures
fit it exactly:

| Capture | Last step | Death 8128 | Bat 8375 |
| --- | ---: | ---: | ---: |
| tob-normal-mage-packet-data-1.txt | 2787 | 2788 | 2792 |
| tob-hmt-5-packet-data-1(no-maiden).txt | 7400 | 7403 | 7405, away from the web anchor at (38,16) |
| tob-hmt-5-packet-data-2.txt | 9495 | 9496 | 9500 |
| tob-hmt-5-packet-data-3.txt | 11629 | 11630 | 11634 |

Across the Blert set's 200 Normal Mode completions her last step is never less than five ticks
before the bat, which supports last step + 5 as a floor. Blert's HP readings are estimates, so those
runs do not pin the death tick for the rest of the expression. In 25 solo and duo kills away from the anchor she attacks three ticks before the bat,
as in [solo 67ecdab6](https://blert.io/raids/tob/67ecdab6-1b6e-4d53-8985-58273a0e801a/verzik) (magic at t1326 from (28,22), a zero at t1327, bat at t1329)
and [duo c3bdb07f](https://blert.io/raids/tob/c3bdb07f-9d00-4b2b-95ea-57a8a86a4350/verzik) (ranged at t617, zero at t618, bat at t620). A–P fit the same rule: the
seven deaths at the web anchor (29,21) morph at +2 after she has stood there. The eight away
from it morph at +4, including F:t553 while the web recovery is still running. That fits the rule
if she stepped on the tick before each kill; their last-step ticks have not been rechecked. An ordinary kill lands in her turn before her step, so the sim
reads the engine's record of her own last step, taken before the lethal hit. The renderer keeps the corpse until the
simulation's morph tick.

Tornadoes keep pursuing through the original death animation and disappear at the morph.
The two post-death tornado tile overlaps in B and J produce no tornado splat. C:t593 shows
a final three-web volley on the death tick. Seven committed webs land after the death
sequence starts, including two from the last volley after the morph. Existing webs continue
to expire during the death form. In O:t287–301, the recorder stays on a web through the t298
death cue and t300 morph, then takes 37 as the web disappears at t301. The sim keeps an
existing bind until its web expires or is destroyed. Remaining webs disappear with the death
form, including 30 in C:t601 and five in F:t563. Whether a web can first bind a player during
the death sequence remains unverified.

Applying the recorded windup, distance, recipient death and boss morph to all 915 basic
flights in A–P matches whether a splat appears on the scheduled tick in 914 cases. All ten
flights due after the morph have no splat. The remaining case is a zero splat in H:t417 on
a player whose death was recorded at t416.

## Teams

The sim plays one to five players and raid scales 1–5. **Raid scale** is the party size when the
raid starts, or a larger one the user picks: it sets hitpoints and the Nylocas blast, and stays when
someone dies. Everything else follows who is there, **alive** unless it says otherwise. A player's
tile is always the one before that tick's movement.

The evidence is two sets, both Normal Mode. **T** is near-packet recordings of 24 raids by three to
five players (11 trios, 11 of four, two of five), which are not public and are cited by count. **B**
is the [Blert set](#captures), 50 runs per scale. Nothing in T is a duo, so a duo's rules are B's
where B can show them and the larger teams' otherwise. The simulator's own choices are marked
*policy*.

### Scaling

One rule covers all hitpoints: the published five-player number times 75% for one to three players,
87.5% for four and 100% for five, rounded down (`src/npcs/verzik/scaling.ts`).

| Value | Up to 3 | 4 | 5 | Evidence |
| --- | ---: | ---: | ---: | --- |
| Her HP, both phases | 2,625 | 3,062 | 3,500 | T: 24/24 raids. Blert's own 2,437, 2,843 and 3,250 are its table's estimates; do not use them |
| Matomenos HP | 150 | 175 | 200 | T: 94 kills |
| Athanatos HP | 135 | 157 | 180 | The published 180 scaled the same way. The bars are too coarse to prove it |
| Nylocas blast at 1, 2 and 3 tiles | 40, 24, 7 | 46, 27, 8 | 54, 32, 10 | T: 13/15, 36/40 and 69/71. B: 14/15 at two tiles and 131/141 at three for scales 1–3; 53/70 and 86/93 for 4 and 5 |
| Nylocas blast inside its footprint | 56 | 64 | 76 | 4 and 5 are in proportion (*policy*); never cleanly seen |
| Combat Nylocas HP | 18 | 21 | 25 | T: a 21 killed one outright in a raid of four (G:t121), and health bars of 2, 12 and 27 thirtieths there fit 21 and not 25. **18 is inferred from the same scaling and was never observed**: none of 97 solo spawns was attacked |
| Web HP | 7 | 8 | 10 | T: lethal totals of 5 + 2 and 7 with three players and of 3 + 1 + 4 with four, with bars of 9, 19 and 15 thirtieths. No solo or duo web was attacked |

The Reds start at 35% of her HP and enrage at 20%, both rounded down. A raid that lost a player
before Phase 2 still had 3,062, and one that lost two of five early in it still had 3,500. Blast
damage follows the raid scale too: with one to four of five alive three tiles still cost 10 (B,
11/11). No other damage grows with it: T's protected basics peak at 16 before enrage and 17 after at
every scale (1,498 hits), protected urnbombs at 25.

### Phase 2 targets

- **Her turn** is for one player, drawn evenly and afresh: with three alive T repeats the last
  target 262 times in 780 (260 expected). Nearness does not matter.
- **Bounce.** With someone beside or under her and someone else not, she bounces half the time,
  whatever the numbers of either (B, one in reach: 368/696 at scales 2–5; T: 127/267). With everyone
  in reach she always does (B: 36/37). One of those in reach is bounced, evenly drawn; the others
  are untouched (T, 127/127).
- **A shot** is only ever for someone out of reach (T: 0/1,325 at anyone in it).
- **Urnbombs.** One on each tile a player stands on, those in reach of her included, skipping a tile
  still marked (T: 704/707). All of a volley fly for the time of the player her turn is for (T:
  707/707).
- **Lightning** starts at the player her turn is for. On landing it goes on to a random other player
  within nine tiles who has not had it, in `max(1, floor(2d/3))` ticks. If the straight line to a
  player crosses her 3×3 footprint, it ends in her at the first tile of it, for 15–20, and then
  someone who has had it counts as well (T: 232 of 233 landings; the other went to a dying player).
  Passing costs 3–7. Whoever it stops at, the fourth player or one with nobody to pass to, takes
  45–49 (T, six; the Wiki says 48). The 49 and 46 in
  [duo 5cb81ce9](https://blert.io/raids/tob/5cb81ce9-203e-4078-93f2-43ae56797051/verzik) t187 and t271
  are such bolts, with the players 12 tiles apart.
- **The 10–14 bolt is for a solo raid.** A trio's last survivor took 47. The sim gives it to a run
  that has only ever had one player, whatever its raid scale (*policy*).
- **Purple** goes to the tile of the player her turn is for (T, 48/48), whatever the number of
  players, and its landing hits everyone there.
- **Blood spell.** One projectile, and everyone within one tile of its target as she casts gets its
  graphic and an accuracy roll (T: 14/14 within a tile, 0/921 beyond). *Policy*: each has a damage
  roll and a prayer check of their own, and she heals by each. Of 14 casts with a neighbour, damage
  showed on the target alone eight times, the neighbour alone four and both twice.
- **Reds.** `min(2, alive)`, at (27,26) and then (35,26) (B: duo 162/162, and 9/9 with one left).
  Each wanders about its own spot and heals her by what it has left.
- **Who sees to the Reds.** In B's duos one player alone works each (232 of 244). 51 died, and the other
  193 reached her; over all of them 41 hitpoints were left on average. Once she can be hurt, a player whose swing
  leaves the Red with 46–60 swings at it again 47 times and turns to her 21; with 31–45 it is 27 and 43, with
  16–30 11 and 49, with less 0 and 45. A Scythe swing takes 28 off her on average (3,417 swings, solos and duos) and 36
  off a Red with 100 or more (1,015), 25 of them with 30 left and 30 with 40 left: with 35 left, the two are worth the same.

### Combat Nylocas in a team

- **How many.** One to as many as are alive, evenly drawn, in both phases. B, two alive: 82 and 91;
  three: 42, 41 and 64; four: 27, 31, 44 and 29; five: 19, 18, 23, 12 and 17. The excess of threes
  does not repeat in Hard Mode. These counts take anyone who died in the last eight ticks as alive;
  the sim does not (*policy*).
- **Where.** One a tile, never the same one (0 of 1,780 waves). A lone one follows the solo rule. No
  rule is known for more, so the sim draws from B's common sets by their frequency (*policy*;
  `VERZIK_NYLO_WAVES`).
- **Whom they chase.** Each draws a random player at +3 and again at +4, and keeps that one (T,
  191/192), even dead: they go on to the body and explode there (3/3). Two can chase the same
  player.
- **Fuse and blast.** Only contact with the one it chases lights it (T: 51 contacts with others did
  nothing). The blast hits everyone in reach.

### Her tank

- She has no target for the first six ticks of the form, and then picks a player at random (B: the
  nearest 109 times in 188, 111.5 expected).
- She keeps them until they have been out of her reach for ten ticks in a row, and then turns to a
  random other. Reach is cardinal contact with her footprint after her step; **under her is out of
  it**. T: 38 of 41 changes came at nine or ten, and no gap of ten or more was survived. B: 20/20
  gaps of eleven or more changed her target and 4 of 2,573 of nine or fewer did. The Wiki's ten
  seconds are ten ticks. The few early changes are unexplained.
- **Nobody can block her.** T: 391 of her 2,299 steps, in 21 of 24 raids, put her on a tile that a living
  player who is not her tank held as the tick began. Most ran on that same tick; 23 times one stayed there, so
  the order of her step and theirs cannot explain it. None was ever onto her tank. They end up under her, with no
  push. A rough guess at her step came true as often with somebody in the way (84 of 172) as without (680 of 1,320).
- This is what the sim does with **Verzik always targets you** off. On, as it is by default, her tank is always the
  user ([practice options](#practice-switches)).
- Webs and yellows keep her tank (B: 177/178 and 127/131); the sim does not count the ticks they
  hold her still. She forgets a dead one two ticks after the lethal hit (T, 17/18).

### Phase 3 attacks on a team

- **Projectile basics** go to everyone, in one style, each with their own flight time, prayer check
  and damage (T: 1,709/1,709 flights in 565 attacks).
- **Melee** needs her *tank* in reach and then hits everyone within a tile of her footprint,
  diagonals and under her included (T: 62/62 inside, 0/43 outside). She never melees for anyone
  else.
- **Webs.** Three a volley at any party size (T: 934/935). Each volley is around one player drawn
  afresh, and she turns to them on the tick before (T: 524/526). A web holds everyone who steps on
  it and breaks for all of them (A:t413–414).
- **Running the webs.** In T's 37 spins, 54 of 104 players stand on (32,20) as she starts, most of them for
  two or three ticks by then. The 15 who swing there at once and then go clockwise keep P's ticks: at two tiles a tick round
  the corners (28,20), (28,28), (36,28) and (36,20), still for the tick of each swing. Three more swing a
  tick later and keep that rhythm. After +26 half run straight on to the north, and nine of the 15 stand there on
  +31 for the next swing. The Wiki has everyone on one tile. T's teams are looser: of three
  players all are together on 13 of 394 ticks, and two of them on 188.
- **Yellow pools.** One for each player, and one for anyone who died in the last eight ticks: B
  matches the living in 244 of 254 casts, and the other ten had a death in the last twelve ticks, with
  all but one of the extra pools three to eight ticks after it. That is why
  [duo 2f4c19c0](https://blert.io/raids/tob/2f4c19c0-aa7a-4ce3-a604-95ed57863451/verzik) t528 has two.
  One cast on the very tick of a death had none for it. No pool is anyone's: any of them covers any
  one player. *Policy*, from the Wiki: two on the same pool are both hit.
- **Tornadoes.** One for each player alive as she enrages (T: 22/22 raids; B: solo 44/44, duo
  43/43). It chases, hits and comes back for its owner alone, and passes through everyone else (21
  times).

The [green ball](#green-ball) has its own section.

### A player's death

The body lies for eight ticks. Basics at someone dead still leave her on the tick after, and none
from the second (T, 31/31); none of them lands a hit (12/12). What else is on its way to them lands
on nobody: the bolt, the blood spell, and the green ball, which goes with them (one case). Their
tornado stops at once, leaves nine ticks later (16 of 19) and heals nothing (0/19, though the Wiki
says it does). Nothing is rescaled. Partners' deaths never end the run. The user's does, as in every
encounter with partners.

No timing depends on the party: B has the same opening, cadence and recoveries at every scale.

## Evidence summary (Blert + packets)

Rules the sim follows, checked against the Blert set (Normal Mode unless noted; see
[Captures](#captures) for its per-scale runs and rosters) and the packet captures. Counts are
cases checked. Where the observations and the implemented rule differ, the row gives both.

| Mechanic | Rule | Evidence |
| --- | --- | --- |
| Phase 2 opening | Active form +13, first boss attack +16 | 50/50 solo and 50/50 duo. Players first attack at +14 in 46/50 solo (the others +15, +16, +16 and +18) and 50/50 duo, which is player behavior, not boss timing |
| Phase 2 cadence | Four ticks | 5,128 |
| Urn target | The pre-move exact tile, no splash | 12/12 on-mark hits, 1/1,319 adjacent, 0/6 stepping on |
| Urn damage | Observed: isolated HP losses of 17–22 protected and 39 unprotected. Sim: a 30–50 roll, reduced under Protect from Missiles | Isolated hits |
| Lightning | 10–14 in solo | 473 losses, sharp at the impact tick, with no 15–20 boss-absorb peak |
| Purple adjacent | 8–12 | 30/30 |
| Athanatos heals | Sim: 9, 10 or 11 | 122 of 143 displayed heals fall in 9–11 (48, 34 and 40); 0/28 at landing age 0 |
| Athanatos exit | Sim: attack slot +3. Observed: +3, rarely +4 | 164 at +3 and 3 at +4 |
| Matomenos wander | Within three tiles, one tile a step, idle start about 1 in 8 | 324/324; 2,937/2,937; 948/7,780 (12.2%) |
| Matomenos exit | Observed: max(transfer, last step + 3) + 2, with the transfer at spawn +40 or +41 by actor order. Sim: transfer at +40, as it registers the add after Verzik, so removal at +42 at the earliest | 188 positive-HP solo exits before Phase 3: 178 fit +40 and 10 need +41; removal at +42, +43 and +44 in 114, 25 and 49 |
| Blood | Protection read at windup; 75% of eligible turns | 1,278 |
| Phase 3 transition | Transition form +2 at (29,23), active +6, first player attack +7, first boss attack +12 | 47/47 |
| Players inside the new Phase 3 footprint | Allowed | 7/47 solo, 11/93 duo |
| Phase 3 cardinal hold | She holds while the tank is cardinal | 9,783/9,783 |
| Phase 3 escape from underneath | Single cardinal steps, east, north, west and south 37, 35, 31 and 30 times against 1,417 holds; never diagonal | Blert set |
| Basic projectile timing | Damage on the predicted tick | 237 ranged, 651 magic |
| Protected cap | 16 before enrage, 17 after | 1,474/1,476 |
| Web walk, pushes and hold | Direct walk, predicted pushes, no move before +30 | 316/316; 37/37 Normal and 39/39 Hard Mode; 9,273 frames |
| Web volleys | 27 volleys of three in tob-normal-mage-packet-data-1.txt; flight 30 × floor(d/2) cycles | 330/330 |
| Web expiry | +14 | 75/81 |
| Yellows | She holds through +13 and can be attacked from +14; cover uses the pre-move tile | 65 |
| Green ball | Lands at +8; 74 at 99 HP; overheads do not matter; cancelled after her death | 13 cases, 8 under Protect from Missiles and 4 under Protect from Magic |
| Tornado movement | The 2:1 axis rule | 27,881 Normal Mode steps |
| Tornado movement through Verzik | Direct steps through her footprint in every state | 1,452/1,452 Normal Mode entries (solo 210/210), Hard Mode 3,747/3,749 |
| Tornado spawns during the spin | None inside her footprint from the spin tick through +29 | Normal Mode 0/151 openings and 0/11 replacements, Hard Mode 0/294 and 0/76 |
| Tornado removal at the morph | All leave on the bat tick | 560/560 |
| Enrage onset | On a tick when she takes damage | 43/44 solo, 43/43 duo |
| Bat | Six ticks; room completion and loot at morph +6 | tob-normal-mage-packet-data-1.txt t2798 |
| Audio and dialogue | Area sound IDs, ranges and delays match the packet captures. Player hit cues follow the A–P client logs, one 4021 or 4022 for a multi-hit attack, where the packets send one per hit (open) | `src/audio/verzikAudioRules.ts`; the hit-cue difference covers 21 Normal and 60 Hard Mode multi-hit packet ticks |

## Phase 2 replay checks

In A–J, using the recorded facing target reproduces all 238 cabbage arrival times. Using the
recorder's tile alone reproduces 183 of the 224 volleys that mark that player. Starting from the
captured angle and facing the recorded pre-movement tile reproduces the commanded angle and first
client-cycle turn in all 238 volleys. A:t92 distinguishes angle rounding near a half-turn.
The [full replay party checks](#replay-party-checks) extend the timing comparison to A–P.

Feeding the recorded marks and landing ticks into the playable Phase 2 damage resolver reproduces
all 59 urn exposures, including 35 step-offs. It avoids urn damage on all 20 same-tick entries.
One of those entries has a separate splat on a recorded Nylocas impact tick.

The [full recording backtest](#full-recording-backtest) follows the recorder's current gear and
prayers and excludes confirmed divine super combat hits from the damage score.

A separate comparison uses only the pre-red periods of S1–S11, with 16 paired seeds each.
Each trace feeds in the recorded player's tiles and overheads. The driver clears a surviving
Athanatos ten ticks after it lands to let both builds reach repeat summons without replaying
weapon switches. It estimates recorded bolt windups from the attack labels and flight delay.
The revised build matches 1,358 of 2,000 inferred lightning slots, up from 1,176, and 1,279
of 1,936 positive HP-change ticks, up from 1,105. It spawns 554 purple casts compared with
458 before and 576 in the observed traces across all seed pairs. Those comparisons include
random cast choices and measure tick agreement independently of damage amounts.

A follow-up reran both builds with 16 paired seeds across the same pre-red windows. Damage
tick matches rose from 1,282 to 1,512 of 1,936, and extra damage ticks fell from 1,480 to 1,246.
The freely selected purple casts matched 63 and 70 of the 576 recorded purple windups,
respectively. A separate pass supplies the purple decisions on their recorded windups and lets
the simulator select the other attacks and resolve their damage. In that pass, matches rose
from 98 to 115 of 121 HP-loss ticks, and extra ticks fell from 59 to 22. Early Nylocas damage
accounts for 18 of the removed extras. Most remaining extras are lightning. Fourteen coincide
with an observed Redemption proc, which can turn incoming damage into a net HP gain.
Six observed HP losses remain unmatched in this comparison.
[Redemption](https://oldschool.runescape.wiki/w/Redemption)

S1:t509 and S5:t346 lose 10 HP as Attack, Strength and Defence rise from 99 to 118,
consistent with divine super combat potion use. The other four losses fall exactly at
Spellbook Swap +3. The table gives the simulator's lightning impact without a stall and
the recorded HP-loss tick. The Blert spell table specifies a three-tick stall for the
recorded spell. These samples support treating the later HP updates as player-side delays
when comparing the boss's timing.
[Blert spell schema, MIT, aa1a94d6](https://github.com/blert-io/plugin/blob/aa1a94d624c4079e68379f56b57a67e1a2f0c8a1/src/main/resources/spells.json) · [Animation stall](https://oldschool.runescape.wiki/w/Animation_stall) · [Divine potion](https://oldschool.runescape.wiki/w/Divine_potion)

| Replay | Spellbook Swap | Predicted lightning impact | Recorded HP loss |
| --- | ---: | ---: | ---: |
| S2 | 384 | 384 | 387 |
| S5 | 379 | 380 | 382 |
| S10 | 472 | 472 | 475 |
| S11 | 494 | 494 | 497 |
| H1 | 467 | 467 | 470 |
| H3 | 415 | 415 | 418 |
| H11 | 358 | 360 | 361 |
| H14 | 387 | 389 | 390 |

With the same recorded purple decisions, excluding identifiable potion damage gives
115 of 119 exact pre-red HP-loss ticks in the first set and 96 of 101 in the additional
runs. Accounting for the recorded swap windows in the comparison gives 119 of 119 and
100 of 101. The playable sim resolves lightning at arrival. H11:t499 is an isolated
10-HP loss with no nearby predicted impact or reported stat increase.

Seven additional runs have post-red attack labels. Together with S4 and S9, these
match all 52 red summons after triggering the first summon at the recorded crossing.
The next ordinary turn is +12. Feeding in the recorded blood decisions matches 9
of 25 positive HP-loss ticks after the first red. Several of the losses are isolated
10-HP changes. Lightning labels still differ even at short range, including S4:t705,
H5:t732 and H8:t666. The public traces omit the projectile and hitsplat sources used
to distinguish these sequences.

Blert can label a turn from a projectile still in flight from the previous attack.
H8:t658 is labeled as an urn, but three Prayer points are lost with Protect from
Magic active. The earlier urn at t654 is still due to land then. H5:t660 shows the
same conflict with a five-point drain after the urn label at t656. Both cases
support blood casts on the new slot. Reconstructing the uncertain cast labels using
projectile duration, prayer drain and the existing four-urn rotation, then replaying
the inferred blood decisions, gives 17 of 25 HP-loss ticks and two extra ticks. S4 loses
10 HP at t646 with all three melee stats already at 118. They stay boosted past the
initial t276 dose's expiry and return to 99 together at t1146, exactly 500 ticks after
the loss. This fits a divine super combat re-dose. Excluding that loss gives 17/24.
[Divine super combat potion](https://oldschool.runescape.wiki/w/Divine_super_combat_potion)

At H14:t729, Spellbook Swap also shifts the observed 11-HP loss to t732. Applying
the same stall adjustment as before reds gives 18 of 24 matches and one extra tick.
Five of the remaining losses are 10 HP. H11:t712 is the remaining 11-HP loss.
From the pre-move tile (31,32) at t708, lightning would arrive four ticks later
at t712. A blood flight from the t704 turn could still be visible to the tracker at
t708. The replay labels t708 as blood and t712 as lightning, and has no HP loss
at t716. This leaves the earlier launch consistent with both the tracker and the HP
changes.
This measures how much of the mismatch a plausible cast sequence can explain.
S4:t593–705 still has only three visible urn labels between two short-range bolts
with corresponding HP losses, so this replay needs direct projectile evidence.
[Blert's Phase 2 tracker, MIT, aa1a94d6](https://github.com/blert-io/plugin/blob/aa1a94d624c4079e68379f56b57a67e1a2f0c8a1/src/main/java/io/blert/challenges/tob/rooms/verzik/VerzikDataTracker.java)

## Phase 3 replay comparison

An earlier movement comparison starts at the recorded Phase 3 morph, feeds in the recorded tank's
tile before movement each tick and applies the observed enrage tick. The later pursuit build
matches 393 of 681 movement steps, 964 of 2,246 boss positions, 164 of 215 basic slots and 26 of 45
special slots. The previous pursuit rule matched 157 moves, 727 positions, 163 basic slots and 27
special slots using the same inputs. The [replay party checks](#replay-party-checks) supply each
projectile recipient's tile separately from the tank's tile.

Providing the recorded boss anchors as well matches all 215 basic slots and all 45 special slots.
That comparison isolates rotation from pursuit, including the travel time to the web anchor. It
matches 97 of 215 attack styles with the sim's seeded RNG. An independent comparison of the live
projectile constructor against recorded styles and anchors matches all 315 magic and 349 ranged
flight timings and geometry, an earlier subset of the 915 basic projectiles in A–P. Driving the sim with the recorder's tile and its own attack selection
matches the ticks of 27 of 113 damaging splats, with 192 in the sim. The capture recorder and
Verzik's chosen tank can be different players, and the solo sim targets the recorder in this run.

Resetting Verzik to the observed position before each turn isolates individual pursuit decisions.
The shared combat movement matches 1,870 of 1,877 ticks when the inferred tank begins outside the
footprint, including 453 of 460 movement steps. Underneath the boss, the four escape directions
occur 44–54 times each among ticks with an observed target. The player's target in the
end-of-tick snapshot tracks whether Verzik held position, but the preceding snapshot's target
matches poorly. Those frames leave the attack-click timing that triggers a hold unresolved.

In 49 overlapping ticks where the recorder remains Verzik's target, the last recorded
interaction before the tick snapshot distinguishes all 49 holds or escapes. Two holds
follow a new attack click on Verzik. The other 47 ticks follow walk or inventory clicks
and the boss steps off. This comparison excludes the web walk, spin and yellow hold,
and determines whether Verzik steps, with the escape direction left to the movement rule.

Across 22 solo replays, the comparison supplies the recorded true tiles, gear, boosts,
and first tornado tick. It assumes attack intent when under the boss because the public
recordings omit clicks. Verzik's position evolves through the run. Yellow pool spawn records
identify the yellow slots when attack labels disagree.

| Measured | Before style selection updates | Current |
| --- | ---: | ---: |
| Boss positions | 7,929 / 8,155 | 7,929 / 8,155 |
| Movement steps | 582 / 610 | 582 / 610 |
| Basic attack slots | 747 / 747 | 747 / 747 |
| Identifiable special slots | 159 / 159 | 159 / 159 |
| Nylocas spawn tiles | 47 / 47 | 47 / 47 |
| Net HP-loss ticks with a simultaneous sim hit | 257 / 544 | 267 / 544 |
| Simulated ticks with incoming damage | 541 | 559 |

The last two rows use one paired seed with random attack styles and hazards. Across eight paired
seeds, same-tick overlaps average 246.4 before the changes and 249.4 after them. Extra simulated
hits average 282.1 and 278.5 respectively. Of the 277 unmatched HP-loss ticks on the original
seed, 103 have a predicted basic impact for which the sim picked a different style at windup.
Three have the same style and a different landing tick. Fifty-two have the same style and
landing tick without a positive hit. The other 119 have no predicted recorded basic impact.

The public replays record net HP changes, which can include healing and self-damage. Among
losses outside predicted basic impacts, 12 fit a Spellbook Swap stall. S3:t789 shows a magic
windup, Swap at t791 and the 11-HP loss at t795, two ticks after the normal impact. Forty-two
other losses in green-ball windows fit the locator orb's ten-point drop or its one-HP floor.
The timing and amount support these explanations. Individual hitsplat sources remain absent
from the solo export. [Spellbook Swap](https://oldschool.runescape.wiki/w/Spellbook_Swap)

All 47 still-unattributed 10-HP losses leave Attack, Strength and Defence unchanged at 118.
P:t7 loses 10 HP as a divine super combat potion changes from two doses to one, with no
recorded change to any of those stats. The solo exports omit inventory changes. A single
stat snapshot at full boost leaves the cause of a 10-HP loss ambiguous.
[Divine super combat potion](https://oldschool.runescape.wiki/w/Divine_super_combat_potion)

Supplying the observed basic styles matches 272–327 of the 544 HP-loss ticks across four
seeds. Damage rolls remain random in that check.

All 43 observed yellow landings start with the solo player on the recorded pool. With
that tile supplied and the same combat rolls, simulated damage ticks fall from 559 to 517.
The 267 matches hold. The [H8 tornado contact](#tornadoes) accounts for the only positive
HP loss on a yellow landing.

A separate check uses the recorded styles and source tiles to identify possible basic impact
ticks. Among ticks with a single basic due, usable HP data and no net heal, 123 of 340 ranged
and 295 of 369 magic impacts have a positive HP loss. The current formula with recorded gear
and boosts expects about 139 ranged and 309 magic positives. Sampling gear one tick before
impact instead of at windup changes those estimates to about 137 and 308. The HP deltas can
include self-damage and can hide hits when healing overlaps, so the comparison does not settle
the accuracy roll or the equipment check tick.

The recorder's equipment and prayer snapshots in A–P give 194 isolated basic impacts with
direct hitsplats. Ranged shows 43 positive hits in 109 opportunities and magic shows 68 in 85.
Including Zeal and the other defensive boosts, the model expects 42.6 ranged and 70.2 magic
positives at windup, or 42.7 and 70.2 from the pre-impact snapshot. Only one ranged attack
changes expected hit chance by more than two percentage points between those snapshots.
This check leaves the equipment sampling tick unresolved.

## Full recording backtest

The 16 full team captures A–P are the primary evidence for shared combat rules. For each rule,
the backtest supplies its recorded inputs and compares the result with the observed outcome. A
1:1 match applies to the measured result, such as a mark's tile or a projectile's arrival tick.
The solo encounter uses the same range, flight and exposure rules with the solo player as the
target. Mechanics that explicitly depend on player count, such as Phase 2 lightning chains,
have their own solo behavior.

### Replay party checks

The backtest registers each teammate as a replay-driven NPC and places them at their recorded
pre-movement tile. In Phase 2, it supplies the recorded windup. For cabbages, it uses Verzik's
recorded facing to identify the primary target, then derives the marks and their shared arrival
tick from the actors' tiles. The recorder keeps their own tile and protection prayer. The
engine's urn hazard resolver checks whether the recorder takes damage on a predicted mark.
The committed regression replays the A:t136 volley below this way, with a recorder-only control;
the other rows are from the full backtest, not the committed tests.

| Phase 2 check on the same recorded windups | Recorder only | Replay party |
| --- | ---: | ---: |
| Cabbage arrival ticks matched | 281 / 333 | 333 / 333 |
| Cabbage marks matched across the party | 333 / 1,315 | 1,315 / 1,315 |
| Recorder's cabbage damage ticks matched | 31 / 43 | 43 / 43 |
| Extra cabbage damage ticks on the recorder | 9 | 0 |

A:t136 gives a concrete example. Verzik faces a teammate three tiles away and the entire volley
lands at +2, including the cabbage aimed at the recorder five tiles away. The same distance rule
gives +3 when the recorder is the only target. The selected actor also gives the correct
bounce-versus-projectile range check on all 645 windups with a resolvable target. The observed
target's distance reproduces all 239 checked first-leg lightning, blood and purple arrival ticks.
N:t136 has no resolved first lightning target.

In Phase 3, the roster uses the recorded tank for the melee eligibility check and each
recipient's tile for their projectile. All 19 recorded melee windups have an eligible tank
after Verzik's step. The recorder would have qualified on nine. The flight rules reproduce all
893 basic projectile durations in the recorder's active combat windows, including all 202
aimed at the recorder. Across the wider A–P capture windows, all 915 measured basic projectile
geometries match when given their recorded origins and targets.

Separate checks with recorded placements reproduce all eight web snap ticks and all 40 yellow
cover and audiovisual outcomes. In H:t421–429 the recorder is the sole survivor. Verzik commits
two overlapping ranged flights on the five-tick cadence, landing a zero at t427 and a 17 at
t429. The regression supplies those windup tiles and controlled rolls to reproduce the miss
and protected maximum hit.

### Solo simulation driven by the recorder's inputs

This diagnostic supplies the recorder's tiles, gear, Defence and Magic levels, overhead and
boost prayers at the observed phase boundaries. The solo encounter chooses its attacks and
rolls damage independently. The comparison runs until the recorder dies or the phase ends.
It excludes one 10-damage splat per verified divine super combat sip. The drink click and the
inventory change on the damage cycle confirm five exclusions in each phase. A damage match
here means any positive hitsplat on the same tick.

| Solo run compared with the team timeline | Phase 2 | Phase 3 |
| --- | ---: | ---: |
| Attack on the same tick | 682 / 682 | 239 / 316 |
| Same attack on the same tick | 443 / 682 | 106 / 316 |
| Positive hitsplat on the same tick | 46 / 97 | 31 / 135 |
| Extra positive hitsplat ticks | 158 | 193 |

These counts locate divergences caused by party movement, target selection and independent
rolls. Accuracy of the shared rules is measured by the replay party checks above.

### Phase 2 differences

The 51 missed ticks include 18 cabbages, 15 lightning hits (10 first legs and five jumps),
10 Nylocas explosions, four bounces, three purple landings and one blood spell. On 11 of the
18 missed cabbage ticks the sim chose a different attack at windup. The other seven cabbages
were due one or two ticks later in the sim because the recorded volley used the distance to
another player. Supplying the recorded marks and arrival ticks also reproduces all four purple
exposures in the comparison window.

Lightning accounts for 67 of the 158 extra ticks, blood spells for 31, cabbages for 21, bounces
for 20, Nylocas for 13 and purple landings for six. In a team fight, the recorder can take a
later lightning leg or avoid a blood spell aimed at a teammate. In solo, the recorder is
Verzik's target for both casts.

### Phase 3 differences

Of 104 missed damage ticks, 89 are isolated magic or ranged hits. The sim chose a different
attack for 44, used a different flight from its boss position for 23, had no windup on the
recorded tick for 13 and rolled zero on the correct impact tick for nine. The other 15 include
Nylocas, melee, tornadoes, web expiries and overlapping hits.

Of the 193 extra ticks, 140 carry a basic projectile and 18 carry a melee hit, one alongside a
Nylocas explosion. The others are 11 yellow blasts, 10 Nylocas explosions, seven tornado
contacts, four green balls and three web snaps.

On the review branch, supplying the boss's before- and after-movement tiles while retaining
the recorder as the recipient matches all 316 attack ticks, 175 attack types and 63 positive
damage ticks. Also supplying the recorded styles makes all 194 isolated basic attacks resolve
on their recorded impact ticks, including attacks that roll zero. The same-tick positive damage
count is 84–95 out of 135 across eight seeds. The
[isolated hit-rate check](#phase-3-replay-comparison) compares observed and expected damage
frequency across those attacks.

### Solo comparisons

Public solo exports provide a separate check of attack cadence, HP changes and the mechanics
specific to solo. They have less detail about individual projectiles and hitsplats than A–P.
The [green-ball check](#green-ball) reproduces final HP in all 24 observed Redemption endings
when given the same-tick self-damage assumption.

In solo Phase 2 before Reds, 16 seeds per recording give 2,779 of 3,520 HP-loss tick matches
and 2,723 extra simulated damage ticks. Most extras come from lightning or Nylocas. Providing
the observed purple summon decisions gives 211 of 220 direct tick matches and 57 extras,
including 53 lightning ticks. Of those, 41 coincide with Redemption and eight align with the
Spellbook Swap stalls described above. Treating those as recorded healing and delayed HP updates
gives 219 of 220 matches and eight unexplained extra hits. H11:t499 remains the unmatched loss.
The Phase 2 Nylocas movement check matches 389 of 392 decisions, including all 171 observed
steps. The three differences are moves the sim starts one tick early. In the nine post-Reds
traces with attack labels, all 52 red summon ticks match when the first summon is supplied.
The reconstructed attack sequence matches 17 of 24 net HP-loss ticks after excluding the
S4 divine potion loss.

H2R's recording shows the throne departure and pillar collapse, then the solo player
stepping back between Scythe hits in early Phase 2. The first two Reds waves each produce
one Matomenos. They start about 26 seconds apart, consistent with the 44-tick interval in the
replay exports. In Phase 3, Verzik launches webs from the middle while the player attacks on the
move. One tornado appears at the enrage transition alongside Verzik's overhead line.
[Phase 2 opening](https://www.youtube.com/watch?v=ARld7EBuvjo&t=203s) ·
[Reds](https://www.youtube.com/watch?v=ARld7EBuvjo&t=369s) ·
[Webs](https://www.youtube.com/watch?v=ARld7EBuvjo&t=598s) ·
[Enrage](https://www.youtube.com/watch?v=ARld7EBuvjo&t=744s)

### Natural HP transitions

Subtracting damage and adding healing from the group boss hitsplats gives all 16 first Reds
windups on the first boss turn whose previous frame is at or below 35%. All 16 first tornado
spawns fall on the same tick as the first calculated HP at or below 20%. Completed Phase 3
kills in three-player groups require 2,627–2,628 net damage including the final splats,
consistent with the 2,625 HP scale used by the simulator. [Normal Mode scaling](https://oldschool.runescape.wiki/w/Theatre_of_Blood#Bosses)

Blert encodes both solo phases on its own 2,437 HP scale and periodically corrects its
estimate from the boss health varbit. Using its HP as a proportion of the reported maximum
matches the first Reds tick in 21 of 22 solo replays and the first tornado crossing in 20 of 22.
The remaining predictions are early by one Reds turn or five ticks for the tornado. They
remain unresolved at the resolution of the public export. [Blert HP table, MIT, aa1a94d6](https://github.com/blert-io/plugin/blob/aa1a94d624c4079e68379f56b57a67e1a2f0c8a1/src/main/java/io/blert/challenges/tob/TobNpc.java#L130-L143) · [Blert varbit tracking, MIT, aa1a94d6](https://github.com/blert-io/plugin/blob/aa1a94d624c4079e68379f56b57a67e1a2f0c8a1/src/main/java/io/blert/challenges/tob/HpVarbitTrackedNpc.java#L48-L64)

## Simulator checkpoints

A direct `/verzik` link without a phase opens on **P2**, regardless of the previously saved start.
Links can select `?phase=phase-three`, `?phase=webs` or `?phase=enrage` explicitly, and
`?phase=webs&hp=40` sets the Webs health percent. The hitpoints below are for raid scales up to three; the
[others](#scaling) take the same shares of theirs. **P3** opens on Normal Mode Phase 3 at 2,625
HP with the captured opener: her first attack six ticks after the active form spawns. With the
fight-start countdown on, the start holds on the spawn tick until GO, which runs the next tick, so
she first attacks five ticks after GO. **Webs** opens Phase 3 five tiles north of the web anchor, at
(29,26), facing south without a combat target. She walks in from +1, arrives on (29,21) at +5 and
spins at +6 under the first-spin rules; facing south, there is no far-side opener and the first
near-player volley is at +10. It opens at 27% health (709 HP) unless the player sets another
percent, from 1 to 100. Both are practice policies, not OSRS rules: real runs reach the first spin
after 69 ticks of basics and the Nylocas special, and teams usually reach it low, crossing the 20%
enrage during or just after the webs. At 20% or less she enrages on the first tick and keeps the
walk and spin on time. **Enrage** opens at 525 HP with its tornado on a fixed tile, (32,23), three
tiles north of the Phase 3 player tile (each partner's three north of theirs), and the first basic at +5. The fixed tile keeps the
opening independent of collision, which the run's opening actors are built before. An in-fight jump
to Enrage samples each tornado relative to its owner's current tile. **P2** opens with the throne departure
and pillar collapse, then starts the flying form at 2,625 HP with four-tick slots and continues into
Phase 3 six ticks after defeat. It includes urnbombs, bounce, lightning,
purple casts, the red summon and blood spells. The NPC Attack Timer skips the quiet absorption slot
before each repeat red summon. Urnbombs use a provisional 30–50 damage roll
to cover the observed 15–25 under ranged protection. The red transfers at +40, since the sim
registers it after Verzik, and is removed at max(+40, last step + 3) + 2, so at +42 at the
earliest; the Blert set also shows +41 transfers ([Red absorption](#lightning-and-nylocas)). The
model caps lightning at 14 for a lone player. [Jagex update](https://secure.runescape.com/m=news/minigame-tweaks-skilling-adjustments--more?oldschool=1) · [Solo Normal Mode example](https://www.youtube.com/watch?v=hVds9i_o46g)

Practice has in-fight jumps to P2 at 2,625 HP, Reds at 918 HP, P3 at 2,625 HP, Webs at the health
set for the Webs start (709 HP by default), and Enrage at 525 HP. Each jump replaces the fight at
once on the tick the command runs. The P3 jump
skips the Phase 2 exit, the transition form and the "Behold my true nature!" taunt: the active form
appears at once, targetable, with the same +6 opener as a P3 start, and a P3 jump during a natural
transition replaces that transition. The Webs jump opens as the Webs start does, and the Enrage
jump is unchanged. With the fight-start countdown on and the fight running live, every jump then
holds the new fight on its jump tick behind the same 3, 2, 1, GO as a fresh start, and GO runs the
next tick, so the openers keep their timing from GO: the P3 opener's first attack is five ticks after
it. A jump clicked while a countdown is already holding runs on GO's tick without a second count.
The jumps replace the encounter's actors and attack schedule while keeping the player's gear,
remaining supplies, stats, position and special energy, and a partner who has died stays dead. Movement binds from bounces and webs
clear for the tick after the jump, and a boss killed with the health control just before
the jump does not defeat the boss that replaces it. P2 jumps straight to the flying form.
Reds begins with the normal Matomenos summon on the following boss turn.

#### Practice switches

Practice's Mechanics group has three switches, all on by default and live during a run. They are
practice options, not game behavior, and none cuts short what is already under way.

- **Purple Nylocas** off: she never casts a purple, nor the combat Nylocas summon that comes with it,
  and takes her ordinary attack instead. One in flight or alive runs its course. Switched on, it
  returns through its usual cooldown and draw.
- **P3 Specials** off: each special's turn is a basic attack at her current speed, and the rotation
  still advances, so switching on takes up the next special after four basics. A web walk under way
  still goes on to its spin. The enrage tornado and speed stay, and a Webs start or jump still opens
  with its webs.
- **Verzik always targets you** on: with partners, her Phase 3 tank is the user from her first turn, however long
  they stay out of her reach, so that they can learn to tank. This departs from the recorded rules
  ([Her tank](#her-tank)), which hold when it is off. Switched on, she turns to the user at once; off, she keeps them
  until they have been out of her reach for ten ticks. Nothing else goes by it: green balls, webs, combat
  Nylocas and Phase 2 choose as recorded. A lone player is her tank either way.

The Phase 3 scheduler uses the captured basic intervals, the special order and the fixed special
recovery windows. It queues basic hits through combat and checks yellow cover and tornado contact
on the player's start-of-tick tile. Webs bind after player movement. The yellow blast, like Phase 2's
solo lightning, caps damage through the engine's shared tick-eat cap. Web throws take their cosmetic
launch delay outside the combat random stream, so it cannot shift combat rolls. Tornado spawns skip
her footprint during the web spin, and tornadoes move through it. The default Scythe preset wears a
Sanguine torva full helm, Radiant oathplate body and legs and an Amulet of rancour, and carries a
locator orb for the green ball.

The **ToB Mistake Tracker** is on by default and appears in Plugins only at Verzik Vitur.
It shows messages above the player for bounces, cabbage hits, melee mistakes, web binds
and tornado contact, each from the branch that applies the punishment: the bounce with its
knockback, a cabbage or tornado line only for a hit actually applied (not one a death earlier in
the same tick discarded), a web line with its bind, and a melee line for an eligible windup,
whichever style she rolled. A practice jump clears the player's line with the fight it was about.

No capture isolates a thrall's hits on Verzik or her adds. The simulator assumes they follow the
same target rules as the player's: they heal Verzik during the Reds absorption, deal a fifth to
Athanatos and deal nothing to Phase 3 during the web walk and yellow charge. Revisit this when a
recording shows a thrall hitting through one of those windows.
The infobox XP bonuses (30% in Phase 2, 57.5% in Phase 3) are not applied: the shared XP path has
no per-target multiplier, so combat XP against Verzik is the ordinary rate.
Phase 1, party behavior and the other raid modes are outside these checkpoints.
