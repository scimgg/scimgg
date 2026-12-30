import { LOBBY_BOSS_NPCS } from '../../../encounters/lobby/metadata';
import { OSRS_TICK_MS } from '../../../types/simulation';
import type { Viewport } from '../../core/camera';
import type { NpcMesh3DCommand, RenderQueue } from '../../core/commands';
import { getLocCenterHeight } from '../../shared/renderUtils';
import { buildPlazaDust } from './lobbyAmbientFx';
import { parseLobbyEffectState, pushAnimatedLobbyEffect } from './lobbyAnimations';
import { buildArenaFloor, buildContacts, CONTACT_ALPHA } from './lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh } from './lobbyArenaProps';
import type { LobbyStatueLook } from './lobbyBossModels';
import { buildLobbyCauseway, buildPierReflections } from './lobbyCauseway';
import type { EmbeddedMeshCommand } from './lobbyShared';
import { ARENA_CENTER_X, ARENA_CENTER_Y, LOBBY_EFFECT } from './lobbyShared';
import { buildStarfieldMesh } from './lobbySkybox';

/** Scenes shorter than this, in CSS pixels, get fewer and calmer fine details, which would only shimmer there. */
const COMPACT_HEIGHT = 525;

export class LobbyArenaRenderer {
  disabledEffects: Set<string> = new Set();
  effectAlphas: Map<string, number> = new Map();

  private arenaFloorTilesCommand: EmbeddedMeshCommand | null = null;
  private causewayCommand: EmbeddedMeshCommand | null = null;
  private contactsCommand: EmbeddedMeshCommand | null = null;
  private pierReflectionsCommand: EmbeddedMeshCommand | null = null;
  private starBeltCommand: EmbeddedMeshCommand | null = null;
  private farStarsCommand: EmbeddedMeshCommand | null = null;
  private midStarsCommand: EmbeddedMeshCommand | null = null;
  private closeStarsCommand: EmbeddedMeshCommand | null = null;
  private shootingStarsCommand: EmbeddedMeshCommand | null = null;
  private plazaDustCommand: EmbeddedMeshCommand | null = null;
  private debrisCommand: EmbeddedMeshCommand | null = null;
  private fallenColumnsCommand: EmbeddedMeshCommand | null = null;
  private baseZ = 0;
  private compact = false;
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
    this.arenaFloorTilesCommand = null;
    this.causewayCommand = null;
    this.contactsCommand = null;
    this.pierReflectionsCommand = null;
    this.starBeltCommand = null;
    this.farStarsCommand = null;
    this.midStarsCommand = null;
    this.closeStarsCommand = null;
    this.shootingStarsCommand = null;
    this.plazaDustCommand = null;
    this.debrisCommand = null;
    this.fallenColumnsCommand = null;
  }

  /**
   * @param reflections The statues and the player mirrored in the glass, drawn just under it.
   * @param lookAt How much of a statue shows, for the shadow under it.
   */
  renderTo(
    queue: RenderQueue,
    viewport: Viewport,
    reflections: readonly NpcMesh3DCommand[] = [],
    lookAt?: (actorId: string) => Pick<LobbyStatueLook, 'opacity'>,
  ): void {
    const compact = (viewport.logicalHeight ?? viewport.height) < COMPACT_HEIGHT;
    if (!this.arenaFloorTilesCommand || this.compact !== compact) {
      this.compact = compact;
      this.arenaFloorTilesCommand = buildArenaFloor(this.baseZ, compact);
      this.causewayCommand = buildLobbyCauseway(this.baseZ);
      this.pierReflectionsCommand = buildPierReflections(this.baseZ);
      this.contactsCommand = buildContacts(this.baseZ);

      const [starBelt, farStars, midStars, closeStars, shootingStars] = buildStarfieldMesh(
        { baseZ: this.baseZ },
        compact,
      );
      this.plazaDustCommand = buildPlazaDust(this.baseZ, compact);
      // Static buffers are cached by ID, including across a resize. Each sky
      // layer consumes the same seeded stream, so later layers change too.
      if (compact) {
        for (const mesh of [
          this.arenaFloorTilesCommand,
          this.plazaDustCommand,
          starBelt,
          farStars,
          midStars,
          closeStars,
          shootingStars,
        ]) {
          mesh.meshId += '-compact';
        }
      }
      this.starBeltCommand = starBelt;
      this.farStarsCommand = farStars;
      this.midStarsCommand = midStars;
      this.closeStarsCommand = closeStars;
      this.shootingStarsCommand = shootingStars;

      this.fallenColumnsCommand = buildFallenColumnsMesh(this.baseZ);
      this.debrisCommand = buildDebrisMesh(this.baseZ);
    }

    const effectOptions = {
      disabledEffects: this.disabledEffects,
      effectAlphas: this.effectAlphas,
    };

    const first = queue.commands.length;
    pushAnimatedLobbyEffect(queue, 'starBelt', this.starBeltCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'farStars', this.farStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'midStars', this.midStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'closeStars', this.closeStarsCommand, effectOptions);
    pushAnimatedLobbyEffect(queue, 'shootingStars', this.shootingStarsCommand, effectOptions);
    // The sky, the ruins and the reflections sit behind the glass.
    pushAnimatedLobbyEffect(queue, 'fallenColumns', this.fallenColumnsCommand, effectOptions);
    if (this.causewayCommand) queue.commands.push(this.causewayCommand);
    if (this.pierReflectionsCommand) queue.commands.push(this.pierReflectionsCommand);
    queue.commands.push(...reflections);
    pushAnimatedLobbyEffect(queue, 'arenaFloorTiles', this.arenaFloorTilesCommand, effectOptions);
    if (this.contactsCommand?.perVertexAlphas) {
      for (const [i, boss] of LOBBY_BOSS_NPCS.entries()) {
        this.contactsCommand.perVertexAlphas.fill(
          CONTACT_ALPHA * (lookAt?.(boss.actorId).opacity ?? 1),
          4 * i,
          4 * i + 4,
        );
      }
      queue.commands.push(this.contactsCommand);
    }
    pushAnimatedLobbyEffect(queue, 'debris', this.debrisCommand, effectOptions);
    if (this.plazaDustCommand) {
      const dust = {
        ...this.plazaDustCommand,
        uniforms: { u_animParams: [LOBBY_EFFECT.dust, OSRS_TICK_MS / 1000, viewport.width, viewport.height] },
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
