// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { encounterControlsForKind } from '../../../encounters/modules';
import { SOL_SECTION } from '../../../encounters/solHeredit/controls';
import { SolHereditEncounter } from '../../../encounters/solHeredit/SolHereditEncounter';
import { WardensEncounter } from '../../../encounters/wardens/WardensEncounter';
import type { SetupContextControls } from '../../../types/setupContext';
import type { DamageHistoryEntry } from '../../../types/simulation';
import { deleteSetting, loadSetting } from '../../../util/storage';
import { getByLabel } from '../../__tests__/byLabel';
import { useHudReadouts, usePracticeControls } from '../../hudModel';
import { MobilePracticeControls } from '../../MobilePracticeControls';
import { PracticePane, type PracticePaneProps } from '../PracticePane';

afterEach(() => {
  deleteSetting('practice-options-expanded');
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('starts Options collapsed and remembers explicit changes across a remount', () => {
  const engine = new SimulationEngine({ encounter: new SolHereditEncounter() });
  const args = {
    engine,
    simulationState: engine.getState(),
    mechanicsToggles: encounterControlsForKind('sol_heredit')?.mechanicsToggles ?? [],
  };
  const first = renderHook(() => usePracticeControls(args));
  expect(first.result.current.optionsExpanded).toBe(false);
  act(() => first.result.current.setOptionsExpanded(true));
  expect(loadSetting('practice-options-expanded')).toBe(true);
  first.unmount();
  const second = renderHook(() => usePracticeControls(args));
  expect(second.result.current.optionsExpanded).toBe(true);
  act(() => second.result.current.setOptionsExpanded(false));
  second.unmount();
  expect(renderHook(() => usePracticeControls(args)).result.current.optionsExpanded).toBe(false);
});

// A manual cast ends the interaction but leaves `lastAttackTarget`: the readouts stay on what was cast at.
it.each([
  { label: 'the remembered target once the interaction has ended', attackTarget: null, last: 'add', shown: 'add' },
  { label: 'the boss with no target at all', attackTarget: null, last: null, shown: 'boss' },
  { label: 'the current target over the remembered one', attackTarget: 'boss', last: 'add', shown: 'boss' },
] as const)('reads out $label', ({ attackTarget, last, shown }) => {
  const engine = new SimulationEngine({ encounter: new SolHereditEncounter() });
  const state = engine.getState();
  const sol = state.npcs.find((npc) => npc.role === 'boss');
  if (!sol) throw new Error('Expected Sol');
  const simulationState = {
    ...state,
    npcs: [
      { ...sol, id: 'boss' },
      { ...sol, id: 'add', role: 'npc' as const },
    ],
    attackTarget,
    lastAttackTarget: last,
  };

  const { result } = renderHook(() => useHudReadouts({ simulationState, dpsProjection: null }));

  expect(result.current.targetNpc?.id).toBe(shown);
});

it("counts only the user's hits in the damage readouts, not a simulated partner's", () => {
  const state = new SimulationEngine({ encounter: new SolHereditEncounter() }).getState();
  const boss = state.npcs.find((npc) => npc.role === 'boss');
  if (!boss) throw new Error('Expected Sol');
  const hit = { targetId: boss.id, attackType: 'melee', activePrayer: null, prayedCorrectly: null } as const;
  const own = {
    ...hit,
    tick: 10,
    source: 'PlayerAttack',
    baseDamage: 30,
    effectiveDamage: 30,
    expectedHit: 24,
  } as const;
  const theirs = { ...own, tick: 5, source: 'PartnerAttack', sourceId: 'partner:1', effectiveDamage: 99 } as const;
  const hp = { hpBefore: 100, hpAfter: 70 };
  const readouts = (damageHistory: DamageHistoryEntry[]) => {
    const simulationState = { ...state, currentTick: 20, attackTarget: boss.id, damageHistory };
    const { actualText, expectedText } = renderHook(() => useHudReadouts({ simulationState, dpsProjection: null }))
      .result.current;
    return [actualText, expectedText];
  };

  expect(readouts([{ ...own, ...hp }])).toEqual(['5.00', '4.00']);
  expect(
    readouts([
      { ...theirs, ...hp },
      { ...own, ...hp },
    ]),
  ).toEqual(['5.00', '4.00']);
  expect(readouts([{ ...theirs, ...hp }])).toEqual(['—', '—']);
});

describe('the damage readouts', () => {
  const state = new SimulationEngine({ encounter: new SolHereditEncounter() }).getState();
  const boss = state.npcs.find((npc) => npc.role === 'boss');
  if (!boss) throw new Error('Expected Sol');
  const hit = (tick: number, damage: number, extra: Partial<DamageHistoryEntry> = {}): DamageHistoryEntry => ({
    tick,
    source: 'PlayerAttack',
    targetId: boss.id,
    attackType: 'melee',
    activePrayer: null,
    prayedCorrectly: null,
    baseDamage: damage,
    effectiveDamage: damage,
    hpBefore: 1000,
    hpAfter: 1000 - damage,
    expectedHit: damage,
    ...extra,
  });
  /** Actual and Expected on `currentTick`, with a weapon of `speed` in hand and the hits landed by then. */
  const rates = (history: readonly DamageHistoryEntry[], currentTick: number, speed: number) => {
    const damageHistory = history.filter(({ tick }) => tick <= currentTick);
    const simulationState = {
      ...state,
      currentTick,
      attackTarget: boss.id,
      damageHistory,
      playerAttackSpeed: speed,
    };
    const { actualText, expectedText } = renderHook(() => useHudReadouts({ simulationState, dpsProjection: null }))
      .result.current;
    return [actualText, expectedText];
  };

  it('reads an even swing at its own rate from the first hit on, and between hits', () => {
    // 24 damage every 4 ticks of 0.6 seconds: 10 a second.
    const history = [10, 14, 18, 22, 26].map((tick) => hit(tick, 24));
    for (let tick = 10; tick < 30; tick++) expect(rates(history, tick, 4), `tick ${tick}`).toEqual(['10.00', '10.00']);
    // The sixth hit never comes.
    expect(rates(history, 34, 4)).toEqual(['8.33', '8.33']);
  });

  it('counts the delay of a swing once, however many hits it lands and when', () => {
    // Four hits of a claw special over two ticks: only the first carries the attack's expected damage.
    const claw = (tick: number) => [
      hit(tick, 12, { expectedHit: 24 }),
      hit(tick, 6, { expectedHit: undefined }),
      hit(tick + 1, 3, { expectedHit: undefined }),
      hit(tick + 1, 3, { expectedHit: undefined }),
    ];
    const history = [...claw(10), ...claw(14)];
    expect(rates(history, 11, 4)).toEqual(['10.00', '10.00']);
    expect(rates(history, 15, 4)).toEqual(['10.00', '10.00']);
  });

  it('gives each swing of mixed speeds its own delay', () => {
    // 5 ticks, then 4, then 3: 12 in all, for 72 damage.
    const history = [hit(10, 30), hit(15, 24), hit(19, 18)];
    expect(rates(history, 10, 5)).toEqual(['10.00', '10.00']);
    expect(rates(history, 15, 4)).toEqual(['10.00', '10.00']);
    expect(rates(history, 19, 3)).toEqual(['10.00', '10.00']);
  });

  it('leaves out damage with no expectation of its own: burns, poison, recoil and Vengeance', () => {
    const typeless = { attackType: 'typeless', expectedHit: undefined } as const;
    const history = [hit(8, 75, typeless), hit(10, 24), hit(11, 10, typeless), hit(14, 24)];
    expect(rates(history, 9, 4)).toEqual(['—', '—']);
    for (const tick of [10, 12, 14]) expect(rates(history, tick, 4), `tick ${tick}`).toEqual(['10.00', '10.00']);
  });

  /** An attack's opening hit as recorded now: launched on `launchTick` at `intervalTicks`, landing `flight` ticks later. */
  const attack = (launchTick: number, intervalTicks: number, damage: number, flight = 1, extra = {}) =>
    hit(launchTick + flight, damage, { attackCycle: { launchTick, intervalTicks }, ...extra });

  it('times each attack by the interval it launched with, whatever is in hand or in the air now', () => {
    // A 5-tick bow lands 3 ticks out, then a 4-tick whip at once: 72 damage in 12 ticks, 10 a second.
    const history = [attack(10, 5, 30, 3), attack(15, 4, 24), attack(19, 3, 18)];
    // The whip's first hit is in the air and its speed already in the frame: the bow's own 5 ticks still hold.
    expect(rates(history, 15, 4)).toEqual(['10.00', '10.00']);
    expect(rates(history, 16, 5)).toEqual(['10.00', '10.00']);
    expect(rates(history, 20, 7)).toEqual(['10.00', '10.00']);
  });

  it('orders attacks by launch when a slow projectile lands after the next one', () => {
    const history = [attack(15, 4, 24, 0), attack(10, 5, 30, 6)];
    expect(rates(history, 16, 4)).toEqual(['10.00', '10.00']);
  });

  it("takes Blood Moon's faster attack at the 3 ticks it took", () => {
    const history = [attack(10, 3, 18), attack(13, 4, 24), attack(17, 3, 18)];
    for (const tick of [11, 14, 18, 20]) expect(rates(history, tick, 4), `tick ${tick}`).toEqual(['10.00', '10.00']);
  });

  it('leaves out the time spent on another target', () => {
    const elsewhere = { targetId: 'another' };
    const history = [
      attack(10, 4, 24),
      attack(14, 4, 24),
      ...[18, 22, 26, 30].map((tick) => attack(tick, 4, 99, 1, elsewhere)),
      attack(34, 4, 24),
    ];
    for (const tick of [15, 19, 28, 35]) expect(rates(history, tick, 4), `tick ${tick}`).toEqual(['10.00', '10.00']);
  });

  it('counts an attack once that hits this target and others', () => {
    const both = (tick: number) => [attack(tick, 4, 24), attack(tick, 4, 50, 1, { targetId: 'another' })];
    expect(rates([...both(10), ...both(14)], 15, 4)).toEqual(['10.00', '10.00']);
  });

  it("rates a thrall alone at the thrall's own speed", () => {
    const thrall = { via: 'thrall', creditedToId: 'player' } as const;
    const recorded = [10, 14, 18].map((tick) => attack(tick, 4, 2.4, 1, thrall));
    // Without an interval of its own, as in an old recording, the weapon in hand still has no say.
    const old = [11, 15, 19].map((tick) => hit(tick, 2.4, thrall));
    for (const history of [recorded, old]) expect(rates(history, 19, 7)).toEqual(['1.00', '1.00']);
  });

  it("ends a thrall's time on the target when the player turns to another", () => {
    const thrall = { via: 'thrall', creditedToId: 'player' } as const;
    const elsewhere = [14, 18, 22, 26].map((tick) => attack(tick, 4, 99, 1, { targetId: 'another' }));
    // The thrall expired after one hit, and four ticks is all it took; the player's two attacks took eight.
    const expired = [attack(10, 4, 24), attack(10, 4, 3, 1, thrall), ...elsewhere, attack(30, 4, 24)];
    expect(rates(expired, 31, 4)).toEqual(['10.63', '10.63']);
    // One that comes back with the player has the time between left out too.
    const back = [...expired, attack(30, 4, 3, 1, thrall)];
    expect(rates(back, 31, 4)).toEqual(['11.25', '11.25']);
  });

  it.each([0, Number.NaN, undefined])('rates an old recording whose frame has the speed %s at four ticks', (speed) => {
    const history = [10, 14].map((tick) => hit(tick, 24));
    expect(rates(history, 14, speed as number)).toEqual(['10.00', '10.00']);
  });

  it('reads a history that replaces another of the same length on the same target', () => {
    const simulationState = (damage: number) => ({
      ...state,
      currentTick: 15,
      attackTarget: boss.id,
      damageHistory: [attack(10, 4, damage), attack(14, 4, damage)],
    });
    const { result, rerender } = renderHook(
      ({ damage }) => useHudReadouts({ simulationState: simulationState(damage), dpsProjection: null }),
      { initialProps: { damage: 24 } },
    );
    expect(result.current.actualText).toBe('10.00');
    rerender({ damage: 12 });
    expect(result.current.actualText).toBe('5.00');
  });

  it("adds a thrall's damage without giving its attack the player's delay", () => {
    const thrall = { via: 'thrall', creditedToId: 'player' } as const;
    const history = [hit(10, 24), hit(13, 6, thrall), hit(14, 24)];
    expect(rates(history, 13, 4)).toEqual(['12.50', '12.50']);
  });
});

it('routes pinned whole-fight restart separately and removes it during playback', () => {
  const { props, view } = setup();
  const onRestart = vi.fn();
  view.rerender(<PracticePane {...props} onRestart={onRestart} />);
  const restart = screen.getByRole('button', { name: 'Restart fight' });
  const shortcut = within(restart).getByText('Ctrl+R');
  expect(shortcut.tagName).toBe('KBD');
  expect(shortcut).toHaveAttribute('aria-hidden', 'true');
  fireEvent.click(restart);
  expect(onRestart).toHaveBeenCalledOnce();
  view.rerender(<PracticePane {...props} onRestart={onRestart} restoring />);
  expect(screen.getByRole('button', { name: 'Restart fight' })).toBeDisabled();
  view.rerender(<PracticePane {...props} onRestart={onRestart} replaying />);
  expect(screen.queryByRole('button', { name: 'Restart fight' })).toBeNull();
  expect(screen.queryByText('Ctrl+R')).toBeNull();
});

function setup() {
  const engine = new SimulationEngine({ encounter: new SolHereditEncounter() });
  const simulationState = engine.getState();
  const controls = encounterControlsForKind('sol_heredit');
  const props: PracticePaneProps = {
    tab: 'setup',
    onTabChange: vi.fn(),
    replaying: false,
    engine,
    simulationState,
    mechanicsConfig: engine.getMechanicsConfig(),
    onMechanicsConfigChange: vi.fn(),
    onSetBossHp: vi.fn(),
    onExecuteEncounterCommand: vi.fn(),
    practice: {
      optionsExpanded: true,
      setOptionsExpanded: vi.fn(),
      bossNpc: simulationState.npcs.find((npc) => npc.role === 'boss'),
      bossHpPresets: controls?.bossHpPresets ?? [],
      inFightMechanicsToggles: controls?.mechanicsToggles ?? [],
      hasPracticeControls: true,
    },
  };
  let availableHeight = 200;
  let contentHeight = 600;
  let resize = () => {};
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  const isBody = (element: HTMLElement) => element.classList.contains('launcher-pane__body--setup');
  const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isBody(this) ? contentHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isBody(this) ? availableHeight - (document.querySelector('.launcher-sections') ? 24 : 0) : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('launcher-sections') ? 24 : 0;
  });
  // The Sol fixture's three stops: its fight setup, Sol's own section (as the Inferno names Zuk's),
  // and the aids.
  const offsets: Record<string, number> = { fightSetup: 0, [`section:${SOL_SECTION}`]: 200, assists: 400 };
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return offsets[this.dataset.practiceGroup ?? ''] ?? 0;
  });
  const positions = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const body = document.querySelector<HTMLElement>('.launcher-pane__body--setup');
    const top = this.dataset.practiceGroup ? offsets[this.dataset.practiceGroup] - (body?.scrollTop ?? 0) : 0;
    return new DOMRect(0, top, 200, 100);
  });
  const view = render(<PracticePane {...props} />);
  const body = document.querySelector<HTMLElement>('.launcher-pane__body--setup');
  if (!body) throw new Error('missing Setup body');
  for (const group of body.querySelectorAll('[data-practice-group]')) {
    Object.defineProperty(group, 'offsetParent', { configurable: true, value: body });
  }
  return {
    props,
    view,
    body,
    height,
    positions,
    observe,
    disconnect,
    resize: (height: number) => {
      availableHeight = height;
      act(() => resize());
    },
    contentHeight: (height: number) => {
      contentHeight = height;
    },
    rerender: (next: Partial<PracticePaneProps>) => view.rerender(<PracticePane {...props} {...next} />),
  };
}

it('keeps the launcher pane close icon named without a hover hint', () => {
  vi.useFakeTimers();
  const { props, view } = setup();
  view.rerender(<PracticePane {...props} onClose={vi.fn()} />);
  const button = getByLabel('button', 'Close Practice');
  expect(button).not.toHaveAttribute('title');
  fireEvent.pointerEnter(button, { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole('tooltip')).toBeNull();
});

describe('Practice Setup measurement', () => {
  it('keeps checkpoint controls out of both normal Practice tabs', () => {
    const { view, props } = setup();
    for (const tab of ['setup', 'stats'] as const) {
      view.rerender(<PracticePane {...props} tab={tab} />);
      expect(screen.queryByRole('button', { name: /Back .* ticks/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Set start here' })).toBeNull();
    }
    view.rerender(<PracticePane {...props} replaying />);
    expect(getByLabel('button', 'Setup')).toHaveAttribute('aria-disabled', 'true');
  });
  it('ignores tick-changing data but remeasures body and content resizes, excluding the nav height', () => {
    const { props, view, body, height, positions, observe, disconnect, resize, rerender } = setup();
    expect(getByLabel('button', 'Fight')).toBeTruthy();
    expect(observe).toHaveBeenCalledWith(body);
    expect(observe).toHaveBeenCalledWith(document.querySelector('.practice-panel'));
    height.mockClear();
    positions.mockClear();
    rerender({
      simulationState: { ...props.simulationState, currentTick: 1 },
      practice: { ...props.practice, bossNpc: props.practice.bossNpc && { ...props.practice.bossNpc, hp: 123 } },
    });
    expect(height).not.toHaveBeenCalled();
    expect(positions).not.toHaveBeenCalled();
    resize(800);
    expect(height).toHaveBeenCalled();
    expect(document.querySelector('.launcher-sections')).toBeNull();
    resize(200);
    expect(document.querySelector('.launcher-sections')).not.toBeNull();
    // It would overflow only WITH the 24px nav: that must not keep the nav mounted.
    resize(610);
    expect(document.querySelector('.launcher-sections')).toBeNull();
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('remeasures disclosure and section-list changes without waiting for a resize', () => {
    const { props, height, rerender, contentHeight } = setup();
    height.mockClear();
    contentHeight(150);
    rerender({ practice: { ...props.practice, optionsExpanded: false } });
    expect(height).toHaveBeenCalled();
    expect(document.querySelector('.launcher-sections')).toBeNull();
    contentHeight(600);
    height.mockClear();
    rerender({ practice: { ...props.practice, inFightMechanicsToggles: [] } });
    expect(height).toHaveBeenCalled();
    expect(document.querySelector('.launcher-sections')).toBeNull();
  });

  it('keeps a chosen section through its own scroll and layout changes, then follows manual scrolling', () => {
    const { body, height, resize } = setup();
    const nav = within(document.querySelector('.launcher-sections') as HTMLElement);
    const mechanics = nav.getByRole('button', { name: SOL_SECTION });
    fireEvent.click(mechanics);
    expect(body.scrollTop).toBe(200);
    // The browser may clamp the requested jump before dispatching its scroll event.
    body.scrollTop = 424;
    height.mockClear();
    fireEvent.scroll(body);
    expect(mechanics.getAttribute('aria-pressed')).toBe('true');
    expect(height).not.toHaveBeenCalled();
    resize(200);
    expect(mechanics.getAttribute('aria-pressed')).toBe('true');
    fireEvent.scroll(body);
    expect(nav.getByRole('button', { name: 'Aids' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Reset to defaults in Practice', () => {
  const context = (isDefault: boolean, onReset?: () => () => void): SetupContextControls => ({
    mode: onReset ? 'saved' : 'tutorial',
    isDefault,
    ...(onReset ? { onReset } : {}),
  });

  it('ends the Setup tab while there is something to reset, with its Undo kept across a look at Stats', () => {
    const { props, view } = setup();
    const undo = vi.fn();
    const onReset = vi.fn(() => undo);
    const body = () => within(document.querySelector<HTMLElement>('.practice-panel') as HTMLElement);
    view.rerender(<PracticePane {...props} setupContext={context(true, onReset)} />);
    expect(body().queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
    view.rerender(<PracticePane {...props} setupContext={context(false)} />);
    expect(body().queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
    view.rerender(<PracticePane {...props} setupContext={context(false, onReset)} />);
    fireEvent.click(body().getByRole('button', { name: 'Reset to defaults' }));
    expect(onReset).toHaveBeenCalledOnce();
    view.rerender(<PracticePane {...props} setupContext={context(true, onReset)} />);
    expect(body().getByText('Defaults restored')).toBeInTheDocument();
    view.rerender(<PracticePane {...props} tab="stats" setupContext={context(true, onReset)} />);
    view.rerender(<PracticePane {...props} setupContext={context(true, onReset)} />);
    fireEvent.click(body().getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledOnce();
    expect(body().queryByText('Defaults restored')).toBeNull();
  });

  it('closes the mobile overview with a reset row whose Undo is the whole row', () => {
    const engine = new SimulationEngine({ encounter: new SolHereditEncounter() });
    const controls = encounterControlsForKind('sol_heredit');
    const undo = vi.fn();
    const onReset = vi.fn(() => undo);
    const props = {
      simulationState: engine.getState(),
      engine,
      mechanicsConfig: engine.getMechanicsConfig(),
      onMechanicsConfigChange: vi.fn(),
      mechanicsToggles: controls?.mechanicsToggles ?? [],
      debugActions: [],
      onExecuteEncounterCommand: vi.fn(),
      onSetBossHp: vi.fn(),
      onRestart: vi.fn(),
    };
    const view = render(<MobilePracticeControls {...props} setupContext={context(false, onReset)} />);
    fireEvent.click(getByLabel('button', 'Back to Practice'));
    const rows = () =>
      Array.from(document.querySelectorAll('.osm-tools__groups > button')).map((row) => row.textContent);
    expect(rows().at(-1)).toBe('Reset to defaults');
    expect(rows().at(-2)).toBe('Restart fight');
    fireEvent.click(getByLabel('button', 'Reset to defaults'));
    view.rerender(<MobilePracticeControls {...props} setupContext={context(true, onReset)} />);
    expect(rows().at(-1)).toBe('Defaults restoredUndo');
    fireEvent.click(getByLabel('button', 'Undo reset to defaults'));
    expect(undo).toHaveBeenCalledOnce();
    view.rerender(<MobilePracticeControls {...props} setupContext={context(true)} />);
    expect(rows().at(-1)).toBe('Restart fight');
  });
});

describe('a setup choice that waits for a restart', () => {
  const NOTE = 'On restart';
  const toggles = encounterControlsForKind('wardens')?.mechanicsToggles ?? [];

  it('is noted on the desktop pane, once at the head when the whole section waits', () => {
    const { props, view } = setup();
    const engine = new SimulationEngine({ encounter: new WardensEncounter(1) });
    const running = {
      ...props,
      engine,
      simulationState: engine.getState(),
      practice: { ...props.practice, inFightMechanicsToggles: toggles },
    };
    const saved = engine.getMechanicsConfig();
    view.rerender(<PracticePane {...running} mechanicsConfig={{ ...saved, wardensStart: '5' }} />);
    expect(screen.getByText(NOTE).closest('.mechanics-choice')).toContainElement(
      screen.getByRole('radiogroup', { name: 'Starting rows' }),
    );
    view.rerender(
      <PracticePane {...running} mechanicsConfig={{ ...saved, wardensInsanity: true, wardensDehydration: true }} />,
    );
    expect(screen.getByText(NOTE).closest('h3')).toHaveTextContent('Invocations');
    view.rerender(<PracticePane {...running} mechanicsConfig={{ ...saved, wardensRaidLevel: '450' }} />);
    expect(screen.getByText(NOTE).closest('.mechanics-choice')).toContainElement(
      screen.getByRole('slider', { name: 'Raid level' }),
    );
    view.rerender(<PracticePane {...running} mechanicsConfig={saved} />);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('is noted in Mobile Practice, and cleared by the restart that takes it up', () => {
    const engine = new SimulationEngine({ encounter: new WardensEncounter(1) });
    const saved = engine.getMechanicsConfig();
    const pane = (mechanicsConfig = saved) => (
      <MobilePracticeControls
        simulationState={engine.getState()}
        mechanicsConfig={mechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={toggles}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        onSetBossHp={vi.fn()}
      />
    );
    const view = render(pane());
    fireEvent.click(getByLabel('button', 'Back to Practice'));
    fireEvent.click(getByLabel('button', 'Starting rows'));
    expect(screen.queryByText(NOTE)).toBeNull();
    engine.advanceTick(engine.getState().playerPosition);
    const changed = { ...saved, wardensStart: '5' };
    engine.setMechanicsConfig(changed);
    view.rerender(pane(changed));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    engine.reset();
    view.rerender(pane(changed));
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
