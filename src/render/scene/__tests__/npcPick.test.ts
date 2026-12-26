import { describe, expect, it } from 'vitest';
import type { Coordinate } from '../../../types/simulation';
import { type NpcActorResolver, pickNpcsAtScreen, type Ray3D, screenNpcModelHitDepth } from '../npcPick';
import type { NpcHitTestData } from '../types';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const VIEW = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -5, 1];
const WIDTH = 800;
const HEIGHT = 600;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };

const RAY: Ray3D = { origin: { x: 0, y: 0, z: 5 }, direction: { x: 0, y: 0, z: -1 } };

interface EntryOpts {
  /** World-space z translation (controls pick depth; nearer = larger tz). */
  tz?: number;
  vertexZ?: number | readonly [number, number];
  /** Per-face color layer; -2 marks an invisible (unclickable) face. */
  faceColors3?: Int32Array | null;
  behindCamera?: boolean;
}

function makeCenterEntry(
  actorId: string,
  { tz = 0, vertexZ = 0, faceColors3 = null, behindCamera = false }: EntryOpts = {},
): { actorId: string; hitTestData: NpcHitTestData } {
  const scale = 1 / 128;
  const w15 = behindCamera ? -1 : 1;
  const modelMatrix = new Float32Array([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, 0, tz, w15]);
  const hasTwoFaces = typeof vertexZ !== 'number';
  const verticesX = hasTwoFaces ? [-50, 50, 0, -50, 50, 0] : [-50, 50, 0];
  const verticesY = hasTwoFaces ? [-50, -50, 50, -50, -50, 50] : [-50, -50, 50];
  const verticesZ = hasTwoFaces
    ? [vertexZ[0], vertexZ[0], vertexZ[0], vertexZ[1], vertexZ[1], vertexZ[1]]
    : [vertexZ, vertexZ, vertexZ];
  return {
    actorId,
    hitTestData: {
      verticesX: new Int32Array(verticesX),
      verticesY: new Int32Array(verticesY),
      verticesZ: new Int32Array(verticesZ),
      verticesCount: verticesZ.length,
      indices1: new Int32Array(hasTwoFaces ? [0, 3] : [0]),
      indices2: new Int32Array(hasTwoFaces ? [1, 4] : [1]),
      indices3: new Int32Array(hasTwoFaces ? [2, 5] : [2]),
      faceCount: hasTwoFaces ? 2 : 1,
      faceColors3,
      modelMatrix,
    },
  };
}

const identityResolver: NpcActorResolver = (rawActorId) => ({
  actorId: rawActorId,
  npcTypeId: 100,
  position: [1, 2] as Coordinate,
});

function pick(
  screenPx: { x: number; y: number },
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
  resolver: NpcActorResolver = identityResolver,
) {
  return pickNpcsAtScreen(screenPx, RAY, entries, VIEW, IDENTITY, WIDTH, HEIGHT, resolver)[0] ?? null;
}

describe('pickNpcsAtScreen nearest hit', () => {
  it('picks an NPC whose animated model covers the cursor', () => {
    const picked = pick(CENTER, [makeCenterEntry('npc-a')]);
    expect(picked?.actorId).toBe('npc-a');
    expect(picked?.npcTypeId).toBe(100);
  });

  it('returns null when the cursor is off the model', () => {
    expect(pick({ x: 40, y: 40 }, [makeCenterEntry('npc-a')])).toBeNull();
  });

  it('returns the nearest NPC when several overlap on screen', () => {
    const entries = [makeCenterEntry('far', { tz: 0 }), makeCenterEntry('near', { tz: 2 })];
    expect(pick(CENTER, entries)?.actorId).toBe('near');
    expect(pick(CENTER, [entries[1], entries[0]])?.actorId).toBe('near');
  });

  it('ignores faces marked invisible (faceColors3 === -2)', () => {
    const entry = makeCenterEntry('hidden', { faceColors3: new Int32Array([-2]) });
    expect(pick(CENTER, [entry])).toBeNull();
  });

  it('ignores faces whose vertices are behind the camera', () => {
    const entry = makeCenterEntry('behind', { behindCamera: true });
    expect(pick(CENTER, [entry])).toBeNull();
  });

  it('remaps the primary-npc singleton id to the sim boss identity', () => {
    const bossResolver: NpcActorResolver = (rawActorId) =>
      rawActorId === 'primary-npc' ? { actorId: 'test-boss', npcTypeId: 1234, position: [31, 36] as Coordinate } : null;
    const picked = pick(CENTER, [makeCenterEntry('primary-npc')], bossResolver);
    expect(picked?.actorId).toBe('test-boss');
    expect(picked?.npcTypeId).toBe(1234);
    expect(picked?.position).toEqual([31, 36]);
  });

  it('skips a hit whose actor cannot be resolved and falls through to a resolvable one', () => {
    const resolver: NpcActorResolver = (rawActorId) =>
      rawActorId === 'ghost' ? null : { actorId: rawActorId, npcTypeId: 7, position: [0, 0] as Coordinate };
    const entries = [makeCenterEntry('ghost', { tz: 4 }), makeCenterEntry('real', { tz: 0 })];
    expect(pick(CENTER, entries, resolver)?.actorId).toBe('real');
  });
});

describe('screenNpcModelHitDepth', () => {
  it('returns the nearest integer depth among every hit face', () => {
    const entry = makeCenterEntry('layered', { vertexZ: [480, 512] });

    expect(screenNpcModelHitDepth(CENTER, entry.hitTestData, VIEW, IDENTITY, WIDTH, HEIGHT)).toBe(20550);
  });

  describe('at the edges of a model', () => {
    const hits = (x: number, y: number, { hitTestData }: ReturnType<typeof makeCenterEntry>, projection = IDENTITY) =>
      screenNpcModelHitDepth({ x, y }, hitTestData, VIEW, projection, WIDTH, HEIGHT) !== null;

    it('reaches exactly 5 px past the model on every side', () => {
      // One face from 200 to 600 across and 150 to 450 down.
      const entry = makeCenterEntry('square');
      entry.hitTestData.verticesX = new Int32Array([-64, 64, 0]);
      entry.hitTestData.verticesY = new Int32Array([-64, -64, 64]);
      for (const [x, y, outX, outY] of [
        [195, 300, -1, 0],
        [605, 300, 1, 0],
        [400, 145, 0, -1],
        [400, 455, 0, 1],
      ]) {
        expect(hits(x, y, entry), `${x},${y}`).toBe(true);
        expect(hits(x + outX * 0.001, y + outY * 0.001, entry), `past ${x},${y}`).toBe(false);
      }
    });

    it('follows the pose, not where the model was a frame ago', () => {
      const entry = makeCenterEntry('moving');
      expect([hits(400, 300, entry), hits(700, 300, entry)]).toEqual([true, false]);
      entry.hitTestData.verticesX = new Int32Array([46, 146, 96]);
      expect([hits(400, 300, entry), hits(700, 300, entry)]).toEqual([false, true]);
    });

    it('misses between two faces, and where only a hidden face or an unused vertex reaches', () => {
      const entry = makeCenterEntry('spread', { vertexZ: [0, 0] });
      entry.hitTestData.verticesX = new Int32Array([-110, -90, -100, 90, 110, 100]);
      expect([hits(88, 300, entry), hits(400, 300, entry), hits(712, 300, entry)]).toEqual([true, false, true]);
      entry.hitTestData.faceColors3 = new Int32Array([0, -2]);
      expect([hits(88, 300, entry), hits(712, 300, entry)]).toEqual([true, false]);
      entry.hitTestData.faceColors3 = null;
      entry.hitTestData.faceCount = 1;
      expect([hits(88, 300, entry), hits(712, 300, entry)]).toEqual([true, false]);
    });

    it('still hits the faces in front of the camera when others of the model are behind it', () => {
      // `w` is the distance in front of the camera, which stands 5 tiles up looking down.
      const perspective = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0];
      const entry = makeCenterEntry('straddling', { vertexZ: [0, 6 * 128] });
      expect(hits(CENTER.x, CENTER.y, entry, perspective)).toBe(true);
      // A face with one corner behind the camera is skipped whole.
      entry.hitTestData.verticesZ = new Int32Array([0, 0, 6 * 128, 6 * 128, 6 * 128, 6 * 128]);
      expect(hits(CENTER.x, CENTER.y, entry, perspective)).toBe(false);
    });
  });
});

function pickAll(
  screenPx: { x: number; y: number },
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
  resolver: NpcActorResolver = identityResolver,
) {
  return pickNpcsAtScreen(screenPx, RAY, entries, VIEW, IDENTITY, WIDTH, HEIGHT, resolver);
}

describe('pickNpcsAtScreen', () => {
  it('orders overlapping NPCs by the nearest hit face instead of the model origin', () => {
    const picked = pickAll(CENTER, [
      makeCenterEntry('near-face', { tz: 0, vertexZ: 512 }),
      makeCenterEntry('near-origin', { tz: 2, vertexZ: -512 }),
    ]);

    expect(picked.map((hit) => hit.actorId)).toEqual(['near-face', 'near-origin']);
  });

  it('returns every stacked NPC under the cursor, nearest first', () => {
    const picked = pickAll(CENTER, [
      makeCenterEntry('far', { tz: 0 }),
      makeCenterEntry('near', { tz: 2 }),
      makeCenterEntry('mid', { tz: 1 }),
    ]);
    expect(picked.map((hit) => hit.actorId)).toEqual(['near', 'mid', 'far']);
  });

  it('distinguishes tile-space depths before truncating in client units', () => {
    const picked = pickAll(CENTER, [
      makeCenterEntry('farther', { vertexZ: 480 }),
      makeCenterEntry('nearer', { vertexZ: 512 }),
    ]);
    expect(picked.map((hit) => hit.actorId)).toEqual(['nearer', 'farther']);
    expect(picked.map((hit) => hit.distance)).toEqual([20550, 29766]);
  });

  it('keeps scene order for a genuine equal integer client-depth tie', () => {
    const picked = pickAll(CENTER, [
      makeCenterEntry('first', { vertexZ: 512 }),
      makeCenterEntry('second', { tz: 1 / 65536, vertexZ: 512 }),
    ]);
    expect(picked.map((hit) => hit.actorId)).toEqual(['first', 'second']);
    expect(picked.map((hit) => hit.distance)).toEqual([20550, 20550]);
  });

  it('excludes NPCs the cursor misses', () => {
    const picked = pickAll(CENTER, [
      makeCenterEntry('visible'),
      makeCenterEntry('hidden', { faceColors3: new Int32Array([-2]) }),
      makeCenterEntry('behind', { behindCamera: true }),
    ]);
    expect(picked.map((hit) => hit.actorId)).toEqual(['visible']);
  });

  it('returns an empty array when nothing is under the cursor', () => {
    expect(pickAll({ x: 40, y: 40 }, [makeCenterEntry('npc-a')])).toEqual([]);
  });

  it('collapses entries resolving to one actor, keeping its nearest hit', () => {
    const bossResolver: NpcActorResolver = () => ({
      actorId: 'test-boss',
      npcTypeId: 1234,
      position: [31, 36] as Coordinate,
    });
    const picked = pickAll(
      CENTER,
      [makeCenterEntry('primary-npc', { tz: 0 }), makeCenterEntry('test-boss', { tz: 2 })],
      bossResolver,
    );
    expect(picked).toHaveLength(1);
    expect(picked[0]?.distance).toBe(151622);
  });

  it('puts the same NPC on top as the nearest-hit helper', () => {
    const entries = [makeCenterEntry('far', { tz: 0 }), makeCenterEntry('near', { tz: 2 })];
    expect(pickAll(CENTER, entries)[0]?.actorId).toBe(pick(CENTER, entries)?.actorId);
  });
});

function makeSmallEntry(
  actorId: string,
  { useBoundingBox = false, tz = 0 }: { useBoundingBox?: boolean; tz?: number } = {},
): { actorId: string; hitTestData: NpcHitTestData } {
  const scale = 1 / 128;
  return {
    actorId,
    hitTestData: {
      verticesX: new Int32Array([0, 10, 0]),
      verticesY: new Int32Array([0, 0, 10]),
      verticesZ: new Int32Array([0, 0, 0]),
      verticesCount: 3,
      indices1: new Int32Array([0]),
      indices2: new Int32Array([1]),
      indices3: new Int32Array([2]),
      faceCount: 1,
      faceColors3: null,
      modelMatrix: new Float32Array([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, 0, tz, 1]),
      useBoundingBox,
    },
  };
}

describe('sunken NPC', () => {
  // The cursor is on the one face, straight below the camera; `x` puts the ray's ground point off the NPC's tile.
  const pickSunken = (height: number, x: number, sunken = true) => {
    const entry = makeCenterEntry('sunken');
    const { verticesY } = entry.hitTestData;
    const scale = 1 / 128;
    const hitTestData = {
      ...entry.hitTestData,
      // As an NPC's own model: its Y points down, its Z lies on the ground.
      verticesY: new Int32Array(verticesY.length).fill(-height),
      verticesZ: verticesY,
      modelMatrix: new Float32Array([scale, 0, 0, 0, 0, 0, -scale, 0, 0, scale, 0, 0, 0, 0, 0, 1]),
      ...(sunken ? { sunkenSize: 1 } : {}),
    };
    const ray = { ...RAY, origin: { ...RAY.origin, x } };
    return pickNpcsAtScreen(CENTER, ray, [{ ...entry, hitTestData }], VIEW, IDENTITY, WIDTH, HEIGHT, identityResolver);
  };

  it('takes a click on its part below the ground over its own tiles only', () => {
    expect(pickSunken(-10, 0)).toHaveLength(1);
    expect(pickSunken(-10, 0.6)).toEqual([]);
    expect(pickSunken(10, 0.6)).toHaveLength(1);
    expect(pickSunken(-10, 0.6, false)).toHaveLength(1);
  });
});

describe('size-1 NPC bounding-box clickbox', () => {
  const BESIDE_MODEL = { x: 520, y: 300 };
  const OUTSIDE_BOX = { x: 600, y: 300 };

  it('picks a one-tile NPC anywhere inside its projected bounding box', () => {
    // The client returns the AABB itself as the clickbox for a bounding-box model
    // (RuneLite `Perspective.getClickbox`), so a cursor nowhere near a face still hits.
    expect(pick(BESIDE_MODEL, [makeSmallEntry('healer', { useBoundingBox: true })])?.actorId).toBe('healer');
  });

  it('keeps the per-face clickbox for an NPC larger than one tile', () => {
    expect(pick(BESIDE_MODEL, [makeSmallEntry('jad')])).toBeNull();
  });

  it('still misses a one-tile NPC outside its padded box', () => {
    expect(pick(OUTSIDE_BOX, [makeSmallEntry('healer', { useBoundingBox: true })])).toBeNull();
  });

  it('gives a one-tile NPC no priority over a nearer NPC it overlaps', () => {
    // Both cover the center; the boss is nearer, so it still heads the menu. The box
    // widens WHERE a small NPC can be hit, never WHICH NPC wins a stack.
    const picked = pickAll(CENTER, [
      makeSmallEntry('healer', { useBoundingBox: true }),
      makeCenterEntry('boss', { tz: 2 }),
    ]);
    expect(picked.map((hit) => hit.actorId)).toEqual(['boss', 'healer']);
  });
});

describe('models that prefer their drawn faces', () => {
  /** Outside the slope of the near triangle, but inside its face's bounds. */
  const BESIDE_SLOPE = { x: CENTER.x - 120, y: CENTER.y - 90 };
  const prefer = (entry: ReturnType<typeof makeCenterEntry>) => ({
    ...entry,
    hitTestData: { ...entry.hitTestData, prefersDrawnFaces: true },
  });
  /** One face over the whole viewport, behind the center triangle. */
  const wide = (actorId: string, tz: number) => {
    const entry = makeCenterEntry(actorId, { tz });
    entry.hitTestData.verticesX = new Int32Array([-1000, 1000, 0]);
    entry.hitTestData.verticesY = new Int32Array([-1000, -1000, 1000]);
    return entry;
  };
  const [far, near] = [wide('far', 0), makeCenterEntry('near', { tz: 2 })];

  it('puts the one drawn under the cursor before a nearer one that only reaches it', () => {
    // The client's order, by depth alone, for models that do not ask.
    const plain = pickAll(BESIDE_SLOPE, [far, near]);
    expect(plain.map(({ actorId }) => actorId)).toEqual(['near', 'far']);
    const picks = pickAll(BESIDE_SLOPE, [prefer(far), prefer(near)]);
    // Both are still there, at the depths they had.
    expect(picks).toEqual([plain[1], plain[0]]);
  });

  it('keeps depth order where both are drawn, and where neither is', () => {
    expect(pickAll(CENTER, [prefer(far), prefer(near)]).map(({ actorId }) => actorId)).toEqual(['near', 'far']);
    const pair = [prefer(makeCenterEntry('behind', { tz: 0 })), prefer(near)];
    expect(pickAll(BESIDE_SLOPE, pair).map(({ actorId }) => actorId)).toEqual(['near', 'behind']);
  });

  it('keeps the margin around a model standing alone', () => {
    expect(pick(BESIDE_SLOPE, [prefer(near)])).toEqual(pick(BESIDE_SLOPE, [near]));
    expect(pick(BESIDE_SLOPE, [near])).not.toBeNull();
  });

  it('counts neither a hidden face nor one collapsed to nothing as drawn', () => {
    const collapsed = makeCenterEntry('collapsed', { tz: 2, vertexZ: [0, 0] });
    // The second face, all at one point beside the cursor, stands within its margin.
    collapsed.hitTestData.verticesX = new Int32Array([-50, 50, 0, -38, -38, -38]);
    collapsed.hitTestData.verticesY = new Int32Array([-50, -50, 50, 38, 38, 38]);
    expect(pickAll(BESIDE_SLOPE, [prefer(collapsed), prefer(far)]).map(({ actorId }) => actorId)).toEqual([
      'far',
      'collapsed',
    ]);
    const hidden = wide('hidden', 2);
    hidden.hitTestData.faceColors3 = new Int32Array([-2]);
    expect(pickAll(BESIDE_SLOPE, [prefer(hidden), prefer(far)]).map(({ actorId }) => actorId)).toEqual(['far']);
  });
});
