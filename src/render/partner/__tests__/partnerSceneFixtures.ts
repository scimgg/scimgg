import type { SimulationState } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import type { NpcMesh3DCommand, RenderCommand, RenderQueue } from '../../core/commands';
import { fakeAnimationSystem, fakePlayerModelLoader } from '../../ghost/__tests__/ghostFixtures';
import { SceneCompositor } from '../../scene/SceneCompositor';
import type { RenderContext } from '../../scene/types';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x * 10, y: tile.y * 10 }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: (tile) => [
    { x: tile.x * 10, y: tile.y * 10 },
    { x: tile.x * 10 + 10, y: tile.y * 10 },
    { x: tile.x * 10 + 10, y: tile.y * 10 + 10 },
    { x: tile.x * 10, y: tile.y * 10 + 10 },
  ],
};
const viewport = { width: 800, height: 600, dpr: 1 };

export function context(
  state: SimulationState,
  progress: number,
  overrides: Partial<RenderContext> = {},
): RenderContext {
  return {
    simulationState: state,
    events: [],
    options: {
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
    },
    interaction: { hoveredTile: null, targetTile: null },
    interpolatedTick: state.currentTick + progress,
    frameDeltaMs: 16,
    speedMultiplier: 1,
    timeline: { timelineKey: 'live', paused: false },
    ...overrides,
  };
}

export const in2D = (state: SimulationState, progress: number, overrides: Partial<RenderContext> = {}) => {
  const base = context(state, progress, overrides);
  return { ...base, options: { ...base.options, renderMode: '2d' as const } };
};

export async function loadedScene() {
  const scene = new SceneCompositor();
  const loader = fakePlayerModelLoader();
  scene.setAnimationSystem(fakeAnimationSystem());
  await scene.loadPlayer(loader);
  loader.loadPlayerModel.mockClear();
  const draw = (ctx: RenderContext) => scene.build(ctx, projection, viewport);
  return { scene, loader, draw };
}

export const isMesh = (command: RenderCommand): command is NpcMesh3DCommand => command.kind === 'mesh3d';
export const bodyOf = (queue: RenderQueue, id: string) =>
  queue.commands.filter(isMesh).filter((command) => command.meshId.startsWith(`partner-player-${id}-`));
