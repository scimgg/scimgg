import { cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetImageCache } from '../../../util/imageCache';
import { uninstallHarnessEnvironment } from '../harnessEnvironment';

/**
 * The environment every suite that mounts the real App through the UI harness runs in: measured
 * viewport frames, a WebGL context that is refused, a network that is unavailable, and a timeout
 * clock that follows real time but that a boot can step past scene fades (`sceneFadeStepper`).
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
    // The clock `sceneFadeStepper` steps: timeouts follow real time (the app's polls, frames and
    // loop run as they would) unless a boot steps it past a scene fade. Dates stay real.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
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
    vi.doUnmock('../terminalFixtures');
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
 * Entering an encounter fades the scene-transition overlay out, and the overlay unmounts on a 300 ms
 * timer the boot waits for, idle, so screenshots never catch the black wash. A suite here is not
 * about the fade, so the returned step, called while waiting for a boot, moves the environment's
 * clock past each fade as it starts: every timeout due in those 300 ms fires, as the real wait
 * would fire it. The overlay still unmounts on its own timer, and the harness still waits for it.
 * Without the environment's fake clock (a suite that does not register it) it does nothing.
 */
export function sceneFadeStepper(): () => void {
  // The overlay element stays mounted when a new transition starts before the last fade ended.
  const stepped = new WeakSet<Element>();
  return () => {
    if (!vi.isFakeTimers()) return;
    const overlay = document.querySelector('.transition-overlay');
    if (!overlay) return;
    if (overlay.classList.contains('active')) {
      stepped.delete(overlay);
      return;
    }
    if (stepped.has(overlay)) return;
    stepped.add(overlay);
    vi.advanceTimersByTime(300);
  };
}

/**
 * Waits for a mounted harness to finish booting, and fails at once if the boot failed, with its
 * reason: the toolbar's status, or with `chrome=0` the error UiHarnessApp logs, kept as the cause
 * so its stack is printed. Call it straight after `render`; only a bad `?open=` list fails inside
 * `render`, and tests of that wait for the error instead. In the registered environment it steps
 * past the boot's scene fades.
 */
export async function waitForHarnessBoot(): Promise<void> {
  // Spying again returns a caller's own spy, which restoring would remove.
  const own = !vi.isMockFunction(console.error);
  const logged = vi.spyOn(console, 'error');
  // waitFor retries on every DOM mutation, which the booting app makes every animation frame:
  // capturing a fresh stack on each retry costs seconds per suite, so one error serves them all.
  const booting = new Error('The UI harness is still booting');
  const stepFade = sceneFadeStepper();
  try {
    await waitFor(
      () => {
        stepFade();
        if (document.body.dataset.harnessReady !== 'true' && document.body.dataset.harnessError !== 'true') {
          throw booting;
        }
      },
      { timeout: 15_000 },
    );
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
