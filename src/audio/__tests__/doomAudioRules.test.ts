import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncounterGraphicCue, EncounterVisualEvent, NpcProjectileCue } from '../../core/events/encounterVisual';
import type { GameEvent } from '../../core/events/types';
import {
  DOOM_ORB_EVENT,
  DOOM_ORB_IMPACT_EVENT,
  DOOM_SOUNDS,
  DOOM_SPOTANIMS,
  DOOM_STRUCK_EVENT,
} from '../../encounters/doom/constants';
import type { Coordinate } from '../../types/simulation';
import { AudioEngine } from '../AudioEngine';
import { coreAudioRules } from '../coreAudioRules';
import { doomAudioRules } from '../doomAudioRules';
import { EventAudioPlayer } from '../EventAudioPlayer';

afterEach(() => vi.restoreAllMocks());

function createPlayer() {
  const engine = new AudioEngine();
  const playSpy = vi.spyOn(engine, 'play').mockImplementation(() => undefined);
  const player = new EventAudioPlayer(engine, doomAudioRules, coreAudioRules);
  return { player, playSpy };
}

let eventId = 0;
function visual(graphics: EncounterGraphicCue[], projectiles: NpcProjectileCue[] = []): EncounterVisualEvent {
  eventId += 1;
  return { type: 'encounter_visual', eventId, tick: 5, animations: [], graphics, projectiles };
}
const onTile = (spotAnimId: number, position: Coordinate, delayCycles = 0): EncounterGraphicCue => ({
  spotAnimId,
  target: { kind: 'tile', position },
  delayCycles,
  height: 0,
});
const onPlayer = (spotAnimId: number): EncounterGraphicCue => ({
  spotAnimId,
  target: { kind: 'attached', actorId: 'player' },
  delayCycles: 0,
  height: 50,
});
const played = (spy: ReturnType<typeof createPlayer>['playSpy']) =>
  spy.mock.calls.map(([id, options]) => ({ id, ...options }));

describe('doomAudioRules (RSP)', () => {
  it('sounds his being struck from the event position, heard within nine tiles', () => {
    const { player, playSpy } = createPlayer();
    const struck = { type: DOOM_STRUCK_EVENT, eventId: 1, tick: 3, position: [20, 30] } as GameEvent;
    player.onEvents([struck], [20, 26]);
    expect(played(playSpy)).toEqual([expect.objectContaining({ id: DOOM_SOUNDS.struck.id, channel: 'area' })]);
    // Nine tiles off (tile to tile, as the game measures it): out of range.
    playSpy.mockClear();
    player.onEvents([struck], [20, 40]);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('sounds each debris impact on its tile with its graphic delay, and a split on its tile', () => {
    const { player, playSpy } = createPlayer();
    player.onEvents(
      [
        visual([
          onTile(DOOM_SPOTANIMS.rockImpact, [10, 10], 9),
          onTile(DOOM_SPOTANIMS.rockImpact, [11, 11], 12),
          onTile(DOOM_SPOTANIMS.rockSplitMagic, [12, 12]),
        ]),
      ],
      [10, 10],
    );
    expect(played(playSpy)).toEqual([
      expect.objectContaining({ id: DOOM_SOUNDS.debrisImpact.id, channel: 'area', delayMs: 180, volume: 1 }),
      // Range 1: the diagonal impact is two steps off, and so silent.
      expect.objectContaining({ id: DOOM_SOUNDS.rockSplit.id, channel: 'area', volume: 0.7 }),
    ]);
  });

  it('sounds one blast from the larva tile, a giant included', () => {
    const { player, playSpy } = createPlayer();
    const square = (x: number, y: number, size: number) =>
      Array.from({ length: size * size }, (_, index) =>
        onTile(DOOM_SPOTANIMS.burrowedExplosionAoe, [x + (index % size), y + Math.floor(index / size)]),
      );
    player.onEvents([visual(square(8, 8, 3))], [9, 9]);
    player.onEvents([visual(square(20, 20, 4))], [21, 21]);
    const sounds = played(playSpy);
    expect(sounds.map((sound) => sound.id)).toEqual([DOOM_SOUNDS.larvaBlast.id, DOOM_SOUNDS.larvaBlast.id]);
    // Full volume only on the larva's own tile (one in from the corner): the falloff measures from there.
    for (const sound of sounds) expect(sound.volume).toBe(1);
  });

  it("sounds the beam's firing and its striking to the player alone, and a larva's leak", () => {
    const { player, playSpy } = createPlayer();
    const beamHead: NpcProjectileCue = {
      spotAnimId: DOOM_SPOTANIMS.beamHead,
      sourcePosition: [30.5, 30.5],
      target: { kind: 'tile', position: [30, 20] },
      startDelayCycles: 0,
      endDelayCycles: 25,
      slope: 0,
      startOffset: 0,
      startHeight: 100,
      endHeight: 100,
    };
    player.onEvents([visual([], [beamHead, { ...beamHead, spotAnimId: DOOM_SPOTANIMS.beamMiddle }])], [0, 0]);
    player.onEvents([visual([onPlayer(DOOM_SPOTANIMS.beamImpact)])], [0, 0]);
    player.onEvents([visual([onPlayer(DOOM_SPOTANIMS.larvaPlayerImpact)])], [0, 0]);
    expect(played(playSpy)).toEqual([
      expect.objectContaining({ id: DOOM_SOUNDS.beamFire, channel: 'sfx', volume: 1 }),
      expect.objectContaining({ id: DOOM_SOUNDS.beamImpact, channel: 'sfx', volume: 1 }),
      expect.objectContaining({ id: DOOM_SOUNDS.larvaLeak, channel: 'sfx', volume: 1 }),
    ]);
  });

  it('sounds the burrow rumble once for each batch of four falling rocks, its parts 45 and 160 cycles apart', () => {
    const { player, playSpy } = createPlayer();
    const rocks = Array.from({ length: 15 }, (_, index) => onTile(DOOM_SPOTANIMS.fallingRock, [index, 3], 20));
    player.onEvents([visual(rocks)], [0, 0]);
    const sounds = played(playSpy);
    expect(sounds.filter((sound) => sound.id === 10303)).toHaveLength(4);
    expect(sounds.filter((sound) => sound.id === 10301 && sound.delayMs === 900)).toHaveLength(4);
    expect(sounds.filter((sound) => sound.id === 10372 && sound.delayMs === 3200)).toHaveLength(4);
    expect(sounds.every((sound) => sound.channel === 'sfx')).toBe(true);
  });

  it('sounds each of his orbs by its style to the player alone, as the orb starts to fly', () => {
    const { player, playSpy } = createPlayer();
    const orb = (style: string, delayCycles: number) =>
      ({ type: DOOM_ORB_EVENT, eventId: ++eventId, tick: 7, style, delayCycles }) as GameEvent;
    // A standard attack's orb starts 55 cycles on; a burrowed shot's at once. Heard wherever the player stands.
    player.onEvents([orb('range', 55), orb('magic', 55), orb('melee', 0)], [0, 0]);
    expect(played(playSpy)).toEqual([
      expect.objectContaining({ id: 10341, channel: 'sfx', volume: 1, delayMs: 1100 }),
      expect.objectContaining({ id: 10375, channel: 'sfx', volume: 1, delayMs: 1100 }),
      expect.objectContaining({ id: 10367, channel: 'sfx', volume: 1 }),
    ]);
    expect(played(playSpy)[2]).not.toHaveProperty('delayMs');
    expect(DOOM_SOUNDS.orb).toEqual({ range: 10341, magic: 10375, melee: 10367 });
    // Anything else under the event's name is ignored.
    playSpy.mockClear();
    player.onEvents([orb('typeless', 0)], [0, 0]);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("sounds an orb's impact by its style to the player alone, on the tick it lands", () => {
    const { player, playSpy } = createPlayer();
    const impact = (style: string) =>
      ({ type: DOOM_ORB_IMPACT_EVENT, eventId: ++eventId, tick: 12, style }) as GameEvent;
    // RSP: the Leviathan's orb impacts, with no delay. Heard wherever the player stands.
    player.onEvents([impact('range'), impact('magic'), impact('melee')], [0, 0]);
    expect(played(playSpy)).toEqual([
      expect.objectContaining({ id: 7026, channel: 'sfx', volume: 1 }),
      expect.objectContaining({ id: 7023, channel: 'sfx', volume: 1 }),
      expect.objectContaining({ id: 7025, channel: 'sfx', volume: 1 }),
    ]);
    for (const sound of played(playSpy)) expect(sound).not.toHaveProperty('delayMs');
    expect(DOOM_SOUNDS.orbImpact).toEqual({ range: 7026, magic: 7023, melee: 7025 });
    playSpy.mockClear();
    player.onEvents([impact('typeless')], [0, 0]);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('stays silent for the graphics the server sends no sound with', () => {
    const { player, playSpy } = createPlayer();
    player.onEvents(
      [visual([onTile(DOOM_SPOTANIMS.debrisShadow, [1, 1]), onTile(DOOM_SPOTANIMS.areaSlam, [2, 2], 3)])],
      [1, 1],
    );
    expect(playSpy).not.toHaveBeenCalled();
  });
});
