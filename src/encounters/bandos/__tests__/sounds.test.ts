import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../../audio/AudioEngine';
import { bandosAudioRules } from '../../../audio/bandosAudioRules';
import { coreAudioRules } from '../../../audio/coreAudioRules';
import { EventAudioPlayer } from '../../../audio/EventAudioPlayer';
import { ENCOUNTER_FRAME_SOUND_IDS } from '../../../audio/frameSoundManifest';
import { PLAYER_ACTOR_ID } from '../../../core/combat/CombatSystem';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../core/constants';
import type { SergeantName } from '../../../npcs/bandos/constants';
import { sergeantProjectileDistance } from '../../../npcs/bandos/sergeants';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import type { Coordinate } from '../../../types/simulation';
import { GRAARDOR_ACTOR_ID, sergeantActorId } from '../BandosEncounter';
import { pray, startTraceRun, type TraceRun, walk } from '../trace';
import { CAPTURE_K12 } from './fixtures/bandosCaptureK12';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
  clearResolvedArenaConfigs();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, allowUnbounded);
});

const { sounds } = CAPTURE_K12;
/** Every id the capture ties to one of the four NPCs. The player's own sounds on the same ticks are left out. */
const ROOM_SOUND_IDS: ReadonlySet<number> = new Set(
  Object.values(sounds).flatMap((sound) => (typeof sound === 'object' && 'id' in sound ? [sound.id] : [])),
);
const MS_PER_CYCLE = 20;

/** What the last tick's events play through the live rules, as `[id, channel, delay in cycles]`. */
function heard(run: TraceRun, listener?: Coordinate): [number, string, number][] {
  const playSound = vi.fn();
  const player = new EventAudioPlayer({ play: playSound } as unknown as AudioEngine, bandosAudioRules, coreAudioRules);
  player.onEvents(run.engine.getLastTickEvents(), listener ?? run.world.getPlayer()!.position);
  return playSound.mock.calls
    .filter(([id]) => ROOM_SOUND_IDS.has(id))
    .map(([id, options]) => [id, options.channel, (options.delayMs ?? 0) / MS_PER_CYCLE]);
}

/** The room on T0 with only `who` in it, on `tile`, and the player standing on `playerTile`. */
function roomWith(
  who: 'graardor' | SergeantName,
  tile: Coordinate,
  playerTile: Coordinate,
  options: { readonly style?: 'melee' | 'slam'; readonly defence?: number } = {},
) {
  const run = startTraceRun({
    name: 'sounds',
    seed: 7,
    options: { sergeantSpawnOffsetTicks: 0, graardorStyles: options.style ? [options.style] : [] },
  });
  while (run.nextTick() <= 0) run.step();
  const id = who === 'graardor' ? GRAARDOR_ACTOR_ID : sergeantActorId(who);
  for (const npc of [...run.world.getNpcs()]) if (npc.id !== id) run.world.removeActor(npc.id);
  const npc = run.world.getNpc(id)!;
  npc.position = [...tile];
  npc.previousPosition = [...tile];
  const player = run.world.getPlayer()!;
  player.position = [...playerTile];
  const defence = options.defence ?? 0;
  Object.assign(player.equipmentStats, { defenceCrush: defence, defenceMagic: defence, defenceRanged: defence });
  const stay = walk(playerTile[0], playerTile[1]);
  const hit = (rolledDamage: number, style: 'range' | 'magic' | 'typeless' = 'range') =>
    enqueueEnginePendingHit(run.engine, {
      sourceId: PLAYER_ACTOR_ID,
      targetId: id,
      style,
      attackKind: style === 'range' ? 'range_arrow' : style === 'magic' ? 'magic_fire' : 'typeless',
      launchTick: run.world.tick - 1,
      impactTick: run.world.tick + 1,
      rolledDamage,
      accuracySucceeded: rolledDamage > 0,
    });
  return { run, npc, stay, hit };
}

const GRAARDOR_TILE: Coordinate = [53, 49];
const BESIDE_GRAARDOR: Coordinate = [53, 48];
const PLAYER_TILE: Coordinate = [51, 48];
const FAILS = 100_000;
const LANDS = -100_000;

describe('General Graardor sounds (capture K12)', () => {
  it('plays his punch as he swings', () => {
    const { run, stay } = roomWith('graardor', GRAARDOR_TILE, BESIDE_GRAARDOR, { style: 'melee' });
    expect(run.step([stay]).launches).toHaveLength(1);
    expect(heard(run)).toEqual([[sounds.graardorPunch.id, 'sfx', 0]]);
  });

  it('plays the failed sound as a failed slam arrives, and none for one that lands', () => {
    const slam = CAPTURE_K12.slam;
    const failed = roomWith('graardor', GRAARDOR_TILE, BESIDE_GRAARDOR, { style: 'slam', defence: FAILS });
    failed.run.step([failed.stay]);
    expect(heard(failed.run)).toEqual([[sounds.attackFail.id, 'area', slam.endCycles]]);

    const landed = roomWith('graardor', GRAARDOR_TILE, BESIDE_GRAARDOR, { style: 'slam', defence: LANDS });
    expect(landed.run.step([landed.stay]).launches).toHaveLength(1);
    expect(heard(landed.run)).toEqual([]);

    // A slam into Protect from Missiles is drawn as a failed one, however it rolls.
    const prayed = roomWith('graardor', GRAARDOR_TILE, BESIDE_GRAARDOR, { style: 'slam', defence: LANDS });
    prayed.npc.combat.nextActionTick = prayed.run.world.tick + 2;
    expect(prayed.run.step([pray('missiles'), prayed.stay]).launches).toEqual([]);
    expect(prayed.run.step([prayed.stay]).launches).toHaveLength(1);
    expect(heard(prayed.run)).toEqual([[sounds.attackFail.id, 'area', slam.endCycles]]);
  });
});

describe('the sergeants sounds (capture K12)', () => {
  it("plays Strongstack's swing, and Grimspike's throw at his tile", () => {
    const swing = roomWith('strongstack', [51, 49], PLAYER_TILE);
    expect(swing.run.step([swing.stay]).launches).toHaveLength(1);
    expect(heard(swing.run)).toEqual([[sounds.strongstackSwing.id, 'sfx', 0]]);

    const axe = roomWith('grimspike', [52, 50], PLAYER_TILE);
    expect(axe.run.step([axe.stay]).launches).toHaveLength(1);
    expect(heard(axe.run)).toEqual([[sounds.grimspikeThrow.id, 'area', 0]]);
    // An area sound: out of range from the far side of the room.
    expect(heard(axe.run, [52 + sounds.areaRange + 5, 50])).toEqual([]);
  });

  it("plays Steelwill's cast at his tile and its result at the player's, delayed to the spell's arrival", () => {
    const tile: Coordinate = [55, 47];
    const distance = sergeantProjectileDistance(tile, PLAYER_TILE) as 4;
    const arrival = CAPTURE_K12.spellEndCyclesByDistance[distance];
    for (const [defence, result] of [
      [LANDS, sounds.spellHit],
      [FAILS, sounds.attackFail],
    ] as const) {
      const { run, stay } = roomWith('steelwill', tile, PLAYER_TILE, { defence });
      expect(run.step([stay]).launches).toHaveLength(1);
      expect(heard(run)).toEqual([
        [sounds.steelwillCast.id, 'area', 0],
        [result.id, 'area', arrival],
      ]);
      // Sent once, with the cast: nothing more as it arrives.
      run.step([stay]);
      run.step([stay]);
      expect(heard(run)).toEqual([]);
    }
  });
});

describe.each([
  { who: 'graardor', hit: sounds.graardorHit.id, death: sounds.graardorDeath.id },
  { who: 'grimspike', hit: sounds.sergeantHit.id, death: sounds.sergeantDeath.id },
] as const)('hits on $who (capture K12)', ({ who, hit: hitId, death: deathId }) => {
  // He never gets to attack, so only the hits are heard.
  const quiet = () => {
    const room = roomWith(who, who === 'graardor' ? [53, 60] : [52, 60], BESIDE_GRAARDOR);
    room.npc.combat.nextActionTick = Number.MAX_SAFE_INTEGER;
    return room;
  };

  it('plays one hit sound on a tick with any hitsplat, zeros included', () => {
    for (const damages of [[5], [0], [5, 1], [0, 1]]) {
      const { run, stay, hit } = quiet();
      for (const damage of damages) hit(damage);
      run.step([stay]);
      expect(heard(run), String(damages)).toEqual([[hitId, 'sfx', 0]]);
      run.step([stay]);
      expect(heard(run)).toEqual([]);
      // And again on a later tick.
      hit(1);
      run.step([stay]);
      expect(heard(run)).toEqual([[hitId, 'sfx', 0]]);
    }
  });

  it('plays none for a poison or burn splat, or for a spell that splashes', () => {
    const status = quiet();
    status.hit(5, 'typeless');
    status.run.step([status.stay]);
    expect(heard(status.run)).toEqual([]);

    const splash = quiet();
    splash.hit(0, 'magic');
    splash.run.step([splash.stay]);
    expect(heard(splash.run).map(([id]) => id)).not.toContain(hitId);
  });

  it('plays his death once, as the death animation starts', () => {
    const { run, npc, stay, hit } = quiet();
    npc.vitals.hp = 1;
    hit(1);
    const played: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      run.step([stay]);
      for (const [id] of heard(run)) played.push([id, run.world.tick]);
    }
    expect(played).toEqual([
      [hitId, npc.death!.killTick],
      [deathId, npc.deathAnimationTick],
    ]);
  });
});

it('leaves the sounds of his own clips to the frame sounds', () => {
  // A rule for one of them would play it twice.
  for (const id of ENCOUNTER_FRAME_SOUND_IDS.bandos) expect(ROOM_SOUND_IDS).not.toContain(id);
});
