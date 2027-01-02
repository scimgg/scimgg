import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RUNE } from '../../../data/spellRunes';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { ObjType } from '../../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { canonical } from '../../../test/helpers/canonicalDigest';
import {
  type EncounterScript,
  ScriptedEncounter,
  type ScriptedTick,
  scriptedNpc,
} from '../../../test/helpers/scriptedEncounter';
import { type CombatSupplies, createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import {
  type Coordinate,
  EventType,
  type MechanicsConfig,
  type PartnerState,
  PrayerType,
} from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import type { ActorId } from '../../actors/types';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../constants';
import type { EncounterCommand } from '../../encounters/commands';
import type {
  EncounterCommandContext,
  EncounterContext,
  EnvironmentalDamage,
  NpcAttackRequest,
} from '../../encounters/types';
import { type CoreGameEvent, type GameEvent, isCoreEvent } from '../../events/types';
import type { PartnerTick } from '../../partners/observation';
import type { PartnerControllerInstance } from '../../partners/partner';
import { runPartner } from '../../partners/run';
import type { PlayableAction, PlayerInput } from '../../playerInput';
import { type EngineAction, REDEMPTION_SPOTANIM_ID, SimulationEngine } from '../../SimulationEngine';
import { WorldState } from '../../WorldState';
import type { PartnerSetup } from '../partnerSetup';
import { eventOwner, eventPlayerActorId } from '../playerIds';

const START: Coordinate = [31, 25];
const USER = 'player';
const ONE = 'partner:1';
const TWO = 'partner:2';

const WHIP = 4151;
const DRAGON_CLAWS = 13652;
const MAGIC_SHORTBOW = 861;
const RUNE_ARROW = 892;
const PURGING_STAFF = 29594;
const RING_OF_RECOIL = 2550;
const SHARK = 385;
const ROCK_CAKE = 7510;

const CACHE_INFO: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'test',
  revision: 1,
  timestamp: '2024-01-01T00:00:00Z',
  size: 0,
};

/** The scripted fight stands on the lobby's floor and answers to its kind. */
const JUMP = { encounter: 'lobby', type: 'jump-to-phase' } as unknown as EncounterCommand;

type Inputs = Readonly<Record<number, readonly PlayerInput[]>>;

/** Plays written-down inputs, by the tick they are for, and keeps what it was shown. */
class ScriptedController implements PartnerControllerInstance {
  readonly seen: { readonly tick: number; readonly events: readonly GameEvent[]; readonly self: string }[] = [];
  private last = Number.NaN;

  constructor(
    private readonly inputs: Inputs,
    private readonly log: string[] = [],
    private readonly name = '',
  ) {}

  observe({ state, events, self }: PartnerTick): void {
    this.last = state.currentTick;
    this.seen.push({ tick: this.last, events, self: canonical(self) });
    this.log.push(`${this.name} sees ${this.last}`);
  }

  decide(): readonly PlayerInput[] {
    this.log.push(`${this.name} decides for ${this.last + 1}`);
    return this.inputs[this.last + 1] ?? [];
  }
}

interface PartnerScript {
  readonly start?: Coordinate;
  readonly startTile?: PartnerSetup['startTile'];
  readonly equipment?: PartnerSetup['loadout']['equipment'];
  readonly inventory?: readonly number[];
  readonly supplies?: Partial<CombatSupplies>;
  readonly inputs?: Inputs;
  readonly createController?: () => PartnerControllerInstance;
}

function inventoryOf(ids: readonly number[] = []) {
  const inventory = createEmptyInventory();
  for (const [slot, id] of ids.entries()) inventory[slot] = { id };
  return inventory;
}

function partner(slot: number, script: PartnerScript = {}): PartnerSetup {
  return {
    slot,
    roleId: `role-${slot}`,
    label: `Role ${slot}`,
    params: {},
    options: {},
    loadout: {
      equipment: script.equipment ?? { weapon: WHIP },
      inventory: inventoryOf(script.inventory),
      supplies: { ...createEmptyCombatSupplies(), ...script.supplies },
    },
    stats: createDefaultStats(),
    startTile: script.startTile ?? (() => script.start ?? [START[0] + 2 * slot, START[1]]),
    createController: script.createController ?? (() => new ScriptedController(script.inputs ?? {})),
  };
}

interface Fight {
  readonly engine: SimulationEngine;
  readonly encounter: ScriptedEncounter;
  readonly events: GameEvent[];
  /** Advances to `tick`, giving the user the inputs written for each tick on the way. */
  readonly to: (tick: number) => void;
}

function fight(options: {
  readonly script?: EncounterScript;
  readonly partners?: readonly PartnerSetup[];
  readonly user?: PartnerScript & { readonly actions?: Readonly<Record<number, readonly EngineAction[]>> };
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly combatSeed?: number;
}): Fight {
  const { user = {} } = options;
  const encounter = new ScriptedEncounter({ maxPartners: 3, ...options.script });
  const engine = new SimulationEngine({
    encounter,
    startPos: user.start ?? START,
    stats: createDefaultStats(),
    initialInventory: inventoryOf(user.inventory),
    combatSeed: options.combatSeed ?? 7,
    ...(options.partners === undefined ? {} : { partners: options.partners }),
    ...(options.mechanics === undefined ? {} : { mechanics: options.mechanics }),
  });
  engine.setEquipment(user.equipment ?? { weapon: WHIP });
  engine.setCombatSupplies({ ...createEmptyCombatSupplies(), ...user.supplies });
  const events: GameEvent[] = [];
  const to = (tick: number): void => {
    while (engine.currentTick < tick) {
      const before = engine.currentTick;
      for (const action of user.actions?.[before + 1] ?? []) engine.applyAction(action);
      engine.advanceTick(engine.playerPosition);
      if (engine.currentTick === before) return;
      events.push(...engine.getLastTickEvents());
    }
  };
  return { engine, encounter, events, to };
}

const worldOf = (engine: SimulationEngine): WorldState => {
  const world: unknown = Reflect.get(engine, 'worldState');
  if (!(world instanceof WorldState)) throw new Error('Expected world');
  return world;
};
const actorOf = (engine: SimulationEngine, id: ActorId) => {
  const actor = worldOf(engine).getPlayerById(id);
  if (actor === null) throw new Error(`Expected '${id}'`);
  return actor;
};
/** Leaves each character on fewer hitpoints before the fight starts. */
const hurt = (engine: SimulationEngine, hitpoints: Readonly<Record<ActorId, number>>): void => {
  for (const [id, hp] of Object.entries(hitpoints)) {
    const actor = actorOf(engine, id);
    actor.vitals.hp = hp;
    actor.stats = { ...actor.stats, hitpoints: { ...actor.stats.hitpoints, current: hp } };
  }
};
const partnerOf = (engine: SimulationEngine, id: ActorId): PartnerState => {
  const state = engine.getState().partners?.find((candidate) => candidate.id === id);
  if (state === undefined) throw new Error(`Expected '${id}' in the state`);
  return state;
};
const eventsOf = <K extends CoreGameEvent['type']>(events: readonly GameEvent[], type: K) =>
  events.filter((event): event is Extract<CoreGameEvent, { type: K }> => isCoreEvent(event, type));

const act = (...actions: PlayableAction[]): PlayerInput[] => actions.map((action) => ({ kind: 'action', action }));
const attack = (targetId: string): PlayableAction => ({ type: 'attackTarget', targetId });
const pray = (prayer: PrayerType): PlayableAction => ({ type: 'protectionPrayer', prayer });
const use = (inventoryIndex: number, option?: 'guzzle'): PlayableAction => ({
  type: 'itemAction',
  inventoryIndex,
  ...(option === undefined ? {} : { option }),
});

/** Item data carrying nothing but how far each weapon reaches. */
const weaponRanges = (ranges: Readonly<Record<number, number>>): ObjTypeLoader => ({
  load: (id) => {
    const item = new ObjType(id, CACHE_INFO);
    item.params = new Map([
      [13, ranges[id] ?? 1],
      [14, 4],
    ]);
    return item;
  },
  getCount: () => 1,
  clearCache: () => {},
});

const boss = (overrides: Partial<Parameters<typeof scriptedNpc>[0]> = {}) =>
  scriptedNpc({ id: 'boss', position: [31, 26], size: 5, ...overrides });

const cast = (targetId: ActorId, overrides: Partial<NpcAttackRequest> = {}): NpcAttackRequest => ({
  attackerId: 'boss',
  targetId,
  style: 'magic',
  attackKind: 'magic_fire',
  rolledDamage: 20,
  accuracySucceeded: true,
  impactDelayTicks: 0,
  sourceDeathPolicy: 'persist',
  ...overrides,
});
const hazard = (targetId: ActorId | undefined, overrides: Partial<EnvironmentalDamage> = {}): EnvironmentalDamage => ({
  baseDamage: 10,
  attackType: 'typeless',
  source: 'Hazard',
  ...(targetId === undefined ? {} : { targetId }),
  ...overrides,
});

describe('simulated partners in the engine', () => {
  const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
  beforeEach(() => {
    clearResolvedArenaConfigs();
  });
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(arena.config, arena.unbounded);
  });

  describe('who is in the fight', () => {
    it('is named by their events, all but the user', () => {
      expect([eventOwner(USER), eventOwner(TWO)]).toEqual([{}, { actorId: TWO }]);
      const taken = { type: 'item_consumed', track: 'food', itemId: SHARK, eventId: 1, tick: 1 } as const;
      for (const id of [USER, ONE, TWO]) expect(eventPlayerActorId({ ...taken, ...eventOwner(id) })).toBe(id);
    });

    it('refuses partners an encounter does not declare, too many of them, and slots that name no one', () => {
      const build = (partners: readonly PartnerSetup[], maxPartners?: number) =>
        new SimulationEngine({ encounter: new ScriptedEncounter({ maxPartners }), partners });
      expect(() => build([partner(1)])).toThrow('at most 0 simulated partners');
      expect(() => build([partner(1), partner(2)], 1)).toThrow('at most 1 simulated partners');
      expect(() => build([partner(1), partner(1)], 2)).toThrow('its own slot');
      expect(() => build([partner(0)], 2)).toThrow('its own slot');
    });

    it('publishes them in slot order, and nothing in a solo fight', () => {
      expect(fight({}).engine.getState()).not.toHaveProperty('partners');
      const { engine } = fight({ partners: [partner(3), partner(1)] });
      expect(engine.getState().partners).toMatchObject([
        { id: 'partner:1', roleId: 'role-1', label: 'Role 1', alive: true, position: [33, 25] },
        { id: 'partner:3', roleId: 'role-3', label: 'Role 3', alive: true, position: [37, 25] },
      ]);
      expect(engine.getNpcCount()).toBe(0);
    });

    it('starts a reset run with a fresh controller, loadout and life', () => {
      const made: ScriptedController[] = [];
      const { engine, to } = fight({
        script: { ticks: { 1: { hazards: () => [hazard(ONE, { baseDamage: 200 })] } } },
        partners: [
          partner(1, {
            inventory: [SHARK],
            createController: () => {
              const controller = new ScriptedController({ 1: act(use(0)) });
              made.push(controller);
              return controller;
            },
          }),
        ],
      });
      to(2);
      expect(partnerOf(engine, ONE)).toMatchObject({ alive: false, diedTick: 1 });
      engine.reset();
      expect(partnerOf(engine, ONE)).toMatchObject({ alive: true, hp: 99 });
      expect(actorOf(engine, ONE).inventory[0]).toEqual({ id: SHARK });
      engine.advanceTick(engine.playerPosition);
      expect(made).toHaveLength(2);
      expect(made[1].seen.map(({ tick }) => tick)).toEqual([0]);
    });
  });

  describe('where they start', () => {
    const NORTH = { startsNorth: true } as Partial<MechanicsConfig>;
    const north: Coordinate = [33, 40];
    const south: Coordinate = [33, 25];
    const partners = [
      partner(1, { startTile: (mechanics) => (Reflect.get(mechanics, 'startsNorth') === true ? north : south) }),
      partner(2),
    ];
    const tiles = (engine: SimulationEngine) => engine.getState().partners?.map(({ position }) => position);
    const recorded = (engine: SimulationEngine) =>
      engine.getRunConfig().bootstrap?.partners?.map(({ startPosition }) => startPosition);

    it("follows the run's setup when it opens, and a change of it before the first tick", () => {
      const { engine } = fight({ partners, mechanics: NORTH });
      expect(tiles(engine)).toEqual([north, [35, 25]]);
      expect(recorded(engine)).toEqual(tiles(engine));
      engine.setMechanicsConfig({});
      expect(tiles(engine)).toEqual([south, [35, 25]]);
      expect(recorded(engine)).toEqual(tiles(engine));
      // As if it had opened there: nothing walked.
      const opened = fight({ partners }).engine;
      expect(actorOf(engine, ONE)).toEqual(actorOf(opened, ONE));
      expect(actorOf(engine, USER).position).toEqual(START);
    });

    it('stays put when the setup changes later, and is taken up by the next reset', () => {
      const { engine, to } = fight({ partners });
      to(1);
      engine.setMechanicsConfig(NORTH);
      to(2);
      expect(tiles(engine)).toEqual([south, [35, 25]]);
      engine.reset();
      expect(tiles(engine)).toEqual([north, [35, 25]]);
    });
  });

  describe('its own character', () => {
    it('keeps gear, supplies, delays, prayers and hitpoints apart', () => {
      const { engine, to, events } = fight({
        script: { npcs: [boss()] },
        user: {
          inventory: [SHARK, SHARK],
          actions: { 1: [attack('boss')], 3: [pray(PrayerType.ProtectMagic)] },
        },
        partners: [
          partner(1, {
            equipment: { weapon: WHIP },
            inventory: [SHARK, DRAGON_CLAWS],
            inputs: {
              1: act(
                { type: 'equipFromInventory', inventoryIndex: 1, itemId: DRAGON_CLAWS, slot: 'weapon' },
                attack('boss'),
              ),
              2: act(use(0), pray(PrayerType.ProtectRange), attack('boss')),
            },
          }),
        ],
      });
      hurt(engine, { [ONE]: 50 });
      to(3);
      const user = actorOf(engine, USER);
      const other = actorOf(engine, ONE);
      expect([user.equipment.weapon, other.equipment.weapon]).toEqual([WHIP, DRAGON_CLAWS]);
      expect(user.inventory.slice(0, 2)).toEqual([{ id: SHARK }, { id: SHARK }]);
      expect(other.inventory.slice(0, 2)).toEqual([null, { id: WHIP }]);
      expect([user.activePrayer, other.activePrayer]).toEqual([PrayerType.ProtectMagic, PrayerType.ProtectRange]);
      expect([user.vitals.hp, other.vitals.hp]).toEqual([99, 70]);
      // Whip and claws are both 4 ticks; only the one who ate waits three more.
      expect([engine.getPlayerNextAttackTick(USER), engine.getPlayerNextAttackTick(ONE)]).toEqual([5, 8]);
      expect(engine.getState()).toMatchObject({ playerHP: 99, activePrayer: PrayerType.ProtectMagic });
      expect(partnerOf(engine, ONE)).toMatchObject({ hp: 70, maxHp: 99, activePrayer: PrayerType.ProtectRange });

      // Only the partner's events name a character; what only their own player sees is not emitted.
      expect(eventsOf(events, 'item_equipped')).toMatchObject([{ actorId: ONE, itemId: DRAGON_CLAWS }]);
      expect(eventsOf(events, 'item_consumed')).toMatchObject([{ actorId: ONE, itemId: SHARK }]);
      expect(eventsOf(events, 'prayer_changed').map(({ actorId }) => actorId)).toEqual([ONE, USER]);
    });

    it('gives a partner none of the practice aids the user plays with', () => {
      const { engine, to } = fight({
        script: { ticks: { 2: { hazards: () => [hazard(USER), hazard(ONE)] } } },
        mechanics: { infiniteHealth: true, infinitePrayer: true, infiniteStamina: true },
        user: { actions: { 1: [pray(PrayerType.ProtectMagic)] } },
        partners: [partner(1, { inputs: { 1: act(pray(PrayerType.ProtectMagic)) } })],
      });
      to(20);
      expect([actorOf(engine, USER).vitals.hp, actorOf(engine, ONE).vitals.hp]).toEqual([99, 89]);
      expect(actorOf(engine, USER).prayerState.points).toBe(99);
      expect(actorOf(engine, ONE).prayerState.points).toBeLessThan(99);
    });

    it('has one bound, one stunned and one free to act', () => {
      const walk: Inputs = { 3: [{ kind: 'walk', to: [33, 22] }, ...act(use(0))] };
      const { engine, to } = fight({
        script: {
          rules: { playerStunned: ({ player, tick }) => player.id === TWO && tick >= 3 && tick < 5 },
          ticks: {
            2: { npcBand: ({ party }) => party.find(({ id }) => id === ONE)?.bindMovementUntil(5) },
          },
        },
        partners: [
          partner(1, { inputs: walk, inventory: [SHARK] }),
          partner(2, { inputs: walk, inventory: [SHARK] }),
          partner(3, { inputs: walk, inventory: [SHARK] }),
        ],
      });
      hurt(engine, { [ONE]: 50, [TWO]: 50, 'partner:3': 50 });
      to(2);
      expect(engine.getCharacterState(USER).next).toEqual({ move: true, attack: true, inputs: true });
      expect(engine.getCharacterState(ONE).next).toEqual({ move: false, attack: true, inputs: true });
      expect(engine.getCharacterState(TWO).next).toEqual({ move: false, attack: false, inputs: true });
      expect(() => engine.getCharacterState('partner:9')).toThrow('not a player character');
      to(6);
      expect(engine.playerPosition).toEqual(START);
      // The clicks made while held are dropped, not walked later; the food went down either way.
      expect(partnerOf(engine, ONE)).toMatchObject({ position: [33, 25], hp: 70 });
      expect(partnerOf(engine, TWO)).toMatchObject({ position: [35, 25], hp: 70 });
      expect(partnerOf(engine, 'partner:3')).toMatchObject({ position: [33, 22], hp: 70 });
    });

    it.each([
      ['a command', (engine: SimulationEngine) => engine.queueEncounterCommand(JUMP)],
      ['a health preset', (engine: SimulationEngine) => engine.applyBossHpPreset(400)],
    ])('frees everyone the replaced fight had bound, by %s', (_how, jump) => {
      const walk: Inputs = { 6: [{ kind: 'walk', to: [33, 22] }] };
      const { engine, encounter, to } = fight({
        script: {
          npcs: [scriptedNpc({ id: 'boss', position: [31, 31] })],
          ticks: {
            2: {
              npcBand: ({ party }) => {
                for (const member of party) member.bindMovementUntil(50);
              },
            },
          },
        },
        partners: [partner(1, { inputs: walk }), partner(2, { inputs: walk })],
      });
      const release = (ctx: Pick<EncounterCommandContext, 'releasePlayerMovementBind'>) => {
        ctx.releasePlayerMovementBind?.();
        return {};
      };
      Object.assign(encounter, {
        executeCommand: (_command: unknown, ctx: EncounterCommandContext) => release(ctx),
        enterBossHpPhase: (_hp: number, ctx: EncounterCommandContext) => release(ctx),
      });
      to(3);
      const free = () => [USER, ONE, TWO].map((id) => engine.getCharacterState(id).next.move);
      expect(free()).toEqual([false, false, false]);
      expect(jump(engine)).toBe(true);
      to(4);
      expect(free()).toEqual([true, true, true]);
      to(8);
      expect(partnerOf(engine, ONE).position).toEqual([33, 22]);
      expect(partnerOf(engine, TWO).position).toEqual([33, 22]);
    });

    it('locks one character and leaves the others their inputs', () => {
      const eat: Inputs = { 3: act(use(0)) };
      const { engine, to } = fight({
        script: { ticks: { 2: { npcBand: ({ party }) => party[1].lockActionsUntil(4) } } },
        user: { inventory: [SHARK], actions: { 3: [use(0)] } },
        partners: [partner(1, { inventory: [SHARK], inputs: eat })],
      });
      hurt(engine, { [USER]: 50, [ONE]: 50 });
      to(2);
      expect(engine.getCharacterState(ONE).next).toEqual({ move: false, attack: false, inputs: false });
      expect(engine.isWalkHeldNextTick()).toBe(false);
      to(3);
      expect([engine.getState().playerHP, partnerOf(engine, ONE).hp]).toEqual([70, 50]);
    });

    it('shows the start of a tick no clicks, the last tick’s included', () => {
      const seen: [when: string, tick: number, id: ActorId, slots: readonly string[]][] = [];
      const note = (when: string, { tick, party }: Pick<EncounterContext, 'tick' | 'party'>) => {
        for (const { id, inputs } of party) {
          if (inputs.equipmentSlotClicks.length > 0) seen.push([when, tick, id, [...inputs.equipmentSlotClicks]]);
        }
      };
      const starts: number[] = [];
      const click = { type: 'equipmentSlotClick', slot: 'ring' } as const;
      const { to } = fight({
        script: {
          rules: {
            onTickStart: (ctx) => {
              starts.push(ctx.tick);
              note('start', ctx);
              return null;
            },
          },
          ticks: Object.fromEntries([1, 2, 3, 4].map((tick) => [tick, { npcBand: (ctx) => note('band', ctx) }])),
        },
        user: { actions: { 2: [click] } },
        partners: [partner(1, { inputs: { 2: act(click) } })],
      });
      to(4);
      expect(starts).toEqual([1, 2, 3, 4]);
      expect(seen).toEqual([
        ['band', 2, USER, ['ring']],
        ['band', 2, ONE, ['ring']],
      ]);
    });

    it('is shown alike to a partner, to whoever plays the user and to a role in the user’s place', () => {
      const reach: Readonly<Record<ActorId, number>> = { [USER]: 6, [ONE]: 9 };
      const script: EncounterScript = {
        npcs: [boss()],
        rules: {
          modifyPlayerCombatParams: (params, { player, tick }) => ({
            ...params,
            attackRange: reach[player.id],
            attackSpeed: tick < 3 ? params.attackSpeed : 2,
          }),
        },
      };
      const shown: PartnerTick['self']['combat'][] = [];
      const watcher = { observe: ({ self }: PartnerTick) => void shown.push(self.combat), decide: () => [] };
      const { engine, to } = fight({ script, partners: [partner(1, { createController: () => watcher })] });
      to(2);
      expect(engine.getCharacterState(USER).combat).toMatchObject({ attackRange: 6, attackSpeed: 4 });
      expect(engine.getCharacterState(ONE).combat).toMatchObject({ attackRange: 9, attackSpeed: 4 });
      to(3);
      expect(engine.getCharacterState(USER).combat).toMatchObject({ attackRange: 6, attackSpeed: 2 });
      expect(engine.getCharacterState(ONE).combat).toEqual(shown.at(-1));
      expect(shown.map(({ attackRange, attackSpeed }) => [attackRange, attackSpeed])).toEqual([
        ...[0, 1, 2].map(() => [9, 4]),
        [9, 2],
      ]);

      const inPlace: PartnerTick['self'][] = [];
      const role = { id: 'watcher', label: 'Watcher', params: {}, loadout: partner(1).loadout, create: () => watcher };
      const alone = fight({ script }).engine;
      runPartner({
        engine: alone,
        character: { observe: () => {}, decide: () => [{ kind: 'walk', to: [31, 20] }] },
        certification: {
          support: { kind: 'lobby', maxPartners: 1, roles: [role] },
          fight: () => ({ seeds: {}, start: START }),
          failures: { watcher: [] },
        },
        role: { roleId: 'watcher' },
        maxTicks: 4,
        onTick: ({ self }) => {
          // All but the walk, which only the caller of a run knows.
          expect({ ...self, walkTarget: null }).toEqual(alone.getCharacterState(USER));
          inPlace.push(self);
        },
      });
      expect(inPlace.map(({ combat }) => [combat.attackRange, combat.attackSpeed])).toEqual([
        ...[0, 1, 2].map(() => [6, 4]),
        [6, 2],
      ]);
      expect(inPlace.map(({ walkTarget }) => walkTarget)).toEqual([null, ...[1, 2, 3].map(() => [31, 20])]);
    });

    it('walks on to its own click until something ends the walk', () => {
      const { engine, to, events } = fight({
        script: {
          ticks: { 3: { npcBand: ({ party }) => party[1].forceMove([30, 20], { sequenceId: 9 }) } },
        },
        partners: [
          partner(1, {
            start: [33, 25],
            inputs: { 1: [...act({ type: 'runToggle' }), { kind: 'walk', to: [33, 15] }] },
          }),
        ],
      });
      to(2);
      expect(partnerOf(engine, ONE)).toMatchObject({ position: [33, 23], isMoving: true, isRunning: false });
      to(3);
      expect(partnerOf(engine, ONE)).toMatchObject({
        position: [30, 20],
        forcedMove: { from: [33, 23], to: [30, 20] },
      });
      expect(engine.getState()).not.toHaveProperty('playerForcedMove');
      expect(eventsOf(events, 'player_forced_move')).toMatchObject([{ actorId: ONE, sequenceId: 9 }]);
      to(6);
      expect(partnerOf(engine, ONE)).toMatchObject({ position: [30, 20], isMoving: false });
      expect(engine.playerPosition).toEqual(START);
    });

    it('takes a pile the user dropped, by the same click', () => {
      const { engine, to, events } = fight({
        user: { inventory: [SHARK], actions: { 1: [{ type: 'dropItem', inventoryIndex: 0 }] } },
        partners: [partner(1, { inputs: { 3: act({ type: 'pickupGroundItem', groundItemId: 'gi-1' }) } })],
      });
      to(6);
      expect(actorOf(engine, ONE).inventory[0]).toEqual({ id: SHARK });
      expect(engine.getState().groundItems).toEqual([]);
      expect(eventsOf(events, 'ground_item_dropped')[0]).not.toHaveProperty('actorId');
      expect(eventsOf(events, 'ground_item_taken')).toMatchObject([{ actorId: ONE }]);
    });
  });

  describe('dealing damage', () => {
    it('lands two characters’ hits on one NPC, each with its own delay, multiplier and credit', () => {
      const judged: { readonly by: ActorId; readonly damage: number; readonly launchTick: number }[] = [];
      const { engine, to, events, encounter } = fight({
        script: {
          npcs: [boss({ position: [31, 27], size: 3 })],
          rules: {
            // The partner's is worth something only on the tick it launches.
            outgoingDamageMultiplier: ({ player, tick }) => (player.id === USER ? 1 : tick === 1 ? 5 : 0),
            resolveTargetHitDamage: ({ damage, launchTick, projectedLaunch }, { player }) => {
              if (!projectedLaunch) judged.push({ by: player.id, damage, launchTick });
              return { kind: 'damage', damage };
            },
          },
        },
        combatSeed: 11,
        user: { start: [31, 26], actions: { 1: [attack('boss')] } },
        partners: [
          partner(1, {
            start: [32, 20],
            equipment: { weapon: MAGIC_SHORTBOW },
            supplies: { equippedAmmo: { id: RUNE_ARROW } },
            inputs: { 1: act(attack('boss')) },
          }),
        ],
      });
      engine.setObjTypeLoader(weaponRanges({ [MAGIC_SHORTBOW]: 7 }));
      to(4);
      const launched = eventsOf(events, 'attack_started').filter(({ tick }) => tick === 1);
      expect(launched.map(({ sourceId }) => sourceId)).toEqual([USER, ONE]);
      const [mine, theirs] = [USER, ONE].map((id) => judged.find(({ by }) => by === id));
      expect(mine).toMatchObject({ launchTick: 1 });
      expect(theirs).toMatchObject({ launchTick: 1 });
      expect(theirs?.damage).toBeGreaterThan(0);
      expect((theirs?.damage ?? 1) % 5).toBe(0);

      const history = engine.getDamageHistory();
      const byUser = history.filter(({ source }) => source === 'PlayerAttack');
      const byPartner = history.filter(({ source }) => source === 'PartnerAttack');
      expect(byUser[0]).not.toHaveProperty('sourceId');
      expect(byPartner[0]).toMatchObject({ sourceId: ONE, targetId: 'boss', effectiveDamage: theirs?.damage });
      expect(byPartner[0]).not.toHaveProperty('via');
      expect(encounter.attacksStarted.slice(0, 2).map(({ sourceId }) => sourceId)).toEqual([USER, ONE]);
      expect(encounter.attacksResolved.find(({ sourceId }) => sourceId === ONE)).not.toHaveProperty('via');

      const splats = eventsOf(events, 'hitsplat_spawned').filter(({ targetId }) => targetId === 'boss');
      expect(splats.filter(({ otherSource }) => otherSource === true)).toHaveLength(byPartner.length);
      expect(eventsOf(events, 'hit_applied').filter(({ sourceId }) => sourceId === ONE)).toHaveLength(byPartner.length);
      expect(eventsOf(events, 'xp_drop')).toHaveLength(
        byUser.some(({ effectiveDamage }) => effectiveDamage > 0) ? 1 : 0,
      );
      expect(engine.getState().npcs[0].hp).toBe(500 - history.reduce((sum, hit) => sum + hit.effectiveDamage, 0));
    });

    it('pays Death Charge to whoever made the kill', () => {
      const { engine, to, events } = fight({
        script: { npcs: [boss({ hp: 1 })] },
        combatSeed: 11,
        partners: [
          partner(1, {
            start: [32, 25],
            supplies: {
              spellbook: 'arceuus',
              runePouch: { kind: 'standard', slots: [{ id: RUNE.soul }, { id: RUNE.blood }, { id: RUNE.death }] },
            },
            inputs: { 1: act({ type: 'castDeathCharge' }), 2: act(attack('boss')) },
          }),
        ],
      });
      const special = { ...actorOf(engine, ONE).specialAttack, energy: 50 };
      actorOf(engine, ONE).specialAttack = special;
      actorOf(engine, USER).specialAttack = { ...special };
      to(20);
      expect(eventsOf(events, 'spell_self_cast')).toMatchObject([{ actorId: ONE }]);
      expect(eventsOf(events, 'death_charge_proc')).toMatchObject([{ actorId: ONE }]);
      expect(actorOf(engine, ONE).specialAttack.energy).toBeGreaterThan(actorOf(engine, USER).specialAttack.energy);
    });

    it('says whose special made a kill only when it was a partner’s', () => {
      const spec = { type: 'specialAttackToggle' } as const;
      const kit = { start: [32, 25] as Coordinate, equipment: { weapon: PURGING_STAFF } };
      const slots = [{ id: RUNE.soul }, { id: RUNE.blood }, { id: RUNE.death }, { id: RUNE.fire }] as const;
      const supplies = { spellbook: 'arceuus', runePouch: { kind: 'divine', slots } } as const;
      const demon = (): NpcActor => {
        const npc = boss({ hp: 1 });
        if (npc.formulaStats === undefined) throw new Error('Expected formula stats');
        npc.formulaStats = { ...npc.formulaStats, attributes: ['demon'] };
        return npc;
      };
      const killGraphic = (script: Parameters<typeof fight>[0]) => {
        const { engine, to, events } = fight({ ...script, script: { npcs: [demon()] }, combatSeed: 11 });
        to(6);
        expect(engine.getState().npcs[0].hp).toBe(0);
        const [{ tick: _tick, eventId: _eventId, ...graphic }, ...rest] = eventsOf(events, 'npc_graphic_applied');
        expect(rest).toEqual([]);
        return graphic;
      };
      const mine = killGraphic({ user: { ...kit, supplies, actions: { 1: [spec, attack('boss')] } } });
      expect(mine).toStrictEqual({
        type: 'npc_graphic_applied',
        targetId: 'boss',
        spotAnimId: mine.spotAnimId,
        height: 0,
      });
      const theirs = killGraphic({
        partners: [partner(1, { ...kit, supplies, inputs: { 1: act(spec, attack('boss')) } })],
      });
      expect(theirs).toStrictEqual({ ...mine, sourceId: ONE });
    });

    it('refuses a partner a thrall, a Spellbook Swap and every control that is not a character’s own', () => {
      for (const action of [
        { type: 'castThrall', spellName: 'Resurrect Greater Ghost' },
        { type: 'castSpellbookSwap', book: 'ancient' },
        { type: 'setBossHp', hp: 1 },
      ]) {
        const inputs = { 1: act(action as PlayableAction) };
        const { to } = fight({ script: { npcs: [boss()] }, partners: [partner(1, { inputs })] });
        expect(() => to(1)).toThrow(/controls|player input/);
      }
    });
  });

  describe('taking damage', () => {
    it('judges two delayed hits against each target’s own prayer, and rolls each with its own', () => {
      const { engine, to } = fight({
        script: {
          npcs: [boss()],
          rules: { incomingDamageMultiplier: ({ player }) => (player.id === USER ? 1 : 2) },
          ticks: {
            2: {
              npcAttacks: () =>
                [USER, ONE, TWO].map((targetId) => cast(targetId, { impactDelayTicks: 3, prayerCheckAt: 'impact' })),
            },
          },
        },
        user: { actions: { 1: [pray(PrayerType.ProtectMelee)], 4: [pray(PrayerType.ProtectMagic)] } },
        partners: [
          partner(1, {
            inputs: { 1: act(pray(PrayerType.ProtectMagic)), 4: act(pray(PrayerType.ProtectMelee)) },
          }),
          partner(2),
        ],
      });
      to(5);
      expect(
        engine
          .getDamageHistory()
          .map(({ targetId, activePrayer, prayedCorrectly, effectiveDamage }) => [
            targetId,
            activePrayer,
            prayedCorrectly,
            effectiveDamage,
          ]),
      ).toEqual([
        [USER, PrayerType.ProtectMagic, true, 0],
        [ONE, PrayerType.ProtectMelee, false, 40],
        [TWO, null, false, 40],
      ]);
    });

    it('gives recoil, Redemption and self-damage to the character they happened to', () => {
      const { engine, to, events } = fight({
        script: {
          npcs: [boss()],
          ticks: {
            3: { npcAttacks: () => [cast(ONE, { rolledDamage: 20 })] },
            6: { npcAttacks: () => [cast(ONE, { rolledDamage: 2 })] },
          },
        },
        partners: [
          partner(1, {
            equipment: { weapon: WHIP, ring: RING_OF_RECOIL },
            inventory: [ROCK_CAKE],
            inputs: { 1: act(use(0, 'guzzle')), 5: act(pray(PrayerType.Redemption)) },
          }),
        ],
      });
      hurt(engine, { [ONE]: 31 });
      to(2);
      const cake = eventsOf(events, 'hitsplat_spawned');
      expect(cake).toMatchObject([{ targetId: ONE, otherSource: true }]);
      const hp = partnerOf(engine, ONE).hp;
      expect(hp).toBe(31 - cake[0].amount);
      to(4);
      expect(engine.getDamageHistory().at(-1)).toMatchObject({
        source: 'PartnerAttack',
        sourceId: ONE,
        targetId: 'boss',
        attackType: 'typeless',
      });
      hurt(engine, { [ONE]: 10 });
      to(6);
      expect(partnerOf(engine, ONE)).toMatchObject({ hp: 8 + Math.floor(99 / 4), activePrayer: null });
      expect(eventsOf(events, 'player_graphic_applied')).toMatchObject([
        { actorId: ONE, spotAnimId: REDEMPTION_SPOTANIM_ID },
      ]);
      expect(engine.getState()).toMatchObject({ playerHP: 99, prayerState: { points: 99 } });
      expect(actorOf(engine, USER).stats.hitpoints.current).toBe(99);
    });

    it('gives Vengeance to the character who cast it, and spends it on a hit to them alone', () => {
      const { engine, to, events } = fight({
        script: {
          npcs: [boss()],
          ticks: { 3: { npcAttacks: () => [cast(USER)] }, 5: { npcAttacks: () => [cast(ONE)] } },
        },
        partners: [
          partner(1, {
            inventory: [RUNE.earth, RUNE.astral, RUNE.death],
            supplies: { spellbook: 'lunar' },
            inputs: { 1: act({ type: 'castVengeance' }) },
          }),
        ],
      });
      to(4);
      expect(eventsOf(events, 'spell_self_cast')).toMatchObject([{ actorId: ONE }]);
      expect(actorOf(engine, USER).combatTimers).toMatchObject({ vengeanceActive: false, vengeanceCooldownTicks: 0 });
      expect(actorOf(engine, ONE).combatTimers.vengeanceActive).toBe(true);
      expect(eventsOf(events, 'overhead_text')).toEqual([]);
      to(6);
      expect(actorOf(engine, ONE).combatTimers.vengeanceActive).toBe(false);
      expect(eventsOf(events, 'overhead_text')).toMatchObject([
        { anchor: { kind: 'actor', actorId: ONE }, overheadText: 'Taste vengeance!' },
      ]);
      expect(engine.getDamageHistory().at(-1)).toMatchObject({ sourceId: ONE, targetId: 'boss', effectiveDamage: 15 });
    });

    it("keeps the replies to a partner's casts on cooldown to themselves", () => {
      const clicks = act({ type: 'castVengeance' });
      const { engine, to, events } = fight({
        script: { npcs: [boss()] },
        partners: [
          partner(1, {
            inventory: [RUNE.earth, RUNE.astral, RUNE.death],
            supplies: { spellbook: 'lunar' },
            inputs: { 1: clicks, 3: clicks },
          }),
          partner(2, {
            inventory: [RUNE.death, RUNE.blood, RUNE.soul, RUNE.cosmic],
            supplies: { spellbook: 'arceuus' },
            inputs: {
              1: act({ type: 'castDeathCharge' }, { type: 'castMarkOfDarkness' }),
              3: act({ type: 'castDeathCharge' }, { type: 'castMarkOfDarkness' }),
            },
          }),
        ],
      });
      to(5);
      expect(eventsOf(events, 'spell_self_cast')).toHaveLength(3);
      expect(actorOf(engine, ONE).combatTimers.vengeanceCooldownTicks).toBeGreaterThan(0);
      expect(eventsOf(events, 'game_message')).toEqual([]);
    });

    it('makes a hazard say whom it hits once there is anyone else to hit', () => {
      const ticks = { 1: { hazards: () => [hazard(undefined)] } };
      const solo = fight({ script: { ticks } });
      solo.to(1);
      expect(solo.engine.getState().playerHP).toBe(89);
      expect(() => fight({ script: { ticks }, partners: [partner(1)] }).to(1)).toThrow('names no player character');
      const named = { 1: { hazards: () => [hazard(ONE, { disablesProtectionPrayersForTicks: 3 })] } };
      const { engine, to } = fight({
        script: { ticks: named },
        user: { actions: { 1: [pray(PrayerType.ProtectMagic)] } },
        partners: [partner(1, { inputs: { 1: act(pray(PrayerType.ProtectMagic)) } })],
      });
      to(1);
      expect(engine.getState()).toMatchObject({ playerHP: 99, activePrayer: PrayerType.ProtectMagic });
      expect(partnerOf(engine, ONE)).toMatchObject({ hp: 89, activePrayer: null });
    });
  });

  describe('dying', () => {
    it('ends only that partner, once, and the user can still win', () => {
      const { engine, to, events } = fight({
        script: {
          npcs: [boss({ hp: 30 })],
          boss: 'boss',
          ticks: { 3: { npcAttacks: () => [cast(ONE, { rolledDamage: 120, damageCap: 'none' })] } },
        },
        user: { equipment: { weapon: WHIP }, actions: { 5: [attack('boss')] } },
        partners: [
          partner(1, {
            start: [32, 25],
            inventory: [SHARK],
            inputs: { 3: act(pray(PrayerType.ProtectRange)), 4: act(use(0)), 5: [{ kind: 'walk', to: [33, 20] }] },
          }),
        ],
      });
      to(2);
      expect(worldOf(engine).occupancy.isBlocked(32, 25)).toBe(true);
      to(4);
      expect(partnerOf(engine, ONE)).toMatchObject({ alive: false, diedTick: 3, hp: 0, attackTarget: null });
      expect(worldOf(engine).occupancy.isBlocked(32, 25)).toBe(false);
      expect(engine.getState()).toMatchObject({ isAlive: true, failedCondition: null });
      to(80);
      expect(partnerOf(engine, ONE)).toMatchObject({ position: [32, 25], isMoving: false });
      expect(actorOf(engine, ONE).inventory[0]).toEqual({ id: SHARK });
      expect(eventsOf(events, 'actor_died').map(({ actorId }) => actorId)).toEqual([ONE, 'boss']);
      expect(engine.getEncounterOutcome().phase).toBe('victory');
    });

    it('still lands the arrow a partner loosed before it died', () => {
      const { engine, to } = fight({
        script: {
          npcs: [boss({ position: [31, 27], size: 3 })],
          ticks: { 2: { hazards: () => [hazard(ONE, { baseDamage: 200 })] } },
        },
        partners: [
          partner(1, {
            start: [32, 20],
            equipment: { weapon: MAGIC_SHORTBOW },
            supplies: { equippedAmmo: { id: RUNE_ARROW } },
            inputs: { 1: act(attack('boss')) },
          }),
        ],
      });
      engine.setObjTypeLoader(weaponRanges({ [MAGIC_SHORTBOW]: 7 }));
      to(12);
      expect(partnerOf(engine, ONE).diedTick).toBe(2);
      expect(
        engine
          .getDamageHistory()
          .filter(({ sourceId }) => sourceId === ONE)
          .map(({ tick }) => tick),
      ).toEqual([4]);
    });

    it('announces a partner an encounter rule ends once, and leaves the user standing', () => {
      const { engine, to, events } = fight({
        script: {
          npcs: [boss()],
          rules: { onPlayerDamageTaken: (_info, { player }) => (player.id === ONE ? 'ContractFailed' : null) },
          ticks: { 2: { npcAttacks: () => [cast(ONE), cast(USER)] } },
        },
        partners: [partner(1)],
      });
      to(3);
      expect(eventsOf(events, 'actor_died').map(({ actorId }) => actorId)).toEqual([ONE]);
      expect(partnerOf(engine, ONE)).toMatchObject({ alive: false, diedTick: 2 });
      expect(engine.getState()).toMatchObject({ isAlive: true, failedCondition: null, playerHP: 79 });
    });

    it.each<[string, ScriptedTick, string, (readonly [string, ActorId])[]]>([
      [
        'an attack that also hits a partner',
        { npcAttacks: () => [cast(USER), cast(ONE)] },
        'NpcAttack',
        [
          ['PlayerAttack', 'boss'],
          ['PartnerAttack', 'boss'],
          ['NpcAttack', USER],
          ['NpcAttack', ONE],
        ],
      ],
      [
        'a hazard, before both players’ swings land',
        { hazards: () => [hazard(USER)] },
        'Hazard',
        [
          ['Hazard', USER],
          ['PlayerAttack', 'boss'],
          ['PartnerAttack', 'boss'],
        ],
      ],
    ])('logs the user’s death once, to %s', (_label, tick, cause, hits) => {
      const { engine, to, events } = fight({
        // The swings of tick 5 land on 6.
        script: { npcs: [boss()], ticks: { 6: tick } },
        user: { actions: { 1: [attack('boss')] } },
        partners: [partner(1, { start: [32, 25], inputs: { 1: act(attack('boss')) } })],
      });
      hurt(engine, { [USER]: 1 });
      to(6);
      const landed = engine.getDamageHistory().filter((hit) => hit.tick === 6);
      expect(landed.map(({ source, targetId }) => [source, targetId])).toEqual(hits);
      expect(engine.getEventLog().filter(({ type }) => type === EventType.DEATH)).toEqual([
        { tick: 6, type: EventType.DEATH, cause },
      ]);
      expect(eventsOf(events, 'actor_died').map(({ actorId }) => actorId)).toEqual([USER]);
      expect(engine.getState()).toMatchObject({ isAlive: false, failedCondition: 'Death' });
      expect(partnerOf(engine, ONE).alive).toBe(true);
    });

    it('keeps the first reason a solo fight was lost for, though the user’s swing lands after it', () => {
      const { engine, to } = fight({
        // The swing of tick 5 lands on 6.
        script: {
          npcs: [boss()],
          rules: { onPlayerDamageTaken: () => 'ContractFailed' },
          ticks: { 6: { hazards: () => [hazard(USER)] } },
        },
        user: { actions: { 1: [attack('boss')] } },
      });
      hurt(engine, { [USER]: 1 });
      to(6);
      const landed = engine.getDamageHistory().filter((hit) => hit.tick === 6);
      expect(landed.map(({ source }) => source)).toEqual(['Hazard', 'PlayerAttack']);
      expect(engine.getEventLog().filter(({ type }) => type === EventType.DEATH)).toEqual([
        { tick: 6, type: EventType.DEATH, cause: 'Hazard' },
        { tick: 6, type: EventType.DEATH, cause: 'ContractFailed' },
      ]);
      expect(engine.getState()).toMatchObject({ isAlive: false, failedCondition: 'ContractFailed' });
    });

    it('loses the fight with the user, though a partner kills the boss on the same tick', () => {
      const seen: { bossHp: number; alive: boolean }[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const { engine, to } = fight({
          combatSeed: seed,
          script: {
            npcs: [boss({ hp: 1 })],
            boss: 'boss',
            ticks: { 2: { postTick: () => [hazard(USER, { baseDamage: 200 })] } },
          },
          partners: [partner(1, { start: [32, 25], inputs: { 1: act(attack('boss')) } })],
        });
        to(10);
        expect(engine.currentTick).toBe(2);
        expect(engine.getState()).toMatchObject({ isAlive: false, failedCondition: 'Death' });
        expect(engine.getEncounterOutcome().phase).toBe('active');
        seen.push({ bossHp: engine.getState().npcs[0].hp, alive: engine.getState().isAlive });
      }
      expect(seen).toContainEqual({ bossHp: 0, alive: false });
    });

    it('wins on a partner’s killing blow, by the ordinary rules', () => {
      const { engine, to } = fight({
        script: { npcs: [boss({ hp: 1 })], boss: 'boss' },
        partners: [partner(1, { start: [32, 25], inputs: { 1: act(attack('boss')) } })],
      });
      to(60);
      expect(engine.getEncounterOutcome().phase).toBe('victory');
    });
  });

  describe('deciding', () => {
    it('shows every partner a tick, then asks them all, before anything any of them chose is applied', () => {
      const log: string[] = [];
      const waiting: number[] = [];
      let engine: SimulationEngine | null = null;
      const controller = (name: string) => {
        const scripted = new ScriptedController({ 1: act(pray(PrayerType.ProtectMagic)) }, log, name);
        return {
          observe: (tick: PartnerTick) => scripted.observe(tick),
          decide: () => {
            if (engine) waiting.push(actorOf(engine, ONE).pendingInputOps.length);
            return scripted.decide();
          },
        };
      };
      const run = fight({
        partners: [
          partner(1, { createController: () => controller('one') }),
          partner(2, { createController: () => controller('two') }),
        ],
      });
      engine = run.engine;
      run.to(2);
      expect(log).toEqual([
        'one sees 0',
        'two sees 0',
        'one decides for 1',
        'two decides for 1',
        'one sees 1',
        'two sees 1',
        'one decides for 2',
        'two decides for 2',
        'one sees 2',
        'two sees 2',
      ]);
      expect(waiting).toEqual([0, 0, 0, 0]);
    });

    it('has them decide ahead of a tick one at a time, once each, and applies it only as the tick comes', () => {
      const log: string[] = [];
      const inputs: Inputs = { 2: act(pray(PrayerType.ProtectMagic)) };
      const { engine, to } = fight({
        partners: ['one', 'two'].map((name, index) =>
          partner(index + 1, { createController: () => new ScriptedController(inputs, log, name) }),
        ),
      });
      // Nobody has been shown the opening tick yet.
      engine.decideAhead();
      expect(log).toEqual([]);
      to(1);
      log.length = 0;
      engine.decideAhead();
      expect(log).toEqual(['one decides for 2']);
      expect(actorOf(engine, ONE).pendingInputOps).toEqual([]);
      // The tick asks only whoever is left.
      to(2);
      expect(log).toEqual(['one decides for 2', 'two decides for 2', 'one sees 2', 'two sees 2']);
      expect([ONE, TWO].map((id) => partnerOf(engine, id).activePrayer)).toEqual([
        PrayerType.ProtectMagic,
        PrayerType.ProtectMagic,
      ]);
      log.length = 0;
      for (let frame = 0; frame < 5; frame++) engine.decideAhead();
      expect(log).toEqual(['one decides for 3', 'two decides for 3']);
    });

    /** A fight with everything in it, as one line per tick. */
    function transcript(between: (engine: SimulationEngine) => void = () => {}, setUp = between): string[] {
      const controllers: ScriptedController[] = [];
      const inputs: Inputs = {
        1: act(attack('boss')),
        4: [{ kind: 'walk', to: [36, 22] }],
        6: act(pray(PrayerType.ProtectMagic), attack('boss')),
      };
      const { engine } = fight({
        script: {
          npcs: [boss(), scriptedNpc({ id: 'add', role: 'minion', position: [38, 26] })],
          ticks: Object.fromEntries(
            [3, 6, 9, 12].map((tick) => [
              tick,
              {
                npcAttacks: () => [USER, ONE, TWO].map((id) => cast(id, { rolledDamage: [0, 9], impactDelayTicks: 1 })),
              },
            ]),
          ),
        },
        partners: [1, 2].map((slot) =>
          partner(slot, {
            createController: () => {
              const controller = new ScriptedController(inputs);
              controllers.push(controller);
              return controller;
            },
          }),
        ),
      });
      setUp(engine);
      engine.applyAction(attack('boss'));
      const lines: string[] = [];
      for (let tick = 0; tick < 20; tick++) {
        engine.advanceTick(engine.playerPosition);
        lines.push(canonical({ state: engine.getState(), events: engine.getLastTickEvents() }));
        between(engine);
      }
      return [...lines, canonical(controllers.map(({ seen }) => seen))];
    }

    it('decides the same however often the state is read and whoever drops the events', () => {
      const plain = transcript();
      expect(
        transcript((engine) => {
          engine.getState();
          engine.getState();
          engine.discardLastTickEvents();
        }),
      ).toEqual(plain);
    });

    it.each([1, 2])('plays the same with %i of two partners deciding ahead', (ahead) => {
      const early = transcript((engine) => {
        for (let frame = 0; frame < ahead; frame++) engine.decideAhead();
      });
      expect(early).toEqual(transcript());
    });

    it('plays the same whatever order the world holds its characters in', () => {
      const reordered = transcript(
        () => {},
        (engine) => {
          const world = worldOf(engine);
          world.actors = new Map([...world.actors].reverse());
        },
      );
      const plain = transcript();
      expect(reordered.findIndex((line, index) => line !== plain[index])).toBe(-1);
    });
  });

  describe('beside the user', () => {
    it('runs every encounter hook once a tick, as in a solo fight', () => {
      const script: EncounterScript = { npcs: [boss(), scriptedNpc({ id: 'add', position: [38, 26] })] };
      const calls = (partners: readonly PartnerSetup[]) => {
        const run = fight({ script, partners });
        run.to(5);
        return run.encounter.calls;
      };
      expect(calls([partner(1), partner(2)])).toEqual(calls([]));
    });

    it('leaves the user’s rolls alone, however much a partner rolls', () => {
      const hitsOn = (partners: readonly PartnerSetup[]) => {
        const { engine, to } = fight({
          script: {
            npcs: [boss(), scriptedNpc({ id: 'add', position: [37, 26], size: 2 })],
            ticks: {
              4: {
                npcAttacks: () => [
                  ...(partners.length === 0 ? [] : [cast(ONE, { rolledDamage: [0, 30] })]),
                  cast(USER, { rolledDamage: [0, 30] }),
                ],
              },
              5: {
                hazards: () => [
                  ...(partners.length === 0 ? [] : [hazard(ONE, { baseDamage: [0, 9], accuracy: 0.5 })]),
                  hazard(USER, { baseDamage: [0, 9], accuracy: 0.5 }),
                ],
              },
            },
          },
          user: { equipment: { weapon: DRAGON_CLAWS }, actions: { 1: [attack('boss')] } },
          partners,
        });
        to(30);
        const mine = engine
          .getDamageHistory()
          .filter(({ sourceId, targetId }) => sourceId === undefined && targetId !== ONE);
        const theirs = engine.getDamageHistory().filter(({ sourceId }) => sourceId === ONE);
        return { mine, theirs };
      };
      const alone = hitsOn([]);
      const together = hitsOn([
        partner(1, { start: [37, 25], equipment: { weapon: DRAGON_CLAWS }, inputs: { 1: act(attack('add')) } }),
      ]);
      expect(alone.mine.length).toBeGreaterThan(5);
      expect(together.theirs.length).toBeGreaterThan(5);
      expect(together.mine).toEqual(alone.mine);
    });

    it('keeps the user’s thrall on the user’s target', () => {
      const { engine, to } = fight({
        script: { npcs: [boss(), scriptedNpc({ id: 'add', position: [37, 26], size: 2 })] },
        partners: [partner(1, { start: [37, 25], inputs: { 1: act(attack('add')) } })],
      });
      const followed: string[] = [];
      const thralls = engine['thrallSystem'];
      const original = thralls.onPlayerAttackStarted.bind(thralls);
      thralls.onPlayerAttackStarted = (targetId, tick) => {
        followed.push(targetId);
        original(targetId, tick);
      };
      engine.applyAction(attack('boss'));
      to(4);
      expect(new Set(followed)).toEqual(new Set(['boss']));
    });
  });
});
