import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../../core/constants';
import { attackTargetIds, isCoreEvent } from '../../../../core/events/types';
import { type CombatPlan, combatController, type PartnerController } from '../../../../core/partners/controller';
import { type PartnerCertification, PartnerJudge, type PartnerScore } from '../../../../core/partners/judge';
import type { MovementPlan, Trail } from '../../../../core/partners/movement';
import { observeTick, type PartnerObservation, type PartnerTick } from '../../../../core/partners/observation';
import { definePartnerSupport, type PartnerControllerInstance, partnerRole } from '../../../../core/partners/partner';
import { runPartner } from '../../../../core/partners/run';
import type { ObservedPlayer, Tile } from '../../../../core/partners/view';
import { isPartnerControl, type PlayerInput } from '../../../../core/playerInput';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { EQUIPMENT_PRESETS } from '../../../../data/playerPresets';
import { isTileInYamaMeleeRange } from '../../../../npcs/yama/yama';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { loadCacheLoaders, REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { installYamaArena, yamaArenaAvailable } from '../../../../test/helpers/yamaArena';
import { type MechanicsConfig, type PartnerState, PrayerType } from '../../../../types/simulation';
import { createPartnerEngine, playPartnerFight, playPartyFight } from '../../../partnerFight';
import { requestedPartners } from '../../../partnerRoster';
import { createSimulationEngineFromRunConfig } from '../../../simulationEngineFactory';
import { YAMA_SPAWN_FIREBALL_COMMAND } from '../../commands';
import { DEFAULT_YAMA_ATTACK_PATTERN, getYamaBeatInfo, YAMA_START_POS } from '../../constants';
import { yamaCertification } from '../certification';
import { yamaMage } from '../mage';
import { yamaMelee } from '../melee';
import { flareToCast, yamaGround } from '../tactics';
import { createYamaObserver, type FlareView, type YamaFacts, type YamaPartnerView, yamaFacts } from '../view';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, unbounded);
});

/** Hundreds of decisions, on a machine that may be busy with other suites. */
const WHOLE_FIGHT_MS = 30_000;
const ROLE = yamaMage.id;
const MAGE = { certification: yamaCertification, roleId: ROLE };

interface Played {
  readonly score: PartnerScore;
  /** What reached the observer, each tick. */
  readonly seen: PartnerObservation<YamaFacts>[];
  readonly views: YamaPartnerView[];
  readonly inputs: (readonly PlayerInput[])[];
}

interface PlayOptions {
  readonly seeds?: Readonly<Record<string, unknown>>;
  readonly mechanics?: Readonly<Partial<MechanicsConfig>>;
  readonly maxTicks?: number;
  readonly controller?: PartnerController<YamaPartnerView>;
  /** Between a tick's decision and the next tick, as someone at the settings would. */
  readonly between?: (tick: number, engine: SimulationEngine, source: PartnerTick) => void;
}

/** Plays Yama's partner as its support defines it, writing down everything it was shown and did. */
function play(seed: number, options: PlayOptions = {}): Played {
  const seen: Played['seen'] = [];
  const views: YamaPartnerView[] = [];
  const inputs: (readonly PlayerInput[])[] = [];
  const support = definePartnerSupport({
    ...yamaCertification.support,
    facts: yamaFacts,
    createObserver: () => {
      const observe = createYamaObserver();
      return (sample) => {
        seen.push(sample);
        return observe(sample);
      };
    },
    roles: [
      {
        ...yamaMage,
        create: () => {
          const controller = options.controller ?? yamaMage.create();
          return {
            decide: (view) => {
              const decided = controller.decide(view);
              views.push(view);
              inputs.push(decided);
              return decided;
            },
          };
        },
      },
    ],
  });
  const certification: PartnerCertification = {
    ...yamaCertification,
    support,
    ...(options.seeds === undefined ? {} : { fight: () => ({ seeds: options.seeds ?? {}, start: [31, 37] }) }),
  };
  const engine = createPartnerEngine({
    certification,
    roleId: ROLE,
    seed,
    itemStats: null,
    ...(options.mechanics === undefined ? {} : { mechanics: options.mechanics }),
  });
  const score = runPartner({
    engine,
    character: support.roles[0].create(),
    certification,
    role: { roleId: ROLE },
    maxTicks: options.maxTicks ?? 2000,
    onTick: (source) => options.between?.(source.state.currentTick, engine, source),
  });
  return { score, seen, views, inputs };
}

/** For what a partner sees, whatever it does: watches from where it landed. */
const watching = { controller: { decide: () => [] }, mechanics: { infiniteHealth: true } } as const;

/** Changes a practice setting mid-fight, as the settings panel does: it always hands over the whole set. */
function change(engine: SimulationEngine, mechanics: Partial<MechanicsConfig>): void {
  engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...mechanics });
}

/** A whole solo fight with nothing gone wrong. Incidents carry the tick and cause of anything that did. */
function expectPerfect(seed: number, score: PartnerScore): void {
  expect(score.incidents, `seed ${seed}`).toEqual([]);
  expect(score, `seed ${seed}`).toMatchObject({ outcome: 'victory', failures: [] });
  // Nothing hit but Yama's own prayed attacks: no wave, Shadow Crash or void flare.
  expect(Object.keys(score.damageTaken), `seed ${seed}`).toEqual(['YamaAttack']);
  expect(score.prayers.right, `seed ${seed}`).toBeGreaterThan(5);
}

/** The same, but for the hits a melee fighter cannot make while it stays clear of Yama's axe. */
function expectClean(seed: number, score: PartnerScore): void {
  expect(score.failures, `seed ${seed}`).toEqual([]);
  expect(score, `seed ${seed}`).toMatchObject({ outcome: 'victory' });
  expect(Object.keys(score.damageTaken), `seed ${seed}`).toEqual(['YamaAttack']);
}

describe('each role plays the whole phase without a mistake', () => {
  // Without the game's item stats Yama takes four times as long, so this runs through every wave cycle,
  // several flare pairs, and the food and restores the short fight never needs.
  it(
    'as the mage, with no equipment bonuses',
    () => {
      const score = playPartnerFight({ ...MAGE, seed: 1, itemStats: null });
      expectPerfect(1, score);
      expect(score.decidedOn).toBeGreaterThan(300);
      expect(Object.keys(score.suppliesUsed).length).toBeGreaterThan(1);
    },
    WHOLE_FIGHT_MS,
  );

  it(
    'as the melee, for its first 200 ticks with no equipment bonuses',
    () => {
      const score = playPartnerFight({ ...MAGE, roleId: yamaMelee.id, seed: 1, itemStats: null, maxTicks: 200 });
      expect(score.failures).toEqual([]);
      expect(Object.keys(score.damageTaken)).toEqual(['YamaAttack']);
      expect(score.outcome).toBe('unfinished');
    },
    WHOLE_FIGHT_MS,
  );

  describe.skipIf(!yamaArenaAvailable())("on the game's item stats and Yama's real arena", () => {
    let itemStats: ObjTypeLoader;
    beforeAll(async () => {
      itemStats = (await loadCacheLoaders('pinned')).objTypeLoader;
    }, REAL_CACHE_TEST_TIMEOUT_MS);

    it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])(
      'fight %i',
      async (seed) => {
        await installYamaArena();
        const score = playPartnerFight({ ...MAGE, seed, itemStats });
        expectPerfect(seed, score);
        expect(score.decidedOn).toBeLessThan(300);

        const melee = playPartnerFight({ ...MAGE, roleId: yamaMelee.id, seed, itemStats });
        expectClean(seed, melee);
        expect(melee.decidedOn).toBeLessThan(300);
        // Its hits cannot all fit between Yama's attacks, but few are late.
        expect(melee.attacks.readyTicksUnused).toBeLessThan(melee.ticks / 10);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );

    it(
      'clears every flare at both ends of the range it may be tuned over',
      async () => {
        await installYamaArena();
        const { min, max } = yamaMage.params.flareSpareTicks;
        for (const flareSpareTicks of [min, max]) {
          for (const seed of [1, 2, 3]) {
            expectPerfect(seed, playPartnerFight({ ...MAGE, seed, itemStats, params: { flareSpareTicks } }));
          }
        }
      },
      WHOLE_FIGHT_MS,
    );
  });

  it.each([
    ["waves and Yama's axe", { waves: false, yamaMelee: false }],
    ["Shadow Crash, Yama's magic and ranged attacks", { fireballs: false, yamaMageRange: false }],
    ['void flares, as Player 2', { voidFlares: false, duoSide: 'player2' }],
  ] as const)('with %s switched off', (_name, mechanics) => {
    // Past the first pair of flares and two rounds of waves.
    const { score } = play(3, { mechanics, maxTicks: 110 });
    expect(score.incidents).toEqual([]);
  });

  it('refuses a fight number the encounter would replace with a random one', () => {
    for (const seed of [-1, 1.5, 2 ** 32, Number.NaN]) {
      expect(() => playPartnerFight({ ...MAGE, seed, itemStats: null })).toThrow(RangeError);
    }
  });
});

describe('the same fight', () => {
  let first: Played;
  beforeAll(() => {
    clearResolvedArenaConfigs();
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    first = play(7, { maxTicks: 90 });
  });

  it('gives the same decisions and score every time', () => {
    const again = play(7, { maxTicks: 90 });
    expect(again.inputs).toEqual(first.inputs);
    expect(again.score).toEqual(first.score);
  });

  it('is decided from the view alone, using only controls a partner has', () => {
    const { views, inputs } = first;
    // A view that went through JSON holds no engine, function or class: only data.
    const replayed = yamaMage.create();
    const decided = views.map((view) => replayed.decide(JSON.parse(JSON.stringify(view)) as YamaPartnerView));
    expect(decided).toEqual(inputs);
    for (const input of inputs.flat()) {
      if (input.kind === 'action') expect(isPartnerControl(input.action)).toBe(true);
    }
  });
});

describe('hidden information', () => {
  const base = { encounterSeed: 5, fireballSeed: 1, voidFlareSeed: 0, firstRangeMageType: 'magic' };
  /** Played to `maxTicks`, a little past the tick it is to look different on: nothing after that is read. */
  const variant = (maxTicks: number, seeds: Record<string, unknown> = {}, rolls = 5) =>
    play(rolls, { seeds: { ...base, ...seeds }, maxTicks });

  /** The first tick two fights look different on, of those both had; everything shown and done before it must be the same. */
  function firstDifference(a: Played, b: Played): number {
    const index = b.seen.findIndex((sample, at) => JSON.stringify(sample) !== JSON.stringify(a.seen[at]));
    if (index === -1) return Number.POSITIVE_INFINITY;
    expect(a.views.slice(0, index)).toEqual(b.views.slice(0, index));
    expect(a.inputs.slice(0, index)).toEqual(b.inputs.slice(0, index));
    return a.seen[index].tick;
  }

  let fight: Played;
  beforeAll(() => {
    clearResolvedArenaConfigs();
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    fight = variant(90);
  });

  it("keeps a burst's first line unknown until the tick it is drawn", () => {
    const lineOf = (played: Played) => played.views.find((view) => view.crashes.length > 0)?.crashes[0].angle;
    // The first burst is aimed on tick 7: beat tick 4, and three ticks later.
    const other = variant(12, { fireballSeed: 2 });
    expect(lineOf(other)).not.toBe(lineOf(fight));
    expect(firstDifference(fight, other)).toBe(7);
  });

  it("keeps Yama's opening style unknown until he starts the attack", () => {
    // Beat 0 is a Shadow Crash alone; the attack beat 1 decides (tick 11) starts on tick 12.
    expect(firstDifference(fight, variant(20, { firstRangeMageType: 'range' }))).toBe(12);
  });

  it('keeps where the flares will appear unknown until they are up', () => {
    expect(firstDifference(fight, variant(66, { voidFlareSeed: 1 }))).toBe(61);
  });

  it("keeps a cast's damage and accuracy unknown until it lands", () => {
    const launched = fight.views.find((view) => view.self.inFlight.length > 0);
    if (launched === undefined) throw new Error('the mage never attacked');
    const differences = [6, 7].map((rolls) => firstDifference(fight, variant(30, {}, rolls)));
    expect(Math.min(...differences)).toBeGreaterThanOrEqual(launched.self.inFlight[0].lands);
    expect(Math.min(...differences)).toBeLessThan(Number.POSITIVE_INFINITY);
  });

  it('names no seed, roll or damage to come in what the observer is given', () => {
    const keys = new Set<string>();
    JSON.stringify(fight.seen, (key, value) => {
      keys.add(key);
      return value;
    });
    expect([...keys].filter((key) => /seed|roll|accura|predict|damage|firstRange|random/i.test(key))).toEqual([]);
  });

  it("shares nothing with the engine's state, so neither can change the other", () => {
    let shared: string[] = [];
    let compared = 0;
    play(5, {
      ...watching,
      maxTicks: 90,
      between: (_tick, _engine, source) => {
        const engineOwned = objectsIn(source);
        const shown = observeTick(source, null, yamaFacts(source));
        for (const [object, path] of objectsIn(shown)) if (engineOwned.has(object)) shared.push(path);
        compared += 1;
      },
    });
    expect(compared).toBe(90);
    shared = [...new Set(shared)];
    expect(shared).toEqual([]);
  });
});

/** Every object and array reachable from `root`, with a path to it. */
function objectsIn(root: unknown): Map<object, string> {
  const found = new Map<object, string>();
  const visit = (value: unknown, path: string) => {
    if (typeof value !== 'object' || value === null || found.has(value)) return;
    found.set(value, path);
    const entries = value instanceof Map ? value.entries() : Object.entries(value);
    for (const [key, child] of entries) visit(child, `${path}.${String(key)}`);
  };
  visit(root, '');
  return found;
}

describe('the practice settings', () => {
  /**
   * On every tick, the lines predicted to be drawn next are exactly the second and third sets then drawn,
   * of the bursts whose first was seen. Returns how many.
   */
  function expectPredictionsHeld({ views, seen }: Played): number {
    let checked = 0;
    for (const [index, view] of views.slice(0, -1).entries()) {
      const { tick, facts } = seen[index + 1];
      const due = view.crashesToCome.filter(({ startTick }) => startTick === tick);
      const drawn = facts.crashes.filter(({ startTick, set }) => startTick === tick && set > 0);
      const lines = (sets: readonly { readonly angle: string }[]) => sets.map(({ angle }) => angle).sort();
      expect(lines(due), `tick ${tick}`).toEqual(lines(drawn));
      checked += due.length;
    }
    return checked;
  }
  const at = (played: Played, tick: number) => {
    const view = played.views.find((candidate) => candidate.tick === tick);
    if (view === undefined) throw new Error(`no view of tick ${tick}`);
    return view;
  };

  it('are followed: what is switched off is not planned around', () => {
    const quiet = play(3, { mechanics: { waves: false, fireballs: false }, maxTicks: 90 });
    // Nothing left to step away from, so once it is at its tile it never walks again.
    const steps = quiet.inputs.flatMap((inputs, index) =>
      inputs.some(({ kind }) => kind === 'walk') ? [quiet.views[index].tick] : [],
    );
    expect(steps.filter((tick) => tick > 5)).toEqual([]);
    expect(quiet.views.every((view) => view.waves === null && view.crashesToCome.length === 0)).toBe(true);
  });

  it("are followed for Yama's axe, prayed against only when he can swing it", () => {
    // Tick 11 is a beat, and this tile is beside him.
    const [x, y] = YAMA_START_POS;
    const beside = (view: YamaPartnerView): YamaPartnerView => ({ ...view, self: { ...view.self, tile: [x, y - 1] } });
    const prays = (mechanics: Partial<MechanicsConfig>) =>
      yamaMage.create().decide(beside(at(play(3, { mechanics, maxTicks: 13 }), 11)));
    const melee = { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee } };
    expect(prays({})).toContainEqual(melee);
    expect(prays({ yamaMelee: false })).not.toContainEqual(melee);
  });

  it.each(['player1', 'player2'] as const)('predict the lines %s gets', (duoSide) => {
    const played = play(3, { ...watching, mechanics: { ...watching.mechanics, duoSide }, maxTicks: 160 });
    expect(expectPredictionsHeld(played)).toBeGreaterThan(8);
    const diagonals = new Set(played.views.flatMap((view) => view.crashes.map(({ angle }) => angle)));
    expect(diagonals).toContain(duoSide === 'player1' ? 'diagonal' : 'diagonal-alt');
    expect(diagonals).not.toContain(duoSide === 'player1' ? 'diagonal-alt' : 'diagonal');
  });

  it('switched off mid-burst end its prediction, and switched on again resume it', () => {
    // The first burst: called on tick 4, its sets drawn on 7, 10 and 13.
    const played = play(3, {
      maxTicks: 60,
      between: (tick, engine) => {
        if (tick === 7) change(engine, { fireballs: false });
        // Any sooner and the first set, forgotten while off, would explode on the tick it came back.
        if (tick === 11) change(engine, { fireballs: true });
      },
    });
    expect(at(played, 7).crashesToCome.map(({ startTick }) => startTick)).toEqual([10, 13]);
    expect(at(played, 8)).toMatchObject({ crashes: [], crashesToCome: [] });
    expect(at(played, 12).crashesToCome.map(({ startTick }) => startTick)).toEqual([13]);
    expect(played.score.incidents).toEqual([]);
  });

  it.each([3, 4, 5, 6, 7, 8, 9])('changing sides after tick %i leaves the burst already called alone', (tick) => {
    const played = play(3, {
      ...watching,
      maxTicks: 30,
      between: (now, engine) => {
        if (now === tick) change(engine, { duoSide: 'player2' });
      },
    });
    expect(expectPredictionsHeld(played)).toBeGreaterThan(1);
  });

  it.each([true, false])('a burst spawned by hand is told apart, with the scheduled ones on: %s', (fireballs) => {
    for (const pressed of [3, 5, 6, 8, 10]) {
      const played = play(3, {
        ...{ ...watching, mechanics: { ...watching.mechanics, fireballs } },
        maxTicks: 40,
        between: (tick, engine) => {
          if (tick === pressed) {
            engine.applyAction({ type: 'encounterCommand', command: YAMA_SPAWN_FIREBALL_COMMAND });
            change(engine, { duoSide: 'player2' });
          }
        },
      });
      // Two of a burst's three sets are predicted. The schedule brings two more bursts by tick 40.
      expect(expectPredictionsHeld(played)).toBe(fireballs ? 6 : 2);
    }
  });
});

const partnerState: PartnerState = {
  id: 'partner:1',
  roleId: 'yama-mage',
  label: 'Mage',
  alive: true,
  hp: 50,
  maxHp: 99,
  position: [28, 36],
  previousPosition: [28, 36],
  movementPath: [],
  facingAngle: 512,
  isMoving: false,
  isRunning: false,
  equipment: { weapon: 1 },
  activePrayer: PrayerType.ProtectMagic,
  attackTarget: 'yama',
};
const observedUser: ObservedPlayer = { id: 'player', tile: [31, 37], alive: true };

/** Someone who never leaves `tile`. */
const standing = (tile: Tile): Trail => ({ heldAfter: () => tile, passedOn: () => null });

describe('one character of several', () => {
  const partner = partnerState;

  /** The views of a real partner whose user stands still, so that every cast is at both. */
  function playBeside(): { readonly views: YamaPartnerView[] } {
    const views: YamaPartnerView[] = [];
    const [setup] = requestedPartners('yama_p3', [{ slot: 1, roleId: ROLE }]);
    const observer = createYamaObserver();
    const createController = () => {
      const own = setup.createController();
      return {
        observe: (source: PartnerTick) => {
          views.push(observer(observeTick(source, views.at(-1) ?? null, yamaFacts(source))));
          own.observe(source);
        },
        decide: () => own.decide(),
      };
    };
    const engine = createPartnerEngine({
      ...{ ...MAGE, seed: 5, itemStats: null, mechanics: { infiniteHealth: true } },
      partners: [{ ...setup, createController }],
    });
    while (engine.currentTick < 60) engine.advanceTick(engine.playerPosition);
    return { views };
  }

  /** What the user's character and a partner beside it each see on `tick`, the attacks made on both. */
  function bothOn(tick: number): { user: YamaPartnerView; partner: YamaPartnerView } {
    let both: { user: YamaPartnerView; partner: YamaPartnerView } | undefined;
    play(5, {
      maxTicks: tick + 1,
      between: (now, _engine, source) => {
        if (now !== tick) return;
        const state = { ...source.state, partners: [partner] };
        const asSeenBy = (id: string) => {
          const mine = { ...source, state, self: { ...source.self, actor: { ...source.self.actor, id } } };
          return createYamaObserver()(observeTick(mine, null, yamaFacts(mine)));
        };
        both = { user: asSeenBy('player'), partner: asSeenBy(partner.id) };
      },
    });
    if (both === undefined) throw new Error(`the fight never reached tick ${tick}`);
    return both;
  }

  it('sees everyone else from outside, and only them', () => {
    const { user, partner: partnerView } = bothOn(12);
    expect(user.party).toEqual([{ id: 'partner:1', tile: [28, 36], alive: true }]);
    expect(partnerView.self.id).toBe('partner:1');
    expect(partnerView.party.map(({ id }) => id)).toEqual(['player']);
  });

  it("is not told another character's attack is its own", () => {
    // Yama starts his first attack, at the user's character, on tick 12.
    const { user, partner: partnerView } = bothOn(12);
    expect(user.cast).not.toBeNull();
    expect(partnerView.cast).toBeNull();
    // And the user's own first cast leaves on tick 6.
    expect(bothOn(6).user.self.inFlight).toHaveLength(1);
    expect(bothOn(6).partner.self.inFlight).toEqual([]);
  });

  it('is told of an attack at everyone', () => {
    const { views } = playBeside();
    const casts = views.filter((view, index) => view.cast !== null && views[index - 1]?.cast === null);
    expect(casts.length).toBeGreaterThan(3);
  });

  it("knows its own perfect dodge from another's", () => {
    // Its attack comes a tick sooner, unless one left on that same tick, and waves spare it on the next.
    const { views } = play(4, { maxTicks: 60 });
    const dodges = views.filter((view) => view.wavesSparedOn !== null);
    expect(dodges.map(({ self }) => self.attackSpeedup)).toContain(1);
    expect(dodges.every(({ wavesSparedOn, tick }) => wavesSparedOn === tick + 1)).toBe(true);

    const dodgedBy = (owner: { actorId?: string }, id: string) => {
      let result: boolean | undefined;
      play(4, {
        maxTicks: 1,
        between: (_tick, _engine, source) => {
          const events = [{ type: 'yama_perfect_dodge', eventId: 1, tick: 0, ...owner }];
          const self = { ...source.self, actor: { ...source.self.actor, id } };
          result = yamaFacts({ ...source, events, self }).perfectDodge;
        },
      });
      return result;
    };
    expect([dodgedBy({}, 'player'), dodgedBy({}, 'partner:1')]).toEqual([true, false]);
    expect([dodgedBy({ actorId: 'partner:1' }, 'player'), dodgedBy({ actorId: 'partner:1' }, 'partner:1')]).toEqual([
      false,
      true,
    ]);
  });

  it("is blamed for a swing that strikes it, first or second, and not for another's", () => {
    const swing = (targetId: string, ...alsoTargetIds: string[]) =>
      yamaCertification.mistakes?.(
        {
          events: [
            { type: 'attack_started', eventId: 1, tick: 1, sourceId: 'yama', targetId, alsoTargetIds, style: 'melee' },
          ],
        } as unknown as PartnerTick,
        'partner:1',
      );
    expect(swing('player')).toEqual([]);
    expect(swing('partner:1')).toHaveLength(1);
    expect(swing('player', 'partner:1')).toHaveLength(1);
    // Nor for the poison the axe leaves, whoever it was swung at: its own swing already counts.
    const poison = { tick: 36, kind: 'hazard hit', detail: '', source: 'Poison' };
    expect(yamaCertification.excused?.(poison, { clearsFlares: true })).toBe(true);
    expect(yamaCertification.excused?.({ ...poison, source: 'Waves' }, { clearsFlares: true })).toBe(false);
  });
});

describe('told to leave the void flares alone', () => {
  it.each([yamaMage, yamaMelee])('$label attacks only Yama, and is not failed for what the flares do', ({ id }) => {
    const role = { roleId: id, options: { clearsFlares: false } };
    const targets: string[] = [];
    const own = partnerRole(yamaCertification.support, id).create({}, role.options);
    // Judged as one that was to clear them, too.
    const blames = new PartnerJudge(
      {
        observe: (source) => {
          for (const event of source.events) {
            if (isCoreEvent(event, 'attack_started') && event.sourceId === 'player') targets.push(event.targetId);
          }
          own.observe(source);
        },
        decide: () => own.decide(),
      },
      yamaCertification,
      { roleId: id },
    );
    const engine = createPartnerEngine({ certification: yamaCertification, roleId: id, seed: 2, itemStats: null });
    const score = runPartner({ engine, character: blames, certification: yamaCertification, role, maxTicks: 90 });
    expect(score.attacks.made).toBeGreaterThan(10);
    expect(targets).toEqual(Array(score.attacks.made).fill('yama'));
    expect(score.incidents.map(({ kind }) => kind)).toContain('void flare exploded');
    expect(score.damageTaken.VoidFlare.hits).toBeGreaterThan(0);
    expect(score.failures).toEqual([]);
    const { failures } = blames.score(engine.getState());
    expect(new Set(failures.map(({ kind }) => kind))).toEqual(new Set(['hazard hit', 'void flare exploded']));
  });
});

describe('a real partner beside the user', () => {
  const PARTNER = 'partner:1';
  const HOME: Tile = [0, 0];
  const DUO = { certification: yamaCertification, itemStats: null };
  /** Stands where it landed and does nothing at all. */
  const idle = { observe: () => {}, decide: () => [] };
  const attackYama = { kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } } as const;
  /** Hits Yama from beside him whatever he does, and clears nothing. */
  const careless = () => {
    let attacking = false;
    return {
      observe: ({ self }: PartnerTick) => {
        attacking = self.actor.attackTarget === 'yama';
      },
      decide: () => (attacking ? [] : [attackYama]),
    };
  };
  const characterOf = (roleId: string) => partnerRole(yamaCertification.support, roleId).create();
  const users = {
    'the mage': () => ({ roleId: yamaMage.id, character: characterOf(yamaMage.id) }),
    'the melee': () => ({ roleId: yamaMelee.id, character: characterOf(yamaMelee.id) }),
    'someone who does nothing': () => ({ roleId: yamaMage.id, character: idle }),
    'someone who stays beside Yama': () => ({ roleId: yamaMelee.id, character: careless() }),
  };
  type User = keyof typeof users;

  /** Plays the partner beside `user`, who cannot die, and watches both on every tick a beat ends. */
  function playBeside(user: User, roleId: string, fight: Partial<Parameters<typeof playPartyFight>[0]> = {}) {
    const { character, ...role } = users[user]();
    const besideAtBeats = { user: 0, partner: 0 };
    const watching = {
      observe: (source: PartnerTick) => {
        const { currentTick, npcs, playerPosition, partners } = source.state;
        const yama = npcs.find(({ id, alive }) => id === 'yama' && alive);
        if (yama !== undefined && getYamaBeatInfo(currentTick, DEFAULT_YAMA_ATTACK_PATTERN).isBeat) {
          const isBeside = (tile: Tile | undefined) =>
            tile !== undefined && isTileInYamaMeleeRange(tile, yama.position);
          if (isBeside(playerPosition)) besideAtBeats.user += 1;
          if (isBeside(partners?.[0].position)) besideAtBeats.partner += 1;
        }
        character.observe(source);
      },
      decide: () => character.decide(),
    };
    const played = playPartyFight({
      ...{ ...DUO, seed: 11, mechanics: { infiniteHealth: true }, ...fight },
      user: { ...role, character: watching },
      partners: [{ roleId }],
    });
    return { user: played.user, partner: played.partners[0], besideAtBeats };
  }

  /**
   * Has the role's double watch every fight a partner plays while `run` does, but with whom the user has clicked, their
   * exact HP and the HP of everything there is to fight made up: it must decide what the partner does each tick.
   */
  function withMisledDouble<Result>(roleId: string, run: () => Result): Result {
    const role = partnerRole(yamaCertification.support, roleId);
    const { create } = role;
    let compared = 0;
    const spy = vi.spyOn(role, 'create').mockImplementation((...how) => {
      const [told, misled] = [create(...how), create(...how)];
      return {
        observe: (source) => {
          told.observe(source);
          const { state } = source;
          const hidden = {
            attackTarget: state.attackTarget === null ? 'yama' : null,
            playerHP: state.playerHP - 1,
            npcs: state.npcs.map((npc) => ({ ...npc, hp: npc.hp > 0 ? 1 : npc.hp })),
          };
          misled.observe({ ...source, state: { ...state, ...hidden } });
        },
        decide: () => {
          const decided = told.decide();
          expect(misled.decide()).toEqual(decided);
          compared += 1;
          return decided;
        },
      };
    });
    const result = run();
    spy.mockRestore();
    expect(compared).toBeGreaterThan(100);
    return result;
  }

  function expectBlameless({ partner, besideAtBeats }: ReturnType<typeof playBeside>): void {
    expect(partner.failures).toEqual([]);
    expect(besideAtBeats.partner).toBe(0);
    expect(partner.damageDealt).toBeGreaterThan(0);
  }

  describe.each([yamaMage.id, yamaMelee.id])('%s', (roleId) => {
    const teammate = roleId === yamaMage.id ? 'the melee' : 'the mage';
    it(
      `makes no mistake beside ${teammate}, and decides nothing on what no one can see`,
      () => {
        const played = withMisledDouble(roleId, () => playBeside(teammate, roleId, { maxTicks: 110 }));
        expectBlameless(played);
        // His casts are at both players, whomever he faces.
        expect(Object.keys(played.partner.damageTaken)).toEqual(['YamaAttack']);
      },
      WHOLE_FIGHT_MS,
    );

    it('makes none beside someone who does nothing, both of a pair of flares left to it', () => {
      const played = playBeside('someone who does nothing', roleId, { maxTicks: 90 });
      expectBlameless(played);
      expect(Object.keys(played.partner.damageTaken)).toEqual(['YamaAttack']);
    });

    it.skipIf(!yamaArenaAvailable())(
      'makes none in a whole fight on real stats either, beside each kind of user',
      async () => {
        const { objTypeLoader: itemStats } = await loadCacheLoaders('pinned');
        await installYamaArena();
        for (const user of Object.keys(users) as User[]) {
          const played = playBeside(user, roleId, { itemStats });
          expect(played.user.outcome, user).toBe('victory');
          expectBlameless(played);
          if (user !== 'someone who stays beside Yama') continue;
          // Every beat ends in a swing at the user: no cast, a flare each time, and none of it reaches the
          // partner. Without equipment bonuses a flare takes two casts, 10 ticks, so nobody could keep up.
          expect(played.besideAtBeats.user).toBeGreaterThan(10);
          expect(played.partner.damageTaken).toEqual({});
        }
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  });

  it('as the melee, attacks as often as his beats allow when nothing else is going on', () => {
    // Ready every 4 ticks, and beside him at the end of every tick but a beat's: 5 attacks in 21 ticks.
    const quiet = { infiniteHealth: true, waves: false, fireballs: false, voidFlares: false };
    const { partner } = playBeside('someone who does nothing', yamaMelee.id, {
      mechanics: quiet,
      maxTicks: 4 + 21 * 6,
    });
    expect(partner.attacks.made).toBeGreaterThanOrEqual(5 * 6);
    expect(partner.failures).toEqual([]);
  });

  /** A duo with `character` as the partner's, or its role's own. */
  function duo(
    mechanics: Partial<MechanicsConfig>,
    character?: (own: PartnerControllerInstance) => PartnerControllerInstance,
  ) {
    const [setup] = requestedPartners('yama_p3', [{ slot: 1, roleId: yamaMage.id }]);
    const partner = {
      ...setup,
      createController: () => character?.(setup.createController()) ?? setup.createController(),
    };
    return createPartnerEngine({ ...DUO, roleId: yamaMage.id, seed: 11, mechanics, partners: [partner] });
  }

  it('is shown its own Shadow Crash alone, on the lines the user does not get', () => {
    const seen: Record<string, YamaFacts['crashes'][number][]> = { player: [], [PARTNER]: [] };
    const engine = duo({ infiniteHealth: true, duoSide: 'player1' }, (own) => ({
      observe: (tick) => {
        for (const id of ['player', PARTNER]) {
          seen[id].push(...yamaFacts({ ...tick, self: { ...tick.self, actor: { ...tick.self.actor, id } } }).crashes);
        }
        own.observe(tick);
      },
      decide: () => own.decide(),
    }));
    runPartner({ engine, character: idle, certification: yamaCertification, role: MAGE, maxTicks: 40 });
    const angles = (id: string) => new Set(seen[id].filter(({ set }) => set === 1).map(({ angle }) => angle));
    expect(angles('player')).toEqual(new Set(['diagonal']));
    expect(angles(PARTNER)).toEqual(new Set(['diagonal-alt']));
    const openings = ['player', PARTNER].map((id) => seen[id].filter(({ set }) => set === 0).map(({ angle }) => angle));
    expect(openings[0].length).toBeGreaterThan(0);
    expect(openings[1]).toEqual(openings[0].map((axis) => (axis === 'vertical' ? 'horizontal' : 'vertical')));
    // The user never moved, so all of theirs is over the tile they landed on; none of the partner's is.
    const [center] = seen.player.map((crash) => crash.center);
    expect(seen.player.every((crash) => String(crash.center) === String(center))).toBe(true);
    expect(seen[PARTNER].length).toBeGreaterThan(0);
    expect(seen[PARTNER].map((crash) => String(crash.center))).not.toContain(String(center));
  });

  it('takes one of two flares due together while the user takes the other', () => {
    // Both are the mage, deciding at the same moment. Without item stats each flare takes two casts.
    const casts: { by: string; at: string; tick: number }[] = [];
    let shared = 0;
    const engine = duo({}, (own) => ({
      observe: (source) => {
        const { state, events } = source;
        const flares = state.npcs.filter(({ archetypeId, alive }) => archetypeId === 'voidflare' && alive);
        const aimedAt = [state.attackTarget, state.partners?.[0].attackTarget];
        if (flares.length > 1 && aimedAt[0] === aimedAt[1] && flares.some(({ id }) => id === aimedAt[0])) shared += 1;
        for (const event of events) {
          if (isCoreEvent(event, 'attack_started') && event.targetId.startsWith('vf-')) {
            casts.push({ by: event.sourceId, at: event.targetId, tick: event.tick });
          }
        }
        own.observe(source);
      },
      decide: () => own.decide(),
    }));
    const score = runPartner({
      engine,
      character: partnerRole(yamaCertification.support, MAGE.roleId).create(),
      certification: yamaCertification,
      role: MAGE,
      maxTicks: 80,
    });
    expect(shared).toBe(0);
    const targetsOf = (id: string) => new Set(casts.filter(({ by }) => by === id).map(({ at }) => at));
    expect([targetsOf(PARTNER).size, targetsOf('player').size]).toEqual([1, 1]);
    expect(new Set([...targetsOf(PARTNER), ...targetsOf('player')])).toEqual(new Set(['vf-0', 'vf-1']));
    expect(score.failures).toEqual([]);
  });

  describe('sharing the flares out', () => {
    const spare = { flareSpareTicks: 10 };
    const flare = (id: string, changes: Partial<FlareView> = {}): FlareView => ({
      ...{ id, archetype: 'voidflare', tile: [26, 25], size: 2, clickable: true, detonates: 82, othersLand: null },
      ...changes,
    });
    const own = (() => {
      let view: YamaPartnerView | undefined;
      return () => {
        view ??= play(3, { maxTicks: 13 }).views[11];
        return view;
      };
    })();
    /** What `id` casts at on tick 60 with both players there. */
    const choice = (id: string, flares: readonly FlareView[], inFlight: YamaPartnerView['self']['inFlight'] = []) => {
      const others = ['player', PARTNER].filter((other) => other !== id);
      const view: YamaPartnerView = {
        ...own(),
        tick: 60,
        // A cast in the air is followed by the wait for the next.
        self: { ...own().self, id, inFlight, nextAttackTick: inFlight.length > 0 ? 66 : 61 },
        party: others.map((other) => ({ ...observedUser, id: other })),
        flares,
      };
      return flareToCast(view, spare)?.id ?? null;
    };

    it('gives each player one of a pair, and the whole pair to one the other leaves it to', () => {
      const pair = [flare('a'), flare('b')];
      const [first, second] = [choice(PARTNER, pair), choice('player', pair)];
      expect([first, second].sort()).toEqual(['a', 'b']);
      expect(choice(PARTNER, pair, [{ targetId: String(first), lands: 63 }])).toBe(second);
      expect(choice('player', [flare(String(first), { detonates: 76 })])).toBe(first);
    });

    it('takes the one that explodes first, whoever it would fall to', () => {
      const flares = [flare('late', { detonates: 82 }), flare('soon', { detonates: 75 })];
      expect([choice(PARTNER, flares), choice('player', flares)]).toEqual(['soon', 'soon']);
    });

    it("leaves one to another's hit in the air, but never waits on it once time is short", () => {
      expect(choice(PARTNER, [flare('a', { othersLand: 63 })])).toBeNull();
      expect(choice(PARTNER, [flare('a', { othersLand: 63, detonates: 70 })])).toBe('a');
    });
  });

  it("returns the melee to the gear its recording opened with, not today's preset", () => {
    const opened = { weapon: 4151, amulet: 6585, hands: 7462 }; // Abyssal whip, amulet of fury, barrows gloves
    expect(yamaMelee.loadout.equipment).not.toMatchObject(opened);
    const recorded = createPartnerEngine({
      ...{ ...DUO, roleId: yamaMage.id, seed: 11, mechanics: { infiniteHealth: true } },
      partners: requestedPartners('yama_p3', [{ slot: 1, roleId: yamaMelee.id }]),
    }).getRunConfig();
    const [partner] = recorded.bootstrap?.partners ?? [];
    if (recorded.bootstrap === undefined || partner === undefined) throw new Error('nothing was recorded');
    const equipment = { ...partner.loadout.equipment, ...opened };
    const engine = createSimulationEngineFromRunConfig(
      {
        ...recorded,
        bootstrap: { ...recorded.bootstrap, partners: [{ ...partner, loadout: { ...partner.loadout, equipment } }] },
      },
      null,
    );
    if (engine === null) throw new Error('the recording could not be rebuilt');
    const worn: string[] = [];
    while (engine.currentTick < 90) {
      engine.advanceTick(engine.playerPosition);
      const { weapon, amulet, hands } = engine.getState().partners?.[0].equipment ?? {};
      const set = String([weapon, amulet, hands]);
      if (worn.at(-1) !== set) worn.push(set);
    }
    const [melee, magic] = [Object.values(opened), [29594, 12002, 31106]].map(String);
    expect(worn.slice(0, 3)).toEqual([melee, magic, melee]);
    expect(new Set(worn)).toEqual(new Set([melee, magic]));
  });

  it("neither avoids the user's Shadow Crash nor counts on dodging it", () => {
    // Tick 8 of the first burst: its first set, aimed on tick 7, lands on 10 and explodes on 11.
    let grounds: { user: MovementPlan; partner: MovementPlan; view: YamaPartnerView } | undefined;
    play(4, {
      maxTicks: 9,
      between: (tick, _engine, source) => {
        if (tick !== 8) return;
        const state = { ...source.state, partners: [{ ...partnerState, position: [20, 40] as [number, number] }] };
        const viewOf = (id: string) => {
          const mine = { ...source, state, self: { ...source.self, actor: { ...source.self.actor, id } } };
          return createYamaObserver()(observeTick(mine, null, yamaFacts(mine)));
        };
        const view = viewOf('player');
        grounds = { user: yamaGround(view, HOME), partner: yamaGround(viewOf(PARTNER), HOME), view };
      },
    });
    if (grounds === undefined) throw new Error('the fight never reached tick 8');
    const { user, partner, view } = grounds;
    const { center, startTick } = view.crashes[0];
    const around = [-2, -1, 0, 1, 2].flatMap((dx) =>
      [-2, -1, 0, 1, 2].map((dy): Tile => [center[0] + dx, center[1] + dy]),
    );
    const outcomes = (ground: MovementPlan) =>
      [startTick + 3, startTick + 4].flatMap((tick) =>
        around.map((tile) => ground.outcome(tick, tile, standing(tile))),
      );
    const total = (ground: MovementPlan, of: 'hits' | 'attackSpeedup') =>
      outcomes(ground).reduce((sum, outcome) => sum + (outcome?.[of] ?? 0), 0);
    expect(total(user, 'hits')).toBeGreaterThan(0);
    expect(total(user, 'attackSpeedup')).toBeGreaterThan(0);
    expect(total(partner, 'hits')).toBe(0);
    expect(total(partner, 'attackSpeedup')).toBe(0);
  });

  it('draws the axe by standing beside him as a beat ends, wherever anyone else is', () => {
    const [x, y] = YAMA_START_POS;
    const beside: Tile = [x, y - 1];
    const own = play(3, { mechanics: { waves: false, fireballs: false }, maxTicks: 13 }).views[11];
    // Tick 11 is a beat; the swing it decides on lands on whoever was there.
    expect(own.tick).toBe(11);
    const struck = (tile: Tile, user: Tile, tick = 12) => {
      const view: YamaPartnerView = { ...own, party: [{ ...observedUser, tile: user }] };
      return (yamaGround(view, HOME).outcome(tick, tile, standing(tile))?.hits ?? 0) > 0;
    };
    const [far, twoAway]: Tile[] = [
      [x, y - 12],
      [x, y - 2],
    ];
    expect(struck(beside, far)).toBe(true);
    // The user may have left by the time he looks, so their being beside him makes no tile safe.
    expect(struck(beside, beside)).toBe(true);
    expect(struck(beside, [x + 4, y - 1])).toBe(true);
    // Only someone beside him is struck, however near the user is.
    expect(struck(twoAway, beside)).toBe(false);
    // And only a beat's end counts.
    expect(struck(beside, far, 13)).toBe(false);
  });

  it('as the melee, keeps clear of the axe once Break Shackles has him walking, one step before the players', () => {
    const quiet = { fireballs: false, waves: false, voidFlares: false, infiniteHealth: true, infiniteStamina: true };
    const engine = createPartnerEngine({
      certification: { ...yamaCertification, fight: () => ({ seeds: { encounterSeed: 1 }, start: [32, 39] }) },
      ...{ roleId: yamaMelee.id, seed: 1, itemStats: null, mechanics: quiet },
      partners: requestedPartners('yama_p3', [{ slot: 1, roleId: yamaMelee.id }]),
    });
    engine.setEquipment({ ...EQUIPMENT_PRESETS.yama_p3.robospear.equipment });
    const yamaTiles = new Set<string>();
    const struck: number[] = [];
    // In to throw the special, back out, then off north with him after them, past the partner.
    while (engine.currentTick < 80) {
      const next = engine.currentTick + 1;
      if (next === 3) {
        engine.applyAction({ type: 'specialAttackToggle' });
        engine.applyAction(attackYama.action);
      } else if (next === 4) engine.applyAction({ type: 'attackTarget', targetId: null });
      engine.advanceTick(next < 10 ? [32, 35] : [32, 42]);
      yamaTiles.add(String(engine.getState().npcs.find(({ id }) => id === 'yama')?.position));
      for (const event of engine.getLastTickEvents()) {
        const atPartner = isCoreEvent(event, 'attack_started') && attackTargetIds(event).includes(PARTNER);
        if (atPartner && event.style === 'melee') struck.push(event.tick);
      }
    }
    expect(yamaTiles.size).toBeGreaterThan(4);
    expect(struck).toEqual([]);
    expect(engine.getDamageHistory().filter(({ sourceId }) => sourceId === PARTNER).length).toBeGreaterThan(12);
  });

  it('counts every tile a roll can send him to, when the one he is after stands under him', () => {
    const own = play(3, { mechanics: { waves: false, fireballs: false }, maxTicks: 13 }).views[10];
    // Tick 11 is a beat. He steps off the user north, south, east or west.
    expect(own.tick).toBe(10);
    const [x, y] = YAMA_START_POS;
    const struck = (tile: Tile, pursues: Tile | null) =>
      (yamaGround({ ...own, pursues }, HOME).outcome(12, tile, standing(tile))?.hits ?? 0) > 0;
    const twoAway: Tile[] = [
      [x + 2, y - 2],
      [x + 2, y + 6],
      [x - 2, y + 2],
      [x + 6, y + 2],
    ];
    for (const tile of twoAway) {
      expect(struck(tile, null), String(tile)).toBe(false);
      expect(struck(tile, [x + 2, y + 2]), String(tile)).toBe(true);
    }
    // Off a player who stands beside him he does not step at all.
    expect(twoAway.map((tile) => struck(tile, [x + 2, y - 1]))).toEqual([false, false, false, false]);
  });

  it('refuses to play a fight of no ticks, which would leave nothing to score', () => {
    expect(() => playBeside('someone who does nothing', yamaMage.id, { maxTicks: 0 })).toThrow('at least one tick');
  });

  it(
    'can die: it is scored as dead, and the user fights on alone',
    () => {
      let judge: PartnerJudge | undefined;
      const engine = duo({}, () => {
        judge = new PartnerJudge(idle, yamaCertification, MAGE);
        return judge;
      });
      // One attack away from it.
      engine['worldState'].getPlayerById(PARTNER)!.vitals.hp = 1;
      const user = runPartner({
        engine,
        character: partnerRole(yamaCertification.support, MAGE.roleId).create(),
        certification: yamaCertification,
        role: MAGE,
        maxTicks: 50,
      });
      const state = engine.getState();
      const score = judge?.score(state);
      const diedTick = state.partners?.[0].diedTick;
      expect(diedTick).toBeGreaterThan(0);
      expect(diedTick).toBeLessThan(30);
      expect(score).toMatchObject({ outcome: 'died', ticks: diedTick, damageDealt: 0, attacks: { made: 0 } });
      expect(score?.failures.filter(({ kind }) => kind === 'death')).toHaveLength(1);
      // Yama goes on at the user, who was ready for him.
      expect(state.npcs.find(({ id }) => id === 'yama')?.combatTargetId).toBe('player');
      expect(user).toMatchObject({ outcome: 'unfinished', ticks: 50, failures: [] });
      expect(user.prayers.right).toBeGreaterThan(0);
    },
    WHOLE_FIGHT_MS,
  );
});

it('calls the attack off when it has no target left, and makes no more', () => {
  // With and without a reading of the ground.
  for (const movement of [undefined, () => ({ outcome: () => null, distaste: () => 0 })]) {
    const plan: CombatPlan<YamaPartnerView> = {
      target: (view) => (view.self.nextAttackTick < 0 ? 'yama' : null),
      ...(movement === undefined ? {} : { movement }),
    };
    const params = { eatAtHp: 50, eatNowHp: 30, restoreAtPrayer: 20 };
    const { score, views } = play(1, {
      controller: combatController(plan, params),
      mechanics: { infiniteHealth: true },
      maxTicks: 30,
    });
    // It cast once, and Yama still stands there long after the next cast was ready.
    expect(views.at(-1)?.npcs.some(({ id, clickable }) => id === 'yama' && clickable)).toBe(true);
    expect(views.at(-1)?.self.attackTarget).toBeNull();
    expect(views.at(-1)?.self.nextAttackTick).toBeLessThan(10);
    expect(score.attacks.made).toBe(1);
    expect(score.inputs.withoutEffect).toBe(0);
  }
});

describe('the score', () => {
  it('catches a partner that attacks but never prays, steps or clears a flare', () => {
    const { score } = play(1, {
      controller: {
        decide: (view) =>
          view.self.attackTarget === 'yama'
            ? []
            : [{ kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } }],
      },
      // Kept alive, so it meets every mechanic.
      mechanics: { infiniteHealth: true },
      maxTicks: 200,
    });
    expect(score).toMatchObject({ outcome: 'unfinished', decidedOn: null, ticks: 200 });
    expect(score.prayers.missing).toBeGreaterThan(10);
    for (const source of ['Fireball', 'Waves', 'VoidFlare']) {
      expect(score.damageTaken[source]?.hits, source).toBeGreaterThan(0);
    }
    const kinds = new Set(score.failures.map(({ kind }) => kind));
    expect([...kinds].sort()).toEqual(['hazard hit', 'missing prayer', 'void flare exploded']);
  });

  const bad: PartnerController<YamaPartnerView> = {
    decide: (view) => [
      ...(view.self.protection === null
        ? [{ kind: 'action', action: { type: 'protectionPrayer', prayer: 'ProtectMelee' } } as PlayerInput]
        : []),
      { kind: 'walk', to: view.self.tile },
      { kind: 'action', action: { type: 'setBossHp', hp: 0 } } as unknown as PlayerInput,
    ],
  };

  it('reports a death, wrong prayers, unused attacks and bad inputs with their ticks', () => {
    const { score } = play(1, { controller: bad });
    expect(score).toMatchObject({ outcome: 'died', decidedOn: null, attacks: { made: 0 } });
    // The debug command never reached the engine.
    expect(score.damageDealt).toBe(0);
    expect(score.prayers.wrong).toBeGreaterThan(0);
    expect(score.attacks.readyTicksUnused).toBeGreaterThan(score.ticks - 10);
    expect(score.inputs.illegal).toBe(score.ticks);
    expect(score.inputs.withoutEffect).toBeGreaterThan(0);
    expect(score.failures.at(-1)).toEqual({
      tick: score.ticks,
      kind: 'death',
      detail: expect.stringMatching(/^after /),
    });
  });

  it('leaves it to the role which observations are failures', () => {
    const lenient: PartnerCertification = {
      ...yamaCertification,
      failures: { [ROLE]: ['wrong prayer'] },
    };
    const engine = createPartnerEngine({ certification: lenient, roleId: ROLE, seed: 1, itemStats: null });
    const support = definePartnerSupport({
      ...lenient.support,
      facts: yamaFacts,
      createObserver: createYamaObserver,
      roles: [{ ...yamaMage, create: () => bad }],
    });
    const score = runPartner({
      engine,
      character: support.roles[0].create(),
      certification: lenient,
      role: { roleId: ROLE },
      maxTicks: 20,
    });
    // Seen all the same, and not held against it. An illegal input always is.
    expect(score.incidents.map(({ kind }) => kind)).toContain('ready attack unused');
    expect(new Set(score.failures.map(({ kind }) => kind))).toEqual(new Set(['illegal input', 'wrong prayer']));
  });

  it('tells a fight decided from one completed', () => {
    const nearlyDead = (maxTicks: number) =>
      play(1, {
        maxTicks,
        between: (tick, engine) => {
          if (tick === 0) engine.applyAction({ type: 'setBossHp', hp: 1 });
        },
      }).score;
    const whole = nearlyDead(200);
    if (whole.decidedOn === null) throw new Error('the mage never killed Yama');
    expect(whole.outcome).toBe('victory');
    expect(whole.ticks).toBeGreaterThan(whole.decidedOn);
    expect(nearlyDead(whole.decidedOn)).toMatchObject({ outcome: 'decided', decidedOn: whole.decidedOn });
  });
});
