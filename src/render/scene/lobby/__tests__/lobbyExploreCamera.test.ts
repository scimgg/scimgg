import { beforeAll, describe, expect, it, vi } from 'vitest';
import { galleryLayout } from '../../../../components/lobbyExploreLayout';
import { baseEncounterKind } from '../../../../encounters/catalog';
import { LobbyEncounter } from '../../../../encounters/lobby/LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_GAZE,
  LOBBY_NPC_ENCOUNTERS,
  LOBBY_STATUE_SIZE,
} from '../../../../encounters/lobby/metadata';
import { encounterDefaultCamera, encounterPresentationModuleForKind } from '../../../../encounters/presentationModules';
import { FIXED_SCENE, FIXED_VIEWPORT } from '../../../../layout/osrsClientLayout';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import { ArchiveNpcTypeLoader } from '../../../../rs/config/npctype/NpcTypeLoader';
import { IndexModelLoader } from '../../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../../test/helpers/real-cache';
import { AnimationSystem } from '../../../backends/picogl/AnimationSystem';
import { NpcInstanceManager } from '../../../npc/NpcInstanceManager';
import { createProjection3D, type Projection3D } from '../../../projections/Projection3D';
import {
  LOBBY_BOSS_SNAPSHOTS,
  loadLobbyBossNpcTypes,
  lobbyNpcRenderId,
  syncLobbyNpcInstances,
} from '../lobbyAnimations';
import { applyLobbyBossTransforms, LobbyStatueLooks } from '../lobbyBossModels';
import {
  createLobbyExploreProjection,
  LobbyExploreCamera,
  type LobbyExploreView,
  lobbyExploreAnchors,
  lobbyExplorePose,
} from '../lobbyExploreCamera';
import { posedVertices } from './posedVertices';

const STATUES = LOBBY_BOSS_NPCS.map(({ actorId, position }) => ({
  kind: baseEncounterKind(LOBBY_NPC_ENCOUNTERS[actorId].encounterKind),
  x: position[0] + LOBBY_STATUE_SIZE / 2,
  y: position[1] + LOBBY_STATUE_SIZE / 2,
}));
const KINDS = STATUES.map(({ kind }) => kind);

const AWAKENED = ['leviathan', 'duke', 'vardorvis', 'whisperer'];
const WAVES = ['inferno', 'sol_heredit'];
const RAIDS = ['great_olm', 'wardens'];
const THEATRE = ['sotetseg', 'xarpus', 'verzik'];
const BOSSES = ['yama_p3', 'doom', 'bandos', 'zulrah'];
const SECTIONS = [AWAKENED, RAIDS, THEATRE, WAVES, BOSSES];

const DESKTOP = { width: 1440, height: 900, dpr: 1 };
const WIDE_SCENES = [
  DESKTOP,
  { width: 1280, height: 720, dpr: 1 },
  { width: 1366, height: 768, dpr: 1 },
  { width: 1920, height: 1080, dpr: 1 },
  { width: 2560, height: 1080, dpr: 1 },
  { width: 3440, height: 1440, dpr: 1 },
  { width: 3840, height: 2160, dpr: 1 },
  { width: 1024, height: 768, dpr: 1 },
];
const SHORT_SCENES = [
  { width: 512, height: 334, dpr: 1 },
  { width: 844, height: 390, dpr: 1 },
  { width: 844, height: 409, dpr: 1 },
  { width: 844, height: 410, dpr: 1 },
];
const PORTRAIT_SCENES = [
  { width: 390, height: 844, dpr: 1 },
  { width: 320, height: 568, dpr: 1 },
];

const viewOf = (kinds: readonly string[], height = DESKTOP.height): LobbyExploreView => ({
  section: encounterPresentationModuleForKind(kinds[0])?.presentation?.section ?? 'Bosses',
  kinds,
  compact: height < 590,
});

const statueFor = (kind: string) => STATUES.find((statue) => statue.kind === kind)!;

/** Every scene Explore is laid out for, from a small phone to an ultrawide desktop. */
const SCENES = [
  ...WIDE_SCENES,
  ...SHORT_SCENES,
  ...PORTRAIT_SCENES,
  { width: 430, height: 932, dpr: 1 },
  { width: 834, height: 1112, dpr: 1 },
  { width: 1000, height: 1000, dpr: 1 },
  { width: 1060, height: 650, dpr: 1 },
  { width: 1024, height: 600, dpr: 1 },
  { width: 765, height: 503, dpr: 1 },
  { width: 680, height: 620, dpr: 1 },
  { width: FIXED_SCENE.width, height: FIXED_SCENE.height, dpr: 1 },
];
const ALONE = KINDS.map((kind) => [kind]);

/** How far, in degrees, each statue is seen from where its face looks: the point the whole arc faces. */
const turnedAway = (kinds: readonly string[], eye: { x: number; y: number }) =>
  kinds.map((kind) => {
    const { x, y } = statueFor(kind);
    const seen = Math.atan2(eye.y - y, eye.x - x) - Math.atan2(LOBBY_GAZE.y - y, LOBBY_GAZE.x - x);
    return Math.abs(Math.atan2(Math.sin(seen), Math.cos(seen)) * (180 / Math.PI));
  });

describe('lobby Explore framing', () => {
  it('puts the feet at the places the labels are laid out for', () => {
    for (const kinds of SECTIONS) {
      const anchors = lobbyExploreAnchors(viewOf(kinds), DESKTOP.width, DESKTOP.height);
      const xs = anchors.map(({ x }) => x / DESKTOP.width);
      const ys = anchors.map(({ y }) => y / DESKTOP.height);
      const label = kinds.join('+');
      // At their places, or drawn in toward the middle where the figures would otherwise show too large.
      const edge = kinds.length === 4 ? 0.135 : kinds.length === 3 ? 0.17 : 0.32;
      expect(xs[0], label).toBeGreaterThanOrEqual(edge - 0.001);
      expect(xs[0], label).toBeLessThan(edge + 0.09);
      expect(xs[0] + xs[xs.length - 1], label).toBeCloseTo(1, 5);
      if (kinds.length === 3) expect(Math.abs(xs[1] - 0.5), label).toBeLessThan(0.07);
      expect(Math.abs(ys.reduce((sum, y) => sum + y, 0) / ys.length - 0.5), label).toBeLessThan(0.02);
    }
    for (const kind of KINDS) {
      const [{ x, y, captionY }] = lobbyExploreAnchors({ kinds: [kind] }, 390, 844);
      expect(x, kind).toBeCloseTo(195, 5);
      // Lower than usual only where a tall figure needs the room above.
      expect(y / 844, kind).toBeGreaterThan(0.459);
      // A full-height close-up can start at the header and fill 42% of the screen.
      expect(y, kind).toBeLessThan(88 + 0.42 * 844 + 6);
      // The Warden's weight can rest just behind the tile center, on the same pixel row.
      expect(Math.ceil(captionY!), kind).toBeGreaterThanOrEqual(Math.ceil(y));
    }
  });

  it('keeps whole groups at the same relative height on short and tall portrait phones', () => {
    for (const kinds of SECTIONS) {
      const rows = PORTRAIT_SCENES.map(({ width, height }) => {
        const feet = lobbyExploreAnchors(viewOf(kinds, height), width, height);
        return feet.reduce((sum, { y }) => sum + y, 0) / feet.length / height;
      });
      expect(Math.abs(rows[0] - rows[1]), kinds.join('+')).toBeLessThan(0.01);
    }
  });

  it('moves each group smoothly across square, including the ends of the sideways adjustment', () => {
    for (const kinds of SECTIONS) {
      for (const width of [900, 1000, 1050, 1100]) {
        const view = viewOf(kinds, 1000);
        const at = lobbyExploreAnchors(view, width, 1000);
        for (const step of [-1, 1]) {
          const next = lobbyExploreAnchors(view, width + step, 1000);
          for (const [i, { x, y }] of at.entries()) {
            expect(Math.hypot(next[i].x - x, next[i].y - y), `${kinds[i]} at ${width}`).toBeLessThan(2);
          }
        }
      }
    }
  });

  it('changes the Awakened pitch with the controls at 410px, not on the rows either side', () => {
    const pitch = (height: number) => lobbyExplorePose(viewOf(AWAKENED, height), 844, height).pitch;
    expect(pitch(409)).toBe(-14);
    expect(pitch(410)).toBe(-9);
    for (const height of [408, 410, 411, 421, 422]) {
      expect(Math.abs(pitch(height) - pitch(height + 1))).toBeLessThan(1);
    }
  });

  it('shows every statue from the front, whichever group it is framed in', () => {
    for (const scene of SCENES) {
      for (const kinds of [...SECTIONS, ...ALONE]) {
        const { eye } = lobbyExplorePose(viewOf(kinds, scene.height), scene.width, scene.height);
        expect(Math.max(...turnedAway(kinds, eye)), kinds.join('+')).toBeLessThan(kinds.length === 1 ? 0.1 : 20);
      }
    }
  });

  it('stays on the lobby floor, well inside its edge, however narrow the scene a group has to fit', () => {
    for (const scene of SCENES) {
      for (const kinds of [...SECTIONS, ...ALONE]) {
        const { eye } = lobbyExplorePose(viewOf(kinds, scene.height), scene.width, scene.height);
        const label = `${kinds.join('+')} at ${scene.width}x${scene.height}`;
        // The floor reaches 25 tiles from the center, with ruins standing round it.
        expect(Math.hypot(eye.x - LOBBY_CENTER.x, eye.y - LOBBY_CENTER.y), label).toBeLessThan(13);
        expect(eye.z, label).toBeGreaterThan(1);
      }
    }
  });

  it('never backs out of the lobby or under its floor, at any size a browser can leave the scene', () => {
    // Device presets show a phone's whole screen. Held sideways, its browser's bars can leave under 300px of height.
    for (const width of [320, 390, 480, 568, 619, 620, 667, 740, 844, 932, 1440, 2560]) {
      for (let height = 220; height <= 1000; height += height < 420 ? 10 : 60) {
        for (const kinds of [...SECTIONS, ...ALONE]) {
          const { eye } = lobbyExplorePose(viewOf(kinds, height), width, height);
          const label = `${kinds.join('+')} at ${width}x${height}`;
          expect(Math.hypot(eye.x - LOBBY_CENTER.x, eye.y - LOBBY_CENTER.y), label).toBeLessThan(13.5);
          expect(eye.z, label).toBeGreaterThan(1);
        }
      }
    }
  });

  it('sees a lone statue, and a group with width to spare, through one lens', () => {
    const zoom = (kinds: readonly string[], width: number, height: number) =>
      lobbyExplorePose(viewOf(kinds, height), width, height).zoom;
    const usual = zoom(AWAKENED, 1440, 900);
    for (const { width, height } of SCENES) expect(zoom(['duke'], width, height)).toBe(usual);
    for (const { width, height } of [...WIDE_SCENES, ...SHORT_SCENES]) {
      expect(zoom(AWAKENED, width, height)).toBe(usual);
    }
    // Only an upright scene widens it, and more the narrower it is.
    expect(zoom(AWAKENED, 834, 1112)).toBeLessThan(usual);
    expect(zoom(AWAKENED, 390, 844)).toBeLessThan(zoom(AWAKENED, 834, 1112));
  });

  it('turns toward the causeway for the second Raids view, and faces each statue for its close-up', () => {
    const pose = (kinds: string[]) => lobbyExplorePose({ section: 'Raids', kinds }, DESKTOP.width, DESKTOP.height);
    const { yaw } = pose(THEATRE);
    expect(pose(RAIDS).yaw).toBeGreaterThan(yaw);
    expect(pose(['sotetseg']).yaw).toBeGreaterThan(yaw);
    expect(pose(['verzik']).yaw).toBeLessThan(yaw);
  });

  it('does not move for a selection or a hover', () => {
    for (const kinds of SECTIONS) {
      const plain = lobbyExplorePose(viewOf(kinds), DESKTOP.width, DESKTOP.height);
      for (const kind of kinds) {
        const view = { ...viewOf(kinds), selectedKind: kind, hoveredKind: kind };
        expect(lobbyExplorePose(view, DESKTOP.width, DESKTOP.height)).toEqual(plain);
      }
    }
  });

  it('turns with the section along the arc, from facing west to facing east', () => {
    const headings = SECTIONS.map((kinds) => lobbyExplorePose(viewOf(kinds), DESKTOP.width, DESKTOP.height).yaw);
    for (let i = 1; i < headings.length; i++) expect(headings[i]).toBeLessThan(headings[i - 1] - 10);
    expect(headings[0]).toBeGreaterThan(20);
    expect(headings[4]).toBeLessThan(-20);
  });

  it('labels where the drawn camera shows the feet, at any pixel density', () => {
    const player = createProjection3D({ width: 390, height: 844, dpr: 2.625 });
    for (const [scene, dpr] of [
      [DESKTOP, 1.5],
      [PORTRAIT_SCENES[0], 2.625],
    ] as const) {
      const view: LobbyExploreView = { kinds: scene === DESKTOP ? AWAKENED : ['verzik'] };
      const drawn = new LobbyExploreCamera(player).update(view, { ...scene, dpr }, 60_000);
      const anchors = lobbyExploreAnchors(view, scene.width, scene.height);
      for (const [index, kind] of view.kinds.entries()) {
        const feet = drawn.tileToScreen({ ...statueFor(kind), level: 0 })!;
        expect(Math.hypot(feet.x - anchors[index].x, feet.y - anchors[index].y)).toBeLessThan(1);
      }
    }
  });

  it('follows the order asked for without framing statues from behind', () => {
    const forward = lobbyExploreAnchors(viewOf(BOSSES), 1440, 900);
    const backward = lobbyExploreAnchors(viewOf([...BOSSES].reverse()), 1440, 900);
    expect(backward).toEqual([...forward].reverse());
  });

  it('resolves a variant to the statue of its base encounter', () => {
    expect(lobbyExploreAnchors({ kinds: ['zuk'] }, 1440, 900)).toEqual(
      lobbyExploreAnchors({ kinds: ['inferno'] }, 1440, 900),
    );
  });

  it('leaves an encounter without a statue its own empty place, never another boss', () => {
    const mixed = lobbyExploreAnchors({ kinds: ['zulrah', 'unlisted_boss'] }, 1440, 900);
    expect(mixed[0].x / 1440).toBeCloseTo(0.32, 2);
    expect(mixed[1].x).toBeCloseTo(0.68 * 1440, 5);
    expect(mixed[1].y).toBe(450);
    expect(mixed[0].captionY).toBeGreaterThan(mixed[0].y);
    expect(mixed[1].captionY).toBeUndefined();

    const alone: LobbyExploreView = { kinds: ['unlisted_boss', 'another_boss'] };
    const places = lobbyExploreAnchors(alone, 1440, 900);
    expect(places.map(({ x }) => Math.round(x))).toEqual([461, 979]);
    expect(places.map(({ y }) => y)).toEqual([450, 450]);
    const projection = createLobbyExploreProjection(alone, DESKTOP);
    for (const { kind, x, y } of STATUES) {
      const feet = projection.tileToScreen({ x, y, level: 0 });
      if (feet) expect(Math.abs(feet.x / 1440 - 0.5), kind).toBeGreaterThan(0.5);
    }
    expect(lobbyExploreAnchors({ kinds: [] }, 1440, 900)).toEqual([]);
  });

  it('stays finite in a scene that has no size yet', () => {
    for (const { x, y } of lobbyExploreAnchors(viewOf(AWAKENED), 0, 0)) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
  });
});

describe('lobby Explore camera motion', () => {
  const FRAME_MS = 1000 / 60;
  const playerCamera = () =>
    createProjection3D(DESKTOP, { yaw: 15, pitch: -30, fovScale: 300, targetX: 31.5, targetY: 25.5, targetZ: 0.4 });
  /** Eye, heading and lens as drawn. */
  const drawnPose = (projection: Projection3D) => {
    const { x, y, z } = projection.getCameraWorldPosition();
    const { yawSin, yawCos } = projection.getOsrsCameraProjection();
    return { x, y, z, yaw: (Math.atan2(yawSin, yawCos) * 180) / Math.PI };
  };
  const run = (camera: LobbyExploreCamera, view: LobbyExploreView, ms: number) => {
    const path = [];
    for (let at = 0; at < ms; at += FRAME_MS) path.push(drawnPose(camera.update(view, DESKTOP, FRAME_MS)));
    return path;
  };

  it('opens on the player’s own view and leaves that camera untouched', () => {
    const player = playerCamera();
    const matrix = player.getViewMatrix();
    const state = player.getCameraState();
    const camera = new LobbyExploreCamera(player);
    const opened = camera.update(viewOf(AWAKENED), DESKTOP, 0);
    for (const [index, value] of opened.getViewMatrix().entries()) expect(value).toBeCloseTo(matrix[index], 5);
    expect(opened.getProjectionMatrix()).toEqual(player.getProjectionMatrix());
    run(camera, viewOf(AWAKENED), 2000);
    expect(player.getCameraState()).toEqual(state);
    expect(player.getScriptedCamera()).toBeNull();
    expect(camera.projection).not.toBe(player);
  });

  it('opens from a freeform camera and from zooms past the game’s own limits', () => {
    const player = playerCamera();
    player.setCameraLimits({ outerZoomAdjust: 400 });
    player.updateCamera({ fovScale: -200 });
    player.setCameraMode('freeform');
    player.updateFreeformCamera({ posX: 20, posY: 12, posZ: 9, pitch: 20, yaw: 100 });
    const opened = new LobbyExploreCamera(player).update(viewOf(RAIDS), DESKTOP, 0);
    for (const [index, value] of player.getViewMatrix().entries()) {
      expect(opened.getViewMatrix()[index]).toBeCloseTo(value, 5);
    }
    expect(opened.getProjectionMatrix()).toEqual(player.getProjectionMatrix());
  });

  it('settles exactly on the labeled view within a second', () => {
    const camera = new LobbyExploreCamera(playerCamera());
    const view = viewOf(AWAKENED);
    camera.update(view, DESKTOP, FRAME_MS);
    expect(camera.settled).toBe(false);
    run(camera, view, 2000);
    expect(camera.settled).toBe(true);
    expect(camera.projection.getViewMatrix()).toEqual(createLobbyExploreProjection(view, DESKTOP).getViewMatrix());
    const near = new LobbyExploreCamera(playerCamera());
    run(near, view, 900);
    const anchors = lobbyExploreAnchors(view, DESKTOP.width, DESKTOP.height);
    for (const [index, kind] of view.kinds.entries()) {
      const feet = near.projection.tileToScreen({ ...statueFor(kind), level: 0 })!;
      expect(Math.hypot(feet.x - anchors[index].x, feet.y - anchors[index].y)).toBeLessThan(12);
    }
  });

  it('moves the same way at any frame rate', () => {
    const [smooth, coarse] = [new LobbyExploreCamera(playerCamera()), new LobbyExploreCamera(playerCamera())];
    for (let i = 0; i < 12; i++) smooth.update(viewOf(BOSSES), DESKTOP, 25);
    for (let i = 0; i < 6; i++) coarse.update(viewOf(BOSSES), DESKTOP, 50);
    const [a, b] = [drawnPose(smooth.projection), drawnPose(coarse.projection)];
    for (const key of ['x', 'y', 'z', 'yaw'] as const) expect(a[key]).toBeCloseTo(b[key], 6);
  });

  it('takes a new section mid-move without a jump or a stop', () => {
    const camera = new LobbyExploreCamera(playerCamera());
    run(camera, viewOf(AWAKENED), 2000);
    const before = run(camera, viewOf(RAIDS), 150);
    const after = run(camera, viewOf(BOSSES), 1500);
    const path = [...before, ...after];
    const steps = path
      .slice(1)
      .map((pose, i) => Math.hypot(pose.x - path[i].x, pose.y - path[i].y, pose.z - path[i].z));
    const change = before.length - 1;
    expect(steps[change - 1]).toBeGreaterThan(0.02);
    expect(Math.abs(steps[change] - steps[change - 1])).toBeLessThan(0.35 * steps[change - 1] + 0.02);
    expect(camera.settled || steps[steps.length - 1] < 0.01).toBe(true);
    run(camera, viewOf(BOSSES), 1000);
    expect(camera.projection.getViewMatrix()).toEqual(
      createLobbyExploreProjection(viewOf(BOSSES), DESKTOP).getViewMatrix(),
    );
  });

  it('travels between the ends of the gallery round by its statues, never by the empty south', () => {
    const camera = new LobbyExploreCamera(playerCamera());
    run(camera, { kinds: ['duke'] }, 2000);
    const path = run(camera, { kinds: ['zulrah'] }, 2000);
    expect(Math.max(...path.map(({ yaw }) => Math.abs(yaw)))).toBeLessThan(150);
    expect(path.some(({ yaw }) => Math.abs(yaw) < 15)).toBe(true);
  });

  it('turns the short way from a player who was looking south', () => {
    const player = playerCamera();
    player.updateCamera({ yaw: 200 });
    const camera = new LobbyExploreCamera(player);
    const path = run(camera, viewOf(AWAKENED), 1500);
    // 200 degrees is -160: the way to a westward heading is through 180, not through north.
    expect(path.every(({ yaw }) => yaw > 0 || yaw < -155)).toBe(true);
  });

  it('keeps a settled view settled when a hover, selection or scene size changes', () => {
    const camera = new LobbyExploreCamera(playerCamera());
    run(camera, viewOf(WAVES), 2000);
    camera.update({ ...viewOf([...WAVES]), hoveredKind: 'inferno', selectedKind: 'inferno' }, DESKTOP, FRAME_MS);
    expect(camera.settled).toBe(true);
    const narrow = { width: 1000, height: 700, dpr: 1 };
    camera.update(viewOf(WAVES), narrow, FRAME_MS);
    expect(camera.settled).toBe(true);
    expect(camera.projection.getViewMatrix()).toEqual(
      createLobbyExploreProjection(viewOf(WAVES), narrow).getViewMatrix(),
    );
    expect(camera.projection.viewport).toBe(narrow);
  });

  it('stands inside the lobby for every section', () => {
    for (const kinds of SECTIONS) {
      const { eye } = lobbyExplorePose(viewOf(kinds), DESKTOP.width, DESKTOP.height);
      expect(Math.hypot(eye.x - LOBBY_CENTER.x, eye.y - LOBBY_CENTER.y), kinds.join('+')).toBeLessThan(16);
      expect(eye.z).toBeGreaterThan(3);
    }
  });
});

describe('lobby Explore framed signal', () => {
  const FRAME_MS = 1000 / 60;
  const AWAY = { width: 390, height: 844, dpr: 1 };

  /** A camera at rest on `kinds`. */
  function restingOn(kinds: readonly string[], scene = DESKTOP) {
    const camera = new LobbyExploreCamera(createProjection3D(scene, { yaw: 15, pitch: -30, fovScale: 300 }));
    camera.update(viewOf(kinds, scene.height), scene, 60_000);
    expect(camera.settled).toBe(true);
    return camera;
  }

  /** The furthest any statue of the group is from where its caption waits, of the scene's shorter side. */
  function apart(camera: LobbyExploreCamera, kinds: readonly string[], scene: typeof DESKTOP) {
    const anchors = lobbyExploreAnchors(viewOf(kinds, scene.height), scene.width, scene.height);
    const gaps = kinds.map((kind, index) => {
      const at = camera.projection.tileToScreen({ ...statueFor(kind), level: 0 });
      return at ? Math.hypot(at.x - anchors[index].x, at.y - anchors[index].y) : Infinity;
    });
    return Math.max(...gaps) / Math.min(scene.width, scene.height);
  }

  /** Steps to `view` for `ms`, listing the frames that ended with the signal given. */
  function framesHeard(camera: LobbyExploreCamera, view: LobbyExploreView, ms: number, scene = DESKTOP) {
    const onFramed = vi.fn();
    const heard: number[] = [];
    const gaps: number[] = [];
    const listening = { ...view, onFramed };
    for (let frame = 1; frame * FRAME_MS <= ms; frame++) {
      const before = onFramed.mock.calls.length;
      camera.update(listening, scene, FRAME_MS);
      gaps.push(apart(camera, view.kinds, scene));
      if (onFramed.mock.calls.length > before) heard.push(frame);
    }
    return { heard, gaps };
  }

  it.each([
    { from: AWAKENED, to: BOSSES, scene: DESKTOP },
    { from: BOSSES, to: AWAKENED, scene: DESKTOP },
    { from: WAVES, to: THEATRE, scene: DESKTOP },
    { from: RAIDS, to: THEATRE, scene: DESKTOP },
    { from: AWAKENED, to: WAVES, scene: DESKTOP },
    { from: AWAKENED, to: BOSSES, scene: { width: 2560, height: 1080, dpr: 1 } },
    { from: ['great_olm'], to: ['verzik'], scene: AWAY },
    { from: AWAKENED, to: WAVES, scene: AWAY },
    { from: AWAKENED, to: ['duke'], scene: AWAY },
    { from: ['leviathan'], to: AWAKENED, scene: AWAY },
    { from: ['duke'], to: ['zulrah'], scene: AWAY },
    { from: ['duke'], to: ['zulrah'], scene: { width: 512, height: 334, dpr: 1 } },
  ])('comes once, on the first frame the captions fit, from $from to $to at $scene.width', ({ from, to, scene }) => {
    const view = viewOf(to, scene.height);
    const { heard, gaps } = framesHeard(restingOn(from, scene), view, 3000, scene);
    expect(heard).toHaveLength(1);
    const first = heard[0] - 1;
    expect(gaps.findIndex((gap) => gap <= 0.035)).toBe(first);
    // It never leaves its captions again.
    expect(Math.max(...gaps.slice(first))).toBeLessThanOrEqual(0.035);
    expect(heard[0] * FRAME_MS).toBeLessThan(900);
  });

  it('waits out a camera that sweeps past the group on its way back', () => {
    const camera = restingOn(RAIDS);
    camera.update(viewOf(BOSSES), DESKTOP, 0);
    // On its way to the far end, asked for the group it is just passing.
    for (let ms = 0; ms < 1000 && apart(camera, WAVES, DESKTOP) > 0.3; ms += 4) {
      camera.update(viewOf(BOSSES), DESKTOP, 4);
    }
    expect(apart(camera, WAVES, DESKTOP)).toBeLessThanOrEqual(0.3);
    const { heard, gaps } = framesHeard(camera, viewOf(WAVES), 3000);
    expect(heard).toHaveLength(1);
    // It lines up for a moment at full speed, or near it, runs past, and only then comes to stay.
    expect(Math.max(...gaps.slice(0, heard[0] - 1))).toBeGreaterThan(0.1);
    expect(Math.max(...gaps.slice(heard[0] - 1))).toBeLessThanOrEqual(0.035);
  });

  it('tells only the group it ends on when interrupted', () => {
    const camera = restingOn(AWAKENED);
    const [left, reached] = [vi.fn(), vi.fn()];
    for (let i = 0; i < 12; i++) camera.update({ ...viewOf(BOSSES), onFramed: left }, DESKTOP, FRAME_MS);
    expect(left).not.toHaveBeenCalled();
    for (let i = 0; i < 180; i++) camera.update({ ...viewOf(WAVES), onFramed: reached }, DESKTOP, FRAME_MS);
    expect(left).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledOnce();
  });

  it('answers a new listener or group, and not a hover, selection or resize', () => {
    const camera = restingOn(WAVES);
    const [first, second] = [vi.fn(), vi.fn()];
    camera.update({ ...viewOf(WAVES), onFramed: first }, DESKTOP, FRAME_MS);
    // Already standing there: the listener hears at once.
    expect(first).toHaveBeenCalledOnce();
    camera.update({ ...viewOf([...WAVES]), onFramed: first, hoveredKind: 'inferno' }, DESKTOP, FRAME_MS);
    camera.update({ ...viewOf(WAVES), onFramed: first, selectedKind: 'inferno' }, DESKTOP, FRAME_MS);
    camera.update({ ...viewOf(WAVES), onFramed: first }, { width: 1100, height: 700, dpr: 1 }, FRAME_MS);
    expect(first).toHaveBeenCalledOnce();
    camera.update({ ...viewOf(WAVES), onFramed: second }, DESKTOP, FRAME_MS);
    expect([first, second].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    camera.update({ ...viewOf(RAIDS), onFramed: second }, DESKTOP, 60_000);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('keeps waiting through a hover or a resize, for the places of the new size', () => {
    const camera = restingOn(AWAKENED);
    const onFramed = vi.fn();
    const narrow = { width: 1100, height: 700, dpr: 1 };
    for (let i = 0; i < 12; i++) camera.update({ ...viewOf(BOSSES), onFramed }, DESKTOP, FRAME_MS);
    camera.update({ ...viewOf(BOSSES), onFramed, hoveredKind: 'zulrah' }, DESKTOP, FRAME_MS);
    expect(onFramed).not.toHaveBeenCalled();
    const resized = { ...viewOf(BOSSES), onFramed };
    for (let i = 0; i < 180 && onFramed.mock.calls.length === 0; i++) camera.update(resized, narrow, FRAME_MS);
    expect(onFramed).toHaveBeenCalledOnce();
    expect(apart(camera, BOSSES, narrow)).toBeLessThanOrEqual(0.035);
    camera.update(resized, narrow, 60_000);
    expect(onFramed).toHaveBeenCalledOnce();
  });

  it('comes for a group with no statue, or only some', () => {
    for (const kinds of [['unlisted_boss'], ['zulrah', 'unlisted_boss'], []]) {
      const onFramed = vi.fn();
      const camera = restingOn(AWAKENED);
      const view = { kinds, onFramed };
      camera.update(view, DESKTOP, FRAME_MS);
      expect(onFramed).not.toHaveBeenCalled();
      for (let i = 0; i < 60; i++) camera.update(view, DESKTOP, FRAME_MS);
      expect(onFramed, kinds.join('+')).toHaveBeenCalledOnce();
    }
  });

  it('comes once the camera rests even where nothing can be projected', () => {
    const camera = restingOn(AWAKENED);
    vi.spyOn(camera.projection, 'tileToScreen').mockReturnValue(null);
    const onFramed = vi.fn();
    const view = { ...viewOf(BOSSES), onFramed };
    while (!camera.settled || onFramed.mock.calls.length === 0) {
      expect(onFramed).not.toHaveBeenCalled();
      camera.update(view, DESKTOP, FRAME_MS);
    }
    camera.update(view, DESKTOP, FRAME_MS);
    expect(onFramed).toHaveBeenCalledOnce();
  });

  it('travels exactly as it does unheard, measuring nothing without a listener or after its signal', () => {
    const [plain, listened] = [restingOn(AWAKENED), restingOn(AWAKENED)];
    const [unheard, measured] = [plain, listened].map(({ projection }) => vi.spyOn(projection, 'tileToScreen'));
    const onFramed = vi.fn();
    const views = [viewOf(BOSSES), { ...viewOf(BOSSES), onFramed }] as const;
    let after = 0;
    for (let i = 0; i < 180; i++) {
      plain.update(views[0], DESKTOP, FRAME_MS);
      listened.update(views[1], DESKTOP, FRAME_MS);
      expect(listened.projection.getViewMatrix()).toEqual(plain.projection.getViewMatrix());
      expect(listened.projection.getProjectionMatrix()).toEqual(plain.projection.getProjectionMatrix());
      if (onFramed.mock.calls.length === 1) after ||= measured.mock.calls.length;
    }
    expect(unheard).not.toHaveBeenCalled();
    expect(after).toBeGreaterThan(0);
    expect(measured).toHaveBeenCalledTimes(after);
  });
});

describe.skipIf(skipWithoutRealCache('pinned'))('lobby Explore framing of the figures as posed', () => {
  /** Each statue's vertices in world tiles, over 10 s of its idle. */
  const figures = new Map<string, (readonly [number, number, number])[]>();

  beforeAll(async () => {
    const { cache, info } = await openRealCache([0, 1, 2, 7, 22], 'pinned');
    const models = new IndexModelLoader(cache.getIndex(7));
    const config = cache.getIndex(2);
    const npcModels = new NpcModelLoader(new ArchiveNpcTypeLoader(info, config.getArchive(9)), models);
    const locTypes = new ArchiveLocTypeLoader(info, config.getArchive(6));
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), config.getArchive(12), cache.getIndex(22));
    const manager = new NpcInstanceManager();
    await loadLobbyBossNpcTypes(manager, { npcModels, locTypes, models }, animation);
    syncLobbyNpcInstances(manager, LOBBY_BOSS_SNAPSHOTS, false);
    const footprints = new Map();
    manager.updateAnimations(20, 1, []);
    for (let sample = 0; sample < 25; sample++) {
      manager.updateAnimations(400, 1, []);
      applyLobbyBossTransforms(manager, new Map(), footprints);
      for (const [index, boss] of LOBBY_BOSS_NPCS.entries()) {
        const hit = manager.getHitTestData(lobbyNpcRenderId({ id: boss.actorId, npcTypeId: boss.npcTypeId }))!;
        const m = hit.modelMatrix;
        const points = figures.get(KINDS[index]) ?? [];
        figures.set(KINDS[index], points);
        for (const i of posedVertices(hit)) {
          const [x, y, z] = [hit.verticesX[i], hit.verticesY[i], hit.verticesZ[i]];
          const up = m[2] * x + m[6] * y + m[10] * z + m[14];
          // What the glass floor shows above it.
          if (up < -0.02) continue;
          points.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], up]);
        }
      }
    }
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const boxOf = (projection: Projection3D, kind: string, growth = 0) => {
    const base = statueFor(kind);
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y, level] of figures.get(kind)!) {
      // The draw grows about the center of the planted base, not the model origin.
      const at = projection.tileToScreen({
        x: x + (x - base.x) * growth,
        y: y + (y - base.y) * growth,
        level: level * (1 + growth),
      })!;
      [left, right] = [Math.min(left, at.x), Math.max(right, at.x)];
      [top, bottom] = [Math.min(top, at.y), Math.max(bottom, at.y)];
    }
    return { left, right, top, bottom };
  };

  /** The rows a figure may fill: under the header, and above what a selected statue needs (lobbyExploreLayout.ts). */
  const rowsOf = (height: number, wrapped = false) => ({
    top: height < 590 ? 54 : 80,
    bottom: height - (height < 410 ? 178 : height < 590 ? 210 : height < 700 ? 284 : 310) - (wrapped ? 16 : 0),
  });

  /** Checks the figures of `kinds` whole, within their rows and over their captions, and returns their boxes. */
  function framed(kinds: readonly string[], scene: (typeof SCENES)[number]) {
    const { width, height } = scene;
    const label = `${kinds.join('+')} at ${width}x${height}`;
    const view = viewOf(kinds, height);
    const projection = createLobbyExploreProjection(view, scene);
    const anchors = lobbyExploreAnchors(view, width, height);
    const rows = rowsOf(height, width === 512 && kinds.length >= 3);
    return kinds.map((kind, index) => {
      const box = boxOf(projection, kind);
      expect(box.left, label).toBeGreaterThan(0.02 * width);
      expect(box.right, label).toBeLessThan(0.98 * width);
      expect(box.top, label).toBeGreaterThan(rows.top);
      // The outline stands in for the pose to within a few hundredths of a tile.
      expect(box.bottom, label).toBeLessThan(rows.bottom + 0.004 * height);
      expect(Math.abs(anchors[index].captionY! - box.bottom), label).toBeLessThan(0.004 * height);
      // The caption can be pushed up to leave room for controls. Check the actual
      // layout against the enlarged pose, not just the camera's unselected anchor.
      const looks = new LobbyStatueLooks();
      looks.show({ ...view, selectedKind: kind }, 0);
      const { growth } = looks.at(LOBBY_BOSS_NPCS[KINDS.indexOf(kind)].actorId, 1000);
      const selected = boxOf(projection, kind, growth);
      for (const mobile of [false, true]) {
        const { stations } = galleryLayout(width, height, mobile, anchors, index);
        expect(stations[index].labelTop, `${kind} in ${label}`).toBeGreaterThan(selected.bottom);
      }
      return box;
    });
  }

  it.each(SCENES)('frames each group at once, apart and as large as it can, at $width x $height', (scene) => {
    const { width, height } = scene;
    for (const kinds of SECTIONS) {
      const rows = rowsOf(height, width === 512 && kinds.length >= 3);
      const label = kinds.join('+');
      const boxes = framed(kinds, scene);
      const gaps = boxes.slice(1).map((box, i) => box.left - boxes[i].right);
      const heights = boxes.map(({ top, bottom }) => bottom - top);
      const four = kinds.length === 4;
      expect(Math.min(...gaps), label).toBeGreaterThan(0.035 * Math.min(width, height));
      expect(Math.min(...heights) / Math.max(...heights), label).toBeGreaterThan(0.6);
      // Four share the width; in Fixed the launchers, wrapped names and controls leave only 86 px of height.
      // Test the visible silhouette here; lobbyExploreLayout checks its much larger hit target.
      const minimum = Math.min(0.15 * height, (four ? 0.1 : 0.16) * width, (rows.bottom - rows.top) / 2);
      expect(Math.min(...heights), label).toBeGreaterThan(minimum);
      // The group is used from side to side, or its figures stand as tall as they may. A wide scene may instead be
      // filled from the far heads to the near feet.
      const across = (boxes[boxes.length - 1].right - boxes[0].left) / (0.94 * width);
      const upward = Math.max(...heights) / Math.min(0.37 * height, rows.bottom - rows.top);
      const depth = Math.max(...boxes.map(({ bottom }) => bottom)) - Math.min(...boxes.map(({ top }) => top));
      const filled = depth / (rows.bottom - rows.top);
      if (width < height) expect(Math.max(across, upward), label).toBeGreaterThan(0.95);
      else expect(Math.max(across, upward, filled), label).toBeGreaterThan(0.8);
    }
  });

  it.each([
    ...SHORT_SCENES,
    ...PORTRAIT_SCENES,
    { width: 1024, height: 600, dpr: 1 },
  ])('shows one statue close up at $width x $height', (scene) => {
    const rows = rowsOf(scene.height);
    for (const kinds of ALONE) {
      const [{ left, right, top, bottom }] = framed(kinds, scene);
      const fill = Math.max(
        (right - left) / (0.94 * scene.width),
        (bottom - top) / Math.min(0.42 * scene.height, rows.bottom - rows.top),
      );
      expect(fill, kinds[0]).toBeGreaterThan(0.9);
    }
  });

  it.each([
    { width: 932, height: 330, dpr: 1 },
    { width: 844, height: 300, dpr: 1 },
    { width: 740, height: 280, dpr: 1 },
    { width: 667, height: 260, dpr: 1 },
    { width: 568, height: 240, dpr: 1 },
  ])('keeps every group large, whole and above the section bar under a phone browser’s bars, at $width x $height', (scene) => {
    for (const kinds of SECTIONS) {
      const projection = createLobbyExploreProjection(viewOf(kinds, scene.height), scene);
      for (const kind of kinds) {
        const { left, right, top, bottom } = boxOf(projection, kind);
        const label = `${kind} in ${kinds.join('+')}`;
        expect(bottom - top, label).toBeGreaterThan(40);
        expect(top, label).toBeGreaterThan(54);
        expect(bottom, label).toBeLessThan(scene.height - 54 - 40);
        expect(left, label).toBeGreaterThan(0);
        expect(right, label).toBeLessThan(scene.width);
      }
    }
  });

  it('shows a statue at least twice as large alone as in its section on a phone', () => {
    const [phone] = PORTRAIT_SCENES;
    for (const kinds of SECTIONS.filter(({ length }) => length >= 3)) {
      for (const [index, box] of framed(kinds, phone).entries()) {
        const [alone] = framed([kinds[index]], phone);
        expect((alone.bottom - alone.top) / (box.bottom - box.top), kinds[index]).toBeGreaterThan(2);
      }
    }
  });

  // The launchers over the scene's top left corner, from 4 px in and down to y 32: all four in full with the chat
  // shown, and as icons with it hidden, where the scene is taller.
  it.each([
    { name: 'Fixed', scene: FIXED_VIEWPORT, launchersEnd: 386, chat: true },
    { name: 'Fixed with its chat hidden', scene: FIXED_SCENE, launchersEnd: 128, chat: false },
  ])('keeps Duke through Graardor visible at every magnification in $name', (layout) => {
    const { scene, launchersEnd, chat } = layout;
    for (const scale of [1, 1.25, 1.5, 2, 3]) {
      const [width, height] = [scene.width * scale, scene.height * scale];
      const viewport = { width, height, dpr: 1, logicalHeight: scene.height };
      const { yaw, pitch, zoom } = encounterDefaultCamera('lobby', {}, undefined, viewport);
      const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
      const projection = createProjection3D(viewport, { fovScale: zoom, targetX: startX + 0.5, targetY: startY + 0.5 });
      // As the game opens it, through the camera's own pitch and zoom limits.
      projection.updateCamera({ yaw, pitch, fovScale: zoom });
      expect(projection.getCameraState()).toMatchObject({ yaw, pitch, fovScale: zoom });
      for (const kind of KINDS) {
        const box = boxOf(projection, kind);
        const label = `${kind} x${scale}: ${JSON.stringify(box)}`;
        const visible = Math.min(width, box.right) - Math.max(0, box.left);
        const fraction = visible / (box.right - box.left);
        if (!chat && (kind === 'leviathan' || kind === 'zulrah')) {
          // At 512x476 even zoom 128 loses both serpents. A short orbit turn
          // must bring each fully into view. With chat shown both fit in full.
          projection.updateCamera({ yaw: kind === 'leviathan' ? 18 : -18 });
          const turned = boxOf(projection, kind);
          expect(turned.left, label).toBeGreaterThan(0);
          expect(turned.right, label).toBeLessThan(width);
          expect(turned.top, label).toBeGreaterThan(32 * scale);
          expect(turned.bottom, label).toBeLessThan(height);
          projection.updateCamera({ yaw });
        } else if (!chat && (kind === 'duke' || kind === 'bandos')) {
          // Only the tips of the outer two silhouettes can run past the edge.
          expect(fraction, label).toBeGreaterThan(0.95);
        } else {
          expect(box.left, label).toBeGreaterThan(0);
          expect(box.right, label).toBeLessThan(width);
        }
        expect(box.top, label).toBeGreaterThan(0.013 * height);
        expect(box.bottom, label).toBeLessThan(0.987 * height);
        const besideLaunchers = figures
          .get(kind)!
          .map(([x, y, level]) => projection.tileToScreen({ x, y, level })!)
          .filter(({ x }) => x < launchersEnd * scale + 2);
        for (const { y } of besideLaunchers) {
          if (y < 32 * scale + 2) throw new Error(`${label} comes within 2 px of the launchers, at y ${y / scale}`);
        }
      }
    }
  });

  function arrival(width: number, height: number) {
    const { yaw, pitch, zoom } = encounterDefaultCamera('lobby', {}, undefined, { width, height });
    const [x, y] = new LobbyEncounter().getDefaultPlayerStart();
    const projection = createProjection3D(
      { width, height, dpr: 1 },
      { yaw, pitch, fovScale: zoom, targetX: x + 0.5, targetY: y + 0.5 },
    );
    return KINDS.map((kind) => boxOf(projection, kind));
  }

  it('shows the whole gallery in every scene wide enough for it, and its middle in the rest', () => {
    const within = (width: number) => (box: { left: number; right: number; top: number }) =>
      box.left > 0 && box.right < width && box.top > 0;
    for (const [width, height] of [
      [1460, 1000],
      [2920, 2000],
      [844, 500],
      [558, 334],
    ]) {
      expect(arrival(width, height).every(within(width)), `${width}x${height}`).toBe(true);
    }
    const [phone] = PORTRAIT_SCENES;
    const upright = arrival(phone.width, phone.height).map(within(phone.width));
    expect(upright.every(Boolean)).toBe(false);
    for (const kind of ['xarpus', 'verzik', 'inferno', 'sol_heredit']) {
      expect(upright[KINDS.indexOf(kind)], kind).toBe(true);
    }
  });

  it('keeps the projected figures steady across neighboring resizable scenes', () => {
    const check = (width: number, height: number, dx: number, dy: number) => {
      const before = arrival(width, height);
      for (const [i, box] of arrival(width + dx, height + dy).entries()) {
        for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
          expect(Math.abs(box[edge] - before[i][edge]), `${KINDS[i]} at ${width}x${height}`).toBeLessThan(5);
        }
      }
    };
    // Where the opening camera starts or stops changing with the height: the camera arm, the phone turn, the zoom.
    for (const height of [334, 434, 500, 520, 625, 755]) {
      for (const d of [-1, 0]) check(1280, height + d, 0, 1);
    }
    // And with the width left beside the arc.
    for (const spare of [-0.6, 0, 0.14, 0.31, 0.36]) {
      for (const d of [-1, 0]) check(Math.round((1.46 + spare) * 1000) + d, 1000, 1, 0);
    }
  });
});
