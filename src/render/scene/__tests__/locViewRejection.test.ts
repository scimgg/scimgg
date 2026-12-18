// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import type { Projection2D } from '../../core/camera';
import { createProjection3D } from '../../projections/Projection3D';
import { SceneCompositor } from '../SceneCompositor';
import type { RenderContext } from '../types';

const flat: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x, y: tile.y }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};

describe('SceneCompositor hands the LOCs the camera it draws with', () => {
  let scene: SceneCompositor | undefined;

  afterEach(() => {
    scene?.dispose();
    scene = undefined;
    vi.restoreAllMocks();
  });

  function build(projection: Projection2D, renderMode: '2d' | '3d') {
    scene = new SceneCompositor();
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
    const renderLocs = vi.spyOn(scene['locRenderer'], 'renderLocs');
    const state = new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState();
    const context: RenderContext = {
      simulationState: { ...state, currentTick: 5 },
      events: [],
      options: {
        renderMode,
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
      },
      interaction: { hoveredTile: null, targetTile: null },
      interpolatedTick: 5,
      speedMultiplier: 1,
    };
    scene.build(context, projection, { width: 800, height: 600, dpr: 1 });
    return renderLocs;
  }

  it('passes the 3D camera itself, and no camera for a projection that is none', () => {
    const camera = createProjection3D({ width: 800, height: 600, dpr: 1 }, { targetX: 30.5, targetY: 30.5 });

    const withCamera = build(camera, '3d');
    expect(withCamera).toHaveBeenCalledOnce();
    expect(withCamera.mock.lastCall?.[1]).toBe(camera);

    const withoutCamera = build(flat, '3d');
    expect(withoutCamera).toHaveBeenCalledOnce();
    expect(withoutCamera.mock.lastCall?.[1]).toBeNull();

    expect(build(camera, '2d')).not.toHaveBeenCalled();
  });
});
