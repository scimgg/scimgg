import { afterEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_PHASE_TWO_NPC_ID,
} from '../../../encounters/verzik/constants';
import { VERZIK_RENDER_CONFIG } from '../../../encounters/verzik/renderConfig';
import { VERZIK_START_KEY, VerzikEncounter } from '../../../encounters/verzik/VerzikEncounter';
import { VerzikSceneCompositor } from '../verzikSceneBuilder';

const priorArena = getArenaConfig();
const priorFallback = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(priorArena, priorFallback));

describe('VerzikSceneCompositor stale cues', () => {
  it("drops the cues a practice jump replaced and keeps the new fight's", () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    const compositor = new VerzikSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    for (let tick = 1; tick <= 6; tick++) engine.advanceTick([32, 20]);
    expect(filterOf()).toBeUndefined();

    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
    engine.advanceTick([32, 20]);
    const afterJump = filterOf()!;
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.pool, 6)).toBe(false);
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.magic, 6)).toBe(false);
    expect(afterJump(VERZIK_PHASE_THREE_SPOTS.magic, 7)).toBe(true);
    // Not Verzik's: another source's graphic is left alone.
    expect(afterJump(1, 6)).toBe(true);
  });

  it('keeps dropping the replaced cues after the jumped-to fight is won', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    const compositor = new VerzikSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    for (let tick = 1; tick <= 6; tick++) engine.advanceTick([32, 20]);
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
    engine.advanceTick([32, 20]);
    engine.setBossHp(0);
    for (let tick = 8; tick <= 30 && engine.getState().encounterOutcome.phase !== 'victory'; tick++) {
      engine.advanceTick([32, 20]);
    }
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
    const afterKill = filterOf()!;
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.pool, 6)).toBe(false);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.magic, 6)).toBe(false);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.magic, 7)).toBe(true);
    expect(afterKill(VERZIK_PHASE_THREE_SPOTS.tornadoImpact, 8)).toBe(true);
  });

  it('keeps every cue through a natural death', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      startPos: [32, 20],
      combatRandom: () => 0.4,
      mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    });
    engine.advanceTick([32, 20]);
    engine.setBossHp(0);
    engine.advanceTick([32, 20]);
    expect(new VerzikSceneCompositor()['encounterEffectFilter'](engine.getState())).toBeUndefined();
  });
});

describe('Verzik head bars', () => {
  it('gives her Phase 2 and Phase 3 forms head bar type 20, as every capture does', () => {
    const headBarTypes = new Map(
      VERZIK_RENDER_CONFIG.preloadNpcTypes?.map(({ npcTypeId, headBarType }) => [npcTypeId, headBarType]),
    );
    expect(headBarTypes.get(VERZIK_PHASE_TWO_NPC_ID)).toBe(20);
    expect(headBarTypes.get(VERZIK_PHASE_THREE_NPC_ID)).toBe(20);
  });
});
