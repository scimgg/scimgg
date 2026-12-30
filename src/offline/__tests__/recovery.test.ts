// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_CACHE, RECOVERY_PAGE } from '../offlineFiles';

/** The two pages that have to work when the game's own script does not, so theirs is inline. */
const parsePage = (file: string) => new DOMParser().parseFromString(readFileSync(file, 'utf-8'), 'text/html');
const inlineScript = (file: string) => parsePage(file).querySelector('script:not([src])')!.textContent!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the startup message in index.html', () => {
  const listeners: [string, EventListener, boolean | undefined][] = [];
  let root: HTMLElement;
  const start = (controller: unknown) => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { serviceWorker: { controller } });
    document.body.innerHTML = '<div id="root"></div><script type="text/plain"></script><img alt="" />';
    root = document.getElementById('root')!;
    const listen = (type: string, listener: EventListener, capture?: boolean) => {
      listeners.push([type, listener, capture]);
      window.addEventListener(type, listener, capture);
    };
    new Function('addEventListener', inlineScript('index.html'))(listen);
  };
  const settle = () => vi.advanceTimersByTime(1_000);
  afterEach(() => {
    for (const [type, listener, capture] of listeners.splice(0)) window.removeEventListener(type, listener, capture);
  });

  it.each([
    ['throws', () => window.dispatchEvent(new Event('error'))],
    ['rejects', () => window.dispatchEvent(new Event('unhandledrejection'))],
    ['does not load', () => document.querySelector('script')!.dispatchEvent(new Event('error'))],
  ])('links to the recovery page when the script %s', (_, fail) => {
    start({});
    fail();
    settle();
    expect(root.querySelector('a')?.getAttribute('href')).toBe(RECOVERY_PAGE);
  });

  it('is silent without a worker, for other files, and once the game is on screen', () => {
    start(null);
    window.dispatchEvent(new Event('error'));
    settle();
    expect(root.innerHTML).toBe('');

    start({});
    document.querySelector('img')!.dispatchEvent(new Event('error'));
    settle();
    expect(root.innerHTML).toBe('');

    window.dispatchEvent(new Event('error'));
    root.innerHTML = '<p>game</p>';
    settle();
    window.dispatchEvent(new Event('error'));
    settle();
    expect(root.innerHTML).toBe('<p>game</p>');
  });
});

describe('the recovery page', () => {
  const file = `public${RECOVERY_PAGE}`;
  const replace = vi.fn();
  const unregister = vi.fn(async () => true);
  const getRegistration = vi.fn(async () => ({ unregister }));
  const deleteCache = vi.fn(async () => true);
  beforeEach(() => {
    const page = parsePage(file);
    page.querySelector('script')!.remove();
    document.body.innerHTML = page.body.innerHTML;
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });
    vi.stubGlobal('caches', { delete: deleteCache });
    new Function('location', inlineScript(file))({ replace });
  });
  afterEach(() => vi.clearAllMocks());

  it('does nothing until pressed, then turns off offline play alone and opens the game', async () => {
    expect(document.body.textContent).toContain('settings and other saved data are kept');
    expect(getRegistration).not.toHaveBeenCalled();
    document.querySelector('button')!.click();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(getRegistration).toHaveBeenCalledWith('/');
    expect(unregister).toHaveBeenCalledOnce();
    expect(deleteCache.mock.calls).toEqual([[OFFLINE_CACHE]]);
  });

  it('says when it failed, and can be pressed again', async () => {
    unregister.mockRejectedValueOnce(new Error('storage is broken'));
    const button = document.querySelector('button')!;
    button.click();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="status"]')!.textContent).toContain('storage is broken'),
    );
    expect(replace).not.toHaveBeenCalled();
    button.click();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });
});
