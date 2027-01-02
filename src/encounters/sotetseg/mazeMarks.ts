import { getCollisionMap, getWalkableTiles } from '../../core/constants';
import type { Coordinate, SimulationState } from '../../types/simulation';
import type { TileMarker } from '../../types/tileMarkers';
import { SOTETSEG_KIND, SOTETSEG_RUNNER_START, SOTETSEG_TEAM_START } from './constants';
import { marksSotetsegMistakes, readSotetsegMazeRoute, SOTETSEG_MAZE_ROUTE_KEY } from './controls';
import { isInShadowRealm, MAZE_LAST_Y, tileKey, toArenaTile, toShadowTile } from './maze';
import { createMazeRoutePlanner } from './mazeRoute';

// The Shadow Realm dims the marks too. Give the next click a heavier outline so it's clear even without color.
const ROUTE = { color: '#50FBFF', opacity: 1, outlineWidth: 2 } as const;
const NEXT = { color: '#C8FFFF', opacity: 1, outlineWidth: 5.5, fillOpacity: 0.6 } as const;
const MISTAKE = { color: '#FFDA54', opacity: 1, outlineWidth: 3, fillOpacity: 0.5, label: 'X' } as const;

/** `make`, run again only when one of its `keys` changes: the scene asks on every frame, each tick with new objects. */
function latest<From, Made>(make: (from: From) => Made): (keys: readonly unknown[], from: From) => Made {
  let last: { readonly keys: readonly unknown[]; readonly made: Made } | null = null;
  return (keys, from) => {
    if (!last || keys.some((key, index) => key !== last?.keys[index])) last = { keys, made: make(from) };
    return last.made;
  };
}

const plannerOf = latest(createMazeRoutePlanner);

/** The clicks still to make from `tile`, by their number: what is left of the route from the start, or a new one off it. */
function clicksFrom(tile: Coordinate, path: readonly Coordinate[]): readonly (readonly [number, Coordinate])[] {
  // Movement goes by the arena's floor, so a plan is only good on the one it was made for.
  const plan = plannerOf([getWalkableTiles(), getCollisionMap(), path.join(';')], path);
  const opening = plan(isInShadowRealm(tile) ? SOTETSEG_RUNNER_START : SOTETSEG_TEAM_START);
  const done = opening?.nextClick.get(tileKey(tile));
  const clicks = (done === undefined ? plan(tile) : opening)?.clicks ?? [];
  return clicks.map((click, index) => [index + 1, click] as const).slice(done ?? 0);
}

interface Marked {
  readonly mistakes: readonly Coordinate[];
  readonly clicks: readonly (readonly [number, Coordinate])[];
}

const marksOf = latest(({ mistakes, clicks }: Marked): TileMarker[] => {
  const marks = new Map<string, TileMarker>();
  const addClick = ([number, [x, y]]: Marked['clicks'][number], style: typeof ROUTE | typeof NEXT) =>
    marks.set(tileKey([x, y]), { ...style, x, y, label: String(number) });
  for (const click of clicks) addClick(click, ROUTE);
  for (const [x, y] of mistakes) marks.set(tileKey([x, y]), { ...MISTAKE, x, y });
  // The one tile they have to find is never covered by a mistake.
  if (clicks.length > 0) addClick(clicks[0], NEXT);
  return [...marks.values()];
});

/** What the two maze aids draw on the ground for the user. The same array comes back while nothing on it changes. */
export function sotetsegMazeMarks({
  encounter,
  isAlive,
  mechanicsConfig,
  playerPosition,
}: SimulationState): TileMarker[] {
  const maze = encounter.kind === SOTETSEG_KIND ? encounter.state.maze : undefined;
  const mistakes = maze && marksSotetsegMistakes(mechanicsConfig) ? (maze.mistakes ?? []) : [];
  const route = readSotetsegMazeRoute(mechanicsConfig[SOTETSEG_MAZE_ROUTE_KEY]);
  const isCrossing = maze && isAlive && toArenaTile(playerPosition)[1] <= MAZE_LAST_Y;
  let clicks: Marked['clicks'] = [];
  if (isCrossing && route !== 'off') {
    const path = isInShadowRealm(playerPosition) ? maze.path.map(toShadowTile) : maze.path;
    clicks = clicksFrom(playerPosition, path);
    if (route === 'next') clicks = clicks.slice(0, 1);
  }
  return marksOf([mistakes.join(';'), clicks.join(';')], { mistakes, clicks });
}
