import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncounterVisualEvent } from '../../core/events/encounterVisual';
import { OLM_CLAW_SPECIAL, OLM_CLAW_SPECIAL_EVENT, OLM_PHASE_ANIM_EVENT } from '../../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../../npcs/olm/constants';
import { AudioEngine } from '../AudioEngine';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { olmAudioRules } from '../olmAudioRules';

afterEach(() => vi.restoreAllMocks());

function createPlayer() {
  const engine = new AudioEngine();
  const playSpy = vi.spyOn(engine, 'play').mockImplementation(() => undefined);
  const player = new EventAudioPlayer(engine, olmAudioRules);
  return { player, playSpy };
}

describe('olmAudioRules', () => {
  it('plays area sounds for head projectiles and deduplicates multi-projectile launches', () => {
    const { player, playSpy } = createPlayer();

    // Magic auto (1339) -> 3749 delayed 12 cycles (240ms) at area range 13
    const magicEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 10,
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: OLM_SPOTANIMS.magicAuto,
          sourcePosition: [40.5, 44.5],
          target: { kind: 'tile', position: [35, 44] },
          startDelayCycles: 32,
          endDelayCycles: 66,
          slope: 5,
          startOffset: 0,
          startHeight: 340,
          endHeight: 160,
        },
      ],
    };
    player.onEvents([magicEvent], [35, 44]);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      3749,
      expect.objectContaining({ channel: 'area', delayMs: 240 }),
      'event:encounter_visual',
    );

    // Life Siphon emits 2 healSpit projectiles on one tick -> single deduplicated 1784 sound
    playSpy.mockClear();
    const siphonEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 2,
      tick: 14,
      animations: [],
      graphics: [],
      projectiles: [
        [30, 40],
        [31, 41],
      ].map((pos) => ({
        spotAnimId: OLM_SPOTANIMS.healSpit,
        sourcePosition: [40.5, 44.5],
        target: { kind: 'tile', position: pos as [number, number] },
        startDelayCycles: 32,
        endDelayCycles: 81,
        slope: 5,
        startOffset: 0,
        startHeight: 340,
        endHeight: 0,
      })),
    };
    player.onEvents([siphonEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id]) => id)).toEqual([1784]);
  });

  it('plays graphic shatter sounds for Crystal Burst and Falling Crystals', () => {
    const { player, playSpy } = createPlayer();
    const event: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 10,
      tick: 30,
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: OLM_SPOTANIMS.crystalBurstShatter,
          target: { kind: 'tile', position: [34, 44] },
          delayCycles: 0,
          height: 0,
        },
        {
          spotAnimId: OLM_SPOTANIMS.fallingCrystalShatter,
          target: { kind: 'tile', position: [35, 44] },
          delayCycles: 0,
          height: 0,
        },
      ],
    };
    player.onEvents([event], [34, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel])).toEqual([
      [3821, 'area'],
      [1021, 'area'],
    ]);
  });

  it('plays Left Claw special and phase rise/fall sounds', () => {
    const { player, playSpy } = createPlayer();

    player.onEvents(
      [
        {
          eventId: 20,
          tick: 40,
          type: OLM_CLAW_SPECIAL_EVENT,
          special: OLM_CLAW_SPECIAL.LIGHTNING,
          position: [38, 37],
        },
        { eventId: 21, tick: 41, type: OLM_PHASE_ANIM_EVENT, kind: 'fall', position: [38, 42] },
        { eventId: 22, tick: 76, type: OLM_PHASE_ANIM_EVENT, kind: 'rise', position: [23, 42] },
      ],
      [33, 44],
    );

    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel])).toEqual([
      [1551, 'area'],
      [3405, 'area'],
      [3405, 'area'],
      [1021, 'area'],
    ]);
  });
});
