# Weapons verified from the wiki, gameval and observation

These weapons are verified without a packet capture of their own. Their evidence is:

- the [OSRS Wiki](https://oldschool.runescape.wiki/) item page's Sound effects table, where each
  file's page gives the sound id in `{{Sound effect license|name=…|id=…}}`;
- RuneLite gameval animation constants that name the weapon (BSD-2-Clause, RuneLite project,
  `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
  `31bc6440d20f26b0df355491bf03e6b20d78d77e`);
- the [community encounter recordings](#community-encounter-recordings).

Ids were checked against the pinned cache (2772) that `npm run setup` downloads. Wiki revision ids
are the ones read on 2026-11-29.

## Community encounter recordings

Some values are cited as **observed in game (community encounter recordings)**, and in
`src/data/equipmentVerification.ts` as `COMMUNITY_RECORDINGS` (`observed:community encounter
recordings`). These are client-side recordings of encounters that players have shared publicly. They
hold what the client saw: the animations, graphics, projectiles and sounds each player produced, and
their timing.

- They are cited generically, never by recording, fight or player. No recording, and no line from
  one, is committed.
- For an observed value they take precedence over the wiki and gameval. One observation is not a
  rule, so the research docs give each value's observation count; the code cites the doc.
- A sound reaches the recording in one of two ways:
  - The recording's own player's sounds arrive unpositioned, so they are attributed to that
    player's weapon only on a cycle when no other player started an animation.
  - Area sounds carry a position, and sometimes their source. One is attributed to another player
    when it is sent from that player, or sits on their tile on the cycle they start an animation,
    with no other player animating next to them.
- Area sounds hold some specials, such as the godswords' and the dragon claws', and frame sounds
  with a range. Another player's ordinary swing sounds are not recorded at all: none of the
  weapons below shows one on any of its swings. Those sounds rest on the wiki.

## Abyssal whip

`ItemID.ABYSSAL_WHIP = 4151`, [/w/Abyssal_whip](https://oldschool.runescape.wiki/w/Abyssal_whip)
(rev 15326130).

- **Animation.** Every style plays `AnimationID.SLAYER_ABYSSAL_WHIP_ATTACK = 1658` (`WHIP_ANIMS` in
  `src/data/weaponAnimations.ts`).
- **Sound.** Sound effects table: "Attacking" is `File:Whip attack.wav` (`name=whip|id=2720`), and
  "Special attack" is `File:Abyssal whip special attack.wav` (`name=energydrain|id=2713`).
  `src/audio/coreAudioRules.ts` plays 2720 on every style and 2713 on the special.
- **Projectile.** None: a melee weapon.
- **Special attack.** *Energy Drain* costs 50% energy, gives +25% accuracy and rolls against slash
  defence (§ Special attack). Its PvP run-energy transfer does not apply here. The costs and
  accuracy are in `src/core/combat/player/specialAttacks/registry.ts` and
  `playerAttackProfileSelection.ts`.
  - The target graphic is `SpotanimID.SP_ATTACK_ABYSSAL_WHIP = 341`. In the pinned cache it runs
    sequence 1669, `AnimationID.SLAYER_WHIP_SP_ATTACK`. That sequence is the graphic's own
    animation, not the wielder's: it uses a different skeleton from the player's clips.
  - The wielder swings 1658, with 341 at height 96, as in the abyssal tentacle's captured special
    (weapon sweep capture, tick 678), which shares the graphic and the sound.

## Osmumten's fang (or)

`ItemID.OSMUMTENS_FANG_ORNAMENT = 27246`,
[/w/Osmumten's_fang_(or)](https://oldschool.runescape.wiki/w/Osmumten%27s_fang_(or)) (rev
15224046). The page calls it "a cosmetic variant of Osmumten's fang", which "retains all the effects
of the original variant". Gameval names no ornament-specific fang animation or graphic.

- **Animation.** Stab, Lunge and Block play `AnimationID.HUMAN_OSMUMTENS_FANG = 9471`. Slash plays
  the plain fang's captured `human_sword_slash` (390, `src/data/weaponAnimations.ts`), which no
  gameval constant names for the fang.
- **Sound.** The (or) page's Sound effects table:

  | Use | File | Name | Id |
  |---|---|---|---|
  | Attacking with stab | `Stabsword attack (stab).wav` | `stabsword_stab` | 2549 |
  | Attacking with slash | `Stabsword attack (slash).wav` | `stabsword_slash` | 2548 |
  | Special attack, part 1 | `Osmumten's fang special attack 1.wav` | `a_r_osmumtens_fang_sword_woosh_02` | 9367 |
  | Special attack, part 2 | `Osmumten's fang special attack 2.wav` | `a_r_osmumtens_fang_sword_stab_01` | 9366 |
  | Special attack, part 3 | `Osmumten's fang special attack 3.wav` | `a_r_osmumtens_fang_sword_metallic_woosh_01` | 9365 |

  - The swings are the fang family's `STYLE_ATTACK_SOUNDS` row in `src/audio/coreAudioRules.ts`.
  - The three special sounds are frame sounds of sequence 11239
    (`AnimationID.VFX_WEAPON_SWORD_OSMUMTEN_SPECIAL`) in the pinned cache. That sequence belongs to
    the special's player graphic, `SpotanimID.SPOTANIM_WEAPON_SWORD_OSMUMTEN_SPECIAL = 2833`, so no
    rule plays a server sound on the swing.
  - Observed in game (community encounter recordings): the first of them, 9367, is an area sound
    sent from the wielder one cycle after the special. That holds for the one observed (or)
    special and for 228 of the plain fang's in 14 recordings.
- **Projectile.** None: a melee weapon.
- **Special attack.** *Eviscerate*, the plain fang's: `AnimationID.WEAPON_SWORD_OSMUMTEN03_SPECIAL
  = 11222` with graphic 2833, at 25% energy. It is simulated on the plain fang's evidence
  (`playerAttackProfileSelection.ts`), which the page's "retains all the effects" extends to the
  ornament.

## Bandos godsword

`ItemID.BGS = 11804`, [/w/Bandos_godsword](https://oldschool.runescape.wiki/w/Bandos_godsword) (rev
15364757). Accepted with one limitation: *Warstrike* drains Defence by the damage dealt and carries on
into Strength, Attack, Magic and Ranged, each once the last is at 0 (rev 15445036), but the page's
Prayer step between Strength and Attack is skipped, because NPCs have no Prayer level here.

- **Animation.** Chop, Slash and Block play `AnimationID.DH_SWORD_UPDATE_SLASH = 7045`, observed in
  game (community encounter recordings): 25 swings in one recording. Smash plays
  `DH_SWORD_UPDATE_SMASH = 7054`, the swing the weapon sweep capture shows on the other three
  godswords. It blocks with `DH_SWORD_UPDATE_DEFEND = 7056` (22 times in one recording).
- **Sound.** Sound effects table: "Attacking with slash" is `File:Godsword attack with slash.wav`
  (`name=godwars_godsword_slash|id=3847`). "Attacking with crush" is
  `File:Godsword attack with crush.wav` (`godwars_godsword_crush`, 3846). "Special attack" is
  `File:Godsword special attack.wav` (`godwars_godsword_special_attack`, 3869). The special is also
  observed in game (community encounter recordings): an area sound 3869 at range 5 on the
  wielder's tile with no delay, on all 8 clean specials of one recording. The swings were made only
  by other players, so the recordings hold no sound for them.
- **Projectile.** None: a melee weapon.
- **Special attack.** *Warstrike* costs 50% energy, doubles accuracy, raises the max hit twice by
  1.1 and rolls against slash defence (§ Special attack). It swings `AnimationID.BGS_SPECIAL_PLAYER
  = 7642` with `SpotanimID.DH_SWORD_UPDATE_BANDOS_SPECIAL_SPOTANIM = 1212` at height 0 from the
  swing: 9 of 9 specials observed in one recording.

## Godsword ornaments

The four ornate godswords swing their own special clip, `AnimationID.{SGS,ZGS,BGS,AGS}_SPECIAL_ORNATE_PLAYER`
([/w/Saradomin_godsword_(or)](https://oldschool.runescape.wiki/w/Saradomin_godsword_(or)) § Changes,
24 August 2017, rev 15373595), and the plain godswords' special sound. Observed in game (community
encounter recordings):

| Ornament | Ornate special clip | Area sound 3869 on the wielder's tile |
|---|---|---|
| Saradomin godsword (or) | 6 of 6, one recording | 5 of 5 clean specials |
| Zamorak godsword (or) | 4 of 4, in 4 recordings | 2 of 2 clean specials |

The Bandos and Armadyl ornaments are not observed; they rest on the wiki and gameval.

## Echo venator bow

`ItemID.VENATOR_BOW_ORNAMENT = 30434`,
[/w/Echo_venator_bow](https://oldschool.runescape.wiki/w/Echo_venator_bow) (rev 15418400). It is a
cosmetic variant of the Venator bow, accepted with the plain bow's limitations.

- **Animation.** `AnimationID.HUMAN_WEAPON_BOW_VENATOR01_SHOOT = 9858`, with the launch graphic
  `SpotanimID.ARROW_VENATOR01_LAUNCH01 = 2289`. Observed in game (community encounter
  recordings): 248 shots in 2 recordings.
- **Sound.** The page's Sound effects table lists the plain bow's three files: `Venator bow
  attack.wav` (`sotn_muspah_venator_bow_fire_07`, 6797), `Venator bow ricochet 1.wav` (6672) and
  `Venator bow ricochet 2.wav` (6735). The recordings hold no sound for them, because only other
  players used the bow.
- **Projectile.** `SpotanimID.LEAGUE_5_VENTATOR_PROJ = 3201`. The page's change log of
  22 January 2025 says the bow "now has a unique projectile animation". Observed (234 of the 252
  shots that could be attributed): start delay 31, heights 156/146, slope 255, start offset 11,
  arriving 46 + 2 × distance cycles after the swing at distances 1–6. That is the plain bow's
  captured shot with a different id. Its ricochets also fly 3201: all 114 first hops that followed
  an Echo shot, where a plain Venator's fly 2007.
- **Special attack.** None.

## Halberds

The polearm category holds only halberds ([/w/Halberd](https://oldschool.runescape.wiki/w/Halberd),
rev 15265274), so every halberd in the catalog now has it, with each item's own cache speed and reach.
Before this, every halberd but the crystal and Noxious ones attacked as if unarmed (punch, kick and
block). The crystal halberd swung the staff category's `human_stafforb_pummel` (419) on every style,
and its special did nothing, because Sweep was not simulated.

The crystal halberd (`ItemID.CRYSTAL_HALBERD = 23987`, [/w/Crystal_halberd](https://oldschool.runescape.wiki/w/Crystal_halberd),
rev 15414704) and the dragon halberd (`ItemID.DRAGON_HALBERD = 3204`,
[/w/Dragon_halberd](https://oldschool.runescape.wiki/w/Dragon_halberd), rev 15395372) are accepted
with limitations. So are the new crystal halberd (`CRYSTAL_HALBERD_2500 = 24125`) and the Dragon
halberd (cr) (`28049`, a cosmetic variant of the dragon halberd). Their cache stats match the wiki
infoboxes. The other halberds work, but nobody has checked them.

- **Poses and block.** The staff poses, `HUMAN_HALBERD*` 1205–1210 with ready 813, and the block
  `HUMAN_SPEAR_BLOCK = 430`. Observed in game (community encounter recordings): 22 crystal halberd
  and 254 Noxious halberd pose sets, and 430 on 7 crystal and 9 Noxious halberd blocks.
- **Swings.** Swipe plays `HUMAN_SCYTHE_SWEEP = 440`, and Jab and Fend play `HUMAN_SPEAR_SPIKE = 428`.
  Those are the Noxious halberd's captured styles; the dragon halberd's generated set also has 440.
  The crystal halberd's Swipe is observed as 440, by the recording's own player on Swipe and by
  another player. Its Jab and Fend are not observed.
- **Swing sounds.** These are assumed to be the Noxious halberd's captured pair: `staff_stab` (2562)
  on Jab and Fend, and `scythe_slash` (2524) on Swipe. Neither halberd's wiki page has a Sound
  effects table. The one crystal halberd Swipe of the recording's own player carries 2524, but the
  cycle is shared with another player's swing, so it is not attributed.
- **Sweep.** 30% energy, a slash defence roll, and the max hit raised by 10% on every hit.
  - Against an NPC larger than 1x1, it hits that target twice, the second hit with 25% less
    accuracy, and nothing else (/w/Special_attacks, rev 15410960).
  - Against a 1x1 target in multi-combat, it also hits up to 9 more NPCs in "a 3x1 area centred on
    the main target".
  - The swing is `DRAGON_HALBERD_SPECIAL_ATTACK = 1203` with `halberd_swipe` (2533).
  - Observed in game (community encounter recordings), on all 10 of the recording's own player's
    crystal halberd specials, on NPCs of size 4 to 6:
    - the special energy drops by 30%;
    - 1203 plays, with 2533 on the 6 specials no other player's sound could have made;
    - the two hits land together, the tick after the swing;
    - a white sweep graphic, `DRAGON_HALBERD_SPECIAL_<DIR>_WHITE` (1232–1235), sits on the tile in
      front of the player at the swing's own cycle, at the height of a scythe's sweep on the same
      tiles: south 1232, north 1233 and east 1234 are seen, west (1235) is not.
  - The dragon halberd's sweep is not observed. It takes the red set (478, 506, 1172, 1231) that the
    gameval names give it.
- **Readings the wiki leaves open (simulator policy).**
  - The 3x1 area is the target's tile and its two neighbours across the line of attack.
  - A target that is not straight ahead of the player sweeps no one else.
  - Each other NPC rolls its own accuracy and damage against its own defences. One that is itself
    larger than 1x1 is hit twice, because /w/Special_attacks says "For monsters that occupy two or
    more tiles, the halberd will hit twice".
  - No special on a 1x1 target is observed.
- **Limitations shown on the item card.**
  - Crystal halberd: Jab and Fend not observed; swing sounds assumed from the Noxious halberd; the
    Sweep around a 1x1 target approximated; charges not tracked.
  - New crystal halberd: the same, and it is assumed to match the crystal halberd.
  - Dragon halberd and the (cr): attacks not captured; the Sweep around a 1x1 target approximated;
    the sweep graphic color assumed.

## Scythe cleave

The [Theatre of Blood release notes](https://oldschool.runescape.wiki/w/Update:The_Theatre_of_Blood)
describe a 1×3 arc in front of the player and up to three hits per swing, distributed across up to
three NPCs. The three hits roll accuracy independently and have damage caps of 100%, 50% and 25%
of the ordinary maximum. An isolated target takes one hit per tile of width up to three.
[Scythe of Vitur passive](https://oldschool.runescape.wiki/w/Scythe_of_Vitur#Passive_effect)

The two swings below target Sol from the same relative tile. The marked footprints in
[the Reinforcements clip](https://youtu.be/wEYRyxlXLWY?t=29) are rotated so the swing faces east,
with Sol's 5×5 southwest tile at `(0, 0)` and the player at `(-1, 0)`.

| Video time | 2×2 swarm southwest tile | Sol hitsplats | Swarm hitsplats |
|---|---|---|---|
| 31.67s | `(2, 0)` | 6, 2, 0 | None |
| 34.67s | `(1, 1)` | 4 | 1, 0 |

Both swarm positions overlap Sol. Only the closer swarm is hit, and it uses two of the three
hits. The [Sol fixture](../../src/encounters/solHeredit/__tests__/fixtures/solScytheCleaveCapture.ts)
pins the two positions and the distribution of hits.

Six swings in a Fortis Colosseum wave 4 capture show the one-hit cleave on each flanking NPC while the
player attacks a 1×1 serpent shaman. Offsets are from the player's true tile to the NPCs' southwest
tiles. The 3×3 manticore and 2×2 jaguar each occupy one tile of the front row.
[Colosseum fixture](../../src/core/combat/player/__tests__/fixtures/scytheCleaveColosseumCapture.ts)

| Swing ticks | Shaman offset | Secondary offset | Scythe splats per swing |
|---|---|---|---|
| 365, 370, 375 | `(1, 0)` | Manticore `(1, 1)` | One per NPC |
| 464, 469, 474 | `(0, -1)` | Jaguar `(-2, -2)` | One per NPC |

In a second Colosseum capture, all 16 swings on a 3×3 primary used the full three-hit budget
on that primary even with a second 3×3 NPC in the swing's front row. The targets occupy distinct
tiles. The [Colosseum fixture](../../src/core/combat/player/__tests__/fixtures/scytheCleaveColosseumCapture.ts)
records both footprints and the swing ticks.

| Swing ticks | Primary offset | Secondary offset | Scythe splats per swing |
|---|---|---|---|
| 364, 369, 374 | Javelin `(-2, 1)` | Javelin `(1, 1)` | Three on the primary |
| 1224 through 1259, every 5 | Minotaur `(1, 0)` | Manticore `(1, -3)` | Three on the primary |
| 1370 through 1390, every 5 | Javelin `(1, 0)` | Manticore `(1, -3)` | Three on the primary |

The greater ghost launched at the manticore at t371 and the jaguar at t469, while the shaman was
still alive and selected. The t371 manticore splats include the ghost's hit. In the second capture
the ghost went from shaman (t252) to jaguar (t258) after the t254 swing produced a zero on the
jaguar at t255. There was no other Scythe swing before t259. Which attacks can switch a thrall's
target and how it chooses among multiple secondaries remain open.

In multicombat the sim takes the tile one step toward the primary and the two tiles to its sides
across the swing. It also considers tiles one step farther forward when the primary occupies that
tile, matching the closer swarm. For a swing with only front-row candidates, the primary takes
its normal size-based hits and each secondary in world order can use one remaining slot. For a
swing with a candidate reached only through the second-row overlap, reserve one hit for the
primary and allocate the other hits to front-row NPCs first, then to overlap targets by size.
Unused slots return to the primary up to its width. The primary gets the largest damage caps.
The overlap reach, overlap allocation and ordering among eligible NPCs remain models. The mixed
size-two primary case has no capture. Single-combat swings use the isolated target's size.
[Multicombat areas](https://oldschool.runescape.wiki/w/Multicombat_areas#Area-of-effect_attacks)
