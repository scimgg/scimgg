# Spellbook Swap and Cure Me

What the simulator does, what each rule rests on, and what is still unsettled. Labels: **Wiki** = stated by the OSRS Wiki; **Measured** = counted in the recordings below; **Capture** = seen in a named recording; **Policy** = our choice, with no source. The rest of the Lunar book is in [Vengeance and the Lunar spellbook](vengeance.md#the-spellbook).

Sources:

- Wiki: [Spellbook Swap](https://oldschool.runescape.wiki/w/Spellbook_Swap), [Cure Me](https://oldschool.runescape.wiki/w/Cure_Me) and [Lunar spellbook](https://oldschool.runescape.wiki/w/Lunar_spellbook).
- [Blert](https://blert.io)'s public recordings of the Theatre of Blood, collected on 2026-12-18: 243 raids, 56 players and 2,966 to 2,972 casts, depending on the count. Only totals are given here.
- RuneLite (BSD-2-Clause), for the length of the Spellbook Reset timer (`GameTimer.SPELLBOOK_SWAP`, 120 seconds).
- [A guide by Horselord](https://www.youtube.com/watch?v=DTzzl1QTh9E) (2024-12-30): "you can move while casting ... click to move in the same tick", and a cycle of 5 ticks from one swap to the next.
- `sub-820`, a special-mode Great Olm raid, for Cure Me: 7 casts.

## Spellbook Swap

**T** is the tick the cast is processed on. The caster is delayed on T, T+1 and T+2 (`SPELLBOOK_SWAP_DELAY_TICKS`).

| Rule | Basis |
|---|---|
| 96 Magic, boosts counted; Astral, Cosmic and Law runes. Rune quantities are not modelled, as for every spell | Wiki |
| The player picks the Standard, Ancient or Arceuus book as they cast | Wiki |
| No attack on T, T+1 or T+2. An attack on T-1 is normal, and the swap adds nothing to its cooldown | Measured |
| A target the player already had is attacked on T+3, or when the weapon is ready if that is later | Measured |
| A new click works from T+4 | Measured |
| A walk accepted by T goes on through the delay, and costs no run energy of its own. A player who stood on T stands until T+3 | Measured; Wiki |
| A tile, an item on the ground or an object clicked on T is walked to at once | The guide for tiles. Wiki for items: its advanced Theatre of Blood guide clicks a dropped item and swaps at once. Policy for objects |
| An NPC out of reach is not walked to until T+3, whether it was clicked on T or was already the target of a player who stood on T-1. The player may attack on T+3 if they arrive in reach | Measured; the guide, which steps back and then clicks "[Verzik] and SBS on the same tick, which makes you attack right as the stall ends" |
| A player who was already walking to that NPC on T-1 keeps going through the delay | Wiki, the Corporeal Beast guide: "If you spellbook swap after red clicking Corp upon entering the arena, you can use the spell while running to avoid tick delay" |
| A hit due on T, T+1 or T+2 lands on T+3, each as a hit of its own, hits already in flight and tile hazards included | Measured |
| Prayer clicks made in the delay are applied on T+3, in order | Measured |
| Timers, prayer drain, stat decay and NPCs run as normal | Measured |
| The chosen book lasts until one of its spells is cast. A cast that fails does not end it | Wiki; Policy for the failed cast |
| It lasts 200 ticks at most | Wiki, 2 minutes; RuneLite, 120 seconds |
| The next swap can be cast on T+5 | Measured; the guide's 5-tick cycle |

### What was counted

| Question | Count |
|---|---|
| Attacks on T+3 when the cooldown ended exactly then | 469 of 655 |
| Attacks on T+4 when the cooldown ended exactly then | 1,397 of 1,592 |
| Greater Ghosts summoned from T to T+8 | 590: none before T+4, and 318 on T+4 |
| Players who stood on T and stepped on T+1 or T+2 | 0 of 2,677 |
| Of those 2,677, players who first stepped on T+3, a tick before a new click works | 614, of whom 588 had attacked in the five ticks before the cast |
| Of those 614, players who attacked on T+3 or T+4 | 496 |
| Casts whose player lost hitpoints on T, T+1 and T+2 | 3, 2 and 1, all but one by a single point, as a boosted level decays. An ordinary tick has about 110 |
| The same on T+3 | 452 |
| Prayer changes on T+1, T+2 and T+3 | 34, 14 and 468 |

A recording shows what happened on a tick, not when the player clicked. That clicks are dropped rather than held is read from the first tick anything new appears on.

### Choices with no source

- **Clicks on T, after the swap.** They count as made during the delay, except a target, an object, an item on the ground or a tile, which works clicked before or after the swap.
- **Dropped clicks.** Food, gear, spells, special attack, run, attack style and autocast clicked for T+1 to T+3 do nothing. Moving an item about the inventory still works.
- **Which prayer a held hit meets.** The overhead that was up when it came due, not the one on T+3.
- **A held hit's attacker.** The hit lands even if the attacker died meanwhile. If an earlier held hit kills the player, the rest never land.
- **What else is held.** Poison, venom and damage the player does to themself, as an overload does, wait too. An encounter's instant kill does not: it is not a hit.
- **Teleports, shoves, binds, stuns and action locks** end the walk that was going on. An action lock also drops the held prayer clicks; a stun keeps them.
- **Autocast** reads the player's own book. While swapped it cannot be set, the choice already made stands, and an autocast never ends the swap.
- **Casting on an NPC** works only from the active book. If the book goes away before the spell is cast, the click is dropped.
- **Changing the player's own book** ends the swap. So does a reset.
- **Great Olm's Douse** reads, and ends, the chosen book like any other cast.
- **[Simulated partners](simulated-partners.md)** cannot cast it.
- **The graphic** (1062) stands on the floor. Its model is flat and lies at the feet when drawn there.

A player already walking to an NPC when they cast follows it as it moves, and stops once in range; if it then moves off, they wait for T+3. The game may instead finish the route it had already worked out.

### Where it lives

`PlayerRuntime.spellbookSwap` holds the cast tick, the walk that was in force, the NPC the player was already walking to and the hits held so far. It is separate from an action lock (`actionsUnlockTick`), which refuses clicks but lets hits land. `SimulationEngine` reads it at these points in a tick:

1. **Input**: drops clicks (`dropsClicks`, T+1 to T+3) and puts prayer clicks back in the queue until T+3.
2. **The player's queued hits**: `landHeldHits` lands what was held as soon as the delay is over, before that tick's own hits.
3. **Any hit on the player**: `holdHit` keeps it. `CombatSystem` asks through `holdPlayerHit`; hazards, poison and self-damage ask directly.
4. **The player's turn**: no pickup, attack or interaction while `isDelayed`, and the walk is the one that was in force on T. On T itself `movePlayer` steps toward an NPC only if it is `chasedNpcId`, which is read before that tick's clicks.

Whatever carries a walk target from one tick to the next must pass it through `SimulationEngine.walkTargetAfterTick`, so that a dropped click cannot replace that walk.

The chosen book is `PlayerActor.swappedSpellbook`, never the loadout's. Read the book with `activeSpellbook`, and call `spendSpellbookSwap` where a spell of it has been cast (`src/core/spellbookSwap.ts`).

### In the panel

A click or tap on the spell opens a menu of the three books. Right-clicking it offers the same three. The spellbook tab then shows the chosen book, with that book's own order and hidden spells, and goes back to Lunar when it ends. An infobox counts down the time left. The snapshot carries the book (`SimulationState.swappedSpellbook`), so replays, rewinds and spectators see it.

## Cure Me

| Rule | Basis |
|---|---|
| Level 71; Astral, Cosmic and Law runes | Wiki |
| Cures poison, turns venom into poison, and gives no immunity | Wiki |
| No delay and no attack time. In 2 of the 7 casts, on ticks 7205 and 9015, the player's attack fired on the cast tick itself, which Spellbook Swap never allows. After the cast on 7063 the player walked on 7064 | Capture, one player in a special mode; see [Not sure yet](#not-sure-yet) |
| The player keeps their attack target | Policy |
| Once a tick | Wiki, 24 May 2023 |
| Plays animation 4411, graphic 742 and sound 2884 | Capture, all 7 casts |
| Does nothing, and costs nothing, for a player with neither poison nor venom | Policy |
| Says "Your poison has been cured." once the poison is gone, and nothing when venom becomes poison | Policy for the silence |

## Not sure yet

| Question | In use | What would settle it |
|---|---|---|
| What does the game say when Cure Me turns venom into poison? | Nothing | A cast while envenomed |
| Does Cure Me hold the player for one tick? The maintainer remembers a very short stall. `sub-820` does not show one: two attacks fired on the cast tick. An attack on the tick after a cast would not rule it out | No | Two casts in a normal game: one with the weapon off cooldown, one while running |
| Does Cure Me drop the attack target? In 6 of the 7 casts the player clicked the target on the cast tick or the one after, and the seventh was not in combat, so `sub-820` cannot tell | The target is kept | A cast in combat with no click on the target afterwards |
| Does Cure Me cast at all on a healthy player? | No | A cast with no poison |
| Can autocast be set, or does it fire, from the chosen book? | No | Setting it while swapped to the Ancient book |
| At what height is the swap's graphic drawn? | On the floor | A recording that logs its height |
| Do clicks made after the swap on its own tick work? | Only a target or a tile | Food or gear clicked right after the book, on one tick |
| Is healing held with the hits? | No: only hits are | A heal due during the delay |
| What do a teleport, a shove or a bind do during the delay? | They happen at once and end the walk | Any of them within two ticks of a cast |
| Which overhead does a held hit meet? | The one up when it came due | A prayer changed during the delay with a hit held, and its damage |

## Replays

Both spells raised `ENGINE_RUN_BOOTSTRAP_VERSION` to 42. Recordings from version 41 play back but cannot be continued.
