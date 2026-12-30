import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../../audio/AudioEngine';
import { EventAudioPlayer } from '../../../audio/EventAudioPlayer';
import { vardorvisAudioRules } from '../../../audio/vardorvisAudioRules';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { HEAD_FLIGHT_TICKS, HEAD_SPOTANIMS } from '../../../npcs/vardorvis/head';
import { getVardorvisState, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import { createEmptyInventory } from '../../../types/inventory';
import type { Coordinate } from '../../../types/simulation';
import { VARDORVIS_AUDIO_EVENT } from '../../../types/vardorvis';
import { BESIDE_BOSS_TILE } from '../arena';
import { VARDORVIS_NPC_IDS } from '../constants';
import type { VardorvisState } from '../snapshot';
import { DASH_CLIP, SPIKE_SPOTANIMS } from '../spikes';
import { STRANGLE_CLIPS, STRANGLE_INTERFACE_ID, STRANGLE_MESSAGES } from '../strangle';
import { TENDRIL_WALL_FALL_AFTER_KILL_TICKS } from '../tendrilWall';
import { AXE_DAMAGE_SOURCE, VardorvisEncounter } from '../VardorvisEncounter';
import {
  VARDORVIS_AXE_WAVES,
  VARDORVIS_HEADS,
  VARDORVIS_PLAYER_HITS,
  VARDORVIS_SPIKES,
  VARDORVIS_STRANGLES,
  VARDORVIS_TENDRIL_WALL,
} from './fixtures/vardorvisCapture';
import {
  VARDORVIS_BOSS_HIT_SOUND_MIXED_TICKS,
  VARDORVIS_SERVER_SOUNDS,
  VARDORVIS_WALL_SOUNDS_K,
  type VardorvisServerSoundId,
} from './fixtures/vardorvisSoundCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const ATTEMPTS = ['A1', 'A2'] as const;
// The last in-arena tick of each attempt (vardorvisCapture.ts header): later sounds came after the teleport out.
const LAST_IN_ARENA = { A1: 210, A2: 283 } as const;
const recorded = (attempt: 'A1' | 'A2', id: VardorvisServerSoundId) =>
  VARDORVIS_SERVER_SOUNDS[attempt][id].filter((tick) => tick <= LAST_IN_ARENA[attempt]);
const unique = (ticks: readonly number[]) => [...new Set(ticks)].sort((a, b) => a - b);
const sorted = (ticks: readonly number[]) => [...ticks].sort((a, b) => a - b);

describe('Vardorvis sounds: recorded facts', () => {
  it('plays 7078 on every tendril spawn tick, once a wave', () => {
    for (const attempt of ATTEMPTS) {
      expect(recorded(attempt, 7078)).toEqual(VARDORVIS_AXE_WAVES[attempt].map(({ tendrilTick }) => tendrilTick));
    }
  });

  it('plays 7083 on every axe hit, and 7081 beside it only on a travelling axe hit, which starts the bleed', () => {
    for (const attempt of ATTEMPTS) {
      const hits = VARDORVIS_PLAYER_HITS[attempt];
      const axe = hits.filter(({ cause }) => cause === 'axe').map(({ tick }) => tick);
      const spawn = hits.filter(({ cause }) => cause === 'axe-spawn').map(({ tick }) => tick);
      expect(recorded(attempt, 7081)).toEqual(axe);
      // A2 282: a contact on the teleport tick, whose hitsplat the recorder never saw.
      expect(recorded(attempt, 7083)).toEqual(sorted([...axe, ...spawn, ...(attempt === 'A2' ? [282] : [])]));
    }
  });

  it('plays 277 on a magic head launch and 3539 on a ranged one, and 4015 on every head impact 3 ticks later, blocked or not', () => {
    for (const attempt of ATTEMPTS) {
      const heads = VARDORVIS_HEADS[attempt];
      const magic = heads.filter(({ projectile }) => projectile === HEAD_SPOTANIMS.magic.projectile);
      const ranged = heads.filter(({ projectile }) => projectile === HEAD_SPOTANIMS.ranged.projectile);
      expect(recorded(attempt, 277)).toEqual(magic.map(({ spawnTick }) => spawnTick));
      expect(recorded(attempt, 3539)).toEqual(ranged.map(({ spawnTick }) => spawnTick));
      // A1's last head (210) would have hit after the teleport.
      const impacts = heads.map(({ spawnTick }) => spawnTick + 3).filter((tick) => tick <= LAST_IN_ARENA[attempt]);
      expect(recorded(attempt, 4015)).toEqual(sorted(impacts));
    }
    // The two unblocked heads (the "can't use protection prayers" ticks) played the same 4015 and nothing else of their own.
    expect(VARDORVIS_SERVER_SOUNDS.A1[4015]).toContain(115);
    expect(VARDORVIS_SERVER_SOUNDS.A2[4015]).toContain(246);
  });

  it('plays 7154 with a dash that leaps across the player, never with a dash in place, and 7109 and 7145 once on each tick spikes land', () => {
    for (const attempt of ATTEMPTS) {
      const batches = VARDORVIS_SPIKES[attempt];
      // A dash in place cracks one tile under himself at once.
      const inPlace = ({ tiles }: (typeof batches)[number]) => tiles.length === 1 && tiles[0][2] === 0;
      expect(recorded(attempt, 7154)).toEqual(batches.filter((batch) => !inPlace(batch)).map(({ tick }) => tick));
      const landings = unique(batches.map(({ tick }) => tick + 3)).filter((tick) => tick <= LAST_IN_ARENA[attempt]);
      expect(recorded(attempt, 7109)).toEqual(landings);
      expect(recorded(attempt, 7145)).toEqual(landings);
    }
  });

  it('plays 565 on the entangle, 7099 on the open, 7104 for each spore destroyed, and 2414 or 7086 as it resolves', () => {
    for (const attempt of ATTEMPTS) {
      const strangles = VARDORVIS_STRANGLES[attempt];
      expect(recorded(attempt, 565)).toEqual(strangles.map(({ animTick }) => animTick));
      expect(recorded(attempt, 7099)).toEqual(strangles.map(({ open }) => open));
      // Each resolved on the tick before the close; A1's second is the failure.
      const failed = (strangle: (typeof strangles)[number]) => attempt === 'A1' && strangle.animTick === 155;
      expect(recorded(attempt, 2414)).toEqual(strangles.filter((s) => !failed(s)).map(({ close }) => close - 1));
      expect(recorded(attempt, 7086)).toEqual(strangles.filter(failed).map(({ close }) => close - 1));
      for (const strangle of strangles) {
        const plays = recorded(attempt, 7104).filter((tick) => tick > strangle.open && tick <= strangle.close);
        expect(plays.length).toBe(strangle.spores);
      }
    }
  });

  it('plays 7088 and 3906 as the wall rises on his first hit, and 7155 as it goes at kill + 5', () => {
    for (const attempt of ATTEMPTS) {
      expect(recorded(attempt, 7088)).toEqual([VARDORVIS_TENDRIL_WALL.firstHit[attempt]]);
      expect(recorded(attempt, 3906)).toEqual([VARDORVIS_TENDRIL_WALL.firstHit[attempt]]);
    }
    expect(VARDORVIS_WALL_SOUNDS_K.firstHit).toBe(VARDORVIS_TENDRIL_WALL.firstHit.K);
    expect(VARDORVIS_WALL_SOUNDS_K.kill).toBe(VARDORVIS_TENDRIL_WALL.kill.K);
    expect(VARDORVIS_WALL_SOUNDS_K.fall.tick - VARDORVIS_WALL_SOUNDS_K.kill).toBe(TENDRIL_WALL_FALL_AFTER_KILL_TICKS);
  });

  it('plays 7139 once on a tick whose first splat on him is damage, and not at all when it is a zero', () => {
    for (const attempt of ATTEMPTS) {
      for (const { tick, splats, plays } of VARDORVIS_BOSS_HIT_SOUND_MIXED_TICKS[attempt]) {
        expect(plays, `${attempt} ${tick}`).toBe(splats[0] > 0 ? 1 : 0);
        expect(VARDORVIS_SERVER_SOUNDS[attempt][7139].includes(tick), `${attempt} ${tick}`).toBe(plays === 1);
      }
    }
  });
});

// --- The encounter ---

const ANGLERFISH = 13441;

function createRun(seed: number): SimulationEngine {
  const inventory = createEmptyInventory();
  for (let slot = 0; slot < 4; slot++) inventory[slot] = { id: ANGLERFISH };
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
    initialInventory: inventory,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function strangleOf(engine: SimulationEngine): VardorvisState['strangle'] {
  const snapshot = engine.getEncounterSnapshot();
  if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
  return snapshot.state.strangle;
}

interface Heard {
  /** Every sound the rules played, with its tick. */
  sounds: { tick: number; id: number }[];
  wallRise: number | null;
  tendrils: number[];
  axeHits: number[];
  bleedStarts: number[];
  magicHeads: number[];
  rangedHeads: number[];
  leaps: number[];
  landings: number[];
  firstSplats: { tick: number; damage: boolean }[];
  starts: number[];
  opens: number[];
  destroyed: number[];
  escapes: number[];
  fails: number[];
  /** Each positioned cue with the tile its cause names: his south-west tile as the tick starts, the player's tile as the tick starts, the first spike tile. */
  placed: { tick: number; cue: string; position: unknown; expected: Coordinate | null }[];
}

/**
 * Runs `ticks` ticks with the player beside him, his health pinned at `hp` after he wakes, feeding every tick's events through the Vardorvis rules, and records each cause from the engine's own state and events. `clickSpores` destroys every spore on the tick after the open.
 */
function listen(seed: number, hp: number, ticks: number, clickSpores: boolean): Heard {
  const engine = createRun(seed);
  const play = vi.fn();
  const audio = new EventAudioPlayer({ play } as unknown as AudioEngine, vardorvisAudioRules);
  const heard: Heard = {
    sounds: [],
    wallRise: null,
    tendrils: [],
    axeHits: [],
    bleedStarts: [],
    magicHeads: [],
    rangedHeads: [],
    leaps: [],
    landings: [],
    firstSplats: [],
    starts: [],
    opens: [],
    destroyed: [],
    escapes: [],
    fails: [],
    placed: [],
  };
  engine.setAttackTarget(VARDORVIS_ID);
  let pinned = false;
  const sporesDown = new Set<number>();
  while (engine.currentTick < ticks) {
    const boss = world(engine).getNpc(VARDORVIS_ID);
    if (pinned && boss?.alive) engine.setBossHp(hp);
    const before: Coordinate | null = boss ? [...boss.position] : null;
    const playerBefore: Coordinate = [...engine.playerPosition];
    const open = strangleOf(engine);
    if (clickSpores && open && open.resolvedTick === undefined && engine.currentTick === open.openTick) {
      for (let index = 0; index < open.spores.length; index++) engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
    }
    engine.advanceTick(BESIDE_BOSS_TILE);
    const tick = engine.currentTick;
    const events = engine.getLastTickEvents();
    play.mockClear();
    audio.onEvents(events, engine.playerPosition);
    for (const [id] of play.mock.calls) heard.sounds.push({ tick, id: id as number });

    const after = world(engine).getNpc(VARDORVIS_ID);
    if (!pinned && after && getVardorvisState(after)?.firstActionTick != null) {
      pinned = true;
      heard.wallRise = tick;
    }
    const firstSplat = events.find(
      (event) => event.type === 'hitsplat_spawned' && event.targetId === VARDORVIS_ID && event.hitsplatType !== 'heal',
    );
    if (firstSplat) heard.firstSplats.push({ tick, damage: Number((firstSplat as { amount?: unknown }).amount) > 0 });
    const spikeTile = events.flatMap((event) =>
      isEncounterVisualEvent(event)
        ? event.graphics.filter(({ spotAnimId }) => spotAnimId === SPIKE_SPOTANIMS.spike).map(({ target }) => target)
        : [],
    )[0];
    for (const event of events) {
      if (event.type === VARDORVIS_AUDIO_EVENT && 'position' in event) {
        const expected: Coordinate | null =
          // His tile as the hit lands, before his turn moves him: on a dash tick the recorded hit sound is on his south-west tile before the dash (A2 118 and 194, scene 68, 45 below his north-east tile 1133, 3422).
          event.cue === 'bossHit'
            ? before
            : event.cue === 'spikeWarning'
              ? playerBefore
              : event.cue === 'spikeLand' && spikeTile?.kind === 'tile'
                ? [...spikeTile.position]
                : null;
        heard.placed.push({ tick, cue: String(event.cue), position: event.position, expected });
      }
      if (event.type === 'game_message') {
        const text = (event as unknown as { segments: { text: string }[] }).segments.map((s) => s.text).join('');
        if (text === 'You have started bleeding!') heard.bleedStarts.push(tick);
        if (text === STRANGLE_MESSAGES.escape) heard.escapes.push(tick);
        if (text === STRANGLE_MESSAGES.fail) heard.fails.push(tick);
      }
      if (!isEncounterVisualEvent(event)) continue;
      for (const projectile of event.projectiles) {
        if (projectile.spotAnimId === HEAD_SPOTANIMS.magic.projectile) heard.magicHeads.push(tick);
        if (projectile.spotAnimId === HEAD_SPOTANIMS.ranged.projectile) heard.rangedHeads.push(tick);
      }
      const dash = event.animations.some(({ actorId, clipId }) => actorId === VARDORVIS_ID && clipId === DASH_CLIP);
      const warned = event.graphics.some(({ spotAnimId }) => spotAnimId === SPIKE_SPOTANIMS.warning);
      const moved = before !== null && after !== undefined && after !== null && after.position.join() !== before.join();
      if (dash && warned && moved) heard.leaps.push(tick);
      if (event.graphics.some(({ spotAnimId }) => spotAnimId === SPIKE_SPOTANIMS.spike)) heard.landings.push(tick);
      if (event.animations.some(({ actorId, clipId }) => actorId === VARDORVIS_ID && clipId === STRANGLE_CLIPS.start)) {
        heard.starts.push(tick);
      }
    }
    for (const npc of world(engine).getNpcs()) {
      if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === tick && !heard.tendrils.includes(tick)) {
        heard.tendrils.push(tick);
      }
    }
    for (const hit of engine.getDamageHistory()) {
      if (hit.tick === tick && hit.source === AXE_DAMAGE_SOURCE) heard.axeHits.push(tick);
    }
    const strangle = strangleOf(engine);
    if (strangle?.openTick === tick) heard.opens.push(tick);
    if (!strangle) sporesDown.clear();
    strangle?.spores.forEach((spore, index) => {
      if (spore.destroyedCycle !== null && !sporesDown.has(index)) {
        sporesDown.add(index);
        heard.destroyed.push(tick);
      }
    });
  }
  return heard;
}

const ticksOf = (heard: Heard, id: number) => heard.sounds.filter((sound) => sound.id === id).map(({ tick }) => tick);

describe('Vardorvis sounds: the encounter', () => {
  // Below 700 every cause comes up: axes, paired heads of both styles, double dashes and Strangles.
  const runs = [
    { seed: 3, hp: 600, clickSpores: true },
    { seed: 8, hp: 600, clickSpores: false },
    { seed: 5, hp: 1000, clickSpores: true },
  ].map((run) => ({ ...run, heard: listen(run.seed, run.hp, 260, run.clickSpores) }));

  it('comes up with every cause in these runs', () => {
    const all = (key: keyof Heard) => runs.flatMap(({ heard }) => heard[key] as number[]);
    for (const key of [
      'tendrils',
      'axeHits',
      'bleedStarts',
      'magicHeads',
      'rangedHeads',
      'leaps',
      'landings',
      'starts',
      'opens',
      'destroyed',
      'escapes',
      'fails',
    ] as const) {
      expect(all(key).length, key).toBeGreaterThan(0);
    }
  });

  it('plays each server sound on the tick of its cause', () => {
    for (const { seed, heard } of runs) {
      const label = (id: number) => `seed ${seed}: ${id}`;
      expect(ticksOf(heard, 7088), label(7088)).toEqual([heard.wallRise]);
      expect(ticksOf(heard, 3906), label(3906)).toEqual([heard.wallRise]);
      expect(ticksOf(heard, 7078), label(7078)).toEqual(heard.tendrils);
      expect(ticksOf(heard, 7083), label(7083)).toEqual(heard.axeHits);
      expect(ticksOf(heard, 7081), label(7081)).toEqual(heard.bleedStarts);
      expect(ticksOf(heard, 277), label(277)).toEqual(heard.magicHeads);
      expect(ticksOf(heard, 3539), label(3539)).toEqual(heard.rangedHeads);
      const impacts = sorted([...heard.magicHeads, ...heard.rangedHeads].map((tick) => tick + HEAD_FLIGHT_TICKS));
      expect(ticksOf(heard, 4015), label(4015)).toEqual(impacts.filter((tick) => tick <= 260));
      expect(ticksOf(heard, 7154), label(7154)).toEqual(heard.leaps);
      expect(ticksOf(heard, 7109), label(7109)).toEqual(heard.landings);
      expect(ticksOf(heard, 7145), label(7145)).toEqual(heard.landings);
      expect(ticksOf(heard, 7139), label(7139)).toEqual(
        heard.firstSplats.filter(({ damage }) => damage).map(({ tick }) => tick),
      );
      expect(ticksOf(heard, 565), label(565)).toEqual(heard.starts);
      expect(ticksOf(heard, 7099), label(7099)).toEqual(heard.opens);
      // The spore sound is the client's, played by the overlay on the press, so the server's events carry none.
      expect(ticksOf(heard, 7104), label(7104)).toEqual([]);
      expect(ticksOf(heard, 2414), label(2414)).toEqual(heard.escapes);
      expect(ticksOf(heard, 7086), label(7086)).toEqual(heard.fails);
    }
  });

  it('places the boss hit on his south-west tile, a leap on the player and a landing on its first spike', () => {
    for (const { seed, heard } of runs) {
      expect(new Set(heard.placed.map(({ cue }) => cue))).toEqual(new Set(['bossHit', 'spikeWarning', 'spikeLand']));
      for (const { tick, cue, position, expected } of heard.placed) {
        expect(position, `seed ${seed} ${tick} ${cue}`).toEqual(expected);
      }
    }
  });

  it('never plays a server sound twice for one cause', () => {
    for (const { heard } of runs) {
      const perTick = new Map<string, number>();
      for (const { tick, id } of heard.sounds) perTick.set(`${tick}:${id}`, (perTick.get(`${tick}:${id}`) ?? 0) + 1);
      for (const [key, count] of perTick) {
        const [tick, id] = key.split(':').map(Number);
        // Only an axe hit (one per axe) can repeat on a tick.
        const causes: Partial<Record<number, number[]>> = {
          7083: heard.axeHits,
          7081: heard.bleedStarts,
        };
        const allowed = causes[id]?.filter((t) => t === tick).length ?? 1;
        expect(count, key).toBe(allowed);
      }
    }
  });

  it('plays 7155 as the wall goes, 5 ticks after the kill', () => {
    const engine = createRun(71);
    const play = vi.fn();
    const audio = new EventAudioPlayer({ play } as unknown as AudioEngine, vardorvisAudioRules);
    engine.setAttackTarget(VARDORVIS_ID);
    let kill: number | null = null;
    const falls: number[] = [];
    // The run stops at victory, as the wall falls; past it the last tick's events would repeat.
    for (let guard = 0; guard < 80 && engine.canAdvance(); guard++) {
      const boss = world(engine).getNpc(VARDORVIS_ID);
      if (boss?.formulaStats && getVardorvisState(boss)?.firstActionTick != null && kill === null) {
        // Low enough that the next hit that lands kills him, and every hit lands.
        boss.vitals.hp = 1;
        boss.formulaStats.defensive.slash = -1000;
      }
      engine.advanceTick(engine.playerPosition);
      play.mockClear();
      audio.onEvents(engine.getLastTickEvents(), engine.playerPosition);
      if (play.mock.calls.some(([id]) => id === 7155)) falls.push(engine.currentTick);
      const npc = world(engine).getNpc(VARDORVIS_ID);
      if (kill === null && (!npc || npc.vitals.hp <= 0)) kill = engine.currentTick;
    }
    if (kill === null) throw new Error('Vardorvis never died');
    expect(falls).toEqual([kill + TENDRIL_WALL_FALL_AFTER_KILL_TICKS]);
  });
});
