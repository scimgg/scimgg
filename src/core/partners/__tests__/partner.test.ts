import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScriptedEncounter, type ScriptedTick, scriptedNpc } from '../../../test/helpers/scriptedEncounter';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type DamageHistoryEntry, PrayerType } from '../../../types/simulation';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../constants';
import type { EncounterContext, EnvironmentalDamage } from '../../encounters/types';
import type { PlayerInput } from '../../playerInput';
import type { PartnerSetup } from '../../players/partnerSetup';
import { SimulationEngine } from '../../SimulationEngine';
import { COMBAT_PARAMS, combatController } from '../controller';
import { walkTo } from '../inputs';
import { type PartnerCertification, PartnerJudge } from '../judge';
import type { PartnerTick } from '../observation';
import { resolveOptions } from '../params';
import { definePartnerSupport, partnerRole, partnerStrategy } from '../partner';
import { runPartner } from '../run';
import type { PartnerView, Tile } from '../view';
import { carrying, SHARK } from './partnerFixtures';

const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
beforeEach(() => clearResolvedArenaConfigs());
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena.config, arena.unbounded);
});

const WHIP = 4151;
const USER = 'player';
const PARTNER = 'partner:1';
const LAST_TICK = 40;

/** The fight's one schedule, which the encounter resolves and a practiced player knows. */
const burns = (tick: number, [, y]: Tile) => tick % 6 === 0 && y === 25;
const isCastTick = (tick: number) => tick % 5 === 3;
/** One blow nobody can avoid, hard enough to need food. */
const BLOW_TICK = 10;

const support = definePartnerSupport({
  kind: 'scripted',
  maxPartners: 1,
  facts: () => null,
  createObserver:
    () =>
    (seen): PartnerView =>
      seen,
  roles: [
    partnerStrategy({
      id: 'fighter',
      label: 'Fighter',
      loadout: {
        equipment: { weapon: WHIP },
        inventory: carrying(SHARK, SHARK),
        supplies: createEmptyCombatSupplies(),
      },
      options: { fights: { label: 'Attacks the boss', default: true } },
      params: COMBAT_PARAMS,
      create: (params, { fights }) =>
        combatController<PartnerView>(
          {
            target: () => (fights ? 'boss' : null),
            protect: () => PrayerType.ProtectMagic,
            movement: () => ({
              outcome: (tick, held) => (burns(tick, held) ? { hits: 1, maxDamage: 30 } : null),
              distaste: () => 0,
            }),
          },
          params,
        ),
    }),
  ],
});
const certification: PartnerCertification = {
  support,
  fight: () => ({ seeds: {}, start: [31, 25] }),
  failures: { fighter: ['wrong prayer', 'missing prayer', 'input without effect'] },
};

function tickOf(tick: number): ScriptedTick {
  return {
    hazards: (ctx: EncounterContext) =>
      ctx.world.getPlayers().flatMap(({ id, position }): EnvironmentalDamage[] => {
        const damage = (source: string, baseDamage: number): EnvironmentalDamage => ({
          baseDamage,
          attackType: 'typeless',
          source,
          targetId: id,
        });
        return [
          ...(burns(tick, position) ? [damage('Fire', 30)] : []),
          ...(tick === BLOW_TICK ? [damage('Blow', 60)] : []),
        ];
      }),
    npcAttacks: () =>
      isCastTick(tick)
        ? [USER, PARTNER].map((targetId) => ({
            attackerId: 'boss',
            targetId,
            style: 'magic',
            attackKind: 'magic_fire',
            rolledDamage: 20,
            accuracySucceeded: true,
            impactDelayTicks: 0,
            sourceDeathPolicy: 'persist',
          }))
        : [],
  };
}

/** The same role in the user's place and beside it, each judged on its own. */
function play(partnerOptions: Readonly<Record<string, boolean>> = { fights: true }) {
  const role = partnerRole(support, 'fighter');
  let judge: PartnerJudge | undefined;
  const partner: PartnerSetup = {
    slot: 1,
    roleId: role.id,
    label: role.label,
    params: {},
    options: partnerOptions,
    loadout: role.loadout,
    stats: createDefaultStats(),
    startTile: () => [34, 25],
    createController: () => {
      judge = new PartnerJudge(role.create({}, partnerOptions), certification, { roleId: role.id });
      return judge;
    },
  };
  const start: Coordinate = [31, 25];
  const engine = new SimulationEngine({
    encounter: new ScriptedEncounter({
      maxPartners: 1,
      npcs: [scriptedNpc({ id: 'boss', position: [31, 26], size: 5, hp: 5000 })],
      ticks: Object.fromEntries(Array.from({ length: LAST_TICK + 1 }, (_, tick) => [tick, tickOf(tick)])),
    }),
    startPos: start,
    stats: createDefaultStats(),
    initialInventory: role.loadout.inventory,
    combatSeed: 7,
    partners: [partner],
  });
  engine.setEquipment(role.loadout.equipment);
  const user = runPartner({
    engine,
    character: role.create(),
    certification,
    role: { roleId: role.id },
    maxTicks: LAST_TICK,
  });
  if (judge === undefined) throw new Error('the engine never seated the partner');
  return { user, partner: judge.score(engine.getState()), history: engine.getDamageHistory() };
}

const dealt = (history: readonly DamageHistoryEntry[], source: string) =>
  history.filter((entry) => entry.source === source).reduce((sum, entry) => sum + entry.effectiveDamage, 0);

describe('a role as a real partner in the engine', () => {
  it('attacks, prays, steps out of fire and eats, as it does in the place of the user', () => {
    const { user, partner } = play();
    for (const score of [user, partner]) {
      expect(score.failures).toEqual([]);
      expect(score).toMatchObject({ outcome: 'unfinished', ticks: LAST_TICK, suppliesUsed: { [SHARK]: 1 } });
      expect(score.attacks.made).toBeGreaterThan(6);
      expect(score.prayers).toEqual({ right: 8, wrong: 0, missing: 0 });
      // Never the fire.
      expect(Object.keys(score.damageTaken).sort()).toEqual(['Blow', 'NpcAttack']);
    }
  });

  it('is credited with its own damage and no one else is', () => {
    const { user, partner, history } = play();
    expect(user.damageDealt).toBeGreaterThan(0);
    expect(partner.damageDealt).toBeGreaterThan(0);
    expect(user.damageDealt).toBe(dealt(history, 'PlayerAttack'));
    expect(partner.damageDealt).toBe(dealt(history, 'PartnerAttack'));

    const idle = play({ fights: false });
    expect(idle.partner).toMatchObject({ damageDealt: 0, attacks: { made: 0 }, failures: [] });
    expect(idle.user.damageDealt).toBeGreaterThan(0);
  });
});

it('is judged on the tick it dies on, and asked for nothing more', () => {
  const KILLED_ON = 7;
  const engine = new SimulationEngine({
    encounter: new ScriptedEncounter({
      npcs: [scriptedNpc({ id: 'boss', position: [31, 26], size: 5, hp: 5000 })],
      ticks: {
        // After it has eaten and swung.
        [KILLED_ON]: {
          bandEnd: () => [{ baseDamage: 200, attackType: 'typeless', source: 'Blow', targetId: USER }],
        },
      },
    }),
    startPos: [31, 25],
    stats: createDefaultStats(),
    initialInventory: carrying(SHARK),
    combatSeed: 7,
  });
  engine.setEquipment({ weapon: WHIP });
  const seen: number[] = [];
  const decided: number[] = [];
  const character = {
    observe: ({ state }: PartnerTick) => void seen.push(state.currentTick),
    decide: (): PlayerInput[] => {
      const tick = seen[seen.length - 1];
      decided.push(tick);
      return tick === KILLED_ON - 1
        ? [
            { kind: 'action', action: { type: 'itemAction', inventoryIndex: 0 } },
            { kind: 'action', action: { type: 'offensivePrayer', prayer: PrayerType.Piety } },
          ]
        : [];
    },
  };
  const score = runPartner({
    engine,
    character,
    certification: {
      ...certification,
      mistakes: ({ state }, actorId) =>
        state.currentTick === KILLED_ON ? [{ kind: 'stood in it', detail: actorId }] : [],
    },
    role: { roleId: 'fighter' },
    maxTicks: LAST_TICK,
  });
  expect(seen.at(-1)).toBe(KILLED_ON - 1);
  expect(decided.at(-1)).toBe(KILLED_ON - 1);
  expect(score).toMatchObject({ outcome: 'died', ticks: KILLED_ON, suppliesUsed: { [SHARK]: 1 } });
  expect(score.failures.map(({ tick, kind }) => [tick, kind])).toEqual([
    [KILLED_ON, 'stood in it'],
    [KILLED_ON, 'death'],
  ]);
  expect(score.inputs).toEqual({ made: 2, illegal: 0, withoutEffect: 0 });
});

it('a role with a job of its own answers for itself, without the shared controller', () => {
  interface RunnerView extends PartnerView {
    readonly runTo: Tile | null;
  }
  const runner = definePartnerSupport({
    kind: 'scripted',
    maxPartners: 1,
    // The boss looks east until tick 5, then west, and from tick 7 nowhere, with the runner on its way.
    facts: ({ state: { currentTick: tick } }): { runTo: Tile | null } => ({
      runTo: tick < 5 ? [36, 22] : tick < 7 ? [28, 22] : null,
    }),
    createObserver: () => (seen) => ({ ...seen, runTo: seen.facts.runTo }),
    roles: [
      partnerStrategy({
        id: 'runner',
        label: 'Runner',
        loadout: { equipment: {}, inventory: carrying(), supplies: createEmptyCombatSupplies() },
        params: {},
        create: () => ({
          decide({ self, runTo }: RunnerView) {
            if (!self.alive || !self.next.inputs) return [];
            return walkTo(runTo ?? self.tile, self);
          },
        }),
      }),
    ],
  });
  const engine = new SimulationEngine({
    encounter: new ScriptedEncounter({ npcs: [scriptedNpc({ id: 'boss', position: [31, 26], size: 5 })] }),
    startPos: [31, 22],
    stats: createDefaultStats(),
    combatSeed: 7,
  });
  const tiles: string[] = [];
  const score = runPartner({
    engine,
    character: partnerRole(runner, 'runner').create(),
    certification: { ...certification, support: runner, failures: { runner: [] } },
    role: { roleId: 'runner' },
    maxTicks: 12,
    onTick: ({ self }) => tiles.push(String(self.actor.position)),
  });
  expect(tiles[4]).toBe('36,22');
  // Stopped where it was on tick 7, short of where it was going.
  expect(tiles.slice(7)).toEqual(Array(tiles.length - 7).fill('32,22'));
  // One click for each change of mind, and none that did nothing.
  expect(score).toMatchObject({
    failures: [],
    attacks: { made: 0 },
    inputs: { made: 3, illegal: 0, withoutEffect: 0 },
  });
});

describe('what the user may choose about a role', () => {
  const options = { clears: { label: 'Clears', default: true }, waits: { label: 'Waits', default: false } };

  it('is the default until chosen, and only ever on or off', () => {
    expect(resolveOptions(options)).toEqual({ clears: true, waits: false });
    expect(resolveOptions(options, { clears: false })).toEqual({ clears: false, waits: false });
    expect(() => resolveOptions(options, { flies: true })).toThrow("no partner option 'flies'");
    expect(() => resolveOptions(options, { clears: 1 } as unknown as Record<string, boolean>)).toThrow('on or off');
  });
});
