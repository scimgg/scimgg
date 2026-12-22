import { describe, expect, it, vi } from 'vitest';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { type EncounterGraphicCue, emitEncounterVisual } from '../../../core/events/encounterVisual';
import { TickEvents } from '../../../core/events/TickEvents';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  carryItems,
  createOlmHazardEngine,
  createOlmTestObjTypeLoader,
  ICE_BLITZ_RUNES,
  LANCE_GEAR,
  olmState,
  projectilesOf,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
  WATER_STRIKE_RUNES,
} from '../../../encounters/greatOlm/__tests__/olmTestHelpers';
import { asReplayVersion1Frame } from '../../../encounters/greatOlm/__tests__/recordedOlmFrames';
import { olmCameraShake } from '../../../encounters/greatOlm/cameraShake';
import {
  buildOlmArenaConfig,
  isInOlmFov,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_WALL_LOC_PLACEMENTS,
} from '../../../encounters/greatOlm/constants';
import { buildGreatOlmControls, OLM_SIDE_KEY, OLM_START_PHASE_KEY } from '../../../encounters/greatOlm/controls';
import { olmPresentationState } from '../../../encounters/greatOlm/presentationState';
import {
  OLM_FIRE_WALL_NPC_ID,
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_NPC_ID,
  OLM_LEFT_CLAW_REGEN_ACTOR_ID,
  OLM_LEFT_CLAW_REGEN_NPC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_NPC_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { ArchiveIdentKitLoader } from '../../../rs/config/identkit/IdentKitLoader';
import { LocModelLoader } from '../../../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../../../rs/config/loctype/LocModelType';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { ArchiveObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { MapLoader } from '../../../rs/map/MapLoader';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import { PlayerModelLoader } from '../../../rs/model/PlayerModelLoader';
import { SpotAnimModelLoader } from '../../../rs/model/SpotAnimModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { installSyntheticSpotAnims, observeScene } from '../../../test/helpers/sceneObservation';
import { DEFAULT_PLAYER_CONFIG } from '../../../types/player';
import type { Coordinate } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import { createQueue, type NpcMesh3DCommand } from '../../core/commands';
import { FLOOR_EFFECT_DEPTH_BIAS } from '../../effects/spotAnimRenderPolicy';
import {
  buildLocModelMatrix,
  DEFAULT_BOUNDARY_DISPLACEMENT,
  resolveLocPlacement,
} from '../../environment/locPlacement';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { Projection3D } from '../../projections/Projection3D';
import { getTerrainHeightInterpolated } from '../../shared/renderUtils';
import { getEncounterRenderConfig } from '../encounterRenderConfig';
import { type NpcActorResolver, pickNpcsAtScreen } from '../npcPick';
import { OlmSceneCompositor } from '../OlmSceneCompositor';
import type { NpcHitTestData, RenderContext, SceneOptions } from '../types';

// Counted, not changed: the overlays must not build the arena (and its collision map) every frame.
vi.mock('../../../encounters/greatOlm/constants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../encounters/greatOlm/constants')>();
  return { ...actual, buildOlmArenaConfig: vi.fn(actual.buildOlmArenaConfig) };
});

restoreArenaGlobalsAfterEach();

const DUMMY_PROJECTION: Projection2D = {
  tileToScreen: ({ x, y }) => ({ x: x * 10, y: y * 10 }),
  tileDeltaToScreen: (delta) => ({ x: delta.x * 10, y: delta.y * 10 }),
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};

const BASE_OPTIONS: SceneOptions = {
  renderMode: '3d',
  showCoordinates: false,
  showNpcClickbox: false,
  showTileMarkers: false,
  showTileMarkerLabels: false,
  showLineMarkers: false,
  showLineMarkerLabels: false,
  smoothTerrain: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  encounterDebugFlags: {},
};

function makeRenderContext(state: ReturnType<SimulationEngine['getState']>, interpolatedTick = 0): RenderContext {
  return {
    simulationState: state,
    events: [],
    interpolatedTick,
    speedMultiplier: 1,
    options: BASE_OPTIONS,
    interaction: { hoveredTile: null, targetTile: null },
  };
}

function makeWorldPoint(
  verticesX: Int32Array,
  verticesY: Int32Array,
  verticesZ: Int32Array,
  modelMatrix: Float32Array,
  index: number,
): { x: number; y: number; z: number } {
  const vx = verticesX[index] ?? 0;
  const vy = verticesY[index] ?? 0;
  const vz = verticesZ[index] ?? 0;
  return {
    x: (modelMatrix[0] ?? 0) * vx + (modelMatrix[4] ?? 0) * vy + (modelMatrix[8] ?? 0) * vz + (modelMatrix[12] ?? 0),
    y: (modelMatrix[1] ?? 0) * vx + (modelMatrix[5] ?? 0) * vy + (modelMatrix[9] ?? 0) * vz + (modelMatrix[13] ?? 0),
    z: (modelMatrix[2] ?? 0) * vx + (modelMatrix[6] ?? 0) * vy + (modelMatrix[10] ?? 0) * vz + (modelMatrix[14] ?? 0),
  };
}

function visibleWorldCentroid(hitTestData: {
  verticesX: Int32Array;
  verticesY: Int32Array;
  verticesZ: Int32Array;
  indices1: Int32Array;
  indices2: Int32Array;
  indices3: Int32Array;
  faceCount: number;
  faceColors3: Int32Array | null;
  modelMatrix: Float32Array;
}): { x: number; y: number; z: number } {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (let f = 0; f < hitTestData.faceCount; f++) {
    if (hitTestData.faceColors3 && hitTestData.faceColors3[f] === -2) continue;
    for (const idx of [hitTestData.indices1[f], hitTestData.indices2[f], hitTestData.indices3[f]]) {
      const p = makeWorldPoint(
        hitTestData.verticesX,
        hitTestData.verticesY,
        hitTestData.verticesZ,
        hitTestData.modelMatrix,
        idx,
      );
      sx += p.x;
      sy += p.y;
      sz += p.z;
      count++;
    }
  }
  return { x: sx / count, y: sy / count, z: sz / count };
}

function makeDummyNpcHitTestData(centerX: number, centerY: number, topY: number, depthBias?: number): NpcHitTestData {
  return {
    verticesX: new Int32Array([-241, 241, 0]),
    verticesY: new Int32Array([topY, topY, -1]),
    verticesZ: new Int32Array([0, 0, 258]),
    verticesCount: 3,
    indices1: new Int32Array([0]),
    indices2: new Int32Array([1]),
    indices3: new Int32Array([2]),
    faceCount: 1,
    faceColors3: null,
    modelMatrix: new Float32Array([1 / 128, 0, 0, 0, 0, 0, -1 / 128, 0, 0, 1 / 128, 0, 0, centerX, centerY, 0, 1]),
    ...(depthBias !== undefined ? { depthBias } : {}),
  };
}

function worldBounds(hitTestData: NpcHitTestData): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < hitTestData.verticesCount; i++) {
    const p = makeWorldPoint(
      hitTestData.verticesX,
      hitTestData.verticesY,
      hitTestData.verticesZ,
      hitTestData.modelMatrix,
      i,
    );
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

async function openOlmRealCacheLoaders() {
  const { cache, info } = await openRealCache([0, 1, 2, 5, 7], 'pinned');
  const configIndex = cache.getIndex(2);
  const modelIndex = cache.getIndex(7);
  return {
    mapLoader: new MapLoader(cache.getIndex(5), info.revision),
    npcModelLoader: new NpcModelLoader(
      new ArchiveNpcTypeLoader(info, configIndex.getArchive(9)),
      new IndexModelLoader(modelIndex),
    ),
    locModelLoader: new LocModelLoader(
      info,
      configIndex.getArchive(6),
      modelIndex,
      configIndex.getArchive(12),
      cache.getIndex(0),
      cache.getIndex(1),
    ),
  };
}

function pickNpcAtWorldPoint(
  cam: Projection3D,
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
  resolver: NpcActorResolver,
  pt: { x: number; y: number; z: number },
  requireInView = false,
): ReturnType<typeof pickNpcsAtScreen> {
  const screen = cam.tileToScreen({ x: pt.x, y: pt.y, level: pt.z });
  if (requireInView) expect(screen).not.toBeNull();
  if (!screen) return [];
  const ray = cam.screenToRay(screen);
  if (requireInView) expect(ray).not.toBeNull();
  if (!ray) return [];
  return pickNpcsAtScreen(screen, ray, entries, cam.getViewMatrix(), cam.getProjectionMatrix(), 1280, 720, resolver);
}

describe('OlmSceneCompositor clickbox substitution', () => {
  it('binds Head to posed LOC mesh while giving Left and Right Claws full 5×5 footprint boxes', async () => {
    const engine = new SimulationEngine({ encounter: new RisenOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '1' });
    const state = engine.getState();

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));

    const dummyHead = makeDummyNpcHitTestData(40.5, 44.5, -496);
    const dummyLeft = makeDummyNpcHitTestData(40.5, 39.5, -155, 0.001);
    const dummyRight = makeDummyNpcHitTestData(40.5, 49.5, -96, 0.002);
    const dummyFire = makeDummyNpcHitTestData(33.5, 44.5, -100);

    compositor['npcInstanceManager'].getAllHitTestData = () => [
      { actorId: PRIMARY_NPC_ACTOR_ID, hitTestData: dummyHead },
      { actorId: OLM_LEFT_CLAW_ACTOR_ID, hitTestData: dummyLeft },
      { actorId: OLM_RIGHT_CLAW_ACTOR_ID, hitTestData: dummyRight },
      { actorId: 'olm-fire-1', hitTestData: dummyFire },
    ];

    // Before LOCs load, Head falls back to dummyHead while both Claws already use full 5×5 boxes.
    compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
    const preLocEntries = compositor.getAllNpcHitTestData();
    expect(preLocEntries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)?.hitTestData).toBe(dummyHead);

    const preLeft = preLocEntries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
    const preRight = preLocEntries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
    expect(preLeft?.verticesCount).toBe(8);
    expect(preLeft?.faceCount).toBe(12);
    expect(preLeft?.useBoundingBox).toBe(true);
    expect(Math.min(...Array.from(preLeft?.verticesX ?? []))).toBe(-320);
    expect(Math.max(...Array.from(preLeft?.verticesX ?? []))).toBe(320);
    expect(Math.min(...Array.from(preLeft?.verticesZ ?? []))).toBe(-320);
    expect(Math.max(...Array.from(preLeft?.verticesZ ?? []))).toBe(320);
    expect(Math.min(...Array.from(preLeft?.verticesY ?? []))).toBe(-155);
    expect(Math.max(...Array.from(preLeft?.verticesY ?? []))).toBe(0);

    expect(preRight?.verticesCount).toBe(8);
    expect(preRight?.faceCount).toBe(12);
    expect(preRight?.useBoundingBox).toBe(true);
    expect(Math.min(...Array.from(preRight?.verticesY ?? []))).toBe(-96);
    expect(Math.max(...Array.from(preRight?.verticesY ?? []))).toBe(0);

    const requested: Array<{ locId: number; modelIndex: number; rotation: number; seqId: number }> = [];
    const stubLoader = {
      setTextureLayerResolver: () => {},
      getSeqFrameLoader: () => null,
      getSeqTypeLoader: () => null,
      loadLocType: () => ({ sizeX: 5, sizeY: 8 }),
      loadAnimatedLocMeshFrames: () => undefined,
      loadAnimatedLocPartPoseFrames: (locId: number, modelIndex: number, rotation: number, seqId: number) => {
        requested.push({ locId, modelIndex, rotation, seqId });
        return {
          frames: [
            {
              // Face 0 is above ground (Y <= 0); face 1 is completely underground (Y > 0).
              verticesX: new Int32Array([-32, 32, 0, -32, 32, 0]),
              verticesY: new Int32Array([-120, -120, -10, 40, 40, 200]),
              verticesZ: new Int32Array([0, 0, 32, 0, 0, 32]),
              verticesCount: 6,
              indices1: new Int32Array([0, 3]),
              indices2: new Int32Array([1, 4]),
              indices3: new Int32Array([2, 5]),
              faceCount: 2,
              faceColors3: new Int32Array([100, 100]),
            },
          ],
        };
      },
    } as unknown as LocModelLoader;

    await compositor.loadLocs(stubLoader, []);
    compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });

    const entries = compositor.getAllNpcHitTestData();
    const headEntry = entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID);
    const leftEntry = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID);
    const rightEntry = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID);
    const fireEntry = entries.find((e) => e.actorId === 'olm-fire-1');

    expect(headEntry?.hitTestData.verticesCount).toBe(6);
    expect(headEntry?.hitTestData.useBoundingBox).toBe(false);
    // Underground face (index 1) must be marked invisible (-2); above-ground face stays visible.
    expect(Array.from(headEntry?.hitTestData.faceColors3 ?? [])).toEqual([100, -2]);

    // Claws retain full 5×5 boxes with useBoundingBox: true, original modelMatrix, and preserved depthBias.
    expect(leftEntry?.hitTestData.verticesCount).toBe(8);
    expect(leftEntry?.hitTestData.faceCount).toBe(12);
    expect(leftEntry?.hitTestData.useBoundingBox).toBe(true);
    expect(leftEntry?.hitTestData.modelMatrix).toBe(dummyLeft.modelMatrix);
    expect(leftEntry?.hitTestData.depthBias).toBe(0.001);

    expect(rightEntry?.hitTestData.verticesCount).toBe(8);
    expect(rightEntry?.hitTestData.faceCount).toBe(12);
    expect(rightEntry?.hitTestData.useBoundingBox).toBe(true);
    expect(rightEntry?.hitTestData.modelMatrix).toBe(dummyRight.modelMatrix);
    expect(rightEntry?.hitTestData.depthBias).toBe(0.002);

    // Every triangle of the claw box must be outward-wound so back-face culled overlays draw exterior faces.
    if (leftEntry) {
      const hd = leftEntry.hitTestData;
      const boxCenter = { x: 40.5, y: 39.5, z: 155 / 256 };
      for (let f = 0; f < hd.faceCount; f++) {
        const p0 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices1[f]!);
        const p1 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices2[f]!);
        const p2 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices3[f]!);
        const e1 = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
        const e2 = { x: p2.x - p0.x, y: p2.y - p0.y, z: p2.z - p0.z };
        const nx = e1.y * e2.z - e1.z * e2.y;
        const ny = e1.z * e2.x - e1.x * e2.z;
        const nz = e1.x * e2.y - e1.y * e2.x;
        const fc = {
          x: (p0.x + p1.x + p2.x) / 3 - boxCenter.x,
          y: (p0.y + p1.y + p2.y) / 3 - boxCenter.y,
          z: (p0.z + p1.z + p2.z) / 3 - boxCenter.z,
        };
        expect(nx * fc.x + ny * fc.y + nz * fc.z, `claw box face ${f} should face outward`).toBeGreaterThan(0);
      }
    }

    // Non-Olm NPCs (such as Fire Wall) keep their original hit-test data.
    expect(fireEntry?.hitTestData).toBe(dummyFire);

    // Only Head queries loadAnimatedLocPartPoseFrames (claws no longer load LOC body meshes for picking).
    expect(requested.map((r) => [r.locId, r.modelIndex, r.rotation])).toEqual([
      [OLM_HEAD_ACTIVE_LOC_ID, 0, OLM_WALL_LOC_PLACEMENTS.east.rotation],
    ]);

    // Clickbox debug overlay emits Head's 1 visible triangle (9 floats) and each claw's 12 box triangles (108 floats).
    const overlayQueue = createQueue();
    compositor.buildNpcClickboxOverlay3D(overlayQueue);
    const headOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${PRIMARY_NPC_ACTOR_ID}`,
    );
    const leftOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${OLM_LEFT_CLAW_ACTOR_ID}`,
    );
    const rightOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${OLM_RIGHT_CLAW_ACTOR_ID}`,
    );
    expect(headOverlay?.kind).toBe('mesh3d');
    if (headOverlay?.kind === 'mesh3d' && 'positions' in headOverlay) {
      expect(headOverlay.positions).toHaveLength(9);
    }
    expect(leftOverlay?.kind).toBe('mesh3d');
    if (leftOverlay?.kind === 'mesh3d' && 'positions' in leftOverlay) {
      expect(leftOverlay.positions).toHaveLength(108);
    }
    expect(rightOverlay?.kind).toBe('mesh3d');
    if (rightOverlay?.kind === 'mesh3d' && 'positions' in rightOverlay) {
      expect(rightOverlay.positions).toHaveLength(108);
    }

    compositor.dispose();
  });

  it('substitutes 5×5 claw boxes while clenched or crippled, and skips substitution when hidden or defeated', () => {
    const engine = new SimulationEngine({ encounter: new RisenOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '3' });
    const baseState = engine.getState();
    if (!isGreatOlmSnapshot(baseState.encounter)) {
      throw new Error('Expected GreatOlm snapshot');
    }

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));

    const dummyLeft = makeDummyNpcHitTestData(40.5, 39.5, -155);
    const dummyRight = makeDummyNpcHitTestData(40.5, 49.5, -96);
    compositor['npcInstanceManager'].getAllHitTestData = () => [
      { actorId: OLM_LEFT_CLAW_ACTOR_ID, hitTestData: dummyLeft },
      { actorId: OLM_RIGHT_CLAW_ACTOR_ID, hitTestData: dummyRight },
    ];

    for (const [leftState, rightState, expectLeftSub, expectRightSub] of [
      ['clenched', 'crippled', true, true],
      ['crippled', 'active', true, true],
      ['hidden', 'defeated', false, false],
      ['defeated', 'hidden', false, false],
    ] as const) {
      const nextState = {
        ...baseState,
        encounter: {
          ...baseState.encounter,
          state: {
            ...baseState.encounter.state,
            leftClaw: { ...baseState.encounter.state.leftClaw, state: leftState },
            rightClaw: { ...baseState.encounter.state.rightClaw, state: rightState },
          },
        },
      };
      compositor.build(makeRenderContext(nextState), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
      const entries = compositor.getAllNpcHitTestData();
      const leftHit = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
      const rightHit = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
      if (expectLeftSub) {
        expect(leftHit?.useBoundingBox).toBe(true);
        expect(leftHit?.verticesCount).toBe(8);
      } else {
        expect(leftHit).toBe(dummyLeft);
      }
      if (expectRightSub) {
        expect(rightHit?.useBoundingBox).toBe(true);
        expect(rightHit?.verticesCount).toBe(8);
      } else {
        expect(rightHit).toBe(dummyRight);
      }
    }

    compositor.dispose();
  });
});

const describeWithCache = skipWithoutRealCache('pinned') ? describe.skip : describe;

describeWithCache('OlmSceneCompositor real-cache clickboxes', () => {
  it(
    'gives Head its posed LOC mesh while keeping the full 5×5 square above each hand clickable on East and West walls',
    async () => {
      const { mapLoader, npcModelLoader, locModelLoader } = await openOlmRealCacheLoaders();

      for (const side of ['east', 'west'] as const) {
        const engine = new SimulationEngine({ encounter: new RisenOlmEncounter(42) });
        engine.setMechanicsConfig({ [OLM_SIDE_KEY]: side, [OLM_START_PHASE_KEY]: '1' });
        const state = engine.getState();

        const compositor = new OlmSceneCompositor();
        compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
        await compositor.loadTerrain(mapLoader);
        await compositor.loadNpc(npcModelLoader);

        // Verify static NPC height scaling in NpcInstanceManager (fallback clickboxes):
        // 7553 (hScale=25) and 7555 (hScale=40) must be shorter than 7554 (hScale=128).
        compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
        const fallbackHead = compositor['npcInstanceManager'].getHitTestData(PRIMARY_NPC_ACTOR_ID);
        const fallbackRight = compositor['npcInstanceManager'].getHitTestData(OLM_RIGHT_CLAW_ACTOR_ID);
        const fallbackLeft = compositor['npcInstanceManager'].getHitTestData(OLM_LEFT_CLAW_ACTOR_ID);
        expect(fallbackHead).not.toBeNull();
        expect(fallbackRight).not.toBeNull();
        expect(fallbackLeft).not.toBeNull();
        if (fallbackHead && fallbackRight && fallbackLeft) {
          const maxHeight = (vy: Int32Array) => Math.max(...Array.from(vy, (y) => -y));
          expect(maxHeight(fallbackHead.verticesY)).toBeGreaterThan(450);
          expect(maxHeight(fallbackLeft.verticesY)).toBeLessThan(180);
          expect(maxHeight(fallbackRight.verticesY)).toBeLessThan(120);
        }

        // Now load LOCs so OlmSceneCompositor binds Head to its animated LOC body mesh while Claws keep 5×5 boxes.
        await compositor.loadLocs(locModelLoader, []);
        compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });

        const entries = compositor.getAllNpcHitTestData();
        const headHit = entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)?.hitTestData;
        const leftHit = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
        const rightHit = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
        expect(headHit).toBeDefined();
        expect(leftHit).toBeDefined();
        expect(rightHit).toBeDefined();
        if (!headHit || !leftHit || !rightHit) return;

        // Head binds to posed LOC body mesh (hundreds of faces, per-face hit testing).
        expect(headHit.faceCount).toBeGreaterThan(500);
        expect(headHit.useBoundingBox).toBe(false);

        // Both claws bind to 8-vertex, 12-face 5×5 footprint boxes using projected-AABB hit testing.
        expect(leftHit.verticesCount).toBe(8);
        expect(leftHit.faceCount).toBe(12);
        expect(leftHit.useBoundingBox).toBe(true);
        expect(rightHit.verticesCount).toBe(8);
        expect(rightHit.faceCount).toBe(12);
        expect(rightHit.useBoundingBox).toBe(true);

        const spawns = OLM_NPC_SPAWNS[side];
        const floorZ = -getTerrainHeightInterpolated(compositor.getTerrainHeights(), 32.5, 44.5) / 128;
        const leftBounds = worldBounds(leftHit);
        const rightBounds = worldBounds(rightHit);
        expect(leftBounds.minX).toBeCloseTo(spawns.leftClaw[0], 5);
        expect(leftBounds.maxX).toBeCloseTo(spawns.leftClaw[0] + 5, 5);
        expect(leftBounds.minY).toBeCloseTo(spawns.leftClaw[1], 5);
        expect(leftBounds.maxY).toBeCloseTo(spawns.leftClaw[1] + 5, 5);
        expect(leftBounds.minZ).toBeCloseTo(floorZ, 3);
        expect(leftBounds.maxZ).toBeCloseTo(floorZ + 155 / 128, 3);

        expect(rightBounds.minX).toBeCloseTo(spawns.rightClaw[0], 5);
        expect(rightBounds.maxX).toBeCloseTo(spawns.rightClaw[0] + 5, 5);
        expect(rightBounds.minY).toBeCloseTo(spawns.rightClaw[1], 5);
        expect(rightBounds.maxY).toBeCloseTo(spawns.rightClaw[1] + 5, 5);
        expect(rightBounds.minZ).toBeCloseTo(floorZ, 3);
        expect(rightBounds.maxZ).toBeCloseTo(floorZ + 96 / 128, 3);

        const resolver: NpcActorResolver = (rawId) => {
          if (rawId === PRIMARY_NPC_ACTOR_ID) {
            return { actorId: OLM_HEAD_ACTOR_ID, npcTypeId: OLM_HEAD_NPC_ID, position: spawns.head };
          }
          if (rawId === OLM_LEFT_CLAW_ACTOR_ID) {
            return { actorId: OLM_LEFT_CLAW_ACTOR_ID, npcTypeId: OLM_LEFT_CLAW_NPC_ID, position: spawns.leftClaw };
          }
          if (rawId === OLM_RIGHT_CLAW_ACTOR_ID) {
            return { actorId: OLM_RIGHT_CLAW_ACTOR_ID, npcTypeId: OLM_RIGHT_CLAW_NPC_ID, position: spawns.rightClaw };
          }
          return null;
        };

        const wall = OLM_WALL_LOC_PLACEMENTS[side];
        const clawVisualCentroid = (locId: number, pos: Readonly<Coordinate>, seqId: number) => {
          const pose = locModelLoader.loadAnimatedLocPartPoseFrames(locId, 0, wall.rotation, seqId);
          const frame = pose?.frames[0];
          const locType = locModelLoader.loadLocType(locId);
          expect(frame).toBeDefined();
          if (!frame) throw new Error(`Missing pose frame for LOC ${locId}`);
          const faceColors3 = new Int32Array(frame.faceColors3);
          for (let f = 0; f < frame.faceCount; f++) {
            if (
              frame.verticesY[frame.indices1[f]!]! > 0 &&
              frame.verticesY[frame.indices2[f]!]! > 0 &&
              frame.verticesY[frame.indices3[f]!]! > 0
            ) {
              faceColors3[f] = -2;
            }
          }
          const placement = resolveLocPlacement({
            type: LocModelType.NORMAL,
            rotation: wall.rotation,
            sizeX: locType?.sizeX ?? 5,
            sizeY: locType?.sizeY ?? 8,
            boundaryDisplacement: DEFAULT_BOUNDARY_DISPLACEMENT,
          });
          const modelMatrix = buildLocModelMatrix({
            placement,
            localX: pos[0],
            localY: pos[1],
            terrainLocalX: pos[0],
            terrainLocalY: pos[1],
            terrainHeights: compositor.getTerrainHeights(),
            animationHeightOffset: pose?.seqType?.heightOffset ?? 0,
          });
          return visibleWorldCentroid({
            verticesX: frame.verticesX,
            verticesY: frame.verticesY,
            verticesZ: frame.verticesZ,
            indices1: frame.indices1,
            indices2: frame.indices2,
            indices3: frame.indices3,
            faceCount: frame.faceCount,
            faceColors3,
            modelMatrix,
          });
        };

        const headCenter = visibleWorldCentroid(headHit);
        const leftVisualCenter = clawVisualCentroid(OLM_LEFT_CLAW_ACTIVE_LOC_ID, wall.leftClaw, OLM_SEQS.leftClaw.idle);
        const rightVisualCenter = clawVisualCentroid(
          OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
          wall.rightClaw,
          OLM_SEQS.rightClaw.idle,
        );
        const leftBoxTopPoint = { x: spawns.leftClaw[0] + 2.5, y: spawns.leftClaw[1] + 2.5, z: floorZ + 1.0 };
        const rightBoxTopPoint = { x: spawns.rightClaw[0] + 2.5, y: spawns.rightClaw[1] + 2.5, z: floorZ + 0.5 };

        const baseYaw = side === 'east' ? 270 : 90;
        const targetX = side === 'east' ? 33.5 : 31.5;

        const cameraPoses = [
          [0, -45, 380],
          [0, -50, 320],
          [5, -35, 340],
          [-40, -35, 380],
          [40, -35, 380],
        ] as const;

        for (const [dYaw, pitch, fovScale] of cameraPoses) {
          const cam = new Projection3D(
            { width: 1280, height: 720, dpr: 1 },
            { yaw: (baseYaw + dYaw + 360) % 360, pitch, fovScale, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
          );
          const pickWorld = (pt: { x: number; y: number; z: number }) =>
            pickNpcAtWorldPoint(cam, entries, resolver, pt, true)[0]?.actorId ?? null;

          expect(pickWorld(rightVisualCenter)).toBe(OLM_RIGHT_CLAW_ACTOR_ID);
          expect(pickWorld(rightBoxTopPoint)).toBe(OLM_RIGHT_CLAW_ACTOR_ID);
          expect(pickWorld(leftVisualCenter)).toBe(OLM_LEFT_CLAW_ACTOR_ID);
          expect(pickWorld(leftBoxTopPoint)).toBe(OLM_LEFT_CLAW_ACTOR_ID);
          expect(pickWorld(headCenter)).toBe(OLM_HEAD_ACTOR_ID);
        }

        // Every single tile in each hand's 5×5 square must hit that hand, and walkable floor tiles
        // directly in front of Olm must not be stolen on either straight or angled cameras.
        const straightCam = new Projection3D(
          { width: 1280, height: 720, dpr: 1 },
          { yaw: baseYaw, pitch: -50, fovScale: 320, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
        );

        for (const [expectedId, origin] of [
          [OLM_LEFT_CLAW_ACTOR_ID, spawns.leftClaw],
          [OLM_RIGHT_CLAW_ACTOR_ID, spawns.rightClaw],
        ] as const) {
          for (let dx = 0; dx < 5; dx++) {
            for (let dy = 0; dy < 5; dy++) {
              const picked = pickNpcAtWorldPoint(
                straightCam,
                entries,
                resolver,
                { x: origin[0] + dx + 0.5, y: origin[1] + dy + 0.5, z: floorZ },
                true,
              );
              expect(picked[0]?.actorId, `${expectedId} tile (${origin[0] + dx},${origin[1] + dy}) on ${side}`).toBe(
                expectedId,
              );
            }
          }
        }

        const frontRowX = side === 'east' ? [36, 37] : [28, 29];
        for (const [dYaw, pitch, fovScale] of [
          [0, -50, 320],
          [-40, -35, 380],
          [40, -35, 380],
        ] as const) {
          const cam = new Projection3D(
            { width: 1280, height: 720, dpr: 1 },
            { yaw: (baseYaw + dYaw + 360) % 360, pitch, fovScale, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
          );
          for (const x of frontRowX) {
            for (let y = 37; y <= 51; y++) {
              const hits = pickNpcAtWorldPoint(cam, entries, resolver, { x: x + 0.5, y: y + 0.5, z: floorZ });
              expect(hits, `floor tile (${x},${y}) on ${side} wall (dYaw=${dYaw}) should not hit Olm`).toEqual([]);
            }
          }
        }

        compositor.dispose();
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'keeps all wall-pocket limbs visible and swaps to the West wall across P1->P2 rise and idle',
    async () => {
      const { mapLoader, npcModelLoader, locModelLoader } = await openOlmRealCacheLoaders();

      const compositor = new OlmSceneCompositor();
      compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
      await compositor.loadTerrain(mapLoader);
      await compositor.loadNpc(npcModelLoader);
      await compositor.loadLocs(locModelLoader, []);

      const engine = new SimulationEngine({
        encounter: new RisenOlmEncounter(42),
        startPos: [37, 48],
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics: {
          infiniteHealth: true,
          infiniteStamina: true,
          olmAttacks: false,
          olmSpecials: false,
          [OLM_SIDE_KEY]: 'east',
          [OLM_START_PHASE_KEY]: '1',
        },
        combatSeed: 42,
      });

      const opaqueVertexCount = (queue: ReturnType<OlmSceneCompositor['build']>, meshPrefix: string): number => {
        let total = 0;
        for (const cmd of queue.commands) {
          if (
            cmd.kind === 'mesh3d' &&
            'positions' in cmd &&
            cmd.positions instanceof Float32Array &&
            cmd.meshId.startsWith(meshPrefix) &&
            cmd.meshId.endsWith('-opaque')
          ) {
            total += cmd.positions.length / 3;
          }
        }
        return total;
      };

      const buildCurrent = () => {
        const state = engine.getState();
        return compositor.build(makeRenderContext(state, state.currentTick), DUMMY_PROJECTION, {
          width: 1280,
          height: 720,
          dpr: 1,
        });
      };

      // P1 East idle: all 3 animated LOCs include full limb vertices beyond empty cave walls.
      const p1Queue = buildCurrent();
      expect(
        opaqueVertexCount(
          p1Queue,
          `scene-object-loc:${OLM_HEAD_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.headNormal.idleMiddle}-`,
        ),
      ).toBeGreaterThan(4000);
      expect(
        opaqueVertexCount(p1Queue, `scene-object-loc:${OLM_LEFT_CLAW_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.leftClaw.idle}-`),
      ).toBeGreaterThan(3000);
      expect(
        opaqueVertexCount(p1Queue, `scene-object-loc:${OLM_RIGHT_CLAW_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.rightClaw.idle}-`),
      ).toBeGreaterThan(2000);

      // Defeat Right Claw first (avoids Left Claw clench), then Left Claw to trigger transition.
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick([37, 48]);
        const snap = engine.getEncounterSnapshot();
        if (isGreatOlmSnapshot(snap) && snap.state.rightClaw.state === 'defeated') break;
      }

      engine.setEquipment({
        weapon: 22978,
        shield: 12954,
        amulet: 29804,
        body: 30779,
        legs: 30781,
        hands: 22981,
      });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick([37, 40]);
        const snap = engine.getEncounterSnapshot();
        if (isGreatOlmSnapshot(snap) && snap.state.transitionTicks > 0) break;
      }
      engine.setAttackTarget(null);

      // Build compositor every tick through transition -> P2 rise (alpha-animated seqs) -> P2 idle.
      let sawTransition = false;
      let sawRising = false;
      let p2IdleQueue: ReturnType<OlmSceneCompositor['build']> | null = null;
      for (let i = 0; i < 50; i++) {
        engine.advanceTick([37, 40]);
        const queue = buildCurrent();
        const snap = engine.getEncounterSnapshot();
        expect(isGreatOlmSnapshot(snap)).toBe(true);
        if (!isGreatOlmSnapshot(snap)) break;
        if (snap.state.transitionTicks > 0) sawTransition = true;
        if (snap.state.phase === 2 && snap.state.risingTicks > 0) sawRising = true;
        // The active wall objects replace the hidden ones a tick after the parts become attackable.
        if (snap.state.phase === 2 && snap.state.risingTicks === 0 && snap.state.head.loc === 'active') {
          p2IdleQueue = queue;
          break;
        }
      }

      expect(sawTransition).toBe(true);
      expect(sawRising).toBe(true);
      expect(p2IdleQueue).not.toBeNull();
      const finalSnap = engine.getEncounterSnapshot();
      expect(isGreatOlmSnapshot(finalSnap)).toBe(true);
      if (!isGreatOlmSnapshot(finalSnap) || !p2IdleQueue) return;

      expect(finalSnap.state.phase).toBe(2);
      expect(finalSnap.state.side).toBe('west');

      // West wall carries active P2 idle limbs with full opaque geometry (no modelDataCache alpha poisoning),
      // while East wall carries empty pockets.
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_HEAD_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.headNormal.idleMiddle}-`,
        ),
      ).toBeGreaterThan(4000);
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_LEFT_CLAW_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.leftClaw.idle}-`,
        ),
      ).toBeGreaterThan(3000);
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_RIGHT_CLAW_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.rightClaw.idle}-`,
        ),
      ).toBeGreaterThan(2000);
      expect(opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_HEAD_EMPTY_LOC_ID}:10:1:-1-`)).toBeGreaterThan(0);
      expect(opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_LEFT_CLAW_EMPTY_LOC_ID}:10:1:-1-`)).toBeGreaterThan(
        0,
      );
      expect(
        opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_RIGHT_CLAW_EMPTY_LOC_ID}:10:1:-1-`),
      ).toBeGreaterThan(0);

      // Clickboxes swapped to the West spawns alongside the visible meshes.
      const entries = compositor.getAllNpcHitTestData();
      const headBounds = worldBounds(entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)!.hitTestData);
      const leftBounds = worldBounds(entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)!.hitTestData);
      const rightBounds = worldBounds(entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)!.hitTestData);
      expect(leftBounds.minX).toBeCloseTo(OLM_NPC_SPAWNS.west.leftClaw[0], 5);
      expect(leftBounds.minY).toBeCloseTo(OLM_NPC_SPAWNS.west.leftClaw[1], 5);
      expect(rightBounds.minX).toBeCloseTo(OLM_NPC_SPAWNS.west.rightClaw[0], 5);
      expect(rightBounds.minY).toBeCloseTo(OLM_NPC_SPAWNS.west.rightClaw[1], 5);
      expect(headBounds.maxX).toBeLessThan(29);

      // Posing claw rise sequences directly must likewise never corrupt subsequent idle mesh frames.
      locModelLoader.loadAnimatedLocPartPoseFrames(OLM_LEFT_CLAW_ACTIVE_LOC_ID, 0, 3, OLM_SEQS.leftClaw.rise);
      locModelLoader.loadAnimatedLocPartPoseFrames(OLM_RIGHT_CLAW_ACTIVE_LOC_ID, 0, 3, OLM_SEQS.rightClaw.rise);
      const leftIdle = locModelLoader.loadAnimatedLocMeshFrames(
        OLM_LEFT_CLAW_ACTIVE_LOC_ID,
        LocModelType.NORMAL,
        3,
        OLM_SEQS.leftClaw.idle,
      );
      const rightIdle = locModelLoader.loadAnimatedLocMeshFrames(
        OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
        LocModelType.NORMAL,
        3,
        OLM_SEQS.rightClaw.idle,
      );
      const countOpaqueVerts = (alphas: Float32Array | undefined) => {
        if (!alphas) return 0;
        let n = 0;
        for (let i = 0; i < alphas.length; i++) {
          if (alphas[i]! >= 0.999) n++;
        }
        return n;
      };
      expect(countOpaqueVerts(leftIdle?.frames[0]?.alphas)).toBeGreaterThan(3000);
      expect(countOpaqueVerts(rightIdle?.frames[0]?.alphas)).toBeGreaterThan(2000);

      compositor.dispose();
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    "poses Head's clickbox sub-model exactly as its drawn frames pose it on both rotated walls",
    async () => {
      const { locModelLoader } = await openOlmRealCacheLoaders();
      const seqId = OLM_SEQS.headNormal.attackLeft;

      for (const side of ['east', 'west'] as const) {
        const { rotation } = OLM_WALL_LOC_PLACEMENTS[side];
        const pose = locModelLoader.loadAnimatedLocPartPoseFrames(OLM_HEAD_ACTIVE_LOC_ID, 0, rotation, seqId);
        const drawn = locModelLoader.loadAnimatedLocMeshFrames(
          OLM_HEAD_ACTIVE_LOC_ID,
          LocModelType.NORMAL,
          rotation,
          seqId,
        );
        if (!pose || !drawn) throw new Error(`Missing Head frames for rotation ${rotation}`);
        expect(pose.seqType?.id).toBe(seqId);
        expect(pose.frames.length).toBeGreaterThan(1);
        expect(pose.frames).toHaveLength(drawn.frames.length);

        // Each drawn frame merges every sub-model in order and emits only non-textured faces, so its
        // leading triangles are Head's (sub-model 0) visible faces, followed by the static cave wall.
        const headSoups = pose.frames.map((frame, i) => {
          const drawnPositions = drawn.frames[i]!.mesh.positions;
          const soup: number[] = [];
          for (let f = 0; f < frame.faceCount; f++) {
            if (frame.faceColors3[f] === -2) continue;
            for (const v of [frame.indices1[f]!, frame.indices2[f]!, frame.indices3[f]!]) {
              soup.push(frame.verticesX[v]!, frame.verticesY[v]!, frame.verticesZ[v]!);
            }
          }
          expect(drawnPositions.length).toBeGreaterThan(soup.length);
          let mismatches = 0;
          for (let k = 0; k < soup.length; k++) {
            if (drawnPositions[k] !== soup[k]) mismatches++;
          }
          expect(mismatches, `rotation ${rotation} frame ${i}`).toBe(0);
          return soup;
        });

        // The comparison only means something if the sequence actually moves the head.
        expect(headSoups.some((soup) => soup.some((value, k) => value !== headSoups[0]![k]))).toBe(true);
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    "keeps Head's clickbox on the drawn model while animation smoothing tweens it",
    async () => {
      const { mapLoader, npcModelLoader, locModelLoader } = await openOlmRealCacheLoaders();
      const compositor = new OlmSceneCompositor();
      compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
      await compositor.loadTerrain(mapLoader);
      await compositor.loadNpc(npcModelLoader);
      await compositor.loadLocs(locModelLoader, []);
      const engine = new SimulationEngine({ encounter: new RisenOlmEncounter(42) });
      engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '1' });
      const state = engine.getState();

      /** Head's visible clickbox triangles and the drawn head LOC's, each as model-space corners. */
      const poseAt = (clientCycle: number, animationSmoothing: boolean) => {
        const ctx = makeRenderContext(state, state.currentTick + (clientCycle + 0.5) / 30);
        const queue = compositor.build({ ...ctx, options: { ...BASE_OPTIONS, animationSmoothing } }, DUMMY_PROJECTION, {
          width: 1280,
          height: 720,
          dpr: 1,
        });
        const drawn = queue.commands.filter(
          (command): command is NpcMesh3DCommand =>
            command.kind === 'mesh3d' && command.meshId.startsWith(`scene-object-loc:${OLM_HEAD_ACTIVE_LOC_ID}:`),
        );
        const triangles = new Set<string>();
        for (const { positions } of drawn) {
          for (let i = 0; i < positions.length; i += 9) triangles.add(positions.slice(i, i + 9).join());
        }
        const hit = compositor.getAllNpcHitTestData().find((entry) => entry.actorId === PRIMARY_NPC_ACTOR_ID);
        if (!hit) throw new Error('Expected the head to be clickable');
        const { faceCount, faceColors3, indices1, indices2, indices3, verticesX, verticesY, verticesZ } =
          hit.hitTestData;
        const clicked: string[] = [];
        for (let f = 0; f < faceCount; f++) {
          if (faceColors3?.[f] === -2) continue;
          clicked.push(
            [indices1[f]!, indices2[f]!, indices3[f]!]
              .flatMap((v) => [verticesX[v], verticesY[v], verticesZ[v]])
              .join(),
          );
        }
        return { meshIds: drawn.map((command) => command.meshId), triangles, clicked };
      };

      const tweened = [1, 2, 3, 4, 5, 6, 7, 8].map((cycle) => poseAt(cycle, true));
      expect(tweened.some(({ meshIds }) => meshIds.some((id) => id.includes('-tween-')))).toBe(true);
      expect(new Set(tweened.map(({ clicked }) => clicked.join(';'))).size).toBeGreaterThan(2);
      for (const { clicked, triangles } of tweened) {
        expect(clicked.length).toBeGreaterThan(500);
        expect(clicked.filter((triangle) => !triangles.has(triangle))).toEqual([]);
      }
      const off = poseAt(3, false);
      expect(off.meshIds.some((id) => id.includes('-tween-'))).toBe(false);
      expect(off.clicked.filter((triangle) => !off.triangles.has(triangle))).toEqual([]);
      compositor.dispose();
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe('OlmSceneCompositor stale cues', () => {
  it("drops the cues of a fight a phase chip replaced, and the hazards' at the head's death but not its autos", () => {
    const engine = new SimulationEngine({ encounter: new RisenOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '3' });
    const compositor = new OlmSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    expect(filterOf()).toBeUndefined();
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-life-siphon' });
    engine.advanceTick([33, 44]);
    // The P1 chip between ticks 1 and 2: the siphon's pools (1363), already handed to the cue player, go.
    engine.applyBossHpPreset(800, '1');
    const afterJump = filterOf()!;
    expect(afterJump(OLM_SPOTANIMS.lifeSiphonPool, 1)).toBe(false);
    expect(afterJump(OLM_SPOTANIMS.magicAuto, 1)).toBe(false);
    expect(afterJump(OLM_SPOTANIMS.lifeSiphonPool, 2)).toBe(true);

    engine.applyBossHpPreset(800, 'head');
    engine.advanceTick([33, 44]);
    engine.setBossHp(0);
    engine.advanceTick([33, 44]);
    const afterDeath = filterOf()!;
    expect(afterDeath(OLM_SPOTANIMS.fallingCrystal, 2)).toBe(false);
    expect(afterDeath(OLM_SPOTANIMS.magicAuto, 2)).toBe(true);
    expect(afterDeath(OLM_SPOTANIMS.exitCrystalShatter, 2)).toBe(true);
  });

  it('paints the 2D hazard overlay of a recording made before the Acid phase, which lacks its fields', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { acidPools, acidDripTicks, element, ...older } = state.encounter.state;
    const compositor = new OlmSceneCompositor();
    // The pool's tile, [32, 44], painted as a 2D polygon from its south-west corner.
    const poolPolygons = (frame: typeof state) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, frame, 0, true, {});
      return queue.commands.filter(
        (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === 320 && cmd.points[0]?.y === 440,
      );
    };
    expect(acidPools).toHaveLength(1);
    expect(poolPolygons(state)).toHaveLength(1);
    expect(poolPolygons({ ...state, encounter: { ...state.encounter, state: older } })).toEqual([]);
    compositor.dispose();
  });

  it('paints the 2D hazard overlay of a recording made before the Flame phase, which lacks its fields', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { flameWalls, burnTicksRemaining, ...older } = state.encounter.state;
    const compositor = new OlmSceneCompositor();
    // The corridor tile the player stands on, [32, 44], painted as a 2D polygon from its south-west corner.
    const corridorPolygons = (frame: typeof state) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, frame, 0, true, {});
      return queue.commands.filter(
        (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === 320 && cmd.points[0]?.y === 440,
      );
    };
    expect(flameWalls).toEqual([{ corridorY: 44 }]);
    expect(burnTicksRemaining).toBe(0);
    expect(corridorPolygons(state)).toHaveLength(1);
    expect(corridorPolygons({ ...state, encounter: { ...state.encounter, state: older } })).toEqual([]);
    compositor.dispose();
  });

  it('paints the 2D hazard overlay of a recording made before the Crystal phase, which lacks its fields', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
    for (let t = 0; t < 5; t++) engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { crystalBombs, ...older } = state.encounter.state;
    expect(crystalBombs).toHaveLength(1);
    const [bomb] = crystalBombs ?? [];
    const compositor = new OlmSceneCompositor();
    // The landed bomb's tile, painted as a 2D polygon from its south-west corner.
    const bombPolygons = (frame: typeof state) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, frame, 0, true, {});
      return queue.commands.filter(
        (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === bomb.x * 10 && cmd.points[0]?.y === bomb.y * 10,
      );
    };
    expect(bombPolygons(state)).toHaveLength(1);
    expect(bombPolygons({ ...state, encounter: { ...state.encounter, state: older } })).toEqual([]);
    compositor.dispose();
  });

  it('reads a frame from a replayVersion 1 or 2 recording, before the specials, as one without hazards', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1', olmShowFov: true },
    });
    engine.advanceTick([32, 44]);
    const current = engine.getState();
    const recorded = asReplayVersion1Frame(current);
    const compositor = new OlmSceneCompositor();
    // No cue cut: every cue plays.
    expect(compositor['encounterEffectFilter'](recorded)).toBeUndefined();
    const overlays = (frame: typeof current) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, frame, 0, true, {});
      return queue.commands;
    };
    // The Head's FOV, which the frame still carries.
    expect(overlays(current).length).toBeGreaterThan(0);
    expect(overlays(recorded)).toEqual(overlays(current));
    compositor.dispose();
  });

  it.each([
    ['east', [28, 40], [27, 40], 1],
    ['west', [37, 48], [38, 48], 1],
    ['east', [37, 48], [38, 48], 0],
    ['west', [28, 40], [27, 40], 0],
  ] as const)('on the %s side, from %j, paints the alcove %j on the 2D Flame corridor %i times: only the active Shadow alcove', (side, stand, alcove, painted) => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [...stand],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: side, olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([...stand]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    expect(state.encounter.state.flameWalls).toEqual([{ corridorY: stand[1] }]);
    const compositor = new OlmSceneCompositor();
    const queue = createQueue();
    compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, state, 0, true, {});
    const at = ([x, y]: readonly [number, number]) =>
      queue.commands.filter(
        (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === x * 10 && cmd.points[0]?.y === y * 10,
      );
    expect(at(stand)).toHaveLength(1);
    expect(at(alcove)).toHaveLength(painted);
    compositor.dispose();
  });

  it("paints the Flame corridor and the Head's FOV from the arena's floor without rebuilding the arena", () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'east', olmStartPhase: '1', olmShowFov: true },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    expect(state.encounter.state.flameWalls).toEqual([{ corridorY: 44 }]);
    const compositor = new OlmSceneCompositor();
    const tilesOf = (meshKeyFill: { readonly a: number }) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, state, 0, true, {});
      return queue.commands.flatMap((cmd) =>
        cmd.kind === 'poly2d' && cmd.fill && 'a' in cmd.fill && cmd.fill.a === meshKeyFill.a
          ? [`${cmd.points[0]!.x / 10},${cmd.points[0]!.y / 10}`]
          : [],
      );
    };
    vi.mocked(buildOlmArenaConfig).mockClear();
    const floor = new Set(buildOlmArenaConfig('east').walkableTiles);
    // The corridor (alpha 0.24) is every floor tile of its row; the FOV (alpha 0.11) every floor tile in it.
    expect(new Set(tilesOf({ a: 0.24 }))).toEqual(new Set([...floor].filter((key) => key.endsWith(',44'))));
    const { headDirection } = state.encounter.state;
    const inFov = [...floor].filter((key) => {
      const [x, y] = key.split(',').map(Number);
      return isInOlmFov(headDirection, 'east', [x!, y!]);
    });
    expect(inFov.length).toBeGreaterThan(0);
    expect(new Set(tilesOf({ a: 0.11 }))).toEqual(new Set(inFov));
    // Once above, for the expectation; never by the overlays.
    expect(buildOlmArenaConfig).toHaveBeenCalledTimes(1);
    compositor.dispose();
  });

  it('paints the 2D Flame corridor under a crystal burst on the same tile', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    engine.advanceTick([32, 44]);
    const compositor = new OlmSceneCompositor();
    const queue = createQueue();
    compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, engine.getState(), 0, true, {});
    const onTile = queue.commands.filter(
      (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === 320 && cmd.points[0]?.y === 440,
    );
    // Same z, so queue order decides: the corridor tint (alpha 0.24) first, the burst (0.28) over it.
    expect(onTile.map((cmd) => (cmd.kind === 'poly2d' && cmd.fill && 'a' in cmd.fill ? cmd.fill.a : null))).toEqual([
      0.24, 0.28,
    ]);
    compositor.dispose();
  });

  it('paints a Crystal Bomb over the 2D Flame corridor on the same tile', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    // A landed bomb on the corridor tile [32, 44] (where a cast's tile falls is the encounter's business).
    const withBomb = {
      ...state,
      encounter: {
        ...state.encounter,
        state: { ...state.encounter.state, crystalBombs: [{ x: 32, y: 44, ticksRemaining: 5 }] },
      },
    };
    const compositor = new OlmSceneCompositor();
    const queue = createQueue();
    compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, withBomb, 0, true, {});
    const onTile = queue.commands.filter(
      (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === 320 && cmd.points[0]?.y === 440,
    );
    // Same z, so queue order decides: the corridor tint (alpha 0.24) first, the bomb (0.34) over it.
    expect(onTile.map((cmd) => (cmd.kind === 'poly2d' && cmd.fill && 'a' in cmd.fill ? cmd.fill.a : null))).toEqual([
      0.24, 0.34,
    ]);
    compositor.dispose();
  });
});

describe('OlmSceneCompositor falling-crystal shake', () => {
  /** The ticks whose middle the camera shakes on, and the waves' ticks, while `step` runs `ticks` ticks. */
  const recordShakes = (engine: SimulationEngine, ticks: number, step: () => void) => {
    const compositor = new OlmSceneCompositor();
    const shakes: number[] = [];
    const waves: number[] = [];
    for (let i = 0; i < ticks; i++) {
      step();
      const state = engine.getState();
      if (compositor.getCutsceneFrame(state, state.currentTick + 0.5)?.orbitShake) shakes.push(state.currentTick);
      const ambient = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.fallingCrystal).filter(
        (proj) => proj.startDelayCycles === 0,
      );
      if (ambient.length > 0) waves.push(state.currentTick);
    }
    compositor.dispose();
    return { shakes, waves };
  };
  const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

  it("shakes from a transition's first wave to its rise, on the last wave's tick, as cam_reset ends it", () => {
    const mechanics = { olmAttacks: true, olmSpecials: false, olmMageHandDead: true };
    const engine = createOlmHazardEngine(mechanics, [37, 40], 86);
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    for (let i = 0; i < 400 && olmState(engine).transitionTicks === 0; i++) engine.advanceTick([37, 40]);
    expect(olmState(engine).transitionTicks).toBeGreaterThan(0);
    engine.setAttackTarget(null);
    // The waves need Special Attacks on.
    engine.setMechanicsConfig({
      infiniteHealth: true,
      infiniteStamina: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
      olmSpecials: true,
    });
    let fall = -1;
    const { shakes, waves } = recordShakes(engine, 50, () => {
      engine.advanceTick([37, 40]);
      const events = engine.getLastTickEvents();
      if (events.some((ev) => ev.type === OLM_PHASE_ANIM_EVENT && ev.kind === 'fall')) fall = engine.currentTick;
    });
    expect(fall).toBeGreaterThan(0);
    // RSProx: a cam_shake on each wave, fall + 6 through the rise at fall + 34, and cam_reset on the rise.
    expect(waves).toEqual(Array.from({ length: 15 }, (_, i) => fall + 6 + 2 * i));
    expect(shakes).toEqual(range(fall + 6, fall + 34));
  });

  it("shakes through the Head Phase's waves and stops at the head's death", () => {
    const preset = buildGreatOlmControls().bossHpPresets?.find((candidate) => candidate.label === 'Head');
    if (!preset) throw new Error('No Head chip');
    const engine = createOlmHazardEngine({ olmAttacks: true }, [33, 44], 7);
    for (let t = 1; t <= 6; t++) engine.advanceTick([33, 44]);
    engine.applyAction({ type: 'applyBossHpPreset', hp: preset.hp, phase: preset.phase });
    const before = recordShakes(engine, 16, () => engine.advanceTick([33, 44]));
    expect(before.waves.length).toBeGreaterThan(4);
    const end = engine.currentTick + 1;
    expect(before.shakes).toEqual(range(before.waves[0]!, end));
    engine.setBossHp(0);
    const after = recordShakes(engine, 6, () => engine.advanceTick([33, 44]));
    expect(olmState(engine).isComplete).toBe(true);
    expect(after).toEqual({ shakes: [], waves: [] });
  });

  it("offsets the eye by the wave's shake, in world units, without a fade or a scripted view", () => {
    const engine = createOlmHazardEngine({ olmSide: 'west' }, [32, 44]);
    const state = engine.getState();
    const olm = state.encounter;
    if (!isGreatOlmSnapshot(olm)) throw new Error('not a Great Olm snapshot');
    const withCrystals = (transitionTicks: number, ticksRemaining: readonly number[]) => ({
      ...state,
      encounter: {
        ...olm,
        state: {
          ...olm.state,
          transitionTicks,
          fallingCrystals: ticksRemaining.map((left, i) => ({ id: `fall-${i}`, x: 32, y: 44, ticksRemaining: left })),
        },
      },
    });
    const compositor = new OlmSceneCompositor();
    // A targeted crystal (2 ticks to go at most) shakes nothing, nor a wave's crystal outside a transition.
    expect(compositor.getCutsceneFrame(withCrystals(20, [2, 1]), state.currentTick + 0.5)).toBeNull();
    expect(compositor.getCutsceneFrame(withCrystals(0, [4]), state.currentTick + 0.5)).toBeNull();
    // Nor a recording's frame from before the hazards.
    expect(compositor.getCutsceneFrame(asReplayVersion1Frame(withCrystals(20, [4])), state.currentTick)).toBeNull();

    const frame = withCrystals(20, [4, 2]);
    const offsets = Array.from({ length: 30 }, (_, cycle) => {
      const presentationTick = state.currentTick + cycle / 30;
      const shake = olmCameraShake(olmPresentationState(frame.encounter.state), state.currentTick, presentationTick);
      if (!shake) throw new Error('no shake');
      expect(compositor.getCutsceneFrame(frame, presentationTick)).toEqual({
        fadeOpacity: 0,
        camera: null,
        orbitShake: { x: shake[0] / 128, y: shake[2] / 128, z: -shake[1] / 128 },
      });
      return shake;
    });
    // Within the largest random, 5, on each axis; a fresh offset each client cycle, the same on a replay.
    expect(offsets.flat().every((unit) => Math.abs(unit) <= 5)).toBe(true);
    expect(new Set(offsets.map((offset) => offset.join())).size).toBeGreaterThan(1);
    expect(compositor.getCutsceneFrame(frame, state.currentTick + 0.5)).toEqual(
      compositor.getCutsceneFrame(frame, state.currentTick + 0.5),
    );
    compositor.dispose();
  });
});

// Head bar types come from the render config by NPC type, not from loaded models: the 2D view syncs
// no NPC instances, and a 3D scene can lack a model.
describe('OlmSceneCompositor head bars', () => {
  it.each([
    '2d',
    '3d',
  ] as const)("draws the head's type 20 bar and a downed claw's gradual type 8 timer in %s without models", (renderMode) => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(1),
      mechanics: { olmSide: 'east', olmStartPhase: '3', olmAttacks: false },
    });
    const state = engine.getState();
    const timer = {
      ...state.npcs.find((npc) => npc.id === OLM_HEAD_ACTOR_ID)!,
      id: OLM_LEFT_CLAW_REGEN_ACTOR_ID,
      npcTypeId: OLM_LEFT_CLAW_REGEN_NPC_ID,
      alwaysShowHealthBar: true,
      healthBarVitals: { hp: 15, maxHp: 30 },
      history: new Map(),
    };
    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
    try {
      const queue = compositor.build(
        {
          ...makeRenderContext({ ...state, npcs: [...state.npcs, timer] }, state.currentTick + 0.5),
          options: { ...BASE_OPTIONS, renderMode },
          events: [
            {
              type: 'hitsplat_spawned',
              eventId: 1,
              tick: state.currentTick,
              targetId: OLM_HEAD_ACTOR_ID,
              amount: 10,
              hitsplatType: 'damage',
            },
          ],
        },
        DUMMY_PROJECTION,
        { width: 800, height: 600, dpr: 1 },
      );

      const bars = new Map(queue.healthBars?.map((bar) => [bar.key, bar]));
      expect(bars.get(`npc-healthbar-${OLM_HEAD_ACTOR_ID}`)).toMatchObject({
        width: 120,
        frontUrl: '/assets/ui/healthbar/default_front_120px.png',
      });
      const claw = bars.get(`npc-healthbar-${OLM_LEFT_CLAW_REGEN_ACTOR_ID}`);
      expect(claw).toMatchObject({ width: 100, height: 5, frontUrl: '/assets/ui/headbar-olm-timer-front.png' });
      expect(claw?.ratio).toBeCloseTo(15.5 / 30, 9);
    } finally {
      compositor.dispose();
    }
  });
});

describe('OlmSceneCompositor Deep Burn flame', () => {
  /** One frame per effect: an opaque and a translucent part, named `effect-<id>-opaque|translucent`. */
  function installLayeredSpotAnims(compositor: OlmSceneCompositor, spotAnimIds: readonly number[]): void {
    for (const spotAnimId of spotAnimIds) {
      const part = (layer: 'opaque' | 'translucent') => ({
        meshId: `effect-${spotAnimId}-${layer}`,
        materialId: 'osrs-npc',
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]),
        perVertexHslColors: new Float32Array(3),
        perVertexAlphas: new Float32Array(3).fill(layer === 'opaque' ? 1 : 0.5),
        ...(layer === 'opaque'
          ? { depth: 'readwrite' as const }
          : { depth: 'read' as const, blend: 'normal' as const }),
      });
      compositor['spotAnimRenderer']['meshCache'].set(spotAnimId, {
        static: [],
        frames: [[part('opaque'), part('translucent')]],
        frameLengths: [60],
        frameStep: -1,
        heightOffset: 0,
      });
    }
  }

  it('draws the burn on the player over the player, every part of it, and no other graphic', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(1),
      startPos: [35, 44],
      mechanics: { olmSide: 'east', olmStartPhase: '1', olmAttacks: false },
    });
    engine.advanceTick([35, 44]);
    const state = engine.getState();
    const player = { kind: 'attached', actorId: 'player' } as const;
    const events = new TickEvents();
    events.setTick(state.currentTick);
    // As the encounter emits them: a Deep Burn pulse (`stepDeepBurn`), a landed siphon's graphic on
    // the player and a siphon pool on a tile.
    emitEncounterVisual(events, {
      animations: [],
      projectiles: [],
      graphics: [
        { spotAnimId: OLM_SPOTANIMS.burnSpot, target: player, delayCycles: 0, height: 110 },
        { spotAnimId: OLM_SPOTANIMS.lifeSiphonHit, target: player, delayCycles: 0, height: 124 },
        {
          spotAnimId: OLM_SPOTANIMS.lifeSiphonPool,
          target: { kind: 'tile', position: [33, 44] },
          delayCycles: 0,
          height: 0,
        },
      ],
    });
    const compositor = new OlmSceneCompositor();
    installLayeredSpotAnims(compositor, [
      OLM_SPOTANIMS.burnSpot,
      OLM_SPOTANIMS.lifeSiphonHit,
      OLM_SPOTANIMS.lifeSiphonPool,
    ]);
    try {
      const queue = compositor.build(
        { ...makeRenderContext(state, state.currentTick + 0.5), events: events.flush() },
        DUMMY_PROJECTION,
        { width: 800, height: 600, dpr: 1 },
      );

      const drawn = queue.commands.flatMap((command) => {
        const effect = command.kind === 'mesh3d' ? /^effect-(\d+)-(\w+)$/.exec(command.meshId) : null;
        return effect && command.kind === 'mesh3d'
          ? [{ spotAnimId: Number(effect[1]), part: effect[2], drawOverActor: command.drawOverActor ?? false }]
          : [];
      });
      const byEffect = (left: (typeof drawn)[number], right: (typeof drawn)[number]) =>
        left.spotAnimId - right.spotAnimId || left.part.localeCompare(right.part);
      expect(drawn.sort(byEffect)).toEqual([
        { spotAnimId: OLM_SPOTANIMS.lifeSiphonHit, part: 'opaque', drawOverActor: false },
        { spotAnimId: OLM_SPOTANIMS.lifeSiphonHit, part: 'translucent', drawOverActor: false },
        { spotAnimId: OLM_SPOTANIMS.burnSpot, part: 'opaque', drawOverActor: true },
        { spotAnimId: OLM_SPOTANIMS.burnSpot, part: 'translucent', drawOverActor: true },
        { spotAnimId: OLM_SPOTANIMS.lifeSiphonPool, part: 'opaque', drawOverActor: false },
        { spotAnimId: OLM_SPOTANIMS.lifeSiphonPool, part: 'translucent', drawOverActor: false },
      ]);
    } finally {
      compositor.dispose();
    }
  });

  it('leaves floor tile graphics to the ground rule, raised ones unbiased, and the floor bias on the sunken douse splashes', () => {
    const compositor = new OlmSceneCompositor();
    const tile = { kind: 'tile', position: [33, 44] } as { kind: 'tile'; position: [number, number] };
    try {
      const style = (cue: Partial<EncounterGraphicCue>) =>
        compositor['encounterGraphicStyle']({ spotAnimId: 1, target: tile, delayCycles: 0, height: 0, ...cue });
      expect(style({ spotAnimId: OLM_SPOTANIMS.lifeSiphonPool })).toBeUndefined();
      for (const [spotAnimId, height] of [
        [OLM_SPOTANIMS.fallingCrystalShatter, 20],
        [OLM_SPOTANIMS.targetedCrystalShatter, 10],
        [OLM_SPOTANIMS.crystalBombExplode, 40],
        // Water Strike's douse splash, sent 32 up, only touches the floor.
        [95, 32],
      ]) {
        expect(style({ spotAnimId, height })).toBeUndefined();
      }
      // The other douse splashes reach under the floor from 32 up.
      for (const spotAnimId of [122, 137, 163, 1460]) {
        expect(style({ spotAnimId, height: 32 })).toEqual({ depthBias: FLOOR_EFFECT_DEPTH_BIAS });
      }
      expect(
        style({ spotAnimId: OLM_SPOTANIMS.burnSpot, target: { kind: 'attached', actorId: 'player' }, height: 110 }),
      ).toEqual({ drawOverActor: true });
    } finally {
      compositor.dispose();
    }
  });

  // Why the burn needs `drawOverActor` at all: on the cache it is a quarter-scale flame at chest height
  // that the player's body encloses, a model of higher render priority than the player's.
  it.skipIf(skipWithoutRealCache('pinned'))(
    'is a flame inside the torso of a player in the Olm mage set, of higher render priority',
    async () => {
      const { cache, info } = await openRealCache([2, 7], 'pinned');
      const config = cache.getIndex(2);
      const models = new IndexModelLoader(cache.getIndex(7));
      const flame = new SpotAnimModelLoader(
        new ArchiveSpotAnimTypeLoader(info, config.getArchive(13)),
        models,
      ).loadSpotAnimModelData(OLM_SPOTANIMS.burnSpot)?.model;
      const body = new PlayerModelLoader(
        new ArchiveObjTypeLoader(info, config.getArchive(10)),
        new ArchiveIdentKitLoader(info, config.getArchive(3)),
        models,
      ).loadPlayerModel(DEFAULT_PLAYER_CONFIG.appearance, {
        head: 21018, // Ancestral hat
        cape: 21791, // Imbued saradomin cape
        body: 21021, // Ancestral robe top
        legs: 21024, // Ancestral robe bottom
      })?.mergedModel;
      if (!flame || !body) throw new Error('Missing the flame or the player model');
      expect([flame.priority, body.priority]).toEqual([11, 10]);
      // Every flame vertex, raised by the pulse's height 110, lies within the body's horizontal extent
      // within 10 units of its own height (model -Y is up).
      const outside: number[] = [];
      for (let vertex = 0; vertex < flame.verticesCount; vertex++) {
        const height = 110 - (flame.verticesY[vertex] ?? 0);
        const near = Array.from({ length: body.verticesCount }, (_, index) => index).filter(
          (index) => Math.abs(-(body.verticesY[index] ?? 0) - height) <= 10,
        );
        const xs = near.map((index) => body.verticesX[index] ?? 0);
        const zs = near.map((index) => body.verticesZ[index] ?? 0);
        const x = flame.verticesX[vertex] ?? 0;
        const z = flame.verticesZ[vertex] ?? 0;
        if (x < Math.min(...xs) || x > Math.max(...xs) || z < Math.min(...zs) || z > Math.max(...zs))
          outside.push(vertex);
      }
      expect(outside).toEqual([]);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe('OlmSceneCompositor Douse', () => {
  it.each([
    // Strike: a cast graphic on the player, a projectile and an impact (93, 94, 95).
    { spell: 'Water Strike', runes: WATER_STRIKE_RUNES, spellbook: 'standard', drawn: [93, 94, 95] },
    // Blitz: a cast graphic and an impact, no projectile (366, 363).
    { spell: 'Ice Blitz', runes: ICE_BLITZ_RUNES, spellbook: 'ancient', drawn: [363, 366] },
  ] as const)('draws every effect of a $spell douse from the scene it loads', async ({ runes, spellbook, drawn }) => {
    // Walls on rows 39 and 41 around the player on [32, 40]; the Fire above is beside them.
    const engine = createOlmHazardEngine({}, [32, 40], 32);
    carryItems(engine, runes, spellbook);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    const fireAbove = () =>
      engine
        .getState()
        .npcs.find((npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID && npc.position[0] === 32 && npc.position[1] === 41);
    for (let tick = 0; tick < 8 && !fireAbove(); tick++) engine.advanceTick([32, 40]);
    const fire = fireAbove();
    if (!fire) throw new Error('No Fire on [32, 41]');

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
    // Whatever the scene asks to load, it gets a synthetic effect: what it never asks for stays unloaded.
    vi.spyOn(compositor['spotAnimRenderer'], 'loadById').mockImplementation((_loader, id) =>
      installSyntheticSpotAnims(compositor, [id]),
    );
    await compositor.loadSpotAnims({} as SpotAnimModelLoader);
    const seen = new Set<number>();
    try {
      engine.applyAction({ type: 'npcInteraction', targetId: fire.id });
      for (let step = 0; step < 4; step++) {
        engine.advanceTick([32, 40]);
        const events = engine.getLastTickEvents();
        const tick = engine.getState().currentTick;
        for (let cycle = 0; cycle < 30; cycle++) {
          const queue = compositor.build(
            { ...makeRenderContext(engine.getState(), tick + cycle / 30), events },
            DUMMY_PROJECTION,
            { width: 800, height: 600, dpr: 1 },
          );
          for (const { spotAnimId } of observeScene(compositor, queue).effects) seen.add(spotAnimId);
        }
      }
      expect([...seen].sort((a, b) => a - b)).toEqual(drawn);
    } finally {
      compositor.dispose();
    }
  });

  it.each([
    { fire: [32, 41] as Coordinate },
    { fire: [32, 39] as Coordinate },
    { fire: [33, 41] as Coordinate },
    { fire: [31, 39] as Coordinate },
  ])('turns the cast graphic and the projectile of a douse of $fire toward it', async ({ fire }) => {
    const player: Coordinate = [32, 40];
    const engine = createOlmHazardEngine({}, player, 32);
    carryItems(engine, WATER_STRIKE_RUNES, 'standard');
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    const fireNpc = () =>
      engine
        .getState()
        .npcs.find(
          (npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID && npc.position[0] === fire[0] && npc.position[1] === fire[1],
        );
    for (let tick = 0; tick < 8 && !fireNpc(); tick++) engine.advanceTick(player);
    const target = fireNpc();
    if (!target) throw new Error(`No Fire on ${fire}`);

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
    vi.spyOn(compositor['spotAnimRenderer'], 'loadById').mockImplementation((_loader, id) =>
      installSyntheticSpotAnims(compositor, [id]),
    );
    await compositor.loadSpotAnims({} as SpotAnimModelLoader);
    // Each drawn frame's horizontal facing of the model's front (its local -Z), as a unit vector.
    const facings = new Map<number, [number, number][]>();
    try {
      engine.applyAction({ type: 'npcInteraction', targetId: target.id });
      for (let step = 0; step < 4; step++) {
        engine.advanceTick(player);
        const events = engine.getLastTickEvents();
        const tick = engine.getState().currentTick;
        for (let cycle = 0; cycle < 30; cycle++) {
          const queue = compositor.build(
            { ...makeRenderContext(engine.getState(), tick + cycle / 30), events },
            DUMMY_PROJECTION,
            { width: 800, height: 600, dpr: 1 },
          );
          for (const command of queue.commands) {
            const effect = command.kind === 'mesh3d' && /^effect-(\d+)-f\d+$/.exec(command.meshId);
            if (!effect || command.kind !== 'mesh3d') continue;
            const m = command.modelMatrix;
            const length = Math.hypot(m[8], m[9]);
            const id = Number(effect[1]);
            facings.set(id, [...(facings.get(id) ?? []), [-m[8] / length, -m[9] / length]]);
          }
        }
      }
    } finally {
      compositor.dispose();
    }
    const dx = fire[0] - player[0];
    const dy = fire[1] - player[1];
    const toward: [number, number] = [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)];
    const castFacings = facings.get(93) ?? [];
    const flightFacings = facings.get(94) ?? [];
    expect(castFacings.length).toBeGreaterThan(0);
    expect(flightFacings.length).toBeGreaterThan(0);
    // The player has turned to the Fire by the cast, so its graphic faces it from the first frame.
    for (const facing of [...castFacings, ...flightFacings]) {
      expect(facing[0]).toBeCloseTo(toward[0], 6);
      expect(facing[1]).toBeCloseTo(toward[1], 6);
    }
  });
});
