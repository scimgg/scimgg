import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import type { ActorId } from '../../../core/actors/types';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isWalkableTile,
  setArenaConfig,
} from '../../../core/constants';
import { isYamaSnapshot } from '../../../core/encounters/snapshot';
import type { EnvironmentalDamage } from '../../../core/encounters/types';
import { TickEvents } from '../../../core/events/TickEvents';
import { type CoreGameEvent, type GameEvent, isCoreEvent } from '../../../core/events/types';
import { observeTick, type PartnerTick } from '../../../core/partners/observation';
import type { PlayerInput } from '../../../core/playerInput';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { fmix32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { WorldState } from '../../../core/WorldState';
import { voidFlareHash, YAMA_NPC_ID } from '../../../npcs/yama/timing';
import { destroyVoidFlare, voidFlareExplosionHeal } from '../../../npcs/yama/voidFlare';
import { planYamaSwing } from '../../../npcs/yama/yama';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../test/helpers/real-cache';
import { installYamaArena, yamaArenaAvailable } from '../../../test/helpers/yamaArena';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { encounterModuleForKind } from '../../modules';
import { YAMA_SPAWN_FIREBALL_COMMAND, YAMA_SPAWN_VOID_FLARE_COMMAND } from '../commands';
import { FIREBALL_SET_OFFSETS, getFireballAngle, VOID_FLARE_NPC_ID, VOID_FLARE_SPAWN_POSITIONS } from '../constants';
import {
  BASE_YAMA_CONFIG,
  BLOODIED_BLOWS_CONFIG,
  DIVINE_SEVERANCE_CONFIG,
  FORFEIT_BREATH_CONFIG,
  GLYPHIC_ATTENUATION_CONFIG,
  SENSORY_CLOUDING_CONFIG,
  type YamaContractConfig,
} from '../contractConfig';
import { fireballSetOutcome } from '../fireball';
import { resolveFireballHazards } from '../fireballHazards';
import { YAMA_PARTNER_START, yamaBurstLinesOf } from '../players';
import { crashesOf, createYamaSimulationState } from '../state';
import { isWaveTile } from '../waves';
import { YamaEncounter } from '../YamaEncounter';
import {
  CAPPED_LONE_EXPLOSION,
  DUO_AXE_REACH,
  DUO_AXE_REACH_EXCEPTIONS,
  DUO_BURSTS,
  DUO_EXPLOSIONS,
  DUO_FIGHTS,
  DUO_LANDINGS,
  DUO_SWINGS,
  DUO_UNSEEN_SET_EXCEPTION,
  DUO_UNSEEN_SETS,
  type DuoPlayer,
  LONE_EXPLOSIONS,
  type RecordedAxeReach,
  type RecordedUnseenSet,
} from './fixtures/yamaDuoCapture';

const USER = 'player';
const PARTNER = 'partner:1';
const WHIP = 4151;

/** Out of Yama's reach, off each other's lines, and clear of every wave until tick 30. */
const USER_FAR: Coordinate = [31, 37];
const PARTNER_FAR: Coordinate = [36, 41];
/** Touching the north edge of his footprint. */
const BESIDE_YAMA: Coordinate = [31, 33];

/** The first beat is a Shadow Crash alone; the second decides the first cast, which starts on 12 and lands on 15. */
const FIRST_BEAT = 4;
const SWING = FIRST_BEAT + 1;
const FIRST_CAST = 12;
const FIRST_CAST_LANDS = 15;
/** The first burst's first set: aimed after tick 6, falling from 7, landing on 10 and exploding on 11. */
const FIRST_SET = 7;

const QUIET: Partial<MechanicsConfig> = {
  yamaMageRange: false,
  yamaMelee: false,
  waves: false,
  fireballs: false,
  voidFlares: false,
};

type Inputs = Readonly<Record<number, readonly PlayerInput[]>>;
const walk = (x: number, y: number): PlayerInput => ({ kind: 'walk', to: [x, y] });
const attack = (targetId: string): PlayerInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });
const pray = (prayer: PrayerType): PlayerInput => ({ kind: 'action', action: { type: 'protectionPrayer', prayer } });

function partnerSetup(
  start: Coordinate,
  inputs: Inputs = {},
  slot = 1,
  onTick: (tick: PartnerTick) => void = () => {},
): PartnerSetup {
  return {
    slot,
    roleId: 'scripted',
    label: 'Scripted',
    params: {},
    options: {},
    loadout: { equipment: { weapon: WHIP }, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() },
    stats: createDefaultStats(),
    startTile: () => start,
    createController: () => {
      let last = 0;
      return {
        observe: (tick) => {
          last = tick.state.currentTick;
          onTick(tick);
        },
        decide: () => inputs[last + 1] ?? [],
      };
    },
  };
}

interface FightOptions {
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly user?: Coordinate;
  /** Null for a solo fight. */
  readonly partner?: Coordinate | null;
  readonly inputs?: Inputs;
  /** Where the user clicks to walk, by tick; they keep going there. */
  readonly userWalks?: Readonly<Record<number, Coordinate>>;
  /** Sees every tick the partner is shown. */
  readonly onTick?: (tick: PartnerTick) => void;
  readonly contract?: YamaContractConfig;
  readonly fireballSeed?: number;
  readonly voidFlareSeed?: number;
}

function fight(options: FightOptions = {}) {
  const { user = USER_FAR, partner = PARTNER_FAR, fireballSeed = 1, voidFlareSeed = 0 } = options;
  const encounter = new YamaEncounter(options.contract);
  encounter.reset({ encounterSeed: 5, fireballSeed, voidFlareSeed, firstRangeMageType: 'magic' });
  const engine = new SimulationEngine({
    encounter,
    startPos: user,
    stats: createDefaultStats(),
    combatSeed: 3,
    mechanics: {
      // The user's alone: a partner never has it.
      infiniteHealth: true,
      ...options.mechanics,
    },
    ...(partner === null ? {} : { partners: [partnerSetup(partner, options.inputs, 1, options.onTick)] }),
  });
  engine.setEquipment({ weapon: WHIP });
  // Nothing here is about running out of hitpoints; the tests about dying set them back.
  if (partner !== null) setHp(engine, PARTNER, 5000, 5000);
  const events: GameEvent[] = [];
  let userTile: Coordinate = user;
  const to = (tick: number): void => {
    while (engine.currentTick < tick) {
      const before = engine.currentTick;
      userTile = options.userWalks?.[before + 1] ?? userTile;
      engine.advanceTick(userTile);
      if (engine.currentTick === before) return;
      events.push(...engine.getLastTickEvents());
    }
  };
  return { engine, encounter, events, to };
}

function worldOf(engine: SimulationEngine): WorldState {
  const world: unknown = Reflect.get(engine, 'worldState');
  if (!(world instanceof WorldState)) throw new Error('Expected world');
  return world;
}
function actorOf(engine: SimulationEngine, id: ActorId) {
  const actor = worldOf(engine).getPlayerById(id);
  if (actor === null) throw new Error(`Expected '${id}'`);
  return actor;
}
function yamaOf(engine: SimulationEngine): NpcActor {
  const yama = worldOf(engine).getNpc('yama');
  if (yama === null) throw new Error('Expected Yama');
  return yama;
}
function setHp(engine: SimulationEngine, id: ActorId, hp: number, maxHp = 99): void {
  const actor = actorOf(engine, id);
  actor.vitals = { hp, maxHp };
  actor.stats = { ...actor.stats, hitpoints: { current: hp, max: maxHp } };
}
function mark(engine: SimulationEngine, ...ids: ActorId[]): void {
  for (const id of ids) {
    const actor = actorOf(engine, id);
    actor.combatTimers = { ...actor.combatTimers, markOfDarknessActiveTicks: 100 };
  }
}
function flaresOf(engine: SimulationEngine): NpcActor[] {
  return worldOf(engine)
    .getNpcs()
    .filter(({ npcTypeId }) => npcTypeId === VOID_FLARE_NPC_ID);
}
/** Kills the partner on `tick`, as a hazard would. */
function killPartnerOn(engine: SimulationEngine, encounter: YamaEncounter, tick: number): void {
  setHp(engine, PARTNER, 1);
  encounter['state'].voidFlares.pendingImpacts.push({ impactTick: tick, targetId: PARTNER, damage: 99 });
}
const partnerIsAlive = (engine: SimulationEngine) => engine.getState().partners?.[0]?.alive;

const eventsOf = <K extends CoreGameEvent['type']>(events: readonly GameEvent[], type: K) =>
  events.filter((event): event is Extract<CoreGameEvent, { type: K }> => isCoreEvent(event, type));
const named = (events: readonly GameEvent[], type: string) => events.filter((event) => event.type === type);
const yamaAttacks = (events: readonly GameEvent[]) =>
  eventsOf(events, 'attack_started').filter(({ sourceId }) => sourceId === 'yama');
const hits = (engine: SimulationEngine, source: string) =>
  engine
    .getDamageHistory()
    .filter((entry) => entry.source === source)
    .map(({ tick, targetId }) => [tick, targetId]);
const crashesIn = (engine: SimulationEngine) => {
  const encounter = engine.getEncounterSnapshot();
  if (!isYamaSnapshot(encounter)) throw new Error('Expected a Yama snapshot');
  return encounter.visuals.fireballStates;
};

const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
beforeEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
});
afterEach(() => {
  vi.restoreAllMocks();
  clearResolvedArenaConfigs();
  setArenaConfig(arena.config, arena.unbounded);
});

describe('who can join', () => {
  it('is one partner in the base fight, and no one under a contract', () => {
    const build = (contract: YamaContractConfig | undefined, partners: readonly PartnerSetup[]) =>
      new SimulationEngine({ encounter: new YamaEncounter(contract), partners });
    expect(() => build(undefined, [partnerSetup(PARTNER_FAR)])).not.toThrow();
    expect(() => build(undefined, [partnerSetup(PARTNER_FAR), partnerSetup(PARTNER_FAR, {}, 2)])).toThrow('at most 1');
    for (const contract of [
      BLOODIED_BLOWS_CONFIG,
      DIVINE_SEVERANCE_CONFIG,
      FORFEIT_BREATH_CONFIG,
      GLYPHIC_ATTENUATION_CONFIG,
      SENSORY_CLOUDING_CONFIG,
    ]) {
      expect(() => build(contract, [partnerSetup(PARTNER_FAR)]), contract.kind).toThrow('at most 0');
      expect(new YamaEncounter(contract).maxPartners, contract.kind).toBeUndefined();
    }
  });

  it('starts the partner in the square a duo lands in, off the default start', () => {
    expect(DUO_LANDINGS.map(([tile]) => tile)).toContainEqual(YAMA_PARTNER_START);
    const start = encounterModuleForKind('yama_p3')?.descriptor.playerStart;
    expect(start).toBeDefined();
    expect(YAMA_PARTNER_START).not.toEqual(start);
  });

  it.skipIf(!yamaArenaAvailable())(
    "starts the partner on the real arena's floor",
    async () => {
      setArenaConfig(await installYamaArena());
      expect(isWalkableTile(YAMA_PARTNER_START[0], YAMA_PARTNER_START[1])).toBe(true);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it("leaves the fight's stats alone", () => {
    const [solo, duo] = [fight({ partner: null }), fight()].map(({ engine }) => yamaOf(engine));
    expect(duo.vitals).toEqual(solo.vitals);
    expect(duo.formulaStats).toEqual(solo.formulaStats);
  });
});

describe('whom Yama faces', () => {
  const facedIn = (engine: SimulationEngine) => engine.getState().npcs.find(({ id }) => id === 'yama')?.combatTargetId;

  it('is the user from the start, and through every cast', () => {
    const { engine, to } = fight({ mechanics: { ...QUIET, yamaMageRange: true } });
    expect(facedIn(engine)).toBe(USER);
    to(60);
    expect(facedIn(engine)).toBe(USER);
  });

  it('turns to the one he swings at, as he swings, and stays on them', () => {
    const { engine, to } = fight({
      partner: BESIDE_YAMA,
      mechanics: { ...QUIET, yamaMelee: true, yamaMageRange: true },
      inputs: { [SWING]: [walk(...PARTNER_FAR)] },
    });
    to(FIRST_BEAT);
    expect(facedIn(engine)).toBe(USER);
    to(SWING);
    expect(facedIn(engine)).toBe(PARTNER);
    to(60);
    expect(facedIn(engine)).toBe(PARTNER);
  });

  it('is whom he walks after once Break Shackles frees him', () => {
    for (const [faced, direction] of [
      [USER, -1],
      [PARTNER, 1],
    ] as const) {
      const { engine, to } = fight({ user: [20, 30], partner: [42, 30], mechanics: QUIET });
      yamaOf(engine).indefinitelyBound = false;
      yamaOf(engine).combat.targetId = faced;
      const [x] = yamaOf(engine).position;
      to(3);
      expect(Math.sign(yamaOf(engine).position[0] - x), faced).toBe(direction);
    }
  });
});

describe("Yama's magic and ranged attacks", () => {
  const casts: Partial<MechanicsConfig> = { ...QUIET, yamaMageRange: true };

  it('are one attack that lands on both three ticks later, each against their own prayer', () => {
    // Magic first, and only the partner prays against it.
    const { engine, events, to } = fight({ mechanics: casts, inputs: { 1: [pray(PrayerType.ProtectMagic)] } });
    to(FIRST_CAST_LANDS);
    expect(yamaAttacks(events)).toMatchObject([
      { tick: FIRST_CAST, targetId: USER, alsoTargetIds: [PARTNER], style: 'magic', impactDelayTicks: 3 },
    ]);
    expect(engine.getDamageHistory()).toMatchObject([
      { tick: FIRST_CAST_LANDS, targetId: USER, activePrayer: null, prayedCorrectly: false },
      { tick: FIRST_CAST_LANDS, targetId: PARTNER, activePrayer: PrayerType.ProtectMagic, prayedCorrectly: true },
    ]);
  });

  it('show a partner that it is attacked, whomever he faces', () => {
    const seen: (readonly [number, string, number])[] = [];
    const { to } = fight({
      mechanics: casts,
      onTick: (tick) => {
        for (const { targetId, style, lands } of observeTick(tick, null, null).attacks) {
          if (targetId === PARTNER) seen.push([tick.state.currentTick, style, lands]);
        }
      },
    });
    to(FIRST_CAST + 7);
    expect(seen).toEqual([
      [FIRST_CAST, 'magic', FIRST_CAST_LANDS],
      [FIRST_CAST + 7, 'range', FIRST_CAST_LANDS + 7],
    ]);
  });

  it('change style once a cast, not once a player', () => {
    const styles = (partner: Coordinate | null) => {
      const { events, to } = fight({ partner, mechanics: casts });
      to(100);
      return yamaAttacks(events).map(({ tick, style }) => [tick, style]);
    };
    const solo = styles(null);
    expect(solo.length).toBeGreaterThan(8);
    expect(styles(PARTNER_FAR)).toEqual(solo);
  });

  it("roll against each one's own gear", () => {
    for (const [armoured, other] of [
      [PARTNER, USER],
      [USER, PARTNER],
    ]) {
      const { engine, to } = fight({ mechanics: casts });
      const actor = actorOf(engine, armoured);
      actor.equipmentStats = { ...actor.equipmentStats, defenceMagic: 1_000_000, defenceRanged: 1_000_000 };
      to(150);
      const landed = (id: ActorId) =>
        engine.getDamageHistory().filter(({ baseDamage, targetId }) => targetId === id && baseDamage > 0).length;
      expect(landed(armoured)).toBe(0);
      expect(landed(other)).toBeGreaterThan(3);
    }
  });
});

describe("Yama's axe", () => {
  const axe: Partial<MechanicsConfig> = { ...QUIET, yamaMelee: true, yamaMageRange: true, voidFlares: true };

  it.each([
    ['the user is beside him', BESIDE_YAMA, USER_FAR, USER],
    ['the partner is beside him', USER_FAR, BESIDE_YAMA, PARTNER],
    // Two tiles from the one struck, but not beside Yama.
    ['the other stands near the user', BESIDE_YAMA, [31, 35], USER],
    ['the other stands near the partner', [31, 35], BESIDE_YAMA, PARTNER],
  ] as const)('is at the one beside him alone when %s', (_when, user, partner, struck) => {
    const { engine, events, to } = fight({ user: [...user], partner: [...partner], mechanics: axe });
    to(SWING + 1);
    expect(yamaAttacks(events)).toMatchObject([{ tick: SWING, targetId: struck, style: 'melee' }]);
    expect(yamaAttacks(events)[0]).not.toHaveProperty('alsoTargetIds');
    expect(hits(engine, 'YamaAttack')).toEqual([[SWING + 1, struck]]);
    expect(named(events, 'voidflare_spawned')).toHaveLength(1);
  });

  it('takes the place of a cast for both, and leaves the style he was due', () => {
    const { engine, events, to } = fight({
      partner: BESIDE_YAMA,
      mechanics: axe,
      inputs: { [FIRST_CAST]: [walk(...PARTNER_FAR)] },
    });
    to(FIRST_CAST_LANDS + 7);
    expect(yamaAttacks(events)).toMatchObject([
      { tick: SWING, style: 'melee' },
      { tick: FIRST_CAST, style: 'melee', targetId: PARTNER },
      { tick: FIRST_CAST + 7, style: 'magic', targetId: PARTNER, alsoTargetIds: [USER] },
    ]);
    // The user, out of his reach, is hit by nothing until that cast.
    expect(hits(engine, 'YamaAttack').filter(([, id]) => id === USER)).toEqual([[FIRST_CAST_LANDS + 7, USER]]);
  });

  it.each([
    ['three tiles apart strikes both, each against their own prayer', [31, 33], [34, 33], true],
    ['four tiles apart strikes the one he faces', [30, 33], [34, 33], false],
  ] as const)('with both beside him, %s', (_what, user, partner, reaches) => {
    const { engine, events, to } = fight({
      user: [...user],
      partner: [...partner],
      mechanics: axe,
      inputs: { 3: [pray(PrayerType.ProtectMelee)] },
    });
    to(SWING + 1);
    expect(yamaAttacks(events)).toHaveLength(1);
    expect(yamaAttacks(events)[0]).toMatchObject({
      targetId: USER,
      ...(reaches ? { alsoTargetIds: [PARTNER] } : {}),
    });
    expect(named(events, 'voidflare_spawned')).toHaveLength(1);
    expect(
      engine.getDamageHistory().map(({ tick, targetId, prayedCorrectly }) => [tick, targetId, prayedCorrectly]),
    ).toEqual([[SWING + 1, USER, false], ...(reaches ? [[SWING + 1, PARTNER, true]] : [])]);
  });

  it('is decided by the tiles as the beat ends: a step on it counts, and one on the swing does not', () => {
    const attackAfter = (partner: Coordinate, tick: number, step: Coordinate) => {
      const { events, to } = fight({ partner, mechanics: axe, inputs: { [tick]: [walk(...step)] } });
      to(SWING);
      return yamaAttacks(events).map(({ targetId }) => targetId);
    };
    const OUT: Coordinate = [31, 35];
    expect(attackAfter(BESIDE_YAMA, FIRST_BEAT, OUT)).toEqual([]);
    expect(attackAfter(BESIDE_YAMA, SWING, OUT)).toEqual([PARTNER]);
    expect(attackAfter(OUT, FIRST_BEAT, BESIDE_YAMA)).toEqual([PARTNER]);
    expect(attackAfter(OUT, SWING, BESIDE_YAMA)).toEqual([]);
  });

  it('rolls for each of them', () => {
    const { engine, to } = fight({ user: BESIDE_YAMA, partner: [32, 33], mechanics: axe });
    const { equipmentStats } = actorOf(engine, PARTNER);
    actorOf(engine, PARTNER).equipmentStats = { ...equipmentStats, defenceSlash: 1_000_000 };
    to(100);
    const landed = (id: ActorId) =>
      engine
        .getDamageHistory()
        .filter(({ targetId, source, baseDamage }) => targetId === id && source === 'YamaAttack' && baseDamage > 0)
        .length;
    expect(landed(PARTNER)).toBe(0);
    expect(landed(USER)).toBeGreaterThan(3);
  });
});

it.each([
  ['casts', USER_FAR, PARTNER_FAR, {}],
  ['the axe', BESIDE_YAMA, [32, 33], { ...QUIET, yamaMelee: true }],
] as const)("a partner beside them leaves the user's rolls for %s as they were alone", (_what, user, partner, mechanics) => {
  const mine = (beside: Coordinate | null) => {
    const { engine, to } = fight({ user: [...user], partner: beside, mechanics });
    to(150);
    return engine.getDamageHistory().filter(({ targetId }) => targetId === USER);
  };
  const solo = mine(null);
  expect(solo.length).toBeGreaterThan(15);
  expect(mine([...partner])).toEqual(solo);
});

describe('Shadow Crash', () => {
  const crashes: Partial<MechanicsConfig> = { ...QUIET, fireballs: true };

  it.each(['player1', 'player2'] as const)('gives each their own, the user on the %s lines', (duoSide) => {
    const { engine, events, to } = fight({ mechanics: { ...crashes, duoSide } });
    // The user's burst opens as this seed has it, and the partner's always on the other axis.
    const mine = [0, 1, 2].map((set) => getFireballAngle(0, set, 1, 'random', duoSide));
    const diagonal = duoSide === 'player1' ? 'diagonal-alt' : 'diagonal';
    const theirs = [mine[2], diagonal, mine[0]];
    for (const [set, offset] of FIREBALL_SET_OFFSETS.entries()) {
      to(FIRST_SET + offset);
      const drawn = crashesIn(engine).filter(({ ticksIntoPhase }) => ticksIntoPhase === 0);
      expect(drawn).toEqual([
        { active: true, phaseIndex: set, centerPosition: USER_FAR, angle: mine[set], ticksIntoPhase: 0 },
        expect.objectContaining({ targetId: PARTNER, centerPosition: PARTNER_FAR, angle: theirs[set] }),
      ]);
      // The number an event carries is the set's in the snapshot, and no two sets share one.
      const spawned = named(events, 'fireball_spawned').slice(-2);
      expect(spawned.map((event) => Reflect.get(event, 'fireballIndex'))).toEqual(
        drawn.map(({ phaseIndex }) => phaseIndex),
      );
      expect((drawn[1].phaseIndex ?? 0) % 3).toBe(set);
      expect(drawn[1].phaseIndex).not.toBe(set);
    }
    to(60);
    expect(new Set(named(events, 'fireball_spawned').map((event) => Reflect.get(event, 'actorId')))).toEqual(
      new Set([undefined, PARTNER]),
    );
    expect(named(events, 'fireball_impact').filter((event) => 'actorId' in event)).toHaveLength(
      named(events, 'fireball_impact').length / 2,
    );
  });

  it('hurts only the one it is aimed at, on one tile or in the other’s line', () => {
    for (const partner of [USER_FAR, [31, 40]] as Coordinate[]) {
      const { engine, to } = fight({ partner, mechanics: { ...crashes, fireballStart: 'vertical' } });
      to(FIRST_SET + 4);
      // Landing and explosion, once each from their own; the other's set covers the same tiles.
      expect(hits(engine, 'Fireball')).toEqual([
        [FIRST_SET + 3, USER],
        [FIRST_SET + 3, PARTNER],
        [FIRST_SET + 4, USER],
        [FIRST_SET + 4, PARTNER],
      ]);
    }
  });

  it('gives both the burst the practice button calls', () => {
    const { engine, events, to } = fight({ mechanics: QUIET });
    engine.executeEncounterCommand(YAMA_SPAWN_FIREBALL_COMMAND);
    to(2);
    const [mine, theirs] = crashesIn(engine);
    expect(mine).toMatchObject({ phaseIndex: -1, centerPosition: USER_FAR });
    expect(mine).not.toHaveProperty('targetId');
    expect(theirs).toMatchObject({ targetId: PARTNER, centerPosition: PARTNER_FAR });
    expect([mine.angle, theirs.angle].sort()).toEqual(['horizontal', 'vertical']);
    expect(-(theirs.phaseIndex ?? 0) % 3).toBe(1);
    to(5);
    const second = crashesIn(engine).filter(({ ticksIntoPhase }) => ticksIntoPhase === 0);
    expect(second.map(({ angle }) => angle)).toEqual(['diagonal', 'diagonal-alt']);
    to(20);
    expect(named(events, 'fireball_spawned')).toHaveLength(6);
    expect(crashesIn(engine)).toEqual([]);
  });

  it('gives way to a swing for both, whichever of them drew it', () => {
    const drawn = (user: Coordinate, partner: Coordinate) => {
      const { engine, to } = fight({ user, partner, mechanics: { ...crashes, yamaMelee: true } });
      to(FIRST_SET);
      return crashesIn(engine).length;
    };
    expect(drawn(USER_FAR, BESIDE_YAMA)).toBe(0);
    expect(drawn(BESIDE_YAMA, PARTNER_FAR)).toBe(0);
    expect(drawn(USER_FAR, PARTNER_FAR)).toBe(2);
  });

  describe('perfect dodges', () => {
    const EXPLODES = FIRST_SET + 4;
    const OWN: Coordinate = [31, 41];
    const DODGE: Coordinate = [32, 41];
    /** Settings that open {@link OWN}'s burst vertical, for the user or for the partner opposite them. */
    const opening = (fireballStart: 'vertical' | 'horizontal') => ({ ...crashes, fireballStart });

    it('pay the one whose set it was, and no one on the same tile', () => {
      const { engine, encounter, events, to } = fight({
        user: [36, 41],
        partner: OWN,
        mechanics: opening('horizontal'),
        userWalks: { [FIRST_SET]: DODGE },
        inputs: { [FIRST_SET]: [walk(...DODGE)] },
      });
      mark(engine, USER, PARTNER);
      const speedUp = vi.spyOn(engine['combatSystem'], 'speedUpNextAttack');
      to(EXPLODES);
      expect(engine.playerPosition).toEqual(DODGE);
      expect(actorOf(engine, PARTNER).position).toEqual(DODGE);
      expect(named(events, 'yama_perfect_dodge')).toMatchObject([
        { tick: EXPLODES, actorId: PARTNER, playerPosition: DODGE, fireballCenter: OWN },
      ]);
      expect(speedUp.mock.calls).toEqual([[PARTNER, 1, EXPLODES]]);
      const { fireballs } = encounter['state'];
      expect(crashesOf(fireballs, PARTNER).shadowWaveImmunityTick).toBe(EXPLODES + 1);
      expect(crashesOf(fireballs, USER).shadowWaveImmunityTick).toBeNull();
    });

    it("name no one when they are the user's", () => {
      const { engine, events, to } = fight({
        user: OWN,
        partner: [36, 41],
        mechanics: opening('vertical'),
        userWalks: { [FIRST_SET]: DODGE },
      });
      mark(engine, USER, PARTNER);
      to(EXPLODES);
      expect(named(events, 'yama_perfect_dodge')).toHaveLength(1);
      expect(named(events, 'yama_perfect_dodge')[0]).not.toHaveProperty('actorId');
    });

    it('are refused for damage about to kill the one dodging, not for the other’s', () => {
      const { engine } = fight({ partner: DODGE });
      mark(engine, PARTNER);
      setHp(engine, PARTNER, 10);
      const dodgesWith = (targetId: ActorId, due: 'damages' | 'waveHitsDue'): boolean => {
        const state = createYamaSimulationState(encounterConfig(), { source: 'constructor', encounterSeed: 1 });
        const own = crashesOf(state.fireballs, PARTNER);
        own.startPositions.set(0, OWN);
        const tickEvents = new TickEvents();
        const hit: EnvironmentalDamage = { baseDamage: [16, 20], attackType: 'typeless', source: 'Waves', targetId };
        resolveFireballHazards(own, {
          ctx: { tick: EXPLODES, tickEvents, grantNextAttackSpeedup: () => {} },
          ownerId: PARTNER,
          player: { id: PARTNER, actor: actorOf(engine, PARTNER), position: DODGE },
          activePhases: [{ startTick: FIRST_SET, endTick: EXPLODES, angle: 'vertical', instanceId: 0 }],
          sourceActorId: 'yama',
          damage: 1,
          damages: [],
          waveHitsDue: [],
          [due]: [hit],
        });
        return tickEvents.flush().some(({ type }) => type === 'yama_perfect_dodge');
      };
      for (const due of ['damages', 'waveHitsDue'] as const) {
        expect([dodgesWith(USER, due), dodgesWith(PARTNER, due)], due).toEqual([true, false]);
      }
    });
  });
});

function encounterConfig() {
  return { waves: new YamaEncounter()['resolvedConfig'].waves };
}

describe('shadow waves', () => {
  const waves: Partial<MechanicsConfig> = { ...QUIET, waves: true };
  /** In the arena's north-east corner, where no wave reaches. */
  const CLEAR: Coordinate = [43, 41];

  /** A tile a wave crosses on some tick from 30, and that tick. */
  function crossing(encounter: YamaEncounter, tile: Coordinate = [31, 37]): { tick: number; tile: Coordinate } {
    for (let tick = 30; tick < 60; tick++) {
      if (isWaveTile(...tile, tick, encounter['state'].run.waveConfig)) return { tick, tile };
    }
    throw new Error('Expected a wave');
  }

  it('are one schedule that hits whoever stands in them', () => {
    const { tick, tile } = crossing(new YamaEncounter());
    const both = fight({ user: tile, partner: tile, mechanics: waves });
    both.to(tick);
    expect(hits(both.engine, 'Waves')).toEqual([
      [tick, USER],
      [tick, PARTNER],
    ]);
    const solo = fight({ user: tile, partner: null, mechanics: waves });
    solo.to(tick);
    expect(named(both.events, 'wave_activated')).toEqual(
      named(solo.events, 'wave_activated').map((event) => ({ ...event, eventId: expect.any(Number) })),
    );
  });

  it('spare only the one who made the dodge', () => {
    const { tick, tile } = crossing(new YamaEncounter());
    for (const [dodged, hit] of [
      [USER, PARTNER],
      [PARTNER, USER],
    ]) {
      const { engine, encounter, to } = fight({ user: tile, partner: tile, mechanics: waves });
      crashesOf(encounter['state'].fireballs, dodged).shadowWaveImmunityTick = tick;
      to(tick);
      expect(hits(engine, 'Waves')).toEqual([[tick, hit]]);
    }
  });

  it.each([
    [USER, PARTNER],
    [PARTNER, USER],
  ])('drop the prayer of the one they hit alone: %s', (struck, spared) => {
    // Where the two arms cross, so one wave is over it for one tick alone.
    const { tick, tile } = crossing(new YamaEncounter(), [30, 37]);
    const { engine, events, to } = fight({
      user: struck === USER ? tile : CLEAR,
      partner: struck === PARTNER ? tile : CLEAR,
      mechanics: waves,
      inputs: { [tick - 1]: [pray(PrayerType.ProtectMagic)], [tick + 1]: [pray(PrayerType.ProtectRange)] },
    });
    const prayers = () => [actorOf(engine, struck).activePrayer, actorOf(engine, spared).activePrayer];
    to(tick - 2);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    to(tick - 1);
    expect(prayers()).toEqual([PrayerType.ProtectMagic, PrayerType.ProtectMagic]);
    to(tick);
    expect(hits(engine, 'Waves')).toEqual([[tick, struck]]);
    expect(prayers()).toEqual([null, PrayerType.ProtectMagic]);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    to(tick + 1);
    expect(prayers()).toEqual([null, PrayerType.ProtectRange]);
    // The chat is the user's: the injury line, then the refusal.
    const lines = named(events, 'game_message').filter((event) => event.tick >= tick);
    expect(lines).toHaveLength(struck === USER ? 2 : 0);
  });

  it('do not land on a partner killed earlier on the tick', () => {
    const { tick, tile } = crossing(new YamaEncounter());
    const { engine, encounter, to } = fight({ user: tile, partner: tile, mechanics: waves });
    killPartnerOn(engine, encounter, tick);
    to(tick);
    expect(partnerIsAlive(engine)).toBe(false);
    expect(hits(engine, 'Waves')).toEqual([[tick, USER]]);
  });
});

describe('void flares', () => {
  const flares: Partial<MechanicsConfig> = { ...QUIET, voidFlares: true };

  it('come as many and as often as alone', () => {
    const spawns = (partner: Coordinate | null) => {
      const { events, to } = fight({ partner, mechanics: flares });
      to(210);
      return named(events, 'voidflare_spawned').map(({ tick, ...event }) => [tick, Reflect.get(event, 'position')]);
    };
    const solo = spawns(null);
    expect(solo).toHaveLength(6);
    expect(spawns(PARTNER_FAR)).toEqual(solo);
  });

  it('appear under neither player, four at the most', () => {
    const [first, second, third] = VOID_FLARE_SPAWN_POSITIONS;
    const { engine } = fight({ user: [...first], partner: [...second], mechanics: QUIET });
    engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    expect(flaresOf(engine).map(({ position }) => position)).toEqual([third]);

    const crowded = fight({ mechanics: QUIET });
    for (let press = 0; press < 6; press++) crowded.engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    expect(flaresOf(crowded.engine)).toHaveLength(4);
  });

  it('explode on each, a tick after the explosion', () => {
    const { engine, events, to } = fight({ mechanics: QUIET });
    engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    to(30);
    const [exploded, ...others] = named(events, 'voidflare_exploded');
    expect(others).toEqual([]);
    const history = engine.getDamageHistory();
    expect(history.map(({ tick, targetId }) => [tick, targetId])).toEqual([
      [exploded.tick + 1, USER],
      [exploded.tick + 1, PARTNER],
    ]);
    const graphics = eventsOf(events, 'player_graphic_applied');
    expect(graphics.map(({ actorId }) => actorId)).toEqual([undefined, PARTNER]);
    expect(graphics[0]).not.toHaveProperty('actorId');
  });

  it("deal the user what they would alone, and roll the partner's apart from it", () => {
    const rolls = (partner: Coordinate | null) => {
      const { engine, to } = fight({ partner, mechanics: flares });
      to(300);
      return engine.getDamageHistory().filter(({ source }) => source === 'VoidFlare');
    };
    const of = (id: ActorId, history: ReturnType<typeof rolls>) =>
      history.filter(({ targetId }) => targetId === id).map(({ baseDamage }) => baseDamage);
    const together = rolls(PARTNER_FAR);
    const mine = of(USER, together);
    expect(mine.length).toBeGreaterThan(5);
    expect(mine).toEqual(of(USER, rolls(null)));
    const apart = of(PARTNER, together).map((damage, index) => damage - mine[index]);
    expect(new Set(apart).size).toBeGreaterThan(3);
  });

  it.each([
    ['the partner', false],
    ['both on one tick', true],
  ])('die once to %s, and never explode', (_who, both) => {
    // Beside the flare that comes up on the first corner.
    const { engine, events, to } = fight({
      user: [26, 27],
      partner: [27, 27],
      mechanics: QUIET,
      inputs: { 5: [attack('vf-0')] },
    });
    engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    to(4);
    flaresOf(engine)[0].vitals.hp = 1;
    if (both) engine.applyAction({ type: 'attackTarget', targetId: 'vf-0' });
    to(5);
    expect(eventsOf(events, 'attack_started').map(({ sourceId }) => sourceId)).toEqual(
      both ? [USER, PARTNER] : [PARTNER],
    );
    to(40);
    expect(eventsOf(events, 'actor_died').filter(({ actorId }) => actorId === 'vf-0')).toHaveLength(1);
    expect(named(events, 'voidflare_destroyed')).toHaveLength(1);
    expect(named(events, 'voidflare_exploded')).toEqual([]);
    expect(hits(engine, 'VoidFlare')).toEqual([]);
  });
});

describe('dying', () => {
  const casting: Partial<MechanicsConfig> = { ...QUIET, yamaMageRange: true, yamaMelee: true };

  it('mid-cast leaves the cast to land on the user, whom Yama then faces', () => {
    const { engine, encounter, events, to } = fight({ mechanics: casting });
    yamaOf(engine).combat.targetId = PARTNER;
    to(FIRST_CAST);
    expect(yamaAttacks(events)).toMatchObject([{ targetId: PARTNER, alsoTargetIds: [USER] }]);
    killPartnerOn(engine, encounter, FIRST_CAST + 1);
    to(FIRST_CAST_LANDS + 7);
    expect(partnerIsAlive(engine)).toBe(false);
    expect(hits(engine, 'YamaAttack')).toEqual([
      [FIRST_CAST_LANDS, USER],
      [FIRST_CAST_LANDS + 7, USER],
    ]);
    // The same beats and the style he was due, at the user alone.
    expect(yamaAttacks(events).slice(1)).toMatchObject([{ tick: FIRST_CAST + 7, targetId: USER, style: 'range' }]);
    expect(yamaAttacks(events)[1]).not.toHaveProperty('alsoTargetIds');
    expect(yamaOf(engine).combat.targetId).toBe(USER);
  });

  it('on the beat draws no swing, and between it and the swing loses that swing', () => {
    const attacksWithDeathOn = (tick: number) => {
      const { engine, encounter, events, to } = fight({
        partner: BESIDE_YAMA,
        mechanics: { ...casting, voidFlares: true },
      });
      to(tick - 1);
      killPartnerOn(engine, encounter, tick);
      to(FIRST_CAST);
      return {
        attacks: yamaAttacks(events).map(({ tick: at, targetId, style }) => [at, targetId, style]),
        flares: named(events, 'voidflare_spawned').map(({ tick: at }) => at),
      };
    };
    // The first beat has no cast to give in a swing's place.
    const next = [FIRST_CAST, USER, 'magic'];
    expect(attacksWithDeathOn(FIRST_BEAT)).toEqual({ attacks: [next], flares: [] });
    expect(attacksWithDeathOn(SWING)).toEqual({ attacks: [next], flares: [SWING] });
  });

  it('leaves a swing at both to strike the one still alive', () => {
    const { engine, encounter, events, to } = fight({ user: BESIDE_YAMA, partner: [32, 33], mechanics: casting });
    yamaOf(engine).combat.targetId = PARTNER;
    to(FIRST_BEAT);
    killPartnerOn(engine, encounter, SWING);
    to(SWING + 1);
    expect(yamaAttacks(events)).toMatchObject([{ tick: SWING, targetId: USER, style: 'melee' }]);
    expect(yamaAttacks(events)[0]).not.toHaveProperty('alsoTargetIds');
    expect(hits(engine, 'YamaAttack')).toEqual([[SWING + 1, USER]]);
  });

  it('mid-burst ends that player’s crashes once the set in the air has landed', () => {
    const { engine, encounter, events, to } = fight({ mechanics: { ...QUIET, fireballs: true } });
    to(FIRST_SET);
    killPartnerOn(engine, encounter, FIRST_SET + 1);
    to(FIRST_SET + 1);
    expect(partnerIsAlive(engine)).toBe(false);
    expect(crashesIn(engine).filter(({ targetId }) => targetId === PARTNER)).toHaveLength(1);
    to(60);
    const theirs = (type: string) => named(events, type).filter((event) => 'actorId' in event);
    expect(theirs('fireball_spawned').map(({ tick }) => tick)).toEqual([FIRST_SET]);
    expect(theirs('fireball_impact').map(({ tick }) => tick)).toEqual([FIRST_SET + 3]);
    expect(hits(engine, 'Fireball').filter(([, id]) => id === PARTNER)).toEqual([]);
    expect(named(events, 'fireball_spawned').length).toBeGreaterThan(5);
  });

  it('with a flare up leaves it to explode on the user alone', () => {
    const { engine, encounter, events, to } = fight({ mechanics: QUIET });
    engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    to(5);
    killPartnerOn(engine, encounter, 6);
    to(30);
    const [exploded] = named(events, 'voidflare_exploded');
    expect(hits(engine, 'VoidFlare')).toEqual([
      [6, PARTNER],
      [exploded.tick + 1, USER],
    ]);
    expect(eventsOf(events, 'actor_died').map(({ actorId }) => actorId)).toEqual([PARTNER]);
  });

  it("is the end of the run when it is the user's, whoever Yama was facing", () => {
    const { engine, encounter, to } = fight({ mechanics: { infiniteHealth: false } });
    yamaOf(engine).combat.targetId = PARTNER;
    setHp(engine, USER, 1);
    encounter['state'].voidFlares.pendingImpacts.push({ impactTick: 5, targetId: USER, damage: 1 });
    to(30);
    expect(engine.currentTick).toBe(5);
    expect(engine.getState()).toMatchObject({ isAlive: false, failedCondition: 'Death' });
    expect(partnerIsAlive(engine)).toBe(true);
  });
});

it("wins on the partner's killing blow, with nothing left in the air", () => {
  const inputs = { 6: [attack('yama')] };
  const { engine, events, to } = fight({ partner: BESIDE_YAMA, inputs });
  to(5);
  const yama = yamaOf(engine);
  yama.vitals.hp = 1;
  // Whether a whip gets through his defence is not what is asked here.
  if (yama.formulaStats) yama.formulaStats = { ...yama.formulaStats, alwaysAccuratePlayerHit: true };
  to(60);
  const kill = eventsOf(events, 'actor_died').find(({ actorId }) => actorId === 'yama');
  expect(
    engine
      .getDamageHistory()
      .filter(({ targetId }) => targetId === 'yama')
      .at(-1),
  ).toMatchObject({
    source: 'PartnerAttack',
    sourceId: PARTNER,
    tick: kill?.tick,
  });
  expect(engine.getEncounterOutcome().phase).toBe('victory');
  expect(crashesIn(engine)).toEqual([]);
  expect(
    engine.getDamageHistory().filter(({ tick, targetId }) => targetId !== 'yama' && tick > (kill?.tick ?? 0)),
  ).toEqual([]);
});

it.each([
  ['waves', 'Waves'],
  ['fireballs', 'Fireball'],
  ['voidFlares', 'VoidFlare'],
  ['yamaMelee', 'melee'],
  ['yamaMageRange', 'magic or ranged'],
])('switching off %s spares both', (key, source) => {
  const styles = { melee: ['melee'], 'magic or ranged': ['magic', 'range'] }[source];
  const struck = (on: boolean) => {
    const user = source === 'melee' ? BESIDE_YAMA : USER_FAR;
    const { engine, to } = fight({
      user,
      partner: user,
      mechanics: { ...QUIET, [key]: on },
    });
    to(100);
    return new Set(
      engine
        .getDamageHistory()
        .filter((entry) => (styles === undefined ? entry.source === source : styles.includes(entry.attackType)))
        .map(({ targetId }) => targetId),
    );
  };
  expect(struck(true)).toEqual(new Set([USER, PARTNER]));
  expect(struck(false)).toEqual(new Set());
});

it('adds nothing to what a solo fight publishes', () => {
  const { engine, events, to } = fight({ partner: null });
  mark(engine, USER);
  const keys = new Set<string>();
  for (let tick = 1; tick <= 100; tick++) {
    to(tick);
    for (const set of crashesIn(engine)) for (const key of Object.keys(set)) keys.add(key);
  }
  expect([...keys].sort()).toEqual(['active', 'angle', 'centerPosition', 'phaseIndex', 'ticksIntoPhase']);
  for (const type of ['fireball_spawned', 'fireball_impact', 'player_graphic_applied']) {
    const found = named(events, type);
    expect(found.length, type).toBeGreaterThan(0);
    for (const event of found) expect(event).not.toHaveProperty('actorId');
  }
  for (const event of yamaAttacks(events)) expect(event).not.toHaveProperty('alsoTargetIds');
  expect(engine.getState().npcs.find(({ npcTypeId }) => npcTypeId === YAMA_NPC_ID)?.combatTargetId).toBe(USER);
});

/** The simulator put through what the recordings show (`fixtures/yamaDuoCapture.ts`). */
describe('against recorded duos', () => {
  type Tiles = readonly [Coordinate, Coordinate, Coordinate];
  const other = (player: DuoPlayer): DuoPlayer => (player === 'A' ? 'B' : 'A');

  describe('the axe', () => {
    const YAMA = [29, 28] as const;
    const struckOn = (faced: DuoPlayer, A: Coordinate, B: Coordinate) =>
      planYamaSwing(
        [
          { id: 'A', tile: A },
          { id: 'B', tile: B },
        ],
        faced,
        YAMA,
      );

    it('is decided by the tiles on T-1, and by no other tick', () => {
      const wrongOn = (at: (tiles: Tiles) => Coordinate) =>
        DUO_SWINGS.filter(
          ({ faced, A, B, swing }) => struckOn(faced, at(A), at(B)).length > 0 !== (swing !== null),
        ).map(({ fight: id, tick }) => `${id} ${tick}`);
      expect(wrongOn(([, before]) => before)).toEqual([]);
      expect(wrongOn(([, , on]) => on)).toEqual([
        'QJiGbcta 47',
        '30hqdjEG 19',
        'K5FlqjmT 26',
        'PuMCkHFa 12',
        'u12TXFyR 47',
      ]);
      expect(wrongOn(([early]) => early)).toEqual(['8azUXZSS 61', 'LdVRAdeb 33', 'yRvsra55 47', 'u12TXFyR 47']);
    });

    it.each(DUO_SWINGS)('$fight, tick $tick', ({ faced, A, B, swing, fight: id }) => {
      const { engine, events, to } = fight({
        user: [...A[0]],
        partner: [...B[0]],
        mechanics: { ...QUIET, yamaMelee: true, voidFlares: true },
        userWalks: { [FIRST_BEAT]: [...A[1]], [SWING]: [...A[2]] },
        inputs: { [FIRST_BEAT]: [walk(...B[1])], [SWING]: [walk(...B[2])] },
      });
      const idOf = { A: USER, B: PARTNER };
      yamaOf(engine).combat.targetId = idOf[faced];
      to(FIRST_BEAT);
      expect([engine.playerPosition, actorOf(engine, PARTNER).position]).toEqual([A[1], B[1]]);
      to(SWING + 1);
      // The recorded turn with both beside him is the one case the policy of keeping to whom he faces gets wrong.
      const at = id === 'K5FlqjmT' ? faced : swing?.at;
      expect(yamaAttacks(events).map(({ tick, targetId }) => [tick, targetId])).toEqual(at ? [[SWING, idOf[at]]] : []);
      const splats = Object.keys(swing?.splats ?? {}).map((player) => [SWING + 1, idOf[player as DuoPlayer]]);
      expect(hits(engine, 'YamaAttack').sort()).toEqual(splats.sort());
      expect(named(events, 'voidflare_spawned')).toHaveLength(swing ? 1 : 0);
    });

    it('reaches another beside him within three tiles of the one he swings at, as in phases 1 and 2', () => {
      const wrong = (cases: readonly RecordedAxeReach[]) =>
        cases.filter(({ yama, target, other: tile, splat }) => {
          const struck = planYamaSwing(
            [
              { id: 'target', tile: target },
              { id: 'other', tile },
            ],
            'target',
            yama,
          );
          return struck.includes('other') !== (splat !== null);
        });
      expect(wrong(DUO_AXE_REACH)).toEqual([]);
      expect(wrong(DUO_AXE_REACH_EXCEPTIONS)).toEqual(DUO_AXE_REACH_EXCEPTIONS);
    });
  });

  describe('void flare explosions', () => {
    /**
     * A flare that explodes on both for exactly these rolls: the band is theirs, and of the seeds that should
     * give them (its own hash, on the tick it explodes) the fight is played until one does.
     */
    function explode(a: number, b: number | null, neSw: DuoPlayer, partnerDies = false) {
      const band: [number, number] = [Math.min(a, b ?? a), Math.max(a, b ?? a)];
      const spread = band[1] - band[0] + 1;
      let rollIndex: number | null = null;
      for (let fireballSeed = 1; fireballSeed <= 500; fireballSeed++) {
        if (rollIndex !== null) {
          const roll = voidFlareHash(fireballSeed, rollIndex);
          if (band[0] + (roll % spread) !== a || (b !== null && band[0] + (fmix32(roll) % spread) !== b)) continue;
        }
        const { engine, encounter, events, to } = fight({
          partner: b === null && !partnerDies ? null : PARTNER_FAR,
          mechanics: { ...QUIET, duoSide: neSw === 'A' ? 'player2' : 'player1' },
          contract: {
            ...BASE_YAMA_CONFIG,
            encounter: { voidFlares: { explosionDamage: { atZeroHp: band, perRemainingHp: 0 } } },
          },
          fireballSeed,
        });
        engine.executeEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
        if (partnerDies) killPartnerOn(engine, encounter, 5);
        to(30);
        const [exploded] = named(events, 'voidflare_exploded');
        rollIndex = exploded.tick * 100 + Number(String(Reflect.get(exploded, 'flareId')).replace('vf-', ''));
        const rolls = engine
          .getDamageHistory()
          .filter(({ tick }) => tick === exploded.tick + 1)
          .map(({ baseDamage }) => baseDamage);
        if (rolls.join() === (b === null ? [a] : [a, b]).join()) return Reflect.get(exploded, 'heal');
      }
      throw new Error(`No seed rolls ${a} and ${b}`);
    }

    it.each(
      DUO_EXPLOSIONS.filter(({ heals }) => heals.length === 1),
    )('$fight, tick $tick: rolls of $A and $B heal him $heals', ({ A, B, neSw, heals }) => {
      expect(explode(A[0], B[0], neSw)).toBe(heals[0]);
      // Nor would the other's roll have done, unless it was the same.
      if (A[0] !== B[0]) expect(explode(A[0], B[0], other(neSw))).not.toBe(heals[0]);
    });

    it.each(
      LONE_EXPLOSIONS.flatMap(({ fight: id, B, A, heals }) =>
        A.map((roll, flare) => [id, B, roll, heals[flare]] as const),
      ),
    )('%s, the other %s: a roll of %i heals him %i', (_id, B, roll, heal) => {
      expect(explode(roll, null, 'A', B === 'died')).toBe(heal);
    });

    it('heal by the roll and not the splat a dying player shows', () => {
      const { A, heal } = CAPPED_LONE_EXPLOSION;
      expect(voidFlareExplosionHeal(20, 1)).toBe(heal);
      expect(voidFlareExplosionHeal(A, 1)).toBeLessThan(heal);
    });

    it('heal once for each of two on one tick', () => {
      for (const { A, B, neSw, heals } of DUO_EXPLOSIONS.filter((row) => row.heals.length > 1)) {
        expect((neSw === 'A' ? A : B).map((roll) => voidFlareExplosionHeal(roll, 2))).toEqual(heals);
      }
    });
  });

  describe('Shadow Crash', () => {
    it.each(DUO_BURSTS)('$fight, tick $tick: each on their own lines, hurt by their own sets alone', (burst) => {
      const { lines, centers, paths, struck } = burst;
      const [start] = lines.A;
      if (start !== 'vertical' && start !== 'horizontal') throw new Error('Expected a burst to open on an axis');
      const steps = (player: DuoPlayer) => paths[player].map((tile, index) => [FIRST_BEAT + index, tile] as const);
      const { engine, to } = fight({
        user: [...paths.A[0]],
        partner: [...paths.B[0]],
        mechanics: {
          ...QUIET,
          fireballs: true,
          fireballStart: start,
          duoSide: lines.A[1] === 'diagonal' ? 'player1' : 'player2',
        },
        userWalks: Object.fromEntries(steps('A').map(([tick, tile]) => [tick, [...tile]])),
        inputs: Object.fromEntries(steps('B').map(([tick, tile]) => [tick, [walk(...tile)]])),
      });
      const seen: Record<DuoPlayer, (readonly [string | null, Coordinate | null])[]> = { A: [], B: [] };
      for (const offset of FIREBALL_SET_OFFSETS) {
        to(FIRST_SET + offset);
        for (const { targetId, angle, centerPosition, ticksIntoPhase } of crashesIn(engine)) {
          if (ticksIntoPhase === 0) seen[targetId === PARTNER ? 'B' : 'A'].push([angle, centerPosition]);
        }
      }
      to(SWING + 12);
      const recorded = (player: DuoPlayer) => lines[player].map((angle, set) => [angle, centers[player][set]]);
      expect(seen).toEqual({ A: recorded('A'), B: recorded('B') });
      const hurt = (id: ActorId) =>
        hits(engine, 'Fireball').flatMap(([tick, targetId]) => (targetId === id ? [Number(tick) - SWING] : []));
      expect({ A: hurt(USER), B: hurt(PARTNER) }).toEqual(struck);
    });

    it('hurts the one whose sets are not shown as lines crossing the other’s would', () => {
      const wrong = (cases: readonly RecordedUnseenSet[], crossing: boolean) =>
        cases.filter(({ lineOfA, aim, at, struck }) => {
          const axis = lineOfA === 'vertical' || lineOfA === 'horizontal';
          const mine = {
            start: axis ? lineOfA : 'vertical',
            side: lineOfA === 'diagonal' ? 'player1' : 'player2',
          } as const;
          const { start, side } = crossing ? yamaBurstLinesOf(PARTNER, mine) : mine;
          const angle = getFireballAngle(0, axis ? 0 : 1, 0, start, side);
          const outcome = fireballSetOutcome({ center: [...aim], angle, startTick: 0 }, 4, at);
          return (outcome === 'explosion') !== struck;
        });
      expect(wrong(DUO_UNSEEN_SETS, true)).toEqual([]);
      expect(wrong(DUO_UNSEEN_SETS, false)).toEqual(DUO_UNSEEN_SETS);
      expect(wrong([DUO_UNSEEN_SET_EXCEPTION], true)).toEqual([DUO_UNSEEN_SET_EXCEPTION]);
    });
  });

  it.each(DUO_FIGHTS)('$fight, attack by attack', ({ attacks, flares, deathOfB }) => {
    // He faces the user as a fight opens.
    const user = attacks[0].faces;
    const idOf = { [user]: USER, [other(user)]: PARTNER } as Record<DuoPlayer, ActorId>;
    const walks = (player: DuoPlayer) =>
      attacks.slice(1).flatMap((next, index) => {
        const tile = next[player];
        return tile ? [[attacks[index].tick, [...tile] as Coordinate] as const] : [];
      });
    const opening = (player: DuoPlayer) => [...(attacks[0][player] ?? USER_FAR)] as Coordinate;
    const { engine, encounter, events, to } = fight({
      user: opening(user),
      partner: opening(other(user)),
      userWalks: Object.fromEntries(walks(user)),
      inputs: Object.fromEntries(walks(other(user)).map(([tick, tile]) => [tick, [walk(...tile)]])),
      voidFlareSeed: VOID_FLARE_SPAWN_POSITIONS.findIndex((corner) => String(corner) === String(flares[0].corners[0])),
    });
    if (deathOfB !== undefined) expect(idOf.B).toBe(PARTNER);

    const recorded = [];
    const simulated = [];
    for (const { tick, kind, faces, A, B, splats, crash } of attacks) {
      if (deathOfB !== undefined && deathOfB < tick && partnerIsAlive(engine)) {
        to(deathOfB - 1);
        killPartnerOn(engine, encounter, deathOfB);
      }
      for (const { tick: spawn, killedOn } of flares) {
        if (killedOn === undefined || killedOn >= tick || engine.currentTick >= killedOn) continue;
        to(killedOn);
        for (const flare of flaresOf(engine)) {
          if (flare.spawnTick === spawn) destroyVoidFlare(flare, { tick: killedOn, tickEvents: new TickEvents() });
        }
      }
      to(tick - 1);
      const tileOf = (id: ActorId) => [...actorOf(engine, id).position];
      expect(tileOf(idOf.A), `A on ${tick - 1}`).toEqual(A);
      if (B) expect(tileOf(idOf.B), `B on ${tick - 1}`).toEqual(B);
      to(tick);
      const facing = yamaOf(engine).combat.targetId;
      to(tick + 3);
      const landed = hits(engine, 'YamaAttack').flatMap(([at, id]) => (at === tick + 3 ? [String(id)] : []));
      const isA = (event: GameEvent) => Reflect.get(event, 'actorId') === (idOf.A === USER ? undefined : idOf.A);
      recorded.push({
        tick,
        kind,
        faces: idOf[faces],
        landed: Object.keys(splats ?? {})
          .map((player) => idOf[player as DuoPlayer])
          .sort(),
        crash: crash === true,
      });
      simulated.push({
        tick,
        kind: yamaAttacks(events).find((event) => event.tick === tick)?.style ?? 'crash',
        faces: facing,
        landed: landed.sort(),
        crash: named(events, 'fireball_spawned').some((event) => event.tick === tick + 2 && isA(event)),
      });
    }
    expect(simulated).toEqual(recorded);
    const spawned = named(events, 'voidflare_spawned').map((event) => [
      event.tick,
      String(Reflect.get(event, 'position')),
    ]);
    const filled = flares.flatMap(({ tick, corners }) => corners.map((corner) => [tick, String(corner)]));
    expect(spawned.sort()).toEqual(filled.sort());
  });
});
