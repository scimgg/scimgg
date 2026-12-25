import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CacheManager } from '../../../cache/CacheManager';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { encounterVisual } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_ATTACK_CLIP, THRALL_KIND_VISUALS, THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import { encounterPresentationModuleForKind } from '../../../encounters/presentationModules';
import { BESIDE_BOSS_TILE } from '../../../encounters/vardorvis/arena';
import { VARDORVIS_SEQS } from '../../../encounters/vardorvis/constants';
import { VARDORVIS_FIGHT_SPOT_ANIM_IDS, VARDORVIS_RENDER_CONFIG } from '../../../encounters/vardorvis/renderConfig';
import { STRANGLE_CLIPS } from '../../../encounters/vardorvis/strangle';
import { TENDRIL_WALL_SPOTANIM_IDS } from '../../../encounters/vardorvis/tendrilWall';
import { VardorvisEncounter } from '../../../encounters/vardorvis/VardorvisEncounter';
import { HEAD_SPOTANIMS } from '../../../npcs/vardorvis/head';
import { VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import {
  IDENTITY_PROJECTION,
  installSyntheticSpotAnims,
  observeScene,
  SCENE_OPTIONS,
  syntheticNpcAssets,
  VIEWPORT,
} from '../../../test/helpers/sceneObservation';
import type { SimulationState } from '../../../types/simulation';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { createCueCutSceneBuilder, cueCutFilter } from '../cueCutSceneBuilder';
import { SceneCompositor } from '../SceneCompositor';

const priorArena = getArenaConfig();
const priorFallback = getArenaAllowUnboundedFallback();
const built: SceneCompositor[] = [];
afterEach(() => {
  for (const scene of built.splice(0)) scene.dispose();
  vi.restoreAllMocks();
  setArenaConfig(priorArena, priorFallback);
});

const NO_CACHE = { cacheManager: null as unknown as CacheManager };

function asCompositor(scene: unknown): SceneCompositor {
  if (!(scene instanceof SceneCompositor)) throw new TypeError('not the common scene');
  built.push(scene);
  return scene;
}

describe('cueCutFilter', () => {
  it("drops the listed effects cued before the cut and keeps the cut tick's and every other effect", () => {
    const keeps = cueCutFilter(new Set([10, 11]), 7);
    expect([6, 7, 8].map((tick) => keeps?.(10, tick))).toEqual([false, true, true]);
    expect(keeps?.(11, 1)).toBe(false);
    expect(keeps?.(99, 1)).toBe(true);
  });

  it('is no filter without a cut', () => {
    expect(cueCutFilter(new Set([10]), undefined)).toBeUndefined();
  });
});

describe('createCueCutSceneBuilder', () => {
  it('reads the cut from the state of each frame', () => {
    let cut: number | undefined;
    const scene = asCompositor(createCueCutSceneBuilder({ spotAnimIds: [10], cutBeforeTick: () => cut })(NO_CACHE));
    const state = {} as SimulationState;
    expect(scene['encounterEffectFilter'](state)).toBeUndefined();
    cut = 4;
    expect(scene['encounterEffectFilter'](state)?.(10, 3)).toBe(false);
    expect(scene['encounterEffectFilter'](state)?.(10, 4)).toBe(true);
  });

  it("drops the cues of the tick a chip follows as soon as it is picked, and plays the jump's own next-tick cues", async () => {
    const engine = new SimulationEngine({
      encounter: new VardorvisEncounter(71),
      mechanics: { infiniteHealth: true },
      combatSeed: 42,
      startPos: BESIDE_BOSS_TILE,
    });
    engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
    const builder = encounterPresentationModuleForKind('vardorvis')?.sceneBuilder;
    if (!builder) throw new TypeError('no scene builder');
    const scene = asCompositor(builder({ ...NO_CACHE, encounterRenderConfig: VARDORVIS_RENDER_CONFIG }));
    const { loader, animation } = syntheticNpcAssets();
    await scene.loadNpc(loader, animation);
    installSyntheticSpotAnims(scene, VARDORVIS_FIGHT_SPOT_ANIM_IDS);
    const draw = (cycle: number, events = engine.getLastTickEvents()) =>
      observeScene(
        scene,
        scene.build(
          {
            speedMultiplier: 1,
            interaction: { hoveredTile: null, targetTile: null },
            options: SCENE_OPTIONS,
            simulationState: engine.getState(),
            events,
            interpolatedTick: engine.currentTick + cycle / 30,
          },
          IDENTITY_PROJECTION,
          VIEWPORT,
        ),
      ).effects.map(({ spotAnimId }) => spotAnimId);
    const headIds = (kind: 'projectile' | 'tell') => Object.values(HEAD_SPOTANIMS).map((ids) => ids[kind]);
    const some = (drawn: readonly number[], ids: readonly number[]) => drawn.some((id) => ids.includes(id));

    engine.setAttackTarget(VARDORVIS_ID);
    const launched = () => engine.getState().npcs.some((npc) => npc.id === `vardorvis_head_${engine.currentTick}`);
    while (!launched()) {
      if (engine.currentTick > 60) throw new Error('no head');
      if (engine.currentTick > 10) engine.setBossHp(1000);
      engine.advanceTick(BESIDE_BOSS_TILE);
      draw(0);
    }
    const drawn = draw(20);
    expect(some(drawn, headIds('projectile'))).toBe(true);
    expect(some(drawn, headIds('tell'))).toBe(true);

    // Picked during that tick, on which the fight then holds: the cues that just went out are the old fight's.
    engine.applyBossHpPreset(699);
    expect(draw(21, [])).toEqual([]);
    expect(draw(29, [])).toEqual([]);

    // The jump's first swing, on the next tick, carries its own first pair.
    engine.advanceTick(BESIDE_BOSS_TILE);
    expect(launched()).toBe(true);
    draw(0);
    const next = draw(20);
    expect(some(next, headIds('projectile'))).toBe(true);
    expect(some(next, headIds('tell'))).toBe(true);
  });

  describe('the drawn NPCs', () => {
    const THRALL_ID = 'thrall-0';
    const HOLD = VARDORVIS_SEQS.strangleHold;

    /** A scene over one held fight whose cut the test sets, he and the player's thrall both under way with a clip. */
    async function heldScene() {
      const engine = new SimulationEngine({ encounter: new VardorvisEncounter(71), startPos: BESIDE_BOSS_TILE });
      const [variant] = THRALL_VARIANTS;
      const thrall = createThrallActor({
        variant,
        position: [BESIDE_BOSS_TILE[0] + 2, BESIDE_BOSS_TILE[1]],
        tick: 0,
        durationTicks: 500,
        ownerId: 'player',
      });
      expect(thrall.id).toBe(THRALL_ID);
      engine['worldState'].registerNpc(thrall);
      for (let tick = 1; tick <= 5; tick++) engine.advanceTick(BESIDE_BOSS_TILE);
      let cut: number | undefined;
      const scene = asCompositor(
        createCueCutSceneBuilder({ spotAnimIds: [], cutBeforeTick: () => cut })({
          ...NO_CACHE,
          encounterRenderConfig: VARDORVIS_RENDER_CONFIG,
        }),
      );
      const { loader, animation } = syntheticNpcAssets();
      await scene.loadNpc(loader, animation);
      const clips = {
        ...encounterVisual({
          animations: [
            { actorId: VARDORVIS_ID, clipId: STRANGLE_CLIPS.hold, delayCycles: 0 },
            { actorId: THRALL_ID, clipId: THRALL_ATTACK_CLIP, delayCycles: 0 },
          ],
          projectiles: [],
          graphics: [],
        }),
        tick: 5,
        eventId: 1000,
      } as GameEvent;
      installSyntheticSpotAnims(scene, VARDORVIS_RENDER_CONFIG.spotAnimIds ?? []);
      const history = { frames: [{ state: engine.getState(), events: [clips] }], throughFrameIndex: 0 };
      const restoredPresentation = { engine, tick: 5, timeMs: 3600, history };
      const draw = (offset: number, cutBeforeTick?: number, restored = false) => {
        cut = cutBeforeTick;
        const { poses } = observeScene(
          scene,
          scene.build(
            {
              speedMultiplier: 1,
              interaction: { hoveredTile: null, targetTile: null },
              options: SCENE_OPTIONS,
              simulationState: engine.getState(),
              events: [clips],
              interpolatedTick: 5 + offset / 30,
              ...(restored && { restoredPresentation }),
            },
            IDENTITY_PROJECTION,
            VIEWPORT,
          ),
        );
        return { boss: poses[PRIMARY_NPC_ACTOR_ID], thrall: poses[THRALL_ID] };
      };
      return { draw, thrallAttack: THRALL_KIND_VISUALS[variant.kind].attackSeqId };
    }

    it("drops the fight's on a new cut and leaves the player's thrall in its clip", async () => {
      const { draw, thrallAttack } = await heldScene();
      expect(draw(3)).toMatchObject({ boss: { seqId: HOLD }, thrall: { seqId: thrallAttack } });
      const after = draw(4, 6);
      expect(after.boss?.seqId).not.toBe(HOLD);
      expect(after.thrall).toEqual({ seqId: thrallAttack, frame: 1 });
    });

    it("drops the fight's on a new cut on a restored tick, on every frame it holds, and keeps the thrall's clip", async () => {
      const { draw, thrallAttack } = await heldScene();
      const before = draw(4, undefined, true);
      expect(before).toMatchObject({ boss: { seqId: HOLD }, thrall: { seqId: thrallAttack } });
      for (let frame = 0; frame < 3; frame++) {
        const after = draw(4, 6, true);
        expect(after.boss?.seqId).not.toBe(HOLD);
        expect(after.thrall).toEqual(before.thrall);
      }
    });

    it('poses a restored tick as its history does when its cut is no newer', async () => {
      const { draw } = await heldScene();
      const uncut = draw(4, undefined, true).boss;
      expect(uncut?.seqId).toBe(HOLD);
      expect((await heldScene()).draw(4, 5, true).boss).toEqual(uncut);
    });

    it("starts the thrall's clip but not the replaced one when both first show with the cut", async () => {
      const { draw, thrallAttack } = await heldScene();
      const first = draw(3, 6);
      expect(first.boss?.seqId).not.toBe(HOLD);
      expect(first.thrall?.seqId).toBe(thrallAttack);
    });

    it('keeps a clip under way in a scene mounted with the cut already set, and when a restart clears it', async () => {
      const { draw } = await heldScene();
      // Cued on the cut's own tick, so it is the new fight's.
      expect(draw(3, 5).boss).toEqual({ seqId: HOLD, frame: 1 });
      expect(draw(6, 5).boss).toEqual({ seqId: HOLD, frame: 2 });
      expect(draw(7).boss).toEqual({ seqId: HOLD, frame: 2 });
    });

    it('keeps his new stance through a second jump on the same tick', async () => {
      const { draw } = await heldScene();
      draw(3);
      const once = draw(4, 6).boss;
      expect(once?.seqId).not.toBe(HOLD);
      expect(draw(4, 6).boss).toEqual(once);
      expect(draw(29, 6).boss?.seqId).not.toBe(HOLD);
    });
  });

  it("leaves the Tendril wall's graphics out of the cut, as a jump keeps the wall", () => {
    for (const id of TENDRIL_WALL_SPOTANIM_IDS) expect(VARDORVIS_FIGHT_SPOT_ANIM_IDS).not.toContain(id);
  });
});
