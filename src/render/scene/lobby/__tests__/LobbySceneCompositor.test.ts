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
  kinds: ['great_olm', 'wardens', 'verzik'],
  selectedKind: 'verzik',
  hoveredKind: 'great_olm',
};
/** The model point the fake mesh stands on. */
const BASE = [0, -10, 25] as const;

let time: number;
let state: SimulationState;
const scenes: LobbySceneCompositor[] = [];

beforeEach(() => {
  time = 0;
  state = new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState();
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
  scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
  const manager = scene['npcInstanceManager'];
  const instances = new Map<string, NpcMesh3DCommand[]>();
  const meshes = (id: string): NpcMesh3DCommand[] => {
    const mesh: NpcMesh3DCommand = {
      kind: 'mesh3d',
      meshId: `npc-${id}-opaque`,
      materialId: 'osrs-npc',
      modelMatrix: new Float32Array(16),
      positions: new Float32Array([-60, -10, -35, 60, -10, 85, 0, -700, 0]),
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
  vi.spyOn(manager, 'getAllHitTestData').mockImplementation(() =>
    [...instances].map(([actorId, [{ modelMatrix }]]) => ({ actorId, hitTestData: { modelMatrix } as NpcHitTestData })),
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
    .filter((command) => command.meshId.startsWith('npc-') && (effectOf(command)[0] === 16) === reflected);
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
/** Every mesh of the arena's that belongs to one statue, by its name and the statue's actor id. */
const statueScenery = (queue: RenderQueue) =>
  meshIds(queue).filter((id) => id.startsWith('lobby-') && id.includes(':'));
const beamsOf = (actorIds: readonly string[]) => actorIds.map((actorId) => `lobby-statue-beams:${actorId}`);
/** What each drawn beam is given of its statue's opacity and own color, by actor id. */
const beamLooks = (queue: RenderQueue) =>
  Object.fromEntries(
    queue.commands
      .filter(isMesh)
      .filter(({ meshId }) => meshId.startsWith('lobby-statue-beams:'))
      .map((command) => {
        const [effect, opacity, signature] = effectOf(command);
        expect(effect).toBe(11);
        return [command.meshId.slice('lobby-statue-beams:'.length), { opacity, signature }];
      }),
  );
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
  const isMirrored = (command: Mesh3DCommand) => effectOf(command)[0] === 16;
  return { body: parts.filter((part) => !isMirrored(part)), mirrored: parts.filter(isMirrored) };
}

describe('the lobby', () => {
  it('stands all thirteen statues on their own tiles, each clickable where it is drawn', () => {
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
    expect(clickable().size).toBe(13);
    expect(playerDraws(queue).length).toBeGreaterThan(0);
  });

  it("draws each statue as its instance's own, in its own light", () => {
    const { frame, instances } = lobby();
    for (const [actorId, command] of draws(frame(0))) {
      expect(command).toBe(instances.get(actorId === YAMA ? PRIMARY_NPC_ACTOR_ID : actorId)![0]);
    }
  });

  it('mirrors every statue under the glass, and picks none of the reflections', () => {
    const { frame, clickable } = lobby();
    const queue = frame(0);
    // Its light and its reflection ground it: nothing else is laid on the glass under it.
    expect(statueScenery(queue)).toEqual(beamsOf(ACTORS));
    const reflections = draws(queue, true);
    expect([...reflections.keys()].sort()).toEqual([...ACTORS].sort());
    const ids = meshIds(queue);
    const last = queue.commands
      .filter(isMesh)
      .map((command) => effectOf(command)[0])
      .lastIndexOf(16);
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
        expect([effect, strength]).toEqual([16, 0.5]);
        expect(glassY).toBeCloseTo(12, 4);
        expect(reach).toBeCloseTo(2.4 * 128, 4);
        expect(queue.commands.indexOf(reflection)).toBeLessThan(
          queue.commands.findIndex((command) => isMesh(command) && command.meshId === 'lobby-arena-floor-tiles'),
        );
      }
    }
    // Picking still knows the thirteen statues only.
    expect([...clickable().keys()].sort()).toEqual([...ACTORS].sort());
  });

  it('mirrors nothing of a player hidden, still loading, left out for Explore or drawn in 2D, nor any marker', () => {
    const { scene, frame } = lobby();
    const mirroredIds = (queue: RenderQueue) =>
      queue.commands.filter(isMesh).filter((command) => effectOf(command)[0] === 16 && !/^npc-/.test(command.meshId));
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

  it('colors the beam of the statue pointed at, and draws all else as it was', () => {
    const { frame, clickable } = lobby();
    const pointAt = (hoveredNpcActorId: string | null): InteractionState => ({
      hoveredTile: null,
      targetTile: null,
      hoveredNpcActorId,
    });
    const settle = (at: number, hovered: string | null) => {
      frame(at, {}, pointAt(hovered));
      return frame(at + 240, {}, pointAt(hovered));
    };
    const isBeam = (command: RenderQueue['commands'][number]) =>
      isMesh(command) && command.meshId.startsWith('lobby-statue-beams:');
    const before = settle(0, null);
    const matrices = clickable();
    const dusk = beamLooks(before);
    for (const [i, actorId] of [YAMA, 'lobby-npc-0'].entries()) {
      const queue = settle(1000 * (i + 1), actorId);
      expect(beamLooks(queue)).toEqual({ ...dusk, [actorId]: { opacity: 1, signature: 0.55 } });
      expect(meshIds(queue)).toEqual(meshIds(before));
      expect(queue.commands.filter((c) => !isBeam(c))).toEqual(before.commands.filter((c) => !isBeam(c)));
      expect(clickable()).toEqual(matrices);
    }
    // Explore takes no notice of it.
    const exploring = { lobbyExplore: AWAKENED };
    frame(3000, exploring, pointAt('lobby-npc-4'));
    const explored = beamLooks(frame(3500, exploring, pointAt('lobby-npc-4')));
    expect(Object.values(explored)).toEqual(Array(4).fill({ opacity: 1, signature: 0 }));
    expect(beamLooks(settle(4000, null))).toEqual(dusk);
  });

  it('leaves every statue undrawn, unreflected and unclickable under Hide NPCs, exploring or not', () => {
    const { frame, clickable } = lobby();
    const entityHider = { ...DEFAULT_ENTITY_HIDER_OPTIONS, hideNpcs: true };
    for (const lobbyExplore of [undefined, AWAKENED]) {
      const queue = frame(0, { entityHider, lobbyExplore });
      expect(draws(queue).size).toBe(0);
      expect(draws(queue, true).size).toBe(0);
      expect(clickable().size).toBe(0);
    }
    expect(draws(frame(10)).size).toBe(13);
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
  const FRAMED = ['lobby-npc-12', 'lobby-npc-4', 'lobby-npc-5', 'lobby-npc-6'];

  it('moves, swaps, reloads and stops no statue from one group to the next, or on leaving', () => {
    const { frame, instances, clickable } = lobby();
    const before = placed(frame(0));
    const matrices = [...clickable()].map(([actorId, matrix]) => [actorId, Array.from(matrix)]);
    const kept = new Map(instances);
    const views = [AWAKENED, RAIDS, { kinds: ['no_such_fight'] }, { kinds: [] }, undefined];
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

  it('fades the other statues out where they stand, with their reflections and light', () => {
    const { frame, instances } = lobby();
    const scenery = (queue: RenderQueue) =>
      meshIds(queue).filter((id) => /^(starfield|lobby)-/.test(id) && !id.includes(':'));
    const before = frame(0);
    expect(Object.keys(looks(frame(1000, { lobbyExplore: AWAKENED })))).toHaveLength(13);

    const easing = frame(1100, { lobbyExplore: AWAKENED });
    const { opacity } = looks(easing)[YAMA];
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    const { blend, depth, depthPrepass } = draws(easing).get(YAMA)!;
    expect({ blend, depth, depthPrepass }).toEqual({ blend: 'normal', depth: 'readwrite', depthPrepass: true });
    const reflected = (actorId: string) => effectOf(draws(easing, true).get(actorId)!)[1];
    expect(reflected(YAMA) / reflected(FRAMED[0])).toBeCloseTo(opacity, 6);
    const beams = easing.commands.filter(isMesh).find(({ meshId }) => meshId === `lobby-statue-beams:${YAMA}`)!;
    expect(effectOf(beams)).toEqual([11, opacity, 0, 0]);

    const settled = frame(1500, { lobbyExplore: AWAKENED });
    expect(looks(settled)).toEqual(Object.fromEntries(FRAMED.map((actorId) => [actorId, { light: 1, opacity: 1 }])));
    expect([...draws(settled, true).keys()].sort()).toEqual(FRAMED);
    expect(statueScenery(settled).sort()).toEqual(beamsOf(FRAMED));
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
      expect(draws(after).get(YAMA)!.shaderId).toBeUndefined();
    }
  });

  it('lifts the one pointed at', () => {
    const { frame } = lobby();
    frame(0, { lobbyExplore: RAIDS });
    const { light, opacity } = looks(frame(500, { lobbyExplore: RAIDS }))['lobby-npc-8'];
    expect(light).toBeGreaterThan(1);
    expect(opacity).toBe(1);
  });

  it('colors the beam of the one selected, or of the one pointed at with none selected, and no statue', () => {
    const { frame, instances } = lobby();
    const [OLM, VERZIK] = ['lobby-npc-8', 'lobby-npc-9'];
    const { kinds } = RAIDS;
    const inLobby = beamLooks(frame(0));
    expect(inLobby).toEqual(Object.fromEntries(ACTORS.map((actorId) => [actorId, { opacity: 1, signature: 0 }])));

    frame(1000, { lobbyExplore: { kinds } });
    for (const [at, view, olm, verzik] of [
      [2000, { kinds }, 0, 0],
      [3000, { kinds, hoveredKind: 'great_olm' }, 0.55, 0],
      [4000, { kinds, selectedKind: 'great_olm' }, 0.92, 0],
      // `RAIDS` selects Verzik with the pointer on the Olm.
      [5000, RAIDS, 0, 0.92],
      [6000, { kinds }, 0, 0],
    ] as const) {
      frame(at, { lobbyExplore: view });
      const queue = frame(at + 240, { lobbyExplore: view });
      expect(beamLooks(queue), `at ${at}`).toEqual({
        [OLM]: { opacity: 1, signature: olm },
        [VERZIK]: { opacity: 1, signature: verzik },
        'lobby-npc-10': { opacity: 1, signature: 0 },
      });
      // The figures and their reflections take none of it.
      const pointed = 'hoveredKind' in view;
      expect(looks(queue)[OLM].light > 1, `at ${at}`).toBe(pointed);
      expect(draws(queue).get(VERZIK)).toBe(instances.get(VERZIK)![0]);
      for (const reflection of draws(queue, true).values()) expect(effectOf(reflection).slice(0, 2)).toEqual([16, 0.5]);
    }

    // Closed part of the way to a color, the lobby is back in its own light on that frame.
    frame(7000, { lobbyExplore: RAIDS });
    expect(beamLooks(frame(7120, { lobbyExplore: RAIDS }))[VERZIK].signature).toBeCloseTo(0.46, 9);
    expect(beamLooks(frame(7121))).toEqual(inLobby);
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
      expect(unposed).toHaveLength(9);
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
    expect(unposed).toHaveLength(8);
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
    expect(scene['looks'].at(YAMA, 500)).toEqual({ light: 1, opacity: 1, signature: 0 });
  });
});
