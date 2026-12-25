# The Fractured Archive's weapons

Covers the Obligator (`ItemID.OBLIGATOR` 34715, uncharged 34717), Zorya's tome (34725, uncharged
34727) and the ascension crossbows (`ItemID.ASCENSION_CROSSBOWS = 34681`) with their bolts. Gameval
names are from RuneLite (BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`,
commit `31bc6440d20f26b0df355491bf03e6b20d78d77e`. Values marked **observed** are observed in game
(community encounter recordings; see
[the evidence doc](./weapon-wiki-gameval-evidence.md#community-encounter-recordings)), with counts;
sounds are counted only on the recording's own player. The Obligator and the ascension crossbows are
accepted with limitations (`WEAPON_VERIFICATION_LIMITATIONS` in `src/data/equipmentVerification.ts`),
and their cache stats are checked against the wiki by `src/types/__tests__/equipmentStats.test.ts`.
Zorya's tome is not implemented (see its section). The uncharged Obligator and the uncharged tome
are left out of the catalog (`EXCLUDED_EQUIPMENT_IDS` in `scripts/sync-osrs-data.ts`).

Each weapon has body type A and body type B (`_FEMALE`) clips and graphics. The player model renders
body type A, so only those are drawn, as for the Arkan blade's special graphic. The recordings show
both.

None of the weapons' clips or graphics has frame sounds in the pinned cache (2772). Their attack
sounds are server sounds sent only to the attacker. No other player's attack carries one as an area
sound in any recording, so every sound count below is the recording player's own.

## Obligator

From [/w/Obligator](https://oldschool.runescape.wiki/w/Obligator) (rev 15416856) and
[Module:CombatStyles](https://oldschool.runescape.wiki/w/Module:CombatStyles) (rev 15399017):

- Two-handed, +22 stab, -8 slash, +120 crush, +16 slash, +3 magic and +8 ranged defence, +40
  strength, +3 prayer, speed 5, range 1. The cache agrees for both ids.
- `CombatStyles|Extending chain mace`: Thrust (crush, Accurate), Thrust (crush, Aggressive) and Smash
  (crush, Aggressive). The new `extending_chain_mace` category. Smash attacks every 3 ticks; both
  Thrusts attack every 5 (`AttackStyleOption.attackSpeed`).
- Thrust "hit[s] up to two additional targets on or behind the main target, giving it an effective
  reach of 3 tiles". It does not pierce when the target prays Protect from Melee.
- Charged, each Thrust hitsplat rolls damage twice and keeps the higher roll. It rolls once more for
  each of the target's stab and slash defences that is above its crush defence, so up to four rolls.
- Charged, a large target takes 20% more damage when two of its tiles are in the player's 3x1
  attack range, and 40% more when three are.
- Smash is "standard damage", uses no charges, and hits one target.

In the simulator (`src/core/combat/player/obligator.ts`):

- The Thrust's rolls are a `highestOfUniformToMaxHit` damage profile. It compiles to a weighted
  roll: damage `x` weighs `(x + 1)^k - x^k`.
- The large-target bonus is a last max-hit stage of 6/5 or 7/5. The 3x1 range is read as the three
  tiles straight ahead of the player toward the main target. The bonus counts each target's own
  tiles in those three (`obligatorRangeTiles`): a 3x3 primary fills all three, but a 3x3 pierced
  behind a 1x1 primary may hold only one and get no bonus.
- The pierce reuses the supplemental-target path, as a chinchompa's explosion does. Up to two other
  NPCs with a tile in those three tiles are picked, nearest first. Each rolls its own accuracy and
  damage against its own defences and tiles in range. Single-combat encounters (`multiCombat: false`) get no
  pierce. The secondaries never consume a one-shot guaranteed maximum.
- Charges are not tracked: the charged id is always charged. The uncharged Obligator is not offered.

**Observed**, body type A ids by gameval name:

| Value | Id | Evidence |
|---|---|---|
| Thrust (both styles) | `TFA_HUMAN_OBLIGATOR_MULTIHIT` 15123 | 2205 multihits in 20 recordings (476 the recording player's, in 10); body type B's `_MULTIHIT_FEMALE` 15131 is not drawn |
| Thrust graphic | `VFX_OBLIGATOR_CHARGED_THRUST_MALE` 4423, height 0 | on every one of the 2205 multihits |
| Uncharged Thrust graphic | `VFX_OBLIGATOR_UNCHARGED_THRUST_MALE` 4424 | by name only |
| Smash | `TFA_HUMAN_OBLIGATOR_ATTACK` 15122 | 2 swings, no graphic |
| Idle, walk/turns, walk back, run | `_READY` 15118, `_WALK_F` 15119, `_WALK_B` 15120, `_RUN_F` 15121 | 537 pose sets in 21 recordings |
| Block | `TFA_HUMAN_OBLIGATOR_DEF` 15133 | 635 blocks |
| Hit delay | 1 tick | 466 of the recording player's 476 multihits land a tick after the swing |

Sounds ([/w/List_of_sound_IDs/12001–13000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/12001%E2%80%9313000),
rev 15411172), **observed**:

- Thrust: `tfa_obligator_multihit_prep_01` 12657 at 11 cycles, `_multihit_magic_stretch_01` 12654 at
  26 and `_multihit_metal_impact_01` 12655 at 30. Heard on 1100 of the recording player's 1109
  multihits, with either body type's clip.
- Smash: `tfa_obligator_attack_prep_02` 12652 at 6 and `_attack_whoosh_01` 12653 at 30, on both
  Smashes.

The weapon motion on the `attack_started` event (`WeaponMotion`, `thrust` or `smash`) picks the clip,
graphic and sound, because both styles are crush.

## Zorya's tome

Not implemented yet; removed from the simulator pending a better implementation. The notes below
describe the removed implementation and stay as research.

From [/w/Zorya's_tome](https://oldschool.runescape.wiki/w/Zorya%27s_tome) (rev 15405627):

- Two-handed, +45 magic, +1/+5/+5/+10 stab/slash/crush/magic defence, +15% magic damage, +2 prayer,
  speed 3, range 7. The charged tome's cache stats agree. The uncharged tome's cache prayer bonus is
  0, not the wiki's +2. The uncharged tome cannot attack, so it stays uncategorized and unoffered, like
  the other uncharged powered weapons.
- `CombatStyles|Powered Book`: Accurate and Longrange, the new `powered_book` category (range 9 on
  Longrange). Its style icons are not mirrored, so its buttons show only their labels.
- Maximum hit `floor(Magic / 3) - 10`, 18 at the 85 Magic requirement (`poweredStaffData.ts`). Below
  30 Magic the formula goes negative; the simulator stops it at 0, so a landed cast deals the magic
  minimum of 1.
- Zorya's flow, the special: 50% energy, +150% accuracy and +60% damage. A successful hit gives "the
  next three attacks from the tome" the same increases, "attacking every 2 ticks instead of every 3".
  A special cast while those attacks are stored adds up to three more, to at most five. That cast's
  own increases stack, to +300% and +120%. The stored attacks last 30 seconds, through weapon
  switches, and each one used restarts the 30 seconds. "Teleporting clears any stored buffed
  attacks." The page names no exception, so the simulator clears them on every teleport, including
  an encounter's scripted one (`SimulationEngine.teleportPlayer`, such as the Inferno's move to Zuk).
- Bug note: "The initial hit of Zorya's Flow does not benefit from the +2 attack range of the
  Longrange attack style." (`SpecialAttackDef.withoutLongrangeRange`).
- [/w/Successful_hit](https://oldschool.runescape.wiki/w/Successful_hit) (rev 15341618): a successful
  hit is one whose accuracy roll lands, even if it deals 0.

In the simulator (`src/core/combat/player/zoryasFlow.ts`): the stored attacks are `PlayerActor.zoryasFlow`,
kept like the Soulreaper axe's stacks. `processPlayerAutoAttack` updates them after the attack's rolls,
so a special's buff never boosts that special. `SimulationEngine` expires them in the player timer band,
before the tick's attack. While attacks are stored, the tome attacks every 2 ticks
(`resolvePlayerAttackParams`). The increases are a last accuracy and max-hit stage
(`zoryasTomeProfile` in `playerAttackProfileSelection.ts`).

Simulator readings of what the wiki leaves open:

- A special does not spend a stored attack.
- A special keeps the tome's 3 ticks even while buffed (`attackSpeedOverride: 3`). **Observed**: the
  next cast comes 3 ticks after 21 of 27 specials, and never sooner. The rest are later.
- A missed special leaves the stored attacks as they were.
- A buffed ordinary cast that misses still uses one up.

**Observed**: 85 casts and 27 specials in 5 recordings. In the 3 runs of five uninterrupted casts
after a special, the first three casts are each followed by the next one 2 ticks later. The fourth
cast is followed 3 or more ticks later.

| Value | Id | Evidence |
|---|---|---|
| Cast | `TFA_HUMAN_ZORYA_TOME_ATTACK` 15139 with `VFX_ZORYA_TOME_STANDARD_SPOTANIM` 4433, height 0 | 85 casts |
| Projectile | `VFX_ZORYA_TOME_PROJ` 4427: leaves at 30, heights 140/124, slope 25, start offset 75 | 75/75 attributed |
| Special | `TFA_HUMAN_ZORYA_TOME_SPECIAL_ATTACK` 15140 with `VFX_ZORYA_TOME_SPEC_SPOTANIM` 4432 | 27 specials, the recording player's one dropping 50% |
| Special projectile | `VFX_ZORYA_TOME_SPECIAL_PROJ` 4428, the cast's launch | 26/26 |
| Flight | lands at `35 + 5 × distance` to the target's footprint | 54 of the 70 attributed casts (distance 1–9); the rest land 5 or 10 cycles later, against moving targets |
| Idle, walk/turns, walk back, run | `_READY` 15135, `_WALK_F` 15136, `_WALK_B` 15137, `_RUN` 15138 | 27 pose sets |
| Block | `TFA_HUMAN_ZORYA_TOME_DEFEND` 15141 | 21 blocks |

Every recording was made after the 18 November 2026 change that made the tome's projectiles "travel
faster and ... less affected by distance" (/w/Zorya's_tome § Changes). The impact graphics
(`VFX_ZORYA_TOME_IMPACT` 4429 and the special's 4430 and 4431) are not drawn, because no height for
them is established.

Sounds, **observed**: `tfa_zaryas_tome_book_standard_attack_projectile_01` 12662 at 0 on all 5 of the
recording player's casts, and `_special_attack_projectile_01` 12661 at 0 on its one special. That
special also carried 1460 at 60 cycles. One observation does not establish it, so it is not played.

## Ascension crossbows and bolts

From [/w/Ascension_crossbows](https://oldschool.runescape.wiki/w/Ascension_crossbows) (rev 15411492):

- Two-handed, +3 magic, +34 ranged, -7 stab and -5 slash defence, +10 magic defence, speed 3, range
  6. `CombatStyles|Crossbow`: 3 ticks on Accurate and Longrange, 2 on Rapid, range 8 on Longrange.
  The PvP speed is not modeled; NPCs are the only targets.
- "The crossbows can only fire ascension bolts and their gem-tipped variants". The enchanted bolts
  "can only be used with the ascension crossbows". Dizana's quiver holds any bolts, and the wiki
  counts it among the crossbows' ammo savers (`ammoCompatibility.ts`).
- "their chance to trigger the effects of enchanted bolts is reduced by 50%".
  [/w/Diamond_ascension_bolts_(e)](https://oldschool.runescape.wiki/w/Diamond_ascension_bolts_%28e%29)
  (rev 15417605) gives "a 5% chance" of Armour Piercing, up to 115% of the max hit. The simulator
  halves the diamond bolts' 10% to 5%, and the onyx bolts' 11% to the 5.5% that
  [/w/Onyx_ascension_bolts_(e)](https://oldschool.runescape.wiki/w/Onyx_ascension_bolts_%28e%29)
  (rev 15406633) gives. Both effects are in [enchanted-bolts.md](./enchanted-bolts.md).
- Bolt ranged strength: +53 for ascension bolts
  ([rev 15402817](https://oldschool.runescape.wiki/w/Ascension_bolts)), +58 for the diamond and onyx
  bolts and their (e) copies (rev 15406621, 15406632). The cache agrees.
- "It'll remember what side you fired with last and always alternate, even after swapping npcs!"
  (Mod Hend, cited in § Trivia).

In the simulator (`src/core/combat/player/ascensionCrossbows.ts`), the last side fired is
`PlayerActor.ascensionCrossbowSide`. The first shot is the right one; **observed** in all 8
recordings that show the recording player's first shot. The side rides on the `attack_started`
event as its `WeaponMotion` (`right` or `left`), which picks the clip and the flight.

**Observed**: 1440 right and 1293 left shots in 19 recordings (606 the recording player's, in 8).
All of them fire diamond ascension bolts (e).

| Value | Id | Evidence |
|---|---|---|
| Right shot | `TFA_HUMAN_ASCENSION_CROSSBOW_FIRE_RIGHT_PVN` 15116; bolt leaves at 30 and lands at `32 + 5 × distance` | 1421/1440 |
| Left shot | `_FIRE_LEFT_PVN` 15114; bolt leaves at 32 and lands at `30 + 5 × distance` | 1275/1293 |
| Bolt | heights 167/146, slope 5, start offset 126; no player graphic | as above |
| Diamond bolts | `ASCENSION_CROSSBOWBOLT_DIAMOND_TRAVEL` 4439 | all shots |
| Onyx and plain bolts | `ASCENSION_CROSSBOWBOLT_ONYX_TRAVEL` 4438, `ASCENSION_CROSSBOWBOLT_TRAVEL` 4437 | by name only |
| Hit delay | `1 + floor(end / 30)`, both sides | the recording player's 606 shots |
| Idle, walk/turns, run | `_READY` 15110, `_WALK_F` 15111, `_RUN` 15112; walk back 4227 and turns 821/822/823, the defaults | 296 pose sets in 19 recordings |
| Block | 424, the unarmed block; the crossbows have no block clip of their own | 163 blocks |

The non-`_PVN` fire clips (15113, 15115) are the PvP ones and are not drawn.

Sound, **observed**: `tfa_ascension_crossbow_proj_01` 12648 at 0 on all 606 of the recording player's
shots, on either side, in place of the crossbows' shared 2695.

## Open questions

- **Obligator geometry.** The pierce and the large-target tiles use the three tiles straight ahead
  of the player toward the target. The wiki gives no exact shape for "on or behind", and line of
  sight is not checked.
- **Obligator against Protect from Melee.** NPC protection prayers are not modeled, so the pierce
  never stops for one.
- **Obligator splats.** The recordings occasionally show a second small hitsplat on a Thrust target,
  and 2–3 targets hit. The simulator makes one hitsplat per target, as the wiki describes.
- **Uncharged Obligator.** It is not observed, so it is not offered.
- **Zorya's tome**, for a future implementation:
  - **Zorya's flow edge cases.** These are the readings listed above: a special while buffed, a
    missed special, and expiry.
  - **The tome's max hit at very low Magic.** The page gives only the formula; 0 below 30 Magic was
    the removed implementation's floor.
  - **Scripted teleports.** Whether the game's forced moves (the Zuk intro's) clear the buff is not
    established; the wiki's plain "Teleporting" was read to include them.
