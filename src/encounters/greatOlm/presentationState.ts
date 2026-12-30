import type {
  GreatOlmPublicState,
  OlmHeadPartSnapshot,
  OlmLeftClawSnapshot,
  OlmPartLoc,
  OlmRightClawSnapshot,
} from './snapshot';

type WithOptional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/** The hazards, by the arrays that hold them; each is absent from some recordings. */
type OlmHazardKey =
  | 'acidPools'
  | 'crystalBursts'
  | 'crystalBombs'
  | 'lightningBolts'
  | 'portals'
  | 'fallingCrystals'
  | 'lifeSiphons'
  | 'flameWalls';

/**
 * Olm's state as a recording's frame carries it. Frames from before the specials (`replayVersion` 1 and
 * 2) lack the part LOCs, the Auto-Heal ticks, the special index, every hazard array, the exit crystal's
 * shatter tick and the cue cut; frames from before each element lack that element's fields.
 */
export type RecordedOlmState = Omit<
  WithOptional<GreatOlmPublicState, OlmHazardKey | 'specialIndex' | 'exitCrystalShatterTick' | 'cueCut'>,
  'head' | 'leftClaw' | 'rightClaw'
> & {
  readonly head: WithOptional<OlmHeadPartSnapshot, 'loc'>;
  readonly leftClaw: WithOptional<OlmLeftClawSnapshot, 'loc' | 'autoHealTicks'>;
  readonly rightClaw: WithOptional<OlmRightClawSnapshot, 'loc'>;
};

/** A frame's Olm state as the scene draws it: every part's LOC and every hazard array present. */
export type OlmPresentationState = Omit<
  RecordedOlmState,
  OlmHazardKey | 'exitCrystalShatterTick' | 'cueCut' | 'head' | 'leftClaw' | 'rightClaw'
> &
  Required<Pick<GreatOlmPublicState, OlmHazardKey>> &
  Pick<GreatOlmPublicState, 'exitCrystalShatterTick' | 'cueCut'> & {
    readonly head: RecordedOlmState['head'] & { readonly loc: OlmPartLoc };
    readonly leftClaw: RecordedOlmState['leftClaw'] & { readonly loc: OlmPartLoc };
    readonly rightClaw: RecordedOlmState['rightClaw'] & { readonly loc: OlmPartLoc };
  };

const presented = new WeakMap<RecordedOlmState, OlmPresentationState>();

/**
 * The one place a frame of any Olm recording is read for presentation (scene objects, overlays, cue
 * filter, camera): absent hazards are none, an absent exit tick or cue cut is null, and an absent part
 * LOC is the one the parts' states showed when it was not yet recorded. Memoized per frame.
 */
export function olmPresentationState(state: RecordedOlmState): OlmPresentationState {
  let result = presented.get(state);
  if (!result) {
    result = present(state);
    presented.set(state, result);
  }
  return result;
}

function present(state: RecordedOlmState): OlmPresentationState {
  // Before the part LOCs were recorded, both walls were empty between the head's fall and the rise, and
  // otherwise a hidden part (or a defeated claw) showed its hidden LOC and the rest their active one.
  const wallsEmpty = state.transitionTicks > 0 && state.head.state === 'hidden';
  const partLoc = (hidden: boolean): OlmPartLoc => (wallsEmpty ? 'empty' : hidden ? 'hidden' : 'active');
  const { head, leftClaw, rightClaw } = state;
  return {
    ...state,
    head: { ...head, loc: head.loc ?? partLoc(head.state === 'hidden') },
    leftClaw: {
      ...leftClaw,
      loc: leftClaw.loc ?? partLoc(leftClaw.state === 'hidden' || leftClaw.state === 'defeated'),
    },
    rightClaw: {
      ...rightClaw,
      loc: rightClaw.loc ?? partLoc(rightClaw.state === 'hidden' || rightClaw.state === 'defeated'),
    },
    acidPools: state.acidPools ?? [],
    crystalBursts: state.crystalBursts ?? [],
    crystalBombs: state.crystalBombs ?? [],
    lightningBolts: state.lightningBolts ?? [],
    portals: state.portals ?? [],
    fallingCrystals: state.fallingCrystals ?? [],
    lifeSiphons: state.lifeSiphons ?? [],
    flameWalls: state.flameWalls ?? [],
    exitCrystalShatterTick: state.exitCrystalShatterTick ?? null,
    cueCut: state.cueCut ?? null,
  };
}
