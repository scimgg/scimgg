/**
 * Facts extracted from private gameplay captures (the `capture` of each record): the recording
 * player's melee attacks whose hitsplats land later than the tick after the swing, and the ordinary
 * attack of one of those weapons. A splat is the recording player's own (`hit id=16`, `12` or `43`)
 * on the swing's target, and `splats` lists them as `[ticks after the swing, value]`, in packet
 * order.
 *
 * - {@link ELDER_MAUL_CAPTURED_SWINGS}: every elder maul Pulverize (sequence 11124) and ordinary
 *   swing (7516) with a single splat. A splat the recording player's thrall could have made (the
 *   thrall attacked the tick before) is left out. That drops six specials, whose only splat is such
 *   (all six at +2), and three thrall splats of 1 to 3 beside the specials at
 *   yama-normal-contract-long-p3 1726 and 1733.
 * - {@link SLICE_AND_DICE_CAPTURED_SPECIALS}: every dragon claws Slice and Dice (sequence 7514) with
 *   exactly two splats on each of the two ticks after the swing: 27 of the 35 captured. Of the rest,
 *   six carry an extra thrall splat of at most 3 on one of those ticks. One killed its target with
 *   the first two splats (tob-hmt-5-packet-data-1 5911), and one killed it with the last, which is
 *   cut to the target's remaining hitpoints (colosseum-no-sol 1473).
 */
export interface CapturedMeleeSwing {
  readonly capture: string;
  /** The tick the swing's `sequence` plays. */
  readonly tick: number;
  readonly sequence: number;
  readonly splats: readonly (readonly [number, number])[];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const ELDER_MAUL_CAPTURED_SWINGS: readonly CapturedMeleeSwing[] = [
  {"capture":"colosseum-sol-heredit-packet-data.txt","tick":4000,"sequence":11124,"splats":[[2,9]]},
  {"capture":"colosseum-sol-heredit-solar-flare-doom-volatility-packet-data.txt","tick":8278,"sequence":11124,"splats":[[2,57]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":6293,"sequence":11124,"splats":[[2,30]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":6444,"sequence":11124,"splats":[[2,56]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":8486,"sequence":11124,"splats":[[2,13]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":8644,"sequence":11124,"splats":[[2,22]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":10607,"sequence":11124,"splats":[[2,45]]},
  {"capture":"tob-normal-mage-packet-data-1.txt","tick":1880,"sequence":11124,"splats":[[2,2]]},
  {"capture":"weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt","tick":383,"sequence":7516,"splats":[[1,43]]},
  {"capture":"weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt","tick":389,"sequence":7516,"splats":[[1,7]]},
  {"capture":"weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt","tick":401,"sequence":7516,"splats":[[1,23]]},
  {"capture":"weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt","tick":407,"sequence":7516,"splats":[[1,1]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-2.txt","tick":18388,"sequence":11124,"splats":[[2,10]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-2.txt","tick":18394,"sequence":11124,"splats":[[2,33]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-2.txt","tick":18652,"sequence":11124,"splats":[[2,5]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-2.txt","tick":18658,"sequence":11124,"splats":[[2,0]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-p3-void-flare-explosions.txt","tick":5988,"sequence":11124,"splats":[[2,0]]},
  {"capture":"yama-contract-of-glyphic-attenuation-packet-data-p3-void-flare-explosions.txt","tick":5994,"sequence":11124,"splats":[[2,57]]},
  {"capture":"yama-normal-contract-long-p3-packet-data.txt","tick":1726,"sequence":11124,"splats":[[2,0]]},
  {"capture":"yama-normal-contract-long-p3-packet-data.txt","tick":1733,"sequence":11124,"splats":[[2,13]]},
];

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const SLICE_AND_DICE_CAPTURED_SPECIALS: readonly CapturedMeleeSwing[] = [
  {"capture":"colosseum-no-sol-packet-data.txt","tick":1601,"sequence":7514,"splats":[[1,33],[1,16],[2,8],[2,9]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":1697,"sequence":7514,"splats":[[1,24],[1,12],[2,6],[2,7]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":2465,"sequence":7514,"splats":[[1,21],[1,10],[2,11],[2,0]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":2575,"sequence":7514,"splats":[[1,29],[1,14],[2,7],[2,8]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":3334,"sequence":7514,"splats":[[1,25],[1,12],[2,6],[2,7]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":3403,"sequence":7514,"splats":[[1,34],[1,17],[2,18],[2,0]]},
  {"capture":"colosseum-no-sol-packet-data.txt","tick":3503,"sequence":7514,"splats":[[1,41],[1,20],[2,10],[2,11]]},
  {"capture":"colosseum-sol-heredit-packet-data.txt","tick":4192,"sequence":7514,"splats":[[1,26],[1,13],[2,6],[2,7]]},
  {"capture":"colosseum-sol-heredit-solar-flare-doom-volatility-packet-data.txt","tick":8506,"sequence":7514,"splats":[[1,28],[1,14],[2,7],[2,8]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":5757,"sequence":7514,"splats":[[1,38],[1,19],[2,9],[2,10]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":5997,"sequence":7514,"splats":[[1,32],[1,16],[2,8],[2,9]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":6165,"sequence":7514,"splats":[[1,33],[1,16],[2,8],[2,9]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":6723,"sequence":7514,"splats":[[1,33],[1,16],[2,8],[2,9]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":7170,"sequence":7514,"splats":[[1,54],[1,0],[2,0],[2,0]]},
  {"capture":"tob-hmt-5-packet-data-1(no-maiden).txt","tick":7288,"sequence":7514,"splats":[[1,36],[1,18],[2,9],[2,10]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":7971,"sequence":7514,"splats":[[1,48],[1,24],[2,12],[2,13]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":8375,"sequence":7514,"splats":[[1,34],[1,17],[2,8],[2,9]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":8905,"sequence":7514,"splats":[[1,31],[1,15],[2,7],[2,8]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":9302,"sequence":7514,"splats":[[1,27],[1,13],[2,14],[2,0]]},
  {"capture":"tob-hmt-5-packet-data-2.txt","tick":9433,"sequence":7514,"splats":[[1,42],[1,21],[2,10],[2,11]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":10085,"sequence":7514,"splats":[[1,29],[1,14],[2,15],[2,0]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":10479,"sequence":7514,"splats":[[1,41],[1,20],[2,10],[2,11]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":11020,"sequence":7514,"splats":[[1,40],[1,20],[2,10],[2,11]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":11543,"sequence":7514,"splats":[[1,30],[1,15],[2,7],[2,8]]},
  {"capture":"tob-hmt-5-packet-data-3.txt","tick":11603,"sequence":7514,"splats":[[1,37],[1,18],[2,19],[2,0]]},
  {"capture":"tob-normal-mage-packet-data-1.txt","tick":2520,"sequence":7514,"splats":[[1,24],[1,12],[2,13],[2,0]]},
  {"capture":"tob-normal-mage-packet-data-1.txt","tick":2766,"sequence":7514,"splats":[[1,30],[1,15],[2,7],[2,8]]},
];
