import type { Coordinate } from '../../../../types/simulation';

// Facts extracted from the RSProx captures `sub-820` (raid scale 54, four players in the Olm room), `sub-843`,
// `sub-3282` and `sub-3285` (solo raids at raid scale 1): every Crystal Bomb and Targeted Falling Crystals
// cast in them. Tiles are local to region 12889 (`x - 3200`, `y - 5696` of the capture's instance
// coordinates). Offsets are ticks after the cast.
//
// `idle` is the tick, after the cast, of the head's return to its idle seq: 3 in Olm's later delayed-action
// timing (the one the simulator keeps, great-olm-policy.md), 2 in the other; `null` when none followed
// (`sub-820@7670`'s head fell at + 2, its last claw having died the tick before the cast; `sub-843`'s Olm
// died the tick after). `empowered` marks a cast with the P3/Head
// Phase attack seqs (`7371`/`7373`). These worlds scale damage down, so no damage figure is taken from them.

export interface OlmCrystalBombCapture {
  readonly capture: string;
  readonly tick: number;
  readonly idle: 2 | 3 | null;
  readonly empowered: boolean;
  /**
   * Each bomb: the mouth tile it is lobbed from (the `1357` source), its tile, its flight, and the
   * offsets its LOC `29766` appears and its `40` plays. `null` only in `sub-843`, where the kill, not the
   * capture, ended: the head died the tick after the cast (`7348`), one bomb's LOC still appeared at + 2
   * and was removed at + 10 with no `40`, the other bomb never showed, and the capture runs on for over
   * 200 more ticks.
   */
  readonly bombs: readonly {
    readonly mouth: Coordinate;
    readonly target: Coordinate;
    readonly endDelayCycles: number;
    readonly landOffset: number | null;
    readonly detonateOffset: number | null;
  }[];
}

export interface OlmTargetedCrystalsCapture {
  readonly capture: string;
  readonly tick: number;
  readonly idle: 2 | 3 | null;
  /** Where the cast's sound `324` plays from: the head's mouth tile. */
  readonly mouth: Coordinate;
  /** Every `1352` drop of the cast. */
  readonly dropOffsets: readonly number[];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_CRYSTAL_BOMB_CASTS: readonly OlmCrystalBombCapture[] = [
  {"capture":"sub-820","tick":5342,"idle":3,"empowered":false,"bombs":[{"mouth":[38,42],"target":[33,35],"endDelayCycles":116,"landOffset":4,"detonateOffset":11},{"mouth":[38,42],"target":[28,38],"endDelayCycles":146,"landOffset":5,"detonateOffset":11},{"mouth":[38,42],"target":[36,41],"endDelayCycles":66,"landOffset":3,"detonateOffset":11},{"mouth":[38,42],"target":[35,42],"endDelayCycles":76,"landOffset":3,"detonateOffset":11}]},
  {"capture":"sub-820","tick":5390,"idle":2,"empowered":false,"bombs":[{"mouth":[38,44],"target":[28,40],"endDelayCycles":146,"landOffset":4,"detonateOffset":10},{"mouth":[38,44],"target":[28,43],"endDelayCycles":146,"landOffset":4,"detonateOffset":10},{"mouth":[38,44],"target":[31,45],"endDelayCycles":116,"landOffset":3,"detonateOffset":10},{"mouth":[38,44],"target":[36,48],"endDelayCycles":86,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-820","tick":5486,"idle":2,"empowered":false,"bombs":[{"mouth":[38,44],"target":[33,41],"endDelayCycles":96,"landOffset":3,"detonateOffset":10},{"mouth":[38,44],"target":[28,42],"endDelayCycles":146,"landOffset":4,"detonateOffset":10},{"mouth":[38,44],"target":[36,44],"endDelayCycles":66,"landOffset":2,"detonateOffset":10},{"mouth":[38,44],"target":[37,47],"endDelayCycles":76,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-820","tick":5614,"idle":3,"empowered":false,"bombs":[{"mouth":[38,42],"target":[32,36],"endDelayCycles":106,"landOffset":4,"detonateOffset":11},{"mouth":[38,42],"target":[37,38],"endDelayCycles":86,"landOffset":3,"detonateOffset":11},{"mouth":[38,42],"target":[31,40],"endDelayCycles":116,"landOffset":4,"detonateOffset":11},{"mouth":[38,42],"target":[30,44],"endDelayCycles":126,"landOffset":5,"detonateOffset":11}]},
  {"capture":"sub-820","tick":5686,"idle":3,"empowered":false,"bombs":[{"mouth":[38,42],"target":[30,35],"endDelayCycles":126,"landOffset":5,"detonateOffset":11},{"mouth":[38,42],"target":[30,38],"endDelayCycles":126,"landOffset":5,"detonateOffset":11},{"mouth":[38,42],"target":[30,40],"endDelayCycles":126,"landOffset":5,"detonateOffset":11},{"mouth":[38,42],"target":[32,44],"endDelayCycles":106,"landOffset":4,"detonateOffset":11}]},
  {"capture":"sub-820","tick":7422,"idle":3,"empowered":false,"bombs":[{"mouth":[38,44],"target":[31,41],"endDelayCycles":116,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[35,43],"endDelayCycles":76,"landOffset":3,"detonateOffset":11},{"mouth":[38,44],"target":[33,45],"endDelayCycles":96,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[29,49],"endDelayCycles":136,"landOffset":5,"detonateOffset":11}]},
  {"capture":"sub-820","tick":7478,"idle":3,"empowered":false,"bombs":[{"mouth":[38,42],"target":[29,37],"endDelayCycles":136,"landOffset":5,"detonateOffset":11},{"mouth":[38,42],"target":[34,39],"endDelayCycles":86,"landOffset":3,"detonateOffset":11},{"mouth":[38,42],"target":[36,41],"endDelayCycles":66,"landOffset":3,"detonateOffset":11},{"mouth":[38,42],"target":[31,43],"endDelayCycles":116,"landOffset":4,"detonateOffset":11}]},
  {"capture":"sub-820","tick":7566,"idle":2,"empowered":false,"bombs":[{"mouth":[38,42],"target":[29,37],"endDelayCycles":136,"landOffset":4,"detonateOffset":10},{"mouth":[38,42],"target":[29,39],"endDelayCycles":136,"landOffset":4,"detonateOffset":10},{"mouth":[38,42],"target":[35,41],"endDelayCycles":76,"landOffset":2,"detonateOffset":10},{"mouth":[38,42],"target":[33,42],"endDelayCycles":96,"landOffset":3,"detonateOffset":10}]},
  {"capture":"sub-820","tick":7638,"idle":2,"empowered":false,"bombs":[{"mouth":[38,42],"target":[31,36],"endDelayCycles":116,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[36,37],"endDelayCycles":96,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[35,40],"endDelayCycles":76,"landOffset":2,"detonateOffset":10},{"mouth":[38,42],"target":[36,43],"endDelayCycles":66,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-820","tick":8284,"idle":3,"empowered":false,"bombs":[{"mouth":[38,44],"target":[37,40],"endDelayCycles":86,"landOffset":3,"detonateOffset":11},{"mouth":[38,44],"target":[31,42],"endDelayCycles":116,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[32,46],"endDelayCycles":106,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[29,48],"endDelayCycles":136,"landOffset":5,"detonateOffset":11}]},
  {"capture":"sub-820","tick":8340,"idle":3,"empowered":false,"bombs":[{"mouth":[38,44],"target":[29,41],"endDelayCycles":136,"landOffset":5,"detonateOffset":11},{"mouth":[38,44],"target":[32,44],"endDelayCycles":106,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[32,46],"endDelayCycles":106,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[34,47],"endDelayCycles":86,"landOffset":3,"detonateOffset":11}]},
  {"capture":"sub-820","tick":8404,"idle":3,"empowered":false,"bombs":[{"mouth":[38,44],"target":[34,40],"endDelayCycles":86,"landOffset":3,"detonateOffset":11},{"mouth":[38,44],"target":[34,42],"endDelayCycles":86,"landOffset":3,"detonateOffset":11},{"mouth":[38,44],"target":[31,47],"endDelayCycles":116,"landOffset":4,"detonateOffset":11},{"mouth":[38,44],"target":[34,47],"endDelayCycles":86,"landOffset":3,"detonateOffset":11}]},
  {"capture":"sub-820","tick":8468,"idle":2,"empowered":false,"bombs":[{"mouth":[38,42],"target":[32,36],"endDelayCycles":106,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[32,39],"endDelayCycles":106,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[34,40],"endDelayCycles":86,"landOffset":2,"detonateOffset":10},{"mouth":[38,42],"target":[35,43],"endDelayCycles":76,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-820","tick":8532,"idle":2,"empowered":false,"bombs":[{"mouth":[38,42],"target":[36,36],"endDelayCycles":106,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[33,38],"endDelayCycles":96,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[33,40],"endDelayCycles":96,"landOffset":3,"detonateOffset":10},{"mouth":[38,42],"target":[35,42],"endDelayCycles":76,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-820","tick":8814,"idle":2,"empowered":true,"bombs":[{"mouth":[27,44],"target":[28,41],"endDelayCycles":76,"landOffset":2,"detonateOffset":10},{"mouth":[27,44],"target":[30,41],"endDelayCycles":76,"landOffset":2,"detonateOffset":10},{"mouth":[27,44],"target":[33,43],"endDelayCycles":106,"landOffset":3,"detonateOffset":10},{"mouth":[27,44],"target":[32,47],"endDelayCycles":96,"landOffset":3,"detonateOffset":10},{"mouth":[27,44],"target":[37,47],"endDelayCycles":146,"landOffset":4,"detonateOffset":10}]},
  {"capture":"sub-820","tick":9062,"idle":3,"empowered":true,"bombs":[{"mouth":[27,44],"target":[28,39],"endDelayCycles":96,"landOffset":4,"detonateOffset":11},{"mouth":[27,44],"target":[33,41],"endDelayCycles":106,"landOffset":4,"detonateOffset":11},{"mouth":[27,44],"target":[36,44],"endDelayCycles":136,"landOffset":5,"detonateOffset":11},{"mouth":[27,44],"target":[37,45],"endDelayCycles":146,"landOffset":5,"detonateOffset":11},{"mouth":[27,44],"target":[34,49],"endDelayCycles":116,"landOffset":4,"detonateOffset":11}]},
  {"capture":"sub-820","tick":9198,"idle":3,"empowered":true,"bombs":[{"mouth":[27,44],"target":[36,40],"endDelayCycles":136,"landOffset":5,"detonateOffset":11},{"mouth":[27,44],"target":[29,43],"endDelayCycles":66,"landOffset":3,"detonateOffset":11},{"mouth":[27,44],"target":[30,45],"endDelayCycles":76,"landOffset":3,"detonateOffset":11},{"mouth":[27,44],"target":[37,46],"endDelayCycles":146,"landOffset":5,"detonateOffset":11},{"mouth":[27,44],"target":[31,49],"endDelayCycles":96,"landOffset":4,"detonateOffset":11}]},
  {"capture":"sub-820","tick":9326,"idle":2,"empowered":true,"bombs":[{"mouth":[27,42],"target":[29,35],"endDelayCycles":116,"landOffset":3,"detonateOffset":10},{"mouth":[27,42],"target":[34,38],"endDelayCycles":116,"landOffset":3,"detonateOffset":10},{"mouth":[27,42],"target":[35,40],"endDelayCycles":126,"landOffset":4,"detonateOffset":10},{"mouth":[27,42],"target":[35,42],"endDelayCycles":126,"landOffset":4,"detonateOffset":10},{"mouth":[27,42],"target":[31,44],"endDelayCycles":86,"landOffset":2,"detonateOffset":10}]},
  {"capture":"sub-843","tick":1626,"idle":null,"empowered":true,"bombs":[{"mouth":[27,44],"target":[32,40],"endDelayCycles":96,"landOffset":null,"detonateOffset":null},{"mouth":[27,44],"target":[28,48],"endDelayCycles":86,"landOffset":2,"detonateOffset":null}]},
  {"capture":"sub-3282","tick":7144,"idle":3,"empowered":false,"bombs":[{"mouth":[38,44],"target":[34,40],"endDelayCycles":86,"landOffset":3,"detonateOffset":11}]},
  {"capture":"sub-3285","tick":16550,"idle":2,"empowered":false,"bombs":[{"mouth":[27,42],"target":[33,41],"endDelayCycles":106,"landOffset":3,"detonateOffset":10}]},
  {"capture":"sub-3285","tick":16614,"idle":2,"empowered":false,"bombs":[{"mouth":[27,42],"target":[33,37],"endDelayCycles":106,"landOffset":3,"detonateOffset":10}]},
];

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TARGETED_CRYSTALS_CASTS: readonly OlmTargetedCrystalsCapture[] = [
  {"capture":"sub-820","tick":5366,"idle":2,"mouth":[38,44],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":5462,"idle":2,"mouth":[38,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":5566,"idle":3,"mouth":[38,44],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":5654,"idle":3,"mouth":[38,42],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":5742,"idle":3,"mouth":[38,42],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":7278,"idle":2,"mouth":[38,44],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":7366,"idle":3,"mouth":[38,44],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":7454,"idle":3,"mouth":[38,44],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":7590,"idle":2,"mouth":[38,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":7670,"idle":null,"mouth":[38,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":8308,"idle":3,"mouth":[38,42],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":8428,"idle":2,"mouth":[38,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":8508,"idle":2,"mouth":[38,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":8604,"idle":3,"mouth":[38,42],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":8734,"idle":3,"mouth":[27,44],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":8886,"idle":2,"mouth":[27,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-820","tick":9254,"idle":3,"mouth":[27,42],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-820","tick":9366,"idle":2,"mouth":[27,44],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
  {"capture":"sub-3282","tick":7112,"idle":3,"mouth":[38,46],"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22]},
  {"capture":"sub-3285","tick":16574,"idle":2,"mouth":[27,42],"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21]},
];

/**
 * The red aura `246` of two RSProx casts above, whose target had another graphic sent on a pulse tick:
 * in these casts that graphic went instead of the aura (the player's own casting graphic `2125` in
 * `sub-3282`, the portal swap `1359` in `sub-3285`). Offsets are ticks after the cast; the nominal pulses
 * are 0, 2 ... 22.
 */
export const OLM_TARGETED_CRYSTAL_AURAS_DISPLACED: readonly {
  readonly capture: string;
  readonly tick: number;
  readonly auraOffsets: readonly number[];
  readonly displacedBy: { readonly spotAnimId: number; readonly offsets: readonly number[] };
}[] = [
  {
    capture: 'sub-3282',
    tick: 7112,
    auraOffsets: [0, 2, 4, 6],
    displacedBy: { spotAnimId: 2125, offsets: [8, 10, 12, 14, 16, 18, 20, 22] },
  },
  {
    capture: 'sub-3285',
    tick: 16574,
    auraOffsets: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22],
    displacedBy: { spotAnimId: 1359, offsets: [0] },
  },
];

/**
 * Observed in a live kill: a cast whose aura started on all 12 nominal pulses although another player
 * graphic, `1923` (height 96), started on the target on the same cycle as the aura at cast + 10 and + 14,
 * and was still running when the aura started at + 6 and + 20. Not every graphic displaces a pulse.
 */
export const OLM_TARGETED_CRYSTAL_AURA_ALONGSIDE = {
  otherSpotAnimId: 1923,
  auraOffsets: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22],
  startedTogether: [10, 14],
  startedWhileRunning: [6, 20],
} as const;

/**
 * Observed in live kills: every Crystal Bomb lob (392, recorded views, not deduplicated), by Chebyshev
 * distance from the mouth tile. All 392 flights were `46 + 10 * distance` cycles. For each delayed-action
 * timing: the lobs seen through to their detonation (LOC `29766` shown, then removed with `40`: 383) and the
 * tick after the cast their LOC appeared. Left out: 3 that exploded but whose LOC a scene reload cut, 5 whose
 * LOC went with no `40` as the head's death ended the fight, and 1 never shown, its cast also cut short by it.
 * The cast detonated at + 11 in the later timing and + 10 in the other, so a bomb's fuse is what is left
 * after its flight: 6 to 9 ticks. The RSProx captures above have no lob at distance 1.
 */
export interface OlmCrystalBombLiveLobs {
  readonly distance: number;
  readonly endDelayCycles: number;
  readonly lobs: number;
  readonly later: { readonly completed: number; readonly landOffset: number };
  readonly earlier: { readonly completed: number; readonly landOffset: number };
}

// biome-ignore format: one distance per line keeps the fixture reviewable
export const OLM_CRYSTAL_BOMB_LIVE_LOBS: readonly OlmCrystalBombLiveLobs[] = [
  {"distance":1,"endDelayCycles":56,"lobs":16,"later":{"completed":4,"landOffset":2},"earlier":{"completed":12,"landOffset":1}},
  {"distance":2,"endDelayCycles":66,"lobs":33,"later":{"completed":13,"landOffset":3},"earlier":{"completed":19,"landOffset":2}},
  {"distance":3,"endDelayCycles":76,"lobs":34,"later":{"completed":13,"landOffset":3},"earlier":{"completed":21,"landOffset":2}},
  {"distance":4,"endDelayCycles":86,"lobs":40,"later":{"completed":9,"landOffset":3},"earlier":{"completed":31,"landOffset":2}},
  {"distance":5,"endDelayCycles":96,"lobs":42,"later":{"completed":16,"landOffset":4},"earlier":{"completed":26,"landOffset":3}},
  {"distance":6,"endDelayCycles":106,"lobs":43,"later":{"completed":14,"landOffset":4},"earlier":{"completed":29,"landOffset":3}},
  {"distance":7,"endDelayCycles":116,"lobs":51,"later":{"completed":12,"landOffset":4},"earlier":{"completed":38,"landOffset":3}},
  {"distance":8,"endDelayCycles":126,"lobs":54,"later":{"completed":18,"landOffset":5},"earlier":{"completed":36,"landOffset":4}},
  {"distance":9,"endDelayCycles":136,"lobs":42,"later":{"completed":14,"landOffset":5},"earlier":{"completed":25,"landOffset":4}},
  {"distance":10,"endDelayCycles":146,"lobs":37,"later":{"completed":13,"landOffset":5},"earlier":{"completed":20,"landOffset":4}},
];

/**
 * Observed in live kills: Crystal Bomb detonations on the recording player, with every bomb of the cast as
 * its offset from the tile the player started the detonation tick on, the player's HP then and the hits.
 */
export interface OlmCrystalBombHit {
  readonly note: string;
  readonly hpBefore: number;
  readonly bombOffsets: readonly Coordinate[];
  readonly damage: readonly number[];
}

export const OLM_CRYSTAL_BOMB_HITS: readonly OlmCrystalBombHit[] = [
  {
    note: 'clean 45 at 1 tile (raid scale 7)',
    hpBefore: 96,
    bombOffsets: [
      [-4, 3],
      [-1, 1],
    ],
    damage: [45],
  },
  {
    note: 'lethal at 1 tile: 39 of 45',
    hpBefore: 39,
    bombOffsets: [
      [1, -1],
      [4, 5],
    ],
    damage: [39],
  },
  {
    note: 'two bombs in range, a hit from each',
    hpBefore: 66,
    bombOffsets: [
      [2, -3],
      [2, 2],
    ],
    damage: [15, 30],
  },
  {
    note: 'diagonal 3 tiles: in the square range',
    hpBefore: 60,
    bombOffsets: [
      [-3, -3],
      [-2, 4],
    ],
    damage: [15],
  },
];

/**
 * Observed in live kills: the one lone Targeted Falling Crystals hit under 10 of 74 (the rest 10 to 20) was
 * a 9 on a player at 9 HP, so it was capped by the player's HP.
 */
export const OLM_TARGETED_CRYSTAL_LETHAL_HIT = { hpBefore: 9, damage: 9 } as const;

/**
 * Observed in live kills: every Targeted Falling Crystals cast still running when the head fell at a P1/P2
 * transition (5 casts, 7 recorded views). `fallOffset` is the head's fall seq `7348`, in ticks after the
 * cast; `timing` is Olm's delayed-action timing at the time. Every one dropped and shattered all 11.
 */
export interface OlmTargetedCrystalsThroughFall {
  readonly timing: 'later' | 'earlier';
  readonly fallOffset: number;
  readonly views: number;
  readonly dropOffsets: readonly number[];
  readonly shatterOffsets: readonly number[];
}

// biome-ignore format: one observed case per line keeps the fixture reviewable
export const OLM_TARGETED_CRYSTALS_THROUGH_FALLS: readonly OlmTargetedCrystalsThroughFall[] = [
  {"timing":"later","fallOffset":6,"views":1,"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22],"shatterOffsets":[4,6,8,10,12,14,16,18,20,22,24]},
  {"timing":"earlier","fallOffset":10,"views":2,"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21],"shatterOffsets":[3,5,7,9,11,13,15,17,19,21,23]},
  {"timing":"earlier","fallOffset":14,"views":1,"dropOffsets":[1,3,5,7,9,11,13,15,17,19,21],"shatterOffsets":[3,5,7,9,11,13,15,17,19,21,23]},
  {"timing":"later","fallOffset":16,"views":1,"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22],"shatterOffsets":[4,6,8,10,12,14,16,18,20,22,24]},
  {"timing":"later","fallOffset":22,"views":2,"dropOffsets":[2,4,6,8,10,12,14,16,18,20,22],"shatterOffsets":[4,6,8,10,12,14,16,18,20,22,24]},
];

/**
 * The fall at cast + 6 above, in full (`ZyQwoX6m@2237`; tiles local to region 12889). The drops followed
 * the target, another player, across the west side of the room. The recording player was hit by two of
 * them on landing, each on the tile it started that tick on: the cast + 2 drop's, which it stepped back
 * onto at + 3, and the cast + 6 drop's, which a portal swap put it on at + 6.
 */
export const OLM_TARGETED_CRYSTALS_FALL_TRACE = {
  fallOffset: 6,
  /** Every drop's tile, in order, at cast + 2, + 4, ... + 22. */
  dropTiles: [
    [28, 51],
    [28, 49],
    [29, 50],
    [28, 50],
    [28, 46],
    [28, 44],
    [28, 40],
    [28, 38],
    [32, 36],
    [31, 35],
    [29, 36],
  ] as readonly Coordinate[],
  /** The hits on the recording player, each from the drop on its start-of-tick tile. */
  hits: [
    { offset: 4, damage: 19, tile: [28, 51] as Coordinate },
    { offset: 8, damage: 15, tile: [29, 50] as Coordinate },
  ],
  lastShatterOffset: 24,
} as const;
