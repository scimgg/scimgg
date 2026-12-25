// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EncounterPanel } from '../../../components/EncounterPanel';
import { MechanicsSettings } from '../../../components/MechanicsSettings';
import { MobilePracticeControls } from '../../../components/MobilePracticeControls';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { DEFAULT_PLAYER_CONFIG } from '../../../types/player';
import { DEFAULT_MECHANICS_CONFIG } from '../../../types/simulation';
import { encounterControlsForKind } from '../../modules';
import { encounterSetupControlsForKind } from '../../practiceChrome';
import {
  VERZIK_CONTROLS,
  VERZIK_P3_SPECIALS_KEY,
  VERZIK_PHASE_JUMPS,
  VERZIK_START_KEY,
  VerzikEncounter,
} from '../VerzikEncounter';
import { VerzikSetup, verzikSetupSummary } from '../VerzikSetup';

afterEach(() => {
  cleanup();
});

describe('Verzik mobile Practice', () => {
  it('lists the phase jumps as the mobile phase list and runs the chosen jump', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      mechanics: { [VERZIK_START_KEY]: 'phase-three' },
    });
    const state = engine.getState();
    const controls = encounterControlsForKind('verzik')!;
    const execute = vi.fn();
    render(
      <MobilePracticeControls
        simulationState={state}
        engine={engine}
        mechanicsConfig={engine.getMechanicsConfig()}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={controls.mechanicsToggles}
        debugActions={controls.debugActions}
        onExecuteEncounterCommand={execute}
        exportEncounterGear={() => 'gear'}
        onSetBossHp={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to Practice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Jump to phase' }));
    // The shared phase list, which Mobile lays out as one full-width row per jump under the page title.
    const phases = document.querySelector<HTMLElement>('.osm-tools__practice-content .boss-health-phases');
    expect(phases).not.toBeNull();
    const jumps = within(phases!).getAllByRole('button');
    expect(jumps.map((button) => button.getAttribute('aria-label'))).toEqual(
      Object.values(VERZIK_PHASE_JUMPS).map(({ label, hp }) => `Set Verzik Vitur to ${label} (${hp} HP)`),
    );
    fireEvent.click(within(phases!).getByRole('button', { name: /to Enrage/ }));
    expect(execute).toHaveBeenCalledExactlyOnceWith({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
  });
});

describe('Verzik setup', () => {
  it('lists the Webs start in the fight setup and names it in the summary', () => {
    const onChange = vi.fn();
    render(
      <VerzikSetup
        config={{ ...DEFAULT_MECHANICS_CONFIG, [VERZIK_START_KEY]: 'phase-three' }}
        onChange={onChange}
        surface="rail"
      />,
    );
    fireEvent.click(screen.getByText('Webs'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ [VERZIK_START_KEY]: 'webs' }));
    expect(verzikSetupSummary({ ...DEFAULT_MECHANICS_CONFIG, [VERZIK_START_KEY]: 'webs' })).toBe('Webs');
  });
});

describe('Verzik practice switches', () => {
  const SWITCHES = ['Purple Nylocas', 'P3 Specials'];
  const config = { ...DEFAULT_MECHANICS_CONFIG, ...VERZIK_CONTROLS.defaultMechanicsConfig };
  const controls = encounterControlsForKind('verzik')!;
  /** Each switch's rows on screen, in the order drawn. */
  const drawn = () => screen.queryAllByText((text) => SWITCHES.includes(text)).map(({ textContent }) => textContent);

  it('leaves them out of her own setup control, which draws Start at alone', () => {
    render(<VerzikSetup config={config} onChange={vi.fn()} surface="rail" />);
    expect(screen.getByRole('radiogroup', { name: 'Start at' })).toBeInTheDocument();
    expect(document.querySelector('.mechanics-toggles')!.children).toHaveLength(1);
    expect(drawn()).toEqual([]);
  });

  it('lists them once before the fight, under Mechanics', () => {
    render(
      <EncounterPanel
        encounterKind="verzik"
        displayName="Verzik Vitur"
        description=""
        isAvailable
        playerConfig={DEFAULT_PLAYER_CONFIG}
        encounterEquipment={{}}
        onEquipmentChange={vi.fn()}
        onInventoryChange={vi.fn()}
        onStatsChange={vi.fn()}
        mechanicsConfig={config}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={controls.mechanicsToggles}
        onStart={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(drawn()).toEqual(SWITCHES);
    const mechanics = screen.getByRole('heading', { name: 'Mechanics' }).parentElement!;
    for (const label of SWITCHES) expect(within(mechanics).getByText(label)).toBeInTheDocument();
  });

  it('lists them once in Practice, under Mechanics, on and switchable', () => {
    const onConfigChange = vi.fn();
    render(
      <MechanicsSettings
        variant="practice"
        optionsExpanded
        config={config}
        onConfigChange={onConfigChange}
        mechanicsToggles={controls.mechanicsToggles}
        debugActions={controls.debugActions}
        setupControls={encounterSetupControlsForKind('verzik')}
      />,
    );
    expect(drawn()).toEqual(SWITCHES);
    fireEvent.click(screen.getByText('P3 Specials'));
    expect(onConfigChange).toHaveBeenCalledExactlyOnceWith({ ...config, [VERZIK_P3_SPECIALS_KEY]: false });
  });

  it('lists them once in the mobile Mechanics page', () => {
    const engine = new SimulationEngine({ encounter: new VerzikEncounter(), enableIntro: false });
    render(
      <MobilePracticeControls
        simulationState={engine.getState()}
        engine={engine}
        mechanicsConfig={engine.getMechanicsConfig()}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={controls.mechanicsToggles}
        debugActions={controls.debugActions}
        onExecuteEncounterCommand={vi.fn()}
        exportEncounterGear={() => 'gear'}
        onSetBossHp={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to Practice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mechanics' }));
    expect(drawn()).toEqual(SWITCHES);
  });
});
