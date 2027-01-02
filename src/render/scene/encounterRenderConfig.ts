import { resolveEncounterMapFootprint } from '../../core/encounters/mapFootprint';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import { baseEncounterKind } from '../../encounters/catalog';
import { encounterRegistry } from '../../encounters/registry';
import { ENCOUNTER_RENDER_CONFIGS } from '../../encounters/renderConfigs';
import type { MapSquareOffsets } from '../../rs/map/mapSquareBlock';
import type { Coordinate, SimulationState } from '../../types/simulation';
import type { TileMarker } from '../../types/tileMarkers';
import type { LocRenderOptions } from '../environment/locRenderOptions';
import type { SceneObjectLocData } from '../graphics/SceneObjectRenderer';
import type { SceneObjectController } from '../graphics/sceneObjectTypes';
import type { AnimPlayMode } from '../npc/animationTypes';
import type { HeadBarType } from '../overlay/headBar';
import type { SceneCutsceneFrame } from './types';

export interface NpcRenderConfig {
  actorId: string;
  npcTypeId: number;
  basePosition: Coordinate;
  size: number;
  deathSeqId: number;
  deathRetentionTicks?: number;
  deathSpotAnimId?: number;
  /** For encounters that can start before the primary actor spawns. */
  snapshotOnly?: boolean;
}

export interface NpcDeathClipRenderConfig {
  seqId: number;
  durationMs?: number;
}

export interface EncounterNpcTypeRenderConfig {
  npcTypeId: number;
  idleSeqId?: number;
  /** Overrides the cache walk seq; -1 drops the walk clip so moving keeps the idle track running. */
  walkSeqId?: number;
  /** See {@link import('../npc/animationTypes').NpcAnimationSet.idlePlayMode}. */
  idlePlayMode?: AnimPlayMode;
  /** Other colors the server draws this type in, by `NpcActor.modelVariant`: each replaces the type's own replacement colors, in order. */
  recolors?: Readonly<Record<string, readonly number[]>>;
  /** See {@link import('../npc/animationTypes').NpcAnimationSet.scriptedIdle}. */
  scriptedIdle?: boolean;
  attackClips?: Record<string, number>;
  /**
   * `attackClips` keys that take the sequence slot whatever is playing, skipping the forced-priority check: a clip the
   * game sets by clearing the NPC's animation first (e.g. a stun's pose), which nothing playing can refuse.
   */
  interruptClips?: readonly string[];
  deathSeqId?: number;
  /**
   * One-shot clip every instance plays from its snapshot `spawnTick`, then returns to its
   * idle/base pose. Derived from the spawn tick rather than cued, so a replay seek lands on
   * the matching frame and an instance first seen after the clip has finished just idles.
   */
  spawnSeqId?: number;
  /**
   * A finished spawn or attack clip holds its last frame until a new clip replaces it or the NPC is removed, instead of returning to the base pose. For an NPC the server removes on the cycle its last clip ends: the live view keeps drawing a snapshot past the tick boundary until the next one lands, and the NPC must not stand back up in its idle (or rest pose) meanwhile.
   */
  holdFinishedClips?: boolean;
  /**
   * Keys of `attackClips` that play on as their cache sequence loops them (`frameStep`: the tail it loops back over, -1 holding the last frame) until a clip that outranks them, or the death clip, replaces them, rather than ending after one play. For a sequence the server sends once and the client keeps looping while the next one is due: between ticks the live view holds a snapshot until the next lands, and a one-play clip would drop the NPC into its idle there. The sequence's `maxLoops` is not modeled, so the encounter must cue the clip that ends one.
   */
  loopingAttackClips?: readonly string[];
  /**
   * The base pose's clock runs on when the pose changes (idle to turn or walk and back) instead of starting the new clip
   * from its first frame. Recorded for the Whisperer's skeletal poses; whether every skeletal NPC does it is unknown.
   */
  keepsBasePhase?: boolean;
  /**
   * Keys of `loopingAttackClips` that play on when they are sent again while they run, instead of starting over
   * (unless the cache sequence's reply mode is 1): simulator playback policy, see `PrimarySpec.continues`. For a
   * loop the server re-sends at an interval that is not its own length (the Doom of Mokhaiotl's charge, volatile
   * earth and slam loops). Any other looping clip starts over each time it is sent.
   */
  resentAttackClipsPlayOn?: readonly string[];
  /**
   * Death clips selected by the dead snapshot's `deathCause`, in place of `deathSeqId`. Each
   * entry's `durationMs` is its corpse retention, as `deathDurationMs` is for the default clip;
   * omit it to retain the corpse for the clip's own length.
   */
  deathClips?: Record<string, NpcDeathClipRenderConfig>;
  /**
   * Corpse retention override in milliseconds. When set, the dying instance is
   * removed after this long instead of the death clip's full frame length.
   * For clips whose trailing frames are a held corpse pose rather than played
   * animation, set this to the true animation length.
   */
  deathDurationMs?: number;
  /**
   * The encounter removes this NPC from its snapshot when its corpse should go (e.g. Inferno's
   * per-species removal delays), so the corpse holds the death clip's last frame until then instead
   * of vanishing when the clip ends. The simulation stays the only source of removal timing; the
   * engine's dead-actor pruning bounds a corpse nothing removes. Overrides `deathDurationMs`.
   */
  holdDeathUntilRemoved?: boolean;
  /**
   * A dead `boss` stays in the snapshot, so it only plays its death clip when this opts in (as a
   * primary NPC always does). For a boss drawn as an ordinary instance, e.g. Inferno's TzKal-Zuk.
   */
  bossDeathAnimationEnabled?: boolean;
  /**
   * Much of the model is out of sight below the ground or water. That part takes clicks over the NPC's own tiles only, not
   * wherever it would show on screen. For NPCs larger than one tile, which are picked by their faces.
   */
  sunken?: true;
  depthBias?: number;
  /** Additional NDC depth offset for the translucent command, relative to whole-model depthBias. */
  transparentDepthBiasOffset?: number;
  /**
   * OSRS height units every instance stands above its tile's ground. The actor height grid is the
   * map's level 0, so an NPC the game draws on a bridge tile's upper level (the client takes an
   * actor's height from level 1 where that tile is bridged) says how far up it is.
   */
  heightOffset?: number;
  /**
   * Model height, in OSRS units, the health bar is drawn above (at +15, as for any NPC), in place of
   * the posed model's top. For a model whose top is static scenery rather than the creature.
   */
  healthBarModelHeight?: number;
  /**
   * The head bar type the server gives this NPC, which sets its health bar's width (`headBar.ts`).
   * Omit for type 0, which the captures show for players and most NPCs whatever their size.
   */
  headBarType?: HeadBarType;
}

export interface PlayerCounter {
  readonly text: string;
  readonly color: string;
}

export type EncounterSceneObjectControllerFactory = () => SceneObjectController<SimulationState, SceneObjectLocData>;

export interface EncounterRenderConfig {
  primaryNpc?: NpcRenderConfig;
  preloadNpcTypes?: EncounterNpcTypeRenderConfig[];
  /** NPC speech visible on the loaded opening frame before the fight advances. */
  openingNpcDialogue?: { readonly actorId: string; readonly text: string };
  /** A number kept beside the user's head, such as a raid room's own clock; null for none. */
  playerCounter?: (state: SimulationState) => PlayerCounter | null;
  /**
   * Tiles the encounter marks on the ground, drawn as the user's own tile markers are and over them, whether or not
   * those are shown. Asked for on every frame: return the same array while nothing on it changed, since its meshes are
   * kept by the list's identity.
   */
  groundMarks?: (state: SimulationState) => TileMarker[];
  /**
   * Declare the projectile and graphic spot animations here. The base scene preloads them and waits
   * for them to settle before presenting a 3D replay frame.
   */
  spotAnimIds?: readonly number[];
  /**
   * Tile cues of these keep the legacy `FLOOR_EFFECT_DEPTH_BIAS` instead of the ground graphic rule
   * (docs/architecture/rendering.md#ground-graphic-depth). Prefer `groundGraphicReceivers` for a floor
   * whose visible top stands above where graphics are placed.
   */
  floorSpotAnimIds?: readonly number[];
  /** Models and sequences loaded directly by the encounter's scene, for cache trimming. */
  animatedModels?: readonly { readonly modelId: number; readonly sequenceIds: readonly number[] }[];
  /**
   * The scene-object LOC sequences whose frame sounds play. Scene objects running any other
   * sequence (cache idles included) stay silent. Frame-sound extraction and cache trimming read it.
   */
  locFrameSoundSeqIds?: readonly number[];
  /**
   * The origin map square (`map[x]_[y]` in the OSRS cache) the terrain mesh is built around.
   * Copied from the core descriptor by {@link getEncounterRenderConfig} so SceneCompositor stays
   * registry-agnostic; an authored config never declares it.
   */
  terrainMapSquare?: { x: number; y: number };
  /** Every square the scene draws (the descriptor footprint's scene block). Omitted: the origin alone. */
  mapSquareOffsets?: MapSquareOffsets;
  /**
   * The footprint's arena squares: the composed actor height grid, 3D tile-space overlays and the
   * hover/destination gates cover these. Omitted: the origin alone.
   */
  arenaMapSquareOffsets?: MapSquareOffsets;
  /**
   * The map level actors stand on (the descriptor's `mapLevel`): the actor height grid is this
   * level's heights, and viewport loc picking reads this level's locs. Omitted: level 0.
   */
  arenaLevel?: number;
  /**
   * Per-encounter loc-render filter, choosing how cache locs (walls, scenery,
   * pillars) around the playable area are clipped. Omit for self-contained
   * arena encounters where the playable area IS the scene (default: clip to
   * `getArenaBounds()` + 5 tiles, level 0 only). For arenas embedded in a
   * larger world scene, select
   * {@link import('../environment/locRenderOptions').FULL_MAP_SQUARE_GROUND_LEVEL}
   * or {@link import('../environment/locRenderOptions').FULL_MAP_SQUARE_ALL_LEVELS}
   * according to the cache planes that belong in the scene.
   */
  locRender?: LocRenderOptions;
  /**
   * Cache LOC IDs that still render visually as static scenery (unlike `locRender.excludedLocIds`)
   * but are omitted from viewport hover, left-click, and right-click interaction because they have
   * no action in the simulator (e.g., Great Olm's anteroom Rope and Tiny storage units).
   */
  nonInteractiveLocIds?: readonly number[];
  /**
   * Cache LOCs that are the floor actors stand on, for an arena whose visible floor is scenery raised
   * above the terrain (`topHeight` units above the LOC's tile). Actors, projectiles and graphics on a
   * tile holding one stand on its top instead of the terrain or bridge surface under it. `onTile` limits an entry to
   * the tiles it accepts (scene tile coordinates).
   */
  floorLocs?: readonly {
    readonly locId: number;
    readonly topHeight: number;
    readonly onTile?: (x: number, y: number) => boolean;
  }[];
  /**
   * LOCs whose visible top stands `clearance` OSRS units above where a ground graphic (`SpotAnimStyle.ground`) on
   * their tile is placed: the floor LOC top or surface it stands on. Such a graphic lifts its floor disc that far to
   * show on the mesh. Actors, projectiles, picking and raised graphics keep their heights. A tile under several takes
   * the largest.
   */
  groundGraphicReceivers?: readonly { readonly locId: number; readonly clearance: number }[];
  /**
   * Stand graphics aimed at a tile on the scene's surface, as projectiles are (a bridge's upper floor where there is
   * one), rather than on the terrain. For an arena whose floor is partly bridge tiles.
   */
  groundGraphicsOnSurface?: boolean;
  /**
   * Another map square drawn in place of the arena's own while `isShown`: the same ground heights and collision under
   * other floor colors and scenery (the Whisperer's Shadow Realm). For an arena of one square.
   */
  alternateArena?: {
    readonly mapSquare: { readonly x: number; readonly y: number };
    readonly isShown: (encounter: EncounterSnapshot) => boolean;
  };
  createSceneObjectController?: EncounterSceneObjectControllerFactory;
  /**
   * What the encounter does to the 3D view at `interpolatedTick` (a camera shake, a fade), or null for nothing:
   * the base scene's `getCutsceneFrame`. A pure function of the state, so live play, a replay and a seek agree.
   */
  cutsceneFrame?: (state: SimulationState, interpolatedTick: number) => SceneCutsceneFrame | null;
}

/** An encounter's authored render config (`ENCOUNTER_RENDER_CONFIGS`): the map footprint is the core descriptor's alone. */
export type AuthoredEncounterRenderConfig = Omit<
  EncounterRenderConfig,
  'terrainMapSquare' | 'mapSquareOffsets' | 'arenaMapSquareOffsets' | 'arenaLevel'
>;

/**
 * Render config per registered encounter kind: the authored config `ENCOUNTER_RENDER_CONFIGS` holds
 * for its base kind (a variant's parent), with the map squares of the kind's core descriptor (none
 * added for a kind without one), so `SceneCompositor` stays registry-agnostic. Undefined for a kind
 * the registry does not run.
 *
 * Built lazily and memoized: it reads the encounter registry, populated at the composition root's
 * own module load (`src/encounters/registry.ts`), so no import order can observe it empty.
 */
const RESOLVED_BY_KIND = new Map<string, EncounterRenderConfig | undefined>();

export function getEncounterRenderConfig(encounterKind: string): EncounterRenderConfig | undefined {
  if (RESOLVED_BY_KIND.has(encounterKind)) return RESOLVED_BY_KIND.get(encounterKind);
  const authored = encounterRegistry.hasKind(encounterKind)
    ? ENCOUNTER_RENDER_CONFIGS.get(baseEncounterKind(encounterKind))
    : undefined;
  const descriptor = authored && encounterRegistry.getDescriptorForKind(encounterKind);
  let resolved: EncounterRenderConfig | undefined = authored;
  if (authored && descriptor) {
    const footprint = resolveEncounterMapFootprint(descriptor);
    resolved = {
      ...authored,
      terrainMapSquare: footprint.origin,
      mapSquareOffsets: footprint.sceneOffsets,
      arenaMapSquareOffsets: footprint.arenaOffsets,
      ...(descriptor.mapLevel === undefined ? {} : { arenaLevel: descriptor.mapLevel }),
    };
  }
  RESOLVED_BY_KIND.set(encounterKind, resolved);
  return resolved;
}

type RegionConfig = Pick<EncounterRenderConfig, 'alternateArena' | 'terrainMapSquare'> | null | undefined;

/** RuneLite's region id of a map square. */
export function mapSquareRegionId({ x, y }: { readonly x: number; readonly y: number }): number {
  return (x << 8) | y;
}

/**
 * The regions a marker may be scoped to (`TileMarker.regionId`): the arena's own, then its `alternateArena`'s.
 * Undefined for an arena that never trades its square, whose markers carry no region.
 */
export function markerRegions(config: RegionConfig): readonly [arena: number, alternate: number] | undefined {
  if (!config?.alternateArena || !config.terrainMapSquare) return undefined;
  return [mapSquareRegionId(config.terrainMapSquare), mapSquareRegionId(config.alternateArena.mapSquare)];
}

/** The one of `markerRegions` that `encounter` shows; undefined where there are none. */
export function shownMarkerRegion(config: RegionConfig, encounter: EncounterSnapshot): number | undefined {
  const regions = markerRegions(config);
  return regions?.[config?.alternateArena?.isShown(encounter) ? 1 : 0];
}

const shownMarkers = new WeakMap<TileMarker[], Map<number, TileMarker[]>>();

/**
 * The markers of the region on screen: all of them, unless the encounter has an `alternateArena`. The same list and
 * region give the same array every time, since the scene reuses its marker meshes by the list's identity: marker lists
 * are replaced, never edited in place.
 */
export function markersInShownRegion(
  markers: TileMarker[],
  config: RegionConfig,
  encounter: EncounterSnapshot,
): TileMarker[] {
  const shown = shownMarkerRegion(config, encounter);
  if (shown === undefined) return markers;
  const byRegion = shownMarkers.get(markers) ?? new Map<number, TileMarker[]>();
  shownMarkers.set(markers, byRegion);
  let inRegion = byRegion.get(shown);
  if (!inRegion) {
    inRegion = markers.filter(({ regionId }) => regionId === undefined || regionId === shown);
    byRegion.set(shown, inRegion);
  }
  return inRegion;
}
