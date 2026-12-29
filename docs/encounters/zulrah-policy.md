# Zulrah — simulator policy

Decisions the simulator takes where the [facts spec](./zulrah-facts-spec.md) runs out. Each is
registered, with what would settle it, in the [open questions](./zulrah-open-questions.md).

## Rules

- A wiki word without a number ("several seconds") becomes one named
  constant, labeled POLICY beside the code.
- A cache id is used only for what its gameval name describes.
- Timing is composed from fixed per-turn and per-transition durations, never fitted to an overall
  fight length.

## Values

| Area | Decision |
|---|---|
| Actor | One NPC for the whole fight. Between forms it is `hidden` and untargetable, then transforms at its next spot, keeping HP and hits in flight (recoil due from the sink is held, below) |
| Clicking it | Approved by the project owner from play. Whenever Zulrah is drawn it can be clicked, and its menu offers Attack, while it rises or resurfaces and while it sinks too; only underwater, and before the opening rise, is it out of the cursor's reach. An attack handled before it is attackable, 4 ticks after it surfaces (E+4), or after its sink tick S, does nothing: the click is dropped, not saved for later, and the player neither walks to it nor retries; like any NPC click, it replaces a walk under way, so a walking player stops. A fresh click handled on E+4 or later attacks. An attack under way when it sinks stops on S+1 and does not resume on the next form. Its health bar may show while it is locked, as a Zuk healer's does. The shared attack lock (`NpcActor.attackBlockedUntilTick`); the evidence is in the open questions, Timing |
| Recoil | A Ring of recoil or charged Ring of suffering reflects floor(d/10)+1 of a damaging hit onto the NPC that dealt it, a tail slam included, ordinarily on the next tick (capture), at most the NPC's remaining HP, and nothing onto an NPC dead by then. Shared combat code (`core/combat/recoil.ts`, `CombatSystem.queueRecoil`), so every encounter's NPC attacks recoil; environmental damage recoils only where it names a recoil target (`EnvironmentalDamage.recoilTargetId`), which here is the tail. Recoil due on Zulrah from its sink tick S on is held to E+3, the next form's first turn, with its damage (capture, 2 of 2, both from a hit on S; one due on S itself, from a hit on S−1, is held too: open questions, Timing). A Ring of recoil's charges are not tracked, so it never breaks (simulator policy). Echo boots recoil 1 onto an NPC with a tile in the 3x3 square around the player ([/w/Echo_boots](https://oldschool.runescape.wiki/w/Echo_boots)). Simulator policy, as the page does not say: it lands on the ring's timing, dive hold included, the square is checked as the hit lands, a ring and the boots both reflect as separate hits, and the boots' charges and toggle are not tracked |
| Opening | Rises on the fight's first tick (reported from play), at the middle spot facing south; attackable 4 ticks later and first barrage 11 ticks after the rise (capture) |
| Line of sight | A due ranged or magic attack (jad included) waits while Zulrah cannot see the player, retrying every tick, and goes off on the first tick it can; its 3-tick clock restarts there (capture). The check is the engine's NPC reach (`canNpcAttack`), a ray from the player's start-of-tick tile to the nearest tile of Zulrah's footprint. Barrages and snakeling orbs need no sight; the tail keeps its safe tiles |
| Line-of-sight give-up | Approved by the project owner, unverified. If the due attack is blocked on 8 consecutive ticks (`ZULRAH_LOS_GIVE_UP_TICKS`), t to t+7, Zulrah drops the phase's remaining attacks on t+7, and its next turn, the phase's first `after` special, or else its dive, comes on t+8. It reproduces Z2's green east phase (blocked from t3137, dive t3145). The six captured waits, blocked tick to next turn, were 5, 6, 7, 8, 10 and 10 ticks, probably random (facts spec, Line of sight) |
| Turns | Every attack, tail stare, cloud barrage and snakeling orb takes 3 ticks; each phase has its listed turns. A phase dives once its last turn's projectile has landed and its 3-tick turn is over (capture) |
| Form change | Dive 2 (SINKFAST), underwater 2, emerge 2 (EMERGEFAST), 3 ticks before the first turn |
| Facing | Faces (28,62) on surfacing, which from the middle spot is south, the opening rise's spawn angle (capture); the player on an attack turn; the locked tile during a tail stare; the first cloud's center while spitting venom, and the orb's tile while spitting a snakeling orb |
| Tail | Slam 6 ticks after a TAIL_LEFT stare starts and 5 after a TAIL_RIGHT; next stare 2 ticks after a slam; dive 3 ticks after the last slam (capture); 3x3; the stun blocks moving and attacking from the hit tick through 6 ticks after it (capture, without a knockback), spotanim 245 on the player; TAIL_LEFT if the player's start-of-tick tile is west of Zulrah's center column, TAIL_RIGHT if east (INFERENCE, 14 of 18 captured stares), TAIL_LEFT in the column itself (POLICY); no hit or stun on five tiles by each pillar (23,64 24,64 24,63 24,62 25,62 and 33,64 32,64 32,63 32,62 31,62) while at the middle spot (captured for 32,62; the wiki's melee safespot for 33,64 and its mirror 23,64; reported from play for the rest) |
| Clouds | 2 orbs per barrage landing 3 and 4 ticks later, each cloud 30 ticks (capture); 1–5 typeless a tick |
| Cloud sites (FOR DISCUSSION) | 9 sites around the island's U (capture). A captured phase repeats its captured sequence barrage by barrage; the opening and each rotation's last phase use the 4-barrage fill; every other barrage picks one of the 15 pairs of sites at most two steps apart on the U at random, each equally likely, either orb first, from the encounter's seeded cloud stream; every captured pair was within two steps. The counts are in the [facts spec](./zulrah-facts-spec.md#measured-in-the-captures) (Cloud sites). The player's position plays no part. The fill never uses (32,69), so the arm tips (24,70) and (32,70) stay clear; ordinary barrages have no tip rule. Which phases are captured, inferred or fallback: open questions, Clouds |
| Snakelings | Orb lands 4 ticks later (capture); 50/50 style; first attack 3 ticks after landing; magic range 7; 25% venom per attack; one left alone dies off 51 ticks after it appears, the most common of the captured 50–53, by the engine's scripted death, as a kill without a hit (capture) |
| Snakeling sites (FOR DISCUSSION) | Every orb lands on one of the 9 cloud sites' centers (capture), with no walkability check, since captured orbs landed on (33,70), off the walkable island ([facts spec](./zulrah-facts-spec.md#measured-in-the-captures), Snakeling orb). A captured phase repeats its captured orb sequence; every other orb picks a site the phase has not used yet at random, from the encounter's seeded snakeling stream. The player's position plays no part. Which phases are captured: open questions, Snakelings |
| Dive-tick landings | A cloud or snakeling whose orb lands on the dive tick appears on the next form's first turn (capture) |
| Attacks toggle | With Zulrah Attacks off the fight keeps its timing exactly: every turn is taken, an attack turn still waits for sight and gives up as above, and its style and rolls are still drawn from the encounter's seeded stream, as are a snakeling's, so turning attacks back on mid-fight continues with the rolls a run with attacks on throughout would make. The rotation, cloud-site and snakeling-site draws have streams of their own either way. Only the attacks, their damage, venom and visuals, and the tail's slam damage, stun and animation, are dropped |
| Blue | Magic two-thirds of the time, drawn per attack (capture rate: [facts spec](./zulrah-facts-spec.md#measured-in-the-captures), Blue's style) |
| Rotations | Equally likely |
| Venom immunity | One shared poison/venom immunity timer, set to each anti-venom's venom duration (45 s, 216 s, 378 s) |
| Projectiles | 1044 ranged, 1045 cloud orbs, 1046 magic, 1047 snakeling orb; attacks fly 40→90 cycles at any distance (capture) |
| Arena | Map squares 35_47 and 35_48: the engine accepts any tile inside the arena bounds (`isInTileSpace`), and terrain heights are composed across both squares |
| Arena before the cache bake | The island's own 69 walkable tiles (`zulrahIslandTiles`, the pinned cache's bake tile for tile), without collision (no pillar line of sight) until the bake replaces it, as Sol Heredit serves its own arena; never the global default, which the cache sets to Yama's arena |
| Practice entries | Simulator policy, below |
| Loadouts | The wiki's five inventory setups slot for slot, plus Ranged Only with a Twisted bow; substitutions are in the open questions |

## Practice entries

Simulator policy, not the game's. An attempt can start at the Opening, Melee or Jad (`Start at`), and
Practice's phase chips of the same names jump there mid-fight. All three are at full HP.

- Melee is the rotation's first red phase and Jad its Jad phase. The rotation is the `Rotation` setting,
  or one draw from the fight's own rotation stream as Zulrah comes up; the Opening leaves it open and
  draws nothing.
- Zulrah comes straight up in the form, at its spot, with no dive: at the end of the run's first tick for
  a start, of the next tick for a chip. The Opening keeps its own rise and pause (above). Melee and Jad
  take the ordinary emerge, attackable on E+4 and the first turn on E+3.
- Melee opens on the first stare: the specials the wiki lists before rotation 3's red phase are skipped.
  The phase's later specials, and every phase after it, are the fight's own.
- A chip works from any stage of a live fight and does nothing once Zulrah is defeated. The old fight ends
  as it is picked: the clouds, the snakelings and their orbs, the tail and its stun, every hit to or from
  Zulrah or a snakeling (held recoil included), what the player had done to Zulrah (burn, poison, drained
  stats) and the player's attack on it. Until it comes up Zulrah is underwater, as before a run's first
  tick: not drawn, no health bar, out of reach. Projectiles still in the air are no longer drawn.
  The stun's graphic on the player, if one is playing, runs to its end.
- The player keeps their tile, Hitpoints, venom and supplies. The random streams and the snakeling count
  run on, so a chip never replays the fight's earlier rolls.
- A chip picked before the first tick replaces that attempt's start phase, even if `Start at` is changed
  after it. A restart uses the setup.
