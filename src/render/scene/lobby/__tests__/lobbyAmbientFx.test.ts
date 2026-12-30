import { expect, it } from 'vitest';
import { LOBBY_CENTER, LOBBY_FLOOR_RADIUS } from '../../../../encounters/lobby/metadata';
import { STAR_BELT_ALPHA } from '../../lobbyEffectConfig';
import { buildPlazaDust, buildStarBelt } from '../lobbyAmbientFx';
import { LOBBY_EFFECT } from '../lobbyConstants';

const baseZ = 2.5;

it('rings the gallery with the star belt, far behind it and both above and below the glass', () => {
  const belt = buildStarBelt(baseZ);
  const bearings = new Set<string>();
  let [lowest, highest] = [Infinity, -Infinity];
  for (let i = 0; i < belt.positions.length; i += 3) {
    const [x, y, z] = belt.positions.subarray(i, i + 3);
    const [east, north] = [x - LOBBY_CENTER.x, y - LOBBY_CENTER.y];
    expect(Math.hypot(east, north)).toBeGreaterThan(LOBBY_FLOOR_RADIUS * 3);
    bearings.add(`${Math.sign(Math.round(east))},${Math.sign(Math.round(north))}`);
    lowest = Math.min(lowest, z - baseZ);
    highest = Math.max(highest, z - baseZ);
  }
  for (const quarter of ['-1,-1', '-1,1', '1,-1', '1,1']) expect(bearings).toContain(quarter);
  expect(lowest).toBeLessThan(-10);
  expect(highest).toBeGreaterThan(10);
  expect(new Set(belt.perVertexAlphas)).toEqual(new Set([Math.fround(STAR_BELT_ALPHA)]));
});

it.each([false, true])('gives the shader the height and the glass it needs per vertex (compact: %s)', (compact) => {
  const { positions, normals, uvs, uniforms } = buildStarBelt(baseZ, compact);
  const [effect, cellsPerTile, x, y] = uniforms?.u_animParams as number[];
  expect([effect, x, y]).toEqual([LOBBY_EFFECT.starBelt, LOBBY_CENTER.x, LOBBY_CENTER.y]);
  expect(uvs).toHaveLength((positions.length / 3) * 2);
  // Thousands of vertices: what breaks the rule is collected, and asserted once.
  const wrong: string[] = [];
  for (let v = 0; v < positions.length / 3; v++) {
    const [, latticeY, glass] = normals.subarray(v * 3, v * 3 + 3);
    const height = positions[v * 3 + 2] - baseZ;
    if (!(Math.abs(latticeY / cellsPerTile - height) < 0.0005)) wrong.push(`${v}: height ${latticeY}, not ${height}`);
    if (glass !== baseZ) wrong.push(`${v}: glass ${glass}`);
    const opacity = uvs?.[v * 2] ?? 0;
    if (!(opacity > 0 && opacity <= 1)) wrong.push(`${v}: opacity ${opacity}`);
  }
  expect(wrong).toEqual([]);
});

it('closes the belt on itself, with the same sky at both ends', () => {
  const { positions, normals, uvs = new Float32Array() } = buildStarBelt(baseZ);
  const last = Math.max(...normals.filter((_, i) => i % 3 === 0));
  const column = (at: number) =>
    Array.from({ length: positions.length / 3 }, (_, v) => v)
      .filter((v) => normals[v * 3] === at)
      .map((v) => [...positions.subarray(v * 3, v * 3 + 3), uvs[v * 2]]);
  expect(column(0).length).toBeGreaterThan(1);
  expect(column(last)).toEqual(column(0));
});

it('draws fewer, larger-spaced belt stars from a lighter mesh in a short scene', () => {
  const [full, compact] = [buildStarBelt(baseZ), buildStarBelt(baseZ, true)];
  expect(compact.positions.length).toBeLessThan(full.positions.length / 2);
  const cellsPerTile = ({ uniforms }: typeof full) => (uniforms?.u_animParams as number[])[1];
  expect(cellsPerTile(compact)).toBeLessThan(cellsPerTile(full));
});

/** Each mote once: where it starts, how it moves over its life, and its feathered shape. */
function motes(dust: ReturnType<typeof buildPlazaDust>) {
  const byCenter = new Map<string, { at: number[]; wind: number[]; lift: number; life: number; vertices: number[] }>();
  for (let v = 0; v < dust.positions.length / 3; v++) {
    const at = [...dust.positions.subarray(v * 3, v * 3 + 3)];
    const mote = byCenter.get(at.join()) ?? {
      at,
      wind: [...dust.normals.subarray(v * 3, v * 3 + 2)],
      lift: dust.uvs[v * 2],
      life: dust.uvs[v * 2 + 1],
      vertices: [],
    };
    mote.vertices.push(v);
    byCenter.set(at.join(), mote);
  }
  return [...byCenter.values()];
}

it('blows the dust south off the causeway in one wind, never through the glass', () => {
  const drift = motes(buildPlazaDust(baseZ));
  for (const { at, wind, lift, life } of drift) {
    expect(wind[1]).toBeLessThan(0);
    // Every mote takes the same heading, however fast it goes.
    expect(wind[0] / wind[1]).toBeCloseTo(drift[0].wind[0] / drift[0].wind[1], 4);
    expect(life).toBeGreaterThan(1.5);
    // The shader's eddies sway it by up to 0.22 more.
    expect(at[2] + Math.min(0, lift) - 0.22).toBeGreaterThan(baseZ);
  }
  const north = drift.map(({ at }) => at[1] - LOBBY_CENTER.y);
  expect(Math.min(...north)).toBeLessThan(0);
  expect(Math.max(...north)).toBeGreaterThan(LOBBY_FLOOR_RADIUS);
});

it('feathers every mote to nothing at its edge', () => {
  const dust = buildPlazaDust(baseZ);
  const { tileCoords, perVertexAlphas: alpha = new Float32Array() } = dust;
  expect(tileCoords).toHaveLength((dust.positions.length / 3) * 2);
  for (const { vertices } of motes(dust)) {
    for (const v of vertices) {
      const radius = Math.hypot(tileCoords[v * 2], tileCoords[v * 2 + 1]);
      if (radius === 0) expect(alpha[v]).toBeGreaterThan(0);
      else expect(alpha[v]).toBe(0);
    }
  }
});

it('keeps some of the same motes, in the same places, in a short scene', () => {
  const [full, compact] = [buildPlazaDust(baseZ), buildPlazaDust(baseZ, true)].map((dust) =>
    motes(dust).map(({ at }) => at.join()),
  );
  expect(compact.length).toBeGreaterThan(0);
  expect(compact.length).toBeLessThan(full.length / 2);
  expect(full).toEqual(expect.arrayContaining(compact));
});
