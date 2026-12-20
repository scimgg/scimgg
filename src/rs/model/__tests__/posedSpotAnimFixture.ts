import { SeqType } from '../../config/seqtype/SeqType';
import { SpotAnimType } from '../../config/spotanimtype/SpotAnimType';
import { ModelData } from '../ModelData';
import { SpotAnimModelLoader } from '../SpotAnimModelLoader';
import { SeqBase } from '../seq/SeqBase';
import { SeqFrame } from '../seq/SeqFrame';
import { SeqTransformType } from '../seq/SeqTransformType';

/** One frame: how far it moves the model down (OSRS +Y), and which of the two faces it makes translucent. */
export interface PosedFrame {
  readonly down: number;
  readonly translucent?: readonly (0 | 1)[];
}

const CACHE_INFO = {
  name: 'test',
  game: 'oldschool' as const,
  environment: 'live',
  revision: 232,
  timestamp: '2024-01-01T00:00:00.000Z',
  size: 0,
};

/**
 * A two-face spotanim posed by real `SeqFrame`s, so its frames differ in geometry and in alpha
 * bucket: all opaque, mixed, or all translucent. Face 0 is level and faces up (a floor disc as deep
 * as its frame moves it); face 1 stands upright. Frame `i` lasts `i + 1` ticks.
 */
export function posedSpotAnimLoader(spotAnimId: number, frames: readonly PosedFrame[]) {
  const model = new ModelData();
  model.verticesCount = model.usedVertexCount = 6;
  model.faceCount = 2;
  model.verticesX = new Int32Array([0, 0, 100, 0, 0, 100]);
  model.verticesY = new Int32Array([0, 0, 0, 0, 100, 0]);
  model.verticesZ = new Int32Array([0, 100, 0, 50, 50, 50]);
  model.indices1 = new Int32Array([0, 3]);
  model.indices2 = new Int32Array([2, 4]);
  model.indices3 = new Int32Array([1, 5]);
  model.faceColors = new Uint16Array([1000, 1100]);
  model.faceAlphas = new Int8Array([0, 0]);
  model.faceRenderPriorities = new Int8Array([0, 0]);
  model.vertexSkins = new Int32Array(6);
  model.faceSkins = new Int32Array([0, 1]);

  // Group 0 moves every vertex; groups 1 and 2 add 128 to the alpha of face 0 and face 1.
  const base = new SeqBase(
    1,
    3,
    [SeqTransformType.TRANSLATE, SeqTransformType.ALPHA, SeqTransformType.ALPHA],
    [true, true, true],
    new Uint16Array(3),
    [[0], [0], [1]],
  );
  const seqFrames = frames.map(({ down, translucent = [] }) => {
    const count = 1 + translucent.length;
    return new SeqFrame(
      1,
      base,
      count,
      [0, ...translucent.map((face) => face + 1)],
      [0, ...translucent.map(() => 16)],
      [down, ...translucent.map(() => 0)],
      new Array(count).fill(0),
      new Array(count).fill(-1),
      translucent.length > 0,
    );
  });

  const type = new SpotAnimType(spotAnimId, CACHE_INFO);
  type.modelId = 1;
  type.sequenceId = 1;
  const sequence = new SeqType(1, CACHE_INFO);
  sequence.frameIds = frames.map((_, index) => index);
  sequence.frameLengths = frames.map((_, index) => index + 1);
  const loader = new SpotAnimModelLoader(
    { load: () => type, getCount: () => 1, clearCache: () => {} },
    { getModel: () => model },
    { load: () => sequence, getCount: () => 1, clearCache: () => {} },
    { load: (frameId) => seqFrames[frameId], clearCache: () => {} },
  );
  return { loader, model, sequence };
}
