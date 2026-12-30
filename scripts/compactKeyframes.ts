/**
 * Shrinks the trimmed cache's skeletal keyframe files (index 22) without changing a decoded sample.
 *
 * `Curve.load()` samples a curve at every integer tick and drops its points, so a curve can be
 * stored as steps instead: a point wherever the sampled value changes, with zero tangents. Those
 * compress far better than densely keyed points with real tangents. See `SkeletalSeq` for the
 * file layout and `Curve.decode` for a curve's.
 */
import { deflateRawSync, gzipSync } from 'node:zlib';
import { ByteBuffer } from '../src/rs/io/ByteBuffer';
import { Curve } from '../src/rs/model/skeletal/Curve';
import { getCurveIndex, getCurveTypeForId } from '../src/rs/model/skeletal/CurveType';
import { getTransformTypeForId, SkeletalTransformType } from '../src/rs/model/skeletal/SkeletalTransformType';

/** version u8, baseId u16, two u16, poseId u8, curveCount u16. */
const FILE_HEADER_BYTES = 10;
const CURVE_COUNT_OFFSET = 8;
/** count u16, type u8, startInterp u8, endInterp u8, weighted u8. */
const CURVE_HEADER_BYTES = 6;
const WEIGHTED_OFFSET = 5;
/** tick i16, value f32, four tangent f32. */
const POINT_BYTES = 22;
const MAX_POINTS = 0xffff;

interface CurveRecord {
  /** Transform type, bone and curve type, copied verbatim. */
  header: Uint8Array;
  /** The bytes `Curve.decode` reads. */
  payload: Uint8Array;
}

/** Re-encodes one decoded index-22 (skeletal keyframe) file so the runtime decodes identical samples from fewer, more compressible bytes. */
export function compactKeyframes(data: Uint8Array): Uint8Array {
  if (data.length < FILE_HEADER_BYTES) {
    throw new Error(`keyframe file is truncated: ${data.length} bytes, shorter than its header`);
  }
  const buffer = byteBuffer(data);
  buffer.offset = CURVE_COUNT_OFFSET;
  const curveCount = buffer.readUnsignedShort();

  const records: CurveRecord[] = [];
  const slots = new Set<string>();
  for (let i = 0; i < curveCount; i++) {
    try {
      const start = buffer.offset;
      slots.add(readSlot(buffer));
      const payloadStart = buffer.offset;
      const curve = new Curve(i);
      curve.decode(buffer, 0);
      const payload = compactCurve(curve, data.subarray(payloadStart, buffer.offset));
      records.push({ header: data.subarray(start, payloadStart), payload });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`keyframe file is malformed at curve ${i} of ${curveCount}: ${reason}`, { cause: error });
    }
  }

  // Similar curves compress best side by side. A later curve overwrites an earlier one in the same
  // slot, so the order only carries no meaning while every slot is unique.
  if (slots.size === records.length) {
    records.sort((a, b) => Buffer.compare(a.payload, b.payload));
  }

  const compacted = Buffer.concat([
    data.subarray(0, FILE_HEADER_BYTES),
    ...records.flatMap(({ header, payload }) => [header, payload]),
    data.subarray(buffer.offset),
  ]);
  if (gzipSize(compacted) >= gzipSize(data)) return data;
  return new Uint8Array(compacted.buffer, compacted.byteOffset, compacted.byteLength);
}

/** Where `SkeletalSeq` stores the next curve: every transform type but BONE shares one table. */
function readSlot(buffer: ByteBuffer): string {
  const isBone = getTransformTypeForId(buffer.readUnsignedByte()) === SkeletalTransformType.BONE;
  const boneIndex = buffer.readSmart2();
  const curveIndex = getCurveIndex(getCurveTypeForId(buffer.readUnsignedByte()));
  return `${isBone}:${boneIndex}:${curveIndex}`;
}

/** The smaller of `original` and its step form. `curve` is `original` decoded but not yet loaded. */
function compactCurve(curve: Curve, original: Uint8Array): Uint8Array {
  const points = curve.points ?? [];
  if (points.length === 0) throw new Error('the curve has no points');
  if (points[points.length - 1].tick < points[0].tick) throw new Error('the curve ends before it starts');
  const pointCount = points.length;
  curve.load();

  const steps = encodeSteps(curve, original);
  if (!steps || !decodesIdentically(steps, curve)) return original;
  // Sparse hand-keyed curves can need many more steps than they have points.
  const isSmaller =
    steps.length <= CURVE_HEADER_BYTES + pointCount * POINT_BYTES || deflateSize(steps) < deflateSize(original);
  return isSmaller ? steps : original;
}

function encodeSteps(curve: Curve, original: Uint8Array): Uint8Array | undefined {
  const ticks: number[] = [];
  for (let t = curve.startTick; t <= curve.endTick; t++) {
    const isEnd = t === curve.startTick || t === curve.endTick;
    if (isEnd || !Object.is(curve.getValue(t), curve.getValue(t - 1))) ticks.push(t);
  }
  if (ticks.length > MAX_POINTS) return undefined;

  const steps = new Uint8Array(CURVE_HEADER_BYTES + ticks.length * POINT_BYTES);
  steps.set(original.subarray(0, CURVE_HEADER_BYTES));
  steps[WEIGHTED_OFFSET] = 0;
  const view = new DataView(steps.buffer);
  view.setUint16(0, ticks.length);
  ticks.forEach((tick, i) => {
    const offset = CURVE_HEADER_BYTES + i * POINT_BYTES;
    view.setInt16(offset, tick);
    view.setFloat32(offset + 2, curve.getValue(tick));
  });
  return steps;
}

/** `Object.is` rather than `===`, so signed zeros must match and NaN matches itself. */
function decodesIdentically(steps: Uint8Array, expected: Curve): boolean {
  const curve = new Curve(expected.id);
  curve.decode(byteBuffer(steps), 0);
  curve.load();
  if (
    curve.startTick !== expected.startTick ||
    curve.endTick !== expected.endTick ||
    !Object.is(curve.minValue, expected.minValue) ||
    !Object.is(curve.maxValue, expected.maxValue)
  ) {
    return false;
  }
  for (let t = expected.startTick; t <= expected.endTick; t++) {
    if (!Object.is(curve.getValue(t), expected.getValue(t))) return false;
  }
  return true;
}

function byteBuffer(bytes: Uint8Array): ByteBuffer {
  return new ByteBuffer(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

const deflateSize = (bytes: Uint8Array): number => deflateRawSync(bytes).length;

/** Measured with the settings gzipCacheContainers.ts ships containers with. */
const gzipSize = (bytes: Uint8Array): number => gzipSync(bytes, { level: 9, memLevel: 9 }).length;
