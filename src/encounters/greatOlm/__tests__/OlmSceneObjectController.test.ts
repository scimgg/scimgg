import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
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
});
