# Player Spell Visual Coverage

Coverage of the actual [combat catalog](../../src/data/osrs/spells.json), not a spellbook/wiki count: **43 castable combat spells**, comprising 21 standard, 16 Ancient and 6 Arceuus. All but Entangle, which is cast by hand only, are returned by `getAutocastableSpells`; Lunar contributes zero entries. [The registry test](../../src/data/__tests__/spellVisuals.test.ts) computes this coverage and pins the exact uncovered names.

**40 profiles implemented; 3 unimplemented.** All 16 Ancient attack spells have packet-backed profiles. Six standard spells are drawn in the spellbook but not in the catalog; see [Drawn-only standard spells](#drawn-only-standard-spells). A missing complete profile does not mean every animation/FX ID is unknown. The remaining-field table below preserves partial evidence.

This is presentation data only. It does not change damage, accuracy, healing, binding, attack speed, AoE selection or damage scheduling. Ancient presentation includes captured projectile origins, actor-effect heights and client-cycle impact timing; standard spell geometry remains modeled.

## Evidence Rules

- `A` means the player's casting **SeqType**, not the sequence animating a spell effect. `C/T/H` mean caster/travel/successful-hit **SpotAnimType** IDs.
- `none` is an established absent effect, represented by `-1`. `?` is unresolved, never encoded as `-1` to complete a profile.
- Named standard spell assets establish presentation identity, not server geometry or timing. Some names differ from the spell's, for example `HUMAN_CAST_SURGE`, `CRUMBLEUNDEAD`, `SLAYER_MAGICDART` and the misspelled `GUNTHIX_CLAW`.
- Ancient gameval labels alone are candidates, not spell mappings: the captured Ice Burst impact is 363, despite the `ICE_BLITZ_IMPACT` label. Ancient rows rest on a captured spell selection plus the corresponding cast/FX packet.
- Sources: packet captures, RuneLite gameval metadata (BSD-2, pinned in the [Source Index](#source-index)), and the rsmod (ISC) and 2004Scape (MIT) corroboration cited below.

## Presentation Model

The 20 elemental standard spell profiles share one generic model for slope and timing, and use corroborated 92/124 spotanim defaults, not universal per-spell measurements:

| Field | Value | Basis |
| --- | ---: | --- |
| `projectileStartHeight` | 172 | **Corroborated.** Captured directly, and [2004Scape/Server][2004scape] (MIT, commit `647886c`) `magic_combat_spells.dbrow` stores 43 in that revision's 1/32-tile units (43x4 = 172) |
| `projectileEndHeight` | 124 | Observed for Water Bolt on Yama; black-demon capture instead has 248. Target adjustment unresolved |
| `projectileSlope` | 16 | Generic magic arc, not a per-spell packet measurement |
| `projectileStartDelay` | 51 client cycles | Shared `PROJ_ANIM_TIMINGS.magic_spell` presentation timing |
| `castSpotanimHeight` | 92 | **Observed** in 23 Water Bolt casts across the black-demon/Yama captures; **corroborated** as an elemental default by rsmod (ISC, rev fa13b3f) `ElementalSpells.kt` |
| `hitSpotanimHeight` | 124 | **Corroborated default**, rsmod (ISC, rev fa13b3f) `ElementalSpells.kt` sets `hitSpotHeight = 124`. Black-demon Water Bolt impact is 248; Yama impact height is unresolved |
| Caster FX placement | actor origin | `PlayerGraphicController` actor height-offset mode |

The standard profiles deliberately use staff casting poses: 1162 for Strike/Bolt/Blast, 1167 for Wave and 7855 for Surge. Bolt/Blast reuse of the low-tier Strike pose is part of this presentation model, not a claim that every manual/unarmed/moving cast emits that exact sequence. Named unarmed/walk-merge variants exist; this spell-name-only API does not select weapon/movement-specific variants.

Implementation: [magic timing](../../src/core/combat/hitDelay.ts) (`PROJ_ANIM_TIMINGS.magic_spell`), [caster placement](../../src/render/effects/controllers/PlayerGraphicController.ts), [projectile/impact placement](../../src/render/effects/controllers/ProjectileController.ts). Movement-pose selection remains modeled. **Observed:** black-demon Water Bolt (`water-bolt-cast-black-demon-3x3-packet-data-1.txt`) has `startheight=172, endheight=248, angle=16, progress=64, starttime=51` and impact height 248; its endtimes match `46 + 10 x distance` at every observed distance. Yama Water Bolt (`water-bolt-cast-yama-packet-data-1.txt`) has cast height 92 and projectile endheight 124, but no `waterbolt_impact` packets.

`PROJ_ANIM_TIMINGS.magic_spell` is corroborated by the same 2004Scape table: its 16 elemental rows all carry `delay 51, length -5, step 10, offset 64`, matching our four fields exactly. 124 is also not a universal impact height: Saradomin Strike is 128 and Claws of Guthix 96 in the same table, which is why these values are applied per spell family rather than globally.

[2004scape]: https://github.com/2004Scape/Server/tree/647886c42f8a22c0f18e5dbe79c2697f052f8d2e "2004Scape/Server, MIT, commit 647886c42f8a22c0f18e5dbe79c2697f052f8d2e"

**Unresolved:** the target-dependent endpoint/impact adjustment and Yama's impact height. A black demon defines opcode 124 (`height=459`) and has captured endpoint/impact 248, while Yama/guard endpoints are 124 with that field unset. This is an observed correlation, not an established formula. `NpcType.height` is decoded but not used by the simulator; 124 remains a presentation default, not a proven value for every simulated target.

Ancient identities, origins, geometry, sound pairs and capture citations are recorded in [Ancient Spell Audiovisuals](./ancient-spell-audiovisuals.md). Direct spells still have delayed impacts; unused projectile fields do not mean immediate damage. Successful impact IDs are not splash IDs.

### What Is Verified Per Standard Family

The same summary sits beside the profiles in [`spellVisuals.ts`](../../src/data/spellVisuals.ts).

| Family | Spotanims and cast animation | Geometry and timing | Sounds |
| --- | --- | --- | --- |
| Strike | Gameval names (S1, `HUMAN_CASTSTRIKE_STAFF`); no capture | Shared model | Generic only |
| Bolt | Gameval names (S2); Strike pose reused as a model choice | Shared model; Water Bolt's cast height 92 and geometry observed in the captures cited above | Generic only |
| Blast | Gameval names (S2); Strike pose reused; no capture | Shared model | Generic only |
| Wave | Gameval names (S3, `HUMAN_CASTWAVE_STAFF`). Earth and Fire Wave cast and impact graphics observed in game (community encounter recordings, [Twinflame staff](./twinflame-staff.md#observations)); those casts animated `HUMAN_CASTWAVE_STAFF_WALKMERGE` (11430), not 1167 | Shared model; the same recordings show launch delay 51, heights 172/124, slope 16 and offset 64 | Generic only; the recordings show spell-specific cast sounds (134, 162) the simulator does not play |
| Surge | Gameval names (S4, `HUMAN_CAST_SURGE`); no capture | Shared model | Generic only |
| Entangle | Three landed player casts at 1, 3 and 10 tiles (Scim recorder, 2026-12-26), all animating 1161; names S5 | Measured: cast height 120, impact 100, projectile 180 to 0, start 75, slope 16, offset 64, end `46 + 10 * distance` as for every spell. Within 2 tiles it ends before it starts, so none is drawn | Cast 151 `ENTANGLE_CAST_AND_FIRE`, impact 153 `ENTANGLE_HIT` at the projectile's end. A splash shows and sounds as any other spell's |

"Generic only" means the spell plays the one `magic_fire` cast sound in `ATTACK_KIND_SOUNDS` ([`coreAudioRules.ts`](../../src/audio/coreAudioRules.ts)) and no spell-specific cast or impact sound: an unverified gap. No committed test fixture contains a standard spell cast.

## Implemented Catalog Entries

Every row is one actual catalog entry. `M` refers to the explicit standard model above; `P` is packet evidence; `E` is the Demonbane profile.

| Spell | A | C | T | H | Geometry / source |
| --- | ---: | ---: | ---: | ---: | --- |
| Wind Strike | 1162 | 90 | 91 | 92 | M, S1 |
| Water Strike | 1162 | 93 | 94 | 95 | M, S1 |
| Earth Strike | 1162 | 96 | 97 | 98 | M, S1 |
| Fire Strike | 1162 | 99 | 100 | 101 | M, S1 |
| Wind Bolt | 1162 | 117 | 118 | 119 | M, S2 |
| Water Bolt | 1162 | 120 | 121 | 122 | M, S2 |
| Earth Bolt | 1162 | 123 | 124 | 125 | M, S2 |
| Fire Bolt | 1162 | 126 | 127 | 128 | M, S2 |
| Wind Blast | 1162 | 132 | 133 | 134 | M, S2 |
| Water Blast | 1162 | 135 | 136 | 137 | M, S2 |
| Earth Blast | 1162 | 138 | 139 | 140 | M, S2 |
| Fire Blast | 1162 | 129 | 130 | 131 | M, S2 |
| Wind Wave | 1167 | 158 | 159 | 160 | M, S3 |
| Water Wave | 1167 | 161 | 162 | 163 | M, S3 |
| Earth Wave | 1167 | 164 | 165 | 166 | M, S3 |
| Fire Wave | 1167 | 155 | 156 | 157 | M, S3 |
| Wind Surge | 7855 | 1455 | 1456 | 1457 | M, S4 |
| Water Surge | 7855 | 1458 | 1459 | 1460 | M, S4 |
| Earth Surge | 7855 | 1461 | 1462 | 1463 | M, S4 |
| Fire Surge | 7855 | 1464 | 1465 | 1466 | M, S4 |
| Entangle | 1161 | 177 | 178 | 179 | Recorded, S5; heights 120 cast, 180 to 0 projectile, 100 impact |
| Blood Burst | 10092 | none | none | 376 | P1; impact height 0 |
| Blood Blitz | 10091 | none | 374 | 375 | P2; impact height 0 |
| Ice Burst | 10092 | none | 366 | **363** | P3; impact height 0 |
| Smoke Rush | 10091 | none | 384 | 385 | P4; caster origin, impact height 124 |
| Shadow Rush | 10091 | none | 378 | 379 | P4; caster origin, impact height 0 |
| Blood Rush | 10091 | none | none | 373 | P4; impact height 0 |
| Ice Rush | 10091 | none | 360 | 361 | P4; caster origin, impact height 0 |
| Smoke Burst | 10092 | none | 388 | 389 | P4; target origin, impact height 124 |
| Shadow Burst | 10092 | none | none | 382 | P4; impact height 0 |
| Smoke Blitz | 10091 | none | 386 | 387 | P4; caster origin, impact height 124 |
| Shadow Blitz | 10091 | none | 380 | 381 | P4; caster origin, impact height 0 |
| Ice Blitz | 10091 | 366 | none | 367 | P4; caster height 124, impact height 0 |
| Smoke Barrage | 10092 | none | 390 | 391 | P4; target origin, impact height 124 |
| Shadow Barrage | 10092 | none | none | 383 | P4; impact height 0 |
| Blood Barrage | 10092 | none | none | 377 | P4; impact height 0 |
| Ice Barrage | 10092 | none | 368 | 369 | P4; target origin, impact height 0 |
| Inferior Demonbane | 8977 | 1865 | none | 1866 | E, S7; impact height 0 |
| Superior Demonbane | 8977 | 1867 | none | 1868 | E, S7; impact height 0 |
| Dark Demonbane | 8977 | 1869 | none | 1870 | E, S7; impact height 0 |

All three Demonbanes have fallback sequence 1162. The real sequence 8977 is frame-based, not skeletal; a missing trimmed frame archive must not be mistaken for an unsupported sequence format.

### Source Index

`SpotanimID.java` below means [the RuneLite gameval file](https://github.com/runelite/runelite/blob/ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2/runelite-api/src/main/java/net/runelite/api/gameval/SpotanimID.java); `AnimationID.java` means [its SeqType counterpart](https://github.com/runelite/runelite/blob/ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2/runelite-api/src/main/java/net/runelite/api/gameval/AnimationID.java).

| Key | Exact local source |
| --- | --- |
| S1 | `SpotanimID.java:97-108`, elemental Strike `CASTING/TRAVEL/IMPACT` names |
| S2 | `SpotanimID.java:124-147`, Bolt/Blast names; note Fire Blast precedes Wind Blast numerically |
| S3 | `SpotanimID.java:162-173`, Wave names; note Fire Wave precedes Wind Wave numerically |
| S4 | `SpotanimID.java:1462-1473`; `AnimationID.java:7854`, `HUMAN_CAST_SURGE=7855` |
| S5 | `SpotanimID.java`, `ENTANGLE_CASTING/TRAVEL/IMPACT`; `AnimationID.java`, `HUMAN_CASTENTANGLE_STAFF=1161` |
| S7 | `SpotanimID.java:1872-1877`; `AnimationID.java`, `HUMAN_SPELLCAST_DEMONBANE=8977` |
| Staff poses | `AnimationID.java:1169` (1162), `:1174` (1167) |
| P1 | Inferno capture `inferno-waves-1-68-packet-data.txt`:5651-5696, manual `blood_burst` selections at 5652/5676, cast 10092 at 5684 and hit 376 at 5690; second manual selection/cast at 11743/11773/11777. Complete casting blocks have no caster FX or player projectile. |
| P2 | Inferno capture `inferno-waves-1-68-packet-data.txt`:160269-160350, manual `blood_blitz` selections at 160269/160310, cast 10091, travel 374, successful hit 375 at 160335-160340. The earlier cast splashes with 85 at 160293; do not replace successful impact 375 with 85. |
| P3 | Wand capture `zuk-atlatl-dragon-hunter-wand-packet-data.txt`:889-894; spell identity corroborated by P4's manual Ice Burst selection |
| P4 | [Ancient Spell Audiovisuals](./ancient-spell-audiovisuals.md): all 16 manually selected spells, including corroboration for P1-P3 and Ice Burst's target-origin projectile. |

## Remaining 3 Profiles: Exact Missing Fields

These are missing **complete profiles**, not all missing animations. Named effects in this section are candidates and are not installed. `G?` means projectile start/end height, slope, start delay and impact placement are not tied to that spell; if travel is absent, only applicable timing/impact placement is unresolved.

### Arceuus: 3

| Spell | Known A | Known C | Known T | Known H / candidates | Unresolved |
| --- | --- | --- | --- | --- | --- |
| Ghostly Grasp | **8972** | **1856** | ? | **1857** (miss 1858) | Establish T absence or actual projectile; impact timing/placement; G?; miss selection outside interface |
| Skeletal Grasp | **8972** | **1859** | ? | **1860** (miss 1861) | Establish T absence or actual projectile; impact timing/placement; G?; miss selection outside interface |
| Undead Grasp | **8972** (also captured) | **1862** (also captured) | None observed in one cast window | **1863** (miss 1864), named only | Target hit/miss FX emission and timing/placement; confirm direct delivery across casts; miss selection outside interface |

Sources: Grasps `AnimationID.java:8971` and `SpotanimID.java:1863-1871`.

Grasp cast/hit names and decoded assets are known. The absence of a named travel asset does not show that the server sends none, so these rows leave T as `?` rather than `-1`.

An incomplete sensory-clouding capture `yama-contract-of-sensory-clouding-p3-contributed-packet-data(incomplete).txt`:4721-4789 explicitly selects Undead Grasp and emits caster FX 1862 and sequence 8972. The complete tick has no Grasp projectile or target Grasp FX, and neither hit 1863 nor miss 1864 appears elsewhere in that capture. This strengthens caster identity but does not settle target presentation; unrelated flaming-skull map effects are not Grasp impacts.

## Drawn-Only Standard Spells

Six standard spells are drawn (disabled) in the spellbook but are not in the catalog, so they have no visual profile and cannot be cast:

- **Staff-gated:** Iban Blast, Magic Dart, Saradomin Strike, Claws of Guthix and Flames of Zamorak need a particular staff wielded, none of which is verified, and `checkSpellCast` does not check the weapon. The staffs each needs are listed beside them in [`spellbookFilterUtils.ts`](../../src/components/GamePanel/spellbookFilterUtils.ts).
- **Undead-only:** Crumble Undead hits only undead (/w/Crumble_Undead), and no simulated NPC carries that attribute.

Partial visual evidence, for when they return (gameval names, not tied to the spell by capture): Iban Blast `HUMAN_CASTIBANBLAST=708` with spotanims 87/88/89 (`SpotanimID.java:94-96`); Crumble Undead `HUMAN_CASTCRUMBLEUNDEAD_STAFF=1166` with 145/146/147 (`SpotanimID.java:152-154`); Magic Dart `SLAYER_MAGICDART_CAST=1576` with travel 328 and impact 329 (`AnimationID.java:1583-1584`, `SpotanimID.java:335-338`; enchanted 1373/1374 at `SpotanimID.java:1380-1381`); god spells `SARADOMIN_LIGHTNING=76`, `GUNTHIX_CLAW=77`, `ZAMORAK_FLAME=78` (`SpotanimID.java:83-85`), with no actor sequence identified. 2004Scape's table gives Crumble Undead start height 124 and Iban Blast 144, and Crumble Undead a different timing (`delay 46, step 5`).

## Self-Cast Abilities Are Separate

These `spell_self_cast` abilities are **not** missing entries in the 43-spell combat catalog:

| Ability | Player sequence | Caster FX | Owner |
| --- | ---: | ---: | --- |
| Mark of Darkness | 8970 | 1852 | `SimulationEngine.castMarkOfDarkness` |
| Death Charge | 8970 | 1854; upgraded 3288 | `SimulationEngine.castDeathCharge` |
| Home Teleport | 714 | 111 | `SimulationEngine.triggerHomeTeleport` |

See the self-cast methods in [`SimulationEngine.ts`](../../src/core/SimulationEngine.ts). Noncatalog utility/debuff spells named by exclusion lists are not additional selectable combat entries, and powered-staff/weapon projectiles belong to the weapon profiles ([`weaponCombatVisuals.ts`](../../src/data/weaponCombatVisuals.ts)), not this count.
