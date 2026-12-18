import { chebyshevDistanceToRect } from '../../core/combat/distance';
import { DUKE_MOUTH_POSITION, WARDEN_TILE } from '../../encounters/duke/arena';
import {
  DUKE_BILE_PROJECTILE,
  DUKE_SPOT_ANIMS,
  DUKE_VENT_ARM_TICKS,
  DUKE_VENT_PROJECTILE,
  DUKE_VENT_SMOKE_CYCLE_TICKS,
} from '../../encounters/duke/constants';
import type { DukeVisuals } from '../../encounters/duke/snapshot';
import { WARDEN_SIZE } from '../../npcs/duke/duke';
import type { Coordinate } from '../../types/simulation';
import { CLIENT_TICK_MS, GAME_TICK_MS } from '../core/animation';
import { advanceProjectileMotion, createProjectileMotion, projectileDirection } from '../effects/projectileMotion';
import type { SpotAnimRenderer } from '../effects/SpotAnimRenderer';
import { updateOneShotSpotAnim } from '../effects/spotAnimPlayback';
import type { SpotAnimStyle, TransformSource } from '../effects/spotAnimTypes';
import { getTerrainHeightInterpolated } from '../shared/renderUtils';

const CYCLES_PER_TICK = GAME_TICK_MS / CLIENT_TICK_MS;
/** Duke's floor effects, drawn where he puts them: on the terrain at a tile's center. */
const GROUND_STYLE: SpotAnimStyle = { ground: true };
const [DUKE_MOUTH_X, DUKE_MOUTH_Y] = DUKE_MOUTH_POSITION;

/**
 * The bile spit's end cycle: 46 + 5 per tile of Chebyshev distance from Duke's footprint to the tile
 * it was sent to, a model fitted to duke-awakened-packet-data-2.txt:11805–11807 (see "Bile projectile
 * end" in docs/encounters/duke-unverified.md). A Duke replay version 1 pose has no target and keeps
 * the distance-1 flight it was drawn with.
 */
export function dukeBileEndCycle(target: Coordinate | undefined): number {
  const distance = target
    ? chebyshevDistanceToRect(target[0], target[1], WARDEN_TILE[0], WARDEN_TILE[1], WARDEN_SIZE)
    : 1;
  return 46 + 5 * distance;
}

type DukeProjectile = {
  startCycle: number;
  endCycle: number;
  startHeight: number;
  endHeight: number;
  startOffset: number;
  slope: number;
};

function atGroundPosition([x, y]: Coordinate): TransformSource {
  return {
    kind: 'dynamic',
    resolve: (_tick, _time, heights) => ({
      position: [x + 0.5, y + 0.5, -getTerrainHeightInterpolated(heights, x + 0.5, y + 0.5) / 128],
    }),
  };
}

function projectileTo([x, y]: Coordinate, launchCycle: number, projectile: DukeProjectile): TransformSource {
  const { startCycle, endCycle, startHeight, endHeight, startOffset, slope } = projectile;
  const flightCycles = endCycle - startCycle;
  const worldX = x + 0.5;
  const worldY = y + 0.5;
  return {
    kind: 'dynamic',
    resolve: (_tick, time, heights) => {
      const motion = createProjectileMotion(
        {
          source: {
            worldX: DUKE_MOUTH_X,
            worldY: DUKE_MOUTH_Y,
            resolvedOsrsZ: getTerrainHeightInterpolated(heights, DUKE_MOUTH_X, DUKE_MOUTH_Y),
            heightOffset: startHeight,
          },
          target: {
            worldX,
            worldY,
            resolvedOsrsZ: getTerrainHeightInterpolated(heights, worldX, worldY),
            heightOffset: endHeight,
          },
          startOffset,
          slope,
        },
        flightCycles,
      );
      const elapsed = Math.max(0, Math.min(flightCycles, time * CYCLES_PER_TICK - launchCycle));
      const flight = advanceProjectileMotion(motion, elapsed);
      const { position, velocity } = flight;
      return {
        position: [position.x, position.y, position.z],
        yaw2048: ((Math.atan2(-velocity.x, -velocity.y) * 1024) / Math.PI + 2048) % 2048,
        pitchRad: -projectileDirection(flight).pitchRadians,
      };
    },
  };
}

/**
 * Bile, grate and orb effects drawn from the snapshot. Bolts and icicles arrive as encounter visual events
 * and play through the shared cue player instead.
 */
export class DukeEffects {
  private activeIds = new Set<string>();

  update(renderer: SpotAnimRenderer, visuals: DukeVisuals, time: number, playerVisualPosition: Coordinate): void {
    const cycle = time * CYCLES_PER_TICK;
    const activeIds = new Set<string>();
    const playProjectile = (
      instanceId: string,
      spotAnimId: number,
      tile: Coordinate,
      windupTick: number,
      projectile: DukeProjectile,
    ) => {
      const launchCycle = windupTick * CYCLES_PER_TICK + projectile.startCycle;
      const endCycle = windupTick * CYCLES_PER_TICK + projectile.endCycle;
      if (cycle < launchCycle || cycle >= endCycle) return;
      const frameCycles = renderer.getFrameLengths(spotAnimId)?.reduce((sum, length) => sum + length, 0);
      renderer.upsert({
        instanceId,
        spotAnimId,
        transform: projectileTo(tile, launchCycle, projectile),
        lifecycle: {
          kind: 'duration',
          startTick: launchCycle / CYCLES_PER_TICK,
          endTick: endCycle / CYCLES_PER_TICK,
        },
        projectile: true,
        ...(frameCycles ? { frameProgress: (cycle - launchCycle) / frameCycles } : {}),
      });
      activeIds.add(instanceId);
    };
    const pose = visuals.pose;
    if (pose?.clip === 'bile') {
      playProjectile(
        `duke-bile-projectile-${pose.startTick}`,
        DUKE_SPOT_ANIMS.bileProjectile,
        playerVisualPosition,
        pose.startTick,
        { ...DUKE_BILE_PROJECTILE, endCycle: dukeBileEndCycle(pose.target) },
      );
    }
    const ventClouds = new Map<string, { tile: Coordinate; startTick: number; idleTick: number; endTick: number }>();
    const play = (instanceId: string, spotAnimId: number, position: Coordinate, startTick: number) => {
      const status = updateOneShotSpotAnim(
        renderer,
        {
          instanceId,
          spotAnimId,
          startCycle: startTick * CYCLES_PER_TICK,
          transformSource: atGroundPosition(position),
          heightOffsetMode: 'sequence',
          // The orb burst (379) has a disc level with the floor.
          style: GROUND_STYLE,
          fallbackDurationCycles: CYCLES_PER_TICK,
        },
        cycle,
      );
      if (status === 'active') activeIds.add(instanceId);
    };

    for (const { tile, tick } of visuals.orbBursts ?? []) {
      play(`duke-orb-burst-${tick}`, DUKE_SPOT_ANIMS.orbBurst, tile, tick);
    }
    for (const { tile, tick } of visuals.orbWarnings ?? []) {
      play(`duke-orb-warning-${tick}`, DUKE_SPOT_ANIMS.orbWarning, tile, tick);
    }

    for (const hazard of [...visuals.hazards, ...(visuals.fadingEffects ?? [])]) {
      if (hazard.kind !== 'vent') continue;
      const { impactTick, expiresTick, tiles, landingTick, windupTick } = hazard;
      const tile = tiles[4];
      if (time < landingTick) {
        playProjectile(
          `duke-vent-${impactTick}`,
          DUKE_SPOT_ANIMS.spitProjectile,
          tile,
          windupTick,
          DUKE_VENT_PROJECTILE,
        );
        continue;
      }
      const key = `duke-vent-cloud-${tile[0]}-${tile[1]}`;
      const cloud = ventClouds.get(key);
      if (!cloud || landingTick >= cloud.startTick) {
        ventClouds.set(key, {
          tile,
          startTick: landingTick,
          idleTick: landingTick + DUKE_VENT_ARM_TICKS,
          endTick: expiresTick,
        });
      }
    }
    for (const [id, { tile, startTick, idleTick, endTick }] of ventClouds) {
      if (time >= endTick) {
        play(`${id}-end`, DUKE_SPOT_ANIMS.ventDespawn, tile, endTick);
      } else if (time < idleTick) {
        play(`${id}-spawn`, DUKE_SPOT_ANIMS.ventSpawn, tile, startTick);
      } else {
        const idleId = `${id}-idle`;
        renderer.upsert({
          instanceId: idleId,
          spotAnimId: DUKE_SPOT_ANIMS.ventIdle,
          transform: atGroundPosition(tile),
          lifecycle: { kind: 'duration', startTick: idleTick, endTick },
          // Sequence 10196 is marked one-shot in the cache. Repeat it while the vent is active.
          frameProgress: ((time - idleTick) % DUKE_VENT_SMOKE_CYCLE_TICKS) / DUKE_VENT_SMOKE_CYCLE_TICKS,
          heightOffsetMode: 'sequence',
          style: GROUND_STYLE,
        });
        activeIds.add(idleId);
      }
    }
    for (const id of this.activeIds) {
      if (!activeIds.has(id)) renderer.despawn(id);
    }
    this.activeIds = activeIds;
  }
}
