import { describe, expect, it } from 'vitest';
import {
  ENCOUNTER_VISUAL_EVENT,
  type EncounterVisualBatch,
  type EncounterVisualEvent,
} from '../../core/events/encounterVisual';
import { SimulationEngine } from '../../core/SimulationEngine';
import { WardensEncounter } from '../../encounters/wardens/WardensEncounter';
import type { MechanicsConfig } from '../../types/simulation';
import { ENCOUNTER_FRAME_SOUND_IDS } from '../frameSoundManifest';
import { wardensAudioRules } from '../wardensAudioRules';

/** The sounds of one tick's cues: `[id, delay]`, in order. */
function soundsOf(events: readonly EncounterVisualBatch[]): [number, number][] {
  return events.flatMap((batch) => {
    const event = { type: ENCOUNTER_VISUAL_EVENT, eventId: 0, tick: 0, ...batch } as EncounterVisualEvent;
    const { resolve } = wardensAudioRules[ENCOUNTER_VISUAL_EVENT]!;
    if (typeof resolve !== 'function') throw new Error('expected a resolver');
    const result = resolve(event);
    if (result.kind !== 'play') return [];
    return [result.sound]
      .flat()
      .map((sound): [number, number] => (typeof sound === 'number' ? [sound, 0] : [sound.id, sound.delayCycles ?? 0]));
  });
}

function soundsByTick(mechanics: Partial<MechanicsConfig> = {}): [number, number][][] {
  const engine = new SimulationEngine({
    encounter: new WardensEncounter(9),
    combatSeed: 1,
    mechanics: { wardensStart: 'enrage', infiniteHealth: true, ...mechanics },
  });
  return Array.from({ length: 40 }, () => {
    engine.advanceTick(engine.getState().playerPosition);
    return soundsOf(engine.getLastTickEvents().filter((event) => event.type === ENCOUNTER_VISUAL_EVENT) as never);
  });
}

describe("the Wardens' sounds", () => {
  const byTick = soundsByTick();
  const heard = (id: number) => byTick.flatMap((sounds, index) => (sounds.some(([s]) => s === id) ? [index + 1] : []));

  it('play the heal once, each bolt tick once, and a falling row on its first tick only', () => {
    expect(heard(167)).toEqual([2]);
    // Bolts land three ticks after H + 5, 6 and 7; H is tick 2.
    expect(heard(6116).slice(0, 4)).toEqual([10, 11, 12, 16]);
    expect(byTick[9]!.filter(([id]) => id === 6116)).toHaveLength(1);
    expect(heard(6247)).toEqual([8, 26]);
    expect(byTick[7]).toEqual(
      expect.arrayContaining([
        [6153, 30],
        [6124, 60],
        [6219, 90],
      ]),
    );
  });

  it("time Zebak's burst and Ba-Ba's landing from their attacks", () => {
    const flat = byTick.flat();
    expect(flat).toContainEqual([5884, 210]);
    expect(flat).toContainEqual([6014, 150]);
    expect(flat.some(([id]) => id === 5823 || id === 5819)).toBe(true);
  });

  it.each([
    { level: '2', burst: 120, arrival: 210 },
    { level: '4', burst: 90, arrival: 150 },
  ])('keep to his shot at path level $level', ({ level, burst, arrival }) => {
    const zebak = new Set([5823, 5878, 5819, 5896, 5884]);
    const shots = (sounds: [number, number][][]) => sounds.map((tick) => tick.filter(([id]) => zebak.has(id)));
    const atLevel = shots(soundsByTick({ wardensZebakPathLevel: level }));
    // The same sounds on the same ticks as at level 0, both styles among them, with the delays of the shot's flight.
    expect(atLevel.map((tick) => tick.map(([id]) => id))).toEqual(shots(byTick).map((tick) => tick.map(([id]) => id)));
    const heardAt = new Map(atLevel.flat());
    expect(heardAt).toEqual(
      new Map([
        [5823, 0],
        [5878, burst],
        [5819, 0],
        [5896, burst],
        [5884, arrival],
      ]),
    );
  });

  it('never repeat a sound the clips already play', () => {
    const frame = new Set(ENCOUNTER_FRAME_SOUND_IDS.wardens);
    expect(wardensAudioRules[ENCOUNTER_VISUAL_EVENT]!.preloadIds!.filter((id) => frame.has(id))).toEqual([]);
  });
});
