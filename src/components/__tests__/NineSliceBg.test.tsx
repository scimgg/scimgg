// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUTTON } from '../../resourcePack';
import { PanelContentScaleProvider } from '../panelContentScale';

/** The store is mocked so the tests decide when a sprite resolves and can see what is composed. */
const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    cold: new Set<string>(),
    listeners,
    loaded: [] as string[],
    composed: [] as string[],
    notify: () => {
      for (const listener of [...listeners]) listener();
    },
  };
});

vi.mock('../pixelSpriteStore', () => {
  const images = new Map<string, object>();
  return {
    subscribe: (listener: () => void) => {
      store.listeners.add(listener);
      return () => store.listeners.delete(listener);
    },
    getSprite: (src: string) => {
      if (store.cold.has(src)) return undefined;
      if (!images.has(src)) images.set(src, { naturalWidth: 6, naturalHeight: 6 });
      return images.get(src);
    },
    loadSprite: (src: string) => {
      store.loaded.push(src);
      return Promise.resolve(null);
    },
    getResampled: (_src: string, image: unknown) => image,
    getComposedRaster: (key: string) => {
      store.composed.push(key);
      return { key };
    },
  };
});

const { NineSliceBg } = await import('../NineSliceBg');
const { PixelSprite } = await import('../PixelSprite');

type Step = 'measure' | 'resize' | 'draw';
const events: Step[] = [];
const size = { width: 70, height: 46 };
const restores: (() => void)[] = [];

function override(target: object, property: string, descriptor: PropertyDescriptor): void {
  const original = Object.getOwnPropertyDescriptor(target, property);
  Object.defineProperty(target, property, { configurable: true, ...descriptor });
  restores.push(() => {
    if (original) Object.defineProperty(target, property, original);
    else Reflect.deleteProperty(target, property);
  });
}

function recordResizes(property: 'width' | 'height'): void {
  const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, property);
  override(HTMLCanvasElement.prototype, property, {
    get() {
      return original?.get?.call(this);
    },
    set(value: number) {
      events.push('resize');
      original?.set?.call(this, value);
    },
  });
}

/** Ends the current task's microtasks, which is the last point before a browser would paint. */
const flush = () => Promise.resolve();
const canvasWork = () => events.filter((event) => event !== 'measure');

beforeEach(() => {
  override(HTMLElement.prototype, 'offsetWidth', {
    get: () => {
      events.push('measure');
      return size.width;
    },
  });
  override(HTMLElement.prototype, 'offsetHeight', { get: () => size.height });
  recordResizes('width');
  recordResizes('height');
  const context = { clearRect: () => events.push('draw'), drawImage: () => events.push('draw') };
  override(HTMLCanvasElement.prototype, 'getContext', { writable: true, value: () => context });
});

afterEach(() => {
  cleanup();
  for (const restore of restores.splice(0).reverse()) restore();
  events.length = 0;
  Object.assign(size, { width: 70, height: 46 });
  store.cold.clear();
  store.listeners.clear();
  store.loaded.length = 0;
  store.composed.length = 0;
});

const tree = (selected = false, scale = 1) => (
  <PanelContentScaleProvider value={scale}>
    <NineSliceBg selected={selected} />
  </PanelContentScaleProvider>
);

async function mounted() {
  const view = render(tree());
  await flush();
  const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
  expect(canvasWork()).toContain('draw');
  events.length = 0;
  store.composed.length = 0;
  return { ...view, canvas };
}

describe('NineSliceBg', () => {
  it('does no canvas work for a re-render that changes nothing', async () => {
    const { rerender } = await mounted();
    rerender(tree());
    await flush();
    expect(events).toEqual(['measure']);
    expect(store.composed).toEqual([]);
  });

  it('repaints the other art, without a resize, when selected toggles', async () => {
    const { rerender } = await mounted();
    rerender(tree(true));
    await flush();
    expect(canvasWork()).toEqual(['draw', 'draw']);
    expect(store.composed).toEqual([expect.stringContaining(BUTTON.middleSelected)]);
  });

  it('picks up a host resized outside React on the next render', async () => {
    const { rerender, canvas } = await mounted();
    size.width = 90;
    rerender(tree());
    await flush();
    expect(canvas.width).toBe(90);
    expect(store.composed).toEqual([expect.stringContaining('90x46')]);
  });

  it('repaints at the new density when the panel scale or the device ratio changes', async () => {
    const { rerender, canvas, unmount } = await mounted();
    rerender(tree(false, 1.5));
    await flush();
    expect([canvas.width, canvas.height]).toEqual([105, 69]);
    expect(canvasWork()).toContain('draw');
    unmount();

    let changeRatio = () => {};
    override(window, 'devicePixelRatio', { writable: true, value: 1 });
    override(window, 'matchMedia', {
      writable: true,
      value: () => ({
        addEventListener: (_type: string, listener: () => void) => {
          changeRatio = listener;
        },
        removeEventListener: () => {},
      }),
    });
    const next = await mounted();
    Object.assign(window, { devicePixelRatio: 2 });
    changeRatio();
    await vi.waitFor(() => expect([next.canvas.width, next.canvas.height]).toEqual([140, 92]));
    expect(canvasWork()).toContain('draw');
  });

  it('paints once a late sprite arrives, at the size the host has by then', async () => {
    store.cold.add(BUTTON.middle);
    const { container } = render(tree());
    await flush();
    expect(canvasWork()).toEqual([]);
    expect(store.loaded).toEqual([BUTTON.middle]);

    // An unrelated sprite settling is not the one this is waiting for.
    store.notify();
    await flush();
    expect(canvasWork()).toEqual([]);
    expect(store.loaded).toEqual([BUTTON.middle]);

    size.width = 90;
    store.cold.clear();
    store.notify();
    await flush();
    expect(container.querySelector('canvas')?.width).toBe(90);
    expect(canvasWork()).toContain('draw');
    expect(store.listeners.size).toBe(0);
  });

  it('measures every button before writing any canvas, with icons mounting between them', async () => {
    render(
      <PanelContentScaleProvider value={2}>
        {['a', 'b', 'c'].map((id) => (
          <button type="button" key={id}>
            <NineSliceBg />
            <PixelSprite src={id} />
          </button>
        ))}
      </PanelContentScaleProvider>,
    );
    // The icons size their canvases in layout effects, so a size read during the commit would
    // force a layout after each of them.
    expect(events).toContain('resize');
    expect(events).not.toContain('measure');

    events.length = 0;
    await flush();
    expect(events.slice(0, 3)).toEqual(['measure', 'measure', 'measure']);
    expect(events.slice(3)).not.toContain('measure');
    expect(events.filter((event) => event === 'resize')).toHaveLength(6);
  });

  it('does nothing for a button unmounted before the flush, and still paints the others', async () => {
    const buttons = (ids: string[]) => (
      <div>
        {ids.map((id) => (
          <NineSliceBg key={id} />
        ))}
      </div>
    );
    const { rerender } = render(buttons(['gone', 'kept']));
    rerender(buttons(['kept']));
    await flush();
    expect(events.filter((event) => event === 'measure')).toHaveLength(1);
    expect(store.composed).toHaveLength(1);
  });

  it('drops the wait for a late sprite on unmount', async () => {
    store.cold.add(BUTTON.middle);
    const { unmount } = render(tree());
    await flush();
    expect(store.listeners.size).toBe(1);
    unmount();
    expect(store.listeners.size).toBe(0);
  });

  it('paints once under StrictMode double effects', async () => {
    render(<StrictMode>{tree()}</StrictMode>);
    await flush();
    expect(store.composed).toHaveLength(1);
  });

  it('repaints a canvas whose lost context was restored', async () => {
    const { canvas } = await mounted();
    canvas.dispatchEvent(new Event('contextrestored'));
    await flush();
    expect(canvasWork()).toEqual(['draw', 'draw']);
  });
});
