import { describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import type { EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { BOOK_OF_THE_DEAD_ITEM_ID } from '../../../core/thralls/thrallData';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate, SimulationState } from '../../../types/simulation';
import { createSimulationEngineForNewRun, createSimulationEngineFromRunConfig } from '../../simulationEngineFactory';
import { isInQuadrant, isUnderXarpus, poolRotation, XARPUS_OPEN_TILES } from '../arena';
import type { XarpusPhase } from '../commands';
import {
  XARPUS_DEATH_FORM_ID,
  XARPUS_FEEDING_ID,
  XARPUS_HIT_SOUND_EVENT,
  XARPUS_ID,
  XARPUS_SOUND_EVENT,
  XARPUS_SPOTS,
} from '../constants';
import { readXarpusStart, XARPUS_BOUNCES_KEY, XARPUS_START_KEY } from '../controls';
import { XarpusSceneObjectController } from '../sceneObjects';
import type { XarpusPublicState, XarpusQuadrant, XarpusVisuals } from '../snapshot';
import type { XarpusEncounter } from '../XarpusEncounter';
import { RECORDED_ATTACK_TICKS, RECORDED_SPITS } from './fixtures/recordedSpits';

const SCYTHE = 22325;
const WHIP = 4151;
const BOW_OF_FAERDHINEN = 25865;
const BESIDE_NORTH: Coordinate = [34, 38];
const FAR_SOUTH: Coordinate = [34, 29];

interface Frame {
  readonly tick: number;
  readonly state: SimulationState;
  readonly events: readonly GameEvent[];
  readonly fight: XarpusPublicState;
  readonly visuals: XarpusVisuals;
}

class Run {
  readonly frames: Frame[] = [];
  readonly engine: SimulationEngine;

  constructor(
    phase?: XarpusPhase,
    startPosition: Coordinate = FAR_SOUTH,
    encounterSeed = 7,
    bounces?: boolean,
    weapon = SCYTHE,
  ) {
    const fresh = createSimulationEngineForNewRun({
      encounterConfig: {
        kind: 'xarpus',
        mechanics: {
          infiniteHealth: true,
          ...(phase ? { [XARPUS_START_KEY]: phase } : {}),
          ...(bounces === undefined ? {} : { [XARPUS_BOUNCES_KEY]: bounces }),
        },
      },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: { weapon },
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: encounterSeed,
      startPosition,
    });
    const recorded = fresh.getRunConfig();
    const engine = createSimulationEngineFromRunConfig(
      { ...recorded, encounter: { ...recorded.encounter, seeds: { encounterSeed } } },
      null,
    );
    if (!engine) throw new Error('the run could not be built');
    this.engine = engine;
  }

  tick(walk?: Coordinate, ...actions: EngineAction[]): Frame {
    for (const action of actions) this.engine.applyAction(action);
    this.engine.advanceTick(walk ?? this.engine.getState().playerPosition);
    const state = this.engine.getState();
    if (state.encounter.kind !== 'xarpus') throw new Error('expected Xarpus');
    const frame = {
      tick: state.currentTick,
      state,
      events: this.engine.getLastTickEvents(),
      fight: state.encounter.state,
      visuals: state.encounter.visuals,
    };
    this.frames.push(frame);
    return frame;
  }

  until(done: (frame: Frame) => boolean, limit = 400): Frame {
    for (let i = 0; i < limit; i++) {
      const frame = this.tick();
      if (done(frame)) return frame;
    }
    throw new Error('never happened');
  }
}

const boss = (state: SimulationState) => state.npcs.find(({ id }) => id === XARPUS_ID);
const flights = (frame: Frame, spotAnimId: number) =>
  frame.events
    .filter(isEncounterVisualEvent)
    .flatMap(({ projectiles }) => projectiles)
    .filter((projectile) => projectile.spotAnimId === spotAnimId);
const spits = (frame: Frame) => flights(frame, XARPUS_SPOTS.spit).filter(({ startHeight }) => startHeight === 400);
const splatters = (frame: Frame) => flights(frame, XARPUS_SPOTS.spit).filter(({ startHeight }) => startHeight === 0);
const hitsOf = (run: Run, source: string) => run.engine.getState().damageHistory.filter((hit) => hit.source === source);
const says = (frame: Frame, text: string) => JSON.stringify(frame.events).includes(text);

describe('Xarpus starts', () => {
  it('opens on the base phase by default: 8 ticks before he gets up, then 9 more to the first spit', () => {
    const run = new Run();
    expect(run.engine.getState().npcs).toEqual([
      expect.objectContaining({ id: XARPUS_FEEDING_ID, hp: 3750, position: [33, 34], size: 3 }),
    ]);
    const up = run.until(({ state }) => boss(state) !== undefined);
    expect(up.tick).toBe(8);
    expect(up.state.npcs).toEqual([expect.objectContaining({ hp: 3750, position: [32, 33], size: 5 })]);
    expect(run.until((frame) => spits(frame).length > 0).tick).toBe(17);
  });

  it('opens enrage at his screech hitpoints, 8 ticks before the screech', () => {
    const run = new Run('enrage');
    expect(boss(run.engine.getState())?.hp).toBe(1247);
    expect(run.until((frame) => says(frame, 'Screeeeech!')).tick).toBe(8);
    expect(run.until(({ fight }) => fight.stare !== undefined).tick).toBe(16);
    expect(run.frames.flatMap(spits)).toEqual([]);
  });

  it('reads a saved start it does not offer as the default', () => {
    expect(readXarpusStart('exhumed')).toBe('base');
  });

  it('jumps between phases, clearing the floor and dropping earlier cues', () => {
    const run = new Run();
    run.until(({ visuals }) => visuals.pools.length > 3);
    const jump = run.tick(undefined, {
      type: 'encounterCommand',
      command: { encounter: 'xarpus', type: 'jump-to-phase', phase: 'enrage' },
    });
    expect(jump.visuals.pools).toEqual([]);
    expect(jump.fight.cueCutBeforeTick).toBe(jump.tick);
    expect(run.until((frame) => says(frame, 'Screeeeech!')).tick).toBe(jump.tick + 8);
    const back = run.tick(undefined, {
      type: 'encounterCommand',
      command: { encounter: 'xarpus', type: 'jump-to-phase', phase: 'base' },
    });
    expect(back.state.npcs.map(({ id }) => id)).toEqual([XARPUS_FEEDING_ID]);
    expect(back.fight).toMatchObject({ stage: 1 });
  });
});

describe('Xarpus acid', () => {
  it('spits every 4 ticks at the tile the player stood on 2 ticks before', () => {
    const run = new Run();
    const path: Coordinate[] = [
      [30, 30],
      [38, 31],
      [40, 36],
      [38, 31],
    ];
    for (let i = 0; i < 60; i++) run.tick(path[Math.floor(i / 7) % path.length]);
    const spat = run.frames.filter((frame) => spits(frame).length > 0);
    expect(spat.length).toBeGreaterThan(8);
    for (const [i, frame] of spat.entries()) {
      if (i > 0) expect(frame.tick - spat[i - 1].tick).toBe(4);
      const aimed = run.frames[frame.tick - 3];
      expect(aimed.tick).toBe(frame.tick - 2);
      expect(spits(frame)[0].target).toEqual({ kind: 'tile', position: aimed.state.playerPosition });
    }
  });

  it('spends a spit without firing it while the player is under him, and hits them there', () => {
    const run = new Run('base', [34, 36]);
    for (let i = 0; i < 40; i++) run.tick();
    expect(run.frames.flatMap(spits)).toEqual([]);
    expect(hitsOf(run, 'Under Xarpus').length).toBeGreaterThan(20);
    for (let i = 0; i < 8; i++) run.tick(FAR_SOUTH);
    const first = run.frames.find((frame) => spits(frame).length > 0);
    expect(((first?.tick ?? 0) - 17) % 4).toBe(0);
  });

  it('drops 7 to 13 on a player for one tick under him, with a spit aimed or not', () => {
    const stepUnderOn = (tick: number, seed: number) => {
      const run = new Run('base', [34, 32], seed);
      for (let i = 1; i <= 22; i++) run.tick(i === tick ? [34, 33] : [34, 32]);
      return { hits: hitsOf(run, 'Under Xarpus'), spat: run.frames.filter((frame) => spits(frame).length > 0) };
    };
    const totals = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      // Tick 16 aims the first spit from where tick 15 ended.
      for (const [under, firstSpit] of [
        [15, 21],
        [16, 17],
      ]) {
        const { hits, spat } = stepUnderOn(under, seed);
        expect(spat[0].tick).toBe(firstSpit);
        expect(hits.map(({ tick }) => tick)).toEqual([under + 2, under + 2]);
        const total = hits.reduce((sum, hit) => sum + hit.effectiveDamage, 0);
        expect(total).toBeGreaterThanOrEqual(7);
        expect(total).toBeLessThanOrEqual(13);
        totals.add(total);
      }
    }
    expect(totals.size).toBeGreaterThan(3);
  });

  it('drops nothing on a player under him until 7 ticks after he gets up', () => {
    const run = new Run('base', [34, 36]);
    for (let i = 0; i < 18; i++) run.tick();
    expect(Math.min(...hitsOf(run, 'Under Xarpus').map(({ tick }) => tick))).toBe(8 + 7 + 1);
  });

  it('splashes, leaves a pool, and throws one or two splatters onto uncovered floor', () => {
    const run = new Run();
    for (let i = 0; i < 250; i++) run.tick();
    const landing = run.frames.find(({ visuals }) => visuals.pools.length > 0);
    // Six tiles from his centre: spat on 17 and due 5 ticks later, but late with no hit on him.
    expect(landing?.tick).toBe(23);
    expect(landing?.visuals.pools[0].tile).toEqual(FAR_SOUTH);
    expect(landing && splatters(landing).length).toBeGreaterThan(0);
    expect(hitsOf(run, 'Xarpus acid splash')[0]?.tick).toBe(23);
    // It landed on the tile the player ended tick 22 on, so the first pool hit comes 2 ticks after that.
    expect(hitsOf(run, 'Xarpus acid pool')[0]?.tick).toBe(24);

    const counts = new Set<number>();
    const open = new Set(XARPUS_OPEN_TILES.map(String));
    for (const frame of run.frames) {
      const thrown = splatters(frame);
      if (thrown.length > 0) counts.add(thrown.length);
      const before = new Set(frame.visuals.pools.map(({ tile }) => String(tile)));
      for (const { target, startOffset } of thrown) {
        expect(startOffset).toBe(32);
        if (target.kind !== 'tile') throw new Error('expected a tile');
        expect(open.has(String(target.position))).toBe(true);
        expect(before.has(String(target.position))).toBe(false);
      }
    }
    expect(counts).toEqual(new Set([1, 2]));
  });

  it('throws as many splatters into the short rows he sits on as into full ones', () => {
    let near = 0;
    let all = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const run = new Run(undefined, FAR_SOUTH, seed);
      for (let i = 0; i < 250; i++) run.tick();
      for (const { target } of run.frames.flatMap(splatters)) {
        if (target.kind !== 'tile') throw new Error('expected a tile');
        all++;
        if (Math.abs(target.position[1] - 35) <= 1) near++;
      }
    }
    // Three of 15 rows. An even draw over the floor would give 30 of 204 tiles, 15%.
    expect(near / all).toBeGreaterThan(0.175);
    expect(near / all).toBeLessThan(0.225);
  });

  it('leaves only the pools his spit lands on when bounces are off', () => {
    const run = new Run('base', FAR_SOUTH, 7, false);
    for (let i = 0; i < 80; i++) run.tick();
    expect(run.frames.flatMap(spits).length).toBeGreaterThan(5);
    expect(run.frames.flatMap(splatters)).toEqual([]);
    expect(run.frames[run.frames.length - 1].visuals.pools.map(({ tile }) => tile)).toEqual([FAR_SOUTH]);
  });

  it('hits a player who only runs across a pool', () => {
    const run = new Run();
    run.until(({ visuals }) => visuals.pools.length > 0);
    // Off the pool on [34, 29], then back across it with a two-tile run.
    run.tick([34, 28]);
    for (let i = 0; i < 4; i++) run.tick([34, 28]);
    const crossed = run.tick([34, 30]);
    expect(crossed.state.playerPosition).toEqual([34, 30]);
    run.tick([34, 30]);
    run.tick([34, 30]);
    expect(hitsOf(run, 'Xarpus acid pool').some(({ tick }) => tick === crossed.tick + 2)).toBe(true);
  });

  it('hits twice for running across one pool onto another', () => {
    const run = new Run('base', FAR_SOUTH, 7, false);
    // Spits aimed on 16 and 20 leave pools side by side; the ones after go to [38, 29].
    for (let i = 1; i <= 16; i++) run.tick(FAR_SOUTH);
    for (let i = 17; i <= 20; i++) run.tick([35, 29]);
    for (let i = 21; i <= 34; i++) run.tick([37, 29]);
    const pools = run.frames[33].visuals.pools.map(({ tile }) => String(tile));
    expect(pools).toEqual(expect.arrayContaining(['34,29', '35,29']));
    run.tick([36, 29]);
    const crossed = run.tick([34, 29]);
    expect(crossed.state.playerPosition).toEqual([34, 29]);
    run.tick([32, 29]);
    run.tick([32, 29]);
    expect(hitsOf(run, 'Xarpus acid pool').filter(({ tick }) => tick === crossed.tick + 2)).toHaveLength(2);
  });

  describe('late spits', () => {
    /** Every spit at a player who stands still: whether its acid came a tick late, and whether it was aimed as they attacked. */
    const spitsAt = (distance: number, attackFrom = Number.POSITIVE_INFINITY) => {
      const run = new Run('base', [34, 35 - distance], 7, false, BOW_OF_FAERDHINEN);
      const player = run.engine['worldState'].getPlayer();
      if (!player) throw new Error('expected a player');
      // No item data in this test, so the speed and range are set by hand. On rapid that is his own four-tick rhythm.
      player.equipmentStats = { ...player.equipmentStats, attackSpeed: 5, attackRange: 10 };
      const attacked = new Set<number>();
      const encounter = run.engine['encounter'];
      const answer = encounter.onPlayerAttackStarted?.bind(encounter);
      encounter.onPlayerAttackStarted = (info, ctx) => {
        attacked.add(info.tick);
        answer?.(info, ctx);
      };
      for (let i = 0; i < 90; i++)
        run.tick(undefined, ...(i >= attackFrom ? [{ type: 'attackTarget' as const, targetId: XARPUS_ID }] : []));
      const splashes = new Set(
        run.frames
          .filter(({ events }) =>
            events
              .filter(isEncounterVisualEvent)
              .some(({ graphics }) => graphics.some(({ spotAnimId }) => spotAnimId === XARPUS_SPOTS.splash)),
          )
          .map(({ tick }) => tick),
      );
      return run.frames
        .filter((frame) => spits(frame).length > 0 && frame.tick < 80)
        .map(({ tick }) => {
          const due = tick + Math.max(2, distance - 1);
          expect(splashes.has(due)).not.toBe(splashes.has(due + 1));
          return { late: splashes.has(due + 1), attackedOnAim: attacked.has(tick - 1) };
        });
    };

    // An earlier spit that lands as he aims or spits brings the next one on time.
    it.each([
      [3, 'LOLOLOLO'],
      [4, 'LOOOOOOO'],
      [5, 'LLLLLLLL'],
      [6, 'LLLLLLLL'],
      [7, 'LLOOLLOO'],
    ])('from %i tiles, unattacked, come %s (Late or On time)', (distance, pattern) => {
      const late = spitsAt(distance).map((spit) => (spit.late ? 'L' : 'O'));
      expect(late.slice(0, 8).join('')).toBe(pattern);
    });

    it('come late exactly where a recorded room has them late', () => {
      const run = new Run('base', RECORDED_SPITS[0].tile, 7, false);
      const up = run.until(({ state }) => boss(state) !== undefined).tick;
      const seen: { tick: number; tile: Coordinate; late: boolean }[] = [];
      const splashedOn = new Map<number, string[]>();
      while (run.frames[run.frames.length - 1].tick < up + 150) {
        const next = run.frames[run.frames.length - 1].tick + 1 - up;
        const frame = run.tick([...(RECORDED_SPITS.find(({ tick }) => tick >= next + 2) ?? RECORDED_SPITS[33]).tile]);
        splashedOn.set(
          next,
          frame.events
            .filter(isEncounterVisualEvent)
            .flatMap(({ graphics }) => graphics)
            .flatMap(({ spotAnimId, target }) =>
              spotAnimId === XARPUS_SPOTS.splash && target.kind === 'tile' ? [String(target.position)] : [],
            ),
        );
        if (RECORDED_ATTACK_TICKS.includes(next))
          enqueueEnginePendingHit(run.engine, {
            sourceId: 'player',
            targetId: XARPUS_ID,
            style: 'melee',
            attackKind: 'melee_slash',
            launchTick: frame.tick,
            impactTick: frame.tick + 1,
            rolledDamage: 0,
            accuracySucceeded: false,
          });
        for (const { target } of spits(frame)) {
          if (target.kind === 'tile') seen.push({ tick: next, tile: [...target.position] as Coordinate, late: false });
        }
      }
      const landed = seen.slice(0, RECORDED_SPITS.length).map((spit) => {
        const due = spit.tick + Math.max(2, Math.max(Math.abs(spit.tile[0] - 34), Math.abs(spit.tile[1] - 35)) - 1);
        const late = !splashedOn.get(due)?.includes(String(spit.tile));
        expect(splashedOn.get(due + Number(late))).toContain(String(spit.tile));
        return { ...spit, late };
      });
      expect(landed).toEqual(RECORDED_SPITS);
    });

    it('come on time when an attack on him starts on the tick he aims, and not for one on another tick', () => {
      const runs = [8, 9, 10, 11].map((from) => spitsAt(6, from).slice(1));
      for (const run of runs) for (const { late, attackedOnAim } of run) expect(late).toBe(!attackedOnAim);
      expect(runs.filter((run) => run.every(({ late }) => !late))).toHaveLength(1);
      expect(runs.filter((run) => run.every(({ late }) => late))).toHaveLength(3);
    });

    // Summoned before he gets up it acts before him each tick, and after that after him. He aims on 16 and spits on 17.
    it.each([
      { castTick: 1, attackTick: 12, landsOn: 20, why: 'late for a thrall attack as he spits' },
      { castTick: 9, attackTick: 12, landsOn: 20, why: 'late for a thrall attack just after he spits' },
      { castTick: 1, attackTick: 15, landsOn: 20, why: 'late for a thrall attack just before he aims' },
      { castTick: 9, attackTick: 15, landsOn: 19, why: 'on time for a thrall attack just after he aims' },
    ])('come $why', ({ castTick, attackTick, landsOn }) => {
      const run = new Run('base', [34, 32], 7, false);
      const player = run.engine['worldState'].getPlayer()!;
      player.combatSupplies = { ...player.combatSupplies, spellbook: 'arceuus' };
      const [fire, blood, cosmic] = [554, 565, 564];
      player.inventory[24] = { id: BOOK_OF_THE_DEAD_ITEM_ID };
      for (const [i, id] of [fire, blood, cosmic].entries()) player.inventory[25 + i] = { id, quantity: 100 };
      const started: string[] = [];
      const encounter = run.engine['encounter'];
      const onStarted = encounter.onPlayerAttackStarted?.bind(encounter);
      encounter.onPlayerAttackStarted = (info, ctx) => {
        started.push(`${info.via === 'thrall' ? 'thrall' : 'player'} ${info.tick}`);
        onStarted?.(info, ctx);
      };
      for (let i = 1; i <= 24; i++) {
        run.tick(
          undefined,
          ...(i === castTick ? [{ type: 'castThrall' as const, spellName: 'Resurrect Greater Ghost' }] : []),
          ...(i === attackTick ? [{ type: 'attackTarget' as const, targetId: XARPUS_ID }] : []),
          ...(i === attackTick + 1 ? [{ type: 'attackTarget' as const, targetId: null }] : []),
        );
      }
      expect(started.slice(0, 3)).toEqual(
        [12, 13, 17].map((tick, i) => `${i ? 'thrall' : 'player'} ${tick + attackTick - 12}`),
      );
      const landed = run.frames.find(({ visuals }) => visuals.pools.length > 0);
      expect(landed?.tick).toBe(landsOn);
    });
  });

  it('hits harder where the acid lands on a pool that was already there', () => {
    const seen = { on: new Set<number>(), beside: new Set<number>() };
    for (let seed = 1; seed <= 40; seed++) {
      for (const [where, tile] of [
        ['on', FAR_SOUTH],
        ['beside', [35, 29]],
      ] as const) {
        const run = new Run('base', FAR_SOUTH, seed, false);
        (run.engine['encounter'] as XarpusEncounter)['pools'].set(String(FAR_SOUTH), { tile: FAR_SOUTH, spawnTick: 1 });
        // The first spit is aimed on tick 16 at [34, 29] and lands on 23.
        for (let i = 1; i <= 23; i++) run.tick(i < 20 ? FAR_SOUTH : [...tile]);
        const [splash, ...rest] = hitsOf(run, 'Xarpus acid splash');
        expect([splash.tick, rest.length]).toEqual([23, 0]);
        seen[where].add(splash.baseDamage);
      }
    }
    const sorted = (rolls: Set<number>) => [...rolls].sort((a, b) => a - b);
    expect(sorted(seen.on)).toEqual([7, 8, 9, 10, 11]);
    expect(sorted(seen.beside)).toEqual([5, 6, 7, 8]);
  });

  it('hits by where the player stood when the acid landed', () => {
    // The first spit is aimed on tick 16 at [34, 29] and lands on 23.
    const leaveOn = (tick: number, to: Coordinate, seed: number) => {
      const run = new Run('base', FAR_SOUTH, seed, false);
      for (let i = 1; i <= 26; i++) run.tick(i < tick ? FAR_SOUTH : to);
      const near = (source: string) => hitsOf(run, source).filter((hit) => hit.tick <= 25);
      return { splash: near('Xarpus acid splash'), pool: near('Xarpus acid pool') };
    };
    for (let seed = 1; seed <= 12; seed++) {
      // Stepping off on the landing tick is too late: the splash, then one hit from the pool under them.
      const late = leaveOn(23, [36, 29], seed);
      expect(late.splash.map(({ tick }) => tick)).toEqual([23]);
      expect(late.pool.map(({ tick }) => tick)).toEqual([24]);
      expect(late.splash[0].baseDamage).toBeGreaterThanOrEqual(5);
      expect(late.splash[0].baseDamage).toBeLessThanOrEqual(9);
      // Beside the tile: the smaller splash alone. Two tiles away: nothing.
      const beside = leaveOn(20, [35, 29], seed);
      expect(beside.splash.map(({ tick }) => tick)).toEqual([23]);
      expect(beside.pool).toEqual([]);
      expect(beside.splash[0].baseDamage).toBeGreaterThanOrEqual(3);
      expect(beside.splash[0].baseDamage).toBeLessThanOrEqual(6);
      const clear = leaveOn(22, [36, 29], seed);
      expect([...clear.splash, ...clear.pool]).toEqual([]);
    }
  });
});

describe('Xarpus stare', () => {
  it.each([
    [1247, true],
    [1248, false],
  ])('at %i of 3,750 hitpoints as he aims, screeches: %s', (hp, screeches) => {
    const run = new Run();
    while (run.engine.getState().currentTick < 15) run.tick();
    run.engine.setBossHp(hp);
    expect(says(run.tick(), 'Screeeeech!')).toBe(screeches);
  });

  const opposite: Readonly<Record<XarpusQuadrant, Coordinate>> = {
    nw: [38, 32],
    ne: [30, 32],
    sw: [38, 38],
    se: [30, 38],
  };

  it('turns every 8 ticks and never to the same quadrant twice in a row', () => {
    const run = new Run('enrage');
    for (let i = 0; i < 200; i++) run.tick();
    const stares = run.frames.filter(({ tick }) => tick >= 16 && tick % 8 === 0).map(({ fight }) => fight.stare);
    expect(stares).toHaveLength(24);
    for (const [i, stare] of stares.entries()) if (i > 0) expect(stare).not.toBe(stares[i - 1]);
    expect(new Set(stares).size).toBe(4);
    expect(hitsOf(run, 'Xarpus retaliation')).toEqual([]);
  });

  it('answers an attack from the stared quadrant only', () => {
    const run = new Run('enrage', BESIDE_NORTH);
    for (let i = 0; i < 120; i++) run.tick(undefined, { type: 'attackTarget', targetId: XARPUS_ID });
    const answered = run.frames.filter((frame) => says(frame, 'retaliates with a powerful attack'));
    expect(answered.length).toBeGreaterThan(0);
    for (const { fight, tick } of answered) {
      expect(fight.stare?.[0]).toBe('n');
      expect(hitsOf(run, 'Xarpus retaliation').some((hit) => hit.tick === tick + 1)).toBe(true);
    }
    for (const { baseDamage } of hitsOf(run, 'Xarpus retaliation')) {
      expect(baseDamage).toBeGreaterThanOrEqual(50);
      expect(baseDamage).toBeLessThanOrEqual(75);
    }
    for (const [stare, tile] of Object.entries(opposite)) {
      expect(isInQuadrant(tile, stare as XarpusQuadrant)).toBe(false);
      expect(isInQuadrant([34, 35], stare as XarpusQuadrant)).toBe(true);
    }
  });

  it.each([
    ['whip', WHIP, 1],
    ['scythe', SCYTHE, 3],
  ])('answers every hitsplat of a %s attack', (_, weapon, hitsplats) => {
    const run = new Run('enrage', BESIDE_NORTH, 7, undefined, weapon);
    for (let i = 0; i < 80; i++) run.tick(undefined, { type: 'attackTarget', targetId: XARPUS_ID });
    const answered = run.frames.slice(0, -1).filter((frame) => says(frame, 'retaliates with a powerful attack'));
    expect(answered.length).toBeGreaterThan(0);
    for (const { tick } of answered)
      expect(hitsOf(run, 'Xarpus retaliation').filter((hit) => hit.tick === tick + 1)).toHaveLength(hitsplats);
  });

  it.each([
    // A recorded solo attack from [34, 40] drew a 60-cycle flight that hit 3 ticks later.
    [[34, 40], [34, 40], 60, 3],
    [[34, 39], [34, 39], 30, 2],
    // Running in from 5 tiles, he answers the tile attacked from.
    [[34, 40], [34, 38], 25, 1],
  ] as [
    Coordinate,
    Coordinate,
    number,
    number,
  ][])('answers an attack from %j made at %j with a %i-cycle flight that hits %i ticks later', (from, at, cycles, ticks) => {
    for (let seed = 1; seed < 40; seed++) {
      const run = new Run('enrage', from, seed, undefined, WHIP);
      const player = run.engine['worldState'].getPlayer();
      if (!player) throw new Error('expected a player');
      player.equipmentStats = { ...player.equipmentStats, attackSpeed: 4, attackRange: Math.abs(at[1] - 35) - 2 };
      run.until(({ fight }) => fight.stare !== undefined);
      if (run.frames[run.frames.length - 1].fight.stare?.[0] !== 'n') continue;
      const { tick, ...frame } = run.tick(undefined, { type: 'attackTarget', targetId: XARPUS_ID });
      expect(frame.state.playerPosition).toEqual(at);
      const batch = frame.events
        .filter(isEncounterVisualEvent)
        .find(({ projectiles }) => projectiles[0]?.startHeight === 350);
      expect(batch?.projectiles[0].endDelayCycles).toBe(cycles);
      expect(batch?.graphics).toEqual([expect.objectContaining({ spotAnimId: XARPUS_SPOTS.splash, delayCycles: 0 })]);
      for (let i = 0; i < 6; i++) run.tick();
      expect(hitsOf(run, 'Xarpus retaliation')[0].tick).toBe(tick + ticks);
      return;
    }
    throw new Error('he never stared north first');
  });

  it('dies into his death form, clears the floor and ends in victory', () => {
    const run = new Run('base', BESIDE_NORTH);
    const attack: EngineAction = { type: 'attackTarget', targetId: XARPUS_ID };
    run.until(({ state }) => boss(state) !== undefined);
    run.tick(undefined, { type: 'setBossHp', hp: 100 });
    let killed: Frame | undefined;
    for (let i = 0; i < 1500 && run.engine.getState().encounterOutcome.phase !== 'victory'; i++) {
      const frame = run.tick(undefined, attack);
      if (!killed && boss(frame.state)?.alive === false) killed = frame;
    }
    expect(run.frames.some((frame) => says(frame, 'Xarpus begins to stare intently.'))).toBe(true);
    const deathCues = run.frames.filter(({ events }) =>
      events.some((event) => event.type === XARPUS_SOUND_EVENT && 'sound' in event && event.sound === 'death'),
    );
    expect(deathCues.map(({ tick }) => tick)).toEqual([killed?.tick]);
    // One hit sound for each hitsplat, misses included.
    const hitSounds = run.frames.flatMap(({ events }) => events.filter(({ type }) => type === XARPUS_HIT_SOUND_EVENT));
    const hitsOnHim = run.engine.getState().damageHistory.filter(({ targetId }) => targetId === XARPUS_ID);
    expect(hitsOnHim.some(({ effectiveDamage }) => effectiveDamage === 0)).toBe(true);
    expect(hitSounds).toHaveLength(hitsOnHim.length);
    const last = run.frames[run.frames.length - 1];
    expect(last.state.encounterOutcome).toMatchObject({ phase: 'victory', primaryActorId: XARPUS_ID });
    expect(last.tick).toBe((killed?.tick ?? 0) + 4);
    expect(last.visuals.pools).toEqual([]);
    expect(last.state.npcs).toEqual([]);
  });
});

describe('Xarpus practice hitpoints', () => {
  const advance = (run: Run, to: number) => {
    while (run.engine.getState().currentTick < to) run.tick();
  };
  const jumpToBase: EngineAction = {
    type: 'encounterCommand',
    command: { encounter: 'xarpus', type: 'jump-to-phase', phase: 'base' },
  };

  it('cannot be changed until he gets up', () => {
    const run = new Run();
    advance(run, 4);
    expect(run.engine.setBossHp(0)).toBe(0);
    expect(run.engine.getState().npcs[0]).toMatchObject({ id: XARPUS_FEEDING_ID, hp: 3750, alive: true });
    advance(run, 8);
    expect(run.engine.setBossHp(2000)).toBe(2000);
  });

  it('set to 0, end the acid in flight and leave his death form', () => {
    const run = new Run('base', FAR_SOUTH, 7, false);
    advance(run, 22);
    run.engine.setBossHp(0);
    expect(run.tick().state.npcs).toEqual([expect.objectContaining({ id: XARPUS_DEATH_FORM_ID })]);
    advance(run, 26);
    expect(hitsOf(run, 'Xarpus acid splash')).toEqual([]);
    expect(run.engine.getState()).toMatchObject({ npcs: [], encounterOutcome: { phase: 'victory' } });
  });

  it('set to 0 and followed by a phase jump, do not end the new fight', () => {
    const run = new Run('enrage');
    advance(run, 5);
    run.engine.setBossHp(0);
    run.tick(undefined, jumpToBase);
    for (let i = 0; i < 12; i++) run.tick();
    expect(run.engine.getState().encounterOutcome.phase).toBe('active');
    expect(boss(run.engine.getState())).toMatchObject({ hp: 3750, alive: true });
  });
});

describe('Xarpus floor', () => {
  it('keeps his four corner tiles open and the rest of his 5 by 5 closed', () => {
    expect(XARPUS_OPEN_TILES).toHaveLength(204);
    expect(isUnderXarpus([32, 33])).toBe(false);
    expect(isUnderXarpus([33, 33])).toBe(true);
  });

  it('turns a pool by where it lies from his centre, his own row to the north-east or south-west', () => {
    const rotations = (tiles: Coordinate[]) => tiles.map(poolRotation);
    expect(
      rotations([
        [37, 39],
        [31, 39],
        [31, 31],
        [37, 31],
      ]),
    ).toEqual([3, 2, 1, 0]);
    // Due east, west, north and south, as four raid captures show them.
    expect(
      rotations([
        [37, 35],
        [28, 35],
        [34, 38],
        [34, 32],
      ]),
    ).toEqual([3, 1, 3, 0]);
  });

  it('draws each pool as a floor object on level 1', () => {
    const run = new Run();
    const { state } = run.until(({ visuals }) => visuals.pools.length > 0);
    const specs = new XarpusSceneObjectController().update({ state } as never);
    expect(specs[0]).toMatchObject({
      id: 'xarpus-pool-34-29-23',
      classification: 'groundDecal',
      data: { locId: 32744, modelType: 22, rotation: 0, level: 1 },
    });
  });
});
