# Bone daggers, dragon daggers and weapon poison

Covers the dragon dagger (`ItemID.DRAGON_DAGGER = 1215`, `_P = 1231`, `_P_ = 5680`, `_P__ = 5698`), the
bone dagger (`ItemID.DTTD_BONE_DAGGER = 8872`, `_P = 8874`, `_P_ = 8876`, `_P__ = 8878`), Backstab, and
the poison the (p) variants lay. Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Values marked **observed** are observed in game
(community encounter recordings; see [the evidence doc](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)),
with counts. All eight are accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Combat

From [/w/Dragon_dagger](https://oldschool.runescape.wiki/w/Dragon_dagger) (rev 15182980) and
[/w/Bone_dagger](https://oldschool.runescape.wiki/w/Bone_dagger) (rev 15320268); every poison of a
dagger has the same bonuses:

- Dragon dagger: +40 stab, +25 slash, -4 crush, +1 magic attack and defence, +40 strength.
- Bone dagger: +5 stab, +3 slash, -4 crush, +1 magic attack and defence, +4 strength.
- Both: `CombatStyles|Stab Sword`, speed 4, range 1, which is Stab (stab, Accurate), Lunge (stab,
  Aggressive), Slash (slash, Aggressive), Block (stab, Defensive): the `stab_sword` category.

The simulator reads the bonuses and speed from the pinned cache; `equipmentStats.test.ts` checks the
cache against these values, and `src/data/__tests__/specialAttacks.test.ts` checks the cache's
special attack costs (25% and 75%).

## Swings, poses and blocks

| Weapon | Value | Source |
|---|---|---|
| Dragon daggers, stab styles | `HUMAN_DDAGGER_LUNGE` 376 | **observed**: 20 swings of the (p++), all on other players |
| Dragon daggers, Slash | `HUMAN_DDAGGER_HACK` 377 | gameval only; not observed |
| Bone daggers, stab styles | `HUMAN_SWORD_STAB` 386 | **observed**: 16/16 of the (p)'s Lunge swings, the recording player's |
| Bone daggers, Slash | `HUMAN_SWORD_SLASH` 390 | the plain bone dagger's generated set; not observed |
| Both, poses | the default 808 set | **observed**: 4 (p++) and 8 bone dagger (p) pose sets |
| Both, block | `HUMAN_DDAGGER_BLOCK` 378 | **observed**: 3 (p++) blocks and the bone dagger (p)'s 1 (with a Book of the dead, which declines to block) |

A defender still blocks with its own clip (4177, 3 dragon dagger (p++) blocks observed).

No recording shows the plain dragon dagger, its (p) or (p+), or the bone dagger, its (p+) or (p++).
They are assumed to swing, sound and special as their observed sibling, because each pair differs only
in the poison: the wiki gives every variant one table of bonuses, one special and one set of styles.

## Sounds

Names from [/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000)
(rev 15411138) and [/w/List_of_sound_IDs/1001–2000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/1001%E2%80%932000)
(rev 15411137). All play on the swing with no delay.

- Bone daggers, stab styles: `stabsword_stab` 2549, **observed** on 16/16 of the (p)'s Lunge swings.
  Slash is not observed and plays `stabsword_slash` 2548, the pair the fang and rapier play.
- Dragon daggers: no ordinary swing of the recording player's is observed, and other players' swing
  sounds cannot be told apart (no server or area sound recurs on their 376 cycles). They keep the
  generic stab 2517 and slash 2500.
- Puncture: `puncture` 2537, **observed** on 11/11 of the recording player's (p++) specials.
- Backstab: `DTTD_bone_dagger_stab` 1084, **observed** on 3/3 of the (p)'s specials, each the only
  player animation in its cycle.

None of 376, 377, 386, 1062, 4198, or the graphics' sequences 1063 and 4225, carries frame sounds in
the pinned cache (2772).

## Puncture

The dragon dagger's special is unchanged here: 25% energy, two hits with +15% accuracy and damage,
rolled against slash (`PUNCTURE` in `registry.ts`). **Observed**: 25/25 (p++) specials play `PUNCTURE`
1062 with `SP_ATTACK_PUNCTURE_SPOTANIM` 252 at height 96.

## Backstab

From /w/Bone_dagger § Special attack and [/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks)
(rev 15410960):

- 75% energy.
- It "will never miss as long as the target has not been damaged previously or you weren't the last
  one to damage the target". Otherwise it is an ordinary attack: the Special attacks page lists no
  damage modifier, and no attack modifier beyond the guaranteed hit.
- It lowers the target's Defence by the damage dealt, and "the defence lowering is only applied when
  the target doesn't currently have their defence levels lowered": Mod Ash, cited there, "they'll
  only try to reduce it if it's on (or above) its base level at the time".

**Observed**: 3/3 of the (p)'s specials drop 75%, and play `DTTD_PLAYER_STAB_BONE_DAGGER` 4198 with
`DTTD_DAGGER_SP_ATTACK_SPOTANIM` 704 on the player at height 0, with no delay. 4198 is the special,
not an ordinary swing: no ordinary swing plays it.

In the simulator:

- `NpcActor.lastDamagedBy` holds the source of the latest attack hit that dealt the NPC damage,
  written by `CombatSystem`. Backstab is guaranteed unless that source is the player
  (`backstabProfile` in `playerAttackProfileSelection.ts`).
- The drain is a `drain_defence` effect by the damage dealt, with `onlyFromBaseLevel`: refused while
  any Defence drain stands (`postHitEffects.ts`).

## Weapon poison

From [/w/Poison](https://oldschool.runescape.wiki/w/Poison) § Weapon poisoning (rev 15409179):

- "A player must land a successful hit with the poisoned weapon to have a chance at poisoning their
  enemy. The chances of inflicting poison are 1/4 for melee": Mod Ash, cited there, "not
  material-dependent. Damage must be non-zero."
- Melee severities: weapon poison 20, (+) 25, (++) 30, which start at 4, 5 and 6 damage.
- /w/Dragon_dagger: the poisoned dagger's special "can occasionally stack with the poison damage", so
  each of Puncture's hits can poison.

`src/core/combat/player/weaponPoison.ts` lists the six poisoned daggers by exact id. At launch, each
melee hitsplat rolls 1/4 off the seeded stream (as Smoke's 1/8 does) and, on a success, carries a
`poison` post-hit effect. `CombatSystem` lays it only on a hit that deals damage, through the NPC
poison owner (`npcPoison.ts`), which keeps the greater severity and an existing pulse clock. An
unpoisoned weapon draws no roll, so no other weapon's rolls move.

## Open questions and policies

- **"Damaged".** Taken as an attack's hit dealing damage above 0, from any attacker. A 0 splat does
  not count, and neither do poison, venom or burn pulses, which do not pass through the hit path.
  Unverified.
- **Ranged poison** (1/8 chance, severity 14 lower) is not modeled: no poisoned ranged weapon is in
  scope.
- **Unobserved variants and Slash** as above, a policy until observed.
