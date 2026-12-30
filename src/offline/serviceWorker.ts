/**
 * The service worker behind Settings → Offline play, bundled to `dist/sw.js` by
 * scripts/build-offline.ts. Only registered once a player turns it on; see
 * docs/architecture/offline-play.md. Kept small, because browsers fetch it again and again to look for
 * updates; without the app's polyfills, it must not use what they add (Object.hasOwn, Array.at).
 */

import type { ActivateRefusal, DownloadAnswer, FromWorker, ToWorker } from './messages';
import { type CompactIndex, expandIndex, GAME_CACHE_PATH } from './offlineFiles';
import {
  answerRequest,
  createOfflineReader,
  downloadMissing,
  offlinePathOf,
  pruneStored,
  replaceStored,
} from './offlineStore';

/** The build's own index. Part of the worker's bytes, so a release that changes any file is a new worker. */
declare const __OFFLINE_INDEX__: CompactIndex;

// TypeScript's `webworker` library cannot be loaded beside `dom`, so only what is used here is typed.
interface ExtendableEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface WorkerFetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface WorkerMessageEvent extends ExtendableEvent {
  readonly data: ToWorker;
  readonly ports: readonly MessagePort[];
}
interface WorkerScope {
  readonly registration: ServiceWorkerRegistration;
  readonly clients: {
    matchAll(options?: {
      includeUncontrolled?: boolean;
      type?: 'window';
    }): Promise<ReadonlyArray<{ postMessage(message: FromWorker): void }>>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: WorkerFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: WorkerMessageEvent) => void): void;
}

const scope = self as unknown as WorkerScope;
const index = expandIndex(__OFFLINE_INDEX__);
const readOffline = createOfflineReader(index);

/** Every open window, popouts included. A waiting worker controls none of them, so it has to ask for all. */
const openWindows = () => scope.clients.matchAll({ includeUncontrolled: true, type: 'window' });

scope.addEventListener('install', (event) =>
  event.waitUntil(
    downloadMissing(index, (receivedBytes, totalBytes) => {
      void openWindows().then((windows) => {
        for (const window of windows) window.postMessage({ type: 'offline-progress', receivedBytes, totalBytes });
      });
    }),
  ),
);

scope.addEventListener('activate', (event) => {
  // A newer version still downloading has files here that this index does not name; it prunes when its turn comes.
  if (!scope.registration.installing) event.waitUntil(pruneStored(index));
});

scope.addEventListener('message', (event) => {
  if (event.data?.type === 'offline-activate') {
    event.waitUntil(
      openWindows().then((windows) => {
        if (windows.length <= 1) return scope.skipWaiting();
        event.ports[0]?.postMessage('other-windows-open' satisfies ActivateRefusal);
      }),
    );
  } else if (event.data?.type === 'offline-download') {
    const answer = (message: DownloadAnswer) => event.ports[0]?.postMessage(message);
    event.waitUntil(
      downloadMissing(index, (receivedBytes, totalBytes) => answer({ receivedBytes, totalBytes })).then(
        () => answer({ ok: true }),
        () => answer({ ok: false }),
      ),
    );
  }
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const isNavigation = request.mode === 'navigate';
  const path = offlinePathOf(index, url, isNavigation);
  if (path === null) return;
  if (path === GAME_CACHE_PATH && url.searchParams.has('retry')) {
    // The page found the stored copy damaged. It gets the new one as it arrives, and checks it itself: the
    // page gives up on an answer that takes a minute to start, which a slow connection needs for the whole file.
    const fresh = fetch(request.url, { cache: 'reload' });
    event.respondWith(fresh.then((response) => response.clone()));
    event.waitUntil(fresh.then((response) => replaceStored(index.files[path], response)));
    return;
  }
  event.respondWith(answerRequest(readOffline, path, request, isNavigation));
});
