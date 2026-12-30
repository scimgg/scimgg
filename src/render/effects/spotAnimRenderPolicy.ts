import type { SpotAnimMeshData } from '../../rs/model/SpotAnimModelLoader';
import type { SpotAnimStyle } from './spotAnimTypes';

/**
 * The legacy forward depth bias in NDC for a tile graphic that is not a ground graphic. It pulls
 * about 72 OSRS units at 30 tiles. Its remaining users: tile cues an encounter lists in
 * `floorSpotAnimIds` (Leviathan's Smoke Blast wave) and Olm's douse splashes that reach under the
 * floor from their sent height. Ground graphics use {@link GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS}
 * instead (docs/architecture/rendering.md#ground-graphic-depth).
 */
export const FLOOR_EFFECT_DEPTH_BIAS = 0.0005;

/**
 * A ground graphic's depth bias: 32 D24 window-depth steps in NDC, toward the camera under
 * reversed-Z. It settles exact ties with coplanar floor faces while pulling under one OSRS unit
 * even at 30 tiles. The same tie-break serves NPC models with faces level with the floor at their
 * feet, encounter floor LOCs, and NPC surface overlays drawn over the model's own faces.
 */
export const GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS = (32 * 2) / (2 ** 24 - 1);

/**
 * How far under its origin, in OSRS units, a ground graphic's floor disc may sit and still be
 * lifted onto the floor. The deepest substantial disc measured in the cache-2772 effects is 3 units
 * down (Leviathan's rubble); geometry meant to stay hidden under the floor (Vardorvis's spikes and
 * tendrils) starts 5 or more units down.
 */
export const SUNKEN_FLOOR_DISC_MAX_DEPTH = 4;

/**
 * The least a disc covers in one frame, as twice its area in OSRS units squared (the cross product's
 * length): 1/64 tile², a square an eighth of a tile across. A stray sliver below it, such as two triangles in
 * one of the Elder maul special's 23 frames, is no floor disc.
 */
const MIN_FLOOR_DISC_DOUBLE_AREA = (2 * 128 * 128) / 64;

/** Below this the scene shader discards a fragment, so a face this transparent draws nothing (a float there). */
const VISIBLE_ALPHA = Math.fround(0.01);

/**
 * How far below its origin, in OSRS units, the lowest floor disc of `meshes` sits; 0 when there is
 * none. A disc is the visible, level, upward-facing triangles at one depth, at most
 * {@link SUNKEN_FLOOR_DISC_MAX_DEPTH} down, covering at least 1/64 tile² in a single frame; the
 * deepest over every frame counts. OSRS paints a graphic over the floor it stands on, so a disc
 * modelled a unit or two under it still shows there; a depth-tested draw hides it.
 *
 * Model space is OSRS's, Y down. The spotanim model matrix maps model (x, y, z) to world
 * (x, z, -y), a proper rotation, so a triangle faces up when its normal's Y is negative.
 */
export function sunkenFloorDiscDepth(meshes: readonly Pick<SpotAnimMeshData, 'positions' | 'alphas'>[]): number {
  let depth = 0;
  const areaByDepth = new Map<number, number>();
  for (const { positions, alphas } of meshes) {
    areaByDepth.clear();
    for (let vertex = 0; vertex + 2 < positions.length / 3; vertex += 3) {
      const y = positions[vertex * 3 + 1];
      if (y <= depth || y > SUNKEN_FLOOR_DISC_MAX_DEPTH) continue;
      if (positions[vertex * 3 + 4] !== y || positions[vertex * 3 + 7] !== y) continue;
      if ((alphas?.[vertex] ?? 1) < VISIBLE_ALPHA) continue;
      const ax = positions[vertex * 3];
      const az = positions[vertex * 3 + 2];
      const normalY =
        (positions[vertex * 3 + 5] - az) * (positions[vertex * 3 + 6] - ax) -
        (positions[vertex * 3 + 3] - ax) * (positions[vertex * 3 + 8] - az);
      if (normalY < 0) areaByDepth.set(y, (areaByDepth.get(y) ?? 0) - normalY);
    }
    for (const [y, doubleArea] of areaByDepth) {
      if (y > depth && doubleArea >= MIN_FLOOR_DISC_DOUBLE_AREA) depth = y;
    }
  }
  return depth;
}

export const PROJECTILE_FLIGHT_STYLE = {
  cullFace: 'back',
  requireTransparentSort: true,
} as const satisfies SpotAnimStyle;
