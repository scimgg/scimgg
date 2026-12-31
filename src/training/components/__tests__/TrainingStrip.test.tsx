// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { MOBILE_UI_ATTRIBUTE } from '../../../components/ui/mobileSheet';
import { PRAYER, TAB_ICONS } from '../../../resourcePack';
import { PrayerType } from '../../../types/simulation';
import { DEFAULT_HELP } from '../../help';
import {
  type BeatView,
  type CycleView,
  fakeTrainingView,
  type PracticeOffer,
  type RecentResult,
  type ResultReceipt,
  type TrainingSessionView,
} from '../../sessionView';
import { type TrainingControls, TrainingStrip } from '../TrainingStrip';

// Generic copy only: the framework names no encounter (training/__tests__/dependencies.test.ts).
const BEATS: readonly BeatView[] = [
  { offset: 1, prompt: 'First beat: step to the marker.' },
  { offset: 14, prompt: 'Second beat: step again.' },
];
const REASON = 'The attack landed without the right protection, 3 ticks after its tell.';
const LIVE_ACTIONS = {
  start: false,
  restart: true,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;
const WATCH_ACTIONS = { ...LIVE_ACTIONS, restart: false } as const;

/** Every control but `authoring`, which only development builds' sessions offer. */
type MockControls = { [K in Exclude<keyof TrainingControls, 'authoring'>]: Mock<NonNullable<TrainingControls[K]>> };

function controls(): MockControls {
  return {
    start: vi.fn(),
    startDrill: vi.fn(),
    retryUnaided: vi.fn(),
    closeReview: vi.fn(),
    startGuided: vi.fn(),
    canReview: vi.fn(() => true),
    restart: vi.fn(),
    keepFighting: vi.fn(),
    solo: vi.fn(),
    guided: vi.fn(),
    watch: vi.fn(),
    openExample: vi.fn(),
    review: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    step: vi.fn(),
    seek: vi.fn(),
    replay: vi.fn(),
    setHelp: vi.fn(),
    exit: vi.fn(),
  };
}

function rhythm(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'lane', number, offset, length: 40, beats: BEATS, repeating: true, decided };
}

function window1(offset: number): CycleView {
  return { sectionId: 'switch', number: 1, offset, length: 7, beats: [BEATS[0]], repeating: false, decided: false };
}

/** `+` a pass, `-` a miss; `p` and `m` the same played with the ghost. */
function marks(pattern: string): RecentResult[] {
  return [...pattern].map((mark, index) =>
    mark === 'p' || mark === 'm'
      ? { id: index + 1, passed: mark === 'p', assisted: true as const }
      : { id: index + 1, passed: mark === '+' },
  );
}

const HOLD = {
  sectionId: 'switch',
  cycle: 1,
  offset: 1,
  tick: 405,
  prompt: BEATS[0].prompt,
  steps: [{ text: BEATS[0].prompt, done: false }],
  wrong: null,
} as const;
const WRONG = 'Not that prayer.';
const OUT_OF_STEP = 'The fight aimed at your tile, so the example plays a different fight.';
const ADVICE = 'Keep attacking the boss between steps.';
const GHOST_ON = {
  rhythmBar: true,
  markedTiles: true,
  ghost: true,
  pointer: false,
  stepMarkers: true,
  drillStepMarkers: false,
} as const;

function guided(overrides: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    mode: 'guided',
    phase: 'live',
    actions: LIVE_ACTIONS,
    guided: { state: 'between', hold: null },
    ...overrides,
  });
}

function mount(view: TrainingSessionView) {
  const c = controls();
  const onLessons = vi.fn();
  const destinations = { fightName: 'The Warden', returnLabel: 'Return home', onReturn: vi.fn() };
  const result = render(<TrainingStrip onLessons={onLessons} view={view} controls={c} destinations={destinations} />);
  return { c, onLessons, destinations, ...result };
}

const strip = () => screen.getByRole('region', { name: /^Lesson:/ });

afterEach(() => {
  document.documentElement.removeAttribute(MOBILE_UI_ATTRIBUTE);
});

/** Every state the strip has, for the rules that hold in all of them. */
const ALL_STATES: Record<string, TrainingSessionView> = {
  preparing: fakeTrainingView({ phase: 'preparing' }),
  ready: fakeTrainingView(),
  waiting: fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, waitingFor: 'the tell' }),
  tell: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: window1(0),
    prompt: { text: BEATS[0].prompt, offset: 1, now: true },
  }),
  verdictPass: fakeTrainingView({
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: { passed: true, tick: 412, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: { unit: 'attempt', attempts: 15, cleanPasses: 12 },
    recent: marks('+-+++-++++'),
  }),
  cycleMiss: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(5, 30, true),
    tick: 388,
    slip: { tick: 388, sectionId: 'lane', cycle: 5, name: 'hit', reason: REASON },
    lastVerdict: { passed: false, tick: 388, sectionId: 'lane', cycle: 5, evidence: 'hit', reason: REASON },
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    recent: marks('+-++++-++-'),
  }),
  entryLost: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'lost',
    waitingFor: 'the lead wave',
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
  }),
  watching: fakeTrainingView({
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: rhythm(1, 13),
    prompt: { text: BEATS[1].prompt, offset: 14, now: true },
    transport: { position: 40, captured: 41, length: 238, playing: true, ended: false },
  }),
  review: fakeTrainingView({
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: 'hit', reason: REASON },
    transport: { position: 5, captured: 9, length: 9, playing: false, ended: false },
  }),
  error: fakeTrainingView({
    phase: 'error',
    actions: { start: false, restart: true, solo: true, guided: true, watch: false, review: false, exit: true },
    error: {
      message: 'This lesson could not be set up, so nothing was counted.',
      detail: 'tick 18: seek stopped on 17',
    },
  }),
  guidedHolding: guided({
    phase: 'holding',
    cycle: window1(0),
    guided: { state: 'holding', hold: HOLD },
  }),
  guidedWrong: guided({
    phase: 'holding',
    cycle: window1(0),
    guided: { state: 'holding', hold: { ...HOLD, wrong: WRONG } },
  }),
  guidedSteps: guided({
    phase: 'holding',
    cycle: rhythm(2, 13),
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Switch prayer. Step to the marker.',
        steps: [
          { text: 'Switch prayer.', done: true },
          { text: 'Step to the marker.', done: false },
        ],
      },
    },
  }),
  guidedMiss: guided({
    cycle: rhythm(3, 31),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'miss', text: 'You were still on the first marker when the wave set off.' },
  }),
  guidedReminder: guided({
    cycle: rhythm(3, 19),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'reminder', text: ADVICE },
  }),
  drillReminder: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(4, 19),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'reminder', text: ADVICE },
  }),
  guidedDone: guided({ guided: { state: 'done', hold: null, playedThrough: true } }),
  guidedSkipped: guided({
    tick: 407,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 405,
        prompt: BEATS[0].prompt,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
  }),
  assisted: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(6, 9),
    stats: { unit: 'cycle', attempts: 23, cleanPasses: 17 },
    recent: marks('++-++++pmp'),
    help: GHOST_ON,
    assisted: true,
  }),
  outOfStep: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(6, 22),
    help: GHOST_ON,
    assisted: true,
    outOfSync: { reason: OUT_OF_STEP },
  }),
};

describe('Practice console', () => {
  it('draws the rhythm bar with its beats and tints a decided cycle with its verdict', () => {
    mount(ALL_STATES.cycleMiss);
    expect(screen.queryByText('Cycle 5')).toBeNull();
    expect(screen.queryByText(REASON)).toBeNull();
    const bar = strip().querySelector('.ts-bar') as HTMLElement;
    expect(bar).toHaveAttribute('data-repeating', 'true');
    expect(bar).toHaveAttribute('data-verdict', 'miss');
    expect(bar).toHaveTextContent('Clicks');
    expect(bar.querySelectorAll('.ts-bar__cell')).toHaveLength(40);
    expect(bar.querySelectorAll('.ts-bar__cell[data-beat]')).toHaveLength(2);
    expect(bar.querySelectorAll('.ts-bar__cell[data-state="past"]')).toHaveLength(30);
  });

  describe('a lesson’s count', () => {
    const count = (now: number) => ({
      tick: now - 1,
      count: { startTick: 0, length: 4, beat: { clickOn: 3, acts: 'Boss acts' } },
    });
    const cells = () => [...strip().querySelectorAll<HTMLElement>('.ts-bar__cell')];

    it('numbers every tick, with the click’s and the action’s, in place of the cycle’s own bar', () => {
      const { c, rerender } = mount(
        fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10), ...count(2) }),
      );
      expect(strip().querySelectorAll('.ts-bar')).toHaveLength(1);
      expect(strip().querySelector('.ts-bar__legend')).toBeNull();
      expect(cells().map((cell) => cell.textContent)).toEqual(['1', '2', '3 Click', '4 Boss acts']);
      expect(screen.getByRole('img', { name: 'Count 2 of 4. Click on 3. Boss acts on 4.' })).toBeVisible();
      expect(cells().map((cell) => cell.dataset.state)).toEqual(['past', 'current', 'ahead', 'ahead']);
      expect(cells()[2].dataset.beat).toBe('beat');
      // Held on the click's tick, it stands still there.
      rerender(
        <TrainingStrip
          onLessons={vi.fn()}
          controls={c}
          view={fakeTrainingView({ mode: 'guided', phase: 'holding', actions: LIVE_ACTIONS, ...count(3) })}
        />,
      );
      expect(cells()[2].dataset.beat).toBe('now');
      expect((strip().querySelector('.ts-bar__head') as HTMLElement).style.transition).toBe('none');
    });

    it('is shown while a Drill waits for its start, in Watch, and not once the learner turns the bar off', () => {
      const waiting = { phase: 'live', actions: LIVE_ACTIONS, cycle: null, ...count(1) } as const;
      const { c, rerender } = mount(fakeTrainingView(waiting));
      expect(cells()).toHaveLength(4);
      rerender(
        <TrainingStrip
          onLessons={vi.fn()}
          controls={c}
          view={fakeTrainingView({ ...waiting, help: { ...DEFAULT_HELP, rhythmBar: false } })}
        />,
      );
      expect(cells()).toHaveLength(0);
      rerender(
        <TrainingStrip
          onLessons={vi.fn()}
          controls={c}
          view={fakeTrainingView({ ...ALL_STATES.watching, ...count(4) })}
        />,
      );
      expect(cells()[3].dataset.state).toBe('current');
    });
  });

  it('glides the playhead toward the next tick from the published offset, and re-arms per snapshot', () => {
    const { rerender } = mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10) }));
    const head = strip().querySelector('.ts-bar__head') as HTMLElement;
    expect(head.style.transform).toBe('translateX(27.500000000000004%)');
    expect(head.style.transition).toContain('600ms');
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        view={fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 11) })}
        controls={controls()}
      />,
    );
    expect(head.style.transform).toBe('translateX(30%)');
  });

  // Training motion always animates: the bar is the lesson's timing, as the pointer and step arrow are.
  it('glides the same when the system asks for reduced motion', () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query.includes('prefers-reduced-motion') }));
    vi.stubGlobal('matchMedia', matchMedia);
    try {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10) }));
      const head = strip().querySelector('.ts-bar__head') as HTMLElement;
      const fill = strip().querySelector('.ts-bar__fill') as HTMLElement;
      expect(head.style.transform).toBe('translateX(27.500000000000004%)');
      expect(head.style.transition).toContain('600ms');
      expect(fill.style.transition).toContain('600ms');
      expect(matchMedia.mock.calls.filter(([query]) => query.includes('reduced-motion'))).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('holds the playhead still when the clock is not running', () => {
    mount(
      fakeTrainingView({
        mode: 'guided',
        phase: 'holding',
        actions: LIVE_ACTIONS,
        cycle: rhythm(1, 10),
      }),
    );
    const head = strip().querySelector('.ts-bar__head') as HTMLElement;
    expect(head.style.transform).toBe('translateX(25%)');
    expect(head.style.transition).toBe('none');
  });

  it('scrubs to the frame under the pointer, including beyond the initially captured frames in Watch', () => {
    const { c } = mount(ALL_STATES.watching);
    const slider = screen.getByRole('slider', { name: 'Playback position' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      width: 238,
      top: 0,
      right: 338,
      bottom: 28,
      height: 28,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(slider, { button: 0, clientX: 110, pointerId: 1 });
    // Past the captured frames: the session materializes the requested frame.
    fireEvent.pointerDown(slider, { button: 0, clientX: 300, pointerId: 1 });
    expect(c.seek.mock.calls).toEqual([[10], [199]]);
  });

  it('lists every help toggle with its state and changes only the one pressed', () => {
    const { c } = mount(
      fakeTrainingView({
        phase: 'live',
        actions: LIVE_ACTIONS,
        help: {
          rhythmBar: true,
          markedTiles: false,
          ghost: false,
          pointer: false,
          stepMarkers: true,
          drillStepMarkers: false,
        },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
    const panel = screen.getByRole('dialog', { name: 'Visual aids' });
    const rhythm = within(panel).getByRole('switch', { name: 'Rhythm bar' });
    const tiles = within(panel).getByRole('switch', { name: 'Marked tiles' });
    expect(rhythm).toHaveAttribute('aria-checked', 'true');
    expect(tiles).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(tiles);
    expect(c.setHelp).toHaveBeenCalledWith('markedTiles', true);
    expect(c.setHelp).toHaveBeenCalledTimes(1);
  });

  it('keeps lesson navigation and exit available while choosing visual aids', () => {
    const { c, onLessons } = mount(ALL_STATES.cycleMiss);
    fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
    const panel = screen.getByRole('dialog', { name: 'Visual aids' });
    expect(panel).not.toHaveTextContent(/record a take|cycles judged|your record/i);
    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }));
    expect(onLessons).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Exit lesson' }));
    expect(c.exit).toHaveBeenCalledTimes(1);
  });

  describe('whether the lap is in step', () => {
    type Check = NonNullable<TrainingSessionView['check']>;
    const open: Check = { state: 'open', happened: 'Hit once', answer: null };
    const line = () => document.querySelector('.ts-check');

    it.each([
      'watching',
      'guidedHolding',
      'drillReminder',
      'review',
    ])('says what happened and what to do in %s', (state) => {
      mount({ ...ALL_STATES[state], check: { state: 'fix', happened: 'Hit twice', answer: 'Swing once.' } });
      expect(line()).toHaveTextContent('Hit twice Swing once.');
      expect(line()).toHaveAttribute('data-state', 'fix');
    });

    it('follows the fight, and is gone without a reading', () => {
      const { rerender, c, onLessons } = mount(guided({ check: open }));
      const show = (check: Check | null) =>
        rerender(<TrainingStrip view={guided({ check })} controls={c} onLessons={onLessons} />);
      expect(line()).toHaveTextContent(/^Hit once$/);
      show({ ...open, state: 'good', answer: 'In the lap.' });
      expect(line()).toHaveTextContent('Hit once In the lap.');
      show(null);
      expect(line()).toBeNull();
    });
  });

  describe('a lap’s sign, and what Guided asks while the fight runs on', () => {
    const lap: NonNullable<TrainingSessionView['lap']> = {
      sign: 'TWO - ONE',
      parts: [
        { label: 'TWO', meaning: 'The second.', live: 'In the second.', casts: 3, done: 0 },
        { label: 'ONE', meaning: 'The first.', live: 'In the first.', casts: 2, done: 2 },
      ],
      start: 1,
      state: 'active',
      current: 1,
      next: 0,
      reason: null,
    };
    it.each([
      ['setup', 'Start at ONE.'],
      ['active', 'Next: TWO'],
      ['repeat', 'Back to ONE.'],
    ] as const)('starts at the part played first and counts only that part’s confirmed casts: %s', (state, said) => {
      mount(guided({ lap: { ...lap, state, next: state === 'repeat' ? null : 0 } }));
      const line = screen.getByRole('region', { name: 'Cycle' });
      expect([...line.querySelectorAll('.ts-lap__part')].map((cell) => cell.textContent)).toEqual(['ONE', 'TWO']);
      expect(line.querySelector('[aria-current=step]')).toHaveTextContent('ONE');
      expect(line.querySelectorAll('.ts-lap__casts i')).toHaveLength(2);
      expect(line.querySelectorAll('[data-done]')).toHaveLength(2);
      expect(line).toHaveTextContent(said);
      expect(line).toHaveTextContent('Casts: 2 of 2');
      expect(line).toHaveTextContent('In the first.');
      if (state === 'repeat') expect(line).not.toHaveTextContent('Next:');
    });

    it('withdraws the position, count and next part when the lap is lost', () => {
      mount(guided({ lap: { ...lap, state: 'off-track', current: null, next: null, reason: 'Your cast was late.' } }));
      const line = screen.getByRole('region', { name: 'Cycle' });
      expect(line.querySelector('[data-current]')).toBeNull();
      expect(line).toHaveTextContent('Off track');
      expect(line).toHaveTextContent('Your cast was late.');
      expect(line).toHaveTextContent('Restart to try the cycle again.');
      expect(line).not.toHaveTextContent(/Casts:|Next:|In the first/);
    });

    it('says the next input ahead, asks for it on its tick, and says why a wrong one was refused', () => {
      const flow = (now: boolean, wrong: string | null = null) =>
        guided({ lap, guided: { state: 'between', hold: null, flow: { text: 'Attack the hand.', now, wrong } } });
      const { c, rerender } = mount(flow(false));
      expect(strip()).toHaveTextContent('Next: Attack the hand.');
      expect(strip()).not.toHaveTextContent('In the first.');
      rerender(<TrainingStrip onLessons={vi.fn()} view={flow(true)} controls={c} />);
      expect(strip()).toHaveTextContent('Now: Attack the hand.');
      rerender(<TrainingStrip onLessons={vi.fn()} view={flow(true, WRONG)} controls={c} />);
      expect(strip()).toHaveTextContent(`Now: ${WRONG}`);
      // Held for, it is the hold that says it, once.
      const held = flow(true);
      const view = { ...held, phase: 'holding' as const, guided: { ...held.guided!, hold: HOLD } };
      rerender(<TrainingStrip onLessons={vi.fn()} view={view} controls={c} />);
      expect(strip()).toHaveTextContent(HOLD.prompt);
      expect(strip()).not.toHaveTextContent('Attack the hand.');
    });
  });

  describe('error', () => {
    it('says what went wrong in plain words, retries, and keeps the detail behind a disclosure', () => {
      const { c } = mount(ALL_STATES.error);
      expect(screen.getByText('This lesson could not be set up, so nothing was counted.')).toBeInTheDocument();
      expect(screen.queryByText('tick 18: seek stopped on 17')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Details' }));
      expect(screen.getByText('tick 18: seek stopped on 17')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(c.restart).toHaveBeenCalledTimes(1);
    });
  });

  describe('the ghost and the assisted drill', () => {
    it('names the active aid without repeating the scoring rule', () => {
      mount(ALL_STATES.assisted);
      expect(screen.getByText('Ghost on')).toBeInTheDocument();
      expect(strip()).not.toHaveTextContent(/not counted|Drill results count/);
    });

    it('still says so once the ghost is off for the rest of an assisted unit', () => {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, assisted: true }));
      expect(screen.getByText('Assisted')).toBeInTheDocument();
    });

    it('tells the learner before they start', () => {
      mount(fakeTrainingView({ help: GHOST_ON, assisted: true }));
      expect(screen.getByText('Ghost on')).toBeInTheDocument();
    });

    it('explains the recording consequence beside the drill aids before they are changed', () => {
      mount(ALL_STATES.assisted);
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Drill results count, even misses, unless you use the ghost or step markers.',
      );
    });

    it('shows nothing assisted in a recorded drill or outside Drill', () => {
      const { unmount } = mount(ALL_STATES.cycleMiss);
      expect(screen.queryByText(/Assisted|Ghost on|Step markers on/)).toBeNull();
      unmount();
      // Guided is never recorded, so it carries no tag of its own.
      mount(guided({ help: GHOST_ON, assisted: true }));
      expect(screen.queryByText(/Assisted|Ghost on|Step markers on/)).toBeNull();
    });
  });

  describe('help toggles', () => {
    it('offers only the four drill aids, and sets each one alone', () => {
      const { c } = mount(ALL_STATES.assisted);
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      const panel = screen.getByRole('dialog', { name: 'Visual aids' });
      const switches = within(panel).getAllByRole('switch');
      expect(switches.map((toggle) => toggle.getAttribute('aria-label'))).toEqual([
        'Rhythm bar',
        'Marked tiles',
        'Step markers',
        'Ghost',
      ]);
      expect(switches.map((toggle) => toggle.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false', 'true']);
      fireEvent.click(within(panel).getByRole('switch', { name: 'Ghost' }));
      // In a drill the step markers are the drill's own choice, stored apart.
      fireEvent.click(within(panel).getByRole('switch', { name: 'Step markers' }));
      expect(c.setHelp.mock.calls).toEqual([
        ['ghost', false],
        ['drillStepMarkers', true],
      ]);
    });

    it('sets the shown step markers outside a drill', () => {
      const { c } = mount({ ...ALL_STATES.assisted, mode: 'watch' });
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      const panel = screen.getByRole('dialog', { name: 'Visual aids' });
      const markers = within(panel).getByRole('switch', { name: 'Step markers' });
      expect(within(panel).queryByRole('switch', { name: 'Ghost' })).toBeNull();
      expect(within(panel).getByRole('switch', { name: 'Mouse pointer' })).toBeVisible();
      expect(markers.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(markers);
      expect(c.setHelp.mock.calls).toEqual([['stepMarkers', false]]);
    });
  });

  describe('tick length', () => {
    it('glides the playhead over the published tick length', () => {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10), tickMs: 300 }));
      expect((strip().querySelector('.ts-bar__head') as HTMLElement).style.transition).toContain('300ms');
    });
  });

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const miss: ResultReceipt = {
    techId: 'example',
    id: 1,
    unit: 1,
    mode: 'solo',
    outcome: 'miss',
    sectionId: null,
    cycle: null,
    tick: 7,
    assisted: false,
    evidence: 'attack',
    reason: REASON,
    slips: [],
    reports: [],
    ending: null,
  };
  it.each(
    Object.keys(ALL_STATES),
  )('%s shows the same choices, lesson navigation and exit without imposing a target', (state) => {
    mount(ALL_STATES[state]);
    for (const name of ['Lessons', 'Exit lesson', state === 'watching' ? 'Pause' : 'Watch', 'Guided', 'Drill'])
      expect(screen.getByRole('button', { name })).toBeVisible();
    expect(strip().querySelector('meter,progress')).toBeNull();
    expect(strip()).not.toHaveTextContent(/mastery|streak/i);
  });
  it('starts a chosen mode without a second confirmation', () => {
    const { c } = mount(ALL_STATES.ready);
    expect(strip().querySelector('[aria-pressed=true]')).toBeNull();
    click('Guided');
    expect(c.startGuided).toHaveBeenCalledOnce();
    click('Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
    click('Watch');
    expect(c.watch).toHaveBeenCalledOnce();
    expect(c.openExample).not.toHaveBeenCalled();
  });
  it('holds the opening, plays directly, and keeps the same transport when paused back at zero', () => {
    const view = ALL_STATES.watching;
    const teaching = { opening: 'Start here.', focus: 'Watch the target.', ending: 'The attack missed.' };
    const opening = fakeTrainingView({
      ...view,
      phase: 'paused',
      transport: { ...view.transport!, position: 0, playing: false },
      watch: { state: 'opening', teaching, variation: 0, study: null },
    });
    const { c, rerender } = mount(opening);
    const slider = screen.getByRole('slider');
    expect(screen.getByText(`${teaching.opening} ${teaching.focus}`)).toBeVisible();
    for (const hint of ['Example', 'Pauses for clicks', 'Full speed']) {
      expect(screen.getByText(hint)).toBeVisible();
    }
    expect(screen.getByText(teaching.ending)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('button', { name: 'Watch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back one tick' })).toBeDisabled();
    expect(c.watch).not.toHaveBeenCalled();
    click('Play');
    const zero = fakeTrainingView({ ...opening, watch: { ...opening.watch!, state: 'paused' } });
    rerender(<TrainingStrip onLessons={vi.fn()} view={zero} controls={c} />);
    expect(screen.getByRole('slider')).toBe(slider);
    click('Forward one tick');
    expect(c.step).toHaveBeenCalledWith(1);
    click('Resume');
    expect(c.watch.mock.calls).toEqual([[], []]);
    expect(c.openExample).not.toHaveBeenCalled();
  });
  it('keeps the focus visible when a lesson has neither an opening nor an ending', () => {
    const teaching = { focus: 'Watch the target.' };
    const view = ALL_STATES.watching;
    const opening = fakeTrainingView({
      ...view,
      watch: { state: 'opening', teaching, variation: 0, study: null },
    });
    const { c, rerender } = mount(opening);
    const line = () => strip().querySelector('.ts-observation p[aria-hidden=false]');
    expect(line()?.textContent).toBe(teaching.focus);
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={c}
        view={{ ...opening, watch: { ...opening.watch!, state: 'ended' } }}
      />,
    );
    expect(line()?.textContent).toBe(teaching.focus);
    expect(screen.getByRole('button', { name: 'Replay' })).toBeVisible();
  });
  it('the held ending keeps the transport and offers Replay or a direct switch to Guided', () => {
    const watch = ALL_STATES.watching;
    const { c } = mount({ ...watch, transport: { ...watch.transport!, ended: true, playing: false } });
    expect(strip()).toHaveTextContent('Example finished');
    expect(screen.getByRole('slider')).toBeVisible();
    click('Guided');
    expect(c.startGuided).toHaveBeenCalledOnce();
    click('Replay');
    expect(c.watch).toHaveBeenCalledOnce();
    expect(c.start).not.toHaveBeenCalled();
  });
  it('does not start another attempt after Review until Drill is explicitly chosen', () => {
    const v = ALL_STATES.review;
    const { c } = mount({ ...v, transport: { ...v.transport!, ended: true } });
    expect(c.startDrill).not.toHaveBeenCalled();
    click('Back to Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
  });
  it('plays, steps, and pauses only through transport', () => {
    const { c } = mount(ALL_STATES.watching);
    click('Back one tick');
    click('Forward one tick');
    click('Pause');
    expect(c.step.mock.calls).toEqual([[-1], [1]]);
    expect(c.pause).toHaveBeenCalledOnce();
  });
  it.each([
    'waiting',
    'tell',
    'cycleMiss',
    'entryLost',
    'verdictPass',
    'watching',
  ] as const)('never asks a player to read tick or slip text while playing: %s', (state) => {
    const v = ALL_STATES[state];
    mount(v);
    for (const line of [v.prompt?.text, v.slip?.reason, v.waitingFor])
      if (line) expect(strip()).not.toHaveTextContent(line);
  });
  it.each([false, true])('keeps a held instruction, steps and refusals readable (Mobile: %s)', (mobile) => {
    if (mobile) document.documentElement.setAttribute(MOBILE_UI_ATTRIBUTE, '');
    const { c, rerender } = mount(ALL_STATES.guidedWrong);
    expect(screen.getByText('Paused')).toBeVisible();
    expect(strip()).toHaveTextContent(HOLD.prompt);
    expect(strip()).toHaveTextContent(WRONG);
    rerender(<TrainingStrip onLessons={vi.fn()} view={ALL_STATES.guidedSteps} controls={c} />);
    expect(strip().querySelector('[data-state=done]')).toHaveTextContent('Switch prayer.');
    expect(strip().querySelector('[data-state=next]')).toHaveTextContent('Step to the marker.');
    expect(c.start).not.toHaveBeenCalled();
  });
  it('points to the next unanswered input, keeps feedback, then drops the glyph when the step changes', () => {
    const target = { kind: 'prayer', prayer: PrayerType.ProtectMagic } as const;
    const steps = [
      { text: 'Move first.', done: true },
      { text: 'Switch prayer.', done: false },
      { text: 'Attack again.', done: false },
    ];
    const hold = { ...HOLD, steps, target, wrong: WRONG, tip: ADVICE };
    const view = guided({ phase: 'holding', guided: { state: 'holding', hold } });
    const { c, rerender, onLessons } = mount(view);
    const glyph = () => strip().querySelector('[data-state="next"] canvas');
    expect(glyph()).toHaveAttribute('data-src', TAB_ICONS.prayer);
    expect(strip().querySelector('[data-state="done"]')).toHaveTextContent('Move first.');
    expect(strip().querySelector('[data-state="later"]')).toHaveTextContent('Attack again.');
    rerender(<TrainingStrip controls={c} view={view} onLessons={onLessons} openTab="prayer" />);
    expect(glyph()).toHaveAttribute('data-src', PRAYER.icon('protect_from_magic'));
    expect(glyph()?.closest('button')).toBeNull();
    expect(strip()).toHaveTextContent('Click Protect from Magic.');
    expect(strip()).toHaveTextContent(WRONG);
    expect(strip()).toHaveTextContent(ADVICE);
    rerender(<TrainingStrip controls={c} view={ALL_STATES.guidedSteps} onLessons={onLessons} openTab="prayer" />);
    expect(glyph()).toBeNull();
    expect(strip().querySelector('[data-state="next"]')).toHaveTextContent('Step to the marker.');
  });
  it('points to the Combat tab, then to the attack style by its own button', () => {
    const target = { kind: 'attack-style', name: 'Longrange', icon: 'powered_staff_longrange.png' } as const;
    const prompt = 'Switch to Longrange.';
    const hold = { ...HOLD, prompt, steps: [{ text: prompt, done: false }], target, tip: null };
    const view = guided({ phase: 'holding', guided: { state: 'holding', hold } });
    const { c, rerender, onLessons } = mount(view);
    const glyph = () => strip().querySelector('.ts-target canvas');
    expect(strip()).toHaveTextContent('Click the Combat tab.');
    expect(strip()).toHaveTextContent(prompt);
    expect(glyph()).toHaveAttribute('data-src', TAB_ICONS.combat);
    // Another tab with controls of its own is not this one's.
    rerender(<TrainingStrip controls={c} view={view} onLessons={onLessons} openTab="prayer" />);
    expect(strip()).toHaveTextContent('Click the Combat tab.');
    rerender(<TrainingStrip controls={c} view={view} onLessons={onLessons} openTab="combat" />);
    expect(strip()).toHaveTextContent('Click Longrange.');
    expect(glyph()).toHaveAttribute('data-src', '/assets/ui/combat-styles/powered_staff_longrange.png');
    expect(glyph()?.closest('button')).toBeNull();
  });
  it.each(['guided', 'solo'] as const)('explains the two modes only before first practice in %s', (mode) => {
    const rule = 'Guided pauses for your clicks. Drill runs without pauses.';
    const setup = fakeTrainingView({ mode, phase: 'preparing', practiceRuleDue: true });
    const { c, rerender, onLessons } = mount({ ...setup, practiceRuleDue: false });
    expect(strip()).not.toHaveTextContent(rule);
    for (const phase of ['preparing', 'ready'] as const) {
      rerender(<TrainingStrip view={{ ...setup, phase }} controls={c} onLessons={onLessons} />);
      expect(strip()).toHaveTextContent(rule);
    }
    for (const phase of ['live', 'holding', 'verdict', 'preparing'] as const) {
      rerender(<TrainingStrip view={{ ...setup, phase }} controls={c} onLessons={onLessons} />);
      expect(strip()).not.toHaveTextContent(rule);
    }
  });
  it.each([
    'guidedReminder',
    'drillReminder',
  ] as const)('says a reminder as advice in the line between decisions, never as a miss: %s', (state) => {
    mount(ALL_STATES[state]);
    const line = screen.getByText(ADVICE);
    expect(line.closest('[data-outcome="miss"]')).toBeNull();
    expect(strip()).not.toHaveTextContent(/missed/i);
  });
  it('says a miss in Guided aside and keeps the switch on Guided', () => {
    mount(ALL_STATES.guidedMiss);
    expect(strip()).toHaveTextContent(ALL_STATES.guidedMiss.note!.text);
    expect(screen.getByRole('button', { name: 'Guided' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('keeps a note off a hold, which says its own instruction', () => {
    mount({ ...ALL_STATES.guidedHolding, note: { kind: 'reminder', text: ADVICE } });
    expect(strip()).toHaveTextContent(HOLD.prompt);
    expect(strip()).not.toHaveTextContent(ADVICE);
  });
  it('explains a skipped decision between holds, not on the visual settings page', () => {
    const v = ALL_STATES.guidedSkipped;
    mount(v);
    expect(strip()).toHaveTextContent(`Already done. ${v.guided!.skipped!.reason}`);
    click('Visual aids');
    expect(strip()).not.toHaveTextContent(v.guided!.skipped!.reason);
  });
  it('allows Drill once Guided finishes without ever counting Guided', () => {
    const { c } = mount(ALL_STATES.guidedDone);
    expect(strip()).toHaveTextContent('Guided finished.');
    click('Start Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
    expect(strip()).not.toHaveTextContent('clean');
  });
  it('only shows the out-of-step explanation in controls', () => {
    mount(ALL_STATES.outOfStep);
    expect(strip()).not.toHaveTextContent(OUT_OF_STEP);
    click('Visual aids');
    expect(strip()).toHaveTextContent(OUT_OF_STEP);
  });
  it('keeps gameplay presses from dismissing options; Escape still closes', () => {
    mount(ALL_STATES.tell);
    click('Visual aids');
    fireEvent.pointerDown(document.body, { button: 2 });
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(screen.getByRole('dialog')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  function run(receipts: readonly ResultReceipt[], extras: Partial<TrainingSessionView> = {}) {
    return fakeTrainingView({
      phase: 'live',
      actions: LIVE_ACTIONS,
      receipts,
      reviewableReceipt: receipts.at(-1)?.id ?? null,
      ...extras,
    });
  }
  it('separates the live number from the frozen receipt, including when a later interruption has no judgment', () => {
    const interrupted = { ...miss, id: 2, unit: null, outcome: 'interrupted' as const, reason: null };
    const view = run([miss, interrupted], { runningAttempt: 7, latestJudged: miss });
    const { c, rerender } = mount(view);
    click('Results, miss');
    expect(strip()).toHaveTextContent('Attempt 7 running');
    expect(strip()).toHaveTextContent('Last result: Attempt 1 missed.');
    expect(strip()).toHaveTextContent(REASON);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    rerender(<TrainingStrip view={{ ...view, runningAttempt: null }} controls={c} onLessons={vi.fn()} />);
    expect(strip()).not.toHaveTextContent(/running/);
    rerender(<TrainingStrip view={{ ...view, runningAttempt: undefined }} controls={c} onLessons={vi.fn()} />);
    expect(strip()).toHaveTextContent('Attempt 2 running');
  });
  it('keeps the last recorded result distinct from a later assisted judgment', () => {
    const aided = { ...miss, assisted: true, reason: null, outcome: 'clean' as const, id: 2, unit: 2 };
    mount(run([miss, aided], { runningAttempt: 3, latestJudged: aided, reviewableReceipt: miss.id }));
    click('Results, clean');
    expect(strip()).toHaveTextContent('Attempt 3 running');
    expect(strip()).toHaveTextContent('Last result: Attempt 2 clean.');
    expect(strip()).toHaveTextContent('Last counted: Attempt 1 missed.');
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Earlier');
    expect(screen.getByRole('button', { name: 'Review miss' })).toBeVisible();
    expect(strip()).not.toHaveTextContent('Last result:');
  });
  it('checks Review at render and again at dispatch, and omits Next without a destination handler', () => {
    const view = run([miss], {
      phase: 'verdict',
      latestJudged: miss,
      next: { techId: 'following', courseId: 'course', title: 'The following lesson', revisit: false },
    });
    const { c, rerender } = mount(view);
    expect(screen.queryByRole('button', { name: /Next:/ })).toBeNull();
    c.canReview.mockReturnValue(false);
    click('Review miss');
    expect(c.review).not.toHaveBeenCalled();
    rerender(<TrainingStrip view={view} controls={c} onLessons={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Results, miss');
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
  });
  it.each([
    [{ ghost: true, stepMarkers: false }, 'The ghost was on'],
    [{ ghost: false, stepMarkers: true }, 'Step markers were on'],
    [{ ghost: true, stepMarkers: true }, 'The ghost and step markers were on'],
    [undefined, 'Aids were on'],
  ] as const)('explains the aids in the receipt rather than the current toggles: %j', (aids, cause) => {
    const aided = { ...miss, assisted: true, aids };
    const { c } = mount(run([aided], { latestJudged: aided, phase: 'verdict' }));
    expect(strip()).toHaveTextContent(`${cause}, so this Drill didn't count toward progress.`);
    expect(screen.queryByRole('button', { name: /Next:/ })).toBeNull();
    if (aids) {
      click('Retry with aids');
      if (aids.ghost) expect(c.setHelp).toHaveBeenCalledWith('ghost', true);
      if (aids.stepMarkers) expect(c.setHelp).toHaveBeenCalledWith('drillStepMarkers', true);
      expect(c.restart).toHaveBeenCalledOnce();
    }
    click('Retry unaided');
    expect(c.retryUnaided).toHaveBeenCalledOnce();
  });
  it('offers the fight only on the latest resting attempt, alongside review, and exits through the session', () => {
    const latest = { ...miss, id: 2, unit: 2 };
    const { c, destinations } = mount(run([miss, latest], { phase: 'verdict', awaitsRestart: true }));
    click('Results, miss');
    expect(screen.getByRole('button', { name: 'Review miss' })).toBeVisible();
    for (const name of ['Fight The Warden', 'Return home']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('tabindex', '-1');
    }
    click('Earlier');
    expect(screen.queryByRole('button', { name: /Fight The Warden|Return home/ })).toBeNull();
    click('Latest');
    click('Fight The Warden');
    expect(c.exit).toHaveBeenCalledOnce();
    expect(c.restart).not.toHaveBeenCalled();
    expect(destinations.onReturn).not.toHaveBeenCalled();
  });
  it('lets a finished Guided run return directly without starting a fight', () => {
    const ending = 'The fight is over.';
    const receipt = { ...miss, mode: 'guided' as const, unit: null, outcome: null, reason: null, ending };
    const { c, destinations } = mount(run([receipt], { mode: 'guided', awaitsRestart: true, ending }));
    click('Phase ended, open results');
    expect(screen.getByRole('button', { name: 'Fight The Warden' })).toBeVisible();
    click('Return home');
    expect(destinations.onReturn).toHaveBeenCalledOnce();
    expect(c.exit).not.toHaveBeenCalled();
  });
  it('keeps exits off cycles, repeating verdicts and the previous attempt while playing', () => {
    const cycle = { ...miss, sectionId: 'loop', cycle: 1 };
    const { c, destinations, rerender } = mount(
      run([cycle], { stats: { unit: 'cycle', attempts: 1, cleanPasses: 0 } }),
    );
    click('Results, miss');
    const exits = () => screen.queryByRole('button', { name: /Fight The Warden|Return home/ });
    expect(exits()).toBeNull();
    click('Close results');
    const props = { controls: c, destinations, onLessons: vi.fn() };
    rerender(<TrainingStrip {...props} view={run([miss], { phase: 'verdict', verdictWaitMs: 2000 })} />);
    click('Results, miss');
    expect(exits()).toBeNull();
    rerender(<TrainingStrip {...props} view={run([miss])} />);
    expect(exits()).toBeNull();
  });
  it('reviews the displayed miss, never a different slip or an old receipt after re-arm', () => {
    const missed = {
      sectionId: 'loop',
      cycle: 2,
      tick: 8,
      name: 'hit',
      reason: REASON,
      tip: 'From the middle, step toward the wave when it is four tiles away.',
    };
    const review = { ...missed, evidence: missed.name };
    const { c, rerender } = mount(run([], { missed, review }));
    expect(strip()).toHaveTextContent(`Missed. ${REASON}`);
    click('Review miss');
    expect(c.review.mock.calls).toEqual([[]]);
    rerender(
      <TrainingStrip onLessons={vi.fn()} controls={c} view={run([], { missed: { ...missed, tick: 12 }, review })} />,
    );
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={c}
        view={run([{ ...miss, tip: missed.tip }], { phase: 'verdict', missed, review })}
      />,
    );
    expect(strip()).toHaveTextContent('Next attempt starts soon.');
    expect(strip()).toHaveTextContent(missed.tip);
    c.canReview.mockReturnValue(true);
    click('Review miss');
    expect(c.review).toHaveBeenLastCalledWith(miss.id);
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={c}
        view={run([], { missed: { ...missed, reason: 'Too far from the marker.', tip: null } })}
      />,
    );
    expect(strip()).toHaveTextContent('Too far from the marker.');
    expect(strip()).not.toHaveTextContent(missed.tip);
    rerender(<TrainingStrip onLessons={vi.fn()} controls={c} view={run([miss])} />);
    expect(strip()).not.toHaveTextContent(REASON);
    expect(strip()).not.toHaveTextContent(missed.tip);
  });
  it('shows the result and lets the learner repeat, play on, or choose another lesson', () => {
    const { c, onLessons } = mount(
      run([miss], {
        phase: 'verdict',
        drillRepeats: false,
        awaitsRestart: true,
        attemptEnd: {
          passed: false,
          reason: 'You moved too late.',
          tip: 'Move a tick earlier.',
          fight: 'paused',
          continued: false,
          measures: [{ name: 'Swings', count: 3 }],
        },
      }),
    );
    expect(strip()).toHaveTextContent('You moved too late.');
    expect(strip()).toHaveTextContent('Move a tick earlier.');
    expect(strip()).toHaveTextContent('Swings 3');
    expect(strip()).not.toHaveTextContent('Next attempt starts soon.');
    click('Try again');
    click('Keep fighting');
    click('Other lessons');
    expect(c.restart).toHaveBeenCalledOnce();
    expect(c.keepFighting).toHaveBeenCalledOnce();
    expect(onLessons).toHaveBeenCalledOnce();
  });

  it.each([
    // [the fight, played on after the attempt, the verdict and its feedback, Keep fighting, Save replay]
    ['paused', false, true, true, true],
    ['ended', false, true, false, true],
    ['playing', true, false, false, false],
    ['ended', true, false, false, false],
  ] as const)('ends a scored attempt with the fight %s (played on: %s)', (fight, continued, feedback, keep, save) => {
    const onSaveReplay = vi.fn();
    const reason = 'The fight ended at tick 20 before the lesson was complete.';
    const attemptEnd = { passed: false, reason, tip: 'Stay behind the pillar.', fight, continued };
    render(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={controls()}
        onSaveReplay={onSaveReplay}
        view={run([], {
          phase: 'verdict',
          drillRepeats: false,
          awaitsRestart: true,
          attemptEnd: { ...attemptEnd, measures: [{ name: 'Swings', count: 3 }] },
        })}
      />,
    );
    for (const text of [`Missed. ${reason}`, attemptEnd.tip, 'Swings 3']) {
      if (feedback) expect(strip()).toHaveTextContent(text);
      else expect(strip()).not.toHaveTextContent(text);
    }
    if (feedback) expect(strip()).not.toHaveTextContent('The lesson is complete.');
    else expect(strip()).toHaveTextContent('The lesson is complete.');
    expect(!!screen.queryByRole('button', { name: 'Keep fighting' })).toBe(keep);
    expect(strip().textContent!.includes('Keep fighting for')).toBe(keep);
    expect(!!screen.queryByRole('button', { name: 'Save replay' })).toBe(save);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it.each([true, false])('says a Drill repeats only where it does (%s), live, set up again or offered', (repeats) => {
    const said = (view: Partial<TrainingSessionView>) => {
      const { unmount } = mount(run([miss], { drillRepeats: repeats, ...view }));
      const text = strip().textContent!;
      unmount();
      return text;
    };
    expect(said({}).includes('Auto-repeat')).toBe(repeats);
    expect(said({ phase: 'preparing' }).includes('Auto-repeat')).toBe(repeats);
    mount(
      run([], {
        drillRepeats: repeats,
        mode: 'guided',
        phase: 'ready',
        guided: { state: 'done', hold: null, playedThrough: true },
      }),
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Drill' }), { pointerType: 'mouse' });
    expect(document.body).toHaveTextContent(
      repeats ? 'Play at full speed. Repeats automatically.' : 'Play at full speed. Pause for results.',
    );
  });

  it('shows a clean verdict before a short drill repeats', () => {
    mount(
      run([], {
        phase: 'verdict',
        lastVerdict: { passed: true, tick: 12, sectionId: null, cycle: null, evidence: null, reason: null },
      }),
    );
    expect(strip()).toHaveTextContent('Clean.');
    expect(strip()).toHaveTextContent('Next attempt starts soon.');
  });

  it('only offers Play again when the ending rests, and starts the next attempt on request', () => {
    const { c } = mount(run([], { phase: 'verdict', ending: 'The fight is over.', awaitsRestart: true }));
    expect(strip()).not.toHaveTextContent('Next attempt starts soon.');
    click('Play again');
    expect(c.restart).toHaveBeenCalledTimes(1);
  });
  it('also offers Play again under a resting Guided ending without asking for a change of mode', () => {
    const { c } = mount(
      run([], {
        mode: 'guided',
        phase: 'live',
        guided: { state: 'done', hold: null, playedThrough: true },
        ending: 'The fight is over.',
        cycle: rhythm(1, 3),
        awaitsRestart: true,
      }),
    );
    expect(strip()).toHaveTextContent('The fight is over.');
    expect(strip().querySelector('.ts-bar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start Drill' })).toBeVisible();
    click('Play again');
    expect(c.restart).toHaveBeenCalledOnce();
  });
  it('says a Guided ending the fight goes on after, with Restart still there and no Play again', () => {
    const goesOn = 'Graardor is dead. The sergeants are still fighting.';
    const handedOver = run([], {
      mode: 'guided',
      phase: 'live',
      guided: { state: 'done', hold: null, playedThrough: true, handedOver: true },
      ending: goesOn,
      cycle: rhythm(1, 3),
    });
    const { c, rerender } = mount(handedOver);
    expect(strip().querySelector('.ts-ending')).toHaveTextContent(goesOn);
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    click('Restart');
    expect(c.restart).toHaveBeenCalledOnce();
    // Once that fight ends too, the ending no longer says what is happening.
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={c}
        view={{ ...handedOver, ending: null, guided: { ...handedOver.guided!, handedOver: false } }}
      />,
    );
    expect(strip().querySelector('.ts-ending')).toBeNull();
  });
  it('says no Guided ending in the moment before a repeating lesson is set up again', () => {
    // Too brief to read (the re-arm's wait): the ending stays in Results, under "Phase ended".
    mount(
      run([], {
        mode: 'guided',
        phase: 'live',
        guided: { state: 'done', hold: null, playedThrough: true, handedOver: false },
        ending: 'The boss is dead: the phase is over.',
        cycle: rhythm(1, 3),
      }),
    );
    expect(strip().querySelector('.ts-ending')).toBeNull();
  });
  it('says why the ghost is the example only on the rail, after a miss, a note or a hold', () => {
    const reason = 'Graardor is out of step. Restart to practice the opening again.';
    const drill = fakeTrainingView({
      phase: 'live',
      actions: LIVE_ACTIONS,
      cycle: rhythm(6, 22),
      help: GHOST_ON,
      assisted: true,
      outOfSync: { reason, reference: true },
      referenceNote: reason,
    });
    const { c, rerender } = mount(drill);
    const line = () => strip().querySelector('.ts-identity .ts-message');
    expect(line()).toHaveTextContent(`Example only. ${reason}`);
    expect(line()).not.toHaveTextContent('hidden');
    const show = (view: TrainingSessionView) =>
      rerender(<TrainingStrip onLessons={vi.fn()} controls={c} view={view} />);
    // A Drill's miss comes first.
    show({ ...drill, missed: { tick: 22, sectionId: 'lane', cycle: 6, name: 'hit', reason: REASON, tip: null } });
    expect(line()).toHaveTextContent(`Missed. ${REASON}`);
    expect(strip()).not.toHaveTextContent(reason);
    // And Guided's note, and its hold, which replaces the rail.
    const between = guided({ help: GHOST_ON, outOfSync: { reason, reference: true }, referenceNote: reason });
    show(between);
    expect(line()).toHaveTextContent(`Example only. ${reason}`);
    show({ ...between, note: { kind: 'reminder', text: ADVICE } });
    expect(line()).toHaveTextContent(ADVICE);
    expect(strip()).not.toHaveTextContent(reason);
    show({ ...between, phase: 'holding', cycle: window1(0), guided: { state: 'holding', hold: HOLD } });
    expect(strip()).toHaveTextContent(HOLD.prompt);
    expect(strip()).not.toHaveTextContent(reason);
    // Nothing once the session stops saying it.
    show({ ...drill, referenceNote: null });
    expect(line()).toBeNull();
  });
  it('keeps each tip with its own cause in Results, without repeating the deciding slip', () => {
    const slip = {
      sectionId: 'loop',
      cycle: 1,
      tick: 6,
      name: 'wave',
      reason: 'A shadow wave hit you.',
      tip: 'From the middle, step toward the wave when it is four tiles away.',
    };
    const second = {
      ...slip,
      name: 'fireball',
      reason: 'A Shadow Crash fireball landed on you.',
      tip: 'Step one tile to the side of the line of fireballs.',
    };
    mount(run([{ ...miss, reason: slip.reason, tip: slip.tip, slips: [slip, second] }]));
    click(/Results, miss/);
    expect(screen.getByText(slip.tip).nextElementSibling).toHaveTextContent(slip.reason);
    click('Details');
    expect(screen.getAllByText(slip.tip)).toHaveLength(1);
    expect(screen.getByText(second.reason).nextElementSibling).toHaveTextContent(second.tip);
  });
  it('keeps the instruction above the tip only on the Guided hold that supplies it', () => {
    const v = ALL_STATES.guidedWrong;
    const tip = 'From the middle, step toward the wave when it is four tiles away.';
    const { c, rerender } = mount({ ...v, guided: { ...v.guided!, hold: { ...v.guided!.hold!, tip } } });
    expect(screen.getByText(tip)).toBeVisible();
    rerender(<TrainingStrip onLessons={vi.fn()} controls={c} view={v} />);
    expect(screen.queryByText(tip)).toBeNull();
  });
  it('opens the offered lesson for reading without discarding the selected result', () => {
    const practice = vi.fn();
    const v = run([miss]);
    const one: PracticeOffer = { techId: 'one', title: 'Dodge the fireballs', checks: ['hit'] };
    const offersFor = vi.fn((): PracticeOffer[] => [one]);
    render(
      <TrainingStrip onLessons={vi.fn()} controls={controls()} view={v} offersFor={offersFor} onPractice={practice} />,
    );
    click(/Results, miss/);
    expect(offersFor).toHaveBeenCalledWith(miss);
    expect(practice).not.toHaveBeenCalled();
    click('View lesson: Dodge the fireballs');
    expect(practice.mock.calls).toEqual([[one]]);
    expect(screen.getByRole('dialog', { name: 'Results' })).toBeVisible();
    // Separate practice is in no list: the offer starts it, on the world it names.
    const two = {
      techId: 'two',
      title: 'Move as the boss turns',
      checks: ['hit'],
      variation: 3,
      unlisted: true,
    } as const;
    offersFor.mockReturnValue([two]);
    click(/Results, miss/);
    click(/Results, miss/);
    click('Watch: Move as the boss turns');
    expect(practice).toHaveBeenLastCalledWith(two);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  describe('after a miss', () => {
    const offer = (techId: string, more: Partial<PracticeOffer> = {}): PracticeOffer => ({
      techId,
      title: `Practice ${techId}`,
      checks: ['hit'],
      ...more,
    });
    function missed(offers: PracticeOffer[], receipt: ResultReceipt = miss, view: Partial<TrainingSessionView> = {}) {
      const c = controls();
      const onPractice = vi.fn();
      const shown = { ...run([receipt]), phase: 'verdict' as const, actions: LIVE_ACTIONS, ...view };
      render(
        <TrainingStrip
          onLessons={vi.fn()}
          controls={c}
          view={shown}
          offersFor={() => offers}
          onPractice={onPractice}
        />,
      );
      return { c, onPractice };
    }

    it.each([
      ['listed', offer('one')],
      ['unlisted', offer('two', { unlisted: true, variation: 3 })],
    ] as const)('offers the one lesson that practices it, %s', (_, only) => {
      const { onPractice, c } = missed([only]);
      click(`Practice: ${only.title}`);
      expect(onPractice.mock.calls).toEqual([[only]]);
      expect(c.restart).not.toHaveBeenCalled();
    });
    it.each([
      ['the way back in a recovery lesson', true, 'Show how to recover', 'Practice: Practice one'],
      ['the practice in any other', false, 'Practice: Practice one', 'Show this case done right'],
    ] as const)('shows one next step where it has both, %s, with the other in Results', (_, recovery, shown, other) => {
      const both = { ...miss, matching: { variation: 2, recovery } };
      const { c, onPractice } = missed([offer('one')], both);
      expect(screen.queryByRole('button', { name: other })).toBeNull();
      click(shown);
      expect(c.openExample).toHaveBeenCalledTimes(recovery ? 1 : 0);
      expect(onPractice).toHaveBeenCalledTimes(recovery ? 0 : 1);
      click(/Results, miss/);
      expect(screen.getByRole('button', { name: /^Show / })).toBeVisible();
      expect(screen.getByRole('button', { name: 'View lesson: Practice one' })).toBeVisible();
    });
    it('shows the example where there is no one lesson to practice, and the practice where the case is not known', () => {
      missed([offer('one'), offer('two')], { ...miss, matching: { variation: 2, recovery: false } });
      expect(screen.getByRole('button', { name: 'Show this case done right' })).toBeVisible();
      cleanup();
      missed([offer('one')], miss);
      expect(screen.getByRole('button', { name: 'Practice: Practice one' })).toBeVisible();
    });
    it('shows it on a miss the fight goes on from by the same rule, from what that miss carries', () => {
      const missed = { tick: 7, sectionId: 'lane', cycle: 2, name: 'hit', reason: REASON };
      const help = { practice: [], setup: 'west', matching: { variation: 4, recovery: false } };
      const c = controls();
      const onPractice = vi.fn();
      const offersFor = vi.fn(() => [offer('one')]);
      const props = { onLessons: vi.fn(), controls: c, offersFor, onPractice };
      const { rerender } = render(<TrainingStrip {...props} view={run([], { missed: { ...missed, help } })} />);
      expect(offersFor).toHaveBeenCalledWith(help);
      click('Practice: Practice one');
      expect(onPractice).toHaveBeenCalledOnce();
      expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
      const recovering = { ...help, matching: { variation: 4, recovery: true } };
      rerender(<TrainingStrip {...props} view={run([], { missed: { ...missed, help: recovering } })} />);
      expect(screen.queryByRole('button', { name: /^Practice: / })).toBeNull();
      click('Show how to recover');
      expect(c.openExample.mock.calls).toEqual([[4]]);
      // A one-shot attempt still being played says nothing of it before its result.
      rerender(<TrainingStrip {...props} view={run([], { missed })} />);
      expect(screen.queryByRole('button', { name: /^(Practice: |Show )/ })).toBeNull();
    });
    it('leaves a choice of several to Results, and offers nothing where there is nothing', () => {
      missed([offer('one'), offer('two')]);
      expect(screen.queryByRole('button', { name: /^Practice: / })).toBeNull();
      click(/Results, miss/);
      expect(screen.getAllByRole('button', { name: /^View lesson: / })).toHaveLength(2);
      cleanup();
      missed([]);
      expect(screen.queryByRole('button', { name: /^Practice: / })).toBeNull();
    });
    it('shows the example of a known case on the miss, in Results and in Review, and of no other', () => {
      const known = { ...miss, matching: { variation: 2, recovery: false } };
      const { c } = missed([], known);
      click('Show this case done right');
      expect(c.openExample.mock.calls).toEqual([[2]]);
      click(/Results, miss/);
      click('Show this case done right');
      expect(c.openExample).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('dialog')).toBeNull();
      cleanup();
      const review = missed(
        [],
        { ...miss, matching: { variation: 1, recovery: true } },
        {
          mode: 'review',
          phase: 'reviewing',
          reviewReturn: { attempt: 1, mode: 'solo' },
          reviewableReceipt: miss.id,
        },
      );
      click('Show how to recover');
      expect(review.c.openExample.mock.calls).toEqual([[1]]);
      cleanup();
      missed([]);
      expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
    });
  });

  describe('the way back from practice a miss offered', () => {
    const back = { techId: 'lap', title: 'Run the full cycle', detail: 'West wall · Drill', label: 'Back to lesson' };
    const MAIN = /^Back to: Run the full cycle/;
    function practicing(view: TrainingSessionView) {
      const open = vi.fn();
      const c = controls();
      render(
        <TrainingStrip
          onLessons={vi.fn()}
          onOpenLesson={vi.fn()}
          controls={c}
          view={view}
          wayBack={{ ...back, open }}
        />,
      );
      return { open, c };
    }

    it('waits in the top row while the practice goes on and after a miss', () => {
      for (const view of [
        { ...run([]), phase: 'live' as const, actions: LIVE_ACTIONS },
        { ...run([miss]), phase: 'verdict' as const, actions: LIVE_ACTIONS },
      ]) {
        const { open, c } = practicing(view);
        expect(screen.queryByRole('button', { name: MAIN })).toBeNull();
        click('Back to lesson');
        expect(open).toHaveBeenCalledOnce();
        expect(c.exit).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Exit lesson' })).toHaveTextContent(/^Exit$/);
        cleanup();
      }
    });
    it('is the main action once a Drill is clean, over a retry, with the next lesson left to Results', () => {
      const clean = { ...miss, outcome: 'clean' as const, reason: null };
      const next = { techId: 'after', title: 'What comes next', courseId: 'course', revisit: false };
      const { open, c } = practicing({
        ...run([clean]),
        latestJudged: clean,
        phase: 'verdict',
        actions: LIVE_ACTIONS,
        next,
      });
      expect(screen.queryByRole('button', { name: 'Back to lesson' })).toBeNull();
      expect(screen.queryByRole('button', { name: /What comes next/ })).toBeNull();
      expect(screen.getByRole('button', { name: MAIN })).toHaveTextContent('West wall · Drill');
      click(MAIN);
      expect(open).toHaveBeenCalledOnce();
      click('Retry this step');
      expect(c.restart).toHaveBeenCalledOnce();
      click(/Results, clean/);
      expect(screen.getByRole('button', { name: /What comes next/ })).toBeVisible();
    });
    it('is the main action once Guided is played through, over the Drill', () => {
      const { open, c } = practicing(
        guided({ phase: 'ready', guided: { state: 'between', hold: null, playedThrough: true } }),
      );
      click(MAIN);
      expect(open).toHaveBeenCalledOnce();
      click('Drill this step');
      expect(c.startDrill).toHaveBeenCalledOnce();
    });
  });

  it('keeps the selected receipt and scroll through re-arm, replacement and eviction, then navigates only on demand', () => {
    const first = run([miss]);
    const { c, rerender } = mount(first);
    click(/Results, miss/);
    const reader = screen.getByRole('dialog');
    const box = reader.querySelector('.ts-reader')!;
    box.scrollTop = 16;
    fireEvent.pointerDown(document.body, { button: 2 });
    const second = { ...miss, id: 2, unit: 2, reason: 'Other miss.' };
    rerender(<TrainingStrip onLessons={vi.fn()} view={run([second])} controls={c} />);
    expect(reader).toHaveTextContent(REASON);
    expect(reader).not.toHaveTextContent('Other miss.');
    expect(box.scrollTop).toBe(16);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Latest');
    expect(screen.getByRole('dialog')).toHaveTextContent('Other miss.');
    c.canReview.mockReturnValue(true);
    click('Review miss');
    expect(c.review).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('Earlier walks settled units; a stale replay is never silently played', () => {
    const second = { ...miss, id: 2, unit: 2, reason: 'later' };
    const { c } = mount(run([miss, second]));
    click(/Results, miss/);
    click('Earlier');
    expect(screen.getByRole('dialog')).toHaveTextContent('Attempt 1');
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Latest');
    c.canReview.mockReturnValue(false);
    click('Review miss');
    expect(c.review).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeVisible();
  });
  it('lists reminders under their own heading after the misses, with their count, and a clean one stays clean', () => {
    const report = (cycle: number, hazardCount: number, reminderCount: number) => ({
      sectionId: 'loop',
      cycle,
      passed: hazardCount === 0,
      complete: true,
      hazards: [{ name: 'shadow wave hit', count: hazardCount, reasons: hazardCount === 0 ? [] : [REASON] }],
      missed: [],
      reminders: [{ kind: 'hazard' as const, name: 'stopped attacking', advice: ADVICE, count: reminderCount }],
      ended: null,
      measures: [],
    });
    mount(run([{ ...miss, reports: [report(1, 1, 1), report(2, 0, 1)] }]));
    click(/Results, miss/);
    const reader = screen.getByRole('dialog');
    const heading = within(reader).getByRole('heading', { name: 'Reminders' });
    expect(within(reader).getByTestId('training-reminder')).toHaveTextContent(`${ADVICE} ×2`);
    // After every miss of the receipt.
    const slips = within(reader).getAllByText('Shadow wave hit');
    expect(slips.at(-1)!.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.closest('[data-outcome]')).toBeNull();

    // A clean attempt whose only shortfall was a reminder is clean, with the reminder said apart.
    const clean = {
      ...miss,
      id: 2,
      outcome: 'clean' as const,
      evidence: null,
      reason: null,
      reports: [report(1, 0, 3)],
    };
    cleanup();
    mount(run([clean], { reviewableReceipt: null }));
    click(/Results, clean/);
    const page = screen.getByRole('dialog');
    expect(within(page).getByText('Clean')).toHaveAttribute('data-outcome', 'clean');
    expect(within(page).getByTestId('training-reminder')).toHaveTextContent(`${ADVICE} ×3`);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
  });
  it('retains an unread phase ending through a later judgment, and never calls it a pass', () => {
    const end = { ...miss, id: 2, unit: null, outcome: null, evidence: null, reason: null, ending: 'The fight ended.' };
    const { c, rerender } = mount(run([end]));
    rerender(<TrainingStrip onLessons={vi.fn()} view={run([{ ...miss, id: 3 }])} controls={c} />);
    click('Phase ended, open results');
    expect(screen.getByRole('dialog')).toHaveTextContent(end.ending);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/Clean|Miss/);
    click('Close results');
    expect(screen.queryByRole('button', { name: /Phase ended/ })).toBeNull();
  });
});
