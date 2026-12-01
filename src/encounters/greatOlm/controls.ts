import type { EncounterControls } from '../../core/encounters/types';
import { getMonsterHp } from '../../data/monsterData';
import { OLM_HEAD_NPC_ID } from '../../npcs/olm/constants';
import { GREAT_OLM_DEBUG_ACTIONS } from './commands';

export const OLM_START_PHASE_KEY = 'olmStartPhase';
export const OLM_SIDE_KEY = 'olmSide';

export function buildGreatOlmControls(): EncounterControls {
  const headHp = getMonsterHp(OLM_HEAD_NPC_ID) ?? 800;
  return {
    bossHpPresets: [
      { label: 'Full', hp: headHp, hint: 'Full Great Olm HP.' },
      { label: '50%', hp: Math.floor(headHp * 0.5), hint: 'Half HP.' },
      { label: '10%', hp: Math.floor(headHp * 0.1), hint: 'Low HP finisher practice.' },
    ],
    defaultMechanicsConfig: {
      infiniteHealth: false,
      olmAttacks: true,
      olmSpecials: true,
      olmMageHandDead: false,
      olmShowFov: false,
      [OLM_START_PHASE_KEY]: '1',
      [OLM_SIDE_KEY]: 'east',
    },
    mechanicsToggles: [
      {
        key: OLM_START_PHASE_KEY,
        label: 'Start Phase',
        setup: true,
        choices: [
          { value: '1', label: 'P1' },
          { value: '2', label: 'P2' },
          { value: '3', label: 'P3' },
          { value: 'head', label: 'Head' },
        ],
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
      { key: 'olmAttacks', label: 'Olm Attacks' },
      { key: 'olmSpecials', label: 'Specials', dependsOn: 'olmAttacks' },
      {
        key: 'olmMageHandDead',
        label: 'Start 4:1 (Mage Dead)',
        group: 'aid',
        setup: true,
        info: 'Starts with the Right Claw defeated so you can drill 4:1 Melee immediately.',
      },
      {
        key: 'olmShowFov',
        label: 'Head FOV Overlay',
        group: 'aid',
        info: 'Highlights the tiles currently inside Great Olm’s head vision cone.',
      },
    ],
    debugActions: GREAT_OLM_DEBUG_ACTIONS,
  };
}
