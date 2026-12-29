import type { EncounterControls } from '../../core/encounters/types';
import { getMonsterHp } from '../../data/monsterData';
import { OLM_HEAD_NPC_ID } from '../../npcs/olm/constants';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { raidScaleRouteQuery } from '../raidScale';
import { GREAT_OLM_DEBUG_ACTIONS } from './commands';
import { OLM_ARENA_PLAYER_START, OLM_ELEMENTS, OLM_PLAYER_START, type OlmElement } from './constants';

export const OLM_START_PHASE_KEY = 'olmStartPhase';
export const OLM_SIDE_KEY = 'olmSide';
export const OLM_ELEMENT_KEY = 'olmElement';

/** From scale 8 he has a fourth phase before the Head Phase, which the simulator does not (great-olm-facts-spec.md, Teams). */
export const OLM_MAX_RAID_SCALE = 7;

/**
 * Whether a Great Olm run with `mechanics` opens outside the Mystical Barrier (standard P1).
 * Direct P2/P3/Head starts and `Start 4:1 (Mage Dead)` open already inside the chamber.
 */
export function greatOlmOpensAtBarrier(mechanics: Readonly<Partial<MechanicsConfig>> = {}): boolean {
  const startPhase = mechanics[OLM_START_PHASE_KEY];
  const isP1 = startPhase !== '2' && startPhase !== '3' && startPhase !== 'head';
  return isP1 && mechanics.olmMageHandDead !== true;
}

/** Where the user stands when a run with `mechanics` opens. */
export function olmPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>> = {}): Coordinate {
  return greatOlmOpensAtBarrier(mechanics) ? [...OLM_PLAYER_START] : [...OLM_ARENA_PLAYER_START];
}

const OLM_ELEMENT_LABELS: Readonly<Record<OlmElement, string>> = { acid: 'Acid', flame: 'Flame', crystal: 'Crystal' };

/** Olm's phases, as the `Start at` setup choice and the phase chips name them. */
const OLM_PHASE_CHOICES = [
  { value: '1', label: 'P1', hint: 'Both claws restored.' },
  { value: '2', label: 'P2', hint: 'Both claws restored.' },
  { value: '3', label: 'P3', hint: 'Both claws restored.' },
  { value: 'head', label: 'Head' },
] as const;

export function buildGreatOlmControls(): EncounterControls {
  const headHp = getMonsterHp(OLM_HEAD_NPC_ID) ?? 800;
  return {
    // The head is full in every phase before the Head Phase (it heals every hit), so the chips name
    // their phase rather than relying on HP.
    bossHpPresets: [
      ...OLM_PHASE_CHOICES.map(({ value, ...choice }) => ({ ...choice, hp: headHp, phase: value })),
      {
        label: 'Head 50%',
        hp: Math.floor(headHp * 0.5),
        phase: 'head',
      },
    ],
    defaultMechanicsConfig: {
      infiniteHealth: false,
      olmAttacks: true,
      olmSpecials: true,
      olmMageHandDead: false,
      olmShowFov: false,
      [OLM_START_PHASE_KEY]: '1',
      [OLM_SIDE_KEY]: 'random',
      [OLM_ELEMENT_KEY]: 'random',
    },
    mechanicsToggles: [
      {
        key: OLM_START_PHASE_KEY,
        label: 'Start at',
        setup: true,
        choices: OLM_PHASE_CHOICES.map(({ value, label }) => ({ value, label })),
      },
      {
        key: OLM_SIDE_KEY,
        label: 'Olm Wall',
        setup: true,
        choices: [
          { value: 'east', label: 'East' },
          { value: 'west', label: 'West' },
          { value: 'random', label: 'Random' },
        ],
      },
      {
        key: OLM_ELEMENT_KEY,
        label: 'Element',
        setup: true,
        choices: [
          { value: 'random', label: 'Random' },
          ...OLM_ELEMENTS.map((element) => ({ value: element, label: OLM_ELEMENT_LABELS[element] })),
        ],
      },
      { key: 'olmAttacks', label: 'Olm Attacks' },
      {
        key: 'olmSpecials',
        label: 'Special Attacks',
        dependsOn: 'olmAttacks',
        info: 'Prayer Spheres still occur when off.',
      },
      {
        key: 'olmMageHandDead',
        label: 'Start 4:1 (Mage Dead)',
        group: 'aid',
        setup: true,
      },
      {
        key: 'olmShowFov',
        label: 'Head FOV Overlay',
        group: 'aid',
        info: 'Shows which tiles Olm can see.',
      },
    ],
    debugActions: GREAT_OLM_DEBUG_ACTIONS,
    maxRaidScale: OLM_MAX_RAID_SCALE,
    routeQuery: raidScaleRouteQuery(OLM_MAX_RAID_SCALE),
  };
}
