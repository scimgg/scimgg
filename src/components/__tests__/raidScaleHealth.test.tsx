// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../core/constants';
import { SimulationEngine } from '../../core/SimulationEngine';
import { encounterControlsForKind } from '../../encounters/modules';
import { RAID_SCALE_KEY } from '../../encounters/raidScale';
import { encounterRegistry } from '../../encounters/registry';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG, type MechanicsConfig, type SimulationState } from '../../types/simulation';
import { EncounterPanel } from '../EncounterPanel';
import { usePracticeControls } from '../hudModel';
import { PracticePane } from '../launcher/PracticePane';
import { MobilePracticeControls } from '../MobilePracticeControls';

/** The hitpoints the setup and Practice show for a boss whose health goes by the raid scale. */

const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
beforeEach(() => {
  arena.config = getArenaConfig();
  arena.unbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  cleanup();
  setArenaConfig(arena.config, arena.unbounded);
});

type Mechanics = Partial<MechanicsConfig>;
const chosen = (scale?: number): Mechanics => (scale === undefined ? {} : { [RAID_SCALE_KEY]: String(scale) });
/** A party and a choice that both come to `scale`. */
const WAYS = [1, 3, 4, 5].flatMap((scale) => [
  { scale, way: 'on Auto with partners', players: scale, choice: undefined },
  { scale, way: 'chosen by a lone player', players: 1, choice: scale },
]);

describe('the setup window', () => {
  const WEBS: Readonly<Record<number, string>> = { 1: '709 HP', 3: '709 HP', 4: '827 HP', 5: '945 HP' };
  const show = (players: number, mechanics: Mechanics, over: Partial<Parameters<typeof EncounterPanel>[0]> = {}) => {
    cleanup();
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
        mechanicsConfig={{ ...DEFAULT_MECHANICS_CONFIG, verzikStart: 'webs', ...mechanics }}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={encounterControlsForKind('verzik')?.mechanicsToggles ?? []}
        partners={Array.from({ length: players - 1 }, (_, index) => ({ slot: index + 1, roleId: 'any' }))}
        onStart={vi.fn()}
        onClose={vi.fn()}
        {...over}
      />,
    );
  };

  it.each(WAYS)('sizes the Webs start at scale $scale, $way', ({ scale, players, choice }) => {
    show(players, chosen(choice));
    expect(screen.getByText(WEBS[scale])).toBeVisible();
  });

  it('goes by the larger of the two, and by the next run over a running fight', () => {
    show(5, chosen(4));
    expect(screen.getByText('945 HP')).toBeVisible();
    show(1, chosen(4), { restartsRunningFight: true, runningRaidScale: 5 });
    expect(screen.getByText('827 HP')).toBeVisible();
  });
});

describe('Practice', () => {
  const JUMPS = {
    verzik: {
      1: ['P2 (2625 HP)', 'Reds (918 HP)', 'P3 (2625 HP)', 'Webs (709 HP)', 'Enrage (525 HP)'],
      3: ['P2 (2625 HP)', 'Reds (918 HP)', 'P3 (2625 HP)', 'Webs (709 HP)', 'Enrage (525 HP)'],
      4: ['P2 (3062 HP)', 'Reds (1071 HP)', 'P3 (3062 HP)', 'Webs (827 HP)', 'Enrage (612 HP)'],
      5: ['P2 (3500 HP)', 'Reds (1225 HP)', 'P3 (3500 HP)', 'Webs (945 HP)', 'Enrage (700 HP)'],
    },
    xarpus: {
      1: ['Base (3750 HP)', 'Enrage (1247 HP)'],
      3: ['Base (3750 HP)', 'Enrage (1247 HP)'],
      4: ['Base (4375 HP)', 'Enrage (1455 HP)'],
      5: ['Base (5000 HP)', 'Enrage (1663 HP)'],
    },
  } as const satisfies Record<string, Record<number, readonly string[]>>;
  type Kind = keyof typeof JUMPS;
  type Scale = keyof (typeof JUMPS)[Kind];
  const KINDS = Object.keys(JUMPS) as Kind[];

  const running = (kind: Kind, mechanics: Mechanics) =>
    new SimulationEngine({ encounter: encounterRegistry.create(kind), enableIntro: false, mechanics });
  /** What the fight publishes with `players` in it: as many partners as the setup counts, and nothing about them. */
  const withPlayers = (engine: SimulationEngine, players: number): SimulationState => ({
    ...engine.getState(),
    ...(players > 1 ? { partners: Array.from({ length: players - 1 }, () => ({})) as never } : {}),
  });

  interface Host {
    readonly engine: SimulationEngine;
    readonly state: SimulationState;
    readonly saved: MechanicsConfig;
    readonly execute?: () => void;
  }
  const common = ({ engine, state, saved, execute = vi.fn() }: Host) => ({
    engine,
    simulationState: state,
    mechanicsConfig: saved,
    onMechanicsConfigChange: vi.fn(),
    onSetBossHp: vi.fn(),
    onExecuteEncounterCommand: execute,
  });
  const togglesOf = (engine: SimulationEngine) =>
    encounterControlsForKind(engine.getEncounterKind())?.mechanicsToggles ?? [];
  function Desktop(host: Host) {
    const { engine, state: simulationState } = host;
    const practice = usePracticeControls({ engine, mechanicsToggles: togglesOf(engine), simulationState });
    return <PracticePane tab="setup" onTabChange={vi.fn()} replaying={false} practice={practice} {...common(host)} />;
  }
  const jumps = () =>
    screen
      .getAllByRole('button')
      .flatMap(
        (button) => button.getAttribute('aria-label')?.match(/^Set (?:Verzik Vitur|Xarpus) to (.+)$/)?.[1] ?? [],
      );

  function shown(host: Host): { desktop: string[]; mobile: string[] } {
    cleanup();
    render(<Desktop {...host} />);
    const desktop = jumps();
    cleanup();
    render(<MobilePracticeControls {...common(host)} mechanicsToggles={togglesOf(host.engine)} debugActions={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Practice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Jump to phase' }));
    return { desktop, mobile: jumps() };
  }

  it.each(
    KINDS.flatMap((kind) => WAYS.map((way) => ({ kind, ...way }))),
  )('names $kind’s jumps by their hitpoints at scale $scale, $way', ({ kind, scale, players, choice }) => {
    const engine = running(kind, chosen(choice));
    const labels = JUMPS[kind][scale as Scale];
    const host = { engine, state: withPlayers(engine, players), saved: engine.getMechanicsConfig() };
    expect(shown(host)).toEqual({ desktop: labels, mobile: labels });
  });

  it.each(KINDS)('keeps %s’s to the running fight when another scale is saved, until the restart', (kind) => {
    const engine = running(kind, chosen(5));
    engine.advanceTick(engine.playerPosition);
    const saved = { ...engine.getMechanicsConfig(), [RAID_SCALE_KEY]: '4' };
    const labels = () => shown({ engine, state: engine.getState(), saved }).desktop;
    expect(labels()).toEqual(JUMPS[kind][5]);
    // As the app hands it to the engine, which takes it up on the restart.
    engine.setMechanicsConfig(saved);
    expect(labels()).toEqual(JUMPS[kind][5]);
    engine.reset();
    expect(labels()).toEqual(JUMPS[kind][4]);
  });

  it.each(
    KINDS.flatMap((kind) => [1, 4, 5].map((scale) => ({ kind, scale }))),
  )('says what the jump to enrage sets: $kind at scale $scale', ({ kind, scale }) => {
    const engine = running(kind, chosen(scale));
    engine.advanceTick(engine.playerPosition);
    const label = shown({ engine, state: engine.getState(), saved: engine.getMechanicsConfig() }).desktop.at(-1);
    engine.queueEncounterCommand({ encounter: kind, type: 'jump-to-phase', phase: 'enrage' });
    engine.advanceTick(engine.playerPosition);
    const boss = engine.getState().npcs.find(({ role }) => role === 'boss');
    expect(label).toBe(`Enrage (${boss?.hp} HP)`);
  });

  it('leaves Olm’s phase chips without a number, which his scale would change', () => {
    const olm = encounterControlsForKind('great_olm')?.bossHpPresets ?? [];
    expect(olm.length).toBeGreaterThan(0);
    expect(olm.every(({ phase }) => phase !== undefined)).toBe(true);
  });
});
