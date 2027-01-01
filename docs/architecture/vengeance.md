# Vengeance and the Lunar spellbook

What the simulator does, what each rule rests on, and what is still unsettled. Labels: **Wiki** = stated by the OSRS Wiki; **Maintainer** = the maintainer's account of the game; **Policy** = our choice, with no source. **Capture** = seen in a recording. Wiki pages were read on 2026-12-28 unless noted.

One recording shows it triggered: `sub-820`, a special-mode Great Olm raid. Four normal head attacks set it off. It stayed up through crystal bombs, a falling crystal, a crystal burst, a prayer sphere and a player swap.

## The spell

| Rule | Basis | Code |
|---|---|---|
| Level 94; Earth, Astral and Death runes. Rune quantities are not modelled, as for every spell | Wiki, [Vengeance](https://oldschool.runescape.wiki/w/Vengeance) | `src/data/spellRunes.ts` |
| Casting takes no attack time, and the spell can be recast after 50 ticks | Wiki, same page | `src/core/timers.ts` `castVengeance`, `src/core/SimulationEngine.ts` |
| The icon is "slightly greyed out" during the cooldown: the normal icon at 106/256 opacity, not the dark one of a spell that cannot be cast | Jagex's words and picture, [Architectural Alliance](https://oldschool.runescape.wiki/w/Update:Architectural_Alliance); the opacity is fitted to the picture | `spellIconOpacity` in `src/components/GamePanel/spellbookFilterUtils.ts` |
| The faded spell still takes a click, which only brings "You can only cast vengeance spells every 30 seconds." | Capture: 32 replies, as late as 48 ticks into the cooldown | `isSpellSlotEnabled` in the same file, `castVengeance` in `src/core/SimulationEngine.ts` |
| The cast is queued with the tick's other clicks, in order, so a staff equipped just before it pays for its runes, and an action lock drops it | Policy, the same as for a thrall | `cast_vengeance` in `src/core/SimulationEngine.ts` |
| The cast plays graphic 726 | Capture: `sub-820` shows it on what look like self-casts, and RuneLite's older `GraphicID` list calls 726 Vengeance and 725 Vengeance Other. The game's own names have them the other way round | `src/rs/config/spotanimtype/SpotAnimID.ts` |
| Recasting while it is still up only restarts the cooldown; two casts never stack | Policy | `castVengeance` |
| It stays up until a hit uses it, with no time limit | Policy: the Wiki gives no limit within a fight | `src/types/playerState.ts` `vengeanceActive` |

## The returned hit

| Rule | Basis |
|---|---|
| 75% of the damage taken, rounded down, at least 1 | Wiki |
| A separate hit beside a recoil ring's | Wiki says the two stack |
| Poison, venom and disease do not trigger it | Wiki |
| It lands one tick after the hit, as a ring's recoil does | Policy; the ring's timing is captured, Vengeance's is not |
| A hit of 0 does not use it up, nor does a hit from an attacker already dead | Policy |
| The player says "Taste vengeance!" as the hit lands, not when the damage is returned | Capture for the tick, 4 of 4 in `sub-820`; the words are the Wiki's |
| The boss's own damage rules and hit cap still apply, so Doom's shield turns it into 0 and Zulrah's dive delays it | Policy, the same as for a ring |

Code: `src/core/combat/recoil.ts` and `CombatSystem.queueRecoil`.

Each character has its own cast: a [simulated partner](simulated-partners.md) can cast Vengeance as the player can, and only a hit on that partner uses it. No partner role casts it today.

## Which hits can be returned

Recoil rings, Echo boots and Vengeance share one rule: a hit an NPC clearly dealt is returned, unless there is evidence against it. Hazards, poison, venom and disease are not. Where it is unclear who dealt a hit, it is not returned, Vengeance stays up, and the case is an open question below.

- An `NpcAttackRequest` always has an attacker, so it is returned unless it sets `notReturnable`.
- `EnvironmentalDamage` is a hazard, and is not returned, unless it names its NPC in `dealtById`. A new hazard is therefore safe by default.
- An NPC with `immuneToRecoil` takes nothing from any of the three.

| Case | Choice | Basis |
|---|---|---|
| Yama's fire across the floor, and his other hazards (`Fireball`, `VoidFlare`, `Waves`) | Not returned | Maintainer, for the floor fire. The others follow the same rule |
| Leviathan's bite | Returned | Wiki, [Leviathan Speed-Runner](https://oldschool.runescape.wiki/w/Leviathan_Speed-Runner): only its melee attack causes recoil |
| Leviathan's orbs, melee-style ones included | Not returned | Same page. That Vengeance follows the ring here, and stays up, is Policy |
| Great Olm's head attacks | Returned | Capture, `sub-820` |
| Great Olm's crystals, prayer spheres and portals | Not returned | Capture, `sub-820` |
| Duke Sucellus's ice shards | Returned | Wiki, same page as the slam: a ring of suffering rebounds them. That Vengeance follows the ring is Policy, and a shard then uses up a cast meant for the slam two ticks later |
| Sol Heredit's spear, shield and triple attack | Returned | Policy: the game's count of damage taken from NPCs rose for all 34 recorded hits. It did not for his beams, which are not returned |
| Verzik's Phase 2 urnbombs | Returned | Policy: the same count rose for both recorded hits |
| Duke Sucellus's slam and magic bolt | Returned | Wiki, [Duke Sucellus Speed-Runner](https://oldschool.runescape.wiki/w/Duke_Sucellus_Speed-Runner). The slam was a hazard before |
| Zulrah's tail | Returned | Recordings show a ring returning it. The Wiki's [Snake Rebound](https://oldschool.runescape.wiki/w/Snake_Rebound) task suggests the tail for a Vengeance kill |
| Verzik's Phase 2 bounce and blood spell | Returned | Policy: she aims both at the player and rolls to hit. Both were hazards before, so rings now return them too |
| Sotetseg's orbs, death ball and melee | Returned | Policy: they come from him ([Sotetseg 13](../encounters/sotetseg-policy.md)) |
| Sotetseg's wrong maze tiles, tornado and Shadow Realm damage | Not returned | Policy: they come from the room |
| Bee Swarm | Immune | Wiki, [Vengeance](https://oldschool.runescape.wiki/w/Vengeance#Exceptions) and the [immune list](https://oldschool.runescape.wiki/w/Category:Monsters_immune_to_recoil). That its sting leaves Vengeance up is Policy |
| Wardens' phantoms | Immune | Policy: the player cannot attack them |

## Not sure yet

The Wiki's boss and strategy pages do not say whether these can be returned, and no recording shows it.

Returned for now:

| Boss | Attacks | Why it is open | Listed in |
|---|---|---|---|
| Sol Heredit | Spear, shield, triple attack | Counted as damage from an NPC, but so are the Leviathan's orbs, which are not returned | [Sol register](../encounters/sol-heredit-unverified.md) |
| Verzik | Phase 2 urnbombs | The same | [Verzik questions](../encounters/verzik-open-questions.md) |
| Verzik | Phase 2 bounce, blood spell | Direct attacks, never recorded with Vengeance or a ring | [Verzik questions](../encounters/verzik-open-questions.md) |

Not returned for now:

| Boss | Attacks | Listed in |
|---|---|---|
| Sol Heredit | Grapple | [Sol register](../encounters/sol-heredit-unverified.md) |
| Vardorvis | Axes (5 likely hits, none counted as damage from an NPC), head | [Vardorvis 43](../encounters/vardorvis-open-questions.md) |
| Verzik | Phase 2 lightning and purple projectile, final green ball | [Verzik questions](../encounters/verzik-open-questions.md) |
| Xarpus | Retaliation | [Xarpus questions](../encounters/xarpus-open-questions.md) |
| Whisperer | Screech | [Whisperer questions](../encounters/whisperer-open-questions.md) |
| Doom of Mokhaiotl | Car slam, trample | [Doom 39](../encounters/doom-open-questions.md) |
| Javelin Colossus | Artillery | [Colosseum C22](../encounters/fortis-colosseum-open-questions.md) |

The amount the Great Olm's head takes is open too: what look like the four returns in `sub-820` all showed 0, where the simulator returns 2 to 4 ([Olm 37](../encounters/great-olm-open-questions.md)).

To settle one, take the hit with Vengeance up. Note whether "Taste vengeance!" appears and whether the boss takes a hit on the next tick. The same recording would settle the timing and the 0-damage policies above.

## The spellbook

- The Lunar book lists every spell in level order with Geomancy last, from the Wiki's [Lunar spellbook](https://oldschool.runescape.wiki/w/Lunar_spellbook) page (`LUNAR_GRID` in `src/components/GamePanel/spellbookFilterUtils.ts`). Only Lunar Home Teleport, Vengeance, and [Cure Me and Spellbook Swap](spellbook-swap.md) can be clicked. Vengeance Other and the rest are drawn disabled. Hovering a spell the simulator casts names the runes the player lacks for it.
- Humidify cannot be cast from the book, but the Great Olm's `Douse` uses it from level 68. Its unrecorded details are in [Great Olm questions](../encounters/great-olm-open-questions.md).
- Astral runes can go in the rune pouch.

## Replays

Vengeance raised `ENGINE_RUN_BOOTSTRAP_VERSION` to 41. Recordings from version 40 play back but cannot be continued.
