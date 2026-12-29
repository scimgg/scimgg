import { PhasePresetList } from '../../components/BossHealthControl';
import { MechanicsSettings } from '../../components/MechanicsSettings';
import type { MechanicsConfig } from '../../types/simulation';
import type { EncounterSetupControlsProps } from '../practiceChrome';
import { XARPUS_HP_BY_SCALE, xarpusScreechHp } from './constants';
import { readXarpusStart, XARPUS_CONTROLS, XARPUS_PHASES, XARPUS_START_KEY, xarpusPhaseInfo } from './controls';

/** What each jump sets him to. His health tells them apart, so they carry no `phase` and the list shows it. */
function jumpPresets(raidScale: number) {
  const { start } = XARPUS_HP_BY_SCALE[raidScale - 1];
  return XARPUS_PHASES.map(({ phase, label }) => ({
    label,
    hp: phase === 'enrage' ? xarpusScreechHp(start) : start,
  }));
}

export function xarpusSetupSummary(config: MechanicsConfig): string {
  return xarpusPhaseInfo(readXarpusStart(config[XARPUS_START_KEY])).label;
}

export function XarpusSetup({ config, onChange, surface, raidScale = 1, run }: EncounterSetupControlsProps) {
  if (surface === 'rail') {
    return (
      <MechanicsSettings
        config={{ ...config, [XARPUS_START_KEY]: readXarpusStart(config[XARPUS_START_KEY]) }}
        onConfigChange={onChange}
        mechanicsToggles={XARPUS_CONTROLS.mechanicsToggles.filter(({ key }) => key === XARPUS_START_KEY)}
        debugActions={[]}
      />
    );
  }
  if (!run) return null;
  return (
    <PhasePresetList
      presets={jumpPresets(raidScale)}
      bossName="Xarpus"
      onApply={(_, index) =>
        run.execute({ encounter: 'xarpus', type: 'jump-to-phase', phase: XARPUS_PHASES[index].phase })
      }
    />
  );
}
