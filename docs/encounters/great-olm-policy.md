# Great Olm — Policy

Design and UX policy for the Great Olm (`great_olm`) encounter:

- **Beta Badge**: Marked `isWorkInProgress: true` in `src/encounters/modules.ts` while the gaps in [open question 29](./great-olm-open-questions.md) remain.
- **Opening Camera**: A P1 start opens outside the Mystical Barrier at `[32, 31]` looking north into the chamber (`yaw: 0, pitch: -52, zoom: 220`), regardless of `Olm Wall`, so `Olm Wall = Random` (the default) is never spoiled before entering. Direct in-room starts (P2/P3/Head and `Start 4:1`) open at `[32, 38]` facing Olm's active wall (`East` at `yaw: 270`, `West` at `yaw: 90`), read from the run's state so a Restart that draws the other wall turns the camera to it.
- **Portrait**: The encounter configurer shows the same Great Olm model as the lobby statue, with the animated head, both claws and the crystal cave. The combat NPCs are invisible clickboxes.
- **Clickboxes**: Head (`7554`) binds to its posed animated LOC `29881` body sub-model (`32523`, underground faces stripped) so its tall `32709` cube never steals clicks from the hands; Left and Right Claws (`7555`/`7553`) bind to full 5×5 footprint boxes at their cache-scaled heights (`1.21` / `0.75` tiles) with `useBoundingBox: true` so the full 5×5 square above each hand is clickable without diagonal-triangle spillover.
- **Practice Controls**: Exposes setup choices (`Start at`, `Olm Wall`, `Element`), solo-drill aids (`Start 4:1 (Mage Dead)`, `Head FOV Overlay`), mechanic toggles (`Olm Attacks`, `Special Attacks`), debug triggers for the Crystal Burst, Lightning and Portal Left Claw specials (none for Auto-Heal), Prayer Spheres, Acid Drip, Flame Wall, Crystal Bomb and Life Siphon, and the `P1`, `P2`, `P3`, `Head` and `Head 50%` phase chips under the head's HP slider. `Olm Wall` defaults to `Random`, drawn from the run's seed, so a replay or retry of the run opens on the same wall. The head is full in every phase before the Head Phase (it is topped up to full every 10 ticks), so the chips are named by phase (`BossHpPreset.phase`) and show no HP figure; they replace the old `Full` / `50%` / `10%` HP chips and the `Jump to Phase 3` / `Jump to Head Phase` actions (the `jump-phase` command remains for recordings that issue it, and runs whatever is in progress, a transition included). Every jump rebuilds its phase from scratch on the current wall (the one chosen in setup, or reached by the phase transitions), so no tile the player stands on becomes unwalkable; from a P1/P2 head's fall to the rise the chips do nothing (the fallen head stays 2 ticks, untargetable, and then no Olm part is spawned) until the next phase rises, and likewise on tick 0 of a P1 start, before its parts appear; from tick 1 they work and rebuild the phase already risen. The chips also do nothing once Olm is defeated, as in every encounter (the engine's `applyBossHpPreset` exits when the boss is dead); use Restart instead. A jump leaves the player's debuffs as they are: a lightning bind or protection prayer lockout taken before it runs its full length. `Olm Attacks` off holds the head still (no turns or attacks) but keeps the 4-tick cycle running, so the Left Claw clench still works; it also stops falling crystals. `Special Attacks` off removes the Left Claw specials, elemental phase attacks, Head Phase Life Siphon and falling crystals (Head Phase and transitions) only: Prayer Spheres and the head's rolls behave as with it on, a picked elemental attack or a Life Siphon that rolls starting its cooldowns and a standard auto firing in its place, so the Prayer Sphere rate does not change (Life Siphon's roll comes before the sphere's, so it stays for that reason). A Flame Wall picked where it would fail, a Flame Skip, starts no cooldown, as with the toggle on. A Targeted Falling Crystals stream already running skips the drops due while it is off and keeps their 2-tick cadence. A debug sphere launches in the next NPC band through the normal sphere path (prayer sap and chat line included). The Crystal Burst, Lightning and Portal triggers spawn only the hazard, without the claw animation or the cast's chat line, so they work while the claw is down or hidden; the Acid Drip trigger likewise starts only the drip, without the spit or chat line, its first pool on the next tick, and like the Crystal Bomb and Life Siphon triggers does nothing while no head is spawned. Falling crystal windows follow Olm's 2-tick heartbeat (`0 mod 4` single, `2 mod 4` triple; [open question 14](./great-olm-open-questions.md)), while direct Head Phase practice starts and phase jumps open with the single crystal. A phase jump spawns the parts already attackable. A direct P2, P3 or Head Phase start, or a jump to one of them, gets its first head action 4 ticks in, not the 10 after a rise that the recordings show, since these start already risen; a P1 jump or `Start 4:1` start, also risen, keeps the recorded 7. Only a P1 start rises (P1 Opening). A tick-zero settings change that leaves the setup choices (`Start at`, `Olm Wall`, `Element`, `Start 4:1 (Mage Dead)`) as they were keeps the run as it stands, a phase chip's fight included; a change to any of them rebuilds the opening.
- **Head Attack Roll & Cooldowns**: Uses the empirically validated `1/3` (P1/P2) / `1/2` (P3/Head) special roll over the eligible elemental attacks, one picked uniformly (cooldowns counted in head attacks: shared `3`, 3-attack phase-start lockout, per-attack `6` / `10`, carried from P3 into the Head Phase). When it fails or none is eligible, Head Phase Life Siphon fires with `1/10` off its own `10`-attack cooldown, not held by the shared cooldown but starting it; the fallback is the simplest of three rules that fit equally, and its cooldown could be `11` ([open question 30](./great-olm-open-questions.md)). Then a `1/12` Prayer Sphere roll on the standard-attack / fallback branch (`20t` minimum spacing = `16t` cooldown, corroborated by `1,385` Prayer Sphere saps across 228 RuneLogs fights: `0` pairs at `<= 16t`, `8` at `20t`, `24` at `24t`).
- **Elements & Acid Phase** *(policy)*: `Element = Random` draws P2's element from those P1 did not use, since every observed live kill has different ones, and `Acid`, `Flame` or `Crystal` makes both that element; P3 and the Head Phase use every element. A P1 start sends its rise line as its parts appear on tick 1; any other start or phase jump that opens an elemental phase, being already risen, sends it on the next tick. Acid Spray's spit count is drawn from the counts seen in scale-1 solo kills (7–10), not the higher counts of larger raids, and its tiles by the stratified pick in the facts, taken as uniform within each stratum ([open question 30](./great-olm-open-questions.md)). Its pools land in the later delayed-action timing below, by choice. Acid Drip pools through cast + 20 in P1/P2, where live kills end it, rather than the + 21 and + 22 of the RSProx captures on Grid Master and Leagues worlds, and through cast + 24 in P3 and the Head Phase, where live kills split between + 24 (11) and + 23 (10) ([facts](./great-olm-facts-spec.md), [open question 30](./great-olm-open-questions.md)). Pools stay through a P1/P2 head fall and a phase jump clears them, as it clears every hazard.
- **Delayed-Action Timing** *(policy)*: the recorded group raids switch every few hundred ticks between two timings of Olm's delayed actions, and nothing recorded shows what selects one ([open question 14](./great-olm-open-questions.md)). Both also occur at raid scale 1 (RSProx `sub-843` shows the earlier, `sub-3282` the later, and `sub-3285` both); the simulator keeps the later one throughout by choice, the only one the solo P1 recording `cEhyuva1` shows (the solo kill `OeNrkmq8` shows both, its head seqs returning to idle after 3 ticks 181 times and after 2 ticks 12 times): a head attack or turn seq returns to idle `3` ticks after it starts (solo `133/133`), a Left Claw special seq `3` after (solo `19/19`), a Crystal Burst erupts at cast `+ 4` (solo `3/3`), a falling crystal lands `4` ticks after its wave, and Life Siphon pools are re-sent at cast `+ 3` and `+ 6`, a Flame Wall blocks at cast `+ 2`, its Fires come at `+ 4` and it expires at `+ 11`, a Left Claw clench or unclench seq returns after `3` ticks (`8/8`, `5/5`), and the rise seqs start `2` ticks after the parts appear, at a phase rise (`21/24`) or a `P3` claw's regain (`3/3`), the active LOCs `5` ticks after that, and an Acid Spray pool appears a tick after its spit's hit delay, `floor((end - 1) / 30)`. The other timing has `2`, `2`, `+ 3`, `3`, `+ 2, + 5`, `+ 1, + 3, + 10` (Flame Wall: observed in live kills, 44 of 98 distinct casts against 54 in the later timing; solo raids show both, `sub-3285` this one and `sub-3282` the later), `2` (`15/15`, `14/14`) and `1` (`38/43`, `kyaBh0bd@7966`), and sends each lightning bolt's graphic on its start tile and the next one on the cast tick (542/542 bolts; start tile only in 268/268 late-timing bolts), and shows an Acid Spray pool on its spit's hit delay itself. In the Crystal phase the later timing drops the first Targeted Falling Crystal at cast `+ 2` and detonates Crystal Bombs at cast `+ 11`, each shown from cast `+ ceil(flight / 30)`; the other drops at `+ 1` and detonates at `+ 10`, with each bomb shown a tick earlier (RSProx: every captured cast, matching the head seq's return to idle).
- **Flame Wall** *(policy)*: a player whose start-of-tick tile is a wall tile as the wall starts to block takes the hit and chat line on that tick, and the leap moves them at the end of the tick, after their own step, only if they are still on a blocking wall tile (as observed, [facts](./great-olm-facts-spec.md)); the game sends the forced move a tick later (RSProx `sub-820`). A player who stepped off keeps their walk. `Douse` follows the game's rule as observed ([facts](./great-olm-facts-spec.md), Flame Wall, Douse): the lowest-level spell of the player's spellbook they can cast at their current Magic level (standard: Water Strike, Bolt, Blast, Wave, Surge; Ancient: Ice Rush, Burst, Blitz, Barrage), cast from up to 10 tiles with line of sight, through the Fires, on the tick the player is in range, walking toward the Fire until then; else a water vessel, from a tile beside the Fire, a diagonal one included, after walking there; else the failure line, once a click, after walking beside the Fire, and nothing doused. The player faces the Fire every tick the Douse is pending and on the tick it resolves or fails, as while attacking (the engine's rule for every NPC interaction), and keeps that facing until moving; on a walk of more than one tick, which no recording shows, the player faces the Fire rather than their steps, as an attack's approach does. A Douse click drops the player's attack, which does not resume on its own, and it neither waits for nor sets the attack timer (observed). By policy a spell comes before a vessel when the player carries both (no recording has both), the first vessel in the inventory is used, runes are checked and not spent, as for every spell in the simulator, and a douse gives no XP (as observed). The vessels: Watering can(8) to (1), a dose a douse down to the empty can (observed); Vial of water, used up to a Vial (the maintainer's account of the game; no source); Water-filled gourd vial (the Wiki says it douses), left as an Empty gourd vial (policy: the Wiki does not say what is left); Gricoller's can (the Wiki says it douses), with its charges not modeled, so it never runs out (policy). Every vessel plays the watering can's seq and sound. Water Blast, Water Surge, Ice Burst and Ice Barrage, never seen douse, take their combat graphics on the observed timing; the ice spells their combat sounds, as Rush and Blitz do, and Blast and Surge the splash alone. **Humidify** (Lunar, level 68) douses a Fire in the game (stated by the Wiki, observed 5 times): it is the Lunar book's one douse spell, with the observed projectile `1669` and sound `3614`. By policy the projectile ends at the Water spells' height and the sound plays on the cast; the seq is the spell's own (`6294`). What stays open is [open question 31](./great-olm-open-questions.md). Fires cannot be attacked; a Fire gone or dead for any other reason still opens its tile, so the wall never keeps a tile with nothing on it to douse. A Deep Burn still in flight at a P1/P2 head fall is dropped, as Acid Spray's spits are; no recording has one. A portal may stand on a wall's tiles or in its corridor, and a warp onto a wall tile that already blocks pushes the player out of it, by a maintainer's recollection of the live game not yet confirmed by a capture ([open question 32](./great-olm-open-questions.md)). The push is the leap, by policy: on the warp's tick, with its damage, chat line and seq, the move at the end of the tick to the leap's tile (the warp has ended the walk, so the player is still there); a warp onto a wall tile before it blocks, or on the tick it starts to, is left to the wall's own leap. There is at most one leap a tick, so overlapping walls hit once, and the player never ends a tick inside a wall. A Crystal Burst never shoves the player onto a wall tile that starts to block on that tick, so the player is not moved twice in one tick; the game's order is unknown. The `Flame Wall` debug trigger casts on any row with floor room for both walls (`36..50`), ignoring head facing so it works with `Olm Attacks` off (on edge rows `y <= 35` or `y >= 51` it does nothing); a real cast additionally requires both wall rows (`corridorY ± 1`) to lie inside the head's current FOV (mid-room Flame Skip). Like the other triggers it sends no message of its own. It ignores the Flame Wall cooldown, so it can cast a wall while another stands. Where practice walls overlap, a tile blocks while any wall covering it has not had it doused, and a leap goes off the wall that still blocks it; where overlapping walls close both the tile outward and the corridor tile, a leap takes the nearest open floor tile instead, so the player never ends a tick inside a wall. Where the tile outward is not floor (the NE rock, or with `corridorY = 36` row 34 west and east of the entrance) the leap goes into the corridor, unverified ([open question 32](./great-olm-open-questions.md)).
- **Claw Fall Anchor** *(partly provisional)*: a claw's fall seq starts with its death processing, the engine's queued NPC death: on the lethal tick when another hit follows the lethal one in the claw's hit pass or is still queued, otherwise a tick later. The P1/P2 head fall, the P3 final stand and the Left Claw's grip follow on the first 2-tick heartbeat at least 3 ticks after it. The recordings settle the first two cases (54/54 and 31/32); for a death with a projectile still in flight they cannot show whether its hit was queued, and split 23 to 22 ([open question 14](./great-olm-open-questions.md)).
- **Portal Damage** *(maintainer's observation)*: the warp's hit at `T + 9` deals at most the HP the player had at the warp, so eating on `T + 9` survives a hit larger than that HP, as players do in the game. It stays environmental damage, not an attack by Olm (the game does not count it as NPC damage), and declares its calculation point instead (`EnvironmentalDamage.hpAtCalculation`, [tick eating](../architecture/tick-eating.md)). The HP is read at the warp, in the NPC band, before that tick's other hazards and queued hits land, as an NPC attack's is on its turn. No recording shows a warp larger than the player's HP followed by eating ([open question 33](./great-olm-open-questions.md)).
- **Targeted Falling Crystals Aura** *(policy)*: the red aura `246` goes on the target at all 12 of its nominal pulses (the cast and every 2 ticks to cast + 22). In the game other player graphics, such as a spell's casting graphic or a portal swap, can displace a pulse, though some start alongside it ([facts](./great-olm-facts-spec.md)); the simulator has no precedence rule and neither drops nor reorders pulses. The aura's seq `1055` lasts 67 cycles (cache 2772) against the 60 between pulses, so each pulse restarts it shortly before its end; how the simulator's cue player shows that overlap has not been checked in the browser.
- **Crystal Bomb Blast** *(policy)*: a detonation hits by distance alone (`15 * (4 - d)` within 3 tiles, Chebyshev). It is not blocked by a Flame Wall standing between the bomb and the player, and there is no head field-of-view check at the detonation: no recording or capture has a Flame Wall standing at any bomb's detonation, so whether a wall stops the blast is not established ([open question 34](./great-olm-open-questions.md)). Both Crystal phase hits are judged and dealt at impact, with no earlier calculation point, as live kills show who is in range changing up to the impact tick.
- **Crystal Bomb Sound Loops** *(policy)*: the bomb's sound `3120`, sent with its lob and timed to its landing, plays once. The game sends it with 5 loops (RSProx: all 81 bombs captured); the simulator's sound cues have no loop count, as with Leviathan's debris rumble ([audio sound IDs](../architecture/audio-sound-ids.md)).
- **Victory Cleanup** *(policy)*: on the head's death the simulator clears every hazard at once, with the cues already drawn; in the game hazards in flight play out, though not all of them still hurt: landed Crystal Bombs stay until their detonation tick and then go with no blast, unlanded ones never show, and a targeted crystal still hits on the death tick but no later ([open question 19](./great-olm-open-questions.md)). The simulator matches the game on damage, since its landing step runs before the death is adjudicated. The head's autos already in flight still land, as recorded (`gUS5-fHs@5354+1`, `ByLHHnoS@4818+1`). The fall seq starts with the head's death processing (queued, like the claws'); the exit (empty pocket, exit crystal, chat) comes 2 ticks after it and the chest 6 after it, when the win is declared, as recorded. The head's death decides the fight: a hit in flight that kills the player during that closeout ends it as a win at once (the engine stops with the player's death). Practice commands are refused through the closeout; Restart is the way back in.
- **Regeneration Bar** *(recorded)*: a P3 hand that is down shows its bar from 3 ticks after its fall seq to its regain, as recorded; the bar fills evenly over those 30 ticks, as the game sends it (RSProx: head bar `8` from fill 0 to 120 over 900 cycles, 5/5; [facts](./great-olm-facts-spec.md)). A standing bar goes on the tick the other claw's fall seq starts, as recorded. Where the other claw falls before the bar is due, the game still shows it until 3 ticks after that fall (4 recorded cases); the simulator does not show it then, by choice ([open question 36](./great-olm-open-questions.md)). It cannot be clicked, targeted or hit and is no part of the fight's HP. It goes at the regain, at the final stand and at the head's death.
- **Regained Left Claw Rotation** *(fitted, 3/3, 2 distinguishing)*: on a P3 Left Claw regain the special rotation restarts at Crystal Burst; the claw does not cast, grip or use up a SPECIAL step until its active object returns at regain + 7 ([open question 25](./great-olm-open-questions.md)).
- **Wall Objects** *(later delayed-action timing)*: a fallen part's object becomes the empty pocket 2 ticks after its fall seq; at a rise or a P3 regain the hidden object comes at once and the active one 7 ticks later (`+ 6` in the other timing). At the Great Olm's death the head's object becomes the empty pocket 2 ticks after its fall seq, as at a P1/P2 fall.
- **Part Removal**: a fallen part's NPC stays until its recorded removal tick (a claw 3 ticks after its fall seq, a head that rises again 2, the dead head 3; [facts](./great-olm-facts-spec.md)). A hit already in flight that lands on a dead claw before its removal shows a 0 splat, the engine's rule for a dead NPC. One landing on a fallen head the tick after its fall still damages it; it is untargetable from its fall but no recording shows a hit landing then ([open question 36](./great-olm-open-questions.md)).
- **Head Top-Ups** *(policy where noted)*: before the Head Phase the head heals its whole deficit every 10 ticks from 6 ticks after its phase's parts appear, as recorded ([facts](./great-olm-facts-spec.md)). By policy a risen run start or a phase jump counts its top-ups from its own tick (a P1 start's from its parts' appearance on tick 1); there is none while the head is fallen, nor from the final stand's tick on, so a hit landing on that tick stays (`ByLHHnoS@4679`, as recorded) and so does any damage since the last top-up ([open question 11](./great-olm-open-questions.md)).
- **Infinite Boss Health**: the aid holds both claws with the head, since their deaths end P1, P2 and P3, so each phase lasts until a chip picks another. It blocks the head's top-ups too: a head the slider has lowered stays there.
- **A Fresh Head's Auto Style** *(fitted)*: a new head draws magic or ranged 50/50, at each P1/P2 rise, the run start and every phase jump (a jump to the Head Phase included, since it is no P3 head carried on); the P3 head keeps its style into the Head Phase, and the `1/5` switch roll runs within a head's lifetime. The 50/50 draw is the simplest fit to the switches across rises ([facts](./great-olm-facts-spec.md)), not proof of how the game draws it ([open question 36](./great-olm-open-questions.md)).
- **Floor Hazard Objects**: practice can stack two hazards of one kind on a tile (a debug trigger on a standing one); one object of each kind is drawn per tile, and an erupting Crystal Burst's large crystals show over a later burst's warning.
- **Transition & Pre-Entry Alcoves** *(unverified)*: while waiting outside the Mystical Barrier, before Olm's P1 rise, and during a P1/P2 transition (from the last claw's death until the rise), both wall alcoves are closed since neither wall has Olm on it (and closing both before P1 entry avoids spoiling `Olm Wall = Random`); whether the game opens either one during a transition is not established.
- **Camera Shake**: the camera shakes while a transition's or the Head Phase's falling crystal waves come down ([facts](./great-olm-facts-spec.md)), derived from the snapshot's wave crystals so live play and a replay agree. Each wave draws a hashed random 2–5 per axis and each client cycle a hashed offset within it, as with Sol Heredit's landing ([Fortis Colosseum policy](./fortis-colosseum-policy.md)), since the client's jitter is not captured ([open question 35](./great-olm-open-questions.md)). With `Special Attacks` off no waves fall, so there is no shake. There is no setting to turn it off, as in the Colosseum.
- **Recordings**: Olm recordings from `replayVersion` 1 and 2, made before the specials, play back from their frames. Recordings before `replayVersion` 8 show their P1 starts already risen, and `replayVersion` 8 recordings start inside the chamber rising on tick 1; both play back from their frames and cannot be taken over. Every frame is read for presentation through one normalization (`olmPresentationState`), which derives the wall objects from the parts' states where a frame lacks them and treats missing hazards as none.
- **P1 Opening**: A P1 start (and its Restart) opens outside the Mystical Barrier at `[32, 31]` with empty wall pockets, no fight-start countdown (so the player can prep and enter at their own pace), and Olm dormant until the player clicks `Quick-pass` on the Mystical Barrier (`29879`). Crossing follows OSRS `p_arrivedelay` (1-tick pause after walking onto `[31..34, 32]`; immediate if already stationary there), walks `(x, 32) -> (x, 34)` as one two-tile step on `b + 0` with the dread spam line (`ctx.walkPlayerTo()`; drawn at walking pace over about two ticks), binds movement on `b + 1` (prayers, gear, and consumables remain usable; free to run north on `b + 2`), turns an idle player back to the barrier's center once that walk ends, and wakes Olm's seeded 4-tick room clock so the parts spawn on the run's wall at `b + 7..10` with the rise line, rise seqs and sound `3405` at `spawn + 2` (later timing), attackable from `spawn + 6`, and active objects plus the head's first action at `spawn + 7` (matching 46/46 captures across RSProx, outside.wiki, and RuneLogs; [open question 7](./great-olm-open-questions.md)). This lets players practice full solo 0-damage entries (running north to `[32, 44]` on `b + 2..b + 6`, reacting to East/West at `spawn`, reaching Pinky before `spawn + 7` to skip `AUTO_1`, and dragging Mage Hand on `spawn + 7`). Once inside the chamber (`y >= 34`), clicking the barrier is refused. `Start 4:1`, direct P2/P3/Head starts (which keep the fight-start countdown), and the phase chips open already risen inside the chamber at `[32, 38]`.
- **Natural HP regeneration**. Use the [shared engine default](./npc-regeneration-open-questions.md).
  A revived claw is newly registered and starts a fresh clock. The head retains its P3 clock
  when the final phase begins because the same actor stays registered.
- **Capture-Verified Audio**: `olmAudioRules` only maps synth/area sound IDs verified 1:1 against RSProx packet captures and the outside.wiki encounter recordings (the list and evidence are in the [facts spec](./great-olm-facts-spec.md); sounds with no graphic of their own, such as a Left Claw special's `1551`, come from Olm's own events) and OpenRS2 cache 2772 rather than guessing unverified IDs into `ALL_SOUND_IDS`.

## Training: the third cast of the 3:0 mage lap

**Our third cast differs from the tile pack's on purpose** (maintainer's choice). The Solo Standard tiles cast it from
`Mage Back` (East `[37, 43]`, West `[28, 45]`), the first tile out of his sight on the way back. The lessons run on toward
Pinky and cast on the way, and mark a tile three farther on: East `[37, 40]`, West `[28, 48]`, "Third cast" on the floor.

- **Why any tile will do**: as he acts, he faces the mage hand. From `Mage Back` on, the player is out of that view, so he
  turns to the middle wherever on the way they are, and the staff reaches the hand or drags them into reach on that tick.
- **Why farther is easier**: the next run, to Pinky, is one tick from the marked tile and three from `Mage Back`. Leaving a
  tick or two late then costs nothing, where from `Mage Back` one tick late is a claw special.
- **Why not all the way to Pinky**: that works too, and Guided and the Drill take it. But the staff on Accurate does not
  reach from there, so the cast drags the player two tiles back. The marked tile is the farthest that it reaches from, and
  is where the lap's first cast drags them to.
- **After a splash**: the same run, from `Mage Far`. It is longer, so the cast comes two tiles before the marked tile
  (East `[37, 42]`, West `[28, 46]`), in reach and out of his sight, and leaves on time.
- **What was checked** (`src/training/content/great-olm/__tests__/mageLap.test.ts`, `mageCycle.test.ts`): laps to the
  hand's death on both walls, 30 fights each with the claw specials on and off, the third cast made while running to each
  of the six tiles from `Mage Back` to Pinky. All six gave the same laps and casts on the same ticks (785 casts in 249 laps
  for each wall and setting), and Olm never attacked.
- "Move as Olm turns" still waits on `Mage Back` before its run, unmarked: from nearer Pinky a run a tick late would do as
  well, and its timing is what that lesson is about.

## Training: the 12:0 and 8:1 Shadow laps

**Our Shadow laps leave the 5 Tick Mage pack's route on purpose** (maintainer's choice). The casts, their ticks, the order
sign and the tiles 1, 2, 3, LR and the blank one are the pack's. Between them the lessons do two things differently.
Offsets count from the lap's Longrange cast.

- **Casts on the way back do not drag.** The pack runs all the way back to the blank tile or LR (or to 1) after each cast
  past the middle, out of the staff's reach on Accurate, so the next cast drags the player in and they run out again: West
  10, 35 and 45, East 10 and 25. The lessons stop at "Way back" (West `[33, 48]`, East `[31, 40]`), cast, and run on.
- **Runs past the middle go straight.** The pack crosses the room to `Mage Mid / Turn` (West `[28, 43]`, East `[37, 45]`).
  Only the row matters, so "Past middle" is on the same row in line with the blank tile or LR: West `[33, 43]`, East
  `[31, 45]`. One tile serves every such run on its wall.
- **Which drags stay**: a search of every route on the simulator's rules finds that the turns need the drags of 2, PULL, 3
  and 1 on the West wall (15, 25, 40, 50), and of 1 on the East (30), and no other. TANK (15) needs none, but it is cast from
  LR on Accurate and its drag is the start of the run past the middle, so avoiding it would only add a run.
- **1 is one cast, not two**: the pack's lap casts from 1 twice (West 45 and 50, East 25 and 30). The first is made on the
  way back, so it belongs to the part before it: 3 on the West wall, TANK on the East.
- **Why "Way back" is marked**: the West run on 36 has one tick to get out of his sight, so the cast before it has to be
  made on one of the last two rows the staff reaches. Elsewhere there is more room, and Guided and the Drill take it.
- **What was checked** (`src/training/content/great-olm/__tests__/shadowCycle.test.ts`): laps to the hand's death, 60 fights
  on each wall. Every cast left on its tick, with no attack but TANK's (1,030 casts West, 1,085 East). The pack's own route
  still passes, and no run has to start sooner than on it. `shadowAnswers.test.ts` tries the other tiles.

## Training: restarting the 3:0 mage lap

The lesson "Restart the mage cycle" (`olm-mage-recover`) teaches one way back into the 3:0 after it goes wrong. **No
recording shows it.** It is worked out in our simulator from mechanics documented elsewhere: Olm acts every 4 ticks, his
head's rows of sight, the 4-tick staff's reach, and a run of two tiles a tick.

- **The rule**: go back to the start (Pinky). When Olm turns or attacks, that is 4. Count 1, 2, 3 and click the mage hand on
  3, so the cast leaves on his next action. The lap goes on from there.
- **Why any of his actions will do**: from Pinky he is either turning toward the melee hand as the cast leaves, or
  already faces it. Either way the cast drags the player in and the next run gets past the middle in time.
- **What was checked** (`src/training/content/great-olm/__tests__/mageRecover.test.ts`): the rule alone, played out of
  every tick of three laps after four kinds of slip, on both walls and in two fights. With the claw specials off, as in the
  lesson, all 400 got back at the first try. Clicking a tick early or a tick late got back in none of them.
- **What it costs**: between reaching the start and the first cast leaving, he attacked once in 312 of the 400, twice in
  56 and not at all in 32. He never attacked again once that cast had left. The lesson says he may hit the player there.
- **The lesson's opening**: the first cast hits, the second is skipped on purpose, and the player is back at the start on
  tick 16 as he turns to the middle. The learner takes over standing still on tick 17, a 1 of the count, and he turns
  toward them as their cast leaves on 20. No earlier tick works: he only turns to the middle, rather than straight to the
  player, while they are still a step short of the start. A learner who lets that count go by can use any later one, and is
  then attacked as they wait.
- **Where it does not hold**:
  - With the claw specials on, 10 of the 400 lost the first try, each to lightning holding the player or a Teleport
    Portal moving them. Going back to count again worked in all of them, within 48 ticks of the slip.
  - Walking, or with no run energy: the later runs take too long. It never worked.
  - With the staff on Longrange: the first cast no longer drags the player in. It worked on every other count, where
    his next action is a free one, and not on the count the lesson opens on.
  - His free steps show nothing when he already faces the player and owes no attack, so there can be two of his
    actions between things to see. The count on screen goes on through them, and clicking on its 3 works all the same.
- These checks are for a lone player in the first phase. The later phases' attacks are not covered, and the lesson promises
  nothing about them.

The lesson "Keep casting until the hand falls" (`olm-mage-repeat`) repeats the lap the shorter lessons teach, on the
learner's own rolls. Read off his head, it kept Olm from attacking until the hand died in all 10 fights tried on each wall
(`mageLap.test.ts`), in laps of 12 ticks, 16 after a splash.

"Recover when a spell misses" (`olm-mage-splash`) is always a splash, and says so before it starts: telling a hit from a
splash is for the lesson above, which deals both. From the Second cast tile the player is in his view both from the middle
and from the mage hand. A hit on the hand settles that tie toward the hand; after a splash he goes to the middle
(`decideOlmHead`), where he still sees them unless they run farther. The learner makes the cast that splashes themselves, on
a pinned roll, so the lesson opens standing still and shows the splash and his stop on the same tick.

## Training: getting back into the 4:1 melee lap

"Get back into the cycle" (`olm-melee-recover`) teaches a learner still swinging at the hand. "Avoid the teleport and restart the cycle"
(`olm-teleport-portal`) and the lap lost to a Flame Wall (`olm-flame-wall`) come from farther away and restart at the start.
**No recording shows any of them.** They are worked out in our simulator from the same documented mechanics as the lap
itself. The checks are for a lone player in the first phase, with the mage hand down and the claw specials on. The lessons
promise nothing about the later phases or about teams.

**Back in step by what he does** (`src/training/content/great-olm/__tests__/meleeBack.test.ts`)

- **Why a lap stays wrong**: Olm's four actions and the lap both come round every 16 ticks, so a lap that is an action late
  stays an action late. Full laps alone do not fix it.
- **The rule**, by what he does while the player swings, before they reach Turn Olm:

  | He | The lap is | Do |
  |---|---|---|
  | attacks once, then rests | in step | go on with full laps |
  | attacks twice | one action late | swing once instead of twice there on the next lap |
  | uses his claw special | two or three late | step off the crystals; his next attack is a new lap's one attack |

  An attack that comes with the special, or after his rest while the player is still leaving, reads the same way: the
  special decides, and the late attack is the second one. Any hit taken on Turn Olm itself does not count: where neither
  swing damaged the hand he turns to the middle early and attacks there, and that lap is still in step.
- **Why one swing works**: a lap with one swing there takes 12 ticks, three of his actions, with the same swings a tick. It
  moves the lap one action sooner. Played when the lap is already in step, it breaks it.
- **Community guides agree in outline** (this lap is their "3:1"). For a hit and then a special they ask for two such laps
  where the lesson stays and uses his next attack. Both work, and the lesson's Drill passes both.
- **What was checked**: a learner who knows these rules and the lap, and counts nothing. From whole laps one, two and three
  actions late, through each of his specials (60 fights each, both walls), all 180 got back, 161 with no more than one fix.
  After every slip on every tick of a lap (384 fights), all got back, 299 with no more than one fix. One swing after a claw
  special as well, in place of the last row, got back in 36 of 60 from three late.
- **Against other rules**, in a wider run made once and not kept as a test (4,400 broken laps, the hand topped up):

  | Rule | Back in | At the first fix | Ticks |
  |---|---|---|---|
  | The lesson's | 100% | 94% | 31.9 |
  | The guides' three-way table | 100% | 96% | 33.2 |
  | Restart at the start on his claw special | 97.5% | 94% | 44.5 |
  | Full laps and nothing else | 50% | | 85.7 |

- **The lesson's openings**: the player has just run in and stands still, with nothing of his on its way, on the tick before
  his first attack. The hand has been left alone until then. The rolls are pinned to fights where every swing of the
  example does damage, no acid falls in it and the prayer stays up; the special in the example is Crystal Burst.
- **Where it does not hold as it stands**: Lightning holds the player, and may cost another lap. A portal has to be stood
  on first. Flame Walls, falling crystals and the later phases were not tried.

**Restarting on the claw special, from the start** (`src/training/content/great-olm/__tests__/meleeRecover.test.ts`)

- **The rule**: go back to the start (Pinky). When Olm uses his claw special, run to the hand (Thumb). When he next
  attacks, click the hand once, and play the lap from there. The special belongs to one step of his cycle, the one a lap
  starts on. His other actions do not tell the step apart: with Crystal Burst next, starting on it got back at the first
  try in 72% of the fights below, on his attacks in 40% and on his turns in 42%.
- **Why from the start**: Crystal Burst lands where the player stands. Someone waiting on Thumb has the crystals on the
  tile they need.
- **What was checked**: the rule alone, played out of every tick of a lap after four kinds of slip, on both walls, in
  three fights each: 384 fights with Crystal Burst as the next special, and 384 with Lightning. The first claw special
  gave the lap back in 277 and 252 of them. Going back and waiting again brought that to 379 and 374 within 110 ticks.
- **Where a try fails**, in all of those:
  - The special is a **portal**. It has to be stood on first, so that special never starts a lap.
  - **The first swing does no damage** (120 tries). Olm looks from the middle to the hand, or goes on facing it, only if
    a swing since the claw special damaged it. Otherwise he faces the middle and sees the player on Mage Mid / Turn. A
    whole lap has two swings before he decides, a restarted one has one.
  - **Lightning** holds the player on the way (70 tries).
  - **Crystals land on Thumb** (14 tries), when the special finds the player there or running over it.
- **Reaction time**: setting off up to two ticks after the special still works, with crystals and with Lightning on each
  wall, and three ticks does not. The wait for the special is at most two of his cycles, 32 ticks.
- **Swinging while waiting** is allowed and is not asked for. It got the lap back at the first special in 332 and 300 of
  the same fights, because a swing as he casts can count as well. The lessons leave it out to keep the rule to three steps.

**Taking the portal and getting back** (`src/training/content/great-olm/__tests__/teleportPortal.test.ts`)

- **What was checked**: his own portal in 40 fights on each wall, the player at the start as he casts it and running as
  soon as it shows. All 57 portals within ten tiles of the start were reached, and none of the 23 farther ones.
- After it, his next special started the lap again in 38 fights and the one after in 19: a player coming back from far
  enough off is found by his turn on the special step, and he casts nothing. The lap was finished at that first try in 55
  of the 57. Lightning or a swing with no damage spoiled the others.
- The lesson uses three portals on each wall, all within reach: near, across the room, and past the middle.

## Training: Acid Drip and Flame Wall in the 4:1 melee lap

"Step out of acid between swings" (`olm-acid`) and "Skip or escape a Flame Wall" (`olm-flame-wall`) each play one of Olm's own casts, on the
one attack he makes in a lap. **No recording shows either route.** The mechanics they rest on are documented
([facts](./great-olm-facts-spec.md)): which tiles a drip pools and when a pool hurts, the Flame Skip rows, `Douse`, and
when the walls end. The steps were worked out in our simulator, for a lone player in the first phase with the mage hand
down. The lessons promise nothing about the later phases or about teams.

They use natural casts from pinned seeds, not the practice triggers. A trigger casts at once, without regard for his
view, his turn or his cooldowns, so it can put up a Flame Wall where his own cast would fail.

**Moving through acid** (`src/training/content/great-olm/__tests__/acid.test.ts`)

- **The route**: swing on Thumb as he attacks, run two ticks out to "Step out" (East `[33, 43]`, West `[32, 45]`), and
  click the hand on arrival. The second swing, the turn past the middle and the swing after it stay on their ticks.
- **Why that tile**: it is off Thumb's row, so the way back starts no tick on a tile the way out touched. Straight out
  and back does. Several tiles near it work as well, and Guided takes them all.
- **What was checked**: eight fights on each wall. Between his attack and the turn, standing still was hurt on five
  ticks and stepping out on two. The same steps kept every swing on the next lap too, with no acid between its swings.
- **What it does not save**: the tick after each of the two swings. The first swing leaves from Thumb, where the acid
  landed. The second is hurt too if it leaves from Thumb, whichever way the player went out. From the four hand tiles
  beside it toward the start it is not, but no run from there makes him turn in time. The lesson does not judge these two
  hits. The drip lasts 20 ticks, so more hits follow after the turn and early in the next lap.

**Skipping a Flame Wall** (`src/training/content/great-olm/__tests__/flameWall.test.ts`)

- **The route**: after the opening swing, take his attack on "No wall here" (East `[37, 35]`, West `[28, 51]`). Swing on
  the way back, run to Thumb and make the second swing there.
- **Why not the 4:1 pack's Flame Skip markers**: on the East wall a Flame Wall still fits around the pack's `[36, 36]`.
  The West marker `[29, 51]` is on a row where none does. The lesson uses the nearest clear row on each wall.
- **What was checked**: every row from there to the middle that can be reached by his attack, under his own cast. Only
  the lesson's row had no wall. Two laps in a row in eight fights on each wall kept all eight swings and every turn with
  no wall up; the usual lap got one in all 16.
- **Where it does not hold**: it depends on the way he faces, so it is for the lap's one attack, as he faces the melee
  hand. It stops Flame Walls and no other attack. A failed cast is replaced by nothing.

**Getting out of a Flame Wall** (the same test)

- **The route**: put out the Fire beside you on the start's side, run through to the start, and restart on his next claw
  special as above. The lap is lost.
- **What it needs**: a watering can or another water vessel, or a water or ice spell. The course's own gear and Arceuus
  spellbook have none, so the lesson adds a Watering can(8).
- **What was checked**: on both walls, putting out the nearest Fire up to four ticks after it can first be clicked gets
  out unhurt, and five ticks late does not. Any of the 20 Fires works on the first tick, by what Guided asks after it.
- **After it**: the next claw special came on time in all 80 fights tried. The lap was finished at that try in 56 and by
  the second in 68. Every failed first try had a first swing that did no damage. The lesson's own rolls are pinned to
  fights in which it does damage, on the first try and the next.

## Teams

Choices for simulated partners where the [recordings](./great-olm-facts-spec.md#teams) do not settle it. The user fights
with up to three.

- **Raid scale** is the number of players at the start, or a larger one the user chooses, up to 7: from 8 he has a
  fourth phase before the Head Phase, which the simulator does not. A death does not lower it. It sets his health, levels,
  basic attacks' maximum hits and clench threshold. Everything else goes by the players in the fight, so a lone player at
  scale 5 is still targeted as a lone player.
- **The roles' supplies** are the same at every scale, and a longer fight outlasts them. Played without a screen, four
  fights each, a Melee Hand and a Head Runner won 4 of 4 at scale 3, 1 at 5 and none at 7. With a second Head Runner they
  won all 4 at each.
- **Acid Spray and Crystal Bomb** throw the same number at every scale offered. The recordings settle no growth through scale 7
  ([open questions 30 and 34](./great-olm-open-questions.md)).
- **Damage by scale** uses the community's formulas ([facts](./great-olm-facts-spec.md#olms-stats-by-raid-scale)) and an
  even roll up to the maximum. Defence and the hands' Magic use them too, unconfirmed by our recordings.
- **Both hands hit for the same damage**, with left and right tied: the head does what it does solo, turning to the other
  side, or left from the middle.
- **Prayer Spheres** with two or more players in view: one in 20% of casts, else two, never three.
- **A partner who dies** stays dead for the rest of the run. In the game they can come back.
- **What a partner does** is its role's own choice: see
  [the Head Runner](../architecture/simulated-partners.md#a-role-whose-job-is-where-it-stands) and
  [the Melee Hand](../architecture/simulated-partners.md#olms-melee-hand). Two of the Melee Hand's are not what most
  recorded players do: it crosses the room when nobody else does, and always in the Head Phase. With its "Melee Hand
  First" option off there is a third: in a team of three or four it kills the Mage Hand first. That it opens on the Melee
  Hand with the Elder maul, and with every special attack it has the energy for, is a choice. The recordings show only
  that teams open a phase with special attacks.
