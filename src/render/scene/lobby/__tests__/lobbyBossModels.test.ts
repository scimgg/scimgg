import { beforeAll, describe, expect, it, vi } from 'vitest';
import { LobbyEncounter } from '../../../../encounters/lobby/LobbyEncounter';
import { LOBBY_BOSS_NPCS, LOBBY_CENTER } from '../../../../encounters/lobby/metadata';
import { encounterDefaultCamera, encounterPresentationModuleForKind } from '../../../../encounters/presentationModules';
import { VERZIK_PHASE_THREE_NPC_ID, VERZIK_PHASE_THREE_SIZE } from '../../../../encounters/verzik/constants';
import { GRAARDOR_NPC_ID, GRAARDOR_SIZE } from '../../../../npcs/bandos/constants';
import { DUKE_NPC_ID } from '../../../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../../../npcs/leviathan/leviathan';
import {
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
} from '../../../../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../../../../npcs/vardorvis/vardorvis';
import { WHISPERER_NPC_ID, WHISPERER_SIZE } from '../../../../npcs/whisperer/whisperer';
import { ZULRAH_RANGED_NPC_ID } from '../../../../npcs/zulrah/constants';
import type { LocType } from '../../../../rs/config/loctype/LocType';
import type { LocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import type { NpcType } from '../../../../rs/config/npctype/NpcType';
import { ArchiveNpcTypeLoader } from '../../../../rs/config/npctype/NpcTypeLoader';
import type { ModelLoader } from '../../../../rs/model/ModelLoader';
import { IndexModelLoader } from '../../../../rs/model/ModelLoader';
import { NpcModelLoader, YAMA_NPC_ID } from '../../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../../test/helpers/real-cache';
import { AnimationSystem } from '../../../backends/picogl/AnimationSystem';
import sceneFragSource from '../../../backends/picogl/shaders/scene.frag.glsl';
import sceneEffectsVertSource from '../../../backends/picogl/shaders/scene-effects.vert.glsl';
import type { Mesh3DCommand, NpcMesh3DCommand, RenderCommand } from '../../../core/commands';
import { type LocFigureModelLoaders, locFigureModelLoader } from '../../../npc/locFigureModelLoader';
import { NpcInstanceManager, PRIMARY_NPC_ACTOR_ID } from '../../../npc/NpcInstanceManager';
import { createProjection3D } from '../../../projections/Projection3D';
import { pickNpcsAtScreen } from '../../npcPick';
import {
  LOBBY_BOSS_SNAPSHOTS,
  loadLobbyBossNpcTypes,
  lobbyNpcRenderId,
  syncLobbyNpcInstances,
} from '../lobbyAnimations';
import {
  applyLobbyBossTransforms,
  drawLobbyStatues,
  type LobbyFootprintCache,
  type LobbyNpcInstanceManagerLike,
  LobbyStatueLooks,
  lobbyStatueReflections,
  remapLobbyHitTestData,
  trimLobbyHitTestData,
} from '../lobbyBossModels';
import { LOBBY_DISPLAY_SIZE, LOBBY_EFFECT } from '../lobbyConstants';
import { LobbyExploreCamera } from '../lobbyExploreCamera';
import { posedVertices } from './posedVertices';

/** Actor id the transform writes under, accounting for the Yama primary-NPC remap. */
function actorIdOf(boss: (typeof LOBBY_BOSS_NPCS)[number]): string {
  return boss.npcTypeId === YAMA_NPC_ID ? PRIMARY_NPC_ACTOR_ID : boss.actorId;
}

/** A statue by its NPC type: tests name the boss rather than its place in the west-to-east roster. */
function bossOfType(npcTypeId: number): (typeof LOBBY_BOSS_NPCS)[number] {
  const boss = LOBBY_BOSS_NPCS.find((candidate) => candidate.npcTypeId === npcTypeId);
  if (!boss) throw new Error(`No lobby statue of NPC ${npcTypeId}`);
  return boss;
}

const ZUK_NPC_ID = 7706;

function statueScale(boss: (typeof LOBBY_BOSS_NPCS)[number], naturalSize: number): number {
  return (1 / 128) * ((boss.displaySize ?? LOBBY_DISPLAY_SIZE) / naturalSize);
}

function footprintCenter(boss: (typeof LOBBY_BOSS_NPCS)[number]): { x: number; y: number } {
  return { x: boss.position[0] + LOBBY_DISPLAY_SIZE / 2, y: boss.position[1] + LOBBY_DISPLAY_SIZE / 2 };
}

/**
 * A drawn figure, expressed the way real mesh commands are: flat `[x, y, z, ...]`
 * model-space positions. OSRS model space is `-Y = up`, so `bottomY` is the geometry's
 * LOWEST point. `limb` sits high above the base and stands in for the arms/tails that
 * must NOT influence where the statue is planted.
 */
function meshFigure(opts: { baseX: number; baseZ: number; bottomY: number; limbX?: number; limbZ?: number }) {
  const { baseX, baseZ, bottomY, limbX = baseX, limbZ = baseZ } = opts;
  const foot = 60;
  const positions = new Float32Array([
    baseX - foot,
    bottomY,
    baseZ - foot,
    baseX + foot,
    bottomY,
    baseZ + foot,
    limbX,
    bottomY - 700,
    limbZ,
  ]);
  return [{ meshId: 'test-mesh', positions }];
}

function makeManager(
  naturalSizeByType: Record<number, number>,
  meshByActor: Record<string, ReturnType<typeof meshFigure> | null> = {},
): {
  manager: LobbyNpcInstanceManagerLike;
  matrices: Map<string, Float32Array>;
} {
  const matrices = new Map<string, Float32Array>();
  const manager = {
    getNpcTypeSize: (npcTypeId: number) => naturalSizeByType[npcTypeId] ?? 5,
    getTerrainHeights: () => Array.from({ length: 65 }, () => new Int32Array(65)),
    setInstanceModelMatrix: (actorId: string, modelMatrix: Float32Array) => {
      matrices.set(actorId, modelMatrix);
    },
    getInstanceMeshCommands: (actorId: string) => meshByActor[actorId] ?? null,
  } as unknown as LobbyNpcInstanceManagerLike;
  return { manager, matrices };
}

function matrixFor(matrices: Map<string, Float32Array>, boss: (typeof LOBBY_BOSS_NPCS)[number]): Float32Array {
  const matrix = matrices.get(actorIdOf(boss));
  if (!matrix) throw new Error(`No model matrix set for ${actorIdOf(boss)}`);
  return matrix;
}

/** Push a model-space point through the transform's matrix into world space. */
function toWorld(matrix: Float32Array, x: number, y: number, z: number): { x: number; y: number; z: number } {
  return {
    x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  };
}

describe('applyLobbyBossTransforms', () => {
  it('falls back to pivot placement on the floor when an instance has no geometry yet', () => {
    const { manager, matrices } = makeManager({});
    applyLobbyBossTransforms(manager, new Map(), new Map());

    for (const boss of LOBBY_BOSS_NPCS) {
      const matrix = matrixFor(matrices, boss);
      expect(matrix[12]).toBeCloseTo(footprintCenter(boss).x, 4);
      expect(matrix[13]).toBeCloseTo(footprintCenter(boss).y, 4);
      expect(matrix[14]).toBe(0);
    }
  });

  it('lifts geometry that hangs below the origin plane so it stands on the floor', () => {
    const zuk = bossOfType(ZUK_NPC_ID);
    const bottomY = 155;
    const { manager, matrices } = makeManager(
      { [zuk.npcTypeId]: 7 },
      { [actorIdOf(zuk)]: meshFigure({ baseX: 0, baseZ: 0, bottomY }) },
    );
    applyLobbyBossTransforms(manager, new Map(), new Map());

    const matrix = matrixFor(matrices, zuk);
    expect(toWorld(matrix, 0, bottomY, 0).z).toBeCloseTo(0, 6);
    expect(matrix[14]).toBeCloseTo(bottomY * statueScale(zuk, 7), 6);
  });

  it.each([
    { name: 'Zulrah', npcTypeId: ZULRAH_RANGED_NPC_ID },
    { name: 'the Leviathan', npcTypeId: LEVIATHAN_NPC_ID },
  ])('stands $name on its visible body, with everything past it brought up to the glass', ({ npcTypeId }) => {
    const serpent = bossOfType(npcTypeId);
    if (!serpent.hiddenBelowModelY) throw new Error('The serpents need a hiddenBelowModelY');
    // Shaped like the cache models' idles: the body ends above the waterline, with a tip far beneath it.
    const bodyBottomY = serpent.hiddenBelowModelY - 5;
    const body = meshFigure({ baseX: 10, baseZ: 20, bottomY: bodyBottomY })[0].positions;
    const tip = [-30, 565, -30, 30, 657, 40, 0, 600, 0];
    const mesh = [{ meshId: 'serpent', positions: new Float32Array([...body, ...tip]) }];
    const { manager, matrices } = makeManager({ [npcTypeId]: 5 }, { [actorIdOf(serpent)]: mesh });
    applyLobbyBossTransforms(manager, new Map(), new Map());

    const matrix = matrixFor(matrices, serpent);
    expect(toWorld(matrix, 10, bodyBottomY, 20)).toMatchObject({
      x: expect.closeTo(footprintCenter(serpent).x, 4),
      y: expect.closeTo(footprintCenter(serpent).y, 4),
      z: expect.closeTo(0, 6),
    });
    // Drawn geometry, which its reflection shares: the body is as it was, and nothing hangs through the glass.
    const { positions } = mesh[0];
    expect(positions.subarray(0, body.length)).toEqual(body);
    for (let i = 0; i < positions.length; i += 3) {
      expect(toWorld(matrix, positions[i], positions[i + 1], positions[i + 2]).z).toBeGreaterThan(-1e-6);
    }
  });

  it('plants the figure by its base, ignoring limbs held far off to one side', () => {
    const zuk = bossOfType(ZUK_NPC_ID);
    const { manager, matrices } = makeManager(
      { [zuk.npcTypeId]: 7 },
      { [actorIdOf(zuk)]: meshFigure({ baseX: 0, baseZ: 0, bottomY: 0, limbX: -350, limbZ: -400 }) },
    );
    applyLobbyBossTransforms(manager, new Map(), new Map());

    const matrix = matrixFor(matrices, zuk);
    expect(matrix[12]).toBeCloseTo(footprintCenter(zuk).x, 4);
    expect(matrix[13]).toBeCloseTo(footprintCenter(zuk).y, 4);
  });

  it('centers each boss by its base, with its own facing and scale', () => {
    const naturalSizes: Record<number, number> = {};
    const meshes: Record<string, ReturnType<typeof meshFigure>> = {};
    // One base per statue; Zuk's sits far forward of its origin.
    const bases: Record<string, { baseX: number; baseZ: number }> = {
      'lobby-npc-6': { baseX: 12, baseZ: -35 },
      'lobby-npc-4': { baseX: 31, baseZ: -64 },
      'lobby-npc-5': { baseX: -9, baseZ: 23 },
      'lobby-npc-0': { baseX: 4, baseZ: 95 },
      'lobby-npc-1': { baseX: -15, baseZ: 57 },
      'lobby-npc-2': { baseX: 0, baseZ: 172 },
      'lobby-npc-8': { baseX: 7, baseZ: 16 },
      'lobby-npc-9': { baseX: 18, baseZ: 44 },
      'lobby-npc-7': { baseX: -6, baseZ: 81 },
      'lobby-npc-3': { baseX: -22, baseZ: -40 },
      'lobby-npc-10': { baseX: 5, baseZ: 41 },
      'lobby-npc-11': { baseX: 16, baseZ: -25 },
      'lobby-npc-12': { baseX: -16, baseZ: 44 },
      'lobby-npc-13': { baseX: -3, baseZ: 12 },
      'lobby-npc-14': { baseX: 12, baseZ: -17 },
    };
    expect(Object.keys(bases).sort()).toEqual(LOBBY_BOSS_NPCS.map((boss) => boss.actorId).sort());
    // Zuk, Duke, the Leviathan and Verzik are size 7, Graardor size 4, the Whisperer size 3, Vardorvis size 2, the rest (the Olm head NPC
    // too) size 5.
    const sizes: Record<number, number> = {
      [ZUK_NPC_ID]: 7,
      [DUKE_NPC_ID]: 7,
      [LEVIATHAN_NPC_ID]: 7,
      [VERZIK_PHASE_THREE_NPC_ID]: VERZIK_PHASE_THREE_SIZE,
      [GRAARDOR_NPC_ID]: GRAARDOR_SIZE,
      [VARDORVIS_NPC_ID]: 2,
      [WHISPERER_NPC_ID]: WHISPERER_SIZE,
    };
    const sizeOf = (npcTypeId: number) => sizes[npcTypeId] ?? 5;
    for (const boss of LOBBY_BOSS_NPCS) {
      naturalSizes[boss.npcTypeId] = sizeOf(boss.npcTypeId);
      meshes[actorIdOf(boss)] = meshFigure({ ...bases[boss.actorId], bottomY: 0, limbX: 300, limbZ: -300 });
    }

    const { manager, matrices } = makeManager(naturalSizes, meshes);
    applyLobbyBossTransforms(manager, new Map(), new Map());

    for (const boss of LOBBY_BOSS_NPCS) {
      const matrix = matrixFor(matrices, boss);
      const world = toWorld(matrix, bases[boss.actorId].baseX, 0, bases[boss.actorId].baseZ);
      expect(world.x, boss.actorId).toBeCloseTo(footprintCenter(boss).x, 4);
      expect(world.y, boss.actorId).toBeCloseTo(footprintCenter(boss).y, 4);
      expect(Math.hypot(matrix[0], matrix[1]), boss.actorId).toBeCloseTo(statueScale(boss, sizeOf(boss.npcTypeId)), 7);
      // Model +Z is behind the statue, opposite the declared facing.
      const angle = (boss.facingAngle / 2048) * 2 * Math.PI;
      // Check both components: a due-west statue has zero cosine, and a ratio loses the quadrant.
      const scale = Math.hypot(matrix[8], matrix[9]);
      expect(matrix[8] / scale, boss.actorId).toBeCloseTo(Math.sin(angle), 5);
      expect(matrix[9] / scale, boss.actorId).toBeCloseTo(Math.cos(angle), 5);
    }

    const zuk = bossOfType(ZUK_NPC_ID);
    const zukMatrix = matrixFor(matrices, zuk);
    expect(zukMatrix[12]).not.toBeCloseTo(footprintCenter(zuk).x, 2);
    expect(zukMatrix[13]).not.toBeCloseTo(footprintCenter(zuk).y, 2);
  });

  it('anchors on the first measurement so an idle animation cannot slide the statue', () => {
    // Re-measuring idle animation frames makes each statue slide.
    const zuk = bossOfType(ZUK_NPC_ID);
    const footprintCache = new Map();
    const mesh = meshFigure({ baseX: 0, baseZ: 172, bottomY: 155 });
    const { manager, matrices } = makeManager({ [zuk.npcTypeId]: 7 }, { [actorIdOf(zuk)]: mesh });

    applyLobbyBossTransforms(manager, new Map(), footprintCache);
    const anchored = Array.from(matrixFor(matrices, zuk));

    mesh[0].positions = meshFigure({ baseX: 34, baseZ: 210, bottomY: 120 })[0].positions;
    applyLobbyBossTransforms(manager, new Map(), footprintCache);

    expect(Array.from(matrixFor(matrices, zuk))).toEqual(anchored);
  });
});

/** Every statue's own draws, opaque then translucent, as its instance keeps them, standing on a base 50 units above its origin. */
function drawnStatues() {
  const { manager, matrices } = makeManager(
    {},
    Object.fromEntries(
      LOBBY_BOSS_NPCS.map((boss) => [actorIdOf(boss), meshFigure({ baseX: 10, baseZ: 20, bottomY: -50 })]),
    ),
  );
  const footprints: LobbyFootprintCache = new Map();
  applyLobbyBossTransforms(manager, new Map(), footprints);
  const own = new Map(
    LOBBY_BOSS_NPCS.map((boss) => {
      const id = actorIdOf(boss);
      const opaque: NpcMesh3DCommand = {
        kind: 'mesh3d',
        meshId: `npc-${id}-opaque`,
        materialId: 'osrs-npc',
        modelMatrix: matrixFor(matrices, boss),
        positions: new Float32Array(9),
        normals: new Float32Array(9),
        perVertexHslColors: new Float32Array(3),
        depth: 'readwrite',
        cullFace: 'back',
        animated: true,
      };
      const translucent: NpcMesh3DCommand = {
        ...opaque,
        meshId: `npc-${id}-transparent`,
        perVertexAlphas: new Float32Array(3),
        depth: 'read',
        blend: 'normal',
      };
      // Frozen: the instances draw these again next frame, so nothing may write to them.
      return [id, [Object.freeze(opaque), Object.freeze(translucent)]] as const;
    }),
  );
  return {
    own,
    footprints,
    models: [...own.values()].flat() as RenderCommand[],
    instances: { getInstanceMeshCommands: (id: string) => own.get(id) as NpcMesh3DCommand[] | undefined },
  };
}
const params = (command: Mesh3DCommand) => command.uniforms?.u_animParams as number[];
const YAMA = 'lobby-npc-1';
const ZUK = 'lobby-npc-0';
const DUKE = 'lobby-npc-4';
const ZULRAH = 'lobby-npc-3';

describe('drawing the statues as they look', () => {
  const WHOLE = { light: 1, opacity: 1, emphasis: 0, growth: 0 };
  const isYama = ({ meshId }: Mesh3DCommand) => meshId.startsWith(`npc-${PRIMARY_NPC_ACTOR_ID}-`);

  it('lights and fades each statue from its own arrays, and leaves any other draw as it is', () => {
    const { own, footprints, models, instances } = drawnStatues();
    const other = { kind: 'mesh3d', meshId: 'npc-of-something-else' } as Mesh3DCommand;
    const given = [other, ...models];
    const originals = [other, ...[...own.values()].flat()] as NpcMesh3DCommand[];
    for (const look of [
      { ...WHOLE, light: 1.14 },
      { ...WHOLE, opacity: 0.4 },
    ]) {
      const drawn = drawLobbyStatues(given, instances, (actorId) => (actorId === YAMA ? look : WHOLE), footprints);
      expect(drawn).toHaveLength(originals.length);
      expect(drawn[0]).toBe(other);
      for (const [i, original] of originals.entries()) {
        if (i === 0) continue;
        const { light, opacity } = isYama(original) ? look : WHOLE;
        const boss = LOBBY_BOSS_NPCS.find((statue) => original.meshId.startsWith(`npc-${actorIdOf(statue)}-`))!;
        expect(drawn[i]).toEqual({
          ...original,
          // The light works out each face's own, so none are uploaded.
          normals: undefined,
          shaderId: 'scene-effects',
          uniforms: {
            u_animParams: [LOBBY_EFFECT.statue, light, opacity, expect.closeTo((boss.facingAngle * Math.PI) / 1024, 9)],
          },
          // Only a fading one blends, as one surface.
          ...(opacity < 1 && { blend: 'normal', depth: 'readwrite', depthPrepass: true }),
        });
        expect((drawn[i] as NpcMesh3DCommand).positions).toBe(original.positions);
      }
    }
    expect(given).toEqual(originals);
  });

  it("scales the statues' light by its strength, down to none", () => {
    const { footprints, models, instances } = drawnStatues();
    for (const strength of [0.5, 0]) {
      const drawn = drawLobbyStatues(models, instances, () => WHOLE, footprints, strength);
      for (const command of drawn) expect(params(command as Mesh3DCommand)[1]).toBe(strength);
    }
  });

  it('grows a statue and its reflection from the same point on the glass, on copies of their draws', () => {
    const { own, footprints, models, instances } = drawnStatues();
    const lookAt = (actorId: string) => (actorId === YAMA ? { ...WHOLE, growth: 0.1 } : WHOLE);
    const figures = drawLobbyStatues(models, instances, lookAt, footprints) as NpcMesh3DCommand[];
    const reflections = lobbyStatueReflections(models, instances, footprints, lookAt);
    for (const [i, original] of [...own.values()].flat().entries()) {
      const [figure, reflection] = [figures[i].modelMatrix, reflections[i].modelMatrix];
      const growth = isYama(original) ? 1.1 : 1;
      expect(Math.hypot(figure[0], figure[1])).toBeCloseTo(
        growth * Math.hypot(original.modelMatrix[0], original.modelMatrix[1]),
        7,
      );
      // The base these figures stand on (`drawnStatues`).
      const feet = toWorld(original.modelMatrix, 10, -50, 20);
      for (const matrix of [figure, reflection]) {
        const at = toWorld(matrix, 10, -50, 20);
        for (const axis of ['x', 'y', 'z'] as const) expect(at[axis]).toBeCloseTo(feet[axis], 4);
      }
      const [head, below] = [toWorld(figure, -30, -600, 40), toWorld(reflection, -30, -600, 40)];
      expect(below.z).toBeCloseTo(-head.z, 4);
      expect([below.x, below.y]).toEqual([expect.closeTo(head.x, 4), expect.closeTo(head.y, 4)]);
    }
  });

  it('draws nothing of a statue wholly faded, whose depth would hide the ones behind it', () => {
    const { footprints, models, instances } = drawnStatues();
    const lookAt = (actorId: string) => (actorId === YAMA ? { ...WHOLE, light: 1.14, opacity: 0 } : WHOLE);
    const drawn = drawLobbyStatues(models, instances, lookAt, footprints) as Mesh3DCommand[];
    expect(drawn.map(({ meshId }) => meshId)).toEqual(
      (models as Mesh3DCommand[]).filter((command) => !isYama(command)).map(({ meshId }) => meshId),
    );
  });
});

it('gives the shaders the same numbers for the lobby effects, each a different one', () => {
  // An effect a shader lacks would draw the statue plainly, and its reflection solid.
  const numbers = Object.values(LOBBY_EFFECT);
  expect(new Set(numbers).size).toBe(numbers.length);
  const named = [
    ['DUST', LOBBY_EFFECT.dust],
    ['RUINS', LOBBY_EFFECT.ruins],
    ['STATUE', LOBBY_EFFECT.statue],
    ['REFLECTION', LOBBY_EFFECT.reflection],
    ['STAR_BELT', LOBBY_EFFECT.starBelt],
    ['PIER_REFLECTIONS', LOBBY_EFFECT.pierReflections],
    ['CONTACT', LOBBY_EFFECT.contact],
  ] as const;
  const declared = (source: string) =>
    [...source.matchAll(/const float EFFECT_(\w+) = (\d+)\.0;/g)].map(([, name, value]) => [name, Number(value)]);
  const [vertex, fragment] = [declared(sceneEffectsVertSource), declared(sceneFragSource)];
  for (const effect of [...vertex, ...fragment]) expect(named).toContainEqual(effect);
  for (const [name, value] of named) expect([...vertex, ...fragment]).toContainEqual([name, value]);
});

describe('reflecting the statues', () => {
  it('mirrors each drawn statue in the glass at its feet, where it stands and as it is posed', () => {
    const { own, footprints, models, instances } = drawnStatues();
    const reflections = lobbyStatueReflections(models, instances, footprints, () => ({
      light: 1,
      opacity: 1,
      emphasis: 0,
      growth: 0,
    }));
    const originals = [...own.values()].flat();
    expect(reflections).toHaveLength(2 * LOBBY_BOSS_NPCS.length);
    const depths: number[] = [];
    for (const [i, reflection] of reflections.entries()) {
      const original = originals[i];
      expect(reflection).toMatchObject({
        meshId: original.meshId,
        shaderId: 'scene-effects',
        blend: 'normal',
        depth: 'readwrite',
        depthPrepass: true,
        // Turned over, its faces wind the other way.
        cullFace: 'front',
      });
      expect(reflection.positions).toBe(original.positions);
      const feet = toWorld(reflection.modelMatrix, 10, -50, 20);
      expect(feet).toMatchObject({ ...toWorld(original.modelMatrix, 10, -50, 20), z: expect.closeTo(0, 6) });
      const head = toWorld(original.modelMatrix, -30, -600, 40);
      const below = toWorld(reflection.modelMatrix, -30, -600, 40);
      expect(head.z).toBeGreaterThan(1);
      expect(below.z).toBeCloseTo(-head.z, 5);
      expect([below.x, below.y]).toEqual([head.x, head.y]);
      const [effect, strength, bottomY, reach] = params(reflection);
      expect([effect, bottomY]).toEqual([LOBBY_EFFECT.reflection, -50]);
      // Fainter than the figure itself, and gone the same distance down whatever the figure's scale.
      expect(strength).toBeGreaterThan(0);
      expect(strength).toBeLessThan(1);
      depths.push(reach * Math.hypot(original.modelMatrix[0], original.modelMatrix[1]));
    }
    expect(depths[0]).toBeGreaterThan(0);
    for (const depth of depths) expect(depth).toBeCloseTo(depths[0], 5);
  });

  it('strengthens and deepens the reflection with emphasis', () => {
    const { footprints, models, instances } = drawnStatues();
    const [rest, raised] = [0, 1].map((emphasis) =>
      lobbyStatueReflections(models, instances, footprints, () => ({ light: 1, opacity: 1, emphasis, growth: 0 })),
    );
    for (const [i, reflection] of raised.entries()) {
      const [, strength, , reach] = params(reflection);
      const [, restingStrength, , restingReach] = params(rest[i]);
      expect(strength).toBeGreaterThan(restingStrength);
      expect(strength).toBeLessThanOrEqual(1);
      expect(reach).toBeGreaterThan(restingReach);
    }
  });

  it('gives none to a statue left undrawn, not yet measured or faded out, and fades with one on its way', () => {
    const { own, footprints, instances } = drawnStatues();
    const models = [...own].filter(([id]) => id !== ZUK).flatMap(([, commands]) => commands);
    footprints.delete(DUKE);
    const opacities: Record<string, number> = { [YAMA]: 0.5, [ZULRAH]: 0 };
    const reflections = lobbyStatueReflections(models, instances, footprints, (id) => ({
      light: 1.14,
      opacity: opacities[id] ?? 1,
      emphasis: 0,
      growth: 0,
    }));
    expect(reflections).toHaveLength(2 * (LOBBY_BOSS_NPCS.length - 3));
    for (const id of [ZUK, DUKE, ZULRAH]) expect(reflections.some(({ meshId }) => meshId.includes(id))).toBe(false);
    const strengths = new Map(reflections.map((reflection) => [reflection.meshId, params(reflection)[1]]));
    const yama = strengths.get(`npc-${PRIMARY_NPC_ACTOR_ID}-opaque`)!;
    expect(yama).toBeCloseTo(strengths.get('npc-lobby-npc-2-opaque')! / 2, 6);
  });
});

describe('LobbyStatueLooks', () => {
  const AWAKENED = ['leviathan', 'duke', 'vardorvis', 'whisperer'];
  const WAVES = ['inferno', 'sol_heredit'];
  const RAIDS = ['great_olm', 'wardens'];
  const THEATRE = ['sotetseg', 'xarpus', 'verzik'];
  const BOSSES = ['yama_p3', 'doom', 'bandos', 'zulrah'];
  const REST = { light: 1, opacity: 1, emphasis: 0, growth: 0 };
  /** The actor ids of each group. */
  const [AWAKENED_IDS, WAVES_IDS, RAIDS_IDS, BOSSES_IDS] = [
    ['lobby-npc-6', 'lobby-npc-4', 'lobby-npc-5', 'lobby-npc-13'],
    [ZUK, 'lobby-npc-2'],
    ['lobby-npc-8', 'lobby-npc-10', 'lobby-npc-14', 'lobby-npc-12', 'lobby-npc-9'],
    [YAMA, 'lobby-npc-11', 'lobby-npc-7', ZULRAH],
  ];
  /** The looks at rest on `kinds` from time 0 on. */
  const restingOn = (kinds: readonly string[]) => {
    const looks = new LobbyStatueLooks();
    looks.show({ kinds }, -5000);
    return looks;
  };
  const all = (looks: LobbyStatueLooks, now: number) =>
    Object.fromEntries(LOBBY_BOSS_NPCS.map(({ actorId }) => [actorId, looks.at(actorId, now)]));
  const whole = Object.fromEntries(LOBBY_BOSS_NPCS.map(({ actorId }) => [actorId, REST]));
  const showing = (looks: LobbyStatueLooks, now: number) =>
    LOBBY_BOSS_NPCS.map(({ actorId }) => actorId).filter((actorId) => looks.at(actorId, now).opacity > 0);

  it('shows every statue as it is in the lobby', () => {
    const looks = new LobbyStatueLooks();
    looks.show(undefined, 0);
    expect(all(looks, 0)).toEqual(whole);
    expect(all(looks, 5000)).toEqual(whole);
  });

  it('fades out every statue Explore does not frame, and gives the whole lobby back at once on leaving', () => {
    const looks = new LobbyStatueLooks();
    looks.show({ kinds: AWAKENED }, 1000);
    expect(all(looks, 1000)).toEqual(whole);
    const halfway = looks.at(YAMA, 1120).opacity;
    expect(halfway).toBeGreaterThan(0.2);
    expect(halfway).toBeLessThan(0.8);
    expect(showing(looks, 1240).sort()).toEqual([...AWAKENED_IDS].sort());
    expect(looks.at(DUKE, 1240)).toEqual(REST);
    looks.show(undefined, 2000);
    expect(all(looks, 2000)).toEqual(whole);
    // Opened again, it fades from there, not from where it was left.
    looks.show({ kinds: AWAKENED }, 2010);
    expect(all(looks, 2010)).toEqual(whole);
  });

  it('swaps one group for its neighbor, or a statue for its own group, and shows no other', () => {
    for (const [from, to, ids] of [
      [WAVES, THEATRE, RAIDS_IDS.slice(2)],
      [THEATRE, WAVES, WAVES_IDS],
      [RAIDS, THEATRE, RAIDS_IDS.slice(2)],
      [THEATRE, RAIDS, RAIDS_IDS.slice(0, 2)],
      [['great_olm'], RAIDS, RAIDS_IDS.slice(0, 2)],
      [BOSSES, ['bandos'], ['lobby-npc-7']],
      [['duke', 'vardorvis'], ['leviathan'], ['lobby-npc-6']],
    ] as const) {
      const looks = restingOn(from);
      const before = showing(looks, 0);
      looks.show({ kinds: to }, 0);
      expect(showing(looks, 0)).toEqual(before);
      const neither = LOBBY_BOSS_NPCS.map(({ actorId }) => actorId).filter(
        (id) => !before.includes(id) && !(ids as readonly string[]).includes(id),
      );
      for (let now = 0; now <= 240; now += 20) {
        for (const id of neither) expect(looks.at(id, now).opacity, `${from} to ${to}`).toBe(0);
      }
      expect(showing(looks, 240)).toEqual(ids);
    }
  });

  it('shows the statues between two groups faintly on the way, either way round, and is rid of them after', () => {
    for (const [from, to, between, ids] of [
      [AWAKENED, BOSSES, [...WAVES_IDS, ...RAIDS_IDS], BOSSES_IDS],
      [BOSSES, AWAKENED, [...WAVES_IDS, ...RAIDS_IDS], AWAKENED_IDS],
      [AWAKENED, WAVES, RAIDS_IDS, WAVES_IDS],
      [['zulrah'], ['verzik'], [...WAVES_IDS, YAMA, 'lobby-npc-11', 'lobby-npc-7'], ['lobby-npc-9']],
    ] as const) {
      const looks = restingOn(from);
      looks.show({ kinds: to }, 0);
      const seen = new Set<string>();
      for (let now = 0; now <= 480; now += 20) {
        for (const id of showing(looks, now)) seen.add(id);
        for (const id of between) {
          const { light, opacity } = looks.at(id, now);
          expect(light).toBe(1);
          expect(opacity).toBeLessThanOrEqual(0.6);
          if (now >= 160 && now <= 300) expect(opacity).toBeGreaterThan(0.4);
        }
      }
      expect([...seen].sort()).toEqual([...showing(restingOn(from), 0), ...between, ...ids].sort());
      expect(showing(looks, 480)).toEqual(ids);
    }
  });

  it('passes nothing on the way in from the lobby, or to or from encounters without a statue', () => {
    for (const from of [undefined, ['no_such_fight'], []]) {
      const looks = from ? restingOn(from) : new LobbyStatueLooks();
      looks.show({ kinds: BOSSES }, 0);
      const start = looks.at(ZUK, 0).opacity;
      for (let now = 20; now < 240; now += 20) expect(looks.at(ZUK, now).opacity).toBeLessThanOrEqual(start);
      expect(showing(looks, 240)).toEqual(BOSSES_IDS);
    }
    const looks = restingOn(AWAKENED);
    looks.show({ kinds: ['no_such_fight'] }, 0);
    for (let now = 0; now <= 240; now += 20) expect(looks.at(ZUK, now).opacity).toBe(0);
    expect(showing(looks, 240)).toEqual([]);
  });

  it('keeps passing statues on their way through a hover or a resize', () => {
    const [plain, changed] = [restingOn(AWAKENED), restingOn(AWAKENED)];
    for (const looks of [plain, changed]) looks.show({ kinds: BOSSES }, 0);
    changed.show({ kinds: [...BOSSES], hoveredKind: 'zulrah' }, 100);
    changed.show({ kinds: BOSSES, compact: true }, 300);
    for (let now = 0; now <= 500; now += 20) {
      for (const { actorId } of LOBBY_BOSS_NPCS) {
        expect(changed.at(actorId, now).opacity).toBe(plain.at(actorId, now).opacity);
      }
    }
  });

  it('finishes only interrupted fades early, before the new labels settle', () => {
    const looks = restingOn(AWAKENED);
    looks.show({ kinds: RAIDS }, 0);
    looks.show({ kinds: WAVES }, 180);
    // Raids was fading in. Waves starts from rest and still takes the full 240 ms.
    expect(looks.at(RAIDS_IDS[0], 180 + 224).opacity).toBe(0);
    expect(looks.at(ZUK, 180 + 224).opacity).toBeLessThan(1);
    expect(looks.at(ZUK, 180 + 240).opacity).toBe(1);
  });

  it('turns away mid-pass without a jump, for the statues between where the camera is and goes', () => {
    for (const at of [40, 150, 240, 330]) {
      for (const to of [AWAKENED, WAVES, RAIDS]) {
        const looks = restingOn(AWAKENED);
        looks.show({ kinds: BOSSES }, 0);
        const before = all(looks, at);
        looks.show({ kinds: to }, at);
        expect(all(looks, at)).toEqual(before);
        let last = before;
        for (let now = at + 5; now <= at + 480; now += 5) {
          const next = all(looks, now);
          for (const id of Object.keys(next)) expect(Math.abs(next[id].opacity - last[id].opacity)).toBeLessThan(0.04);
          last = next;
        }
        const resting = restingOn(to);
        expect(last).toEqual(all(resting, 0));
      }
    }
    // Hardly off, it turns back: nothing was passed, so what had begun to show only fades.
    const looks = restingOn(AWAKENED);
    looks.show({ kinds: BOSSES }, 0);
    looks.show({ kinds: AWAKENED }, 60);
    const begun = looks.at(ZUK, 60).opacity;
    for (let now = 60; now < 300; now += 20) expect(looks.at(ZUK, now).opacity).toBeLessThanOrEqual(begun);
    expect(showing(looks, 300)).toEqual(AWAKENED_IDS);
    // Well on its way, it comes back past them.
    looks.show({ kinds: BOSSES }, 1000);
    looks.show({ kinds: AWAKENED }, 1300);
    expect(looks.at(ZUK, 1540).opacity).toBeCloseTo(0.6, 9);
    expect(looks.at(ZUK, 1780).opacity).toBe(0);
  });

  it('gives the whole lobby back at once from the middle of a pass, and passes nothing on opening again', () => {
    const looks = restingOn(AWAKENED);
    looks.show({ kinds: BOSSES }, 0);
    looks.show(undefined, 200);
    expect(all(looks, 200)).toEqual(whole);
    looks.show({ kinds: BOSSES }, 210);
    expect(showing(looks, 450)).toEqual(BOSSES_IDS);
  });

  it('keeps a statue still coming into view to its time when the camera turns back past it', () => {
    const [once, back] = [restingOn(AWAKENED), restingOn(AWAKENED)];
    for (const looks of [once, back]) looks.show({ kinds: BOSSES }, 0);
    back.show({ kinds: AWAKENED }, 200);
    for (let now = 200; now <= 480; now += 20) {
      for (const id of [...WAVES_IDS, ...RAIDS_IDS]) {
        expect(back.at(id, now).opacity).toBe(once.at(id, now).opacity);
      }
    }
  });

  /**
   * Explore's own camera from rest on the first group, turned to each next one at its time (milliseconds) and
   * stepped at 60 fps until the last is framed. Gives the looks, that moment, and every frame with no statue in it.
   */
  function travel(size: { width: number; height: number }, from: readonly string[], turns: [number, string[]][]) {
    const scene = { ...size, dpr: 1 };
    const compact = size.height < 590;
    const frameMs = 1000 / 60;
    const camera = new LobbyExploreCamera(createProjection3D(scene));
    const looks = restingOn(from);
    const viewOf = (kinds: readonly string[]) => ({
      section: encounterPresentationModuleForKind(kinds[0])?.presentation?.section ?? 'Bosses',
      kinds,
      compact,
    });
    camera.update(viewOf(from), scene, 60_000);
    const framed = new Set<number>();
    const views = turns.map(([at, kinds], i) => ({
      at,
      view: { ...viewOf(kinds), onFramed: () => void framed.add(i) },
    }));
    const empty: number[] = [];
    for (let now = 0; now < 3000; now += frameMs) {
      const { view } = views.filter(({ at }) => at <= now).pop()!;
      const projection = camera.update(view, scene, now === 0 ? 0 : frameMs);
      looks.show(view, now);
      // Statues whose middle stands in the scene, and shows enough to be seen in the dark hall.
      const inScene = LOBBY_BOSS_NPCS.some((boss) => {
        const at = projection.tileToScreen({ ...footprintCenter(boss), level: 1.5 });
        return at && at.x > 0 && at.x < size.width && looks.at(boss.actorId, now).opacity > 0.2;
      });
      if (!inScene) empty.push(Math.round(now));
      if (framed.has(turns.length - 1)) return { looks, framedAt: now, empty };
    }
    throw new Error('never framed');
  }

  it.each([
    { width: 1440, height: 900 },
    { width: 2560, height: 1080 },
    { width: 390, height: 844 },
    { width: 512, height: 334 },
  ])('never crosses an empty hall, nor arrives with a passing statue left, at $width x $height', (size) => {
    for (const [from, to] of [
      [AWAKENED, BOSSES],
      [BOSSES, AWAKENED],
      [AWAKENED, RAIDS],
      [RAIDS, AWAKENED],
      [RAIDS, THEATRE],
      [THEATRE, RAIDS],
      [THEATRE, WAVES],
      [WAVES, THEATRE],
      [WAVES, BOSSES],
      [BOSSES, WAVES],
    ]) {
      const { looks, framedAt, empty } = travel(size, from, [[0, to]]);
      expect(empty, `${from} to ${to}`).toEqual([]);
      // On the very frame its captions may appear.
      expect(all(looks, framedAt), `${from} to ${to} at ${framedAt} ms`).toEqual(all(restingOn(to), 0));
    }
  });

  it('holds to that when turned back once on the way', () => {
    for (const at of [200, 300]) {
      for (const to of [AWAKENED, WAVES]) {
        const { looks, framedAt, empty } = travel({ width: 1440, height: 900 }, AWAKENED, [
          [0, BOSSES],
          [at, to],
        ]);
        expect(empty, `${to} from ${at} ms`).toEqual([]);
        expect(all(looks, framedAt), `${to} from ${at} ms`).toEqual(all(restingOn(to), 0));
      }
    }
  });

  it('lets passing statues go soon after the captions when the camera is turned back and forth in the middle', () => {
    // Five turns in half a second leave the camera so near the last group that it arrives before their fade ends.
    const { looks, framedAt } = travel({ width: 1440, height: 900 }, AWAKENED, [
      [0, BOSSES],
      [233, AWAKENED],
      [266, BOSSES],
      [366, AWAKENED],
      [483, WAVES],
    ]);
    for (const id of RAIDS_IDS) {
      expect(looks.at(id, framedAt).opacity).toBeLessThan(0.4);
      expect(looks.at(id, framedAt + 150).opacity).toBe(0);
    }
    expect(all(looks, framedAt + 150)).toEqual(all(restingOn(WAVES), 0));
  });

  it('lights the statue pointed at a little, by any name its encounter has, without touching its fade', () => {
    for (const hoveredKind of ['inferno', 'zuk']) {
      const kinds = ['inferno', 'sol_heredit'];
      const [plain, pointed] = [new LobbyStatueLooks(), new LobbyStatueLooks()];
      for (const looks of [plain, pointed]) looks.show({ kinds: ['yama_p3'] }, 0);
      for (const looks of [plain, pointed]) looks.show({ kinds }, 1000);
      for (const [now, hovered] of [
        [1050, hoveredKind],
        [1100, undefined],
        [1150, hoveredKind],
      ] as const) {
        pointed.show({ kinds, hoveredKind: hovered }, now);
      }
      for (const now of [1150, 1200, 1240]) expect(pointed.at(ZUK, now).opacity).toBe(plain.at(ZUK, now).opacity);
      expect(pointed.at(ZUK, 1400).light).toBeGreaterThan(1);
      expect(pointed.at(ZUK, 1400).light).toBeLessThan(1.25);
      expect(pointed.at('lobby-npc-2', 1400)).toEqual(REST);
    }
  });

  /** The statues whose reflections are raised, and how far. */
  const raised = (looks: LobbyStatueLooks, now: number) =>
    Object.fromEntries(
      LOBBY_BOSS_NPCS.map(({ actorId }) => [actorId, looks.at(actorId, now).emphasis] as const).filter(
        ([, emphasis]) => emphasis !== 0,
      ),
    );
  /** Long enough for any response to settle. */
  const SETTLED = 300;

  it('answers the pointer, and a selection more strongly, by any name the encounter has', () => {
    for (const kind of ['inferno', 'zuk']) {
      const looks = restingOn(WAVES);
      expect(looks.at(ZUK, 0)).toEqual(REST);
      looks.show({ kinds: WAVES, hoveredKind: kind }, 0);
      expect(looks.at(ZUK, 0)).toEqual(REST);
      const pointed = looks.at(ZUK, SETTLED);
      looks.show({ kinds: WAVES, selectedKind: kind }, 1000);
      // Selecting it goes on from there.
      expect(looks.at(ZUK, 1000)).toEqual(pointed);
      const selected = looks.at(ZUK, 1000 + SETTLED);
      for (const key of ['light', 'emphasis', 'growth'] as const) {
        expect(pointed[key], key).toBeGreaterThan(REST[key]);
        expect(selected[key], key).toBeGreaterThan(pointed[key]);
      }
      expect(selected.growth).toBeLessThan(0.1);
      // It stays while selected, pointed at or not.
      looks.show({ kinds: WAVES, selectedKind: kind, hoveredKind: kind }, 2000);
      for (const now of [2000, 2120, 60_000]) expect(looks.at(ZUK, now)).toEqual(selected);
      // Let go while still pointed at, it settles back to that; then to rest.
      looks.show({ kinds: WAVES, hoveredKind: kind }, 70_000);
      expect(looks.at(ZUK, 70_000 + SETTLED)).toEqual(pointed);
      looks.show({ kinds: WAVES }, 71_000);
      expect(looks.at(ZUK, 71_000 + SETTLED)).toEqual(REST);
    }
  });

  it('leaves the reflection to the selected statue while another is pointed at', () => {
    const looks = restingOn(WAVES);
    looks.show({ kinds: WAVES, selectedKind: 'zuk' }, 0);
    const selected = looks.at(ZUK, SETTLED);
    looks.show({ kinds: WAVES, selectedKind: 'zuk', hoveredKind: 'sol_heredit' }, 1000);
    for (let now = 1000; now <= 1300; now += 20) {
      expect(Object.keys(raised(looks, now))).toEqual([ZUK]);
      expect(looks.at(ZUK, now)).toEqual(selected);
    }
    expect(looks.at('lobby-npc-2', 1300).light).toBeGreaterThan(1);
    // One selected that has no statue still keeps it from the one pointed at.
    looks.show({ kinds: WAVES, selectedKind: 'no_such_fight', hoveredKind: 'sol_heredit' }, 2000);
    expect(raised(looks, 2000 + SETTLED)).toEqual({});
  });

  it('turns every response back or over to another statue from where it is, without a jump', () => {
    const looks = restingOn(WAVES);
    const turns: [number, { selectedKind?: string; hoveredKind?: string }][] = [
      [0, { hoveredKind: 'inferno' }],
      [70, { hoveredKind: 'sol_heredit' }],
      [130, { hoveredKind: 'inferno' }],
      [190, { selectedKind: 'sol_heredit' }],
      [260, {}],
      [300, { selectedKind: 'inferno' }],
      [420, { selectedKind: 'inferno', hoveredKind: 'sol_heredit' }],
    ];
    const read = (now: number) => WAVES_IDS.map((id) => looks.at(id, now));
    let last = read(0);
    for (let now = 0; now <= 900; now += 5) {
      const turn = turns.find(([at]) => at === now);
      if (turn) {
        const before = read(now);
        looks.show({ kinds: WAVES, ...turn[1] }, now);
        expect(read(now)).toEqual(before);
      }
      const next = read(now);
      for (const [i, look] of next.entries()) {
        expect(Math.abs(look.light - last[i].light), `${now}`).toBeLessThan(0.02);
        expect(Math.abs(look.emphasis - last[i].emphasis), `${now}`).toBeLessThan(0.06);
        expect(Math.abs(look.growth - last[i].growth), `${now}`).toBeLessThan(0.005);
        expect(look.emphasis).toBeGreaterThanOrEqual(0);
        expect(look.emphasis).toBeLessThanOrEqual(1);
      }
      last = next;
    }
    expect(last[0].emphasis).toBe(1);
    expect(last[1].emphasis).toBe(0);
  });

  it('lets a response go with its group, and at once on leaving Explore', () => {
    const looks = restingOn(WAVES);
    looks.show({ kinds: WAVES, selectedKind: 'inferno' }, 0);
    looks.show({ kinds: RAIDS }, 1000);
    expect(Object.keys(raised(looks, 1000))).toEqual([ZUK]);
    expect(raised(looks, 1000 + SETTLED)).toEqual({});
    for (const reset of [() => looks.show(undefined, 2100), () => looks.clear()]) {
      looks.show({ kinds: WAVES, selectedKind: 'inferno' }, 2000);
      expect(looks.at(ZUK, 2100).emphasis).toBeGreaterThan(0);
      reset();
      expect(all(looks, 2100)).toEqual(whole);
      looks.show({ kinds: WAVES }, 2110);
      expect(raised(looks, 2110)).toEqual({});
      looks.clear();
    }
  });

  it('answers the pointer in the lobby itself, one statue at a time, and fades none', () => {
    const looks = new LobbyStatueLooks();
    for (const { actorId } of LOBBY_BOSS_NPCS) {
      looks.clear();
      looks.show(undefined, 0, actorId);
      expect(all(looks, 0)).toEqual(whole);
      const settled = all(looks, SETTLED);
      for (const key of ['light', 'emphasis', 'growth'] as const) {
        expect(settled[actorId][key], `${actorId} ${key}`).toBeGreaterThan(REST[key]);
      }
      expect(settled[actorId].opacity).toBe(1);
      expect({ ...settled, [actorId]: REST }).toEqual(whole);
    }
    // Moved to another, then off it early: the second turns back from where it is, the first keeps its time.
    looks.clear();
    looks.show(undefined, 0, YAMA);
    looks.show(undefined, 300, ZUK);
    const leaving = looks.at(YAMA, 420);
    expect(leaving.emphasis).toBeGreaterThan(0);
    const coming = looks.at(ZUK, 420);
    looks.show(undefined, 420, null);
    expect(looks.at(YAMA, 420)).toEqual(leaving);
    expect(looks.at(ZUK, 420)).toEqual(coming);
    expect(looks.at(YAMA, 300 + SETTLED)).toEqual(REST);
    expect(all(looks, 420 + SETTLED)).toEqual(whole);
    // An actor that is no statue changes none.
    looks.show(undefined, 1000, 'someone_else');
    expect(all(looks, 1000 + SETTLED)).toEqual(whole);
  });

  it('leaves out only the growth on a system that asks for reduced motion', () => {
    const settled = () => {
      const looks = new LobbyStatueLooks();
      looks.show(undefined, 0, ZUK);
      return [60, 150, SETTLED].map((now) => looks.at(ZUK, now));
    };
    const plain = settled();
    try {
      vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
      expect(settled()).toEqual(plain.map((look) => ({ ...look, growth: 0 })));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('goes by the view alone in Explore, and by the pointer again from the frame it closes', () => {
    const looks = new LobbyStatueLooks();
    looks.show(undefined, 0, ZUK);
    looks.show({ kinds: WAVES }, 500, ZUK);
    expect(Object.keys(raised(looks, 500))).toEqual([ZUK]);
    expect(raised(looks, 500 + SETTLED)).toEqual({});
    const view = { kinds: WAVES, selectedKind: 'sol_heredit' };
    for (const now of [1000, 1100, 1240]) looks.show(view, now, ZUK);
    expect(Object.keys(raised(looks, 1000 + SETTLED))).toEqual(['lobby-npc-2']);
    // Closed with the pointer on a statue, it responds from rest, and the selected one's response is gone.
    looks.show(undefined, 2000, ZUK);
    expect(all(looks, 2000)).toEqual(whole);
    expect(Object.keys(raised(looks, 2000 + SETTLED))).toEqual([ZUK]);
    looks.clear();
    expect(all(looks, 2000 + SETTLED)).toEqual(whole);
    looks.show(undefined, 3000, ZUK);
    expect(Object.keys(raised(looks, 3000 + SETTLED))).toEqual([ZUK]);
  });

  it('stands no other statue in for an encounter without one', () => {
    const looks = new LobbyStatueLooks();
    looks.show({ kinds: ['no_such_fight'], selectedKind: 'no_such_fight', hoveredKind: 'no_such_fight' }, 0);
    expect(showing(looks, 240)).toEqual([]);
    expect(raised(looks, 240)).toEqual({});
  });

  it('turns back from the look as it is, the same at any frame rate', () => {
    const reads = [1, 16, 47].map((step) => {
      const looks = new LobbyStatueLooks();
      looks.show({ kinds: AWAKENED }, 0);
      for (let now = 0; now < 90; now += step) looks.at(YAMA, now);
      const before = looks.at(YAMA, 90).opacity;
      looks.show({ kinds: ['yama_p3'] }, 90);
      expect(looks.at(YAMA, 90).opacity).toBeCloseTo(before, 9);
      return [before, looks.at(YAMA, 180).opacity];
    });
    expect(reads[0][0]).toBeLessThan(1);
    expect(reads[0][1]).toBeGreaterThan(reads[0][0]);
    for (const read of reads) expect(read).toEqual(reads[0]);
  });
});

describe('a LOC-figure statue', () => {
  // Shaped like cache 2772: the Great Olm's head NPC shows only a clickbox model, and his active head LOC
  // holds his body (32523) and the cave wall around it (32522).
  const headNpc = {
    id: OLM_HEAD_NPC_ID,
    name: 'Great Olm',
    size: 5,
    modelIds: [32709],
    idleSeqId: -1,
    widthScale: 128,
    heightScale: 128,
    actions: [null, 'Attack', null, null, null],
  } as unknown as NpcType;
  const headLoc = {
    models: [[32523, 32522]],
    modelSizeX: 128,
    modelSizeHeight: 128,
    modelSizeY: 128,
    isRotated: false,
    ambient: 0,
    contrast: 0,
  } as unknown as LocType;

  function loaders(locType: LocType = headLoc) {
    const requestedModels: number[] = [];
    const npcModels = { loadNpcType: () => headNpc } as unknown as NpcModelLoader;
    const locTypes = {
      load: (id: number) => {
        if (id === OLM_LEFT_CLAW_ACTIVE_LOC_ID) return { ...headLoc, models: [[32526, 32525]] };
        if (id === OLM_RIGHT_CLAW_ACTIVE_LOC_ID) return { ...headLoc, models: [[32516, 32517]] };
        return locType;
      },
    } as unknown as LocTypeLoader;
    const models: ModelLoader = {
      getModel: (id) => {
        requestedModels.push(id);
        return undefined;
      },
    };
    return { loaders: { npcModels, locTypes, models } satisfies LocFigureModelLoaders, requestedModels };
  }

  it('loads the Great Olm as one head NPC with the rock, both claws and the left idle', async () => {
    const { loaders: sources, requestedModels } = loaders();
    const loaded = new Map<number, NpcModelLoader>();
    await loadLobbyBossNpcTypes(
      {
        loadNpcType: async (npcTypeId, npcModelLoader) => {
          loaded.set(npcTypeId, npcModelLoader);
        },
      },
      sources,
    );

    // Every other statue loads its own NPC's model, but for Duke, who leaves his ice behind (lobbyDukeModel.ts).
    expect(loaded.size).toBe(LOBBY_BOSS_NPCS.length);
    expect(loaded.get(DUKE_NPC_ID)).not.toBe(sources.npcModels);
    for (const boss of LOBBY_BOSS_NPCS.filter((statue) => !statue.locFigure && statue.npcTypeId !== DUKE_NPC_ID)) {
      expect(loaded.get(boss.npcTypeId), boss.actorId).toBe(sources.npcModels);
    }
    const olm = loaded.get(OLM_HEAD_NPC_ID);
    expect(olm).toBeInstanceOf(NpcModelLoader);
    // The NPC keeps its name, size and menu; its model and idle are the figure's.
    expect(olm?.loadNpcType(OLM_HEAD_NPC_ID)).toMatchObject({
      name: 'Great Olm',
      size: 5,
      actions: [null, 'Attack', null, null, null],
      modelIds: [32523, 32522, 32526, 32516],
      idleSeqId: 7337,
    });
    olm?.loadNpcModelData(OLM_HEAD_NPC_ID);
    expect(requestedModels).toEqual([32523, 32522, 32526, 32516]);
  });

  it('refuses a mirrored, resized or incomplete LOC rather than drawing the wrong figure', () => {
    const figure = bossOfType(OLM_HEAD_NPC_ID).locFigure!;
    for (const locType of [
      { ...headLoc, isRotated: true },
      { ...headLoc, modelSizeHeight: 160 },
    ]) {
      expect(() => locFigureModelLoader(OLM_HEAD_NPC_ID, figure, loaders(locType as LocType).loaders)).toThrow(
        /mirrored or resized/,
      );
    }
    const incomplete = { ...headLoc, models: [[32523]] } as LocType;
    expect(() => locFigureModelLoader(OLM_HEAD_NPC_ID, figure, loaders(incomplete).loaders)).toThrow(/body and wall/);
  });
});

type Point = readonly [number, number];

function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (input: Point[]) => {
    const out: Point[] = [];
    for (const point of input) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], point) <= 0) out.pop();
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The widest gap a separating axis finds between two convex outlines; negative when they overlap. */
function outlineGap(a: readonly Point[], b: readonly Point[]): number {
  let best = -Infinity;
  for (const hull of [a, b]) {
    for (let i = 0; i < hull.length; i++) {
      const [px, py] = hull[i];
      const [qx, qy] = hull[(i + 1) % hull.length];
      const length = Math.hypot(qx - px, qy - py);
      const [nx, ny] = [(qy - py) / length, (px - qx) / length];
      const onA = a.map(([x, y]) => x * nx + y * ny);
      const onB = b.map(([x, y]) => x * nx + y * ny);
      best = Math.max(best, Math.min(...onB) - Math.max(...onA), Math.min(...onA) - Math.max(...onB));
    }
  }
  return best;
}

describe.skipIf(skipWithoutRealCache('pinned'))('lobby statues posed from the pinned cache', () => {
  // Each statue's clickbox is its posed model (`getHitTestData`, picked per face), so its drawn
  // geometry, placed by the lobby transform, is what a click lands on. The idles are sampled every
  // 250 ms over 10 s, as they play in the lobby.
  type Pose = Map<number, [number, number, number][]>;
  const poses: Pose[] = [];
  /** Per sample and statue type: the lowest and highest world height of the geometry the game shows. */
  const heights: Array<Map<number, { bottom: number; top: number }>> = [];

  const manager = new NpcInstanceManager();
  const footprints: LobbyFootprintCache = new Map();

  beforeAll(async () => {
    const { cache, info } = await openRealCache([0, 1, 2, 7, 22], 'pinned');
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcModels = new NpcModelLoader(new ArchiveNpcTypeLoader(info, cache.getIndex(2).getArchive(9)), models);
    const locTypes = new ArchiveLocTypeLoader(info, cache.getIndex(2).getArchive(6));
    const animation = new AnimationSystem();
    animation.initialize(
      info,
      cache.getIndex(0),
      cache.getIndex(1),
      cache.getIndex(2).getArchive(12),
      cache.getIndex(22),
    );
    await loadLobbyBossNpcTypes(manager, { npcModels, locTypes, models }, animation);
    syncLobbyNpcInstances(manager, LOBBY_BOSS_SNAPSHOTS, false);
    manager.updateAnimations(20, 1, []);
    for (let sample = 0; sample < 40; sample++) {
      manager.updateAnimations(250, 1, []);
      applyLobbyBossTransforms(manager, new Map(), footprints);
      const pose: Pose = new Map();
      const height = new Map<number, { bottom: number; top: number }>();
      for (const boss of LOBBY_BOSS_NPCS) {
        const hit = manager.getHitTestData(lobbyNpcRenderId({ id: boss.actorId, npcTypeId: boss.npcTypeId }));
        if (!hit) throw new Error(`no clickbox for ${boss.actorId}`);
        const m = hit.modelMatrix;
        const points: [number, number, number][] = [];
        const shown = { bottom: Infinity, top: -Infinity };
        for (const i of posedVertices(hit)) {
          const [x, y, z] = [hit.verticesX[i], hit.verticesY[i], hit.verticesZ[i]];
          const point: [number, number, number] = [
            m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14],
          ];
          points.push(point);
          if (y > (boss.hiddenBelowModelY ?? Infinity)) continue;
          shown.bottom = Math.min(shown.bottom, point[2]);
          shown.top = Math.max(shown.top, point[2]);
        }
        pose.set(boss.npcTypeId, points);
        height.set(boss.npcTypeId, shown);
      }
      poses.push(pose);
      heights.push(height);
    }
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const floorOutline = (pose: Pose, npcTypeId: number) =>
    convexHull((pose.get(npcTypeId) ?? []).map(([x, y]) => [x, y] as const));

  /** Every two statues. */
  const pairs = LOBBY_BOSS_NPCS.flatMap((a, i) =>
    LOBBY_BOSS_NPCS.slice(i + 1).map((b) => [a.npcTypeId, b.npcTypeId] as const),
  );

  it('stands every statue on the floor by the geometry the game shows, Warden, Leviathan and Zulrah included', () => {
    const report = LOBBY_BOSS_NPCS.map((boss) => {
      const all = heights.map((sample) => sample.get(boss.npcTypeId) ?? { bottom: Number.NaN, top: Number.NaN });
      return {
        npcTypeId: boss.npcTypeId,
        planted: Number(all[0].bottom.toFixed(3)),
        lowest: Number(Math.min(...all.map(({ bottom }) => bottom)).toFixed(2)),
        tallest: Number(Math.max(...all.map(({ top }) => top)).toFixed(2)),
      };
    });
    for (const { npcTypeId, planted, lowest, tallest } of report) {
      // Planted on the floor in the frame it was measured in (baseZ + 0, the flat test terrain), and no idle
      // frame sinks it noticeably into the floor.
      expect(Math.abs(planted), String(npcTypeId)).toBeLessThan(0.01);
      expect(lowest, String(npcTypeId)).toBeGreaterThan(-0.15);
      expect(tallest, String(npcTypeId)).toBeGreaterThan(2);
      expect(tallest, String(npcTypeId)).toBeLessThan(6);
    }
    // The serpents are cut off at the glass: nothing drawn, nor its reflection, passes through it.
    for (const npcTypeId of [LEVIATHAN_NPC_ID, ZULRAH_RANGED_NPC_ID]) {
      const renderId = lobbyNpcRenderId({ id: bossOfType(npcTypeId).actorId, npcTypeId });
      for (const { positions, modelMatrix } of manager.getInstanceMeshCommands(renderId) ?? []) {
        for (let i = 0; i < (positions?.length ?? 0); i += 3) {
          const { z } = toWorld(modelMatrix, positions![i], positions![i + 1], positions![i + 2]);
          expect(z, String(npcTypeId)).toBeGreaterThan(-0.001);
        }
      }
    }
  });

  it('declares each statue as wide across its facing as its idle reaches, which the gallery is spaced for', () => {
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = footprintCenter(boss);
      const angle = (boss.facingAngle / 2048) * 2 * Math.PI;
      const across = poses.flatMap((pose) =>
        pose.get(boss.npcTypeId)!.map(([x, y]) => (x - center.x) * Math.cos(angle) - (y - center.y) * Math.sin(angle)),
      );
      expect(Math.max(...across) - Math.min(...across), boss.actorId).toBeCloseTo(boss.drawnWidth, 1);
    }
  });

  it('stands every statue, including Olm and both claws, well clear of every other', () => {
    for (const pose of poses) {
      for (const [a, b] of pairs) {
        expect(outlineGap(floorOutline(pose, a), floorOutline(pose, b)), `${a} to ${b}`).toBeGreaterThan(0.75);
      }
    }
  });

  it('keeps the Great Olm neck and rock above the translucent glass throughout the idle', () => {
    for (const pose of poses) {
      // Unlike the height check, include the underground vertices. The unused geometry collapses
      // to a single point; any extended ring here would show through the glass below the rock.
      const buried = pose.get(OLM_HEAD_NPC_ID)!.filter(([, , z]) => z < -0.01);
      expect(new Set(buried.map((point) => point.join(','))).size).toBeLessThanOrEqual(1);
    }
  });

  it("includes both outstretched hands in Olm's posed clickbox, either side of his place", () => {
    const olm = bossOfType(OLM_HEAD_NPC_ID);
    const center = footprintCenter(olm);
    const angle = (olm.facingAngle / 2048) * 2 * Math.PI;
    for (const pose of poses) {
      const base = pose.get(OLM_HEAD_NPC_ID)!.filter(([, , height]) => height >= 0 && height < 0.8);
      const offsets = base.map(([x, y]) => [x - center.x, y - center.y]);
      // The rock spans 1.4 tiles either side. Only the posed claws reach beyond its edges.
      const across = offsets.map(([x, y]) => x * Math.cos(angle) - y * Math.sin(angle));
      expect(Math.min(...across)).toBeLessThan(-1.5);
      expect(Math.max(...across)).toBeGreaterThan(1.5);
    }
  });

  /** The lobby's own camera on arrival, before the player turns it. */
  function arrivalProjection(viewport: { width: number; height: number; logicalHeight?: number }) {
    const camera = encounterDefaultCamera('lobby', {}, undefined, viewport);
    const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
    return createProjection3D(
      { ...viewport, dpr: 1 },
      { yaw: camera.yaw, pitch: camera.pitch, fovScale: camera.zoom, targetX: startX + 0.5, targetY: startY + 0.5 },
    );
  }

  it.each([
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 3440, height: 1440 },
    { width: 1500, height: 1000 },
    { width: 960, height: 334 },
    { width: 844, height: 390 },
    { width: 765, height: 503 },
    { width: 512, height: 334, logicalHeight: 334 },
  ])('shows all fifteen statues whole and apart on arrival at $width x $height', (viewport) => {
    const projection = arrivalProjection(viewport);
    const screenOutline = (pose: Pose, npcTypeId: number) =>
      convexHull(
        // The part above the glass, which is what shows.
        (pose.get(npcTypeId) ?? [])
          .filter(([, , z]) => z >= -0.15)
          .map(([x, y, z]) => {
            const screen = projection.tileToScreen({ x, y, level: z });
            if (!screen) throw new Error(`npc ${npcTypeId} is behind the camera`);
            return [screen.x, screen.y] as const;
          }),
      );
    const bounds = new Map(
      LOBBY_BOSS_NPCS.map(({ npcTypeId }) => [npcTypeId, [Infinity, Infinity, -Infinity, -Infinity]]),
    );
    let closest = { gap: Infinity, pair: '' };
    for (const pose of poses) {
      const outlines = new Map(LOBBY_BOSS_NPCS.map(({ npcTypeId }) => [npcTypeId, screenOutline(pose, npcTypeId)]));
      for (const [npcTypeId, outline] of outlines) {
        const box = bounds.get(npcTypeId)!;
        for (const [x, y] of outline) {
          [box[0], box[1]] = [Math.min(box[0], x), Math.min(box[1], y)];
          [box[2], box[3]] = [Math.max(box[2], x), Math.max(box[3], y)];
        }
      }
      for (const [a, b] of pairs) {
        const gap = outlineGap(outlines.get(a)!, outlines.get(b)!);
        if (gap < closest.gap) closest = { gap, pair: `${a} to ${b}` };
      }
    }
    const report = Object.fromEntries([...bounds].map(([id, box]) => [id, box.map(Math.round)]));
    const evidence = JSON.stringify({ report, closest });
    for (const [left, top, right, bottom] of bounds.values()) {
      expect(left, evidence).toBeGreaterThan(0);
      expect(top, evidence).toBeGreaterThan(0);
      expect(right, evidence).toBeLessThan(viewport.width);
      expect(bottom, evidence).toBeLessThan(viewport.height);
    }
    // Neither end should close in around the player, even with both serpents at full stretch.
    const center = viewport.width / 2;
    expect(center - bounds.get(LEVIATHAN_NPC_ID)![2], evidence).toBeGreaterThan(viewport.height * 0.35);
    expect(bounds.get(ZULRAH_RANGED_NPC_ID)![0] - center, evidence).toBeGreaterThan(viewport.height * 0.35);
    expect(closest.gap, evidence).toBeGreaterThan(0.005 * viewport.height);
  });

  it.each([
    { width: 1440, height: 900, step: 7 },
    // Fixed stands some statues within the 5 px each clickbox reaches past its model, over their neighbor's edge.
    { width: 512, height: 334, logicalHeight: 334, step: 2 },
  ])(
    'opens the statue drawn under the cursor at $width x $height',
    ({ step, ...viewport }) => {
      const projection = arrivalProjection(viewport);
      const [viewMatrix, projectionMatrix] = [[...projection.viewMatrix()], [...projection.projectionMatrix()]];
      type Corner = readonly [x: number, y: number];
      const within = ({ x, y }: { x: number; y: number }, [a, b, c]: readonly Corner[]) => {
        const side = (p: Corner, q: Corner) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
        const sides = [side(a, b), side(b, c), side(c, a)];
        // Faces an idle collapses to nothing draw nothing.
        if (Math.abs(sides[0] + sides[1] + sides[2]) < 1e-6) return false;
        return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
      };
      const trimmedHeights = new Map<string, Int32Array>();
      let contested = 0;
      // A few breaths of the idles, on from wherever they stand.
      for (let pose = 0; pose < 4; pose++) {
        manager.updateAnimations(700, 1, []);
        applyLobbyBossTransforms(manager, new Map(), footprints);
        const entries = remapLobbyHitTestData(
          trimLobbyHitTestData(manager.getAllHitTestData(), footprints, trimmedHeights),
        );
        expect(entries.map(({ actorId }) => actorId).sort()).toEqual(
          LOBBY_BOSS_NPCS.map((boss) => boss.actorId).sort(),
        );
        for (const { actorId, hitTestData: hit } of entries) {
          // The faces as drawn above the glass, without the reach the clickbox adds.
          const corners = Array.from({ length: hit.verticesCount }, (_, i) => {
            const { x, y, z } = toWorld(hit.modelMatrix, hit.verticesX[i], hit.verticesY[i], hit.verticesZ[i]);
            const screen = projection.tileToScreen({ x, y, level: z })!;
            return { at: [screen.x, screen.y] as const, shown: z > -0.01 };
          });
          const faces: Corner[][] = [];
          for (let f = 0; f < hit.faceCount; f++) {
            const face = [hit.indices1[f], hit.indices2[f], hit.indices3[f]].map((v) => corners[v]);
            if (hit.faceColors3?.[f] !== -2 && face.every(({ shown }) => shown)) faces.push(face.map(({ at }) => at));
          }
          const all = faces.flat();
          const [left, top] = [0, 1].map((axis) => all.reduce((least, at) => Math.min(least, at[axis]), Infinity));
          const [right, bottom] = [0, 1].map((axis) => all.reduce((most, at) => Math.max(most, at[axis]), -Infinity));
          const clicks: Array<{ x: number; y: number; opens: string[] }> = [];
          for (let x = left + step / 2; x < right; x += step) {
            for (let y = top + step / 2; y < bottom; y += step) {
              const point = { x, y };
              if (!faces.some((face) => within(point, face))) continue;
              const picks = pickNpcsAtScreen(
                point,
                projection.screenToRay(point)!,
                entries,
                viewMatrix,
                projectionMatrix,
                viewport.width,
                viewport.height,
                (id) => ({ actorId: id, npcTypeId: 0, position: [0, 0] }),
              );
              const opens = picks.map((pick) => pick.actorId);
              clicks.push({ x, y, opens });
              // A click takes the first pick: always the statue drawn there, whoever's clickbox also reaches.
              expect(opens[0], `${actorId} at ${x},${y}, pose ${pose}`).toBe(actorId);
              if (opens.length > 1) contested++;
            }
          }
          expect(clicks.length, actorId).toBeGreaterThan(20);
          // Its middle opens it and nothing else, even in Fixed.
          const [midX, midY] = (['x', 'y'] as const).map(
            (k) => clicks.reduce((sum, c) => sum + c[k], 0) / clicks.length,
          );
          const middle = clicks.reduce((best, c) =>
            Math.hypot(c.x - midX, c.y - midY) < Math.hypot(best.x - midX, best.y - midY) ? c : best,
          );
          expect(middle.opens).toEqual([actorId]);
        }
      }
      // Without contested clicks at Fixed's size, this would show nothing about which of two statues wins.
      if (viewport.width === 512) expect(contested).toBeGreaterThan(0);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it('opens Zulrah nowhere below the body she shows', () => {
    const viewport = { width: 1440, height: 900 };
    const projection = arrivalProjection(viewport);
    const [viewMatrix, projectionMatrix] = [[...projection.viewMatrix()], [...projection.projectionMatrix()]];
    const posed = manager.getAllHitTestData();
    const posedHeights = posed.map(({ hitTestData }) => hitTestData.verticesY.slice());
    const trimmed = trimLobbyHitTestData(posed, footprints, new Map());
    const { modelMatrix } = posed.find(({ actorId }) => actorId === ZULRAH)!.hitTestData;
    // What she draws, on screen.
    const drawn = (manager.getInstanceMeshCommands(ZULRAH) ?? []).flatMap(({ positions = new Float32Array() }) =>
      Array.from({ length: positions.length / 3 }, (_, v) => {
        const { x, y, z } = toWorld(modelMatrix, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
        return projection.tileToScreen({ x, y, level: z })!;
      }),
    );
    const extent = (axis: 'x' | 'y', pick: typeof Math.max, from: number) =>
      drawn.reduce((reach, at) => pick(reach, at[axis]), from);
    const [left, right] = [extent('x', Math.min, Infinity), extent('x', Math.max, -Infinity)];
    const bottom = extent('y', Math.max, -Infinity);
    /** Whether any click from `top` to `below` opens her. */
    const opens = (entries: typeof posed, top: number, below: number) => {
      for (let y = top; y < below; y += 2) {
        for (let x = left; x < right; x += 2) {
          const point = { x, y };
          const picks = pickNpcsAtScreen(
            point,
            projection.screenToRay(point)!,
            entries,
            viewMatrix,
            projectionMatrix,
            viewport.width,
            viewport.height,
            (id) => ({ actorId: id, npcTypeId: 0, position: [0, 0] }),
          );
          if (picks.some(({ actorId }) => actorId === ZULRAH)) return true;
        }
      }
      return false;
    };
    // The clickbox reaches 5 px past the model. Her untrimmed tail would open her well below that.
    expect(opens(trimmed, bottom - 20, bottom)).toBe(true);
    expect(opens(posed, bottom + 6, bottom + 80)).toBe(true);
    expect(opens(trimmed, bottom + 6, bottom + 80)).toBe(false);
    // The pose is the animation's, and keeps its tail.
    expect(posed.map(({ hitTestData }) => hitTestData.verticesY)).toEqual(posedHeights);
  });

  it('keeps the center of the passage open even at full reach of every idle', () => {
    // Three columns are walkable from the arrival column eastwards. Limbs may extend over
    // the outer columns, but leave the whole middle tile clear.
    const passage = LOBBY_CENTER.x + 1;
    // The longest pinned lobby idles last 120 client cycles. Check every cycle, not just the
    // quarter-second samples above: a wing or a foot can cross the aisle between samples.
    for (let cycle = 0; cycle < 120; cycle++) {
      manager.updateAnimations(20, 1, []);
      applyLobbyBossTransforms(manager, new Map(), footprints);
      for (const boss of LOBBY_BOSS_NPCS) {
        const hit = manager.getHitTestData(lobbyNpcRenderId({ id: boss.actorId, npcTypeId: boss.npcTypeId }))!;
        const m = hit.modelMatrix;
        const side = Math.sign(footprintCenter(boss).x - passage);
        let nearest = Infinity;
        for (let i = 0; i < hit.verticesCount; i++) {
          const x = m[0] * hit.verticesX[i] + m[4] * hit.verticesY[i] + m[8] * hit.verticesZ[i] + m[12];
          nearest = Math.min(nearest, side * (x - passage));
        }
        expect(nearest, `${boss.actorId} at cycle ${cycle}`).toBeGreaterThan(0.5);
      }
    }
  });
});
