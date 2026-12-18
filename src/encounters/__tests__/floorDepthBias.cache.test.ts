/**
 * The depth biases encounter NPCs and floor LOCs draw with, and the cache geometry each one rests
 * on (docs/architecture/rendering.md, "Ground graphic depth"). A depth bias is a constant NDC nudge,
 * so it pulls a model toward the camera by a distance that grows with the square of its own: the
 * legacy floor bias (0.0005) pulls about 2 OSRS units at 5 tiles and 72 at 30. A face level with the
 * floor needs only the tie-break; a face clear of it needs none to win against the floor.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { MOLTEN_SAND_LOC_ID, SOL_NPC_ID } from '../../npcs/colosseum/constants';
import { ZULRAH_CLOUD_LOC_ID } from '../../npcs/zulrah/constants';
import { AnimationSystem } from '../../render/backends/picogl/AnimationSystem';
import type { NpcMesh3DCommand } from '../../render/core/commands';
import {
  GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS,
  SUNKEN_FLOOR_DISC_MAX_DEPTH,
} from '../../render/effects/spotAnimRenderPolicy';
import { SceneObjectRenderer } from '../../render/graphics/SceneObjectRenderer';
import { npcBaseSeqIds } from '../../render/npc/npcBaseSeqIds';
import type { EncounterNpcTypeRenderConfig } from '../../render/scene/encounterRenderConfig';
import { composeTerrainHeights } from '../../render/shared/renderUtils';
import { LocModelLoader } from '../../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import { ArchiveNpcTypeLoader } from '../../rs/config/npctype/NpcTypeLoader';
import { type LocationData, MapLoader } from '../../rs/map/MapLoader';
import { IndexModelLoader } from '../../rs/model/ModelLoader';
import { modelDataToMesh, NpcModelLoader } from '../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../test/helpers/real-cache';
import type { Coordinate } from '../../types/simulation';
import { COLOSSEUM_MOLTEN_POOL_LOC_ID } from '../colosseum/modifiers/moltenPools';
import { BOUNDS as DUKE_ARENA } from '../duke/arena';
import { DUKE_BILE_POOL_LOC_ID, DUKE_MAP_SQUARE } from '../duke/constants';
import { OLM_ARENA_RECT, OLM_MAP_SQUARE } from '../greatOlm/constants';
import { INFERNO_RENDER_CONFIG } from '../inferno/renderConfig';
import { SOL_ARENA, SOL_MAP_SQUARE } from '../solHeredit/constants';
import { SOL_HEREDIT_RENDER_CONFIG } from '../solHeredit/renderConfig';
import { MOLTEN_SAND_DESPAWN_SEQ_ID } from '../solHeredit/SolHereditSceneObjectController';
import { VERZIK_ROOM } from '../verzik/arena';
import { VERZIK_MAP_SQUARE } from '../verzik/constants';
import { VERZIK_RENDER_CONFIG } from '../verzik/renderConfig';
import { VERZIK_WEB_LOC_ID } from '../verzik/sceneObjects';
import { YAMA_OPENER_COLOUR_GLYPH_TILES, YAMA_OTHER_COLOUR_GLYPH_TILES } from '../yamaP3/YamaSceneObjectController';
import { ZUK_MAP_SQUARE } from '../zuk/constants';
import { INFERNO_FLOOR_FACE_DEPTH_BIAS } from '../zuk/renderConfig';
import { ZULRAH_CLOUD_SITES } from '../zulrah/clouds';
import { ZULRAH_MAP_SQUARE, ZULRAH_MAP_SQUARE_OFFSETS } from '../zulrah/constants';

/** A face smaller than this in one frame is a sliver, not a floor face (`spotAnimRenderPolicy`'s disc rule). */
const MIN_FACE_TILES = 1 / 64;

/**
 * Per NPC, over every frame of every clip its render config plays (its base stand and walk
 * included): the largest visible, level, upward-facing area level with its feet in one frame, in
 * tile², and the deepest such face at most {@link SUNKEN_FLOOR_DISC_MAX_DEPTH} units under them. The faces at
 * the feet are translucent glows and shadows (the blob, its children, the ranger, the mager, Jad),
 * the pillar's rubble and Sol's shield slam (seq 10885). The mager's glow dips 1 to 4 units under in
 * its attacks for a few frames, and the pillar's rubble 1 to 2; no bias fits those without drawing
 * the whole NPC through what stands in front of it at range, so they take the tie-break as well.
 */
const NPC_FLOOR_FACES: Record<number, { atFeet: number; deepest: number }> = {
  7691: { atFeet: 0, deepest: 0 }, // nibbler
  7693: { atFeet: 5.805, deepest: 0 }, // blob
  7694: { atFeet: 0.488, deepest: 0 },
  7695: { atFeet: 0.488, deepest: 0 },
  7696: { atFeet: 0.509, deepest: 0 },
  7697: { atFeet: 0, deepest: 0 }, // meleer
  7698: { atFeet: 4.28, deepest: 0 }, // ranger
  7699: { atFeet: 5.603, deepest: 4 }, // mager
  7700: { atFeet: 12.6, deepest: 0 }, // Jad
  7701: { atFeet: 0, deepest: 0 }, // Yt-HurKot
  7702: { atFeet: 4.28, deepest: 0 },
  7703: { atFeet: 5.603, deepest: 4 },
  7704: { atFeet: 12.6, deepest: 0 },
  7705: { atFeet: 0, deepest: 0 },
  7708: { atFeet: 0, deepest: 0 }, // Jal-MejJak
  7710: { atFeet: 7.854, deepest: 2 }, // the pillar's collapse
  [SOL_NPC_ID]: { atFeet: 1.706, deepest: 0 },
  // Verzik's forms and her Nylocas: translucent shadows. The throne (8380, at bridge height) is left out.
  8371: { atFeet: 1.527, deepest: 0 }, // leaving the throne
  8372: { atFeet: 11.004, deepest: 0 }, // P2
  8373: { atFeet: 21.098, deepest: 0 }, // P2 to P3
  8374: { atFeet: 23.506, deepest: 0 }, // P3
  8375: { atFeet: 1.466, deepest: 0 }, // death form
  8377: { atFeet: 0, deepest: 0 }, // falling pillar
  8378: { atFeet: 0, deepest: 0 }, // pillar rubble
  8381: { atFeet: 2.897, deepest: 1 }, // Ischyros
  8382: { atFeet: 1.387, deepest: 1 }, // Toxobolos
  8383: { atFeet: 0.982, deepest: 0 }, // Hagios
  8384: { atFeet: 3.687, deepest: 0 }, // Athanatos
  8385: { atFeet: 2.373, deepest: 0 }, // Matomenos
  8386: { atFeet: 0.746, deepest: 0 }, // tornado
};

const npcConfigs = (): EncounterNpcTypeRenderConfig[] => [
  ...(INFERNO_RENDER_CONFIG.preloadNpcTypes ?? []).filter(({ npcTypeId }) => npcTypeId in NPC_FLOOR_FACES),
  ...(SOL_HEREDIT_RENDER_CONFIG.preloadNpcTypes ?? []).filter(({ npcTypeId }) => npcTypeId === SOL_NPC_ID),
  ...(VERZIK_RENDER_CONFIG.preloadNpcTypes ?? []).filter(({ npcTypeId }) => npcTypeId in NPC_FLOOR_FACES),
];

describe('NPC floor depth bias', () => {
  it('gives the tie-break to exactly the NPCs with a floor face, and no bias to the rest', () => {
    const configs = npcConfigs();
    expect(configs.map(({ npcTypeId }) => npcTypeId).sort()).toEqual(Object.keys(NPC_FLOOR_FACES).map(Number).sort());
    for (const { npcTypeId, depthBias } of configs) {
      const { atFeet, deepest } = NPC_FLOOR_FACES[npcTypeId]!;
      const expected = atFeet >= MIN_FACE_TILES || deepest > 0 ? GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS : undefined;
      expect(depthBias, `npc ${npcTypeId}`).toBe(expected);
    }
    expect(INFERNO_FLOOR_FACE_DEPTH_BIAS).toBe(GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS);
  });
});

/** Visible, level, upward-facing area in tile² by height over the feet, in one posed frame (model space, Y down). */
function npcLevelAreas(positions: Float32Array, alphas: Float32Array): Map<number, number> {
  const byHeight = new Map<number, number>();
  for (let vertex = 0; vertex + 2 < positions.length / 3; vertex += 3) {
    const y = positions[vertex * 3 + 1]!;
    if (positions[vertex * 3 + 4] !== y || positions[vertex * 3 + 7] !== y || alphas[vertex]! < 0.01) continue;
    const ax = positions[vertex * 3]!;
    const az = positions[vertex * 3 + 2]!;
    // Model (x, y, z) is world (x, z, -y), so a face is up when this, its normal's Y, is negative.
    const normalY =
      (positions[vertex * 3 + 5]! - az) * (positions[vertex * 3 + 6]! - ax) -
      (positions[vertex * 3 + 3]! - ax) * (positions[vertex * 3 + 8]! - az);
    if (normalY < 0) byHeight.set(-y, (byHeight.get(-y) ?? 0) - normalY / 2 / (128 * 128));
  }
  return byHeight;
}

/** In OSRS units over the terrain under it, by the higher of the tile's two triangulations. */
function heightOverTerrain(terrain: Int32Array[], x: number, y: number, worldZ: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const fx = x - tx;
  const fy = y - ty;
  const [sw, se, nw, ne] = [terrain[tx]![ty]!, terrain[tx + 1]![ty]!, terrain[tx]![ty + 1]!, terrain[tx + 1]![ty + 1]!];
  const alongSwNe = fx >= fy ? sw + (se - sw) * fx + (ne - se) * fy : sw + (nw - sw) * fy + (ne - nw) * fx;
  const alongSeNw =
    fx + fy <= 1 ? sw + (se - sw) * fx + (nw - sw) * fy : ne + (nw - ne) * (1 - fx) + (se - ne) * (1 - fy);
  // OSRS heights grow downward: the higher surface is the smaller value.
  return worldZ * 128 + Math.min(alongSwNe, alongSeNw);
}

interface LocFaces {
  /** The lowest visible vertex, over the terrain. */
  readonly lowest: number;
  /** The highest visible vertex that writes depth, over the terrain. */
  readonly highestOpaque: number;
  /** Visible, upward-facing faces level over the terrain: the largest area in one frame by rounded height. */
  readonly level: ReadonlyMap<number, number>;
}

function measureLocFrames(frames: readonly (readonly NpcMesh3DCommand[])[], terrain: Int32Array[]): LocFaces {
  let lowest = Number.POSITIVE_INFINITY;
  let highestOpaque = Number.NEGATIVE_INFINITY;
  const level = new Map<number, number>();
  for (const frame of frames) {
    const areas = new Map<number, number>();
    for (const { positions, perVertexAlphas, modelMatrix: m, depth } of frame) {
      if (!positions) continue;
      const world = (i: number) => {
        const [x, y, z] = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
        const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        return [wx, wy, heightOverTerrain(terrain, wx, wy, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!)] as const;
      };
      for (let vertex = 0; vertex + 2 < positions.length / 3; vertex += 3) {
        if ((perVertexAlphas?.[vertex] ?? 1) < 0.01) continue;
        const [a, b, c] = [world(vertex), world(vertex + 1), world(vertex + 2)];
        for (const [, , h] of [a, b, c]) {
          lowest = Math.min(lowest, h);
          if (depth !== 'read') highestOpaque = Math.max(highestOpaque, h);
        }
        const upward = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (upward <= 0 || Math.abs(a[2] - b[2]) > 0.5 || Math.abs(a[2] - c[2]) > 0.5) continue;
        const h = Math.round((a[2] + b[2] + c[2]) / 3);
        areas.set(h, (areas.get(h) ?? 0) + upward / 2);
      }
    }
    for (const [h, area] of areas) level.set(h, Math.max(level.get(h) ?? 0, area));
  }
  return { lowest, highestOpaque, level };
}

/** The heights, over the terrain, at which a LOC has a level upward face of at least {@link MIN_FACE_TILES}. */
const levelHeights = ({ level }: LocFaces) =>
  [...level]
    .filter(([, area]) => area >= MIN_FACE_TILES)
    .map(([h]) => h)
    .sort((a, b) => a - b);

describe.skipIf(skipWithoutRealCache('pinned'))('floor depth bias on the pinned cache', () => {
  let cache: Awaited<ReturnType<typeof openRealCache>>;
  beforeAll(async () => {
    cache = await openRealCache([0, 1, 2, 5, 7, 22], 'pinned');
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  it(
    "measures each NPC's faces level with or just under its feet",
    () => {
      const { cache: files, info } = cache;
      const animation = new AnimationSystem();
      const configIndex = files.getIndex(2);
      animation.initialize(info, files.getIndex(0), files.getIndex(1), configIndex.getArchive(12), files.getIndex(22));
      const loader = new NpcModelLoader(
        new ArchiveNpcTypeLoader(info, configIndex.getArchive(9)),
        new IndexModelLoader(files.getIndex(7)),
      );
      const measured: Record<number, { atFeet: number; deepest: number }> = {};
      for (const config of npcConfigs()) {
        const data = loader.loadNpcModelData(config.npcTypeId);
        const npcType = loader.loadNpcType(config.npcTypeId);
        const model = data?.mergedModel;
        if (!data || !npcType || !model) throw new Error(`npc ${config.npcTypeId}`);
        model.computeAnimationTables();
        const base = npcBaseSeqIds(npcType, config);
        const seqIds = new Set(
          [
            base.idleSeqId,
            base.walkSeqId,
            config.spawnSeqId,
            config.deathSeqId,
            ...Object.values(config.attackClips ?? {}),
            ...Object.values(config.deathClips ?? {}).map(({ seqId }) => seqId),
          ].filter((id): id is number => id !== undefined && id >= 0),
        );
        const rest = [
          new Int32Array(model.verticesX),
          new Int32Array(model.verticesY),
          new Int32Array(model.verticesZ),
        ];
        const restAlphas = model.faceAlphas ? new Int8Array(model.faceAlphas) : null;
        let atFeet = 0;
        let deepest = 0;
        const measure = (pose: () => void) => {
          model.verticesX.set(rest[0]!);
          model.verticesY.set(rest[1]!);
          model.verticesZ.set(rest[2]!);
          if (restAlphas && model.faceAlphas) model.faceAlphas.set(restAlphas);
          pose();
          // The NPC adapter scales every committed pose (NpcInstanceManager's NpcModelAdapter.resize).
          if (data.widthScale !== 128 || data.heightScale !== 128) {
            model.resize(data.widthScale, data.heightScale, data.widthScale);
          }
          const mesh = modelDataToMesh(model, data.litColors ?? undefined, { normals: false });
          for (const [height, area] of npcLevelAreas(mesh.positions, mesh.alphas)) {
            if (height === 0) atFeet = Math.max(atFeet, area);
            if (height < 0 && -height <= SUNKEN_FLOOR_DISC_MAX_DEPTH && area >= MIN_FACE_TILES)
              deepest = Math.max(deepest, -height);
          }
        };
        expect(seqIds.size, `npc ${config.npcTypeId} clips`).toBeGreaterThan(0);
        for (const seqId of seqIds) {
          const seq = animation.loadSeqType(seqId);
          if (!seq) throw new Error(`seq ${seqId}`);
          if (seq.skeletalId >= 0) {
            const skeletal = animation.loadSkeletalSeq(seq.skeletalId);
            if (!skeletal) throw new Error(`skeletal seq ${seqId}`);
            for (let frame = seq.skeletalStart; frame < seq.skeletalEnd; frame++) {
              measure(() => model.animateSkeletal(skeletal, frame));
            }
          } else {
            for (const frameId of seq.frameIds) {
              const frame = animation.loadFrame(frameId);
              if (!frame) throw new Error(`frame ${frameId} of seq ${seqId}`);
              measure(() => model.animate(frame));
            }
          }
        }
        measured[config.npcTypeId] = { atFeet: Math.round(atFeet * 1000) / 1000, deepest };
      }
      expect(measured).toEqual(
        Object.fromEntries(
          Object.entries(NPC_FLOOR_FACES).map(([id, row]) => [id, { ...row, atFeet: expect.closeTo(row.atFeet, 2) }]),
        ),
      );
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  describe('floor LOCs', () => {
    let locLoader: LocModelLoader;
    let maps: MapLoader;
    beforeAll(() => {
      const { cache: files, info } = cache;
      const configIndex = files.getIndex(2);
      locLoader = new LocModelLoader(
        info,
        configIndex.getArchive(6),
        files.getIndex(7),
        configIndex.getArchive(12),
        files.getIndex(0),
        files.getIndex(1),
      );
      maps = new MapLoader(files.getIndex(5), info.revision);
    });

    /** An encounter's level-0 heights and LOCs in simulation tiles, its squares composed as the scene does. */
    async function arena(squares: readonly { x: number; y: number; dx: number; dy: number }[]) {
      const heights = [];
      const locs: LocationData[] = [];
      for (const { x, y, dx, dy } of squares) {
        const square = await maps.loadMapSquare(x, y);
        const placed = await maps.loadLocations(x, y);
        if (!square?.tileHeights[0] || !placed) throw new Error(`map square ${x},${y}`);
        heights.push({ tileOffsetX: dx * 64, tileOffsetY: dy * 64, heights: square.tileHeights[0] });
        for (const loc of placed.locations)
          locs.push({ ...loc, localX: loc.localX + dx * 64, localY: loc.localY + dy * 64 });
      }
      const terrain = composeTerrainHeights(heights);
      if (!terrain) throw new Error('no terrain');
      const renderer = new SceneObjectRenderer(locLoader);
      renderer.setTerrainHeights(terrain);
      const faces = (locId: number, modelType: LocModelType, rotation: number, [x, y]: Coordinate, seqId = -1) => {
        const id = `probe-${locId}-${modelType}-${rotation}-${seqId}-${x}-${y}`;
        const bake = renderer['bakeSpec']({
          id,
          meshId: id,
          materialId: 'osrs-npc',
          modelMatrix: new Float32Array(16),
          lifecycle: { kind: 'sync' },
          classification: 'sceneMesh',
          data: { kind: 'loc', locId, modelType, rotation, seqId, localX: x, localY: y },
        });
        expect(bake.frameCommands.length, `loc ${locId}`).toBeGreaterThan(0);
        return measureLocFrames(bake.frameCommands, terrain);
      };
      const flat = (rect: { minX: number; maxX: number; minY: number; maxY: number }) => {
        const values = new Set<number>();
        for (let x = rect.minX; x <= rect.maxX + 1; x++)
          for (let y = rect.minY; y <= rect.maxY + 1; y++) values.add(terrain[x]![y]!);
        return values.size === 1;
      };
      const decorations = (rect: { minX: number; maxX: number; minY: number; maxY: number }) =>
        locs.filter(
          ({ type, level, localX, localY }) =>
            type === LocModelType.FLOOR_DECORATION &&
            level === 0 &&
            localX >= rect.minX &&
            localX <= rect.maxX &&
            localY >= rect.minY &&
            localY <= rect.maxY,
        );
      const decorationFaces = (rect: { minX: number; maxX: number; minY: number; maxY: number }) =>
        decorations(rect).map((loc) =>
          faces(loc.id, LocModelType.FLOOR_DECORATION, loc.rotation, [loc.localX, loc.localY]),
        );
      return { faces, flat, decorations, decorationFaces, locs };
    }

    it(
      "Sol's pools stand clear of the arena's flat, undecorated floor",
      async () => {
        const { faces, flat, decorations } = await arena([{ ...SOL_MAP_SQUARE, dx: 0, dy: 0 }]);
        expect(flat(SOL_ARENA)).toBe(true);
        expect(decorations(SOL_ARENA)).toEqual([]);
        const tile: Coordinate = [33, 35];
        // The sand, static and through its despawn: one face, a unit up.
        for (const seqId of [-1, MOLTEN_SAND_DESPAWN_SEQ_ID]) {
          const sand = faces(MOLTEN_SAND_LOC_ID, LocModelType.NORMAL, 0, tile, seqId);
          expect(sand.lowest).toBe(1);
          expect(levelHeights(sand)).toEqual([1]);
        }
        // The modifiers' animated pool reaches 9 under the floor with its sides, never with a face up.
        const pool = faces(COLOSSEUM_MOLTEN_POOL_LOC_ID, LocModelType.NORMAL, 0, tile);
        expect(pool.lowest).toBeCloseTo(-9, 0);
        expect(levelHeights(pool)).toEqual([2, 3]);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it.each([
      ['Olm', 9, { ...OLM_MAP_SQUARE, dx: 0, dy: 0 }, OLM_ARENA_RECT],
      ['Duke', 31, { ...DUKE_MAP_SQUARE, dx: 0, dy: 0 }, DUKE_ARENA],
    ] as const)(
      "%s's acid pool lies 4 units over a flat floor whose decorations tie with it and reach %i",
      async (_name, decorationTop, square, rect) => {
        const { faces, flat, decorationFaces } = await arena([square]);
        expect(flat(rect)).toBe(true);
        const pool = faces(DUKE_BILE_POOL_LOC_ID, LocModelType.NORMAL, 0, [rect.minX + 2, rect.minY + 2]);
        expect([pool.lowest, ...levelHeights(pool)]).toEqual([4, 4]);
        const decorations = decorationFaces(rect);
        expect(Math.max(...decorations.map(({ highestOpaque }) => highestOpaque))).toBe(decorationTop);
        // Some decoration face lies level at the pool's height: an exact tie for the tie-break.
        expect(decorations.some(({ level }) => (level.get(4) ?? 0) > 0)).toBe(true);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      "Yama's glyphs lie 4 and 8 units over the flat floor, over the static glyph's own translucent face",
      async () => {
        const { faces, flat, locs } = await arena([{ x: 23, y: 157, dx: 0, dy: 0 }]);
        for (const tile of [...YAMA_OPENER_COLOUR_GLYPH_TILES, ...YAMA_OTHER_COLOUR_GLYPH_TILES]) {
          expect(flat({ minX: tile[0], maxX: tile[0] + 2, minY: tile[1], maxY: tile[1] + 2 })).toBe(true);
          for (const locId of [56335, 56336, 56338, 56339]) {
            const glyph = faces(locId, LocModelType.NORMAL, 2, tile);
            expect([glyph.lowest, ...levelHeights(glyph)], `glyph ${locId}`).toEqual([4, 4, 8]);
          }
          const statics = locs.filter(
            ({ localX, localY, level }) => localX === tile[0] && localY === tile[1] && level === 0,
          );
          expect(statics.map(({ id, type }) => [id, type])).toContainEqual([56337, LocModelType.NORMAL]);
          const staticGlyph = faces(56337, LocModelType.NORMAL, 2, tile);
          // Translucent, so it writes no depth the hint could tie with.
          expect([staticGlyph.highestOpaque, ...levelHeights(staticGlyph)]).toEqual([Number.NEGATIVE_INFINITY, 4]);
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      "Verzik's web lies 3 units over the flat floor, as high as the room's floor tiles reach",
      async () => {
        const { faces, flat, decorationFaces } = await arena([{ ...VERZIK_MAP_SQUARE, dx: 0, dy: 0 }]);
        expect(flat(VERZIK_ROOM)).toBe(true);
        for (let rotation = 0; rotation < 4; rotation++) {
          const web = faces(VERZIK_WEB_LOC_ID, LocModelType.NORMAL, rotation, [32, 20]);
          // One translucent face, so it writes no depth.
          expect([web.lowest, web.highestOpaque, ...levelHeights(web)]).toEqual([3, Number.NEGATIVE_INFINITY, 3]);
        }
        // Floor decorations tile the room: level with the floor, their raised edges reaching the web.
        const floor = decorationFaces(VERZIK_ROOM);
        expect(floor.length).toBeGreaterThan(500);
        expect(Math.min(...floor.map(({ lowest }) => lowest))).toBeCloseTo(0, 6);
        expect(Math.max(...floor.map(({ highestOpaque }) => highestOpaque))).toBe(3);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      "Zulrah's clouds clear the island and its decorations at every site",
      async () => {
        const { faces, decorationFaces } = await arena(
          ZULRAH_MAP_SQUARE_OFFSETS.map(({ dx, dy }) => ({
            x: ZULRAH_MAP_SQUARE.x + dx,
            y: ZULRAH_MAP_SQUARE.y + dy,
            dx,
            dy,
          })),
        );
        for (const site of ZULRAH_CLOUD_SITES) {
          const cloud = faces(ZULRAH_CLOUD_LOC_ID, LocModelType.NORMAL, 0, site);
          const under = decorationFaces({ minX: site[0], maxX: site[0] + 2, minY: site[1], maxY: site[1] + 2 });
          expect(cloud.lowest, `cloud at ${site}`).toBeGreaterThan(7.5);
          for (const { highestOpaque } of under) expect(highestOpaque).toBeLessThan(cloud.lowest);
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  });
});

// The Inferno's floor, under every ground NPC the tie-break serves, is flat (no LOC in the arena:
// `INFERNO_RENDER_CONFIG.locRender` strips them).
describe.skipIf(skipWithoutRealCache('pinned'))("the Inferno's floor on the pinned cache", () => {
  it(
    'is flat across the arena',
    async () => {
      const { cache, info } = await openRealCache([5], 'pinned');
      const square = await new MapLoader(cache.getIndex(5), info.revision).loadMapSquare(
        ZUK_MAP_SQUARE.x,
        ZUK_MAP_SQUARE.y,
      );
      const heights = new Set<number>();
      for (let x = 17; x <= 46; x++) for (let y = 17; y <= 47; y++) heights.add(square!.tileHeights[0]![x]![y]!);
      expect([...heights]).toEqual([-240]);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
