import { DUKE_NPC_ID } from '../../../npcs/duke/duke';
import type { NpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import type { ModelData } from '../../../rs/model/ModelData';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import type { LocFigureModelLoaders } from '../../npc/locFigureModelLoader';

/**
 * Duke Sucellus without the ice alcove his model carries, for the lobby's open floor. The game's one
 * model (cache 2772: model 49194) joins him to the ice he sleeps in, and leaves him an open shell
 * where he meets it, since the arena never shows his back. The lobby's free camera does.
 */

/**
 * How far north his own opaque faces reach, in model units at rest: their centers end at 119, and
 * nothing but the alcove's lie past 140 (cache 2772).
 */
const BODY_END_Z = 130;
/** The hues of the alcove's ice, which also laps under his sides. */
const isIceHue = (hsl: number) => hsl >> 10 === 35 || hsl >> 10 === 36;

/** The open rim at his back lies level at this depth or a little past it. */
const RIM_Z = 120;
/** How far the back that closes it swells behind the rim, and in how many rings. */
const BACK_DEPTH = 170;
const BACK_RINGS = 4;

const PER_FACE = [
  'faceRenderTypes',
  'faceRenderPriorities',
  'faceAlphas',
  'textureCoords',
  'faceBias',
  'faceColors',
  'faceTextures',
  'faceSkins',
] as const;

/** Whether face `face` of the model at rest is Duke's own rather than the alcove's. */
function isDukeFace(model: ModelData, face: number): boolean {
  if (model.faceAlphas?.[face] || isIceHue(model.faceColors[face])) return false;
  const { verticesZ: z, indices1, indices2, indices3 } = model;
  return (z[indices1[face]] + z[indices2[face]] + z[indices3[face]]) / 3 < BODY_END_Z;
}

interface RimEdge {
  readonly from: number;
  readonly to: number;
  /** The face it bounds. */
  readonly face: number;
}

/**
 * The open edges of `faces` along his back, chained from the floor on one side over to the floor on
 * the other. Vertices at one place count as one, as the model splits some along its seams.
 */
function backRim(model: ModelData, faces: readonly number[]): RimEdge[] {
  const { verticesX: x, verticesY: y, verticesZ: z } = model;
  const at = (v: number) => `${x[v]},${y[v]},${z[v]}`;
  const edges = new Map<string, RimEdge>();
  for (const face of faces) {
    const corners = [model.indices1[face], model.indices2[face], model.indices3[face]];
    for (let i = 0; i < 3; i++) {
      const [from, to] = [corners[i], corners[(i + 1) % 3]];
      edges.set(`${at(from)} ${at(to)}`, { from, to, face });
    }
  }
  const next = new Map<string, RimEdge>();
  const ends = new Set<string>();
  for (const edge of edges.values()) {
    if (edges.has(`${at(edge.to)} ${at(edge.from)}`)) continue;
    if (z[edge.from] < RIM_Z || z[edge.to] < RIM_Z || (y[edge.from] === 0 && y[edge.to] === 0)) continue;
    next.set(at(edge.from), edge);
    ends.add(at(edge.to));
  }
  const rim: RimEdge[] = [];
  let edge = [...next.values()].find(({ from }) => !ends.has(at(from)));
  while (edge && rim.length < next.size) {
    rim.push(edge);
    edge = next.get(at(edge.to));
  }
  if (rim.length < 3 || rim.length !== next.size || y[rim[0].from] !== 0 || y[rim[rim.length - 1].to] !== 0) {
    throw new Error('Duke Sucellus has no single open rim at his back to close');
  }
  return rim;
}

/**
 * Leaves only Duke in `model`, in place, and closes his back with a dome from the rim down to the
 * floor. The dome's vertices follow the bones of the rim above them, so it breathes with him, and
 * its faces carry on the rim's own hide. The ice's vertices go too, so nothing measures or picks it.
 */
export function separateDuke(model: ModelData): ModelData {
  const kept = Array.from({ length: model.faceCount }, (_, face) => face).filter((face) => isDukeFace(model, face));
  const rim = backRim(model, kept);

  // Vertices, by source vertex: the ones still used, then the dome's.
  const source: number[] = [];
  const position: [number, number, number][] = [];
  const add = (vertex: number, x: number, y: number, z: number): number => {
    source.push(vertex);
    return position.push([x, y, z]) - 1;
  };
  const moved = new Map<number, number>();
  const own = (vertex: number): number => {
    let index = moved.get(vertex);
    if (index === undefined) {
      index = add(vertex, model.verticesX[vertex], model.verticesY[vertex], model.verticesZ[vertex]);
      moved.set(vertex, index);
    }
    return index;
  };
  const triangles = kept.map((face) => ({
    face,
    corners: [own(model.indices1[face]), own(model.indices2[face]), own(model.indices3[face])],
  }));

  const path = [...rim.map(({ from }) => from), rim[rim.length - 1].to];
  const centerX = (model.verticesX[path[0]] + model.verticesX[path[path.length - 1]]) / 2;
  let ring = path.map(own);
  const apex = add(path[0], Math.round(centerX), 0, model.verticesZ[path[0]] + BACK_DEPTH);
  for (let i = 1; i <= BACK_RINGS; i++) {
    const angle = (i / BACK_RINGS) * (Math.PI / 2);
    const [inward, back] = [Math.cos(angle), Math.round(BACK_DEPTH * Math.sin(angle))];
    const last = i === BACK_RINGS;
    const inner = last
      ? path.map(() => apex)
      : path.map((v) =>
          add(
            v,
            Math.round(centerX + (model.verticesX[v] - centerX) * inward),
            Math.round(model.verticesY[v] * inward),
            model.verticesZ[v] + back,
          ),
        );
    // Each face runs its rim edge backwards, which winds it outward like the face across the edge.
    for (const [j, { face }] of rim.entries()) {
      triangles.push({ face, corners: [ring[j + 1], ring[j], inner[j]] });
      if (!last) triangles.push({ face, corners: [ring[j + 1], inner[j], inner[j + 1]] });
    }
    ring = inner;
  }

  model.verticesX = Int32Array.from(position, ([x]) => x);
  model.verticesY = Int32Array.from(position, ([, y]) => y);
  model.verticesZ = Int32Array.from(position, ([, , z]) => z);
  const { vertexSkins, animMayaGroups, animMayaScales } = model;
  if (vertexSkins) model.vertexSkins = Int32Array.from(source, (v) => vertexSkins[v]);
  if (animMayaGroups) {
    model.animMayaGroups = source.map((v) => animMayaGroups[v]);
    model.animMayaScales = source.map((v) => animMayaScales[v]);
  }
  model.verticesCount = position.length;
  model.usedVertexCount = position.length;

  model.indices1 = Int32Array.from(triangles, ({ corners }) => corners[0]);
  model.indices2 = Int32Array.from(triangles, ({ corners }) => corners[1]);
  model.indices3 = Int32Array.from(triangles, ({ corners }) => corners[2]);
  for (const field of PER_FACE) {
    const values = model[field];
    if (!values) continue;
    const out = new (values.constructor as new (length: number) => NonNullable<typeof values>)(triangles.length);
    for (const [i, { face }] of triangles.entries()) out[i] = values[face];
    Object.assign(model, { [field]: out });
  }
  model.faceCount = triangles.length;
  model.invalidate();
  return model;
}

/**
 * An NPC model loader that draws Duke alone ({@link separateDuke}): the NPC keeps its type, idle and
 * lighting. The model loader decodes a fresh model each time, so no fight's Duke is touched.
 */
export function lobbyDukeModelLoader({ npcModels, models }: Omit<LocFigureModelLoaders, 'locTypes'>): NpcModelLoader {
  const dukeType: NpcTypeLoader = {
    load: (id) => {
      const npcType = id === DUKE_NPC_ID ? npcModels.loadNpcType(id) : undefined;
      if (!npcType) throw new Error(`The lobby's Duke Sucellus cannot load NPC ${id}`);
      return npcType;
    },
    getCount: () => 1,
    clearCache: () => {},
  };
  return new NpcModelLoader(dukeType, {
    getModel: (id) => {
      const model = models.getModel(id);
      return model && separateDuke(model);
    },
  });
}
