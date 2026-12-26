# Simulated Partners

A simulated partner is a character the computer plays in an encounter, through the player's own controls. Yama's
base fight has two, a mage and a melee, one at a time beside the user. The Great Olm has a Head Runner and a Melee Hand
player, up to three in any mix. This page covers the partner itself:
what it knows, how it decides, how to give an encounter its own, and how a role is proven without a screen.

Choose partners in the [encounter configurer](encounter-configurer.md#simulated-partners), through **Loadout**
or **Menu → Encounters → Configure**. Changes to a running fight take effect on restart. On victory,
**Your damage** excludes the partners' hits. Each partner has a separate row.

## How a tick goes

A character being played is a `PartnerControllerInstance` (`src/core/partners/partner.ts`). After every
committed tick, the opening one included, its owner calls `observe(tick)` and then `decide()`, and
applies the inputs that come back before the next tick.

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

A hazard that follows the character (`aimedAfter`: acid that drips off, crystals dropped on them) reads where a path has
been from the `Trail` that `outcome` is given: the tile held after each tick, and the one a run only passed through. It
makes every path its own, too many to look through for a way out. Give such a plan `atLeast` as well: what a tile does whichever way the
character came, which is `outcome` without what follows it. From that the search knows what no path can be spared. If the
one it has is spared as much, it looks no further, and otherwise it tries only paths that could still do better.
Without it, it looks everywhere in reach, as for Yama.

A way out that begins by standing still is a click on the character's own tile when the attack would walk it off that
tile. In reach of the target it is no click at all, and the attack goes on.

An NPC that walks needs `npcAt`, since the search otherwise takes every NPC to stay where it is. The search knows
the arena's floor and nothing put on it for a while: an encounter with a `playerPathObstacle` (Verzik's web spin)
must first have the view carry the obstacle and the search pass it to its own path calls, and clear the tiles it
remembers as reachable when it changes.

`create` runs for more than each fight: a role is also made once and thrown away to check its parameters. So it
only builds the controller, and anything a fight decides, such as the gear it opened with, is read from the first
view.

A role that changes gear lists those sets in `switchesTo`: the same `GearSet`s its plan uses, each on its own, and only
for the options that use them. A new or recorded run whose loadout lacks a piece of any of them is refused before its
first tick, not stopped by a missing item in the middle of the fight.

A partner is called by its role's `label` wherever the fight names it. When two play the same role, each has its slot's
number after it ("Head Runner 1", "Head Runner 3"), the number the setup shows. `partnerLabel` in `partnerRoster.ts` is the
one place that decides this.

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

A new role is a file like the last two: which part it is on (`goal`), in what (`gear`) and where it stands (`stands`),
given to `olmFighter`. The recorded play it follows is in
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

`meleeHand.ts` is built from the same parts, and differs from the runner in three things:

- **Where it stands.** On row `+6`, the far half of the Melee Hand: looking to the middle he does not
  see it there, so he turns for the runner. Row `+7` would do as well, but on the west wall lightning starts on it. It
  takes the one attack each loop that comes its way.
- **With nobody to lead him**, that would be every attack. `view.led` says whether anyone else crossed the centre row in the
  last three loops, and when nobody has it crosses between its own swings, as a runner on this hand does. Of two Melee
  Hand players the first in the roster crosses. This was chosen by trying both: beside a user who stood still, 4 of 12
  died standing there and none crossing.
- **A hand that cannot be hurt.** It swings at full pace, as recorded players do, and the hand clenches when it clenches.
  While it is closed or healing it hits the Mage Hand with the staff, which reaches from there.

In the Head Phase there is no hand to stand beside and the bow reaches from anywhere, so it always crosses, though most
recorded players stay. That spares the runners hits as well. In P3 it uses the runner's rule from the other side
(`partFor`): its own hand low, then the Mage Hand, then both finished. Each reads only the health bars, so it works the same
with a user on either hand.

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

Neither of Yama's roles uses a special attack or Death Charge. That is the roles' choice: the engine lets a partner do
both. A thrall is the only thing it refuses a partner (`isPartnerControl`). Olm's roles use no special attack either, so
none opens a phase by clenching the Melee Hand on purpose, as recorded teams with an Elder maul do.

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
