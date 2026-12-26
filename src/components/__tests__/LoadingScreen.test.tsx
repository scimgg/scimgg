// @vitest-environment happy-dom

import { act, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CacheDownloadState } from '../../cache/CacheManager';
import { TIPS, tipsForDevice } from '../../data/tips';
import { presetGpuStatus } from '../../util/gpuDetection';
import { formatTipText, LoadingScreen } from '../LoadingScreen';

const touchOnly = vi.hoisted(() => ({ current: false }));
vi.mock('../../hooks/useIsTouchOnly', () => ({ useIsTouchOnly: () => touchOnly.current }));

function progress(percent: number): CacheDownloadState {
  return { status: 'loading', stage: 'downloading', percent, detail: `${percent} of 100 MB` };
}

describe('LoadingScreen', () => {
  beforeEach(() => {
    presetGpuStatus({ status: 'hardware', renderer: 'test', vendor: null });
  });

  afterEach(() => {
    presetGpuStatus(null);
    touchOnly.current = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  // Cache progress lands faster than React commits. If a progress change made the screen schedule a
  // second update from an effect, every commit's passive effects would carry one, and React logs
  // "Maximum update depth exceeded" once 50 commits in a row do.
  it('renders each progress update in a single commit', () => {
    let commits = 0;
    const tree = (state: CacheDownloadState) => (
      <Profiler
        id="loading"
        onRender={() => {
          commits += 1;
        }}
      >
        <LoadingScreen cacheState={state} isFullyLoaded={false} />
      </Profiler>
    );
    const { rerender } = render(tree(progress(0)));
    commits = 0;

    for (let percent = 1; percent <= 5; percent += 1) rerender(tree(progress(percent)));

    expect(commits).toBe(5);
    expect(screen.getByText('Downloading Cache')).toBeTruthy();
    expect(screen.getByText('5 of 100 MB')).toBeTruthy();
  });

  it('derives the status line from the cache state', () => {
    const { rerender } = render(<LoadingScreen cacheState={{ status: 'idle' }} isFullyLoaded={false} />);
    expect(screen.getByText('Initializing...')).toBeTruthy();

    rerender(<LoadingScreen cacheState={{ status: 'success' }} isFullyLoaded={false} />);
    expect(screen.getByText('Loading Assets')).toBeTruthy();
    expect(screen.getByText('Preparing game world...')).toBeTruthy();

    rerender(<LoadingScreen cacheState={{ status: 'success' }} isFullyLoaded />);
    expect(screen.queryByText('Loading Assets')).toBeNull();
    expect(screen.queryByText('Preparing game world...')).toBeNull();

    rerender(<LoadingScreen cacheState={{ status: 'error', message: 'Network down' }} isFullyLoaded={false} />);
    expect(screen.getByText('Error')).toBeTruthy();
    expect(screen.getByText('Network down')).toBeTruthy();
  });

  it('offers to turn offline play off after an error, when a worker answers for the page', () => {
    const failed = <LoadingScreen cacheState={{ status: 'error', message: 'Damaged' }} isFullyLoaded={false} />;
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: { controller: null } });
    const { rerender } = render(failed);
    expect(screen.queryByRole('link')).toBeNull();

    vi.stubGlobal('navigator', { ...navigator, serviceWorker: { controller: {} } });
    rerender(<LoadingScreen cacheState={progress(10)} isFullyLoaded={false} />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(failed);
    expect(screen.getByRole('link', { name: 'Turn off offline play' })).toHaveAttribute('href', '/offline-reset.html');
  });

  /** Every tip text the screen shows across one full rotation of this device's list. */
  function shownTips(): Set<string> {
    vi.useFakeTimers();
    const { container } = render(<LoadingScreen cacheState={progress(10)} isFullyLoaded={false} />);
    const shown = new Set<string>();
    const read = () => container.querySelector('.loading-tip-text')?.textContent ?? '';
    shown.add(read());
    // A tip changes 600ms (its fade) after each 6s tick, so read 600ms past every tick.
    act(() => {
      vi.advanceTimersByTime(600);
    });
    for (let step = 0; step < TIPS.length; step += 1) {
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      shown.add(read());
    }
    return shown;
  }

  it('rotates through every desktop tip and no touch-only tip on a mouse and keyboard device', () => {
    const shown = shownTips();
    expect(shown).toEqual(new Set(tipsForDevice(false, 'Alt').map((tip) => tip.text)));
    for (const tip of TIPS.filter((t) => t.device === 'touch')) expect(shown.has(tip.text)).toBe(false);
  });

  it('rotates through every touch tip and no desktop tip on a touch-only device', () => {
    touchOnly.current = true;
    const shown = shownTips();
    expect(shown).toEqual(new Set(tipsForDevice(true, 'Alt').map((tip) => tip.text)));
    for (const tip of TIPS.filter((t) => t.device === 'desktop')) expect(shown.has(tip.text)).toBe(false);
  });
});

describe('tipsForDevice', () => {
  it('leaves both devices tips to show, and shares the device-neutral ones', () => {
    const desktop = tipsForDevice(false, 'Alt');
    const touch = tipsForDevice(true, 'Alt');
    expect(desktop.length).toBeGreaterThan(0);
    expect(touch.length).toBeGreaterThan(0);
    for (const tip of TIPS.filter((t) => t.device === undefined)) {
      expect(desktop).toContain(tip);
      expect(touch).toContain(tip);
    }
  });
});

describe('tipsForDevice layout key', () => {
  const layoutTips = (key: string) => tipsForDevice(false, key).filter((tip) => tip.text.startsWith('Hold '));

  it('names the bound key, and leaves out the tips that need it when unbound', () => {
    expect(layoutTips('Alt')).toHaveLength(4);
    expect(layoutTips('L').map((tip) => tip.text)).toContain('Hold L and scroll over a movable panel to resize it.');
    expect(tipsForDevice(false, 'L').some((tip) => /\bAlt\b|\{/.test(tip.text))).toBe(false);
    expect(layoutTips('')).toEqual([]);
    expect(tipsForDevice(false, '')).toHaveLength(tipsForDevice(false, 'L').length - 4);
  });

  it('marks the bound key in the tip, whatever character it is', () => {
    for (const key of ['L', '[', 'Space']) {
      const { container, unmount } = render(<p>{formatTipText(`Hold ${key} and Right-click a [L] thing.`, key)}</p>);
      expect([...container.querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual([key, 'Right-click']);
      expect(container.textContent).toBe(`Hold ${key} and Right-click a [L] thing.`);
      unmount();
    }
  });
});

describe('formatTipText', () => {
  it('marks whole key names only', () => {
    const { container } = render(<p>{formatTipText('Hold Alt and Right-click. Alternate Escape stays plain.')}</p>);
    const keys = [...container.querySelectorAll('kbd')].map((kbd) => kbd.textContent);
    expect(keys).toEqual(['Alt', 'Right-click']);
    expect(container.textContent).toBe('Hold Alt and Right-click. Alternate Escape stays plain.');
  });
});
