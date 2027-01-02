import { type GameEvent, isCoreEvent } from '../../../core/events/types';
import { eventPlayerActorId, PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { SpotAnimID } from '../../../rs/config/spotanimtype/SpotAnimID';
import type { SpotAnimModelLoader } from '../../../rs/model/SpotAnimModelLoader';
import { getTerrainHeightInterpolated } from '../../shared/renderUtils';
import type { PlayerGraphicDescriptor } from '../playerEffectDescriptors';
import type { SpotAnimRenderer } from '../SpotAnimRenderer';
import { updateOneShotSpotAnim } from '../spotAnimPlayback';
import type { SpotAnimStyle } from '../spotAnimTypes';

const Z_PLAYER_GRAPHIC = 72;
const PLAYER_GRAPHIC_STYLE: SpotAnimStyle = { zIndex: Z_PLAYER_GRAPHIC };
const GROUND_PLAYER_GRAPHIC_STYLE: SpotAnimStyle = { zIndex: Z_PLAYER_GRAPHIC, ground: true };
const CLIENT_TICKS_PER_GAME_TICK = 30;

export const PLAYER_GRAPHIC_PRELOAD_IDS = [
  SpotAnimID.VFX_PLAYER_SATURATED_HEART_INVIGORATE,
  SpotAnimID.VFX_PLAYER_MARK_OF_DARKNESS,
  SpotAnimID.VFX_PLAYER_VENGEANCE,
  SpotAnimID.VFX_PLAYER_CURE_ME,
  SpotAnimID.VFX_PLAYER_SPELLBOOK_SWAP,
  SpotAnimID.VFX_TELEPORT_CASTING,
];

interface ActiveGraphic {
  spotAnimId: number;
  startTime: number;
  readonly height: number;
  readonly delayCycles: number;
}

interface PlayerGraphicUpdateInput {
  readonly currentTick: number;
  readonly interpolatedTick: number;
  readonly playerVisualPosition: readonly [number, number];
  readonly facingAngle: number;
  readonly playerModelLift: number;
  /** Leaves the graphic undrawn while it plays on, to show again at its own time. */
  readonly hidden?: boolean;
  /** How far the visible floor stands above the height a ground graphic stands on; absent is 0. */
  readonly resolveGroundGraphicClearance?: (worldX: number, worldY: number) => number;
  readonly spotAnimModelLoader: SpotAnimModelLoader | null;
}

/** The one graphic a player wears: the user's, or, under its own instance id, a simulated partner's. */
export class PlayerGraphicController {
  private descriptor: PlayerGraphicDescriptor | undefined;
  private activeGraphic: ActiveGraphic | null = null;
  private pendingLoadIds = new Set<number>();
  private lastObservedTick = Number.NEGATIVE_INFINITY;

  constructor(private readonly instanceId = 'player-graphic-active') {}

  dispose(): void {
    this.descriptor = undefined;
    this.activeGraphic = null;
    this.pendingLoadIds.clear();
    this.lastObservedTick = Number.NEGATIVE_INFINITY;
  }

  triggerGraphic(spotAnimId: number, tick: number, height = 0, delayCycles = 0): void {
    this.activeGraphic = { spotAnimId, startTime: tick, height, delayCycles };
    if (spotAnimId >= 0) {
      this.pendingLoadIds.add(spotAnimId);
    }
  }

  consumeDescriptor(descriptor: PlayerGraphicDescriptor): boolean {
    if (this.descriptor === descriptor) return false;
    this.descriptor = descriptor;
    this.triggerGraphic(descriptor.spotAnimId, descriptor.tick, descriptor.height, descriptor.delayCycles);
    return true;
  }

  consumeEvents(events: GameEvent[]): void {
    for (const event of events) {
      if (!isCoreEvent(event, 'player_graphic_applied') || eventPlayerActorId(event) !== PLAYER_ACTOR_ID) continue;
      if (event.spotAnimId !== undefined) this.triggerGraphic(event.spotAnimId, event.tick);
    }
  }

  update(renderer: SpotAnimRenderer, input: PlayerGraphicUpdateInput): void {
    if (input.currentTick < this.lastObservedTick) {
      this.activeGraphic = null;
      renderer.despawn(this.instanceId);
    }
    this.lastObservedTick = input.currentTick;

    if (input.spotAnimModelLoader) {
      for (const spotAnimId of this.pendingLoadIds) {
        renderer.loadById(input.spotAnimModelLoader, spotAnimId);
        if (renderer.isLoaded(spotAnimId)) {
          this.pendingLoadIds.delete(spotAnimId);
        }
      }
    }

    if (!this.activeGraphic) {
      renderer.despawn(this.instanceId);
      return;
    }

    const active = this.activeGraphic;
    const ground = active.height === 0;
    const status = updateOneShotSpotAnim(
      renderer,
      {
        instanceId: this.instanceId,
        spotAnimId: active.spotAnimId,
        startCycle: active.startTime * CLIENT_TICKS_PER_GAME_TICK + active.delayCycles,
        transformSource: {
          kind: 'dynamic',
          resolve: (_t, _it, terrainHeights) => {
            if (input.hidden) return null;
            const x = input.playerVisualPosition[0] + 0.5;
            const y = input.playerVisualPosition[1] + 0.5;
            return {
              position: [
                x,
                y,
                -getTerrainHeightInterpolated(terrainHeights, x, y) / 128 + input.playerModelLift + active.height / 128,
              ],
              yaw2048: input.facingAngle,
              // It rides the player's model lift, so the floor stands that much less above it.
              ...(ground
                ? { groundClearance: (input.resolveGroundGraphicClearance?.(x, y) ?? 0) - input.playerModelLift * 128 }
                : {}),
            };
          },
        },
        heightOffsetMode: 'actor',
        onActor: true,
        fallbackDurationCycles: 3 * CLIENT_TICKS_PER_GAME_TICK,
        // At height 0 it stands on the floor under the player: Mark of Darkness's and Death Charge's
        // discs sit a unit under their origin, the demonbane casts' at it.
        style: ground ? GROUND_PLAYER_GRAPHIC_STYLE : PLAYER_GRAPHIC_STYLE,
      },
      input.interpolatedTick * CLIENT_TICKS_PER_GAME_TICK,
    );
    switch (status) {
      case 'expired':
        this.activeGraphic = null;
        break;
      case 'unloaded':
        this.pendingLoadIds.add(active.spotAnimId);
        break;
      case 'pending':
      case 'active':
        break;
      default: {
        const exhaustive: never = status;
        throw exhaustive;
      }
    }
  }
}
