import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { FrameSoundTracker } from '../../audio/FrameSoundTracker';
import type { ReplayEffectSourceFrame } from '../../render/core/replayEffectContext';
import { PlayerGraphicController } from '../../render/effects/controllers/PlayerGraphicController';
import { describePlayerEffects } from '../../render/effects/playerEffectDescriptors';
import { SpotAnimRenderer } from '../../render/effects/SpotAnimRenderer';
import { ArchiveObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import type { SeqSoundEffect } from '../../rs/config/seqtype/SeqType';
import { ArchiveSeqTypeLoader } from '../../rs/config/seqtype/SeqTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../test/helpers/real-cache';
import { BOLT_EFFECT_CUES } from '../enchantedBolts';

/**
 * The pinned-cache facts behind the Armadyl and Zaryte crossbows and the Tonalztics of Ralos
 * (docs/research/armadyl-zaryte-crossbows-tonalztics.md): their weapon params against the OSRS Wiki
 * infoboxes, which glaive model each named projectile carries, and which of the wiki's sounds the
 * cache already plays as frame sounds.
 */
describe.skipIf(skipWithoutRealCache('pinned'))('ranged special weapons (pinned cache)', () => {
  let objs: ArchiveObjTypeLoader;
  let seqs: ArchiveSeqTypeLoader;
  let spotAnims: ArchiveSpotAnimTypeLoader;

  beforeAll(async () => {
    const { cache, info } = await openRealCache([2], 'pinned');
    const config = cache.getIndex(2);
    objs = new ArchiveObjTypeLoader(info, config.getArchive(10));
    seqs = new ArchiveSeqTypeLoader(info, config.getArchive(12));
    spotAnims = new ArchiveSpotAnimTypeLoader(info, config.getArchive(13));
  }, 120_000);

  // The `PARAM_*` ids of `src/types/equipmentStats.ts`: 4 ranged attack, 5-9 defences, 11 prayer,
  // 12 ranged strength (ammunition and thrown weapons), 13 attack range, 14 attack speed.
  it.each([
    // /w/Armadyl_crossbow: +100 ranged, +1 prayer, speed 6, range 8.
    { id: 11785, params: { 4: 100, 11: 1, 13: 8, 14: 6 } },
    // /w/Zaryte_crossbow: +110 ranged, +14/+14/+12/+15/+16 defence, +1 prayer, speed 6, range 8.
    { id: 26374, params: { 4: 110, 5: 14, 6: 14, 7: 12, 8: 15, 9: 16, 11: 1, 13: 8, 14: 6 } },
    // /w/Tonalztics_of_Ralos, charged: +115 ranged, +55 ranged strength, +2 prayer, speed 7, range 7.
    { id: 28922, params: { 4: 115, 11: 2, 12: 55, 13: 7, 14: 7 } },
  ])(
    'gives item $id the wiki infobox stats',
    ({ id, params }) => {
      const cached = objs.load(id).params;
      for (const [param, value] of Object.entries(params)) {
        expect(cached?.get(Number(param)), `${id} param ${param}`).toBe(value);
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'tells the charged glaive (`01`) from the uncharged (`02`) by the named player graphics they share a model with',
    () => {
      const model = (id: number) => spotAnims.load(id).modelId;
      // VFX_GLAIVE_CHARGED_SPECIAL and VFX_GLAIVE_CHARGED_REGULAR, then PROJANIM_GLAIVE_01_*.
      expect([2725, 2734, 2727, 2729].map(model)).toEqual(Array(4).fill(model(2725)));
      // VFX_GLAIVE_UNCHARGED_SPECIAL, then PROJANIM_GLAIVE_02_*.
      expect([2726, 2728, 2730].map(model)).toEqual(Array(3).fill(model(2726)));
      expect(model(2725)).not.toBe(model(2726));
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  // Observed in game (community encounter recordings), as range-6 area sounds on these very cycles:
  // 7940 at 3 on 3/3 charged throws, 7942 at 3 and 7943 at 12 on 49/49 charged Divisions.
  it(
    "plays the charged throw's 7940 and Division's sounds off the player graphics' sequences",
    () => {
      const frameSounds = (spotAnimId: number) => {
        const seq = seqs.load(spotAnims.load(spotAnimId).sequenceId);
        const startCycle = (frame: number) => seq.frameLengths.slice(0, frame).reduce((sum, length) => sum + length, 0);
        return [...(seq.frameSounds ?? new Map<number, SeqSoundEffect[]>())]
          .sort(([a], [b]) => a - b)
          .flatMap(([frame, sounds]) =>
            sounds.map(({ id, location, retain }) => ({ id, cycle: startCycle(frame), location, retain })),
          );
      };
      const area = { location: 6, retain: 5 };
      expect(frameSounds(2734)).toEqual([{ id: 7940, cycle: 3, ...area }]);
      expect(frameSounds(2725)).toEqual([
        { id: 7942, cycle: 3, ...area },
        { id: 7943, cycle: 12, ...area },
      ]);
      // The throw and special clips carry none, so no player clip doubles them.
      for (const seqId of [10914, 10923]) expect(seqs.load(seqId).frameSounds?.size ?? 0).toBe(0);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  // `BOLT_EFFECT_CUES` plays each effect's sound itself, so its graphic must not carry one too.
  it(
    'has every enchanted bolt effect graphic, none with a frame sound',
    () => {
      for (const [bolt, { spotAnimId }] of Object.entries(BOLT_EFFECT_CUES)) {
        const { modelId, sequenceId } = spotAnims.load(spotAnimId);
        expect(modelId, bolt).toBeGreaterThan(0);
        expect(sequenceId, bolt).toBeGreaterThan(0);
        expect(seqs.load(sequenceId).frameSounds?.size ?? 0, bolt).toBe(0);
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  // The whole path the app plays them by: the attack's player graphic, its sequence's frames, and
  // `FrameSoundTracker` against a listener on the player, cycle by cycle from the attack tick.
  it.each([
    { what: 'throw', special: false, spotAnimId: 2734, expected: [{ id: 7940, cycle: 3 }] },
    {
      what: 'Division',
      special: true,
      spotAnimId: 2725,
      expected: [
        { id: 7942, cycle: 3 },
        { id: 7943, cycle: 12 },
      ],
    },
  ])(
    'plays the charged $what frame sounds at full volume on their observed cycles',
    ({ special, spotAnimId, expected }) => {
      const tick = 10;
      const frame = {
        state: { playerPosition: [30, 30], primaryNpcPosition: [30, 34], primaryNpcSize: 1, npcs: [] },
        events: [
          {
            type: 'attack_started',
            eventId: 1,
            tick,
            sourceId: 'player',
            targetId: 'dummy',
            style: 'range',
            attackKind: 'range_arrow',
            weaponId: 28922,
            usingSpecialAttack: special,
          },
        ],
      } as unknown as ReplayEffectSourceFrame;
      const graphic = describePlayerEffects(frame).find((effect) => effect.kind === 'graphic');
      expect(graphic).toMatchObject({ spotAnimId, tick });
      if (graphic?.kind !== 'graphic') return;

      const seq = seqs.load(spotAnims.load(spotAnimId).sequenceId);
      const renderer = new SpotAnimRenderer();
      renderer['meshCache'].set(spotAnimId, {
        static: [],
        frames: seq.frameIds.map(() => []),
        frameLengths: seq.frameLengths,
        frameStep: -1,
        heightOffset: 0,
        seqType: seq,
      });
      const controller = new PlayerGraphicController();
      controller.consumeDescriptor(graphic);
      const play = vi.fn();
      const tracker = new FrameSoundTracker({ play } as unknown as AudioEngine);
      const played: { id: number; cycle: number }[] = [];
      // Sampled mid-cycle, as a render frame lands between client cycles, so a frame boundary on an
      // exact cycle is not lost to rounding; each sound is counted on the cycle it fell in.
      for (let step = tick * 30; step <= tick * 30 + 90; step++) {
        const cycle = step + 0.5;
        controller.update(renderer, {
          currentTick: Math.floor(cycle / 30),
          interpolatedTick: cycle / 30,
          playerVisualPosition: [30, 30],
          facingAngle: 0,
          playerModelLift: 0,
          spotAnimModelLoader: null,
        });
        renderer.tick(Math.floor(cycle / 30), cycle / 30);
        const before = play.mock.calls.length;
        // A drawn graphic reports its render center, the player's tile center, which is also the listener
        // (`SceneCompositor.getFrameSoundListenerPosition`); nothing draws here.
        const states = renderer
          .getFrameStates()
          .map((state) => ({ ...state, position: state.position ?? [30.5, 30.5] }));
        tracker.update(states, [30.5, 30.5]);
        for (const [id] of play.mock.calls.slice(before)) played.push({ id, cycle: step - tick * 30 });
      }

      expect(played).toEqual(expected);
      for (const [, options] of play.mock.calls) expect(options).toEqual({ channel: 'area', volume: 1 });
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
