import { PhasePresetList } from '../../components/BossHealthControl';
import { MechanicsSettings } from '../../components/MechanicsSettings';
import type { MechanicsConfig } from '../../types/simulation';
import type { EncounterSetupControlsProps } from '../practiceChrome';
import type { VerzikPracticePhase } from './commands';
import { readVerzikStart, VERZIK_CONTROLS, VERZIK_PHASE_JUMPS, VERZIK_START_KEY } from './VerzikEncounter';

const PHASES = Object.keys(VERZIK_PHASE_JUMPS) as VerzikPracticePhase[];
const PRESETS = PHASES.map((phase) => VERZIK_PHASE_JUMPS[phase]);
/** The rail draws Start alone: the shared Mechanics group has the live switches. */
const START_TOGGLES = VERZIK_CONTROLS.mechanicsToggles.filter(({ key }) => key === VERZIK_START_KEY);
const START_CHOICES = START_TOGGLES[0]?.choices ?? [];

/**
 * The rail's choice for the start the run will take: the test-only P2 combat start reads as P2, and
 * an unknown saved value as the default it runs as, P2 (`readVerzikStart`).
 */
function startChoice(config: MechanicsConfig): string {
  const start = readVerzikStart(config[VERZIK_START_KEY]);
  return start === 'phase-two-combat' ? 'phase-two-entry' : start;
}

/** The pre-fight footer's line beside Start: the start the run will take, as the rail labels it. */
export function verzikSetupSummary(config: MechanicsConfig): string {
  const value = startChoice(config);
  return START_CHOICES.find((choice) => choice.value === value)?.label ?? value;
}

export function VerzikSetup({ config, onChange, surface, run }: EncounterSetupControlsProps) {
  if (surface === 'rail') {
    return (
      <MechanicsSettings
        config={{ ...config, [VERZIK_START_KEY]: startChoice(config) }}
        onConfigChange={onChange}
        mechanicsToggles={START_TOGGLES}
        debugActions={[]}
      />
    );
  }
  if (!run) return null;
  return (
    <PhasePresetList
      presets={PRESETS}
      bossName="Verzik Vitur"
      onApply={(_, index) => run.execute({ encounter: 'verzik', type: 'jump-to-phase', phase: PHASES[index] })}
    />
  );
}
