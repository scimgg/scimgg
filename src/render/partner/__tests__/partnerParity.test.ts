import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../../core/events/types';
import type { ReplayDisplayFrame } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { OSRS_TICK_MS, type PartnerState, type SimulationState } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import type { NpcMesh3DCommand, RenderCommand } from '../../core/commands';
import type { PlayerVisualState } from '../../core/interpolation';
import { PlayerMotion, type PlayerMotionClock } from '../../core/playerMotion';
import { userMotionFacts } from '../../core/playerMotionFacts';
import { PlayerGraphicController } from '../../effects/controllers/PlayerGraphicController';
import { fakeAnimationSystem, fakePlayerModelLoader, sequence } from '../../ghost/__tests__/ghostFixtures';
import type { PlayerAnimationController } from '../../player/PlayerAnimationController';
import { SceneCompositor } from '../../scene/SceneCompositor';
import type { RenderContext } from '../../scene/types';
import { moved, partnerEvent, partnerState, stood } from './partnerFixtures';

/** A clip that holds a player in place while it plays, as some specials do. */
const ROOTED_SEQ = 900;
const SHOVE_SEQ = 901;
const PARTNER = 'partner:1';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x * 10, y: tile.y * 10 }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};

const system = {
  ...fakeAnimationSystem(),
  createSequenceFromSeqType: ({ id }: { id: number }) =>
    id === ROOTED_SEQ ? { ...sequence(id), precedenceAnimating: 0, priority: 0 } : sequence(id),
} as unknown as ReturnType<typeof fakeAnimationSystem>;

afterEach(() => {
  vi.restoreAllMocks();
});

/** One tick of both players: what they do, whoever they are. */
interface Beat {
  readonly next: (from: PartnerState) => PartnerState;
  /** Named as the partner's; the user gets the same without an actor, or as `player`. */
  readonly events?: readonly (Record<string, unknown> & { type: string })[];
}

const beat = (next: Beat['next'], ...events: NonNullable<Beat['events']>): Beat => ({ next, events });
const walk = (path: [number, number][], facing: number, overrides: Partial<PartnerState> = {}) =>
  beat((from) => ({ ...moved(from, path, facing), ...overrides }));
const stand = (overrides: Partial<PartnerState> = {}, ...events: NonNullable<Beat['events']>) =>
  beat((from) => stood(from, overrides), ...events);
const swing = { type: 'attack_started', sourceId: PARTNER, targetId: 'boss', weaponId: 4151, style: 'melee' };

const base = new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState();

/** The user and one partner, the same tick for tick. */
function script(beats: readonly Beat[], start = partnerState({ facingAngle: 512 })): ReplayDisplayFrame[] {
  let partner = start;
  return [stand(), ...beats].map(({ next, events = [] }, index) => {
    const tick = 10 + index;
    partner = next(partner);
    const state: SimulationState = {
      ...base,
      currentTick: tick,
      npcs: [],
      playerPosition: partner.position,
      playerPreviousPosition: partner.previousPosition,
      playerMovementPath: partner.movementPath,
      playerForcedMove: partner.forcedMove,
      playerFacingAngle: partner.facingAngle,
      playerIsRunning: partner.isRunning,
      playerEquipment: partner.equipment,
      attackTarget: partner.attackTarget,
      partners: [partner],
    } as unknown as SimulationState;
    const both = events.flatMap((event): GameEvent[] => {
      const named =
        event.type === 'attack_started' || event.type === 'hit_applied' ? event : { ...event, actorId: PARTNER };
      const own = Object.fromEntries(
        Object.entries(named).flatMap(([key, value]) =>
          key === 'actorId' ? [] : [[key, value === PARTNER ? 'player' : value]],
        ),
      ) as typeof event;
      return [partnerEvent(tick, own), partnerEvent(tick, named)];
    });
    return { state, events: both };
  });
}

/** Steps a real scene as `RenderViewport3D` does, and returns both players each frame. */
function player(scene = new SceneCompositor()) {
  const loader = fakePlayerModelLoader();
  scene.setAnimationSystem(system);
  void scene.loadPlayer(loader);
  // Both stand in the same place, where the partner would be covered: this compares what each would look like.
  const place = scene['partners'].place.bind(scene['partners']);
  vi.spyOn(scene['partners'], 'place').mockImplementation((input) =>
    place({ ...input, userPosition: [Number.NEGATIVE_INFINITY, 0] }),
  );
  const graphics = vi.spyOn(PlayerGraphicController.prototype, 'update');
  let motion: PlayerMotion | undefined;
  let worn: unknown;
  let shown: { events: readonly GameEvent[] } | undefined;

  const poseOf = (controller: PlayerAnimationController | null | undefined) =>
    controller && {
      shown: controller.getFrameState(),
      block: controller.getPrimaryAnimMovementBlock(),
      movement: controller['playerMovementState'],
      loop: [
        controller['playerAnimFrame'],
        controller['playerAnimFrameTick'],
        controller['playerAnimTickAccumulatorMs'],
      ],
      clip: [
        controller['primaryAnimFrame'],
        controller['primaryAnimFrameTick'],
        controller['primaryAnimTickAccumulatorMs'],
      ],
    };

  return {
    scene,
    draw(frame: ReplayDisplayFrame, clock: Partial<PlayerMotionClock>, context: Partial<RenderContext> = {}) {
      const { state, events } = frame;
      // React hands the user's new gear to the scene before the frame that shows it.
      if (state.playerEquipment !== worn) void scene.loadPlayer(loader, undefined, state.playerEquipment);
      worn = state.playerEquipment;
      motion ??= new PlayerMotion(userMotionFacts(state), state.currentTick);
      const full: PlayerMotionClock = {
        currentTick: state.currentTick,
        timelineKey: 'live',
        paused: false,
        tickProgress: 0,
        tickIntervalMs: OSRS_TICK_MS,
        deltaMs: 0,
        speedMultiplier: 1,
        ...clock,
      };
      const user = motion.advance(full, userMotionFacts(state), scene.getPrimaryAnimMovementBlock());
      graphics.mockClear();
      const queue = scene.build(
        {
          simulationState: state,
          events: shown === frame ? [] : [...events],
          options: { renderMode: '3d', encounterDebugFlags: {} },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: state.currentTick + full.tickProgress,
          frameDeltaMs: full.replay ? user.replayDeltaMs : full.deltaMs,
          speedMultiplier: full.speedMultiplier,
          playerVisual: user.visual,
          motionClock: full,
          timeline: { timelineKey: full.timelineKey, paused: full.paused },
          ...context,
        } as RenderContext,
        projection,
        { width: 800, height: 600, dpr: 1 },
      );
      shown = frame;
      const meshes = (prefix: string) =>
        queue.commands
          .filter((command: RenderCommand): command is NpcMesh3DCommand => command.kind === 'mesh3d')
          .filter(({ meshId }) => meshId.startsWith(prefix))
          .map(({ modelMatrix, positions, depth, blend }) => ({
            depth,
            blend,
            modelMatrix: [...modelMatrix],
            positions: [...positions],
          }));
      const riding = graphics.mock.calls.map(([, input]) => ({
        playerVisualPosition: input.playerVisualPosition,
        facingAngle: input.facingAngle,
        playerModelLift: input.playerModelLift,
        interpolatedTick: input.interpolatedTick,
      }));
      expect(riding).toHaveLength(2);
      const partner = scene['partners']['actors'].get(PARTNER);
      return {
        user: {
          visual: user.visual,
          pose: poseOf(scene['playerAnimController']),
          meshes: meshes('player-model'),
          riding: riding[0],
        },
        partner: {
          visual: partner?.placed?.visual,
          pose: poseOf(partner?.body.controller),
          meshes: meshes('partner-player-'),
          riding: riding[1],
        },
      };
    },
  };
}

/** Plays `frames` live at an uneven frame rate, holding both players equal on every frame. */
function playAlike(frames: ReplayDisplayFrame[], { speed = 1, pauseAt = -1 } = {}): PlayerVisualState[] {
  const { scene, draw } = player();
  const seen: PlayerVisualState[] = [];
  const tickIntervalMs = OSRS_TICK_MS / speed;
  const lengths = [16, 17, 33, 7, 50];
  let step = 0;
  let carried = 0;
  for (const [index, frame] of frames.entries()) {
    let at = carried;
    while (at < tickIntervalMs) {
      const deltaMs = lengths[step++ % lengths.length];
      const clock = { tickProgress: at / tickIntervalMs, tickIntervalMs, deltaMs, speedMultiplier: speed };
      const paused = index === pauseAt && at > tickIntervalMs / 2 && at < tickIntervalMs / 2 + 60;
      const { user, partner } = draw(frame, { ...clock, paused });
      expect(partner, `tick ${frame.state.currentTick} + ${Math.round(at)} ms`).toEqual(user);
      expect(user.meshes.length).toBeGreaterThan(0);
      seen.push(user.visual);
      at += deltaMs;
    }
    carried = at - tickIntervalMs;
  }
  scene.dispose();
  return seen;
}

const attacking = { attackTarget: 'boss', facingAngle: 1024 };
const cast = { type: 'spell_self_cast', animationId: ROOTED_SEQ, spotAnimId: 600 };

const fights: Record<string, { beats: readonly Beat[]; covers: (seen: PlayerVisualState[]) => boolean }> = {
  'walking on and turning at a corner': {
    beats: [walk([[20, 21]], 1024), walk([[20, 22]], 1024), walk([[21, 22]], 1536), stand(), stand()],
    covers: (seen) => seen.some((visual) => visual.isTurning && visual.isVisuallyMoving && !visual.isRunning),
  },
  'running, then stopping short': {
    beats: [
      walk(
        [
          [21, 20],
          [22, 20],
        ],
        1536,
      ),
      walk(
        [
          [23, 21],
          [24, 22],
        ],
        1280,
      ),
      walk([[24, 23]], 1024),
      stand({ facingAngle: 0 }),
      stand(),
    ],
    covers: (seen) => seen.some(({ isRunning }) => isRunning),
  },
  'stepping away while attacking': {
    beats: [
      stand(attacking, swing),
      walk([[20, 19]], 1024, attacking),
      walk([[21, 19]], 1024, attacking),
      stand({ attackTarget: null }),
      stand(),
    ],
    // It keeps facing the target it steps away from, on a walk cycle.
    covers: (seen) =>
      seen.some(
        ({ position, facingAngle, locomotionState }) =>
          position[1] < 20 && position[1] > 19 && facingAngle === 1024 && locomotionState !== null,
      ),
  },
  'a clip that holds it in place, then catching up': {
    beats: [
      stand({}, cast),
      walk(
        [
          [20, 21],
          [20, 22],
        ],
        1024,
      ),
      walk(
        [
          [20, 23],
          [20, 24],
        ],
        1024,
      ),
      stand(),
      stand(),
    ],
    covers: (seen) => seen.filter(({ position, simIsMoving }) => simIsMoving && position[1] === 20).length > 10,
  },
  'a shove and a stumble': {
    beats: [
      beat((from) => stood(from, { position: [20, 17], forcedMove: { from: [20, 20], to: [20, 17] } }), {
        type: 'player_forced_move',
        from: [20, 20],
        to: [20, 17],
        sequenceId: SHOVE_SEQ,
      }),
      stand(),
      beat(
        (from) => stood(from, { position: [21, 17], forcedMove: { from: [20, 17], to: [21, 17], stumble: true } }),
        { type: 'player_forced_move', from: [20, 17], to: [21, 17], sequenceId: SHOVE_SEQ, stumble: true },
        { type: 'hit_applied', targetId: PARTNER, damage: 10, blocked: false },
      ),
      stand(),
    ],
    covers: (seen) => seen.some(({ position }) => position[1] > 17 && position[1] < 20),
  },
  'a teleport mid-walk': {
    beats: [walk([[20, 21]], 1024), stand({ position: [35, 35], facingAngle: 0 }), walk([[35, 34]], 0), stand()],
    covers: (seen) => seen.some(({ position }) => position[0] === 35),
  },
  'eating, flinching, a graphic and a gear swap between swings': {
    beats: [
      stand({ ...attacking, equipment: { weapon: 4151 } }, swing),
      stand({}, { type: 'item_consumed', track: 'food', itemId: 385 }),
      stand({}, { type: 'hit_applied', targetId: PARTNER, damage: 0, blocked: true }),
      stand({ equipment: { weapon: 12926 } }, { type: 'player_graphic_applied', spotAnimId: 700, sequenceId: 902 }),
      stand({}, { ...swing, weaponId: 12926, style: 'range' }),
      stand(),
    ],
    covers: () => true,
  },
};

describe('a live partner beside the user, doing the same', () => {
  it.each(Object.keys(fights))('is drawn the same on every frame: %s', (name) => {
    const { beats, covers } = fights[name];
    const seen = playAlike(script(beats));
    expect(covers(seen)).toBe(true);
  });

  it.each([0.5, 2, 5])('at %f times speed', (speed) => {
    playAlike(script(Object.values(fights).flatMap(({ beats }) => beats)), { speed });
  });

  it('through a pause part way into a step', () => {
    const frames = script(fights['running, then stopping short'].beats);
    const seen = playAlike(frames, { pauseAt: 1 });
    expect(seen.length).toBeGreaterThan(0);
  });

  it('through a restart, a dropped tick and a long gap', () => {
    const frames = script([
      ...fights['running, then stopping short'].beats,
      ...Array.from({ length: 12 }, () => stand()),
    ]);
    playAlike([frames[0], frames[1], frames[3], frames[0], frames[1], frames[2], frames[14]]);
  });

  it('seen placed on another tile without a tick', () => {
    const [frame] = script([]);
    const [moved] = script([], partnerState({ position: [40, 40], facingAngle: 512 }));
    playAlike([frame, moved]);
  });
});

describe('a partner in replay beside the user, doing the same', () => {
  const frames = script(Object.values(fights).flatMap(({ beats }) => beats));
  let seekRevision = 0;
  const show = (view: ReturnType<typeof player>, index: number, progress: number, paused = false) => {
    const frame = frames[index];
    const { user, partner } = view.draw(
      frame,
      { timelineKey: 'replay', tickProgress: progress, paused, replay: { frameIndex: index, seekRevision } },
      {
        events: [...frame.events],
        replayHistory: { frames, throughFrameIndex: index },
        timeline: { timelineKey: 'replay', paused, timeMs: (frame.state.currentTick + progress) * OSRS_TICK_MS },
      },
    );
    expect(partner, `frame ${index} + ${progress}`).toEqual(user);
  };

  it('is drawn the same played through and after seeks either way', () => {
    const view = player();
    for (let index = 0; index < frames.length; index++)
      for (const progress of [0, 0.1, 0.35, 0.8]) show(view, index, progress);
    for (const [index, progress] of [
      [20, 0.5],
      [3, 0.2],
      [12, 0],
      [4, 0.9],
      [5, 0.1],
      [30, 0.6],
    ]) {
      seekRevision++;
      show(view, index, progress, true);
    }
    view.scene.dispose();
  });

  it('carries on into live play from a takeover without a jump', () => {
    const view = player();
    // Mid-run: the takeover holds the end of one tick, and the next runs on from it.
    const history = { frames: frames.slice(0, 7), throughFrameIndex: 6 };
    expect(frames[7].state.playerMovementPath).toHaveLength(2);
    const restoredPresentation = { tick: 16, timeMs: 17 * OSRS_TICK_MS, history } as never;
    const both = (index: number, clock: Partial<PlayerMotionClock>, timeMs?: number) => {
      const { user, partner } = view.draw(frames[index], clock, {
        restoredPresentation,
        timeline: { timelineKey: 'live', paused: clock.paused ?? false, timeMs },
      });
      expect(partner).toEqual(user);
      return partner.visual?.position ?? [Number.NaN, Number.NaN];
    };
    const held = { paused: true, tickProgress: 1 };
    const shown = [
      both(6, { ...held, restored: { firstFrame: true, held: true } }, 17 * OSRS_TICK_MS),
      both(6, { ...held, restored: { firstFrame: false, held: true } }, 17 * OSRS_TICK_MS),
    ];
    expect(shown).toEqual([frames[6].state.playerPosition, frames[6].state.playerPosition]);
    for (let ms = 16; ms < OSRS_TICK_MS; ms += 16)
      shown.push(
        both(7, {
          tickProgress: ms / OSRS_TICK_MS,
          deltaMs: 16,
          restored: ms === 16 ? { firstFrame: false, held: false } : undefined,
        }),
      );
    for (const [index, [x, y]] of shown.slice(1).entries())
      expect(Math.max(Math.abs(x - shown[index][0]), Math.abs(y - shown[index][1]))).toBeLessThan(0.11);
    const [from, to] = [shown[1], shown[shown.length - 1]];
    expect(Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1])).toBeGreaterThan(1);
    view.scene.dispose();
  });
});

describe('a partner that leaves the fight', () => {
  it('comes back where it stands, not walking over from where it was', () => {
    const { scene, draw } = player();
    const [here] = script([]);
    const [there] = script([], partnerState({ position: [22, 20] }));
    const alone = { ...here, state: { ...here.state, partners: undefined }, events: [] };
    draw(here, { deltaMs: 16 });
    const place = () => scene['partners']['actors'].get(PARTNER)?.placed?.visual;
    scene['partners'].place({
      partners: alone.state.partners,
      userPosition: [30, 30],
      clock: undefined,
      tickProgress: 0,
      cycle: 300,
      animationSystem: null,
      groundZ: () => 0,
    });
    expect(place()).toBeUndefined();
    draw(there, { deltaMs: 16 });
    expect(place()).toMatchObject({ position: [22, 20], isVisuallyMoving: false });
  });
});
