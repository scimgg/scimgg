import { describe, expect, it, vi } from 'vitest';
import type { Coordinate } from '../../types/simulation';
import type { NpcActor } from '../actors/NpcActor';
import { TickEvents } from '../events/TickEvents';
import { standardNpcCombatMove } from '../npcCombatMovement';
import { createNpcStepOccupancyPredicate } from '../npcOccupancy';
import type { NpcDefinitionContext } from '../npcs/types';
import { WorldState } from '../WorldState';
import { PURSUIT_SLIDE_CASES, type PursuitSlideCase } from './fixtures/npcPursuitSlideCapture';

function makeNpc(id: string, position: Coordinate, size: number, attackRange = 1): NpcActor {
  return {
    id,
    kind: 'npc',
    alive: true,
    position: [...position],
    previousPosition: [...position],
    facing: 0,
    size,
    vitals: { hp: 100, maxHp: 100 },
    npcTypeId: 1,
    archetypeId: 'test',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange,
      attackStyle: 'melee',
      nextActionTick: 100,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

/** The mover's turn in a world holding the case's occupants, with placements reconciled as the engine does. */
function moverTurn(testCase: PursuitSlideCase, withOthers: boolean) {
  const { mover } = testCase;
  const world = new WorldState();
  const actor = makeNpc('mover', mover.from, mover.size, mover.attackRange);
  // A size-1 occupant on the player's start-of-tick tile: the pursuit reads only its tile and footprint.
  const target = makeNpc('target', testCase.player, 1);
  actor.combat.targetId = target.id;
  world.actors.set(actor.id, actor);
  world.actors.set(target.id, target);
  if (withOthers) {
    testCase.others.forEach((other, index) => {
      const occupant = makeNpc(`other-${index}`, other.position, other.size);
      world.actors.set(occupant.id, occupant);
    });
  }
  world.occupancy.reconcile(world.actors.values());
  const context: NpcDefinitionContext = {
    tick: 10,
    world,
    random: vi.fn(() => 0),
    tickEvents: new TickEvents(),
    spawnNpc: vi.fn(),
    despawnNpc: vi.fn(),
    logEvent: vi.fn(),
  };
  return { requests: standardNpcCombatMove(actor, context), world, context };
}

describe('captured pursuit past an NPC blocking the diagonal', () => {
  it.each(PURSUIT_SLIDE_CASES)('$name ($capture:$mover.line, tick $tick)', (testCase) => {
    const { mover } = testCase;

    const { requests, world, context } = moverTurn(testCase, true);

    // The diagonal is refused by entity flags, and the mover takes the captured cardinal rather than stalling.
    const canEnter = createNpcStepOccupancyPredicate(world.occupancy);
    expect(canEnter(mover.from, mover.diagonal, mover.size)).toBe(false);
    expect(requests).toEqual([{ npcId: 'mover', path: [mover.to] }]);
    expect(context.random).not.toHaveBeenCalled();
  });

  it.each(PURSUIT_SLIDE_CASES)('$name: takes the diagonal once the other NPCs are gone', (testCase) => {
    const { requests } = moverTurn(testCase, false);

    expect(requests).toEqual([{ npcId: 'mover', path: [testCase.mover.diagonal] }]);
  });

  it('takes X before Y when both cardinals are free (inferno-waves-69-zuk-packet-data.txt:16178)', () => {
    const testCase = PURSUIT_SLIDE_CASES.find((candidate) => candidate.tick === 939);
    if (!testCase) throw new TypeError('Missing the both-cardinals-free case');
    const { from, size, diagonal } = testCase.mover;

    const { requests, world } = moverTurn(testCase, true);

    const canEnter = createNpcStepOccupancyPredicate(world.occupancy);
    expect(canEnter(from, [diagonal[0], from[1]], size)).toBe(true);
    expect(canEnter(from, [from[0], diagonal[1]], size)).toBe(true);
    expect(requests).toEqual([{ npcId: 'mover', path: [[diagonal[0], from[1]]] }]);
  });
});
