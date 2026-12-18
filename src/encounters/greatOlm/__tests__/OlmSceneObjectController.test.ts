import { describe, expect, it } from 'vitest';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  OLM_ACID_POOL_LOC_ID,
  OLM_CHEST_CRYSTAL_LOC_ID,
  OLM_CRYSTAL_BOMB_LOC_ID,
  OLM_EXIT_CRYSTAL_LOC_ID,
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LARGE_CRYSTALS_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_HIDDEN_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_HIDDEN_LOC_ID,
  OLM_SMALL_CRYSTALS_LOC_ID,
} from '../../../npcs/olm/constants';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../../render/effects/spotAnimRenderPolicy';
import { OlmSceneObjectController } from '../OlmSceneObjectController';
import { RisenOlmEncounter, restoreArenaGlobalsAfterEach } from './olmTestHelpers';
import { asReplayVersion1Frame } from './recordedOlmFrames';

restoreArenaGlobalsAfterEach();

describe('OlmSceneObjectController', () => {
  it('renders active animated LOCs on the active wall and empty pockets on the opposite wall', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(123),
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

  it('emits Crystal Burst (30033->30034) and Crystal Bomb (29766) floor LOCs', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });

    const beforeErupt = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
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

    // The Crystal Bomb (29766) shows once its lob lands, by cast + 5 for the farthest tile, until it
    // detonates at cast + 11.
    const bombLocsAt = (tick: number) => {
      while (engine.getState().currentTick < tick) engine.advanceTick([32, 44]);
      return controller
        .update({
          currentTick: engine.getState().currentTick,
          interpolatedTick: engine.getState().currentTick,
          state: engine.getState(),
          terrainHeights: null,
        })
        .filter((s) => s.data?.locId === OLM_CRYSTAL_BOMB_LOC_ID);
    };
    expect(bombLocsAt(5)).toHaveLength(1);
    expect(bombLocsAt(10)).toHaveLength(1);
    expect(bombLocsAt(11)).toHaveLength(0);
  });

  it("shows an erupting burst's large crystals over a later burst's warning on its tile", () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    // Two practice bursts on the player's tile a tick apart: the first erupts on tick 4, the second on 5.
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    engine.advanceTick([32, 44]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    const burstsAt = (tick: number) => {
      while (engine.getState().currentTick < tick) engine.advanceTick([32, 44]);
      const state = engine.getState();
      const specs = controller.update({
        currentTick: state.currentTick,
        interpolatedTick: state.currentTick,
        state,
        terrainHeights: null,
      });
      expect(new Set(specs.map((spec) => spec.id)).size).toBe(specs.length);
      return specs.filter((spec) => spec.id.startsWith('olm-cburst-')).map((spec) => [spec.id, spec.data?.locId]);
    };
    expect(burstsAt(4)).toEqual([['olm-cburst-32-44', OLM_LARGE_CRYSTALS_LOC_ID]]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    expect(state.encounter.state.crystalBursts.map((burst) => burst.erupted)).toEqual([true, false]);
    expect(burstsAt(5)).toEqual([['olm-cburst-32-44', OLM_LARGE_CRYSTALS_LOC_ID]]);
  });

  it('shows one Crystal Bomb and one acid pool per tile', () => {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      mechanics: { olmSide: 'west', olmStartPhase: '1' },
    });
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const twice = [
      { x: 32, y: 44, ticksRemaining: 5 },
      { x: 32, y: 44, ticksRemaining: 2 },
    ];
    const specs = new OlmSceneObjectController().update({
      currentTick: state.currentTick,
      interpolatedTick: state.currentTick,
      state: {
        ...state,
        encounter: { ...state.encounter, state: { ...state.encounter.state, crystalBombs: twice, acidPools: twice } },
      },
      terrainHeights: null,
    });
    expect(specs.filter((spec) => spec.data?.locId === OLM_CRYSTAL_BOMB_LOC_ID).map((spec) => spec.id)).toEqual([
      'olm-cbomb-32-44',
    ]);
    expect(specs.filter((spec) => spec.data?.locId === OLM_ACID_POOL_LOC_ID).map((spec) => spec.id)).toEqual([
      'olm-acid-32-44',
    ]);
  });

  it('places Acid Pool (30032) LOCs unrotated on the floor from the tick after a drip starts', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    const acidPools = () =>
      controller
        .update({
          currentTick: engine.getState().currentTick,
          interpolatedTick: engine.getState().currentTick,
          state: engine.getState(),
          terrainHeights: null,
        })
        .filter((s) => s.data?.locId === OLM_ACID_POOL_LOC_ID);

    const placed = () => acidPools().map((s) => [s.data?.localX, s.data?.localY, s.data?.rotation, s.classification]);

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    expect(placed()).toEqual([]);
    engine.advanceTick([32, 44]);
    expect(placed()).toEqual([[32, 44, 0, 'groundDecal']]);
    // The same tie-break as Duke's pools of this LOC (floorDepthBias.cache.test.ts).
    expect(acidPools()[0]?.style).toEqual({ depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS });
    // A step east is pooled on the next tick.
    engine.advanceTick([33, 44]);
    expect(placed()).toEqual([[32, 44, 0, 'groundDecal']]);
    engine.advanceTick([33, 44]);
    expect(placed()).toEqual([
      [32, 44, 0, 'groundDecal'],
      [33, 44, 0, 'groundDecal'],
    ]);
  });

  it('renders a frame from a recording made before the Acid phase, which lacks its fields', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { acidPools, acidDripTicks, element, ...older } = state.encounter.state;
    expect(acidPools).toHaveLength(1);

    const specs = controller.update({
      currentTick: state.currentTick,
      interpolatedTick: state.currentTick,
      state: { ...state, encounter: { ...state.encounter, state: older } },
      terrainHeights: null,
    });
    expect(specs.some((spec) => spec.id === 'olm-wall-west-head')).toBe(true);
    expect(specs.filter((spec) => spec.data?.locId === OLM_ACID_POOL_LOC_ID)).toEqual([]);
  });

  it('renders a frame from a recording made before the Flame phase, which lacks its fields', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { flameWalls, burnTicksRemaining, ...older } = state.encounter.state;
    expect(flameWalls).toHaveLength(1);
    expect(burnTicksRemaining).toBe(0);

    const specs = controller.update({
      currentTick: state.currentTick,
      interpolatedTick: state.currentTick,
      state: { ...state, encounter: { ...state.encounter, state: older } },
      terrainHeights: null,
    });
    expect(specs.some((spec) => spec.id === 'olm-wall-west-head')).toBe(true);
  });

  it('renders a frame from a recording made before the Crystal phase, which lacks its fields', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
    for (let t = 0; t < 5; t++) engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { crystalBombs, ...older } = state.encounter.state;
    expect(crystalBombs).toHaveLength(1);
    const bombLocs = (frame: typeof state) =>
      controller
        .update({
          currentTick: state.currentTick,
          interpolatedTick: state.currentTick,
          state: frame,
          terrainHeights: null,
        })
        .filter((spec) => spec.data?.locId === OLM_CRYSTAL_BOMB_LOC_ID);
    expect(bombLocs(state)).toHaveLength(1);
    expect(bombLocs({ ...state, encounter: { ...state.encounter, state: older } })).toEqual([]);
  });

  describe('a frame from a replayVersion 1 or 2 recording, before the specials', () => {
    const frameAt = () => {
      const engine = new SimulationEngine({
        encounter: new RisenOlmEncounter(123),
        mechanics: { olmSide: 'east', olmStartPhase: '1' },
        combatSeed: 123,
      });
      engine.advanceTick([32, 44]);
      return engine.getState();
    };
    const wallOf = (frame: ReturnType<typeof frameAt>) => {
      const specs = new OlmSceneObjectController().update({
        currentTick: frame.currentTick,
        interpolatedTick: frame.currentTick,
        state: frame,
        terrainHeights: null,
      });
      return Object.fromEntries(
        specs.map((spec) => [spec.id, [spec.data?.locId, spec.data?.seqId, spec.data?.animationStartTick]]),
      );
    };

    it('shows the parts its states imply, the exit crystal and no hazards', () => {
      const current = frameAt();
      if (!isGreatOlmSnapshot(current.encounter)) throw new Error('not a Great Olm snapshot');
      const { head, leftClaw, rightClaw } = current.encounter.state;
      expect(wallOf(asReplayVersion1Frame(current))).toEqual({
        'olm-wall-west-head': [OLM_HEAD_EMPTY_LOC_ID, -1, undefined],
        'olm-wall-west-left': [OLM_LEFT_CLAW_EMPTY_LOC_ID, -1, undefined],
        'olm-wall-west-right': [OLM_RIGHT_CLAW_EMPTY_LOC_ID, -1, undefined],
        'olm-wall-east-head': [OLM_HEAD_ACTIVE_LOC_ID, head.seqId, head.seqStartTick],
        'olm-wall-east-left': [OLM_LEFT_CLAW_ACTIVE_LOC_ID, leftClaw.seqId, leftClaw.seqStartTick],
        'olm-wall-east-right': [OLM_RIGHT_CLAW_ACTIVE_LOC_ID, rightClaw.seqId, rightClaw.seqStartTick],
        'olm-exit-crystal': [OLM_EXIT_CRYSTAL_LOC_ID, -1, undefined],
        'olm-chest': [OLM_CHEST_CRYSTAL_LOC_ID, -1, undefined],
      });
    });

    it("shows a defeated claw's hidden LOC, and empty walls between the fall and the rise", () => {
      const current = frameAt();
      if (!isGreatOlmSnapshot(current.encounter)) throw new Error('not a Great Olm snapshot');
      const { leftClaw, rightClaw } = current.encounter.state;
      const defeated = wallOf(
        asReplayVersion1Frame(current, (v1) => ({
          ...v1,
          leftClaw: { ...v1.leftClaw, state: 'defeated' },
          rightClaw: { ...v1.rightClaw, state: 'hidden' },
        })),
      );
      expect(defeated['olm-wall-east-left']).toEqual([
        OLM_LEFT_CLAW_HIDDEN_LOC_ID,
        leftClaw.seqId,
        leftClaw.seqStartTick,
      ]);
      expect(defeated['olm-wall-east-right']).toEqual([
        OLM_RIGHT_CLAW_HIDDEN_LOC_ID,
        rightClaw.seqId,
        rightClaw.seqStartTick,
      ]);

      const betweenWalls = wallOf(
        asReplayVersion1Frame(current, (v1) => ({ ...v1, transitionTicks: 10, head: { ...v1.head, state: 'hidden' } })),
      );
      expect(betweenWalls['olm-wall-east-head']).toEqual([OLM_HEAD_EMPTY_LOC_ID, -1, undefined]);
      expect(betweenWalls['olm-wall-east-left']).toEqual([OLM_LEFT_CLAW_EMPTY_LOC_ID, -1, undefined]);
      expect(betweenWalls['olm-wall-east-right']).toEqual([OLM_RIGHT_CLAW_EMPTY_LOC_ID, -1, undefined]);
    });
  });
});
