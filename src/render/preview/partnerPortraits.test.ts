// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerEquipment, PlayerModelLoader } from '../../rs/model/PlayerModelLoader';
import type { AnimationSystem } from '../core/animation';
import { firstFrameBasedSequence } from '../player/playerBody';
import { projectWidgetModel } from '../widgetModel/widgetModelMesh';
import { createWidgetModelRenderer } from '../widgetModel/widgetModelRenderer';
import { cachedPartnerPortraits, partnerPortraits } from './partnerPortraits';

vi.mock('../widgetModel/widgetModelRenderer', () => ({ createWidgetModelRenderer: vi.fn() }));
vi.mock('../widgetModel/widgetModelMesh', () => ({ projectWidgetModel: vi.fn() }));
vi.mock('../player/playerBody', () => ({ firstFrameBasedSequence: vi.fn() }));

const renderer = { draw: vi.fn(), dispose: vi.fn() };
const animations = { isInitialized: () => true, loadFrame: () => ({}) } as unknown as AnimationSystem;
const model = () => ({
  ...{ minX: -40, maxX: 40, height: 200 },
  animate: vi.fn(),
  rotate: vi.fn(),
  calculateBounds: vi.fn(),
  computeLitColors: () => ({}),
});

/** A loader whose `broken` kits throw or have no model. */
function loaderWith(broken: ReadonlyMap<PlayerEquipment, 'throws' | 'none'> = new Map()) {
  const loadPlayerModel = vi.fn((_appearance: unknown, kit: PlayerEquipment) => {
    const fault = broken.get(kit);
    if (fault === 'throws') throw new Error('missing model');
    return fault === 'none' ? null : { mergedModel: model() };
  });
  return { loadPlayerModel } as unknown as PlayerModelLoader & { loadPlayerModel: typeof loadPlayerModel };
}

/** Kits are cached by identity for good, so every test draws its own. */
const kits = (count: number): PlayerEquipment[] => Array.from({ length: count }, (_, index) => ({ weapon: index + 1 }));

beforeEach(() => {
  vi.mocked(createWidgetModelRenderer).mockReturnValue(renderer);
  vi.mocked(projectWidgetModel).mockReturnValue({ positions: [0] } as unknown as ReturnType<typeof projectWidgetModel>);
  vi.mocked(firstFrameBasedSequence).mockReturnValue({ frameIds: [1] } as unknown as ReturnType<
    typeof firstFrameBasedSequence
  >);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === '2d' ? { drawImage: vi.fn() } : { isContextLost: () => false }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('partnerPortraits', () => {
  it('draws a batch with one renderer, each kit once, and disposes of it', () => {
    const [one, two] = kits(2);
    const drawn = partnerPortraits([one, two, one], loaderWith(), animations);
    expect([...drawn.keys()]).toEqual([one, two]);
    expect(drawn.get(one)).not.toBe(drawn.get(two));
    expect(createWidgetModelRenderer).toHaveBeenCalledOnce();
    expect(renderer.draw).toHaveBeenCalledTimes(2);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });

  it('leaves out a kit that fails, still draws the rest, and tries it again next time', () => {
    const [throws, none, undrawable, good] = kits(4);
    renderer.draw.mockImplementationOnce(() => {
      throw new Error('draw failed');
    });
    const loader = loaderWith(
      new Map([
        [throws, 'throws'],
        [none, 'none'],
      ]),
    );
    const drawn = partnerPortraits([throws, none, undrawable, good], loader, animations);
    expect([...drawn.keys()]).toEqual([good]);
    expect(renderer.dispose).toHaveBeenCalledOnce();

    const retried = partnerPortraits([throws, none, undrawable, good], loaderWith(), animations);
    expect(retried.size).toBe(4);
    expect(retried.get(good)).toBe(drawn.get(good));
  });

  it('does not draw a cached kit again, nor open a renderer when every kit is cached', () => {
    const [warm, cold] = kits(2);
    const first = partnerPortraits([warm], loaderWith(), animations);
    expect(cachedPartnerPortraits([warm, cold])).toEqual(first);
    const loader = loaderWith();
    partnerPortraits([warm, cold], loader, animations);
    expect(loader.loadPlayerModel.mock.calls.map(([, kit]) => kit)).toEqual([cold]);
    expect(createWidgetModelRenderer).toHaveBeenCalledTimes(2);
    partnerPortraits([warm, cold], loader, animations);
    expect(createWidgetModelRenderer).toHaveBeenCalledTimes(2);
    expect(renderer.dispose).toHaveBeenCalledTimes(2);
  });

  it('disposes of the renderer when the context is lost, keeping no blank portrait', () => {
    const [kit] = kits(1);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
      isContextLost: () => true,
    })) as never);
    expect(partnerPortraits([kit], loaderWith(), animations).size).toBe(0);
    expect(cachedPartnerPortraits([kit]).size).toBe(0);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });
});
