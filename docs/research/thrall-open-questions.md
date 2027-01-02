# Arceuus thralls: what is still unsettled

What the evidence does not settle about thralls ([`src/core/thralls/`](../../src/core/thralls/)),
what the simulator does meanwhile, and what would settle each question. Thralls are a player
mechanic shared by every encounter, so this lives here rather than under `docs/encounters/`.

Capture counts below cover the 61 Resurrect casts in 18 captures (every
`arceuus_resurrection_cooldown (12290)` 0→1 transition). The captures log only `opnpc*` and `oploc*`
client ops, not spellbook, item or prayer clicks.

## What is settled

| Behavior | Authority |
|---|---|
| Spell levels 38 / 57 / 76, runes, prayer cost 2 / 4 / 6, max hit 1 / 2 / 3, always a successful hit for 0 to max, attack speed 4, range 6 for ghost and skeleton | [/w/Thrall](https://oldschool.runescape.wiki/w/Thrall) |
| Duration 1 tick per current Magic level, doubled with the Master Combat Achievement rewards | /w/Thrall |
| A recast removes the old thrall and spawns the new one on the cast tick: cooldown varbit 0→1, grave message, old `del`, new `add`, spawn seq 13683, spotanim 1903, sounds 5063 and 5054, and the prayer drop, all in one tick | `colosseum-no-sol-packet-data.txt` tick 2162 |
| The first attack comes 4 ticks after the cast at the earliest (the first thrall projectile is at cast + 4 in 34 of 61 casts, later when the player was not yet attacking), matching `THRALL_SPAWN_SEQ_TICKS` | all 61 casts |
| Thrall sound attenuation is 1 tile, down from 12, since 3 November 2026 | [Update: Quest Month Kick Off, TFA Tweaks & More](https://oldschool.runescape.wiki/w/Update:Quest_Month_Kick_Off,_TFA_Tweaks_%26_More) |
| Thralls route around obstacles (13 July 2022, improved 31 January 2024) | /w/Thrall § Changes |
| The thrall spawns on a random one of the 8 tiles around the player, facing south (W 13, SW 8, SE 8, N 8, NW 8, S 7, E 5, NE 4 of 61 casts; `spawnangle=south` on all) | all 61 casts |
| Out of combat the thrall does not follow the player. When it stops attacking it stays on its tile facing its last target; it turns only with its first wander step, which carries `facing type=reset` | `duke-awakened-packet-data-2.txt` ticks 5469–5476; Yama captures with the player about 25 tiles away, e.g. `yama_forfeit_breath.txt` ticks 310–370 |
| A thrall keeps attacking the player's target for 16 ticks after the player's last attack and stops after that; it resumes the tick after the player's next attack. No launch in the solo captures comes more than 16 ticks after the player's last attack, 18 come 13 to 16 after it, and the next 4-tick slot is skipped each time | `duke-awakened-packet-data-2.txt` ticks 5452–5477 (last attack 5452, launches to 5468, none at 5472, resumed 5477); `yama-contract-of-glyphic-attenuation-packet-data-2.txt` ticks 19029–19052 |
| An NPC's projectile at another NPC gets no blanket extra tick when its target is processed first | `npcProjectileHitDelay` in [`npcAttackRequest.ts`](../../src/core/combat/npcAttackRequest.ts) (glyph endtimes 140 / 108 / 84 landing at +4 / +3 / +2) |

## 1. Cast ordering against the tick's other inputs

**Now:** a cast is one op in the tick's ordered input band (`processInputBand`), like a drink or a
prayer click. It runs at its place in click order and sees the prayer points an earlier op in the
same tick wrote, and an encounter's action lock (Inferno's wave-69 intro) drops it with the rest
of the queue. The recorded `castThrall` action is unchanged. Mark of Darkness and Death Charge
still run on the click.

**Why uncertain:** this treats a cast like every other client op the server reads in arrival order.
No capture shows how the game orders a cast after a same-tick drink: there are no click packets,
and same-tick co-occurrences only show the server's output order (prayer toggles and a cast at
`yama-packet-data.txt` tick 568 and `colosseum-no-sol-packet-data.txt` tick 2364; a potion drink
and a cast at `colosseum-no-sol-packet-data.txt` tick 2167). No cast falls inside a known action
lock.

**Record:** a capture that logs interface and item client ops. In one tick, drink a restore and
then cast a Resurrect with too little prayer for it, then the reverse order; cast during a busy
lock.

## 2. Resurrect cooldown: 16 or 17 ticks

**Now:** 16 ticks (`THRALL_RESURRECT_COOLDOWN_TICKS`), so the next cast is legal at cast + 16.

**Why uncertain:** every Resurrect spell infobox says 16 ticks
([Resurrect Greater Ghost, rev 15300140](https://oldschool.runescape.wiki/w/Resurrect_Greater_Ghost?oldid=15300140));
the article's "ten second cooldown" is that rounded. But `arceuus_resurrection_cooldown (12290)`
stays at 1 for **17 ticks** in 60 of 61 casts (set on cast tick C, cleared in tick C + 17). The
61st is 23 ticks, `colosseum-no-sol-packet-data.txt` 1770→1793, across a wave completion. Whether a
cast is accepted on C + 16 or C + 17 depends on where the varbit clears relative to input
processing, and no capture has a recast near the cooldown: the closest casts are 202 ticks apart.
A recording with a recast at + 19 is only an upper bound.

**Record:** recast as soon as possible, clicking the spell every tick from cast + 14, a few times.

## 3. Projectile timing and hit delay (settled)

Measured from every thrall projectile in the captures, with d the Chebyshev distance from the
thrall's tile to the target's south-west tile (what `projectileDistance` measures):

| Projectile | End time (client cycles) | Fit | Simulator |
|---|---|---|---|
| Ghost, `thrall_magic_travel (1907)` | 25 + 5·d | all but a handful of 2,888 launches, d = 0 to 12 | `{ delay: 15, lengthAdjustment: 10, stepMultiplier: 5 }` |
| Skeleton, `thrall_ranged_travel (1906)` | 67 + 5·d | every launch, d = 2 to 10 | `{ delay: 57, lengthAdjustment: 10, stepMultiplier: 5 }` |

The hit lands `floor(endtime / 30)` ticks after the launch: the ghost's splat comes at launch + 1
for end times 30 to 55 and launch + 2 for 60 to 85. At end time 25 (d = 0, the thrall on the
target's south-west tile) the hit is due on the launch tick, goes through the target's hit queue,
and lands at launch + 1 in 22 of 25 cases, because the target has already taken its turn by then.
The simulator steps a thrall off its target before attacking, so it never launches from d = 0;
those 26 captured launches show a ghost attacking from under its target, which is not modeled.
The skeleton samples are few (58 launches) and noisier beyond end time 87.

## 4. Cast confirmation message and the active flag

**Observed:** "You resurrect a … thrall." and `arceuus_resurrection_active (12413)` 0→1 come exactly
5 ticks after the cast tick in all 61 casts. The simulator sends no confirmation message.

**Open:** whether anything else waits for that tick. The first attack can come a tick earlier
(above).

## 5. Ghost impact graphic and sound; zombie sound range

**Now:** the ghost plays 211 at launch and 212 at the target, both range 1, with impact spotanim
1908 from an older Vardorvis recording; the skeleton plays 2700 at range 1 and the zombie 918 at
range 11.

**Why uncertain:** the 3 November 2026 update settles the range at 1. Whether 212 and 1908 still
occur does not follow: a newer recording lacks them, but its recorder logs no delayed spotanims,
and a range-1 sound at the target is not sent to a player further away. The zombie's range 11
needs its recording dated against that update.

**Record:** stand next to a ghost thrall's target with delayed spotanims logged.

## 6. Fitted values

| Value | Simulator | Evidence |
|---|---|---|
| Idle wander start chance | 1 in 27 a standing idle tick, only within 2 tiles of the spawn tile | Within 2 tiles of the spawn tile: 31 walks in 840 standing idle ticks (11 in 161 before the first attack, 20 in 679 after combat; the higher rate before the first attack is from only 4 stretches). Further away: 4 walks in 583 ticks, so a thrall left away from its spawn tile after a chase stays put. Steps in the 8 ticks before the thrall's next attack are pursuit and are not counted |
| Idle wander radius | 2 tiles around the spawn tile | most idle step destinations are within 2 tiles of the spawn tile, e.g. `yama_forfeit_breath.txt` ticks 289–370 |
| Range 5 from the target's south or west side | the axis that sets the distance decides | the article gives only the two numbers |
| A thrall hit wakes an idle NPC against the player; backstab treats the target as damaged by the player | follows "counts as the player's damage" | not observed |
| Lesser and superior NPC type ids | 10878/10879, 10881/10882, 10884/10885 | unnamed in the cache; captures name only the greater ids |

Each needs a recording or a policy entry the maintainers approve.

## 7. Routing

**Now:** pursuit takes hostile NPCs' greedy step while it makes progress. Once that is blocked
short of reach, a breadth-first search (`findNpcReachRoute` in `npcRouteFinding.ts`) finds the
nearest tile from which the thrall can attack, by the attack's own test (range at that tile, the
target's footprint, line of sight), and the thrall follows that route a step a turn until it is in
reach or the target changes. Idle wander checks steps with `canNpcTakeStep`, so it cannot cut a
blocked corner.

**Open:** the article says thralls route around obstacles, but not the goal tile or the tie-break.
Ours come from the search's neighbor order: deterministic, but not observed. A capture of a thrall
routing around an obstacle would settle both.

## 7a. Whether a click alone starts the thrall

**Now:** the thrall takes the player's target when the player's attack starts, and keeps it while
that attack is within the 16-tick window.

**Why uncertain:** every thrall engagement in the captures is consistent with this: the thrall's
first attack on a target never comes before the player's attack on it, and usually the tick after.
No case shows a click alone starting the thrall. One case is ambiguous:
`yama-contract-of-glyphic-attenuation-packet-data-2.txt`, thrall cast t19565, the player attacks a
void flare t19566 and clicks Yama t19568 while on cooldown; the thrall walks three tiles straight
toward Yama t19569–19571, the player's attack on Yama starts t19571 and the thrall's t19572. The
walk could be a wander (it ends 3 tiles from the spawn tile, one more than the fitted radius) or a
pursuit, but it does not fit pursuit of the void flare (the player's last attacked target, to the
south-west), and a ghost already 4 tiles from Yama was within its range of 6 before it moved.

**Record:** after more than 16 idle ticks, click a target out of reach and walk to it, watching
when the thrall moves; and attack a large target with a ghost from 4 to 6 tiles away.

## 8. Policy questions for the maintainers

- The Master Combat Achievements setting is off by default (`DEFAULT_MECHANICS_CONFIG`), since few
  accounts have the Master rewards.
- A thrall honors an encounter's `validateAttack` with its own attack kind, checked every turn
  before it moves or attacks, so it cannot kill Sol Heredit's beam crystals and solarflares (1 HP,
  not untargetable) when an attack input names one, and a zombie thrall does not melee Zuk. The
  article does not say how thralls treat targets the player cannot attack.
- A thrall still attacks a target immune to thralls (`NpcFormulaStats.immuneToThralls`, from the
  infobox's `immunethrall`) and deals 0. Of the shipped bosses that is Sol Heredit
  ([rev 15444281](https://oldschool.runescape.wiki/w/Sol_Heredit?oldid=15444281)) and the Doom of
  Mokhaiotl's shielded form, which judges its own as the hit lands. No capture has a thrall out
  during Sol's fight, so whether it attacks him at all is not recorded.
- Whether Mark of Darkness and Death Charge also move into the input band (question 1).
