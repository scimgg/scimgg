import { describe, expect, it } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { RUNE } from '../../data/spellRunes';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import type { SpellbookType } from '../../types/spellbook';
import type { EnvironmentalDamage } from '../encounters/types';
import { isCoreEvent } from '../events/types';
import { SimulationEngine } from '../SimulationEngine';
import type { WorldState } from '../WorldState';

const START: [number, number] = [10, 10];
const STAFF_OF_EARTH = 1385;
const VENGEANCE_RUNES = [RUNE.earth, RUNE.astral, RUNE.death];

function boot({ spellbook = 'lunar' as SpellbookType, runes = VENGEANCE_RUNES as readonly number[] } = {}) {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(undefined, 7), startPos: START });
  engine.setMechanicsConfig({
    infiniteHealth: true,
    yamaMageRange: false,
    waves: false,
    fireballs: false,
    voidFlares: false,
  });
  const inventory = createEmptyInventory();
  runes.forEach((id, index) => {
    inventory[index] = { id, quantity: 100 };
  });
  engine.setInventory(inventory);
  engine.setCombatSupplies({ ...createEmptyCombatSupplies(), spellbook });
  const player = (Reflect.get(engine, 'worldState') as WorldState).getPlayer();
  if (!player) throw new Error('No player');
  const timers = () => player.combatTimers;
  const step = () => engine.advanceTick(START);
  /** Clicks the spell and runs the tick that casts it. */
  const cast = () => {
    engine.applyAction({ type: 'castVengeance' });
    step();
  };
  return { engine, player, timers, step, cast };
}

// https://oldschool.runescape.wiki/w/Vengeance
describe('casting Vengeance', () => {
  it('goes up on the tick after the click and shows its cast', () => {
    const { engine, timers, step } = boot();
    engine.applyAction({ type: 'castVengeance' });
    expect(timers()).toMatchObject({ vengeanceActive: false, vengeanceCooldownTicks: 0 });
    step();
    expect(timers().vengeanceActive).toBe(true);
    // 725 is Vengeance Other's (`SpotAnimID.VFX_PLAYER_VENGEANCE`).
    expect(engine.getLastTickEvents().filter((event) => event.type === 'spell_self_cast')).toEqual([
      expect.objectContaining({ animationId: 8316, spotAnimId: 726 }),
    ]);
  });

  it('refuses a recast for 50 ticks, even once spent', () => {
    const { engine, player, timers, cast } = boot();
    cast();
    const castTick = engine.currentTick;
    player.combatTimers = { ...player.combatTimers, vengeanceActive: false };
    for (let after = 1; after < 50; after++) {
      cast();
      expect(timers().vengeanceActive, `tick ${engine.currentTick}`).toBe(false);
    }
    cast();
    expect(engine.currentTick).toBe(castTick + 50);
    expect(timers().vengeanceActive).toBe(true);
  });

  it('answers a click on cooldown with the game message and changes nothing', () => {
    const { engine, timers, cast } = boot();
    const messages = () => engine.getLastTickEvents().filter((event) => isCoreEvent(event, 'game_message'));
    cast();
    expect(messages()).toEqual([]);
    const before = timers();
    cast();
    expect(messages()).toMatchObject([
      {
        tick: engine.currentTick,
        kind: 'game',
        segments: [{ text: 'You can only cast vengeance spells every 30 seconds.' }],
      },
    ]);
    expect(timers()).toEqual({ ...before, vengeanceCooldownTicks: before.vengeanceCooldownTicks - 1 });
    // Without its runes the cooldown is not what refuses it.
    engine.setInventory(createEmptyInventory());
    cast();
    expect(messages()).toEqual([]);
  });

  it.each<[string, Parameters<typeof boot>[0]]>([
    ['off the Lunar book', { spellbook: 'arceuus' }],
    ['without astral runes', { runes: [RUNE.earth, RUNE.death] }],
  ])('refuses the cast %s', (_name, options) => {
    const { timers, cast } = boot(options);
    cast();
    expect(timers()).toMatchObject({ vengeanceActive: false, vengeanceCooldownTicks: 0 });
  });

  it('needs 94 Magic, boosts counted', () => {
    const { player, timers, cast } = boot();
    player.stats = { ...player.stats, magic: { current: 93, max: 99 } };
    cast();
    expect(timers().vengeanceActive).toBe(false);
    player.stats = { ...player.stats, magic: { current: 94, max: 90 } };
    cast();
    expect(timers().vengeanceActive).toBe(true);
  });

  it.each([
    { order: 'before', active: true },
    { order: 'after', active: false },
  ])('takes its place among the clicks: an earth staff equipped $order it on one tick pays: $active', ({
    order,
    active,
  }) => {
    const { engine, timers, step } = boot({ runes: [STAFF_OF_EARTH, RUNE.astral, RUNE.death] });
    const equip = () =>
      engine.applyAction({ type: 'equipFromInventory', inventoryIndex: 0, itemId: STAFF_OF_EARTH, slot: 'weapon' });
    if (order === 'before') equip();
    engine.applyAction({ type: 'castVengeance' });
    if (order === 'after') equip();
    step();
    expect(timers().vengeanceActive).toBe(active);
  });

  it('is dropped by an action lock', () => {
    const { engine, timers, cast } = boot();
    (Reflect.get(engine, 'user') as { actionsUnlockTick: number }).actionsUnlockTick = engine.currentTick + 2;
    cast();
    expect(timers().vengeanceActive).toBe(false);
    cast();
    expect(timers().vengeanceActive).toBe(true);
  });

  it('shows the live cast and the cooldown as separate boxes', () => {
    const { engine, player, cast } = boot();
    const boxes = () => selectInfoboxes(engine.getState()).filter((box) => box.id.startsWith('vengeance'));
    const ids = () => boxes().map((box) => box.id);
    expect(ids()).toEqual([]);
    cast();
    expect(ids()).toEqual(['vengeance', 'vengeance-cooldown']);
    expect(boxes()[0]?.tooltipDetail).toContain('from an NPC');
    player.combatTimers = { ...player.combatTimers, vengeanceCooldownTicks: 0 };
    expect(ids()).toEqual(['vengeance']);
  });
});

// A fire across Yama's floor neither triggers Vengeance nor hits Yama (the maintainer's account of the game).
describe('hits Vengeance can return', () => {
  function takeDamage(dealtById?: string) {
    const { engine, timers, cast } = boot();
    cast();
    const world = Reflect.get(engine, 'worldState') as WorldState;
    const before = world.pendingHits.length;
    (Reflect.get(engine, 'applyEnvironmentalDamage') as (damage: EnvironmentalDamage) => void).call(engine, {
      baseDamage: 20,
      attackType: 'typeless',
      source: 'Waves',
      ...(dealtById === undefined ? {} : { dealtById }),
    });
    return { active: timers().vengeanceActive, reflected: world.pendingHits.slice(before) };
  }

  it('ignores a hazard, which no NPC dealt, and stays up', () => {
    expect(takeDamage()).toEqual({ active: true, reflected: [] });
  });

  it('returns environmental damage that names the NPC that dealt it', () => {
    const { active, reflected } = takeDamage('yama');
    expect(active).toBe(false);
    expect(reflected).toEqual([expect.objectContaining({ targetId: 'yama', rolledDamage: 15 })]);
  });
});
