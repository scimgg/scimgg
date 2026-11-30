import { OSRS_TICK_MS } from '../../../types/simulation';
import type { Viewport } from '../../core/camera';
import type { RenderQueue } from '../../core/commands';
import { getLocCenterHeight } from '../../shared/renderUtils';
import { buildAmbientHaze, buildPlazaDust } from './lobbyAmbientFx';
import { parseLobbyEffectState, pushAnimatedLobbyEffect } from './lobbyAnimations';
import { buildArenaFloor, buildBoundaryGems } from './lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh, buildScatteredRubblePiles } from './lobbyArenaProps';
import { buildStatueBeams } from './lobbyBossEffects';
import type { EmbeddedMeshCommand, FallenColumnEndpoint } from './lobbyShared';
import { ARENA_CENTER_X, ARENA_CENTER_Y } from './lobbyShared';
import { buildStarfieldMesh } from './lobbySkybox';

export class LobbyArenaRenderer {
  disabledEffects: Set<string> = new Set();
  effectAlphas: Map<string, number> = new Map();

  private nativeMaxAlphas = new Map<string, number>();
  private arenaFloorTilesCommand: EmbeddedMeshCommand | null = null;
  private nebulaCommand: EmbeddedMeshCommand | null = null;
  private farStarsCommand: EmbeddedMeshCommand | null = null;
  private midStarsCommand: EmbeddedMeshCommand | null = null;
  private closeStarsCommand: EmbeddedMeshCommand | null = null;
  private shootingStarsCommand: EmbeddedMeshCommand | null = null;
  private plazaDustCommand: EmbeddedMeshCommand | null = null;
  private debrisCommand: EmbeddedMeshCommand | null = null;
  private fallenColumnsCommand: EmbeddedMeshCommand | null = null;
  private ambientHazeCommand: EmbeddedMeshCommand | null = null;
  private boundaryGemsCommand: EmbeddedMeshCommand | null = null;
  private statueBeamsCommand: EmbeddedMeshCommand | null = null;
  private scatteredRubbleCommand: EmbeddedMeshCommand | null = null;
  private baseZ = 0;
  private terrainHeights: Int32Array[] | null = null;
  private fallenColumnEndpoints: FallenColumnEndpoint[] = [];

  dispose(): void {
    this.setTerrainHeights(null);
    this.disabledEffects.clear();
    this.effectAlphas.clear();
    this.nativeMaxAlphas.clear();
  }

  setEffectFlags(flags: Record<string, boolean | number>): void {
    const effectState = parseLobbyEffectState(flags);
    this.disabledEffects = effectState.disabledEffects;
    this.effectAlphas = effectState.effectAlphas;
  }

  setTerrainHeights(heights: Int32Array[] | null): void {
    if (this.terrainHeights === heights) {
      return;
    }

    this.terrainHeights = heights;
    this.baseZ = heights
      ? getLocCenterHeight(heights, Math.floor(ARENA_CENTER_X), Math.floor(ARENA_CENTER_Y), 2, 2)
      : 0;
    this.nativeMaxAlphas.clear();
    this.arenaFloorTilesCommand = null;
    this.nebulaCommand = null;
    this.farStarsCommand = null;
    this.midStarsCommand = null;
    this.closeStarsCommand = null;
    this.shootingStarsCommand = null;
    this.plazaDustCommand = null;
    this.debrisCommand = null;
    this.fallenColumnsCommand = null;
    this.ambientHazeCommand = null;
    this.boundaryGemsCommand = null;
    this.statueBeamsCommand = null;
    this.scatteredRubbleCommand = null;
  }

  renderTo(queue: RenderQueue, viewport: Viewport): void {
    if (!this.arenaFloorTilesCommand) {
      this.arenaFloorTilesCommand = buildArenaFloor(this.baseZ);

      const [nebula, farStars, midStars, closeStars, shootingStars] = buildStarfieldMesh({ baseZ: this.baseZ });
      this.nebulaCommand = nebula;
      this.farStarsCommand = farStars;
      this.midStarsCommand = midStars;
      this.closeStarsCommand = closeStars;
      this.shootingStarsCommand = shootingStars;

      this.statueBeamsCommand = buildStatueBeams(this.baseZ);
      this.plazaDustCommand = buildPlazaDust(this.baseZ);
      this.debrisCommand = buildDebrisMesh({ baseZ: this.baseZ, fallenColumnEndpoints: this.fallenColumnEndpoints });
      this.fallenColumnsCommand = buildFallenColumnsMesh({
        baseZ: this.baseZ,
        fallenColumnEndpoints: this.fallenColumnEndpoints,
      });
      this.ambientHazeCommand = buildAmbientHaze(this.baseZ);
      this.boundaryGemsCommand = buildBoundaryGems(this.baseZ);
      this.scatteredRubbleCommand = buildScatteredRubblePiles({
        baseZ: this.baseZ,
        fallenColumnEndpoints: this.fallenColumnEndpoints,
      });
    }

    const effectOptions = {
      disabledEffects: this.disabledEffects,
      effectAlphas: this.effectAlphas,
      nativeMaxAlphas: this.nativeMaxAlphas,
    };

    pushAnimatedLobbyEffect(queue, 'nebula', this.nebulaCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'farStars', this.farStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'midStars', this.midStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'closeStars', this.closeStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'shootingStars', this.shootingStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'ambientHaze', this.ambientHazeCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'debris', this.debrisCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'fallenColumns', this.fallenColumnsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'boundaryGems', this.boundaryGemsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'debris', this.scatteredRubbleCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'arenaFloorTiles', this.arenaFloorTilesCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'statueBeams', this.statueBeamsCommand, effectOptions);
    if (this.plazaDustCommand) {
      const dust = {
        ...this.plazaDustCommand,
        uniforms: { u_animParams: [12, OSRS_TICK_MS / 1000, viewport.width, viewport.height] },
      };
      pushAnimatedLobbyEffect(queue, 'plazaDust', dust, effectOptions);
    }
  }
}
