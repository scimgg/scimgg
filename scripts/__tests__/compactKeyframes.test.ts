import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ByteBuffer } from '../../src/rs/io/ByteBuffer';
import type { Curve } from '../../src/rs/model/skeletal/Curve';
import { CurveInterpType } from '../../src/rs/model/skeletal/CurveInterpType';
import { CurveType } from '../../src/rs/model/skeletal/CurveType';
import { SkeletalSeq } from '../../src/rs/model/skeletal/SkeletalSeq';
import { SkeletalTransformType } from '../../src/rs/model/skeletal/SkeletalTransformType';
import { compactKeyframes } from '../compactKeyframes';

/** tick, value, inTangentDx, inTangentDy, outTangentDx, outTangentDy */
type Point = [number, number, number, number, number, number];

interface CurveSpec {
  transform?: SkeletalTransformType;
  bone?: number;
  curveType?: CurveType;
  start?: CurveInterpType;
  end?: CurveInterpType;
  weighted?: boolean;
  points: Point[];
}

// version, baseId, the two shorts SkeletalSeq skips, poseId; all non-zero so a dropped byte shows.
const HEADER = [3, 0x12, 0x34, 5, 6, 7, 8, 9];

function curvePayload(spec: CurveSpec): Buffer {
  const { start = CurveInterpType.CLAMP, end = CurveInterpType.CLAMP, weighted = false, points } = spec;
  const out = Buffer.alloc(6 + points.length * 22);
  out.writeUInt16BE(points.length, 0);
  out.set([0, start, end, weighted ? 1 : 0], 2);
  points.forEach(([tick, ...floats], i) => {
    out.writeInt16BE(tick, 6 + i * 22);
    floats.forEach((value, j) => {
      out.writeFloatBE(value, 8 + i * 22 + j * 4);
    });
  });
  return out;
}

function keyframeFile(specs: CurveSpec[], trailer: readonly number[] = []): Uint8Array {
  const records = specs.map((spec) => {
    const { transform = SkeletalTransformType.BONE, bone = 0, curveType = CurveType.BONE_ROT_X } = spec;
    return Buffer.concat([Buffer.from([transform, bone + 64, curveType]), curvePayload(spec)]);
  });
  const count = [specs.length >> 8, specs.length & 0xff];
  return new Uint8Array(Buffer.concat([Buffer.from([...HEADER, ...count]), ...records, Buffer.from(trailer)]));
}

const decode = (file: Uint8Array) => {
  const buffer = new ByteBuffer(Int8Array.from(file));
  const version = buffer.readUnsignedByte();
  buffer.readUnsignedShort();
  return new SkeletalSeq(0, version, { count: 4 } as never, { bones: new Array(4) } as never, buffer);
};

/** Every slot's samples from two ticks before the curve to two after; `toEqual` tells -0 from 0. */
const samples = (file: Uint8Array) => {
  const seq = decode(file);
  const read = (table: Curve[][]) =>
    Object.entries(table).flatMap(([bone, curves]) =>
      Object.entries(curves).map(([slot, curve]) => {
        const values: number[] = [];
        for (let t = curve.startTick - 2; t <= curve.endTick + 2; t++) values.push(curve.getValue(t));
        return { bone, slot, startTick: curve.startTick, endTick: curve.endTick, values };
      }),
    );
  return { boneCurves: read(seq.boneCurves), curves: read(seq.curves), alpha: seq.hasAlphaTransform };
};

const gzipSize = (bytes: Uint8Array) => gzipSync(bytes, { level: 9, memLevel: 9 }).length;
const indexOf = (file: Uint8Array, spec: CurveSpec) => Buffer.from(file).indexOf(curvePayload(spec));

/** One point per tick with the tangents an exporter writes, holding each value for `hold` ticks. */
function denseCurve(ticks: number, hold = 1, startTick = 0): Point[] {
  return Array.from({ length: ticks }, (_, i) => {
    const slope = Math.cos(i / 7);
    return [startTick + i, Math.sin(Math.floor(i / hold)), 1, slope, 1, slope];
  });
}

/** Compact enough that a file holding it always shrinks, so the curve beside it is what is tested. */
const DENSE: CurveSpec = { curveType: CurveType.BONE_ROT_Z, points: denseCurve(60, 6, -3) };

const SPARSE: Point[] = [
  [0, 0.5, 20, 1, 30, -2],
  [90, 1.25, 40, 3, 20, 0.5],
  [200, -0.75, 10, -1, 5, 4],
];

describe('compactKeyframes', () => {
  it('stores a per-tick keyed curve as fewer points with the same samples', () => {
    const original = keyframeFile([DENSE]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    expect(gzipSize(compacted)).toBeLessThan(gzipSize(original));
    // Ten held values, plus the closing point.
    expect(compacted.length).toBe(10 + 3 + 6 + 11 * 22);
  });

  it('stores a constant curve as its first and last tick', () => {
    const points = Array.from({ length: 40 }, (_, tick): Point => [tick, 1.5, 1, 0, 1, 0]);
    const original = keyframeFile([{ points }]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    expect(Buffer.from(compacted.subarray(13))).toEqual(
      curvePayload({
        points: [
          [0, 1.5, 0, 0, 0, 0],
          [39, 1.5, 0, 0, 0, 0],
        ],
      }),
    );
  });

  it.each([false, true])('keeps a sparse curve with real tangents as it is (weighted: %s)', (weighted) => {
    const sparse: CurveSpec = { weighted, points: SPARSE };
    const original = keyframeFile([DENSE, sparse]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    expect(compacted.length).toBeLessThan(original.length);
    expect(indexOf(compacted, sparse)).toBeGreaterThan(0);
  });

  it('samples the tangents of a weighted curve keyed on every other tick', () => {
    const points = denseCurve(60, 12).map(([tick, ...rest]): Point => [tick * 2, ...rest]);
    const original = keyframeFile([DENSE, { weighted: true, points }]);

    expect(samples(compactKeyframes(original))).toEqual(samples(original));
  });

  it('keeps a change of zero sign, and NaN', () => {
    const values = [0, 0, -0, -0, -0, 0, Number.NaN, Number.NaN, -0, -0];
    const points = values.map((value, tick): Point => [tick, value, 1, 0, 0, 0]);
    const original = keyframeFile([DENSE, { points }]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    const curve = decode(compacted).boneCurves[0][0];
    expect(values.map((_, tick) => curve.getValue(tick))).toEqual(values);
  });

  it.each([
    CurveInterpType.LINEAR,
    CurveInterpType.CYCLE,
    CurveInterpType.CYCLE_OFFSET,
    CurveInterpType.OSCILLATE,
  ])('keeps extrapolation type %s and the values outside the curve', (type) => {
    const curve: CurveSpec = { start: type, end: CurveInterpType.CYCLE, points: denseCurve(60, 6, 4) };
    const original = keyframeFile([curve]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    expect(compacted.length).toBeLessThan(original.length);
    expect([...compacted.subarray(16, 18)]).toEqual([type, CurveInterpType.CYCLE]);
  });

  it('puts identical curves next to each other when every slot is unique', () => {
    const rotation: CurveSpec = { bone: 1, points: denseCurve(30) };
    // Slot 0 of bone 1 again, but outside the bone table, so not a repeat of `rotation`.
    const alpha: CurveSpec = { ...rotation, transform: SkeletalTransformType.ALPHA, curveType: CurveType.SCALAR };
    const original = keyframeFile([rotation, DENSE, alpha]);

    const compacted = compactKeyframes(original);

    expect(samples(compacted)).toEqual(samples(original));
    // DENSE needs the fewest points, so it sorts first; the equal pair keeps its order.
    const denseBytes = 3 + 6 + 11 * 22;
    const rotationBytes = 3 + 6 + 30 * 22;
    const headers = [10, 10 + denseBytes, 10 + denseBytes + rotationBytes].map((offset) => [
      ...compacted.subarray(offset, offset + 3),
    ]);
    expect(headers).toEqual([
      [SkeletalTransformType.BONE, 64, CurveType.BONE_ROT_Z],
      [SkeletalTransformType.BONE, 65, CurveType.BONE_ROT_X],
      [SkeletalTransformType.ALPHA, 65, CurveType.SCALAR],
    ]);
  });

  it('keeps the file order when two curves share a slot, so the last still wins', () => {
    // VEC3 and ALPHA curves share one table, and these two types both map to index 0 of it.
    const vec3 = { bone: 2, transform: SkeletalTransformType.VEC3, curveType: CurveType.VEC3_A_X };
    const alpha = { bone: 2, transform: SkeletalTransformType.ALPHA, curveType: CurveType.SCALAR };
    const long: CurveSpec = { ...vec3, points: denseCurve(60, 2) };
    const short: CurveSpec = { ...alpha, points: denseCurve(60, 20) };
    const original = keyframeFile([long, short]);

    const compacted = compactKeyframes(original);

    expect(compacted.length).toBeLessThan(original.length);
    expect(samples(compacted)).toEqual(samples(original));
    expect([...compacted.subarray(10, 13)]).toEqual([SkeletalTransformType.VEC3, 66, CurveType.VEC3_A_X]);
  });

  it('copies the header and trailing bytes, and leaves its input alone', () => {
    const original = keyframeFile([DENSE], [0xde, 0xad, 0xbe]);
    const untouched = original.slice();

    const compacted = compactKeyframes(original);

    expect(compacted.length).toBeLessThan(original.length);
    expect([...compacted.subarray(0, 10)]).toEqual([...HEADER, 0, 1]);
    expect([...compacted.subarray(-3)]).toEqual([0xde, 0xad, 0xbe]);
    expect(original).toEqual(untouched);
  });

  it('reads a view into a larger buffer', () => {
    const original = keyframeFile([DENSE]);
    const padded = new Uint8Array(original.length + 9);
    padded.set(original, 5);

    expect(compactKeyframes(padded.subarray(5, 5 + original.length))).toEqual(compactKeyframes(original));
  });

  it('is deterministic, and has nothing left to do on its own output', () => {
    const original = keyframeFile([DENSE, { points: SPARSE }]);
    const compacted = compactKeyframes(original);

    expect(compactKeyframes(original.slice())).toEqual(compacted);
    expect(compactKeyframes(compacted)).toBe(compacted);
  });

  it('returns a file it cannot shrink unchanged', () => {
    const original = keyframeFile([{ points: SPARSE }]);

    expect(compactKeyframes(original)).toBe(original);
  });

  it('refuses a truncated file wherever it is cut', () => {
    const original = keyframeFile([DENSE, { points: SPARSE }]);

    for (let length = 0; length < original.length; length++) {
      const expected = length < 10 ? /is truncated/ : /malformed at curve [01] of 2: Buffer overflow/;
      expect(() => compactKeyframes(original.subarray(0, length))).toThrow(expected);
    }
  });

  it('refuses a curve that has no points or runs backwards', () => {
    const backwards: Point[] = [
      [9, 1, 0, 0, 0, 0],
      [8, 1, 0, 0, 0, 0],
    ];

    expect(() => compactKeyframes(keyframeFile([DENSE, { points: [] }]))).toThrow(/curve 1 of 2: the curve has no/);
    expect(() => compactKeyframes(keyframeFile([{ points: backwards }]))).toThrow(/curve 0 of 1: the curve ends/);
  });
});
