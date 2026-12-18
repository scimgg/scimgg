import { beforeAll, describe, expect, it } from 'vitest';
import { locModelDataToMesh } from '../../../rs/config/loctype/LocModelLoader';
import { ArchiveLocTypeLoader } from '../../../rs/config/loctype/LocTypeLoader';
import { ModelData } from '../../../rs/model/ModelData';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { finalizeStaticLocModels } from '../../environment/staticLocFinalizer';
import { PRIORITY_LAYER_FACE_BIAS, priorityLayerFaceBias, sceneryFaceBias } from '../priorityLayerBias';

/**
 * Faces on the floor plane y = 0, drawn from above (`(b - a) × (c - a)` points to -Y), and a wall.
 * 0: the base triangle. 1: a decal inside it. 2: a decal over the decal. 3: shares only the base's
 * edge 1–2. 4: a wall face, not coplanar with any of them.
 */
function layeredModel(priorities: readonly number[]): ModelData {
  const model = new ModelData();
  model.verticesCount = 9;
  model.usedVertexCount = 9;
  model.verticesX = new Int32Array([0, 128, 0, 32, 96, 32, 128, 0, 0]);
  model.verticesY = new Int32Array([0, 0, 0, 0, 0, 0, 0, -128, 0]);
  model.verticesZ = new Int32Array([0, 0, 128, 16, 16, 64, 128, 0, 0]);
  model.indices1 = new Int32Array([0, 3, 3, 1, 0]);
  model.indices2 = new Int32Array([1, 4, 4, 6, 8]);
  model.indices3 = new Int32Array([2, 5, 5, 2, 7]);
  model.faceCount = 5;
  model.faceRenderPriorities = new Int8Array(priorities);
  return model;
}

function bias(model: ModelData, faceColors3 = new Int32Array(model.faceCount)): number[] | null {
  const layers = priorityLayerFaceBias(model, model.verticesY, faceColors3);
  return layers && Array.from(layers);
}

describe('priorityLayerFaceBias', () => {
  it('biases each coplanar higher-priority layer one step above the layer it covers', () => {
    const step = PRIORITY_LAYER_FACE_BIAS;
    // Face 3 only touches the base along an edge: it covers nothing.
    expect(bias(layeredModel([1, 3, 4, 5, 9]))).toEqual([0, step, 2 * step, 0, 0]);
  });

  it('leaves a model alone when its overlapping faces share a priority or it has none', () => {
    expect(bias(layeredModel([2, 2, 2, 5, 9]))).toBeNull();
    const unprioritized = layeredModel([0, 0, 0, 0, 0]);
    unprioritized.faceRenderPriorities = undefined as unknown as Int8Array;
    expect(bias(unprioritized)).toBeNull();
  });

  it('does not bias over a face that is never drawn', () => {
    expect(bias(layeredModel([1, 3, 3, 5, 9]), new Int32Array([-2, 0, 0, 0, 0]))).toBeNull();
  });

  it('ignores a face lying back to back with a lower one: back-face culling keeps them apart', () => {
    const model = layeredModel([1, 3, 3, 5, 9]);
    // Face 1 wound the other way, drawn from below; face 2 still lies on top of the base.
    model.indices2 = new Int32Array([1, 5, 4, 6, 8]);
    model.indices3 = new Int32Array([2, 4, 5, 2, 7]);
    expect(bias(model)).toEqual([0, 0, PRIORITY_LAYER_FACE_BIAS, 0, 0]);
  });

  it('finds the same layers wherever the model lies, negative coordinates included', () => {
    const model = layeredModel([1, 3, 4, 5, 9]);
    model.verticesX = model.verticesX.map((x) => x - 5000);
    model.verticesY = model.verticesY.map((y) => y - 300);
    model.verticesZ = model.verticesZ.map((z) => z - 7000);
    expect(bias(model)).toEqual([0, 1, 2, 0, 0].map((layer) => layer * PRIORITY_LAYER_FACE_BIAS));
  });

  it('builds planes from the heights it is given, not the model’s own', () => {
    const model = layeredModel([1, 3, 4, 5, 9]);
    // Contoured heights that lift the decals off the base's plane: they now only lie on each other.
    const contoured = model.verticesY.map((y, vertex) => (vertex >= 3 && vertex <= 5 ? y - 8 : y));
    const layers = priorityLayerFaceBias(model, contoured, new Int32Array(model.faceCount));
    expect(layers && Array.from(layers)).toEqual([0, 0, PRIORITY_LAYER_FACE_BIAS, 0, 0]);
  });

  it('skips degenerate faces', () => {
    const model = layeredModel([1, 3, 4, 5, 9]);
    // The base collapses to a line: nothing lies under the decals but each other.
    model.indices3 = new Int32Array([1, 5, 5, 2, 7]);
    expect(bias(model)).toEqual([0, 0, PRIORITY_LAYER_FACE_BIAS, 0, 0]);
  });

  it('keeps many nearby planes apart and carries no state between models', () => {
    // A base and a decal on each of 300 floors one unit apart, all overlapping when seen from above.
    const floors = 300;
    const stacked = new ModelData();
    stacked.verticesX = new Int32Array(floors * 6);
    stacked.verticesY = new Int32Array(floors * 6);
    stacked.verticesZ = new Int32Array(floors * 6);
    stacked.indices1 = new Int32Array(floors * 2);
    stacked.indices2 = new Int32Array(floors * 2);
    stacked.indices3 = new Int32Array(floors * 2);
    stacked.faceRenderPriorities = new Int8Array(floors * 2);
    stacked.faceCount = floors * 2;
    for (let floor = 0; floor < floors; floor++) {
      for (const [face, size] of [
        [floor * 2, 128],
        [floor * 2 + 1, 64],
      ] as const) {
        stacked.verticesX.set([0, size, 0], face * 3);
        stacked.verticesY.fill(-floor, face * 3, face * 3 + 3);
        stacked.verticesZ.set([0, 0, size], face * 3);
        stacked.indices1[face] = face * 3;
        stacked.indices2[face] = face * 3 + 1;
        stacked.indices3[face] = face * 3 + 2;
        stacked.faceRenderPriorities[face] = face % 2 === 0 ? floor % 7 : (floor % 7) + 1;
      }
    }
    const expected = Array.from({ length: floors * 2 }, (_, face) => (face % 2) * PRIORITY_LAYER_FACE_BIAS);

    const first = bias(stacked);
    expect(first).toEqual(expected);
    expect(bias(layeredModel([1, 3, 4, 5, 9]))).toEqual(
      [0, 1, 2, 0, 0].map((layer) => layer * PRIORITY_LAYER_FACE_BIAS),
    );
    const again = priorityLayerFaceBias(stacked, stacked.verticesY, new Int32Array(stacked.faceCount));
    expect(again && Array.from(again)).toEqual(expected);
    // Each result is the caller's own.
    again?.fill(9);
    expect(bias(stacked)).toEqual(expected);
  });

  it('prefers a model’s own face bias, with -1 meaning none', () => {
    const model = layeredModel([1, 3, 4, 5, 9]);
    model.faceBias = new Int8Array([-1, 0, 7, -2, 3]);
    expect(Array.from(sceneryFaceBias(model, model.verticesY, new Int32Array(5)) ?? [])).toEqual([0, 0, 7, 254, 3]);
  });
});

describe.skipIf(skipWithoutRealCache('pinned'))('priority layers of real scenery (pinned cache 2772)', () => {
  let modelOf: (locId: number) => ModelData;
  beforeAll(async () => {
    const { cache, info } = await openRealCache([2, 7], 'pinned');
    const locTypes = new ArchiveLocTypeLoader(info, cache.getIndex(2).getArchive(6));
    const models = new IndexModelLoader(cache.getIndex(7));
    modelOf = (locId) => {
      const modelId = locTypes.load(locId)?.models?.[0]?.[0];
      const model = modelId === undefined ? undefined : models.getModel(modelId);
      if (!model) throw new Error(`No model for LOC ${locId}`);
      return model;
    };
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const layersOf = (model: ModelData) => {
    const lit = model.computeLitColors(64, 768, -50, -10, -50);
    return { lit, layers: priorityLayerFaceBias(model, model.verticesY, lit.faceColors3) };
  };

  it('resolves the dark band at the top of Duke’s pillars (LOC 47513) on its own faces', () => {
    const { layers } = layersOf(modelOf(47513));
    // The band's priority-4 faces over the cap's priority-3 sides, not the flat top (face 1746).
    expect(Array.from(layers ?? []).filter((layer) => layer > 0)).toEqual(
      new Array(228).fill(PRIORITY_LAYER_FACE_BIAS),
    );
    expect([1736, 1739, 1744, 1746].map((face) => layers?.[face])).toEqual(
      [1, 1, 1, 0].map((layer) => layer * PRIORITY_LAYER_FACE_BIAS),
    );
  });

  it.each([
    [52156, 'a Colosseum wall'],
    [52733, 'the Statue of Dizana'],
  ])('leaves LOC %i (%s), whose layers only lie back to back, unbiased', (locId) => {
    expect(layersOf(modelOf(locId)).layers).toBeNull();
  });

  it('keeps faces 734 and 735 of LOC 52156 joined along their shared edge in both scenery paths', () => {
    const model = modelOf(52156);
    const { lit } = layersOf(model);
    const shared = [model.indices1[734], model.indices2[734], model.indices3[734]].filter((vertex) =>
      [model.indices1[735], model.indices2[735], model.indices3[735]].includes(vertex as number),
    );
    expect(shared).toHaveLength(2);
    expect(shared.map((vertex) => model.verticesY[vertex as number])).toContain(-108);

    const corners = (positions: Float32Array, face: number) => {
      let corner = 0;
      for (let earlier = 0; earlier < face; earlier++) if (lit.faceColors3[earlier] !== -2) corner += 3;
      return [0, 1, 2].map((offset) => Array.from(positions.slice((corner + offset) * 3, (corner + offset) * 3 + 3)));
    };
    const joined = (positions: Float32Array) => {
      const first = corners(positions, 734).map((point) => point.join());
      return corners(positions, 735).filter((point) => first.includes(point.join())).length;
    };
    const mesh = locModelDataToMesh(model, lit);
    expect(joined(mesh.mesh.positions)).toBe(2);
    // Every corner is still the model's own vertex.
    for (const face of [734, 735]) {
      const vertices = [model.indices1[face], model.indices2[face], model.indices3[face]] as number[];
      expect(corners(mesh.mesh.positions, face)).toEqual(
        vertices.map((vertex) => [model.verticesX[vertex], model.verticesY[vertex], model.verticesZ[vertex]]),
      );
    }

    const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const merged = finalizeStaticLocModels([{ model, modelMatrix: identity, ambient: 64, contrast: 768 }]);
    const mergedPositions = new Set<string>();
    for (const part of merged) {
      for (let index = 0; index < part.positions.length; index += 3) {
        mergedPositions.add(Array.from(part.positions.slice(index, index + 3)).join());
      }
    }
    for (const vertex of shared as number[]) {
      expect(
        mergedPositions.has([model.verticesX[vertex], model.verticesY[vertex], model.verticesZ[vertex]].join()),
      ).toBe(true);
    }
  });
});
