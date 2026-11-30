// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EventAudioPlayer } from '../../audio';
import { FRAME_SOUND_IDS } from '../../audio/frameSoundManifest';
import type { CacheManager } from '../../cache/CacheManager';
import { useCacheBootstrap } from '../useCacheBootstrap';
import type { EncounterManagerBindings } from '../useEncounterManager';

const assets = vi.hoisted(() => ({ finish: () => {} }));

vi.mock('../../services/AssetPreloader', () => ({
  preloadAllAssets: () =>
    new Promise<void>((resolve) => {
      assets.finish = resolve;
    }),
  preloadDeferredAssets: () => Promise.resolve(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A cache manager that reports `LOADED` when told to, with every loader absent. */
function fakeCacheManager() {
  let listener: (state: { state: string }) => void = () => {};
  const manager = new Proxy(
    {
      subscribe: (next: typeof listener) => {
        listener = next;
        return () => {};
      },
      getDownloadState: () => ({ status: 'idle' }),
      ensureCache: () => new Promise<void>(() => {}),
    } as Record<string | symbol, unknown>,
    { get: (target, key) => (key in target ? target[key] : () => null) },
  );
  return { manager: manager as unknown as CacheManager, load: () => listener({ state: 'LOADED' }) };
}

function fakeBindings(): EncounterManagerBindings {
  const engine = {
    setObjTypeLoader: vi.fn(),
    setInventory: vi.fn(),
    setEquipment: vi.fn(),
    setCombatSupplies: vi.fn(),
    getState: vi.fn(),
    reapplyArenaConfig: vi.fn(),
  };
  return {
    engineRef: { current: engine },
    playerEquipmentRef: { current: {} },
    playerInventoryRef: { current: {} },
    playerCombatSuppliesRef: { current: {} },
    setSimulationState: vi.fn(),
  } as unknown as EncounterManagerBindings;
}

describe('useCacheBootstrap', () => {
  it('warms the frame sounds once the start-up assets have loaded, without holding the gate', async () => {
    const cache = fakeCacheManager();
    const warm = vi.fn();
    // Stable refs, as App's are: new ones would restart the bootstrap effect on every render.
    const refs = {
      bindingsRef: { current: fakeBindings() },
      cacheManagerRef: { current: cache.manager },
      eventAudioPlayerRef: { current: { warm } as unknown as EventAudioPlayer } as MutableRefObject<EventAudioPlayer>,
    };
    const { result } = renderHook(() => useCacheBootstrap(refs));

    act(() => cache.load());
    expect(warm).not.toHaveBeenCalled();
    expect(result.current.bootstrapState.isFullyLoaded).toBe(false);

    await act(async () => {
      assets.finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.bootstrapState.isFullyLoaded).toBe(true);
    expect(warm).toHaveBeenCalledExactlyOnceWith(FRAME_SOUND_IDS);
  });
});
