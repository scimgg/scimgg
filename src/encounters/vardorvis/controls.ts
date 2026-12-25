import type { EncounterControls, EncounterRouteQueryCodec } from '../../core/encounters/types';
import { HEAD_PAIR_HP, HEAD_START_HP } from '../../npcs/vardorvis/head';
import { VARDORVIS_AWAKENED_MAX_HP } from '../../npcs/vardorvis/vardorvis';
import {
  VARDORVIS_AXE_TRUE_TILES_KEY,
  VARDORVIS_AXES_KEY,
  VARDORVIS_HEADS_KEY,
  VARDORVIS_START_PHASE_KEY,
  VARDORVIS_STRANGLE_KEY,
} from '../../types/vardorvis';
import { ENRAGE_BELOW_HP } from './specials';

/**
 * Each start is one hit point below the threshold its phase begins at, so the fight is in that phase from his first wave. The thresholds, and their evidence, are where the fight reads them:
 * - Full: the Awakened maximum (https://oldschool.runescape.wiki/w/Vardorvis#Awakened).
 * - Heads: heads and Strangle from below 1,134, fitted in docs/encounters/vardorvis-policy.md#head-spacing (`HEAD_START_HP`).
 * - Pairs: paired heads below 700, the Wiki's 50% (https://oldschool.runescape.wiki/w/Vardorvis%27_Head, `HEAD_PAIR_HP`).
 * - Enrage: below 280, a policy fitted to the server packet logs alone in docs/encounters/vardorvis-policy.md#enrage (`ENRAGE_BELOW_HP`). As in the fight, his first attack below it is an ordinary one and he is enraged from the next, which comes before his first wave.
 */
export const VARDORVIS_START_PHASES = [
  { value: 'full', label: 'Full', hp: VARDORVIS_AWAKENED_MAX_HP },
  { value: 'heads', label: 'Heads', hp: HEAD_START_HP - 1 },
  { value: 'pairs', label: 'Pairs', hp: HEAD_PAIR_HP - 1 },
  { value: 'enrage', label: 'Enrage', hp: ENRAGE_BELOW_HP - 1 },
] as const;

const FULL = VARDORVIS_START_PHASES[0].value;
const PHASE_PARAM = 'phase';
const HP_PARAM = 'hp';

/** A whole health percent from 1 to 100, else null. */
function parsePercent(raw: string): number | null {
  if (!/^\d{1,3}$/.test(raw)) return null;
  const percent = Number(raw);
  return percent >= 1 && percent <= 100 ? percent : null;
}

/** The stored percent start (`25%`), or null for anything else. */
function percentOf(value: unknown): number | null {
  return typeof value === 'string' && value.endsWith('%') ? parsePercent(value.slice(0, -1)) : null;
}

function phaseOf(value: unknown) {
  return VARDORVIS_START_PHASES.find((phase) => phase.value === value);
}

/** His health at the start of a run: a phase's, a percent of his maximum, or full health for anything unknown. */
export function vardorvisStartHp(value: unknown): number {
  const percent = percentOf(value);
  if (percent !== null) return Math.round((VARDORVIS_AWAKENED_MAX_HP * percent) / 100);
  return phaseOf(value)?.hp ?? VARDORVIS_AWAKENED_MAX_HP;
}

/**
 * `?phase=full|heads|pairs|enrage`, or `?hp=<1-100>` for any health, which wins when both are present. `?hp=100` is a full start. A value that cannot be read leaves the other parameter in charge, and with neither readable the run starts at full health.
 */
const VARDORVIS_ROUTE_QUERY: EncounterRouteQueryCodec = {
  params: [PHASE_PARAM, HP_PARAM],
  read: (search) => {
    const hp = search.get(HP_PARAM);
    const phase = search.get(PHASE_PARAM);
    if (hp === null && phase === null) return null;
    const percent = hp === null ? null : parsePercent(hp);
    const value = percent === null ? (phaseOf(phase)?.value ?? FULL) : percent === 100 ? FULL : `${percent}%`;
    return { [VARDORVIS_START_PHASE_KEY]: value };
  },
  write: (mechanics) => {
    const value = mechanics[VARDORVIS_START_PHASE_KEY];
    const percent = percentOf(value);
    if (percent !== null) return percent === 100 ? '' : `${HP_PARAM}=${percent}`;
    const phase = phaseOf(value);
    return phase && phase.value !== FULL ? `${PHASE_PARAM}=${phase.value}` : '';
  },
};

export const VARDORVIS_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    infiniteHealth: false,
    [VARDORVIS_START_PHASE_KEY]: FULL,
    [VARDORVIS_AXES_KEY]: true,
    [VARDORVIS_HEADS_KEY]: true,
    [VARDORVIS_STRANGLE_KEY]: true,
    [VARDORVIS_AXE_TRUE_TILES_KEY]: true,
  },
  mechanicsToggles: [
    {
      key: VARDORVIS_START_PHASE_KEY,
      label: 'Start at',
      setup: true,
      choices: VARDORVIS_START_PHASES.map(({ value, label }) => ({ value, label })),
      info: 'Choose the phase and Hitpoints for the next attempt. Heads and Strangle start below 1,134, paired heads below 700 and his enrage below 280, with three darts a dash and a head pair on nearly every swing. He still waits for your first hit.',
      visibleInPractice: () => false,
    },
    { key: VARDORVIS_AXES_KEY, label: 'Axes' },
    { key: VARDORVIS_HEADS_KEY, label: 'Heads' },
    {
      key: VARDORVIS_STRANGLE_KEY,
      label: 'Strangle',
      info: 'Turn off to stop new ones. One he is about to start still happens.',
    },
    // On by default: play reports say almost every player runs it (docs/encounters/vardorvis-policy.md#display-options). A display option, so it is not part of the route query, which carries only the run's start.
    {
      key: VARDORVIS_AXE_TRUE_TILES_KEY,
      label: 'Axe true tiles',
      group: 'aid',
      info: 'Outline the tiles each tendril and axe can hit, where the server has it this tick.',
    },
  ],
  debugActions: [],
  bossHpPresets: VARDORVIS_START_PHASES.map(({ label, hp }) => ({ label, hp })),
  routeQuery: VARDORVIS_ROUTE_QUERY,
};
