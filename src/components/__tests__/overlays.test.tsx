// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, type ReactNode, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayTimelineProvider } from '../../contexts/DisplayTimelineContext';
import { ReplayFrameProvider } from '../../contexts/ReplayFrameContext';
import { ReplayPresentationProvider } from '../../contexts/ReplayPresentationContext';
import { TickProgressProvider } from '../../contexts/TickProgressContext';
import type { GameEvent, XpSkill } from '../../core/events/types';
import type { ReplayDisplayFrame } from '../../core/ReplayRecorder';
import { ReplayFrameStore } from '../../core/replayFrameStore';
import { resolveReplayZukSetTimerPosition } from '../../core/replayPresentation';
import { SimulationEngine } from '../../core/SimulationEngine';
import { TickProgressStore } from '../../core/tickProgressStore';
import { DEFAULT_PLUGIN_KEYBINDS } from '../../data/pluginKeybinds';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import { VERZIK_ACTOR_ID } from '../../encounters/verzik/constants';
import { VERZIK_START_KEY, VerzikEncounter } from '../../encounters/verzik/VerzikEncounter';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { freshReplayCapture, NOT_RECORDED } from '../../replay/format/capture';
import { ReplayPresentationStateSchema } from '../../replay/format/presentationFormat';
import { validPresentationSample } from '../../test/helpers/replayFixtures';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { type Coordinate, type NpcState, OSRS_TICK_MS, type SimulationState } from '../../types/simulation';
import { DEFAULT_VISUAL_TICKS_OPTIONS, type VisualTicksOptions } from '../../types/visualTicks';
import { ZUK_SET_PERIOD_TICKS, type ZukSetTimerState } from '../../types/zukSetTimer';
import { BossHealthBarOverlay } from '../BossHealthBarOverlay';
import { DetailedDpsOverlay } from '../DetailedDpsOverlay';
import { ORB_CIRCLE_SIZE } from '../minimapOrbGeometry';
import { PackImage } from '../PackImage';
import { PrayerFlickOverlay } from '../PrayerFlickOverlay';
import { PrayerOrbFlickSweep } from '../PrayerOrbFlickSweep';
import { PRAYER_FLICK_BARS } from '../prayerFlick';
import { prayerFlickTimeline } from '../prayerFlickTimeline';
import { PanelSnapRegistryProvider } from '../snap/PanelSnapRegistry';
import { TooltipProvider } from '../Tooltip';
import { VisualTicksOverlay } from '../VisualTicksOverlay';
import { XpDropOverlay } from '../XpDropOverlay';
import { XpDropProjection } from '../xpDrops';
import { ZukSetTimerOverlay, zukSetTimerUrgency } from '../ZukSetTimerOverlay';

const TRANSPARENT_PIXEL_DATA_URI = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

describe('PackImage', () => {
  it('renders an img with provided src and spreads additional props', () => {
    const { container } = render(
      <PackImage src="/test.png" alt="test image" className="pack-img" data-testid="pack-image" />,
    );

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe('/test.png');
    expect(img!.getAttribute('alt')).toBe('test image');
    expect(img!.className).toBe('pack-img');
    expect(img!.getAttribute('data-testid')).toBe('pack-image');
  });

  it('forwards ref to img element', () => {
    const ref = createRef<HTMLImageElement>();

    render(<PackImage ref={ref} src="/test.png" alt="test" />);

    expect(ref.current).toBeInstanceOf(HTMLImageElement);
    expect(ref.current?.getAttribute('src')).toBe('/test.png');
  });

  describe('error fallback behavior', () => {
    it('switches to fallback src when primary src fails', () => {
      const onError = vi.fn();
      const { container } = render(
        <PackImage src="/broken.png" fallback="/fallback.png" alt="test" onError={onError} />,
      );

      const img = container.querySelector('img')!;
      fireEvent.error(img);

      expect(img.getAttribute('src')).toBe('/fallback.png');
      expect(img.style.opacity).toBe('');
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('hides image and uses transparent pixel when no fallback is provided', () => {
      const onError = vi.fn();
      const { container } = render(<PackImage src="/broken.png" alt="test" onError={onError} />);

      const img = container.querySelector('img')!;
      fireEvent.error(img);

      expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL_DATA_URI);
      expect(img.style.opacity).toBe('0');
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('hides image when fallback also fails', () => {
      const onError = vi.fn();
      const { container } = render(
        <PackImage src="/broken.png" fallback="/also-broken.png" alt="test" onError={onError} />,
      );

      const img = container.querySelector('img')!;

      fireEvent.error(img);
      expect(img.getAttribute('src')).toBe('/also-broken.png');
      expect(img.style.opacity).toBe('');

      fireEvent.error(img);
      expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL_DATA_URI);
      expect(img.style.opacity).toBe('0');
      expect(onError).toHaveBeenCalledTimes(2);
    });
  });

  it('resets error state when src changes', () => {
    const { container, rerender } = render(<PackImage src="/broken.png" fallback="/fallback.png" alt="test" />);

    const img = container.querySelector('img')!;

    fireEvent.error(img);
    fireEvent.error(img);

    expect(img.getAttribute('src')).toBe(TRANSPARENT_PIXEL_DATA_URI);
    expect(img.style.opacity).toBe('0');

    rerender(<PackImage src="/new-image.png" fallback="/new-fallback.png" alt="test" />);

    expect(img.getAttribute('src')).toBe('/new-image.png');
    expect(img.style.opacity).toBe('');

    fireEvent.error(img);
    expect(img.getAttribute('src')).toBe('/new-fallback.png');
    expect(img.style.opacity).toBe('');
  });
});

type BossHealthBarTestProps = {
  enabled: boolean;
  showName: boolean;
  showValues: boolean;
  showPercentage: boolean;
  beta?: boolean;
  width?: number;
};

const BOSS_BASE_PROPS: BossHealthBarTestProps = {
  enabled: true,
  showName: true,
  showValues: true,
  showPercentage: true,
};

interface NpcFixture {
  id: string;
  archetypeId: string;
  role: 'boss' | 'minion' | 'npc';
  hp: number;
  maxHp: number;
}

function makeNpc(fixture: NpcFixture): NpcState {
  return fixture as unknown as NpcState;
}

function makeSimulationState(npcs: NpcState[], attackTarget: string | null = null): SimulationState {
  return { attackTarget, npcs } as unknown as SimulationState;
}

function renderBossHealthBar(simulationState: SimulationState, props: Partial<BossHealthBarTestProps> = {}) {
  // The overlay reads the live UI scale from TooltipContext (it feeds
  // DraggablePanel's layoutScale), so the provider has to wrap it.
  return render(<BossHealthBarOverlay {...BOSS_BASE_PROPS} {...props} simulationState={simulationState} />, {
    wrapper: TooltipProvider,
  });
}

describe('BossHealthBarOverlay', () => {
  it('renders nothing when disabled', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState, { enabled: false });

    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when enabled without a boss or target', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'minion', archetypeId: 'voidFlare', role: 'minion', hp: 10, maxHp: 10 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.firstChild).toBeNull();
  });

  it('renders the boss health bar with the derived boss name', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector('.boss-hp')).not.toBeNull();
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Yama');
    // A browser page translation rewriting text nodes React owns tears the live HUD down
    // mid-render, and the name and readout change through the fight.
    expect(container.querySelector('.boss-hp')?.getAttribute('translate')).toBe('no');
  });

  it('stays on the NPC an encounter names for it, under that name, whatever the player attacks, teal while it says so', () => {
    const doom = {
      ...makeNpc({ id: 'doom-boss', archetypeId: 'doom', role: 'boss', hp: 425, maxHp: 500 }),
      hudName: 'Doom of Mokhaiotl (Level 8)',
      hudShieldBar: true,
    } as NpcState;
    const larva = makeNpc({ id: 'larva', archetypeId: 'doom_larva', role: 'minion', hp: 1, maxHp: 1 });
    const { container } = renderBossHealthBar(makeSimulationState([larva, doom], 'larva'));
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Doom of Mokhaiotl (Level 8)');
    expect(container.querySelector('.boss-hp__values')?.textContent).toBe('425/500');
    expect(container.querySelector('.boss-hp__fill--shield')).not.toBeNull();
  });

  it('widens for the whole name again when his health changes to a wider readout', () => {
    // A shield's 500/500 is wider than his own 675/675: the name lost its end to it.
    let lost = 0;
    const content = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => 100 + lost);
    const box = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    const at = (hp: number) =>
      makeSimulationState([
        {
          ...makeNpc({ id: 'doom-boss', archetypeId: 'doom', role: 'boss', hp, maxHp: hp }),
          hudName: 'Doom of Mokhaiotl (Level 8)',
        } as NpcState,
      ]);
    const bar = (state: SimulationState) => (
      <BossHealthBarOverlay enabled simulationState={state} showName showValues showPercentage />
    );
    const { container, rerender } = render(bar(at(675)));
    const panel = () => container.querySelector<HTMLElement>('[data-tutorial="boss-health-bar-panel"]')!;
    const before = Number.parseFloat(panel().style.width);
    lost = 6;
    rerender(bar(at(500)));
    const after = Number.parseFloat(panel().style.width);
    content.mockRestore();
    box.mockRestore();
    expect(after).toBe(before + 6);
  });

  it('displays encounter progress when it has been assigned to the boss bar', () => {
    const simulationState = makeSimulationState([
      {
        ...makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 1697, maxHp: 1697 }),
        healthBarVitals: { hp: 125, maxHp: 370 },
      },
    ]);

    const { container } = renderBossHealthBar(simulationState);
    expect(container.querySelector('.boss-hp__values')?.textContent).toBe('125/370');
  });

  it('marks a beta encounter beside the boss name, and only beside the name', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'zuk', role: 'boss', hp: 1200, maxHp: 1500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState, { beta: true });
    const info = container.querySelector('.boss-hp__info');
    expect(info?.querySelector('.boss-hp__name')?.textContent).toBe('Zuk');
    expect(info?.querySelector('.status-badge--compact')?.textContent).toBe('Beta');

    // The marker annotates the name: hiding the name hides the marker with it.
    const nameless = renderBossHealthBar(simulationState, { beta: true, showName: false });
    expect(nameless.container.querySelector('.status-badge')).toBeNull();

    const finished = renderBossHealthBar(simulationState);
    expect(finished.container.querySelector('.status-badge')).toBeNull();
  });

  it('drops the percentage from the narrow mobile bar while values are shown, so the name fits', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 833, maxHp: 2500 }),
    ]);

    const mobile = renderBossHealthBar(simulationState, { width: 150 });
    expect(mobile.container.querySelector('.boss-hp__values')?.textContent).toBe('833/2500');
    expect(mobile.container.querySelector('.boss-hp__pct')).toBeNull();

    // Percentage alone still shows; the desktop bar keeps both.
    const pctOnly = renderBossHealthBar(simulationState, { width: 150, showValues: false });
    expect(pctOnly.container.querySelector('.boss-hp__pct')?.textContent).toBe('33.3%');
    const desktop = renderBossHealthBar(simulationState);
    expect(desktop.container.querySelector('.boss-hp__pct')?.textContent).toBe('33.3%');
  });

  it('renders snake-case boss identifiers as spaced names', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 1500, maxHp: 1500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Yama');
  });

  it('picks the attack target over the boss when both are present', () => {
    const simulationState = makeSimulationState(
      [
        makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
        makeNpc({ id: 'target', archetypeId: 'voidFlare', role: 'minion', hp: 8, maxHp: 10 }),
      ],
      'target',
    );

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Void Flare');
  });

  it('falls back to the boss when attack target is unset', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
      makeNpc({ id: 'target', archetypeId: 'voidFlare', role: 'minion', hp: 8, maxHp: 10 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Yama');
  });

  it('shows a boss from its spawn tick, not from the earlier tick it was added', () => {
    // Wave 69's intro adds TzKal-Zuk at C-8; his spawn tick is control C, when the game opens his bar.
    const zuk = { ...makeNpc({ id: 'zuk', archetypeId: 'zuk', role: 'boss', hp: 1200, maxHp: 1200 }), spawnTick: 37 };
    const atTick = (currentTick: number) => ({ ...makeSimulationState([zuk]), currentTick });

    const { container, rerender } = renderBossHealthBar(atTick(29));
    expect(container.firstChild).toBeNull();
    rerender(<BossHealthBarOverlay {...BOSS_BASE_PROPS} simulationState={atTick(37)} />);
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Zuk');
  });

  it('uses the remembered target while walking and reads each replay snapshot independently', () => {
    const state = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'zuk', role: 'boss', hp: 1000, maxHp: 1500 }),
      makeNpc({ id: 'ranger', archetypeId: 'ranger', role: 'minion', hp: 80, maxHp: 100 }),
    ]);
    const { container, rerender } = renderBossHealthBar({ ...state, lastAttackTarget: 'ranger' });
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Ranger');
    expect(container.querySelector('.boss-hp__values')?.textContent).toBe('80/100');

    rerender(<BossHealthBarOverlay {...BOSS_BASE_PROPS} simulationState={{ ...state, lastAttackTarget: null }} />);
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Zuk');
  });

  it.each([0, 80])('falls back from a dead or missing remembered target (hp=%i)', (hp) => {
    const state = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'zuk', role: 'boss', hp: 1000, maxHp: 1500 }),
      makeNpc({ id: 'ranger', archetypeId: 'ranger', role: 'minion', hp, maxHp: 100 }),
    ]);
    const { container } = renderBossHealthBar({ ...state, lastAttackTarget: hp === 0 ? 'ranger' : 'missing' });
    expect(container.querySelector('.boss-hp__name')?.textContent).toBe('Zuk');
  });

  it('shows the full-health P3 at once after a practice jump replaces a targeted P2', () => {
    // Verzik's P3 jump replaces the fight directly: no P2 stand-in under the old target id.
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
    });
    engine.applyAction({ type: 'attackTarget', targetId: VERZIK_ACTOR_ID });
    engine.advanceTick(engine.getState().playerPosition);
    const before = renderBossHealthBar(engine.getState());
    expect(before.container.querySelector('.boss-hp__values')?.textContent).toBe('2625/2625');
    before.unmount();
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' });
    engine.advanceTick(engine.getState().playerPosition);
    const state = engine.getState();
    expect(state.npcs.map(({ npcTypeId, hp }) => [npcTypeId, hp])).toEqual([[8374, 2625]]);
    expect(renderBossHealthBar(state).container.querySelector('.boss-hp__values')?.textContent).toBe('2625/2625');
  });

  it('shows no bar for a non-boss stand-in once the remembered target is cleared', () => {
    const state = makeSimulationState([
      makeNpc({ id: 'stand-in', archetypeId: 'verzik_vitur', role: 'npc', hp: 1, maxHp: 1 }),
    ]);
    expect(renderBossHealthBar({ ...state, lastAttackTarget: null }).container.firstChild).toBeNull();
  });

  it('shows values and percentage for the selected target', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector('.boss-hp__values')?.textContent).toBe('250/500');
    expect(container.querySelector('.boss-hp__pct')?.textContent).toBe('50.0%');
  });

  it('hides name values and percentage independently', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState, {
      showName: false,
      showValues: false,
      showPercentage: false,
    });

    expect(container.querySelector('.boss-hp__name')).toBeNull();
    expect(container.querySelector('.boss-hp__values')).toBeNull();
    expect(container.querySelector('.boss-hp__pct')).toBeNull();
  });

  it('sets the fill width from the health ratio', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    expect(container.querySelector<HTMLElement>('.boss-hp__fill')?.style.width).toBe('50%');
  });

  // The slot is computed for the frame at the bar's scaled size; the registry must take it as it is.
  // Projected again from the unscaled 208 box, a centered bar at 1.5x landed at x 1074, not 1124.
  it('opens in its slot at 1.5x and 2x through the panel registry, centered, not projected twice', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);
    const bar = (overlayScale: number) => (
      <PanelSnapRegistryProvider>
        <BossHealthBarOverlay
          {...BOSS_BASE_PROPS}
          simulationState={simulationState}
          overlayScale={overlayScale}
          defaultSlot={{ scene: { x: 0, y: 0, width: 2560, height: 1800 }, row: null, zoom: overlayScale }}
          viewportWidth={2560}
          viewportHeight={1800}
        />
      </PanelSnapRegistryProvider>
    );
    const { container, rerender } = render(bar(1.5), { wrapper: TooltipProvider });
    const placed = () => {
      const panel = container.querySelector<HTMLElement>('[data-tutorial="boss-health-bar-panel"]');
      const match = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(panel?.style.transform ?? '');
      return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
    };
    // (2560 - 208 * 1.5) / 2, one 4px gap (scaled) under the scene's top.
    expect(placed()).toEqual({ x: 1124, y: 6 });
    rerender(bar(2));
    expect(placed()).toEqual({ x: (2560 - 416) / 2, y: 8 });
  });

  /**
   * Structural, not behavioral: the readout is a plugin overlay parked over the arena,
   * and in fixed mode it covers tiles the player has to be able to click, camera-drag and
   * right-click through. jsdom/happy-dom do no CSS hit-testing, so a fireEvent "click
   * through" test would pass no matter what this style said — asserting the declaration
   * is the only thing that actually fails when the pointerPassthrough prop is dropped.
   */
  it('leaves its whole rect pointer-transparent so clicks reach the scene', () => {
    const simulationState = makeSimulationState([
      makeNpc({ id: 'boss', archetypeId: 'yama', role: 'boss', hp: 250, maxHp: 500 }),
    ]);

    const { container } = renderBossHealthBar(simulationState);

    const contentLayer = container.querySelector<HTMLElement>('.boss-hp')?.parentElement;
    expect(contentLayer?.style.pointerEvents).toBe('none');
  });
});

const XP_BASE_PROPS = {
  enabled: true,
  showPredictedHit: false,
  grouped: true,
  showIcons: true,
  fontSize: 16,
  speed: 44,
};

type XpOverlayProps = Parameters<typeof XpDropOverlay>[0];
type XpDropEvent = Extract<GameEvent, { type: 'xp_drop' }>;
type SkillDelta = { skill: XpSkill; amount: number };

const INITIAL_ENGINE_STATE = new SimulationEngine({ encounter: new LobbyEncounter() }).getState();

let nextEventId = 0;

function makeXpDropEvent(tick: number, skills: SkillDelta[], predictedHit = 0): XpDropEvent {
  return {
    type: 'xp_drop',
    eventId: ++nextEventId,
    tick,
    skills,
    predictedHit,
  };
}

function xpFrame(currentTick: number, events: GameEvent[] = []): ReplayDisplayFrame {
  return { state: { ...INITIAL_ENGINE_STATE, currentTick }, events };
}

interface XpTimelineTreeProps {
  ticks: TickProgressStore;
  replayStore: ReplayFrameStore;
  history: readonly ReplayDisplayFrame[];
  state: SimulationState;
  replaying: boolean;
  children: ReactNode;
}

// The overlay reads the live UI scale from TooltipContext (it feeds
// DraggablePanel's layoutScale) and its drops from the displayed timeline, so
// every render needs both providers over the real stores the app mounts.
function XpTimelineTree({ ticks, replayStore, history, state, replaying, children }: XpTimelineTreeProps) {
  return (
    <TooltipProvider>
      <ReplayFrameProvider store={replayStore}>
        <TickProgressProvider store={ticks}>
          <DisplayTimelineProvider history={history} state={state} replaying={replaying}>
            {children}
          </DisplayTimelineProvider>
        </TickProgressProvider>
      </ReplayFrameProvider>
    </TooltipProvider>
  );
}

interface XpMountOptions {
  readonly replaying?: boolean;
  readonly strict?: boolean;
  /** A prebuilt recording for replay; live play appends frames through `tick`. */
  readonly history?: ReplayDisplayFrame[];
}

function mountXpOverlay(props: Partial<XpOverlayProps> = {}, options: XpMountOptions = {}) {
  const { replaying = false, strict = false, history = [] } = options;
  const ticks = new TickProgressStore();
  const replayStore = new ReplayFrameStore();
  let state = xpFrame(0).state;
  let overlayProps: XpOverlayProps = { ...XP_BASE_PROPS, ...props };

  // Subscriptions counted at the store boundary: the facade attaches to its
  // stores for the first consumer and detaches after the last one leaves, so a
  // live subscription here is a live consumer.
  const attached = vi.fn();
  const detached = vi.fn();
  const subscribeTicks = ticks.subscribe;
  vi.spyOn(ticks, 'subscribe').mockImplementation((listener) => {
    attached();
    const detach = subscribeTicks(listener);
    return () => {
      detached();
      detach();
    };
  });

  const element = () => {
    const tree = (
      <XpTimelineTree ticks={ticks} replayStore={replayStore} history={history} state={state} replaying={replaying}>
        <XpDropOverlay {...overlayProps} />
      </XpTimelineTree>
    );
    return strict ? <StrictMode>{tree}</StrictMode> : tree;
  };
  const view = render(element());

  /** Live play: record the next tick's frame with its events and commit it, clock at the tick start. */
  const tick = (events: GameEvent[] = []): void => {
    const currentTick = history.length;
    history.push(xpFrame(currentTick, events));
    state = xpFrame(currentTick).state;
    view.rerender(element());
    act(() => ticks.set(currentTick));
  };

  return {
    container: view.container,
    unmount: view.unmount,
    ticks,
    replayStore,
    history,
    tick,
    /** Live play: one attack's XP on the next tick. */
    publish: (skills: SkillDelta[], predictedHit = 0): void => {
      tick([makeXpDropEvent(history.length, skills, predictedHit)]);
    },
    /** Live play: display simulation time `timeMs`, recording empty ticks up to it. */
    at: (timeMs: number): void => {
      while (history.length <= Math.floor(timeMs / OSRS_TICK_MS)) tick();
      act(() => ticks.set(timeMs / OSRS_TICK_MS));
    },
    /** Replay: move the playhead. */
    seek: (playheadMs: number): void => {
      act(() => replayStore.set(playheadMs, undefined));
    },
    setProps: (next: Partial<XpOverlayProps>): void => {
      overlayProps = { ...overlayProps, ...next };
      view.rerender(element());
    },
    rerender: (): void => view.rerender(element()),
    liveSubscriptions: () => attached.mock.calls.length - detached.mock.calls.length,
  };
}

function drops(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.xp-drop'));
}

function dropAt(container: HTMLElement, index: number): HTMLElement {
  const drop = drops(container)[index];
  if (!drop) {
    throw new Error(`Expected XP drop at index ${index}`);
  }
  return drop;
}

function dropText(container: HTMLElement, index = 0): string | null {
  return dropAt(container, index).querySelector('.xp-drop__text')?.textContent ?? null;
}

/** What the player sees of each drop, in DOM order: text, icons, position and alpha. */
function dropPicture(container: HTMLElement): string[] {
  return drops(container).map(
    (drop) =>
      `${drop.querySelector('.xp-drop__text')?.textContent}|${Array.from(
        drop.querySelectorAll('.xp-drop__icon'),
        (icon) => icon.getAttribute('aria-label'),
      ).join(',')}|${drop.style.transform}|${drop.style.opacity}`,
  );
}

describe('XpDropOverlay', () => {
  beforeEach(() => {
    nextEventId = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing, subscribes to nothing and indexes nothing when disabled', () => {
    const sample = vi.spyOn(XpDropProjection.prototype, 'sample');
    const { container, liveSubscriptions, publish } = mountXpOverlay({ enabled: false });
    publish([{ skill: 'attack', amount: 100 }]);

    expect(container.firstChild).toBeNull();
    expect(liveSubscriptions()).toBe(0);
    expect(sample).not.toHaveBeenCalled();
  });

  it('renders the draggable XP drops panel when enabled', () => {
    const { container } = mountXpOverlay();

    expect(container.querySelector('[data-tutorial="xp-drops-panel"]')).not.toBeNull();
    expect(container.querySelector('.xp-drop-overlay')).not.toBeNull();
  });

  it('spawns one grouped drop with skill icons and predicted hit text', () => {
    const { container, publish } = mountXpOverlay({ showPredictedHit: true });

    publish(
      [
        { skill: 'attack', amount: 100 },
        { skill: 'hitpoints', amount: 33 },
      ],
      25,
    );

    const drop = dropAt(container, 0);
    expect(drops(container)).toHaveLength(1);
    expect(drop.querySelectorAll('.xp-drop__icon')).toHaveLength(2);
    expect(drop.querySelectorAll('.xp-drop__icon').item(0)).toHaveAttribute('aria-label', 'attack');
    expect(drop.querySelectorAll('.xp-drop__icon').item(1)).toHaveAttribute('aria-label', 'hitpoints');
    expect(dropText(container)).toBe('133 (25)');
  });

  it('honors the predicted-hit and icon visibility options', () => {
    const { container, publish } = mountXpOverlay({ showIcons: false, showPredictedHit: false });

    publish([{ skill: 'magic', amount: 80 }], 30);

    expect(container.querySelectorAll('.xp-drop__icon')).toHaveLength(0);
    expect(dropText(container)).toBe('80');
  });

  it('releases ungrouped drops 400ms of displayed time apart with predicted hit only on the first drop', () => {
    const { container, publish, at } = mountXpOverlay({ grouped: false, showPredictedHit: true });

    publish(
      [
        { skill: 'attack', amount: 100 },
        { skill: 'strength', amount: 50 },
        { skill: 'hitpoints', amount: 33 },
      ],
      25,
    );
    expect(drops(container)).toHaveLength(1);
    expect(dropText(container, 0)).toBe('100 (25)');

    at(399);
    expect(drops(container)).toHaveLength(1);

    at(400);
    expect(drops(container)).toHaveLength(2);
    expect(dropText(container, 1)).toBe('50');

    // The third release lands in the next tick: the clock crosses a tick
    // boundary, and the drop keeps its 400ms slot rather than the tick's.
    at(800);
    expect(drops(container)).toHaveLength(3);
    expect(dropText(container, 2)).toBe('33');
  });

  it('suppresses predicted hit suffix for zero-hit events', () => {
    const { container, publish } = mountXpOverlay({ showPredictedHit: true });

    publish([{ skill: 'defence', amount: 75 }], 0);

    expect(dropText(container)).toBe('75');
  });

  it('skips zero-total XP events', () => {
    const { container, tick } = mountXpOverlay();

    tick([makeXpDropEvent(0, [{ skill: 'attack', amount: 0 }]), makeXpDropEvent(0, [])]);

    expect(drops(container)).toHaveLength(0);
  });

  it('rises at the configured px per displayed second and fades over the last fifth of its life', () => {
    const { container, publish, at } = mountXpOverlay();
    publish([{ skill: 'attack', amount: 100 }]);
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, 0.00px)');
    expect(dropAt(container, 0).style.opacity).toBe('1');

    at(500);
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -22.00px)');
    expect(dropAt(container, 0).style.opacity).toBe('1');

    at(1800);
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -79.20px)');
    expect(dropAt(container, 0).style.opacity).toBe('0.5');

    at(1999);
    expect(drops(container)).toHaveLength(1);
    at(2000);
    expect(drops(container)).toHaveLength(0);
  });

  it('holds a drop in place while the displayed clock is held, and moves the same node when it resumes', () => {
    // A paused fight writes no clock. Whatever wall time passes, the drop stays
    // exactly where the last write left it; there is no timer counting its life
    // down behind the pause.
    const { container, publish, at, rerender, ticks } = mountXpOverlay();
    publish([{ skill: 'attack', amount: 100 }]);
    at(500);
    const node = dropAt(container, 0);

    rerender();
    act(() => ticks.set(500 / OSRS_TICK_MS));
    expect(dropAt(container, 0)).toBe(node);
    expect(node.style.transform).toBe('translate(-50%, -22.00px)');

    at(1000);
    expect(dropAt(container, 0)).toBe(node);
    expect(node.style.transform).toBe('translate(-50%, -44.00px)');
  });

  it('stacks a drop born under a still-rising one one row below it, on the displayed clock', () => {
    // Slow enough that one tick of rise (6px) leaves the first drop inside the
    // row the second would spawn into.
    const { container, publish, at } = mountXpOverlay({ speed: 10 });
    publish([{ skill: 'attack', amount: 100 }]);
    publish([{ skill: 'strength', amount: 50 }]);

    // 600ms of displayed time later the first drop is 6px up; the second starts
    // one row (26px) below where the first now is.
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -6.00px)');
    expect(dropAt(container, 1).style.transform).toBe('translate(-50%, 20.00px)');

    at(900);
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -9.00px)');
    expect(dropAt(container, 1).style.transform).toBe('translate(-50%, 17.00px)');
  });

  it('rebuilds the drops on screen when a display option changes mid-flight', () => {
    const { container, publish, at, setProps } = mountXpOverlay();
    publish(
      [
        { skill: 'attack', amount: 100 },
        { skill: 'hitpoints', amount: 33 },
      ],
      25,
    );
    at(500);
    expect(dropText(container)).toBe('133');

    setProps({ showPredictedHit: true });
    expect(dropText(container)).toBe('133 (25)');

    setProps({ showIcons: false });
    expect(container.querySelectorAll('.xp-drop__icon')).toHaveLength(0);

    // Speed is px per displayed second, so the same 500ms of age re-lays out at
    // the new rate at once.
    setProps({ speed: 100 });
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -50.00px)');

    setProps({ grouped: false });
    expect(drops(container)).toHaveLength(2);
    expect(dropText(container, 0)).toBe('100 (25)');
    expect(dropText(container, 1)).toBe('33');
  });

  it('draws the same drops live and in replay at the same displayed simulation time', () => {
    const live = mountXpOverlay({ grouped: false, showPredictedHit: true });
    live.publish(
      [
        { skill: 'attack', amount: 100 },
        { skill: 'strength', amount: 50 },
      ],
      25,
    );
    live.tick();
    live.publish([{ skill: 'magic', amount: 80 }], 12);
    live.at(1500);
    const livePicture = dropPicture(live.container);
    expect(livePicture).toHaveLength(3);
    live.unmount();

    const replay = mountXpOverlay(
      { grouped: false, showPredictedHit: true },
      { replaying: true, history: live.history.map((frame) => ({ ...frame })) },
    );
    act(() => replay.replayStore.setHistory(replay.history));
    replay.seek(1500);

    expect(dropPicture(replay.container)).toEqual(livePicture);
  });

  it('reconstructs the drops a seek lands on at their original age, reusing nodes still in flight', () => {
    const history = [
      xpFrame(0, [makeXpDropEvent(0, [{ skill: 'attack', amount: 100 }])]),
      xpFrame(1),
      xpFrame(2, [makeXpDropEvent(2, [{ skill: 'magic', amount: 80 }])]),
      xpFrame(3),
      xpFrame(4),
    ];
    const { container, replayStore, seek } = mountXpOverlay({}, { replaying: true, history });
    expect(drops(container)).toHaveLength(0);
    act(() => replayStore.setHistory(history));

    seek(2500);
    expect(dropPicture(container)).toEqual(['80|magic|translate(-50%, -57.20px)|1']);

    // Back to 300ms: the first drop is 300ms old again, the second unborn.
    seek(300);
    expect(dropPicture(container)).toEqual(['100|attack|translate(-50%, -13.20px)|1']);
    const first = dropAt(container, 0);

    seek(1500);
    expect(dropAt(container, 0)).toBe(first);
    expect(dropPicture(container)).toEqual([
      '100|attack|translate(-50%, -66.00px)|1',
      '80|magic|translate(-50%, -13.20px)|1',
    ]);

    // A scrub preview shows the previewed frame at its start.
    act(() => replayStore.setPreview({ frameIndex: 0, state: history[0].state, events: history[0].events }));
    expect(dropPicture(container)).toEqual(['100|attack|translate(-50%, 0.00px)|1']);
  });

  it('swaps to the loaded recording when the replay history is replaced', () => {
    const first = [xpFrame(0, [makeXpDropEvent(0, [{ skill: 'attack', amount: 100 }])])];
    const { container, replayStore, seek } = mountXpOverlay({}, { replaying: true, history: first });
    act(() => replayStore.setHistory(first));
    seek(300);
    expect(dropText(container)).toBe('100');

    const loaded = [xpFrame(0, [makeXpDropEvent(0, [{ skill: 'magic', amount: 80 }])])];
    act(() => replayStore.setHistory(loaded));

    expect(dropPicture(container)).toEqual(['80|magic|translate(-50%, -13.20px)|1']);
  });

  it('replaces text, icons and hit when the loaded recording reuses the event ids of the last one', () => {
    // Every run numbers its events from the same seed, so the first attack of
    // a loaded replay collides with the first attack of the run it replaces.
    const eventOne = (skills: SkillDelta[], predictedHit: number): XpDropEvent => ({
      type: 'xp_drop',
      eventId: 1,
      tick: 0,
      skills,
      predictedHit,
    });
    const first = [xpFrame(0, [eventOne([{ skill: 'attack', amount: 53 }], 10)])];
    const { container, replayStore, seek } = mountXpOverlay(
      { showPredictedHit: true },
      { replaying: true, history: first },
    );
    act(() => replayStore.setHistory(first));
    seek(300);
    expect(dropPicture(container)).toEqual(['53 (10)|attack|translate(-50%, -13.20px)|1']);

    const loaded = [xpFrame(0, [eventOne([{ skill: 'magic', amount: 99 }], 25)])];
    act(() => replayStore.setHistory(loaded));

    expect(dropPicture(container)).toEqual(['99 (25)|magic|translate(-50%, -13.20px)|1']);
  });

  it('shows nothing while a replay has no published history', () => {
    const { container, publish, at } = mountXpOverlay({}, { replaying: true });
    publish([{ skill: 'attack', amount: 100 }]);
    at(300);

    expect(drops(container)).toHaveLength(0);
  });

  it('releases its subscription and its drops on unmount, and does no further work', () => {
    const sample = vi.spyOn(XpDropProjection.prototype, 'sample');
    const { container, publish, liveSubscriptions, ticks, unmount } = mountXpOverlay();
    publish([{ skill: 'attack', amount: 100 }]);
    expect(drops(container)).toHaveLength(1);
    expect(liveSubscriptions()).toBe(1);

    unmount();
    sample.mockClear();
    act(() => ticks.set(0.5));

    expect(liveSubscriptions()).toBe(0);
    expect(sample).not.toHaveBeenCalled();
    expect(drops(container)).toHaveLength(0);
  });

  it('holds one subscription and samples once per clock write under StrictMode', () => {
    const sample = vi.spyOn(XpDropProjection.prototype, 'sample');
    const { container, publish, at, liveSubscriptions, unmount } = mountXpOverlay({}, { strict: true });
    publish([{ skill: 'attack', amount: 100 }]);
    expect(liveSubscriptions()).toBe(1);

    sample.mockClear();
    at(300);

    expect(sample).toHaveBeenCalledTimes(1);
    expect(drops(container)).toHaveLength(1);
    expect(dropAt(container, 0).style.transform).toBe('translate(-50%, -13.20px)');

    unmount();
    expect(liveSubscriptions()).toBe(0);
  });
});

describe('DetailedDpsOverlay', () => {
  const PLAYER_POSITION: Coordinate = [31, 33];
  const TARGET_ID = 'yama';

  afterEach(cleanup);

  function renderOverlay(engine: SimulationEngine, showDetails?: boolean) {
    return render(
      <DetailedDpsOverlay engine={engine} simulationState={engine.getState()} visible showDetails={showDetails} />,
    );
  }

  function targetedEngine(): SimulationEngine {
    const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_POSITION });
    engine.setAttackTarget(TARGET_ID);
    return engine;
  }

  describe('DetailedDpsOverlay Detailed DPS option', () => {
    it('uses the recorded projection when the live engine target is already dead', () => {
      const engine = targetedEngine();
      const simulationState = structuredClone(engine.getState());
      const recorded = engine.getAdjustedTheoreticalDps();
      if (!recorded) throw new TypeError('Expected supported recorded attack');
      engine.setBossHp(0);

      const view = render(
        <DetailedDpsOverlay engine={engine} simulationState={simulationState} dpsProjection={recorded} visible />,
      );

      expect(view.container.querySelector('.detailed-dps__value')?.textContent).toBe(recorded.dps.toFixed(3));
    });

    it('names the remembered target its number is for, once a manual cast has ended the interaction', () => {
      const state = targetedEngine().getState();
      const boss = state.npcs.find(({ role }) => role === 'boss');
      if (!boss) throw new TypeError('Expected a boss');
      const simulationState = {
        ...state,
        npcs: [...state.npcs, { ...boss, id: 'cast-at', role: 'minion' as const, archetypeId: 'judge' }],
        attackTarget: null,
        lastAttackTarget: 'cast-at',
      };
      const caption = (overrides: Partial<typeof state>) =>
        render(
          <DetailedDpsOverlay
            engine={null}
            simulationState={{ ...simulationState, ...overrides }}
            dpsProjection={null}
            visible
          />,
        ).container.querySelector('.detailed-dps__target')?.textContent;

      expect(caption({})).toBe('Judge');
      expect(caption({ lastAttackTarget: null })).toBe('Yama');
      // A boss that has not risen yet is no target.
      const unspawned = [{ ...boss, spawnTick: state.currentTick + 1 }];
      expect(caption({ npcs: unspawned, lastAttackTarget: null })).toBe('');
    });

    it('does not substitute live DPS when a recording has no projection', () => {
      const engine = targetedEngine();

      const view = render(
        <DetailedDpsOverlay engine={engine} simulationState={engine.getState()} dpsProjection={null} visible />,
      );

      expect(view.container.querySelector('.detailed-dps__value')).toBeNull();
    });

    it('shows only the caption and the DPS hero by default', () => {
      const engine = targetedEngine();

      const view = renderOverlay(engine);

      expect(engine.getAdjustedTheoreticalDps()).not.toBeNull();
      expect(view.container.querySelector('.detailed-dps__title')?.textContent).toBe('DPS');
      expect(view.container.querySelector('.detailed-dps__value')).not.toBeNull();
      expect(view.container.querySelector('.detailed-dps__formula')).not.toBeNull();
      expect(view.container.querySelector('.detailed-dps__rows')).toBeNull();
      expect(view.container.querySelector('.detailed-dps__breakdown')).toBeNull();
    });

    it('adds the stat rows under the hero once details are on', () => {
      const view = renderOverlay(targetedEngine(), true);

      expect(view.container.querySelector('.detailed-dps__value')).not.toBeNull();
      const labels = Array.from(view.container.querySelectorAll('.detailed-dps__rows dt'), (dt) => dt.textContent);
      expect(labels).toEqual(expect.arrayContaining(['Style', 'Accuracy', 'Max hit', 'Attack roll', 'Defence roll']));
    });

    it('keeps the hit breakdown behind the option for a multi-hit attack', () => {
      const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_POSITION });
      engine.setEquipment({ weapon: 28997 });
      engine.setAttackTarget(TARGET_ID);

      const view = renderOverlay(engine);

      expect(engine.getAdjustedTheoreticalDps()?.hits.length).toBeGreaterThan(1);
      expect(view.container.querySelector('.detailed-dps__breakdown')).toBeNull();
    });

    it('follows the option across rerenders without touching the hero', () => {
      const engine = targetedEngine();
      const view = renderOverlay(engine);
      const heroBefore = view.container.querySelector('.detailed-dps__value')?.textContent;

      view.rerender(<DetailedDpsOverlay engine={engine} simulationState={engine.getState()} visible showDetails />);
      expect(view.container.querySelector('.detailed-dps__rows')).not.toBeNull();

      view.rerender(
        <DetailedDpsOverlay engine={engine} simulationState={engine.getState()} visible showDetails={false} />,
      );
      expect(view.container.querySelector('.detailed-dps__rows')).toBeNull();
      expect(view.container.querySelector('.detailed-dps__value')?.textContent).toBe(heroBefore);
    });
  });

  describe('DetailedDpsOverlay elemental weakness', () => {
    const KODAI_WAND = 21006;

    function weaknessRow(view: ReturnType<typeof render>): Element | undefined {
      return Array.from(view.container.querySelectorAll('.detailed-dps__rows > div')).find(
        (row) => row.querySelector('dt')?.textContent === 'Weakness',
      );
    }

    function castingEngine(spell: string): SimulationEngine {
      const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_POSITION });
      engine.setEquipment({ weapon: KODAI_WAND });
      engine.setSelectedAttackStyleIndex(3);
      engine.setCombatSupplies({
        ...createEmptyCombatSupplies(),
        selectedSpell: spell,
        // The wand supplies water runes; these cover the rest of a surge.
        runePouch: { kind: 'standard', slots: [{ id: 21880 }, { id: 565 }, { id: 556 }] },
      });
      engine.setAttackTarget(TARGET_ID);
      return engine;
    }

    it('marks the weakness applied while casting a spell of its element', () => {
      const engine = castingEngine('Water Surge');

      const view = renderOverlay(engine, true);

      expect(engine.getAdjustedTheoreticalDps()?.elementalWeakness).toEqual({
        element: 'water',
        percent: 50,
        applied: true,
      });
      const row = weaknessRow(view);
      expect(row?.querySelector('dd')?.textContent).toBe('Water 50%');
      expect(row?.querySelector('.detailed-dps__note')?.textContent).toBe('Applied to this spell');
      expect(row?.querySelector('.detailed-dps__inactive')).toBeNull();
    });

    it("shows the target's weakness as unused when the attack does not match it", () => {
      const engine = targetedEngine();

      const view = renderOverlay(engine, true);

      expect(engine.getAdjustedTheoreticalDps()?.elementalWeakness?.applied).toBe(false);
      const row = weaknessRow(view);
      expect(row?.querySelector('dd')?.textContent).toBe('Water 50%');
      expect(row?.querySelector('.detailed-dps__note')?.textContent).toBe('Needs a water spell');
      expect(row?.querySelector('.detailed-dps__inactive')).not.toBeNull();
    });

    it('omits the row when the target has no weakness, and keeps it behind the option', () => {
      const engine = castingEngine('Water Surge');
      const projection = engine.getAdjustedTheoreticalDps();
      if (!projection) throw new TypeError('Expected supported attack');
      const { elementalWeakness: _weakness, ...withoutWeakness } = projection;

      const withoutRow = render(
        <DetailedDpsOverlay
          engine={engine}
          simulationState={engine.getState()}
          dpsProjection={withoutWeakness}
          visible
          showDetails
        />,
      );
      expect(withoutRow.container.querySelector('.detailed-dps__rows')).not.toBeNull();
      expect(weaknessRow(withoutRow)).toBeUndefined();
      cleanup();

      expect(weaknessRow(renderOverlay(engine))).toBeUndefined();
    });
  });

  describe('DetailedDpsOverlay hit breakdown', () => {
    it('omits the breakdown for an ordinary single-hit attack', () => {
      const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_POSITION });
      engine.setAttackTarget(TARGET_ID);

      const view = renderOverlay(engine, true);

      expect(engine.getAdjustedTheoreticalDps()?.hits).toHaveLength(1);
      expect(view.container.querySelector('.detailed-dps__breakdown')).toBeNull();
    });

    it('shows the breakdown for a multi-hit attack', () => {
      const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_POSITION });
      engine.setEquipment({ weapon: 28997 });
      engine.setAttackTarget(TARGET_ID);

      const view = renderOverlay(engine, true);

      expect(engine.getAdjustedTheoreticalDps()?.hits.length).toBeGreaterThan(1);
      expect(view.container.querySelector('.detailed-dps__breakdown')).not.toBeNull();
    });
  });
});

describe('Prayer Flick Helper', () => {
  const START = 10_000;
  const TICK_MS = 600;
  const FIRST_TICK = 100;

  function renderOverlay(enabled = true) {
    // DraggablePanel reads the live UI scale from TooltipContext.
    return render(<PrayerFlickOverlay enabled={enabled} />, { wrapper: TooltipProvider });
  }

  /** Publish a tick window the way the real-time tick loop does. */
  function startTick(tick: number, startTime: number, durationMs = TICK_MS) {
    act(() => prayerFlickTimeline.recordTickWindow(tick, startTime, durationMs));
  }

  /**
   * Default `inputLagMs` is 0, so a click and its arrival share an instant unless
   * a test deliberately separates them. That is the case the panel is built for.
   */
  function clickPrayer(kind: 'on' | 'off', clickTime: number, arrivalTime = clickTime) {
    act(() => prayerFlickTimeline.recordClick(kind, clickTime, arrivalTime));
  }

  function bars(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.prayer-flick__bar'));
  }

  /** Recorded clicks only — the resting state's key blades are not clicks. */
  function events(scope: HTMLElement | null | undefined): HTMLElement[] {
    return Array.from(scope?.querySelectorAll<HTMLElement>('.prayer-flick__event:not(.is-example)') ?? []);
  }

  describe('PrayerFlickOverlay', () => {
    beforeEach(() => {
      prayerFlickTimeline.reset();
    });

    it('renders nothing when disabled', () => {
      const { container } = renderOverlay(false);

      expect(container.firstChild).toBeNull();
    });

    it('holds the full bar stack before any tick has been published', () => {
      const { container } = renderOverlay();

      expect(bars(container)).toHaveLength(PRAYER_FLICK_BARS);
      expect(events(container)).toHaveLength(0);
    });

    it('teaches the two lanes and the bar unit while nothing has been recorded', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);

      const [current, second] = bars(container);
      const key = Array.from(current?.querySelectorAll('.prayer-flick__event.is-example') ?? []);
      expect(key.map((el) => el.className.includes('prayer-flick__event--on'))).toEqual([true, false]);
      expect(Array.from(current?.querySelectorAll('.prayer-flick__legend') ?? []).map((el) => el.textContent)).toEqual([
        'on',
        'off',
      ]);
      expect(second?.querySelector('.prayer-flick__legend--axis')?.textContent).toBe('each bar is one game tick');
    });

    it('drops the resting key as soon as a click is recorded', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150);

      expect(container.querySelector('.prayer-flick__event.is-example')).toBeNull();
      expect(container.querySelector('.prayer-flick__legend')).toBeNull();
    });

    it('marks the running tick, newest first', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);

      const [current, ...older] = bars(container);
      expect(current?.classList.contains('is-current')).toBe(true);
      expect(older.some((bar) => bar.classList.contains('is-current'))).toBe(false);
    });

    it('draws a zero-lag click as one mark at the moment it landed, with no travel', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150);

      const [event, ...extra] = events(bars(container)[0]);
      expect(extra).toHaveLength(0);
      expect(event?.style.left).toBe('25%');
      expect(event?.style.width).toBe('0%');
      expect(event?.classList.contains('is-instant')).toBe(true);
      expect(event?.classList.contains('prayer-flick__event--on')).toBe(true);
    });

    it('grows the mark into a traveling span once input lag separates click from arrival', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150, START + 300);

      const event = bars(container)[0]?.querySelector<HTMLElement>('.prayer-flick__event--on');
      expect(event?.style.left).toBe('25%');
      expect(event?.style.width).toBe('25%');
      expect(event?.classList.contains('is-instant')).toBe(false);
    });

    it('keeps a lag too small to draw in the one-mark form', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      // 6ms of a 600ms tick: two pixels of a 190px track, which is not a journey.
      clickPrayer('off', START + 150, START + 156);

      expect(bars(container)[0]?.querySelector('.prayer-flick__event')?.classList.contains('is-instant')).toBe(true);
    });

    it('draws every click when several land inside one tick', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 75);
      clickPrayer('off', START + 300);
      clickPrayer('on', START + 525);

      const current = bars(container)[0];
      expect(events(current).map((el) => el.style.left)).toEqual(['12.5%', '50%', '87.5%']);
      expect(current?.querySelectorAll('.prayer-flick__event--off')).toHaveLength(1);
    });

    it('cuts a click at the tick boundary and resumes it on the next tick when the lag crosses', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      // Clicked 450ms into the tick, reaches the engine 150ms into the next one.
      clickPrayer('on', START + 450, START + 750);
      startTick(FIRST_TICK + 1, START + TICK_MS);

      const [current, previous] = bars(container);

      // The half that landed: starts at this bar's left edge, no origin post.
      const inbound = current?.querySelector<HTMLElement>('.prayer-flick__event.is-carried.is-inbound');
      expect(inbound?.style.left).toBe('0%');
      expect(inbound?.style.width).toBe('25%');
      expect(current?.querySelector('.prayer-flick__event.is-outbound')).toBeNull();

      // The half that was clicked: runs to the bar's right edge, no blade.
      const outbound = previous?.querySelector<HTMLElement>('.prayer-flick__event.is-carried.is-outbound');
      expect(outbound?.style.left).toBe('75%');
      expect(outbound?.style.width).toBe('25%');
      expect(previous?.querySelector('.prayer-flick__event.is-inbound')).toBeNull();
    });

    it('names the panel and the click count in the accessible label', () => {
      const { getByRole } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150);
      clickPrayer('off', START + 450);

      const label = getByRole('img').getAttribute('aria-label');
      expect(label).toContain('Prayer Flick Helper');
      expect(label).toContain('2 prayer clicks');
      // Nothing can slip at the default zero lag, so the clause stays out of the way.
      expect(label).not.toContain('later tick');
    });

    it('reports clicks that registered a tick late only once lag makes that possible', () => {
      const { getByRole } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150, START + 300);
      clickPrayer('off', START + 450, START + 750);
      startTick(FIRST_TICK + 1, START + TICK_MS);

      const label = getByRole('img').getAttribute('aria-label');
      expect(label).toContain('2 prayer clicks');
      expect(label).toContain('1 arrived on a later tick');
    });

    it('paces the elapsed sweep with the tick length so it tracks the speed multiplier', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START, TICK_MS / 2);

      expect(bars(container)[0]?.querySelector<HTMLElement>('.prayer-flick__elapsed')?.style.animationDuration).toBe(
        '300ms',
      );
    });

    describe('in a replay', () => {
      const FRAMES = [0, 600, 1300, 1900].map((startMs, index) => ({
        ...xpFrame(index),
        startMs,
      }));
      const CLICKS = [
        { tMs: 650, arrivalMs: 650, kind: 'on' },
        { tMs: 950, arrivalMs: 1475, kind: 'off' },
      ] as const;

      function renderReplay(capture = freshReplayCapture()) {
        const store = new ReplayFrameStore();
        store.setHistory(FRAMES, [], capture, CLICKS);
        // A live click never shows in a replay.
        prayerFlickTimeline.recordTickWindow(FIRST_TICK, START, TICK_MS);
        prayerFlickTimeline.recordClick('on', START + 10, START + 10);
        const view = render(
          <ReplayFrameProvider store={store}>
            <PrayerFlickOverlay enabled replaying />
          </ReplayFrameProvider>,
          { wrapper: TooltipProvider },
        );
        return { ...view, store, seek: (playheadMs: number) => act(() => store.set(playheadMs, undefined)) };
      }
      const sweep = (container: HTMLElement) =>
        container.querySelector<HTMLElement>('.prayer-flick__elapsed')?.style.transform;

      it('draws the clicks made by the playhead, against real tick lengths, forwards and back', () => {
        const { container, seek } = renderReplay();
        seek(775);
        expect(events(container).map((el) => el.style.left)).toEqual([`${(50 / 700) * 100}%`]);
        expect(sweep(container)).toBe('scaleX(0.25)');

        seek(950);
        expect(events(bars(container)[0]).map((el) => el.style.left)).toEqual([`${(50 / 700) * 100}%`, '50%']);
        expect(sweep(container)).toBe('scaleX(0.5)');

        seek(1300);
        expect(events(bars(container)[1])).toHaveLength(2);
        expect(bars(container)[0]?.querySelector('.is-inbound')).not.toBeNull();

        seek(640);
        expect(events(container)).toHaveLength(0);
      });

      it('shows a scrub preview from the start of its tick, and a takeover preview with the tick completed', () => {
        const { container, seek, store } = renderReplay();
        seek(1300);
        const { state, events: tickEvents } = FRAMES[1];
        act(() => store.setPreview({ frameIndex: 1, state, events: tickEvents }));
        expect(events(container)).toHaveLength(0);
        expect(sweep(container)).toBe('scaleX(0)');

        act(() => store.setPreview({ frameIndex: 1, state, events: tickEvents, completedBoundary: true }));
        expect(events(bars(container)[0])).toHaveLength(2);
        expect(sweep(container)).toBe('scaleX(1)');
      });

      it('says so when the recording has no click times, instead of showing an empty timeline', () => {
        const { container, getByRole } = renderReplay({ ...freshReplayCapture(), prayerClicks: NOT_RECORDED });

        expect(container.querySelector('.prayer-flick__legend')?.textContent).toBe('clicks not recorded');
        expect(events(container)).toHaveLength(0);
        expect(container.querySelector('.is-example')).toBeNull();
        expect(getByRole('img').getAttribute('aria-label')).toContain('not recorded');
      });
    });

    it('drops the timeline when the store is reset', () => {
      const { container } = renderOverlay();

      startTick(FIRST_TICK, START);
      clickPrayer('on', START + 150);
      act(() => prayerFlickTimeline.reset());

      expect(events(container)).toHaveLength(0);
      expect(bars(container)).toHaveLength(PRAYER_FLICK_BARS);
      expect(container.querySelector('.prayer-flick__event.is-example')).not.toBeNull();
    });
  });
});

describe('Zuk set timer', () => {
  function renderOverlay(
    timer: ZukSetTimerState | undefined,
    currentTick = 0,
    actual?: { ticksRemaining: number; frozen: boolean },
  ) {
    // The overlay reads the live UI scale from TooltipContext (it feeds
    // DraggablePanel's layoutScale), so the provider has to wrap it.
    return render(<ZukSetTimerOverlay timer={timer} currentTick={currentTick} actual={actual} />, {
      wrapper: TooltipProvider,
    });
  }

  const RUNNING: ZukSetTimerState = { status: 'running', expiresAtTick: ZUK_SET_PERIOD_TICKS, phase: 'set' };
  const AFTER_JAD: ZukSetTimerState = { status: 'running', expiresAtTick: ZUK_SET_PERIOD_TICKS, phase: 'jad' };
  const FROZEN: ZukSetTimerState = { status: 'paused', remainingTicks: 100 };

  function readOverlay(): HTMLElement {
    const node = document.querySelector<HTMLElement>('.zuk-set-timer');
    if (!node) throw new Error('Expected the Zuk set timer overlay to be rendered');
    return node;
  }

  function readCue(): string {
    const cue = document.querySelector<HTMLElement>('.zuk-set-timer__cue');
    if (!cue) throw new Error('Expected the cue row to be rendered');
    return cue.textContent ?? '';
  }

  describe('ZukSetTimerOverlay', () => {
    it('shows configured keys rather than fixed defaults', () => {
      render(
        <ZukSetTimerOverlay
          timer={{ status: 'idle' }}
          currentTick={0}
          keybinds={{ ...DEFAULT_PLUGIN_KEYBINDS, zukSetTimerAdvance: 'J' }}
        />,
        { wrapper: TooltipProvider },
      );

      expect(readCue()).toBe('JStart on the first set');
    });

    it('replaces an unusable key with a route to its settings', () => {
      render(
        <ZukSetTimerOverlay
          timer={{ status: 'idle' }}
          currentTick={0}
          keybinds={{ ...DEFAULT_PLUGIN_KEYBINDS, zukSetTimerAdvance: '', zukSetTimerReset: '', zukSetTimerReveal: '' }}
        />,
        { wrapper: TooltipProvider },
      );

      expect(readCue()).toBe('Check timer keybindings');
      expect(document.querySelectorAll('.zuk-set-timer__key')).toHaveLength(0);
      expect(screen.getByText('Reset: unavailable')).toBeDefined();
    });
    it('renders nothing while the timer is off', () => {
      renderOverlay(undefined);
      expect(document.querySelector('.zuk-set-timer')).toBeNull();
    });

    it('shows a full period and the first press before the timer is armed', () => {
      renderOverlay({ status: 'idle' });
      expect(screen.getByText('SET TIMER')).toBeTruthy();
      expect(readOverlay().textContent).toContain('3:30');
      expect(readCue()).toBe('ZStart on the first set');
    });

    it('prints all three driving keys on the surface, none of them hidden', () => {
      renderOverlay({ status: 'idle' });
      expect(document.querySelector('.zuk-set-timer__controls')).toBeTruthy();
      expect(screen.getAllByText('Z')).toHaveLength(1);
      expect(screen.getByText('Shift + Z')).toBeTruthy();
      expect(screen.getByText('X')).toBeTruthy();
      expect(screen.getByText('Reset')).toBeTruthy();
      expect(screen.getByText('Actual')).toBeTruthy();
    });

    it('walks the fight routine on the cue row', () => {
      const { unmount } = renderOverlay({ status: 'idle' });
      expect(readOverlay().textContent).toContain('Start on the first set');
      unmount();

      const running = renderOverlay(RUNNING, 0);
      expect(readOverlay().textContent).toContain('Freeze at 600 HP');
      running.unmount();

      const frozen = renderOverlay(FROZEN);
      expect(readOverlay().textContent).toContain('Jad at 480 HP');
      frozen.unmount();

      renderOverlay(AFTER_JAD, 0);
      expect(readOverlay().textContent).toContain('Rolling every 3:30');
    });

    it('hides the encounter countdown until it is revealed', () => {
      const { unmount } = renderOverlay(RUNNING, 0);
      expect(document.querySelector('.zuk-set-timer__actual')).toBeNull();
      unmount();

      renderOverlay(RUNNING, 0, { ticksRemaining: 214, frozen: false });
      expect(document.querySelector('.zuk-set-timer__actual')?.textContent).toContain('2:09');
      expect(screen.getByText('Hide')).toBeTruthy();
    });

    it('marks the encounter countdown frozen during the 600 to 480 window', () => {
      renderOverlay(RUNNING, 0, { ticksRemaining: 259, frozen: true });
      expect(document.querySelector('.zuk-set-timer__actual')?.className).toContain('is-frozen');
    });

    it('leaves the player clock untouched by the reveal', () => {
      // The revealed value shares the readout row; the digits the player is
      // practicing against are still their own clock's.
      renderOverlay(FROZEN, 0, { ticksRemaining: 214, frozen: false });
      expect(document.querySelector('.zuk-set-timer__clock')?.textContent).toBe('1:00');
    });

    it('marks a running clock so the colon can tick, and leaves a stopped one still', () => {
      const { unmount } = renderOverlay(RUNNING, 0);
      expect(readOverlay().className).toContain('zuk-set-timer--running');
      unmount();

      renderOverlay({ status: 'paused', remainingTicks: 100 });
      expect(readOverlay().className).not.toContain('zuk-set-timer--running');
    });

    it('announces state for assistive tech, not color alone', () => {
      renderOverlay({ status: 'paused', remainingTicks: 100 });
      expect(screen.getByRole('timer').getAttribute('aria-label')).toBe('Next Zuk set in 1:00, frozen for Jad');
    });

    it('names the revealed encounter countdown, which role="timer" would otherwise swallow', () => {
      const { unmount } = renderOverlay(FROZEN, 0, { ticksRemaining: 214, frozen: false });
      expect(screen.getByRole('timer').getAttribute('aria-label')).toBe(
        'Next Zuk set in 1:00, frozen for Jad, encounter countdown 2:09',
      );
      unmount();

      renderOverlay(FROZEN, 0, { ticksRemaining: 259, frozen: true });
      expect(screen.getByRole('timer').getAttribute('aria-label')).toBe(
        'Next Zuk set in 1:00, frozen for Jad, encounter countdown 2:36 (frozen)',
      );
    });
  });

  describe('zukSetTimerUrgency', () => {
    const running: ZukSetTimerState = { status: 'running', expiresAtTick: 0, phase: 'set' };

    it('escalates as the set closes in', () => {
      expect(zukSetTimerUrgency(running, 200)).toBe('normal');
      expect(zukSetTimerUrgency(running, 50)).toBe('warning');
      expect(zukSetTimerUrgency(running, 17)).toBe('danger');
    });

    it('never colors a stopped clock, however little is left on it', () => {
      expect(zukSetTimerUrgency({ status: 'paused', remainingTicks: 5 }, 5)).toBe('idle');
      expect(zukSetTimerUrgency({ status: 'idle' }, 5)).toBe('idle');
    });
  });

  describe('the routine key hint', () => {
    it('stops advertising the key once the routine has nothing left to advance', () => {
      const { unmount } = renderOverlay(RUNNING, 0);
      expect(readCue()).toBe('ZFreeze at 600 HP');
      unmount();

      renderOverlay(AFTER_JAD, 0);
      // The cue drops its key cap entirely rather than inventing a verb for a
      // press that does nothing; the controls row keeps reset and reveal.
      expect(readCue()).toBe('Rolling every 3:30');
      expect(screen.getByText('Shift + Z')).toBeTruthy();
      expect(screen.getByText('Reset')).toBeTruthy();
      expect(screen.getByText('Actual')).toBeTruthy();
    });
  });

  describe('ZukSetTimerOverlay default placement', () => {
    function panelTransform(): string {
      let node: HTMLElement | null = readOverlay();
      while (node && !node.style.transform.startsWith('translate3d')) node = node.parentElement;
      if (!node) throw new Error('Expected the overlay inside a positioned panel');
      return node.style.transform;
    }

    it.each([
      undefined,
      2,
    ])('draws a null position at the replay default, at its recorded size (%s)', (overlayScale) => {
      const presentation = ReplayPresentationStateSchema.parse({ ...validPresentationSample().state, overlayScale });
      render(
        <ReplayPresentationProvider
          presentation={presentation}
          reportPanelPresentation={() => {}}
          reportMinimapZoom={() => {}}
        >
          <ZukSetTimerOverlay
            timer={{ status: 'idle' }}
            currentTick={0}
            overlayScale={overlayScale ?? 1}
            position={resolveReplayZukSetTimerPosition(presentation)}
            viewportWidth={3840}
            viewportHeight={2160}
          />
        </ReplayPresentationProvider>,
        { wrapper: TooltipProvider },
      );
      const scale = overlayScale ?? 1;
      expect(panelTransform()).toBe(`translate3d(${279 * scale}px, ${74 * scale}px, 0)`);
      expect(document.querySelector<HTMLElement>('[data-tutorial="zuk-set-timer-overlay"]')?.style.width).toBe(
        `${208 * scale}px`,
      );
    });

    it('projects its 1x default from the first viewport when loaded at a larger overlay size', () => {
      // A standalone timer follows the same free-space rule as a saved panel. When
      // a boss bar is registered, the assembly solver owns their attachment instead.
      render(
        <ZukSetTimerOverlay
          timer={{ status: 'idle' }}
          currentTick={0}
          overlayScale={2}
          viewportWidth={3840}
          viewportHeight={2160}
        />,
        { wrapper: TooltipProvider },
      );

      const [left, top] = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(panelTransform())!.slice(1).map(Number);
      expect(left).toBeCloseTo((359 * (3840 - 416)) / (3840 - 208), 9);
      expect(top).toBeCloseTo((74 * (2160 - 268)) / (2160 - 134), 9);
    });
  });
});

describe('Visual Ticks', () => {
  const OPTIONS: VisualTicksOptions = { ...DEFAULT_VISUAL_TICKS_OPTIONS, tickCount: 4 };

  function overlay(currentTick: number, options = OPTIONS, enabled = true, origin = 1) {
    return <VisualTicksOverlay enabled={enabled} options={options} currentTick={currentTick} origin={origin} />;
  }

  const renderAt = (...args: Parameters<typeof overlay>) => render(overlay(...args), { wrapper: TooltipProvider });
  const currentNumber = (container: HTMLElement) => container.querySelector('.is-current')?.textContent;

  describe('VisualTicksOverlay', () => {
    it('renders nothing when disabled', () => {
      expect(renderAt(1, OPTIONS, false).container.firstChild).toBeNull();
    });

    it('draws one shape per tick and lights the current one', () => {
      const { container, rerender } = renderAt(1);
      expect(container.querySelectorAll('.visual-ticks__shape--circle')).toHaveLength(4);
      expect(currentNumber(container)).toBe('1');
      rerender(overlay(4));
      expect(currentNumber(container)).toBe('4');
      rerender(overlay(5));
      expect(currentNumber(container)).toBe('1');
      expect(container.querySelectorAll('.is-current')).toHaveLength(1);
    });

    it('leaves out the shapes or the numbers when they are off', () => {
      const { container } = renderAt(1, { ...OPTIONS, shape: 'none' });
      expect(container.querySelector('.visual-ticks__shape')).toBeNull();
      const plain = renderAt(1, { ...OPTIONS, showNumbers: false });
      expect(plain.container.querySelector('.visual-ticks__number')).toBeNull();
    });

    it('counts from the origin', () => {
      const { container, rerender } = renderAt(7, OPTIONS, true, 7);
      expect(currentNumber(container)).toBe('1');
      rerender(overlay(8, OPTIONS, true, 7));
      expect(currentNumber(container)).toBe('2');
    });

    it('paints the current tick over its neighbors, which negative spacing overlaps', () => {
      const css = readFileSync(join(__dirname, '../VisualTicksOverlay.css'), 'utf8');
      expect(css).toMatch(/\.visual-ticks__tick\.is-current\s*\{[^}]*z-index:\s*1;/);
    });
  });
});

describe('Prayer orb flick sweep', () => {
  /**
   * The sweep's math lives in prayerFlickOrb.ts and its visibility gate in
   * MinimapOrbs. What is checked here is the wiring to the displayed timeline:
   * that it draws before the first paint, that it tracks the displayed clock
   * rather than wall time, and above all that it does no DOM work on a clock
   * write the line has not moved on. That last one is the whole reason this is
   * affordable — the clock writes at display rate for as long as a prayer is
   * burning, which in a real fight is the entire fight.
   */
  const HALF = ORB_CIRCLE_SIZE / 2;
  const MID_SWEEP = `translate(${HALF}px, 0px) scaleY(1)`;
  const HIDDEN = 'translate(0px, 0px) scaleY(0)';
  /** Progress 0: the zero-height chord at the left edge. */
  const TICK_START = `translate(0px, ${HALF}px) scaleY(0)`;

  const frame = (currentTick: number): ReplayDisplayFrame => ({
    state: { ...INITIAL_ENGINE_STATE, currentTick },
    events: [],
  });

  interface MountOptions {
    /** Clock value written before the sweep mounts, so the first draw has something to show. */
    readonly clockAtMount?: number;
    readonly replaying?: boolean;
    readonly strict?: boolean;
  }

  function mount({ clockAtMount, replaying = false, strict = false }: MountOptions = {}) {
    const ticks = new TickProgressStore();
    const replayStore = new ReplayFrameStore();
    const history = [frame(0), frame(1), frame(2)];
    if (clockAtMount !== undefined) ticks.set(clockAtMount);

    // Subscriptions counted at the store boundary: the facade attaches to its
    // stores for the first consumer and detaches after the last one leaves, so a
    // live subscription here is a live consumer.
    const attached = vi.fn();
    const detached = vi.fn();
    const subscribeTicks = ticks.subscribe;
    vi.spyOn(ticks, 'subscribe').mockImplementation((listener) => {
      attached();
      const detach = subscribeTicks(listener);
      return () => {
        detached();
        detach();
      };
    });

    const tree = (
      <ReplayFrameProvider store={replayStore}>
        <TickProgressProvider store={ticks}>
          <DisplayTimelineProvider history={history} state={history[1].state} replaying={replaying}>
            <PrayerOrbFlickSweep />
          </DisplayTimelineProvider>
        </TickProgressProvider>
      </ReplayFrameProvider>
    );
    const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree);
    const line = view.container.querySelector('span');
    if (line === null) throw new Error('Missing sweep line');

    // Inline transform writes go through the style attribute, so observing it
    // counts actual DOM writes rather than the values they happened to carry.
    const observer = new MutationObserver(() => {});
    observer.observe(line, { attributes: true, attributeFilter: ['style'] });

    return {
      line,
      history,
      replayStore,
      writes: () => observer.takeRecords().length,
      liveSubscriptions: () => attached.mock.calls.length - detached.mock.calls.length,
      /** Write the render loop's interpolated tick, as it does once per frame. */
      clock: (interpolatedTick: number) => act(() => ticks.set(interpolatedTick)),
      rerender: () => view.rerender(strict ? <StrictMode>{tree}</StrictMode> : tree),
      unmount: view.unmount,
    };
  }

  function sweepX(line: HTMLElement): number {
    return Number(/translate\((-?\d+)px/.exec(line.style.transform)?.[1] ?? Number.NaN);
  }

  describe('PrayerOrbFlickSweep', () => {
    it('draws the line in place on mount, not one clock write later', () => {
      const { line } = mount({ clockAtMount: 1.5 });

      // Mid-tick, with no clock write having happened since mounting: the chord is
      // at the orb center, spanning the full diameter. `useLayoutEffect` is what
      // puts this before the browser's first paint; what is locked here is that it
      // does not wait for the clock to move to draw anything at all.
      expect(line.style.transform).toBe(MID_SWEEP);
    });

    it('follows the displayed clock across the orb', () => {
      const { line, clock } = mount();
      const xAt = (interpolatedTick: number): number => {
        clock(interpolatedTick);
        return sweepX(line);
      };

      expect(xAt(1.25)).toBeLessThan(HALF);
      expect(xAt(1.5)).toBe(HALF);
      expect(xAt(1.75)).toBeGreaterThan(HALF);
    });

    it('skips the DOM write on a clock write that lands on the pixel the last one drew', () => {
      const { writes, clock } = mount();
      writes();

      // A write that moves the line writes once...
      clock(1 + 182 / OSRS_TICK_MS);
      expect(writes()).toBe(1);

      // ...and the next one 8ms later - a 120Hz display's frame interval - lands on
      // the same whole pixel, so it must not write at all. The sweep is truncated to
      // whole pixels, and the faster the display the more of its extra frames have
      // nothing new to show.
      clock(1 + 190 / OSRS_TICK_MS);
      expect(writes()).toBe(0);
    });

    it('holds mid-tick with no DOM work while the clock is held, instead of running on to the tick end', () => {
      // A paused, finished, or scrubbed fight stops writing the clock. The line
      // stays exactly where the last write left it — this is a timing instrument,
      // and a line that keeps crossing the orb on wall time would be lying — and
      // rewrites of the held value, or re-renders of the tree above it, touch
      // nothing.
      const { line, writes, clock, rerender } = mount();
      clock(1.5);
      writes();

      clock(1.5);
      clock(1.5);
      act(() => rerender());
      expect(writes()).toBe(0);
      expect(line.style.transform).toBe(MID_SWEEP);
    });

    it('shows a zero-height chord, never a fresh sweep, when the clock overshoots the committed tick', () => {
      // The live render loop clamps its interpolation at one tick, and the facade
      // clamps a stale clock the same way. Either reads as the end of the tick (a
      // zero-height chord), never as a sweep of a tick that has not begun.
      const { line, clock } = mount();

      clock(1 + 599 / OSRS_TICK_MS);
      const nearEnd = line.style.transform;
      clock(7);
      expect(nearEnd).toMatch(/scaleY\(0\)$/);
      expect(line.style.transform).toMatch(/scaleY\(0\)$/);
    });

    it('derives its progress from the replay playhead while replaying', () => {
      const { line, history, replayStore } = mount({ replaying: true });
      act(() => replayStore.setHistory(history));

      act(() => replayStore.set(OSRS_TICK_MS * 1.5, undefined));
      expect(line.style.transform).toBe(MID_SWEEP);

      // A scrub preview shows the previewed frame at its start.
      act(() => replayStore.setPreview({ frameIndex: 0, state: history[0].state, events: [] }));
      expect(line.style.transform).toBe(TICK_START);
    });

    it('draws nothing while a replay has no published history', () => {
      const { line, writes, clock } = mount({ replaying: true, clockAtMount: 1.5 });
      expect(line.style.transform).toBe(HIDDEN);

      writes();
      clock(1.75);
      expect(writes()).toBe(0);
    });

    it('draws nothing, and holds no subscription, outside a display timeline', () => {
      const { container, unmount } = render(<PrayerOrbFlickSweep />);
      const line = container.querySelector('span');

      expect(line?.style.transform).toBe(HIDDEN);
      expect(() => unmount()).not.toThrow();
    });

    it('detaches the subscription it actually holds when unmounted', () => {
      const { liveSubscriptions, clock, unmount } = mount();
      // Several clock writes deep, so a cleanup releasing anything but the live
      // subscription would leave the loop running.
      clock(1.2);
      clock(1.4);
      expect(liveSubscriptions()).toBe(1);

      unmount();
      expect(liveSubscriptions()).toBe(0);
    });

    it('holds one subscription, not two, under StrictMode double-invocation', () => {
      const { liveSubscriptions, line, clock, unmount } = mount({ strict: true });

      // React mounts, tears down, and remounts the effect in StrictMode. A
      // subscription that survived the first cleanup would draw twice per clock
      // write for the life of the sweep.
      expect(liveSubscriptions()).toBe(1);
      clock(1.5);
      expect(line.style.transform).toBe(MID_SWEEP);
      expect(liveSubscriptions()).toBe(1);

      unmount();
      expect(liveSubscriptions()).toBe(0);
    });
  });
});
