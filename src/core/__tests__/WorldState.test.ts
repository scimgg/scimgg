import { describe, expect, it } from 'vitest';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import type { NpcActor } from '../actors/NpcActor';
import { SimulationEngine } from '../SimulationEngine';
import type { WorldState } from '../WorldState';

function makeWorld(): { engine: SimulationEngine; world: WorldState; base: NpcActor } {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: [31, 25] });
  const world = Reflect.get(engine, 'worldState') as WorldState;
  const base = world.getNpc('yama');
  if (!base) throw new Error('expected the Yama NPC in the encounter world');
  return { engine, world, base };
}

function clone(base: NpcActor, id: string, ownerId?: string): NpcActor {
  return {
    ...base,
    id,
    role: 'npc',
    ...(ownerId === undefined ? {} : { ownerId }),
    history: new Map(),
    combat: { ...base.combat, targetId: null },
  };
}

describe('WorldState player-owned NPCs', () => {
  it('keeps owned NPCs out of getNpcs but in getOwnedNpcs and getAllNpcs, in registration order', () => {
    const { world, base } = makeWorld();
    const thrall = clone(base, 'thrall', 'player');
    const hostile = world.getNpcs().map((npc) => npc.id);
    world.registerNpc(thrall);

    expect(world.getNpcs().map((npc) => npc.id)).toEqual(hostile);
    expect(world.getOwnedNpcs('player').map((npc) => npc.id)).toEqual(['thrall']);
    expect(world.getOwnedNpcs('someone-else')).toEqual([]);
    expect(world.getOwnedNpcs().map((npc) => npc.id)).toEqual(['thrall']);
    expect(world.getAllNpcs().map((npc) => npc.id)).toEqual([...hostile, 'thrall']);
  });

  it('lists an owned NPC in the snapshot with its ownerId, after the hostile ones', () => {
    const { engine, world, base } = makeWorld();
    world.registerNpc(clone(base, 'thrall', 'player'));

    const npcs = engine.getState().npcs;
    expect(npcs[npcs.length - 1]).toMatchObject({ id: 'thrall', ownerId: 'player' });
    expect(npcs[0]?.id).toBe('yama');
    expect(npcs[0]?.ownerId).toBeUndefined();
  });

  it('never picks an owned NPC as the primary NPC when the hostile roster is empty', () => {
    const { engine, world, base } = makeWorld();
    world.removeActor('yama');
    world.registerNpc(clone(base, 'thrall', 'player'));

    const state = engine.getState();
    expect(state.npcs.map((npc) => npc.id)).toEqual(['thrall']);
    expect(state.primaryNpcPosition).toEqual([0, 0]);
  });
});
