// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type LeaveSiteGuardInput, useLeaveSiteGuard } from '../useLeaveSiteGuard';

const FIGHT: LeaveSiteGuardInput = {
  sceneKind: 'encounter',
  outcomePhase: 'active',
  playerFailed: false,
  replaying: false,
  currentTick: 12,
};

function beforeUnloadListeners(spy: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } }) {
  return spy.mock.calls.filter(([type]) => type === 'beforeunload').map(([, listener]) => listener);
}

/** Dispatch a cancelable `beforeunload` and report whether a listener asked for the prompt. */
function dispatchBeforeUnload() {
  const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
  const preventDefault = vi.spyOn(event, 'preventDefault');
  window.dispatchEvent(event);
  return { prevented: preventDefault.mock.calls.length > 0, returnValue: event.returnValue };
}

describe('useLeaveSiteGuard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for the leave prompt during a fight in progress', () => {
    const { unmount } = renderHook(() => useLeaveSiteGuard(FIGHT));

    const result = dispatchBeforeUnload();
    expect(result.prevented).toBe(true);
    expect(result.returnValue).toBe('');

    unmount();
    expect(dispatchBeforeUnload().prevented).toBe(false);
  });

  it.each<[string, Partial<LeaveSiteGuardInput>]>([
    ['the lobby', { sceneKind: 'lobby' }],
    ['a loading scene', { sceneKind: 'loading' }],
    ['encounter setup before the first tick', { currentTick: 0 }],
    ['a resolving fight', { outcomePhase: 'resolving' }],
    ['a won fight', { outcomePhase: 'victory' }],
    ['a death', { playerFailed: true }],
    ['replay playback', { replaying: true }],
  ])('does not register in %s', (_name, override) => {
    const add = vi.spyOn(window, 'addEventListener');
    const { unmount } = renderHook(() => useLeaveSiteGuard({ ...FIGHT, ...override }));

    expect(beforeUnloadListeners(add)).toHaveLength(0);
    expect(dispatchBeforeUnload().prevented).toBe(false);
    unmount();
  });

  it('registers once for the fight, not every tick, and drops the listener when the fight ends', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { rerender, unmount } = renderHook((input: LeaveSiteGuardInput) => useLeaveSiteGuard(input), {
      initialProps: { ...FIGHT, currentTick: 0 },
    });
    expect(beforeUnloadListeners(add)).toHaveLength(0);

    rerender({ ...FIGHT, currentTick: 1 });
    rerender({ ...FIGHT, currentTick: 2 });
    rerender({ ...FIGHT, currentTick: 3 });
    expect(beforeUnloadListeners(add)).toHaveLength(1);
    expect(dispatchBeforeUnload().prevented).toBe(true);

    rerender({ ...FIGHT, currentTick: 4, playerFailed: true });
    expect(beforeUnloadListeners(remove)).toEqual(beforeUnloadListeners(add));
    expect(dispatchBeforeUnload().prevented).toBe(false);
    unmount();
  });
});
