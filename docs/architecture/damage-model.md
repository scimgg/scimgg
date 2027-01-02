# Damage Model

The code is the specification. Every formula lives in a small module under
[`src/core/combat/`](../../src/core/combat/), locked by tests beside it. Cite the OSRS Wiki,
RuneLite (by path and commit) or a capture (by file name and line or tick) next to the constant you change, in the source;
do not restate formulas here.

Callers outside `src/core/combat/` import the shared formula surface (accuracy, formula inputs and
types, `calculateMaxHit`) through the [`formulas.ts`](../../src/core/combat/formulas.ts) barrel.
Other modules are imported directly by their owners.

## Player attack pipeline

Player attacks are split so the deterministic projection (Practice's Stats and the DPS overlay)
and the random resolution cannot diverge:

1. **Plan:** `planPlayerAttack` turns a request and profile into a `PlayerAttackPlan` (per-hit max
   hits, accuracy rolls, delivery). An unsupported profile returns `gaps` instead of numbers.
2. **Project:** `projectPlayerAttack` walks the plan's probability branches, with no RNG.
3. **Resolve:** `resolvePlayerAttack` consumes the same plan with the engine's seeded `random`.

NPC attacks use `resolveAttackRequest` / `resolveNpcAttack`. `CombatSystem` owns the ordinary
NPC-to-player calculation-time HP cap ([tick eating](tick-eating.md)).

## Encounter damage modifiers

An encounter attaches its modifiers when it commits the hit, and the pending hit carries the
sampled values so later health changes cannot rewrite it. A windup cue is not necessarily
commitment (e.g. Yama ranged/magic commit at release, melee at its cue).

| Seam | Side | Effect |
|---|---|---|
| `EncounterEngineRules.playerMinimumHit` | player | floors an accurate roll; maximum unchanged |
| `EncounterEngineRules.playerDamageRoll` | player | per attack (style and target): each hit rolls `rolls` times from `minimumPercent` of its max hit to the max and keeps the highest, instead of lifting lower rolls to the minimum (exceptions on the hook). Swarm's 40% cap gives way to it (`playerAttackProfileSelection.ts`); the other specials keep their own damage rules under it |
| `EncounterEngineRules.playerAttackAlwaysAccurate` | player | per attack (style and target), ORed with the target's `alwaysAccuratePlayerHit`; a forced miss or an immunity still wins |
| `EncounterEngineRules.validateAttack` | player | per attack kind and target: `false` makes every hit miss. The attack still rolls, so the random stream is the same, and deals nothing |
| `EncounterEngineRules.resolveTargetHitDamage` | player | per hit, as it lands: what the target makes of it (a share, a cap, nothing, healing), and whether it can be drained |
| `NpcAttackRequest.damageBonusPercent` | NPC | `roll + floor(roll × pct / 100)` on an accurate roll, before prayer |

Current consumer: Yama Bloodied Blows' Wretched Strength uses `playerMinimumHit` and `damageBonusPercent` off one quantity
([`wretchedStrength.ts`](../../src/npcs/yama/wretchedStrength.ts)). They are two measured shapes,
not one mechanic wired twice: [contract mechanics §2.5](../encounters/yama-facts-spec.md#25-bloodied-blows).

The first four player seams are read at launch, so the DPS projection reads them too and agrees with the live roll. A forced
miss is part of the plan (`ReadyPlayerAttackPlan.forcedMiss`): one verdict gives the projection its 0 DPS, 0 max hit and plain
attack interval (no Blood Moon), the hit its Expected 0, and the launch its miss.
`resolveTargetHitDamage` is read at impact, and also asked at launch what the attack would deal as things stand
(`TargetHitParams.projectedLaunch`), when it must change nothing. `landedPlayerHit`
([`playerHitApplication.ts`](../../src/core/combat/playerHitApplication.ts)) applies that answer after the swing's multipliers, for
the projection and for the one roll that depends on it: the second hit of the Tonalztics' Division, which rolls against a
drained Defence only if the first hit still deals damage. The DPS, max hit and Expected readings are therefore 0 while
nothing hurts the target, a third on the wrong part of Olm, and 0 for the shadow spell that stuns the Leviathan. The
projection asks about an attack launched now, on the tick it would land: `playerAttackImpact`
([`playerAttackDelivery.ts`](../../src/core/combat/player/playerAttackDelivery.ts)) gives both it and the attack their hit delay.
A hit that lands after the target's state changes can still deal something else.

A special's own cap on a hit (`PlannedHit.damageCap`, the dark bow's 48) is applied after these seams, which read the roll
without it. No source gives that order.

The Awakened Leviathan uses `playerAttackAlwaysAccurate` and `playerDamageRoll` for ranged inside its pathfinder's area and at its wound ([policy](../encounters/leviathan-policy.md)). A best-of roll is planned as one weighted draw over its distribution (`highestOfUniformRolls`, as the charged Obligator's Thrust is), so it consumes one random number, not one per roll.

## Slayer helmet and black mask

The simulator assumes the player is on a Slayer task wherever one can cover the target, and gives the bonus of a Slayer
helmet, or of the black mask it is made from, only there: `NpcFormulaStats.slayerTaskEligible`, from `slayerTask` in `monsters.json`, which is set on the rows whose Wiki
infobox names a Slayer master that assigns them. Each target is judged alone, so a Goblins task covers Graardor's sergeants
while a boss task covers him. Stats written by hand carry no flag and get no bonus.

| Encounter | Bonus | Source |
|---|---|---|
| Inferno, every NPC of it | yes, TzHaar | infoboxes |
| Zulrah; her snakelings | yes, a boss task; no | infoboxes: the snakelings' names no task or master |
| General Graardor; his sergeants | yes, a boss task; yes, Goblins | infoboxes |
| Awakened Duke, Leviathan, Vardorvis, Whisperer | no | `/w/Slayer_helmet` rev 15389555: the bonus leaves out the Awakened variants even on their task. Their infoboxes name the masters all the same, so each boss's own factory clears the flag |
| Yama and his void flares, Doom of Mokhaiotl, Sol Heredit | no | `/w/Boss_Slayer` rev 15412874: never part of any Slayer task |
| Colosseum waves, bees and totems | no | infoboxes: no task or master |
| Great Olm; Sotetseg, Xarpus, Verzik and their adds; Tumeken's Warden | no | `/w/Boss_Slayer`: no raid is |

## Weapon categories

A weapon's category decides its attack styles, and so the stance bonus, the defence rolled against and the hit delay
(`findWeaponCategoryKey`, [`attackStyles.ts`](../../src/types/attackStyles.ts)). `ITEM_WEAPON_CATEGORY` names it for the
weapons we have looked at; any other weapon takes the category the equipment catalog gives it.
That only settles the styles: such a weapon stays unverified, and a passive of its own is not modeled unless the code says so.

A bow or crossbow also needs its ammunition ([`ammoCompatibility.ts`](../../src/core/combat/ammoCompatibility.ts)). It fires
its own type, needing no more Ranged than the bow does. That one rule gives every limit we have a quote for; for the other
weapons it is assumed. The type, the level and whether the bow makes its own shots are item params of the game cache, which
`sync-osrs-data.ts` writes into `equipment.json`, so a new bow there needs no code. The plain wooden bows and metal crossbows
mostly have no type in the cache and take it from their names.

`weaponAttackGap` ([`weaponAttackGap.ts`](../../src/core/combat/weaponAttackGap.ts)) refuses the attack of a weapon we cannot
give the right numbers, and the item's card says why. Its manual casts still work. The refused are bows, crossbows and
blowpipes whose ammunition we do not know, uncharged weapons, powered staves without a known base max hit, and weapon
categories without attack styles here.

Only what the catalog itself calls Unarmed, such as a lyre, attacks as if unarmed.

## After the damage roll

`postRollBonus` on a damage profile scales the damage rolled, each step floored, rather than the max hit, so some totals
never appear. Mark of Darkness has one on a demonbane spell, and
[Wretched Strength](../research/dharoks-greataxe.md#wretched-strength) on a hit with Dharok's full set.

## Spellbook casts

What gear and Magic level add to a spell is in [`spellBonuses.ts`](../../src/core/combat/player/spellBonuses.ts) and the
spell stages of [`ordinaryAttackModifiers.ts`](../../src/core/combat/player/ordinaryAttackModifiers.ts), in the order
`/w/Maximum_magic_hit` (rev 15414371) gives. Mark of Darkness is applied after the roll, and the max hit that is shown, drawn
as a max-hit splat and read by an encounter's minimum hit is the highest the roll can reach with it.

Tumeken's shadow multiplies only its own built-in spell, never a spell cast with it in hand.

Not settled by a source:

- Whether a drain below the base Magic level lowers a spell's tier. It does not here.

## Policies backed by the DPS calculator

Where the wiki's articles are silent, and in a few places where its DPS calculator contradicts them, the simulator follows
the calculator, compared as a black box: what it shows, never its code. These are simulator policies, not sourced rules. They
are marked beside the code and listed, with the differences we keep, in the
[DPS calculator comparison](../research/dps-calculator-comparison.md).

## Target levels

The defence rolls and the Twisted bow's scaling read the target's current levels, drains included. For the bow that
rests on the wiki's DPS calculator alone: `/w/Twisted_bow` (rev 15385385) says "the target's Magic level", and no
capture has a Twisted bow shot after a Magic drain. The Magic attack bonus it also reads is never drained.

Every drain goes through `drainNpcStat` ([`NpcActor.ts`](../../src/core/actors/NpcActor.ts)), which stops at 0 or the NPC's
floor and stores only the levels it took. Drains that were quoted from the wiki sit beside their effect in
[`postHitEffects.ts`](../../src/core/combat/player/specialAttacks/postHitEffects.ts) and its `types.ts`. Three are easy to get wrong:

- **Soul Rend** (Eye of Ayak) lowers the Magic Defence *bonus*, not the Magic level. The full total is kept, and taken off
  whatever positive bonus the target has at the time (`npcDefensiveBonuses`).
- **Condemn** and **Weaken** are sized from the target's maximum levels, which for contracted Yama are his normal form's
  (`NpcActor.drainReferenceLevels`). Percentage drains of the current level are not.
- **Warstrike** carries past Defence only once Defence is at 0, so a Defence floor above 0 stops it there.

Drained levels come back one at a time on the NPC's regeneration clock
([open questions](../encounters/npc-regeneration-open-questions.md)). The Magic Defence drain does not.

Simulator policies, with no source found:

- Backstab's flat drain does not carry past Defence.
- An NPC has no Prayer level, so Warstrike skips that step.
- An NPC that refuses stat drains refuses Soul Rend's too.

## Poison and venom on NPCs

[`npcPoison.ts`](../../src/core/combat/npcPoison.ts) holds both on the player's severity scale. The weapons that lay them are in
[`weaponPoison.ts`](../../src/core/combat/player/weaponPoison.ts). Neither is in the projected DPS.

Whether an NPC takes venom, refuses it or turns it into poison is its `immunities.venom` in `monsters.json`: a percentage, or
`"Poison"`. That row is all a new NPC needs. How often the blowpipe lays it, and the severity venom turns into, are cited beside
`BLOWPIPE_VENOM_CHANCE` and `CONVERTED_VENOM_SEVERITY`.

Open:

- The blowpipe's venom is laid only by a hit that deals damage, as poison is, and its special can lay it. Both are policies.
- Not modeled: the serpentine helm's chance with other weapons, and the venom of the tridents of the swamp, the Toxic staff
  of the dead and the Noxious halberd.

## Measured DPS

Practice's Actual and Expected rates ([`measuredDps.ts`](../../src/components/measuredDps.ts)) divide the damage dealt to
the target by the time the attacks on it took. Each attack records when it launched and the interval before the next one on
its opening hit (`DamageHistoryEntry.attackCycle`): the speed it really had, Blood Moon's tick off included, and the
thrall's own for a thrall. So a swap of weapon or target changes no time already spent:

- an attack followed by another on the same target took until that one launched, a pause between them included;
- one followed by an attack on another target took its own interval;
- the last one takes its interval from the tick it lands, and then the time runs on until the next.

The player and their thrall attack side by side, so the longer of their two times counts. A replay reads the same numbers,
as both come from the recorded state. An entry recorded before `attackCycle` counts from the tick it landed, at the attack
speed its frame shows, or four ticks without one.

Both count the same sources: the player's attacks, and their thrall's, each hit's expectation taken after the target's own
rule (`resolveTargetHitDamage`). Burns, poison, recoil and Vengeance are in neither. They have no expected value recorded, and
in Actual alone they would read as luck.

One limit is known:

- Expected counts overkill. Actual stops at the target's remaining Hitpoints, but an attack's expected damage is fixed
  at launch, when hits still in the air make the Hitpoints it will land on unknown. The difference is confined to a
  target's last hits.

## Known gaps

Anything the model refuses to guess is a `CalcGap`
([`combatGaps.ts`](../../src/core/combat/combatGaps.ts)). A profile carrying gaps plans as
unsupported rather than returning a number the source cannot back.

The same result covers an attack the game does not make (`REFUSED_BY_TARGET`): an Arceuus Demonbane spell on anything but a
demon (`/w/Demonbane_spells` rev 15148993), and the Bone staff, its manual casts included, on anything but a rat
(`/w/Bone_staff` rev 15192241). The Bone mace and shortbow are limited the same way, and a throw of Holy water to demons
(`WEAPON_TARGET_LIMITS`), by the calculator. Nothing is cast or spent, and the DPS projection has no number for it.

The dark bow's two arrows roll separately (`/w/Dark_bow` rev 15430277) but land together: no source for the second one's
own hit delay was found.

Because a gap blocks the whole attack, a rounding the source leaves open but whose behavior is
otherwise settled is modeled and flagged here instead. The wiki states neither rounding of
Osmumten's fang's 15-85% passive roll. Both ends are floors: the minimum is `floor(max * 15 / 100)`
and the top is the max hit less that minimum. A capture shows a true max of 28 capping ordinary
swings at 24
(capture `weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt`,
ticks 497-522), as does the wiki's worked example (max 60 rolls 9-51); /w/Maximum_melee_hit's ×0.85
multiplier would floor 28 to 23, and the capture overrides it. The floored 15% minimum,
shared with Eviscerate, fits that example but is otherwise unverified.

Behead's minimum floors on the same footing. Which max hit it is a share of is
[the DPS calculator's](../research/dps-calculator-comparison.md#rules-taken-from-it) reading: the one captured Behead (the
capture above, tick 473) is a max hit, 41, and leaves the minimum open.

## Commit discipline

Floors do not commute with multiplication, so staged floors are never merged into one expression,
even when a spot check agrees. Keep each stage where the source puts it.
