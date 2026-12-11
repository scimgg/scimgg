import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  OLM_ACID_POOL_LOC_ID,
  OLM_CRYSTAL_BOMB_LOC_ID,
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LARGE_CRYSTALS_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_SMALL_CRYSTALS_LOC_ID,
} from '../../../npcs/olm/constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OlmSceneObjectController } from '../OlmSceneObjectController';

describe('OlmSceneObjectController', () => {
  it('renders active animated LOCs on the active wall and empty pockets on the opposite wall', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(123),
      mechanics: { olmSide: 'east', olmStartPhase: '1' },
      combatSeed: 123,
    });

    const specs = controller.update({
      currentTick: 0,
      interpolatedTick: 0,
      state: engine.getState(),
      terrainHeights: null,
    });

    const byId = new Map(specs.map((spec) => [spec.id, spec]));
    expect(byId.get('olm-wall-east-head')?.data).toMatchObject({
      locId: OLM_HEAD_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 42,
    });
    expect(byId.get('olm-wall-east-left')?.data).toMatchObject({
      locId: OLM_LEFT_CLAW_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 37,
    });
    expect(byId.get('olm-wall-east-right')?.data).toMatchObject({
      locId: OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 47,
    });
    expect(byId.get('olm-wall-west-head')?.data).toMatchObject({
      locId: OLM_HEAD_EMPTY_LOC_ID,
      rotation: 3,
      localX: 20,
      localY: 42,
    });
    expect(byId.get('olm-wall-west-left')?.data?.locId).toBe(OLM_LEFT_CLAW_EMPTY_LOC_ID);
    expect(byId.get('olm-wall-west-right')?.data?.locId).toBe(OLM_RIGHT_CLAW_EMPTY_LOC_ID);
  });

  it('emits Acid Pool (30032), Crystal Burst (30033->30034), and Crystal Bomb (29766) floor LOCs', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });

    const beforeErupt = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
    expect(beforeErupt.some((s) => s.data?.locId === OLM_ACID_POOL_LOC_ID)).toBe(true);
    expect(beforeErupt.some((s) => s.data?.locId === OLM_SMALL_CRYSTALS_LOC_ID)).toBe(true);

    // Crystal Burst erupts from 30033 -> 30034 on tick 4.
    for (let i = 0; i < 4; i++) engine.advanceTick([32, 44]);
    const afterBurst = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
    expect(afterBurst.some((s) => s.data?.locId === OLM_LARGE_CRYSTALS_LOC_ID)).toBe(true);

    // Crystal Bomb lands via distance-scaled projectile (at tick 4 or 5) as 29766.
    const encounterBefore = engine.getState().encounter;
    if (encounterBefore.kind === 'great_olm' && encounterBefore.state.crystalBombs.length === 0) {
      engine.advanceTick([32, 44]);
    }
    const afterBomb = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
    expect(afterBomb.some((s) => s.data?.locId === OLM_CRYSTAL_BOMB_LOC_ID)).toBe(true);
  });
});
