# Melee special attack hit delays

A melee hit lands one tick after the swing. A survey of every capture found two melee special
attacks that land later: the elder maul's Pulverize, and the last two hits of the dragon claws'
Slice and Dice. Every other melee attack the recording player made lands on the next tick.
The facts the tests need are in
[`meleeSpecialHitDelayCapture.ts`](../../src/core/combat/player/__tests__/fixtures/meleeSpecialHitDelayCapture.ts),
and `meleeSpecialHitDelayCapture.test.ts` replays them through the attack system.

Splats are the recording player's own hitsplats (`hit id=16`, `12` or `43`) on the swing's target,
counted in ticks from the tick that plays the swing's `sequence`.

## Elder maul: Pulverize

[/w/Elder_maul](https://oldschool.runescape.wiki/w/Elder_maul) (oldid 15240979): "The special
attack animation has a 1-tick delay over a regular attack".

In the captures, all 16 clean specials (`human_elder_maul_spec`, 11124) splat two ticks after the
swing. They come from the Sol Heredit, Theatre of Blood (Hard Mode, and normal mode) and Yama
captures. All 4 ordinary swings (7516) splat one tick after the swing. Six further specials also
splat at +2, but the recording player's thrall attacked the tick before, so they are left out.

The simulator sets `hitDelayTicks: 2` on the special
([`registry.ts`](../../src/core/combat/player/specialAttacks/registry.ts)). The 35% Defence drain is a
post-hit effect, so it lands with the delayed hitsplat.

## Dragon claws: Slice and Dice

[/w/Hit_delay](https://oldschool.runescape.wiki/w/Hit_delay) (oldid 15406093): "with few exceptions
such as the dragon claws special attack".

In the captures, 34 of the 35 specials (`human_dragon_claws_spec`, 7514) land two splats one tick
after the swing and two more a tick later. The other special killed its target with its first two
splats (`tob-hmt-5-packet-data-1(no-maiden).txt`, tick 5911).

The captured splats also fix the order the hits land in. The wiki lists the splats of a special
whose first attempt missed as 0, X, X/2, X/2+1. In the captures:

| First attempt to land | Splats at +1 | Splats at +2 | Clean specials |
|---|---|---|---|
| First | X, X/2 | X/4, X/4+1 | 20 |
| Second | X, X/2 | X/2+1, 0 | 6, plus 1 with a thrall splat beside it |
| Third | | | none |
| Fourth | X, 0 | 0, 0 | 1 (`tob-hmt-5-packet-data-1(no-maiden).txt`, tick 7170) |

A clean special has exactly two splats on each tick; the fixture lists why the other eight are left
out.

A branch's missed splats land last, after the hits that landed. The simulator lists each branch's
shares in that order and lands the third and fourth a tick after the first two
([`playerAttackProfileSelection.ts`](../../src/core/combat/player/playerAttackProfileSelection.ts)).
Each branch's damage is unchanged.

## Open questions

- **The third attempt landing first** (X, X+1 after two misses) is in no capture. It is modeled as
  X, X+1, then 0, 0, by the order the other branches show.
- **The all-miss outcomes** (1-1-0-0, 0-0-1-1, 1-0-1-0, 0-1-0-1, 0-0-0-0) keep the wiki's order.
  No capture shows one.
- **Burning claws.** The one captured Burning barrage
  (`burning-claws-special-attack-packet-data.txt`, tick 1006) lands its first two splats one tick
  after the swing, and they kill the target, so the third splat's tick is unknown. All three land on
  the next tick in the simulator.
