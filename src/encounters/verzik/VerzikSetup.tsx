import { useId, useRef } from 'react';
import { PhasePresetList } from '../../components/BossHealthControl';
import { MechanicsSettings } from '../../components/MechanicsSettings';
import { InfoHint } from '../../components/ui/InfoHint';
import { OsrsNumberInput } from '../../components/ui/OsrsNumberInput';
import { verzikMaxHp } from '../../npcs/verzik/scaling';
import type { MechanicsConfig } from '../../types/simulation';
import type { EncounterSetupControlsProps } from '../practiceChrome';
import type { VerzikPracticePhase } from './commands';
import { readWebsHpPercent, websHp } from './phaseThree';
import {
  readVerzikStart,
  VERZIK_CONTROLS,
  VERZIK_PHASE_JUMPS,
  VERZIK_START_KEY,
  VERZIK_WEBS_HP_KEY,
  verzikJumpHp,
} from './VerzikEncounter';
import './VerzikSetup.css';

const PHASES = Object.keys(VERZIK_PHASE_JUMPS) as VerzikPracticePhase[];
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
  const label = START_CHOICES.find((choice) => choice.value === value)?.label ?? value;
  return value === 'webs' ? `${label} · ${readWebsHpPercent(config[VERZIK_WEBS_HP_KEY])}% HP` : label;
}

const WEBS_HP_INFO = {
  rail: 'Her health when the webs start. She enrages at 20%: start just above it to bring the tornado out during or right after the webs, or at 20% or less to have it from the first tick.',
  practice: 'Her health for the Webs jump and the Webs start. She enrages at 20%.',
} as const;

/** The health Verzik opens the Webs start and jump at. Saved as typed; it never changes the running fight. */
function WebsHealthField({
  config,
  onChange,
  surface,
  raidScale = 1,
}: Pick<EncounterSetupControlsProps, 'config' | 'onChange' | 'surface' | 'raidScale'>) {
  const percent = readWebsHpPercent(config[VERZIK_WEBS_HP_KEY]);
  const fieldId = useId();
  const labelRef = useRef<HTMLDivElement>(null);
  const label = surface === 'rail' ? 'Start Verzik at' : 'Webs at';
  return (
    <div className={`verzik-webs-hp verzik-webs-hp--${surface}`}>
      <div ref={labelRef} className="verzik-webs-hp__label info-hint-region">
        <label htmlFor={fieldId}>{label}</label>
        <InfoHint label={label} text={WEBS_HP_INFO[surface]} hoverRegionRef={labelRef} />
      </div>
      <OsrsNumberInput
        id={fieldId}
        className="verzik-webs-hp__input"
        value={String(percent)}
        min={1}
        max={100}
        fieldWidth={24}
        suffix="%"
        onChange={(event) => {
          const parsed = Number.parseInt(event.target.value, 10);
          if (Number.isInteger(parsed))
            onChange({ ...config, [VERZIK_WEBS_HP_KEY]: String(Math.min(100, Math.max(1, parsed))) });
        }}
      />
      {/* The Practice pane is too narrow for it, and the boss bar shows the hitpoints after a jump. */}
      {surface === 'rail' && (
        <span className="verzik-webs-hp__hitpoints">{websHp(percent, verzikMaxHp(raidScale))} HP</span>
      )}
    </div>
  );
}

export function VerzikSetup({ config, onChange, surface, raidScale = 1, run }: EncounterSetupControlsProps) {
  if (surface === 'rail') {
    const start = startChoice(config);
    return (
      <div className="verzik-setup">
        <MechanicsSettings
          config={{ ...config, [VERZIK_START_KEY]: start }}
          onConfigChange={onChange}
          mechanicsToggles={START_TOGGLES}
          debugActions={[]}
        />
        {start === 'webs' && (
          <WebsHealthField config={config} onChange={onChange} surface="rail" raidScale={raidScale} />
        )}
      </div>
    );
  }
  if (!run) return null;
  const hpPercent = readWebsHpPercent(config[VERZIK_WEBS_HP_KEY]);
  const presets = PHASES.map((phase) => ({
    ...VERZIK_PHASE_JUMPS[phase],
    hp: verzikJumpHp(phase, raidScale, hpPercent),
  }));
  return (
    <div className="verzik-setup">
      <PhasePresetList
        presets={presets}
        bossName="Verzik Vitur"
        onApply={(_, index) => {
          const phase = PHASES[index];
          run.execute({
            encounter: 'verzik',
            type: 'jump-to-phase',
            phase,
            ...(phase === 'webs' ? { hpPercent } : {}),
          });
        }}
      />
      <WebsHealthField config={config} onChange={onChange} surface="practice" />
    </div>
  );
}
