import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncounterVisualEvent } from '../../core/events/encounterVisual';
import type { GameEvent } from '../../core/events/types';
import {
  OLM_ACID_SPLASH_EVENT,
  OLM_AUTO_HEAL_END_EVENT,
  OLM_CLAW_SPECIAL,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_EXIT_CRYSTAL_EVENT,
  OLM_FIRE_DOUSED_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_MAGIC_SPLASH_EVENT,
  OLM_PHASE_ANIM_EVENT,
  OLM_PORTAL_WARP_EVENT,
  OLM_TARGETED_CRYSTALS_CAST_EVENT,
  OLM_TRANSITION_WAVE_EVENT,
} from '../../encounters/greatOlm/constants';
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

    // Ranged auto (1340) -> 1784 delayed 12 cycles (240ms).
    playSpy.mockClear();
    const rangedEvent: EncounterVisualEvent = {
      ...magicEvent,
      eventId: 3,
      projectiles: [{ ...magicEvent.projectiles[0], spotAnimId: OLM_SPOTANIMS.rangeAuto }],
    };
    player.onEvents([rangedEvent], [35, 44]);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      1784,
      expect.objectContaining({ channel: 'area', delayMs: 240 }),
      'event:encounter_visual',
    );

    // Prayer Spheres (1341/1343/1345) -> 1784 delayed 10 cycles (200ms).
    playSpy.mockClear();
    const sphereEvent: EncounterVisualEvent = {
      ...magicEvent,
      eventId: 4,
      projectiles: [{ ...magicEvent.projectiles[0], spotAnimId: OLM_SPOTANIMS.magicSphere }],
    };
    player.onEvents([sphereEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 200]]);

    // Life Siphon emits 2 healSpit projectiles on one tick -> single deduplicated 1784 sound (12 cycles, 240ms).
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
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 240]]);

    // Acid Spray emits its acidSpit projectiles on one tick -> single deduplicated 1784 sound (12 cycles, 240ms).
    playSpy.mockClear();
    const acidEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 5,
      tick: 16,
      animations: [],
      graphics: [],
      projectiles: [
        [30, 40],
        [31, 41],
        [32, 42],
      ].map((pos) => ({
        spotAnimId: OLM_SPOTANIMS.acidSpit,
        // From the east wall's middle mouth tile (38, 44), with the spray's `46 + 10 * d` flight.
        sourcePosition: [38.5, 44.5],
        target: { kind: 'tile', position: pos as [number, number] },
        startDelayCycles: 32,
        endDelayCycles: 46 + 10 * Math.max(Math.abs(pos[0] - 38), Math.abs(pos[1] - 44)),
        slope: 5,
        startOffset: 0,
        startHeight: 340,
        endHeight: 0,
      })),
    };
    player.onEvents([acidEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 240]]);

    // Flame Wall emits two lead fireWallTravel1 projectiles from the East middle mouth -> one 3750, 12
    // cycles late at range 13
    playSpy.mockClear();
    const flameEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 5,
      tick: 18,
      animations: [],
      graphics: [],
      projectiles: [43, 45].map((y) => ({
        spotAnimId: OLM_SPOTANIMS.fireWallTravel1,
        sourcePosition: [38.5, 44.5],
        target: { kind: 'tile', position: [28, y] },
        startDelayCycles: 32,
        endDelayCycles: 60,
        slope: 5,
        startOffset: 0,
        startHeight: 340,
        endHeight: 0,
      })),
    };
    player.onEvents([flameEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[3750, 'area', 240]]);
    // Range 13, by Manhattan distance with one tile forgiven: heard on [28, 47], not on [28, 48].
    playSpy.mockClear();
    player.onEvents([{ ...flameEvent, eventId: 55 }], [28, 47]);
    expect(playSpy.mock.calls.map(([id]) => id)).toEqual([3750]);
    playSpy.mockClear();
    player.onEvents([{ ...flameEvent, eventId: 56 }], [28, 48]);
    expect(playSpy).not.toHaveBeenCalled();

    // Deep Burn launch at the player, from the East middle mouth 3 tiles away -> 585 at once, on the area channel
    playSpy.mockClear();
    player.onEvents(
      [
        {
          type: 'encounter_visual',
          eventId: 6,
          tick: 22,
          animations: [],
          graphics: [],
          projectiles: [
            {
              spotAnimId: OLM_SPOTANIMS.burnProjectile,
              sourcePosition: [38.5, 44.5],
              target: { kind: 'actor', actorId: 'player', size: 1, position: [35, 44] },
              startDelayCycles: 32,
              endDelayCycles: 76,
              slope: 0,
              startOffset: 0,
              startHeight: 340,
              endHeight: 160,
            },
          ],
        } satisfies EncounterVisualEvent,
      ],
      [35, 44],
    );
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [585, 'area', undefined],
    ]);
  });

  it("hears Acid Spray's launch within 15 tiles and Acid Drip's within 13, both 12 cycles late", () => {
    const resolve = olmAudioRules.encounter_visual.resolve;
    if (typeof resolve !== 'function') throw new Error('expected a resolver');
    const spit = (target: EncounterVisualEvent['projectiles'][number]['target']): EncounterVisualEvent => ({
      type: 'encounter_visual',
      eventId: 1,
      tick: 1,
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: OLM_SPOTANIMS.acidSpit,
          sourcePosition: [38.5, 44.5],
          target,
          startDelayCycles: 32,
          endDelayCycles: 96,
          slope: 5,
          startOffset: 0,
          startHeight: 340,
          endHeight: 0,
        },
      ],
    });
    const sounds = (event: EncounterVisualEvent) => {
      const result = resolve(event);
      return result.kind === 'play' ? result.sound : null;
    };
    expect(sounds(spit({ kind: 'tile', position: [33, 44] }))).toEqual([
      { id: 1784, delayCycles: 12, position: [38, 44], range: 15, channel: 'area' },
    ]);
    expect(sounds(spit({ kind: 'actor', actorId: 'player', size: 1, position: [33, 44] }))).toEqual([
      { id: 1784, delayCycles: 12, position: [38, 44], range: 13, channel: 'area' },
    ]);
  });

  it("plays every head launch sound from the mouth tile, not the projectile's tile center", () => {
    const resolve = olmAudioRules.encounter_visual.resolve;
    if (typeof resolve !== 'function') throw new Error('expected a resolver');
    const launch = (spotAnimId: number): EncounterVisualEvent => ({
      type: 'encounter_visual',
      eventId: 1,
      tick: 1,
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId,
          sourcePosition: [38.5, 44.5],
          target: { kind: 'tile', position: [33, 44] },
          startDelayCycles: 32,
          endDelayCycles: 96,
          slope: 5,
          startOffset: 0,
          startHeight: 340,
          endHeight: 0,
        },
      ],
    });
    for (const spotAnimId of [
      OLM_SPOTANIMS.magicAuto,
      OLM_SPOTANIMS.rangeAuto,
      OLM_SPOTANIMS.magicSphere,
      OLM_SPOTANIMS.rangeSphere,
      OLM_SPOTANIMS.meleeSphere,
      OLM_SPOTANIMS.acidSpit,
      OLM_SPOTANIMS.healSpit,
      OLM_SPOTANIMS.burnProjectile,
      OLM_SPOTANIMS.fireWallTravel1,
      OLM_SPOTANIMS.crystalBombProjectile,
    ]) {
      const result = resolve(launch(spotAnimId));
      const [first] = result.kind === 'play' ? [result.sound].flat() : [];
      expect(typeof first === 'object' ? first.position : null, `spotanim ${spotAnimId}`).toEqual([38, 44]);
    }
  });

  it('plays the acid splash 3308 on each landed Acid Spray pool, heard within 3 tiles', () => {
    const { player, playSpy } = createPlayer();
    player.onEvents(
      [
        { eventId: 1, tick: 5, type: OLM_ACID_SPLASH_EVENT, position: [35, 44] },
        { eventId: 2, tick: 5, type: OLM_ACID_SPLASH_EVENT, position: [37, 44] },
      ],
      [33, 44],
    );
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [3308, 'area', undefined],
    ]);
  });

  it('plays Falling Crystal shatter, Deep Burn pulse, and Crystal Burst sounds', () => {
    const { player, playSpy } = createPlayer();
    const event: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 10,
      tick: 30,
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: OLM_SPOTANIMS.fallingCrystalShatter,
          target: { kind: 'tile', position: [35, 44] },
          delayCycles: 0,
          height: 0,
        },
        {
          spotAnimId: OLM_SPOTANIMS.targetedCrystalShatter,
          target: { kind: 'tile', position: [35, 44] },
          delayCycles: 0,
          height: 10,
        },
        {
          spotAnimId: OLM_SPOTANIMS.burnSpot,
          target: { kind: 'attached', actorId: 'player' },
          delayCycles: 0,
          height: 110,
        },
        {
          spotAnimId: OLM_SPOTANIMS.crystalBurstShatter,
          target: { kind: 'tile', position: [34, 44] },
          delayCycles: 0,
          height: 0,
        },
      ],
    };
    player.onEvents([event], [34, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [1021, 'area', undefined],
      [3821, 'area', undefined],
      [740, 'sfx', undefined],
      [3821, 'area', undefined],
    ]);
  });

  it("plays a simulated partner's splash, warp and douse from where they happen, and never its burn", () => {
    const { player, playSpy } = createPlayer();
    const partners = [{ id: 'partner:1', position: [35, 44] as [number, number] }];
    const heard = (event: Partial<GameEvent> & { type: string }, partner = true): (number | undefined)[] => {
      playSpy.mockClear();
      const owned = { eventId: 1, tick: 1, ...(partner ? { actorId: 'partner:1' } : {}), ...event } as GameEvent;
      player.onEvents([owned], [34, 44], partners);
      return playSpy.mock.calls.map(([id]) => id);
    };
    const position = [35, 44];
    expect(heard({ type: OLM_MAGIC_SPLASH_EVENT, position } as never)).toEqual([227]);
    expect(heard({ type: OLM_PORTAL_WARP_EVENT, position } as never)).toEqual([200]);
    expect(heard({ type: OLM_FIRE_DOUSED_EVENT, position, method: 'Water Strike' } as never)).toEqual([1876, 211, 212]);
    const burnOn = (actorId: string) => {
      const graphic = {
        spotAnimId: OLM_SPOTANIMS.burnSpot,
        target: { kind: 'attached', actorId },
        delayCycles: 0,
        height: 110,
      };
      return heard({ type: 'encounter_visual', animations: [], projectiles: [], graphics: [graphic] } as never, false);
    };
    expect(burnOn('player')).toEqual([740]);
    expect(burnOn('partner:1')).toEqual([]);
  });

  it("plays a Crystal Burst's 3821 with its shatter, heard within 2 tiles, and nothing at its eruption", () => {
    const rule = olmAudioRules.encounter_visual.resolve;
    if (typeof rule !== 'function') throw new Error('Expected a resolver for encounter_visual');
    // RSProx: 3821 undelayed with every 1338, on its tile, range 2 (291/291).
    expect(
      rule({
        type: 'encounter_visual',
        eventId: 12,
        tick: 31,
        animations: [],
        projectiles: [],
        graphics: [
          {
            spotAnimId: OLM_SPOTANIMS.crystalBurstShatter,
            target: { kind: 'tile', position: [34, 44] },
            delayCycles: 0,
            height: 0,
          },
        ],
      }),
    ).toEqual({ kind: 'play', sound: [{ id: 3821, position: [34, 44], range: 2, channel: 'area' }] });
    // A burst cleared between its eruption and its shatter (a phase jump, the head's death) is silent.
    const { player, playSpy } = createPlayer();
    player.onEvents([{ eventId: 11, tick: 30, type: OLM_CRYSTAL_BURST_EVENT, position: [34, 44] }], [34, 44]);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('plays Left Claw special, Auto-Heal end, phase rise/fall (no 1021), and Fire douse sounds', () => {
    const { player, playSpy } = createPlayer();

    player.onEvents(
      [
        {
          eventId: 20,
          tick: 40,
          type: OLM_CLAW_SPECIAL_EVENT,
          special: OLM_CLAW_SPECIAL.LIGHTNING,
          position: [38, 38],
        },
        { eventId: 21, tick: 41, type: OLM_PHASE_ANIM_EVENT, kind: 'fall', position: [38, 44] },
        { eventId: 22, tick: 76, type: OLM_PHASE_ANIM_EVENT, kind: 'rise', position: [25, 44] },
        { eventId: 23, tick: 92, type: OLM_AUTO_HEAL_END_EVENT, position: [38, 38] },
        { eventId: 24, tick: 95, type: OLM_FIRE_DOUSED_EVENT, position: [33, 45] },
      ],
      [33, 44],
    );

    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [1551, 'area', undefined],
      [3405, 'area', undefined],
      [3405, 'area', 300],
      [1551, 'area', undefined],
      [1876, 'area', 1200],
    ]);
  });

  it('plays lightning on each bolt tile, the portal warp, a landed Life Siphon, the exit crystal and a transition wave', () => {
    const { player, playSpy } = createPlayer();
    const lightning: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 30,
      tick: 50,
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: OLM_SPOTANIMS.lightning,
          target: { kind: 'tile', position: [33, 44] },
          delayCycles: 0,
          height: 0,
        },
        {
          spotAnimId: OLM_SPOTANIMS.lightning,
          target: { kind: 'tile', position: [34, 45] },
          delayCycles: 0,
          height: 0,
        },
      ],
    };
    player.onEvents(
      [
        lightning,
        { eventId: 31, tick: 51, type: OLM_PORTAL_WARP_EVENT, position: [33, 44] },
        { eventId: 32, tick: 52, type: OLM_LIFE_SIPHON_HIT_EVENT, position: [39, 42] },
        { eventId: 33, tick: 53, type: OLM_EXIT_CRYSTAL_EVENT, position: [32, 50] },
        { eventId: 34, tick: 54, type: OLM_TRANSITION_WAVE_EVENT, position: [33, 43] },
      ],
      [33, 44],
    );
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [3887, 'area', undefined],
      [3887, 'area', undefined],
      [200, 'area', undefined],
      [124, 'area', undefined],
      [1021, 'area', undefined],
      [3821, 'area', 100],
      [3834, 'area', undefined],
    ]);
  });

  it('places the Crystal phase sounds: bomb launch, landing and detonation, targeted crystal cast and shatter', () => {
    const resolve = (event: GameEvent) => {
      const rule = olmAudioRules[event.type].resolve;
      if (typeof rule !== 'function') throw new Error(`Expected a resolver for ${event.type}`);
      return rule(event);
    };
    const lob = {
      spotAnimId: OLM_SPOTANIMS.crystalBombProjectile,
      sourcePosition: [38.5, 44.5] as [number, number],
      target: { kind: 'tile' as const, position: [33, 41] as [number, number] },
      startDelayCycles: 32,
      endDelayCycles: 96,
      slope: 5,
      startOffset: 0,
      startHeight: 340,
      endHeight: 0,
    };
    const visual = (
      projectiles: EncounterVisualEvent['projectiles'],
      graphics: EncounterVisualEvent['graphics'],
    ): EncounterVisualEvent => ({
      type: 'encounter_visual',
      eventId: 60,
      tick: 60,
      animations: [],
      projectiles,
      graphics,
    });

    // RSProx: the head's 1784 once a cast, and each bomb's 3120 on its tile, timed to its own landing
    // (5 tiles from the mouth [38, 44]: 96 cycles; 8 tiles: 126).
    const farLob = {
      ...lob,
      target: { kind: 'tile' as const, position: [30, 47] as [number, number] },
      endDelayCycles: 126,
    };
    expect(resolve(visual([lob, farLob], []))).toMatchObject({
      sound: [
        { id: 1784, delayCycles: 12, position: [38, 44], range: 15, channel: 'area' },
        { id: 3120, delayCycles: 96, position: [33, 41], range: 10, channel: 'area' },
        { id: 3120, delayCycles: 126, position: [30, 47], range: 10, channel: 'area' },
      ],
    });
    // The same spotanim falling undelayed from the ceiling is an ambient crystal, which has none.
    expect(resolve(visual([{ ...lob, startDelayCycles: 0, startHeight: 1000, slope: 10 }], []))).toEqual({
      kind: 'silent',
    });
    expect(
      resolve(
        visual(
          [],
          [
            {
              spotAnimId: OLM_SPOTANIMS.crystalBombExplode,
              target: { kind: 'tile', position: [33, 41] },
              delayCycles: 0,
              height: 40,
            },
            {
              spotAnimId: OLM_SPOTANIMS.targetedCrystalShatter,
              target: { kind: 'tile', position: [35, 44] },
              delayCycles: 0,
              height: 10,
            },
          ],
        ),
      ),
    ).toMatchObject({
      sound: [
        { id: 1021, position: [33, 41], range: 10, channel: 'area' },
        { id: 3821, position: [35, 44], range: 3, channel: 'area' },
      ],
    });
    expect(
      resolve({ eventId: 61, tick: 61, type: OLM_TARGETED_CRYSTALS_CAST_EVENT, position: [38, 46] }),
    ).toMatchObject({ sound: { id: 324, delayCycles: 12, position: [38, 46], range: 15, channel: 'area' } });
    // The bomb's 1784 and the Targeted Falling Crystals' 324 play from the same mouth tile with the same
    // range, so a player at the edge of that range (14 tiles, counted from tile to tile) hears both alike.
    const { player, playSpy } = createPlayer();
    player.onEvents(
      [visual([lob], []), { eventId: 62, tick: 60, type: OLM_TARGETED_CRYSTALS_CAST_EVENT, position: [38, 44] }],
      [28, 39],
    );
    const volumes = new Map(playSpy.mock.calls.map(([id, opts]) => [id, opts?.volume]));
    expect(volumes.get(324)).toBeGreaterThan(0);
    expect(volumes.get(1784)).toBe(volumes.get(324));
  });
});
