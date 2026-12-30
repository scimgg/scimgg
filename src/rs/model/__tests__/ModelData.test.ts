import { mat4, vec3 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import { COSINE, SINE } from '../../MathConstants';
import { ModelData } from '../ModelData';
import { SeqBase } from '../seq/SeqBase';
import { SeqFrame } from '../seq/SeqFrame';
import { SeqTransformType } from '../seq/SeqTransformType';
import type { SkeletalSeq } from '../skeletal/SkeletalSeq';

/** Seeded mulberry32, so the generated cases are the same every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('ModelData.decode, format 3', () => {
  /**
   * One textured triangle in the format-3 layout (RuneLite ModelLoader.decodeType3): body blocks,
   * then the trailer (a flag byte, then a byte saying whether per-face depth offsets follow, then
   * one per face), then the 26-byte header ending 0xff 0xfd.
   */
  function texturedTriangle(faceOffsets: number[] | null): Int8Array {
    const body = [
      [0], // texture render type: simple
      [0, 1, 2], // vertex flags: origin, +x, +y
      [1], // face strip type: three explicit indices
      [64, 65, 65], // face indices 0, 1, 2 (smart deltas)
      [0, 1], // face texture 0 (stored +1)
      [0], // texture coord: none
      [0x12, 0x34], // face color
      [74], // vertex x delta 10
      [74], // vertex y delta 10
      [0, 0, 0, 1, 0, 2], // simple texture mapping
      [0], // trailer flag: no extra block
      faceOffsets ? [1, ...faceOffsets] : [0],
    ].flat();
    // vc, fc, tc, renderTypes, priority, alphas, faceSkins, textures, vertexSkins, maya,
    // x, y, z, face-index bytes, texture-coord bytes, vertex-skin bytes, then the 0xff 0xfd marker.
    const header = [0, 3, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 3, 0, 1, 0, 0, 0xff, 0xfd];
    return Int8Array.from([...body, ...header]);
  }

  it.each([
    ['with', [5]],
    ['without', null],
  ])('decodes a textured model %s trailing depth offsets, which it leaves unread', (_, offsets) => {
    const model = ModelData.decode(texturedTriangle(offsets));
    expect(Array.from(model.verticesX)).toEqual([0, 10, 10]);
    expect(Array.from(model.verticesY)).toEqual([0, 0, 10]);
    expect([model.indices1[0], model.indices2[0], model.indices3[0]]).toEqual([0, 1, 2]);
    expect(model.faceTextures?.[0]).toBe(0);
    expect(model.faceColors[0]).toBe(0x1234);
    // The trailer is not a per-textured-face bias: reading it as one overran short models.
    expect(model.faceBias).toBeUndefined();
  });
});

describe('ModelData.merge', () => {
  /** A part whose coordinates repeat within and between parts, some corners never meeting another. */
  function part(next: () => number, vertices: number, faces: number, spread: number): ModelData {
    const model = new ModelData();
    const coordinates = () =>
      Int32Array.from({ length: vertices }, () => Math.floor(next() * (2 * spread + 1)) - spread);
    const corners = () => Int32Array.from({ length: faces }, () => Math.floor(next() * vertices));
    model.verticesCount = model.usedVertexCount = vertices;
    model.verticesX = coordinates();
    model.verticesY = coordinates();
    model.verticesZ = coordinates();
    model.vertexSkins = Int32Array.from({ length: vertices }, (_, vertex) => vertex);
    model.faceCount = faces;
    model.indices1 = corners();
    model.indices2 = corners();
    model.indices3 = corners();
    model.faceColors = new Uint16Array(faces);
    model.textureFaceCount = 1;
    model.textureRenderTypes = new Int8Array(1);
    model.textureMappingP = Int16Array.of(0);
    model.textureMappingM = Int16Array.of(vertices - 1);
    model.textureMappingN = Int16Array.of(vertices >> 1);
    return model;
  }

  /** The merged vertices and corners as a scan of every merged vertex numbers them, first match first. */
  function scannedMerge(parts: readonly ModelData[]) {
    const vertices: number[][] = [];
    const corners: number[] = [];
    const copy = (model: ModelData, index: number) => {
      const [x, y, z] = [model.verticesX[index], model.verticesY[index], model.verticesZ[index]];
      let merged = vertices.findIndex((vertex) => vertex[0] === x && vertex[1] === y && vertex[2] === z);
      if (merged === -1) merged = vertices.push([x, y, z, model.vertexSkins?.[index] ?? -1]) - 1;
      corners.push(merged);
    };
    for (const model of parts) {
      for (let face = 0; face < model.faceCount; face++) {
        for (const indices of [model.indices1, model.indices2, model.indices3]) copy(model, indices[face]);
      }
      for (const mapping of [model.textureMappingP, model.textureMappingM, model.textureMappingN]) {
        copy(model, mapping[0]);
      }
    }
    return { vertices, corners };
  }

  it.each([
    ['mostly shared positions', 2],
    ['some shared positions', 12],
    ['almost no shared positions', 4000],
  ])('numbers vertices as a full scan would, with %s', (_, spread) => {
    const next = random(spread);
    const parts = [part(next, 90, 160, spread), part(next, 1, 3, spread), part(next, 240, 400, spread)];
    const expected = scannedMerge(parts);

    const merged = ModelData.merge(parts, parts.length);

    expect(merged.usedVertexCount).toBe(expected.vertices.length);
    expect(
      expected.vertices.map((_vertex, v) => [
        merged.verticesX[v],
        merged.verticesY[v],
        merged.verticesZ[v],
        merged.vertexSkins?.[v],
      ]),
    ).toEqual(expected.vertices);
    const corners: number[] = [];
    let face = 0;
    parts.forEach((model, index) => {
      for (const end = face + model.faceCount; face < end; face++) {
        corners.push(merged.indices1[face], merged.indices2[face], merged.indices3[face]);
      }
      corners.push(merged.textureMappingP[index], merged.textureMappingM[index], merged.textureMappingN[index]);
    });
    expect(corners).toEqual(expected.corners);
  });

  // Expected values from the scan this replaced, which read past the arrays as undefined.
  it.each([
    [[0, 7, 7], [0, 1, 1], 2],
    [[0, -1, -1], [0, 1, 1], 2],
    [[7, 0, 7], [0, 1, 1], 2],
    [[7, 7, 0], [0, 1, 2], 3],
  ])('numbers corners %j of a one-vertex part, some naming no vertex, as a full scan would', (corners, merged, count) => {
    const model = part(random(1), 1, 1, 9);
    model.textureFaceCount = 0;
    [model.indices1, model.indices2, model.indices3] = corners.map((corner) => Int32Array.of(corner));

    const result = ModelData.merge([model], 1);

    expect([result.indices1[0], result.indices2[0], result.indices3[0]]).toEqual(merged);
    expect(result.usedVertexCount).toBe(count);
  });
});

describe('ModelData.animateInterleaved', () => {
  it('applies an implicit origin reset even when its transform is masked out', () => {
    const model = new ModelData();
    model.verticesCount = 2;
    model.usedVertexCount = 2;
    model.verticesX = new Int32Array([10, 20]);
    model.verticesY = new Int32Array([0, 0]);
    model.verticesZ = new Int32Array([0, 0]);
    model.vertexLabels = [new Int32Array([0]), new Int32Array([1])];
    const base = new SeqBase(
      1,
      3,
      [SeqTransformType.ORIGIN, SeqTransformType.TRANSLATE, SeqTransformType.ROTATE],
      [true, true, true],
      new Uint16Array([0, 0, 0]),
      [[0], [0], [1]],
    );
    const primary = new SeqFrame(1, base, 2, [1, 2], [0, 0], [0, 0], [0, 64], [0, -1], false);
    const secondary = new SeqFrame(1, base, 0, [], [], [], [], [], false);

    model.animateInterleaved(primary, secondary, [1, 9999999]);

    expect([...model.verticesX]).toEqual([10, 10]);
    expect([...model.verticesY]).toEqual([0, -10]);
  });
});

describe('ModelData.computeLitColors', () => {
  /**
   * Preset normals so each term's dot product and denominator are exact. With light (0, 0, 2) and
   * contrast 256, lightIntensity is 2: smooth vertices divide by 2 * magnitude, flat faces by 3.
   */
  function litModel() {
    const model = new ModelData();
    model.faceCount = 4;
    model.indices1 = new Int32Array([0, 0, 0, 0]);
    model.indices2 = new Int32Array([1, 0, 1, 0]);
    model.indices3 = new Int32Array([2, 0, 2, 0]);
    model.faceColors = new Uint16Array([9176, 9176, 0, 0]);
    model.faceRenderTypes = new Int8Array([0, 1, 0, 1]);
    model.faceTextures = new Int16Array([-1, -1, 5, 5]);
    // x, y, z and the summed count per vertex.
    model.normals = Int32Array.from([
      ...[0, 0, -390, 430], // -780 / 860 = -0.91: contributes 0
      ...[0, 0, 1000, 430], // 2000 / 860 = +2.33: contributes 2
      ...[0, 0, -650, 430], // -1300 / 860 = -1.51: contributes -1
    ]);
    model.faceNormals = Int16Array.from([...[0, 0, 0], ...[0, 0, -1], ...[0, 0, 0], ...[0, 0, -1]]);
    return model.computeLitColors(64, 256, 0, 0, 2);
  }

  const packed = (brightness: number) => (brightness << 17) | ModelData.adjustLightness(9176, brightness);

  it('truncates the directional term toward zero before adding ambient on smooth untextured faces', () => {
    const { faceColors1, faceColors2, faceColors3 } = litModel();
    expect(packed(64)).toBe((64 << 17) | 9132);
    expect([faceColors1[0], faceColors2[0], faceColors3[0]]).toEqual([packed(64), packed(66), packed(63)]);
  });

  it('truncates the flat untextured face term before adding ambient', () => {
    const { faceColors1, faceColors3 } = litModel();
    // -2 / 3 contributes 0, not -1.
    expect([faceColors1[1], faceColors3[1]]).toEqual([packed(64), -1]);
  });

  it('uses the same truncation for textured smooth and flat faces', () => {
    const { faceColors1, faceColors2, faceColors3 } = litModel();
    expect([faceColors1[2], faceColors2[2], faceColors3[2]]).toEqual([64, 66, 63]);
    expect([faceColors1[3], faceColors3[3]]).toEqual([64, -1]);
  });
});

describe('ModelData.mirror', () => {
  it('negates model-space Z and reverses every face winding', () => {
    const model = new ModelData();
    model.verticesCount = 4;
    model.faceCount = 2;
    model.verticesX = new Int32Array([11, 22, 33, 44]);
    model.verticesY = new Int32Array([1, 2, 3, 4]);
    model.verticesZ = new Int32Array([-5, 0, 7, 13]);
    model.indices1 = new Int32Array([0, 1]);
    model.indices2 = new Int32Array([1, 2]);
    model.indices3 = new Int32Array([2, 3]);

    model.mirror();

    expect(Array.from(model.verticesX)).toEqual([11, 22, 33, 44]);
    expect(Array.from(model.verticesZ)).toEqual([5, 0, -7, -13]);
    expect(Array.from(model.indices1)).toEqual([2, 3]);
    expect(Array.from(model.indices2)).toEqual([1, 2]);
    expect(Array.from(model.indices3)).toEqual([0, 1]);
  });
});

/**
 * Reference `ModelData.applyTransform` written with for-of loops instead of indexed ones, with
 * the static animation origin passed in as `origin`.
 */
function referenceApplyTransform(
  model: ModelData,
  origin: { x: number; y: number; z: number },
  type: SeqTransformType,
  labels: number[],
  tx: number,
  ty: number,
  tz: number,
): void {
  if (!model.vertexLabels) {
    return;
  }

  switch (type) {
    case SeqTransformType.ORIGIN: {
      origin.x = 0;
      origin.y = 0;
      origin.z = 0;
      let groupVertexCount = 0;

      for (const label of labels) {
        if (label < model.vertexLabels.length) {
          for (const v of model.vertexLabels[label]) {
            origin.x += model.verticesX[v];
            origin.y += model.verticesY[v];
            origin.z += model.verticesZ[v];
            groupVertexCount++;
          }
        }
      }

      if (groupVertexCount > 0) {
        origin.x = tx + ((origin.x / groupVertexCount) | 0);
        origin.y = ty + ((origin.y / groupVertexCount) | 0);
        origin.z = tz + ((origin.z / groupVertexCount) | 0);
      } else {
        origin.x = tx;
        origin.y = ty;
        origin.z = tz;
      }
      break;
    }
    case SeqTransformType.TRANSLATE: {
      for (const label of labels) {
        if (label < model.vertexLabels.length) {
          for (const v of model.vertexLabels[label]) {
            model.verticesX[v] += tx;
            model.verticesY[v] += ty;
            model.verticesZ[v] += tz;
          }
        }
      }
      break;
    }
    case SeqTransformType.ROTATE: {
      for (const label of labels) {
        if (label < model.vertexLabels.length) {
          for (const v of model.vertexLabels[label]) {
            model.verticesX[v] -= origin.x;
            model.verticesY[v] -= origin.y;
            model.verticesZ[v] -= origin.z;

            const angleX = (tx & 0xff) * 8;
            const angleY = (ty & 0xff) * 8;
            const angleZ = (tz & 0xff) * 8;

            if (angleZ !== 0) {
              const sin = SINE[angleZ];
              const cos = COSINE[angleZ];
              const temp = (sin * model.verticesY[v] + cos * model.verticesX[v]) >> 16;
              model.verticesY[v] = (cos * model.verticesY[v] - sin * model.verticesX[v]) >> 16;
              model.verticesX[v] = temp;
            }

            if (angleX !== 0) {
              const sin = SINE[angleX];
              const cos = COSINE[angleX];
              const temp = (cos * model.verticesY[v] - sin * model.verticesZ[v]) >> 16;
              model.verticesZ[v] = (sin * model.verticesY[v] + cos * model.verticesZ[v]) >> 16;
              model.verticesY[v] = temp;
            }

            if (angleY !== 0) {
              const sin = SINE[angleY];
              const cos = COSINE[angleY];
              const temp = (sin * model.verticesZ[v] + cos * model.verticesX[v]) >> 16;
              model.verticesZ[v] = (cos * model.verticesZ[v] - sin * model.verticesX[v]) >> 16;
              model.verticesX[v] = temp;
            }

            model.verticesX[v] += origin.x;
            model.verticesY[v] += origin.y;
            model.verticesZ[v] += origin.z;
          }
        }
      }
      break;
    }
    case SeqTransformType.SCALE: {
      for (const label of labels) {
        if (label < model.vertexLabels.length) {
          for (const v of model.vertexLabels[label]) {
            model.verticesX[v] -= origin.x;
            model.verticesY[v] -= origin.y;
            model.verticesZ[v] -= origin.z;

            model.verticesX[v] = ((tx * model.verticesX[v]) / 128) | 0;
            model.verticesY[v] = ((ty * model.verticesY[v]) / 128) | 0;
            model.verticesZ[v] = ((tz * model.verticesZ[v]) / 128) | 0;

            model.verticesX[v] += origin.x;
            model.verticesY[v] += origin.y;
            model.verticesZ[v] += origin.z;
          }
        }
      }
      break;
    }
    case SeqTransformType.ALPHA: {
      if (model.faceLabels && model.faceAlphas) {
        for (const label of labels) {
          if (label < model.faceLabels.length) {
            for (const f of model.faceLabels[label]) {
              const currentAlpha = model.faceAlphas[f];
              if (ModelData['isFaceAlphaShadingSentinel'](currentAlpha)) {
                continue;
              }
              const newAlpha = ModelData['clampAnimatedFaceAlpha']((currentAlpha & 0xff) + tx * 8);
              model.faceAlphas[f] = newAlpha;
            }
          }
        }
      }
      break;
    }
  }
}

describe('ModelData.applyTransform', () => {
  function randomModel(next: () => number): ModelData {
    const model = new ModelData();
    const vertexCount = 20 + Math.floor(next() * 200);
    const faceCount = 10 + Math.floor(next() * 100);
    model.verticesCount = vertexCount;
    model.usedVertexCount = vertexCount;
    model.verticesX = Int32Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 4000));
    model.verticesY = Int32Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 4000));
    model.verticesZ = Int32Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 4000));
    model.faceCount = faceCount;
    // Includes both shading sentinels, which alpha transforms must leave alone.
    model.faceAlphas = Int8Array.from({ length: faceCount }, () => Math.floor(next() * 256) - 128);
    model.vertexSkins = Int32Array.from({ length: vertexCount }, () => Math.floor(next() * 12) - 1);
    model.faceSkins = Int32Array.from({ length: faceCount }, () => Math.floor(next() * 8) - 1);
    model.computeAnimationTables();
    return model;
  }

  function clone(model: ModelData): ModelData {
    const copy = new ModelData();
    Object.assign(copy, model);
    copy.verticesX = model.verticesX.slice();
    copy.verticesY = model.verticesY.slice();
    copy.verticesZ = model.verticesZ.slice();
    copy.faceAlphas = model.faceAlphas.slice();
    return copy;
  }

  const types = [
    SeqTransformType.ORIGIN,
    SeqTransformType.TRANSLATE,
    SeqTransformType.ROTATE,
    SeqTransformType.SCALE,
    SeqTransformType.ALPHA,
    SeqTransformType.TYPE_6,
  ];

  it('poses several models in turn exactly as the for-of implementation did', () => {
    const next = random(7);
    const models = [randomModel(next), randomModel(next), randomModel(next)];
    const live = models.map(clone);
    const origin = { x: 0, y: 0, z: 0 };
    ModelData['resetAnimateOrigin']();

    // One shared origin across models, as frames of different models posed in the same frame share it.
    for (let step = 0; step < 600; step++) {
      const index = Math.floor(next() * models.length);
      const type = types[Math.floor(next() * types.length)];
      // Labels past the model's skin count are skipped; both implementations must agree on that.
      const labels = Array.from({ length: 1 + Math.floor(next() * 4) }, () => Math.floor(next() * 14));
      const tx = Math.floor(next() * 512) - 256;
      const ty = Math.floor(next() * 512) - 256;
      const tz = Math.floor(next() * 512) - 256;

      referenceApplyTransform(models[index], origin, type, labels, tx, ty, tz);
      live[index]['applyTransform'](type, labels, tx, ty, tz);

      expect([ModelData['animateOriginX'], ModelData['animateOriginY'], ModelData['animateOriginZ']]).toEqual([
        origin.x,
        origin.y,
        origin.z,
      ]);
      expect(live[index].verticesX).toEqual(models[index].verticesX);
      expect(live[index].verticesY).toEqual(models[index].verticesY);
      expect(live[index].verticesZ).toEqual(models[index].verticesZ);
      expect(live[index].faceAlphas).toEqual(models[index].faceAlphas);
    }
  });
});

describe('ModelData.animateSkeletal skinning', () => {
  type Bone = { getFinalMatrix(poseId: number): Float32Array } | undefined;
  type Matrix = Float32Array | Float64Array;
  type Vertices = [Int32Array, Int32Array, Int32Array];

  interface SkinCase {
    readonly x: number[];
    readonly y: number[];
    readonly z: number[];
    /** Undefined or empty leaves the vertex alone. */
    readonly groups: (number[] | undefined)[];
    readonly scales: (number[] | undefined)[];
  }

  function modelOf(skin: SkinCase): ModelData {
    const model = new ModelData();
    model.verticesCount = skin.x.length;
    model.usedVertexCount = skin.x.length;
    model.verticesX = Int32Array.from(skin.x);
    model.verticesY = Int32Array.from(skin.y);
    model.verticesZ = Int32Array.from(skin.z);
    model.animMayaGroups = skin.groups.map((group) => (group ? Int32Array.from(group) : undefined)) as Int32Array[];
    model.animMayaScales = skin.scales.map((scales) => (scales ? Int32Array.from(scales) : undefined)) as Int32Array[];
    return model;
  }

  /** `SkeletalBase.getBone`: undefined past the bone count, and whatever the slot holds below it. */
  function seqOf(bones: readonly Bone[], poseId: number): SkeletalSeq {
    const skeletalBase = {
      updateAnimMatrices() {},
      getBone: (id: number) => (id < bones.length ? bones[id] : undefined),
    };
    return { skeletalBase, poseId, hasAlphaTransform: false } as unknown as SkeletalSeq;
  }

  function skin(skinCase: SkinCase, bones: readonly Bone[], poseId = 0): Vertices {
    const model = modelOf(skinCase);
    model.animateSkeletal(seqOf(bones, poseId), 0);
    return [model.verticesX, model.verticesY, model.verticesZ];
  }

  /**
   * The skinning this replaced, verbatim: gl-matrix `fromScaling`, `mul` and `add`, then the same
   * truncating transform. `productArray` and `sumArray` default to the Float32 matrices it used; a
   * Float64Array drops that rounding, to show the cases below depend on it.
   */
  function referenceSkin(
    skinCase: SkinCase,
    bones: readonly Bone[],
    poseId = 0,
    productArray: new (length: number) => Matrix = Float32Array,
    sumArray: new (length: number) => Matrix = Float32Array,
  ): Vertices {
    const x = Int32Array.from(skinCase.x);
    const y = Int32Array.from(skinCase.y);
    const z = Int32Array.from(skinCase.z);
    const scaleVector = new productArray(3);
    const scaling = new productArray(16);
    const product = new productArray(16);
    const transform = new sumArray(16);
    for (let v = 0; v < x.length; v++) {
      const group = skinCase.groups[v];
      if (!group || group.length === 0) continue;
      const scales = skinCase.scales[v] as number[];
      for (let j = 0; j < 16; j++) transform[j] = 0;
      for (let i = 0; i < group.length; i++) {
        const bone = group[i] < bones.length ? bones[group[i]] : undefined;
        if (!bone) continue;
        const scale = scales[i] / 255;
        vec3.set(scaleVector as vec3, scale, scale, scale);
        mat4.fromScaling(scaling as mat4, scaleVector as vec3);
        mat4.mul(product as mat4, scaling as mat4, bone.getFinalMatrix(poseId));
        mat4.add(transform as mat4, transform as mat4, product as mat4);
      }
      const m = transform;
      const vx = x[v];
      const vy = -y[v];
      const vz = -z[v];
      x[v] = Math.trunc(m[0] * vx + m[4] * vy + m[8] * vz + m[12] * 1.0);
      y[v] = -Math.trunc(m[1] * vx + m[5] * vy + m[9] * vz + m[13] * 1.0);
      z[v] = -Math.trunc(m[2] * vx + m[6] * vy + m[10] * vz + m[14] * 1.0);
    }
    return [x, y, z];
  }

  const bone = (values: readonly number[]): Bone => {
    const matrix = Float32Array.from(values);
    return { getFinalMatrix: () => matrix };
  };
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  function differingCoordinates(a: Vertices, b: Vertices): number {
    let count = 0;
    for (let axis = 0; axis < 3; axis++) {
      for (let v = 0; v < a[axis].length; v++) if (a[axis][v] !== b[axis][v]) count++;
    }
    return count;
  }

  it('matches the gl-matrix skinning bit for bit, including float32 rounding of products and sums', () => {
    const next = random(11);
    const vertexCount = 4000;
    const poseCount = 3;
    // Slot 5 is a hole and ids from 24 up are past the bone count: both are skipped.
    const bones: Bone[] = Array.from({ length: 24 }, (_, id) => {
      if (id === 5) return undefined;
      const poses = Array.from({ length: poseCount }, () =>
        Float32Array.from({ length: 16 }, (_, index) => {
          if (index === 15) return 1;
          // Row 3 is never read for a finite matrix; nonzero values show it stays unused.
          if (index % 4 === 3) return (next() - 0.5) * 0.25;
          if (index >= 12) return (next() - 0.5) * 6000;
          return (next() - 0.5) * 4;
        }),
      );
      return { getFinalMatrix: (poseId: number) => poses[poseId] };
    });
    const groups = Array.from({ length: vertexCount }, () =>
      Array.from({ length: 1 + Math.floor(next() * 4) }, () => Math.floor(next() * 28)),
    );
    const skinCase: SkinCase = {
      x: Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 60000)),
      y: Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 60000)),
      z: Array.from({ length: vertexCount }, () => Math.round((next() - 0.5) * 60000)),
      groups,
      scales: groups.map((group) => group.map(() => Math.floor(next() * 256))),
    };

    for (let poseId = 0; poseId < poseCount; poseId++) {
      const expected = referenceSkin(skinCase, bones, poseId);
      expect(skin(skinCase, bones, poseId)).toEqual(expected);
      // Without float32 products, or without float32 sums, some coordinates come out different.
      expect(differingCoordinates(referenceSkin(skinCase, bones, poseId, Float64Array), expected)).toBeGreaterThan(0);
      expect(
        differingCoordinates(referenceSkin(skinCase, bones, poseId, Float32Array, Float64Array), expected),
      ).toBeGreaterThan(0);
    }
  });

  it('leaves unweighted vertices alone and zeroes those whose bones are all missing', () => {
    const bones: Bone[] = [
      bone(IDENTITY),
      undefined,
      bone([0.5, 0.25, -1.5, 0, 2, -0.75, 0.125, 0, -3, 1, 0.5, 0, 17.5, -40.25, 99.75, 1]),
    ];
    const skinCase: SkinCase = {
      x: [101, -202, 303, 404, 505, 606],
      y: [-11, 22, -33, 44, -55, 66],
      z: [7, -8, 9, -10, 11, -12],
      groups: [undefined, [], [9], [1, 40], [9, 0, 1, 2], [2, 0]],
      scales: [undefined, [], [255], [255, 255], [128, 255, 64, 0], [77, 178]],
    };
    const result = skin(skinCase, bones);

    expect(result).toEqual(referenceSkin(skinCase, bones));
    const vertex = (v: number) => [result[0][v], result[1][v], result[2][v]];
    expect(vertex(0)).toEqual([101, -11, 7]);
    expect(vertex(1)).toEqual([-202, 22, -8]);
    expect(vertex(2)).toEqual([0, 0, 0]);
    expect(vertex(3)).toEqual([0, 0, 0]);
    // Missing ids and a zero weight add nothing: only the identity bone at full weight remains.
    expect(vertex(4)).toEqual([505, -55, 11]);
  });

  it('stores a vertex as 0 when a bone column holds Infinity or NaN, as the full multiply did', () => {
    const withValue = (index: number, value: number) => {
      const values = [0.5, 0.25, -1.5, 0, 2, -0.75, 0.125, 0, -3, 1, 0.5, 0, 17.5, -40.25, 99.75, 1];
      values[index] = value;
      return values;
    };
    const finite = bone(IDENTITY);
    const nonfinite: [string, number, number, number][] = [
      ['Infinity in row 0', 0, Number.POSITIVE_INFINITY, 255],
      ['-Infinity in row 2', 6, Number.NEGATIVE_INFINITY, 200],
      ['NaN in row 1', 13, Number.NaN, 30],
      // Row 3 is never summed, but the full multiply's `x * 0` terms carried it into rows 0-2.
      ['Infinity in row 3', 7, Number.POSITIVE_INFINITY, 255],
      ['NaN in the translation column row 3', 15, Number.NaN, 90],
      ['Infinity at zero weight', 9, Number.POSITIVE_INFINITY, 0],
    ];
    for (const [what, index, value, scale] of nonfinite) {
      const bones: Bone[] = [finite, bone(withValue(index, value))];
      const skinCase: SkinCase = {
        x: [120, 0, -75],
        y: [-60, 0, 33],
        z: [15, 0, 900],
        groups: [[1], [0, 1], [1, 0]],
        scales: [[scale], [255, scale], [scale, 128]],
      };
      const expected = referenceSkin(skinCase, bones);
      expect(expected, what).toEqual([new Int32Array(3), new Int32Array(3), new Int32Array(3)]);
      expect(skin(skinCase, bones), what).toEqual(expected);
    }
  });
});
