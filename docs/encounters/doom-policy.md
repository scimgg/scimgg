# Doom of Mokhaiotl simulator policy

What the simulator does on delve 8 where the sources in [`doom-facts-spec.md`](./doom-facts-spec.md)
stop. Each policy is a decision of this simulator, not a claim about the game, and names the open question
in [`doom-open-questions.md`](./doom-open-questions.md) whose answer would replace it. Policy 1 is a
**trainer policy**: it exists to make practice possible, and the UI and this file say so.

The fight uses the shared rules for everything it can: player pathing, targeting, prayers, equipment,
attacks, special attacks, supplies, the NPC attack pipeline and projectile queue, and the shared Restart
fight.

## Trainer policy

### 1. A practice start on delve 8's first tick

A run opens on delve 8's first tick with the chosen loadout at full Hitpoints, prayer and special energy,
no rocks and no Demonic Charge, on the acid the Starting acid setup lays (policy 23: delve 8's by default).
The Start at setup can have him appear in a later phase instead of his opening (policy 39).
In the game a player reaches delve 8 with what delves 1 to 7 left: Demonic Charge stacks, spent supplies and
unregenerated special energy, and the acid of delves 6 and 7. A new attempt is the ordinary Restart fight,
which opens the same kind of start again, its acid drawn afresh; leaving the encounter and coming back does
the same. A kill ends
the run with the victory screen, and the chat line gives the delve's duration only (the game's total
covers the whole run). Tests: `DoomEncounter.test.ts` "opens on tick 1 as a practice start" and "clearing
delve 8", `doomRestart.test.ts`.

## Fight policies

### 2. The prompt counts as dismissed on the opening tick

In the game the Doom does not appear until the player advances the prompt or acts, five ticks after the
landing at the soonest. Here the prompt counts as dismissed at once, and a run's first tick is the first the
player can act on, the second after the landing: he appears on the run's fourth tick (T0 = entry + 3), three
ticks the player is free to move in. [Open question 17.]

### 3. His turns

After a standard attack, half his turns are Rock Throws; after a Rock Throw, 9 in 100 (the recorded 44 of
85 and 4 of 45). A charge's beam or punish between turns does not change which applies. Half of the throws
that may bring a melee charge do (33 of 58 recorded). The standard attack's style is an even draw of the
three. Beside him he licks, before any other choice, even on a turn that owes a Rock Throw (the packets:
160 of his 161 turns with the player beside him). His turns are not held back for a Rock Throw's projectiles:
with no charge his next attack starts as the first rock's last projectile lands (the recordings, 15 of 19), and
beside him the tongue can land on a rock projectile's tick (the packets, 3 times). [Open questions 1, 2 and 18.]

### 4. Debris

A shattering rock marks the player's tile (the solid rock) and picks 20 to 25 other tiles of the 9 by 9 around
it, evenly; a pick off the floor, under a standing rock or on a tile the throw's other rock marked is dropped.
[Open question 3.]

### 5. Volatile earth count

An even draw from 14 to 27, on free floor away from him and the player. [Open question 4.]

### 6. Acid

Where a spray lands and how it burns follow the packets (facts spec). What they do not show is decided here:
a first tile under a rock is treated as one off the floor is (nothing lands on it and the spray goes on from
it); each later landing is an even draw among the open tiles in its reach; and one with no open tile in reach
ends the spray. A pool's hit for a tick is judged before the player's own hits land, so a pool still burns on
the tick his health runs out, where the game's does not. [Open question 5.]

### 7. Larvae

Outside the shield phase a spawn is possible every fourth attack turn at even odds: one giant (ranged or
magic), 9 to 12 tiles from his centre along the line to the player and up to 2 either side of it. With the
player on his centre there is no line, and it is south, as for his eye (policy 10). A spot where its 2 by 2
would not stand on open floor is moved to the nearest that has room, so nearer him when he stands by that
wall. In the shield phase larvae of all three styles come from one of the four sides W-S names, the first five
ticks after the form change and then 4, 5 or 6 ticks apart at even odds, 8 to 10 tiles out along the side and
up to 2 across it (policy 30 for a side with no room).
[Open questions 6 and 32.]

### 8. A larva blast never takes his last hitpoint

[Open question 7.]

### 9. Attacking on cooldown

A larva or a volatile earth is attacked while the player's attack delay runs (facts spec, "Demonic larvae"):
the engine starts the attack whatever delay is left. What the attack then leaves:

- demonbane or the Eye of Ayak: no delay of its own. The next attack comes when the delay that was running
  allows, and no sooner than the tick after;
- any other weapon: its own delay from that tick, in place of the one running.

A spell, autocast or cast by hand, is demonbane or not by the spell, whatever weapon is held: on a larva and on
the demonic shield alike.

Neither depends on what the larva prays against. An attack of a style it prays against deals nothing, and is
not held back: only a killing hit in flight holds the player's fire (policy 21). So auto-attack fires at a
larva on every tick until its death is on its way.

The melee punish goes through the delay too: the first melee attack launched at him during a charge, once a
charge, whatever left the delay (a shot, a larva, food). An attack counts by the style it is delivered in, so a
spell or a special that deals magic damage from a melee weapon waits its turn. Only a launch uses the charge's
one early attack, not a click or the walk to him, and one made with the weapon ready uses it as well: a special
that lands late leaves no second early swing. The punish then leaves its own delay from its tick.
[Open questions 8 and 24.]

### 10. The burrow's rocks, the rocks his runs break, and the slam's cover

The rocks that fall as he burrows (15 or 16, evenly) never land on the player's tile as they start to fall, or
on a standing rock; one that stands on the player's tile when it lands shoves the player off it. A run breaks
every rock under the footprint where each tick's move ends, except the rock on his centre where the run ends,
on every tick of the run, which then stops the slam (Rockblock). A slam's cover is a straight line from his centre to the tile, one
tile per step of the longer axis: a rock on it, short of the tile, covers the tile. The slam hits on its own
tick and the rocks it breaks go on the tick after (both from the packets). Under him, with no direction to
read, the eye goes south. [Open question 13.]

### 11. Waves and the earthen shield

A wave is judged against the earthen shield's cover (facts spec): given on each of the shield's turns but the
one it is removed on after arriving, to a player who began that tick under its footprint as it stood before its
step, and lasting that tick and the next. The shield goes with the last wave, after its turn, so that tick
still gives cover; or the tick after the one after it reaches its destination, which gives none. The white tint
is drawn on the tick the cover is given and not on the tick it lasts into, as the packets have it.
[Open question 11.]

### 12. Loadout substitutions

Darklight, Slayer's staff (e) and holy water are unverified weapons in the simulator, and the Rosewood blowpipe
cannot attack. The Wiki's sets carry the page's own next choices in their place: Emberlight, a Purging staff autocasting
Superior Demonbane and a Toxic blowpipe. Holy water is left out (the Scorching bow answers ranged larvae), and
each teleport is one more Anglerfish. Max (Twisted bow) loads with the page's delve 8 swap made: the Twisted
bow worn and the Zaryte crossbow carried as the special. The inventories follow the loadout layout rules, not
the page's slots.

### 13. The grace period as he burrows

From the tick he starts to burrow to the tick before his burrowed form appears, nothing of his hurts the
player: his attacks, acid and larvae's blasts. What falls due in it is spent: an orb of his or a rock's due in
those ticks lands nothing, and one due after them lands as ever. A larva reaching him is not
among what W-S lists ("exploding larvae, acid blood and the beam cannon") and hits through it: after his beam
the packets have the player hit by every leak in those ticks (facts spec).

After a break that first tick is the break's own (facts spec). The pool under the player is judged after his
turn on every tick, and an orb lands after it, so a shield broken during a tick already spares them both on it; what
fell due before his turn on that tick, a larva's blast or a rock's debris, still lands.

After his beam it starts two ticks after he fires, with the burrow clip: the beam's 99 and the acid of those
two ticks still land. No recording has a player in acid there. The tick before his burrowed form is spared by
both rules and recorded by neither. [Open question 14.]

### 14. His quiet ticks before a volley

No attack starts in the 6 ticks before a volley's first wave, nor on the last wave's own tick. The recordings
show attacks 10 ticks before the first wave and none 6 before; delve 8's turns, 4 ticks apart from the attack
after he surfaces, never fall between. The owed Rock Throw is forced on his last turn before that window.

### 15. A hit on him while he burrows

Between the shield's end and his burrowed form his health is the shield's (facts spec), and what lands on him
follows from how the shield ended.

Broken, the shield is gone and no attack starts on him (facts spec). The player's hits land as his turn begins,
so the one that breaks it ends the shield before he acts: on that tick no larva drops and none is taken in, and
he starts to burrow. A hit already in the air when it broke
deals nothing, demonbane or not, and a larva's blast does nothing. No recording has such a hit. A larva on
his centre in those ticks waits there and is taken in on the tick of his burrowed form (facts spec). The
simulator heals him on that tick, with the player's hit, as in every other leak; the recordings read his
health higher one tick later in one case and two ticks later, with the break's cost, in two. [Open question 36.]

Ended by his beam, the shield stands by its own rules: demonbane takes its health, anything else is resisted
with the shield's message, and a blast takes its 100. None of it restarts a charge, breaks the shield or costs
him health: he is burrowed when he would have been. The game sends a new charge bar and the cancel clip with a
demonbane hit in those ticks (one Leagues capture); the simulator draws neither. [Open question 15.]

### 16. The ground a slam throws up

Every floor tile 2 to 15 tiles from his centre with a squared distance of at most 250, delayed its distance
less 2 cycles, each graphic drawn at random from the three; a Car Slam leaves out the rocks and the tiles they
cover, a wave the rocks and the earthen shield. [Open question 23.]

### 17. A thrown rock's split point

Halfway from his centre to the player on each axis, rounded. [Open question 23.]

### 18. Volatile earth without a shield

The nodes no second destruction removes die with the last wave and go two ticks later. [Open question 20.]

### 19. Debris after his death

A rock still in the air at his death splits with all its graphics and sounds, its debris harmless and no rock
formed. [Open question 22.]

### 20. Looks drawn apart from the fight

What is only drawn (acid and rock rotations, which ground graphic a tile gets, a splat's direction, a rock
projectile's debris tile) comes from its own stream, seeded from the run's, so the fight's own rolls, and a
replay, are the same whatever is drawn.

### 21. Holding fire on a larva already killed

While the hits in flight will kill the larva the player is attacking, or take the volatile earth, the player's
auto-attack holds fire on it, keeping the target. It is judged on every tick, once the thralls have attacked
and before the player does, by the rule the hits land by: every hit of an attack counts, one that caught it at
the edge of an attack on another, and a thrall's for what it rolled. A target that what is in flight would
leave alive is never held, and nothing else the player attacks is. The captures show no attack after a killing
shot, and each of the 17 nodes attacked in BL-D was attacked once; how the game stops it is not known. Without
this, a target that is attacked through the delay would be shot again on every tick its killing shot is in the
air. [Open question 24.]

### 22. The phase of his shot clock in a burrow

Which of the two ticks his shot clock fires on is drawn at random as he starts to burrow, an even chance of
each. The captures show both, 6 or 7 ticks after the form change, and no link to his last beam. [Open
question 25.]

### 23. The acid a run opens with

The Starting acid setup has three values: None (a clean floor), Delve 8 (the default) and Deep delve. Delve 8
lays what delves 6 and 7 left, since the floor is cleared once on reaching delve 6 (facts spec); Deep delve
lays those two and then delve 8's rules four times over, as delve 12 opens. Where a real run's acid lies
follows how its earlier delves were fought, which a run that starts on delve 8 does not have, so it is drawn:

- each delve behind the run takes one side of him, an even chance of each of the four;
- delves 6 and 7 each leave 9 to 27 new pools, and each pass of delve 8's rules 12 to 20, evenly (the
  normal-mode recordings' ranges);
- up to half of a delve's pools, evenly, are laid from one place he surfaced in, anywhere his footprint fits
  the floor, and the rest from where delve 8 finds him;
- his sprays from each place are laid by the fight's own rule (facts spec, "Acid blood"), three tiles a spray
  for delves 6 and 7 and four for delve 8's rules, until the delve's new pools lie; after 200 sprays from one
  place the pools still wanted are given up.

It is drawn from the run seed alone, a stream to each delve, so the fight's own rolls are the same whatever
the floor opens with. It is the run's setup: read before the first tick, kept by a recording, and a new
attempt draws it afresh. Its pools burn as his sprays' do. [Open question 26.]

### 24. A larva's route

A larva takes the first step of the path search's route to his centre tile each time it moves (facts spec,
"Demonic larvae"), searched afresh from where it stands. Only the floor's edge and the standing rocks close a
tile to it: not his footprint, another larva, a volatile earth or the player, none of which the captures show
turning one. With no route to his centre it waits. While he is burrowed it steers for his centre as it is on
that tick. [Open question 27.]

### 25. The shield's true tile

The earthen shield's 3 by 3 is outlined where the server has it: the tiles that cover the player, which its
model, drawn between tiles as it walks, does not show. It is a practice aid (Earthen shield tiles, listed with
Infinite Health and the other aids), on by default, and it changes nothing in the fight. The Wiki's Plugins section suggests the
same outline in the game (W-S: Better NPC Highlight, True Tile IDs, the earthen shield's 14715 among them).
The player's own highlight entries are left alone. The Wiki's list also has the larvae and his burrowed form;
those are not outlined by default.

### 26. What a broken shield costs him

The hit a broken shield costs him (facts spec, "The demonic shield") follows the recordings' rule up to the
Wiki's 50, counted from the first tick of his shielded form to the tick the shield's health runs out, and it
never takes his last hitpoint. It lands on his burrowed form whatever the player is doing, sounds as any hit on him
does, and sprays no acid, since he is burrowed. [Open question 29.]

### 27. Where he looks while burrowed

From the burrow clip to the first eye he keeps the angle to where the player stood as the clip began: the game
clears his facing target there and sends no angle until the eye. Each angle after that is the facts spec's,
computed to the nearest unit; the game's own are within a unit of that. The second sending of the eye's angle,
two ticks after the first, is not made: it is the same angle. [Open question 28.]

### 28. His clips for a volley of five waves

The clips of a volley follow the two volleys the packets hold, both of three waves (facts spec, "What the game
draws"): the charge and its loop are timed from the first wave, and the slam is sent two ticks before every
wave. Delve 8's five waves take the same rule, the slam sent again on each wave's tick but the last. The camera's
shake is left as it was. [Open question 30.]

### 29. A bind on him or on a larva

The engine lays Scorching shackles' bind on any demon it is fired at, and holds a bound NPC still even on its
encounter's own route. His own form lists no freeze resistance, so a bind may lie on it, where it changes
nothing: he does not walk. No bind is kept while he is burrowed (facts spec): one laid on him, in that form or
before it, is dropped on each of his burrowed turns. In the game that cannot be told from a bind that stays and
does not stop a forced move. The special's burn is untouched.

A larva keeps no bind either. This follows a playtester's check in the live game (PT, 17 December 2026): the
special does not hold a larva, and its burn hurts one of a style the bow does nothing to. No recording backs
it. The burn is the engine's, a typeless point a pulse, which a larva's prayers do not stop: it takes a giant
of another style in four pulses. [Open question 31.]

### 30. The side shield-phase larvae drop on when it has no room

A shield phase draws one of the four sides and drops its larvae 8 to 10 tiles out along it. Off the arena's
centre that spot may be off the floor. The recordings' three such phases each dropped them on the opposite
side (facts spec), so the drawn side is taken through him to its opposite when its spot, 9 tiles out, is off
the floor. In a corner the opposite may be off the floor too; then the first of the eight ways, turning
counter-clockwise from the drawn one, whose spot is on it. No recording has that case. A drop brought back
onto the floor that would land nearer than 6 tiles from his centre goes to the side's spot. [Open question 32.]

### 31. The shield's last point

The engine kills an NPC whose health reaches zero, and while the shield is up his health is the shield's. So
the shield breaks on the hit that would take its last point, a point short of the game's 500, and from the
break to his burrowed form its bar reads 1 where the game's reads 0.

Nothing takes that point, whatever dealt it. A burn or poison pulse does not pass through the encounter's hit
rule, so the engine's own hit cap brings any hit on the shield down to what leaves one point. Before this a burn
pulse on a nearly broken shield ended the fight as a kill. A pulse that wears the shield down to that point does
not break it: the next demonbane hit or larva's blast does.

A pulse is not otherwise stopped by the shield: it takes its health, where the Wiki has the shield harmed by
demonbane alone. Immunity to poison is judged as poison is laid, so none is laid on his shielded form (facts
spec) and poison laid before it goes on ticking through it. [Open question 35.]

A thrall's hit on the shield deals 0 (facts spec), from his shielded form to the tick before his burrowed one,
however the shield ended.

### 32. Which node the earthen shield rises on

The shield goes by the order the nodes are attacked in (facts spec). Two cases have no recording:

- the second node attacked is destroyed before the first, as when a far node is shot and then a near one. The
  shield rises the tick after that first hit to land, on the near node, and walks to the far one;
- a node destroyed by a hit that was never launched at it as an attack counts as attacked when it is destroyed.

A shot already flying at the second node lands after the shield has risen and destroys it, so that node plays
its own end a tick or two before the rest go, where the game's goes with the rest.

No shield rises once the last wave has landed: with the second node's hit due on that wave's tick, the tick before
it or later, none comes. No shield rises once he is dead either; one Leagues capture has one rise three ticks after
his death. One already walking as he dies finishes its way. [Open question 21.]

### 33. An orb's impact sound when it deals nothing

An orb of his own attack or of his burrowed form sounds as it lands when it hurts (facts spec). An orb that no
prayer blocks and that deals nothing is silent here: the sound goes by the damage. The packets cannot tell that
from a rule that goes by the prayer. Of 13 such landings read from them, 1 had the sound, and the prayer's
state on the landing tick is the least sure thing read. The block and hurt sounds a hit on the player always
has are the engine's own, the same for every encounter.

### 34. When a punish's Strength bonus is read

The fifth of the Strength bonus a punish adds to each hitsplat (facts spec) is read as the attack launches, from
the gear worn then, and every melee hitsplat of that attack has it: those after the first, which ends the
charge, and any that land on a later tick. A weapon swapped in before the hit lands changes nothing. No source
says when the game reads it. [Open question 8.]

### 35. A burn or poison pulse is not an attack

A pulse on him is told apart from a hit. It brings no message from the shield, has no sound of his being struck,
and does not restart his burrowed charge, which any attack does. In his own form its damage sprays acid, as any
damage he takes does. No recording has a pulse on him. [Open question 35.]

A recoil ring's hit is no attack of the player's either. The shield resists it, with its message, whatever the
player launched on the same tick, and also when the ring took the blow before his shielded form: only an attack
launched before it harms the shield (facts spec). Elsewhere it counts as any other hit. It sounds, sprays acid in
his own form, deals nothing through a melee charge, and restarts his burrowed charge. All of this is a choice: no
recording has a recoil on him. [Open question 35.]

### 36. A punish that lands as he fires

A melee attack is a punish by its launch: one launched during his charge has the Strength bonus on every hitsplat,
and throws the holy water if it kills him, though he fires before it lands. W-S has the water come "regardless
whether the player was hit or not". Landing on the tick he fires it stops nothing: the beam goes, and his next
attack comes when the beam's own delay has it, with no cancel clip and no punish delay. Whether the game's hit on
that tick stops the beam is not known. A hit still in the air as he dies is a hitsplat of 0, with the sound of
his being struck, and nothing else: it makes no punish of another hit's kill. [Open question 38.]

### 37. His attacks switched off mid-fight

The Doom Attacks setting is this simulator's. Switched off with him up, it ends whatever he has under way on the
next tick: a charge, his beam and his orbs in the air, the shield, a burrow, the volley with its volatile earth and
earthen shield, falling rocks and debris. He stands where he is in his own form with his own health, not the
shield's, and does nothing. A thrown rock still splits, harmlessly, as after his death (policy 19), and a broken
shield's cost still to come is not taken. What the player made of it stays: a killed larva's blast, acid, the
larvae already out, and the standing rocks except any under him.

Switched back on, he takes his next turn an attack's interval later, whatever wait his last attack had left; his
first attack still comes no sooner than it would have. If he has had a shield, the next comes two attacks after
that, as after a volley.

The practice tool can set his health to nothing between two ticks. He is then dead as the next begins, and nothing
he had under way lands on it, and no pool burns. A pool still burns on the tick a hit takes his last health
(policy 6).

### 38. Practice's phase chips

Opening, Shield, Burrow and Shockwaves are this simulator's. A chip is taken up on the next tick and starts its
phase from the same state whatever he was at: all he has under way goes, as when his attacks are switched off
(policy 37), and his turns count from the first again. The fight's own rules then start the phase and carry on from
it:

- Opening: full health in his own form, his first attack as long after as when he appears, and his first shield
  still to come;
- Shield: his shielded form, on 75% of his health, where his first shield can come;
- Burrow: the same, going into the burrow as after his beam, so he starts to burrow two ticks on;
- Shockwaves: 75% of his health as he comes up from a burrow, the volatile earth to follow.

He stays where he stands. The player's health and tile, the standing rocks except any under him, the acid, the
larvae out, the Demonic Charge and what the player has done to him (drained Defence, poison, a burn) are left alone.
Health set by hand after a chip and before the next tick is what the phase starts on. With Doom Attacks off a chip
sets his health and starts nothing, since he stands idle. Before he appears and once he is dead it does nothing.

### 39. Starting at a later phase

The Start at setup opens a run at one of policy 38's phases; Opening is the default and the fight's own start. The
arrival, the acid (policy 23) and the tick he appears on are the same for all of them. On that tick he comes up
already in the phase, which starts and goes on as its chip has it: Shield in his shielded form, his charge begun;
Burrow the same, starting to burrow two ticks on, which cuts his rise short; Shockwaves as he surfaces, the volatile
earth six ticks on. With Doom Attacks off he stands idle on the phase's health.

It is the run's setup, as the acid is: read before the first tick, kept by a recording, and what a new attempt opens
at, whatever chip was picked last. Tests: `DoomEncounter.test.ts` "the starting phase", `doomRestart.test.ts`.

### 40. Infinite Boss Health and his shield

The aid holds his own health, not the demonic shield's: the shield takes its damage and breaks as ever. The bar shown
then is the shield's (facts spec), so it does go down. Held, the shield could only end with his beam, for 99, and no
one could practice breaking it or the burrow that follows. Broken, the fight goes round again through the burrow, the
volley and his next shield, on the health he had. What the broken shield and a larva's blast cost him (policies 26 and
8) show as hits and take nothing, and a larva taken in heals him nothing outside the shield phase. Tests:
`doomPhases.test.ts` "under Infinite Boss Health".
