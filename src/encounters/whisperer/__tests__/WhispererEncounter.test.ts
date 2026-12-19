import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canShowNpcHealthBar } from '../../../core/actors/NpcActor';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { ENCOUNTER_VISUAL_EVENT, type EncounterVisualEvent } from '../../../core/events/encounterVisual';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { BLACKSTONE_FRAGMENT_ITEM_ID, GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID } from '../../../data/itemIds';
import { SOUL_NPC_ID, SOUL_SHADOW_NPC_ID } from '../../../npcs/whisperer/adds';
import { WHISPERER_ID, WHISPERER_TENTACLE_NPC_ID } from '../../../npcs/whisperer/whisperer';
import { createEmptyInventory } from '../../../types/inventory';
import type { Coordinate } from '../../../types/simulation';
import type { WhispererCommand } from '../commands';
import {
  BARRIER_LOC_ID,
  BARRIER_SHADOW_LOC_ID,
  BARRIER_TILES,
  COLUMN_LAYOUTS,
  COLUMN_TILES,
  DEATH_TICKS,
  ENRAGE_FIRST_SHOT_TICKS,
  ENRAGE_HP,
  FIRST_VOLLEY_DELAY_TICKS,
  LEECH_DAMAGE,
  SCREECH_DAMAGE,
  SCREECH_EVERY_TICKS,
  SCREECH_FIRST_TICKS,
  SCREECH_REACH_TICKS,
  SCREECH_SHOT_TICKS,
  SCREECH_TILE,
  SEEDS_FAIL_HIT_TICKS,
  SEEDS_FAIL_MAX_DAMAGE,
  SEEDS_TICKS,
  SHOT_IMPACT_TICKS,
  SOULS_FAIL_DAMAGE,
  SPECIAL_SPOTANIMS,
  TENTACLE_DAMAGE,
  TENTACLE_DISTANCE,
  TENTACLE_LASH_DELAY_CYCLES,
  TENTACLE_LIFE_TICKS,
  VOLLEY_INTERVAL_TICKS,
  WHISPERER_SPOTANIMS,
  WHISPERER_TILE,
} from '../constants';
import { WHISPERER_START_PHASE_KEY } from '../controls';
import { WHISPERER_SETUP_NOTES, withFragment } from '../fragment';
import { WHISPERER_RENDER_CONFIG } from '../renderConfig';
import { columnHitpoints, isBehindColumn, Screech } from '../specials/screech';
import { CorruptedSeeds, SEED_PATTERNS } from '../specials/seeds';
import { dealSouls } from '../specials/souls';
import type { SpecialFight } from '../specials/special';
import { tentacleSpots } from '../tentacles';
import { volleyPattern, volleyStyles } from '../volley';
import { isInMeleeReach, protectedMeleeDamage, WhispererEncounter } from '../WhispererEncounter';
import { AWAKENED_CHARGE, AWAKENED_COLUMNS, AWAKENED_COVER, AWAKENED_INSANITY } from './fixtures/awakenedCapture';
import { RisingWhisperer } from './fixtures/risingWhisperer';
import { CAPTURE_CHARGE, CAPTURE_COVER } from './fixtures/whispererCapture';

let arena: ReturnType<typeof getArenaConfig>;
let unbounded: boolean;
beforeEach(() => {
  arena = getArenaConfig();
  unbounded = getArenaAllowUnboundedFallback();
  setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: null }, true);
});
afterEach(() => {
  setArenaConfig(arena, unbounded);
});

function start(phase = 'opening', startPos?: Coordinate, infiniteHealth = true, undisturbed = false) {
  const encounter = undisturbed ? new WhispererEncounter(7) : new RisingWhisperer(7);
  const engine = new SimulationEngine({
    encounter,
    mechanics: { infiniteHealth, [WHISPERER_START_PHASE_KEY]: phase },
    ...(startPos ? { startPos } : {}),
  });
  const cues: { tick: number; cue: EncounterVisualEvent }[] = [];
  const hits: { tick: number; source: string; style: string; damage: number }[] = [];
  const advance = (ticks: number, walk?: Coordinate) => {
    for (let i = 0; i < ticks; i++) {
      engine.advanceTick(walk ?? engine.getState().playerPosition);
      const state = engine.getState();
      for (const event of engine.getLastTickEvents()) {
        if (event.type === ENCOUNTER_VISUAL_EVENT) {
          cues.push({ tick: state.currentTick, cue: event as EncounterVisualEvent });
        }
      }
      for (const hit of state.damageHistory.filter(({ tick }) => tick === state.currentTick)) {
        hits.push({ tick: state.currentTick, source: hit.source, style: hit.attackType, damage: hit.baseDamage });
      }
    }
    return engine.getState();
  };
  return { engine, encounter, cues, hits, advance };
}

const shots = (cues: ReturnType<typeof start>['cues']) =>
  cues.flatMap(({ tick, cue }) => cue.projectiles.map(({ spotAnimId }) => ({ tick, spotAnimId })));

/** Ticks from a run's start to its first Screech blast. */
function blastTick(): number {
  const run = start('screech');
  let ticks = 0;
  for (; !run.cues.some(({ cue }) => cue.animations.some(({ clipId }) => clipId === 'screechBlast')); ticks++) {
    run.advance(1);
  }
  return ticks;
}

function snapshot(engine: SimulationEngine) {
  const encounter = engine.getState().encounter;
  if (encounter.kind !== 'whisperer') throw new Error('not the Whisperer');
  return encounter;
}
const whisperer = (engine: SimulationEngine) => snapshot(engine).state;
const FRAGMENT_SLOT = 27;
const fragment = (engine: SimulationEngine) => engine.getState().inventory[FRAGMENT_SLOT]?.id;
const clickFragment = (engine: SimulationEngine) => engine.queueItemAction(FRAGMENT_SLOT);
const seeds = (engine: SimulationEngine) => snapshot(engine).visuals.seeds;

describe('special layouts', () => {
  it('lays out each seed pattern, one seed a tile', () => {
    expect(SEED_PATTERNS.map((pattern) => pattern.filter(({ light }) => light).length)).toEqual([12, 16, 14, 14]);
    for (const pattern of SEED_PATTERNS) {
      expect(new Set(pattern.map(({ tile }) => tile.join())).size).toBe(pattern.length);
    }
  });

  it('covers only right behind a column', () => {
    expect(isBehindColumn([31, 31], [30, 28])).toBe(true);
    expect(isBehindColumn([31, 29], [30, 28])).toBe(false);
    expect(isBehindColumn([31, 32], [30, 28])).toBe(false);
  });

  it('deals columns that always leave a short run for the next blast', () => {
    const cover = ([x, y]: Coordinate) => [0, 1, 2, 3].map((i): Coordinate => [x + (i & 1), y + 2 + (i >> 1)]);
    const blocked = new Set(
      COLUMN_TILES.flatMap(([x, y]) => [0, 1, 2, 3].map((i) => `${x + (i & 1)},${y + (i >> 1)}`)),
    );
    /** Steps between the cover of two columns, round every column as if all still stood. */
    const stepsBetween = (from: Coordinate, to: Coordinate) => {
      const goal = new Set(cover(to).map(String));
      let reached = cover(from);
      const seen = new Set(reached.map(String));
      for (let steps = 0; steps < 40; steps++) {
        if (reached.some((tile) => goal.has(String(tile)))) return steps;
        reached = reached.flatMap(([x, y]) =>
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].flatMap(([dx, dy]): Coordinate[] => {
            const key = `${x + dx},${y + dy}`;
            if (seen.has(key) || blocked.has(key)) return [];
            seen.add(key);
            return [[x + dx, y + dy]];
          }),
        );
      }
      return Number.POSITIVE_INFINITY;
    };
    for (const hp of COLUMN_LAYOUTS) {
      // The weakest column that outlasts each blast; every column of 20 is gone after the first.
      const route = [40, 60, 80, 100].map((needed) => {
        expect(hp.filter((value) => value === needed)).toHaveLength(1);
        return COLUMN_TILES[hp.indexOf(needed)];
      });
      // Two tiles a tick, and a tick to react.
      for (const [index, tile] of route.slice(1).entries()) {
        expect(stepsBetween(route[index], tile)).toBeLessThanOrEqual(2 * (SCREECH_EVERY_TICKS - 1));
      }
    }
    expect(AWAKENED_COLUMNS.every((seen) => COLUMN_LAYOUTS.some((hp) => String(hp) === String(seen)))).toBe(true);
    const dealt = new Set(Array.from({ length: 40 }, mulberry32(1)).map((roll) => String(columnHitpoints(() => roll))));
    expect(dealt.size).toBe(COLUMN_LAYOUTS.length);
  });

  it('deals sixteen souls, four to each set', () => {
    const sets = dealSouls(() => 0.5);
    expect(['vita', 'oratio', 'sanitas', 'mors'].map((set) => sets.filter((dealt) => dealt === set).length)).toEqual([
      4, 4, 4, 4,
    ]);
  });
});

describe('volley patterns', () => {
  it('advances after the second and the seventh special', () => {
    expect([0, 1, 2, 6, 7, 8].map(volleyPattern)).toEqual([
      'grouped',
      'grouped',
      'sandwiched',
      'sandwiched',
      'alternating',
      'alternating',
    ]);
  });

  it('mixes five shots by pattern, either style first', () => {
    const letters = (pattern: Parameters<typeof volleyStyles>[0]) =>
      volleyStyles(pattern, 'range')
        .map((style) => (style === 'range' ? 'R' : 'M'))
        .join('');
    expect(letters('grouped')).toBe('RRMMM');
    expect(letters('sandwiched')).toBe('RMMRR');
    expect(letters('alternating')).toBe('RMRMR');
    expect(volleyStyles('grouped', 'magic')).toEqual(['magic', 'magic', 'range', 'range', 'range']);
  });
});

describe('tentacles', () => {
  it('raises seven, four tiles out, each lashing onto the player’s tile and facing it', () => {
    const spots = tentacleSpots([20, 30], () => 0);
    expect(spots).toHaveLength(7);
    for (const { center, path } of spots) {
      expect(Math.max(Math.abs(center[0] - 20), Math.abs(center[1] - 30))).toBe(TENTACLE_DISTANCE);
      expect(path.at(-1)).toEqual([20, 30]);
    }
    const east = spots.find(({ center }) => center[0] === 24 && center[1] === 30);
    const south = spots.find(({ center }) => center[0] === 20 && center[1] === 26);
    expect(east?.facing).toBe(512);
    expect(south?.facing).toBe(1024);
  });
});

describe('tentacle formations', () => {
  it('raises the two rows only from the fourth special on, off the side she stands on', () => {
    const shape = (phase: string, startPos?: Coordinate) => {
      const { engine, encounter, advance } = start(phase, startPos);
      const seen = new Set<string>();
      for (let i = 0; i < 90; i++) {
        // Held at its health: no special comes.
        Object.assign(encounter, { specialsUsed: phase === 'opening' ? 3 : 4 });
        const tentacles = advance(1).npcs.filter((npc) => npc.npcTypeId === WHISPERER_TENTACLE_NPC_ID);
        if (tentacles.length === 0) continue;
        const [px, py] = engine.getState().playerPosition;
        const at = tentacles.map(({ position: [x, y] }) => [x + 1 - px, y + 1 - py]);
        if (at.some(([x, y]) => Math.abs(x) === 1 || Math.abs(y) === 1)) {
          seen.add(at.every(([, y]) => Math.abs(y) === 4) ? 'north-south' : 'east-west');
        } else seen.add('ring');
      }
      return [...seen].sort();
    };
    expect(shape('opening', [32, 43])).toEqual(['ring']);
    expect(shape('late', [32, 43])).toEqual(['north-south', 'ring']);
    expect(shape('late', [32, 37])).toEqual(['east-west', 'ring']);
  });
});

describe('WhispererEncounter', () => {
  it('fires one shot a tick, five to a volley, every ten ticks', () => {
    const { cues, advance } = start();
    advance(25);
    const ticks = shots(cues).map(({ tick }) => tick);
    const first = ticks[0];
    expect(ticks).toEqual(
      [0, 1, 2, 3, 4].flatMap((i) => [first + i, first + VOLLEY_INTERVAL_TICKS + i]).sort((a, b) => a - b),
    );
    const ids = new Set(shots(cues).map(({ spotAnimId }) => spotAnimId));
    expect(ids).toEqual(new Set([WHISPERER_SPOTANIMS.ranged, WHISPERER_SPOTANIMS.magic]));
  });

  it('lands shots after their flight, raises tentacles that hit a standing player once, and removes them', () => {
    const { cues, hits, advance } = start();
    let risen: number | undefined;
    for (let i = 0; i < 18; i++) {
      const state = advance(1);
      const tentacles = state.npcs.filter((npc) => npc.npcTypeId === WHISPERER_TENTACLE_NPC_ID);
      if (tentacles.length > 0) risen ??= state.currentTick;
      if (risen !== undefined && state.currentTick >= risen + TENTACLE_LIFE_TICKS) expect(tentacles).toEqual([]);
    }
    expect(risen).toBeDefined();
    expect(hits.filter(({ source }) => source === 'Shadow tentacle')).toMatchObject([{ damage: TENTACLE_DAMAGE }]);
    const boss = hits.filter(({ source }) => source !== 'Shadow tentacle');
    expect(boss[0].tick).toBe(shots(cues)[0].tick + SHOT_IMPACT_TICKS);
  });

  it('raises its tentacles after the last of the five shots, so that they lash as it lands', () => {
    const { cues, advance } = start();
    advance(FIRST_VOLLEY_DELAY_TICKS + VOLLEY_INTERVAL_TICKS - 1);
    const rise = cues.find(({ cue }) =>
      cue.graphics.some(({ spotAnimId }) => spotAnimId === WHISPERER_SPOTANIMS.tentacleRise),
    );
    const lands = (shots(cues).at(-1)?.tick ?? 0) + SHOT_IMPACT_TICKS;
    expect(shots(cues)).toHaveLength(5);
    expect((rise?.tick ?? 0) + TENTACLE_LASH_DELAY_CYCLES / 30).toBe(lands);
  });

  it('skips the tentacles that would stand outside the arena', () => {
    const inside = Array.from({ length: 20 }, (_, x) => Array.from({ length: 20 }, (_, y) => `${21 + x},${28 + y}`));
    // Two tiles from the wall at x 40: the three tentacles to the east would stand past it.
    const { engine, advance } = start('opening', [38, 40]);
    // After the start, which installs the encounter's own.
    setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: new Set(inside.flat()) }, false);
    let xs: number[] = [];
    while (xs.length === 0 && engine.getState().currentTick < 25) {
      xs = advance(1)
        .npcs.filter((npc) => npc.npcTypeId === WHISPERER_TENTACLE_NPC_ID)
        .map(({ position }) => position[0] + 1);
    }
    expect(xs.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...xs)).toBe(38);
  });

  it('cuts a volley short to melee a player who runs beside her, the same hit on consecutive ticks', () => {
    const { cues, hits, advance } = start();
    advance(4);
    advance(8, [WHISPERER_TILE[0] + 1, WHISPERER_TILE[1] + 3]);
    const fired = shots(cues).length;
    expect(fired).toBeLessThan(5);
    const [first, second] = hits.filter(({ style }) => style === 'melee');
    expect(second).toMatchObject({ tick: first.tick + 1, damage: first.damage });
    expect(first.damage).toBeGreaterThanOrEqual(50);
    expect(first.damage).toBeLessThanOrEqual(72);
  });

  it('reaches her footprint and the tiles beside it, not the corners', () => {
    expect(isInMeleeReach([32, 33], WHISPERER_TILE)).toBe(true);
    expect(isInMeleeReach([32, 35], WHISPERER_TILE)).toBe(true);
    expect(isInMeleeReach([34, 35], WHISPERER_TILE)).toBe(false);
    expect([protectedMeleeDamage(50), protectedMeleeDamage(72)]).toEqual([37, 52]);
  });

  it('heals at 0 into the enrage, and wins after the second kill', () => {
    const { engine, cues, hits, advance } = start();
    advance(12);
    engine.setBossHp(0);
    const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
    advance(1);
    expect(boss()).toMatchObject({ alive: false, hp: 0 });
    advance(1);
    expect(boss()).toMatchObject({ alive: true, hp: ENRAGE_HP });
    expect(engine.getLastTickEvents()).toContainEqual(expect.objectContaining({ cue: 'enrageHeal' }));
    const pulled = advance(4);
    expect(whisperer(engine)).toMatchObject({ enraged: true, shadowRealm: true });
    expect(pulled.npcs.find(({ id }) => id === WHISPERER_ID)).toMatchObject({ alive: true, hp: ENRAGE_HP });
    cues.length = 0;
    advance(9);
    const fired = shots(cues);
    expect(fired.slice(0, 4).map(({ spotAnimId }) => spotAnimId)).toEqual([
      WHISPERER_SPOTANIMS.magic,
      WHISPERER_SPOTANIMS.ranged,
      WHISPERER_SPOTANIMS.magic,
      WHISPERER_SPOTANIMS.ranged,
    ]);
    expect(fired[1].tick - fired[0].tick).toBe(2);
    const tentacles = () => engine.getState().npcs.filter((npc) => npc.npcTypeId === WHISPERER_TENTACLE_NPC_ID).length;
    expect(tentacles()).toBeGreaterThan(0);
    engine.setBossHp(0);
    const died = engine.getState().currentTick;
    hits.length = 0;
    // The tentacles already up finish, harmless, and the player leaves the Shadow Realm as she goes.
    advance(1);
    expect(tentacles()).toBeGreaterThan(0);
    const realms: [number, boolean, boolean][] = [];
    while (engine.getState().currentTick < died + DEATH_TICKS) {
      advance(1);
      const { shadowRealm, crossing } = whisperer(engine);
      realms.push([engine.getState().currentTick - died, shadowRealm, crossing]);
    }
    expect(realms.slice(-3)).toEqual([
      [DEATH_TICKS - 2, true, false],
      [DEATH_TICKS - 1, true, true],
      [DEATH_TICKS, false, false],
    ]);
    expect(tentacles()).toBe(0);
    expect(hits.filter(({ source }) => source === 'Shadow tentacle')).toEqual([]);
    expect(advance(1).encounterOutcome?.phase).toBe('victory');
  });

  it('opens in the enrage when asked', () => {
    const { engine, cues, advance } = start('enrage');
    advance(ENRAGE_FIRST_SHOT_TICKS);
    expect(whisperer(engine)).toMatchObject({ enraged: true, shadowRealm: true });
    expect(shots(cues)).toHaveLength(1);
  });

  it('screeches five times: cover saves the player and costs its column', () => {
    const [cx, cy] = COLUMN_TILES[3];
    const { engine, hits, advance } = start('screech', [cx, cy + 2], false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 6);
    expect(whisperer(engine)).toMatchObject({ special: 'screech', fragmentReady: true });
    const columns = () => engine.getState().npcs.filter(({ id }) => id.startsWith('whisperer-column'));
    expect(columns()).toHaveLength(COLUMN_TILES.length);
    expect(engine.getState().npcs.find(({ id }) => id === WHISPERER_ID)?.position).toEqual(SCREECH_TILE);
    advance(14);
    expect(columns().some(({ position }) => position[0] === cx && position[1] === cy)).toBe(false);
    expect(hits).toEqual([]);
    expect(whisperer(engine)).toMatchObject({ sanity: 100, fragmentReady: false });
    advance(6);
    expect(hits).toMatchObject([{ source: 'Screech', damage: SCREECH_DAMAGE }]);
    expect(whisperer(engine).sanity).toBe(100 - SCREECH_DAMAGE);
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), infiniteHealth: true });
    advance(30);
    expect(columns()).toEqual([]);
    expect(whisperer(engine).special).toBeNull();
  });

  it('breaks the column the player stood behind as the blast’s tick ended, as recorded', () => {
    const tiles = (engine: SimulationEngine) =>
      engine
        .getState()
        .npcs.filter(({ id, hp }) => id.startsWith('whisperer-column') && hp > 0)
        .map(({ position }) => String(position));
    const toBlast = (run: ReturnType<typeof start>) => {
      while (!run.cues.some(({ cue }) => cue.animations.some(({ clipId }) => clipId === 'screechBlast')))
        run.advance(1);
    };
    const blastAge = blastTick();
    const recorded = [...CAPTURE_COVER.map((seen) => ({ ...seen, before: seen.blast, shot: 1 })), ...AWAKENED_COVER];
    for (const { before, blast, next, column, shot } of recorded) {
      const run = start('screech', [...before], false);
      run.advance(blastAge - 1);
      run.advance(1, [...blast]);
      const tick = run.engine.getState().currentTick;
      expect(run.cues.at(-1)).toMatchObject({ tick });
      run.advance(shot, [...next]);
      const aimed = run.cues.filter(({ cue }) => cue.projectiles.some(({ spotAnimId }) => spotAnimId === 2471));
      expect(aimed).toMatchObject([
        { tick: tick + shot, cue: { projectiles: [{ target: { kind: 'tile', position: column } }] } },
      ]);
      expect(tiles(run.engine)).toContain(String(column));
      run.advance(SCREECH_SHOT_TICKS, [...next]);
      expect(tiles(run.engine)).not.toContain(String(column));
      expect(run.hits).toEqual([]);
    }
    const run = start('screech', undefined, false);
    toBlast(run);
    const tick = run.engine.getState().currentTick;
    run.advance(SCREECH_REACH_TICKS + SCREECH_SHOT_TICKS);
    expect(run.hits).toMatchObject([{ tick: tick + SCREECH_REACH_TICKS, damage: SCREECH_DAMAGE }]);
  });

  it('hits a player who steps into cover only after the blast’s tick', () => {
    const run = start('screech', [35, 29], false);
    run.advance(blastTick());
    run.advance(3, [36, 29]);
    expect(run.engine.getState().playerPosition).toEqual([36, 29]);
    expect(run.hits).toMatchObject([{ source: 'Screech', damage: SCREECH_DAMAGE }]);
  });

  it('keeps a broken column’s tiles blocked until it is gone', () => {
    const special = new Screech();
    const at = (tick: number) =>
      ({
        ctx: {
          tick,
          playerPos: [33, 30],
          spawnNpc() {},
          despawnNpc() {},
          tickEvents: { emit() {} },
          world: { getNpc: () => null },
        },
        boss: { id: WHISPERER_ID, position: [...SCREECH_TILE], size: 3 },
        random: () => 0,
        shadowRealm: false,
        damages: [],
        closeFragment() {},
      }) as unknown as SpecialFight;
    special.start(at(0));
    const blocked: boolean[] = [];
    for (let age = 1; age <= SCREECH_FIRST_TICKS + 3; age++) {
      special.step(age, at(age));
      blocked.push(special.blockers().some((tile) => String(tile) === '33,28'));
    }
    expect(blocked.slice(-4)).toEqual([true, true, true, false]);
  });

  it('breaks the column the player was behind as the blast left, not the one they run to', () => {
    const { engine, cues, hits, advance } = start('screech', [33, 31], false);
    const standing = () =>
      engine
        .getState()
        .npcs.filter(({ id, hp }) => id.startsWith('whisperer-column') && hp > 0)
        .map(({ position }) => String(position));
    while (!cues.some(({ cue }) => cue.animations.some(({ clipId }) => clipId === 'screechBlast'))) advance(1);
    const aimed = () => cues.flatMap(({ cue }) => cue.projectiles).map(({ target }) => target);
    const before = aimed().length;
    // One tile west is behind the next column.
    advance(1, [31, 31]);
    expect(engine.getState().playerPosition).toEqual([31, 31]);
    expect(aimed().slice(before)).toEqual([{ kind: 'tile', position: [33, 28] }]);
    const next = engine.getState().npcs.find(({ position }) => String(position) === '30,28')!.hp;
    advance(1, [31, 31]);
    expect(standing()).not.toContain('33,28');
    expect(hits).toEqual([]);
    expect(next - (engine.getState().npcs.find(({ position }) => String(position) === '30,28')?.hp ?? 0)).toBe(20);
  });

  it('counts a special down on a charge bar, as recorded', () => {
    for (const { total, left, fills } of [...Object.values(CAPTURE_CHARGE), ...Object.values(AWAKENED_CHARGE)]) {
      for (const [index, fill] of fills.entries()) {
        expect(Math.abs((80 * (left - index)) / total - fill)).toBeLessThan(1);
      }
    }
    const lengths = {
      seeds: AWAKENED_CHARGE.seeds.total,
      screech: CAPTURE_CHARGE.screech.total,
      souls: AWAKENED_CHARGE.souls.total,
    };
    for (const [phase, length] of Object.entries(lengths)) {
      const { engine, advance } = start(phase, [32, 45]);
      const bar = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID)?.chargeBar;
      while (!bar()) advance(1);
      const shown: unknown[] = [];
      for (let next = bar(); next; next = bar()) {
        shown.push(next);
        advance(1);
      }
      expect(shown, phase).toEqual(
        Array.from({ length }, (_, index) => ({ remaining: length - index, total: length })),
      );
    }
  });

  it('colors the souls by their set, in the type that shows it', () => {
    const { engine, advance } = start('souls');
    advance(FIRST_VOLLEY_DELAY_TICKS + 5);
    const souls = engine.getState().npcs.filter(({ id }) => id.startsWith('whisperer-soul'));
    const count = (variant: string) => souls.filter(({ modelVariant }) => modelVariant === variant).length;
    expect(['vita', 'oratio', 'sanitas', 'mors'].map(count)).toEqual([4, 4, 4, 4]);
    const recolored = WHISPERER_RENDER_CONFIG.preloadNpcTypes?.filter(({ recolors }) => recolors);
    expect(recolored?.map(({ npcTypeId }) => npcTypeId)).toEqual([SOUL_SHADOW_NPC_ID]);
  });

  it('gives a loadout the fragment, in the last free slot, and warns when it has none', () => {
    const anglerfish = { id: 13441 };
    const given = withFragment([...Array.from({ length: 26 }, () => anglerfish), null, anglerfish]);
    expect(given[26]).toEqual({ id: BLACKSTONE_FRAGMENT_ITEM_ID });
    expect(withFragment(given)).toEqual(given);
    const glowing = [...given];
    glowing[26] = { id: GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID };
    expect(withFragment(glowing)).toEqual(given);
    const full = Array.from({ length: 28 }, () => anglerfish);
    // A full one gives up its last double, here the 28th slot, then with a lone item there the 27th.
    expect(withFragment(full)[27]).toEqual({ id: BLACKSTONE_FRAGMENT_ITEM_ID });
    const pouchLast = [...full.slice(0, 27), { id: 12791 }];
    expect(withFragment(pouchLast).slice(26)).toEqual([{ id: BLACKSTONE_FRAGMENT_ITEM_ID }, { id: 12791 }]);
    const warns = (inventory: typeof given) =>
      WHISPERER_SETUP_NOTES.some((note) => note.applies({ equipment: {}, inventory, modifiers: {} }));
    expect([full, given, createEmptyInventory()].map(warns)).toEqual([true, false, false]);
  });

  it('swaps realms on a click of the fragment, only while it glows', () => {
    const { engine, advance } = start('screech');
    expect(fragment(engine)).toBe(BLACKSTONE_FRAGMENT_ITEM_ID);
    clickFragment(engine);
    advance(1);
    expect(whisperer(engine).shadowRealm).toBe(false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 5);
    expect(fragment(engine)).toBe(GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID);
    for (const shadowRealm of [true, false]) {
      clickFragment(engine);
      advance(1);
      expect(whisperer(engine).shadowRealm).toBe(!shadowRealm);
      advance(1);
      expect(whisperer(engine).shadowRealm).toBe(shadowRealm);
    }
    advance(14);
    expect(whisperer(engine).fragmentReady).toBe(false);
    expect(fragment(engine)).toBe(BLACKSTONE_FRAGMENT_ITEM_ID);
  });

  it('never leaves the player behind when a special ends on the tick of the click', () => {
    const { engine, advance } = start('souls');
    // The souls are cast a tick early and pulse 3 later; the chant ends 37 ticks after the cast.
    advance(FIRST_VOLLEY_DELAY_TICKS + 3 + 31);
    while (whisperer(engine).fragmentReady) {
      clickFragment(engine);
      advance(1);
    }
    advance(8);
    expect(whisperer(engine)).toMatchObject({ special: null, shadowRealm: false });
  });

  it('takes less during a special, by the tick a hit was launched and the realm the player was in then', () => {
    const { engine, encounter, advance } = start('seeds');
    const tick = () => engine.getState().currentTick;
    const target = encounter.createNpcs()[0];
    const dealt = (launchTick: number) => {
      const hit = {
        target,
        style: 'magic',
        attackKind: 'magic_shadow',
        damage: 100,
        accurate: true,
        launchTick,
      } as const;
      return encounter.getEngineRules().resolveTargetHitDamage?.(hit, {} as never);
    };
    while (!whisperer(engine).special) advance(1);
    const began = tick();
    while (!whisperer(engine).fragmentReady) advance(1);
    clickFragment(engine);
    advance(2);
    const crossed = tick();
    expect(whisperer(engine).shadowRealm).toBe(true);
    while (whisperer(engine).special) advance(1);
    const ended = tick();
    // Recorded: a hit fired before her teleport and landing in the special is full. The end's tick is question 8's.
    for (const [launchTick, damage] of [
      [began - 1, 100],
      [began, 30],
      [crossed - 1, 30],
      [crossed, 40],
      [ended - 1, 40],
      [ended, 100],
    ]) {
      expect(dealt(launchTick), `launched on ${launchTick}`).toMatchObject({ kind: 'damage', damage });
    }
  });

  it('shows the column hitpoints only in the Shadow Realm', () => {
    const { engine, advance } = start('screech');
    const bars = () =>
      engine.getState().npcs.filter((npc) => npc.id.startsWith('whisperer-column') && canShowNpcHealthBar(npc, 0))
        .length;
    advance(FIRST_VOLLEY_DELAY_TICKS + 7);
    expect(bars()).toBe(0);
    clickFragment(engine);
    advance(2);
    expect(bars()).toBe(COLUMN_TILES.length);
  });

  it('restores sanity for a clean run over the light seeds, seen only in the Shadow Realm', () => {
    const { engine, hits, advance } = start('seeds', [32, 41], false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 6);
    const light = seeds(engine).filter((seed) => seed.light);
    expect(light.length).toBeGreaterThan(0);
    clickFragment(engine);
    advance(4);
    expect(whisperer(engine)).toMatchObject({ shadowRealm: true, sanity: 96 });
    const [x, y] = light[0].tile;
    advance(8, [x, y]);
    expect(seeds(engine).some(({ tile }) => tile[0] === x && tile[1] === y)).toBe(false);
    advance(20);
    expect(hits.filter(({ source }) => source === 'Shadow leeches')).toMatchObject([{ damage: SEEDS_FAIL_MAX_DAMAGE }]);
    expect(whisperer(engine)).toMatchObject({ special: null, shadowRealm: false });
  });

  it('keeps sanity full while Infinite Health is on, and fills it when it is turned on mid-fight', () => {
    const { engine, advance } = start('seeds', [32, 41], false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 6);
    clickFragment(engine);
    advance(6);
    expect(whisperer(engine)).toMatchObject({ shadowRealm: true });
    expect(whisperer(engine).sanity).toBeLessThan(100);
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), infiniteHealth: true });
    for (let i = 0; i < 8; i++) {
      advance(1);
      expect(whisperer(engine).sanity).toBe(100);
    }
  });

  it('wears the player down at no sanity, doubling every 2 ticks up to 160, never at once', () => {
    const { encounter, hits, advance } = start('opening', [32, 45], false);
    Object.assign(encounter, { sanity: 0 });
    advance(10);
    const insanity = hits.filter(({ source }) => source === 'Insanity');
    // The run's first tick finds it empty.
    const seen = insanity.map(({ tick, damage }) => [tick - 1, damage]);
    expect(seen.slice(0, 2)).toEqual(AWAKENED_INSANITY);
    expect(seen.slice(2)).toEqual([
      [7, 40],
      [9, 80],
    ]);
  });

  it('hurts by the light seeds left when the time runs out, up to the most', () => {
    const failWith = (left: number) => {
      const special = new CorruptedSeeds();
      const later: unknown[] = [];
      const fight = {
        ctx: { tickEvents: { emit() {} }, world: { getPlayer: () => null }, playerPos: [0, 0] },
        boss: { id: WHISPERER_ID },
        random: () => 0,
        shadowRealm: false,
        damages: [],
        hitLater: (ticks: number, { baseDamage }: { baseDamage: unknown }) => later.push([ticks, baseDamage]),
        say() {},
      };
      const as = (playerPos: readonly number[]) =>
        ({ ...fight, ctx: { ...fight.ctx, playerPos } }) as unknown as SpecialFight;
      special.start(as([0, 0]));
      const light = special.seeds().filter((seed) => seed.light);
      for (const { tile } of light.slice(left)) special.step(1, as(tile));
      expect(special.step(SEEDS_TICKS, as([0, 0]))).toBe(true);
      return later;
    };
    expect(failWith(2)).toEqual([[SEEDS_FAIL_HIT_TICKS, 2 * LEECH_DAMAGE]]);
    expect(failWith(10)).toEqual([[SEEDS_FAIL_HIT_TICKS, SEEDS_FAIL_MAX_DAMAGE]]);
  });

  it('waits as the Odd Figure until disturbed, then rises and throws the player back, as recorded', () => {
    const { engine, encounter, cues, advance } = start('opening', undefined, true, true);
    const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
    expect(engine.getState().playerPosition).toEqual([32, 46]);
    advance(30);
    expect(boss()).toMatchObject({ npcTypeId: 12203 });
    expect(cues).toEqual([]);
    const disturb = { kind: 'npcInteraction', targetId: WHISPERER_ID } as const;
    expect(engine.acceptsEncounterInput(disturb)).toBe(true);
    engine.applyAction({ type: 'npcInteraction', targetId: WHISPERER_ID });
    const arrived = vi.spyOn(encounter, 'onNpcInteraction');
    while (arrived.mock.calls.length === 0) advance(1);
    const { currentTick, playerPosition } = engine.getState();
    expect(playerPosition).toEqual([32, 35]);
    const moves: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      advance(1);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'player_forced_move') moves.push([event.sequenceId, event.to]);
      }
    }
    expect(moves).toEqual([
      [827, [32, 35]],
      [9799, [32, 38]],
    ]);
    const rise = currentTick + 2;
    expect(cues).toMatchObject([{ tick: rise, cue: { animations: [{ clipId: 'emerge' }] } }]);
    advance(3);
    expect(boss()?.npcTypeId).toBe(12203);
    advance(1);
    expect(boss()?.npcTypeId).toBe(12204);
    expect(engine.acceptsEncounterInput(disturb)).toBe(false);
    advance(10);
    expect(shots(cues)[0].tick).toBe(rise + FIRST_VOLLEY_DELAY_TICKS);
  });

  it('starts a debug attack on the undisturbed Odd Figure too', () => {
    const { engine, advance } = start('opening', undefined, true, true);
    advance(3);
    engine.queueEncounterCommand({ encounter: 'whisperer', type: 'trigger', attack: 'souls' });
    advance(1);
    expect(whisperer(engine).special).toBe('souls');
    expect(engine.getState().npcs.find(({ id }) => id === WHISPERER_ID)?.npcTypeId).toBe(12204);
  });

  it('settles a seed that comes up under the player on the next tick, as any step onto one', () => {
    const seedsUp = FIRST_VOLLEY_DELAY_TICKS + 20;
    const { dark, light } = (() => {
      const { engine, advance } = start('seeds', [32, 45], false);
      for (let i = 0; i < seedsUp && seeds(engine).length === 0; i++) advance(1);
      const tiles = (lit: boolean) => seeds(engine).filter((seed) => seed.light === lit);
      return { dark: tiles(false)[0].tile, light: tiles(true)[0].tile };
    })();
    for (const tile of [dark, light]) {
      const { engine, hits, advance } = start('seeds', [...tile], false);
      for (let i = 0; i < seedsUp && seeds(engine).length === 0; i++) advance(1);
      const { currentTick } = engine.getState();
      const stands = () => seeds(engine).some((seed) => String(seed.tile) === String(tile));
      expect(stands()).toBe(true);
      advance(1);
      expect(stands()).toBe(false);
      expect(hits.filter(({ source }) => source === 'Corrupted seed').map(({ tick }) => tick)).toEqual(
        tile === dark ? [currentTick + 1] : [],
      );
    }
  });

  it('hits for failed seeds a tick after the time runs out', () => {
    const { cues, hits, advance } = start('seeds', [32, 45], false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 40);
    const leeches = cues.find(({ cue }) =>
      cue.projectiles.some(({ spotAnimId }) => spotAnimId === SPECIAL_SPOTANIMS.leech),
    );
    expect(hits.filter(({ source }) => source === 'Shadow leeches')).toMatchObject([
      { tick: leeches!.tick + SEEDS_FAIL_HIT_TICKS, damage: SEEDS_FAIL_MAX_DAMAGE },
    ]);
  });

  it('starts any attack on a debug command, in place of whatever is under way', () => {
    const { engine, cues, advance } = start('opening', [32, 45]);
    const trigger = (attack: WhispererCommand['attack']) => {
      expect(engine.queueEncounterCommand({ encounter: 'whisperer', type: 'trigger', attack })).toBe(true);
      advance(1);
    };
    const used = whisperer(engine).specialsUsed;
    for (const special of ['screech', 'souls', 'seeds'] as const) {
      trigger(special);
      expect(whisperer(engine)).toMatchObject({ special, specialsUsed: used });
      advance(12);
      expect(whisperer(engine)).toMatchObject({ special, fragmentReady: true });
    }
    trigger('enrage');
    expect(whisperer(engine)).toMatchObject({ special: null, enraged: true });
    trigger('screech');
    expect(whisperer(engine)).toMatchObject({ special: 'screech', enraged: false, shadowRealm: false });
    trigger('tentacles');
    expect(whisperer(engine).special).toBe('screech');
    expect(engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === WHISPERER_TENTACLE_NPC_ID)).toBe(true);
    trigger('bind');
    expect(engine.getState().npcs.some(({ id }) => id.startsWith('whisperer-column'))).toBe(false);
    expect(cues.at(-1)?.cue.animations).toMatchObject([{ clipId: 'bind' }]);
    const before = shots(cues).length;
    trigger('volley');
    expect(shots(cues).length).toBeGreaterThan(before);
  });

  it('shows the sanity a hit takes as its own splat', () => {
    const { engine, advance } = start('seeds', [32, 45], false);
    const drains: number[] = [];
    for (let i = 0; i < FIRST_VOLLEY_DELAY_TICKS + 35; i++) {
      advance(1);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'hitsplat_spawned' && event.hitsplatType === 'sanity_drain')
          drains.push(Number(event.amount));
      }
    }
    expect(drains).toEqual([SEEDS_FAIL_MAX_DAMAGE]);
  });

  it('turns with the player, and its souls face it', () => {
    const { engine, advance } = start('souls');
    const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
    expect(boss()).toMatchObject({ facingAngle: 1024, combatTargetId: null });
    advance(FIRST_VOLLEY_DELAY_TICKS + 5);
    const soulAt = ([x, y]: Coordinate) =>
      engine
        .getState()
        .npcs.find(({ id, position }) => id.startsWith('whisperer-soul') && position[0] === x && position[1] === y);
    // Recorded at these tiles: 1420 and 191, read while turning to its centre to the nearest unit.
    expect(Math.abs((soulAt([24, 30])?.facingAngle ?? 0) - 1420)).toBeLessThanOrEqual(1);
    expect(Math.abs((soulAt([36, 39])?.facingAngle ?? 0) - 191)).toBeLessThanOrEqual(1);
    advance(3);
    expect(boss()?.combatTargetId).toBe('player');
  });

  it('lets souls be attacked only in the Shadow Realm, and punishes a chant left standing', () => {
    const { engine, hits, advance } = start('souls');
    advance(FIRST_VOLLEY_DELAY_TICKS + 5);
    const souls = () => engine.getState().npcs.filter(({ id }) => id.startsWith('whisperer-soul'));
    expect(souls()).toHaveLength(16);
    expect(souls().every(({ untargetable, npcTypeId }) => untargetable && npcTypeId === SOUL_NPC_ID)).toBe(true);
    clickFragment(engine);
    advance(2);
    expect(souls().every(({ untargetable, npcTypeId }) => !untargetable && npcTypeId === SOUL_SHADOW_NPC_ID)).toBe(
      true,
    );
    advance(37);
    expect(hits).toMatchObject([{ source: 'Soul Siphon' }]);
    expect(hits[0].damage).toBeGreaterThanOrEqual(SOULS_FAIL_DAMAGE[0]);
    expect(hits[0].damage).toBeLessThanOrEqual(SOULS_FAIL_DAMAGE[1]);
    expect(souls()).toEqual([]);
    expect(whisperer(engine).shadowRealm).toBe(false);
  });

  it('pays a failed chant out on both, takes 40 prayer and names the sets left', () => {
    const { engine, cues, advance } = start('souls', undefined, false);
    advance(FIRST_VOLLEY_DELAY_TICKS + 5);
    clickFragment(engine);
    advance(2);
    const chants = () => cues.filter(({ cue }) => cue.animations.some(({ clipId }) => clipId === 'chant'));
    while (chants().length < 3) advance(1);
    // Every other phrase from the first one heard.
    expect(chants()[1].tick - chants()[0].tick).toBe(6);
    clickFragment(engine);
    let prayer = engine.getState().prayerState.points;
    let left: number | null = null;
    let said: unknown;
    while (left === null) {
      advance(1);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'game_message' && event.kind === 'public')
          said = [event.speaker, (event.segments as { text: string }[])[0].text];
      }
      if (said) left = engine.getState().prayerState.points;
      else prayer = engine.getState().prayerState.points;
    }
    expect(prayer - left).toBe(40);
    expect(said).toEqual(['Strange Whisper', 'Sanitas Mors Vita Oratio.']);
    expect(cues.at(-1)?.cue.graphics).toMatchObject([{ spotAnimId: SPECIAL_SPOTANIMS.soulReward }]);
  });

  it('stands the nine tentacles across the entrance, blocking it, in each realm’s own object', () => {
    const open = new Set(BARRIER_TILES.map(([x, y]) => `${x},${y}`));
    const refined = new WhispererEncounter(7).refineArenaConfig({
      bounds: null,
      collisionMap: null,
      walkableTiles: open,
    });
    expect(refined.walkableTiles?.size).toBe(0);
    const { engine } = start();
    const controller = WHISPERER_RENDER_CONFIG.createSceneObjectController?.();
    const state = engine.getState();
    const drawn = (shadowRealm: boolean) => {
      const encounter = snapshot(engine);
      const shown = { ...state, encounter: { ...encounter, state: { ...encounter.state, shadowRealm } } };
      return controller?.update({ state: shown } as never).map(({ data }) => (data as { locId: number }).locId);
    };
    expect(drawn(false)).toEqual(Array(9).fill(BARRIER_LOC_ID));
    expect(drawn(true)).toEqual(Array(9).fill(BARRIER_SHADOW_LOC_ID));
  });

  it('binds the player after a special and chases them into a melee', () => {
    const { engine, hits, advance } = start('souls', [32, 42]);
    advance(FIRST_VOLLEY_DELAY_TICKS + 3 + 37);
    expect(whisperer(engine).special).toBeNull();
    advance(18);
    expect(hits.some(({ style }) => style === 'melee')).toBe(true);
    const boss = engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
    expect(boss?.position[1]).toBeGreaterThan(WHISPERER_TILE[1]);
  });

  it('declares every clip and graphic its cues use to the renderer', () => {
    const cues = ['opening', 'screech', 'souls', 'seeds', 'enrage'].flatMap((phase) => {
      const run = start(phase);
      run.advance(60);
      return run.cues;
    });
    const clips = new Set(
      (WHISPERER_RENDER_CONFIG.preloadNpcTypes ?? []).flatMap(({ attackClips }) => Object.keys(attackClips ?? {})),
    );
    for (const { cue } of cues) {
      for (const { clipId } of cue.animations) expect(clips).toContain(clipId);
      for (const { spotAnimId } of [...cue.projectiles, ...cue.graphics]) {
        expect(WHISPERER_RENDER_CONFIG.spotAnimIds).toContain(spotAnimId);
      }
    }
  });
});
