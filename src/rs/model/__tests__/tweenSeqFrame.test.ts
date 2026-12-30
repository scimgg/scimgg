import { describe, expect, it } from 'vitest';
import { ModelData } from '../ModelData';
import { SeqBase } from '../seq/SeqBase';
import { SeqFrame } from '../seq/SeqFrame';
import { SeqTransformType } from '../seq/SeqTransformType';
import { loadTweenedFrame } from '../seq/tweenSeqFrame';

describe('loadTweenedFrame', () => {
  const { ORIGIN, TRANSLATE, ROTATE, SCALE, ALPHA } = SeqTransformType;

  type Transform = readonly [group: number, x: number, y: number, z: number, implicitOrigin?: number];

  function frameOf(base: SeqBase, transforms: readonly Transform[]): SeqFrame {
    return new SeqFrame(
      0,
      base,
      transforms.length,
      transforms.map(([group]) => group),
      transforms.map(([, x]) => x),
      transforms.map(([, , y]) => y),
      transforms.map(([, , , z]) => z),
      transforms.map(([, , , , origin]) => origin ?? -1),
      false,
    );
  }

  /** A base whose every group acts on the model's one label. */
  function baseOf(types: readonly SeqTransformType[]): SeqBase {
    return new SeqBase(
      1,
      types.length,
      [...types],
      types.map(() => true),
      new Uint16Array(types.length),
      types.map(() => [0]),
    );
  }

  /** Poses `model` at `interval` of `intervalCount` from `from` toward `to`. */
  function tweenPose(
    model: ModelData,
    from: SeqFrame,
    to: SeqFrame | undefined,
    interval: number,
    intervalCount: number,
  ) {
    const load = (frameId: number) => (frameId === 0 ? from : to);
    const frame = loadTweenedFrame(load, 0, { nextFrameId: 1, interval, intervalCount });
    if (frame) model.animate(frame);
  }

  function modelOf(vertices: readonly (readonly [number, number, number])[]): ModelData {
    const model = new ModelData();
    model.verticesCount = model.usedVertexCount = vertices.length;
    model.verticesX = Int32Array.from(vertices, ([x]) => x);
    model.verticesY = Int32Array.from(vertices, ([, y]) => y);
    model.verticesZ = Int32Array.from(vertices, ([, , z]) => z);
    model.vertexLabels = [Int32Array.from(vertices, (_, index) => index)];
    return model;
  }

  const verticesOf = (model: ModelData) =>
    Array.from(model.verticesX, (x, i) => [x, model.verticesY[i], model.verticesZ[i]]);

  it('moves a translation part of the way to the next frame, truncating toward zero', () => {
    const base = baseOf([TRANSLATE]);
    const model = modelOf([[0, 0, 0]]);
    tweenPose(model, frameOf(base, [[0, 10, 0, 0]]), frameOf(base, [[0, 20, -5, 4]]), 1, 4);
    expect(verticesOf(model)).toEqual([[12, -1, 1]]);
  });

  it.each([
    ['forward past a full turn', 250, 10, 2, 4, 2],
    ['backward past zero', 10, 250, 2, 4, 2],
    ['backward by a half turn', 0, 128, 1, 2, 192],
  ])('turns a rotation the short way round, %s', (_, from, to, interval, count, angle) => {
    const base = baseOf([ROTATE]);
    const tweened = modelOf([[100, 0, 0]]);
    tweenPose(tweened, frameOf(base, [[0, 0, from, 0]]), frameOf(base, [[0, 0, to, 0]]), interval, count);
    const posed = modelOf([[100, 0, 0]]);
    posed.animate(frameOf(base, [[0, 0, angle, 0]]));
    expect(verticesOf(tweened)).toEqual(verticesOf(posed));
  });

  it('takes a transform only one frame has from or to its identity', () => {
    const base = baseOf([TRANSLATE, SCALE]);
    const model = modelOf([[64, 0, 0]]);
    // The translation leaves over the tween; the scale arrives, from 128 (its identity) rather than 0.
    tweenPose(model, frameOf(base, [[0, 0, 40, 0]]), frameOf(base, [[1, 256, 128, 128]]), 1, 2);
    expect(verticesOf(model)).toEqual([[96, 20, 0]]);
  });

  it('resets the origin a transform implies, whichever frame has it', () => {
    const base = baseOf([ORIGIN, ROTATE]);
    const rest = frameOf(base, []);
    const turned = frameOf(base, [[1, 0, 0, 64, 0]]);
    const square: [number, number, number][] = [
      [100, 0, 0],
      [200, 0, 0],
    ];
    const expected = modelOf(square);
    expected.animate(frameOf(base, [[1, 0, 0, 32, 0]]));
    for (const [from, to] of [
      [rest, turned],
      [turned, rest],
      [turned, frameOf(base, [[1, 0, 0, 0, 0]])],
    ]) {
      const model = modelOf(square);
      tweenPose(model, from, to, 1, 2);
      expect(verticesOf(model)).toEqual(verticesOf(expected));
    }
  });

  it('resets an implied origin that another transform separates from the one implying it', () => {
    const base = baseOf([ORIGIN, ALPHA, ROTATE]);
    const turned = frameOf(base, [
      [1, 5, 0, 0],
      [2, 0, 0, 64, 0],
    ]);
    const vertices: [number, number, number][] = [
      [100, 0, 0],
      [200, 0, 0],
    ];
    const tweened = modelOf(vertices);
    tweenPose(tweened, turned, turned, 1, 2);
    const posed = modelOf(vertices);
    posed.animate(turned);
    expect(verticesOf(tweened)).toEqual(verticesOf(posed));
  });

  it("keeps the frame's own transparency", () => {
    const base = baseOf([ALPHA]);
    const alphaAfter = (from: readonly Transform[], to: readonly Transform[]) => {
      const model = modelOf([[0, 0, 0]]);
      model.faceCount = 1;
      model.faceAlphas = new Int8Array([40]);
      model.faceLabels = [new Int32Array([0])];
      tweenPose(model, frameOf(base, from), frameOf(base, to), 1, 2);
      return model.faceAlphas[0];
    };
    expect(alphaAfter([[0, 5, 0, 0]], [[0, 9, 0, 0]])).toBe(80);
    expect(alphaAfter([[0, 5, 0, 0]], [])).toBe(80);
    expect(alphaAfter([], [[0, 9, 0, 0]])).toBe(40);
  });

  it('leaves the frame as it is without a tween, a next frame, or one on the same base', () => {
    const base = baseOf([TRANSLATE]);
    const from = frameOf(base, [[0, 10, 0, 0]]);
    const otherBase = frameOf(baseOf([TRANSLATE]), [[0, 20, 0, 0]]);
    const tween = { nextFrameId: 1, interval: 2, intervalCount: 4 };
    expect(loadTweenedFrame(() => from, 0)).toBe(from);
    expect(loadTweenedFrame((id) => (id === 0 ? from : undefined), 0, tween)).toBe(from);
    expect(loadTweenedFrame((id) => (id === 0 ? from : otherBase), 0, tween)).toBe(from);
  });
});
