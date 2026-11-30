# Armadyl crossbow, Zaryte crossbow and Tonalztics of Ralos

Covers the Armadyl crossbow (`ItemID.ACB = 11785`), the Zaryte crossbow (`ItemID.ZARYTE_XBOW = 26374`),
the Dragon hunter crossbow's shot (`ItemID.DRAGONHUNTER_XBOW = 21012`), enchanted dragon bolts, and
the charged Tonalztics of Ralos (`TONALZTICS_OF_RALOS_CHARGED = 28922`). The uncharged glaive
(`TONALZTICS_OF_RALOS_UNCHARGED = 28919`) is not offered: `EXCLUDED_EQUIPMENT_IDS` in
`scripts/sync-osrs-data.ts` keeps it out of the catalog. Gameval names are from RuneLite
(BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Cache facts are from the pinned cache
(`src/data/__tests__/rangedSpecialWeapons.realCache.test.ts` checks them).

Values **observed in game (community encounter recordings)** follow the rules in
[weapon-wiki-gameval-evidence.md § Community encounter recordings](./weapon-wiki-gameval-evidence.md#community-encounter-recordings).
A distance `d` is the Chebyshev distance to the target's nearest tile. Projectile timings are in
client cycles from the attack's tick (`ProjAnimTiming` in `src/core/combat/hitDelay.ts`); a hit on an
NPC lands `1 + floor(end / 30)` ticks after the attack.

## Armadyl crossbow

Mechanics from [/w/Armadyl_crossbow](https://oldschool.runescape.wiki/w/Armadyl_crossbow)
(rev 15403140): *Armadyl Eye* costs 50% and doubles both the accuracy and the enchanted bolt's base
chance to activate. The Kandarin diary bonus, added after the doubling, is not modeled. Params in the
cache: attack speed 6 (`param 14`), range 8 (`param 13`).

- **Shot** (observed, 336 clean shots by the recorder): animation 7552
  (`XBOWS_HUMAN_FIRE_AND_RELOAD_PVN`), sound 2695 at 0 (335/336), bolt at delay 41, heights 155/146,
  slope 5, start offset 11, landing at `46 + 5d` (d 1–8). Ruby bolts (e) fire 27 (`CROSSBOWBOLT_TRAVEL`),
  dragon bolts 1468 (`DRAGON_CROSSBOWBOLT_TRAVEL`). This matches the weapon sweep capture (tick 1018).
- **Special** (observed, 6/6 at 50% energy): the same animation; the bolt is 301 (`ACB_SPECIALATTACK`)
  with the same delay, heights, slope and start offset, but it lands at 75 whatever the distance
  (d 1, 6, 7, 8), and the hit lands 3 ticks after the attack on every one. That is the "hit delay of 2"
  that [/w/Hit_delay](https://oldschool.runescape.wiki/w/Hit_delay) (rev 15406093) gives both crossbow
  specials, plus the tick it adds to every hit on an NPC. The sound is 3892
  (`godwars_armadyl_avatar_attack`, File:Armadyl_Eye_sound.ogg, rev 15413545) at 15 cycles in place
  of 2695 (4/4 clean), as in the weapon sweep capture (tick 1024).

## Zaryte crossbow

Mechanics from [/w/Zaryte_crossbow](https://oldschool.runescape.wiki/w/Zaryte_crossbow)
(rev 15382611): *Evoke* costs 75%, doubles accuracy and guarantees the bolt effect on an accurate
hit. The passive strengthens bolt effects: ruby 22% of the target's hitpoints capped at 110,
diamond 126% of the max hit. **Policy:** the ordinary activation chance still rolls first; an accurate
roll then forces the effect. The page has no sound table.

- **Shot** (observed, 220 bolts): animation 9168 (`ZCB_ATTACK_PVN`), sound 2695 at 0 (132/133 clean),
  bolt at delay 41, heights **177**/146, slope 5, start offset **72**, landing at `46 + 5d` (d 1–8).
- **Special** (observed, 35/37 at 75% energy; the other two dropped 65%, likely from regeneration):
  the same animation; the bolt is 1995 (`ZCB_SPECIALATTACK`) at the shot's delay, heights, slope and
  start offset, landing at 75 (31/31, d 1–8) with the hit 3 ticks later. The sound is 5306
  (`godwars_armadyl_spec`, [/w/List_of_sound_IDs/5001–6000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/5001%E2%80%936000),
  rev 15411153) at 20 cycles in place of 2695 (14/14 clean). 20 of the 31 specials hit exactly 110,
  the passive's ruby cap.
- **Not modeled:** the ruby proc's own sound, 2911 at 2 cycles (`blood_sacrifice`, "Ruby bolts (e)
  Blood Sacrifice effect", [/w/List_of_sound_IDs/2001–3000](https://oldschool.runescape.wiki/w/List_of_sound_IDs/2001%E2%80%933000),
  rev 15411138; 12/14 clean specials, and on Armadyl crossbow shots), because no bolt's proc reaches the
  attack's sound. Only ruby and diamond bolt effects are modeled, from
  [/w/Ruby_bolts_(e)](https://oldschool.runescape.wiki/w/Ruby_bolts_(e)) (rev 15358865) and
  [/w/Diamond_bolts_(e)](https://oldschool.runescape.wiki/w/Diamond_bolts_(e)) (rev 15387821), which
  roll regardless of accuracy.

## Dragon hunter crossbow

Observed on other players only (80 bolts): animation 7552, bolt 1468 at delay 41, heights **155**/146
(the generic bolt row's 172/144 is not seen), slope 5, start offset 11, landing at `46 + 5d`. Its
sound stays a gap: no crossbow shot by another player carries a sound of its own in the recordings.
None has an area sound from that player, and none plays 2695, whether as an area sound on their tile
(0 of 82 Dragon hunter, 242 Armadyl and 771 Zaryte crossbow shots; the few area sounds there are
unrelated ids) or as a plain sound on a cycle where only they attacked (0 of 20, 64 and 230 such
cycles).
The crossbow shot's 2695 is heard only from the recorder's own shots, and
[/w/Dragon_hunter_crossbow](https://oldschool.runescape.wiki/w/Dragon_hunter_crossbow) (rev 15403823)
has no sound table.

Other players' Tonalztics throws agree with the recorder's own: their Divisions carry 7942 at 3 and
7943 at 12 as range-6 area sounds from that player (38/38), and their one observed charged throw 7940
at 3. Their 2706 and 7945, like the crossbow's 2695, are not heard (0 of 21 cycles where only they
threw Division).

## Enchanted dragon bolts

`DRAGON_BOLTS_ENCHANTED_*` (21932–21950) have no generated visual row. Observed, ruby dragon bolts (e)
(21944) fire 1468 on 117/117 Zaryte crossbow shots, as plain dragon bolts (21905) do, so every
enchanted dragon bolt draws as plain dragon bolts (`ENCHANTED_DRAGON_BOLT_IDS` in
`src/data/weaponCombatVisuals.ts`). The other gems are assumed to match.

## Tonalztics of Ralos

Mechanics from [/w/Tonalztics_of_Ralos](https://oldschool.runescape.wiki/w/Tonalztics_of_Ralos)
(rev 15368852): 0–75% of the ranged max hit, two independent rolls when charged; speed 7; range 7
(9 on Longrange) charged. *Division* costs 50% and has +50% accuracy; each successful hit lowers
Defence by an eighth of the target's current Magic level, and the drain from the first hit applies
to the second roll. The trivia notes that it needs damage dealt.
[/w/Hit_delay](https://oldschool.runescape.wiki/w/Hit_delay) (rev 15406093): "a fixed hit delay of 2
ticks regardless of distance". Charges are not tracked: the glaive is always charged.

Clips, graphics and projectiles by gameval name: `HUMAN_GLAIVE_RALOS01_CHARGED_{THROW,SPECIAL}`
(10923, 10914); `VFX_GLAIVE_CHARGED_REGULAR` 2734 and `VFX_GLAIVE_CHARGED_SPECIAL` 2725 on the
player; `PROJANIM_GLAIVE_01_{REGULAR,SPECIAL}` 2729/2727 in flight. That the `01` glaive is the
charged one comes from the cache: its projectiles share model 51229 with the charged special graphic,
while the `02` ones share 51228 with `VFX_GLAIVE_UNCHARGED_SPECIAL` 2726.

Observed:

- **Throw** (3/3): 10923 with 2734 on the player at height 0; projectile 2729 at delay 24, heights
  120/124, slope 255, start offset 117, landing at `40 + 2d` (d 2, 3, 5); both hits 2 ticks later.
- **Division** (49/49 at 50% energy): 10914 with 2725 at height 0; projectile 2727 at delay 36,
  heights 151/124 (35/37; two end at 500), slope 255, start offset 96, landing at `40 + 2d` (37/37,
  d 1–7); both hits land 2 ticks later on all 37.

### Sounds

Sound names from the wiki's table: 2706 is File:Thrownaxe_attack.wav (rev 14931618), 7940 "Attacking"
(rev 15313072), 7945 "Attack impact (only when charged)" (rev 15313073), 7942 and 7943 the special's
two files (revs 15313074, 15313075). In the cache, 7942 and 7943 are frame sounds of 2725's sequence
10915 (frames 1 and 3, starting at cycles 3 and 12) and 7940 of 2734's sequence 10921 (frame 1, cycle
3); the throw and special clips carry none. Each frame sound is encoded with range 6 and retain 5, so
it is an area sound at the player; the Eye of Ayak graphic's (sequence 12395) have range 0.

Observed, the recorder's own sounds (plain sounds and area sounds together):

| Attack | Sounds | Count |
|---|---|---|
| Throw | 2706 at 0, 7940 at 3 (area, range 6), 7945 at the landing cycle | 3/3 |
| Division | 2706 at 0, 7942 at 3 and 7943 at 12 (area, range 6), 7945 at the landing cycle | 49/49 frame sounds; 14/14 clean plain sounds |

What the app plays, the same ids on the same cycles:

| Attack | Rule (`coreAudioRules.ts`, `sfx` channel, unpositioned) | Frame sound (`FrameSoundTracker`) |
|---|---|---|
| Throw | 2706 at 0; 7945 at `40 + 2d` | 7940 at 3, off graphic 2734 |
| Division | 2706 at 0; 7945 at `40 + 2d` | 7942 at 3, 7943 at 12, off graphic 2725 |

The frame sounds play on the `area` channel at full volume: the graphic sits on the player's tile
center, which is also the listener, and range 6 with retain 5 keeps full volume to 4 tiles. No id
plays twice: no rule lists a frame sound, and the clips themselves carry none. Every id is in the
trimmed cache and decodes (`src/audio/synth/__tests__/realCache.test.ts`), and
`rangedSpecialWeapons.realCache.test.ts` drives the attack's graphic through `FrameSoundTracker` to
the cycles above.

### Sounds in review

The sounds were reported wrong in review, and no cause has been found: what the app plays now matches
the recordings in ids, cycles and volume. Before the frame sounds were extracted
(`scripts/extract-frame-sounds.ts`), the app played neither 7940 nor 7942 and 7943, and the throw's
7945 landed on the hit tick rather than with the glaive, which may be what was heard. Until it is
heard again, it is a limitation (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`). The frame sounds follow the `area` volume slider and the rules
the `sfx` one, so the two parts can differ in loudness when those sliders do.

Not modeled: the impact graphics (`VFX_GLAIVE_01_IMPACT_*`), for want of a height.
