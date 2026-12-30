import { beforeAll, describe, expect, it } from 'vitest';
import { DUKE_NPC_ID } from '../../../../npcs/duke/duke';
import { YAMA_NPC_ID } from '../../../../npcs/yama/timing';
import { ArchiveNpcTypeLoader } from '../../../../rs/config/npctype/NpcTypeLoader';
import type { ModelData } from '../../../../rs/model/ModelData';
import { IndexModelLoader } from '../../../../rs/model/ModelLoader';
import { type NpcMeshData, NpcModelLoader } from '../../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../../test/helpers/real-cache';
import { AnimationSystem } from '../../../backends/picogl/AnimationSystem';
import { type BossPortraitPoser, createBossPortraitPoser } from '../../../preview/bossPortraitPoser';
import { lobbyDukeModelLoader, separateDuke } from '../lobbyDukeModel';

const VERTICES = ['verticesX', 'verticesY', 'verticesZ'] as const;

/** Directed edges of `model` with no face across them, as their ends' positions at rest. */
function openEdges(model: ModelData): [number[], number[]][] {
  const at = (v: number) => VERTICES.map((axis) => model[axis][v]).join();
  const edges = new Set<string>();
  for (let f = 0; f < model.faceCount; f++) {
    const [a, b, c] = [model.indices1[f], model.indices2[f], model.indices3[f]].map(at);
    for (const edge of [`${a} ${b}`, `${b} ${c}`, `${c} ${a}`]) edges.add(edge);
  }
  return [...edges]
    .map((edge) => edge.split(' '))
    .filter(([from, to]) => !edges.has(`${to} ${from}`))
    .map(([from, to]) => [from.split(',').map(Number), to.split(',').map(Number)]);
}

describe.skipIf(skipWithoutRealCache('pinned'))("the lobby's Duke Sucellus from the pinned cache", () => {
  let npcModels: NpcModelLoader;
  let models: IndexModelLoader;
  let animation: AnimationSystem;
  let duke: NpcModelLoader;
  let original: ModelData;
  let model: ModelData;

  beforeAll(async () => {
    const { cache, info } = await openRealCache([0, 1, 2, 7, 22], 'pinned');
    models = new IndexModelLoader(cache.getIndex(7));
    npcModels = new NpcModelLoader(new ArchiveNpcTypeLoader(info, cache.getIndex(2).getArchive(9)), models);
    animation = new AnimationSystem();
    animation.initialize(
      info,
      cache.getIndex(0),
      cache.getIndex(1),
      cache.getIndex(2).getArchive(12),
      cache.getIndex(22),
    );
    duke = lobbyDukeModelLoader({ npcModels, models });
    original = npcModels.loadNpcModelData(DUKE_NPC_ID)!.mergedModel!;
    model = duke.loadNpcModelData(DUKE_NPC_ID)!.mergedModel!;
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const poserOf = (loader: NpcModelLoader): BossPortraitPoser =>
    createBossPortraitPoser(loader, animation, { npcTypeId: DUKE_NPC_ID })!;

  it('leaves out the ice, every face and vertex of it, and keeps every bit of him', () => {
    const isIce = (hsl: number) => hsl >> 10 === 35 || hsl >> 10 === 36;
    expect(Array.from(original.faceColors).filter(isIce).length).toBeGreaterThan(100);
    expect(Array.from(model.faceColors).filter(isIce)).toEqual([]);
    expect(Array.from(model.faceAlphas ?? []).filter((alpha) => alpha !== 0)).toEqual([]);
    // The wall rises to twice his height behind him: nothing stands above or behind him now.
    expect(Math.min(...original.verticesY)).toBeLessThan(-900);
    expect(Math.min(...model.verticesY)).toBeGreaterThan(-500);
    expect(Math.max(...model.verticesZ)).toBeLessThan(300);
    // A click tests every vertex and face of the model, so none is left over.
    const used = new Set([...model.indices1, ...model.indices2, ...model.indices3]);
    expect(used.size).toBe(model.verticesCount);
    expect(Math.max(...used)).toBe(model.verticesCount - 1);
    // All that went is translucent, ice blue or behind where his own faces end.
    const faces = (of: ModelData) =>
      Array.from({ length: of.faceCount }, (_, f) =>
        [of.indices1[f], of.indices2[f], of.indices3[f]]
          .map((v) => VERTICES.map((axis) => of[axis][v]).join())
          .concat(String(of.faceColors[f]))
          .join(' '),
      );
    const left = new Set(faces(model));
    const lost = faces(original).filter(
      (face, f) =>
        !left.has(face) &&
        !original.faceAlphas?.[f] &&
        !isIce(original.faceColors[f]) &&
        (original.verticesZ[original.indices1[f]] +
          original.verticesZ[original.indices2[f]] +
          original.verticesZ[original.indices3[f]]) /
          3 <
          130,
    );
    expect(lost).toEqual([]);
  });

  it('is closed all round, open only where he meets the floor, so no turn shows a hollow back', () => {
    const open = openEdges(model).filter(([from, to]) => from[1] < 0 || to[1] < 0);
    // One pinprick by an eye on his flank is the model's own.
    expect(open.length).toBeLessThanOrEqual(6);
    for (const [from] of open) expect(from[2]).toBeLessThan(50);
  });

  it('winds his back outward: every face of it points away from his middle', () => {
    let back = 0;
    for (let f = 0; f < model.faceCount; f++) {
      const [a, b, c] = [model.indices1[f], model.indices2[f], model.indices3[f]].map((v) =>
        VERTICES.map((axis) => model[axis][v]),
      );
      if (Math.min(a[2], b[2], c[2]) < 120 || Math.max(a[2], b[2], c[2]) < 140) continue;
      back++;
      const [u, v] = [b, c].map((p) => p.map((value, k) => value - a[k]));
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      // The scene culls clockwise faces in its y-up view of this y-down model.
      expect(normal[0] * a[0] + normal[1] * a[1] + normal[2] * (a[2] - 100), String(f)).toBeGreaterThan(0);
    }
    expect(back).toBeGreaterThan(100);
  });

  it('plays his own idle: each of his faces moves exactly as in the fight, and his back moves with him', () => {
    const [whole, alone] = [poserOf(npcModels), poserOf(duke)];
    expect(alone.cycleMs).toBe(whole.cycleMs);
    const triangles = ({ positions, hslColors }: NpcMeshData) =>
      Array.from({ length: hslColors.length / 3 }, (_, t) => positions.slice(t * 9, t * 9 + 9).join());
    const shapes = new Set<string>();
    for (let ms = 0; ms < alone.cycleMs; ms += 300) {
      const drawn = triangles(alone.poseAt(ms));
      const native = new Set(triangles(whole.poseAt(ms)));
      // The back is appended after his own faces.
      const strangers = drawn.map((triangle) => !native.has(triangle));
      const own = strangers.indexOf(true);
      expect(own, `${ms} ms`).toBeGreaterThan(2000);
      shapes.add(drawn.slice(own).join());
    }
    expect(shapes.size).toBeGreaterThan(4);
  });

  it('leaves the shared loaders and the fight Duke as they were, and loads no one else', () => {
    const again = npcModels.loadNpcModelData(DUKE_NPC_ID)!.mergedModel!;
    expect(again.faceCount).toBe(original.faceCount);
    expect(again.verticesCount).toBe(original.verticesCount);
    expect(duke.loadNpcType(DUKE_NPC_ID)).toBe(npcModels.loadNpcType(DUKE_NPC_ID));
    expect(duke.loadNpcType(YAMA_NPC_ID)).toBeUndefined();
  });

  it('refuses a model without his open back rather than drawing the wrong figure', () => {
    const other = models.getModel(npcModels.loadNpcType(YAMA_NPC_ID)!.modelIds![0])!;
    expect(() => separateDuke(other)).toThrow(/open rim/);
  });
});
