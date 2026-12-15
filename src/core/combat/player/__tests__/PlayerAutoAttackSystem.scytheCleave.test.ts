import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyStats } from '../../../../types/equipmentStats';
import type { NpcActor } from '../../../actors/NpcActor';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../constants';
import type { EncounterEngineRules } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { COLOSSEUM_SCYTHE_CLEAVES, COLOSSEUM_SCYTHE_LARGE_PRIMARIES } from './fixtures/scytheCleaveColosseumCapture';
import { baselineNpc, baselinePlayer } from './playerAttackActors';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
const PLAYER_TILE = [10, 5] as const;
afterEach(() => setArenaConfig(arena, unbounded));

function swing(npcs: readonly NpcActor[], encounterRules?: EncounterEngineRules, weapon = 22325) {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const player = baselinePlayer({
    position: [...PLAYER_TILE],
    equipment: { weapon },
    equipmentStats: { ...createEmptyStats(), attackSlash: 125, meleeStrength: 75, attackSpeed: 5 },
    selectedAttackStyleIndex: 1,
    attackTarget: 'primary',
  });
  const world = new WorldState();
  world.tick = 10;
  world.actors.set(player.id, player);
  for (const npc of npcs) world.registerNpc(npc);
  const tickEvents = new TickEvents();
  tickEvents.setTick(world.tick);
  const combatSystem = new CombatSystem();
  processPlayerAutoAttack(player, {
    world,
    tickEvents,
    combatSystem,
    infiniteHealth: true,
    combatSupplies: player.combatSupplies,
    onDamageApplied: () => {},
    ...(encounterRules === undefined ? {} : { encounterRules }),
    random: () => 0.999,
  });
  const attacks = tickEvents.flush().filter((event) => event.type === 'attack_started');
  const hits = world.pendingHits.map(({ targetId, rolledDamage, accuracySucceeded, impactTick }) => ({
    targetId,
    rolledDamage,
    accuracySucceeded,
    impactTick,
  }));
  return { attacks, hits, world, combatSystem };
}

function accurateNpc(id: string, position: [number, number], size = 1): NpcActor {
  const npc = baselineNpc(id, position, { size });
  npc.formulaStats = { ...npc.formulaStats!, alwaysAccuratePlayerHit: true };
  return npc;
}

describe('Scythe cleave', () => {
  it.each(COLOSSEUM_SCYTHE_CLEAVES)('cleaves a flanking $secondary once from the shaman', (capture) => {
    const [x, y] = PLAYER_TILE;
    const { hits } = swing([
      accurateNpc('primary', [x + capture.primaryOffset[0], y + capture.primaryOffset[1]]),
      accurateNpc(
        capture.secondary,
        [x + capture.secondaryOffset[0], y + capture.secondaryOffset[1]],
        capture.secondarySize,
      ),
    ]);
    // The fixture pins the hit distribution. The harness rolls at the damage caps.
    expect(hits.map((hit) => [hit.targetId, hit.rolledDamage])).toEqual([
      ['primary', 24],
      [capture.secondary, 12],
    ]);
  });

  it.each(COLOSSEUM_SCYTHE_LARGE_PRIMARIES)('keeps all three hits on the captured primary with $matchup', (capture) => {
    const [x, y] = PLAYER_TILE;
    const { hits } = swing([
      accurateNpc('primary', [x + capture.primaryOffset[0], y + capture.primaryOffset[1]], 3),
      accurateNpc('secondary', [x + capture.secondaryOffset[0], y + capture.secondaryOffset[1]], 3),
    ]);
    expect(hits.map((hit) => [hit.targetId, hit.rolledDamage])).toEqual([
      ['primary', 24],
      ['primary', 12],
      ['primary', 6],
    ]);
  });

  // The max-hit splat (hitsplat 43) judges each of the three hits against its own maximum: a capped
  // swing shows three (the captures' `43:40 43:20 43:10`). The maxima ride the queue to impact.
  it("carries each hit's own maximum from launch to its impact, each a max-hit splat at its cap", () => {
    const [x, y] = PLAYER_TILE;
    const capture = COLOSSEUM_SCYTHE_LARGE_PRIMARIES[0];
    const { world, combatSystem } = swing([
      accurateNpc('primary', [x + capture.primaryOffset[0], y + capture.primaryOffset[1]], 3),
      accurateNpc('secondary', [x + capture.secondaryOffset[0], y + capture.secondaryOffset[1]], 3),
    ]);
    expect(world.pendingHits.map((hit) => [hit.rolledDamage, hit.maxDamage])).toEqual([
      [24, 24],
      [12, 12],
      [6, 6],
    ]);

    world.tick = Math.max(...world.pendingHits.map((hit) => hit.impactTick));
    const events = new TickEvents();
    combatSystem.processPendingHits(world, { events }, 'npc');
    expect(
      events.flush().flatMap((event) => (event.type === 'hitsplat_spawned' ? [[event.amount, event.maxHit]] : [])),
    ).toEqual([
      [24, true],
      [12, true],
      [6, true],
    ]);
  });

  it.each([22325, 25736])('swings %i once into a three-wide row using the swing-wide damage caps', (weapon) => {
    const { attacks, hits } = swing(
      [
        accurateNpc('primary', [10, 6]),
        accurateNpc('west', [9, 6]),
        accurateNpc('east', [11, 6]),
        accurateNpc('stacked', [10, 6]),
        accurateNpc('behind', [10, 4]),
      ],
      undefined,
      weapon,
    );
    expect(attacks).toHaveLength(1);
    expect(hits).toEqual([
      { targetId: 'primary', rolledDamage: 24, accuracySucceeded: true, impactTick: 11 },
      { targetId: 'west', rolledDamage: 12, accuracySucceeded: true, impactTick: 11 },
      { targetId: 'east', rolledDamage: 6, accuracySucceeded: true, impactTick: 11 },
    ]);
  });

  it('prioritizes the first row and checks each secondary against encounter targeting rules', () => {
    const { hits } = swing(
      [
        accurateNpc('primary', [10, 6], 3),
        { ...accurateNpc('dead', [10, 6]), alive: false },
        accurateNpc('refused', [11, 6]),
        accurateNpc('deep', [10, 7]),
        accurateNpc('outside', [9, 7]),
        accurateNpc('front', [9, 6]),
      ],
      { validateAttack: (_kind, targetId) => (targetId === 'refused' ? false : null) },
    );
    expect(hits.map((hit) => hit.targetId)).toEqual(['primary', 'front', 'deep']);
  });

  it('rolls a secondary even when the primary misses', () => {
    const { hits } = swing([baselineNpc('primary', [10, 6]), accurateNpc('secondary', [11, 6])]);
    expect(hits.map((hit) => [hit.targetId, hit.accuracySucceeded, hit.rolledDamage])).toEqual([
      ['primary', false, 0],
      ['secondary', true, 12],
    ]);
  });

  it('uses the remaining slot on a flanking NPC when the primary has two hits', () => {
    const { hits } = swing([accurateNpc('primary', [10, 6], 2), accurateNpc('secondary', [9, 6])]);
    expect(hits.filter((hit) => hit.targetId === 'primary').map((hit) => hit.rolledDamage)).toEqual([24, 12]);
    expect(hits.filter((hit) => hit.targetId === 'secondary').map((hit) => hit.rolledDamage)).toEqual([6]);
  });

  it('keeps the normal size-based hits in single combat', () => {
    const { hits } = swing([accurateNpc('primary', [10, 6], 2), accurateNpc('other', [10, 6], 2)], {
      multiCombat: false,
    });
    expect(hits.map((hit) => [hit.targetId, hit.rolledDamage])).toEqual([
      ['primary', 24],
      ['primary', 12],
    ]);
  });
});
