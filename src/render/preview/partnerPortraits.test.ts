// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerEquipment, PlayerModelLoader } from '../../rs/model/PlayerModelLoader';
import type { AnimationSystem } from '../core/animation';
import { firstFrameBasedSequence } from '../player/playerBody';
import { projectWidgetModel } from '../widgetModel/widgetModelMesh';
import { createWidgetModelRenderer } from '../widgetModel/widgetModelRenderer';
import { cachedPartnerPortraits, partnerPortraits } from './partnerPortraits';

vi.mock('../widgetModel/widgetModelRenderer', () => ({ createWidgetModelRenderer: vi.fn() }));
vi.mock('../widgetModel/widgetModelMesh', () => ({ projectWidgetModel: vi.fn(), WIDGET_MODEL_SCALE: 512 }));
vi.mock('../player/playerBody', () => ({ firstFrameBasedSequence: vi.fn() }));

const renderer = { draw: vi.fn(), dispose: vi.fn() };
const animations = { isInitialized: () => true, loadFrame: () => ({}) } as unknown as AnimationSystem;
const model = () => ({
  minX: -60,
  maxX: 40,
  maxY: 8,
  height: 290,
  animate: vi.fn(),
  rotate: vi.fn(),
  calculateBounds: vi.fn(),
  computeLitColors: () => ({ faceColors3: new Int32Array([11, 22, 33]) }),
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
  it('poses each kit once and draws the four lineup angles with one temporary renderer', () => {
    const [one, two] = kits(2);
    const loader = loaderWith();
    const drawn = partnerPortraits([one, two, one], loader, animations);
    expect([...drawn.keys()]).toEqual([one, two]);
    expect(new Set(drawn.get(one)).size).toBe(4);
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(2);
    expect(createWidgetModelRenderer).toHaveBeenCalledOnce();
    expect(renderer.draw).toHaveBeenCalledTimes(8);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });

  it('keeps tall headgear, feet below ground and a wide weapon within the frame at every turn', () => {
    const body = model();
    body.calculateBounds
      .mockImplementationOnce(() => {
        body.minX = -250;
      })
      .mockImplementation(() => {
        body.minX = -60;
      });
    const loader = loaderWith();
    loader.loadPlayerModel.mockReturnValue({ mergedModel: body });
    partnerPortraits(kits(1), loader, animations);
    expect(body.animate).toHaveBeenCalledOnce();
    expect(body.calculateBounds).toHaveBeenCalledTimes(4);
    for (const [index, [, , , box]] of vi.mocked(projectWidgetModel).mock.calls.entries()) {
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      expect(centerX + (index === 0 ? -250 : -60)).toBeGreaterThan(0);
      expect(centerX + body.maxX).toBeLessThan(box.width);
      expect(centerY - body.height).toBeGreaterThan(0);
      expect(centerY + body.maxY).toBeLessThan(box.height);
    }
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? { drawImage: vi.fn() } : { isContextLost: () => true }) as never);
    expect(partnerPortraits([kit], loaderWith(), animations).size).toBe(0);
    expect(cachedPartnerPortraits([kit]).size).toBe(0);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });
});
