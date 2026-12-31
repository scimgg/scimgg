// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CacheManager } from '../../../../cache/CacheManager';
import { OpenRS2Client } from '../../../../cache/OpenRS2Client';
import type { ArenaConfig } from '../../../../core/arena/ArenaConfig';
import { getArenaConfig, setResolvedArenaConfig } from '../../../../core/constants';
import { isCoreEvent } from '../../../../core/events/types';
import { ENCOUNTER_CORE_MODULES } from '../../../../encounters/modules';
import { GHOST_LABEL, GhostInputSource } from '../../../../hooks/trainingGhost';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { MapLoader } from '../../../../rs/map/MapLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { controlWorlds } from '../../../controls';
import { exampleTake, type Performer, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import type { BeatContext, Sample, TakeInput, TickInput, Tile } from '../../../model';
import { TrainingSession } from '../../../session';
import { techVariation, variationName, variationsOf, walkTo } from '../../../tech';
import { exampleFrameAt } from '../../../track';
import { protectAgainst, SERGEANTS } from '../binding';
import offtickControls from '../offtick-prayers.controls';
import offtick from '../offtick-prayers.tech';

/**
 * The off-tick prayer drill on the engine with the game's item stats: Guided follows the learner's own
 * clocks, the ghost shows the example only while both sergeants keep the world's ticks, an unprotected
 * launch is a miss however little it rolls, and the worlds play the same on the room the app bakes from
 * the cache.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const GRIMSPIKE = SERGEANTS.grimspike.id;
const STRONGSTACK = SERGEANTS.strongstack.id;
const FIRST_THROW = 101;
const MELEE = protectAgainst('strongstack');
const MISSILES = protectAgainst('grimspike');
const OFF_SCHEDULE = "Strongstack's attacking at a different time now. The example no longer matches.";
const TOGETHER = 'The sergeants are attacking together. Restart to practice switching.';
/** Each world's index, ticks from a throw to Strongstack's swing, and the tile the player stands on. */
const WORLDS = [
  { index: 0, gap: 2, tile: [54, 52] },
  { index: 1, gap: 3, tile: [54, 54] },
  { index: 2, gap: 1, tile: [54, 57] },
  { index: 3, gap: 4, tile: [54, 55] },
] as const;

/** World `index` seeked as a lesson seeks it, then `ticks` ticks standing still: each sample's tick, positions and launches. */
function stand(index: number, ticks: number) {
  const world = techVariation(offtick, index);
  const driver = new TrainingDriver(plainEngineFor(world, itemStats));
  driver.applySituation(world);
  const rows: { tick: number; player: Tile; grimspike: Tile; strongstack: Tile; attacks: string[] }[] = [];
  for (let n = 0; n < ticks; n++) {
    const sample = driver.advance()!;
    const tile = (id: string): Tile => {
      const npc = sample.state.npcs.find((each) => each.id === id)!;
      return [npc.position[0], npc.position[1]];
    };
    rows.push({
      tick: sample.tick,
      player: [sample.state.playerPosition[0], sample.state.playerPosition[1]],
      grimspike: tile(GRIMSPIKE),
      strongstack: tile(STRONGSTACK),
      attacks: sample.events.flatMap((event) =>
        isCoreEvent(event, 'attack_started') && event.targetId === 'player' ? [String(event.sourceId)] : [],
      ),
    });
  }
  return rows;
}

let baked: Promise<ArenaConfig> | null = null;

/** Graardor's room as the app bakes it from the pinned cache (`useEncounterManager`), walls and all. */
function bakeBandosArena(): Promise<ArenaConfig> {
  baked ??= (async () => {
    const descriptor = ENCOUNTER_CORE_MODULES.find((module) => module.kind === 'bandos')!.descriptor;
    const { cache, info } = await openRealCache([2, 5], 'pinned');
    const manager = new CacheManager(undefined, new OpenRS2Client());
    Reflect.set(manager, 'mapLoader', new MapLoader(cache.getIndex(5)));
    Reflect.set(manager, 'locTypeLoader', new ArchiveLocTypeLoader(info, cache.getIndex(2).getArchive(6)));
    const seed = descriptor.collision?.seed ?? descriptor.playerStart;
    const config = await manager.buildArenaConfig({
      mapX: descriptor.mapSquare.x,
      mapY: descriptor.mapSquare.y,
      seedX: seed[0],
      seedY: seed[1],
      mapSquareOffsets: descriptor.mapSquareOffsets,
      excludedStaticLocIds: descriptor.collision?.excludedStaticLocIds,
      level: descriptor.mapLevel,
    });
    if (config.walkableTiles === null || config.collisionMap === null)
      throw new Error('The pinned cache baked no room');
    return config;
  })();
  return baked;
}

describe.skipIf(!WITH_ITEM_STATS)('each world, standing still', () => {
  it('keeps both clocks, both in reach, on the placeholder room and on the room baked from the cache', async () => {
    const placeholder = WORLDS.map((world) => stand(world.index, 60));
    setResolvedArenaConfig('bandos', await bakeBandosArena());
    const onBaked = WORLDS.map((world) => stand(world.index, 60));
    expect(getArenaConfig().collisionMap).not.toBeNull();
    for (const [n, world] of WORLDS.entries()) {
      // The same fight tick for tick on the real room, the north edge of the room included.
      expect(onBaked[n], `world ${world.index}`).toEqual(placeholder[n]);
      // Every tick after the seek, the first throw's included.
      const rows = onBaked[n];
      expect(rows[0].tick).toBe(FIRST_THROW);
      expect(rows.every((row) => row.player[0] === world.tile[0] && row.player[1] === world.tile[1])).toBe(true);
      expect(
        rows.every((row) => row.strongstack[0] === world.tile[0] && row.strongstack[1] === world.tile[1] - 1),
      ).toBe(true);
      const throws = rows.filter((row) => row.attacks.includes(GRIMSPIKE)).map((row) => row.tick);
      expect(throws).toEqual(Array.from({ length: 12 }, (_, k) => FIRST_THROW + 5 * k));
      expect(rows.filter((row) => row.attacks.includes(STRONGSTACK)).map((row) => row.tick)).toEqual(
        throws.map((tick) => tick + world.gap),
      );
    }
  }, 120_000);
});

/** A tell in a world where Grimspike's clock is due on `grimspike` and Strongstack's on `strongstack`. */
function tell(
  input: TakeInput,
  options: {
    readonly tick: number;
    readonly grimspike: number;
    readonly strongstack: number;
    readonly prayer: PrayerType;
    readonly strongstackAlive?: boolean;
  },
): BeatContext {
  const npc = (id: string, due: number, alive = true) => ({
    id,
    alive,
    attackTimer: { nextAttackTick: due, attackSpeed: 5 },
  });
  const sample = {
    tick: options.tick,
    events: [],
    state: {
      npcs: [npc(GRIMSPIKE, options.grimspike), npc(STRONGSTACK, options.strongstack, options.strongstackAlive)],
      activePrayer: options.prayer,
    },
  } as unknown as Sample;
  return {
    sectionId: 'switch',
    cycle: 1,
    offset: 1,
    sample,
    input: { beforeOffset: 1, input },
    resolved: input,
    variation: null,
  };
}

describe("Guided's say on the switches", () => {
  const applies = offtick.guidance!.applies!;
  // Grimspike threw on 101 (next on 106); Strongstack swings on 103 (next on 108 once he has).
  it('asks for Protect from Melee after the throw, and nothing already on', () => {
    expect(
      applies(tell(MELEE, { tick: 101, grimspike: 106, strongstack: 103, prayer: PrayerType.ProtectRange })),
    ).toBeUndefined();
    expect(
      applies(tell(MELEE, { tick: 101, grimspike: 106, strongstack: 103, prayer: PrayerType.ProtectMelee })),
    ).toEqual({
      kind: 'satisfied',
      reason: 'Protect from Melee is already on.',
    });
  });

  it('asks for Protect from Missiles only once Strongstack has swung', () => {
    expect(
      applies(tell(MISSILES, { tick: 102, grimspike: 106, strongstack: 103, prayer: PrayerType.ProtectMelee })),
    ).toEqual({ kind: 'later' });
    // Held back, still due on a tick gone by: not swung yet.
    expect(
      applies(tell(MISSILES, { tick: 104, grimspike: 106, strongstack: 103, prayer: PrayerType.ProtectMelee })),
    ).toEqual({ kind: 'later' });
    expect(
      applies(tell(MISSILES, { tick: 103, grimspike: 106, strongstack: 108, prayer: PrayerType.ProtectMelee })),
    ).toBeUndefined();
    expect(
      applies(tell(MISSILES, { tick: 103, grimspike: 106, strongstack: 108, prayer: PrayerType.ProtectRange })),
    ).toEqual({
      kind: 'satisfied',
      reason: 'Protect from Missiles is already on.',
    });
  });

  it('asks nothing of attacks on one tick, or with a sergeant dead', () => {
    expect(
      applies(tell(MELEE, { tick: 101, grimspike: 106, strongstack: 106, prayer: PrayerType.ProtectRange })),
    ).toEqual({
      kind: 'not-applicable',
      reason: TOGETHER,
    });
    expect(
      applies(
        tell(MELEE, {
          tick: 101,
          grimspike: 106,
          strongstack: 103,
          prayer: PrayerType.ProtectRange,
          strongstackAlive: false,
        }),
      ),
    ).toEqual({ kind: 'not-applicable', reason: 'Strongstack is dead.' });
  });
});

describe.skipIf(!WITH_ITEM_STATS)('in Guided', () => {
  it("holds the switch back for Strongstack's own swing when he swings late", async () => {
    const host = new FakeHost(engineFor(offtick, itemStats));
    const session = new TrainingSession<FakeFrame>(offtick, host, 'guided', { pickVariation: () => 0 });
    const view = () => session.getSnapshot();
    const notes: string[] = [];
    session.subscribe(() => {
      const { note } = view();
      if (note !== null && note.kind !== 'reminder') notes.push(note.kind);
    });
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold).toMatchObject({ tick: FIRST_THROW, prompt: 'Switch to Protect from Melee.' });
    host.learner(MELEE);
    // Two tiles north before his swing: Strongstack steps back beside the player and swings a tick late.
    host.learner(walkTo([54, 54]));
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold).toMatchObject({ tick: FIRST_THROW + 3, prompt: 'Switch to Protect from Missiles.' });
    host.learner(MISSILES);
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold).toMatchObject({ tick: FIRST_THROW + 5, prompt: 'Switch to Protect from Melee.' });
    // No miss said: the swing was launched into Protect from Melee and the next axe into Missiles.
    expect(notes).toEqual([]);
  }, 120_000);

  it('tells a learner who turned Protect from Missiles off before the first axe, then guides on', async () => {
    const host = new FakeHost(engineFor(offtick, itemStats));
    const session = new TrainingSession<FakeFrame>(offtick, host, 'guided', { pickVariation: () => 0 });
    const view = () => session.getSnapshot();
    const notes: string[] = [];
    session.subscribe(() => {
      const { note } = view();
      if (note !== null && note.kind === 'miss' && !notes.includes(note.text)) notes.push(note.text);
    });
    await host.settle();
    // The learner has the fight from the seek: Protect from Melee before Grimspike's first throw.
    host.learnerScript.set(FIRST_THROW, [MELEE]);
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(notes).toEqual(['Grimspike threw his axe while Protect from Missiles was off.']);
    // Protect from Melee is already on for the swing: the next hold is the switch back.
    expect(view().guided?.hold).toMatchObject({ tick: FIRST_THROW + 2, prompt: 'Switch to Protect from Missiles.' });
  }, 120_000);
});

interface GhostRow {
  readonly tick: number;
  readonly reason: string | null;
  readonly visible: boolean;
  readonly label: string;
  readonly speech: number;
  /** The example's tick the ghost shows, while drawn. */
  readonly frame: number | null;
}

/** A Drill of world `index` with the ghost on, the learner making `script` by absolute tick, through `through`. */
async function drill(index: number, script: readonly TickInput[], through: number) {
  const host = new FakeHost(engineFor(offtick, itemStats));
  for (const { beforeTick, input } of script) {
    host.learnerScript.set(beforeTick, [...(host.learnerScript.get(beforeTick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(offtick, host, 'solo', { pickVariation: () => index });
  const misses: string[] = [];
  session.subscribe(() => {
    const missed = session.getSnapshot().missed;
    if (missed && !misses.includes(missed.reason)) misses.push(missed.reason);
  });
  await host.settle();
  session.setHelp('ghost', true);
  session.start();
  const ghost = new GhostInputSource('bandos');
  const rows: GhostRow[] = [];
  while (host.engine.currentTick < through && session.getSnapshot().phase === 'live') {
    host.tick();
    const tick = host.engine.currentTick;
    const track = session.getExampleTrack()!;
    const input = ghost.next(track, tick)!;
    rows.push({
      tick,
      reason: session.getSnapshot().outOfSync?.reason ?? null,
      visible: input.visible,
      label: input.label ?? GHOST_LABEL,
      speech: input.speech?.length ?? 0,
      frame: input.visible ? (exampleFrameAt(track, tick)?.tick ?? null) : null,
    });
  }
  return { rows, misses };
}

/** The example's switches from cycle `from` on, by absolute tick, in a world of `gap`. */
function switches(gap: number, from: number, cycles: number): TickInput[] {
  return Array.from({ length: cycles - from + 1 }, (_, k) => FIRST_THROW + 5 * (from - 1 + k)).flatMap((throwTick) => [
    { beforeTick: throwTick + 1, input: MELEE },
    { beforeTick: throwTick + gap + 1, input: MISSILES },
  ]);
}

describe.skipIf(!WITH_ITEM_STATS)('the ghost in a Drill', () => {
  it('stays through a missed switch, and coaches the next cycle from the example', async () => {
    const { rows, misses } = await drill(0, switches(2, 2, 4), FIRST_THROW + 20);
    expect(misses).toContain('Strongstack swung while Protect from Melee was off.');
    for (const row of rows.filter((each) => each.tick >= FIRST_THROW)) {
      expect(row, `tick ${row.tick}`).toMatchObject({ reason: null, visible: true, label: GHOST_LABEL });
    }
    // The second cycle's switches, said from their tells.
    const by = (tick: number) => rows.find((row) => row.tick === tick)!;
    expect(by(FIRST_THROW + 5).speech).toBeGreaterThan(0);
    expect(by(FIRST_THROW + 7).speech).toBeGreaterThan(0);
  }, 120_000);

  it("hides it while Strongstack's swings are off the world's ticks, and shows it the tick they are back", async () => {
    // Running twelve tiles south past him: he swings on time, then cannot reach the player when next
    // due, and swings a whole clock late, which is back on the world's ticks.
    const { rows } = await drill(
      0,
      [...switches(2, 1, 6), { beforeTick: FIRST_THROW + 1, input: walkTo([54, 40]) }],
      FIRST_THROW + 30,
    );
    const hidden = rows.filter((row) => row.reason !== null);
    expect(hidden.map((row) => row.tick)).toEqual([108, 109, 110, 111, 112]);
    expect(hidden.every((row) => row.reason === OFF_SCHEDULE && !row.visible)).toBe(true);
    for (const row of rows.filter((each) => each.tick >= 113)) {
      expect(row, `tick ${row.tick}`).toMatchObject({ reason: null, visible: true });
      // On the example's own cycle tick: never shifted.
      expect((row.frame! - FIRST_THROW) % 5, `tick ${row.tick}`).toBe((row.tick - FIRST_THROW) % 5);
    }
  }, 120_000);

  it('keeps it hidden once the separation has changed for good, and a wrong prayer alone never hides it', async () => {
    // Two tiles north before his swing: from then on he swings three ticks after the throw, not two.
    const { rows } = await drill(0, [{ beforeTick: FIRST_THROW + 1, input: walkTo([54, 54]) }], FIRST_THROW + 25);
    const by = (tick: number) => rows.find((row) => row.tick === tick)!;
    expect(by(FIRST_THROW + 1)).toMatchObject({ reason: null, visible: true });
    for (const row of rows.filter((each) => each.tick >= FIRST_THROW + 2)) {
      expect(row, `tick ${row.tick}`).toMatchObject({ reason: OFF_SCHEDULE, visible: false });
    }
  }, 120_000);
});

describe.skipIf(!WITH_ITEM_STATS)('judging', () => {
  it('misses a swing launched into the wrong prayer that rolled a zero', () => {
    const world = techVariation(offtick, 0);
    const hits: { tick: number; damage: number; prayedCorrectly: boolean | null }[] = [];
    const attempt = runAttempt(plainEngineFor(world, itemStats), world, scriptedPerformer({}, world), ({ sample }) => {
      for (const event of sample.events) {
        if (isCoreEvent(event, 'hit_applied') && event.targetId === 'player' && event.attackKind === 'melee_crush') {
          hits.push({ tick: sample.tick, damage: event.damage, prayedCorrectly: event.prayedCorrectly });
        }
      }
    });
    expect(attempt.verdict).toMatchObject({ passed: false, evidence: "Strongstack's swing", tick: FIRST_THROW + 2 });
    expect(hits[0]).toEqual({ tick: FIRST_THROW + 2, damage: 0, prayedCorrectly: false });
  });

  it('judges each throw once: the first on its own tick, every later one by the cycle before it', () => {
    for (const [index, world] of variationsOf(offtick).entries()) {
      const attempt = runAttempt(plainEngineFor(world, itemStats), world, scriptedPerformer(exampleTake(world), world));
      expect(attempt.verdict.passed, `world ${index}`).toBe(true);
      expect(
        attempt.cycles.map((cycle) => [cycle.sectionId, cycle.startTick, cycle.verdict?.passed, cycle.verdict?.tick]),
      ).toEqual([
        ['switch', FIRST_THROW, true, FIRST_THROW + 5],
        ['switch', FIRST_THROW + 5, true, FIRST_THROW + 10],
        ['switch', FIRST_THROW + 10, true, FIRST_THROW + 15],
      ]);
    }
  });

  it("protects every launch the learner has a hand in, in every world's example", () => {
    for (const [index, world] of variationsOf(offtick).entries()) {
      // Every sample after the seek: the learner's input is applied before each of them.
      const launches: string[] = [];
      let first: number | null = null;
      runAttempt(
        plainEngineFor(world, itemStats),
        world,
        scriptedPerformer(exampleTake(world), world),
        ({ sample }) => {
          first ??= sample.tick;
          for (const event of sample.events) {
            if (!isCoreEvent(event, 'attack_started') || event.targetId !== 'player') continue;
            const want = event.sourceId === GRIMSPIKE ? PrayerType.ProtectRange : PrayerType.ProtectMelee;
            launches.push(`${sample.tick} ${String(event.sourceId)} ${sample.state.activePrayer === want}`);
          }
        },
      );
      expect(first, `world ${index}`).toBe(world.situation.throughTick + 1);
      expect(launches.length, `world ${index}`).toBeGreaterThanOrEqual(7);
      expect(
        launches.filter((launch) => !launch.endsWith('true')),
        `world ${index}`,
      ).toEqual([]);
    }
  });

  it('records no settled unit for the ticks before the first cycle has run', async () => {
    const host = new FakeHost(engineFor(offtick, itemStats));
    const session = new TrainingSession<FakeFrame>(offtick, host, 'solo', { pickVariation: () => 0 });
    await host.settle();
    session.start();
    // Idle through the first throw and the tick it is judged on.
    while (host.engine.currentTick < FIRST_THROW + 1) host.tick();
    expect(session.getSnapshot().recent).toEqual([]);
    expect(session.getSnapshot().stats).toMatchObject({ attempts: 0, cleanPasses: 0 });
  }, 120_000);

  it('misses the first axe thrown into Protect from Melee, with every switch after it right', () => {
    // The learner has the fight from the seek: Protect from Melee before the first throw, then the
    // example's switches from Strongstack's swing on.
    const script = [
      { beforeTick: FIRST_THROW, input: MELEE },
      { beforeTick: FIRST_THROW + 3, input: MISSILES },
      ...switches(2, 2, 3),
    ];
    // Read back from the throw's sample on the cycle's first tick, so told a tick after it.
    expect(practise(0, script, FIRST_THROW + 15)).toEqual([
      'Unprotected first axe @102: Grimspike threw his axe while Protect from Missiles was off.',
      'passed',
      'passed',
    ]);
  });

  it('says Protect from Melee was off for a swing after switching back too early', () => {
    // Missiles back on before Strongstack has swung.
    const script = [
      { beforeTick: FIRST_THROW + 1, input: MELEE },
      { beforeTick: FIRST_THROW + 2, input: MISSILES },
    ];
    expect(practise(0, script, FIRST_THROW + 5)[0]).toBe(
      "Strongstack's swing @103: Strongstack swung while Protect from Melee was off.",
    );
  });

  it('misses every later axe when the switch back comes a tick late, Strongstack one tick before the throw', () => {
    // Each switch a tick after the example's: Missiles lands the tick after the next throw.
    const script = [0, 1, 2].flatMap((cycle) => [
      { beforeTick: FIRST_THROW + 5 * cycle + 2, input: MELEE },
      { beforeTick: FIRST_THROW + 5 * cycle + 6, input: MISSILES },
    ]);
    expect(practise(3, script, FIRST_THROW + 15)).toEqual([
      "Grimspike's axe @106: Grimspike threw his axe while Protect from Missiles was off.",
      "Grimspike's axe @111: Grimspike threw his axe while Protect from Missiles was off.",
      "Grimspike's axe @116: Grimspike threw his axe while Protect from Missiles was off.",
    ]);
  });

  it('never has a control click a prayer that is already on, which would turn it off instead', () => {
    const lit: string[] = [];
    for (const control of offtickControls.controls) {
      if (!('take' in control)) continue;
      for (const world of controlWorlds(offtickControls, control)) {
        const take = scriptedPerformer(control.take, world);
        const watching: Performer = (context) => {
          const inputs = take(context);
          for (const input of inputs) {
            if (
              input.kind === 'action' &&
              input.action.type === 'protectionPrayer' &&
              input.action.prayer === context.sample.state.activePrayer
            ) {
              lit.push(`${control.name}, ${variationName(world)}: before ${context.nextTick}`);
            }
          }
          return inputs;
        };
        runAttempt(plainEngineFor(world, itemStats), world, watching);
      }
    }
    expect(lit).toEqual([]);
  });
});

/**
 * World `index` judged as an open-ended Drill judges it through tick `through`, the learner making
 * `script` by absolute tick: each settled cycle's verdict, as `evidence @tick: reason`, or `passed`.
 */
function practise(index: number, script: readonly TickInput[], through: number): string[] {
  const world = techVariation(offtick, index);
  let last = 0;
  const attempt = runAttempt(
    plainEngineFor(world, itemStats),
    world,
    ({ nextTick }) => script.filter((input) => input.beforeTick === nextTick).map((input) => input.input),
    ({ sample }) => {
      last = sample.tick;
    },
    { stopWhen: () => last >= through },
  );
  return attempt.cycles.flatMap(({ verdict }) =>
    !verdict ? [] : [verdict.passed ? 'passed' : `${verdict.evidence} @${verdict.tick}: ${verdict.reason}`],
  );
}
