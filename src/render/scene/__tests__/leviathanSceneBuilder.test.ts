import { describe, expect, it } from 'vitest';
import { isInsidePathfinderArea, PATHFINDER_ID } from '../../../encounters/leviathan/pathfinder';
import type { Coordinate } from '../../../types/simulation';
import type { NpcMesh3DCommand, RenderQueue } from '../../core/commands';
import {
  LeviathanSceneCompositor,
  PATHFINDER_GLOW,
  pathfinderAreaBounds,
  pathfinderAreaEdges,
  pathfinderGlow,
} from '../leviathanSceneBuilder';

describe('pathfinder area outline', () => {
  it('bounds exactly the tiles the mechanic counts as inside', () => {
    const position: Coordinate = [26, 41];
    const centre: Coordinate = [27, 42];
    const [[minX, minY], [maxX, maxY]] = pathfinderAreaBounds(position);
    expect([maxX - minX + 1, maxY - minY + 1]).toEqual([7, 7]);
    for (let x = minX - 2; x <= maxX + 2; x++) {
      for (let y = minY - 2; y <= maxY + 2; y++) {
        const outlined = x >= minX && x <= maxX && y >= minY && y <= maxY;
        expect(outlined, `${x},${y}`).toBe(isInsidePathfinderArea(centre, [x, y]));
      }
    }
  });

  it('draws a closed square on the outer tile corners', () => {
    expect(pathfinderAreaEdges([10, 20])).toEqual([
      [
        [8, 18],
        [15, 18],
      ],
      [
        [15, 18],
        [15, 25],
      ],
      [
        [15, 25],
        [8, 25],
      ],
      [
        [8, 25],
        [8, 18],
      ],
    ]);
  });
});

describe('pathfinder glow', () => {
  const pathfinder = { id: PATHFINDER_ID, alive: true, position: [26, 41] as Coordinate };
  const state = (playerPosition: Coordinate, npcs = [pathfinder]) =>
    ({ npcs, playerPosition }) as unknown as Parameters<typeof pathfinderGlow>[0];

  it("glows the recorded tint on a player inside the live pathfinder's area, edge included", () => {
    expect(pathfinderGlow(state([27, 42]))).toBe(PATHFINDER_GLOW);
    expect(pathfinderGlow(state([30, 45]))).toBe(PATHFINDER_GLOW);
    expect(PATHFINDER_GLOW).toEqual([9, 7, 70, 70]);
  });

  it('has no glow outside its area, or with no pathfinder up', () => {
    expect(pathfinderGlow(state([31, 42]))).toBeNull();
    expect(pathfinderGlow(state([27, 42], []))).toBeNull();
    expect(pathfinderGlow(state([27, 42], [{ ...pathfinder, alive: false }]))).toBeNull();
  });
});

describe('tile overlays on a floor LOC', () => {
  it('get new mesh ids once the floor lifts them, so the renderer drops the buffers at the old height', () => {
    const scene = new LeviathanSceneCompositor();
    const bounds = { minX: 0, maxX: 7, minY: 0, maxY: 7, width: 8, height: 8 };
    const ground = Array.from({ length: 9 }, () => new Int32Array(9));
    const draw = () => {
      const queue = { commands: [] as NpcMesh3DCommand[] };
      const target = queue as unknown as RenderQueue;
      scene['pushTileMesh3D'](target, 3, 3, 100, 0.5, 'fill', 0, 0);
      scene['buildTileGrid3D'](target, { color: '#ffffff', opacity: 0.5, width: 1 });
      queue.commands.push(
        scene['createOutlineMesh3D'](3, 3, 3, 3, 100),
        scene['createCornerOutlineMesh3D'](3, 3, 100),
        ...(scene['createJoinedEdgeCommands'](
          [
            [
              [3, 3],
              [4, 3],
            ],
            [
              [4, 3],
              [4, 4],
            ],
          ],
          null,
          { color: { r: 1, g: 1, b: 1, a: 1 }, widthPx: 2, hslColor: 100, zIndex: 0 },
        ) as NpcMesh3DCommand[]),
      );
      return queue.commands;
    };
    const highest = ({ positions }: NpcMesh3DCommand) => Math.max(...positions.filter((_, i) => i % 3 === 2));

    scene['prepareCenterTerrain'](ground, bounds);
    const before = draw();
    scene['floorHeights'] = new Map([['3,3', -128]]);
    scene['prepareCenterTerrain'](ground, bounds);
    const after = draw();

    expect(after).toHaveLength(before.length);
    after.forEach((command, i) => {
      expect(highest(command)).toBeCloseTo(highest(before[i]) + 1);
      expect(command.meshId).not.toBe(before[i].meshId);
    });
    // Still cached from frame to frame.
    expect(draw().map(({ meshId }) => meshId)).toEqual(after.map(({ meshId }) => meshId));
  });
});
