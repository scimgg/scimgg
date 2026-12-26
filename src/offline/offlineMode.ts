/**
 * Turns offline play on and off from the page. The service worker's registration is the setting:
 * nothing else records it, so the switch cannot disagree with what the browser will do.
 */

import { CacheStorage } from '../cache/CacheStorage';
import { matchesSha256, OpenRS2Client } from '../cache/OpenRS2Client';
import { log } from '../util/Logger';
import type { ActivateRefusal, DownloadAnswer, DownloadProgress, FromWorker, ToWorker } from './messages';
import { OFFLINE_CACHE, storedKey } from './offlineFiles';

const WORKER_URL = '/sw.js';

/** Browsers look for a new version only when the page loads, and a session can last for hours. */
const UPDATE_CHECK_MS = 15 * 60 * 1000;

/**
 * How long a worker that is downloading may say nothing. A browser can stop one without telling the page.
 * It reports after each file, and the largest, the 10 MB game cache, takes this long at about 270 kbit/s.
 */
const WORKER_SILENCE_MS = 5 * 60 * 1000;

export type OfflineState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'off' }
  /** `percent` is null until the worker has said how much there is to download. */
  | { readonly status: 'downloading'; readonly percent: number | null }
  /** `noInternet`: the browser had no connection when the download gave up. */
  | { readonly status: 'failed'; readonly noInternet: boolean }
  /**
   * `updateReady`: a newer version is downloaded and waits to take over. `otherWindowsOpen`: it was asked
   * to, and could not because other windows still use the running one.
   */
  | { readonly status: 'ready'; readonly updateReady: boolean; readonly otherWindowsOpen: boolean };

export interface OfflineMode {
  subscribe(listener: () => void): () => void;
  getState(): OfflineState;
  enable(): Promise<void>;
  disable(): Promise<void>;
  /** Reloads into the downloaded version, unless other windows are open. */
  applyUpdate(): void;
}

let lastSwitch: Promise<unknown> = Promise.resolve();

/**
 * Runs one switch at a time, across windows. Turning on has files before it has a registration, so what
 * deletes files waits for it: turning off then also removes what a canceled one still wrote, never what a
 * later one did, and a window starting meanwhile does not take them for leftovers.
 */
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(OFFLINE_CACHE, work);
  // Safari before 15.4 and Firefox before 96: this window only.
  const result = lastSwitch.then(work);
  lastSwitch = result.catch(() => {});
  return result;
}

/** Deletes what a failed first download left: with no registration, no later worker would. */
async function deleteLeftovers(): Promise<void> {
  if (!navigator.locks) return;
  await oneAtATime(async () => {
    if (!(await navigator.serviceWorker.getRegistration('/'))) await caches.delete(OFFLINE_CACHE);
  });
}

/** Copies the game cache the page already holds, so turning offline play on does not download it again. */
async function seedGameCache(isCanceled: () => boolean): Promise<void> {
  const storage = new CacheStorage();
  try {
    const { id, packSha256 } = await new OpenRS2Client().getManifest();
    // Opening the cache creates it.
    if (isCanceled()) return;
    const cache = await caches.open(OFFLINE_CACHE);
    const key = storedKey(packSha256);
    if (await cache.match(key)) return;
    if ((await storage.getCacheMeta(id))?.manifestHash !== packSha256) return;
    const pack = await storage.getCacheFile('cache.pack', id);
    // It was checked when it was saved, but the worker trusts what is stored under this key, so a copy
    // damaged since must not get there.
    if (pack && (await matchesSha256(pack, packSha256)) === true && !isCanceled())
      await cache.put(key, new Response(pack));
  } catch (error) {
    log.warn('Cache', 'Could not reuse the stored game cache for offline play; downloading it instead:', error);
  } finally {
    await storage.close().catch(() => {});
  }
}

/** Has `worker` download what is missing. Resolves to whether everything is stored. */
function askWorkerToDownload(
  worker: ServiceWorker,
  onProgress: (progress: DownloadProgress) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    let silence: ReturnType<typeof setTimeout>;
    const settle = (ok: boolean) => {
      clearTimeout(silence);
      worker.removeEventListener('statechange', onStateChange);
      port1.close();
      resolve(ok);
    };
    const onStateChange = () => {
      if (worker.state === 'redundant') settle(false);
    };
    const waitForWord = () => {
      clearTimeout(silence);
      silence = setTimeout(() => settle(false), WORKER_SILENCE_MS);
    };
    port1.onmessage = ({ data }: MessageEvent<DownloadAnswer>) => {
      if ('ok' in data) return settle(data.ok);
      waitForWord();
      onProgress(data);
    };
    worker.addEventListener('statechange', onStateChange);
    waitForWord();
    worker.postMessage({ type: 'offline-download' } satisfies ToWorker, [port2]);
  });
}

/** Resolves once `worker` can serve the game, or has given up. */
function installed(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === 'activated') resolve(true);
      else if (worker.state === 'redundant') resolve(false);
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

export function createOfflineMode(available: boolean, reload = () => window.location.reload()): OfflineMode {
  let state: OfflineState = available ? { status: 'off' } : { status: 'unavailable' };
  const listeners = new Set<() => void>();
  let registration: ServiceWorkerRegistration | null = null;
  let started = false;
  /** Bumped by every switch, so what an earlier one was waiting for no longer changes the state. */
  let turn = 0;

  const setState = (next: OfflineState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const watched = new WeakSet<ServiceWorkerRegistration>();
  const refreshReady = () =>
    setState({ status: 'ready', updateReady: Boolean(registration?.waiting), otherWindowsOpen: false });

  const setFailed = () => setState({ status: 'failed', noInternet: navigator.onLine === false });

  const setProgress = ({ receivedBytes, totalBytes }: DownloadProgress) =>
    setState({
      status: 'downloading',
      percent: totalBytes > 0 ? Math.floor((receivedBytes / totalBytes) * 100) : 100,
    });

  const watchUpdates = (target: ServiceWorkerRegistration) => {
    if (watched.has(target)) return;
    watched.add(target);
    const watchWorker = (worker: ServiceWorker | null) =>
      worker?.addEventListener('statechange', () => {
        if (registration !== target) return;
        // A waiting version is complete, even when the running one could not be repaired.
        if (state.status === 'ready' || (state.status === 'failed' && target.waiting)) refreshReady();
      });
    watchWorker(target.installing);
    target.addEventListener('updatefound', () => watchWorker(target.installing));
  };

  /** Follows `target` to a finished copy. */
  const follow = async (target: ServiceWorkerRegistration, thisTurn: number): Promise<void> => {
    registration = target;
    watchUpdates(target);
    const { active } = target;
    let ok: boolean;
    if (!active) {
      setState({ status: 'downloading', percent: null });
      const worker = target.installing ?? target.waiting;
      ok = worker !== null && (await installed(worker));
    } else {
      // Its files can be gone: deleted by the browser, or by turning offline play off, after which turning
      // it on again without a reload revives the old worker as it was. Nothing shows while none are missing.
      ok = await askWorkerToDownload(active, (progress) => {
        if (turn === thisTurn && progress.totalBytes > 0) setProgress(progress);
      });
    }
    if (turn !== thisTurn) return;
    // After a hard reload the page holds no version in place, so a new one can take over meanwhile.
    if (!ok && active && target.active && target.active !== active) return follow(target, thisTurn);
    if (ok || (active && target.waiting)) refreshReady();
    else setFailed();
  };

  const followExisting = async () => {
    const thisTurn = turn;
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (!existing) await deleteLeftovers();
    else if (turn === thisTurn) await follow(existing, thisTurn);
  };

  /** Another window may have turned offline play off. */
  const checkStillOn = async () => {
    if (document.visibilityState !== 'visible' || state.status !== 'ready') return;
    const thisTurn = turn;
    if ((await navigator.serviceWorker.getRegistration('/')) || turn !== thisTurn) return;
    turn++;
    registration = null;
    setState({ status: 'off' });
  };

  const start = async () => {
    navigator.serviceWorker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      // With a version running, this is an update downloading in the background.
      if (data?.type !== 'offline-progress' || state.status !== 'downloading' || registration?.active) return;
      setProgress(data);
    });
    document.addEventListener('visibilitychange', () => {
      checkStillOn().catch((error) => log.warn('Cache', 'Could not read the offline play state:', error));
    });
    setInterval(() => {
      // Also while a version waits, which a corrected one can then replace. Rejects without internet, which is
      // no fault here.
      if (state.status === 'ready') registration?.update().catch(() => {});
    }, UPDATE_CHECK_MS);
    await followExisting();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (available && !started) {
        started = true;
        start().catch((error) => log.warn('Cache', 'Could not read the offline play state:', error));
      }
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    async enable() {
      if (!available || state.status === 'downloading' || state.status === 'ready') return;
      const thisTurn = ++turn;
      setState({ status: 'downloading', percent: null });
      try {
        const isCanceled = () => turn !== thisTurn;
        const target = await oneAtATime(async () => {
          if (!isCanceled()) await seedGameCache(isCanceled);
          return isCanceled() ? null : navigator.serviceWorker.register(WORKER_URL, { updateViaCache: 'none' });
        });
        // Turned off while the browser was registering it: `disable` has waited, and removes it.
        if (target && !isCanceled()) await follow(target, thisTurn);
      } catch (error) {
        log.warn('Cache', 'Could not turn on offline play:', error);
        if (turn === thisTurn) setFailed();
      }
    },
    async disable() {
      if (!available) return;
      const thisTurn = ++turn;
      registration = null;
      setState({ status: 'off' });
      try {
        await oneAtATime(async () => {
          await (await navigator.serviceWorker.getRegistration('/'))?.unregister();
          await caches.delete(OFFLINE_CACHE);
        });
      } catch (error) {
        log.warn('Cache', 'Could not turn off offline play:', error);
        // Still registered means still on, and the switch has to say so.
        if (turn === thisTurn) await followExisting().catch(() => {});
      }
    },
    applyUpdate() {
      const waiting = registration?.waiting;
      if (!waiting) return;
      const reloadOnceActive = () => {
        if (waiting.state === 'activated') reload();
      };
      waiting.addEventListener('statechange', reloadOnceActive);
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (_: MessageEvent<ActivateRefusal>) => {
        port1.close();
        // It takes over later without being asked, and must not reload this window then.
        waiting.removeEventListener('statechange', reloadOnceActive);
        if (state.status === 'ready' && registration?.waiting === waiting) {
          setState({ status: 'ready', updateReady: true, otherWindowsOpen: true });
        }
      };
      waiting.postMessage({ type: 'offline-activate' } satisfies ToWorker, [port2]);
    },
  };
}

/** Service workers need HTTPS (or localhost), and only a build has the files to list. */
export const offlineMode = createOfflineMode(
  import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'caches' in globalThis,
);
