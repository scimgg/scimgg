import type { Coordinate } from '../../../../types/simulation';

/**
 * Every spit of one solo Normal room, RSProx 3285 (docs/encounters/xarpus-facts-spec.md). Ticks count from
 * the one he gets up on, and tiles are local. `late` is whether the splash came a tick after the projectile ended.
 */
export const RECORDED_SPITS: readonly { readonly tick: number; readonly tile: Coordinate; readonly late: boolean }[] = [
  { tick: 9, tile: [27, 36], late: false },
  { tick: 13, tile: [30, 38], late: true },
  { tick: 17, tile: [31, 40], late: false },
  { tick: 21, tile: [31, 42], late: false },
  { tick: 25, tile: [35, 42], late: false },
  { tick: 29, tile: [39, 42], late: false },
  { tick: 33, tile: [41, 42], late: false },
  { tick: 37, tile: [41, 40], late: false },
  { tick: 41, tile: [41, 36], late: false },
  { tick: 45, tile: [41, 32], late: false },
  { tick: 49, tile: [41, 30], late: false },
  { tick: 53, tile: [39, 28], late: false },
  { tick: 57, tile: [39, 28], late: false },
  { tick: 61, tile: [39, 28], late: false },
  { tick: 65, tile: [37, 28], late: false },
  { tick: 69, tile: [35, 28], late: true },
  { tick: 73, tile: [33, 28], late: true },
  { tick: 77, tile: [31, 28], late: false },
  { tick: 81, tile: [29, 28], late: false },
  { tick: 85, tile: [27, 28], late: true },
  { tick: 89, tile: [29, 32], late: false },
  { tick: 93, tile: [27, 34], late: false },
  { tick: 97, tile: [27, 34], late: false },
  { tick: 101, tile: [28, 37], late: true },
  { tick: 105, tile: [28, 37], late: true },
  { tick: 109, tile: [27, 39], late: true },
  { tick: 113, tile: [27, 39], late: true },
  { tick: 117, tile: [27, 41], late: false },
  { tick: 121, tile: [27, 41], late: false },
  { tick: 125, tile: [29, 42], late: true },
  { tick: 129, tile: [29, 42], late: true },
  { tick: 133, tile: [32, 42], late: false },
  { tick: 137, tile: [32, 42], late: false },
  { tick: 141, tile: [34, 42], late: false },
];

/** The ticks on which the player started an attack on him, over the same span. */
export const RECORDED_ATTACK_TICKS: readonly number[] = [
  2, 4, 6, 8, 13, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64,
  67, 69, 71, 73, 75, 77, 79, 81, 86, 88, 90, 92, 94, 96, 99, 101, 103, 105, 107, 109, 111, 113, 115, 117, 119, 121,
  123, 125, 127, 130, 132, 134, 136, 138, 140,
];
