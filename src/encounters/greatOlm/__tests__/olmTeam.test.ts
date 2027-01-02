import { beforeEach, describe, expect, it } from 'vitest';
import type { ActorId } from '../../../core/actors/types';
import { clearResolvedArenaConfigs, isWalkableTile } from '../../../core/constants';
import type { CoreGameEvent, GameEvent } from '../../../core/events/types';
import type { PlayerInput } from '../../../core/playerInput';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { VIAL_OF_WATER_ITEM_ID } from '../../../data/itemIds';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { olmScaledHp } from '../../../npcs/olm/scaling';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import type { GreatOlmEncounterCommand } from '../commands';
import {
  OLM_BARRIER_KEY,
  OLM_CLAW_SPECIAL,
  OLM_ENTRANCE_Y,
  OLM_FIRE_DOUSED_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_PORTAL_WARP_EVENT,
  type OlmClawSpecial,
  type OlmPhase,
} from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { choosePrayerSpheres, type ElementalAttackId } from '../headAttacks';
import { olmPartnerStart } from '../players';
import {
  createOlmTestObjTypeLoader,
  graphicsOf,
  headLaunchesOf,
  LANCE_GEAR,
  olmState,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

/** The fight with simulated partners. What one player meets is pinned by the solo suites. */

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const USER = 'player';
const ONE = 'partner:1';
const TWO = 'partner:2';
const THREE = 'partner:3';
const SANGUINESTI_STAFF = 22323;

type Inputs = Readonly<Record<number, readonly PlayerInput[]>>;
const walk = (x: number, y: number): PlayerInput => ({ kind: 'walk', to: [x, y] });

function partner(
  slot: number,
  startPosition: Coordinate,
  inputs: Inputs = {},
  items: readonly number[] = [],
  weapon?: number,
) {
  const inventory = createEmptyInventory();
  for (const [index, id] of items.entries()) inventory[index] = { id };
  return {
    slot,
    roleId: 'scripted',
    label: `Partner ${slot}`,
    params: {},
    options: {},
    loadout: { equipment: weapon === undefined ? {} : { weapon }, inventory, supplies: createEmptyCombatSupplies() },
    stats: createDefaultStats(),
    startTile: () => startPosition,
    createController: () => {
      let last = 0;
      return {
        observe: (tick) => {
          last = tick.state.currentTick;
        },
        decide: () => inputs[last + 1] ?? [],
      };
    },
  } satisfies PartnerSetup;
}

interface TeamOptions {
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly seed?: number;
  /** A P1 that opens risen unless false. */
  readonly risen?: boolean;
  readonly user?: Coordinate;
}

/** The user on `user` beside `partners`: nobody attacks, and the head and its specials act only where a test says. */
function team(partners: readonly PartnerSetup[], options: TeamOptions = {}) {
  const { user = [33, 44], seed = 7, risen = true } = options;
  const encounter = risen ? new RisenOlmEncounter(seed) : new GreatOlmEncounter(seed);
  const engine = new SimulationEngine({
    encounter,
    startPos: user,
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: {
      infiniteHealth: true,
      olmAttacks: false,
      olmSpecials: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...options.mechanics,
    },
    combatSeed: seed,
    partners,
  });
  for (const { slot } of partners) setHp(engine, `partner:${slot}`, 5000, 5000);
  const events: GameEvent[] = [];
  const to = (tick: number, userWalk?: Coordinate): void => {
    while (engine.currentTick < tick) {
      engine.advanceTick([...(userWalk ?? tileOf(engine, USER))]);
      events.push(...engine.getLastTickEvents());
    }
  };
  return { engine, encounter, events, to };
}

const worldOf = (engine: SimulationEngine): WorldState => engine['worldState'];
function actorOf(engine: SimulationEngine, id: ActorId) {
  const actor = worldOf(engine).getPlayerById(id);
  if (actor === null) throw new Error(`Expected '${id}'`);
  return actor;
}
const tileOf = (engine: SimulationEngine, id: ActorId) => actorOf(engine, id).position;
const hpOf = (engine: SimulationEngine, id: ActorId) => actorOf(engine, id).vitals.hp;
function setHp(engine: SimulationEngine, id: ActorId, hp: number, maxHp = 99): void {
  const actor = actorOf(engine, id);
  actor.vitals = { hp, maxHp };
  actor.stats = { ...actor.stats, hitpoints: { current: hp, max: maxHp } };
}
function put(engine: SimulationEngine, id: ActorId, tile: Coordinate): void {
  const actor = actorOf(engine, id);
  actor.position = [...tile];
  actor.previousPosition = actor.position;
}
const pray = (engine: SimulationEngine, id: ActorId, prayer: PrayerType) => {
  actorOf(engine, id).activePrayer = prayer;
};
const trigger = (engine: SimulationEngine, type: GreatOlmEncounterCommand['type']) =>
  engine.queueEncounterCommand({ encounter: 'great_olm', type } as GreatOlmEncounterCommand);
/** Damage of one kind so far: when, on whom. */
const hits = (engine: SimulationEngine, source: string) =>
  engine
    .getDamageHistory()
    .filter((entry) => entry.source === source)
    .map(({ tick, targetId, baseDamage }) => ({ tick, targetId, baseDamage }));
const victims = (engine: SimulationEngine, source: string) => hits(engine, source).map(({ targetId }) => targetId);
/** The user's chat, less the line every fight opens with. */
const messages = (events: readonly GameEvent[]) =>
  events.filter((event): event is Extract<CoreGameEvent, { type: 'game_message' }> => event.type === 'game_message');
const chat = (events: readonly GameEvent[]) =>
  messages(events)
    .map(({ segments }) => segments.map(({ text }) => text).join(''))
    .filter((line) => !line.startsWith('The Great Olm rises'));
const named = (events: readonly GameEvent[], type: string) => events.filter((event) => event.type === type);
/** Kills `id` on the next tick, as a hazard would. */
function killNextTick(engine: SimulationEngine, encounter: GreatOlmEncounter, id: ActorId): void {
  setHp(engine, id, 1);
  encounter['pendingHazardDamage'].push({
    targetId: id,
    tick: engine.currentTick + 1,
    damage: 99,
    source: 'OlmDeepBurn',
  });
}
/** Has the head make `attack` at whoever is in view on the next tick. */
function headAttack(encounter: GreatOlmEncounter, attack: ElementalAttackId | 'auto'): void {
  encounter['performHeadAttack'] = function (this: GreatOlmEncounter, head, inView, ctx, _mechanics, visuals) {
    const [target] = this['pickPlayers'](inView, 1);
    if (attack === 'auto') this['fireStandardAutoAttack'](head, inView, ctx, visuals, 'range');
    else this['fireElementalAttack'](attack, target, ctx, visuals);
  };
  encounter['headActionTimer'] = 1;
  encounter['cycleStep'] = 0;
}
function castSpecial(encounter: GreatOlmEncounter, special: OlmClawSpecial): void {
  encounter['headActionTimer'] = 1;
  encounter['cycleStep'] = 3;
  const rotation: readonly OlmClawSpecial[] = [
    OLM_CLAW_SPECIAL.CRYSTAL_BURST,
    OLM_CLAW_SPECIAL.LIGHTNING,
    OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
  ];
  encounter['specialIndex'] = rotation.indexOf(special);
}
const ATTACKING = { olmAttacks: true } as const;

describe('Great Olm with partners', () => {
  it('takes up to three', () => {
    const at: Coordinate = [33, 44];
    const start = (count: number) => team([1, 2, 3, 4].slice(0, count).map((slot) => partner(slot, at)));
    expect(() => start(3)).not.toThrow();
    expect(() => start(4)).toThrow('at most 3');
  });

  describe('size', () => {
    const hpOfPart = (engine: SimulationEngine, id: string) => worldOf(engine).getNpc(id)?.vitals;

    it('grows by half its solo HP a player, and stays when one dies', () => {
      for (const [partners, hand, head] of [
        [0, 600, 800],
        [1, 900, 1200],
        [2, 1200, 1600],
        [3, 1500, 2000],
      ]) {
        const { engine } = team([1, 2, 3].slice(0, partners).map((slot) => partner(slot, [33, 44])));
        for (const id of [OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID]) {
          expect(hpOfPart(engine, id)).toEqual({ hp: hand, maxHp: hand });
        }
        expect(hpOfPart(engine, OLM_HEAD_ACTOR_ID)).toEqual({ hp: head, maxHp: head });
      }
      const { engine, encounter, to } = team([partner(1, [33, 44])]);
      killNextTick(engine, encounter, ONE);
      to(3);
      engine.applyBossHpPreset(800, '2');
      expect(hpOfPart(engine, OLM_LEFT_CLAW_ACTOR_ID)?.maxHp).toBe(900);
    });

    it('hits, aims and defends harder with more players, and as ever alone', () => {
      const levels = (partners: number, id: string) => {
        const { engine } = team([1, 2, 3].slice(0, partners).map((slot) => partner(slot, [33, 44])));
        const { attack, ranged, magic, defence } = worldOf(engine).getNpc(id)?.formulaStats?.levels ?? {};
        return [attack, ranged, magic, defence];
      };
      expect(levels(0, OLM_HEAD_ACTOR_ID)).toEqual([250, 250, 250, 150]);
      expect(levels(1, OLM_HEAD_ACTOR_ID)).toEqual([270, 270, 270, 151]);
      expect(levels(3, OLM_HEAD_ACTOR_ID)).toEqual([275, 275, 275, 154]);
      // The claws' Magic only defends, so it follows Defence, the right one's at half the left's.
      expect([0, 1, 2, 3].map((partners) => levels(partners, OLM_LEFT_CLAW_ACTOR_ID)[2])).toEqual([175, 176, 178, 180]);
      expect([0, 1, 2, 3].map((partners) => levels(partners, OLM_RIGHT_CLAW_ACTOR_ID)[2])).toEqual([87, 88, 89, 90]);
      expect(levels(3, OLM_RIGHT_CLAW_ACTOR_ID)).toEqual([275, 275, 90, 180]);
      const maxHits = (partners: number) => {
        const { encounter } = team([1, 2, 3].slice(0, partners).map((slot) => partner(slot, [33, 44])));
        return ([1, 'clenched', 3, 'head'] as const).map((stage) => {
          encounter['phase'] = stage === 'clenched' ? 1 : stage;
          encounter['leftClawState'] = stage === 'clenched' ? 'clenched' : 'active';
          return encounter['autoMaxHit'](1);
        });
      };
      expect(maxHits(0)).toEqual([26, 27, 28, 29]);
      for (const partners of [1, 2, 3]) expect(maxHits(partners)).toEqual([28, 29, 30, 31]);
    });

    it('takes the practice chips’ solo HP at its own size', () => {
      const { engine, to } = team([partner(1, [33, 44]), partner(2, [33, 44]), partner(3, [33, 44])]);
      to(2);
      engine.applyBossHpPreset(800, '2');
      expect(hpOfPart(engine, OLM_HEAD_ACTOR_ID)).toEqual({ hp: 2000, maxHp: 2000 });
      engine.applyBossHpPreset(400, 'head');
      expect(hpOfPart(engine, OLM_HEAD_ACTOR_ID)).toEqual({ hp: 1000, maxHp: 2000 });
      expect(engine.setBossHp(1700)).toBe(1700);
    });

    it('clenches after a twentieth of the hand’s HP, whoever dealt it', () => {
      for (const [damage, clenched] of [
        [59, 'active'],
        [60, 'clenched'],
      ] as const) {
        const { encounter, engine, to } = team([partner(1, [33, 44]), partner(2, [33, 44])]);
        for (const [sourceId, effectiveDamage] of [
          [USER, 20],
          [ONE, damage - 20],
        ] as const) {
          encounter.onPlayerAttackResolved(
            {
              tick: 0,
              sourceId,
              targetId: OLM_LEFT_CLAW_ACTOR_ID,
              attackType: 'melee',
              baseDamage: effectiveDamage,
              effectiveDamage,
              hpBefore: 1200,
              hpAfter: 1100,
            },
            {} as never,
          );
        }
        encounter['headActionTimer'] = 1;
        encounter['cycleStep'] = 1;
        to(1);
        expect(olmState(engine).leftClaw.state).toBe(clenched);
      }
    });
  });

  describe('head', () => {
    it('shoots one projectile of one style at everyone in view, each on their own prayer', () => {
      const { engine, encounter, events, to } = team(
        [partner(1, [33, 42]), partner(2, [33, 41]), partner(3, [33, 51])],
        { mechanics: ATTACKING },
      );
      headAttack(encounter, 'auto');
      pray(engine, ONE, PrayerType.ProtectRange);
      to(1);
      const shots = headLaunchesOf(events);
      expect(shots.map(({ spotAnimId }) => spotAnimId)).toEqual(Array(3).fill(OLM_SPOTANIMS.rangeAuto));
      expect(shots.map(({ target }) => target.kind === 'actor' && target.actorId)).toEqual([USER, ONE, TWO]);
      to(8);
      const landed = engine.getDamageHistory().filter(({ source }) => source === 'GreatOlm');
      expect(landed.map(({ targetId, prayedCorrectly }) => [targetId, prayedCorrectly]).sort()).toEqual([
        [ONE, true],
        [TWO, false],
        [USER, false],
      ]);
    });

    it('turns to most of them, and only a tie looks at the hands', () => {
      const { engine, encounter, to } = team([partner(1, [33, 37]), partner(2, [33, 36])], {
        user: [33, 51],
        mechanics: ATTACKING,
      });
      encounter['headActionTimer'] = 1;
      encounter['cycleStep'] = 1;
      encounter['handDamage'] = { left: 90, right: 0 };
      to(1);
      expect(olmState(engine).headDirection).toBe('RIGHT');
    });

    it('casts no hand special with nobody in view', () => {
      const cast = (user: Coordinate) => {
        const { engine, encounter, to } = team([partner(1, user)], { user, mechanics: ATTACKING });
        castSpecial(encounter, OLM_CLAW_SPECIAL.CRYSTAL_BURST);
        to(1);
        return olmState(engine).crystalBursts.length;
      };
      expect(cast([33, 44])).toBe(1);
      expect(cast([33, 51])).toBe(0);
    });

    it('still counts and shoots at a dead partner through 8 ticks after the lethal hit', () => {
      for (const [beatAfterDeath, counted] of [
        [8, true],
        [9, false],
      ] as const) {
        const { engine, encounter, events, to } = team([partner(1, [33, 45])], {
          user: [33, 44],
          mechanics: ATTACKING,
        });
        encounter['headActionTimer'] = 99;
        killNextTick(engine, encounter, ONE);
        to(1);
        expect(engine.getState().partners?.[0]).toMatchObject({ alive: false, diedTick: 1 });
        to(beatAfterDeath);
        events.length = 0;
        headAttack(encounter, 'auto');
        to(beatAfterDeath + 1);
        const targets = headLaunchesOf(events).map(({ target }) => target.kind === 'actor' && target.actorId);
        expect(targets).toEqual(counted ? [USER, ONE] : [USER]);
        encounter['headActionTimer'] = 99;
        to(beatAfterDeath + 12);
        expect(victims(engine, 'GreatOlm')).toEqual([USER]);
      }
    });
  });

  describe('Prayer Spheres', () => {
    it('are one or two, of different styles, and always solo’s own alone', () => {
      const never = () => {
        throw new Error('a roll was drawn');
      };
      expect(choosePrayerSpheres('melee', 1, never)).toEqual(['melee']);
      const rolls =
        (...values: number[]) =>
        () =>
          values.shift() ?? 0;
      expect(choosePrayerSpheres('melee', 2, rolls(0.19))).toEqual(['melee']);
      expect(choosePrayerSpheres('melee', 4, rolls(0.2, 0))).toEqual(['melee', 'magic']);
      expect(choosePrayerSpheres('melee', 4, rolls(0.99, 0.99))).toEqual(['melee', 'range']);
    });

    it('sap, warn and hit the one each flies at, the second 4 ticks after the cast', () => {
      const { engine, encounter, events, to } = team([partner(1, [33, 42])]);
      actorOf(engine, ONE).prayerState = { ...actorOf(engine, ONE).prayerState, points: 41 };
      const userPrayer = actorOf(engine, USER).prayerState.points;
      pray(engine, ONE, PrayerType.ProtectMelee);
      setHp(engine, ONE, 80);
      const step = encounter['stepPendingSpheres'];
      encounter['stepPendingSpheres'] = function (this: GreatOlmEncounter, ctx, players, visuals) {
        if (ctx.tick === 1) {
          this['firePrayerSphere'](players[0], 'magic', 6, ctx, visuals);
          this['firePrayerSphere'](players[1], 'range', 4, ctx, visuals);
        }
        step.call(this, ctx, players, visuals);
      };
      to(1);
      expect(actorOf(engine, ONE).activePrayer).toBeNull();
      expect(actorOf(engine, ONE).prayerState.points).toBe(21);
      expect(actorOf(engine, USER).prayerState.points).toBe(userPrayer);
      expect(chat(events)).toEqual(['The Great Olm fires a sphere of magical power your way.']);
      pray(engine, USER, PrayerType.ProtectMagic);
      to(12);
      expect(hits(engine, 'OlmPrayerSphere')).toEqual([{ tick: 6, targetId: ONE, baseDamage: 40 }]);
    });
  });

  describe('elemental attacks', () => {
    /** The seeds' picks, whoever the attack is seen on. */
    const picked = (
      attack: ElementalAttackId,
      seen: (engine: SimulationEngine, events: readonly GameEvent[]) => ActorId[],
    ) => {
      const targets = new Set<ActorId>();
      for (let seed = 1; seed <= 12; seed++) {
        const { engine, encounter, events, to } = team([partner(1, [33, 42]), partner(2, [33, 51])], {
          seed,
          mechanics: ATTACKING,
        });
        headAttack(encounter, attack);
        to(1);
        const found = seen(engine, events);
        expect(found).toHaveLength(1);
        targets.add(found[0]);
      }
      return [...targets].sort();
    };
    const shotAt = (_: SimulationEngine, events: readonly GameEvent[]) =>
      headLaunchesOf(events).flatMap(({ target }) => (target.kind === 'actor' ? [target.actorId] : []));

    it('go at one random player in view', () => {
      expect(picked('acidDrip', shotAt)).toEqual([ONE, USER]);
      expect(picked('deepBurn', shotAt)).toEqual([ONE, USER]);
      expect(
        picked('targetedCrystals', (_, events) =>
          graphicsOf(events, OLM_SPOTANIMS.targetedCrystalAura).flatMap(({ target }) =>
            target.kind === 'attached' ? [target.actorId] : [],
          ),
        ),
      ).toEqual([ONE, USER]);
      expect(
        picked('flameWall', (engine) =>
          (olmState(engine).flameWalls ?? []).map(({ corridorY }) => (corridorY === 44 ? USER : ONE)),
        ),
      ).toEqual([ONE, USER]);
    });

    it('drip acid under whoever has it, which burns anyone who stands in it', () => {
      const { engine, encounter, events, to } = team([
        partner(1, [30, 40], { 2: [walk(30, 42)] }),
        partner(2, [35, 48]),
      ]);
      encounter['startAcidDrip'](ONE, 0);
      to(1);
      expect(olmState(engine).acidPools).toMatchObject([{ x: 30, y: 40 }]);
      expect(olmState(engine)).toMatchObject({
        acidDripTicks: 0,
        partners: [
          { id: ONE, acidDripTicks: 19 },
          { id: TWO, acidDripTicks: 0 },
        ],
      });
      put(engine, TWO, [30, 40]);
      to(4);
      expect(olmState(engine).acidPools?.map(({ x, y }) => [x, y])).toEqual(
        expect.arrayContaining([
          [30, 40],
          [30, 41],
          [30, 42],
        ]),
      );
      expect(new Set(victims(engine, 'OlmAcidPool'))).toContain(TWO);
      expect(victims(engine, 'OlmAcidPool')).not.toContain(USER);
      expect(chat(events)).toEqual([]);
    });

    it('drop the targeted crystals on their target’s own tiles, and hurt whoever is there', () => {
      const { engine, encounter, events, to } = team([partner(1, [30, 40]), partner(2, [30, 40])], {
        mechanics: ATTACKING,
      });
      encounter['headActionTimer'] = 99;
      encounter['playerState'](ONE).targetedCrystals = { remaining: 1, nextTick: 2 };
      to(6);
      expect(victims(engine, 'OlmTargetedCrystal')).toEqual([ONE, TWO]);
      expect(chat(events)).toEqual([]);
      expect(encounter['playerState'](ONE).targetedCrystals).toBeNull();
    });

    it('detonate a bomb on everyone in range, by their own distance', () => {
      const { engine, encounter, to } = team([partner(1, [35, 44]), partner(2, [33, 40])]);
      encounter['crystalBombs'].push({ x: 33, y: 44, landTick: 1, explodeTick: 2 });
      to(2);
      expect(hits(engine, 'OlmCrystalBomb')).toEqual([
        { tick: 2, targetId: USER, baseDamage: 60 },
        { tick: 2, targetId: ONE, baseDamage: 30 },
      ]);
    });
  });

  describe('Flame Wall', () => {
    it('leaps, blocks and scorches each player by their own tile', () => {
      const { engine, events, to } = team([partner(1, [33, 45]), partner(2, [30, 44], { 6: [walk(30, 48)] })]);
      trigger(engine, 'trigger-flame-wall');
      to(3);
      expect(hits(engine, 'OlmFlameWall')).toMatchObject([{ tick: 3, targetId: ONE }]);
      expect(tileOf(engine, ONE)).toEqual([33, 46]);
      expect(named(events, 'player_forced_move')).toMatchObject([{ actorId: ONE }]);
      to(11);
      expect(tileOf(engine, TWO)[1]).toBe(44);
      to(12);
      expect(victims(engine, 'OlmFlameWall')).toEqual([ONE, USER, TWO]);
      expect(chat(events)).toEqual(['You are scorched by the imbued flames.']);
    });

    it('is doused by a partner with their own water, their doing and not the user’s', () => {
      const { engine, encounter, events, to } = team([partner(1, [34, 44], {}, [VIAL_OF_WATER_ITEM_ID])]);
      trigger(engine, 'trigger-flame-wall');
      to(6);
      const fire = worldOf(engine)
        .getNpcs()
        .find(({ position: [x, y] }) => x === 34 && y === 45);
      expect(fire).toBeDefined();
      actorOf(engine, ONE).pendingNpcInteraction = fire?.id;
      events.length = 0;
      to(7);
      expect(named(events, OLM_FIRE_DOUSED_EVENT)).toMatchObject([{ position: [34, 45], actorId: ONE }]);
      expect(named(events, 'spell_self_cast')).toMatchObject([{ actorId: ONE }]);
      expect(actorOf(engine, ONE).inventory[0]?.id).not.toBe(VIAL_OF_WATER_ITEM_ID);
      expect(chat(events)).toEqual([]);
      to(9);
      expect(encounter['blockedFireTiles'].has('34,45')).toBe(false);
    });
  });

  describe('Deep Burn', () => {
    const burning = (partners: readonly PartnerSetup[], user: Coordinate = [36, 50]) => {
      const run = team(partners, { user });
      run.encounter['playerState'](ONE).deepBurnLandTick = 2;
      return run;
    };
    const ticksHit = (engine: SimulationEngine, id: ActorId) =>
      hits(engine, 'OlmDeepBurn').flatMap(({ tick, targetId }) => (targetId === id ? [tick] : []));

    it('pulses on its own target alone, with nothing in the user’s chat', () => {
      const { engine, events, to } = burning([partner(1, [30, 40]), partner(2, [32, 40])]);
      const attack = actorOf(engine, ONE).stats.attack.current;
      to(60);
      expect(ticksHit(engine, ONE)).toEqual([3, 11, 19, 27, 35, 43]);
      expect(ticksHit(engine, TWO)).toEqual([]);
      expect(ticksHit(engine, USER)).toEqual([]);
      expect(actorOf(engine, ONE).stats.attack.current).toBeLessThan(attack);
      expect(actorOf(engine, TWO).stats.attack.current).toBe(attack);
      expect(chat(events)).toEqual([]);
    });

    it('passes to whoever is beside, who burns five times and does not pass it back', () => {
      const { engine, events, to } = burning([partner(1, [30, 40])], [31, 41]);
      to(41);
      // Apart for the last pulse of both, which could pass it on again.
      put(engine, USER, [36, 50]);
      to(90);
      expect(ticksHit(engine, ONE)).toEqual([3, 11, 19, 27, 35, 43]);
      expect(ticksHit(engine, USER)).toEqual([11, 19, 27, 35, 43]);
      expect(
        named(events, 'overhead_text')
          .filter(({ tick }) => tick === 2)
          .map((event) => 'overheadText' in event && event.overheadText),
      ).toEqual(['Burn with me!', 'I will burn with you.']);
      expect(chat(events)).toEqual([
        'I will burn with you.',
        ...Array(4).fill('Burn with me!'),
        'You feel the deep burning inside dissipate.',
        'Burn with me!',
      ]);
    });

    it('passes on the last pulse too', () => {
      const { engine, to } = burning([partner(1, [30, 40])]);
      to(41);
      put(engine, USER, [31, 40]);
      to(90);
      expect(ticksHit(engine, USER)).toEqual([51, 59, 67, 75, 83]);
    });

    it('is caught again by one whose last pulse was a turn earlier on that tick, not by one still to have it', () => {
      // The user's turn comes before a partner's.
      for (const [ending, going, again] of [
        [USER, ONE, true],
        [ONE, USER, false],
      ] as const) {
        const { engine, encounter, events, to } = team([partner(1, [30, 40])], { user: [36, 50] });
        encounter['playerState'](ending).deepBurnLandTick = 2;
        encounter['playerState'](going).deepBurnLandTick = 10;
        to(41);
        put(engine, USER, [31, 41]);
        to(42);
        put(engine, USER, [36, 50]);
        const said = named(events, 'overhead_text').flatMap((event) =>
          event.tick === 42 && 'overheadText' in event && 'anchor' in event ? [[event.anchor, event.overheadText]] : [],
        );
        const by = (actorId: ActorId) => ({ kind: 'actor', actorId });
        expect(said).toHaveLength(2);
        expect(said).toContainEqual([by(going), 'Burn with me!']);
        expect(said).toContainEqual([by(ending), again ? 'I will burn with you.' : 'Burn with me!']);
        to(100);
        expect(ticksHit(engine, ending)).toEqual([3, 11, 19, 27, 35, 43, ...(again ? [51, 59, 67, 75, 83] : [])]);
        expect(ticksHit(engine, going)).toEqual([11, 19, 27, 35, 43, 51]);
      }
    });

    it('starts over at six pulses on a burning player it is cast at again', () => {
      const { engine, encounter, to } = burning([partner(1, [30, 40])]);
      to(12);
      encounter['playerState'](ONE).deepBurnLandTick = 14;
      to(80);
      expect(ticksHit(engine, ONE)).toEqual([3, 11, 15, 23, 31, 39, 47, 55]);
    });

    it('ends with the one it is on', () => {
      const { engine, encounter, events, to } = burning([partner(1, [30, 40])]);
      to(5);
      killNextTick(engine, encounter, ONE);
      to(6);
      events.length = 0;
      to(50);
      expect(graphicsOf(events, OLM_SPOTANIMS.burnSpot)).toEqual([]);
    });
  });

  describe('hand specials', () => {
    it('raise one crystal under everyone in the room, in view or not, and one on a shared tile', () => {
      const { engine, encounter, events, to } = team(
        [partner(1, [33, 44]), partner(2, [33, 51]), partner(3, [32, 28])],
        { mechanics: ATTACKING },
      );
      castSpecial(encounter, OLM_CLAW_SPECIAL.CRYSTAL_BURST);
      to(1);
      expect(olmState(engine).crystalBursts.map(({ x, y }) => [x, y])).toEqual([
        [33, 44],
        [33, 51],
      ]);
      encounter['headActionTimer'] = 99;
      to(5);
      expect(victims(engine, 'OlmCrystalBurst')).toEqual([USER, ONE, TWO]);
      for (const id of [USER, ONE]) expect(tileOf(engine, id)).not.toEqual([33, 44]);
      expect(tileOf(engine, THREE)).toEqual([32, 28]);
      expect(chat(events)).toEqual(['The crystal beneath your feet grows rapidly and shunts you to the side.']);
    });

    it('bind and hurt everyone a bolt crosses, with solo’s number of bolts', () => {
      const { engine, encounter, events, to } = team([
        partner(1, [30, 40], { 3: [walk(33, 40)] }),
        partner(2, [30, 40]),
      ]);
      encounter['spawnLightningWave'](0, { animations: [], projectiles: [], graphics: [] });
      expect(encounter['lightningBolts']).toHaveLength(4);
      encounter['lightningBolts'] = [{ id: 'bolt', x: 30, y: 39, dy: 1, spawnTick: 0 }];
      pray(engine, TWO, PrayerType.ProtectMagic);
      to(1);
      expect(victims(engine, 'OlmLightning')).toEqual([ONE, TWO]);
      expect(actorOf(engine, TWO).activePrayer).toBeNull();
      to(4);
      expect(tileOf(engine, ONE)).toEqual([30, 40]);
      expect(chat(events)).toEqual([]);
    });
  });

  // `sub-820`: four normal head attacks set Vengeance off, "Taste vengeance!" on the tick of the hit; it stayed
  // up through crystal bombs, a falling crystal, a crystal burst, a prayer sphere and a player swap.
  describe('Vengeance', () => {
    const raise = (engine: SimulationEngine) => {
      const user = actorOf(engine, USER);
      user.combatTimers = { ...user.combatTimers, vengeanceActive: true };
      return () => user.combatTimers.vengeanceActive;
    };
    const shouts = (events: readonly GameEvent[]) =>
      events.filter((event) => event.type === 'overhead_text' && event.overheadText === 'Taste vengeance!');

    it('is set off by a head attack, with the shout on the tick of the hit', () => {
      const { engine, encounter, events, to } = team([], { mechanics: ATTACKING, seed: 1 });
      const up = raise(engine);
      headAttack(encounter, 'auto');
      to(1);
      encounter['headActionTimer'] = 99;
      const landed = () => engine.getDamageHistory().find((hit) => hit.targetId === USER && hit.effectiveDamage > 0);
      for (let tick = 2; tick <= 12 && !landed(); tick++) {
        expect(up()).toBe(true);
        expect(shouts(events)).toEqual([]);
        to(tick);
      }
      expect(landed()).toMatchObject({ tick: engine.currentTick });
      expect(up()).toBe(false);
      expect(shouts(events)).toHaveLength(1);
      expect(worldOf(engine).pendingHits).toContainEqual(
        expect.objectContaining({ sourceId: USER, targetId: OLM_HEAD_ACTOR_ID, recoil: true }),
      );
    });

    it.each<[string, string, (run: ReturnType<typeof team>) => void]>([
      [
        'a crystal bomb',
        'OlmCrystalBomb',
        ({ encounter }) => encounter['crystalBombs'].push({ x: 33, y: 44, landTick: 1, explodeTick: 2 }),
      ],
      [
        'a falling crystal',
        'OlmTargetedCrystal',
        ({ encounter }) => {
          encounter['playerState'](USER).targetedCrystals = { remaining: 1, nextTick: 2 };
        },
      ],
      ['a crystal burst', 'OlmCrystalBurst', ({ encounter }) => castSpecial(encounter, OLM_CLAW_SPECIAL.CRYSTAL_BURST)],
      ['a player swap', 'OlmPortal', ({ encounter }) => castSpecial(encounter, OLM_CLAW_SPECIAL.TELEPORT_PORTALS)],
      [
        'a prayer sphere',
        'OlmPrayerSphere',
        ({ encounter }) => {
          const step = encounter['stepPendingSpheres'];
          encounter['stepPendingSpheres'] = function (this: GreatOlmEncounter, ctx, players, visuals) {
            if (ctx.tick === 1) this['firePrayerSphere'](players[0], 'magic', 4, ctx, visuals);
            step.call(this, ctx, players, visuals);
          };
        },
      ],
    ])('stays up through %s', (_name, source, cause) => {
      const run = team([partner(1, [30, 37])], { mechanics: ATTACKING });
      const { engine, encounter, events, to } = run;
      const up = raise(engine);
      encounter['headActionTimer'] = 99;
      cause(run);
      to(1);
      encounter['headActionTimer'] = 99;
      for (let tick = 2; tick <= 20 && !victims(engine, source).includes(USER); tick++) to(tick);
      expect(victims(engine, source)).toContain(USER);
      expect(up()).toBe(true);
      expect(shouts(events)).toEqual([]);
    });
  });

  describe('Teleport Portals', () => {
    const cast = (partners: readonly PartnerSetup[], options: TeamOptions = {}) => {
      const run = team(partners, { ...options, mechanics: { ...ATTACKING, ...options.mechanics } });
      castSpecial(run.encounter, OLM_CLAW_SPECIAL.TELEPORT_PORTALS);
      run.to(1);
      run.encounter['headActionTimer'] = 99;
      return run;
    };

    it('swap a pair ten ticks after the cast and hurt both by the distance a tick later', () => {
      const { engine, events, to } = cast([partner(1, [30, 37])]);
      expect(olmState(engine)).toMatchObject({
        portals: [],
        portalPairs: [{ playerIds: expect.arrayContaining([USER, ONE]), ticksRemaining: 10 }],
      });
      to(10);
      expect(tileOf(engine, USER)).toEqual([33, 44]);
      to(11);
      expect(tileOf(engine, USER)).toEqual([30, 37]);
      expect(tileOf(engine, ONE)).toEqual([33, 44]);
      expect(named(events, OLM_PORTAL_WARP_EVENT)).toHaveLength(2);
      to(12);
      expect(hits(engine, 'OlmPortal')).toEqual(
        expect.arrayContaining([
          { tick: 12, targetId: USER, baseDamage: 35 },
          { tick: 12, targetId: ONE, baseDamage: 35 },
        ]),
      );
      expect(chat(events)).toEqual([
        'You have been paired with Partner 1! The magical power will enact soon...',
        'Yourself and Partner 1 have swapped places!',
      ]);
      // Only the pairing line colors the name.
      const naming = messages(events).filter(({ segments }) => segments.some(({ text }) => text.includes('Partner 1')));
      expect(naming.map(({ segments }) => segments)).toEqual([
        [
          { text: 'You have been paired with ' },
          { text: 'Partner 1', color: '#ff0000' },
          { text: '! The magical power will enact soon...' },
        ],
        [{ text: 'Yourself and Partner 1 have swapped places!' }],
      ]);
      const shown = graphicsOf(events, OLM_SPOTANIMS.portalWhite);
      expect(shown).toHaveLength(10);
      expect(shown.every(({ target }) => target.kind === 'attached')).toBe(true);
    });

    it('do nothing to a pair on one tile, or once one of them has died', () => {
      for (const dies of [false, true]) {
        const { engine, encounter, events, to } = cast([partner(1, dies ? [30, 37] : [33, 44])]);
        if (dies) killNextTick(engine, encounter, ONE);
        to(14);
        expect(tileOf(engine, USER)).toEqual([33, 44]);
        expect(hits(engine, 'OlmPortal')).toEqual([]);
        expect(chat(events).slice(1)).toEqual(['The teleport attack has no effect!']);
      }
    });

    it('leave a third player out, with no line and no graphic', () => {
      const left = new Set<ActorId>();
      for (let seed = 1; seed <= 12; seed++) {
        const { engine, events } = cast([partner(1, [30, 37]), partner(2, [35, 51])], { seed });
        const pairs = olmState(engine).portalPairs ?? [];
        expect(pairs).toHaveLength(1);
        const out = [USER, ONE, TWO].filter((id) => !pairs[0].playerIds.includes(id));
        expect(out).toHaveLength(1);
        left.add(out[0]);
        expect(chat(events)).toHaveLength(out[0] === USER ? 0 : 1);
        expect(graphicsOf(events, OLM_SPOTANIMS.portalWhite)).toHaveLength(2);
      }
      expect(left.size).toBe(3);
    });

    it('make two pairs of four, each with its own graphic', () => {
      const { engine, events } = cast([partner(1, [30, 37]), partner(2, [35, 51]), partner(3, [30, 47])]);
      expect(
        olmState(engine)
          .portalPairs?.flatMap(({ playerIds }) => playerIds)
          .sort(),
      ).toEqual([ONE, TWO, THREE, USER]);
      expect(graphicsOf(events, OLM_SPOTANIMS.portalWhite)).toHaveLength(2);
      expect(graphicsOf(events, OLM_SPOTANIMS.portalSecondPair)).toHaveLength(2);
    });

    it('have no one to pair the user with once they are the only one there', () => {
      const { engine, events } = cast([partner(1, [32, 28])]);
      expect(chat(events)).toEqual([expect.stringContaining('had no one to pair you with')]);
      expect(olmState(engine).portalPairs).toEqual([]);
    });
  });

  describe('Life Siphon', () => {
    it('saps everyone in the room off the pools, in view or not, and heals the head for all of it', () => {
      const { engine, encounter, events, to } = team(
        [partner(1, [33, 51]), partner(2, [30, 40]), partner(3, [32, 28])],
        { mechanics: { olmStartPhase: 'head' } },
      );
      for (const id of [USER, ONE, TWO, THREE]) setHp(engine, id, 90);
      encounter['lifeSiphons'].push({
        id: 'siphon',
        pools: [
          { x: 30, y: 40, visibleFromTick: 0 },
          { x: 30, y: 45, visibleFromTick: 0 },
        ],
        resolveTick: 2,
      });
      engine.setBossHp(500);
      to(2);
      expect(hits(engine, 'OlmLifeSiphon')).toEqual([
        { tick: 2, targetId: USER, baseDamage: 19 },
        { tick: 2, targetId: ONE, baseDamage: 19 },
      ]);
      expect(worldOf(engine).getNpc(OLM_HEAD_ACTOR_ID)?.vitals.hp).toBe(500 + 5 * 38);
      expect(named(events, OLM_LIFE_SIPHON_HIT_EVENT)).toHaveLength(1);
      expect(graphicsOf(events, OLM_SPOTANIMS.lifeSiphonHit)).toMatchObject([
        { target: { actorId: USER } },
        { target: { actorId: ONE } },
      ]);
      expect(chat(events)).toEqual(['Your health is sapped!']);
    });
  });

  it('drops a single falling crystal on one random living player, in view or not', () => {
    const under = new Set<string>();
    for (let seed = 1; seed <= 16; seed++) {
      const { engine, encounter, to } = team([partner(1, [30, 37]), partner(2, [35, 51]), partner(3, [30, 47])], {
        seed,
        mechanics: ATTACKING,
      });
      encounter['headActionTimer'] = 99;
      killNextTick(engine, encounter, THREE);
      to(1);
      encounter['startHeadPhaseCrystalWaves'](2, true);
      to(2);
      const falling = olmState(engine).fallingCrystals;
      expect(falling).toHaveLength(1);
      under.add(`${falling[0].x},${falling[0].y}`);
    }
    expect([...under].sort()).toEqual(['30,37', '33,44', '35,51']);
  });

  describe('entry', () => {
    const PASS: PlayerInput = { kind: 'action', action: { type: 'locInteraction', key: OLM_BARRIER_KEY } };

    it('wakes Olm for the first one through the barrier, and lets the rest follow', () => {
      const { engine, events, to } = team([partner(1, [32, 32], { 2: [PASS] }), partner(2, [33, 32], { 20: [PASS] })], {
        risen: false,
        user: [31, 31],
        mechanics: { olmStartPhase: '1' },
      });
      to(1);
      expect(olmState(engine).awaitingEntry).toBe(true);
      to(3);
      expect(tileOf(engine, ONE)).toEqual([32, 34]);
      expect(olmState(engine).awaitingEntry).toBe(false);
      expect(chat(events)).toEqual([]);
      to(19);
      expect(worldOf(engine).getNpc(OLM_HEAD_ACTOR_ID)?.vitals.maxHp).toBe(1600);
      expect(tileOf(engine, TWO)).toEqual([33, 32]);
      to(22);
      expect(tileOf(engine, TWO)).toEqual([33, 34]);
    });

    it('binds only the one who crosses', () => {
      const { engine, to } = team(
        [partner(1, [32, 32], { 1: [PASS], 2: [walk(32, 38)] }), partner(2, [33, 30], { 2: [walk(31, 28)] })],
        { risen: false, user: [31, 31] },
      );
      to(2);
      expect(tileOf(engine, ONE)).toEqual([32, 34]);
      expect(tileOf(engine, TWO)).not.toEqual([33, 30]);
    });
  });

  it('puts whoever is in the alcove he rises over back on the floor', () => {
    const { engine, encounter, to } = team([partner(1, [38, 48])], { mechanics: { olmSide: 'west' } });
    encounter['phase'] = 1 satisfies OlmPhase;
    encounter['transitionTicks'] = 1;
    for (const id of [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID])
      worldOf(engine).removeActor(id);
    to(1);
    expect(olmState(engine).side).toBe('east');
    expect(tileOf(engine, ONE)).toEqual([37, 48]);
    expect(worldOf(engine).getNpc(OLM_HEAD_ACTOR_ID)?.vitals.maxHp).toBe(olmScaledHp(800, 2));
  });

  it('is fought from the barrier to the exit by partners at the hands and the head', () => {
    const PASS: PlayerInput = { kind: 'action', action: { type: 'locInteraction', key: OLM_BARRIER_KEY } };
    const attacker = (slot: number, targetId: string, weapon: number) =>
      partner(
        slot,
        [31 + slot, 31],
        {
          2: [PASS],
          ...Object.fromEntries(
            Array.from({ length: 300 }, (_, index): [number, PlayerInput[]] => [
              20 + 4 * index,
              [{ kind: 'action', action: { type: 'attackTarget', targetId } }],
            ]),
          ),
        },
        [],
        weapon,
      );
    const { engine, encounter, events, to } = team(
      [
        attacker(1, OLM_LEFT_CLAW_ACTOR_ID, LANCE_GEAR.weapon),
        attacker(2, OLM_RIGHT_CLAW_ACTOR_ID, SANGUINESTI_STAFF),
        attacker(3, OLM_HEAD_ACTOR_ID, SANGUINESTI_STAFF),
      ],
      { risen: false, user: [31, 31], mechanics: ATTACKING },
    );
    const phases = new Set<OlmPhase>();
    while (encounter.getOutcome().phase !== 'victory' && engine.currentTick < 900) {
      const { phase } = olmState(engine);
      phases.add(phase);
      // Every part's last few hitpoints come often enough for all of it to go by.
      const wearing = phase === 'head' ? [OLM_HEAD_ACTOR_ID] : [OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID];
      for (const id of engine.currentTick % 40 === 39 ? wearing : []) {
        const part = worldOf(engine).getNpc(id);
        if (part?.alive) part.vitals.hp = Math.min(part.vitals.hp, 3);
      }
      to(engine.currentTick + 1);
    }
    expect([...phases]).toEqual([1, 2, 3, 'head']);
    expect(encounter.getOutcome().phase).toBe('victory');
    // The user never came in, and nothing in the room reached them.
    const struck = new Set(engine.getDamageHistory().map(({ targetId }) => targetId));
    expect([ONE, TWO, THREE].every((id) => struck.has(id))).toBe(true);
    expect(struck.has(USER)).toBe(false);
    expect(chat(events)).not.toContain('Your health is sapped!');
  });

  it('goes on after a partner’s death and ends with the user’s', () => {
    const { engine, encounter, to } = team([partner(1, [30, 40])], { mechanics: { infiniteHealth: false } });
    killNextTick(engine, encounter, ONE);
    to(4);
    expect(engine.getState().failedCondition).toBeNull();
    killNextTick(engine, encounter, USER);
    engine.advanceTick([33, 44]);
    expect(actorOf(engine, USER).alive).toBe(false);
    expect(hpOf(engine, USER)).toBe(0);
  });

  it('publishes nothing about partners in a solo fight', () => {
    const state = olmState(team([]).engine);
    expect(state).not.toHaveProperty('partners');
    expect(state).not.toHaveProperty('portalPairs');
  });
});

describe('where partners start', () => {
  const starting = (count: number, mechanics: Partial<MechanicsConfig>) =>
    new SimulationEngine({
      encounter: new GreatOlmEncounter(7),
      mechanics,
      partners: Array.from({ length: count }, (_, index) => ({
        ...partner(index + 1, [0, 0]),
        startTile: (setup: Partial<MechanicsConfig>) => olmPartnerStart(index + 1, setup),
      })),
    });
  /** Everyone's tile, the user's first, checked to be theirs alone, on the floor and on the user's side of the barrier. */
  const lineUp = (engine: SimulationEngine): Coordinate[] => {
    const tiles = worldOf(engine)
      .getPlayers()
      .map(({ position }) => position);
    expect(new Set(tiles.map(String)).size).toBe(tiles.length);
    for (const [x, y] of tiles) {
      expect(isWalkableTile(x, y), `${x},${y}`).toBe(true);
      expect(y >= OLM_ENTRANCE_Y).toBe(tiles[0][1] >= OLM_ENTRANCE_Y);
    }
    return tiles;
  };
  const SETUPS = [
    { olmStartPhase: '1' },
    { olmStartPhase: '1', olmMageHandDead: true },
    { olmStartPhase: '2' },
    { olmStartPhase: '3' },
    { olmStartPhase: 'head' },
  ].flatMap((setup) => ['east', 'west', 'random'].map((olmSide) => ({ ...setup, olmSide })));

  it.each(SETUPS)('is a tile of their own on the floor, on the side of the barrier the user is: %o', (setup) => {
    const outside = setup.olmStartPhase === '1' && !('olmMageHandDead' in setup);
    for (const count of [1, 2, 3]) {
      const engine = starting(count, setup);
      expect(lineUp(engine)).toHaveLength(count + 1);
      expect(olmState(engine).awaitingEntry).toBe(outside);
    }
  });

  it('follows a setup changed before the first tick, or for a restart', () => {
    const engine = starting(3, { olmStartPhase: '1' });
    const outside = lineUp(engine);
    engine.setMechanicsConfig({ olmStartPhase: '3' });
    const inside = lineUp(engine);
    expect(inside).toEqual(lineUp(starting(3, { olmStartPhase: '3' })));
    expect(olmState(engine).awaitingEntry).toBe(false);
    engine.setMechanicsConfig({ olmStartPhase: '1' });
    expect(lineUp(engine)).toEqual(outside);
    // Outside again, so nobody wakes him.
    expect(olmState(engine).awaitingEntry).toBe(true);
    engine.advanceTick(engine.playerPosition);
    engine.setMechanicsConfig({ olmStartPhase: 'head' });
    engine.reset();
    expect(lineUp(engine)).toEqual(inside);
  });
});
