# Doom of Mokhaiotl open questions

What the sources in [`doom-facts-spec.md`](./doom-facts-spec.md) do not settle about delve 8. Each
question names the simulator's choice, recorded as policy in [`doom-policy.md`](./doom-policy.md), and
the observation that would settle it. The encounter stays in Beta while any question marked
**teaches** stands: there the simulator could reward or punish a response the game does not.

Read so far: 27 distinct delve 8 Blert streams (BL), one RuneLogs combat log (RLG), six RSProx
transcripts (Grid Master and Leagues VI only, every tick of them), the Wiki at the pinned revisions, the
Wiki's own clips and two public delve 8 videos (watched, not stepped tick by tick). No uncut normal-mode video
has been stepped tick by tick yet; the most useful clip to collect is at the end.

## 1. The Rock Throw that waits 16 ticks

In 15 of 18 Rock Throws with no charge, his next turn came 12 ticks after the throw. The other three, and
one more just before a shield phase, waited 16 ticks. All four are in two runs (BL-N11 and BL-N21), and those
two runs' streams hold no thrown rocks and almost no projectiles, while every other stream holds both.
Nothing else in those runs looks different: the player was 2 to 7 tiles from him. **Choice:** 12 ticks always. **Would
settle it:** another run whose Rock Throws wait 16 ticks, recorded with its projectiles, or a clip of one.

## 2. His turn with the player beside him

**Mostly settled.** W-S: beside him he licks for up to 40. The packets settle when: his tongue clip is on 160
of his 161 turns with the player beside him (the other a Rock Throw) and on none of his 338 turns with the
player two or more tiles away, so he licks whenever the player is beside him on his turn (policy 3). Two
things stay open. In the one delve 8 recording where the player stood beside him on his first turn (BL-N14,
T0 + 6) he made no attack at all, and attacked 4 ticks later when the player had stepped away (one melee-style
standard attack was also recorded with the player beside him). And the tick
of the hit: in the packets the tongue's hitsplat shows the tick after its clip (160 of 160), and no capture
has the player's prayer change between the two ticks, so which tick judges the prayer is not known. The
tongue's accuracy cannot be read from them either: the transcripts are Leagues VI and Grid Master, where
unprayed standard attacks show zeroes too. **Choice:** the hit lands and is judged on the tick of the clip,
as the Inferno's melee hits do in this engine, and it never misses, as his projectiles do not. **Would settle it:** a
normal-mode clip or packet capture of a few tongue hits, one with the prayer switched between the clip's
tick and the next. **Teaches** the tick to pray on beside him, and no more than that.

## 3. How a rock picks its debris tiles

W-S names a 9 by 9 debris field, and the packets' shadows confirm it: every marked tile is within 4 of the solid
rock's, a throw's first rock marks 22 to 26 tiles in open floor and its second 15 to 20, sharing almost none
with the first (facts spec). The rule that makes those counts is not readable. **Choice (policy 4):** the solid
tile and 20 to 25 picks of the field, dropping any off the floor, under a standing rock or already marked by the
throw's other rock. **Would settle it:** more delve 8 splits, enough to tell a fixed count from a per-tile
chance.

## 4. The volatile earth count

22 delve 8 volleys: 14 to 27 nodes. **Choice (policy 5):** an even draw from 14 to 27. **Would settle it:**
more volleys, or a rule tying the count to free floor.

## 5. Acid per hit (settled from the packets)

Settled: four tiles a damage instance at delve 8, landing as a chain out from his edge (facts spec, "Acid
blood"; RSP: 1,999 sprays and 4,129 chained landings, none outside the rule), and how it burns: every tick a player begins on a pool, from the tick after the step
onto it, whatever their immunity, and never for a tile only run across (facts spec; an earlier reading, that an
immune player takes the step's hit alone, had counted ticks stood on pools between delves, where they do
nothing). The rule replaced a fitted strip, within his width and 7
tiles out, that about a third of the game's pools fell outside.

Also from the packets: against a wall on his spray's side its first tile is off the floor, no projectile is
sent to it and the chain goes on from it (20 of 20 sprays).

Still open: a first tile under a rock (no capture has one); and how a later landing is drawn when part of
its reach is closed. 51 of 52 such draws landed on an open tile, 20 of them with 19 or more of the 24 closed,
so it is not one draw that is lost when it falls on a closed tile; the one that sent nothing, in the arena's cut
corner with 8 tiles open by the floor the simulator knows, suggests a bounded number of tries or a tile
closed there that the simulator has open. **Choice (policy 6):** a rock on the first tile is treated as the
wall is; each later tile is an even draw among the open ones. **Would settle it:** more sprays from the
arena's corners, and one with a rock just outside his edge on his spray's side.

Also open: the tick his health runs out, on which the game's pools do not hit (4 of 4) and the simulator's do
(policy 6); and the demonic shield, where one Leagues capture has an envenomed player hit on both ticks stood
in a pool and another an immune player on none of five, with relics that could explain either. The simulator's
pools burn through the shield as they do outside it.

## 6. Larva spawns outside the shield phase

The recordings show a giant every three to four of his attack turns, not on a fixed count, and the packets
show each one 8 to 12 tiles from his centre, mostly 9 to 12, on the player's side. **Choice (policy 7):** a
spawn is possible every fourth turn, at even odds, 9 to 12 tiles out toward the player. **Would settle it:**
turn-by-turn spawn counts and tiles over more delve 8 runs.

## 7. Whether a larva's blast can take his last hitpoint

**Choice (policy 8):** it cannot. **Would settle it:** a kill by a larva blast, or a log showing a blast
hitsplat capped.

## 8. Attacking on cooldown

W-S: larvae and volatile earth "may be attacked on attack cooldown", demonbane and the Eye of Ayak then
incurring no delay; the melee punish "can be done whilst on attack cooldown" and overwrites it. Larvae and
volatile earth are settled from the recordings (facts spec, "Demonic larvae"; policy 9). Open: the punish.
Which attack goes through the delay, how often in a charge, and when its Strength bonus is read. **Choice
(policies 9 and 34):** the charge's first melee attack, once, leaving its own delay, with the bonus of the gear
worn as it launches. **Would settle it:** a frame-stepped clip of a punish made on cooldown, and one with the
weapon swapped before the hit lands. **Teaches** the fastest punish timing.

## 9. The melee punish kill's holy water

J-2025-08-06: up to 32 Hitpoints, 24 Prayer, 25% special energy. W-S: 28 Hitpoints, 14 Prayer. RSP-1164 and
RSP-3342 show seven splashes, prayer rising about 3 with each, 24 in all, which backs the Jagex numbers; the
Hitpoints and special energy are not readable there. **Choice:** the Jagex numbers, an even share a splash.
**Would settle it:** one log of a punish kill with the Hitpoints restore visible.

## 10. Whether the melee charge speeds up

W-S: the Doom "will also charge faster at higher delve levels". Every transcript sends a 390-cycle bar for
the melee charge on every delve, and the beam fires 13 ticks after the bar starts in all five fired charges.
**Choice:** 13 ticks. **Would settle it:** a normal-mode delve 8 charge from start to beam in a clip.

## 11. The earthen shield's cover (mostly settled)

The 24 July 2025 hotfix lengthened its protection by a tick. Settled from the recordings and the packets'
tint (facts spec): the cover is given on the shield's turns to a player who began the tick under it, and lasts
that tick and the next (77 of 77 waves). **Still thin:** that no cover is given on the tick the shield is
removed after arriving rests on two cases (one recording, one capture), and that the last wave's tick still
gives it on one. **Choice (policy 11):** as those cases have it. **Would settle it:** a clip of a player who
steps under a shield on its last full tick, with a wave landing on the next.

## 12. A double-hitting weapon on one node

J-2026-05-06 fixed one node counting twice. The engine kills a node with its first hit and reports its death
once, and the encounter counts a tile once. No double-hitting weapon is in the fixture yet, so no test drives
it.

## 13. Which rocks a run breaks

The recordings show fallen rocks under his new footprint breaking on the tick he moves, and a thrown rock
beside his centre surviving a run. **Choice (policy 10):** a run breaks every rock under each tick's end
footprint, except the one on his centre where the run ends. **Would settle it:** more runs that pass over
thrown rocks.

## 14. How long the burrow's grace period lasts (partly settled)

W-S names "a short grace period" as he burrows. Settled by the recordings for a broken shield: acid spares the
player from the break's own tick, through at least three ticks after it, and burns again from his burrowed
form (facts spec). Still open:

- the tick before his burrowed form, which no recording has a player in acid on. **Choice (policy 13):** spared;
- after his beam, whether it starts as he fires, as the beam lands or with the burrow clip. **Choice:** with
  the burrow clip;
- whether a larva's blast or a rock's debris is spared on the break's own tick. **Choice:** what fell due
  before his turn lands.

**Would settle it:** a hitsplat (or its absence) on a player standing in acid through a beam's ending.

## 15. A hit on him while he burrows (mostly settled)

Settled by the packets and the recordings: until his burrowed form his health is the shield's; a broken shield
lets no attack start on him; a shield his beam ended still resists and still loses health to demonbane (facts
spec). Still open:

- a hit already in the air when the shield breaks. No recording has one land in those four ticks. **Choice
  (policy 15):** it deals nothing;
- the charge bar and cancel clip the game sends with a demonbane hit on a standing shield after the burrow
  clip (one Leagues capture). **Choice:** not drawn;
- whether a heal reaches a broken shield. **Choice:** it heals him.

**Would settle it:** a normal-mode clip of a shield broken with a second shot in the air.

## 16. The Car Slam's damage (settled)

Settled by the packets: 25 to 39 on its own tick (RSP-1164 and RSP-1168, unreduced; facts spec). Kept here so
the numbering stays.

## 17. Where the player stands when he appears

He appears five ticks after the landing at the soonest, three after the first tick a landed player moved on
(RSP: 117 of 182 delves; W-S), and later when the prompt is left up. The recordings' players had often walked
by then. **Choice (policy 2):** the prompt counts as dismissed at once, so he appears on the run's fourth tick.
What the packets do not show is why 65 delves took a tick or more longer: a prompt dismissed late, or a player
who had not yet acted.

## 18. The owed Rock Throw with the player beside him

Before a volley one of his turns is a Rock Throw (16 of 16 windows). None of those windows had the player
beside him. **Choice (policy 3):** the lick comes first, so a player beside him can skip the owed throw.
**Would settle it:** a window with the player beside him.

## 19. What is not modelled

The Eye of Ayak's charges; what delves 1 to 7 leave behind (policy 1); the music (no
music in the simulator); the entry prompt (policy 2); the shield resisting a burn (35); the player's attack
dropping as his shield comes up (34); what larvae add to a broken shield's cost (29); a cap on a larva's leak (37).

## 20. When the volatile earth goes without a shield

With a shield the rest go two ticks after their death clip (facts spec). Without one, a single delve 8 volley
(BL) lost its nodes 25 ticks after they appeared, on the third wave; the packets have none at delve 8. **Choice
(policy 18):** they die with the last wave and go two ticks later. **Would settle it:** a delve 8 volley in
which no second node is destroyed, from a transcript.

## 21. Where the earthen shield rises (mostly settled)

Settled by the packets and the recordings: on the second node attacked, the tick after a node is destroyed
with two attacked (facts spec). W-E's "second volatile earth hit" reads either way; a playtester's report that
it goes by the click led to the check. Still open:

- the second node attacked destroyed before the first. Every recorded volley's first attack landed first.
  **Choice (policy 32):** the shield rises the tick after the first hit to land, on the second node attacked;
- the 3 of 15 recorded volleys shot one node after the other whose shield came one or three ticks sooner than
  the second node's hit by the logged tiles. The player's tile as the shot left may differ from the logged one;
- since when. A playtester recalls the shield once waiting for the second hit. The oldest capture here, from
  Grid Master, already has it rise before that hit.

**Would settle it:** a clip of a far node shot and then a near one. **Teaches** where the shield will be.

## 22. Debris after his death

A rock in the air at his death still splits and its debris falls (16 of 16), but no rock forms. No transcript
has a player on a debris tile after a kill. **Choice (policy 19):** it falls harmlessly.

## 23. The ground thrown up, and the split point

The ground graphics of a slam match the reach rule (policy 16) on about 98 tiles in 100; the rest are neither
always in nor always out. The rock's split point is about halfway from his centre to the player, the exact
rounding unread (policy 17). **Would settle it:** the server's rule, which no permissive source carries.

## 24. Attack delay around larvae

Settled from the recordings: a larva is attacked while the delay runs, demonbane and the Eye add none, and
another weapon adds its own (facts spec). Settled from the Wiki: the November 2026 change to attacks of a style
the larva prays against was reverted on 11 November (W-L, W-D), so they follow the same rule (policy 9). Open:

- whether the recordings bear that out: Blert does not record which style a larva took;
- how the game stops a second shot at a larva whose death is in the air (policy 21);
- the bows' delays in the counts are their Rapid ones; Blert records no attack style.

**Would settle it:** a capture attacking larvae of both kinds, with the right style and the wrong one, and the
Doom right after. **Teaches** how fast larvae can be cleared between shots at him.

## 25. The phase of his burrow shots

His shots keep one 2-tick clock through a burrow, but its phase does not follow the form change or his last
beam (6 or 7 ticks to the first shot, 20 burrows). **Choice (policy 22):** an even draw as he burrows.
**Would settle it:** the server's rule, or a capture tying the phase to another clock.

## 26. The acid a run opens with

The game's floor at delve 8's first tick is what the player's own delves 6 and 7 left; a run that starts on
delve 8 has no such history. **Choice (policy 23):** it is drawn, by the fight's spray rule, to the
normal-mode recordings' pool counts (four runs as delve 8 opened; ten delves for the per-delve ranges). Open:
whether his sides in successive delves are independent, how the count spreads for players slower than the
recorded ones, and the spread itself (5). **Would settle it:** more normal-mode recordings of delves 6 to 8
with their acid tiles.

## 27. Where larvae steer while he is burrowed

While he stands still every larva step in the packets is the path search's to his centre (1,973 of 1,973).
While he is burrowed 559 of 684 are, taking his centre as the packets last gave it; his place a tick or two
earlier fits fewer (533, 494), and so do the other tiles on his footprint's diagonal (415 to 491). He moves several tiles a tick
there and rocks fall and break around the larvae, so the order of his move, the rocks and a larva's step
within a tick is the likely cause. **Choice (policy 24):** his centre as it is on the larva's tick. **Would
settle it:** the server's order of those three within a tick.

## 28. The angles he is sent while burrowed

Of 69 eyes in the packets, 64 came with an angle within a unit of the one from his centre to the tile his
south-west corner would stop on, and of 59 angles sent after a run all were within a unit of the bearing to
the player; exactly equal in 43 and 46 of them when the angle is cut short rather than rounded, so the game's
arithmetic is neither. The other 5 eyes are unexplained. **Choice (policy 27):** the nearest unit. A unit is
under a fifth of a degree: nothing a player can see.

## 29. What a broken shield costs him

The rule (4, and 1 for every two ticks his shielded form stood) fits the normal-mode recordings from 26 to 40
ticks and one Leagues capture at 51. Open:

- what the game counts. The ticks from his shielded form to the break fit; so would a count from the turn
  that began the shield, or to the tick of the hit, with another constant;
- its limit is settled by the Wiki: 50 (W-S). One Leagues capture at delve 3 fits it: a hit of 50 that is not the
  player's, 7 ticks after a shield that stood 97 ticks broke, where the rule alone gives 52. Below delve 5,
  where no burrow follows, the picture is mixed: one normal-mode delve 4 shield fits the rule, and a normal-mode
  delve 3 one and a Leagues delve 4 one show no such hit;
- what larvae add. W-S also has them raise it, by about 3 each, marked as needing a citation. **Choice:** nothing;
- whether it can kill him. **Choice (policy 26):** never his last hitpoint.

**Would settle it:** normal-mode recordings of shields broken with and without larvae killed beside him, and of
one broken with him at very low health. **Teaches** little: a player gains a few hitpoints of damage by stalling a
phase that is costly to stall.

## 30. His clips for a volley at delve 8

The charge, its loop, the slam two ticks before each wave and the return to idle are read from one Leagues
capture's two volleys at delve 5, three waves each (6 of 6 waves). No capture holds a five-wave volley.
**Choice (policy 28):** the same rule at five waves. The camera's shake is unchanged, though those volleys
reset it a tick after the second and third waves and not after the first. **Would settle it:** a delve 8
capture, or a frame-stepped clip, of a whole volley.

## 31. Whether a larva can be bound

Scorching shackles is accepted on a larva here, as the fight's helpers are demons to the engine (demonbane's
rule on them needs it). No recording or capture has the special fired at a larva, and the Wiki's larva page
gives no freeze resistance either way. A playtester checked it in the live game: it does not hold a larva,
and its burn hurts one of another style. **Choice (policy 29):** as the playtester found. **Would settle it:**
a clip of the special fired at a larva that survives it.

## 32. The sides shield-phase larvae drop on

With him at the arena's centre the recorded drops fill its western half, from due north round to due south
(99 phases), in clusters about 5 tiles square; the four sides drawn here (south-west, west, north-west and
north, W-S) leave out the spots between south and south-west that 11 of the packets' 61 phases used. Off centre there
are 6 phases, 3 of them mirrored (policy 30), and none in a corner. **Choice (policies 7 and 30):** the four
sides, mirrored when they have no room. **Would settle it:** a refit of the side to the recorded clusters,
and recordings of shield phases after a burrow that ends in a corner.

## 33. Larvae that go before their 30 ticks

Four of the 27 recorded larvae that went with their health whole, away from his centre, went sooner than
their thirtieth tick: at 24, 24, 28 and 29. The two at 24 stood where he had been before he burrowed, and
went on the tick after his first run began. Nothing in the recordings says what took them. **Choice:** 30
ticks for every larva. **Would settle it:** a capture of a burrow with larvae on his old tiles.

## 34. Whether his change to the shielded form drops the player's attack

W-S lists it among the signs of the shield: "The player will stop attacking Doom after the transition". The
recordings do not show it plainly: of 29 players shooting him as the shield came up, 14 shot the shield on the
first tick their weapon was ready and 15 one to four ticks after it, which a new click in the weapon's delay
would also give. **Choice:** the attack carries on. **Would settle it:** a capture with the player's clicks
across the form change.

## 35. A burn or poison pulse, or a recoil, on him

A thrall's hit is settled: his shielded form is immune to it (W-D). W-S: the shield "can only be harmed with
demonbane weapons". The engine lands a burn or poison pulse without the encounter's hit rule, so it takes the
shield's health here (never its last point). No capture has a pulse on him. **Choice (policies 31 and 35):** the
damage is left as the engine has it; a pulse has no message and no sound of his being struck, restarts no
charge, and poison laid before the shield ticks through it. A recoil ring's hit is resisted by the shield and
restarts the burrowed charge. **Would settle it:** a capture with the Scorching bow's special, a poisoned weapon
or a recoil ring through a shield phase and a burrow. **Teaches** little: a few points of the
shield, and whether a burn keeps the burrowed charge down.

## 36. The tick of a heal held through a broken shield

A larva on his centre through a broken shield's five ticks is taken in on the tick of his burrowed form: the
player is hit on that tick in 3 of 3 recordings. His health reads higher one tick later in one of them and two
ticks later, together with the break's cost, in the other two. It is not known whether the heal itself is late
or only the reading, which follows his health overlay. **Choice (policy 15):** the heal lands with the player's
hit on the tick of his burrowed form. **Would settle it:** a packet capture of a normal-mode shield broken with
a larva on his centre, for the tick of the heal's hitsplat. **Does not teach:** the amounts are the same, and
at most two ticks apart.

## 37. Whether a larva's leak has a cap at delve 8

W-L caps the hit of a larva that reaches him at 12 "before delve level 8", and at 20, 30 for a giant, "after delve
level 8". It says nothing of delve 8 itself. **Choice:** no cap, so with enough Demonic Charge stacks a giant's leak
passes 30. **Would settle it:** a delve 8 leak with 20 stacks or more, or a giant's with 28. **Teaches** how much a
late leak can cost.

## 38. A punish that lands as his beam fires

A melee attack launched on the last tick of his charge lands on the tick he fires. W-S has the holy water come
"regardless whether the player was hit or not", and the 7 August 2025 change made it "guaranteed when killing the
boss during the melee punish phase" (W-D), so the hit counts as a punish. Neither says whether it stops the beam.
**Choice (policy 36):** it does not. **Would settle it:** a clip or capture of a swing on that tick. **Teaches** how
late a punish may be swung.

## 39. Whether his car slam and trample can be returned

The Wiki's pages on him do not say whether recoil rings, Echo boots or Vengeance return them (read 2026-12-28).
**Choice:** both count as hazards, so neither is returned and Vengeance stays up. **Would settle it:** each taken with
Vengeance up, in a phase without his shield. **Teaches** little: a few points of his health.

## The most valuable missing observation

An **uncut normal-mode clip of delve 8 from a Rock Throw's shatter to the last shockwave**, with true-tile
markers and hitsplats visible. It settles the debris field (3), what he does with the player beside him (2,
18), his clips for a five-wave volley (30) and the earthen shield's last tick (11) at once. The tick window is
about 6 ticks before a shatter to 5 ticks after the last wave; a volley window (the earth's 21 ticks) holds a
guaranteed Rock Throw.
