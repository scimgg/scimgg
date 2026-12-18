import { describe, expect, it } from 'vitest';

import { ByteBuffer } from '../../../io/ByteBuffer';
import { FloatUtil } from '../../../util/FloatUtil';
import { Curve, type CurvePoint } from '../Curve';
import { interpolateCurve } from '../CurveInterp';
import { CurveInterpType } from '../CurveInterpType';
import { CurveType, getCurveIndex } from '../CurveType';
import { SkeletalSeq } from '../SkeletalSeq';
import { SkeletalTransformType } from '../SkeletalTransformType';

/** tick, value, inTangentDx, inTangentDy, outTangentDx, outTangentDy */
type Point = [number, number, number, number, number, number];

interface CurveSpec {
  transform: SkeletalTransformType;
  bone: number;
  curveType: CurveType;
  start: CurveInterpType;
  end: CurveInterpType;
  weighted: boolean;
  points: Point[];
}

const STEP = FloatUtil.MAX_VALUE;

class Writer {
  private readonly bytes: number[] = [];
  private readonly view = new DataView(new ArrayBuffer(4));

  u8(value: number): void {
    this.bytes.push(value & 0xff);
  }

  u16(value: number): void {
    this.u8(value >> 8);
    this.u8(value);
  }

  f32(value: number): void {
    this.view.setFloat32(0, value);
    for (let i = 0; i < 4; i++) this.u8(this.view.getUint8(i));
  }

  curve(spec: CurveSpec): void {
    this.u16(spec.points.length);
    this.u8(0);
    this.u8(spec.start);
    this.u8(spec.end);
    this.u8(spec.weighted ? 1 : 0);
    for (const [tick, ...floats] of spec.points) {
      this.u16(tick);
      for (const value of floats) this.f32(value);
    }
  }

  buffer(): ByteBuffer {
    return new ByteBuffer(Int8Array.from(this.bytes));
  }
}

interface Reference {
  startTick: number;
  endTick: number;
  samples: Float32Array;
  getValue(t: number): number | undefined;
}

/**
 * The curve decoded alone with fresh points, sampled into a full-length array and read the way
 * `Curve` did before it trimmed repeated ends; `interpolateCurve` itself is unchanged.
 */
function reference(spec: CurveSpec): Reference {
  const writer = new Writer();
  writer.curve(spec);
  const raw = new Curve(0);
  raw.decode(writer.buffer(), 1);
  const points = raw.points ?? [];
  const startTick = points[0].tick;
  const endTick = points[points.length - 1].tick;
  raw.startTick = startTick;
  raw.endTick = endTick;
  const samples = new Float32Array(endTick - startTick + 1);
  for (let t = startTick; t <= endTick; t++) {
    samples[t - startTick] = interpolateCurve(raw, t);
  }
  raw.points = undefined;
  const minValue = interpolateCurve(raw, startTick - 1);
  const maxValue = interpolateCurve(raw, endTick + 1);
  const getValue = (t: number) =>
    t < startTick ? minValue : t > endTick ? maxValue : samples[Math.floor(t - startTick)];
  return { startTick, endTick, samples, getValue };
}

/** Long and short curves alternate so each decode reuses points a different-length curve left behind. */
const SPECS: CurveSpec[] = [
  {
    transform: SkeletalTransformType.BONE,
    bone: 0,
    curveType: CurveType.BONE_ROT_X,
    start: CurveInterpType.LINEAR,
    end: CurveInterpType.CYCLE,
    weighted: false,
    points: [
      [0, 0.5, 2, 1, 3, -2],
      [6, 1.25, 4, 3, 2, 0.5],
      [9, -0.75, 1, -1, 5, 4],
      [15, 2, 3, 2, 1.5, -1],
      [20, 0.25, 2, 0.5, 2, 0.5],
    ],
  },
  {
    transform: SkeletalTransformType.BONE,
    bone: 0,
    curveType: CurveType.BONE_ROT_Y,
    start: CurveInterpType.CLAMP,
    end: CurveInterpType.CLAMP,
    weighted: false,
    points: [
      [0, 1, 1, 1, STEP, STEP],
      [4, 5, 1, 1, 1, 1],
    ],
  },
  {
    transform: SkeletalTransformType.BONE,
    bone: 1,
    curveType: CurveType.BONE_TRANS_X,
    start: CurveInterpType.OSCILLATE,
    end: CurveInterpType.CYCLE_OFFSET,
    weighted: true,
    points: [
      [2, 10, 4, 6, 9, 3],
      [12, 40, 2, -5, 7, 8],
      [18, 25, 12, 1, 3, -4],
      [27, 60, 6, 6, 6, 6],
    ],
  },
  {
    transform: SkeletalTransformType.BONE,
    bone: 1,
    curveType: CurveType.BONE_SCALE_X,
    start: CurveInterpType.CLAMP,
    end: CurveInterpType.CLAMP,
    weighted: false,
    points: [[3, 128, 1, 1, 1, 1]],
  },
  {
    transform: SkeletalTransformType.VEC3,
    bone: 2,
    curveType: CurveType.VEC3_A_X,
    start: CurveInterpType.CYCLE,
    end: CurveInterpType.LINEAR,
    weighted: true,
    points: [
      [0, -3, 3, 3, 3, 3],
      [3, 2, 1, 4, STEP, STEP],
      [7, 6, 2, 2, 0, 0],
      [10, 1, 5, -2, 6, 9],
      [16, 8, 2, 7, 4, -3],
      [22, 4, 9, 1, 2, 2],
    ],
  },
  {
    transform: SkeletalTransformType.ALPHA,
    bone: 3,
    curveType: CurveType.SCALAR,
    start: CurveInterpType.CLAMP,
    end: CurveInterpType.OSCILLATE,
    weighted: false,
    points: [
      [1, 0, 1, 0, 2, 1],
      [5, 1, 2, 3, 1, -1],
      [8, 0.5, 1, 1, 1, 1],
    ],
  },
];

/** Integer and half ticks from three before the curve to three after it, plus NaN. */
function expectSameSamples(curve: Curve, ref: Reference): void {
  expect(curve.startTick).toBe(ref.startTick);
  expect(curve.endTick).toBe(ref.endTick);
  for (let t = ref.startTick - 3; t <= ref.endTick + 3; t += 0.5) {
    expect(curve.getValue(t)).toBe(ref.getValue(t));
  }
  expect(curve.getValue(Number.NaN)).toBeUndefined();
  expect(curve.values.byteLength).toBeLessThanOrEqual(ref.samples.byteLength);
}

/** Curves with repeated ends; `window` is how many samples each keeps. */
const RUNS: { name: string; spec: CurveSpec; window: number }[] = [
  {
    name: 'constant',
    spec: {
      ...SPECS[0],
      points: [
        [0, 2, 1, 1, 0, 0],
        [10, 2, 1, 1, 0, 0],
        [30, 2, 1, 1, 1, 1],
      ],
    },
    window: 1,
  },
  {
    name: 'leading and trailing runs',
    spec: {
      ...SPECS[0],
      points: [
        [0, 7, 1, 1, 0, 0],
        [20, 7, 1, 1, 2, 4],
        [26, 1, 3, -2, 0, 0],
        [40, 1, 1, 1, 1, 1],
      ],
    },
    window: 7,
  },
  {
    name: 'signed zeros',
    spec: {
      ...SPECS[0],
      points: [
        [0, -0, 1, 1, 0, 0],
        [4, 0, 1, 1, 0, 0],
        [9, 0, 1, 1, 1, 1],
      ],
    },
    window: 2,
  },
];

describe('SkeletalSeq curve decoding', () => {
  it('samples every curve as if it were decoded alone, keeping its own values', () => {
    const writer = new Writer();
    writer.u16(0);
    writer.u16(0);
    writer.u8(0);
    writer.u16(SPECS.length);
    for (const spec of SPECS) {
      writer.u8(spec.transform);
      writer.u8(spec.bone + 64);
      writer.u8(spec.curveType);
      writer.curve(spec);
    }
    const base = { count: 4 };
    const skeletalBase = { bones: new Array(4) };
    const seq = new SkeletalSeq(1, 1, base as never, skeletalBase as never, writer.buffer());

    const curves = SPECS.map((spec) => {
      const group = spec.transform === SkeletalTransformType.BONE ? seq.boneCurves : seq.curves;
      return group[spec.bone][getCurveIndex(spec.curveType)];
    });
    expect(new Set(curves.map((curve) => curve.values)).size).toBe(SPECS.length);
    curves.forEach((curve, i) => {
      expect(curve.id).toBe(i);
      expect(curve.points).toBeUndefined();
      expectSameSamples(curve, reference(SPECS[i]));
    });
    expect(seq.hasAlphaTransform).toBe(true);

    // Step and single-point curves, by hand: a step holds the next point's value after its tick.
    expect([0, 1, 2, 3, 4].map((t) => curves[1].getValue(t))).toEqual([1, 5, 5, 5, 5]);
    expect(curves[1].values.byteLength).toBe(2 * 4);
    expect(curves[3].getValue(3)).toBe(128);
  });

  it('reuses pooled points with the exact length and an unlinked last point', () => {
    const pool: CurvePoint[] = [];
    const decode = (spec: CurveSpec): Curve => {
      const writer = new Writer();
      writer.curve(spec);
      const curve = new Curve(0);
      curve.decode(writer.buffer(), 1, pool);
      return curve;
    };

    const long = decode(SPECS[4]);
    const firstPoint = long.points?.[0];
    long.load();
    expect(pool).toHaveLength(SPECS[4].points.length);

    const short = decode(SPECS[5]);
    const points = short.points ?? [];
    expect(points).toHaveLength(SPECS[5].points.length);
    expect(points[0]).toBe(firstPoint);
    points.forEach((point, i) => {
      expect(point.tick).toBe(SPECS[5].points[i][0]);
      expect(point.next).toBe(points[i + 1]);
    });
    expect(points[points.length - 1].next).toBeUndefined();
    expect(pool).toHaveLength(SPECS[4].points.length);

    short.load();
    expectSameSamples(long, reference(SPECS[4]));
    expectSameSamples(short, reference(SPECS[5]));
  });

  it.each(RUNS)('keeps one copy of each repeated end: $name', ({ spec, window }) => {
    const ref = reference(spec);
    const curve = new Curve(0);
    const writer = new Writer();
    writer.curve(spec);
    curve.decode(writer.buffer(), 1);
    curve.load();
    expectSameSamples(curve, ref);
    expect(curve.values.byteLength).toBe(window * 4);
    expect(ref.samples.length).toBeGreaterThan(window);
  });
});
