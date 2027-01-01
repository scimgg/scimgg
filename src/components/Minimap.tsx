import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useReplayFrameStore, useReplayPreviewFrame } from '../contexts/ReplayFrameContext';
import { useReplayPresentation, useReportMinimapZoom } from '../contexts/ReplayPresentationContext';
import type { ActorId } from '../core/actors/types';
import { getArenaTileExtent } from '../core/encounters/mapFootprint';
import type { ReplayClickType } from '../core/ReplayRecorder';
import { DEFAULT_COMPACT_ORBS_POSITION, type UIPosition } from '../hooks/usePersistedSettings';
import { isLayoutKeyHeld } from '../input/holdKeys';
import {
  OSM_COMPASS_MASK,
  OSM_COMPASS_RING_HIDDEN,
  OSM_MAP_COMPASS_FRAME,
  OSM_MAP_CONTAINER,
  OSM_MAP_CONTAINER_HIDDEN,
  OSM_MAP_MINIMAP,
  OSM_ORBS_ORIGIN,
  OSM_XP_ORB,
  OSM_XP_ORB_HIDDEN,
} from '../layout/osmClientLayout';
import type { OsmFrame } from '../layout/osmFrame';
import {
  FIXED_MINIMAP_BLOCK,
  FIXED_MINIMAP_BLOCK_RECT,
  FIXED_MINIMAP_EDGE_LEFT,
  FIXED_MINIMAP_EDGE_RIGHT,
  FIXED_MINIMAP_FRAME_ORIGIN,
  FIXED_MINIMAP_ORBS_ORIGIN,
  FIXED_MINIMAP_STRIP_BOTTOM,
  FIXED_XP_ORB,
  type Rect,
  scaleRect,
} from '../layout/osrsClientLayout';
import { CLIENT_CYCLES_PER_TICK, CLIENT_TICK_MS } from '../render/core/animation';
import { isPartnerPresentAt } from '../render/core/partnerTimeline';
import { NO_MOVEMENT_BLOCK, PlayerMotion, type PlayerMotionClock } from '../render/core/playerMotion';
import { type PlayerMotionFacts, partnerMotionFacts, userMotionFacts } from '../render/core/playerMotionFacts';
import { getReplayPresentation } from '../render/core/replayPresentation';
import { isNpcStandingAt } from '../render/npc/npcStanding';
import { MINIMAP, MOBILE } from '../resourcePack';
import type { ArenaBounds } from '../rs/collision/WalkabilityAnalyzer';
import type { OverlayTypeLoader, UnderlayTypeLoader } from '../rs/config/flotype/FloTypeLoader';
import type { NpcTypeLoader } from '../rs/config/npctype/NpcTypeLoader';
import { MAP_SQUARE_SIZE, type MapLoader, type MapSquareData } from '../rs/map/MapLoader';
import { getMapSquareBlock, type MapSquareBlockEntry, mapSquareFromLevel } from '../rs/map/mapSquareBlock';
import type { TextureLoader } from '../rs/texture/TextureLoader';
import {
  type CompactOrbId,
  type CompactOrbsLayout,
  DEFAULT_COMPACT_ORBS_LAYOUT,
  DEFAULT_COMPACT_ORBS_ORDER,
} from '../types/compactOrbs';
import type { MenuEntrySwapControls } from '../types/menuEntrySwaps';
import { OSRS_TICK_MS, type SimulationState } from '../types/simulation';
import { animationFrames } from '../util/animationFrames';
import { log } from '../util/Logger';
import { DraggablePanel } from './DraggablePanel';
import { MinimapOrbs } from './MinimapOrbs';
import {
  COMPACT_ORBS_GEOMETRY,
  FIXED_ORBS_GEOMETRY,
  MOBILE_ORBS_GEOMETRY,
  MOBILE_ORBS_HIDDEN_GEOMETRY,
} from './minimapOrbGeometry';
import { blendUnderlays, buildOverlayMinimapHsls, computeTileLights, drawMapSquareTerrain } from './minimapTerrain';
import { PackImage } from './PackImage';
import { PixelSprite } from './PixelSprite';
import { useTooltip, useTooltipScale } from './Tooltip';
import { HoverHintButton } from './ui/HoverHintControl';

interface MinimapProps {
  simulationState: SimulationState;
  mapLoader?: MapLoader;
  underlayLoader?: UnderlayTypeLoader;
  overlayLoader?: OverlayTypeLoader;
  textureLoader?: TextureLoader;
  npcTypeLoader?: NpcTypeLoader;
  minimapNpcDotUrl?: string;
  /** The encounter's origin map square: simulation tile (0, 0) is its south-west corner. */
  mapSquare?: { x: number; y: number };
  /**
   * The squares the minimap draws, relative to `mapSquare`: the encounter footprint's arena block.
   * Default: the origin square alone.
   */
  arenaBlock?: readonly MapSquareBlockEntry[];
  /** The map level whose terrain is drawn: the encounter's arena level. Default: level 0. */
  mapLevel?: number;
  /** Initial camera yaw for first render. Use the imperative handle for updates. */
  initialCameraYaw?: number;
  speedMultiplier?: number;
  arenaBounds?: ArenaBounds | null;
  hasSpecialAttack: boolean;
  /** See `MinimapOrbsProps.soulreaperStacks`. */
  soulreaperStacks?: number;
  isQuickPrayerActive?: boolean;
  /** Client-predicted prayer activity, including inputs still crossing the lag buffer. */
  hasPredictedPrayer?: boolean;
  isRunEnabled?: boolean;
  isSpecialAttackActive?: boolean;
  pendingSpecialAttackToggles?: number;
  prayerEnabled?: boolean;
  prayerFlickOrbEnabled?: boolean;
  prayerFlickAlwaysOn?: boolean;
  onQuickPrayerToggle?: () => void;
  onQuickPrayerSetup?: () => void;
  /** Menu Entry Swapper, while it is on. */
  menuEntrySwaps?: MenuEntrySwapControls;
  onRunToggle: () => void;
  onSpecialAttackToggle: () => void;
  xpDropsEnabled?: boolean;
  onXpDropsToggle?: () => void;
  onReplayCursorClick?: (clientX: number, clientY: number, type: ReplayClickType, nowMs?: number) => void;
  panelPosition?: UIPosition;
  onPanelPositionChange?: (position: UIPosition) => void;
  viewportWidth?: number;
  viewportHeight?: number;
  exclusionRects?: Array<{ left: number; top: number; right: number; bottom: number }>;
  /** Suppresses layout drags. Set in fixed layout, where the minimap is pinned to the frame. */
  locked?: boolean;
  fixedLayout?: boolean;
  /**
   * Mobile layout: the map container's CSS rect in the viewport, already snapped in
   * gameframe space. Pins the minimap there, in the mobile client's own surround and
   * orbs; Compact Orbs does not apply, exactly as in fixed.
   */
  mobileContainer?: { readonly frame: OsmFrame; readonly rect: Rect; readonly minimapHidden?: boolean };
  onCompassClick?: () => void;
  /**
   * Compact Orbs plugin: hide the minimap, compass and frame, and pack the
   * four orbs into a compact block. See src/types/compactOrbs.ts.
   *
   * The hidden parts stay MOUNTED (display: none) rather than unmounting.
   * The wheel-zoom listener and the terrain paint are both bound once, to the
   * nodes they find on mount; unmounting them on toggle left the remounted
   * minimap blank with dead wheel zoom.
   */
  compactOrbs?: boolean;
  compactOrbsLayout?: CompactOrbsLayout;
  compactOrbsOrder?: readonly CompactOrbId[];
}

/** Imperative handle for direct DOM updates (bypasses React re-renders). */
export interface MinimapHandle {
  setCameraYaw(yaw: number): void;
}

const MINIMAP_FRAME_WIDTH = 182;
const MINIMAP_FRAME_HEIGHT = 166;
// Frame opening (transparent span): x=[24,175] y=[8,159], diameter=152, center≈(99.5, 83.5).
// Clip slightly larger than measured opening to fully fill the frame.
const MINIMAP_CLIP_SIZE = 154;
const MINIMAP_CLIP_TOP = 7;
const MINIMAP_CLIP_RIGHT = 6;
// Map-circle offset from the frame sprite's OWN left edge, so the clip follows
// the frame wherever a layout places it.
const MINIMAP_CLIP_LEFT = MINIMAP_FRAME_WIDTH - MINIMAP_CLIP_RIGHT - MINIMAP_CLIP_SIZE;
const COMPASS_SIZE = 51;
const COMPASS_CLIP_SIZE = 37;
const ORBS_OVERFLOW_LEFT = 62;
const COMPASS_CLIP_LEFT = 4;
const COMPASS_CLIP_TOP = 4;
const TOTAL_WIDTH = ORBS_OVERFLOW_LEFT + MINIMAP_FRAME_WIDTH;
const TOTAL_HEIGHT = MINIMAP_FRAME_HEIGHT;

/**
 * Fixed mode uses the client's own minimap surround (sprite 1182), which is
 * smaller than the resizable one and shows the map and compass through
 * different holes.
 *
 * Openings are the cache's rects for interface group 548, re-expressed relative
 * to the frame sprite: the map mask (component 22) sits at (54,5) in the
 * 249-wide container and the frame (component 23) at x=29, so the map shows
 * through at (25,5) over 145x151; the compass mask (component 21) at (29,0)
 * over 32x33 lands at (0,0).
 *
 * The frame paints over the map, so the clip may overfill the opening — but only
 * up to the frame's own bounds, since past those there is no stone to hide it.
 * 148 is the largest circle that stays inside 172x156 when centered on the
 * opening, and it covers the circular hole the art actually leaves.
 */
const FIXED_FRAME_WIDTH = 172;
const FIXED_FRAME_HEIGHT = 156;
const FIXED_MAP_OPENING = { x: 25, y: 5, width: 145, height: 151 };
const FIXED_MAP_CLIP_SIZE = 148;
const FIXED_MAP_CLIP_LEFT = Math.round(FIXED_MAP_OPENING.x + FIXED_MAP_OPENING.width / 2 - FIXED_MAP_CLIP_SIZE / 2);
const FIXED_MAP_CLIP_TOP = Math.round(FIXED_MAP_OPENING.y + FIXED_MAP_OPENING.height / 2 - FIXED_MAP_CLIP_SIZE / 2);
const FIXED_COMPASS_CLIP_SIZE = 33;
const FIXED_COMPASS_CLIP_LEFT = 0;
const FIXED_COMPASS_CLIP_TOP = 0;

const DEFAULT_MAP_SQUARE = { x: 23, y: 157 };
const ORIGIN_SQUARE_BLOCK = getMapSquareBlock();
/** Backing pixels per tile, on every axis and in every square. */
const TILE_SCALE = 4;
/** Backing pixels along one map square's side; the aperture shows this much at CSS scale 1. */
const SQUARE_CANVAS_SIZE = MAP_SQUARE_SIZE * TILE_SCALE;

/**
 * The terrain bitmap's layout: the arena squares composed north up into one raster covering the
 * arena rectangle from tile (0, 0), each square at its own pixel origin; squares outside the block
 * stay black.
 */
export interface MinimapRaster {
  /** Identifies the footprint, so a load for a previous encounter cannot paint this one. */
  readonly key: string;
  readonly origin: { readonly x: number; readonly y: number };
  readonly squares: readonly MapSquareBlockEntry[];
  /** Rows of tiles, for flipping north up. */
  readonly tileHeight: number;
  /** Backing pixels. */
  readonly width: number;
  readonly height: number;
}

/** `squares` is an arena block, whose south-west square is the origin (`resolveEncounterMapFootprint`). */
export function resolveMinimapRaster(
  origin: { readonly x: number; readonly y: number },
  squares: readonly MapSquareBlockEntry[],
): MinimapRaster {
  const extent = getArenaTileExtent(squares);
  return {
    key: `${origin.x},${origin.y}:${squares.map(({ dx, dy }) => `${dx},${dy}`).join(';')}`,
    origin,
    squares,
    tileHeight: extent.height,
    width: extent.width * TILE_SCALE,
    height: extent.height * TILE_SCALE,
  };
}

/** The backing-pixel column and row of a square's north-west corner (`drawMapSquareTerrain`'s origin). */
export function minimapSquarePixelOrigin(raster: MinimapRaster, square: MapSquareBlockEntry): { x: number; y: number } {
  return {
    x: square.tileOffsetX * TILE_SCALE,
    y: (raster.tileHeight - square.tileOffsetY - MAP_SQUARE_SIZE) * TILE_SCALE,
  };
}

/** The backing-pixel center of simulation tile (x, y), north up; fractional tiles move it smoothly. */
export function minimapCanvasPoint(raster: MinimapRaster, x: number, y: number): { x: number; y: number } {
  return {
    x: x * TILE_SCALE + TILE_SCALE / 2,
    y: (raster.tileHeight - 1 - y) * TILE_SCALE + TILE_SCALE / 2,
  };
}

/**
 * The terrain canvas's CSS transform: the player's tile at the aperture center, `osrsZoom` CSS px
 * per tile, rotated by `yaw` about the player. The canvas is laid out at `clipSize / 256` CSS px per
 * backing pixel (one square fills the aperture), so a taller or wider raster extends past it
 * instead of being squeezed into it.
 */
export function minimapTerrainTransform(
  raster: MinimapRaster,
  playerX: number,
  playerY: number,
  yaw: number,
  osrsZoom: number,
  clipSize: number,
): { transform: string; transformOrigin: string } {
  const player = minimapCanvasPoint(raster, playerX, playerY);
  const cssPerPixel = clipSize / SQUARE_CANVAS_SIZE;
  const translateX = clipSize / 2 - player.x * cssPerPixel;
  const translateY = clipSize / 2 - player.y * cssPerPixel;
  const scale = minimapCssScale(osrsZoom, clipSize);
  return {
    transform: `translate(${translateX}px, ${translateY}px) scale(${scale}) rotate(${yaw}deg)`,
    transformOrigin: `${(player.x / raster.width) * 100}% ${(player.y / raster.height) * 100}%`,
  };
}

/**
 * Where an actor's dot sits in the aperture, in CSS px from its top-left, for the player drawn at
 * (playerX, playerY): the same tile spacing and rotation as {@link minimapTerrainTransform}, so the
 * dot stays over the actor's terrain. Null outside the circular aperture.
 */
export function minimapDotPosition(
  actor: { readonly position: readonly [number, number]; readonly size: number },
  playerX: number,
  playerY: number,
  yaw: number,
  osrsZoom: number,
  clipSize: number,
): { x: number; y: number } | null {
  const dtx = actor.position[0] + actor.size / 2 - playerX - 0.5;
  const dty = actor.position[1] + actor.size / 2 - playerY - 0.5;
  // Screen delta (Y flipped: +Y tile = up = -Y screen)
  const screenDx = dtx * osrsZoom;
  const screenDy = -dty * osrsZoom;
  const yawRad = (yaw * Math.PI) / 180;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const rx = screenDx * cosY - screenDy * sinY;
  const ry = screenDx * sinY + screenDy * cosY;
  const clipRadius = clipSize / 2;
  if (rx * rx + ry * ry > clipRadius * clipRadius) return null;
  return { x: clipRadius + rx, y: clipRadius + ry };
}

/** Each raster square's map data, for the raster `key` it was loaded for. */
interface LoadedMinimapSquares {
  readonly key: string;
  readonly squares: readonly (MapSquareData | null)[];
}

// OSRS minimap zoom: 2 (most zoomed out) to 8 (most zoomed in), default 4. Held in
// those units, not CSS scale, because the aperture differs per layout (154 resizable,
// 148 fixed) and only `minimapCssScale` knows which one the canvas is laid out in.
/** Seeds both `Minimap`'s own zoom and the value App records before one is reported. */
export const DEFAULT_MINIMAP_ZOOM = 4;
const MIN_MINIMAP_ZOOM = 2;
const MAX_MINIMAP_ZOOM = 8;
const MINIMAP_ZOOM_FACTOR = 0.5;

/** CSS scale that puts `osrsZoom` px per tile on a `clipSize`-wide aperture. */
export function minimapCssScale(osrsZoom: number, clipSize: number): number {
  return (osrsZoom * SQUARE_CANVAS_SIZE) / (TILE_SCALE * clipSize);
}

/**
 * Exported so the layout-key bypass and zoom-clamping math can be unit-tested
 * without a full Minimap render (which requires a heavy `SimulationState` mock).
 *
 * With the Adjust layout key held → no-op. The event bubbles up to DraggablePanel's window-level
 * listener, which reads it as the global UI-scale gesture.
 */
/** Stable identity, so an inert wheel handler does not rebind the listener every render. */
const NO_ZOOM_CHANGE = () => {};

/**
 * The zoom to draw at: the recording's while replaying one that carries it, the viewer's
 * otherwise. Clamped rather than trusted — the replay format bounds this generously so raising
 * MAX_MINIMAP_ZOOM cannot invalidate existing recordings, which leaves a replay free to
 * carry a zoom this build has no transform math for.
 *
 * An ABSENT recorded zoom falls back to the viewer's own, NOT to the default: that is the
 * optional-field rule in src/core/replayPresentation.ts.
 */
export function resolveMinimapZoom(replayZoom: number | undefined, ownZoom: number): number {
  if (replayZoom === undefined) return ownZoom;
  return Math.max(MIN_MINIMAP_ZOOM, Math.min(MAX_MINIMAP_ZOOM, replayZoom));
}

export function createMinimapWheelHandler(
  setMinimapZoom: (updater: (prev: number) => number) => void,
): (e: WheelEvent) => void {
  return (e: WheelEvent) => {
    if (isLayoutKeyHeld(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setMinimapZoom((prev) => {
      const delta = e.deltaY > 0 ? -MINIMAP_ZOOM_FACTOR : MINIMAP_ZOOM_FACTOR;
      return Math.max(MIN_MINIMAP_ZOOM, Math.min(MAX_MINIMAP_ZOOM, prev + delta));
    });
  };
}

/** The game's NPC dot (sprite 511) in white: its player dot (512) is the same shape. */
const PLAYER_DOT_FILTER = 'grayscale(1) brightness(1.08)';

/** An NPC's yellow dot, or another player's white one under it, hidden until the frame loop places it. */
function MinimapDot({
  kind,
  spriteUrl,
  dotRef,
}: {
  kind: 'npc' | 'player';
  spriteUrl: string | undefined;
  dotRef: (element: HTMLElement | null) => void;
}) {
  const isPlayer = kind === 'player';
  const style = { position: 'absolute', pointerEvents: 'none', zIndex: isPlayer ? 1 : 2, display: 'none' } as const;
  return spriteUrl ? (
    <img
      crossOrigin="anonymous"
      ref={dotRef}
      src={spriteUrl}
      alt=""
      data-minimap-dot={kind}
      style={{
        ...style,
        imageRendering: 'pixelated',
        transform: 'translate(-50%, -50%)',
        filter: isPlayer ? PLAYER_DOT_FILTER : undefined,
      }}
    />
  ) : (
    <div
      ref={dotRef}
      data-minimap-dot={kind}
      style={{
        ...style,
        width: 5,
        height: 5,
        marginLeft: -2.5,
        marginTop: -2.5,
        backgroundColor: isPlayer ? '#ffffff' : '#ffff00',
        transform: 'rotate(45deg)',
      }}
    />
  );
}

/**
 * A dot for every NPC the game maps and every partner in the tick shown, `elements` holding each by actor
 * for the frame loop to place. A component of its own, so a dragged seek bar re-renders the dots alone.
 */
function MinimapDots({
  simulationState,
  npcTypeLoader,
  spriteUrl,
  elements,
}: {
  simulationState: SimulationState;
  npcTypeLoader: NpcTypeLoader | undefined;
  spriteUrl: string | undefined;
  elements: Map<ActorId, HTMLElement>;
}) {
  const npcTypeEligibilityRef = useRef(new Map<number, boolean>());
  const npcTypeEligibilityLoaderRef = useRef(npcTypeLoader);
  const state = useReplayPreviewFrame()?.state ?? simulationState;

  if (npcTypeEligibilityLoaderRef.current !== npcTypeLoader) {
    npcTypeEligibilityLoaderRef.current = npcTypeLoader;
    npcTypeEligibilityRef.current.clear();
  }

  // A queued death keeps its dot while it stands at 0 HP; every dead NPC loses it as its death animation starts.
  const npcs = state.npcs.filter((npc) => {
    if (!isNpcStandingAt(npc, state.currentTick * CLIENT_CYCLES_PER_TICK)) return false;
    if (!npcTypeLoader) return true;

    const cachedEligibility = npcTypeEligibilityRef.current.get(npc.npcTypeId);
    if (cachedEligibility !== undefined) return cachedEligibility;

    try {
      const npcType = npcTypeLoader.load(npc.npcTypeId);
      const isEligible = npcType.drawMapDot && npcType.isInteractable;
      npcTypeEligibilityRef.current.set(npc.npcTypeId, isEligible);
      return isEligible;
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      log.debug('UI', `Failed to load minimap NPC type ${npc.npcTypeId}`, error);
      npcTypeEligibilityRef.current.set(npc.npcTypeId, false);
      return false;
    }
  });

  const partners = (state.partners ?? []).filter((partner) =>
    isPartnerPresentAt(partner, state.currentTick * CLIENT_CYCLES_PER_TICK, state.encounter),
  );

  const dotRef = (actorId: ActorId) => (element: HTMLElement | null) => {
    if (element) elements.set(actorId, element);
    else elements.delete(actorId);
  };

  return (
    <>
      {partners.map(({ id }) => (
        <MinimapDot key={id} kind="player" spriteUrl={spriteUrl} dotRef={dotRef(id)} />
      ))}
      {npcs.map(({ id }) => (
        <MinimapDot key={id} kind="npc" spriteUrl={spriteUrl} dotRef={dotRef(id)} />
      ))}
    </>
  );
}

export const Minimap = forwardRef<MinimapHandle, MinimapProps>(function Minimap(
  {
    simulationState,
    mapLoader,
    underlayLoader,
    overlayLoader,
    textureLoader,
    npcTypeLoader,
    minimapNpcDotUrl,
    mapSquare,
    arenaBlock = ORIGIN_SQUARE_BLOCK,
    mapLevel = 0,
    initialCameraYaw = 180,
    speedMultiplier = 1,
    arenaBounds,
    hasSpecialAttack,
    soulreaperStacks,
    isQuickPrayerActive,
    hasPredictedPrayer,
    isRunEnabled,
    isSpecialAttackActive,
    pendingSpecialAttackToggles,
    onQuickPrayerToggle,
    onQuickPrayerSetup,
    menuEntrySwaps,
    onRunToggle,
    onSpecialAttackToggle,
    xpDropsEnabled = true,
    onXpDropsToggle,
    onReplayCursorClick,
    panelPosition,
    onPanelPositionChange,
    viewportWidth,
    viewportHeight,
    exclusionRects,
    locked,
    fixedLayout = false,
    mobileContainer,
    onCompassClick,
    compactOrbs = false,
    compactOrbsLayout = DEFAULT_COMPACT_ORBS_LAYOUT,
    compactOrbsOrder = DEFAULT_COMPACT_ORBS_ORDER,
    prayerEnabled = false,
    prayerFlickOrbEnabled = false,
    prayerFlickAlwaysOn = false,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const compassRef = useRef<HTMLCanvasElement>(null);
  const dotRefs = useRef(new Map<ActorId, HTMLElement>());
  const cameraYawRef = useRef(initialCameraYaw);
  const minimapZoomRef = useRef(DEFAULT_MINIMAP_ZOOM);
  const mapClipSizeRef = useRef(MINIMAP_CLIP_SIZE);
  const playerMotionRef = useRef<PlayerMotion>(null!);
  playerMotionRef.current ??= new PlayerMotion(userMotionFacts(simulationState), simulationState.currentTick);
  const partnerMotionsRef = useRef(new Map<ActorId, PlayerMotion>());
  /** Where the last frame drew the user, for a camera turn between frames. */
  const drawnPlayerRef = useRef<readonly [number, number]>(simulationState.playerPosition);
  const lastObservedTickRef = useRef<number>(simulationState.currentTick);
  const speedMultiplierRef = useRef<number>(speedMultiplier);
  const animationFrameRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(animationFrames.clock.now());
  const simulationStateRef = useRef(simulationState);
  const arenaBoundsRef = useRef(arenaBounds);
  const [loadedSquares, setLoadedSquares] = useState<LoadedMinimapSquares | null>(null);
  const [ownMinimapZoom, setMinimapZoom] = useState(DEFAULT_MINIMAP_ZOOM);
  const [xpOrbHovered, setXpOrbHovered] = useState(false);
  const { setScale: setUiScale } = useTooltip();
  const uiScale = useTooltipScale();
  const replayFrameStore = useReplayFrameStore();
  const replayPresentation = useReplayPresentation();
  const reportMinimapZoom = useReportMinimapZoom();
  // Reports what the VIEWER owns, never the override, for the same reason `GamePanel`
  // reports its own modes: recording the override back would leave each replay seeding
  // the zoom of the next recording.
  useEffect(() => {
    reportMinimapZoom(ownMinimapZoom);
  }, [reportMinimapZoom, ownMinimapZoom]);

  const originX = (mapSquare ?? DEFAULT_MAP_SQUARE).x;
  const originY = (mapSquare ?? DEFAULT_MAP_SQUARE).y;
  const raster = useMemo(
    () => resolveMinimapRaster({ x: originX, y: originY }, arenaBlock),
    [originX, originY, arenaBlock],
  );
  const rasterRef = useRef(raster);
  rasterRef.current = raster;
  // Fixed draws a smaller surround with a smaller opening, and the canvas fills
  // whichever one is mounted. Every px-per-tile and centering term below is derived
  // from this rather than from the resizable aperture.
  const mapClipSize = fixedLayout ? FIXED_MAP_CLIP_SIZE : MINIMAP_CLIP_SIZE;
  mapClipSizeRef.current = mapClipSize;
  const replayMinimapZoom = replayPresentation?.variants.minimapZoom;
  const minimapZoom = resolveMinimapZoom(replayMinimapZoom, ownMinimapZoom);
  minimapZoomRef.current = minimapZoom;
  speedMultiplierRef.current = speedMultiplier;
  simulationStateRef.current = simulationState;
  arenaBoundsRef.current = arenaBounds;

  const clampPlayerToArena = useCallback((x: number, y: number) => {
    const bounds = arenaBoundsRef.current;
    if (!bounds) {
      return [x, y] as const;
    }
    let clampedX = x;
    let clampedY = y;
    if (clampedX < bounds.minX) clampedX = bounds.minX;
    else if (clampedX > bounds.maxX) clampedX = bounds.maxX;
    if (clampedY < bounds.minY) clampedY = bounds.minY;
    else if (clampedY > bounds.maxY) clampedY = bounds.maxY;
    return [clampedX, clampedY] as const;
  }, []);

  const applyMinimapTransforms = useCallback(
    (playerX: number, playerY: number, yaw: number, osrsZoom: number, clipSize: number) => {
      const { transform, transformOrigin } = minimapTerrainTransform(
        rasterRef.current,
        playerX,
        playerY,
        yaw,
        osrsZoom,
        clipSize,
      );
      if (canvasRef.current) {
        canvasRef.current.style.transform = transform;
        canvasRef.current.style.transformOrigin = transformOrigin;
      }
    },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      setCameraYaw(yaw: number) {
        cameraYawRef.current = yaw;
        if (compassRef.current) {
          compassRef.current.style.transform = `rotate(${yaw}deg)`;
        }
        const zoom = minimapZoomRef.current;
        const [visualX, visualY] = clampPlayerToArena(...drawnPlayerRef.current);
        applyMinimapTransforms(visualX, visualY, yaw, zoom, mapClipSizeRef.current);
      },
    }),
    [applyMinimapTransforms, clampPlayerToArena],
  );

  // Inert while a replay owns the zoom: the override masks the write, so scrolling here
  // would only reappear as a changed minimap the moment playback ended.
  const handleMinimapWheel = useMemo(
    () => createMinimapWheelHandler(replayMinimapZoom === undefined ? setMinimapZoom : NO_ZOOM_CHANGE),
    [replayMinimapZoom],
  );

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    container.addEventListener('wheel', handleMinimapWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleMinimapWheel);
  }, [handleMinimapWheel]);

  const blendedUnderlayHsls = useMemo(
    () =>
      loadedSquares?.squares.map((data) =>
        data && underlayLoader ? blendUnderlays(data, underlayLoader, mapLevel) : null,
      ) ?? [],
    [loadedSquares, underlayLoader, mapLevel],
  );

  const tileLights = useMemo(
    () => loadedSquares?.squares.map((data) => (data ? computeTileLights(data, mapLevel) : null)) ?? [],
    [loadedSquares, mapLevel],
  );

  const overlayHslMap = useMemo(
    () => (overlayLoader ? buildOverlayMinimapHsls(overlayLoader, textureLoader) : new Map<number, number>()),
    [overlayLoader, textureLoader],
  );

  useEffect(() => {
    if (!mapLoader) return;

    let active = true;

    const { key, origin, squares } = raster;
    const loadData = async () => {
      try {
        const loaded = await Promise.all(
          squares.map(async ({ dx, dy, sourceLevel }) =>
            mapSquareFromLevel(await mapLoader.loadMapSquare(origin.x + dx, origin.y + dy), sourceLevel),
          ),
        );
        if (active) {
          setLoadedSquares({ key, squares: loaded });
        }
      } catch (error) {
        log.error('UI', 'Failed to load minimap data:', error);
      }
    };

    loadData();

    return () => {
      active = false;
    };
  }, [mapLoader, raster]);

  // Rasterized once per footprint or load, never per tick: the frame loop only moves the canvas.
  const terrainImageData = useMemo(() => {
    // A load for the previous footprint is not this map.
    if (loadedSquares?.key !== raster.key) return null;
    if (!loadedSquares.squares.some((data) => data !== null)) return null;

    const imgData = new ImageData(raster.width, raster.height);
    const pixels = new Uint32Array(imgData.data.buffer);

    const level = mapLevel;

    raster.squares.forEach((square, index) => {
      const mapData = loadedSquares.squares[index];
      if (!mapData) return;
      const pixelOrigin = minimapSquarePixelOrigin(raster, square);
      drawMapSquareTerrain(
        {
          pixels,
          width: raster.width,
          height: raster.height,
          tileScale: TILE_SCALE,
          originX: pixelOrigin.x,
          originY: pixelOrigin.y,
        },
        mapData,
        blendedUnderlayHsls[index] ?? null,
        tileLights[index] ?? null,
        overlayHslMap,
        level,
      );
    });

    return imgData;
  }, [raster, loadedSquares, blendedUnderlayHsls, tileLights, overlayHslMap, mapLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (terrainImageData) {
      ctx.putImageData(terrainImageData, 0, 0);
    } else {
      const { width, height } = raster;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let px = 0; px <= width; px += 8 * TILE_SCALE) {
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
      }
      for (let px = 0; px <= height; px += 8 * TILE_SCALE) {
        ctx.moveTo(0, px);
        ctx.lineTo(width, px);
      }
      ctx.stroke();
    }
  }, [terrainImageData, raster]);

  useEffect(() => {
    const render = () => {
      const now = animationFrames.clock.now();
      const deltaTime = Math.min(now - lastFrameTimeRef.current, 50);
      lastFrameTimeRef.current = now;

      // In a replay, the frame and playhead the 3D view shows, so a held replay holds the map. The store
      // drops its history as the replay ends; until React follows, the map shows the last tick it was given.
      const recorded = replayFrameStore?.getSnapshot();
      const replay = recorded?.history?.length
        ? getReplayPresentation(recorded, { frameIndex: -1, state: simulationStateRef.current, events: [] })
        : undefined;
      const state = replay?.state ?? simulationStateRef.current;
      const tickDelta = state.currentTick - lastObservedTickRef.current;
      // Live play after a replay does not walk on from it.
      lastObservedTickRef.current = replay ? Number.NEGATIVE_INFINITY : state.currentTick;
      // Live, the minimap reads only the state: a displayed tick's steps start when it arrives.
      const clock: PlayerMotionClock = {
        currentTick: state.currentTick,
        timelineKey: 'minimap',
        // Across skipped ticks there is no route to draw, so players are placed as on a paused frame.
        paused: tickDelta < 0 || tickDelta > 1,
        tickProgress: replay?.tickProgress ?? 0,
        tickIntervalMs: OSRS_TICK_MS / speedMultiplierRef.current,
        deltaMs: deltaTime,
        speedMultiplier: speedMultiplierRef.current,
        replay: replay && {
          frameIndex: replay.frameIndex,
          seekRevision: replayFrameStore?.getSeekRevision() ?? 0,
        },
      };
      // Clips draw no body here, so none holds a player's steps back.
      const move = (motion: PlayerMotion, facts: PlayerMotionFacts) =>
        motion.advance(clock, facts, NO_MOVEMENT_BLOCK).visual.position;

      drawnPlayerRef.current = move(playerMotionRef.current, userMotionFacts(state));
      const [visualX, visualY] = clampPlayerToArena(...drawnPlayerRef.current);
      const clipSize = mapClipSizeRef.current;
      applyMinimapTransforms(visualX, visualY, cameraYawRef.current, minimapZoomRef.current, clipSize);

      // In a replay, the scene's own clock, so a dot goes with its body.
      const cycle = replay ? replay.timeMs / CLIENT_TICK_MS : state.currentTick * CLIENT_CYCLES_PER_TICK;
      const placeDot = (actorId: ActorId, actor: { position: readonly [number, number]; size: number } | null) => {
        const element = dotRefs.current.get(actorId);
        if (!element) return;
        const dot =
          actor && minimapDotPosition(actor, visualX, visualY, cameraYawRef.current, minimapZoomRef.current, clipSize);
        element.style.display = dot ? '' : 'none';
        if (!dot) return;
        element.style.left = `${dot.x}px`;
        element.style.top = `${dot.y}px`;
      };
      for (const npc of state.npcs) placeDot(npc.id, isNpcStandingAt(npc, cycle) ? npc : null);

      const partners = state.partners ?? [];
      const partnerMotions = partnerMotionsRef.current;
      for (const id of partnerMotions.keys())
        if (!partners.some((partner) => partner.id === id)) partnerMotions.delete(id);
      for (const partner of partners) {
        const facts = partnerMotionFacts(partner);
        const motion = partnerMotions.get(partner.id) ?? new PlayerMotion(facts, state.currentTick);
        partnerMotions.set(partner.id, motion);
        const position = clampPlayerToArena(...move(motion, facts));
        placeDot(partner.id, isPartnerPresentAt(partner, cycle, state.encounter) ? { position, size: 1 } : null);
      }
      animationFrameRef.current = animationFrames.request(render);
    };

    animationFrameRef.current = animationFrames.request(render);
    return () => animationFrames.cancel(animationFrameRef.current);
  }, [applyMinimapTransforms, clampPlayerToArena, replayFrameStore]);

  const [initialPlayerX, initialPlayerY] = clampPlayerToArena(
    simulationState.playerPosition[0],
    simulationState.playerPosition[1],
  );
  const { transform: initialTransform, transformOrigin: initialTransformOrigin } = minimapTerrainTransform(
    raster,
    initialPlayerX,
    initialPlayerY,
    cameraYawRef.current,
    minimapZoom,
    mapClipSize,
  );

  const compactGeometry = COMPACT_ORBS_GEOMETRY[compactOrbsLayout];
  const isMobileLayout = mobileContainer !== undefined;
  // Both pinned layouts ignore Compact Orbs: their blocks are sized by the client frame
  // rather than by the orbs.
  const mobileMinimapHidden = mobileContainer?.minimapHidden ?? false;
  const pinnedLayout = fixedLayout || isMobileLayout;
  const effectiveCompactOrbs = compactOrbs && !pinnedLayout;
  // Fixed's block is a fixed-size slice of the right-hand column, so it cannot
  // shrink to a Compact Orbs block — the column has to stay contiguous.
  const panelWidth = fixedLayout
    ? FIXED_MINIMAP_BLOCK.width
    : isMobileLayout
      ? (mobileMinimapHidden ? OSM_MAP_CONTAINER_HIDDEN : OSM_MAP_CONTAINER).width
      : effectiveCompactOrbs
        ? compactGeometry.width
        : TOTAL_WIDTH;
  const panelHeight = fixedLayout
    ? FIXED_MINIMAP_BLOCK.height
    : isMobileLayout
      ? (mobileMinimapHidden ? OSM_MAP_CONTAINER_HIDDEN : OSM_MAP_CONTAINER).height
      : effectiveCompactOrbs
        ? compactGeometry.height
        : TOTAL_HEIGHT;
  // Pinned to the client frame, so the block's physical box is its frame-space
  // rect snapped by `scaleRect` — never `logical * scale`. That is what keeps its
  // bottom edge on the side column's top edge at every scale. See scaleRect.
  const fixedPhysicalSize = useMemo(
    () => (fixedLayout ? scaleRect(FIXED_MINIMAP_BLOCK_RECT, uiScale) : undefined),
    [fixedLayout, uiScale],
  );
  const mobileRect = mobileContainer?.rect;
  const pinnedPhysicalSize = mobileRect ? { width: mobileRect.width, height: mobileRect.height } : fixedPhysicalSize;
  const mobilePosition = useMemo<UIPosition | undefined>(
    () => (mobileRect ? { x: mobileRect.x, y: mobileRect.y, anchorX: 'left', anchorY: 'top' } : undefined),
    [mobileRect],
  );
  // Fixed ignores Compact Orbs outright, exactly as `orbsLayout` below does: its block is sized
  // by the column rather than by the orbs, and the surround this hides is the only thing painting
  // the frame's box — the block has no backing fill, so dropping the guard leaves a black hole
  // where the map was.
  const minimapDisplay = effectiveCompactOrbs || mobileMinimapHidden ? ('none' as const) : undefined;
  // Mobile keeps its compass when the minimap is hidden.
  const compassDisplay = effectiveCompactOrbs ? ('none' as const) : undefined;
  // Everything inside the block is placed off the frame sprite's own corner, so
  // one origin moves the map, the compass and the clip together. Mobile's surround
  // (601:36) is the resizable frame's size with the same map opening, inside
  // MAP_MINIMAP (601:31), which sits 17 columns into the container.
  const frameLeft = fixedLayout
    ? FIXED_MINIMAP_FRAME_ORIGIN.x
    : isMobileLayout
      ? OSM_MAP_MINIMAP.x + OSM_MAP_COMPASS_FRAME.x
      : ORBS_OVERFLOW_LEFT;
  const frameTop = fixedLayout ? FIXED_MINIMAP_FRAME_ORIGIN.y : isMobileLayout ? OSM_MAP_MINIMAP.y : 0;
  // Fixed and mobile draw different surrounds, so the sprite and every hole in it swap together.
  const frameSrc = fixedLayout ? MINIMAP.fixedFrame : isMobileLayout ? MOBILE.mapCompassFrame : MINIMAP.frame;
  const frameWidth = fixedLayout ? FIXED_FRAME_WIDTH : MINIMAP_FRAME_WIDTH;
  const frameHeight = fixedLayout ? FIXED_FRAME_HEIGHT : MINIMAP_FRAME_HEIGHT;
  const mapClipLeft = fixedLayout ? FIXED_MAP_CLIP_LEFT : MINIMAP_CLIP_LEFT;
  const mapClipTop = fixedLayout ? FIXED_MAP_CLIP_TOP : MINIMAP_CLIP_TOP;
  // 601:33, the 35x35 compass mask, is local to MAP_MINIMAP like the frame.
  const compassClipLeft = fixedLayout
    ? FIXED_COMPASS_CLIP_LEFT
    : isMobileLayout
      ? OSM_COMPASS_MASK.x - OSM_MAP_COMPASS_FRAME.x
      : COMPASS_CLIP_LEFT;
  const compassClipTop = fixedLayout
    ? FIXED_COMPASS_CLIP_TOP
    : isMobileLayout
      ? OSM_COMPASS_MASK.y - OSM_MAP_COMPASS_FRAME.y
      : COMPASS_CLIP_TOP;
  const compassClipSize = fixedLayout
    ? FIXED_COMPASS_CLIP_SIZE
    : isMobileLayout
      ? OSM_COMPASS_MASK.width
      : COMPASS_CLIP_SIZE;
  const compassInset = (OSM_COMPASS_RING_HIDDEN.width - compassClipSize) / 2;
  const compassLeft = mobileMinimapHidden ? OSM_COMPASS_RING_HIDDEN.x + compassInset : frameLeft + compassClipLeft;
  const compassTop = mobileMinimapHidden ? OSM_COMPASS_RING_HIDDEN.y + compassInset : frameTop + compassClipTop;
  const orbsLayout = fixedLayout
    ? ('fixed' as const)
    : isMobileLayout
      ? mobileMinimapHidden
        ? ('mobile-hidden' as const)
        : ('mobile' as const)
      : effectiveCompactOrbs
        ? compactOrbsLayout
        : ('arc' as const);
  // The pinned layouts draw the XP drops orb as part of their orb group.
  const orbBlock = fixedLayout
    ? { origin: FIXED_MINIMAP_ORBS_ORIGIN, size: FIXED_ORBS_GEOMETRY, xpOrb: FIXED_XP_ORB }
    : isMobileLayout
      ? mobileMinimapHidden
        ? { origin: { x: 0, y: 0 }, size: MOBILE_ORBS_HIDDEN_GEOMETRY, xpOrb: OSM_XP_ORB_HIDDEN }
        : { origin: OSM_ORBS_ORIGIN, size: MOBILE_ORBS_GEOMETRY, xpOrb: OSM_XP_ORB }
      : null;

  const orbs = (
    <MinimapOrbs
      centerX={ORBS_OVERFLOW_LEFT + 100}
      centerY={84}
      layout={orbsLayout}
      orbOrder={compactOrbsOrder}
      radius={73}
      currentHP={simulationState.playerHP}
      maxHP={simulationState.maxHP}
      poisonVarp={simulationState.poisonVarp}
      currentPrayer={simulationState.prayerState.points}
      isQuickPrayerActive={isQuickPrayerActive}
      hasPredictedPrayer={
        hasPredictedPrayer ??
        (simulationState.pendingProtectionPrayer[1] !== null ||
          simulationState.pendingBoostPrayers[1].length > 0 ||
          simulationState.pendingIndependentPrayers[1].length > 0)
      }
      hasCommittedPrayer={simulationState.prayerState.activePrayers.length > 0}
      prayerEnabled={prayerEnabled}
      prayerFlickOrbEnabled={prayerFlickOrbEnabled}
      prayerFlickAlwaysOn={prayerFlickAlwaysOn}
      runEnergy={Math.floor(simulationState.runEnergy.energy / 100)}
      specialAttack={simulationState.specialAttack.energy}
      soulreaperStacks={soulreaperStacks}
      isRunEnabled={isRunEnabled ?? simulationState.isRunEnabled}
      isSpecialAttackActive={
        isSpecialAttackActive ?? simulationState.pendingSpecialAttackActive ?? simulationState.isSpecialAttackActive
      }
      pendingSpecialAttackToggles={
        pendingSpecialAttackToggles ??
        (simulationState.pendingSpecialAttackActive === undefined ? simulationState.pendingSpecialAttackToggles : 0)
      }
      hasSpecialAttack={hasSpecialAttack}
      onQuickPrayerToggle={onQuickPrayerToggle}
      onQuickPrayerSetup={onQuickPrayerSetup}
      menuEntrySwaps={menuEntrySwaps}
      onRunToggle={onRunToggle}
      onSpecialAttackToggle={onSpecialAttackToggle}
      onReplayCursorClick={onReplayCursorClick}
    />
  );

  return (
    <DraggablePanel
      inputSurface="gameplay"
      defaultPosition={
        effectiveCompactOrbs ? DEFAULT_COMPACT_ORBS_POSITION : { x: 0, y: 0, anchorX: 'right', anchorY: 'top' }
      }
      position={mobilePosition ?? panelPosition}
      width={panelWidth}
      height={panelHeight}
      scale={mobileContainer?.frame.scale ?? uiScale}
      physicalSize={pinnedPhysicalSize}
      onPositionChange={onPanelPositionChange}
      onScaleChange={setUiScale}
      viewportWidth={viewportWidth}
      viewportHeight={viewportHeight}
      exclusionRects={exclusionRects}
      locked={locked || isMobileLayout}
      scaleEnabled={!pinnedLayout}
      dataTutorial="minimap"
      pointerPassthrough
    >
      <div
        /* Reproduced OSRS client chrome (minimap, compass, orbs), so it takes the
           same no-cursor contract as the GamePanel (--- GamePanel cursor policy ---
           in index.css). */
        className="panel-surface"
        style={{
          position: 'relative',
          width: panelWidth,
          height: panelHeight,
          pointerEvents: 'none',
        }}
        /* A browser page translation rewriting text nodes React owns tears the live game HUD
           down mid-render. The orb readouts change every tick, so they opt out. */
        translate="no"
      >
        {/* The stone the client packs around the surround to fill the column. Together
            with the frame and the top bezel Grid paints over the block, these cover it
            edge to edge — there is no backing fill, and `fixed_mode_side_panel_background`
            could not serve as one anyway (see SideColumnGeometry.backgroundTiled). */}
        {fixedLayout &&
          (
            [
              [MINIMAP.fixedLeftEdge, FIXED_MINIMAP_EDGE_LEFT],
              [MINIMAP.fixedRightEdge, FIXED_MINIMAP_EDGE_RIGHT],
              [MINIMAP.fixedBottom, FIXED_MINIMAP_STRIP_BOTTOM],
            ] as const
          ).map(([src, rect]) => (
            <img
              crossOrigin="anonymous"
              key={src}
              src={src}
              alt=""
              aria-hidden
              style={{
                position: 'absolute',
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
                pointerEvents: 'none',
                imageRendering: 'pixelated',
                zIndex: 10,
              }}
            />
          ))}
        <div
          style={{
            position: 'absolute',
            display: compassDisplay,
            left: compassLeft,
            top: compassTop,
            width: compassClipSize,
            height: compassClipSize,
            borderRadius: '50%',
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 8,
          }}
        >
          <PixelSprite
            ref={compassRef}
            src={MINIMAP.compass}
            alt="Compass"
            style={{
              position: 'absolute',
              left: (compassClipSize - COMPASS_SIZE) / 2,
              top: (compassClipSize - COMPASS_SIZE) / 2,
              width: COMPASS_SIZE,
              height: COMPASS_SIZE,
              pointerEvents: 'none',
              transform: `rotate(${cameraYawRef.current}deg)`,
              transformOrigin: 'center center',
              imageRendering: 'pixelated',
            }}
          />
          {onCompassClick && (
            <HoverHintButton
              type="button"
              onMouseDown={(e) => {
                // Trigger on mousedown (matches orb buttons) so the action fires
                // immediately on press rather than waiting for mouseup, which can
                // read as a stutter when the click motion is slow. Pointer-only, and
                // it keeps no focus that would take Space from the game.
                e.preventDefault();
                if (e.button === 0) {
                  onCompassClick();
                }
              }}
              aria-label="Face north"
              hintPlacement="above"
              style={{
                position: 'absolute',
                inset: 0,
                // clip-path matches the visible round compass so the square
                // corners stay click-through.
                clipPath: 'circle(50%)',
                border: 'none',
                background: 'transparent',
                padding: 0,
                margin: 0,
                outline: 'none',
                // 'default' matches the orb buttons - clickable OSRS UI uses the
                // regular cursor, not the pointer/hand cursor.
                cursor: 'default',
                pointerEvents: 'auto',
              }}
            />
          )}
        </div>

        {mobileMinimapHidden && (
          <PixelSprite
            src={MOBILE.compassRing}
            alt=""
            aria-hidden
            width={OSM_COMPASS_RING_HIDDEN.width}
            height={OSM_COMPASS_RING_HIDDEN.height}
            style={{
              position: 'absolute',
              left: OSM_COMPASS_RING_HIDDEN.x,
              top: OSM_COMPASS_RING_HIDDEN.y,
              pointerEvents: 'none',
              zIndex: 10,
              imageRendering: 'pixelated',
            }}
          />
        )}
        {orbBlock ? (
          <div
            style={{
              position: 'absolute',
              left: orbBlock.origin.x,
              top: orbBlock.origin.y,
              width: orbBlock.size.width,
              height: orbBlock.size.height,
            }}
          >
            <HoverHintButton
              type="button"
              aria-label={xpDropsEnabled ? 'Disable XP drops' : 'Enable XP drops'}
              hintPlacement="above"
              onClick={onXpDropsToggle}
              onMouseEnter={() => setXpOrbHovered(true)}
              onMouseLeave={() => setXpOrbHovered(false)}
              style={{
                position: 'absolute',
                left: orbBlock.xpOrb.x,
                top: orbBlock.xpOrb.y,
                width: orbBlock.xpOrb.width,
                height: orbBlock.xpOrb.height,
                border: 'none',
                background: 'transparent',
                padding: 0,
                margin: 0,
                outline: 'none',
                cursor: 'default',
                pointerEvents: 'auto',
                zIndex: 20,
              }}
            >
              <PackImage
                src={
                  xpDropsEnabled
                    ? xpOrbHovered
                      ? MINIMAP.orbXpActivatedHovered
                      : MINIMAP.orbXpActivated
                    : xpOrbHovered
                      ? MINIMAP.orbXpHovered
                      : MINIMAP.orbXp
                }
                alt=""
                aria-hidden
                width={orbBlock.xpOrb.width}
                height={orbBlock.xpOrb.height}
                style={{ display: 'block', imageRendering: 'pixelated', pointerEvents: 'none' }}
              />
            </HoverHintButton>
            {orbs}
          </div>
        ) : (
          orbs
        )}
        <div
          ref={mapContainerRef}
          data-tutorial="minimap-circle"
          style={{
            position: 'absolute',
            display: minimapDisplay,
            left: frameLeft + mapClipLeft,
            top: frameTop + mapClipTop,
            width: mapClipSize,
            height: mapClipSize,
            borderRadius: '50%',
            // clip-path also clips the hit-test area, so the square corners
            // outside the visible circle are click-through (matches frame opening).
            clipPath: 'circle(50%)',
            overflow: 'hidden',
            backgroundColor: '#000',
            pointerEvents: 'auto',
            zIndex: 5,
          }}
        >
          <canvas
            ref={canvasRef}
            width={raster.width}
            height={raster.height}
            style={{
              // One square fills the aperture. A larger raster keeps the same CSS px per backing
              // pixel and extends past the aperture, which clips it, rather than being squeezed in.
              width: `${(raster.width / SQUARE_CANVAS_SIZE) * 100}%`,
              height: `${(raster.height / SQUARE_CANVAS_SIZE) * 100}%`,
              display: 'block',
              transform: initialTransform,
              transformOrigin: initialTransformOrigin,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: 3,
              height: 3,
              marginLeft: -1.5,
              marginTop: -1.5,
              backgroundColor: '#ffffff',
              pointerEvents: 'none',
              zIndex: 2,
            }}
          />
          <MinimapDots
            simulationState={simulationState}
            npcTypeLoader={npcTypeLoader}
            spriteUrl={minimapNpcDotUrl}
            elements={dotRefs.current}
          />
        </div>
        <PixelSprite
          src={frameSrc}
          alt=""
          aria-hidden
          width={frameWidth}
          height={frameHeight}
          style={{
            position: 'absolute',
            display: minimapDisplay,
            left: frameLeft,
            top: frameTop,
            pointerEvents: 'none',
            zIndex: 10,
            imageRendering: 'pixelated',
          }}
        />
      </div>
    </DraggablePanel>
  );
});
