import { describe, expect, it } from 'vitest';
import { isInsidePathfinderArea, PATHFINDER_ID } from '../../../encounters/leviathan/pathfinder';
import { MAX_LEVELS, type MapSquareData } from '../../../rs/map/MapLoader';
import { createTerrainContext } from '../../../rs/map/mapSquareBlock';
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
  // Its south-west tile (26, 41): centre (27, 42).
  const pathfinder = { id: PATHFINDER_ID, alive: true, position: [27, 41], previousPosition: [26, 41] };
  const state = (playerPreviousPosition: Coordinate, npcs: object[] = [pathfinder]) =>
    ({ npcs, playerPreviousPosition }) as unknown as Parameters<typeof pathfinderGlow>[0];

  it('glows the recorded tint within 2 tiles of its centre as the tick began, edge included', () => {
    expect(pathfinderGlow(state([27, 42]))).toBe(PATHFINDER_GLOW);
    expect(pathfinderGlow(state([29, 44]))).toBe(PATHFINDER_GLOW);
    expect(pathfinderGlow(state([25, 40]))).toBe(PATHFINDER_GLOW);
    expect(PATHFINDER_GLOW).toEqual([9, 7, 70, 70]);
  });

  it('has no glow 3 tiles out, though that is still inside its 7×7 area, as recorded', () => {
    expect(isInsidePathfinderArea([27, 42], [30, 42])).toBe(true);
    expect(pathfinderGlow(state([30, 42]))).toBeNull();
    expect(pathfinderGlow(state([24, 45]))).toBeNull();
  });

  it('judges from where both stood as the tick began, not where they stand now', () => {
    // Now (28, 42) is the centre and the player 3 out of the old one: no glow, as P1 7147.
    expect(pathfinderGlow(state([30, 43]))).toBeNull();
    expect(pathfinderGlow(state([29, 43]))).toBe(PATHFINDER_GLOW);
  });

  it('has no glow with no pathfinder up', () => {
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

  /** Corner heights by distance along x: the platform's rim as the cache has it at y 36, pool floor from x 30 on. */
  function platformRim() {
    const level = <T>(make: () => T) => Array.from({ length: MAX_LEVELS }, () => Array.from({ length: 64 }, make));
    const heights = (column: (x: number) => number) =>
      Array.from({ length: 65 }, (_, x) => new Int32Array(65).fill(column(x)));
    const platform = (x: number) => x >= 22 && x <= 29;
    const map: MapSquareData = {
      mapX: 32,
      mapY: 99,
      tileHeights: Array.from({ length: MAX_LEVELS }, (_, l) =>
        heights((x) => (platform(x) ? -144 : -88) - (l === 1 ? 104 : 0)),
      ),
      tileUnderlays: level(() => new Uint16Array(64)),
      tileOverlays: level(() => new Int16Array(64)),
      tileShapes: level(() => new Uint8Array(64)),
      tileRotations: level(() => new Uint8Array(64)),
      tileRenderFlags: level(() => new Uint8Array(64)),
      tileLightOcclusions: Array.from({ length: MAX_LEVELS }, () =>
        Array.from({ length: 65 }, () => new Uint8Array(65)),
      ),
    };
    const floors = new Map<string, number>();
    for (let y = 0; y < 64; y++) {
      for (let x = 21; x <= 29; x++) map.tileRenderFlags[1][x][y] = 2;
      for (let x = 22; x <= 28; x++) floors.set(`${x},${y}`, -248);
    }
    const scene = new LeviathanSceneCompositor();
    scene['surfaceHeightResolver'].setTerrain([
      {
        terrain: createTerrainContext(map, (x, y) => (x === 32 && y === 99 ? map : undefined)),
        tileOffsetX: 0,
        tileOffsetY: 0,
      },
    ]);
    scene['floorHeights'] = floors;
    scene['prepareCenterTerrain'](map.tileHeights[0], { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 });
    return scene;
  }

  /** Cache height units (up is positive) of an outline's vertices by their x, without the lift off the floor. */
  const outlineHeights = ({ positions }: NpcMesh3DCommand) => {
    const heights = new Map<number, Set<number>>();
    for (let i = 0; i < positions.length; i += 3) {
      const x = Math.round(positions[i]);
      heights.set(x, (heights.get(x) ?? new Set()).add(Math.round((positions[i + 2] - 0.01) * 128)));
    }
    return Object.fromEntries([...heights].map(([x, values]) => [x, [...values]]));
  };

  it('keep a rim tile on its bridge level, as the client does, instead of running down to the ground', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](21, 36, 21, 36, 100))).toEqual({ 21: [192], 22: [248] });
  });

  it('keep the ground beside the platform flat, off the floor top its corner shares', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](20, 36, 20, 36, 100))).toEqual({ 20: [88], 21: [88] });
  });

  it('run straight between the corners of a larger area, over whatever lies between', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](20, 34, 22, 36, 100))).toEqual({
      20: [192],
      21: [211],
      22: [229],
      23: [248],
    });
  });
});
