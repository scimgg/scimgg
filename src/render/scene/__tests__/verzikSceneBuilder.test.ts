import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AudioEngine } from '../../../audio/AudioEngine';
import { EventAudioPlayer } from '../../../audio/EventAudioPlayer';
import { FrameSoundTracker } from '../../../audio/FrameSoundTracker';
import type { SoundPlayOptions } from '../../../audio/types';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  VERZIK_DEATH_FORM_NPC_ID,
  VERZIK_DEATH_FORM_SEQ_ID,
  VERZIK_DEATH_SOUND_ID,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_SEQS,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_PHASE_TWO_NPC_ID,
} from '../../../encounters/verzik/constants';
import { VERZIK_FALLING_PILLAR, VERZIK_THRONE_DEPARTURE } from '../../../encounters/verzik/phaseTwoOpening';
import { VERZIK_RENDER_CONFIG } from '../../../encounters/verzik/renderConfig';
import { VERZIK_START_KEY, VerzikEncounter } from '../../../encounters/verzik/VerzikEncounter';
import { eventAudioRulesFor } from '../../../hooks/useAudioManager';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { SeqSoundEffect, SeqType } from '../../../rs/config/seqtype/SeqType';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { Coordinate } from '../../../types/simulation';
import { AnimationSystem } from '../../backends/picogl/AnimationSystem';
import { CLIENT_CYCLES_PER_TICK } from '../../core/animation';
import { Projection3D } from '../../projections/Projection3D';
import type { SceneOptions } from '../types';
import { VerzikSceneCompositor } from '../verzikSceneBuilder';

const priorArena = getArenaConfig();
const priorFallback = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(priorArena, priorFallback));

describe('VerzikSceneCompositor stale cues', () => {
  it("drops the cues a practice jump replaced and keeps the new fight's", () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    const compositor = new VerzikSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    for (let tick = 1; tick <= 6; tick++) engine.advanceTick([32, 20]);
    expect(filterOf()).toBeUndefined();

    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
    engine.advanceTick([32, 20]);
    const afterJump = filterOf()!;
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.pool, 6)).toBe(false);
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.magic, 6)).toBe(false);
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.magic, 7)).toBe(true);
    // Not Verzik's: another source's graphic is left alone.
    expect(afterJump(1, 6)).toBe(true);
  });

  it('keeps dropping the replaced cues after the jumped-to fight is won', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    const compositor = new VerzikSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    for (let tick = 1; tick <= 6; tick++) engine.advanceTick([32, 20]);
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
    engine.advanceTick([32, 20]);
    engine.setBossHp(0);
    for (let tick = 8; tick <= 30 && engine.getState().encounterOutcome.phase !== 'victory'; tick++) {
      engine.advanceTick([32, 20]);
    }
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
    const afterKill = filterOf()!;
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.pool, 6)).toBe(false);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.magic, 6)).toBe(false);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.magic, 7)).toBe(true);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.tornadoImpact, 8)).toBe(true);
  });

  it('keeps every cue through a natural death', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    engine.advanceTick([32, 20]);
    engine.setBossHp(0);
    engine.advanceTick([32, 20]);
    expect(new VerzikSceneCompositor()['encounterEffectFilter'](engine.getState())).toBeUndefined();
  });
});

describe('Verzik head bars', () => {
  it('gives her Phase 2 and Phase 3 forms head bar type 20, as every capture does', () => {
    const headBarTypes = new Map(
      VERZIK_RENDER_CONFIG.preloadNpcTypes?.map(({ npcTypeId, headBarType }) => [npcTypeId, headBarType]),
    );
    expect(headBarTypes.get(VERZIK_PHASE_TWO_NPC_ID)).toBe(20);
    expect(headBarTypes.get(VERZIK_PHASE_THREE_NPC_ID)).toBe(20);
  });
});

describe('VerzikSceneCompositor frame audio', () => {
  /** A sequence with `sounds` on its frames, as the cache decodes one (without a cache to read it from). */
  function seq(id: number, frames: number, sounds: Record<number, number>, looping = false): SeqType {
    const type: SeqType = Object.assign(Object.create(SeqType.prototype), { id, frameStep: -1 });
    type.frameIds = Array.from({ length: frames }, (_, frame) => frame);
    type.frameLengths = type.frameIds.map(() => 2);
    if (looping) type.frameStep = 1;
    type.frameSounds = new Map(
      Object.entries(sounds).map(([frame, sound]) => [Number(frame), [new SeqSoundEffect(sound, 1, 15, 0)]]),
    );
    return type;
  }

  it("drops only the death bat's 3948 cry, keeping its flaps and every other sequence's sounds", () => {
    const played: number[] = [];
    const scene = new VerzikSceneCompositor();
    scene.setFrameSoundTracker(
      new FrameSoundTracker({ play: (id: number) => played.push(id) } as unknown as AudioEngine),
    );
    // Cache 2772: 8129 frame 1 is 3948, frame 7 is the first 4012; 8125 frame 11 is 3990.
    const bat = seq(VERZIK_DEATH_FORM_SEQ_ID, 117, { 1: 3948, 7: 4012 }, true);
    const range = seq(VERZIK_PHASE_THREE_SEQS.range, 23, { 11: 3990 });
    let frame = 0;
    scene['lastPlayerVisualCenter'] = [32, 20];
    scene['collectActorFrameStates'] = () => [
      { actorId: 'verzik-death-form', seqId: bat.id, currentFrame: frame, seqType: bat, position: [32, 24] },
      { actorId: 'other', seqId: range.id, currentFrame: Math.min(frame, 22), seqType: range, position: [32, 24] },
    ];
    for (; frame <= 12; frame++) scene['updateFrameAudio'](false);
    expect(played).toEqual([4012, 3990]);
    // The cache's sequence itself is left whole.
    expect(bat.frameSounds?.get(1)?.map(({ id }) => id)).toEqual([3948]);
  });
});

const SCENE_OPTIONS: SceneOptions = {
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
};

interface HeardSound {
  readonly id: number;
  /** The client cycle the sound is due: the drawn cycle for a frame sound, the event's tick plus its delay otherwise. */
  readonly cycle: number;
  readonly trigger: string;
}

// Cache 2772: 8125 frame 11 (46 cycles in) sounds 3990; 8129 frame 1 sounds 3948 and frames 7, 15, …, 110
// sound 4012; spotanim 1593 has no sequence.
describe.skipIf(skipWithoutRealCache('pinned'))('Verzik frame sounds on the pinned cache', () => {
  let pinned: Awaited<ReturnType<typeof openRealCache>>;
  beforeAll(async () => {
    pinned = await openRealCache([0, 1, 2, 7, 22], 'pinned');
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  /**
   * A fresh Phase 3 drawn at every client cycle through the real compositor, frame sound tracker and
   * Verzik's event audio rules, with the player standing at (32,20). `heard` is every sound either played.
   */
  async function phaseThree(random: number) {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const heard: HeardSound[] = [];
    let drawnCycle = 0;
    const frameAudio = {
      play: (id: number, _options: SoundPlayOptions, trigger: string) => heard.push({ id, cycle: drawnCycle, trigger }),
    } as unknown as AudioEngine;
    let eventTick = 0;
    const eventAudio = new EventAudioPlayer(
      {
        play: (id: number, options: SoundPlayOptions, trigger: string) =>
          heard.push({
            id,
            cycle: eventTick * CLIENT_CYCLES_PER_TICK + (options.delayMs ?? 0) / 20,
            trigger,
          }),
      } as unknown as AudioEngine,
      ...eventAudioRulesFor('verzik'),
    );
    const scene = new VerzikSceneCompositor();
    scene.setFrameSoundTracker(new FrameSoundTracker(frameAudio));
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => random,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const player: Coordinate = [32, 20];
    const draw = (interpolatedTick: number) => {
      drawnCycle = Math.round(interpolatedTick * CLIENT_CYCLES_PER_TICK);
      scene.build(
        {
          simulationState: engine.getState(),
          events: engine.getLastTickEvents(),
          options: SCENE_OPTIONS,
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
    };
    scene.setEncounterRenderConfig(VERZIK_RENDER_CONFIG);
    await scene.loadNpc(npcs, animation);
    draw(0);
    /** Advances one tick, plays its events and draws each of its client cycles. */
    const step = () => {
      engine.advanceTick(player);
      eventTick = engine.currentTick;
      eventAudio.onEvents(engine.getLastTickEvents(), player);
      for (let cycle = 0; cycle < CLIENT_CYCLES_PER_TICK; cycle++) {
        draw(engine.currentTick + cycle / CLIENT_CYCLES_PER_TICK);
      }
      return engine.getLastTickEvents();
    };
    /** Steps until Phase 3 starts the given basic, returning its windup tick. */
    const untilWindup = (clipId: string, limit = 40) => {
      for (let tick = 0; tick < limit; tick++) {
        const windup = step()
          .filter(isEncounterVisualEvent)
          .some((event) =>
            event.animations.some(
              (animation) => animation.actorId === VERZIK_PHASE_THREE_ID && animation.clipId === clipId,
            ),
          );
        if (windup) return engine.currentTick;
      }
      throw new Error(`No ${clipId} windup within ${limit} ticks`);
    };
    return { engine, scene, heard, step, untilWindup, dispose: () => scene.dispose() };
  }

  it(
    'sounds the ranged attack once, 46 cycles into 8125, with nothing for its projectile',
    async () => {
      const run = await phaseThree(0.9);
      try {
        const windup = run.untilWindup('range');
        const from = run.heard.length;
        for (let tick = 0; tick < 6; tick++) run.step();
        // Everything but the player's own hitsplat sound when the bolt lands: one 3990 on frame 11 of
        // 8125, and no launch, flight or landing sound (1593 has no sequence, and no rule answers it).
        expect(run.heard.slice(from).filter(({ trigger }) => trigger !== 'event:hitsplat_spawned')).toEqual([
          {
            id: 3990,
            cycle: windup * CLIENT_CYCLES_PER_TICK + 46,
            trigger: `frame:seq=${VERZIK_PHASE_THREE_SEQS.range},f=11`,
          },
        ]);
      } finally {
        run.dispose();
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it.each([
    [
      'a practice jump',
      (engine: SimulationEngine) =>
        engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' }),
    ],
    ['her death', (engine: SimulationEngine) => engine.setBossHp(0)],
  ])(
    'plays no stale ranged sound after %s cuts the windup before frame 11',
    async (_, cut) => {
      const run = await phaseThree(0.9);
      try {
        run.untilWindup('range');
        // Frame 11 is due 46 cycles in, during the next tick; the cut lands on that tick.
        cut(run.engine);
        const from = run.heard.length;
        for (let tick = 0; tick < 4; tick++) run.step();
        expect(run.heard.slice(from).filter(({ id }) => id === 3990)).toEqual([]);
      } finally {
        run.dispose();
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'plays the Phase 2 entry the same after GO whether or not a countdown held it',
    async () => {
      const { cache, info } = pinned;
      const configs = cache.getIndex(2);
      const models = new IndexModelLoader(cache.getIndex(7));
      const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
      const animation = new AnimationSystem();
      animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
      const scriptedSeqs = new Set<number>([VERZIK_THRONE_DEPARTURE.pose, VERZIK_FALLING_PILLAR.sequenceId]);

      /** The entry's scripted poses and frame sounds on every cycle of ticks 1–14, after `heldCycles` of hold. */
      const entry = async (heldCycles: number) => {
        let drawnCycle = 0;
        const flaps: string[] = [];
        const scene = new VerzikSceneCompositor();
        scene.setFrameSoundTracker(
          new FrameSoundTracker({
            play: (id: number, _options: SoundPlayOptions, trigger: string) =>
              flaps.push(`${drawnCycle}:${id}:${trigger}`),
          } as unknown as AudioEngine),
        );
        const engine = new SimulationEngine({ encounter: new VerzikEncounter(), enableIntro: false, combatSeed: 1 });
        const player = engine.getState().playerPosition;
        const draw = (interpolatedTick: number, held = false) =>
          scene.build(
            {
              simulationState: engine.getState(),
              events: engine.getLastTickEvents(),
              options: SCENE_OPTIONS,
              interaction: { hoveredTile: null, targetTile: null },
              interpolatedTick,
              frameDeltaMs: 20,
              speedMultiplier: 1,
              ...(held ? { fightStartCountdown: 'holding' as const } : {}),
            },
            new Projection3D({ width: 800, height: 600, dpr: 1 }),
            { width: 800, height: 600, dpr: 1 },
          );
        scene.setEncounterRenderConfig(VERZIK_RENDER_CONFIG);
        await scene.loadNpc(npcs, animation);
        try {
          for (let cycle = 0; cycle <= CLIENT_CYCLES_PER_TICK; cycle++) draw(cycle / CLIENT_CYCLES_PER_TICK);
          for (let cycle = 0; cycle < heldCycles; cycle++) draw(1, true);
          const poses: string[] = [];
          flaps.length = 0;
          for (let tick = 1; tick <= 14; tick++) {
            engine.advanceTick(player);
            for (let cycle = 0; cycle < CLIENT_CYCLES_PER_TICK; cycle++) {
              drawnCycle = tick * CLIENT_CYCLES_PER_TICK + cycle;
              draw(tick + cycle / CLIENT_CYCLES_PER_TICK);
              for (const state of scene['collectActorFrameStates']())
                if (scriptedSeqs.has(state.seqId)) poses.push(`${drawnCycle}:${state.actorId}:${state.currentFrame}`);
            }
          }
          return { poses, flaps };
        } finally {
          scene.dispose();
        }
      };

      const unheld = await entry(0);
      expect(unheld.poses.some((pose) => pose.includes(VERZIK_THRONE_DEPARTURE.id))).toBe(true);
      expect(unheld.poses.some((pose) => pose.includes('pillar'))).toBe(true);
      expect(unheld.flaps.some((flap) => flap.includes(':3961:'))).toBe(true);
      for (const heldTicks of [3, 5]) {
        const held = await entry(heldTicks * CLIENT_CYCLES_PER_TICK);
        expect(held.poses, `${heldTicks}-tick hold`).toEqual(unheld.poses);
        expect(held.flaps, `${heldTicks}-tick hold`).toEqual(unheld.flaps);
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'flaps the death bat and sounds the defeat, without the cache cry the recordings lack',
    async () => {
      const run = await phaseThree(0.4);
      try {
        run.step();
        run.engine.setBossHp(0);
        let bat = false;
        for (let tick = 0; tick < 20; tick++) {
          run.step();
          bat ||= run.engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === VERZIK_DEATH_FORM_NPC_ID);
        }
        expect(bat).toBe(true);
        const ids = run.heard.map(({ id }) => id);
        expect(ids).toContain(VERZIK_DEATH_SOUND_ID);
        expect(
          run.heard
            .filter(({ trigger }) => trigger.startsWith(`frame:seq=${VERZIK_DEATH_FORM_SEQ_ID},`))
            .map(({ id }) => id),
        ).toEqual(expect.arrayContaining([4012]));
        expect(ids).not.toContain(3948);
      } finally {
        run.dispose();
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
