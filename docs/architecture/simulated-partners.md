# Simulated Partners

A simulated partner is a character the computer plays in an encounter, through the player's own controls. Yama's
base fight has two, a mage and a melee, one at a time beside the user. The Great Olm has a Head Runner and a Melee Hand
player, up to three in any mix. Xarpus has a Melee and a Ranged, up to four in any mix. Verzik and Sotetseg each have a Melee, up to four of it. This page covers the partner itself:
what it knows, how it decides, how to give an encounter its own, and how a role is proven without a screen.

Choose partners in the [encounter configurer](encounter-configurer.md#simulated-partners), through **Loadout**
or **Menu → Encounters → Configure**. Changes to a running fight take effect on restart. On victory,
**Your damage** excludes the partners' hits. Each partner has a separate row.

## How a tick goes

A character being played is a `PartnerControllerInstance` (`src/core/partners/partner.ts`). After every
committed tick, the opening one included, its owner calls `observe(tick)` and then `decide()`, and
applies the inputs that come back before the next tick.

Deciding takes far longer than the rest of a tick, so the live loop has one partner a frame decide between ticks
(`SimulationEngine.decideAhead`), and the tick asks whoever is left. When a partner decides changes nothing: it has only
its copy of the last tick, and what it chose is applied as the next one begins. So `decide()` reads the view alone, never
anything that can change between ticks. A practice jump that replaces the fight can drop what they chose
(`EncounterCommandContext.dropPartnerInputs`): they are asked all the same, so a rebuilt run stays the same.

1. The owner hands over a `PartnerTick`: the engine's state and events, and the character's own data.
2. `observeTick` (`observation.ts`) copies out what that character's player can see, and the encounter's
   `facts` do the same for its mechanics. Everything after this step has only that copy.
3. The encounter's observer remembers what earlier ticks showed and makes the view.
4. The role's controller answers with inputs, of the same kind training takes are made of
   (`src/core/playerInput.ts`) but fewer: `isPartnerControl` there is the one list, and the engine throws on
   anything else.

In a scored fight each input is also checked with `isLegalInput`, which catches a click nobody could make on
that frame, and whether a legal one did anything is read afterwards from the character (`hadEffect`).

## What a partner may know

Only what a skilled player could: what is on screen by now, the practice settings, and what is the same
in every such fight. Never a seed, a roll still to come, or the damage or accuracy of a hit in the air.
Another character's intent is hidden too: `view.party` has no attack target, because a click shows nothing until
an attack starts, and then it is in `attacks`. The view has no HP but the character's own. An encounter whose
role needs a boss's health bar or a timer adds it in `facts`, on the ticks it is drawn (Yama's flare fuses).
`facts` is the one encounter function given the engine's state, so it decides this. It returns freshly
built data, and says beside each fact what makes it visible.

Tests hold it to that by playing fights that differ in one hidden seed: everything shown and done must be
the same until the tick the difference reaches the screen, and by showing a role a fight with hidden values
changed, which must not move one decision (`src/encounters/yamaP3/partner/__tests__/yamaPartner.test.ts`,
`src/encounters/greatOlm/partners/__tests__/olmHeadRunner.test.ts`).

Scenery a character could use now is in `view.objects`, by the key its `locInteraction` takes (Olm's barrier). Its own
run energy and potion timers are in `view.self`.

## Adding one to an encounter

Two halves: the encounter has to work with more than one character in it, and it has to offer roles.

**1. Make the fight work for several characters.** Until all of this holds, leave `maxPartners` undeclared: the
engine then refuses a partner instead of playing the fight wrong.

- [ ] Read `ctx.party` wherever something can happen to a character. `ctx.playerPos`, `ctx.inputs` and
  `ctx.world.getPlayer()` are the user's alone. It lists who was alive when the context was made, so check
  `actor.alive` again where someone may have died since. A command's context has no party
  (`yamaPartyOnCommand` in `yamaP3/players.ts`).
- [ ] Give every hit its victim: `targetId` on each `EnvironmentalDamage` (the engine throws without one when
  there is a partner) and on each NPC attack.
- [ ] Keep per character what was one value: a dodge, an immunity, a debuff, an aimed tile. Move a character
  with its own `party` operations (`teleport`, `forceMove`, `lockActionsUntil`), and roll for it with its own
  `rollCombat`, so that a partner never moves the user's rolls.
- [ ] In a callback, act on the character it names: `sourceId` in the attack hooks, `playerId` in
  `onNpcInteraction` and `onLocInteraction`, `ctx.player` in rules and damage hooks. Never assume the user.
- [ ] Make an attack that hits several characters one attack: `asOneNpcAttack` for hits that leave together, or
  `alsoTargetIds` on the `attack_started` of one that lands later. Everyone it is at is then shown it.
- [ ] Size a raid boss by its [raid scale](#raid-scale), and ask for the players wherever a rule is about who is there.
- [ ] Decide whom the boss attacks and what it does when they die. Mark what no source settles as policy in the
  encounter's facts page.
- [ ] Put `actorId` on an event of your own that is about one character when that is a partner, and leave it off
  for the user (`PlayerEventOwner`, `eventOwner`). The engine does so for item, graphic, self-cast, status and
  ground item events; attacks and prayer changes always name theirs. Readers take an event without one as the
  user's.
- [ ] A custom effect needs a position rule if it follows a character: resolve the id as
  [rendering](rendering.md#simulated-partners) says, never the user's tile. A custom sound needs `heardFromPartners` if
  the partner's should be heard, and then a place ([audio](audio.md#simulated-partners)).

**2. Offer roles.** Write a `partner/` folder beside the encounter and export `definePartnerSupport({ ... })`
(the table below), then register it:

- [ ] `maxPartners` on the encounter and in the support, from one constant.
- [ ] `partners: { support, startTile }` on the row in `src/encounters/modules.ts`. `startTile(slot,
  mechanics)` is where that partner stands when a run opens. If the setup moves the user's start
  (`getDefaultPlayerStart(mechanics)`), derive both from one function (`olmPlayerStart` and `olmPartnerStart`);
  otherwise ignore `mechanics` (Yama). Give each slot its own tile, on the floor for every setup, and not the
  user's default start. Read only setup keys (`runStartMechanicsKeys`), which a takeover keeps. The setup screen
  shows the roles and their options without further work.
- [ ] `partnerReplayVersion: 1` on the row in `src/encounters/catalog.ts`. Bump it when a decision can change
  ([Replay compatibility](../agent-reference.md#replay-compatibility)).

**3. Test it.**

- [ ] Solo is unchanged: no replay digest or version moves.
- [ ] Each mechanic reaches each character on its own tile, prayer and state, and only the one it is for.
- [ ] A partner's death, with its hits and hazards still on the way, and the user's.
- [ ] Start tiles, for every number of partners and every setup that moves the start.
- [ ] Restart. `partnerReplay.test.ts` covers this for the engine, and picks up every registered encounter for a
  takeover beside each of its roles.
- [ ] A digest and takeovers for the real roles, over the mechanics they answer
  (`yamaP3/partner/__tests__/yamaPartnerReplay.test.ts`).
- [ ] The role itself: see "Proving a role".

What `definePartnerSupport` takes:

| Part | What it says |
|---|---|
| `kind`, `maxPartners` | The encounter, and how many partners fit beside the user's character |
| `facts(tick)` | What one tick shows of the encounter's mechanics, or a practiced player knows of all of them |
| `createObserver()` | What to remember between ticks, and the view the roles read. If a practice jump can replace the fight, what it remembers of the old one has to go (`newFight` in Olm's `view.ts`) |
| `roles` | `partnerStrategy({ id, label, loadout, options, params, switchesTo, create })` for each way to play it |

`combatController` builds a role from a `CombatPlan`. Only `target` is required; it handles attacking
again after a step or an item, calling the attack off when there is no target, gear switches, prayer clicks,
food and restores.

`movement` describes the ground: `outcome(tick, held)` is what a tick does to a player on a tile. Take it
from the exact rule the encounter resolves hits with, extracting that rule if it is inline; never write the
schedule twice. (Olm's numbers are in `hazards.ts` for the fight and
`ground.ts` alike, but which tiles each hazard reaches is inline in the fight, so `ground.ts` does write that again:
`olmGround.test.ts` plays whole fights and holds the two to each other, hazard by hazard.) The search in
`movement.ts` then puts surviving first, then the fewest hits, the lightest hits, the role's own job, attack time and
the preferred tile. So a role takes one hit of any kind only to be spared more, or a heavier one, and never to attack
sooner.

The role's own job is an outcome's `missed`: how much worse it is to be on that tile then than on the best one, for
a role that is there to stand somewhere at the right moment. It is worth an attack's delay and never a hit. `distaste`,
the preferred tile, is given the tick too, for a preference that changes.

An outcome that takes ticks off the attack delay (`attackSpeedup`, Yama's perfect dodge) belongs to a plan that gives one
on every tile, 0 for none. Without it, the search takes there to be none anywhere and stops looking sooner.

The search asks `distaste` and `crossing` once for each tile and tick, and `outcome`, each time it looks, once for each
tile, or for each path while something follows it. So a plan only remembers what it works out again for many paths.

A hazard that follows the character (`aimedAfter`: acid that drips off, crystals dropped on them) reads where a path has
been from the `Trail` that `outcome` is given: the tile held after each tick, and the one a run only passed through. It
makes every path its own, too many to look through for a way out. Give such a plan `atLeast` as well: what a tile does whichever way the
character came, which is `outcome` without what follows it. From that the search knows what no path can be spared. If the
one it has is spared as much, it looks no further, and otherwise it tries only paths that could still do better.
Without it, it looks everywhere in reach, as for Yama.

A way out that begins by standing still is a click on the character's own tile when the attack would walk it off that
tile. In reach of the target it is no click at all, and the attack goes on.

A tile that hurts whoever runs across it, not only whoever stops there, goes in `crossing(tick, tile)` (Xarpus's pools).
Without it, a run is judged by its ends alone.

Where an attack costs more than it is worth, `mayAttack(tick, tile)` says so. The search then never lets one leave from
there: it goes to a tile that allows it, or clicks its own to call the attack off until the tile does.

An NPC that walks needs `npcAt`, since the search otherwise takes every NPC to stay where it is. One that chases a player
steps toward the tile they hold as the tick begins, so its next step is known. For the later ones take the player to
stay there, the character itself included. What such a chase does to the character (a tornado's touch, a melee on
whoever is beside the boss) does depend on its path: follow the `Trail` in `outcome`, with every tick in `aimedAfter`.

The search knows the arena's floor. What stands on it for a while, an encounter's `playerPathObstacle` (Verzik's
footprint during her web spin), goes in `obstacleAt(tick)`: the same rectangle, on the ticks a player can tell it will
be there, so for one that is known to leave, only until then. A tick means the same in both: the obstacle bars the steps
taken on it. The search then walks, runs and approaches the target around it by the engine's own path rules, and
through where it stood once it is gone. What it does to someone caught inside as it appears (a shove) is not part of
this: that is the encounter's, and the view after it shows where they are.

`create` runs for more than each fight: a role is also made once and thrown away to check its parameters. So it
only builds the controller, and anything a fight decides, such as the gear it opened with, is read from the first
view.

A role that changes gear lists those sets in `switchesTo`: the same `GearSet`s its plan uses, each on its own, and only
for the options that use them. A new or recorded run whose loadout lacks a piece of any of them is refused before its
first tick, not stopped by a missing item in the middle of the fight.

A partner is called by its role's `label` wherever the fight names it. When two play the same role, each has its slot's
number after it ("Head Runner 1", "Head Runner 3"), the number the setup shows. `partnerLabel` in `partnerRoster.ts` is the
one place that decides this.

### Raid scale

A raid's bosses grow with its scale, which can be set above the number of players. `src/encounters/raidScale.ts` owns the
choice for every encounter that has one: the optional mechanics key `raidScale`, a whole number in digits. Absent is
Auto, and so is anything it cannot read.

- [ ] Declare the largest scale the fight is right for as `maxRaidScale` on its `EncounterControls`. That alone puts the
  row in the setup.
- [ ] Add `RAID_SCALE_KEY` to `runStartMechanicsKeys`, so that a takeover keeps the run's.
- [ ] Resolve it once, in `configureRunStart`: `effectiveRaidScale(mechanics, players, maxScale)`, the larger of the
  choice and the players in the world. If that method skips an unchanged setup, compare the scale and the number of
  players too.
- [ ] Use the scale for health, levels and hits only. Whether someone is alone, whom to target and what the snapshot
  says of partners go by the players.
- [ ] Size any hitpoints its own setup control shows by the `raidScale` it is given (`EncounterSetupControlsProps`): the
  next run's in the setup, the running fight's in Practice. It never reads the key itself.
- [ ] For `?scale=`, use `raidScaleRouteQuery(maxScale)` as the `routeQuery`, or its `read` and `write` inside the
  encounter's own.

`raidScale.test.ts` holds every encounter that declares one to the first two.

### A role that does not fight by the plan

`combatController` is for a character that attacks one thing at a time. A role with another job answers `decide`
itself. This one only ever walks:

```ts
interface DecoyView extends PartnerView {
  /** The tile that keeps the boss turned away, once it shows where it looks; else null. */
  readonly runTo: Tile | null;
}

export const decoy = partnerStrategy({
  id: 'decoy',
  label: 'Decoy',
  loadout,
  params: {}, // Nothing to tune
  create: () => ({
    decide({ self, runTo }: DecoyView) {
      if (!self.alive || !self.next.inputs) return [];
      return walkTo(runTo ?? self.tile, self); // With nowhere to run, stop here
    },
  }),
});
```

`walkTo` (`inputs.ts`) clicks only when that changes something, so a walk under way is not clicked again and one
no longer wanted is stopped. What `runTo` should be is the encounter's knowledge and belongs in its observer. A
role that must also stay out of hazards can use `MovementChooser` (`movement.ts`) with a `target` of null, and
one that eats or prays builds those clicks as `controller.ts` does. No encounter has such a role today; this only
shows the shape (`src/core/partners/__tests__/partner.test.ts` runs one like it). A role that also attacks is better
off with `combatController` and `missed`, as the Head Runner is.

### Options and parameters

A role is a strategy in code. Two kinds of setting go with it, and neither can hold the other's:

- `options` are the user's: a choice about how it plays, on or off. An entry has a label, a line about what it
  does and a default, and the setup menu, the save and the recording need nothing more.
- `params` are for tuning: the few numbers worth changing, whole numbers with a default and a range that stays
  safe, so that they can be searched offline and the result committed as data. No user sees them.

A recording keeps both in full, defaults included, so a changed default touches no older one. Adding or removing
one does ([replay compatibility](../agent-reference.md#replay-compatibility)).

Yama's roles share "Clears Void Flares". Another is an entry in `YAMA_OPTIONS` and its effect in `yamaPlan` beside
it, which both roles build on. One that only one role offers goes in that role's own `options`. When off means that
something may now happen to the partner, say so in the certification's `excused`.

## Two roles on one encounter

`src/encounters/yamaP3/partner/` is the example. `view.ts` says what can be seen, once for both.
`tactics.ts` is how the fight works for anyone in it: which prayer, what each tile brings, Mark of Darkness,
when a flare has to be dealt with. What is left for a role is what makes it one:

| | `mage.ts` | `melee.ts` |
|---|---|---|
| Loadout | The `max-mage` preset | The `melee` preset |
| Attacks Yama with | Dark Demonbane | Emberlight, from beside him |
| Attacks flares with | The same | The preset's purging staff, occult and gauntlets, through `gear` |
| Boosts | Augury and the heart | Piety and the combat potion |
| Stands by default | Out of his reach | At his north edge |

Neither has a script of tiles. The melee is told only that its weapon reaches one tile and that Yama swings
at anyone beside him as a beat's tick ends. Stepping in to hit and out before each beat, the 5 attacks in 21
ticks that expert players make, and stepping onto a Shadow Crash dodge tile on the way, all come out of the same
search that moves the mage.

Another role needs a file like these two, a row in `roles`, and its line in the certification's `failures`.

## A role whose job is where it stands

Olm's Head Runner (`src/encounters/greatOlm/partners/`) attacks through `combatController` like any other. What makes
it a runner is where it is as the head acts:

| File | What it knows |
|---|---|
| `view.ts` | What can be seen, and what a player counts: the head's next action and step, burns, drips, portals. `phase` is what he shows; `head` is his action clock, null while Olm's attacks are switched off |
| `ground.ts` | What each tile does on each tick, with the numbers of `greatOlm/hazards.ts` |
| `tactics.ts` | What any role does: prayers, supplies, the barrier, a Fire in the way, when a part can be hurt, and how P3's hands are brought down together (`olmFighter`) |
| `headPlan.ts` | Which rows he should find a player on, by playing his own rule (`decideOlmHead`) six actions ahead |
| `crossing.ts` | How that bears on where to walk |
| `headRunner.ts` | The role: its weapons, the Mage Hand first, and what "Sets the Head" adds to the plan |
| `meleeHand.ts` | [The other role](#olms-melee-hand) |

A new role is a file like the last two: which part it is on (`goal`), in what (`gear`, and `special` for a special
attack) and where it stands (`stands`), given to `olmFighter`. The recorded play it follows is in
[Team roles](../encounters/great-olm-facts-spec.md#team-roles). What that does not settle was chosen:

- **Who sets the head.** Each runner told to stays at a phase's first turn, as recorded ones do. From then on one leaves
  it to anyone before it in the roster, the user first, who stayed the last time and is there again. Nobody has
  to say anything, and if that one dies or stops, the next takes over a turn later.
- **When it stays.** Only with the health and prayer for the hit, and not while burning or with a Prayer Sphere landing
  beside it.
- **An extra attack.** Turned `LEFT` on `SPECIAL`, he would look away on `NULL`, and the Melee Hand would cast on every
  loop from then on. So the setter stays through that `NULL` too. If he goes on looking its way it takes one more attack,
  and the loop comes round to where the special is skipped.
- **What it attacks.** The Mage Hand, then the Melee Hand, then the head. In P3 it brings the Mage Hand low, then the
  Melee Hand, and finishes both together, since either comes back alone. It leaves the Melee Hand while that is clenched
  or healing. Beside it, the head only decides what it does between swings.
- **The barrier.** It waits there until the user goes in: that wakes Olm, and when is theirs to say.
- **Paired portals.** A partner goes to the user. Of two partners the later in the roster goes to the earlier, who holds
  still for the last ticks.

## Olm's Melee Hand

`meleeHand.ts` is built from the same parts, and differs from the runner in five things:

- **Where it stands.** On row `+6`, the far half of the Melee Hand: looking to the middle he does not
  see it there, so he turns for the runner. Row `+7` would do as well, but on the west wall lightning starts on it. It
  takes the one attack each loop that comes its way.
- **With nobody to lead him**, that would be every attack. `view.led` says whether anyone else crossed the centre row in the
  last three loops, and when nobody has it crosses between its own swings, as a runner on this hand does. Of two Melee
  Hand players the first in the roster crosses. This was chosen by trying both: beside a user who stood still, 4 of 12
  died standing there and none crossing.
- **Which hand first.** "Melee Hand First" is on by default: the Melee Hand, as recorded players of this role mostly do in
  teams of three and four. Switched off, it hits the Mage Hand from the same row until that is down, in a team of any
  size.
- **In a duo it starts on the Mage Hand** either way, then goes to the Melee Hand. One player on each side is a tie that
  goes to the hand that took more damage, so a Scythe on the Melee Hand would keep the head from turning to the Mage
  Hand's side. Recorded duos mostly do this too. It goes by who is alive.
- **How it opens.** On a Melee Hand that has just come up it makes Elder maul special attacks while it has the energy, to
  lower its Defence, then keeps to the Scythe. `view.meleeHandFresh` lasts until its first ordinary attack on that hand,
  so a clench in between does not lose the second special, and energy that comes back later waits for the next hand.
  Recorded teams open with special attacks too; the weapon and how many are a choice.
- **A hand that cannot be hurt.** It swings at full pace, as recorded players do, and the hand clenches when it clenches.
  While it is closed or healing it hits the Mage Hand with the staff, which reaches from there.

In the Head Phase there is no hand to stand beside and the bow reaches from anywhere, so it always crosses, though most
recorded players stay. That spares the runners hits as well. In P3 it uses the runner's rule from the other side
(`partFor`): its own hand low, then the Mage Hand, then both finished. In a duo, or with "Melee Hand
First" off, the Mage Hand is brought low first. Each reads only the health bars, so it works the same with a user on
either hand.

## A side each, and two roles on one floor

Xarpus's Melee and Ranged (`src/encounters/xarpus/partner/`) attack one target with nothing to pray against. What they
have to get right is the floor, which fills up with the acid he spits at them, and it is everyone's.

| File | What it knows |
|---|---|
| `view.ts` | What can be seen, and what a player counts: whose turn the next spits are, which acid is in the air, when he turns |
| `floor.ts` | Tiles, and the way between two of them around the pools |
| `sides.ts` | Who has which side of him, and where a Melee takes his spits there |
| `openings.ts` | What each Melee attacks with first, by its place in the party |
| `drops.ts` | The one tile on the outer ring the Ranged take a spit on |
| `ground.ts` | What each tile does on each tick, where an attack may leave from, and where each role stands |
| `tactics.ts` | Supplies and loadouts |
| `melee.ts`, `ranged.ts` | The roles: weapon, prayer, potion, and beside him or along the walls |

The rules both the fight and the partners go by are in `xarpus/rules.ts`: when he aims, whose turn it is, how long acid
flies and what it does.

- **A side each.** [Recorded teams](../encounters/xarpus-facts-spec.md#where-a-team-stands) spread out round him. The user
  has the side they are on, the first Melee the one across, and the next two those either side of the user. A fourth shares
  the one across and goes the other way along it. Nobody has to say so: each works out the same from the party's order. If
  the user is on another side as he aims, up to his fourth spit, whoever was dealt it takes the user's first one; sides
  they only run past do not count. After that nobody moves: a
  user who goes round later has only followed their own pools.
- **Two rhythms.** As he gets up each Melee lowers his Defence with a special attack or two before it stays on the Scythe
  (`openings.ts`), as [recorded teams](../encounters/xarpus-facts-spec.md#how-a-team-opens) do: the first the maul and the
  Ralos, the second only the maul, the third the maul and the godsword, the fourth a Scythe swing and the Ralos. That is
  also what keeps them from all swinging on one tick. A fight that starts later has no opening.
- **Back for every spit.** A Melee steps back each time he aims, two tiles behind where it swings from, whoever the spit is
  for: players do not count the turns, or trust a splatter to miss them. Its pools make a line along its side, which cuts his corners. It uses a
  tile again until it is a pool and then takes the one beside it, always the same way along. Once the line is round his corner
  it fights from the next side (`followLine`), as [recorded fives](../encounters/xarpus-facts-spec.md#five-beside-him) do.
- **Room.** With no tile of its row left near it that it can step back to, a Melee goes over to the nearest side with room
  for one, right after a swing (`whereThereIsRoom`), and rather to one nobody is on. Only pools count for that: the user near its row does not send it away. Late in a long fight there may be none.
- **No more steps than that.** Between two spits a Melee steps back and comes in again, and stands still beside him, as
  [recorded players](../encounters/xarpus-facts-spec.md#where-a-team-stands) do. It only moves along his side for a tile it cannot
  step back from in time, or to make room for another.
- **Swinging every five ticks.** He aims every four, so every twentieth tick a swing goes just as he reads the tiles, and
  stepping back would make it late. For those a Melee uses the middle tile of its side, and for nothing else. While that is clear it comes back to it straight from
  the step back before, and stands there until the swing. Once a pool is
  there it waits on the tile behind, attacks on the tick it would step back on, is dragged onto the pool by the attack
  itself, and is off again on the next. That is one hit each time, and now and then a splash as it waits, taken while its
  hitpoints allow (`hpAfterWading`).
  Otherwise it steps back and swings a tick late.
- **The Ranged change over.** While he spits they use the blowpipe in elite Void from the outer ring, the farthest it reaches him from. Once he stares they put on the Melee's gear and fight as it does, as [recorded teams](../encounters/xarpus-facts-spec.md#who-ranges) do. The observer remembers who has shot at him, so that whoever holds a Scythe by then is still a Ranged when practice jumps back.
- **The Ranged meet.** A splatter for someone on the tile the spit has just hit is wasted, so the Ranged the next spit can
  reach stand on one tile of the outer ring as he aims, and leave one pool instead of three. The best tile is one already
  due to be a pool, as long as the acid for it only lands once they have left: two spits then leave one.
- **The user is never counted on.** They are in the turn like anyone else, but partners take his spits at least three
  tiles from them, and do not stand on their tile. What the user's own spits do to the floor is up to them.
- **Late acid.** Some of it lands a tick late, and nobody can tell which, so both ticks count until it has landed.
- **His stare.** He strikes back at any attack from the quadrant he looks at (`mayAttack`). From the tick he turns on, only
  the quadrant he is leaving is sure to be safe, since he never looks at one twice in a row. So with a swing due then or
  on the tick after, a partner first crosses into the quadrant he looks at and waits there. With any more time it stays where it
  is and goes only if he turns on it. On a tile its next swing can go from it stands still (`holds`), even with others as good
  beside it: that is about half the walking of [recorded players](../encounters/xarpus-facts-spec.md#how-a-team-plays-the-stare),
  who cross over more often. It keeps a swing every five ticks, two or one to a stare in the
  order 2-2-1-2-1, around whatever pools there are. Only his first look cannot be prepared for: a swing due on that turn
  or the tick after can come late. Sides no longer count by then, and partners may share a tile.
- **A cut under him.** Where going around would cost a swing, a partner may spend one tick under him in the stare, while the droppings leave it above the hitpoints it eats at.
- **Shut out.** Once pools cover every way in, the Melee runs over them just in time for a swing, while it can afford there
  and back (`hpAfterWading`). Beside a user who takes no care where he spits, that is where its food goes. With the food
  gone it waits for him to be finished off.

## One role, up to four times

Verzik's Melee (`src/encounters/verzik/partner/`) is her only role: in the Blert set's finished Normal Mode kills, scythes
make about 70% of all attacks on her from Phase 2 on and the Twisted bow 0.5% in Phase 3. It has no options.
By default she never picks a partner: the setting **Verzik always targets you** keeps her on the user
([practice switches](../encounters/verzik-facts-spec.md#practice-switches)). With it off, whichever one she picks tanks her.

| File | What it knows |
|---|---|
| `view.ts` | What can be seen, and what a player counts: her turns, her specials, whom she is on, whom a Nylocas or tornado is after |
| `formation.ts` | Who has which side of her in Phase 2, and which yellow pool |
| `steps.ts` | Where whatever chases a player steps next |
| `webRun.ts` | The run round her webs: where the team is on each tick, when it swings, and who goes back for whom |
| `ground.ts` | What each tile does on each tick, and where to wait |
| `tactics.ts` | Targets, prayers, supplies and gear |

The rules both the fight and the partners go by are in `verzik/hazards.ts`.

- **Nobody is told anything.** Every partner sorts the party by id and works out the same sides and pools. The user is
  taken to stay where they are: the partners take the sides they leave, and the pool nearest them is always theirs.
- **Only her tank dodges her melee.** Everyone else stays beside her, swings whenever they can and trusts the tank, who
  steps out or under in time. If the tank slips, her melee hits everyone within a tile, so partners eat early enough to
  live through one. Nobody can block her: whoever she walks onto on the way to her tank steps out and swings on.
- **Whom she is on** is the user while the setting says so, which counts as agreed beforehand. Otherwise it is read
  from whom she faces and steps toward, never from the fight. With several beside her it can be wrong for a while. A
  tornado's id names its owner, so the view drops it.
- **Reds.** Each partner stays on the Red of its side until it is dead or has 35 hitpoints or fewer left, and then goes
  back to her. A Red heals her by what it has left, and with that much a swing on it takes off as much as a swing on her
  ([facts spec](../encounters/verzik-facts-spec.md#phase-2-targets)), which is also about where recorded duos leave it. The user's Red is theirs:
  a partner helps with it only while she cannot be hurt. Even with an idle user, a swing on that Red gains less than the
  way across costs. Two on one side share its Red and leave the last swing to the first of them. If one swing from
  everybody would kill her, all go for her.
- **The webs** are run as the [Wiki](https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605#Sticky_webs)
  has it and [recordings show it](../encounters/verzik-facts-spec.md#phase-3-attacks-on-a-team). `webRun.ts` holds the
  route as data, counted from her spin and never from the user, and both the movement and the targets go by it.
  - Once webs are next, a partner goes to the south middle, skipping a swing its weapon would not be back from by the
    soonest she can start. It swings on the first tick of the spin, waits one, and runs clockwise.
  - All stand on one tile and swing only from the middles, on the team's ticks. Around a web or a tornado they step aside
    and are back for the next swing. With a web on the middle they swing from beside it.
  - In enrage whoever has a tornado after them stays ahead of it and comes to the south just in time, as one that waited
    there would be chased off for the first swing. On the run it cuts through her, but a swing's stop is too short for it
    to catch up. If one spawns ahead of them, they give up the swing it stands on.
  - Whoever is out of step does not trail behind, where webs thrown at them would lie in the team's way. They keep clear,
    skip swings and join as the team comes round.
  - One goes back for someone in a web, the user first, if it can be beside them by the next swing. That costs it about two
    swings, and spares the other the snap and as many swings.
  - Food waits for the tick of a swing, when it costs no delay, unless a partner is about to die.
  - From the north, a tick after the last volley, they swing once more and spread out round her again.
- **A tornado** moves as fast as a walk. A partner first runs two tiles ahead of it, or there is never a tick to stand and
  swing in.
- **Two on one tile** see the same and would go on as one. The first by id keeps its course and the other makes room.
- **The green ball** is taken alone by whoever lives through it, and otherwise passed on, to a partner sooner than the user.

## Running a maze

Sotetseg's Melee (`src/encounters/sotetseg/partner/`) is his only role. Its options are the three
[spec orders](../encounters/sotetseg-policy.md) for the Elder maul, and the two partners a party starts with take 1/2
and 2/3, leaving 1/3 to the user. An encounter sets such a party with `partners.defaults` in its module.

| File | What it knows |
|---|---|
| `view.ts` | What can be seen: his attacks in the air, when his next one is due, and the maze as far as it has shown itself |
| `mazeWalk.ts` | The path as the red tiles reveal it, and the next click along it |
| `melee.ts` | Corners, prayers, the death ball, food, gear and special attacks |

Who stands on which corner is in `sotetseg/players.ts`.

- **Only the runner knows the path.** The fight tells a follower which tile glows and no more. It fills in the tiles
  between from the maze's rule, reacts a tick late, and stays 2 or 3 ticks behind the runner.
- **The team gathers on the third row.** Past it the tornado comes for the followers, and the runner can't see from the
  Shadow Realm whether they are ready, so it waits there for 4 ticks.
- **The death ball** is shared beside whoever it is for: in front of his head for a partner, and wherever they stand for
  the user. With **Tick eat death balls** on, nobody shares, and the partner it is for eats as it lands.
- **His melee** is taken behind Protect from Melee. Once one could kill, the partner steps away for each of his attacks
  and back in to swing. It eats its Sharks in the maze, where nothing of his reaches it.
- **Corners** are kept until the user takes one, and nobody shares one.

## Beside the user

What another character does is only ever what it looks like from outside (`view.party`), so a partner cannot
know where the user steps next. Yama's rules are where that matters:

- Anyone beside him as a beat's tick ends draws his axe, whoever he faces, so a partner has to be clear of him by
  then. The user standing there too makes no tile safe, since they may step away on that very tick. So the role
  asks the fight's own `planYamaSwing` about itself alone.
- Freed by Break Shackles, he walks after the player he faces and steps before the players do. A partner knows his
  next step from where that player stands, or every tile a roll may pick, so it runs as he comes; beyond that step
  he may go anywhere, so it does not wait under him (`yamaMoves`).
- A swing takes the place of the cast and of both players' crash. No role counts on that: an axe hit is a hit, and
  a failure when the role is judged, struck first or second.
- Shadow Crash is each player's own. A partner is shown only its own sets, so it neither avoids the user's nor
  counts on dodging them.
- Two casts at one flare waste one. A partner sees no one's target, only an attack once it is in the air, so two
  flares due together are shared out by a fixed rule: one each, by place in the fight. The first to explode
  always comes first, a flare someone else has a hit coming to is left to them only while there is time to see
  whether it dies, and whoever has done their own takes what is left.

## What the current roles leave out

Neither of Yama's roles uses a special attack or Death Charge, and Xarpus's Ranged does not lower his Defence. That is the
roles' choice: the engine lets a partner do both. A thrall is the only thing it refuses a partner (`isPartnerControl`).
Verzik's uses neither, though recorded duos fit in a claw special or two and a thrall each. Olm's roles use no special attack either, so none opens a phase by clenching the Melee Hand on purpose, as recorded teams
with an Elder maul do.

## Playing, judging and tuning

Three separate things, and only the first is in the app:

- **Playing** is `definePartnerSupport`, its roles and their controllers. It never sees a score.
- **Judging** watches a character play and says how it went (`judge.ts`). It changes nothing it plays, and
  nothing in the app loads it.
- **Tuning** would search `params` by judging many fights. There is no tuner: today's values were chosen by hand
  and checked that way. One would commit new defaults as data. It needs nothing from the roles beyond `params`.

## Proving a role

A `PartnerCertification` (`judge.ts`), kept apart from the support so that the app never loads it, adds what
playing numbered fights needs: `fight(seed, mechanics)` for the encounter's seeds and start tile, and what counts
against each role. In `src/encounters/partnerFight.ts`, `playPartnerFight` plays a role alone in the user's
place, and `playPartyFight` plays real partners beside a user, who can be a role or anything else that decides
inputs. Both return a `PartnerScore` for each character.

`PartnerJudge` does the scoring. It stands around a controller and plays exactly as it does, so the same
judgment serves both places. The tick a character dies on is judged too (`observeDeath`), though its controller is shown
nothing more.

- `incidents` is everything observed: hits, prayers, attacks left unused, inputs without effect.
- `failures` is the part held against this role. A death, an illegal input and the encounter's own
  `mistakes` always are; `failures` in the certification names the rest, since a role that runs is not
  judged on its attacks. Mistakes are only this character's own. `excused` takes out what an option asked for
  (told to leave the flares alone, a role is not failed for what they do) or what is judged by its cause already.
- `outcome` tells the deciding kill (`decided`) from the encounter's completion (`victory`).
