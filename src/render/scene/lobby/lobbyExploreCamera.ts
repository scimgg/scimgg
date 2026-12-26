import { baseEncounterKind } from '../../../encounters/catalog';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_NPC_ENCOUNTERS,
  LOBBY_STATUE_SIZE,
} from '../../../encounters/lobby/metadata';
import type { Viewport } from '../../core/camera';
import type { Vec3 } from '../../core/types';
import {
  createProjection3D,
  INNER_ZOOM_LEVEL_MAX,
  innerZoomLimitForLevel,
  OSRS_VIEWPORT_MAGIC,
  type Projection3D,
  RUNELITE_OUTER_ZOOM_LIMIT_MAX,
  zoomToLensStrength,
} from '../../projections/Projection3D';

/** What the lobby's Explore view frames. Only `kinds` and `compact` move the camera. */
export interface LobbyExploreView {
  /** The base encounter kinds framed together, in the statues' order, west to east. */
  readonly kinds: readonly string[];
  readonly selectedKind?: string;
  readonly hoveredKind?: string;
  /** A short scene: the statues stand higher in it, leaving room for the controls below. */
  readonly compact?: boolean;
  /**
   * Called once when this group stands where `lobbyExploreAnchors` places it and will stay, so its captions can
   * appear: during `LobbyExploreCamera.update`, for a new group or a new listener, never for a hover or selection.
   */
  readonly onFramed?: () => void;
}

/** A camera pose: angles in degrees by the orbit camera's convention, `zoom` on the game's zoom scale. */
export interface LobbyExplorePose {
  readonly eye: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
}

/** A point of a statue: tiles to its side, ahead of its center the way it faces, and above the floor. */
type FigurePoint = readonly [aside: number, ahead: number, up: number];

interface Statue {
  readonly x: number;
  readonly y: number;
  /** Orbit yaw looking straight at the front of the statue. */
  readonly heading: number;
  /** The outermost points of the figure, in world tiles. */
  readonly outline: readonly Vec3[];
}

/** Where a statue shows in the scene, in pixels. */
interface FigureBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const DEG_TO_RAD = Math.PI / 180;
const EXPLORE_PITCH = -15;
/** A shallower view across four stations brings the tip closer to the back row on screen. */
const WIDE_GROUP_PITCH = -9;
/** The lens of every Explore view, except a group's in a narrow scene (`exploreZoom`). */
const EXPLORE_ZOOM = 448;
/** The longest focal length a group is seen through, of the scene's width. */
const GROUP_FOCAL = 1.2;
/** Kept clear at either side of the scene, as a fraction of its width. */
const SIDE_MARGIN = 0.03;
/** The tallest a figure is shown, as a fraction of the scene's height. */
const TALLEST_FIGURE = 0.37;
/** The same for a figure shown alone. */
const TALLEST_ALONE = 0.42;
/** A lone statue has no neighbor to space it: one tile at its feet, at most, as a fraction of the scene's height. */
const NEAREST_TILE = 0.16;
/** Critically damped: about 0.75 s to settle, from any pose and speed. */
const SPRING_RATE = 9;
/** How near its settled place each statue must stand for its group to count as framed, of the scene's shorter side. */
const FRAMED_WITHIN = 0.035;

/**
 * Each figure's outline as posed: points of its idle, over the whole loop, that no view Explore takes sees more than
 * a few hundredths of a tile past (pinned cache, checked by lobbyExploreCamera.test.ts). Reaching heads, claws and
 * front feet decide how a figure fits and where its caption can start, and no box around it is close enough.
 */
// biome-ignore format: one line per figure
const FIGURE_OUTLINES: Readonly<Record<string, readonly FigurePoint[]>> = {
  duke: [[-2.09, 0.87, 0.03], [1.54, 1.29, 0.01], [2.24, -0.46, 0.13], [-0.08, -0.85, 2.38], [1.72, -0.87, 1.34], [-2.36, -1.15, 0.18], [-1.92, 1.17, 0.03], [-2.39, -0.71, 0.05], [0.48, -0.88, 2.23], [-0.71, -1.15, 2.14], [2.11, -1.16, 0.02], [2.22, -0.38, 0.38], [-2.15, -0.88, 0.93], [1.68, 1.09, 0.01], [-2.38, -0.58, 0.46], [-1.73, -1.51, 1.11], [-1.2, -0.7, 1.94], [-0.25, 1.72, 0.08], [2.03, -1.16, 0.49], [-2.14, -0.49, 0.97], [-0.49, 0.21, 2.41], [-1.87, -1.17, 1.19], [-2.11, 0.87, 0.16], [-0.66, -1.5, 1.98], [-2.42, -0.76, 0.23], [1.31, -1.51, 1.31], [0.43, -1.5, 1.9], [1.52, -1.51, 1.08], [0.77, -0.22, 2.05], [-1.03, 0.85, 1.87], [2.14, -0.12, 0.08], [2.25, -0.49, 0.31], [1.87, -1.51, 0.44], [-2.07, -1.51, 0.52], [-0.08, -1.52, 1.99], [-2.39, -0.83, 0.42], [-2.31, -1.15, 0.07], [2.09, -0.37, 0.65], [1.69, 1.11, 0.09]],
  leviathan: [[0.12, -0.19, 2.71], [0.45, 0.27, 0.08], [-0.34, 0.28, 0.08], [0.05, 0.72, 0.08], [0.74, 0.24, 2.1], [-0.6, 0.24, 2.08], [-0.03, -0.18, 2.66], [-0.23, 0.56, 0.08], [0.33, 0.56, 0.08], [0.46, -0.6, 1.93], [-0.35, -0.59, 1.95], [-0.19, 1.68, 2.17], [0.67, 0.32, 2.26], [-0.52, 0.2, 2.26], [0.23, 1.84, 2.1], [0.23, 0.94, 2.62], [0, 1.14, 2.62], [-0.28, -0.67, 0.96], [-0.3, -0.78, 1.5], [0.41, -0.68, 1.16]],
  vardorvis: [[-0.96, -1.65, 3.34], [0.85, 0.75, 0.04], [-1.17, 0.75, 0.04], [0.83, -0.82, 3.2], [0.91, -0.58, 0.04], [-1.22, -0.58, 0.04], [0.66, -0.82, 3.34], [-1.14, 0.7, 3.2], [0.83, 0.7, 3.2], [-1.01, 0.93, 0.04], [0.69, 0.93, 0.04], [-1.24, -1.24, 2.68], [0.85, -0.84, 0.04], [-1.17, -0.58, 3.22], [0.69, 0.47, 3.37], [-1.01, 0.47, 3.37], [-1.22, 0.47, 0.04], [0.91, 0.47, 0.04], [0.85, 0.47, 3.22], [-1.17, -0.84, 0.04], [0.5, 1, 0.04], [0.5, -0.58, 3.43], [-1.17, 0.47, 3.22], [0.69, -0.58, 3.37], [0.66, -1, 3.2]],
  whisperer: [[0.57, -0.54, 3.96], [-0.83, 0.95, 3.96], [0.57, 0.95, 3.96], [-0.83, -0.54, 3.96], [0.01, -1.53, 0.02], [0.29, -1.32, 0.11], [0.55, 1.33, 0.11], [0.29, -1.33, 0.03], [0.7, 1.03, 0.08], [-0.83, 0.95, 0], [0.78, 0.71, 0.07], [-0.83, -0.54, 0], [0.76, 0.33, 0.07], [0.57, -0.54, 0], [-0.23, -1.29, 0], [0.78, 0.7, 0.07], [0.7, 1.01, 0.07], [0.65, 1.01, 0.01], [0.71, 0.7, 0], [0.36, -0.99, 0]],
  inferno: [[0.01, -0.07, 4.02], [-2.25, 0.09, 1.71], [0.76, 0.69, 0], [2.02, 1.16, 1.74], [-0.01, 3.07, 1.07], [1.72, -0.02, 2.12], [-0.75, 0.35, 0], [-0.12, 0.64, 4], [-1.76, 1.03, 1.15], [1.83, 1.49, 1.45], [-1.97, -0.44, 1.66], [-2.15, 0.42, 1.5], [-1.34, 0.9, 0.44]],
  sol_heredit: [[-0.03, 0.55, 3.9], [0.81, 0.98, 0], [-1.03, 1.72, 0.88], [-0.87, 0.98, 0], [0.81, -0.82, 3.3], [0.81, 0.98, 3.3], [-0.48, -2, 2.19], [0.81, -0.82, 0], [-0.87, -0.82, 3.3], [-0.87, -0.82, 0], [-1, 1.77, 0.94], [-1.05, 1.67, 0.81]],
  great_olm: [[1.58, 1.16, 0], [-0.07, -0.56, 2.87], [-1.19, 1.55, 0.16], [-1.58, 0.44, 0], [1.17, -1.32, 0], [-1.23, -1.43, 0], [1.2, 1.42, 0], [0.49, -0.35, 2.87], [-1.29, 1.4, 0.36], [-1.23, 0.95, 0]],
  verzik: [[-0.09, 0.83, 3.9], [-1.22, 2.3, -0.01], [1.33, 2.26, -0.01], [2.7, -0.51, 1.12], [-2.59, -0.51, 1.12], [0.07, -1.69, 3.86], [2.5, 1.32, 1.18], [-1.48, 2.59, 1.21], [-2.57, 0.48, 1.37], [1.58, 2.58, 1.21], [-1.83, -2.08, 0.33], [1.91, -2.09, 0.75]],
  wardens: [[-0.02, -0.17, 4.17], [0.46, 0.81, 0.29], [-0.07, -0.08, 0], [-1, 0.06, 1.12], [-0.6, -0.65, 0.26], [0.19, 0.95, 0.28], [-0.74, -0.45, 3.42], [0.51, 2.32, 3.3], [-0.44, -1.3, 3.35], [0.78, 0.58, 2.69], [-0.56, 0.3, 3.76], [0.46, 0.4, 0.31], [0.22, -0.68, 3.28], [-0.85, -0.78, 2.36], [0.07, 0.88, 0.29], [-0.99, 0.18, 1.22], [0.07, -0.22, 4.05], [-0.65, 0.25, 3.58], [0.64, 0.19, 2.98], [-0.78, -0.79, 2.91]],
  yama_p3: [[2.55, -0.05, 2.97], [-2.59, 0.14, 2.78], [-1.4, 0.21, 3.86], [1.21, 0.06, 3.92], [0.94, 0.84, 0], [-0.95, 0.84, 0], [2.26, 1.09, 1.76], [0, 1.39, 0], [-2.16, 0.2, 3.37], [2.06, 0.07, 3.52], [-1.97, 0.86, 1.18], [2.49, -0.26, 2.19], [-2.45, -0.15, 2], [1.1, 0.29, 0], [-1.1, 0.29, 0], [-0.55, 1.24, 0], [0.54, 1.24, 0], [-0.83, -1.53, 0.23], [0.67, -1.41, 0.11]],
  bandos: [[1.05, 0.65, 0], [-1.02, 0.65, 0], [1.25, 0.04, 3.19], [-0.39, 0.15, 3.24], [-1.54, -0.03, 1.19], [1.48, -0.04, 2.61], [0.01, -0.02, 3.33], [0.01, 1.11, 0], [1.31, -0.44, 2.88], [-1.18, -0.51, 1.96], [1.05, -0.15, 0], [-1.02, -0.15, 0], [1.4, 0.02, 1.03], [-1.28, -0.13, 1.91], [-1.53, 0.08, 1.24], [-0.8, -0.35, 2.6], [1.3, 0.48, 2.66], [-1.54, -0.1, 1.18], [-0.59, 0.94, 0], [0.61, 0.94, 0], [0.66, -0.16, 3.21]],
  zulrah: [[0, -0.65, 2.77], [-1.22, 1.31, 2.59], [1.21, 1.31, 2.59], [0.18, 0.83, 0.15], [-0.18, 0.83, 0.15], [-1.3, 0.98, 2.02], [1.28, 0.99, 2.05], [0.19, -0.17, 0.02], [-0.19, -0.17, 0.02], [0, -0.29, 2.85], [0, -0.95, 2.51], [0, 0.86, 0.12], [0, -0.17, -0.02], [0.18, -0.64, 0.36], [-0.18, -0.64, 0.36]],
  doom: [[2.4, 0.43, 2.5], [-2.4, 0.43, 2.49], [1.59, 0.6, 0.07], [-1.58, 0.6, 0.06], [0, -1.4, 2.77], [-2.38, -0.3, 2.18], [2.38, -0.3, 2.18], [-1.81, -1.08, 0.08], [1.81, -1.08, 0.08], [0.48, 1.21, 0.08], [-1.81, -0.12, 0.08], [1.81, -0.12, 0.08], [-0.48, 1.21, 0.08], [-2.35, 0.38, 2.53], [0.94, 0.71, 0], [-0.94, 0.71, 0], [-0.02, -1.58, 2.67]],
};

/** A figure not measured above: as wide as its statue is declared, and about as tall as the tallest. */
function plainOutline(width: number): readonly FigurePoint[] {
  const half = width / 2;
  const corners = [0, 3].flatMap((up) =>
    [-half, half].flatMap((aside) => [-1.7, 1.7].map((ahead) => [aside, ahead, up] as const)),
  );
  return [...corners, [0, 0, 4]];
}

const STATUES_BY_KIND: ReadonlyMap<string, { readonly order: number; readonly statue: Statue }> = new Map(
  LOBBY_BOSS_NPCS.flatMap(({ actorId, position, facingAngle, drawnWidth }, order) => {
    const card = LOBBY_NPC_ENCOUNTERS[actorId];
    if (!card) return [];
    const kind = baseEncounterKind(card.encounterKind);
    const x = position[0] + LOBBY_STATUE_SIZE / 2;
    const y = position[1] + LOBBY_STATUE_SIZE / 2;
    const angle = (facingAngle * Math.PI) / 1024;
    const [east, north] = [-Math.sin(angle), -Math.cos(angle)];
    const heading = Math.atan2(east, -north) / DEG_TO_RAD;
    const outline = (FIGURE_OUTLINES[kind] ?? plainOutline(drawnWidth)).map(([aside, ahead, up]) => ({
      x: x + east * ahead - north * aside,
      y: y + north * ahead + east * aside,
      z: up,
    }));
    return [[kind, { order, statue: { x, y, heading, outline } }] as const];
  }),
);

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
/** `a + b * scale`. */
const offsetBy = (a: Vec3, b: Vec3, scale: number): Vec3 => ({
  x: a.x + b.x * scale,
  y: a.y + b.y * scale,
  z: a.z + b.z * scale,
});
const wrapDegrees = (degrees: number) => degrees - 360 * Math.round(degrees / 360);

/** The camera's right, up and forward axes, as `Projection3D.getViewMatrix` builds them. */
function viewAxes(yaw: number, pitch: number) {
  const [sy, cy] = [Math.sin(yaw * DEG_TO_RAD), Math.cos(yaw * DEG_TO_RAD)];
  const [sp, cp] = [Math.sin(-pitch * DEG_TO_RAD), Math.cos(-pitch * DEG_TO_RAD)];
  return {
    right: { x: cy, y: sy, z: 0 },
    up: { x: -sp * sy, y: sp * cy, z: cp },
    forward: { x: -cp * sy, y: cp * cy, z: -sp },
  };
}

/**
 * Where each of `count` places stands across the scene, as a fraction of its width. A wide scene has figures as tall
 * as they may be with room to spare at the sides; toward an upright one the width is what limits them, and the
 * outer places move out to use all of it.
 */
function placesAcross(count: number, width: number, height: number): number[] {
  if (count === 1) return [0.5];
  const narrow = Math.max(0, Math.min(1, (1.6 - width / height) / 0.35));
  const edge = count === 4 ? 0.135 : count === 2 ? 0.32 - 0.1 * narrow : 0.21 - 0.1 * narrow;
  return Array.from({ length: count }, (_, index) => edge + ((1 - 2 * edge) * index) / (count - 1));
}

function feetRow(view: LobbyExploreView, width: number, height: number): number {
  // Keep the group at the usual portrait height; a compact close-up still needs room for its controls.
  if (view.compact && (width >= height || view.kinds.length < 2)) return 0.4;
  return width < height ? 0.46 : 0.5;
}

/**
 * The rows figures may fill, in pixels: below the header, and above the caption, start buttons and section bar of a
 * selected statue as `lobbyExploreLayout.ts` stacks them, with a gap between.
 */
function figureRows(height: number): { top: number; bottom: number } {
  if (height < 410) return { top: 60, bottom: height - 180 };
  if (height < 590) return { top: 60, bottom: height - 212 };
  return { top: 88, bottom: height - (height < 700 ? 286 : 312) };
}

const focalLength = (height: number, zoom: number) => (height * zoomToLensStrength(zoom)) / OSRS_VIEWPORT_MAGIC;

/**
 * A height-based lens alone would push the camera outside the arena on a narrow screen.
 * Widen it with the available width instead; the four-figure group always uses that wider framing.
 */
function exploreZoom(count: number, width: number, height: number): number {
  if (count === 1) return EXPLORE_ZOOM;
  // The lens doubles every 256 zoom units from 128 at zoom 0 (zoomToLensStrength).
  const focal = count === 4 ? 0.94 * width : GROUP_FOCAL * width;
  const widest = 256 * (Math.log2((focal * OSRS_VIEWPORT_MAGIC) / height) - 7);
  return count === 4 ? Math.round(widest) : Math.min(EXPLORE_ZOOM, Math.round(widest));
}

/** The box of a figure seen from `eye`, or null when part of it is not in front of the camera. */
function boxOf(
  { outline }: Statue,
  eye: Vec3,
  axes: ReturnType<typeof viewAxes>,
  focal: number,
  width: number,
  height: number,
): FigureBox | null {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const point of outline) {
    const seen = offsetBy(point, eye, -1);
    const depth = dot(seen, axes.forward);
    if (depth <= 0.5) return null;
    const x = width / 2 + (focal * dot(seen, axes.right)) / depth;
    const y = height / 2 - (focal * dot(seen, axes.up)) / depth;
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  }
  return { left, right, top, bottom };
}

/**
 * The settled pose for `view` in a scene of this size. The camera turns to the faces of the framed statues,
 * looking squarely at a single figure in close-up. It comes as near as their places across the
 * scene ask for, or as far back as it takes for every figure to fit its rows, the sides and its greatest height.
 *
 * With the heading, pitch and lens set, "this point projects to this column (or row)" is a plane the eye lies on:
 * the outer statues' columns and the feet row fix the eye exactly. The lobby floor is flat, at height 0.
 *
 * Kinds without a statue frame nothing of their own; with none at all the view turns to the empty south floor.
 */
export function lobbyExplorePose(view: LobbyExploreView, width: number, height: number): LobbyExplorePose {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const places = placesAcross(view.kinds.length, w, h);
  const found = view.kinds.flatMap((kind, index) => {
    const entry = STATUES_BY_KIND.get(baseEncounterKind(kind));
    return entry ? [{ ...entry, place: places[index] }] : [];
  });
  const empty = found.length === 0;
  // West to east whatever order the kinds came in: the reverse would put the camera behind the statues.
  const statues: readonly Statue[] = empty
    ? [{ ...LOBBY_CENTER, heading: 180, outline: [] }]
    : [...found].sort((a, b) => a.order - b.order).map(({ statue }) => statue);
  const [from, to] = empty ? [0.5, 0.5] : [found[0].place, found[found.length - 1].place];
  const first = { ...statues[0], z: 0 };
  const last = { ...statues[statues.length - 1], z: 0 };

  const facing = statues.reduce((sum, { heading }) => sum + heading, 0) / statues.length;
  // For a pair, turn a little toward square to the row so the nearer figure doesn't dwarf its neighbor.
  const square = Math.atan2(last.y - first.y, last.x - first.x) / DEG_TO_RAD;
  const yaw = statues.length === 2 ? facing + (square - facing) * 0.14 : facing;
  const pitch = statues.length === 4 ? WIDE_GROUP_PITCH : EXPLORE_PITCH;
  const axes = viewAxes(yaw, pitch);
  const { right, up, forward } = axes;
  const zoom = exploreZoom(view.kinds.length, w, h);
  const focal = focalLength(h, zoom);
  const middle = (from + to) / 2;
  const slope = (place: number) => ((place - 0.5) * w) / focal;

  /**
   * The eye that stands the feet on `row`, the group `aside` of its places (a fraction of the width). `scale` 1 is as
   * near as the view comes; less draws the group together.
   */
  const eyeAt = (scale: number, row: number, aside: number): Vec3 => {
    const rise = ((0.5 - row) * h) / focal;
    if (statues.length === 1) {
      const toFeet = offsetBy(offsetBy(forward, up, rise), right, slope(middle));
      return offsetBy(first, toFeet, -focal / (NEAREST_TILE * h * scale));
    }
    const onRow = offsetBy(up, forward, -rise);
    const a = offsetBy(right, forward, -slope(middle + aside + (from - middle) * scale));
    const b = offsetBy(right, forward, -slope(middle + aside + (to - middle) * scale));
    const volume = dot(a, cross(b, onRow));
    const mean = statues.reduce((sum, { x, y }) => sum + dot({ x, y, z: 0 }, onRow), 0) / statues.length;
    const onColumns = offsetBy(
      offsetBy({ x: 0, y: 0, z: 0 }, cross(b, onRow), dot(first, a) / volume),
      cross(onRow, a),
      dot(last, b) / volume,
    );
    return offsetBy(onColumns, cross(a, b), mean / volume);
  };

  const rows = figureRows(h);
  // Narrow or very short landscapes keep the group on selection but need two-line names above its actions.
  if (w >= 480 && (w < 570 || h < 390) && w >= h && statues.length >= 3) rows.bottom -= 16;
  const tallest = (statues.length === 1 ? TALLEST_ALONE : TALLEST_FIGURE) * h;
  const margin = SIDE_MARGIN * w;
  /** The eye at `scale`, with the feet moved off their usual places where the figures would leave their rows or sides. */
  const standAt = (scale: number): { eye: Vec3; fits: boolean } => {
    let row = feetRow(view, w, h);
    let aside = 0;
    for (let step = 0; ; step++) {
      const eye = eyeAt(scale, row, aside);
      const boxes = statues.map((statue) => boxOf(statue, eye, axes, focal, w, h));
      const seen = boxes.filter((box) => box !== null);
      const below = Math.max(...seen.map(({ bottom }) => bottom)) - rows.bottom;
      const above = rows.top - Math.min(...seen.map(({ top }) => top));
      const shift = below > 0 ? -below : above > 0 ? Math.min(above, -below) : 0;
      // A wide figure at one end takes room the other end has to spare.
      const west = margin - Math.min(...seen.map(({ left }) => left));
      const east = Math.max(...seen.map(({ right }) => right)) - (w - margin);
      const slide = statues.length === 1 ? 0 : west > 0 ? Math.min(west, -east) : east > 0 ? -Math.min(east, -west) : 0;
      if (step < 8 && Number.isFinite(shift + slide) && Math.max(Math.abs(shift), Math.abs(slide)) > 0.25) {
        row += shift / h;
        aside += slide / w;
        continue;
      }
      const fits =
        seen.length === boxes.length &&
        below < 1 &&
        above < 1 &&
        west < 1 &&
        east < 1 &&
        seen.every((box) => box.bottom - box.top <= tallest);
      return { eye, fits };
    }
  };

  let stand = standAt(1);
  if (!stand.fits && !empty) {
    let [far, near] = [0.05, 1];
    for (let step = 0; step < 20; step++) {
      const scale = (far + near) / 2;
      if (standAt(scale).fits) far = scale;
      else near = scale;
    }
    stand = standAt(far);
  }
  return { eye: stand.eye, yaw, pitch, zoom };
}

/** A projection of its own for Explore, able to hold any lens the player's camera can open from. */
function createExploreProjection(viewport: Viewport): Projection3D {
  const projection = createProjection3D(viewport);
  projection.setCameraLimits({
    relaxPitch: true,
    innerZoomLimit: innerZoomLimitForLevel(INNER_ZOOM_LEVEL_MAX),
    outerZoomAdjust: RUNELITE_OUTER_ZOOM_LIMIT_MAX,
  });
  return projection;
}

function applyPose(projection: Projection3D, { eye, yaw, pitch, zoom }: LobbyExplorePose): void {
  const lookAt = offsetBy(eye, viewAxes(yaw, pitch).forward, 10);
  // The held pose carries the eye and angles exactly, but a held projection ignores lens changes.
  projection.setScriptedCamera(null);
  projection.updateCamera({ fovScale: zoom, yaw, pitch, targetX: lookAt.x, targetY: lookAt.y, targetZ: lookAt.z });
  projection.setScriptedCamera({ eye, lookAt });
}

/** The settled view of `view` alone, for picking, labels and offline renders. */
export function createLobbyExploreProjection(view: LobbyExploreView, viewport: Viewport): Projection3D {
  const projection = createExploreProjection(viewport);
  applyPose(projection, lobbyExplorePose(view, viewport.width, viewport.height));
  return projection;
}

/** Where a statue stands in a settled view, in scene pixels. */
export interface LobbyExploreAnchor {
  /** The middle of its footprint on the floor. */
  readonly x: number;
  readonly y: number;
  /** The lowest its figure reaches in the scene, front feet and all; absent for a kind without a statue. */
  readonly captionY?: number;
}

/**
 * Where each kind's statue stands once the camera has settled on `view`, in the order of `view.kinds`. A kind without
 * a statue gets the place left for it.
 */
export function lobbyExploreAnchors(
  view: LobbyExploreView,
  width: number,
  height: number,
): readonly LobbyExploreAnchor[] {
  const projection = createLobbyExploreProjection(view, { width, height, dpr: 1 });
  const project = ({ x, y, z }: Vec3) => projection.tileToScreen({ x, y, level: z });
  const places = placesAcross(view.kinds.length, width, height);
  return view.kinds.map((kind, index) => {
    const statue = STATUES_BY_KIND.get(baseEncounterKind(kind))?.statue;
    const feet = statue && project({ ...statue, z: 0 });
    if (!feet) return { x: places[index] * width, y: feetRow(view, width, height) * height };
    return { ...feet, captionY: Math.max(...statue.outline.map((point) => project(point)?.y ?? feet.y)) };
  });
}

/** A statue of the group being framed, and where it will stand in the scene once the camera rests. */
interface FramedPlace {
  readonly statue: { readonly x: number; readonly y: number };
  readonly settled: { readonly x: number; readonly y: number } | null;
}

type PoseVector = [x: number, y: number, z: number, yaw: number, pitch: number, zoom: number];

const toVector = ({ eye, yaw, pitch, zoom }: LobbyExplorePose): PoseVector => [eye.x, eye.y, eye.z, yaw, pitch, zoom];

/** The pose a projection shows now, whichever camera mode holds it. */
function poseOf(projection: Projection3D): LobbyExplorePose {
  const { yawSin, yawCos, pitchSin, pitchCos } = projection.getOsrsCameraProjection();
  return {
    eye: projection.getCameraWorldPosition(),
    yaw: Math.atan2(yawSin, yawCos) / DEG_TO_RAD,
    pitch: -Math.atan2(pitchSin, pitchCos) / DEG_TO_RAD,
    zoom: projection.getCameraState().fovScale,
  };
}

/**
 * Explore's camera while it is open. It starts at the player's current view and follows the framed group with a
 * critically damped spring, so a new group mid-move carries the speed on. It draws through a projection of its
 * own: the player's camera is only read, once, and needs no restoring.
 */
export class LobbyExploreCamera {
  readonly projection: Projection3D;
  private view: LobbyExploreView | null = null;
  /** Where the camera is heading; until the first view, where the player's camera stood. */
  private target: LobbyExplorePose;
  /** How far the camera still is from `target`, and how fast that changes per second. */
  private offset: PoseVector = [0, 0, 0, 0, 0, 0];
  private speed: PoseVector = [0, 0, 0, 0, 0, 0];
  /** The listener still to be told its group is framed, and where the group's statues will stand in the scene. */
  private awaiting: { onFramed: () => void; places: readonly FramedPlace[] } | null = null;

  constructor(player: Projection3D) {
    this.target = poseOf(player);
    this.projection = createExploreProjection(player.viewport);
  }

  get settled(): boolean {
    return this.view !== null && this.offset.every((value) => value === 0);
  }

  /** Moves `deltaMs` on toward `view` and returns the projection to draw with. */
  update(view: LobbyExploreView, viewport: Viewport, deltaMs: number): Projection3D {
    const previous = this.projection.viewport;
    if (viewport !== previous) this.projection.updateViewport(viewport);
    if (view !== this.view || viewport.width !== previous.width || viewport.height !== previous.height) {
      this.aim(view, viewport);
    }
    this.advance(deltaMs / 1000);
    this.show(this.offset);
    if (this.awaiting && this.hasFramed(this.awaiting.places)) {
      const { onFramed } = this.awaiting;
      this.awaiting = null;
      onFramed();
    }
    return this.projection;
  }

  private show(offset: PoseVector): void {
    const [x, y, z, yaw, pitch, zoom] = toVector(this.target).map((value, index) => value + offset[index]);
    applyPose(this.projection, { eye: { x, y, z }, yaw, pitch, zoom });
  }

  /** Whether the group stands at its places for good, rather than sweeping past them. */
  private hasFramed(places: readonly FramedPlace[]): boolean {
    if (this.settled) return true;
    if (!this.linesUp(places)) return false;
    // From here a critically damped spring moves only within the triangle of its offset, its rest, and the offset
    // plus speed over rate. With that third corner lined up too, no later frame carries the group away again.
    this.show(this.offset.map((value, index) => value + this.speed[index] / SPRING_RATE) as PoseVector);
    const stays = this.linesUp(places);
    this.show(this.offset);
    return stays;
  }

  private linesUp(places: readonly FramedPlace[]): boolean {
    const { width, height } = this.projection.viewport;
    const near = FRAMED_WITHIN * Math.min(width, height);
    return places.every(({ statue, settled }) => {
      const now = this.projection.tileToScreen({ x: statue.x, y: statue.y, level: 0 });
      return now !== null && settled !== null && Math.hypot(now.x - settled.x, now.y - settled.y) <= near;
    });
  }

  private aim(view: LobbyExploreView, viewport: Viewport): void {
    const from = this.target;
    const opening = this.view === null;
    const heard = this.view?.onFramed;
    const regrouped =
      this.view?.kinds.length !== view.kinds.length ||
      view.kinds.some((kind, index) => kind !== this.view?.kinds[index]);
    this.target = lobbyExplorePose(view, viewport.width, viewport.height);
    this.view = view;
    const { onFramed } = view;
    if (onFramed && (regrouped || onFramed !== heard || this.awaiting)) {
      this.show([0, 0, 0, 0, 0, 0]);
      const statues = view.kinds.flatMap((kind) => STATUES_BY_KIND.get(baseEncounterKind(kind))?.statue ?? []);
      // A view with no statues frames the lobby center.
      const places = (statues.length > 0 ? statues : [LOBBY_CENTER]).map((statue) => ({
        statue,
        settled: this.projection.tileToScreen({ x: statue.x, y: statue.y, level: 0 }),
      }));
      this.awaiting = { onFramed, places };
    } else this.awaiting = null;
    // The same group in a resized scene keeps its remaining distance, so a settled view stays settled under its labels.
    if (!regrouped) return;
    const to = toVector(this.target);
    this.offset = toVector(from).map((value, index) => value + this.offset[index] - to[index]) as PoseVector;
    // Between groups the turn follows the gallery, round by north, even when the empty south is the shorter way.
    const alongGallery = !opening && Math.abs(this.offset[3] + to[3]) < 180 && Math.abs(to[3]) < 180;
    if (!alongGallery) this.offset[3] = wrapDegrees(this.offset[3]);
  }

  private advance(seconds: number): void {
    // The exact critically damped step, so the path does not depend on the frame rate.
    const decay = Math.exp(-SPRING_RATE * seconds);
    let resting = true;
    for (let i = 0; i < this.offset.length; i++) {
      const drift = this.speed[i] + SPRING_RATE * this.offset[i];
      const offset = (this.offset[i] + drift * seconds) * decay;
      this.speed[i] = (this.speed[i] - SPRING_RATE * drift * seconds) * decay;
      this.offset[i] = offset;
      resting &&= Math.abs(offset) < 1e-3 && Math.abs(this.speed[i]) < 1e-2;
    }
    if (resting) {
      this.offset.fill(0);
      this.speed.fill(0);
    }
  }
}
