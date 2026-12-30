import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRIORITY_LAYER_FACE_BIAS, priorityLayerFaceBias } from '../../../render/core/priorityLayerBias';
import { getEncounterRenderConfig } from '../../../render/scene/encounterRenderConfig';
import { skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { locModelDataToMesh } from '../../config/loctype/LocModelLoader';
import type { LocModelType } from '../../config/loctype/LocModelType';
import { ModelData } from '../ModelData';
import { type ModelToMeshOptions, modelDataToMesh } from '../NpcModelLoader';
import { modelDataToPlayerMesh } from '../PlayerModelLoader';
import { modelHasTextures, type TextureLayerResolver } from '../textureUv';
import { VERTEX_NORMAL_STRIDE } from '../VertexNormal';
import {
  ENCOUNTER_KINDS,
  ENCOUNTER_MAP_SQUARES,
  encounterNpcIds,
  encounterSpotAnimIds,
  openLocModelLoader,
  openNpcModelLoader,
  openSpotAnimModelLoader,
  visitSpotAnimModels,
} from './encounterModelFixtures';
import { legacyLocModelDataToMesh, legacyModelDataToMesh, legacyModelDataToPlayerMesh } from './legacyMeshConversion';

interface LitColors {
  faceColors1: Int32Array;
  faceColors2: Int32Array;
  faceColors3: Int32Array;
}

/** Maps some texture ids to layer 0 (untextured) and the rest to distinct layers. */
const resolveLayer: TextureLayerResolver = (id) => (id % 5 === 0 ? 0 : (id % 13) + 1);

/**
 * First difference between two conversion results, or null when they match exactly: the same keys
 * in the same order, the same typed-array types and lengths, and the same bytes (so NaN payloads,
 * -0 and float rounding all count).
 */
function firstDifference(actual: unknown, expected: unknown, path = 'mesh'): string | null {
  if (ArrayBuffer.isView(expected)) {
    if (!ArrayBuffer.isView(actual)) return `${path}: expected a typed array`;
    if (actual.constructor !== expected.constructor)
      return `${path}: ${actual.constructor.name} vs ${expected.constructor.name}`;
    if (actual.byteLength !== expected.byteLength)
      return `${path}: ${actual.byteLength} vs ${expected.byteLength} bytes`;
    const a = Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength);
    const b = Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength);
    // A native compare first: this runs over every pose of every encounter model.
    if (a.equals(b)) return null;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `${path}: byte ${i} differs`;
    return null;
  }
  if (typeof expected === 'object' && expected !== null) {
    if (typeof actual !== 'object' || actual === null) return `${path}: expected an object`;
    if (Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return `${path}: prototype differs`;
    const actualKeys = Object.keys(actual).join(',');
    const expectedKeys = Object.keys(expected).join(',');
    if (actualKeys !== expectedKeys) return `${path}: keys [${actualKeys}] vs [${expectedKeys}]`;
    for (const key of Object.keys(expected)) {
      const difference = firstDifference(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
      if (difference) return difference;
    }
    return null;
  }
  return Object.is(actual, expected) ? null : `${path}: ${String(actual)} vs ${String(expected)}`;
}

/**
 * Flattens `value` exactly into a shape (keys, types, typed-array lengths, scalars, with -0 apart
 * from 0) and the typed arrays' bytes in order. Throws on any object that is not plain, an array or
 * a typed array, so new model state cannot slip past undigested.
 */
function flattenForDigest(value: unknown, shape: string[], bytes: Uint8Array[]): void {
  if (ArrayBuffer.isView(value)) {
    shape.push(`${value.constructor.name}(${value.byteLength})`);
    bytes.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  } else if (Array.isArray(value)) {
    shape.push(`[${value.length}`);
    for (const item of value) flattenForDigest(item, shape, bytes);
    shape.push(']');
  } else if (typeof value === 'object' && value !== null) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== ModelData.prototype) {
      throw new Error(`inputDigest cannot digest a ${prototype?.constructor?.name}`);
    }
    shape.push('{');
    for (const [key, item] of Object.entries(value)) {
      shape.push(`${key}=`);
      flattenForDigest(item, shape, bytes);
    }
    shape.push('}');
  } else {
    shape.push(`${typeof value}:${Object.is(value, -0) ? '-0' : String(value)}`);
  }
}

/** A digest of every field of the model and its lit colors: equal digests are identical inputs. */
function inputDigest(model: ModelData, colors: LitColors): string {
  const shape: string[] = [];
  const bytes: Uint8Array[] = [];
  flattenForDigest([model, colors], shape, bytes);
  return createHash('sha256').update(shape.join(',')).update(Buffer.concat(bytes)).digest('hex');
}

type NpcVariant = (ModelToMeshOptions & { sortedFaceOrder?: number[] }) | undefined;

/**
 * The options of `variant` the reference can read for this model and colors: it reads
 * `resolveTextureLayer` only when the model has textures, and `renderTexturedAsBlack` only on a
 * visited face whose third colour is -2. Variants with the same key get the same reference mesh.
 */
function referenceOptionsKey(model: ModelData, colors: LitColors | undefined, variant: NpcVariant): string {
  const textured = variant?.resolveTextureLayer !== undefined && modelHasTextures(model.faceTextures, model.faceCount);
  let black = false;
  if (variant?.renderTexturedAsBlack) {
    const order = variant.sortedFaceOrder;
    const count = order ? order.length : model.faceCount;
    for (let i = 0; i < count && !black; i++) {
      const face = order ? (order[i] as number) : i;
      black = (colors?.faceColors3[face] ?? model.faceColors[face]) === -2;
    }
  }
  return `${textured ? 'textured' : ''}:${black ? 'black' : ''}`;
}

/**
 * Every option combination the NPC, spotanim and model-preview callers use, plus a face order.
 * Each variant runs the production conversion; the reference runs once per set of options it can
 * read ({@link referenceOptionsKey}), since this runs over every spotanim frame and pose.
 */
function npcDifference(model: ModelData, litColors: LitColors | undefined, label: string): string | null {
  const reversed = Array.from({ length: model.faceCount }, (_, face) => model.faceCount - 1 - face);
  const variants: NpcVariant[] = [
    undefined,
    { resolveTextureLayer: resolveLayer },
    { renderTexturedAsBlack: true },
    { renderTexturedAsBlack: true, resolveTextureLayer: resolveLayer, sortedFaceOrder: reversed },
  ];
  const references = new Map<string, ReturnType<typeof legacyModelDataToMesh>>();
  for (const [index, options] of variants.entries()) {
    for (const colors of litColors ? [litColors, undefined] : [undefined]) {
      const key = `${colors ? 'lit' : 'unlit'}:${options?.sortedFaceOrder ? 'reversed' : ''}:${referenceOptionsKey(model, colors, options)}`;
      let expected = references.get(key);
      if (!expected) {
        expected = legacyModelDataToMesh(model, colors, options);
        references.set(key, expected);
      }
      const difference = firstDifference(modelDataToMesh(model, colors, options), expected);
      if (difference) return `${label} variant ${index}${colors ? '' : ' unlit'}: ${difference}`;
      // Without render normals (spotanims) everything else is the same, byte for byte.
      const { normals: _normals, ...withoutNormals } = expected;
      const unlit = firstDifference(modelDataToMesh(model, colors, { ...options, normals: false }), withoutNormals);
      if (unlit) return `${label} variant ${index}${colors ? '' : ' unlit'} without normals: ${unlit}`;
      // The spotanim bake's conversion also writes over the arrays of the frame before, stale values
      // and all: the same bytes, in the lent arrays.
      if (options?.renderTexturedAsBlack && !options.resolveTextureLayer && !options.sortedFaceOrder) {
        const lent = modelDataToMesh(model, colors, { ...options, normals: false });
        for (const array of [lent.positions, lent.hslColors, lent.alphas, lent.faceBias]) array.fill(Number.NaN);
        lent.modelFaceIndices.fill(0xffffffff);
        const reused = modelDataToMesh(model, colors, { ...options, normals: false, reuse: lent });
        const reusedDifference = firstDifference(reused, withoutNormals);
        if (reusedDifference) {
          return `${label} variant ${index}${colors ? '' : ' unlit'} reusing arrays: ${reusedDifference}`;
        }
        const kept = (['positions', 'hslColors', 'alphas', 'faceBias', 'modelFaceIndices'] as const).every(
          (name) => reused[name] === lent[name],
        );
        if (!kept) return `${label} variant ${index}${colors ? '' : ' unlit'}: lent arrays not reused`;
      }
    }
  }
  return null;
}

/**
 * The legacy LOC conversion with the one deliberate change since: a model with no face bias of its
 * own carries its priority layers' (`priorityLayerFaceBias`) as one, after `alphas` like a model's own.
 */
function withPriorityLayers(
  mesh: ReturnType<typeof legacyLocModelDataToMesh>,
  model: ModelData,
  litColors: LitColors,
): ReturnType<typeof legacyLocModelDataToMesh> {
  if (model.faceBias) return mesh;
  const layers = priorityLayerFaceBias(model, model.contourVerticesY ?? model.verticesY, litColors.faceColors3);
  if (!layers) return mesh;
  const faceBias = new Float32Array(mesh.alphas.length);
  let corner = 0;
  for (let face = 0; face < model.faceCount; face++) {
    if (litColors.faceColors3[face] === -2) continue;
    faceBias.fill(layers[face] as number, corner, corner + 3);
    corner += 3;
  }
  const { mesh: geometry, hslColors, alphas, ...rest } = mesh;
  return { mesh: geometry, hslColors, alphas, faceBias, ...rest };
}

function locDifference(model: ModelData, litColors: LitColors, label: string): string | null {
  for (const resolver of [undefined, resolveLayer]) {
    const expected = withPriorityLayers(legacyLocModelDataToMesh(model, litColors, resolver), model, litColors);
    const difference = firstDifference(locModelDataToMesh(model, litColors, resolver), expected);
    if (difference) return `${label}${resolver ? ' textured' : ''}: ${difference}`;
    // Without render normals (animated LOC frames) everything else is the same, byte for byte.
    const withoutNormals = { ...expected, mesh: { positions: expected.mesh.positions } };
    const unlit = firstDifference(locModelDataToMesh(model, litColors, resolver, { normals: false }), withoutNormals);
    if (unlit) return `${label}${resolver ? ' textured' : ''} without normals: ${unlit}`;
  }
  return null;
}

function playerDifference(
  model: ModelData,
  litColors: LitColors,
  label: string,
  sortedFaceOrder?: number[],
): string | null {
  const data = { mergedModel: model, litColors, weaponShieldFaceMask: new Uint8Array(0), subModelFaceCounts: [] };
  for (const resolver of [undefined, resolveLayer]) {
    const difference = firstDifference(
      modelDataToPlayerMesh(data, sortedFaceOrder, resolver),
      legacyModelDataToPlayerMesh(data, sortedFaceOrder, resolver),
    );
    if (difference) return `${label}${resolver ? ' textured' : ''}: ${difference}`;
  }
  return null;
}

function triangleModel(faceCount: number): ModelData {
  const model = new ModelData();
  model.verticesCount = 5;
  model.usedVertexCount = 5;
  model.faceCount = faceCount;
  model.verticesX = new Int32Array([0, 128, 0, 128, -77]);
  model.verticesY = new Int32Array([0, -3, -128, -128, 51]);
  model.verticesZ = new Int32Array([0, 0, 128, 64, -9]);
  model.indices1 = new Int32Array(faceCount).map((_, face) => face % 3);
  model.indices2 = new Int32Array(faceCount).map((_, face) => (face % 3) + 1);
  model.indices3 = new Int32Array(faceCount).map((_, face) => (face % 3) + 2);
  model.faceColors = new Uint16Array(faceCount).map((_, face) => 900 + face * 37);
  return model;
}

function litColorsFor(faceCount: number, thirdColour: (face: number) => number): LitColors {
  return {
    faceColors1: new Int32Array(faceCount).map((_, face) => (face << 17) | (100 + face)),
    faceColors2: new Int32Array(faceCount).map((_, face) => 200 + face),
    faceColors3: new Int32Array(faceCount).map((_, face) => thirdColour(face)),
  };
}

/**
 * The real models Sol Heredit, Yama and the Inferno build: their NPCs, their spotanims (static, frame-animated
 * and skeletal poses) and their map locs (static and animated frames), converted from exactly the
 * model and lit colors each loader hands its conversion, captured at `computeLitColors`.
 *
 * They run before the synthetic cases below, whose out-of-range face orders leave both
 * conversions optimized for out-of-bounds reads; run after them, the spotanim case's thousands of
 * conversions took about half as long again.
 */
/**
 * The NPC and spotanim cases compare against a reference computed from the same input, so they run
 * on the pinned cache setup downloads. The map case reads map squares with the golden cache's XTEA
 * keys (`ENCOUNTER_MAP_SQUARES`), so it needs that cache.
 */
const noPinnedCache = skipWithoutRealCache('pinned');
const noGoldenCache = skipWithoutRealCache('golden');

describe('mesh conversion equivalence on the real Sol, Yama and Inferno models', () => {
  const captured: Array<{ model: ModelData; colors: LitColors }> = [];
  function captureLitColors(): void {
    const original = ModelData.prototype.computeLitColors;
    vi.spyOn(ModelData.prototype, 'computeLitColors').mockImplementation(function (this: ModelData, ...args) {
      const colors = original.apply(this, args);
      captured.push({ model: this, colors });
      return colors;
    });
  }
  afterEach(() => {
    vi.restoreAllMocks();
    captured.length = 0;
  });

  it.skipIf(noPinnedCache)(
    'NPC models',
    async () => {
      const loader = await openNpcModelLoader('pinned');
      const npcIds = encounterNpcIds();
      expect(npcIds.size).toBeGreaterThan(10);

      let faces = 0;
      for (const npcId of npcIds) {
        const data = loader.loadNpcModelData(npcId);
        expect(data?.mergedModel, `NPC ${npcId}`).toBeTruthy();
        const model = data!.mergedModel!;
        faces += model.faceCount;
        expect(npcDifference(model, data!.litColors ?? undefined, `NPC ${npcId}`)).toBeNull();
      }
      expect(faces).toBeGreaterThan(10_000);
    },
    120_000,
  );

  it.skipIf(noPinnedCache)(
    'spotanim models: static, frame-animated and every skeletal pose',
    async () => {
      const { loader, animation } = await openSpotAnimModelLoader('pinned');
      const ids = encounterSpotAnimIds();

      captureLitColors();
      // Sequences repeat frames and spotanims share models, so many captures are byte-identical
      // inputs; both conversions are pure functions of the model's state and colors, so each
      // distinct input is checked once.
      const checked = new Set<string>();
      // The poser reuses one model, so each pose is checked before the next overwrites it.
      const skeletalPoses = visitSpotAnimModels(loader, animation, ids, (label) => {
        for (const { model, colors } of captured.splice(0)) {
          const digest = inputDigest(model, colors);
          if (checked.has(digest)) continue;
          checked.add(digest);
          expect(npcDifference(model, colors, label)).toBeNull();
        }
      });
      expect(checked.size).toBeGreaterThan(ids.size);
      expect(skeletalPoses).toBeGreaterThan(0);
    },
    300_000,
  );

  it.skipIf(noGoldenCache)(
    'map loc models, static and animated',
    async () => {
      const { loader, maps } = await openLocModelLoader();
      expect(ENCOUNTER_KINDS.map((kind) => getEncounterRenderConfig(kind)?.terrainMapSquare)).toEqual(
        ENCOUNTER_MAP_SQUARES.map(({ x, y }) => ({ x, y })),
      );

      const placements = new Map<string, { id: number; type: LocModelType; rotation: number }>();
      for (const square of ENCOUNTER_MAP_SQUARES) {
        const placed = await maps.loadLocations(square.x, square.y, square.key);
        expect(placed?.locations.length, `map ${square.x}_${square.y}`).toBeGreaterThan(0);
        for (const { id, type, rotation } of placed!.locations) {
          placements.set(`${id}:${type}:${rotation}`, { id, type: type as LocModelType, rotation });
        }
      }

      captureLitColors();
      let checked = 0;
      let animatedFrames = 0;
      for (const { id, type, rotation } of placements.values()) {
        loader.loadLocMesh(id, type, rotation, 0, 0, 0);
        const seqId = loader.loadLocType(id)?.seqId ?? -1;
        if (seqId !== -1) {
          const before = captured.length;
          loader.loadAnimatedLocMeshFrames(id, type, rotation, seqId);
          animatedFrames += captured.length - before;
        }
        for (const { model, colors } of captured.splice(0)) {
          expect(locDifference(model, colors, `loc ${id} type ${type} rotation ${rotation}`)).toBeNull();
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(500);
      expect(animatedFrames).toBeGreaterThan(0);
    },
    300_000,
  );
});

describe('mesh conversion equivalence with the pre-allocation implementations', () => {
  it.each([
    ['zero faces', 0, () => 5],
    ['all hidden (textured, -2)', 6, () => -2],
    [
      'flat-shaded (-1) and hidden faces mixed',
      9,
      (face: number) => (face % 3 === 0 ? -1 : face % 3 === 1 ? -2 : 70_000),
    ],
  ])('matches on synthetic models: %s', (_label, faceCount, thirdColour) => {
    const lit = litColorsFor(faceCount, thirdColour);
    expect(npcDifference(triangleModel(faceCount), lit, 'npc')).toBeNull();
    expect(locDifference(triangleModel(faceCount), lit, 'loc')).toBeNull();
    expect(playerDifference(triangleModel(faceCount), lit, 'player')).toBeNull();
  });

  it('matches on alpha edge values, priorities, face bias and contoured Y', () => {
    const faceCount = 8;
    const model = triangleModel(faceCount);
    model.faceAlphas = new Int8Array([0, 1, -1, 127, -128, -2, 64, 0]);
    model.faceRenderPriorities = new Int8Array([0, 11, 3, 10, 0, 5, 1, 2]);
    model.faceBias = new Int8Array([-1, 0, -2, 127, -128, 5, -1, 1]);
    model.contourVerticesY = new Int32Array([-16, -8, -144, -136, 40]);
    const lit = litColorsFor(faceCount, (face) => (face === 3 ? -2 : face === 5 ? -1 : 300 + face));
    expect(npcDifference(model, lit, 'npc')).toBeNull();
    expect(locDifference(model, lit, 'loc')).toBeNull();
    expect(playerDifference(model, lit, 'player')).toBeNull();
    // Without a face bias of its own, the stacked triangles (faces 0, 3 and 6) carry priority layers.
    model.faceBias = undefined;
    expect(locDifference(model, lit, 'loc priority layers')).toBeNull();
    expect(Array.from(locModelDataToMesh(model, lit).faceBias ?? [])).toContain(PRIORITY_LAYER_FACE_BIAS);

    const transparentOnlyOnHidden = triangleModel(2);
    transparentOnlyOnHidden.faceAlphas = new Int8Array([0, 100]);
    const hiddenTransparent = litColorsFor(2, (face) => (face === 1 ? -2 : 7));
    expect(locDifference(transparentOnlyOnHidden, hiddenTransparent, 'loc hidden alpha')).toBeNull();
    expect(locModelDataToMesh(transparentOnlyOnHidden, hiddenTransparent).hasTransparency).toBe(false);
  });

  it('matches on textured faces, degenerate texture triangles and missing normals', () => {
    const faceCount = 6;
    const model = triangleModel(faceCount);
    model.faceTextures = new Int16Array([-1, 10, 11, 12, 26, 40]);
    // Face 2 uses the collapsed (-1) mapping, 3 a real texture triangle, 4 a degenerate one, 5 is out of range.
    model.textureCoords = new Int8Array([-1, 0, -1, 0, 1, 9]);
    model.textureMappingP = new Int16Array([0, 0]);
    model.textureMappingM = new Int16Array([1, 1]);
    model.textureMappingN = new Int16Array([2, 1]);
    const lit = litColorsFor(faceCount, (face) => (face === 1 ? -2 : 500 + face));
    expect(npcDifference(model, lit, 'npc')).toBeNull();
    expect(locDifference(model, lit, 'loc')).toBeNull();
    expect(playerDifference(model, lit, 'player')).toBeNull();

    // A model whose normals array is shorter than its vertices writes the +Y fallback.
    const sparse = triangleModel(3);
    sparse.calculateVertexNormals();
    sparse.normals = sparse.normals?.slice(0, 2 * VERTEX_NORMAL_STRIDE);
    expect(
      npcDifference(
        sparse,
        litColorsFor(3, () => 9),
        'npc sparse normals',
      ),
    ).toBeNull();
    expect(
      locDifference(
        sparse,
        litColorsFor(3, () => 9),
        'loc sparse normals',
      ),
    ).toBeNull();
    expect(
      playerDifference(
        sparse,
        litColorsFor(3, () => 9),
        'player sparse normals',
      ),
    ).toBeNull();
  });

  it('matches out-of-range face orders, which read undefined colors and vertices', () => {
    const model = triangleModel(3);
    const lit = litColorsFor(3, () => 4);
    for (const colors of [lit, undefined]) {
      const options = { sortedFaceOrder: [2, 7, 0, 0, -1] };
      expect(
        firstDifference(modelDataToMesh(model, colors, options), legacyModelDataToMesh(model, colors, options)),
      ).toBeNull();
    }
    expect(playerDifference(model, lit, 'player', [2, 7, 0, 0, -1])).toBeNull();
  });
});
