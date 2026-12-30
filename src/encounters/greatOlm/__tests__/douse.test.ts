import { describe, expect, it } from 'vitest';
import type { PlayerActor } from '../../../core/actors/PlayerActor';
import { chebyshevDistance, exactBearing } from '../../../core/coordinates';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import {
  EMPTY_GOURD_VIAL_ITEM_ID,
  EMPTY_VIAL_ID,
  GRICOLLERS_CAN_ITEM_ID,
  VIAL_OF_WATER_ITEM_ID,
  WATER_FILLED_GOURD_VIAL_ITEM_ID,
  WATERING_CAN_DOSE_ITEM_IDS,
  WATERING_CAN_EMPTY_ITEM_ID,
} from '../../../data/itemIds';
import { RUNE } from '../../../data/spellRunes';
import { OLM_FIRE_WALL_NPC_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import type { Coordinate } from '../../../types/simulation';
import { OLM_DOUSE_ITEM_METHOD, OLM_FIRE_DOUSED_EVENT } from '../constants';
import { findDouseMethod } from '../douse';
import {
  carryItems,
  chatLinesOf,
  createOlmHazardEngine,
  ICE_BLITZ_RUNES,
  ICE_RUSH_RUNES,
  restoreArenaGlobalsAfterEach,
  WATER_STRIKE_RUNES,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const KODAI_WAND = 21006;
const STAFF_OF_WATER = 1383;
const WATERING_CAN_8 = WATERING_CAN_DOSE_ITEM_IDS[7];
const WATERING_CAN_1 = WATERING_CAN_DOSE_ITEM_IDS[0];
const DOUSE_FAILED_LINE = "The magical fire doesn't seem likely to be affected by anything you're carrying.";

const playerOf = (engine: SimulationEngine): PlayerActor => {
  const player = (Reflect.get(engine, 'worldState') as WorldState).getPlayer();
  if (!player) throw new Error('No player');
  return player;
};
const methodName = (engine: SimulationEngine): string | null => {
  const method = findDouseMethod(playerOf(engine));
  return method === null ? null : method.kind === 'spell' ? method.spell.name : `item ${method.itemId}`;
};
const setMagic = (engine: SimulationEngine, current: number): void => {
  playerOf(engine).stats.magic.current = current;
};
const fireAt = (engine: SimulationEngine, [x, y]: Coordinate): string => {
  const fire = engine
    .getState()
    .npcs.find((npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID && npc.position[0] === x && npc.position[1] === y);
  if (!fire) throw new Error(`No Fire on [${x}, ${y}]`);
  return fire.id;
};
const fireStands = (engine: SimulationEngine, id: string): boolean =>
  engine.getState().npcs.some((npc) => npc.id === id);
const dousedThisTick = (engine: SimulationEngine) =>
  engine.getLastTickEvents().filter((event) => event.type === OLM_FIRE_DOUSED_EVENT);
const inventoryIds = (engine: SimulationEngine): (number | null)[] =>
  engine
    .getState()
    .inventory.slice(0, 4)
    .map((slot) => slot?.id ?? null);

/**
 * A Flame Wall cast on the corridor row through `cast`, with its Fires spawned: the player walks from
 * `cast` to `stand` (straight up or down the column, out of the corridor before the walls block) and
 * waits there, `items` carried on `spellbook`.
 */
function wallWithPlayerAt(
  cast: Coordinate,
  stand: Coordinate,
  items: readonly number[] = [],
  spellbook: Parameters<typeof carryItems>[2] = 'standard',
): SimulationEngine {
  const engine = createOlmHazardEngine({}, cast, 32);
  carryItems(engine, items, spellbook);
  engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
  const fires = () => engine.getState().npcs.filter((npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID);
  for (let t = 0; t < 8; t++) {
    engine.advanceTick(stand);
    const at = engine.playerPosition;
    if (at[0] === stand[0] && at[1] === stand[1] && fires().length > 0) break;
  }
  expect(engine.playerPosition).toEqual(stand);
  expect(fires()).toHaveLength(20);
  return engine;
}

/** Douse the Fire on `fire`, then tick until it douses or fails (at most `ticks`); the tick it resolved, or -1. */
function douse(engine: SimulationEngine, fire: Coordinate, ticks = 6): { tick: number; fireId: string } {
  const fireId = fireAt(engine, fire);
  engine.applyAction({ type: 'npcInteraction', targetId: fireId });
  const stand = engine.playerPosition;
  for (let t = 0; t < ticks; t++) {
    engine.advanceTick(stand);
    const lines = chatLinesOf(engine.getLastTickEvents()).map((line) => line.text);
    if (lines.includes('You douse the flame.') || lines.includes(DOUSE_FAILED_LINE)) {
      return { tick: engine.currentTick, fireId };
    }
  }
  return { tick: -1, fireId };
}

describe('Great Olm Douse: what it uses', () => {
  const engine = () => createOlmHazardEngine({}, [32, 44], 32);

  it('casts the lowest-level spell of the spellbook the player can cast', () => {
    const e = engine();
    carryItems(e, WATER_STRIKE_RUNES);
    expect(methodName(e)).toBe('Water Strike');
    // Water Blast's runes too (death), but chaos makes Water Bolt castable first; no mind, no Strike.
    carryItems(e, [RUNE.air, RUNE.chaos, RUNE.death]);
    e.setEquipment({ weapon: KODAI_WAND });
    expect(methodName(e)).toBe('Water Bolt');
    // A staff of water is the water rune.
    carryItems(e, [RUNE.air, RUNE.mind]);
    e.setEquipment({ weapon: STAFF_OF_WATER });
    expect(methodName(e)).toBe('Water Strike');
  });

  it('casts on the Ancient book only the ice spells, from Rush up', () => {
    const e = engine();
    carryItems(e, ICE_RUSH_RUNES, 'ancient');
    expect(methodName(e)).toBe('Ice Rush');
    // Without chaos, Rush and Burst are out: Blitz, not Barrage.
    carryItems(e, ICE_BLITZ_RUNES, 'ancient');
    expect(methodName(e)).toBe('Ice Blitz');
    // Water Strike's runes do nothing on the Ancient book.
    carryItems(e, WATER_STRIKE_RUNES, 'ancient');
    expect(methodName(e)).toBeNull();
  });

  it('checks the current Magic level, boosts included', () => {
    const e = engine();
    carryItems(e, ICE_BLITZ_RUNES, 'ancient');
    setMagic(e, 81);
    expect(methodName(e)).toBeNull();
    setMagic(e, 101);
    expect(methodName(e)).toBe('Ice Blitz');
    // Water Wave's runes (the staff's water) at a boosted 51: Wave needs 65, nothing lower is paid for.
    carryItems(e, [RUNE.air, RUNE.blood]);
    e.setEquipment({ weapon: STAFF_OF_WATER });
    setMagic(e, 51);
    expect(methodName(e)).toBeNull();
    setMagic(e, 65);
    expect(methodName(e)).toBe('Water Wave');
  });

  it('casts nothing on the Arceuus or Lunar books (Humidify waits for the Lunar spellbook)', () => {
    const e = engine();
    carryItems(e, WATER_STRIKE_RUNES, 'arceuus');
    expect(methodName(e)).toBeNull();
    carryItems(e, [RUNE.water, RUNE.fire, 9075], 'lunar');
    expect(methodName(e)).toBeNull();
  });

  it('prefers a castable spell to a water vessel, and otherwise takes the first vessel carried', () => {
    const e = engine();
    carryItems(e, [WATERING_CAN_8, ...WATER_STRIKE_RUNES]);
    expect(methodName(e)).toBe('Water Strike');
    carryItems(e, [RUNE.air, VIAL_OF_WATER_ITEM_ID, WATERING_CAN_8], 'arceuus');
    expect(methodName(e)).toBe(`item ${VIAL_OF_WATER_ITEM_ID}`);
    // An empty can or vial is no water.
    carryItems(e, [WATERING_CAN_EMPTY_ITEM_ID, EMPTY_VIAL_ID, EMPTY_GOURD_VIAL_ITEM_ID]);
    expect(methodName(e)).toBeNull();
  });
});

describe('Great Olm Douse in the room', () => {
  it('casts from range on the click tick with no step, through a Fire of the near wall', () => {
    // Walls on rows 39 and 41; from [32, 47] the far Fire [32, 39] is 8 away, behind [32, 41].
    const engine = wallWithPlayerAt([32, 40], [32, 47], WATER_STRIKE_RUNES);
    const clickTick = engine.currentTick + 1;
    const { tick, fireId } = douse(engine, [32, 39]);
    expect(tick).toBe(clickTick);
    expect(engine.playerPosition).toEqual([32, 47]);
    expect(dousedThisTick(engine)).toMatchObject([{ position: [32, 39], method: 'Water Strike' }]);
    const projectiles = engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.projectiles);
    expect(projectiles).toMatchObject([
      { spotAnimId: 94, sourcePosition: [32.5, 47.5], target: { kind: 'tile', position: [32, 39] } },
    ]);
    // Runes are checked, not spent.
    expect(inventoryIds(engine)).toEqual([...WATER_STRIKE_RUNES, null]);
    engine.advanceTick([32, 47]);
    engine.advanceTick([32, 47]);
    expect(fireStands(engine, fireId)).toBe(false);
  });

  it('walks only until in spell range (10), then casts', () => {
    // Walls on rows 36 and 38; from [32, 49] the Fire [32, 38] is 11 away.
    const engine = wallWithPlayerAt([32, 37], [32, 49], WATER_STRIKE_RUNES);
    const clickTick = engine.currentTick + 1;
    const { tick } = douse(engine, [32, 38]);
    expect(tick).toBe(clickTick);
    const at = engine.playerPosition;
    expect(at[1]).toBeLessThan(49);
    expect(chebyshevDistance(at, [32, 38])).toBeGreaterThan(1);
    expect(chebyshevDistance(at, [32, 38])).toBeLessThanOrEqual(10);
  });

  it('uses a watering can from a diagonal tile without a step, a dose a douse down to the empty can', () => {
    const engine = wallWithPlayerAt([32, 44], [32, 44], [WATERING_CAN_1], 'arceuus');
    const clickTick = engine.currentTick + 1;
    expect(douse(engine, [33, 45]).tick).toBe(clickTick);
    expect(engine.playerPosition).toEqual([32, 44]);
    expect(dousedThisTick(engine)).toMatchObject([{ method: OLM_DOUSE_ITEM_METHOD }]);
    expect(engine.getLastTickEvents().filter((event) => event.type === 'spell_self_cast')).toMatchObject([
      { animationId: 827, spotAnimId: -1 },
    ]);
    expect(inventoryIds(engine)[0]).toBe(WATERING_CAN_EMPTY_ITEM_ID);
    // The empty can does nothing more: the next Douse fails.
    expect(douse(engine, [31, 45]).tick).toBeGreaterThan(0);
    expect(dousedThisTick(engine)).toEqual([]);
    expect(chatLinesOf(engine.getLastTickEvents()).map((line) => line.text)).toEqual([DOUSE_FAILED_LINE]);
  });

  it('walks beside the Fire for a water vessel, then douses on arrival', () => {
    const engine = wallWithPlayerAt([32, 44], [32, 47], [WATERING_CAN_8], 'arceuus');
    const { tick } = douse(engine, [32, 45]);
    expect(tick).toBe(engine.currentTick);
    expect(chebyshevDistance(engine.playerPosition, [32, 45])).toBe(1);
    expect(dousedThisTick(engine)).toHaveLength(1);
    expect(inventoryIds(engine)[0]).toBe(WATERING_CAN_DOSE_ITEM_IDS[6]);
  });

  it.each([
    ['Vial of water', VIAL_OF_WATER_ITEM_ID, EMPTY_VIAL_ID],
    ['Water-filled gourd vial', WATER_FILLED_GOURD_VIAL_ITEM_ID, EMPTY_GOURD_VIAL_ITEM_ID],
    ["Gricoller's can (never runs out)", GRICOLLERS_CAN_ITEM_ID, GRICOLLERS_CAN_ITEM_ID],
  ])('douses with a %s, leaving it as the policy says', (_name, itemId, leaves) => {
    const engine = wallWithPlayerAt([32, 44], [32, 44], [itemId], 'arceuus');
    expect(douse(engine, [32, 45]).tick).toBe(engine.currentTick);
    expect(dousedThisTick(engine)).toHaveLength(1);
    expect(inventoryIds(engine)[0]).toBe(leaves);
  });

  it('casts rather than spend a water vessel it also carries', () => {
    const engine = wallWithPlayerAt([32, 44], [32, 47], [WATERING_CAN_8, ...WATER_STRIKE_RUNES]);
    douse(engine, [32, 45]);
    expect(engine.playerPosition).toEqual([32, 47]);
    expect(dousedThisTick(engine)).toMatchObject([{ method: 'Water Strike' }]);
    expect(inventoryIds(engine)[0]).toBe(WATERING_CAN_8);
  });

  it('with nothing that will do, walks beside the Fire, says so once and douses nothing', () => {
    // Water Strike's runes on the Arceuus book: no spell to cast.
    const engine = wallWithPlayerAt([32, 44], [32, 47], WATER_STRIKE_RUNES, 'arceuus');
    const { tick, fireId } = douse(engine, [32, 45]);
    expect(tick).toBe(engine.currentTick);
    expect(chebyshevDistance(engine.playerPosition, [32, 45])).toBe(1);
    expect(engine.getLastTickEvents().filter((event) => event.type === 'game_message')).toMatchObject([
      { kind: 'game', segments: [{ text: DOUSE_FAILED_LINE }] },
    ]);
    expect(dousedThisTick(engine)).toEqual([]);
    // Once a click: nothing more the next ticks, and the Fire stands until its wall goes.
    for (let t = 0; t < 2; t++) {
      engine.advanceTick(engine.playerPosition);
      expect(chatLinesOf(engine.getLastTickEvents())).toEqual([]);
      expect(fireStands(engine, fireId)).toBe(true);
    }
  });
});

/** The facing toward the Fire on `fire` from where the player stands. */
const towardFire = (engine: SimulationEngine, [x, y]: Coordinate): number => {
  const [px, py] = engine.playerPosition;
  return exactBearing(x - px, y - py);
};
const facing = (engine: SimulationEngine): number => engine.getState().playerFacingAngle;

// RSProx (8 of 8 douses): the click sets the player's face target on the Fire on the tick it douses,
// and it is reset the next tick; live kills: 50 of 50 douses and failures turn the player to the Fire.
describe('Great Olm Douse faces the Fire, as an attack does', () => {
  it('turns toward the Fire it casts at from range, without a step', () => {
    // Walked north to [32, 47], so facing north; the Fire [32, 39] is south.
    const engine = wallWithPlayerAt([32, 40], [32, 47], WATER_STRIKE_RUNES);
    expect(facing(engine)).toBe(1024);
    douse(engine, [32, 39]);
    expect(engine.playerPosition).toEqual([32, 47]);
    expect(facing(engine)).toBe(0);
  });

  it('turns toward a diagonal Fire it uses a watering can on', () => {
    const engine = wallWithPlayerAt([32, 44], [32, 44], [WATERING_CAN_8], 'arceuus');
    playerOf(engine).facing = 0;
    douse(engine, [33, 45]);
    expect(dousedThisTick(engine)).toHaveLength(1);
    expect(facing(engine)).toBe(1280);
  });

  it('faces the Fire every tick it walks to it, rather than its steps, and on a failure', () => {
    // Watering can-less, spell-less: walks from [32, 49] beside the Fire [33, 45], south-south-east.
    const engine = wallWithPlayerAt([32, 44], [32, 49], WATER_STRIKE_RUNES, 'arceuus');
    engine.applyAction({ type: 'npcInteraction', targetId: fireAt(engine, [33, 45]) });
    const steps: [Coordinate, number][] = [];
    for (let t = 0; t < 6; t++) {
      const from = engine.playerPosition;
      engine.advanceTick(from);
      const [x, y] = engine.playerPosition;
      steps.push([[x, y], exactBearing(x - from[0], y - from[1])]);
      expect(facing(engine)).toBe(towardFire(engine, [33, 45]));
      if (chatLinesOf(engine.getLastTickEvents()).some((line) => line.text === DOUSE_FAILED_LINE)) break;
    }
    expect(chebyshevDistance(engine.playerPosition, [33, 45])).toBe(1);
    // Not merely the steps' direction: on some tick the two differ.
    expect(steps.some(([at, stepBearing]) => stepBearing !== exactBearing(33 - at[0], 45 - at[1]))).toBe(true);
  });

  it('keeps the facing after the douse until the player moves, then faces their steps', () => {
    const engine = wallWithPlayerAt([32, 40], [32, 47], WATER_STRIKE_RUNES);
    douse(engine, [31, 39]);
    const towardIt = facing(engine);
    expect(towardIt).toBe(towardFire(engine, [31, 39]));
    engine.advanceTick([32, 47]);
    expect(facing(engine)).toBe(towardIt);
    engine.advanceTick([33, 47]);
    expect(facing(engine)).toBe(1536);
  });

  it('drops an attack for good, and neither waits for nor resets the attack timer', () => {
    const engine = createOlmHazardEngine({ olmSpecials: false }, [35, 44], 32);
    carryItems(engine, WATER_STRIKE_RUNES);
    engine.setEquipment({ weapon: 22323 });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    const nextAttack = () => engine.getState().playerNextAttackTick;
    // Attack until an attack lands on a tick the Fires stand, then douse on the very next tick.
    let attackedOn = -1;
    for (let t = 0; t < 16 && attackedOn < 0; t++) {
      const before = nextAttack();
      engine.advanceTick([35, 44]);
      const fires = engine.getState().npcs.filter((npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID);
      if (nextAttack() !== before && fires.length > 0) attackedOn = engine.currentTick;
    }
    expect(attackedOn).toBeGreaterThan(0);
    const timer = nextAttack();
    expect(timer).toBeGreaterThan(attackedOn + 1);
    const { tick } = douse(engine, [35, 45]);
    // Douses a tick after the attack, inside its attack delay, and leaves the timer as it was.
    expect(tick).toBe(attackedOn + 1);
    expect(dousedThisTick(engine)).toHaveLength(1);
    expect(nextAttack()).toBe(timer);
    expect(engine.getState().attackTarget).toBeNull();
    // No attack resumes on its own (RSProx: 6 of 6 later attacks came on a new Attack click).
    while (engine.currentTick < timer + 2) {
      engine.advanceTick([35, 44]);
      expect(nextAttack()).toBe(timer);
    }
    // Clicked again, it attacks at once: the douse added no delay.
    engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    engine.advanceTick([35, 44]);
    expect(nextAttack()).toBeGreaterThan(timer);
  });
});
