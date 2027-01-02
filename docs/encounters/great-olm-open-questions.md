# Great Olm — Open Questions

Tracked fidelity gaps, resolved verification items, and follow-ups for `great_olm`.

Evidence sources:
- **"The recordings"**: outside.wiki encounter recordings (local archive, revisions 242/243): at
  first nine raids, one solo (`cEhyuva1`, P1 only) and the rest groups of 2–5; the "live kills"
  cited later are the grown archive, with a complete solo kill (`OeNrkmq8`, P1 to the head's death)
  and group raids up to raid scale 23.
- **RuneLogs CoX batch**: 228 Normal-mode Chambers of Xeric Olm encounters from `api.runelogs.com`
  (`content=Chambers of Xeric`), including **101 verified unscaled solo Normal** kills
  (`partySize = 1`, claw HP `~600`, head HP `~800`) plus 2–5 player scaled raids (`212` full 3+ phase
  raids).
- **RSProx database batch**: all 5 Great Olm packet captures on `rsprox.net/database` (`sub-843`,
  `sub-3282`, `sub-3285`, `sub-3389` at solo 600-HP claw scale; `sub-820` at high scale with
  10,200-HP claws; recorded on Grid Master worlds rev 234–235).

Chambers of Xeric scaling changes Olm's stats with the raid's party (OSRS Wiki
[`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm): "many of Olm's stats scale between its
claws and head depending on the stats and amount of players in the raid"), so damage magnitudes from
scaled group raids do not give base-scale (solo) values. Timing, cadence, and message facts carry over.

## Resolved on `olm-base`

1. **Protection reduction (implemented: 75%, `floor(raw / 4)`)**:
   - *Implemented*: `OLM_AUTO_PROTECTED_SHARE = 0.25` (`floor(raw / 4)`).
   - *Evidence*: Both solo Normal RuneLogs (`101` kills) and high-scale RSProx (`sub-820`) rule out
     80% and fit **75% (`floor(raw / 4)`)**:
     - Solo Normal RuneLogs (`PROT_ON`, damages `1..9`):
       - P1: `1:115, 2:90, 3:124, 4:100, 5:122, 6:79 | 7:16, 8:12, 9:16` (protected cliff at **`6`**)
       - P2: `1:103, 2:110, 3:93, 4:87, 5:129, 6:79 | 7:14, 8:16, 9:10` (protected cliff at **`6`**)
       - P3: `1:110, 2:104, 3:123, 4:122, 5:134, 6:111, 7:42 | 8:21, 9:17` (protected cliff jumps to **`7`**)
       - Head: `1:75, 2:85, 3:80, 4:83, 5:77, 6:88, 7:45 | 8:22, 9:18` (protected cliff at **`7`**)
       Under 80% (`floor(raw * 0.2)`), solo max hits of `27/28/29` could never exceed **`5`**.
     - RSProx `sub-820`: P1–P8 unprayed auto max is `46` with `13` prayed hits of **`11`**
       (`floor(46 / 4) = 11`; 80% would cap at `9`), and P9/Head prayed hits jump to **`12`** (`5×`).
     - Matches the outside.wiki recordings (protected `7` alongside unprotected `~29`) and OSRS Wiki
       ([`Great_Olm#Standard_Attacks`](https://oldschool.runescape.wiki/w/Great_Olm#Standard_Attacks): "roughly 75-80%").

2. **Solo Normal max hit (implemented: `26`, `27` while the Melee Hand is clenched, / `28` / `29`)**:
   - *Implemented*: P1/P2 **`26`**, or **`27`** for a Magic or Ranged auto launched from the clench tick
     `C` through the reopening tick `C + 44`; P3 **`28`**, Head Phase **`29`**. The launch decides, not
     the landing. A grip after the Mage Hand's death ends the boost at once, on `C + 44` too (policy).
   - *Evidence*: The OSRS Wiki [`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm) Normal
     infobox lists `27 / 28 / 29` without saying 27 is the ordinary maximum. `101` verified unscaled
     solo Normal RuneLogs kills (`99` HP, filtering overload/burn/sphere-miss/shoves):
     - **Head Phase**: `24:12, 25:13, 26:7, 27:6, 28:5, 29:9 | 30:0, 31:0, 33:0` (lone `32` in
       `728cd24c@83325` was a sphere miss at `64 HP -> floor(64/2) = 32`). Protected cliff **`7`**
       (`floor(29 / 4) = 7`).
     - **P3**: `24:8, 25:12, 26:12, 27:9, 28:6 | 29:0`. Protected cliff **`7`** (`floor(28 / 4) = 7`).
     - **P1 & P2**: `24:21, 25:24, 26:17, 27:3`, protected cliff **`6`** (`floor(27 / 4) = 6`).
       The standard NPC formula `floor(((250 + 9) * 64 + 320) / 640)` gives `26`, with the same
       protected `6` (`floor(26 / 4)`).
     - **27 while clenched**: six distinct solo RuneLogs autos of 27 by three recorders, all with the
       Mage Hand alive, as clench, launch -> hit: `70804564` 4123, 4127 -> 4128; `39d79db0` 64106,
       64110 -> 64111; `2e848cbc` 16694, 16698 -> 16700; `30e8d9cb` 67214, 67226 -> 67227; `e220ffb7`
       2768, 2768 -> 2770; `f1466818` 10898, 10942 -> 10943. The clench is worked out from the damage to
       the hand in its check window, and RuneLogs has no projectile ids.
     - **26 otherwise**: 47 unprotected autos outside a clench in outside.wiki recordings at raid scale
       1, 25 of them with the Mage Hand dead, reach 26 at most.
     - **Observed directly at raid scale 2**: `gUS5-fHs`, clench 4141, Ranged auto 4177 -> 4178 for 29,
       reopening 4185, against at most 28 in 383 unclenched hits at scales 2 to 4.
     - **By raid scale**: more RuneLogs raids, solo and in teams, and the formula they fit are in the
       [facts](./great-olm-facts-spec.md#olms-stats-by-raid-scale).
     - *Corroboration only (community research)*: a
       [damage sheet](https://docs.google.com/spreadsheets/d/1ERBd9qAciV4FGddae2maT8focB6ytCm9y1hiu4Cm6jU)
       ("crippled" 105% of 26) and a
       [guide](https://runescapeguides.com/ultimate-olm-guide-cox-chambers-of-xeric-osrs/) (Challenge
       Mode 38, 39 when crippled).
   - *Inferred*: the edges, each from one hit: a launch on `C` (`e220ffb7`) and one on `C + 44`
     (`f1466818`).

3. **Style switch (implemented: `1/5` on every head attack fired — autos, Prayer Spheres, Life Siphon, and phase attacks; open for a turn on an `AUTO` step)**:
   - *Implemented*: `rollHeadAttackStyle()` runs at the start of every head attack (`AUTO_1`, `AUTO_2`,
     and deferred `shiftedAuto` catch-ups), including Prayer Spheres and Life Siphon, and never on turns
     (policy for one on an `AUTO` step, below) or free `NULL`/`SPECIAL` steps. The roll works within one
     head's lifetime: a new head (each P1/P2 rise, the run start, every phase jump) draws its style
     50/50, and the P3 head keeps its style into the Head Phase (item 36).
   - *Evidence*: Mod Ash ([`1287733801398009857`](https://twitter.com/JagexAsh/status/1287733801398009857)):
     *"the head has a 1/5 chance of switching, each time it performs an attack from the head."*
     Model comparison across `N = 502` consecutive same-phase auto pairs in RSProx (`121/502 = 24.10%`
     overall):
     - `k = 0` intervening spheres/phase attacks: **`75/355 = 21.13% ± 2.17%`** (theory `20.00%`;
       `dt == 8`: `73/347 = 21.04%`; with `>= 1` turn and `k = 0`: `9/65 = 13.85%`, which pools turns
       on every step: see the unresolved case below).
     - `k = 1` intervening sphere or phase attack: **`44/136 = 32.35% ± 4.01%`** (theory
       `2 * 0.2 * 0.8 = 32.00%`; `1` sphere only `7/26 = 26.92%`, `1` phase attack only
       `37/110 = 33.64%`; `dt == 16`: `42/129 = 32.56%`).
     - Two-proportion z-test (`k >= 1` vs `k = 0`): `21.13%` vs `31.29%`, `z = 2.423` (`p = 0.0154`).
     - AIC comparison (0-param `p = 0.20` theoretical models): all head attacks (`m = 1 + spheres +
       phaseAtks`) `AIC = 550.31` (expected `118.8` vs `121` observed) beats constant `p_MLE` (`556.48`,
       `ΔAIC = +6.17`), autos+spheres only (`559.51`), autos only (`559.52`), and all head attacks +
       turns (`561.86`, `ΔAIC = +11.55`; turns on every step pooled).
     - Claw-special steps do not roll: between two autos the style changed in `83/440` (`18.9%`) with a
       cast and `128/681` (`18.8%`) with none, where one roll predicts `20%` and two `32%`.
   - *Unresolved*: whether an `AUTO` step on which the head turns rolls as well. With exactly one such
     turn between two autos the style changed in `47/161` (`29.2%`, 95% interval `22.7–36.6%`) over 23
     outside.wiki raids: `31/125` (`24.8%`) when he made the attack up on the next free step, `16/36`
     (`44.4%`) when he turned again. RSProx has only five such pairs, 1 changed, so its pooled turn
     comparison cannot rule it out. Two community sheets say it rolls.
   - *Policy*: one roll per attack fired, none for the turn.

4. **Head attack roll, Prayer Sphere frequency & cooldown (implemented: `1/3` / `1/2` special roll + `1/12` Sphere fallback on `20t` CD)**:
   - *Implemented*: Every head attack first rolls `1/3` (P1/P2) or `1/2` (P3/Head) for the special
     pool (elemental phase-specific attacks gated by a shared 3-attack cooldown and a 3-attack
     phase-start lockout, cooldowns counted in head attacks). On a failed roll or while no elemental
     attack is eligible, Head Phase `Life Siphon` fires with `1/10` when off its own 10-attack cooldown,
     starting the shared cooldown (item 30); otherwise the standard-attack branch rolls
     **`1/12`** for a Prayer Sphere when its own `20t` cooldown is off.
   - *Evidence*:
     - **Base special roll**: Mod Ash ([`1434921194860519431`](https://twitter.com/JagexAsh/status/1434921194860519431),
       [`1562157994384805888`](https://twitter.com/JagexAsh/status/1562157994384805888)) confirmed `1/3`
       normally and `1/2` in the enraged final phase subject to cooldowns. In RSProx (`N = 693`),
       conditioning on the shared 16-tick elemental cooldown being off (excluding Sphere/Siphon) gives
       `37.1%` (`56/151`) when `1/2` elemental attacks are off individual cooldown and `34.4%` (`32/93`)
       when `2/2` are unlocked (`36.1%` combined, confirming filter-then-pick), jumping to `51.4%`
       (`37/72`, `p = 0.020`) in Penultimate + Head Phase (`0/55` when `0/2` are unlocked; `0/63` on
       `atk #0–#2` at phase start).
     - **Prayer Sphere decoupling & `1/12` fallback**: RSProx shows **26** `Sphere ↔ PhaseSpec` pairs
       within `≤ 16t` (`10` at `8t`, `16` at `16t`) and **`0`** `PhaseSpec → PhaseSpec` or
       `Sphere → Sphere` pairs within `≤ 16t`; Sphere rate is flat whether the elemental `16t` CD is
       locked (`17/285 = 5.96%`) or unlocked (`23/337 = 6.82%`). Across **212 full RuneLogs raids
       (`1,381` spheres)**, P3 Penultimate Sphere rate is **`0.926×`** of P1/P2 (`0.950×` in 41 team
       raids, `0.917×` in team Head — rejecting putting Sphere inside the `1/3 -> 1/2` branch at
       `z = -7.17` and matching the standard-attack `1/12` fallback model's `0.935×` ratio at
       `z = -0.15`). Monte Carlo simulation (4,000 trials over all 21 RSProx phase schedules) matches
       every slice within `|z| ≤ 1.0` (All Basic `75.7%` vs `75.5%`, Sphere `6.1%` vs `5.8%`, PS
       `17.4%` vs `18.0%`).
     - **Prayer Sphere cooldown (`20t` minimum spacing = `16t` CD)**: Across **`1,385` Prayer Sphere
       saps in 228 RuneLogs fights**, inter-sphere gaps are `4t: 0`, `8t: 0`, `12t: 0`, `16t: 0`,
       **`20t: 8`** unique same-phase solo pairs (via `shiftedAuto`), **`24t: 24`**, `28t: 26`, `32t: 27`
       (RSProx min `24t`).
     - **Follow-up notes for elemental & Life Siphon**: RSProx (`N = 693`) + RuneLogs (`720+`
       Fire Wall & solo Deep Burn pairs) show elemental repeats are independent of the Left Claw special
       cycle (`rsprox-3285 P1` repeats `Acid Spray` in `48t` with only `CrystalBurst` fired;
       `rsprox-820 P9` Penultimate repeats `Acid Spray` in `48t` before `AutoHeal`) and split cleanly
       into two per-attack tick-cooldown tiers (Fisher exact `p = 5.0 × 10^-7`):
       - **`> 40t` (`44t`–`48t`)**: `Acid Spray` & `Crystal Bomb` (min `48t` unshifted).
       - **`> 72t` (`76t`–`80t`)**: `Acid Drip`, `Targeted Crystals`, `Flame Wall` (RuneLogs `N = 393`,
         min `75t–80t`), & `Deep Burn` (RuneLogs `N = 327`, min `76t–80t`).
       - **`Life Siphon` (Head Phase)**: not blocked by the shared `16t` elemental cooldown (`3/4`
         observed casts in RSProx fired `8–16t` after an elemental attack when the elemental pool was
         empty; separate `76t` CD / `80t` min spacing matches `4.85–5.59` expected vs `4` observed with
         `~80–83%` firing within `≤ 16t` of an elemental).

5. **Clench window & trigger step (implemented: single fixed 8-tick counter checked & reset on `NULL` / `SPECIAL`)**:
   - *Implemented*: Single Melee damage counter (`leftClawWindowDamage`) checked and reset to `0` on
     every `NULL` (`m16 = 4`) and `SPECIAL` (`m16 = 12`) step (`>= 30` solo threshold). Because Band
     3 resolves queued hitsplats on the claw before `completeNpcBand` runs Olm's step, a
     threshold-crossing hitsplat landing on the check tick itself triggers the clench on that same
     tick (and immediately refuses Band 4 attacks on that tick), while a melee swing launched on the
     check tick has its hitsplat land next tick in the following window.
   - *Evidence*:
     - Threshold is `floor(baseClawHp / 20)` (Mod Ash [`1298675860111798274`](https://twitter.com/JagexAsh/status/1298675860111798274):
       solo `600 -> 30`, duo `900 -> 45`, trio `1200 -> 60`, 4-man `1500 -> 75`, 5-man `1800 -> 90`);
       clench duration is **44 ticks** (3/3 RSProx `7360 -> 7362`, Synq [`klhBxOH8reQ`](https://www.youtube.com/watch?v=klhBxOH8reQ)).
     - RSProx (`sub-3282`, `sub-3285`, 600-HP claw) shows clenches on **both `NULL` (`m16 = 4`) and
       `SPECIAL` (`m16 = 12`)**, and **2 of 3 clench on the exact hitsplat tick (`dt = 0` from
       hitsplat, `dt = 1` from melee swing)**: `sub-3282@7092` (`m16 = 4`; prior `11 + 6 = 17 < 30`,
       swung at `7091`, hitsplat `46` + `7360` + clench and refusal messages all on `7092`),
       `sub-3285@16322` (`m16 = 12`; hit `39` at `-5` did not clench on `AUTO_2` at `-4`, clenched
       at `SPECIAL`), and `sub-3285@16378` (`m16 = 4`; `0` prior damage since unclench at `16366`,
       swung at `16377`, hitsplat `43` + `7360` + clench and refusal messages all on `16378`).
     - Main-game RuneLogs P2 raids confirm same-tick-hitsplat clenches with zero counterexamples
       while Right Claw is alive (`NULL`/`SPECIAL` at `NPC Changed + 8k`): solo `d84e6a2c`
       (`0 + 36 >= 30` at `r+8`, next swing at `+51t < 52`), duo `b62734a2` (`20 + 25 = 45` at
       `r+80`, next swing at `+48t < 52`), and trio `08337367` (`31 + 42 = 73 >= 60` at `r+56`, next
       swing at `+50t < 52`) — each would still be clenched until `+52t` if a `NULL`-tick hitsplat
       deferred `+8t`.
     - RuneLogs duo fight `b62734a2` P2 (`900` HP claw -> threshold `45`) also discriminates all
       three window models: `20 + 25 = 45` inside one 8-tick bucket (`m16 = 7, 12`) clenched (`+49t`
       gap), while `29 + 15 = 44` inside one bucket did not clench; rolling 8-tick sums `>= 45`
       straddling a check boundary did not clench (`16 + 33 = 49` at `m16 = 9, 14`; `20 + 27 = 47`
       at `m16 = 4, 9`); and 16-tick `NULL`-to-`NULL` buckets of `51`, `50`, `79`, and `49` did not
       clench. This also explains the `75` and `91` non-clenching rolling 8-tick totals in the 2–5
       player recordings (scaled thresholds + fixed 8-tick reset on `NULL`/`SPECIAL`, matching OSRS
       Wiki [`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm):
       "specifically the eight ticks between null and special").
     - *Open nuance*: Whether non-melee damage contributes to the clench threshold remains unverified in
       packet logs (solo/duo players overwhelmingly melee Left Claw); solo P1/P2 `e8795d96` confirms
       exact `26 + 4 = 30` melee clench.

6. **Off-style damage (verified empirically as `floor(dmg / 3)`)**:
   - *Implemented*: `floor(dmg / 3)` on off-style hits against claws and head.
   - *Evidence*: Documented on OSRS Wiki ([`Great_Olm#Miscellaneous_Attacks/Traits`](https://oldschool.runescape.wiki/w/Great_Olm#Miscellaneous_Attacks/Traits):
     "66% damage mitigation"). The integer form `floor(dmg / 3)` fits the off-style maxima in RuneLogs
     same-player, same-weapon, same-fight attack-animation-matched hits:
     - Eclipse atlatl (`29000`, Ranged): on-style Head max `30` (`N = 36`, `floor(30 / 3) = 10`) vs
       off-style Left Claw max **`9`** (`N = 26`, fight `ac4c0d62`).
     - Eye of Ayak (`31113`, Magic): on-style Right Claw max `37` (`N = 179`, `floor(37 / 3) = 12`) vs
       off-style Head max **`12`** (`N = 4`, fight `4cadcee2`); also max `42` (`floor / 3 = 14`) vs
       off-style Left Claw max **`12`** (`N = 10`, `07f38ea1` and `N = 7`, `ed1ebd48`).
     - Twisted bow (`20997`, Ranged): off-style Right Claw (Magic 87, on-style max `~40`) max **`13`**
       (`N = 9`, fight `283fbe2f`).
     - Tonalztics of Ralos (`28922`, Ranged): on-style Head max `22` (`floor / 3 = 7`) vs off-style
       Left Claw max **`6`** (`N = 3`, fight `c24b61ee`).
   - *Open nuance*: Melee vs Right Claw / Head had no clean non-gear-switch samples in the RuneLogs
     batch; kept at `floor(dmg / 3)` per OSRS Wiki.

7. **P1 opening & Mystical Barrier entry (resolved & implemented: anteroom start, `Quick-pass` with `p_arrivedelay`, 1-tick post-cross bind, 4-tick room clock `b + 7..10`, first head action at `spawn + 7`)**:
   - *Implemented*: a P1 start opens outside the Mystical Barrier at `[32, 31]` (114-tile anteroom from
     cache 2772; `y = 33` solid LOC `29879` at `[31..34, 33]`), camera facing north, empty wall pockets,
     both wall alcoves closed, and no fight-start countdown. Clicking `Quick-pass` (`olm-barrier`)
     routes to `[31..34, 32]`, pauses 1 tick when arriving from movement (`p_arrivedelay`) or crosses
     immediately when already stationary on `y = 32`, walks `(x, 32) -> (x, 34)` on `b + 0` as one
     two-tile step at walk speed (`ctx.walkPlayerTo()`) with the dread spam line, binds movement on
     `b + 1` (prayers, gear, and consumables remain usable; free on `b + 2`), faces an idle player back
     to the barrier's center on `b + 1`, and triggers Olm's seeded 4-tick room clock (isolated RNG salt so existing fight draws
     stay untouched) so the parts appear on the run's wall at `T_spawn ∈ {b + 7..b + 10}` with the rise
     line, rise seqs and sound `3405` at `+2` (later timing), attackable at `+6`, and active LOCs plus
     the head's first action at `+7`. `Olm Wall` defaults to `Random`; `Start 4:1`, direct P2/P3/Head
     starts, and phase chips open already risen at `[32, 38]` ([policy](./great-olm-policy.md)).
   - *Mystical Barrier crossing & room-clock evidence*:
     - **Cache 2772 (`50,89`)**: Mystical Barrier LOC `29879` (`sizeX = 4, sizeY = 1`, `actions: ['Pass', 'Quick-pass']`, `clipType: 1`) at `[31, 33]` (`rot = 2`); 114 contiguous walkable anteroom tiles (`y = 21..32`, zero interior wall flags, Rope `29996` at `[32, 22..24]` and Tiny storage units `29769` at `[28, 31]`/`[37, 31]` excluded).
     - **`p_arrivedelay` (8/8 exact)**: 4/4 RSProx moving arrivals paused 1 tick on `[31..34, 32]` (`sub-3282@7072->7073`, `sub-3285@16292->16293`, `sub-3389@4801->4802`, `sub-843@1387->1388`), while 4/4 outside.wiki stationary clicks crossed on the click-processing tick (`outside-fight@4478`, `9dFJU_M23@4761`, `WyrlE3Pn@6825`, `jIIXyBbg@8054`).
     - **Crossing tick (`b + 0`) & post-cross bind (`b + 1`)**: spam line `"As you pass through the barrier, a sense of dread washes over you."`, `[walk] (x, 32) -> (x, 34)` (true tile updates immediately; RSProx 5/5 an ordinary movement at walk speed with no exact-move, sequence or graphic, [facts](./great-olm-facts-spec.md)), no barrier sound; idle on `b + 1`, a face angle toward the barrier's center (`1897` from `x = 32`, 3/3; `151` from `x = 33`, 1/1; `sub-820` not checked); `0/37` solo RuneLogs moved on `b + 1`, `19/37` ran north to `y = 36` on `b + 2` (RSProx `sub-3389@4804`), while prayers/gear/potions stayed usable on `b + 0` and `b + 1` (RSProx `sub-843@1388`, RuneLogs `b + 0`/`b + 1` actions).
     - **4-tick room clock (`T_spawn - T_cross ∈ {7, 8, 9, 10}`, 46/46 captures)**: `37` solo RuneLogs + `1` duo RuneLogs (`d1399697`, staying on `y = 34` for 11 ticks still woke Olm at `b + 10`) + `4` solo RSProx (`sub-843: +7`, `sub-3389: +7`, `sub-3282: +8`, `sub-3285: +10`) + `4` outside.wiki (`+7..+10`): distribution `7: 9, 8: 10, 9: 12, 10: 15`, `0` outside `[7, 10]` (uniform 1/4 χ² = `1.83`, `p = 0.61`), fitting a 4-tick room clock detecting `y >= 34` on `b + 1..4` and spawning `7550–7552` 6 ticks later.
   - *RSProx openings* (spawn = the tick the `*_spawning` NPCs `7550–7552` and LOCs
     `29880`/`29883`/`29886` appear, both pockets empty before): `sub-843` spawns at `1395` on the
     West wall with "The Great Olm rises with the power of crystal." the same tick, rise `loc_anim`s
     `7354`/`7335`/`7350` and sound `3405` at `+1`, transform and active LOCs at `+6`, a front attack
     `7345` at `+7`; `sub-3282` (`7081`, East) rises at `+2`, transforms at `+6`, attacks front at
     `+7` and first turns (`7341`) at `+11` after claw hits from `+8`; `sub-3285` (`16303`, East) rises
     at `+1`, attacks front at `+7`, first turns at `+19`; `sub-3389` (`4809`, West) rises at `+1`,
     attacks front at `+7` (a Prayer Sphere), first turns (`7339`) at `+11`. The head starts facing
     front, its first action is always an attack, and a turn needs claw hits, which cannot land
     before `+7` (or a player standing outside `MIDDLE` LOS, e.g. at Pinky `s = +6` for a 0-damage
     solo entry, which skips `AUTO_1` and turns `MIDDLE -> RIGHT` on `+7`, verified in 24/36 solo
     RuneLogs pre-barrier entries).
   - *Evidence*: **5/5 RSProx P1 openings** (`sub-820`, `sub-843`, `sub-3282`, `sub-3285`, `sub-3389`),
     7/9 outside.wiki recordings, and outside.wiki recording `d3mGPAE2M9C0wqIw0EclVA` (`spawn 4482 ->
     npc_changed 4488 (+6) -> Magic auto 1339 + sound 3749 at 4489 (+7)`, with `AUTO_2` Prayer Sphere
     at `4497 (+15)` and P2/P3 first actions at `+10`) all match identically:
     - `t = 0`: `7550–7552` (`*_spawning`) spawn (`loc_anim` rise plays at `+1` or `+2`, which is why
       an earlier note measuring from `loc_anim` read `5–6t`).
     - `t = +6`: all three parts transform to active attackable IDs (`7553–7555`).
     - `t = +7`: **first player attack clicks (`opnpc2`)** AND **first P1 head action** (`5/5` RSProx;
       earliest player damage hitsplat lands at `t = +8`, confirmed across `22/22` P1 and `203/203`
       P2/P3 RuneLogs rises where `firstAnim` relative to `7551->7554` is `>= +1` and `firstPosDmg` is
       `>= +2`, zero hits at `+0`/`+1`).
     - By contrast, P2/P3+ transitions keep transform `+6` / attackable `+7` but delay the first head
       action to **`t = +10`** (`16/16` RSProx, `16/16` recordings, `d3mGPAE2M9C0wqIw0EclVA`).

## Remaining Open Items

8. **Sphere chat color (resolved)**: `@mes_hl_blu@` renders as `#3366ff`
   (`CHAT_HIGHLIGHT_COLORS.blue`): the RSProx captures send the magic sphere line as
   `<col=3366ff>` (`sub-3282`, `sub-3389`: 3/3), and the aggression and accuracy lines in `ff3045`
   and `229628`, the colors already used for `@mes_hl_red@` and `@mes_hl_gre@`. It replaces the
   `#0000ff` of RuneLite's `macroExpand` example. A transparent-chatbox variant is not captured.

9. **Teams and raid scale (mostly resolved)**: how Olm treats two to four players, and what grows with the
   raid's scale, are in the [facts](./great-olm-facts-spec.md#teams), from 38 group raids. That covers
   turning, who each attack goes to, paired portals, spheres' flight, Deep Burn passing on, Life Siphon's
   heal, a dead player, HP and the clench threshold. Still open:
    - *Damage by scale (resolved)*: the community's formulas, confirmed by our recordings, are in the
      [facts](./great-olm-facts-spec.md#olms-stats-by-raid-scale). The rare 29 at scales 2 to 4, and solo's 27
      (item 2), come only while the Melee Hand is clenched. Nothing recorded shows what a clench does in P3.
    - *Defence and the hands' Magic by scale*: from the community's sheets alone. Hit rates cannot show a
      change that small.
    - *Deep Burn caught on one's own last pulse*: one case, `LN8ExE-X@5039`, which the simulator matches. The
      other order of turns, where it should not be caught, has not been recorded.
    - *How many Prayer Spheres*: two players in view get one in 16 casts of 81, but three get one, two or
      three in 10, 32 and 4, and all four casts of three were at scale 7. A roll for each player does not
      fit. The simulator never sends three ([policy](./great-olm-policy.md#teams)).
    - *Styles of a pair of spheres*: ranged with melee is rare (10, against 45 and 48); nothing explains it.
    - *Left and right tied, both hands hit for the same damage*: never recorded. One of the 46 such ties
      with different, known amounts goes to the hand hit for less.
    - *24 of 9,669 turns* do not follow the rule (`KTDPcgC9@4210`, `9dFJU_M2@5149`, `LkQFdwRQ@3371` are in the
      fixture).
    - *HP above scale 7*: one raid each at 9, 15 and 23, and the formula that fits them does not give
      `sub-820`'s. The simulator needs none of it: a party has at most four, and the scale can be set up to 7.
    - *A single Crystal Burst crystal missing*: about 3 in 100 player tiles got none with no acid pool there.

10. **Thralls and burns**: OSRS Wiki
    [`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm)
    says the head-turn rule "factors in all damage, such as thralls and burns".
    - *Implemented*: thrall launches count as claw hits for head turning (the engine reports them to
      `onPlayerAttackStarted`); burn damage does not, since turn flags come from attack launches only.
      A thrall's rolled 0 still counts as 1 for the turn, as a player's does, though it lands as 0. The
      group recordings show otherwise: a thrall that dealt damage turned the head (2 of 2) and one that
      dealt 0 did not (4 of 4; [facts](./great-olm-facts-spec.md#teams)), whose thrall it was unknown.
      The solo 12:0 rests on it every other lap, on the turn after the Longrange one
      ([facts](./great-olm-facts-spec.md)): where a 0 does not count, a thrall that rolled one there
      would let Olm attack.
      Any hit of a multi-hit attack (a Scythe, claws) can turn the head under the same rule (solo `OeNrkmq8`: a swing at 3811 hitting `[0, 14, 0]` on the Melee
      Hand at 3812, turn `7377` at 3815; `3641` `[0, 5, 11]`, turn at 3647; `3721` and `3726`
      `[0, 21, 3]` and `[0, 9, 6]`, turn at 3727).
    - *Part rules on thrall hits (resolved)*: thrall hits go through Olm's part rules (off-style
      `floor(raw / 3)`, `0` while clenched or unattackable) and the Auto-Heal window, through the
      engine's opt-in `resolveCreditedTargetHits`, and a thrall's 0 stays 0. Ghost thrall arrivals
      (`1907`, isolated) show the off-style third: 226 zeros, 86 ones and no 2 or 3 on the Melee Hand
      outside Auto-Heal, 23, 9, 0 and 0 on the head, against 68, 73, 61 and 56 on-style on the Mage
      Hand. Melee and ranged thralls are taken to follow by their attack style (inference). Still
      unverified: whether thrall or burn damage counts toward the clench threshold (melee thrall
      damage currently does).
    - *Burns on an off-style part (resolved)*: a burn deals its full damage. `/w/Burn` calls burn damage
      ranged-coded, which would leave a third of it on the Melee Hand, 0 for one or two stacks. The solo
      recordings have 798 burn splats there, 677 of 1 and 121 of 2, and no 0. So a burn does not go
      through the part rules.
    - *Auto-Heal and thralls (one recorder)*: a thrall's hit heals by the tick the thrall attacks, from
      cast + 1 through cast + 16, not by the tick it lands: thralls act before the hands. Observed at
      both edges, in three raids by one recorder: attacks on the cast tick land a tick later as damage
      (`gUS5-fHs@4853`, 2; `ByLHHnoS@4573`, 1, beside a player's heal of 14), and attacks on cast + 16
      as heals (`ByLHHnoS@4589`, 1, beside a player's damage of 11; `kyaBh0bd@8580`, 1). In between,
      15 isolated ghost thrall arrivals gave 13 zeros and 2 heals of 1 (`ByLHHnoS`, projectiles at 4581
      and 4585, heals at 4582 and 4586). A thrall's hit there heals its off-style third; the
      player's own hits still heal their full roll (item 16). Inferred: a thrall attack that heals does
      not mark the hand for turning.
    - *Clench immunity*: a clenched claw is immune to direct attacks only; burns still land
      (`NnQw7JNV@3345`, ten splats of 1 during a clench).

11. **Head regeneration ending at the head phase**: before the head phase, damage on the head lands
    and is restored by the head's top-up, every 10 ticks from 6 ticks after its phase's parts appear,
    which heals the whole deficit 1 to 9 ticks after the hits (implemented; live kills and RSProx,
    [facts](./great-olm-facts-spec.md)). OSRS Wiki
    [`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm) says the head "will automatically
    recover any damage taken shortly afterwards in all but the final phase", so it is effectively
    unkillable until then.
    - *Unverified*: what happens at the switch into the head phase: whether the last partial top-up
      interval before the final stand is still topped up, and so whether the head enters the head
      phase at full HP.
    - *Recorded since*: a hit landing on the final stand's tick stays (`ByLHHnoS@4679`: 16 that
      tick, no heal at 4680).
    - *Implemented*: the head keeps its P3 actor and HP into the head phase (`enterHeadPhase` only
      changes the phase). The switch comes with the final stand message, 3 or 4 ticks after the last
      claw's defeat in the simulator (item 14), so hits in those ticks are still P3 hits; a head
      killed in them (only the practice HP slider can) ends the fight without a Head Phase. By
      policy there is no top-up from the final stand's tick on, so a hit landing on it stays and so
      does any damage since the last top-up; nor while the head is fallen; and a run start or phase
      jump counts its top-ups from its own tick ([policy](./great-olm-policy.md)).
    - *Practice note*: a head hit outside the head phase is lethal only if the practice HP slider
      puts the head below that hit (the phase chips rebuild their phase). The simulator does not guard against this, by choice: the
      head cannot die there in a normal fight.

12. **Head stat drains before the head phase (resolved)**: Valid, targetable head hits now allow
    stat drains in P1-P3, independently of the head's HP top-ups. Drains reset when Olm
    burrows between P1/P2 and P2/P3 because the risen parts are new actors. P3 drains carry into
    the head phase because the head actor is retained. Transition and unattackable hits still
    do 0 and block drains. This implements the correction documented in this item's original
    version ([e0248c2](https://github.com/scimgg/scimgg/blob/e0248c21347349d3c35722c18d131818bf1f2512/docs/encounters/great-olm-open-questions.md)),
    approved in [#83](https://github.com/scimgg/scimgg/issues/83#issuecomment-7488646204).
    Engine regression tests exercise a real Elder maul special, HP restoration, both burrow
    boundaries, P3-to-head persistence and the unattackable window; these are synthetic tests
    of the documented rule, not new gameplay observations.

13. **Right Claw Death `+8t` Special-Slot Shift (resolved)**:
    - *Implemented*: When Right Claw dies (`7352`) while Left Claw lives, Left Claw's solo-grip
      transition (`7363` `crippleFromOpen` or `7364` `crippleFromClench`) is scheduled for Olm's
      next 2-tick heartbeat at least 3 ticks after the Right Claw's fall seq (`3` or `4` ticks). If it lands on a `NULL` or `SPECIAL`
      step, the Left Claw step on that tick is suppressed without advancing `specialIndex`, and the
      step repeats its kind: the next claw step is the same kind (`SPECIAL -> AUTO_2 -> SPECIAL`), so
      the remaining specials come 8 ticks later while Head `AUTO`s stay unshifted. A claw step on
      which the Left Claw is clenched repeats its kind the same way, so a full 44-tick clench, which
      holds six claw steps, shifts nothing, and one cut short by the Mage Hand's death keeps the kind
      it started on.
    - *Evidence (RSProx all 5 raids + outside.wiki)*:
      - `7352 -> 7363/7364` lands on `nextHeartbeatTick(fall + 3)` on **22/22** Right Claw deaths
        (20/20 RSProx, 2/2 outside.wiki; including `dt = 4` whenever `fall + 3` is off-beat), measured
        from the `7352` fall seq, which starts with the claw's death processing (the claw fall seq
        anchor in item 14). Solo `cEhyuva1@2988`: one lethal 15 and nothing else in flight, the fall
        seq at 2989, the grip at 2993 on a `NULL` step, so the 3001 `SPECIAL` is skipped and Portals
        comes at 3009 (`olmSpecialsCapture.test.ts`).
        Specials cast during the 1–2 ticks before `7363` still play paired seqs (`sub-820 P1`:
        `7352@5065 -> 7356@5066 -> 7363@5068`).
      - **3/3** grips landing on `NULL` or `SPECIAL` shifted remaining specials by `+8t` without
        advancing the rotation: `sub-820 P4` (`7363@6536` on `SPECIAL` -> Lightning `7368@6544` +
        14 specials at `m16 = 8`), `sub-820 P6` (`7363@7458` on `SPECIAL` -> Crystal Burst
        `7366@7466` + 13 specials at `m16 = 8`), and `sub-3282 P1` (`7364@7140` on `NULL` ->
        no special at `7148`, Crystal Burst `7366@7156`).
      - **0/16** grips landing on `AUTO` (`0/6`) or `2 mod 4` half-beats (`0/10`), and **0/2**
        full Left Claw clenches (`sub-3285 P1` at `16322` `SPECIAL` and `16378` `NULL`), shifted the
        special slot.
      - Four recorded clenches cut short by the Mage Hand's death kept the kind they started on, the
        same special coming next (`WyrlE3Pn@7245`, `TD_ZTlJc@3119`, `LN8ExE-X@5275`,
        `NGECvgVC@4597`), and the rule fits all 68 recorded grips.

14. **Capture-fitted hazard values (partially resolved)**:
    - *Resolved (implemented)*:
      - *Lightning damage, freeze bind & prayer lockout* (Normal RuneLogs `N = 100` confirmed hits:
        `46` solo, `54` group; `N = 90` single hits): damage is **`5–15`** in P1/P2 (`n = 40`, zero
        `< 5` or `>= 16`) and **`5–16`** (`floor(15 * 1.08)`) in P3 (`n = 50`, four `16`s, zero
        `< 5` or `> 16`; matches RSProx `5–13` under Leagues V 15% DR). Movement bind is **`4`
        ticks** in P1/P2 (`n = 42`: `firstMove` `+4: 20, +5: 5, +6: 2`, zero at `+1..+3`) and **`6`
        ticks** in P3 (`n = 58`: zero at `+1..+5`, **`+6: 31`**, `+7: 8`). Protection prayer lockout
        is confirmed **8 ticks** (`0` re-enabled at `+7`, `16` at `+8` in solo RuneLogs; RSProx
        `sub-820@5484` clicked at `+7` and enabled at `+8`).
      - *Teleport Portal damage* (clean 3-phase Normal RuneLogs `N = 207` non-lethal warps: `115`
        solo, `92` group, `d = 3..11`): 100% deterministic and uncapped at 50 — **`5 * d`** in
        P1/P2 (`109/109` + 1 transition, `0` exceptions) and **`floor(5.4 * d)`**
        (`floor(27 * d / 5)`, +8% empowered scaling) in P3 (`95/95` + 2 transitions, `0`
        exceptions; solo hits include `d = 10 -> 54`, `d = 11 -> 59`, and RSProx `sub-3282@7260` P2
        `d = 13 -> 56 = 65 - floor(65 * 0.15)` under 15% DR). Explains all 5 outside.wiki hits
        (`d = 1 -> 5`, `d = 4 -> 20` P1/P2 / `21` P3, `d = 8 -> 40` P1/P2 / `43` P3).
      - *Crystal Burst damage*: **`20–40`** typeless — RSProx `N = 38` verified `30034` hits span
        `17–34` (`sub-843` solo hit `17`; `sub-3282`, `sub-3285`, `sub-820` hit `34` in P2 and Head
        Phase), which under Leagues V Tier IV 15% DR (`raw - floor(raw * 0.15)`) maps 1:1 to
        `20–40`. Independently, main-game solo Normal RuneLogs non-transition P1–P3 stationary
        diagonal shoves with protection prayer up reach `35, 36, 36, 36, 37, 37, 38, 39, 40` (zero
        `> 40`).
      - *Falling crystal wave order & fall delay*: driven by Olm's **2-tick heartbeat** aligned to
        its 4-tick action beat: `0 mod 4` waves spawn `1` targeted crystal and
        `2 mod 4` waves spawn `3` random (`24/24` across all 5 RSProx raids + outside.wiki). The
        head fall (or P3 final stand) comes on the next 2-tick heartbeat at least 3 ticks after the
        last claw's fall seq (`3` or `4` ticks; outside.wiki: 42/42 head falls, 21/21 final
        stands), which determines both `fall + 6` opening polarity (`0 mod 4` fall -> `3`,
        `2 mod 4` fall -> `1`) and whether `rise + 10` shifts the next phase's 4-tick clock by `+2`.
      - *Head Phase opening*: in all 21 recorded final stands (19 raids; `OeNrkmq8@4029` is a solo
        kill's) the message and the first Head Phase wave share a tick, `3` (13) or `4` (8) ticks after the last claw's
        fall seq, on the heartbeat: `1` crystal on an action beat (11), `3` between (10). The head
        acts through the wait, and on that tick already as the Head Phase head (`NGECvgVC@5261`
        casts Life Siphon on it).
      - *Lightning start rows*: a bolt starts on its column's floor row furthest from where it
        heads, the entrance row `y = 34` in the barrier columns `x = 31..34` (10/10 solo bolts
        there; every barrier-column bolt in the group recordings as well).
      - *Lightning chat*: "You've been electrocuted to the spot!" (sent `<col=ff0000>`, RSProx
        19/19; the recordings strip color tags, so they cannot show it) and then
        `@mes_hl_red@`"You've been injured and can't use protection prayers!" on the hit tick, in
        all 12 recorded hits (1 solo, 11 group). The Targeted Falling Crystals target line is sent
        `<col=ff0000>` too (RSProx 2/2).
      - *Lightning bolt count*: 4 bolts in P1/P2 and 5 in P3, each in its own column (live kills:
        P1 118/118, P2 109/109, P3 140/140 casts; the solo kill's P3 cast `OeNrkmq8@4007` and RSProx
        at raid scale 1, P3 5/5).
      - *Falling crystal damage on its tile*: `15–25` (live kills: 62 isolated on-tile hits, the
        `15`s at `KTDPcgC9@4188` at raid scale 3, `gUS5-fHs@5324` at scale 2 and `wrMmy1fb@10225`
        at scale 23, with no trend by scale). The 8 tiles around it keep `10–16`.
    - *Still provisional / open*:
      - *Claw fall seq anchor*: the claw's fall seq (`7370` / `7352`) starts on the tick of its
        death (lethal splat and NPC death) or one tick later. The splats on the lethal tick K
        select it, as the engine's queued NPC death does (`src/core/npcDeath.ts`, which both claws
        now use): when another splat follows the lethal one, the fall seq is on K (54/54 recorded
        claw deaths); when nothing else is at the claw, neither a later splat nor a projectile in
        flight, it is on K+1 (31/32; the exception is `gUS5-fHs@4309`, a single lethal hit from
        another player). When a projectile at the claw is still in flight on K, the engine
        processes the death on K if that hit was queued before the claw's hit pass; the
        recordings give K in 23 and K+1 in 22 such deaths, but show neither another player's
        launch tick relative to the pass nor the hit tick a projectile carries, so they cannot
        test it. From the fall seq the heartbeat rule holds in every view (42/42 head falls,
        21/21 final stands, 48/48 grips); counting every projectile that had not landed by K as
        queued, the simulator's timing matches 41/42 head falls, 19/21 final stands and 46/48
        grips from the death, where starting every fall seq on K matched 35/42, 18/21 and 44/48.
      - *Life Siphon damage*: kept at `floor(HP / 5) + 1`; exact on 17 of 26 recorded hits (7 one
        higher, 2 five to six higher; item 24) and corroborated by RSProx head heals
        (`sub-3282@7504` `preHp = 47 -> heal 50 = 5 × 10`; `sub-3389@5044` `preHp = 56 -> heal 60 = 5 × 12`; `outside-fight@5645`
        `16 -> heal 80`), though `sub-820@9230` (`preHp = 124 -> hit 24, team heal 350`) leaves
        overhealed rounding unverified. The group heal is five times everyone's damage together
        ([facts](./great-olm-facts-spec.md#teams)).
      - *Delayed-action timing (Crystal Burst detonation, falling crystal landing, Life Siphon
        re-sends, part seq returns)*: cast (`7356`/`7366`) to `30033` is always `0t` (`291/291`
        RSProx, `10/10` `outside-fight`), while `30033 -> 30034` is `3t` (`110/289` RSProx, `5/10`
        `outside-fight`) or `4t` (`179/289` RSProx, `5/10` `outside-fight`). Sibling crystals within
        a multi-crystal wave always erupt in lockstep (`92/92`), and successive waves cluster in
        ~100–150t runs (`3->3: 18, 4->4: 35` vs `3->4: 10, 4->3: 8`). The outside.wiki recordings
        tie this to one switch across Olm's delayed actions: in a `+ 3` stretch falling crystals
        also land at `+ 3`, Life Siphon pools are re-sent at `+ 2, + 5`, and the head and Left Claw
        seqs return to idle after `2` ticks, and each lightning bolt shows its start tile and the next
        on the cast tick (542/542); in a `+ 4` stretch, `+ 4`, `+ 3, + 6`, `3` and the start tile
        only (268/268, `cEhyuva1`'s 40 included)
        (recorded eruptions: 268 at `+ 3`, all group; 169 at `+ 4`, `cEhyuva1`'s 3 included;
        that solo P1 raid is in the `+ 4` timing throughout, while the later solo kill `OeNrkmq8`
        shows both, its head seqs returning after 3 ticks 181 times and after 2 ticks 12 times).
        Both timings come within one Head Phase on an unchanged heartbeat (`NnQw7JNV`: `+ 3` from
        3997, `+ 4` from 4025, `+ 3` again from 4095), so heartbeat parity does not select it; what
        does is unidentified, so the simulator keeps the `+ 4` timing
        ([policy](./great-olm-policy.md)). Of the `5,438` recorded crystals (scene-load re-emissions
        excluded), `3,288` land at `+ 3` and `2,141` at `+ 4`; of the `4,182` launched within 6 ticks
        of the start of a head attack or turn seq, `4,169` pair `+ 3` with that seq returning after
        `2` ticks and `+ 4` with `3` (measured from the seq's return instead, `4,157` of `4,176`).
        Every recorded Crystal Burst with its claw return pairs a `+ 3` eruption with a `2`-tick
        return (`123`) or `+ 4` with `3` (`75`), and the crystals launched within 12 ticks of a Life
        Siphon cast land with its re-send pattern, but for 5 before a switch at `NnQw7JNV@4025` (the
        counts are in `src/encounters/greatOlm/__tests__/fixtures/olmSpecialsCapture.ts`).
      - *Lightning injury line without a protection prayer*: every recorded hit dropped a
        protection prayer, so whether the red line also comes with none on (or with only
        Redemption, Smite or Retribution) is unrecorded; the simulator sends it only when a
        protection prayer is on at the hit.

15. **Crystal Burst shove as `exactmove` with knockback animation (implemented)**: Crystal Burst shoves
    are forced moves (`exactmove`), not walked steps and not snapping teleports.
    - *Observed (RSProx `N = 38`: `sub-820` 29, `sub-3282` 3, `sub-3285` 3, `sub-3389` 2, `sub-843`
      1; `11` east, `27` west)*:
      - Every `"shunts you"` chat message matches 1:1 with a `player_info` `[teleport]` op paired
        with `[exactmove]` (`to1 = from`, `delay1 = 0`, `to2 = to`, `delay2 = 30` client cycles =
        1 tick) and player sequence `1114` (`agilityarena_player_spikedback`), with no player
        spotanim.
      - True tile updates to `to` immediately on the eruption tick `t`, with a **1-tick action lock
        on tick `t` itself** (matching `delay2 = 30` cycles / `p_delay(1)`) and full control on
        `t + 1` (`17/38` walk or run on `t + 1`). Across `16` shoves where a 2-tick weapon's attack
        was due on tick `t`, `0/16` fired on `t` (`12/16` automatically shifted 1 tick to `t + 1`
        with no re-click; the other `4` moved/acted on `t + 1`), while attacks due on `t + 1` fired
        on schedule (`11` cases, zero extra delay). Unlike a scripted teleport, combat targeting
        stays intact: `24/38` leave `face_pathingentity` unchanged, and `18/38` attack on `t + 1`
        with no `opnpc` packet on `t` or `t + 1` (including `5` melee cases that automatically walk
        1 tile back into range and swing on `t + 1`, e.g. `sub-820@6163`, `sub-820@6211`,
        `sub-820@8020`, `sub-3285@16686`, `sub-3389@5012`). *Unverified*: whether a standalone
        walk-only queue survives tick `t`, since these RSProx transcripts omit `move_gameclick` /
        `move_minimapclick` packets.
      - [`sub-820@8499`](https://github.com/scimgg/scimgg/issues/91#issuecomment-7591696311):
        the Scythe swing was due on the shove tick and both tiles were adjacent to the same claw.
        The swing launched on `t + 1` with no new attack click.
        [`sub-820@8020`](https://github.com/scimgg/scimgg/issues/91#issuecomment-7591008745):
        the player stepped back into range and swung on the already-due tick `t + 1`.
        Both cases are covered by encounter regressions.
      - Destination selection fits uniform random over walkable 8-neighbors regardless of Olm's wall
        (`χ² = 5.03`, `df = 7`, `p ≈ 0.66`; `toward = 9` vs `7.50` exp, `parallel = 15` vs `12.20`
        exp, `away = 14` vs `18.30` exp; all 8 directions occur, including `6/20` diagonals on
        interior tiles `x ∈ [29..36]`, and `1/38` — `sub-820@6115` — landed on a sibling erupting
        `30034`). *Unverified nuance*: interior sample size is small (`n = 20`), and late in
        `sub-820` (`t = 7731..9126`, phases 7 and 9) `7/7` interior west shoves went `(-1, 0)` or
        `(-1, -1)` (whereas `0/11` did earlier in that same raid at `t = 4974..6970`).
      - East vs. west wall affects only the visual `exactmove.angle`: `west` (`27/27`) sends
        `256 * k - 1` aligned with `(dx, dy)`, while `east` (`11/11`) sends a cardinal multiple of
        `512` (`0`, `512`, or `1536`) that stays fixed per source tile independent of `(dx, dy)`.
      - One tick after the eruption (`loc_del` of `30034`), alongside `sound_area` `3821`, `map_anim`
        `1338` (`raids_olm_central_shattercrystal`) plays on every crystal tile (`291/291` across
        RSProx, each with its `3821`; also `20/20` in the sampled recording).
    - *Implemented*: `GreatOlmEncounter.shovePlayerOffTile()` selects uniformly at random from the
      walkable adjacent 8-neighbors via `this.random()` (draw order unchanged), then calls the
      engine's forced-move primitive, `ctx.forceMovePlayer(to, { sequenceId: 1114 })`
      (`OLM_KNOCKBACK_SEQ`, a `_SEQ` constant so `scripts/trim-cache.ts` keeps it):
      - *Engine*: the true tile moves to `to` at once (collision flags reconciled), the walk path,
        `isMoving` and `isRunning` clear, and the player's own turn on `t` is held: no step and no
        attack, with the attack target and any NPC interaction kept, so an attack due on `t`
        launches on `t + 1` without a click (a melee attacker walks back into reach and swings on
        `t + 1`), and one due on `t + 1` keeps its schedule. Inputs already applied on `t` stand.
        The walk target is discarded as a teleport's is (`didLastTickDiscardWalkTarget`), taking a
        pending pickup with it. A `player_forced_move` core event carries `from`, `to` and the
        sequence, and the tick's snapshot carries `playerForcedMove: { from, to }`.
      - *Render*: 2D, replay and projectile aiming (`calculateVisualPlayerPosition()`) and the live
        3D view and minimap (`PlayerVisualTracker.startForcedMove()`) glide straight from `from` to
        `to` over the tick (`delay1 = 0`, `delay2 = 30`) on the standing pose, facing held, never
        stalled by a primary animation. `1114` plays live (`SceneCompositor`) and from replay
        history (`describePlayerPrimaryEvents()`), after the same tick's flinch so the shove's own
        hit cannot cut it.
      - *Simplifications*: the shove keeps the player's facing rather than sending the recorded
        `exactmove.angle` (east/west wall pattern above); the walk target is dropped on `t` (the
        walk-only queue is unverified, above); keeping an NPC interaction (not an attack) through
        the shove is by analogy with the attack target, not observed.
    - *Shatter graphic `1338` (done)*: `raids_olm_central_shattercrystal` plays on the crystal tile
      one tick after the eruption, as `30034` is removed (delay `0`, floor height; all 439
      recorded), alongside `sound_area` `3821`. It is in `OLM_SPOTANIMS`, so the trimmed cache keeps
      it.

16. **Off-style hits during P3 Auto-Heal**: from cast + 1 through cast + 16, hits on the Left Claw
    heal it instead of damaging it, a player's by landing and a thrall's by attack (item 10) (OSRS Wiki
    [`Great_Olm#Claw_mechanics`](https://oldschool.runescape.wiki/w/Great_Olm#Claw_mechanics)).
    - *Implemented*: the heal is the hit's full, undivided damage whatever its style
      (`Math.abs(damage)` in `resolvePlayerHitOnOlm`), so a Magic or Ranged hit heals what it would
      have dealt before the off-style `floor(dmg / 3)` reduction (item 6).
    - *Unverified*: whether an off-style hit heals that full amount or only `floor(dmg / 3)`; the
      evidence does not say which.
    - *Thralls*: the window covers thrall hits too, each healing the off-style third it would have
      dealt (item 10).

17. **How long a claw hit keeps the head ready to turn (resolved but for the Melee Hand)**: a claw hit
    (a launched, accurate player attack) marks its side until the head's next free slot (`NULL` or
    `SPECIAL`), whatever the head does on it; a turn or an auto on `AUTO_1` or `AUTO_2` keeps the mark.
    - *Evidence*: the five solo raids' 1,833 head decisions, replayed with the recorder's tiles and
      hits. The rule matches 1,828; the other five are a phase's first turn missing from the
      recording and the beat after it (`OeNrkmq8@3229`, `@3233`; `cEhyuva1@2813`, `@2817`) and a
      head that had stopped acting (`b23xFqmF@3528`). Clearing the mark on an auto-slot turn as well
      misses 8 turns, in three raids by three recorders: `b23xFqmF@2608`, `@3158`, `@3620`, `@3644`;
      `QTtwQcqI@6190`, `@6238`; `OeNrkmq8@3257`, `@3567`. Keeping it through a shifted auto (one
      fired on a free slot after a turn on an auto slot) misses 7: `cEhyuva1@2993`, `@3233`;
      `OeNrkmq8@3775`, `@4031`; `QTtwQcqI@5742`, `@6476`; `joiuPy0l@4911`. Group raids are left out:
      the turns there also answer other players' positions and hits.
    - *Ruled out*: an 8-tick expiry of the mark, which fitted `cEhyuva1`'s P1. It turns the head to
      LEFT where it returned to MIDDLE at `b23xFqmF@2596`, `@2692`, `@3656` and `QTtwQcqI@6250`:
      each time the hit was launched 6 ticks earlier, before a free slot. No other age works either:
      at `b23xFqmF@2596` and `@2608` the hits are the same ages (6, 9 and 12 ticks) and the player
      is on the same tile, and only the second turns to LEFT.
    - *Auto-Heal*: a swing launched from the cast tick to cast + 15 lands as a heal and does not mark the
      Melee Hand. For the cast tick itself, observed in 3 of 3 deciding turns, in three group raids by
      three recorders: `DmNE3_ZY@3107 -> 3115`, `YphWaZ9K@3675 -> 3683`, `gUS5-fHs@4917 -> 4925`, each
      swing healing and the head then returning to MIDDLE; no solo recording decides it. A swing on
      cast + 16 lands as damage (`KTDPcgC9@4928`, `JBc7ZjSx@2266`); that it marks again is inferred. A
      slower shot crossing either edge was never recorded: by policy it damages or heals by its landing
      and marks by its launch.
    - *Unverified*: all 8 turns are `RIGHT -> LEFT` on Mage Hand hits; the Melee Hand is taken to
      mirror it. Both hands hit with the player on the centre row was never recorded either: the
      simulator turns a side-facing head to the other side, and a MIDDLE one to LEFT.
    - *Tests*: `cycleAndTurning.test.ts` replays `fixtures/olmHeadTurnCapture.ts`, and
      `olmSpecialsCapture.test.ts` the `cEhyuva1` shifted auto.
    - *With a team*: the group raids, replayed since with everyone's tiles and hits, follow the same
      marks, for both hands ([facts](./great-olm-facts-spec.md#teams)). They also show that a hit Auto-Heal
      turns into healing leaves no mark, even one launched on the cast tick (`YphWaZ9K@3683`,
      `DmNE3_ZY@3115`, `gUS5-fHs@4925`).

18. **Missed magic autos splash (resolved)**: a missed magic auto now shows the splash `85` on the
    player and its sound `227`, both at the projectile's arrival, and no splat ([facts
    spec](./great-olm-facts-spec.md)). The splat is dropped through an opt-in flag on the shared
    NPC hit (`splashesOnMiss`), set only by Olm's magic autos: whether other NPCs' magic misses splash
    the same way is not established here, so their 0 splats are unchanged.

19. **Exit chat after the head's death (policy)**: "As the Great Olm collapses..." comes 2 ticks
    after the head's fall seq in all 22 recorded kills (on the death tick or one later, so `K + 2` in
    13 and `K + 3` in 8). The simulator now does the same (the fall seq with the head's queued death
    processing, the exit 2 ticks later). The game lets the hazards in flight play out (fresh shatters
    after the death in 22/22 full views; in RSProx `sub-3285` a Flame Wall's walls and Fires stood 6
    ticks past the head's death, to their expiry), though not all still hurt: landed Crystal Bombs
    stay until their scheduled detonation tick and then go with no `40`, and unlanded ones never
    show (`f-Q3pySF@6844`, 2 casts in 3 views); a targeted crystal landing on the death tick still
    hits (`AyZjVdOD@6265+22` for 10, `0cnnUfM1@7303+20` for 8), and later landings hit no one. The
    simulator clears every hazard at the death, the fight being over, and matches the game on
    damage, since its landing step runs before the death is adjudicated.

20. **Lightning lockout and Redemption (provisional)**: the lightning hit's protection-prayer
    lockout goes through the engine's shared lockout, which also clears and refuses Redemption. No
    recording shows Redemption against Olm's lightning.

21. **Projectile-in-flight claw deaths (open)**: see the claw fall seq anchor in item 14. A claw
    death with another player's projectile still in flight falls on `K` in 23 and `K + 1` in 22
    recorded cases; whether that hit was already queued before the claw's hit pass is not recorded.
    The simulator follows the engine's queued-death rule.

22. **Fixture inclusion rules**: Life Siphon counts are by projectile: 22 views of 21 casts (12 in
    the later delayed-action timing, 9 complete in the earlier one, 1 interrupted; `kyaBh0bd@9100`
    and `@9244` seen from outside the room), plus one complete earlier-timing cast in `WyrlE3Pn`,
    kept apart from the original corpus. Claw seq returns at `+ 3`: 22 solo observations, the
    truncated lightning casts and the `cEhyuva1@3025` / `@3121` bursts included.

23. **Direct Head start and Head Phase entry (resolved)**: a Head Phase started directly
    (or from a Head chip) opens its crystal waves, single, on the head's first action, as after a
    P3 final stand; a head that dies while the final stand is pending, or anywhere in P3, ends the
    fight; triples are one tile from each third of the 171 tiles of rows 35–51 (1,356/1,356, plus
    43/43 in `WyrlE3Pn`); and after a P1/P2 last claw's death the head keeps acting on its beat
    until it falls (13/42 transitions), hits on it still refused.

## Natural HP regeneration

The [solo RuneLogs fixture](../../src/encounters/greatOlm/__tests__/fixtures/olmNaturalRegenCapture.ts)
fits +1 HP every 100 ticks after either +100 or +101 from the first inactive tile observation,
along with several other first offsets. The logged tile establishes a working clock origin,
and an exact actor-add or first-heal tick needs a direct HP trace. P3 left-claw regeneration is
extrapolated because those lifetimes could include healing-hand HP gains. Apply the engine's
add + 101 policy until there is direct evidence for a different first opportunity. This concerns
small recurring gains, separate from the pre-final head damage restoration in item 11.

24. **Life Siphon damage (provisional)**: `floor(HP / 5) + 1` matches 17 of the 26 recorded hits;
    7 are one higher (`LN8ExE-X@5815+8`: 97 HP → 21; `ZyQwoX6m@2725+8`: 92 → 20) and 2 are 5–6
    higher (`AyZjVdOD@6209`, `wrMmy1fb@13152`). It is not a function of the current HP alone: a
    steady 79 HP gave 16 at `Cd7I0k8V@7790`, and a steady 77 gave 17 at `wrMmy1fb@13024`. Every
    recorded hit is from a group raid. The head heals five times the HP the hit took, capped by the
    HP the player had. The two pools are the stratified pick in the
    [facts](./great-olm-facts-spec.md), one in each half of the floor the head faces (41/41 live
    casts).

25. **First special after a P3 Left Claw regain (fitted)**: all 3 observable first casts after a
    regain are Crystal Burst (`aubQPjl1`: Lightning 6133, regain 6175, no cast on the 6181 SPECIAL,
    Burst 6197; `kyaBh0bd`: Lightning 7908, regain 7966, none at 7972, Burst 7988; `gUS5-fHs@4997`).
    The simulator restarts the rotation at Crystal Burst on the regain and skips, without using it
    up, the SPECIAL step during the rise (until regain + 7); the claw neither casts nor grips while it
    rises. Two of the three cases distinguish this from a rotation that keeps running.

26. **Lethal environmental hits show uncapped damage (portal resolved; shared, not changed)**: a
    lethal portal warp shows a splat of the HP the player had (`kyaBh0bd@5288`: d9 with 14 HP shows
    14; `@6304`: d8 with 8 HP shows 8). The portal part is resolved: its hit is now capped at the HP
    the player holds at the warp (item 33, `EnvironmentalDamage.hpAtCalculation`), so it shows that
    HP rather than the full 45 or 40. Other environmental hits still go through the shared path,
    which caps the HP at 0 but shows the full hit; the evidence is portal-only and does not settle
    whether other hazards do the same. Left as is.

27. **Trimmed cache**: spotanims `147` and `1337`, seq `7506`, LOC `30028`, NPCs `7556` and `7557`
    and sounds `124`, `200`, `3834` and `3887` are new roots; the trimmed cache must be re-trimmed
    (`fetch-cache`) before they play in a build.

28. **A long portal warp's sound may go unheard (shared, not changed)**: the warp sound `200`
    (range 3) plays from the tile the player leaves, but the shared audio player judges its range
    from the listener's position after the tick, the arrival tile, so a warp of more than 3 tiles
    may be culled. This is the shared positional-audio path; left as is.

29. **Known gaps against the recordings (not implemented)**: a coverage comparison of every sound,
    graphic, sequence, projectile, LOC change and chat line in the 33 Olm recording views (22 full
    group views, one partial solo P1 view; counts are per view, not per raid) against full simulated
    runs left these gaps:
    - **Elemental phase attacks**: Acid (`1354`, Acid Drip/Spray), Flame (Flame Wall `1347`/`1348`,
      Deep Burn `1349`/`1351`), and Crystal (Crystal Bomb `1357` -> LOC `29766` -> `40`, Targeted
      Falling Crystals `1352` -> `1353` with the aura `246` and launch sound `324`) are implemented;
      the Crystal phase's remaining unknowns are open question 34.
    - **Armour-dependent block sounds (shared, pending a decision)**: 298 of 355 isolated
      zero-damage head autos played an equipment-specific block sound, not `511`
      (`LkQFdwRQ@3433`: `2843`; `NnQw7JNV@3937`: `2767`). With no shield, an Oathplate chest gave
      `2841`–`2845` in 151 of 151 samples and an Ancestral robe top gave `511` in 35 of 35. The
      shared player-block rule in `coreAudioRules.ts` plays `511` for every loadout. Only these two
      families are evidenced; no shield-versus-body precedence rule is.
    - **Paired teleport (group only)**: the pairing chat lines and the attached `1360` appear only with a
      team; what they do is in the [facts](./great-olm-facts-spec.md#teams).
    - **Alternate claw fall seq**: one Left Claw fall used `7469` instead of `7370`
      (`gUS5-fHs@4947`); nothing recorded shows what selects it.
    - **Death screen after the kill (shared, not changed)**: if the player dies during the victory
      closeout, the outcome is a victory decided at the head's death, but the shared terminal dialog
      (`terminalDialog.ts`) prefers death and shows the death screen.
    - **P1 rise**: a P1 start rises from empty pockets as recorded (item 7), but the Mystical
      Barrier entry before it is not simulated.

30. **Acid phase (partly provisional)**: the timings, lifetimes, damage, sounds and tile rules in
    [the facts](./great-olm-facts-spec.md) are settled by RSProx and live kills; these parts are not:
    - **Acid Spray's count, and the tile pick inside a stratum**: the stratified pick over the faced
      floor indices ([facts](./great-olm-facts-spec.md)) fits every scale-1 spray, bomb and Life Siphon
      cast, but whether the pick is uniform inside each stratum is assumed: with 9-spit south sprays the
      range's last index (100) never comes in 20 casts where about 4 would be expected, while other
      counts do reach it. The 13–15 spit sprays of `sub-820` run past the range, so the rule is not
      capped at `hi` for large counts. The count is 7–10 in the 16 scale-1 solo casts (the simulator's
      weights), up to 12 in group raids at hidden scales 2–15 and up to 15 (mostly 13) in `sub-820` at
      hidden scale 53. Over scales 1–7 (live recordings, 201 distinct casts, repeat views merged) growth is
      not settled. In P1/P2 the mean is 7.5, 7.6, 7.9, 7.7, 7.4, 8.7 and 7.7 from scale 1 to 7
      (3 casts at 6). In P3 and the Head Phase it is higher at every scale but 6, which has one cast: 8.6, 8.9, 9.1,
      9.2, 8.9, 8.0 and 10.0. Cast by cast that is a weak trend (101 casts, `r` 0.21, `p` 0.04), but five of scale 7's
      six casts of 11 or 12 are from two raids, and by raid it is within chance (38 raids, `r` 0.22, `p` 0.19).
      So the simulator throws the same number at every scale it offers. Still open: whether P3 and the Head
      Phase have weights of their own (solo: 7 ×2, 8 ×3, 9 ×5, 10 ×2 against 7 ×7, 8 ×7 in P1/P2), and
      what makes the 11s and 12s, which no solo cast has shown.
    - **The drip's last tick**: in P1/P2 live kills end it at cast + 20 (20 of 26 drips end
      exactly there, 5 more are consistent with an end from + 20 to + 23, 1 ends at + 22, and none
      pools at + 23 or + 24), while the RSProx P1/P2 drips, on Grid Master and Leagues worlds, ran
      to + 21 and + 22. In P3 and the Head Phase 11 of 22 reach + 24, 10 end at + 23 and 1 at + 21;
      the two RSProx drips that pool at + 24 (`sub-3282@7488`, `sub-3285@16906`) are P3 ones.
      Nothing recorded shows what decides between + 23 and + 24, or why the one P1/P2 drip ran to
      + 22; the simulator ends P1/P2 drips at + 20 and the others at + 24
      ([policy](./great-olm-policy.md)).
    - **Crystal Burst on a pool**: the claw's burst raises no crystal on a tile already pooled (7/7), and
      does on one pooled on the cast tick (`cEhyuva1@3025`; [facts](./great-olm-facts-spec.md)). Everyone
      had left the tile, so that a player staying there takes no damage or shove is inferred. A pool going
      on the cast tick was not recorded; the simulator still counts it, as it still hits that tick. The
      practice trigger raises its crystal anyway (policy).
    - **Pool lifetimes**: drip pools stand 15 ticks and spray pools 14 in every capture; whether that
      is one server lifetime seen through different packet timing is not known.
    - **Repeats within a phase**: Mod Ash
      ([`1562157994384805888`](https://twitter.com/JagexAsh/status/1562157994384805888)) says Olm
      "tries to remember which it already did, so as not to do that one again in the phase". In live
      kills the per-attack cooldowns (6 and 10 head attacks) account for it: among eligible attacks the
      pick fits uniform, the last attack is repeated as often as uniform predicts (38 of 76 in P1/P2),
      and an attack already used in the phase is picked no less often (92 of 158 in P3, 84 expected).
      The simulator keeps no other memory.
    - **How Life Siphon is chosen**: the simulator fires it as a `1/10` fallback when the elemental roll
      fails or none is eligible. Live Head Phases (31, 673 attacks) rule out the even pick it used to
      join, but two other rules fit them as well (log-likelihood within 2): Life Siphon rolled first
      at about `1/13`, or kept in the even pick while an elemental attack is eligible and rolled at
      about `1/10` otherwise. `1/12`, the Prayer Sphere's chance, also fits. With the fallback and all
      three elements in the Head Phase, the simulator gives 0.57 Life Siphons per 100 Head Phase ticks
      against 0.55 live (4.5 per 100 head attacks against 4.9), first at a median 76 ticks into the
      Head Phase against 56, and none in the first 21 attacks of 21% of Head Phases against 6 of 31
      live (300 simulated Head Phases of 1,200 ticks, a player standing in view).
    - **Life Siphon's own cooldown**: 10 head attacks like the long tier, but the closest pair in live
      kills is 11 attacks (88 ticks) apart, from only 7 pairs, so 11 is not ruled out.
    - **A late special**: in P3 and the Head Phase, an elemental attack eligible for 4 attacks in a
      row without one comes more often than `1/2` on the next (20 of 24 and 9 of 12). P1/P2 shows no
      such rise (68 of 230, against `1/3`), and the samples are small; the simulator keeps a flat
      chance.
    - **Trimmed cache**: LOC `30032`, spotanim `1354` and sound `3308` are new roots; the trimmed cache
      must be re-trimmed (`fetch-cache`) before they show and play in a build.

31. **Douse (partly settled)**: what a Douse uses, from where, and what a failure does are settled
    from RSProx and live kills ([facts](./great-olm-facts-spec.md), Flame Wall, Douse) and modeled
    ([policy](./great-olm-policy.md), Flame Wall). Still open:
    - *Spell or vessel first*: no recording has a player carrying both a castable spell and a water
      vessel; the simulator casts the spell.
    - *Vial of water*: no source says a Vial of water douses; the simulator takes the maintainer's
      account of the game (it does, from beside the Fire, and is used up to a Vial). Buckets, jugs and
      bowls of water are not known either way and do not douse.
    - *Gricoller's can*: how many of its charges a douse takes; the simulator does not model them. What
      a Water-filled gourd vial leaves is not stated either (the simulator leaves an Empty gourd vial).
    - *Range and line of sight*: no spell douse was seen beyond 10 tiles (9 by the recording player, 10
      by another), and lines through a standing Fire did not stop it; the simulator uses the spell
      range, 10, with line of sight.
    - *The failure line*: it came on 2 to 4 consecutive ticks while the interaction stayed on the Fire;
      the recordings carry no clicks, so a retry every tick cannot be told from repeated clicks. The
      simulator sends it once a click. On the Ancient book one failure first named the Magic level of
      each ice spell whose runes the player had ("You need a Magic level of 82 to cast this spell.",
      then 94's); on the standard book one with Water Wave's runes at too low a level did not. The
      simulator sends the failure line alone.
    - *An Ice Barrage on two Fires*: in one live kill a player cast what looks like a real Ice Barrage
      (seq `10092`, projectile `368` from above the Fire, impact `369` on it and on the Fire beside it),
      and both Fires went a tick after the rest of their wall, as doused Fires do. Whether a spell can be
      cast on a Fire, or a Douse can use the autocast spell and its area, is not known; the simulator
      does neither.
    - *Humidify*: it douses (Wiki; 5 observed, Lunar), but its projectile's end height and the cycle its
      sound `3614` starts on are not recorded ([policy](./great-olm-policy.md), Flame Wall).

32. **Flame phase (partly provisional)**: Flame Wall damage, the Flame Skip bounds and the cache:
    - *Leap and scorch samples*: live kills at raid scales 1 to 15, and RSProx `sub-820` (raid scale 54, four
      players in the Olm room). Solo raids show one of each, a leap of 6 (`QTtwQcqI@6578`) and a scorch of 47
      (`joiuPy0l@4085`), inside the ranges. Neither range shows a trend with scale (one scale-2 raid alone
      scorched 45 to 65), so the simulator keeps the observed ranges for scale 1.
    - *Scorch*: the Wiki gives 50–65. In live kills the recording player took 41, 42, 45, 61 and 65
      with the scorch line, with a protection prayer on and no shield that reduces them; other players
      on the corridor row took 52, 53, 56, 60, 62, 63 and 64 at expiry. `sub-820` has 49. The
      simulator uses 41–65. It scorches a player on the corridor row whatever the
      column, a wall alcove included; whether the game does is unverified.
    - *Leap*: the Wiki gives 8–10. Leaps of 5–10 were observed in live kills and 7 and 9 in `sub-820`;
      12 and 16 were also seen, probably with another hit. The simulator uses 5–10.
    - *Flame Skip and blank flame attacks*: settled for both room-edge bounds (`y <= 35` and `y >= 51`)
      and side-facing `y = 44`. A Flame Wall requires both wall rows (`corridorY ± 1`) to fit on floor
      rows `35..51` **and** lie inside the head's current FOV (`isInOlmFov`): facing south (`East RIGHT`
      / `West LEFT`, FOV `34..44`) requires `corridorY ∈ [36..43]`; facing north (`East LEFT` / `West
      RIGHT`, FOV `44..52`) requires `corridorY ∈ [45..50]`; facing `MIDDLE` (FOV `39..49`) requires
      `corridorY ∈ [40..48]`.
      - *Evidence*: across 5 RSProx raids and 4 public `outside.wiki` co-op raids, `32/32` successful
        Flame Walls had both wall rows inside head FOV, `7/7` blank Flame-phase head attacks had every
        in-FOV player failing the check (`6` on `y = 44` facing `LEFT`/`RIGHT` across `74` Flame-active
        attacks — including the solo RSProx blank `sub-843@1594`, P3 West `7373` `attackLeft` while on
        `(30, 44)`, and 5 group Mage-Skip blanks on `[28, 44]`/`[37, 44]`/`[36, 44]` in
        `9dFJU_M23LOngAQsO0PodA@4833`/`@4849`, `WyrlE3PnDDh3BHUxIVThQg@7137`/`@7257`,
        `jIIXyBbg4WByLo7S_fBFiQ@9049` — plus `1` north-edge blank on `[28, 52]` at
        `WyrlE3PnDDh3BHUxIVThQg@7697`), and `0/460` Flame-active attacks blanked when all in-FOV
        players passed it. That explains why group Mage-Skip raids see ~1-in-5 Flame Walls fail with
        every player on rows `36..50`: the head runner routinely camps `y = 44` while Olm faces `LEFT`
        or `RIGHT`. Across 264 RuneLogs raids (`784` Flame Walls in `231` Flame-active raids, including
        `31` mass raids of 5–18 players), rows `35` (`0 / 6,856` player-ticks) and `51` (`0 / 33,439`
        player-ticks) had zero casts, settling `y >= 51`, and row `44` dropped to `4.99 / 10k` overall
        and `0 / 5,201` in 5–18p masses.
      - *No cooldown on a failed Flame Wall*: confirmed in `9dFJU_M23LOngAQsO0PodA` (`4833` blank,
        `4849` blank 2 attacks later, `4857` real Flame Wall 1 attack later) as well as live kills
        (a row-51 blank followed by Deep Burn 16 ticks later and Flame Wall 64 ticks later, and three
        other blanks followed by a Flame Wall on the next head attack). A blank attack still counts
        toward the head-attack clock as any head attack does.
      - *Remaining small gap (`MIDDLE` on `y = 39` / `y = 49`)*: the simulator applies the same
        both-walls-in-FOV rule when facing `MIDDLE` (`y = 39` and `y = 49` null), matching community
        guides ("one tile in from the side safespot when head is middle") and the solo RuneLogs rate
        dips on rows `39` (`9.76 / 10k` vs `31.72` on row `40`) and `49` (`8.52 / 10k` vs `21.71` on
        row `48`); direct packet captures only had `14` Flame-active `MIDDLE` attacks on `39`/`49`
        (`0` Flame Walls, `0` blanks), too few to see a `MIDDLE` blank directly.
    - *Portals and other hazards on a wall*: a portal can stand on a wall's tiles or in its corridor,
      and a player warped onto a wall tile is pushed out of it. This is a maintainer's recollection of
      the live game, not yet confirmed by a capture. No capture shows it: in live kills no player's warp
      lands on a standing wall's row (146 Flame Wall casts), and the three portals that came near a wall
      all stood off its rows (one cast while a wall stood, two warping before or on the tick of a wall's
      cast); the eight solo RSProx warps (`sub-3282`, `sub-3285`) all come before or after every wall.
      How the push works is simulator policy mirroring the leap, with nothing recorded to settle it: on
      the warp's tick 5–10 typeless and the leap's chat line, and at the end of that tick a forced move
      with seq `1114` one tile away from the corridor (into it where that tile is not open floor or is
      a wall tile), the warp having dropped the walk target; at most one leap a tick. A warp onto a wall tile before it blocks (even a tick after the wall's cast) is
      left to the ordinary leap at cast + 2, and a warp into the corridor leaves the player there,
      scorched at expiry if still on the row. Acid Spray and Life Siphon tiles are also picked whether
      or not a wall stands on them; no recording has either cast while a wall stands.
    - *A shove onto a wall*: a Crystal Burst erupting on the tick a wall starts to block never shoves
      the player onto that wall in the simulator, so one tick does not move them twice (shoved, then
      leaped); the game's order is unknown ([policy](./great-olm-policy.md)).
    - *Leap destination*: where the tile one step outward is not open floor the simulator leaps the
      player into the corridor (or, where overlapping debug walls close that too, onto the nearest
      open floor tile); no recording shows the game's choice. That is the NE rock `(37, 52)`, and
      with `corridorY = 36` the row 35 tiles at `x = 28–30` and `35–37`, which have no floor at row
      34 (only the entrance's `x = 31..34` does).
    - *Leap timing*: the hit and chat line come on the blocking tick, judged on the start-of-tick
      tile, and the leap only if the player is still on a blocking wall tile after their own step
      (live kills: 6/6 standing players leapt, 3/3 stepping off did not and kept their walk). The
      game sends the forced move a tick later; the simulator moves the player at the end of the
      blocking tick ([policy](./great-olm-policy.md)).
    - *Trimmed cache*: NPC `7558`, spotanims `1347`–`1349` and `1351`, and sounds `585`, `740`, `1876`
      and `3750` are new roots; the trimmed cache must be re-trimmed (`fetch-cache`) before they show and
      play in a build.

33. **Portal damage and tick eating (maintainer's observation)**: the simulator caps the portal's hit
    to the player's HP at the warp, so eating on the next tick survives it, as a maintainer observed in
    the game. No recording settles it: in live kills two unpaired warps did more than the player's HP
    (`d = 8` and `9`, 8 and 14 HP) and neither player ate; both died to a splat equal to their HP, as
    every lethal splat on a player shows, so they do not tell a capped hit from an uncapped one. The
    game does not count the portal's hit as NPC damage (varp `4516`: 0 of 7 portal hits in live kills,
    0 of 8 in RSProx `sub-3282` and `sub-3285`), so it is not one of Olm's attacks. A capture of a warp
    larger than the player's HP, with food or a brew on the next tick, would settle it.

34. **Crystal phase unknowns**: the timing, geometry, counts and sounds are settled by the RSProx
    captures and live kills (great-olm-facts-spec.md). A Crystal Bomb's 6 to 9 ticks between landing
    and detonation are the time left after its flight, as every bomb of a cast detonates at cast + 11
    (+ 10 in the other delayed-action timing). Still open:
    - *Damage on a bomb's own tile*: `15 * (4 - d)` fits what live kills show at raid scales 2–23
      (15 at 3 tiles, 30 at 2, a clean 45 at 1 at raid scale 7, and 39 at 1 that killed a player at
      39 HP) and the Wiki's "increasing by an additional 15 damage for every tile closer". No
      recorded player was on a bomb at detonation, though players do stand on landed bombs, so the
      simulator's 60 there is extrapolated. The RSProx captures read 13 at raid scale 1 (one hit,
      `sub-3282@7155`) and 13 and 26 at raid scale 54 (`sub-820`), which are 15 and 30 under the
      15% damage reduction found for Crystal Burst (item 14), and are not used for damage.
    - *Bombs at a head fall*: bombs that landed before a P1/P2 head fall still detonate on schedule,
      on one distinct cast in live kills; no recorded bomb was still in flight at a fall. The
      simulator lets a bomb in flight land and detonate too.
    - *Targeted crystal damage range*: live kills show 10–20 on 73 of 74 lone hits, pooled across
      observed raid scales 1–23 with no clear scale-dependent difference (lone hits by scale: 1: 2,
      14–19; 2: 17, 9–20; 3: 16, 10–20; 4: 8, 11–18; 5: 8, 10–19; 7: 12, 10–18; 9: 1, 14; 15: 5,
      11–20; 23: 5, 13–18). The one 9 killed a player at 9 HP, so the cap, not the roll, set it. The
      Wiki gives "up to 15-20". The simulator rolls 10–20; the minimum at raid scale 1 stays
      provisional on two hits.
    - *Bomb count by raid scale*: the count follows the raid's scale (varbit `9540`), not its party
      size. It is 1 in P1/P2 and 2 in P3 and the Head Phase at raid scale 1 (P1/P2: RSProx
      `sub-3282`, `sub-3285`; P3 and the Head Phase: RSProx `sub-843`'s Head Phase cast and the solo
      kill's P3 casts `OeNrkmq8@3779` and `@4011`) and at every scale through 7 in live kills (the counts by scale are in
      the facts spec), except one P1/P2 cast at scale 3 that threw 2 with the ordinary P1/P2 seq
      `7346` (1 of 76 live P1/P2 casts at scales 2–7), unexplained. A later count over more recordings, repeat
      views merged, has 8 such casts of 2 in 79 at scales 2–7: 1 at scale 2, 4 at 3 and 3 at 4, each in
      another raid, and none in 14 casts at 5 and 7. So they do not follow the scale either. Higher scales throw more, always
      one more with the P3/Head Phase seqs: 3 in P3 and the Head Phase at scale 9, 2 and 3 at scale
      15, 3 and 4 at scale 23, and 4 and 5 in `sub-820` (raid scale 54). No rule above scale 7 fits
      these yet (the Wiki's "up to three at most; two for smaller groups" is outdated). The simulator
      implements scale 1.
    - *Targeted Falling Crystals through a head fall* (settled): a stream runs on through a P1/P2
      head fall to its 11th drop. Observed in live kills, 5 casts (7 recorded views) were running
      when the head fell, at cast + 6, + 10, + 14, + 16 and + 22, across both delayed-action timings.
      All 11 drops of each fell and shattered on the usual cadence, the last at cast + 22 (+ 21) with
      its shatter at + 24 (+ 23). That makes 31 drops on or after the fall tick across the views. In
      the later timing a fall comes on a drop tick, and that drop still falls. The simulator does the
      same. A phase jump, a restart and victory clear the stream with every other hazard (policy;
      victory: item 19).
    - *A bomb's blast through a Flame Wall*: no live kill or RSProx capture has a Flame Wall standing
      at any bomb's detonation, though P3 and the Head Phase can have both. The simulator hits by
      distance alone, wall or not, with no field-of-view check (policy).
    - *Trimmed cache*: spotanims `40`, `246`, `1352` and `1353`, LOC `29766` and sounds `324` and
      `3120` are new roots; the trimmed cache must be re-trimmed (`fetch-cache`) before they show and
      play in a build.

35. **Camera shake jitter (policy)**: the falling crystal waves' `cam_shake` (axes 0–2, random
    2–5, amplitude 0, rate 0) and its `cam_reset` are captured ([facts](./great-olm-facts-spec.md)),
    but not how the client turns a random `R` into each cycle's offset. The simulator draws a hashed
    offset within `±R` each client cycle, as for Sol Heredit's landing
    ([policy](./great-olm-policy.md)). An in-game side-by-side or a client-side frame capture would
    settle it.

36. **Part lifetimes, deaths and fresh heads (partly provisional)**: the removal ticks, the standing
    regeneration bar's removal and the special on a pending death are in
    [the facts](./great-olm-facts-spec.md); these parts are not settled:
    - *Hits in flight on a falling or dead part*: no hit lands on a part after its fall tick in the
      recordings, so whether one in flight lands in the game is unknown. The simulator shows a 0
      splat on a dead claw before its removal (the engine's rule for a dead NPC) and lets a hit
      landing on a fallen head the tick after its fall damage it ([policy](./great-olm-policy.md)).
    - *A regeneration bar due after the other claw's fall*: in 4 recorded cases the second claw fell
      before the first one's bar was due, and the bar still came, going 3 ticks after that fall
      (`-25VcTB5@2648`, `d3mGPAE2@5588`, `WyrlE3Pn@7656`, `bKN4j7E8@4588`). The simulator does not
      show it then.
    - *A special on a pending death*: one recorded Left Claw cast on its lethal tick while its death
      was pending (`wrMmy1fb@11720`), against 5 whose death had started and did not. The simulator
      follows the engine's queued-death rule; the rule rests on that one positive case.
    - *A fresh head's auto style*: the autos either side of a rise switch 30 of 50 times, which a
      fresh 50/50 draw fits and the `1/5` roll does not; how the game picks a new head's style is
      not known, and the simulator draws it 50/50 ([policy](./great-olm-policy.md)).
37. **Vengeance on the head (open)**: four normal head attacks set Vengeance off in `sub-820`, but what look like the
    four returns all showed 0. That could be the head's immunity in that phase or the special mode's rules.
    The simulator would return 2 to 4 for those hits. A head attack taken with Vengeance up in a normal
    raid, before and during the Head Phase, would settle it ([Vengeance](../architecture/vengeance.md)).

38. **A shorter Shadow loop on the West wall (unconfirmed, not taught)**: with a thrall out the simulator
    also plays a 20-tick, 4-cast loop on the West wall with no Longrange cast and no attack: casts from
    `[33, 48]`, `[33, 42]`, `[33, 49]` and `[35, 45]`, five ticks apart. No guide or recording found shows
    it. The turn from far out that it needs is in 4 recorded beats and a pull that ends past the middle
    in 16, but never the two together. The lesson teaches the documented 12:0. It was found before a turn on an auto
    kept claw hits (question 17) and has not been played again since. A recording of a West solo playing
    it for a few laps would settle it.
