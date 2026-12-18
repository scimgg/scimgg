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

/** Sort keys pack a face's priority above its index, so sorting them orders by priority, then index. */
const FACE_SLOTS = 2 ** 32;

/**
 * Working memory reused across calls and grown to the largest model seen; results never alias it.
 * Planes are found through an open-addressed table of plane numbers (plus one, 0 empty) and list
 * their faces through `nextFace`. A mixed plane's faces are sorted into `sortedFaces`, with each
 * one's corners projected onto the plane at `projected[position * 6]` as `u0, v0, u1, v1, u2, v2`.
 */
let capacity = 0;
let table = new Int32Array(0);
let planeKeys = new Float64Array(0);
let planeHeads = new Int32Array(0);
let planeMixed = new Uint8Array(0);
let nextFace = new Int32Array(0);
let sortKeys = new Float64Array(0);
let sortedFaces = new Int32Array(0);
let sortedPriorities = new Int32Array(0);
let projected = new Int32Array(0);

function reserve(faceCount: number): void {
  if (faceCount <= capacity) return;
  capacity = powerOfTwoAtLeast(faceCount);
  // Twice the faces, so the table is never more than half full.
  table = new Int32Array(capacity * 2);
  planeKeys = new Float64Array(capacity);
  planeHeads = new Int32Array(capacity);
  planeMixed = new Uint8Array(capacity);
  nextFace = new Int32Array(capacity);
  sortKeys = new Float64Array(capacity);
  sortedFaces = new Int32Array(capacity);
  sortedPriorities = new Int32Array(capacity);
  projected = new Int32Array(capacity * 6);
}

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
  const faceCount = model.faceCount;
  if (!priorities || !hasMixedPriorities(priorities, faceColors3, faceCount)) return null;
  reserve(faceCount);
  const mask = powerOfTwoAtLeast(faceCount) * 2 - 1;
  table.fill(0, 0, mask + 1);
  let planeCount = 0;
  for (let face = 0; face < faceCount; face++) {
    if (faceColors3[face] === -2) continue;
    const key = planeKey(model, verticesY, face);
    if (key < 0) continue;
    let slot = hashKey(key) & mask;
    for (;;) {
      const entry = table[slot] as number;
      if (entry === 0) {
        table[slot] = planeCount + 1;
        planeKeys[planeCount] = key;
        planeHeads[planeCount] = face;
        planeMixed[planeCount] = 0;
        nextFace[face] = -1;
        planeCount++;
        break;
      }
      const plane = entry - 1;
      if (planeKeys[plane] === key) {
        // Every face so far shares the head's priority until the plane is mixed.
        const head = planeHeads[plane] as number;
        if (priorities[face] !== priorities[head]) planeMixed[plane] = 1;
        nextFace[face] = head;
        planeHeads[plane] = face;
        break;
      }
      slot = (slot + 1) & mask;
    }
  }

  let layers: Uint8Array | null = null;
  for (let plane = 0; plane < planeCount; plane++) {
    if (planeMixed[plane] === 0) continue;
    let size = 0;
    for (let face = planeHeads[plane] as number; face !== -1; face = nextFace[face] as number) {
      sortKeys[size++] = (priorities[face] as number) * FACE_SLOTS + face;
    }
    sortKeys.subarray(0, size).sort();
    for (let position = 0; position < size; position++) {
      const sortKey = sortKeys[position] as number;
      const priority = Math.floor(sortKey / FACE_SLOTS);
      const face = sortKey - priority * FACE_SLOTS;
      sortedFaces[position] = face;
      sortedPriorities[position] = priority;
      projectOntoPlane(model, verticesY, face, position * 6);
    }
    for (let position = 0; position < size; position++) {
      const priority = sortedPriorities[position] as number;
      let layer = 0;
      for (let below = 0; below < position; below++) {
        if ((sortedPriorities[below] as number) >= priority) break;
        const belowLayer = layers === null ? 0 : (layers[sortedFaces[below] as number] as number);
        if (belowLayer >= layer && trianglesOverlap(position * 6, below * 6)) layer = belowLayer + 1;
      }
      if (layer === 0) continue;
      layers ??= new Uint8Array(faceCount);
      layers[sortedFaces[position] as number] = layer;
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

function hasMixedPriorities(priorities: Int8Array, faceColors3: Int32Array, faceCount: number): boolean {
  let first: number | undefined;
  for (let face = 0; face < faceCount; face++) {
    if (faceColors3[face] === -2) continue;
    if (first === undefined) first = priorities[face];
    else if (priorities[face] !== first) return true;
  }
  return false;
}

function powerOfTwoAtLeast(count: number): number {
  return count <= 1 ? 1 : 2 ** (32 - Math.clz32(count - 1));
}

/** Mixes both 32-bit halves of a plane key, so keys differing in any field spread across the table. */
function hashKey(key: number): number {
  const low = key % FACE_SLOTS;
  const high = (key - low) / FACE_SLOTS;
  const hash = Math.imul((low | 0) ^ Math.imul(high, 0x9e3779b1), 0x85ebca6b);
  return hash ^ (hash >>> 15);
}

/**
 * The face's plane as one number: its outward normal (`(b - a) × (c - a)` points to its drawn side)
 * and offset, quantized. -1 for a degenerate face or one beyond the offset range, which no model nears.
 */
function planeKey(model: ModelData, verticesY: Int32Array, index: number): number {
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
  if (length === 0) return -1;
  const offset = Math.round((nx * ax + ny * ay + nz * az) / length / OFFSET_STEP) + OFFSET_SLOTS / 2;
  if (offset < 0 || offset >= OFFSET_SLOTS) return -1;
  // Components of a unit normal round into [-1000, 1000]; shifted, each fits its 11 bits.
  const normalX = Math.round(nx / length / NORMAL_STEP) + 1000;
  const normalY = Math.round(ny / length / NORMAL_STEP) + 1000;
  const normalZ = Math.round(nz / length / NORMAL_STEP) + 1000;
  return ((normalX * NORMAL_SLOTS + normalY) * NORMAL_SLOTS + normalZ) * OFFSET_SLOTS + offset;
}

/**
 * Writes the face's corners, with the axis its plane is most nearly perpendicular to dropped, to
 * `projected` at `at`. They are model coordinates, so they stay exact as integers.
 */
function projectOntoPlane(model: ModelData, verticesY: Int32Array, index: number, at: number): void {
  const { verticesX, verticesZ } = model;
  const a = model.indices1[index] as number;
  const b = model.indices2[index] as number;
  const c = model.indices3[index] as number;
  const ux = (verticesX[b] as number) - (verticesX[a] as number);
  const uy = (verticesY[b] as number) - (verticesY[a] as number);
  const uz = (verticesZ[b] as number) - (verticesZ[a] as number);
  const vx = (verticesX[c] as number) - (verticesX[a] as number);
  const vy = (verticesY[c] as number) - (verticesY[a] as number);
  const vz = (verticesZ[c] as number) - (verticesZ[a] as number);
  const nx = Math.abs(uy * vz - uz * vy);
  const ny = Math.abs(uz * vx - ux * vz);
  const nz = Math.abs(ux * vy - uy * vx);
  const drop = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
  const us = drop === 0 ? verticesY : verticesX;
  const vs = drop === 2 ? verticesY : verticesZ;
  projected[at] = us[a] as number;
  projected[at + 1] = vs[a] as number;
  projected[at + 2] = us[b] as number;
  projected[at + 3] = vs[b] as number;
  projected[at + 4] = us[c] as number;
  projected[at + 5] = vs[c] as number;
}

/**
 * Whether the projected triangles at `first` and `second` share interior area; touching at an edge
 * or corner is not overlap.
 */
function trianglesOverlap(first: number, second: number): boolean {
  return !hasSeparatingEdge(first, second) && !hasSeparatingEdge(second, first);
}

function hasSeparatingEdge(edges: number, other: number): boolean {
  const points = projected;
  for (let edge = 0; edge < 3; edge++) {
    const start = edges + edge * 2;
    const end = edges + (edge === 2 ? 0 : edge * 2 + 2);
    const axisU = -((points[end + 1] as number) - (points[start + 1] as number));
    const axisV = (points[end] as number) - (points[start] as number);
    const a0 = (points[edges] as number) * axisU + (points[edges + 1] as number) * axisV;
    const a1 = (points[edges + 2] as number) * axisU + (points[edges + 3] as number) * axisV;
    const a2 = (points[edges + 4] as number) * axisU + (points[edges + 5] as number) * axisV;
    const b0 = (points[other] as number) * axisU + (points[other + 1] as number) * axisV;
    const b1 = (points[other + 2] as number) * axisU + (points[other + 3] as number) * axisV;
    const b2 = (points[other + 4] as number) * axisU + (points[other + 5] as number) * axisV;
    if (Math.max(a0, a1, a2) <= Math.min(b0, b1, b2) || Math.max(b0, b1, b2) <= Math.min(a0, a1, a2)) return true;
  }
  return false;
}
