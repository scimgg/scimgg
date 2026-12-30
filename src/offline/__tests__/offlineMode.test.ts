import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_CACHE, storedKey } from '../offlineFiles';
import { createOfflineMode } from '../offlineMode';
import { createFakeCaches } from './fakeCaches';

const { game } = vi.hoisted(() => ({
  game: { packSha256: '', pack: null as ArrayBuffer | null, manifest: Promise.resolve() },
}));
vi.mock('../../cache/OpenRS2Client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cache/OpenRS2Client')>()),
  OpenRS2Client: class {
    getManifest = async () => {
      await game.manifest;
      return { id: 1, packSha256: game.packSha256 };
    };
  },
}));
vi.mock('../../cache/CacheStorage', () => ({
  CacheStorage: class {
    getCacheMeta = async () => (game.pack ? { manifestHash: game.packSha256 } : null);
    getCacheFile = async () => game.pack;
    close = async () => {};
  },
}));
vi.mock('../../util/Logger', () => ({ log: { warn: () => {}, debug: () => {} } }));

class FakeWorker extends EventTarget {
  readonly postMessage = vi.fn((message: { type: string }, transfer?: MessagePort[]) => {
    if (transfer) this.answer(message.type, transfer[0]);
  });
  answer = (type: string, port: MessagePort) => {
    if (type !== 'offline-download') return;
    port.postMessage({ receivedBytes: 0, totalBytes: 0 });
    port.postMessage({ ok: true });
  };
  constructor(public state: string) {
    super();
  }
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  readonly update = vi.fn(async () => {});
  readonly unregister = vi.fn(async () => {
    if (existing === this) existing = undefined;
    return true;
  });
}

let registration: FakeRegistration;
let page: EventTarget;
let existing: FakeRegistration | undefined;
let container: EventTarget & { getRegistration?: unknown; register?: ReturnType<typeof vi.fn> };

beforeEach(() => {
  registration = new FakeRegistration();
  existing = undefined;
  container = new EventTarget();
  container.getRegistration = async () => existing;
  container.register = vi.fn(async () => {
    existing = registration;
    return registration;
  });
  let last: Promise<unknown> = Promise.resolve();
  const locks = { request: (_: string, work: () => Promise<unknown>) => (last = last.then(work, work)) };
  vi.stubGlobal('navigator', { serviceWorker: container, locks });
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  vi.stubGlobal('caches', createFakeCaches());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.assign(game, { packSha256: '', pack: null, manifest: Promise.resolve() });
});

const READY = { status: 'ready', updateReady: false, otherWindowsOpen: false };

const mounted = (reload = vi.fn()) => {
  const mode = createOfflineMode(true, reload);
  mode.subscribe(() => {});
  return mode;
};
const report = (receivedBytes: number) =>
  container.dispatchEvent(
    Object.assign(new Event('message'), { data: { type: 'offline-progress', receivedBytes, totalBytes: 200 } }),
  );

describe('offline mode', () => {
  it('is off, and registers nothing, until it is turned on', async () => {
    const mode = mounted();
    await Promise.resolve();
    expect(mode.getState()).toEqual({ status: 'off' });
    expect(container.register).not.toHaveBeenCalled();
  });

  it('shows the download, then that it is ready', async () => {
    const mode = mounted();
    const worker = new FakeWorker('installing');
    registration.installing = worker;
    const enabling = mode.enable();
    await vi.waitFor(() => expect(container.register).toHaveBeenCalled());
    report(50);
    expect(mode.getState()).toEqual({ status: 'downloading', percent: 25 });
    worker.become('activated');
    await enabling;
    expect(mode.getState()).toEqual(READY);
  });

  it('reports a download that failed', async () => {
    const mode = mounted();
    registration.installing = new FakeWorker('redundant');
    await mode.enable();
    expect(mode.getState()).toEqual({ status: 'failed', noInternet: false });
  });

  it('downloads again when the browser revives a worker whose files were deleted', async () => {
    const mode = mounted();
    registration.active = new FakeWorker('activated');
    await mode.enable();
    expect(registration.active.postMessage).toHaveBeenCalledWith({ type: 'offline-download' }, [expect.anything()]);
    expect(mode.getState()).toEqual(READY);
  });

  it('turns off during a download, deleting what was stored, and stays off', async () => {
    const mode = mounted();
    const worker = new FakeWorker('installing');
    registration.installing = worker;
    const enabling = mode.enable();
    await vi.waitFor(() => expect(container.register).toHaveBeenCalled());
    await caches.open(OFFLINE_CACHE);
    await mode.disable();
    worker.become('redundant');
    await enabling;
    expect(registration.unregister).toHaveBeenCalled();
    expect(await caches.has(OFFLINE_CACHE)).toBe(false);
    expect(mode.getState()).toEqual({ status: 'off' });
  });

  describe('turned off while the game cache is being copied', () => {
    const PACK = 'the game cache';
    const gate = () => {
      let open = () => {};
      const closed = new Promise<void>((resolve) => {
        open = resolve;
      });
      return { closed, open };
    };
    const stored = async () => (await caches.open(OFFLINE_CACHE)).match(storedKey(game.packSha256));
    beforeEach(() => {
      game.packSha256 = createHash('sha256').update(PACK).digest('hex');
      game.pack = new TextEncoder().encode(PACK).buffer;
      registration.active = new FakeWorker('activated');
    });

    it.each([true, false])('writes nothing after that (Web Locks: %s)', async (hasLocks) => {
      if (!hasLocks) vi.stubGlobal('navigator', { serviceWorker: container });
      const manifest = gate();
      game.manifest = manifest.closed;
      const opened = vi.spyOn(caches, 'open');
      const mode = mounted();
      const enabling = mode.enable();
      await new Promise((resolve) => setTimeout(resolve, 5));
      const disabling = mode.disable();
      expect(mode.getState()).toEqual({ status: 'off' });
      manifest.open();
      await Promise.all([enabling, disabling]);
      expect(opened).not.toHaveBeenCalled();
      expect(container.register).not.toHaveBeenCalled();
      expect(mode.getState()).toEqual({ status: 'off' });
    });

    /** Holds the first write to the cache until `open`. */
    const holdWrite = async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      const write = gate();
      const writing = gate();
      const put = vi.fn(async (key: string, response: Response) => {
        writing.open();
        await write.closed;
        // The browser gives a deleted cache back when it is opened again, which is what leaves the file behind.
        await (await realOpen(OFFLINE_CACHE)).put(key, response);
      });
      const realOpen = caches.open.bind(caches);
      vi.spyOn(caches, 'open').mockResolvedValueOnce({ ...cache, put } as unknown as Cache);
      return { writing: writing.closed, open: write.open };
    };

    it('removes what it was already writing', async () => {
      const write = await holdWrite();
      const mode = mounted();
      const enabling = mode.enable();
      await write.writing;
      const disabling = mode.disable();
      write.open();
      await Promise.all([enabling, disabling]);
      expect(await caches.has(OFFLINE_CACHE)).toBe(false);
      expect(container.register).not.toHaveBeenCalled();
    });

    it('leaves the files and the worker of a later switch', async () => {
      const write = await holdWrite();
      const mode = mounted();
      const first = mode.enable();
      await write.writing;
      const disabling = mode.disable();
      const second = mode.enable();
      write.open();
      await Promise.all([first, disabling, second]);
      expect(mode.getState()).toEqual(READY);
      expect(container.register).toHaveBeenCalledOnce();
      expect(existing).toBe(registration);
      expect(await (await stored())?.text()).toBe(PACK);
    });

    it('unregisters a worker the browser was still registering', async () => {
      const registering = gate();
      container.register!.mockImplementation(async () => {
        await registering.closed;
        existing = registration;
        return registration;
      });
      const mode = mounted();
      const enabling = mode.enable();
      await vi.waitFor(() => expect(container.register).toHaveBeenCalled());
      const disabling = mode.disable();
      registering.open();
      await Promise.all([enabling, disabling]);
      expect(registration.unregister).toHaveBeenCalledOnce();
      expect(await caches.has(OFFLINE_CACHE)).toBe(false);
      expect(mode.getState()).toEqual({ status: 'off' });
    });
  });

  it('is still on after a reload, and offers a downloaded update', async () => {
    existing = registration;
    registration.active = new FakeWorker('activated');
    const reload = vi.fn();
    const mode = mounted(reload);
    await vi.waitFor(() => expect(mode.getState()).toEqual(READY));

    const next = new FakeWorker('installing');
    registration.installing = next;
    registration.dispatchEvent(new Event('updatefound'));
    registration.waiting = next;
    next.become('installed');
    expect(mode.getState()).toEqual({ ...READY, updateReady: true });

    mode.applyUpdate();
    expect(next.postMessage).toHaveBeenCalledWith({ type: 'offline-activate' }, [expect.anything()]);
    expect(reload).not.toHaveBeenCalled();
    next.become('activated');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('says when other windows hold an update back, and lets it be tried again', async () => {
    existing = registration;
    registration.active = new FakeWorker('activated');
    const waiting = new FakeWorker('installed');
    registration.waiting = waiting;
    waiting.answer = (_, port) => port.postMessage('other-windows-open');
    const reload = vi.fn();
    const mode = mounted(reload);
    await vi.waitFor(() => expect(mode.getState()).toEqual({ ...READY, updateReady: true }));

    mode.applyUpdate();
    await vi.waitFor(() => expect(mode.getState()).toEqual({ ...READY, updateReady: true, otherWindowsOpen: true }));
    mode.applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Taking over later, unasked, must not reload a window that may be in a fight.
    waiting.become('activated');
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps checking while a version waits, so a corrected one can replace it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    existing = registration;
    registration.active = new FakeWorker('activated');
    const bad = new FakeWorker('installed');
    registration.waiting = bad;
    bad.answer = (_, port) => port.postMessage('other-windows-open');
    const reload = vi.fn();
    const mode = mounted(reload);
    await vi.waitFor(() => expect(mode.getState()).toEqual({ ...READY, updateReady: true }));
    mode.applyUpdate();
    await vi.waitFor(() => expect(mode.getState()).toMatchObject({ otherWindowsOpen: true }));
    vi.advanceTimersByTime(900_000);
    expect(registration.update).toHaveBeenCalledOnce();

    const corrected = new FakeWorker('installing');
    registration.installing = corrected;
    registration.dispatchEvent(new Event('updatefound'));
    registration.waiting = corrected;
    registration.installing = null;
    bad.become('redundant');
    corrected.become('installed');
    expect(mode.getState()).toEqual({ ...READY, updateReady: true });
    mode.applyUpdate();
    corrected.become('activated');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('deletes at startup what a failed first download left', async () => {
    await caches.open(OFFLINE_CACHE);
    const mode = mounted();
    await vi.waitFor(async () => expect(await caches.has(OFFLINE_CACHE)).toBe(false));
    expect(mode.getState()).toEqual({ status: 'off' });
  });

  it('leaves the files of a window that is turning offline play on', async () => {
    await caches.open(OFFLINE_CACHE);
    // The other window holds the lock from its first file until it has registered.
    let finish = () => {};
    const turningOn = navigator.locks.request(OFFLINE_CACHE, () => new Promise<void>((resolve) => (finish = resolve)));
    mounted();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await caches.has(OFFLINE_CACHE)).toBe(true);
    existing = registration;
    finish();
    await turningOn;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await caches.has(OFFLINE_CACHE)).toBe(true);
  });

  it('checks the stored files at startup, and shows nothing while it does', async () => {
    existing = registration;
    registration.active = new FakeWorker('activated');
    const mode = createOfflineMode(true, vi.fn());
    const seen: string[] = [];
    mode.subscribe(() => seen.push(mode.getState().status));
    await vi.waitFor(() => expect(mode.getState()).toEqual(READY));
    expect(registration.active.postMessage).toHaveBeenCalledWith({ type: 'offline-download' }, [expect.anything()]);
    expect(seen).toEqual(['ready']);
  });

  it('shows the download of files that are gone at startup, then how it ended', async () => {
    existing = registration;
    const worker = new FakeWorker('activated');
    registration.active = worker;
    let port: MessagePort | undefined;
    worker.answer = (_, to) => {
      port = to;
    };
    const mode = mounted();
    await vi.waitFor(() => expect(port).toBeDefined());
    port!.postMessage({ receivedBytes: 50, totalBytes: 200 });
    await vi.waitFor(() => expect(mode.getState()).toEqual({ status: 'downloading', percent: 25 }));
    // An update downloading at the same time reports to every window.
    report(180);
    expect(mode.getState()).toEqual({ status: 'downloading', percent: 25 });
    port!.postMessage({ ok: false });
    await vi.waitFor(() => expect(mode.getState()).toEqual({ status: 'failed', noInternet: false }));

    // The new version is complete, so it is offered all the same.
    const next = new FakeWorker('installing');
    registration.installing = next;
    registration.dispatchEvent(new Event('updatefound'));
    registration.waiting = next;
    next.become('installed');
    expect(mode.getState()).toEqual({ ...READY, updateReady: true });
  });

  it('gives up on a worker that is replaced, or silent for five minutes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    for (const end of ['redundant', 'silent']) {
      existing = new FakeRegistration();
      const worker = new FakeWorker('activated');
      existing.active = worker;
      worker.answer = () => {};
      const mode = mounted();
      await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
      if (end === 'redundant') worker.become('redundant');
      else {
        await vi.advanceTimersByTimeAsync(299_000);
        expect(mode.getState().status).toBe('off');
        await vi.advanceTimersByTimeAsync(1_000);
      }
      await vi.waitFor(() => expect(mode.getState().status).toBe('failed'));
    }
  });

  it('follows the version that replaced the one it was asking', async () => {
    existing = registration;
    const old = new FakeWorker('activated');
    old.answer = () => {};
    registration.active = old;
    const mode = mounted();
    await vi.waitFor(() => expect(old.postMessage).toHaveBeenCalled());
    registration.active = new FakeWorker('activated');
    old.become('redundant');
    await vi.waitFor(() => expect(mode.getState()).toEqual(READY));
  });

  it('shows off once visible again after another window turned it off', async () => {
    existing = registration;
    registration.active = new FakeWorker('activated');
    const mode = mounted();
    await vi.waitFor(() => expect(mode.getState()).toEqual(READY));
    page.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mode.getState()).toEqual(READY);
    existing = undefined;
    page.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(mode.getState()).toEqual({ status: 'off' }));
  });

  it('stays on when the browser refuses to turn it off', async () => {
    existing = registration;
    registration.active = new FakeWorker('activated');
    registration.unregister.mockRejectedValue(new Error('storage is broken'));
    const mode = mounted();
    await vi.waitFor(() => expect(mode.getState()).toEqual(READY));
    await mode.disable();
    expect(mode.getState()).toEqual(READY);
  });

  it('reuses the stored game cache only when it is the published one', async () => {
    game.packSha256 = createHash('sha256').update('the game cache').digest('hex');
    registration.active = new FakeWorker('activated');
    const seeded = async () => (await caches.open(OFFLINE_CACHE)).match(storedKey(game.packSha256));

    game.pack = new TextEncoder().encode('damaged since').buffer;
    await mounted().enable();
    expect(await seeded()).toBeUndefined();

    game.pack = new TextEncoder().encode('the game cache').buffer;
    await mounted().enable();
    expect(await (await seeded())?.text()).toBe('the game cache');
  });

  it('checks for a new version every 15 minutes while it is on, and never while it is off', async () => {
    vi.useFakeTimers();
    try {
      mounted();
      await vi.advanceTimersByTimeAsync(900_000);
      expect(registration.update).not.toHaveBeenCalled();

      existing = registration;
      registration.active = new FakeWorker('activated');
      mounted();
      await vi.advanceTimersByTimeAsync(900_000);
      expect(registration.update).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
