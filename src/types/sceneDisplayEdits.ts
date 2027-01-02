import { type HiddenGroundObjects, NO_HIDDEN_GROUND_OBJECTS } from './groundObjects';

/**
 * What plugins change in how the scene is drawn, and nothing else: LOCs left undrawn,
 * projectile spotanims drawn as others, hitpoints written over NPCs and the encounter's flashes left out. Collision, line of sight, timing and the replayed state
 * never read it. An encounter's plugin builds it (for example `vardorvisDisplayEdits`) and the general ones add
 * theirs (`withLowDetail`), so the scene needs no knowledge of which encounter or plugin asked.
 */
export interface SceneDisplayEdits {
  /** LOC ids whose placements are not drawn or offered in menus; they still block as before. */
  readonly hiddenLocIds: ReadonlySet<number>;
  /** LOC ids whose footprints are outlined on the floor, drawn or not (`SceneCompositor`). */
  readonly outlinedLocIds: ReadonlySet<number>;
  /** Projectile spotanim id to the spotanim drawn on its flight instead. */
  readonly projectileSpotAnims: ReadonlyMap<number, number>;
  /** NPC types whose current hitpoints are written over them while their health bar is drawn. */
  readonly hpTextNpcTypeIds: ReadonlySet<number>;
  /** The map's ground objects not drawn or offered in menus. */
  readonly hiddenGroundObjects: HiddenGroundObjects;
  /** Draws every texture at half its size, as RuneLite's Low Detail does. */
  readonly simplifyTextures: boolean;
  /** The encounter's on-screen interface (`EncounterPresentationModule.interfaceOverlay`) leaves out the light it flashes over the view. */
  readonly hideScreenFlash: boolean;
}

const NO_IDS: ReadonlySet<number> = new Set();

export const NO_SCENE_DISPLAY_EDITS: SceneDisplayEdits = {
  hiddenLocIds: NO_IDS,
  outlinedLocIds: NO_IDS,
  projectileSpotAnims: new Map(),
  hpTextNpcTypeIds: NO_IDS,
  hiddenGroundObjects: NO_HIDDEN_GROUND_OBJECTS,
  simplifyTextures: false,
  hideScreenFlash: false,
};

/** `edits` with what Low Detail and Ground Object Hider add; `edits` itself while they add nothing. */
export function withLowDetail(
  edits: SceneDisplayEdits,
  hiddenGroundObjects: HiddenGroundObjects,
  simplifyTextures: boolean,
): SceneDisplayEdits {
  if (hiddenGroundObjects === NO_HIDDEN_GROUND_OBJECTS && !simplifyTextures) return edits;
  return { ...edits, hiddenGroundObjects, simplifyTextures };
}

const unions = new WeakMap<ReadonlySet<number>, WeakMap<ReadonlySet<number>, ReadonlySet<number>>>();

/**
 * The LOC ids neither `pillars` nor `edits` lets draw: one of them as given when the other hides
 * nothing, else their union memoised on the two sets, so the set object holds while the choice
 * does (`LocRenderer.setHiddenLocIds`).
 */
export function hiddenSceneLocIds(
  pillars: ReadonlySet<number>,
  edits: SceneDisplayEdits | null | undefined,
): ReadonlySet<number> {
  const hidden = edits?.hiddenLocIds ?? NO_IDS;
  if (hidden.size === 0) return pillars;
  if (pillars.size === 0) return hidden;
  let byHidden = unions.get(pillars);
  if (!byHidden) {
    byHidden = new WeakMap();
    unions.set(pillars, byHidden);
  }
  let union = byHidden.get(hidden);
  if (!union) {
    union = new Set([...pillars, ...hidden]);
    byHidden.set(hidden, union);
  }
  return union;
}
