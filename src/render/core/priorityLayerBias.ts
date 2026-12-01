import type { ModelData } from '../../rs/model/ModelData';

/**
 * Face bias, per layer, for a face drawn over a coplanar lower-priority face of its own model.
 *
 * OSRS paints a model's faces in priority order, so a higher-priority face laid on a lower one (a
 * decal, a shading band) always shows; a depth buffer has no such order and the two z-fight as the
 * camera moves. The layer rides the model face-bias channel (scene-base's `a_faceBias`, at RuneLite's
 * scale) rather than moving geometry. One bias unit is 512 / d steps of a 24-bit depth buffer at d
 * tiles and moves a face d / 100 OSRS units toward the camera. Nearly edge-on, coplanar triangles'
 * depths differ by about a dozen steps; 2 per layer keeps about 34 at 30 tiles (the far side of the
 * arena at the widest orbit) while moving a layer under one OSRS unit.
 */
export const PRIORITY_LAYER_FACE_BIAS = 2;

/** Two faces count as coplanar within these tolerances: unit-normal components, and plane offset in model units. */
const NORMAL_STEP = 1e-3;
const OFFSET_STEP = 0.5;
/** Plane keys pack each normal component in 11 bits and the offset in 20, exactly within a double. */
const NORMAL_SLOTS = 2048;
const OFFSET_SLOTS = 2 ** 20;

type Face = {
  readonly index: number;
  readonly priority: number;
  /** The face's corners projected onto its plane, as `[u0, v0, u1, v1, u2, v2]`. */
  projected: readonly number[];
};

/**
 * Per-face priority-layer bias, or null when no face needs one: each face that overlaps a coplanar,
 * same-facing face of lower priority in the same model is one {@link PRIORITY_LAYER_FACE_BIAS} above
 * the highest layer it covers. Faces facing the other way never compete for a pixel, as every
 * scenery draw culls back faces. Faces whose third color is -2 are not drawn and cover nothing.
 *
 * @param verticesY The heights the mesh is built from (contoured, when the LOC is).
 */
export function priorityLayerFaceBias(
  model: ModelData,
  verticesY: Int32Array,
  faceColors3: Int32Array,
): Uint8Array | null {
  const priorities = model.faceRenderPriorities;
  if (!priorities || !hasMixedPriorities(priorities, faceColors3, model.faceCount)) return null;
  const planes = new Map<number, Face[]>();
  for (let index = 0; index < model.faceCount; index++) {
    if (faceColors3[index] === -2) continue;
    const key = planeKey(model, verticesY, index);
    if (key === null) continue;
    const face = { index, priority: priorities[index] as number, projected: NOT_PROJECTED };
    const faces = planes.get(key);
    if (faces) faces.push(face);
    else planes.set(key, [face]);
  }

  let layers: Uint8Array | null = null;
  for (const plane of planes.values()) {
    if (plane.length < 2 || plane.every((face) => face.priority === plane[0]?.priority)) continue;
    for (const face of plane) face.projected = projectOntoPlane(model, verticesY, face.index);
    plane.sort((left, right) => left.priority - right.priority);
    for (const face of plane) {
      let layer = 0;
      for (const below of plane) {
        if (below.priority >= face.priority) break;
        const belowLayer = layers?.[below.index] ?? 0;
        if (belowLayer >= layer && trianglesOverlap(face.projected, below.projected)) layer = belowLayer + 1;
      }
      if (layer === 0) continue;
      layers ??= new Uint8Array(model.faceCount);
      layers[face.index] = layer;
    }
  }
  if (layers)
    for (let face = 0; face < layers.length; face++)
      layers[face] = Math.min(255, (layers[face] as number) * PRIORITY_LAYER_FACE_BIAS);
  return layers;
}

/**
 * The face bias each face of a scenery model draws with: the model's own where it carries one (a
 * value of -1 means none), otherwise its {@link priorityLayerFaceBias}. Null when it has neither.
 */
export function sceneryFaceBias(model: ModelData, verticesY: Int32Array, faceColors3: Int32Array): Uint8Array | null {
  const own = model.faceBias;
  if (!own) return priorityLayerFaceBias(model, verticesY, faceColors3);
  const bias = new Uint8Array(model.faceCount);
  for (let face = 0; face < model.faceCount; face++) {
    const value = own[face] as number;
    bias[face] = value === -1 ? 0 : value & 0xff;
  }
  return bias;
}

const NOT_PROJECTED: readonly number[] = [];

function hasMixedPriorities(priorities: Int8Array, faceColors3: Int32Array, faceCount: number): boolean {
  let first: number | undefined;
  for (let face = 0; face < faceCount; face++) {
    if (faceColors3[face] === -2) continue;
    if (first === undefined) first = priorities[face];
    else if (priorities[face] !== first) return true;
  }
  return false;
}

/**
 * The face's plane as one number: its outward normal (`(b - a) × (c - a)` points to its drawn side)
 * and offset, quantized. Null for a degenerate face or one beyond the offset range, which no model nears.
 */
function planeKey(model: ModelData, verticesY: Int32Array, index: number): number | null {
  const a = model.indices1[index] as number;
  const b = model.indices2[index] as number;
  const c = model.indices3[index] as number;
  const ax = model.verticesX[a] as number;
  const ay = verticesY[a] as number;
  const az = model.verticesZ[a] as number;
  const ux = (model.verticesX[b] as number) - ax;
  const uy = (verticesY[b] as number) - ay;
  const uz = (model.verticesZ[b] as number) - az;
  const vx = (model.verticesX[c] as number) - ax;
  const vy = (verticesY[c] as number) - ay;
  const vz = (model.verticesZ[c] as number) - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  if (length === 0) return null;
  const offset = Math.round((nx * ax + ny * ay + nz * az) / length / OFFSET_STEP) + OFFSET_SLOTS / 2;
  if (offset < 0 || offset >= OFFSET_SLOTS) return null;
  // Components of a unit normal round into [-1000, 1000]; shifted, each fits its 11 bits.
  const normalX = Math.round(nx / length / NORMAL_STEP) + 1000;
  const normalY = Math.round(ny / length / NORMAL_STEP) + 1000;
  const normalZ = Math.round(nz / length / NORMAL_STEP) + 1000;
  return ((normalX * NORMAL_SLOTS + normalY) * NORMAL_SLOTS + normalZ) * OFFSET_SLOTS + offset;
}

/** The face's corners with the axis its plane is most nearly perpendicular to dropped. */
function projectOntoPlane(model: ModelData, verticesY: Int32Array, index: number): number[] {
  const a = model.indices1[index] as number;
  const b = model.indices2[index] as number;
  const c = model.indices3[index] as number;
  const ux = (model.verticesX[b] as number) - (model.verticesX[a] as number);
  const uy = (verticesY[b] as number) - (verticesY[a] as number);
  const uz = (model.verticesZ[b] as number) - (model.verticesZ[a] as number);
  const vx = (model.verticesX[c] as number) - (model.verticesX[a] as number);
  const vy = (verticesY[c] as number) - (verticesY[a] as number);
  const vz = (model.verticesZ[c] as number) - (model.verticesZ[a] as number);
  const nx = Math.abs(uy * vz - uz * vy);
  const ny = Math.abs(uz * vx - ux * vz);
  const nz = Math.abs(ux * vy - uy * vx);
  const drop = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
  const projected: number[] = [];
  for (const vertex of [a, b, c]) {
    const point = [model.verticesX[vertex] as number, verticesY[vertex] as number, model.verticesZ[vertex] as number];
    projected.push(point[drop === 0 ? 1 : 0] as number, point[drop === 2 ? 1 : 2] as number);
  }
  return projected;
}

/** Whether two projected triangles share interior area; touching at an edge or corner is not overlap. */
function trianglesOverlap(first: readonly number[], second: readonly number[]): boolean {
  return !hasSeparatingEdge(first, second) && !hasSeparatingEdge(second, first);
}

function hasSeparatingEdge(edges: readonly number[], other: readonly number[]): boolean {
  for (let edge = 0; edge < 3; edge++) {
    const next = (edge + 1) % 3;
    const axisU = -((edges[next * 2 + 1] as number) - (edges[edge * 2 + 1] as number));
    const axisV = (edges[next * 2] as number) - (edges[edge * 2] as number);
    const [minA, maxA] = projectOnto(edges, axisU, axisV);
    const [minB, maxB] = projectOnto(other, axisU, axisV);
    if (maxA <= minB || maxB <= minA) return true;
  }
  return false;
}

function projectOnto(points: readonly number[], axisU: number, axisV: number): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let point = 0; point < 3; point++) {
    const value = (points[point * 2] as number) * axisU + (points[point * 2 + 1] as number) * axisV;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}
