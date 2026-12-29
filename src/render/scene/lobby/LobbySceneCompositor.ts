import { LOBBY_BOSS_NPCS } from '../../../encounters/lobby/metadata';
import type { OverlayTypeLoader, UnderlayTypeLoader } from '../../../rs/config/flotype/FloTypeLoader';
import type { LocationData, LocTypeInfoLoader, MapLoader, MapSquareData } from '../../../rs/map/MapLoader';
import { DEFAULT_ENTITY_HIDER_OPTIONS } from '../../../types/entityHider';
import type { NpcSnapshot } from '../../../types/simulation';
import { DEFAULT_TILE_INDICATOR_CONFIG } from '../../../types/tileIndicators';
import type { Projection2D, Viewport } from '../../core/camera';
import type { Mesh3DCommand, RenderQueue } from '../../core/commands';
import { SceneCompositor } from '../SceneCompositor';
import type { NpcHitTestData, RenderContext } from '../types';
import { buildLobbyRenderContext, lobbyNpcRenderId, syncLobbyNpcInstances } from './lobbyAnimations';
import { LobbyArenaRenderer } from './lobbyArenaRenderer';
import type { LobbyCelShadedCache, LobbyFootprintCache } from './lobbyBossModels';
import {
  applyLobbyBossTransforms,
  drawLobbyStatues,
  forceTransparentPlayerMeshToOpaque,
  LobbyStatueLooks,
  lobbyPlayerReflections,
  lobbyStatueReflections,
  lobbyStatuesDrawn,
  remapLobbyHitTestData,
  trimLobbyHitTestData,
} from './lobbyBossModels';

/**
 * The frame without the player, or what is drawn at the player and the tiles they act on, for Explore's look
 * round the lobby. Only this frame's options change: the player still stands where they were.
 */
function withoutPlayer(ctx: RenderContext): RenderContext {
  const tileIndicators = ctx.options.tileIndicatorConfig ?? DEFAULT_TILE_INDICATOR_CONFIG;
  return {
    ...ctx,
    options: {
      ...ctx.options,
      entityHider: {
        ...(ctx.options.entityHider ?? DEFAULT_ENTITY_HIDER_OPTIONS),
        hideLocalPlayer: true,
        hideLocalPlayer2D: true,
      },
      tileIndicatorConfig: { ...tileIndicators, trueTile: { ...tileIndicators.trueTile, enabled: false } },
      showAttackTimerMetronome: false,
      playerOverheadNumbers: undefined,
    },
    interaction: { hoveredTile: null, targetTile: null },
  };
}

export class LobbySceneCompositor extends SceneCompositor {
  private forcedTerrain: MapSquareData | null = null;
  private readonly arenaRenderer = new LobbyArenaRenderer();
  private readonly celShadedCache: LobbyCelShadedCache = new Map();
  private readonly footprintCache: LobbyFootprintCache = new Map();
  /** Scratch for `trimLobbyHitTestData`. */
  private readonly trimmedHeights = new Map<string, Int32Array>();
  private readonly looks = new LobbyStatueLooks();
  /** The render ids of the statues this frame leaves undrawn; see `leaveUndrawn`. */
  private readonly undrawn = new Set<string>();

  constructor(
    private readonly lobbyMapX: number,
    private readonly lobbyMapY: number,
    private readonly lobbyLevel: number,
    /** Frame time in milliseconds, for the statues' light, color and fades. */
    private readonly now: () => number = () => performance.now(),
  ) {
    super();
    this.deferNpcClickbox = true;
  }

  override dispose(): void {
    super.dispose();
    this.forcedTerrain = null;
    this.celShadedCache.clear();
    this.footprintCache.clear();
    this.trimmedHeights.clear();
    this.looks.clear();
    this.undrawn.clear();
    this.arenaRenderer.dispose();
  }

  protected override getTerrainMapSquare(): { x: number; y: number } {
    return { x: this.lobbyMapX, y: this.lobbyMapY };
  }

  protected override syncNpcInstances(npcs: Parameters<typeof syncLobbyNpcInstances>[1], is2D: boolean): void {
    syncLobbyNpcInstances(this.npcInstanceManager, npcs, is2D);
  }

  protected override npcRenderIdOf(npc: NpcSnapshot): string {
    return lobbyNpcRenderId(npc);
  }

  setForcedTerrain(terrain: MapSquareData | null): void {
    this.forcedTerrain = terrain;
  }

  override build(ctx: RenderContext, projection: Projection2D, viewport: Viewport): RenderQueue {
    const explore = ctx.options.lobbyExplore;
    const shown = explore ? withoutPlayer(ctx) : ctx;
    const now = this.now();
    const is3D = ctx.options.renderMode !== '2d';
    // Settled before the base scene poses the statues, so one coming back is posed on its first frame.
    if (is3D) this.looks.show(explore, now, ctx.interaction.hoveredNpcActorId);
    this.leaveUndrawn(is3D && explore !== undefined && !ctx.options.showNpcClickbox, now);
    const queue = super.build(buildLobbyRenderContext(shown), projection, viewport);

    if (!is3D) {
      return queue;
    }

    for (let i = 0; i < queue.commands.length; i++) {
      const command = queue.commands[i];
      if (command.kind === 'mesh3d') {
        queue.commands[i] = forceTransparentPlayerMeshToOpaque(command);
      }
    }

    const scene = queue.commands.filter((command) => {
      if (command.kind !== 'mesh3d') return true;
      const meshId = (command as Mesh3DCommand).meshId;
      return (
        !meshId.startsWith('terrain-') &&
        !meshId.startsWith('npc-') &&
        !meshId.startsWith('loc-') &&
        !meshId.startsWith('merged-static-locs')
      );
    });

    applyLobbyBossTransforms(this.npcInstanceManager, this.celShadedCache, this.footprintCache);
    queue.commands = [];
    this.renderNpcModels(queue);
    const models = queue.commands;
    queue.commands = scene;

    const lookAt = (actorId: string) => this.looks.at(actorId, now);
    // The glass is drawn over the reflections, so they join the arena rather than the figures.
    const reflections = [
      ...lobbyStatueReflections(models, this.npcInstanceManager, this.footprintCache, lookAt),
      ...lobbyPlayerReflections(scene, this.terrainHeights),
    ];
    this.arenaRenderer.setTerrainHeights(this.npcInstanceManager.getTerrainHeights());
    this.arenaRenderer.setEffectFlags(ctx.options.encounterDebugFlags || {});
    const drawn = lobbyStatuesDrawn(models, this.npcInstanceManager);
    this.arenaRenderer.renderTo(queue, viewport, reflections, (actorId) =>
      drawn.has(actorId) ? lookAt(actorId) : { opacity: 0 },
    );
    const { disabledEffects, effectAlphas } = this.arenaRenderer;
    const lightStrength = disabledEffects.has('statueLight') ? 0 : effectAlphas.get('statueLight');
    queue.commands.push(
      ...drawLobbyStatues(models, this.npcInstanceManager, lookAt, this.footprintCache, lightStrength),
    );

    if (ctx.options.showNpcClickbox) {
      this.buildNpcClickboxOverlay3D(queue);
    }

    return queue;
  }

  /**
   * Spares the base scene the work of posing the statues that have wholly faded, when `exploring`. Their idles
   * play on. A statue is posed until its footprint is measured, which places it for as long as the scene lasts;
   * and always for the clickbox overlay, which outlines every statue.
   */
  private leaveUndrawn(exploring: boolean, now: number): void {
    this.undrawn.clear();
    if (exploring) {
      for (const { actorId, npcTypeId } of LOBBY_BOSS_NPCS) {
        const renderId = lobbyNpcRenderId({ id: actorId, npcTypeId });
        if (this.footprintCache.has(renderId) && this.looks.at(actorId, now).opacity === 0) this.undrawn.add(renderId);
      }
    }
    this.npcInstanceManager.setUndrawnInstances(this.undrawn);
  }

  protected override getNpcHitTestEntries(): Array<{ actorId: string; hitTestData: NpcHitTestData }> {
    return trimLobbyHitTestData(super.getNpcHitTestEntries(), this.footprintCache, this.trimmedHeights);
  }

  override getAllNpcHitTestData(): Array<{ actorId: string; hitTestData: NpcHitTestData }> {
    return remapLobbyHitTestData(super.getAllNpcHitTestData());
  }

  override async buildTerrainMesh3D(
    mapLoader: MapLoader,
    underlayLoader?: UnderlayTypeLoader,
    overlayLoader?: OverlayTypeLoader,
    locations?: LocationData[],
    locTypeInfoLoader?: LocTypeInfoLoader,
  ): Promise<import('../../core/commands').TerrainMesh3DCommand> {
    const forcedTerrain = this.forcedTerrain;
    const level = this.lobbyLevel;

    const wrappedMapLoader = {
      loadMapSquare: async (mapX: number, mapY: number, xteas?: number[]) => {
        let data =
          mapX === this.lobbyMapX && mapY === this.lobbyMapY
            ? (forcedTerrain ?? (await mapLoader.loadMapSquare(this.lobbyMapX, this.lobbyMapY, xteas)))
            : await mapLoader.loadMapSquare(mapX, mapY, xteas);

        if (data && level !== 0) {
          data = {
            ...data,
            tileHeights: [[...data.tileHeights[level]], ...data.tileHeights.slice(1)],
            tileUnderlays: [[...data.tileUnderlays[level]], ...data.tileUnderlays.slice(1)],
            tileOverlays: [[...data.tileOverlays[level]], ...data.tileOverlays.slice(1)],
            tileShapes: [[...data.tileShapes[level]], ...data.tileShapes.slice(1)],
            tileRotations: [[...data.tileRotations[level]], ...data.tileRotations.slice(1)],
            tileRenderFlags: [[...data.tileRenderFlags[level]], ...data.tileRenderFlags.slice(1)],
            tileLightOcclusions: [[...data.tileLightOcclusions[level]], ...data.tileLightOcclusions.slice(1)],
          };
        }

        return data;
      },
    } as unknown as MapLoader;

    return super.buildTerrainMesh3D(wrappedMapLoader, underlayLoader, overlayLoader, locations, locTypeInfoLoader);
  }
}
