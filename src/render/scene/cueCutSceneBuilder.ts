import type { GameEvent } from '../../core/events/types';
import type { NpcSnapshot, SimulationState } from '../../types/simulation';
import type { EncounterEffectFilter } from '../effects/NpcProjectileFlights';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';
import type { RenderContext } from './types';

export interface CueCut {
  /** The fight's own projectile and graphic spot animations: what a cut may drop. Any other effect plays on. */
  readonly spotAnimIds: readonly number[];
  /**
   * The first tick whose cues belong to the fight as it now stands, or undefined with none replaced. A practice jump
   * applied between ticks comes after its tick's cues went out, so it cuts before the next tick.
   */
  readonly cutBeforeTick: (state: SimulationState) => number | undefined;
}

/** Drops the effects of `spotAnimIds` cued before `cutBeforeTick`; undefined, dropping nothing, without a cut. */
export function cueCutFilter(
  spotAnimIds: ReadonlySet<number>,
  cutBeforeTick: number | undefined,
): EncounterEffectFilter | undefined {
  if (cutBeforeTick === undefined) return undefined;
  return (spotAnimId, tick) => tick >= cutBeforeTick || !spotAnimIds.has(spotAnimId);
}

/**
 * The common scene, less what a practice jump replaced: the old fight's effects and clips still playing, and what was
 * drawn of its NPCs. The player and thralls are never touched.
 */
class CueCutSceneCompositor extends SceneCompositor {
  private readonly spotAnimIds: ReadonlySet<number>;
  /** The cut of the last frame built; null before the first. */
  private lastCut: { readonly tick: number | undefined } | null = null;

  constructor(private readonly cut: CueCut) {
    super();
    this.spotAnimIds = new Set(cut.spotAnimIds);
  }

  protected override encounterEffectFilter(state: SimulationState): EncounterEffectFilter | undefined {
    return cueCutFilter(this.spotAnimIds, this.cut.cutBeforeTick(state));
  }

  protected override retainsNpcClip(npc: NpcSnapshot, tick: number, state: SimulationState): boolean {
    const cut = this.cut.cutBeforeTick(state);
    return cut === undefined || tick >= cut || !this.declaredNpcTypeIds.includes(npc.npcTypeId);
  }

  /**
   * A cut still to come means a jump picked on the shown tick, which no history holds yet: on a restored tick, the
   * history's clips on the encounter's NPCs are all the old fight's. Once the cut's tick is recorded, the history ends
   * them itself.
   */
  protected override presentedFromTick(npc: NpcSnapshot, state: SimulationState): number {
    const from = super.presentedFromTick(npc, state);
    const cut = this.cut.cutBeforeTick(state);
    if (cut === undefined || cut <= state.currentTick || !this.declaredNpcTypeIds.includes(npc.npcTypeId)) return from;
    return Math.max(from, cut);
  }

  /**
   * On a live frame with a new cut, removes the drawn NPCs and corpses of the encounter's types, before this frame's
   * NPCs are synced. A jump's own removals only go out with the next tick's events, and the fight can hold on this
   * tick until then, with an NPC under a reused id still in the old one's pose. A second jump on the same tick has the
   * same cut and nothing more to remove, as `retainsNpcClip` starts no old clip on the new NPCs. Replay needs none of
   * this: it poses NPCs from history. A tick live practice was restored on has a history too, but one that ends before
   * a jump picked on it.
   */
  protected override onEncounterEvents(
    _events: GameEvent[],
    { simulationState, replayHistory, restoredPresentation }: RenderContext,
  ): void {
    const viewingReplay = replayHistory !== undefined && restoredPresentation === undefined;
    const last = this.lastCut;
    const tick = this.cut.cutBeforeTick(simulationState);
    this.lastCut = { tick };
    if (viewingReplay || last === null || tick === undefined || tick === last.tick) return;
    this.npcInstanceManager.removePresentationsByNpcType(this.declaredNpcTypeIds);
  }
}

export function createCueCutSceneBuilder(cut: CueCut): SceneBuilderFactory {
  return (options) => configureEncounterScene(new CueCutSceneCompositor(cut), options);
}
