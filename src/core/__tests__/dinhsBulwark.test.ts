import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { measureDamage } from '../../components/measuredDps';
import { ScriptedEncounter, type ScriptedTick, scriptedNpc } from '../../test/helpers/scriptedEncounter';
import { createEmptyInventory } from '../../types/inventory';
import type { Coordinate } from '../../types/simulation';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../constants';
import { isCoreEvent } from '../events/types';
import { PLAYER_ACTOR_ID } from '../players/playerIds';
import { VENOM_THRESHOLD } from '../poison';
import { type EngineAction, SimulationEngine } from '../SimulationEngine';

const BULWARK = 21015;
const WHIP = 4151;
const PUMMEL = 0;
const BLOCK = 1;
const START: Coordinate = [32, 20];

const style = (index: number): EngineAction => ({ type: 'attackStyleChange', index });
const attackBoss: EngineAction = { type: 'attackTarget', targetId: 'boss' };

/** A scripted fight with the bulwark worn, a whip in the first slot and the boss beside the player. */
function fight(
  actions: Readonly<Record<number, readonly EngineAction[]>>,
  ticks: Readonly<Record<number, ScriptedTick>> = {},
  distance = 1,
) {
  const inventory = createEmptyInventory();
  inventory[0] = { id: WHIP };
  const engine = new SimulationEngine({
    encounter: new ScriptedEncounter({
      npcs: [scriptedNpc({ id: 'boss', position: [START[0], START[1] + distance] })],
      ticks,
    }),
    startPos: START,
    initialInventory: inventory,
    combatSeed: 7,
  });
  engine.setEquipment({ weapon: BULWARK });
  const attackTicks: number[] = [];
  const to = (tick: number): void => {
    while (engine.currentTick < tick) {
      const next = engine.currentTick + 1;
      for (const action of actions[next] ?? []) engine.applyAction(action);
      engine.advanceTick(engine.playerPosition);
      for (const event of engine.getLastTickEvents()) {
        if (isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER_ACTOR_ID) attackTicks.push(next);
      }
    }
  };
  return { engine, attackTicks, to };
}

describe("Dinh's bulwark in the engine", () => {
  const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
  beforeEach(() => clearResolvedArenaConfigs());
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(arena.config, arena.unbounded);
  });

  it('never attacks on Block, and is rated as dealing nothing', () => {
    const { engine, attackTicks, to } = fight({ 1: [style(BLOCK), attackBoss] });
    to(20);
    expect(attackTicks).toEqual([]);
    expect(engine.getAdjustedTheoreticalDps()).toBeNull();
  });

  it('is rated by its crush attack on Pummel', () => {
    const { engine, to } = fight({});
    to(1);
    const readout = engine.getAdjustedTheoreticalDps();
    expect(readout?.style).toBe('melee_crush');
    expect(readout?.dps).toBeGreaterThan(0);
  });

  it('counts the time spent on Block and in the lock after it in the measured DPS', () => {
    const { engine, attackTicks, to } = fight({
      1: [attackBoss],
      3: [style(BLOCK)],
      5: [style(PUMMEL)],
      13: [attackBoss],
    });
    to(14);
    expect(attackTicks).toEqual([1, 13]);
    const { damageHistory, playerAttackSpeed } = engine.getState();
    expect(measureDamage(damageHistory, 'boss', playerAttackSpeed)?.clocks).toEqual([
      { settled: 12, running: { landed: 14, interval: playerAttackSpeed } },
    ]);
  });

  // docs/research/dinhs-bulwark.md: refused 6 ticks after the change, and made on the 8th.
  it('drops an attack made within 8 ticks of Block changing to Pummel, and allows one on the 8th', () => {
    const early = fight({ 1: [style(BLOCK)], 4: [style(PUMMEL), attackBoss], 11: [attackBoss] });
    early.to(20);
    expect(early.attackTicks).toEqual([]);

    const ready = fight({ 1: [style(BLOCK)], 4: [style(PUMMEL)], 12: [attackBoss] });
    ready.to(13);
    expect(ready.attackTicks).toEqual([12]);
  });

  it.each([
    { from: 'Pummel', before: [style(PUMMEL)] },
    { from: 'Block', before: [] },
  ])('locks the next weapon too, equipped after $from', ({ before }) => {
    const equipWhip: EngineAction = { type: 'equipFromInventory', inventoryIndex: 0, itemId: WHIP, slot: 'weapon' };
    const early = fight({ 1: [style(BLOCK)], 4: [...before, equipWhip], 11: [attackBoss] });
    early.to(20);
    expect(early.attackTicks).toEqual([]);

    const ready = fight({ 1: [style(BLOCK)], 4: [...before, equipWhip], 12: [attackBoss] });
    ready.to(13);
    expect(ready.attackTicks).toEqual([12]);
  });

  it('says so once when told to attack on Block', () => {
    const { engine, to } = fight({ 1: [style(BLOCK)], 3: [attackBoss] });
    const messages: number[] = [];
    for (let tick = 1; tick <= 6; tick++) {
      to(tick);
      for (const event of engine.getLastTickEvents())
        if (isCoreEvent(event, 'game_message') && event.segments[0]?.text === 'Your bulwark gets in the way.')
          messages.push(tick);
    }
    expect(messages).toEqual([3]);
  });

  // Recorded at t144 (Block) and t153 (locked): the player turns to the target and takes no step.
  it.each([
    { name: 'on Block', change: [] },
    { name: 'in the lock after it', change: [style(PUMMEL)] },
  ])('takes no step toward a target out of reach when refused $name', ({ change }) => {
    const { engine, to } = fight({ 1: [style(BLOCK)], 3: [...change, attackBoss] }, {}, 5);
    to(6);
    expect(engine.playerPosition).toEqual(START);
  });

  it('keeps an armed special when refused', () => {
    const { engine, attackTicks, to } = fight({ 1: [style(BLOCK), { type: 'specialAttackToggle' }], 3: [attackBoss] });
    to(5);
    expect(attackTicks).toEqual([]);
    expect(engine.getState().isSpecialAttackActive).toBe(true);
  });

  it('reduces an NPC hit and a hazard from the 8th tick on Block', () => {
    const blow: ScriptedTick = {
      hazards: () => [{ baseDamage: 10, attackType: 'typeless', source: 'Hazard' }],
      npcAttacks: () => [
        {
          attackerId: 'boss',
          targetId: PLAYER_ACTOR_ID,
          style: 'magic',
          attackKind: 'magic_fire',
          rolledDamage: 20,
          accuracySucceeded: true,
          impactDelayTicks: 0,
          sourceDeathPolicy: 'persist',
        },
      ],
    };
    const { engine, to } = fight({ 2: [style(BLOCK)] }, { 9: blow, 10: blow });
    to(8);
    const start = engine.getState().playerHP;
    to(9);
    expect(start - engine.getState().playerHP).toBe(30);
    to(10);
    expect(start - engine.getState().playerHP).toBe(54);
  });

  it('reduces from the first tick when the fight starts on Block', () => {
    const hazard: ScriptedTick = { hazards: () => [{ baseDamage: 10, attackType: 'typeless', source: 'Hazard' }] };
    const { engine, to } = fight({}, { 1: hazard });
    engine.setAttackStylePerCategory({ bulwark: BLOCK });
    const start = engine.getState().playerHP;
    to(1);
    expect(start - engine.getState().playerHP).toBe(8);
  });

  it.each([
    { name: 'poison', severity: 20 },
    { name: 'venom', severity: VENOM_THRESHOLD },
  ])('leaves $name damage alone on Block', ({ severity }) => {
    const lost = (styleIndex: number): number => {
      const hazard: ScriptedTick = {
        hazards: () => [{ baseDamage: 1, attackType: 'typeless', source: 'Hazard', applyPoison: severity }],
      };
      const { engine, to } = fight({ 1: [style(styleIndex)] }, { 2: hazard });
      to(2);
      const start = engine.getState().playerHP;
      to(35);
      return start - engine.getState().playerHP;
    };
    expect(lost(PUMMEL)).toBeGreaterThan(0);
    expect(lost(BLOCK)).toBe(lost(PUMMEL));
  });
});
