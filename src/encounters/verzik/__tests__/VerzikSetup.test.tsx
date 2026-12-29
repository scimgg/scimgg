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
  VERZIK_START_KEY,
  VERZIK_TARGETS_USER_KEY,
  VERZIK_WEBS_HP_KEY,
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
      [
        ['P2', 2625],
        ['Reds', 918],
        ['P3', 2625],
        ['Webs', 709],
        ['Enrage', 525],
      ].map(([label, hp]) => `Set Verzik Vitur to ${label} (${hp} HP)`),
    );
    fireEvent.click(within(phases!).getByRole('button', { name: /to Enrage/ }));
    expect(execute).toHaveBeenCalledExactlyOnceWith({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
  });

  it('names the jumps by the hitpoints of the fight’s raid scale', () => {
    const config = { ...DEFAULT_MECHANICS_CONFIG, [VERZIK_WEBS_HP_KEY]: '50' };
    const run = { stage: 3, execute: vi.fn(), startedWith: '' };
    render(<VerzikSetup config={config} onChange={vi.fn()} surface="practice" run={run} raidScale={4} />);
    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(names.filter((name) => name?.startsWith('Set '))).toEqual(
      ['P2 (3062 HP)', 'Reds (1071 HP)', 'P3 (3062 HP)', 'Webs (1531 HP)', 'Enrage (612 HP)'].map(
        (jump) => `Set Verzik Vitur to ${jump}`,
      ),
    );
  });

  it('jumps to Webs at the chosen health and saves an edit without touching the fight', () => {
    const onChange = vi.fn();
    const execute = vi.fn();
    const config = { ...DEFAULT_MECHANICS_CONFIG, [VERZIK_WEBS_HP_KEY]: '30' };
    render(
      <VerzikSetup
        config={config}
        onChange={onChange}
        surface="practice"
        run={{ stage: 3, execute, startedWith: '' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Set Verzik Vitur to Webs (788 HP)' }));
    expect(execute).toHaveBeenCalledExactlyOnceWith({
      encounter: 'verzik',
      type: 'jump-to-phase',
      phase: 'webs',
      hpPercent: 30,
    });
    fireEvent.change(screen.getByLabelText('Webs at'), { target: { value: '22' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...config, [VERZIK_WEBS_HP_KEY]: '22' });
    expect(execute).toHaveBeenCalledOnce();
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
    expect(verzikSetupSummary({ ...DEFAULT_MECHANICS_CONFIG, [VERZIK_START_KEY]: 'webs' })).toBe('Webs · 27% HP');
  });

  it('offers her starting health only while Webs is the start', () => {
    const onChange = vi.fn();
    const setup = (start: string, hp?: string, raidScale?: number) => (
      <VerzikSetup
        config={{
          ...DEFAULT_MECHANICS_CONFIG,
          [VERZIK_START_KEY]: start,
          ...(hp === undefined ? {} : { [VERZIK_WEBS_HP_KEY]: hp }),
        }}
        onChange={onChange}
        surface="rail"
        raidScale={raidScale}
      />
    );
    const { rerender } = render(setup('enrage'));
    expect(screen.queryByLabelText('Start Verzik at')).toBeNull();
    rerender(setup('webs'));
    const field = screen.getByLabelText<HTMLInputElement>('Start Verzik at');
    expect(field.value).toBe('27');
    expect(screen.getByText('709 HP')).toBeTruthy();
    fireEvent.change(field, { target: { value: '150' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ [VERZIK_WEBS_HP_KEY]: '100' }));
    rerender(setup('webs', '40'));
    expect(screen.getByText('1050 HP')).toBeTruthy();
    rerender(setup('webs', '40', 5));
    expect(screen.getByText('1400 HP')).toBeTruthy();
  });
});

describe('Verzik practice switches', () => {
  const MECHANICS = ['Purple Nylocas', 'P3 Specials'];
  const SWITCHES = ['Verzik always targets you', ...MECHANICS];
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

  it('keeps targeting beside the selected partners, out of solo setup and Mechanics', () => {
    const onConfigChange = vi.fn();
    const setup = (withPartner: boolean) => (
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
        onMechanicsConfigChange={onConfigChange}
        mechanicsToggles={controls.mechanicsToggles}
        partners={withPartner ? [{ slot: 1, roleId: 'verzik-melee' }] : []}
        onPartnersChange={vi.fn()}
        onStart={vi.fn()}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(setup(false));
    expect(drawn()).toEqual(MECHANICS);
    rerender(setup(true));
    expect(drawn()).toEqual(SWITCHES);
    const party = screen.getByRole('region', { name: 'Simulated partners' });
    const target = within(party).getByRole('checkbox', { name: 'Verzik always targets you' });
    expect(target).toBeChecked();
    fireEvent.click(target);
    expect(onConfigChange).toHaveBeenCalledExactlyOnceWith({ ...config, [VERZIK_TARGETS_USER_KEY]: false });
    const mechanics = screen.getByRole('heading', { name: 'Mechanics' }).parentElement!;
    for (const label of MECHANICS) expect(within(mechanics).getByText(label)).toBeInTheDocument();
  });

  it('shows targeting above Practice Options only with partners in the running fight', () => {
    const onConfigChange = vi.fn();
    const practice = (withPartner: boolean, optionsExpanded = false) => (
      <MechanicsSettings
        variant="practice"
        optionsExpanded={optionsExpanded}
        encounterSnapshot={{
          kind: 'verzik',
          state: withPartner ? { partners: [{ id: 'partner:1' }], raidScale: 2 } : {},
          visuals: {},
        }}
        config={config}
        onConfigChange={onConfigChange}
        mechanicsToggles={controls.mechanicsToggles}
        debugActions={controls.debugActions}
        setupControls={encounterSetupControlsForKind('verzik')}
      />
    );
    const { rerender } = render(practice(false));
    expect(drawn()).toEqual(MECHANICS);
    rerender(practice(true));
    expect(drawn()).toEqual(SWITCHES);
    const target = screen.getByRole('checkbox', { name: 'Verzik always targets you' });
    expect(target).toBeChecked();
    fireEvent.click(target);
    expect(onConfigChange).toHaveBeenCalledExactlyOnceWith({ ...config, [VERZIK_TARGETS_USER_KEY]: false });
    onConfigChange.mockClear();
    rerender(practice(true, true));
    expect(screen.getByRole('checkbox', { name: 'Purple Nylocas' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'P3 Specials' })).toBeChecked();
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
    expect(drawn()).toEqual(MECHANICS);
  });
});
