import { describe, expect, it } from 'vitest';
import { getArenaConfig } from '../../../core/constants';
import { findPath } from '../../../core/pathfinder';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { OLM_FIRE_WALL_NPC_ID } from '../../../npcs/olm/constants';
import type { Coordinate } from '../../../types/simulation';
import type { OlmSide } from '../constants';
import { carryItems, createOlmHazardEngine, restoreArenaGlobalsAfterEach, WATER_STRIKE_RUNES } from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const isWalkable = ([x, y]: Coordinate): boolean => getArenaConfig().walkableTiles?.has(`${x},${y}`) === true;
const quietEngine = (side: OlmSide, start: Coordinate) =>
  createOlmHazardEngine({ olmAttacks: false, olmSpecials: false, olmSide: side }, start, 7);

/** A Flame Wall on `start`'s row, blocking: cast, then two ticks standing still. */
function wallAround(side: OlmSide, start: Coordinate): SimulationEngine {
  const engine = quietEngine(side, start);
  engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
  engine.advanceTick(start);
  engine.advanceTick(start);
  return engine;
}

// A diagonal step needs both tiles beside it open (RuneLite `WorldArea.canTravelInDirection`); the
// room's wall beside each Shadow alcove, the NE rock and a blocking wall tile are all solid.
describe('Great Olm arena pathing', () => {
  describe.each([
    // East: the Shadow alcove [27, 40], with the room's wall at [27, 41] and [27, 39].
    { side: 'east', alcove: [27, 40], beside: [28, 40], from: [28, 41], past: [28, 39], corridor: [28, 41] },
    // West: the Shadow alcove [38, 48], with the room's wall at [38, 47] and [38, 49].
    { side: 'west', alcove: [38, 48], beside: [37, 48], from: [37, 47], past: [37, 49], corridor: [37, 47] },
  ] as const)('the $side Shadow alcove', ({ side, alcove, beside, from, past, corridor }) => {
    it('is entered and left only through the floor tile beside it', () => {
      quietEngine(side, [...from]);
      expect(isWalkable([...alcove])).toBe(true);
      expect(findPath([...from], [...alcove])).toEqual([[...beside], [...alcove]]);
      expect(findPath([...alcove], [...from])).toEqual([[...beside], [...from]]);
      expect(findPath([...alcove], [...past])).toEqual([[...beside], [...past]]);
    });

    it('cannot be used to cut round a blocking Flame Wall', () => {
      // The wall's rows are either side of the corridor, the floor tile beside the alcove among them.
      const engine = wallAround(side, [...corridor]);
      expect(isWalkable([...beside])).toBe(false);
      expect(isWalkable([...alcove])).toBe(true);
      // Clicking past the wall: before, the player ran out diagonally through the alcove in one tick.
      for (let t = 0; t < 3; t++) {
        engine.advanceTick([...past]);
        expect(engine.getState().playerPosition[1], `tick ${t}`).toBe(corridor[1]);
      }
    });
  });

  it('never cuts the corner of the NE rock (37, 52)', () => {
    quietEngine('east', [36, 52]);
    expect(isWalkable([37, 52])).toBe(false);
    expect(findPath([36, 52], [37, 51])).toEqual([
      [36, 51],
      [37, 51],
    ]);
    expect(findPath([37, 51], [36, 52])).toEqual([
      [36, 51],
      [36, 52],
    ]);
  });

  it('never cuts the corner of a blocking wall tile onto a doused one', () => {
    const engine = wallAround('east', [32, 44]);
    const fire = (): string | undefined => {
      const npc = engine
        .getState()
        .npcs.find((n) => n.npcTypeId === OLM_FIRE_WALL_NPC_ID && n.position[0] === 32 && n.position[1] === 45);
      return npc?.id;
    };
    engine.advanceTick([32, 44]);
    engine.advanceTick([32, 44]);
    const fireId = fire();
    if (!fireId) throw new Error('No Fire on [32, 45]');
    carryItems(engine, WATER_STRIKE_RUNES);
    engine.applyAction({ type: 'npcInteraction', targetId: fireId });
    engine.advanceTick([32, 44]);
    engine.advanceTick([32, 44]);
    // [32, 45] is open; [31, 45] and [33, 45] beside it still block.
    expect([isWalkable([32, 45]), isWalkable([31, 45]), isWalkable([33, 45])]).toEqual([true, false, false]);
    expect(findPath([31, 44], [32, 45])).toEqual([
      [32, 44],
      [32, 45],
    ]);
    expect(findPath([32, 45], [33, 46])).toEqual([
      [32, 46],
      [33, 46],
    ]);
  });

  it('still steps diagonally across open floor', () => {
    quietEngine('east', [30, 40]);
    expect(findPath([30, 40], [32, 42])).toEqual([
      [31, 41],
      [32, 42],
    ]);
    expect(findPath([35, 47], [33, 45])).toEqual([
      [34, 46],
      [33, 45],
    ]);
  });
});
