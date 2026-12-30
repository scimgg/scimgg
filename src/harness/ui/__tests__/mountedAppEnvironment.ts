import { cleanup, getConfig } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetImageCache } from '../../../util/imageCache';
import { uninstallHarnessEnvironment } from '../harnessEnvironment';

/**
 * The environment every suite that mounts the real App through the UI harness runs in: measured
 * viewport frames, a WebGL context that is refused, a network that is unavailable, and a clock that
 * follows real time but that a wait can run ahead (`stepUntil`).
 *
 * The harness's value rests on booting the real app WITHOUT the two expensive subsystems. Both are
 * easy to reintroduce by accident (a new effect that probes the GPU, or a hook that fetches on
 * mount), so the returned lists record every WebGL context and request the App asks for. They are
 * emptied before each test, keeping their identity.
 */
export function registerMountedAppEnvironment(): { readonly glContexts: string[]; readonly requests: string[] } {
  const glContexts: string[] = [];
  const requests: string[] = [];
  const realGetContext = HTMLCanvasElement.prototype.getContext;
  const realFetch = globalThis.fetch;
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  const realRequestFrame = window.requestAnimationFrame;
  const realCancelFrame = window.cancelAnimationFrame;

  beforeEach(() => {
    // The clock `stepUntil` steps: timeouts, frames and the time the live loop reads follow real time
    // unless a wait runs them ahead, together. Dates stay real.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
      shouldAdvanceTime: true,
      advanceTimeDelta: 5,
    });
    // happy-dom runs animation frames on setImmediate, so the App's frame loops (the minimap
    // follows the player every frame) spin as fast as the CPU allows while a test waits in real
    // time. A display's 60 Hz paces them as a browser does. Looked up per call, so fake timers
    // that leave animation frames alone still drive them.
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 16);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    glContexts.length = 0;
    requests.length = 0;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('game-viewport-frame')
        ? Number.parseFloat(this.style.width) || window.innerWidth
        : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('game-viewport-frame')
        ? Number.parseFloat(this.style.height) || window.innerHeight
        : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('game-viewport-stage'))
        return new DOMRect(0, 0, window.innerWidth, window.innerHeight);
      if (this.classList.contains('game-viewport-frame')) {
        const offset = (value: string, size: number) =>
          (Number.parseFloat(value) || 0) * (value.endsWith('%') ? size / 100 : 1);
        return new DOMRect(
          offset(this.style.left, window.innerWidth) + offset(this.style.marginLeft, window.innerWidth),
          offset(this.style.top, window.innerHeight) + offset(this.style.marginTop, window.innerHeight),
          this.offsetWidth,
          this.offsetHeight,
        );
      }
      return realRect.call(this);
    });
    HTMLCanvasElement.prototype.getContext = function patched(this: HTMLCanvasElement, type: string, ...rest: never[]) {
      if (type.startsWith('webgl')) {
        glContexts.push(type);
        return null;
      }
      return (realGetContext as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
    globalThis.fetch = ((input: RequestInfo | URL) => {
      requests.push(String(input));
      return Promise.reject(new Error('network is not available in the UI harness'));
    }) as typeof fetch;
  });

  afterEach(() => {
    // The fake clock goes before the app unmounts, and whatever it still had pending with it.
    vi.useRealTimers();
    // Unmount while the paced frames are installed, so the App cancels its pending ones through
    // them (the setup file's own cleanup runs after this hook, and then finds nothing mounted).
    cleanup();
    vi.restoreAllMocks();
    // Vitest's spy registry keeps every spy for the life of the file, and restoring one keeps its
    // recorded calls, `this` contexts and results. The prototype spies above record every element
    // they measure, so without this each test's unmounted App tree would stay reachable.
    vi.clearAllMocks();
    delete document.body.dataset.harnessReady;
    delete document.body.dataset.harnessError;
    delete window.uiHarness;
    localStorage.clear();
    HTMLCanvasElement.prototype.getContext = realGetContext;
    globalThis.fetch = realFetch;
    window.requestAnimationFrame = realRequestFrame;
    window.cancelAnimationFrame = realCancelFrame;
    // Storage namespace and the seeded GPU probe are module globals: leaving
    // them installed would leak into whatever suite shares this worker.
    uninstallHarnessEnvironment();
    // happy-dom never fires an image's load or error, so the cache's in-flight loads stay pending
    // and every mount's `.then` callbacks (holding its canvas refs, and so its tree) pile up on them.
    resetImageCache();
  });

  return { glContexts, requests };
}

/**
 * Waits for `done`, running the environment's clock a frame at a time as fast as the app keeps up:
 * its polls, scene fades and live ticks pass as they would, without waiting for them in real time.
 * The timeout is real time, so a slow machine is not timed out by the clock run ahead. Without the
 * environment's fake clock (a suite that does not register it) it only polls.
 */
export async function stepUntil(done: () => boolean, what: string, timeoutMs = 15_000): Promise<void> {
  // Testing Library's own wrapper around an async wait: React commits by itself, outside `act`.
  await getConfig().asyncWrapper(async () => {
    const deadline = Date.now() + timeoutMs;
    while (!done()) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      if (vi.isFakeTimers()) vi.advanceTimersByTime(16);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
}

/**
 * Testing Library's `waitFor` on the environment's clock: runs it until `assertion` stops throwing,
 * and throws its last failure if it never does.
 */
export async function waitForStepped(assertion: () => void, timeoutMs = 5000): Promise<void> {
  let failure: unknown;
  const passes = () => {
    try {
      assertion();
      return true;
    } catch (error) {
      failure = error;
      return false;
    }
  };
  await stepUntil(passes, 'an assertion to pass', timeoutMs).catch(() => {
    throw failure;
  });
}

/** Waits for a mounted harness to report either outcome of its boot. */
export const harnessBootSettled = (): Promise<void> =>
  stepUntil(
    () => document.body.dataset.harnessReady !== undefined || document.body.dataset.harnessError !== undefined,
    'the UI harness to boot',
  );

/**
 * Waits for a mounted harness to finish booting, and fails at once if the boot failed, with its
 * reason: the toolbar's status, or with `chrome=0` the error UiHarnessApp logs, kept as the cause
 * so its stack is printed. Call it straight after `render`; only a bad `?open=` list fails inside
 * `render`, and tests of that wait for the error instead.
 */
export async function waitForHarnessBoot(): Promise<void> {
  // Spying again returns a caller's own spy, which restoring would remove.
  const own = !vi.isMockFunction(console.error);
  const logged = vi.spyOn(console, 'error');
  try {
    await harnessBootSettled();
    if (document.body.dataset.harnessError !== 'true') return;
    const status = document.querySelector('[data-testid="harness-status"]')?.textContent;
    const loggedError = logged.mock.calls.find(([first]) => first === '[ui-harness] boot failed:')?.[1];
    const reason = loggedError instanceof Error ? loggedError.message : loggedError;
    const message = status ?? (reason === undefined ? 'no reason was logged' : String(reason));
    throw new Error(`The UI harness failed to boot: ${message}`, { cause: loggedError });
  } finally {
    if (own) logged.mockRestore();
  }
}
