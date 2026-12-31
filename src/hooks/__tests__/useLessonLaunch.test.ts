// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LessonLaunch } from '../../training/lessonLaunch';
import { type LessonLaunchOptions, useLessonLaunch } from '../useLessonLaunch';

const WEST = { encounter: 'great_olm', key: 'wall', choice: 'west' } as const;
const DRILL: LessonLaunch = { kind: 'practice', techId: 'olm-mage-cycle', mode: 'drill', filter: WEST };
const GUIDED: LessonLaunch = { kind: 'practice', techId: 'olm-mage-drag', mode: 'guided' };
const PLAY: LessonLaunch = { kind: 'example', techId: 'olm-mage-cycle', variation: 1, play: true };
const TOUR: LessonLaunch = { kind: 'tour', tourId: 'advanced' };

function launcher(protectedActivity: string | null, overrides: Partial<LessonLaunchOptions> = {}) {
  const perform = vi.fn();
  const preview = vi.fn();
  const options = (activity: string | null): LessonLaunchOptions => ({
    protectedActivity: activity,
    ends: (launch) => !(launch.kind === 'tour' && launch.tourId === 'main'),
    describe: (launch) =>
      launch.kind === 'tour'
        ? { destination: `${launch.tourId} tour`, action: 'Start tour' }
        : { destination: launch.techId, action: launch.kind === 'example' ? 'Play example' : launch.mode },
    perform,
    preview,
    ...overrides,
  });
  const hook = renderHook((activity: string | null) => useLessonLaunch(options(activity)), {
    initialProps: protectedActivity,
  });
  return { ...hook, perform, preview, current: () => hook.result.current };
}

describe('lesson launches', () => {
  it('starts at once, unasked, when nothing live runs', () => {
    const { current, perform } = launcher(null);
    for (const launch of [DRILL, GUIDED, PLAY, TOUR]) act(() => current().onLaunch(launch));
    expect(perform.mock.calls.map(([launch]) => launch)).toEqual([DRILL, GUIDED, PLAY, TOUR]);
    expect(current().pendingLeave).toBeNull();
  });

  it('asks once before ending something live, naming what ends, where it goes and what it does', () => {
    const { current, perform } = launcher('your Zulrah fight');
    act(() => current().onLaunch(DRILL));
    expect(perform).not.toHaveBeenCalled();
    expect(current().pendingLeave).toEqual({
      current: 'your Zulrah fight',
      destination: 'olm-mage-cycle',
      action: 'drill',
    });
    // Cancel changes nothing.
    act(() => current().onCancelLeave());
    expect(current().pendingLeave).toBeNull();
    expect(perform).not.toHaveBeenCalled();
    act(() => current().onConfirmLeave());
    expect(perform).not.toHaveBeenCalled();
    // Confirm starts exactly the launch asked about, filter and all, once.
    act(() => current().onLaunch(DRILL));
    act(() => current().onConfirmLeave());
    expect(perform.mock.calls).toEqual([[DRILL]]);
    expect(current().pendingLeave).toBeNull();
    act(() => current().onConfirmLeave());
    expect(perform).toHaveBeenCalledTimes(1);
  });

  it('asks the same before a tour, and resumes a tour already running without asking', () => {
    const { current, perform } = launcher('Getting started');
    act(() => current().onLaunch(TOUR));
    expect(current().pendingLeave).toEqual({
      current: 'Getting started',
      destination: 'advanced tour',
      action: 'Start tour',
    });
    act(() => current().onConfirmLeave());
    expect(perform.mock.calls).toEqual([[TOUR]]);
    const resume: LessonLaunch = { kind: 'tour', tourId: 'main' };
    act(() => current().onLaunch(resume));
    expect(perform.mock.calls.at(-1)).toEqual([resume]);
    expect(current().pendingLeave).toBeNull();
  });

  it('never confirms a launch the learner has moved on from', () => {
    const { current, perform } = launcher('Run the full 4:1 cycle');
    // A newer launch replaces the one waiting: Confirm starts the newer only.
    act(() => current().onLaunch(DRILL));
    act(() => current().onLaunch(PLAY));
    expect(current().pendingLeave).toMatchObject({ action: 'Play example' });
    act(() => current().onConfirmLeave());
    expect(perform.mock.calls).toEqual([[PLAY]]);
    // A change of selection drops the one waiting: a later Confirm starts nothing.
    act(() => current().onLaunch(GUIDED));
    act(() => current().onSelectLesson({ techId: 'olm-mage-splash' }));
    expect(current().pendingLeave).toBeNull();
    act(() => current().onConfirmLeave());
    expect(perform).toHaveBeenCalledTimes(1);
  });

  it('confirms the launch waiting now, even within the handler that replaced it', () => {
    const { current, perform } = launcher('Run the full 4:1 cycle');
    act(() => {
      current().onLaunch(DRILL);
      current().onLaunch(GUIDED);
      current().onConfirmLeave();
    });
    expect(perform.mock.calls).toEqual([[GUIDED]]);
  });
});

describe('lesson selection', () => {
  it('shows the held opening of the lesson selected while nothing live runs, and never launches', () => {
    const { current, perform, preview } = launcher(null);
    act(() => current().onSelectLesson({ techId: 'olm-mage-cycle', variation: 1, filter: WEST }));
    act(() => current().onSelectLesson(null));
    expect(preview.mock.calls).toEqual([[{ techId: 'olm-mage-cycle', variation: 1, filter: WEST }], [null]]);
    expect(perform).not.toHaveBeenCalled();
  });

  it('does nothing at all while something live runs', () => {
    const { current, perform, preview, rerender } = launcher('your Zulrah fight');
    act(() => current().onSelectLesson({ techId: 'olm-mage-cycle' }));
    act(() => current().onSelectLesson(null));
    expect(preview).not.toHaveBeenCalled();
    expect(perform).not.toHaveBeenCalled();
    // Once nothing live runs, selection shows the opening again.
    rerender(null);
    act(() => current().onSelectLesson({ techId: 'olm-mage-cycle' }));
    expect(preview).toHaveBeenCalledTimes(1);
  });
});
