import type { ActorId } from '../../../core/actors/types';
import { attackTargetIds, type GameEvent, isCoreEvent } from '../../../core/events/types';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { SpotAnimID } from '../../../rs/config/spotanimtype/SpotAnimID';
import { getTerrainHeightInterpolated } from '../../shared/renderUtils';
import type { SpotAnimRenderer } from '../SpotAnimRenderer';
import { getOneShotDurationCycles, updateOneShotSpotAnim } from '../spotAnimPlayback';
import type { SpotAnimTransform } from '../spotAnimTypes';

const Z_ATTACK_YAMA = 46;
const Z_ATTACK_PLAYER = 71;
const CLIENT_TICKS_PER_GAME_TICK = 30;
const FALLBACK_DURATION_CYCLES = 3 * CLIENT_TICKS_PER_GAME_TICK;

// Non-melee attack timing (from packet data):
// Server sends everything on the beat tick with delay=30 on Yama's anim/spotanim.
// Player impact spotanim: no delay (starts immediately).
// Yama cast spotanim: delay=30 client ticks (1 game tick).
const YAMA_CAST_DELAY_CLIENT_TICKS = 30;

interface ActiveEffect {
  readonly spotAnimId: number;
  readonly startCycle: number;
}

export type YamaAttackDescriptor = {
  readonly npcCast: ActiveEffect;
  /** Played on each of `targetIds`. */
  readonly playerImpact: ActiveEffect;
  /** Everyone the cast is at: the user, simulated partners, or both. */
  readonly targetIds: readonly ActorId[];
};

export function describeYamaAttack(event: GameEvent): YamaAttackDescriptor | undefined {
  if (!isCoreEvent(event, 'attack_started') || event.sourceId !== 'yama') return undefined;
  let cast: number;
  let impact: number;
  switch (event.attackKind) {
    case 'magic_fire':
      cast = SpotAnimID.VFX_NPC_YAMA_MAGIC_FIRE_SPOTANIM01;
      impact = SpotAnimID.VFX_PLAYER_YAMA_MAGIC_FIRE_IMPACT01;
      break;
    case 'magic_shadow':
    case 'range_shadow':
      cast = SpotAnimID.VFX_NPC_YAMA_MAGIC_SHADOW_SPOTANIM01;
      impact = SpotAnimID.VFX_PLAYER_YAMA_MAGIC_SHADOW_IMPACT01;
      break;
    default:
      return undefined;
  }
  const cycle = event.tick * CLIENT_TICKS_PER_GAME_TICK;
  return {
    npcCast: { spotAnimId: cast, startCycle: cycle + YAMA_CAST_DELAY_CLIENT_TICKS },
    playerImpact: { spotAnimId: impact, startCycle: cycle },
    targetIds: attackTargetIds(event),
  };
}

const impactInstanceId = (actorId: ActorId) =>
  actorId === PLAYER_ACTOR_ID ? 'attack-player-impact' : `attack-player-impact-${actorId}`;

export class YamaAttackController {
  private activeNpcCastEffect: ActiveEffect | null = null;
  /** The impact on each player attacked; null, until the next update takes it down, for one already over. */
  private readonly impacts = new Map<ActorId, ActiveEffect | null>();
  private terrainHeights: Int32Array[] | null = null;

  setTerrainHeights(heights: Int32Array[] | null): void {
    this.terrainHeights = heights;
  }

  consumeEvents(events: readonly GameEvent[]): void {
    for (const event of events) {
      const effect = describeYamaAttack(event);
      if (effect) this.consumeDescriptor(effect);
    }
  }

  consumeDescriptor(effect: {
    readonly npcCast: ActiveEffect | null;
    readonly playerImpact: ActiveEffect | null;
    readonly targetIds: readonly ActorId[];
  }): void {
    this.activeNpcCastEffect = effect.npcCast;
    for (const actorId of effect.targetIds) this.impacts.set(actorId, effect.playerImpact);
  }

  update(
    renderer: SpotAnimRenderer,
    _currentTick: number,
    interpolatedTick: number,
    playerVisualPosition: [number, number],
    npcCenter: readonly [number, number, number],
    npcFacingAngle: number,
    playerFacingAngle: number,
    /** Where a simulated partner's own graphics ride it, or null while it is not drawn. */
    resolvePartner: (actorId: ActorId) => SpotAnimTransform | null = () => null,
  ): void {
    const [npcCenterX, npcCenterY, npcHeight] = npcCenter;

    const [playerX, playerY] = playerVisualPosition;
    const user: SpotAnimTransform = {
      position: [
        playerX + 0.5,
        playerY + 0.5,
        -getTerrainHeightInterpolated(this.terrainHeights, playerX, playerY) / 128,
      ],
      yaw2048: playerFacingAngle,
    };

    if (
      !this.renderEffect(
        renderer,
        this.activeNpcCastEffect,
        interpolatedTick,
        'attack-npc-cast',
        [npcCenterX, npcCenterY, npcHeight],
        Z_ATTACK_YAMA,
        npcFacingAngle,
      )
    ) {
      this.activeNpcCastEffect = null;
      renderer.despawn('attack-npc-cast');
    }

    for (const [actorId, effect] of this.impacts) {
      const instanceId = impactInstanceId(actorId);
      const at = actorId === PLAYER_ACTOR_ID ? user : resolvePartner(actorId);
      if (!at && effect) {
        // Hidden while its player is not drawn; it keeps its own clock and shows again with the player.
        renderer.despawn(instanceId);
        const duration = getOneShotDurationCycles(renderer, effect.spotAnimId, FALLBACK_DURATION_CYCLES);
        if (interpolatedTick * CLIENT_TICKS_PER_GAME_TICK >= effect.startCycle + duration) this.impacts.delete(actorId);
        continue;
      }
      if (
        at &&
        this.renderEffect(renderer, effect, interpolatedTick, instanceId, at.position, Z_ATTACK_PLAYER, at.yaw2048)
      )
        continue;
      this.impacts.delete(actorId);
      renderer.despawn(instanceId);
    }
  }

  clearActive(renderer: SpotAnimRenderer): void {
    this.activeNpcCastEffect = null;
    renderer.despawn('attack-npc-cast');
    for (const actorId of this.impacts.keys()) renderer.despawn(impactInstanceId(actorId));
    this.impacts.clear();
  }

  private renderEffect(
    renderer: SpotAnimRenderer,
    effect: ActiveEffect | null,
    interpolatedTick: number,
    instanceId: string,
    position: [number, number, number],
    zIndex: number,
    yaw2048?: number,
  ): boolean {
    if (!effect) {
      return false;
    }

    const status = updateOneShotSpotAnim(
      renderer,
      {
        instanceId,
        spotAnimId: effect.spotAnimId,
        startCycle: effect.startCycle,
        transformSource: { kind: 'static', value: { position, yaw2048 } },
        style: { zIndex },
        heightOffsetMode: 'sequence',
        onActor: true,
        fallbackDurationCycles: FALLBACK_DURATION_CYCLES,
      },
      interpolatedTick * CLIENT_TICKS_PER_GAME_TICK,
    );
    switch (status) {
      case 'active':
      case 'pending':
      case 'unloaded':
        return true;
      case 'expired':
        return false;
      default: {
        const exhaustive: never = status;
        return exhaustive;
      }
    }
  }
}
