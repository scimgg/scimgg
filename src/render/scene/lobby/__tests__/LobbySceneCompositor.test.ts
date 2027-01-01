// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../../encounters/lobby/LobbyEncounter';
import { LOBBY_BOSS_NPCS, LOBBY_STATUE_SIZE } from '../../../../encounters/lobby/metadata';
import { DEFAULT_ENTITY_HIDER_OPTIONS } from '../../../../types/entityHider';
import type { SimulationState } from '../../../../types/simulation';
import type { Projection2D } from '../../../core/camera';
import type { Mesh3DCommand, NpcMesh3DCommand, RenderQueue } from '../../../core/commands';
import { PRIMARY_NPC_ACTOR_ID } from '../../../npc/NpcInstanceManager';
import type { InteractionState, NpcHitTestData, RenderContext, SceneOptions } from '../../types';
import { LobbySceneCompositor } from '../LobbySceneCompositor';
import { LobbyArenaRenderer } from '../lobbyArenaRenderer';
import { LOBBY_EFFECT } from '../lobbyConstants';
import type { LobbyExploreView } from '../lobbyExploreCamera';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x, y: tile.y }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};

const YAMA = 'lobby-npc-1';
const ACTORS = LOBBY_BOSS_NPCS.map(({ actorId }) => actorId);
const AWAKENED: LobbyExploreView = { kinds: ['leviathan', 'duke', 'vardorvis', 'whisperer'] };
const RAIDS: LobbyExploreView = {
  kinds: ['sotetseg', 'xarpus', 'verzik'],
  selectedKind: 'verzik',
  hoveredKind: 'sotetseg',
};
const [LEVIATHAN, ZULRAH] = ['lobby-npc-6', 'lobby-npc-3'];
/** The model point the fake mesh stands on. */
const BASE = [0, -10, 25] as const;

/** The arena's meshes, the same in every scene (`lobbyArena.test.ts` tests them): built once, never let go. */
const ARENA = new LobbyArenaRenderer();
ARENA.dispose = () => {};
const FLAT = Array.from({ length: 65 }, () => new Int32Array(65));
const OPENING = new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState();

let time: number;
let state: SimulationState;
const scenes: LobbySceneCompositor[] = [];

beforeEach(() => {
  time = 0;
  state = structuredClone(OPENING);
});

afterEach(() => {
  for (const scene of scenes.splice(0)) scene.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * A lobby on an injected clock whose instance manager stands in for loaded statues: each synced statue gets an
 * opaque and a translucent mesh, kept until a sync leaves it out.
 */
function lobby() {
  const scene = new LobbySceneCompositor(0, 0, 0, () => time);
  scenes.push(scene);
  scene['terrainHeights'] = FLAT;
  Reflect.set(scene, 'arenaRenderer', ARENA);
  const manager = scene['npcInstanceManager'];
  const instances = new Map<string, NpcMesh3DCommand[]>();
  // A face standing on its base, and the serpents' submerged tip far beneath it.
  const posed = (id: string) => [
    ...[-60, -10, -35, 60, -10, 85, 0, -700, 0],
    ...([LEVIATHAN, ZULRAH].includes(id) ? [-60, 565, -35, 60, 565, 85, 0, 657, 0] : []),
  ];
  const meshes = (id: string): NpcMesh3DCommand[] => {
    const mesh: NpcMesh3DCommand = {
      kind: 'mesh3d',
      meshId: `npc-${id}-opaque`,
      materialId: 'osrs-npc',
      modelMatrix: new Float32Array(16),
      positions: new Float32Array(posed(id)),
      depth: 'readwrite',
      cullFace: 'back',
    };
    return [mesh, { ...mesh, meshId: `npc-${id}-transparent`, depth: 'read', blend: 'normal' }];
  };
  vi.spyOn(manager, 'syncInstances').mockImplementation((npcs) => {
    for (const { id } of npcs) if (!instances.has(id)) instances.set(id, meshes(id));
    for (const id of [...instances.keys()]) if (!npcs.some((npc) => npc.id === id)) instances.delete(id);
  });
  vi.spyOn(manager, 'getInstanceMeshCommands').mockImplementation((id) => instances.get(id) ?? null);
  vi.spyOn(manager, 'setInstanceModelMatrix').mockImplementation((id, matrix) => {
    for (const command of instances.get(id) ?? []) command.modelMatrix = matrix;
  });
  vi.spyOn(manager, 'renderAll').mockImplementation((queue, isHidden) => {
    for (const [id, commands] of instances) if (!isHidden?.(id, 0, false)) queue.commands.push(...commands);
  });
  const hitDataOf = (id: string, modelMatrix: Float32Array): NpcHitTestData => {
    const points = posed(id);
    const axis = (at: number) => Int32Array.from(points.filter((_, i) => i % 3 === at));
    const corner = (at: number) => Int32Array.from({ length: points.length / 9 }, (_, face) => face * 3 + at);
    return {
      verticesX: axis(0),
      verticesY: axis(1),
      verticesZ: axis(2),
      verticesCount: points.length / 3,
      indices1: corner(0),
      indices2: corner(1),
      indices3: corner(2),
      faceCount: points.length / 9,
      faceColors3: null,
      modelMatrix,
    };
  };
  vi.spyOn(manager, 'getAllHitTestData').mockImplementation(() =>
    [...instances].map(([actorId, [{ modelMatrix }]]) => ({ actorId, hitTestData: hitDataOf(actorId, modelMatrix) })),
  );
  /** The render ids the last frame left unposed, as the base scene had them when it posed the rest. */
  const unposed: string[] = [];
  vi.spyOn(manager, 'updateAnimations').mockImplementation(() => {
    unposed.splice(0, unposed.length, ...manager['undrawnInstances']);
  });
  const context = (options: Partial<SceneOptions>, interaction: InteractionState): RenderContext => ({
    simulationState: { ...state, currentTick: 5 },
    events: [],
    options: {
      renderMode: '3d',
      showCoordinates: false,
      showNpcClickbox: false,
      showTileMarkers: false,
      showTileMarkerLabels: false,
      showLineMarkers: false,
      showLineMarkerLabels: false,
      smoothTerrain: false,
      brightness: 1,
      contrast: 1,
      saturation: 1,
      encounterDebugFlags: {},
      ...options,
    },
    interaction,
    interpolatedTick: 5,
    speedMultiplier: 1,
  });
  /** The frame at `at` ms. The scene reuses its queue, so this keeps what it holds now. */
  const frame = (
    at: number,
    options: Partial<SceneOptions> = {},
    interaction: InteractionState = { hoveredTile: null, targetTile: null },
  ): RenderQueue => {
    time = at;
    const queue = scene.build(context(options, interaction), projection, { width: 800, height: 600, dpr: 1 });
    return { ...queue, commands: [...queue.commands] };
  };
  const clickable = () =>
    new Map(scene.getAllNpcHitTestData().map(({ actorId, hitTestData }) => [actorId, hitTestData.modelMatrix]));
  return { scene, instances, frame, clickable, unposed };
}

const isMesh = (command: RenderQueue['commands'][number]): command is NpcMesh3DCommand => command.kind === 'mesh3d';
const effectOf = ({ uniforms }: Mesh3DCommand) => (uniforms?.u_animParams as number[] | undefined) ?? [];
const meshIds = (queue: RenderQueue) => queue.commands.filter(isMesh).map(({ meshId }) => meshId);

/** The statues drawn, or their reflections, by actor id: one opaque and one translucent mesh each, placed as one. */
function draws(queue: RenderQueue, reflected = false): Map<string, NpcMesh3DCommand> {
  const drawn = queue.commands
    .filter(isMesh)
    .filter(
      (command) =>
        command.meshId.startsWith('npc-') && (effectOf(command)[0] === LOBBY_EFFECT.reflection) === reflected,
    );
  const byActor = new Map<string, NpcMesh3DCommand>();
  for (let i = 0; i < drawn.length; i += 2) {
    const [opaque, translucent] = [drawn[i], drawn[i + 1]];
    const id = opaque.meshId.slice(4, -'-opaque'.length);
    expect(translucent.meshId).toBe(`npc-${id}-transparent`);
    expect(translucent.modelMatrix).toEqual(opaque.modelMatrix);
    expect(translucent.uniforms?.u_animParams).toEqual(opaque.uniforms?.u_animParams);
    byActor.set(id === PRIMARY_NPC_ACTOR_ID ? YAMA : id, opaque);
  }
  expect(byActor.size).toBe(drawn.length / 2);
  return byActor;
}
const placed = (queue: RenderQueue) =>
  Object.fromEntries([...draws(queue)].map(([actorId, { modelMatrix }]) => [actorId, Array.from(modelMatrix)]));
/** Each drawn statue's light and opacity. */
const looks = (queue: RenderQueue) =>
  Object.fromEntries(
    [...draws(queue)].map(([actorId, command]) => {
      const [, light = 1, opacity = 1] = effectOf(command);
      return [actorId, { light, opacity }];
    }),
  );
/** How strongly each drawn statue is mirrored in the glass, by actor id. */
const mirrored = (queue: RenderQueue) =>
  Object.fromEntries([...draws(queue, true)].map(([actorId, command]) => [actorId, effectOf(command)[1]]));
/** How dark the shadow under each statue is, by actor id. */
const shadows = (queue: RenderQueue) => {
  const { perVertexAlphas } = queue.commands.filter(isMesh).find(({ meshId }) => meshId === 'lobby-contact')!;
  return Object.fromEntries(ACTORS.map((actorId, i) => [actorId, perVertexAlphas![i * 4]]));
};
/** A matrix's uniform scale. */
const scaleOf = (m: Float32Array) => Math.hypot(m[0], m[1], m[2]);
const pointAt = (hoveredNpcActorId: string | null): InteractionState => ({
  hoveredTile: null,
  targetTile: null,
  hoveredNpcActorId,
});
/** Where a drawn statue's footing stands. */
const footing = (m: Float32Array) => {
  const [x, y, z] = BASE;
  return [0, 1, 2].map((axis) => m[axis] * x + m[axis + 4] * y + m[axis + 8] * z + m[axis + 12]);
};
/** What is drawn of the player: the 2D marker and the model, or the stand-in for one still loading. */
const playerDraws = (queue: RenderQueue) =>
  queue.commands.filter(
    (command) => command.kind === 'circle2d' || (isMesh(command) && /^(debug-)?player-/.test(command.meshId)),
  );
/** Loads the scene a player body as its loader does: an opaque and a translucent part of one model. */
function withPlayerBody(scene: LobbySceneCompositor) {
  scene['playerModelBottomY'] = 12;
  scene['cachedPlayerMeshes'] = scene['buildPlayerMesh3D']({
    positions: new Float32Array([-20, 12, 0, 20, 12, 0, 0, -200, 0, -10, -90, 5, 10, -90, 5, 0, -120, 5]),
    hslColors: new Float32Array(6).fill(1000),
    alphas: new Float32Array([1, 1, 1, 0.5, 0.5, 0.5]),
  });
}
/** The parts of the player's body as drawn, and as mirrored. */
function playerBody(queue: RenderQueue) {
  const parts = queue.commands.filter(isMesh).filter(({ meshId }) => meshId.startsWith('player-model-'));
  const isMirrored = (command: Mesh3DCommand) => effectOf(command)[0] === LOBBY_EFFECT.reflection;
  return { body: parts.filter((part) => !isMirrored(part)), mirrored: parts.filter(isMirrored) };
}

describe('the lobby', () => {
  it('stands all fifteen statues on their own tiles, each clickable where it is drawn', () => {
    const { frame, clickable } = lobby();
    const queue = frame(0);
    const statues = draws(queue);
    expect([...statues.keys()].sort()).toEqual([...ACTORS].sort());
    for (const { actorId, position } of LOBBY_BOSS_NPCS) {
      const [x, y, z] = footing(statues.get(actorId)!.modelMatrix);
      expect(x, actorId).toBeCloseTo(position[0] + LOBBY_STATUE_SIZE / 2, 4);
      expect(y, actorId).toBeCloseTo(position[1] + LOBBY_STATUE_SIZE / 2, 4);
      expect(z, actorId).toBeCloseTo(0, 5);
      expect(clickable().get(actorId)).toBe(statues.get(actorId)!.modelMatrix);
    }
    expect(clickable().size).toBe(15);
    expect(playerDraws(queue).length).toBeGreaterThan(0);
  });

  it("draws each statue from its instance's own arrays, lit where it stands", () => {
    const { frame, instances } = lobby();
    for (const [actorId, command] of draws(frame(0))) {
      const own = instances.get(actorId === YAMA ? PRIMARY_NPC_ACTOR_ID : actorId)![0];
      expect(command).toMatchObject({ shaderId: 'scene-effects', depth: own.depth, cullFace: own.cullFace });
      expect(effectOf(command)[0]).toBe(LOBBY_EFFECT.statue);
      expect(command.positions).toBe(own.positions);
      expect(command.modelMatrix).toEqual(own.modelMatrix);
      // The instance draws its own command again next frame.
      expect([own.shaderId, own.uniforms]).toEqual([undefined, undefined]);
    }
  });

  it("takes the statues' light from its debug control, down to their plain colors", () => {
    const { frame } = lobby();
    const lights = (encounterDebugFlags: Record<string, boolean | number>) =>
      Object.values(looks(frame(0, { encounterDebugFlags }))).map(({ light }) => light);
    expect(new Set(lights({}))).toEqual(new Set([1]));
    expect(new Set(lights({ lobby_statueLight_alpha: 0.5 }))).toEqual(new Set([0.5]));
    expect(new Set(lights({ lobby_statueLight: false }))).toEqual(new Set([0]));
  });

  it('mirrors every statue under the glass, and picks none of the reflections', () => {
    const { frame, clickable } = lobby();
    const queue = frame(0);
    // The shadow under each is all that is laid on the glass itself.
    expect(new Set(Object.values(shadows(queue))).size).toBe(1);
    expect(shadows(queue)[YAMA]).toBeGreaterThan(0);
    const reflections = draws(queue, true);
    expect([...reflections.keys()].sort()).toEqual([...ACTORS].sort());
    const ids = meshIds(queue);
    const last = queue.commands
      .filter(isMesh)
      .map((command) => effectOf(command)[0])
      .lastIndexOf(LOBBY_EFFECT.reflection);
    expect(last).toBeLessThan(ids.indexOf('lobby-arena-floor-tiles'));
    for (const matrix of clickable().values()) expect(matrix[6]).toBeLessThan(0);
  });

  it('mirrors the whole body of the player in the glass they stand on, from the pose as drawn', () => {
    const { scene, frame, clickable } = lobby();
    withPlayerBody(scene);
    // A floor half a tile up, with the body lifted by the 12 units its rest pose reaches below its origin.
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65).fill(-64));
    const height = (m: Float32Array, y: number) => m[6] * y + m[14];
    for (const at of [0, 20]) {
      const queue = frame(at);
      const { body, mirrored } = playerBody(queue);
      expect(body.map(({ meshId }) => meshId)).toEqual(['player-model-v0-opaque', 'player-model-v0-transparent']);
      expect(mirrored.map(({ meshId }) => meshId)).toEqual(body.map(({ meshId }) => meshId));
      for (const [i, reflection] of mirrored.entries()) {
        const own = body[i];
        for (const y of [12, 0, -200]) {
          expect(height(own.modelMatrix, y)).toBeCloseTo(0.5 + (12 - y) / 128, 5);
          expect(height(reflection.modelMatrix, y)).toBeCloseTo(0.5 - (12 - y) / 128, 5);
        }
        // East, north and the way they face stay the player's own.
        for (const k of [0, 1, 4, 5, 8, 9, 12, 13]) expect(reflection.modelMatrix[k]).toBe(own.modelMatrix[k]);
        for (const key of ['positions', 'perVertexHslColors', 'perVertexAlphas'] as const) {
          expect(reflection[key]).toBe(own[key]);
        }
        expect(reflection).toMatchObject({
          cullFace: 'front',
          depth: 'readwrite',
          blend: 'normal',
          depthPrepass: true,
        });
        // Both parts fade from the one plane.
        const [effect, strength, glassY, reach] = effectOf(reflection);
        expect(effect).toBe(LOBBY_EFFECT.reflection);
        expect(strength).toBeGreaterThan(0);
        expect(strength).toBeLessThan(1);
        expect(glassY).toBeCloseTo(12, 4);
        expect(reach).toBeGreaterThan(0);
        expect(effectOf(reflection)).toEqual(effectOf(mirrored[0]));
        expect(queue.commands.indexOf(reflection)).toBeLessThan(
          queue.commands.findIndex((command) => isMesh(command) && command.meshId === 'lobby-arena-floor-tiles'),
        );
      }
    }
    // Picking still knows the fifteen statues only.
    expect([...clickable().keys()].sort()).toEqual([...ACTORS].sort());
  });

  it('mirrors nothing of a player hidden, still loading, left out for Explore or drawn in 2D, nor any marker', () => {
    const { scene, frame } = lobby();
    const mirroredIds = (queue: RenderQueue) =>
      queue.commands
        .filter(isMesh)
        .filter((command) => effectOf(command)[0] === LOBBY_EFFECT.reflection && !/^npc-/.test(command.meshId));
    // The stand-in for a body still loading.
    expect(playerDraws(frame(0)).length).toBeGreaterThan(0);
    expect(mirroredIds(frame(0))).toEqual([]);

    withPlayerBody(scene);
    const [px, py] = state.playerPosition;
    const marked = frame(10, {}, { hoveredTile: [px + 2, py], targetTile: [px + 1, py + 1] });
    expect(meshIds(marked).some((id) => /outline/.test(id))).toBe(true);
    expect(mirroredIds(marked).map(({ meshId }) => meshId)).toEqual([
      'player-model-v0-opaque',
      'player-model-v0-transparent',
    ]);

    const entityHider = { ...DEFAULT_ENTITY_HIDER_OPTIONS, hideLocalPlayer: true };
    for (const options of [{ entityHider }, { lobbyExplore: AWAKENED }, { renderMode: '2d' }] as const) {
      const queue = frame(20, options);
      expect(mirroredIds(queue)).toEqual([]);
      if (!('renderMode' in options)) expect(meshIds(queue).some((id) => id.startsWith('player-model-'))).toBe(false);
    }
    expect(mirroredIds(frame(30))).toHaveLength(2);
  });

  it('brightens and enlarges the statue pointed at with its reflection, and draws all else as it was', () => {
    const { frame, clickable } = lobby();
    const settle = (at: number, hovered: string | null) => {
      frame(at, {}, pointAt(hovered));
      return frame(at + 300, {}, pointAt(hovered));
    };
    const before = settle(0, null);
    const matrices = new Map([...clickable()].map(([actorId, matrix]) => [actorId, Array.from(matrix)]));
    const resting = { looks: looks(before), mirrored: mirrored(before), shadows: shadows(before) };
    for (const [i, actorId] of [YAMA, 'lobby-npc-0'].entries()) {
      const queue = settle(1000 * (i + 1), actorId);
      expect(meshIds(queue)).toEqual(meshIds(before));
      const [is, was] = [looks(queue), resting.looks];
      expect(is[actorId].light).toBeGreaterThan(was[actorId].light);
      expect(mirrored(queue)[actorId]).toBeGreaterThan(resting.mirrored[actorId]);
      expect({ ...is, [actorId]: was[actorId] }).toEqual(was);
      expect({ ...mirrored(queue), [actorId]: resting.mirrored[actorId] }).toEqual(resting.mirrored);
      // The shadow belongs to the statue's place, not to the pointer.
      expect(shadows(queue)).toEqual(resting.shadows);
      for (const reflected of [false, true]) {
        for (const [id, { modelMatrix }] of draws(queue, reflected)) {
          const rest = draws(before, reflected).get(id)!.modelMatrix;
          if (id !== actorId) expect(modelMatrix, id).toEqual(rest);
          else {
            expect(scaleOf(modelMatrix)).toBeGreaterThan(scaleOf(rest));
            // It grows from its feet, so figure and reflection still meet at the glass.
            for (const [axis, at] of footing(modelMatrix).entries()) expect(at).toBeCloseTo(footing(rest)[axis], 4);
          }
        }
      }
      // What a click lands on keeps its size.
      expect(new Map([...clickable()].map(([id, matrix]) => [id, Array.from(matrix)]))).toEqual(matrices);
    }
    // Explore takes no notice of it.
    const exploring = { lobbyExplore: AWAKENED };
    frame(3000, exploring, pointAt('lobby-npc-4'));
    const explored = frame(3500, exploring, pointAt('lobby-npc-4'));
    expect(new Set(Object.values(looks(explored)).map(({ light }) => light))).toEqual(new Set([1]));
    expect(looks(settle(4000, null))).toEqual(resting.looks);
  });

  it('answers the pointer by light alone, without the growth, on a system that asks for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { frame } = lobby();
    const before = frame(0);
    frame(1000, {}, pointAt(YAMA));
    const after = frame(1300, {}, pointAt(YAMA));
    expect(looks(after)[YAMA].light).toBeGreaterThan(looks(before)[YAMA].light);
    expect(mirrored(after)[YAMA]).toBeGreaterThan(mirrored(before)[YAMA]);
    expect(placed(after)).toEqual(placed(before));
  });

  it('leaves every statue undrawn, unreflected, unshadowed and unclickable under Hide NPCs, exploring or not', () => {
    const { frame, clickable } = lobby();
    const before = shadows(frame(0));
    expect(Object.values(before).every((alpha) => alpha > 0)).toBe(true);
    const entityHider = { ...DEFAULT_ENTITY_HIDER_OPTIONS, hideNpcs: true };
    for (const lobbyExplore of [undefined, AWAKENED]) {
      const queue = frame(0, { entityHider, lobbyExplore });
      expect(draws(queue).size).toBe(0);
      expect(draws(queue, true).size).toBe(0);
      expect(new Set(Object.values(shadows(queue)))).toEqual(new Set([0]));
      expect(clickable().size).toBe(0);
    }
    const back = frame(10);
    expect(draws(back).size).toBe(15);
    expect(shadows(back)).toEqual(before);
  });

  it('leaves no shadow where a statue is still loading', () => {
    const { scene, frame, instances } = lobby();
    const manager = scene['npcInstanceManager'];
    vi.mocked(manager.getInstanceMeshCommands).mockImplementation((id) =>
      id === ZULRAH ? null : (instances.get(id) ?? null),
    );
    vi.mocked(manager.renderAll).mockImplementation((queue) => {
      for (const [id, commands] of instances) if (id !== ZULRAH) queue.commands.push(...commands);
    });
    const alphas = shadows(frame(0));
    expect(Object.keys(alphas).filter((actorId) => alphas[actorId] === 0)).toEqual([ZULRAH]);
  });

  it('picks and outlines the serpents only as far down as they are drawn', () => {
    const { scene, frame } = lobby();
    const queue = frame(0, { showNpcClickbox: true });
    const entries = new Map(scene.getAllNpcHitTestData().map(({ actorId, hitTestData }) => [actorId, hitTestData]));
    const lowestOf = (m: Float32Array, heights: Iterable<number>) =>
      Math.min(...[...heights].map((y) => m[6] * y + m[14]));
    for (const actorId of [LEVIATHAN, ZULRAH]) {
      const { verticesY, modelMatrix } = entries.get(actorId)!;
      expect(lowestOf(modelMatrix, verticesY), actorId).toBeCloseTo(0, 5);
      const overlay = queue.commands.filter(isMesh).find(({ meshId }) => meshId === `npc-clickbox-overlay-${actorId}`)!;
      const heights = overlay.positions.filter((_, i) => i % 3 === 1);
      expect(heights).toHaveLength(6);
      expect(lowestOf(overlay.modelMatrix, heights), actorId).toBeCloseTo(0, 5);
    }
  });

  it('draws nothing of the 3D scene in a 2D frame', () => {
    const { frame } = lobby();
    expect(meshIds(frame(0, { renderMode: '2d', lobbyExplore: AWAKENED })).some((id) => id.startsWith('lobby-'))).toBe(
      false,
    );
  });

  it('defaults its clock to the browser', () => {
    const scene = new LobbySceneCompositor(0, 0, 0);
    scenes.push(scene);
    expect(typeof scene['now']()).toBe('number');
  });
});

describe('exploring the lobby', () => {
  const FRAMED = ['lobby-npc-13', 'lobby-npc-4', 'lobby-npc-5', 'lobby-npc-6'];

  it('moves, swaps, reloads and stops no statue from one group to the next, or on leaving', () => {
    const { frame, instances, clickable } = lobby();
    const before = placed(frame(0));
    const matrices = [...clickable()].map(([actorId, matrix]) => [actorId, Array.from(matrix)]);
    const kept = new Map(instances);
    const views = [AWAKENED, { kinds: RAIDS.kinds }, { kinds: ['no_such_fight'] }, { kinds: [] }, undefined];
    for (const [i, lobbyExplore] of views.entries()) {
      for (const at of [0, 90, 400]) {
        const queue = frame(1000 * (i + 1) + at, { lobbyExplore });
        for (const [actorId, matrix] of Object.entries(placed(queue))) expect(matrix).toEqual(before[actorId]);
        // Every statue still has its instance synced and placed, drawn or not.
        expect([...clickable()].map(([actorId, matrix]) => [actorId, Array.from(matrix)])).toEqual(matrices);
      }
    }
    expect(placed(frame(9000))).toEqual(before);
    expect(instances).toEqual(kept);
    for (const [id, commands] of instances) expect(commands).toBe(kept.get(id));
  });

  it('fades the other statues out where they stand, with their reflections and shadows', () => {
    const { frame, instances } = lobby();
    const scenery = (queue: RenderQueue) => meshIds(queue).filter((id) => /^(starfield|lobby)-/.test(id));
    const before = frame(0);
    const shadow = shadows(before)[YAMA];
    expect(Object.keys(looks(frame(1000, { lobbyExplore: AWAKENED })))).toHaveLength(15);

    const easing = frame(1100, { lobbyExplore: AWAKENED });
    const { opacity } = looks(easing)[YAMA];
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    const { blend, depth, depthPrepass } = draws(easing).get(YAMA)!;
    expect({ blend, depth, depthPrepass }).toEqual({ blend: 'normal', depth: 'readwrite', depthPrepass: true });
    const reflected = (actorId: string) => effectOf(draws(easing, true).get(actorId)!)[1];
    expect(reflected(YAMA) / reflected(FRAMED[0])).toBeCloseTo(opacity, 6);
    expect(shadows(easing)[YAMA]).toBeCloseTo(shadow * opacity, 6);

    const settled = frame(1500, { lobbyExplore: AWAKENED });
    expect(looks(settled)).toEqual(Object.fromEntries(FRAMED.map((actorId) => [actorId, { light: 1, opacity: 1 }])));
    expect([...draws(settled, true).keys()].sort()).toEqual(FRAMED);
    for (const [actorId, alpha] of Object.entries(shadows(settled))) {
      expect(alpha, actorId).toBe(FRAMED.includes(actorId) ? shadow : 0);
    }
    // The hall itself stays.
    expect(scenery(settled)).toEqual(scenery(before));
    // The instances' own draws never carried any of it.
    for (const command of [...instances.values()].flat()) {
      expect([command.shaderId, command.uniforms, command.depthPrepass]).toEqual([undefined, undefined, undefined]);
    }
  });

  it('draws the lobby whole on the very frame Explore closes, part of the way through a fade or not', () => {
    const { frame } = lobby();
    const before = frame(0);
    for (const at of [90, 900]) {
      frame(1000, { lobbyExplore: AWAKENED });
      frame(1000 + at, { lobbyExplore: AWAKENED });
      const after = frame(1000 + at + 1);
      expect(meshIds(after)).toEqual(meshIds(before));
      expect(looks(after)).toEqual(looks(before));
      expect(draws(after).get(YAMA)!.depthPrepass).toBeUndefined();
    }
  });

  it('lifts the one pointed at', () => {
    const { frame } = lobby();
    frame(0, { lobbyExplore: RAIDS });
    const { light, opacity } = looks(frame(500, { lobbyExplore: RAIDS }))['lobby-npc-14'];
    expect(light).toBeGreaterThan(1);
    expect(opacity).toBe(1);
  });

  it('raises the reflection of the one selected, or of the one pointed at with none selected', () => {
    const { frame } = lobby();
    const [SOTETSEG, VERZIK] = ['lobby-npc-14', 'lobby-npc-9'];
    const { kinds } = RAIDS;
    const resting = mirrored(frame(0));
    frame(1000, { lobbyExplore: { kinds } });
    /** The reflections raised above rest, by actor id. */
    const raised = (at: number, lobbyExplore: LobbyExploreView) => {
      frame(at, { lobbyExplore });
      const strengths = mirrored(frame(at + 300, { lobbyExplore }));
      return Object.fromEntries(Object.entries(strengths).filter(([id, strength]) => strength > resting[id]));
    };
    expect(raised(2000, { kinds })).toEqual({});
    const pointed = raised(3000, { kinds, hoveredKind: 'sotetseg' });
    expect(Object.keys(pointed)).toEqual([SOTETSEG]);
    const selected = raised(4000, { kinds, selectedKind: 'sotetseg' });
    expect(Object.keys(selected)).toEqual([SOTETSEG]);
    expect(selected[SOTETSEG]).toBeGreaterThan(pointed[SOTETSEG]);
    // `RAIDS` selects Verzik with the pointer on Sotetseg.
    expect(Object.keys(raised(5000, RAIDS))).toEqual([VERZIK]);
    expect(raised(6000, { kinds })).toEqual({});

    // Closed part of the way there, the lobby is back at rest on that frame.
    frame(7000, { lobbyExplore: RAIDS });
    expect(mirrored(frame(7120, { lobbyExplore: RAIDS }))[VERZIK]).toBeGreaterThan(resting[VERZIK]);
    expect(mirrored(frame(7121))).toEqual(resting);
  });

  it('runs the same fade on a system that asks for reduced motion', () => {
    const run = () => {
      const { frame } = lobby();
      frame(0);
      return [0, 60, 120, 240].map((at) => looks(frame(1000 + at, { lobbyExplore: AWAKENED })));
    };
    const plain = run();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(run()).toEqual(plain);
  });

  it('leaves the player and their tiles out of the picture only, and brings them back as they were', () => {
    const { frame } = lobby();
    const [px, py] = state.playerPosition;
    const interaction: InteractionState = { hoveredTile: [px + 2, py], targetTile: [px + 1, py + 1] };
    const options: Partial<SceneOptions> = { showAttackTimerMetronome: true };
    const frozenState = JSON.stringify(state.playerPosition);
    const before = frame(0, options, interaction);
    const outlines = (queue: RenderQueue) => meshIds(queue).filter((id) => /outline/.test(id));
    expect(playerDraws(before).length).toBeGreaterThan(0);
    expect(outlines(before).length).toBeGreaterThan(0);

    const given = Object.freeze({ ...options, lobbyExplore: AWAKENED });
    const exploring = frame(1000, given, Object.freeze(interaction));
    expect(playerDraws(exploring)).toEqual([]);
    expect(outlines(exploring)).toEqual([]);
    expect(given).toEqual({ ...options, lobbyExplore: AWAKENED });

    const after = frame(2000, options, interaction);
    expect(playerDraws(after)).toHaveLength(playerDraws(before).length);
    expect(outlines(after)).toEqual(outlines(before));
    expect(JSON.stringify(state.playerPosition)).toBe(frozenState);
  });

  const renderIds = (actorIds: readonly string[]) =>
    actorIds.map((actorId) => (actorId === YAMA ? PRIMARY_NPC_ACTOR_ID : actorId)).sort();

  it('poses exactly the statues it draws, from the frame each comes back to the last of its fade', () => {
    const { frame, unposed } = lobby();
    frame(0);
    expect(unposed).toEqual([]);
    const BOSSES: LobbyExploreView = { kinds: ['yama_p3', 'bandos', 'doom', 'zulrah'] };
    const HOVER: LobbyExploreView = { ...BOSSES, hoveredKind: 'zulrah' };
    const views: [number, LobbyExploreView | undefined][] = [
      [1000, AWAKENED],
      // The long way round, with statues passing; turned back halfway; then a neighbor, and out mid-fade.
      [2000, BOSSES],
      [2100, AWAKENED],
      [3000, BOSSES],
      [4000, HOVER],
      [5000, RAIDS],
      [5100, undefined],
      [6000, RAIDS],
      [7000, undefined],
    ];
    const settled: Record<number, string[]> = {};
    for (let at = 1000; at < 7500; at += 20) {
      const lobbyExplore = views.filter(([from]) => at >= from).at(-1)![1];
      const drawn = renderIds([...draws(frame(at, { lobbyExplore })).keys()]);
      expect(renderIds([...drawn, ...unposed]), `at ${at}`).toEqual(renderIds(ACTORS));
      if (!lobbyExplore) expect(unposed).toEqual([]);
      settled[at] = drawn;
    }
    expect(settled[1980]).toEqual(renderIds(FRAMED));
    expect(settled[3980]).toEqual(renderIds(['lobby-npc-1', 'lobby-npc-3', 'lobby-npc-7', 'lobby-npc-11']));
    expect(settled[3980]).toContain(PRIMARY_NPC_ACTOR_ID);
  });

  it('poses every statue for the clickbox overlay, in 2D and once Explore closes', () => {
    const { scene, frame, unposed } = lobby();
    frame(0);
    frame(1000, { lobbyExplore: AWAKENED });
    const settle = (at: number) => {
      frame(at, { lobbyExplore: AWAKENED });
      expect(unposed).toHaveLength(ACTORS.length - FRAMED.length);
    };
    settle(1500);
    frame(1520, { lobbyExplore: AWAKENED, showNpcClickbox: true });
    expect(unposed).toEqual([]);
    settle(1540);
    frame(1560, { lobbyExplore: AWAKENED, renderMode: '2d' });
    expect(scene['npcInstanceManager']['undrawnInstances'].size).toBe(0);
    settle(1580);
    frame(1600);
    expect(unposed).toEqual([]);
  });

  it('poses a faded statue until its footing is measured', () => {
    const { scene, frame, instances, unposed } = lobby();
    const manager = scene['npcInstanceManager'];
    let loaded = false;
    vi.mocked(manager.getInstanceMeshCommands).mockImplementation((id) =>
      id === PRIMARY_NPC_ACTOR_ID && !loaded ? null : (instances.get(id) ?? null),
    );
    frame(0);
    frame(1000, { lobbyExplore: AWAKENED });
    frame(1500, { lobbyExplore: AWAKENED });
    expect(unposed).toHaveLength(ACTORS.length - FRAMED.length - 1);
    expect(unposed).not.toContain(PRIMARY_NPC_ACTOR_ID);
    loaded = true;
    frame(1520, { lobbyExplore: AWAKENED });
    expect(unposed).not.toContain(PRIMARY_NPC_ACTOR_ID);
    frame(1540, { lobbyExplore: AWAKENED });
    expect(unposed).toContain(PRIMARY_NPC_ACTOR_ID);
  });

  it('forgets the view with the scene', () => {
    const { scene, frame } = lobby();
    frame(0, { lobbyExplore: AWAKENED });
    frame(500, { lobbyExplore: AWAKENED });
    expect(scene['looks'].at(YAMA, 500).opacity).toBe(0);
    expect(scene['npcInstanceManager']['undrawnInstances'].size).toBeGreaterThan(0);
    scene.dispose();
    expect(scene['npcInstanceManager']['undrawnInstances'].size).toBe(0);
    expect(scene['looks'].at(YAMA, 500)).toEqual({ light: 1, opacity: 1, emphasis: 0, growth: 0 });
  });
});
