import type { EncounterControls } from '../../core/encounters/types';
import type { MechanicsConfig } from '../../types/simulation';
import { RAID_SCALE_KEY, raidScaleRouteQuery } from '../raidScale';
import { SOTETSEG_HP_BY_SCALE, SOTETSEG_MAX_RAID_SCALE, SOTETSEG_MAZE_SHARES, sotetsegHpAt } from './constants';

export const SOTETSEG_TICK_EAT_KEY = 'sotetsegTickEat';

export const SOTETSEG_START_KEY = 'sotetsegStart';

/** How the team opens, in the order offered. Each has its own preset (`SOTETSEG_START_PRESETS`). */
const STARTS = [
  { value: 'range', label: 'Range', opening: 'Range start' },
  { value: 'melee', label: 'Melee', opening: 'Melee start' },
  { value: 'maze', label: 'Maze', opening: 'First maze' },
] as const;
export type SotetsegStart = (typeof STARTS)[number]['value'];
const DEFAULT_START = 'range' satisfies SotetsegStart;

/** A run's start; an absent or unknown value is the default. */
export function readSotetsegStart(value: unknown): SotetsegStart {
  return STARTS.find((start) => start.value === value)?.value ?? DEFAULT_START;
}

export const SOTETSEG_MAZE_ROLE_KEY = 'sotetsegMazeRole';
const MAZE_ROLES = [
  { value: 'random', label: 'Random', query: 'random' },
  { value: 'run', label: 'Runner', query: 'runner' },
  { value: 'follow', label: 'Follower', query: 'follower' },
] as const;
/** Whether the user is the one sent to the Shadow Realm. */
export type SotetsegMazeRole = (typeof MAZE_ROLES)[number]['value'];
const DEFAULT_MAZE_ROLE = 'random' satisfies SotetsegMazeRole;

export function readSotetsegMazeRole(value: unknown): SotetsegMazeRole {
  return MAZE_ROLES.find((role) => role.value === value)?.value ?? DEFAULT_MAZE_ROLE;
}

/** Both of these only show things: the fight is the same whatever they are set to. */
export const SOTETSEG_MARK_MISTAKES_KEY = 'sotetsegMarkMistakes';
export const SOTETSEG_MAZE_ROUTE_KEY = 'sotetsegMazeRoute';

/** Whether the user's wrong tiles are shown and counted: unless it is turned off. */
export const marksSotetsegMistakes = (mechanics: Readonly<Partial<MechanicsConfig>>): boolean =>
  mechanics[SOTETSEG_MARK_MISTAKES_KEY] !== false;

const MAZE_ROUTES = [
  { value: 'off', label: 'Off' },
  { value: 'next', label: 'Next click' },
  { value: 'all', label: 'All clicks' },
] as const;
export type SotetsegMazeRoute = (typeof MAZE_ROUTES)[number]['value'];
const DEFAULT_MAZE_ROUTE = 'off' satisfies SotetsegMazeRoute;

export function readSotetsegMazeRoute(value: unknown): SotetsegMazeRoute {
  return MAZE_ROUTES.find((route) => route.value === value)?.value ?? DEFAULT_MAZE_ROUTE;
}

/** The usual team, chosen from the start. His hitpoints are the same for fewer. */
const DEFAULT_SCALE = '3';
const MAZE_ROLE_PARAM = 'maze-role';
const SCALE_QUERY = raidScaleRouteQuery(SOTETSEG_MAX_RAID_SCALE);

/** The openings Practice jumps to: his share of hitpoints there, and the mazes already behind him. */
export const SOTETSEG_PRACTICE_PHASES = [
  { phase: 'opening', label: 'Opening', share: 1, mazesBegun: 0 },
  { phase: 'first-maze', label: 'First maze', share: SOTETSEG_MAZE_SHARES[0], mazesBegun: 0 },
  { phase: 'second-maze', label: 'Second maze', share: SOTETSEG_MAZE_SHARES[1], mazesBegun: 1 },
] as const;

/** A start as the setup names it. */
export function sotetsegStartLabel(mechanics: Readonly<Partial<MechanicsConfig>>): string {
  const start = readSotetsegStart(mechanics[SOTETSEG_START_KEY]);
  return STARTS.find(({ value }) => value === start)?.label ?? STARTS[0].label;
}

/** What the arrival card calls a run's start. */
export function sotetsegOpeningLabel(mechanics: Readonly<Partial<MechanicsConfig>>): string {
  const start = readSotetsegStart(mechanics[SOTETSEG_START_KEY]);
  return STARTS.find(({ value }) => value === start)?.opening ?? STARTS[0].opening;
}

export const SOTETSEG_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    [SOTETSEG_START_KEY]: DEFAULT_START,
    [SOTETSEG_MAZE_ROLE_KEY]: DEFAULT_MAZE_ROLE,
    [SOTETSEG_TICK_EAT_KEY]: false,
    [SOTETSEG_MARK_MISTAKES_KEY]: true,
    [SOTETSEG_MAZE_ROUTE_KEY]: DEFAULT_MAZE_ROUTE,
    [RAID_SCALE_KEY]: DEFAULT_SCALE,
  },
  mechanicsToggles: [
    {
      key: SOTETSEG_START_KEY,
      label: 'Start at',
      info: 'Range opens with a Twisted bow. Maze opens as the first maze begins.',
      choices: STARTS.map(({ value, label }) => ({ value, label })),
      setup: true,
      visibleInPractice: () => false,
    },
    {
      key: SOTETSEG_MAZE_ROLE_KEY,
      label: 'Maze role',
      info: 'The runner sees the path from the Shadow Realm. Followers stay above, behind the red tiles.',
      choices: MAZE_ROLES.map(({ value, label }) => ({ value, label })),
      setup: true,
    },
    {
      key: SOTETSEG_TICK_EAT_KEY,
      label: 'Tick eat death balls',
      info: 'Partners no longer share the ball.',
      group: 'party',
      setup: true,
    },
    {
      key: SOTETSEG_MARK_MISTAKES_KEY,
      label: 'Mark wrong tiles',
      group: 'aid',
      info: 'Puts an X on each wrong tile you touch. Chat shows the total when you cross.',
    },
    {
      key: SOTETSEG_MAZE_ROUTE_KEY,
      label: 'Maze route',
      group: 'aid',
      info: 'Numbers the tiles to click in order. The thick outline marks your next click.',
      choices: MAZE_ROUTES.map(({ value, label }) => ({ value, label })),
    },
  ],
  bossHpPresets: SOTETSEG_PRACTICE_PHASES.map(({ label, phase, share }) => ({
    label,
    phase,
    hp: sotetsegHpAt(SOTETSEG_HP_BY_SCALE[0], share),
  })),
  debugActions: [],
  maxRaidScale: SOTETSEG_MAX_RAID_SCALE,
  raidScaleHint: 'Boss HP is the same at scales 1–3.',
  routeQuery: {
    params: ['phase', MAZE_ROLE_PARAM, ...SCALE_QUERY.params],
    read: (search) => {
      const asked = search.get(MAZE_ROLE_PARAM);
      return {
        [SOTETSEG_START_KEY]: readSotetsegStart(search.get('phase')),
        // Without it, the role the user last chose stays.
        ...(asked === null
          ? {}
          : { [SOTETSEG_MAZE_ROLE_KEY]: readSotetsegMazeRole(MAZE_ROLES.find(({ query }) => query === asked)?.value) }),
        ...SCALE_QUERY.read(search),
      };
    },
    write: (mechanics) => {
      const start = readSotetsegStart(mechanics[SOTETSEG_START_KEY]);
      const scale = mechanics[RAID_SCALE_KEY] === DEFAULT_SCALE ? '' : SCALE_QUERY.write(mechanics);
      const role = readSotetsegMazeRole(mechanics[SOTETSEG_MAZE_ROLE_KEY]);
      const asked = MAZE_ROLES.find(({ value }) => value === role)?.query;
      return [
        start === DEFAULT_START ? '' : `phase=${start}`,
        role === DEFAULT_MAZE_ROLE ? '' : `${MAZE_ROLE_PARAM}=${asked}`,
        scale,
      ]
        .filter(Boolean)
        .join('&');
    },
  },
};
