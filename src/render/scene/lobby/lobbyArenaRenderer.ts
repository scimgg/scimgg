import { LOBBY_BOSS_NPCS } from '../../../encounters/lobby/metadata';
import { OSRS_TICK_MS } from '../../../types/simulation';
import type { Viewport } from '../../core/camera';
import type { NpcMesh3DCommand, RenderQueue } from '../../core/commands';
import { getLocCenterHeight } from '../../shared/renderUtils';
import { buildAmbientHaze, buildGroundMist, buildPlazaDust } from './lobbyAmbientFx';
import { parseLobbyEffectState, pushAnimatedLobbyEffect } from './lobbyAnimations';
import { buildArenaFloor } from './lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh } from './lobbyArenaProps';
import { buildStatueBeams, lobbyStatueLights } from './lobbyBossEffects';
import type { LobbyStatueLook } from './lobbyBossModels';
import { buildLobbyCauseway } from './lobbyCauseway';
import type { EmbeddedMeshCommand } from './lobbyShared';
import { ARENA_CENTER_X, ARENA_CENTER_Y } from './lobbyShared';
import { buildStarfieldMesh } from './lobbySkybox';

export class LobbyArenaRenderer {
  disabledEffects: Set<string> = new Set();
  effectAlphas: Map<string, number> = new Map();

  private nativeMaxAlphas = new Map<string, number>();
  private arenaFloorTilesCommand: EmbeddedMeshCommand | null = null;
  private causewayCommand: EmbeddedMeshCommand | null = null;
  private nebulaCommand: EmbeddedMeshCommand | null = null;
  private farStarsCommand: EmbeddedMeshCommand | null = null;
  private midStarsCommand: EmbeddedMeshCommand | null = null;
  private closeStarsCommand: EmbeddedMeshCommand | null = null;
  private shootingStarsCommand: EmbeddedMeshCommand | null = null;
  private plazaDustCommand: EmbeddedMeshCommand | null = null;
  private debrisCommand: EmbeddedMeshCommand | null = null;
  private fallenColumnsCommand: EmbeddedMeshCommand | null = null;
  private ambientHazeCommand: EmbeddedMeshCommand | null = null;
  private groundMistCommand: EmbeddedMeshCommand | null = null;
  /** Each statue's light, apart so that it can fade with its statue. */
  private statueBeams: Array<{ actorId: string; command: EmbeddedMeshCommand }> = [];
  private baseZ = 0;
  private terrainHeights: Int32Array[] | null = null;

  dispose(): void {
    this.terrainHeights = null;
    this.baseZ = 0;
    this.clearMeshes();
    this.disabledEffects.clear();
    this.effectAlphas.clear();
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
    this.clearMeshes();
  }

  private clearMeshes(): void {
    this.nativeMaxAlphas.clear();
    this.arenaFloorTilesCommand = null;
    this.causewayCommand = null;
    this.nebulaCommand = null;
    this.farStarsCommand = null;
    this.midStarsCommand = null;
    this.closeStarsCommand = null;
    this.shootingStarsCommand = null;
    this.plazaDustCommand = null;
    this.debrisCommand = null;
    this.fallenColumnsCommand = null;
    this.ambientHazeCommand = null;
    this.groundMistCommand = null;
    this.statueBeams = [];
  }

  /**
   * @param reflections The statues and the player mirrored in the glass, drawn just under it.
   * @param lookAt The statue's visibility and how far its own color has spread into the backlight.
   */
  renderTo(
    queue: RenderQueue,
    viewport: Viewport,
    reflections: readonly NpcMesh3DCommand[] = [],
    lookAt: (actorId: string) => Pick<LobbyStatueLook, 'opacity' | 'signature'> = () => ({ opacity: 1, signature: 0 }),
  ): void {
    if (!this.arenaFloorTilesCommand) {
      this.arenaFloorTilesCommand = buildArenaFloor(this.baseZ);
      this.causewayCommand = buildLobbyCauseway(this.baseZ);

      const [nebula, farStars, midStars, closeStars, shootingStars] = buildStarfieldMesh({ baseZ: this.baseZ });
      this.nebulaCommand = nebula;
      this.farStarsCommand = farStars;
      this.midStarsCommand = midStars;
      this.closeStarsCommand = closeStars;
      this.shootingStarsCommand = shootingStars;

      const lights = lobbyStatueLights();
      this.statueBeams = LOBBY_BOSS_NPCS.map(({ actorId }, i) => {
        const beams = buildStatueBeams(this.baseZ, lights[i]);
        return { actorId, command: { ...beams, meshId: `${beams.meshId}:${actorId}` } };
      });
      this.plazaDustCommand = buildPlazaDust(this.baseZ, lights);
      this.fallenColumnsCommand = buildFallenColumnsMesh(this.baseZ);
      this.debrisCommand = buildDebrisMesh(this.baseZ);
      this.ambientHazeCommand = buildAmbientHaze(this.baseZ);
      this.groundMistCommand = buildGroundMist(this.baseZ, lights);
    }

    const effectOptions = {
      disabledEffects: this.disabledEffects,
      effectAlphas: this.effectAlphas,
      nativeMaxAlphas: this.nativeMaxAlphas,
    };

    const first = queue.commands.length;
    pushAnimatedLobbyEffect(queue, 'nebula', this.nebulaCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'farStars', this.farStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'midStars', this.midStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'closeStars', this.closeStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'shootingStars', this.shootingStarsCommand, effectOptions);
    // The sky, the ruins and the reflections sit behind the glass. The light lies over the panes.
    pushAnimatedLobbyEffect(queue, 'ambientHaze', this.ambientHazeCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'fallenColumns', this.fallenColumnsCommand, effectOptions);
    if (this.causewayCommand) queue.commands.push(this.causewayCommand);
    queue.commands.push(...reflections);
    pushAnimatedLobbyEffect(queue, 'arenaFloorTiles', this.arenaFloorTilesCommand, effectOptions);
    for (const { actorId, command } of this.statueBeams) {
      const { opacity, signature } = lookAt(actorId);
      if (opacity === 0) continue;
      const drawn =
        opacity === 1 && signature === 0
          ? command
          : { ...command, uniforms: { u_animParams: [11, opacity, signature, 0] } };
      pushAnimatedLobbyEffect(queue, 'statueBeams', drawn, effectOptions);
    }
    pushAnimatedLobbyEffect(queue, 'ambientHaze', this.groundMistCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'debris', this.debrisCommand, effectOptions);
    if (this.plazaDustCommand) {
      const dust = {
        ...this.plazaDustCommand,
        uniforms: { u_animParams: [12, OSRS_TICK_MS / 1000, viewport.width, viewport.height] },
      };
      pushAnimatedLobbyEffect(queue, 'plazaDust', dust, effectOptions);
    }
    // The scenery's matrices have their origin at the world's, the reflections' at the figures. Sorted by
    // distance they would trade places as the camera turns, so all keep this order.
    for (let i = first; i < queue.commands.length; i++) {
      const command = queue.commands[i];
      if (command.kind === 'mesh3d') command.transparentOrder = 'first';
    }
  }
}
