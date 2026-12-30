import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../../core/events/types';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { OLM_HEAD_ACTOR_ID, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { Coordinate } from '../../../types/simulation';
import type { OlmElement, OlmElementState, OlmHeadDirection, OlmPhase, OlmSide } from '../constants';
import type { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  chooseHeadAttack,
  type HeadAttackReadyAt,
  type HeadAttackState,
  initialHeadAttackReadyAt,
  startHeadAttackCooldowns,
} from '../headAttacks';
import {
  castsTargetedCrystals,
  createOlmTestEngine,
  headAttackedThisTick,
  headLaunchesOf,
  isCrystalBombLob,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
  withArenaGlobalsRestored,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

/**
 * The elemental phase attacks, with their own cooldown in head attacks and how to see a cast. Each
 * element's attacks are added here; every pair of elemental attacks is also at least the shared 3
 * head attacks apart.
 */
const ELEMENTAL_ATTACKS: readonly {
  readonly name: string;
  readonly element: OlmElement;
  readonly cooldownAttacks: number;
  readonly castIn: (events: readonly GameEvent[]) => boolean;
}[] = [
  {
    name: 'Acid Spray',
    element: 'acid',
    cooldownAttacks: 6,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.acidSpit).some((spit) => spit.target.kind === 'tile'),
  },
  {
    name: 'Acid Drip',
    element: 'acid',
    cooldownAttacks: 10,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.acidSpit).some((spit) => spit.target.kind === 'actor'),
  },
  {
    name: 'Flame Wall',
    element: 'flame',
    cooldownAttacks: 10,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.fireWallTravel1).length > 0,
  },
  {
    name: 'Deep Burn',
    element: 'flame',
    cooldownAttacks: 10,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.burnProjectile).length > 0,
  },
  {
    name: 'Crystal Bomb',
    element: 'crystal',
    cooldownAttacks: 6,
    // Told from the ambient falling crystals that share its spotanim.
    castIn: (events) => headLaunchesOf(events).some(isCrystalBombLob),
  },
  {
    name: 'Targeted Falling Crystals',
    element: 'crystal',
    cooldownAttacks: 10,
    castIn: castsTargetedCrystals,
  },
];
const SHARED_COOLDOWN_ATTACKS = 3;
const LIFE_SIPHON_COOLDOWN_ATTACKS = 10;
const OPENING_LOCKOUT_ATTACKS = 3;
/** A player standing in view is attacked every 8 ticks, so these gaps are 8 ticks an attack. */
const TICKS_PER_ATTACK = 8;

const STAND: [number, number] = [33, 44];
/** 150 head attacks each: enough for the least gaps of an elemental phase. The Head Phase's rate takes twice as many. */
const PHASE_SEEDS = [3, 4];
const HEAD_SEEDS = [1, 2, 3, 4];

interface HeadAttackLog {
  /** Head attack indices of each elemental attack's casts, by name. */
  readonly casts: Map<string, number[]>;
  /** Ticks of each elemental attack's casts, by name. */
  readonly castTicks: Map<string, number[]>;
  /** Head attack indices of any elemental attack. */
  readonly elementals: number[];
  readonly lifeSiphons: number[];
  /** Head attacks logged. */
  readonly attacks: number;
  /** The index among the head's attacks of the first elemental attack, or -1. */
  readonly firstElementalAttack: number;
}

function logHeadAttacks(engine: SimulationEngine, ticks: number): HeadAttackLog {
  const casts = new Map<string, number[]>(ELEMENTAL_ATTACKS.map((attack) => [attack.name, []]));
  const castTicks = new Map<string, number[]>(ELEMENTAL_ATTACKS.map((attack) => [attack.name, []]));
  const elementals: number[] = [];
  const lifeSiphons: number[] = [];
  let attacks = 0;
  let firstElementalAttack = -1;
  for (let t = 0; t < ticks; t++) {
    engine.advanceTick([...STAND]);
    const events = engine.getLastTickEvents();
    const cast = ELEMENTAL_ATTACKS.filter((attack) => attack.castIn(events));
    for (const attack of cast) {
      casts.get(attack.name)!.push(attacks);
      castTicks.get(attack.name)!.push(engine.currentTick);
    }
    if (cast.length > 0) {
      elementals.push(attacks);
      if (firstElementalAttack < 0) firstElementalAttack = attacks;
    }
    if (projectilesOf(events, OLM_SPOTANIMS.healSpit).length > 0) lifeSiphons.push(attacks);
    if (headAttackedThisTick(engine)) attacks++;
  }
  return { casts, castTicks, elementals, lifeSiphons, attacks, firstElementalAttack };
}

const gaps = (values: readonly number[]) => values.slice(1).map((value, i) => value - values[i]);
const minGap = (values: readonly number[]) => Math.min(...gaps(values));

/** Run from a `beforeAll`, so it restores the arena globals itself. */
function runs(element: OlmElement, phase: '1' | 'head'): HeadAttackLog[] {
  return withArenaGlobalsRestored(() =>
    (phase === 'head' ? HEAD_SEEDS : PHASE_SEEDS).map((seed) =>
      logHeadAttacks(
        createOlmTestEngine(STAND, { olmSpecials: true, olmElement: element, olmStartPhase: phase }, seed),
        1200,
      ),
    ),
  );
}

describe('Great Olm head specials', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each([...new Set(ELEMENTAL_ATTACKS.map((attack) => attack.element))])('in %s phases', (element) => {
    let logs: HeadAttackLog[] = [];
    beforeAll(() => {
      logs = runs(element, '1');
    });

    it.each(
      ELEMENTAL_ATTACKS.filter((attack) => attack.element === element),
    )('keeps $name at least $cooldownAttacks head attacks from its last cast', ({ name, cooldownAttacks }) => {
      const casts = logs.flatMap((log) => gaps(log.casts.get(name)!));
      expect(casts.length).toBeGreaterThan(5);
      expect(Math.min(...casts)).toBe(cooldownAttacks);
      const ticks = logs.flatMap((log) => gaps(log.castTicks.get(name)!));
      expect(Math.min(...ticks)).toBe(cooldownAttacks * TICKS_PER_ATTACK);
    });

    it('keeps any two elemental attacks the shared cooldown apart', () => {
      expect(Math.min(...logs.map((log) => minGap(log.elementals)))).toBe(SHARED_COOLDOWN_ATTACKS);
    });

    it('locks elemental attacks out of the first 3 head attacks of the phase', () => {
      const firsts = logs.map((log) => log.firstElementalAttack);
      expect(firsts.every((first) => first >= OPENING_LOCKOUT_ATTACKS)).toBe(true);
      expect(Math.min(...firsts)).toBe(OPENING_LOCKOUT_ATTACKS);
    });
  });

  describe('in the Head Phase', () => {
    let logs: HeadAttackLog[] = [];
    beforeAll(() => {
      logs = runs('acid', 'head');
    });

    it('has no opening lockout', () => {
      expect(
        logs.some((log) => log.firstElementalAttack >= 0 && log.firstElementalAttack < OPENING_LOCKOUT_ATTACKS),
      ).toBe(true);
    });

    it('lets Life Siphon ignore the shared elemental cooldown but start it', () => {
      const afterSiphon: number[] = [];
      const beforeSiphon: number[] = [];
      for (const { elementals, lifeSiphons } of logs) {
        for (const siphon of lifeSiphons) {
          const next = elementals.find((attack) => attack > siphon);
          if (next !== undefined) afterSiphon.push(next - siphon);
          const last = elementals.filter((attack) => attack < siphon).at(-1);
          if (last !== undefined) beforeSiphon.push(siphon - last);
        }
      }
      expect(afterSiphon.length).toBeGreaterThan(20);
      expect(Math.min(...afterSiphon)).toBe(SHARED_COOLDOWN_ATTACKS);
      expect(Math.min(...beforeSiphon)).toBe(1);
    });

    it('keeps Life Siphons its own 10 head attacks apart', () => {
      expect(Math.min(...logs.map((log) => minGap(log.lifeSiphons)))).toBe(LIFE_SIPHON_COOLDOWN_ATTACKS);
    });

    it('fires Life Siphon about as often as live Head Phases (4.9 per 100 head attacks)', () => {
      const siphons = logs.reduce((sum, log) => sum + log.lifeSiphons.length, 0);
      const attacks = logs.reduce((sum, log) => sum + log.attacks, 0);
      expect((100 * siphons) / attacks).toBeGreaterThan(3.5);
      expect((100 * siphons) / attacks).toBeLessThan(6.5);
    });
  });

  describe('with Special Attacks off', () => {
    it.each([
      ['an elemental attack', 1, [0.5, 0.05, 0], 'fireAcidDrip', { sharedElemental: 6, acidDrip: 13 }],
      ['Life Siphon', 'head', [0.5, 0.9, 0.05], 'fireLifeSiphon', { sharedElemental: 6, lifeSiphon: 13 }],
    ] as const)('still chooses %s, starting its cooldowns, and fires a standard auto instead', (_, phase, rolls, fire, readyAt) => {
      // Style roll, then the choice's draws; nothing more is drawn.
      for (const specials of [true, false]) {
        const { fired, draws, internals } = encounterHeadAttack(specials, phase, rolls);
        expect(fired).toEqual([specials ? fire : 'fireStandardAutoAttack']);
        expect(draws).toBe(rolls.length);
        expect(internals.headAttackReadyAt).toMatchObject(readyAt);
      }
    });

    it('still chooses Targeted Falling Crystals, starting its cooldowns, and fires a standard auto instead', () => {
      // Style roll, special roll, pick (the first Crystal candidate); the auto starts no drop stream.
      for (const specials of [true, false]) {
        const { fired, draws, internals } = encounterHeadAttack(specials, 1, [0.5, 0.05, 0], { element: 'crystal' });
        expect(fired).toEqual([specials ? 'fireTargetedFallingCrystals' : 'fireStandardAutoAttack']);
        expect(draws).toBe(3);
        expect(internals.headAttackReadyAt).toMatchObject({ sharedElemental: 6, targetedCrystals: 13 });
      }
    });

    it('rolls for a Prayer Sphere only when the special roll fails, as with it on', () => {
      for (const specials of [true, false]) {
        expect(encounterHeadAttack(specials, 1, [0.5, 0.5, 0.01, 0])).toMatchObject({
          fired: ['firePrayerSphere'],
          draws: 4,
        });
      }
    });
  });

  describe('Flame Skip', () => {
    // Style roll, special roll, pick (the first Flame candidate, Flame Wall); nothing more is drawn.
    const rolls = [0.5, 0.05, 0];

    it('casts a Flame Wall chosen on a row with room, starting its cooldowns', () => {
      const { fired, draws, internals } = encounterHeadAttack(true, 1, rolls, { element: 'flame' });
      expect(fired).toEqual(['startFlameWall']);
      expect(draws).toBe(3);
      expect(internals.headAttackReadyAt).toMatchObject({ sharedElemental: 6, flameWall: 13 });
    });

    it('counts a Flame Wall chosen with no room as the attack, but fires nothing and starts no cooldown', () => {
      // Row 35 leaves no room for the south wall. Live kills: specials followed blank attacks inside both cooldowns.
      for (const specials of [true, false]) {
        const { fired, draws, internals } = encounterHeadAttack(specials, 1, rolls, {
          element: 'flame',
          playerPos: [33, 35],
        });
        // With Special Attacks off the stand-in auto still fires, as for any chosen special.
        expect(fired).toEqual(specials ? [] : ['fireStandardAutoAttack']);
        expect(draws).toBe(3);
        expect(internals.phaseHeadAttackCount).toBe(OPENING_LOCKOUT_ATTACKS + 1);
        expect(internals.headAttackReadyAt).toEqual(initialHeadAttackReadyAt());
      }
    });

    it('nulls mid-room Flame Walls when either wall row lies outside the head FOV without starting cooldowns', () => {
      // Side facing (LEFT/RIGHT) nulls y=44 (one wall row crosses center onto the unseen side:
      // RSProx sub-843@1594 West LEFT [30, 44]; outside.wiki 9dFJU@4833/@4849, WyrlE3@7137/@7257, jIIXyB@9049).
      // MIDDLE facing (FOV 39..49) nulls y=39 (y-1=38 outside) and y=49 (y+1=50 outside).
      const skipCases: readonly { side: OlmSide; headDirection: OlmHeadDirection; playerPos: Coordinate }[] = [
        { side: 'west', headDirection: 'LEFT', playerPos: [30, 44] },
        { side: 'west', headDirection: 'RIGHT', playerPos: [28, 44] },
        { side: 'east', headDirection: 'LEFT', playerPos: [37, 44] },
        { side: 'east', headDirection: 'RIGHT', playerPos: [37, 44] },
        { side: 'east', headDirection: 'MIDDLE', playerPos: [33, 39] },
        { side: 'east', headDirection: 'MIDDLE', playerPos: [33, 49] },
        { side: 'west', headDirection: 'MIDDLE', playerPos: [33, 39] },
        { side: 'west', headDirection: 'MIDDLE', playerPos: [33, 49] },
      ];
      for (const { side, headDirection, playerPos } of skipCases) {
        for (const specials of [true, false]) {
          const { fired, draws, internals } = encounterHeadAttack(specials, 1, rolls, {
            element: 'flame',
            side,
            headDirection,
            playerPos,
          });
          expect(fired, `${side} ${headDirection} ${playerPos} specials=${specials}`).toEqual(
            specials ? [] : ['fireStandardAutoAttack'],
          );
          expect(draws).toBe(3);
          expect(internals.phaseHeadAttackCount).toBe(OPENING_LOCKOUT_ATTACKS + 1);
          expect(internals.headAttackReadyAt).toEqual(initialHeadAttackReadyAt());
        }
      }

      // Same rows spawn normally when the head faces a direction whose FOV contains both wall rows:
      // y=44 facing MIDDLE (walls 43,45), y=39 facing South (walls 38,40), y=49 facing North (walls 48,50).
      const validCases: readonly { side: OlmSide; headDirection: OlmHeadDirection; playerPos: Coordinate }[] = [
        { side: 'east', headDirection: 'MIDDLE', playerPos: [33, 44] },
        { side: 'west', headDirection: 'MIDDLE', playerPos: [33, 44] },
        { side: 'east', headDirection: 'RIGHT', playerPos: [35, 39] },
        { side: 'west', headDirection: 'LEFT', playerPos: [30, 39] },
        { side: 'east', headDirection: 'LEFT', playerPos: [35, 49] },
        { side: 'west', headDirection: 'RIGHT', playerPos: [30, 49] },
      ];
      for (const { side, headDirection, playerPos } of validCases) {
        const { fired, internals } = encounterHeadAttack(true, 1, rolls, {
          element: 'flame',
          side,
          headDirection,
          playerPos,
        });
        expect(fired, `${side} ${headDirection} ${playerPos}`).toEqual(['startFlameWall']);
        expect(internals.headAttackReadyAt).toMatchObject({ sharedElemental: 6, flameWall: 13 });
      }
    });

    it('never falls back to Life Siphon in the Head Phase', () => {
      // The Life Siphon roll (0.01) would succeed if it were drawn.
      const { fired, draws } = encounterHeadAttack(true, 'head', [0.5, 0.05, 0.34, 0.01], {
        element: 'empowered',
        playerPos: [33, 35],
      });
      expect(fired).toEqual([]);
      expect(draws).toBe(3);
    });
  });

  describe('chooseHeadAttack', () => {
    const READY = initialHeadAttackReadyAt();

    function choose(state: Partial<HeadAttackState>, rolls: readonly number[]) {
      let draws = 0;
      const choice = chooseHeadAttack(
        {
          phase: 1,
          element: 'acid',
          attackIndex: OPENING_LOCKOUT_ATTACKS,
          readyAt: READY,
          prayerSphereReady: true,
          ...state,
        },
        () => rolls[draws++] ?? 0.99,
      );
      return { choice, draws };
    }

    it('rolls 1/3 in P1/P2 and 1/2 in P3 and the Head Phase, then picks among the eligible in order', () => {
      expect(choose({}, [0.33, 0])).toEqual({ choice: { kind: 'elemental', id: 'acidDrip' }, draws: 2 });
      expect(choose({}, [0.34, 0.99, 0.99])).toEqual({ choice: { kind: 'auto' }, draws: 2 });
      expect(choose({ phase: 3, element: 'empowered' }, [0.49, 0.25])).toEqual({
        choice: { kind: 'elemental', id: 'acidSpray' },
        draws: 2,
      });
      // Candidate order (replayed): Acid Drip, Acid Spray, Flame Wall, Deep Burn, Targeted Falling
      // Crystals, Crystal Bomb.
      for (const [pick, id] of [
        [0.34, 'flameWall'],
        [0.5, 'deepBurn'],
        [0.67, 'targetedCrystals'],
        [0.84, 'crystalBomb'],
      ] as const) {
        expect(choose({ phase: 3, element: 'empowered' }, [0.49, pick]).choice).toEqual({ kind: 'elemental', id });
      }
      expect(choose({ element: 'flame' }, [0, 0.5]).choice).toEqual({ kind: 'elemental', id: 'deepBurn' });
      expect(choose({ element: 'crystal' }, [0, 0]).choice).toEqual({ kind: 'elemental', id: 'targetedCrystals' });
      expect(choose({ element: 'crystal' }, [0, 0.5]).choice).toEqual({ kind: 'elemental', id: 'crystalBomb' });
    });

    it('rolls each chance exactly: 1/3 or 1/2 for an elemental attack, 1/10 for Life Siphon, 1/12 for a Prayer Sphere', () => {
      const resting = { ...READY, sharedElemental: 99 };
      const chances: [state: Partial<HeadAttackState>, chance: number, kind: string][] = [
        [{ phase: 1 }, 1 / 3, 'elemental'],
        [{ phase: 2 }, 1 / 3, 'elemental'],
        [{ phase: 3 }, 1 / 2, 'elemental'],
        [{ phase: 'head' }, 1 / 2, 'elemental'],
        [{ phase: 'head', readyAt: resting }, 1 / 10, 'lifeSiphon'],
        [{ phase: 1, readyAt: resting }, 1 / 12, 'prayerSphere'],
        [{ phase: 'head', readyAt: { ...resting, lifeSiphon: 99 } }, 1 / 12, 'prayerSphere'],
      ];
      for (const [state, chance, kind] of chances) {
        expect(choose(state, [chance - 1e-9, 0]).choice.kind, `${kind} in ${state.phase}`).toBe(kind);
        expect(choose(state, [chance]).choice.kind, `${kind} in ${state.phase}`).toBe('auto');
      }
    });

    it('draws the pick even with one elemental attack eligible', () => {
      expect(choose({ readyAt: { ...READY, acidDrip: 4 } }, [0, 0])).toEqual({
        choice: { kind: 'elemental', id: 'acidSpray' },
        draws: 2,
      });
    });

    it('makes an attack ready on the attack index its cooldown names', () => {
      expect(choose({ readyAt: { ...READY, sharedElemental: 4 } }, [0, 0]).choice).toEqual({
        kind: 'prayerSphere',
        sphere: 'magic',
      });
      expect(choose({ attackIndex: 4, readyAt: { ...READY, sharedElemental: 4 } }, [0, 0]).choice.kind).toBe(
        'elemental',
      );
    });

    it('locks elemental attacks out of the first 3 attacks of a phase, but not of the Head Phase', () => {
      expect(choose({ attackIndex: 2 }, [0, 0])).toEqual({
        choice: { kind: 'prayerSphere', sphere: 'magic' },
        draws: 2,
      });
      expect(choose({ phase: 'head', element: 'empowered', attackIndex: 0 }, [0, 0]).choice.kind).toBe('elemental');
    });

    it('rolls 1/10 for Life Siphon in the Head Phase when the special roll fails, before the Prayer Sphere roll', () => {
      const head = { phase: 'head', element: 'empowered' } as const;
      expect(choose(head, [0.9, 0.09])).toEqual({ choice: { kind: 'lifeSiphon' }, draws: 2 });
      expect(choose(head, [0.9, 0.1, 0.01, 2 / 3])).toEqual({
        choice: { kind: 'prayerSphere', sphere: 'melee' },
        draws: 4,
      });
    });

    it('rolls Life Siphon with no special roll while no elemental attack is eligible', () => {
      const state = { phase: 'head', element: 'empowered', readyAt: { ...READY, sharedElemental: 4 } } as const;
      expect(choose(state, [0.05])).toEqual({ choice: { kind: 'lifeSiphon' }, draws: 1 });
    });

    it('never rolls Life Siphon outside the Head Phase or before it is ready', () => {
      expect(choose({}, [0.9, 0.01, 0])).toEqual({ choice: { kind: 'prayerSphere', sphere: 'magic' }, draws: 3 });
      const waiting = { phase: 'head', element: 'empowered', readyAt: { ...READY, lifeSiphon: 4 } } as const;
      expect(choose(waiting, [0.9, 0.01, 0])).toEqual({ choice: { kind: 'prayerSphere', sphere: 'magic' }, draws: 3 });
    });

    it('fires a standard auto, with no sphere roll, while the Prayer Sphere is on cooldown', () => {
      expect(choose({ prayerSphereReady: false }, [0.9])).toEqual({ choice: { kind: 'auto' }, draws: 1 });
    });

    it('starts the shared cooldown and the chosen attack’s own, counted from its attack index', () => {
      const readyAt = initialHeadAttackReadyAt();
      startHeadAttackCooldowns(readyAt, { kind: 'elemental', id: 'acidSpray' }, 5);
      expect(readyAt).toEqual({ ...READY, sharedElemental: 8, acidSpray: 11 });
      startHeadAttackCooldowns(readyAt, { kind: 'lifeSiphon' }, 7);
      expect(readyAt).toEqual({ ...READY, sharedElemental: 10, acidSpray: 11, lifeSiphon: 17 });
    });
  });

  describe('cooldown clock', () => {
    it('only moves on head attacks: ticks without one leave it where it is', () => {
      const engine = createOlmTestEngine(STAND, { olmSpecials: true, olmElement: 'acid', olmAttacks: false }, 1);
      const internals = Reflect.get(engine, 'encounter') as unknown as HeadAttackInternals;
      for (let t = 0; t < 120; t++) engine.advanceTick([...STAND]);
      expect(internals.phaseHeadAttackCount).toBe(0);
    });

    it('carries over from Phase 3 into the Head Phase', () => {
      const engine = createOlmTestEngine(STAND, { olmSpecials: true, olmStartPhase: '3' }, 1);
      const internals = Reflect.get(engine, 'encounter') as unknown as HeadAttackInternals;
      // Every cooldown set, so a reset of any one shows.
      const readyAt = {
        sharedElemental: 9,
        lifeSiphon: 12,
        acidDrip: 15,
        acidSpray: 11,
        flameWall: 14,
        deepBurn: 16,
        targetedCrystals: 13,
        crystalBomb: 10,
      } satisfies HeadAttackReadyAt;
      internals.phaseHeadAttackCount = 7;
      internals.headAttackReadyAt = { ...readyAt };
      internals.enterHeadPhase({ tick: engine.currentTick, tickEvents: { emit: () => {} } });
      expect(internals.phaseHeadAttackCount).toBe(7);
      expect(internals.headAttackReadyAt).toEqual(readyAt);
    });
  });
});

type HeadAttackInternals = {
  random: () => number;
  phase: OlmPhase;
  side: OlmSide;
  headDirection: OlmHeadDirection;
  element: OlmElementState;
  phaseHeadAttackCount: number;
  headAttackReadyAt: HeadAttackReadyAt;
  performHeadAttack: (...args: unknown[]) => void;
  enterHeadPhase: (ctx: unknown) => void;
};

/**
 * One head attack through the encounter on scripted rolls (the style roll first): P1 past the opening
 * lockout, or the Head Phase, with every cooldown off and the player on `playerPos`. The fire methods are
 * stubbed to record what fires.
 */
function encounterHeadAttack(
  specials: boolean,
  phase: OlmPhase,
  rolls: readonly number[],
  {
    element = 'acid',
    playerPos = STAND,
    side = 'east',
    headDirection = 'MIDDLE',
  }: {
    element?: OlmElementState;
    playerPos?: Coordinate;
    side?: OlmSide;
    headDirection?: OlmHeadDirection;
  } = {},
) {
  const engine = createOlmTestEngine(STAND, { olmSpecials: specials, olmElement: 'acid', olmSide: side }, 1);
  const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
  const internals = encounter as unknown as HeadAttackInternals;
  const fired: string[] = [];
  for (const method of [
    'fireAcidDrip',
    'fireAcidSpray',
    'startFlameWall',
    'fireDeepBurn',
    'fireTargetedFallingCrystals',
    'startCrystalBombs',
    'fireLifeSiphon',
    'firePrayerSphere',
    'fireStandardAutoAttack',
  ]) {
    vi.spyOn(encounter as unknown as Record<string, () => void>, method).mockImplementation(() => {
      fired.push(method);
    });
  }
  let draws = 0;
  internals.random = () => rolls[draws++] ?? 0.99;
  internals.phase = phase;
  internals.side = side;
  internals.headDirection = headDirection;
  internals.element = element;
  internals.phaseHeadAttackCount = OPENING_LOCKOUT_ATTACKS;
  const world = Reflect.get(engine, 'worldState') as WorldState;
  internals.performHeadAttack(
    world.getNpc(OLM_HEAD_ACTOR_ID),
    [{ id: 'player', actor: world.getPlayer(), position: playerPos }],
    {},
    { olmSpecials: specials },
    {},
  );
  return { fired, draws, internals };
}
