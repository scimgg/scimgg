import { chebyshevDistance, coordToStr } from '../../core/coordinates';
import { mulberry32 } from '../../core/rng';
import type { Coordinate } from '../../types/simulation';
import { platformTiles } from './arena';

/**
 * The rubble an enraged start or an "Enrage" pick opens with, as six Smoke Blasts dodged along the built-in tile pack's
 * boulder lines leave it (`leviathan_tiles`: each line runs from its "start" tile in its own color). Recorded
 * (leviathan-awakened-packet-data-1.txt; `LEVIATHAN_PATHFINDER_SPAWNS`): all 31 rocks standing at that kill's enrage
 * fell on the marked tiles of the first five lines, a blast a line and every marked tile hit. Policy: the sixth line,
 * down the east side, which that kill enraged before, and the rocks between the marked tiles.
 */
interface BoulderLine {
  /** The marked tiles, from the start on. Every one gets a rock. */
  readonly marked: readonly Coordinate[];
  /** The tiles between them, which a player running from mark to mark skips. */
  readonly between: readonly Coordinate[];
  /** How many of `between` get a rock. */
  readonly extraRocks: number;
}

/** On the eight-tile lines, two rocks more than the marks: one for each of the blast's ten spits. */
const LONG_LINE_EXTRA_ROCKS = 2;

export const BOULDER_LINES: readonly BoulderLine[] = [
  {
    marked: [
      [41, 45],
      [40, 45],
      [39, 45],
      [38, 45],
      [37, 45],
    ],
    between: [],
    extraRocks: 0,
  },
  {
    marked: [
      [33, 45],
      [32, 45],
      [31, 45],
      [30, 45],
      [29, 45],
    ],
    between: [],
    extraRocks: 0,
  },
  {
    marked: [
      [26, 28],
      [27, 28],
      [29, 28],
      [30, 28],
      [31, 28],
    ],
    between: [[28, 28]],
    extraRocks: 1,
  },
  {
    marked: [
      [24, 28],
      [24, 30],
      [24, 32],
      [24, 34],
      [24, 36],
      [24, 37],
      [24, 38],
      [24, 39],
    ],
    between: [
      [24, 29],
      [24, 31],
      [24, 33],
      [24, 35],
    ],
    extraRocks: LONG_LINE_EXTRA_ROCKS,
  },
  {
    marked: [
      [42, 30],
      [42, 28],
      [40, 28],
      [38, 28],
      [36, 28],
      [35, 28],
      [34, 28],
      [33, 28],
    ],
    between: [
      [42, 29],
      [41, 28],
      [39, 28],
      [37, 28],
    ],
    extraRocks: LONG_LINE_EXTRA_ROCKS,
  },
  {
    marked: [
      [42, 44],
      [42, 42],
      [42, 40],
      [42, 38],
      [42, 36],
      [42, 35],
      [42, 34],
      [42, 33],
    ],
    // Not (42, 39): with it and (42, 37) both filled, the tiles east of the line would be shut off.
    between: [
      [42, 43],
      [42, 41],
      [42, 37],
    ],
    extraRocks: LONG_LINE_EXTRA_ROCKS,
  },
];

/** Fewer rocks than any recorded Awakened enrage had: an "Enrage" pick then adds the lines (Policy). */
export const ENRAGE_RUBBLE_MIN = 31;

const LAYOUT_SALT = 0x5255_4242;

/**
 * The run's rubble, the rocks between the marks drawn from its seed, less the rocks on or beside `player`: a start or
 * pick there is neither inside a rock nor shut in behind a row of them (Policy). `standing` is the rubble already there,
 * which can close the gaps the lines leave: a rock is then left out if it would cut the player off from most of the
 * platform they can reach now.
 */
export function enrageRubble(
  seed: number,
  player: Coordinate,
  standing: ReadonlySet<string> = new Set(),
): Coordinate[] {
  const random = mulberry32(seed ^ LAYOUT_SALT);
  const rocks = BOULDER_LINES.flatMap(({ marked, between, extraRocks }) => {
    const open = [...between];
    const extra = Array.from({ length: extraRocks }, () => open.splice(Math.floor(random() * open.length), 1)[0]);
    return [...marked, ...extra];
  }).filter((tile) => chebyshevDistance(tile, player) > 1);

  // On an empty platform the lines shut nobody in, wherever they stand.
  if (standing.size === 0) return rocks;
  const needed = reachableTiles(player, standing) / 2;
  const blocked = new Set([...standing, ...rocks.map(coordToStr)]);
  if (reachableTiles(player, blocked) >= needed) return rocks;
  const placed = new Set(standing);
  return rocks.filter((tile) => {
    const key = coordToStr(tile);
    if (placed.has(key)) return true;
    placed.add(key);
    if (reachableTiles(player, placed) >= needed) return true;
    placed.delete(key);
    return false;
  });
}

/** How many platform tiles a player on `from` can walk to. A diagonal step needs both tiles beside it open (`buildArena`), so straight steps find them all. */
function reachableTiles(from: Coordinate, blocked: ReadonlySet<string>): number {
  const unvisited = platformTiles();
  for (const key of blocked) unvisited.delete(key);
  unvisited.delete(coordToStr(from));
  const reached = [from];
  for (const [x, y] of reached) {
    const beside: Coordinate[] = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const tile of beside) if (unvisited.delete(coordToStr(tile))) reached.push(tile);
  }
  return reached.length;
}

/** Adds `rubble` to the blockers, drawn unturned as every recorded spit's is. */
export function addSpitRubble(rubble: readonly Coordinate[], blockers: Set<string>, spitBlockers: Set<string>): void {
  for (const key of rubble.map(coordToStr)) {
    if (!blockers.has(key)) spitBlockers.add(key);
    blockers.add(key);
  }
}
