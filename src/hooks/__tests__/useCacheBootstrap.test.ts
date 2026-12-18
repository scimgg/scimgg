// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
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
  // Sounds are no part of start-up: an encounter warms its own once its scene settles (useEventAudioScope).
  it('opens the gate once the start-up assets have loaded, warming no sounds', async () => {
    const cache = fakeCacheManager();
    const warmSounds = vi.spyOn(AudioEngine.prototype, 'warmSounds');
    // Stable refs, as App's are: new ones would restart the bootstrap effect on every render.
    const refs = {
      bindingsRef: { current: fakeBindings() },
      cacheManagerRef: { current: cache.manager },
    };
    const { result } = renderHook(() => useCacheBootstrap(refs));

    act(() => cache.load());
    expect(result.current.bootstrapState.isFullyLoaded).toBe(false);

    await act(async () => {
      assets.finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.bootstrapState.isFullyLoaded).toBe(true);
    expect(warmSounds).not.toHaveBeenCalled();
  });
});
