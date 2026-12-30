/**
 * Facts extracted from private RSProx transcripts of Chambers of Xeric raids (`sub-820`, `sub-3282`,
 * `sub-3285`; Grid Master worlds): every drink of Overload (+) by the recording player, 21 in all,
 * read from the drink tick `T` (the "You drink some of your strong overload potion." message, with the
 * `raids_overload_timer` varbit set to 20) through `T + 14`. Every case has a record on each of those
 * ticks.
 *
 * Each list is the recording player's own `player_info` lines, by offset from `T`: `seqs` the
 * `[sequence]` sent (-1 stops one), `spotanims` the `[spotanim]` in slot 0, `splats` every `[hit]`
 * as `[offset, hitsplat type, amount]` (type 16 is damage on the local player, 12 a block).
 *
 * What they show:
 * - No splat on `T` comes from the drink, which plays the potion seq (829) unless a flinch or an
 *   attack took the slot that tick (`sub-820@6774`, `sub-820@8699`).
 * - The shock (seq 3170, spotanim 560) is sent on `T + 2, 4, 6, 8, 10` and a type-16 splat lands on
 *   each following tick, `T + 3, 5, 7, 9, 11`; nothing after. Where 560 or 3170 is missing on a shock
 *   tick, another graphic (the player's own spell cast, 1464 or 2125, or an Olm portal's 1359) or the
 *   player's own attack sequence was sent in its place that tick.
 * - `sub-3282@6703` lit a brazier on `T + 6` (seq 3687, Firemaking experience on `T + 7`): the shock
 *   and hit due then waited out the two-tick delay, landing on `T + 8` and `T + 9` with the rest two
 *   ticks later. The simulator has no delayed player state; `playerDelay` marks the case.
 * - Every shock's splat is 9, not the 10 of https://oldschool.runescape.wiki/w/Overload_(%2B)?oldid=15188137.
 *   The recordings are Grid Master worlds, whose combat masteries include "Damage taken is reduced
 *   by 15%" (https://oldschool.runescape.wiki/w/Grid_Master/Combat_Masteries?oldid=15008085), so
 *   the simulator keeps the wiki's 10. Other splats of 9 (`T + 4` in `sub-820@5777` and
 *   `sub-820@6257`, a second on `T + 7` in `sub-820@9201`) come from the raid's own attacks on those
 *   ticks.
 */
export interface CapturedOverloadDrink {
  /** `sub-NNN@T`. */
  readonly source: string;
  readonly seqs: readonly (readonly [offset: number, seqId: number])[];
  readonly spotanims: readonly (readonly [offset: number, spotAnimId: number])[];
  readonly splats: readonly (readonly [offset: number, hitsplatType: number, amount: number])[];
  /** A delay the player was put in from `offset` for `ticks` ticks, which postponed the shocks still due. */
  readonly playerDelay?: { readonly offset: number; readonly ticks: number };
}

/** The splat each recorded shock dealt (Grid Master; see above). */
export const RECORDED_OVERLOAD_HIT = 9;
/** The hitsplat type of a damage splat on the local player. */
export const DAMAGE_ME_HITSPLAT = 16;

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OVERLOAD_DRINKS: readonly CapturedOverloadDrink[] = [
  {"source":"sub-3282@6158","seqs":[[0,829],[2,3170],[3,430],[4,11938],[5,11938],[6,11938],[7,11938],[8,11938],[9,11938],[10,11938],[11,11938],[12,11938],[13,11938],[14,11938]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,12,0],[5,16,9],[7,16,9],[9,16,9],[11,16,9],[14,12,0]]},
  {"source":"sub-3282@6703","seqs":[[0,829],[2,3170],[4,3170],[6,3687],[8,3170],[10,-1],[12,3687]],"spotanims":[[2,560],[4,560],[8,560],[10,560],[12,560]],"splats":[[3,16,9],[5,16,9],[9,16,9],[11,16,9],[13,16,9]],"playerDelay":{"offset":6,"ticks":2}},
  {"source":"sub-3282@7048","seqs":[[0,829],[2,3170],[4,3170],[6,3170],[8,3170],[10,3170],[13,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-3285@14956","seqs":[[0,829],[2,3170],[4,3170],[6,3170],[8,3170],[10,3170]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-3285@15294","seqs":[[0,829],[2,3170],[3,829],[4,3170],[6,3170],[8,3170],[10,3170],[13,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-3285@15781","seqs":[[0,829],[1,426],[2,3170],[4,426],[6,3170],[8,3170],[10,3170],[11,829],[14,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[0,16,3],[1,16,6],[2,16,5],[3,16,9],[3,16,3],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-3285@16241","seqs":[[0,829],[2,3170],[3,829],[4,3170],[6,3170],[7,829],[8,3170],[10,3170],[11,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-3285@16616","seqs":[[0,829],[1,10092],[2,3170],[4,3170],[5,829],[6,3170],[8,3170],[10,3170],[14,829]],"spotanims":[[2,560],[4,1359],[6,1359],[8,1359],[10,1359]],"splats":[[3,16,9],[5,16,9],[7,12,0],[7,16,9],[9,16,9],[11,16,26],[11,16,9]]},
  {"source":"sub-820@3476","seqs":[[0,829],[2,9145],[4,9145],[6,9145],[8,9145],[10,9145],[12,9145],[14,9145]],"spotanims":[[2,1464],[4,1464],[6,1464],[8,1464],[10,1464],[12,1464],[14,1464]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@3940","seqs":[[0,829],[1,426],[2,3170],[3,426],[4,3170],[5,426],[6,3170],[7,426],[8,3170],[9,426],[10,3170],[11,426],[13,426]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@4408","seqs":[[0,829],[1,400],[2,3170],[3,400],[4,3170],[5,400],[6,3170],[7,400],[8,3170],[9,400],[10,3170],[11,400],[13,400],[14,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[0,16,26],[3,16,9],[5,16,9],[5,16,3],[7,16,9],[9,16,9],[9,16,14],[11,16,9],[12,16,32]]},
  {"source":"sub-820@4866","seqs":[[0,829],[2,3170],[4,3170],[5,829],[6,3170],[8,3170],[10,3170],[11,829],[14,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@5323","seqs":[[0,829],[1,9493],[2,3170],[3,9493],[4,3170],[5,9493],[6,3170],[7,9493],[8,3170],[9,9493],[10,3170],[11,9493],[13,9493],[14,829]],"spotanims":[[1,2125],[2,560],[3,2125],[4,560],[5,2125],[6,560],[7,2125],[8,560],[9,2125],[10,560],[11,2125],[13,2125]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@5777","seqs":[[0,829],[2,3170],[4,3170],[6,3170],[8,3170],[10,3170],[13,829]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[4,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@6257","seqs":[[0,829],[2,3170],[4,3170],[6,3170],[8,9493],[10,9493],[11,420]],"spotanims":[[2,560],[4,560],[6,560],[8,2125],[10,2125]],"splats":[[3,16,9],[4,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9],[13,12,0]]},
  {"source":"sub-820@6774","seqs":[[0,420],[2,3170],[4,3170],[6,3170],[8,3170],[10,3170]],"spotanims":[[0,1351],[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[1,16,5],[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@7256","seqs":[[0,829],[1,9493],[2,3170],[3,9493],[4,3170],[5,9493],[6,3170],[7,9493],[8,3170],[9,9493],[10,3170],[11,9493],[13,9493]],"spotanims":[[1,2125],[2,560],[3,2125],[4,560],[5,2125],[6,560],[7,2125],[8,560],[9,2125],[10,560],[11,2125],[13,2125],[14,85]],"splats":[[3,16,9],[5,16,9],[7,16,9],[8,16,6],[9,16,9],[11,16,9]]},
  {"source":"sub-820@7740","seqs":[[0,829],[1,9493],[2,3170],[3,9493],[4,3170],[5,9493],[6,3170],[7,9493],[8,3170],[9,9493],[10,3170],[11,9493],[12,829],[13,9493]],"spotanims":[[1,2125],[2,560],[3,2125],[4,560],[5,2125],[6,560],[7,2125],[8,560],[9,2125],[10,560],[11,2125],[13,2125]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[10,16,17],[11,16,9]]},
  {"source":"sub-820@8204","seqs":[[0,829],[1,9493],[2,3170],[3,9493],[4,3170],[5,9493],[6,3170],[7,9493],[8,3170],[9,9493],[10,3170],[11,9493],[13,9493],[14,829]],"spotanims":[[1,2125],[2,560],[3,2125],[4,560],[5,2125],[6,560],[7,2125],[8,560],[9,2125],[10,560],[11,2125],[13,2125]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[10,16,1],[11,16,9]]},
  {"source":"sub-820@8699","seqs":[[0,9493],[2,9493],[4,9493],[6,9493],[8,9493],[10,9493],[12,9493]],"spotanims":[[0,2125],[2,2125],[4,2125],[6,2125],[7,1359],[8,2125],[9,1359],[10,2125],[11,1359],[12,2125],[13,1359]],"splats":[[3,16,9],[5,16,9],[7,16,9],[9,16,9],[11,16,9]]},
  {"source":"sub-820@9201","seqs":[[0,829],[2,426],[4,3170],[5,426],[6,3170],[8,426],[10,426],[12,426],[13,424],[14,426]],"spotanims":[[2,560],[4,560],[6,560],[8,560],[10,560]],"splats":[[3,16,9],[5,16,9],[7,16,9],[7,16,9],[8,16,13],[9,16,9],[11,16,9]]},
];
