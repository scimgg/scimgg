import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NpcActor } from '../../core/actors/NpcActor';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../core/events/encounterVisual';
import { TickEvents } from '../../core/events/TickEvents';
import type { GameEvent } from '../../core/events/types';
import type { NpcDefinitionContext } from '../../core/npcs';
import { ReplayRecorder } from '../../core/ReplayRecorder';
import type { WorldState } from '../../core/WorldState';
import {
  emitVolatilityExplosion,
  isVolatilityExplodedEvent,
  volatilityGibForNpcType,
} from '../../encounters/colosseum/modifiers/volatility';
import {
  clearWave,
  confirm,
  confirmAndStart,
  kill,
  type Run,
  runState,
  startRun,
  step,
  unrelatedPick,
  waveFighters,
} from '../../encounters/colosseum/waves/__tests__/waveRunHarness';
import { SOL_BEAM_PREPARED_EVENT } from '../../encounters/solHeredit/constants';
import {
  colossusEngine,
  colossusWorld,
  definitionContext,
  resetArena,
} from '../../npcs/colosseum/__tests__/colossusReachHarness';
import { COLOSSUS_FIRST_ATTACK_TICKS } from '../../npcs/colosseum/colossusReach';
import { COLOSSEUM_SPOTANIMS, SOL_SIZE } from '../../npcs/colosseum/constants';
import { JAGUAR_WARRIOR_NPC_ID, JAGUAR_WARRIOR_SIZE } from '../../npcs/colosseum/jaguarWarrior';
import { createJavelinColossus } from '../../npcs/colosseum/javelinColossus';
import { createManticore, MANTICORE_ORB_IMPACTS, manticoreDefinition } from '../../npcs/colosseum/manticore';
import {
  createSerpentShaman,
  serpentShamanDefinition,
  serpentShamanProjectileEndCycles,
} from '../../npcs/colosseum/serpentShaman';
import { createShockwaveColossus, SHOCKWAVE_PROJECTILE_TIMING } from '../../npcs/colosseum/shockwaveColossus';
import {
  COLOSSEUM_NPC_DEATH_EVENT,
  COLOSSEUM_NPC_HIT_EVENT,
  isColosseumNpcSoundEvent,
} from '../../npcs/colosseum/soundEvents';
import { createWarbander, WARBAND_SLOT_OFFSETS, warbanderDefinition } from '../../npcs/colosseum/warband';
import { enqueueEnginePendingHit } from '../../test/helpers/pendingHits';
import type { Coordinate } from '../../types/simulation';
import { AudioEngine } from '../AudioEngine';
import { coreAudioRules } from '../coreAudioRules';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { solHereditAudioRules } from '../solHereditAudioRules';
import { SOL_BEAM_WARNING_SOUND_TICKS, SOL_LIGHTNING_SOUND_TICKS } from './fixtures/solHereditAudioCapture';

afterEach(() => {
  vi.restoreAllMocks();
  resetArena();
});

describe('Sol sand audio capture conformance', () => {
  it.each([
    'colosseum-sol-heredit-packet-data.txt',
    'colosseum-sol-heredit-solar-flare-doom-volatility-packet-data.txt',
  ])('plays the captured lightning sounds at their printed delays in %s', (filename) => {
    const batches = SOL_LIGHTNING_SOUND_TICKS[filename] ?? [];
    expect(batches.length).toBeGreaterThanOrEqual(5);
    const audio = new AudioEngine();
    const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
    const player = new EventAudioPlayer(audio, solHereditAudioRules);

    for (const [eventId, { tick, sounds }] of batches.entries()) {
      played.mockClear();
      expect(sounds).toHaveLength(2);
      const event: EncounterVisualEvent = {
        type: 'encounter_visual',
        eventId,
        tick,
        animations: [],
        projectiles: [],
        graphics: [
          {
            spotAnimId: COLOSSEUM_SPOTANIMS.sunfireLightning,
            target: { kind: 'tile', position: [33, 35] },
            delayCycles: 30,
            height: 0,
          },
          {
            spotAnimId: COLOSSEUM_SPOTANIMS.sunfireLightning,
            target: { kind: 'tile', position: [34, 35] },
            delayCycles: 30,
            height: 0,
          },
        ],
      };

      player.onEvents([event], [33, 35]);

      expect(played.mock.calls.map(([id, options]) => [id, options?.delayMs])).toEqual(
        sounds.map(([id, delay]) => [id, delay * 20]),
      );
    }
  });
});

describe('Sol beam warning audio capture conformance', () => {
  it.each([
    'colosseum-sol-heredit-packet-data.txt',
    'colosseum-sol-heredit-solar-flare-doom-volatility-packet-data.txt',
  ])('plays every fired warning pair at its printed delays in %s', (filename) => {
    const preparations = SOL_BEAM_WARNING_SOUND_TICKS[filename] ?? [];
    const audio = new AudioEngine();
    const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
    const player = new EventAudioPlayer(audio, solHereditAudioRules);

    let fired = 0;
    for (const [eventId, { tick, fireTick, sounds }] of preparations.entries()) {
      // Terminal warnings precede a charge that Sol's death interrupts.
      if (fireTick === null || fireTick - tick > 7) continue;
      fired++;
      played.mockClear();
      player.onEvents([{ type: SOL_BEAM_PREPARED_EVENT, eventId, tick, fireInTicks: fireTick - tick }], [33, 35]);
      expect(played.mock.calls.map(([id, options]) => [id, options?.delayMs])).toEqual(
        sounds.map(([id, delay]) => [id, delay * 20]),
      );
    }
    expect(fired).toBe(6);
  });
});

it('preserves separate beam impact sounds even when their endpoints share a row', () => {
  const audio = new AudioEngine();
  const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
  const player = new EventAudioPlayer(audio, solHereditAudioRules);
  const event: EncounterVisualEvent = {
    type: 'encounter_visual',
    eventId: 1,
    tick: 10,
    animations: [],
    projectiles: [],
    graphics: [
      { spotAnimId: 2697, target: { kind: 'tile', position: [25, 32] }, delayCycles: 39, height: 128 },
      { spotAnimId: 2697, target: { kind: 'tile', position: [40, 32] }, delayCycles: 39, height: 128 },
      { spotAnimId: 2697, target: { kind: 'tile', position: [30, 32] }, delayCycles: 39, height: 128 },
    ],
  };

  player.onEvents([event], [33, 32]);

  expect(played.mock.calls.map(([id]) => id)).toEqual([8230, 8230, 8230]);
  // The capture's sound_area is emitted without delay, separately from delayed map_anim.
  expect(played.mock.calls.map(([, options]) => options?.delayMs)).toEqual([undefined, undefined, undefined]);
});

describe('wave colossi sounds', () => {
  const PLAYER_TILE: Coordinate = [22, 38];
  const COLOSSUS_TILE: Coordinate = [28, 41];

  /** What the rule plays for a colossus run through the engine: id, the client cycle it plays on, tile and range. */
  function heard(colossus: Parameters<typeof colossusEngine>[0], ticks: number) {
    const engine = colossusEngine(colossus, PLAYER_TILE, () => 0.5);
    const rule = solHereditAudioRules.encounter_visual;
    if (typeof rule.resolve !== 'function') throw new TypeError('expected a resolver');
    const sounds: { id: number; cycle: number; position?: unknown; range?: number }[] = [];
    const events: EncounterVisualEvent[] = [];
    while (engine.currentTick < ticks) {
      engine.advanceTick(PLAYER_TILE);
      for (const event of engine.getLastTickEvents().filter(isEncounterVisualEvent)) {
        events.push(event);
        const result = rule.resolve(event);
        if (result.kind !== 'play') continue;
        for (const sound of [result.sound].flat()) {
          if (typeof sound === 'number') throw new TypeError('expected timed sounds');
          sounds.push({
            id: sound.id,
            cycle: event.tick * 30 + (sound.delayCycles ?? 0),
            ...(sound.position ? { position: sound.position, range: sound.range } : {}),
          });
        }
      }
    }
    return { sounds, events };
  }

  it('plays each throw on its landing, the artillery warning on T+3 and its blast on the tile at T+6 (C:1560-1563)', () => {
    const javelin = createJavelinColossus({ id: 'javelin', position: COLOSSUS_TILE, spawnTick: 0 });
    const cast = COLOSSUS_FIRST_ATTACK_TICKS + 4 * 5;
    const { sounds, events } = heard(javelin, cast + 6);
    const blast = events
      .flatMap((event) => event.graphics)
      .find((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.javelinArtilleryBlast);
    if (blast?.target.kind !== 'tile') throw new Error('no artillery blast');
    expect(sounds).toEqual([
      // synth_sound 8348 delay=90 on each throw tick (C:1562): the javelin's `endtime`.
      ...[0, 1, 2, 3].map((index) => ({ id: 8348, cycle: (COLOSSUS_FIRST_ATTACK_TICKS + index * 5) * 30 + 90 })),
      // synth_sound 8356 with no delay on T+3, beside the shadow's map_anim (C:1560).
      { id: 8356, cycle: (cast + 3) * 30 },
      // The next throw, five ticks after the artillery.
      { id: 8348, cycle: (cast + 5) * 30 + 90 },
      // sound_area 8352 range=15 with no delay, on the blast's tick and tile (C:1563).
      { id: 8352, cycle: (cast + 6) * 30, position: blast.target.position, range: 15 },
    ]);
  });

  it("plays the Shockwave's sound as its projectile lands (C:2414)", () => {
    const shockwave = createShockwaveColossus({ id: 'shockwave', position: COLOSSUS_TILE, spawnTick: 0 });
    const { sounds, events } = heard(shockwave, COLOSSUS_FIRST_ATTACK_TICKS);
    const projectile = events.flatMap((event) => event.projectiles)[0];
    expect(projectile?.endDelayCycles).toBeGreaterThan(SHOCKWAVE_PROJECTILE_TIMING.delay);
    expect(sounds).toEqual([{ id: 5774, cycle: COLOSSUS_FIRST_ATTACK_TICKS * 30 + projectile!.endDelayCycles }]);
  });
});

/**
 * The captures send these attacks' sounds as bare `synth_sound`s, heard anywhere in the arena; their
 * clips' own frame sounds carry only 4-5 tiles. Each fighter is ticked through its definition with the
 * player far off, and the rule's sounds must be unpositioned and play at full volume.
 */
describe('wave fighters heard from across the arena', () => {
  type Tick = (context: NpcDefinitionContext) => unknown;

  /** Runs `tick` over `from..to`; returns what the rule plays (id, client cycle) and what `listener` hears. */
  function heardFrom(listener: Coordinate, world: WorldState, tick: Tick, from: number, to: number) {
    const rule = solHereditAudioRules.encounter_visual;
    if (typeof rule.resolve !== 'function') throw new TypeError('expected a resolver');
    const audio = new AudioEngine();
    const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
    const player = new EventAudioPlayer(audio, solHereditAudioRules);
    const sounds: { id: number; cycle: number; position?: unknown }[] = [];
    for (let t = from; t <= to; t++) {
      const context = definitionContext(world, t);
      context.tickEvents.setTick(t);
      tick(context);
      const events = context.tickEvents.flush().filter(isEncounterVisualEvent);
      for (const event of events) {
        const result = rule.resolve(event);
        if (result.kind !== 'play') continue;
        for (const sound of [result.sound].flat()) {
          if (typeof sound === 'number') throw new TypeError('expected timed sounds');
          sounds.push({
            id: sound.id,
            cycle: t * 30 + (sound.delayCycles ?? 0),
            ...(sound.position && { position: sound.position }),
          });
        }
      }
      player.onEvents(events, listener);
    }
    const heard = played.mock.calls.map(([id, options]) => ({
      id,
      volume: options?.volume,
      channel: options?.channel,
    }));
    return { sounds, heard };
  }

  it('plays the Manticore throw (8382) once per throw, on its tick, unpositioned (A:1178, 191/191)', () => {
    const playerTile: Coordinate = [11, 22];
    const { world } = colossusWorld(playerTile);
    const actor = createManticore({ id: 'm', position: [10, 10], spawnTick: 0, firstStyle: 'magic' });
    world.actors.set(actor.id, actor);
    const registration = manticoreDefinition.register(undefined);

    // Box distance 10, the farthest captured throw; frame sounds (range 5) would be silent here.
    const { sounds, heard } = heardFrom(playerTile, world, (context) => registration.tick(actor, context), 0, 25);

    // Throws on 13 and 23 (orbs on 13-15 and 23-25): the sound is on the throw tick only. The orbs that
    // land unprotected add their own impact sound (8370), checked below.
    expect(sounds.filter(({ id }) => id === 8382)).toEqual([
      { id: 8382, cycle: 13 * 30 },
      { id: 8382, cycle: 23 * 30 },
    ]);
    expect(heard.filter(({ id }) => id === 8382)).toEqual([
      { id: 8382, volume: 1, channel: 'sfx' },
      { id: 8382, volume: 1, channel: 'sfx' },
    ]);
  });

  it.each([
    { accurate: true, random: 0 },
    { accurate: false, random: 0.999999 },
  ])("plays the Water Surge's 8339 on its landing only when accurate (accurate: $accurate)", ({ accurate, random }) => {
    const playerTile: Coordinate = [10, 19];
    const { world } = colossusWorld(playerTile);
    const shaman = createSerpentShaman({ id: 'shaman', position: [10, 10], spawnTick: 0 });
    world.actors.set(shaman.id, shaman);
    const registration = serpentShamanDefinition.register(undefined);

    const { sounds, heard } = heardFrom(
      playerTile,
      world,
      (context) => registration.tick(shaman, { ...context, random: () => random }),
      0,
      3,
    );

    // C:1459: delay = the projectile's endtime (103 at distance 9), the impact graphic's own delay.
    const expected = accurate ? [{ id: 8339, cycle: 3 * 30 + serpentShamanProjectileEndCycles(9) }] : [];
    expect(sounds).toEqual(expected);
    expect(heard).toEqual(expected.map(({ id }) => ({ id, volume: 1, channel: 'sfx' })));
  });

  it("plays the seer's Fire Blast cast (7961) with its projectile, and nothing for the archer (C:1645)", () => {
    const { world } = colossusWorld([20, 20]);
    // The seer attacks from beside the player; this listener stands 25 tiles off.
    const listener: Coordinate = [20, 45];
    const registration = warbanderDefinition.register(undefined);
    const member = (role: 'seer' | 'archer') =>
      createWarbander({
        id: role,
        role,
        position: [20, 21],
        spawnTick: 10,
        slotOffset: WARBAND_SLOT_OFFSETS.berserker,
      });
    const seer = member('seer');
    const archer = member('archer');
    world.actors.set(seer.id, seer);

    const fromSeer = heardFrom(listener, world, (context) => registration.tick(seer, context), 10, 14);
    world.actors.delete(seer.id);
    world.actors.set(archer.id, archer);
    const fromArcher = heardFrom(listener, world, (context) => registration.tick(archer, context), 10, 15);

    expect(fromSeer.sounds).toEqual([{ id: 7961, cycle: 14 * 30 }]);
    expect(fromSeer.heard).toEqual([{ id: 7961, volume: 1, channel: 'sfx' }]);
    expect(fromArcher.sounds).toEqual([]);
  });
});

/** Every sound the Colosseum rules (then the core rules) play for `events`: id, options. */
function played(events: readonly GameEvent[], listener: Coordinate) {
  const audio = new AudioEngine();
  const spy = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
  new EventAudioPlayer(audio, solHereditAudioRules, coreAudioRules).onEvents([...events], listener);
  return spy.mock.calls.map(([id, options]) => ({ id, ...options }));
}

describe('wave enemy hit and death sounds through the wave run', () => {
  /** A player melee hit queued now to land on `npc`'s turn next tick; 0 is a missed roll, a block splat. */
  function queueHit(run: Run, npc: NpcActor, damage: number): void {
    const tick = run.engine.currentTick;
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: npc.id,
      style: 'melee',
      attackKind: 'melee_slash',
      launchTick: tick,
      impactTick: tick + 1,
      rolledDamage: damage,
      accuracySucceeded: damage > 0,
    });
  }
  const centre = (npc: NpcActor): Coordinate => [
    npc.position[0] + Math.floor(npc.size / 2),
    npc.position[1] + Math.floor(npc.size / 2),
  ];

  it("sounds a hit NPC once a tick when the tick's first splat on it deals damage, by species (A:874, A:869)", () => {
    const run = startRun(7);
    confirmAndStart(run);
    const fighter = (npcTypeId: number) => waveFighters(run).find((npc) => npc.npcTypeId === npcTypeId)!;
    const [javelin, manticore, shockwave, seer] = [12817, 12818, 12819, 12815].map(fighter);
    // Hits land in each NPC's turn, before it moves: the sound is on its start-of-tick footprint.
    const centres = new Map([javelin, manticore, shockwave, seer].map((npc) => [npc!.id, centre(npc!)]));
    queueHit(run, javelin!, 10);
    queueHit(run, javelin!, 0);
    queueHit(run, manticore!, 0);
    queueHit(run, manticore!, 10);
    queueHit(run, shockwave!, 10);
    queueHit(run, seer!, 5);

    const events = step(run);
    const hits = events.filter((event) => isColosseumNpcSoundEvent(event, COLOSSEUM_NPC_HIT_EVENT));

    // The manticore's tick opened on a 0, so it stays silent; the javelin's two splats share one sound.
    // Each NPC takes its hits in its own turn, so the events follow the NPCs' processing order.
    const byActor = (a: { actorId: string }, b: { actorId: string }) => a.actorId.localeCompare(b.actorId);
    expect(hits.map(({ actorId, npcTypeId, position }) => ({ actorId, npcTypeId, position })).sort(byActor)).toEqual(
      [javelin!, shockwave!, seer!]
        .map((npc) => ({ actorId: npc.id, npcTypeId: npc.npcTypeId, position: centres.get(npc.id) }))
        .sort(byActor),
    );
    // Heard from the javelin's centre: 8353 at full volume, the seer's 513 attenuated by its range 10, the
    // shockwave colossus (`sound_area -1` in the captures) silent.
    const sounds = played(hits, centres.get(javelin!.id)!);
    expect(sounds.map(({ id, channel }) => ({ id, channel })).sort((a, b) => a.id - b.id)).toEqual([
      { id: 513, channel: 'area' },
      { id: 8353, channel: 'area' },
    ]);
    expect(sounds.find(({ id }) => id === 8353)?.volume).toBe(1);
  });

  it('plays the Manticore death (599) on its death sequence tick, unpositioned (A:1218, 26/26)', () => {
    const run = startRun(7);
    confirmAndStart(run);
    const manticore = waveFighters(run).find((npc) => npc.npcTypeId === 12818)!;
    const javelin = waveFighters(run).find((npc) => npc.npcTypeId === 12817)!;
    kill(run, manticore);
    kill(run, javelin);
    const deaths: { tick: number; sounds: ReturnType<typeof played> }[] = [];
    for (let i = 0; i < 6; i++) {
      const events = step(run).filter((event) => isColosseumNpcSoundEvent(event, COLOSSEUM_NPC_DEATH_EVENT));
      if (events.length > 0) deaths.push({ tick: run.engine.currentTick, sounds: played(events, [0, 0]) });
    }

    // The javelin's death is its clip's frame sounds only: no server death sound, no event.
    expect(deaths).toEqual([{ tick: manticore.deathAnimationTick, sounds: [{ id: 599, volume: 1, channel: 'sfx' }] }]);
  });

  it.each([
    { tier: 1, sound: 7970 },
    { tier: 2, sound: 7992 },
    { tier: 3, sound: 7992 },
  ] as const)('plays Volatility $tier as $sound at the explosion centre, range 8 (A:2662, A:3575, A:4257)', ({
    tier,
    sound,
  }) => {
    const run = startRun(4, 7, {}, { volatility: tier });
    while (runState(run).offer === null) step(run);
    // Not Volatility, whose pick would raise the tier under test.
    confirmAndStart(run, unrelatedPick(run, ['volatility']));
    const victims = [12818, 12815].map((id) => waveFighters(run).find((npc) => npc.npcTypeId === id)!);
    for (const npc of victims) kill(run, npc);
    const events: GameEvent[] = [];
    for (let i = 0; i < 12; i++) events.push(...step(run));

    // One per explosion, the manticore's (3x3) and the seer's (1x1), each on its footprint's centre.
    const explosions = events.filter(isVolatilityExplodedEvent);
    expect(
      explosions.map(({ tier, position }) => ({ tier, position })).sort((a, b) => a.position[0] - b.position[0]),
    ).toEqual(victims.map((npc) => ({ tier, position: centre(npc) })).sort((a, b) => a.position[0] - b.position[0]));
    // Heard on its own centre at full volume, through every rule over every event of those ticks; the
    // explosion graphics themselves play nothing, so there is no second copy.
    const volatilitySounds = (heard: ReturnType<typeof played>) =>
      heard.filter(({ id }) => id === 7970 || id === 7992).map(({ id, volume, channel }) => ({ id, volume, channel }));
    for (const { position } of explosions) {
      expect(volatilitySounds(played(events, position)).filter(({ volume }) => volume === 1)).toEqual([
        { id: sound, volume: 1, channel: 'area' },
      ]);
      expect(volatilitySounds(played(events.filter(isEncounterVisualEvent), position))).toEqual([]);
    }
  });

  /** What one explosion emits, through `emitVolatilityExplosion`, and the sound the rules give it. */
  function explode(input: Parameters<typeof emitVolatilityExplosion>[1]) {
    const tickEvents = new TickEvents();
    tickEvents.setTick(10);
    emitVolatilityExplosion(tickEvents, input);
    const events = tickEvents.flush();
    const [explosion] = events.filter(isVolatilityExplodedEvent);
    return { explosion: explosion!, events, sounds: played(events, explosion!.position) };
  }

  it("plays a jaguar's tier I explosion as 7970, though its 2x2 footprint draws two tiles out from the centre", () => {
    const gib = volatilityGibForNpcType(JAGUAR_WARRIOR_NPC_ID)!;
    const { explosion, sounds } = explode({
      npcPosition: [30, 32],
      npcSize: JAGUAR_WARRIOR_SIZE,
      tier: 1,
      explosionSpotAnimId: gib.explosionSpotAnimId,
      isWalkable: () => true,
    });
    expect(explosion).toMatchObject({ tier: 1, position: [31, 33] });
    expect(sounds).toEqual([{ id: 7970, volume: 1, channel: 'area' }]);
  });

  it('plays a tier III explosion as 7992 even when its whole outer ring is unwalkable and undrawn', () => {
    const gib = volatilityGibForNpcType(12811)!;
    const centreTile: Coordinate = [20, 20];
    const { events, sounds } = explode({
      npcPosition: centreTile,
      npcSize: 1,
      tier: 3,
      explosionSpotAnimId: gib.explosionSpotAnimId,
      // Only the inner 3x3 is open: the drawn blast looks like tier I's.
      isWalkable: ([x, y]) => Math.max(Math.abs(x - centreTile[0]), Math.abs(y - centreTile[1])) <= 1,
    });
    const drawn = events.filter(isEncounterVisualEvent).flatMap((event) => event.graphics);
    expect(drawn.filter((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.fireblastImpact)).toHaveLength(9);
    expect(sounds).toEqual([{ id: 7992, volume: 1, channel: 'area' }]);
  });

  it.each([
    { tier: 1, sound: 7970 },
    { tier: 2, sound: 7992 },
  ] as const)("plays Sol's tier $tier Volatility explosion as $sound on his centre (M:7790, L:8521)", ({
    tier,
    sound,
  }) => {
    const { explosion, sounds } = explode({
      npcPosition: [20, 20],
      npcSize: SOL_SIZE,
      tier,
      explosionSpotAnimId: COLOSSEUM_SPOTANIMS.finalBossExplosion,
      isWalkable: () => true,
    });
    expect(explosion).toMatchObject({ tier, position: [22, 22] });
    expect(sounds).toEqual([{ id: sound, volume: 1, channel: 'area' }]);
  });
});

describe('modifier and player sounds keyed on their cues', () => {
  it('plays 8025 with each Doom splat on the player and leaves every other splat to the core rules (A:3259)', () => {
    const splat = (targetId: string, hitsplatType: string, amount: number) =>
      ({ type: 'hitsplat_spawned', eventId: 1, tick: 5, targetId, hitsplatType, amount }) as GameEvent;
    expect(played([splat('player', 'doom', 1)], [0, 0])).toEqual([{ id: 8025, volume: 1, channel: 'sfx' }]);
    // The core rule's player damage grunt (518-521 at the splat delay) and its silence for an NPC's Doom.
    expect(played([splat('player', 'damage', 10)], [0, 0]).map(({ id }) => [518, 519, 520, 521].includes(id))).toEqual([
      true,
    ]);
    expect(played([splat('colosseum_w7_manticore_1', 'doom', 1)], [0, 0])).toEqual([]);
  });

  it('plays the bee jar set once per throw batch at the arena centre, range 15 (B:2361, 5/5)', () => {
    const jar = (target: Coordinate) => ({
      spotAnimId: COLOSSEUM_SPOTANIMS.beeJarTravel,
      sourcePosition: [26, 35] as Coordinate,
      target: { kind: 'tile' as const, position: target },
      startDelayCycles: 0,
      endDelayCycles: 120,
      slope: 20,
      startOffset: 1,
      startHeight: 400,
      endHeight: 0,
    });
    const event: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 10,
      animations: [],
      graphics: [],
      // B:2630 threw two jars and sent one set.
      projectiles: [jar([26, 30]), jar([34, 38])],
    };
    const result = solHereditAudioRules.encounter_visual.resolve;
    if (typeof result !== 'function') throw new TypeError('expected a resolver');
    expect(result(event)).toMatchObject({
      sound: [
        { id: 8016, delayCycles: 0, position: [32, 32], range: 15, channel: 'area' },
        { id: 7974, delayCycles: 123, position: [32, 32], range: 15, channel: 'area' },
        { id: 7983, delayCycles: 143, position: [32, 32], range: 15, channel: 'area' },
      ],
    });
  });

  it('plays 8370 with an unprotected Manticore orb impact on the player (A:1703, C:2018, B:3179)', () => {
    const impact = (spotAnimId: number): EncounterVisualEvent => ({
      type: 'encounter_visual',
      eventId: 1,
      tick: 10,
      animations: [],
      projectiles: [],
      graphics: [{ spotAnimId, target: { kind: 'attached', actorId: 'player' }, delayCycles: 0, height: 100 }],
    });
    for (const spotAnimId of Object.values(MANTICORE_ORB_IMPACTS)) {
      expect(played([impact(spotAnimId)], [0, 0])).toEqual([{ id: 8370, volume: 1, channel: 'sfx' }]);
    }
  });
});

describe('the intermission Continue sound', () => {
  const CONFIRMED_SOUND = 8010;

  /** Plays every tick's events through the Colosseum rules; returns `[tick, delayMs, channel]` per 8010. */
  function listen(run: Run) {
    const audio = new AudioEngine();
    const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
    const player = new EventAudioPlayer(audio, solHereditAudioRules);
    const heard: [number, number | undefined, string | undefined][] = [];
    const advance = () => {
      played.mockClear();
      const events = step(run);
      player.onEvents([...events], run.engine.getState().playerPosition);
      for (const [id, options] of played.mock.calls) {
        if (id === CONFIRMED_SOUND) heard.push([run.engine.currentTick, options?.delayMs, options?.channel]);
      }
      return events;
    };
    return { heard, advance };
  }

  // synth_sound 8010, no delay, on Tk with Minimus's del (A:832, B:1857, C:1446, K:3987; 32/32).
  it('plays once, unattenuated and undelayed, on the tick the choice is accepted, never for a refused one', () => {
    const run = startRun(1);
    const { heard, advance } = listen(run);
    advance();
    const offer = runState(run).offer!;
    // Refused: a wave the offer is not for, then an option it does not hold.
    confirm(run, offer.options[0]!.id, offer.wave + 1);
    advance();
    run.engine.queueEncounterCommand({
      encounter: 'sol_heredit',
      type: 'confirm-modifier',
      wave: offer.wave,
      modifierId: (['mantimayhem', 'reentry', 'myopia'] as const).find(
        (id) => !offer.options.some((option) => option.id === id),
      )!,
    });
    advance();
    expect(heard).toEqual([]);

    confirm(run, offer.options[0]!.id);
    // A second Continue queued for the same choice is stale.
    confirm(run, offer.options.at(-1)!.id);
    advance();
    const tk = run.engine.currentTick;
    expect(runState(run).picks.at(-1)?.tick).toBe(tk);
    expect(heard).toEqual([[tk, undefined, 'sfx']]);

    // Nothing more through the wave, nor when the next intermission opens.
    clearWave(run);
    while (runState(run).offer === null) advance();
    for (let tick = 0; tick < 5; tick++) advance();
    expect(heard).toEqual([[tk, undefined, 'sfx']]);
  });

  it('replays from the recorded events: once, on the same tick, through a seek past it', () => {
    const run = startRun(1);
    const recorder = new ReplayRecorder();
    recorder.startRun(run.engine.getRunConfig());
    const position = run.engine.getState().playerPosition;
    recorder.recordFrame(0, position, run.engine.getState(), []);
    let tk = -1;
    while (run.engine.currentTick < 12) {
      if (runState(run).offer) confirm(run);
      run.engine.advanceTick(position);
      if (tk < 0 && runState(run).picks.length > 0) tk = run.engine.currentTick;
      recorder.recordFrame(run.engine.currentTick, position, run.engine.getState(), run.engine.getLastTickEvents());
    }
    const frames = recorder.exportData().frames;

    const audio = new AudioEngine();
    const played = vi.spyOn(audio, 'play').mockImplementation(() => undefined);
    const player = new EventAudioPlayer(audio, solHereditAudioRules);
    const heardAt: number[] = [];
    for (const frame of frames) {
      played.mockClear();
      player.updateReplayClock(frame.tick * 600);
      player.onEvents(frame.events, position);
      for (const [id] of played.mock.calls) if (id === CONFIRMED_SOUND) heardAt.push(frame.tick);
    }
    expect(tk).toBeGreaterThan(0);
    expect(heardAt).toEqual([tk]);
  });
});
